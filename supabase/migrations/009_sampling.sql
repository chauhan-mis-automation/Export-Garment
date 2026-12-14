-- =====================================================================
-- Export Garment ERP — Migration 009: Sampling & Product Development (Module 3)
-- PDF Page 4–5, Module 3:
--   • Sample request, sample type, required date, assigned developer and merchandiser
--   • Sample stages configurable: Proto, Fit, Size Set, PP, TOP and other buyer-specific stages
--   • Tech pack upload, measurement chart, construction details and reference images
--   • Pattern development, fabric/trims selection and sample material issue
--   • Sample cutting, stitching, internal QC and sample completion entry
--   • Buyer sample dispatch details, courier reference and dispatch date
--   • Buyer feedback, comments, fit corrections, revision history and resubmission
--   • Approval/rejection status with approval evidence and date
--   • Approved sample and specification locked as reference for bulk production
--   Workflow: Sample request → development → internal QC → buyer submission → feedback → revision → approval
-- PDF Page 12: "Buyer approval overdue → Merchandiser and manager alert"
-- Supabase SQL Editor mein poora paste karke "Run" karo.
-- =====================================================================

-- ---------- 1. SAMPLE STAGES (configurable) ----------
create table if not exists public.sample_stages (
  id          smallint generated always as identity primary key,
  name        text not null unique,
  sort_order  integer not null default 0,
  is_active   boolean not null default true
);
insert into public.sample_stages (name, sort_order) values
  ('Proto', 1), ('Fit', 2), ('Size Set', 3), ('PP', 4), ('TOP', 5)
on conflict (name) do nothing;

