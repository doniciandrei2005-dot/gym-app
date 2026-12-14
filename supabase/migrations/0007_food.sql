-- 0007: food (phase 2, step 1).
-- Foods (own, Open Food Facts copies, USDA), recipes with cooked batches, eaten entries,
-- one row per day (logging status, estimated totals, creatine tick) and versioned targets.
-- Every table: user_id + row-level security, soft delete only, edits copied to edit_history.
-- Paste into Supabase > SQL Editor > New query > Run. Safe to run again. Deletes nothing.

-- ---------------------------------------------------------------- foods
-- A food or a recipe. All nutrient values are per 100 g.
-- net_carbs: EU labels (Open Food Facts) are already net; USDA carbs are total, so the app stores
-- carbs - fibre for USDA foods. Micronutrients later go into "extra" (key -> value per 100 g),
-- so adding one needs no new column.
create table if not exists public.foods (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id),
  kind        text not null default 'food' check (kind in ('food', 'recipe')),
  name        text not null,
  brand       text,
  barcode     text,
  -- own = typed in by you (yours alone, no third-party licence); off = copy from Open Food Facts
  -- (ODbL); usda = copy from USDA FoodData Central (public domain); import = migrated history.
  source      text not null default 'own' check (source in ('own', 'off', 'usda', 'import')),
  source_ref  text,                       -- OFF barcode or USDA fdc id
  kcal        numeric(6,1) not null default 0,
  protein     numeric(6,2) not null default 0,
  net_carbs   numeric(6,2) not null default 0,
  fat         numeric(6,2) not null default 0,
  fibre       numeric(6,2),
  sugar       numeric(6,2),
  salt        numeric(6,3),
  sat_fat     numeric(6,2),
  alcohol_g   numeric(6,2),               -- g of alcohol per 100 g (7 kcal per g)
  extra       jsonb not null default '{}'::jsonb,
  servings    jsonb not null default '[]'::jsonb, -- [{"name":"1 scoop","grams":30}]
  favourite   boolean not null default false,
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index if not exists foods_name on public.foods (user_id, lower(name));
create unique index if not exists foods_barcode on public.foods (user_id, barcode)
  where barcode is not null and deleted_at is null;

-- Ingredients of a recipe (raw grams as weighed).
create table if not exists public.recipe_items (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id),
  recipe_id   uuid not null references public.foods(id),
  food_id     uuid not null references public.foods(id),
  grams       numeric(7,1) not null check (grams > 0),
  position    int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index if not exists recipe_items_recipe on public.recipe_items (user_id, recipe_id);

-- One cooked pot of a recipe: the cooked weight gives its per-100 g values, and what is
-- eaten from it is subtracted to show what is left.
create table if not exists public.recipe_batches (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id),
  recipe_id        uuid not null references public.foods(id),
  cooked_on        date not null,
  cooked_weight_g  numeric(7,1) not null check (cooked_weight_g > 0),
  per100           jsonb not null,           -- nutrients per 100 g cooked, fixed at cooking time
  finished_at      timestamptz,              -- set when the pot is empty or thrown away
  note             text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz
);
create index if not exists recipe_batches_recipe on public.recipe_batches (user_id, recipe_id, cooked_on);

-- ---------------------------------------------------------------- what was eaten
-- Totals are copied onto the entry when it is saved, so editing a food later never changes history.
create table if not exists public.food_entries (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id),
  date          date not null,
  meal          text not null,               -- key from settings nutrition.meals
  eaten_at      timestamptz,
  food_id       uuid references public.foods(id),          -- null for a quick add
  batch_id      uuid references public.recipe_batches(id), -- set when eaten from a cooked pot
  name          text not null,
  grams         numeric(7,1),
  serving_name  text,
  serving_qty   numeric(6,2),
  kcal          numeric(7,1) not null default 0,
  protein       numeric(6,1) not null default 0,
  net_carbs     numeric(6,1) not null default 0,
  fat           numeric(6,1) not null default 0,
  fibre         numeric(6,1),
  sugar         numeric(6,1),
  salt          numeric(6,2),
  sat_fat       numeric(6,1),
  alcohol_g     numeric(6,1),
  extra         jsonb not null default '{}'::jsonb,
  note          text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
create index if not exists food_entries_date on public.food_entries (user_id, date);
create index if not exists food_entries_food on public.food_entries (user_id, food_id);
create index if not exists food_entries_batch on public.food_entries (user_id, batch_id) where batch_id is not null;

-- One row per day. id = day_id(user, date) (see 0004), so phone and import merge.
-- status: logged = every meal entered; estimated = a rough total typed in (kcal, protein);
-- partly = some meals missing (left out of averages).
-- kcal..fat hold the day's total when there are no entries (estimated or imported days).
create table if not exists public.nutrition_days (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users(id),
  date            date not null,
  status          text check (status in ('logged', 'estimated', 'partly')),
  kcal            numeric(7,1),
  protein         numeric(6,1),
  carbs           numeric(6,1),
  fat             numeric(6,1),
  carbs_are_total boolean not null default false, -- true: carbs include fibre (Cronometer before 16 Nov)
  vague           boolean not null default false, -- estimate typed with the "vague" uplift
  creatine        boolean,
  source          text not null default 'app' check (source in ('app', 'import')),
  note            text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz
);
create unique index if not exists nutrition_days_date on public.nutrition_days (user_id, date) where deleted_at is null;

-- Target versions. The one with the latest start_date on or before a day applies to it.
create table if not exists public.nutrition_targets (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id),
  start_date     date not null,
  kcal           int not null,
  kcal_low       int not null,
  kcal_high      int not null,
  protein        int not null,
  protein_floor  int not null,
  net_carbs      int,
  fat            int,
  fat_low        int,
  fat_high       int,
  maintenance    int,                     -- estimated maintenance when this target was set
  reason         text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz
);
create index if not exists nutrition_targets_start on public.nutrition_targets (user_id, start_date);

-- ---------------------------------------------------------------- standard setup (RLS, history, grants)
select public.setup_user_table(t) from unnest(array[
  'foods', 'recipe_items', 'recipe_batches', 'food_entries', 'nutrition_days', 'nutrition_targets'
]) as t;

-- ---------------------------------------------------------------- weekly backup includes food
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
