-- =====================================================================
-- Export Garment ERP — Migration 010: Merchandising & T&A Management (Module 4)
-- PDF Page 5, Module 4:
--   • Merchandiser allocation and backup owner
--   • Buyer communication log: email, meeting notes, comments and decisions
--   • Approval tracking: tech pack, fabric, lab dip, trims, print, embroidery, sample and PP sample
--   • Order-wise T&A calendar with planned date, revised date, actual completion date and owner
--   • Critical path and dependencies between approvals, material readiness and production
--   • Pending approval ageing, overdue milestones and escalation reminders
--   • PP meeting checklist and meeting minutes
--   • Buyer-specific milestones and configurable calendar templates
--   • Order risk status: On Track, At Risk, Delayed and Escalated
--   Workflow: Order confirmation → fabric booking → fabric in-house → trims in-house → PP approval
--             → cutting → sewing → finishing → final inspection → shipment
-- PDF Page 12: "Order confirmed → T&A calendar and style development checklist initiate"
--              "Buyer approval overdue → Merchandiser and manager alert"
--              "Critical order delay → Management dashboard flag and escalation"
-- PDF Page 14: Merchandising reports — Approval Status, T&A Calendar, Overdue Milestone Report
-- Pehle 009_sampling.sql chal chuka hona chahiye. Supabase SQL Editor mein poora paste karke "Run" karo.
-- =====================================================================

