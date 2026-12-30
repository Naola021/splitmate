-- SplitMate Supabase Postgres Schema
-- Run this once in your Supabase Dashboard -> SQL Editor

create table if not exists public.sm_meta (
  id integer primary key default 1,
  version integer not null default 2,
  revision integer not null default 1
);

create table if not exists public.sm_users (
  id text primary key,
  name text not null,
  short_name text not null,
  email text unique not null,
  phone text not null default '',
  cbe_account text not null default '',
  telebirr_account text not null default '',
  password_hash text not null,
  role text not null default 'user',
  status text not null default 'active',
  avatar_color text not null default '#0F766E',
  created_at timestamptz not null default now()
);

create table if not exists public.sm_groups (
  id text primary key,
  name text not null,
  description text not null default '',
  category text not null default 'general',
  invite_code text unique not null,
  creator_id text not null,
  member_ids jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.sm_expenses (
  id text primary key,
  group_id text not null references public.sm_groups(id) on delete cascade,
  description text not null,
  amount numeric(12, 2) not null,
  category text not null default 'other',
  payer_id text not null,
  created_by text not null,
  date text not null,
  split_type text not null default 'equal',
  participants jsonb not null default '[]'::jsonb,
  shares jsonb not null default '{}'::jsonb,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create table if not exists public.sm_repayments (
  id text primary key,
  group_id text not null references public.sm_groups(id) on delete cascade,
  from_user_id text not null,
  to_user_id text not null,
  amount numeric(12, 2) not null,
  date text not null,
  note text not null default '',
  recorded_by text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.sm_notifications (
  id text primary key,
  recipient_id text not null,
  actor_id text,
  group_id text,
  type text not null default 'expense',
  title text not null,
  message text not null,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

-- Enable Row Level Security (Vercel Serverless Functions use SUPABASE_SERVICE_ROLE_KEY)
alter table public.sm_meta enable row level security;
alter table public.sm_users enable row level security;
alter table public.sm_groups enable row level security;
alter table public.sm_expenses enable row level security;
alter table public.sm_repayments enable row level security;
alter table public.sm_notifications enable row level security;
