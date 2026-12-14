import { CalendarClock, CheckCircle2, ChevronRight, ListChecks } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { formatDate, todayISO } from '../../lib/enquiries'
import {
  RISK_STATUSES,
  TNA_VIEW_ROLES,
  dueOf,
  fetchMyTasks,
  fetchOrderTna,
  isOverdueMs,
  msState,
  nextMilestone,
  progress,
  type Milestone,
  updateMilestone,
  type OrderTna,
} from '../../lib/tna'
import Modal from '../ui/Modal'
import { Card, ErrorBox, Field, Spinner } from '../ui/common'

export function RiskBadge({ risk, className = '' }: { risk: string | null | undefined; className?: string }) {
  const r = RISK_STATUSES.find((x) => x.value === (risk ?? 'on_track'))!
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${r.cls} ${className}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${r.value === 'escalated' ? 'bg-white' : r.dot}`} />
      {r.label}
    </span>
  )
}

export function MsBadge({ m }: { m: Milestone }) {
  const s = msState(m)
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${s.cls}`}>{s.label}</span>
}

export function ProgressBar({ value, risk }: { value: number; risk?: string | null }) {
  const color = risk === 'delayed' || risk === 'escalated' ? 'bg-red-500' : risk === 'at_risk' ? 'bg-marigold-400' : 'bg-emerald-500'
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-linen-200">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${value}%` }} />
    </div>
  )
}

/** Order detail page par T&A ka summary */
export function TnaOrderCard({ orderId, status }: { orderId: string; status: string }) {
  const { profile } = useAuth()
  const can = TNA_VIEW_ROLES.includes(profile?.role?.code ?? '')
  const [d, setD] = useState<{ tna: OrderTna | null; milestones: Milestone[] } | null>(null)
  useEffect(() => {
    if (!can) return
    fetchOrderTna(orderId)
      .then(setD)
      .catch(() => setD(null))
  }, [orderId, can, status])
  if (!can || status === 'draft' || !d) return null
  const next = nextMilestone(d.milestones)
  const overdue = d.milestones.filter(isOverdueMs)
  return (
    <Card
      title="T&A calendar"
      action={
        <Link to={`/merchandising/orders/${orderId}`} className="btn-ghost !py-2">
          <CalendarClock size={15} /> Open T&A
        </Link>
      }
    >
      {d.milestones.length === 0 ? (
        <p className="text-sm text-text-muted">No T&A yet. Open T&A to create it from a template.</p>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <RiskBadge risk={d.tna?.risk_status} />
            <div className="flex-1">
              <ProgressBar value={progress(d.milestones)} risk={d.tna?.risk_status} />
            </div>
            <span className="text-sm font-semibold text-text-strong tabular-nums">{progress(d.milestones)}%</span>
          </div>
          {next && (
            <p className="text-sm text-text-strong">
              Next: <b>{next.name}</b> · {formatDate(dueOf(next))} {next.owner && <span className="text-text-muted">· {next.owner.full_name}</span>}
            </p>
          )}
          {overdue.length > 0 && <p className="text-sm font-medium text-red-700">{overdue.length} milestone(s) overdue: {overdue.map((m) => m.name).join(', ')}</p>}
        </div>
      )}
    </Card>
  )
}

/** Dashboard: jin milestones ka owner main hoon (purchase, store, cutting, QC…) — yahin se "Done" mark */
export function MyTasksCard() {
  const { profile } = useAuth()
  const canOpen = TNA_VIEW_ROLES.includes(profile?.role?.code ?? '')
  type Task = Awaited<ReturnType<typeof fetchMyTasks>>[number]
  const [rows, setRows] = useState<Task[] | null>(null)
  const [doing, setDoing] = useState<Task | null>(null)
  const [date, setDate] = useState(todayISO())
  const [remarks, setRemarks] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const load = () =>
    fetchMyTasks()
      .then(setRows)
      .catch(() => setRows(null))
  useEffect(() => {
    load()
  }, [])
  if (!rows || rows.length === 0) return null
  const today = todayISO()

  async function save() {
    if (!doing) return
    setBusy(true)
    setErr(null)
    try {
      await updateMilestone(doing.id, { actual_date: date, ...(remarks.trim() ? { remarks } : {}) })
      setDoing(null)
      await load()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title={`My T&A tasks (${rows.length})`} subtitle="Order milestones assigned to you — mark them done when finished">
      <ul className="space-y-2">
        {rows.slice(0, 10).map((t) => {
          const late = !!t.due && t.due < today
          const body = (
            <>
              <ListChecks size={17} className={`shrink-0 ${late ? 'text-red-600' : 'text-ink-600'}`} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-text-strong">
                  {t.name} {t.is_critical && <span className="text-[11px] font-semibold text-red-600">· critical</span>}
                </p>
                <p className="truncate text-xs text-text-muted">
                  {t.order_no} · {t.buyer} · <span className={late ? 'font-semibold text-red-700' : ''}>{late ? `overdue since ${formatDate(t.due)}` : `due ${formatDate(t.due)}`}</span>
                </p>
              </div>
            </>
          )
          return (
            <li key={t.id} className="flex items-center gap-2 rounded-xl bg-white p-3 ring-1 ring-linen-200">
              {canOpen ? (
                <Link to={`/merchandising/orders/${t.order_id}`} className="flex min-w-0 flex-1 items-center gap-3 hover:text-ink-700">
                  {body}
                  <ChevronRight size={15} className="text-text-muted" />
                </Link>
              ) : (
                <div className="flex min-w-0 flex-1 items-center gap-3">{body}</div>
              )}
              <button
                onClick={() => {
                  setDoing(t)
                  setDate(todayISO())
                  setRemarks('')
                  setErr(null)
                }}
                className="btn-ghost shrink-0 !px-2.5 !py-1.5 text-xs"
              >
                <CheckCircle2 size={14} /> Done
              </button>
            </li>
          )
        })}
      </ul>
      <Modal
        open={!!doing}
        onClose={() => !busy && setDoing(null)}
        title="Mark milestone done"
        subtitle={doing ? `${doing.order_no} · ${doing.name}` : ''}
        footer={
          <>
            <button onClick={() => setDoing(null)} className="btn-ghost">
              Cancel
            </button>
            <button onClick={save} disabled={busy} className="btn-primary">
              {busy && <Spinner />} Mark done
            </button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Actual completion date" required>
            <input type="date" max={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} className="input" />
          </Field>
          <Field label="Remarks" className="sm:col-span-2">
            <input value={remarks} onChange={(e) => setRemarks(e.target.value)} className="input" placeholder="e.g. 4,200 m received, GRN-118" />
          </Field>
        </div>
        <ErrorBox text={err} className="mt-4" />
      </Modal>
    </Card>
  )
}
