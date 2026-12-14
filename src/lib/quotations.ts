import { supabase } from './supabase'

/* ---------------- Constants ---------------- */

export const Q_STATUSES = [
  { value: 'draft', label: 'Draft', cls: 'bg-linen-200 text-text-strong' },
  { value: 'pending_approval', label: 'Pending approval', cls: 'bg-marigold-100 text-marigold-600' },
  { value: 'changes_requested', label: 'Changes requested', cls: 'bg-orange-50 text-orange-700' },
  { value: 'approved', label: 'Approved', cls: 'bg-ink-50 text-ink-700' },
  { value: 'sent', label: 'Sent to buyer', cls: 'bg-cyan-50 text-cyan-700' },
  { value: 'accepted', label: 'Accepted', cls: 'bg-emerald-50 text-emerald-700' },
  { value: 'rejected', label: 'Rejected', cls: 'bg-red-50 text-red-700' },
] as const
export type QStatus = (typeof Q_STATUSES)[number]['value']

/** PDF Page 6, Module 5 — cost heads */
export const COST_HEADS = [
  { key: 'fabric_cost', label: 'Fabric' },
  { key: 'trims_cost', label: 'Trims' },
  { key: 'cutting_cost', label: 'Cutting' },
  { key: 'sewing_cost', label: 'Sewing' },
  { key: 'washing_cost', label: 'Washing' },
  { key: 'finishing_cost', label: 'Finishing' },
  { key: 'packing_cost', label: 'Packing' },
  { key: 'freight_cost', label: 'Freight' },
  { key: 'other_cost', label: 'Other expenses' },
] as const
export type CostKey = (typeof COST_HEADS)[number]['key']

export const INCOTERMS = ['EXW', 'FCA', 'FOB', 'CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DDP']

export const QUOTE_EDIT_ROLES = ['super_admin', 'director', 'sales_manager']
export const QUOTE_APPROVE_ROLES = ['super_admin', 'director']
export const QUOTE_VIEW_ROLES = ['super_admin', 'director', 'sales_manager', 'merchandiser']

export const qStatusLabel = (s: string) => Q_STATUSES.find((x) => x.value === s)?.label ?? s

/* ---------------- Types ---------------- */

export type Quotation = {
  id: string
  quotation_no: string
  revision_no: number
  is_latest: boolean
  enquiry_id: string
  status: QStatus
  quote_date: string
  valid_until: string | null
  description: string | null
  quantity: number | null
  cost_currency: string
  fabric_cost: number
  trims_cost: number
  cutting_cost: number
  sewing_cost: number
  washing_cost: number
  finishing_cost: number
  packing_cost: number
  freight_cost: number
  other_cost: number
  overhead_pct: number
  margin_pct: number
  exchange_rate: number
  total_cost: number | null
  overhead_amount: number | null
  selling_price_cost: number | null
  calculated_price: number | null
  currency: string
  quoted_price: number | null
  total_value: number | null
  payment_terms: string | null
  incoterm: string | null
  delivery_date: string | null
  commercial_terms: string | null
  prepared_by: string | null
  submitted_at: string | null
  approved_at: string | null
  approval_note: string | null
  sent_at: string | null
  buyer_response_at: string | null
  buyer_response_note: string | null
  created_at: string
  enquiry: {
    id: string
    enquiry_no: string
    status: string
    target_price: number | null
    currency: string
    owner_id: string
    buyer: { id: string; legal_name: string; country: string; address: string | null } | null
    contact: { name: string; email: string | null } | null
  } | null
  preparer: { full_name: string } | null
  approver: { full_name: string } | null
}

export type QuotationEvent = {
  id: number
  event: string
  note: string | null
  created_at: string
  by: { full_name: string } | null
}

const SELECT = `*,
  enquiry:enquiries(id, enquiry_no, status, target_price, currency, owner_id,
    buyer:buyers(id, legal_name, country, address),
    contact:buyer_contacts(name, email)),
  preparer:profiles!quotations_prepared_by_fkey(full_name),
  approver:profiles!quotations_approved_by_fkey(full_name)`

function friendly(error: { code?: string; message: string }) {
  if (error.code === '42501') return new Error('You do not have permission to do this.')
  return new Error(error.message)
}

/* ---------------- Queries ---------------- */

export async function fetchQuotations(opts: { latestOnly: boolean; enquiryId?: string }): Promise<Quotation[]> {
  let q = supabase.from('quotations').select(SELECT)
  if (opts.latestOnly) q = q.eq('is_latest', true)
  if (opts.enquiryId) q = q.eq('enquiry_id', opts.enquiryId)
  const { data, error } = await q.order('created_at', { ascending: false })
  if (error) throw error
  return data as unknown as Quotation[]
}

export async function fetchQuotation(id: string): Promise<Quotation | null> {
  const { data, error } = await supabase.from('quotations').select(SELECT).eq('id', id).maybeSingle()
  if (error) throw error
  return data as unknown as Quotation | null
}

