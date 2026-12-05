-- ============================================================
-- PRIME MOTO — облачное хранилище. Выполнить ОДИН раз:
-- Supabase → SQL Editor → New query → вставить всё → Run
-- ============================================================

create table if not exists public.pm_records (
  user_id    uuid   not null default auth.uid() references auth.users(id) on delete cascade,
  kind       text   not null,                 -- product | sale | expense
  id         text   not null,
  data       jsonb,
  deleted    boolean not null default false,
  updated_at bigint  not null default 0,
  primary key (user_id, kind, id)
);

create index if not exists pm_records_sync_idx on public.pm_records (user_id, updated_at);

-- Время изменения ставит СЕРВЕР (не телефон) — так синхронизация не зависит от часов устройств
create or replace function public.pm_set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  return new;
end $$;

drop trigger if exists pm_records_updated on public.pm_records;
create trigger pm_records_updated
  before insert or update on public.pm_records
  for each row execute function public.pm_set_updated_at();

-- Защита: каждый пользователь видит и меняет ТОЛЬКО свои записи
alter table public.pm_records enable row level security;

drop policy if exists "pm_own_rows" on public.pm_records;
create policy "pm_own_rows" on public.pm_records
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Права: только для вошедших пользователей (анонимам доступа нет)
revoke all on public.pm_records from anon;
grant select, insert, update, delete on public.pm_records to authenticated;
