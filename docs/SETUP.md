# One-time setup

## Cloudflare (Workers static assets; Pages also works)
1. dash.cloudflare.com, sign up (free).
2. Workers & Pages, Create, Pages tab, Connect to Git, choose GitHub, authorize, pick `gym-app`.
3. Build settings: Framework preset `None`; Build command `npm run build`; Output directory `dist`.
4. Environment variables (Production):
   - `VITE_SUPABASE_URL` = Supabase Project URL
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = Supabase publishable key
   - `NODE_VERSION` = `22`
5. Save and Deploy. The app is at `https://<project>.pages.dev`.

## Supabase auth URL
Authentication, URL Configuration: set Site URL to the `pages.dev` address.

## iPhone
Open the `pages.dev` address in Safari, Share, Add to Home Screen, then open it from the home screen and sign in.

### If the project was created as a Worker (current Cloudflare default)
- `wrangler.jsonc` in the repo tells Cloudflare to serve `dist/`.
- Settings > Builds: Build command `npm run build`, Deploy command `npx wrangler deploy`.
- Settings > Builds > Variables and secrets (build-time, NOT the runtime "Variables and secrets" section):
  `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `NODE_VERSION=22`.
- Address: `https://gym-app.<your-subdomain>.workers.dev`.
