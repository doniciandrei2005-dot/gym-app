-- 0020: morning and evening notifications, water and caffeine log, Claude coach link.
-- - push_outbox: notifications waiting to go out. The rest-push job (0018) now also sends these within seconds.
--   The app adds one row for "Send a test"; notify_tick adds the morning and evening ones.
-- - push_log: which planned notification went out on which local day (each goes once a day).
-- - notify_tick(): every minute. Reads each user's settings (notify: what is on, times, quiet hours;
--   pushBrief: what the app worked out the last time it opened: time zone, next session, kcal, bedtime, strength model).
--   Morning: at the morning time, once last night's data is in (or 2 h later without it): score, the day, expected
--   strength, kcal and protein, and "no weigh-in yet". Evening: 30 min before tonight's bedtime: bedtime, sleep debt,
--   creatine not ticked. Nothing during quiet hours (a morning push then waits until they end).
-- - intake_logs: water (ml) and caffeine (mg) taps, one row per tap.
-- - coach_tokens: the secret in your Claude connector address (only its SHA-256 is kept). The coach function
--   (supabase/functions/coach) reads your data with it, read only.
-- Before this file: 0018. After it: redeploy rest-push and deploy coach (docs/COACH.md). Safe to run again. Deletes no rows.

create table if not exists public.push_outbox (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id),
  title text not null check (length(title) <= 80),
  body text not null check (length(body) <= 300),
  tag text check (length(tag) <= 40),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists push_outbox_due on public.push_outbox(created_at) where sent_at is null;

create table if not exists public.push_log (
  user_id uuid not null references auth.users(id),
  kind text not null,
  day date not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, kind, day)
);

create table if not exists public.intake_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  kind text not null check (kind in ('water', 'caffeine')),
  taken_at timestamptz not null default now(),
  date date not null,
  amount numeric(6,1) not null check (amount > 0 and amount <= 5000),
  source text not null default 'app',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists intake_logs_day on public.intake_logs(user_id, date);

create table if not exists public.coach_tokens (
  token_hash text primary key,
  user_id uuid not null default auth.uid() references auth.users(id),
  label text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

-- intake_logs is a normal user table: updated_at, edit history, policies (0001).
select public.setup_user_table('intake_logs');
alter table public.push_outbox enable row level security;
alter table public.push_log enable row level security;
alter table public.intake_logs enable row level security;
alter table public.coach_tokens enable row level security;
do $$
declare t text;
begin
  foreach t in array array['push_outbox', 'push_log', 'intake_logs', 'coach_tokens'] loop
    execute format('drop policy if exists own_select on public.%I', t);
    execute format('drop policy if exists own_insert on public.%I', t);
    execute format('drop policy if exists own_update on public.%I', t);
    execute format('create policy own_select on public.%I for select to authenticated using (user_id = auth.uid())', t);
  end loop;
  foreach t in array array['push_outbox', 'intake_logs', 'coach_tokens'] loop
    execute format('create policy own_insert on public.%I for insert to authenticated with check (user_id = auth.uid())', t);
  end loop;
  foreach t in array array['intake_logs', 'coach_tokens'] loop
    execute format('create policy own_update on public.%I for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;
grant select, insert on public.push_outbox to authenticated;
grant usage on sequence public.push_outbox_id_seq to authenticated;
grant select on public.push_log to authenticated;
grant select, insert, update on public.intake_logs, public.coach_tokens to authenticated;
grant select, update on public.push_outbox to service_role;
grant select, update on public.coach_tokens to service_role;

-- "HH:MM" text to a time, with a fallback.
create or replace function public.notify_time(t text, fallback time) returns time
language sql immutable as $$
  select case when t ~ '^\d{1,2}:\d{2}$' then t::time else fallback end
$$;

-- True when `t` is inside quiet hours from `a` to `b` (which may run over midnight).
create or replace function public.notify_quiet(t time, a time, b time) returns boolean
language sql immutable as $$
  select case when a is null or b is null or a = b then false
              when a < b then t >= a and t < b
              else t >= a or t < b end
$$;

-- Minutes from `s` to `t` on a 24 h clock (0 to 1439), so windows can run over midnight.
create or replace function public.notify_since(t time, s time) returns numeric
language sql immutable as $$
  select mod((extract(epoch from (t - s)) / 60 + 1440)::numeric, 1440)
$$;

create or replace function public.notify_tick() returns void
language plpgsql security definer set search_path = public as $$
declare
  r record;
  st jsonb; n jsonb; br jsonb;
  tz text; loc timestamp; d date; t time;
  qa time; qb time; mt time; bed time;
  rd record; v jsonb; parts text[]; body text;
  sc numeric; ex numeric; m jsonb; w boolean; cr boolean;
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
    if notify_since(t, mt) < 90
       and not exists (select 1 from push_log where user_id = r.user_id and kind = 'evening' and day = d) then
      parts := '{}';
      if coalesce((n -> 'evening' ->> 'on')::boolean, true) and bed is not null then
        parts := parts || format('In bed by %s', to_char(bed, 'HH24:MI'));
        if (br ->> 'debt') ~ '^\d+(\.\d+)?$' and (br ->> 'debt')::numeric >= 1 then
          parts := parts || format('sleep debt %s h', br ->> 'debt');
        end if;
      end if;
      -- Creatine not ticked today, for someone who takes it.
      cr := coalesce((n -> 'creatine')::boolean, true)
        and exists (select 1 from nutrition_days where user_id = r.user_id and deleted_at is null and creatine and date >= d - 7 and date < d)
        and not exists (select 1 from nutrition_days where user_id = r.user_id and deleted_at is null and creatine and date = d);
      if cr then parts := parts || 'creatine not ticked'::text; end if;
      if coalesce(array_length(parts, 1), 0) > 0 then
        body := array_to_string(parts, ' · ');
        body := upper(left(body, 1)) || substr(body, 2);
        insert into push_outbox (user_id, title, body, tag) values (r.user_id, 'Tonight', left(body, 300), 'evening');
      end if;
      insert into push_log (user_id, kind, day) values (r.user_id, 'evening', d) on conflict do nothing;
    end if;
  end loop;
end $$;
revoke all on function public.notify_tick() from public, anon, authenticated;

-- The 5-second job now also wakes the function for waiting notifications.
create or replace function public.rest_push_tick() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.rest_alerts where ends_at <= now() and ends_at > now() - interval '5 minutes' and sent_at is null)
     or exists (select 1 from public.push_outbox where sent_at is null and created_at > now() - interval '30 minutes') then
    perform net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/rest-push',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-rest-push-token', (select decrypted_secret from vault.decrypted_secrets where name = 'rest_push_token')),
      body := '{"send": true}'::jsonb,
      timeout_milliseconds := 5000);
  end if;
end $$;
revoke all on function public.rest_push_tick() from public, anon, authenticated;

select cron.unschedule('notify') where exists (select 1 from cron.job where jobname = 'notify');
select cron.schedule('notify', '* * * * *', 'select public.notify_tick()');

-- Check: should list the four tables and the notify job.
select table_name from information_schema.tables where table_schema = 'public'
   and table_name in ('push_outbox', 'push_log', 'intake_logs', 'coach_tokens')
union all select 'job: ' || jobname from cron.job where jobname = 'notify';
