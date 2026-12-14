# Changelog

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
