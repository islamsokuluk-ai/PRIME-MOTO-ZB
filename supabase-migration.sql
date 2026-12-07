-- PRIME MOTO CRM: Supabase schema additions
-- Run in Supabase SQL Editor. Existing crm_records, shops and business records are preserved.

create table if not exists public.crm_records (
  shop_id uuid not null references public.shops(id) on delete cascade,
  record_type text not null,
  record_id text not null,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (shop_id, record_type, record_id)
);

create index if not exists crm_records_shop_type_updated_idx
  on public.crm_records(shop_id, record_type, updated_at desc);

-- Keep membership helpers available for RLS policies. These are safe to re-run.
create or replace function public.is_shop_member(target_shop uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.shop_members m
    where m.shop_id = target_shop and m.user_id = auth.uid()
  );
$$;

create or replace function public.is_shop_admin(target_shop uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.shop_members m
    where m.shop_id = target_shop and m.user_id = auth.uid()
      and m.role in ('owner', 'admin')
  );
$$;

alter table public.crm_records enable row level security;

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

create or replace function public.crm_touch_updated_at()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists crm_records_touch on public.crm_records;
create trigger crm_records_touch
before update on public.crm_records
for each row execute function public.crm_touch_updated_at();

-- Create the product-photo bucket without removing or altering other buckets.
insert into storage.buckets (id, name, public)
values ('prime-moto-photos', 'prime-moto-photos', true)
on conflict (id) do nothing;
