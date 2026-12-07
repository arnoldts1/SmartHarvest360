# newest_base44.sql — apply this once

`newest_base44.sql` is the consolidated migration that makes the SmartHarvest 360
schema match what the app expects. It is written to be **idempotent**: running it
twice in a row is safe and produces no errors.

## Apply it in the Supabase SQL editor

1. Open the Supabase dashboard for this project → **SQL Editor** → **New query**.
2. Paste the whole contents of `supabase/migrations/newest_base44.sql`.
3. Run it. Expect `NOTICE` lines (for objects that already exist) and no `ERROR`.
5. Reload the app. The facility query should return rows instead of a 500.

Apply it **after** `20261206115251_storage_aggregates.sql`, which creates
`public.storage_averages`. This migration adds RLS policies, reporting views and
aggregation calls on top of that table.

## Why it is needed

The original database had a `facility_members` SELECT policy that queried
`facility_members` from inside its own policy. Postgres detects that loop and
aborts the query with:

```
infinite recursion detected in policy for relation "facility_members"
```

The REST API surfaces it as `500` on `facilities?select=*`, so the whole
workspace (dashboard, monitoring, devices, batches) fails to load.

The migration replaces those policies with `SECURITY DEFINER` helpers that read
only the caller's own membership:

| Helper | Purpose |
| --- | --- |
| `is_current_user_facility_member(facility_id)` | row-level membership test |
| `current_user_facility_role(facility_id)` | the caller's role in a facility |
| `has_facility_role(facility_id, roles[])` | role gate, owner implied |
| `shares_facility_with_current_user(user_id)` | profile visibility |

## What the file does

- Adds missing columns to pre-existing tables (`devices.batch_id`,
  `devices.created_at`/`updated_at`, `storage_batches.*updated_at`,
  `monitoring_thresholds.*updated_at`, `user_profiles.*`, `notification_settings.*`,
  `notifications.*`, `storage_readings.*`). `ADD COLUMN IF NOT EXISTS` is a no-op
  where the column is already present.
- Adds missing foreign keys, unique constraints and indexes, all guarded so a
  table that already holds data is never broken. Constraints that could reject
  legacy rows are added `NOT VALID`.
- Creates the `updated_at` triggers, the new-user profile trigger and the device
  "last seen" trigger.
- Installs the alert engine: `base44_generate_threshold_notification()` fires
  after every insert on `storage_readings`, compares each metric against
  `monitoring_thresholds`, and writes a `warning` / `critical` row into
  `notifications`. Duplicate alerts inside the cooldown window are suppressed by
  a unique `dedupe_key`.
- Enables RLS on every table and defines the role matrix (owner / admin /
  manager / member / viewer).
- Creates the reporting views `facility_daily_conditions` and
  `device_latest_reading` (`security_invoker`, so RLS still applies).
- Creates the public `avatars` storage bucket and its policies when the Storage
  schema exists.

## Prerequisite

`public.storage_averages` must exist — it is created by
`20261206115251_storage_aggregates.sql`. Apply migrations in filename order.
If the table is missing, the policy block for it aborts the run.

## Manual step after applying

If the project has no Storage schema, create a **public** bucket named `avatars`
in Dashboard → Storage. The migration logs a notice and skips it in that case.

## Verification performed

Validated against a local PostgreSQL instance seeded to match the live schema
(the original `facilities` / `facility_members` / `devices` tables plus the
recursive membership policy):

- migration applied with `ON_ERROR_STOP=1` → 0 errors
- applied a second time → 33 policies, 9 triggers, 47 functions, no errors
- alert engine: a `grain_moisture_percent` of 16.1 produced one `critical`
  alert, a repeat reading in the same cooldown produced no duplicate, and a
  14.0 reading three hours later produced one `warning`
- RLS: an owner and a viewer each see only their own facility and devices; a
  viewer's threshold insert is rejected; a user outside the facility sees none
  of its devices or notifications
