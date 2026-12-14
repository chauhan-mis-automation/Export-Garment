import { supabase } from './supabase'

/* ---------------- Module 14: Export Documentation & Shipment + Module 15: Accounts & Finance ---------------- */

export const SHIP_VIEW_ROLES = ['super_admin', 'director', 'export_manager', 'merchandiser', 'accounts_manager', 'packing_team', 'sales_manager', 'qc_manager']
export const SHIP_EDIT_ROLES = ['super_admin', 'director', 'export_manager']
export const SHIP_CREATE_ROLES = ['super_admin', 'director', 'export_manager', 'merchandiser']
export const FIN_VIEW_ROLES = ['super_admin', 'director', 'accounts_manager', 'export_manager', 'sales_manager']
export const INV_EDIT_ROLES = ['super_admin', 'director', 'accounts_manager', 'export_manager']
export const ACC_ROLES = ['super_admin', 'director', 'accounts_manager']
export const PAYABLE_VIEW_ROLES = ['super_admin', 'director', 'accounts_manager', 'purchase_manager']
export const PROFIT_ROLES = ['super_admin', 'director', 'accounts_manager']

export const SHIP_STATUSES = [
  { value: 'planning', label: 'Planning', cls: 'bg-linen-200 text-text-strong' },
  { value: 'booked', label: 'Booked', cls: 'bg-violet-50 text-violet-700' },
  { value: 'ready', label: 'Ready', cls: 'bg-ink-50 text-ink-700' },
  { value: 'released', label: 'Released', cls: 'bg-cyan-50 text-cyan-700' },
  { value: 'dispatched', label: 'Dispatched', cls: 'bg-emerald-50 text-emerald-700' },
  { value: 'on_board', label: 'On board', cls: 'bg-emerald-50 text-emerald-700' },
  { value: 'arrived', label: 'Arrived', cls: 'bg-emerald-100 text-emerald-800' },
  { value: 'delivered', label: 'Delivered', cls: 'bg-emerald-600 text-white' },
  { value: 'cancelled', label: 'Cancelled', cls: 'bg-linen-300 text-text-muted' },
] as const
export const DOC_STATUSES = [
  { value: 'pending', label: 'Pending', cls: 'bg-marigold-100 text-marigold-600' },
  { value: 'prepared', label: 'Prepared', cls: 'bg-ink-50 text-ink-700' },
  { value: 'submitted', label: 'Submitted', cls: 'bg-violet-50 text-violet-700' },
  { value: 'approved', label: 'Approved / OK', cls: 'bg-emerald-50 text-emerald-700' },
  { value: 'discrepancy', label: 'Discrepancy', cls: 'bg-red-50 text-red-700' },
  { value: 'na', label: 'Not needed', cls: 'bg-linen-200 text-text-muted' },
] as const
export const MODES = [
  { value: 'sea', label: 'Sea' },
  { value: 'air', label: 'Air' },
  { value: 'road', label: 'Road' },
  { value: 'courier', label: 'Courier' },
] as const
export const SB_STATUSES = ['Not filed', 'Filed', 'Let export order (LEO)', 'Closed / EGM filed']
export const TAX_MODES = [
  { value: 'export_lut', label: 'Export under LUT (no IGST)' },
  { value: 'igst', label: 'IGST' },
  { value: 'cgst_sgst', label: 'CGST + SGST (same state)' },
  { value: 'none', label: 'No tax' },
] as const
export const EXPENSE_CATS = ['freight', 'packing', 'production', 'job_work', 'testing', 'courier', 'commission', 'other']
export const BILL_CATS = ['material', 'job_work', 'freight', 'packing', 'service', 'other']
export const PAY_MODES = ['TT / SWIFT', 'NEFT', 'RTGS', 'Cheque', 'LC', 'UPI', 'Cash']

export type Shipment = {
  id: string
  shipment_no: string
  buyer_id: string
  mode: string
  incoterm: string | null
  status: string
  release_status: string | null
  release_note: string | null
  released_at: string | null
  forwarder: string | null
  forwarder_contact: string | null
  shipping_line: string | null
  booking_no: string | null
  booking_date: string | null
  vessel_flight: string | null
  voyage: string | null
  container_type: string | null
  container_no: string | null
  seal_no: string | null
  vehicle_no: string | null
  port_loading: string | null
  port_discharge: string | null
  final_destination: string | null
  cutoff_date: string | null
  etd: string | null
  eta: string | null
  dispatch_date: string | null
  on_board_date: string | null
  delivered_date: string | null
  shipping_bill_no: string | null
  shipping_bill_date: string | null
  shipping_bill_status: string | null
  bl_awb_no: string | null
  bl_awb_date: string | null
  eway_bill_no: string | null
  lut_ref: string | null
  coo_no: string | null
  inspection_cert_ref: string | null
  shipping_instructions: string | null
  remarks: string | null
  created_at: string
  buyer: { legal_name: string; country: string | null } | null
}
export type ShipDoc = { id: string; shipment_id: string; doc_type: string; label: string; required: boolean; status: string; ref_no: string | null; doc_date: string | null; discrepancy: string | null; remarks: string | null; sort_order: number; updated_at: string }
export type ShipEvent = { id: number; event: string; note: string | null; created_at: string; by: { full_name: string } | null }
export type Readiness = { check_code: string; label: string; ok: boolean; detail: string }

