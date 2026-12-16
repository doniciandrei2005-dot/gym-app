-- 0018: rest-over alert with the phone locked (web push).
-- - push_subscriptions: this phone's push address for the app (one row per phone), made when you switch the alert on.
-- - rest_alerts: one row per user with when the current rest ends; the app sets it when rest starts and clears it
--   on Skip or when the session ends.
-- - A job every 5 seconds calls the rest-push function only when a rest has ended and its alert is not sent yet.
--   The function sends the notification and marks it sent.
-- - push_config: the function's own keys (push keys, made on first use, and a token the job sends so only it can
--   ask for sends). No policies: only the server can read it.
-- Before this file: store the project address in the vault (docs/REST_PUSH.md, step 1).
-- Safe to run again. Deletes no rows.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null default auth.uid() references auth.users(id),
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index if not exists push_subscriptions_user on public.push_subscriptions(user_id);

create table if not exists public.rest_alerts (
  user_id uuid primary key default auth.uid() references auth.users(id),
  ends_at timestamptz,
  label text,
  sent_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.push_config (
  id int primary key default 1 check (id = 1),
  token text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  vapid_public text,
  vapid_private text
);
alter table public.push_config enable row level security;
insert into public.push_config (id) values (1) on conflict (id) do nothing;
-- The job's copy of the token, in the vault.
select vault.create_secret((select token from public.push_config where id = 1), 'rest_push_token')
 where not exists (select 1 from vault.secrets where name = 'rest_push_token');

alter table public.push_subscriptions enable row level security;
alter table public.rest_alerts enable row level security;
do $$
declare t text;
begin
  foreach t in array array['push_subscriptions', 'rest_alerts'] loop
    execute format('drop policy if exists own_select on public.%I', t);
    execute format('drop policy if exists own_insert on public.%I', t);
    execute format('drop policy if exists own_update on public.%I', t);
    execute format('create policy own_select on public.%I for select to authenticated using (user_id = auth.uid())', t);
    execute format('create policy own_insert on public.%I for insert to authenticated with check (user_id = auth.uid())', t);
    execute format('create policy own_update on public.%I for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;
grant select, insert, update on public.push_subscriptions, public.rest_alerts to authenticated;
-- The function reads and writes these with the server key.
grant select, insert, update on public.push_subscriptions, public.rest_alerts, public.push_config to service_role;

-- Calls the function only when there is something to send, so it is not woken every 5 seconds for nothing.
create or replace function public.rest_push_tick() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.rest_alerts where ends_at <= now() and ends_at > now() - interval '5 minutes' and sent_at is null) then
    perform net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/rest-push',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-rest-push-token', (select decrypted_secret from vault.decrypted_secrets where name = 'rest_push_token')),
      body := '{"send": true}'::jsonb,
      timeout_milliseconds := 5000);
  end if;
end $$;
revoke all on function public.rest_push_tick() from public, anon, authenticated;

select cron.unschedule('rest-push') where exists (select 1 from cron.job where jobname = 'rest-push');
select cron.schedule('rest-push', '5 seconds', 'select public.rest_push_tick()');

-- Check: should show the job, and two vault names (project_url, rest_push_token).
select jobname, schedule, active from cron.job where jobname = 'rest-push';
select name from vault.secrets where name in ('project_url', 'rest_push_token');
