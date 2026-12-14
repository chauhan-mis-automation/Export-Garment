import { AnimatePresence, motion } from 'framer-motion'
import { CalendarPlus, Check, ChevronDown, Mail, MessageCircle, MessageSquarePlus, Phone, Users, X, StickyNote } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { fetchSalespeople, formatDate, todayISO, type Enquiry } from '../../lib/enquiries'
import {
  ACTIVITY_TYPES,
  addDaysISO,
  addFollowup,
  cancelFollowup,
  completeFollowup,
  dueCls,
  dueLabel,
  dueState,
  fetchActivities,
  fetchFollowups,
  logActivity,
  notifyFollowupsChanged,
  type Activity,
  type ActivityType,
  type Followup,
} from '../../lib/followups'
import Modal from '../ui/Modal'
import { Card, ErrorBox, Field, Spinner } from '../ui/common'

const typeIcon: Record<ActivityType, typeof Phone> = { call: Phone, email: Mail, whatsapp: MessageCircle, meeting: Users, other: StickyNote }

export function DueBadge({ due }: { due: string }) {
  return <span className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ${dueCls[dueState(due)]}`}>{dueLabel(due)}</span>
}

const QUICK = [
  { label: 'Tomorrow', days: 1 },
  { label: '3 days', days: 3 },
  { label: '1 week', days: 7 },
]

/* =============================== Follow-ups card =============================== */

export function FollowupsCard({ enquiry, canEdit, notify }: { enquiry: Enquiry; canEdit: boolean; notify: (t: 'success' | 'error', m: string) => void }) {
  const [items, setItems] = useState<Followup[]>([])
  const [loading, setLoading] = useState(true)
  const [adding, setAdding] = useState(false)
  const [completing, setCompleting] = useState<Followup | null>(null)
  const [showDone, setShowDone] = useState(false)

  const load = useCallback(async () => {
    try {
      setItems(await fetchFollowups(enquiry.id))
    } catch (e) {
      notify('error', e instanceof Error ? e.message : 'Could not load follow-ups')
    } finally {
      setLoading(false)
    }
  }, [enquiry.id, notify])

  useEffect(() => {
    load()
    const h = () => load()
    window.addEventListener('ag:followups-card-refresh', h)
    return () => window.removeEventListener('ag:followups-card-refresh', h)
  }, [load])

  const open = items.filter((i) => i.status === 'open')
  const closed = items.filter((i) => i.status !== 'open').sort((a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? ''))

  async function cancel(f: Followup) {
    if (!confirm(`Cancel "${f.title}"?`)) return
    try {
      await cancelFollowup(f.id)
      notifyFollowupsChanged()
      load()
    } catch (e) {
      notify('error', e instanceof Error ? e.message : 'Could not cancel')
    }
  }

  return (
    <Card
      title={`Follow-ups (${open.length})`}
      action={
        canEdit && (
          <button onClick={() => setAdding(true)} className="btn-ghost !py-2">
            <CalendarPlus size={15} /> Add
          </button>
        )
      }
    >
      {loading ? (
        <div className="h-12 animate-pulse rounded-xl bg-linen-200/60" />
      ) : open.length === 0 ? (
        <p className="text-sm text-text-muted">No pending follow-ups.</p>
      ) : (
        <ul className="space-y-2">
          <AnimatePresence initial={false}>
            {open.map((f) => (
              <motion.li
                key={f.id}
                layout
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: 20 }}
                className="flex items-start gap-3 rounded-xl bg-white p-3 ring-1 ring-linen-200"
              >
                {canEdit ? (
                  <button
                    onClick={() => setCompleting(f)}
                    className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md border border-linen-300 text-transparent transition hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-600"
                    title="Mark done"
                    aria-label="Mark done"
                  >
                    <Check size={13} strokeWidth={3} />
                  </button>
                ) : (
                  <span className="mt-0.5 h-5 w-5 shrink-0 rounded-md border border-linen-300" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-text-strong">{f.title}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-muted">
                    <DueBadge due={f.due_date} />
                    <span>{formatDate(f.due_date)}</span>
                    <span>· {f.assignee?.full_name}</span>
                  </div>
                </div>
                {canEdit && (
                  <button onClick={() => cancel(f)} className="rounded-md p-1 text-text-muted hover:bg-linen-200 hover:text-red-600" title="Cancel" aria-label="Cancel follow-up">
                    <X size={15} />
                  </button>
                )}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      {closed.length > 0 && (
        <div className="mt-4">
          <button onClick={() => setShowDone((s) => !s)} className="flex items-center gap-1 text-xs font-medium text-text-muted hover:text-ink-700">
            <ChevronDown size={14} className={`transition ${showDone ? 'rotate-180' : ''}`} /> {closed.length} completed / cancelled
          </button>
          {showDone && (
            <ul className="mt-2 space-y-1.5">
              {closed.map((f) => (
                <li key={f.id} className="rounded-lg px-3 py-2 text-sm text-text-muted ring-1 ring-linen-200">
                  <span className={f.status === 'done' ? 'line-through' : 'italic'}>{f.title}</span>
                  <span className="ml-2 text-xs">
                    {f.status === 'done' ? `done ${f.done_at ? formatDate(f.done_at) : ''}` : 'cancelled'}
                  </span>
                  {f.done_note && <p className="mt-0.5 text-xs text-text-strong">“{f.done_note}”</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <AddFollowupModal
        key={adding ? 'a' : 'b'}
        open={adding}
        enquiryId={enquiry.id}
        defaultAssignee={enquiry.owner_id}
        onClose={() => setAdding(false)}
        onDone={() => {
          setAdding(false)
          notify('success', 'Follow-up added')
          notifyFollowupsChanged()
          load()
        }}
      />
      <CompleteFollowupModal
        key={completing?.id ?? 'none'}
        followup={completing}
        onClose={() => setCompleting(null)}
        onDone={() => {
          setCompleting(null)
          notify('success', 'Follow-up marked done')
          notifyFollowupsChanged()
          load()
          window.dispatchEvent(new Event('ag:activities-changed'))
        }}
      />
    </Card>
  )
}

/* =============================== Add follow-up =============================== */

function AddFollowupModal({
  open,
  enquiryId,
  defaultAssignee,
  onClose,
  onDone,
}: {
  open: boolean
  enquiryId: string
  defaultAssignee: string
  onClose: () => void
  onDone: () => void
}) {
  const [title, setTitle] = useState('')
  const [due, setDue] = useState(addDaysISO(1))
  const [assignee, setAssignee] = useState(defaultAssignee)
  const [people, setPeople] = useState<{ id: string; full_name: string }[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) fetchSalespeople().then(setPeople).catch(() => {})
  }, [open])

  async function save() {
    if (!title.trim()) return setError('Enter the follow-up task.')
    if (!due) return setError('Select a date.')
    setSaving(true)
    setError(null)
    try {
      await addFollowup({ enquiry_id: enquiryId, title: title.trim(), due_date: due, assigned_to: assignee })
      onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add follow-up"
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button onClick={save} disabled={saving} className="btn-primary">
            {saving && <Spinner />} Add follow-up
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Follow-up task" required>
          <input value={title} onChange={(e) => setTitle(e.target.value)} className="input" placeholder="e.g. Send revised costing to John" autoFocus />
        </Field>
        <Field label="Next follow-up date" required>
          <div className="space-y-2">
            <input type="date" value={due} min={todayISO()} onChange={(e) => setDue(e.target.value)} className="input" />
            <div className="flex gap-2">
              {QUICK.map((q) => (
                <button
                  key={q.days}
                  type="button"
                  onClick={() => setDue(addDaysISO(q.days))}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium ring-1 transition ${
                    due === addDaysISO(q.days) ? 'bg-ink-700 text-white ring-ink-700' : 'bg-white text-text-strong ring-linen-300 hover:ring-ink-200'
                  }`}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>
        </Field>
        <Field label="Assign to">
          <select value={assignee} onChange={(e) => setAssignee(e.target.value)} className="input-select w-full">
            {people.length === 0 && <option value={assignee}>—</option>}
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name}
              </option>
            ))}
          </select>
        </Field>
        <ErrorBox text={error} />
      </div>
    </Modal>
  )
}