export type Invoice = {
  id: string
  invoice_no: string
  inv_type: 'proforma' | 'commercial'
  buyer_id: string
  order_id: string | null
  shipment_id: string | null
  invoice_date: string
  due_date: string | null
  currency: string
  exchange_rate: number
  incoterm: string | null
  payment_terms: string | null
  tax_mode: string
  tax_pct: number
  lut_ref: string | null
  bank_details: string | null
  notes: string | null
  subtotal: number
  tax_amount: number
  total: number
  status: 'draft' | 'issued' | 'cancelled'
  cancel_reason: string | null
  created_at: string
  buyer: { legal_name: string; country: string | null; address: string | null } | null
  order: { order_no: string; buyer_po_no: string | null } | null
  shipment: { shipment_no: string } | null
}
export type InvLine = { id?: string; sort_order: number; order_id: string | null; order_style_id: string | null; description: string; hsn_code: string | null; qty: number; uom: string; rate: number; amount?: number }
export type InvBalance = { id: string; invoice_no: string; inv_type: string; buyer_id: string; buyer_name: string; order_id: string | null; order_no: string | null; shipment_id: string | null; invoice_date: string; due_date: string | null; currency: string; exchange_rate: number; total: number; total_inr: number; status: string; paid: number; balance: number; balance_inr: number; days_overdue: number; bucket: string; realized_inr: number; last_receipt: string | null }
export type Receipt = { id: string; receipt_no: string; buyer_id: string; order_id: string | null; receipt_date: string; receipt_type: string; currency: string; amount: number; exchange_rate: number; amount_inr: number; bank_charges: number; mode: string | null; bank_name: string | null; bank_ref: string | null; realization_ref: string | null; realization_date: string | null; remarks: string | null; created_at: string; buyer: { legal_name: string } | null; allocations: { invoice_id: string; amount: number; invoice: { invoice_no: string } | null }[] }
export type VendorBill = { id: string; bill_ref: string; vendor_id: string; bill_no: string; bill_date: string; due_date: string | null; po_id: string | null; grn_id: string | null; order_id: string | null; category: string; amount: number; tax_amount: number; total: number; remarks: string | null; vendor_name: string; po_no: string | null; order_no: string | null; paid: number; balance: number; pay_status: string; days_overdue: number }
export type VendorPayment = { id: string; payment_no: string; vendor_id: string; bill_id: string | null; payment_date: string; amount: number; mode: string | null; ref_no: string | null; remarks: string | null; vendor: { name: string } | null; bill: { bill_ref: string; bill_no: string } | null }
export type Expense = { id: string; order_id: string; expense_date: string; category: string; description: string | null; amount_inr: number; vendor_id: string | null; ref_no: string | null; order: { order_no: string } | null }
export type Profit = { order_id: string; order_no: string; buyer_name: string; status: string; currency: string; total_qty: number; order_value: number; fx: number; est_revenue_inr: number; est_material_inr: number; est_cmt_inr: number; est_overhead_inr: number; est_cost_inr: number; est_profit_inr: number; invoiced_inr: number; received_inr: number; actual_material_inr: number; expenses_inr: number; vendor_services_inr: number; actual_cost_inr: number; actual_profit_inr: number; shipped_qty: number }
export type Rate = { rate_date: string; currency: string; rate_inr: number; source: string | null }

