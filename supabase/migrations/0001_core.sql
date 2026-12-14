-- 0001_core.sql : phase 1 core schema.
-- Rules for every migration in this repo:
--   * additive only: never DROP a table/column, never DELETE rows;
--   * every row belongs to a user (user_id) and is protected by row-level security;
--   * rows are never hard-deleted by the app: "delete" = set deleted_at (soft delete),
--     and every update is copied to edit_history.
-- Paste this whole file into Supabase > SQL Editor > New query > Run. Safe to run once.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- helpers
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  if new.user_id is distinct from old.user_id then
    raise exception 'user_id cannot change';
  end if;
  return new;
end $$;

create table if not exists public.edit_history (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users(id),
  table_name  text not null,
  row_id      uuid not null,
  old_row     jsonb not null,
  new_row     jsonb not null,
  changed_at  timestamptz not null default now()
);
create index if not exists edit_history_row on public.edit_history (user_id, table_name, row_id);

create or replace function public.log_edit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.edit_history (user_id, table_name, row_id, old_row, new_row)
  values (old.user_id, tg_table_name, old.id, to_jsonb(old), to_jsonb(new));
  return new;
end $$;

-- Adds the standard columns' triggers and RLS policies to a table.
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
  -- No delete policy, and no delete privilege: rows can only be soft-deleted.
  execute format('revoke delete, truncate on public.%I from anon, authenticated', t);
  execute format('revoke all on public.%I from anon', t);
end $$;

-- ---------------------------------------------------------------- settings
-- Per-user rules and numbers (gates, rep ranges, targets, allowances...).
-- Keys missing here fall back to the defaults in src/config/defaults.ts.
create table if not exists public.user_settings (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null unique default auth.uid() references auth.users(id),
  settings    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

-- ---------------------------------------------------------------- training
create table if not exists public.exercises (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id),
  name          text not null,
  muscle        text,                       -- main muscle group (key from settings)
  day_type      text,                       -- push | pull | legs | abs | other
  rep_min       int  not null default 5,
  rep_max       int  not null default 10,
  weight_step   numeric(6,2) not null default 2.5,
  loading       text not null default 'stack'
                check (loading in ('stack','plates_total','plates_per_side','dumbbell','bodyweight_plus_load','bodyweight')),
  substitute_group text,                    -- exercises with the same value can replace each other
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
create unique index if not exists exercises_name on public.exercises (user_id, lower(name)) where deleted_at is null;

-- Other names an exercise had in import sources (e.g. its name in an old tracker export).
create table if not exists public.exercise_aliases (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id),
  exercise_id  uuid not null references public.exercises(id),
  source       text not null,
  alias        text not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);
create unique index if not exists exercise_aliases_u on public.exercise_aliases (user_id, source, lower(alias)) where deleted_at is null;

create table if not exists public.program_versions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id),
  name             text not null,
  start_date       date not null,
  revert_criteria  text,
  active           boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz
);

create table if not exists public.template_slots (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references auth.users(id),
  program_version_id  uuid not null references public.program_versions(id),
  day_type            text not null,
  position            int  not null,
  label               text,                 -- e.g. '2b'
  exercise_id         uuid not null references public.exercises(id),
  sets                int  not null default 3,
  backup_for          uuid references public.template_slots(id),
  abs_rotation        boolean not null default false,
  start_weight        numeric(6,2),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz
);

create table if not exists public.sessions (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references auth.users(id),
  date                date not null,
  day_type            text not null,
  program_version_id  uuid references public.program_versions(id),
  started_at          timestamptz,
  ended_at            timestamptz,
  gym                 text,
  readiness           text check (readiness in ('full','all_sets_2_short','reduced','go_home')),
  stopped             boolean not null default false,
  stop_reason         text,
  excluded_from_stall boolean not null default false,
  exclude_reason      text,
  notes               text,
  source              text not null default 'app',
  external_id         text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz
);
create index if not exists sessions_date on public.sessions (user_id, date);
create unique index if not exists sessions_ext on public.sessions (user_id, source, external_id) where external_id is not null;

