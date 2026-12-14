-- =====================================================================
-- Export Garment ERP — Migration 008: Buyer & Order Management (Module 2)
-- PDF Page 4, Module 2:
--   • Buyer PO upload, PO number, PO date, order confirmation date and internal order number
--   • Style number, product description, season, collection, fabric type and product category
--   • Color-wise and size-wise quantity breakdown; total order quantity and unit price
--   • Delivery date, ex-factory date, shipment mode, destination and partial shipment plan
--   • Order amendment, quantity/price/date revisions with version history and approval
--   • Order status: Draft, Confirmed, Development, Material Planning, Production, QC, Packing, Shipped, Closed
--   • Order-wise documents, approvals, costs, production, packing, shipment and payment linkage
-- PDF Page 12: "Quotation approved / order won -> Buyer PO/order record create;
--               merchandising and order team ko task"
-- Supabase SQL Editor mein poora paste karke "Run" karo.
-- =====================================================================

-- ---------- 0. NOTIFICATIONS (🔔 — poore app ke liye) ----------
create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  title       text not null,
  body        text,
  link        text,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;

drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists notifications_update on public.notifications;
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Andar se notification bhejne ke helpers (app se direct call nahi hote)
create or replace function public.notify_user(p_user uuid, p_title text, p_body text, p_link text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, title, body, link)
  select p_user, p_title, p_body, p_link
  where p_user is not null and p_user is distinct from auth.uid();
$$;
create or replace function public.notify_roles(p_roles text[], p_title text, p_body text, p_link text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, title, body, link)
  select p.id, p_title, p_body, p_link
    from public.profiles p join public.roles r on r.id = p.role_id
   where p.is_active and r.code = any (p_roles) and p.id is distinct from auth.uid();
