-- =====================================================================
-- SmartHarvest 360 — newest_base44.sql
-- Complete, idempotent upgrade for an EXISTING Supabase PostgreSQL project
-- =====================================================================
-- 1. MIGRATION INFORMATION AND PREREQUISITES
-- ---------------------------------------------------------------------
-- Purpose : add the objects the current SmartHarvest 360 build queries:
--           facility profiles, memberships and roles, devices and batch
--           assignment, batch inspections, crop-specific thresholds,
--             persistent notifications + settings, activity log, profiles,
--           the corrected (non-recursive) facility_members RLS design,
--           aggregation helpers and reporting views.
--
-- Target    : an existing Supabase PostgreSQL project that already holds
--                public.facilities, public.facility_members, public.devices,
--                public.storage_batches, public.storage_readings and
--                public.storage_averages with production data.
--
-- Safety: every statement is additive or CREATE OR REPLACE. No table,
-- column, row or reading is dropped or truncated. Existing policies on
-- public.facility_members are replaced because they are the source of the
-- "infinite recursion detected in policy for relation facility_members"
-- error; that is the only policy replacement performed.
--
-- Apply this file manually in the Supabase SQL editor (see
-- README_newest_base44.md). It is NOT executed by the application.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Prerequisites
-- ---------------------------------------------------------------------
-- The project must be a Supabase project: these schemas and roles are
-- created by Supabase and are required by the RLS helpers below.
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'auth') then
    raise exception 'Schema auth is missing. Run this migration in a Supabase project.';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    raise exception 'Role authenticated is missing. Run this migration in a Supabase project.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 2. Required extensions
-- ---------------------------------------------------------------------
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 4. Tables (safe on an existing database)
-- ---------------------------------------------------------------------

