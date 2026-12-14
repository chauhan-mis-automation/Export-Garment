import { supabase } from './supabase'
import { todayISO } from './enquiries'

/* ---------------- Constants (PDF Page 5, Module 4) ---------------- */

export const RISK_STATUSES = [
  { value: 'on_track', label: 'On Track', cls: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  { value: 'at_risk', label: 'At Risk', cls: 'bg-marigold-100 text-marigold-600', dot: 'bg-marigold-400' },
  { value: 'delayed', label: 'Delayed', cls: 'bg-red-50 text-red-700', dot: 'bg-red-500' },
  { value: 'escalated', label: 'Escalated', cls: 'bg-red-600 text-white', dot: 'bg-red-700' },
] as const
export type RiskStatus = (typeof RISK_STATUSES)[number]['value']

export const MILESTONE_CATEGORIES = [
  { value: 'order', label: 'Order' },
  { value: 'approval', label: 'Approval' },
  { value: 'material', label: 'Material' },
  { value: 'production', label: 'Production' },
  { value: 'quality', label: 'Quality' },
  { value: 'shipment', label: 'Shipment' },
  { value: 'other', label: 'Other' },
] as const

export const APPROVAL_TYPES = [
  { value: 'tech_pack', label: 'Tech pack' },
  { value: 'fabric', label: 'Fabric' },
  { value: 'lab_dip', label: 'Lab dip' },
  { value: 'trims', label: 'Trims' },
  { value: 'print', label: 'Print' },
  { value: 'embroidery', label: 'Embroidery' },
  { value: 'sample', label: 'Sample' },
  { value: 'pp_sample', label: 'PP sample' },
  { value: 'other', label: 'Other' },
] as const
export type ApprovalType = (typeof APPROVAL_TYPES)[number]['value']

export const APPROVAL_STATUSES = [
  { value: 'pending', label: 'Not submitted', cls: 'bg-linen-200 text-text-strong' },
  { value: 'submitted', label: 'With buyer', cls: 'bg-ink-50 text-ink-700' },
  { value: 'approved', label: 'Approved', cls: 'bg-emerald-50 text-emerald-700' },
  { value: 'resubmit', label: 'Resubmit', cls: 'bg-orange-50 text-orange-700' },
  { value: 'rejected', label: 'Rejected', cls: 'bg-red-50 text-red-700' },
] as const
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number]['value']

export const COMM_TYPES = [
  { value: 'email', label: 'Email' },
  { value: 'meeting', label: 'Meeting' },
  { value: 'call', label: 'Call' },
  { value: 'video', label: 'Video call' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'comment', label: 'Comment / note' },
] as const

export const PP_CHECKLIST = [
  'Approved sample & specs available',
  'Tech pack and measurement chart final',
  'Fabric approved & in-house (shade, GSM, shrinkage)',
  'Trims approved & in-house',
  'Test reports OK (shrinkage, colour fastness)',
  'Marker / consumption confirmed',
  'Cutting plan and size ratio',
  'Sewing method & operation breakdown',
  'Critical quality points explained to line',
  'Print / embroidery placement approved',
  'Packing, labelling & carton marking instructions',
  'Ex-factory date confirmed with PPC',
]

export const TNA_VIEW_ROLES = ['super_admin', 'director', 'sales_manager', 'merchandiser', 'ppc_manager']
export const TNA_EDIT_ROLES = ['super_admin', 'director', 'merchandiser']
export const ESCALATE_ROLES = ['super_admin', 'director', 'merchandiser', 'ppc_manager']
export const COMM_ROLES = ['super_admin', 'director', 'sales_manager', 'merchandiser']

export const riskLabel = (r: string) => RISK_STATUSES.find((x) => x.value === r)?.label ?? r
export const approvalTypeLabel = (t: string) => APPROVAL_TYPES.find((x) => x.value === t)?.label ?? t
export const approvalStatusLabel = (t: string) => APPROVAL_STATUSES.find((x) => x.value === t)?.label ?? t

/* ---------------- Types ---------------- */

export type Milestone = {
  id: string
  order_id: string
  sort_order: number
  code: string | null
  name: string
  category: string
  planned_date: string | null
  revised_date: string | null
  revised_reason: string | null
  actual_date: string | null
  owner_id: string | null
  depends_on: string | null
  is_critical: boolean
  is_na: boolean
  remarks: string | null
  owner: { id: string; full_name: string } | null
}

