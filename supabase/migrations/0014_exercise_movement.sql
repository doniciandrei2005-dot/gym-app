-- 0014: movement pattern per exercise (e.g. vertical_pull, horizontal_press), so swaps can offer
-- exercises that move the same way. Empty = the app guesses from the name.
-- Safe to run again. Adds a column only; deletes no rows.
alter table public.exercises add column if not exists movement text;

-- Check: should list the column.
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'exercises' and column_name = 'movement';
