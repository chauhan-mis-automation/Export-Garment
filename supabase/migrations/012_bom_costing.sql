-- =====================================================================
-- Export Garment ERP — Migration 012: BOM, Consumption & Costing (Module 5)
-- PDF Page 5, Module 5:
--   Har style ke liye Bill of Materials (BOM) aur cost sheet maintain hogi. Planned consumption aur actual
--   consumption ka comparison possible hoga.
--   • BOM components: main fabric, lining, thread, buttons, zippers, labels, tags, interlining, elastic,
--     print/embroidery and packing materials
--   • Component-wise UOM, consumption per piece, wastage percentage, approved supplier and specification
--   • Order quantity ke basis par gross requirement calculation
--   • Color/size/style-wise BOM variations and revision control
--   • Cost heads: fabric, trims, cutting, sewing, washing, finishing, packing, freight and other expenses
--   • Currency, exchange rate assumption, overhead, margin and selling price
--   • Estimated vs actual material consumption and variance
--   • Cost sheet approval and revision history
--   • Order-wise gross margin and profitability report
--   Workflow: 10,000 pcs × 1.5 m = 15,000 m; 5% wastage → 15,750 m
-- PDF Page 12: "BOM approved → Material requirement calculate; available stock se compare"
-- PDF Page 14: Costing reports — BOM, Consumption Sheet, Costing Sheet, Estimated vs Actual Cost Report
-- Pehle 001–011 chal chuke hone chahiye. Supabase SQL Editor mein poora paste karke "Run" karo.
-- =====================================================================

-- ---------- 1. BOM HEADER (har style ka ek, revisions ke saath) ----------
create table if not exists public.boms (
  id                 uuid primary key default gen_random_uuid(),
  bom_no             text not null,                         -- BOM-2026-0001 (revisions mein same)
  revision_no        integer not null default 1,
  is_latest          boolean not null default true,
  order_id           uuid not null references public.orders(id) on delete cascade,
  order_style_id     uuid not null references public.order_styles(id) on delete cascade,
  status             text not null default 'draft',
  material_currency  text not null default 'INR',           -- BOM rates kis currency mein
  notes              text,
  revision_note      text,
  submitted_at       timestamptz,
  approved_by        uuid references public.profiles(id),
  approved_at        timestamptz,
  decision_note      text,
  created_by         uuid references public.profiles(id) default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint boms_status_chk check (status in ('draft','pending_approval','approved','rejected','superseded')),
  constraint boms_rev_key unique (bom_no, revision_no)
);
create unique index if not exists boms_one_latest on public.boms (order_style_id) where is_latest;
create index if not exists boms_order_idx on public.boms (order_id);

-- ---------- 2. BOM LINES ----------
create table if not exists public.bom_lines (
  id                uuid primary key default gen_random_uuid(),
  bom_id            uuid not null references public.boms(id) on delete cascade,
  sort_order        integer not null default 0,
  component_type    text not null default 'other',
  item_name         text not null,
  specification     text,                 -- GSM, width, composition, colour, size, Pantone …
  uom               text not null default 'pcs',
  consumption       numeric(14,4) not null default 0,       -- per piece
  size_consumption  jsonb not null default '{}'::jsonb,     -- {"XL": 1.65} size-wise alag
  wastage_pct       numeric(6,2) not null default 0,
  applies_colors    text[] not null default '{}',           -- khaali = sab colours
  applies_sizes     text[] not null default '{}',           -- khaali = sab sizes
  supplier          text,                                   -- approved supplier (Module 6 mein vendor list se judega)
  rate              numeric(14,4) not null default 0,       -- per UOM, material_currency mein
  actual_qty        numeric(14,3),                          -- asli consume hua (abhi haath se; Module 7 ke baad apne aap)
  actual_note       text,
  constraint bom_lines_type_chk check (component_type in ('main_fabric','lining','interlining','thread','button','zipper','label','tag','elastic','print_embroidery','packing','other')),
  constraint bom_lines_num_chk check (consumption >= 0 and wastage_pct >= 0 and wastage_pct <= 100 and rate >= 0)
);
create index if not exists bom_lines_bom_idx on public.bom_lines (bom_id, sort_order);

