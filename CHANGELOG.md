# Changelog

## 0.81.1 (2027-01-02)
The next set follows the weight you used (idea 180). No migration.
- Do a set at another weight than planned and the sets after it move along by the same kg. Their reps start from what you just did, with the drop the plan already had between the sets.
- Fixing the weight of your last set moves the sets still to do too.
- Under 5 reps the next set is still one step lighter.

## 0.81.0 (2027-01-02)
Warm-up sets you can log, and lifts you can skip for the day. No migration.
- Warm-ups are rows like the working sets: change weight or reps, tap ✓, fix them later, undo. 1 min rest between warm-ups, the full rest before set 1. "Skip warm-up" goes straight to the working sets.
- The full warm-up (3 sets) goes to the first two exercises you really do, not the first two in the plan. Start with another exercise and it gets the 3 sets; the rest get 1 as before.
- Warm-ups are saved as warm-ups and never count for targets, records, sets or XP. A past session shows them under each exercise.
- ⋯ menu: "Skip today" leaves an exercise out of this session only (with Undo), "Add a warm-up set" adds one. Pull-ups and other bodyweight lifts get none by themselves.
- Barbell and Smith warm-ups are never lighter than the bar.
- The rest bar, voice logging and the lock-screen alert follow the exercise you are on, also when you didn't start at the top.

## 0.80.1 (2026-12-30)
The speed-ups of 0.79.0 are off again: the iPhone froze in both versions that had them. No migration.
- The freeze guard saw nothing, so the page was probably stopped by iOS and not just busy. The app now also keeps a small note on the phone of what it is doing. If it ends abruptly, the next start saves that step in the settings at once.
- The coach's numbers, the heaviest work in the background, rest for a day when they were started and never finished.
- The background work still waits while you touch or scroll, and opening the app still skips the needless saves.

## 0.80.0 (2026-12-29)
The speed work of 0.79.0 is back, now with a guard against freezes. Every feature and number is the same. No migration.
- What froze the iPhone in 0.79.0 was not found: it never happened in tests, also not with real data. So the app now watches itself (src/lib/guard.ts). When the screen doesn't answer for 5 seconds, a small helper beside the app writes down when and where. At the next start the speed-ups are off for this version, and the freeze is saved in the settings so the cause can be found. Settings has a button to turn them on again.
- The app opens with the login and settings kept on the phone, and changing tabs uses what was downloaded in the last 3 minutes.
- The work in the background (the coach's numbers) waits while you touch or scroll the screen.
- Opening the app no longer saves your settings again when nothing changed. Two of those saves ran at every start.

## 0.79.1 (2026-12-29)
Puts the code of 0.78.1 back. After 0.79.0 the app stopped reacting on the iPhone: tabs didn't change and scrolling showed blank space. The cause is not found yet, so all of 0.79.0's speed work is taken out until it is. No migration; nothing saved is affected.

## 0.79.0 (2026-12-29)
Faster again, mostly on a weak signal. Every feature and number is the same. No migration.
- The app opens with the login and settings kept on the phone, and no longer waits for the database first. Settings changed elsewhere (the coach, another device) still replace them when they arrive.
- Changing tabs no longer downloads everything again. What the database answered is used again for 3 minutes while the app stays open, and screens that need the same rows share one download. Saving something, coming back to the app and pulling down to refresh still ask the database again (src/lib/netcache.ts).
- When the login can't be renewed on a weak signal, the app keeps showing the phone's copy and keeps your changes waiting. Before, it could ask as a stranger and get empty lists.
- Tips, Report, Stats and Today work their numbers out once per visit: the food copy never counted as unchanged, so they did it twice. Recovery verdicts are shared between tabs.
- Muscle recovery adds up each session's sets once.

## 0.78.1 (2026-12-28)
Much faster: no more freeze after opening Today, and tabs open at once. No migration; no number changes.
- The app froze for seconds shortly after Today opened, while it worked out the coach's numbers (all screens since 0.78.0). The cause: since 0.77.0 every set of every session looked its exercise up in the whole exercise library, thousands of times. It is looked up once now, and the coach's numbers are worked out in small steps so taps and scrolling go first.
- Train, Tips, Report, Stats and Cardio used the same calculation and are faster too. A morning's recovery verdict is worked out once, not again for every number that needs it.
- Changing tabs no longer waits for your settings from the database.
- When a refresh brings nothing new, a screen no longer works everything out again.
- A tab always opens at its top.

## 0.78.0 (2026-12-28)
The Claude coach sees everything (migration 0044, then redeploy the coach function). It only reads more; it can't change anything new.
- Any of your tables in full: every set with its recommended weight and warm-ups, foods and own recipes, cooked batches, week kitchen plans, Health daily numbers and samples, Watch workouts, week actions, VO2max, e1RM points, every program version, injuries and goals of the past, and the edit history. By date and in pages.
- What the other screens work out: every Stats number with its trend, the stats lab's links and your dashboards, the game (level, streak, quests, badges), vitamins and minerals against the reference, what cardio costs each muscle and this week's cardio plan, session strain, last night's sleep stages, the program lab's reading of you and the year so far. The app sends them with its numbers when Today opens.
- Coach and Health keys are never shown.

## 0.77.0 (2026-12-28)
Cardio counts in muscle recovery by what it really takes, and learns from your lifts. No migration.
- Every cardio session becomes lifting sets per muscle: minutes × heart rate (hard minutes count far more) × the muscles the machine uses. Before, each machine had a fixed number of sets, whatever the time and heart rate.
- Intervals are counted as hard and easy minutes, from the peaks you logged. Incline moves work to the glutes and hamstrings. An everyday walk still costs nothing.
- Cardio clears faster than lifting: legs are weaker for 4 to 8 hours and about back after a day on the bike. Running takes longer.
- It learns: your strength in lifts done while a muscle is still tired from cardio, against your lifts without cardio, moves the cost per muscle away from the studies' number and towards yours.
- Your own recovery speed per muscle no longer blames lifting for tiredness that came from cardio.
- New card Cost to your muscles on Cardio: what is still tired now, cardio against lifting sets a week, all machines side by side, and what it learned, with a chart. Each session's details show its cost and when each muscle is back.

## 0.76.0 (2026-12-28)
Vitamins, minerals and oils in Food. No migration; your past log is covered too, as the values are worked out from the foods you logged.
- A card under the day's macros: how many of 23 nutrients your last 7 whole days cover, and which are low. Tap it for 12 vitamins, 8 minerals and 3 fatty acids against the reference, as your average or for one day, and how your fat splits.
- Tap a nutrient for what it does, 4 weeks of days, which of your foods give it, and everyday foods with the most.
- Labels rarely list vitamins. What yours leave out is borrowed from the closest generic food and marked ≈. Check the matches shows what each food counts as; you can pick a closer one or none. A switch turns all estimates off.
- Supplements: add one with what a dose gives. Own foods have fields for vitamins on the label, and scanned products bring theirs along.
- Status needs 3 whole days, each with foods for at least 70% of its calories known; under 70% of the reference is low. Over an upper limit is said only for the average. The coach reads the average too.
- Not covered: iodine (rarely measured in food tables) and what cooking a recipe loses.
- Sources: reference values and upper levels from EFSA (vitamin values as listed by ANSES), food values from USDA FoodData Central and FNDDS. American fortification of flour, milk and cereal is taken out, as European products mostly don't have it. The 70% limits and the matches are the app's own.

## 0.75.0 (2026-12-28)
Cardio on any machine, more interval formats and easy workouts. Migration 0043 (a details column and three interval formats).
- Types: bike, run, walk, stairmaster, elliptical, rower, ski machine, swim and jump rope, plus Other. Each asks only what suits it: distance, incline, level, floors, watts or a 500 m split. Distance fills in from your Watch.
- Pick a workout: Easy (20, 30, 45 or 60 min), 4x4, 1x4, 10x1, 4x8 or 30/15, then a machine. Nothing is preselected, also when you log by hand.
- Each machine has its own hard number: watts, km/h, % incline, level or split. The first time it is worked out from your latest hard session elsewhere through the oxygen cost, or from your easy pace. After a clean session it goes one step up. The timer and the lock-screen alerts show it.
- Easy workouts run in the timer too, with your talking-pace heart rate on screen.
- By type, a new card: speed, metres per heartbeat, VO2max from steady sessions, distance, climb, hard number, heart rate and kcal per hour for each type, best efforts, and all types side by side for the year. Stats gets weekly distance and metres per beat.
- Freshness counts the muscles each machine uses. The week's plan, quests and tips say hard or easy cardio in place of rides; any hard format on any machine counts.
- The coach reads the new numbers.
- Sources: ACSM walking and running equations; stairs from Teh & Aziz 2002; rowing split from Concept2; 4x8 from Seiler 2013; 1x4 from Tjønna 2013. The first-time targets, the steps up and the muscle shares are the app's own.

## 0.74.0 (2026-12-27)
Food gaps filled from Today, and Drinks folds when you don't use it (ideas 178, 179). No migration.
- Today asks about a day without food in the last 3 days, one at a time: About usual (the middle of your fully logged days of the last 4 weeks), More (a fifth on top), Log the foods, or Leave empty. It is saved as an estimate, so it never counts as on target and stays out of the maintenance. Undo is right there.
- Drinks folds to one line after a week without a tap, and opens again once you log a drink.
- Late caffeine and Late meal are now ticked by themselves also when the Drinks card is folded or hidden.

## 0.73.3 (2026-12-27)
Six wrong numbers and answers fixed (ideas 172-177). No migration.
- Maintenance: when the weight trend is too jumpy (more than 600 kcal either way), or creatine is in its first 4 weeks, Tips says it isn't clear yet, the target check keeps the last good number, and the Watch comparison waits. The check also says that part of a gain can be creatine water.
- Creatine: a few missed ticks no longer make the app forget when you started.
- Pain: a lift marked painful is asked about until you train it again or answer, not for 14 days only, and Today asks too. Until then tips don't suggest more sets for that muscle.
- Resting heart rate: before last night's data is in, your normal is the one of whole nights, not of daytime readings.
- The coach gets the same session as Train after a break: fewer sets, and 85% of them the second time.
- Records: more reps at the same weight is the better set, also when both count as 10 reps in the estimate.

## 0.73.2 (2026-12-26)
A night with few HRV readings no longer makes resting HR count for more. No migration.
- With 1 or 2 HRV readings in the night, HRV still moves the recovery score less, but resting HR, breathing and wrist temperature now keep their normal weight. 26 Dec goes from 7 to 17. Nights with 3 or more readings score as before.

## 0.73.1 (2026-12-26)
The line under a low recovery score names the real reason. No migration.
- It now names what cost the most points (resting HR, HRV, breathing, wrist temperature or sleep times), and a second one if it cost at least half as much. Before, it named HRV whenever HRV was under your normal, also when resting HR did the damage. The score itself is worked out as before.

## 0.73.0 (2026-12-24)
Less to do and read on Today (ideas 161, 163) and a switch for the later sets (164). No migration.
- Today: this week's quests sit in the to-do list with their counts, and one that is already a to-do isn't listed twice. Sleep, Movement and fitness and Next 7 days fold to one line with their number when nothing needs you: sleep opens after a short night and in the evening, the week opens on Sunday and Monday. A tap opens a card for the day; Edit Today's cards can keep them all open.
- Late meal: ticked by itself when you logged 300 kcal or more after 21:00. Take it off and it stays off.
- Settings > Training: "Sets 2 and 3 follow your usual drop", off by default. Set 1 still asks for one more rep; later sets ask for set 1 minus the reps you usually lose on that lift.

## 0.72.1 (2026-12-24)
Four misleading numbers (ideas 157-160) and one volume tip instead of two (162). No migration.
- Strength: a set of more than 10 reps now counts as at least 10 in the charts, records and stalls, also when the session has a shorter set. One more rep at the same weight no longer reads as a drop. The weights the app plans are worked out as before.
- A lift that is on two days: when the other day did clearly better in the last 3 weeks, today's plan meets it halfway, at most one step heavier. The reason says so.
- Target check: one that had too few weigh-ins comes back as soon as both weeks have enough, instead of two weeks later.
- Tips: muscles you are resting because of an injury or a sore lift get no advice to add sets or swap. The two long lists about sets and days are one tip on the three muscles that get least, with a button to a ready draft in the program lab.

## 0.72.0 (2026-12-24)
Faster, cleaner logging (ideas 152-156, no migration).
- Food search: 188 everyday foods come first, with short names, and are found by their Romanian names too, with or without accents. Words match from their start, so "unt" no longer finds "mountain". The rest of the USDA list is still there below.
- Wrong food values: when you save or scan a food, the app says what can't be right (kilojoules, a whole portion saved as 100 g, macros that don't add up, copied fibre, sodium in mg) and offers a one-tap correction where it knows one. The Food screen lists the foods you already have with odd values; "It's right" silences one. Food already logged keeps its numbers.
- Meal times: food logged for an earlier day, or for a meal of today that is long past, gets that meal's usual time. The time can be changed on the entry. Moving an entry to another day does the same. The late-meal pattern no longer counts times that belong to another day.
- Rest bar: shows the next set, and Undo sits in the bar for a few seconds after a set.
- Progress: topic and period are two menus in one row. All charts are still there.

