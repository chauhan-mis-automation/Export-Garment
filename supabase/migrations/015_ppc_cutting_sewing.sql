-- =====================================================================
-- Export Garment ERP — Migration 015: PPC (Module 8) + Cutting (Module 9) + Sewing (Module 10)
-- PDF Page 6, Module 8 – PPC:
--   • Order-wise and style-wise production plan
--   • Factory, floor, line, shift and work-centre capacity master
--   • Cutting and sewing capacity, available working days and shift calendars
--   • Line allocation, style loading plan and order priority
--   • Material readiness and approval readiness checks before planned start
--   • Daily/shift-wise production targets and planned start/finish dates
--   • Machine, manpower and downtime constraints where data is available
--   • Planned vs actual production, capacity utilization and bottleneck reporting
--   • Re-planning when order priority, material arrival or production output changes
--   • Delivery risk and delayed-order alerts
--   Illustration: 10,000 pcs / 500 pcs daily = 20 production days (efficiency, hours, holidays, line capacity)
-- PDF Page 7, Module 9 – Cutting:
--   • Cutting plan and cutting order generation • Fabric roll allocation and issue to cutting
--   • Marker, lay and spreading details • Bundle number, size, color, shade and quantity identification
--   • Planned vs actual cut quantity by size/color • Cutting output, shortage, excess, rejection and wastage entry
--   • Cutting QC and defect records • Balance fabric and remnant return to store
--   • Cutting completion status and sewing handover
--   Workflow: Cut plan → roll issue → spreading/marker → cutting → bundle identification → QC → sewing handover
-- PDF Page 7, Module 10 – Sewing:
--   • Sewing line master, supervisor, shift and operator allocation • Style/operation allocation and line loading
--   • Hourly production entry and daily production summary • Target vs actual by line, shift, style and operation
--   • Input, output, WIP, rework and rejection quantities • Downtime reason and line stoppage record
--   • Operator/line productivity and efficiency (standard minutes) • Supervisor remarks and production approval
--   • Sewing completion and transfer to finishing
--   Example: 9–10 AM target 60, actual 55; 10–11 AM target 60, actual 58 → gap + cumulative achievement
-- Pehle 001–014 chal chuke hone chahiye. Supabase SQL Editor mein poora paste karke "Run" karo. Dobara chalana safe hai.
-- =====================================================================

-- =====================================================================
-- PART A — PPC MASTERS: lines, holidays, operation bulletin
-- =====================================================================

create table if not exists public.production_lines (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique,                 -- L1, CUT-1
  name            text not null,
  line_type       text not null default 'sewing',       -- cutting / sewing / finishing (work-centre)
  floor           text,
  supervisor      text,
  supervisor_id   uuid references public.profiles(id) on delete set null,
  operators       integer not null default 0,
  helpers         integer not null default 0,
  machines        integer not null default 0,
  shifts          integer not null default 1,
  shift_hours     numeric(4,2) not null default 8,
  efficiency_pct  numeric(5,2) not null default 60,
  daily_capacity  integer not null default 0,           -- pcs/day jab SMV na ho (cutting / finishing)
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  constraint production_lines_type_chk check (line_type in ('cutting','sewing','finishing')),
  constraint production_lines_nums_chk check (operators >= 0 and machines >= 0 and shifts between 1 and 3 and shift_hours > 0 and efficiency_pct > 0 and efficiency_pct <= 150)
);

create table if not exists public.factory_holidays (
  holiday_date date primary key,
  name         text not null
);

-- Weekly off (0 = Sunday … 6 = Saturday)
insert into public.app_settings (key, value)
values ('weekly_off_days', '[0]'::jsonb)
on conflict (key) do nothing;

create or replace function public.is_working_day(d date)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.factory_holidays h where h.holiday_date = d)
     and not (extract(dow from d)::int in (
           select (jsonb_array_elements_text(coalesce((select value from public.app_settings where key = 'weekly_off_days'), '[0]'::jsonb)))::int));
$$;

-- Start se n working days (start khud day 1 agar working ho)
create or replace function public.working_day_add(p_start date, p_days integer)
returns date language plpgsql stable security definer set search_path = '' as $$
declare d date := p_start; n integer := 0;
begin
  if p_start is null or p_days is null or p_days <= 0 then return p_start; end if;
  loop
    if public.is_working_day(d) then n := n + 1; end if;
    exit when n >= p_days;
    d := d + 1;
    if d > p_start + 1000 then exit; end if;
  end loop;
  return d;
end $$;

create or replace function public.working_days_between(p_from date, p_to date)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(count(*)::int, 0) from generate_series(p_from, p_to, interval '1 day') g where p_from is not null and p_to is not null and public.is_working_day(g::date);
$$;
grant execute on function public.is_working_day(date) to authenticated;
grant execute on function public.working_day_add(date, integer) to authenticated;
grant execute on function public.working_days_between(date, date) to authenticated;

-- Operation bulletin (style-wise operations + SMV) — sewing operation allocation
create table if not exists public.style_operations (
  id              uuid primary key default gen_random_uuid(),
  order_style_id  uuid not null references public.order_styles(id) on delete cascade,
  seq             integer not null default 1,
  operation       text not null,
  machine         text,
  smv             numeric(8,3) not null default 0,       -- standard minute value
  operators       numeric(5,1) not null default 1,       -- kitne operator lagenge
  created_at      timestamptz not null default now(),
  constraint style_operations_smv_chk check (smv >= 0)
);
create index if not exists style_operations_style_idx on public.style_operations (order_style_id, seq);

create or replace view public.style_smv_v with (security_invoker = true) as
  select order_style_id, round(sum(smv), 3) as smv, count(*)::int as operations, round(sum(operators), 1) as operators
    from public.style_operations group by order_style_id;

-- Factory ke liye style list (price ke bina) — Cutting / Production / QC ko orders table ka access nahi
create or replace view public.production_styles_v as
  select s.id as order_style_id, s.style_no, s.buyer_style_no, s.description, s.colors, s.sizes, s.qty_breakdown, s.total_qty, s.sort_order,
         o.id as order_id, o.order_no, o.status as order_status, o.buyer_po_no, o.ex_factory_date, o.delivery_date,
         b.legal_name as buyer_name, m.full_name as merchandiser_name,
         (select sm.smv from public.style_smv_v sm where sm.order_style_id = s.id) as smv
    from public.order_styles s
    join public.orders o on o.id = s.order_id
    join public.buyers b on b.id = o.buyer_id
    left join public.profiles m on m.id = o.merchandiser_id
   where o.status not in ('draft')
     and public.has_any_role(array['super_admin','director','merchandiser','ppc_manager','production_manager','cutting_supervisor','qc_manager','store_manager','packing_team']);
grant select on public.production_styles_v to authenticated;

-- =====================================================================
-- PART B — PRODUCTION PLAN (PPC)
-- =====================================================================

