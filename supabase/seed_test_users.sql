-- =====================================================================
-- TESTING ke liye 8 users ek saath (sirf test / staging project mein chalayein — LIVE par nahi)
-- Password sabka: Test@1234   ·  Login: username (ravi, sunil …) ya email
-- Dobara chalana safe hai: jo username / email pehle se hai, woh skip ho jaata hai.
-- =====================================================================
do $$
declare
  u   record;
  uid uuid;
  rid int;
begin
  for u in
    select * from (values
      ('Ravi Patel',   'ravi',   'ravi@exportgarment.test',   'ppc_manager'),
      ('Sunil Kumar',  'sunil',  'sunil@exportgarment.test',  'cutting_supervisor'),
      ('Vikram Singh', 'vikram', 'vikram@exportgarment.test', 'production_manager'),
      ('Pooja Shah',   'pooja',  'pooja@exportgarment.test',  'qc_manager'),
      ('Kiran Joshi',  'kiran',  'kiran@exportgarment.test',  'packing_team'),
      ('Arjun Mehta',  'arjun',  'arjun@exportgarment.test',  'export_manager'),
      ('Sneha Iyer',   'sneha',  'sneha@exportgarment.test',  'accounts_manager'),
      ('Heena Khan',   'heena',  'heena@exportgarment.test',  'hr_manager')
    ) as t(full_name, username, email, role_code)
  loop
    if exists (select 1 from public.profiles where username = u.username or lower(email) = u.email)
       or exists (select 1 from auth.users where lower(email) = u.email) then
      raise notice 'Skipped (already exists): %', u.username;
      continue;
    end if;

    select id into rid from public.roles where code = u.role_code;
    if rid is null then raise exception 'Role % not found', u.role_code; end if;

    uid := gen_random_uuid();

    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token
    ) values (
      '00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', u.email,
      extensions.crypt('Test@1234', extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', u.full_name, 'username', u.username),
      now(), now(), '', '', '', ''
    );

    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), uid, uid::text,
            jsonb_build_object('sub', uid::text, 'email', u.email, 'email_verified', true),
            'email', now(), now(), now());

    insert into public.profiles (id, full_name, username, email, role_id)
    values (uid, u.full_name, u.username, u.email, rid);

    raise notice 'Created: % (%)', u.username, u.role_code;
  end loop;
end $$;

-- Check
select p.full_name, p.username, r.name as role
  from public.profiles p join public.roles r on r.id = p.role_id
 order by r.id, p.full_name;
