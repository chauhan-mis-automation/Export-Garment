import { supabase } from './supabase'
import { todayISO } from './enquiries'

/* ---------------- Module 6: Purchase & Vendor (PDF Page 5–6) ---------------- */

export const VENDOR_CATEGORIES = [
  { value: 'fabric', label: 'Fabric' },
  { value: 'trims', label: 'Trims / accessories' },
  { value: 'packing', label: 'Packing' },
  { value: 'service', label: 'Service (print, wash, embroidery)' },
  { value: 'other', label: 'Other' },
] as const

export const PR_STATUSES = [
  { value: 'draft', label: 'Draft', cls: 'bg-linen-200 text-text-strong' },
  { value: 'submitted', label: 'Pending approval', cls: 'bg-marigold-100 text-marigold-600' },
  { value: 'approved', label: 'Approved', cls: 'bg-emerald-50 text-emerald-700' },
  { value: 'rejected', label: 'Rejected', cls: 'bg-red-50 text-red-700' },
  { value: 'closed', label: 'Closed', cls: 'bg-linen-300 text-text-muted' },
] as const

export const PO_STATUSES = [
  { value: 'draft', label: 'Draft', cls: 'bg-linen-200 text-text-strong' },
  { value: 'pending_approval', label: 'Pending approval', cls: 'bg-marigold-100 text-marigold-600' },
  { value: 'approved', label: 'Approved', cls: 'bg-cyan-50 text-cyan-700' },
  { value: 'rejected', label: 'Sent back', cls: 'bg-red-50 text-red-700' },
  { value: 'sent', label: 'Sent to vendor', cls: 'bg-ink-50 text-ink-700' },
  { value: 'partially_received', label: 'Partly received', cls: 'bg-violet-50 text-violet-700' },
  { value: 'received', label: 'Received', cls: 'bg-emerald-50 text-emerald-700' },
  { value: 'closed', label: 'Short-closed', cls: 'bg-linen-300 text-text-muted' },
  { value: 'cancelled', label: 'Cancelled', cls: 'bg-linen-300 text-text-muted' },
] as const
export const OPEN_PO = ['approved', 'sent', 'partially_received']

export const PUR_VIEW_ROLES = ['super_admin', 'director', 'purchase_manager', 'store_manager', 'merchandiser', 'accounts_manager']
export const PUR_EDIT_ROLES = ['super_admin', 'director', 'purchase_manager']
export const PR_CREATE_ROLES = ['super_admin', 'director', 'purchase_manager', 'merchandiser', 'store_manager']
export const GRN_ROLES = ['super_admin', 'director', 'store_manager', 'purchase_manager']

/* ---------------- Types ---------------- */

export type Vendor = {
  id: string
  vendor_code: string
  name: string
  categories: string[]
  gstin: string | null
  pan: string | null
  address: string | null
  city: string | null
  state: string | null
  country: string
  contact_person: string | null
  phone: string | null
  email: string | null
  payment_terms: string | null
  credit_days: number
  bank_details: string | null
  notes: string | null
  is_active: boolean
}

export type Shortage = {
  order_id: string
  order_no: string
  order_style_id: string
  style_no: string
  bom_id: string
  bom_no: string
  bom_line_id: string
  item_id: string | null
  item_name: string
  uom: string
  required: number
  issued: number
  reserved_stock: number
  on_order: number
  in_pr: number
  free_stock: number
  free_used: number
  shortage: number
  required_by: string | null
}

type ItemRef = { id: string; item_code: string; name: string; uom: string; specification: string | null; gst_pct: number; last_rate: number | null; roll_tracked: boolean }

export type PR = {
  id: string
  pr_no: string
  source: string
  order_id: string | null
  required_by: string | null
  status: string
  remarks: string | null
  approved_at: string | null
  decision_note: string | null
  created_at: string
  order: { order_no: string } | null
  requester: { full_name: string } | null
  lines: { id: string; item_id: string; qty: number; required_by: string | null; order_id: string | null; order_style_id: string | null; ordered_qty: number; note: string | null; item: ItemRef | null; order: { order_no: string } | null }[]
}

export type RFQ = {
  id: string
  rfq_no: string
  pr_id: string | null
  title: string | null
  due_date: string | null
  status: string
  created_at: string
  pr: { pr_no: string } | null
  vendors: { vendor: { id: string; name: string } }[]
  lines: { id: string; item_id: string; qty: number; item: ItemRef | null; quotes: { id: string; vendor_id: string; rate: number | null; gst_pct: number | null; lead_days: number | null; remarks: string | null; is_selected: boolean }[] }[]
}

