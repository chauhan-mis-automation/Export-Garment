import { logDocAccess, supabase } from './supabase'

/* ---------------- Module 12 QA/QC (PDF Page 8) + ops files (Module 17) ---------------- */

export const QC_VIEW_ROLES = ['super_admin', 'director', 'merchandiser', 'ppc_manager', 'production_manager', 'cutting_supervisor', 'qc_manager', 'store_manager', 'purchase_manager', 'packing_team', 'export_manager', 'accounts_manager']
export const QC_ENTRY_ROLES = ['super_admin', 'director', 'qc_manager', 'production_manager', 'store_manager', 'cutting_supervisor', 'packing_team']
export const QC_MANAGER_ROLES = ['super_admin', 'director', 'qc_manager']
export const CAPA_ROLES = ['super_admin', 'director', 'qc_manager', 'production_manager']

export const INSP_TYPES = [
  { value: 'fabric', label: 'Fabric inspection', hint: 'Roll / lot — defects, shade, GSM, width (4-point)' },
  { value: 'trims', label: 'Trims / accessories', hint: 'Incoming buttons, labels, zips, packing material' },
  { value: 'cutting', label: 'Cutting QC', hint: 'Panels, measurement, cutting defects' },
  { value: 'inline', label: 'Inline sewing', hint: 'Operation / operator check on the line' },
  { value: 'endline', label: 'End-line', hint: 'Finished pieces at the end of the line' },
  { value: 'finishing', label: 'Finishing QC', hint: 'Measurement, appearance, workmanship, packing' },
  { value: 'final', label: 'Final inspection (AQL)', hint: 'Before shipment — buyer AQL' },
] as const
export const typeLabel = (t: string) => INSP_TYPES.find((x) => x.value === t)?.label ?? t

export const RESULTS = [
  { value: 'pass', label: 'Pass', cls: 'bg-emerald-50 text-emerald-700' },
  { value: 'fail', label: 'Fail', cls: 'bg-red-50 text-red-700' },
  { value: 'hold', label: 'Hold', cls: 'bg-marigold-100 text-marigold-600' },
] as const
export const DISPOSITIONS = [
  { value: 'rework', label: 'Rework (re-do the operation)' },
  { value: 'repair', label: 'Repair (fix defects)' },
  { value: 'reject', label: 'Reject' },
  { value: 'concession', label: 'Concession (accept with approval)' },
  { value: 'accept', label: 'Accept' },
] as const
export const SEVERITY = [
  { value: 'critical', label: 'Critical', cls: 'bg-red-600 text-white' },
  { value: 'major', label: 'Major', cls: 'bg-red-50 text-red-700' },
  { value: 'minor', label: 'Minor', cls: 'bg-marigold-100 text-marigold-600' },
] as const
export const DEFECT_CATS = ['fabric', 'trims', 'cutting', 'sewing', 'finishing', 'packing', 'measurement', 'other']
export const CAPA_STATUSES = [
  { value: 'open', label: 'Open', cls: 'bg-marigold-100 text-marigold-600' },
  { value: 'in_progress', label: 'In progress', cls: 'bg-ink-50 text-ink-700' },
  { value: 'closed', label: 'Closed', cls: 'bg-emerald-50 text-emerald-700' },
  { value: 'verified', label: 'Verified', cls: 'bg-emerald-600 text-white' },
] as const

