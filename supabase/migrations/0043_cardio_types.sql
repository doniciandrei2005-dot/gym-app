-- 0043: cardio types with their own numbers, and three more interval formats (28 Dec).
-- details: distance, incline, level, floors, average watts and the hard target of a session, as JSON:
--   {"km": 5.2, "incline": 1, "level": 8, "floors": 60, "watts": 120, "target": 10.5}. Empty for everything until now.
-- kind: 'one' = 1 x 4 min, 'ten' = 10 x 1 min, 'eight' = 4 x 8 min, next to '4x4' and 'short' (30/15).
-- Before this file: 0035. Safe to run again. Changes and deletes no rows.

alter table public.cardio_sessions add column if not exists details jsonb;
alter table public.cardio_sessions drop constraint if exists cardio_sessions_details_check;
alter table public.cardio_sessions add constraint cardio_sessions_details_check check (details is null or jsonb_typeof(details) = 'object');

alter table public.cardio_sessions drop constraint if exists cardio_sessions_kind_check;
alter table public.cardio_sessions add constraint cardio_sessions_kind_check
  check (kind in ('4x4', 'short', 'one', 'ten', 'eight', 'sprint', 'easy', 'other', 'check'));
notify pgrst, 'reload schema';

-- Check: true, and the same number of entries as before.
select exists (select 1 from information_schema.columns where table_name = 'cardio_sessions' and column_name = 'details') as "details added",
       (select count(*) from public.cardio_sessions) as entries;
