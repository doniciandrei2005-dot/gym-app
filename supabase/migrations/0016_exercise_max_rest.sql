-- 0016: per-exercise machine max and rest time.
-- - max_weight: the heaviest the machine (or your dumbbells) goes, in the exercise's own units. At it, the plan keeps
--   adding reps and suggests a swap instead of adding weight. Empty = no limit.
-- - rest_seconds: rest between sets for this exercise. Empty = the general rest time in Settings.
-- Safe to run again. Adds columns only; deletes no rows.
alter table public.exercises add column if not exists max_weight numeric(6,2);
alter table public.exercises add column if not exists rest_seconds int check (rest_seconds is null or rest_seconds between 15 and 900);

-- Check: should list both columns.
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'exercises' and column_name in ('max_weight', 'rest_seconds');
