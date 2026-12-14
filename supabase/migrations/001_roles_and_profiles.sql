-- =====================================================================
-- Aditya Garment ERP — Migration 001: roles + profiles (users)
-- Supabase SQL Editor mein poora paste karke "Run" karo.
-- =====================================================================

-- ---------- 1. ROLES ----------
create table if not exists public.roles (
  id          smallint generated always as identity primary key,
  code        text not null unique,
  name        text not null,
  description text,
  created_at  timestamptz not null default now()
);

insert into public.roles (code, name, description) values
  ('super_admin',        'Super Admin',        'System configuration, all modules, users and permissions.'),
  ('director',           'Director / Owner',   'Company-wide MIS, approvals and authorized records.'),
  ('sales_manager',      'Sales Manager',      'CRM, enquiries, quotations and buyer contacts.'),
  ('merchandiser',       'Merchandiser',       'Buyer orders, sampling, approvals, T&A and communication.'),
  ('sampling_team',      'Sampling Team',      'Sample requests, development, measurements and sample status.'),
  ('purchase_manager',   'Purchase Manager',   'PR, RFQ, vendor quotations, PO and supplier performance.'),
  ('store_manager',      'Store Manager',      'GRN, stock, lot/roll tracking, issue, return and transfer.'),
  ('ppc_manager',        'PPC Manager',        'Capacity, planning, line loading, schedules and production status.'),
  ('cutting_supervisor', 'Cutting Supervisor', 'Cut plans, roll issue, bundles and cutting output.'),
  ('production_manager', 'Production Manager', 'Sewing, finishing, targets, WIP and output.'),
  ('qc_manager',         'QC Manager',         'Inspection, defects, rework, CAPA and quality release.'),
  ('packing_team',       'Packing Team',       'FG packing, carton details, barcode and packing list.'),
  ('export_manager',     'Export Manager',     'Shipment booking, export documents and dispatch.'),
  ('accounts_manager',   'Accounts Manager',   'Invoices, receipts, payables, receivables and finance reports.'),
  ('hr_manager',         'HR Manager',         'Employee records, attendance, leave and payroll inputs.')
on conflict (code) do nothing;

-- ---------- 2. PROFILES (aapki "users" table) ----------
-- Password yahan NAHI hai — woh Supabase ki auth.users table mein hashed rehta hai.
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null,
  username    text not null,
  email       text not null,
  phone       text,
  role_id     smallint not null references public.roles(id),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create unique index if not exists profiles_username_key on public.profiles (lower(username));
create unique index if not exists profiles_email_key    on public.profiles (lower(email));
create index        if not exists profiles_role_id_idx  on public.profiles (role_id);

-- updated_at apne aap update ho
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------- 3. HELPER FUNCTIONS ----------
-- Logged-in user ka role code (RLS policies mein kaam aayega)
create or replace function public.current_role_code()
returns text language sql stable security definer set search_path = '' as $$
  select r.code
  from public.profiles p
  join public.roles r on r.id = p.role_id
  where p.id = auth.uid() and p.is_active
$$;

create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.current_role_code() = 'super_admin', false)
$$;

-- Username se login: username dekar email milta hai (sirf active users ka)
create or replace function public.get_email_by_username(p_username text)
returns text language sql stable security definer set search_path = '' as $$
  select email from public.profiles
  where lower(username) = lower(trim(p_username)) and is_active
  limit 1
$$;

revoke all on function public.current_role_code()           from public, anon;
revoke all on function public.is_super_admin()              from public, anon;
revoke all on function public.get_email_by_username(text)   from public;
grant execute on function public.current_role_code()         to authenticated;
grant execute on function public.is_super_admin()            to authenticated;
grant execute on function public.get_email_by_username(text) to anon, authenticated;

-- ---------- 4. RLS ----------
alter table public.roles    enable row level security;
alter table public.profiles enable row level security;

-- Roles: har logged-in user padh sake; badal sirf super admin sake
drop policy if exists roles_select on public.roles;
create policy roles_select on public.roles
  for select to authenticated using (true);

drop policy if exists roles_admin_write on public.roles;
create policy roles_admin_write on public.roles
  for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

-- Profiles: user apni profile dekhe; super admin aur director sabki
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.current_role_code() in ('super_admin', 'director'));

-- Profile banana / badalna / delete: sirf super admin
drop policy if exists profiles_admin_insert on public.profiles;
create policy profiles_admin_insert on public.profiles
  for insert to authenticated with check (public.is_super_admin());

drop policy if exists profiles_admin_update on public.profiles;
create policy profiles_admin_update on public.profiles
  for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists profiles_admin_delete on public.profiles;
create policy profiles_admin_delete on public.profiles
  for delete to authenticated using (public.is_super_admin());
