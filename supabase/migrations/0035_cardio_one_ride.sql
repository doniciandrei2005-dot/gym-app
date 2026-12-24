-- 0035: one ride, one entry (24 Dec), plus two new kinds of cardio.
-- * cardio_join(user): when a ride you logged and a Watch workout are the same ride, your entry gets the Watch's times,
--   heart rate and calories, and the Watch's own copy is hidden (soft delete, it stays in the database).
-- * It runs on every workout upload, and once now for everything already saved.
-- * kind 'short' = the 30/15 interval ride, 'check' = the monthly 6-minute bike check (part of another ride).
-- Safe to run again. Deletes no rows.

alter table public.cardio_sessions drop constraint if exists cardio_sessions_kind_check;
alter table public.cardio_sessions add constraint cardio_sessions_kind_check
  check (kind in ('4x4', 'short', 'sprint', 'easy', 'other', 'check'));

create or replace function public.workout_modality(nm text) returns text language sql immutable as $$
  select case when nm ~* 'cycl|bike' then 'bike' when nm ~* 'run' then 'run' when nm ~* 'row' then 'row'
              when nm ~* 'walk|hik' then 'walk' when nm ~* 'swim' then 'swim' when nm ~* 'ellip' then 'elliptical'
              when nm ~* 'stair' then 'stairs' else 'other' end $$;

create or replace function public.cardio_join(uid uuid) returns int
language plpgsql security definer set search_path = public as $$
declare c record; w record; n int := 0;
begin
  for c in select * from cardio_sessions s
            where s.user_id = uid and s.deleted_at is null and s.source <> 'health' and s.kind not in ('sprint', 'check')
              and (s.health_ref is null or s.health_ref like 'hr:%')
            order by s.date, s.created_at loop
    select hw.* into w from health_workouts hw
     where hw.user_id = uid and hw.deleted_at is null and hw.minutes >= 5
       and hw.name ~* 'cycl|bike|run|row|walk|hik|swim|ellip|stair|hiit|interval|cardio|jump|dance|ski'
       and workout_modality(hw.name) in (c.modality, 'other')
       -- not taken by another entry of yours, or by a Watch copy you have changed
       and not exists (select 1 from cardio_sessions o where o.user_id = uid and o.deleted_at is null and o.id <> c.id
                         and o.health_ref = 'hae:' || hw.ext_id and not (o.source = 'health' and o.kind = 'easy'))
       and case when c.started_at is not null
             then hw.start_at < coalesce(c.ended_at, c.started_at + make_interval(mins => coalesce(c.minutes, 30)::int)) and hw.end_at > c.started_at
             -- without times: same day, and about as long
             else hw.local_date = c.date and (c.minutes is null or abs(hw.minutes - c.minutes) <= 15) end
     order by hw.hr_max desc nulls last, hw.start_at limit 1;
    if not found then continue; end if;
    update cardio_sessions set deleted_at = now(), updated_at = now()
     where user_id = uid and deleted_at is null and id <> c.id and health_ref = 'hae:' || w.ext_id and source = 'health' and kind = 'easy';
    update cardio_sessions set
        health_ref = 'hae:' || w.ext_id,
        started_at = coalesce(started_at, w.start_at), ended_at = coalesce(ended_at, w.end_at),
        minutes = coalesce(minutes, w.minutes), hr_avg = coalesce(hr_avg, round(w.hr_avg)::int),
        hr_peak = coalesce(hr_peak, round(w.hr_max)::int), kcal_active = coalesce(kcal_active, round(w.active_kcal)::int),
        updated_at = now()
     where id = c.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.cardio_join(uuid) from public, anon, authenticated;

-- hae_workouts from 0032, with two changes: it joins first, and a bike check never blocks the ride it was part of.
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

  perform cardio_join(uid);

  -- Cardio workouts as cardio sessions, unless one you logged overlaps them (or one on that day has no times).
  insert into cardio_sessions (user_id, date, kind, modality, started_at, ended_at, minutes, hr_avg, hr_peak, kcal_active, source, health_ref, note)
  select hw.user_id, hw.local_date,
         'easy',
         workout_modality(hw.name),
         hw.start_at, hw.end_at, hw.minutes, round(hw.hr_avg)::int, round(hw.hr_max)::int, round(hw.active_kcal)::int,
         'health', 'hae:' || hw.ext_id, hw.name
    from health_workouts hw
   where hw.user_id = uid and hw.deleted_at is null
     and hw.name ~* 'cycl|bike|run|row|walk|hik|swim|ellip|stair|hiit|interval|cardio|jump|dance|ski'
     and hw.minutes >= 5
     -- 0032: a row it made before blocks it even when you deleted that row; one you logged blocks it when the times
     -- overlap, or (no times) when it is the same day and the same kind of cardio.
     and not exists (select 1 from cardio_sessions c where c.user_id = uid and c.health_ref = 'hae:' || hw.ext_id)
     and not exists (select 1 from cardio_sessions c where c.user_id = uid and c.deleted_at is null and c.kind <> 'check'
                       and ((c.started_at is not null and c.started_at < hw.end_at
                             and coalesce(c.ended_at, c.started_at + make_interval(mins => coalesce(c.minutes, 30)::int)) > hw.start_at)
                         or (c.started_at is null and c.date = hw.local_date and c.modality = workout_modality(hw.name))))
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

select date, kind, modality, minutes, hr_avg, hr_peak, health_ref is not null as from_watch, deleted_at is not null as hidden
  from public.cardio_sessions order by date desc, created_at desc limit 12;
