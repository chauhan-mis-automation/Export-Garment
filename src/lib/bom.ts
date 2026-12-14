import { supabase } from './supabase'
import type { QtyMatrix } from './orders'

/* ---------------- Constants (PDF Page 5, Module 5) ---------------- */

export const COMPONENT_TYPES = [
  { value: 'main_fabric', label: 'Main fabric', head: 'fabric' },
  { value: 'lining', label: 'Lining', head: 'fabric' },
  { value: 'interlining', label: 'Interlining', head: 'fabric' },
  { value: 'thread', label: 'Thread', head: 'trims' },
  { value: 'button', label: 'Buttons', head: 'trims' },
  { value: 'zipper', label: 'Zippers', head: 'trims' },
  { value: 'label', label: 'Labels', head: 'trims' },
  { value: 'tag', label: 'Tags', head: 'trims' },
  { value: 'elastic', label: 'Elastic', head: 'trims' },
  { value: 'print_embroidery', label: 'Print / embroidery', head: 'trims' },
  { value: 'packing', label: 'Packing material', head: 'packing' },
  { value: 'other', label: 'Other', head: 'trims' },
] as const
export type ComponentType = (typeof COMPONENT_TYPES)[number]['value']

export const UOMS = ['m', 'yd', 'kg', 'pcs', 'set', 'pair', 'cone', 'roll', 'gross', 'dozen']
/** Ginti wali UOM: requirement upar round (pura piece) */
export const COUNT_UOMS = ['pcs', 'set', 'cone', 'roll', 'gross', 'pair', 'dozen']

export const BOM_STATUSES = [
  { value: 'draft', label: 'Draft', cls: 'bg-linen-200 text-text-strong' },
  { value: 'pending_approval', label: 'Pending approval', cls: 'bg-marigold-100 text-marigold-600' },
  { value: 'approved', label: 'Approved', cls: 'bg-emerald-50 text-emerald-700' },
  { value: 'rejected', label: 'Sent back', cls: 'bg-red-50 text-red-700' },
  { value: 'superseded', label: 'Superseded', cls: 'bg-linen-300 text-text-muted' },
] as const
export const bomStatusLabel = (s: string) => BOM_STATUSES.find((x) => x.value === s)?.label ?? s

export const CMT_HEADS = [
  { key: 'cutting_cost', label: 'Cutting' },
  { key: 'sewing_cost', label: 'Sewing' },
  { key: 'washing_cost', label: 'Washing' },
  { key: 'finishing_cost', label: 'Finishing' },
  { key: 'packing_cost', label: 'Packing (labour)' },
  { key: 'freight_cost', label: 'Freight' },
  { key: 'other_cost', label: 'Other expenses' },
] as const
export type CmtKey = (typeof CMT_HEADS)[number]['key']

export const BOM_VIEW_ROLES = ['super_admin', 'director', 'merchandiser', 'sales_manager', 'accounts_manager', 'purchase_manager', 'store_manager', 'ppc_manager', 'production_manager']
export const BOM_EDIT_ROLES = ['super_admin', 'director', 'merchandiser']
export const COST_VIEW_ROLES = ['super_admin', 'director', 'merchandiser', 'sales_manager', 'accounts_manager']
export const ACTUAL_ROLES = ['super_admin', 'director', 'merchandiser', 'store_manager', 'ppc_manager', 'production_manager']

/* ---------------- Types ---------------- */

export type BomLine = {
  id?: string
  _k?: string
  sort_order: number
  component_type: ComponentType
  item_name: string
  specification: string | null
  uom: string
  consumption: number
  size_consumption: Record<string, number>
  wastage_pct: number
  applies_colors: string[]
  applies_sizes: string[]
  supplier: string | null
  rate: number
  actual_qty: number | null
  actual_note: string | null
}

export type BomCost = Record<CmtKey, number> & {
  bom_id?: string
  overhead_pct: number
  margin_pct: number
  exchange_rate: number
  actual_cmt_cost: number | null
}

export type BomStyle = {
  order_style_id: string
  style_no: string
  buyer_style_no: string | null
  description: string | null
  colors: string[]
  sizes: string[]
  qty_breakdown: QtyMatrix
  total_qty: number
  order_id: string
  order_no: string
  order_status: string
  buyer_po_no: string | null
  ex_factory_date: string | null
  delivery_date: string | null
  currency: string
  buyer_name: string
  bom_id: string | null
  bom_no: string | null
  revision_no: number | null
  bom_status: string | null
  bom_updated_at: string | null
  approved_bom_id: string | null
}