export type Defect = { id: string; code: string; name: string; category: string; severity: 'critical' | 'major' | 'minor'; is_active: boolean }
export type AqlPlan = { id: string; name: string; buyer_id: string | null; inspection_level: string; aql_critical: number; aql_major: number; aql_minor: number; notes: string | null; is_default: boolean; is_active: boolean; rows: AqlRow[] }
export type AqlRow = { lot_min: number; lot_max: number; sample_size: number; critical_accept: number; major_accept: number; minor_accept: number }
export type InspDefect = { id?: string; defect_id: string | null; defect_name: string; severity: 'critical' | 'major' | 'minor'; location: string | null; qty: number; points: number | null; remarks: string | null }
export type Inspection = {
  id: string
  inspection_no: string
  insp_type: string
  insp_date: string
  order_id: string | null
  order_style_id: string | null
  color: string | null
  batch_id: string | null
  item_id: string | null
  vendor_id: string | null
  grn_id: string | null
  cut_order_id: string | null
  line_id: string | null
  operator_name: string | null
  operation: string | null
  aql_plan_id: string | null
  lot_qty: number
  sample_size: number
  critical_accept: number | null
  major_accept: number | null
  minor_accept: number | null
  inspected_qty: number
  gsm_required: number | null
  gsm_actual: number | null
  width_required: string | null
  width_actual: string | null
  shade_result: string | null
  points_per_100: number | null
  measurement_ok: boolean | null
  buyer_criteria: string | null
  result: 'pass' | 'fail' | 'hold' | null
  status: 'draft' | 'submitted'
  disposition: string | null
  disposition_qty: number | null
  concession_status: 'pending' | 'approved' | 'rejected' | null
  concession_note: string | null
  concession_at: string | null
  remarks: string | null
  inspector_id: string | null
  submitted_at: string | null
  created_at: string
  defects: InspDefect[]
  inspector: { full_name: string } | null
  vendor: { name: string } | null
  item: { name: string; uom: string } | null
  batch: { roll_no: string | null; lot_no: string | null; shade: string | null; qty: number } | null
  line: { name: string } | null
  cut: { cut_no: string } | null
}
export type Capa = {
  id: string
  capa_no: string
  inspection_id: string | null
  order_id: string | null
  problem: string
  root_cause: string | null
  corrective_action: string | null
  preventive_action: string | null
  owner_id: string | null
  due_date: string | null
  status: string
  closed_at: string | null
  verified_at: string | null
  created_at: string
  owner: { full_name: string } | null
  inspection: { inspection_no: string } | null
}

function friendly(e: { code?: string; message: string }) {
  if (e.code === '42501') return new Error('You do not have permission to do this.')
  return new Error(e.message)
}
async function q<T>(p: PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>): Promise<T> {
  const { data, error } = await p
  if (error) throw friendly(error)
  return data as T
}
async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw friendly(error)
  return data as T
}

export const QC_CHANGED = 'qc-changed'
export const notifyQcChanged = () => window.dispatchEvent(new Event(QC_CHANGED))

export const fetchDefects = () => q<Defect[]>(supabase.from('defect_master').select('*').order('category').order('name'))
export async function saveDefect(id: string | null, f: Partial<Defect>) {
  const row = { code: f.code?.trim().toUpperCase(), name: f.name?.trim(), category: f.category, severity: f.severity, is_active: f.is_active ?? true }
  await q(id ? supabase.from('defect_master').update(row).eq('id', id) : supabase.from('defect_master').insert(row))
}
export async function fetchAqlPlans(): Promise<AqlPlan[]> {
  const plans = await q<Omit<AqlPlan, 'rows'>[]>(supabase.from('aql_plans').select('*').order('is_default', { ascending: false }).order('name'))
  const rows = await q<(AqlRow & { plan_id: string })[]>(supabase.from('aql_plan_rows').select('*').order('lot_min'))
  return plans.map((p) => ({ ...p, rows: rows.filter((r) => r.plan_id === p.id) }))
}
export async function saveAqlPlan(id: string | null, f: Omit<AqlPlan, 'id' | 'rows'>, rows: AqlRow[]) {
  const row = { name: f.name.trim(), buyer_id: f.buyer_id || null, inspection_level: f.inspection_level, aql_critical: Number(f.aql_critical), aql_major: Number(f.aql_major), aql_minor: Number(f.aql_minor), notes: f.notes || null, is_default: f.is_default, is_active: f.is_active }
  if (f.is_default) await q(supabase.from('aql_plans').update({ is_default: false }).neq('id', id ?? '00000000-0000-0000-0000-000000000000'))
  let pid = id
  if (id) await q(supabase.from('aql_plans').update(row).eq('id', id))
  else pid = (await q<{ id: string }>(supabase.from('aql_plans').insert(row).select('id').single())).id
  await q(supabase.from('aql_plan_rows').delete().eq('plan_id', pid!))
  const clean = rows.filter((r) => Number(r.sample_size) > 0).map((r) => ({ plan_id: pid, lot_min: Number(r.lot_min), lot_max: Number(r.lot_max), sample_size: Number(r.sample_size), critical_accept: Number(r.critical_accept) || 0, major_accept: Number(r.major_accept) || 0, minor_accept: Number(r.minor_accept) || 0 }))
  if (clean.length) await q(supabase.from('aql_plan_rows').insert(clean))
}

const INSP_SELECT =
  '*, defects:inspection_defects(id, defect_id, defect_name, severity, location, qty, points, remarks), inspector:profiles!inspections_inspector_id_fkey(full_name), vendor:vendors(name), item:items(name, uom), batch:stock_batches(roll_no, lot_no, shade, qty), line:production_lines(name), cut:cut_orders(cut_no)'
