import { logDocAccess, supabase } from './supabase'

/* ---------------- Constants (PDF Page 4, Module 1) ---------------- */

export const SOURCES = [
  { value: 'email', label: 'Email' },
  { value: 'website', label: 'Website' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'phone', label: 'Phone' },
  { value: 'referral', label: 'Referral' },
  { value: 'trade_fair', label: 'Trade fair' },
  { value: 'manual', label: 'Manual entry' },
] as const
export type Source = (typeof SOURCES)[number]['value']

export const PRIORITIES = [
  { value: 'high', label: 'High', cls: 'bg-red-50 text-red-700 ring-red-200' },
  { value: 'medium', label: 'Medium', cls: 'bg-marigold-100 text-marigold-600 ring-marigold-300' },
  { value: 'low', label: 'Low', cls: 'bg-linen-200 text-text-muted ring-linen-300' },
] as const
export type Priority = (typeof PRIORITIES)[number]['value']

export const STATUSES = [
  { value: 'new', label: 'New', cls: 'bg-sky-50 text-sky-700' },
  { value: 'contacted', label: 'Contacted', cls: 'bg-ink-50 text-ink-700' },
  { value: 'requirement_received', label: 'Requirement Received', cls: 'bg-violet-50 text-violet-700' },
  { value: 'costing', label: 'Costing', cls: 'bg-amber-50 text-amber-700' },
  { value: 'quotation_sent', label: 'Quotation Sent', cls: 'bg-cyan-50 text-cyan-700' },
  { value: 'negotiation', label: 'Negotiation', cls: 'bg-orange-50 text-orange-700' },
  { value: 'won', label: 'Won', cls: 'bg-emerald-50 text-emerald-700' },
  { value: 'lost', label: 'Lost', cls: 'bg-red-50 text-red-700' },
] as const
export type Status = (typeof STATUSES)[number]['value']

export const ATTACHMENT_CATEGORIES = [
  { value: 'tech_pack', label: 'Tech pack' },
  { value: 'reference_image', label: 'Reference image' },
  { value: 'specification', label: 'Specification' },
  { value: 'buyer_attachment', label: 'Buyer attachment' },
  { value: 'other', label: 'Other' },
] as const
export type AttachmentCategory = (typeof ATTACHMENT_CATEGORIES)[number]['value']

/** Sirf suggestions — client list dega to badal denge */
export const PRODUCT_CATEGORY_SUGGESTIONS = ['Menswear', 'Womenswear', 'Kidswear', 'Infant wear', 'Sportswear', 'Loungewear']
export const GARMENT_TYPE_SUGGESTIONS = ['T-shirt', 'Polo shirt', 'Shirt', 'Dress', 'Top', 'Trousers', 'Shorts', 'Joggers', 'Hoodie', 'Sweatshirt', 'Night suit']
export const FABRIC_SUGGESTIONS = ['100% Cotton single jersey', 'Cotton/Poly fleece', 'Cotton poplin', 'Cotton twill', 'Viscose rayon', 'Linen', 'Denim']

export const ENQUIRY_VIEW_ROLES = ['super_admin', 'director', 'sales_manager', 'merchandiser']
export const ENQUIRY_EDIT_ROLES = ['super_admin', 'director', 'sales_manager']

export const label = <T extends { value: string; label: string }>(list: readonly T[], v: string | null | undefined) =>
  list.find((x) => x.value === v)?.label ?? v ?? '—'

/* ---------------- Types ---------------- */

export type Enquiry = {
  id: string
  enquiry_no: string
  enquiry_date: string
  buyer_id: string
  contact_id: string | null
  source: Source
  owner_id: string
  priority: Priority
  product_category: string | null
  garment_type: string | null
  fabric: string | null
  expected_qty: number | null
  size_color_details: string | null
  target_price: number | null
  currency: string
  required_delivery_date: string | null
  status: Status
  lost_reason: string | null
  created_at: string
  updated_at: string
  buyer: { id: string; legal_name: string; country: string } | null
  contact: { id: string; name: string; designation: string | null; email: string | null; phone: string | null } | null
  owner: { id: string; full_name: string } | null
  attachments: Attachment[]
  followups?: { id: string; due_date: string; status: string }[]
}

export type Attachment = {
  id: string
  enquiry_id: string
  category: AttachmentCategory
  file_name: string
  file_path: string
  mime_type: string | null
  size_bytes: number | null
  created_at: string
}

export type StatusHistory = {
  id: number
  from_status: Status | null
  to_status: Status
  changed_at: string
  changed_by_profile: { full_name: string } | null
}

const SELECT = `*,
  buyer:buyers(id, legal_name, country),
  contact:buyer_contacts(id, name, designation, email, phone),
  owner:profiles!enquiries_owner_id_fkey(id, full_name),
  attachments:enquiry_attachments(*),
  followups:enquiry_followups(id, due_date, status)`

/* ---------------- Queries ---------------- */