export type Bom = {
  id: string
  bom_no: string
  revision_no: number
  is_latest: boolean
  order_id: string
  order_style_id: string
  status: string
  material_currency: string
  notes: string | null
  revision_note: string | null
  submitted_at: string | null
  approved_at: string | null
  decision_note: string | null
  created_at: string
  updated_at: string
  approver: { full_name: string } | null
  lines: BomLine[]
  cost: BomCost | null
}

export type BomEvent = { id: number; event: string; note: string | null; created_at: string; by: { full_name: string } | null }

/* ---------------- Calculations (SQL bom_requirements jaisa hi formula) ---------------- */

export type LineCalc = { orderQty: number; base: number; wastage: number; required: number; estCost: number; actualCost: number | null; variance: number | null }

export function lineCalc(l: BomLine, qb: QtyMatrix): LineCalc {
  let qty = 0
  let base = 0
  for (const [color, sizes] of Object.entries(qb ?? {})) {
    if (l.applies_colors.length && !l.applies_colors.includes(color)) continue
    for (const [size, q] of Object.entries(sizes ?? {})) {
      if (l.applies_sizes.length && !l.applies_sizes.includes(size)) continue
      const n = Number(q) || 0
      const cons = l.size_consumption?.[size] != null && String(l.size_consumption[size]) !== '' ? Number(l.size_consumption[size]) : Number(l.consumption) || 0
      qty += n
      base += n * cons
    }
  }
  const raw = base * (1 + (Number(l.wastage_pct) || 0) / 100)
  const required = COUNT_UOMS.includes(l.uom) ? Math.ceil(raw - 1e-9) : Math.round(raw * 1000) / 1000
  const rate = Number(l.rate) || 0
  const actual = l.actual_qty == null ? null : Number(l.actual_qty)
  return {
    orderQty: qty,
    base: Math.round(base * 1000) / 1000,
    wastage: Math.round((required - base) * 1000) / 1000,
    required,
    estCost: Math.round(required * rate * 100) / 100,
    actualCost: actual == null ? null : Math.round(actual * rate * 100) / 100,
    variance: actual == null ? null : Math.round((actual - required) * 1000) / 1000,
  }
}

const r2 = (n: number) => Math.round(n * 100) / 100

export type CostCalc = {
  qty: number
  fabric: number
  trims: number
  packingMat: number
  cmt: number
  total: number
  overhead: number
  costMat: number // per pc, material currency (incl. overhead)
  costSell: number // per pc, selling currency
  target: number // suggested price at target margin, selling currency
  price: number | null // order price, selling currency
  gm: number | null // per pc, selling currency
  gmPct: number | null // of price
  revenue: number | null
  costTotal: number
  // actual
  actualMaterial: number | null // per pc
  actualCostSell: number | null
  actualGmPct: number | null
  actualComplete: boolean
}

/** Cost sheet: material BOM se, CMT heads per pc, overhead %, exchange rate → selling currency */
export function costCalc(lines: BomLine[], cost: BomCost | null, qb: QtyMatrix, totalQty: number, price: number | null): CostCalc {
  const qty = totalQty || 0
  const c = cost ?? ({ overhead_pct: 0, margin_pct: 0, exchange_rate: 1, actual_cmt_cost: null } as BomCost)
  const per = { fabric: 0, trims: 0, packing: 0 }
  let actualMat = 0
  let actualAll = lines.length > 0
  for (const l of lines) {
    const x = lineCalc(l, qb)
    const head = COMPONENT_TYPES.find((t) => t.value === l.component_type)?.head ?? 'trims'
    per[head] += qty ? x.estCost / qty : 0
    if (x.actualCost == null) {
      actualAll = false
      actualMat += qty ? x.estCost / qty : 0
    } else actualMat += qty ? x.actualCost / qty : 0
  }
  const cmt = CMT_HEADS.reduce((t, h) => t + (Number(c[h.key]) || 0), 0)
  const total = per.fabric + per.trims + per.packing + cmt
  const overhead = (total * (Number(c.overhead_pct) || 0)) / 100
  const rate = Number(c.exchange_rate) > 0 ? Number(c.exchange_rate) : 1
  const costMat = total + overhead
  const costSell = costMat / rate
  const gm = price != null ? price - costSell : null
  const actCmt = c.actual_cmt_cost != null ? Number(c.actual_cmt_cost) : cmt
  const actTotal = actualMat + actCmt
  const actualCostSell = lines.length ? (actTotal * (1 + (Number(c.overhead_pct) || 0) / 100)) / rate : null
  return {
    qty,
    fabric: r2(per.fabric),
    trims: r2(per.trims),
    packingMat: r2(per.packing),
    cmt: r2(cmt),
    total: r2(total),
    overhead: r2(overhead),
    costMat: r2(costMat),
    costSell: r2(costSell),
    target: r2(costSell * (1 + (Number(c.margin_pct) || 0) / 100)),
    price,
    gm: gm == null ? null : r2(gm),
    gmPct: gm == null || !price ? null : (gm / price) * 100,
    revenue: price == null ? null : r2(price * qty),
    costTotal: r2(costSell * qty),
    actualMaterial: lines.length ? r2(actualMat) : null,
    actualCostSell: actualCostSell == null ? null : r2(actualCostSell),
    actualGmPct: actualCostSell == null || !price ? null : ((price - actualCostSell) / price) * 100,
    actualComplete: actualAll && c.actual_cmt_cost != null,
  }
}

