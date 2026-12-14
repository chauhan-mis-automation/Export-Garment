import {
  ArrowLeft,
  Check,
  CheckCircle2,
  FileDown,
  GitBranchPlus,
  MessageSquareWarning,
  Pencil,
  Send,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Trophy,
} from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { OrdersCard } from '../../components/orders/OrdersCard'
import { FullPageLoader } from '../../components/ProtectedRoute'
import Modal from '../../components/ui/Modal'
import { Card, ErrorBox, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { changeStatus, formatDate } from '../../lib/enquiries'
import { notifyFollowupsChanged } from '../../lib/followups'
import {
  COST_HEADS,
  QUOTE_APPROVE_ROLES,
  QUOTE_EDIT_ROLES,
  createRevision,
  deleteQuotation,
  effectiveMargin,
  fetchEvents,
  fetchQuotation,
  fetchRevisions,
  money,
  notifyQuotesChanged,
  qStatusLabel,
  quotationAction,
  type QAction,
  type Quotation,
} from '../../lib/quotations'
import { QStatusBadge, ValidityBadge } from './QuotationsPage'

const EVENT_LABEL: Record<string, string> = {
  created: 'Created',
  submitted: 'Submitted for approval',
  approved: 'Approved',
  changes_requested: 'Changes requested',
  sent: 'Sent to buyer',
  accepted: 'Buyer accepted',
  rejected: 'Buyer rejected',
  revised: 'New revision created',
}

const DONE_MSG: Record<QAction, string> = {
  submit: 'Submitted for approval',
  approve: 'Quotation approved',
  request_changes: 'Sent back for changes',
  send: 'Marked as sent — follow-up reminder created',
  accept: 'Buyer acceptance recorded',
  reject: 'Buyer rejection recorded',
}

type ModalCfg = { action: QAction | 'revise'; title: string; confirm: string; noteLabel?: string; noteRequired?: boolean; tone?: 'green' | 'red' }

export default function QuotationDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { profile, rights } = useAuth()
  const role = profile?.role?.code ?? ''
  const canEdit = QUOTE_EDIT_ROLES.includes(role)
  const canApprove = rights.includes('quotation') || (!rights.length && QUOTE_APPROVE_ROLES.includes(role))
  const { toast, show } = useToast()

  const [q, setQ] = useState<Quotation | null>(null)
  const [revs, setRevs] = useState<Awaited<ReturnType<typeof fetchRevisions>>>([])
  const [events, setEvents] = useState<Awaited<ReturnType<typeof fetchEvents>>>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [modal, setModal] = useState<ModalCfg | null>(null)

  const load = useCallback(async () => {
    if (!id) return
    try {
      const x = await fetchQuotation(id)
      setQ(x)
      if (x) {
        const [r, e] = await Promise.all([fetchRevisions(x.quotation_no), fetchEvents(x.quotation_no)])
        setRevs(r)
        setEvents(e)
      } else setErr('Quotation not found, or you do not have permission to view it.')
    } catch (x) {
      setErr(x instanceof Error ? x.message : 'Could not load data')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    setLoading(true)
    load()
  }, [load])

  useEffect(() => {
    const msg = (location.state as { toast?: string } | null)?.toast
    if (msg) {
      show('success', msg)
      navigate(location.pathname, { replace: true, state: null })
    }
  }, [location, navigate, show])

  if (loading) return <FullPageLoader />
  if (!q)
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-text-muted">{err}</p>
        <Link to="/quotations" className="btn-ghost mt-4">
          <ArrowLeft size={16} /> Quotations
        </Link>
      </div>
    )

  const editable = q.is_latest && ['draft', 'changes_requested'].includes(q.status)
  const latestRev = revs.find((r) => r.is_latest)
  const effMargin = effectiveMargin((q.total_cost ?? 0) + (q.overhead_amount ?? 0), q.quoted_price ?? 0, q.exchange_rate)

  async function remove() {
    if (!q || !confirm(`Delete draft ${q.quotation_no}? This cannot be undone.`)) return
    try {
      await deleteQuotation(q.id)
      notifyQuotesChanged()
      navigate(`/enquiries/${q.enquiry_id}`, { replace: true })
    } catch (e) {
      show('error', e instanceof Error ? e.message : 'Could not delete')
    }
  }

  async function markWon() {
    if (!q?.enquiry) return
    try {
      await changeStatus(q.enquiry.id, 'won')
      show('success', `${q.enquiry.enquiry_no} marked as Won`)
      load()
    } catch (e) {
      show('error', e instanceof Error ? e.message : 'Could not change status')
    }
  }

  /* ---- Action buttons by status + role ---- */
  const actions: ReactNode[] = []
  if (q.is_latest) {
    if (editable && canEdit) {
      actions.push(
        <Link key="edit" to={`/quotations/${q.id}/edit`} className="btn-ghost">
          <Pencil size={15} /> Edit
        </Link>,
        <button
          key="submit"
          className="btn-primary"
          onClick={() => setModal({ action: 'submit', title: 'Submit for approval', confirm: 'Submit', noteLabel: 'Note for approver (optional)' })}
        >
          <ShieldCheck size={16} /> Submit for approval
        </button>,
      )
      if (q.status === 'draft' && q.revision_no === 1)
        actions.unshift(
          <button key="del" onClick={remove} className="btn-ghost !text-red-600" title="Delete draft">
            <Trash2 size={15} />
          </button>,
        )
    }
    if (q.status === 'pending_approval' && canApprove)
      actions.push(
        <button
          key="rc"
          className="btn-ghost"
          onClick={() => setModal({ action: 'request_changes', title: 'Request changes', confirm: 'Send back', noteLabel: 'What needs to change?', noteRequired: true, tone: 'red' })}
        >
          <MessageSquareWarning size={15} /> Request changes
        </button>,
        <button key="ap" className="btn-primary !bg-emerald-600 hover:!bg-emerald-700" onClick={() => setModal({ action: 'approve', title: 'Approve quotation', confirm: 'Approve', noteLabel: 'Approval note (optional)', tone: 'green' })}>
          <Check size={16} /> Approve
        </button>,
      )
    if (q.status === 'approved' && canEdit)
      actions.push(
        <button key="send" className="btn-primary" onClick={() => setModal({ action: 'send', title: 'Mark as sent to buyer', confirm: 'Mark as sent', noteLabel: 'Note (optional)' })}>
          <Send size={15} /> Mark as sent
        </button>,
      )
    if (q.status === 'sent' && canEdit)
      actions.push(
        <button key="rej" className="btn-ghost !text-red-600" onClick={() => setModal({ action: 'reject', title: 'Buyer rejected', confirm: 'Record rejection', noteLabel: 'Reason / buyer feedback', noteRequired: true, tone: 'red' })}>
          <ThumbsDown size={15} /> Buyer rejected
        </button>,
        <button key="acc" className="btn-primary !bg-emerald-600 hover:!bg-emerald-700" onClick={() => setModal({ action: 'accept', title: 'Buyer accepted', confirm: 'Record acceptance', noteLabel: 'Note (optional)', tone: 'green' })}>
          <ThumbsUp size={15} /> Buyer accepted
        </button>,
      )
    if (['approved', 'sent', 'rejected'].includes(q.status) && canEdit)
      actions.push(
        <button key="rev" className="btn-ghost" onClick={() => setModal({ action: 'revise', title: `Create Rev ${q.revision_no + 1}`, confirm: 'Create revision', noteLabel: 'Reason (e.g. buyer asked for GBP 3.95)' })}>
          <GitBranchPlus size={15} /> New revision
        </button>,
      )
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="flex items-start gap-3">
          <Link to="/quotations" className="btn-ghost !px-2.5" aria-label="Back">
            <ArrowLeft size={18} />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-xl font-semibold text-ink-900 sm:text-2xl">{q.quotation_no}</h2>
              <span className="rounded-md bg-ink-700 px-2 py-0.5 text-xs font-semibold text-white">Rev {q.revision_no}</span>
              <QStatusBadge status={q.status} />
              <ValidityBadge q={q} />
            </div>
            <p className="mt-1 text-sm text-text-muted">
              {q.enquiry?.buyer?.legal_name} ·{' '}
              <Link to={`/enquiries/${q.enquiry_id}`} className="font-mono text-ink-700 hover:underline">
                {q.enquiry?.enquiry_no}
              </Link>{' '}
              · {formatDate(q.quote_date)}
              {q.preparer && ` · by ${q.preparer.full_name}`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 md:justify-end">
          <a href={`/quotations/${q.id}/print`} target="_blank" rel="noreferrer" className="btn-ghost">
            <FileDown size={15} /> PDF
          </a>
          {actions}
        </div>
      </div>

      {!q.is_latest && latestRev && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-marigold-300 bg-marigold-100 px-4 py-3 text-sm text-marigold-600">
          This is an older revision (read-only).
          <Link to={`/quotations/${latestRev.id}`} className="font-semibold underline">
            Open latest — Rev {latestRev.revision_no}
          </Link>
        </div>
      )}
      {q.status === 'changes_requested' && q.approval_note && (
        <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-800">
          <b>Changes requested{q.approver ? ` by ${q.approver.full_name}` : ''}:</b> {q.approval_note}
        </div>
      )}
      {q.status === 'pending_approval' && !canApprove && (
        <div className="rounded-xl border border-marigold-300 bg-marigold-100 px-4 py-3 text-sm text-marigold-600">Waiting for approval (approvers are set in Admin → Security & approvals).</div>
      )}
      {q.status === 'accepted' && q.enquiry && q.enquiry.status !== 'won' && canEdit && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span className="flex items-center gap-2">
            <CheckCircle2 size={17} /> Buyer accepted this quotation. Mark enquiry {q.enquiry.enquiry_no} as Won? (Confirming the order also does this.)
          </span>
          <button onClick={markWon} className="btn-primary !bg-emerald-600 !py-2 hover:!bg-emerald-700">
            <Trophy size={15} /> Mark as Won
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          <Card title="Commercial offer">
            <div className="mb-4 rounded-2xl bg-ink-700 p-5 text-white">
              <p className="text-xs text-ink-100/80">Quoted price / pc</p>
              <div className="mt-1 flex flex-wrap items-end gap-x-4 gap-y-1">
                <p className="font-display text-3xl font-semibold text-marigold-300">{money(q.quoted_price, q.currency)}</p>
                {q.total_value != null && (
                  <p className="pb-1 text-sm text-ink-100/90">
                    × {q.quantity?.toLocaleString('en-IN')} pcs = <b className="text-white">{money(q.total_value, q.currency)}</b>
                  </p>
                )}
              </div>
              {q.enquiry?.target_price != null && (
                <p className="mt-1 text-xs text-ink-100/80">Buyer target: {money(q.enquiry.target_price, q.enquiry.currency)}</p>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Info label="Description" value={q.description} wide />
              <Info label="Valid until" value={q.valid_until ? formatDate(q.valid_until) : null} />
              <Info label="Incoterm" value={q.incoterm} />
              <Info label="Payment terms" value={q.payment_terms} />
              <Info label="Delivery / ex-factory date" value={q.delivery_date ? formatDate(q.delivery_date) : null} />
              <Info label="Other commercial terms" value={q.commercial_terms} wide />
            </div>
          </Card>

          <Card title="Cost sheet (internal)" subtitle={`Per piece in ${q.cost_currency}${q.currency !== q.cost_currency ? ` · 1 ${q.currency} = ${q.exchange_rate} ${q.cost_currency}` : ''}`}>
            <div className="overflow-hidden rounded-xl ring-1 ring-linen-200">
              <table className="w-full text-sm">
                <tbody>
                  {COST_HEADS.map((h) => (
                    <tr key={h.key} className="border-b border-linen-200 bg-white last:border-0">
                      <td className="px-4 py-2 text-text-muted">{h.label}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{money(q[h.key])}</td>
                    </tr>
                  ))}
                  <tr className="bg-linen-100 font-medium">
                    <td className="px-4 py-2">Total cost</td>
                    <td className="px-4 py-2 text-right tabular-nums">{money(q.total_cost)}</td>
                  </tr>
                  <tr className="bg-white">
                    <td className="px-4 py-2 text-text-muted">Overhead ({q.overhead_pct}%)</td>
                    <td className="px-4 py-2 text-right tabular-nums">{money(q.overhead_amount)}</td>
                  </tr>
                  <tr className="bg-white">
                    <td className="px-4 py-2 text-text-muted">Margin ({q.margin_pct}%)</td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {money((q.selling_price_cost ?? 0) - (q.total_cost ?? 0) - (q.overhead_amount ?? 0))}
                    </td>
                  </tr>
                  <tr className="bg-linen-100 font-semibold">
                    <td className="px-4 py-2">Selling price ({q.cost_currency})</td>
                    <td className="px-4 py-2 text-right tabular-nums">{money(q.selling_price_cost)}</td>
                  </tr>
                  <tr className="bg-white font-semibold text-ink-800">
                    <td className="px-4 py-2">Calculated price ({q.currency})</td>
                    <td className="px-4 py-2 text-right tabular-nums">{money(q.calculated_price)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            {effMargin != null && q.quoted_price != null && (
              <p className={`mt-3 text-sm ${effMargin < 0 ? 'text-red-700' : 'text-text-muted'}`}>
                At the quoted price of {money(q.quoted_price, q.currency)}, the effective margin is <b>{effMargin.toFixed(1)}%</b>.
              </p>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          {q.status === 'accepted' && <OrdersCard key={q.id} quotationId={q.id} allowCreate />}

          <Card title={`Revisions (${revs.length})`}>
            <ul className="space-y-2">
              {revs
                .slice()
                .reverse()
                .map((r) => (
                  <li key={r.id}>
                    <Link
                      to={`/quotations/${r.id}`}
                      className={`flex items-center gap-3 rounded-xl p-3 ring-1 transition ${r.id === q.id ? 'bg-white ring-ink-300' : 'bg-white/60 ring-linen-200 hover:bg-white'}`}
                    >
                      <span className="rounded-md bg-ink-50 px-2 py-0.5 font-mono text-xs font-semibold text-ink-700">Rev {r.revision_no}</span>
                      <span className="flex-1 text-sm font-medium tabular-nums">{money(r.quoted_price, r.currency)}</span>
                      <span className="text-xs text-text-muted">{qStatusLabel(r.status)}</span>
                    </Link>
                  </li>
                ))}
            </ul>
          </Card>

          <Card title="Approval & history">
            <ol className="relative space-y-4 border-l border-linen-300 pl-5">
              {events.map((e) => (
                <li key={e.id} className="relative">
                  <span className="absolute top-1 -left-[25px] h-2.5 w-2.5 rounded-full bg-ink-500 ring-4 ring-linen-50" />
                  <p className="text-sm text-text-strong">
                    <b>{EVENT_LABEL[e.event] ?? e.event}</b> <span className="text-text-muted">· Rev {e.revision_no}</span>
                  </p>
                  {e.note && <p className="mt-0.5 text-sm text-text-strong">“{e.note}”</p>}
                  <p className="text-xs text-text-muted">
                    {new Date(e.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                    {e.by && ` · ${e.by.full_name}`}
                  </p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      <ActionModal
        key={modal?.action ?? 'none'}
        cfg={modal}
        onClose={() => setModal(null)}
        run={async (note) => {
          if (!modal) return
          if (modal.action === 'revise') {
            const nid = await createRevision(q.id, note)
            notifyQuotesChanged()
            setModal(null)
            navigate(`/quotations/${nid}/edit`)
            return
          }
          await quotationAction(q.id, modal.action, note)
          if (modal.action === 'send') notifyFollowupsChanged()
          notifyQuotesChanged()
          setModal(null)
          show('success', DONE_MSG[modal.action])
          load()
        }}
      />
      <Toast toast={toast} />
    </div>
  )
}

function Info({ label, value, wide }: { label: string; value: ReactNode; wide?: boolean }) {
  return (
    <div className={`rounded-xl bg-white px-4 py-3 ring-1 ring-linen-200 ${wide ? 'sm:col-span-2' : ''}`}>
      <p className="text-xs text-text-muted">{label}</p>
      <div className="mt-1 text-sm whitespace-pre-line text-text-strong">{value || '—'}</div>
    </div>
  )
}

function ActionModal({ cfg, onClose, run }: { cfg: ModalCfg | null; onClose: () => void; run: (note: string) => Promise<void> }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function go() {
    if (cfg?.noteRequired && !note.trim()) return setError(`${cfg.noteLabel} is required.`)
    setBusy(true)
    setError(null)
    try {
      await run(note)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      setBusy(false)
    }
  }

  const tone = cfg?.tone === 'green' ? '!bg-emerald-600 hover:!bg-emerald-700' : cfg?.tone === 'red' ? '!bg-red-600 hover:!bg-red-700' : ''

  return (
    <Modal
      open={!!cfg}
      onClose={onClose}
      title={cfg?.title ?? ''}
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button onClick={go} disabled={busy} className={`btn-primary ${tone}`}>
            {busy && <Spinner />} {cfg?.confirm}
          </button>
        </>
      }
    >
      {cfg?.action === 'send' && (
        <p className="mb-4 text-sm text-text-strong">
          The enquiry moves to <b>Quotation Sent</b> and a follow-up reminder is created for the salesperson in 3 days.
        </p>
      )}
      {cfg?.action === 'revise' && (
        <p className="mb-4 text-sm text-text-strong">
          A new Draft revision is created with the same values. The current revision stays saved for history. The enquiry moves to <b>Negotiation</b> if it was in Quotation Sent.
        </p>
      )}
      {cfg?.noteLabel && (
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-text-strong">
            {cfg.noteLabel} {cfg.noteRequired && <span className="text-red-500">*</span>}
          </span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className="input resize-none" autoFocus />
        </label>
      )}
      <ErrorBox text={error} className="mt-4" />
    </Modal>
  )
}
