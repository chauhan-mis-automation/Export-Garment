-- =====================================================================
-- Migration 019: order number sabko dikhe (price nahi)
-- Purchase, Store, Export jaise roles orders table nahi padh sakte (usme rate / value hai),
-- isliye PR, PO, stock, invoice screens par "Order" column khaali aata tha.
-- Ye view sirf pehchaan wale columns deta hai — order no, buyer PO no, status, ex-factory.
-- Pehle 001–018 chal chuke hone chahiye. Dobara chalana safe hai.
-- =====================================================================
create or replace view public.order_refs_v as
  select o.id, o.order_no, o.buyer_po_no, o.status, o.ex_factory_date
    from public.orders o
   where auth.uid() is not null;

revoke all on public.order_refs_v from public, anon;
grant select on public.order_refs_v to authenticated;

notify pgrst, 'reload schema';