function friendly(e: { code?: string; message: string }) {
  if (e.code === '42501') return new Error('You do not have permission to do this.')
  if (e.code === '23505') return new Error('This already exists (duplicate number).')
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
export const money = (n: number | null | undefined, cur = 'INR', d = 2) =>
  n == null ? '—' : `${cur === 'INR' ? '₹' : cur + ' '}${Number(n).toLocaleString(cur === 'INR' ? 'en-IN' : 'en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`
export const EXP_CHANGED = 'exp-changed'
export const notifyExpChanged = () => window.dispatchEvent(new Event(EXP_CHANGED))

/* shipments */
const SHIP_SELECT = '*, buyer:buyers(legal_name, country)'
export const fetchShipments = () => q<Shipment[]>(supabase.from('shipments').select(SHIP_SELECT).order('created_at', { ascending: false }))
export const fetchShipment = (id: string) => q<Shipment | null>(supabase.from('shipments').select(SHIP_SELECT).eq('id', id).maybeSingle())
export const createShipment = (p: Record<string, unknown>) => rpc<string>('create_shipment', { p })
export async function saveShipment(id: string, f: Partial<Shipment>) {
  const allowed = ['mode', 'incoterm', 'forwarder', 'forwarder_contact', 'shipping_line', 'booking_no', 'booking_date', 'vessel_flight', 'voyage', 'container_type', 'container_no', 'seal_no', 'vehicle_no', 'port_loading', 'port_discharge', 'final_destination', 'cutoff_date', 'etd', 'eta', 'shipping_bill_no', 'shipping_bill_date', 'shipping_bill_status', 'bl_awb_no', 'bl_awb_date', 'eway_bill_no', 'lut_ref', 'coo_no', 'inspection_cert_ref', 'shipping_instructions', 'remarks'] as const
  const row: Record<string, unknown> = {}
  allowed.forEach((k) => (row[k] = (f[k] as string | null) === '' ? null : f[k]))
  await q(supabase.from('shipments').update(row).eq('id', id))
}
export const shipmentAction = (id: string, action: string, note?: string, date?: string) => rpc('shipment_action', { p_id: id, p_action: action, p_note: note ?? null, p_date: date || null })
export const fetchShipDocs = (id: string) => q<ShipDoc[]>(supabase.from('shipment_documents').select('*').eq('shipment_id', id).order('sort_order'))
export const fetchAllShipDocs = () => q<ShipDoc[]>(supabase.from('shipment_documents').select('*').in('status', ['pending', 'discrepancy', 'prepared', 'submitted']))
export async function saveShipDoc(d: Partial<ShipDoc> & { id: string }) {
  await q(supabase.from('shipment_documents').update({ status: d.status, ref_no: d.ref_no || null, doc_date: d.doc_date || null, discrepancy: d.discrepancy || null, remarks: d.remarks || null, required: d.required, updated_at: new Date().toISOString() }).eq('id', d.id))
}
export const addShipDoc = (shipment: string, label: string) => q(supabase.from('shipment_documents').insert({ shipment_id: shipment, doc_type: 'custom_' + Date.now(), label, required: true, sort_order: 50 }))
export const fetchShipEvents = (id: string) => q<ShipEvent[]>(supabase.from('shipment_events').select('id, event, note, created_at, by:profiles(full_name)').eq('shipment_id', id).order('id', { ascending: false }))
export const fetchReadiness = (id: string) => rpc<Readiness[]>('shipment_readiness', { p_shipment: id })
export const allocateCartons = (shipment: string, ids: string[], remove = false) => rpc<number>('allocate_cartons', { p_shipment: shipment, p_cartons: ids, p_remove: remove })
export type CartonRow = { id: string; carton_no: string; seq: number; order_id: string; order_style_id: string; color: string; size_qty: Record<string, number>; qty: number; net_wt_kg: number | null; gross_wt_kg: number | null; length_cm: number | null; width_cm: number | null; height_cm: number | null; status: string; shipment_id: string | null; order_no: string; buyer_id: string; buyer_po_no: string | null; style_no: string; buyer_style_no: string | null; description: string | null; sizes: string[]; buyer_name: string; marks: string | null }
/** Is buyer ke packed (abhi kisi shipment mein nahi) cartons */
export const fetchFreeCartons = (buyerId: string) => q<CartonRow[]>(supabase.from('cartons_v').select('*').eq('buyer_id', buyerId).eq('status', 'packed').is('shipment_id', null).order('order_no').order('seq'))
export const fetchShipCartons = (shipmentId: string) => q<CartonRow[]>(supabase.from('cartons_v').select('*').eq('shipment_id', shipmentId).order('order_no').order('seq'))

/* invoices */
const INV_SELECT = '*, buyer:buyers(legal_name, country, address), order:order_refs_v(order_no, buyer_po_no), shipment:shipments(shipment_no)'
export const fetchInvoices = () => q<Invoice[]>(supabase.from('invoices').select(INV_SELECT).order('invoice_date', { ascending: false }).order('created_at', { ascending: false }))
export const fetchInvoice = (id: string) => q<Invoice | null>(supabase.from('invoices').select(INV_SELECT).eq('id', id).maybeSingle())
export const fetchInvLines = (id: string) => q<InvLine[]>(supabase.from('invoice_lines').select('*').eq('invoice_id', id).order('sort_order'))
export const createInvoice = (p: Record<string, unknown>) => rpc<string>('create_invoice', { p })
export const invoiceAction = (id: string, action: 'issue' | 'cancel', note?: string) => rpc('invoice_action', { p_id: id, p_action: action, p_note: note ?? null })
export async function saveInvoice(id: string, f: Partial<Invoice>, lines: InvLine[]) {
  await q(
    supabase
      .from('invoices')
      .update({ invoice_date: f.invoice_date, due_date: f.due_date || null, currency: f.currency, exchange_rate: Number(f.exchange_rate), incoterm: f.incoterm || null, payment_terms: f.payment_terms || null, tax_mode: f.tax_mode, tax_pct: Number(f.tax_pct) || 0, lut_ref: f.lut_ref || null, bank_details: f.bank_details || null, notes: f.notes || null })
      .eq('id', id),
  )
  await q(supabase.from('invoice_lines').delete().eq('invoice_id', id))
  const rows = lines.filter((l) => l.description.trim()).map((l, i) => ({ invoice_id: id, sort_order: i + 1, order_id: l.order_id, order_style_id: l.order_style_id, description: l.description.trim(), hsn_code: l.hsn_code || null, qty: Number(l.qty) || 0, uom: l.uom || 'pcs', rate: Number(l.rate) || 0 }))
  if (rows.length) await q(supabase.from('invoice_lines').insert(rows))
}
export const deleteInvoice = (id: string) => q(supabase.from('invoices').delete().eq('id', id))
export const fetchBalances = () => q<InvBalance[]>(supabase.from('invoice_balances_v').select('*').order('due_date'))

/* receipts */
export const fetchReceipts = () =>
  q<Receipt[]>(supabase.from('receipts').select('*, buyer:buyers(legal_name), allocations:receipt_allocations(invoice_id, amount, invoice:invoices(invoice_no))').order('receipt_date', { ascending: false }).order('created_at', { ascending: false }))
export const postReceipt = (p: Record<string, unknown>) => rpc<string>('post_receipt', { p })
export const allocateReceipt = (r: string, i: string, amount: number) => rpc('allocate_receipt', { p_receipt: r, p_invoice: i, p_amount: amount })
export async function saveRealization(id: string, ref: string, date: string) {
  await q(supabase.from('receipts').update({ realization_ref: ref || null, realization_date: date || null }).eq('id', id))
}

/* payables + expenses */
export const fetchBills = () => q<VendorBill[]>(supabase.from('vendor_bill_balances_v').select('*').order('bill_date', { ascending: false }))
export async function saveBill(f: Record<string, unknown>) {
  await q(
    supabase.from('vendor_bills').insert({
      vendor_id: f.vendor_id,
      bill_no: String(f.bill_no ?? '').trim(),
      bill_date: f.bill_date,
      due_date: f.due_date || null,
      po_id: f.po_id || null,
      order_id: f.order_id || null,
      category: f.category,
      amount: Number(f.amount) || 0,
      tax_amount: Number(f.tax_amount) || 0,
      remarks: f.remarks || null,
    }),
  )
}
export const fetchVendorPayments = () => q<VendorPayment[]>(supabase.from('vendor_payments').select('*, vendor:vendors(name), bill:vendor_bills(bill_ref, bill_no)').order('payment_date', { ascending: false }))
export async function payBill(b: Pick<VendorBill, 'id' | 'vendor_id'>, f: { amount: string; payment_date: string; mode: string; ref_no: string; remarks: string }) {
  await q(supabase.from('vendor_payments').insert({ vendor_id: b.vendor_id, bill_id: b.id, amount: Number(f.amount), payment_date: f.payment_date, mode: f.mode || null, ref_no: f.ref_no || null, remarks: f.remarks || null }))
}
export const fetchExpenses = () => q<Expense[]>(supabase.from('order_expenses').select('*, order:order_refs_v(order_no)').order('expense_date', { ascending: false }))
export async function saveExpense(f: Record<string, unknown>) {
  await q(supabase.from('order_expenses').insert({ order_id: f.order_id, expense_date: f.expense_date, category: f.category, description: f.description || null, amount_inr: Number(f.amount_inr), vendor_id: f.vendor_id || null, ref_no: f.ref_no || null }))
}
export const deleteExpense = (id: string) => q(supabase.from('order_expenses').delete().eq('id', id))
export const fetchProfit = () => rpc<Profit[]>('order_profitability', {})
export const fetchRates = () => q<Rate[]>(supabase.from('currency_rates').select('*').order('rate_date', { ascending: false }).limit(300))
export const saveRate = (r: { rate_date: string; currency: string; rate_inr: number; source?: string }) => q(supabase.from('currency_rates').upsert({ ...r, currency: r.currency.toUpperCase() }))

export const fetchBuyers = () => q<{ id: string; legal_name: string; country: string | null; currency: string | null }[]>(supabase.from('buyers').select('id, legal_name, country, currency').eq('is_active', true).order('legal_name'))
export const fetchOrdersLite = () => q<{ id: string; order_no: string; buyer_id: string; currency: string; status: string; total_value: number }[]>(supabase.from('orders').select('id, order_no, buyer_id, currency, status, total_value').neq('status', 'draft').order('created_at', { ascending: false }))
