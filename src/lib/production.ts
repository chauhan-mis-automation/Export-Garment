import { todayISO } from './enquiries'
import { supabase } from './supabase'

/* ---------------- Module 8 PPC · Module 9 Cutting · Module 10 Sewing (PDF Page 6–7) ---------------- */

export const PROD_VIEW_ROLES = ['super_admin', 'director', 'merchandiser', 'ppc_manager', 'production_manager', 'cutting_supervisor', 'qc_manager', 'store_manager', 'packing_team']
export const PPC_EDIT_ROLES = ['super_admin', 'director', 'ppc_manager', 'production_manager']
export const OPS_EDIT_ROLES = ['super_admin', 'director', 'ppc_manager', 'production_manager', 'merchandiser']
export const CUT_EDIT_ROLES = ['super_admin', 'director', 'production_manager', 'cutting_supervisor']
export const CUT_CREATE_ROLES = ['super_admin', 'director', 'ppc_manager', 'production_manager', 'cutting_supervisor']
export const CUT_QC_ROLES = ['super_admin', 'director', 'qc_manager', 'production_manager', 'cutting_supervisor']
export const SEW_EDIT_ROLES = ['super_admin', 'director', 'production_manager', 'ppc_manager']
export const TRANSFER_ROLES = ['super_admin', 'director', 'production_manager']

export const LINE_TYPES = [
  { value: 'cutting', label: 'Cutting' },
  { value: 'sewing', label: 'Sewing' },
  { value: 'finishing', label: 'Finishing' },
] as const

export const PLAN_STATUSES = [
  { value: 'planned', label: 'Planned', cls: 'bg-linen-200 text-text-strong' },
  { value: 'in_progress', label: 'In progress', cls: 'bg-ink-50 text-ink-700' },
  { value: 'completed', label: 'Completed', cls: 'bg-emerald-50 text-emerald-700' },
  { value: 'cancelled', label: 'Cancelled', cls: 'bg-linen-300 text-text-muted' },
] as const

export const CUT_STATUSES = [
  { value: 'planned', label: 'Planned', cls: 'bg-linen-200 text-text-strong' },
  { value: 'spreading', label: 'Spreading', cls: 'bg-violet-50 text-violet-700' },
  { value: 'cut', label: 'Cut', cls: 'bg-ink-50 text-ink-700' },
  { value: 'handed_over', label: 'Handed to sewing', cls: 'bg-emerald-50 text-emerald-700' },
  { value: 'closed', label: 'Closed', cls: 'bg-linen-300 text-text-muted' },
  { value: 'cancelled', label: 'Cancelled', cls: 'bg-linen-300 text-text-muted' },
] as const

export const QC_STATUSES = [
  { value: 'pending', label: 'QC pending', cls: 'bg-marigold-100 text-marigold-600' },
  { value: 'passed', label: 'QC passed', cls: 'bg-emerald-50 text-emerald-700' },
  { value: 'failed', label: 'QC failed', cls: 'bg-red-50 text-red-700' },
] as const

export const DOWNTIME_REASONS = ['Machine breakdown', 'Waiting for cut panels', 'Waiting for trims', 'Power cut', 'Style changeover', 'Absenteeism', 'Quality issue / rework', 'Meeting / training', 'Other']
export const CUT_DEFECTS = ['Notch missing', 'Mis-cut / wrong size', 'Fabric hole', 'Shade variation', 'Frayed edge', 'Pattern mismatch', 'Other']

/** 8-ghante shift ke hour slots (shift 1). Lunch 1–2 skip. */
export const HOUR_SLOTS = ['09-10', '10-11', '11-12', '12-13', '14-15', '15-16', '16-17', '17-18']
export const slotLabel = (s: string) => {
  const [a, b] = s.split('-').map(Number)
  const f = (h: number) => `${h > 12 ? h - 12 : h} ${h >= 12 ? 'PM' : 'AM'}`
  return `${f(a)}–${f(b)}`
}

/* ---------------- Types ---------------- */

export type Line = {
  id: string
  code: string
  name: string
  line_type: 'cutting' | 'sewing' | 'finishing'
  floor: string | null
  supervisor: string | null
  operators: number
  helpers: number
  machines: number
  shifts: number
  shift_hours: number
  efficiency_pct: number
  daily_capacity: number
  is_active: boolean
}