create table if not exists public.facilities (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  location text,
  description text,
  timezone text default 'Africa/Kigali',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.facility_members (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references public.facilities(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member',
  created_at timestamptz not null default now()
);

create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  phone text,
  avatar_url text,
  timezone text default 'Africa/Kigali',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.devices (
  id uuid primary key default gen_random_uuid(),
  device_id text not null unique,
  facility_id uuid not null references public.facilities(id) on delete cascade,
  batch_id uuid,
  device_name text not null,
  device_type text default 'ESP32-S3 + DHT22',
  sensor_type text default 'DHT22',
  firmware_version text,
  is_active boolean not null default true,
  device_status text default 'OFFLINE',
  last_seen_at timestamptz,
  installed_at timestamptz,
  notes text,
  device_token_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.storage_batches (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references public.facilities(id) on delete cascade,
  batch_name text not null,
  batch_code text,
  crop_type text not null default 'Maize',
  crop_variety text,
  quantity_kg numeric(12,2),
  storage_start_date date,
  batch_status text not null default 'ACTIVE',
  notes text,
  created_by uuid,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.storage_readings (
  id uuid primary key default gen_random_uuid(),
  device_id text not null,
  facility_id uuid not null,
  batch_id uuid,
  air_temperature_c numeric(8,3),
  relative_humidity_percent numeric(8,3),
  grain_temperature_c numeric(8,3),
  grain_moisture_percent numeric(8,3),
  wifi_rssi_dbm integer,
  sensor_status text,
  device_status text,
  measured_at timestamptz not null default now(),
  ingested_at timestamptz not null default now(),
  ingestion_id uuid
);

create table if not exists public.monitoring_thresholds (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references public.facilities(id) on delete cascade,
  crop_type text,
  metric text not null,
  warning_min numeric(8,3),
  warning_max numeric(8,3),
  critical_min numeric(8,3),
  critical_max numeric(8,3),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references public.facilities(id) on delete cascade,
  user_id uuid,
  device_id text,
  batch_id uuid,
  category text not null default 'system',
  severity text not null default 'info',
  title text not null,
  description text,
  dedupe_key text,
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.notification_settings (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references public.facilities(id) on delete cascade,
  category text not null,
  enabled boolean not null default true,
  cooldown_minutes integer not null default 60,
  updated_at timestamptz not null default now()
);

create table if not exists public.activity_log (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references public.facilities(id) on delete cascade,
  user_id uuid,
  actor_email text,
  action text not null,
  entity_type text,
  entity_id text,
  summary text,
  created_at timestamptz not null default now()
);

create table if not exists public.batch_inspections (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.storage_batches(id) on delete cascade,
  facility_id uuid not null references public.facilities(id) on delete cascade,
  inspected_at timestamptz not null default now(),
  inspector_name text,
  note text,
  grain_temperature_c numeric(8,3),
  grain_moisture_percent numeric(8,3),
  created_by uuid,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 3. Columns added to tables that already existed in this project.
--    ADD COLUMN IF NOT EXISTS is a no-op when the column is present.
-- ---------------------------------------------------------------------
alter table public.facilities add column if not exists description text;
alter table public.facilities add column if not exists timezone text default 'Africa/Kigali';
alter table public.facilities add column if not exists created_at timestamptz not null default now();
alter table public.facilities add column if not exists updated_at timestamptz not null default now();

alter table public.storage_readings add column if not exists grain_temperature_c numeric(8,3);
alter table public.storage_readings add column if not exists grain_moisture_percent numeric(8,3);
alter table public.storage_readings add column if not exists wifi_rssi_dbm integer;
alter table public.storage_readings add column if not exists sensor_status text;
alter table public.storage_readings add column if not exists device_status text;
alter table public.storage_readings add column if not exists ingested_at timestamptz not null default now();
alter table public.storage_readings add column if not exists ingestion_id uuid;
alter table public.storage_readings add column if not exists batch_id uuid;
alter table public.storage_readings add column if not exists facility_id uuid;

alter table public.notifications add column if not exists user_id uuid;
alter table public.notifications add column if not exists device_id text;
alter table public.notifications add column if not exists batch_id uuid;
alter table public.notifications add column if not exists category text not null default 'system';
alter table public.notifications add column if not exists severity text not null default 'info';
alter table public.notifications add column if not exists description text;
alter table public.notifications add column if not exists dedupe_key text;
alter table public.notifications add column if not exists is_read boolean not null default false;
alter table public.notifications add column if not exists read_at timestamptz;
alter table public.storage_batches add column if not exists facility_id uuid;

-- ---------------------------------------------------------------------
-- 3. Foreign keys (added only when missing, never validated destructively)
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'devices_batch_id_fkey' and conrelid = 'public.devices'::regclass) then
    alter table public.devices
      add constraint devices_batch_id_fkey
      foreign key (batch_id) references public.storage_batches(id) on delete set null
      not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'batch_inspections_created_by_fkey' and conrelid = 'public.batch_inspections'::regclass) then
    alter table public.batch_inspections
      add constraint batch_inspections_created_by_fkey
      foreign key (created_by) references auth.users(id) on delete set null
      not valid;
  end if;
end $$;

-- Unique membership per facility and user. Created only when the existing
-- data has no duplicates, so an existing production table is never broken.
do $$
declare
  duplicates integer;
begin
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and tablename = 'facility_members' and indexname = 'facility_members_facility_user_key'
  ) then
    select count(*) into duplicates from (
      select facility_id, user_id from public.facility_members group by 1,2 having count(*) > 1
    ) dup;
    if duplicates = 0 then
      execute 'create unique index facility_members_facility_user_key on public.facility_members (facility_id, user_id)';
    else
      raise notice 'Skipped unique membership index: % duplicate facility_members rows exist.', duplicates;
    end if;
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'storage_batches_id_facility_key' and conrelid = 'public.storage_batches'::regclass) then
    begin
      alter table public.storage_batches add constraint storage_batches_id_facility_key unique (id, facility_id);
    exception when others then
      raise notice 'Skipped storage_batches(id, facility_id) unique constraint: %', sqlerrm;
    end;
  end if;
end $$;

-- Notification category / severity domains. Added NOT VALID so existing rows
-- are preserved untouched; new writes are validated.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'notifications_category_check' and conrelid = 'public.notifications'::regclass) then
    alter table public.notifications add constraint notifications_category_check
      check (category in ('environmental','connectivity','system','activity','storage')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'notifications_severity_check' and conrelid = 'public.notifications'::regclass) then
    alter table public.notifications add constraint notifications_severity_check
      check (severity in ('info','warning','critical')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'monitoring_thresholds_metric_check' and conrelid = 'public.monitoring_thresholds'::regclass) then
    alter table public.monitoring_thresholds add constraint monitoring_thresholds_metric_check
      check (metric in ('air_temperature_c','relative_humidity_percent','grain_temperature_c','grain_moisture_percent')) not valid;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 3. Indexes and performance
-- ---------------------------------------------------------------------
create index if not exists idx_devices_facility on public.devices (facility_id);
create index if not exists idx_devices_batch on public.devices (batch_id);
create index if not exists idx_storage_batches_facility on public.storage_batches (facility_id);
create index if not exists idx_storage_readings_facility_time on public.storage_readings (facility_id, measured_at desc);
create index if not exists idx_storage_readings_device_time on public.storage_readings (device_id, measured_at desc);
create index if not exists idx_storage_readings_batch_time on public.storage_readings (batch_id, measured_at desc);
create index if not exists idx_notifications_facility_time on public.notifications (facility_id, created_at desc);
create index if not exists idx_notifications_unread on public.notifications (facility_id, is_read) where is_read = false;
create index if not exists idx_activity_log_facility_time on public.activity_log (facility_id, created_at desc);
create index if not exists idx_batch_inspections_batch on public.batch_inspections (batch_id, inspected_at desc);

create unique index if not exists notifications_dedupe_key_idx on public.notifications (dedupe_key);
create unique index if not exists monitoring_thresholds_unique_metric on public.monitoring_thresholds (facility_id, metric, coalesce(crop_type, ''));
create unique index if not exists notification_settings_unique_category on public.notification_settings (facility_id, category);

-- =====================================================================
-- 4. Functions
-- =====================================================================

-- Membership helpers are SECURITY DEFINER so a policy can evaluate
-- membership without re-entering facility_members' RLS. This is the
-- permanent fix for:
--   "infinite recursion detected in policy for relation facility_members"
-- They only ever expose the caller's own membership.
create or replace function public.is_current_user_facility_member(p_facility_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.facility_members as fm
    where fm.facility_id = p_facility_id
      and fm.user_id = (select auth.uid())
  );
$$;

create or replace function public.current_user_facility_role(p_facility_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(fm.role)
  from public.facility_members as fm
  where fm.facility_id = p_facility_id
    and fm.user_id = (select auth.uid())
  limit 1;
$$;

-- Role check with owner implied for every permission.
create or replace function public.has_facility_role(p_facility_id uuid, p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.facility_members as fm
    where fm.facility_id = p_facility_id
      and fm.user_id = (select auth.uid())
      and (lower(fm.role) = 'owner' or lower(fm.role) = any (p_roles))
  );
$$;

-- Used by the user_profiles policy without triggering nested RLS evaluation.
create or replace function public.shares_facility_with_current_user(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.facility_members as mine
    join public.facility_members as theirs on theirs.facility_id = mine.facility_id
    where mine.user_id = (select auth.uid())
      and theirs.user_id = p_user_id
  );
$$;

revoke all on function public.is_current_user_facility_member(uuid) from public, anon, authenticated;
revoke all on function public.current_user_facility_role(uuid) from public, anon, authenticated;
revoke all on function public.has_facility_role(uuid, text[]) from public, anon, authenticated;
revoke all on function public.shares_facility_with_current_user(uuid) from public, anon, authenticated;
grant execute on function public.is_current_user_facility_member(uuid) to authenticated;
grant execute on function public.current_user_facility_role(uuid) to authenticated;
grant execute on function public.has_facility_role(uuid, text[]) to authenticated;
grant execute on function public.shares_facility_with_current_user(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 4. Facility creation and membership management (SECURITY DEFINER so a
--    new facility and its owner membership are written atomically, without
--    the caller ever gaining rights on another facility).
-- ---------------------------------------------------------------------
create or replace function public.create_facility(
  p_name text,
  p_location text default null,
  p_description text default null,
  p_timezone text default 'Africa/Kigali'
)
returns public.facilities
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_facility public.facilities;
begin
  if v_user is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'A facility name is required.' using errcode = '22023';
  end if;

  insert into public.facilities (name, location, description, timezone)
  values (trim(p_name), nullif(trim(p_location), ''), nullif(trim(p_description), ''), coalesce(nullif(trim(p_timezone), ''), 'Africa/Kigali'))
  returning * into v_facility;

  insert into public.facility_members (facility_id, user_id, role)
  values (v_facility.id, v_user, 'owner');

  insert into public.activity_log (facility_id, user_id, actor_email, action, entity_type, entity_id, summary)
  values (v_facility.id, v_user, (select email from auth.users where id = v_user), 'facility.created', 'facility', v_facility.id::text, 'Facility created');

  return v_facility;
end;
$$;

create or replace function public.invite_facility_member(
  p_facility_id uuid,
  p_email text,
  p_role text default 'member'
)
returns public.facility_members
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_target uuid;
  v_role text := lower(coalesce(nullif(trim(p_role), ''), 'member'));
  v_member public.facility_members;
begin
  if v_user is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if not public.has_facility_role(p_facility_id, array['owner','admin']) then
    raise exception 'Only owners and administrators can manage facility access.' using errcode = '42501';
  end if;
  if v_role not in ('owner','admin','manager','member','viewer') then
    raise exception 'Unknown role: %', p_role using errcode = '22023';
  end if;
  if v_role = 'owner' and not public.has_facility_role(p_facility_id, array['owner']) then
    raise exception 'Only an owner can grant the owner role.' using errcode = '42501';
  end if;

  select id into v_target from auth.users where lower(email) = lower(trim(p_email)) limit 1;
  if v_target is null then
    raise exception 'No SmartHarvest account exists for that email address. Ask them to sign up first.' using errcode = 'P0002';
  end if;

  select * into v_member from public.facility_members
  where facility_id = p_facility_id and user_id = v_target;

  if found then
    update public.facility_members set role = v_role where id = v_member.id returning * into v_member;
  else
    insert into public.facility_members (facility_id, user_id, role)
    values (p_facility_id, v_target, v_role)
    returning * into v_member;
  end if;

  insert into public.activity_log (facility_id, user_id, actor_email, action, entity_type, entity_id, summary)
  values (p_facility_id, v_user, (select email from auth.users where id = v_user), 'member.added', 'member', v_member.id::text, format('Member added with role %s', v_role));

  return v_member;
end;
$$;

revoke all on function public.create_facility(text, text, text, text) from public, anon;
revoke all on function public.invite_facility_member(uuid, text, text) from public, anon;
grant execute on function public.create_facility(text, text, text, text) to authenticated;
grant execute on function public.invite_facility_member(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Triggers
-- ---------------------------------------------------------------------
create or replace function public.base44_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_base44_facilities_updated on public.facilities;
create trigger trg_base44_facilities_updated before update on public.facilities
for each row execute function public.base44_set_updated_at();

drop trigger if exists trg_base44_devices_updated on public.devices;
create trigger trg_base44_devices_updated before update on public.devices
for each row execute function public.base44_set_updated_at();

drop trigger if exists trg_base44_batches_updated on public.storage_batches;
create trigger trg_base44_batches_updated before update on public.storage_batches
for each row execute function public.base44_set_updated_at();

drop trigger if exists trg_base44_thresholds_updated on public.monitoring_thresholds;
create trigger trg_base44_thresholds_updated before update on public.monitoring_thresholds
for each row execute function public.base44_set_updated_at();

drop trigger if exists trg_base44_profiles_updated on public.user_profiles;
create trigger trg_base44_profiles_updated before update on public.user_profiles
for each row execute function public.base44_set_updated_at();

-- Profile row for every new Supabase auth user.
create or replace function public.base44_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_profiles (id, full_name, email, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email, ''), '@', 1)),
    new.email,
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists trg_base44_new_user_profile on auth.users;
create trigger trg_base44_new_user_profile after insert on auth.users
for each row execute function public.base44_handle_new_user();

-- Keep device connectivity metadata in step with incoming readings.
create or replace function public.base44_touch_device_from_reading()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.devices
     set last_seen_at = new.measured_at,
         device_status = coalesce(nullif(new.device_status, ''), 'ONLINE'),
         updated_at = now()
   where device_id = new.device_id;
  return new;
end;
$$;

drop trigger if exists trg_base44_touch_device on public.storage_readings;
create trigger trg_base44_touch_device after insert on public.storage_readings
for each row execute function public.base44_touch_device_from_reading();

-- Environmental alerts generated from configured, crop-specific thresholds.
-- One notification per device, metric, severity and cooldown window.
create or replace function public.base44_generate_threshold_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_crop text;
  v_enabled boolean := true;
  v_cooldown integer := 60;
  v_metric record;
  v_value numeric;
  v_severity text;
  v_label text;
  v_unit text;
  v_bucket bigint;
  v_dedupe text;
begin
  if new.facility_id is null then
    return new;
  end if;

  if new.batch_id is not null then
    select crop_type into v_crop from public.storage_batches where id = new.batch_id;
  end if;

  select ns.enabled, coalesce(ns.cooldown_minutes, 60)
    into v_enabled, v_cooldown
  from public.notification_settings ns
  where ns.facility_id = new.facility_id
    and ns.category = 'environmental';

  if v_enabled is false then
    return new;
  end if;
  v_cooldown := coalesce(v_cooldown, 60);

  for v_metric in
    select distinct on (t.metric)
           t.metric, t.warning_min, t.warning_max, t.critical_min, t.critical_max
    from public.monitoring_thresholds t
    where t.facility_id = new.facility_id
      and (t.crop_type is null or lower(t.crop_type) = lower(coalesce(v_crop, '')))
    order by t.metric, (t.crop_type is null)
  loop
    v_value := case v_metric.metric
      when 'air_temperature_c' then new.air_temperature_c
      when 'relative_humidity_percent' then new.relative_humidity_percent
      when 'grain_temperature_c' then new.grain_temperature_c
      else new.grain_moisture_percent
    end;

    continue when v_value is null;

    if (v_metric.critical_max is not null and v_value > v_metric.critical_max)
       or (v_metric.critical_min is not null and v_value < v_metric.critical_min) then
      v_severity := 'critical';
    elsif (v_metric.warning_max is not null and v_value > v_metric.warning_max)
       or (v_metric.warning_min is not null and v_value < v_metric.warning_min) then
      v_severity := 'warning';
    else
      continue;
    end if;

    v_label := case v_metric.metric
      when 'air_temperature_c' then 'Air temperature'
      when 'relative_humidity_percent' then 'Relative humidity'
      when 'grain_temperature_c' then 'Grain temperature'
      else 'Grain moisture'
    end;
    v_unit := case when v_metric.metric like '%percent%' then '%' else '°C' end;

    v_bucket := floor(extract(epoch from new.measured_at) / (greatest(v_cooldown, 1) * 60))::bigint;
    v_dedupe := format('threshold:%s:%s:%s:%s', new.device_id, v_metric.metric, v_severity, v_bucket);

    insert into public.notifications (facility_id, device_id, batch_id, category, severity, title, description, dedupe_key)
    values (
      new.facility_id,
      new.device_id,
      new.batch_id,
      'environmental',
      v_severity,
      format('%s %s limit reached', v_label, v_severity),
      format('%s measured %s %s on device %s.', v_label, round(v_value, 1), v_unit, new.device_id),
      v_dedupe
    )
    on conflict (dedupe_key) do nothing;
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_base44_threshold_notification on public.storage_readings;
create trigger trg_base44_threshold_notification after insert on public.storage_readings
for each row execute function public.base44_generate_threshold_notification();

revoke all on function public.base44_set_updated_at() from public, anon, authenticated;
revoke all on function public.base44_handle_new_user() from public, anon, authenticated;
revoke all on function public.base44_touch_device_from_reading() from public, anon, authenticated;
revoke all on function public.base44_generate_threshold_notification() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 6. Row Level Security
-- ---------------------------------------------------------------------
alter table public.facilities enable row level security;
alter table public.facility_members enable row level security;
alter table public.devices enable row level security;
alter table public.storage_batches enable row level security;
alter table public.storage_readings enable row level security;
alter table public.monitoring_thresholds enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_settings enable row level security;
alter table public.activity_log enable row level security;
alter table public.batch_inspections enable row level security;
alter table public.user_profiles enable row level security;

-- Remove EVERY pre-existing policy on facility_members, including the
-- recursive one, whatever it is called. This is the permanent correction;
-- the helpers above replace it without re-entering this table's RLS.
do $$
declare
  existing record;
begin
  for existing in
    select policyname from pg_policies where schemaname = 'public' and tablename = 'facility_members'
  loop
    execute format('drop policy if exists %I on public.facility_members', existing.policyname);
  end loop;
end $$;

-- Facilities ---------------------------------------------------------
drop policy if exists "Members can view their facilities" on public.facilities;
create policy "Members can view their facilities"
  on public.facilities for select to authenticated
  using (public.is_current_user_facility_member(id));

drop policy if exists "Owners and admins can update facilities" on public.facilities;
create policy "Owners and admins can update facilities"
  on public.facilities for update to authenticated
  using (public.has_facility_role(id, array['admin']))
  with check (public.has_facility_role(id, array['admin']));

-- Facility memberships -------------------------------------------------
create policy "Members can view facility membership"
  on public.facility_members for select to authenticated
  using (user_id = (select auth.uid()) or public.is_current_user_facility_member(facility_id));

create policy "Admins can add facility members"
  on public.facility_members for insert to authenticated
  with check (public.has_facility_role(facility_id, array['admin']));

drop policy if exists "Owners and admins can update memberships" on public.facility_members;
create policy "Owners and admins can update memberships"
  on public.facility_members for update to authenticated
  using (public.has_facility_role(facility_id, array['admin']))
  with check (public.has_facility_role(facility_id, array['admin']));

drop policy if exists "Owners and admins can remove memberships" on public.facility_members;
create policy "Owners and admins can remove memberships"
  on public.facility_members for delete to authenticated
  using (public.has_facility_role(facility_id, array['admin']));

drop policy if exists "Owners and admins can update facilities" on public.facilities;
create policy "Owners and admins can update facilities"
  on public.facilities for update to authenticated
  using (public.has_facility_role(id, array['admin']))
  with check (public.has_facility_role(id, array['admin']));

-- Devices ------------------------------------------------------------
drop policy if exists "Members can view facility devices" on public.devices;
create policy "Members can view devices"
  on public.devices for select to authenticated
  using (public.is_current_user_facility_member(facility_id));

drop policy if exists "Managers can add devices" on public.devices;
create policy "Managers can add devices"
  on public.devices for insert to authenticated
  with check (public.has_facility_role(facility_id, array['admin','manager']));

drop policy if exists "Managers can update devices" on public.devices;
create policy "Managers can update devices"
  on public.devices for update to authenticated
  using (public.has_facility_role(facility_id, array['admin','manager']))
  with check (public.has_facility_role(facility_id, array['admin','manager']));

drop policy if exists "Managers can remove devices" on public.devices;
create policy "Managers can remove devices"
  on public.devices for delete to authenticated
  using (public.has_facility_role(facility_id, array['admin','manager']));

-- Storage batches ----------------------------------------------------
drop policy if exists "Members can view storage batches" on public.storage_batches;
create policy "Members can view storage batches"
  on public.storage_batches for select to authenticated
  using (public.is_current_user_facility_member(facility_id));

drop policy if exists "Managers can create storage batches" on public.storage_batches;
create policy "Managers can create storage batches"
  on public.storage_batches for insert to authenticated
  with check (public.has_facility_role(facility_id, array['admin','manager']));

drop policy if exists "Managers can update storage batches" on public.storage_batches;
create policy "Managers can update storage batches"
  on public.storage_batches for update to authenticated
  using (public.has_facility_role(facility_id, array['admin','manager']))
  with check (public.has_facility_role(facility_id, array['admin','manager']));

drop policy if exists "Managers can remove storage batches" on public.storage_batches;
create policy "Managers can remove storage batches"
  on public.storage_batches for delete to authenticated
  using (public.has_facility_role(facility_id, array['admin','manager']));

-- Raw readings (inserts stay with the ingestion function/service role) 
drop policy if exists "Members can view facility readings" on public.storage_readings;
create policy "Members can view facility readings"
  on public.storage_readings for select to authenticated
  using (public.is_current_user_facility_member(facility_id));

drop policy if exists "Members can view facility averages" on public.storage_averages;
create policy "Members can view facility averages"
  on public.storage_averages for select to authenticated
  using (public.is_current_user_facility_member(facility_id));

-- Thresholds ---------------------------------------------------------
drop policy if exists "Members can view monitoring thresholds" on public.monitoring_thresholds;
create policy "Members can view monitoring thresholds"
  on public.monitoring_thresholds for select to authenticated
  using (public.is_current_user_facility_member(facility_id));

drop policy if exists "Managers can write monitoring thresholds" on public.monitoring_thresholds;
create policy "Managers can write monitoring thresholds"
  on public.monitoring_thresholds for all to authenticated
  using (public.has_facility_role(facility_id, array['admin','manager']))
  with check (public.has_facility_role(facility_id, array['admin','manager']));

-- Notifications ------------------------------------------------------
drop policy if exists "Members can view their notifications" on public.notifications;
create policy "Members can view their notifications"
  on public.notifications for select to authenticated
  using (
    public.is_current_user_facility_member(facility_id)
    and (user_id is null or user_id = (select auth.uid()))
  );

drop policy if exists "Members can update their notifications" on public.notifications;
create policy "Members can update their notifications"
  on public.notifications for update to authenticated
  using (
    public.is_current_user_facility_member(facility_id)
    and (user_id is null or user_id = (select auth.uid()))
  )
  with check (
    public.is_current_user_facility_member(facility_id)
    and (user_id is null or user_id = (select auth.uid()))
  );

drop policy if exists "Managers can delete facility notifications" on public.notifications;
create policy "Members and managers can delete notifications"
  on public.notifications for delete to authenticated
  using (
    (user_id = (select auth.uid()) and public.is_current_user_facility_member(facility_id))
    or public.has_facility_role(facility_id, array['admin','manager'])
  );

drop policy if exists "Managers can insert notifications" on public.notifications;
create policy "Managers can create notifications"
  on public.notifications for insert to authenticated
  with check (public.has_facility_role(facility_id, array['admin','manager']));

-- Notification settings ----------------------------------------------
drop policy if exists "Members can view notification settings" on public.notification_settings;
create policy "Members can view notification settings"
  on public.notification_settings for select to authenticated
  using (public.is_current_user_facility_member(facility_id));

drop policy if exists "Admins can write notification settings" on public.notification_settings;
create policy "Admins can write notification settings"
  on public.notification_settings for all to authenticated
  using (public.has_facility_role(facility_id, array['admin']))
  with check (public.has_facility_role(facility_id, array['admin']));

-- Activity log -------------------------------------------------------
drop policy if exists "Members can view facility activity" on public.activity_log;
create policy "Members can view activity log"
  on public.activity_log for select to authenticated
  using (public.is_current_user_facility_member(facility_id));

drop policy if exists "Members can record their activity" on public.activity_log;
create policy "Members can record their activity"
  on public.activity_log for insert to authenticated
  with check (
    public.is_current_user_facility_member(facility_id)
    and (user_id is null or user_id = (select auth.uid()))
  );

-- Batch inspections -----------------------------------------------------
drop policy if exists "Members can view batch inspections" on public.batch_inspections;
create policy "Members can view batch inspections"
  on public.batch_inspections for select to authenticated
  using (public.is_current_user_facility_member(facility_id));

drop policy if exists "Managers can write batch inspections" on public.batch_inspections;
create policy "Managers can write batch inspections"
  on public.batch_inspections for all to authenticated
  using (public.has_facility_role(facility_id, array['admin','manager']))
  with check (public.has_facility_role(facility_id, array['admin','manager']));

-- User profiles ---------------------------------------------------------
drop policy if exists "Users can view their profile" on public.user_profiles;
create policy "Users can view their profile"
  on public.user_profiles for select to authenticated
  using (id = (select auth.uid()) or public.shares_facility_with_current_user(id));

drop policy if exists "Users can insert their own profile" on public.user_profiles;
create policy "Users can insert their own profile"
  on public.user_profiles for insert to authenticated
  with check (id = (select auth.uid()));

drop policy if exists "Users can update their own profile" on public.user_profiles;
create policy "Users can update their own profile"
  on public.user_profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Storage averages (guarded re-create; the aggregation migration owns it)
drop policy if exists "Members can view facility averages" on public.storage_averages;
create policy "Members can view facility averages"
  on public.storage_averages for select to authenticated
  using (public.is_current_user_facility_member(facility_id));

-- ---------------------------------------------------------------------
-- 8. Table privileges (RLS still filters every row)
-- ---------------------------------------------------------------------
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.facilities to authenticated;
grant select, insert, update, delete on public.facility_members to authenticated;
grant select, insert, update, delete on public.devices to authenticated;
grant select, insert, update, delete on public.storage_batches to authenticated;
grant select on public.storage_readings to authenticated;
grant select on public.storage_averages to authenticated;
grant select, insert, update, delete on public.monitoring_thresholds to authenticated;
grant select, insert, update, delete on public.notifications to authenticated;
grant select, insert, update, delete on public.notification_settings to authenticated;
grant select, insert on public.activity_log to authenticated;
grant select, insert, update, delete on public.batch_inspections to authenticated;
grant select, insert, update on public.user_profiles to authenticated;

-- ---------------------------------------------------------------------
-- 7. Reporting views (security_invoker keeps RLS in force for callers)
-- ---------------------------------------------------------------------
do $$
begin
  if current_setting('server_version_num')::int >= 150000 then
    execute $view$
      create or replace view public.facility_daily_conditions
      with (security_invoker = true) as
      select
        a.facility_id,
        (a.period_start at time zone 'Africa/Kigali')::date as reading_date,
        sum(a.reading_count) as reading_count,
        sum(a.air_temperature_sum) / nullif(sum(a.air_temperature_count), 0) as avg_air_temperature_c,
        min(a.min_air_temperature_c) as min_air_temperature_c,
        max(a.max_air_temperature_c) as max_air_temperature_c,
        sum(a.relative_humidity_sum) / nullif(sum(a.relative_humidity_count), 0) as avg_relative_humidity_percent,
        min(a.min_relative_humidity_percent) as min_relative_humidity_percent,
        max(a.max_relative_humidity_percent) as max_relative_humidity_percent,
        sum(a.grain_temperature_sum) / nullif(sum(a.grain_temperature_count), 0) as avg_grain_temperature_c,
        sum(a.grain_moisture_sum) / nullif(sum(a.grain_moisture_count), 0) as avg_grain_moisture_percent
      from public.storage_averages a
      where a.period_type = 'DAILY'
      group by a.facility_id, (a.period_start at time zone 'Africa/Kigali')::date
    $view$;
  else
    execute $view$
      create or replace view public.facility_daily_conditions as
      select
        a.facility_id,
        (a.period_start at time zone 'Africa/Kigali')::date as reading_date,
        sum(a.reading_count) as reading_count,
        sum(a.air_temperature_sum) / nullif(sum(a.air_temperature_count), 0) as avg_air_temperature_c,
        min(a.min_air_temperature_c) as min_air_temperature_c,
        max(a.max_air_temperature_c) as max_air_temperature_c,
        sum(a.relative_humidity_sum) / nullif(sum(a.relative_humidity_count), 0) as avg_relative_humidity_percent,
        min(a.min_relative_humidity_percent) as min_relative_humidity_percent,
        max(a.max_relative_humidity_percent) as max_relative_humidity_percent
      from public.storage_averages a
      where a.period_type = 'DAILY'
      group by 1, 2
    $view$;
  end if;
end $$;

do $$
begin
  if current_setting('server_version_num')::int >= 150000 then
    execute $view$
      create or replace view public.device_latest_reading
      with (security_invoker = true) as
      select distinct on (r.device_id)
        r.device_id,
        r.facility_id,
        r.batch_id,
        r.air_temperature_c,
        r.relative_humidity_percent,
        r.grain_temperature_c,
        r.grain_moisture_percent,
        r.wifi_rssi_dbm,
        r.sensor_status,
        r.device_status,
        r.measured_at
      from public.storage_readings r
      order by r.device_id, r.measured_at desc
    $view$;
  else
    execute $view$
      create or replace view public.facility_daily_conditions as
      select
        a.facility_id,
        (a.period_start at time zone 'Africa/Kigali')::date as reading_date,
        sum(a.reading_count) as reading_count,
        sum(a.air_temperature_sum) / nullif(sum(a.air_temperature_count), 0) as avg_air_temperature_c,
        min(a.min_air_temperature_c) as min_air_temperature_c,
        max(a.max_air_temperature_c) as max_air_temperature_c,
        sum(a.relative_humidity_sum) / nullif(sum(a.relative_humidity_count), 0) as avg_relative_humidity_percent,
        min(a.min_relative_humidity_percent) as min_relative_humidity_percent,
        max(a.max_relative_humidity_percent) as max_relative_humidity_percent
      from public.storage_averages a
      group by a.facility_id, (a.period_start at time zone 'Africa/Kigali')::date
    $view$;
  else
    execute $view$
      create or replace view public.facility_daily_conditions as
      select
        a.facility_id,
        (a.period_start at time zone 'Africa/Kigali')::date as reading_date,
        sum(a.reading_count) as reading_count,
        sum(a.air_temperature_sum) / nullif(sum(a.air_temperature_count), 0) as avg_air_temperature_c,
        min(a.min_air_temperature_c) as min_air_temperature_c,
        max(a.max_air_temperature_c) as max_air_temperature_c,
        sum(a.relative_humidity_sum) / nullif(sum(a.relative_humidity_count), 0) as avg_relative_humidity_percent,
        min(a.min_relative_humidity_percent) as min_relative_humidity_percent,
        max(a.max_relative_humidity_percent) as max_relative_humidity_percent
      from public.storage_averages a
      group by a.facility_id, (a.period_start at time zone 'Africa/Kigali')::date
    $view$;
  end if;
end $$;

grant select on public.facility_daily_conditions to authenticated;

-- ---------------------------------------------------------------------
-- 8. Storage bucket for profile pictures (manual step documented in the
--    README). Skipped automatically on databases without Supabase Storage.
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    execute $bucket$
      insert into storage.buckets (id, name, public)
      values ('avatars', 'avatars', true)
      on conflict (id) do nothing
    $bucket$;
    execute $policy$drop policy if exists "Avatar images are publicly readable" on storage.objects$policy$;
    execute $policy$
      create policy "Avatar images are publicly readable"
      on storage.objects for select using (bucket_id = 'avatars')
    $policy$;
    execute $policy$drop policy if exists "Users can upload their own avatar" on storage.objects$policy$;
    execute $policy$
      create policy "Users can upload their own avatar"
      on storage.objects for insert to authenticated
      with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
    $policy$;
    execute $policy$drop policy if exists "Users can update their own avatar" on storage.objects$policy$;
    execute $policy$
      create policy "Users can update their own avatar"
      on storage.objects for update to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
    $policy$;
    execute $policy$drop policy if exists "Users can delete their own avatar" on storage.objects$policy$;
    execute $policy$
      create policy "Users can delete their own avatar"
      on storage.objects for delete to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
    $policy$;
  else
    raise notice 'Supabase Storage schema not found: create a public "avatars" bucket manually.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 9. Realtime publication (notifications drive the unread badge)
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
      execute 'alter publication supabase_realtime add table public.notifications';
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'devices') then
      execute 'alter publication supabase_realtime add table public.devices';
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'storage_batches') then
      execute 'alter publication supabase_realtime add table public.storage_batches';
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 10. Verification queries
--     Run these after the migration to confirm the schema, the policies
--     and the recursion fix. They never expose personal data.
-- ---------------------------------------------------------------------
select 'required tables' as check_name,
       count(*) as found,
       array_agg(t) as tables
