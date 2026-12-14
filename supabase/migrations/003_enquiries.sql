-- =====================================================================
-- Aditya Garment ERP — Migration 003: Enquiries (Module 1, PDF Page 4)
--   • Enquiry channels: email, website, WhatsApp, phone, referral, trade fair, manual entry
--   • Auto enquiry number, enquiry date, owner/salesperson, priority
--   • Product category, garment type, fabric, expected qty, size/color details,
--     target price, currency, required delivery date
--   • Tech pack, reference images, specification files, buyer attachments
--   • Pipeline: New → Contacted → Requirement Received → Costing → Quotation Sent
--               → Negotiation → Won / Lost  (+ lost reason)
-- Supabase SQL Editor mein poora paste karke "Run" karo.
-- =====================================================================

-- ---------- 0. Profiles: sab logged-in users ek-dusre ka naam dekh sakein ----------
-- (Enquiry ka "Owner / salesperson" naam dikhane ke liye zaroori.
--  Profile badalna abhi bhi sirf Super Admin kar sakta hai.)
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (public.current_role_code() is not null);

-- ---------- 1. ENQUIRIES ----------
create table if not exists public.enquiries (
  id                      uuid primary key default gen_random_uuid(),
  enquiry_no              text unique,                       -- ENQ-2026-0001 (trigger bharega)
  enquiry_date            date not null default current_date,
  buyer_id                uuid not null references public.buyers(id),
  contact_id              uuid references public.buyer_contacts(id) on delete set null,
  source                  text not null,
  owner_id                uuid not null references public.profiles(id) default auth.uid(),
  priority                text not null default 'medium',
  -- requirement
  product_category        text,
  garment_type            text,
  fabric                  text,
  expected_qty            integer,
  size_color_details      text,
  target_price            numeric(12,2),
  currency                text not null default 'USD',
  required_delivery_date  date,
  -- pipeline
  status                  text not null default 'new',
  lost_reason             text,
  created_by              uuid references public.profiles(id) default auth.uid(),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),

  constraint enquiries_source_chk   check (source in ('email','website','whatsapp','phone','referral','trade_fair','manual')),
  constraint enquiries_priority_chk check (priority in ('high','medium','low')),
  constraint enquiries_status_chk   check (status in ('new','contacted','requirement_received','costing',
                                                      'quotation_sent','negotiation','won','lost')),
  constraint enquiries_lost_reason_chk check (status <> 'lost' or coalesce(trim(lost_reason), '') <> ''),
  constraint enquiries_qty_chk      check (expected_qty is null or expected_qty > 0),
  constraint enquiries_price_chk    check (target_price is null or target_price >= 0)
);

create index if not exists enquiries_buyer_idx  on public.enquiries (buyer_id);
create index if not exists enquiries_owner_idx  on public.enquiries (owner_id);
create index if not exists enquiries_status_idx on public.enquiries (status);
create index if not exists enquiries_date_idx   on public.enquiries (enquiry_date desc);

drop trigger if exists enquiries_set_updated_at on public.enquiries;
create trigger enquiries_set_updated_at
  before update on public.enquiries
  for each row execute function public.set_updated_at();

-- ---------- 2. AUTO ENQUIRY NUMBER: ENQ-<saal>-0001 (har saal 0001 se) ----------
create table if not exists public.enquiry_counters (
  year     integer primary key,
  last_no  integer not null default 0
);
alter table public.enquiry_counters enable row level security;   -- koi policy nahi = app se direct access nahi

create or replace function public.set_enquiry_no()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_year integer := extract(year from coalesce(new.enquiry_date, current_date))::int;
  v_no   integer;
begin
  insert into public.enquiry_counters as c (year, last_no) values (v_year, 1)
  on conflict (year) do update set last_no = c.last_no + 1
  returning last_no into v_no;
  new.enquiry_no := 'ENQ-' || v_year || '-' || lpad(v_no::text, 4, '0');
  return new;
end $$;

drop trigger if exists enquiries_set_no on public.enquiries;
create trigger enquiries_set_no
  before insert on public.enquiries
  for each row execute function public.set_enquiry_no();

-- Number badla na ja sake
create or replace function public.lock_enquiry_no()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.enquiry_no := old.enquiry_no;
  if new.status <> 'lost' then new.lost_reason := null; end if;
  return new;
end $$;

