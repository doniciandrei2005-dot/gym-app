-- 0002_grants.sql : give the signed-in app user table privileges.
-- New Supabase projects no longer grant these by default. Row-level security still decides
-- WHICH rows are visible (only your own); DELETE is still never granted.
-- Paste into Supabase > SQL Editor > Run. Safe to run more than once.

grant usage on schema public to authenticated;

grant select, insert, update on
  public.user_settings, public.exercises, public.exercise_aliases, public.program_versions,
  public.template_slots, public.sessions, public.sets, public.e1rm_points, public.weigh_ins,
  public.recovery_days, public.steps, public.trips, public.party_days, public.health_tokens
to authenticated;

grant select on public.edit_history to authenticated;

-- Future tables made with setup_user_table() get the same grants.
create or replace function public.setup_user_table(t text) returns void
language plpgsql as $$
begin
  execute format('alter table public.%I enable row level security', t);
  execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
  execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()', t || '_touch', t);
  execute format('drop trigger if exists %I on public.%I', t || '_history', t);
  execute format('create trigger %I after update on public.%I for each row execute function public.log_edit()', t || '_history', t);
  execute format('drop policy if exists own_select on public.%I', t);
  execute format('create policy own_select on public.%I for select to authenticated using (user_id = auth.uid())', t);
  execute format('drop policy if exists own_insert on public.%I', t);
  execute format('create policy own_insert on public.%I for insert to authenticated with check (user_id = auth.uid())', t);
  execute format('drop policy if exists own_update on public.%I', t);
  execute format('create policy own_update on public.%I for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  execute format('revoke delete, truncate on public.%I from anon, authenticated', t);
  execute format('revoke all on public.%I from anon', t);
  execute format('grant select, insert, update on public.%I to authenticated', t);
end $$;
