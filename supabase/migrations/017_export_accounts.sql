-- =====================================================================
-- Export Garment ERP — Migration 017: Export Documentation & Shipment (Module 14) + Accounts & Finance (Module 15)
-- PDF Page 8–9, Module 14 – Export Documentation & Shipment:
--   • Commercial Invoice and Proforma Invoice • Packing List and buyer PO reference
--   • Shipping instructions and forwarder coordination • Shipping Bill reference/status and supporting document tracking
--   • Certificate of Origin and inspection certificate where required • Bill of Lading / Air Waybill reference and document status
--   • E-way Bill and GST/LUT export references where applicable • Shipment booking, forwarder, shipping line and container details
--   • Container number, seal number, port of loading/discharge • ETD, ETA, dispatch date, shipment status and partial shipment tracking
--   • Document checklist, submission status and discrepancy tracking
--   Note: ICEGATE / DGFT / customs / carrier integrations depend on access & APIs — yahan sirf preparation + tracking (statutory filing alag scope)
-- PDF Page 9, Module 15 – Accounts & Finance:
--   • Buyer invoice and order-wise billing • Advance, milestone and balance payment tracking
--   • Receipt entry, bank reference and currency • Payment due dates, ageing and reminder workflow
--   • Buyer-wise outstanding and receivable reports • Vendor bills, purchase expenses and payment status
--   • Freight, packing, production and other order-linked expenses • Exchange rate entry and foreign currency receivable tracking
--   • Export realization tracking and supporting reference • Estimated vs actual order cost and profitability
--   Note: ledger / tax filing company ke accounting system (Tally etc.) + CA process mein — yahan order-level visibility
-- PDF Module 20: approval hierarchy for … shipment release → approval_matrix 'shipment_release'
-- Pehle 001–016 chal chuke hone chahiye. Dobara chalana safe hai.
-- =====================================================================

-- =====================================================================
-- PART A — EXCHANGE RATES
-- =====================================================================
create table if not exists public.currency_rates (
  rate_date  date not null,
  currency   text not null,
  rate_inr   numeric(12,4) not null,      -- 1 currency = X INR
  source     text,
  created_by uuid references public.profiles(id) default auth.uid(),
  primary key (rate_date, currency),
  constraint currency_rates_chk check (rate_inr > 0)
);
create or replace function public.inr_rate(p_currency text, p_date date default current_date)
returns numeric language sql stable security definer set search_path = '' as $$
  select case when coalesce(p_currency, 'INR') = 'INR' then 1
              else (select rate_inr from public.currency_rates where currency = p_currency and rate_date <= coalesce(p_date, current_date) order by rate_date desc limit 1) end;
$$;
grant execute on function public.inr_rate(text, date) to authenticated;

