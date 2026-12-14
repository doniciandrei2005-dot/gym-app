-- 0003: Apple Health sync.
-- The phone's Shortcut calls public.health_ingest(token, data) with the publishable key.
-- The token is checked against health_tokens (only its SHA-256 hash is stored), then raw samples
-- are saved to health_samples and turned into recovery_days, steps and weigh_ins.
-- Safe to run again. Deletes no rows.

-- ---------------------------------------------------------------- raw samples
create table if not exists public.health_samples (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id),
  kind         text not null check (kind in ('hrv','sleep','rhr','weight','steps')),
  start_at     timestamptz not null,
  end_at       timestamptz,
  local_start  timestamp not null,   -- wall-clock time on the phone when recorded
  local_end    timestamp,
  value        numeric,              -- ms, bpm, kg, steps; null for sleep
  category     text,                 -- sleep stage as the phone names it
  source       text,                 -- device or app that wrote it
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);
create unique index if not exists health_samples_u on public.health_samples
  (user_id, kind, start_at, coalesce(end_at, start_at), coalesce(source, ''), coalesce(category, ''), coalesce(value, -1));
create index if not exists health_samples_local on public.health_samples (user_id, kind, local_start);
select public.setup_user_table('health_samples');

-- ---------------------------------------------------------------- helpers
-- Hex SHA-256 of a token (same as the app computes in the browser).
create or replace function public.health_token_hash(t text) returns text
language sql immutable as $$ select encode(sha256(convert_to(t, 'UTF8')), 'hex') $$;

-- Splits the Shortcut's text: one sample per line, "start;end;value;source" (end may be empty).
-- Dates are ISO 8601 with offset, e.g. 2026-12-14T03:12:00+02:00.
create or replace function public.health_parse(body text)
returns table (start_at timestamptz, end_at timestamptz, local_start timestamp, local_end timestamp, val text, source text)
language sql stable as $$
  select
    trim(f[1])::timestamptz,
    nullif(trim(f[2]), '')::timestamptz,
    left(trim(f[1]), 19)::timestamp,
    nullif(left(trim(f[2]), 19), '')::timestamp,
    nullif(trim(f[3]), ''),
    nullif(trim(f[4]), '')
  from (select string_to_array(l, ';') f
        from regexp_split_to_table(coalesce(body, ''), E'\r?\n') l
        where trim(l) <> '') x
  where trim(f[1]) ~ '^\d{4}-\d{2}-\d{2}T'
$$;

-- Numbers may arrive with a decimal comma or a unit ("68,4 ms").
create or replace function public.health_num(t text) returns numeric
language sql immutable as $$
  select nullif(substring(replace(coalesce(t, ''), ',', '.') from '-?[0-9]+(?:\.[0-9]+)?'), '')::numeric
$$;

-- Is a sleep sample "asleep" (not in bed / awake)? English names from Shortcuts.
create or replace function public.health_is_asleep(cat text) returns boolean
language sql immutable as $$
  select lower(coalesce(cat, '')) !~ '(in ?bed|awake|treaz|în pat|in pat)'
$$;

-- Turns "hrv = a\nb\nrhr = c" (how Shortcuts writes a dictionary as text) into {"hrv":"a\nb","rhr":"c"}.
create or replace function public.health_unwrap_text(t text) returns jsonb
language plpgsql immutable as $$
declare
  l text; k text := null; m text[];
  acc jsonb := '{}'; buf text := '';
begin
  foreach l in array regexp_split_to_array(coalesce(t, ''), E'\r?\n') loop
    m := regexp_match(l, '^\s*(hrv|rhr|weight|sleep|steps)\s*[=:]\s*(.*)$', 'i');
    if m is not null then
      if k is not null then acc := acc || jsonb_build_object(k, buf); end if;
      k := lower(m[1]); buf := m[2];
    elsif k is not null then
      buf := buf || E'\n' || l;
    end if;
  end loop;
  if k is not null then acc := acc || jsonb_build_object(k, buf); end if;
  return acc;
end $$;

-- ---------------------------------------------------------------- daily rollup
-- Rebuilds sleep, HRV and resting HR for one user's morning d from the raw samples.
-- The night belongs to the morning it ends on (asleep segments ending between 18:00 the day before and 18:00 on d).
create or replace function public.health_rollup(p_user uuid, d date) returns void
language plpgsql security definer set search_path = public as $$
declare
  src text;
  s_start timestamptz; s_end timestamptz; s_h numeric;
  h_ms numeric; h_n int; r numeric;
