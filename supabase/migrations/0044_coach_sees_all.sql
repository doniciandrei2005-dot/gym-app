-- 0044: the Claude coach sees everything (app 0.78). The coach function reads with the service role, which new Supabase
-- projects don't let read tables by default (0034 granted the tables it used then). This lets it read every table of
-- yours that holds your data; it writes nothing new. Tables that don't exist yet are skipped.
-- Safe to run again. Deletes no rows.
do $$
declare t text;
begin
  foreach t in array array['user_settings', 'exercises', 'exercise_aliases', 'program_versions', 'template_slots',
    'sessions', 'sets', 'e1rm_points', 'weigh_ins', 'recovery_days', 'steps', 'trips', 'party_days',
    'foods', 'recipe_items', 'recipe_batches', 'food_entries', 'nutrition_days', 'nutrition_targets', 'intake_logs', 'week_plans',
    'checkins', 'measurements', 'photos', 'cardio_sessions', 'vo2max', 'week_actions', 'experiments',
    'health_daily', 'health_workouts', 'health_samples',
    'injuries', 'coach_goals', 'coach_messages', 'coach_notes', 'coach_proposals', 'coach_temp_plans', 'coach_log', 'edit_history'] loop
    if to_regclass('public.' || t) is not null then execute format('grant select on public.%I to service_role', t); end if;
  end loop;
end $$;

-- Check: tables of yours the coach still can't read (none expected).
select c.relname as "coach can't read"
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r'
   and c.relname in ('user_settings','exercises','exercise_aliases','program_versions','template_slots','sessions','sets','e1rm_points',
     'weigh_ins','recovery_days','steps','trips','party_days','foods','recipe_items','recipe_batches','food_entries','nutrition_days',
     'nutrition_targets','intake_logs','week_plans','checkins','measurements','photos','cardio_sessions','vo2max','week_actions',
     'experiments','health_daily','health_workouts','health_samples','injuries','coach_goals','coach_messages','coach_notes',
     'coach_proposals','coach_temp_plans','coach_log','edit_history')
   and not has_table_privilege('service_role', c.oid, 'select');