create table if not exists public.production_plans (
  id               uuid primary key default gen_random_uuid(),
  plan_no          text unique,
  order_id         uuid not null references public.orders(id) on delete cascade,
  order_style_id   uuid not null references public.order_styles(id) on delete cascade,
  process          text not null default 'sewing',
  line_id          uuid not null references public.production_lines(id),
  planned_qty      integer not null,
  smv              numeric(8,3),
  efficiency_pct   numeric(5,2),
  daily_target     integer not null,
  planned_start    date not null,
  planned_finish   date not null,
  priority         integer not null default 3,          -- 1 = sabse zaroori
  status           text not null default 'planned',
  remarks          text,
  replan_count     integer not null default 0,
  risk_alerted_on  date,
  created_by       uuid references public.profiles(id) default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint production_plans_process_chk check (process in ('cutting','sewing','finishing')),
  constraint production_plans_status_chk check (status in ('planned','in_progress','completed','cancelled')),
  constraint production_plans_qty_chk check (planned_qty > 0 and daily_target > 0 and planned_finish >= planned_start and priority between 1 and 5)
);
create index if not exists production_plans_line_idx on public.production_plans (line_id, planned_start);
create index if not exists production_plans_style_idx on public.production_plans (order_style_id);

create table if not exists public.plan_events (
  id         bigint generated always as identity primary key,
  plan_id    uuid not null references public.production_plans(id) on delete cascade,
  event      text not null,
  note       text,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);

-- Roz ka target: SMV ho to (operators × shifts × hours × 60 × efficiency) / SMV, warna line ki daily capacity
create or replace function public.calc_daily_target(p_line uuid, p_smv numeric, p_eff numeric default null)
returns integer language sql stable security definer set search_path = '' as $$
  select case
           when coalesce(p_smv, 0) > 0 then greatest(floor(l.operators * l.shifts * l.shift_hours * 60 * coalesce(p_eff, l.efficiency_pct) / 100 / p_smv)::int, 1)
           else nullif(l.daily_capacity, 0)
         end
    from public.production_lines l where l.id = p_line;
$$;
grant execute on function public.calc_daily_target(uuid, numeric, numeric) to authenticated;

-- Plan readiness: material + approvals (PDF: checks before planned start)
create or replace function public.plan_readiness(p_style uuid)
returns table (check_code text, label text, ok boolean, detail text)
language plpgsql stable security definer set search_path = '' as $$
declare v_order uuid; v_short numeric; v_items int; v_bom text; v_pp text; v_fab date;
begin
  if not public.has_any_role(array['super_admin','director','merchandiser','ppc_manager','production_manager','cutting_supervisor','qc_manager','store_manager']) then
    raise exception 'You do not have permission to do this';
  end if;
  select order_id into v_order from public.order_styles where id = p_style;
  select status into v_bom from public.boms where order_style_id = p_style and is_latest order by revision_no desc limit 1;
  return query select 'bom'::text, 'BOM approved'::text, coalesce(v_bom = 'approved', false),
                      coalesce(case v_bom when 'approved' then 'Approved' else 'BOM is ' || replace(v_bom, '_', ' ') end, 'No BOM yet');

  select count(*), coalesce(sum(r.required - r.issued - r.reserved_stock), 0)
    into v_items, v_short
    from public.material_requirements(v_order) r
   where r.order_style_id = p_style and r.required - r.issued - r.reserved_stock > 0.001;
  return query select 'material'::text, 'Material in store (reserved / issued)'::text, coalesce(v_bom = 'approved', false) and v_items = 0,
                      case when v_bom is distinct from 'approved' then 'Needs an approved BOM'
                           when v_items = 0 then 'All BOM materials in store'
                           else v_items || ' item(s) not yet in store' end;

  select string_agg(distinct status, ', ') into v_pp from public.order_approvals
   where order_id = v_order and approval_type = 'pp_sample' and (order_style_id = p_style or order_style_id is null);
  return query select 'pp_sample'::text, 'PP sample approved'::text,
                      coalesce(v_pp = 'approved', false) or v_pp is null and exists (select 1 from public.order_milestones m where m.order_id = v_order and m.code = 'pp_approval' and (m.actual_date is not null or m.is_na)),
                      coalesce('PP sample: ' || replace(v_pp, 'pending', 'not submitted'), 'No PP sample approval record');

  select actual_date into v_fab from public.order_milestones where order_id = v_order and code = 'fabric_inhouse';
  return query select 'fabric_inhouse'::text, 'Fabric in-house (T&A)'::text, v_fab is not null,
                      coalesce('Done ' || to_char(v_fab, 'DD Mon'), 'Not marked done in T&A');
end $$;
revoke all on function public.plan_readiness(uuid) from public, anon;
grant execute on function public.plan_readiness(uuid) to authenticated;

