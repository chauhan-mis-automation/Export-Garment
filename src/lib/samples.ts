import { logDocAccess, supabase } from './supabase'
import { todayISO } from './enquiries'

/* ---------------- Constants (PDF Page 4–5, Module 3) ---------------- */

export const SAMPLE_STATUSES = [
  { value: 'requested', label: 'Requested', cls: 'bg-linen-200 text-text-strong' },
  { value: 'development', label: 'In development', cls: 'bg-violet-50 text-violet-700' },
  { value: 'ready', label: 'QC passed · ready', cls: 'bg-cyan-50 text-cyan-700' },
  { value: 'dispatched', label: 'With buyer', cls: 'bg-ink-50 text-ink-700' },
  { value: 'revision', label: 'Revision needed', cls: 'bg-orange-50 text-orange-700' },
  { value: 'approved', label: 'Approved', cls: 'bg-emerald-50 text-emerald-700' },
  { value: 'rejected', label: 'Rejected', cls: 'bg-red-50 text-red-700' },
  { value: 'cancelled', label: 'Cancelled', cls: 'bg-linen-300 text-text-muted' },
] as const
export type SampleStatus = (typeof SAMPLE_STATUSES)[number]['value']
export const OPEN_SAMPLE_STATUSES: SampleStatus[] = ['requested', 'development', 'ready', 'dispatched', 'revision']

export const DEV_STEPS = [
  { key: 'pattern', field: 'pattern_at', label: 'Pattern development' },
  { key: 'materials', field: 'materials_at', label: 'Fabric / trims selected' },
  { key: 'issue', field: 'material_issue_at', label: 'Sample material issued' },
  { key: 'cutting', field: 'cutting_at', label: 'Cutting' },
  { key: 'stitching', field: 'stitching_at', label: 'Stitching' },
] as const

export const SAMPLE_FILE_CATEGORIES = [
  { value: 'tech_pack', label: 'Tech pack' },
  { value: 'measurement_chart', label: 'Measurement chart' },
  { value: 'reference_image', label: 'Reference image' },
  { value: 'sample_photo', label: 'Sample photo' },
  { value: 'approval_evidence', label: 'Approval evidence (email)' },
  { value: 'buyer_comments', label: 'Buyer comments' },
  { value: 'other', label: 'Other' },
] as const
export type SampleFileCategory = (typeof SAMPLE_FILE_CATEGORIES)[number]['value']

export const COURIER_SUGGESTIONS = ['DHL', 'FedEx', 'UPS', 'Aramex', 'Blue Dart', 'Hand carry']
export const POM_SUGGESTIONS = ['Body length (HPS)', 'Chest (1" below armhole)', 'Waist', 'Bottom width', 'Shoulder width', 'Sleeve length', 'Sleeve opening', 'Armhole', 'Neck width', 'Front neck drop', 'Inseam', 'Hip', 'Thigh', 'Leg opening']

export const SAMPLE_VIEW_ROLES = ['super_admin', 'director', 'sales_manager', 'merchandiser', 'sampling_team']
export const SAMPLE_EDIT_ROLES = ['super_admin', 'director', 'merchandiser', 'sampling_team']
export const SAMPLE_MERCH_ROLES = ['super_admin', 'director', 'merchandiser'] // dispatch, feedback, revision, cancel

export const sampleStatusLabel = (s: string) => SAMPLE_STATUSES.find((x) => x.value === s)?.label ?? s

/* ---------------- Types ---------------- */

export type Measurements = { sizes: string[]; rows: { pom: string; tol: string; values: Record<string, string> }[] }

export type SampleStage = { id: number; name: string; sort_order: number; is_active: boolean }

export type SampleRound = {
  id: string
  revision_no: number
  pattern_at: string | null
  materials_at: string | null
  material_issue_at: string | null
  cutting_at: string | null
  stitching_at: string | null
  qc_result: 'pass' | 'fail' | null
  qc_comments: string | null
  qc_at: string | null
  completed_at: string | null
  courier: string | null
  tracking_no: string | null
  dispatch_date: string | null
  feedback_due_date: string | null
  buyer_comments: string | null
  fit_corrections: string | null
  result: 'approved' | 'rejected' | 'revise' | null
  result_date: string | null
}

export type Sample = {
  id: string
  sample_no: string
  stage_id: number
  buyer_id: string
  order_id: string | null
  order_style_id: string | null
  enquiry_id: string | null
  style_ref: string
  quantity: number | null
  size_color: string | null
  required_date: string | null
  developer_id: string | null
  merchandiser_id: string | null
  construction_details: string | null
  measurements: Measurements
  feedback_days: number
  status: SampleStatus
  revision_no: number
  approved_at: string | null
  approval_note: string | null
  created_at: string
  stage: { id: number; name: string } | null
  buyer: { id: string; legal_name: string } | null
  order: { id: string; order_no: string } | null
  order_style: { id: string; style_no: string; description: string | null } | null
  enquiry: { id: string; enquiry_no: string } | null
  developer: { id: string; full_name: string } | null
  merchandiser: { id: string; full_name: string } | null
  rounds: SampleRound[]
}

