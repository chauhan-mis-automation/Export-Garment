import { motion } from 'framer-motion'
import { AlertCircle, CalendarDays, Check, ClipboardCheck, List, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import FollowupCalendar from '../../components/followups/FollowupCalendar'
import { CompleteFollowupModal, DueBadge } from '../../components/followups/FollowupWidgets'
import { Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { ENQUIRY_EDIT_ROLES, formatDate } from '../../lib/enquiries'
import { dueState, fetchAllFollowups, notifyFollowupsChanged, type Followup } from '../../lib/followups'

type Tab = 'overdue' | 'today' | 'upcoming' | 'done'

export default function FollowupsPage() {
  const { profile } = useAuth()
  const isManager = ['super_admin', 'director'].includes(profile?.role?.code ?? '')
  const canEdit = ENQUIRY_EDIT_ROLES.includes(profile?.role?.code ?? '')
  const { toast, show } = useToast()

  const [scope, setScope] = useState<'mine' | 'all'>('mine')
  const [view, setViewState] = useState<'list' | 'calendar'>(() => {
    try {
      return localStorage.getItem('ag_fu_view') === 'calendar' ? 'calendar' : 'list'
    } catch {
      return 'list'
    }
  })
  const setView = (v: 'list' | 'calendar') => {
    setViewState(v)
    try {
      localStorage.setItem('ag_fu_view', v)
    } catch {
      /* ignore */
    }
  }
  const [tab, setTab] = useState<Tab>('today')
  const [open, setOpen] = useState<Followup[]>([])
  const [done, setDone] = useState<Followup[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [completing, setCompleting] = useState<Followup | null>(null)

  const load = useCallback(async () => {
    if (!profile) return
    setLoading(true)
    setError(null)
    try {
      const userId = scope === 'mine' ? profile.id : undefined
      const [o, d] = await Promise.all([fetchAllFollowups({ userId, status: 'open' }), fetchAllFollowups({ userId, status: 'done' })])
      setOpen(o)
      setDone(d)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load data')
    } finally {
      setLoading(false)
    }
  }, [profile, scope])

  useEffect(() => {
    load()
  }, [load])

  const groups = useMemo(
    () => ({
      overdue: open.filter((f) => dueState(f.due_date) === 'overdue'),
      today: open.filter((f) => dueState(f.due_date) === 'today'),
      upcoming: open.filter((f) => dueState(f.due_date) === 'upcoming'),
      done,
    }),
    [open, done],
  )

  // Pehli baar: overdue ho to wahi tab kholo
  const [autoTab, setAutoTab] = useState(true)
  useEffect(() => {
    if (!loading && autoTab) {
      setTab(groups.overdue.length ? 'overdue' : groups.today.length ? 'today' : 'upcoming')
      setAutoTab(false)
    }
  }, [loading, autoTab, groups])

  const list = groups[tab]
  const tabs: { key: Tab; label: string; tone: string }[] = [
    { key: 'overdue', label: 'Overdue', tone: 'text-red-600' },
    { key: 'today', label: 'Today', tone: 'text-marigold-600' },
    { key: 'upcoming', label: 'Upcoming', tone: 'text-ink-600' },
    { key: 'done', label: 'Done', tone: 'text-emerald-700' },
  ]

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Follow-ups &amp; Meetings</h2>
          <p className="mt-1 text-sm text-text-muted">
            {groups.overdue.length} overdue · {groups.today.length} today · {groups.upcoming.length} upcoming
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="flex rounded-xl bg-linen-200/60 p-1">
            {(
              [
                ['list', 'List', List],
                ['calendar', 'Calendar', CalendarDays],
              ] as const
            ).map(([v, l, Icon]) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${view === v ? 'bg-white text-ink-800 shadow-sm' : 'text-text-muted'}`}
              >
                <Icon size={15} /> {l}
              </button>
            ))}
          </div>
          {isManager && (
            <div className="flex rounded-xl bg-linen-200/60 p-1">
              {(['mine', 'all'] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setScope(s)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${scope === s ? 'bg-white text-ink-800 shadow-sm' : 'text-text-muted'}`}
                >
                  {s === 'mine' ? 'Mine' : 'Everyone'}
                </button>
              ))}
            </div>
          )}
          <button onClick={load} className="btn-ghost" aria-label="Refresh" title="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {view === 'calendar' ? (
        <FollowupCalendar userId={scope === 'mine' ? profile?.id : undefined} showOwner={scope === 'all'} canEdit={canEdit} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {tabs.map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`relative rounded-2xl p-4 text-left ring-1 transition ${
                  tab === t.key
                    ? 'bg-white ring-ink-300 shadow-[0_10px_24px_-18px_rgb(40_48_112/0.5)]'
                    : 'bg-linen-50 ring-linen-200 hover:ring-ink-200'
                }`}
              >
                <p className="text-xs font-medium text-text-muted">{t.label}</p>
                <p className={`mt-1 font-display text-2xl font-semibold ${t.tone}`}>{groups[t.key].length}</p>
                {tab === t.key && <motion.span layoutId="fu-tab" className="absolute inset-x-4 bottom-0 h-0.5 rounded-full bg-ink-600" />}
              </button>
            ))}
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <AlertCircle size={17} className="mt-0.5 shrink-0" /> {error}
            </div>
          )}

          <section className="rounded-2xl bg-linen-50 ring-1 ring-linen-200">
            {loading ? (
              <div className="space-y-3 p-4">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-16 animate-pulse rounded-xl bg-linen-200/60" />
                ))}
              </div>
            ) : list.length === 0 ? (
              <div className="px-6 py-16 text-center">
                <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
                  <ClipboardCheck size={22} />
                </div>
                <p className="mt-3 text-sm text-text-muted">
                  {tab === 'done' ? 'No completed follow-ups yet.' : 'Nothing here. 🎉'}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-linen-200">
                {list.map((f, i) => (
                  <motion.li
                    key={f.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(i, 12) * 0.03 }}
                    className="flex items-start gap-3 p-4"
                  >
                    {tab !== 'done' && canEdit ? (
                      <button
                        onClick={() => setCompleting(f)}
                        className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg border border-linen-300 bg-white text-transparent transition hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-600"
                        title="Mark done"
                        aria-label="Mark done"
                      >
                        <Check size={14} strokeWidth={3} />
                      </button>
                    ) : (
                      <span
                        className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg ${tab === 'done' ? 'bg-emerald-600 text-white' : 'border border-linen-300'}`}
                      >
                        {tab === 'done' && <Check size={14} strokeWidth={3} />}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm font-medium ${tab === 'done' ? 'text-text-muted line-through' : 'text-text-strong'}`}>
                        {f.title}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-muted">
                        {tab !== 'done' ? <DueBadge due={f.due_date} /> : <span>Done {f.done_at ? formatDate(f.done_at) : ''}</span>}
                        {f.enquiry && (
                          <Link to={`/enquiries/${f.enquiry.id}`} className="font-mono font-semibold text-ink-700 hover:underline">
                            {f.enquiry.enquiry_no}
                          </Link>
                        )}
                        <span>{f.enquiry?.buyer?.legal_name}</span>
                        {scope === 'all' && <span>· {f.assignee?.full_name}</span>}
                      </div>
                      {f.done_note && <p className="mt-1.5 text-xs text-text-strong">“{f.done_note}”</p>}
                    </div>
                    <span className="hidden text-xs whitespace-nowrap text-text-muted sm:block">{formatDate(f.due_date)}</span>
                  </motion.li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <CompleteFollowupModal
        key={completing?.id ?? 'none'}
        followup={completing}
        onClose={() => setCompleting(null)}
        onDone={() => {
          setCompleting(null)
          show('success', 'Follow-up marked done')
          notifyFollowupsChanged()
          load()
        }}
      />
      <Toast toast={toast} />
    </div>
  )
}
