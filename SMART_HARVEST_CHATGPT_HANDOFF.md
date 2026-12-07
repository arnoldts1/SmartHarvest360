# SmartHarvest 360: ChatGPT Project Handoff

Use this document as the project context for all future ChatGPT conversations about this repository. Read the project files named below before proposing, designing, reviewing, or changing code.

## 1. Project purpose

SmartHarvest 360 is a monitoring system for stored crops. It combines:

- An ESP32-S3 + DHT22 sensor node that measures air temperature and relative humidity.
- Supabase authentication, database tables, storage of sensor readings, row-level security, Realtime subscriptions, and server-side ingestion.
- A React/Vite dashboard for live monitoring, historical hourly/daily averages, device and batch management, alerts, and settings.
- Rwanda/Kigali calendar logic (`Africa/Kigali`) across raw readings and aggregate periods.

The two primary goals are:

1. Continue improving and maintaining the monitoring application.
2. Generate accurate prompts, implementation plans, SQL changes, firmware changes, tests, and troubleshooting steps while preserving existing behavior.

## 2. Repository layout

```text
SmartHarvest/
  README.md
  index.html
  package.json
  postcss.config.js
  tailwind.config.js
  vite.config.js
  SmartHarvest360_ESP32S3_AllInOne/
    SmartHarvest360_ESP32S3_AllInOne.ino
  src/
    App.jsx
    main.jsx
    styles.css
    services/
      monitoringService.js
      supabase.js
  supabase/
    migrations/
      20261206115251_storage_aggregates.sql
      20261206121500_fix_facility_membership_rls.sql
```

## 3. File-by-file responsibilities

### Root: `README.md`

- Describes the React/Supabase/Vite setup.
- Gives installation, environment, build, preview, route, and security instructions.
- Use it as the baseline setup document.
- Read it before changing dependencies, environment variables, build behavior, or routes.

### Root: `index.html`

- Base HTML document loaded by Vite.
- Provides the `#root` React mount element.
- Loads `src/main.jsx` as the JavaScript entry point.
- Defines basic metadata and the page title.
- Change it for global document metadata or scripts that must be outside React.

### Root: `package.json`

- Defines npm scripts:
  - `npm run dev` for LAN-accessible development.
  - `npm run build` for production output.
  - `npm run preview` for previewing the build.
- Defines React, React Router, Supabase, Lucide, Vite, Tailwind, and PostCSS dependencies.
- Read it before changing package versions or run commands.
- The project is an ES module package.

### Root: `vite.config.js`

- Configures the React Vite plugin.
- Loads environment variables and maps supported Supabase variables into `import.meta.env`.
- Accepts `VITE_SUPABASE_URL` or `SUPABASE_URL`.
- Accepts `VITE_SUPABASE_ANON_KEY` or `SUPABASE_ANON_KEY`.
- Never change this to expose a Supabase service-role key or any secret.

### Root: `tailwind.config.js`

- Configures Tailwind content scanning for `index.html` and JSX/JS files in `src`.
- Defines the SmartHarvest harvest/forest/mint color theme.
- Update it when introducing reusable design-system colors or new Tailwind source paths.

### Root: `postcss.config.js`

- Enables Tailwind CSS and Autoprefixer during CSS processing.
- Change it only for build pipeline or CSS processor requirements.

### `src/main.jsx`

- Application bootstrap file.
- Imports `App.jsx`.
- Finds `#root` and creates the React root.
- Runs the app in React `StrictMode`.
- Keep this file small; do not place application data or monitoring logic here unless explicitly refactoring.

### `src/App.jsx`

The main application and UI orchestration file. It contains:

- Supabase login and session restoration.
- Login, route protection, sidebar navigation, facility selection, and sign-out.
- Live and historical monitoring pages.
- Facility, device, storage-batch, notification, and settings views.
- Raw sensor-reading queries and aggregate queries.
- Device and batch filters.
- Date-from/date-to filters.
- 15-minute, 1-hour, 6-hour, and 24-hour live chart ranges.
- Daily calendar and hourly breakdown views.
- Supabase Realtime subscriptions to `storage_readings` and `storage_averages`.
- Stale-reading detection and configurable stale thresholds.
- Africa/Kigali date and hourly calculations.
- Gauges, status cards, metrics, charts, tables, responsive navigation, and loading/error states.

Important application routes:

- `/login`
- `/dashboard`
- `/monitoring`
- `/history`
- `/analytics`
- `/devices`
- `/batches`
- `/notifications`
- `/settings`
- `/profile` redirects to settings behavior

Treat `App.jsx` as the central integration point when changing UI behavior. Before editing, identify whether the work belongs in `App.jsx`, a service, or a new reusable component.

### `src/styles.css`

