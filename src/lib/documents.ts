import { logDocAccess, supabase } from './supabase'

/* ---------------- Module 17: Document Management (PDF Page 9–10) ---------------- */

export type DocSource = 'enquiry' | 'order' | 'sample' | 'ops'

export type DocRow = {
  source: DocSource
  id: string
  bucket: string
  file_path: string
  file_name: string
  category: string
  mime_type: string | null
  size_bytes: number | null
  version_no: number
  previous_id: string | null
  approval_status: 'pending' | 'approved' | 'rejected' | null
  approved_at: string | null
  remarks: string | null
  created_at: string
  uploaded_by: string | null
  buyer_id: string | null
  enquiry_id: string | null
  enquiry_no: string | null
  order_id: string | null
  order_no: string | null
  sample_id: string | null
  sample_no: string | null
  style_no: string | null
  is_latest: boolean
  entity_type?: string | null
  entity_id?: string | null
  entity_ref?: string | null
  // UI ke liye joda gaya
  buyer_name?: string
  owner_name?: string
}

export const DOC_SOURCES = [
  { value: 'enquiry', label: 'Enquiry / CRM' },
  { value: 'order', label: 'Order' },
  { value: 'sample', label: 'Sampling' },
  { value: 'ops', label: 'QC / packing / shipment' },
] as const

export const DOC_CATEGORIES: Record<string, string> = {
  tech_pack: 'Tech pack',
  reference_image: 'Reference image',
  specification: 'Specification',
  buyer_attachment: 'Buyer attachment',
  buyer_po: 'Buyer PO',
  approval: 'Approval',
  costing: 'Costing',
  measurement_chart: 'Measurement chart',
  sample_photo: 'Sample photo',
  approval_evidence: 'Approval evidence',
  buyer_comments: 'Buyer comments',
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

export const DOC_APPROVAL = [
  { value: 'pending', label: 'Pending review', cls: 'bg-marigold-100 text-marigold-600' },
  { value: 'approved', label: 'Approved', cls: 'bg-emerald-50 text-emerald-700' },
  { value: 'rejected', label: 'Rejected', cls: 'bg-red-50 text-red-700' },
] as const

export const DOC_APPROVE_ROLES = ['super_admin', 'director', 'sales_manager', 'merchandiser']

const TABLE: Record<DocSource, string> = { enquiry: 'enquiry_attachments', order: 'order_documents', sample: 'sample_files', ops: 'ops_files' }

export async function fetchDocuments(): Promise<DocRow[]> {
  const [d, b, p] = await Promise.all([
    supabase.from('documents_v').select('*').order('created_at', { ascending: false }).limit(2000),
    supabase.from('buyers').select('id, legal_name'),
    supabase.from('profiles').select('id, full_name'),
  ])
  if (d.error) throw d.error.code === '42P01' ? new Error('Run migration 011 in Supabase first.') : d.error
  const buyers = Object.fromEntries((b.data ?? []).map((x) => [x.id, x.legal_name]))
  const people = Object.fromEntries((p.data ?? []).map((x) => [x.id, x.full_name]))
  return (d.data as DocRow[]).map((r) => ({ ...r, buyer_name: r.buyer_id ? buyers[r.buyer_id] : undefined, owner_name: r.uploaded_by ? people[r.uploaded_by] : undefined }))
}

export async function openDocument(d: Pick<DocRow, 'bucket' | 'file_path' | 'file_name'>, download = false) {
  const { data, error } = await supabase.storage.from(d.bucket).createSignedUrl(d.file_path, 3600, download ? { download: d.file_name } : undefined)
  if (error) throw new Error('Could not open file: ' + error.message)
  logDocAccess(d.bucket, d.file_path, d.file_name, download)
  window.open(data.signedUrl, '_blank', 'noopener')
}

/** Naya version upload: same order/enquiry/sample + category, previous_id = purana */
export async function uploadNewVersion(d: DocRow, file: File) {
  if (file.size > 20 * 1024 * 1024) throw new Error(`${file.name}: files larger than 20 MB are not allowed.`)
  const parent = d.source === 'enquiry' ? d.enquiry_id : d.source === 'order' ? d.order_id : d.source === 'ops' ? `${d.entity_type}/${d.entity_id}` : d.sample_id
  const safe = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80)
  const path = `${parent}/${crypto.randomUUID()}-${safe}`
  const { error: upErr } = await supabase.storage.from(d.bucket).upload(path, file, { contentType: file.type || undefined })
  if (upErr) throw new Error(`${file.name}: upload failed (${upErr.message})`)
  const row: Record<string, unknown> = { category: d.category, file_name: file.name, file_path: path, mime_type: file.type || null, size_bytes: file.size, previous_id: d.id }
  if (d.source === 'enquiry') row.enquiry_id = parent
  if (d.source === 'order') row.order_id = parent
  if (d.source === 'sample') row.sample_id = parent
  if (d.source === 'ops') Object.assign(row, { entity_type: d.entity_type, entity_id: d.entity_id, entity_ref: d.entity_ref, order_id: d.order_id })
  const { error } = await supabase.from(TABLE[d.source]).insert(row)
  if (error) {
    await supabase.storage.from(d.bucket).remove([path])
    throw new Error(error.code === '42501' ? 'You do not have permission to upload here.' : error.message)
  }
}

export async function setDocumentApproval(d: DocRow, status: string | null, remarks?: string) {
  const { error } = await supabase.rpc('set_document_approval', { p_source: d.source, p_id: d.id, p_status: status, p_remarks: remarks ?? null })
  if (error) throw new Error(error.code === '42501' ? 'You do not have permission to do this.' : error.message)
}

export type AccessRow = { id: number; action: string; created_at: string; user: { full_name: string } | null }
export async function fetchAccessLog(d: Pick<DocRow, 'bucket' | 'file_path'>): Promise<AccessRow[]> {
  const { data, error } = await supabase
    .from('document_access_log')
    .select('id, action, created_at, user:profiles(full_name)')
    .eq('bucket', d.bucket)
    .eq('file_path', d.file_path)
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) return []
  return data as unknown as AccessRow[]
}

/** Ek document ke saare versions (chain) */
export function versionChain(all: DocRow[], d: DocRow): DocRow[] {
  const byId = Object.fromEntries(all.map((x) => [x.id, x]))
  const chain: DocRow[] = []
  // pehle sabse naya dhoondo
  let top = d
  for (let guard = 0; guard < 50; guard++) {
    const next = all.find((x) => x.previous_id === top.id && x.source === top.source)
    if (!next) break
    top = next
  }
  let cur: DocRow | undefined = top
  for (let guard = 0; cur && guard < 50; guard++) {
    chain.push(cur)
    cur = cur.previous_id ? byId[cur.previous_id] : undefined
  }
  return chain
}
