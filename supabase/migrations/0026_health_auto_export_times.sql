-- 0026: Health Auto Export times in 12-hour format, and a log of what each upload held.
-- On 16 Dec uploads were accepted (HTTP 200) but saved nothing: an iPhone set to 12-hour time
-- sends times like "2026-12-16 8:24:00 PM +0200" (often with a narrow space before PM), which
-- hae_time() did not read, so every reading was skipped without a warning.
-- Changes: hae_time() also reads AM/PM times, one-digit hours, missing seconds and fractions;
-- the import warns how many readings it skipped and why; each upload's shape (metric names,
-- counts, first and last reading) is kept in hae_uploads (last 30 per person) for checking.
-- Safe to run again. Deletes no rows except hae_uploads entries beyond the newest 30.

create or replace function public.hae_time(t text) returns text
language sql immutable parallel safe as $$
  select case
    when t ~ '^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2} ?[+-]\d{2}:?\d{2}$' then
      left(t, 10) || 'T' || substr(t, 12, 8) || left(regexp_replace(substr(t, 20), '[^0-9+-]', '', 'g'), 3)
        || ':' || right(regexp_replace(substr(t, 20), '[^0-9]', '', 'g'), 2)
    when t ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$' then left(t, 19) || '+00:00'
    else (
      -- Slow path: 12-hour times, one-digit hours, no seconds, fractions, odd spaces.
      select r[1] || 'T' || lpad((case
               when lower(r[5]) = 'p' and r[2]::int < 12 then r[2]::int + 12
               when lower(r[5]) = 'a' and r[2]::int = 12 then 0
               else r[2]::int end)::text, 2, '0')
             || ':' || r[3] || ':' || coalesce(r[4], '00')
             || case when upper(r[6]) = 'Z' then '+00:00'
                     else left(r[6], 3) || ':' || right(r[6], 2) end
        from regexp_match(translate(coalesce(t, ''), chr(160) || chr(8239) || chr(8201), '   '),
          '^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(?:([AaPp])\.?\s*[Mm]\.?)?\s*(Z|z|[+-]\d{2}:?\d{2})$') r
       where r is not null and r[2]::int < 24)
  end
$$;

-- What each upload held, for checking an upload that saved nothing. Owner can read their own.
create table if not exists public.hae_uploads (
  id          bigserial primary key,
  user_id     uuid not null references auth.users(id),
  created_at  timestamptz not null default now(),
  aggregation text,
  shape       jsonb,
  result      jsonb
);
create index if not exists hae_uploads_user_time on public.hae_uploads (user_id, created_at desc);
alter table public.hae_uploads enable row level security;
drop policy if exists hae_uploads_own on public.hae_uploads;
create policy hae_uploads_own on public.hae_uploads for select to authenticated using (user_id = auth.uid());
revoke all on public.hae_uploads from anon;
grant select on public.hae_uploads to authenticated;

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
  res := (res - 'received') || jsonb_build_object('via', 'health-auto-export', 'sleeping_hr', c, 'summarized', summed,
    'metrics', to_jsonb(coalesce(names, '{}')), 'read', (select coalesce(jsonb_object_agg(k, n), '{}')
       from (select k, count(*) n from hae_r group by k) q), 'skipped', skipped, 'warnings', to_jsonb(warn));
  insert into hae_uploads (user_id, aggregation, shape, result) values (uid, nullif(agg, ''), shape, res);
  delete from hae_uploads where user_id = uid and id not in
    (select id from hae_uploads where user_id = uid order by created_at desc, id desc limit 30);
  return res;
end $$;

revoke all on function public.health_ingest_hae(jsonb) from public;
grant execute on function public.health_ingest_hae(jsonb) to anon, authenticated;
