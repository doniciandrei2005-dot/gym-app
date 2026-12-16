-- 0029: a daily-summary upload ("Gym extras") never changes heart, sleep, steps or weight (16 Dec).
-- The first extras upload had the core metrics ticked too; as day summaries they were saved as readings at
-- midnight and moved that morning's HRV (47 -> 50). The import now leaves the core metrics out of any upload
-- summarized by day or longer (the extra metrics are still saved). The rows that upload added are hidden
-- (deleted_at set, nothing removed) and 15-16 Dec worked out again.
-- Also: a day's total (active energy, distance...) keeps its larger value, as an upload can carry only part of
-- its oldest day.
-- Safe to run again.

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
        ('vo2_max', 'vo2max', false), ('vo2max', 'vo2max', false)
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
                                        'move_min', 'flights', 'distance_km')
                      then greatest(t.value, excluded.value) else excluded.value end,
         updated_at = now()
   where t.value is distinct from (case when t.metric in ('active_kcal', 'resting_kcal', 'exercise_min', 'stand_min',
                                        'stand_hours', 'move_min', 'flights', 'distance_km')
                      then greatest(t.value, excluded.value) else excluded.value end);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.hae_daily(uuid, jsonb) from public, anon, authenticated;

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
  if jsonb_array_length(m) = 0 then warn := warn || 'No health metrics in this request.'::text; end if;

  res := health_ingest(p_token => token, p_data => lines);
  nd := hae_daily(uid, m);
  res := (res - 'received') || jsonb_build_object('via', 'health-auto-export', 'sleeping_hr', c, 'summarized', summed,
    'metrics', to_jsonb(coalesce(names, '{}')), 'read', (select coalesce(jsonb_object_agg(k, n), '{}')
       from (select k, count(*) n from hae_r group by k) q), 'skipped', skipped, 'daily', nd, 'warnings', to_jsonb(warn));
  insert into hae_uploads (user_id, aggregation, shape, result) values (uid, nullif(agg, ''), shape, res);
  delete from hae_uploads where user_id = uid and id not in
    (select id from hae_uploads where user_id = uid order by created_at desc, id desc limit 30);
  return res;
end $$;

revoke all on function public.health_ingest_hae(jsonb) from public;
grant execute on function public.health_ingest_hae(jsonb) to anon, authenticated;


-- Hide what the 16 Dec 21:17 extras upload added: readings dated exactly midnight, created in that minute.
update public.health_samples set deleted_at = now()
 where deleted_at is null and created_at >= '2026-12-16 19:16:30+00' and created_at < '2026-12-16 19:19:00+00'
   and local_start::time = time '00:00';
update public.weigh_ins set deleted_at = now()
 where deleted_at is null and created_at >= '2026-12-16 19:16:30+00' and created_at < '2026-12-16 19:19:00+00'
   and source = 'health';

do $$
declare x record;
begin
  for x in select distinct user_id from public.recovery_days where date >= '2026-12-14' loop
    perform public.health_rollup(x.user_id, '2026-12-15');
    perform public.health_rollup(x.user_id, '2026-12-16');
  end loop;
end $$;

select date, sleep_h, round(hrv_ms) hrv, resting_hr rhr, rhr_samples from public.recovery_days
 where deleted_at is null order by date desc limit 3;
