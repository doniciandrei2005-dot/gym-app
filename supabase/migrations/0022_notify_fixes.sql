-- 0022: two fixes to the notifications (0020, 0021). Safe to run again. Deletes no rows. Changes no tables.
-- - Evening: with a bedtime after 23:00 the reminder's window runs past midnight, and on the new date it was sent a
--   second time (with "creatine not ticked" for the new day). It now belongs to the evening it started on.
-- - Steps nudge: it waits for a fresh sync, but a sync with the same step count didn't change the steps row, so a
--   quiet afternoon looked like no sync and the nudge never came. It now also counts the Health Shortcut's last run.
-- Before this file: 0021.

create or replace function public.notify_tick() returns void
language plpgsql security definer set search_path = public as $$
declare
  r record;
  st jsonb; n jsonb; br jsonb;
  tz text; loc timestamp; d date; t time;
  qa time; qb time; mt time; bed time;
  rd record; v jsonb; parts text[]; body text;
  sc numeric; ex numeric; m jsonb; w boolean; cr boolean; ed date;
begin
  for r in
    select us.user_id, us.settings from user_settings us
     where us.deleted_at is null
       and exists (select 1 from push_subscriptions p where p.user_id = us.user_id and p.revoked_at is null)
  loop
    st := r.settings;
    n := coalesce(st -> 'notify', '{}'::jsonb);
    br := coalesce(st -> 'pushBrief', '{}'::jsonb);
    tz := coalesce(nullif(br ->> 'tz', ''), 'UTC');
    if not exists (select 1 from pg_timezone_names where name = tz) then tz := 'UTC'; end if;
    loc := now() at time zone tz;
    d := loc::date; t := loc::time;
    qa := case when coalesce((n -> 'quiet' ->> 'on')::boolean, false) then notify_time(n -> 'quiet' ->> 'from', null) end;
    qb := case when qa is not null then notify_time(n -> 'quiet' ->> 'to', null) end;
    if notify_quiet(t, qa, qb) then continue; end if;

    -- Morning.
    mt := notify_time(n -> 'morning' ->> 'time', time '09:00');
    if coalesce((n -> 'morning' ->> 'on')::boolean, true) and notify_since(t, mt) < 360
       and not exists (select 1 from push_log where user_id = r.user_id and kind = 'morning' and day = d) then
      select * into rd from recovery_days where user_id = r.user_id and date = d and deleted_at is null limit 1;
      if (rd.date is not null and (rd.sleep_h is not null or rd.hrv_ms is not null)) or notify_since(t, mt) >= 120 then
        parts := '{}';
        v := case when rd.date is not null then health_verdict(r.user_id, d) end;
        sc := nullif(v ->> 'score', '')::numeric;
        if v is not null and v ->> 'verdict' <> 'unknown' then
          parts := parts || concat(v ->> 'label', case when sc is not null then ' (' || sc::int || ')' end);
        else
          parts := parts || 'Last night''s data is not in yet'::text;
        end if;
        if coalesce(v ->> 'verdict', '') = 'rest' then
          parts := parts || 'Rest day'::text;
        elsif nullif(br ->> 'next', '') is not null then
          parts := parts || (br ->> 'next' || ' day');
          -- Expected strength from the app's own model, with this morning's score and sleep put in.
          m := br -> 'model';
          if jsonb_typeof(m) = 'object' and sc is not null then
            ex := coalesce((m ->> 'rest')::numeric, 0)
              + coalesce((m ->> 'bScore')::numeric, 0) * (sc - coalesce((m ->> 'mScore')::numeric, sc))
              + case when rd.sleep_h is not null then coalesce((m ->> 'bSleep')::numeric, 0)
                  * (rd.sleep_h - coalesce((m ->> 'goal')::numeric, 8) - coalesce((m ->> 'mSleep')::numeric, 0)) else 0 end;
            parts := parts || format('expected %s%s%%', case when ex >= 0 then '+' else '' end, round(ex, 1));
          end if;
        end if;
        if (br ->> 'kcal') ~ '^\d+$' then
          parts := parts || format('%s kcal%s', to_char((br ->> 'kcal')::int, 'FM9,999'), case when (br ->> 'protein') ~ '^\d+$' then ', ' || (br ->> 'protein') || ' g protein' else '' end);
        end if;
        -- No weigh-in yet, for someone who weighs in most days.
        if coalesce((n -> 'weighIn')::boolean, true)
           and not exists (select 1 from weigh_ins where user_id = r.user_id and date = d and deleted_at is null)
           and (select count(distinct date) from weigh_ins where user_id = r.user_id and deleted_at is null and date >= d - 14) >= 7 then
          parts := parts || 'No weigh-in yet'::text;
        end if;
        body := array_to_string(parts, ' · ');
        insert into push_log (user_id, kind, day) values (r.user_id, 'morning', d) on conflict do nothing;
        insert into push_outbox (user_id, title, body, tag) values (r.user_id, 'Today', left(body, 300), 'morning');
      end if;
    end if;

    -- Evening: 30 minutes before tonight's bedtime (the app's last bedtime target), else at the evening time.
    bed := notify_time(br ->> 'bed', null);
    mt := coalesce(bed - interval '30 minutes', notify_time(n -> 'evening' ->> 'time', time '22:00'));
    -- The evening this window belongs to: the date it opened on, so a window that runs past midnight
    -- (bedtime after 23:00) doesn't send a second time on the new date (0022).
    ed := (loc - make_interval(mins => notify_since(t, mt)::int))::date;
    if notify_since(t, mt) < 90
       and not exists (select 1 from push_log where user_id = r.user_id and kind = 'evening' and day = ed) then
      parts := '{}';
      if coalesce((n -> 'evening' ->> 'on')::boolean, true) and bed is not null then
        parts := parts || format('In bed by %s', to_char(bed, 'HH24:MI'));
        if (br ->> 'debt') ~ '^\d+(\.\d+)?$' and (br ->> 'debt')::numeric >= 1 then
          parts := parts || format('sleep debt %s h', br ->> 'debt');
        end if;
      end if;
      -- Creatine not ticked today, for someone who takes it.
      cr := coalesce((n -> 'creatine')::boolean, true)
        and exists (select 1 from nutrition_days where user_id = r.user_id and deleted_at is null and creatine and date >= ed - 7 and date < ed)
        and not exists (select 1 from nutrition_days where user_id = r.user_id and deleted_at is null and creatine and date = ed);
      if cr then parts := parts || 'creatine not ticked'::text; end if;
      if coalesce(array_length(parts, 1), 0) > 0 then
        body := array_to_string(parts, ' · ');
        body := upper(left(body, 1)) || substr(body, 2);
        insert into push_outbox (user_id, title, body, tag) values (r.user_id, 'Tonight', left(body, 300), 'evening');
      end if;
      insert into push_log (user_id, kind, day) values (r.user_id, 'evening', ed) on conflict do nothing;
    end if;
  end loop;
