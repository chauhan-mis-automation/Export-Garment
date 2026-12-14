-- =====================================================================
-- Export Garment ERP — Migration 013: Purchase & Vendor (Module 6) + Inventory & Warehouse (Module 7)
-- PDF Page 5–6, Module 6:
--   • Vendor master: supplier details, categories, contacts, tax details and payment terms
--   • Purchase Requisition (PR) generated from approved material requirement or manual request
--   • RFQ to vendors, quotation capture and comparative statement
--   • Purchase approval matrix based on amount, category or authority
--   • Purchase Order (PO) with item, specification, quantity, rate, tax, delivery schedule and terms
--   • Expected delivery tracking and vendor follow-up
--   • Material inward and GRN against PO
--   • Short, excess, damaged or rejected receipt handling
--   • Purchase invoice reference, vendor outstanding and supplier performance
--   Workflow: Material requirement → PR → approval → RFQ → vendor selection → PO → inward → GRN → stock update
-- PDF Page 6, Module 7:
--   • Categories: raw fabric, trims/accessories, WIP, finished goods, packing material and rejected stock
--   • Multiple warehouse, rack/bin and location support
--   • Fabric roll-wise tracking: roll number, lot, shade, color, width, GSM, length and supplier batch
--   • Stock inward, issue, return, transfer, adjustment and physical verification
--   • Material issue against order, style, cutting plan or production batch
--   • Lot/shade segregation to prevent unintended mixing
--   • Minimum stock, reorder alerts, reserved stock and available-to-promise quantity
--   • Stock ledger, ageing, slow-moving/dead stock and valuation reports
--   • Barcode/QR support where operationally justified
--   Critical control: same order ke fabric lots/shades traceable; shade mixing / lot mismatch issue par flag
-- PDF Page 12: "BOM approved → Material requirement calculate; available stock se compare"
-- Pehle 001–012 chal chuke hone chahiye. Supabase SQL Editor mein poora paste karke "Run" karo.
-- =====================================================================

-- =====================================================================
-- PART A — MASTERS
-- =====================================================================

