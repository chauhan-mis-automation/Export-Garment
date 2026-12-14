import { supabase } from './supabase'
import { downloadCSV } from './reports'

/* ---------------- Module 20: Admin, Security & Audit (PDF Page 11) ---------------- */

export type AuditRow = {
  id: number
  table_name: string
  record_id: string | null
  record_ref: string | null
  action: string
  changed: string[] | null
  old_values: Record<string, unknown> | null
  new_values: Record<string, unknown> | null
  user_id: string | null
  user_name: string | null
  created_at: string
}

/** Table name → screen name (audit filter ke liye) */
export const AUDIT_TABLES: Record<string, string> = {
  session: 'Login / logout / export',
  profiles: 'Users',
  buyers: 'Buyers',
  buyer_contacts: 'Buyer contacts',
  enquiries: 'Enquiries',
  quotations: 'Quotations',
  orders: 'Orders',
  order_styles: 'Order styles',
  order_shipments: 'Order shipments',
  order_amendments: 'PO amendments',
  samples: 'Samples',
  sample_rounds: 'Sample rounds',
  sample_stages: 'Sample stages',
  order_tna: 'T&A team / risk',
  order_milestones: 'T&A milestones',
  order_approvals: 'Order approvals',
  tna_templates: 'T&A templates',
  pp_meetings: 'PP meetings',
  enquiry_attachments: 'Enquiry files',
  order_documents: 'Order documents',
  sample_files: 'Sample files',
  approval_matrix: 'Approval hierarchy',
  app_settings: 'Security settings',
}

export type AuditFilter = { table?: string; action?: string; user?: string; from?: string; to?: string; q?: string }

export async function fetchAudit(f: AuditFilter, before?: number, limit = 100): Promise<AuditRow[]> {
  let q = supabase.from('audit_log').select('*')
  if (f.table) q = q.eq('table_name', f.table)
  if (f.action) q = q.eq('action', f.action)
  if (f.user) q = q.eq('user_id', f.user)
  if (f.from) q = q.gte('created_at', new Date(f.from + 'T00:00:00').toISOString())
  if (f.to) q = q.lt('created_at', new Date(new Date(f.to + 'T00:00:00').getTime() + 86400000).toISOString())
  if (f.q?.trim()) q = q.ilike('record_ref', `%${f.q.trim()}%`)
  if (before) q = q.lt('id', before)
  const { data, error } = await q.order('id', { ascending: false }).limit(limit)
  if (error) throw error
  return data as AuditRow[]
}

