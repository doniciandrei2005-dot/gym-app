-- 0040: week kitchen (idea 136).
-- - week_plans: one row per planned week. plan (jsonb) holds the meals, the dishes for the big cook, spare boxes, meals out and
--   shopping ticks. One row, so a change made without signal is sent whole.
-- - foods.prep: for a recipe, {"freezes": bool, "fridge_days": 1-4, "how": text}. Empty = freezes well, 3 days in the fridge.
-- - backup_export: the weekly backup now has week_plans. Tables that don't exist yet are skipped, so the order in which
--   this file and 0038 run doesn't matter for the backup.
-- Safe to run again. Deletes no rows.

create table if not exists public.week_plans (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id),
  start_date  date not null,
  days        int not null default 7 check (days between 1 and 14),
  cook_date   date not null,
  plan        jsonb not null check (jsonb_typeof(plan) = 'object'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index if not exists week_plans_start on public.week_plans (user_id, start_date);
select public.setup_user_table('week_plans');

alter table public.foods add column if not exists prep jsonb check (prep is null or jsonb_typeof(prep) = 'object');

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
      'foods','recipe_items','recipe_batches','food_entries','nutrition_days','nutrition_targets','intake_logs','week_plans',
      'checkins','measurements','photos','cardio_sessions','vo2max','week_actions','experiments',
      'health_samples','health_tokens','edit_history'] loop
    if to_regclass('public.' || t) is null then continue; end if;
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

-- Check: the table with row security on, and the new column.
select c.relname as "table", c.relrowsecurity as "row security",
       exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'foods' and column_name = 'prep') as "foods.prep"
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'week_plans';
