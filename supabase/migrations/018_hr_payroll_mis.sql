-- =====================================================================
-- Export Garment ERP — Migration 018: HR, Attendance & Payroll (Module 16) + Management MIS (Module 18 — remaining sections)
-- PDF Page 9, Module 16 – HR, Attendance & Payroll:
--   • Employee master, department, designation and reporting manager • Shift and weekly-off calendar
--   • Attendance, leave and overtime • Payroll inputs and salary calculation
--   • Operator/supervisor allocation to production line • Operator-wise output and quality trend where reliable data is captured
--   • Employee productivity and attendance reports • Role-based access and employee record confidentiality
--   Note: payroll rules, statutory deductions (PF / ESI / PT) company policy + compliance ke mutabik configure honge
-- PDF Page 10, Module 18 – Management MIS: Purchase, Inventory, PPC, Production, Quality, Packing, Export, Finance, HR MIS
--   (Sales / Order / Merchandising MIS migration 011 mein) — filters: date range, buyer, line, department
-- Pehle 001–017 chal chuke hone chahiye. Dobara chalana safe hai.
-- =====================================================================

-- =====================================================================
-- PART A — EMPLOYEES (basic: production ko dikhta hai) + PAY (confidential: sirf HR / Director)
-- =====================================================================
create table if not exists public.shifts (
  code         text primary key,              -- G (general), A, B, C
  name         text not null,
  start_time   time not null,
  end_time     time not null,
  break_min    integer not null default 60,
  is_active    boolean not null default true
);
insert into public.shifts (code, name, start_time, end_time, break_min) values
  ('G', 'General 9:00–18:00', '09:00', '18:00', 60),
  ('A', 'Shift A 6:00–14:00', '06:00', '14:00', 30),
  ('B', 'Shift B 14:00–22:00', '14:00', '22:00', 30)
on conflict (code) do nothing;

create table if not exists public.employees (
  id                   uuid primary key default gen_random_uuid(),
  emp_code             text unique,
  full_name            text not null,
  profile_id           uuid references public.profiles(id) on delete set null,   -- agar ERP user bhi hai
  department           text not null default 'Production',
  designation          text,
  emp_type             text not null default 'operator',   -- staff / supervisor / operator / helper / contract
  reporting_manager_id uuid references public.employees(id) on delete set null,
  shift_code           text references public.shifts(code) default 'G',
  line_id              uuid references public.production_lines(id) on delete set null,
  skill                text,                               -- e.g. SNLS, overlock, flatlock, cutting, checking
  skill_grade          text,                               -- A / B / C
  phone                text,
  gender               text,
  doj                  date,
  exit_date            date,
  is_active            boolean not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint employees_type_chk check (emp_type in ('staff','supervisor','operator','helper','contract'))
);
create index if not exists employees_line_idx on public.employees (line_id) where is_active;

-- Confidential (PDF: employee record confidentiality)
create table if not exists public.employee_pay (
  employee_id     uuid primary key references public.employees(id) on delete cascade,
  wage_type       text not null default 'monthly',   -- monthly / daily / piece
  monthly_salary  numeric(12,2) not null default 0,
  daily_wage      numeric(10,2) not null default 0,
  piece_rate      numeric(10,4) not null default 0,  -- ₹ per standard minute earned (piece-rate)
  pf_applicable   boolean not null default true,
  esi_applicable  boolean not null default true,
  pt_amount       numeric(8,2) not null default 0,   -- professional tax per month (state-wise)
  bank_name       text,
  bank_account    text,
  ifsc            text,
  pan             text,
  aadhaar_last4   text,
  uan             text,
  esic_no         text,
  address         text,
  updated_at      timestamptz not null default now(),
  constraint employee_pay_type_chk check (wage_type in ('monthly','daily','piece'))
);

create or replace function public.employees_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.emp_code is null or trim(new.emp_code) = '' then
    new.emp_code := 'EMP-' || lpad(nextval('public.emp_code_seq')::text, 4, '0');
  end if;
  return new;
end $$;
create sequence if not exists public.emp_code_seq;
drop trigger if exists employees_before_insert on public.employees;
create trigger employees_before_insert before insert on public.employees for each row execute function public.employees_before_insert();

