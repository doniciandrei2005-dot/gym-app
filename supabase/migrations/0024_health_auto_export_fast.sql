-- 0024: faster Health Auto Export import (replaces health_ingest_hae from 0023).
-- A 7-day manual export (10-16 Dec) timed out and the database restarted: 0023 handed every
-- heart-rate reading from 25 to 120 bpm to health_ingest as text, which then compared each one
-- with every sleep stage. Now:
-- - sleeping heart rate is matched to last night's asleep stages here, with a range join, and
--   saved directly; health_ingest gets no 'shr' text;
-- - only the metrics the app uses are read, and times are converted with plain string slicing;
-- - one call may run at most 30 s, so a huge upload fails cleanly instead of overloading the database.
-- Same results as 0023. Safe to run again. Deletes no rows.

-- "2026-12-16 07:05:00 +0200" (Health Auto Export) -> "2026-12-16T07:05:00+02:00"; null if not a time.
create or replace function public.hae_time(t text) returns text
language sql immutable parallel safe as $$
  select case
    when t ~ '^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2} ?[+-]\d{2}:?\d{2}$' then
      left(t, 10) || 'T' || substr(t, 12, 8) || left(regexp_replace(substr(t, 20), '[^0-9+-]', '', 'g'), 3)
        || ':' || right(regexp_replace(substr(t, 20), '[^0-9]', '', 'g'), 2)
    when t ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$' then left(t, 19) || '+00:00'
  end
$$;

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
begin
  token := nullif(current_setting('request.headers', true), '')::json ->> 'x-health-token';
  select user_id into uid from health_tokens
   where token_hash = health_token_hash(coalesce(token, '')) and revoked_at is null and deleted_at is null;
  if uid is null then
    raise exception 'Unknown or revoked health token' using errcode = '28000';
  end if;
  if body ? 'data' and jsonb_typeof(body -> 'data') = 'object' then body := body -> 'data'; end if;
  m := case when jsonb_typeof(body -> 'metrics') = 'array' then body -> 'metrics' else '[]' end;
  select array_agg(distinct lower(x ->> 'name')) into names from jsonb_array_elements(m) x;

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
  create index if not exists hae_r_k_ts on hae_r (k, ts0);
  analyze hae_r;
  -- Pounds to kg.
  update hae_r set qty = round(qty * 0.45359237, 2)
   where k = 'weight' and exists (select 1 from jsonb_array_elements(m) x
     where lower(x ->> 'name') in ('weight_body_mass', 'body_mass') and lower(x ->> 'units') in ('lb', 'lbs'));

  -- Sleeping heart rate (0011): readings inside an asleep stage of this upload, saved here directly.
  insert into health_samples (user_id, kind, start_at, end_at, local_start, local_end, value, source)
  with s as materialized (
    select ts0, ts1 from hae_r where k = 'sleep' and ts1 is not null and health_is_asleep(val))
  select distinct on (h.ts0, h.src, h.v) uid, 'shr', h.ts0, null::timestamptz, left(h.t0, 19)::timestamp, null::timestamp, h.v, h.src
    from s
    join lateral (select ts0, t0, src, coalesce(qty, av) v from hae_r
                   where k = 'hr' and hae_r.ts0 between s.ts0 and s.ts1) h on true
   where h.v between 25 and 120
  on conflict do nothing;
  get diagnostics c = row_count;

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
      select 'steps', min(t0) || ';;' || round(sum(qty)) || ';' || src from hae_r where k = 'steps' and qty >= 0
       group by left(t0, 10), src
    ) o where l is not null group by k) g;

  if exists (select 1 from jsonb_array_elements(m) x, jsonb_array_elements(x -> 'data') e
              where lower(x ->> 'name') = 'sleep_analysis' and e ? 'sleepStart' and not e ? 'value') then
    warn := warn || 'Sleep arrived summarized: turn Summarize Data off in the automation.'::text;
  end if;
  if jsonb_array_length(m) = 0 then warn := warn || 'No health metrics in this request.'::text; end if;

  res := health_ingest(p_token => token, p_data => lines);
  return (res - 'received') || jsonb_build_object('via', 'health-auto-export', 'sleeping_hr', c,
    'metrics', to_jsonb(coalesce(names, '{}')), 'warnings', to_jsonb(warn));
end $$;

revoke all on function public.health_ingest_hae(jsonb) from public;
grant execute on function public.health_ingest_hae(jsonb) to anon, authenticated;