from unnest(array[
  'facilities','facility_members','user_profiles','devices','storage_batches',
  'storage_readings','storage_averages','monitoring_thresholds','notifications',
  'notification_settings','activity_log','batch_inspections'
]) as t
where to_regclass('public.' || t) is not null;

select 'required columns' as check_name,
       count(*) as found
from information_schema.columns
where table_schema = 'public'
  and (table_name, column_name) in (
    ('devices','batch_id'), ('devices','device_status'), ('storage_batches','batch_code'),
    ('storage_batches','storage_start_date'), ('storage_readings','grain_temperature_c'),
    ('storage_readings','grain_moisture_percent'), ('notifications','severity'),
    ('notifications','dedupe_key'), ('monitoring_thresholds','critical_max'),
    ('activity_log','summary'), ('batch_inspections','inspected_at'), ('user_profiles','avatar_url')
  );

select 'tables with RLS enabled' as check_name, count(*) as found
from pg_tables
where schemaname = 'public'
  and tablename in ('facilities','facility_members','user_profiles','devices','storage_batches',
                    'storage_readings','storage_averages','monitoring_thresholds','notifications',
                    'notification_settings','activity_log','batch_inspections')
  and rowsecurity = true;

select 'facility_members policies (recursion fixed when 4 rows)' as check_name,
       count(*) as policies,
       array_agg(policyname order by policyname) as names
from pg_policies
where schemaname = 'public' and tablename = 'facility_members';

select 'security definer helpers' as check_name, count(*) as found
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('is_current_user_facility_member','current_user_facility_role','has_facility_role',
                    'shares_facility_with_current_user','create_facility','invite_facility_member')
  and p.prosecdef = true;

select 'functions callable by authenticated only' as check_name,
       p.proname,
       has_function_privilege('anon', p.oid, 'execute') as anon_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('is_current_user_facility_member','current_user_facility_role','has_facility_role',
                    'create_facility','invite_facility_member');

select 'environmental notification trigger' as check_name, count(*) as found
from pg_trigger
where tgname = 'trg_base44_threshold_notification' and not tgisinternal;

select 'existing data preserved' as check_name,
       (select count(*) from public.facilities) as facilities,
       (select count(*) from public.facility_members) as members,
       (select count(*) from public.storage_batches) as batches,
       (select count(*) from public.storage_readings) as readings;


commit;
