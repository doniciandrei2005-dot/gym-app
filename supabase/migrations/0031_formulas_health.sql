-- 0031: formula upgrades with the new Health data (17 Dec).
-- - Resting HR: mean of the lowest 10% of sleeping readings (at least 5) instead of the 5 lowest, so it no
--   longer drops on nights with more readings. Every whole-night morning is worked out again.
-- - Watch workouts (Health Auto Export "Workouts", version 2) are kept in health_workouts, with their heart rate
--   minute by minute; cardio workouts (cycling, running, rowing...) also appear as cardio sessions (source
--   'health'), unless you logged one at that time.
-- - Heart rate under 100 is now kept while a session or workout runs (for session strain).
-- - Time in Daylight is saved with the other daily numbers (daylight_min).
-- - sessions.rpe: how hard the session felt, 0-10 (session-RPE, Foster 2001).
-- Safe to run again. Deletes no rows.

alter table public.sessions add column if not exists rpe numeric(3,1) check (rpe between 0 and 10);

create table if not exists public.health_workouts (
  user_id     uuid not null references auth.users(id),
  ext_id      text not null,            -- Health Auto Export's id, or the start time
  name        text not null,            -- workout type, e.g. "Traditional Strength Training", "Indoor Cycle"
  start_at    timestamptz not null,
  local_date  date not null,            -- the day where you were
  end_at      timestamptz not null,
  minutes     numeric(6,1),
  active_kcal numeric(7,1),
  hr_avg      numeric(5,1),
  hr_max      numeric(5,1),
  distance_km numeric(7,3),
  effort      numeric(4,1),             -- Apple's effort score 1-10 (iOS 18+), when present
  hr          jsonb,                    -- [[epoch seconds, bpm], ...] one a minute
  hr_recovery jsonb,                    -- the same for the two minutes after the end
  source      text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  primary key (user_id, ext_id)
);
create index if not exists health_workouts_time on public.health_workouts (user_id, start_at);
alter table public.health_workouts enable row level security;
drop policy if exists health_workouts_own on public.health_workouts;
create policy health_workouts_own on public.health_workouts for select to authenticated using (user_id = auth.uid());
revoke all on public.health_workouts from anon;
grant select on public.health_workouts to authenticated;

