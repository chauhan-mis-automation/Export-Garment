import { supabase } from './supabase'
import { todayISO } from './enquiries'

export const ACTIVITY_TYPES = [
  { value: 'call', label: 'Call' },
  { value: 'email', label: 'Email' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'meeting', label: 'Meeting' },
  { value: 'other', label: 'Other' },
] as const
export type ActivityType = (typeof ACTIVITY_TYPES)[number]['value']

export type Activity = {
  id: string
  enquiry_id: string
  type: ActivityType
  notes: string
  activity_at: string
  contact: { id: string; name: string } | null
  created_by_profile: { full_name: string } | null
}

export type Followup = {
  id: string
  enquiry_id: string
  title: string
  due_date: string
  assigned_to: string
  status: 'open' | 'done' | 'cancelled'
  done_at: string | null
  done_note: string | null
  assignee: { id: string; full_name: string } | null
  enquiry?: { id: string; enquiry_no: string; status: string; buyer: { legal_name: string } | null } | null
}

function friendly(error: { code?: string; message: string }) {
  if (error.code === '42501') return new Error('You do not have permission to do this.')
  return new Error(error.message)
}

/* ---------- Due helpers ---------- */
export type DueState = 'overdue' | 'today' | 'upcoming'
export function dueState(due: string): DueState {
  const t = todayISO()
  return due < t ? 'overdue' : due === t ? 'today' : 'upcoming'
}
export const dueCls: Record<DueState, string> = {
  overdue: 'bg-red-50 text-red-700 ring-red-200',
  today: 'bg-marigold-100 text-marigold-600 ring-marigold-300',
  upcoming: 'bg-ink-50 text-ink-700 ring-ink-100',
}
export function dueLabel(due: string) {
  const s = dueState(due)
  if (s === 'today') return 'Today'
  const days = Math.round((new Date(due + 'T00:00:00').getTime() - new Date(todayISO() + 'T00:00:00').getTime()) / 86400000)
  if (s === 'overdue') return days === -1 ? 'Yesterday' : `${-days} days overdue`
  if (days === 1) return 'Tomorrow'
  return new Date(due + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
}
export const addDaysISO = (n: number) => {
  const d = new Date(todayISO() + 'T00:00:00')
  d.setDate(d.getDate() + n)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

/* ---------- Activities ---------- */
export async function fetchActivities(enquiryId: string): Promise<Activity[]> {
  const { data, error } = await supabase
    .from('enquiry_activities')
    .select('id, enquiry_id, type, notes, activity_at, contact:buyer_contacts(id, name), created_by_profile:profiles!enquiry_activities_created_by_fkey(full_name)')
    .eq('enquiry_id', enquiryId)
    .order('activity_at', { ascending: false })
  if (error) throw error
  return data as unknown as Activity[]
}

export async function logActivity(input: { enquiry_id: string; type: ActivityType; notes: string; contact_id: string | null; activity_at: string }) {
  const { error } = await supabase.from('enquiry_activities').insert(input)
  if (error) throw friendly(error)
}

/* ---------- Follow-ups ---------- */
const FU_SELECT = 'id, enquiry_id, title, due_date, assigned_to, status, done_at, done_note, assignee:profiles!enquiry_followups_assigned_to_fkey(id, full_name)'

export async function fetchFollowups(enquiryId: string): Promise<Followup[]> {
  const { data, error } = await supabase
    .from('enquiry_followups')
    .select(FU_SELECT)
    .eq('enquiry_id', enquiryId)
    .order('due_date')
  if (error) throw error
  return data as unknown as Followup[]
}

/** "My follow-ups" page — userId na ho to sabke (director/admin ke liye) */
export async function fetchAllFollowups(opts: { userId?: string; status: 'open' | 'done' }): Promise<Followup[]> {
  let q = supabase
    .from('enquiry_followups')
    .select(`${FU_SELECT}, enquiry:enquiries(id, enquiry_no, status, buyer:buyers(legal_name))`)
    .eq('status', opts.status)
  if (opts.userId) q = q.eq('assigned_to', opts.userId)
  q = opts.status === 'open' ? q.order('due_date') : q.order('done_at', { ascending: false }).limit(100)
  const { data, error } = await q
  if (error) throw error
  return data as unknown as Followup[]
}

/** Sidebar badge: aaj ke + overdue (sirf mere) */
export async function countMyDueFollowups(userId: string): Promise<number> {
  const { count, error } = await supabase
    .from('enquiry_followups')
    .select('id', { count: 'exact', head: true })
    .eq('assigned_to', userId)
    .eq('status', 'open')
    .lte('due_date', todayISO())
  if (error) return 0
  return count ?? 0
}

export async function addFollowup(input: { enquiry_id: string; title: string; due_date: string; assigned_to: string }) {
  const { error } = await supabase.from('enquiry_followups').insert(input)
  if (error) throw friendly(error)
}

export async function completeFollowup(p: { id: string; note: string; activityType: ActivityType | null; nextTitle: string; nextDue: string }) {
  const { error } = await supabase.rpc('complete_followup', {
    p_followup_id: p.id,
    p_note: p.note.trim() || null,
    p_activity_type: p.activityType,
    p_next_title: p.nextTitle.trim() || null,
    p_next_due: p.nextDue || null,
  })
  if (error) throw friendly(error)
}

export async function cancelFollowup(id: string) {
  const { error } = await supabase.from('enquiry_followups').update({ status: 'cancelled' }).eq('id', id)
  if (error) throw friendly(error)
}

/** Badge ko refresh karne ke liye simple event */
export const FOLLOWUPS_CHANGED = 'ag:followups-changed'
export const notifyFollowupsChanged = () => window.dispatchEvent(new Event(FOLLOWUPS_CHANGED))

/* ---------- Calendar (date range) ---------- */
export type CalendarFollowup = Followup & {
  enquiry: { id: string; enquiry_no: string; status: string; buyer: { legal_name: string } | null } | null
}
export type CalendarActivity = Activity & {
  enquiry: { id: string; enquiry_no: string; buyer: { legal_name: string } | null } | null
}

export async function fetchCalendar(from: string, to: string, userId?: string) {
  let fq = supabase
    .from('enquiry_followups')
    .select(`${FU_SELECT}, enquiry:enquiries(id, enquiry_no, status, buyer:buyers(legal_name))`)
    .gte('due_date', from)
    .lte('due_date', to)
    .neq('status', 'cancelled')
    .order('due_date')
  if (userId) fq = fq.eq('assigned_to', userId)

  let aq = supabase
    .from('enquiry_activities')
    .select(
      'id, enquiry_id, type, notes, activity_at, contact:buyer_contacts(id, name), created_by_profile:profiles!enquiry_activities_created_by_fkey(full_name), enquiry:enquiries(id, enquiry_no, buyer:buyers(legal_name))',
    )
    .gte('activity_at', new Date(`${from}T00:00:00`).toISOString())
    .lte('activity_at', new Date(`${to}T23:59:59`).toISOString())
    .is('meeting_id', null) // meeting wali entries calendar par meeting ke roop mein hi dikhti hain
    .order('activity_at')
  if (userId) aq = aq.eq('created_by', userId)

  const [f, a] = await Promise.all([fq, aq])
  if (f.error) throw f.error
  if (a.error) throw a.error
  return { followups: f.data as unknown as CalendarFollowup[], activities: a.data as unknown as CalendarActivity[] }
}