export type POLine = {
  id?: string
  _k?: string
  sort_order: number
  item_id: string
  specification: string | null
  qty: number
  rate: number
  gst_pct: number
  amount?: number
  tax?: number
  delivery_date: string | null
  order_id: string | null
  order_style_id: string | null
  pr_line_id?: string | null
  received_qty?: number
  accepted_qty?: number
  rejected_qty?: number
  item?: ItemRef | null
  order?: { order_no: string } | null
}

export type PO = {
  id: string
  po_no: string
  vendor_id: string
  order_id: string | null
  rfq_id: string | null
  po_date: string
  delivery_date: string | null
  warehouse_id: string | null
  payment_terms: string | null
  terms: string | null
  remarks: string | null
  status: string
  subtotal: number
  tax_total: number
  grand_total: number
  next_followup: string | null
  approved_at: string | null
  decision_note: string | null
  created_at: string
  vendor: Vendor | null
  order: { order_no: string } | null
  warehouse: { code: string; name: string } | null
  approver: { full_name: string } | null
  rfq: { rfq_no: string } | null
  lines: POLine[]
}

export type GRN = {
  id: string
  grn_no: string
  po_id: string
  received_date: string
  challan_no: string | null
  invoice_no: string | null
  invoice_date: string | null
  invoice_amount: number | null
  vehicle_no: string | null
  remarks: string | null
  created_at: string
  po: { po_no: string; delivery_date: string | null } | null
  vendor: { id: string; name: string } | null
  warehouse: { name: string } | null
  by: { full_name: string } | null
  lines: { id: string; challan_qty: number | null; received_qty: number; accepted_qty: number; rejected_qty: number; reject_reason: string | null; excess_qty: number; short_qty: number; item: { name: string; uom: string } | null }[]
}

export type PurchaseEvent = { id: number; event: string; note: string | null; created_at: string; by: { full_name: string } | null }

function friendly(e: { code?: string; message: string }) {
  if (e.code === '42501') return new Error('You do not have permission to do this.')
  return new Error(e.message)
}
async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw friendly(error)
  return data as T
}

const ITEM = 'item:items(id, item_code, name, uom, specification, gst_pct, last_rate, roll_tracked)'

/* ---------------- Vendors ---------------- */

export async function fetchVendors(): Promise<Vendor[]> {
  const { data, error } = await supabase.from('vendors').select('*').order('name')
  if (error) throw error.code === '42P01' ? new Error('Run migration 013 in Supabase first.') : error
  return data as Vendor[]
}
export async function saveVendor(id: string | null, v: Partial<Vendor>) {
  const clean = {
    name: v.name?.trim(),
    categories: v.categories ?? [],
    gstin: v.gstin?.trim().toUpperCase() || null,
    pan: v.pan?.trim().toUpperCase() || null,
    address: v.address?.trim() || null,
    city: v.city?.trim() || null,
    state: v.state?.trim() || null,
    country: v.country?.trim() || 'India',
    contact_person: v.contact_person?.trim() || null,
    phone: v.phone?.trim() || null,
    email: v.email?.trim() || null,
    payment_terms: v.payment_terms?.trim() || null,
    credit_days: Number(v.credit_days) || 0,
    bank_details: v.bank_details?.trim() || null,
    notes: v.notes?.trim() || null,
    is_active: v.is_active ?? true,
  }
  const { error } = id ? await supabase.from('vendors').update(clean).eq('id', id) : await supabase.from('vendors').insert(clean)
  if (error) throw friendly(error)
}

/* ---------------- Requirement & PR ---------------- */

export const fetchShortages = (orderId?: string) => rpc<Shortage[]>('material_shortages', { p_order: orderId ?? null })
export const createPrFromShortage = (orderId?: string) => rpc<string>('create_pr_from_shortage', { p_order: orderId ?? null })
export const prAction = (id: string, action: 'submit' | 'approve' | 'reject' | 'close', note?: string) => rpc('pr_action', { p_id: id, p_action: action, p_note: note ?? null })