/** Audit value ko padhne layak text banao */
export function fmtVal(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'boolean') return v ? 'Yes' : 'No'
  if (typeof v === 'string') {
    if (/^\d{4}-\d{2}-\d{2}T/.test(v)) return new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(v + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    return v
  }
  if (Array.isArray(v) && v.every((x) => typeof x !== 'object')) return v.join(', ')
  const s = JSON.stringify(v)
  return s.length > 160 ? s.slice(0, 157) + '…' : s
}
export const fieldLabel = (k: string) => k.replace(/_id$/, '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())

/* ---------------- Settings ---------------- */

export type Settings = { password_min_length: number; session_idle_minutes: number; audit_retention_days: number; error_log_retention_days: number }
export const DEFAULT_SETTINGS: Settings = { password_min_length: 8, session_idle_minutes: 60, audit_retention_days: 730, error_log_retention_days: 90 }

let settingsCache: Settings | null = null
export async function fetchSettings(force = false): Promise<Settings> {
  if (settingsCache && !force) return settingsCache
  const { data, error } = await supabase.from('app_settings').select('key, value')
  if (error) return DEFAULT_SETTINGS // 011 abhi run nahi hua ho to default
  const s = { ...DEFAULT_SETTINGS }
  ;(data ?? []).forEach((r) => {
    if (r.key in s) (s as Record<string, number>)[r.key] = Number(r.value)
  })
  settingsCache = s
  return s
}

export async function saveSettings(s: Settings) {
  for (const [key, value] of Object.entries(s)) {
    const { error } = await supabase.from('app_settings').update({ value, updated_at: new Date().toISOString() }).eq('key', key)
    if (error) throw new Error(error.code === '42501' ? 'Only a Super Admin can change settings.' : error.message)
  }
  settingsCache = null
}

/* ---------------- Approval hierarchy ---------------- */

export type ApprovalRule = { doc_type: string; label: string; approver_roles: string[]; is_live: boolean; sort_order: number; max_amount?: number | null }

export async function fetchApprovalMatrix(): Promise<ApprovalRule[]> {
  const { data, error } = await supabase.from('approval_matrix').select('*').order('sort_order')
  if (error) throw error
  return data as ApprovalRule[]
}

export async function saveApprovalRoles(doc: string, roles: string[]) {
  if (!roles.length) throw new Error('Select at least one approver role (Super Admin can always approve).')
  const { error } = await supabase.from('approval_matrix').update({ approver_roles: roles, updated_at: new Date().toISOString() }).eq('doc_type', doc)
  if (error) throw new Error(error.message)
}

/** Amount limit (₹) for rules like purchase_order_small — above this, the next rule's approvers are needed */
export async function saveApprovalLimit(doc: string, amount: number) {
  if (!(amount > 0)) throw new Error('Enter a limit above 0')
  const { error } = await supabase.from('approval_matrix').update({ max_amount: amount, updated_at: new Date().toISOString() }).eq('doc_type', doc)
  if (error) throw new Error(error.message)
}

export async function fetchMyApprovalRights(): Promise<string[]> {
  const { data, error } = await supabase.rpc('my_approval_rights')
  if (error) return [] // 011 run nahi hua: neeche role-based fallback chalega
  return (data as string[]) ?? []
}

/* ---------------- Session events, error logs ---------------- */

export function logSessionEvent(action: 'login' | 'logout' | 'timeout' | 'export', note?: string) {
  void supabase.rpc('log_session_event', { p_action: action, p_note: note ?? null }).then(() => undefined, () => undefined)
}

let lastErr = 0
let errCount = 0
export function logClientError(message: string, stack?: string) {
  const now = Date.now()
  if (now - lastErr > 60000) errCount = 0
  if (++errCount > 5) return // ek minute mein 5 se zyada nahi (loop se bachao)
  lastErr = now
  void supabase
    .from('error_logs')
    .insert({ message: message.slice(0, 1000), stack: stack?.slice(0, 4000) ?? null, page: window.location.pathname, user_agent: navigator.userAgent.slice(0, 300) })
    .then(
      () => undefined,
      () => undefined,
    )
}

export type ErrorLog = { id: number; message: string; stack: string | null; page: string | null; user_agent: string | null; resolved: boolean; created_at: string; user: { full_name: string } | null }

export async function fetchErrorLogs(): Promise<ErrorLog[]> {
  const { data, error } = await supabase.from('error_logs').select('*, user:profiles(full_name)').order('created_at', { ascending: false }).limit(200)
  if (error) throw error
  return data as unknown as ErrorLog[]
}

export async function resolveError(id: number, resolved: boolean) {
  const { error } = await supabase.from('error_logs').update({ resolved }).eq('id', id)
  if (error) throw error
}

/* ---------------- Data export (ownership) ---------------- */

export const EXPORT_TABLES: { table: string; label: string }[] = [
  { table: 'buyers', label: 'Buyers' },
  { table: 'buyer_contacts', label: 'Buyer contacts' },
  { table: 'enquiries', label: 'Enquiries' },
  { table: 'enquiry_followups', label: 'Follow-ups' },
  { table: 'enquiry_meetings', label: 'Meetings' },
  { table: 'quotations', label: 'Quotations' },
  { table: 'orders', label: 'Orders' },
  { table: 'order_styles', label: 'Order styles' },
  { table: 'order_shipments', label: 'Order shipments' },
  { table: 'order_amendments', label: 'PO amendments' },
  { table: 'samples', label: 'Samples' },
  { table: 'sample_rounds', label: 'Sample rounds' },
  { table: 'order_milestones', label: 'T&A milestones' },
  { table: 'order_approvals', label: 'Order approvals' },
  { table: 'order_communications', label: 'Buyer communication log' },
  { table: 'pp_meetings', label: 'PP meetings' },
  { table: 'profiles', label: 'Users (no passwords)' },
  { table: 'audit_log', label: 'Audit log' },
]

export async function exportTable(table: string, label: string) {
  const rows: Record<string, unknown>[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select('*').range(from, from + 999)
    if (error) throw new Error(error.message)
    rows.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  if (!rows.length) throw new Error(`${label}: no rows to export.`)
  const headers = Array.from(new Set(rows.flatMap((r) => Object.keys(r))))
  const stamp = new Date().toISOString().slice(0, 10)
  downloadCSV(
    `${label.replace(/[^a-zA-Z0-9]+/g, '_')}_${stamp}.csv`,
    headers,
    rows.map((r) => headers.map((h) => (r[h] !== null && typeof r[h] === 'object' ? JSON.stringify(r[h]) : (r[h] as string | number | null)))),
  )
  logSessionEvent('export', `${label} · ${rows.length} rows`)
  return rows.length
}
