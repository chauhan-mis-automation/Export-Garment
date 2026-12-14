import { supabase } from './supabase'

/* ---------------- Module 7: Inventory & Warehouse (PDF Page 6) ---------------- */

export const ITEM_CATEGORIES = [
  { value: 'fabric', label: 'Raw fabric' },
  { value: 'trims', label: 'Trims / accessories' },
  { value: 'packing', label: 'Packing material' },
  { value: 'wip', label: 'WIP' },
  { value: 'finished_goods', label: 'Finished goods' },
  { value: 'other', label: 'Other' },
] as const

export const ISSUE_PURPOSES = [
  { value: 'cutting', label: 'Cutting' },
  { value: 'production', label: 'Sewing / production' },
  { value: 'sampling', label: 'Sampling' },
  { value: 'finishing', label: 'Finishing' },
  { value: 'packing', label: 'Packing' },
  { value: 'other', label: 'Other' },
] as const

export const MOVE_LABEL: Record<string, string> = {
  inward: 'Inward (GRN)',
  opening: 'Opening stock',
  issue: 'Issue',
  return: 'Return to store',
  transfer_out: 'Transfer out',
  transfer_in: 'Transfer in',
  adjustment: 'Adjustment',
}

export const INV_VIEW_ROLES = ['super_admin', 'director', 'merchandiser', 'purchase_manager', 'store_manager', 'ppc_manager', 'production_manager', 'cutting_supervisor', 'qc_manager', 'accounts_manager']
export const STORE_ROLES = ['super_admin', 'director', 'store_manager']
export const ITEM_EDIT_ROLES = ['super_admin', 'director', 'purchase_manager', 'store_manager', 'merchandiser']

export type Item = {
  id: string
  item_code: string
  name: string
  category: string
  component_type: string | null
  uom: string
  specification: string | null
  hsn_code: string | null
  gst_pct: number
  min_stock: number
  reorder_qty: number
  roll_tracked: boolean
  default_vendor_id: string | null
  last_rate: number | null
  is_active: boolean
}

export type StockRow = {
  item_id: string
  item_code: string
  name: string
  category: string
  uom: string
  specification: string | null
  min_stock: number
  reorder_qty: number
  roll_tracked: boolean
  last_rate: number | null
  is_active: boolean
  on_hand: number
  reserved: number
  free_qty: number
  quarantine: number
  rejected: number
  value: number
  batches: number
  last_move_at: string | null
}

export type Batch = {
  id: string
  item_id: string
  warehouse_id: string
  location_id: string | null
  order_id: string | null
  roll_no: string | null
  lot_no: string | null
  shade: string | null
  color: string | null
  width: string | null
  gsm: string | null
  supplier_batch: string | null
  qty: number
  rate: number
  status: 'available' | 'quarantine' | 'rejected'
  received_date: string
  last_move_at: string
  item: { id: string; item_code: string; name: string; uom: string; category: string; roll_tracked: boolean } | null
  warehouse: { code: string; name: string } | null
  location: { code: string } | null
  order: { order_no: string } | null
}

export type Warehouse = { id: string; code: string; name: string; address: string | null; is_active: boolean; locations: { id: string; code: string; name: string | null; is_active: boolean }[] }

export type Move = {
  id: number
  batch_id: string | null
  move_type: string
  qty: number
  rate: number
  doc_type: string
  doc_no: string | null
  note: string | null
  created_at: string
  item: { item_code: string; name: string; uom: string } | null
  batch: { roll_no: string | null; lot_no: string | null; shade: string | null } | null
  order: { order_no: string } | null
  by: { full_name: string } | null
}

export type Adjustment = {
  id: string
  adj_no: string
  qty_change: number
  reason: string
  source: string
  status: string
  created_at: string
  decided_at: string | null
  decision_note: string | null
  item: { name: string; uom: string } | null
  batch: { roll_no: string | null; lot_no: string | null; shade: string | null; qty: number } | null
  requester: { full_name: string } | null
}

export type StockCount = { id: string; count_no: string; status: string; created_at: string; submitted_at: string | null; warehouse: { name: string } | null; lines: { id: string }[] }
export type CountLine = { id: string; system_qty: number; counted_qty: number | null; remarks: string | null; batch: Batch | null }

function friendly(e: { code?: string; message: string }) {
  if (e.code === '42501') return new Error('You do not have permission to do this.')
  return new Error(e.message.replace(/^SHADE_MIX: /, ''))
}
export const isShadeMix = (e: unknown) => e instanceof Error && /Different shades\/lots/.test(e.message)

