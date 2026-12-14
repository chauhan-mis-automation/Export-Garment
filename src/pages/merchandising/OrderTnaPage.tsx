import { motion } from 'framer-motion'
import {
  AlertTriangle,
  ArrowLeft,
  CalendarPlus,
  CheckCircle2,
  Circle,
  ClipboardList,
  Flag,
  GitBranch,
  Mail,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { NOTIFICATIONS_REFRESH } from '../../components/NotificationBell'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { MsBadge, ProgressBar, RiskBadge } from '../../components/tna/TnaBits'
import Modal from '../../components/ui/Modal'
import { Card, ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatDate, label, todayISO } from '../../lib/enquiries'
import { fetchOrder, orderStatusLabel, type Order } from '../../lib/orders'
import {
  APPROVAL_STATUSES,
  APPROVAL_TYPES,
  COMM_ROLES,
  COMM_TYPES,
  ESCALATE_ROLES,
  MILESTONE_CATEGORIES,
  PP_CHECKLIST,
  TNA_EDIT_ROLES,
  addMilestone,
  approvalTypeLabel,
  createTna,
  daysSince,
  deleteApproval,
  deleteCommunication,
  deleteMilestone,
  dueOf,
  escalateOrder,
  fetchApprovals,
  fetchCommunications,
  fetchOrderTna,
  fetchPPMeetings,
  fetchPeople,
  fetchTemplates,
  fetchTnaEvents,
  isOverdueMs,
  notifyTnaChanged,
  progress,
  saveApproval,
  saveCommunication,
  savePPMeeting,
  setOrderTeam,
  updateMilestone,
  type Communication,
  type Milestone,
  type OrderApproval,
  type OrderTna,
  type PPMeeting,
  type Template,
  type TnaEvent,
} from '../../lib/tna'

type Tab = 'tna' | 'approvals' | 'comms' | 'pp' | 'history'
type Person = { id: string; full_name: string; role: string }

const EVENT_LABEL: Record<string, string> = {
  tna_generated: 'T&A calendar created',
  tna_failed: 'T&A could not be created automatically',
  milestone_done: 'Milestone done',
  milestone_reopened: 'Milestone reopened',
  milestone_revised: 'Date revised',
  milestone_auto: 'Milestone auto-completed',
  dependents_shifted: 'Dependent milestones shifted',
  approval_added: 'Approval added',
  approval_pending: 'Approval → not submitted',
  approval_submitted: 'Approval submitted to buyer',
  approval_approved: 'Approval approved',
  approval_rejected: 'Approval rejected',
  approval_resubmit: 'Buyer asked to resubmit',
  pp_meeting_scheduled: 'PP meeting scheduled',
  pp_meeting_done: 'PP meeting held',
  escalated: 'Order escalated',
  escalation_resolved: 'Escalation resolved',
  team_changed: 'Merchandiser team changed',
}

const MERCH_ROLE_NAMES = ['Super Admin', 'Director / Owner', 'Merchandiser']

export default function OrderTnaPage() {
  const { id } = useParams()
  const { profile } = useAuth()
  const role = profile?.role?.code ?? ''
  const canEdit = TNA_EDIT_ROLES.includes(role)
  const canEscalate = ESCALATE_ROLES.includes(role)
  const canComm = COMM_ROLES.includes(role)
  const { toast, show } = useToast()

  const [tab, setTab] = useState<Tab>('tna')
  const [order, setOrder] = useState<Order | null>(null)
  const [tna, setTna] = useState<OrderTna | null>(null)
  const [ms, setMs] = useState<Milestone[]>([])
  const [aps, setAps] = useState<OrderApproval[]>([])
  const [comms, setComms] = useState<Communication[]>([])
  const [pps, setPps] = useState<PPMeeting[]>([])
  const [events, setEvents] = useState<TnaEvent[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [templates, setTemplates] = useState<Template[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  const [editMs, setEditMs] = useState<Milestone | 'new' | null>(null)
  const [editAp, setEditAp] = useState<OrderApproval | 'new' | null>(null)
  const [editComm, setEditComm] = useState<Communication | 'new' | null>(null)
  const [editPP, setEditPP] = useState<PPMeeting | 'new' | null>(null)
  const [teamOpen, setTeamOpen] = useState(false)
  const [escOpen, setEscOpen] = useState(false)

  const load = useCallback(async () => {
    if (!id) return
    try {
      const o = await fetchOrder(id)
      setOrder(o)
      if (!o) return setErr('Order not found, or you do not have permission to view it.')
      const [t, a, c, p, e, pe, tp] = await Promise.all([fetchOrderTna(id), fetchApprovals(id), fetchCommunications(id), fetchPPMeetings(id), fetchTnaEvents(id), fetchPeople(), fetchTemplates()])
      setTna(t.tna)
      setMs(t.milestones)
      setAps(a)
      setComms(c)
      setPps(p)
      setEvents(e)
      setPeople(pe)
      setTemplates(tp)
    } catch (x) {
      setErr(x instanceof Error ? x.message : 'Could not load')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    setLoading(true)
    load()
  }, [load])

  const done = async (msg: string) => {
    show('success', msg)
    await load()
    notifyTnaChanged()
    window.dispatchEvent(new Event(NOTIFICATIONS_REFRESH))
  }

  if (loading) return <FullPageLoader />
  if (!order)
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-text-muted">{err}</p>
        <Link to="/merchandising" className="btn-ghost mt-4">
          <ArrowLeft size={16} /> Merchandising
        </Link>
      </div>
    )

  const overdue = ms.filter(isOverdueMs)
  const pendingAp = aps.filter((a) => a.status !== 'approved')

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <Link to="/merchandising" className="btn-ghost !px-2.5" aria-label="Back">
            <ArrowLeft size={18} />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-2xl font-semibold text-ink-900">T&A · {order.order_no}</h2>
              <RiskBadge risk={tna?.risk_status} />
              <span className="rounded-full bg-linen-200 px-2.5 py-1 text-xs font-medium text-text-strong">{orderStatusLabel(order.status)}</span>
            </div>
            <p className="mt-1 text-sm text-text-muted">
              {order.buyer?.legal_name} · PO {order.buyer_po_no ?? '—'} · {order.total_qty.toLocaleString('en-IN')} pcs · ex-factory {formatDate(order.ex_factory_date)} ·{' '}
              <Link to={`/orders/${order.id}`} className="text-ink-700 hover:underline">
                Open order
              </Link>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEscalate && (
            <button onClick={() => setEscOpen(true)} className={`btn-ghost ${tna?.escalated_at ? '' : '!text-red-600'}`}>
              <ShieldAlert size={15} /> {tna?.escalated_at ? 'Resolve escalation' : 'Escalate'}
            </button>
          )}
        </div>
      </div>

      {tna?.escalated_at && (
        <div className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <ShieldAlert size={18} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">Escalated to management on {formatDate(tna.escalated_at)}</p>
            <p className="mt-0.5">“{tna.escalation_note}”</p>
          </div>
        </div>
      )}

      {/* Summary row */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
          <div className="flex items-center justify-between">
            <p className="text-xs text-text-muted">Progress</p>
            <p className="text-sm font-semibold tabular-nums">{progress(ms)}%</p>
          </div>
          <div className="mt-2">
            <ProgressBar value={progress(ms)} risk={tna?.risk_status} />
          </div>
          <p className="mt-2 text-xs text-text-muted">
            {ms.filter((m) => m.actual_date).length} of {ms.filter((m) => !m.is_na).length} milestones done
          </p>
        </div>
        <div className="rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
          <p className="text-xs text-text-muted">Overdue milestones</p>
          <p className={`font-display text-2xl font-semibold ${overdue.length ? 'text-red-700' : 'text-text-strong'}`}>{overdue.length}</p>
        </div>
        <div className="rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
          <p className="text-xs text-text-muted">Pending approvals</p>
          <p className="font-display text-2xl font-semibold text-text-strong">{pendingAp.length}</p>
          <p className="text-xs text-text-muted">{aps.filter((a) => a.status === 'submitted').length} with buyer</p>
        </div>
        <div className="rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
          <div className="flex items-start justify-between">
            <p className="text-xs text-text-muted">Merchandiser · backup</p>
            {canEdit && (
              <button onClick={() => setTeamOpen(true)} className="text-ink-700" aria-label="Change team">
                <Pencil size={14} />
              </button>
            )}
          </div>
          <p className="mt-1 text-sm font-semibold text-text-strong">{order.merchandiser?.full_name ?? '—'}</p>
          <p className="text-xs text-text-muted">Backup: {tna?.backup?.full_name ?? '—'}</p>
        </div>
      </div>

      <div className="flex gap-1 overflow-x-auto border-b border-linen-200">
        {(
          [
            ['tna', `T&A calendar (${ms.length})`],
            ['approvals', `Approvals (${aps.length})`],
            ['comms', `Buyer communication (${comms.length})`],
            ['pp', `PP meeting (${pps.length})`],
            ['history', 'History'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`relative shrink-0 px-3 py-2.5 text-sm font-medium ${tab === k ? 'text-ink-800' : 'text-text-muted hover:text-ink-700'}`}>
            {l}
            {tab === k && <motion.span layoutId="tna-tab" className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-ink-600" />}
          </button>
        ))}
      </div>

      {tab === 'tna' && (
        <TnaTab
          order={order}
          tna={tna}
          ms={ms}
          canEdit={canEdit}
          userId={profile?.id ?? ''}
          templates={templates}
          onEdit={setEditMs}
          onDone={done}
          onError={(m) => show('error', m)}
        />
      )}
      {tab === 'approvals' && <ApprovalsTab aps={aps} canEdit={canEdit} onEdit={setEditAp} />}
      {tab === 'comms' && <CommsTab comms={comms} canAdd={canComm} userId={profile?.id ?? ''} isAdmin={role === 'super_admin'} onEdit={setEditComm} onDone={done} onError={(m) => show('error', m)} />}
      {tab === 'pp' && <PPTab pps={pps} canEdit={canEdit} onEdit={setEditPP} />}
      {tab === 'history' && (
        <Card title="History">
          {events.length === 0 ? (
            <p className="text-sm text-text-muted">Nothing yet.</p>
          ) : (
            <ol className="relative space-y-4 border-l border-linen-300 pl-5">
              {events.map((e) => (
                <li key={e.id} className="relative">
                  <span className="absolute top-1 -left-[25px] h-2.5 w-2.5 rounded-full bg-ink-500 ring-4 ring-linen-50" />
                  <p className="text-sm font-medium text-text-strong">{EVENT_LABEL[e.event] ?? e.event}</p>
                  {e.note && <p className="text-sm text-text-strong">{e.note.replace(/_/g, ' ')}</p>}
                  <p className="text-xs text-text-muted">
                    {new Date(e.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                    {e.by && ` · ${e.by.full_name}`}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </Card>
      )}

      <MilestoneModal
        value={editMs}
        ms={ms}
        people={people}
        canEdit={canEdit}
        orderId={order.id}
        onClose={() => setEditMs(null)}
        onDone={async (m) => {
          setEditMs(null)
          await done(m)
        }}
      />
      <ApprovalModal
        value={editAp}
        order={order}
        onClose={() => setEditAp(null)}
        onDone={async (m) => {
          setEditAp(null)
          await done(m)
        }}
      />
      <CommModal
        value={editComm}
        orderId={order.id}
        userId={profile?.id ?? ''}
        onClose={() => setEditComm(null)}
        onDone={async (m) => {
          setEditComm(null)
          await done(m)
        }}
      />
      <PPModal
        value={editPP}
        order={order}
        onClose={() => setEditPP(null)}
        onDone={async (m) => {
          setEditPP(null)
          await done(m)
        }}
      />
      <TeamModal
        open={teamOpen}
        order={order}
        tna={tna}
        people={people.filter((p) => MERCH_ROLE_NAMES.includes(p.role))}
        onClose={() => setTeamOpen(false)}
        onDone={async (m) => {
          setTeamOpen(false)
          await done(m)
        }}
      />
      <EscalateModal
        open={escOpen}
        orderId={order.id}
        escalated={!!tna?.escalated_at}
        onClose={() => setEscOpen(false)}
        onDone={async (m) => {
          setEscOpen(false)
          await done(m)
        }}
      />
      <Toast toast={toast} />
    </div>
  )
}

/* ====================== T&A TAB ====================== */

function TnaTab({
  order,
  tna,
  ms,
  canEdit,
  userId,
  templates,
  onEdit,
  onDone,
  onError,
}: {
  order: Order
  tna: OrderTna | null
  ms: Milestone[]
  canEdit: boolean
  userId: string
  templates: Template[]
  onEdit: (m: Milestone | 'new') => void
  onDone: (msg: string) => void
  onError: (m: string) => void
}) {
  const active = templates.filter((t) => t.is_active)
  const suggested = active.find((t) => t.buyer_id === order.buyer_id) ?? active.find((t) => t.is_default) ?? active[0]
  const [tpl, setTpl] = useState(suggested?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [quick, setQuick] = useState<string | null>(null)
  const byId = useMemo(() => Object.fromEntries(ms.map((m) => [m.id, m])), [ms])

  async function create(replace: boolean) {
    if (replace && !confirm('Replace the current T&A with the selected template? Dates you entered will be lost.')) return
    setBusy(true)
    try {
      const n = await createTna(order.id, tpl || null, replace)
      onDone(`T&A created · ${n} milestones`)
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Could not create')
    } finally {
      setBusy(false)
    }
  }

  async function quickDone(m: Milestone) {
    setQuick(m.id)
    try {
      await updateMilestone(m.id, { actual_date: m.actual_date ? '' : todayISO() })
      onDone(m.actual_date ? `${m.name} reopened` : `${m.name} marked done`)
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Could not update')
    } finally {
      setQuick(null)
    }
  }

  if (ms.length === 0)
    return (
      <Card title="Create T&A calendar">
        <p className="mb-4 text-sm text-text-muted">
          Milestone dates are calculated from the order confirmation date ({formatDate(order.confirmation_date)}) and the ex-factory date ({formatDate(order.ex_factory_date)}).
          {!order.ex_factory_date && <b className="text-orange-700"> Ex-factory date is missing — production milestones will use the delivery date.</b>}
        </p>
        {canEdit ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <select value={tpl} onChange={(e) => setTpl(e.target.value)} className="input-select sm:w-80">
              {active.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} {t.buyer ? `(${t.buyer.legal_name})` : t.is_default ? '(default)' : ''} · {t.items.length} milestones
                </option>
              ))}
            </select>
            <button onClick={() => create(false)} disabled={busy || !tpl} className="btn-primary">
              {busy ? <Spinner /> : <CalendarPlus size={16} />} Create T&A
            </button>
          </div>
        ) : (
          <p className="text-sm text-text-muted">The merchandiser will create the T&A.</p>
        )}
      </Card>
    )

  return (
    <section className="rounded-2xl bg-linen-50 ring-1 ring-linen-200">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-linen-200 p-4">
        <p className="text-sm text-text-muted">
          Template: <b className="text-text-strong">{tna?.template?.name ?? '—'}</b> · <Flag size={12} className="inline text-red-600" /> = critical path ·{' '}
          <GitBranch size={12} className="inline" /> = depends on
        </p>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <select value={tpl} onChange={(e) => setTpl(e.target.value)} className="input-select !py-1.5 text-sm">
              {active.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <button onClick={() => create(true)} disabled={busy} className="btn-ghost !py-1.5 text-sm">
              {busy ? <Spinner className="h-3.5 w-3.5 border-ink-200 border-t-ink-600" /> : <RefreshCw size={14} />} Re-create
            </button>
            <button onClick={() => onEdit('new')} className="btn-primary !py-1.5 text-sm">
              <Plus size={14} /> Add milestone
            </button>
          </div>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[960px] text-sm">
          <thead>
            <tr className="text-left text-xs tracking-wide text-text-muted uppercase">
              <th className="w-10 px-3 py-3" />
              <th className="px-3 py-3 font-medium">Milestone</th>
              <th className="px-3 py-3 font-medium">Owner</th>
              <th className="px-3 py-3 font-medium">Planned</th>
              <th className="px-3 py-3 font-medium">Revised</th>
              <th className="px-3 py-3 font-medium">Actual</th>
              <th className="px-3 py-3 font-medium">Status</th>
              <th className="w-12 px-3 py-3" />
            </tr>
          </thead>
          <tbody>
            {ms.map((m) => {
              const late = isOverdueMs(m)
              const canTick = canEdit || m.owner_id === userId
              const dep = m.depends_on ? byId[m.depends_on] : null
              return (
                <tr key={m.id} className={`border-t border-linen-200 ${late ? 'bg-red-50/60' : m.is_na ? 'opacity-50' : ''}`}>
                  <td className="px-3 py-2.5">
                    <button
                      disabled={!canTick || m.is_na || quick !== null}
                      onClick={() => quickDone(m)}
                      title={m.actual_date ? 'Mark not done' : 'Mark done today'}
                      className="grid h-7 w-7 place-items-center rounded-full disabled:cursor-default"
                    >
                      {quick === m.id ? (
                        <Spinner className="h-4 w-4 border-ink-200 border-t-ink-600" />
                      ) : m.actual_date ? (
                        <CheckCircle2 size={19} className="text-emerald-600" />
                      ) : (
                        <Circle size={19} className={late ? 'text-red-400' : 'text-linen-400'} />
                      )}
                    </button>
                  </td>
                  <td className="px-3 py-2.5">
                    <p className={`font-medium ${m.actual_date ? 'text-text-strong' : 'text-text-strong'}`}>
                      {m.is_critical && <Flag size={12} className="mr-1 inline text-red-600" />}
                      {m.name}
                    </p>
                    <p className="text-xs text-text-muted">
                      {label(MILESTONE_CATEGORIES, m.category)}
                      {dep && (
                        <>
                          {' '}
                          · <GitBranch size={11} className="inline" /> after {dep.name}
                          {!dep.actual_date && !dep.is_na && <span className="text-orange-700"> (not done)</span>}
                        </>
                      )}
                    </p>
                    {m.remarks && <p className="text-xs text-text-strong">“{m.remarks}”</p>}
                  </td>
                  <td className="px-3 py-2.5 text-text-strong">{m.owner?.full_name ?? <span className="text-text-muted">—</span>}</td>
                  <td className={`px-3 py-2.5 whitespace-nowrap ${m.revised_date ? 'text-text-muted line-through' : 'text-text-strong'}`}>{formatDate(m.planned_date)}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    {m.revised_date ? (
                      <span title={m.revised_reason ?? ''} className="font-medium text-orange-700">
                        {formatDate(m.revised_date)}
                        {m.revised_reason && <span className="block max-w-[160px] truncate text-[11px] font-normal text-text-muted">{m.revised_reason}</span>}
                      </span>
                    ) : (
                      <span className="text-text-muted">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-text-strong">{m.actual_date ? formatDate(m.actual_date) : '—'}</td>
                  <td className="px-3 py-2.5">
                    <MsBadge m={m} />
                  </td>
                  <td className="px-3 py-2.5">
                    {canTick && (
                      <button onClick={() => onEdit(m)} className="grid h-8 w-8 place-items-center rounded-lg text-ink-700 hover:bg-ink-50" aria-label={`Edit ${m.name}`}>
                        <Pencil size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {!dueOf(ms[ms.length - 1]) && (
        <p className="flex items-center gap-2 border-t border-linen-200 px-4 py-3 text-sm text-orange-700">
          <AlertTriangle size={15} /> Some milestones have no date. Set the ex-factory date on the order, then re-create, or set dates manually.
        </p>
      )}
    </section>
  )
}

function MilestoneModal({
  value,
  ms,
  people,
  canEdit,
  orderId,
  onClose,
  onDone,
}: {
  value: Milestone | 'new' | null
  ms: Milestone[]
  people: Person[]
  canEdit: boolean
  orderId: string
  onClose: () => void
  onDone: (msg: string) => void
}) {
  const isNew = value === 'new'
  const m = value && value !== 'new' ? value : null
  const [f, setF] = useState<Record<string, string | boolean>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: string, v: string | boolean) => setF((x) => ({ ...x, [k]: v }))

  useEffect(() => {
    if (!value) return
    setError(null)
    setBusy(false)
    setF(
      m
        ? {
            name: m.name,
            owner_id: m.owner_id ?? '',
            planned_date: m.planned_date ?? '',
            revised_date: m.revised_date ?? '',
            revised_reason: m.revised_reason ?? '',
            shift_dependents: true,
            actual_date: m.actual_date ?? '',
            remarks: m.remarks ?? '',
            is_critical: m.is_critical,
            is_na: m.is_na,
          }
        : { name: '', category: 'other', owner_id: '', planned_date: '', depends_on: '', is_critical: false },
    )
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps

  const hasDependents = !!m && ms.some((x) => x.depends_on === m.id)

  async function save() {
    setError(null)
    setBusy(true)
    try {
      if (isNew) {
        if (!String(f.name ?? '').trim()) throw new Error('Enter the milestone name')
        const after = ms.find((x) => x.id === f.depends_on)
        await addMilestone({
          order_id: orderId,
          name: String(f.name).trim(),
          category: String(f.category),
          planned_date: (f.planned_date as string) || null,
          owner_id: (f.owner_id as string) || null,
          depends_on: (f.depends_on as string) || null,
          is_critical: !!f.is_critical,
          sort_order: after ? after.sort_order + 0.5 : Math.max(0, ...ms.map((x) => x.sort_order)) + 1,
        })
        onDone('Milestone added')
      } else if (m) {
        const p: Record<string, unknown> = {}
        if (canEdit) {
          if (f.name !== m.name) p.name = f.name
          if ((f.owner_id || null) !== m.owner_id) p.owner_id = f.owner_id
          if ((f.planned_date || null) !== m.planned_date) p.planned_date = f.planned_date
          if ((f.revised_date || null) !== m.revised_date) {
            p.revised_date = f.revised_date
            p.revised_reason = f.revised_reason
            p.shift_dependents = !!f.shift_dependents
          }
          if (f.is_critical !== m.is_critical) p.is_critical = f.is_critical
          if (f.is_na !== m.is_na) p.is_na = f.is_na
        }
        if ((f.actual_date || null) !== m.actual_date) p.actual_date = f.actual_date
        if ((String(f.remarks).trim() || null) !== m.remarks) p.remarks = f.remarks
        if (Object.keys(p).length) await updateMilestone(m.id, p)
        onDone('Milestone saved')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
      setBusy(false)
    }
  }

  async function remove() {
    if (!m || !confirm(`Delete milestone "${m.name}"?`)) return
    setBusy(true)
    try {
      await deleteMilestone(m.id)
      onDone('Milestone deleted')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete')
      setBusy(false)
    }
  }

  const revisedChanged = m && (f.revised_date || null) !== m.revised_date && !!f.revised_date

  return (
    <Modal
      open={!!value}
      onClose={() => !busy && onClose()}
      title={isNew ? 'Add milestone' : (m?.name ?? '')}
      subtitle={isNew ? 'Buyer-specific milestone for this order' : canEdit ? 'Dates, owner and status' : 'You are the owner — mark it done and add remarks'}
      size="lg"
      footer={
        <>
          {m && canEdit && !m.actual_date && (
            <button onClick={remove} disabled={busy} className="btn-ghost mr-auto !text-red-600">
              <Trash2 size={15} /> Delete
            </button>
          )}
          <button onClick={onClose} disabled={busy} className="btn-ghost">
            Cancel
          </button>
          <button onClick={save} disabled={busy} className="btn-primary">
            {busy && <Spinner />} {isNew ? 'Add' : 'Save'}
          </button>
        </>
      }
    >
      {value && (
        <div className="grid gap-4 sm:grid-cols-2">
          {(isNew || canEdit) && (
            <>
              <Field label="Milestone" required className={isNew ? '' : 'sm:col-span-2'}>
                <input value={String(f.name ?? '')} onChange={(e) => set('name', e.target.value)} className="input" placeholder="e.g. Wash test report" />
              </Field>
              {isNew && (
                <Field label="Category">
                  <select value={String(f.category)} onChange={(e) => set('category', e.target.value)} className="input-select w-full">
                    {MILESTONE_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Owner" hint="Gets reminders and sees it on their dashboard">
                <select value={String(f.owner_id ?? '')} onChange={(e) => set('owner_id', e.target.value)} className="input-select w-full">
                  <option value="">—</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name} · {p.role}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Planned date">
                <input type="date" value={String(f.planned_date ?? '')} onChange={(e) => set('planned_date', e.target.value)} className="input" />
              </Field>
              {isNew && (
                <Field label="Depends on (comes after)">
                  <select value={String(f.depends_on ?? '')} onChange={(e) => set('depends_on', e.target.value)} className="input-select w-full">
                    <option value="">—</option>
                    {ms.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {!isNew && (
                <Field label="Revised date" hint="Planned date stays for the record">
                  <input type="date" value={String(f.revised_date ?? '')} onChange={(e) => set('revised_date', e.target.value)} className="input" />
                </Field>
              )}
              {revisedChanged && (
                <>
                  <Field label="Reason for revision" required className="sm:col-span-2">
                    <input value={String(f.revised_reason ?? '')} onChange={(e) => set('revised_reason', e.target.value)} className="input" placeholder="e.g. Fabric mill delayed dyeing by 1 week" />
                  </Field>
                  {hasDependents && (
                    <label className="flex items-start gap-2 rounded-xl bg-marigold-100 p-3 text-sm text-marigold-600 sm:col-span-2">
                      <input type="checkbox" checked={!!f.shift_dependents} onChange={(e) => set('shift_dependents', e.target.checked)} className="mt-0.5" />
                      <span>
                        <b>Critical path:</b> also move every milestone that depends on this one by the same number of days.
                      </span>
                    </label>
                  )}
                </>
              )}
            </>
          )}
          {!isNew && (
            <>
              <Field label="Actual completion date" hint="Leave empty if not done">
                <input type="date" max={todayISO()} value={String(f.actual_date ?? '')} onChange={(e) => set('actual_date', e.target.value)} className="input" />
              </Field>
              <Field label="Remarks" className={canEdit ? '' : 'sm:col-span-1'}>
                <input value={String(f.remarks ?? '')} onChange={(e) => set('remarks', e.target.value)} className="input" />
              </Field>
            </>
          )}
          {(isNew || canEdit) && (
            <div className="flex flex-wrap gap-5 sm:col-span-2">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={!!f.is_critical} onChange={(e) => set('is_critical', e.target.checked)} /> Critical path milestone
              </label>
              {!isNew && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={!!f.is_na} onChange={(e) => set('is_na', e.target.checked)} /> Not applicable for this order
                </label>
              )}
            </div>
          )}
          <ErrorBox text={error} className="sm:col-span-2" />
        </div>
      )}
    </Modal>
  )
}

/* ====================== APPROVALS ====================== */

function ApprovalStatusBadge({ s }: { s: string }) {
  const x = APPROVAL_STATUSES.find((a) => a.value === s)
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${x?.cls ?? ''}`}>{x?.label ?? s}</span>
}

export function ageing(a: Pick<OrderApproval, 'status' | 'submitted_date'>) {
  if (a.status !== 'submitted') return null
  const d = daysSince(a.submitted_date)
  return d != null && d < 0 ? null : d // aage ki date → ageing abhi shuru nahi hui
}

function ApprovalsTab({ aps, canEdit, onEdit }: { aps: OrderApproval[]; canEdit: boolean; onEdit: (a: OrderApproval | 'new') => void }) {
  return (
    <section className="rounded-2xl bg-linen-50 ring-1 ring-linen-200">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-linen-200 p-4">
        <p className="text-sm text-text-muted">Tech pack, fabric, lab dip, trims, print, embroidery, sample and PP sample. When all approvals of a type are approved, its T&A milestone is completed automatically.</p>
        {canEdit && (
          <button onClick={() => onEdit('new')} className="btn-primary !py-1.5 text-sm">
            <Plus size={14} /> Add approval
          </button>
        )}
      </div>
      {aps.length === 0 ? (
        <p className="p-6 text-center text-sm text-text-muted">No approvals yet. They are created automatically when the order is confirmed.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="text-left text-xs tracking-wide text-text-muted uppercase">
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Style / item</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Submitted</th>
                <th className="px-4 py-3 text-right font-medium">Ageing</th>
                <th className="px-4 py-3 font-medium">Decision</th>
                <th className="px-4 py-3 font-medium">Buyer comments</th>
              </tr>
            </thead>
            <tbody>
              {aps.map((a) => {
                const age = ageing(a)
                return (
                  <tr key={a.id} onClick={() => canEdit && onEdit(a)} className={`border-t border-linen-200 ${canEdit ? 'cursor-pointer hover:bg-white/70' : ''}`}>
                    <td className="px-4 py-3 font-medium text-text-strong">
                      {approvalTypeLabel(a.approval_type)}
                      {a.round_no > 1 && <span className="ml-1 text-xs text-text-muted">· round {a.round_no}</span>}
                    </td>
                    <td className="max-w-[220px] px-4 py-3">
                      <p className="text-text-strong">{a.style?.style_no ?? 'All styles'}</p>
                      {a.item_ref && <p className="truncate text-xs text-text-muted">{a.item_ref}</p>}
                    </td>
                    <td className="px-4 py-3">
                      <ApprovalStatusBadge s={a.status} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-text-muted">{formatDate(a.submitted_date)}</td>
                    <td className={`px-4 py-3 text-right font-semibold tabular-nums ${age != null && age >= 7 ? 'text-red-700' : 'text-text-strong'}`}>{age != null ? `${age}d` : '—'}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-text-muted">{formatDate(a.decision_date)}</td>
                    <td className="max-w-[240px] truncate px-4 py-3 text-text-muted">{a.buyer_comments ?? '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function ApprovalModal({ value, order, onClose, onDone }: { value: OrderApproval | 'new' | null; order: Order; onClose: () => void; onDone: (m: string) => void }) {
  const a = value && value !== 'new' ? value : null
  const [f, setF] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }))
  useEffect(() => {
    if (!value) return
    setError(null)
    setBusy(false)
    setF({
      approval_type: a?.approval_type ?? 'print',
      order_style_id: a?.order_style_id ?? order.styles[0]?.id ?? '',
      item_ref: a?.item_ref ?? '',
      status: a?.status ?? 'pending',
      round_no: String(a?.round_no ?? 1),
      submitted_date: a?.submitted_date ?? '',
      decision_date: a?.decision_date ?? '',
      buyer_comments: a?.buyer_comments ?? '',
    })
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps

  function setStatus(s: string) {
    setF((x) => {
      const n: Record<string, string> = { ...x, status: s }
      if (s === 'submitted') {
        if (x.status === 'resubmit' || x.status === 'rejected') n.round_no = String(Number(x.round_no || 1) + 1)
        n.submitted_date = x.status === 'submitted' ? x.submitted_date : todayISO()
        n.decision_date = ''
      }
      if (['approved', 'rejected', 'resubmit'].includes(s) && !x.decision_date) n.decision_date = todayISO()
      return n
    })
  }

  async function save() {
    setError(null)
    if (f.status !== 'pending' && !f.submitted_date) return setError('Enter the date it was submitted to the buyer')
    if (['approved', 'rejected', 'resubmit'].includes(f.status) && !f.decision_date) return setError('Enter the buyer decision date')
    if (['rejected', 'resubmit'].includes(f.status) && !f.buyer_comments.trim()) return setError('Write the buyer comments')
    setBusy(true)
    try {
      await saveApproval(a?.id ?? null, {
        order_id: order.id,
        order_style_id: f.order_style_id || null,
        approval_type: f.approval_type as OrderApproval['approval_type'],
        item_ref: f.item_ref,
        status: f.status as OrderApproval['status'],
        round_no: Number(f.round_no) || 1,
        submitted_date: f.submitted_date || null,
        decision_date: f.decision_date || null,
        buyer_comments: f.buyer_comments,
      })
      onDone(a ? 'Approval updated' : 'Approval added')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
      setBusy(false)
    }
  }
  async function remove() {
    if (!a || !confirm('Delete this approval line?')) return
    setBusy(true)
    try {
      await deleteApproval(a.id)
      onDone('Approval deleted')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete')
      setBusy(false)
    }
  }

  return (
    <Modal
      open={!!value}
      onClose={() => !busy && onClose()}
      title={a ? `${approvalTypeLabel(a.approval_type)} approval` : 'Add approval'}
      subtitle={order.order_no}
      size="lg"
      footer={
        <>
          {a && (
            <button onClick={remove} disabled={busy} className="btn-ghost mr-auto !text-red-600">
              <Trash2 size={15} /> Delete
            </button>
          )}
          <button onClick={onClose} disabled={busy} className="btn-ghost">
            Cancel
          </button>
          <button onClick={save} disabled={busy} className="btn-primary">
            {busy && <Spinner />} Save
          </button>
        </>
      }
    >
      {value && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Approval type" required>
            <select value={f.approval_type} onChange={(e) => set('approval_type', e.target.value)} className="input-select w-full" disabled={!!a}>
              {APPROVAL_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Style">
            <select value={f.order_style_id} onChange={(e) => set('order_style_id', e.target.value)} className="input-select w-full">
              <option value="">All styles</option>
              {order.styles.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.style_no} {s.description ? `— ${s.description}` : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Item / reference" className="sm:col-span-2">
            <input value={f.item_ref} onChange={(e) => set('item_ref', e.target.value)} className="input" placeholder="e.g. Black — lab dip option B / Front chest print 22 cm" />
          </Field>
          <Field label="Status" required className="sm:col-span-2">
            <div className="flex flex-wrap gap-2">
              {APPROVAL_STATUSES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  onClick={() => setStatus(s.value)}
                  className={`rounded-full px-3.5 py-2 text-sm font-medium ring-1 transition ${f.status === s.value ? 'bg-ink-700 text-white ring-ink-700' : 'bg-white text-text-strong ring-linen-300'}`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Submitted to buyer on" hint="Ageing is counted from this date">
            <input type="date" value={f.submitted_date} onChange={(e) => set('submitted_date', e.target.value)} className="input" />
          </Field>
          <Field label="Buyer decision date">
            <input type="date" value={f.decision_date} onChange={(e) => set('decision_date', e.target.value)} className="input" />
          </Field>
          <Field label="Round">
            <input type="number" min={1} value={f.round_no} onChange={(e) => set('round_no', e.target.value)} className="input" />
          </Field>
          <Field label="Buyer comments" className="sm:col-span-2">
            <textarea value={f.buyer_comments} onChange={(e) => set('buyer_comments', e.target.value)} rows={2} className="input resize-none" placeholder="e.g. Option B approved under D65 light" />
          </Field>
          <ErrorBox text={error} className="sm:col-span-2" />
        </div>
      )}
    </Modal>
  )
}

/* ====================== COMMUNICATION ====================== */

function CommsTab({
  comms,
  canAdd,
  userId,
  isAdmin,
  onEdit,
  onDone,
  onError,
}: {
  comms: Communication[]
  canAdd: boolean
  userId: string
  isAdmin: boolean
  onEdit: (c: Communication | 'new') => void
  onDone: (m: string) => void
  onError: (m: string) => void
}) {
  async function remove(c: Communication) {
    if (!confirm('Delete this entry?')) return
    try {
      await deleteCommunication(c.id)
      onDone('Entry deleted')
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Could not delete')
    }
  }
  return (
    <Card
      title="Buyer communication log"
      subtitle="Emails, meeting notes, comments and decisions"
      action={
        canAdd && (
          <button onClick={() => onEdit('new')} className="btn-primary !py-2">
            <Plus size={15} /> Log communication
          </button>
        )
      }
    >
      {comms.length === 0 ? (
        <p className="text-sm text-text-muted">Nothing logged yet.</p>
      ) : (
        <ul className="space-y-3">
          {comms.map((c) => (
            <li key={c.id} className="rounded-xl bg-white p-4 ring-1 ring-linen-200">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-md bg-ink-50 px-2 py-0.5 text-xs font-semibold text-ink-700">
                  {c.comm_type === 'email' ? <Mail size={12} /> : <MessageSquare size={12} />} {label(COMM_TYPES, c.comm_type)}
                </span>
                <span className="font-medium text-text-strong">{c.subject ?? ''}</span>
                <span className="ml-auto text-xs text-text-muted">
                  {new Date(c.comm_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                  {c.contact && ` · ${c.contact}`}
                </span>
              </div>
              <p className="mt-2 text-sm whitespace-pre-line text-text-strong">{c.notes}</p>
              {c.decision && (
                <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                  <b>Decision:</b> {c.decision}
                </p>
              )}
              <div className="mt-2 flex items-center gap-2 text-xs text-text-muted">
                <span>by {c.by?.full_name ?? '—'}</span>
                {(c.created_by === userId || isAdmin) && (
                  <>
                    <button onClick={() => onEdit(c)} className="ml-auto text-ink-700 hover:underline">
                      Edit
                    </button>
                    <button onClick={() => remove(c)} className="text-red-600 hover:underline">
                      Delete
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

const nowLocal = () => {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function CommModal({ value, orderId, userId, onClose, onDone }: { value: Communication | 'new' | null; orderId: string; userId: string; onClose: () => void; onDone: (m: string) => void }) {
  const c = value && value !== 'new' ? value : null
  const [f, setF] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }))
  useEffect(() => {
    if (!value) return
    setError(null)
    setBusy(false)
    setF({
      comm_type: c?.comm_type ?? 'email',
      comm_at: c ? new Date(new Date(c.comm_at).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : nowLocal(),
      contact: c?.contact ?? '',
      subject: c?.subject ?? '',
      notes: c?.notes ?? '',
      decision: c?.decision ?? '',
    })
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  async function save() {
    if (!f.notes.trim()) return setError('Write what was communicated')
    setBusy(true)
    setError(null)
    try {
      await saveCommunication(
        c?.id ?? null,
        {
          order_id: orderId,
          comm_type: f.comm_type,
          comm_at: new Date(f.comm_at).toISOString(),
          contact: f.contact.trim() || null,
          subject: f.subject.trim() || null,
          notes: f.notes.trim(),
          decision: f.decision.trim() || null,
        },
        userId,
      )
      onDone(c ? 'Entry updated' : 'Communication logged')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
      setBusy(false)
    }
  }
  return (
    <Modal
      open={!!value}
      onClose={() => !busy && onClose()}
      title={c ? 'Edit communication' : 'Log buyer communication'}
      size="lg"
      footer={
        <>
          <button onClick={onClose} disabled={busy} className="btn-ghost">
            Cancel
          </button>
          <button onClick={save} disabled={busy} className="btn-primary">
            {busy && <Spinner />} Save
          </button>
        </>
      }
    >
      {value && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type">
            <select value={f.comm_type} onChange={(e) => set('comm_type', e.target.value)} className="input-select w-full">
              {COMM_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Date & time">
            <input type="datetime-local" value={f.comm_at} onChange={(e) => set('comm_at', e.target.value)} className="input" />
          </Field>
          <Field label="Buyer contact">
            <input value={f.contact} onChange={(e) => set('contact', e.target.value)} className="input" placeholder="e.g. John Smith" />
          </Field>
          <Field label="Subject">
            <input value={f.subject} onChange={(e) => set('subject', e.target.value)} className="input" placeholder="e.g. Lab dip comments" />
          </Field>
          <Field label="Notes / comments" required className="sm:col-span-2">
            <textarea value={f.notes} onChange={(e) => set('notes', e.target.value)} rows={4} className="input resize-y" placeholder="What was discussed or received" />
          </Field>
          <Field label="Decision" hint="Anything the buyer confirmed or decided" className="sm:col-span-2">
            <input value={f.decision} onChange={(e) => set('decision', e.target.value)} className="input" placeholder="e.g. Buyer accepts 5-day delay; new ex-factory 15 Mar" />
          </Field>
          <ErrorBox text={error} className="sm:col-span-2" />
        </div>
      )}
    </Modal>
  )
}

/* ====================== PP MEETING ====================== */

function PPTab({ pps, canEdit, onEdit }: { pps: PPMeeting[]; canEdit: boolean; onEdit: (p: PPMeeting | 'new') => void }) {
  return (
    <Card
      title="PP meeting"
      subtitle="Pre-production meeting checklist and minutes. Marking it held completes the “PP meeting” milestone."
      action={
        canEdit && (
          <button onClick={() => onEdit('new')} className="btn-primary !py-2">
            <Plus size={15} /> New PP meeting
          </button>
        )
      }
    >
      {pps.length === 0 ? (
        <p className="text-sm text-text-muted">No PP meeting yet.</p>
      ) : (
        <ul className="space-y-3">
          {pps.map((p) => {
            const ok = p.checklist.filter((c) => c.ok).length
            return (
              <li key={p.id} className="rounded-xl bg-white p-4 ring-1 ring-linen-200">
                <div className="flex flex-wrap items-center gap-2">
                  <ClipboardList size={16} className="text-ink-600" />
                  <span className="font-semibold text-text-strong">{formatDate(p.meeting_date)}</span>
                  {p.style && <span className="text-sm text-text-muted">{p.style.style_no}</span>}
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${p.status === 'done' ? 'bg-emerald-50 text-emerald-700' : 'bg-ink-50 text-ink-700'}`}>
                    {p.status === 'done' ? 'Held' : 'Scheduled'}
                  </span>
                  <span className="text-xs text-text-muted">
                    Checklist {ok}/{p.checklist.length}
                  </span>
                  {canEdit && (
                    <button onClick={() => onEdit(p)} className="btn-ghost ml-auto !py-1.5 text-xs">
                      <Pencil size={13} /> Open
                    </button>
                  )}
                </div>
                {p.attendees && <p className="mt-1.5 text-xs text-text-muted">Attendees: {p.attendees}</p>}
                {p.minutes && <p className="mt-2 text-sm whitespace-pre-line text-text-strong">{p.minutes}</p>}
                {p.action_points && (
                  <p className="mt-2 rounded-lg bg-marigold-100 px-3 py-2 text-sm whitespace-pre-line text-marigold-600">
                    <b>Action points:</b> {p.action_points}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

function PPModal({ value, order, onClose, onDone }: { value: PPMeeting | 'new' | null; order: Order; onClose: () => void; onDone: (m: string) => void }) {
  const p = value && value !== 'new' ? value : null
  const [f, setF] = useState<Omit<PPMeeting, 'id' | 'style'>>({
    order_id: order.id,
    order_style_id: null,
    meeting_date: todayISO(),
    attendees: '',
    checklist: [],
    minutes: '',
    action_points: '',
    status: 'scheduled',
  })
  const [newItem, setNewItem] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!value) return
    setError(null)
    setBusy(false)
    setF(
      p
        ? { order_id: p.order_id, order_style_id: p.order_style_id, meeting_date: p.meeting_date, attendees: p.attendees ?? '', checklist: p.checklist, minutes: p.minutes ?? '', action_points: p.action_points ?? '', status: p.status }
        : {
            order_id: order.id,
            order_style_id: null,
            meeting_date: todayISO(),
            attendees: 'Merchandiser, PPC, Production, Cutting, QC, Store',
            checklist: PP_CHECKLIST.map((item) => ({ item, ok: false, remark: '' })),
            minutes: '',
            action_points: '',
            status: 'scheduled',
          },
    )
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps

  const setItem = (i: number, patch: Partial<PPMeeting['checklist'][number]>) => setF((x) => ({ ...x, checklist: x.checklist.map((c, j) => (j === i ? { ...c, ...patch } : c)) }))

  async function save(status: 'scheduled' | 'done') {
    setError(null)
    if (!f.meeting_date) return setError('Select the meeting date')
    if (status === 'done' && f.meeting_date > todayISO()) return setError('A meeting in the future cannot be marked as held')
    if (status === 'done' && !String(f.minutes ?? '').trim()) return setError('Write the meeting minutes before marking it held')
    setBusy(true)
    try {
      await savePPMeeting(p?.id ?? null, {
        ...f,
        attendees: String(f.attendees ?? '').trim() || null,
        minutes: String(f.minutes ?? '').trim() || null,
        action_points: String(f.action_points ?? '').trim() || null,
        status,
      })
      onDone(status === 'done' ? 'PP meeting saved as held' : 'PP meeting saved')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
      setBusy(false)
    }
  }

  const ok = f.checklist.filter((c) => c.ok).length
  return (
    <Modal
      open={!!value}
      onClose={() => !busy && onClose()}
      title={p ? 'PP meeting' : 'New PP meeting'}
      subtitle={`${order.order_no} · checklist ${ok}/${f.checklist.length}`}
      size="lg"
      footer={
        <>
          <button onClick={onClose} disabled={busy} className="btn-ghost">
            Cancel
          </button>
          <button onClick={() => save('scheduled')} disabled={busy} className="btn-ghost">
            Save
          </button>
          <button onClick={() => save('done')} disabled={busy} className="btn-primary !bg-emerald-600 hover:!bg-emerald-700">
            {busy && <Spinner />} Mark as held
          </button>
        </>
      }
    >
      {value && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Meeting date" required>
              <input type="date" value={f.meeting_date} onChange={(e) => setF((x) => ({ ...x, meeting_date: e.target.value }))} className="input" />
            </Field>
            <Field label="Style">
              <select value={f.order_style_id ?? ''} onChange={(e) => setF((x) => ({ ...x, order_style_id: e.target.value || null }))} className="input-select w-full">
                <option value="">All styles</option>
                {order.styles.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.style_no}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Attendees">
              <input value={f.attendees ?? ''} onChange={(e) => setF((x) => ({ ...x, attendees: e.target.value }))} className="input" />
            </Field>
          </div>
          <div>
            <p className="mb-2 text-sm font-semibold text-text-strong">Checklist</p>
            <ul className="space-y-1.5">
              {f.checklist.map((c, i) => (
                <li key={i} className={`flex flex-col gap-2 rounded-xl px-3 py-2 ring-1 sm:flex-row sm:items-center ${c.ok ? 'bg-emerald-50 ring-emerald-200' : 'bg-white ring-linen-200'}`}>
                  <label className="flex flex-1 items-center gap-2 text-sm">
                    <input type="checkbox" checked={c.ok} onChange={(e) => setItem(i, { ok: e.target.checked })} />
                    <span className="text-text-strong">{c.item}</span>
                  </label>
                  <input value={c.remark} onChange={(e) => setItem(i, { remark: e.target.value })} placeholder="Remark" className="input !py-1.5 text-sm sm:!w-56" />
                  <button type="button" onClick={() => setF((x) => ({ ...x, checklist: x.checklist.filter((_, j) => j !== i) }))} className="self-end p-1 text-red-600 sm:self-auto" aria-label="Remove">
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex gap-2">
              <input
                value={newItem}
                onChange={(e) => setNewItem(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newItem.trim()) {
                    setF((x) => ({ ...x, checklist: [...x.checklist, { item: newItem.trim(), ok: false, remark: '' }] }))
                    setNewItem('')
                  }
                }}
                className="input !py-1.5 text-sm"
                placeholder="Add a buyer-specific point + Enter"
              />
            </div>
          </div>
          <Field label="Minutes of meeting">
            <textarea value={f.minutes ?? ''} onChange={(e) => setF((x) => ({ ...x, minutes: e.target.value }))} rows={4} className="input resize-y" placeholder="What was agreed with production, QC and PPC" />
          </Field>
          <Field label="Action points">
            <textarea value={f.action_points ?? ''} onChange={(e) => setF((x) => ({ ...x, action_points: e.target.value }))} rows={2} className="input resize-y" placeholder="e.g. QC to check neck rib tension on first 50 pcs — Ravi" />
          </Field>
          <ErrorBox text={error} />
        </div>
      )}
    </Modal>
  )
}

/* ====================== TEAM + ESCALATION ====================== */

function TeamModal({ open, order, tna, people, onClose, onDone }: { open: boolean; order: Order; tna: OrderTna | null; people: Person[]; onClose: () => void; onDone: (m: string) => void }) {
  const [m, setM] = useState('')
  const [b, setB] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    setM(order.merchandiser_id ?? '')
    setB(tna?.backup_merchandiser_id ?? '')
    setError(null)
    setBusy(false)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  async function save() {
    setBusy(true)
    setError(null)
    try {
      await setOrderTeam(order.id, m || null, b || null)
      onDone('Team saved')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
      setBusy(false)
    }
  }
  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title="Merchandiser allocation"
      subtitle="The backup owner gets the same reminders and covers when the merchandiser is away"
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button onClick={save} disabled={busy} className="btn-primary">
            {busy ? <Spinner /> : <Users size={15} />} Save
          </button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Merchandiser">
          <select value={m} onChange={(e) => setM(e.target.value)} className="input-select w-full">
            <option value="">—</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Backup owner">
          <select value={b} onChange={(e) => setB(e.target.value)} className="input-select w-full">
            <option value="">—</option>
            {people
              .filter((p) => p.id !== m)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
          </select>
        </Field>
        <p className="text-xs text-text-muted sm:col-span-2">Changing the merchandiser also moves their open milestones to the new person.</p>
        <ErrorBox text={error} className="sm:col-span-2" />
      </div>
    </Modal>
  )
}

function EscalateModal({ open, orderId, escalated, onClose, onDone }: { open: boolean; orderId: string; escalated: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (open) {
      setNote('')
      setError(null)
      setBusy(false)
    }
  }, [open])
  async function go() {
    setBusy(true)
    setError(null)
    try {
      await escalateOrder(orderId, !escalated, note)
      onDone(escalated ? 'Escalation resolved' : 'Escalated to Director')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
      setBusy(false)
    }
  }
  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title={escalated ? 'Resolve escalation' : 'Escalate to management'}
      subtitle={escalated ? 'Risk goes back to the calculated status' : 'Director and Super Admin get a notification; risk shows “Escalated”'}
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button onClick={go} disabled={busy} className={`btn-primary ${escalated ? '' : '!bg-red-600 hover:!bg-red-700'}`}>
            {busy && <Spinner />} {escalated ? 'Resolve' : 'Escalate'}
          </button>
        </>
      }
    >
      <Field label={escalated ? 'How was it resolved?' : 'What is the problem?'} required>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className="input resize-none" placeholder={escalated ? 'e.g. Fabric received, buyer agreed new date' : 'e.g. Fabric mill delay 10 days, ex-factory at risk'} />
      </Field>
      <ErrorBox text={error} className="mt-4" />
    </Modal>
  )
}