-- ---------- 1. T&A TEMPLATES (configurable, buyer-specific) ----------
create table if not exists public.tna_templates (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  buyer_id    uuid references public.buyers(id) on delete cascade,   -- null = sab buyers ke liye
  is_default  boolean not null default false,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index if not exists tna_templates_one_default on public.tna_templates (is_default) where is_default;

create table if not exists public.tna_template_items (
  id               uuid primary key default gen_random_uuid(),
  template_id      uuid not null references public.tna_templates(id) on delete cascade,
  sort_order       integer not null,
  code             text,                       -- automation ke liye (pp_approval, cutting …)
  name             text not null,
  category         text not null default 'production',
  anchor           text not null default 'ex_factory',   -- confirmation / ex_factory
  offset_days      integer not null default 0,           -- anchor se kitne din (+ / −)
  depends_on_sort  integer,                              -- kis milestone ke baad
  is_critical      boolean not null default false,
  owner_role       text,                                 -- default owner (role)
  constraint tna_items_anchor_chk check (anchor in ('confirmation','ex_factory')),
  constraint tna_items_cat_chk check (category in ('order','approval','material','production','quality','shipment','other')),
  constraint tna_items_sort_key unique (template_id, sort_order)
);

-- Default template: PDF ka example workflow + approvals
do $$
declare v_t uuid;
begin
  if not exists (select 1 from public.tna_templates where is_default) then
    insert into public.tna_templates (name, is_default) values ('Standard export order', true) returning id into v_t;
    insert into public.tna_template_items (template_id, sort_order, code, name, category, anchor, offset_days, depends_on_sort, is_critical, owner_role) values
      (v_t,  1, 'order_confirmation', 'Order confirmation',          'order',      'confirmation',   0, null, true,  'merchandiser'),
      (v_t,  2, 'tech_pack_approval', 'Tech pack approval',          'approval',   'confirmation',   5,    1, false, 'merchandiser'),
      (v_t,  3, 'fabric_booking',     'Fabric booking',              'material',   'confirmation',   7,    1, true,  'purchase_manager'),
      (v_t,  4, 'lab_dip_approval',   'Lab dip approval',            'approval',   'confirmation',  10,    1, false, 'merchandiser'),
      (v_t,  5, 'trims_approval',     'Trims approval',              'approval',   'confirmation',  12,    1, false, 'merchandiser'),
      (v_t,  6, 'print_approval',     'Print / embroidery approval', 'approval',   'confirmation',  15,    1, false, 'merchandiser'),
      (v_t,  7, 'fabric_inhouse',     'Fabric in-house',             'material',   'ex_factory',   -40,    3, true,  'store_manager'),
      (v_t,  8, 'trims_inhouse',      'Trims in-house',              'material',   'ex_factory',   -38,    5, true,  'store_manager'),
      (v_t,  9, 'pp_approval',        'PP sample approval',          'approval',   'ex_factory',   -35,    7, true,  'merchandiser'),
      (v_t, 10, 'pp_meeting',         'PP meeting',                  'production', 'ex_factory',   -33,    9, false, 'merchandiser'),
      (v_t, 11, 'cutting',            'Cutting start',               'production', 'ex_factory',   -30,   10, true,  'cutting_supervisor'),
      (v_t, 12, 'sewing',             'Sewing complete',             'production', 'ex_factory',   -12,   11, true,  'production_manager'),
      (v_t, 13, 'finishing',          'Finishing & packing',         'production', 'ex_factory',    -6,   12, false, 'packing_team'),
      (v_t, 14, 'final_inspection',   'Final inspection',            'quality',    'ex_factory',    -3,   13, true,  'qc_manager'),
      (v_t, 15, 'shipment',           'Shipment / ex-factory',       'shipment',   'ex_factory',     0,   14, true,  'export_manager');
  end if;
end $$;

-- ---------- 2. ORDER T&A HEADER (team + risk) ----------
create table if not exists public.order_tna (
  order_id               uuid primary key references public.orders(id) on delete cascade,
  template_id            uuid references public.tna_templates(id) on delete set null,
  backup_merchandiser_id uuid references public.profiles(id),
  risk_status            text not null default 'on_track',
  escalated_at           timestamptz,
  escalated_by           uuid references public.profiles(id),
  escalation_note        text,
  generated_at           timestamptz,
  updated_at             timestamptz not null default now(),
  constraint order_tna_risk_chk check (risk_status in ('on_track','at_risk','delayed','escalated'))
);

-- ---------- 3. MILESTONES (order-wise T&A calendar) ----------
create table if not exists public.order_milestones (
  id                  uuid primary key default gen_random_uuid(),
  order_id            uuid not null references public.orders(id) on delete cascade,
  sort_order          numeric not null default 0,
  code                text,
  name                text not null,
  category            text not null default 'production',
  planned_date        date,
  revised_date        date,
  revised_reason      text,
  actual_date         date,
  owner_id            uuid references public.profiles(id),
  depends_on          uuid references public.order_milestones(id) on delete set null,
  is_critical         boolean not null default false,
  is_na               boolean not null default false,    -- is order par lagu nahi
  remarks             text,
  overdue_alerted_at  timestamptz,
  escalation_alerted_at timestamptz,
  created_at          timestamptz not null default now(),
  constraint order_milestones_cat_chk check (category in ('order','approval','material','production','quality','shipment','other'))
);
create index if not exists order_milestones_order_idx on public.order_milestones (order_id, sort_order);
create index if not exists order_milestones_owner_idx on public.order_milestones (owner_id);

-- ---------- 4. APPROVAL TRACKING ----------
create table if not exists public.order_approvals (
  id              uuid primary key default gen_random_uuid(),
  order_id        uuid not null references public.orders(id) on delete cascade,
  order_style_id  uuid references public.order_styles(id) on delete set null,
  approval_type   text not null,
  item_ref        text,                         -- e.g. "Black — lab dip option B"
  status          text not null default 'pending',
  round_no        integer not null default 1,
  submitted_date  date,
  decision_date   date,
  buyer_comments  text,
  reminded_at     timestamptz,
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint order_approvals_type_chk check (approval_type in ('tech_pack','fabric','lab_dip','trims','print','embroidery','sample','pp_sample','other')),
  constraint order_approvals_status_chk check (status in ('pending','submitted','approved','rejected','resubmit'))
);
create index if not exists order_approvals_order_idx on public.order_approvals (order_id);

-- ---------- 5. BUYER COMMUNICATION LOG ----------
create table if not exists public.order_communications (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders(id) on delete cascade,
  comm_type   text not null default 'email',
  comm_at     timestamptz not null default now(),
  contact     text,
  subject     text,
  notes       text not null,
  decision    text,
  created_by  uuid references public.profiles(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  constraint order_comm_type_chk check (comm_type in ('email','meeting','call','whatsapp','video','comment'))
);
create index if not exists order_comm_order_idx on public.order_communications (order_id, comm_at desc);

-- ---------- 6. PP MEETING (checklist + minutes) ----------
create table if not exists public.pp_meetings (
  id              uuid primary key default gen_random_uuid(),
  order_id        uuid not null references public.orders(id) on delete cascade,
  order_style_id  uuid references public.order_styles(id) on delete set null,
  meeting_date    date not null,
  attendees       text,
  checklist       jsonb not null default '[]'::jsonb,   -- [{item, ok, remark}]
  minutes         text,
  action_points   text,
  status          text not null default 'scheduled',
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint pp_meetings_status_chk check (status in ('scheduled','done'))
);
create index if not exists pp_meetings_order_idx on public.pp_meetings (order_id);

-- ---------- 7. HISTORY ----------
create table if not exists public.tna_events (
  id          bigint generated always as identity primary key,
  order_id    uuid not null references public.orders(id) on delete cascade,
  event       text not null,
  note        text,
  created_by  uuid references public.profiles(id) default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists tna_events_order_idx on public.tna_events (order_id, created_at);

drop trigger if exists order_approvals_updated_at on public.order_approvals;
create trigger order_approvals_updated_at before update on public.order_approvals for each row execute function public.set_updated_at();
drop trigger if exists pp_meetings_updated_at on public.pp_meetings;
create trigger pp_meetings_updated_at before update on public.pp_meetings for each row execute function public.set_updated_at();

-- ---------- 8. HELPERS ----------
create or replace function public.tna_is_merch()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_any_role(array['super_admin','director','merchandiser']);
$$;

-- Risk: Escalated > Delayed (koi milestone due date nikal gaya) > At Risk > On Track
create or replace function public.refresh_order_risk(p_order uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_risk text := 'on_track';
  v_esc  timestamptz;
begin
  select escalated_at into v_esc from public.order_tna where order_id = p_order;
  if v_esc is not null then
    v_risk := 'escalated';
  elsif exists (select 1 from public.order_milestones m
                 where m.order_id = p_order and m.actual_date is null and not m.is_na
                   and coalesce(m.revised_date, m.planned_date) < current_date) then
    v_risk := 'delayed';
  elsif exists (select 1 from public.order_milestones m
                 where m.order_id = p_order and m.actual_date is null and not m.is_na
                   and (   (m.is_critical and coalesce(m.revised_date, m.planned_date) <= current_date + 3)
                        or (m.is_critical and m.revised_date > m.planned_date)
                        or (coalesce(m.revised_date, m.planned_date) <= current_date + 7
                            and exists (select 1 from public.order_milestones d
                                         where d.id = m.depends_on and d.actual_date is null and not d.is_na)))) then
    v_risk := 'at_risk';
  end if;
  update public.order_tna set risk_status = v_risk, updated_at = now() where order_id = p_order and risk_status is distinct from v_risk;
  return v_risk;
end $$;
revoke all on function public.refresh_order_risk(uuid) from public, anon, authenticated;

create or replace function public.order_milestones_after_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.refresh_order_risk(coalesce(new.order_id, old.order_id));
  return null;
end $$;
drop trigger if exists order_milestones_after_change on public.order_milestones;
create trigger order_milestones_after_change after insert or update or delete on public.order_milestones
  for each row execute function public.order_milestones_after_change();

-- Milestone ko done mark karo (automation se) — code ke basis par
create or replace function public.tna_mark_done(p_order uuid, p_code text, p_date date, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.order_milestones set actual_date = coalesce(p_date, current_date),
         remarks = coalesce(remarks, p_note)
   where order_id = p_order and code = p_code and actual_date is null;
  if found then
    insert into public.tna_events (order_id, event, note) values (p_order, 'milestone_auto', p_code || ' · ' || p_note);
  end if;
end $$;
revoke all on function public.tna_mark_done(uuid, text, date, text) from public, anon, authenticated;

-- ---------- 9. GENERATE T&A (template se) ----------
create or replace function public.generate_tna(p_order uuid, p_template uuid default null, p_replace boolean default false)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  o        public.orders;
  v_tpl    uuid := p_template;
  v_conf   date;
  v_exf    date;
  it       record;
  v_id     uuid;
  v_map    jsonb := '{}'::jsonb;
  v_owner  uuid;
  n        integer := 0;
begin
  select * into o from public.orders where id = p_order;
  if not found then raise exception 'Order not found'; end if;
  if o.status = 'draft' then raise exception 'Confirm the order first, then create its T&A'; end if;

  if exists (select 1 from public.order_milestones where order_id = p_order) then
    if not p_replace then raise exception 'This order already has a T&A calendar'; end if;
    if exists (select 1 from public.order_milestones where order_id = p_order and actual_date is not null and coalesce(code,'') <> 'order_confirmation') then
      raise exception 'Some milestones are already completed. Edit the existing T&A instead of replacing it.';
    end if;
    delete from public.order_milestones where order_id = p_order;
  end if;

  if v_tpl is null then
    select id into v_tpl from public.tna_templates where buyer_id = o.buyer_id and is_active order by created_at desc limit 1;
    if v_tpl is null then select id into v_tpl from public.tna_templates where is_default and is_active; end if;
  end if;
  if v_tpl is null then raise exception 'No T&A template found. Create one in Merchandising → Templates.'; end if;

  v_conf := coalesce(o.confirmation_date, current_date);
  v_exf  := coalesce(o.ex_factory_date,
                     (select min(ex_factory_date) from public.order_shipments where order_id = p_order),
                     o.delivery_date - 7);

  for it in select * from public.tna_template_items where template_id = v_tpl order by sort_order loop
    v_owner := null;
    if it.owner_role = 'merchandiser' then
      v_owner := o.merchandiser_id;
    elsif it.owner_role is not null then
      select p.id into v_owner from public.profiles p join public.roles r on r.id = p.role_id
       where p.is_active and r.code = it.owner_role order by p.created_at limit 1;
    end if;
    insert into public.order_milestones (order_id, sort_order, code, name, category, planned_date, owner_id, depends_on, is_critical,
                                         actual_date)
    values (p_order, it.sort_order, it.code, it.name, it.category,
            case when it.anchor = 'confirmation' then v_conf + it.offset_days
                 when v_exf is not null then v_exf + it.offset_days end,
            v_owner,
            case when it.depends_on_sort is not null then (v_map->>it.depends_on_sort::text)::uuid end,
            it.is_critical,
            case when it.code = 'order_confirmation' then v_conf end)
    returning id into v_id;
    v_map := v_map || jsonb_build_object(it.sort_order::text, v_id);
    n := n + 1;
  end loop;

  insert into public.order_tna (order_id, template_id, generated_at) values (p_order, v_tpl, now())
  on conflict (order_id) do update set template_id = excluded.template_id, generated_at = now();
  perform public.refresh_order_risk(p_order);
  insert into public.tna_events (order_id, event, note)
  values (p_order, 'tna_generated', (select name from public.tna_templates where id = v_tpl) || ' · ' || n || ' milestones');
  return n;
end $$;
revoke all on function public.generate_tna(uuid, uuid, boolean) from public, anon, authenticated;

-- Client ke liye (permission check ke saath)
create or replace function public.create_order_tna(p_order uuid, p_template uuid default null, p_replace boolean default false)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if not public.tna_is_merch() then raise exception 'Only a Merchandiser, Director or Super Admin can create the T&A'; end if;
  return public.generate_tna(p_order, p_template, p_replace);
end $$;
revoke all on function public.create_order_tna(uuid, uuid, boolean) from public, anon;
grant execute on function public.create_order_tna(uuid, uuid, boolean) to authenticated;

-- PDF p.12: Order confirmed → T&A calendar + style development checklist (approvals) apne aap
create or replace function public.orders_tna_on_confirm()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  st record;
  t  text;
begin
  if old.status = 'draft' and new.status <> 'draft' then
    insert into public.order_tna (order_id) values (new.id) on conflict (order_id) do nothing;
    if not exists (select 1 from public.order_milestones where order_id = new.id) then
      begin
        perform public.generate_tna(new.id, null, false);
      exception when others then
        insert into public.tna_events (order_id, event, note) values (new.id, 'tna_failed', sqlerrm);
      end;
    end if;
    if not exists (select 1 from public.order_approvals where order_id = new.id) then
      for st in select id from public.order_styles where order_id = new.id order by sort_order loop
        foreach t in array array['tech_pack','fabric','lab_dip','trims','pp_sample'] loop
          insert into public.order_approvals (order_id, order_style_id, approval_type, created_by) values (new.id, st.id, t, auth.uid());
        end loop;
      end loop;
    end if;
  end if;
  return null;
end $$;
drop trigger if exists orders_tna_on_confirm on public.orders;
create trigger orders_tna_on_confirm after update of status on public.orders
  for each row execute function public.orders_tna_on_confirm();

-- ---------- 10. MILESTONE UPDATE ----------
-- Merchandiser / Director / Super Admin: sab kuch. Milestone owner: sirf actual date + remarks.
-- p: {revised_date, revised_reason, shift_dependents, actual_date, owner_id, remarks, is_na, planned_date, name, is_critical}
create or replace function public.update_milestone(p_id uuid, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m        public.order_milestones;
  v_merch  boolean := public.tna_is_merch();
  v_old    date;
  v_new    date;
  v_delta  integer;
begin
  select * into m from public.order_milestones where id = p_id for update;
  if not found then raise exception 'Milestone not found'; end if;
  if not v_merch and m.owner_id is distinct from auth.uid() then raise exception 'You do not have permission to do this'; end if;
  if not v_merch and (p ? 'revised_date' or p ? 'owner_id' or p ? 'is_na' or p ? 'planned_date' or p ? 'name' or p ? 'is_critical') then
    raise exception 'Only the merchandiser can change dates or owners. You can mark it done and add remarks.';
  end if;

  if p ? 'actual_date' then
    if nullif(p->>'actual_date','')::date > current_date then raise exception 'Actual completion date cannot be in the future'; end if;
    update public.order_milestones set actual_date = nullif(p->>'actual_date','')::date where id = p_id;
    insert into public.tna_events (order_id, event, note)
    values (m.order_id, case when nullif(p->>'actual_date','') is null then 'milestone_reopened' else 'milestone_done' end,
            m.name || coalesce(' · ' || to_char(nullif(p->>'actual_date','')::date, 'DD Mon'), ''));
  end if;
  if p ? 'remarks' then update public.order_milestones set remarks = nullif(trim(p->>'remarks'),'') where id = p_id; end if;

  if v_merch then
    if p ? 'name' and coalesce(trim(p->>'name'),'') <> '' then update public.order_milestones set name = trim(p->>'name') where id = p_id; end if;
    if p ? 'planned_date' then update public.order_milestones set planned_date = nullif(p->>'planned_date','')::date where id = p_id; end if;
    if p ? 'owner_id' then update public.order_milestones set owner_id = nullif(p->>'owner_id','')::uuid where id = p_id; end if;
    if p ? 'is_critical' then update public.order_milestones set is_critical = coalesce((p->>'is_critical')::boolean, false) where id = p_id; end if;
    if p ? 'is_na' then update public.order_milestones set is_na = coalesce((p->>'is_na')::boolean, false) where id = p_id; end if;
    if p ? 'revised_date' and nullif(p->>'revised_date','')::date is distinct from m.revised_date then
      v_new := nullif(p->>'revised_date','')::date;
      if v_new is not null and coalesce(trim(p->>'revised_reason'),'') = '' then raise exception 'Write the reason for the revised date'; end if;
      v_old := coalesce(m.revised_date, m.planned_date);
      update public.order_milestones set revised_date = v_new, revised_reason = nullif(trim(p->>'revised_reason'),''),
             overdue_alerted_at = null, escalation_alerted_at = null
       where id = p_id;
      insert into public.tna_events (order_id, event, note)
      values (m.order_id, 'milestone_revised', m.name || ': ' || coalesce(to_char(v_old,'DD Mon'),'—') || ' → '
              || coalesce(to_char(v_new,'DD Mon'),'planned') || coalesce(' · ' || nullif(trim(p->>'revised_reason'),''), ''));
      -- Critical path: aage ke dependent milestones bhi utne din khiskao
      if coalesce((p->>'shift_dependents')::boolean, false) and v_new is not null and v_old is not null and v_new > v_old then
        v_delta := v_new - v_old;
        with recursive down as (
          select id from public.order_milestones where depends_on = p_id
          union
          select c.id from public.order_milestones c join down d on c.depends_on = d.id
        )
        update public.order_milestones x
           set revised_date = coalesce(x.revised_date, x.planned_date) + v_delta,
               revised_reason = 'Shifted: ' || m.name || ' moved ' || v_delta || ' day(s)',
               overdue_alerted_at = null
         where x.id in (select id from down) and x.actual_date is null and not x.is_na
           and coalesce(x.revised_date, x.planned_date) is not null;
        insert into public.tna_events (order_id, event, note)
        values (m.order_id, 'dependents_shifted', 'Milestones after ' || m.name || ' moved ' || v_delta || ' day(s)');
      end if;
    end if;
  end if;
  perform public.refresh_order_risk(m.order_id);
end $$;
revoke all on function public.update_milestone(uuid, jsonb) from public, anon;
grant execute on function public.update_milestone(uuid, jsonb) to authenticated;

-- ---------- 11. TEAM, ESCALATION ----------
create or replace function public.set_order_team(p_order uuid, p_merch uuid, p_backup uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o    public.orders;
  v_prev text := current_setting('app.order_workflow', true);
begin
  if not public.tna_is_merch() then raise exception 'You do not have permission to do this'; end if;
  if p_merch is not null and p_merch = p_backup then raise exception 'Backup owner must be a different person'; end if;
  select * into o from public.orders where id = p_order;
  if not found then raise exception 'Order not found'; end if;
  if o.merchandiser_id is distinct from p_merch then
    perform set_config('app.order_workflow', 'on', true);
    update public.orders set merchandiser_id = p_merch where id = p_order;
    perform set_config('app.order_workflow', coalesce(v_prev, 'off'), true);
    -- merchandiser ke naam wale milestones bhi naye merchandiser ko
    update public.order_milestones set owner_id = p_merch where order_id = p_order and owner_id = o.merchandiser_id and actual_date is null;
  end if;
  insert into public.order_tna (order_id, backup_merchandiser_id) values (p_order, p_backup)
  on conflict (order_id) do update set backup_merchandiser_id = excluded.backup_merchandiser_id, updated_at = now();
  perform public.notify_user(p_backup, 'Backup merchandiser: ' || o.order_no, 'You are the backup owner for this order.', '/merchandising/orders/' || p_order);
  insert into public.tna_events (order_id, event, note)
  values (p_order, 'team_changed', concat_ws(' · ',
    'Merchandiser: ' || coalesce((select full_name from public.profiles where id = p_merch), '—'),
    'Backup: ' || coalesce((select full_name from public.profiles where id = p_backup), '—')));
end $$;
revoke all on function public.set_order_team(uuid, uuid, uuid) from public, anon;
grant execute on function public.set_order_team(uuid, uuid, uuid) to authenticated;

create or replace function public.escalate_order(p_order uuid, p_escalate boolean, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  if not public.has_any_role(array['super_admin','director','merchandiser','ppc_manager']) then raise exception 'You do not have permission to do this'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Write a note'; end if;
  select * into o from public.orders where id = p_order;
  if not found then raise exception 'Order not found'; end if;
  insert into public.order_tna (order_id) values (p_order) on conflict (order_id) do nothing;
  if p_escalate then
    update public.order_tna set escalated_at = now(), escalated_by = auth.uid(), escalation_note = trim(p_note) where order_id = p_order;
    perform public.notify_roles(array['director','super_admin'], 'Escalated: ' || o.order_no, trim(p_note), '/merchandising/orders/' || p_order);
    perform public.notify_user(o.merchandiser_id, 'Escalated: ' || o.order_no, trim(p_note), '/merchandising/orders/' || p_order);
  else
    update public.order_tna set escalated_at = null, escalated_by = null, escalation_note = null where order_id = p_order;
  end if;
  insert into public.tna_events (order_id, event, note) values (p_order, case when p_escalate then 'escalated' else 'escalation_resolved' end, trim(p_note));
  perform public.refresh_order_risk(p_order);
end $$;
revoke all on function public.escalate_order(uuid, boolean, text) from public, anon;
grant execute on function public.escalate_order(uuid, boolean, text) to authenticated;

-- ---------- 12. AUTOMATION LINKS ----------
-- Approval approved → us type ke milestone done (jab us order ke saare same-type approvals approved ho jayein)
create or replace function public.order_approvals_after_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    insert into public.tna_events (order_id, event, note)
    values (new.order_id, 'approval_' || new.status, new.approval_type || coalesce(' · ' || new.item_ref, '') || coalesce(' · ' || new.buyer_comments, ''));
  elsif tg_op = 'INSERT' and coalesce(current_setting('app.order_workflow', true), '') <> 'on' then
    insert into public.tna_events (order_id, event, note) values (new.order_id, 'approval_added', new.approval_type || coalesce(' · ' || new.item_ref, ''));
  end if;
  if new.status = 'approved' then
    v_code := case new.approval_type when 'tech_pack' then 'tech_pack_approval' when 'lab_dip' then 'lab_dip_approval'
                when 'trims' then 'trims_approval' when 'print' then 'print_approval' when 'embroidery' then 'print_approval'
                when 'pp_sample' then 'pp_approval' end;
    if v_code is not null and not exists (
         select 1 from public.order_approvals a where a.order_id = new.order_id and a.status <> 'approved'
            and case a.approval_type when 'embroidery' then 'print' else a.approval_type end
              = case new.approval_type when 'embroidery' then 'print' else new.approval_type end) then
      perform public.tna_mark_done(new.order_id, v_code, coalesce(new.decision_date, current_date), 'all ' || replace(new.approval_type, '_', ' ') || ' approvals approved');
    end if;
  end if;
  return null;
end $$;
drop trigger if exists order_approvals_after_write on public.order_approvals;
create trigger order_approvals_after_write after insert or update on public.order_approvals
  for each row execute function public.order_approvals_after_write();

-- PP meeting done → "PP meeting" milestone done
create or replace function public.pp_meetings_after_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then
    perform public.tna_mark_done(new.order_id, 'pp_meeting', new.meeting_date, 'PP meeting held');
    insert into public.tna_events (order_id, event, note) values (new.order_id, 'pp_meeting_done', to_char(new.meeting_date, 'DD Mon YYYY'));
  elsif tg_op = 'INSERT' then
    insert into public.tna_events (order_id, event, note) values (new.order_id, 'pp_meeting_scheduled', to_char(new.meeting_date, 'DD Mon YYYY'));
  end if;
  return null;
end $$;
drop trigger if exists pp_meetings_after_write on public.pp_meetings;
create trigger pp_meetings_after_write after insert or update on public.pp_meetings
  for each row execute function public.pp_meetings_after_write();

-- Module 3 se link: PP sample buyer ne approve kiya → us order ke PP-sample approvals + milestone done
create or replace function public.samples_tna_link()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_stage text;
begin
  if new.order_id is not null and new.status = 'approved' and old.status <> 'approved' then
    select name into v_stage from public.sample_stages where id = new.stage_id;
    if v_stage = 'PP' then
      update public.order_approvals set status = 'approved', decision_date = new.approved_at,
             buyer_comments = coalesce(buyer_comments, 'Approved via sample ' || new.sample_no)
       where order_id = new.order_id and approval_type = 'pp_sample' and status <> 'approved'
         and (order_style_id is null or new.order_style_id is null or order_style_id = new.order_style_id);
      perform public.tna_mark_done(new.order_id, 'pp_approval', new.approved_at, 'PP sample ' || new.sample_no || ' approved');
    end if;
  end if;
  return null;
end $$;
drop trigger if exists samples_tna_link on public.samples;
create trigger samples_tna_link after update of status on public.samples
  for each row execute function public.samples_tna_link();

-- ---------- 13. ALERTS (overdue, escalation, approval ageing) ----------
create or replace function public.notify_tna_alerts()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  x record;
  n integer := 0;
begin
  -- (a) Overdue milestone → owner + merchandiser + backup
  for x in
    select m.id, m.name, m.owner_id, coalesce(m.revised_date, m.planned_date) as due, o.id as order_id, o.order_no, o.merchandiser_id, t.backup_merchandiser_id
      from public.order_milestones m
      join public.orders o on o.id = m.order_id
      left join public.order_tna t on t.order_id = o.id
     where m.actual_date is null and not m.is_na and m.overdue_alerted_at is null
       and coalesce(m.revised_date, m.planned_date) < current_date and o.status not in ('shipped','closed')
  loop
    insert into public.notifications (user_id, title, body, link)
    select distinct u, 'Overdue milestone: ' || x.name, x.order_no || ' · was due ' || to_char(x.due, 'DD Mon'), '/merchandising/orders/' || x.order_id
      from unnest(array[x.owner_id, x.merchandiser_id, x.backup_merchandiser_id]) u where u is not null;
    update public.order_milestones set overdue_alerted_at = now() where id = x.id;
    n := n + 1;
  end loop;

  -- (b) Critical milestone 3+ din late → management escalation (PDF p.12: Critical order delay)
  for x in
    select m.id, m.name, coalesce(m.revised_date, m.planned_date) as due, o.id as order_id, o.order_no
      from public.order_milestones m join public.orders o on o.id = m.order_id
     where m.is_critical and m.actual_date is null and not m.is_na and m.escalation_alerted_at is null
       and coalesce(m.revised_date, m.planned_date) <= current_date - 3 and o.status not in ('shipped','closed')
  loop
    insert into public.notifications (user_id, title, body, link)
    select p.id, 'Critical order delay: ' || x.order_no, x.name || ' is ' || (current_date - x.due) || ' days late', '/merchandising/orders/' || x.order_id
      from public.profiles p join public.roles r on r.id = p.role_id where p.is_active and r.code in ('director','super_admin');
    update public.order_milestones set escalation_alerted_at = now() where id = x.id;
    n := n + 1;
  end loop;

  -- (c) Buyer approval pending 7+ din (submitted) → merchandiser + backup + director (har 3 din reminder)
  for x in
    select a.id, a.approval_type, a.item_ref, a.submitted_date, o.id as order_id, o.order_no, o.merchandiser_id, t.backup_merchandiser_id
      from public.order_approvals a
      join public.orders o on o.id = a.order_id
      left join public.order_tna t on t.order_id = o.id
     where a.status = 'submitted' and a.submitted_date <= current_date - 7
       and (a.reminded_at is null or a.reminded_at < now() - interval '3 days') and o.status not in ('shipped','closed')
  loop
    insert into public.notifications (user_id, title, body, link)
    select distinct u, 'Buyer approval overdue: ' || x.order_no,
           initcap(replace(x.approval_type, '_', ' ')) || coalesce(' · ' || x.item_ref, '') || ' · pending ' || (current_date - x.submitted_date) || ' days',
           '/merchandising/orders/' || x.order_id
      from (select unnest(array[x.merchandiser_id, x.backup_merchandiser_id]) u
            union select p.id from public.profiles p join public.roles r on r.id = p.role_id where p.is_active and r.code = 'director') s
     where u is not null;
    update public.order_approvals set reminded_at = now() where id = x.id;
    n := n + 1;
  end loop;

  -- (d) Sab active orders ka risk refresh (date badalne se status badalta hai)
  perform public.refresh_order_risk(t.order_id)
     from public.order_tna t join public.orders o on o.id = t.order_id where o.status not in ('shipped','closed');
  return n;
end $$;
revoke all on function public.notify_tna_alerts() from public, anon, authenticated;

create or replace function public.run_overdue_checks()
returns integer language sql security definer set search_path = '' as $$
  select public.notify_overdue_samples() + public.notify_tna_alerts();
$$;
revoke all on function public.run_overdue_checks() from public, anon;
grant execute on function public.run_overdue_checks() to authenticated;

do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname in ('sample-overdue-alerts', 'erp-daily-alerts');
  perform cron.schedule('erp-daily-alerts', '30 3 * * *', 'select public.run_overdue_checks()');
exception when others then
  raise notice 'pg_cron not available (%). Alerts will run when users open the app.', sqlerrm;
end $$;

-- ---------- 14. "My T&A tasks" (milestone owners: purchase, store, cutting, QC… jinko orders nahi dikhte) ----------
create or replace function public.my_tna_tasks()
returns table (id uuid, order_id uuid, order_no text, buyer text, name text, due date, is_critical boolean, remarks text)
language sql stable security definer set search_path = '' as $$
  select m.id, o.id, o.order_no, b.legal_name, m.name, coalesce(m.revised_date, m.planned_date), m.is_critical, m.remarks
    from public.order_milestones m
    join public.orders o on o.id = m.order_id
    join public.buyers b on b.id = o.buyer_id
   where m.owner_id = auth.uid() and m.actual_date is null and not m.is_na and o.status not in ('shipped','closed')
   order by coalesce(m.revised_date, m.planned_date) nulls last
   limit 50;
$$;
revoke all on function public.my_tna_tasks() from public, anon;
grant execute on function public.my_tna_tasks() to authenticated;

-- ---------- 15. RLS ----------
-- Dekh sakte hain: Super Admin, Director, Sales Manager, Merchandiser, PPC Manager
-- Edit: Super Admin, Director, Merchandiser (milestones sirf update_milestone function se)
alter table public.tna_templates        enable row level security;
alter table public.tna_template_items   enable row level security;
alter table public.order_tna            enable row level security;
alter table public.order_milestones     enable row level security;
alter table public.order_approvals      enable row level security;
alter table public.order_communications enable row level security;
alter table public.pp_meetings          enable row level security;
alter table public.tna_events           enable row level security;

do $$
declare t text;
begin
  foreach t in array array['tna_templates','tna_template_items','order_tna','order_milestones','order_approvals','order_communications','pp_meetings','tna_events'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format($p$create policy %I on public.%I for select to authenticated
      using (public.has_any_role(array['super_admin','director','sales_manager','merchandiser','ppc_manager']))$p$, t || '_select', t);
  end loop;
  foreach t in array array['tna_templates','tna_template_items','order_approvals','pp_meetings'] loop
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.tna_is_merch()) with check (public.tna_is_merch())', t || '_write', t);
  end loop;
end $$;

-- Custom milestone add / delete (buyer-specific) — merchandiser
drop policy if exists order_milestones_insert on public.order_milestones;
create policy order_milestones_insert on public.order_milestones for insert to authenticated with check (public.tna_is_merch());
drop policy if exists order_milestones_delete on public.order_milestones;
create policy order_milestones_delete on public.order_milestones for delete to authenticated using (public.tna_is_merch() and actual_date is null);

-- Communication log: merchandiser team + sales manager likh sakte hain; apni entry hi edit/delete
drop policy if exists order_comm_insert on public.order_communications;
create policy order_comm_insert on public.order_communications for insert to authenticated
  with check (public.has_any_role(array['super_admin','director','sales_manager','merchandiser']) and created_by = auth.uid());
drop policy if exists order_comm_modify on public.order_communications;
create policy order_comm_modify on public.order_communications for update to authenticated
  using (created_by = auth.uid() or public.is_super_admin()) with check (created_by = auth.uid() or public.is_super_admin());
drop policy if exists order_comm_delete on public.order_communications;
create policy order_comm_delete on public.order_communications for delete to authenticated
  using (created_by = auth.uid() or public.is_super_admin());

-- ---------- 16. Pehle se confirmed orders ke liye T&A header ----------
insert into public.order_tna (order_id)
select id from public.orders where status <> 'draft'
on conflict (order_id) do nothing;
