-- =====================================================================
-- SmartHarvest 360 — AI Agricultural Intelligence Assistant Migration
-- Adds user-scoped AI conversations, messages, traceable recommendations,
-- analysis/rate-limit audit logs, and optional verified market price
-- references with strict Row Level Security.
-- =====================================================================

begin;

do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'auth') then
    raise exception 'Schema auth is missing. Run this migration in a Supabase project.';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    raise exception 'Role authenticated is missing. Run this migration in a Supabase project.';
  end if;
end $$;

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1. Optional batch metadata columns (additive, nullable, non-breaking)
-- ---------------------------------------------------------------------
alter table public.storage_batches add column if not exists harvest_date date;
alter table public.storage_batches add column if not exists asking_price_rwf numeric(12,2);
alter table public.storage_batches add column if not exists currency text default 'RWF';

-- ---------------------------------------------------------------------
-- 2. AI Assistant Tables
-- ---------------------------------------------------------------------

create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  facility_id uuid references public.facilities(id) on delete set null,
  batch_id uuid references public.storage_batches(id) on delete set null,
  title text not null default 'New conversation',
  language text not null default 'en' check (language in ('en', 'rw', 'fr')),
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  language text not null default 'en' check (language in ('en', 'rw', 'fr')),
  urgency text check (
    urgency is null
    or urgency in ('informational', 'attention_required', 'urgent_inspection_recommended')
  ),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.ai_recommendations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid references public.ai_conversations(id) on delete set null,
  message_id uuid references public.ai_messages(id) on delete set null,
  facility_id uuid references public.facilities(id) on delete set null,
  batch_id uuid references public.storage_batches(id) on delete set null,
  category text not null check (
    category in (
      'storage_condition',
      'inspection',
      'device_health',
      'stock_management',
      'price_advisory',
      'general_farming'
    )
  ),
  urgency text not null default 'informational' check (
    urgency in ('informational', 'attention_required', 'urgent_inspection_recommended')
  ),
  title text not null,
  content text not null,
  detected_summary text,
  why_it_matters text,
  suggested_actions jsonb not null default '[]'::jsonb,
  missing_information jsonb not null default '[]'::jsonb,
  supporting_data jsonb not null default '{}'::jsonb,
  status text not null default 'NEW' check (status in ('NEW', 'VIEWED', 'DISMISSED', 'COMPLETED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_analysis_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid references public.ai_conversations(id) on delete set null,
  facility_id uuid references public.facilities(id) on delete set null,
  batch_id uuid references public.storage_batches(id) on delete set null,
  intent text not null default 'general',
  model text,
  time_range_key text,
  range_start timestamptz,
  range_end timestamptz,
  status text not null default 'SUCCESS' check (
    status in ('SUCCESS', 'RATE_LIMITED', 'ERROR', 'VALIDATION_ERROR')
  ),
  prompt_tokens integer,
  completion_tokens integer,
  latency_ms integer,
  error_code text,
  context_summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.market_price_references (
  id uuid primary key default gen_random_uuid(),
  crop_type text not null,
  region text,
  district text,
  market_name text,
  currency text not null default 'RWF',
  price_min_per_kg numeric(12,2) not null,
  price_max_per_kg numeric(12,2) not null,
  price_avg_per_kg numeric(12,2),
  source text not null,
  is_verified boolean not null default false,
  observed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 3. Indexes
-- ---------------------------------------------------------------------
create index if not exists idx_ai_conversations_user_recent
  on public.ai_conversations (user_id, last_message_at desc);
create index if not exists idx_ai_conversations_user_facility
  on public.ai_conversations (user_id, facility_id);
create index if not exists idx_ai_messages_conv_created
  on public.ai_messages (conversation_id, created_at asc);
create index if not exists idx_ai_messages_user_created
  on public.ai_messages (user_id, created_at desc);
create index if not exists idx_ai_recommendations_user_status
  on public.ai_recommendations (user_id, status, created_at desc);
create index if not exists idx_ai_recommendations_facility_batch
  on public.ai_recommendations (facility_id, batch_id, created_at desc);
create index if not exists idx_ai_analysis_logs_user_created
  on public.ai_analysis_logs (user_id, created_at desc);
create index if not exists idx_market_price_references_crop_observed
  on public.market_price_references (lower(crop_type), observed_at desc);

-- ---------------------------------------------------------------------
-- 4. Functions & Triggers
-- ---------------------------------------------------------------------
create or replace function public.ai_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.ai_touch_conversation_on_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.ai_conversations
     set last_message_at = new.created_at,
         updated_at = now()
   where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists trg_ai_conversations_updated on public.ai_conversations;
create trigger trg_ai_conversations_updated
  before update on public.ai_conversations
  for each row execute function public.ai_set_updated_at();

drop trigger if exists trg_ai_recommendations_updated on public.ai_recommendations;
create trigger trg_ai_recommendations_updated
  before update on public.ai_recommendations
  for each row execute function public.ai_set_updated_at();

drop trigger if exists trg_ai_message_touch_conversation on public.ai_messages;
create trigger trg_ai_message_touch_conversation
  after insert on public.ai_messages
  for each row execute function public.ai_touch_conversation_on_message();

revoke all on function public.ai_set_updated_at() from public, anon, authenticated;
revoke all on function public.ai_touch_conversation_on_message() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. Row Level Security
-- ---------------------------------------------------------------------
alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_recommendations enable row level security;
alter table public.ai_analysis_logs enable row level security;
alter table public.market_price_references enable row level security;

-- ai_conversations: strict owner isolation + facility/batch membership validation
drop policy if exists "Users can view their own AI conversations" on public.ai_conversations;
create policy "Users can view their own AI conversations"
  on public.ai_conversations for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users can create their own AI conversations" on public.ai_conversations;
create policy "Users can create their own AI conversations"
  on public.ai_conversations for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (facility_id is null or public.is_current_user_facility_member(facility_id))
    and (
      batch_id is null
      or exists (
        select 1
        from public.storage_batches sb
        where sb.id = batch_id
          and public.is_current_user_facility_member(sb.facility_id)
      )
    )
  );

drop policy if exists "Users can update their own AI conversations" on public.ai_conversations;
create policy "Users can update their own AI conversations"
  on public.ai_conversations for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (facility_id is null or public.is_current_user_facility_member(facility_id))
    and (
      batch_id is null
      or exists (
        select 1
        from public.storage_batches sb
        where sb.id = batch_id
          and public.is_current_user_facility_member(sb.facility_id)
      )
    )
  );

drop policy if exists "Users can delete their own AI conversations" on public.ai_conversations;
create policy "Users can delete their own AI conversations"
  on public.ai_conversations for delete to authenticated
  using (user_id = (select auth.uid()));

-- ai_messages: strict owner isolation & conversation ownership check
drop policy if exists "Users can view their own AI messages" on public.ai_messages;
create policy "Users can view their own AI messages"
  on public.ai_messages for select to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.ai_conversations c
      where c.id = conversation_id
        and c.user_id = (select auth.uid())
    )
  );