export type SampleFile = {
  id: string
  sample_id: string
  revision_no: number | null
  category: SampleFileCategory
  file_name: string
  file_path: string
  mime_type: string | null
  size_bytes: number | null
  created_at: string
}

export type SampleEvent = { id: number; revision_no: number | null; event: string; note: string | null; created_at: string; by: { full_name: string } | null }

const SELECT = `*,
  stage:sample_stages(id, name),
  buyer:buyers(id, legal_name),
  order:order_refs_v(id, order_no),
  order_style:order_styles(id, style_no, description),
  enquiry:enquiries(id, enquiry_no),
  developer:profiles!samples_developer_id_fkey(id, full_name),
  merchandiser:profiles!samples_merchandiser_id_fkey(id, full_name),
  rounds:sample_rounds(*)`

function friendly(error: { code?: string; message: string }) {
  if (error.code === '42501') return new Error('You do not have permission to do this.')
  return new Error(error.message)
}

const sortRounds = (s: Sample) => {
  s.rounds?.sort((a, b) => a.revision_no - b.revision_no)
  if (!s.measurements?.rows) s.measurements = { sizes: [], rows: [] }
  return s
}

/** Abhi wala round (current revision) */
export const currentRound = (s: Sample) => s.rounds.find((r) => r.revision_no === s.revision_no) ?? s.rounds[s.rounds.length - 1]

/** Buyer ke paas hai aur feedback due date nikal gayi */
export const isOverdue = (s: Sample) => {
  const r = currentRound(s)
  return s.status === 'dispatched' && !!r?.feedback_due_date && r.feedback_due_date < todayISO()
}

/** Required date nikal gayi aur abhi tak dispatch nahi hua */
export const isLate = (s: Sample) => ['requested', 'development', 'ready'].includes(s.status) && !!s.required_date && s.required_date < todayISO()

/* ---------------- Queries ---------------- */

export async function fetchStages(all = false): Promise<SampleStage[]> {
  let q = supabase.from('sample_stages').select('*')
  if (!all) q = q.eq('is_active', true)
  const { data, error } = await q.order('sort_order').order('name')
  if (error) throw error
  return data as SampleStage[]
}

export async function fetchSamples(opts?: { orderId?: string; enquiryId?: string }): Promise<Sample[]> {
  let q = supabase.from('samples').select(SELECT)
  if (opts?.orderId) q = q.eq('order_id', opts.orderId)
  if (opts?.enquiryId) q = q.eq('enquiry_id', opts.enquiryId)
  const { data, error } = await q.order('created_at', { ascending: false })
  if (error) throw error
  return (data as unknown as Sample[]).map(sortRounds)
}

export async function fetchSample(id: string): Promise<Sample | null> {
  const { data, error } = await supabase.from('samples').select(SELECT).eq('id', id).maybeSingle()
  if (error) throw error
  return data ? sortRounds(data as unknown as Sample) : null
}

export async function fetchSampleEvents(id: string): Promise<SampleEvent[]> {
  const { data, error } = await supabase
    .from('sample_events')
    .select('id, revision_no, event, note, created_at, by:profiles(full_name)')
    .eq('sample_id', id)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data as unknown as SampleEvent[]
}

async function peopleByRoles(roles: string[]) {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, role:roles!inner(code)')
    .eq('is_active', true)
    .in('role.code', roles)
    .order('full_name')
  if (error) throw error
  return (data ?? []).map((p) => ({ id: p.id as string, full_name: p.full_name as string }))
}
export const fetchDevelopers = () => peopleByRoles(['sampling_team']) // sirf Sampling Team ke log
export const fetchSampleMerchandisers = () => peopleByRoles(SAMPLE_MERCH_ROLES)

/** Form ke dropdowns: orders (styles ke saath) + enquiries */
export async function fetchLinkOptions() {
  const [o, e] = await Promise.all([
    supabase.from('orders').select('id, order_no, buyer_id, merchandiser_id, buyer:buyers(legal_name), styles:order_styles(id, style_no, description, sizes, colors, sort_order)').neq('status', 'closed').order('created_at', { ascending: false }),
    supabase.from('enquiries').select('id, enquiry_no, buyer_id, garment_type, product_category, buyer:buyers(legal_name)').order('created_at', { ascending: false }),
  ])
  type OrderOpt = {
    id: string
    order_no: string
    buyer_id: string
    merchandiser_id: string | null
    buyer: { legal_name: string } | null
    styles: { id: string; style_no: string; description: string | null; sizes: string[]; colors: string[]; sort_order: number }[]
  }
  type EnqOpt = { id: string; enquiry_no: string; buyer_id: string; garment_type: string | null; product_category: string | null; buyer: { legal_name: string } | null }
  return {
    orders: ((o.data ?? []) as unknown as OrderOpt[]).map((x) => ({ ...x, styles: [...x.styles].sort((a, b) => a.sort_order - b.sort_order) })),
    enquiries: (e.data ?? []) as unknown as EnqOpt[],
  }
}

