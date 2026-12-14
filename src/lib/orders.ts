import { logDocAccess, supabase } from './supabase'

/* ---------------- Constants (PDF Page 4, Module 2) ---------------- */

export const ORDER_STATUSES = [
  { value: 'draft', label: 'Draft', cls: 'bg-linen-200 text-text-strong', dot: 'bg-text-muted' },
  { value: 'confirmed', label: 'Confirmed', cls: 'bg-ink-50 text-ink-700', dot: 'bg-ink-500' },
  { value: 'development', label: 'Development', cls: 'bg-violet-50 text-violet-700', dot: 'bg-violet-500' },
  { value: 'material_planning', label: 'Material Planning', cls: 'bg-cyan-50 text-cyan-700', dot: 'bg-cyan-500' },
  { value: 'production', label: 'Production', cls: 'bg-marigold-100 text-marigold-600', dot: 'bg-marigold-400' },
  { value: 'qc', label: 'QC', cls: 'bg-orange-50 text-orange-700', dot: 'bg-orange-500' },
  { value: 'packing', label: 'Packing', cls: 'bg-sky-50 text-sky-700', dot: 'bg-sky-500' },
  { value: 'shipped', label: 'Shipped', cls: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  { value: 'closed', label: 'Closed', cls: 'bg-linen-300 text-text-muted', dot: 'bg-text-muted' },
] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]['value']
export const ACTIVE_ORDER_STATUSES: OrderStatus[] = ['confirmed', 'development', 'material_planning', 'production', 'qc', 'packing']

export const SHIPMENT_MODES = [
  { value: 'sea', label: 'Sea' },
  { value: 'air', label: 'Air' },
  { value: 'courier', label: 'Courier' },
  { value: 'road', label: 'Road' },
] as const

export const ORDER_DOC_CATEGORIES = [
  { value: 'buyer_po', label: 'Buyer PO' },
  { value: 'tech_pack', label: 'Tech pack' },
  { value: 'approval', label: 'Approval' },
  { value: 'costing', label: 'Costing' },
  { value: 'other', label: 'Other' },
] as const
export type OrderDocCategory = (typeof ORDER_DOC_CATEGORIES)[number]['value']

export const SEASON_SUGGESTIONS = ['SS27', 'AW27', 'SS28', 'Spring/Summer', 'Autumn/Winter', 'Holiday', 'Core / Basic']
export const SIZE_PRESETS = [
  { label: 'S – XXL', sizes: ['S', 'M', 'L', 'XL', 'XXL'] },
  { label: 'XS – XL', sizes: ['XS', 'S', 'M', 'L', 'XL'] },
  { label: 'Kids 2Y – 12Y', sizes: ['2Y', '4Y', '6Y', '8Y', '10Y', '12Y'] },
  { label: 'Baby 0–24M', sizes: ['0-3M', '3-6M', '6-12M', '12-18M', '18-24M'] },
  { label: 'Waist 28 – 38', sizes: ['28', '30', '32', '34', '36', '38'] },
]

export const ORDER_VIEW_ROLES = ['super_admin', 'director', 'sales_manager', 'merchandiser', 'ppc_manager', 'accounts_manager']
export const ORDER_EDIT_ROLES = ['super_admin', 'director', 'sales_manager', 'merchandiser']
export const ORDER_APPROVE_ROLES = ['super_admin', 'director']

export const orderStatusLabel = (s: string) => ORDER_STATUSES.find((x) => x.value === s)?.label ?? s

/* ---------------- Types ---------------- */

export type QtyMatrix = Record<string, Record<string, number>>

export type OrderStyle = {
  id?: string
  style_no?: string
  buyer_style_no: string | null
  description: string | null
  season: string | null
  collection: string | null
  fabric_type: string | null
  product_category: string | null
  unit_price: number | null
  colors: string[]
  sizes: string[]
  qty_breakdown: QtyMatrix
  total_qty?: number
  sort_order?: number
}

export type OrderShipment = {
  shipment_no?: number
  ex_factory_date: string | null
  qty: number | null
  shipment_mode: string | null
  destination: string | null
  remarks: string | null
}