$$;
revoke all on function public.notify_user(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.notify_roles(text[], text, text, text) from public, anon, authenticated;

-- ---------- 1. ORDERS ----------
create table if not exists public.orders (
  id                 uuid primary key default gen_random_uuid(),
  order_no           text unique,                                  -- ORD-2026-0001 (trigger)
  buyer_id           uuid not null references public.buyers(id),
  enquiry_id         uuid references public.enquiries(id) on delete set null,
  quotation_id       uuid references public.quotations(id) on delete set null,
  buyer_po_no        text,
  po_date            date,
  confirmation_date  date,
  currency           text not null default 'USD',
  payment_terms      text,
  incoterm           text,
  shipment_mode      text,
  destination        text,
  delivery_date      date,
  ex_factory_date    date,
  merchandiser_id    uuid references public.profiles(id),
  remarks            text,
  status             text not null default 'draft',
  version_no         integer not null default 1,
  total_qty          integer not null default 0,
  total_value        numeric(14,2) not null default 0,
  created_by         uuid references public.profiles(id) default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint orders_status_chk check (status in ('draft','confirmed','development','material_planning','production','qc','packing','shipped','closed')),
  constraint orders_mode_chk   check (shipment_mode is null or shipment_mode in ('sea','air','courier','road')),
  constraint orders_incoterm_chk check (incoterm is null or incoterm in ('EXW','FCA','FOB','CFR','CIF','CPT','CIP','DAP','DDP'))
);
create index if not exists orders_buyer_idx  on public.orders (buyer_id);
create index if not exists orders_status_idx on public.orders (status);
create index if not exists orders_enquiry_idx on public.orders (enquiry_id);

-- ---------- 2. STYLES (color × size quantity) ----------
create table if not exists public.order_styles (
  id               uuid primary key default gen_random_uuid(),
  order_id         uuid not null references public.orders(id) on delete cascade,
  style_no         text unique,                                    -- ST-2026-0001 (trigger)
  buyer_style_no   text,
  description      text,
  season           text,
  collection       text,
  fabric_type      text,
  product_category text,
  unit_price       numeric(12,2),
  colors           text[] not null default '{}',
  sizes            text[] not null default '{}',
  qty_breakdown    jsonb not null default '{}'::jsonb,              -- {"Black": {"S": 1000, "M": 1500}}
  total_qty        integer not null default 0,
  sort_order       integer not null default 0,
  created_at       timestamptz not null default now(),
  constraint order_styles_price_chk check (unit_price is null or unit_price >= 0)
);
create index if not exists order_styles_order_idx on public.order_styles (order_id, sort_order);

-- ---------- 3. PARTIAL SHIPMENT PLAN ----------
create table if not exists public.order_shipments (
  id               uuid primary key default gen_random_uuid(),
  order_id         uuid not null references public.orders(id) on delete cascade,
  shipment_no      integer not null,
  ex_factory_date  date,
  qty              integer,
  shipment_mode    text,
  destination      text,
  remarks          text,
  constraint order_shipments_qty_chk check (qty is null or qty > 0),
  constraint order_shipments_mode_chk check (shipment_mode is null or shipment_mode in ('sea','air','courier','road'))
);
create index if not exists order_shipments_order_idx on public.order_shipments (order_id, shipment_no);

-- ---------- 4. DOCUMENTS (Buyer PO, tech pack, approvals…) ----------
create table if not exists public.order_documents (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.orders(id) on delete cascade,
  category     text not null default 'other',
  file_name    text not null,
  file_path    text not null unique,
  mime_type    text,
  size_bytes   bigint,
  uploaded_by  uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now(),
  constraint order_documents_category_chk check (category in ('buyer_po','tech_pack','approval','costing','other'))
);
create index if not exists order_documents_order_idx on public.order_documents (order_id);

-- ---------- 5. HISTORY + AMENDMENTS ----------
create table if not exists public.order_events (
  id          bigint generated always as identity primary key,
  order_id    uuid not null references public.orders(id) on delete cascade,
  event       text not null,
  note        text,
  created_by  uuid references public.profiles(id) default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists order_events_order_idx on public.order_events (order_id, created_at);

create table if not exists public.order_amendments (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references public.orders(id) on delete cascade,
  from_version   integer not null,
  to_version     integer not null,
  reason         text not null,
  previous       jsonb not null,
  proposed       jsonb not null,
  status         text not null default 'pending',
  requested_by   uuid references public.profiles(id) default auth.uid(),
  requested_at   timestamptz not null default now(),
  decided_by     uuid references public.profiles(id),
  decided_at     timestamptz,
  decision_note  text,
  constraint order_amendments_status_chk check (status in ('pending','approved','rejected'))
);
create index if not exists order_amendments_order_idx on public.order_amendments (order_id, requested_at desc);
create unique index if not exists order_amendments_one_pending on public.order_amendments (order_id) where status = 'pending';

-- ---------- 6. AUTO NUMBERS ----------
create table if not exists public.doc_counters (
  doc      text not null,
  year     integer not null,
  last_no  integer not null default 0,
  primary key (doc, year)
);
alter table public.doc_counters enable row level security;

create or replace function public.next_doc_no(p_doc text, p_prefix text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_year integer := extract(year from current_date)::int;
  v_no   integer;
begin
  insert into public.doc_counters as c (doc, year, last_no) values (p_doc, v_year, 1)
  on conflict (doc, year) do update set last_no = c.last_no + 1
  returning last_no into v_no;
  return p_prefix || '-' || v_year || '-' || lpad(v_no::text, 4, '0');
end $$;
revoke all on function public.next_doc_no(text, text) from public, anon, authenticated;

-- ---------- 7. TRIGGERS: numbers, totals, lock ----------
create or replace function public.order_is_locked(p_order_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select status <> 'draft' from public.orders where id = p_order_id), false)
     and coalesce(current_setting('app.order_workflow', true), '') <> 'on';
$$;

create or replace function public.orders_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.order_no := public.next_doc_no('order', 'ORD');
    if coalesce(current_setting('app.order_workflow', true), '') <> 'on' then
      new.status := 'draft'; new.version_no := 1;
    end if;
    new.total_qty := 0; new.total_value := 0;
  else
    new.order_no := old.order_no;
    if coalesce(current_setting('app.order_workflow', true), '') <> 'on' then
      if old.status <> 'draft' then
        raise exception 'This order is confirmed. Changes must go through an order amendment.';
      end if;
      new.status := old.status; new.version_no := old.version_no;
      new.total_qty := old.total_qty; new.total_value := old.total_value;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists orders_before_write on public.orders;
create trigger orders_before_write before insert or update on public.orders
  for each row execute function public.orders_before_write();

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at before update on public.orders
  for each row execute function public.set_updated_at();

create or replace function public.order_child_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_order uuid := coalesce(new.order_id, old.order_id);
begin
  if public.order_is_locked(v_order) then
    raise exception 'This order is confirmed. Changes must go through an order amendment.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create or replace function public.order_styles_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_total integer := 0;
begin
  if tg_op = 'INSERT' and (new.style_no is null or new.style_no = '') then
    new.style_no := public.next_doc_no('style', 'ST');
  elsif tg_op = 'UPDATE' then
    new.style_no := old.style_no;
  end if;
  select coalesce(sum(greatest(0, (s.value)::text::numeric)::int), 0) into v_total
    from jsonb_each(coalesce(new.qty_breakdown, '{}'::jsonb)) c,
         jsonb_each(case when jsonb_typeof(c.value) = 'object' then c.value else '{}'::jsonb end) s
   where jsonb_typeof(s.value) = 'number';
  new.total_qty := v_total;
  return new;
end $$;

drop trigger if exists order_styles_guard on public.order_styles;
create trigger order_styles_guard before insert or update or delete on public.order_styles
  for each row execute function public.order_child_guard();
drop trigger if exists order_styles_before_write on public.order_styles;
create trigger order_styles_before_write before insert or update on public.order_styles
  for each row execute function public.order_styles_before_write();

drop trigger if exists order_shipments_guard on public.order_shipments;
create trigger order_shipments_guard before insert or update or delete on public.order_shipments
  for each row execute function public.order_child_guard();

-- Order ke totals styles se
create or replace function public.order_recalc_totals()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_order uuid := coalesce(new.order_id, old.order_id);
  v_prev  text := coalesce(current_setting('app.order_workflow', true), '');
begin
  perform set_config('app.order_workflow', 'on', true);
  update public.orders o set
    total_qty   = coalesce((select sum(total_qty) from public.order_styles where order_id = v_order), 0),
    total_value = coalesce((select sum(total_qty * coalesce(unit_price, 0)) from public.order_styles where order_id = v_order), 0)
  where o.id = v_order;
  perform set_config('app.order_workflow', v_prev, true);
  return null;
end $$;
drop trigger if exists order_styles_totals on public.order_styles;
create trigger order_styles_totals after insert or update or delete on public.order_styles
  for each row execute function public.order_recalc_totals();

-- Order bana / merchandiser assign hua -> merchandiser ko notification (PDF p.12)
create or replace function public.order_after_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.order_events (order_id, event) values (new.id, 'created');
  end if;
  if new.merchandiser_id is not null and (tg_op = 'INSERT' or new.merchandiser_id is distinct from old.merchandiser_id) then
    perform public.notify_user(new.merchandiser_id, 'Order ' || new.order_no || ' assigned to you',
      'You are the merchandiser for this order.', '/orders/' || new.id);
  end if;
  return null;
end $$;
drop trigger if exists orders_after_write on public.orders;
create trigger orders_after_write after insert or update of merchandiser_id on public.orders
  for each row execute function public.order_after_write();

-- ---------- 8. SAVE (Draft) — order + styles + shipments ek saath ----------
create or replace function public.apply_order_payload(p_id uuid, p_order jsonb, p_styles jsonb, p_shipments jsonb)
returns void language plpgsql set search_path = '' as $$
declare v_keep uuid[];
begin
  update public.orders set
    buyer_id          = (p_order->>'buyer_id')::uuid,
    buyer_po_no       = nullif(trim(p_order->>'buyer_po_no'), ''),
    po_date           = nullif(p_order->>'po_date', '')::date,
    confirmation_date = nullif(p_order->>'confirmation_date', '')::date,
    currency          = coalesce(nullif(p_order->>'currency', ''), 'USD'),
    payment_terms     = nullif(trim(p_order->>'payment_terms'), ''),
    incoterm          = nullif(p_order->>'incoterm', ''),
    shipment_mode     = nullif(p_order->>'shipment_mode', ''),
    destination       = nullif(trim(p_order->>'destination'), ''),
    delivery_date     = nullif(p_order->>'delivery_date', '')::date,
    ex_factory_date   = nullif(p_order->>'ex_factory_date', '')::date,
    merchandiser_id   = nullif(p_order->>'merchandiser_id', '')::uuid,
    remarks           = nullif(trim(p_order->>'remarks'), '')
  where id = p_id;

  -- styles: hataye gaye delete, baaki update/insert
  select coalesce(array_agg((s->>'id')::uuid), '{}') into v_keep
    from jsonb_array_elements(coalesce(p_styles, '[]')) s where nullif(s->>'id', '') is not null;
  delete from public.order_styles where order_id = p_id and id <> all (v_keep);

  insert into public.order_styles (id, order_id, buyer_style_no, description, season, collection, fabric_type,
                                   product_category, unit_price, colors, sizes, qty_breakdown, sort_order)
  select coalesce(nullif(s->>'id', '')::uuid, gen_random_uuid()), p_id,
         nullif(trim(s->>'buyer_style_no'), ''), nullif(trim(s->>'description'), ''),
         nullif(trim(s->>'season'), ''), nullif(trim(s->>'collection'), ''),
         nullif(trim(s->>'fabric_type'), ''), nullif(trim(s->>'product_category'), ''),
         nullif(s->>'unit_price', '')::numeric,
         coalesce(array(select jsonb_array_elements_text(s->'colors')), '{}'),
         coalesce(array(select jsonb_array_elements_text(s->'sizes')), '{}'),
         coalesce(s->'qty_breakdown', '{}'::jsonb),
         (ord - 1)::int
    from jsonb_array_elements(coalesce(p_styles, '[]')) with ordinality as t(s, ord)
  on conflict (id) do update set
    buyer_style_no = excluded.buyer_style_no, description = excluded.description, season = excluded.season,
    collection = excluded.collection, fabric_type = excluded.fabric_type, product_category = excluded.product_category,
    unit_price = excluded.unit_price, colors = excluded.colors, sizes = excluded.sizes,
    qty_breakdown = excluded.qty_breakdown, sort_order = excluded.sort_order;

  -- shipments: poori list dobara
  delete from public.order_shipments where order_id = p_id;
  insert into public.order_shipments (order_id, shipment_no, ex_factory_date, qty, shipment_mode, destination, remarks)
  select p_id, ord::int, nullif(x->>'ex_factory_date', '')::date, nullif(x->>'qty', '')::int,
         nullif(x->>'shipment_mode', ''), nullif(trim(x->>'destination'), ''), nullif(trim(x->>'remarks'), '')
    from jsonb_array_elements(coalesce(p_shipments, '[]')) with ordinality as t(x, ord);
end $$;
revoke all on function public.apply_order_payload(uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;

create or replace function public.save_order(p_id uuid, p_order jsonb, p_styles jsonb, p_shipments jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id;
begin
  if not public.has_any_role(array['super_admin','director','sales_manager','merchandiser']) then
    raise exception 'You do not have permission to do this';
  end if;
  if (p_order->>'buyer_id') is null then raise exception 'Select a buyer'; end if;
  if v_id is null then
    insert into public.orders (buyer_id, enquiry_id, quotation_id)
    values ((p_order->>'buyer_id')::uuid, nullif(p_order->>'enquiry_id', '')::uuid, nullif(p_order->>'quotation_id', '')::uuid)
    returning id into v_id;
  elsif (select status from public.orders where id = v_id) <> 'draft' then
    raise exception 'This order is confirmed. Changes must go through an order amendment.';
  end if;
  perform public.apply_order_payload(v_id, p_order, p_styles, p_shipments);
  return v_id;
end $$;
revoke all on function public.save_order(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_order(uuid, jsonb, jsonb, jsonb) to authenticated;

-- ---------- 9. SNAPSHOT (amendment history ke liye) ----------
create or replace function public.order_snapshot(p_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'order', (select to_jsonb(o) - 'created_at' - 'updated_at' - 'created_by' from public.orders o where o.id = p_id),
    'styles', coalesce((select jsonb_agg(to_jsonb(s) - 'created_at' - 'order_id' order by s.sort_order) from public.order_styles s where s.order_id = p_id), '[]'),
    'shipments', coalesce((select jsonb_agg(to_jsonb(x) - 'order_id' - 'id' order by x.shipment_no) from public.order_shipments x where x.order_id = p_id), '[]'));
$$;
revoke all on function public.order_snapshot(uuid) from public, anon, authenticated;

-- ---------- 10. STATUS WORKFLOW ----------
-- Draft -> Confirmed (PO no + kam se kam ek style mein quantity zaroori)
-- Aage ka koi bhi status; ek step peeche sirf Director / Super Admin; Closed sirf Shipped ke baad
create or replace function public.set_order_status(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o        public.orders;
  v_role   text := public.current_role_code();
  v_flow   text[] := array['draft','confirmed','development','material_planning','production','qc','packing','shipped','closed'];
  v_from   int;
  v_to     int;
begin
  if v_role not in ('super_admin','director','sales_manager','merchandiser') then
    raise exception 'You do not have permission to do this';
  end if;
  select * into o from public.orders where id = p_id for update;
  if not found then raise exception 'Order not found'; end if;
  v_from := array_position(v_flow, o.status);
  v_to   := array_position(v_flow, p_status);
  if v_to is null then raise exception 'Unknown status'; end if;
  if v_to = v_from then return; end if;
  if p_status = 'draft' then raise exception 'A confirmed order cannot go back to Draft. Use an amendment instead.'; end if;
  if v_to < v_from then
    if v_role not in ('super_admin','director') then raise exception 'Only a Director or Super Admin can move an order back'; end if;
    if v_from - v_to > 1 then raise exception 'An order can move back only one step at a time'; end if;
  end if;
  if p_status = 'closed' and o.status <> 'shipped' then raise exception 'Only shipped orders can be closed'; end if;
  if o.status = 'draft' then
    if coalesce(trim(o.buyer_po_no), '') = '' then raise exception 'Buyer PO number is required to confirm the order'; end if;
    if o.total_qty <= 0 then raise exception 'Add at least one style with quantity to confirm the order'; end if;
    if exists (select 1 from public.order_styles where order_id = p_id and unit_price is null) then
      raise exception 'Every style needs a unit price to confirm the order';
    end if;
  end if;
  if exists (select 1 from public.order_amendments where order_id = p_id and status = 'pending') then
    raise exception 'Approve or reject the pending amendment first';
  end if;

  perform set_config('app.order_workflow', 'on', true);
  update public.orders set
    status = p_status,
    confirmation_date = case when o.status = 'draft' then coalesce(confirmation_date, current_date) else confirmation_date end
  where id = p_id;
  perform set_config('app.order_workflow', 'off', true);

  insert into public.order_events (order_id, event, note)
  values (p_id, 'status:' || p_status, nullif(trim(p_note), ''));

  -- Order confirm hua: enquiry "Won" + merchandiser ko khabar
  if o.status = 'draft' then
    update public.enquiries set status = 'won'
     where id = o.enquiry_id and status not in ('won','lost');
    perform public.notify_user(o.merchandiser_id, 'Order ' || o.order_no || ' confirmed',
      'Buyer PO ' || o.buyer_po_no || ' confirmed. Start development and T&A.', '/orders/' || o.id);
  end if;
end $$;
revoke all on function public.set_order_status(uuid, text, text) from public, anon;
grant execute on function public.set_order_status(uuid, text, text) to authenticated;

-- ---------- 11. AMENDMENTS (version history + approval) ----------
create or replace function public.request_order_amendment(p_id uuid, p_reason text, p_order jsonb, p_styles jsonb, p_shipments jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  o     public.orders;
  v_id  uuid;
begin
  if not public.has_any_role(array['super_admin','director','sales_manager','merchandiser']) then
    raise exception 'You do not have permission to do this';
  end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Reason for the amendment is required'; end if;
  select * into o from public.orders where id = p_id;
  if not found then raise exception 'Order not found'; end if;
  if o.status = 'draft' then raise exception 'Draft orders can be edited directly'; end if;
  if o.status = 'closed' then raise exception 'Closed orders cannot be amended'; end if;
  if exists (select 1 from public.order_amendments where order_id = p_id and status = 'pending') then
    raise exception 'This order already has a pending amendment';
  end if;

  insert into public.order_amendments (order_id, from_version, to_version, reason, previous, proposed)
  values (p_id, o.version_no, o.version_no + 1, trim(p_reason), public.order_snapshot(p_id),
          jsonb_build_object('order', p_order, 'styles', coalesce(p_styles, '[]'), 'shipments', coalesce(p_shipments, '[]')))
  returning id into v_id;

  insert into public.order_events (order_id, event, note) values (p_id, 'amendment_requested', trim(p_reason));
  perform public.notify_roles(array['super_admin','director'], 'Amendment needs approval: ' || o.order_no,
    trim(p_reason), '/orders/' || p_id);
  return v_id;
end $$;
revoke all on function public.request_order_amendment(uuid, text, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.request_order_amendment(uuid, text, jsonb, jsonb, jsonb) to authenticated;

create or replace function public.decide_order_amendment(p_amendment_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a  public.order_amendments;
  o  public.orders;
begin
  if public.current_role_code() not in ('super_admin','director') then
    raise exception 'Only a Director or Super Admin can approve amendments';
  end if;
  select * into a from public.order_amendments where id = p_amendment_id for update;
  if not found then raise exception 'Amendment not found'; end if;
  if a.status <> 'pending' then raise exception 'This amendment is already decided'; end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then raise exception 'Please write why it is rejected'; end if;
  select * into o from public.orders where id = a.order_id;

  if p_approve then
    perform set_config('app.order_workflow', 'on', true);
    perform public.apply_order_payload(a.order_id, a.proposed->'order', a.proposed->'styles', a.proposed->'shipments');
    update public.orders set version_no = a.to_version where id = a.order_id;
    perform set_config('app.order_workflow', 'off', true);
  end if;

  update public.order_amendments set
    status = case when p_approve then 'approved' else 'rejected' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), '')
  where id = p_amendment_id;

  insert into public.order_events (order_id, event, note)
  values (a.order_id, case when p_approve then 'amendment_approved' else 'amendment_rejected' end,
          coalesce(nullif(trim(p_note), ''), 'Version ' || a.to_version));

  perform public.notify_user(a.requested_by,
    'Amendment ' || case when p_approve then 'approved' else 'rejected' end || ': ' || o.order_no,
    coalesce(nullif(trim(p_note), ''), 'Version ' || a.to_version), '/orders/' || a.order_id);
end $$;
revoke all on function public.decide_order_amendment(uuid, boolean, text) from public, anon;
grant execute on function public.decide_order_amendment(uuid, boolean, text) to authenticated;

-- ---------- 12. RLS ----------
-- Dekh sakte hain: Super Admin, Director, Sales Manager, Merchandiser, PPC Manager, Accounts Manager
-- Banana / Draft edit / status / amendment request: Super Admin, Director, Sales Manager, Merchandiser
-- Amendment approve: Director, Super Admin   ·   Delete: sirf Draft order
alter table public.orders           enable row level security;
alter table public.order_styles     enable row level security;
alter table public.order_shipments  enable row level security;
alter table public.order_documents  enable row level security;
alter table public.order_events     enable row level security;
alter table public.order_amendments enable row level security;

do $$
declare t text;
begin
  foreach t in array array['orders','order_styles','order_shipments','order_documents','order_events','order_amendments'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format($p$create policy %I on public.%I for select to authenticated
      using (public.has_any_role(array['super_admin','director','sales_manager','merchandiser','ppc_manager','accounts_manager']))$p$,
      t || '_select', t);
  end loop;
end $$;

drop policy if exists orders_delete on public.orders;
create policy orders_delete on public.orders for delete to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager','merchandiser']) and status = 'draft');

drop policy if exists order_documents_insert on public.order_documents;
create policy order_documents_insert on public.order_documents for insert to authenticated
  with check (public.has_any_role(array['super_admin','director','sales_manager','merchandiser']));
drop policy if exists order_documents_delete on public.order_documents;
create policy order_documents_delete on public.order_documents for delete to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager','merchandiser']));

-- ---------- 13. STORAGE: order-files (private, 20 MB) ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('order-files', 'order-files', false, 20971520)
on conflict (id) do nothing;

drop policy if exists order_files_select on storage.objects;
create policy order_files_select on storage.objects for select to authenticated
  using (bucket_id = 'order-files'
         and public.has_any_role(array['super_admin','director','sales_manager','merchandiser','ppc_manager','accounts_manager']));
drop policy if exists order_files_insert on storage.objects;
create policy order_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'order-files' and public.has_any_role(array['super_admin','director','sales_manager','merchandiser']));
drop policy if exists order_files_delete on storage.objects;
create policy order_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'order-files' and public.has_any_role(array['super_admin','director','sales_manager','merchandiser']));
