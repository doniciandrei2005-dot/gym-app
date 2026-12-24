-- 0036: ride alerts with the phone locked (idea 99).
-- - ride_alerts: one row per user with the changes of the ride you are on (when, title, text). The app writes the list
--   when a ride starts, again after a pause or a skip, and empties it at the end.
-- - rest_push_tick (every 5 seconds, 0018/0020) now first moves the due ones to push_outbox, which rest-push sends.
--   One that is over 30 seconds late is dropped, so a late "Hard" never arrives in the easy part.
-- Before this file: 0020. After it: redeploy rest-push (it lets ride alerts expire after a minute; works without too).
-- Safe to run again. Deletes no rows.

create table if not exists public.ride_alerts (
  user_id uuid primary key default auth.uid() references auth.users(id),
  alerts jsonb not null default '[]' check (jsonb_typeof(alerts) = 'array' and jsonb_array_length(alerts) <= 40),
  sent int not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.ride_alerts enable row level security;
drop policy if exists own_select on public.ride_alerts;
drop policy if exists own_insert on public.ride_alerts;
drop policy if exists own_update on public.ride_alerts;
create policy own_select on public.ride_alerts for select to authenticated using (user_id = auth.uid());
create policy own_insert on public.ride_alerts for insert to authenticated with check (user_id = auth.uid());
create policy own_update on public.ride_alerts for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update on public.ride_alerts to authenticated;

create or replace function public.ride_push_due() returns void
language plpgsql security definer set search_path = public as $$
declare r record; a jsonb; t timestamptz; n int;
begin
  for r in select user_id, alerts, sent from ride_alerts
            where sent < jsonb_array_length(alerts) and updated_at > now() - interval '4 hours' for update skip locked loop
    n := r.sent;
    begin
      while n < jsonb_array_length(r.alerts) loop
        a := r.alerts -> n;
        t := (a ->> 'at')::timestamptz;
        exit when t > now() + interval '2 seconds';
        n := n + 1;
        if t > now() - interval '30 seconds' then
          insert into push_outbox (user_id, title, body, tag)
          values (r.user_id, left(coalesce(a ->> 'title', 'Ride'), 80), left(coalesce(a ->> 'body', ''), 300), 'ride');
        end if;
      end loop;
      update ride_alerts set sent = n where user_id = r.user_id;
    exception when others then
      -- A list that can't be read must not stop the other alerts: give up on it.
      update ride_alerts set sent = jsonb_array_length(r.alerts) where user_id = r.user_id;
    end;
  end loop;
end $$;
revoke all on function public.ride_push_due() from public, anon, authenticated;

create or replace function public.rest_push_tick() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.ride_push_due();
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

-- Check: the table with row security on, and the job that runs it.
select c.relname as "table", c.relrowsecurity as "row security", (select count(*) from cron.job where jobname = 'rest-push' and active) as "job on"
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'ride_alerts';