export type OrderTna = {
  order_id: string
  template_id: string | null
  backup_merchandiser_id: string | null
  risk_status: RiskStatus
  escalated_at: string | null
  escalation_note: string | null
  generated_at: string | null
  backup: { id: string; full_name: string } | null
  template: { id: string; name: string } | null
}

export type OrderApproval = {
  id: string
  order_id: string
  order_style_id: string | null
  approval_type: ApprovalType
  item_ref: string | null
  status: ApprovalStatus
  round_no: number
  submitted_date: string | null
  decision_date: string | null
  buyer_comments: string | null
  created_at: string
  style: { id: string; style_no: string; description: string | null } | null
  order?: { id: string; order_no: string; status: string; buyer: { legal_name: string } | null; merchandiser: { full_name: string } | null } | null
}

export type Communication = {
  id: string
  order_id: string
  comm_type: string
  comm_at: string
  contact: string | null
  subject: string | null
  notes: string
  decision: string | null
  created_by: string | null
  by: { full_name: string } | null
}

export type PPMeeting = {
  id: string
  order_id: string
  order_style_id: string | null
  meeting_date: string
  attendees: string | null
  checklist: { item: string; ok: boolean; remark: string }[]
  minutes: string | null
  action_points: string | null
  status: 'scheduled' | 'done'
  style: { style_no: string; description: string | null } | null
}

export type TnaEvent = { id: number; event: string; note: string | null; created_at: string; by: { full_name: string } | null }

export type TemplateItem = {
  id?: string
  sort_order: number
  code: string | null
  name: string
  category: string
  anchor: 'confirmation' | 'ex_factory'
  offset_days: number
  depends_on_sort: number | null
  is_critical: boolean
  owner_role: string | null
}
export type Template = { id: string; name: string; buyer_id: string | null; is_default: boolean; is_active: boolean; buyer: { legal_name: string } | null; items: TemplateItem[] }

/** Board ke liye: order + T&A header + milestones */
export type TnaOrder = {
  id: string
  order_no: string
  status: string
  buyer_po_no: string | null
  ex_factory_date: string | null
  delivery_date: string | null
  total_qty: number
  buyer: { legal_name: string } | null
  merchandiser: { id: string; full_name: string } | null
  tna: OrderTna | null
  milestones: Milestone[]
}

/* ---------------- Helpers ---------------- */

export const dueOf = (m: Pick<Milestone, 'revised_date' | 'planned_date'>) => m.revised_date ?? m.planned_date
export const isOpen = (m: Milestone) => !m.actual_date && !m.is_na
export const isOverdueMs = (m: Milestone) => isOpen(m) && !!dueOf(m) && dueOf(m)! < todayISO()
export const daysLate = (m: Milestone) => {
  const d = dueOf(m)
  if (!d) return 0
  const end = m.actual_date ?? todayISO()
  return Math.round((new Date(end + 'T00:00:00').getTime() - new Date(d + 'T00:00:00').getTime()) / 86400000)
}
export const daysSince = (d: string | null) => (d ? Math.round((new Date(todayISO() + 'T00:00:00').getTime() - new Date(d + 'T00:00:00').getTime()) / 86400000) : null)

export function msState(m: Milestone): { label: string; cls: string } {
  if (m.is_na) return { label: 'N/A', cls: 'bg-linen-200 text-text-muted' }
  if (m.actual_date) {
    const late = daysLate(m)
    return late > 0 ? { label: `Done · ${late}d late`, cls: 'bg-emerald-50 text-emerald-700' } : { label: 'Done', cls: 'bg-emerald-50 text-emerald-700' }
  }
  const d = dueOf(m)
  if (!d) return { label: 'No date', cls: 'bg-linen-200 text-text-muted' }
  const late = daysLate(m)
  if (late > 0) return { label: `${late}d overdue`, cls: 'bg-red-50 text-red-700' }
  if (late >= -3) return { label: late === 0 ? 'Due today' : `Due in ${-late}d`, cls: 'bg-marigold-100 text-marigold-600' }
  return { label: 'Upcoming', cls: 'bg-ink-50 text-ink-700' }
}

export const progress = (ms: Milestone[]) => {
  const live = ms.filter((m) => !m.is_na)
  return live.length ? Math.round((live.filter((m) => m.actual_date).length / live.length) * 100) : 0
}
export const nextMilestone = (ms: Milestone[]) => ms.filter(isOpen).sort((a, b) => (dueOf(a) ?? '9999').localeCompare(dueOf(b) ?? '9999'))[0]

function friendly(error: { code?: string; message: string }) {
  if (error.code === '42501') return new Error('You do not have permission to do this.')
  return new Error(error.message)
}

/* ---------------- Queries ---------------- */