const PR_SELECT = `*, order:order_refs_v(order_no), requester:profiles!purchase_requisitions_requested_by_fkey(full_name), lines:pr_lines(*, ${ITEM}, order:order_refs_v(order_no))`
export async function fetchPRs(): Promise<PR[]> {
  const { data, error } = await supabase.from('purchase_requisitions').select(PR_SELECT).order('created_at', { ascending: false }).limit(300)
  if (error) throw error
  return data as unknown as PR[]
}
export async function fetchPR(id: string): Promise<PR | null> {
  const { data, error } = await supabase.from('purchase_requisitions').select(PR_SELECT).eq('id', id).maybeSingle()
  if (error) throw error
  return data as unknown as PR | null
}
export async function saveManualPR(id: string | null, h: { order_id: string | null; required_by: string | null; remarks: string | null }, lines: { id?: string; item_id: string; qty: number; required_by: string | null; note: string | null }[]) {
  let prId = id
  if (prId) {
    const { error } = await supabase.from('purchase_requisitions').update(h).eq('id', prId)
    if (error) throw friendly(error)
    const { error: dErr } = await supabase.from('pr_lines').delete().eq('pr_id', prId)
    if (dErr) throw friendly(dErr)
  } else {
    const { data, error } = await supabase.from('purchase_requisitions').insert({ ...h, source: 'manual' }).select('id').single()
    if (error) throw friendly(error)
    prId = data.id as string
  }
  if (lines.length) {
    const { error } = await supabase.from('pr_lines').insert(lines.map((l) => ({ pr_id: prId, item_id: l.item_id, qty: l.qty, required_by: l.required_by || h.required_by, order_id: h.order_id, note: l.note })))
    if (error) throw friendly(error)
  }
  return prId!
}

/* ---------------- RFQ ---------------- */

export const createRfq = (prId: string, vendors: string[], due: string | null) => rpc<string>('create_rfq', { p_pr: prId, p_vendors: vendors, p_due: due, p_lines: null })
export const rfqCreatePos = (rfqId: string) => rpc<number>('rfq_create_pos', { p_rfq: rfqId })

const RFQ_SELECT = `*, pr:purchase_requisitions(pr_no), vendors:rfq_vendors(vendor:vendors(id, name)), lines:rfq_lines(*, ${ITEM}, quotes:rfq_quotes(*))`
export async function fetchRFQs(): Promise<RFQ[]> {
  const { data, error } = await supabase.from('rfqs').select(RFQ_SELECT).order('created_at', { ascending: false }).limit(200)
  if (error) throw error
  return data as unknown as RFQ[]
}
export async function fetchRFQ(id: string): Promise<RFQ | null> {
  const { data, error } = await supabase.from('rfqs').select(RFQ_SELECT).eq('id', id).maybeSingle()
  if (error) throw error
  return data as unknown as RFQ | null
}
export async function saveQuote(id: string, patch: { rate?: number | null; gst_pct?: number | null; lead_days?: number | null; remarks?: string | null; is_selected?: boolean }) {
  const { error } = await supabase.from('rfq_quotes').update(patch).eq('id', id)
  if (error) throw friendly(error)
}
export async function selectQuote(lineQuoteIds: string[], selectedId: string) {
  const { error: e1 } = await supabase.from('rfq_quotes').update({ is_selected: false }).in('id', lineQuoteIds)
  if (e1) throw friendly(e1)
  const { error } = await supabase.from('rfq_quotes').update({ is_selected: true }).eq('id', selectedId)
  if (error) throw friendly(error)
}

/* ---------------- PO ---------------- */

const PO_SELECT = `*, vendor:vendors(*), order:order_refs_v(order_no), warehouse:warehouses(code, name), approver:profiles!purchase_orders_approved_by_fkey(full_name), rfq:rfqs(rfq_no), lines:po_lines(*, ${ITEM}, order:order_refs_v(order_no))`
export async function fetchPOs(): Promise<PO[]> {
  const { data, error } = await supabase.from('purchase_orders').select(PO_SELECT).order('created_at', { ascending: false }).limit(500)
  if (error) throw error
  return (data as unknown as PO[]).map((p) => ({ ...p, lines: [...p.lines].sort((a, b) => a.sort_order - b.sort_order) }))
}
export async function fetchPO(id: string): Promise<PO | null> {
  const { data, error } = await supabase.from('purchase_orders').select(PO_SELECT).eq('id', id).maybeSingle()
  if (error) throw error
  return data ? { ...(data as unknown as PO), lines: [...(data as unknown as PO).lines].sort((a, b) => a.sort_order - b.sort_order) } : null
}

export const createPoFromPr = (prId: string, vendorId: string) => rpc<string>('create_po_from_pr', { p_pr: prId, p_vendor: vendorId, p_lines: null })
export const poAction = (id: string, action: string, note?: string, date?: string | null) => rpc('po_action', { p_id: id, p_action: action, p_note: note ?? null, p_date: date ?? null })

export async function createBlankPO(vendorId: string): Promise<string> {
  const { data: wh } = await supabase.from('warehouses').select('id').eq('code', 'MAIN').maybeSingle()
  const { data: v } = await supabase.from('vendors').select('payment_terms').eq('id', vendorId).maybeSingle()
  const { data, error } = await supabase.from('purchase_orders').insert({ vendor_id: vendorId, warehouse_id: wh?.id ?? null, payment_terms: v?.payment_terms ?? null }).select('id').single()
  if (error) throw friendly(error)
  return data.id as string
}

