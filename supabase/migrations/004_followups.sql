-- =====================================================================
-- Aditya Garment ERP — Migration 004: Follow-ups & communication history
-- PDF Page 4, Module 1:
--   "Follow-up task, next follow-up date, reminders, call notes and communication history."
-- Supabase SQL Editor mein poora paste karke "Run" karo.
-- =====================================================================

-- ---------- 1. COMMUNICATION HISTORY / CALL NOTES ----------
create table if not exists public.enquiry_activities (
  id           uuid primary key default gen_random_uuid(),
  enquiry_id   uuid not null references public.enquiries(id) on delete cascade,
  type         text not null default 'call',
  contact_id   uuid references public.buyer_contacts(id) on delete set null,
  notes        text not null,
  activity_at  timestamptz not null default now(),
  created_by   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now(),
  constraint enquiry_activities_type_chk  check (type in ('call','email','whatsapp','meeting','other')),
  constraint enquiry_activities_notes_chk check (length(trim(notes)) > 0)
);
create index if not exists enquiry_activities_enq_idx on public.enquiry_activities (enquiry_id, activity_at desc);

-- ---------- 2. FOLLOW-UP TASKS ----------
create table if not exists public.enquiry_followups (
  id           uuid primary key default gen_random_uuid(),
  enquiry_id   uuid not null references public.enquiries(id) on delete cascade,
  title        text not null,
  due_date     date not null,
  assigned_to  uuid not null references public.profiles(id) default auth.uid(),
  status       text not null default 'open',
  done_at      timestamptz,
  done_by      uuid references public.profiles(id),
  done_note    text,
  created_by   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint enquiry_followups_status_chk check (status in ('open','done','cancelled')),
  constraint enquiry_followups_title_chk  check (length(trim(title)) > 0)
);
create index if not exists enquiry_followups_enq_idx  on public.enquiry_followups (enquiry_id);
create index if not exists enquiry_followups_due_idx  on public.enquiry_followups (assigned_to, status, due_date);

drop trigger if exists enquiry_followups_set_updated_at on public.enquiry_followups;
create trigger enquiry_followups_set_updated_at
  before update on public.enquiry_followups
  for each row execute function public.set_updated_at();

-- ---------- 3. RLS (enquiries jaisa hi) ----------
-- Dekh sakte hain: Super Admin, Director, Sales Manager, Merchandiser
-- Add / update:    Super Admin, Director, Sales Manager
-- Delete:          koi nahi (history safe rahe; follow-up ko "cancelled" karte hain)
alter table public.enquiry_activities enable row level security;
alter table public.enquiry_followups  enable row level security;

drop policy if exists enquiry_activities_select on public.enquiry_activities;
create policy enquiry_activities_select on public.enquiry_activities for select to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager','merchandiser']));

drop policy if exists enquiry_activities_insert on public.enquiry_activities;
create policy enquiry_activities_insert on public.enquiry_activities for insert to authenticated
  with check (public.has_any_role(array['super_admin','director','sales_manager']));

drop policy if exists enquiry_followups_select on public.enquiry_followups;
create policy enquiry_followups_select on public.enquiry_followups for select to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager','merchandiser']));

drop policy if exists enquiry_followups_insert on public.enquiry_followups;
create policy enquiry_followups_insert on public.enquiry_followups for insert to authenticated
  with check (public.has_any_role(array['super_admin','director','sales_manager']));

drop policy if exists enquiry_followups_update on public.enquiry_followups;
create policy enquiry_followups_update on public.enquiry_followups for update to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager']))
  with check (public.has_any_role(array['super_admin','director','sales_manager']));

-- ---------- 4. Follow-up "Done" — ek hi step mein ----------
-- Task done + (optional) communication log + (optional) agla follow-up
-- security invoker = upar ki RLS yahan bhi lagegi
create or replace function public.complete_followup(
  p_followup_id    uuid,
  p_note           text default null,
  p_activity_type  text default null,   -- null = communication log nahi karna
  p_next_title     text default null,   -- null = agla follow-up nahi
  p_next_due       date default null
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_f public.enquiry_followups;
begin
  select * into v_f from public.enquiry_followups where id = p_followup_id;
  if not found then raise exception 'Follow-up nahi mila'; end if;
  if v_f.status <> 'open' then raise exception 'Yeh follow-up pehle hi band ho chuka hai'; end if;

  update public.enquiry_followups
     set status = 'done', done_at = now(), done_by = auth.uid(), done_note = nullif(trim(p_note), '')
   where id = p_followup_id;
  if not found then raise exception 'Permission nahi hai'; end if;

  if p_activity_type is not null and coalesce(trim(p_note), '') <> '' then
    insert into public.enquiry_activities (enquiry_id, type, notes)
    values (v_f.enquiry_id, p_activity_type, trim(p_note));
  end if;

  if coalesce(trim(p_next_title), '') <> '' then
    if p_next_due is null then raise exception 'Agle follow-up ki date chahiye'; end if;
    insert into public.enquiry_followups (enquiry_id, title, due_date, assigned_to)
    values (v_f.enquiry_id, trim(p_next_title), p_next_due, v_f.assigned_to);
  end if;
end $$;

revoke all on function public.complete_followup(uuid, text, text, text, date) from public, anon;
grant execute on function public.complete_followup(uuid, text, text, text, date) to authenticated;