export type ProdStyle = {
  order_style_id: string
  style_no: string
  buyer_style_no: string | null
  description: string | null
  colors: string[]
  sizes: string[]
  qty_breakdown: Record<string, Record<string, number>>
  total_qty: number
  order_id: string
  order_no: string
  order_status: string
  buyer_po_no: string | null
  ex_factory_date: string | null
  delivery_date: string | null
  buyer_name: string
  merchandiser_name: string | null
  smv: number | null
}

export type Plan = {
  id: string
  plan_no: string
  order_id: string
  order_style_id: string
  process: 'cutting' | 'sewing' | 'finishing'
  line_id: string
  planned_qty: number
  smv: number | null
  efficiency_pct: number | null
  daily_target: number
  planned_start: string
  planned_finish: string
  priority: number
  status: string
  remarks: string | null
  replan_count: number
  created_at: string
  line: { code: string; name: string } | null
  progress: { actual_qty: number; planned_to_date: number } | null
}

export type PlanEvent = { id: number; event: string; note: string | null; created_at: string; by: { full_name: string } | null }
export type Readiness = { check_code: string; label: string; ok: boolean; detail: string }
export type Operation = { id: string; order_style_id: string; seq: number; operation: string; machine: string | null; smv: number; operators: number }
export type Holiday = { holiday_date: string; name: string }

export type CutOrder = {
  id: string
  cut_no: string
  order_id: string
  order_style_id: string
  plan_id: string | null
  color: string
  marker_ref: string | null
  marker_length: number | null
  marker_width: string | null
  marker_efficiency: number | null
  ratio: Record<string, number>
  plies: number
  planned_qty: number
  cut_date: string | null
  fabric_used: number | null
  remnant_qty: number | null
  status: string
  qc_status: string
  qc_remarks: string | null
  qc_at: string | null
  bundle_size: number
  remarks: string | null
  created_at: string
  output: { size: string; planned_qty: number; cut_qty: number; rejected_qty: number }[]
}
export type Lay = { id?: string; lay_no?: number; batch_id: string | null; roll_no: string | null; lot_no: string | null; shade: string | null; plies: number; fabric_used: number | null; end_bits: number | null; remarks: string | null }
export type Bundle = { id: string; bundle_no: string; cut_order_id: string; order_style_id: string; color: string; size: string; shade: string | null; lot_no: string | null; qty: number; status: string; line_id: string | null; issued_at: string | null; line: { code: string; name: string } | null }
export type CutDefect = { id: string; defect: string; qty: number; remarks: string | null; created_at: string }
export type CutEvent = { id: number; event: string; note: string | null; created_at: string; by: { full_name: string } | null }

export type Hourly = {
  id: string
  entry_date: string
  line_id: string
  employee_id?: string | null
  shift: number
  hour_slot: string
  order_style_id: string
  operation_id: string | null
  target: number
  output: number
  rework: number
  rejected: number
  operators: number | null
  downtime_min: number
  downtime_reason: string | null
  remarks: string | null
}
export type SewDay = { entry_date: string; line_id: string; shift: number; status: 'open' | 'submitted' | 'approved'; supervisor_remarks: string | null; approval_note: string | null; approved_at: string | null }
export type Wip = {
  order_style_id: string
  line_id: string
  order_id: string
  style_no: string
  order_no: string
  input_qty: number
  bundles: number
  output_qty: number
  rework_qty: number
  rejected_qty: number
  transferred_qty: number
  wip_qty: number
  ready_to_transfer: number
  last_entry: string | null
}
export type Transfer = { id: string; transfer_no: string; line_id: string; order_style_id: string; color: string | null; qty: number; transfer_date: string; to_stage: string; remarks: string | null; created_at: string; line: { name: string } | null }

/* ---------------- helpers ---------------- */

function friendly(e: { code?: string; message: string }) {
  if (e.code === '42501') return new Error('You do not have permission to do this.')
  if (e.code === '23505') return new Error('This entry already exists (same date, line, hour and style).')
  return new Error(e.message)
}
async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw friendly(error)
  return data as T
}
async function q<T>(p: PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>): Promise<T> {
  const { data, error } = await p
  if (error) throw friendly(error)
  return data as T
}