export const fetchInspections = () => q<Inspection[]>(supabase.from('inspections').select(INSP_SELECT).order('insp_date', { ascending: false }).order('created_at', { ascending: false }).limit(1000))
export const fetchInspection = (id: string) => q<Inspection | null>(supabase.from('inspections').select(INSP_SELECT).eq('id', id).maybeSingle())
export const saveInspection = (p: Record<string, unknown>) => rpc<string>('save_inspection', { p })
export const submitInspection = (id: string, result: string | null, disposition: string | null, qty: number | null, note: string | null) =>
  rpc<string>('submit_inspection', { p_id: id, p_result: result, p_disposition: disposition, p_disp_qty: qty, p_note: note })
export const decideConcession = (id: string, approve: boolean, note: string) => rpc('decide_concession', { p_id: id, p_approve: approve, p_note: note })
export const aqlSample = async (plan: string, lot: number) => (await rpc<AqlRow[]>('aql_sample', { p_plan: plan, p_lot: lot }))[0] ?? null

export const fetchCapas = () =>
  q<Capa[]>(supabase.from('capas').select('*, owner:profiles!capas_owner_id_fkey(full_name), inspection:inspections(inspection_no)').order('created_at', { ascending: false }))
export const saveCapa = (p: Record<string, unknown>) => rpc<string>('save_capa', { p })

/** Roll / lot list for fabric + trims inspection */
export async function fetchQcBatches() {
  return q<{ id: string; item_id: string; roll_no: string | null; lot_no: string | null; shade: string | null; qty: number; status: string; received_date: string; item: { name: string; category: string; uom: string } | null }[]>(
    supabase.from('stock_batches').select('id, item_id, roll_no, lot_no, shade, qty, status, received_date, item:items(name, category, uom)').in('status', ['available', 'quarantine']).order('received_date', { ascending: false }).limit(800),
  )
}

/* ---------------- ops files (QC photos, reports, packing / shipment docs) ---------------- */

export type OpsFile = { id: string; entity_type: string; entity_id: string; entity_ref: string | null; order_id: string | null; category: string; file_name: string; file_path: string; mime_type: string | null; size_bytes: number | null; version_no: number; created_at: string; uploaded_by: string | null }
const BUCKET = 'ops-files'
export const OPS_CATEGORIES: Record<string, string> = {
  qc_photo: 'Defect / QC photo',
  qc_report: 'QC / inspection report',
  rework_evidence: 'Rework evidence',
  lab_report: 'Lab / test report',
  production_record: 'Production record',
  packing_list: 'Packing list',
  commercial_invoice: 'Commercial invoice',
  proforma_invoice: 'Proforma invoice',
  shipping_bill: 'Shipping bill',
  bl_awb: 'Bill of lading / AWB',
  coo: 'Certificate of origin',
  inspection_certificate: 'Inspection certificate',
  eway_bill: 'E-way bill',
  insurance: 'Insurance',
  shipping_instruction: 'Shipping instructions',
  bank_document: 'Bank / realization document',
  vendor_bill: 'Vendor bill',
  other: 'Other',
}
export const fetchOpsFiles = (type: string, id: string) => q<OpsFile[]>(supabase.from('ops_files').select('*').eq('entity_type', type).eq('entity_id', id).order('created_at'))
export async function uploadOpsFile(e: { type: string; id: string; ref?: string | null; orderId?: string | null }, file: File, category: string) {
  if (file.size > 20 * 1024 * 1024) throw new Error(`${file.name}: files larger than 20 MB are not allowed.`)
  const safe = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80)
  const path = `${e.type}/${e.id}/${crypto.randomUUID()}-${safe}`
  const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined })
  if (upErr) throw new Error(`${file.name}: upload failed (${upErr.message})`)
  const { error } = await supabase
    .from('ops_files')
    .insert({ entity_type: e.type, entity_id: e.id, entity_ref: e.ref ?? null, order_id: e.orderId ?? null, category, file_name: file.name, file_path: path, mime_type: file.type || null, size_bytes: file.size })
  if (error) {
    await supabase.storage.from(BUCKET).remove([path])
    throw friendly(error)
  }
}
export async function openOpsFile(f: OpsFile, download = false) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(f.file_path, 3600, download ? { download: f.file_name } : undefined)
  if (error) throw new Error('Could not open file: ' + error.message)
  logDocAccess(BUCKET, f.file_path, f.file_name, download)
  window.open(data.signedUrl, '_blank', 'noopener')
}
export async function deleteOpsFile(f: OpsFile) {
  await q(supabase.from('ops_files').delete().eq('id', f.id))
  await supabase.storage.from(BUCKET).remove([f.file_path])
}
