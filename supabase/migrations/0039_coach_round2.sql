-- 0039: Claude coach, round 2 (24 Dec, coach ideas 11-25).
-- - coach_proposals: new kinds 'temp_plan' (a 1-4 week plan that switches back by itself) and 'session_plan' (today's
--   session as edited in the Claude chat), and two new states:
--   'approved' (you tapped Apply in the Claude chat; the app applies it next time it opens) and 'failed' (it no longer
--   fitted your program; the reason is in fail_reason).
-- - injuries: an injury record (area, side, since, what to avoid, a return ladder, pain checks). The plan leaves out
--   the movements it avoids until it is healed; Today shows it with the next step.
-- - coach_goals: goals with a date (weight, lift e1RM, waist, habit), tracked on Today.
-- - coach_messages: short notes from the coach shown on Today, and session debriefs shown on the session.
-- - coach_temp_plans: a temporary plan's changes and the rows to put back when it ends.
-- Before this file: 0034. After it: redeploy the coach function (docs/COACH.md).
-- Safe to run again. Deletes no rows.

alter table public.coach_proposals drop constraint if exists coach_proposals_kind_check;
alter table public.coach_proposals add constraint coach_proposals_kind_check check (kind in ('swap_exercise', 'set_sets', 'set_reps', 'set_rest',
  'add_exercise', 'remove_exercise', 'reorder_day', 'deload', 'set_target', 'temp_plan', 'session_plan'));
alter table public.coach_proposals drop constraint if exists coach_proposals_status_check;
alter table public.coach_proposals add constraint coach_proposals_status_check check (status in ('pending', 'approved', 'applied', 'dismissed', 'failed'));
alter table public.coach_proposals add column if not exists fail_reason text check (fail_reason is null or length(fail_reason) <= 300);

create table if not exists public.injuries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  area text not null check (length(area) between 1 and 60),          -- e.g. "front shoulder"
  side text check (side in ('left', 'right', 'both')),
  started_on date not null,
  status text not null default 'active' check (status in ('active', 'healed')),
  healed_on date,
  -- Movement keys (data/library MOVEMENTS) and exercise ids the plan leaves out while it is active.
  avoid_movements text[] not null default '{}',
  avoid_exercises uuid[] not null default '{}',
  -- Return ladder: [{"step": 1, "text": "Machine chest press, light, 2x12", "done_on": null}, ...]
  ladder jsonb not null default '[]' check (jsonb_typeof(ladder) = 'array'),
  -- Pain checks: [{"date": "2026-12-24", "pain": 3, "note": "..."}, ...]
  checks jsonb not null default '[]' check (jsonb_typeof(checks) = 'array'),
  note text check (note is null or length(note) <= 1000),
  see_doctor_by date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists injuries_user on public.injuries (user_id, status);

create table if not exists public.coach_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  kind text not null check (kind in ('weight', 'lift', 'waist', 'habit')),
  title text not null check (length(title) between 1 and 120),
  exercise_id uuid references public.exercises(id),                -- kind 'lift': e1RM of this exercise
  habit text check (habit is null or habit in ('sessions_per_week', 'protein_days', 'sleep_7h', 'steps_days')),
  start_value numeric,
  target_value numeric not null,
  start_date date not null,
  by_date date not null,
  status text not null default 'active' check (status in ('active', 'done', 'dropped')),
  note text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists coach_goals_user on public.coach_goals (user_id, status);

create table if not exists public.coach_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  kind text not null default 'message' check (kind in ('message', 'debrief')),
  text text not null check (length(text) between 1 and 1200),
  session_id uuid references public.sessions(id),                  -- debriefs: the session it is about
  show_until date,                                                  -- messages: hidden after this day
  read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists coach_messages_user on public.coach_messages (user_id, created_at desc);

create table if not exists public.coach_temp_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  proposal_id uuid references public.coach_proposals(id),
  name text not null check (length(name) between 1 and 80),
  starts_on date not null,
  ends_on date not null,
  -- What was changed, and the rows as they were before (put back when it ends).
  restore jsonb not null default '{}'::jsonb,
  status text not null default 'active' check (status in ('active', 'ended')),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists coach_temp_plans_user on public.coach_temp_plans (user_id, status);

select public.setup_user_table('injuries');
select public.setup_user_table('coach_goals');
select public.setup_user_table('coach_messages');
select public.setup_user_table('coach_temp_plans');
grant select, insert, update on public.injuries, public.coach_goals, public.coach_messages, public.coach_temp_plans to authenticated;

-- The coach function (service_role): read them, add and update injuries, goals and messages; approve proposals.
grant select on public.injuries, public.coach_goals, public.coach_messages, public.coach_temp_plans to service_role;
grant insert, update on public.injuries, public.coach_goals, public.coach_messages to service_role;
grant update on public.coach_proposals to service_role;

-- Check: should list the four new tables and the new proposal column.
select table_name from information_schema.tables where table_schema = 'public'
   and table_name in ('injuries', 'coach_goals', 'coach_messages', 'coach_temp_plans')
union all select 'coach_proposals.' || column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'coach_proposals' and column_name = 'fail_reason';