-- ---------- 3. COST SHEET (BOM ke saath approve hoti hai; Purchase/Store ko nahi dikhti) ----------
create table if not exists public.bom_costs (
  bom_id          uuid primary key references public.boms(id) on delete cascade,
  cutting_cost    numeric(12,2) not null default 0,   -- per piece, material_currency
  sewing_cost     numeric(12,2) not null default 0,
  washing_cost    numeric(12,2) not null default 0,
  finishing_cost  numeric(12,2) not null default 0,
  packing_cost    numeric(12,2) not null default 0,   -- packing labour (packing material BOM se)
  freight_cost    numeric(12,2) not null default 0,
  other_cost      numeric(12,2) not null default 0,
  overhead_pct    numeric(6,2)  not null default 0,
  margin_pct      numeric(6,2)  not null default 0,   -- target (cost ke upar), quotation jaisa
  exchange_rate   numeric(12,4) not null default 1,   -- 1 selling currency = X material currency
  actual_cmt_cost numeric(12,2),                      -- asli CMT/pc (Module 9–11 ke baad apne aap)
  updated_at      timestamptz not null default now(),
  constraint bom_costs_rate_chk check (exchange_rate > 0)
);

-- ---------- 4. HISTORY ----------
create table if not exists public.bom_events (
  id          bigint generated always as identity primary key,
  bom_id      uuid not null references public.boms(id) on delete cascade,
  event       text not null,
  note        text,
  created_by  uuid references public.profiles(id) default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists bom_events_bom_idx on public.bom_events (bom_id, created_at);

-- ---------- 5. REQUIREMENT CALCULATION (ek hi formula — screen, reports, Purchase sab yahi use karenge) ----------
-- Gross requirement = Σ (colour × size qty jo is line par lagu hai × consumption) × (1 + wastage%)
create or replace function public.bom_requirements(p_bom uuid)
returns table (line_id uuid, item_name text, uom text, order_qty integer, base_qty numeric, wastage_qty numeric, required_qty numeric,
               rate numeric, est_cost numeric, actual_qty numeric, actual_cost numeric, variance_qty numeric)
language sql stable security definer set search_path = '' as $$
  -- definer: Purchase/Store ko orders table nahi dikhti, lekin qty chahiye; role check neeche
  with b as (select * from public.boms where id = p_bom
               and public.has_any_role(array['super_admin','director','merchandiser','sales_manager','accounts_manager','purchase_manager','store_manager','ppc_manager','production_manager'])),
  cells as (
    select c.key as color, s.key as size, (s.value)::text::numeric as qty
      from b join public.order_styles st on st.id = b.order_style_id,
           jsonb_each(st.qty_breakdown) c, jsonb_each(c.value) s
  ),
  calc as (
    select l.id, l.item_name, l.uom, l.wastage_pct, l.rate, l.actual_qty,
           coalesce(sum(c.qty), 0) as qty,
           coalesce(sum(c.qty * coalesce(nullif(l.size_consumption->>c.size, '')::numeric, l.consumption)), 0) as base
      from public.bom_lines l
      left join cells c on (cardinality(l.applies_colors) = 0 or c.color = any (l.applies_colors))
                       and (cardinality(l.applies_sizes) = 0 or c.size = any (l.applies_sizes))
     where l.bom_id = p_bom and exists (select 1 from b)
     group by l.id
  )
  select id, item_name, uom, qty::int, round(base, 3),
         round(req - base, 3), req, rate, round(req * rate, 2),
         actual_qty, round(actual_qty * rate, 2), round(actual_qty - req, 3)
    from (select *, case when uom in ('pcs','set','cone','roll','gross','pair','dozen') then ceil(base * (1 + wastage_pct / 100))
                         else round(base * (1 + wastage_pct / 100), 3) end as req
            from calc) x
   order by (select sort_order from public.bom_lines where id = x.id);
$$;
grant execute on function public.bom_requirements(uuid) to authenticated;

-- ---------- 6. LOCK RULES ----------
-- Draft / Rejected BOM hi edit hota hai. Status sirf workflow function se badalta hai.
create or replace function public.boms_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('app.bom_workflow', true), '') <> 'on' then
      if exists (select 1 from public.boms where order_style_id = new.order_style_id) then
        raise exception 'This style already has a BOM. Open it, or create a new revision.';
      end if;
      new.bom_no := public.next_doc_no('bom', 'BOM');
      new.revision_no := 1; new.is_latest := true; new.status := 'draft';
    end if;
    select o.id into new.order_id from public.order_styles s join public.orders o on o.id = s.order_id where s.id = new.order_style_id;
    return new;
  end if;
  if coalesce(current_setting('app.bom_workflow', true), '') <> 'on' then
    if old.status not in ('draft','rejected') then raise exception 'This BOM is % and locked. Create a new revision to change it.', replace(old.status, '_', ' '); end if;
    new.status := old.status; new.bom_no := old.bom_no; new.revision_no := old.revision_no; new.is_latest := old.is_latest;
    new.order_id := old.order_id; new.order_style_id := old.order_style_id;
    new.approved_by := old.approved_by; new.approved_at := old.approved_at; new.submitted_at := old.submitted_at;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists boms_before_write on public.boms;
