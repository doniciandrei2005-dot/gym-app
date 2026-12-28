# Gym app

Personal training, body and recovery tracker. A static web app (PWA) installed to the iPhone home screen.
No AI inside: every rule is deterministic code. Daily use costs nothing.

## Stack
- Preact + TypeScript + Vite, installable PWA (`vite-plugin-pwa`)
- Supabase (free tier): Postgres with row-level security, email + password login
- Cloudflare Pages: builds and deploys every push to `main`
- Apple Health: an iOS Shortcut posts daily data to a Supabase function (step 5)

## Where things live
| Path | What |
| --- | --- |
| `src/app.tsx` | App shell, tabs, login gate |
| `src/screens/` | One file per screen |
| `src/rules/` | Pure, tested rules: training (recommendation, gate, rotation, warm-ups, plates), weight, recovery, nutrition. `links.ts` = science-based links between parts (each with its source), `tips.ts` = the Tips tab, `trials.ts` = "Did it help?", `experiments.ts` = randomised tests on yourself, `metrics.ts` = Progress numbers, `lab.ts` = the stats lab (comparing with a delay, the search for links and its check on weeks it did not search), `sore.ts` = working around a sore lift |
| `src/data/` | Loading, phone cache, offline write queue, active session |
| `src/lib/` | Supabase client, auth, router, export/import |
| `src/config/` | App constants and rule defaults (one place for rules) |
| `supabase/migrations/` | Database changes, numbered, additive only (step 2) |
| `docs/SETUP.md` | One-time account and hosting setup |
| `docs/HEALTH_SHORTCUT.md` | Apple Health sync: database step and iPhone Shortcut |

## Food data
- Basic foods: USDA FoodData Central (public domain), built by `scripts/build_usda.py` into `public/usda-foods.json`.
- Vitamins, minerals, fatty acids: USDA FoodData Central and its survey foods (FNDDS), built by `scripts/build_micros.py` into `public/micros.json`. Reference values are in `src/rules/micros.ts`; which generic food stands in for a packaged one is in `src/data/likefoods.ts`.
- Barcodes: Open Food Facts, looked up from the phone. Data is ODbL: credit it and keep its data under the ODbL if the app goes public.
- Recipes: raw ingredients plus the cooked pot weight; each cook keeps its own per-100 g values.
- Week kitchen: `src/rules/weekplan.ts` plans a week around one big cook (fridge 3 days, then freezer; cooked rice 1 day), fills breakfasts and snacks from your log, and works around meals out. Numbers in `nutrition.week` in the defaults. One row per week in `week_plans`. Starter dishes: `src/data/starters.ts`.
- Recipe library: `src/data/recipes.ts`, one line per recipe (raw grams, USDA ids). `recipes.test.ts` holds each to the healthy limits; add a line, run the tests. `prep.batch: false` keeps a recipe out of the big cook.

## Progress photos
- Stored in the private Supabase Storage bucket `photos` (made by migration 0008), one folder per user.
  Shown only through short-lived signed links. Files are never overwritten or deleted by the app.
- The JSON backup holds the photo rows, not the image files.

## Rules for changes
- Personal numbers and rules are per-user settings in the database; `src/config/` holds only defaults.
- No personal data in this repo. Imports and backups stay outside it (`data/` is git-ignored).
- No secrets in this repo. Only the Supabase URL and publishable key are used by the app, set as
  Cloudflare environment variables. RLS is what protects data.
- Migrations never drop tables, columns or rows. Corrections are soft deletes with edit history.
- Dependencies: MIT, Apache-2.0 or BSD only.

## Develop
```
npm install
cp .env.example .env.local   # fill in URL + publishable key
npm run dev
npm test
```