export const PROD_CHANGED = 'prod-changed'
export const notifyProdChanged = () => window.dispatchEvent(new Event(PROD_CHANGED))
export const nf = (n: number | null | undefined, d = 0) => (n == null ? '—' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: d }))
export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0)

/** Line ka roz ka target: (operators × shifts × hours × 60 × eff%) / SMV — warna daily capacity */
export function dailyTarget(l: Pick<Line, 'operators' | 'shifts' | 'shift_hours' | 'efficiency_pct' | 'daily_capacity'>, smv: number | null, eff?: number | null) {
  if (smv && smv > 0) return Math.max(1, Math.floor((l.operators * l.shifts * l.shift_hours * 60 * (eff ?? l.efficiency_pct)) / 100 / smv))
  return l.daily_capacity || 0
}
/** Line ki available minutes per day */
export const lineMinutes = (l: Pick<Line, 'operators' | 'shifts' | 'shift_hours'>) => l.operators * l.shifts * l.shift_hours * 60

/** Working day? (weekly off + holidays) */
export function isWorkingDay(d: string, holidays: Set<string>, weeklyOff: number[]) {
  const dow = new Date(d + 'T00:00:00Z').getUTCDay()
  return !weeklyOff.includes(dow) && !holidays.has(d)
}
export function addDays(d: string, n: number) {
  const x = new Date(d + 'T00:00:00Z') // UTC — timezone se date na khiske
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}
export function workingDayAdd(start: string, days: number, holidays: Set<string>, weeklyOff: number[]) {
  let d = start
  let n = 0
  for (let i = 0; i < 1000; i++) {
    if (isWorkingDay(d, holidays, weeklyOff)) n++
    if (n >= days) return d
    d = addDays(d, 1)
  }
  return d
}

/* ---------------- PPC ---------------- */

export const fetchLines = () => q<Line[]>(supabase.from('production_lines').select('*').order('line_type').order('code'))
export async function saveLine(id: string | null, f: Partial<Line>) {
  const row = {
    code: f.code?.trim().toUpperCase(),
    name: f.name?.trim(),
    line_type: f.line_type,
    floor: f.floor?.trim() || null,
    supervisor: f.supervisor?.trim() || null,
    operators: Number(f.operators) || 0,
    helpers: Number(f.helpers) || 0,
    machines: Number(f.machines) || 0,
    shifts: Number(f.shifts) || 1,
    shift_hours: Number(f.shift_hours) || 8,
    efficiency_pct: Number(f.efficiency_pct) || 60,
    daily_capacity: Number(f.daily_capacity) || 0,
    is_active: f.is_active ?? true,
  }
  await q(id ? supabase.from('production_lines').update(row).eq('id', id) : supabase.from('production_lines').insert(row))
}

export const fetchProdStyles = () => q<ProdStyle[]>(supabase.from('production_styles_v').select('*').order('order_no', { ascending: false }).order('sort_order'))

export async function fetchPlans(): Promise<Plan[]> {
  const [plans, prog] = await Promise.all([
    q<Omit<Plan, 'progress'>[]>(supabase.from('production_plans').select('*, line:production_lines(code, name)').order('planned_start')),
    q<{ plan_id: string; actual_qty: number; planned_to_date: number }[]>(supabase.from('plan_progress_v').select('*')),
  ])
  const m = new Map(prog.map((p) => [p.plan_id, p]))
  return plans.map((p) => ({ ...p, progress: m.get(p.id) ?? null }))
}
export const fetchPlanEvents = (id: string) => q<PlanEvent[]>(supabase.from('plan_events').select('id, event, note, created_at, by:profiles(full_name)').eq('plan_id', id).order('id', { ascending: false }))
export const savePlan = (p: Record<string, unknown>) => rpc<string>('save_production_plan', { p })
export const setPlanStatus = (id: string, status: string, note?: string) => rpc('set_plan_status', { p_id: id, p_status: status, p_note: note ?? null })
export const fetchReadiness = (styleId: string) => rpc<Readiness[]>('plan_readiness', { p_style: styleId })