/* ---------------- Queries ---------------- */

export async function fetchBomStyles(): Promise<BomStyle[]> {
  const { data, error } = await supabase.from('bom_styles_v').select('*').order('order_no', { ascending: false }).order('sort_order')
  if (error) throw error.code === '42P01' ? new Error('Run migration 012 in Supabase first.') : error
  return data as BomStyle[]
}

const BOM_SELECT = '*, approver:profiles!boms_approved_by_fkey(full_name), lines:bom_lines(*), cost:bom_costs(*)'

function norm(b: Bom & { cost: BomCost | BomCost[] | null }): Bom {
  return {
    ...b,
    cost: Array.isArray(b.cost) ? (b.cost[0] ?? null) : b.cost,
    lines: [...(b.lines ?? [])].sort((x, y) => x.sort_order - y.sort_order).map((l) => ({ ...l, size_consumption: l.size_consumption ?? {} })),
  }
}

export async function fetchBom(id: string): Promise<Bom | null> {
  const { data, error } = await supabase.from('boms').select(BOM_SELECT).eq('id', id).maybeSingle()
  if (error) throw error
  return data ? norm(data as never) : null
}

/** Reports ke liye: har style ka latest (ya approved) BOM */
export async function fetchAllBoms(): Promise<Bom[]> {
  const { data, error } = await supabase.from('boms').select(BOM_SELECT).neq('status', 'superseded').order('created_at', { ascending: false })
  if (error) throw error
  return (data as never[]).map(norm)
}

export async function fetchRevisions(bomNo: string) {
  const { data, error } = await supabase.from('boms').select('id, revision_no, status, is_latest, revision_note, approved_at, created_at').eq('bom_no', bomNo).order('revision_no', { ascending: false })
  if (error) throw error
  return data as { id: string; revision_no: number; status: string; is_latest: boolean; revision_note: string | null; approved_at: string | null; created_at: string }[]
}

export async function fetchBomEvents(bomNo: string): Promise<(BomEvent & { revision_no: number })[]> {
  const { data, error } = await supabase
    .from('bom_events')
    .select('id, event, note, created_at, by:profiles(full_name), bom:boms!inner(bom_no, revision_no)')
    .eq('bom.bom_no', bomNo)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data as unknown as (BomEvent & { bom: { revision_no: number } })[]).map((e) => ({ ...e, revision_no: e.bom.revision_no }))
}

/** Price sirf costing roles ko (orders table) */
export async function fetchStylePrices(orderIds: string[]): Promise<Record<string, { price: number | null; currency: string }>> {
  if (!orderIds.length) return {}
  const { data, error } = await supabase.from('order_styles').select('id, unit_price, order:orders(currency)').in('order_id', orderIds)
  if (error) return {}
  return Object.fromEntries(
    (data as unknown as { id: string; unit_price: number | null; order: { currency: string } | null }[]).map((s) => [s.id, { price: s.unit_price == null ? null : Number(s.unit_price), currency: s.order?.currency ?? '' }]),
  )
}

/* ---------------- Mutations ---------------- */

