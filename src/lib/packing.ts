import { supabase } from './supabase'

/* ---------------- Module 11 Finishing + Module 13 FG & Packing (PDF Page 7–8) ---------------- */

export const FIN_VIEW_ROLES = ['super_admin', 'director', 'merchandiser', 'ppc_manager', 'production_manager', 'qc_manager', 'packing_team', 'store_manager', 'export_manager']
export const FIN_EDIT_ROLES = ['super_admin', 'director', 'packing_team', 'production_manager']
export const FG_ROLES = ['super_admin', 'director', 'packing_team', 'production_manager', 'store_manager']
export const PACK_VIEW_ROLES = [...FIN_VIEW_ROLES, 'accounts_manager']
export const PACK_EDIT_ROLES = ['super_admin', 'director', 'packing_team', 'production_manager']
export const SPEC_EDIT_ROLES = ['super_admin', 'director', 'merchandiser', 'packing_team', 'production_manager']

export const STAGES = [
  { value: 'trimming', label: 'Thread trimming' },
  { value: 'washing', label: 'Washing (if applicable)' },
  { value: 'pressing', label: 'Ironing / pressing' },
  { value: 'checking', label: 'Checking (measurement, appearance, workmanship)' },
  { value: 'packing', label: 'Folding, tagging, polybag' },
] as const
export const stageLabel = (s: string) => STAGES.find((x) => x.value === s)?.label ?? s

export type FinLog = { id: string; entry_date: string; order_style_id: string; color: string; transfer_id: string | null; stage: string; output_qty: number; rework_qty: number; rejected_qty: number; remarks: string | null; status: 'entered' | 'approved'; approved_at: string | null; created_at: string; by: { full_name: string } | null; transfer: { transfer_no: string } | null }
export type FinWip = { order_style_id: string; color: string; style_no: string; order_no: string; order_id: string; wash_required: boolean; received: number; trimming: number; washing: number; pressing: number; checking: number; packing: number; packing_approved: number; rework: number; rejected: number; pending_approval: number; fg_inward: number; ready_for_fg: number }
export type FgInward = { id: string; inward_no: string; inward_date: string; order_style_id: string; color: string; size_qty: Record<string, number>; total_qty: number; inspection_id: string | null; remarks: string | null; created_at: string; inspection: { inspection_no: string } | null; by: { full_name: string } | null }
export type FgStock = { order_style_id: string; color: string; size: string; style_no: string; order_no: string; order_id: string; order_qty: number; inward_qty: number; packed_qty: number; loose_qty: number }
export type PackSpec = { order_style_id: string; wash_required: boolean; pcs_per_carton: number; pack_type: 'solid' | 'ratio'; ratio: Record<string, number>; polybag: string | null; folding: string | null; tags: string | null; carton_l_cm: number | null; carton_w_cm: number | null; carton_h_cm: number | null; net_wt_per_pc_kg: number | null; carton_tare_kg: number | null; marks: string | null; instructions: string | null }
export type Carton = { id: string; carton_no: string; seq: number; order_id: string; order_style_id: string; color: string; size_qty: Record<string, number>; qty: number; net_wt_kg: number | null; gross_wt_kg: number | null; length_cm: number | null; width_cm: number | null; height_cm: number | null; marks: string | null; shipment_id: string | null; status: 'packed' | 'allocated' | 'shipped'; packed_date: string }
export type TransferRef = { id: string; transfer_no: string; order_style_id: string; color: string | null; qty: number; transfer_date: string }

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

export const PACK_CHANGED = 'pack-changed'
export const notifyPackChanged = () => window.dispatchEvent(new Event(PACK_CHANGED))

/* finishing */
export const fetchFinWip = () => q<FinWip[]>(supabase.from('finishing_wip_v').select('*'))
export const fetchFinLogs = (from: string, to: string) =>
  q<FinLog[]>(supabase.from('finishing_logs').select('*, by:profiles!finishing_logs_entered_by_fkey(full_name), transfer:sewing_transfers(transfer_no)').gte('entry_date', from).lte('entry_date', to).order('entry_date', { ascending: false }).order('created_at', { ascending: false }))