export const fetchHolidays = () => q<Holiday[]>(supabase.from('factory_holidays').select('*').order('holiday_date'))
export const addHoliday = (d: string, name: string) => q(supabase.from('factory_holidays').insert({ holiday_date: d, name: name.trim() }))
export const deleteHoliday = (d: string) => q(supabase.from('factory_holidays').delete().eq('holiday_date', d))
export async function fetchWeeklyOff(): Promise<number[]> {
  const { data } = await supabase.from('app_settings').select('value').eq('key', 'weekly_off_days').maybeSingle()
  return Array.isArray(data?.value) ? (data!.value as number[]) : [0]
}

export const fetchOperations = (styleId?: string) => {
  let x = supabase.from('style_operations').select('*').order('seq')
  if (styleId) x = x.eq('order_style_id', styleId)
  return q<Operation[]>(x)
}
export async function saveOperations(styleId: string, ops: Omit<Operation, 'id' | 'order_style_id'>[]) {
  await q(supabase.from('style_operations').delete().eq('order_style_id', styleId))
  const rows = ops.filter((o) => o.operation.trim()).map((o, i) => ({ order_style_id: styleId, seq: i + 1, operation: o.operation.trim(), machine: o.machine?.trim() || null, smv: Number(o.smv) || 0, operators: Number(o.operators) || 1 }))
  if (rows.length) await q(supabase.from('style_operations').insert(rows))
}

/* ---------------- Cutting ---------------- */

const CUT_SELECT = '*, output:cut_output(size, planned_qty, cut_qty, rejected_qty)'
export const fetchCutOrders = () => q<CutOrder[]>(supabase.from('cut_orders').select(CUT_SELECT).order('created_at', { ascending: false }).limit(500))
export const fetchCutOrder = (id: string) => q<CutOrder | null>(supabase.from('cut_orders').select(CUT_SELECT).eq('id', id).maybeSingle())
export const fetchLays = (id: string) => q<Lay[]>(supabase.from('cut_lays').select('*').eq('cut_order_id', id).order('lay_no'))
export const fetchCutDefects = (id: string) => q<CutDefect[]>(supabase.from('cut_defects').select('*').eq('cut_order_id', id).order('created_at'))
export const fetchCutEvents = (id: string) => q<CutEvent[]>(supabase.from('cut_events').select('id, event, note, created_at, by:profiles(full_name)').eq('cut_order_id', id).order('id', { ascending: false }))
export const fetchBundles = (opts: { cutOrderId?: string; ids?: string[]; styleId?: string }) => {
  let x = supabase.from('bundles').select('*, line:production_lines(code, name)').order('bundle_no')
  if (opts.cutOrderId) x = x.eq('cut_order_id', opts.cutOrderId)
  if (opts.ids) x = x.in('id', opts.ids.length ? opts.ids : ['00000000-0000-0000-0000-000000000000'])
  if (opts.styleId) x = x.eq('order_style_id', opts.styleId)
  return q<Bundle[]>(x)
}
/** Is style ke liye store se cutting ko issue hua fabric (rolls) — lay mein roll chunne ke liye */
export async function fetchIssuedRolls(styleId: string) {
  const data = await q<{ batch_id: string; qty: number; batch: { roll_no: string | null; lot_no: string | null; shade: string | null; item: { name: string; roll_tracked: boolean } | null } | null }[]>(
    supabase.from('stock_moves').select('batch_id, qty, batch:stock_batches(roll_no, lot_no, shade, item:items(name, roll_tracked))').eq('order_style_id', styleId).in('move_type', ['issue', 'return']),
  )
  const m = new Map<string, { batch_id: string; issued: number; roll_no: string | null; lot_no: string | null; shade: string | null; item: string }>()
  for (const r of data) {
    if (!r.batch?.item?.roll_tracked) continue
    const x = m.get(r.batch_id) ?? { batch_id: r.batch_id, issued: 0, roll_no: r.batch.roll_no, lot_no: r.batch.lot_no, shade: r.batch.shade, item: r.batch.item.name }
    x.issued += -Number(r.qty)
    m.set(r.batch_id, x)
  }
  return [...m.values()].filter((x) => x.issued > 0.001)
}

