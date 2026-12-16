# Apple Health sync: setup

The iPhone sends Health data to the app with a Shortcut. It costs nothing and needs no extra app.
The Shortcut sends:
- sleep (from the Apple Watch only)
- HRV (SDNN)
- resting heart rate
- weight
- steps
- heart rate (the database keeps readings from 100 bpm up), to find your 4x4 intervals (migration 0009)
- VO2max (the watch's cardio fitness, migration 0009)

The database turns those into one row per morning. Each sync shows a notification such as
"Good to train (62) · Sleep 7h05 · HRV 68 ms · RHR 52 · 82.4 kg". The verdict and score appear
once this morning's data is in (migration 0005); they are computed the same way as on the Today screen.

## 1. Database (once)

1. Supabase → SQL Editor → New query.
2. Paste the whole file `supabase/migrations/0003_health.sql`.
3. Click Run. If Supabase warns you, choose "Run and enable RLS". It should finish with no error.

## 2. Link key (once)

1. In the app, open Settings → Apple Health → **Link iPhone**.
2. The app shows three values: Address, apikey and Health key. Leave that screen open: you'll copy
   each one into the Shortcut below with its **Copy** button.
3. The Health key is shown only once. If you lose it, tap Revoke and link again.
4. Don't share the Shortcut with anyone, because it contains your key.

## 3. Build the Shortcut

Open the Shortcuts app, tap **+**, and name the Shortcut exactly **Gym Health Sync**. The app's
"Sync Health now" button opens it by that name. Add these actions in order. Search for each
action by the name in bold.

**Setup**
1. **Text**: paste the Health key. Then **Set Variable** → name it `Key`.
2. **Number**: `2`. Then **Set Variable** → `Days`.
   For the very first run, set it to `90` to load the last 90 days. After that run, set it back to `2`.

**HRV** (repeat this block for the other types, see the table below)
4. **Find Health Samples** where *Type* is *Heart Rate Variability* and *Start Date* is in the last `Days` days
   (tap the number and pick the `Days` variable).
   Sort by Start Date, Oldest First, with no limit.
5. **Repeat with Each** item in Health Samples. Inside the repeat:
   - **Format Date**: *Start Date* of `Repeat Item`. Date Format: **ISO 8601**, with *Include ISO 8601 Time* on.
   - **Format Date**: *End Date* of `Repeat Item`, in the same format. This one is needed for sleep only.
   - **Text**: `Formatted Start;Formatted End;Value;Source`. Insert the variables, with semicolons between them:
     the first Formatted Date, the second Formatted Date, `Repeat Item` → *Value*, and
     `Repeat Item` → *Source*.
6. **End Repeat**. Then **Combine Text**: `Repeat Results` with *New Lines*. Then **Set Variable** → `HRV`.

Do the same block for each of these types:

| Find Health Samples type | Variable name | Notes |
|---|---|---|
| Heart Rate Variability | `HRV` | as above |
| Resting Heart Rate | `RHR` | |
| Weight | `Weight` | |
| Sleep Analysis | `Sleep` | Value is the sleep stage, such as Core, REM or Awake |
| Heart Rate | `HR` | Sort by **Value**, **Largest First**, **Limit 150**: only the highest readings (enough for a 4x4: about 35 per interval), so the Shortcut stays fast. No Value filter (iOS compares it as text). Only one Format Date is needed: Text `Formatted Start;;Value;Source` |
| VO2 Max | `VO2` | Shown in Health as Cardio Fitness |
| Heart Rate | `SleepHR` | Second Heart Rate block: Sort by **Start Date, Latest First**, Limit **300** (last night's readings; the database keeps only those taken while asleep). Text `Formatted Start;;Value;Source` |

**Steps** (one total per day)

Group By: Day adds up every source, so iPhone and Apple Watch steps are counted twice (the Health app removes the overlap, Shortcuts does not).
Read each device on its own instead; the database keeps the larger of the two for each day.

7. **Find Health Samples** where *Type* is *Steps*, *Start Date* is in the last `Days` days and *Source* is your **Apple Watch**, with **Group By: Day**.
8. **Repeat with Each**:
   - **Format Date**: *Start Date* in ISO 8601 format.
   - **Text**: `Formatted Date;;Value;watch`
9. **End Repeat**. Then **Combine Text** with New Lines. Then **Set Variable** → `StepsWatch`.
9b. The same three steps again with *Source* is your **iPhone** and Text `Formatted Date;;Value;phone`, ending with **Set Variable** → `StepsPhone`.
9c. **Text** with `StepsWatch` on the first line and `StepsPhone` on the second. Then **Set Variable** → `Steps`.
   Without a watch, use only the iPhone block and set it straight to `Steps`.

**Send**
10. **Get Contents of URL**:
    - URL: the Address from the app.
    - Method: **POST**.
    - Headers: `apikey` = the apikey from the app, and `Content-Type` = `application/json`.
    - Request Body: **JSON**, with nine **Text** fields at the top level (no Dictionary):
      `p_token` = `Key`, `hrv` = `HRV`, `rhr` = `RHR`, `weight` = `Weight`, `sleep` = `Sleep`, `steps` = `Steps`,
      `hr` = `HR`, `vo2` = `VO2`, `shr` = `SleepHR`. (`hr` and `vo2` need migration 0009, `shr` needs 0011; run each migration before adding its field, or the whole sync fails.)
11. **Get Dictionary Value**: `message` from Contents of URL.
12. **Show Notification**: Dictionary Value.

## 4. First run

1. Set `Days` to 90 and run the Shortcut once from the Shortcuts app.
2. Allow Health access for every type it asks about.
3. A notification with your numbers means it worked. Set `Days` back to 2.
4. If you see an error instead, send a screenshot of it.

## 5. Every morning at 9:00

1. Shortcuts → Automation → **+** → **Time of Day**.
2. Set 09:00, Daily, and **Run Immediately**.
3. For the action, choose **Run Shortcut** → *Gym Health Sync*.

You can also sync any time with Settings → **Sync Health now**.

## 5b. Steps nudge: a second run in the afternoon (migration 0021)
The steps nudge (Settings > Notifications > Steps behind) only knows today's steps when the Shortcut has sent them,
and it only fires on steps synced in the last 2 hours. Add a second automation:
1. Shortcuts > Automation > + > Time of Day: about 15 minutes before your nudge time (nudge 18:00 -> 17:45), Daily.
2. Run Immediately (no "Ask Before Running"), action: Run Shortcut > Gym Health Sync.
3. Run migration `supabase/migrations/0021_steps_nudge.sql` once in the SQL Editor. Its last line should show `job: notify-steps`.
The nudge then says how many steps you have, how many are left to your goal (or your 4-week average) and how long a walk
makes it up, once a day, and only when you're under 85% of the pace for that time of day (07:00 to 22:00).

## Notes

- Sending the same days twice is safe: samples the database already has are skipped.
- A night belongs to the morning it ends on. Any sleep that ends between 18:00 the day before and
  18:00 counts for that morning.
- HRV for a morning is the mean of the SDNN samples taken while asleep.
- Resting HR for a morning is the mean of the 5 lowest heart-rate readings while asleep (0011). The Watch's own
  Resting Heart Rate is used only when there are fewer than 5, because the Watch writes it later in the day.
- Sleep counts only from sources whose name contains "watch". You can change this in settings under
  `health.sleepSourceContains`.
- Stage names are read in English. If the phone is in another language and sleep looks wrong,
  send a screenshot of one line.

## Adding heart rate and VO2max to an existing Shortcut (migration 0009)

1. Supabase → SQL Editor → New query → paste `supabase/migrations/0009_cardio_health.sql` → Run.
2. In the Shortcut, copy the HRV block twice (long-press the **Find Health Samples** action → Duplicate,
   and the same for its Repeat, Combine Text and Set Variable).
3. First copy: Type **Heart Rate**, Sort by **Value**, **Largest First**, Limit on, **400**. Set Variable → `HR`.
   No Value filter: the database drops readings under 100 bpm, and a 4x4 needs only about 200 of the top readings.
4. Second copy: Type **VO2 Max**, Set Variable → `VO2`.
5. In **Get Contents of URL**, add two Text fields: `hr` = `HR` and `vo2` = `VO2`.
6. Run it once. The notification looks as before; on Mondays it ends with "Scorecard ready".
   Then open the app's Cardio tab: a 4x4 done with the watch on shows under "Found in Health".

## Adding sleeping heart rate for the morning resting HR (migration 0011)

1. Supabase → SQL Editor → New query → paste `supabase/migrations/0011_sleep_rhr.sql` → Run.
2. In the Shortcut, duplicate the **Heart Rate** block (Find Health Samples, Repeat, Combine Text, Set Variable).
3. In the copy: Sort by **Start Date, Latest First**, Limit **300** (never sort by Value: iOS may sort it as text). Set Variable → `SleepHR`.
   A copied block keeps its blue variables pointing at the ORIGINAL block. Re-pick each one from the copy itself: the Repeat's *Health Samples* (this Find), the Text's *Formatted Date* (this Format Date), Combine's *Repeat Results* (this End Repeat).
4. In **Get Contents of URL**, add one Text field: `shr` = `SleepHR`.
5. Run it once. In the notification's `received.shr`, the first line should be a time from last night. No backfill: the baseline moves to sleeping resting HR over the following weeks.
