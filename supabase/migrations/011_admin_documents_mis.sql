-- =====================================================================
-- Export Garment ERP — Migration 011: Admin & Audit (Module 20), Document Management (Module 17), MIS support (Module 18)
-- PDF Page 11, Module 20:
--   • User creation, activation, deactivation and password/session policy
--   • Approval hierarchy for quotations, purchase, costing, stock adjustment and shipment release
--   • Audit logs: user, action, timestamp, old/new values and record reference
--   • Data backup, recovery testing and retention policy  • Data export, ownership
--   • Error logs, monitoring and support process
-- PDF Page 9–10, Module 17:
--   • Document category, order/style linkage, upload date and owner
--   • Version history, approval status and access permissions
--   Workflow: Document versions and access history maintain honi chahiye
-- Pehle 001–010 chal chuke hone chahiye. Supabase SQL Editor mein poora paste karke "Run" karo.
-- =====================================================================

-- ---------- 1. AUDIT LOG ----------
create table if not exists public.audit_log (
  id           bigint generated always as identity primary key,
  table_name   text not null,
  record_id    text,
  record_ref   text,                 -- human reference: ORD-2026-0001, buyer name …
  action       text not null,        -- INSERT / UPDATE / DELETE / LOGIN / LOGOUT / EXPORT
  changed      text[],               -- UPDATE: kaunse fields badle
  old_values   jsonb,
  new_values   jsonb,
  user_id      uuid,
  user_name    text,
  created_at   timestamptz not null default now()
);
create index if not exists audit_log_time_idx   on public.audit_log (created_at desc);
create index if not exists audit_log_record_idx on public.audit_log (table_name, record_id);
create index if not exists audit_log_user_idx   on public.audit_log (user_id, created_at desc);

-- Ye fields roz apne aap badalte hain — audit mein noise nahi chahiye
create or replace function public.audit_ignored_fields()
returns text[] language sql immutable as $$
  select array['updated_at','risk_status','overdue_alerted_at','escalation_alerted_at','reminded_at','last_seen_at'];
$$;

create or replace function public.audit_row()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_old  jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  v_new  jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
  v_row  jsonb := coalesce(v_new, v_old);
  v_keys text[];
  v_o    jsonb := '{}'::jsonb;
  v_n    jsonb := '{}'::jsonb;
  k      text;
  v_uid  uuid := auth.uid();
begin
  if tg_op = 'UPDATE' then
    select array_agg(key order by key) into v_keys
      from jsonb_each(v_new) e
     where e.value is distinct from v_old->e.key and not (e.key = any (public.audit_ignored_fields()));
    if v_keys is null then return null; end if;   -- sirf ignored fields badle
    foreach k in array v_keys loop
      v_o := v_o || jsonb_build_object(k, v_old->k);
      v_n := v_n || jsonb_build_object(k, v_new->k);
    end loop;
  else
    v_o := v_old; v_n := v_new;
  end if;
  -- Password jaisi cheez kabhi audit mein na jaye
  v_o := v_o - 'password' - 'encrypted_password';
  v_n := v_n - 'password' - 'encrypted_password';

  insert into public.audit_log (table_name, record_id, record_ref, action, changed, old_values, new_values, user_id, user_name)
  values (tg_table_name,
          coalesce(v_row->>'id', v_row->>'order_id'),
          coalesce(v_row->>'order_no', v_row->>'quotation_no', v_row->>'enquiry_no', v_row->>'sample_no', v_row->>'style_no',
                   v_row->>'legal_name', v_row->>'full_name', v_row->>'file_name', v_row->>'name', v_row->>'doc_type', v_row->>'key'),
          tg_op, v_keys,
          case when tg_op = 'INSERT' then null else v_o end,
          case when tg_op = 'DELETE' then null else v_n end,
          v_uid,
          coalesce((select full_name from public.profiles where id = v_uid), case when v_uid is null then 'System' end));
  return null;
end $$;

-- ---------- 2. SETTINGS (password / session policy, retention) ----------
create table if not exists public.app_settings (
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) default auth.uid()
);
insert into public.app_settings (key, value) values
  ('password_min_length', '8'::jsonb),
  ('session_idle_minutes', '60'::jsonb),
  ('audit_retention_days', '730'::jsonb),
  ('error_log_retention_days', '90'::jsonb)
on conflict (key) do nothing;

