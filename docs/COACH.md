# Ask a coach (Claude): setup (once)

A connector that lets Claude coach you from your own data: training, recovery, food, body, cardio, plus the app's own
numbers (score, verdict, e1RM, stalls, next session, tips, week and month summaries, your rules).

1. Run migrations 0020 and 0034 (`supabase/migrations/0034_coach_more.sql`) if you haven't yet.
2. Supabase > Edge Functions. If `coach` exists, open it > Code, replace everything with
   `supabase/functions/coach/index.ts`, Deploy. If not: Deploy a new function > Via Editor, name it exactly `coach`,
   paste the file, Deploy. Then in its settings switch OFF "Verify JWT" (the secret in the address protects it instead).
3. Open the app once on Today, so it saves its numbers for the coach.
4. In the app: Settings > Ask a coach > Make a coach address (or Read-only address), then Copy. Shown once.
5. In Claude: Settings > Connectors > Add custom connector. Name: Gym. URL: the address. Add.
6. In a chat, switch the Gym connector on. Use the Gym prompts in the + menu, or ask, for example:
   "Look at my last 4 weeks and tell me what to change."

## Two kinds of address
- Read only: Claude can look at everything, nothing else.
- Coach: Claude can also
  - suggest changes (swap, sets, reps, rest, add, remove, reorder, deload week, kcal/macro target). They show on
    Today and in Settings as "Coach suggestions" with Apply and Dismiss. Nothing changes until you tap Apply.
  - log a weigh-in, a food, water or caffeine, and this morning's check-in. Undo in Settings > What the coach did.
  - keep short notes between chats (Settings > Coach notes; delete any).

Turn off stops the address at once. A new address turns the old one off. Only the SHA-256 of the secret is stored
(`coach_tokens`). Everything the coach proposes or adds is listed in `coach_log`.

## Tools
Read: get_overview (start here), get_app_numbers, get_tips, get_summary (week/month), get_rules, find_exercises,
get_context, get_training, get_program, get_recovery, get_nutrition, get_body, get_cardio, get_suggestions.
Coach address only: suggest_change, log_weigh_in, log_food, log_drink, log_morning, save_note, delete_note.
Prompts: weekly_review, plan_my_week, stuck_lift, fix_my_food, train_today, monthly_review.

The app's numbers are as fresh as the last time Today was opened with a coach address on (saved at most every 5 min).
