-- 0038: experiments on yourself (idea 127).
-- - experiments: one row per test. The draw (which evening gets which version), the times and the number of nights are
--   written once at the start and can't be changed after, so a result can't be steered.
-- - notify_experiment_tick(): every 5 minutes. On a drawn evening, at the test's reminder time, one notification with
--   tonight's version. Nothing in quiet hours or after 2 hours.
-- - backup_export: the weekly backup now has experiments, and intake_logs (water and caffeine), which it missed.
-- - service_role may read experiments, for the coach. After this file: redeploy the coach function.
-- Before this file: 0037. Safe to run again. Deletes no rows.

create table if not exists public.experiments (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id),
  kind        text not null check (kind in ('dinner')),
  start_date  date not null,
  last_date   date not null,
  config      jsonb not null check (jsonb_typeof(config) = 'object'),
  draw        text not null check (draw ~ '^[ab]{4,120}$'),
  nights      int not null check (nights between 8 and 60),
  marks       jsonb not null default '{}'::jsonb check (jsonb_typeof(marks) = 'object'),
  remind_at   text check (remind_at is null or remind_at ~ '^\d{2}:\d{2}$'),
  ended_on    date,
  end_reason  text check (end_reason in ('done', 'stopped')),
  result      jsonb,
  seen        boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index if not exists experiments_user on public.experiments (user_id, start_date);
select public.setup_user_table('experiments');
grant select on public.experiments to service_role;

-- What was fixed at the start stays fixed.
create or replace function public.experiments_lock() returns trigger
language plpgsql as $$
begin
  if (new.kind, new.start_date, new.config, new.draw, new.nights) is distinct from (old.kind, old.start_date, old.config, old.draw, old.nights) then
    raise exception 'A test''s draw, times and number of nights are fixed once it has started';
  end if;
  return new;
end $$;
drop trigger if exists experiments_lock on public.experiments;
create trigger experiments_lock before update on public.experiments for each row execute function public.experiments_lock();

create or replace function public.notify_experiment_tick() returns void
language plpgsql security definer set search_path = public as $$
declare
  r record; n jsonb; tz text; loc timestamp; d date; t time; qa time; qb time; arm text; body text;
begin
  for r in
    select x.user_id, x.start_date, x.last_date, x.draw, x.config, x.remind_at, us.settings
      from experiments x join user_settings us on us.user_id = x.user_id and us.deleted_at is null
     where x.deleted_at is null and x.ended_on is null and x.remind_at is not null
       -- A day either side, whatever the time zone; the exact day is checked below.
       and x.start_date <= current_date + 1 and x.last_date >= current_date - 1
       and exists (select 1 from push_subscriptions p where p.user_id = x.user_id and p.revoked_at is null)
  loop
    n := coalesce(r.settings -> 'notify', '{}'::jsonb);
    tz := coalesce(nullif(r.settings -> 'pushBrief' ->> 'tz', ''), 'UTC');
    if not exists (select 1 from pg_timezone_names where name = tz) then tz := 'UTC'; end if;
    loc := now() at time zone tz;
    d := loc::date; t := loc::time;
    if d < r.start_date or d > r.last_date or d - r.start_date >= length(r.draw) then continue; end if;
    qa := case when coalesce((n -> 'quiet' ->> 'on')::boolean, false) then notify_time(n -> 'quiet' ->> 'from', null) end;
    qb := case when qa is not null then notify_time(n -> 'quiet' ->> 'to', null) end;
    if notify_quiet(t, qa, qb) then continue; end if;
    if notify_since(t, notify_time(r.remind_at, time '17:30')) >= 120 then continue; end if;
    -- On a trip the night doesn't count, so don't ask for anything.
    if exists (select 1 from trips p where p.user_id = r.user_id and p.deleted_at is null and d between p.start_date and p.end_date) then continue; end if;
    insert into push_log (user_id, kind, day) values (r.user_id, 'experiment', d) on conflict do nothing;
    if not found then continue; end if;
    arm := substr(r.draw, d - r.start_date + 1, 1);
    body := case arm when 'a' then format('Tonight: early dinner, finished by %s.', r.config ->> 'a')
                     else format('Tonight: late dinner, finished around %s. Same food as usual.', r.config ->> 'b') end;
    insert into push_outbox (user_id, title, body, tag) values (r.user_id, 'Your test', left(body, 300), 'experiment');
  end loop;
end $$;
revoke all on function public.notify_experiment_tick() from public, anon, authenticated;

select cron.unschedule('notify-experiment') where exists (select 1 from cron.job where jobname = 'notify-experiment');
select cron.schedule('notify-experiment', '*/5 * * * *', 'select public.notify_experiment_tick()');

create or replace function public.backup_export(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid; tok uuid; t text; rows jsonb; out jsonb := '{}';
begin
  select id, user_id into tok, uid from health_tokens
   where token_hash = health_token_hash(coalesce(p_token, ''))
     and scope = 'backup' and revoked_at is null and deleted_at is null;
  if uid is null then
    raise exception 'Unknown or revoked backup key' using errcode = '28000';
  end if;
  update health_tokens set last_used_at = now() where id = tok;
  -- Same tables and order as src/lib/tables.ts (USER_TABLES); soft-deleted rows included, like the app's export.
  foreach t in array array['user_settings','exercises','exercise_aliases','program_versions','template_slots',
      'sessions','sets','e1rm_points','weigh_ins','recovery_days','steps','trips','party_days',
      'foods','recipe_items','recipe_batches','food_entries','nutrition_days','nutrition_targets','intake_logs',
      'checkins','measurements','photos','cardio_sessions','vo2max','week_actions','experiments',
      'health_samples','health_tokens','edit_history'] loop
    if t = 'edit_history' then
      -- Key hashes also sit in the edit history of health_tokens: leave them out there too.
      select coalesce(jsonb_agg(jsonb_set(jsonb_set(to_jsonb(x), '{old_row}', x.old_row - 'token_hash'), '{new_row}', x.new_row - 'token_hash') order by x.id), '[]')
        into rows from edit_history x where x.user_id = uid;
    else
      execute format('select coalesce(jsonb_agg(to_jsonb(x) - ''token_hash'' order by x.id), ''[]'') from %I x where x.user_id = $1', t)
        into rows using uid;
    end if;
    out := out || jsonb_build_object(t, rows);
  end loop;
  return jsonb_build_object('format', 'gym-app-export', 'version', 1, 'app', 'backup-shortcut',
    'exported_at', now(), 'tables', out);
end $$;

revoke all on function public.backup_export(text) from public;
grant execute on function public.backup_export(text) to anon, authenticated;

-- Check: the table with row security on, and the job that runs.
select c.relname as "table", c.relrowsecurity as "row security", (select count(*) from cron.job where jobname = 'notify-experiment' and active) as "job on"
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'experiments';