begin
  select coalesce(settings #>> '{health,sleepSourceContains}', 'watch') into src
    from user_settings where user_id = p_user;
  src := coalesce(src, 'watch');

  select min(start_at), max(end_at), sum(extract(epoch from end_at - start_at)) / 3600
    into s_start, s_end, s_h
    from health_samples
   where user_id = p_user and kind = 'sleep' and deleted_at is null
     and health_is_asleep(category)
     -- Shortcuts leaves the source empty for sleep on some phones: then all sleep counts.
     and (src = '' or coalesce(source, '') = '' or source ilike '%' || src || '%')
     and local_end >  (d - 1) + time '18:00'
     and local_end <= d + time '18:00';

  if s_start is not null then
    select avg(value), count(*) into h_ms, h_n
      from health_samples
     where user_id = p_user and kind = 'hrv' and deleted_at is null
       and start_at >= s_start and start_at <= s_end;
  end if;

  select value into r from health_samples
   where user_id = p_user and kind = 'rhr' and deleted_at is null and local_start::date = d
   order by start_at desc limit 1;

  if s_h is null and h_ms is null and r is null then return; end if;

  insert into recovery_days as t (user_id, date, sleep_h, sleep_start, sleep_end, hrv_ms, hrv_samples, resting_hr)
  values (p_user, d, round(s_h, 2), s_start, s_end, round(h_ms, 1), nullif(h_n, 0), r)
  on conflict (user_id, date) where deleted_at is null do update set
    sleep_h     = coalesce(excluded.sleep_h, t.sleep_h),
    sleep_start = coalesce(excluded.sleep_start, t.sleep_start),
    sleep_end   = coalesce(excluded.sleep_end, t.sleep_end),
    hrv_ms      = coalesce(excluded.hrv_ms, t.hrv_ms),
    hrv_samples = coalesce(excluded.hrv_samples, t.hrv_samples),
    resting_hr  = coalesce(excluded.resting_hr, t.resting_hr)
  where (t.sleep_h, t.sleep_start, t.sleep_end, t.hrv_ms, t.hrv_samples, t.resting_hr)
        is distinct from
        (coalesce(excluded.sleep_h, t.sleep_h), coalesce(excluded.sleep_start, t.sleep_start),
         coalesce(excluded.sleep_end, t.sleep_end), coalesce(excluded.hrv_ms, t.hrv_ms),
         coalesce(excluded.hrv_samples, t.hrv_samples), coalesce(excluded.resting_hr, t.resting_hr));
end $$;

-- ---------------------------------------------------------------- entry point for the Shortcut
-- p_data keys (all optional, text, one sample per line "start;end;value;source"):
--   hrv, sleep (value = stage name), rhr, weight, steps (one line per day: "day start;;steps;").
-- Older two-argument version (replaced by the one below). Dropping a function removes no data.
drop function if exists public.health_ingest(text, jsonb);
-- The Shortcut sends each type as its own top-level Text field (hrv, rhr, weight, sleep, steps).
-- p_data (a dictionary holding the same keys) is still accepted.
create or replace function public.health_ingest(
  p_token text, hrv text default null, rhr text default null, weight text default null,
  sleep text default null, steps text default null, p_data jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  uid uuid; tok uuid;
  n int := 0; c int;
  days date[];
  d date;
  rd recovery_days;
  w numeric;
  msg text;
  raw text;
begin
  p_data := coalesce(p_data, '{}'::jsonb);
  select id, user_id into tok, uid from health_tokens
   where token_hash = health_token_hash(coalesce(p_token, ''))
     and revoked_at is null and deleted_at is null;
  if uid is null then
    raise exception 'Unknown or revoked health token' using errcode = '28000';
  end if;
  -- Shortcuts may send the dictionary as a JSON string: unwrap it.
  if jsonb_typeof(p_data) = 'string' then
    begin
      p_data := (p_data #>> '{}')::jsonb;
    exception when others then
      -- Or as the text of a Shortcuts dictionary: "hrv = line\nline\nrhr = line...".
      p_data := health_unwrap_text(p_data #>> '{}');
    end;
  end if;
  if jsonb_typeof(p_data) <> 'object' then p_data := '{}'; end if;
  p_data := p_data || jsonb_strip_nulls(jsonb_build_object('hrv', health_ingest.hrv, 'rhr', health_ingest.rhr, 'weight', health_ingest.weight, 'sleep', health_ingest.sleep, 'steps', health_ingest.steps));
  if not exists (select 1 from jsonb_object_keys(coalesce(p_data, '{}')) k where k in ('hrv','rhr','weight','sleep','steps')) then
    raw := left(p_data #>> '{}', 300);
  end if;

  update health_tokens set last_used_at = now()
   where id = tok and (last_used_at is null or last_used_at < now() - interval '1 hour');

  -- HRV, resting HR, weight: value samples.
  insert into health_samples (user_id, kind, start_at, end_at, local_start, local_end, value, source)
  select uid, k.kind, p.start_at, p.end_at, p.local_start, p.local_end, health_num(p.val), p.source
    from (values ('hrv'), ('rhr'), ('weight')) k(kind),
         lateral health_parse(p_data ->> k.kind) p
   where health_num(p.val) is not null
  on conflict do nothing;
  get diagnostics c = row_count; n := n + c;

  -- Sleep: stage name in the value field.
  insert into health_samples (user_id, kind, start_at, end_at, local_start, local_end, category, source)
  select uid, 'sleep', p.start_at, p.end_at, p.local_start, p.local_end, p.val, p.source
    from health_parse(p_data ->> 'sleep') p
   where p.end_at is not null
  on conflict do nothing;
  get diagnostics c = row_count; n := n + c;

  -- Steps: one total per day, the latest number wins.
  insert into steps as t (user_id, date, steps)
  select uid, p.local_start::date, max(health_num(p.val))::int
    from health_parse(p_data ->> 'steps') p
   where health_num(p.val) is not null
   group by p.local_start::date
  on conflict (user_id, date) where deleted_at is null do update set steps = excluded.steps
  where t.steps is distinct from excluded.steps;

  -- Weight: each reading is a weigh-in.
  insert into weigh_ins (user_id, measured_at, date, weight_kg, source, external_id)
  select uid, p.start_at, p.local_start::date, round(health_num(p.val), 2), 'health', p.start_at::text
    from health_parse(p_data ->> 'weight') p
   where health_num(p.val) between 20 and 400
  on conflict (user_id, source, external_id) where external_id is not null do nothing;

  -- Rebuild every morning this sync touched.
  select array_agg(distinct x) into days from (
    select case when local_end::time > time '18:00' then local_end::date + 1 else local_end::date end x
      from health_parse(p_data ->> 'sleep') where local_end is not null
    union select local_start::date from health_parse(p_data ->> 'hrv')
    union select local_start::date from health_parse(p_data ->> 'rhr')
  ) s where x is not null;
  foreach d in array coalesce(days, '{}') loop
    perform health_rollup(uid, d);
  end loop;

  -- Short summary for the phone's notification.
  select * into rd from recovery_days
   where user_id = uid and deleted_at is null
     and (sleep_h is not null or hrv_ms is not null or resting_hr is not null)
   order by date desc limit 1;
  select weight_kg into w from weigh_ins
   where user_id = uid and deleted_at is null order by measured_at desc limit 1;
  msg := concat_ws(' · ',
    case when rd.date is not null and rd.date <> current_date then to_char(rd.date, 'DD Mon') end,
    case when rd.sleep_h is not null then format('Sleep %sh%s', floor(rd.sleep_h), lpad(round((rd.sleep_h % 1) * 60)::text, 2, '0')) end,
    case when rd.hrv_ms is not null then format('HRV %s ms', round(rd.hrv_ms)) end,
    case when rd.resting_hr is not null then format('RHR %s', round(rd.resting_hr)) end,
    case when w is not null then format('%s kg', rtrim(rtrim(w::text, '0'), '.')) end);

  return jsonb_build_object(
    'ok', true,
    'new_samples', n,
    'days', coalesce(array_length(days, 1), 0),
    'morning', rd.date,
    'message', coalesce(nullif(msg, ''), 'Synced, no new data'),
    -- What arrived, to check the Shortcut: per key its JSON type, line count and first line.
    'received', (select jsonb_object_agg(k, jsonb_build_object(
        'type', jsonb_typeof(p_data -> k),
        'lines', (select count(*) from regexp_split_to_table(coalesce(p_data ->> k, ''), E'\r?\n') l where trim(l) <> ''),
        'first', left(split_part(coalesce(p_data ->> k, ''), E'\n', 1), 120)))
      from unnest(array['hrv','rhr','weight','sleep','steps']) k),
    'data_type', jsonb_typeof(p_data),
    'raw', raw);
end $$;

-- Only the entry point is callable from outside, by anyone holding a valid token.
revoke all on function public.health_ingest(text, text, text, text, text, text, jsonb) from public;
revoke all on function public.health_rollup(uuid, date) from public;
grant execute on function public.health_ingest(text, text, text, text, text, text, jsonb) to anon, authenticated;
grant execute on function public.health_token_hash(text) to authenticated;

-- Rebuild every morning that has raw samples (safe to run again; changes only sleep/HRV/RHR columns).
select count(*) as mornings_rebuilt from (
  select public.health_rollup(user_id, d)
    from (select distinct user_id,
                 case when kind = 'sleep' and local_end::time > time '18:00' then local_end::date + 1
                      when kind = 'sleep' then local_end::date
                      else local_start::date end d
            from public.health_samples where deleted_at is null and kind in ('sleep','hrv','rhr')) x
) y;
