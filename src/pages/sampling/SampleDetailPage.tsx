import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  Download,
  Eye,
  FileText,
  Lock,
  MessageSquareText,
  Pencil,
  RotateCcw,
  Send,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { NOTIFICATIONS_REFRESH } from '../../components/NotificationBell'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { MeasurementTable, SampleFlags, SampleStatusBadge } from '../../components/samples/SampleBits'
import Modal from '../../components/ui/Modal'
import { Card, ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatBytes, formatDate, label, todayISO } from '../../lib/enquiries'
import {
  COURIER_SUGGESTIONS,
  DEV_STEPS,
  SAMPLE_EDIT_ROLES,
  SAMPLE_FILE_CATEGORIES,
  SAMPLE_MERCH_ROLES,
  currentRound,
  deleteSampleFile,
  fetchSample,
  fetchSampleEvents,
  fetchSampleFiles,
  guessCategory,
  notifySamplesChanged,
  sampleAction,
  sampleFileUrl,
  uploadSampleFile,
  type Sample,
  type SampleAction,
  type SampleEvent,
  type SampleFile,
  type SampleFileCategory,
  type SampleRound,
} from '../../lib/samples'

const STEP_LABEL: Record<string, string> = Object.fromEntries(DEV_STEPS.map((s) => [s.key, s.label]))
const EVENT_LABEL = (e: SampleEvent) =>
  ({
    requested: 'Sample requested',
    step_done: `${STEP_LABEL[e.note ?? ''] ?? e.note} — done`,
    step_undone: `${STEP_LABEL[e.note ?? ''] ?? e.note} — marked not done`,
    qc_pass: 'Internal QC passed',
    qc_fail: 'Internal QC failed — rework',
    dispatched: 'Dispatched to buyer',
    buyer_approved: 'Buyer approved',
    buyer_rejected: 'Buyer rejected',
    buyer_revise: 'Buyer asked for changes',
    resubmission: 'Revision started (resubmission)',
    cancelled: 'Sample cancelled',
  })[e.event] ?? e.event
const NOTE_IS_STEP = (e: SampleEvent) => e.event === 'step_done' || e.event === 'step_undone'

const fmtTime = (d: string | null) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')

/** PDF workflow: request → development → internal QC → buyer submission → feedback → revision → approval */
const FLOW = ['Request', 'Development', 'Internal QC', 'Buyer submission', 'Feedback', 'Approval']
function flowIndex(s: Sample) {
  const r = currentRound(s)
  switch (s.status) {
    case 'requested':
      return 0
    case 'development':
      return r?.stitching_at ? 2 : 1
    case 'ready':
      return 3
    case 'dispatched':
      return 4
    case 'revision':
      return 4
    default:
      return 6
  }
}

type ModalKind = 'qc' | 'dispatch' | 'feedback' | 'resubmit' | 'cancel' | null

