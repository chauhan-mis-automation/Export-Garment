-- =====================================================================
-- Aditya Garment ERP — Migration 005: Scheduled meetings
-- (PDF mein nahi hai — client ke kehne par add kiya. Calendar par
--  aane wali, aaj ki aur purani meetings dikhane ke liye.)
-- Supabase SQL Editor mein poora paste karke "Run" karo.
-- =====================================================================

-- ---------- 1. MEETINGS ----------
create table if not exists public.enquiry_meetings (
  id            uuid primary key default gen_random_uuid(),
  enquiry_id    uuid not null references public.enquiries(id) on delete cascade,
  title         text not null,
  mode          text not null default 'in_person',      -- in_person / video / phone
  start_at      timestamptz not null,
  end_at        timestamptz,
  location      text,                                    -- jagah ya video link
  contact_id    uuid references public.buyer_contacts(id) on delete set null,
  organizer_id  uuid not null references public.profiles(id) default auth.uid(),
  status        text not null default 'scheduled',       -- scheduled / completed / cancelled
  outcome_note  text,
  completed_at  timestamptz,
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint enquiry_meetings_mode_chk   check (mode in ('in_person','video','phone')),
  constraint enquiry_meetings_status_chk check (status in ('scheduled','completed','cancelled')),
  constraint enquiry_meetings_title_chk  check (length(trim(title)) > 0),
  constraint enquiry_meetings_time_chk   check (end_at is null or end_at > start_at)
);
create index if not exists enquiry_meetings_enq_idx   on public.enquiry_meetings (enquiry_id);
create index if not exists enquiry_meetings_start_idx on public.enquiry_meetings (start_at);
create index if not exists enquiry_meetings_org_idx   on public.enquiry_meetings (organizer_id, start_at);

drop trigger if exists enquiry_meetings_set_updated_at on public.enquiry_meetings;
create trigger enquiry_meetings_set_updated_at
  before update on public.enquiry_meetings
  for each row execute function public.set_updated_at();

-- Meeting complete hone par jo communication entry banti hai, usse meeting se jodo
-- (calendar par ek hi meeting do baar na dikhe)
alter table public.enquiry_activities
  add column if not exists meeting_id uuid references public.enquiry_meetings(id) on delete set null;

-- ---------- 2. RLS (enquiries / follow-ups jaisa) ----------
alter table public.enquiry_meetings enable row level security;

drop policy if exists enquiry_meetings_select on public.enquiry_meetings;
create policy enquiry_meetings_select on public.enquiry_meetings for select to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager','merchandiser']));

drop policy if exists enquiry_meetings_insert on public.enquiry_meetings;
create policy enquiry_meetings_insert on public.enquiry_meetings for insert to authenticated
  with check (public.has_any_role(array['super_admin','director','sales_manager']));

drop policy if exists enquiry_meetings_update on public.enquiry_meetings;
create policy enquiry_meetings_update on public.enquiry_meetings for update to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager']))
  with check (public.has_any_role(array['super_admin','director','sales_manager']));

-- ---------- 3. Meeting "Completed" — ek step mein ----------
-- Meeting completed + communication history mein "Meeting" entry + (optional) agla follow-up
create or replace function public.complete_meeting(
  p_meeting_id  uuid,
  p_note        text default null,
  p_next_title  text default null,
  p_next_due    date default null
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_m public.enquiry_meetings;
begin
  select * into v_m from public.enquiry_meetings where id = p_meeting_id;
  if not found then raise exception 'Meeting nahi mili'; end if;
  if v_m.status <> 'scheduled' then raise exception 'Yeh meeting pehle hi band ho chuki hai'; end if;

  update public.enquiry_meetings
     set status = 'completed', completed_at = now(), outcome_note = nullif(trim(p_note), '')
   where id = p_meeting_id;
  if not found then raise exception 'Permission nahi hai'; end if;

  insert into public.enquiry_activities (enquiry_id, type, contact_id, notes, activity_at, meeting_id)
  values (v_m.enquiry_id, 'meeting', v_m.contact_id,
          coalesce(nullif(trim(p_note), ''), 'Meeting: ' || v_m.title),
          v_m.start_at, v_m.id);

  if coalesce(trim(p_next_title), '') <> '' then
    if p_next_due is null then raise exception 'Agle follow-up ki date chahiye'; end if;
    insert into public.enquiry_followups (enquiry_id, title, due_date, assigned_to)
    values (v_m.enquiry_id, trim(p_next_title), p_next_due, v_m.organizer_id);
  end if;
end $$;

revoke all on function public.complete_meeting(uuid, text, text, date) from public, anon;
grant execute on function public.complete_meeting(uuid, text, text, date) to authenticated;
