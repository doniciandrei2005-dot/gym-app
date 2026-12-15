-- 0016: the Monday 9:00 notification also gives last week's game line (on plan, streak, quests, level).
-- The app saves that line in user_settings.settings.gameStatus whenever it opens (0.36.0), so this only reads it.
-- Replaces health_ingest (same arguments as 0011). Safe to run again. Deletes no rows.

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
  gs jsonb;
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
  -- The app's game line for this week (0016), saved in the user's settings when the app opens.
  select settings -> 'gameStatus' into gs from user_settings where user_id = uid and deleted_at is null limit 1;
  msg := concat_ws(' · ',
    case when v is not null and v ->> 'verdict' <> 'unknown' then concat(v ->> 'label', case when v ->> 'score' is not null then ' (' || (v ->> 'score') || ')' end) end,
    case when rd.date is not null and rd.date <> current_date then to_char(rd.date, 'DD Mon') end,
    case when rd.sleep_h is not null then format('Sleep %sh%s', floor(rd.sleep_h), lpad(round((rd.sleep_h % 1) * 60)::text, 2, '0')) end,
    case when rd.hrv_ms is not null then format('HRV %s ms', round(rd.hrv_ms)) end,
    case when rd.resting_hr is not null then format('RHR %s', round(rd.resting_hr)) end,
    case when w is not null then format('%s kg', rtrim(rtrim(w::text, '0'), '.')) end,
    -- Monday (0009): last week's scorecard is ready in Stats.
    case when extract(isodow from current_date) = 1 then 'Scorecard ready' end,
    -- Monday (0016): last week's game line, as of the last time the app was opened that week.
    case when extract(isodow from current_date) = 1 and jsonb_typeof(gs) = 'object'
          and (gs ->> 'week') ~ '^\d{4}-\d{2}-\d{2}$' and (gs ->> 'week')::date = current_date - 7
      then format('Last week %s, streak %s, quests %s, level %s',
        case when (gs ->> 'met')::boolean then 'on plan' else 'not on plan yet' end,
        gs ->> 'streak', gs ->> 'quests', gs ->> 'level') end);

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
