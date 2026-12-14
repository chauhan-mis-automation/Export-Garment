-- =====================================================================
-- Aditya Garment ERP — Migration 007: Quotations & cost sheet
-- PDF:
--   Page 3, Step 02  : Cost sheet, quotation revision and commercial offer
--   Page 4, Module 1 : Quotation creation, revision number, validity, commercial terms and approval
--   Page 6, Module 5 : Cost heads (fabric, trims, cutting, sewing, washing, finishing, packing,
--                      freight, other expenses); currency, exchange rate assumption, overhead,
--                      margin, selling price; cost sheet approval and revision history
--   Page 12          : "Quotation pending -> follow-up reminder to assigned salesperson"
--                      Approval hierarchy for quotations
--   Page 14          : Quotation Register
-- Supabase SQL Editor mein poora paste karke "Run" karo.
-- =====================================================================

-- ---------- 1. QUOTATIONS (har revision ek row) ----------
create table if not exists public.quotations (
  id                 uuid primary key default gen_random_uuid(),
  quotation_no       text not null,                          -- QT-2026-0001 (saari revisions mein same)
  revision_no        integer not null default 1,
  is_latest          boolean not null default true,
  enquiry_id         uuid not null references public.enquiries(id) on delete restrict,
  status             text not null default 'draft',
  quote_date         date not null default current_date,
  valid_until        date,
  description        text,                                   -- style / product description
  quantity           integer,

  -- cost sheet (per piece, cost currency mein)
  cost_currency      text not null default 'INR',
  fabric_cost        numeric(12,2) not null default 0,
  trims_cost         numeric(12,2) not null default 0,
  cutting_cost       numeric(12,2) not null default 0,
  sewing_cost        numeric(12,2) not null default 0,
  washing_cost       numeric(12,2) not null default 0,
  finishing_cost     numeric(12,2) not null default 0,
  packing_cost       numeric(12,2) not null default 0,
  freight_cost       numeric(12,2) not null default 0,
  other_cost         numeric(12,2) not null default 0,
  overhead_pct       numeric(6,2)  not null default 0,
  margin_pct         numeric(6,2)  not null default 0,
  exchange_rate      numeric(12,4) not null default 1,       -- 1 quote currency = X cost currency

  -- calculated (trigger bharega)
  total_cost         numeric(12,2),                          -- cost currency, per pc
  overhead_amount    numeric(12,2),
  selling_price_cost numeric(12,2),                          -- cost currency, per pc
  calculated_price   numeric(12,2),                          -- quote currency, per pc

  -- commercial offer
  currency           text not null default 'USD',
  quoted_price       numeric(12,2),                          -- buyer ko diya gaya price / pc
  total_value        numeric(14,2),
  payment_terms      text,
  incoterm           text,
  delivery_date      date,
  commercial_terms   text,                                   -- remarks / other terms

  -- workflow
  prepared_by        uuid references public.profiles(id) default auth.uid(),
  submitted_at       timestamptz,
  approved_by        uuid references public.profiles(id),
  approved_at        timestamptz,
  approval_note      text,
  sent_at            timestamptz,
  buyer_response_at  timestamptz,
  buyer_response_note text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),

  constraint quotations_no_rev_key  unique (quotation_no, revision_no),
  constraint quotations_status_chk  check (status in ('draft','pending_approval','changes_requested','approved','sent','accepted','rejected')),
  constraint quotations_incoterm_chk check (incoterm is null or incoterm in ('EXW','FCA','FOB','CFR','CIF','CPT','CIP','DAP','DDP')),
  constraint quotations_qty_chk     check (quantity is null or quantity > 0),
  constraint quotations_rate_chk    check (exchange_rate > 0),
  constraint quotations_costs_chk   check (least(fabric_cost, trims_cost, cutting_cost, sewing_cost, washing_cost,
                                                 finishing_cost, packing_cost, freight_cost, other_cost) >= 0),
  constraint quotations_pct_chk     check (overhead_pct >= 0 and margin_pct >= -100)
);
create index if not exists quotations_enquiry_idx on public.quotations (enquiry_id);
create index if not exists quotations_status_idx  on public.quotations (status) where is_latest;
create unique index if not exists quotations_one_latest on public.quotations (quotation_no) where is_latest;