export type Order = {
  id: string
  order_no: string
  buyer_id: string
  enquiry_id: string | null
  quotation_id: string | null
  buyer_po_no: string | null
  po_date: string | null
  confirmation_date: string | null
  currency: string
  payment_terms: string | null
  incoterm: string | null
  shipment_mode: string | null
  destination: string | null
  delivery_date: string | null
  ex_factory_date: string | null
  merchandiser_id: string | null
  remarks: string | null
  status: OrderStatus
  version_no: number
  total_qty: number
  total_value: number
  created_at: string
  buyer: { id: string; legal_name: string; country: string } | null
  enquiry: { id: string; enquiry_no: string } | null
  quotation: { id: string; quotation_no: string; revision_no: number } | null
  merchandiser: { id: string; full_name: string } | null
  styles: OrderStyle[]
  shipments: OrderShipment[]
  amendments?: { id: string; status: string }[]
}

export type OrderDocument = {
  id: string
  order_id: string
  category: OrderDocCategory
  file_name: string
  file_path: string
  mime_type: string | null
  size_bytes: number | null
  created_at: string
}

export type OrderEvent = { id: number; event: string; note: string | null; created_at: string; by: { full_name: string } | null }

export type Snapshot = { order: Partial<Order>; styles: OrderStyle[]; shipments: OrderShipment[] }

export type Amendment = {
  id: string
  order_id: string
  from_version: number
  to_version: number
  reason: string
  previous: Snapshot
  proposed: Snapshot
  status: 'pending' | 'approved' | 'rejected'
  requested_at: string
  decided_at: string | null
  decision_note: string | null
  requester: { full_name: string } | null
  decider: { full_name: string } | null
  order?: { id: string; order_no: string; buyer: { legal_name: string } | null } | null
}

const SELECT = `*,
  buyer:buyers(id, legal_name, country),
  enquiry:enquiries(id, enquiry_no),
  quotation:quotations(id, quotation_no, revision_no),
  merchandiser:profiles!orders_merchandiser_id_fkey(id, full_name),
  styles:order_styles(*),
  shipments:order_shipments(shipment_no, ex_factory_date, qty, shipment_mode, destination, remarks),
  amendments:order_amendments(id, status)`

function friendly(error: { code?: string; message: string }) {
  if (error.code === '42501') return new Error('You do not have permission to do this.')
  return new Error(error.message)
}

const sortChildren = (o: Order) => {
  o.styles?.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
  o.shipments?.sort((a, b) => (a.shipment_no ?? 0) - (b.shipment_no ?? 0))
  return o
}

/* ---------------- Queries ---------------- */

export async function fetchOrders(opts?: { enquiryId?: string; quotationId?: string }): Promise<Order[]> {
  let q = supabase.from('orders').select(SELECT)
  if (opts?.enquiryId) q = q.eq('enquiry_id', opts.enquiryId)
  if (opts?.quotationId) q = q.eq('quotation_id', opts.quotationId)
  const { data, error } = await q.order('created_at', { ascending: false })
  if (error) throw error
  return (data as unknown as Order[]).map(sortChildren)
}

export async function fetchOrder(id: string): Promise<Order | null> {
  const { data, error } = await supabase.from('orders').select(SELECT).eq('id', id).maybeSingle()
  if (error) throw error
  return data ? sortChildren(data as unknown as Order) : null
}

export async function fetchOrderEvents(id: string): Promise<OrderEvent[]> {
  const { data, error } = await supabase
    .from('order_events')
    .select('id, event, note, created_at, by:profiles(full_name)')
    .eq('order_id', id)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data as unknown as OrderEvent[]
}

const AMEND_SELECT = `*, requester:profiles!order_amendments_requested_by_fkey(full_name), decider:profiles!order_amendments_decided_by_fkey(full_name)`

export async function fetchAmendments(orderId?: string): Promise<Amendment[]> {
  let q = supabase.from('order_amendments').select(`${AMEND_SELECT}, order:orders(id, order_no, buyer:buyers(legal_name))`)
  if (orderId) q = q.eq('order_id', orderId)
  const { data, error } = await q.order('requested_at', { ascending: false })
  if (error) throw error
  return data as unknown as Amendment[]
}

export async function fetchMerchandisers(): Promise<{ id: string; full_name: string }[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, role:roles!inner(code)')
    .eq('is_active', true)
    .in('role.code', ORDER_EDIT_ROLES)
    .order('full_name')
  if (error) throw error
  return (data ?? []).map((p) => ({ id: p.id as string, full_name: p.full_name as string }))
}