-- ---------- 2. SAMPLES (request + spec) ----------
create table if not exists public.samples (
  id                    uuid primary key default gen_random_uuid(),
  sample_no             text unique,                                   -- SMP-2026-0001 (trigger)
  stage_id              smallint not null references public.sample_stages(id),
  buyer_id              uuid not null references public.buyers(id),
  order_id              uuid references public.orders(id) on delete set null,
  order_style_id        uuid references public.order_styles(id) on delete set null,
  enquiry_id            uuid references public.enquiries(id) on delete set null,
  style_ref             text not null,                                 -- style / product description
  quantity              integer,                                       -- kitne pcs ka sample
  size_color            text,                                          -- e.g. "Size M, Black"
  required_date         date,
  developer_id          uuid references public.profiles(id),
  merchandiser_id       uuid references public.profiles(id),
  construction_details  text,
  measurements          jsonb not null default '{"sizes": [], "rows": []}'::jsonb,
  feedback_days         integer not null default 7,                    -- dispatch ke kitne din baad "overdue"
  status                text not null default 'requested',
  revision_no           integer not null default 1,
  approved_at           date,
  approval_note         text,
  created_by            uuid references public.profiles(id) default auth.uid(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint samples_status_chk check (status in ('requested','development','ready','dispatched','revision','approved','rejected','cancelled')),
  constraint samples_qty_chk check (quantity is null or quantity > 0),
  constraint samples_days_chk check (feedback_days between 1 and 90)
);
create index if not exists samples_order_idx  on public.samples (order_id);
create index if not exists samples_status_idx on public.samples (status);
create index if not exists samples_dev_idx    on public.samples (developer_id);

-- ---------- 3. ROUNDS (har submission = ek revision) ----------
create table if not exists public.sample_rounds (
  id                    uuid primary key default gen_random_uuid(),
  sample_id             uuid not null references public.samples(id) on delete cascade,
  revision_no           integer not null,
  pattern_at            timestamptz,
  materials_at          timestamptz,     -- fabric / trims selection
  material_issue_at     timestamptz,
  cutting_at            timestamptz,
  stitching_at          timestamptz,
  qc_result             text,            -- pass / fail
  qc_comments           text,
  qc_at                 timestamptz,
  completed_at          timestamptz,
  courier               text,
  tracking_no           text,
  dispatch_date         date,
  feedback_due_date     date,
  overdue_alerted_at    timestamptz,
  buyer_comments        text,
  fit_corrections       text,
  result                text,            -- approved / rejected / revise
  result_date           date,
  created_at            timestamptz not null default now(),
  constraint sample_rounds_rev_key unique (sample_id, revision_no),
  constraint sample_rounds_qc_chk check (qc_result is null or qc_result in ('pass','fail')),
  constraint sample_rounds_result_chk check (result is null or result in ('approved','rejected','revise'))
);

-- ---------- 4. FILES (tech pack, measurement, photos, approval evidence) ----------
create table if not exists public.sample_files (
  id           uuid primary key default gen_random_uuid(),
  sample_id    uuid not null references public.samples(id) on delete cascade,
  revision_no  integer,
  category     text not null default 'other',
  file_name    text not null,
  file_path    text not null unique,
  mime_type    text,
  size_bytes   bigint,
  uploaded_by  uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now(),
  constraint sample_files_category_chk check (category in ('tech_pack','measurement_chart','reference_image','sample_photo','approval_evidence','buyer_comments','other'))
);
create index if not exists sample_files_sample_idx on public.sample_files (sample_id);

-- ---------- 5. HISTORY ----------
create table if not exists public.sample_events (
  id           bigint generated always as identity primary key,
  sample_id    uuid not null references public.samples(id) on delete cascade,
  revision_no  integer,
  event        text not null,
  note         text,
  created_by   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists sample_events_sample_idx on public.sample_events (sample_id, created_at);

-- ---------- 6. TRIGGERS ----------
create or replace function public.samples_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.sample_no := public.next_doc_no('sample', 'SMP');
    new.status := 'requested';
    new.revision_no := 1;
  else
    new.sample_no := old.sample_no;
    if coalesce(current_setting('app.sample_workflow', true), '') <> 'on' then
      if old.status in ('approved','rejected','cancelled') then
        raise exception 'This sample is % and locked. Create a new sample request instead.', old.status;
      end if;
      new.status := old.status; new.revision_no := old.revision_no;
      new.approved_at := old.approved_at; new.approval_note := old.approval_note;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists samples_before_write on public.samples;
create trigger samples_before_write before insert or update on public.samples
  for each row execute function public.samples_before_write();

drop trigger if exists samples_set_updated_at on public.samples;
create trigger samples_set_updated_at before update on public.samples
  for each row execute function public.set_updated_at();

-- Naya sample: Round 1 + developer ko notification
create or replace function public.samples_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_stage text;
begin
  select name into v_stage from public.sample_stages where id = new.stage_id;
  insert into public.sample_rounds (sample_id, revision_no) values (new.id, 1);
  insert into public.sample_events (sample_id, revision_no, event) values (new.id, 1, 'requested');
  perform public.notify_user(new.developer_id, 'New ' || v_stage || ' sample: ' || new.sample_no,
    new.style_ref || coalesce(' · needed by ' || to_char(new.required_date, 'DD Mon YYYY'), ''), '/sampling/' || new.id);
  return null;
end $$;
drop trigger if exists samples_after_insert on public.samples;
create trigger samples_after_insert after insert on public.samples
  for each row execute function public.samples_after_insert();

-- ---------- 7. SAVE (request + spec) ----------
create or replace function public.save_sample(p_id uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id     uuid := p_id;
  v_buyer  uuid;
begin
  if not public.has_any_role(array['super_admin','director','merchandiser','sampling_team']) then
    raise exception 'You do not have permission to do this';
  end if;
  if coalesce(trim(p->>'style_ref'), '') = '' then raise exception 'Style / product description is required'; end if;
  if nullif(p->>'stage_id', '') is null then raise exception 'Select the sample type'; end if;

  v_buyer := nullif(p->>'buyer_id', '')::uuid;
  if nullif(p->>'order_id', '') is not null then
    select buyer_id into v_buyer from public.orders where id = (p->>'order_id')::uuid;
  elsif v_buyer is null and nullif(p->>'enquiry_id', '') is not null then
    select buyer_id into v_buyer from public.enquiries where id = (p->>'enquiry_id')::uuid;
  end if;
  if v_buyer is null then raise exception 'Select a buyer, order or enquiry'; end if;

  if v_id is null then
    insert into public.samples (stage_id, buyer_id, order_id, order_style_id, enquiry_id, style_ref, quantity, size_color,
                                required_date, developer_id, merchandiser_id, construction_details, measurements, feedback_days)
    values ((p->>'stage_id')::smallint, v_buyer, nullif(p->>'order_id','')::uuid, nullif(p->>'order_style_id','')::uuid,
            nullif(p->>'enquiry_id','')::uuid, trim(p->>'style_ref'), nullif(p->>'quantity','')::int, nullif(trim(p->>'size_color'),''),
            nullif(p->>'required_date','')::date, nullif(p->>'developer_id','')::uuid, nullif(p->>'merchandiser_id','')::uuid,
            nullif(trim(p->>'construction_details'),''), coalesce(p->'measurements', '{"sizes":[],"rows":[]}'::jsonb),
            coalesce(nullif(p->>'feedback_days','')::int, 7))
    returning id into v_id;
  else
    update public.samples set
      stage_id = (p->>'stage_id')::smallint, buyer_id = v_buyer,
      order_id = nullif(p->>'order_id','')::uuid, order_style_id = nullif(p->>'order_style_id','')::uuid,
      enquiry_id = nullif(p->>'enquiry_id','')::uuid, style_ref = trim(p->>'style_ref'),
      quantity = nullif(p->>'quantity','')::int, size_color = nullif(trim(p->>'size_color'),''),
      required_date = nullif(p->>'required_date','')::date,
      developer_id = nullif(p->>'developer_id','')::uuid, merchandiser_id = nullif(p->>'merchandiser_id','')::uuid,
      construction_details = nullif(trim(p->>'construction_details'),''),
      measurements = coalesce(p->'measurements', measurements),
      feedback_days = coalesce(nullif(p->>'feedback_days','')::int, feedback_days)
    where id = v_id;
    if not found then raise exception 'Sample not found'; end if;
  end if;
  return v_id;
end $$;
revoke all on function public.save_sample(uuid, jsonb) from public, anon;
grant execute on function public.save_sample(uuid, jsonb) to authenticated;

-- ---------- 8. WORKFLOW ----------
-- dev_step  {step: pattern|materials|issue|cutting|stitching, done: bool}   (Sampling Team bhi)
-- qc        {result: pass|fail, comments}                                    (Sampling Team bhi)
-- dispatch  {courier, tracking_no, dispatch_date}                            (Merchandiser)
-- feedback  {result: approved|rejected|revise, buyer_comments, fit_corrections, result_date}
-- resubmit  {note}  — revision ke baad naya round (Rev 2, 3…)
-- cancel    {note}
create or replace function public.sample_action(p_id uuid, p_action text, p jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s       public.samples;
  r       public.sample_rounds;
  v_role  text := public.current_role_code();
  v_dev   boolean := v_role in ('super_admin','director','merchandiser','sampling_team');
  v_merch boolean := v_role in ('super_admin','director','merchandiser');
  v_step  text;
  v_on    boolean;
  v_stage text;
begin
  select * into s from public.samples where id = p_id for update;
  if not found then raise exception 'Sample not found'; end if;
  if s.status in ('approved','rejected','cancelled') then raise exception 'This sample is closed (%).', s.status; end if;
  select * into r from public.sample_rounds where sample_id = p_id and revision_no = s.revision_no for update;
  select name into v_stage from public.sample_stages where id = s.stage_id;

  perform set_config('app.sample_workflow', 'on', true);

  if p_action = 'dev_step' then
    if not v_dev then raise exception 'You do not have permission to do this'; end if;
    if s.status not in ('requested','development') then raise exception 'Development steps can be updated only before internal QC passes'; end if;
    v_step := p->>'step';
    v_on := coalesce((p->>'done')::boolean, true);
    if v_step = 'pattern' then update public.sample_rounds set pattern_at = case when v_on then now() end where id = r.id;
    elsif v_step = 'materials' then update public.sample_rounds set materials_at = case when v_on then now() end where id = r.id;
    elsif v_step = 'issue' then update public.sample_rounds set material_issue_at = case when v_on then now() end where id = r.id;
    elsif v_step = 'cutting' then update public.sample_rounds set cutting_at = case when v_on then now() end where id = r.id;
    elsif v_step = 'stitching' then update public.sample_rounds set stitching_at = case when v_on then now() end where id = r.id;
    else raise exception 'Unknown step'; end if;
    update public.samples set status = 'development' where id = p_id and status = 'requested';
    insert into public.sample_events (sample_id, revision_no, event, note)
    values (p_id, s.revision_no, case when v_on then 'step_done' else 'step_undone' end, v_step);

  elsif p_action = 'qc' then
    if not v_dev then raise exception 'You do not have permission to do this'; end if;
    if s.status not in ('requested','development') then raise exception 'Internal QC is already done for this revision'; end if;
    if r.cutting_at is null or r.stitching_at is null then raise exception 'Complete cutting and stitching before internal QC'; end if;
    if p->>'result' not in ('pass','fail') then raise exception 'Select QC result'; end if;
    if p->>'result' = 'fail' and coalesce(trim(p->>'comments'), '') = '' then raise exception 'Write the QC issues found'; end if;
    update public.sample_rounds set qc_result = p->>'result', qc_comments = nullif(trim(p->>'comments'), ''), qc_at = now(),
      completed_at = case when p->>'result' = 'pass' then now() end,
      stitching_at = case when p->>'result' = 'fail' then null else stitching_at end   -- fail = rework
    where id = r.id;
    if p->>'result' = 'pass' then
      update public.samples set status = 'ready' where id = p_id;
      perform public.notify_user(s.merchandiser_id, v_stage || ' sample ' || s.sample_no || ' ready to dispatch',
        'Internal QC passed (Rev ' || s.revision_no || ').', '/sampling/' || p_id);
    else
      update public.samples set status = 'development' where id = p_id;
    end if;
    insert into public.sample_events (sample_id, revision_no, event, note)
    values (p_id, s.revision_no, 'qc_' || (p->>'result'), nullif(trim(p->>'comments'), ''));

  elsif p_action = 'dispatch' then
    if not v_merch then raise exception 'Only a Merchandiser, Director or Super Admin can dispatch samples'; end if;
    if s.status <> 'ready' then raise exception 'Sample must pass internal QC before dispatch'; end if;
    if coalesce(trim(p->>'courier'), '') = '' then raise exception 'Enter the courier name'; end if;
    update public.sample_rounds set courier = trim(p->>'courier'), tracking_no = nullif(trim(p->>'tracking_no'), ''),
      dispatch_date = coalesce(nullif(p->>'dispatch_date', '')::date, current_date),
      feedback_due_date = coalesce(nullif(p->>'dispatch_date', '')::date, current_date) + s.feedback_days
    where id = r.id;
    update public.samples set status = 'dispatched' where id = p_id;
    insert into public.sample_events (sample_id, revision_no, event, note)
    values (p_id, s.revision_no, 'dispatched', trim(p->>'courier') || coalesce(' · ' || nullif(trim(p->>'tracking_no'), ''), ''));

  elsif p_action = 'feedback' then
    if not v_merch then raise exception 'Only a Merchandiser, Director or Super Admin can record buyer feedback'; end if;
    if s.status <> 'dispatched' then raise exception 'Buyer feedback can be recorded only after dispatch'; end if;
    if p->>'result' not in ('approved','rejected','revise') then raise exception 'Select the buyer decision'; end if;
    if p->>'result' <> 'approved' and coalesce(trim(p->>'buyer_comments'), '') = '' and coalesce(trim(p->>'fit_corrections'), '') = '' then
      raise exception 'Write the buyer comments or fit corrections';
    end if;
    update public.sample_rounds set result = p->>'result', buyer_comments = nullif(trim(p->>'buyer_comments'), ''),
      fit_corrections = nullif(trim(p->>'fit_corrections'), ''),
      result_date = coalesce(nullif(p->>'result_date', '')::date, current_date)
    where id = r.id;
    update public.samples set
      status = case p->>'result' when 'approved' then 'approved' when 'rejected' then 'rejected' else 'revision' end,
      approved_at = case when p->>'result' = 'approved' then coalesce(nullif(p->>'result_date', '')::date, current_date) end,
      approval_note = case when p->>'result' in ('approved','rejected') then nullif(trim(p->>'buyer_comments'), '') end
    where id = p_id;
    insert into public.sample_events (sample_id, revision_no, event, note)
    values (p_id, s.revision_no, 'buyer_' || (p->>'result'),
            nullif(concat_ws(' · ', nullif(trim(p->>'buyer_comments'), ''), nullif(trim(p->>'fit_corrections'), '')), ''));
    perform public.notify_user(s.developer_id,
      v_stage || ' sample ' || s.sample_no || ': ' || case p->>'result' when 'approved' then 'approved by buyer'
        when 'rejected' then 'rejected by buyer' else 'buyer wants changes' end,
      nullif(concat_ws(' · ', nullif(trim(p->>'buyer_comments'), ''), nullif(trim(p->>'fit_corrections'), '')), ''),
      '/sampling/' || p_id);

  elsif p_action = 'resubmit' then
    if not v_merch then raise exception 'You do not have permission to do this'; end if;
    if s.status <> 'revision' then raise exception 'A new revision can be started only after the buyer asks for changes'; end if;
    insert into public.sample_rounds (sample_id, revision_no) values (p_id, s.revision_no + 1);
    update public.samples set status = 'development', revision_no = s.revision_no + 1 where id = p_id;
    insert into public.sample_events (sample_id, revision_no, event, note)
    values (p_id, s.revision_no + 1, 'resubmission', nullif(trim(p->>'note'), ''));
    perform public.notify_user(s.developer_id, 'Rework: ' || v_stage || ' sample ' || s.sample_no || ' Rev ' || (s.revision_no + 1),
      coalesce(nullif(trim(r.fit_corrections), ''), nullif(trim(r.buyer_comments), ''), 'Buyer asked for changes'), '/sampling/' || p_id);

  elsif p_action = 'cancel' then
    if not v_merch then raise exception 'You do not have permission to do this'; end if;
    if coalesce(trim(p->>'note'), '') = '' then raise exception 'Write why the sample is cancelled'; end if;
    update public.samples set status = 'cancelled' where id = p_id;
    insert into public.sample_events (sample_id, revision_no, event, note) values (p_id, s.revision_no, 'cancelled', trim(p->>'note'));

  else
    raise exception 'Unknown action';
  end if;

  perform set_config('app.sample_workflow', 'off', true);
end $$;
revoke all on function public.sample_action(uuid, text, jsonb) from public, anon;
grant execute on function public.sample_action(uuid, text, jsonb) to authenticated;

-- ---------- 9. BUYER APPROVAL OVERDUE ALERT (PDF p.12) ----------
-- Dispatch ke baad feedback_days nikal gaye aur buyer ka jawab nahi → merchandiser + managers ko 🔔
create or replace function public.notify_overdue_samples()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  x record;
  n integer := 0;
begin
  for x in
    select s.id, s.sample_no, s.style_ref, s.merchandiser_id, r.id as round_id, r.feedback_due_date, st.name as stage
      from public.samples s
      join public.sample_rounds r on r.sample_id = s.id and r.revision_no = s.revision_no
      join public.sample_stages st on st.id = s.stage_id
     where s.status = 'dispatched' and r.feedback_due_date < current_date and r.overdue_alerted_at is null
  loop
    insert into public.notifications (user_id, title, body, link)
    select p.id, 'Buyer approval overdue: ' || x.sample_no,
           x.stage || ' sample · ' || x.style_ref || ' · due ' || to_char(x.feedback_due_date, 'DD Mon'),
           '/sampling/' || x.id
      from public.profiles p join public.roles ro on ro.id = p.role_id
     where p.is_active and (p.id = x.merchandiser_id or ro.code in ('director','super_admin'));
    update public.sample_rounds set overdue_alerted_at = now() where id = x.round_id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.notify_overdue_samples() from public, anon, authenticated;

-- Roz subah 9:00 IST (03:30 UTC) chalane ki koshish — pg_cron na ho to app khulne par bhi chalega (neeche wala RPC)
do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.unschedule(jobid) from cron.job where jobname = 'sample-overdue-alerts';
  perform cron.schedule('sample-overdue-alerts', '30 3 * * *', 'select public.notify_overdue_samples()');
exception when others then
  raise notice 'pg_cron not available (%). Overdue alerts will run when users open the app.', sqlerrm;
end $$;

-- App khulne par bhi check (din mein ek baar kaafi hai, duplicate alert nahi jaata)
create or replace function public.run_overdue_checks()
returns integer language sql security definer set search_path = '' as $$
  select public.notify_overdue_samples();
$$;
revoke all on function public.run_overdue_checks() from public, anon;
grant execute on function public.run_overdue_checks() to authenticated;

-- ---------- 10. RLS ----------
-- Dekh sakte hain: Super Admin, Director, Sales Manager, Merchandiser, Sampling Team
-- Banana/edit: Super Admin, Director, Merchandiser, Sampling Team (save_sample function se)
-- Stages manage: sirf Super Admin
alter table public.sample_stages enable row level security;
alter table public.samples       enable row level security;
alter table public.sample_rounds enable row level security;
alter table public.sample_files  enable row level security;
alter table public.sample_events enable row level security;

drop policy if exists sample_stages_select on public.sample_stages;
create policy sample_stages_select on public.sample_stages for select to authenticated using (true);
drop policy if exists sample_stages_admin on public.sample_stages;
create policy sample_stages_admin on public.sample_stages for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

do $$
declare t text;
begin
  foreach t in array array['samples','sample_rounds','sample_files','sample_events'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format($p$create policy %I on public.%I for select to authenticated
      using (public.has_any_role(array['super_admin','director','sales_manager','merchandiser','sampling_team']))$p$, t || '_select', t);
  end loop;
end $$;

drop policy if exists sample_files_insert on public.sample_files;
create policy sample_files_insert on public.sample_files for insert to authenticated
  with check (public.has_any_role(array['super_admin','director','merchandiser','sampling_team']));
drop policy if exists sample_files_delete on public.sample_files;
create policy sample_files_delete on public.sample_files for delete to authenticated
  using (public.has_any_role(array['super_admin','director','merchandiser','sampling_team'])
         and not exists (select 1 from public.samples s where s.id = sample_id and s.status = 'approved'));

-- ---------- 11. STORAGE: sample-files ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('sample-files', 'sample-files', false, 20971520)
on conflict (id) do nothing;

drop policy if exists sample_files_obj_select on storage.objects;
create policy sample_files_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'sample-files' and public.has_any_role(array['super_admin','director','sales_manager','merchandiser','sampling_team']));
drop policy if exists sample_files_obj_insert on storage.objects;
create policy sample_files_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'sample-files' and public.has_any_role(array['super_admin','director','merchandiser','sampling_team']));
drop policy if exists sample_files_obj_delete on storage.objects;
create policy sample_files_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'sample-files' and public.has_any_role(array['super_admin','director','merchandiser','sampling_team']));