drop policy if exists "Users can insert their own AI messages" on public.ai_messages;
create policy "Users can insert their own AI messages"
  on public.ai_messages for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.ai_conversations c
      where c.id = conversation_id
        and c.user_id = (select auth.uid())
    )
  );

drop policy if exists "Users can delete their own AI messages" on public.ai_messages;
create policy "Users can delete their own AI messages"
  on public.ai_messages for delete to authenticated
  using (user_id = (select auth.uid()));

-- ai_recommendations: strict user isolation + authorized facility/batch check
drop policy if exists "Users can view their own AI recommendations" on public.ai_recommendations;
create policy "Users can view their own AI recommendations"
  on public.ai_recommendations for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users can create their own AI recommendations" on public.ai_recommendations;
create policy "Users can create their own AI recommendations"
  on public.ai_recommendations for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (facility_id is null or public.is_current_user_facility_member(facility_id))
    and (
      batch_id is null
      or exists (
        select 1
        from public.storage_batches sb
        where sb.id = batch_id
          and public.is_current_user_facility_member(sb.facility_id)
      )
    )
  );

drop policy if exists "Users can update their own AI recommendations" on public.ai_recommendations;
create policy "Users can update their own AI recommendations"
  on public.ai_recommendations for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (facility_id is null or public.is_current_user_facility_member(facility_id))
    and (
      batch_id is null
      or exists (
        select 1
        from public.storage_batches sb
        where sb.id = batch_id
          and public.is_current_user_facility_member(sb.facility_id)
      )
    )
  );

drop policy if exists "Users can delete their own AI recommendations" on public.ai_recommendations;
create policy "Users can delete their own AI recommendations"
  on public.ai_recommendations for delete to authenticated
  using (user_id = (select auth.uid()));

-- ai_analysis_logs: users can read and append their own audit logs; cannot update or delete
drop policy if exists "Users can view their own AI analysis logs" on public.ai_analysis_logs;
create policy "Users can view their own AI analysis logs"
  on public.ai_analysis_logs for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users can insert their own AI analysis logs" on public.ai_analysis_logs;
create policy "Users can insert their own AI analysis logs"
  on public.ai_analysis_logs for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (facility_id is null or public.is_current_user_facility_member(facility_id))
  );

-- market_price_references: read-only for authenticated users (no fake rows inserted)
drop policy if exists "Authenticated users can view market price references" on public.market_price_references;
create policy "Authenticated users can view market price references"
  on public.market_price_references for select to authenticated
  using (true);

-- ---------------------------------------------------------------------
-- 6. Table Privileges
-- ---------------------------------------------------------------------
revoke all on public.ai_conversations from anon;
revoke all on public.ai_messages from anon;
revoke all on public.ai_recommendations from anon;
revoke all on public.ai_analysis_logs from anon;
revoke all on public.market_price_references from anon;

grant select, insert, update, delete on public.ai_conversations to authenticated;
grant select, insert, delete on public.ai_messages to authenticated;
grant select, insert, update, delete on public.ai_recommendations to authenticated;
grant select, insert on public.ai_analysis_logs to authenticated;
grant select on public.market_price_references to authenticated;

grant all on public.ai_conversations to service_role;
grant all on public.ai_messages to service_role;
grant all on public.ai_recommendations to service_role;
grant all on public.ai_analysis_logs to service_role;
grant all on public.market_price_references to service_role;

commit;
