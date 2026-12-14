-- =====================================================================
-- Export Garment ERP — Migration 020
--   A. Excel / CSV import  (PDF Section 25: "Excel/CSV import for masters and opening stock")
--   B. Management MIS filters: order, style, line, department, status (PDF Module 18)
--   C. Dashboard data — role-wise, ek call mein (PDF Module 18: "role-wise dashboards")
-- Pehle 001–019 chal chuke hone chahiye. Dobara chalana safe hai.
-- =====================================================================

-- =====================================================================
-- PART A — IMPORT
-- import_rows(entity, rows, dry_run)
--   entity: buyers | vendors | items | employees | opening_stock
--   rows:   [{ ...column: value }]  (Excel ki ek row = ek object)
--   dry_run = true → sirf check, kuch save nahi hota
-- Har row ka result: { row, status: ok | skipped | error, message }
-- Ek row galat ho to baaki rows phir bhi save hoti hain (har row alag savepoint).
-- =====================================================================
create or replace function public.import_rows(p_entity text, p_rows jsonb, p_dry boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  x       jsonb;
  i       integer := 0;
  res     jsonb := '[]'::jsonb;
  v_id    uuid;
  v_item  public.items;
  v_wh    uuid;
  v_order uuid;
  v_line  uuid;
  v_cat   text;
  v_name  text;
  v_msg   text;
  t       text;
  num     numeric;
begin
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Rows must be a list'; end if;
  if jsonb_array_length(p_rows) > 5000 then raise exception 'Maximum 5,000 rows in one import'; end if;

  -- role check (entity-wise)
  if p_entity = 'buyers' and not public.has_any_role(array['super_admin','director','sales_manager']) then raise exception 'Only Sales / Director can import buyers'; end if;
  if p_entity = 'vendors' and not public.has_any_role(array['super_admin','director','purchase_manager']) then raise exception 'Only Purchase / Director can import vendors'; end if;
  if p_entity = 'items' and not public.has_any_role(array['super_admin','director','purchase_manager','store_manager','merchandiser']) then raise exception 'Only Purchase / Store can import items'; end if;
  if p_entity = 'employees' and not public.has_any_role(array['super_admin','director','hr_manager']) then raise exception 'Only HR can import employees'; end if;
  if p_entity = 'opening_stock' and not public.has_any_role(array['super_admin','director','store_manager']) then raise exception 'Only the Store Manager can import stock'; end if;
  if p_entity not in ('buyers','vendors','items','employees','opening_stock') then raise exception 'Unknown import type %', p_entity; end if;

  for x in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    begin
      -- ---------------- BUYERS ----------------
      if p_entity = 'buyers' then
        v_name := nullif(trim(x->>'legal_name'), '');
        if v_name is null then raise exception 'Buyer name (legal_name) is required'; end if;
        if nullif(trim(x->>'country'), '') is null then raise exception 'Country is required'; end if;
        if exists (select 1 from public.buyers where lower(legal_name) = lower(v_name)) then
          res := res || jsonb_build_object('row', i, 'status', 'skipped', 'message', 'Already exists: ' || v_name); continue;
        end if;
        insert into public.buyers (legal_name, country, address, website, payment_terms, currency, shipping_preferences, quality_requirements)
        values (v_name, trim(x->>'country'), nullif(trim(x->>'address'),''), nullif(trim(x->>'website'),''), nullif(trim(x->>'payment_terms'),''),
                coalesce(nullif(upper(trim(x->>'currency')),''), 'INR'), nullif(trim(x->>'shipping_preferences'),''), nullif(trim(x->>'quality_requirements'),''))
        returning id into v_id;
        if nullif(trim(x->>'contact_name'),'') is not null then
          insert into public.buyer_contacts (buyer_id, name, designation, email, phone)
          values (v_id, trim(x->>'contact_name'), nullif(trim(x->>'contact_designation'),''), nullif(trim(x->>'contact_email'),''), nullif(trim(x->>'contact_phone'),''));
        end if;
        v_msg := v_name;

      -- ---------------- VENDORS ----------------
      elsif p_entity = 'vendors' then
        v_name := nullif(trim(x->>'name'), '');
        if v_name is null then raise exception 'Vendor name is required'; end if;
        if exists (select 1 from public.vendors where lower(name) = lower(v_name)) then
          res := res || jsonb_build_object('row', i, 'status', 'skipped', 'message', 'Already exists: ' || v_name); continue;
        end if;
        insert into public.vendors (name, categories, gstin, pan, address, city, state, country, contact_person, phone, email, payment_terms, credit_days, bank_details)
        values (v_name,
                coalesce((select array_agg(c) from (select lower(trim(c)) as c from unnest(string_to_array(coalesce(x->>'categories',''), ',')) c) s
                           where c in ('fabric','trims','packing','service','other')), '{}'),
                nullif(upper(trim(x->>'gstin')),''), nullif(upper(trim(x->>'pan')),''), nullif(trim(x->>'address'),''), nullif(trim(x->>'city'),''),
                nullif(trim(x->>'state'),''), coalesce(nullif(trim(x->>'country'),''), 'India'), nullif(trim(x->>'contact_person'),''),
                nullif(trim(x->>'phone'),''), nullif(trim(x->>'email'),''), nullif(trim(x->>'payment_terms'),''),
                coalesce(nullif(trim(x->>'credit_days'),'')::int, 0), nullif(trim(x->>'bank_details'),''));
        v_msg := v_name;

      -- ---------------- ITEMS ----------------
      elsif p_entity = 'items' then
        v_name := nullif(trim(x->>'name'), '');
        if v_name is null then raise exception 'Item name is required'; end if;
        v_cat := lower(coalesce(nullif(trim(x->>'category'),''), 'other'));
        v_cat := case when v_cat in ('trim','accessories','accessory') then 'trims' when v_cat in ('pack','packaging') then 'packing' else v_cat end;
        if v_cat not in ('fabric','trims','packing','wip','finished_goods','other') then raise exception 'Category must be fabric / trims / packing / other (got "%")', x->>'category'; end if;
        if nullif(trim(x->>'uom'),'') is null then raise exception 'UOM is required (m, pcs, kg, cone…)'; end if;
        if exists (select 1 from public.items where lower(name) = lower(v_name) and lower(coalesce(specification,'')) = lower(coalesce(trim(x->>'specification'),''))) then
          res := res || jsonb_build_object('row', i, 'status', 'skipped', 'message', 'Already exists: ' || v_name); continue;
        end if;
        insert into public.items (name, category, uom, specification, hsn_code, gst_pct, min_stock, reorder_qty, roll_tracked, last_rate)
        values (v_name, v_cat, lower(trim(x->>'uom')), nullif(trim(x->>'specification'),''), nullif(trim(x->>'hsn_code'),''),
                coalesce(nullif(trim(x->>'gst_pct'),'')::numeric, 5), coalesce(nullif(trim(x->>'min_stock'),'')::numeric, 0),
                coalesce(nullif(trim(x->>'reorder_qty'),'')::numeric, 0),
                coalesce(nullif(lower(trim(x->>'roll_tracked')),'') in ('yes','y','true','1'), v_cat = 'fabric'),
                coalesce(nullif(trim(x->>'rate'),'')::numeric, 0));
        v_msg := v_name;

      -- ---------------- EMPLOYEES ----------------
      elsif p_entity = 'employees' then
        v_name := nullif(trim(x->>'full_name'), '');
        if v_name is null then raise exception 'Full name is required'; end if;
        if nullif(trim(x->>'emp_code'),'') is not null and exists (select 1 from public.employees where emp_code = trim(x->>'emp_code')) then
          res := res || jsonb_build_object('row', i, 'status', 'skipped', 'message', 'Code already used: ' || trim(x->>'emp_code')); continue;
        end if;
        t := lower(coalesce(nullif(trim(x->>'emp_type'),''), 'operator'));
        if t not in ('staff','supervisor','operator','helper','contract') then raise exception 'Type must be operator / helper / supervisor / staff / contract'; end if;
        v_line := null;
        if nullif(trim(x->>'line'),'') is not null then
          select id into v_line from public.production_lines where lower(code) = lower(trim(x->>'line')) or lower(name) = lower(trim(x->>'line')) limit 1;
          if v_line is null then raise exception 'Line "%" not found (use code like L1 or name like Line 1)', x->>'line'; end if;
        end if;
        insert into public.employees (emp_code, full_name, department, designation, emp_type, phone, gender, doj, shift_code, line_id, skill, skill_grade)
        values (nullif(trim(x->>'emp_code'),''), v_name, coalesce(nullif(trim(x->>'department'),''), 'Production'), nullif(trim(x->>'designation'),''), t,
                nullif(trim(x->>'phone'),''), nullif(trim(x->>'gender'),''), nullif(trim(x->>'doj'),'')::date,
                coalesce((select code from public.shifts where code = upper(nullif(trim(x->>'shift'),''))), 'G'), v_line,
                nullif(trim(x->>'skill'),''), nullif(upper(trim(x->>'skill_grade')),''))
        returning id into v_id;
        if coalesce(nullif(trim(x->>'monthly_salary'),'')::numeric, 0) > 0 or coalesce(nullif(trim(x->>'daily_wage'),'')::numeric, 0) > 0 then
          insert into public.employee_pay (employee_id, wage_type, monthly_salary, daily_wage, pf_applicable, esi_applicable)
          values (v_id, case when coalesce(nullif(trim(x->>'monthly_salary'),'')::numeric, 0) > 0 then 'monthly' else 'daily' end,
                  coalesce(nullif(trim(x->>'monthly_salary'),'')::numeric, 0), coalesce(nullif(trim(x->>'daily_wage'),'')::numeric, 0),
                  coalesce(nullif(lower(trim(x->>'pf')),'') not in ('no','n','false','0'), true), coalesce(nullif(lower(trim(x->>'esi')),'') not in ('no','n','false','0'), true));
        end if;
        v_msg := v_name;

      -- ---------------- OPENING STOCK ----------------
      elsif p_entity = 'opening_stock' then
        select * into v_item from public.items
         where (nullif(trim(x->>'item_code'),'') is not null and item_code = trim(x->>'item_code'))
            or (nullif(trim(x->>'item_code'),'') is null and lower(name) = lower(trim(x->>'item_name')))
         order by created_at limit 1;
        if v_item.id is null then raise exception 'Item not found: % — import items first or use the item code', coalesce(nullif(x->>'item_code',''), x->>'item_name'); end if;
        num := nullif(trim(x->>'qty'),'')::numeric;
        if coalesce(num, 0) <= 0 then raise exception 'Quantity must be more than 0'; end if;
        select id into v_wh from public.warehouses where lower(code) = lower(coalesce(nullif(trim(x->>'warehouse'),''), 'MAIN')) or lower(name) = lower(trim(x->>'warehouse')) limit 1;
        if v_wh is null then raise exception 'Warehouse "%" not found', x->>'warehouse'; end if;
        v_order := null;
        if nullif(trim(x->>'order_no'),'') is not null then
          select id into v_order from public.orders where order_no = trim(x->>'order_no');
          if v_order is null then raise exception 'Order % not found', x->>'order_no'; end if;
        end if;
        perform public.post_opening_stock(jsonb_build_object(
          'item_id', v_item.id, 'warehouse_id', v_wh, 'order_id', v_order,
          'rate', coalesce(nullif(trim(x->>'rate'),''), v_item.last_rate::text, '0'), 'note', 'Imported',
          'rolls', jsonb_build_array(jsonb_build_object('length', num, 'roll_no', x->>'roll_no', 'lot_no', x->>'lot_no', 'shade', x->>'shade',
                                                         'color', x->>'color', 'width', x->>'width', 'gsm', x->>'gsm', 'supplier_batch', x->>'supplier_batch'))));
        v_msg := v_item.name || ' · ' || num || ' ' || v_item.uom;
      end if;

      if p_dry then raise exception 'DRY_RUN_OK'; end if;
      res := res || jsonb_build_object('row', i, 'status', 'ok', 'message', v_msg);
    exception when others then
      if sqlerrm = 'DRY_RUN_OK' then
        res := res || jsonb_build_object('row', i, 'status', 'ok', 'message', v_msg);
      else
        res := res || jsonb_build_object('row', i, 'status', 'error', 'message',
                 case when sqlstate = '22P02' or sqlstate = '22007' or sqlstate = '22008' then 'Wrong number / date format: ' || sqlerrm else sqlerrm end);
      end if;
    end;
  end loop;
  return res;
end $$;
revoke all on function public.import_rows(text, jsonb, boolean) from public, anon;
grant execute on function public.import_rows(text, jsonb, boolean) to authenticated;

-- =====================================================================
-- PART B — MIS filters (order, style, line, department, status)
-- Purana mis_operations(from, to, buyer) hatakar naya 8-filter version
-- =====================================================================
create or replace function public.mis_filter_options()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when not public.has_any_role(array['super_admin','director']) then null else jsonb_build_object(
    'orders', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'order_no', o.order_no, 'buyer_id', o.buyer_id, 'status', o.status) order by o.order_no desc), '[]')
                 from public.orders o where o.status <> 'draft'),
    'styles', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'style_no', s.style_no, 'order_id', s.order_id, 'description', s.description) order by s.style_no), '[]')
                 from public.order_styles s join public.orders o on o.id = s.order_id where o.status <> 'draft'),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'line_type', l.line_type) order by l.code), '[]') from public.production_lines l where l.is_active),
    'departments', (select coalesce(jsonb_agg(distinct e.department), '[]') from public.employees e where e.is_active)
  ) end;