-- A number from a {qty, units} object or a plain number.
create or replace function public.hae_qty(j jsonb) returns numeric
language sql immutable as $$
  select case when jsonb_typeof(j) = 'number' then (j #>> '{}')::numeric
              when jsonb_typeof(j) = 'object' and jsonb_typeof(j -> 'qty') = 'number' then (j ->> 'qty')::numeric end
$$;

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
   where hw.user_id = uid and hw.deleted_at is null and hw.updated_at > now() - interval '1 minute'
     and hw.name ~* 'cycl|bike|run|row|walk|hik|swim|ellip|stair|hiit|interval|cardio|jump|dance|ski'
     and hw.minutes >= 5
     and not exists (select 1 from cardio_sessions c where c.user_id = uid and c.deleted_at is null
                       and (c.health_ref = 'hae:' || hw.ext_id
                         or (c.started_at is not null and c.started_at < hw.end_at
                             and coalesce(c.ended_at, c.started_at + make_interval(mins => coalesce(c.minutes, 30)::int)) > hw.start_at)
                         or (c.started_at is null and c.date = hw.local_date)))
  on conflict do nothing;
  return n;
end $$;
revoke all on function public.hae_workouts(uuid, jsonb) from public, anon, authenticated;

-- One number per day for each extra metric in an upload, in fixed units. Returns the days x metrics saved.
create or replace function public.hae_daily(uid uuid, m jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  with x as (
    select lower(x ->> 'name') nm, lower(coalesce(x ->> 'units', '')) u, x -> 'data' d
      from jsonb_array_elements(m) x where jsonb_typeof(x -> 'data') = 'array'),
  k as (  -- app key, total (sum) or rate (average), unit factor
    select x.*, c.key, c.total,
           case
             when c.key in ('active_kcal', 'resting_kcal') and u like 'kj%' then 1 / 4.184
             when c.key = 'distance_km' and u in ('mi', 'mile', 'miles') then 1.609344
             when c.key = 'distance_km' and u = 'm' then 0.001
             when c.key = 'lean_kg' and u in ('lb', 'lbs') then 0.45359237
             when c.key = 'wrist_temp_c' and u like '%f' then null  -- converted below
             else 1 end f
      from x join (values
        ('active_energy', 'active_kcal', true), ('basal_energy_burned', 'resting_kcal', true),
        ('apple_exercise_time', 'exercise_min', true), ('apple_stand_time', 'stand_min', true),
        ('apple_stand_hour', 'stand_hours', true), ('apple_move_time', 'move_min', true),
        ('flights_climbed', 'flights', true), ('walking_running_distance', 'distance_km', true),
        ('respiratory_rate', 'resp_rate', false), ('blood_oxygen_saturation', 'spo2', false),
        ('oxygen_saturation', 'spo2', false),
        ('apple_sleeping_wrist_temperature', 'wrist_temp_c', false), ('sleeping_wrist_temperature', 'wrist_temp_c', false),
        ('walking_heart_rate_average', 'walking_hr', false), ('cardio_recovery', 'cardio_recovery', false),
        ('heart_rate_recovery_one_minute', 'cardio_recovery', false),
        ('breathing_disturbances', 'breathing_disturbances', false), ('sleeping_breathing_disturbances', 'breathing_disturbances', false),
        ('body_fat_percentage', 'body_fat_pct', false), ('lean_body_mass', 'lean_kg', false),
        ('vo2_max', 'vo2max', false), ('vo2max', 'vo2max', false),
        -- 0031: minutes outdoors in daylight (Watch).
        ('time_in_daylight', 'daylight_min', true)
      ) c(nm, key, total) on c.nm = x.nm),
  r as (
    select k.key, k.total, k.f, k.u, left(hae_time(coalesce(e ->> 'date', e ->> 'startDate')), 10)::date d,
           coalesce(case when jsonb_typeof(e -> 'qty') = 'number' then (e ->> 'qty')::numeric end,
                    case when jsonb_typeof(e -> 'Avg') = 'number' then (e ->> 'Avg')::numeric end) v
      from k, lateral jsonb_array_elements(k.d) e
     where jsonb_typeof(e) = 'object' and hae_time(coalesce(e ->> 'date', e ->> 'startDate')) is not null),
  agg as (
    select key, d,
           case when bool_or(total) then sum(v) else avg(v) end * min(coalesce(f, 1)) v0,
           min(u) u
      from r where v is not null group by key, d),
  fin as (
    select key, d,
           round(case
             when key = 'wrist_temp_c' and u like '%f' then (v0 - 32) / 1.8
             when key in ('spo2', 'body_fat_pct') and v0 <= 1 then v0 * 100   -- fractions to percent
             else v0 end, 3) v
      from agg)
  insert into health_daily as t (user_id, date, metric, value)
  select uid, d, key, v from fin where v is not null
  -- 0029: a day's total only grows (an upload can carry part of its oldest day); averages take the latest.
  on conflict (user_id, date, metric) do update
     set value = case when t.metric in ('active_kcal', 'resting_kcal', 'exercise_min', 'stand_min', 'stand_hours',
                                        'move_min', 'flights', 'distance_km', 'daylight_min')
                      then greatest(t.value, excluded.value) else excluded.value end,
         updated_at = now()
   where t.value is distinct from (case when t.metric in ('active_kcal', 'resting_kcal', 'exercise_min', 'stand_min',
                                        'stand_hours', 'move_min', 'flights', 'distance_km', 'daylight_min')
                      then greatest(t.value, excluded.value) else excluded.value end);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.hae_daily(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.hae_daily(uuid, jsonb) from public, anon, authenticated;

create or replace function public.health_rollup(p_user uuid, d date) returns void
language plpgsql security definer set search_path = public as $$
declare
  src text;
  s_start timestamptz; s_end timestamptz; s_h numeric;
  h_ms numeric; h_n int; r numeric; r_sleep numeric; r_n int;
begin
  select coalesce(settings #>> '{health,sleepSourceContains}', 'watch') into src
    from user_settings where user_id = p_user;
  src := coalesce(src, 'watch');

  -- 0015: sleep time is the length of the UNION of the asleep stages, so stages that overlap (the Watch's stages
  -- plus an "Asleep" block from the phone or another app, all counted while the source arrives empty) are not
  -- counted twice.
  with s as (
    select start_at, end_at
      from health_samples
     where user_id = p_user and kind = 'sleep' and deleted_at is null
       and health_is_asleep(category)
       -- Shortcuts leaves the source empty for sleep on some phones: then all sleep counts.
       and (src = '' or coalesce(source, '') = '' or source ilike '%' || src || '%')
       and local_end >  (d - 1) + time '18:00'
       and local_end <= d + time '18:00'
       and end_at > start_at),
  o as (
    select start_at, end_at,
           max(end_at) over (order by start_at, end_at rows between unbounded preceding and 1 preceding) prev_end
      from s),
  g as (
    select start_at, end_at, sum(case when prev_end is null or start_at > prev_end then 1 else 0 end) over (order by start_at, end_at) grp
      from o),
  m as (select min(start_at) a, max(end_at) b from g group by grp)
  select min(a), max(b), sum(extract(epoch from b - a)) / 3600
    into s_start, s_end, s_h
    from m;

  if s_start is not null then
    select avg(value), count(*) into h_ms, h_n
      from health_samples
     where user_id = p_user and kind = 'hrv' and deleted_at is null
       and value between 5 and 250   -- 0012: other apps write HRV in other units (thousands); ignore those
       and start_at >= s_start and start_at <= s_end;
    -- Resting HR (0011): mean of the 5 lowest heart-rate readings while asleep, like sleep-based apps.
    -- 0028: how many sleeping readings the night has (the Shortcut sent only those before midnight).
    select count(*) into r_n from health_samples
     where user_id = p_user and kind = 'shr' and deleted_at is null and start_at >= s_start and start_at <= s_end;
    -- 0031: mean of the lowest 10% (at least 5), so a night with more readings no longer reads lower
    -- just because its minimum has more chances to dip.
    select avg(value) into r_sleep from (
      select value from health_samples
       where user_id = p_user and kind = 'shr' and deleted_at is null
         and start_at >= s_start and start_at <= s_end
       order by value limit greatest(5, ceil(r_n * 0.10)::int)) x
    having count(*) >= 5;
  end if;

  select value into r from health_samples
   where user_id = p_user and kind = 'rhr' and deleted_at is null and local_start::date = d
   order by start_at desc limit 1;
  -- Sleeping resting HR first; the Watch's own Resting Heart Rate only when there is none.
  r := coalesce(round(r_sleep, 1), r);

  if s_h is null and h_ms is null and r is null then return; end if;

  insert into recovery_days as t (id, user_id, date, sleep_h, sleep_start, sleep_end, hrv_ms, hrv_samples, resting_hr, rhr_samples)
  values (public.day_id(p_user, d), p_user, d, round(s_h, 2), s_start, s_end, round(h_ms, 1), nullif(h_n, 0), r, case when r_sleep is not null then r_n end)
  on conflict (user_id, date) where deleted_at is null do update set
    sleep_h     = coalesce(excluded.sleep_h, t.sleep_h),
    sleep_start = coalesce(excluded.sleep_start, t.sleep_start),
    sleep_end   = coalesce(excluded.sleep_end, t.sleep_end),
    hrv_ms      = coalesce(excluded.hrv_ms, t.hrv_ms),
    hrv_samples = coalesce(excluded.hrv_samples, t.hrv_samples),
    resting_hr  = coalesce(excluded.resting_hr, t.resting_hr),
    rhr_samples = case when excluded.resting_hr is not null then excluded.rhr_samples else t.rhr_samples end
  where (t.sleep_h, t.sleep_start, t.sleep_end, t.hrv_ms, t.hrv_samples, t.resting_hr, t.rhr_samples)
        is distinct from
        (coalesce(excluded.sleep_h, t.sleep_h), coalesce(excluded.sleep_start, t.sleep_start),
         coalesce(excluded.sleep_end, t.sleep_end), coalesce(excluded.hrv_ms, t.hrv_ms),
         coalesce(excluded.hrv_samples, t.hrv_samples), coalesce(excluded.resting_hr, t.resting_hr),
         case when excluded.resting_hr is not null then excluded.rhr_samples else t.rhr_samples end);
end $$;

revoke all on function public.health_rollup(uuid, date) from public;
revoke all on function public.health_rollup(uuid, date) from public;

create or replace function public.health_ingest_hae(jsonb) returns jsonb
language plpgsql security definer set search_path = public set statement_timeout = '30s' as $$
declare
  body jsonb := $1;
  token text;
  uid uuid;
  m jsonb;
  warn text[] := '{}';
  names text[];
  lines jsonb;
  res jsonb;
  c int := 0;
  agg text;
  summed boolean;
  skipped int := 0;
  bad text;
  shape jsonb;
  nd int := 0;
  daily_only boolean;
  nw int := 0;
  lo int := 0;
begin
  token := nullif(current_setting('request.headers', true), '')::json ->> 'x-health-token';
  select user_id into uid from health_tokens
   where token_hash = health_token_hash(coalesce(token, '')) and revoked_at is null and deleted_at is null;
  if uid is null then
    raise exception 'Unknown or revoked health token' using errcode = '28000';
  end if;
  -- Health Auto Export names the automation's Time Grouping in this header when Summarize Data is on.
  agg := lower(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'automation-aggregation', ''));
  if body ? 'data' and jsonb_typeof(body -> 'data') = 'object' then body := body -> 'data'; end if;
  m := case when jsonb_typeof(body -> 'metrics') = 'array' then body -> 'metrics' else '[]' end;
  -- 0031: Watch workouts (a fourth automation, "Gym workouts").
  if jsonb_typeof(body -> 'workouts') = 'array' then nw := hae_workouts(uid, body -> 'workouts'); end if;
  select array_agg(distinct lower(x ->> 'name')) into names from jsonb_array_elements(m) x;
  -- 0029: day (or longer) summaries carry only the extra metrics. Their heart rate, HRV, resting HR, sleep,
  -- steps, VO2 max and weight are daily averages dated midnight, not readings, so they are left out.
  -- Without the header: every reading of the upload dated exactly midnight means day summaries too.
  daily_only := agg ~ '(day|week|month|year)'
    or (agg = '' and jsonb_typeof(m) = 'array' and jsonb_array_length(m) > 0
        and not exists (select 1 from jsonb_array_elements(m) x, lateral jsonb_array_elements(
                          case when jsonb_typeof(x -> 'data') = 'array' then x -> 'data' else '[]' end) e
                         where coalesce(substr(hae_time(coalesce(e ->> 'date', e ->> 'startDate')), 12, 8), '') <> '00:00:00'));
  select coalesce(jsonb_agg(jsonb_build_object('name', x ->> 'name', 'units', x ->> 'units',
           'n', case when jsonb_typeof(x -> 'data') = 'array' then jsonb_array_length(x -> 'data') end,
           'first', x -> 'data' -> 0, 'last', x -> 'data' -> -1)), '[]')
    into shape from jsonb_array_elements(m) x;

  -- Every reading of the metrics the app uses, once: key, ISO times, number, stage, source.
  create temp table if not exists hae_r (k text, t0 text, t1 text, ts0 timestamptz, ts1 timestamptz, qty numeric, mx numeric, av numeric, val text, src text) on commit drop;
  truncate hae_r;
  insert into hae_r
  select k, t0, t1, t0::timestamptz, t1::timestamptz,
         case when jsonb_typeof(e -> 'qty') = 'number' then (e ->> 'qty')::numeric end,
         case when jsonb_typeof(e -> 'Max') = 'number' then (e ->> 'Max')::numeric end,
         case when jsonb_typeof(e -> 'Avg') = 'number' then (e ->> 'Avg')::numeric end,
         e ->> 'value',
         trim(translate(coalesce(e ->> 'source', ''), E';\r\n', '   '))
    from (select case lower(x ->> 'name')
                   when 'heart_rate_variability' then 'hrv' when 'resting_heart_rate' then 'rhr'
                   when 'weight_body_mass' then 'weight' when 'body_mass' then 'weight'
                   when 'vo2max' then 'vo2' when 'vo2_max' then 'vo2'
                   when 'sleep_analysis' then 'sleep' when 'heart_rate' then 'hr' when 'step_count' then 'steps'
                 end k,
                 lower(coalesce(x ->> 'units', '')) units, x -> 'data' d
            from jsonb_array_elements(m) x where jsonb_typeof(x -> 'data') = 'array') mt,
         lateral jsonb_array_elements(mt.d) e,
         lateral (select hae_time(coalesce(e ->> 'startDate', e ->> 'start', e ->> 'date')) t0,
                         hae_time(coalesce(e ->> 'endDate', e ->> 'end')) t1) tt
   where mt.k is not null and jsonb_typeof(e) = 'object' and tt.t0 is not null;
  -- Readings of used metrics whose time could not be read: counted and reported, not silent.
  select count(*), min(coalesce(e ->> 'startDate', e ->> 'start', e ->> 'date')) into skipped, bad
    from jsonb_array_elements(m) x, lateral jsonb_array_elements(x -> 'data') e
   where jsonb_typeof(x -> 'data') = 'array' and jsonb_typeof(e) = 'object'
     and lower(x ->> 'name') in ('heart_rate_variability', 'resting_heart_rate', 'weight_body_mass', 'body_mass',
           'vo2max', 'vo2_max', 'sleep_analysis', 'heart_rate', 'step_count')
     and hae_time(coalesce(e ->> 'startDate', e ->> 'start', e ->> 'date')) is null;
  if skipped > 0 then
    warn := warn || format('%s readings skipped: unreadable time "%s".', skipped, coalesce(bad, ''))::text;
  end if;
  if daily_only and exists (select 1 from hae_r) then
    truncate hae_r;
    warn := warn || 'Day summaries: heart rate, HRV, sleep, steps, VO2 max and weight are left out (the other automations send them).'::text;
  end if;
  create index if not exists hae_r_k_ts on hae_r (k, ts0);
  analyze hae_r;
  -- Pounds to kg.
  update hae_r set qty = round(qty * 0.45359237, 2)
   where k = 'weight' and exists (select 1 from jsonb_array_elements(m) x
     where lower(x ->> 'name') in ('weight_body_mass', 'body_mass') and lower(x ->> 'units') in ('lb', 'lbs'));

  -- Sleeping heart rate (0011): readings inside an asleep stage of this upload, saved here directly.
  insert into health_samples (user_id, kind, start_at, end_at, local_start, local_end, value, source)
  -- Sleep may come in its own automation, so stages already saved count too.
  with w as (select min(ts0) a, max(ts0) b from hae_r where k = 'hr'),
  s as materialized (
    select ts0, ts1 from hae_r where k = 'sleep' and ts1 is not null and health_is_asleep(val)
    union
    select hs.start_at, hs.end_at from health_samples hs, w
     where hs.user_id = uid and hs.kind = 'sleep' and hs.deleted_at is null and hs.end_at is not null
       and hs.end_at >= w.a and hs.start_at <= w.b and health_is_asleep(hs.category))
  select distinct on (h.ts0, h.src, h.v) uid, 'shr', h.ts0, null::timestamptz, left(h.t0, 19)::timestamp, null::timestamp, h.v, h.src
    from s
    join lateral (select ts0, t0, src, coalesce(qty, av) v from hae_r
                   where k = 'hr' and hae_r.ts0 between s.ts0 and s.ts1) h on true
   where h.v between 25 and 120
  on conflict do nothing;
  get diagnostics c = row_count;

  -- Steps: summarized uploads (minute/hour/day totals) are already de-duplicated across iPhone
  -- and Watch, so the day is their sum; raw readings are summed per device and the larger kept.
  summed := agg ~ '(minute|hour|day|week|month|year)'
    or exists (select 1 from hae_r where k = 'steps' and src like '%|%');

  -- Everything else as the Shortcut's "start;end;value;source" lines, for health_ingest.
  select coalesce(jsonb_object_agg(k, txt), '{}') into lines from (
    select k, string_agg(l, E'\n') txt from (
      select k, t0 || ';;' || qty || ';' || src l from hae_r where k in ('hrv', 'rhr', 'weight', 'vo2') and qty > 0
      union all
      select 'sleep', t0 || ';' || t1 || ';' || val || ';' || src from hae_r where k = 'sleep' and t1 is not null and coalesce(val, '') <> ''
      -- Hard efforts: the highest reading of each minute from 100 bpm up.
      union all
      select 'hr', min(t0) || ';;' || max(v) || ';' || min(src)
        from (select t0, src, coalesce(qty, mx, av) v from hae_r where k = 'hr') h
       where v between 100 and 250 group by left(t0, 16)
      -- Steps: one total per day and device; health_ingest keeps the larger one.
      union all
      select 'steps', min(t0) || ';;' || round(sum(qty)) || ';' || case when summed then 'Health' else min(src) end
        from hae_r where k = 'steps' and qty >= 0
       group by left(t0, 10), case when summed then '' else src end
    ) o where l is not null group by k) g;

  if exists (select 1 from jsonb_array_elements(m) x, jsonb_array_elements(x -> 'data') e
              where lower(x ->> 'name') = 'sleep_analysis' and e ? 'sleepStart' and not e ? 'value') then
    warn := warn || 'Sleep arrived summarized: turn Summarize Data off in the automation.'::text;
  end if;
  if jsonb_array_length(m) = 0 and jsonb_typeof(body -> 'workouts') is distinct from 'array' then
    warn := warn || 'No health metrics in this request.'::text;
  end if;

  -- 0031: heart rate under 100 is kept too while a logged gym or cardio session runs (or a Watch workout),
  -- so session strain sees the rest between sets. One reading a minute (its highest).
  insert into health_samples (user_id, kind, start_at, end_at, local_start, local_end, value, source)
  select uid, 'hr', min(h.ts0), null, left(min(h.t0), 19)::timestamp, null, max(h.v), min(h.src)
    from (select ts0, t0, src, coalesce(qty, mx, av) v from hae_r where k = 'hr') h
   where h.v between 30 and 99.999
     and (exists (select 1 from sessions s where s.user_id = uid and s.deleted_at is null and s.started_at is not null
                   and h.ts0 between s.started_at and coalesce(s.ended_at, s.started_at + interval '3 hours'))
       or exists (select 1 from cardio_sessions s where s.user_id = uid and s.deleted_at is null and s.started_at is not null
                   and h.ts0 between s.started_at and coalesce(s.ended_at, s.started_at + interval '2 hours'))
       or exists (select 1 from health_workouts w where w.user_id = uid and w.deleted_at is null
                   and h.ts0 between w.start_at and w.end_at))
   group by left(h.t0, 16)
  on conflict do nothing;
  get diagnostics lo = row_count;

  res := health_ingest(p_token => token, p_data => lines);
  nd := hae_daily(uid, m);
  res := (res - 'received') || jsonb_build_object('via', 'health-auto-export', 'sleeping_hr', c, 'summarized', summed,
    'metrics', to_jsonb(coalesce(names, '{}')), 'read', (select coalesce(jsonb_object_agg(k, n), '{}')
       from (select k, count(*) n from hae_r group by k) q), 'skipped', skipped, 'daily', nd, 'workouts', nw, 'session_hr_under_100', lo, 'warnings', to_jsonb(warn));
  insert into hae_uploads (user_id, aggregation, shape, result) values (uid, nullif(agg, ''), shape, res);
  delete from hae_uploads where user_id = uid and id not in
    (select id from hae_uploads where user_id = uid order by created_at desc, id desc limit 30);
  return res;
end $$;

revoke all on function public.health_ingest_hae(jsonb) from public;
grant execute on function public.health_ingest_hae(jsonb) to anon, authenticated;
grant execute on function public.health_ingest_hae(jsonb) to anon, authenticated;

-- Resting HR of every whole-night morning again, with the new rule.
do $$
declare x record;
begin
  for x in select user_id, date from public.recovery_days where deleted_at is null and rhr_samples >= 40 loop
    perform public.health_rollup(x.user_id, x.date);
  end loop;
end $$;

select date, round(hrv_ms) hrv, resting_hr rhr, rhr_samples from public.recovery_days
 where deleted_at is null and date >= current_date - 7 order by date desc;
