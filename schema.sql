-- PRIME MOTO CRM 2.0 — Supabase foundation
-- Execute only after creating a Supabase project and reviewing the setup guide.
create extension if not exists pgcrypto;

create table if not exists public.shops (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.shop_members (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'seller')),
  created_at timestamptz not null default now(),
  unique (shop_id, user_id)
);

create table if not exists public.crm_records (
  shop_id uuid not null references public.shops(id) on delete cascade,
  record_type text not null check (record_type in ('products','sales','expenses','returns','employees','settings')),
  record_id text not null,
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (shop_id, record_type, record_id)
);

create index if not exists crm_records_shop_type_idx on public.crm_records(shop_id, record_type);

create or replace function public.is_shop_member(target_shop uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.shop_members m
    where m.shop_id = target_shop and m.user_id = auth.uid()
  );
$$;

create or replace function public.is_shop_admin(target_shop uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.shop_members m
    where m.shop_id = target_shop and m.user_id = auth.uid()
      and m.role in ('owner', 'admin')
  );
$$;

alter table public.shops enable row level security;
alter table public.shop_members enable row level security;
alter table public.crm_records enable row level security;

drop policy if exists "members can read their shops" on public.shops;
create policy "members can read their shops" on public.shops
for select to authenticated using (public.is_shop_member(id));

drop policy if exists "members can read shop membership" on public.shop_members;
create policy "members can read shop membership" on public.shop_members
for select to authenticated using (public.is_shop_member(shop_id));

drop policy if exists "members can read crm records" on public.crm_records;
create policy "members can read crm records" on public.crm_records
for select to authenticated using (public.is_shop_member(shop_id));

drop policy if exists "members can insert crm records" on public.crm_records;
create policy "members can insert crm records" on public.crm_records
for insert to authenticated with check (
  public.is_shop_member(shop_id)
  and (record_type = 'sales' or public.is_shop_admin(shop_id))
);

drop policy if exists "admins can update crm records" on public.crm_records;
create policy "admins can update crm records" on public.crm_records
for update to authenticated using (public.is_shop_admin(shop_id))
with check (public.is_shop_admin(shop_id));

drop policy if exists "admins can delete crm records" on public.crm_records;
create policy "admins can delete crm records" on public.crm_records
for delete to authenticated using (public.is_shop_admin(shop_id));

-- Create the first shop and its owner membership manually in the Supabase SQL Editor.
-- Never put a service_role key in the browser or in this repository.
