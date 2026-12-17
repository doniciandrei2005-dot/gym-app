-- 0032: Watch cardio workouts (17 Dec fix of 0031).
-- A cardio entry without times (an imported bike ride) blocked every Watch workout that day, so the 6 Dec walk was
-- missing. Now it blocks only the same kind of cardio. A workout the app added once and you deleted stays deleted.
-- Every saved workout is checked again once. Safe to run again. Deletes no rows.

-- Saves the workouts of an upload; cardio types also become cardio sessions. Returns how many were saved.
create or replace function public.hae_workouts(uid uuid, w jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  with x as (
    select e, hae_time(e ->> 'start') t0, hae_time(e ->> 'end') t1
      from jsonb_array_elements(w) e where jsonb_typeof(e) = 'object'),
  y as (
    select uid u, coalesce(nullif(e ->> 'id', ''), t0) ext, coalesce(nullif(e ->> 'name', ''), 'Workout') nm,
           t0::timestamptz a, t1::timestamptz b, left(t0, 10)::date ld,
           round(coalesce(hae_qty(e -> 'duration') / 60, extract(epoch from t1::timestamptz - t0::timestamptz) / 60), 1) mins,
           round(coalesce(hae_qty(e -> 'activeEnergyBurned'), hae_qty(e -> 'activeEnergy'))
                 / case when lower(coalesce(e #>> '{activeEnergyBurned,units}', e #>> '{activeEnergy,units}', '')) like 'kj%' then 4.184 else 1 end, 1) kcal,
           coalesce(hae_qty(e -> 'avgHeartRate'), hae_qty(e #> '{heartRate,avg}')) hra,
           coalesce(hae_qty(e -> 'maxHeartRate'), hae_qty(e #> '{heartRate,max}')) hrm,
           round(hae_qty(e -> 'distance') * case lower(coalesce(e #>> '{distance,units}', 'km'))
                   when 'mi' then 1.609344 when 'm' then 0.001 when 'yd' then 0.0009144 else 1 end, 3) km,
           coalesce(hae_qty(e -> 'effortScore'), hae_qty(e -> 'estimatedEffortScore')) eff,
           (select jsonb_agg(jsonb_build_array(extract(epoch from hae_time(p ->> 'date')::timestamptz)::bigint,
                     round(coalesce(hae_qty(p -> 'Avg'), hae_qty(p -> 'qty'), hae_qty(p -> 'Max')), 1))
                     order by hae_time(p ->> 'date'))
              from jsonb_array_elements(case when jsonb_typeof(e -> 'heartRateData') = 'array' then e -> 'heartRateData' else '[]' end) p
             where hae_time(p ->> 'date') is not null and coalesce(hae_qty(p -> 'Avg'), hae_qty(p -> 'qty'), hae_qty(p -> 'Max')) between 30 and 250) hr,
           (select jsonb_agg(jsonb_build_array(extract(epoch from hae_time(p ->> 'date')::timestamptz)::bigint,
                     round(coalesce(hae_qty(p -> 'Avg'), hae_qty(p -> 'qty')), 1)) order by hae_time(p ->> 'date'))
              from jsonb_array_elements(case when jsonb_typeof(e -> 'heartRateRecovery') = 'array' then e -> 'heartRateRecovery' else '[]' end) p
             where hae_time(p ->> 'date') is not null and coalesce(hae_qty(p -> 'Avg'), hae_qty(p -> 'qty')) between 30 and 250) hrr,
           trim(coalesce(e #>> '{source,name}', e ->> 'source', '')) src
      from x where t0 is not null and t1 is not null)
  insert into health_workouts as t (user_id, ext_id, name, start_at, local_date, end_at, minutes, active_kcal, hr_avg, hr_max, distance_km, effort, hr, hr_recovery, source)
  select u, ext, nm, a, ld, b, mins, kcal, hra, hrm, km, eff, hr, hrr, src from y where b > a
  on conflict (user_id, ext_id) do update set
    name = excluded.name, start_at = excluded.start_at, local_date = excluded.local_date, end_at = excluded.end_at, minutes = excluded.minutes,
    active_kcal = excluded.active_kcal, hr_avg = excluded.hr_avg, hr_max = excluded.hr_max,
    distance_km = excluded.distance_km, effort = excluded.effort,
    hr = coalesce(excluded.hr, t.hr), hr_recovery = coalesce(excluded.hr_recovery, t.hr_recovery),
    source = excluded.source, updated_at = now();
  get diagnostics n = row_count;

  -- Cardio workouts as cardio sessions, unless one you logged overlaps them (or one on that day has no times).
  insert into cardio_sessions (user_id, date, kind, modality, started_at, ended_at, minutes, hr_avg, hr_peak, kcal_active, source, health_ref, note)
  select hw.user_id, hw.local_date,
         'easy',
         case when hw.name ~* 'cycl|bike' then 'bike' when hw.name ~* 'run' then 'run' when hw.name ~* 'row' then 'row'
              when hw.name ~* 'walk|hik' then 'walk' when hw.name ~* 'swim' then 'swim' when hw.name ~* 'ellip' then 'elliptical'
              when hw.name ~* 'stair' then 'stairs' else 'other' end,
         hw.start_at, hw.end_at, hw.minutes, round(hw.hr_avg)::int, round(hw.hr_max)::int, round(hw.active_kcal)::int,
         'health', 'hae:' || hw.ext_id, hw.name
    from health_workouts hw
   where hw.user_id = uid and hw.deleted_at is null
     and hw.name ~* 'cycl|bike|run|row|walk|hik|swim|ellip|stair|hiit|interval|cardio|jump|dance|ski'
     and hw.minutes >= 5
     -- 0032: a row it made before blocks it even when you deleted that row; one you logged blocks it when the times
     -- overlap, or (no times) when it is the same day and the same kind of cardio.
     and not exists (select 1 from cardio_sessions c where c.user_id = uid and c.health_ref = 'hae:' || hw.ext_id)
     and not exists (select 1 from cardio_sessions c where c.user_id = uid and c.deleted_at is null
                       and ((c.started_at is not null and c.started_at < hw.end_at
                             and coalesce(c.ended_at, c.started_at + make_interval(mins => coalesce(c.minutes, 30)::int)) > hw.start_at)
                         or (c.started_at is null and c.date = hw.local_date and c.modality = case when hw.name ~* 'cycl|bike' then 'bike' when hw.name ~* 'run' then 'run' when hw.name ~* 'row' then 'row'
                when hw.name ~* 'walk|hik' then 'walk' when hw.name ~* 'swim' then 'swim' when hw.name ~* 'ellip' then 'elliptical'
                when hw.name ~* 'stair' then 'stairs' else 'other' end)))
  on conflict do nothing;
  return n;
end $$;
revoke all on function public.hae_workouts(uuid, jsonb) from public, anon, authenticated;

do $$
declare x record;
begin
  for x in select distinct user_id from public.health_workouts loop
    perform public.hae_workouts(x.user_id, '[]'::jsonb);
  end loop;
end $$;

select date, modality, minutes, health_ref from public.cardio_sessions where source = 'health' and deleted_at is null order by date desc limit 10;