function friendly(error: { code?: string; message: string }) {
  if (error.code === '42501') return new Error('You do not have permission to do this.')
  return new Error(error.message)
}

export async function createBom(orderStyleId: string, orderId: string): Promise<string> {
  const { data, error } = await supabase.from('boms').insert({ order_style_id: orderStyleId, order_id: orderId }).select('id').single()
  if (error) throw friendly(error)
  return data.id as string
}

export async function saveBom(b: Bom, lines: BomLine[], cost: BomCost | null, header: { notes: string | null; material_currency: string }) {
  const { error: hErr } = await supabase.from('boms').update(header).eq('id', b.id)
  if (hErr) throw friendly(hErr)
  const keep = lines.filter((l) => l.id).map((l) => l.id!)
  const gone = b.lines.filter((l) => l.id && !keep.includes(l.id)).map((l) => l.id!)
  if (gone.length) {
    const { error } = await supabase.from('bom_lines').delete().in('id', gone)
    if (error) throw friendly(error)
  }
  const rows = lines.map((l, i) => ({
    ...(l.id ? { id: l.id } : {}),
    bom_id: b.id,
    sort_order: i + 1,
    component_type: l.component_type,
    item_name: l.item_name.trim(),
    specification: l.specification?.trim() || null,
    uom: l.uom,
    consumption: Number(l.consumption) || 0,
    size_consumption: Object.fromEntries(Object.entries(l.size_consumption ?? {}).filter(([, v]) => v !== null && String(v) !== '').map(([k, v]) => [k, Number(v)])),
    wastage_pct: Number(l.wastage_pct) || 0,
    applies_colors: l.applies_colors,
    applies_sizes: l.applies_sizes,
    supplier: l.supplier?.trim() || null,
    rate: Number(l.rate) || 0,
  }))
  const upd = rows.filter((r) => 'id' in r)
  const ins = rows.filter((r) => !('id' in r))
  if (upd.length) {
    const { error } = await supabase.from('bom_lines').upsert(upd)
    if (error) throw friendly(error)
  }
  if (ins.length) {
    const { error } = await supabase.from('bom_lines').insert(ins)
    if (error) throw friendly(error)
  }
  if (cost) {
    const row = {
      bom_id: b.id,
      ...Object.fromEntries(CMT_HEADS.map((h) => [h.key, Number(cost[h.key]) || 0])),
      overhead_pct: Number(cost.overhead_pct) || 0,
      margin_pct: Number(cost.margin_pct) || 0,
      exchange_rate: Number(cost.exchange_rate) > 0 ? Number(cost.exchange_rate) : 1,
      updated_at: new Date().toISOString(),
    }
    const { error } = await supabase.from('bom_costs').upsert(row)
    if (error) throw friendly(error)
  }
}

export async function bomAction(id: string, action: 'submit' | 'approve' | 'reject' | 'revise', note?: string): Promise<string> {
  const { data, error } = await supabase.rpc('bom_action', { p_id: id, p_action: action, p_note: note ?? null })
  if (error) throw friendly(error)
  return data as string
}

export async function deleteBom(id: string) {
  const { error } = await supabase.from('boms').delete().eq('id', id)
  if (error) throw friendly(error)
}

export async function copyBomLines(to: string, from: string) {
  const { data, error } = await supabase.rpc('copy_bom_lines', { p_to: to, p_from: from })
  if (error) throw friendly(error)
  return data as number
}

export async function saveActuals(bomId: string, rows: { id: string; actual_qty: number | null; actual_note: string | null }[], cmt?: number | null) {
  const { error } = await supabase.rpc('set_bom_actuals', { p_bom: bomId, p: rows, p_cmt: cmt ?? null })
  if (error) throw friendly(error)
}

export const BOM_CHANGED = 'ag:bom-changed'
export const notifyBomChanged = () => window.dispatchEvent(new Event(BOM_CHANGED))

export const fmtQty = (n: number | null | undefined, d = 2) => (n == null ? '—' : n.toLocaleString('en-IN', { maximumFractionDigits: d }))

export async function fetchBomStyle(orderStyleId: string): Promise<BomStyle | null> {
  const { data, error } = await supabase.from('bom_styles_v').select('*').eq('order_style_id', orderStyleId).maybeSingle()
  if (error) throw error
  return data as BomStyle | null
}

export const MATERIAL_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP']