create table if not exists public.sets (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references auth.users(id),
  session_id          uuid not null references public.sessions(id),
  exercise_id         uuid not null references public.exercises(id),
  set_number          int  not null,
  kind                text not null default 'working' check (kind in ('warmup','working')),
  reps                int  not null check (reps >= 0),
  weight              numeric(6,2) not null default 0, -- as loaded: per side for plates_per_side, added load for bodyweight_plus_load
  bodyweight          numeric(5,2),                    -- bodyweight used for bodyweight_plus_load lifts
  recommended_weight  numeric(6,2),
  recommended_reps    int,
  pain                boolean not null default false,
  note                text,
  logged_at           timestamptz not null default now(),
  source              text not null default 'app',
  external_id         text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz
);
create index if not exists sets_session on public.sets (session_id);
create index if not exists sets_exercise on public.sets (user_id, exercise_id, logged_at);
create unique index if not exists sets_ext on public.sets (user_id, source, external_id) where external_id is not null;

create table if not exists public.e1rm_points (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id),
  exercise_id  uuid not null references public.exercises(id),
  date         date not null,
  e1rm         numeric(6,2) not null,
  source       text not null,               -- chart_reading | computed
  carried      boolean not null default false,
  note         text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);

-- ---------------------------------------------------------------- body and recovery
create table if not exists public.weigh_ins (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id),
  measured_at   timestamptz not null,
  date          date not null,
  weight_kg     numeric(5,2) not null,
  body_fat_pct  numeric(4,1),
  not_fasted    boolean not null default false, -- manual flag; post-trip and off-median flags are computed live
  source        text not null default 'manual', -- health | manual | import
  external_id   text,
  note          text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
create index if not exists weigh_ins_date on public.weigh_ins (user_id, date);
create unique index if not exists weigh_ins_ext on public.weigh_ins (user_id, source, external_id) where external_id is not null;

-- One row per morning: Health numbers (written by the Shortcut) + the morning check-in (written in the app).
create table if not exists public.recovery_days (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id),
  date          date not null,               -- the morning
  sleep_h       numeric(4,2),
  sleep_start   timestamptz,
  sleep_end     timestamptz,
  hrv_ms        numeric(5,1),                -- mean SDNN of samples during sleep
  hrv_samples   int,
  resting_hr    numeric(4,1),
  alcohol       boolean,                     -- check-in: alcohol last night
  alcohol_g     numeric(5,1),
  illness       text check (illness in ('none','cold_above_neck','fever_aches_chest')),
  away          boolean,                     -- check-in: not at home
  soreness      numeric(3,1) check (soreness between 0 and 10),
  note          text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
create unique index if not exists recovery_days_date on public.recovery_days (user_id, date) where deleted_at is null;

create table if not exists public.steps (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id),
  date        date not null,
  steps       int not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create unique index if not exists steps_date on public.steps (user_id, date) where deleted_at is null;

create table if not exists public.trips (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id),
  start_date  date not null,
  end_date    date not null,
  place       text,
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

create table if not exists public.party_days (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id),
  date        date not null,
  alcohol_g   numeric(5,1),
  est_kcal    int,                          -- filled from phase 2 on
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

-- ---------------------------------------------------------------- Apple Health access
-- The Shortcut sends a random token; only its SHA-256 hash is stored. Revoke = set revoked_at.
create table if not exists public.health_tokens (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id),
  token_hash    text not null unique,
  label         text,
  last_used_at  timestamptz,
  revoked_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);

-- ---------------------------------------------------------------- apply standard setup
select public.setup_user_table(t) from unnest(array[
  'user_settings','exercises','exercise_aliases','program_versions','template_slots','sessions','sets',
  'e1rm_points','weigh_ins','recovery_days','steps','trips','party_days','health_tokens'
]) as t;

alter table public.edit_history enable row level security;
drop policy if exists own_select on public.edit_history;
create policy own_select on public.edit_history for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete, truncate on public.edit_history from anon, authenticated;
revoke all on public.edit_history from anon;