export const fetchTransferRefs = () => q<TransferRef[]>(supabase.from('sewing_transfers').select('id, transfer_no, order_style_id, color, qty, transfer_date').order('created_at', { ascending: false }).limit(300))
export async function addFinLogs(rows: { entry_date: string; order_style_id: string; color: string; transfer_id: string | null; stage: string; output_qty: number; rework_qty: number; rejected_qty: number; remarks: string | null }[]) {
  await q(supabase.from('finishing_logs').insert(rows))
}
export const deleteFinLog = (id: string) => q(supabase.from('finishing_logs').delete().eq('id', id))
export const approveFinishing = (ids: string[]) => rpc<number>('approve_finishing', { p_ids: ids })

/* FG */
export const fetchFgInwards = () => q<FgInward[]>(supabase.from('fg_inwards').select('*, inspection:inspections(inspection_no), by:profiles!fg_inwards_created_by_fkey(full_name)').order('created_at', { ascending: false }))
export const postFgInward = (p: Record<string, unknown>) => rpc<string>('post_fg_inward', { p })
export const fetchFgStock = () => q<FgStock[]>(supabase.from('fg_stock_v').select('*'))
export async function fetchPassedInspections() {
  return q<{ id: string; inspection_no: string; insp_type: string; order_style_id: string; color: string | null; result: string; concession_status: string | null; insp_date: string }[]>(
    supabase.from('inspections').select('id, inspection_no, insp_type, order_style_id, color, result, concession_status, insp_date').eq('status', 'submitted').in('insp_type', ['finishing', 'final']).order('insp_date', { ascending: false }),
  )
}

/* packing */
export const fetchSpecs = () => q<PackSpec[]>(supabase.from('packing_specs').select('*'))
export async function saveSpec(s: PackSpec) {
  const row = {
    ...s,
    pcs_per_carton: Number(s.pcs_per_carton) || 1,
    carton_l_cm: s.carton_l_cm === null || String(s.carton_l_cm) === '' ? null : Number(s.carton_l_cm),
    carton_w_cm: s.carton_w_cm === null || String(s.carton_w_cm) === '' ? null : Number(s.carton_w_cm),
    carton_h_cm: s.carton_h_cm === null || String(s.carton_h_cm) === '' ? null : Number(s.carton_h_cm),
    net_wt_per_pc_kg: s.net_wt_per_pc_kg === null || String(s.net_wt_per_pc_kg) === '' ? null : Number(s.net_wt_per_pc_kg),
    carton_tare_kg: s.carton_tare_kg === null || String(s.carton_tare_kg) === '' ? null : Number(s.carton_tare_kg),
    updated_at: new Date().toISOString(),
  }
  await q(supabase.from('packing_specs').upsert(row))
}
export const fetchCartons = (opts: { orderId?: string; ids?: string[]; shipmentId?: string } = {}) => {
  let x = supabase.from('cartons').select('*').order('seq')
  if (opts.orderId) x = x.eq('order_id', opts.orderId)
  if (opts.shipmentId) x = x.eq('shipment_id', opts.shipmentId)
  if (opts.ids) x = x.in('id', opts.ids.length ? opts.ids : ['00000000-0000-0000-0000-000000000000'])
  return q<Carton[]>(x.limit(5000))
}
export const packCartons = (p: Record<string, unknown>) => rpc<number>('pack_cartons', { p })
export const unpackCartons = (ids: string[]) => rpc<number>('unpack_cartons', { p_ids: ids })

export const sizeText = (sq: Record<string, number>, order?: string[]) =>
  Object.entries(sq)
    .sort((a, b) => (order ? order.indexOf(a[0]) - order.indexOf(b[0]) : 0))
    .map(([k, v]) => `${k}×${v}`)
    .join(' ')
export const cbm = (c: Pick<Carton, 'length_cm' | 'width_cm' | 'height_cm'>) => (c.length_cm && c.width_cm && c.height_cm ? (c.length_cm * c.width_cm * c.height_cm) / 1_000_000 : 0)
