-- 0023: Apple Health sync through the Health Auto Export app (replaces the iPhone Shortcut).
-- Health Auto Export's REST API automation POSTs its JSON ({"data":{"metrics":[...]}}) to
-- /rest/v1/rpc/health_ingest_hae with two headers: apikey (the public app key) and
-- x-health-token (the same Health key the Shortcut used). This function turns that JSON into the
-- Shortcut's "start;end;value;source" lines and hands them to health_ingest, so every rule
-- (sleep nights, HRV during sleep, sleeping resting HR, steps, weigh-ins) stays in one place.
-- Set the automation to "Summarize Data" OFF and Date Range "Default" (yesterday + today).
-- Safe to run again. Deletes no rows. The Shortcut keeps working too.

-- "2026-12-16 07:05:00 +0200" (Health Auto Export) -> "2026-12-16T07:05:00+02:00"; null if not a time.
create or replace function public.hae_time(t text) returns text
language sql immutable as $$
  select case when y ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$' then y end
    from (select case when x ~ 'Z$' then left(x, -1) || '+00:00'
                      else regexp_replace(x, '([+-]\d{2}):?(\d{2})$', '\1:\2') end y
            from (select regexp_replace(trim(coalesce(t, '')),
                           '^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(\.\d+)? ?', '\1T\2') x) a) b
$$;

-- Source names go inside ";"-separated lines: no ";" or line breaks.
create or replace function public.hae_src(t text) returns text
language sql immutable as $$ select trim(regexp_replace(coalesce(t, ''), '[;\r\n]+', ' ', 'g')) $$;

create or replace function public.health_ingest_hae(jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  body jsonb := $1;
  token text;
  m jsonb;
  warn text[] := '{}';
  names text[];
  lines jsonb;
  res jsonb;
begin
  -- The Health key comes in a header (Health Auto Export lets you add headers to the automation).
  token := nullif(current_setting('request.headers', true), '')::json ->> 'x-health-token';
  if body ? 'data' and jsonb_typeof(body -> 'data') = 'object' then body := body -> 'data'; end if;
  m := case when jsonb_typeof(body -> 'metrics') = 'array' then body -> 'metrics' else '[]' end;

  -- One row per reading: our key, ISO time, end time, number, text value (sleep stage), source.
  with metric as (
    select lower(x ->> 'name') nm, lower(coalesce(x ->> 'units', '')) units, x -> 'data' d
      from jsonb_array_elements(m) x
     where jsonb_typeof(x -> 'data') = 'array'),
  r as (
    select mt.nm, mt.units, e,
           hae_time(coalesce(e ->> 'startDate', e ->> 'start', e ->> 'date')) t0,
           hae_time(coalesce(e ->> 'endDate', e ->> 'end')) t1,
           hae_src(e ->> 'source') src
      from metric mt, jsonb_array_elements(mt.d) e
     where jsonb_typeof(e) = 'object'),
  num as (
    select nm, units, t0, t1, src, e,
           case when jsonb_typeof(e -> 'qty') = 'number' then (e ->> 'qty')::numeric end qty
      from r where t0 is not null),
  out as (
    -- HRV (SDNN, ms) and resting heart rate: every reading.
    select 'hrv' k, t0 || ';;' || qty || ';' || src l from num where nm = 'heart_rate_variability' and qty > 0
    union all
    select 'rhr', t0 || ';;' || qty || ';' || src from num where nm = 'resting_heart_rate' and qty > 0
    -- Weight in kg (the app sends pounds when the phone uses them).
    union all
    select 'weight', t0 || ';;' || round(case when units in ('lb', 'lbs') then qty * 0.45359237 else qty end, 2) || ';' || src
      from num where nm in ('weight_body_mass', 'body_mass', 'weight') and qty > 0
    union all
    select 'vo2', t0 || ';;' || qty || ';' || src from num where nm in ('vo2max', 'vo2_max') and qty > 0
    -- Sleep: one line per stage segment (Core, Deep, REM, Awake, In Bed, Asleep).
    union all
    select 'sleep', t0 || ';' || t1 || ';' || (e ->> 'value') || ';' || src
      from num where nm = 'sleep_analysis' and t1 is not null and coalesce(e ->> 'value', '') <> ''
    -- Hard efforts: the highest reading of each minute, from 100 bpm up (keeps workouts small).
    union all
    select 'hr', min(t0) || ';;' || max(v) || ';' || min(src)
      from (select t0, src, coalesce(qty, (e ->> 'Max')::numeric, (e ->> 'Avg')::numeric) v from num where nm = 'heart_rate') h
     where v between 100 and 250
     group by left(t0, 16)
    -- Sleeping heart rate: health_ingest keeps only readings inside last night's sleep.
    union all
    select 'shr', t0 || ';;' || v || ';' || src
      from (select t0, src, coalesce(qty, (e ->> 'Avg')::numeric) v from num where nm = 'heart_rate') h
     where v between 25 and 120
    -- Steps: one total per day and device (iPhone, Watch); health_ingest keeps the larger one.
    union all
    select 'steps', min(t0) || ';;' || round(sum(qty)) || ';' || src
      from num where nm = 'step_count' and qty >= 0
     group by left(t0, 10), src)
  select coalesce(jsonb_object_agg(k, txt), '{}') into lines
    from (select k, string_agg(l, E'\n') txt from out where l is not null group by k) g;

  select array_agg(distinct lower(x ->> 'name')) into names from jsonb_array_elements(m) x;
  if exists (select 1 from jsonb_array_elements(m) x, jsonb_array_elements(x -> 'data') e
              where lower(x ->> 'name') = 'sleep_analysis' and e ? 'sleepStart' and not e ? 'value') then
    warn := warn || 'Sleep arrived summarized: turn Summarize Data off in the automation.'::text;
  end if;
  if jsonb_array_length(m) = 0 then
    warn := warn || 'No health metrics in this request.'::text;
  end if;

  res := health_ingest(p_token => token, p_data => lines);
  return res || jsonb_build_object('via', 'health-auto-export', 'metrics', to_jsonb(coalesce(names, '{}')), 'warnings', to_jsonb(warn));
end $$;

revoke all on function public.health_ingest_hae(jsonb) from public;
grant execute on function public.health_ingest_hae(jsonb) to anon, authenticated;
