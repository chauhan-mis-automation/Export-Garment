-- =====================================================================
-- Aditya Garment ERP — Migration 002: Buyer master
-- PDF Page 4:
--   Module 1: legal name, country, address, website, contacts, communication preferences
--   Module 2: payment terms, currency, shipping preferences, quality requirements
-- Supabase SQL Editor mein poora paste karke "Run" karo.
-- =====================================================================

-- ---------- Helper: kya logged-in user in roles mein se hai? ----------
create or replace function public.has_any_role(p_codes text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.current_role_code() = any (p_codes), false)
$$;
revoke all on function public.has_any_role(text[]) from public, anon;
grant execute on function public.has_any_role(text[]) to authenticated;

-- ---------- BUYERS ----------
create table if not exists public.buyers (
  id                         uuid primary key default gen_random_uuid(),
  legal_name                 text not null,
  country                    text not null,
  address                    text,
  website                    text,
  communication_preferences  text[] not null default '{}',   -- email / whatsapp / phone
  payment_terms              text,
  currency                   text not null default 'USD',
  shipping_preferences       text,
  quality_requirements       text,
  is_active                  boolean not null default true,
  created_by                 uuid references public.profiles(id) default auth.uid(),
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  constraint buyers_comm_pref_chk check (communication_preferences <@ array['email','whatsapp','phone']::text[])
);

create unique index if not exists buyers_legal_name_key on public.buyers (lower(legal_name));
create index if not exists buyers_country_idx on public.buyers (country);

drop trigger if exists buyers_set_updated_at on public.buyers;
create trigger buyers_set_updated_at
  before update on public.buyers
  for each row execute function public.set_updated_at();

-- ---------- BUYER CONTACTS ----------
create table if not exists public.buyer_contacts (
  id           uuid primary key default gen_random_uuid(),
  buyer_id     uuid not null references public.buyers(id) on delete cascade,
  name         text not null,
  designation  text,
  email        text,
  phone        text,
  created_at   timestamptz not null default now()
);
create index if not exists buyer_contacts_buyer_id_idx on public.buyer_contacts (buyer_id);

-- ---------- RLS ----------
-- Dekh sakte hain: Super Admin, Director, Sales Manager, Merchandiser, Accounts Manager, Export Manager
-- Add / Edit:      Super Admin, Director, Sales Manager
alter table public.buyers         enable row level security;
alter table public.buyer_contacts enable row level security;

drop policy if exists buyers_select on public.buyers;
create policy buyers_select on public.buyers for select to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager','merchandiser','accounts_manager','export_manager']));

drop policy if exists buyers_insert on public.buyers;
create policy buyers_insert on public.buyers for insert to authenticated
  with check (public.has_any_role(array['super_admin','director','sales_manager']));

drop policy if exists buyers_update on public.buyers;
create policy buyers_update on public.buyers for update to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager']))
  with check (public.has_any_role(array['super_admin','director','sales_manager']));

drop policy if exists buyer_contacts_select on public.buyer_contacts;
create policy buyer_contacts_select on public.buyer_contacts for select to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager','merchandiser','accounts_manager','export_manager']));

drop policy if exists buyer_contacts_write on public.buyer_contacts;
create policy buyer_contacts_write on public.buyer_contacts for all to authenticated
  using (public.has_any_role(array['super_admin','director','sales_manager']))
  with check (public.has_any_role(array['super_admin','director','sales_manager']));

-- ---------- Buyer + contacts ek saath save (ek transaction) ----------
-- security invoker = upar ki RLS policies yahan bhi lagengi
create or replace function public.save_buyer(p_buyer jsonb, p_contacts jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid := nullif(p_buyer->>'id', '')::uuid;
  v_keep uuid[];
begin
  if coalesce(trim(p_buyer->>'legal_name'), '') = '' then
    raise exception 'Legal name zaroori hai';
  end if;
  if coalesce(trim(p_buyer->>'country'), '') = '' then
    raise exception 'Country zaroori hai';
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
      raise exception 'Buyer nahi mila ya edit karne ki permission nahi hai';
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

revoke all on function public.save_buyer(jsonb, jsonb) from public, anon;
grant execute on function public.save_buyer(jsonb, jsonb) to authenticated;
