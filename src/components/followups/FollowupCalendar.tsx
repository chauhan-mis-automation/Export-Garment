import { AnimatePresence, motion } from 'framer-motion'
import { BellRing, CalendarClock, Check, ChevronLeft, ChevronRight, Mail, MessageCircle, Phone, StickyNote, Users } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { todayISO } from '../../lib/enquiries'
import {
  ACTIVITY_TYPES,
  FOLLOWUPS_CHANGED,
  dueState,
  fetchCalendar,
  notifyFollowupsChanged,
  type ActivityType,
  type CalendarActivity,
  type CalendarFollowup,
} from '../../lib/followups'
import {
  MEETINGS_CHANGED,
  cancelMeeting,
  fetchMeetingsRange,
  localDay,
  meetingState,
  meetingStateInfo,
  notifyMeetingsChanged,
  type Meeting,
} from '../../lib/meetings'
import { CompleteMeetingModal, MeetingRow, ScheduleMeetingModal } from './MeetingWidgets'

const typeIcon: Record<ActivityType, typeof Phone> = { call: Phone, email: Mail, whatsapp: MessageCircle, meeting: Users, other: StickyNote }
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Local date -> 'YYYY-MM-DD' */
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const hhmm = (ts: string) => new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })

function monthGrid(year: number, month: number) {
  const first = new Date(year, month, 1)
  const offset = (first.getDay() + 6) % 7 // Monday = 0
  const days: Date[] = []
  for (let i = 0; i < 42; i++) days.push(new Date(year, month, 1 - offset + i))
  return days[35].getMonth() !== month ? days.slice(0, 35) : days
}

type DayItems = { followups: CalendarFollowup[]; activities: CalendarActivity[]; meetings: Meeting[] }
type Layer = 'meetings' | 'followups' | 'activities'

const fuTone = (f: CalendarFollowup) =>
  f.status === 'done'
    ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
    : dueState(f.due_date) === 'overdue'
      ? 'bg-red-50 text-red-700 ring-red-200'
      : dueState(f.due_date) === 'today'
        ? 'bg-marigold-100 text-marigold-600 ring-marigold-300'
        : 'bg-ink-50 text-ink-700 ring-ink-100'

const fuDot = (f: CalendarFollowup) =>
  f.status === 'done' ? 'bg-emerald-500' : dueState(f.due_date) === 'overdue' ? 'bg-red-500' : dueState(f.due_date) === 'today' ? 'bg-marigold-400' : 'bg-ink-500'