-- ---------- 2. AUTO NUMBER: QT-<saal>-0001 ----------
create table if not exists public.quotation_counters (
  year     integer primary key,
  last_no  integer not null default 0
);
alter table public.quotation_counters enable row level security;

create or replace function public.next_quotation_no(p_date date)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_year integer := extract(year from coalesce(p_date, current_date))::int;
  v_no   integer;
begin
  insert into public.quotation_counters as c (year, last_no) values (v_year, 1)
  on conflict (year) do update set last_no = c.last_no + 1
  returning last_no into v_no;
  return 'QT-' || v_year || '-' || lpad(v_no::text, 4, '0');
end $$;
revoke all on function public.next_quotation_no(date) from public, anon, authenticated;

-- ---------- 3. CALCULATION + EDIT LOCK (before insert/update) ----------
create or replace function public.quotation_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_status_change boolean := coalesce(current_setting('app.quotation_workflow', true), '') = 'on';
begin
  if tg_op = 'INSERT' then
    if new.quotation_no is null or new.quotation_no = '' then
      new.quotation_no := public.next_quotation_no(new.quote_date);
    end if;
    if not v_status_change then
      new.status := 'draft';
      new.revision_no := 1;
      new.is_latest := true;
    end if;
  else
    -- Number / revision kabhi nahi badlega
    new.quotation_no := old.quotation_no;
    new.revision_no  := old.revision_no;
    new.enquiry_id   := old.enquiry_id;
    -- Sirf Draft / Changes requested wali latest revision edit ho sakti hai.
    -- Status, approval wagairah sirf workflow function se badlenge.
    if not v_status_change then
      if not old.is_latest or old.status not in ('draft','changes_requested') then
        raise exception 'Only the latest Draft or Changes-requested revision can be edited. Create a new revision instead.';
      end if;
      new.status := old.status;
      new.is_latest := old.is_latest;
      new.approved_by := old.approved_by;  new.approved_at := old.approved_at;
      new.submitted_at := old.submitted_at; new.sent_at := old.sent_at;
    end if;
  end if;

  new.total_cost := coalesce(new.fabric_cost,0) + coalesce(new.trims_cost,0) + coalesce(new.cutting_cost,0)
                  + coalesce(new.sewing_cost,0) + coalesce(new.washing_cost,0) + coalesce(new.finishing_cost,0)
                  + coalesce(new.packing_cost,0) + coalesce(new.freight_cost,0) + coalesce(new.other_cost,0);
  new.overhead_amount    := round(new.total_cost * coalesce(new.overhead_pct,0) / 100, 2);
  new.selling_price_cost := round((new.total_cost + new.overhead_amount) * (1 + coalesce(new.margin_pct,0) / 100), 2);
  new.calculated_price   := round(new.selling_price_cost / new.exchange_rate, 2);
  if new.quoted_price is null then new.quoted_price := new.calculated_price; end if;
  new.total_value := case when new.quantity is null then null else round(new.quoted_price * new.quantity, 2) end;
  return new;
end $$;

drop trigger if exists quotations_before_write on public.quotations;
create trigger quotations_before_write
  before insert or update on public.quotations
  for each row execute function public.quotation_before_write();

drop trigger if exists quotations_set_updated_at on public.quotations;
create trigger quotations_set_updated_at
  before update on public.quotations
  for each row execute function public.set_updated_at();