$$;
revoke all on function public.mis_filter_options() from public, anon;
grant execute on function public.mis_filter_options() to authenticated;

drop function if exists public.mis_operations(date, date, uuid);
create or replace function public.mis_operations(p_from date, p_to date, p_buyer uuid default null, p_order uuid default null,
                                                 p_style uuid default null, p_line uuid default null, p_department text default null, p_status text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare j jsonb := '{}'::jsonb; v_orders uuid[]; v_styles uuid[]; v_lines uuid[];
begin
  if not public.has_any_role(array['super_admin','director']) then raise exception 'Management MIS is for Director / Super Admin'; end if;
  select coalesce(array_agg(id), '{}') into v_orders from public.orders
   where status <> 'draft' and (p_buyer is null or buyer_id = p_buyer) and (p_order is null or id = p_order) and (p_status is null or status = p_status);
  select coalesce(array_agg(s.id), '{}') into v_styles from public.order_styles s where s.order_id = any (v_orders) and (p_style is null or s.id = p_style);
  select coalesce(array_agg(id), '{}') into v_lines from public.production_lines where p_line is null or id = p_line;

  -- Purchase
  j := j || jsonb_build_object('purchase', jsonb_build_object(
    'pr_pending', (select count(*) from public.purchase_requisitions where status = 'submitted' and (p_order is null or order_id = p_order)),
    'po_pending_approval', (select count(*) from public.purchase_orders where status = 'pending_approval' and (p_order is null or order_id = p_order)),
    'po_open', (select count(*) from public.purchase_orders where status in ('approved','sent','partially_received') and (p_order is null or order_id = p_order)),
    'po_open_value', (select coalesce(sum(grand_total), 0) from public.purchase_orders where status in ('approved','sent','partially_received') and (p_order is null or order_id = p_order)),
    'po_overdue', (select count(*) from public.purchase_orders where status in ('approved','sent','partially_received') and delivery_date < current_date and (p_order is null or order_id = p_order)),
    'po_value_period', (select coalesce(sum(grand_total), 0) from public.purchase_orders where status not in ('draft','cancelled') and po_date between p_from and p_to and (p_order is null or order_id = p_order)),
    'shortage_orders', (select count(distinct ms.order_id) from public.material_shortages(null) ms where ms.shortage > 0 and ms.order_id = any (v_orders) and ms.order_style_id = any (v_styles)),
    'shortage_lines', (select count(*) from public.material_shortages(null) ms where ms.shortage > 0 and ms.order_id = any (v_orders) and ms.order_style_id = any (v_styles)),
    'delayed_vendors', (select coalesce(jsonb_agg(x), '[]') from (select v.name, count(*) as n from public.purchase_orders po join public.vendors v on v.id = po.vendor_id
                          where po.status in ('approved','sent','partially_received') and po.delivery_date < current_date and (p_order is null or po.order_id = p_order)
                          group by 1 order by 2 desc limit 5) x)));
  -- Inventory (company-wide, order filter → reserved stock of that order)
  j := j || jsonb_build_object('inventory', jsonb_build_object(
    'value', case when p_order is null then (select coalesce(sum(value), 0) from public.stock_summary_v)
                  else (select coalesce(sum(qty * rate), 0) from public.stock_batches where order_id = p_order and status = 'available') end,
    'by_category', (select coalesce(jsonb_agg(x), '[]') from (select i.category, round(sum(b.qty * b.rate)) as value from public.stock_batches b join public.items i on i.id = b.item_id
                      where b.status = 'available' and b.qty > 0 and (p_order is null or b.order_id = p_order) group by 1 order by 2 desc) x),
    'below_min', (select count(*) from public.stock_summary_v where is_active and min_stock > 0 and free_qty < min_stock),
    'quarantine_batches', (select count(*) from public.stock_batches where status = 'quarantine' and (p_order is null or order_id = p_order)),
    'aged_90', (select coalesce(sum(qty * rate), 0) from public.stock_batches where status = 'available' and received_date < current_date - 90 and (p_order is null or order_id = p_order))));
  -- PPC
  j := j || jsonb_build_object('ppc', jsonb_build_object(
    'plans_open', (select count(*) from public.production_plans where status in ('planned','in_progress') and order_id = any (v_orders) and (p_style is null or order_style_id = p_style) and line_id = any (v_lines)),
    'behind', (select count(*) from public.production_plans pl join public.plan_progress_v pg on pg.plan_id = pl.id
                where pl.status in ('planned','in_progress') and pg.planned_to_date > 0 and pg.actual_qty < pg.planned_to_date * 0.9
                  and pl.order_id = any (v_orders) and (p_style is null or pl.order_style_id = p_style) and pl.line_id = any (v_lines)),
    'capacity_utilization', (select round(100.0 *
        (select coalesce(sum(h.output * sm.smv), 0) from public.sewing_hourly h join public.style_smv_v sm on sm.order_style_id = h.order_style_id
          where h.operation_id is null and h.employee_id is null and h.line_id = any (v_lines) and h.entry_date between p_from and least(p_to, current_date))
        / nullif((select sum(l.operators * l.shifts * l.shift_hours * 60) from public.production_lines l where l.is_active and l.line_type = 'sewing' and l.id = any (v_lines))
                 * public.working_days_between(p_from, least(p_to, current_date)), 0), 1)),
    'late_vs_exfactory', (select count(*) from public.production_plans pl join public.orders o on o.id = pl.order_id
                           where pl.status in ('planned','in_progress') and pl.planned_finish > o.ex_factory_date and o.id = any (v_orders) and pl.line_id = any (v_lines)),
    'planned_to_date', (select coalesce(sum(pg.planned_to_date), 0) from public.production_plans pl join public.plan_progress_v pg on pg.plan_id = pl.id
                         where pl.status in ('planned','in_progress') and pl.process = 'sewing' and pl.order_id = any (v_orders) and (p_style is null or pl.order_style_id = p_style) and pl.line_id = any (v_lines)),
    'actual_to_date', (select coalesce(sum(pg.actual_qty), 0) from public.production_plans pl join public.plan_progress_v pg on pg.plan_id = pl.id
                        where pl.status in ('planned','in_progress') and pl.process = 'sewing' and pl.order_id = any (v_orders) and (p_style is null or pl.order_style_id = p_style) and pl.line_id = any (v_lines))));
  -- Production
  j := j || jsonb_build_object('production', jsonb_build_object(
    'cut', (select coalesce(sum(co.cut_qty - co.rejected_qty), 0) from public.cut_output co join public.cut_orders c on c.id = co.cut_order_id
             where c.cut_date between p_from and p_to and c.order_id = any (v_orders) and (p_style is null or c.order_style_id = p_style)),
    'sewn', (select coalesce(sum(h.output), 0) from public.sewing_hourly h where h.operation_id is null and h.employee_id is null and h.entry_date between p_from and p_to
              and h.order_style_id = any (v_styles) and h.line_id = any (v_lines)),
    'sew_target', (select coalesce(sum(h.target), 0) from public.sewing_hourly h where h.operation_id is null and h.employee_id is null and h.entry_date between p_from and p_to
                    and h.order_style_id = any (v_styles) and h.line_id = any (v_lines)),
    'finished', (select coalesce(sum(f.output_qty), 0) from public.finishing_logs f where f.stage = 'packing' and f.entry_date between p_from and p_to and f.order_style_id = any (v_styles)),
    'sewing_wip', (select coalesce(sum(wip_qty), 0) from public.sewing_wip_v where order_id = any (v_orders) and (p_style is null or order_style_id = p_style)),
    'downtime_min', (select coalesce(sum(downtime_min), 0) from public.sewing_hourly where entry_date between p_from and p_to and line_id = any (v_lines) and order_style_id = any (v_styles)),
    'by_line', (select coalesce(jsonb_agg(x), '[]') from (select l.name, sum(h.target) as target, sum(h.output) as output, sum(h.downtime_min) as downtime
                  from public.sewing_hourly h join public.production_lines l on l.id = h.line_id
                 where h.operation_id is null and h.employee_id is null and h.entry_date between p_from and p_to
                   and h.line_id = any (v_lines) and h.order_style_id = any (v_styles) group by 1 order by 1) x)));
  -- Quality
  j := j || jsonb_build_object('quality', jsonb_build_object(
    'inspections', (select count(*) from public.inspections where status = 'submitted' and insp_date between p_from and p_to
                     and (p_order is null or order_id = p_order) and (p_style is null or order_style_id = p_style) and (p_line is null or line_id = p_line)),
    'failed', (select count(*) from public.inspections where status = 'submitted' and result = 'fail' and insp_date between p_from and p_to
                and (p_order is null or order_id = p_order) and (p_style is null or order_style_id = p_style) and (p_line is null or line_id = p_line)),
    'final_pass_rate', (select round(100.0 * count(*) filter (where result = 'pass') / nullif(count(*), 0), 1) from public.inspections
                         where status = 'submitted' and insp_type = 'final' and insp_date between p_from and p_to and (p_order is null or order_id = p_order) and (p_style is null or order_style_id = p_style)),
    'capa_open', (select count(*) from public.capas where status in ('open','in_progress')),
    'capa_overdue', (select count(*) from public.capas where status in ('open','in_progress') and due_date < current_date),
    'top_defects', (select coalesce(jsonb_agg(x), '[]') from (select d.defect_name as name, sum(d.qty) as qty from public.inspection_defects d join public.inspections i on i.id = d.inspection_id
                      where i.insp_date between p_from and p_to and (p_order is null or i.order_id = p_order) and (p_style is null or i.order_style_id = p_style) and (p_line is null or i.line_id = p_line)
                      group by 1 order by 2 desc limit 6) x),
    'by_supplier', (select coalesce(jsonb_agg(x), '[]') from (select v.name, count(*) filter (where i.result = 'fail') as failed, count(*) as inspected from public.inspections i join public.vendors v on v.id = i.vendor_id
                      where i.status = 'submitted' and i.insp_date between p_from and p_to group by 1 order by 2 desc limit 5) x),
    'sewing_rejected', (select coalesce(sum(rejected), 0) from public.sewing_hourly where entry_date between p_from and p_to and line_id = any (v_lines) and order_style_id = any (v_styles)),
    'sewing_rework', (select coalesce(sum(rework), 0) from public.sewing_hourly where entry_date between p_from and p_to and line_id = any (v_lines) and order_style_id = any (v_styles))));
  -- Packing
  j := j || jsonb_build_object('packing', jsonb_build_object(
    'order_qty', (select coalesce(sum(total_qty), 0) from public.orders where id = any (v_orders) and status not in ('shipped','closed')),
    'packed', (select coalesce(sum(qty), 0) from public.cartons where order_id = any (v_orders) and (p_style is null or order_style_id = p_style) and status <> 'shipped'),
    'cartons_ready', (select count(*) from public.cartons where order_id = any (v_orders) and (p_style is null or order_style_id = p_style) and status = 'packed'),
    'cartons_allocated', (select count(*) from public.cartons where order_id = any (v_orders) and (p_style is null or order_style_id = p_style) and status = 'allocated'),
    'fg_loose', (select coalesce(sum(loose_qty), 0) from public.fg_stock_v where order_id = any (v_orders) and (p_style is null or order_style_id = p_style))));
  -- Export
  j := j || jsonb_build_object('export', jsonb_build_object(
    'upcoming', (select coalesce(jsonb_agg(x order by x.etd), '[]') from (select s.shipment_no, b.legal_name as buyer, s.etd, s.eta, s.status, s.mode,
                   (select count(*) from public.shipment_documents d where d.shipment_id = s.id and ((d.required and d.status = 'pending') or d.status = 'discrepancy')) as docs_pending
                   from public.shipments s join public.buyers b on b.id = s.buyer_id
                  where s.status not in ('delivered','cancelled','arrived') and (p_buyer is null or s.buyer_id = p_buyer)
                    and (p_order is null or exists (select 1 from public.cartons c where c.shipment_id = s.id and c.order_id = p_order))
                    and coalesce(s.etd, current_date) <= current_date + 30 limit 12) x),
    'shipped_pcs', (select coalesce(sum(c.qty), 0) from public.cartons c join public.shipments s on s.id = c.shipment_id
                     where s.dispatch_date between p_from and p_to and c.order_id = any (v_orders) and (p_style is null or c.order_style_id = p_style)),
    'late', (select count(*) from public.shipments where etd < current_date and status in ('planning','booked','ready','released') and (p_buyer is null or buyer_id = p_buyer)),
    'release_pending', (select count(*) from public.shipments where release_status = 'pending' and (p_buyer is null or buyer_id = p_buyer))));
  -- Finance
  j := j || jsonb_build_object('finance', jsonb_build_object(
    'receivable_inr', (select coalesce(sum(balance_inr), 0) from public.invoice_balances_v where status = 'issued' and inv_type = 'commercial'
                         and (p_buyer is null or buyer_id = p_buyer) and (p_order is null or order_id = p_order)),
    'overdue_inr', (select coalesce(sum(balance_inr), 0) from public.invoice_balances_v where status = 'issued' and inv_type = 'commercial' and days_overdue > 0
                      and (p_buyer is null or buyer_id = p_buyer) and (p_order is null or order_id = p_order)),
    'invoiced_inr', (select coalesce(sum(total_inr), 0) from public.invoice_balances_v where status = 'issued' and inv_type = 'commercial' and invoice_date between p_from and p_to
                       and (p_buyer is null or buyer_id = p_buyer) and (p_order is null or order_id = p_order)),
    'received_inr', (select coalesce(sum(amount_inr), 0) from public.receipts where receipt_date between p_from and p_to and (p_buyer is null or buyer_id = p_buyer)),
    'payable_inr', (select coalesce(sum(balance), 0) from public.vendor_bill_balances_v),
    'payable_overdue_inr', (select coalesce(sum(balance), 0) from public.vendor_bill_balances_v where due_date < current_date),
    'unrealized_export_inr', (select coalesce(sum(r.amount_inr), 0) from public.receipts r where r.currency <> 'INR' and r.realization_ref is null and (p_buyer is null or r.buyer_id = p_buyer))));
  -- HR (department + line filter)
  j := j || jsonb_build_object('hr', jsonb_build_object(
    'employees', (select count(*) from public.employees where is_active and (p_department is null or department = p_department) and (p_line is null or line_id = p_line)),
    'by_department', (select coalesce(jsonb_agg(x), '[]') from (select department, count(*) as n from public.employees where is_active
                       and (p_department is null or department = p_department) and (p_line is null or line_id = p_line) group by 1 order by 2 desc) x),
    'attendance_pct', (select round(100.0 * sum(case when a.status = 'P' then 1 when a.status = 'HD' then 0.5 else 0 end) / nullif(count(*) filter (where a.status not in ('WO','H')), 0), 1)
                         from public.attendance a join public.employees e on e.id = a.employee_id
                        where a.att_date between p_from and p_to and (p_department is null or e.department = p_department) and (p_line is null or e.line_id = p_line)),
    'ot_hours', (select coalesce(sum(a.ot_hours), 0) from public.attendance a join public.employees e on e.id = a.employee_id
                  where a.att_date between p_from and p_to and (p_department is null or e.department = p_department) and (p_line is null or e.line_id = p_line)),
    'absent_today', (select count(*) from public.attendance a join public.employees e on e.id = a.employee_id
                      where a.att_date = current_date and a.status in ('A','LWP') and (p_department is null or e.department = p_department) and (p_line is null or e.line_id = p_line)),
    'leave_pending', (select count(*) from public.leave_requests where status = 'pending')));
  return j;
end $$;
revoke all on function public.mis_operations(date, date, uuid, uuid, uuid, uuid, text, text) from public, anon;
grant execute on function public.mis_operations(date, date, uuid, uuid, uuid, uuid, text, text) to authenticated;

-- =====================================================================
-- PART C — DASHBOARD DATA (role-wise). Jo role jo dekh sakta hai, sirf wahi section aata hai;
-- price / value sirf commercial roles ko.
-- =====================================================================
create or replace function public.dashboard_data()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  j jsonb := '{}'::jsonb;
  c_price boolean := public.has_any_role(array['super_admin','director','sales_manager','merchandiser','accounts_manager']);
  c_orders boolean := public.has_any_role(array['super_admin','director','sales_manager','merchandiser','accounts_manager','ppc_manager']);
  c_prod boolean := public.has_any_role(array['super_admin','director','ppc_manager','production_manager','cutting_supervisor','qc_manager','packing_team','merchandiser']);
  c_qc boolean := public.has_any_role(array['super_admin','director','qc_manager','production_manager','merchandiser']);
  c_mat boolean := public.has_any_role(array['super_admin','director','purchase_manager','store_manager','merchandiser']);
  c_exp boolean := public.has_any_role(array['super_admin','director','export_manager','packing_team','accounts_manager','merchandiser']);
  c_fin boolean := public.has_any_role(array['super_admin','director','accounts_manager']);
  c_hr boolean := public.has_any_role(array['super_admin','director','hr_manager','production_manager']);
  c_sales boolean := public.has_any_role(array['super_admin','director','sales_manager','merchandiser']);
  v_m0 date := date_trunc('month', current_date)::date;
begin
  j := jsonb_build_object('roles', jsonb_build_object('price', c_price, 'orders', c_orders, 'production', c_prod, 'quality', c_qc,
                          'material', c_mat, 'export', c_exp, 'finance', c_fin, 'hr', c_hr, 'sales', c_sales));

  if c_sales then
    j := j || jsonb_build_object('sales', jsonb_build_object(
      'open_enquiries', (select count(*) from public.enquiries where status in ('new','contacted','requirement_received','costing','quotation_sent','negotiation')),
      'quotes_pending', (select count(*) from public.quotations where is_latest and status in ('draft','pending_approval','approved','sent')),
      'won_month', (select count(*) from public.enquiries where status = 'won' and updated_at >= v_m0),
      'funnel', (select coalesce(jsonb_agg(x order by x.ord), '[]') from (
                  select s.label, s.ord, (select count(*) from public.enquiries e where e.status = any (s.sts)) as n
                    from (values ('New', 1, array['new','contacted']), ('Requirement', 2, array['requirement_received']), ('Costing', 3, array['costing']),
                                 ('Quoted', 4, array['quotation_sent','negotiation']), ('Won', 5, array['won'])) as s(label, ord, sts)) x)));
  end if;

  if c_orders then
    j := j || jsonb_build_object('orders', jsonb_build_object(
      'active', (select count(*) from public.orders where status not in ('draft','shipped','closed')),
      'active_pcs', (select coalesce(sum(total_qty), 0) from public.orders where status not in ('draft','shipped','closed')),
      'active_value', case when c_price then (select coalesce(sum(total_value * coalesce(public.inr_rate(currency, current_date), 1)), 0) from public.orders where status not in ('draft','shipped','closed')) end,
      'pipeline', (select coalesce(jsonb_agg(x order by x.ord), '[]') from (
                    select s.label, s.ord, count(o.id) as n, coalesce(sum(o.total_qty), 0) as pcs
                      from (values ('Confirmed', 1, 'confirmed'), ('Development', 2, 'development'), ('Material', 3, 'material_planning'), ('Production', 4, 'production'),
                                   ('QC', 5, 'qc'), ('Packing', 6, 'packing'), ('Shipped', 7, 'shipped')) as s(label, ord, st)
                      left join public.orders o on o.status = s.st
                     group by s.label, s.ord) x),
      'monthly', case when c_price then (select coalesce(jsonb_agg(x order by x.m), '[]') from (
                    select to_char(g.m, 'YYYY-MM') as m, to_char(g.m, 'Mon') as label,
                           (select count(*) from public.orders o where o.status <> 'draft' and date_trunc('month', coalesce(o.confirmation_date, o.created_at::date)) = g.m) as n,
                           (select coalesce(sum(o.total_value * coalesce(public.inr_rate(o.currency, current_date), 1)), 0) from public.orders o
                             where o.status <> 'draft' and date_trunc('month', coalesce(o.confirmation_date, o.created_at::date)) = g.m) as value
                      from generate_series(date_trunc('month', current_date) - interval '5 months', date_trunc('month', current_date), interval '1 month') g(m)) x) end,
      'top_buyers', case when c_price then (select coalesce(jsonb_agg(x), '[]') from (
                    select b.legal_name as name, count(o.id) as n, coalesce(sum(o.total_qty), 0) as pcs,
                           round(coalesce(sum(o.total_value * coalesce(public.inr_rate(o.currency, current_date), 1)), 0)) as value
                      from public.orders o join public.buyers b on b.id = o.buyer_id where o.status not in ('draft','closed')
                     group by 1 order by value desc limit 5) x) end,
      'due_soon', (select coalesce(jsonb_agg(x order by x.ex_factory_date), '[]') from (
                    select o.order_no, b.legal_name as buyer, o.ex_factory_date, o.total_qty, o.status, coalesce(t.risk_status, 'on_track') as risk,
                           (o.ex_factory_date - current_date) as days_left
                      from public.orders o join public.buyers b on b.id = o.buyer_id left join public.order_tna t on t.order_id = o.id
                     where o.status not in ('draft','shipped','closed') and o.ex_factory_date is not null
                     order by o.ex_factory_date limit 6) x),
      'risk', (select jsonb_build_object(
                 'on_track', count(*) filter (where coalesce(t.risk_status, 'on_track') = 'on_track'),
                 'at_risk', count(*) filter (where t.risk_status = 'at_risk'),
                 'delayed', count(*) filter (where t.risk_status = 'delayed'),
                 'escalated', count(*) filter (where t.risk_status = 'escalated'))
                 from public.orders o left join public.order_tna t on t.order_id = o.id where o.status not in ('draft','shipped','closed'))));
  end if;

  if c_prod then
    j := j || jsonb_build_object('production', jsonb_build_object(
      'today_output', (select coalesce(sum(output), 0) from public.sewing_hourly where entry_date = current_date and operation_id is null and employee_id is null),
      'today_target', (select coalesce(sum(target), 0) from public.sewing_hourly where entry_date = current_date and operation_id is null and employee_id is null),
      'cut_week', (select coalesce(sum(co.cut_qty - co.rejected_qty), 0) from public.cut_output co join public.cut_orders c on c.id = co.cut_order_id where c.cut_date > current_date - 7),
      'wip', (select coalesce(sum(wip_qty), 0) from public.sewing_wip_v),
      'trend', (select coalesce(jsonb_agg(x order by x.d), '[]') from (
                 select g.d::date as d, to_char(g.d, 'DD Mon') as label,
                        (select coalesce(sum(h.target), 0) from public.sewing_hourly h where h.entry_date = g.d::date and h.operation_id is null and h.employee_id is null) as target,
                        (select coalesce(sum(h.output), 0) from public.sewing_hourly h where h.entry_date = g.d::date and h.operation_id is null and h.employee_id is null) as output
                   from generate_series(current_date - 13, current_date, interval '1 day') g(d)) x),
      'lines_today', (select coalesce(jsonb_agg(x order by x.name), '[]') from (
                 select l.name, coalesce(sum(h.target), 0) as target, coalesce(sum(h.output), 0) as output
                   from public.production_lines l left join public.sewing_hourly h on h.line_id = l.id and h.entry_date = current_date and h.operation_id is null and h.employee_id is null
                  where l.is_active and l.line_type = 'sewing' group by l.name) x),
      'plans_behind', (select count(*) from public.production_plans pl join public.plan_progress_v pg on pg.plan_id = pl.id
                        where pl.status in ('planned','in_progress') and pg.planned_to_date > 0 and pg.actual_qty < pg.planned_to_date * 0.9)));
  end if;

  if c_qc then
    j := j || jsonb_build_object('quality', jsonb_build_object(
      'inspections_30', (select count(*) from public.inspections where status = 'submitted' and insp_date > current_date - 30),
      'pass_rate_30', (select round(100.0 * count(*) filter (where result = 'pass') / nullif(count(*), 0), 1) from public.inspections where status = 'submitted' and insp_date > current_date - 30),
      'failed_30', (select count(*) from public.inspections where status = 'submitted' and result = 'fail' and insp_date > current_date - 30),
      'capa_open', (select count(*) from public.capas where status in ('open','in_progress')),
      'top_defects', (select coalesce(jsonb_agg(x), '[]') from (select d.defect_name as name, sum(d.qty) as qty from public.inspection_defects d
                        join public.inspections i on i.id = d.inspection_id where i.insp_date > current_date - 30 group by 1 order by 2 desc limit 5) x)));
  end if;

  if c_mat then
    j := j || jsonb_build_object('material', jsonb_build_object(
      'shortage_lines', (select count(*) from public.material_shortages(null) where shortage > 0),
      'po_open', (select count(*) from public.purchase_orders where status in ('approved','sent','partially_received')),
      'po_pending', (select count(*) from public.purchase_orders where status = 'pending_approval'),
      'po_late', (select count(*) from public.purchase_orders where status in ('approved','sent','partially_received') and delivery_date < current_date),
      'pr_pending', (select count(*) from public.purchase_requisitions where status = 'submitted'),
      'below_min', (select count(*) from public.stock_summary_v where is_active and min_stock > 0 and free_qty < min_stock),
      'qc_hold', (select count(*) from public.stock_batches where status = 'quarantine'),
      'stock_value', (select coalesce(sum(value), 0) from public.stock_summary_v),
      'by_category', (select coalesce(jsonb_agg(x), '[]') from (select category, round(sum(value)) as value from public.stock_summary_v where value > 0 group by 1 order by 2 desc) x),
      'deliveries', (select coalesce(jsonb_agg(x order by x.delivery_date), '[]') from (
                      select po.po_no, v.name as vendor, po.delivery_date, po.status, (po.delivery_date - current_date) as days_left
                        from public.purchase_orders po join public.vendors v on v.id = po.vendor_id
                       where po.status in ('approved','sent','partially_received') order by po.delivery_date limit 5) x)));
  end if;

  if c_exp then
    j := j || jsonb_build_object('export', jsonb_build_object(
      'shipped_month', (select count(*) from public.shipments where dispatch_date >= v_m0),
      'shipped_pcs_month', (select coalesce(sum(c.qty), 0) from public.cartons c join public.shipments s on s.id = c.shipment_id where s.dispatch_date >= v_m0),
      'cartons_ready', (select count(*) from public.cartons where status = 'packed'),
      'release_pending', (select count(*) from public.shipments where release_status = 'pending'),
      'upcoming', (select coalesce(jsonb_agg(x order by x.etd), '[]') from (
                    select s.shipment_no, b.legal_name as buyer, s.etd, s.status, s.mode, (s.etd - current_date) as days_left,
                           (select count(*) from public.shipment_documents d where d.shipment_id = s.id and ((d.required and d.status = 'pending') or d.status = 'discrepancy')) as docs_pending
                      from public.shipments s join public.buyers b on b.id = s.buyer_id
                     where s.status in ('planning','booked','ready','released') and s.etd is not null
                     order by s.etd limit 5) x)));
  end if;

  if c_fin then
    j := j || jsonb_build_object('finance', jsonb_build_object(
      'receivable', (select coalesce(sum(balance_inr), 0) from public.invoice_balances_v where status = 'issued' and inv_type = 'commercial'),
      'overdue', (select coalesce(sum(balance_inr), 0) from public.invoice_balances_v where status = 'issued' and inv_type = 'commercial' and days_overdue > 0),
      'received_month', (select coalesce(sum(amount_inr), 0) from public.receipts where receipt_date >= v_m0),
      'payable', (select coalesce(sum(balance), 0) from public.vendor_bill_balances_v),
      'ageing', (select coalesce(jsonb_agg(x order by x.ord), '[]') from (
                  select s.label, s.ord, coalesce(sum(ib.balance_inr), 0) as amount
                    from (values ('Not due', 1, 'not_due'), ('1–30', 2, '1-30'), ('31–60', 3, '31-60'), ('61–90', 4, '61-90'), ('90+', 5, '90+')) as s(label, ord, bucket)
                    left join public.invoice_balances_v ib on ib.bucket = s.bucket and ib.status = 'issued' and ib.inv_type = 'commercial'
                   group by s.label, s.ord) x),
      'cash_monthly', (select coalesce(jsonb_agg(x order by x.m), '[]') from (
                  select to_char(g.m, 'YYYY-MM') as m, to_char(g.m, 'Mon') as label,
                         (select coalesce(sum(total_inr), 0) from public.invoice_balances_v where status = 'issued' and inv_type = 'commercial' and date_trunc('month', invoice_date) = g.m) as invoiced,
                         (select coalesce(sum(amount_inr), 0) from public.receipts where date_trunc('month', receipt_date) = g.m) as received
                    from generate_series(date_trunc('month', current_date) - interval '5 months', date_trunc('month', current_date), interval '1 month') g(m)) x)));
  end if;

  if c_hr then
    j := j || jsonb_build_object('hr', jsonb_build_object(
      'headcount', (select count(*) from public.employees where is_active),
      'present_today', (select coalesce(sum(case when status = 'P' then 1 when status = 'HD' then 0.5 else 0 end), 0) from public.attendance where att_date = current_date),
      'absent_today', (select count(*) from public.attendance where att_date = current_date and status in ('A','LWP')),
      'marked_today', (select count(*) from public.attendance where att_date = current_date),
      'ot_month', (select coalesce(sum(ot_hours), 0) from public.attendance where att_date >= v_m0),
      'leave_pending', (select count(*) from public.leave_requests where status = 'pending')));
  end if;
  return j;
end $$;
revoke all on function public.dashboard_data() from public, anon;
grant execute on function public.dashboard_data() to authenticated;

notify pgrst, 'reload schema';
