-- 0008: body check-ins, progress photos, cardio, VO2max and weekly actions (phase 3, step 1).
-- Every table: user_id + row-level security, soft delete only, edits copied to edit_history.
-- Also creates the private "photos" storage bucket: each user can only upload to and read
-- their own folder (<user id>/...), nobody can overwrite or delete a photo file.
-- Paste into Supabase > SQL Editor > New query > Run. Safe to run again. Deletes nothing.

-- ---------------------------------------------------------------- check-ins
-- One row per check-in morning (tape and/or photos). A skipped check-in is a row with skipped = true.
-- navy_bf is computed by the app when saved (US Navy formula, from neck, waist and height_cm),
-- and kept with the height used, so a later height change never rewrites history.
create table if not exists public.checkins (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id),
  date          date not null,
  tape          text check (tape in ('full', 'partial', 'none')),
  photos_taken  boolean,
  skipped       boolean not null default false,
  fasted        boolean,
  height_cm     numeric(4,1),
  navy_bf       numeric(4,1),            -- %
  weight_kg     numeric(5,2),            -- clean 7-day average that morning, for lean mass
  source        text not null default 'app' check (source in ('app', 'import')),
  note          text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
create unique index if not exists checkins_date on public.checkins (user_id, date) where deleted_at is null;

-- One row per tape reading. site = key from settings body.checkin.sites (e.g. waist, neck, chest).
-- reading = 1, 2, 3 when a site is measured more than once (waist: the median of 3 is used).
create table if not exists public.measurements (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id),
  checkin_id  uuid not null references public.checkins(id),
  date        date not null,
  site        text not null,
  side        text check (side in ('left', 'right')),
  reading     int not null default 1 check (reading between 1 and 5),
  value_cm    numeric(5,2) not null check (value_cm > 0 and value_cm < 300),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index if not exists measurements_checkin on public.measurements (user_id, checkin_id);
create index if not exists measurements_site on public.measurements (user_id, site, date);

-- One row per progress photo. path = object name in the private "photos" bucket ("<user id>/<file>").
create table if not exists public.photos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id),
  checkin_id  uuid references public.checkins(id),
  date        date not null,
  pose        text not null,             -- key from settings body.checkin.poses
  path        text not null,
  width       int,
  height      int,
  bytes       int,
  source      text not null default 'app' check (source in ('app', 'import')),
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index if not exists photos_date on public.photos (user_id, date, pose);

-- ---------------------------------------------------------------- cardio
-- kind: 4x4 (bike intervals), sprint (finisher after push or pull), easy, other.
-- intervals: [{"n":1,"watts":190,"peak_hr":160,"arm_help":false}], one item per hard interval.
-- zone_minutes: {"z1":..,"z2":..,"z3":..,"z4":..,"z5":..}.
-- health_ref: the Apple Health workout it came from (start time), so a re-sync never adds it twice.
create table if not exists public.cardio_sessions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id),
  date          date not null,
  kind          text not null default '4x4' check (kind in ('4x4', 'sprint', 'easy', 'other')),
  modality      text not null default 'bike',
  started_at    timestamptz,
  ended_at      timestamptz,
  minutes       numeric(5,1),
  hard_watts    numeric(5,1),
  easy_watts    numeric(5,1),
  intervals     jsonb not null default '[]'::jsonb,
  hr_avg        int,
  hr_peak       int,
  zone_minutes  jsonb,
  kcal_active   int,
  session_id    uuid references public.sessions(id),   -- gym session a sprint finisher followed
  source        text not null default 'app' check (source in ('app', 'health', 'import')),
  health_ref    text,
  note          text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
create index if not exists cardio_sessions_date on public.cardio_sessions (user_id, date);
create unique index if not exists cardio_sessions_health on public.cardio_sessions (user_id, health_ref)
  where health_ref is not null and deleted_at is null;

-- VO2max (Apple Watch Cardio Fitness), mL/kg/min. exact = read as a number, not off a chart.
create table if not exists public.vo2max (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id),
  date        date not null,
  value       numeric(4,1) not null check (value > 0 and value < 100),
  exact       boolean not null default true,
  source      text not null default 'manual' check (source in ('manual', 'health', 'import')),
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create unique index if not exists vo2max_date on public.vo2max (user_id, date) where deleted_at is null;

-- ---------------------------------------------------------------- weekly scorecard actions
-- Up to a few actions per Monday-Sunday week: typed by you, or saved from the app's rule flags.
-- done: null = not answered yet.
create table if not exists public.week_actions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id),
  week_start  date not null check (extract(isodow from week_start) = 1),
  position    int not null default 0,
  text        text not null,
  origin      text not null default 'typed' check (origin in ('typed', 'rule')),
  done        boolean,
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index if not exists week_actions_week on public.week_actions (user_id, week_start);

-- ---------------------------------------------------------------- standard setup (RLS, history, grants)
select public.setup_user_table(t) from unnest(array[
  'checkins', 'measurements', 'photos', 'cardio_sessions', 'vo2max', 'week_actions'
]) as t;

-- ---------------------------------------------------------------- private photo bucket
-- Not public: photos are only shown through signed links that expire after a few minutes.
-- 3 MB per file, JPEG or WebP only (the app shrinks photos before upload).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 3145728, array['image/jpeg', 'image/webp'])
on conflict (id) do nothing;

-- Own folder only: the first part of the object name must be your user id.
-- No update or delete policy: a photo file can never be overwritten or removed from the app.
drop policy if exists photos_own_insert on storage.objects;
create policy photos_own_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists photos_own_select on storage.objects;
create policy photos_own_select on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------- weekly backup includes the new tables
-- (Photo files are not in the JSON backup; only their rows are.)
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
      'foods','recipe_items','recipe_batches','food_entries','nutrition_days','nutrition_targets',
      'checkins','measurements','photos','cardio_sessions','vo2max','week_actions',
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