create trigger boms_before_write before insert or update on public.boms for each row execute function public.boms_before_write();

create or replace function public.bom_children_lock()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  if coalesce(current_setting('app.bom_workflow', true), '') = 'on' then return coalesce(new, old); end if;
  select status into v_status from public.boms where id = coalesce(new.bom_id, old.bom_id);
  if v_status not in ('draft','rejected') then
    raise exception 'This BOM is % and locked. Create a new revision to change it.', replace(v_status, '_', ' ');
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists bom_lines_lock on public.bom_lines;
create trigger bom_lines_lock before insert or update or delete on public.bom_lines for each row execute function public.bom_children_lock();
drop trigger if exists bom_costs_lock on public.bom_costs;
create trigger bom_costs_lock before insert or update or delete on public.bom_costs for each row execute function public.bom_children_lock();

-- Sirf draft Rev 1 delete ho sakta hai (approved / revision history kabhi delete nahi)
create or replace function public.boms_before_delete()
returns trigger language plpgsql as $$
begin
  if old.status not in ('draft','rejected') or old.revision_no > 1 then
    raise exception 'Only a draft first revision can be deleted. Approved BOMs and revisions are kept for history.';
  end if;
  return old;
end $$;
drop trigger if exists boms_before_delete on public.boms;
create trigger boms_before_delete before delete on public.boms for each row execute function public.boms_before_delete();

-- Naya BOM: cost sheet bhi bana do — quotation ho to uske CMT, overhead, margin, rate copy
create or replace function public.boms_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare q public.quotations;
begin
  if new.revision_no = 1 then
    select qt.* into q from public.orders o join public.quotations qt on qt.id = o.quotation_id where o.id = new.order_id;
    perform set_config('app.bom_workflow', 'on', true);
    insert into public.bom_costs (bom_id, cutting_cost, sewing_cost, washing_cost, finishing_cost, packing_cost, freight_cost, other_cost,
                                  overhead_pct, margin_pct, exchange_rate)
    values (new.id, coalesce(q.cutting_cost, 0), coalesce(q.sewing_cost, 0), coalesce(q.washing_cost, 0), coalesce(q.finishing_cost, 0),
            coalesce(q.packing_cost, 0), coalesce(q.freight_cost, 0), coalesce(q.other_cost, 0),
            coalesce(q.overhead_pct, 0), coalesce(q.margin_pct, 0), coalesce(q.exchange_rate, 1))
    on conflict (bom_id) do nothing;
    perform set_config('app.bom_workflow', 'off', true);
    insert into public.bom_events (bom_id, event, note)
    values (new.id, 'created', case when q.id is not null then 'Cost heads copied from ' || q.quotation_no || ' Rev ' || q.revision_no end);
  end if;
  return null;
