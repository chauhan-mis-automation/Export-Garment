-- =====================================================================
-- 014: Quotation approval notifications
-- Quotation module (007) notification system (008) se pehle bana tha,
-- isliye submit / approve par ghanti (🔔) mein kuch nahi aata tha.
-- Ab:
--   submit            → approvers (Admin → Security & approvals → Quotation approval) + Super Admin
--   approve / changes → jisne quotation banayi (prepared_by) + enquiry owner
--   accepted          → merchandiser roles (order banane ke liye)
-- Safe to run multiple times.
-- =====================================================================

create or replace function public.quotations_notify()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_ref   text;
  v_owner uuid;
  v_link  text := '/quotations/' || new.id;
begin
  if new.status is not distinct from old.status then return new; end if;

  select new.quotation_no || ' Rev ' || new.revision_no || ' · ' || b.legal_name, e.owner_id
    into v_ref, v_owner
    from public.enquiries e join public.buyers b on b.id = e.buyer_id
   where e.id = new.enquiry_id;
  v_ref := coalesce(v_ref, new.quotation_no);

  if new.status = 'pending_approval' then
    perform public.notify_roles(public.approver_roles('quotation'), 'Quotation needs approval: ' || v_ref,
      'Quoted ' || new.currency || ' ' || coalesce(new.quoted_price::text, '') || ' / pc', v_link);

  elsif new.status in ('approved', 'changes_requested') then
    perform public.notify_user(new.prepared_by,
      case when new.status = 'approved' then 'Quotation approved: ' else 'Changes requested: ' end || v_ref,
      new.approval_note, v_link);
    if v_owner is distinct from new.prepared_by then
      perform public.notify_user(v_owner,
        case when new.status = 'approved' then 'Quotation approved: ' else 'Changes requested: ' end || v_ref,
        new.approval_note, v_link);
    end if;

  elsif new.status = 'accepted' then
    perform public.notify_roles(array['director', 'merchandiser'], 'Buyer accepted quotation: ' || v_ref,
      'Create the order from the quotation', v_link);
  end if;
  return new;
end $$;

drop trigger if exists quotations_notify on public.quotations;
create trigger quotations_notify after update of status on public.quotations
  for each row execute function public.quotations_notify();

-- Jo quotation abhi "pending approval" mein padi hai (submit ho chuki, notification nahi gaya), uska notification abhi bhej do
insert into public.notifications (user_id, title, body, link)
select p.id, 'Quotation needs approval: ' || q.quotation_no || ' Rev ' || q.revision_no, null, '/quotations/' || q.id
  from public.quotations q
  join public.profiles p on p.is_active
  join public.roles r on r.id = p.role_id and r.code = any (public.approver_roles('quotation'))
 where q.status = 'pending_approval' and q.is_latest
   and not exists (select 1 from public.notifications n where n.user_id = p.id and n.link = '/quotations/' || q.id);
