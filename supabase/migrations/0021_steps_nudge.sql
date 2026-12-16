-- 0021: steps nudge (idea 69). Once a day, at the time in settings.notify.steps, if today's steps are behind the
-- day's pace, a notification says how far behind and what a walk would make up.
--
-- The server only knows steps when the Health Shortcut has run, so this only fires when today's steps were synced
-- in the last 2 hours (otherwise it would nag on stale numbers). Add a second Shortcut automation a little before
-- the nudge time (see docs/HEALTH_SHORTCUT.md).
--
-- Pace: the goal (settings.pushBrief.stepsGoal, saved by the app: your daily goal, or your 4-week average) spread
-- evenly from 07:00 to 22:00. Behind = under 85% of where the pace says you should be.
-- Separate from notify_tick (0020) so that function stays as it is; runs every 5 minutes.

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

select cron.unschedule('notify-steps') where exists (select 1 from cron.job where jobname = 'notify-steps');
select cron.schedule('notify-steps', '*/5 * * * *', 'select public.notify_steps_tick()');

-- Check: should list the job.
select 'job: ' || jobname from cron.job where jobname = 'notify-steps';
