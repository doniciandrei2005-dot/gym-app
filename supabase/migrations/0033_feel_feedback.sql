-- 0033: how you feel, and pump and joints per exercise (17 Dec, round 6 ideas 71 and 76).
-- - recovery_days.feel: how you feel this morning, 1 (off) to 5 (great). Asked on Today only when the numbers
--   look off. Good or great lifts a "reduce" day back to normal (your call); low or off makes a normal day lighter.
-- - sessions.feedback: per exercise in that session, {"<exercise id>": {"pump": 0-2, "joints": "ok" | "achy"}}.
--   Pump 0 = low, 1 = ok, 2 = great. Feeds sets per muscle, and achy joints on the same lift offer a swap.
-- Safe to run again. Adds columns only; deletes no rows.
alter table public.recovery_days add column if not exists feel smallint check (feel between 1 and 5);
alter table public.sessions add column if not exists feedback jsonb check (feedback is null or jsonb_typeof(feedback) = 'object');

-- Check: should list both columns.
select table_name, column_name, data_type from information_schema.columns
 where table_schema = 'public' and ((table_name = 'recovery_days' and column_name = 'feel') or (table_name = 'sessions' and column_name = 'feedback'));
