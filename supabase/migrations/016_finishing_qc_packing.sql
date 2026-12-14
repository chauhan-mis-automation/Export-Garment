-- =====================================================================
-- Export Garment ERP — Migration 016: Finishing (Module 11) + QA/QC (Module 12) + Finished Goods & Packing (Module 13)
-- PDF Page 7, Module 11 – Finishing & Final Processing:
--   • Sewing received quantity and batch reference • Thread trimming, washing (if applicable), ironing and pressing
--   • Measurement, appearance and workmanship checks • Folding, tagging, ticketing and polybag packing
--   • Finishing output, pending WIP, rework and rejection • Stage-wise handover and supervisor approval
--   • Finished goods transfer to warehouse
--   Workflow: Sewing received → finishing process → in-process check → final finishing QC → finished goods inward
-- PDF Page 8, Module 12 – QA/QC Management:
--   • Fabric inspection: defects, shade, GSM, width and buyer-specific criteria • Incoming trims/accessories inspection
--   • Cutting QC • Inline sewing QC and end-line inspection • Finishing QC • Final inspection and buyer-required AQL sampling configuration
--   • Defect master, severity, defect location, photos and quantity • Rework, repair, rejection and concession/approval workflow
--   • CAPA with owner and due date • Inspection report, defect trend and supplier/operator/style analysis
--   Workflow: AQL level, sample size, accept/reject buyer ke approved standard ke mutabik configurable — fixed values assume nahi
-- PDF Page 8, Module 13 – Finished Goods & Packing:
--   • FG inward after approved QC • Order/style/color/size-wise FG stock • Buyer packing instructions and packing ratio
--   • Carton number and barcode/QR • Carton-wise SKU, size breakdown and quantity • Net/gross weight, carton dimensions and marks
--   • Carton allocation to shipment and partial shipment handling (allocation → Module 14, migration 017)
--   • Packed vs pending quantity and carton reconciliation • Packing list generation and print/export
--   Illustration: 10,000 pcs / 40 per carton = 250 cartons
-- PDF Module 17: QC reports, rework evidence, packing list, shipment documents → "ops-files" (Documents page mein dikhte hain)
-- Pehle 001–015 chal chuke hone chahiye. Dobara chalana safe hai.
-- =====================================================================

-- =====================================================================
-- PART A — OPERATIONS FILES (QC photos / reports, packing, shipment docs) → Module 17 Documents
-- =====================================================================
create table if not exists public.ops_files (
  id               uuid primary key default gen_random_uuid(),
  entity_type      text not null,                 -- inspection / capa / finishing / fg / packing / shipment / invoice / other
  entity_id        uuid not null,
  entity_ref       text,                          -- QCI-2026-0001 etc.
  order_id         uuid references public.orders(id) on delete set null,
  category         text not null default 'other',
  file_name        text not null,
  file_path        text not null unique,
  mime_type        text,
  size_bytes       bigint,
  version_no       integer not null default 1,
  previous_id      uuid references public.ops_files(id) on delete set null,
  approval_status  text,
  approved_by      uuid references public.profiles(id),
  approved_at      timestamptz,
  remarks          text,
  uploaded_by      uuid references public.profiles(id) default auth.uid(),
  created_at       timestamptz not null default now(),
  constraint ops_files_approval_chk check (approval_status is null or approval_status in ('pending','approved','rejected'))
);
create index if not exists ops_files_entity_idx on public.ops_files (entity_type, entity_id);
drop trigger if exists ops_files_version on public.ops_files;
create trigger ops_files_version before insert on public.ops_files for each row execute function public.document_version_before_insert();

insert into storage.buckets (id, name, public, file_size_limit)
values ('ops-files', 'ops-files', false, 20971520)
on conflict (id) do nothing;

alter table public.ops_files enable row level security;
drop policy if exists ops_files_select on public.ops_files;
create policy ops_files_select on public.ops_files for select to authenticated
  using (public.has_any_role(array['super_admin','director','merchandiser','qc_manager','production_manager','ppc_manager','cutting_supervisor','packing_team','store_manager','purchase_manager','export_manager','accounts_manager']));
drop policy if exists ops_files_insert on public.ops_files;
create policy ops_files_insert on public.ops_files for insert to authenticated
  with check (public.has_any_role(array['super_admin','director','merchandiser','qc_manager','production_manager','cutting_supervisor','packing_team','store_manager','purchase_manager','export_manager','accounts_manager']));
drop policy if exists ops_files_delete on public.ops_files;
create policy ops_files_delete on public.ops_files for delete to authenticated
  using (uploaded_by = auth.uid() or public.has_any_role(array['super_admin','director']));

drop policy if exists ops_files_obj_select on storage.objects;
create policy ops_files_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'ops-files' and public.has_any_role(array['super_admin','director','merchandiser','qc_manager','production_manager','ppc_manager','cutting_supervisor','packing_team','store_manager','purchase_manager','export_manager','accounts_manager']));
drop policy if exists ops_files_obj_insert on storage.objects;
create policy ops_files_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'ops-files' and public.has_any_role(array['super_admin','director','merchandiser','qc_manager','production_manager','cutting_supervisor','packing_team','store_manager','purchase_manager','export_manager','accounts_manager']));
drop policy if exists ops_files_obj_delete on storage.objects;
create policy ops_files_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'ops-files' and public.has_any_role(array['super_admin','director','merchandiser','qc_manager','production_manager','cutting_supervisor','packing_team','store_manager','purchase_manager','export_manager','accounts_manager']));

-- Documents view (Module 17) — 4th source "ops"; entity_type / entity_id / entity_ref columns end mein
create or replace view public.documents_v with (security_invoker = true) as
  select 'enquiry'::text as source, a.id, 'enquiry-files'::text as bucket, a.file_path, a.file_name, a.category, a.mime_type, a.size_bytes,
         a.version_no, a.previous_id, a.approval_status, a.approved_at, a.remarks, a.created_at, a.uploaded_by,
         e.buyer_id, e.id as enquiry_id, e.enquiry_no, null::uuid as order_id, null::text as order_no, null::uuid as sample_id, null::text as sample_no,
         null::text as style_no,
         not exists (select 1 from public.enquiry_attachments n where n.previous_id = a.id) as is_latest,
         null::text as entity_type, null::uuid as entity_id, null::text as entity_ref
    from public.enquiry_attachments a join public.enquiries e on e.id = a.enquiry_id
  union all
  select 'order', d.id, 'order-files', d.file_path, d.file_name, d.category, d.mime_type, d.size_bytes,
         d.version_no, d.previous_id, d.approval_status, d.approved_at, d.remarks, d.created_at, d.uploaded_by,
         o.buyer_id, o.enquiry_id, null, o.id, o.order_no, null, null,
         null,
         not exists (select 1 from public.order_documents n where n.previous_id = d.id),
         null, null, null
    from public.order_documents d join public.orders o on o.id = d.order_id
  union all
  select 'sample', f.id, 'sample-files', f.file_path, f.file_name, f.category, f.mime_type, f.size_bytes,
         f.version_no, f.previous_id, f.approval_status, f.approved_at, f.remarks, f.created_at, f.uploaded_by,
         s.buyer_id, s.enquiry_id, null, s.order_id, o.order_no, s.id, s.sample_no,
         st.style_no,
         not exists (select 1 from public.sample_files n where n.previous_id = f.id),
         null, null, null
    from public.sample_files f join public.samples s on s.id = f.sample_id
    left join public.orders o on o.id = s.order_id
    left join public.order_styles st on st.id = s.order_style_id
  union all
  select 'ops', x.id, 'ops-files', x.file_path, x.file_name, x.category, x.mime_type, x.size_bytes,
         x.version_no, x.previous_id, x.approval_status, x.approved_at, x.remarks, x.created_at, x.uploaded_by,
         o.buyer_id, null, null, x.order_id, o.order_no, null, null,
         null,
         not exists (select 1 from public.ops_files n where n.previous_id = x.id),
         x.entity_type, x.entity_id, x.entity_ref
    from public.ops_files x left join public.orders o on o.id = x.order_id;
