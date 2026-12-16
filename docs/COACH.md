# Ask a coach (Claude): setup (once)

A read-only connector: Claude can read your training, recovery, food, body and cardio data and suggest changes.
It can't change anything; you apply changes in the app.

1. Run migration 0020 (`supabase/migrations/0020_notify_intake_coach.sql`) if you haven't yet.
2. Supabase > Edge Functions > Deploy a new function > Via Editor. Name it exactly `coach`, paste
   `supabase/functions/coach/index.ts`, Deploy. Then open its settings and switch OFF "Verify JWT"
   (the secret in the address protects it instead).
3. In the app: Settings > Ask a coach > Make a connector address, then Copy. The address is shown once.
4. In Claude: Settings > Connectors > Add custom connector. Name: Gym. URL: the address. Add.
5. In a chat, switch the Gym connector on and ask, for example: "Look at my last 4 weeks of training and
   recovery and tell me what to change."

Turn off in the app stops the address at once. Make a new address turns the old one off.
Only the SHA-256 of the secret is stored (table `coach_tokens`).

Tools: get_overview (start here), get_training, get_program, get_recovery, get_nutrition, get_body, get_cardio.