end $$;
drop trigger if exists boms_after_insert on public.boms;
create trigger boms_after_insert after insert on public.boms for each row execute function public.boms_after_insert();

-- ---------- 7. WORKFLOW: submit → approve / reject, revision, actual consumption ----------
create or replace function public.bom_action(p_id uuid, p_action text, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  b      public.boms;
  v_new  uuid;
  v_ref  text;
  v_prev public.boms;
begin
  select * into b from public.boms where id = p_id for update;
  if not found then raise exception 'BOM not found'; end if;
  select o.order_no || ' · ' || s.style_no into v_ref from public.orders o join public.order_styles s on s.id = b.order_style_id where o.id = b.order_id;
  perform set_config('app.bom_workflow', 'on', true);

  if p_action = 'submit' then
    if not public.has_any_role(array['super_admin','director','merchandiser']) then raise exception 'You do not have permission to do this'; end if;
    if b.status not in ('draft','rejected') then raise exception 'Only a draft BOM can be submitted'; end if;
    if not exists (select 1 from public.bom_lines where bom_id = p_id) then raise exception 'Add at least one material line'; end if;
    if exists (select 1 from public.bom_lines where bom_id = p_id and consumption <= 0 and size_consumption = '{}'::jsonb) then
      raise exception 'Every line needs a consumption per piece';
    end if;
    update public.boms set status = 'pending_approval', submitted_at = now(), decision_note = null where id = p_id;
    perform public.notify_roles(public.approver_roles('costing'), 'BOM & costing needs approval: ' || b.bom_no,
                                v_ref || ' · Rev ' || b.revision_no, '/bom/' || p_id);
    insert into public.bom_events (bom_id, event, note) values (p_id, 'submitted', nullif(trim(p_note), ''));

  elsif p_action in ('approve','reject') then
    if not public.can_approve('costing') then raise exception 'You are not an approver for costing (Admin → Security & approvals)'; end if;
    if b.status <> 'pending_approval' then raise exception 'This BOM is not waiting for approval'; end if;
    if p_action = 'reject' and coalesce(trim(p_note), '') = '' then raise exception 'Write what needs to change'; end if;
    if p_action = 'approve' then
      -- purana approved revision ab superseded
      update public.boms set status = 'superseded' where order_style_id = b.order_style_id and status = 'approved' and id <> p_id;
      update public.boms set status = 'approved', approved_by = auth.uid(), approved_at = now(), decision_note = nullif(trim(p_note), '') where id = p_id;
      -- PDF p.12: BOM approved → material requirement (Purchase + Store ko)
      perform public.notify_roles(array['purchase_manager','store_manager'], 'Material requirement ready: ' || v_ref,
                                  'BOM ' || b.bom_no || ' Rev ' || b.revision_no || ' approved', '/bom/' || p_id);
    else
      update public.boms set status = 'rejected', decision_note = trim(p_note) where id = p_id;
    end if;
    perform public.notify_user(b.created_by, 'BOM ' || b.bom_no || case when p_action = 'approve' then ' approved' else ' sent back' end,
                               v_ref || coalesce(' · ' || nullif(trim(p_note), ''), ''), '/bom/' || p_id);
    insert into public.bom_events (bom_id, event, note) values (p_id, p_action || 'd', nullif(trim(p_note), ''));

  elsif p_action = 'revise' then
    if not public.has_any_role(array['super_admin','director','merchandiser']) then raise exception 'You do not have permission to do this'; end if;
    if not b.is_latest then raise exception 'Open the latest revision to revise'; end if;
    if b.status not in ('approved','pending_approval') then raise exception 'This revision can still be edited — no new revision needed'; end if;
    if coalesce(trim(p_note), '') = '' then raise exception 'Write the reason for the revision'; end if;
    if b.status = 'pending_approval' then update public.boms set status = 'draft' where id = p_id; -- wapas le lo
      insert into public.bom_events (bom_id, event, note) values (p_id, 'recalled', trim(p_note));
      perform set_config('app.bom_workflow', 'off', true);
      return p_id;
    end if;
    update public.boms set is_latest = false where id = p_id;
    insert into public.boms (bom_no, revision_no, is_latest, order_id, order_style_id, status, material_currency, notes, revision_note)
    values (b.bom_no, b.revision_no + 1, true, b.order_id, b.order_style_id, 'draft', b.material_currency, b.notes, trim(p_note))
    returning id into v_new;
    insert into public.bom_lines (bom_id, sort_order, component_type, item_name, specification, uom, consumption, size_consumption, wastage_pct,
                                  applies_colors, applies_sizes, supplier, rate, actual_qty, actual_note)
    select v_new, sort_order, component_type, item_name, specification, uom, consumption, size_consumption, wastage_pct,
           applies_colors, applies_sizes, supplier, rate, actual_qty, actual_note
      from public.bom_lines where bom_id = p_id;
    insert into public.bom_costs (bom_id, cutting_cost, sewing_cost, washing_cost, finishing_cost, packing_cost, freight_cost, other_cost,
                                  overhead_pct, margin_pct, exchange_rate, actual_cmt_cost)
    select v_new, cutting_cost, sewing_cost, washing_cost, finishing_cost, packing_cost, freight_cost, other_cost,
           overhead_pct, margin_pct, exchange_rate, actual_cmt_cost
      from public.bom_costs where bom_id = p_id;
    insert into public.bom_events (bom_id, event, note) values (v_new, 'revision_created', 'From Rev ' || b.revision_no || ': ' || trim(p_note));
    perform set_config('app.bom_workflow', 'off', true);
    return v_new;

  else
    raise exception 'Unknown action';
  end if;
  perform set_config('app.bom_workflow', 'off', true);
  return p_id;
end $$;
revoke all on function public.bom_action(uuid, text, text) from public, anon;
grant execute on function public.bom_action(uuid, text, text) to authenticated;

-- Actual consumption (approved BOM par bhi) — Merchandiser, Store, PPC, Production
-- p: [{"id": line_id, "actual_qty": 15200, "actual_note": "..."}], p_cmt: actual CMT/pc (optional)
create or replace function public.set_bom_actuals(p_bom uuid, p jsonb, p_cmt numeric default null)
returns void language plpgsql security definer set search_path = '' as $$
declare x jsonb;
begin
  if not public.has_any_role(array['super_admin','director','merchandiser','store_manager','ppc_manager','production_manager']) then
    raise exception 'You do not have permission to do this';
  end if;
  if p_cmt is not null and not public.has_any_role(array['super_admin','director','merchandiser']) then
    raise exception 'Only the merchandiser can enter actual CMT cost';
  end if;
  perform set_config('app.bom_workflow', 'on', true);
  for x in select * from jsonb_array_elements(coalesce(p, '[]'::jsonb)) loop
    if nullif(x->>'actual_qty', '')::numeric < 0 then raise exception 'Actual quantity cannot be negative'; end if;
    update public.bom_lines set actual_qty = nullif(x->>'actual_qty', '')::numeric, actual_note = nullif(trim(x->>'actual_note'), '')
     where id = (x->>'id')::uuid and bom_id = p_bom;
  end loop;
  if p_cmt is not null then update public.bom_costs set actual_cmt_cost = p_cmt where bom_id = p_bom; end if;
  insert into public.bom_events (bom_id, event, note) values (p_bom, 'actuals_updated', jsonb_array_length(coalesce(p, '[]'::jsonb)) || ' line(s)');
  perform set_config('app.bom_workflow', 'off', true);
end $$;
revoke all on function public.set_bom_actuals(uuid, jsonb, numeric) from public, anon;
grant execute on function public.set_bom_actuals(uuid, jsonb, numeric) to authenticated;

-- Doosre style ki BOM lines copy (sirf draft mein)
create or replace function public.copy_bom_lines(p_to uuid, p_from uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.has_any_role(array['super_admin','director','merchandiser']) then raise exception 'You do not have permission to do this'; end if;
  if (select status from public.boms where id = p_to) not in ('draft','rejected') then raise exception 'Only a draft BOM can be changed'; end if;
  insert into public.bom_lines (bom_id, sort_order, component_type, item_name, specification, uom, consumption, size_consumption, wastage_pct,
                                applies_colors, applies_sizes, supplier, rate)
  select p_to, (select coalesce(max(sort_order), 0) from public.bom_lines where bom_id = p_to) + sort_order, component_type, item_name, specification,
         uom, consumption, size_consumption, wastage_pct, '{}', '{}', supplier, rate
    from public.bom_lines where bom_id = p_from;
  get diagnostics n = row_count;
  insert into public.bom_events (bom_id, event, note) values (p_to, 'lines_copied', n || ' line(s) from ' || (select bom_no || ' Rev ' || revision_no from public.boms where id = p_from));
  return n;
end $$;
revoke all on function public.copy_bom_lines(uuid, uuid) from public, anon;
grant execute on function public.copy_bom_lines(uuid, uuid) to authenticated;

-- Style list for BOM screens — selling price ke bina (Purchase/Store/PPC/Production ko bhi qty aur colours chahiye)
create or replace view public.bom_styles_v as
  select s.id as order_style_id, s.style_no, s.buyer_style_no, s.description, s.colors, s.sizes, s.qty_breakdown, s.total_qty, s.sort_order,
         o.id as order_id, o.order_no, o.status as order_status, o.buyer_po_no, o.ex_factory_date, o.delivery_date, o.currency,
         b.legal_name as buyer_name,
         lb.id as bom_id, lb.bom_no, lb.revision_no, lb.status as bom_status, lb.updated_at as bom_updated_at,
         (select ab.id from public.boms ab where ab.order_style_id = s.id and ab.status = 'approved' limit 1) as approved_bom_id
    from public.order_styles s
    join public.orders o on o.id = s.order_id
    join public.buyers b on b.id = o.buyer_id
    left join public.boms lb on lb.order_style_id = s.id and lb.is_latest
   where o.status <> 'draft'
     and public.has_any_role(array['super_admin','director','merchandiser','sales_manager','accounts_manager','purchase_manager','store_manager','ppc_manager','production_manager']);
grant select on public.bom_styles_v to authenticated;

-- ---------- 8. RLS ----------
-- BOM dekh sakte hain: Super Admin, Director, Merchandiser, Sales Manager, Accounts, Purchase, Store, PPC, Production
-- Costing (cost sheet, margin) dekh sakte hain: Super Admin, Director, Merchandiser, Sales Manager, Accounts
-- Banana/edit: Super Admin, Director, Merchandiser (draft mein hi)
alter table public.boms       enable row level security;
alter table public.bom_lines  enable row level security;
alter table public.bom_costs  enable row level security;
alter table public.bom_events enable row level security;

do $$
declare t text;
begin
  foreach t in array array['boms','bom_lines','bom_events'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format($p$create policy %I on public.%I for select to authenticated using (public.has_any_role(array['super_admin','director','merchandiser','sales_manager','accounts_manager','purchase_manager','store_manager','ppc_manager','production_manager']))$p$, t || '_select', t);
  end loop;
  foreach t in array array['boms','bom_lines','bom_costs'] loop
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format($p$create policy %I on public.%I for all to authenticated using (public.has_any_role(array['super_admin','director','merchandiser'])) with check (public.has_any_role(array['super_admin','director','merchandiser']))$p$, t || '_write', t);
  end loop;
end $$;
drop policy if exists bom_costs_select on public.bom_costs;
create policy bom_costs_select on public.bom_costs for select to authenticated
  using (public.has_any_role(array['super_admin','director','merchandiser','sales_manager','accounts_manager']));

-- Approval hierarchy mein Costing ab live
update public.approval_matrix set is_live = true where doc_type = 'costing';

-- Audit log mein BOM bhi
do $$
declare t text;
begin
  foreach t in array array['boms','bom_lines','bom_costs'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row()', t || '_audit', t);
  end loop;
end $$;
