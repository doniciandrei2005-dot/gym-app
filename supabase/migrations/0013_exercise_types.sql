-- 0013: more equipment types and secondary muscles for exercises.
-- - loading also accepts barbell, smith (bar + plates, logged with the bar), kettlebell and assisted
--   (assisted machine: the logged weight is the help, so less is harder).
-- - bar_weight: the bar's own weight in kg for barbell and Smith machine exercises.
-- - secondary_muscles: other muscles the exercise works (count half in weekly sets and the muscle chart).
-- Safe to run again. Adds columns only; deletes no rows.

alter table public.exercises drop constraint if exists exercises_loading_check;
alter table public.exercises add constraint exercises_loading_check
  check (loading in ('stack','plates_total','plates_per_side','barbell','smith','dumbbell','kettlebell',
                     'bodyweight_plus_load','bodyweight','assisted'));

alter table public.exercises add column if not exists bar_weight numeric(6,2);
alter table public.exercises add column if not exists secondary_muscles text[] not null default '{}';

-- Check: should list the two new columns.
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'exercises' and column_name in ('bar_weight', 'secondary_muscles');