- Global CSS and Tailwind directives.
- Defines the visual identity, responsive layout, login page, sidebar, top bar, gauges, cards, charts, tables, calendar, hourly view, notifications, filters, and mobile breakpoints.
- Uses a forest green brand palette and DM Sans/Manrope typography.
- Review it alongside `App.jsx` for UI changes because class names and layout are coupled.

### `src/services/supabase.js`

- Creates the browser Supabase client.
- Reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
- Exports `supabase`, or `null` when configuration is missing.
- Only public/anon/publishable credentials belong here.
- Never add or expose a Supabase `service_role` key.

### `src/services/monitoringService.js`

The shared monitoring and aggregation utility module. It provides:

- Africa/Kigali timezone constants and formatting helpers.
- Date-key, month-key, hour, date-range, and Kigali calendar conversion helpers.
- Monthly calendar-grid generation.
- Summaries for average, minimum, maximum, and reading counts.
- Paginated queries against `storage_averages`.
- Filtering by facility, device, batch, period type, and time range.
- Numeric normalization of database values.

Use this module for timezone and aggregate calculations rather than duplicating logic in components.

### `SmartHarvest360_ESP32S3_AllInOne/SmartHarvest360_ESP32S3_AllInOne.ino`

The ESP32-S3 firmware, version `1.1.0`. It:

- Reads a DHT22 air temperature/humidity sensor.
- Uses ESP32-S3 Wi-Fi, SNTP, HTTPS/TLS, and Supabase.
- Defines Wi-Fi, Supabase, device identity, batch identity, GPIO, CA certificate, and API-key placeholders.
- Samples sensors every 2.5 seconds.
- Maintains a 256-record offline queue.
- Queues readings and uploads them to `/functions/v1/ingest-storage-reading`.
- Sends `x-device-token` for device authentication.
- Sends temperature, humidity, Wi-Fi RSSI, sensor/device status, batch ID, ingestion ID, and timestamp.
- Synchronizes UTC time through SNTP.
- Displays status over serial JSON.
- Uses status LEDs and piezo tones.
- Supports `net-off` and `net-on` serial commands.
- Protects configuration through validations and rejects non-HTTPS projects or invalid tokens.

Firmware configuration requirements:

- `SUPABASE_URL` must be an HTTPS Supabase origin.
- `SUPABASE_ANON_KEY` must be a publishable or anon key.
- `DEVICE_ID` must exactly match `public.devices.device_id`.
- `DEVICE_TOKEN` must be 64 lowercase hexadecimal characters.
- The stored device token hash must correspond to the configured token.
- `BATCH_ID` must be empty or a valid UUID.
- `SUPABASE_CA_CERT` must contain the real complete CA bundle.
- No service-role key or secret belongs in firmware.

### `supabase/migrations/20261206115251_storage_aggregates.sql`

Database migration that adds persistent sensor aggregation.

It:

- Creates `public.storage_averages`.
- Stores hourly and daily buckets in Africa/Kigali local time converted to `TIMESTAMPTZ`.
- Keeps average, minimum, maximum, sum, count, and reading count fields.
- Builds hourly and daily averages for existing `storage_readings`.
- Creates indexes for facility, device, and batch period queries.
- Creates `aggregate_storage_reading()` and its after-insert trigger.
- Updates averages incrementally for new sensor readings.
- Enables row-level security for aggregate rows.
- Allows authenticated members to read facility aggregates.
- Grants limited table/function permissions.
- Enables Supabase Realtime for raw readings and aggregates.

### `supabase/migrations/20261206121500_fix_facility_membership_rls.sql`

Database migration that prevents recursive RLS checks during facility-membership evaluation.

It:

- Defines `is_current_user_facility_member(facility_id)`.
- Defines `current_user_facility_role(facility_id)`.
- Uses `SECURITY DEFINER` for these helpers with restricted privileges.
- Grants execute permissions only to authenticated users.
- Updates facility and facility-member RLS policies.
- Allows authenticated users to view their own facilities and memberships.
- Allows owners/admins to update facilities.

## 4. Data model used by the frontend

The code assumes these Supabase tables and columns:

- `facilities`: `id`, `name`, `location`
- `facility_members`: membership links and `role`
- `devices`: `id`, `device_id`, `facility_id`, `device_name`, `device_type`, `firmware_version`, `is_active`, `device_status`, `last_seen_at`
- `storage_batches`: `id`, `facility_id`, `batch_name`, `crop_type`, `quantity_kg`, `batch_status`
- `storage_readings`: raw temperature, humidity, RSSI, status, device, facility, batch, ingestion ID, and measurement time
- `storage_averages`: hourly/daily sums, counts, averages, minima, maxima, facility/device/batch references, and period boundaries

Before adding a table column or renaming a field, verify every frontend query and SQL migration that references it.

## 5. End-to-end monitoring flow

