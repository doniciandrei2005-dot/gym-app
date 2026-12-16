# Rest alert on the lock screen: setup (once)

The app tells the server when each rest ends. A database job checks every 5 seconds and, when a rest is over,
asks the `rest-push` function to send a notification to your phone. Four steps, all in the browser.

## 1. Store your project address (SQL Editor)
In Supabase > SQL Editor, run (with your own project address, the one in Settings > API):

```sql
select vault.create_secret('https://YOUR-PROJECT.supabase.co', 'project_url');
```

## 2. Run migration 0018
Paste `supabase/migrations/0018_rest_push.sql` into the SQL Editor and run it. The last two results should show
the `rest-push` job and two names: `project_url` and `rest_push_token`.

## 3. Deploy the function (Dashboard)
1. Supabase > Edge Functions > Deploy a new function > Via Editor.
2. Name it exactly `rest-push`.
3. Replace the example code with `supabase/functions/rest-push/index.ts` and press Deploy.
4. Open the function's settings and switch OFF "Verify JWT" (or "Enforce JWT verification"), then save.
   The function checks its own token instead, so only your database job can make it send.

## 4. Switch it on in the app
Open the app from the Home Screen icon (not Safari) > Settings > "Rest alert on the lock screen" > Turn on,
and allow notifications. Start a session, log a set, lock the phone: the notification comes when rest ends
(up to about 5 seconds late). Skip or finishing the session cancels it.

## If nothing arrives
- Settings shows the reason when turning on fails (function not deployed, migration not run, notifications blocked).
- Supabase > Edge Functions > rest-push > Logs shows each send.
- iPhone Settings > Notifications > Gym must allow notifications (lock screen and banners).