export async function countActiveOrders() {
  const { count, error } = await supabase.from('orders').select('id', { count: 'exact', head: true }).in('status', ACTIVE_ORDER_STATUSES)
  return error ? null : (count ?? 0)
}

export async function countPendingAmendments() {
  const { count, error } = await supabase.from('order_amendments').select('id', { count: 'exact', head: true }).eq('status', 'pending')
  return error ? 0 : (count ?? 0)
}

/* ---------------- Mutations ---------------- */

export type OrderHeaderInput = {
  buyer_id: string
  enquiry_id?: string | null
  quotation_id?: string | null
  buyer_po_no: string | null
  po_date: string | null
  confirmation_date: string | null
  currency: string
  payment_terms: string | null
  incoterm: string | null
  shipment_mode: string | null
  destination: string | null
  delivery_date: string | null
  ex_factory_date: string | null
  merchandiser_id: string | null
  remarks: string | null
}

export async function saveOrder(id: string | null, order: OrderHeaderInput, styles: OrderStyle[], shipments: OrderShipment[]): Promise<string> {
  const { data, error } = await supabase.rpc('save_order', { p_id: id, p_order: order, p_styles: styles, p_shipments: shipments })
  if (error) throw friendly(error)
  return data as string
}

export async function requestAmendment(id: string, reason: string, order: OrderHeaderInput, styles: OrderStyle[], shipments: OrderShipment[]) {
  const { error } = await supabase.rpc('request_order_amendment', { p_id: id, p_reason: reason, p_order: order, p_styles: styles, p_shipments: shipments })
  if (error) throw friendly(error)
}

export async function decideAmendment(id: string, approve: boolean, note?: string) {
  const { error } = await supabase.rpc('decide_order_amendment', { p_amendment_id: id, p_approve: approve, p_note: note?.trim() || null })
  if (error) throw friendly(error)
}

export async function setOrderStatus(id: string, status: OrderStatus, note?: string) {
  const { error } = await supabase.rpc('set_order_status', { p_id: id, p_status: status, p_note: note?.trim() || null })
  if (error) throw friendly(error)
}

export async function deleteOrder(id: string) {
  const { error } = await supabase.from('orders').delete().eq('id', id)
  if (error) throw friendly(error)
}

/* ---------------- Documents ---------------- */

const BUCKET = 'order-files'

export async function fetchOrderDocuments(orderId: string): Promise<OrderDocument[]> {
  const { data, error } = await supabase.from('order_documents').select('*').eq('order_id', orderId).order('created_at')
  if (error) throw error
  return data as OrderDocument[]
}

export async function uploadOrderDocument(orderId: string, file: File, category: OrderDocCategory) {
  if (file.size > 20 * 1024 * 1024) throw new Error(`${file.name}: files larger than 20 MB are not allowed.`)
  const safe = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80)
  const path = `${orderId}/${crypto.randomUUID()}-${safe}`
  const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined })
  if (upErr) throw new Error(`${file.name}: upload failed (${upErr.message})`)
  const { error } = await supabase
    .from('order_documents')
    .insert({ order_id: orderId, category, file_name: file.name, file_path: path, mime_type: file.type || null, size_bytes: file.size })
  if (error) {
    await supabase.storage.from(BUCKET).remove([path])
    throw friendly(error)
  }
}

export async function deleteOrderDocument(d: OrderDocument) {
  const { error } = await supabase.from('order_documents').delete().eq('id', d.id)
  if (error) throw friendly(error)
  await supabase.storage.from(BUCKET).remove([d.file_path])
}

export async function orderDocumentUrl(d: OrderDocument, download = false) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(d.file_path, 3600, download ? { download: d.file_name } : undefined)
  if (error) throw new Error('Could not open file: ' + error.message)
  logDocAccess(BUCKET, d.file_path, d.file_name, download)
  return data.signedUrl
}

/* ---------------- Helpers ---------------- */

export const matrixTotal = (m: QtyMatrix) =>
  Object.values(m ?? {}).reduce((t, row) => t + Object.values(row ?? {}).reduce((a, b) => a + (Number(b) || 0), 0), 0)

export const ORDERS_CHANGED = 'ag:orders-changed'
export const notifyOrdersChanged = () => window.dispatchEvent(new Event(ORDERS_CHANGED))