1. The DHT22 sensor produces temperature and humidity.
2. The ESP32 validates readings and creates a UUID ingestion ID.
3. The ESP32 attaches device identity, batch, network status, Wi-Fi RSSI, UTC measurement time, and sensor status.
4. The firmware uploads a JSON row to the Supabase ingestion function.
5. The insertion creates raw `storage_readings`.
6. The database trigger updates or creates hourly and daily `storage_averages`.
7. Supabase Realtime informs the React app of raw readings and aggregate changes.
8. The dashboard combines latest raw readings, live charts, daily summaries, hourly summaries, and device status.
9. Stale alerts compare the latest measurement time with the selected warning threshold.

## 6. Requirements for future changes

- Preserve the existing visual style and user experience unless the user explicitly requests a redesign.
- Preserve Africa/Kigali timezone behavior.
- Preserve RLS and least-privilege security.
- Do not expose secrets, service-role keys, tokens, private CA material, or credentials.
- Keep Supabase browser code client-side and restricted to the anon/publishable key.
- Keep firmware and database authentication assumptions consistent.
- Use paginated reads for potentially large datasets.
- Avoid race conditions by checking current request IDs or cancellation state before committing async UI updates.
- When changing aggregate logic, update both:
  - Backfill logic for existing rows.
  - Incremental trigger logic for future rows.
- When changing raw reading fields, update:
  - Firmware JSON.
  - Supabase ingestion/database contract.
  - Frontend reads and normalization.
  - Realtime handling.
  - Migration/trigger logic if aggregates depend on it.
- Verify responsive behavior on desktop and mobile.
- Use the smallest tests or build command that covers a change.
- Prefer precise, surgical changes and directly related documentation.

## 7. Expected validation

For frontend changes:

```bash
npm install
npm run build
npm run dev
```

Validate the relevant login, facility, device, batch, live, calendar, analytics, Realtime, and settings behavior.

For firmware changes:

- Compile for ESP32-S3.
- Verify configuration validation.
- Verify SNTP synchronization.
- Verify offline queue behavior.
- Verify HTTPS success and failure handling.
- Confirm serial JSON and LED/sound status remain safe.

For database changes:

- Run migrations in a Supabase project.
- Verify existing data behavior.
- Verify aggregate backfill and trigger updates.
- Verify RLS for owner, admin, member, and unauthenticated roles.
- Verify Realtime publication membership.

## 8. How ChatGPT should help

Act as a senior full-stack IoT, React, Supabase, and ESP32 engineer for this repository.

For implementation requests:

1. Identify the affected files.
2. Explain the current behavior and root issue.
3. Provide a precise implementation plan.
4. Produce complete code or migration changes, not speculative pseudocode.
5. Mention configuration or credential requirements.
6. Preserve backward compatibility unless explicitly told otherwise.
7. List exact validation steps.
8. Warn about any breaking database, API, firmware, or timezone behavior.

For monitoring questions:

- Distinguish raw readings from hourly/daily aggregates.
- State the measurement time in Africa/Kigali where relevant.
- Separate facility, device, batch, and reading-level findings.
- Check whether missing values mean no reading, invalid sensor input, stale data, or a query/RLS issue.
- Prefer facts from the current code/data over assumptions.
- Avoid claiming that a crop is safe or unsafe unless thresholds and crop-specific rules are supplied.

For prompt-generation requests:

- Generate a concise implementation prompt or coding-agent prompt.
- Include repository context, exact target files, current behavior, required behavior, constraints, acceptance tests, and response format.
- Explicitly name files and symbols to inspect or modify.
- Tell the other agent not to change unrelated code.
- Include secrets-handling, timezone, RLS, and firmware constraints when relevant.
- End with a verification checklist.

## 9. Prompt template for future work

Use this template when preparing the next task:

```text
Task:
[Describe the requested result]

Repository:
SmartHarvest 360

Relevant files:
- [Exact file paths]

Current behavior:
- [Observed behavior]

Required behavior:
- [Precise acceptance criteria]

Constraints:
- Use Africa/Kigali for local-time/calendar behavior.
- Preserve Supabase RLS and use only public/anon/publishable browser credentials.
- Keep firmware service-role keys and secrets out of source files.
- Make focused changes and do not refactor unrelated code.
- Preserve existing routes and UI unless explicitly changed.

Database assumptions:
- [Tables, columns, policies, or migrations involved]

Hardware assumptions:
- [ESP32-S3, pins, sensor, firmware version, or network behavior involved]

Expected deliverables:
- Changed files and concise rationale.
- SQL migration or firmware/provisioning steps if required.
- Build, test, migration, firmware, or manual verification commands.
- Known risks or follow-up work.

Acceptance tests:
- [Concrete test 1]
- [Concrete test 2]
- [Concrete test 3]
```
