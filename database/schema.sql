-- Pocket Plans / Siliguri MVP schema (Supabase PostgreSQL)
-- Apply only after reviewing RLS policies for the intended app deployment.

create extension if not exists pgcrypto;

create type place_status as enum ('research_candidate', 'needs_exact_place_lookup', 'active', 'inactive');
create type price_status as enum ('unverified', 'community_reported', 'verified', 'expired');
create type submission_status as enum ('pending', 'reviewing', 'approved', 'rejected');

create table if not exists public.places (
  id text primary key,
  name text not null,
  kind text not null,
  category text not null,
  address text,
  locality text,
  -- Populate coordinates only from a trusted geocoder or on-site verification.
  location geography(point, 4326),
  moods text[] not null default '{}',
  place_status place_status not null default 'research_candidate',
  source_type text,
  source_ref text,
  source_url text,
  source_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_verified_at timestamptz
);

create index if not exists places_location_gix on public.places using gist (location);
create index if not exists places_moods_gin on public.places using gin (moods);
create index if not exists places_locality_idx on public.places (locality);
create index if not exists places_status_idx on public.places (place_status);

-- Prices are observations, not permanent properties of a venue. Each row states
-- what the price covers and who/what source reported it.
create table if not exists public.price_observations (
  id uuid primary key default gen_random_uuid(),
  place_id text not null references public.places(id) on delete cascade,
  cost_min_inr numeric(8,2),
  cost_max_inr numeric(8,2),
  cost_unit text not null default 'per_person',
  cost_covers text not null,
  price_status price_status not null default 'unverified',
  source_type text not null,
  source_url text,
  source_note text,
  observed_at timestamptz,
  verified_by text,
  last_verified_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  constraint price_range_valid check (
    (cost_min_inr is null and cost_max_inr is null)
    or (cost_min_inr >= 0 and cost_max_inr >= cost_min_inr)
  )
);

create index if not exists price_observations_place_idx on public.price_observations (place_id, observed_at desc);
create index if not exists price_observations_status_idx on public.price_observations (price_status, expires_at);

-- Community corrections are queued for moderation; they never auto-verify prices.
create table if not exists public.place_submissions (
  id uuid primary key default gen_random_uuid(),
  place_id text references public.places(id) on delete set null,
  submitter_alias text,
  submission_type text not null check (submission_type in ('new_place', 'price_update', 'address_correction', 'hours_update', 'other')),
  payload jsonb not null,
  status submission_status not null default 'pending',
  moderation_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by text
);

create index if not exists place_submissions_status_idx on public.place_submissions (status, created_at desc);

-- RLS is intentionally not enabled here because policies depend on your app's
-- auth/moderation design. Enable it before public deployment and add policies.
