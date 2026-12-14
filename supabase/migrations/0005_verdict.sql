-- 0005: the morning verdict in SQL, so the 9:00 Health sync can show it in its notification.
-- A port of src/rules/recovery.ts (score, baseline, HRV artifact, reduce flag, verdict).
-- Keep the two in step: the defaults below mirror src/config/defaults.ts (recovery), and
-- scripts/replay compares both on the same data. Adds functions only; no table changes, no row deleted.

-- Setting from user_settings.settings->'recovery', or the default.
create or replace function public.rv_num(s jsonb, k text, dflt numeric) returns numeric
language sql immutable as $$
  select case when s ? k then (s ->> k)::numeric else dflt end
$$;

-- Away (check-in or inside a trip, the day after it starts to its last day) or alcohol (check-in or a party the night before).
create or replace function public.rv_away(u uuid, d date) returns boolean
language sql stable set search_path = public as $$
  select coalesce((select away from recovery_days where user_id = u and date = d and deleted_at is null limit 1), false)
      or exists (select 1 from trips t where t.user_id = u and t.deleted_at is null and d > t.start_date and d <= t.end_date)
$$;
create or replace function public.rv_eligible(u uuid, d date) returns boolean
language sql stable set search_path = public as $$
  select not rv_away(u, d)
     and not coalesce((select alcohol from recovery_days where user_id = u and date = d and deleted_at is null limit 1), false)
     and not exists (select 1 from party_days p where p.user_id = u and p.deleted_at is null and p.date = d - 1)
$$;

-- Baseline: the last N eligible mornings with HRV or resting HR, up to 120 days back.
create or replace function public.rv_base(u uuid, d date, n_days int,
  out n int, out lm float8, out ls float8, out rm float8, out rs float8, out ssd float8)
language sql stable set search_path = public as $$
  with b as (
    select r.hrv_ms::float8 h, r.resting_hr::float8 rhr, r.sleep_h::float8 sl from recovery_days r
     where r.user_id = u and r.deleted_at is null and r.date < d and r.date >= d - 120
       and (coalesce(r.hrv_ms, 0) > 0 or coalesce(r.resting_hr, 0) > 0) and rv_eligible(u, r.date)
     order by r.date desc limit n_days)
  select count(*)::int,
    case when count(*) filter (where h > 0) >= 7 then avg(ln(h)) filter (where h > 0) end,
    case when count(*) filter (where h > 0) >= 7 then greatest(stddev_samp(ln(h)) filter (where h > 0), 0.05) end,
    case when count(*) filter (where rhr > 0) >= 7 then avg(rhr) filter (where rhr > 0) end,
    case when count(*) filter (where rhr > 0) >= 7 then greatest(stddev_samp(rhr) filter (where rhr > 0), 1) end,
    case when count(*) filter (where sl > 0) >= 7 then greatest(stddev_samp(sl) filter (where sl > 0), 0.5) else 0.75 end
  from b
$$;

create or replace function public.rv_artifact(h float8, rhr float8, lm float8, ls float8, rm float8) returns boolean
language sql immutable as $$
  select coalesce(h > 0 and lm is not null and rhr > 0 and rm is not null
    and abs((ln(h) - lm) / ls) > 2.5 and abs(rhr - rm) < 2, false)
$$;

-- Mean resting HR of the previous 7 home mornings that have one (30 days back).
create or replace function public.rv_prev_rhr(u uuid, d date) returns float8
language sql stable set search_path = public as $$
  select avg(x) from (select r.resting_hr::float8 x from recovery_days r
    where r.user_id = u and r.deleted_at is null and r.date < d and r.date >= d - 30 and r.resting_hr > 0 and not rv_away(u, r.date)
    order by r.date desc limit 7) s
$$;