export default function FollowupCalendar({ userId, showOwner, canEdit }: { userId?: string; showOwner: boolean; canEdit: boolean }) {
  const now = new Date()
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() })
  const [selected, setSelected] = useState(todayISO())
  const [data, setData] = useState<{ followups: CalendarFollowup[]; activities: CalendarActivity[]; meetings: Meeting[] }>({
    followups: [],
    activities: [],
    meetings: [],
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [layers, setLayers] = useState<Record<Layer, boolean>>({ meetings: true, followups: true, activities: true })
  const [dir, setDir] = useState(0)
  const [completing, setCompleting] = useState<Meeting | null>(null)
  const [rescheduling, setRescheduling] = useState<Meeting | null>(null)

  const days = useMemo(() => monthGrid(ym.y, ym.m), [ym])
  const from = iso(days[0])
  const to = iso(days[days.length - 1])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [c, meetings] = await Promise.all([fetchCalendar(from, to, userId), fetchMeetingsRange(from, to, userId)])
      setData({ ...c, meetings })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load calendar')
    } finally {
      setLoading(false)
    }
  }, [from, to, userId])

  useEffect(() => {
    load()
    window.addEventListener(FOLLOWUPS_CHANGED, load)
    window.addEventListener(MEETINGS_CHANGED, load)
    return () => {
      window.removeEventListener(FOLLOWUPS_CHANGED, load)
      window.removeEventListener(MEETINGS_CHANGED, load)
    }
  }, [load])

  const byDay = useMemo(() => {
    const m = new Map<string, DayItems>()
    const get = (k: string) => m.get(k) ?? (m.set(k, { followups: [], activities: [], meetings: [] }), m.get(k)!)
    data.followups.forEach((f) => get(f.due_date).followups.push(f))
    data.activities.forEach((a) => get(localDay(a.activity_at)).activities.push(a))
    data.meetings.forEach((x) => get(localDay(x.start_at)).meetings.push(x))
    return m
  }, [data])

  function shift(n: number) {
    setDir(n)
    setYm(({ y, m }) => {
      const d = new Date(y, m + n, 1)
      return { y: d.getFullYear(), m: d.getMonth() }
    })
  }

  function goToday() {
    const d = new Date()
    setDir(0)
    setYm({ y: d.getFullYear(), m: d.getMonth() })
    setSelected(todayISO())
  }

  async function cancel(m: Meeting) {
    if (!confirm(`Cancel "${m.title}"?`)) return
    try {
      await cancelMeeting(m.id)
      notifyMeetingsChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not cancel')
    }
  }

  const today = todayISO()
  const empty: DayItems = { followups: [], activities: [], meetings: [] }
  const sel = byDay.get(selected) ?? empty
  const selMeetings = layers.meetings ? sel.meetings : []
  const selFollowups = layers.followups ? sel.followups : []
  const selActivities = layers.activities ? sel.activities : []
  const monthLabel = new Date(ym.y, ym.m, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })

  // Is mahine ki meetings ka summary
  const monthMeetings = data.meetings.filter((m) => new Date(m.start_at).getMonth() === ym.m && m.status !== 'cancelled')
  const summary = {
    upcoming: monthMeetings.filter((m) => meetingState(m) === 'upcoming').length,
    today: data.meetings.filter((m) => meetingState(m) === 'today').length,
    pending: monthMeetings.filter((m) => meetingState(m) === 'pending').length,
    completed: monthMeetings.filter((m) => meetingState(m) === 'completed').length,
  }

  const layerBtns: { key: Layer; label: string; Icon: typeof Phone }[] = [
    { key: 'meetings', label: 'Meetings', Icon: CalendarClock },
    { key: 'followups', label: 'Follow-ups', Icon: BellRing },
    { key: 'activities', label: 'Calls & emails', Icon: Phone },
  ]

  return (
    <div className="space-y-4">
      {/* Meetings summary */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(
          [
            ['today', "Today's meetings", summary.today],
            ['upcoming', 'Upcoming (this month)', summary.upcoming],
            ['pending', 'Past · update pending', summary.pending],
            ['completed', 'Completed (this month)', summary.completed],
          ] as const
        ).map(([k, l, n]) => (
          <div key={k} className="rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
            <p className="flex items-center gap-1.5 text-xs font-medium text-text-muted">
              <span className={`h-2 w-2 rounded-full ${meetingStateInfo[k].dot}`} /> {l}
            </p>
            <p className="mt-1 font-display text-2xl font-semibold text-ink-900">{n}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        {/* -------- Month grid -------- */}
        <section className="overflow-hidden rounded-2xl bg-linen-50 ring-1 ring-linen-200">
          <div className="flex flex-wrap items-center gap-3 border-b border-linen-200 px-4 py-3">
            <div className="flex items-center gap-1">
              <button onClick={() => shift(-1)} className="rounded-lg p-2 text-text-muted hover:bg-linen-200" aria-label="Previous month">
                <ChevronLeft size={18} />
              </button>
              <button onClick={() => shift(1)} className="rounded-lg p-2 text-text-muted hover:bg-linen-200" aria-label="Next month">
                <ChevronRight size={18} />
              </button>
            </div>
            <h3 className="font-display text-lg font-semibold text-ink-900">{monthLabel}</h3>
            {loading && <span className="h-4 w-4 animate-spin rounded-full border-2 border-ink-200 border-t-ink-600" />}
            <button onClick={goToday} className="btn-ghost ml-auto !px-3 !py-1.5 text-xs">
              Today
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 border-b border-linen-200 px-4 py-2.5">
            {layerBtns.map(({ key, label, Icon }) => (
              <button
                key={key}
                onClick={() => setLayers((l) => ({ ...l, [key]: !l[key] }))}
                aria-pressed={layers[key]}
                className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 transition ${
                  layers[key] ? 'bg-ink-700 text-white ring-ink-700' : 'bg-white text-text-muted ring-linen-300'
                }`}
              >
                <Icon size={12} /> {label}
              </button>
            ))}
          </div>

          {error && <p className="border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p>}

          <div className="grid grid-cols-7 border-b border-linen-200 bg-linen-100/60">
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-2 text-center text-[11px] font-semibold tracking-wide text-text-muted uppercase">
                {w}
              </div>
            ))}
          </div>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${ym.y}-${ym.m}`}
              initial={{ opacity: 0, x: dir * 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: dir * -24 }}
              transition={{ duration: 0.2 }}
              className="grid grid-cols-7"
            >
              {days.map((d) => {
                const k = iso(d)
                const it = byDay.get(k) ?? empty
                const mts = layers.meetings ? it.meetings : []
                const fus = layers.followups ? it.followups : []
                const acts = layers.activities ? it.activities : []
                const inMonth = d.getMonth() === ym.m
                const isToday = k === today
                const isSel = k === selected
                const chips = [
                  ...mts.map((m) => ({ kind: 'm' as const, m })),
                  ...fus.map((f) => ({ kind: 'f' as const, f })),
                  ...acts.map((a) => ({ kind: 'a' as const, a })),
                ]
                return (
                  <button
                    key={k}
                    onClick={() => setSelected(k)}
                    className={`relative flex min-h-[64px] flex-col items-stretch gap-1 border-r border-b border-linen-200 p-1.5 text-left transition sm:min-h-[108px] sm:p-2 [&:nth-child(7n)]:border-r-0 ${
                      isSel ? 'bg-white ring-2 ring-ink-400 ring-inset' : inMonth ? 'hover:bg-white/70' : 'bg-linen-100/50 hover:bg-white/50'
                    }`}
                  >
                    <span
                      className={`grid h-6 w-6 place-items-center self-start rounded-full text-xs font-semibold ${
                        isToday ? 'bg-ink-700 text-white' : inMonth ? 'text-text-strong' : 'text-text-muted/60'
                      }`}
                    >
                      {d.getDate()}
                    </span>

                    {/* Desktop chips */}
                    <div className="hidden space-y-1 sm:block">
                      {chips.slice(0, 3).map((x) =>
                        x.kind === 'm' ? (
                          <span
                            key={x.m.id}
                            className={`flex items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ${meetingStateInfo[meetingState(x.m)].cls} ${
                              x.m.status === 'cancelled' ? 'line-through' : ''
                            }`}
                          >
                            <span className="shrink-0 tabular-nums">{hhmm(x.m.start_at)}</span>
                            <span className="truncate">{x.m.title}</span>
                          </span>
                        ) : x.kind === 'f' ? (
                          <span key={x.f.id} className={`block truncate rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ${fuTone(x.f)}`}>
                            {x.f.status === 'done' && '✓ '}
                            {x.f.title}
                          </span>
                        ) : (
                          <span key={x.a.id} className="flex items-center gap-1 truncate rounded-md bg-white px-1.5 py-0.5 text-[11px] text-text-muted ring-1 ring-linen-200">
                            {(() => {
                              const I = typeIcon[x.a.type]
                              return <I size={11} className="shrink-0" />
                            })()}
                            <span className="truncate">{x.a.contact?.name ?? x.a.enquiry?.buyer?.legal_name}</span>
                          </span>
                        ),
                      )}
                      {chips.length > 3 && <span className="block px-1 text-[11px] font-medium text-ink-600">+{chips.length - 3} more</span>}
                    </div>

                    {/* Mobile dots */}
                    <div className="flex flex-wrap gap-0.5 sm:hidden">
                      {mts.slice(0, 3).map((m) => (
                        <span key={m.id} className={`h-1.5 w-3 rounded-full ${meetingStateInfo[meetingState(m)].dot}`} />
                      ))}
                      {fus.slice(0, 3).map((f) => (
                        <span key={f.id} className={`h-1.5 w-1.5 rounded-full ${fuDot(f)}`} />
                      ))}
                      {acts.length > 0 && <span className="h-1.5 w-1.5 rounded-full bg-white ring-1 ring-text-muted" />}
                    </div>
                  </button>
                )
              })}
            </motion.div>
          </AnimatePresence>

          <div className="space-y-1 px-4 py-3 text-[11px] text-text-muted">
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <span className="font-medium text-text-strong">Meetings:</span>
              <Legend cls="bg-marigold-400" label="Today" />
              <Legend cls="bg-violet-500" label="Upcoming" />
              <Legend cls="bg-orange-500" label="Past, update pending" />
              <Legend cls="bg-emerald-500" label="Completed" />
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <span className="font-medium text-text-strong">Follow-ups:</span>
              <Legend cls="bg-red-500" label="Overdue" />
              <Legend cls="bg-marigold-400" label="Today" />
              <Legend cls="bg-ink-500" label="Upcoming" />
              <Legend cls="bg-emerald-500" label="Done" />
            </div>
          </div>
        </section>

        {/* -------- Selected day -------- */}
        <aside className="rounded-2xl bg-linen-50 p-5 ring-1 ring-linen-200 xl:sticky xl:top-20 xl:self-start">
          <p className="text-xs font-semibold tracking-[0.14em] text-marigold-600 uppercase">
            {selected === today ? 'Today' : new Date(selected + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long' })}
          </p>
          <h3 className="mt-1 font-display text-xl font-semibold text-ink-900">
            {new Date(selected + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
          </h3>

          {selMeetings.length + selFollowups.length + selActivities.length === 0 ? (
            <p className="mt-6 text-sm text-text-muted">Nothing on this day.</p>
          ) : (
            <div className="mt-5 space-y-5">
              {selMeetings.length > 0 && (
                <div>
                  <p className="mb-2 text-xs font-medium text-text-muted">Meetings</p>
                  <div className="space-y-2">
                    {selMeetings
                      .slice()
                      .sort((a, b) => a.start_at.localeCompare(b.start_at))
                      .map((m) => (
                        <MeetingRow
                          key={m.id}
                          m={m}
                          canEdit={canEdit}
                          showEnquiry
                          showOrganizer={showOwner}
                          onComplete={setCompleting}
                          onEdit={setRescheduling}
                          onCancel={cancel}
                        />
                      ))}
                  </div>
                </div>
              )}

              {selFollowups.length > 0 && (
                <div>
                  <p className="mb-2 text-xs font-medium text-text-muted">Follow-ups</p>
                  <ul className="space-y-2">
                    {selFollowups.map((f) => (
                      <li key={f.id} className={`rounded-xl p-3 ring-1 ${fuTone(f)}`}>
                        <p className={`text-sm font-medium ${f.status === 'done' ? 'line-through opacity-80' : ''}`}>
                          {f.status === 'done' && <Check size={13} className="mr-1 inline" strokeWidth={3} />}
                          {f.title}
                        </p>
                        <p className="mt-1 text-xs opacity-80">
                          {f.enquiry && (
                            <Link to={`/enquiries/${f.enquiry.id}`} className="font-mono font-semibold hover:underline">
                              {f.enquiry.enquiry_no}
                            </Link>
                          )}{' '}
                          · {f.enquiry?.buyer?.legal_name}
                          {showOwner && f.assignee && ` · ${f.assignee.full_name}`}
                        </p>
                        {f.done_note && <p className="mt-1 text-xs">“{f.done_note}”</p>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {selActivities.length > 0 && (
                <div>
                  <p className="mb-2 text-xs font-medium text-text-muted">Calls, emails &amp; notes</p>
                  <ul className="space-y-2">
                    {selActivities.map((a) => {
                      const I = typeIcon[a.type]
                      return (
                        <li key={a.id} className="flex gap-3 rounded-xl bg-white p-3 ring-1 ring-linen-200">
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-marigold-100 text-marigold-600">
                            <I size={15} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs text-text-muted">
                              {hhmm(a.activity_at)} · {ACTIVITY_TYPES.find((t) => t.value === a.type)?.label}
                              {a.contact && ` with ${a.contact.name}`}
                            </p>
                            <p className="mt-0.5 line-clamp-3 text-sm text-text-strong">{a.notes}</p>
                            <p className="mt-1 text-xs text-text-muted">
                              {a.enquiry && (
                                <Link to={`/enquiries/${a.enquiry.id}`} className="font-mono font-semibold text-ink-700 hover:underline">
                                  {a.enquiry.enquiry_no}
                                </Link>
                              )}{' '}
                              · {a.enquiry?.buyer?.legal_name}
                              {showOwner && a.created_by_profile && ` · ${a.created_by_profile.full_name}`}
                            </p>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}
            </div>
          )}
          <p className="mt-6 text-xs text-text-muted">New meetings are scheduled from the enquiry page (Meetings → Schedule).</p>
        </aside>
      </div>

      <CompleteMeetingModal
        key={completing?.id ?? 'none'}
        meeting={completing}
        onClose={() => setCompleting(null)}
        onDone={() => {
          setCompleting(null)
          notifyMeetingsChanged()
          notifyFollowupsChanged()
        }}
      />
      {rescheduling?.enquiry && (
        <ScheduleMeetingModal
          key={rescheduling.id}
          open
          meeting={rescheduling}
          enquiry={rescheduling.enquiry}
          onClose={() => setRescheduling(null)}
          onDone={() => {
            setRescheduling(null)
            notifyMeetingsChanged()
          }}
        />
      )}
    </div>
  )
}

function Legend({ cls, label }: { cls: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`h-2 w-2 rounded-full ${cls}`} /> {label}
    </span>
  )
}