/** Ek quotation number ki saari revisions (purani se nayi) */
export async function fetchRevisions(quotationNo: string) {
  const { data, error } = await supabase
    .from('quotations')
    .select('id, revision_no, status, quoted_price, currency, quote_date, is_latest')
    .eq('quotation_no', quotationNo)
    .order('revision_no')
  if (error) throw error
  return data as Pick<Quotation, 'id' | 'revision_no' | 'status' | 'quoted_price' | 'currency' | 'quote_date' | 'is_latest'>[]
}

export async function fetchEvents(quotationNo: string): Promise<(QuotationEvent & { revision_no: number })[]> {
  const { data, error } = await supabase
    .from('quotation_events')
    .select('id, event, note, created_at, by:profiles(full_name), quotation:quotations!inner(revision_no, quotation_no)')
    .eq('quotation.quotation_no', quotationNo)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []).map((e) => ({
    ...(e as unknown as QuotationEvent),
    revision_no: (e as unknown as { quotation: { revision_no: number } }).quotation.revision_no,
  }))
}

export async function countPendingApprovals(): Promise<number> {
  const { count, error } = await supabase
    .from('quotations')
    .select('id', { count: 'exact', head: true })
    .eq('is_latest', true)
    .eq('status', 'pending_approval')
  if (error) return 0
  return count ?? 0
}

/* ---------------- Mutations ---------------- */

export type QuotationInput = {
  enquiry_id: string
  quote_date: string
  valid_until: string | null
  description: string | null
  quantity: number | null
  cost_currency: string
  overhead_pct: number
  margin_pct: number
  exchange_rate: number
  currency: string
  quoted_price: number | null
  payment_terms: string | null
  incoterm: string | null
  delivery_date: string | null
  commercial_terms: string | null
} & Record<CostKey, number>

export async function createQuotation(input: QuotationInput): Promise<string> {
  const { data, error } = await supabase.from('quotations').insert(input).select('id').single()
  if (error) throw friendly(error)
  return data.id
}

export async function updateQuotation(id: string, input: Partial<QuotationInput>) {
  const { error } = await supabase.from('quotations').update(input).eq('id', id)
  if (error) throw friendly(error)
}

export async function deleteQuotation(id: string) {
  const { error } = await supabase.from('quotations').delete().eq('id', id)
  if (error) throw friendly(error)
}

export type QAction = 'submit' | 'approve' | 'request_changes' | 'send' | 'accept' | 'reject'

export async function quotationAction(id: string, action: QAction, note?: string) {
  const { error } = await supabase.rpc('set_quotation_status', { p_id: id, p_action: action, p_note: note?.trim() || null })
  if (error) throw friendly(error)
}

export async function createRevision(id: string, note?: string): Promise<string> {
  const { data, error } = await supabase.rpc('create_quotation_revision', { p_id: id, p_note: note?.trim() || null })
  if (error) throw friendly(error)
  return data as string
}

/* ---------------- Calculation (database jaisa hi, live preview ke liye) ---------------- */

const r2 = (n: number) => Math.round(n * 100) / 100

export function calc(v: Record<CostKey, number> & { overhead_pct: number; margin_pct: number; exchange_rate: number }) {
  const total = COST_HEADS.reduce((s, h) => s + (Number(v[h.key]) || 0), 0)
  const overhead = r2((total * (Number(v.overhead_pct) || 0)) / 100)
  const selling = r2((total + overhead) * (1 + (Number(v.margin_pct) || 0) / 100))
  const rate = Number(v.exchange_rate) > 0 ? Number(v.exchange_rate) : 1
  return { total: r2(total), overhead, selling, price: r2(selling / rate) }
}

/** Quoted price par asli margin (cost + overhead ke upar) */
export function effectiveMargin(totalPlusOverhead: number, quotedPrice: number, rate: number) {
  if (!totalPlusOverhead) return null
  return ((quotedPrice * rate) / totalPlusOverhead - 1) * 100
}

export const money = (n: number | null | undefined, ccy?: string, digits = 2) =>
  n == null ? '—' : `${ccy ? ccy + ' ' : ''}${Number(n).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`

/* ---------------- CSV (Quotation Register export) ---------------- */

export function toCSV(rows: Quotation[]) {
  const head = ['Quotation No', 'Rev', 'Date', 'Enquiry', 'Buyer', 'Description', 'Qty', 'Currency', 'Price/pc', 'Total value', 'Valid until', 'Incoterm', 'Payment terms', 'Status']
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = rows.map((q) =>
    [
      q.quotation_no,
      q.revision_no,
      q.quote_date,
      q.enquiry?.enquiry_no,
      q.enquiry?.buyer?.legal_name,
      q.description,
      q.quantity,
      q.currency,
      q.quoted_price,
      q.total_value,
      q.valid_until,
      q.incoterm,
      q.payment_terms,
      qStatusLabel(q.status),
    ]
      .map(esc)
      .join(','),
  )
  return [head.join(','), ...lines].join('\n')
}

export const QUOTES_CHANGED = 'ag:quotations-changed'
export const notifyQuotesChanged = () => window.dispatchEvent(new Event(QUOTES_CHANGED))