## 0.71.0 (2026-12-24)
Pain leads to a plan, and fewer questions (ideas 148-151). The app needs no migration; 0042 brings the no-night rule of 0.70.1 to the morning notification.
- Pain: after "Stop this exercise" the app asks where and how bad, lists the lifts that usually load that spot, and leaves out the ones you keep ticked until it's pain-free, also in the rest of today's session. Once healed they come back at 60%, 80%, then as usual. Before a session it asks about a lift that hurt last time.
- Injuries (pain check, next step) show on Today without a coach address too.
- Pump and joints: one question after the session, "Anything unusual?", instead of two per exercise. Lifts you don't tap count as normal.
- Drinks: a food can be a drink with caffeine. What you log in Food fills water and caffeine on Today, and the caffeine cutoff. Scanned products bring it along; it can be set in Edit food. A second water button for your own bottle (Settings, 500 ml).
- Morning: one button, "Nothing special". Alcohol is asked outright only after a night that looks different from your normal.

## 0.70.1 (2026-12-24)
Five wrong answers fixed (ideas 143-147, no migration).
- Estimated maintenance: a target check without enough weigh-ins no longer saves one, and a number that can't be real is never used; the last good estimate stays. Energy balance, tips and "what if" follow.
- Weigh-ins: a real change no longer counts as noise. A reading is left out when it is 1.5 kg or more from what your other weigh-ins in the 10 days either side point to (was 0.5 kg from the week's median). One reading a morning: the first fasted one.
- A morning without night data (Watch not worn or not synced) gets no score and no "Rest today" from the daytime resting heart rate; Today asks how you feel instead.
- Pull-ups and other body weight lifts: more reps at the same added weight is progress, also when you weigh a little less that day.
- Tips: one tip per lift, and this week's actions go once they are done (the hard ride, the check-in, the target check). The scorecard shows them ticked.

## 0.70.0 (2026-12-24)
Recipe library: 248 healthy recipes to add to your own (no migration). Opens from Food > Add food > Recipes, and from the week plan.
- 44 breakfasts, 110 mains (with the 10 starter dishes), 21 soups, 28 salads, 31 snacks and 14 sides. Search by dish or ingredient; filters for 20 minutes or less, high protein, high fibre, meatless, fish and freezer.
- Each one shows calories, protein, carbs, fat, fibre and salt for one portion, the ingredients in grams for the portions you want, how to make it and how long it keeps.
- Every recipe is checked by a test: saturated fat at most 10% of calories, salt at most 1.7 g a meal, and enough protein, fibre and vegetables. The recipes were written for this app and have not been test-cooked.
- A recipe from the library can be logged as "1 portion"; weighing the pot updates what a portion weighs. The method shows when you cook.
- The big cook only picks dishes that keep: no breakfasts, salads or dishes best eaten at once. Water is left off the shopping list.
- Starter dishes: more vegetables in two, less salt in two.

## 0.69.0 (2026-12-24)
The Claude coach, round 2 (migrations 0039 and 0041, then redeploy the coach function with the Supabase CLI).
- Backups (the app's export and the weekly backup, 0041) now keep injuries, goals, coach messages and the coach's notes.
- Screens in the Claude chat: charts of a lift's e1RM, recovery, weight and food; today's session as a card you can edit and send to the app; suggestions with Apply and Dismiss; the muscle map; a food plate that closes today's calorie and protein gap with foods you eat often (Log buttons); "what if" sliders on your own strength model and on calories vs weight.
- Apply in the chat: the app applies the change the next time Today opens, or tells you why it no longer fits.
- Today's session from the chat shows on Train with a switch to use it.
- Temporary plans: a few changes until a date, then your usual program comes back by itself (or End it now).
- Injury mode: the coach records an injury, the plan leaves those movements out, Today asks a 0-10 pain check and shows the next step back.
- Goals with a date on Today (weight, a lift, waist, a weekly habit) with progress against time.
- Notes from the coach on Today, and session debriefs on the session.
- Optional photo review: off by default; when on, the coach sees small copies of your last two photo days only.
- "Ask the coach" links on Today open a Claude chat with the question typed in.
- A coach skill, small forms in the chat (check-in, pain, goals) and the newest connector protocol.
- Fixed: the coach saw goals as empty, and lift changes rounded to 0.

## 0.68.0 (2026-12-24)
Week kitchen: plan a week of meals around one big cook (idea 136). Needs migration 0040_week_plans.sql.
- Food > Plan a week of meals: tap the meals you eat out, pick the cooking day and how many dishes. The app plans the rest against your calories, protein, net carbs and fat, on the phone and without signal.
- A meal out counts as the middle of your biggest single meals in the log (or your own number); the rest of that day is filled around it.
- Big cook: raw amounts for exactly the portions you need, sized to your calorie target. Weigh the pot once and every portion has its real numbers. The first 3 days stay in the fridge, the rest is frozen; cooked rice keeps 1 day.
- 10 starter dishes to add, change or delete. A recipe can now be deleted, and marked as not suited to the freezer.
- Breakfasts and snacks come from foods you eat, in your usual amounts. Left out: takeaway, estimates, raw meat, sweets and soft drinks. "Another idea", "Keep this" and "Never plan" change a meal.
- "Ate it" on the Food tab logs a planned meal in one tap; deleting the entry undoes it.
- When a day goes differently, "Refit the rest" moves uneaten portions to later meals and fills today around what you logged. Spare frozen portions go into your next plan.
- Shopping list from the plan, with ticks that are kept. The list of what you usually eat is still there.

## 0.67.0 (2026-12-24)
Program lab: upper/lower (no migration; redeploy the coach function so the coach knows the new days).
- A fourth version from your own exercises: two days instead of three, so each muscle comes round more often. Upper is no longer than your longest session now, lower no longer than your shortest. Calves get an exercise if you have none. It lists every lift with its sets a week, and what is left out.
- When you use it, the rest follows: the first-set check goes with its lift, hard rides stay away from lower, the sprint finisher comes after upper, and abs keep their turn. Going back restores your old days. Changing the days needs a connection.
- After a change of program the next session is for the other half of the body, so you never train the same half twice in a row because of the switch.

## 0.66.0 (2026-12-24)
Program lab: other versions of your program next to the one you run now (no migration). Opens from Train > Edit program.
- Three drafts made from your own sets. Evener: same length, sets move from muscles that get plenty to the ones that get least. Shorter: about a fifth fewer sets, taken where they cost least. Focus: one or two muscles you pick get more, the others give some up.
- For each: sets a week per muscle against now, minutes per session and per week, how often a muscle is trained and how recovered it is, and the reason for every changed exercise. No session gets longer than your longest one now, and a lift that hurts never gains sets.
- Take each day from a different version, or change sets by hand. Nothing changes until you tap Use this program. Your old program is kept, with "Go back to this".
- Four weeks after a switch: strength, session length and sets, before and since.
- Fixed: "Cable straight one arm pulldown" was read as a normal pulldown, so it added biceps sets that were not there. It now counts for lats only.

## 0.65.1 (2026-12-24)
Experiments on yourself. Needs migration 0038_experiments.sql, then redeploy the coach function.
- Progress > Tips > Experiments: the first test is late or early dinner, judged on your heart rate while asleep. The app draws at random which evenings are early or late, 2 of each in every 4.
- Today shows tonight's version, with an evening notification if you want it. The morning check-in asks if the evening went as drawn.
- Nights with drinks, illness, a trip or no Watch data are replaced, until 20 count. There is no score while it runs.
- The verdict says how big the difference is, the range it likely lies in and how sure it is, and keeps "no difference that matters" apart from "can't tell". Every night is a dot on a chart.
- The draw, the times and the number of nights are locked in the database once a test starts.
- The coach can read finished tests. The weekly backup now has experiments, and the water and caffeine log it missed.

## 0.65.0 (2026-12-24)
Stats lab, a new tab in Progress (no migration).
- Dashboards: as many as you like, each with its own numbers, charts and comparisons. Three to start from: Pull day, Sleep and Bulk. New numbers for them: strength per kind of session and every lift's estimated max.
- Compare: two numbers by day, session or week, with a delay (sleep before the session, steps before the night), only on push, pull or legs days, and without party days or trips. Every day is a dot; bars show what follows a low, middle and high value. It replaces "Compare two numbers" on the overview.
- Links: the app searches all pairs in every second two-week block and checks what it finds in the blocks between. Links that hold up come first; unproven ones are listed apart as Maybe, with how many weeks they need. Updates every Monday.
- Slow trends are taken out first, so two numbers that both climb for months are not called linked. Resting heart rate uses whole nights only, because earlier mornings were measured another way.
- The lab loads up to 400 days of history.

## 0.64.1 (2026-12-24)
Bug test of 0.61 to 0.64 (no migration).
- Ride timer: a ride that ended with the phone locked saved too many minutes and wrong interval times, so the Watch's peaks could land in the wrong place. It now uses the real times, however late you save.
- Next watts: a clean ride without heart rate yet could get a double step from an older ride's heart rate.
- Editing a ride: correcting a mistyped peak heart rate now also corrects the ride's highest. A max heart rate test stays one when you change its note.
- A ride your Watch split in two is saved as one entry.
- Migration 0037: the same for a split ride that reaches the database before the app shows it (the other part is hidden, never deleted).
- "Do hard rides cost you lifting?" says when lifting sessions are missing, not hard rides. Cardio settings refuse a heart rate band that is upside down, and never show an empty max.
- Plan next week: closing it with "Not now" no longer ticks it off, and a rest day set there is no longer undone by the next tap in Next 7 days.
- Next up: tapping a finished weigh-in, ride or tape day opens its page instead of leaving an empty space.
- Sore lifts: a lift that hurts too is never the swap, and a session stopped 2 short counts as a step back.
- No signal: the app opens with your own settings from this phone. Before, it waited on grey boxes and then used the default settings.

## 0.64.0 (2026-12-24)
Cardio: right formulas, more numbers, an easier screen (no migration).
- Fixed: "watts per heartbeat" rose just from riding harder. It now counts the beats above your resting heart rate, and a change needs 5% to count.
- VO2max from every 4x4, on one chart with the Watch and the bike check. The level is rough; read the trend.
- The target heart rate follows your own max: 90-95% of a measured max, 85-95% while it is an estimate from your age. Switch it off in Cardio > Settings to use your own numbers.
- Optional max heart rate test in Cardio > Settings, with the steps of NTNU's exercise research group. The app asks before it uses the result.
- Next watts look at the average heart rate of your last two clean rides instead of one.
- Weekly score: compared with your usual week up to the same weekday, everyday walks apart, and a 12-week chart of points with your usual range (minutes are one tap away).
- Four big numbers on top of Cardio; tap one for its chart. Start stays in view. History can show rides, runs or walks only. Charts with too little data say what is missing.
- New: heart-rate graph of each ride with the intervals shaded and the ride before it behind, minutes above 85% and 90% of max, recovery drop (saved per ride, average of 4), climb across the intervals, records, month and year totals, and whether hard rides cost you strength in the gym (from 8 hard rides).
- Progress > Numbers has VO2max from 4x4s, recovery drop and climb too.

## 0.63.0 (2026-12-24)
Ride alerts with the phone locked. Needs migration 0036_ride_alerts.sql, then redeploy rest-push.
- During a ride started in the app, each change (hard, easy, cool down, done) comes as a notification with the minutes and watts. The 30/15 only sends the start and end of each set.
- Pause, skip and end move or cancel the alerts. An alert more than 30 seconds late is dropped.
- Works on phones with notifications on; tapping one opens Cardio.

## 0.62.0 (2026-12-24)
Easier screens, more numbers (no migration).
- Progress > Numbers: your numbers big on an overview you choose, the biggest moves of the last weeks, and one tab per topic (Training, Body, Food, Recovery, Cardio) with every number the app tracks: value, change, trend and range over 4 weeks, 12 weeks or 6 months. Every old chart is still there. New: strength index, strength for your weight, new bests, weight moved, sleep regularity, watts per heartbeat and more, and any two numbers compared side by side.
- Today: one "Next up" list in the order of the day; finished items shrink to one line. The next 7 days show rides too, and on Sunday you can plan next week (training days, rest, party days).
- Train: the day switch is on top and Start is always in view.
- "This lift hurts" on an exercise's page: swap it or leave it out, then come back over two lighter sessions (60% and 80%). Those sessions don't count as stuck. After 3 weeks it advises having it looked at.
- Tips: the 3 most pressing first, the rest under "All tips".
- "Did it help?": a training or food change made from a tip is checked after 4 weeks against the strength growth of the 4 weeks before, and you keep it or put it back.
- "Expected today" is judged on your last 10 sessions (Progress > Training > Strength predictions) and hidden on Train and in the morning message while it is no better than guessing "same as usual".
- Food: empty meals take one line, Add food and Scan stay in reach, and copying a meal from another day moved into the add screen. Each meal shows its protein.
- Explanations moved behind an "i", and everything you tap is at least 44 px high.
- Fixed: Progress, food history and heart rate read at most 1,000 rows per request, so long histories were cut off; now all pages are read. Weekly cardio minutes no longer count the bike check twice.

## 0.61.0 (2026-12-24)
Cardio revamp. Needs migration 0035_cardio_one_ride.sql before deploying.
- One ride, one entry: a ride you log joins the Watch's workout of that day instead of standing next to it. The migration joins the old doubles too (the Watch's copy is hidden, not deleted).
- Weekly plan on the Cardio tab and Today: places the hard ride away from legs, trips and go-lighter mornings, and says which day. Goal "Hold fitness" is 2 sessions a week, 1 hard; "Build fitness" is 3 with 2 hard (Cardio > Settings). Everyday walks do not count as a session.
- Start ride: a full-screen interval timer with the watts, beeps, pause, skip and arm help. It carries on after the app reloads and fills in the log at the end.
- 30/15 intervals (3 sets of 13 x 30 s) as an option to try. The 4x4 stays the default.
- Heart rate zones from your own resting and max heart rate. The max is the higher of your 2nd highest peak and 211 - 0.64 x age, or the one you type in.
- Interval peaks and the drop in the minute after come from the Watch. A Watch ride shaped like a 4x4 asks "Was this a 4x4?" and only needs the watts.
- Smarter watts: +10 W when the last 4x4 was clean and under the heart rate band, +5 inside it, the same when over it or not clean, and about 5% less once after 3 weeks off.
- Getting fitter: watts per heartbeat, and a monthly bike check (6 steady minutes in the warm-up) with a VO2max estimate, next to the watts and the Watch's VO2max.
- Weekly cardio score from minutes and heart rate, against your usual week.
- Sprint finishers stay at the start number of reps instead of growing every week.

## 0.60.0 (2026-12-24)
Pull-up targets follow your body weight (no migration).
- The added weight stays the same, and the rep target is worked out from the total you lift (you + the added kg). About 2.5 kg heavier than last time (water, big meal) asks for 1 rep less per set; lighter asks for more. Under about 1.5 kg of change nothing moves.
- The exercise card says so when it happens: "You are 2.5 kg heavier than last time, so targets are 1 rep lower than usual."
- It uses this morning's weigh-in (also one not synced yet, for a gym without signal), else your 7-day average. The same goes for every exercise where your body is part of the load, assisted machines included.
- Old sets saved without a body weight now use the weigh-in from around that day, not today's, so a heavy day no longer makes your past pull-ups look stronger.

## 0.59.0 (2026-12-21)
Abs on leg days too (no migration).
- Abs are now due every other session whatever the day: push, pull or legs. Leg days are no longer skipped.
- Abs done on a leg day now count, so the next session is the off day and the exercises keep alternating.
- A missed abs day still moves to the next session. The "Abs today" switch on Train still lets you turn them on or off for one session.
- The Claude coach's rules text says the same (takes effect next time the coach function is deployed).

## 0.58.0 (2026-12-19)
Morning weigh-in reminder on Today (no migration).
- Until you weigh in, Today shows a "Step on the scale" card with the weight box right there (and Not fasted), plus your last weigh-in. Adding a weight saves it and the card goes away.
- It shows until 12:00 by default (Settings > Rules > Body and check-ins: "Weigh-in reminder on Today until"), not while you are on a trip, and "Not today" hides it until tomorrow.
- It sits right after the level card; move it or switch it off under Edit Today's cards. A weight from the scale's Health sync also counts.

## 0.57.0 (2026-12-19)
A bigger Claude coach (all 10 ideas from the coach list). Needs migration 0034_coach_more.sql, then redeploy the coach function (docs/COACH.md).
- The coach sees the app's own numbers: score and verdict per morning with reasons, e1RM per lift with 4-week change, stalls and deload watch, the next session with weights, muscle recovery, sleep debt, strength balance, the Tips, the week text and the month report. Today saves them (coach_snapshots) while a coach address is on.
- Your rules go with it: how rotation, double progression, stalls, the push gate and recovery work, plus your exact settings, so its advice fits your system.
- New read tools: exercise library and swaps (same movement first), trips, party days, day tags, exercise notes, photo and check-in dates, earlier suggestions.
- Two kinds of address in Settings: read only, or coach. A coach address can suggest changes (swap, sets, reps, rest, add, remove, reorder, deload week, kcal and macro target). They show on Today and in Settings as Coach suggestions with Apply and Dismiss; nothing changes until you tap Apply, and Apply checks the suggestion against your program as it is now.
- It can also log a weigh-in, a food, water or caffeine and this morning's check-in from the chat (Undo under What the coach did), and keep notes between chats (Coach notes; delete any). Notes come back at the start of every chat.
- Ready-made prompts in Claude's + menu: Weekly review, Plan my week, Why is this lift stuck?, Fix my food this week, Should I train today?, Monthly review.
- Migration 0034 also gives the coach function read access to your tables (new Supabase projects don't by default).

## 0.56.1 (2026-12-18)
Weekly sets per muscle show one decimal (no migration).
- Progress showed float noise like "13.349999999999998 of 13.35 sets" once secondary muscles added fractions of a set. Done and planned are now rounded to one decimal, so a full week also compares as met (13.3 of 13.3, not orange).

## 0.56.0 (2026-12-18)
Secondary muscle shares from studies, stronger muscle colours, muscles worked on the session summary (no migration).
- Shares now come from studies (sources in rules/synergists.ts): muscle growth where a training study measured it (Ogasawara 2013 bench → triceps 57%; Gentil 2015 pulldown → biceps 100%; Mannarino 2019 row → biceps 47%; Plotkin 2023 squat → glutes 92%, adductors 53%, hamstrings 0; hip thrust → quads 54%), EMG where only activity was measured (Campos 2020, Rodríguez-Ridao 2020: bench → front delts 64%, side delts 17%; shoulder press → side delts 92%; lateral raise → front delts 64%; incline → front delts 81%), and 50% where neither exists (Pelland 2024: counting other muscles' sets as half fit growth best). Muscles that only hold a position are left out. The 0.6 cap is gone.
- Muscle picture: primary muscles red, secondary muscles amber, both strong; the % changes the shade only a little.
- Session summary: new "Muscles worked" card with the picture and, per muscle, sets aimed at it plus sets' worth from other exercises (e.g. Triceps 3 sets + 3.2 from chest press and shoulder press).
- Exercise details during a session (tap the name) show the same primary/secondary picture.

## 0.55.0 (2026-12-18)
Exercises show their primary and secondary muscles, and secondary muscles count by how much the movement works them (no migration).
- The exercise page, the program list and "All" show the primary muscle and each secondary muscle with its share of a set, e.g. Machine Chest Press: Chest · also Front delts 50%, Triceps 40%.
- Shares come per movement (rules/synergists): 0.1 to 0.2 for muscles that only steady the weight, 0.4 to 0.6 for muscles that help move it through a full range. No secondary muscle counts more than 0.6. Basis: Pelland 2024 (indirect sets fit growth at about half a set on average) plus EMG and growth studies per movement.
- Exercises with no secondary muscles set (all the imported ones) now get their movement's usual ones, so pressing counts a little for front delts and triceps, rows and pulldowns for biceps and rear delts, squats for glutes and adductors.
- Weekly sets per muscle, muscle recovery (freshness), the muscle chart and progress use these shares instead of a flat half.
- The exercise page also shows them on the muscle chart: the primary muscle in full colour, each secondary one lighter the less it counts.
- Editing an exercise shows the secondary chips pre-selected with their %. Your own picks win; a muscle the movement doesn't list counts 0.3.

## 0.54.0 (2026-12-18)
"Short on time" now protects the session's weakest muscles (no migration).
- When a session is cut to 30, 45 or 60 minutes, the accessories for muscles that are behind the rest (the muscle balance: strength level and tape) are cut last, after every other accessory. The 2 main lifts still go last of all.
- Among the rest, sets come off the exercise whose muscle is furthest ahead of your typical muscle first, and it is the first to drop out. Without balance data it works as before (most sets, latest exercise first).
- The hint under the chips says which muscles were protected ("Lats and Rear delts cut last: behind your other muscles").
- On the import data, Pull at 45 min keeps both main lifts whole plus the one-arm pulldown (lats) and archer pull (rear delts); curls, seated row and lateral raise go.

## 0.53.3 (2026-12-17)
Month-end muscle changes keep your sessions the same length (no migration).
- A set added to a muscle that is behind now comes from a muscle that is ahead of the rest, on the same day first: that day's session keeps its length, the week keeps its number of sets. One tap ("Move the set") changes both exercises.
- The giving muscle must still keep at least 4 hard sets a week (tips.balance.donorMinSets): muscle and strength hold on far less volume than it takes to build them (Spiering 2021). It is never a muscle that is itself behind.
- With no muscle that can spare a set, only changes that cost no time are suggested: do the exercise first, or try a different one.
- On the import data the pull day would move a lateral raise set to the archer pull (rear delts) and a one-hand row set to the one-arm pulldown (lats): same pull session length.

## 0.53.2 (2026-12-17)
Muscle balance now measures how developed each muscle is today against the others, not how fast it changed (no migration).
- Strength: each lift's best estimated 1-rep max of the last 6 weeks is placed on Strength Level's standards for men (Beginner to Elite = 5th to 95th percentile), scaled to your bodyweight. One-arm or one-leg lifts count × 1.7 (bilateral deficit) at half weight; plate-loaded per side × 2; Smith squat plates + 20 kg bar. Cable adductor and a machine hyperextension have no fair standard and are left out. A muscle's level is the average of its lifts.
- Strength part: spread of the muscles' levels beyond what machine differences alone give (about 0.35 SD per lift). Size part: each tape site (latest 2 tapes within 6 weeks) against McCallum's proportions (arm 36% of chest, forearm 29%, thigh 53%, calf 34%, neck 37%, shoulders 1.13 × chest), scaled to your typical site. Score = 60% strength + 40% size, each 100 × e^(−1.4 × (spread ÷ scale)²): half a level apart or 6% off proportion scores 70.
- Behind: a third of a level under your typical muscle, or 5% under proportion on the tape (unless the other is clearly ahead). Ahead on both gets the "one set less" card. Report shows each muscle's percentile and a tape table (now vs in proportion).

## 0.53.1 (2026-12-17)
Tape measurements now count in the muscle balance (no migration).
- Each tape site gets its own size trend over the same 12 weeks (3+ tapes over 4+ weeks): shoulders (delts), chest (chest, lats), arm (biceps, triceps; relaxed stands in for flexed), forearm, thigh (quads, hamstrings, adductors), calf. Waist and neck are left out (mostly fat). Sites are compared with your typical site, so fat gain or loss that moves every site cancels out.
- A muscle lags when it is behind on strength or on size, unless the other signal says it is clearly ahead. One ahead on both is "worked a lot": at month end it gets a card for one set less (only when something lags or it is over 20 sets a week, and it keeps 10+).
- The score adds a size part when 3+ sites have a trend (45% strength evenness, 30% pairs, 25% size evenness). Renamed to Muscle balance.

## 0.53.0 (2026-12-17)
Strength balance score, a month-end program change for muscles that lag, and adaptive rest (no migration).
- Strength balance (0 to 100): each lift gets its own trend over the last 12 weeks (Theil-Sen slope of the estimated 1-rep max, in % a month), each muscle is the average of its main lifts, and the score is 60% how alike the muscles' rates are and 40% whether opposing groups (push/pull, quads/hamstrings, upper/lower, front/rear delts) grow at the same pace. Both are measured against your pace (the typical muscle's rate, at least 2.5% a month). Shown on Progress > Report (with the last 6 month-ends) and as a Tips card.
- Month-end review (last 3 days of a month and the first 10 of the next): muscles at least 1%/month, a quarter of your pace and 1 robust SD behind the typical muscle get a Tips card with Apply, at most 2. Under 20 sets a week: one more set on its main exercise. Already 20+: move that exercise first on its day. Already first: a swap to another exercise for the same movement.
- Adaptive rest: after set 1, 1 rep under plan adds 30 s and 2+ add 60 s; from set 2 on, reps lost against the set before are compared with your usual for that exercise (88% kept until there is history) and 4/8/15 points worse add 15/30/60 s, 6 points better takes 15 s off. Always 2 to 4 minutes (Settings > Rules > Training). The rest bar says why.

## 0.52.2 (2026-12-17)
Rest days the app told you to take no longer count as missed (no migration).
- Train tab: "Missed a session" no longer shows the day after a rest verdict (fever, very short sleep, high resting HR with a low score, several mornings of low HRV). Illness, trips, days you marked as rest and the rest day after your days in a row were already left out.

## 0.52.1 (2026-12-17)
Walks no longer pull down leg recovery (no migration).
- A Watch walk of 30+ minutes counted as a set on quads and calves, and any load, however light, needed the full time of a hard leg day (60 h for quads), so a walk could leave quads around 50% the next morning. Walks now count nothing unless they last 90+ minutes (then one easy quad set).
- Loads under 4 sets now need less time (35% of a muscle's time for a token load, the full time at 4 sets), so an easy ride or a single set recovers in about a day, not two and a half.

## 0.52.0 (2026-12-17)
Round 6 ideas from other apps (71, 74, 76, 79, 83, 84). Needs migration 0033.
- Progress > Report > Year in review: the whole year on one page and one picture (sessions, kg lifted, new bests, your 15 most trained lifts, weight, waist, food, sleep), sessions month by month and the best month. Weigh-ins, sleep and food older than the phone keeps are fetched for it (Oura, Alpha Progression and Strava yearly reports).
- Session story: after a session, two or three plain lines on what stood out (a new best, best in N weeks, strength held on a low score, reps against last time, a lift clearly down, pace). The first line also goes on the share picture (Strava-style).
- How do you feel: when the numbers look off (lighter or rest day, low score, short night, illness signs), Today asks Off / Low / Okay / Good / Great. Good or great turns a "go lighter" day into a normal one (your call; rest rules stay); low or off makes a normal day lighter. Once 8 sessions have an answer, a tip says whether your feeling or the score tracks your strength better (Gentler Streak 6.0).
- Pump and joints: a finished exercise asks for pump (low, OK, great) and joints (fine, achy). A mostly low pump on a stuck, recovered muscle suggests a set more; a great pump holds that back. Achy joints 3 of the last 4 times on a lift suggest a swap (RP Hypertrophy).
- Fibre and salt on the Food tab, against 14 g fibre per 1,000 kcal and under 5 g salt (WHO), with how much of the day's food lists them. Close the gap leans to foods with fibre when the day is short. A tip when salt averages over the limit for the week. Salt limit in Settings > Your numbers.
- Today: "Edit Today's cards" at the bottom: hide cards and change their order. The score card stays at the top; the morning check-in comes back while it needs you.

## 0.51.1 (2026-12-17)
Watch workouts, first real data. Needs migration 0032.
- Caliber saves most gym sessions as a second workout (some left open for a day): session strain now takes the copy with the most heart-rate readings inside the session, and only those readings.
- A cardio entry without times (an imported bike ride) no longer hides every Watch workout of that day, only one of the same kind; the 6 Dec walk now shows. A workout the app added and you deleted stays deleted.

## 0.51.0 (2026-12-17)
Formulas upgraded with the new Health data, each from a study or an established formula. Needs migration 0031.
- HRV: the reduce rule now compares your 7-day HRV average with your own normal range (mean ± half an SD of the 60 days before), the HRV-guided training method (Plews 2012, Vesterinen 2016, Javaloyes 2019). It needs 14 mornings; before that the fixed limit in Settings still applies. Rest needs the range rule for 3+ mornings and resting HR up. The HRV tile shows this week's average and your range.
- Resting HR: mean of the lowest 10% of sleeping readings (at least 5), not the 5 lowest, so nights with more readings no longer read lower. Every whole-night morning is worked out again.
- Session strain: Banister's TRIMP from your heart-rate reserve (resting HR from the Watch) instead of 5 zones. Heart rate under 100 is now kept while a session runs, and a Watch workout over a session gives its own minute-by-minute heart rate.
- Sleep regularity (Sleep Regularity Index, Phillips 2017; Windred 2024): on the Sleep card, and in the recovery score against your usual (weight 0.1).
- Watch calories: your own correction factor (maintenance from food and weight ÷ the Watch's burn on the same days), with yesterday's burn on your scale (Tips).
- Heart rate recovery rating on the Movement card (12 bpm or less is the risk line, Cole 1999).
- WHO minutes count the Watch's exercise minutes, not only logged cardio.
- Session effort 0-10 after each session; weekly load, monotony and strain (Foster's session RPE) in Tips.
- Watch workouts: a fourth Health Auto Export automation ("4. Workouts"); cardio workouts appear in Cardio by themselves (not when you logged one at that time).
- Time in Daylight: on the Movement card and a sleep tip under an hour a day (Burns 2023).

## 0.50.1 (2026-12-17)
Calorie and protein averages no longer count incomplete days.
- The Calories and Protein 7-day average charts (Progress > Trends) counted days marked "Meals missing" (10-11 Dec) and a never-finished day with two entries (14 Dec, 376 kcal), so the average fell to 1,650 kcal. They now use complete days only, like the Food tab's week average.
- A past day that was never finished and has under 1,200 kcal logged now counts as meals missing everywhere (averages, on/off target, targets, report). The day's page says so, with "It was a complete day" to count it anyway. The limit is the new per-user setting nutrition.unfinishedMinKcal.
- Stalled-lift factors (calories and protein in the 3 days before) also skip incomplete days. No migration needed.

## 0.50.0 (2026-12-16)
Finish logging button on the Food tab.
- Today, once you have logged food, "Finish logging today" marks the day complete: the badge turns to Logged and the day counts for on/off target, the weekly numbers and the maintenance estimate straight away, instead of waiting for midnight.
- "Reopen day" undoes it. Past days work as before (complete unless you tap Meals missing). No migration needed.

## 0.49.0 (2026-12-16)
More of the app uses the Watch's daily numbers.
- Recovery score: a night's HRV counts fully from 3 readings; with 1 or 2 it counts a third or two thirds, so one odd reading moves the score less.
- Today's load and water target include Watch exercise minutes that no logged session or cardio covers (a walk, sport, a ride), shown under the load bar.
- Training burn and maintenance tips show what the Watch says you burn, next to the app's own numbers (the app's maintenance still comes from food and weight: Watch energy often runs high).

## 0.48.3 (2026-12-16)
One reading, one row. Needs migration 0030.
- The Shortcut and Health Auto Export round the same Apple Watch reading differently, so some readings were stored twice and counted twice in a night's HRV (up to 11 ms off). Copies are now skipped on import, existing ones hidden, and every morning worked out again.

## 0.48.2 (2026-12-16)
Recovery score and headline agree.
- While resting HR has no whole-night mornings to compare with, it counts as normal instead of being left out, so HRV alone no longer drives the score to the floor.
- A score under 40 with no rule against training now reads "Train, but go easy", with the reason (for example, HRV well under your normal).

## 0.48.1 (2026-12-16)
Daily-summary uploads only add the extra metrics. Needs migration 0029.
- A day's total (active energy, distance...) keeps its larger value: an upload can carry only part of its oldest day.
- The first "Gym extras" upload also had heart rate, HRV, sleep, steps, VO2 max and weight ticked; as day summaries they were saved as midnight readings and moved that morning's HRV. Uploads summarized by day now leave those out (with a note in the reply), and the 12 rows from that upload are hidden.

## 0.48.0 (2026-12-16)
Extra Health metrics in the app's numbers, and resting HR that knows how full the night was. Needs migration 0028.
- A third Health Auto Export automation, "Gym extras", sends one number a day of active and resting energy, exercise and stand time, flights, walking + running distance, breathing rate, blood oxygen, sleeping wrist temperature, walking heart rate, heart rate recovery, breathing disturbances, body fat and lean mass (Settings > Apple Health has its setup button).
- Illness warning: resting HR, HRV, breathing rate, wrist temperature and blood oxygen against your normal. Two signs together show a warning on Today; three make the day a reduce day.
- Recovery score: breathing rate and wrist temperature count a little (weight 0.1 each) when they are in.
- Today has a Movement and fitness card: movement against your 30-day average, the fitness trend (VO2 max, heart rate recovery, walking heart rate, last 4 weeks against the 4 before), last night's breathing, blood oxygen and wrist temperature, and body composition.
- Resting HR from Health Auto Export covers the whole night (about 10 bpm lower than the Shortcut's, which stopped at midnight). Mornings are now compared only with mornings built the same way, so resting HR counts in the score again after 7 whole nights. Calorie targets are unchanged.

## 0.47.4 (2026-12-16)
Same reading from the Shortcut and Health Auto Export is stored once. Needs migration 0027.
- The two apps spell the Watch's name with different spaces (and the Shortcut sends sleep with no source), so readings were saved twice. New readings are cleaned before saving; existing copies are hidden (nothing removed) and every morning is worked out again.

## 0.47.3 (2026-12-16)
Health Auto Export reads 12-hour times. Needs migration 0026.
- Uploads from an iPhone set to 12-hour time ("8:24 PM") were accepted but saved nothing, because the times were not recognised. Migration 0026 reads AM/PM times, one-digit hours and times without seconds.
- The import now reports how many readings it skipped and why, and keeps a short log of what each upload held (last 30), so a silent upload can be checked.

## 0.47.2 (2026-12-16)
Health Auto Export in two small automations. Needs migration 0025.
- Uploads of every raw heart-rate reading (3 days) were too big for the database and restarted it twice. Health Auto Export now uses two automations: heart, steps and weight as minute summaries (about 20x smaller), and sleep stages on their own.
- Settings > Apple Health shows a setup button for each.
- Migration 0025: sleeping heart rate also matches sleep stages already saved (sleep arrives separately); summarized steps are summed for the day (the phone already removes iPhone/Watch overlap).

## 0.47.1 (2026-12-16)
Health Auto Export import made fast. Needs migration 0024.
- The first manual export (7 days) timed out and overloaded the database: every heart-rate reading was compared with every sleep stage. Sleeping heart rate is now matched to the night's sleep with an index, and times are read without heavy text parsing. A month of data (30,000 heart-rate readings) now takes about 1.5 s instead of 60 s, with the same results.
- One import may run up to 30 s, so a very large upload fails cleanly.

## 0.47.0 (2026-12-16)
Apple Health without the Shortcut. Needs migration 0023.
- Health data can now come from the Health Auto Export app (App Store, Premium), which sends it in the background each time the phone is unlocked, at most every 15 minutes. No Shortcut to build or run.
- Settings > Apple Health: choose Health Auto Export or Shortcut. "Link Health Auto Export" makes a key and a one-tap button that fills in the app's automation (address, keys, JSON, readings not summarized, every 15 min).
- "Update now" opens Health Auto Export (which syncs when opened) instead of the Shortcut; coming back refreshes like before. Opening the app or pulling down shows the newest data.
- Migration 0023 adds health_ingest_hae: it turns Health Auto Export's JSON into the Shortcut's lines and uses the same rules (sleep nights from Watch stages, HRV while asleep, sleeping resting HR, steps per device with the larger total kept, weigh-ins, VO2max). Heart rate from 100 bpm is kept as the highest reading per minute. The Shortcut keeps working.

## 0.46.2 (2026-12-16)
More fixes from the bug review (no migration):
- Train: undoing the only set of a session and then cancelling left an empty session behind, which counted as a session (the rotation moved on, days in a row, the week). Cancelling now removes it.
- Food targets: two changes on the same day (for example a protein tip and then +150 kcal) kept showing the first one. The newer one now wins, in the app and after a reload.
- Tips: "+150 kcal" for cutting too fast now adds the calories as carbs too, so the carb target matches the calories.

## 0.46.1 (2026-12-16)
Fixes from the second bug review (no migration):
- This week: marking a new rest day no longer forgets the rest days already past, so a planned rest stops showing up as "Missed a session" on Train.
- Drinks: with a bedtime after midnight (e.g. 00:15) the caffeine cutoff was the evening before, so the whole day read "Past your cutoff" and every coffee tagged the next morning "Late caffeine". The cutoff is now 8 h before tonight's bed (16:15).
- Calorie cycling: the game (food on target XP and the weekly plan), Stats > Food, the weekly summary and the monthly report now judge each day against that day's cycled target, so a training day eaten at its higher target isn't counted as over. Food > This week counts the week at the plain target (cycling moves calories between days, it doesn't add any).
- Morning notification: a planned rest day, or a rest due after sessions in a row, reads "Rest day" instead of the next session.
- Charts > Trends: the strength index counts body weight for pull-ups and dips like every other chart.
- Ease back in: the 85% step is no longer applied to the first session after a second long break (that session is already shortened).
- Voice logging: "8 reps at 100" logs 100 kg for 8, not 8 kg for 100.
- Train: a session started with the "different gym" picks gets its own id and today's date (it reused the preview's).

## 0.46.0 (2026-12-16)
Round 5 (ideas 57-70) and charts. Needs migration 0021 for the steps nudge only; everything else works without it.
- Charts: every chart joins its points with a line and shows a dashed trend line with the trend per week ("−0.3 kg/week", "flat" or "no clear trend"). New Trends tab first: weight, waist, body fat, strength index, sets and sessions a week, calories, protein, recovery score, sleep, HRV, resting HR, steps, cardio minutes and VO2max, each with a small line, where it is now, the change in 4 weeks and its trend (green when it goes the good way). Tap one for the full chart. Recovery also gets a Bedtime chart with how regular your bedtime and wake-up are.
- Train > Short on time: 30, 45 or 60 min chips cut accessory sets first, then the last accessory; the 2 main lifts stay whole.
- Back after being ill (2+ sick mornings) or a long break: about 70% of the sets in the first session back and 85% in the second, same weights (switch).
- Missed a session: train the missed day as planned, or move on to the next one and add the missed day's 2 main lifts (2 sets each).
- Voice logging: the mic in the session bar logs the next set from "100 for 8", "8 reps", "same" or "undo".
- Strain from the Watch's heart rate per session (minutes in each zone, weighted) in Recent sessions; a hard session slows muscle recovery a little, an easy one speeds it.
- Exercise page: after 3 sessions without a new best, what was different while stuck (sleep, score, calories, protein, sets for that muscle, days between) against the sessions that went up. While a lift goes up: when you'll reach the next round numbers at your pace.
- Food: your usual meals (foods you eat together 3+ times) as one-tap chips in an empty meal; protein in 0.4 g/kg doses, meals that reached it out of 4; a shopping list for 3, 7 or 14 days from what you ate in the last 2 weeks.
- Calorie cycling (Your numbers > Food): training days get extra calories as carbs, rest days a little less, same week. Food, Today and the morning notification use it.
- Today > This week: the next 7 days with the day type, rest days, trips, party days and the next check-in. Tap a day to make it a rest day; missed sessions, cycling and the plan follow.
- Settings > Notifications > Steps behind: one nudge at your time if steps are behind the day's pace (migration 0021). Needs fresh steps, so add a second Health Shortcut automation a little before that time (docs/HEALTH_SHORTCUT.md).

## 0.45.0 (2026-12-16)
Round 4 (needs migration 0020, a redeploy of rest-push and the new coach function):
- Notifications: a morning summary at your time once last night's data is in (score, today's session, expected strength from your own model, calories and protein, "no weigh-in yet"), and a bedtime reminder 30 min before tonight's target with your sleep debt and "creatine not ticked". Settings > Notifications: each one on or off, the morning time, quiet hours, and "Send a test".
- Food > What fits: Close the gap. Combinations of 1 to 3 of your own foods, in amounts inside the range you usually eat, that fill calories, protein, net carbs and fat for this meal (your usual share of what's left) or the rest of the day meal by meal. Foods you eat at that meal and foods you eat together rank first. One tap adds a plan.
- Your best rest per exercise from your own sets: reps kept on the next set per rest band, the shortest rest that keeps almost all of them, and one tap to use it.
- Rep drop-off per session and exercise (easy, solid, hard), and hard sessions count a bit more for muscle recovery (easy ones a bit less).
- Tips: a lift with no progress in 3 sessions (and no fatigue signal) offers a swap to the same movement, one tap changes the program. The deload tip still needs a stalled lift together with a falling HRV.
- Today > Drinks: water against a target from your weight and today's training, caffeine taps with a cutoff 8 h before tonight's bedtime. Caffeine after the cutoff tags the next morning "Late caffeine", so its cost on your sleep and score shows on the card.
- Progress photos: compare side by side as well as with the slider, with weeks apart and the change in weight, waist and body fat.
- Settings > Ask a coach: a read-only connector address for Claude (docs/COACH.md).

## 0.44.0 (2026-12-16)
Monthly report (idea 54), Progress > Report:
- One page per month (arrows to go back): sessions, sets, kg lifted, new bests, strength against your usual, strength per lift (start and end estimated 1-rep max), weight and waist change, Navy body fat, average calories, protein, carbs and fat with days on target, sleep, recovery score, HRV, resting HR, cardio and steps.
- Highlights: the best week (strongest sessions against your usual) and what helped most or held you back, from your own strength model.
- Save as PDF (the phone's print sheet, printed in light colours) and Share picture (one image with the six most trained lifts).
- "Hide weight and waist" leaves body numbers out of the page, the PDF and the picture.

## 0.43.0 (2026-12-16)
Round 3: the formulas feed each other (ideas 29-42):
- Train: "Expected today: −3% (± 4%)" from your own sessions: recovery score, sleep, sleep debt, muscle recovery, alcohol and days off, each weighted by how much it moved your strength before (shrunk towards zero until the data show it). The two biggest reasons are named.
- Plan for it: a rep fewer on exercises whose main muscle is under 70% recovered, and everywhere when expected strength is 4%+ low (switch, on by default).
- Fresher day: when the next day's muscles are under 75% and another day's are 90%+, Train offers to swap.
- Muscle recovery counts hard cardio (a 4x4 loads quads, glutes and calves like a few sets).
- Sleep debt (7 nights under your goal): the Sleep card moves tonight's bedtime earlier to pay back about a quarter of it, and a tip shows at 3+ h.
- Tips: weigh the recovery score by how you lift (one tap), cutting too fast for your strength (+150 kcal in one tap), one set more or fewer per muscle from progress and recovery (one tap changes the program), training burn last week, maintenance range, kcal per kg of your change from the tape (one tap), and what yesterday's food (late meal, deficit, carbs) did to your morning score.
- Goal weight can have a date: the Weight card shows the kg a week, % of body weight and kcal a day it needs, and warns above 1% a week.
- Food: after training, the protein still to go split over the meals left today.

## 0.42.0 (2026-12-16)
More accurate muscle recovery on Train:
- Each muscle has its own time: hamstrings about 3 days, quads, glutes, adductors and lower back 2½, chest and back 2, arms and front delts about 1⅔, side and rear delts, calves, forearms and abs 1½ (after about 4 sets; +8% per extra set).
- Easier days ("2 short", reduced, deload) count 0.7 per set: sets short of failure recover sooner.
- Recovery follows a curve: fast at first, slow at the end (95% at the full time), not a straight line.
- Two recent sessions on the same muscle add up instead of only the worse one counting; the window is 5 days.
- Learns your own speed: each time an exercise comes back, the app checks if your best set held after that many hours and shortens or lengthens that muscle's time (needs 6+ comparisons, shown under the card).

## 0.41.0 (2026-12-16)
Easier to use (needs migration 0019):
- Five places: Today · Train (Weights | Cardio) · + · Food · Progress (Body | Charts | Tips). Each area has its own colour on the tab, the title and its cards.
- The + in the middle logs anything: food (opens search for the current meal), barcode, weight (keyboard ready), workout, cardio, morning check-in.
- Today is shorter: the Level card stays on top, then the recovery card with "today's load: 4 of 7" (a 0-10 target from this morning: sets and cardio minutes count), the next session, and one card with three numbers (kcal left, steps, 7-day weight) plus creatine. The morning check-in folds to one line once answered.
- Plain words everywhere: "Train normally", "won't count against your progress", "protein minimum", "stuck lifts".
- Food colours: green on target, grey otherwise; only clearly over is yellow (no red for food).
Training:
- A note per exercise (seat height, grip, pin) shown on the exercise card; add it from the ⋯ menu or the exercise form.
- How-to cues ("How" and "Watch for") for all 131 library exercises on the exercise page, in our own words.
- Deload week: "Start deload week" on the deload tip (or a date in Your numbers): 7 days of fewer sets at the same weights, not counted against progress, then back to normal on its own. "End the deload week now" on Train.
- Different gym: on a trip (or via "Training at a different gym?") pick Dumbbells and a bench or Body weight only, and each exercise is swapped for one that gym has (yours first, then the library). The program stays the same.
Food and body:
- Energy balance card (Stats › Food): 30-day average intake against your estimated maintenance, and what it means per week.
- Food: Today | This week switch: calories and protein left for the week, per remaining day.
- Goal weight (Your numbers › Body) with a goal date and range on the Weight chart.
- Target check: "Do the check now" up to 2 days early, or "Move it a day later".
- Day tags on the morning check-in (late caffeine, late meal, screens in bed, stress, sauna, stretching; edit the list in settings), and Stats › Recovery shows each tag's effect on the next morning's score and sleep.
- Every chart has a full-screen view with 7 / 30 / 90 days / All.

## 0.40.0 (2026-12-16)
- Rest-over alert on the lock screen (web push) when the rest timer ends, even with the app closed. Turn it on in Settings. Needs migration 0018 and the rest-push function (docs/REST_PUSH.md).

## 0.39.0 (2026-12-16)
Ideas from similar apps (training, food, recovery):
- Train: "Muscle recovery" card before Start: how recovered each muscle is from the last 4 days' sets (about 2 days after a few sets, longer after more), today's muscles first, with the body map on tap.
- Exercise page: tap an exercise (on Train or in the session) for best set, heaviest, most reps, sessions done, the e1RM chart and the last 10 sessions.
- Plate picture: the plates for each side are drawn to scale, coloured like gym plates, next to the "Per side" line.
- Session bar: time since the start and "done around 19:40" at your own pace.
- Session summary: "Share a picture of this session" (time, sets, kg lifted, new bests, top set per exercise, XP) to send to friends.
- Food: after adding a food you stay in search ("Added …", Done closes). Recent foods show your last amount and a + that adds it in one tap.
- Food amount: one-tap chips (Last amount, 50 to 250 g or ½ to 3 servings, ÷2, ×2).
- Food: copy a past meal to today in one tap; an entry can be copied or moved to today, or moved to yesterday.
- Sleep card: tonight's bedtime ("in bed by 23:15") from your usual wake time and sleep goal.
- Every chart has a one-line summary on top (change over about 4 weeks, or the last 7 against the 7 before).

## 0.38.2 (2026-12-16)
- Food: second try at opening the keyboard with "Add food" on iPhone (the search box now takes focus in the same moment as the tap, and the helper field has a real size).

## 0.38.1 (2026-12-16)
- Bar charts: the first and last bars no longer overlap their neighbours; every bar has its own slot.
- Recovery score chart stops at 100 instead of running to 150.

## 0.38.0 (2026-12-16)
- Food: "Add food" opens with the keyboard up and the cursor in the search, so you can type straight away.
- Exercise card: Swap, move up/down, superset and history are in a ⋯ menu, so each card is shorter. A superset shows as one blue line on the card.
- Rest button sits in the session bar at the top, next to "Saved", instead of floating over the exercise card. It hides once every set is done.
- Session summary: one card with a line per exercise (sets, XP, Up/Down, New best). Tap a line for last time and the level bar.
- Basic foods list: 434 branded products (drinks, cereals, sweets) taken out, so no brand names show. Packaged foods still come from a barcode scan.
- Tips: a card whose text only repeated its title now shows just the full sentence as the title.

## 0.37.1 (2026-12-16)
- Fix: chips on rows (weigh-ins "Counts" / "Far from week", cardio "clean" / "Same day as legs", check-in body fat) were squeezed into a 2-column grid by the Level screen's badge style, so they wrapped or ran off the card. The Level screen's badges now use their own style.
- Fix: two settings saves at the same moment (for example the game's weekly save while you edit a number) could lose one of the changes. Saves now run one after another.
- No rest timer after the last set of the session.
- Session summary reads "Stronger than your last Push session on 5 of 6 exercises."
- Cardio tip about a 4×4 next to legs reads as a sentence ("One 4×4 in the last 4 weeks was on or the day before legs").
- Program screen: removed the extra "‹ Train" link (the back arrow at the top does the same).
- Week actions: shorter placeholder so it is not cut off.

## 0.37.0 (2026-12-15)
- Machine max: set the heaviest a machine goes (exercise form). At it, the plan keeps the weight and adds reps, and the card offers "Swap to something heavier". On an assisted machine, no help left counts as the limit.
- Rest per exercise: optional rest time in the exercise form (e.g. 180 s squats, 90 s raises). The timer and the Rest button use it; otherwise the general rest time.
- Undo: after logging a set, "Undo" shows for 5 seconds and takes the set back (and anything it changed, like the readiness check).
- History: tap an exercise's name in a session to see your best set and your last 5 sessions of it.
- Reorder: ↑ ↓ on an exercise card moves it in today's session (the program stays as it is).
- Supersets: "Superset with the next exercise" on a card pairs it with the one below. You alternate sets, with no rest after the first and the rest timer after the second.
- Edit program › All: every exercise by muscle with a switch to hide the ones you never use (history kept; hidden ones stay out of swaps and search).
- Health Shortcut guide: the workout Heart Rate block keeps the 150 highest readings instead of 400, so the sync runs faster.
- Needs migration 0017_exercise_max_rest.sql (adds two columns, deletes nothing).

## 0.36.1 (2026-12-15)
- Plan: a set you dropped lighter last time is planned at that lighter weight with reps + 1 (it used to be planned at set 1's weight, which could be too heavy). The session preview shows each set's weight when they differ.

## 0.36.0 (2026-12-15)
- Game numbers in Settings › Your numbers › Game: every XP value, the daily cap, food days for a week on plan, pause days, shield weeks, quests per week, % per muscle level. Changing them works out your history again.
- Off switch (same panel): hides the level card, session XP bars, live XP, quests, "New best on plan" and muscle level chips; XP keeps counting.
- Records on Stats › Strength: best set by e1RM and heaviest set per lift, with dates.
- Year recap next to the month recap on the Level screen. Closed weeks now also keep their session and new-best counts, so recaps stay right after the data leaves the phone.
- The app saves this week's game line (level, streak, quests) for the Monday notification; the notification itself needs migration 0016 (next release).

## 0.35.0 (2026-12-15)
- Today: Sleep card. Last night's time asleep against your goal, a stage timeline (Awake, REM, Core, Deep) from the Watch's sleep stages, time and share of each stage (with the typical adult ranges: deep 13-23%, REM 20-25%), bed and wake time, how far your bedtime was from your usual one (median of the 14 nights before; shown from 20 min), and the last 7 nights against your sleep goal. Overlapping writers are counted once; the Watch's stages win over a plain "Asleep" block.
- Today: Steps card. Steps today at the last sync with a bar to your goal, yesterday, the 7-day average and the days at goal this week.

## 0.34.0 (2026-12-15)
- New Tips tab (7th tab): ranked cards in Now, This week, Watch and Your patterns. Each card names the parts it links, shows your numbers, the study behind it (Source), a button to the screen, and "Not now" (hides it for 7 days, Settings › Your numbers › Tips). The weekly scorecard's rule actions show here too. Coded rules only; nothing changes until you tap.
- Links (src/rules/links.ts, thresholds in settings `tips`): protein floor from weight, or lean mass on a deficit (Morton 2018, Helms 2014) with a one-tap "Set" that saves a new target; protein per meal (0.4 g/kg x 4, Schoenfeld & Aragon 2018); fibre 14 g/1000 kcal and fat 20%+; steps change moves maintenance (0.4 kcal/kg/1000 steps) and the 8-10k range (Paluch 2022); sleep under 7 h (Watson 2015; Nedeltcheva 2010 on a deficit); party days on or after lifting days (Parr 2014); hard sets per muscle 10-20 a week and 2+ times a week over the last 4 full weeks, trip weeks left out (Pelland 2024, Schoenfeld 2016); deload when a lift stalls and the 7-day HRV is 0.5 SD under normal (Plews 2013); WHO cardio minutes; VO2max band for age and sex (FRIEND, Kaminsky 2015; Kodama 2009); waist ÷ height (Ashwell 2012), FFMI (Kouri 1995) and recomp status; scale jumps after salty or high-carb days and the first weeks of creatine explained as water.
- Your patterns: strength on good vs low recovery mornings, and how alcohol, sleep and steps move your own morning score.
- Rules: the first session after 7+ days off has fewer sets at the same weights ("Break: reduced sets", switch on Train). Today asks "feeling ill?" when resting HR has been 5+ bpm over normal for 3 mornings with a low score. A Reduce verdict says an easy ride is fine instead of the 4x4.
- Body: Health markers card (waist ÷ height, FFMI, strength ÷ body weight for the big lifts). Settings › Your numbers: About you (birth year, norms for men/women) and Tips.

## 0.33.0 (2026-12-15)
- Rest timer: a "Rest 2:00" button sits above the tabs during a session whenever the timer isn't running, so you can start it yourself (e.g. after a warm-up). Settings › Your numbers › Training has "Start the rest timer by itself after each set": switch it off to only start it with the button.
- Session: each exercise shows what you did last time ("Last time Thu 10 Dec: 102.5×11  102.5×9").
- Session: when every exercise is done, the screen scrolls to the button, now "All done: finish session".
- Food: when looking at another day, tap the date to jump back to today.
- Body: Enter on the keyboard adds the typed weight.

## Migration 0015 (2026-12-15)
- Sleep hours: a night's sleep is now the length of the union of its asleep stages, not their sum, so two writers covering the same night (the Watch's stages plus an "Asleep" block from the phone or another app) no longer add up to more than the night. Every morning is worked out again. Run supabase/migrations/0015_sleep_overlap.sql in the SQL Editor.

## 0.32.1 (2026-12-15)
Bug fixes from a review of the whole app.
- Unsent changes no longer disappear on a reload: weigh-ins, morning check-in taps, sets, sessions, food, check-ins and cardio logged on the phone stay visible until the database has them (deleted rows stay gone, edits win over the older copy). Before, coming back online could reload the screen before the outbox was sent and show the old numbers.
- A change the database refuses (e.g. a duplicate name) no longer sits in "Sending 1 change…" forever and is retried every 30 s: after 5 refusals it is set aside and a bar says what was refused and why.
- Check-ins: a tape check-in on a date that already has one (e.g. photos taken first) fills that one in. Before, it made a second check-in the database refuses, so the tape readings were never saved. Photos on a date marked skipped un-skip it.
- New exercise: a name you already use is caught in the form (the database refuses a second one, and the session's slot then failed too).
- Session: Swap is only offered before the first set (swapping after it hid the sets already logged). A swapped exercise keeps today's "2 short" targets and set count, and doesn't take the old exercise's start weight.
- Finishing a session after the app reloaded during it no longer counts its sets twice on the phone (weekly sets, XP and the next plan).
- Recovery bar: the "your normal" tick, colours and the Stats chart line now sit at your normal score (58 since 0.26), not at 50. Yellow = under your normal, red = 15 or more under it.
- Stats › Recovery: "mornings after alcohol" now counts the morning after a party day (it counted the party day itself).

## 0.32.0 (2026-12-15)
- Food: adding or editing a food shows every macro bar (calories, protein, net carbs, fat) with what this amount adds as a lighter piece and where the day ends up against each target. Editing an entry shows the day without its old amount.
- What fits now uses all macros: ranked by the share of each food's calories that go to what is still short (protein to its target, counting double under the floor; net carbs and fat to their targets). Foods that would push fat over its ceiling are left out. Each suggestion shows its protein, carbs and fat.

## 0.31.0 (2026-12-15)
- Live XP during a session: the level bar under the session progress fills with each set.
- "New best on plan" tag on an exercise when doing today's plan as written sets a new best e1RM (never asks for more than the plan).
- Streak shield: one free pass for every 8 weeks on plan (up to 2 held); a missed week uses it instead of ending the streak.
- Level screen: XP calendar (26 weeks), titles under the level (Rookie, Regular, Committed, Disciplined, Iron, Steel, Veteran, Elite at levels 1/5/10/15/20/30/40/50), chapters (8-week blocks from the start date with XP, levels, strength, weight, waist and a first/last photo), and the last check-in reveal.
- Check-in reveal card on Today for 3 days after a check-in: photo before/after, weight, body fat and every tape site against the check-in before.
- Quests left on the app icon (home-screen app; needs notifications allowed, set on the Level screen; updates when the app opens).
- Session XP: a reduced session (recovery reduce/rest or the readiness check) needs its reduced sets; stopped for symptoms counts in full; short-sleep or cold sessions need the normal sets. Sessions now load their readiness (existing column, no migration).

## 0.30.2 (2026-12-15)
- Session summary opens at the top, and each exercise's XP bar fills (slower) only once it is on screen, so you see every bar fill as you scroll.

## 0.30.1 (2026-12-15)
- XP bars restyled to the app's own look (Andrei: keep the idea, fit the aesthetic): a level pill and a rounded accent-colour bar that fills up; on a level-up it fills, starts again and the pill pops. Quests, badges and chips use the accent colour too.

## 0.30.0 (2026-12-15)
- Game: XP and levels for following the plan, never for doing more. Session 80, rest day the app asked for 80, food on target 45, protein floor 30, sleep 7 h+ 30, weigh-in 10, creatine 5, weekly 4x4 40, sprint finisher 10, check-in 150; up to 250 a day. Extra sets, a second session in a day, training on a Rest day or past the days-in-a-row limit, eating under the calorie range, or losing weight faster than the target check allows earn 0. Worked out from everything since the start date, so you start at the level you earned.
- Weekly streak (weeks on plan: planned sessions, rest days the app asks for count, and food on target on 5 days); 3+ sick or away days pause a week.
- Weekly quests made by the rules (sessions first, then last week's weakest areas), +50 each, +100 for all.
- Badges (sessions, new bests, 100/140/180 kg, weighted bodyweight lifts, 4x4 watts, VO2 max, check-ins, streak, levels, 7 days on target).
- Exercise levels with block-game style XP bars on the session summary that fill up (and wrap round on a level-up); muscle levels (one per 5% stronger) on Stats > Strength and the Level screen; monthly recap.
- Level card at the top of Today (tap for the Level screen); level-ups and new badges shown once.
- All values in settings (game); closed weeks and badges are kept in your settings (gameBank) so XP does not shrink when old data leaves the phone. No migration.

## 0.29.1 (2026-12-15)
- Fix past sets: Train > Recent sessions > tap a session > tap a set to change its weight or reps, or delete it (the other sets renumber). Stats and the next plan use the fixed numbers. Sets of the session you just finished can be fixed straight away too. No migration.

## 0.29.0 (2026-12-15)
- Exercise library: 129 common gym exercises (machines, cables, plate-loaded, barbell, Smith, dumbbells, kettlebell, bodyweight, assisted), each with main and other muscles, equipment, rep range, weight step and movement. It shows under your own exercises in + Add exercise and in Edit program > Add exercise; tapping one opens it to check, then Save copies it into your exercises. Ones you already have (same name) are hidden.
- Movement per exercise (flat press, incline press, pulldown / pull-up, row, squat / leg press, hip hinge, and so on), set in the exercise form. Exercises from before are guessed from their name until you set it.
- Swap now lists exercises with the same movement first, yours and from the library (a library one is added to your exercises when you pick it), then yours for the same muscle with another movement.
- Needs migration 0014_exercise_movement.sql (adds one column, deletes nothing), after 0013.

## 0.28.0 (2026-12-15)
- Add exercise during a session: "+ Add exercise" under the cards. Pick an existing exercise (search by name or muscle) or create a new one; it goes right after the exercise you are on, with today's adjustments (fewer sets, 2 short) applied. Choose the number of sets, and "Keep it in the program" also adds it to that day's program from the next session.
- Exercises can work more than one muscle: a main muscle plus "Also works" muscles, which count half in weekly sets and in the muscle chart.
- More equipment types: barbell and Smith machine (logged with the bar; bar weight per exercise, plates per side shown), kettlebell, and assisted machine (log the kg of help; less help counts as stronger and progression lowers the help). Plate-loaded machines keep per side or total.
- Tap the weight or reps number in a set to type it (decimal comma works), besides the - and + buttons.
- Needs migration 0013_exercise_types.sql (adds two columns, deletes nothing). Run it before updating, or the exercise list fails to load.

## 0.27.1 (2026-12-15)
- Fix: HRV readings outside 5-250 ms are ignored. Another app writes one HRV reading per night in a different unit (5,000-32,000); it was averaged in with the Watch's readings, so "normal" HRV showed ~3,900 ms and the score fell to 0. Migration 0012_hrv_range.sql recalculates every morning (no rows deleted); the app also ignores such mornings on its own.

## 0.27.0 (2026-12-15)
- Morning resting HR now comes from last night's heart rate: the mean of the 5 lowest readings while asleep, so it is there at the 9:00 sync (the Watch writes its own Resting Heart Rate later in the day). The Watch's value is used only when a night has fewer than 5 readings. Needs migration 0011_sleep_rhr.sql and one more Heart Rate block in the Shortcut (no sort, no limit; only readings while asleep are kept) (docs/HEALTH_SHORTCUT.md, last section).

## 0.26.0 (2026-12-15)
- Recovery score is now on the same scale as a commercial recovery app's %. Fitted to 33 mornings where both were logged: centre 58, scale 29, weights HRV 0.55 and resting HR 0.45. Sleep no longer moves the score (that app's score barely uses it), but sleep keeps its own rules: under 7 h is not counted for stalls, under 5 h is a rest day. Off by about 5 points on average against that app over those mornings. Migration 0010_recovery_scale.sql gives the morning notification the same numbers.
- Stopping every set 2 reps short is now decided only by the first set (the readiness gate), not by the recovery score or a short night. When the gate says 2 short, every set still to do drops 2 reps (weights stay the same), and the session is left out of the stall rule and the reps base. Relative gates can now have a 2-short band too (allSetsTwoShort = reps short). The "Sets stop 2 short when the score is under" setting is gone.

## 0.25.0 (2026-12-14)
- Stats › Strength: the muscle figure is now Andrei's anatomy chart picture, front and back, with every muscle tappable on its own, left and right (each one has an id and data-muscle, such as biceps-brachii-left). Selected muscles are coloured by their group's strength change: green stronger, orange about the same, red weaker, deeper for a bigger change. All muscles with data start selected; tap one to clear or select it, or use All and None. The readout names the last muscle tapped. The chart sits on a white panel in dark mode too.

## 0.24.0 (2026-12-14)
Phase 4 (polish), update 4: feel and accessibility.
- While a screen loads you see grey placeholder cards instead of "Loading…".
- Pull down at the top of any screen to load it again (also sends anything waiting).
- A bar under the title when you're offline ("saved on this phone") or when changes are still waiting to be sent, with Retry now.
- Text follows the iPhone text size setting (Settings › Display › Text Size), kept between 15 and 21 px so screens still fit. At the default size nothing changes.
- The weight and reps buttons are labelled for VoiceOver ("More weight", "Less reps"); the loading placeholder is announced; animations calm down when Reduce Motion is on.

## 0.23.0 (2026-12-14)
Phase 4 (polish), updates 2 and 3: shorter screens and one Settings page.
- Settings › Your numbers: Training, Recovery, Body and check-ins, Food and lifestyle, Cardio and Weekly scorecard, each with a one-line summary. Tap one to change its numbers (rest timer, sessions in a row, sleep goal and short-night limits, HRV and resting HR limits, check-in interval and height, party days, target check, 4x4 watts and HR band, sprint finisher, steps goal, planned sessions). Saved to your settings in the database; the morning notification uses the same recovery numbers.
- Settings and Program have a back arrow.
- Body: the last 5 weigh-ins, 7 mornings and 3 trips, each with Show more.
- Stats: the six tabs sit in two rows, so Recovery is no longer cut off.
- Charts: the axis always runs from a whole step below to a whole step above your data, so there are labels at both ends (the VO2max chart had a single label in the middle).

## 0.22.0 (2026-12-14)
Phase 4 (polish), update 1: faster at the gym.
- Starting a session opens at the first exercise. When you finish an exercise, the next one scrolls into view.
- Only the current exercise shows its weight and rep controls. The ones still to come are one line ("3 × 55 kg · 9/7/7"); tap one to open it.
- The rest timer is a slim bar just above the tabs, so the session header and the current exercise stay visible.
- Today has a training card right under the recovery score: the next session with its time and a Start button, "Session in progress" with Continue, or what you did today and what's next.
- Today's cardio card now knows when you lifted today (it used an old copy of your sessions).
- PR builds on Cloudflare no longer fail: the Workers config has the `previews` block that preview builds need.
- Clearer headline: "Train, stop 2 reps short" when the plan is cut to 2 reps short (it said "Train, but it won't count"), and "Train, not counted for stalls" for a cold. Rules unchanged.

## 0.21.0 (2026-12-14)
Phase 3, step 6b: cardio from Apple Health. Needs migration 0009 and two new blocks in the Health Shortcut (docs/HEALTH_SHORTCUT.md, last section).
- The Shortcut can send heart rate (from 100 bpm up) and VO2max. VO2max readings go straight into the VO2max chart (one per day; a value you typed is never replaced).
- Cardio tab, "Found in Health": hard efforts in your heart rate over the last 3 weeks that aren't logged yet, with the peak of each interval. Log opens the 4x4 form with the date and peaks filled in; add the watts and arm help.
- Monday's sync notification ends with "Scorecard ready".
- Cardio tab, Steps: today so far, 7-day average against the week before, 4-week average (or your goal, set in Cardio settings), days at goal, and 28 days of bars. A recommendation shows when steps drop over 15% on the week before. Steps already came from the Health sync; this only shows them.

## 0.20.0 (2026-12-14)
Phase 3, step 6a: Cardio tab.
- New bottom tab Cardio, next to Train. Today card: whether today suits the 4x4 and the plan (warm-up, 4 × 4 min at the next watts, HR band, easy between, cool-down). Log 4x4 (hard and easy watts, per interval peak HR, arm help, done or not) and Log other (easy, sprints, other).
- Watts rule: +5 W after a clean 4x4 (all intervals, no arm help), otherwise the same watts.
- 4x4 advice: once a week, on a day off lifting, not when the next session is legs, never on a rest or go-lighter verdict. Today shows a 4x4 card on such days.
- Recommendations: the watts reason, peak HR above or below the band, sprint reps, VO2max change, and any 4x4 on or before legs in the last 4 weeks.
- Stats: this week's 4x4 and sprints, cardio minutes for 8 weeks (green = week with a 4x4), hard watts over time (hollow = not clean), VO2max latest, change and chart, Add reading.
- History with a clean/held badge and a clash flag (same day as legs, day before legs). Tap to edit or delete.
- Sprint finisher after push or pull (when switched on): shown on the session summary with a sprint/rest timer and beep, Done or Skip. Reps start at 4 and add 1 for each earlier week with sprints, up to 6. Hidden on rest and go-lighter days.
- Cardio settings: start watts, step, HR band, sprint finisher on/off.

## 0.19.1 (2026-12-14)
- Settings > Import also takes a photo import file (format "gym-app-photos": date, pose, note and the image). Each photo is redrawn (metadata removed), uploaded to your private bucket and linked to that day's check-in. Photos already imported for a date and pose are skipped, so running it twice adds nothing. Used once for the old dashboard's 13 photos (file kept with the personal data, not in this repo).

## 0.19.0 (2026-12-14)
Phase 3, step 4: progress photos.
- Body > Progress photos: Take photos opens one row per pose (front, side and back, relaxed and flexed, abs flexed). Each pose: Camera or Library.
- Camera: full screen, back or front camera, last time's photo of the same pose shown faintly on top so you can match position and distance, and a 10 s timer with a beep. Retake or Use photo.
- Every photo is redrawn at most 1600 px on the long side as JPEG before upload, which also removes location and all other metadata. Saved to the private bucket; the check-in of that day is marked "photos taken" (or created).
- Photos are blurred until tapped. Compare: pick a pose and two dates, drag the slider to wipe between them.
- Download all: every photo in one ZIP, saved through the share sheet (Save to Files).
- Photos need a connection to save (no offline queue for images).

## 0.18.0 (2026-12-14)
Phase 3, step 3: tape check-ins.
- Body > Check-ins: New check-in with date, height, fasted, and every tape site from settings (limbs on the left side); the waist is typed 3 times and the middle reading counts. Leave out what you didn't measure (partial check-in).
- US Navy body fat (needs neck, waist and height) and lean mass (7-day average weight × (1 − body fat)), shown live while typing and stored with the check-in.
- Each check-in: change per site vs the previous one and vs day 1, body fat and lean mass. A late check-in can be marked skipped.
- Today reminds you from 2 days before the due date, on the day and while late; after 3 days late it counts as skipped.
- Target check: the waist rule is on (−150 kcal when the last tape's waist is 0.5 cm or more above the one before; your setting).

## 0.17.0 (2026-12-14)
Phase 3, step 2: the weekly scorecard.
- Stats > Week (first tab): the last full Monday-Sunday week. Sessions done vs planned (planned = your average of the 4 weeks before, rounded, unless a number is set), stalled and deload-watch lifts, 7-day weight average with the change and trend, food days on target with protein misses, party days (week and month vs allowance), nights under 7 h, the check-in due that week, 4x4 done, and the target check date. Each line is coloured green, yellow or red.
- Actions: the rules add their own for the new week (stall and deload fixes, protein, the 4x4, check-in and target check dates); you can add up to 3 of your own. Next week's scorecard asks Done or Not done for each.
- Copy my week now includes cardio, any check-in (waist, Navy body fat, tape) and this week's actions.
- Works before migration 0008 is run (check-in, cardio and actions stay empty until then).

## 0.16.0 (2026-12-14)
Phase 3 (body), step 1: database only, nothing new on screen yet.
- Migration 0008: tables checkins (tape and photo mornings, Navy body fat with the height used, skipped check-ins), measurements (one row per tape reading; the waist is read 3 times and the median used), photos (rows pointing at files in storage), cardio_sessions (4x4 intervals with watts, peak heart rate and arm help; sprint finishers; Apple Health workouts never added twice), vo2max and week_actions (scorecard actions per Monday week, typed or from the rules). Same RLS, soft delete and edit history as every table. The weekly backup and the app's export include them.
- Private storage bucket "photos": you can only add and read files in your own folder; no file can be overwritten or deleted, and nothing is public. JPEG or WebP, 3 MB at most.
- Settings: check-in sites and poses, height, reminder 2 days before, skipped after 3 days late; 4x4 (warm-up, intervals, +5 W step, heart-rate band, not on or before legs day); sprint finisher (off by default); scorecard planned sessions per week.
- Adds tables, a bucket, two storage policies and replaces one function; deletes nothing. Personal history (4 tape check-ins, 2 cardio sessions, VO2max) is imported by a one-off SQL file kept outside this repo.

## 0.15.0 (2026-12-14)
Phase 2 (food), step 7: nutrition stats and the target check.
- Stats > Food: adherence % (days inside the calorie band and over the protein floor; estimated days count as off target), calories and protein per day for 14, 28 or 56 days, the current target, estimated maintenance and the target history with reasons.
- Target check every 14 days (first one on the next 14-day date from the current target's start, saved once to your settings). It uses only clean weigh-ins (at least 4 in each of the two weeks, else skipped), their trend with a 95% interval, and fully logged days for intake. Maintenance = intake − trend × 7,700 ÷ 7. Proposes +150 kcal if losing faster than 0.4 kg a week or a lift has been stalled for 2 weeks, −150 kcal only if gaining with the interval above 0; the change goes into carbs. Accept or keep with one tap; either way a target row with the reason is stored. Today shows when a check is waiting.
- Party days: calories and alcohol, then weight on the next 3 mornings vs the week before and sleep vs your normal.
- Copy my week now includes each day's food (kcal, protein, carbs, fat, status), the target and adherence, and flags protein misses.
- Charts with large numbers (calories) get readable axis steps.

## 0.14.2 (2026-12-14)
- Typing in a panel: the area behind the see-through iPhone keyboard and its bar is now filled with the panel's colour, so the page behind no longer shows through in a gap under the panel.

## 0.14.1 (2026-12-14)
- Food summary: next to each day bar (calories, protein, carbs, fat) a small upright bar fills to your 7-day average on the same scale, with the same target line and colours. Carbs and fat average only fully logged days (an estimated day has calories and protein only).

## 0.14.0 (2026-12-14)
Phase 2 (food), step 6 (part 1): faster logging.
- Fix: full-screen panels start below the phone's status bar, so text no longer scrolls under the blurred strip at the top.
- Copy from another day: each meal can copy that meal from any of the last 14 logged days; an empty day can copy a whole day. Copies are new entries you can change.
- What fits?: today, with calories left, lists your recent foods at the amount you last had that still fit; while protein is short, the most protein per calorie comes first. Tapping one opens it with that amount filled in.
- Edit food: from a logged entry, fix a food's numbers (e.g. wrong scanned data) or make it a favourite. Food already logged keeps its numbers.
- Alcohol logged as food (or in quick add) makes the day a party day with the alcohol grams and the day's calories; a party day you marked yourself gets its calories once you log food that day.

## 0.13.1 (2026-12-14)
- Search panels (Add food, New food, Recipes, recipe editor) now always fill the screen from the top, so the search box stays put when results appear, grow or disappear. Any panel also counts the keyboard as open as soon as you tap a text box, since iPhone home-screen apps don't always report it. The page behind a panel no longer scrolls.

## 0.13.0 (2026-12-14)
Phase 2 (food), step 5: recipes and leftovers.
- Add food > Recipes: make a recipe from your foods or basic foods, with raw grams as you weigh them.
- Cook: enter the cooked weight of the pot (food only, no pot) and the date. Values per 100 g come from the raw ingredients and the cooked weight, so water lost while cooking is counted.
- "In the fridge" lists pots you cooked in the last 60 days with grams left. Eating from a pot shows what is left before and after; Empty closes a pot.
- Each cook keeps its own values, so changing a recipe later doesn't change what you already ate.

## 0.12.2 (2026-12-14)
- Typing in a panel (search, new food, amounts) on iPhone: while the keyboard is open, the panel fills exactly the space above it, so it no longer jumps as results change or hides what you type.

## 0.12.1 (2026-12-14)
- Safety net instead of a blank screen: if the app can't start (a script error, or stuck between an old and a new offline copy after an update), it shows the error with Reload and "Reset and reload" (clears this phone's offline copy of the app, not your data).
- A phone copy of food data in an unexpected shape is ignored and reloaded instead of breaking Today.

## 0.12.0 (2026-12-14)
Phase 2 (food), step 4: barcode scanning.
- Add food > Scan: the back camera reads EAN/UPC barcodes (or type the number). Your own foods are checked first (works offline), then Open Food Facts. A product that isn't found opens "New food" with the barcode filled in, so the next scan finds it.
- Scanned products show "Data from Open Food Facts (ODbL)" and are copied into your foods (marked Open Food Facts) when you log them. Product photos are never used.
- Open Food Facts carbs are taken as net (EU labels); alcohol % vol is converted to grams; a "15 g" serving becomes "1 serving (15 g)".
- New dependency: `barcode-detector` (MIT; ZXing as WebAssembly), because Safari on iPhone has no built-in barcode reader. The .wasm file is served by the app and cached for offline use, never fetched from a CDN.
- Licence note: Open Food Facts data is ODbL. Free for personal use; if the app goes public it must credit Open Food Facts, and stored product data stays under the ODbL.

## 0.11.0 (2026-12-14)
Phase 2 (food), step 3: basic foods from USDA.
- Search now also finds about 7,300 basic foods (meat, fish, eggs, dairy, grains, fruit, vegetables, oils) from USDA FoodData Central, shipped inside the app (`public/usda-foods.json`), so it works offline and needs no key. Public domain; credited in the search list.
- Net carbs for USDA foods = carbohydrate minus fibre; salt = sodium x 2.5. Household servings ("1 large", "1 cup") come with them.
- A USDA food you log is copied into your foods (marked USDA), so it shows in recents next time.
- Search ranks plain foods first ("Bananas, raw" before banana powder) and matches plurals.
- `scripts/build_usda.py` rebuilds the list from the USDA downloads (fast-food, restaurant and baby foods left out).
- The app's offline cache now includes the food list (about 260 KB compressed, downloaded once per update).

## 0.10.0 (2026-12-14)
Phase 2 (food), step 2: the Food tab.
- Food tab (between Train and Body): one day at a time with arrows; calories, protein, net carbs and fat as bars against the target (shaded = allowed band, line = target), what is left, and the last 7 days' average.
- Meals breakfast, lunch, dinner, snacks (setting `nutrition.meals`); "Add food" picks the meal from the time of day.
- Add: your foods, recent ones for that meal first, search by name; amount in grams or a saved serving ("1 scoop"); change amount, move to another meal, remove (soft delete).
- New food typed from the label (per 100 g, with fibre, sugars, saturates, salt, alcohol and one serving); warns when the macros don't add up to the calories. Marked as your own food.
- Quick add (calories and macros without a food), and "Estimate day" (calories + protein, "vague guess" adds 15%) that replaces the logged entries for that day.
- Day status: a past day with entries counts as logged unless you tap "Meals missing"; estimated days count as off target.
- Today: calories and protein left, and a Creatine tick with its streak.
- Works offline: entries are saved on the phone first, like sets.
- Rules in `src/rules/nutrition.ts`, with tests.

## 0.9.0 (2026-12-14)
Phase 2 (food), step 1: database only, nothing new on screen yet.
- Migration 0007: tables foods (own, Open Food Facts and USDA copies, recipes; nutrients per 100 g, room for micronutrients in `extra`), recipe_items, recipe_batches (a cooked pot: cooked weight, per-100 g values, what is left), food_entries (totals copied onto each entry, so editing a food never changes history), nutrition_days (logged / estimated / partly, estimated totals, creatine tick) and nutrition_targets (versions with reason). Same RLS, soft delete and edit history as every table. The weekly backup and the app's export include them. Adds tables and replaces one function; deletes nothing.
- Settings `nutrition`: meals and their start hours, 7 kcal per g alcohol, +15% for a vague estimate, target check every 14 days (step 150 kcal into carbs; waist rule off until phase 3).
- Food history (28 Oct - 11 Dec daily totals, the start target, party-day kcal) is imported by a one-off SQL file kept with the personal data, not in this repo.

## 0.8.4 (2026-12-14)
- Weekly backup to iCloud Drive: Settings > Backup > "Set up weekly backup" creates a read-only backup key (shown once, revocable). An iPhone Shortcut calls `backup_export` every Sunday and saves the full export as `gym-backup-<date>.json`; guide in `docs/BACKUP_SHORTCUT.md`.
- Migration 0006: adds `scope` ('health' or 'backup') to Shortcut keys and the `backup_export` function. Adds a column and a function only; nothing is deleted.
- Exports (app and Shortcut) never include key hashes, also not inside edit history.
## 0.8.3 (2026-12-14)
- Today: "Update now" is always on the recovery card, with the time of the last update. It runs the Health sync Shortcut; when you come back to the app it refreshes (again after 4 s and 12 s while the sync finishes). Coming back to the app always refreshes Today and Body.

## 0.8.2 (2026-12-14)
- Migration 0005: the morning verdict and score computed in the database (a port of `src/rules/recovery.ts`, defaults mirrored), so the 9:00 Health sync notification starts with it, e.g. "Good to train (62) · Sleep 7h05 · ...". Tested against the app's rules on 47 mornings: identical. Adds functions only.

## 0.8.1 (2026-12-14)
- A night under 5 h of sleep makes the verdict Rest (decided 14 Dec; setting `recovery.restSleepBelowH`, null turns it off). 5 to 7 h stays train, 2 reps short, not counted.
- Rule replay against the past 7 weeks done (report kept with the personal data, not in the repo): score tracks the old recovery % (r = 0.92), no stalls, weight averages match.

## 0.8.0 (2026-12-14)
Stats screen (step 7).
- Copy my week: the last 7 days as plain text (sessions with every set, weight, each morning's recovery, flags) for a chat.
- Strength: muscle figure, front and back (1% stronger = 2% bigger, capped at 25%), with a week slider and Play; change per muscle as a list; every lift's estimated 1-rep max with its change and a chart; stall table with the fix to try. Since the start date or long-term.
- Stall rule: "best" means the best of the last 90 days and never before the program start date, so an old peak from before the recomp does not trigger a stall or deload watch. Weighted pull-ups use bodyweight.
- Sets: working sets per muscle per week against the plan for the sessions done.
- Weight: weigh-ins (noise hollow) with the 7-day average line, 30 days, 90 days or a year; trend and trips.
- Recovery: 30 days of scores, sleep, HRV and resting heart rate.
- Charts: tap or drag to read a day.

## 0.7.4 (2026-12-14)
- Recent sessions: tap one to see every set, grouped by exercise, with duration and whether it counts for stalls. "Show older sessions" lists up to 30.

## 0.7.3 (2026-12-14)
- The session plan now follows the morning (decided 14 Dec: fewer sets or stop short, weights unchanged):
  - Reduce or rest morning: 2 sets per exercise (setting `training.reducedSessionSets`); a rest morning also warns.
  - Sleep under 7 h or score under 40 (setting `recovery.stopShortBelowScore`): every rep target is 2 lower.
  - A switch on the Train screen turns the adjustment off; the time estimate follows the plan.
  - Adjusted sessions are left out of the stall rule, and a stop-short session is never the base for next time's reps.

## 0.7.2 (2026-12-14)
- Friendlier look on every screen: one set of colours, sizes and controls in light and dark.
- Today: recovery score on a red to yellow to green bar, with your normal marked; sleep, HRV and resting HR tiles against your normal; one-tap morning check-in that saves straight away.
- Train: segmented day picker, cleaner plan list, Abs switch, big Start button; recent sessions open a sheet to delete.
- Session: progress and sync status at the top, current exercise highlighted, finished exercises fold into one line, bigger rest timer with a draining bar, warm-ups in their own box.
- Body: weight facts in tiles, weigh-ins with plain-language badges, recovery log with mini score bars.
- Program, Settings and Login tidied; gear icon for Settings.

## 0.7.1 - 2026-12-14
- Off-median weigh-in flag uses the calendar week (Monday-Sunday) median (setting body.noiseMedianMode; "trailing" keeps the old way).

## 0.7.0 - 2026-12-14
- Today: recovery verdict (train / train not counted / reduce / rest) with score 0-100 and reasons, morning check-in (alcohol, away, sick, soreness), next session with time estimate, weight and party-day status.
- Body: 7-day clean average, week-on-week change, 14-day trend with interval, change since start, weigh-in list with noise flags (after trip, not fasted, off median, before start), manual weigh-in, recovery log, trips and party days.
- Rules in src/rules/weight.ts and src/rules/recovery.ts, with tests.
- Migration 0004: recovery_days get one id per user and morning, so the check-in and the Health sync merge.

## 0.6.0 - 2026-12-14
- Apple Health sync: migration 0003 (health_samples, health_ingest RPC called by an iPhone Shortcut with a hashed, revocable key; daily rollup into recovery_days, steps, weigh_ins).
- Settings > Apple Health: link/revoke iPhone, Sync Health now button.
- docs/HEALTH_SHORTCUT.md: how to build the Shortcut.

## 0.5.2 - 2026-12-14
- Workout time estimate uses your own pace: median minutes per working set over your last 10 timed sessions (falls back to the rest-based formula with fewer than 3).

## 0.5.1 - 2026-12-14
- Estimated workout time on the start screen (warm-ups, 1 min between warm-ups, 2 min before working sets and between sets/exercises, 40 s per set; in settings).

## 0.5.0 - 2026-12-14
- Program editor (Train > Edit program and exercises): per day add, remove, reorder, sets; edit or create exercises (name, muscle, loading, rep range, step, active).
- Abs: shown on the start screen as due / not due (every other push or pull session, alternating), with a toggle to override.
- Muscle groups moved into settings.

## 0.4.1 - 2026-12-14
- Delete a session: "Recent sessions" on the Train screen, and "Discard this session" during one. Soft delete (rows hidden, kept with history).

## 0.4.0 - 2026-12-14
- Step 4: Train screen. Next day from the rotation (with a rest warning after 3 days in a row), plan preview,
  recommended weight and reps per set (Brzycki, base e1RM from the last 90 days, double progression from
  achieved reps), warm-ups, readiness gate and go-home check, set under 5 reps -> next set one step lighter,
  2 min rest timer (auto start, +30 s, beep in foreground), screen kept on, swap exercise (same muscle),
  pain stop per exercise, stop-rule button, plate calculator, new-best marker, session summary.
- Offline-first: every write goes through a queue on the phone and syncs when online; the training data is
  cached on the phone so a session can start without signal.
- Rules live in `src/rules/` with unit tests (`npm test`).

## 0.3.0 - 2026-12-14
- Step 3: Import in Settings. Loads a file in the export format; existing rows are skipped (re-runnable, never overwrites).

## 0.2.0 - 2026-12-14
- Step 2: rule defaults in `src/config/defaults.ts`, merged with per-user settings from the database.
- Settings: Export JSON (complete) and Export CSV (one file per table), shared via the iOS share sheet.

## 0.1.0 - 2026-12-14
- Step 1: app skeleton. Installable PWA, email + password login that stays signed in, tabs
  (Today, Train, Body, Stats) and Settings behind the profile icon, light/dark following the phone.
- Hosting on Cloudflare Workers static assets (`wrangler.jsonc`), build-time Supabase variables.
- Database migration 0001 (all phase 1 tables, row-level security, soft delete, edit history).