const MS_SELECT = '*, owner:profiles!order_milestones_owner_id_fkey(id, full_name)'
const TNA_SELECT = '*, backup:profiles!order_tna_backup_merchandiser_id_fkey(id, full_name), template:tna_templates(id, name)'

export async function fetchTnaOrders(): Promise<TnaOrder[]> {
  const { data, error } = await supabase
    .from('orders')
    .select(
      `id, order_no, status, buyer_po_no, ex_factory_date, delivery_date, total_qty,
       buyer:buyers(legal_name), merchandiser:profiles!orders_merchandiser_id_fkey(id, full_name),
       tna:order_tna(${TNA_SELECT}), milestones:order_milestones(${MS_SELECT})`,
    )
    .neq('status', 'draft')
    .order('ex_factory_date', { ascending: true, nullsFirst: false })
  if (error) throw error
  return (data as unknown as (TnaOrder & { tna: OrderTna | OrderTna[] | null })[]).map((o) => ({
    ...o,
    tna: Array.isArray(o.tna) ? (o.tna[0] ?? null) : o.tna,
    milestones: [...(o.milestones ?? [])].sort((a, b) => a.sort_order - b.sort_order),
  }))
}

export async function fetchOrderTna(orderId: string) {
  const [t, m] = await Promise.all([
    supabase.from('order_tna').select(TNA_SELECT).eq('order_id', orderId).maybeSingle(),
    supabase.from('order_milestones').select(MS_SELECT).eq('order_id', orderId).order('sort_order'),
  ])
  if (t.error) throw t.error
  if (m.error) throw m.error
  return { tna: t.data as unknown as OrderTna | null, milestones: m.data as unknown as Milestone[] }
}

const AP_SELECT = '*, style:order_styles(id, style_no, description)'
export async function fetchApprovals(orderId?: string): Promise<OrderApproval[]> {
  let q = supabase
    .from('order_approvals')
    .select(orderId ? AP_SELECT : `${AP_SELECT}, order:orders(id, order_no, status, buyer:buyers(legal_name), merchandiser:profiles!orders_merchandiser_id_fkey(full_name))`)
  if (orderId) q = q.eq('order_id', orderId)
  const { data, error } = await q.order('created_at')
  if (error) throw error
  return data as unknown as OrderApproval[]
}

export async function fetchCommunications(orderId: string): Promise<Communication[]> {
  const { data, error } = await supabase.from('order_communications').select('*, by:profiles(full_name)').eq('order_id', orderId).order('comm_at', { ascending: false })
  if (error) throw error
  return data as unknown as Communication[]
}

export async function fetchPPMeetings(orderId: string): Promise<PPMeeting[]> {
  const { data, error } = await supabase.from('pp_meetings').select('*, style:order_styles(style_no, description)').eq('order_id', orderId).order('meeting_date', { ascending: false })
  if (error) throw error
  return data as unknown as PPMeeting[]
}

export async function fetchTnaEvents(orderId: string): Promise<TnaEvent[]> {
  const { data, error } = await supabase.from('tna_events').select('id, event, note, created_at, by:profiles(full_name)').eq('order_id', orderId).order('created_at', { ascending: false }).limit(100)
  if (error) throw error
  return data as unknown as TnaEvent[]
}

export async function fetchTemplates(): Promise<Template[]> {
  const { data, error } = await supabase.from('tna_templates').select('*, buyer:buyers(legal_name), items:tna_template_items(*)').order('is_default', { ascending: false }).order('name')
  if (error) throw error
  return (data as unknown as Template[]).map((t) => ({ ...t, items: [...t.items].sort((a, b) => a.sort_order - b.sort_order) }))
}

export async function fetchPeople(): Promise<{ id: string; full_name: string; role: string }[]> {
  const { data, error } = await supabase.from('profiles').select('id, full_name, role:roles(code, name)').eq('is_active', true).order('full_name')
  if (error) throw error
  return (data ?? []).map((p) => ({ id: p.id as string, full_name: p.full_name as string, role: ((p.role as unknown as { name: string } | null)?.name ?? '') as string }))
}

export async function fetchMyTasks() {
  const { data, error } = await supabase.rpc('my_tna_tasks')
  if (error) throw error
  return data as { id: string; order_id: string; order_no: string; buyer: string; name: string; due: string | null; is_critical: boolean; remarks: string | null }[]
}

/* ---------------- Mutations ---------------- */

export async function createTna(orderId: string, templateId: string | null, replace = false) {
  const { data, error } = await supabase.rpc('create_order_tna', { p_order: orderId, p_template: templateId, p_replace: replace })
  if (error) throw friendly(error)
  return data as number
}