end $$;
revoke all on function public.notify_tick() from public, anon, authenticated;

create or replace function public.notify_steps_tick() returns void
language plpgsql security definer set search_path = public as $$
declare
  r record;
  n jsonb; br jsonb;
  tz text; loc timestamp; d date; t time;
  qa time; qb time; at time;
  goal int; got int; synced timestamptz; pace numeric; behind int; mins int; body text;
begin
  for r in
    select us.user_id, us.settings from user_settings us
     where us.deleted_at is null
       and coalesce((us.settings -> 'notify' -> 'steps' ->> 'on')::boolean, false)
       and exists (select 1 from push_subscriptions p where p.user_id = us.user_id and p.revoked_at is null)
  loop
    n := r.settings -> 'notify';
    br := coalesce(r.settings -> 'pushBrief', '{}'::jsonb);
    tz := coalesce(nullif(br ->> 'tz', ''), 'UTC');
    if not exists (select 1 from pg_timezone_names where name = tz) then tz := 'UTC'; end if;
    loc := now() at time zone tz;
    d := loc::date; t := loc::time;
    qa := case when coalesce((n -> 'quiet' ->> 'on')::boolean, false) then notify_time(n -> 'quiet' ->> 'from', null) end;
    qb := case when qa is not null then notify_time(n -> 'quiet' ->> 'to', null) end;
    if notify_quiet(t, qa, qb) then continue; end if;
    at := notify_time(n -> 'steps' ->> 'time', time '18:00');
    -- Within 2 hours after the time, once a day.
    if notify_since(t, at) >= 120 then continue; end if;
    if exists (select 1 from push_log where user_id = r.user_id and kind = 'steps' and day = d) then continue; end if;
    goal := case when (br ->> 'stepsGoal') ~ '^\d+$' then (br ->> 'stepsGoal')::int end;
    if goal is null or goal < 1000 then continue; end if;
    select max(s.steps), max(s.updated_at) into got, synced from steps s where s.user_id = r.user_id and s.date = d and s.deleted_at is null;
    -- A sync that brought the same step count leaves the row untouched, so also count the Health Shortcut's last
    -- run (0022): otherwise a quiet afternoon, the case the nudge is for, looked like no sync at all.
    if synced is not null then
      synced := greatest(synced, (select max(h.last_used_at) from health_tokens h where h.user_id = r.user_id and h.revoked_at is null));
    end if;
    -- No fresh sync: wait (the window above keeps trying for 2 hours).
    if synced is null or synced < now() - interval '2 hours' then continue; end if;
    pace := goal * least(1, greatest(0, extract(epoch from (t - time '07:00')) / extract(epoch from (time '22:00' - time '07:00'))));
    insert into push_log (user_id, kind, day) values (r.user_id, 'steps', d) on conflict do nothing;
    if coalesce(got, 0) >= pace * 0.85 then continue; end if;
    behind := goal - coalesce(got, 0);
    -- About 100 steps a minute walking.
    mins := greatest(10, round(behind / 100.0 / 5) * 5);
    body := format('%s steps so far, %s to go for %s. A %s-minute walk gets you there.',
      to_char(coalesce(got, 0), 'FM99,999'), to_char(behind, 'FM99,999'), to_char(goal, 'FM99,999'), mins);
    insert into push_outbox (user_id, title, body, tag) values (r.user_id, 'Steps', body, 'steps');
  end loop;
end $$;
revoke all on function public.notify_steps_tick() from public, anon, authenticated;

-- Check: should say 2.
select count(*) as fixed from pg_proc where proname in ('notify_tick', 'notify_steps_tick');