-- ---------- A1. VENDORS ----------
create table if not exists public.vendors (
  id              uuid primary key default gen_random_uuid(),
  vendor_code     text unique,
  name            text not null,
  categories      text[] not null default '{}',     -- fabric, trims, packing, service, other
  gstin           text,
  pan             text,
  address         text,
  city            text,
  state           text,
  country         text not null default 'India',
  contact_person  text,
  phone           text,
  email           text,
  payment_terms   text,
  credit_days     integer not null default 30,
  bank_details    text,
  notes           text,
  is_active       boolean not null default true,
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ---------- A2. ITEM MASTER ----------
create table if not exists public.items (
  id                 uuid primary key default gen_random_uuid(),
  item_code          text unique,
  name               text not null,
  category           text not null default 'trims',
  component_type     text,                                  -- BOM component jaisa
  uom                text not null default 'pcs',
  specification      text,
  hsn_code           text,
  gst_pct            numeric(5,2) not null default 5,
  min_stock          numeric(14,3) not null default 0,
  reorder_qty        numeric(14,3) not null default 0,
  roll_tracked       boolean not null default false,        -- fabric: roll-wise
  default_vendor_id  uuid references public.vendors(id) on delete set null,
  last_rate          numeric(14,4),
  reorder_alerted_at timestamptz,
  is_active          boolean not null default true,
  created_by         uuid references public.profiles(id) default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint items_category_chk check (category in ('fabric','trims','packing','wip','finished_goods','other'))
);

-- ---------- A3. WAREHOUSES + RACK/BIN ----------
create table if not exists public.warehouses (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique,
  name       text not null,
  address    text,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.locations (
  id            uuid primary key default gen_random_uuid(),
  warehouse_id  uuid not null references public.warehouses(id) on delete cascade,
  code          text not null,                     -- A-01, Rack 3 / Bin 2
  name          text,
  is_active     boolean not null default true,
  constraint locations_code_key unique (warehouse_id, code)
);
insert into public.warehouses (code, name) values ('MAIN', 'Main Store') on conflict (code) do nothing;
insert into public.locations (warehouse_id, code, name)
select id, 'GEN', 'General' from public.warehouses where code = 'MAIN'
on conflict (warehouse_id, code) do nothing;

-- Codes apne aap
create or replace function public.masters_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'vendors' then
    if new.vendor_code is null then new.vendor_code := public.next_doc_no('vendor', 'VEN'); end if;
  elsif tg_table_name = 'items' then
    if new.item_code is null then new.item_code := public.next_doc_no('item', 'ITM'); end if;
  end if;
  return new;
end $$;
drop trigger if exists vendors_code on public.vendors;
create trigger vendors_code before insert on public.vendors for each row execute function public.masters_before_insert();
drop trigger if exists items_code on public.items;
create trigger items_code before insert on public.items for each row execute function public.masters_before_insert();
drop trigger if exists vendors_updated on public.vendors;
create trigger vendors_updated before update on public.vendors for each row execute function public.set_updated_at();
drop trigger if exists items_updated on public.items;
create trigger items_updated before update on public.items for each row execute function public.set_updated_at();

-- BOM line → item master
alter table public.bom_lines add column if not exists item_id uuid references public.items(id) on delete set null;

-- =====================================================================
-- PART B — STOCK (batches = roll / lot, ledger = stock_moves)
-- =====================================================================

create table if not exists public.stock_batches (
  id              uuid primary key default gen_random_uuid(),
  item_id         uuid not null references public.items(id),
  warehouse_id    uuid not null references public.warehouses(id),
  location_id     uuid references public.locations(id) on delete set null,
  order_id        uuid references public.orders(id) on delete set null,   -- reserved for this order
  roll_no         text,
  lot_no          text,
  shade           text,
  color           text,
  width           text,
  gsm             text,
  supplier_batch  text,
  qty             numeric(14,3) not null default 0,       -- on hand
  rate            numeric(14,4) not null default 0,
  status          text not null default 'available',
  grn_id          uuid,
  received_date   date not null default current_date,
  last_move_at    timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  constraint stock_batches_qty_chk check (qty >= 0),
  constraint stock_batches_status_chk check (status in ('available','quarantine','rejected'))
);
create index if not exists stock_batches_item_idx on public.stock_batches (item_id) where qty > 0;
create index if not exists stock_batches_order_idx on public.stock_batches (order_id);

create table if not exists public.stock_moves (
  id              bigint generated always as identity primary key,
  move_type       text not null,          -- inward, issue, return, transfer_out, transfer_in, adjustment, opening
  item_id         uuid not null references public.items(id),
  batch_id        uuid references public.stock_batches(id) on delete set null,
  warehouse_id    uuid references public.warehouses(id),
  qty             numeric(14,3) not null,  -- + in / − out
  rate            numeric(14,4) not null default 0,
  order_id        uuid references public.orders(id) on delete set null,
  order_style_id  uuid references public.order_styles(id) on delete set null,
  doc_type        text not null,
  doc_id          uuid,
  doc_no          text,
  note            text,
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now()
);
create index if not exists stock_moves_item_idx on public.stock_moves (item_id, created_at);
create index if not exists stock_moves_doc_idx on public.stock_moves (doc_type, doc_id);
create index if not exists stock_moves_style_idx on public.stock_moves (order_style_id, item_id);

-- Andar ka helper: batch qty badlo + ledger entry (clients ko direct access nahi)
create or replace function public.apply_stock_move(p_batch uuid, p_delta numeric, p_type text, p_doc_type text, p_doc_id uuid, p_doc_no text,
                                                   p_order uuid default null, p_style uuid default null, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare b public.stock_batches;
begin
  select * into b from public.stock_batches where id = p_batch for update;
  if not found then raise exception 'Stock batch not found'; end if;
  if b.qty + p_delta < -0.0005 then
    raise exception 'Not enough stock in % % (available %, needed %)',
      (select item_code from public.items where id = b.item_id), coalesce('roll ' || b.roll_no, ''), b.qty, -p_delta;
  end if;
  update public.stock_batches set qty = greatest(round(qty + p_delta, 3), 0), last_move_at = now() where id = p_batch;
  insert into public.stock_moves (move_type, item_id, batch_id, warehouse_id, qty, rate, order_id, order_style_id, doc_type, doc_id, doc_no, note)
  values (p_type, b.item_id, p_batch, b.warehouse_id, round(p_delta, 3), b.rate, coalesce(p_order, b.order_id), p_style, p_doc_type, p_doc_id, p_doc_no, p_note);
end $$;
revoke all on function public.apply_stock_move(uuid, numeric, text, text, uuid, text, uuid, uuid, text) from public, anon, authenticated;

-- BOM "actual consumption" = order style ke liye net issue (issue − return) — Module 5 ab apne aap bharega
create or replace function public.refresh_bom_actuals(p_style uuid, p_item uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_net numeric;
begin
  if p_style is null or p_item is null then return; end if;
  select -coalesce(sum(qty), 0) into v_net from public.stock_moves
   where order_style_id = p_style and item_id = p_item and doc_type in ('issue','return');
  perform set_config('app.bom_workflow', 'on', true);
  update public.bom_lines l set actual_qty = round(v_net, 3),
         actual_note = coalesce(l.actual_note, 'From store issues')
   where l.item_id = p_item
     and l.bom_id in (select id from public.boms where order_style_id = p_style and status <> 'superseded');
  perform set_config('app.bom_workflow', 'off', true);
end $$;
revoke all on function public.refresh_bom_actuals(uuid, uuid) from public, anon, authenticated;

-- ---------- B1. OPENING STOCK (ERP shuru karte waqt jo maal pehle se hai) ----------
-- p: {item_id, warehouse_id, location_id, order_id, qty, rate, rolls:[{roll_no, lot_no, shade, color, width, gsm, length, supplier_batch}]}
create or replace function public.post_opening_stock(p jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  it public.items;
  r  jsonb;
  v_b uuid;
  n  integer := 0;
begin
  if not public.has_any_role(array['super_admin','director','store_manager']) then raise exception 'Only the Store Manager can enter stock'; end if;
  select * into it from public.items where id = (p->>'item_id')::uuid;
  if not found then raise exception 'Select the item'; end if;
  if nullif(p->>'warehouse_id','') is null then raise exception 'Select the warehouse'; end if;
  for r in select * from jsonb_array_elements(case when jsonb_array_length(coalesce(p->'rolls','[]'::jsonb)) > 0 then p->'rolls'
                                                    else jsonb_build_array(jsonb_build_object('length', p->>'qty')) end) loop
    if coalesce(nullif(r->>'length','')::numeric, 0) <= 0 then raise exception 'Quantity must be more than 0'; end if;
    insert into public.stock_batches (item_id, warehouse_id, location_id, order_id, roll_no, lot_no, shade, color, width, gsm, supplier_batch, rate)
    values (it.id, (p->>'warehouse_id')::uuid, nullif(p->>'location_id','')::uuid, nullif(p->>'order_id','')::uuid,
            nullif(trim(r->>'roll_no'),''), nullif(trim(r->>'lot_no'),''), nullif(trim(r->>'shade'),''), nullif(trim(r->>'color'),''),
            nullif(trim(r->>'width'),''), nullif(trim(r->>'gsm'),''), nullif(trim(r->>'supplier_batch'),''), coalesce(nullif(p->>'rate','')::numeric, 0))
    returning id into v_b;
    perform public.apply_stock_move(v_b, (r->>'length')::numeric, 'opening', 'opening', null, 'Opening stock', null, null, nullif(trim(p->>'note'),''));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.post_opening_stock(jsonb) from public, anon;
grant execute on function public.post_opening_stock(jsonb) to authenticated;

-- ---------- B2. MATERIAL ISSUE (order / style / cutting / production) ----------
create table if not exists public.stock_issues (
  id              uuid primary key default gen_random_uuid(),
  issue_no        text not null unique,
  order_id        uuid references public.orders(id) on delete set null,
  order_style_id  uuid references public.order_styles(id) on delete set null,
  purpose         text not null default 'cutting',    -- cutting, production, sampling, finishing, packing, other
  issued_to       text,
  remarks         text,
  shade_override  text,                               -- shade mixing ke baad bhi issue kiya to kyun
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now()
);
create table if not exists public.stock_returns (
  id              uuid primary key default gen_random_uuid(),
  return_no       text not null unique,
  order_id        uuid references public.orders(id) on delete set null,
  order_style_id  uuid references public.order_styles(id) on delete set null,
  issue_id        uuid references public.stock_issues(id) on delete set null,
  remarks         text,
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now()
);

-- p: {order_id, order_style_id, purpose, issued_to, remarks, shade_override, lines:[{batch_id, qty}]}
create or replace function public.post_stock_issue(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid;
  v_no    text;
  x       jsonb;
  b       public.stock_batches;
  it      public.items;
  v_order uuid := nullif(p->>'order_id','')::uuid;
  v_style uuid := nullif(p->>'order_style_id','')::uuid;
  v_mix   text;
begin
  if not public.has_any_role(array['super_admin','director','store_manager']) then raise exception 'Only the Store Manager can issue material'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]'::jsonb)) = 0 then raise exception 'Add at least one item to issue'; end if;
  if v_style is not null and v_order is null then select order_id into v_order from public.order_styles where id = v_style; end if;

  -- Shade / lot mixing check (PDF critical control): ek order-style ke ek fabric mein ek hi shade + lot
  select string_agg(distinct it2.name || ': ' || coalesce(sb.shade,'no shade') || ' / lot ' || coalesce(sb.lot_no,'—'), ', ') into v_mix
    from (
      select (l->>'batch_id')::uuid as bid from jsonb_array_elements(p->'lines') l
      union
      select m.batch_id from public.stock_moves m where v_style is not null and m.order_style_id = v_style and m.doc_type = 'issue'
    ) t
    join public.stock_batches sb on sb.id = t.bid
    join public.items it2 on it2.id = sb.item_id and it2.roll_tracked
   where sb.item_id in (select item_id from public.stock_batches where id in (select (l->>'batch_id')::uuid from jsonb_array_elements(p->'lines') l))
   group by sb.item_id
  having count(distinct coalesce(sb.shade,'') || '|' || coalesce(sb.lot_no,'')) > 1
   limit 1;
  if v_mix is not null and coalesce(trim(p->>'shade_override'), '') = '' then
    raise exception 'SHADE_MIX: Different shades/lots for the same style — %. To issue anyway, give a reason (e.g. buyer approved shade band).', v_mix;
  end if;

  v_no := public.next_doc_no('issue', 'ISS');
  insert into public.stock_issues (issue_no, order_id, order_style_id, purpose, issued_to, remarks, shade_override)
  values (v_no, v_order, v_style, coalesce(nullif(p->>'purpose',''), 'cutting'), nullif(trim(p->>'issued_to'),''), nullif(trim(p->>'remarks'),''),
          case when v_mix is not null then trim(p->>'shade_override') end)
  returning id into v_id;

  for x in select * from jsonb_array_elements(p->'lines') loop
    select * into b from public.stock_batches where id = (x->>'batch_id')::uuid;
    if not found then raise exception 'Stock batch not found'; end if;
    select * into it from public.items where id = b.item_id;
    if b.status <> 'available' then raise exception '% (roll %) is % and cannot be issued', it.name, coalesce(b.roll_no,'—'), b.status; end if;
    if b.order_id is not null and v_order is not null and b.order_id <> v_order then
      raise exception '% (roll %) is reserved for another order', it.name, coalesce(b.roll_no,'—');
    end if;
    if coalesce(nullif(x->>'qty','')::numeric, 0) <= 0 then raise exception 'Issue quantity must be more than 0'; end if;
    perform public.apply_stock_move(b.id, -(x->>'qty')::numeric, 'issue', 'issue', v_id, v_no, v_order, v_style, nullif(trim(p->>'purpose'),''));
    perform public.refresh_bom_actuals(v_style, b.item_id);
  end loop;
  return v_id;
end $$;
revoke all on function public.post_stock_issue(jsonb) from public, anon;
grant execute on function public.post_stock_issue(jsonb) to authenticated;

-- Return to store (bacha fabric / remnant). p: {issue_id, remarks, lines:[{batch_id, qty}]}
create or replace function public.post_stock_return(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  i      public.stock_issues;
  v_id   uuid;
  v_no   text;
  x      jsonb;
  v_out  numeric;
  v_back numeric;
  v_item uuid;
begin
  if not public.has_any_role(array['super_admin','director','store_manager']) then raise exception 'Only the Store Manager can take returns'; end if;
  select * into i from public.stock_issues where id = (p->>'issue_id')::uuid;
  if not found then raise exception 'Select the issue the material is returned from'; end if;
  v_no := public.next_doc_no('return', 'RET');
  insert into public.stock_returns (return_no, order_id, order_style_id, issue_id, remarks)
  values (v_no, i.order_id, i.order_style_id, i.id, nullif(trim(p->>'remarks'),'')) returning id into v_id;
  for x in select * from jsonb_array_elements(coalesce(p->'lines','[]'::jsonb)) loop
    if coalesce(nullif(x->>'qty','')::numeric, 0) <= 0 then continue; end if;
    select -coalesce(sum(qty),0) into v_out from public.stock_moves where doc_type = 'issue' and doc_id = i.id and batch_id = (x->>'batch_id')::uuid;
    select coalesce(sum(m.qty),0) into v_back from public.stock_moves m join public.stock_returns r on r.id = m.doc_id
     where m.doc_type = 'return' and r.issue_id = i.id and m.batch_id = (x->>'batch_id')::uuid;
    if (x->>'qty')::numeric > v_out - v_back + 0.0005 then
      raise exception 'Return is more than what was issued from this roll/batch (issued %, already returned %)', v_out, v_back;
    end if;
    perform public.apply_stock_move((x->>'batch_id')::uuid, (x->>'qty')::numeric, 'return', 'return', v_id, v_no, i.order_id, i.order_style_id, nullif(trim(p->>'remarks'),''));
    select item_id into v_item from public.stock_batches where id = (x->>'batch_id')::uuid;
    perform public.refresh_bom_actuals(i.order_style_id, v_item);
  end loop;
  if not exists (select 1 from public.stock_moves where doc_type = 'return' and doc_id = v_id) then raise exception 'Enter at least one return quantity'; end if;
  return v_id;
end $$;
revoke all on function public.post_stock_return(jsonb) from public, anon;
grant execute on function public.post_stock_return(jsonb) to authenticated;

-- ---------- B3. TRANSFER (warehouse / rack badalna; poora ya aadha roll) ----------
create or replace function public.transfer_stock(p_batch uuid, p_qty numeric, p_warehouse uuid, p_location uuid, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  b    public.stock_batches;
  v_no text;
  v_to uuid;
begin
  if not public.has_any_role(array['super_admin','director','store_manager']) then raise exception 'Only the Store Manager can transfer stock'; end if;
  select * into b from public.stock_batches where id = p_batch for update;
  if not found then raise exception 'Stock batch not found'; end if;
  if p_qty is null or p_qty <= 0 or p_qty > b.qty + 0.0005 then raise exception 'Transfer quantity must be between 0 and %', b.qty; end if;
  if p_warehouse = b.warehouse_id and p_location is not distinct from b.location_id then raise exception 'Choose a different warehouse or rack/bin'; end if;
  v_no := public.next_doc_no('transfer', 'TRF');
  insert into public.stock_batches (item_id, warehouse_id, location_id, order_id, roll_no, lot_no, shade, color, width, gsm, supplier_batch, rate, status, grn_id, received_date)
  values (b.item_id, p_warehouse, p_location, b.order_id, b.roll_no, b.lot_no, b.shade, b.color, b.width, b.gsm, b.supplier_batch, b.rate, b.status, b.grn_id, b.received_date)
  returning id into v_to;
  perform public.apply_stock_move(b.id, -p_qty, 'transfer_out', 'transfer', v_to, v_no, null, null, p_note);
  perform public.apply_stock_move(v_to, p_qty, 'transfer_in', 'transfer', b.id, v_no, null, null, p_note);
  return v_to;
end $$;
revoke all on function public.transfer_stock(uuid, numeric, uuid, uuid, text) from public, anon;
grant execute on function public.transfer_stock(uuid, numeric, uuid, uuid, text) to authenticated;

-- Reserve / free stock for an order (available-to-promise)
create or replace function public.reserve_stock(p_batch uuid, p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_any_role(array['super_admin','director','store_manager','merchandiser']) then raise exception 'You do not have permission to do this'; end if;
  update public.stock_batches set order_id = p_order where id = p_batch;
  if not found then raise exception 'Stock batch not found'; end if;
end $$;
revoke all on function public.reserve_stock(uuid, uuid) from public, anon;
grant execute on function public.reserve_stock(uuid, uuid) to authenticated;

-- Quarantine / release / reject a batch (QC hold)
create or replace function public.set_batch_status(p_batch uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_any_role(array['super_admin','director','store_manager','qc_manager']) then raise exception 'You do not have permission to do this'; end if;
  if p_status not in ('available','quarantine','rejected') then raise exception 'Unknown status'; end if;
  update public.stock_batches set status = p_status where id = p_batch;
end $$;
revoke all on function public.set_batch_status(uuid, text) from public, anon;
grant execute on function public.set_batch_status(uuid, text) to authenticated;

-- ---------- B4. ADJUSTMENT (approval ke saath) + PHYSICAL VERIFICATION ----------
create table if not exists public.stock_counts (
  id            uuid primary key default gen_random_uuid(),
  count_no      text not null unique,
  warehouse_id  uuid not null references public.warehouses(id),
  status        text not null default 'open',      -- open, submitted
  remarks       text,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now(),
  submitted_at  timestamptz,
  constraint stock_counts_status_chk check (status in ('open','submitted'))
);
create table if not exists public.stock_count_lines (
  id           uuid primary key default gen_random_uuid(),
  count_id     uuid not null references public.stock_counts(id) on delete cascade,
  batch_id     uuid not null references public.stock_batches(id) on delete cascade,
  system_qty   numeric(14,3) not null,
  counted_qty  numeric(14,3),
  remarks      text
);
create table if not exists public.stock_adjustments (
  id             uuid primary key default gen_random_uuid(),
  adj_no         text not null unique,
  batch_id       uuid not null references public.stock_batches(id),
  item_id        uuid not null references public.items(id),
  qty_change     numeric(14,3) not null,
  reason         text not null,
  source         text not null default 'manual',    -- manual, verification
  count_id       uuid references public.stock_counts(id) on delete set null,
  status         text not null default 'pending',
  requested_by   uuid references public.profiles(id) default auth.uid(),
  decided_by     uuid references public.profiles(id),
  decided_at     timestamptz,
  decision_note  text,
  created_at     timestamptz not null default now(),
  constraint stock_adj_status_chk check (status in ('pending','approved','rejected'))
);

create or replace function public.request_stock_adjustment(p_batch uuid, p_change numeric, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  b    public.stock_batches;
  v_id uuid;
  v_no text;
begin
  if not public.has_any_role(array['super_admin','director','store_manager']) then raise exception 'Only the Store Manager can request adjustments'; end if;
  if coalesce(p_change, 0) = 0 then raise exception 'Enter the quantity to add (+) or remove (−)'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Write the reason'; end if;
  select * into b from public.stock_batches where id = p_batch;
  if not found then raise exception 'Stock batch not found'; end if;
  if b.qty + p_change < 0 then raise exception 'Stock cannot go below zero (current %)', b.qty; end if;
  v_no := public.next_doc_no('adjustment', 'ADJ');
  insert into public.stock_adjustments (adj_no, batch_id, item_id, qty_change, reason) values (v_no, p_batch, b.item_id, p_change, trim(p_reason)) returning id into v_id;
  perform public.notify_roles(public.approver_roles('stock_adjustment'), 'Stock adjustment needs approval: ' || v_no,
    (select name from public.items where id = b.item_id) || ' · ' || case when p_change > 0 then '+' else '' end || p_change || ' · ' || trim(p_reason), '/inventory?tab=adjustments');
  return v_id;
end $$;
revoke all on function public.request_stock_adjustment(uuid, numeric, text) from public, anon;
grant execute on function public.request_stock_adjustment(uuid, numeric, text) to authenticated;

create or replace function public.decide_stock_adjustment(p_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.stock_adjustments;
begin
  if not public.can_approve('stock_adjustment') then raise exception 'You are not an approver for stock adjustments (Admin → Security & approvals)'; end if;
  select * into a from public.stock_adjustments where id = p_id for update;
  if not found or a.status <> 'pending' then raise exception 'This adjustment is not pending'; end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then raise exception 'Write why it is rejected'; end if;
  if p_approve then
    perform public.apply_stock_move(a.batch_id, a.qty_change, 'adjustment', 'adjustment', a.id, a.adj_no, null, null, a.reason);
  end if;
  update public.stock_adjustments set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(trim(p_note), '') where id = p_id;
  perform public.notify_user(a.requested_by, 'Adjustment ' || a.adj_no || case when p_approve then ' approved' else ' rejected' end, nullif(trim(p_note),''), '/inventory?tab=adjustments');
end $$;
revoke all on function public.decide_stock_adjustment(uuid, boolean, text) from public, anon;
grant execute on function public.decide_stock_adjustment(uuid, boolean, text) to authenticated;

create or replace function public.start_stock_count(p_warehouse uuid, p_remarks text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.has_any_role(array['super_admin','director','store_manager']) then raise exception 'Only the Store Manager can start a stock count'; end if;
  insert into public.stock_counts (count_no, warehouse_id, remarks) values (public.next_doc_no('count', 'PV'), p_warehouse, nullif(trim(p_remarks),'')) returning id into v_id;
  insert into public.stock_count_lines (count_id, batch_id, system_qty)
  select v_id, id, qty from public.stock_batches where warehouse_id = p_warehouse and qty > 0;
  return v_id;
end $$;
revoke all on function public.start_stock_count(uuid, text) from public, anon;
grant execute on function public.start_stock_count(uuid, text) to authenticated;

-- Count submit → farak wale batches ke liye adjustment requests (approval ke baad hi stock badlega)
create or replace function public.submit_stock_count(p_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  c public.stock_counts;
  l record;
  n integer := 0;
begin
  if not public.has_any_role(array['super_admin','director','store_manager']) then raise exception 'You do not have permission to do this'; end if;
  select * into c from public.stock_counts where id = p_id for update;
  if not found or c.status <> 'open' then raise exception 'This count is already submitted'; end if;
  if exists (select 1 from public.stock_count_lines where count_id = p_id and counted_qty is null) then raise exception 'Enter the counted quantity for every line'; end if;
  for l in select cl.*, b.item_id, b.qty as now_qty from public.stock_count_lines cl join public.stock_batches b on b.id = cl.batch_id
            where cl.count_id = p_id and cl.counted_qty <> cl.system_qty loop
    insert into public.stock_adjustments (adj_no, batch_id, item_id, qty_change, reason, source, count_id)
    values (public.next_doc_no('adjustment', 'ADJ'), l.batch_id, l.item_id, round(l.counted_qty - l.now_qty, 3),
            'Physical verification ' || c.count_no || coalesce(' · ' || l.remarks, ''), 'verification', p_id);
    n := n + 1;
  end loop;
  update public.stock_counts set status = 'submitted', submitted_at = now() where id = p_id;
  if n > 0 then
    perform public.notify_roles(public.approver_roles('stock_adjustment'), 'Physical verification ' || c.count_no || ': ' || n || ' difference(s)',
                                'Approve the stock adjustments', '/inventory?tab=adjustments');
  end if;
  return n;
end $$;
revoke all on function public.submit_stock_count(uuid) from public, anon;
grant execute on function public.submit_stock_count(uuid) to authenticated;

-- ---------- B5. STOCK SUMMARY (item-wise: on hand, reserved, available, min) ----------
create or replace view public.stock_summary_v with (security_invoker = true) as
  select i.id as item_id, i.item_code, i.name, i.category, i.uom, i.specification, i.min_stock, i.reorder_qty, i.roll_tracked, i.last_rate, i.is_active,
         coalesce(sum(b.qty) filter (where b.status = 'available'), 0) as on_hand,
         coalesce(sum(b.qty) filter (where b.status = 'available' and b.order_id is not null), 0) as reserved,
         coalesce(sum(b.qty) filter (where b.status = 'available' and b.order_id is null), 0) as free_qty,
         coalesce(sum(b.qty) filter (where b.status = 'quarantine'), 0) as quarantine,
         coalesce(sum(b.qty) filter (where b.status = 'rejected'), 0) as rejected,
         coalesce(sum(b.qty * b.rate) filter (where b.status <> 'rejected'), 0) as value,
         count(b.id) filter (where b.qty > 0) as batches,
         max(b.last_move_at) as last_move_at
    from public.items i
    left join public.stock_batches b on b.item_id = i.id and b.qty > 0
   group by i.id;
grant select on public.stock_summary_v to authenticated;

-- =====================================================================
-- PART C — PURCHASE
-- =====================================================================

-- ---------- C1. PURCHASE REQUISITION ----------
create table if not exists public.purchase_requisitions (
  id             uuid primary key default gen_random_uuid(),
  pr_no          text unique,
  source         text not null default 'manual',      -- bom, manual, reorder
  order_id       uuid references public.orders(id) on delete set null,
  required_by    date,
  status         text not null default 'draft',
  remarks        text,
  requested_by   uuid references public.profiles(id) default auth.uid(),
  approved_by    uuid references public.profiles(id),
  approved_at    timestamptz,
  decision_note  text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint pr_status_chk check (status in ('draft','submitted','approved','rejected','closed'))
);
create table if not exists public.pr_lines (
  id              uuid primary key default gen_random_uuid(),
  pr_id           uuid not null references public.purchase_requisitions(id) on delete cascade,
  item_id         uuid not null references public.items(id),
  qty             numeric(14,3) not null,
  required_by     date,
  order_id        uuid references public.orders(id) on delete set null,
  order_style_id  uuid references public.order_styles(id) on delete set null,
  bom_line_id     uuid references public.bom_lines(id) on delete set null,
  ordered_qty     numeric(14,3) not null default 0,
  note            text,
  constraint pr_lines_qty_chk check (qty > 0)
);
create index if not exists pr_lines_pr_idx on public.pr_lines (pr_id);

-- ---------- C2. RFQ + quotations + comparative ----------
create table if not exists public.rfqs (
  id          uuid primary key default gen_random_uuid(),
  rfq_no      text unique,
  pr_id       uuid references public.purchase_requisitions(id) on delete set null,
  title       text,
  due_date    date,
  status      text not null default 'open',            -- open, closed
  created_by  uuid references public.profiles(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  constraint rfqs_status_chk check (status in ('open','closed'))
);
create table if not exists public.rfq_lines (
  id          uuid primary key default gen_random_uuid(),
  rfq_id      uuid not null references public.rfqs(id) on delete cascade,
  item_id     uuid not null references public.items(id),
  qty         numeric(14,3) not null,
  pr_line_id  uuid references public.pr_lines(id) on delete set null,
  note        text
);
create table if not exists public.rfq_vendors (
  rfq_id     uuid not null references public.rfqs(id) on delete cascade,
  vendor_id  uuid not null references public.vendors(id),
  primary key (rfq_id, vendor_id)
);
create table if not exists public.rfq_quotes (
  id           uuid primary key default gen_random_uuid(),
  rfq_line_id  uuid not null references public.rfq_lines(id) on delete cascade,
  vendor_id    uuid not null references public.vendors(id),
  rate         numeric(14,4),
  gst_pct      numeric(5,2),
  lead_days    integer,
  remarks      text,
  is_selected  boolean not null default false,
  constraint rfq_quotes_key unique (rfq_line_id, vendor_id)
);

-- ---------- C3. PURCHASE ORDER ----------
create table if not exists public.purchase_orders (
  id              uuid primary key default gen_random_uuid(),
  po_no           text unique,
  vendor_id       uuid not null references public.vendors(id),
  order_id        uuid references public.orders(id) on delete set null,
  rfq_id          uuid references public.rfqs(id) on delete set null,
  po_date         date not null default current_date,
  delivery_date   date,
  warehouse_id    uuid references public.warehouses(id),
  payment_terms   text,
  terms           text,
  remarks         text,
  status          text not null default 'draft',
  subtotal        numeric(14,2) not null default 0,
  tax_total       numeric(14,2) not null default 0,
  grand_total     numeric(14,2) not null default 0,
  next_followup   date,
  submitted_at    timestamptz,
  approved_by     uuid references public.profiles(id),
  approved_at     timestamptz,
  decision_note   text,
  overdue_alerted_at timestamptz,
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint po_status_chk check (status in ('draft','pending_approval','approved','rejected','sent','partially_received','received','closed','cancelled'))
);
create table if not exists public.po_lines (
  id              uuid primary key default gen_random_uuid(),
  po_id           uuid not null references public.purchase_orders(id) on delete cascade,
  sort_order      integer not null default 0,
  item_id         uuid not null references public.items(id),
  specification   text,
  qty             numeric(14,3) not null,
  rate            numeric(14,4) not null default 0,
  gst_pct         numeric(5,2) not null default 0,
  amount          numeric(14,2) not null default 0,
  tax             numeric(14,2) not null default 0,
  delivery_date   date,
  order_id        uuid references public.orders(id) on delete set null,
  order_style_id  uuid references public.order_styles(id) on delete set null,
  pr_line_id      uuid references public.pr_lines(id) on delete set null,
  received_qty    numeric(14,3) not null default 0,
  accepted_qty    numeric(14,3) not null default 0,
  rejected_qty    numeric(14,3) not null default 0,
  constraint po_lines_qty_chk check (qty > 0 and rate >= 0)
);
create index if not exists po_lines_po_idx on public.po_lines (po_id);
create index if not exists po_lines_item_idx on public.po_lines (item_id, order_id);

create table if not exists public.purchase_events (
  id          bigint generated always as identity primary key,
  doc_type    text not null,            -- pr, rfq, po, grn
  doc_id      uuid not null,
  event       text not null,
  note        text,
  created_by  uuid references public.profiles(id) default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists purchase_events_doc_idx on public.purchase_events (doc_type, doc_id, created_at);

-- ---------- C4. GRN ----------
create table if not exists public.grns (
  id              uuid primary key default gen_random_uuid(),
  grn_no          text not null unique,
  po_id           uuid not null references public.purchase_orders(id),
  vendor_id       uuid not null references public.vendors(id),
  warehouse_id    uuid not null references public.warehouses(id),
  received_date   date not null default current_date,
  challan_no      text,
  invoice_no      text,
  invoice_date    date,
  invoice_amount  numeric(14,2),
  vehicle_no      text,
  remarks         text,
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now()
);
create table if not exists public.grn_lines (
  id             uuid primary key default gen_random_uuid(),
  grn_id         uuid not null references public.grns(id) on delete cascade,
  po_line_id     uuid not null references public.po_lines(id),
  item_id        uuid not null references public.items(id),
  challan_qty    numeric(14,3),
  received_qty   numeric(14,3) not null,
  accepted_qty   numeric(14,3) not null,
  rejected_qty   numeric(14,3) not null default 0,
  reject_reason  text,                       -- damaged, wrong shade, quality …
  excess_qty     numeric(14,3) not null default 0,
  short_qty      numeric(14,3) not null default 0,
  location_id    uuid references public.locations(id) on delete set null
);

-- ---------- C5. numbering, totals, lock ----------
create or replace function public.purchase_docs_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'purchase_requisitions' then
    if new.pr_no is null then new.pr_no := public.next_doc_no('pr', 'PR'); end if;
  elsif tg_table_name = 'rfqs' then
    if new.rfq_no is null then new.rfq_no := public.next_doc_no('rfq', 'RFQ'); end if;
  elsif tg_table_name = 'purchase_orders' then
    if new.po_no is null then new.po_no := public.next_doc_no('po', 'PO'); end if;
  end if;
  return new;
end $$;
drop trigger if exists pr_no on public.purchase_requisitions;
create trigger pr_no before insert on public.purchase_requisitions for each row execute function public.purchase_docs_before_insert();
drop trigger if exists rfq_no on public.rfqs;
create trigger rfq_no before insert on public.rfqs for each row execute function public.purchase_docs_before_insert();
drop trigger if exists po_no on public.purchase_orders;
create trigger po_no before insert on public.purchase_orders for each row execute function public.purchase_docs_before_insert();

-- PO / PR status sirf workflow function se; lines sirf draft mein
create or replace function public.purchase_header_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('app.purchase_workflow', true), '') = 'on' then new.updated_at := now(); return new; end if;
  if tg_op = 'INSERT' then
    new.status := 'draft';
    return new;
  end if;
  if old.status not in ('draft','rejected') then raise exception 'This document is % and locked', replace(old.status, '_', ' '); end if;
  new.status := old.status;
  if tg_table_name = 'purchase_orders' then
    new.po_no := old.po_no; new.approved_by := old.approved_by; new.approved_at := old.approved_at;
    new.subtotal := old.subtotal; new.tax_total := old.tax_total; new.grand_total := old.grand_total;
  else
    new.pr_no := old.pr_no; new.approved_by := old.approved_by; new.approved_at := old.approved_at;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists purchase_orders_guard on public.purchase_orders;
create trigger purchase_orders_guard before insert or update on public.purchase_orders for each row execute function public.purchase_header_guard();
drop trigger if exists purchase_requisitions_guard on public.purchase_requisitions;
create trigger purchase_requisitions_guard before insert or update on public.purchase_requisitions for each row execute function public.purchase_header_guard();

create or replace function public.purchase_lines_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  if coalesce(current_setting('app.purchase_workflow', true), '') = 'on' then
    if tg_table_name = 'po_lines' and tg_op <> 'DELETE' then
      new.amount := round(new.qty * new.rate, 2); new.tax := round(new.qty * new.rate * new.gst_pct / 100, 2);
    end if;
    return coalesce(new, old);
  end if;
  if tg_table_name = 'po_lines' then
    select status into v_status from public.purchase_orders where id = coalesce(new.po_id, old.po_id);
  else
    select status into v_status from public.purchase_requisitions where id = coalesce(new.pr_id, old.pr_id);
  end if;
  if v_status is not null and v_status not in ('draft','rejected') then raise exception 'This document is % and locked', replace(v_status, '_', ' '); end if;
  if tg_table_name = 'po_lines' and tg_op <> 'DELETE' then
    new.amount := round(new.qty * new.rate, 2); new.tax := round(new.qty * new.rate * new.gst_pct / 100, 2);
    if tg_op = 'UPDATE' then new.received_qty := old.received_qty; new.accepted_qty := old.accepted_qty; new.rejected_qty := old.rejected_qty;
    else new.received_qty := 0; new.accepted_qty := 0; new.rejected_qty := 0; end if;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists po_lines_guard on public.po_lines;
create trigger po_lines_guard before insert or update or delete on public.po_lines for each row execute function public.purchase_lines_guard();
drop trigger if exists pr_lines_guard on public.pr_lines;
create trigger pr_lines_guard before insert or update or delete on public.pr_lines for each row execute function public.purchase_lines_guard();

-- PO totals + PR "ordered qty"
create or replace function public.po_lines_after_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_po uuid := coalesce(new.po_id, old.po_id);
  v_pr uuid;
  v_prev text := current_setting('app.purchase_workflow', true);
begin
  perform set_config('app.purchase_workflow', 'on', true);
  update public.purchase_orders p set
    subtotal = coalesce((select sum(amount) from public.po_lines where po_id = v_po), 0),
    tax_total = coalesce((select sum(tax) from public.po_lines where po_id = v_po), 0),
    grand_total = coalesce((select sum(amount + tax) from public.po_lines where po_id = v_po), 0)
   where p.id = v_po;
  foreach v_pr in array array[new.pr_line_id, old.pr_line_id] loop
    if v_pr is not null then
      update public.pr_lines set ordered_qty = coalesce((select sum(l.qty) from public.po_lines l join public.purchase_orders p on p.id = l.po_id
                                                           where l.pr_line_id = v_pr and p.status <> 'cancelled'), 0) where id = v_pr;
    end if;
  end loop;
  perform set_config('app.purchase_workflow', coalesce(v_prev, 'off'), true);
  return null;
end $$;
drop trigger if exists po_lines_after_change on public.po_lines;
create trigger po_lines_after_change after insert or update or delete on public.po_lines for each row execute function public.po_lines_after_change();

-- ---------- C6. APPROVAL MATRIX (amount based) ----------
alter table public.approval_matrix add column if not exists max_amount numeric(14,2);
insert into public.approval_matrix (doc_type, label, approver_roles, is_live, sort_order, max_amount) values
  ('purchase_requisition', 'Purchase requisition (PR)', array['director','purchase_manager'], true, 4, null),
  ('purchase_order_small', 'Purchase order up to limit', array['purchase_manager'], true, 5, 50000)
on conflict (doc_type) do nothing;
update public.approval_matrix set is_live = true, label = 'Purchase order (any amount)' where doc_type = 'purchase_order';
update public.approval_matrix set is_live = true, label = 'Stock adjustment' where doc_type = 'stock_adjustment';
update public.approval_matrix set sort_order = 6 where doc_type = 'purchase_order';
update public.approval_matrix set sort_order = 7 where doc_type = 'stock_adjustment';
update public.approval_matrix set sort_order = 8 where doc_type = 'shipment_release';

create or replace function public.can_approve_po(p_amount numeric)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_approve('purchase_order')
      or (public.can_approve('purchase_order_small')
          and p_amount <= coalesce((select max_amount from public.approval_matrix where doc_type = 'purchase_order_small'), 0));
$$;
grant execute on function public.can_approve_po(numeric) to authenticated;

-- ---------- C7. MATERIAL REQUIREMENT vs STOCK (PDF p.12) ----------
-- Approved BOM ki har line: required, issued, order ke liye stock, PO mein aana baaki, PR mein, free stock, shortage
create or replace function public.material_requirements(p_order uuid default null)
returns table (order_id uuid, order_no text, order_style_id uuid, style_no text, bom_id uuid, bom_no text, bom_line_id uuid,
               item_id uuid, item_name text, uom text, required numeric, issued numeric, reserved_stock numeric,
               on_order numeric, in_pr numeric, free_stock numeric, shortage numeric, required_by date)
language plpgsql stable security definer set search_path = '' as $$
declare b record;
begin
  if not public.has_any_role(array['super_admin','director','merchandiser','purchase_manager','store_manager','ppc_manager','accounts_manager']) then return; end if;
  for b in select bm.id, bm.bom_no, bm.order_id, bm.order_style_id, o.order_no, s.style_no, o.ex_factory_date
             from public.boms bm join public.orders o on o.id = bm.order_id join public.order_styles s on s.id = bm.order_style_id
            where bm.status = 'approved' and (p_order is null or bm.order_id = p_order) and o.status not in ('shipped','closed') loop
    return query
      select b.order_id, b.order_no, b.order_style_id, b.style_no, b.id, b.bom_no, l.id, l.item_id,
             coalesce(it.name, l.item_name), r.uom, r.required_qty,
             coalesce((select -sum(m.qty) from public.stock_moves m where m.order_style_id = b.order_style_id and m.item_id = l.item_id and m.doc_type in ('issue','return')), 0),
             coalesce((select sum(sb.qty) from public.stock_batches sb where sb.item_id = l.item_id and sb.order_id = b.order_id and sb.status = 'available'), 0),
             coalesce((select sum(pl.qty - pl.accepted_qty) from public.po_lines pl join public.purchase_orders po on po.id = pl.po_id
                        where pl.item_id = l.item_id and pl.order_id = b.order_id and po.status in ('draft','pending_approval','approved','sent','partially_received')
                          and pl.qty > pl.accepted_qty), 0),
             coalesce((select sum(pl.qty - pl.ordered_qty) from public.pr_lines pl join public.purchase_requisitions pr on pr.id = pl.pr_id
                        where pl.item_id = l.item_id and pl.order_id = b.order_id and pr.status in ('draft','submitted','approved') and pl.qty > pl.ordered_qty), 0),
             coalesce((select sum(sb.qty) from public.stock_batches sb where sb.item_id = l.item_id and sb.order_id is null and sb.status = 'available'), 0),
             0::numeric, b.ex_factory_date - 45
        from public.bom_lines l
        join public.bom_requirements(b.id) r on r.line_id = l.id
        left join public.items it on it.id = l.item_id
       where l.bom_id = b.id;
  end loop;
end $$;
-- shortage alag se (upar ke columns se)
create or replace function public.material_shortages(p_order uuid default null)
returns table (order_id uuid, order_no text, order_style_id uuid, style_no text, bom_id uuid, bom_no text, bom_line_id uuid,
               item_id uuid, item_name text, uom text, required numeric, issued numeric, reserved_stock numeric,
               on_order numeric, in_pr numeric, free_stock numeric, shortage numeric, required_by date)
language sql stable security definer set search_path = '' as $$
  select order_id, order_no, order_style_id, style_no, bom_id, bom_no, bom_line_id, item_id, item_name, uom, required, issued, reserved_stock,
         on_order, in_pr, free_stock, greatest(round(required - issued - reserved_stock - on_order - in_pr, 3), 0), required_by
    from public.material_requirements(p_order);
$$;
revoke all on function public.material_requirements(uuid) from public, anon;
grant execute on function public.material_requirements(uuid) to authenticated;
revoke all on function public.material_shortages(uuid) from public, anon;
grant execute on function public.material_shortages(uuid) to authenticated;

-- BOM line ke liye item master record (na ho to bana do aur jod do)
create or replace function public.ensure_bom_item(p_line uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  l    public.bom_lines;
  v_id uuid;
begin
  select * into l from public.bom_lines where id = p_line;
  if l.item_id is not null then return l.item_id; end if;
  select id into v_id from public.items where lower(name) = lower(l.item_name) and coalesce(lower(specification),'') = coalesce(lower(l.specification),'') and uom = l.uom limit 1;
  if v_id is null then
    insert into public.items (name, category, component_type, uom, specification, roll_tracked, last_rate)
    values (l.item_name,
            case when l.component_type in ('main_fabric','lining','interlining') then 'fabric' when l.component_type = 'packing' then 'packing' else 'trims' end,
            l.component_type, l.uom, l.specification, l.component_type in ('main_fabric','lining') and l.uom in ('m','yd','kg'), nullif(l.rate, 0))
    returning id into v_id;
  end if;
  perform set_config('app.bom_workflow', 'on', true);
  update public.bom_lines set item_id = v_id where bom_id in (select id from public.boms where bom_no = (select bom_no from public.boms where id = l.bom_id))
     and lower(item_name) = lower(l.item_name) and coalesce(lower(specification),'') = coalesce(lower(l.specification),'') and item_id is null;
  perform set_config('app.bom_workflow', 'off', true);
  return v_id;
end $$;
revoke all on function public.ensure_bom_item(uuid) from public, anon, authenticated;

-- Approved BOM → item master link (sab lines) — Purchase/Store requirement dekh sakein
create or replace function public.link_bom_items(p_bom uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare l record; n integer := 0;
begin
  if not public.has_any_role(array['super_admin','director','merchandiser','purchase_manager','store_manager']) then raise exception 'You do not have permission to do this'; end if;
  for l in select id from public.bom_lines where bom_id = p_bom and item_id is null loop
    perform public.ensure_bom_item(l.id); n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.link_bom_items(uuid) from public, anon;
grant execute on function public.link_bom_items(uuid) to authenticated;

-- BOM approve hote hi items link (PDF p.12 automation ko poora karne ke liye)
create or replace function public.boms_link_items_on_approve()
returns trigger language plpgsql security definer set search_path = '' as $$
declare l record;
begin
  if new.status = 'approved' and old.status <> 'approved' then
    for l in select id from public.bom_lines where bom_id = new.id and item_id is null loop
      perform public.ensure_bom_item(l.id);
    end loop;
  end if;
  return null;
end $$;
drop trigger if exists boms_link_items on public.boms;
create trigger boms_link_items after update of status on public.boms for each row execute function public.boms_link_items_on_approve();

-- Shortage se PR (ek order ke liye, ya sab orders)
create or replace function public.create_pr_from_shortage(p_order uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id  uuid;
  s     record;
  n     integer := 0;
begin
  if not public.has_any_role(array['super_admin','director','merchandiser','purchase_manager','store_manager']) then raise exception 'You do not have permission to do this'; end if;
  perform set_config('app.purchase_workflow', 'on', true);
  for s in select * from public.material_shortages(p_order) where shortage > 0 loop
    if s.item_id is null then perform public.ensure_bom_item(s.bom_line_id); s.item_id := (select item_id from public.bom_lines where id = s.bom_line_id); end if;
    if v_id is null then
      insert into public.purchase_requisitions (source, order_id, required_by, status, remarks)
      values ('bom', p_order, s.required_by, 'submitted', 'From approved BOM shortage') returning id into v_id;
    end if;
    insert into public.pr_lines (pr_id, item_id, qty, required_by, order_id, order_style_id, bom_line_id, note)
    values (v_id, s.item_id, s.shortage, s.required_by, s.order_id, s.order_style_id, s.bom_line_id, s.order_no || ' · ' || s.style_no || ' · ' || s.bom_no);
    n := n + 1;
  end loop;
  perform set_config('app.purchase_workflow', 'off', true);
  if v_id is null then raise exception 'No shortage — stock, open POs and PRs already cover the requirement'; end if;
  insert into public.purchase_events (doc_type, doc_id, event, note) values ('pr', v_id, 'created', n || ' line(s) from BOM shortage');
  perform public.notify_roles(public.approver_roles('purchase_requisition'), 'PR needs approval: ' || (select pr_no from public.purchase_requisitions where id = v_id),
                              n || ' material line(s) from BOM shortage', '/purchase/pr/' || v_id);
  return v_id;
end $$;
revoke all on function public.create_pr_from_shortage(uuid) from public, anon;
grant execute on function public.create_pr_from_shortage(uuid) to authenticated;

-- ---------- C8. PR workflow ----------
create or replace function public.pr_action(p_id uuid, p_action text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.purchase_requisitions;
begin
  select * into r from public.purchase_requisitions where id = p_id for update;
  if not found then raise exception 'PR not found'; end if;
  perform set_config('app.purchase_workflow', 'on', true);
  if p_action = 'submit' then
    if not public.has_any_role(array['super_admin','director','merchandiser','purchase_manager','store_manager']) then raise exception 'You do not have permission to do this'; end if;
    if r.status not in ('draft','rejected') then raise exception 'Only a draft PR can be submitted'; end if;
    if not exists (select 1 from public.pr_lines where pr_id = p_id) then raise exception 'Add at least one line'; end if;
    update public.purchase_requisitions set status = 'submitted' where id = p_id;
    perform public.notify_roles(public.approver_roles('purchase_requisition'), 'PR needs approval: ' || r.pr_no, nullif(trim(p_note),''), '/purchase/pr/' || p_id);
  elsif p_action in ('approve','reject') then
    if not public.can_approve('purchase_requisition') then raise exception 'You are not an approver for PRs (Admin → Security & approvals)'; end if;
    if r.status <> 'submitted' then raise exception 'This PR is not waiting for approval'; end if;
    if p_action = 'reject' and coalesce(trim(p_note),'') = '' then raise exception 'Write why it is rejected'; end if;
    update public.purchase_requisitions set status = case when p_action = 'approve' then 'approved' else 'rejected' end,
           approved_by = case when p_action = 'approve' then auth.uid() end, approved_at = case when p_action = 'approve' then now() end,
           decision_note = nullif(trim(p_note),'') where id = p_id;
    perform public.notify_user(r.requested_by, 'PR ' || r.pr_no || case when p_action = 'approve' then ' approved' else ' rejected' end, nullif(trim(p_note),''), '/purchase/pr/' || p_id);
    if p_action = 'approve' then perform public.notify_roles(array['purchase_manager'], 'PR approved: ' || r.pr_no, 'Send RFQ or create PO', '/purchase/pr/' || p_id); end if;
  elsif p_action = 'close' then
    if not public.has_any_role(array['super_admin','director','purchase_manager']) then raise exception 'You do not have permission to do this'; end if;
    update public.purchase_requisitions set status = 'closed', decision_note = coalesce(nullif(trim(p_note),''), decision_note) where id = p_id;
  else raise exception 'Unknown action'; end if;
  insert into public.purchase_events (doc_type, doc_id, event, note) values ('pr', p_id, p_action, nullif(trim(p_note),''));
  perform set_config('app.purchase_workflow', 'off', true);
end $$;
revoke all on function public.pr_action(uuid, text, text) from public, anon;
grant execute on function public.pr_action(uuid, text, text) to authenticated;

-- ---------- C9. RFQ from PR, PO from RFQ / PR ----------
create or replace function public.create_rfq(p_pr uuid, p_vendors uuid[], p_due date default null, p_lines uuid[] default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.purchase_requisitions; v_id uuid;
begin
  if not public.has_any_role(array['super_admin','director','purchase_manager']) then raise exception 'Only Purchase can send RFQs'; end if;
  select * into r from public.purchase_requisitions where id = p_pr;
  if not found or r.status <> 'approved' then raise exception 'RFQ can be made only from an approved PR'; end if;
  if coalesce(array_length(p_vendors, 1), 0) = 0 then raise exception 'Select at least one vendor'; end if;
  insert into public.rfqs (pr_id, title, due_date) values (p_pr, 'For ' || r.pr_no, p_due) returning id into v_id;
  insert into public.rfq_lines (rfq_id, item_id, qty, pr_line_id)
  select v_id, item_id, qty - ordered_qty, id from public.pr_lines where pr_id = p_pr and qty > ordered_qty and (p_lines is null or id = any (p_lines));
  insert into public.rfq_vendors (rfq_id, vendor_id) select v_id, unnest(p_vendors) on conflict do nothing;
  insert into public.rfq_quotes (rfq_line_id, vendor_id) select l.id, v.vendor_id from public.rfq_lines l cross join public.rfq_vendors v where l.rfq_id = v_id and v.rfq_id = v_id;
  insert into public.purchase_events (doc_type, doc_id, event, note) values ('rfq', v_id, 'created', array_length(p_vendors, 1) || ' vendor(s)');
  return v_id;
end $$;
revoke all on function public.create_rfq(uuid, uuid[], date, uuid[]) from public, anon;
grant execute on function public.create_rfq(uuid, uuid[], date, uuid[]) to authenticated;

-- Selected quotes → har vendor ka ek draft PO
create or replace function public.rfq_create_pos(p_rfq uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v record;
  v_po uuid;
  n integer := 0;
  q public.rfqs;
begin
  if not public.has_any_role(array['super_admin','director','purchase_manager']) then raise exception 'Only Purchase can create POs'; end if;
  select * into q from public.rfqs where id = p_rfq for update;
  if q.status <> 'open' then raise exception 'This RFQ is closed'; end if;
  if not exists (select 1 from public.rfq_quotes qq join public.rfq_lines l on l.id = qq.rfq_line_id where l.rfq_id = p_rfq and qq.is_selected) then
    raise exception 'Select a vendor for at least one line (comparative statement)';
  end if;
  for v in select distinct qq.vendor_id from public.rfq_quotes qq join public.rfq_lines l on l.id = qq.rfq_line_id where l.rfq_id = p_rfq and qq.is_selected loop
    insert into public.purchase_orders (vendor_id, rfq_id, order_id, payment_terms, warehouse_id, delivery_date)
    select v.vendor_id, p_rfq, (select pr.order_id from public.purchase_requisitions pr where pr.id = q.pr_id),
           (select payment_terms from public.vendors where id = v.vendor_id), (select id from public.warehouses where code = 'MAIN'),
           current_date + coalesce((select max(qq.lead_days) from public.rfq_quotes qq join public.rfq_lines l on l.id = qq.rfq_line_id
                                     where l.rfq_id = p_rfq and qq.is_selected and qq.vendor_id = v.vendor_id), 14)
    returning id into v_po;
    insert into public.po_lines (po_id, sort_order, item_id, specification, qty, rate, gst_pct, order_id, order_style_id, pr_line_id)
    select v_po, row_number() over (), l.item_id, it.specification, l.qty, coalesce(qq.rate, 0), coalesce(qq.gst_pct, it.gst_pct), pl.order_id, pl.order_style_id, l.pr_line_id
      from public.rfq_lines l join public.rfq_quotes qq on qq.rfq_line_id = l.id and qq.vendor_id = v.vendor_id and qq.is_selected
      join public.items it on it.id = l.item_id left join public.pr_lines pl on pl.id = l.pr_line_id
     where l.rfq_id = p_rfq;
    insert into public.purchase_events (doc_type, doc_id, event, note) values ('po', v_po, 'created', 'From ' || q.rfq_no);
    n := n + 1;
  end loop;
  update public.rfqs set status = 'closed' where id = p_rfq;
  insert into public.purchase_events (doc_type, doc_id, event, note) values ('rfq', p_rfq, 'closed', n || ' PO(s) created');
  return n;
end $$;
revoke all on function public.rfq_create_pos(uuid) from public, anon;
grant execute on function public.rfq_create_pos(uuid) to authenticated;

-- RFQ ke bina seedha PO (approved PR ki lines, ek vendor)
create or replace function public.create_po_from_pr(p_pr uuid, p_vendor uuid, p_lines uuid[] default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.purchase_requisitions; v_po uuid;
begin
  if not public.has_any_role(array['super_admin','director','purchase_manager']) then raise exception 'Only Purchase can create POs'; end if;
  select * into r from public.purchase_requisitions where id = p_pr;
  if not found or r.status <> 'approved' then raise exception 'PO can be made only from an approved PR'; end if;
  insert into public.purchase_orders (vendor_id, order_id, payment_terms, warehouse_id, delivery_date)
  values (p_vendor, r.order_id, (select payment_terms from public.vendors where id = p_vendor), (select id from public.warehouses where code = 'MAIN'), r.required_by)
  returning id into v_po;
  insert into public.po_lines (po_id, sort_order, item_id, specification, qty, rate, gst_pct, order_id, order_style_id, pr_line_id, delivery_date)
  select v_po, row_number() over (), l.item_id, it.specification, l.qty - l.ordered_qty, coalesce(it.last_rate, 0), it.gst_pct, l.order_id, l.order_style_id, l.id, l.required_by
    from public.pr_lines l join public.items it on it.id = l.item_id
   where l.pr_id = p_pr and l.qty > l.ordered_qty and (p_lines is null or l.id = any (p_lines));
  if not exists (select 1 from public.po_lines where po_id = v_po) then raise exception 'Everything in this PR is already ordered'; end if;
  insert into public.purchase_events (doc_type, doc_id, event, note) values ('po', v_po, 'created', 'From ' || r.pr_no);
  return v_po;
end $$;
revoke all on function public.create_po_from_pr(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.create_po_from_pr(uuid, uuid, uuid[]) to authenticated;

-- ---------- C10. PO workflow ----------
create or replace function public.po_action(p_id uuid, p_action text, p_note text default null, p_date date default null)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.purchase_orders; v_vendor text;
begin
  select * into p from public.purchase_orders where id = p_id for update;
  if not found then raise exception 'PO not found'; end if;
  select name into v_vendor from public.vendors where id = p.vendor_id;
  perform set_config('app.purchase_workflow', 'on', true);
  if p_action = 'submit' then
    if not public.has_any_role(array['super_admin','director','purchase_manager']) then raise exception 'You do not have permission to do this'; end if;
    if p.status not in ('draft','rejected') then raise exception 'Only a draft PO can be submitted'; end if;
    if not exists (select 1 from public.po_lines where po_id = p_id) then raise exception 'Add at least one line'; end if;
    if exists (select 1 from public.po_lines where po_id = p_id and rate <= 0) then raise exception 'Every line needs a rate'; end if;
    if p.delivery_date is null then raise exception 'Enter the expected delivery date'; end if;
    update public.purchase_orders set status = 'pending_approval', submitted_at = now(), decision_note = null where id = p_id;
    perform public.notify_roles(
      case when p.grand_total <= coalesce((select max_amount from public.approval_matrix where doc_type = 'purchase_order_small'), 0)
           then public.approver_roles('purchase_order_small') || public.approver_roles('purchase_order') else public.approver_roles('purchase_order') end,
      'PO needs approval: ' || p.po_no, v_vendor || ' · ₹' || to_char(p.grand_total, 'FM99,99,99,990.00'), '/purchase/po/' || p_id);
  elsif p_action in ('approve','reject') then
    if not public.can_approve_po(p.grand_total) then
      raise exception 'This PO (₹%) needs a higher approver (Admin → Security & approvals)', to_char(p.grand_total, 'FM99,99,99,990');
    end if;
    if p.status <> 'pending_approval' then raise exception 'This PO is not waiting for approval'; end if;
    if p_action = 'reject' and coalesce(trim(p_note),'') = '' then raise exception 'Write why it is rejected'; end if;
    update public.purchase_orders set status = case when p_action = 'approve' then 'approved' else 'rejected' end,
           approved_by = case when p_action = 'approve' then auth.uid() end, approved_at = case when p_action = 'approve' then now() end,
           decision_note = nullif(trim(p_note),'') where id = p_id;
    perform public.notify_user(p.created_by, 'PO ' || p.po_no || case when p_action = 'approve' then ' approved' else ' sent back' end, nullif(trim(p_note),''), '/purchase/po/' || p_id);
  elsif p_action = 'send' then
    if not public.has_any_role(array['super_admin','director','purchase_manager']) then raise exception 'You do not have permission to do this'; end if;
    if p.status <> 'approved' then raise exception 'Only an approved PO can be sent to the vendor'; end if;
    update public.purchase_orders set status = 'sent', next_followup = coalesce(p_date, p.delivery_date - 3) where id = p_id;
  elsif p_action = 'followup' then
    if not public.has_any_role(array['super_admin','director','purchase_manager']) then raise exception 'You do not have permission to do this'; end if;
    if coalesce(trim(p_note),'') = '' then raise exception 'Write what the vendor said'; end if;
    update public.purchase_orders set next_followup = p_date where id = p_id;
  elsif p_action = 'cancel' then
    if not public.has_any_role(array['super_admin','director','purchase_manager']) then raise exception 'You do not have permission to do this'; end if;
    if exists (select 1 from public.po_lines where po_id = p_id and received_qty > 0) then raise exception 'Material is already received — short-close the PO instead'; end if;
    if coalesce(trim(p_note),'') = '' then raise exception 'Write why it is cancelled'; end if;
    update public.purchase_orders set status = 'cancelled' where id = p_id;
    update public.po_lines set qty = qty where po_id = p_id;  -- PR ordered qty refresh
  elsif p_action = 'close' then
    if not public.has_any_role(array['super_admin','director','purchase_manager']) then raise exception 'You do not have permission to do this'; end if;
    if p.status not in ('sent','approved','partially_received') then raise exception 'This PO cannot be short-closed'; end if;
    if coalesce(trim(p_note),'') = '' then raise exception 'Write why the balance is not needed'; end if;
    update public.purchase_orders set status = 'closed' where id = p_id;
  else raise exception 'Unknown action'; end if;
  insert into public.purchase_events (doc_type, doc_id, event, note)
  values ('po', p_id, p_action, nullif(concat_ws(' · ', nullif(trim(p_note),''), case when p_date is not null then 'next follow-up ' || to_char(p_date, 'DD Mon') end), ''));
  perform set_config('app.purchase_workflow', 'off', true);
end $$;
revoke all on function public.po_action(uuid, text, text, date) from public, anon;
grant execute on function public.po_action(uuid, text, text, date) to authenticated;

-- ---------- C11. GRN → stock ----------
-- p: {po_id, warehouse_id, received_date, challan_no, invoice_no, invoice_date, invoice_amount, vehicle_no, remarks,
--     lines:[{po_line_id, challan_qty, received_qty, accepted_qty, rejected_qty, reject_reason, location_id,
--             rolls:[{roll_no, lot_no, shade, color, width, gsm, length, supplier_batch}]}]}
create or replace function public.post_grn(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  po      public.purchase_orders;
  pl      public.po_lines;
  it      public.items;
  x       jsonb;
  r       jsonb;
  v_id    uuid;
  v_no    text;
  v_b     uuid;
  v_wh    uuid := nullif(p->>'warehouse_id','')::uuid;
  v_rec   numeric; v_acc numeric; v_rej numeric; v_bal numeric; v_roll numeric;
  v_any   boolean := false;
  v_excess boolean := false;
begin
  if not public.has_any_role(array['super_admin','director','store_manager','purchase_manager']) then raise exception 'Only Store / Purchase can make a GRN'; end if;
  select * into po from public.purchase_orders where id = (p->>'po_id')::uuid for update;
  if not found then raise exception 'PO not found'; end if;
  if po.status not in ('approved','sent','partially_received') then raise exception 'Material can be received only against an approved PO (this one is %)', replace(po.status, '_', ' '); end if;
  if v_wh is null then v_wh := po.warehouse_id; end if;
  if v_wh is null then raise exception 'Select the warehouse'; end if;

  v_no := public.next_doc_no('grn', 'GRN');
  insert into public.grns (grn_no, po_id, vendor_id, warehouse_id, received_date, challan_no, invoice_no, invoice_date, invoice_amount, vehicle_no, remarks)
  values (v_no, po.id, po.vendor_id, v_wh, coalesce(nullif(p->>'received_date','')::date, current_date), nullif(trim(p->>'challan_no'),''),
          nullif(trim(p->>'invoice_no'),''), nullif(p->>'invoice_date','')::date, nullif(p->>'invoice_amount','')::numeric, nullif(trim(p->>'vehicle_no'),''), nullif(trim(p->>'remarks'),''))
  returning id into v_id;

  for x in select * from jsonb_array_elements(coalesce(p->'lines','[]'::jsonb)) loop
    v_rec := coalesce(nullif(x->>'received_qty','')::numeric, 0);
    if v_rec <= 0 then continue; end if;
    v_any := true;
    select * into pl from public.po_lines where id = (x->>'po_line_id')::uuid and po_id = po.id for update;
    if not found then raise exception 'PO line not found'; end if;
    select * into it from public.items where id = pl.item_id;
    v_acc := coalesce(nullif(x->>'accepted_qty','')::numeric, v_rec);
    v_rej := coalesce(nullif(x->>'rejected_qty','')::numeric, 0);
    if abs(v_acc + v_rej - v_rec) > 0.0005 then raise exception '%: accepted + rejected must equal received (% + % ≠ %)', it.name, v_acc, v_rej, v_rec; end if;
    if v_rej > 0 and coalesce(trim(x->>'reject_reason'),'') = '' then raise exception '%: write the rejection reason (damaged, shade, quality…)', it.name; end if;
    v_bal := pl.qty - pl.accepted_qty;
    if v_acc > v_bal + 0.0005 then v_excess := true; end if;

    insert into public.grn_lines (grn_id, po_line_id, item_id, challan_qty, received_qty, accepted_qty, rejected_qty, reject_reason, excess_qty, short_qty, location_id)
    values (v_id, pl.id, pl.item_id, nullif(x->>'challan_qty','')::numeric, v_rec, v_acc, v_rej, nullif(trim(x->>'reject_reason'),''),
            greatest(v_acc - v_bal, 0), greatest(coalesce(nullif(x->>'challan_qty','')::numeric, v_rec) - v_rec, 0), nullif(x->>'location_id','')::uuid);

    -- accepted → stock (fabric: roll-wise)
    if v_acc > 0 then
      if it.roll_tracked then
        if jsonb_array_length(coalesce(x->'rolls','[]'::jsonb)) = 0 then raise exception '%: enter the rolls (roll no, lot, shade, length)', it.name; end if;
        select coalesce(sum(nullif(rr->>'length','')::numeric), 0) into v_roll from jsonb_array_elements(x->'rolls') rr;
        if abs(v_roll - v_acc) > 0.01 then raise exception '%: total roll length (%) must equal accepted qty (%)', it.name, v_roll, v_acc; end if;
        for r in select * from jsonb_array_elements(x->'rolls') loop
          if coalesce(trim(r->>'roll_no'),'') = '' or coalesce(trim(r->>'shade'),'') = '' or coalesce(trim(r->>'lot_no'),'') = '' then
            raise exception '%: every roll needs roll no, lot and shade', it.name;
          end if;
          insert into public.stock_batches (item_id, warehouse_id, location_id, order_id, roll_no, lot_no, shade, color, width, gsm, supplier_batch, rate, grn_id, received_date)
          values (it.id, v_wh, nullif(x->>'location_id','')::uuid, pl.order_id, trim(r->>'roll_no'), trim(r->>'lot_no'), trim(r->>'shade'),
                  nullif(trim(r->>'color'),''), nullif(trim(r->>'width'),''), nullif(trim(r->>'gsm'),''), nullif(trim(r->>'supplier_batch'),''), pl.rate, v_id,
                  coalesce(nullif(p->>'received_date','')::date, current_date))
          returning id into v_b;
          perform public.apply_stock_move(v_b, (r->>'length')::numeric, 'inward', 'grn', v_id, v_no, pl.order_id, pl.order_style_id, po.po_no);
        end loop;
      else
        insert into public.stock_batches (item_id, warehouse_id, location_id, order_id, lot_no, rate, grn_id, received_date)
        values (it.id, v_wh, nullif(x->>'location_id','')::uuid, pl.order_id, v_no, pl.rate, v_id, coalesce(nullif(p->>'received_date','')::date, current_date))
        returning id into v_b;
        perform public.apply_stock_move(v_b, v_acc, 'inward', 'grn', v_id, v_no, pl.order_id, pl.order_style_id, po.po_no);
      end if;
    end if;
    -- rejected → "rejected stock" (vendor ko wapas / debit note)
    if v_rej > 0 then
      insert into public.stock_batches (item_id, warehouse_id, order_id, lot_no, rate, status, grn_id, received_date)
      values (it.id, v_wh, pl.order_id, v_no || '-REJ', pl.rate, 'rejected', v_id, coalesce(nullif(p->>'received_date','')::date, current_date))
      returning id into v_b;
      perform public.apply_stock_move(v_b, v_rej, 'inward', 'grn', v_id, v_no, pl.order_id, pl.order_style_id, 'Rejected: ' || trim(x->>'reject_reason'));
    end if;

    perform set_config('app.purchase_workflow', 'on', true);
    update public.po_lines set received_qty = received_qty + v_rec, accepted_qty = accepted_qty + v_acc, rejected_qty = rejected_qty + v_rej where id = pl.id;
    update public.items set last_rate = pl.rate where id = it.id;
  end loop;
  if not v_any then raise exception 'Enter the received quantity for at least one line'; end if;

  perform set_config('app.purchase_workflow', 'on', true);
  update public.purchase_orders set status = case when not exists (select 1 from public.po_lines where po_id = po.id and accepted_qty < qty - 0.0005)
                                                  then 'received' else 'partially_received' end where id = po.id;
  perform set_config('app.purchase_workflow', 'off', true);
  insert into public.purchase_events (doc_type, doc_id, event, note) values ('po', po.id, 'grn', v_no || case when v_excess then ' · excess received' else '' end);
  perform public.notify_user(po.created_by, 'Material received: ' || po.po_no, v_no, '/purchase/po/' || po.id);
  if po.order_id is not null then
    perform public.notify_user((select merchandiser_id from public.orders where id = po.order_id), 'Material received for ' || (select order_no from public.orders where id = po.order_id),
                               v_no || ' · ' || (select name from public.vendors where id = po.vendor_id), '/inventory');
  end if;
  return v_id;
end $$;
revoke all on function public.post_grn(jsonb) from public, anon;
grant execute on function public.post_grn(jsonb) to authenticated;

-- ---------- C12. ALERTS: PO delivery overdue, reorder level ----------
create or replace function public.notify_purchase_alerts()
returns integer language plpgsql security definer set search_path = '' as $$
declare x record; n integer := 0;
begin
  for x in select p.id, p.po_no, p.delivery_date, p.created_by, v.name as vendor from public.purchase_orders p join public.vendors v on v.id = p.vendor_id
            where p.status in ('approved','sent','partially_received') and p.delivery_date < current_date and p.overdue_alerted_at is null loop
    perform public.notify_roles(array['purchase_manager'], 'PO delivery overdue: ' || x.po_no, x.vendor || ' · was due ' || to_char(x.delivery_date, 'DD Mon'), '/purchase/po/' || x.id);
    perform public.notify_user(x.created_by, 'PO delivery overdue: ' || x.po_no, x.vendor || ' · was due ' || to_char(x.delivery_date, 'DD Mon'), '/purchase/po/' || x.id);
    perform set_config('app.purchase_workflow', 'on', true);
    update public.purchase_orders set overdue_alerted_at = now() where id = x.id;
    perform set_config('app.purchase_workflow', 'off', true);
    n := n + 1;
  end loop;
  for x in select s.item_id, s.name, s.free_qty, s.min_stock, s.uom from public.stock_summary_v s join public.items i on i.id = s.item_id
            where s.is_active and s.min_stock > 0 and s.free_qty < s.min_stock
              and (i.reorder_alerted_at is null or i.reorder_alerted_at < now() - interval '7 days') loop
    perform public.notify_roles(array['purchase_manager','store_manager'], 'Reorder: ' || x.name,
                                'Free stock ' || x.free_qty || ' ' || x.uom || ' (minimum ' || x.min_stock || ')', '/inventory');
    update public.items set reorder_alerted_at = now() where id = x.item_id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.notify_purchase_alerts() from public, anon, authenticated;

create or replace function public.run_overdue_checks()
returns integer language sql security definer set search_path = '' as $$
  select public.notify_overdue_samples() + public.notify_tna_alerts() + public.notify_purchase_alerts();
$$;
revoke all on function public.run_overdue_checks() from public, anon;
grant execute on function public.run_overdue_checks() to authenticated;

-- =====================================================================
-- PART D — RLS
-- =====================================================================
-- Inventory dekh sakte hain: Super Admin, Director, Merchandiser, Purchase, Store, PPC, Production, Cutting, QC, Accounts
-- Purchase dekh sakte hain: Super Admin, Director, Purchase, Store, Merchandiser, Accounts
-- Stock sirf functions se badalta hai (GRN, issue, return, transfer, adjustment) — koi direct edit nahi
do $$
declare t text;
begin
  foreach t in array array['vendors','items','warehouses','locations','stock_batches','stock_moves','stock_issues','stock_returns',
                           'stock_counts','stock_count_lines','stock_adjustments','purchase_requisitions','pr_lines','rfqs','rfq_lines',
                           'rfq_vendors','rfq_quotes','purchase_orders','po_lines','purchase_events','grns','grn_lines'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
  end loop;
  foreach t in array array['items','warehouses','locations','stock_batches','stock_moves','stock_issues','stock_returns','stock_counts','stock_count_lines','stock_adjustments'] loop
    execute format($p$create policy %I on public.%I for select to authenticated using (public.has_any_role(array['super_admin','director','merchandiser','purchase_manager','store_manager','ppc_manager','production_manager','cutting_supervisor','qc_manager','accounts_manager']))$p$, t || '_select', t);
  end loop;
  foreach t in array array['vendors','purchase_requisitions','pr_lines','rfqs','rfq_lines','rfq_vendors','rfq_quotes','purchase_orders','po_lines','purchase_events','grns','grn_lines'] loop
    execute format($p$create policy %I on public.%I for select to authenticated using (public.has_any_role(array['super_admin','director','purchase_manager','store_manager','merchandiser','accounts_manager']))$p$, t || '_select', t);
  end loop;
end $$;

-- Masters
drop policy if exists vendors_write on public.vendors;
create policy vendors_write on public.vendors for all to authenticated
  using (public.has_any_role(array['super_admin','director','purchase_manager'])) with check (public.has_any_role(array['super_admin','director','purchase_manager']));
drop policy if exists items_write on public.items;
create policy items_write on public.items for all to authenticated
  using (public.has_any_role(array['super_admin','director','purchase_manager','store_manager','merchandiser']))
  with check (public.has_any_role(array['super_admin','director','purchase_manager','store_manager','merchandiser']));
drop policy if exists warehouses_write on public.warehouses;
create policy warehouses_write on public.warehouses for all to authenticated
  using (public.has_any_role(array['super_admin','director','store_manager'])) with check (public.has_any_role(array['super_admin','director','store_manager']));
drop policy if exists locations_write on public.locations;
create policy locations_write on public.locations for all to authenticated
  using (public.has_any_role(array['super_admin','director','store_manager'])) with check (public.has_any_role(array['super_admin','director','store_manager']));
-- Physical count: counted qty bharna
drop policy if exists stock_count_lines_update on public.stock_count_lines;
create policy stock_count_lines_update on public.stock_count_lines for update to authenticated
  using (public.has_any_role(array['super_admin','director','store_manager']) and exists (select 1 from public.stock_counts c where c.id = count_id and c.status = 'open'))
  with check (public.has_any_role(array['super_admin','director','store_manager']));

-- PR: Merchandiser / Store bhi manual PR bana sakte hain (draft mein edit)
drop policy if exists pr_write on public.purchase_requisitions;
create policy pr_write on public.purchase_requisitions for all to authenticated
  using (public.has_any_role(array['super_admin','director','purchase_manager','merchandiser','store_manager']))
  with check (public.has_any_role(array['super_admin','director','purchase_manager','merchandiser','store_manager']));
drop policy if exists pr_lines_write on public.pr_lines;
create policy pr_lines_write on public.pr_lines for all to authenticated
  using (public.has_any_role(array['super_admin','director','purchase_manager','merchandiser','store_manager']))
  with check (public.has_any_role(array['super_admin','director','purchase_manager','merchandiser','store_manager']));
-- RFQ quotes + PO: Purchase
do $$
declare t text;
begin
  foreach t in array array['rfqs','rfq_lines','rfq_vendors','rfq_quotes','purchase_orders','po_lines'] loop
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format($p$create policy %I on public.%I for all to authenticated using (public.has_any_role(array['super_admin','director','purchase_manager'])) with check (public.has_any_role(array['super_admin','director','purchase_manager']))$p$, t || '_write', t);
  end loop;
end $$;

-- Audit
do $$
declare t text;
begin
  foreach t in array array['vendors','items','warehouses','purchase_requisitions','pr_lines','purchase_orders','po_lines','grns','stock_adjustments','stock_issues'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row()', t || '_audit', t);
  end loop;
end $$;