create or replace function public.health_verdict(u uuid, d date) returns jsonb
language plpgsql stable set search_path = public as $$
declare
  s jsonb := coalesce((select settings -> 'recovery' from user_settings where user_id = u and deleted_at is null limit 1), '{}');
  n_days int := rv_num(s, 'baselineDays', 30);
  w_h float8 := coalesce((s #>> '{weights,hrv}')::float8, 0.5);
  w_r float8 := coalesce((s #>> '{weights,restingHr}')::float8, 0.3);
  w_s float8 := coalesce((s #>> '{weights,sleep}')::float8, 0.2);
  target float8 := rv_num(s, 'sleepTargetH', 8);
  scale float8 := rv_num(s, 'scoreScale', 15);
  short_h float8 := rv_num(s, 'shortSleepH', 7);
  rest_score float8 := rv_num(s, 'restScoreBelow', 40);
  rest_rhr float8 := rv_num(s, 'restRestingHrAbove', null);
  t_hrv float8 := rv_num(s, 'reduceHrvBelow', null);
  above float8 := rv_num(s, 'reduceRestingHrAboveMean', 3);
  within float8 := rv_num(s, 'reduceClearRestingHrWithin', 2);
  rest_after int := rv_num(s, 'restAfterReduceMornings', 3);
  rest_sleep float8 := rv_num(s, 'restSleepBelowH', 5);
  r recovery_days; p recovery_days; b record; bi record;
  el boolean; ign boolean; sc int; num float8 := 0; den float8 := 0; part float8;
  flag_on boolean := false; run int := 0; m float8; di date; verdict text := 'train'; reason text;
begin
  select * into r from recovery_days where user_id = u and date = d and deleted_at is null limit 1;
  if r.id is null or (coalesce(r.hrv_ms, 0) = 0 and coalesce(r.resting_hr, 0) = 0 and coalesce(r.sleep_h, 0) = 0 and r.illness is null) then
    return jsonb_build_object('verdict', 'unknown', 'label', 'No data yet', 'score', null);
  end if;
  select * into b from rv_base(u, d, n_days);
  el := rv_eligible(u, d);
  ign := rv_artifact(r.hrv_ms, r.resting_hr, b.lm, b.ls, b.rm);

  -- Score: 50 + scale x weighted z, clamped; needs HRV or resting HR.
  if r.hrv_ms > 0 and b.lm is not null and not ign then
    part := greatest(-3, least(3, (ln(r.hrv_ms) - b.lm) / b.ls)); num := num + w_h * part; den := den + w_h; end if;
  if r.resting_hr > 0 and b.rm is not null then
    part := greatest(-3, least(3, -(r.resting_hr - b.rm) / b.rs)); num := num + w_r * part; den := den + w_r; end if;
  if den > 0 then
    if r.sleep_h > 0 then
      part := greatest(-3, least(3, (r.sleep_h - target) / b.ssd)); num := num + w_s * part; den := den + w_s; end if;
    sc := round(greatest(0, least(100, 50 + scale * num / den))::numeric);
  end if;

  -- Reduce flag over the last 30 days.
  if t_hrv is not null then
    for i in reverse 30..0 loop
      di := d - i;
      select * into p from recovery_days where user_id = u and date = di and deleted_at is null limit 1;
      if p.hrv_ms > 0 and p.resting_hr > 0 and rv_eligible(u, di) then
        select * into bi from rv_base(u, di, n_days);
        m := rv_prev_rhr(u, di);
        if not rv_artifact(p.hrv_ms, p.resting_hr, bi.lm, bi.ls, bi.rm) and m is not null then
          if not flag_on then
            if p.hrv_ms < t_hrv and p.resting_hr > m + above and exists (
                select 1 from recovery_days q where q.user_id = u and q.date = di - 1 and q.deleted_at is null
                   and q.hrv_ms > 0 and q.hrv_ms < t_hrv and rv_eligible(u, di - 1)) then flag_on := true; end if;
          elsif p.hrv_ms >= t_hrv and abs(p.resting_hr - m) <= within then
            flag_on := false;
          end if;
        end if;
      end if;
      run := case when flag_on then run + 1 else 0 end;
    end loop;
  end if;

  if r.illness = 'fever_aches_chest' then verdict := 'rest'; reason := 'Fever, aches or chest symptoms';
  elsif rest_sleep is not null and r.sleep_h is not null and r.sleep_h < rest_sleep then verdict := 'rest'; reason := format('Slept under %s h', rest_sleep);
  elsif el and rest_rhr is not null and r.resting_hr > rest_rhr and sc is not null and sc < rest_score then verdict := 'rest'; reason := 'Resting HR high and score low';
  elsif flag_on and run >= rest_after then verdict := 'rest'; reason := format('Reduce flag on %s mornings in a row', run);
  elsif flag_on then verdict := 'reduce'; reason := 'HRV low two mornings with resting HR up';
  elsif (r.sleep_h is not null and r.sleep_h < short_h) or r.illness = 'cold_above_neck' then verdict := 'train_excluded';
    reason := case when r.illness = 'cold_above_neck' then 'Cold above the neck' else format('Slept under %s h', short_h) end;
  end if;
  return jsonb_build_object('verdict', verdict, 'score', sc, 'reason', reason, 'eligible', el, 'hrv_ignored', ign,
    'label', case verdict when 'train' then 'Good to train' when 'train_excluded' then 'Train, but it won''t count'
      when 'reduce' then 'Go lighter today' when 'rest' then 'Rest today' end);
end $$;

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
  -- Today's verdict first, when this morning has data (0005).
  if rd.date = current_date then v := health_verdict(uid, rd.date); end if;
  msg := concat_ws(' · ',
    case when v is not null and v ->> 'verdict' <> 'unknown' then concat(v ->> 'label', case when v ->> 'score' is not null then ' (' || (v ->> 'score') || ')' end) end,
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
    'verdict', v,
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
revoke all on function public.health_verdict(uuid, date) from public;
revoke all on function public.rv_base(uuid, date, int) from public;
revoke all on function public.rv_eligible(uuid, date) from public;
revoke all on function public.rv_away(uuid, date) from public;
revoke all on function public.rv_prev_rhr(uuid, date) from public;
revoke all on function public.health_ingest(text, text, text, text, text, text, jsonb) from public;
grant execute on function public.health_ingest(text, text, text, text, text, text, jsonb) to anon, authenticated;