/* =============================== Complete follow-up =============================== */

export function CompleteFollowupModal({ followup, onClose, onDone }: { followup: Followup | null; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('')
  const [type, setType] = useState<ActivityType | null>('call')
  const [nextOn, setNextOn] = useState(false)
  const [nextTitle, setNextTitle] = useState('')
  const [nextDue, setNextDue] = useState(addDaysISO(3))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    if (!followup) return
    if (nextOn && !nextTitle.trim()) return setError('Enter the next follow-up task.')
    setSaving(true)
    setError(null)
    try {
      await completeFollowup({ id: followup.id, note, activityType: note.trim() ? type : null, nextTitle: nextOn ? nextTitle : '', nextDue })
      onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
      setSaving(false)
    }
  }

  return (
    <Modal
      open={!!followup}
      onClose={onClose}
      title="Mark follow-up done"
      subtitle={followup?.title}
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button onClick={save} disabled={saving} className="btn-primary !bg-emerald-600 hover:!bg-emerald-700">
            {saving ? <Spinner /> : <Check size={16} />} Done
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label="What happened? (call notes)" hint="If filled, this is also saved to communication history">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className="input resize-none" placeholder="e.g. Buyer found GBP 4.10 too high, wants 3.90" autoFocus />
        </Field>
        {note.trim() && (
          <div>
            <span className="mb-1.5 block text-sm font-medium text-text-strong">How did you communicate?</span>
            <TypePicker value={type ?? 'call'} onChange={setType} />
          </div>
        )}
        <div className="rounded-xl bg-white p-4 ring-1 ring-linen-200">
          <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-text-strong">
            <input type="checkbox" checked={nextOn} onChange={(e) => setNextOn(e.target.checked)} className="h-4 w-4 accent-[#3f4ca8]" />
            Also set the next follow-up
          </label>
          <AnimatePresence>
            {nextOn && (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_170px]">
                  <input value={nextTitle} onChange={(e) => setNextTitle(e.target.value)} className="input" placeholder="e.g. Send revised costing" />
                  <input type="date" value={nextDue} min={todayISO()} onChange={(e) => setNextDue(e.target.value)} className="input" />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <ErrorBox text={error} />
      </div>
    </Modal>
  )
}

function TypePicker({ value, onChange }: { value: ActivityType; onChange: (t: ActivityType) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {ACTIVITY_TYPES.map((t) => {
        const Icon = typeIcon[t.value]
        return (
          <button
            key={t.value}
            type="button"
            onClick={() => onChange(t.value)}
            aria-pressed={value === t.value}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-medium ring-1 transition ${
              value === t.value ? 'bg-ink-700 text-white ring-ink-700' : 'bg-white text-text-strong ring-linen-300 hover:ring-ink-200'
            }`}
          >
            <Icon size={14} /> {t.label}
          </button>
        )
      })}
    </div>
  )
}

/* =============================== Communication history =============================== */

export function ActivityCard({ enquiry, canEdit, notify }: { enquiry: Enquiry; canEdit: boolean; notify: (t: 'success' | 'error', m: string) => void }) {
  const [items, setItems] = useState<Activity[]>([])
  const [loading, setLoading] = useState(true)
  const [logging, setLogging] = useState(false)

  const load = useCallback(async () => {
    try {
      setItems(await fetchActivities(enquiry.id))
    } catch (e) {
      notify('error', e instanceof Error ? e.message : 'Could not load history')
    } finally {
      setLoading(false)
    }
  }, [enquiry.id, notify])

  useEffect(() => {
    load()
    const h = () => load()
    window.addEventListener('ag:activities-changed', h)
    return () => window.removeEventListener('ag:activities-changed', h)
  }, [load])

  return (
    <Card
      title={`Communication history (${items.length})`}
      action={
        canEdit && (
          <button onClick={() => setLogging(true)} className="btn-ghost !py-2">
            <MessageSquarePlus size={15} /> Log
          </button>
        )
      }
    >
      {loading ? (
        <div className="h-12 animate-pulse rounded-xl bg-linen-200/60" />
      ) : items.length === 0 ? (
        <p className="text-sm text-text-muted">No calls, emails or meetings recorded yet.</p>
      ) : (
        <ol className="space-y-3">
          {items.map((a) => {
            const Icon = typeIcon[a.type]
            return (
              <li key={a.id} className="flex gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-marigold-100 text-marigold-600">
                  <Icon size={16} />
                </span>
                <div className="min-w-0 flex-1 rounded-xl bg-white px-4 py-3 ring-1 ring-linen-200">
                  <p className="text-sm whitespace-pre-line text-text-strong">{a.notes}</p>
                  <p className="mt-1.5 text-xs text-text-muted">
                    {ACTIVITY_TYPES.find((t) => t.value === a.type)?.label}
                    {a.contact && ` with ${a.contact.name}`} · {new Date(a.activity_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                    {a.created_by_profile && ` · ${a.created_by_profile.full_name}`}
                  </p>
                </div>
              </li>
            )
          })}
        </ol>
      )}

      <LogActivityModal
        key={logging ? 'l' : 'n'}
        open={logging}
        enquiry={enquiry}
        onClose={() => setLogging(false)}
        onDone={() => {
          setLogging(false)
          notify('success', 'Communication logged')
          load()
        }}
      />
    </Card>
  )
}

function nowLocal() {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function LogActivityModal({ open, enquiry, onClose, onDone }: { open: boolean; enquiry: Enquiry; onClose: () => void; onDone: () => void }) {
  const [type, setType] = useState<ActivityType>('call')
  const [notes, setNotes] = useState('')
  const [contactId, setContactId] = useState(enquiry.contact_id ?? '')
  const [when, setWhen] = useState(nowLocal())
  const [contacts, setContacts] = useState<{ id: string; name: string }[]>(enquiry.contact ? [enquiry.contact] : [])
  const [nextOn, setNextOn] = useState(false)
  const [nextTitle, setNextTitle] = useState('')
  const [nextDue, setNextDue] = useState(addDaysISO(3))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    supabase
      .from('buyer_contacts')
      .select('id, name')
      .eq('buyer_id', enquiry.buyer_id)
      .order('name')
      .then(({ data }) => data && setContacts(data))
  }, [open, enquiry.buyer_id])

  async function save() {
    if (!notes.trim()) return setError('Enter what was discussed.')
    if (nextOn && !nextTitle.trim()) return setError('Enter the next follow-up task.')
    setSaving(true)
    setError(null)
    try {
      await logActivity({ enquiry_id: enquiry.id, type, notes: notes.trim(), contact_id: contactId || null, activity_at: new Date(when).toISOString() })
      if (nextOn) {
        await addFollowup({ enquiry_id: enquiry.id, title: nextTitle.trim(), due_date: nextDue, assigned_to: enquiry.owner_id })
        notifyFollowupsChanged()
        window.dispatchEvent(new Event('ag:followups-card-refresh'))
      }
      onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Log communication"
      subtitle={`${enquiry.enquiry_no} · ${enquiry.buyer?.legal_name ?? ''}`}
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button onClick={save} disabled={saving} className="btn-primary">
            {saving && <Spinner />} Save
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <span className="mb-1.5 block text-sm font-medium text-text-strong">Type</span>
          <TypePicker value={type} onChange={setType} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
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
          <Field label="When">
            <input type="datetime-local" value={when} max={nowLocal()} onChange={(e) => setWhen(e.target.value)} className="input" />
          </Field>
        </div>
        <Field label="Notes" required>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} className="input resize-none" placeholder="What was discussed, what did the buyer say…" autoFocus />
        </Field>
        <div className="rounded-xl bg-white p-4 ring-1 ring-linen-200">
          <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-text-strong">
            <input type="checkbox" checked={nextOn} onChange={(e) => setNextOn(e.target.checked)} className="h-4 w-4 accent-[#3f4ca8]" />
            Also set the next follow-up
          </label>
          {nextOn && (
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_170px]">
              <input value={nextTitle} onChange={(e) => setNextTitle(e.target.value)} className="input" placeholder="e.g. Confirm sample dispatch" />
              <input type="date" value={nextDue} min={todayISO()} onChange={(e) => setNextDue(e.target.value)} className="input" />
            </div>
          )}
        </div>
        <ErrorBox text={error} />
      </div>
    </Modal>
  )
}