const BATCH_SELECT = '*, item:items(id, item_code, name, uom, category, roll_tracked), warehouse:warehouses(code, name), location:locations(code), order:order_refs_v(order_no)'

export async function fetchStock(): Promise<StockRow[]> {
  const { data, error } = await supabase.from('stock_summary_v').select('*').order('name')
  if (error) throw error.code === '42P01' ? new Error('Run migration 013 in Supabase first.') : error
  return data as StockRow[]
}

export async function fetchBatches(opts: { itemId?: string; orderId?: string; all?: boolean } = {}): Promise<Batch[]> {
  let q = supabase.from('stock_batches').select(BATCH_SELECT)
  if (!opts.all) q = q.gt('qty', 0)
  if (opts.itemId) q = q.eq('item_id', opts.itemId)
  if (opts.orderId) q = q.eq('order_id', opts.orderId)
  const { data, error } = await q.order('received_date', { ascending: false }).limit(2000)
  if (error) throw error
  return data as unknown as Batch[]
}

export async function fetchItems(activeOnly = false): Promise<Item[]> {
  let q = supabase.from('items').select('*')
  if (activeOnly) q = q.eq('is_active', true)
  const { data, error } = await q.order('name')
  if (error) throw error
  return data as Item[]
}

export async function saveItem(id: string | null, row: Partial<Item>) {
  const clean = {
    name: row.name?.trim(),
    category: row.category,
    uom: row.uom,
    specification: row.specification?.trim() || null,
    hsn_code: row.hsn_code?.trim() || null,
    gst_pct: Number(row.gst_pct) || 0,
    min_stock: Number(row.min_stock) || 0,
    reorder_qty: Number(row.reorder_qty) || 0,
    roll_tracked: !!row.roll_tracked,
    default_vendor_id: row.default_vendor_id || null,
    is_active: row.is_active ?? true,
  }
  const { error } = id ? await supabase.from('items').update(clean).eq('id', id) : await supabase.from('items').insert(clean)
  if (error) throw friendly(error)
}

export async function fetchWarehouses(): Promise<Warehouse[]> {
  const { data, error } = await supabase.from('warehouses').select('*, locations(*)').order('code')
  if (error) throw error
  return (data as Warehouse[]).map((w) => ({ ...w, locations: [...w.locations].sort((a, b) => a.code.localeCompare(b.code)) }))
}

export async function saveWarehouse(id: string | null, row: { code: string; name: string; address: string | null; is_active: boolean }) {
  const clean = { code: row.code.trim().toUpperCase(), name: row.name.trim(), address: row.address?.trim() || null, is_active: row.is_active }
  const { error } = id ? await supabase.from('warehouses').update(clean).eq('id', id) : await supabase.from('warehouses').insert(clean)
  if (error) throw error.code === '23505' ? new Error('This warehouse code already exists.') : friendly(error)
}

export async function addLocation(warehouseId: string, code: string, name?: string) {
  const { error } = await supabase.from('locations').insert({ warehouse_id: warehouseId, code: code.trim().toUpperCase(), name: name?.trim() || null })
  if (error) throw error.code === '23505' ? new Error('This rack/bin already exists in the warehouse.') : friendly(error)
}

export async function fetchMoves(opts: { itemId?: string; limit?: number } = {}): Promise<Move[]> {
  let q = supabase
    .from('stock_moves')
    .select('*, item:items(item_code, name, uom), batch:stock_batches(roll_no, lot_no, shade), order:order_refs_v(order_no), by:profiles(full_name)')
  if (opts.itemId) q = q.eq('item_id', opts.itemId)
  const { data, error } = await q.order('id', { ascending: false }).limit(opts.limit ?? 500)
  if (error) throw error
  return data as unknown as Move[]
}

export async function fetchAdjustments(): Promise<Adjustment[]> {
  const { data, error } = await supabase
    .from('stock_adjustments')
    .select('*, item:items(name, uom), batch:stock_batches(roll_no, lot_no, shade, qty), requester:profiles!stock_adjustments_requested_by_fkey(full_name)')
    .order('created_at', { ascending: false })
    .limit(300)
  if (error) throw error
  return data as unknown as Adjustment[]
}