-- =====================================================================
-- PART B — SHIPMENTS (Module 14)
-- =====================================================================
create table if not exists public.shipments (
  id                   uuid primary key default gen_random_uuid(),
  shipment_no          text unique,
  buyer_id             uuid not null references public.buyers(id),
  mode                 text not null default 'sea',        -- sea / air / road / courier
  incoterm             text,
  status               text not null default 'planning',   -- planning → booked → ready → released → dispatched → on_board → arrived → delivered / cancelled
  release_status       text,                               -- pending / approved / rejected
  release_note         text,
  released_by          uuid references public.profiles(id),
  released_at          timestamptz,
  forwarder            text,
  forwarder_contact    text,
  shipping_line        text,
  booking_no           text,
  booking_date         date,
  vessel_flight        text,
  voyage               text,
  container_type       text,                               -- 20' / 40' / 40'HC / LCL / truck
  container_no         text,
  seal_no              text,
  vehicle_no           text,
  port_loading         text,
  port_discharge       text,
  final_destination    text,
  cutoff_date          date,
  etd                  date,
  eta                  date,
  dispatch_date        date,
  on_board_date        date,
  delivered_date       date,
  shipping_bill_no     text,
  shipping_bill_date   date,
  shipping_bill_status text,                               -- not filed / filed / let export order / closed
  bl_awb_no            text,
  bl_awb_date          date,
  eway_bill_no         text,
  lut_ref              text,
  coo_no               text,
  inspection_cert_ref  text,
  shipping_instructions text,
  remarks              text,
  delay_alerted_on     date,
  created_by           uuid references public.profiles(id) default auth.uid(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint shipments_mode_chk check (mode in ('sea','air','road','courier')),
  constraint shipments_status_chk check (status in ('planning','booked','ready','released','dispatched','on_board','arrived','delivered','cancelled')),
  constraint shipments_release_chk check (release_status is null or release_status in ('pending','approved','rejected'))
);
create index if not exists shipments_buyer_idx on public.shipments (buyer_id, etd);

do $$ begin
  alter table public.cartons add constraint cartons_shipment_fk foreign key (shipment_id) references public.shipments(id) on delete set null;
exception when duplicate_object then null; end $$;
create index if not exists cartons_shipment_idx on public.cartons (shipment_id);

create table if not exists public.shipment_documents (
  id           uuid primary key default gen_random_uuid(),
  shipment_id  uuid not null references public.shipments(id) on delete cascade,
  doc_type     text not null,
  label        text not null,
  required     boolean not null default true,
  status       text not null default 'pending',   -- pending / prepared / submitted / approved / discrepancy / na
  ref_no       text,
  doc_date     date,
  discrepancy  text,
  remarks      text,
  sort_order   integer not null default 0,
  updated_by   uuid references public.profiles(id),
  updated_at   timestamptz not null default now(),
  unique (shipment_id, doc_type),
  constraint shipment_documents_status_chk check (status in ('pending','prepared','submitted','approved','discrepancy','na'))
);

create table if not exists public.shipment_events (
  id           bigint generated always as identity primary key,
  shipment_id  uuid not null references public.shipments(id) on delete cascade,
  event        text not null,
  note         text,
  created_by   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now()
);

-- Create shipment + document checklist (export vs domestic)
create or replace function public.create_shipment(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; b public.buyers; v_mode text := coalesce(nullif(p->>'mode',''), 'sea'); v_export boolean;
begin
  if not public.has_any_role(array['super_admin','director','export_manager','merchandiser']) then raise exception 'Only Export can create shipments'; end if;
  select * into b from public.buyers where id = (p->>'buyer_id')::uuid;
  if not found then raise exception 'Select the buyer'; end if;
  v_export := coalesce(lower(b.country), 'india') <> 'india';
  insert into public.shipments (shipment_no, buyer_id, mode, incoterm, port_loading, port_discharge, final_destination, etd, eta, forwarder, remarks)
  values (public.next_doc_no('shipment', 'SHP'), b.id, v_mode, nullif(trim(p->>'incoterm'),''), nullif(trim(p->>'port_loading'),''), nullif(trim(p->>'port_discharge'),''),
          coalesce(nullif(trim(p->>'final_destination'),''), b.country), nullif(p->>'etd','')::date, nullif(p->>'eta','')::date, nullif(trim(p->>'forwarder'),''), nullif(trim(p->>'remarks'),''))
  returning id into v_id;
  insert into public.shipment_documents (shipment_id, doc_type, label, required, sort_order)
  select v_id, d.t, d.l, d.r, d.o from (values
    ('commercial_invoice', 'Commercial invoice', true, 1),
    ('packing_list', 'Packing list', true, 2),
    ('shipping_instruction', 'Shipping instructions to forwarder', v_export, 3),
    ('shipping_bill', 'Shipping bill (customs)', v_export, 4),
    ('bl_awb', case when v_mode = 'air' then 'Air waybill' else 'Bill of lading' end, v_export and v_mode in ('sea','air'), 5),
    ('coo', 'Certificate of origin', false, 6),
    ('inspection_certificate', 'Inspection certificate', false, 7),
    ('lut', 'GST LUT / export reference', v_export, 8),
    ('eway_bill', 'E-way bill', not v_export or v_mode = 'road', 9),
    ('insurance', 'Insurance certificate', false, 10),
    ('buyer_docs', 'Buyer-specific documents', false, 11)
  ) d(t, l, r, o)
  on conflict do nothing;
  insert into public.shipment_events (shipment_id, event, note) values (v_id, 'created', b.legal_name || ' · ' || v_mode);
  return v_id;
end $$;
revoke all on function public.create_shipment(jsonb) from public, anon;
grant execute on function public.create_shipment(jsonb) to authenticated;

-- Shipment details update (released ke baad sirf tracking fields)
create or replace function public.shipments_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('app.shipment_workflow', true), '') = 'on' then new.updated_at := now(); return new; end if;
  if new.status is distinct from old.status or new.release_status is distinct from old.release_status or new.released_by is distinct from old.released_by
     or new.buyer_id is distinct from old.buyer_id or new.shipment_no is distinct from old.shipment_no then
    raise exception 'Use the shipment buttons to change status / release';
  end if;
  if old.status in ('dispatched','on_board','arrived','delivered','cancelled')
     and (new.mode, new.incoterm, new.port_loading, new.port_discharge, new.container_no, new.seal_no)
         is distinct from (old.mode, old.incoterm, old.port_loading, old.port_discharge, old.container_no, old.seal_no) then
    raise exception 'Shipment is dispatched — only tracking (ETA, BL/AWB, shipping bill, documents) can change';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists shipments_guard on public.shipments;
create trigger shipments_guard before update on public.shipments for each row execute function public.shipments_guard();

-- Cartons allocate / remove (partial shipment = kuch cartons is shipment mein, baaki agle mein)
create or replace function public.allocate_cartons(p_shipment uuid, p_cartons uuid[], p_remove boolean default false)
returns integer language plpgsql security definer set search_path = '' as $$
declare s public.shipments; n integer;
begin
  if not public.has_any_role(array['super_admin','director','export_manager','packing_team']) then raise exception 'Only Export / Packing can allocate cartons'; end if;
  select * into s from public.shipments where id = p_shipment for update;
  if not found then raise exception 'Shipment not found'; end if;
  if s.status not in ('planning','booked','ready') then raise exception 'Shipment is % — cartons cannot change', s.status; end if;
  if p_remove then
    update public.cartons set shipment_id = null, status = 'packed' where id = any (p_cartons) and shipment_id = p_shipment;
  else
    if exists (select 1 from public.cartons c join public.orders o on o.id = c.order_id where c.id = any (p_cartons) and o.buyer_id <> s.buyer_id) then
      raise exception 'Some cartons belong to another buyer';
    end if;
    update public.cartons set shipment_id = p_shipment, status = 'allocated' where id = any (p_cartons) and status = 'packed' and shipment_id is null;
  end if;
  get diagnostics n = row_count;
  perform set_config('app.shipment_workflow', 'on', true);
  update public.shipments set release_status = case when release_status = 'approved' then null else release_status end where id = p_shipment;
  perform set_config('app.shipment_workflow', 'off', true);
  insert into public.shipment_events (shipment_id, event, note) values (p_shipment, case when p_remove then 'cartons_removed' else 'cartons_added' end, n || ' carton(s)');
  return n;
end $$;
revoke all on function public.allocate_cartons(uuid, uuid[], boolean) from public, anon;
grant execute on function public.allocate_cartons(uuid, uuid[], boolean) to authenticated;

-- Cartons with order / buyer / style (Export ko orders table ka access nahi — isliye definer view)
create or replace view public.cartons_v as
  select c.*, o.order_no, o.buyer_id, o.buyer_po_no, st.style_no, st.buyer_style_no, st.description, st.sizes, b.legal_name as buyer_name
    from public.cartons c
    join public.orders o on o.id = c.order_id
    join public.buyers b on b.id = o.buyer_id
    join public.order_styles st on st.id = c.order_style_id
   where public.has_any_role(array['super_admin','director','export_manager','merchandiser','accounts_manager','packing_team','sales_manager','qc_manager','production_manager','store_manager']);
grant select on public.cartons_v to authenticated;

-- Shipment readiness (release se pehle)
create or replace function public.shipment_readiness(p_shipment uuid)
returns table (check_code text, label text, ok boolean, detail text)
language plpgsql stable security definer set search_path = '' as $$
declare v_ctn integer; v_pcs integer; v_missing text; v_docs integer; v_disc integer;
begin
  if not public.has_any_role(array['super_admin','director','export_manager','merchandiser','accounts_manager','packing_team','qc_manager']) then
    raise exception 'You do not have permission to do this';
  end if;
  select count(*), coalesce(sum(qty), 0) into v_ctn, v_pcs from public.cartons where shipment_id = p_shipment;
  return query select 'cartons'::text, 'Cartons allocated'::text, v_ctn > 0, v_ctn || ' cartons · ' || v_pcs || ' pcs';
  select string_agg(distinct st.style_no || ' ' || c.color, ', ') into v_missing
    from public.cartons c join public.order_styles st on st.id = c.order_style_id
   where c.shipment_id = p_shipment
     and not exists (select 1 from public.inspections i where i.order_style_id = c.order_style_id and i.insp_type = 'final' and i.status = 'submitted'
                       and (i.result = 'pass' or i.concession_status = 'approved') and (i.color is null or i.color = c.color));
  return query select 'final_qc'::text, 'Final inspection passed'::text, v_ctn > 0 and v_missing is null, coalesce('Missing: ' || v_missing, case when v_ctn > 0 then 'All styles passed' else '—' end);
  select count(*) filter (where required and status in ('pending','discrepancy')), count(*) filter (where status = 'discrepancy') into v_docs, v_disc
    from public.shipment_documents where shipment_id = p_shipment;
  return query select 'documents'::text, 'Required documents prepared'::text, v_docs = 0, case when v_docs = 0 then 'Ready' else v_docs || ' pending' || case when v_disc > 0 then ' (' || v_disc || ' discrepancy)' else '' end end;
  return query select 'invoice'::text, 'Commercial invoice issued'::text,
    exists (select 1 from public.invoices where shipment_id = p_shipment and inv_type = 'commercial' and status = 'issued'),
    coalesce((select string_agg(invoice_no, ', ') from public.invoices where shipment_id = p_shipment and inv_type = 'commercial' and status = 'issued'), 'Not issued');
end $$;
revoke all on function public.shipment_readiness(uuid) from public, anon;
grant execute on function public.shipment_readiness(uuid) to authenticated;

-- Status workflow: book / ready / request_release / approve_release / reject_release / dispatch / on_board / arrived / delivered / cancel / reopen
create or replace function public.shipment_action(p_id uuid, p_action text, p_note text default null, p_date date default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s     public.shipments;
  r     record;
  v_bad integer;
  o     record;
  v_new text;
begin
  select * into s from public.shipments where id = p_id for update;
  if not found then raise exception 'Shipment not found'; end if;
  if p_action in ('approve_release','reject_release') then
    if not public.can_approve('shipment_release') then raise exception 'You are not an approver for shipment release (Admin → Security & approvals)'; end if;
  elsif not public.has_any_role(array['super_admin','director','export_manager']) then
    raise exception 'Only Export can change shipment status';
  end if;
  perform set_config('app.shipment_workflow', 'on', true);

  if p_action = 'book' then
    if s.status <> 'planning' then raise exception 'Only a planning shipment can be booked'; end if;
    if s.booking_no is null then raise exception 'Enter the booking number first'; end if;
    v_new := 'booked';
  elsif p_action = 'ready' then
    if s.status not in ('planning','booked') then raise exception 'Shipment is %', s.status; end if;
    if not exists (select 1 from public.cartons where shipment_id = p_id) then raise exception 'Allocate cartons first'; end if;
    v_new := 'ready';
  elsif p_action = 'request_release' then
    if s.status not in ('planning','booked','ready') then raise exception 'Shipment is %', s.status; end if;
    select count(*) into v_bad from public.shipment_readiness(p_id) x where not x.ok and x.check_code in ('cartons','final_qc');
    if v_bad > 0 then raise exception 'Not ready: cartons and final inspection must be OK before release'; end if;
    update public.shipments set release_status = 'pending', release_note = nullif(trim(p_note),'') where id = p_id;
    perform public.notify_roles(public.approver_roles('shipment_release'), 'Shipment release needed: ' || s.shipment_no,
      (select legal_name from public.buyers where id = s.buyer_id) || coalesce(' · ETD ' || to_char(s.etd, 'DD Mon'), ''), '/export/' || p_id);
    insert into public.shipment_events (shipment_id, event, note) values (p_id, 'release_requested', nullif(trim(p_note),''));
    perform set_config('app.shipment_workflow', 'off', true);
    return;
  elsif p_action in ('approve_release','reject_release') then
    if s.release_status is distinct from 'pending' then raise exception 'No release request pending'; end if;
    if p_action = 'reject_release' and coalesce(trim(p_note),'') = '' then raise exception 'Write why release is rejected'; end if;
    update public.shipments set release_status = case when p_action = 'approve_release' then 'approved' else 'rejected' end,
           release_note = coalesce(nullif(trim(p_note),''), release_note), released_by = auth.uid(), released_at = now(),
           status = case when p_action = 'approve_release' then 'released' else status end
     where id = p_id;
    perform public.notify_user(s.created_by, 'Shipment ' || case when p_action = 'approve_release' then 'released: ' else 'release rejected: ' end || s.shipment_no, nullif(trim(p_note),''), '/export/' || p_id);
    perform public.notify_roles(array['export_manager'], 'Shipment ' || case when p_action = 'approve_release' then 'released: ' else 'release rejected: ' end || s.shipment_no, nullif(trim(p_note),''), '/export/' || p_id);
    insert into public.shipment_events (shipment_id, event, note) values (p_id, p_action, nullif(trim(p_note),''));
    perform set_config('app.shipment_workflow', 'off', true);
    return;
  elsif p_action = 'dispatch' then
    if s.status <> 'released' then raise exception 'Shipment must be released (approved) before dispatch'; end if;
    update public.shipments set dispatch_date = coalesce(p_date, current_date) where id = p_id;
    update public.cartons set status = 'shipped' where shipment_id = p_id;
    v_new := 'dispatched';
    -- Orders: shipped qty
    for o in select ord.id, ord.total_qty, ord.order_no,
                    (select coalesce(sum(c.qty), 0) from public.cartons c where c.order_id = ord.id and c.status = 'shipped') as shipped
               from public.orders ord where ord.id in (select distinct order_id from public.cartons where shipment_id = p_id) loop
      if o.shipped >= o.total_qty * 0.97 then
        perform public.tna_mark_done(o.id, 'shipment', coalesce(p_date, current_date), s.shipment_no);
        perform set_config('app.order_workflow', 'on', true);
        update public.orders set status = 'shipped' where id = o.id and status not in ('shipped','closed');
        perform set_config('app.order_workflow', 'off', true);
      end if;
      perform public.notify_user((select merchandiser_id from public.orders where id = o.id), 'Shipped: ' || o.order_no,
        s.shipment_no || ' · ' || o.shipped || ' / ' || o.total_qty || ' pcs shipped so far', '/export/' || p_id);
    end loop;
    perform public.notify_roles(array['accounts_manager'], 'Dispatched — raise invoice: ' || s.shipment_no, null, '/export/' || p_id);
  elsif p_action = 'on_board' then
    if s.status <> 'dispatched' then raise exception 'Dispatch first'; end if;
    update public.shipments set on_board_date = coalesce(p_date, current_date) where id = p_id;
    v_new := 'on_board';
  elsif p_action = 'arrived' then
    if s.status not in ('dispatched','on_board') then raise exception 'Shipment is %', s.status; end if;
    v_new := 'arrived';
  elsif p_action = 'delivered' then
    if s.status not in ('dispatched','on_board','arrived') then raise exception 'Shipment is %', s.status; end if;
    update public.shipments set delivered_date = coalesce(p_date, current_date) where id = p_id;
    v_new := 'delivered';
  elsif p_action = 'cancel' then
    if s.status in ('dispatched','on_board','arrived','delivered') then raise exception 'A dispatched shipment cannot be cancelled'; end if;
    if coalesce(trim(p_note),'') = '' then raise exception 'Write why the shipment is cancelled'; end if;
    update public.cartons set shipment_id = null, status = 'packed' where shipment_id = p_id;
    v_new := 'cancelled';
  else
    raise exception 'Unknown action';
  end if;
  update public.shipments set status = v_new where id = p_id;
  insert into public.shipment_events (shipment_id, event, note) values (p_id, v_new, nullif(trim(p_note),''));
  perform set_config('app.shipment_workflow', 'off', true);
end $$;
revoke all on function public.shipment_action(uuid, text, text, date) from public, anon;
grant execute on function public.shipment_action(uuid, text, text, date) to authenticated;

-- =====================================================================
-- PART C — INVOICES (proforma + commercial) — Module 14 + 15
-- =====================================================================
create table if not exists public.invoices (
  id              uuid primary key default gen_random_uuid(),
  invoice_no      text unique,
  inv_type        text not null default 'commercial',   -- proforma / commercial
  buyer_id        uuid not null references public.buyers(id),
  order_id        uuid references public.orders(id) on delete set null,
  shipment_id     uuid references public.shipments(id) on delete set null,
  invoice_date    date not null default current_date,
  due_date        date,
  currency        text not null default 'USD',
  exchange_rate   numeric(12,4) not null default 1,     -- 1 currency = X INR
  incoterm        text,
  payment_terms   text,
  tax_mode        text not null default 'none',         -- none / export_lut / igst / cgst_sgst
  tax_pct         numeric(5,2) not null default 0,
  lut_ref         text,
  bank_details    text,
  notes           text,
  subtotal        numeric(14,2) not null default 0,
  tax_amount      numeric(14,2) not null default 0,
  total           numeric(14,2) not null default 0,
  status          text not null default 'draft',        -- draft / issued / cancelled
  cancel_reason   text,
  issued_at       timestamptz,
  reminder_on     date,
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint invoices_type_chk check (inv_type in ('proforma','commercial')),
  constraint invoices_status_chk check (status in ('draft','issued','cancelled')),
  constraint invoices_tax_chk check (tax_mode in ('none','export_lut','igst','cgst_sgst')),
  constraint invoices_rate_chk check (exchange_rate > 0)
);
create index if not exists invoices_buyer_idx on public.invoices (buyer_id, invoice_date);

create table if not exists public.invoice_lines (
  id              uuid primary key default gen_random_uuid(),
  invoice_id      uuid not null references public.invoices(id) on delete cascade,
  sort_order      integer not null default 0,
  order_id        uuid references public.orders(id) on delete set null,
  order_style_id  uuid references public.order_styles(id) on delete set null,
  description     text not null,
  hsn_code        text,
  qty             numeric(12,2) not null default 0,
  uom             text not null default 'pcs',
  rate            numeric(14,4) not null default 0,
  amount          numeric(14,2) generated always as (round(qty * rate, 2)) stored
);

create or replace function public.invoice_recalc(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_sub numeric;
begin
  select coalesce(sum(amount), 0) into v_sub from public.invoice_lines where invoice_id = p_id;
  update public.invoices set subtotal = v_sub,
         tax_amount = round(v_sub * case when tax_mode in ('igst','cgst_sgst') then tax_pct else 0 end / 100, 2),
         total = v_sub + round(v_sub * case when tax_mode in ('igst','cgst_sgst') then tax_pct else 0 end / 100, 2)
   where id = p_id;
end $$;
revoke all on function public.invoice_recalc(uuid) from public, anon, authenticated;

create or replace function public.invoices_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  if coalesce(current_setting('app.invoice_workflow', true), '') = 'on' then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_table_name = 'invoices' then
    if tg_op = 'DELETE' and old.status <> 'draft' then raise exception 'Only a draft invoice can be deleted'; end if;
    if tg_op = 'UPDATE' then
      if old.status <> 'draft' then raise exception 'Invoice % is % and locked', old.invoice_no, old.status; end if;
      if new.status <> old.status then raise exception 'Use Issue / Cancel'; end if;
      new.updated_at := now();
    end if;
  else
    select status into v_status from public.invoices where id = coalesce(new.invoice_id, old.invoice_id);
    if v_status <> 'draft' then raise exception 'Invoice is issued and locked'; end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists invoices_guard on public.invoices;
create trigger invoices_guard before update or delete on public.invoices for each row execute function public.invoices_guard();
drop trigger if exists invoice_lines_guard on public.invoice_lines;
create trigger invoice_lines_guard before insert or update or delete on public.invoice_lines for each row execute function public.invoices_guard();

create or replace function public.invoice_lines_after()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('app.invoice_workflow', 'on', true);
  perform public.invoice_recalc(coalesce(new.invoice_id, old.invoice_id));
  perform set_config('app.invoice_workflow', 'off', true);
  return null;
end $$;
drop trigger if exists invoice_lines_after on public.invoice_lines;
create trigger invoice_lines_after after insert or update or delete on public.invoice_lines for each row execute function public.invoice_lines_after();
create or replace function public.invoices_after_tax()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (new.tax_mode, new.tax_pct) is distinct from (old.tax_mode, old.tax_pct) then
    perform set_config('app.invoice_workflow', 'on', true);
    perform public.invoice_recalc(new.id);
    perform set_config('app.invoice_workflow', 'off', true);
  end if;
  return null;
end $$;
drop trigger if exists invoices_after_tax on public.invoices;
create trigger invoices_after_tax after update of tax_mode, tax_pct on public.invoices for each row execute function public.invoices_after_tax();

-- Invoice banao: from shipment (shipped / allocated cartons) ya order (proforma / advance)
-- p: {inv_type, shipment_id? | order_id?, invoice_date, currency?, exchange_rate?, tax_mode?, tax_pct?, payment_terms?, due_days?}
create or replace function public.create_invoice(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid;
  v_type  text := coalesce(nullif(p->>'inv_type',''), 'commercial');
  s       public.shipments;
  o       public.orders;
  b       public.buyers;
  v_cur   text;
  v_rate  numeric;
  v_date  date := coalesce(nullif(p->>'invoice_date','')::date, current_date);
  v_days  integer;
  v_export boolean;
begin
  if not public.has_any_role(array['super_admin','director','accounts_manager','export_manager']) then raise exception 'Only Accounts / Export can create invoices'; end if;
  if nullif(p->>'shipment_id','') is not null then
    select * into s from public.shipments where id = (p->>'shipment_id')::uuid;
    if not found then raise exception 'Shipment not found'; end if;
    if not exists (select 1 from public.cartons where shipment_id = s.id) then raise exception 'No cartons in this shipment'; end if;
    select * into o from public.orders where id = (select order_id from public.cartons where shipment_id = s.id limit 1);
  elsif nullif(p->>'order_id','') is not null then
    select * into o from public.orders where id = (p->>'order_id')::uuid;
    if not found then raise exception 'Order not found'; end if;
  else
    raise exception 'Select a shipment or an order';
  end if;
  select * into b from public.buyers where id = o.buyer_id;
  v_export := coalesce(lower(b.country), 'india') <> 'india';
  v_cur := coalesce(nullif(p->>'currency',''), o.currency, 'USD');
  v_rate := coalesce(nullif(p->>'exchange_rate','')::numeric, public.inr_rate(v_cur, v_date));
  if v_rate is null then raise exception 'No exchange rate for % — add it in Accounts → Exchange rates', v_cur; end if;
  v_days := coalesce(nullif(p->>'due_days','')::int, nullif(substring(coalesce(o.payment_terms, b.payment_terms, '') from '(\d+) *days'),'')::int, 30);

  insert into public.invoices (invoice_no, inv_type, buyer_id, order_id, shipment_id, invoice_date, due_date, currency, exchange_rate, incoterm, payment_terms,
                               tax_mode, tax_pct, lut_ref, notes)
  values (public.next_doc_no(v_type, case when v_type = 'proforma' then 'PI' else 'INV' end), v_type, b.id, o.id, s.id, v_date, v_date + v_days, v_cur, v_rate,
          coalesce(s.incoterm, o.incoterm), coalesce(nullif(trim(p->>'payment_terms'),''), o.payment_terms, b.payment_terms),
          coalesce(nullif(p->>'tax_mode',''), case when v_export then 'export_lut' else 'igst' end),
          coalesce(nullif(p->>'tax_pct','')::numeric, case when v_export then 0 else 5 end), s.lut_ref, nullif(trim(p->>'notes'),''))
  returning id into v_id;

  if s.id is not null then
    insert into public.invoice_lines (invoice_id, sort_order, order_id, order_style_id, description, hsn_code, qty, uom, rate)
    select v_id, row_number() over (order by st.sort_order, c.color), st.order_id, st.id,
           coalesce(st.buyer_style_no, st.style_no) || ' — ' || coalesce(st.description, '') || ' · ' || c.color || ' · PO ' || coalesce(ord.buyer_po_no, ord.order_no),
           null, sum(c.qty), 'pcs', coalesce(st.unit_price, 0)
      from public.cartons c join public.order_styles st on st.id = c.order_style_id join public.orders ord on ord.id = st.order_id
     where c.shipment_id = s.id
     group by st.id, st.order_id, st.sort_order, st.buyer_style_no, st.style_no, st.description, c.color, ord.buyer_po_no, ord.order_no, st.unit_price;
  else
    insert into public.invoice_lines (invoice_id, sort_order, order_id, order_style_id, description, qty, uom, rate)
    select v_id, st.sort_order, o.id, st.id, coalesce(st.buyer_style_no, st.style_no) || ' — ' || coalesce(st.description, '') || ' · PO ' || coalesce(o.buyer_po_no, o.order_no),
           st.total_qty, 'pcs', coalesce(st.unit_price, 0)
      from public.order_styles st where st.order_id = o.id;
  end if;
  return v_id;
end $$;
revoke all on function public.create_invoice(jsonb) from public, anon;
grant execute on function public.create_invoice(jsonb) to authenticated;

create or replace function public.invoice_action(p_id uuid, p_action text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare i public.invoices;
begin
  if not public.has_any_role(array['super_admin','director','accounts_manager','export_manager']) then raise exception 'Only Accounts / Export can do this'; end if;
  select * into i from public.invoices where id = p_id for update;
  if not found then raise exception 'Invoice not found'; end if;
  perform set_config('app.invoice_workflow', 'on', true);
  if p_action = 'issue' then
    if i.status <> 'draft' then raise exception 'Invoice is %', i.status; end if;
    if i.total <= 0 then raise exception 'Invoice total is 0 — check the lines and prices'; end if;
    update public.invoices set status = 'issued', issued_at = now() where id = p_id;
    if i.shipment_id is not null and i.inv_type = 'commercial' then
      update public.shipment_documents set status = 'prepared', ref_no = i.invoice_no, doc_date = i.invoice_date, updated_by = auth.uid(), updated_at = now()
       where shipment_id = i.shipment_id and doc_type = 'commercial_invoice' and status = 'pending';
    end if;
  elsif p_action = 'cancel' then
    if i.status = 'cancelled' then raise exception 'Already cancelled'; end if;
    if coalesce(trim(p_note),'') = '' then raise exception 'Write why the invoice is cancelled'; end if;
    if exists (select 1 from public.receipt_allocations where invoice_id = p_id) then raise exception 'Payments are allocated to this invoice — remove them first'; end if;
    update public.invoices set status = 'cancelled', cancel_reason = trim(p_note) where id = p_id;
  else
    raise exception 'Unknown action';
  end if;
  perform set_config('app.invoice_workflow', 'off', true);
end $$;
revoke all on function public.invoice_action(uuid, text, text) from public, anon;
grant execute on function public.invoice_action(uuid, text, text) to authenticated;

-- =====================================================================
-- PART D — RECEIPTS (buyer payments) + allocation + realization
-- =====================================================================
create table if not exists public.receipts (
  id                 uuid primary key default gen_random_uuid(),
  receipt_no         text unique,
  buyer_id           uuid not null references public.buyers(id),
  order_id           uuid references public.orders(id) on delete set null,     -- advance / milestone ke liye
  receipt_date       date not null default current_date,
  receipt_type       text not null default 'balance',    -- advance / milestone / balance
  currency           text not null,
  amount             numeric(14,2) not null,
  exchange_rate      numeric(12,4) not null default 1,
  amount_inr         numeric(14,2) generated always as (round(amount * exchange_rate, 2)) stored,
  bank_charges       numeric(12,2) not null default 0,
  mode               text,                               -- TT / NEFT / RTGS / cheque / LC / UPI
  bank_name          text,
  bank_ref           text,
  realization_ref    text,                               -- e-BRC / FIRC / BRC no.
  realization_date   date,
  remarks            text,
  created_by         uuid references public.profiles(id) default auth.uid(),
  created_at         timestamptz not null default now(),
  constraint receipts_type_chk check (receipt_type in ('advance','milestone','balance')),
  constraint receipts_amount_chk check (amount > 0 and exchange_rate > 0)
);
create table if not exists public.receipt_allocations (
  receipt_id  uuid not null references public.receipts(id) on delete cascade,
  invoice_id  uuid not null references public.invoices(id) on delete cascade,
  amount      numeric(14,2) not null,
  primary key (receipt_id, invoice_id),
  constraint receipt_allocations_chk check (amount > 0)
);

create or replace view public.invoice_balances_v as
  select i.id, i.invoice_no, i.inv_type, i.buyer_id, b.legal_name as buyer_name, i.order_id, o.order_no, i.shipment_id, i.invoice_date, i.due_date,
         i.currency, i.exchange_rate, i.total, round(i.total * i.exchange_rate, 2) as total_inr, i.status,
         coalesce(a.paid, 0) as paid, i.total - coalesce(a.paid, 0) as balance,
         round((i.total - coalesce(a.paid, 0)) * i.exchange_rate, 2) as balance_inr,
         greatest(current_date - i.due_date, 0) as days_overdue,
         case when i.total - coalesce(a.paid, 0) <= 0.009 then 'paid'
              when i.due_date is null or current_date <= i.due_date then 'not_due'
              when current_date - i.due_date <= 30 then '1-30'
              when current_date - i.due_date <= 60 then '31-60'
              when current_date - i.due_date <= 90 then '61-90'
              else '90+' end as bucket,
         coalesce(a.realized, 0) as realized_inr, a.last_receipt
    from public.invoices i
    join public.buyers b on b.id = i.buyer_id
    left join public.orders o on o.id = i.order_id
    left join (select ra.invoice_id, sum(ra.amount) as paid, sum(round(ra.amount * r.exchange_rate, 2)) filter (where r.realization_ref is not null) as realized,
                      max(r.receipt_date) as last_receipt
                 from public.receipt_allocations ra join public.receipts r on r.id = ra.receipt_id group by 1) a on a.invoice_id = i.id
   where i.status = 'issued' and i.inv_type = 'commercial'
     and public.has_any_role(array['super_admin','director','accounts_manager','sales_manager','export_manager']);
grant select on public.invoice_balances_v to authenticated;

-- p: {buyer_id, order_id?, receipt_date, receipt_type, currency, amount, exchange_rate?, bank_charges, mode, bank_name, bank_ref, realization_ref, realization_date, remarks,
--     allocations:[{invoice_id, amount}]}
create or replace function public.post_receipt(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_amt numeric := nullif(p->>'amount','')::numeric; v_rate numeric; x jsonb; v_sum numeric := 0; bal record;
begin
  if not public.has_any_role(array['super_admin','director','accounts_manager']) then raise exception 'Only Accounts can enter receipts'; end if;
  if nullif(p->>'buyer_id','') is null then raise exception 'Select the buyer'; end if;
  if coalesce(v_amt, 0) <= 0 then raise exception 'Enter the amount'; end if;
  v_rate := coalesce(nullif(p->>'exchange_rate','')::numeric, public.inr_rate(p->>'currency', coalesce(nullif(p->>'receipt_date','')::date, current_date)));
  if v_rate is null then raise exception 'Enter the exchange rate for %', p->>'currency'; end if;
  insert into public.receipts (receipt_no, buyer_id, order_id, receipt_date, receipt_type, currency, amount, exchange_rate, bank_charges, mode, bank_name, bank_ref,
                               realization_ref, realization_date, remarks)
  values (public.next_doc_no('receipt', 'RCP'), (p->>'buyer_id')::uuid, nullif(p->>'order_id','')::uuid, coalesce(nullif(p->>'receipt_date','')::date, current_date),
          coalesce(nullif(p->>'receipt_type',''), 'balance'), coalesce(nullif(p->>'currency',''), 'INR'), v_amt, v_rate, coalesce(nullif(p->>'bank_charges','')::numeric, 0),
          nullif(trim(p->>'mode'),''), nullif(trim(p->>'bank_name'),''), nullif(trim(p->>'bank_ref'),''), nullif(trim(p->>'realization_ref'),''),
          nullif(p->>'realization_date','')::date, nullif(trim(p->>'remarks'),''))
  returning id into v_id;
  for x in select * from jsonb_array_elements(coalesce(p->'allocations','[]'::jsonb)) loop
    if coalesce(nullif(x->>'amount','')::numeric, 0) <= 0 then continue; end if;
    select i.id, i.buyer_id, i.currency, i.invoice_no, i.total - coalesce((select sum(amount) from public.receipt_allocations where invoice_id = i.id), 0) as balance
      into bal from public.invoices i where i.id = (x->>'invoice_id')::uuid and i.status = 'issued';
    if bal.id is null then raise exception 'Invoice not found / not issued'; end if;
    if bal.buyer_id <> (p->>'buyer_id')::uuid then raise exception 'Invoice % belongs to another buyer', bal.invoice_no; end if;
    if bal.currency <> coalesce(nullif(p->>'currency',''), 'INR') then raise exception 'Invoice % is in % — receipt currency must match', bal.invoice_no, bal.currency; end if;
    if (x->>'amount')::numeric > bal.balance + 0.009 then raise exception 'Invoice % balance is only %', bal.invoice_no, bal.balance; end if;
    insert into public.receipt_allocations (receipt_id, invoice_id, amount) values (v_id, bal.id, (x->>'amount')::numeric);
    v_sum := v_sum + (x->>'amount')::numeric;
  end loop;
  if v_sum > v_amt + 0.009 then raise exception 'Allocated % is more than the receipt %', v_sum, v_amt; end if;
  return v_id;
end $$;
revoke all on function public.post_receipt(jsonb) from public, anon;
grant execute on function public.post_receipt(jsonb) to authenticated;

-- Pehle se pada advance baad mein invoice par lagao
create or replace function public.allocate_receipt(p_receipt uuid, p_invoice uuid, p_amount numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.receipts; v_unalloc numeric; v_bal numeric; i public.invoices;
begin
  if not public.has_any_role(array['super_admin','director','accounts_manager']) then raise exception 'Only Accounts can allocate receipts'; end if;
  select * into r from public.receipts where id = p_receipt for update;
  select * into i from public.invoices where id = p_invoice;
  if r.id is null or i.id is null or i.status <> 'issued' then raise exception 'Receipt / invoice not found'; end if;
  if r.buyer_id <> i.buyer_id or r.currency <> i.currency then raise exception 'Buyer and currency must match'; end if;
  select r.amount - coalesce(sum(amount), 0) into v_unalloc from public.receipt_allocations where receipt_id = r.id;
  select i.total - coalesce(sum(amount), 0) into v_bal from public.receipt_allocations where invoice_id = i.id;
  if p_amount <= 0 or p_amount > v_unalloc + 0.009 or p_amount > v_bal + 0.009 then
    raise exception 'Amount must be ≤ unallocated % and ≤ invoice balance %', v_unalloc, v_bal;
  end if;
  insert into public.receipt_allocations (receipt_id, invoice_id, amount) values (r.id, i.id, p_amount)
  on conflict (receipt_id, invoice_id) do update set amount = public.receipt_allocations.amount + excluded.amount;
end $$;
revoke all on function public.allocate_receipt(uuid, uuid, numeric) from public, anon;
grant execute on function public.allocate_receipt(uuid, uuid, numeric) to authenticated;

-- =====================================================================
-- PART E — VENDOR BILLS + PAYMENTS, ORDER EXPENSES
-- =====================================================================
create table if not exists public.vendor_bills (
  id           uuid primary key default gen_random_uuid(),
  bill_ref     text unique,                            -- VB-2026-0001 (internal)
  vendor_id    uuid not null references public.vendors(id),
  bill_no      text not null,                          -- vendor ka invoice no.
  bill_date    date not null,
  due_date     date,
  po_id        uuid references public.purchase_orders(id) on delete set null,
  grn_id       uuid references public.grns(id) on delete set null,
  order_id     uuid references public.orders(id) on delete set null,
  category     text not null default 'material',       -- material / job_work / freight / packing / service / other
  amount       numeric(14,2) not null default 0,       -- taxable
  tax_amount   numeric(14,2) not null default 0,
  total        numeric(14,2) generated always as (amount + tax_amount) stored,
  remarks      text,
  created_by   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now(),
  unique (vendor_id, bill_no),
  constraint vendor_bills_cat_chk check (category in ('material','job_work','freight','packing','service','other')),
  constraint vendor_bills_amt_chk check (amount >= 0 and tax_amount >= 0)
);
create table if not exists public.vendor_payments (
  id            uuid primary key default gen_random_uuid(),
  payment_no    text unique,
  vendor_id     uuid not null references public.vendors(id),
  bill_id       uuid references public.vendor_bills(id) on delete set null,
  payment_date  date not null default current_date,
  amount        numeric(14,2) not null,
  mode          text,
  ref_no        text,
  remarks       text,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now(),
  constraint vendor_payments_chk check (amount > 0)
);
create table if not exists public.order_expenses (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders(id) on delete cascade,
  expense_date  date not null default current_date,
  category      text not null,      -- freight / packing / production / job_work / testing / courier / commission / other
  description   text,
  amount_inr    numeric(14,2) not null,
  vendor_id     uuid references public.vendors(id) on delete set null,
  ref_no        text,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now(),
  constraint order_expenses_cat_chk check (category in ('freight','packing','production','job_work','testing','courier','commission','other')),
  constraint order_expenses_amt_chk check (amount_inr > 0)
);

create or replace function public.finance_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'vendor_bills' then
    if new.bill_ref is null then new.bill_ref := public.next_doc_no('vendor_bill', 'VB'); end if;
  elsif tg_table_name = 'vendor_payments' then
    if new.payment_no is null then new.payment_no := public.next_doc_no('vendor_payment', 'VP'); end if;
    if new.bill_id is not null and new.amount > (select b.total - coalesce((select sum(amount) from public.vendor_payments where bill_id = b.id), 0) from public.vendor_bills b where b.id = new.bill_id) + 0.009 then
      raise exception 'Payment is more than the bill balance';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists vendor_bills_before_insert on public.vendor_bills;
create trigger vendor_bills_before_insert before insert on public.vendor_bills for each row execute function public.finance_before_insert();
drop trigger if exists vendor_payments_before_insert on public.vendor_payments;
create trigger vendor_payments_before_insert before insert on public.vendor_payments for each row execute function public.finance_before_insert();

create or replace view public.vendor_bill_balances_v as
  select b.*, v.name as vendor_name, po.po_no, o.order_no,
         coalesce(p.paid, 0) as paid, b.total - coalesce(p.paid, 0) as balance,
         case when b.total - coalesce(p.paid, 0) <= 0.009 then 'paid' when coalesce(p.paid, 0) > 0 then 'partial' else 'unpaid' end as pay_status,
         greatest(current_date - b.due_date, 0) as days_overdue
    from public.vendor_bills b
    join public.vendors v on v.id = b.vendor_id
    left join public.purchase_orders po on po.id = b.po_id
    left join public.orders o on o.id = b.order_id
    left join (select bill_id, sum(amount) as paid from public.vendor_payments group by 1) p on p.bill_id = b.id
   where public.has_any_role(array['super_admin','director','accounts_manager','purchase_manager']);
grant select on public.vendor_bill_balances_v to authenticated;

-- =====================================================================
-- PART F — ORDER PROFITABILITY (estimated vs actual)
-- =====================================================================
create or replace function public.order_profitability()
returns table (order_id uuid, order_no text, buyer_name text, status text, currency text, total_qty integer, order_value numeric, fx numeric,
               est_revenue_inr numeric, est_material_inr numeric, est_cmt_inr numeric, est_overhead_inr numeric, est_cost_inr numeric, est_profit_inr numeric,
               invoiced_inr numeric, received_inr numeric, actual_material_inr numeric, expenses_inr numeric, vendor_services_inr numeric,
               actual_cost_inr numeric, actual_profit_inr numeric, shipped_qty integer)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not public.has_any_role(array['super_admin','director','accounts_manager']) then raise exception 'You do not have permission to see profitability'; end if;
  return query
  with ords as (
    select o.id, o.order_no, b.legal_name, o.status, o.currency, o.total_qty, o.total_value,
           coalesce(public.inr_rate(o.currency, current_date),
                    (select bc.exchange_rate from public.boms bm join public.bom_costs bc on bc.bom_id = bm.id join public.order_styles s on s.id = bm.order_style_id
                      where s.order_id = o.id and bm.is_latest limit 1), 1) as fx
      from public.orders o join public.buyers b on b.id = o.buyer_id where o.status <> 'draft'),
  bom as (
    select s.order_id, s.id as style_id, s.total_qty, bm.id as bom_id, bc.cutting_cost, bc.sewing_cost, bc.washing_cost, bc.finishing_cost, bc.packing_cost, bc.freight_cost, bc.other_cost, bc.overhead_pct
      from public.order_styles s
      join lateral (select * from public.boms x where x.order_style_id = s.id and x.is_latest order by x.revision_no desc limit 1) bm on true
      left join public.bom_costs bc on bc.bom_id = bm.id),
  est as (
    select bom.order_id,
           sum((select coalesce(sum(r.est_cost), 0) from public.bom_requirements(bom.bom_id) r)) as material,
           sum(bom.total_qty * (coalesce(bom.cutting_cost,0) + coalesce(bom.sewing_cost,0) + coalesce(bom.washing_cost,0) + coalesce(bom.finishing_cost,0)
                                + coalesce(bom.packing_cost,0) + coalesce(bom.freight_cost,0) + coalesce(bom.other_cost,0))) as cmt,
           max(coalesce(bom.overhead_pct, 0)) as oh_pct
      from bom group by 1),
  inv as (
    select l.order_id, sum(round(l.amount * i.exchange_rate, 2)) as invoiced
      from public.invoice_lines l join public.invoices i on i.id = l.invoice_id
     where i.status = 'issued' and i.inv_type = 'commercial' group by 1),
  rec as (
    select i.order_id, sum(round(ra.amount * r.exchange_rate, 2)) as received
      from public.receipt_allocations ra join public.receipts r on r.id = ra.receipt_id join public.invoices i on i.id = ra.invoice_id group by 1),
  mat as (
    select m.order_id, -sum(m.qty * m.rate) as cost from public.stock_moves m where m.order_id is not null and m.move_type in ('issue','return') group by 1),
  exp as (select e.order_id, sum(e.amount_inr) as amt from public.order_expenses e group by 1),
  vb as (select vbl.order_id, sum(vbl.amount) as amt from public.vendor_bills vbl where vbl.order_id is not null and vbl.category <> 'material' group by 1),
  shp as (select c.order_id, sum(c.qty)::int as q from public.cartons c where c.status = 'shipped' group by 1)
  select ords.id, ords.order_no, ords.legal_name, ords.status, ords.currency, ords.total_qty, ords.total_value, ords.fx,
         round(ords.total_value * ords.fx, 2),
         round(coalesce(est.material, 0), 2), round(coalesce(est.cmt, 0), 2),
         round((coalesce(est.material, 0) + coalesce(est.cmt, 0)) * coalesce(est.oh_pct, 0) / 100, 2),
         round((coalesce(est.material, 0) + coalesce(est.cmt, 0)) * (1 + coalesce(est.oh_pct, 0) / 100), 2),
         round(ords.total_value * ords.fx - (coalesce(est.material, 0) + coalesce(est.cmt, 0)) * (1 + coalesce(est.oh_pct, 0) / 100), 2),
         coalesce(inv.invoiced, 0), coalesce(rec.received, 0), round(coalesce(mat.cost, 0), 2), coalesce(exp.amt, 0), coalesce(vb.amt, 0),
         round(coalesce(mat.cost, 0) + coalesce(est.cmt, 0) * (1 + coalesce(est.oh_pct, 0) / 100) + coalesce(exp.amt, 0) + coalesce(vb.amt, 0), 2),
         round(coalesce(nullif(inv.invoiced, 0), ords.total_value * ords.fx)
               - (coalesce(mat.cost, 0) + coalesce(est.cmt, 0) * (1 + coalesce(est.oh_pct, 0) / 100) + coalesce(exp.amt, 0) + coalesce(vb.amt, 0)), 2),
         coalesce(shp.q, 0)
    from ords
    left join est on est.order_id = ords.id
    left join inv on inv.order_id = ords.id
    left join rec on rec.order_id = ords.id
    left join mat on mat.order_id = ords.id
    left join exp on exp.order_id = ords.id
    left join vb on vb.order_id = ords.id
    left join shp on shp.order_id = ords.id;
end $$;
revoke all on function public.order_profitability() from public, anon;
grant execute on function public.order_profitability() to authenticated;

-- =====================================================================
-- PART G — ALERTS (overdue receivables, ETD missed) + RLS + AUDIT + APPROVALS
-- =====================================================================
create or replace function public.notify_finance_alerts()
returns integer language plpgsql security definer set search_path = '' as $$
declare x record; n integer := 0;
begin
  -- Payment overdue: har 7 din mein ek reminder
  for x in select i.id, i.invoice_no, i.due_date, i.currency, i.total - coalesce((select sum(amount) from public.receipt_allocations where invoice_id = i.id), 0) as bal,
                  b.legal_name
             from public.invoices i join public.buyers b on b.id = i.buyer_id
            where i.status = 'issued' and i.inv_type = 'commercial' and i.due_date < current_date
              and (i.reminder_on is null or i.reminder_on <= current_date - 7) loop
    if x.bal > 0.009 then
      perform public.notify_roles(array['accounts_manager','sales_manager','director'], 'Payment overdue: ' || x.invoice_no,
        x.legal_name || ' · ' || x.currency || ' ' || x.bal || ' · due ' || to_char(x.due_date, 'DD Mon'), '/accounts?tab=receivables');
      perform set_config('app.invoice_workflow', 'on', true);
      update public.invoices set reminder_on = current_date where id = x.id;
      perform set_config('app.invoice_workflow', 'off', true);
      n := n + 1;
    end if;
  end loop;
  -- ETD nikal gaya, dispatch nahi hua
  for x in select s.id, s.shipment_no, s.etd from public.shipments s
            where s.etd < current_date and s.status in ('planning','booked','ready','released') and s.delay_alerted_on is distinct from current_date loop
    perform public.notify_roles(array['export_manager','director','merchandiser'], 'Shipment late: ' || x.shipment_no, 'ETD was ' || to_char(x.etd, 'DD Mon') || ' — not dispatched', '/export/' || x.id);
    perform set_config('app.shipment_workflow', 'on', true);
    update public.shipments set delay_alerted_on = current_date where id = x.id;
    perform set_config('app.shipment_workflow', 'off', true);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.notify_finance_alerts() from public, anon, authenticated;

create or replace function public.run_overdue_checks()
returns integer language sql security definer set search_path = '' as $$
  select public.notify_overdue_samples() + public.notify_tna_alerts() + public.notify_purchase_alerts() + public.notify_production_alerts()
         + public.notify_quality_alerts() + public.notify_finance_alerts();
$$;
revoke all on function public.run_overdue_checks() from public, anon;
grant execute on function public.run_overdue_checks() to authenticated;

insert into public.approval_matrix (doc_type, label, approver_roles, is_live, sort_order)
values ('shipment_release', 'Shipment release (before dispatch)', array['director'], true, 33)
on conflict (doc_type) do update set is_live = true;

do $$
declare t text;
  v_ship text := $r$array['super_admin','director','export_manager','merchandiser','accounts_manager','packing_team','sales_manager','qc_manager']$r$;
  v_fin  text := $r$array['super_admin','director','accounts_manager','export_manager','sales_manager']$r$;
  v_pay  text := $r$array['super_admin','director','accounts_manager','purchase_manager']$r$;
begin
  foreach t in array array['shipments','shipment_documents','shipment_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.has_any_role(%s))', t || '_select', t, v_ship);
  end loop;
  foreach t in array array['invoices','invoice_lines','receipts','receipt_allocations','currency_rates'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.has_any_role(%s))', t || '_select', t, v_fin);
  end loop;
  foreach t in array array['vendor_bills','vendor_payments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.has_any_role(%s))', t || '_select', t, v_pay);
  end loop;
  alter table public.order_expenses enable row level security;
  drop policy if exists order_expenses_select on public.order_expenses;
  create policy order_expenses_select on public.order_expenses for select to authenticated using (public.has_any_role(array['super_admin','director','accounts_manager','merchandiser']));
end $$;
-- Writes
drop policy if exists shipments_update on public.shipments;
create policy shipments_update on public.shipments for update to authenticated
  using (public.has_any_role(array['super_admin','director','export_manager'])) with check (public.has_any_role(array['super_admin','director','export_manager']));
drop policy if exists shipment_documents_update on public.shipment_documents;
create policy shipment_documents_update on public.shipment_documents for all to authenticated
  using (public.has_any_role(array['super_admin','director','export_manager','accounts_manager'])) with check (public.has_any_role(array['super_admin','director','export_manager','accounts_manager']));
drop policy if exists invoices_write on public.invoices;
create policy invoices_write on public.invoices for update to authenticated
  using (public.has_any_role(array['super_admin','director','accounts_manager','export_manager'])) with check (public.has_any_role(array['super_admin','director','accounts_manager','export_manager']));
drop policy if exists invoices_delete on public.invoices;
create policy invoices_delete on public.invoices for delete to authenticated using (public.has_any_role(array['super_admin','director','accounts_manager','export_manager']));
drop policy if exists invoice_lines_write on public.invoice_lines;
create policy invoice_lines_write on public.invoice_lines for all to authenticated
  using (public.has_any_role(array['super_admin','director','accounts_manager','export_manager'])) with check (public.has_any_role(array['super_admin','director','accounts_manager','export_manager']));
drop policy if exists currency_rates_write on public.currency_rates;
create policy currency_rates_write on public.currency_rates for all to authenticated
  using (public.has_any_role(array['super_admin','director','accounts_manager'])) with check (public.has_any_role(array['super_admin','director','accounts_manager']));
drop policy if exists receipts_update on public.receipts;
create policy receipts_update on public.receipts for update to authenticated
  using (public.has_any_role(array['super_admin','director','accounts_manager'])) with check (public.has_any_role(array['super_admin','director','accounts_manager']));
do $$
declare t text;
begin
  foreach t in array array['vendor_bills','vendor_payments','order_expenses'] loop
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format($p$create policy %I on public.%I for all to authenticated using (public.has_any_role(array['super_admin','director','accounts_manager'])) with check (public.has_any_role(array['super_admin','director','accounts_manager']))$p$, t || '_write', t);
  end loop;
  foreach t in array array['shipments','shipment_documents','invoices','invoice_lines','receipts','receipt_allocations','vendor_bills','vendor_payments','order_expenses','currency_rates'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row()', t || '_audit', t);
  end loop;
end $$;
