-- 0019: a note per exercise, and your own tags per morning.
-- - exercises.note: seat height, grip, pin, cues. Shown on the exercise card in the session.
-- - recovery_days.tags: what happened the day or night before (late caffeine, sauna, stress...), tapped on Today.
--   Stats > Recovery shows each tag's effect on your recovery score and sleep.
-- Safe to run again. Adds columns only; deletes no rows.
alter table public.exercises add column if not exists note text check (note is null or length(note) <= 500);
alter table public.recovery_days add column if not exists tags text[] not null default '{}';

-- Check: should list both columns.
select table_name, column_name, data_type from information_schema.columns
 where table_schema = 'public' and ((table_name = 'exercises' and column_name = 'note') or (table_name = 'recovery_days' and column_name = 'tags'));
