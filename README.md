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

The application uses client-side routes such as `/dashboard`, `/monitoring`, `/history`, `/analytics`, `/devices`, `/batches`, `/notifications`, and `/settings`. Configure your production web server to serve `index.html` for SPA routes.

## Authentication setup

The app uses the existing Supabase browser client and the public anon key. Configure Supabase Auth before enabling these flows in a deployed environment:

1. In Supabase **Authentication → Providers**, enable Email (password) and Google.
2. In **Authentication → URL Configuration**, set the production site URL and allow the app callback/reset URLs, for example `http://localhost:5173/auth/callback`, `http://localhost:5173/reset-password`, and their production-origin equivalents.
3. In Google Cloud, configure an OAuth client and add the Supabase project's callback URL (`https://<project-ref>.supabase.co/auth/v1/callback`) as an authorized redirect URI. Add the client ID and client secret to the Google provider settings in Supabase; never put the client secret in frontend environment variables.
4. Configure Supabase email delivery and confirmation settings for sign-up and password recovery. Confirmation links return to `/auth/callback`; recovery links return to `/reset-password`.

The Google sign-in button calls Supabase OAuth but will only work after the Supabase and Google provider configuration above is complete. Frontend environment variables must contain only `VITE_SUPABASE_URL` and the public `VITE_SUPABASE_ANON_KEY`.