export async function savePO(po: PO, h: Partial<PO>, lines: POLine[]) {
  const { error: hErr } = await supabase
    .from('purchase_orders')
    .update({
      vendor_id: h.vendor_id,
      order_id: h.order_id || null,
      delivery_date: h.delivery_date || null,
      warehouse_id: h.warehouse_id || null,
      payment_terms: h.payment_terms?.trim() || null,
      terms: h.terms?.trim() || null,
      remarks: h.remarks?.trim() || null,
    })
    .eq('id', po.id)
  if (hErr) throw friendly(hErr)
  const keep = lines.filter((l) => l.id).map((l) => l.id!)
  const gone = po.lines.filter((l) => l.id && !keep.includes(l.id)).map((l) => l.id!)
  if (gone.length) {
    const { error } = await supabase.from('po_lines').delete().in('id', gone)
    if (error) throw friendly(error)
  }
  for (const [i, l] of lines.entries()) {
    const row = {
      po_id: po.id,
      sort_order: i + 1,
      item_id: l.item_id,
      specification: l.specification?.trim() || null,
      qty: Number(l.qty),
      rate: Number(l.rate) || 0,
      gst_pct: Number(l.gst_pct) || 0,
      delivery_date: l.delivery_date || null,
      order_id: l.order_id || h.order_id || null,
      order_style_id: l.order_style_id || null,
    }
    const { error } = l.id ? await supabase.from('po_lines').update(row).eq('id', l.id) : await supabase.from('po_lines').insert(row)
    if (error) throw friendly(error)
  }
}

export async function deletePO(id: string) {
  const { error } = await supabase.from('purchase_orders').delete().eq('id', id)
  if (error) throw friendly(error)
}

export async function fetchEvents(docType: string, docId: string): Promise<PurchaseEvent[]> {
  const { data, error } = await supabase.from('purchase_events').select('id, event, note, created_at, by:profiles(full_name)').eq('doc_type', docType).eq('doc_id', docId).order('created_at', { ascending: false })
  if (error) throw error
  return data as unknown as PurchaseEvent[]
}

/* ---------------- GRN ---------------- */

const GRN_SELECT = '*, po:purchase_orders(po_no, delivery_date), vendor:vendors(id, name), warehouse:warehouses(name), by:profiles(full_name), lines:grn_lines(*, item:items(name, uom))'
export async function fetchGRNs(poId?: string): Promise<GRN[]> {
  let q = supabase.from('grns').select(GRN_SELECT)
  if (poId) q = q.eq('po_id', poId)
  const { data, error } = await q.order('created_at', { ascending: false }).limit(500)
  if (error) throw error
  return data as unknown as GRN[]
}
export const postGrn = (p: Record<string, unknown>) => rpc<string>('post_grn', { p })

/* ---------------- Supplier performance (on-time %, rejection %) ---------------- */

export function supplierPerformance(pos: PO[], grns: GRN[], vendors: Vendor[]) {
  return vendors
    .map((v) => {
      const vp = pos.filter((p) => p.vendor_id === v.id && !['draft', 'cancelled', 'rejected', 'pending_approval'].includes(p.status))
      const vg = grns.filter((g) => g.vendor?.id === v.id)
      let onTime = 0
      let delaySum = 0
      vg.forEach((g) => {
        const due = g.po?.delivery_date
        if (!due || g.received_date <= due) onTime++
        else delaySum += Math.round((new Date(g.received_date).getTime() - new Date(due).getTime()) / 86400000)
      })
      const received = vg.reduce((t, g) => t + g.lines.reduce((s, l) => s + Number(l.received_qty), 0), 0)
      const rejected = vg.reduce((t, g) => t + g.lines.reduce((s, l) => s + Number(l.rejected_qty), 0), 0)
      const ordered = vp.reduce((t, p) => t + Number(p.grand_total), 0)
      const billed = vg.reduce((t, g) => t + (Number(g.invoice_amount) || 0), 0)
      const overdue = vp.filter((p) => OPEN_PO.includes(p.status) && p.delivery_date && p.delivery_date < todayISO()).length
      return {
        v,
        pos: vp.length,
        grns: vg.length,
        onTimePct: vg.length ? (onTime / vg.length) * 100 : null,
        avgDelay: vg.length - onTime ? delaySum / (vg.length - onTime) : 0,
        rejectionPct: received ? (rejected / received) * 100 : null,
        ordered,
        billed,
        overdue,
      }
    })
    .filter((x) => x.pos || x.grns)
}

export const PURCHASE_CHANGED = 'ag:purchase-changed'
export const notifyPurchaseChanged = () => window.dispatchEvent(new Event(PURCHASE_CHANGED))