-- ---------- 3. APPROVAL HIERARCHY ----------
create table if not exists public.approval_matrix (
  doc_type        text primary key,
  label           text not null,
  approver_roles  text[] not null default array['director'],
  is_live         boolean not null default false,     -- module bana hai ya nahi
  sort_order      integer not null default 0,
  updated_at      timestamptz not null default now()
);
insert into public.approval_matrix (doc_type, label, approver_roles, is_live, sort_order) values
  ('quotation',        'Quotation approval',            array['director'], true,  1),
  ('order_amendment',  'Order / PO amendment',          array['director'], true,  2),
  ('costing',          'Costing sheet (Module 5)',      array['director'], false, 3),
  ('purchase_order',   'Purchase order (Module 6)',     array['director'], false, 4),
  ('stock_adjustment', 'Stock adjustment (Module 7)',   array['director'], false, 5),
  ('shipment_release', 'Shipment release (Module 14)',  array['director'], false, 6)
on conflict (doc_type) do nothing;

-- Super Admin hamesha approve kar sakta hai
create or replace function public.can_approve(p_doc text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_super_admin()
      or exists (select 1 from public.approval_matrix m where m.doc_type = p_doc and public.current_role_code() = any (m.approver_roles));
$$;
grant execute on function public.can_approve(text) to authenticated;

create or replace function public.approver_roles(p_doc text)
returns text[] language sql stable security definer set search_path = '' as $$
  select array['super_admin'] || coalesce((select approver_roles from public.approval_matrix where doc_type = p_doc), array['director']);
$$;

create or replace function public.my_approval_rights()
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(doc_type), '{}') from public.approval_matrix m where public.can_approve(m.doc_type);
$$;
revoke all on function public.my_approval_rights() from public, anon;
grant execute on function public.my_approval_rights() to authenticated;