export default function SampleDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { profile } = useAuth()
  const role = profile?.role?.code ?? ''
  const canDev = SAMPLE_EDIT_ROLES.includes(role)
  const canMerch = SAMPLE_MERCH_ROLES.includes(role)
  const { toast, show } = useToast()

  const [s, setS] = useState<Sample | null>(null)
  const [events, setEvents] = useState<SampleEvent[]>([])
  const [files, setFiles] = useState<SampleFile[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [modal, setModal] = useState<ModalKind>(null)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [stepBusy, setStepBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!id) return
    try {
      const x = await fetchSample(id)
      setS(x)
      if (!x) return setErr('Sample not found, or you do not have permission to view it.')
      const [ev, fl] = await Promise.all([fetchSampleEvents(id), fetchSampleFiles(id)])
      setEvents(ev)
      setFiles(fl)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load data')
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
  if (!s)
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-text-muted">{err}</p>
        <Link to="/sampling" className="btn-ghost mt-4">
          <ArrowLeft size={16} /> Sampling
        </Link>
      </div>
    )

  const r = currentRound(s)
  const closed = ['approved', 'rejected', 'cancelled'].includes(s.status)
  const inDev = s.status === 'requested' || s.status === 'development'
  const fi = flowIndex(s)

  async function toggleStep(step: string, done: boolean) {
    setStepBusy(step)
    try {
      await sampleAction(s!.id, 'dev_step', { step, done })
      await load()
      notifySamplesChanged()
    } catch (e) {
      show('error', e instanceof Error ? e.message : 'Could not update')
    } finally {
      setStepBusy(null)
    }
  }

  const afterAction = async (msg: string) => {
    setModal(null)
    show('success', msg)
    await load()
    notifySamplesChanged()
    window.dispatchEvent(new Event(NOTIFICATIONS_REFRESH))
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <Link to="/sampling" className="btn-ghost !px-2.5" aria-label="Back">
            <ArrowLeft size={18} />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-xl font-semibold text-ink-900">{s.sample_no}</h2>
              <span className="rounded-md bg-ink-700 px-2 py-0.5 text-xs font-semibold text-white">{s.stage?.name}</span>
              <span className="rounded-md bg-linen-200 px-2 py-0.5 text-xs font-semibold text-text-strong">Rev {s.revision_no}</span>
              <SampleStatusBadge status={s.status} />
              <SampleFlags s={s} />
            </div>
            <p className="mt-1 text-sm text-text-muted">
              {s.buyer?.legal_name} · {s.order_style?.style_no ? `${s.order_style.style_no} · ` : ''}
              {s.style_ref}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canDev && !closed && (
            <Link to={`/sampling/${s.id}/edit`} className="btn-ghost">
              <Pencil size={15} /> Edit
            </Link>
          )}
          {canMerch && !closed && (
            <button onClick={() => setModal('cancel')} className="btn-ghost !text-red-600">
              <Ban size={15} /> Cancel sample
            </button>
          )}
        </div>
      </div>

      {s.status === 'approved' && (
        <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          <Lock size={18} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">
              Approved by buyer on {formatDate(s.approved_at)} (Rev {s.revision_no}). Specification is locked as the reference for bulk production.
            </p>
            {s.approval_note && <p className="mt-0.5">“{s.approval_note}”</p>}
            <p className="mt-0.5 text-emerald-700">For any change, create a new sample request.</p>
          </div>
        </div>
      )}
      {s.status === 'rejected' && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <p className="font-semibold">Rejected by buyer on {formatDate(r?.result_date ?? null)}.</p>
          {s.approval_note && <p className="mt-0.5">“{s.approval_note}”</p>}
        </div>
      )}

      {/* Workflow stepper */}
      {s.status !== 'cancelled' && (
        <div className="overflow-x-auto rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
          <ol className="flex min-w-[640px] items-center">
            {FLOW.map((l, i) => {
              const done = i < fi || (i === 5 && s.status === 'approved')
              const cur = i === fi
              const bad = i === 5 && s.status === 'rejected'
              return (
                <li key={l} className="flex flex-1 items-center last:flex-none">
                  <div className="flex items-center gap-2">
                    <span
                      className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${
                        bad ? 'bg-red-600 text-white' : done ? 'bg-emerald-600 text-white' : cur ? 'bg-ink-700 text-white ring-4 ring-ink-100' : 'bg-linen-200 text-text-muted'
                      }`}
                    >
                      {bad ? <X size={14} /> : done ? <CheckCircle2 size={14} /> : i + 1}
                    </span>
                    <span className={`text-xs font-medium whitespace-nowrap ${cur ? 'text-ink-800' : done ? 'text-text-strong' : 'text-text-muted'}`}>
                      {l}
                      {i === 4 && s.status === 'revision' && <span className="ml-1 text-orange-700">→ revision</span>}
                    </span>
                  </div>
                  {i < FLOW.length - 1 && <span className={`mx-3 h-px flex-1 ${i < fi ? 'bg-emerald-400' : 'bg-linen-300'}`} />}
                </li>
              )
            })}
          </ol>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          {/* Current round */}
          {r && !closed && (
            <Card title={`Current round · Rev ${s.revision_no}`} subtitle={nextHint(s, r)}>
              <div className="grid gap-5 md:grid-cols-2">
                <div>
                  <p className="mb-2 text-sm font-semibold text-text-strong">Development</p>
                  <ul className="space-y-1.5">
                    {DEV_STEPS.map((st) => {
                      const at = r[st.field]
                      const editable = canDev && inDev
                      return (
                        <li key={st.key}>
                          <button
                            disabled={!editable || stepBusy !== null}
                            onClick={() => toggleStep(st.key, !at)}
                            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm ring-1 transition ${
                              at ? 'bg-emerald-50 ring-emerald-200' : 'bg-white ring-linen-200'
                            } ${editable ? 'hover:ring-ink-300' : 'cursor-default'}`}
                          >
                            {stepBusy === st.key ? (
                              <Spinner className="h-4 w-4 border-ink-200 border-t-ink-600" />
                            ) : at ? (
                              <CheckCircle2 size={17} className="text-emerald-600" />
                            ) : (
                              <Circle size={17} className="text-linen-400" />
                            )}
                            <span className={`flex-1 ${at ? 'font-medium text-text-strong' : 'text-text-strong'}`}>{st.label}</span>
                            {at && <span className="text-[11px] text-text-muted">{fmtTime(at)}</span>}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                  {canDev && inDev && <p className="mt-2 text-xs text-text-muted">Tap a step to mark it done (tap again to undo).</p>}
                </div>

                <div className="space-y-3">
                  <RoundBox icon={<ClipboardCheck size={16} />} title="Internal QC">
                    {r.qc_result ? (
                      <p className={r.qc_result === 'pass' ? 'text-emerald-700' : 'text-red-700'}>
                        <b>{r.qc_result === 'pass' ? 'Passed' : 'Failed'}</b> · {fmtTime(r.qc_at)}
                        {r.qc_comments && <span className="block text-text-strong">“{r.qc_comments}”</span>}
                        {r.qc_result === 'fail' && inDev && <span className="block text-xs text-text-muted">Fix, mark stitching done again, then repeat QC.</span>}
                      </p>
                    ) : (
                      <p className="text-text-muted">Not done yet</p>
                    )}
                    {canDev && inDev && (
                      <button onClick={() => setModal('qc')} disabled={!r.cutting_at || !r.stitching_at} className="btn-primary mt-2 !py-2 text-sm">
                        <ClipboardCheck size={15} /> Record QC
                      </button>
                    )}
                    {canDev && inDev && (!r.cutting_at || !r.stitching_at) && <p className="mt-1 text-xs text-text-muted">Available after cutting and stitching.</p>}
                  </RoundBox>

                  <RoundBox icon={<Truck size={16} />} title="Buyer submission">
                    {r.dispatch_date ? (
                      <p>
                        {r.courier} {r.tracking_no && <span className="font-mono">· {r.tracking_no}</span>}
                        <span className="block text-text-muted">
                          Sent {formatDate(r.dispatch_date)} · feedback due {formatDate(r.feedback_due_date)}
                        </span>
                      </p>
                    ) : (
                      <p className="text-text-muted">{s.status === 'ready' ? 'Ready to dispatch' : 'After internal QC passes'}</p>
                    )}
                    {canMerch && s.status === 'ready' && (
                      <button onClick={() => setModal('dispatch')} className="btn-primary mt-2 !py-2 text-sm">
                        <Send size={15} /> Dispatch to buyer
                      </button>
                    )}
                  </RoundBox>

                  <RoundBox icon={<MessageSquareText size={16} />} title="Buyer feedback">
                    {r.result ? (
                      <p>
                        <b className={r.result === 'revise' ? 'text-orange-700' : ''}>{r.result === 'revise' ? 'Changes requested' : r.result}</b> · {formatDate(r.result_date)}
                        {r.buyer_comments && <span className="block">“{r.buyer_comments}”</span>}
                        {r.fit_corrections && <span className="block text-text-muted">Fit: {r.fit_corrections}</span>}
                      </p>
                    ) : (
                      <p className="text-text-muted">{s.status === 'dispatched' ? 'Waiting for buyer' : '—'}</p>
                    )}
                    {canMerch && s.status === 'dispatched' && (
                      <button onClick={() => setModal('feedback')} className="btn-primary mt-2 !py-2 text-sm">
                        <MessageSquareText size={15} /> Record buyer feedback
                      </button>
                    )}
                    {canMerch && s.status === 'revision' && (
                      <button onClick={() => setModal('resubmit')} className="btn-primary mt-2 !py-2 text-sm">
                        <RotateCcw size={15} /> Start Rev {s.revision_no + 1}
                      </button>
                    )}
                  </RoundBox>
                </div>
              </div>
            </Card>
          )}

          {/* Spec */}
          <Card title={s.status === 'approved' ? 'Approved specification (locked)' : 'Specification'}>
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
              <Info label="Buyer" value={s.buyer?.legal_name} />
              <Info label="Linked to" value={s.order ? <Link className="font-medium text-ink-700 hover:underline" to={`/orders/${s.order.id}`}>{s.order.order_no}</Link> : s.enquiry ? <Link className="font-medium text-ink-700 hover:underline" to={`/enquiries/${s.enquiry.id}`}>{s.enquiry.enquiry_no}</Link> : '—'} />
              <Info label="Style" value={s.order_style ? `${s.order_style.style_no}${s.order_style.description ? ' — ' + s.order_style.description : ''}` : '—'} />
              <Info label="Quantity" value={s.quantity ? `${s.quantity} pcs` : '—'} />
              <Info label="Size / colour" value={s.size_color} />
              <Info label="Required date" value={formatDate(s.required_date)} />
              <Info label="Developer" value={s.developer?.full_name} />
              <Info label="Merchandiser" value={s.merchandiser?.full_name} />
              <Info label="Feedback expected" value={`${s.feedback_days} days after dispatch`} />
            </dl>
            <div className="mt-5">
              <p className="mb-1.5 text-sm font-semibold text-text-strong">Construction details</p>
              {s.construction_details ? (
                <p className="rounded-xl bg-white p-3 text-sm whitespace-pre-line text-text-strong ring-1 ring-linen-200">{s.construction_details}</p>
              ) : (
                <p className="text-sm text-text-muted">—</p>
              )}
            </div>
            <div className="mt-5">
              <p className="mb-1.5 text-sm font-semibold text-text-strong">Measurement chart</p>
              <MeasurementTable m={s.measurements} />
            </div>
          </Card>

          <Card
            title={`Files (${files.length})`}
            subtitle="Tech pack, measurement chart, reference images, sample photos, approval emails, buyer comments"
            action={
              canDev &&
              s.status !== 'cancelled' && (
                <button onClick={() => setUploadOpen(true)} className="btn-ghost !py-2">
                  <Upload size={15} /> Upload
                </button>
              )
            }
          >
            {files.length === 0 ? (
              <p className="text-sm text-text-muted">No files yet.</p>
            ) : (
              <ul className="space-y-2">
                {files.map((f) => (
                  <FileRow key={f.id} f={f} canDelete={canDev && s.status !== 'approved'} onError={(m) => show('error', m)} onDeleted={load} />
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title={`Revision history (${s.rounds.length})`}>
            <ol className="space-y-3">
              {[...s.rounds].reverse().map((x) => (
                <RoundHistory key={x.id} r={x} current={x.revision_no === s.revision_no} />
              ))}
            </ol>
          </Card>

          <Card title="Activity">
            <ol className="relative space-y-4 border-l border-linen-300 pl-5">
              {events.map((e) => (
                <li key={e.id} className="relative">
                  <span className="absolute top-1 -left-[25px] h-2.5 w-2.5 rounded-full bg-ink-500 ring-4 ring-linen-50" />
                  <p className="text-sm font-medium text-text-strong">
                    {EVENT_LABEL(e)} {e.revision_no && <span className="text-xs text-text-muted">· Rev {e.revision_no}</span>}
                  </p>
                  {e.note && !NOTE_IS_STEP(e) && <p className="text-sm text-text-strong">“{e.note}”</p>}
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

      <ActionModal kind={modal} s={s} onClose={() => setModal(null)} onDone={afterAction} />
      <UploadModal
        open={uploadOpen}
        s={s}
        onClose={() => setUploadOpen(false)}
        onDone={async (failed) => {
          setUploadOpen(false)
          show(failed ? 'error' : 'success', failed ? `${failed} file(s) failed to upload` : 'Files uploaded')
          await load()
        }}
      />
      <Toast toast={toast} />
    </div>
  )
}

function nextHint(s: Sample, r: SampleRound) {
  if (s.status === 'requested') return 'Sampling team: start with pattern development.'
  if (s.status === 'development') return r.stitching_at && r.cutting_at ? 'Sampling team: record internal QC.' : 'Sampling team: complete the development steps.'
  if (s.status === 'ready') return 'Merchandiser: dispatch the sample to the buyer.'
  if (s.status === 'dispatched') return 'Merchandiser: record the buyer’s feedback when it arrives.'
  if (s.status === 'revision') return 'Merchandiser: start the next revision so the sampling team can rework.'
  return undefined
}

function Info({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="mt-0.5 font-medium text-text-strong">{value || '—'}</dd>
    </div>
  )
}

function RoundBox({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl bg-white p-3 text-sm ring-1 ring-linen-200">
      <p className="mb-1 flex items-center gap-1.5 font-semibold text-text-strong">
        <span className="text-ink-600">{icon}</span> {title}
      </p>
      {children}
    </div>
  )
}

function RoundHistory({ r, current }: { r: SampleRound; current: boolean }) {
  const result =
    r.result === 'approved'
      ? ['Approved', 'bg-emerald-50 text-emerald-700']
      : r.result === 'rejected'
        ? ['Rejected', 'bg-red-50 text-red-700']
        : r.result === 'revise'
          ? ['Changes requested', 'bg-orange-50 text-orange-700']
          : r.dispatch_date
            ? ['With buyer', 'bg-ink-50 text-ink-700']
            : ['In progress', 'bg-linen-200 text-text-strong']
  return (
    <li className={`rounded-xl bg-white p-3 text-sm ring-1 ${current ? 'ring-ink-200' : 'ring-linen-200'}`}>
      <div className="flex items-center gap-2">
        <span className="font-mono text-xs font-semibold text-ink-800">Rev {r.revision_no}</span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${result[1]}`}>{result[0]}</span>
        {current && <span className="ml-auto text-[11px] text-text-muted">current</span>}
      </div>
      <ul className="mt-1.5 space-y-0.5 text-xs text-text-muted">
        {r.qc_at && <li>QC: {r.qc_result === 'pass' ? 'passed' : 'failed'} {fmtTime(r.qc_at)}</li>}
        {r.dispatch_date && (
          <li>
            Sent {formatDate(r.dispatch_date)} by {r.courier}
            {r.tracking_no && ` (${r.tracking_no})`}
          </li>
        )}
        {r.result_date && <li>Feedback {formatDate(r.result_date)}</li>}
      </ul>
      {r.buyer_comments && <p className="mt-1.5 text-text-strong">“{r.buyer_comments}”</p>}
      {r.fit_corrections && <p className="mt-0.5 text-text-strong">Fit corrections: {r.fit_corrections}</p>}
    </li>
  )
}

/* ---------------- Workflow modals ---------------- */

function ActionModal({ kind, s, onClose, onDone }: { kind: ModalKind; s: Sample; onClose: () => void; onDone: (msg: string) => void }) {
  const [v, setV] = useState<Record<string, string>>({})
  const [evidence, setEvidence] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: string, x: string) => setV((o) => ({ ...o, [k]: x }))

  useEffect(() => {
    if (!kind) return
    setError(null)
    setBusy(false)
    setEvidence([])
    setV(kind === 'dispatch' ? { dispatch_date: todayISO() } : kind === 'feedback' ? { result_date: todayISO(), result: '' } : kind === 'qc' ? { result: '' } : {})
  }, [kind])

  const cfg: Record<Exclude<ModalKind, null>, { title: string; btn: string; action: SampleAction; ok: string }> = {
    qc: { title: 'Internal QC', btn: 'Save QC result', action: 'qc', ok: 'QC recorded' },
    dispatch: { title: 'Dispatch sample to buyer', btn: 'Mark dispatched', action: 'dispatch', ok: 'Sample dispatched' },
    feedback: { title: 'Buyer feedback', btn: 'Save feedback', action: 'feedback', ok: 'Buyer feedback saved' },
    resubmit: { title: `Start revision Rev ${s.revision_no + 1}`, btn: `Start Rev ${s.revision_no + 1}`, action: 'resubmit', ok: `Rev ${s.revision_no + 1} started — developer notified` },
    cancel: { title: 'Cancel sample', btn: 'Cancel sample', action: 'cancel', ok: 'Sample cancelled' },
  }
  const c = kind ? cfg[kind] : null

  async function go() {
    if (!kind || !c) return
    setBusy(true)
    setError(null)
    try {
      await sampleAction(s.id, c.action, v)
      if (kind === 'feedback' && evidence.length) {
        const cat: SampleFileCategory = v.result === 'approved' ? 'approval_evidence' : 'buyer_comments'
        for (const f of evidence) await uploadSampleFile(s.id, s.revision_no, f, cat)
      }
      onDone(c.ok)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      setBusy(false)
    }
  }

  const choice = (k: string, opts: [string, string, string][]) => (
    <div className="flex flex-wrap gap-2">
      {opts.map(([val, l, cls]) => (
        <button key={val} type="button" onClick={() => set(k, val)} className={`rounded-full px-3.5 py-2 text-sm font-medium ring-1 transition ${v[k] === val ? cls : 'bg-white text-text-strong ring-linen-300'}`}>
          {l}
        </button>
      ))}
    </div>
  )

  return (
    <Modal
      open={!!kind}
      onClose={() => !busy && onClose()}
      title={c?.title ?? ''}
      subtitle={`${s.sample_no} · ${s.stage?.name} · Rev ${s.revision_no}`}
      footer={
        <>
          <button onClick={onClose} disabled={busy} className="btn-ghost">
            Close
          </button>
          <button onClick={go} disabled={busy} className={`btn-primary ${kind === 'cancel' ? '!bg-red-600 hover:!bg-red-700' : ''}`}>
            {busy && <Spinner />} {c?.btn}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {kind === 'qc' && (
          <>
            <Field label="QC result" required>
              {choice('result', [
                ['pass', 'Pass', 'bg-emerald-600 text-white ring-emerald-600'],
                ['fail', 'Fail — rework', 'bg-red-600 text-white ring-red-600'],
              ])}
            </Field>
            <Field label="QC comments" required={v.result === 'fail'} hint={v.result === 'fail' ? 'Stitching will be marked not done so the sample can be reworked.' : undefined}>
              <textarea value={v.comments ?? ''} onChange={(e) => set('comments', e.target.value)} rows={3} className="input resize-none" placeholder="e.g. Measurements within tolerance, stitching clean" />
            </Field>
          </>
        )}
        {kind === 'dispatch' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Courier" required>
              <input list="courier-list" value={v.courier ?? ''} onChange={(e) => set('courier', e.target.value)} className="input" placeholder="DHL" />
              <datalist id="courier-list">
                {COURIER_SUGGESTIONS.map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>
            </Field>
            <Field label="Courier reference / AWB no.">
              <input value={v.tracking_no ?? ''} onChange={(e) => set('tracking_no', e.target.value)} className="input" placeholder="e.g. 1234567890" />
            </Field>
            <Field label="Dispatch date" required>
              <input type="date" value={v.dispatch_date ?? ''} onChange={(e) => set('dispatch_date', e.target.value)} className="input" />
            </Field>
            <div className="flex items-end pb-2.5 text-sm text-text-muted">Feedback expected within {s.feedback_days} days — then an overdue alert goes out.</div>
          </div>
        )}
        {kind === 'feedback' && (
          <>
            <Field label="Buyer decision" required>
              {choice('result', [
                ['approved', 'Approved', 'bg-emerald-600 text-white ring-emerald-600'],
                ['revise', 'Changes needed (revision)', 'bg-orange-500 text-white ring-orange-500'],
                ['rejected', 'Rejected', 'bg-red-600 text-white ring-red-600'],
              ])}
            </Field>
            <Field label="Buyer comments" required={v.result === 'rejected'}>
              <textarea value={v.buyer_comments ?? ''} onChange={(e) => set('buyer_comments', e.target.value)} rows={3} className="input resize-none" placeholder="Paste or summarise the buyer’s comments" />
            </Field>
            {v.result !== 'approved' && (
              <Field label="Fit corrections" required={v.result === 'revise'} hint="What the sampling team must change in the next revision">
                <textarea value={v.fit_corrections ?? ''} onChange={(e) => set('fit_corrections', e.target.value)} rows={3} className="input resize-none" placeholder="e.g. Chest −1 cm, sleeve length +1.5 cm, neck rib tighter" />
              </Field>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Feedback / approval date" required>
                <input type="date" value={v.result_date ?? ''} onChange={(e) => set('result_date', e.target.value)} className="input" />
              </Field>
              <Field label={v.result === 'approved' ? 'Approval evidence (email / PDF)' : 'Buyer comment files'}>
                <input type="file" multiple onChange={(e) => setEvidence(Array.from(e.target.files ?? []))} className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-ink-50 file:px-3 file:py-2 file:text-ink-700" />
              </Field>
            </div>
            {v.result === 'approved' && (
              <p className="flex items-start gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                <Lock size={15} className="mt-0.5 shrink-0" /> After approval this sample and its specification are locked as the reference for bulk production.
              </p>
            )}
          </>
        )}
        {kind === 'resubmit' && (
          <>
            <p className="text-sm text-text-strong">
              A new round (Rev {s.revision_no + 1}) starts. The sampling team gets a notification with the buyer’s fit corrections. Rev {s.revision_no} stays in the revision history.
            </p>
            <Field label="Note for sampling team">
              <textarea value={v.note ?? ''} onChange={(e) => set('note', e.target.value)} rows={2} className="input resize-none" placeholder="e.g. Use the new rib from supplier B" />
            </Field>
          </>
        )}
        {kind === 'cancel' && (
          <Field label="Reason" required>
            <textarea value={v.note ?? ''} onChange={(e) => set('note', e.target.value)} rows={2} className="input resize-none" placeholder="e.g. Buyer dropped this style" />
          </Field>
        )}
        <ErrorBox text={error} />
      </div>
    </Modal>
  )
}

function FileRow({ f, canDelete, onDeleted, onError }: { f: SampleFile; canDelete: boolean; onDeleted: () => void; onError: (m: string) => void }) {
  const [busy, setBusy] = useState(false)
  async function open(download: boolean) {
    try {
      window.open(await sampleFileUrl(f, download), '_blank', 'noopener')
    } catch (x) {
      onError(x instanceof Error ? x.message : 'Could not open file')
    }
  }
  async function remove() {
    if (!confirm(`Delete "${f.file_name}"?`)) return
    setBusy(true)
    try {
      await deleteSampleFile(f)
      onDeleted()
    } catch (x) {
      onError(x instanceof Error ? x.message : 'Could not delete')
      setBusy(false)
    }
  }
  return (
    <li className="flex items-center gap-3 rounded-xl bg-white p-3 ring-1 ring-linen-200">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-ink-50 text-ink-600">
        <FileText size={17} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-text-strong">{f.file_name}</p>
        <p className="text-xs text-text-muted">
          {label(SAMPLE_FILE_CATEGORIES, f.category)} {f.revision_no && `· Rev ${f.revision_no}`} · {formatBytes(f.size_bytes)}
        </p>
      </div>
      <button onClick={() => open(false)} className="grid h-8 w-8 place-items-center rounded-lg text-ink-700 hover:bg-ink-50" aria-label="View">
        <Eye size={16} />
      </button>
      <button onClick={() => open(true)} className="grid h-8 w-8 place-items-center rounded-lg text-ink-700 hover:bg-ink-50" aria-label="Download">
        <Download size={16} />
      </button>
      {canDelete && (
        <button onClick={remove} disabled={busy} className="grid h-8 w-8 place-items-center rounded-lg text-red-600 hover:bg-red-50" aria-label="Delete">
          {busy ? <Spinner className="h-4 w-4 border-red-200 border-t-red-600" /> : <Trash2 size={16} />}
        </button>
      )}
    </li>
  )
}

function UploadModal({ open, s, onClose, onDone }: { open: boolean; s: Sample; onClose: () => void; onDone: (failed: number) => void }) {
  const [files, setFiles] = useState<{ key: string; file: File; category: SampleFileCategory }[]>([])
  const [progress, setProgress] = useState<string | null>(null)
  useEffect(() => {
    if (open) setFiles([])
  }, [open])
  async function upload() {
    let failed = 0
    for (let i = 0; i < files.length; i++) {
      setProgress(`Uploading ${i + 1}/${files.length}…`)
      try {
        await uploadSampleFile(s.id, s.revision_no, files[i].file, files[i].category)
      } catch {
        failed++
      }
    }
    setProgress(null)
    onDone(failed)
  }
  return (
    <Modal
      open={open}
      onClose={() => !progress && onClose()}
      title="Upload sample files"
      subtitle={`Saved against Rev ${s.revision_no} · max 20 MB per file`}
      footer={
        <>
          <button onClick={onClose} disabled={!!progress} className="btn-ghost">
            Cancel
          </button>
          <button onClick={upload} disabled={!files.length || !!progress} className="btn-primary">
            {progress ? (
              <>
                <Spinner /> {progress}
              </>
            ) : (
              <>
                <Upload size={15} /> Upload {files.length || ''}
              </>
            )}
          </button>
        </>
      }
    >
      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-linen-300 bg-white px-4 py-8 text-center hover:border-ink-200">
        <Upload size={20} className="text-ink-600" />
        <span className="text-sm font-medium text-text-strong">Click to choose files</span>
        <span className="text-xs text-text-muted">Tech pack, measurement chart, reference images, sample photos, approval emails</span>
        <input
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const list = Array.from(e.target.files ?? [])
            setFiles((f) => [...f, ...list.map((file) => ({ key: crypto.randomUUID(), file, category: guessCategory(file.name) }))])
            e.target.value = ''
          }}
        />
      </label>
      {files.length > 0 && (
        <ul className="mt-3 space-y-2">
          {files.map((q) => (
            <li key={q.key} className="flex items-center gap-2 rounded-xl bg-white p-2.5 ring-1 ring-linen-200">
              <span className="min-w-0 flex-1 truncate text-sm">{q.file.name}</span>
              <select
                value={q.category}
                onChange={(e) => setFiles((f) => f.map((x) => (x.key === q.key ? { ...x, category: e.target.value as SampleFileCategory } : x)))}
                className="input-select !py-1.5 text-sm"
              >
                {SAMPLE_FILE_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <button onClick={() => setFiles((f) => f.filter((x) => x.key !== q.key))} className="p-1 text-red-600" aria-label="Remove">
                <X size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