drop trigger if exists enquiries_lock_no on public.enquiries;
create trigger enquiries_lock_no
  before update on public.enquiries
  for each row execute function public.lock_enquiry_no();

-- ---------- 3. STATUS HISTORY (ageing / reports ke liye) ----------
create table if not exists public.enquiry_status_history (
  id           bigint generated always as identity primary key,
  enquiry_id   uuid not null references public.enquiries(id) on delete cascade,
  from_status  text,
  to_status    text not null,
  changed_by   uuid references public.profiles(id),
  changed_at   timestamptz not null default now()
);
create index if not exists enquiry_status_history_enq_idx on public.enquiry_status_history (enquiry_id, changed_at);

create or replace function public.log_enquiry_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.enquiry_status_history (enquiry_id, from_status, to_status, changed_by)
    values (new.id, null, new.status, auth.uid());
  elsif new.status is distinct from old.status then
    insert into public.enquiry_status_history (enquiry_id, from_status, to_status, changed_by)
    values (new.id, old.status, new.status, auth.uid());
  end if;
  return new;
end $$;

drop trigger if exists enquiries_log_status on public.enquiries;
create trigger enquiries_log_status
  after insert or update of status on public.enquiries
  for each row execute function public.log_enquiry_status();

-- ---------- 4. ATTACHMENTS (tech pack, images, spec files) ----------
create table if not exists public.enquiry_attachments (
  id           uuid primary key default gen_random_uuid(),
  enquiry_id   uuid not null references public.enquiries(id) on delete cascade,
  category     text not null default 'other',
  file_name    text not null,
  file_path    text not null unique,          -- storage path: <enquiry_id>/<uuid>-<file name>
  mime_type    text,
  size_bytes   bigint,
  uploaded_by  uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now(),
  constraint enquiry_attachments_category_chk check (category in ('tech_pack','reference_image','specification','buyer_attachment','other'))
);
create index if not exists enquiry_attachments_enq_idx on public.enquiry_attachments (enquiry_id);

-- ---------- 5. RLS ----------
-- Dekh sakte hain: Super Admin, Director, Sales Manager, Merchandiser
-- Add / Edit:      Super Admin, Director, Sales Manager
-- Delete:          koi nahi (enquiry ko "Lost" karte hain, delete nahi)
alter table public.enquiries              enable row level security;
alter table public.enquiry_status_history enable row level security;
alter table public.enquiry_attachments    enable row level security;

drop policy if exists enquiries_select on public.enquiries;
create policy enquiries_select on public.enquiries for select to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager','merchandiser']));

drop policy if exists enquiries_insert on public.enquiries;
create policy enquiries_insert on public.enquiries for insert to authenticated
  with check (public.has_any_role(array['super_admin','director','sales_manager']));

drop policy if exists enquiries_update on public.enquiries;
create policy enquiries_update on public.enquiries for update to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager']))
  with check (public.has_any_role(array['super_admin','director','sales_manager']));

drop policy if exists enquiry_status_history_select on public.enquiry_status_history;
create policy enquiry_status_history_select on public.enquiry_status_history for select to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager','merchandiser']));

drop policy if exists enquiry_attachments_select on public.enquiry_attachments;
create policy enquiry_attachments_select on public.enquiry_attachments for select to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager','merchandiser']));

drop policy if exists enquiry_attachments_insert on public.enquiry_attachments;
create policy enquiry_attachments_insert on public.enquiry_attachments for insert to authenticated
  with check (public.has_any_role(array['super_admin','director','sales_manager']));

drop policy if exists enquiry_attachments_delete on public.enquiry_attachments;
create policy enquiry_attachments_delete on public.enquiry_attachments for delete to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager']));

-- ---------- 6. STORAGE BUCKET: enquiry-files (private, 20 MB per file) ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('enquiry-files', 'enquiry-files', false, 20971520)
on conflict (id) do nothing;

drop policy if exists enquiry_files_select on storage.objects;
create policy enquiry_files_select on storage.objects for select to authenticated
  using (bucket_id = 'enquiry-files'
         and public.has_any_role(array['super_admin','director','sales_manager','merchandiser']));

drop policy if exists enquiry_files_insert on storage.objects;
create policy enquiry_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'enquiry-files'
              and public.has_any_role(array['super_admin','director','sales_manager']));

drop policy if exists enquiry_files_delete on storage.objects;
create policy enquiry_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'enquiry-files'
         and public.has_any_role(array['super_admin','director','sales_manager']));
