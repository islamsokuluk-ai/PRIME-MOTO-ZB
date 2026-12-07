-- PRIME MOTO CRM: Supabase-only schema additions
-- Run in Supabase SQL Editor. Existing crm_records and shops are preserved.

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

-- Public/private bucket for CRM product photos.
-- Public read is convenient for an existing CRM; restrict writes to authenticated owners.
insert into storage.buckets (id, name, public)
values ('prime-moto-photos', 'prime-moto-photos', true)
on conflict (id) do update set public = excluded.public;

alter table public.crm_records enable row level security;

-- Helper functions are defensive: existing installations keep all prior records.
do $$
begin
  if not exists (select 1 from pg_proc where proname = 'is_shop_member') then
    execute $f$
      create or replace function public.is_shop_member(target_shop uuid)
      returns boolean language sql stable security definer set search_path = public
      as $b$ select exists (
        select 1 from public.shop_members m
        where m.shop_id = target_shop and m.user_id = auth.uid()
      ); $b$
    $f$;
  end;
end $$;

do $$
begin
  if not exists (select 1 from pg_proc where proname = 'is_shop_admin') then
    execute $f$
      create or replace function public.is_shop_admin(target_shop uuid)
      returns boolean language sql stable security definer set search_path = public
      as $b$ select exists (
        select 1 from public.shop_members m
        where m.shop_id = target_shop and m.user_id = auth.uid()
          and m.role in ('owner', 'admin')
      ); $b$
    $f$;
  end;
end $$;

create or replace function public.crm_touch_updated_at()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  new.updated_at := greatest(now(), coalesce(old.updated_at, '-infinity'::timestamptz));
  return new;
end;
$$;

drop trigger if exists crm_records_touch on public.crm_records;
create trigger crm_records_touch
before update on public.crm_records
for each row execute function public.crm_touch_updated_at();
