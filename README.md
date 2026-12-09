# SmartHarvest 360

SmartHarvest 360 is a client-side React SPA built with JavaScript, JSX, Vite, Tailwind CSS, React Router, Supabase, and Lucide.

## Development

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to your Supabase project URL and publishable anon key.
3. Start the development server with `npm run dev`.

The dev and preview servers bind to `0.0.0.0` for LAN access. Only the Supabase anon key belongs in frontend environment variables; never expose a service-role key.

## Build and preview

- `npm run build` creates the production app in `dist`.
- `npm run preview` serves that build locally.

The application uses client-side routes such as `/dashboard`, `/assistant`, `/monitoring`, `/history`, `/analytics`, `/devices`, `/batches`, `/notifications`, and `/settings`. Configure your production web server to serve `index.html` for SPA routes.

## SmartHarvest AI — Agricultural Intelligence Assistant

SmartHarvest AI is powered by a secure server-side Supabase Edge Function ([`supabase/functions/smartharvest-ai/index.ts`](supabase/functions/smartharvest-ai/index.ts)) that calls Google's Gemini API (`generativelanguage.googleapis.com/v1beta`).

### Security boundaries
- **Frontend variables** (`.env.local`): Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` belong in the browser.
- **Server-side secrets** (`supabase/functions/.env.example`): Store `GEMINI_API_KEY` (and optional `GEMINI_MODEL`, `GEMINI_MAX_OUTPUT_TOKENS`, `AI_RATE_LIMIT_*`, `ALLOWED_ORIGINS`) exclusively in Supabase Edge Function secrets. Never expose `GEMINI_API_KEY` or `SUPABASE_SERVICE_ROLE_KEY` in `VITE_*` variables, frontend JS, or GitHub.
- Every AI request validates the user's Supabase JWT and executes all facility, device, batch, reading, aggregate, inspection, conversation, and recommendation queries through the user-scoped RLS client.

### Database migration
Apply the migrations in order in Supabase SQL Editor or via Supabase CLI (`supabase db push`):
1. `supabase/migrations/20261206115251_storage_aggregates.sql`
2. `supabase/migrations/20261206121500_fix_facility_membership_rls.sql`
3. `supabase/migrations/20261207115507_fix_facility_membership_select_policy.sql`
4. `supabase/migrations/newest_base44.sql`
5. `supabase/migrations/20261207180000_ai_assistant.sql`

### Deploying the Gemini Edge Function
1. Link your Supabase project:
   ```bash
   supabase login
   supabase link --project-ref <your-project-ref>
   ```
2. Set required server secrets (never commit `.env` files):
   ```bash
   supabase secrets set GEMINI_API_KEY="<your-gemini-api-key>" GEMINI_MODEL="gemini-4-hydrogen"
   ```
   (See `supabase/functions/.env.example` for optional rate-limit, token-limit, and CORS allowlist variables.)
3. Deploy the Edge Function (keep JWT verification enabled):
   ```bash
   supabase functions deploy smartharvest-ai
   ```
4. Verify in the app by signing in and navigating to `/dashboard` or `/assistant`.

### Running automated tests
```bash
node --test tests/*.test.js
```

## Authentication setup

The app uses the existing Supabase browser client and the public anon key. Configure Supabase Auth before enabling these flows in a deployed environment:

1. In Supabase **Authentication → Providers**, enable Email (password) and Google.
2. In **Authentication → URL Configuration**, set the production site URL and allow the app callback/reset URLs, for example `http://localhost:5173/auth/callback`, `http://localhost:5173/reset-password`, and their production-origin equivalents.
3. In Google Cloud, configure an OAuth client and add the Supabase project's callback URL (`https://<project-ref>.supabase.co/auth/v1/callback`) as an authorized redirect URI. Add the client ID and client secret to the Google provider settings in Supabase; never put the client secret in frontend environment variables.
4. Configure Supabase email delivery and confirmation settings for sign-up and password recovery. Confirmation links return to `/auth/callback`; recovery links return to `/reset-password`.

The Google sign-in button calls Supabase OAuth but will only work after the Supabase and Google provider configuration above is complete. Frontend environment variables must contain only `VITE_SUPABASE_URL` and the public `VITE_SUPABASE_ANON_KEY`.