-- Save plan (new / re-plan). p: {id?, order_style_id, process, line_id, planned_qty, smv?, efficiency_pct?, daily_target?, planned_start, priority, remarks, reason}
create or replace function public.save_production_plan(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id     uuid := nullif(p->>'id','')::uuid;
  old      public.production_plans;
  v_style  public.order_styles;
  v_order  public.orders;
  l        public.production_lines;
  v_qty    integer := nullif(p->>'planned_qty','')::int;
  v_smv    numeric := nullif(p->>'smv','')::numeric;
  v_eff    numeric := nullif(p->>'efficiency_pct','')::numeric;
  v_target integer := nullif(p->>'daily_target','')::int;
  v_start  date := nullif(p->>'planned_start','')::date;
  v_finish date;
  v_proc   text := coalesce(nullif(p->>'process',''), 'sewing');
  v_reason text := nullif(trim(p->>'reason'),'');
  v_no     text;
begin
  if not public.has_any_role(array['super_admin','director','ppc_manager','production_manager']) then raise exception 'Only PPC / Production can plan'; end if;
  if v_id is not null then
    select * into old from public.production_plans where id = v_id for update;
    if not found then raise exception 'Plan not found'; end if;
    if old.status in ('completed','cancelled') then raise exception 'This plan is % and cannot be changed', old.status; end if;
  end if;
  select * into v_style from public.order_styles where id = coalesce(nullif(p->>'order_style_id','')::uuid, old.order_style_id);
  if not found then raise exception 'Select the order style'; end if;
  select * into v_order from public.orders where id = v_style.order_id;
  if v_order.status in ('draft','shipped','closed') then raise exception 'Order % is % — only confirmed orders can be planned', v_order.order_no, v_order.status; end if;
  select * into l from public.production_lines where id = coalesce(nullif(p->>'line_id','')::uuid, old.line_id);
  if not found or not l.is_active then raise exception 'Select an active line'; end if;
  if l.line_type <> v_proc then raise exception '% is a % line, not %', l.name, l.line_type, v_proc; end if;
  if v_qty is null or v_qty <= 0 then raise exception 'Planned quantity must be more than 0'; end if;
  if v_start is null then raise exception 'Enter the planned start date'; end if;
  if v_smv is null and v_proc = 'sewing' then select smv into v_smv from public.style_smv_v where order_style_id = v_style.id; end if;
  if v_target is null then v_target := public.calc_daily_target(l.id, v_smv, v_eff); end if;
  if v_target is null or v_target <= 0 then raise exception 'Enter the daily target (or SMV / line daily capacity)'; end if;
  if not public.is_working_day(v_start) then raise exception '% is a holiday / weekly off — pick a working day', to_char(v_start, 'DD Mon YYYY'); end if;
  v_finish := public.working_day_add(v_start, ceil(v_qty::numeric / v_target)::int);

  if v_id is null then
    v_no := public.next_doc_no('plan', 'PLN');
    insert into public.production_plans (plan_no, order_id, order_style_id, process, line_id, planned_qty, smv, efficiency_pct, daily_target,
                                         planned_start, planned_finish, priority, remarks)
    values (v_no, v_order.id, v_style.id, v_proc, l.id, v_qty, v_smv, v_eff, v_target, v_start, v_finish,
            coalesce(nullif(p->>'priority','')::int, 3), nullif(trim(p->>'remarks'),''))
    returning id into v_id;
    insert into public.plan_events (plan_id, event, note)
    values (v_id, 'planned', l.name || ' · ' || v_qty || ' pcs · ' || v_target || '/day · ' || to_char(v_start, 'DD Mon') || ' → ' || to_char(v_finish, 'DD Mon'));
  else
    if (old.line_id, old.planned_qty, old.daily_target, old.planned_start) is distinct from (l.id, v_qty, v_target, v_start) then
      if v_reason is null then raise exception 'Write the reason for re-planning (e.g. fabric arrived late, priority changed)'; end if;
      update public.production_plans set replan_count = replan_count + 1 where id = v_id;
      insert into public.plan_events (plan_id, event, note)
      values (v_id, 'replanned', v_reason || ' · was ' || to_char(old.planned_start, 'DD Mon') || '–' || to_char(old.planned_finish, 'DD Mon') || ', now '
                                  || to_char(v_start, 'DD Mon') || '–' || to_char(v_finish, 'DD Mon'));
    end if;
    update public.production_plans set line_id = l.id, planned_qty = v_qty, smv = v_smv, efficiency_pct = v_eff, daily_target = v_target,
           planned_start = v_start, planned_finish = v_finish, priority = coalesce(nullif(p->>'priority','')::int, priority),
           remarks = nullif(trim(p->>'remarks'),''), updated_at = now()
     where id = v_id;
  end if;

  -- Delivery risk: plan ex-factory ke baad khatam ho raha hai
  if v_order.ex_factory_date is not null and v_finish > v_order.ex_factory_date - (case v_proc when 'cutting' then 15 when 'sewing' then 6 else 2 end) then
    perform public.notify_user(v_order.merchandiser_id, 'Delivery risk: ' || v_order.order_no,
      initcap(v_proc) || ' plan finishes ' || to_char(v_finish, 'DD Mon') || ' · ex-factory ' || to_char(v_order.ex_factory_date, 'DD Mon'), '/ppc?tab=plans');
    perform public.notify_roles(array['director','ppc_manager'], 'Delivery risk: ' || v_order.order_no,
      initcap(v_proc) || ' plan finishes ' || to_char(v_finish, 'DD Mon') || ' · ex-factory ' || to_char(v_order.ex_factory_date, 'DD Mon'), '/ppc?tab=plans');
  end if;
  return v_id;
end $$;
revoke all on function public.save_production_plan(jsonb) from public, anon;
grant execute on function public.save_production_plan(jsonb) to authenticated;

create or replace function public.set_plan_status(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_any_role(array['super_admin','director','ppc_manager','production_manager']) then raise exception 'Only PPC / Production can change a plan'; end if;
  if p_status not in ('planned','in_progress','completed','cancelled') then raise exception 'Unknown status'; end if;
  if p_status = 'cancelled' and coalesce(trim(p_note),'') = '' then raise exception 'Write why the plan is cancelled'; end if;
  update public.production_plans set status = p_status, updated_at = now() where id = p_id;
  if not found then raise exception 'Plan not found'; end if;
  insert into public.plan_events (plan_id, event, note) values (p_id, p_status, nullif(trim(p_note),''));
end $$;
revoke all on function public.set_plan_status(uuid, text, text) from public, anon;
grant execute on function public.set_plan_status(uuid, text, text) to authenticated;

-- =====================================================================
-- PART C — CUTTING
-- =====================================================================

create table if not exists public.cut_orders (
  id                 uuid primary key default gen_random_uuid(),
  cut_no             text unique,
  order_id           uuid not null references public.orders(id) on delete cascade,
  order_style_id     uuid not null references public.order_styles(id) on delete cascade,
  plan_id            uuid references public.production_plans(id) on delete set null,
  color              text not null,
  marker_ref         text,
  marker_length      numeric(8,3),                       -- m per ply
  marker_width       text,
  marker_efficiency  numeric(5,2),
  ratio              jsonb not null default '{}'::jsonb,  -- {"S":1,"M":2,"L":2,"XL":1}
  plies              integer not null default 0,
  planned_qty        integer not null default 0,
  cut_date           date,
  fabric_used        numeric(12,3),
  remnant_qty        numeric(12,3),
  status             text not null default 'planned',     -- planned → spreading → cut → handed_over / closed
  qc_status          text not null default 'pending',     -- pending / passed / failed
  qc_remarks         text,
  qc_by              uuid references public.profiles(id),
  qc_at              timestamptz,
  bundle_size        integer not null default 20,
  remarks            text,
  created_by         uuid references public.profiles(id) default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint cut_orders_status_chk check (status in ('planned','spreading','cut','handed_over','closed','cancelled')),
  constraint cut_orders_qc_chk check (qc_status in ('pending','passed','failed')),
  constraint cut_orders_plies_chk check (plies >= 0 and bundle_size between 1 and 500)
);
create index if not exists cut_orders_style_idx on public.cut_orders (order_style_id);

-- Lay / spreading: har roll kitni plies
create table if not exists public.cut_lays (
  id            uuid primary key default gen_random_uuid(),
  cut_order_id  uuid not null references public.cut_orders(id) on delete cascade,
  lay_no        integer not null default 1,
  batch_id      uuid references public.stock_batches(id) on delete set null,
  roll_no       text,
  lot_no        text,
  shade         text,
  plies         integer not null default 0,
  fabric_used   numeric(12,3),
  end_bits      numeric(12,3),
  remarks       text,
  constraint cut_lays_plies_chk check (plies >= 0)
);
create index if not exists cut_lays_cut_idx on public.cut_lays (cut_order_id, lay_no);

-- Size-wise planned vs actual
create table if not exists public.cut_output (
  cut_order_id  uuid not null references public.cut_orders(id) on delete cascade,
  size          text not null,
  planned_qty   integer not null default 0,
  cut_qty       integer not null default 0,
  rejected_qty  integer not null default 0,
  primary key (cut_order_id, size),
  constraint cut_output_qty_chk check (cut_qty >= 0 and rejected_qty >= 0 and rejected_qty <= cut_qty)
);

create table if not exists public.cut_defects (
  id            uuid primary key default gen_random_uuid(),
  cut_order_id  uuid not null references public.cut_orders(id) on delete cascade,
  defect        text not null,
  qty           integer not null default 0,
  remarks       text,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);

create table if not exists public.bundles (
  id              uuid primary key default gen_random_uuid(),
  bundle_no       text not null unique,                 -- CUT-2026-0001-001
  cut_order_id    uuid not null references public.cut_orders(id) on delete cascade,
  order_id        uuid not null references public.orders(id) on delete cascade,
  order_style_id  uuid not null references public.order_styles(id) on delete cascade,
  color           text not null,
  size            text not null,
  shade           text,
  lot_no          text,
  qty             integer not null,
  status          text not null default 'cut',           -- cut → issued (sewing line) → sewn
  line_id         uuid references public.production_lines(id) on delete set null,
  issued_at       timestamptz,
  issued_by       uuid references public.profiles(id),
  created_at      timestamptz not null default now(),
  constraint bundles_status_chk check (status in ('cut','issued','sewn')),
  constraint bundles_qty_chk check (qty > 0)
);
create index if not exists bundles_style_idx on public.bundles (order_style_id, status);
create index if not exists bundles_line_idx on public.bundles (line_id, status);

create table if not exists public.cut_events (
  id            bigint generated always as identity primary key,
  cut_order_id  uuid not null references public.cut_orders(id) on delete cascade,
  event         text not null,
  note          text,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);

-- Cut order banana. p: {order_style_id, color, plan_id?, ratio:{S:1,..}, plies, marker_ref, marker_length, marker_width, marker_efficiency, bundle_size, remarks}
create or replace function public.create_cut_order(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  st      public.order_styles;
  o       public.orders;
  v_id    uuid;
  v_no    text;
  v_plies integer := coalesce(nullif(p->>'plies','')::int, 0);
  v_ratio jsonb := coalesce(p->'ratio', '{}'::jsonb);
  k       text;
  v_total integer := 0;
begin
  if not public.has_any_role(array['super_admin','director','ppc_manager','production_manager','cutting_supervisor']) then raise exception 'Only Cutting / PPC / Production can create cut orders'; end if;
  select * into st from public.order_styles where id = nullif(p->>'order_style_id','')::uuid;
  if not found then raise exception 'Select the order style'; end if;
  select * into o from public.orders where id = st.order_id;
  if o.status in ('draft','shipped','closed') then raise exception 'Order % is % — cannot cut', o.order_no, o.status; end if;
  if coalesce(trim(p->>'color'),'') = '' or not (trim(p->>'color') = any (st.colors)) then raise exception 'Select a colour of this style'; end if;
  if v_plies <= 0 then raise exception 'Enter the number of plies'; end if;
  for k in select jsonb_object_keys(v_ratio) loop
    if not (k = any (st.sizes)) then raise exception 'Size % is not in this style', k; end if;
    v_total := v_total + coalesce((v_ratio->>k)::int, 0) * v_plies;
  end loop;
  if v_total <= 0 then raise exception 'Enter the size ratio (e.g. S 1, M 2, L 2, XL 1)'; end if;

  v_no := public.next_doc_no('cut', 'CUT');
  insert into public.cut_orders (cut_no, order_id, order_style_id, plan_id, color, marker_ref, marker_length, marker_width, marker_efficiency,
                                 ratio, plies, planned_qty, bundle_size, remarks)
  values (v_no, o.id, st.id, nullif(p->>'plan_id','')::uuid, trim(p->>'color'), nullif(trim(p->>'marker_ref'),''), nullif(p->>'marker_length','')::numeric,
          nullif(trim(p->>'marker_width'),''), nullif(p->>'marker_efficiency','')::numeric, v_ratio, v_plies, v_total,
          coalesce(nullif(p->>'bundle_size','')::int, 20), nullif(trim(p->>'remarks'),''))
  returning id into v_id;
  insert into public.cut_output (cut_order_id, size, planned_qty)
  select v_id, s, coalesce((v_ratio->>s)::int, 0) * v_plies from unnest(st.sizes) s where coalesce((v_ratio->>s)::int, 0) > 0;
  insert into public.cut_events (cut_order_id, event, note) values (v_id, 'created', st.style_no || ' · ' || trim(p->>'color') || ' · ' || v_plies || ' plies · ' || v_total || ' pcs');
  return v_id;
end $$;
revoke all on function public.create_cut_order(jsonb) from public, anon;
grant execute on function public.create_cut_order(jsonb) to authenticated;

-- Lay / spreading save. p: {cut_order_id, lays:[{batch_id?, roll_no, lot_no, shade, plies, fabric_used, end_bits, remarks}], marker_*?}
create or replace function public.save_cut_lays(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.cut_orders; x jsonb; n integer := 0; b public.stock_batches; v_plies integer := 0;
begin
  if not public.has_any_role(array['super_admin','director','production_manager','cutting_supervisor']) then raise exception 'Only the Cutting team can enter lays'; end if;
  select * into c from public.cut_orders where id = (p->>'cut_order_id')::uuid for update;
  if not found then raise exception 'Cut order not found'; end if;
  if c.status not in ('planned','spreading') then raise exception 'Lays can be changed only before cutting is posted'; end if;
  delete from public.cut_lays where cut_order_id = c.id;
  for x in select * from jsonb_array_elements(coalesce(p->'lays','[]'::jsonb)) loop
    n := n + 1;
    b := null;
    if nullif(x->>'batch_id','') is not null then
      select * into b from public.stock_batches where id = (x->>'batch_id')::uuid;
    end if;
    insert into public.cut_lays (cut_order_id, lay_no, batch_id, roll_no, lot_no, shade, plies, fabric_used, end_bits, remarks)
    values (c.id, n, b.id, coalesce(nullif(trim(x->>'roll_no'),''), b.roll_no), coalesce(nullif(trim(x->>'lot_no'),''), b.lot_no),
            coalesce(nullif(trim(x->>'shade'),''), b.shade), coalesce(nullif(x->>'plies','')::int, 0),
            nullif(x->>'fabric_used','')::numeric, nullif(x->>'end_bits','')::numeric, nullif(trim(x->>'remarks'),''));
    v_plies := v_plies + coalesce(nullif(x->>'plies','')::int, 0);
  end loop;
  update public.cut_orders set status = case when n > 0 then 'spreading' else 'planned' end,
         marker_ref = coalesce(nullif(trim(p->>'marker_ref'),''), marker_ref),
         marker_length = coalesce(nullif(p->>'marker_length','')::numeric, marker_length),
         marker_efficiency = coalesce(nullif(p->>'marker_efficiency','')::numeric, marker_efficiency),
         updated_at = now()
   where id = c.id;
  if n > 0 then
    insert into public.cut_events (cut_order_id, event, note) values (c.id, 'lays_saved', n || ' roll(s) · ' || v_plies || ' plies');
  end if;
end $$;
revoke all on function public.save_cut_lays(jsonb) from public, anon;
grant execute on function public.save_cut_lays(jsonb) to authenticated;

-- Cutting post: size-wise actual + rejection, fabric used, remnant → bundles (shade-wise) + T&A
-- p: {cut_order_id, cut_date, fabric_used, remnant_qty, bundle_size, remarks, sizes:[{size, cut_qty, rejected_qty}]}
create or replace function public.post_cutting(p jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  c        public.cut_orders;
  x        jsonb;
  v_bs     integer;
  r        record;
  g        record;
  v_total_plies integer;
  v_good   integer;
  v_left   integer;
  v_alloc  integer;
  v_seq    integer := 0;
  v_rem    integer;
  v_q      integer;
  v_groups integer;
  v_i      integer;
  v_cut    integer := 0;
begin
  if not public.has_any_role(array['super_admin','director','production_manager','cutting_supervisor']) then raise exception 'Only the Cutting team can post cutting'; end if;
  select * into c from public.cut_orders where id = (p->>'cut_order_id')::uuid for update;
  if not found then raise exception 'Cut order not found'; end if;
  if c.status not in ('planned','spreading') then raise exception 'Cutting is already posted for %', c.cut_no; end if;
  v_bs := coalesce(nullif(p->>'bundle_size','')::int, c.bundle_size);
  if v_bs <= 0 then raise exception 'Bundle size must be more than 0'; end if;

  for x in select * from jsonb_array_elements(coalesce(p->'sizes','[]'::jsonb)) loop
    if coalesce(nullif(x->>'rejected_qty','')::int, 0) > coalesce(nullif(x->>'cut_qty','')::int, 0) then
      raise exception 'Size %: rejected cannot be more than cut', x->>'size';
    end if;
    insert into public.cut_output (cut_order_id, size, planned_qty, cut_qty, rejected_qty)
    values (c.id, x->>'size', 0, coalesce(nullif(x->>'cut_qty','')::int, 0), coalesce(nullif(x->>'rejected_qty','')::int, 0))
    on conflict (cut_order_id, size) do update set cut_qty = excluded.cut_qty, rejected_qty = excluded.rejected_qty;
    v_cut := v_cut + coalesce(nullif(x->>'cut_qty','')::int, 0);
  end loop;
  if v_cut <= 0 then raise exception 'Enter the cut quantity for at least one size'; end if;

  update public.cut_orders set status = 'cut', cut_date = coalesce(nullif(p->>'cut_date','')::date, current_date),
         fabric_used = coalesce(nullif(p->>'fabric_used','')::numeric, (select sum(fabric_used) from public.cut_lays where cut_order_id = c.id)),
         remnant_qty = nullif(p->>'remnant_qty','')::numeric, bundle_size = v_bs,
         remarks = coalesce(nullif(trim(p->>'remarks'),''), remarks), updated_at = now()
   where id = c.id;

  -- Shade groups (lays se). Lays na hon to ek group (shade = null)
  select coalesce(sum(plies), 0) into v_total_plies from public.cut_lays where cut_order_id = c.id and plies > 0;
  select count(*) into v_groups from (select distinct coalesce(shade,''), coalesce(lot_no,'') from public.cut_lays where cut_order_id = c.id and plies > 0) t;

  delete from public.bundles where cut_order_id = c.id;
  for r in select * from public.cut_output where cut_order_id = c.id and cut_qty - rejected_qty > 0 order by array_position((select sizes from public.order_styles where id = c.order_style_id), size) loop
    v_good := r.cut_qty - r.rejected_qty;
    v_left := v_good;
    v_i := 0;
    for g in
      select nullif(shade,'') as shade, nullif(lot_no,'') as lot_no, sum(plies) as plies
        from (select coalesce(shade,'') shade, coalesce(lot_no,'') lot_no, plies from public.cut_lays where cut_order_id = c.id and plies > 0
              union all select '', '', 1 where v_total_plies = 0) t
       group by 1, 2 order by 1, 2
    loop
      v_i := v_i + 1;
      v_alloc := case when v_i >= greatest(v_groups, 1) then v_left else round(v_good::numeric * g.plies / greatest(v_total_plies, 1))::int end;
      v_alloc := least(v_alloc, v_left);
      v_left := v_left - v_alloc;
      v_rem := v_alloc;
      while v_rem > 0 loop
        v_q := least(v_bs, v_rem);
        v_seq := v_seq + 1;
        insert into public.bundles (bundle_no, cut_order_id, order_id, order_style_id, color, size, shade, lot_no, qty)
        values (c.cut_no || '-' || lpad(v_seq::text, 3, '0'), c.id, c.order_id, c.order_style_id, c.color, r.size, g.shade, g.lot_no, v_q);
        v_rem := v_rem - v_q;
      end loop;
    end loop;
  end loop;

  insert into public.cut_events (cut_order_id, event, note)
  values (c.id, 'cut', v_cut || ' pcs cut · ' || (select coalesce(sum(rejected_qty),0) from public.cut_output where cut_order_id = c.id) || ' rejected · ' || v_seq || ' bundles');

  -- T&A: Cutting start; order → production
  perform public.tna_mark_done(c.order_id, 'cutting', coalesce(nullif(p->>'cut_date','')::date, current_date), c.cut_no);
  perform set_config('app.order_workflow', 'on', true);
  update public.orders set status = 'production' where id = c.order_id and status in ('confirmed','development','material_planning');
  perform set_config('app.order_workflow', 'off', true);
  update public.production_plans set status = 'in_progress', updated_at = now()
   where order_style_id = c.order_style_id and process = 'cutting' and status = 'planned';

  perform public.notify_roles(array['qc_manager'], 'Cutting QC needed: ' || c.cut_no, v_cut || ' pcs · ' || c.color, '/cutting/' || c.id);
  return v_seq;
end $$;
revoke all on function public.post_cutting(jsonb) from public, anon;
grant execute on function public.post_cutting(jsonb) to authenticated;

-- Cutting QC. p: {cut_order_id, passed bool, remarks, defects:[{defect, qty, remarks}]}
create or replace function public.cutting_qc(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.cut_orders; x jsonb; v_ok boolean := coalesce((p->>'passed')::boolean, false);
begin
  if not public.has_any_role(array['super_admin','director','qc_manager','production_manager','cutting_supervisor']) then raise exception 'Only QC / Cutting can record cutting QC'; end if;
  select * into c from public.cut_orders where id = (p->>'cut_order_id')::uuid for update;
  if not found then raise exception 'Cut order not found'; end if;
  if c.status not in ('cut','handed_over') then raise exception 'Post the cutting first'; end if;
  if not v_ok and coalesce(trim(p->>'remarks'),'') = '' then raise exception 'Write what failed'; end if;
  update public.cut_orders set qc_status = case when v_ok then 'passed' else 'failed' end, qc_remarks = nullif(trim(p->>'remarks'),''),
         qc_by = auth.uid(), qc_at = now(), updated_at = now() where id = c.id;
  for x in select * from jsonb_array_elements(coalesce(p->'defects','[]'::jsonb)) loop
    if coalesce(trim(x->>'defect'),'') <> '' then
      insert into public.cut_defects (cut_order_id, defect, qty, remarks)
      values (c.id, trim(x->>'defect'), coalesce(nullif(x->>'qty','')::int, 0), nullif(trim(x->>'remarks'),''));
    end if;
  end loop;
  insert into public.cut_events (cut_order_id, event, note) values (c.id, case when v_ok then 'qc_passed' else 'qc_failed' end, nullif(trim(p->>'remarks'),''));
  if not v_ok then
    perform public.notify_roles(array['cutting_supervisor','production_manager'], 'Cutting QC failed: ' || c.cut_no, nullif(trim(p->>'remarks'),''), '/cutting/' || c.id);
  end if;
end $$;
revoke all on function public.cutting_qc(jsonb) from public, anon;
grant execute on function public.cutting_qc(jsonb) to authenticated;

-- Bundles → sewing line (handover)
create or replace function public.handover_bundles(p_bundles uuid[], p_line uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare l public.production_lines; n integer; c record;
begin
  if not public.has_any_role(array['super_admin','director','production_manager','cutting_supervisor']) then raise exception 'Only Cutting / Production can hand over bundles'; end if;
  select * into l from public.production_lines where id = p_line;
  if not found or l.line_type <> 'sewing' or not l.is_active then raise exception 'Select an active sewing line'; end if;
  if exists (select 1 from public.bundles b join public.cut_orders co on co.id = b.cut_order_id where b.id = any (p_bundles) and co.qc_status <> 'passed') then
    raise exception 'Cutting QC is not passed for some bundles';
  end if;
  update public.bundles set status = 'issued', line_id = l.id, issued_at = now(), issued_by = auth.uid()
   where id = any (p_bundles) and status = 'cut';
  get diagnostics n = row_count;
  if n = 0 then raise exception 'No bundles to hand over (already issued?)'; end if;
  for c in select distinct cut_order_id from public.bundles where id = any (p_bundles) loop
    insert into public.cut_events (cut_order_id, event, note)
    values (c.cut_order_id, 'handover', (select count(*) || ' bundles · ' || sum(qty) || ' pcs → ' || l.name from public.bundles where id = any (p_bundles) and cut_order_id = c.cut_order_id));
    update public.cut_orders set status = 'handed_over', updated_at = now()
     where id = c.cut_order_id and not exists (select 1 from public.bundles where cut_order_id = c.cut_order_id and status = 'cut');
  end loop;
  return n;
end $$;
revoke all on function public.handover_bundles(uuid[], uuid) from public, anon;
grant execute on function public.handover_bundles(uuid[], uuid) to authenticated;

create or replace function public.cancel_cut_order(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_any_role(array['super_admin','director','production_manager','cutting_supervisor']) then raise exception 'You do not have permission to do this'; end if;
  if coalesce(trim(p_reason),'') = '' then raise exception 'Write the reason'; end if;
  update public.cut_orders set status = 'cancelled', updated_at = now() where id = p_id and status in ('planned','spreading');
  if not found then raise exception 'Only a cut order that is not yet cut can be cancelled'; end if;
  insert into public.cut_events (cut_order_id, event, note) values (p_id, 'cancelled', trim(p_reason));
end $$;
revoke all on function public.cancel_cut_order(uuid, text) from public, anon;
grant execute on function public.cancel_cut_order(uuid, text) to authenticated;

-- =====================================================================
-- PART D — SEWING: hourly production, day approval, transfer to finishing
-- =====================================================================

create table if not exists public.sewing_hourly (
  id               uuid primary key default gen_random_uuid(),
  entry_date       date not null,
  line_id          uuid not null references public.production_lines(id),
  shift            integer not null default 1,
  hour_slot        text not null,                         -- '09-10'
  order_style_id   uuid not null references public.order_styles(id) on delete cascade,
  operation_id     uuid references public.style_operations(id) on delete set null,   -- null = line output (last operation)
  target           integer not null default 0,
  output           integer not null default 0,
  rework           integer not null default 0,
  rejected         integer not null default 0,
  operators        integer,
  downtime_min     integer not null default 0,
  downtime_reason  text,
  remarks          text,
  entered_by       uuid references public.profiles(id) default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint sewing_hourly_nums_chk check (target >= 0 and output >= 0 and rework >= 0 and rejected >= 0 and downtime_min between 0 and 60)
);
create unique index if not exists sewing_hourly_slot_key
  on public.sewing_hourly (entry_date, line_id, shift, hour_slot, order_style_id, coalesce(operation_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists sewing_hourly_style_idx on public.sewing_hourly (order_style_id, line_id);

create table if not exists public.sewing_days (
  entry_date          date not null,
  line_id             uuid not null references public.production_lines(id),
  shift               integer not null default 1,
  status              text not null default 'open',      -- open → submitted → approved
  supervisor_remarks  text,
  submitted_by        uuid references public.profiles(id),
  submitted_at        timestamptz,
  approved_by         uuid references public.profiles(id),
  approved_at         timestamptz,
  approval_note       text,
  primary key (entry_date, line_id, shift),
  constraint sewing_days_status_chk check (status in ('open','submitted','approved'))
);

create table if not exists public.sewing_transfers (
  id              uuid primary key default gen_random_uuid(),
  transfer_no     text unique,
  line_id         uuid not null references public.production_lines(id),
  order_id        uuid not null references public.orders(id) on delete cascade,
  order_style_id  uuid not null references public.order_styles(id) on delete cascade,
  color           text,
  qty             integer not null,
  transfer_date   date not null default current_date,
  to_stage        text not null default 'finishing',
  remarks         text,
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now(),
  constraint sewing_transfers_qty_chk check (qty > 0)
);

-- Approved din lock
create or replace function public.sewing_hourly_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_status text; r public.sewing_hourly;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  select status into v_status from public.sewing_days where entry_date = r.entry_date and line_id = r.line_id and shift = r.shift;
  if v_status = 'approved' then raise exception 'Production for % is approved and locked', to_char(r.entry_date, 'DD Mon'); end if;
  if tg_op = 'UPDATE' then
    if (select status from public.sewing_days where entry_date = old.entry_date and line_id = old.line_id and shift = old.shift) = 'approved' then
      raise exception 'Production for % is approved and locked', to_char(old.entry_date, 'DD Mon');
    end if;
    new.updated_at := now();
  end if;
  if tg_op <> 'DELETE' then
    if new.entry_date > current_date then raise exception 'Production cannot be entered for a future date'; end if;
    if (select line_type from public.production_lines where id = new.line_id) <> 'sewing' then raise exception 'Select a sewing line'; end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists sewing_hourly_guard on public.sewing_hourly;
create trigger sewing_hourly_guard before insert or update or delete on public.sewing_hourly for each row execute function public.sewing_hourly_guard();

create or replace function public.sewing_day_action(p_date date, p_line uuid, p_shift integer, p_action text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.sewing_days; l public.production_lines; v_out integer; v_tgt integer;
begin
  if p_action = 'submit' and not public.has_any_role(array['super_admin','director','production_manager','ppc_manager']) then raise exception 'You do not have permission to do this'; end if;
  if p_action in ('approve','reopen') and not public.can_approve('production_day') then raise exception 'You are not an approver for daily production (Admin → Security & approvals)'; end if;
  select * into l from public.production_lines where id = p_line;
  if not found then raise exception 'Line not found'; end if;
  insert into public.sewing_days (entry_date, line_id, shift) values (p_date, p_line, coalesce(p_shift, 1)) on conflict do nothing;
  select * into d from public.sewing_days where entry_date = p_date and line_id = p_line and shift = coalesce(p_shift, 1) for update;
  select coalesce(sum(output), 0), coalesce(sum(target), 0) into v_out, v_tgt
    from public.sewing_hourly where entry_date = p_date and line_id = p_line and shift = coalesce(p_shift, 1) and operation_id is null;

  if p_action = 'submit' then
    if d.status <> 'open' then raise exception 'This day is already %', d.status; end if;
    if v_out = 0 and v_tgt = 0 then raise exception 'Enter the hourly production first'; end if;
    update public.sewing_days set status = 'submitted', supervisor_remarks = nullif(trim(p_note),''), submitted_by = auth.uid(), submitted_at = now()
     where entry_date = p_date and line_id = p_line and shift = d.shift;
    perform public.notify_roles(public.approver_roles('production_day'), 'Production to approve: ' || l.name || ' · ' || to_char(p_date, 'DD Mon'),
      v_out || ' / ' || v_tgt || ' pcs', '/sewing?date=' || p_date || '&line=' || p_line);
  elsif p_action in ('approve','reopen') then
    if p_action = 'approve' and d.status = 'approved' then raise exception 'Already approved'; end if;
    if p_action = 'reopen' and coalesce(trim(p_note),'') = '' then raise exception 'Write why the day is reopened'; end if;
    update public.sewing_days set status = case when p_action = 'approve' then 'approved' else 'open' end,
           approved_by = case when p_action = 'approve' then auth.uid() end, approved_at = case when p_action = 'approve' then now() end,
           approval_note = nullif(trim(p_note),'')
     where entry_date = p_date and line_id = p_line and shift = d.shift;
  else
    raise exception 'Unknown action';
  end if;
end $$;
revoke all on function public.sewing_day_action(date, uuid, integer, text, text) from public, anon;
grant execute on function public.sewing_day_action(date, uuid, integer, text, text) to authenticated;

-- Style × line WIP: input (bundles issued) − output − rejected
drop view if exists public.sewing_wip_v;
create view public.sewing_wip_v as
  with inp as (select order_style_id, line_id, sum(qty)::int as input_qty, count(*)::int as bundles from public.bundles where status in ('issued','sewn') and line_id is not null group by 1, 2),
       outp as (select order_style_id, line_id, sum(output)::int as output_qty, sum(rework)::int as rework_qty, sum(rejected)::int as rejected_qty,
                       max(entry_date) as last_entry from public.sewing_hourly where operation_id is null group by 1, 2),
       tr as (select order_style_id, line_id, sum(qty)::int as transferred_qty from public.sewing_transfers group by 1, 2)
  select k.order_style_id, k.line_id, st.order_id, st.style_no, o.order_no,
         coalesce(inp.input_qty, 0) as input_qty, coalesce(inp.bundles, 0) as bundles,
         coalesce(outp.output_qty, 0) as output_qty, coalesce(outp.rework_qty, 0) as rework_qty, coalesce(outp.rejected_qty, 0) as rejected_qty,
         coalesce(tr.transferred_qty, 0) as transferred_qty,
         coalesce(inp.input_qty, 0) - coalesce(outp.output_qty, 0) - coalesce(outp.rejected_qty, 0) as wip_qty,
         coalesce(outp.output_qty, 0) - coalesce(tr.transferred_qty, 0) as ready_to_transfer,
         outp.last_entry
    from (select order_style_id, line_id from inp union select order_style_id, line_id from outp) k
    join public.order_styles st on st.id = k.order_style_id
    join public.orders o on o.id = st.order_id
    left join inp on inp.order_style_id = k.order_style_id and inp.line_id = k.line_id
    left join outp on outp.order_style_id = k.order_style_id and outp.line_id = k.line_id
    left join tr on tr.order_style_id = k.order_style_id and tr.line_id = k.line_id
   where public.has_any_role(array['super_admin','director','merchandiser','ppc_manager','production_manager','cutting_supervisor','qc_manager','store_manager','packing_team']);
grant select on public.sewing_wip_v to authenticated;

-- Sewing complete → finishing. p: {line_id, order_style_id, qty, transfer_date, color, remarks}
create or replace function public.transfer_to_finishing(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  st     public.order_styles;
  w      record;
  v_id   uuid;
  v_no   text;
  v_qty  integer := coalesce(nullif(p->>'qty','')::int, 0);
  v_line uuid := (p->>'line_id')::uuid;
  v_done integer;
  v_need integer;
begin
  if not public.has_any_role(array['super_admin','director','production_manager']) then raise exception 'Only Production can transfer to finishing'; end if;
  select * into st from public.order_styles where id = (p->>'order_style_id')::uuid;
  if not found then raise exception 'Select the style'; end if;
  select * into w from public.sewing_wip_v where order_style_id = st.id and line_id = v_line;
  if v_qty <= 0 then raise exception 'Enter the quantity'; end if;
  if w is null or v_qty > w.ready_to_transfer then raise exception 'Only % pcs of sewing output are not yet transferred', coalesce(w.ready_to_transfer, 0); end if;
  v_no := public.next_doc_no('sewing_transfer', 'SFT');
  insert into public.sewing_transfers (transfer_no, line_id, order_id, order_style_id, color, qty, transfer_date, remarks)
  values (v_no, v_line, st.order_id, st.id, nullif(trim(p->>'color'),''), v_qty, coalesce(nullif(p->>'transfer_date','')::date, current_date), nullif(trim(p->>'remarks'),''))
  returning id into v_id;
  update public.bundles set status = 'sewn' where order_style_id = st.id and line_id = v_line and status = 'issued'
     and (select coalesce(sum(qty),0) from public.sewing_transfers where order_style_id = st.id and line_id = v_line) >=
         (select coalesce(sum(qty),0) from public.bundles where order_style_id = st.id and line_id = v_line and status in ('issued','sewn')) * 0.97;

  -- Poora order sew ho gaya? → T&A "Sewing complete" + sewing plan complete
  select coalesce(sum(t.qty), 0) into v_done from public.sewing_transfers t where t.order_id = st.order_id;
  select coalesce(sum(h.rejected), 0) + v_done into v_done from public.sewing_hourly h join public.order_styles s2 on s2.id = h.order_style_id
   where s2.order_id = st.order_id and h.operation_id is null;
  select total_qty into v_need from public.orders where id = st.order_id;
  if v_done >= v_need then
    perform public.tna_mark_done(st.order_id, 'sewing', coalesce(nullif(p->>'transfer_date','')::date, current_date), v_no);
    update public.production_plans set status = 'completed', updated_at = now() where order_id = st.order_id and process = 'sewing' and status in ('planned','in_progress');
  end if;
  perform public.notify_roles(array['packing_team','qc_manager'], 'Received for finishing: ' || v_no, st.style_no || ' · ' || v_qty || ' pcs', '/sewing?tab=transfers');
  return v_id;
end $$;
revoke all on function public.transfer_to_finishing(jsonb) from public, anon;
grant execute on function public.transfer_to_finishing(jsonb) to authenticated;

-- Hourly entry se sewing plan "in progress"
create or replace function public.sewing_hourly_after()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.production_plans set status = 'in_progress', updated_at = now()
   where order_style_id = new.order_style_id and line_id = new.line_id and process = 'sewing' and status = 'planned';
  insert into public.sewing_days (entry_date, line_id, shift) values (new.entry_date, new.line_id, new.shift) on conflict do nothing;
  return null;
end $$;
drop trigger if exists sewing_hourly_after on public.sewing_hourly;
create trigger sewing_hourly_after after insert on public.sewing_hourly for each row execute function public.sewing_hourly_after();

-- =====================================================================
-- PART E — PLANNED vs ACTUAL + ALERTS
-- =====================================================================

create or replace view public.plan_progress_v with (security_invoker = true) as
  select pl.id as plan_id,
         case pl.process
           when 'cutting' then (select coalesce(sum(co2.cut_qty - co2.rejected_qty), 0)::int from public.cut_output co2 join public.cut_orders c on c.id = co2.cut_order_id
                                 where c.order_style_id = pl.order_style_id and c.status <> 'cancelled')
           when 'sewing'  then (select coalesce(sum(h.output), 0)::int from public.sewing_hourly h
                                 where h.order_style_id = pl.order_style_id and h.line_id = pl.line_id and h.operation_id is null)
           else (select coalesce(sum(t.qty), 0)::int from public.sewing_transfers t where t.order_style_id = pl.order_style_id)
         end as actual_qty,
         least(pl.planned_qty, pl.daily_target * public.working_days_between(pl.planned_start, least(current_date, pl.planned_finish)))::int as planned_to_date
    from public.production_plans pl;

create or replace function public.notify_production_alerts()
returns integer language plpgsql security definer set search_path = '' as $$
declare x record; n integer := 0;
begin
  for x in
    select pl.id, pl.plan_no, pl.process, o.order_no, o.merchandiser_id, st.style_no, pg.actual_qty, pg.planned_to_date, ln.name as line_name
      from public.production_plans pl
      join public.plan_progress_v pg on pg.plan_id = pl.id
      join public.orders o on o.id = pl.order_id
      join public.order_styles st on st.id = pl.order_style_id
      join public.production_lines ln on ln.id = pl.line_id
     where pl.status in ('planned','in_progress') and pl.planned_start < current_date
       and pg.planned_to_date > 0 and pg.actual_qty < pg.planned_to_date * 0.9
       and pl.risk_alerted_on is distinct from current_date
  loop
    perform public.notify_roles(array['ppc_manager','production_manager'], 'Behind plan: ' || x.order_no || ' · ' || x.line_name,
      initcap(x.process) || ' ' || x.style_no || ': ' || x.actual_qty || ' done vs ' || x.planned_to_date || ' planned till today', '/ppc?tab=plans');
    perform public.notify_user(x.merchandiser_id, 'Behind plan: ' || x.order_no,
      initcap(x.process) || ' ' || x.style_no || ': ' || x.actual_qty || ' vs ' || x.planned_to_date, '/ppc?tab=plans');
    update public.production_plans set risk_alerted_on = current_date where id = x.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.notify_production_alerts() from public, anon, authenticated;

create or replace function public.run_overdue_checks()
returns integer language sql security definer set search_path = '' as $$
  select public.notify_overdue_samples() + public.notify_tna_alerts() + public.notify_purchase_alerts() + public.notify_production_alerts();
$$;
revoke all on function public.run_overdue_checks() from public, anon;
grant execute on function public.run_overdue_checks() to authenticated;

-- =====================================================================
-- PART F — RLS + AUDIT
-- =====================================================================
-- Production dekh sakte hain: Super Admin, Director, Merchandiser, PPC, Production, Cutting, QC, Store, Packing
-- Badlav: masters/plans → PPC/Production; cutting → functions; hourly entry → Production/PPC (approved din lock)
do $$
declare t text;
begin
  foreach t in array array['production_lines','factory_holidays','style_operations','production_plans','plan_events','cut_orders','cut_lays',
                           'cut_output','cut_defects','bundles','cut_events','sewing_hourly','sewing_days','sewing_transfers'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format($p$create policy %I on public.%I for select to authenticated using (public.has_any_role(array['super_admin','director','merchandiser','ppc_manager','production_manager','cutting_supervisor','qc_manager','store_manager','packing_team']))$p$, t || '_select', t);
  end loop;
  foreach t in array array['production_lines','factory_holidays'] loop
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format($p$create policy %I on public.%I for all to authenticated using (public.has_any_role(array['super_admin','director','ppc_manager','production_manager'])) with check (public.has_any_role(array['super_admin','director','ppc_manager','production_manager']))$p$, t || '_write', t);
  end loop;
end $$;
drop policy if exists style_operations_write on public.style_operations;
create policy style_operations_write on public.style_operations for all to authenticated
  using (public.has_any_role(array['super_admin','director','ppc_manager','production_manager','merchandiser']))
  with check (public.has_any_role(array['super_admin','director','ppc_manager','production_manager','merchandiser']));
drop policy if exists sewing_hourly_write on public.sewing_hourly;
create policy sewing_hourly_write on public.sewing_hourly for all to authenticated
  using (public.has_any_role(array['super_admin','director','production_manager','ppc_manager']))
  with check (public.has_any_role(array['super_admin','director','production_manager','ppc_manager']));

do $$
declare t text;
begin
  foreach t in array array['production_lines','production_plans','cut_orders','bundles','sewing_hourly','sewing_days','sewing_transfers','style_operations'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row()', t || '_audit', t);
  end loop;
end $$;

-- Starter lines (badal / hata sakte hain)
insert into public.production_lines (code, name, line_type, floor, operators, machines, shifts, shift_hours, efficiency_pct, daily_capacity)
values ('CUT-1', 'Cutting table 1', 'cutting', 'Ground floor', 6, 2, 1, 8, 70, 1500),
       ('L1', 'Sewing line 1', 'sewing', 'First floor', 30, 32, 1, 8, 60, 0),
       ('L2', 'Sewing line 2', 'sewing', 'First floor', 25, 28, 1, 8, 55, 0),
       ('FIN-1', 'Finishing section', 'finishing', 'Ground floor', 12, 4, 1, 8, 70, 1200)
on conflict (code) do nothing;

-- Approval matrix (Admin → Security & approvals): sewing production approval
insert into public.approval_matrix (doc_type, label, approver_roles, is_live, sort_order)
values ('production_day', 'Daily sewing production approval', array['production_manager','director'], true, 30)
on conflict (doc_type) do nothing;