export async function fetchEnquiries(): Promise<Enquiry[]> {
  const { data, error } = await supabase.from('enquiries').select(SELECT).order('created_at', { ascending: false })
  if (error) throw error
  return data as unknown as Enquiry[]
}

export async function fetchEnquiry(id: string): Promise<Enquiry | null> {
  const { data, error } = await supabase.from('enquiries').select(SELECT).eq('id', id).maybeSingle()
  if (error) throw error
  return data as unknown as Enquiry | null
}

export async function fetchStatusHistory(id: string): Promise<StatusHistory[]> {
  const { data, error } = await supabase
    .from('enquiry_status_history')
    .select('id, from_status, to_status, changed_at, changed_by_profile:profiles(full_name)')
    .eq('enquiry_id', id)
    .order('changed_at', { ascending: false })
  if (error) throw error
  return data as unknown as StatusHistory[]
}

/** Owner / salesperson dropdown ke liye */
export async function fetchSalespeople(): Promise<{ id: string; full_name: string }[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, role:roles!inner(code)')
    .eq('is_active', true)
    .in('role.code', ENQUIRY_EDIT_ROLES)
    .order('full_name')
  if (error) throw error
  return (data ?? []).map((p) => ({ id: p.id as string, full_name: p.full_name as string }))
}

/** Buyer dropdown ke liye (sirf active buyers + unke contacts) */
export async function fetchBuyerOptions() {
  const { data, error } = await supabase
    .from('buyers')
    .select('id, legal_name, country, currency, is_active, contacts:buyer_contacts(id, name, designation)')
    .order('legal_name')
  if (error) throw error
  return data as {
    id: string
    legal_name: string
    country: string
    currency: string
    is_active: boolean
    contacts: { id: string; name: string; designation: string | null }[]
  }[]
}

/* ---------------- Mutations ---------------- */

export type EnquiryInput = {
  enquiry_date: string
  buyer_id: string
  contact_id: string | null
  source: Source
  owner_id: string
  priority: Priority
  product_category: string | null
  garment_type: string | null
  fabric: string | null
  expected_qty: number | null
  size_color_details: string | null
  target_price: number | null
  currency: string
  required_delivery_date: string | null
}

function friendly(error: { code?: string; message: string }) {
  if (error.code === '42501') return new Error('You do not have permission to do this.')
  return new Error(error.message)
}

export async function createEnquiry(input: EnquiryInput): Promise<{ id: string; enquiry_no: string }> {
  const { data, error } = await supabase.from('enquiries').insert(input).select('id, enquiry_no').single()
  if (error) throw friendly(error)
  return data
}

export async function updateEnquiry(id: string, input: Partial<EnquiryInput>) {
  const { error } = await supabase.from('enquiries').update(input).eq('id', id)
  if (error) throw friendly(error)
}

export async function changeStatus(id: string, status: Status, lost_reason?: string) {
  const { error } = await supabase
    .from('enquiries')
    .update({ status, lost_reason: status === 'lost' ? lost_reason?.trim() || null : null })
    .eq('id', id)
  if (error) {
    if (error.message.includes('lost_reason')) throw new Error('A lost reason is required to mark this enquiry as Lost.')
    throw friendly(error)
  }
}

/* ---------------- Attachments ---------------- */

const BUCKET = 'enquiry-files'
export const MAX_FILE_MB = 20

export async function uploadAttachment(enquiryId: string, file: File, category: AttachmentCategory) {
  if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`${file.name}: files larger than ${MAX_FILE_MB} MB are not allowed.`)
  const safe = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80)
  const path = `${enquiryId}/${crypto.randomUUID()}-${safe}`

  const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined })
  if (upErr) throw new Error(`${file.name}: upload failed (${upErr.message})`)

  const { error } = await supabase.from('enquiry_attachments').insert({
    enquiry_id: enquiryId,
    category,
    file_name: file.name,
    file_path: path,
    mime_type: file.type || null,
    size_bytes: file.size,
  })
  if (error) {
    await supabase.storage.from(BUCKET).remove([path])
    throw friendly(error)
  }
}

export async function deleteAttachment(a: Attachment) {
  const { error } = await supabase.from('enquiry_attachments').delete().eq('id', a.id)
  if (error) throw friendly(error)
  await supabase.storage.from(BUCKET).remove([a.file_path])
}

/** Private file ke liye 1 ghante ka link */
export async function attachmentUrl(a: Attachment, download = false) {
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(a.file_path, 3600, download ? { download: a.file_name } : undefined)
  if (error) throw new Error('Could not open file: ' + error.message)
  logDocAccess(BUCKET, a.file_path, a.file_name, download)
  return data.signedUrl
}

export const formatBytes = (n: number | null) =>
  n == null ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`

export const formatDate = (d: string | null) =>
  d ? new Date(d.length === 10 ? d + 'T00:00:00' : d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'

export const todayISO = () => {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
