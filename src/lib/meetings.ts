import { todayISO } from './enquiries'
import { supabase } from './supabase'

export const MEETING_MODES = [
  { value: 'in_person', label: 'In person' },
  { value: 'video', label: 'Video call' },
  { value: 'phone', label: 'Phone call' },
] as const
export type MeetingMode = (typeof MEETING_MODES)[number]['value']

export type Meeting = {
  id: string
  enquiry_id: string
  title: string
  mode: MeetingMode
  start_at: string
  end_at: string | null
  location: string | null
  contact_id: string | null
  organizer_id: string
  status: 'scheduled' | 'completed' | 'cancelled'
  outcome_note: string | null
  completed_at: string | null
  contact: { id: string; name: string; designation: string | null } | null
  organizer: { id: string; full_name: string } | null
  enquiry?: { id: string; enquiry_no: string; buyer_id: string; owner_id: string; contact_id: string | null; buyer: { legal_name: string } | null } | null
}

export type MeetingState = 'upcoming' | 'today' | 'pending' | 'completed' | 'cancelled'

/** Local date (YYYY-MM-DD) of a timestamp */
export const localDay = (ts: string) => {
  const d = new Date(ts)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

export function meetingState(m: Pick<Meeting, 'status' | 'start_at'>): MeetingState {
  if (m.status === 'completed') return 'completed'
  if (m.status === 'cancelled') return 'cancelled'
  const day = localDay(m.start_at)
  const t = todayISO()
  if (day === t) return 'today'
  return day > t ? 'upcoming' : 'pending'
}

export const meetingStateInfo: Record<MeetingState, { label: string; cls: string; dot: string }> = {
  upcoming: { label: 'Upcoming', cls: 'bg-violet-50 text-violet-700 ring-violet-200', dot: 'bg-violet-500' },
  today: { label: 'Today', cls: 'bg-marigold-100 text-marigold-600 ring-marigold-300', dot: 'bg-marigold-400' },
  pending: { label: 'Update pending', cls: 'bg-orange-50 text-orange-700 ring-orange-200', dot: 'bg-orange-500' },
  completed: { label: 'Completed', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200', dot: 'bg-emerald-500' },
  cancelled: { label: 'Cancelled', cls: 'bg-linen-200 text-text-muted ring-linen-300', dot: 'bg-text-muted' },
}

export const timeRange = (m: Pick<Meeting, 'start_at' | 'end_at'>) => {
  const f = (s: string) => new Date(s).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
  return m.end_at ? `${f(m.start_at)} – ${f(m.end_at)}` : f(m.start_at)
}

function friendly(error: { code?: string; message: string }) {
  if (error.code === '42501') return new Error('You do not have permission to do this.')
  if (error.message.includes('enquiry_meetings_time_chk')) return new Error('End time must be after start time.')
  return new Error(error.message)
}

const SELECT =
  'id, enquiry_id, title, mode, start_at, end_at, location, contact_id, organizer_id, status, outcome_note, completed_at, contact:buyer_contacts(id, name, designation), organizer:profiles!enquiry_meetings_organizer_id_fkey(id, full_name)'

export async function fetchMeetings(enquiryId: string): Promise<Meeting[]> {
  const { data, error } = await supabase.from('enquiry_meetings').select(SELECT).eq('enquiry_id', enquiryId).order('start_at')
  if (error) throw error
  return data as unknown as Meeting[]
}

export async function fetchMeetingsRange(from: string, to: string, userId?: string): Promise<Meeting[]> {
  let q = supabase
    .from('enquiry_meetings')
    .select(`${SELECT}, enquiry:enquiries(id, enquiry_no, buyer_id, owner_id, contact_id, buyer:buyers(legal_name))`)
    .gte('start_at', new Date(`${from}T00:00:00`).toISOString())
    .lte('start_at', new Date(`${to}T23:59:59`).toISOString())
    .order('start_at')
  if (userId) q = q.eq('organizer_id', userId)
  const { data, error } = await q
  if (error) throw error
  return data as unknown as Meeting[]
}

/** Dashboard: aaj ki meetings (mere, jo cancel nahi hui) */
export async function countTodayMeetings(userId: string): Promise<number> {
  const t = todayISO()
  const { count, error } = await supabase
    .from('enquiry_meetings')
    .select('id', { count: 'exact', head: true })
    .eq('organizer_id', userId)
    .eq('status', 'scheduled')
    .gte('start_at', new Date(`${t}T00:00:00`).toISOString())
    .lte('start_at', new Date(`${t}T23:59:59`).toISOString())
  if (error) return 0
  return count ?? 0
}

export type MeetingInput = {
  enquiry_id: string
  title: string
  mode: MeetingMode
  start_at: string
  end_at: string | null
  location: string | null
  contact_id: string | null
  organizer_id: string
}

export async function saveMeeting(input: MeetingInput, id?: string) {
  const { error } = id
    ? await supabase.from('enquiry_meetings').update(input).eq('id', id)
    : await supabase.from('enquiry_meetings').insert(input)
  if (error) throw friendly(error)
}

export async function cancelMeeting(id: string) {
  const { error } = await supabase.from('enquiry_meetings').update({ status: 'cancelled' }).eq('id', id)
  if (error) throw friendly(error)
}

export async function completeMeeting(p: { id: string; note: string; nextTitle: string; nextDue: string }) {
  const { error } = await supabase.rpc('complete_meeting', {
    p_meeting_id: p.id,
    p_note: p.note.trim() || null,
    p_next_title: p.nextTitle.trim() || null,
    p_next_due: p.nextDue || null,
  })
  if (error) throw friendly(error)
}

export const MEETINGS_CHANGED = 'ag:meetings-changed'
export const notifyMeetingsChanged = () => window.dispatchEvent(new Event(MEETINGS_CHANGED))
