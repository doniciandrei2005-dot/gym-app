# Changelog

## 0.1.0 - 2026-12-14
- Step 1: app skeleton. Installable PWA, email + password login that stays signed in, tabs
  (Today, Train, Body, Stats) and Settings behind the profile icon, light/dark following the phone.
- Hosting on Cloudflare Workers static assets (`wrangler.jsonc`), build-time Supabase variables.
- Database migration 0001 (all phase 1 tables, row-level security, soft delete, edit history).
