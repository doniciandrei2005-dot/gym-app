# Ask a coach (Claude): setup (once)

A connector that lets Claude coach you from your own data: training, recovery, food, body, cardio, plus the app's own
numbers (score, verdict, e1RM, stalls, next session, tips, week and month summaries, your rules).

1. Run migrations 0020, 0034, 0039 and 0044 (`supabase/migrations/0044_coach_sees_all.sql`) if you haven't yet.
2. Deploy the function with the Supabase CLI (it is several files since 0.69):
   `npx supabase functions deploy coach --no-verify-jwt --project-ref <your project ref>`.
   "Verify JWT" must stay OFF: the secret in the address protects it instead.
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
Prompts: weekly_review, plan_my_week, stuck_lift, fix_my_food, train_today, monthly_review, it_hurts, trip_plan,
set_goal, debrief.

## Round 2 (0.69, migration 0039)
- Screens in the chat (MCP Apps, `ui.ts`): show_chart (e1RM, recovery, weight, food), show_session (today's session,
  editable, Send to the app), show_suggestions (Apply / Dismiss in the chat), show_muscles (body chart: recovery,
  sets this week, strength change), food_plate (close today's gap with your usual foods, Log buttons), what_if
  (sliders on your own strength model and on calories vs weight). They load nothing from the internet and can only
  call this connector's tools. A chat without screens gets the same numbers as text.
- Apply in the chat marks a suggestion "approved"; the app checks and applies it the next time Today opens, or marks
  it "failed" with the reason. Today's session sent from the chat shows on Train with a switch.
- Temporary plans: suggest_change kind temp_plan (several changes, until a date). The app keeps the rows as they were
  and puts them back by itself after the end date (or "End it now" on Today).
- Injuries (log_injury, update_injury, get_injuries): the plan leaves the avoided movements out; Today asks a 0-10
  pain check and shows the next step back.
- Goals with a date (set_goal, update_goal, get_goals), notes in the app (send_message), session debriefs
  (post_debrief, shown on the session).
- Photo review (get_photos): off by default. Settings > Ask a coach > "Let the coach see my progress photos" makes
  512 px copies of your last two photo days; the coach only reads those.
- "Ask the coach" links on Today open a new Claude chat with the question typed in (switch in Settings).
- A coach skill over MCP (`skill.ts`, skill://gym-coach/SKILL.md) and small forms (elicitation) for the check-in,
  pain checks and goals, where the chat supports them. Protocol 2026-07-28 (server/discover) and the older
  initialize handshake both work.
- The muscle chart is built into the function: after changing the app's chart run `node scripts/build_coach_musclemap.mjs`.

The app's numbers are as fresh as the last time Today was opened with a coach address on (saved at most every 5 min).

## Round 3 (0.78, migration 0044): the coach sees everything
- `get_records` reads any of your tables, every column but key hashes, newest first by date range, in pages of up to 999
  rows (`more`/`next`). Sets filter by their session's date. Health samples and daily numbers filter by kind or metric.
  Coach and Health addresses (their tables and their rows in the edit history) are never shown.
- `get_app_views` gives what the other screens work out, saved by the app with its numbers (src/data/coachviews.ts):
  every Stats number with its latest value, 4-week change and points; the stats lab's links and your dashboards'
  comparisons; the game; vitamins, minerals and oils against the reference; what cardio costs each muscle and this
  week's cardio plan; session strain; last night's sleep stages; the program lab's reading of you; the year so far.
- 0044 lets the function read the tables it couldn't yet (week plans, recipes, Health samples, e1RM points, week actions,
  aliases, edits...). Both tools only read.
- Not included: the app's built-in recipe and exercise libraries beyond what find_exercises gives, and anything on
  other people.