export async function countOverdueSamples() {
  const { data, error } = await supabase
    .from('samples')
    .select('revision_no, rounds:sample_rounds(revision_no, feedback_due_date)')
    .eq('status', 'dispatched')
  if (error) return 0
  const today = todayISO()
  return (data as unknown as { revision_no: number; rounds: { revision_no: number; feedback_due_date: string | null }[] }[]).filter((s) => {
    const r = s.rounds.find((x) => x.revision_no === s.revision_no)
    return r?.feedback_due_date && r.feedback_due_date < today
  }).length
}

/** Overdue alert: pg_cron na ho to app khulne par bhi chal jaye (duplicate nahi jaata) */
export async function runOverdueChecks() {
  await supabase.rpc('run_overdue_checks')
}

/* ---------------- Mutations ---------------- */

export type SampleInput = {
  stage_id: number | string
  buyer_id: string | null
  order_id: string | null
  order_style_id: string | null
  enquiry_id: string | null
  style_ref: string
  quantity: number | string | null
  size_color: string | null
  required_date: string | null
  developer_id: string | null
  merchandiser_id: string | null
  construction_details: string | null
  measurements: Measurements
  feedback_days: number | string
}

export async function saveSample(id: string | null, input: SampleInput): Promise<string> {
  const { data, error } = await supabase.rpc('save_sample', { p_id: id, p: input })
  if (error) throw friendly(error)
  return data as string
}

export type SampleAction = 'dev_step' | 'qc' | 'dispatch' | 'feedback' | 'resubmit' | 'cancel'
export async function sampleAction(id: string, action: SampleAction, payload: Record<string, unknown> = {}) {
  const { error } = await supabase.rpc('sample_action', { p_id: id, p_action: action, p: payload })
  if (error) throw friendly(error)
}

export async function saveStage(stage: Partial<SampleStage> & { name: string }) {
  const row = { name: stage.name.trim(), sort_order: stage.sort_order ?? 0, is_active: stage.is_active ?? true }
  const { error } = stage.id ? await supabase.from('sample_stages').update(row).eq('id', stage.id) : await supabase.from('sample_stages').insert(row)
  if (error) throw error.code === '23505' ? new Error('A stage with this name already exists.') : friendly(error)
}

/* ---------------- Files ---------------- */

const BUCKET = 'sample-files'

export async function fetchSampleFiles(sampleId: string): Promise<SampleFile[]> {
  const { data, error } = await supabase.from('sample_files').select('*').eq('sample_id', sampleId).order('created_at')
  if (error) throw error
  return data as SampleFile[]
}

export async function uploadSampleFile(sampleId: string, revisionNo: number, file: File, category: SampleFileCategory) {
  if (file.size > 20 * 1024 * 1024) throw new Error(`${file.name}: files larger than 20 MB are not allowed.`)
  const safe = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80)
  const path = `${sampleId}/${crypto.randomUUID()}-${safe}`
  const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined })
  if (upErr) throw new Error(`${file.name}: upload failed (${upErr.message})`)
  const { error } = await supabase
    .from('sample_files')
    .insert({ sample_id: sampleId, revision_no: revisionNo, category, file_name: file.name, file_path: path, mime_type: file.type || null, size_bytes: file.size })
  if (error) {
    await supabase.storage.from(BUCKET).remove([path])
    throw friendly(error)
  }
}

export async function deleteSampleFile(f: SampleFile) {
  const { error, count } = await supabase.from('sample_files').delete({ count: 'exact' }).eq('id', f.id)
  if (error) throw friendly(error)
  if (!count) throw new Error('Files of an approved sample are locked.')
  await supabase.storage.from(BUCKET).remove([f.file_path])
}

export async function sampleFileUrl(f: SampleFile, download = false) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(f.file_path, 3600, download ? { download: f.file_name } : undefined)
  if (error) throw new Error('Could not open file: ' + error.message)
  logDocAccess(BUCKET, f.file_path, f.file_name, download)
  return data.signedUrl
}

export const guessCategory = (name: string): SampleFileCategory =>
  /tech/i.test(name) ? 'tech_pack' : /measure|spec/i.test(name) ? 'measurement_chart' : /approv|\.eml$|\.msg$/i.test(name) ? 'approval_evidence' : /\.(jpe?g|png|webp|heic)$/i.test(name) ? 'sample_photo' : 'other'

export const SAMPLES_CHANGED = 'ag:samples-changed'
export const notifySamplesChanged = () => window.dispatchEvent(new Event(SAMPLES_CHANGED))