-- Line / operation allocation (PDF: operator/supervisor allocation to production line)
create table if not exists public.line_allocations (
  id            uuid primary key default gen_random_uuid(),
  employee_id   uuid not null references public.employees(id) on delete cascade,
  line_id       uuid not null references public.production_lines(id) on delete cascade,
  operation     text,                    -- e.g. Collar attach
  machine_no    text,
  from_date     date not null default current_date,
  to_date       date,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists line_allocations_emp_idx on public.line_allocations (employee_id, from_date desc);

-- Operator-wise output (Module 10 hourly entry se jodna)
alter table public.sewing_hourly add column if not exists employee_id uuid references public.employees(id) on delete set null;
drop index if exists public.sewing_hourly_slot_key;
create unique index if not exists sewing_hourly_slot_key2
  on public.sewing_hourly (entry_date, line_id, shift, hour_slot, order_style_id,
                           coalesce(operation_id, '00000000-0000-0000-0000-000000000000'::uuid),
                           coalesce(employee_id, '00000000-0000-0000-0000-000000000000'::uuid));
alter table public.inspections add column if not exists employee_id uuid references public.employees(id) on delete set null;

-- =====================================================================
-- PART B — ATTENDANCE, LEAVE, OVERTIME
-- =====================================================================
create table if not exists public.attendance (
  employee_id  uuid not null references public.employees(id) on delete cascade,
  att_date     date not null,
  status       text not null,            -- P present / A absent / HD half day / L paid leave / LWP leave without pay / WO weekly off / H holiday
  in_time      time,
  out_time     time,
  ot_hours     numeric(5,2) not null default 0,
  late_min     integer not null default 0,
  remarks      text,
  marked_by    uuid references public.profiles(id) default auth.uid(),
  updated_at   timestamptz not null default now(),
  primary key (employee_id, att_date),
  constraint attendance_status_chk check (status in ('P','A','HD','L','LWP','WO','H')),
  constraint attendance_ot_chk check (ot_hours >= 0 and ot_hours <= 16)
);
create index if not exists attendance_date_idx on public.attendance (att_date);

create table if not exists public.leave_requests (
  id           uuid primary key default gen_random_uuid(),
  employee_id  uuid not null references public.employees(id) on delete cascade,
  leave_type   text not null default 'CL',   -- CL / SL / EL / LWP
  from_date    date not null,
  to_date      date not null,
  days         numeric(5,1) not null,
  reason       text,
  status       text not null default 'pending',
  decided_by   uuid references public.profiles(id),
  decided_at   timestamptz,
  decision_note text,
  created_by   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now(),
  constraint leave_requests_type_chk check (leave_type in ('CL','SL','EL','LWP')),
  constraint leave_requests_status_chk check (status in ('pending','approved','rejected','cancelled')),
  constraint leave_requests_dates_chk check (to_date >= from_date)
);

create or replace function public.attendance_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_m text := to_char(coalesce(new.att_date, old.att_date), 'YYYY-MM');
begin
  if exists (select 1 from public.payroll_runs where month = v_m and status = 'locked') then
    raise exception 'Payroll for % is locked — attendance cannot change', v_m;
  end if;
  if tg_op <> 'DELETE' then
    if new.att_date > current_date then raise exception 'Attendance cannot be marked for a future date'; end if;
    new.updated_at := now();
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- Leave approve / reject → attendance mein L / LWP
create or replace function public.decide_leave(p_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.leave_requests; d date;
begin
  if not public.can_approve('leave') then raise exception 'You are not a leave approver (Admin → Security & approvals)'; end if;
  select * into r from public.leave_requests where id = p_id for update;
  if not found or r.status <> 'pending' then raise exception 'No pending leave'; end if;
  update public.leave_requests set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(trim(p_note),'') where id = p_id;
  if p_approve then
    for d in select g::date from generate_series(r.from_date, least(r.to_date, current_date), interval '1 day') g loop
      if public.is_working_day(d) then
        insert into public.attendance (employee_id, att_date, status, remarks)
        values (r.employee_id, d, case when r.leave_type = 'LWP' then 'LWP' else 'L' end, r.leave_type || ' leave')
        on conflict (employee_id, att_date) do update set status = excluded.status, remarks = excluded.remarks, ot_hours = 0;
      end if;
    end loop;
  end if;
end $$;
revoke all on function public.decide_leave(uuid, boolean, text) from public, anon;
grant execute on function public.decide_leave(uuid, boolean, text) to authenticated;

-- Bulk mark: ek din, kai employees. p: {att_date, rows:[{employee_id, status, in_time, out_time, ot_hours, late_min, remarks}]}
create or replace function public.mark_attendance(p jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare x jsonb; n integer := 0; v_date date := (p->>'att_date')::date;
begin
  if not public.has_any_role(array['super_admin','director','hr_manager','production_manager']) then raise exception 'Only HR / Production can mark attendance'; end if;
  for x in select * from jsonb_array_elements(coalesce(p->'rows','[]'::jsonb)) loop
    if coalesce(x->>'status','') = '' then continue; end if;
    insert into public.attendance (employee_id, att_date, status, in_time, out_time, ot_hours, late_min, remarks)
    values ((x->>'employee_id')::uuid, v_date, x->>'status', nullif(x->>'in_time','')::time, nullif(x->>'out_time','')::time,
            coalesce(nullif(x->>'ot_hours','')::numeric, 0), coalesce(nullif(x->>'late_min','')::int, 0), nullif(trim(x->>'remarks'),''))
    on conflict (employee_id, att_date) do update set status = excluded.status, in_time = excluded.in_time, out_time = excluded.out_time,
      ot_hours = excluded.ot_hours, late_min = excluded.late_min, remarks = excluded.remarks, marked_by = auth.uid();
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.mark_attendance(jsonb) from public, anon;
grant execute on function public.mark_attendance(jsonb) to authenticated;

-- =====================================================================
-- PART C — PAYROLL (inputs + calculation; rules configurable)
-- =====================================================================
insert into public.app_settings (key, value) values
  ('payroll_rules', '{"pf_pct": 12, "pf_wage_cap": 15000, "esi_pct": 0.75, "esi_wage_limit": 21000, "ot_multiplier": 2, "hours_per_day": 8, "month_days": "calendar", "paid_status": ["P","L","WO","H"], "half_status": ["HD"]}'::jsonb)
on conflict (key) do nothing;

create table if not exists public.payroll_runs (
  month       text primary key,                  -- 2026-12
  status      text not null default 'draft',     -- draft / locked
  rules       jsonb,
  computed_at timestamptz,
  locked_by   uuid references public.profiles(id),
  locked_at   timestamptz,
  constraint payroll_runs_status_chk check (status in ('draft','locked'))
);
create table if not exists public.payroll_lines (
  month            text not null references public.payroll_runs(month) on delete cascade,
  employee_id      uuid not null references public.employees(id) on delete cascade,
  wage_type        text not null,
  month_days       integer not null,
  present_days     numeric(5,1) not null default 0,
  paid_days        numeric(5,1) not null default 0,
  absent_days      numeric(5,1) not null default 0,
  ot_hours         numeric(7,2) not null default 0,
  earned_minutes   numeric(12,2) not null default 0,  -- piece-rate: output × SMV
  basic_earning    numeric(12,2) not null default 0,
  ot_amount        numeric(12,2) not null default 0,
  other_earning    numeric(12,2) not null default 0,
  gross            numeric(12,2) not null default 0,
  pf               numeric(10,2) not null default 0,
  esi              numeric(10,2) not null default 0,
  pt               numeric(10,2) not null default 0,
  advance_deduction numeric(10,2) not null default 0,
  other_deduction  numeric(10,2) not null default 0,
  net_pay          numeric(12,2) not null default 0,
  remarks          text,
  primary key (month, employee_id)
);

-- Calculate (re-run safe while draft). Manual adjustments (other earning / advance / other deduction) preserved.
create or replace function public.compute_payroll(p_month text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  r        jsonb;
  v_from   date := (p_month || '-01')::date;
  v_to     date := ((p_month || '-01')::date + interval '1 month' - interval '1 day')::date;
  v_days   integer;
  e        record;
  a        record;
  v_basic  numeric; v_ot numeric; v_gross numeric; v_pf numeric; v_esi numeric; v_rate_hr numeric;
  v_min    numeric;
  v_paid   numeric;
  old      public.payroll_lines;
  n        integer := 0;
begin
  if not public.has_any_role(array['super_admin','director','hr_manager']) then raise exception 'Only HR can run payroll'; end if;
  if exists (select 1 from public.payroll_runs where month = p_month and status = 'locked') then raise exception 'Payroll % is locked', p_month; end if;
  select value into r from public.app_settings where key = 'payroll_rules';
  v_days := (v_to - v_from) + 1;
  insert into public.payroll_runs (month, rules, computed_at) values (p_month, r, now())
  on conflict (month) do update set rules = excluded.rules, computed_at = now();

  for e in select emp.id, emp.doj, emp.exit_date, coalesce(p.wage_type, 'monthly') as wage_type, coalesce(p.monthly_salary, 0) as monthly_salary,
                  coalesce(p.daily_wage, 0) as daily_wage, coalesce(p.piece_rate, 0) as piece_rate, coalesce(p.pf_applicable, false) as pf_ok,
                  coalesce(p.esi_applicable, false) as esi_ok, coalesce(p.pt_amount, 0) as pt
             from public.employees emp left join public.employee_pay p on p.employee_id = emp.id
            where (emp.is_active or emp.exit_date >= v_from) and (emp.doj is null or emp.doj <= v_to) loop
    select coalesce(sum(case when status = 'P' then 1 when status = 'HD' then 0.5 else 0 end), 0) as present,
           coalesce(sum(case when status in ('P','L','H') then 1 when status = 'HD' then 0.5 else 0 end), 0) as paid,
           coalesce(sum(case when status in ('A','LWP') then 1 when status = 'HD' then 0.5 else 0 end), 0) as absent,
           coalesce(sum(ot_hours), 0) as ot
      into a from public.attendance where employee_id = e.id and att_date between v_from and v_to;
    select coalesce(sum(h.output * coalesce(so.smv, 0)), 0) into v_min
      from public.sewing_hourly h left join public.style_operations so on so.id = h.operation_id
     where h.employee_id = e.id and h.entry_date between v_from and v_to;

    -- Monthly: poora mahina minus absent / LWP (aur joining se pehle / exit ke baad ke din). Daily: present + paid leave + holiday.
    if e.wage_type = 'monthly' then
      v_paid := greatest(v_days - a.absent - greatest(coalesce(e.doj, v_from) - v_from, 0) - greatest(v_to - coalesce(e.exit_date, v_to), 0), 0);
    else
      v_paid := a.paid;
    end if;
    v_basic := case e.wage_type
                 when 'monthly' then round(e.monthly_salary * v_paid / v_days, 2)
                 when 'daily'   then round(e.daily_wage * v_paid, 2)
                 else round(v_min * e.piece_rate, 2) end;
    v_rate_hr := case e.wage_type when 'monthly' then e.monthly_salary / 26 / coalesce((r->>'hours_per_day')::numeric, 8)
                                  else e.daily_wage / coalesce((r->>'hours_per_day')::numeric, 8) end;
    v_ot := round(a.ot * v_rate_hr * coalesce((r->>'ot_multiplier')::numeric, 2), 2);
    select * into old from public.payroll_lines where month = p_month and employee_id = e.id;
    v_gross := v_basic + v_ot + coalesce(old.other_earning, 0);
    v_pf := case when e.pf_ok then round(least(v_basic, coalesce((r->>'pf_wage_cap')::numeric, 15000)) * coalesce((r->>'pf_pct')::numeric, 12) / 100, 0) else 0 end;
    v_esi := case when e.esi_ok and v_gross <= coalesce((r->>'esi_wage_limit')::numeric, 21000) then ceil(v_gross * coalesce((r->>'esi_pct')::numeric, 0.75) / 100) else 0 end;
    insert into public.payroll_lines (month, employee_id, wage_type, month_days, present_days, paid_days, absent_days, ot_hours, earned_minutes,
                                      basic_earning, ot_amount, other_earning, gross, pf, esi, pt, advance_deduction, other_deduction, net_pay, remarks)
    values (p_month, e.id, e.wage_type, v_days, a.present, v_paid, a.absent, a.ot, v_min, v_basic, v_ot, coalesce(old.other_earning, 0), v_gross,
            v_pf, v_esi, case when v_gross > 0 then e.pt else 0 end, coalesce(old.advance_deduction, 0), coalesce(old.other_deduction, 0),
            v_gross - v_pf - v_esi - (case when v_gross > 0 then e.pt else 0 end) - coalesce(old.advance_deduction, 0) - coalesce(old.other_deduction, 0), old.remarks)
    on conflict (month, employee_id) do update set wage_type = excluded.wage_type, month_days = excluded.month_days, present_days = excluded.present_days,
      paid_days = excluded.paid_days, absent_days = excluded.absent_days, ot_hours = excluded.ot_hours, earned_minutes = excluded.earned_minutes,
      basic_earning = excluded.basic_earning, ot_amount = excluded.ot_amount, gross = excluded.gross, pf = excluded.pf, esi = excluded.esi, pt = excluded.pt,
      net_pay = excluded.net_pay;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.compute_payroll(text) from public, anon;
grant execute on function public.compute_payroll(text) to authenticated;

-- Manual adjustment line (other earning / advance / other deduction) → net recompute
create or replace function public.adjust_payroll_line(p_month text, p_emp uuid, p_other_earning numeric, p_advance numeric, p_other_ded numeric, p_remarks text)
returns void language plpgsql security definer set search_path = '' as $$
declare l public.payroll_lines; v_gross numeric;
begin
  if not public.has_any_role(array['super_admin','director','hr_manager']) then raise exception 'Only HR can adjust payroll'; end if;
  if exists (select 1 from public.payroll_runs where month = p_month and status = 'locked') then raise exception 'Payroll % is locked', p_month; end if;
  select * into l from public.payroll_lines where month = p_month and employee_id = p_emp for update;
  if not found then raise exception 'Run payroll first'; end if;
  v_gross := l.basic_earning + l.ot_amount + coalesce(p_other_earning, 0);
  update public.payroll_lines set other_earning = coalesce(p_other_earning, 0), advance_deduction = coalesce(p_advance, 0), other_deduction = coalesce(p_other_ded, 0),
         gross = v_gross, net_pay = v_gross - pf - esi - pt - coalesce(p_advance, 0) - coalesce(p_other_ded, 0), remarks = nullif(trim(p_remarks),'')
   where month = p_month and employee_id = p_emp;
end $$;
revoke all on function public.adjust_payroll_line(text, uuid, numeric, numeric, numeric, text) from public, anon;
grant execute on function public.adjust_payroll_line(text, uuid, numeric, numeric, numeric, text) to authenticated;

create or replace function public.lock_payroll(p_month text, p_unlock boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_approve('payroll') then raise exception 'You are not a payroll approver (Admin → Security & approvals)'; end if;
  update public.payroll_runs set status = case when p_unlock then 'draft' else 'locked' end,
         locked_by = case when p_unlock then null else auth.uid() end, locked_at = case when p_unlock then null else now() end
   where month = p_month;
  if not found then raise exception 'Run payroll first'; end if;
end $$;
revoke all on function public.lock_payroll(text, boolean) from public, anon;
grant execute on function public.lock_payroll(text, boolean) to authenticated;

drop trigger if exists attendance_guard on public.attendance;
create trigger attendance_guard before insert or update or delete on public.attendance for each row execute function public.attendance_guard();

-- =====================================================================
-- PART D — PRODUCTIVITY (operator-wise output + quality) — definer function (pay data nahi)
-- =====================================================================
create or replace function public.operator_productivity(p_from date, p_to date)
returns table (employee_id uuid, emp_code text, full_name text, department text, line_name text, skill text,
               present_days numeric, ot_hours numeric, output_pcs bigint, earned_minutes numeric, available_minutes numeric, efficiency_pct numeric,
               rework bigint, rejected bigint, qc_defects bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not public.has_any_role(array['super_admin','director','hr_manager','production_manager','ppc_manager','qc_manager']) then
    raise exception 'You do not have permission to do this';
  end if;
  return query
  with att as (select a.employee_id, sum(case when a.status = 'P' then 1 when a.status = 'HD' then 0.5 else 0 end) as pd, sum(a.ot_hours) as ot
                 from public.attendance a where a.att_date between p_from and p_to group by 1),
       outp as (select h.employee_id, sum(h.output)::bigint as pcs, sum(h.output * coalesce(so.smv, 0)) as em, sum(h.rework)::bigint as rw, sum(h.rejected)::bigint as rj
                  from public.sewing_hourly h left join public.style_operations so on so.id = h.operation_id
                 where h.employee_id is not null and h.entry_date between p_from and p_to group by 1),
       qc as (select i.employee_id, sum(d.qty)::bigint as defects from public.inspections i join public.inspection_defects d on d.inspection_id = i.id
               where i.employee_id is not null and i.insp_date between p_from and p_to group by 1)
  select e.id, e.emp_code, e.full_name, e.department, l.name, e.skill,
         coalesce(att.pd, 0), coalesce(att.ot, 0), coalesce(outp.pcs, 0), round(coalesce(outp.em, 0), 1),
         round((coalesce(att.pd, 0) * 8 + coalesce(att.ot, 0)) * 60, 0),
         case when coalesce(att.pd, 0) > 0 and coalesce(outp.em, 0) > 0 then round(outp.em / ((att.pd * 8 + coalesce(att.ot, 0)) * 60) * 100, 1) end,
         coalesce(outp.rw, 0), coalesce(outp.rj, 0), coalesce(qc.defects, 0)
    from public.employees e
    left join public.production_lines l on l.id = e.line_id
    left join att on att.employee_id = e.id
    left join outp on outp.employee_id = e.id
    left join qc on qc.employee_id = e.id
   where e.is_active or att.pd is not null;
end $$;
revoke all on function public.operator_productivity(date, date) from public, anon;
grant execute on function public.operator_productivity(date, date) to authenticated;

-- =====================================================================
-- PART E — MANAGEMENT MIS (operations sections) — ek call, sab numbers
-- =====================================================================
create or replace function public.mis_operations(p_from date, p_to date, p_buyer uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare j jsonb := '{}'::jsonb; v_orders uuid[];
begin
  if not public.has_any_role(array['super_admin','director']) then raise exception 'Management MIS is for Director / Super Admin'; end if;
  select coalesce(array_agg(id), '{}') into v_orders from public.orders where status <> 'draft' and (p_buyer is null or buyer_id = p_buyer);

  -- Purchase
  j := j || jsonb_build_object('purchase', jsonb_build_object(
    'pr_pending', (select count(*) from public.purchase_requisitions where status = 'submitted'),
    'po_pending_approval', (select count(*) from public.purchase_orders where status = 'pending_approval'),
    'po_open', (select count(*) from public.purchase_orders where status in ('approved','sent','partially_received')),
    'po_open_value', (select coalesce(sum(grand_total), 0) from public.purchase_orders where status in ('approved','sent','partially_received')),
    'po_overdue', (select count(*) from public.purchase_orders where status in ('approved','sent','partially_received') and delivery_date < current_date),
    'po_value_period', (select coalesce(sum(grand_total), 0) from public.purchase_orders where status not in ('draft','cancelled') and po_date between p_from and p_to),
    'shortage_orders', (select count(distinct ms.order_id) from public.material_shortages(null) ms where ms.shortage > 0 and ms.order_id = any (v_orders)),
    'shortage_lines', (select count(*) from public.material_shortages(null) ms where ms.shortage > 0 and ms.order_id = any (v_orders)),
    'delayed_vendors', (select coalesce(jsonb_agg(x), '[]') from (select v.name, count(*) as n from public.purchase_orders po join public.vendors v on v.id = po.vendor_id
                          where po.status in ('approved','sent','partially_received') and po.delivery_date < current_date group by 1 order by 2 desc limit 5) x)));
  -- Inventory
  j := j || jsonb_build_object('inventory', jsonb_build_object(
    'value', (select coalesce(sum(value), 0) from public.stock_summary_v),
    'by_category', (select coalesce(jsonb_agg(x), '[]') from (select category, round(sum(value)) as value from public.stock_summary_v group by 1 order by 2 desc) x),
    'below_min', (select count(*) from public.stock_summary_v where is_active and min_stock > 0 and free_qty < min_stock),
    'quarantine_batches', (select count(*) from public.stock_batches where status = 'quarantine'),
    'aged_90', (select coalesce(sum(qty * rate), 0) from public.stock_batches where status = 'available' and received_date < current_date - 90)));
  -- PPC
  j := j || jsonb_build_object('ppc', jsonb_build_object(
    'plans_open', (select count(*) from public.production_plans where status in ('planned','in_progress') and order_id = any (v_orders)),
    'behind', (select count(*) from public.production_plans pl join public.plan_progress_v pg on pg.plan_id = pl.id
                where pl.status in ('planned','in_progress') and pg.planned_to_date > 0 and pg.actual_qty < pg.planned_to_date * 0.9 and pl.order_id = any (v_orders)),
    -- Capacity utilisation = earned minutes (line output × style SMV) ÷ available minutes (operators × shifts × hours × 60 × working days)
    'capacity_utilization', (select round(100.0 *
        (select coalesce(sum(h.output * sm.smv), 0) from public.sewing_hourly h join public.style_smv_v sm on sm.order_style_id = h.order_style_id
          where h.operation_id is null and h.employee_id is null and h.entry_date between p_from and least(p_to, current_date))
        / nullif((select sum(l.operators * l.shifts * l.shift_hours * 60) from public.production_lines l where l.is_active and l.line_type = 'sewing')
                 * public.working_days_between(p_from, least(p_to, current_date)), 0), 1)),
    'late_vs_exfactory', (select count(*) from public.production_plans pl join public.orders o on o.id = pl.order_id
                           where pl.status in ('planned','in_progress') and pl.planned_finish > o.ex_factory_date and o.id = any (v_orders)),
    'planned_to_date', (select coalesce(sum(pg.planned_to_date), 0) from public.production_plans pl join public.plan_progress_v pg on pg.plan_id = pl.id where pl.status in ('planned','in_progress') and pl.process = 'sewing' and pl.order_id = any (v_orders)),
    'actual_to_date', (select coalesce(sum(pg.actual_qty), 0) from public.production_plans pl join public.plan_progress_v pg on pg.plan_id = pl.id where pl.status in ('planned','in_progress') and pl.process = 'sewing' and pl.order_id = any (v_orders))));
  -- Production
  j := j || jsonb_build_object('production', jsonb_build_object(
    'cut', (select coalesce(sum(co.cut_qty - co.rejected_qty), 0) from public.cut_output co join public.cut_orders c on c.id = co.cut_order_id where c.cut_date between p_from and p_to and c.order_id = any (v_orders)),
    'sewn', (select coalesce(sum(h.output), 0) from public.sewing_hourly h join public.order_styles s on s.id = h.order_style_id where h.operation_id is null and h.employee_id is null and h.entry_date between p_from and p_to and s.order_id = any (v_orders)),
    'sew_target', (select coalesce(sum(h.target), 0) from public.sewing_hourly h join public.order_styles s on s.id = h.order_style_id where h.operation_id is null and h.employee_id is null and h.entry_date between p_from and p_to and s.order_id = any (v_orders)),
    'finished', (select coalesce(sum(f.output_qty), 0) from public.finishing_logs f join public.order_styles s on s.id = f.order_style_id where f.stage = 'packing' and f.entry_date between p_from and p_to and s.order_id = any (v_orders)),
    'sewing_wip', (select coalesce(sum(wip_qty), 0) from public.sewing_wip_v where order_id = any (v_orders)),
    'downtime_min', (select coalesce(sum(downtime_min), 0) from public.sewing_hourly where entry_date between p_from and p_to),
    'by_line', (select coalesce(jsonb_agg(x), '[]') from (select l.name, sum(h.target) as target, sum(h.output) as output, sum(h.downtime_min) as downtime
                  from public.sewing_hourly h join public.production_lines l on l.id = h.line_id
                 where h.operation_id is null and h.employee_id is null and h.entry_date between p_from and p_to group by 1 order by 1) x)));
  -- Quality
  j := j || jsonb_build_object('quality', jsonb_build_object(
    'inspections', (select count(*) from public.inspections where status = 'submitted' and insp_date between p_from and p_to),
    'failed', (select count(*) from public.inspections where status = 'submitted' and result = 'fail' and insp_date between p_from and p_to),
    'final_pass_rate', (select round(100.0 * count(*) filter (where result = 'pass') / nullif(count(*), 0), 1) from public.inspections where status = 'submitted' and insp_type = 'final' and insp_date between p_from and p_to),
    'capa_open', (select count(*) from public.capas where status in ('open','in_progress')),
    'capa_overdue', (select count(*) from public.capas where status in ('open','in_progress') and due_date < current_date),
    'top_defects', (select coalesce(jsonb_agg(x), '[]') from (select d.defect_name as name, sum(d.qty) as qty from public.inspection_defects d join public.inspections i on i.id = d.inspection_id
                      where i.insp_date between p_from and p_to group by 1 order by 2 desc limit 6) x),
    'by_supplier', (select coalesce(jsonb_agg(x), '[]') from (select v.name, count(*) filter (where i.result = 'fail') as failed, count(*) as inspected from public.inspections i join public.vendors v on v.id = i.vendor_id
                      where i.status = 'submitted' and i.insp_date between p_from and p_to group by 1 order by 2 desc limit 5) x),
    'sewing_rejected', (select coalesce(sum(rejected), 0) from public.sewing_hourly where entry_date between p_from and p_to),
    'sewing_rework', (select coalesce(sum(rework), 0) from public.sewing_hourly where entry_date between p_from and p_to)));
  -- Packing
  j := j || jsonb_build_object('packing', jsonb_build_object(
    'order_qty', (select coalesce(sum(total_qty), 0) from public.orders where id = any (v_orders) and status not in ('shipped','closed')),
    'packed', (select coalesce(sum(qty), 0) from public.cartons where order_id = any (v_orders) and status <> 'shipped'),
    'cartons_ready', (select count(*) from public.cartons where order_id = any (v_orders) and status = 'packed'),
    'cartons_allocated', (select count(*) from public.cartons where order_id = any (v_orders) and status = 'allocated'),
    'fg_loose', (select coalesce(sum(loose_qty), 0) from public.fg_stock_v where order_id = any (v_orders))));
  -- Export
  j := j || jsonb_build_object('export', jsonb_build_object(
    'upcoming', (select coalesce(jsonb_agg(x order by x.etd), '[]') from (select s.shipment_no, b.legal_name as buyer, s.etd, s.eta, s.status, s.mode,
                   (select count(*) from public.shipment_documents d where d.shipment_id = s.id and ((d.required and d.status = 'pending') or d.status = 'discrepancy')) as docs_pending
                   from public.shipments s join public.buyers b on b.id = s.buyer_id
                  where s.status not in ('delivered','cancelled','arrived') and (p_buyer is null or s.buyer_id = p_buyer) and coalesce(s.etd, current_date) <= current_date + 30 limit 12) x),
    'shipped_pcs', (select coalesce(sum(c.qty), 0) from public.cartons c join public.shipments s on s.id = c.shipment_id where s.dispatch_date between p_from and p_to and c.order_id = any (v_orders)),
    'late', (select count(*) from public.shipments where etd < current_date and status in ('planning','booked','ready','released')),
    'release_pending', (select count(*) from public.shipments where release_status = 'pending')));
  -- Finance
  j := j || jsonb_build_object('finance', jsonb_build_object(
    'receivable_inr', (select coalesce(sum(round((i.total - coalesce((select sum(amount) from public.receipt_allocations where invoice_id = i.id), 0)) * i.exchange_rate, 2)), 0)
                         from public.invoices i where i.status = 'issued' and i.inv_type = 'commercial' and (p_buyer is null or i.buyer_id = p_buyer)),
    'overdue_inr', (select coalesce(sum(round((i.total - coalesce((select sum(amount) from public.receipt_allocations where invoice_id = i.id), 0)) * i.exchange_rate, 2)), 0)
                      from public.invoices i where i.status = 'issued' and i.inv_type = 'commercial' and i.due_date < current_date and (p_buyer is null or i.buyer_id = p_buyer)),
    'invoiced_inr', (select coalesce(sum(round(total * exchange_rate, 2)), 0) from public.invoices where status = 'issued' and inv_type = 'commercial' and invoice_date between p_from and p_to and (p_buyer is null or buyer_id = p_buyer)),
    'received_inr', (select coalesce(sum(amount_inr), 0) from public.receipts where receipt_date between p_from and p_to and (p_buyer is null or buyer_id = p_buyer)),
    'payable_inr', (select coalesce(sum(b.total - coalesce((select sum(amount) from public.vendor_payments where bill_id = b.id), 0)), 0) from public.vendor_bills b),
    'payable_overdue_inr', (select coalesce(sum(b.total - coalesce((select sum(amount) from public.vendor_payments where bill_id = b.id), 0)), 0) from public.vendor_bills b where b.due_date < current_date),
    'unrealized_export_inr', (select coalesce(sum(r.amount_inr), 0) from public.receipts r where r.currency <> 'INR' and r.realization_ref is null)));
  -- HR
  j := j || jsonb_build_object('hr', jsonb_build_object(
    'employees', (select count(*) from public.employees where is_active),
    'by_department', (select coalesce(jsonb_agg(x), '[]') from (select department, count(*) as n from public.employees where is_active group by 1 order by 2 desc) x),
    'attendance_pct', (select round(100.0 * sum(case when status = 'P' then 1 when status = 'HD' then 0.5 else 0 end) / nullif(count(*) filter (where status not in ('WO','H')), 0), 1)
                         from public.attendance where att_date between p_from and p_to),
    'ot_hours', (select coalesce(sum(ot_hours), 0) from public.attendance where att_date between p_from and p_to),
    'absent_today', (select count(*) from public.attendance where att_date = current_date and status in ('A','LWP')),
    'leave_pending', (select count(*) from public.leave_requests where status = 'pending')));
  return j;
end $$;
revoke all on function public.mis_operations(date, date, uuid) from public, anon;
grant execute on function public.mis_operations(date, date, uuid) to authenticated;

-- =====================================================================
-- PART F — RLS (confidentiality) + AUDIT + APPROVALS
-- =====================================================================
insert into public.approval_matrix (doc_type, label, approver_roles, is_live, sort_order) values
  ('leave', 'Leave approval', array['hr_manager','director'], true, 40),
  ('payroll', 'Payroll lock (monthly)', array['director'], true, 41)
on conflict (doc_type) do nothing;

do $$
declare t text;
begin
  foreach t in array array['shifts','employees','line_allocations','attendance','leave_requests','employee_pay','payroll_runs','payroll_lines'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
  end loop;
end $$;
-- Basic employee info + attendance: HR, Director, Production, PPC, QC (line allocation / productivity)
create policy shifts_select on public.shifts for select to authenticated using (true);
create policy shifts_write on public.shifts for all to authenticated using (public.has_any_role(array['super_admin','director','hr_manager'])) with check (public.has_any_role(array['super_admin','director','hr_manager']));
create policy employees_select on public.employees for select to authenticated
  using (public.has_any_role(array['super_admin','director','hr_manager','production_manager','ppc_manager','qc_manager','cutting_supervisor','packing_team']));
create policy employees_write on public.employees for all to authenticated
  using (public.has_any_role(array['super_admin','director','hr_manager'])) with check (public.has_any_role(array['super_admin','director','hr_manager']));
create policy line_allocations_select on public.line_allocations for select to authenticated
  using (public.has_any_role(array['super_admin','director','hr_manager','production_manager','ppc_manager','qc_manager']));
create policy line_allocations_write on public.line_allocations for all to authenticated
  using (public.has_any_role(array['super_admin','director','hr_manager','production_manager'])) with check (public.has_any_role(array['super_admin','director','hr_manager','production_manager']));
create policy attendance_select on public.attendance for select to authenticated
  using (public.has_any_role(array['super_admin','director','hr_manager','production_manager']));
create policy attendance_write on public.attendance for all to authenticated
  using (public.has_any_role(array['super_admin','director','hr_manager','production_manager'])) with check (public.has_any_role(array['super_admin','director','hr_manager','production_manager']));
create policy leave_requests_select on public.leave_requests for select to authenticated
  using (public.has_any_role(array['super_admin','director','hr_manager','production_manager']));
create policy leave_requests_write on public.leave_requests for insert to authenticated
  with check (public.has_any_role(array['super_admin','director','hr_manager','production_manager']));
-- Pay + payroll: sirf HR / Director / Super Admin (Accounts ko net pay register chahiye ho to Director role)
create policy employee_pay_select on public.employee_pay for select to authenticated using (public.has_any_role(array['super_admin','director','hr_manager']));
create policy employee_pay_write on public.employee_pay for all to authenticated using (public.has_any_role(array['super_admin','director','hr_manager'])) with check (public.has_any_role(array['super_admin','director','hr_manager']));
create policy payroll_runs_select on public.payroll_runs for select to authenticated using (public.has_any_role(array['super_admin','director','hr_manager']));
create policy payroll_lines_select on public.payroll_lines for select to authenticated using (public.has_any_role(array['super_admin','director','hr_manager']));

do $$
declare t text;
begin
  foreach t in array array['employees','employee_pay','line_allocations','attendance','leave_requests','payroll_runs','payroll_lines'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row()', t || '_audit', t);
  end loop;
end $$;

-- Inline QC: operator (employee) link — operator-wise quality trend
create or replace function public.set_inspection_operator(p_id uuid, p_emp uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_any_role(array['super_admin','director','qc_manager','production_manager']) then raise exception 'You do not have permission to do this'; end if;
  update public.inspections set employee_id = p_emp,
         operator_name = coalesce((select full_name || ' (' || emp_code || ')' from public.employees where id = p_emp), operator_name)
   where id = p_id and status = 'draft';
end $$;
revoke all on function public.set_inspection_operator(uuid, uuid) from public, anon;
grant execute on function public.set_inspection_operator(uuid, uuid) to authenticated;

-- Payroll rules (PF / ESI / OT) — HR / Director / Super Admin badal sakte hain (company policy + CA ke hisaab se)
create or replace function public.save_payroll_rules(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_any_role(array['super_admin','director','hr_manager']) then raise exception 'Only HR / Director can change payroll rules'; end if;
  update public.app_settings set value = coalesce(value, '{}'::jsonb) || p where key = 'payroll_rules';
end $$;
revoke all on function public.save_payroll_rules(jsonb) from public, anon;
grant execute on function public.save_payroll_rules(jsonb) to authenticated;

-- =====================================================================
-- PART G — Material shortage: FREE STOCK bhi minus ho (Module 6/7)
--   Pehle: shortage = required − issued − order stock − PO − PR (free stock sirf dikhta tha)
--   Ab:    free stock (kisi order ke naam nahi) bhi ghatta hai — jis order ki "required by" date pehle,
--          use pehle milta hai, taaki ek hi stock do orders mein na gine.
-- =====================================================================
drop function if exists public.material_shortages(uuid);
create function public.material_shortages(p_order uuid default null)
returns table (order_id uuid, order_no text, order_style_id uuid, style_no text, bom_id uuid, bom_no text, bom_line_id uuid,
               item_id uuid, item_name text, uom text, required numeric, issued numeric, reserved_stock numeric,
               on_order numeric, in_pr numeric, free_stock numeric, free_used numeric, shortage numeric, required_by date)
language sql stable security definer set search_path = '' as $$
  with r as (
    select m.*, greatest(round(m.required - m.issued - m.reserved_stock - m.on_order - m.in_pr, 3), 0) as net
      from public.material_requirements(null) m
  ), a as (
    select r.*, sum(r.net) over (partition by r.item_id order by r.required_by nulls last, r.order_no, r.bom_line_id
                                 rows between unbounded preceding and current row) as cum
      from r
  ), b as (
    select a.*, case when a.item_id is null then 0
                     else least(greatest(a.free_stock - (a.cum - a.net), 0), a.net) end as used
      from a
  )
  select b.order_id, b.order_no, b.order_style_id, b.style_no, b.bom_id, b.bom_no, b.bom_line_id, b.item_id, b.item_name, b.uom,
         b.required, b.issued, b.reserved_stock, b.on_order, b.in_pr, b.free_stock, round(b.used, 3), round(b.net - b.used, 3), b.required_by
    from b
   where p_order is null or b.order_id = p_order
   order by b.order_no, b.style_no, b.bom_line_id;
$$;
revoke all on function public.material_shortages(uuid) from public, anon;
grant execute on function public.material_shortages(uuid) to authenticated;