-- ---------- 4. HISTORY (kisne kab kya kiya) ----------
create table if not exists public.quotation_events (
  id            bigint generated always as identity primary key,
  quotation_id  uuid not null references public.quotations(id) on delete cascade,
  event         text not null,      -- created / submitted / approved / changes_requested / sent / accepted / rejected / revised
  note          text,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists quotation_events_q_idx on public.quotation_events (quotation_id, created_at);

create or replace function public.quotation_log_created()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.revision_no = 1 then
    insert into public.quotation_events (quotation_id, event) values (new.id, 'created');
  end if;
  return new;
end $$;
drop trigger if exists quotations_log_created on public.quotations;
create trigger quotations_log_created after insert on public.quotations
  for each row execute function public.quotation_log_created();

-- ---------- 5. WORKFLOW: status change (approval rules yahan) ----------
-- Draft / Changes requested --submit--> Pending approval
-- Pending approval --approve / request changes--> Approved / Changes requested   (sirf Director, Super Admin)
-- Approved --send--> Sent   (enquiry -> Quotation Sent, follow-up reminder ban jaata hai)
-- Sent --buyer response--> Accepted / Rejected
create or replace function public.set_quotation_status(p_id uuid, p_action text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  q       public.quotations;
  v_role  text := public.current_role_code();
  v_new   text;
  v_enq   public.enquiries;
begin
  select * into q from public.quotations where id = p_id for update;
  if not found then raise exception 'Quotation not found'; end if;
  if not q.is_latest then raise exception 'Only the latest revision can be changed'; end if;

  if p_action = 'submit' then
    if v_role not in ('super_admin','director','sales_manager') then raise exception 'You do not have permission to do this'; end if;
    if q.status not in ('draft','changes_requested') then raise exception 'Only Draft quotations can be submitted'; end if;
    if q.quoted_price is null or q.quoted_price <= 0 then raise exception 'Quoted price is required before submitting'; end if;
    v_new := 'pending_approval';
  elsif p_action in ('approve','request_changes') then
    if v_role not in ('super_admin','director') then raise exception 'Only a Director or Super Admin can approve quotations'; end if;
    if q.status <> 'pending_approval' then raise exception 'This quotation is not waiting for approval'; end if;
    if p_action = 'request_changes' and coalesce(trim(p_note),'') = '' then raise exception 'Please write what needs to change'; end if;
    v_new := case p_action when 'approve' then 'approved' else 'changes_requested' end;
  elsif p_action = 'send' then
    if v_role not in ('super_admin','director','sales_manager') then raise exception 'You do not have permission to do this'; end if;
    if q.status <> 'approved' then raise exception 'Only approved quotations can be sent'; end if;
    v_new := 'sent';
  elsif p_action in ('accept','reject') then
    if v_role not in ('super_admin','director','sales_manager') then raise exception 'You do not have permission to do this'; end if;
    if q.status <> 'sent' then raise exception 'Buyer response can be recorded only after the quotation is sent'; end if;
    v_new := case p_action when 'accept' then 'accepted' else 'rejected' end;
  else
    raise exception 'Unknown action';
  end if;

  perform set_config('app.quotation_workflow', 'on', true);
  update public.quotations set
    status = v_new,
    submitted_at = case when v_new = 'pending_approval' then now() else submitted_at end,
    approved_by  = case when p_action in ('approve','request_changes') then auth.uid() else approved_by end,
    approved_at  = case when p_action = 'approve' then now() else approved_at end,
    approval_note = case when p_action in ('approve','request_changes') then nullif(trim(p_note),'') else approval_note end,
    sent_at      = case when v_new = 'sent' then now() else sent_at end,
    buyer_response_at   = case when v_new in ('accepted','rejected') then now() else buyer_response_at end,
    buyer_response_note = case when v_new in ('accepted','rejected') then nullif(trim(p_note),'') else buyer_response_note end
  where id = p_id;
  perform set_config('app.quotation_workflow', 'off', true);

  insert into public.quotation_events (quotation_id, event, note)
  values (p_id, case p_action when 'submit' then 'submitted' when 'approve' then 'approved'
                              when 'request_changes' then 'changes_requested' when 'send' then 'sent'
                              when 'accept' then 'accepted' else 'rejected' end,
          nullif(trim(p_note),''));

  -- Quotation bheji: enquiry ko "Quotation Sent" par le jao + follow-up reminder (PDF p.12)
  if v_new = 'sent' then
    select * into v_enq from public.enquiries where id = q.enquiry_id;
    if v_enq.status in ('new','contacted','requirement_received','costing') then
      update public.enquiries set status = 'quotation_sent' where id = q.enquiry_id;
    end if;
    insert into public.enquiry_followups (enquiry_id, title, due_date, assigned_to)
    values (q.enquiry_id,
            'Follow up on quotation ' || q.quotation_no || ' Rev ' || q.revision_no,
            current_date + 3, v_enq.owner_id);
  end if;
end $$;
revoke all on function public.set_quotation_status(uuid, text, text) from public, anon;
grant execute on function public.set_quotation_status(uuid, text, text) to authenticated;

-- ---------- 6. NEW REVISION (purani safe rahegi) ----------
create or replace function public.create_quotation_revision(p_id uuid, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  q      public.quotations;
  v_new  uuid;
begin
  if public.current_role_code() not in ('super_admin','director','sales_manager') then
    raise exception 'You do not have permission to do this';
  end if;
  select * into q from public.quotations where id = p_id for update;
  if not found then raise exception 'Quotation not found'; end if;
  if not q.is_latest then raise exception 'A newer revision already exists'; end if;
  if q.status in ('draft','pending_approval','changes_requested') then
    raise exception 'Finish or edit the current revision instead of creating a new one';
  end if;

  perform set_config('app.quotation_workflow', 'on', true);
  update public.quotations set is_latest = false where id = p_id;

  insert into public.quotations (
    quotation_no, revision_no, is_latest, enquiry_id, status, quote_date, valid_until, description, quantity,
    cost_currency, fabric_cost, trims_cost, cutting_cost, sewing_cost, washing_cost, finishing_cost,
    packing_cost, freight_cost, other_cost, overhead_pct, margin_pct, exchange_rate,
    currency, quoted_price, payment_terms, incoterm, delivery_date, commercial_terms, prepared_by)
  values (
    q.quotation_no, q.revision_no + 1, true, q.enquiry_id, 'draft', current_date, q.valid_until, q.description, q.quantity,
    q.cost_currency, q.fabric_cost, q.trims_cost, q.cutting_cost, q.sewing_cost, q.washing_cost, q.finishing_cost,
    q.packing_cost, q.freight_cost, q.other_cost, q.overhead_pct, q.margin_pct, q.exchange_rate,
    q.currency, q.quoted_price, q.payment_terms, q.incoterm, q.delivery_date, q.commercial_terms, auth.uid())
  returning id into v_new;
  perform set_config('app.quotation_workflow', 'off', true);

  insert into public.quotation_events (quotation_id, event, note)
  values (v_new, 'revised', coalesce(nullif(trim(p_note),''), 'Created from Rev ' || q.revision_no));

  -- Buyer se mol-bhaav chal raha hai: enquiry -> Negotiation
  update public.enquiries set status = 'negotiation'
   where id = q.enquiry_id and status = 'quotation_sent';

  return v_new;
end $$;
revoke all on function public.create_quotation_revision(uuid, text) from public, anon;
grant execute on function public.create_quotation_revision(uuid, text) to authenticated;

-- ---------- 7. RLS ----------
-- Dekh sakte hain: Super Admin, Director, Sales Manager, Merchandiser
-- Banana / edit (sirf Draft): Super Admin, Director, Sales Manager
-- Delete: sirf Draft Rev 1 (galti se bani ho to)
alter table public.quotations       enable row level security;
alter table public.quotation_events enable row level security;

drop policy if exists quotations_select on public.quotations;
create policy quotations_select on public.quotations for select to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager','merchandiser']));

drop policy if exists quotations_insert on public.quotations;
create policy quotations_insert on public.quotations for insert to authenticated
  with check (public.has_any_role(array['super_admin','director','sales_manager']));

drop policy if exists quotations_update on public.quotations;
create policy quotations_update on public.quotations for update to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager']))
  with check (public.has_any_role(array['super_admin','director','sales_manager']));

drop policy if exists quotations_delete on public.quotations;
create policy quotations_delete on public.quotations for delete to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager']) and status = 'draft' and revision_no = 1);

drop policy if exists quotation_events_select on public.quotation_events;
create policy quotation_events_select on public.quotation_events for select to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager','merchandiser']));