grant select on public.documents_v to authenticated;

create or replace function public.set_document_approval(p_source text, p_id uuid, p_status text, p_remarks text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_table text := case p_source when 'enquiry' then 'enquiry_attachments' when 'order' then 'order_documents' when 'sample' then 'sample_files' when 'ops' then 'ops_files' end;
  n integer;
begin
  if v_table is null then raise exception 'Unknown document source'; end if;
  if not public.has_any_role(case when p_source = 'ops' then array['super_admin','director','qc_manager','export_manager','production_manager','merchandiser']
                                  else array['super_admin','director','sales_manager','merchandiser'] end) then
    raise exception 'You do not have permission to do this';
  end if;
  if p_status is not null and p_status not in ('pending','approved','rejected') then raise exception 'Unknown status'; end if;
  execute format('update public.%I set approval_status = $1, approved_by = case when $1 in (''approved'',''rejected'') then auth.uid() end,
                  approved_at = case when $1 in (''approved'',''rejected'') then now() end, remarks = coalesce(nullif(trim($2), ''''), remarks) where id = $3', v_table)
    using p_status, p_remarks, p_id;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Document not found'; end if;
end $$;
revoke all on function public.set_document_approval(text, uuid, text, text) from public, anon;
grant execute on function public.set_document_approval(text, uuid, text, text) to authenticated;

-- =====================================================================
-- PART B — QA/QC MASTERS: defects, AQL plans (configurable)
-- =====================================================================
create table if not exists public.defect_master (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  category    text not null default 'sewing',     -- fabric / trims / cutting / sewing / finishing / packing / measurement
  severity    text not null default 'major',      -- critical / major / minor
  is_active   boolean not null default true,
  constraint defect_master_cat_chk check (category in ('fabric','trims','cutting','sewing','finishing','packing','measurement','other')),
  constraint defect_master_sev_chk check (severity in ('critical','major','minor'))
);
insert into public.defect_master (code, name, category, severity) values
  ('FB-HOLE','Hole','fabric','major'), ('FB-SLUB','Slub / thick yarn','fabric','minor'), ('FB-STAIN','Stain / oil mark','fabric','major'),
  ('FB-SHADE','Shade variation','fabric','major'), ('FB-BOW','Bowing / skewing','fabric','minor'), ('FB-GSM','GSM out of tolerance','fabric','major'),
  ('FB-WIDTH','Width short','fabric','major'), ('TR-WRONG','Wrong trim / colour','trims','major'), ('TR-BROKEN','Broken button / zip','trims','major'),
  ('TR-PRINT','Label print error','trims','minor'), ('CT-NOTCH','Notch missing','cutting','minor'), ('CT-SIZE','Panel size wrong','cutting','major'),
  ('SW-SKIP','Skip stitch','sewing','major'), ('SW-BROKEN','Broken stitch','sewing','major'), ('SW-UNEVEN','Uneven stitch / SPI','sewing','minor'),
  ('SW-PUCKER','Puckering','sewing','minor'), ('SW-OPEN','Open seam','sewing','critical'), ('SW-RAW','Raw edge','sewing','major'),
  ('SW-PLEAT','Pleat / tuck','sewing','minor'), ('SW-COLLAR','Collar uneven','sewing','major'), ('FN-THREAD','Untrimmed thread','finishing','minor'),
  ('FN-STAIN','Stain / dirt mark','finishing','major'), ('FN-PRESS','Poor pressing / shine mark','finishing','minor'), ('FN-NEEDLE','Broken needle / metal','finishing','critical'),
  ('MS-OUT','Measurement out of tolerance','measurement','major'), ('PK-LABEL','Wrong size / care label','packing','critical'), ('PK-POLY','Polybag / sticker missing','packing','minor'),
  ('PK-CARTON','Carton marking wrong','packing','major'), ('PK-COUNT','Wrong quantity in carton','packing','major')
on conflict (code) do nothing;

create table if not exists public.aql_plans (
  id                uuid primary key default gen_random_uuid(),
  name              text not null unique,
  buyer_id          uuid references public.buyers(id) on delete set null,
  inspection_level  text not null default 'II',
  aql_critical      numeric(5,2) not null default 0,
  aql_major         numeric(5,2) not null default 2.5,
  aql_minor         numeric(5,2) not null default 4.0,
  notes             text,
  is_default        boolean not null default false,
  is_active         boolean not null default true,
  created_at        timestamptz not null default now()
);
create table if not exists public.aql_plan_rows (
  plan_id          uuid not null references public.aql_plans(id) on delete cascade,
  lot_min          integer not null,
  lot_max          integer not null,
  sample_size      integer not null,
  critical_accept  integer not null default 0,
  major_accept     integer not null default 0,
  minor_accept     integer not null default 0,
  primary key (plan_id, lot_min),
  constraint aql_plan_rows_chk check (lot_max >= lot_min and sample_size > 0)
);

-- Example plan (badal / naya bana sakte hain — PDF: fixed universal values assume nahi)
do $$
declare v uuid;
begin
  insert into public.aql_plans (name, inspection_level, aql_critical, aql_major, aql_minor, notes, is_default)
  values ('Standard — Level II, AQL 2.5 major / 4.0 minor', 'II', 0, 2.5, 4.0,
          'Example from ISO 2859-1 single sampling, normal inspection. Check against each buyer''s quality manual before use.', true)
  on conflict (name) do nothing returning id into v;
  if v is not null then
    insert into public.aql_plan_rows (plan_id, lot_min, lot_max, sample_size, critical_accept, major_accept, minor_accept) values
      (v, 2, 8, 2, 0, 0, 0), (v, 9, 15, 3, 0, 0, 0), (v, 16, 25, 5, 0, 0, 0), (v, 26, 50, 8, 0, 0, 1), (v, 51, 90, 13, 0, 1, 1),
      (v, 91, 150, 20, 0, 1, 2), (v, 151, 280, 32, 0, 2, 3), (v, 281, 500, 50, 0, 3, 5), (v, 501, 1200, 80, 0, 5, 7),
      (v, 1201, 3200, 125, 0, 7, 10), (v, 3201, 10000, 200, 0, 10, 14), (v, 10001, 35000, 315, 0, 14, 21), (v, 35001, 150000, 500, 0, 21, 21);
  end if;
end $$;


create or replace function public.aql_sample(p_plan uuid, p_lot integer)
returns table (sample_size integer, critical_accept integer, major_accept integer, minor_accept integer)
language sql stable security definer set search_path = '' as $$
  select least(r.sample_size, p_lot), r.critical_accept, r.major_accept, r.minor_accept
    from public.aql_plan_rows r where r.plan_id = p_plan and p_lot between r.lot_min and r.lot_max
   limit 1;
$$;
grant execute on function public.aql_sample(uuid, integer) to authenticated;

-- =====================================================================
-- PART C — INSPECTIONS (all QC checkpoints), defects, disposition / concession, CAPA
-- =====================================================================
create table if not exists public.inspections (
  id               uuid primary key default gen_random_uuid(),
  inspection_no    text unique,
  insp_type        text not null,                 -- fabric / trims / cutting / inline / endline / finishing / final
  insp_date        date not null default current_date,
  order_id         uuid references public.orders(id) on delete set null,
  order_style_id   uuid references public.order_styles(id) on delete set null,
  color            text,
  batch_id         uuid references public.stock_batches(id) on delete set null,   -- fabric / trims roll / lot
  item_id          uuid references public.items(id) on delete set null,
  vendor_id        uuid references public.vendors(id) on delete set null,
  grn_id           uuid references public.grns(id) on delete set null,
  cut_order_id     uuid references public.cut_orders(id) on delete set null,
  line_id          uuid references public.production_lines(id) on delete set null,
  operator_name    text,
  operation        text,
  aql_plan_id      uuid references public.aql_plans(id) on delete set null,
  lot_qty          numeric(12,2) not null default 0,
  sample_size      numeric(12,2) not null default 0,
  critical_accept  integer,
  major_accept     integer,
  minor_accept     integer,
  inspected_qty    numeric(12,2) not null default 0,
  -- fabric parameters
  gsm_required     numeric(8,2),
  gsm_actual       numeric(8,2),
  width_required   text,
  width_actual     text,
  shade_result     text,                           -- ok / within band / reject
  points_per_100   numeric(8,2),                   -- 4-point system: points / 100 sq yd
  measurement_ok   boolean,
  buyer_criteria   text,
  result           text,                           -- pass / fail / hold
  status           text not null default 'draft',  -- draft / submitted
  disposition      text,                           -- accept / rework / repair / reject / concession
  disposition_qty  numeric(12,2),
  concession_status text,                          -- pending / approved / rejected
  concession_note  text,
  concession_by    uuid references public.profiles(id),
  concession_at    timestamptz,
  remarks          text,
  inspector_id     uuid references public.profiles(id) default auth.uid(),
  submitted_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint inspections_type_chk check (insp_type in ('fabric','trims','cutting','inline','endline','finishing','final')),
  constraint inspections_result_chk check (result is null or result in ('pass','fail','hold')),
  constraint inspections_status_chk check (status in ('draft','submitted')),
  constraint inspections_disp_chk check (disposition is null or disposition in ('accept','rework','repair','reject','concession')),
  constraint inspections_conc_chk check (concession_status is null or concession_status in ('pending','approved','rejected'))
);
create index if not exists inspections_type_idx on public.inspections (insp_type, insp_date desc);
create index if not exists inspections_order_idx on public.inspections (order_id);

create table if not exists public.inspection_defects (
  id             uuid primary key default gen_random_uuid(),
  inspection_id  uuid not null references public.inspections(id) on delete cascade,
  defect_id      uuid references public.defect_master(id) on delete set null,
  defect_name    text not null,
  severity       text not null default 'major',
  location       text,                            -- e.g. front, collar, left sleeve / roll metre
  qty            integer not null default 1,
  points         integer,                         -- fabric 4-point
  remarks        text,
  constraint inspection_defects_sev_chk check (severity in ('critical','major','minor')),
  constraint inspection_defects_qty_chk check (qty > 0)
);
create index if not exists inspection_defects_insp_idx on public.inspection_defects (inspection_id);

create table if not exists public.capas (
  id                 uuid primary key default gen_random_uuid(),
  capa_no            text unique,
  inspection_id      uuid references public.inspections(id) on delete set null,
  order_id           uuid references public.orders(id) on delete set null,
  problem            text not null,
  root_cause         text,
  corrective_action  text,
  preventive_action  text,
  owner_id           uuid references public.profiles(id),
  due_date           date,
  status             text not null default 'open',   -- open / in_progress / closed / verified
  closed_at          timestamptz,
  verified_by        uuid references public.profiles(id),
  verified_at        timestamptz,
  overdue_alerted_on date,
  created_by         uuid references public.profiles(id) default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint capas_status_chk check (status in ('open','in_progress','closed','verified'))
);

-- Save inspection (draft). p: {id?, insp_type, insp_date, order_style_id, color, batch_id, item_id, vendor_id, grn_id, cut_order_id, line_id,
--   operator_name, operation, aql_plan_id, lot_qty, sample_size?, inspected_qty, gsm_*, width_*, shade_result, points_per_100, measurement_ok,
--   buyer_criteria, remarks, defects:[{defect_id, defect_name, severity, location, qty, points, remarks}]}
create or replace function public.save_inspection(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid := nullif(p->>'id','')::uuid;
  old     public.inspections;
  v_type  text := p->>'insp_type';
  v_style public.order_styles;
  v_batch public.stock_batches;
  v_plan  uuid := nullif(p->>'aql_plan_id','')::uuid;
  v_lot   numeric := coalesce(nullif(p->>'lot_qty','')::numeric, 0);
  a_ss    integer; a_cr integer; a_mj integer; a_mn integer;
  x       jsonb;
  v_vendor uuid := nullif(p->>'vendor_id','')::uuid;
  v_item   uuid := nullif(p->>'item_id','')::uuid;
  v_grn    uuid := nullif(p->>'grn_id','')::uuid;
begin
  if not public.has_any_role(array['super_admin','director','qc_manager','production_manager','store_manager','cutting_supervisor','packing_team']) then
    raise exception 'Only QC can record inspections';
  end if;
  if v_id is not null then
    select * into old from public.inspections where id = v_id for update;
    if not found then raise exception 'Inspection not found'; end if;
    if old.status = 'submitted' then raise exception 'Inspection % is submitted and locked', old.inspection_no; end if;
    v_type := old.insp_type;
  end if;
  if v_type not in ('fabric','trims','cutting','inline','endline','finishing','final') then raise exception 'Select the inspection type'; end if;
  if nullif(p->>'order_style_id','') is not null then select * into v_style from public.order_styles where id = (p->>'order_style_id')::uuid; end if;
  if nullif(p->>'batch_id','') is not null then
    select * into v_batch from public.stock_batches where id = (p->>'batch_id')::uuid;
    v_item := coalesce(v_item, v_batch.item_id);
    v_grn := coalesce(v_grn, v_batch.grn_id);
    if v_vendor is null and v_batch.grn_id is not null then select vendor_id into v_vendor from public.grns where id = v_batch.grn_id; end if;
  end if;
  if v_type in ('finishing','final','endline','inline','cutting') and v_style.id is null then raise exception 'Select the order style'; end if;
  if v_plan is null and v_style.id is not null then
    select ap.id into v_plan from public.aql_plans ap join public.orders o on o.buyer_id = ap.buyer_id
     where o.id = v_style.order_id and ap.is_active order by ap.created_at desc limit 1;
  end if;
  if v_plan is null and v_type in ('final','finishing','endline') then select id into v_plan from public.aql_plans where is_default and is_active limit 1; end if;
  if v_plan is not null and v_lot > 0 then select sample_size, critical_accept, major_accept, minor_accept into a_ss, a_cr, a_mj, a_mn from public.aql_sample(v_plan, v_lot::int); end if;

  if v_id is null then
    insert into public.inspections (inspection_no, insp_type) values (public.next_doc_no('inspection', 'QCI'), v_type) returning id into v_id;
  end if;
  update public.inspections set
    insp_date = coalesce(nullif(p->>'insp_date','')::date, current_date),
    order_id = v_style.order_id, order_style_id = v_style.id, color = nullif(trim(p->>'color'),''),
    batch_id = v_batch.id, item_id = v_item, vendor_id = v_vendor, grn_id = v_grn,
    cut_order_id = nullif(p->>'cut_order_id','')::uuid, line_id = nullif(p->>'line_id','')::uuid,
    operator_name = nullif(trim(p->>'operator_name'),''), operation = nullif(trim(p->>'operation'),''),
    aql_plan_id = v_plan, lot_qty = v_lot,
    sample_size = coalesce(nullif(p->>'sample_size','')::numeric, a_ss, 0),
    critical_accept = a_cr, major_accept = a_mj, minor_accept = a_mn,
    inspected_qty = coalesce(nullif(p->>'inspected_qty','')::numeric, nullif(p->>'sample_size','')::numeric, a_ss, 0),
    gsm_required = nullif(p->>'gsm_required','')::numeric, gsm_actual = nullif(p->>'gsm_actual','')::numeric,
    width_required = nullif(trim(p->>'width_required'),''), width_actual = nullif(trim(p->>'width_actual'),''),
    shade_result = nullif(trim(p->>'shade_result'),''), points_per_100 = nullif(p->>'points_per_100','')::numeric,
    measurement_ok = nullif(p->>'measurement_ok','')::boolean,
    buyer_criteria = nullif(trim(p->>'buyer_criteria'),''), remarks = nullif(trim(p->>'remarks'),''), updated_at = now()
  where id = v_id;

  delete from public.inspection_defects where inspection_id = v_id;
  for x in select * from jsonb_array_elements(coalesce(p->'defects','[]'::jsonb)) loop
    if coalesce(trim(x->>'defect_name'),'') = '' and nullif(x->>'defect_id','') is null then continue; end if;
    insert into public.inspection_defects (inspection_id, defect_id, defect_name, severity, location, qty, points, remarks)
    select v_id, d.id, coalesce(nullif(trim(x->>'defect_name'),''), d.name), coalesce(nullif(x->>'severity',''), d.severity, 'major'),
           nullif(trim(x->>'location'),''), greatest(coalesce(nullif(x->>'qty','')::int, 1), 1), nullif(x->>'points','')::int, nullif(trim(x->>'remarks'),'')
      from (select 1) one left join public.defect_master d on d.id = nullif(x->>'defect_id','')::uuid;
  end loop;
  return v_id;
end $$;
revoke all on function public.save_inspection(jsonb) from public, anon;
grant execute on function public.save_inspection(jsonb) to authenticated;

-- Submit: result (AQL se automatic, ya inspector ka), batch status, T&A, alerts
-- p_result null → AQL: critical > accept ya major > accept ya minor > accept → fail
create or replace function public.submit_inspection(p_id uuid, p_result text default null, p_disposition text default null, p_disp_qty numeric default null, p_note text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  i      public.inspections;
  c      record;
  v_res  text;
  v_auto text;
  v_disp text := nullif(p_disposition,'');
begin
  if not public.has_any_role(array['super_admin','director','qc_manager','production_manager','store_manager','cutting_supervisor','packing_team']) then
    raise exception 'Only QC can submit inspections';
  end if;
  select * into i from public.inspections where id = p_id for update;
  if not found then raise exception 'Inspection not found'; end if;
  if i.status = 'submitted' then raise exception 'Already submitted'; end if;
  if i.insp_type in ('final','finishing') and not public.has_any_role(array['super_admin','director','qc_manager']) then
    raise exception 'Only the QC Manager can submit % inspection', i.insp_type;
  end if;
  select coalesce(sum(qty) filter (where severity = 'critical'), 0) as cr, coalesce(sum(qty) filter (where severity = 'major'), 0) as mj,
         coalesce(sum(qty) filter (where severity = 'minor'), 0) as mn
    into c from public.inspection_defects where inspection_id = p_id;
  if i.major_accept is not null then
    v_auto := case when c.cr > coalesce(i.critical_accept, 0) or c.mj > i.major_accept or c.mn > coalesce(i.minor_accept, 999999) then 'fail' else 'pass' end;
  end if;
  v_res := coalesce(nullif(p_result,''), v_auto);
  if v_res is null then raise exception 'Select the result (pass / fail / hold) — no AQL plan on this inspection'; end if;
  if v_res not in ('pass','fail','hold') then raise exception 'Unknown result'; end if;
  if v_auto is not null and v_res <> v_auto and coalesce(trim(p_note),'') = '' then
    raise exception 'AQL says % — write why you record %', upper(v_auto), upper(v_res);
  end if;
  if v_res = 'fail' and v_disp is null then raise exception 'Select what happens to the lot: rework / repair / reject / concession'; end if;
  if v_disp is not null and v_disp not in ('accept','rework','repair','reject','concession') then raise exception 'Unknown disposition'; end if;

  update public.inspections set status = 'submitted', result = v_res, disposition = coalesce(v_disp, case when v_res = 'pass' then 'accept' end),
         disposition_qty = p_disp_qty, concession_status = case when v_disp = 'concession' then 'pending' end,
         remarks = case when coalesce(trim(p_note),'') <> '' then concat_ws(' · ', remarks, trim(p_note)) else remarks end,
         submitted_at = now(), updated_at = now()
   where id = p_id;

  -- Fabric / trims lot: pass → available, fail → QC hold (Store / Purchase decide return)
  if i.batch_id is not null and i.insp_type in ('fabric','trims') then
    update public.stock_batches set status = case when v_res = 'pass' then 'available' when v_disp = 'reject' then 'rejected' else 'quarantine' end
     where id = i.batch_id and status <> 'rejected';
    if v_res <> 'pass' then
      perform public.notify_roles(array['store_manager','purchase_manager'], 'Material failed QC: ' || i.inspection_no,
        coalesce((select name from public.items where id = i.item_id), 'Material') || ' · ' || coalesce(v_disp, v_res), '/quality/' || p_id);
    end if;
  end if;
  -- Cutting QC sync
  if i.cut_order_id is not null and i.insp_type = 'cutting' then
    update public.cut_orders set qc_status = case when v_res = 'pass' or v_disp = 'concession' then 'passed' else 'failed' end, qc_by = auth.uid(), qc_at = now()
     where id = i.cut_order_id and status in ('cut','handed_over');
  end if;
  -- T&A: final inspection pass
  if i.insp_type = 'final' and v_res = 'pass' and i.order_id is not null then
    perform public.tna_mark_done(i.order_id, 'final_inspection', i.insp_date, i.inspection_no);
  end if;
  if v_res = 'fail' then
    perform public.notify_roles(array['production_manager','qc_manager'], initcap(i.insp_type) || ' inspection failed: ' || i.inspection_no, coalesce(v_disp,''), '/quality/' || p_id);
    perform public.notify_user((select merchandiser_id from public.orders where id = i.order_id), initcap(i.insp_type) || ' inspection failed: ' || i.inspection_no, coalesce(v_disp,''), '/quality/' || p_id);
  end if;
  if v_disp = 'concession' then
    perform public.notify_roles(public.approver_roles('qc_concession'), 'Concession approval needed: ' || i.inspection_no, coalesce(trim(p_note), ''), '/quality/' || p_id);
  end if;
  return v_res;
end $$;
revoke all on function public.submit_inspection(uuid, text, text, numeric, text) from public, anon;
grant execute on function public.submit_inspection(uuid, text, text, numeric, text) to authenticated;

create or replace function public.decide_concession(p_id uuid, p_approve boolean, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare i public.inspections;
begin
  if not public.can_approve('qc_concession') then raise exception 'You are not an approver for QC concessions (Admin → Security & approvals)'; end if;
  select * into i from public.inspections where id = p_id for update;
  if not found or i.concession_status is distinct from 'pending' then raise exception 'No pending concession on this inspection'; end if;
  if not p_approve and coalesce(trim(p_note),'') = '' then raise exception 'Write why the concession is rejected'; end if;
  update public.inspections set concession_status = case when p_approve then 'approved' else 'rejected' end, concession_note = nullif(trim(p_note),''),
         concession_by = auth.uid(), concession_at = now(), updated_at = now() where id = p_id;
  if p_approve and i.batch_id is not null then update public.stock_batches set status = 'available' where id = i.batch_id and status = 'quarantine'; end if;
  if p_approve and i.cut_order_id is not null then update public.cut_orders set qc_status = 'passed' where id = i.cut_order_id; end if;
  perform public.notify_user(i.inspector_id, 'Concession ' || case when p_approve then 'approved' else 'rejected' end || ': ' || i.inspection_no, nullif(trim(p_note),''), '/quality/' || p_id);
end $$;
revoke all on function public.decide_concession(uuid, boolean, text) from public, anon;
grant execute on function public.decide_concession(uuid, boolean, text) to authenticated;

-- CAPA
create or replace function public.save_capa(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := nullif(p->>'id','')::uuid; old public.capas; v_status text := coalesce(nullif(p->>'status',''), 'open');
begin
  if not public.has_any_role(array['super_admin','director','qc_manager','production_manager']) then raise exception 'Only QC / Production can manage CAPA'; end if;
  if coalesce(trim(p->>'problem'),'') = '' then raise exception 'Describe the problem'; end if;
  if v_status not in ('open','in_progress','closed','verified') then raise exception 'Unknown status'; end if;
  if v_status in ('closed','verified') and coalesce(trim(p->>'corrective_action'),'') = '' then raise exception 'Write the corrective action before closing'; end if;
  if v_status = 'verified' and not public.has_any_role(array['super_admin','director','qc_manager']) then raise exception 'Only the QC Manager can verify a CAPA'; end if;
  if v_id is null then
    insert into public.capas (capa_no, problem) values (public.next_doc_no('capa', 'CAPA'), trim(p->>'problem')) returning id into v_id;
  else
    select * into old from public.capas where id = v_id for update;
    if not found then raise exception 'CAPA not found'; end if;
  end if;
  update public.capas set
    inspection_id = coalesce(nullif(p->>'inspection_id','')::uuid, inspection_id),
    order_id = coalesce(nullif(p->>'order_id','')::uuid, (select order_id from public.inspections where id = nullif(p->>'inspection_id','')::uuid), order_id),
    problem = trim(p->>'problem'), root_cause = nullif(trim(p->>'root_cause'),''),
    corrective_action = nullif(trim(p->>'corrective_action'),''), preventive_action = nullif(trim(p->>'preventive_action'),''),
    owner_id = nullif(p->>'owner_id','')::uuid, due_date = nullif(p->>'due_date','')::date, status = v_status,
    closed_at = case when v_status in ('closed','verified') then coalesce(closed_at, now()) end,
    verified_by = case when v_status = 'verified' then coalesce(verified_by, auth.uid()) end,
    verified_at = case when v_status = 'verified' then coalesce(verified_at, now()) end,
    updated_at = now()
  where id = v_id;
  if old.id is null or old.owner_id is distinct from nullif(p->>'owner_id','')::uuid then
    perform public.notify_user(nullif(p->>'owner_id','')::uuid, 'CAPA assigned to you: ' || (select capa_no from public.capas where id = v_id),
      left(trim(p->>'problem'), 120) || coalesce(' · due ' || to_char(nullif(p->>'due_date','')::date, 'DD Mon'), ''), '/quality?tab=capa');
  end if;
  return v_id;
end $$;
revoke all on function public.save_capa(jsonb) from public, anon;
grant execute on function public.save_capa(jsonb) to authenticated;

-- =====================================================================
-- PART D — FINISHING (stage-wise) + FG INWARD
-- =====================================================================
create table if not exists public.packing_specs (
  order_style_id    uuid primary key references public.order_styles(id) on delete cascade,
  wash_required     boolean not null default false,
  pcs_per_carton    integer not null default 40,
  pack_type         text not null default 'solid',    -- solid (1 colour 1 size) / ratio (assorted sizes)
  ratio             jsonb not null default '{}'::jsonb, -- ratio pack: {"S":5,"M":10,"L":8,"XL":2}
  polybag           text,
  folding           text,
  tags              text,
  carton_l_cm       numeric(6,1),
  carton_w_cm       numeric(6,1),
  carton_h_cm       numeric(6,1),
  net_wt_per_pc_kg  numeric(8,3),
  carton_tare_kg    numeric(8,3),
  marks             text,
  instructions      text,
  updated_at        timestamptz not null default now(),
  constraint packing_specs_chk check (pcs_per_carton > 0 and pack_type in ('solid','ratio'))
);

create table if not exists public.finishing_logs (
  id              uuid primary key default gen_random_uuid(),
  entry_date      date not null default current_date,
  order_style_id  uuid not null references public.order_styles(id) on delete cascade,
  color           text not null,
  transfer_id     uuid references public.sewing_transfers(id) on delete set null,   -- batch ref (SFT)
  stage           text not null,      -- trimming / washing / pressing / checking / packing
  output_qty      integer not null default 0,
  rework_qty      integer not null default 0,
  rejected_qty    integer not null default 0,
  remarks         text,
  status          text not null default 'entered',   -- entered → approved (stage handover)
  entered_by      uuid references public.profiles(id) default auth.uid(),
  approved_by     uuid references public.profiles(id),
  approved_at     timestamptz,
  created_at      timestamptz not null default now(),
  constraint finishing_logs_stage_chk check (stage in ('trimming','washing','pressing','checking','packing')),
  constraint finishing_logs_status_chk check (status in ('entered','approved')),
  constraint finishing_logs_qty_chk check (output_qty >= 0 and rework_qty >= 0 and rejected_qty >= 0)
);
create index if not exists finishing_logs_style_idx on public.finishing_logs (order_style_id, color, stage);

create or replace function public.finishing_logs_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('UPDATE','DELETE') and old.status = 'approved' and coalesce(current_setting('app.finishing_workflow', true), '') <> 'on' then
    raise exception 'This finishing entry is approved and locked';
  end if;
  if tg_op = 'INSERT' then
    if new.entry_date > current_date then raise exception 'Cannot enter finishing for a future date'; end if;
    if not exists (select 1 from public.order_styles s where s.id = new.order_style_id and new.color = any (s.colors)) then raise exception 'Select a colour of this style'; end if;
    new.status := 'entered'; new.approved_by := null; new.approved_at := null;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists finishing_logs_guard on public.finishing_logs;
create trigger finishing_logs_guard before insert or update or delete on public.finishing_logs for each row execute function public.finishing_logs_guard();

create or replace function public.approve_finishing(p_ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.can_approve('finishing_entry') then raise exception 'You are not an approver for finishing (Admin → Security & approvals)'; end if;
  perform set_config('app.finishing_workflow', 'on', true);
  update public.finishing_logs set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = any (p_ids) and status = 'entered';
  get diagnostics n = row_count;
  perform set_config('app.finishing_workflow', 'off', true);
  return n;
end $$;
revoke all on function public.approve_finishing(uuid[]) from public, anon;
grant execute on function public.approve_finishing(uuid[]) to authenticated;

create table if not exists public.fg_inwards (
  id              uuid primary key default gen_random_uuid(),
  inward_no       text unique,
  inward_date     date not null default current_date,
  order_id        uuid not null references public.orders(id) on delete cascade,
  order_style_id  uuid not null references public.order_styles(id) on delete cascade,
  color           text not null,
  size_qty        jsonb not null,                  -- {"S":100,"M":200}
  total_qty       integer not null,
  inspection_id   uuid references public.inspections(id) on delete set null,
  warehouse_id    uuid references public.warehouses(id) on delete set null,
  remarks         text,
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now(),
  constraint fg_inwards_qty_chk check (total_qty > 0)
);

-- Finishing stage WIP per style × colour
create or replace view public.finishing_wip_v as
  with rec as (select order_style_id, color, sum(qty)::int as received from public.sewing_transfers where color is not null group by 1, 2
               union all
               -- transfer mein colour na ho to style ke pehle colour par
               select t.order_style_id, s.colors[1], sum(t.qty)::int from public.sewing_transfers t join public.order_styles s on s.id = t.order_style_id where t.color is null group by 1, 2),
       r as (select order_style_id, color, sum(received)::int as received from rec group by 1, 2),
       f as (select order_style_id, color,
                    sum(output_qty) filter (where stage = 'trimming')::int as trimming,
                    sum(output_qty) filter (where stage = 'washing')::int as washing,
                    sum(output_qty) filter (where stage = 'pressing')::int as pressing,
                    sum(output_qty) filter (where stage = 'checking')::int as checking,
                    sum(output_qty) filter (where stage = 'packing')::int as packing,
                    sum(output_qty) filter (where stage = 'packing' and status = 'approved')::int as packing_approved,
                    sum(rework_qty)::int as rework, sum(rejected_qty)::int as rejected,
                    count(*) filter (where status = 'entered')::int as pending_approval
               from public.finishing_logs group by 1, 2),
       fg as (select order_style_id, color, sum(total_qty)::int as fg_inward from public.fg_inwards group by 1, 2),
       k as (select order_style_id, color from r union select order_style_id, color from f)
  select k.order_style_id, k.color, st.style_no, o.order_no, st.order_id, coalesce(ps.wash_required, false) as wash_required,
         coalesce(r.received, 0) as received, coalesce(f.trimming, 0) as trimming, coalesce(f.washing, 0) as washing, coalesce(f.pressing, 0) as pressing,
         coalesce(f.checking, 0) as checking, coalesce(f.packing, 0) as packing, coalesce(f.packing_approved, 0) as packing_approved,
         coalesce(f.rework, 0) as rework, coalesce(f.rejected, 0) as rejected, coalesce(f.pending_approval, 0) as pending_approval,
         coalesce(fg.fg_inward, 0) as fg_inward,
         coalesce(f.packing_approved, 0) - coalesce(fg.fg_inward, 0) as ready_for_fg
    from k
    join public.order_styles st on st.id = k.order_style_id
    join public.orders o on o.id = st.order_id
    left join public.packing_specs ps on ps.order_style_id = k.order_style_id
    left join r on r.order_style_id = k.order_style_id and r.color = k.color
    left join f on f.order_style_id = k.order_style_id and f.color = k.color
    left join fg on fg.order_style_id = k.order_style_id and fg.color = k.color
   where public.has_any_role(array['super_admin','director','merchandiser','ppc_manager','production_manager','qc_manager','packing_team','store_manager','export_manager']);
grant select on public.finishing_wip_v to authenticated;

-- FG inward after approved QC. p: {order_style_id, color, size_qty:{S:..}, inspection_id, inward_date, warehouse_id, remarks}
create or replace function public.post_fg_inward(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  st     public.order_styles;
  w      record;
  i      public.inspections;
  k      text;
  v_tot  integer := 0;
  v_id   uuid;
  v_q    integer;
begin
  if not public.has_any_role(array['super_admin','director','packing_team','production_manager','store_manager']) then raise exception 'Only Packing / Production / Store can post FG inward'; end if;
  select * into st from public.order_styles where id = (p->>'order_style_id')::uuid;
  if not found then raise exception 'Select the style'; end if;
  if not (p->>'color' = any (st.colors)) then raise exception 'Select a colour of this style'; end if;
  select * into i from public.inspections where id = nullif(p->>'inspection_id','')::uuid;
  if i.id is null or i.status <> 'submitted' or i.order_style_id <> st.id or i.insp_type not in ('finishing','final')
     or not (i.result = 'pass' or i.concession_status = 'approved') then
    raise exception 'Select a passed finishing / final QC inspection of this style (PDF: FG inward after approved QC)';
  end if;
  for k in select jsonb_object_keys(coalesce(p->'size_qty','{}'::jsonb)) loop
    if not (k = any (st.sizes)) then raise exception 'Size % is not in this style', k; end if;
    v_q := coalesce(nullif(p->'size_qty'->>k,'')::int, 0);
    if v_q < 0 then raise exception 'Quantity cannot be negative'; end if;
    v_tot := v_tot + v_q;
  end loop;
  if v_tot <= 0 then raise exception 'Enter the size-wise quantity'; end if;
  select * into w from public.finishing_wip_v where order_style_id = st.id and color = p->>'color';
  if w is null or v_tot > w.ready_for_fg then
    raise exception 'Only % pcs of approved packing output are not yet in FG', coalesce(w.ready_for_fg, 0);
  end if;
  insert into public.fg_inwards (inward_no, inward_date, order_id, order_style_id, color, size_qty, total_qty, inspection_id, warehouse_id, remarks)
  values (public.next_doc_no('fg_inward', 'FGI'), coalesce(nullif(p->>'inward_date','')::date, current_date), st.order_id, st.id, p->>'color',
          (select jsonb_object_agg(key, value::int) from jsonb_each_text(p->'size_qty') where coalesce(nullif(value,'')::int, 0) > 0),
          v_tot, i.id, nullif(p->>'warehouse_id','')::uuid, nullif(trim(p->>'remarks'),''))
  returning id into v_id;
  perform set_config('app.order_workflow', 'on', true);
  update public.orders set status = 'packing' where id = st.order_id and status in ('confirmed','development','material_planning','production','qc');
  perform set_config('app.order_workflow', 'off', true);
  return v_id;
end $$;
revoke all on function public.post_fg_inward(jsonb) from public, anon;
grant execute on function public.post_fg_inward(jsonb) to authenticated;

-- =====================================================================
-- PART E — CARTONS (packing) + FG stock
-- =====================================================================
create table if not exists public.cartons (
  id              uuid primary key default gen_random_uuid(),
  carton_no       text not null unique,            -- ORD-2026-0002-C0001
  seq             integer not null,
  order_id        uuid not null references public.orders(id) on delete cascade,
  order_style_id  uuid not null references public.order_styles(id) on delete cascade,
  color           text not null,
  size_qty        jsonb not null,
  qty             integer not null,
  net_wt_kg       numeric(8,3),
  gross_wt_kg     numeric(8,3),
  length_cm       numeric(6,1),
  width_cm        numeric(6,1),
  height_cm       numeric(6,1),
  marks           text,
  shipment_id     uuid,                            -- Module 14 (migration 017) se link
  status          text not null default 'packed',  -- packed / allocated / shipped
  packed_date     date not null default current_date,
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now(),
  constraint cartons_status_chk check (status in ('packed','allocated','shipped')),
  constraint cartons_qty_chk check (qty > 0)
);
create index if not exists cartons_order_idx on public.cartons (order_id, seq);
create index if not exists cartons_style_idx on public.cartons (order_style_id, color);

-- FG stock (size-wise): inward − packed in cartons
create or replace view public.fg_stock_v as
  with inw as (select f.order_style_id, f.color, e.key as size, sum(e.value::int)::int as qty
                 from public.fg_inwards f, jsonb_each_text(f.size_qty) e group by 1, 2, 3),
       pk as (select c.order_style_id, c.color, e.key as size, sum(e.value::int)::int as qty
                from public.cartons c, jsonb_each_text(c.size_qty) e group by 1, 2, 3),
       k as (select order_style_id, color, size from inw union select order_style_id, color, size from pk)
  select k.order_style_id, k.color, k.size, st.style_no, o.order_no, st.order_id,
         coalesce((st.qty_breakdown -> k.color ->> k.size)::int, 0) as order_qty,
         coalesce(inw.qty, 0) as inward_qty, coalesce(pk.qty, 0) as packed_qty, coalesce(inw.qty, 0) - coalesce(pk.qty, 0) as loose_qty
    from k
    join public.order_styles st on st.id = k.order_style_id
    join public.orders o on o.id = st.order_id
    left join inw on inw.order_style_id = k.order_style_id and inw.color = k.color and inw.size = k.size
    left join pk on pk.order_style_id = k.order_style_id and pk.color = k.color and pk.size = k.size
   where public.has_any_role(array['super_admin','director','merchandiser','ppc_manager','production_manager','qc_manager','packing_team','store_manager','export_manager','accounts_manager']);
grant select on public.fg_stock_v to authenticated;

-- Cartons pack karo. p: {order_style_id, color, size_qty:{S:40} (per carton), cartons:int, net_wt_kg, gross_wt_kg, length_cm, width_cm, height_cm, marks, packed_date}
create or replace function public.pack_cartons(p jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  st     public.order_styles;
  o      public.orders;
  spec   public.packing_specs;
  n      integer := coalesce(nullif(p->>'cartons','')::int, 0);
  k      text;
  v_per  integer := 0;
  v_loose integer;
  v_seq  integer;
  i      integer;
  v_net  numeric;
  v_gross numeric;
begin
  if not public.has_any_role(array['super_admin','director','packing_team','production_manager']) then raise exception 'Only the Packing team can pack cartons'; end if;
  select * into st from public.order_styles where id = (p->>'order_style_id')::uuid;
  if not found then raise exception 'Select the style'; end if;
  select * into o from public.orders where id = st.order_id;
  if not (p->>'color' = any (st.colors)) then raise exception 'Select a colour of this style'; end if;
  if n <= 0 or n > 2000 then raise exception 'Enter the number of cartons (1–2000)'; end if;
  select * into spec from public.packing_specs where order_style_id = st.id;
  for k in select jsonb_object_keys(coalesce(p->'size_qty','{}'::jsonb)) loop
    if not (k = any (st.sizes)) then raise exception 'Size % is not in this style', k; end if;
    v_per := v_per + coalesce(nullif(p->'size_qty'->>k,'')::int, 0);
    select coalesce(loose_qty, 0) into v_loose from public.fg_stock_v where order_style_id = st.id and color = p->>'color' and size = k;
    if coalesce(nullif(p->'size_qty'->>k,'')::int, 0) * n > coalesce(v_loose, 0) then
      raise exception 'Size %: need % pcs but only % in FG stock (do FG inward first)', k, coalesce(nullif(p->'size_qty'->>k,'')::int, 0) * n, coalesce(v_loose, 0);
    end if;
  end loop;
  if v_per <= 0 then raise exception 'Enter the pieces per carton (size-wise)'; end if;
  v_net := coalesce(nullif(p->>'net_wt_kg','')::numeric, spec.net_wt_per_pc_kg * v_per);
  v_gross := coalesce(nullif(p->>'gross_wt_kg','')::numeric, v_net + spec.carton_tare_kg);
  perform pg_advisory_xact_lock(hashtext('cartons:' || o.id));
  select coalesce(max(seq), 0) into v_seq from public.cartons where order_id = o.id;
  for i in 1..n loop
    insert into public.cartons (carton_no, seq, order_id, order_style_id, color, size_qty, qty, net_wt_kg, gross_wt_kg, length_cm, width_cm, height_cm, marks, packed_date)
    values (o.order_no || '-C' || lpad((v_seq + i)::text, 4, '0'), v_seq + i, o.id, st.id, p->>'color',
            (select jsonb_object_agg(key, value::int) from jsonb_each_text(p->'size_qty') where coalesce(nullif(value,'')::int, 0) > 0), v_per,
            v_net, v_gross,
            coalesce(nullif(p->>'length_cm','')::numeric, spec.carton_l_cm), coalesce(nullif(p->>'width_cm','')::numeric, spec.carton_w_cm),
            coalesce(nullif(p->>'height_cm','')::numeric, spec.carton_h_cm), coalesce(nullif(trim(p->>'marks'),''), spec.marks),
            coalesce(nullif(p->>'packed_date','')::date, current_date));
  end loop;
  -- T&A: Finishing & packing done jab order ka 97%+ pack ho gaya
  if (select coalesce(sum(qty), 0) from public.cartons where order_id = o.id) >= o.total_qty * 0.97 then
    perform public.tna_mark_done(o.id, 'finishing', coalesce(nullif(p->>'packed_date','')::date, current_date), 'Packed ' || (select sum(qty) from public.cartons where order_id = o.id) || ' pcs');
  end if;
  return n;
end $$;
revoke all on function public.pack_cartons(jsonb) from public, anon;
grant execute on function public.pack_cartons(jsonb) to authenticated;

create or replace function public.unpack_cartons(p_ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.has_any_role(array['super_admin','director','packing_team','production_manager']) then raise exception 'Only the Packing team can unpack'; end if;
  if exists (select 1 from public.cartons where id = any (p_ids) and status <> 'packed') then raise exception 'Cartons allocated to a shipment cannot be unpacked — remove them from the shipment first'; end if;
  delete from public.cartons where id = any (p_ids);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.unpack_cartons(uuid[]) from public, anon;
grant execute on function public.unpack_cartons(uuid[]) to authenticated;

-- =====================================================================
-- PART F — ALERTS (CAPA overdue, concessions) + RLS + AUDIT + APPROVAL MATRIX
-- =====================================================================
create or replace function public.notify_quality_alerts()
returns integer language plpgsql security definer set search_path = '' as $$
declare x record; n integer := 0;
begin
  for x in select id, capa_no, owner_id, due_date, problem from public.capas
            where status in ('open','in_progress') and due_date < current_date and overdue_alerted_on is distinct from current_date loop
    perform public.notify_user(x.owner_id, 'CAPA overdue: ' || x.capa_no, left(x.problem, 100) || ' · due ' || to_char(x.due_date, 'DD Mon'), '/quality?tab=capa');
    perform public.notify_roles(array['qc_manager'], 'CAPA overdue: ' || x.capa_no, left(x.problem, 100), '/quality?tab=capa');
    update public.capas set overdue_alerted_on = current_date where id = x.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.notify_quality_alerts() from public, anon, authenticated;

create or replace function public.run_overdue_checks()
returns integer language sql security definer set search_path = '' as $$
  select public.notify_overdue_samples() + public.notify_tna_alerts() + public.notify_purchase_alerts() + public.notify_production_alerts() + public.notify_quality_alerts();
$$;
revoke all on function public.run_overdue_checks() from public, anon;
grant execute on function public.run_overdue_checks() to authenticated;

insert into public.approval_matrix (doc_type, label, approver_roles, is_live, sort_order) values
  ('qc_concession', 'QC concession (accept a failed lot)', array['director','qc_manager'], true, 31),
  ('finishing_entry', 'Finishing stage handover', array['production_manager','qc_manager','director'], true, 32)
on conflict (doc_type) do nothing;

do $$
declare t text;
  v_view text := $r$array['super_admin','director','merchandiser','ppc_manager','production_manager','cutting_supervisor','qc_manager','store_manager','purchase_manager','packing_team','export_manager','accounts_manager']$r$;
begin
  foreach t in array array['defect_master','aql_plans','aql_plan_rows','inspections','inspection_defects','capas','packing_specs','finishing_logs','fg_inwards','cartons'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.has_any_role(%s))', t || '_select', t, v_view);
  end loop;
  foreach t in array array['defect_master','aql_plans','aql_plan_rows'] loop
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format($p$create policy %I on public.%I for all to authenticated using (public.has_any_role(array['super_admin','director','qc_manager'])) with check (public.has_any_role(array['super_admin','director','qc_manager']))$p$, t || '_write', t);
  end loop;
end $$;
drop policy if exists packing_specs_write on public.packing_specs;
create policy packing_specs_write on public.packing_specs for all to authenticated
  using (public.has_any_role(array['super_admin','director','merchandiser','packing_team','production_manager']))
  with check (public.has_any_role(array['super_admin','director','merchandiser','packing_team','production_manager']));
drop policy if exists finishing_logs_write on public.finishing_logs;
create policy finishing_logs_write on public.finishing_logs for all to authenticated
  using (public.has_any_role(array['super_admin','director','packing_team','production_manager']))
  with check (public.has_any_role(array['super_admin','director','packing_team','production_manager']));

do $$
declare t text;
begin
  foreach t in array array['inspections','capas','packing_specs','finishing_logs','fg_inwards','cartons','aql_plans','defect_master'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row()', t || '_audit', t);
  end loop;
end $$;