export async function fetchCounts(): Promise<StockCount[]> {
  const { data, error } = await supabase.from('stock_counts').select('*, warehouse:warehouses(name), lines:stock_count_lines(id)').order('created_at', { ascending: false })
  if (error) throw error
  return data as unknown as StockCount[]
}

export async function fetchCountLines(countId: string): Promise<CountLine[]> {
  const { data, error } = await supabase.from('stock_count_lines').select(`*, batch:stock_batches(${BATCH_SELECT})`).eq('count_id', countId)
  if (error) throw error
  return data as unknown as CountLine[]
}

export async function saveCountLine(id: string, counted: number | null, remarks: string | null) {
  const { error } = await supabase.from('stock_count_lines').update({ counted_qty: counted, remarks }).eq('id', id)
  if (error) throw friendly(error)
}

export type IssueDoc = {
  id: string
  issue_no: string
  purpose: string
  issued_to: string | null
  remarks: string | null
  shade_override: string | null
  created_at: string
  order: { order_no: string } | null
  style: { style_no: string } | null
  by: { full_name: string } | null
}
export async function fetchIssues(): Promise<IssueDoc[]> {
  const { data, error } = await supabase
    .from('stock_issues')
    .select('*, order:order_refs_v(order_no), style:order_styles(style_no), by:profiles(full_name)')
    .order('created_at', { ascending: false })
    .limit(300)
  if (error) throw error
  return data as unknown as IssueDoc[]
}

export async function fetchIssueMoves(issueId: string): Promise<Move[]> {
  const { data, error } = await supabase
    .from('stock_moves')
    .select('*, item:items(item_code, name, uom), batch:stock_batches(roll_no, lot_no, shade), order:order_refs_v(order_no), by:profiles(full_name)')
    .eq('doc_type', 'issue')
    .eq('doc_id', issueId)
  if (error) throw error
  return data as unknown as Move[]
}

/** Issue ke liye: order styles (BOM view se — price ke bina) */
export async function fetchIssueTargets() {
  const { data } = await supabase.from('bom_styles_v').select('order_id, order_no, order_style_id, style_no, description, buyer_name').order('order_no', { ascending: false })
  return (data ?? []) as { order_id: string; order_no: string; order_style_id: string; style_no: string; description: string | null; buyer_name: string }[]
}

/* ---------------- RPCs ---------------- */

async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw friendly(error)
  return data as T
}

export const postIssue = (p: Record<string, unknown>) => rpc<string>('post_stock_issue', { p })
export const postReturn = (p: Record<string, unknown>) => rpc<string>('post_stock_return', { p })
export const postOpening = (p: Record<string, unknown>) => rpc<number>('post_opening_stock', { p })
export const transferStock = (batch: string, qty: number, warehouse: string, location: string | null, note?: string) =>
  rpc<string>('transfer_stock', { p_batch: batch, p_qty: qty, p_warehouse: warehouse, p_location: location, p_note: note ?? null })
export const reserveStock = (batch: string, order: string | null) => rpc('reserve_stock', { p_batch: batch, p_order: order })
export const setBatchStatus = (batch: string, status: string) => rpc('set_batch_status', { p_batch: batch, p_status: status })
export const requestAdjustment = (batch: string, change: number, reason: string) => rpc<string>('request_stock_adjustment', { p_batch: batch, p_change: change, p_reason: reason })
export const decideAdjustment = (id: string, approve: boolean, note?: string) => rpc('decide_stock_adjustment', { p_id: id, p_approve: approve, p_note: note ?? null })
export const startCount = (warehouse: string, remarks?: string) => rpc<string>('start_stock_count', { p_warehouse: warehouse, p_remarks: remarks ?? null })
export const submitCount = (id: string) => rpc<number>('submit_stock_count', { p_id: id })

export const batchLabel = (b: Pick<Batch, 'roll_no' | 'lot_no' | 'shade'>) =>
  [b.roll_no && `Roll ${b.roll_no}`, b.lot_no && `Lot ${b.lot_no}`, b.shade && `Shade ${b.shade}`].filter(Boolean).join(' · ') || 'Batch'

export const daysOld = (iso: string) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 86400000))
export const qtyFmt = (n: number | null | undefined, d = 3) => (n == null ? '—' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: d }))
export const inr = (n: number | null | undefined, d = 2) => (n == null ? '—' : '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }))

export const INV_CHANGED = 'ag:inventory-changed'
export const notifyInvChanged = () => window.dispatchEvent(new Event(INV_CHANGED))
