-- 0011: morning resting HR from last night's heart rate (15 Dec), ready by the 9:00 sync.
-- - health_samples accepts kind 'shr': heart-rate readings sent by the Shortcut as `shr`, kept only while asleep
--   (the Shortcut sends sleep in the same sync).
-- - A morning's resting HR = mean of the 5 lowest readings while asleep. The Watch's Resting Heart Rate
--   is used only when there are fewer than 5 sleep readings.
-- Safe to run again. Deletes no rows (dropping the old function signature removes no data).

alter table public.health_samples drop constraint if exists health_samples_kind_check;
alter table public.health_samples add constraint health_samples_kind_check
  check (kind in ('hrv','sleep','rhr','weight','steps','hr','shr'));

drop function if exists public.health_ingest(text, text, text, text, text, text, text, text, jsonb);

create or replace function public.health_ingest(
  p_token text, hrv text default null, rhr text default null, weight text default null,
  sleep text default null, steps text default null, hr text default null, vo2 text default null,
  shr text default null, p_data jsonb default null) returns jsonb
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
  v jsonb;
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
  p_data := p_data || jsonb_strip_nulls(jsonb_build_object('hrv', health_ingest.hrv, 'rhr', health_ingest.rhr, 'weight', health_ingest.weight, 'sleep', health_ingest.sleep, 'steps', health_ingest.steps,
    'hr', health_ingest.hr, 'vo2', health_ingest.vo2, 'shr', health_ingest.shr));
  if not exists (select 1 from jsonb_object_keys(coalesce(p_data, '{}')) k where k in ('hrv','rhr','weight','sleep','steps','hr','vo2','shr')) then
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

  -- Heart rate (0009): only readings from 100 bpm up, enough to find hard efforts.
  insert into health_samples (user_id, kind, start_at, end_at, local_start, local_end, value, source)
  select uid, 'hr', p.start_at, p.end_at, p.local_start, p.local_end, health_num(p.val), p.source
    from health_parse(p_data ->> 'hr') p
   where health_num(p.val) between 100 and 250
  on conflict do nothing;
  get diagnostics c = row_count; n := n + c;

  -- Sleeping heart rate (0011): heart-rate readings sent as shr, kept only when taken while asleep
  -- (inside an asleep stage sent in this same sync), for the morning resting HR.
  insert into health_samples (user_id, kind, start_at, end_at, local_start, local_end, value, source)
  with sl as materialized (
    select s.start_at, s.end_at from health_parse(p_data ->> 'sleep') s
     where s.end_at is not null and health_is_asleep(s.val))
  select uid, 'shr', p.start_at, p.end_at, p.local_start, p.local_end, health_num(p.val), p.source
    from health_parse(p_data ->> 'shr') p
   where health_num(p.val) between 25 and 120
     and exists (select 1 from sl where p.start_at >= sl.start_at and p.start_at <= sl.end_at)
  on conflict do nothing;
  get diagnostics c = row_count; n := n + c;

  -- VO2max (0009): the day's last reading; never replaces one you typed.
  insert into vo2max as t (user_id, date, value, exact, source)
  select distinct on (p.local_start::date) uid, p.local_start::date, round(health_num(p.val), 1), true, 'health'
    from health_parse(p_data ->> 'vo2') p
   where health_num(p.val) > 0 and health_num(p.val) < 100
   order by p.local_start::date, p.local_start desc
  on conflict (user_id, date) where deleted_at is null do update set value = excluded.value
  where t.source = 'health' and t.value is distinct from excluded.value;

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
  -- Today's verdict first, when this morning has data (0005).
  if rd.date = current_date then v := health_verdict(uid, rd.date); end if;
  msg := concat_ws(' · ',
    case when v is not null and v ->> 'verdict' <> 'unknown' then concat(v ->> 'label', case when v ->> 'score' is not null then ' (' || (v ->> 'score') || ')' end) end,
    case when rd.date is not null and rd.date <> current_date then to_char(rd.date, 'DD Mon') end,
    case when rd.sleep_h is not null then format('Sleep %sh%s', floor(rd.sleep_h), lpad(round((rd.sleep_h % 1) * 60)::text, 2, '0')) end,
    case when rd.hrv_ms is not null then format('HRV %s ms', round(rd.hrv_ms)) end,
    case when rd.resting_hr is not null then format('RHR %s', round(rd.resting_hr)) end,
    case when w is not null then format('%s kg', rtrim(rtrim(w::text, '0'), '.')) end,
    -- Monday (0009): last week's scorecard is ready in Stats.
    case when extract(isodow from current_date) = 1 then 'Scorecard ready' end);

  return jsonb_build_object(
    'ok', true,
    'new_samples', n,
    'days', coalesce(array_length(days, 1), 0),
    'morning', rd.date,
    'verdict', v,
    'message', coalesce(nullif(msg, ''), 'Synced, no new data'),
    -- What arrived, to check the Shortcut: per key its JSON type, line count and first line.
    'received', (select jsonb_object_agg(k, jsonb_build_object(
        'type', jsonb_typeof(p_data -> k),
        'lines', (select count(*) from regexp_split_to_table(coalesce(p_data ->> k, ''), E'\r?\n') l where trim(l) <> ''),
        'first', left(split_part(coalesce(p_data ->> k, ''), E'\n', 1), 120)))
      from unnest(array['hrv','rhr','weight','sleep','steps','hr','vo2','shr']) k),
    'data_type', jsonb_typeof(p_data),
    'raw', raw);
end $$;

revoke all on function public.health_ingest(text, text, text, text, text, text, text, text, text, jsonb) from public;
grant execute on function public.health_ingest(text, text, text, text, text, text, text, text, text, jsonb) to anon, authenticated;

create or replace function public.health_rollup(p_user uuid, d date) returns void
language plpgsql security definer set search_path = public as $$
declare
  src text;
  s_start timestamptz; s_end timestamptz; s_h numeric;
  h_ms numeric; h_n int; r numeric; r_sleep numeric;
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
    -- Resting HR (0011): mean of the 5 lowest heart-rate readings while asleep, like sleep-based apps.
    select avg(value) into r_sleep from (
      select value from health_samples
       where user_id = p_user and kind = 'shr' and deleted_at is null
         and start_at >= s_start and start_at <= s_end
       order by value limit 5) x
    having count(*) >= 5;
  end if;

  select value into r from health_samples
   where user_id = p_user and kind = 'rhr' and deleted_at is null and local_start::date = d
   order by start_at desc limit 1;
  -- Sleeping resting HR first; the Watch's own Resting Heart Rate only when there is none.
  r := coalesce(round(r_sleep, 1), r);

  if s_h is null and h_ms is null and r is null then return; end if;

  insert into recovery_days as t (id, user_id, date, sleep_h, sleep_start, sleep_end, hrv_ms, hrv_samples, resting_hr)
  values (public.day_id(p_user, d), p_user, d, round(s_h, 2), s_start, s_end, round(h_ms, 1), nullif(h_n, 0), r)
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

revoke all on function public.health_rollup(uuid, date) from public;
