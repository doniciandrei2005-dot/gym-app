-- 0034: a bigger Claude coach (19 Dec, coach list ideas 1-10).
-- - coach_tokens.scope: 'read' (look only) or 'coach' (can also suggest changes, log and keep notes).
-- - coach_snapshots: the app's own numbers (score, verdict, e1RM, stalls, next session, tips, week and month
--   summaries, your rules), saved by the app when Today opens, so the coach reads what you see. One row per user.
-- - coach_proposals: changes the coach suggests (swap, sets, reps, rest, add, remove, order, deload, kcal target).
--   Nothing changes until you tap Apply in the app.
-- - coach_notes: short notes the coach keeps between chats; you can see and delete them in Settings.
-- - coach_log: everything the coach proposed or added, with Undo for what it logged.
-- - service_role gets read access to your data tables (the coach function uses it; new Supabase projects don't
--   grant it by default) and insert on the tables the coach can log to.
-- Before this file: 0020 (coach_tokens). After it: redeploy the coach function (docs/COACH.md).
-- Safe to run again. Deletes no rows.

alter table public.coach_tokens add column if not exists scope text not null default 'read';
do $$ begin
  alter table public.coach_tokens add constraint coach_tokens_scope check (scope in ('read', 'coach'));
exception when duplicate_object then null; end $$;

create table if not exists public.coach_snapshots (
  user_id uuid primary key default auth.uid() references auth.users(id),
  made_at timestamptz not null default now(),
  app_version text,
  data jsonb not null default '{}'::jsonb
);

create table if not exists public.coach_proposals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  kind text not null check (kind in ('swap_exercise', 'set_sets', 'set_reps', 'set_rest', 'add_exercise', 'remove_exercise', 'reorder_day', 'deload', 'set_target')),
  summary text not null check (length(summary) <= 300),
  reason text check (reason is null or length(reason) <= 1000),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'applied', 'dismissed')),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists coach_proposals_user on public.coach_proposals (user_id, status, created_at desc);

create table if not exists public.coach_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  topic text check (topic is null or length(topic) <= 40),
  text text not null check (length(text) between 1 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists coach_notes_user on public.coach_notes (user_id, created_at desc);

create table if not exists public.coach_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  at timestamptz not null default now(),
  tool text not null,
  summary text not null,
  args jsonb,
  target_table text,
  target_id uuid,
  undone_at timestamptz
);
create index if not exists coach_log_user on public.coach_log (user_id, at desc);

-- Proposals and notes are normal user tables: updated_at, edit history, own-row policies (0001/0002).
select public.setup_user_table('coach_proposals');
select public.setup_user_table('coach_notes');

alter table public.coach_snapshots enable row level security;
alter table public.coach_log enable row level security;
drop policy if exists own_select on public.coach_snapshots;
drop policy if exists own_insert on public.coach_snapshots;
drop policy if exists own_update on public.coach_snapshots;
create policy own_select on public.coach_snapshots for select to authenticated using (user_id = auth.uid());
create policy own_insert on public.coach_snapshots for insert to authenticated with check (user_id = auth.uid());
create policy own_update on public.coach_snapshots for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists own_select on public.coach_log;
drop policy if exists own_update on public.coach_log;
create policy own_select on public.coach_log for select to authenticated using (user_id = auth.uid());
create policy own_update on public.coach_log for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.coach_snapshots, public.coach_log from anon;
grant select, insert, update on public.coach_snapshots, public.coach_proposals, public.coach_notes to authenticated;
grant select on public.coach_log to authenticated;
grant update (undone_at) on public.coach_log to authenticated;

-- The coach function (service_role): read your data, write its own tables, add logged rows.
do $$
declare t text;
begin
  foreach t in array array['user_settings', 'exercises', 'program_versions', 'template_slots', 'sessions', 'sets', 'weigh_ins',
    'recovery_days', 'steps', 'trips', 'party_days', 'foods', 'food_entries', 'nutrition_days', 'nutrition_targets', 'checkins',
    'measurements', 'photos', 'cardio_sessions', 'vo2max', 'intake_logs', 'health_daily', 'health_workouts', 'coach_tokens',
    'coach_snapshots', 'coach_proposals', 'coach_notes', 'coach_log'] loop
    if to_regclass('public.' || t) is not null then execute format('grant select on public.%I to service_role', t); end if;
  end loop;
end $$;
grant usage on schema public to service_role;
grant insert on public.weigh_ins, public.food_entries, public.intake_logs, public.coach_proposals, public.coach_notes, public.coach_log to service_role;
grant insert, update on public.recovery_days to service_role;
grant update on public.coach_notes, public.coach_tokens to service_role;
grant execute on function public.day_id(uuid, date) to service_role;

-- Check: should list the four coach tables and the scope column.
select table_name from information_schema.tables where table_schema = 'public'
   and table_name in ('coach_snapshots', 'coach_proposals', 'coach_notes', 'coach_log')
union all select 'coach_tokens.' || column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'coach_tokens' and column_name = 'scope';