export const createCutOrder = (p: Record<string, unknown>) => rpc<string>('create_cut_order', { p })
export const saveLays = (p: Record<string, unknown>) => rpc('save_cut_lays', { p })
export const postCutting = (p: Record<string, unknown>) => rpc<number>('post_cutting', { p })
export const cuttingQc = (p: Record<string, unknown>) => rpc('cutting_qc', { p })
export const handoverBundles = (ids: string[], line: string) => rpc<number>('handover_bundles', { p_bundles: ids, p_line: line })
export const cancelCutOrder = (id: string, reason: string) => rpc('cancel_cut_order', { p_id: id, p_reason: reason })

/** Colour ke liye abhi tak kitna kata (good) — size-wise, cancelled ke bina */
export function cutSoFar(cuts: CutOrder[], styleId: string, color: string) {
  const m: Record<string, number> = {}
  cuts
    .filter((c) => c.order_style_id === styleId && c.color === color && c.status !== 'cancelled')
    .forEach((c) =>
      c.output.forEach((o) => {
        m[o.size] = (m[o.size] ?? 0) + (c.status === 'planned' || c.status === 'spreading' ? o.planned_qty : o.cut_qty - o.rejected_qty)
      }),
    )
  return m
}

/* ---------------- Sewing ---------------- */

export const fetchHourly = (opts: { date?: string; from?: string; to?: string; lineId?: string }) => {
  let x = supabase.from('sewing_hourly').select('*').order('hour_slot')
  if (opts.date) x = x.eq('entry_date', opts.date)
  if (opts.from) x = x.gte('entry_date', opts.from)
  if (opts.to) x = x.lte('entry_date', opts.to)
  if (opts.lineId) x = x.eq('line_id', opts.lineId)
  return q<Hourly[]>(x.limit(5000))
}
export async function saveHourly(rows: (Partial<Hourly> & { _delete?: boolean })[]) {
  for (const r of rows) {
    const { id, _delete, ...rest } = r
    if (_delete) {
      if (id) await q(supabase.from('sewing_hourly').delete().eq('id', id))
      continue
    }
    const row = {
      entry_date: rest.entry_date,
      line_id: rest.line_id,
      shift: rest.shift ?? 1,
      hour_slot: rest.hour_slot,
      order_style_id: rest.order_style_id,
      operation_id: rest.operation_id || null,
      employee_id: rest.operation_id ? rest.employee_id || null : null,
      target: Number(rest.target) || 0,
      output: Number(rest.output) || 0,
      rework: Number(rest.rework) || 0,
      rejected: Number(rest.rejected) || 0,
      operators: rest.operators == null || String(rest.operators) === '' ? null : Number(rest.operators),
      downtime_min: Number(rest.downtime_min) || 0,
      downtime_reason: rest.downtime_reason || null,
      remarks: rest.remarks?.trim() || null,
    }
    await q(id ? supabase.from('sewing_hourly').update(row).eq('id', id) : supabase.from('sewing_hourly').insert(row))
  }
}
export const fetchSewDays = (opts: { from: string; to: string }) => q<SewDay[]>(supabase.from('sewing_days').select('*').gte('entry_date', opts.from).lte('entry_date', opts.to))
export const sewingDayAction = (date: string, line: string, shift: number, action: 'submit' | 'approve' | 'reopen', note?: string) =>
  rpc('sewing_day_action', { p_date: date, p_line: line, p_shift: shift, p_action: action, p_note: note ?? null })
export const fetchWip = () => q<Wip[]>(supabase.from('sewing_wip_v').select('*'))
export const fetchTransfers = () => q<Transfer[]>(supabase.from('sewing_transfers').select('*, line:production_lines(name)').order('created_at', { ascending: false }).limit(500))
export const transferToFinishing = (p: Record<string, unknown>) => rpc<string>('transfer_to_finishing', { p })

/** Efficiency % = output × SMV ÷ (operators × minutes worked) */
export function efficiency(output: number, smv: number | null, operators: number, minutes: number) {
  if (!smv || !operators || !minutes) return null
  return Math.round(((output * smv) / (operators * minutes)) * 1000) / 10
}

export const thisMonth = () => {
  const t = todayISO()
  return { from: t.slice(0, 8) + '01', to: t }
}