-- Pehle se bane functions mein "sirf Director" ki jagah approval matrix (function ka baaki code same rehta hai)
do $$
declare v text;
begin
  v := pg_get_functiondef('public.set_quotation_status(uuid,text,text)'::regprocedure);
  if position('can_approve' in v) = 0 then
    v := replace(v, $q$if v_role not in ('super_admin','director') then raise exception 'Only a Director or Super Admin can approve quotations'; end if;$q$,
                    $q$if not public.can_approve('quotation') then raise exception 'You are not an approver for quotations (Admin → Security & approvals)'; end if;$q$);
    if position('can_approve' in v) = 0 then raise exception 'Could not update set_quotation_status — contact developer'; end if;
    execute v;
  end if;

  v := pg_get_functiondef('public.decide_order_amendment(uuid,boolean,text)'::regprocedure);
  if position('can_approve' in v) = 0 then
    v := replace(v, $q$if public.current_role_code() not in ('super_admin','director') then
    raise exception 'Only a Director or Super Admin can approve amendments';
  end if;$q$, $q$if not public.can_approve('order_amendment') then
    raise exception 'You are not an approver for order amendments (Admin → Security & approvals)';
  end if;$q$);
    if position('can_approve' in v) = 0 then raise exception 'Could not update decide_order_amendment — contact developer'; end if;
    execute v;
  end if;

  v := pg_get_functiondef('public.request_order_amendment(uuid,text,jsonb,jsonb,jsonb)'::regprocedure);
  if position('approver_roles' in v) = 0 then
    v := replace(v, $q$perform public.notify_roles(array['super_admin','director'], 'Amendment needs approval: '$q$,
                    $q$perform public.notify_roles(public.approver_roles('order_amendment'), 'Amendment needs approval: '$q$);
    execute v;
  end if;
end $$;

-- ---------- 4. DOCUMENTS: version + approval + access history ----------
do $$
declare t text;
begin
  foreach t in array array['enquiry_attachments','order_documents','sample_files'] loop
    execute format('alter table public.%I add column if not exists version_no integer not null default 1', t);
    execute format('alter table public.%I add column if not exists previous_id uuid references public.%I(id) on delete set null', t, t);
    execute format('alter table public.%I add column if not exists approval_status text', t);
    execute format('alter table public.%I add column if not exists approved_by uuid references public.profiles(id)', t);
    execute format('alter table public.%I add column if not exists approved_at timestamptz', t);
    execute format('alter table public.%I add column if not exists remarks text', t);
    begin
      execute format($c$alter table public.%I add constraint %I check (approval_status is null or approval_status in ('pending','approved','rejected'))$c$, t, t || '_approval_chk');
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- Naya version: version_no = purane + 1
create or replace function public.document_version_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v integer;
begin
  if new.previous_id is not null then
    execute format('select version_no from public.%I where id = $1', tg_table_name) into v using new.previous_id;
    new.version_no := coalesce(v, 0) + 1;
  else
    new.version_no := 1;
  end if;
  new.approval_status := null; new.approved_by := null; new.approved_at := null;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['enquiry_attachments','order_documents','sample_files'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_version', t);
    execute format('create trigger %I before insert on public.%I for each row execute function public.document_version_before_insert()', t || '_version', t);
  end loop;
end $$;

-- Ek jagah saare documents (RLS har source table ka apna lagta hai — security_invoker)
create or replace view public.documents_v with (security_invoker = true) as
  select 'enquiry'::text as source, a.id, 'enquiry-files'::text as bucket, a.file_path, a.file_name, a.category, a.mime_type, a.size_bytes,
         a.version_no, a.previous_id, a.approval_status, a.approved_at, a.remarks, a.created_at, a.uploaded_by,
         e.buyer_id, e.id as enquiry_id, e.enquiry_no, null::uuid as order_id, null::text as order_no, null::uuid as sample_id, null::text as sample_no,
         null::text as style_no,
         not exists (select 1 from public.enquiry_attachments n where n.previous_id = a.id) as is_latest
    from public.enquiry_attachments a join public.enquiries e on e.id = a.enquiry_id
  union all
  select 'order', d.id, 'order-files', d.file_path, d.file_name, d.category, d.mime_type, d.size_bytes,
         d.version_no, d.previous_id, d.approval_status, d.approved_at, d.remarks, d.created_at, d.uploaded_by,
         o.buyer_id, o.enquiry_id, null, o.id, o.order_no, null, null,
         null,
         not exists (select 1 from public.order_documents n where n.previous_id = d.id)
    from public.order_documents d join public.orders o on o.id = d.order_id
  union all
  select 'sample', f.id, 'sample-files', f.file_path, f.file_name, f.category, f.mime_type, f.size_bytes,
         f.version_no, f.previous_id, f.approval_status, f.approved_at, f.remarks, f.created_at, f.uploaded_by,
         s.buyer_id, s.enquiry_id, null, s.order_id, o.order_no, s.id, s.sample_no,
         st.style_no,
         not exists (select 1 from public.sample_files n where n.previous_id = f.id)
    from public.sample_files f join public.samples s on s.id = f.sample_id
    left join public.orders o on o.id = s.order_id
    left join public.order_styles st on st.id = s.order_style_id;
grant select on public.documents_v to authenticated;

-- Approval status (document)
create or replace function public.set_document_approval(p_source text, p_id uuid, p_status text, p_remarks text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_table text := case p_source when 'enquiry' then 'enquiry_attachments' when 'order' then 'order_documents' when 'sample' then 'sample_files' end;
  n integer;
begin
  if v_table is null then raise exception 'Unknown document source'; end if;
  if not public.has_any_role(array['super_admin','director','sales_manager','merchandiser']) then raise exception 'You do not have permission to do this'; end if;
  if p_status is not null and p_status not in ('pending','approved','rejected') then raise exception 'Unknown status'; end if;
  execute format('update public.%I set approval_status = $1, approved_by = case when $1 in (''approved'',''rejected'') then auth.uid() end,
                  approved_at = case when $1 in (''approved'',''rejected'') then now() end, remarks = coalesce(nullif(trim($2), ''''), remarks) where id = $3', v_table)
    using p_status, p_remarks, p_id;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Document not found'; end if;
end $$;
revoke all on function public.set_document_approval(text, uuid, text, text) from public, anon;
grant execute on function public.set_document_approval(text, uuid, text, text) to authenticated;

-- Access history: kisne kab file kholi / download ki
create table if not exists public.document_access_log (
  id         bigint generated always as identity primary key,
  bucket     text not null,
  file_path  text not null,
  file_name  text,
  action     text not null default 'view',
  user_id    uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  constraint document_access_action_chk check (action in ('view','download'))
);
create index if not exists document_access_path_idx on public.document_access_log (bucket, file_path, created_at desc);

create or replace function public.log_document_access(p_bucket text, p_path text, p_name text, p_action text)
returns void language sql security definer set search_path = '' as $$
  insert into public.document_access_log (bucket, file_path, file_name, action, user_id)
  select p_bucket, p_path, p_name, case when p_action = 'download' then 'download' else 'view' end, auth.uid()
  where auth.uid() is not null;
$$;
revoke all on function public.log_document_access(text, text, text, text) from public, anon;
grant execute on function public.log_document_access(text, text, text, text) to authenticated;

-- ---------- 5. ERROR LOG (monitoring & support) ----------
create table if not exists public.error_logs (
  id          bigint generated always as identity primary key,
  user_id     uuid references public.profiles(id) default auth.uid(),
  message     text not null,
  stack       text,
  page        text,
  user_agent  text,
  resolved    boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists error_logs_time_idx on public.error_logs (created_at desc);

-- Login / logout / export bhi audit mein
create or replace function public.log_session_event(p_action text, p_note text default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (table_name, action, record_ref, user_id, user_name)
  select 'session', upper(p_action), left(p_note, 200), auth.uid(), (select full_name from public.profiles where id = auth.uid())
  where auth.uid() is not null and upper(p_action) in ('LOGIN','LOGOUT','TIMEOUT','EXPORT');
$$;
revoke all on function public.log_session_event(text, text) from public, anon;
grant execute on function public.log_session_event(text, text) to authenticated;

-- Retention: purane logs saaf (roz)
create or replace function public.purge_old_logs()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_audit integer := coalesce((select (value)::text::int from public.app_settings where key = 'audit_retention_days'), 730);
  v_err   integer := coalesce((select (value)::text::int from public.app_settings where key = 'error_log_retention_days'), 90);
begin
  delete from public.audit_log where created_at < now() - make_interval(days => v_audit);
  delete from public.document_access_log where created_at < now() - make_interval(days => v_audit);
  delete from public.error_logs where created_at < now() - make_interval(days => v_err);
end $$;
revoke all on function public.purge_old_logs() from public, anon, authenticated;
do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'erp-purge-logs';
  perform cron.schedule('erp-purge-logs', '15 21 * * 0', 'select public.purge_old_logs()');   -- har Sunday raat
exception when others then
  raise notice 'pg_cron not available (%). Old logs will not be purged automatically.', sqlerrm;
end $$;

-- ---------- 6. AUDIT TRIGGERS on business tables ----------
do $$
declare t text;
begin
  foreach t in array array['profiles','buyers','buyer_contacts','enquiries','quotations','orders','order_styles','order_shipments',
                           'order_amendments','samples','sample_rounds','sample_stages','order_tna','order_milestones','order_approvals',
                           'tna_templates','pp_meetings','enquiry_attachments','order_documents','sample_files',
                           'approval_matrix','app_settings'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
      execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row()', t || '_audit', t);
    end if;
  end loop;
end $$;

-- ---------- 7. RLS ----------
alter table public.audit_log           enable row level security;
alter table public.app_settings        enable row level security;
alter table public.approval_matrix     enable row level security;
alter table public.document_access_log enable row level security;
alter table public.error_logs          enable row level security;

-- Audit: Super Admin + Director dekh sakte hain; koi edit/delete nahi kar sakta
drop policy if exists audit_log_select on public.audit_log;
create policy audit_log_select on public.audit_log for select to authenticated using (public.has_any_role(array['super_admin','director']));

drop policy if exists app_settings_select on public.app_settings;
create policy app_settings_select on public.app_settings for select to authenticated using (true);
drop policy if exists app_settings_write on public.app_settings;
create policy app_settings_write on public.app_settings for update to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists approval_matrix_select on public.approval_matrix;
create policy approval_matrix_select on public.approval_matrix for select to authenticated using (true);
drop policy if exists approval_matrix_write on public.approval_matrix;
create policy approval_matrix_write on public.approval_matrix for update to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists document_access_select on public.document_access_log;
create policy document_access_select on public.document_access_log for select to authenticated using (public.has_any_role(array['super_admin','director']));

drop policy if exists error_logs_insert on public.error_logs;
create policy error_logs_insert on public.error_logs for insert to authenticated with check (user_id = auth.uid());
drop policy if exists error_logs_select on public.error_logs;
create policy error_logs_select on public.error_logs for select to authenticated using (public.is_super_admin());
drop policy if exists error_logs_update on public.error_logs;
create policy error_logs_update on public.error_logs for update to authenticated using (public.is_super_admin()) with check (public.is_super_admin());