export async function updateMilestone(id: string, p: Record<string, unknown>) {
  const { error } = await supabase.rpc('update_milestone', { p_id: id, p })
  if (error) throw friendly(error)
}

export async function addMilestone(row: { order_id: string; name: string; category: string; planned_date: string | null; owner_id: string | null; depends_on: string | null; is_critical: boolean; sort_order: number }) {
  const { error } = await supabase.from('order_milestones').insert(row)
  if (error) throw friendly(error)
}

export async function deleteMilestone(id: string) {
  const { error, count } = await supabase.from('order_milestones').delete({ count: 'exact' }).eq('id', id)
  if (error) throw friendly(error)
  if (!count) throw new Error('Completed milestones cannot be deleted.')
}

export async function setOrderTeam(orderId: string, merch: string | null, backup: string | null) {
  const { error } = await supabase.rpc('set_order_team', { p_order: orderId, p_merch: merch, p_backup: backup })
  if (error) throw friendly(error)
}

export async function escalateOrder(orderId: string, escalate: boolean, note: string) {
  const { error } = await supabase.rpc('escalate_order', { p_order: orderId, p_escalate: escalate, p_note: note })
  if (error) throw friendly(error)
}

export async function saveApproval(id: string | null, row: Partial<OrderApproval> & { order_id: string }) {
  const clean = {
    order_id: row.order_id,
    order_style_id: row.order_style_id || null,
    approval_type: row.approval_type,
    item_ref: row.item_ref?.trim() || null,
    status: row.status,
    round_no: row.round_no ?? 1,
    submitted_date: row.submitted_date || null,
    decision_date: row.decision_date || null,
    buyer_comments: row.buyer_comments?.trim() || null,
  }
  const { error } = id ? await supabase.from('order_approvals').update(clean).eq('id', id) : await supabase.from('order_approvals').insert(clean)
  if (error) throw friendly(error)
}

export async function deleteApproval(id: string) {
  const { error } = await supabase.from('order_approvals').delete().eq('id', id)
  if (error) throw friendly(error)
}

export async function saveCommunication(id: string | null, row: { order_id: string; comm_type: string; comm_at: string; contact: string | null; subject: string | null; notes: string; decision: string | null }, userId: string) {
  const { error } = id ? await supabase.from('order_communications').update(row).eq('id', id) : await supabase.from('order_communications').insert({ ...row, created_by: userId })
  if (error) throw friendly(error)
}

export async function deleteCommunication(id: string) {
  const { error } = await supabase.from('order_communications').delete().eq('id', id)
  if (error) throw friendly(error)
}

export async function savePPMeeting(id: string | null, row: Omit<PPMeeting, 'id' | 'style'>) {
  const { error } = id ? await supabase.from('pp_meetings').update(row).eq('id', id) : await supabase.from('pp_meetings').insert(row)
  if (error) throw friendly(error)
}

export async function saveTemplate(t: { id?: string; name: string; buyer_id: string | null; is_active: boolean }, items: TemplateItem[]) {
  let id = t.id
  if (id) {
    const { error } = await supabase.from('tna_templates').update({ name: t.name.trim(), buyer_id: t.buyer_id, is_active: t.is_active }).eq('id', id)
    if (error) throw friendly(error)
    const { error: dErr } = await supabase.from('tna_template_items').delete().eq('template_id', id)
    if (dErr) throw friendly(dErr)
  } else {
    const { data, error } = await supabase.from('tna_templates').insert({ name: t.name.trim(), buyer_id: t.buyer_id, is_active: t.is_active }).select('id').single()
    if (error) throw friendly(error)
    id = data.id as string
  }
  if (items.length) {
    const { error } = await supabase.from('tna_template_items').insert(
      items.map((it, i) => ({
        template_id: id,
        sort_order: i + 1,
        code: it.code,
        name: it.name.trim(),
        category: it.category,
        anchor: it.anchor,
        offset_days: Number(it.offset_days) || 0,
        depends_on_sort: it.depends_on_sort,
        is_critical: it.is_critical,
        owner_role: it.owner_role || null,
      })),
    )
    if (error) throw friendly(error)
  }
  return id
}

export async function deleteTemplate(id: string) {
  const { error } = await supabase.from('tna_templates').delete().eq('id', id)
  if (error) throw friendly(error)
}

export const TNA_CHANGED = 'ag:tna-changed'
export const notifyTnaChanged = () => window.dispatchEvent(new Event(TNA_CHANGED))
