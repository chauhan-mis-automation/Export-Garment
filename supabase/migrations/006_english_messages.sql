-- =====================================================================
-- Aditya Garment ERP — Migration 006: English error messages
-- Database functions ke error messages English mein (app ka UI ab English hai).
-- Sirf functions dobara bante hain — data ya tables nahi badalte.
-- Supabase SQL Editor mein poora paste karke "Run" karo.
-- =====================================================================

create or replace function public.save_buyer(p_buyer jsonb, p_contacts jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid := nullif(p_buyer->>'id', '')::uuid;
  v_keep uuid[];
begin
  if coalesce(trim(p_buyer->>'legal_name'), '') = '' then
    raise exception 'Legal name is required';
  end if;
  if coalesce(trim(p_buyer->>'country'), '') = '' then
    raise exception 'Country is required';
  end if;

  if v_id is null then
    insert into public.buyers (legal_name, country, address, website, communication_preferences,
                               payment_terms, currency, shipping_preferences, quality_requirements)
    values (
      trim(p_buyer->>'legal_name'),
      trim(p_buyer->>'country'),
      nullif(trim(p_buyer->>'address'), ''),
      nullif(trim(p_buyer->>'website'), ''),
      coalesce(array(select jsonb_array_elements_text(p_buyer->'communication_preferences')), '{}'),
      nullif(trim(p_buyer->>'payment_terms'), ''),
      coalesce(nullif(p_buyer->>'currency', ''), 'USD'),
      nullif(trim(p_buyer->>'shipping_preferences'), ''),
      nullif(trim(p_buyer->>'quality_requirements'), '')
    )
    returning id into v_id;
  else
    update public.buyers set
      legal_name                = trim(p_buyer->>'legal_name'),
      country                   = trim(p_buyer->>'country'),
      address                   = nullif(trim(p_buyer->>'address'), ''),
      website                   = nullif(trim(p_buyer->>'website'), ''),
      communication_preferences = coalesce(array(select jsonb_array_elements_text(p_buyer->'communication_preferences')), '{}'),
      payment_terms             = nullif(trim(p_buyer->>'payment_terms'), ''),
      currency                  = coalesce(nullif(p_buyer->>'currency', ''), 'USD'),
      shipping_preferences      = nullif(trim(p_buyer->>'shipping_preferences'), ''),
      quality_requirements      = nullif(trim(p_buyer->>'quality_requirements'), '')
    where id = v_id;
    if not found then
      raise exception 'Buyer not found, or you do not have permission to edit it';
    end if;
  end if;

  -- Contacts: jo list mein nahi hain woh hatao, baaki add/update
  select coalesce(array_agg((c->>'id')::uuid), '{}')
    into v_keep
    from jsonb_array_elements(coalesce(p_contacts, '[]'::jsonb)) c
   where nullif(c->>'id', '') is not null;

  delete from public.buyer_contacts where buyer_id = v_id and id <> all (v_keep);

  insert into public.buyer_contacts (id, buyer_id, name, designation, email, phone)
  select coalesce(nullif(c->>'id', '')::uuid, gen_random_uuid()), v_id,
         trim(c->>'name'),
         nullif(trim(c->>'designation'), ''),
         nullif(lower(trim(c->>'email')), ''),
         nullif(trim(c->>'phone'), '')
    from jsonb_array_elements(coalesce(p_contacts, '[]'::jsonb)) c
   where coalesce(trim(c->>'name'), '') <> ''
  on conflict (id) do update set
    name        = excluded.name,
    designation = excluded.designation,
    email       = excluded.email,
    phone       = excluded.phone;

  return v_id;
end $$;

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
  if not found then raise exception 'Follow-up not found'; end if;
  if v_f.status <> 'open' then raise exception 'This follow-up is already closed'; end if;

  update public.enquiry_followups
     set status = 'done', done_at = now(), done_by = auth.uid(), done_note = nullif(trim(p_note), '')
   where id = p_followup_id;
  if not found then raise exception 'You do not have permission to do this'; end if;

  if p_activity_type is not null and coalesce(trim(p_note), '') <> '' then
    insert into public.enquiry_activities (enquiry_id, type, notes)
    values (v_f.enquiry_id, p_activity_type, trim(p_note));
  end if;

  if coalesce(trim(p_next_title), '') <> '' then
    if p_next_due is null then raise exception 'A date is required for the next follow-up'; end if;
    insert into public.enquiry_followups (enquiry_id, title, due_date, assigned_to)
    values (v_f.enquiry_id, trim(p_next_title), p_next_due, v_f.assigned_to);
  end if;
end $$;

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
  if not found then raise exception 'Meeting not found'; end if;
  if v_m.status <> 'scheduled' then raise exception 'This meeting is already closed'; end if;

  update public.enquiry_meetings
     set status = 'completed', completed_at = now(), outcome_note = nullif(trim(p_note), '')
   where id = p_meeting_id;
  if not found then raise exception 'You do not have permission to do this'; end if;

  insert into public.enquiry_activities (enquiry_id, type, contact_id, notes, activity_at, meeting_id)
  values (v_m.enquiry_id, 'meeting', v_m.contact_id,
          coalesce(nullif(trim(p_note), ''), 'Meeting: ' || v_m.title),
          v_m.start_at, v_m.id);

  if coalesce(trim(p_next_title), '') <> '' then
    if p_next_due is null then raise exception 'A date is required for the next follow-up'; end if;
    insert into public.enquiry_followups (enquiry_id, title, due_date, assigned_to)
    values (v_m.enquiry_id, trim(p_next_title), p_next_due, v_m.organizer_id);
  end if;
end $$;
