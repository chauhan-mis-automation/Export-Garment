import { AnimatePresence, motion } from 'framer-motion'
import { CalendarClock, Check, ChevronDown, Clock, MapPin, Pencil, Phone, Users, Video, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchSalespeople, todayISO, type Enquiry } from '../../lib/enquiries'
import { addDaysISO, notifyFollowupsChanged } from '../../lib/followups'
import {
  MEETINGS_CHANGED,
  MEETING_MODES,
  cancelMeeting,
  completeMeeting,
  fetchMeetings,
  meetingState,
  meetingStateInfo,
  notifyMeetingsChanged,
  saveMeeting,
  timeRange,
  type Meeting,
  type MeetingMode,
} from '../../lib/meetings'
import { supabase } from '../../lib/supabase'
import Modal from '../ui/Modal'
import { Card, ErrorBox, Field, Spinner } from '../ui/common'

export const modeIcon: Record<MeetingMode, typeof Users> = { in_person: Users, video: Video, phone: Phone }

export function MeetingBadge({ m }: { m: Pick<Meeting, 'status' | 'start_at'> }) {
  const s = meetingStateInfo[meetingState(m)]
  return <span className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ${s.cls}`}>{s.label}</span>
}

const fmtDay = (ts: string) => new Date(ts).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })

/** Ek meeting ki row — enquiry page aur calendar dono jagah */
export function MeetingRow({
  m,
  canEdit,
  showEnquiry,
  showOrganizer,
  onComplete,
  onEdit,
  onCancel,
}: {
  m: Meeting
  canEdit: boolean
  showEnquiry?: boolean
  showOrganizer?: boolean
  onComplete?: (m: Meeting) => void
  onEdit?: (m: Meeting) => void
  onCancel?: (m: Meeting) => void
}) {
  const Icon = modeIcon[m.mode]
  const st = meetingState(m)
  const open = m.status === 'scheduled'
  return (
    <div className={`rounded-xl bg-white p-3 ring-1 ring-linen-200 ${st === 'cancelled' ? 'opacity-60' : ''}`}>
      <div className="flex items-start gap-3">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ring-1 ${meetingStateInfo[st].cls}`}>
          <Icon size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <p className={`text-sm font-medium text-text-strong ${st === 'cancelled' ? 'line-through' : ''}`}>{m.title}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-muted">
            <MeetingBadge m={m} />
            <span className="flex items-center gap-1">
              <Clock size={12} /> {fmtDay(m.start_at)} · {timeRange(m)}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-text-muted">
            {m.contact && <span>With {m.contact.name}</span>}
            {m.location && (
              <span className="flex min-w-0 items-center gap-1">
                <MapPin size={12} className="shrink-0" />
                {/^https?:\/\//.test(m.location) ? (
                  <a href={m.location} target="_blank" rel="noreferrer" className="truncate text-ink-600 hover:underline">
                    Join link
                  </a>
                ) : (
                  <span className="truncate">{m.location}</span>
                )}
              </span>
            )}
            {showOrganizer && m.organizer && <span>· {m.organizer.full_name}</span>}
          </div>
          {showEnquiry && m.enquiry && (
            <Link to={`/enquiries/${m.enquiry.id}`} className="mt-1 inline-block text-xs text-text-muted hover:underline">
              <span className="font-mono font-semibold text-ink-700">{m.enquiry.enquiry_no}</span> · {m.enquiry.buyer?.legal_name}
            </Link>
          )}
          {m.outcome_note && <p className="mt-1.5 text-xs text-text-strong">“{m.outcome_note}”</p>}
        </div>
      </div>
      {canEdit && open && (onComplete || onEdit || onCancel) && (
        <div className="mt-3 flex gap-1.5 border-t border-linen-200 pt-2.5">
          {onComplete && (
            <button onClick={() => onComplete(m)} className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50">
              <Check size={14} /> {st === 'upcoming' ? 'Mark done' : 'Add outcome'}
            </button>
          )}
          {onEdit && (
            <button onClick={() => onEdit(m)} className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-700 hover:bg-ink-50">
              <Pencil size={13} /> Reschedule
            </button>
          )}
          {onCancel && (
            <button onClick={() => onCancel(m)} className="ml-auto flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50">
              <X size={14} /> Cancel
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/* =============================== Meetings card (enquiry page) =============================== */

export function MeetingsCard({ enquiry, canEdit, notify }: { enquiry: Enquiry; canEdit: boolean; notify: (t: 'success' | 'error', m: string) => void }) {
  const [items, setItems] = useState<Meeting[]>([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<Meeting | 'new' | null>(null)
  const [completing, setCompleting] = useState<Meeting | null>(null)
  const [showPast, setShowPast] = useState(false)

  const load = useCallback(async () => {
    try {
      setItems(await fetchMeetings(enquiry.id))
    } catch (e) {
      notify('error', e instanceof Error ? e.message : 'Could not load meetings')
    } finally {
      setLoading(false)
    }
  }, [enquiry.id, notify])

  useEffect(() => {
    load()
    window.addEventListener(MEETINGS_CHANGED, load)
    return () => window.removeEventListener(MEETINGS_CHANGED, load)
  }, [load])

  const active = items.filter((m) => m.status === 'scheduled')
  const past = items.filter((m) => m.status !== 'scheduled').sort((a, b) => b.start_at.localeCompare(a.start_at))

  async function cancel(m: Meeting) {
    if (!confirm(`Cancel "${m.title}"?`)) return
    try {
      await cancelMeeting(m.id)
      notify('success', 'Meeting cancelled')
      notifyMeetingsChanged()
    } catch (e) {
      notify('error', e instanceof Error ? e.message : 'Could not cancel')
    }
  }

  return (
    <Card
      title={`Meetings (${active.length})`}
      action={
        canEdit && (
          <button onClick={() => setEditing('new')} className="btn-ghost !py-2">
            <CalendarClock size={15} /> Schedule
          </button>
        )
      }
    >
      {loading ? (
        <div className="h-12 animate-pulse rounded-xl bg-linen-200/60" />
      ) : active.length === 0 ? (
        <p className="text-sm text-text-muted">No scheduled meetings.</p>
      ) : (
        <div className="space-y-2">
          {active.map((m) => (
            <MeetingRow key={m.id} m={m} canEdit={canEdit} onComplete={setCompleting} onEdit={setEditing} onCancel={cancel} />
          ))}
        </div>
      )}

      {past.length > 0 && (
        <div className="mt-4">
          <button onClick={() => setShowPast((s) => !s)} className="flex items-center gap-1 text-xs font-medium text-text-muted hover:text-ink-700">
            <ChevronDown size={14} className={`transition ${showPast ? 'rotate-180' : ''}`} /> {past.length} completed / cancelled
          </button>
          <AnimatePresence>
            {showPast && (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                <div className="mt-2 space-y-2">
                  {past.map((m) => (
                    <MeetingRow key={m.id} m={m} canEdit={false} />
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      <ScheduleMeetingModal
        key={editing === 'new' ? 'new' : (editing?.id ?? 'none')}
        open={editing !== null}
        meeting={editing === 'new' ? null : editing}
        enquiry={enquiry}
        onClose={() => setEditing(null)}
        onDone={(msg) => {
          setEditing(null)
          notify('success', msg)
          notifyMeetingsChanged()
        }}
      />
      <CompleteMeetingModal
        key={completing?.id ?? 'none'}
        meeting={completing}
        onClose={() => setCompleting(null)}
        onDone={() => {
          setCompleting(null)
          notify('success', 'Meeting completed')
          notifyMeetingsChanged()
          notifyFollowupsChanged()
          window.dispatchEvent(new Event('ag:activities-changed'))
          window.dispatchEvent(new Event('ag:followups-card-refresh'))
        }}
      />
    </Card>
  )
}

/* =============================== Schedule / reschedule =============================== */

const toLocalInput = (ts: string) => {
  const d = new Date(ts)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
const timeOf = (ts: string) => toLocalInput(ts).slice(11, 16)

export function ScheduleMeetingModal({
  open,
  meeting,
  enquiry,
  onClose,
  onDone,
}: {
  open: boolean
  meeting: Meeting | null
  enquiry: Pick<Enquiry, 'id' | 'buyer_id' | 'owner_id' | 'contact_id' | 'enquiry_no'> & { buyer?: { legal_name: string } | null }
  onClose: () => void
  onDone: (msg: string) => void
}) {
  const [title, setTitle] = useState(meeting?.title ?? '')
  const [mode, setMode] = useState<MeetingMode>(meeting?.mode ?? 'in_person')
  const [date, setDate] = useState(meeting ? toLocalInput(meeting.start_at).slice(0, 10) : addDaysISO(1))
  const [start, setStart] = useState(meeting ? timeOf(meeting.start_at) : '11:00')
  const [end, setEnd] = useState(meeting?.end_at ? timeOf(meeting.end_at) : '12:00')
  const [location, setLocation] = useState(meeting?.location ?? '')
  const [contactId, setContactId] = useState(meeting ? (meeting.contact_id ?? '') : (enquiry.contact_id ?? ''))
  const [organizer, setOrganizer] = useState(meeting?.organizer_id ?? enquiry.owner_id)
  const [contacts, setContacts] = useState<{ id: string; name: string }[]>([])
  const [people, setPeople] = useState<{ id: string; full_name: string }[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    fetchSalespeople().then(setPeople).catch(() => {})
    supabase
      .from('buyer_contacts')
      .select('id, name')
      .eq('buyer_id', enquiry.buyer_id)
      .order('name')
      .then(({ data }) => data && setContacts(data))
  }, [open, enquiry.buyer_id])

  async function save() {
    if (!title.trim()) return setError('Enter a meeting title.')
    if (!date || !start) return setError('Select date and start time.')
    if (end && end <= start) return setError('End time must be after start time.')
    setSaving(true)
    setError(null)
    try {
      await saveMeeting(
        {
          enquiry_id: enquiry.id,
          title: title.trim(),
          mode,
          start_at: new Date(`${date}T${start}`).toISOString(),
          end_at: end ? new Date(`${date}T${end}`).toISOString() : null,
          location: location.trim() || null,
          contact_id: contactId || null,
          organizer_id: organizer,
        },
        meeting?.id,
      )
      onDone(meeting ? 'Meeting rescheduled' : 'Meeting scheduled')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={meeting ? 'Reschedule meeting' : 'Schedule meeting'}
      subtitle={`${enquiry.enquiry_no}${enquiry.buyer ? ' · ' + enquiry.buyer.legal_name : ''}`}
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button onClick={save} disabled={saving} className="btn-primary">
            {saving && <Spinner />} {meeting ? 'Save' : 'Schedule'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Meeting title" required>
          <input value={title} onChange={(e) => setTitle(e.target.value)} className="input" placeholder="e.g. Fit sample review with John" autoFocus />
        </Field>
        <div>
          <span className="mb-1.5 block text-sm font-medium text-text-strong">Type</span>
          <div className="flex flex-wrap gap-2">
            {MEETING_MODES.map((m) => {
              const I = modeIcon[m.value]
              return (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setMode(m.value)}
                  aria-pressed={mode === m.value}
                  className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-medium ring-1 transition ${
                    mode === m.value ? 'bg-ink-700 text-white ring-ink-700' : 'bg-white text-text-strong ring-linen-300 hover:ring-ink-200'
                  }`}
                >
                  <I size={14} /> {m.label}
                </button>
              )
            })}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_120px_120px]">
          <Field label="Date" required>
            <input type="date" value={date} min={meeting ? undefined : todayISO()} onChange={(e) => setDate(e.target.value)} className="input" />
          </Field>
          <Field label="Start" required>
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className="input" />
          </Field>
          <Field label="End">
            <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className="input" />
          </Field>
        </div>
        <Field label={mode === 'video' ? 'Video link' : mode === 'phone' ? 'Phone number' : 'Location'}>
          <input
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="input"
            placeholder={mode === 'video' ? 'https://meet.google.com/…' : mode === 'phone' ? '+44 7700 900123' : 'Noida factory, Sector 63'}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Buyer contact">
            <select value={contactId} onChange={(e) => setContactId(e.target.value)} className="input-select w-full">
              <option value="">—</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Our side (organizer)">
            <select value={organizer} onChange={(e) => setOrganizer(e.target.value)} className="input-select w-full">
              {people.length === 0 && <option value={organizer}>—</option>}
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <ErrorBox text={error} />
      </div>
    </Modal>
  )
}

/* =============================== Complete meeting =============================== */

export function CompleteMeetingModal({ meeting, onClose, onDone }: { meeting: Meeting | null; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('')
  const [nextOn, setNextOn] = useState(false)
  const [nextTitle, setNextTitle] = useState('')
  const [nextDue, setNextDue] = useState(addDaysISO(3))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    if (!meeting) return
    if (!note.trim()) return setError('Enter the meeting outcome.')
    if (nextOn && !nextTitle.trim()) return setError('Enter the next follow-up task.')
    setSaving(true)
    setError(null)
    try {
      await completeMeeting({ id: meeting.id, note, nextTitle: nextOn ? nextTitle : '', nextDue })
      onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
      setSaving(false)
    }
  }

  return (
    <Modal
      open={!!meeting}
      onClose={onClose}
      title="Meeting outcome"
      subtitle={meeting ? `${meeting.title} · ${fmtDay(meeting.start_at)}` : undefined}
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button onClick={save} disabled={saving} className="btn-primary !bg-emerald-600 hover:!bg-emerald-700">
            {saving ? <Spinner /> : <Check size={16} />} Mark completed
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label="Meeting outcome" required hint="Also saved to communication history">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} className="input resize-none" placeholder="e.g. Buyer approved the fit sample, sleeve to be 1 cm shorter" autoFocus />
        </Field>
        <div className="rounded-xl bg-white p-4 ring-1 ring-linen-200">
          <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-text-strong">
            <input type="checkbox" checked={nextOn} onChange={(e) => setNextOn(e.target.checked)} className="h-4 w-4 accent-[#3f4ca8]" />
            Also set the next follow-up
          </label>
          {nextOn && (
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_170px]">
              <input value={nextTitle} onChange={(e) => setNextTitle(e.target.value)} className="input" placeholder="e.g. Send PP sample" />
              <input type="date" value={nextDue} min={todayISO()} onChange={(e) => setNextDue(e.target.value)} className="input" />
            </div>
          )}
        </div>
        <ErrorBox text={error} />
      </div>
    </Modal>
  )
}
