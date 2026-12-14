import { motion } from 'framer-motion'
import { AlertCircle, Download, FlaskConical, Plus, RefreshCw, Search, Settings2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { SampleFlags, SampleStatusBadge } from '../../components/samples/SampleBits'
import { ErrorBox, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatDate, todayISO } from '../../lib/enquiries'
import { downloadCSV } from '../../lib/reports'
import {
  DEV_STEPS,
  OPEN_SAMPLE_STATUSES,
  SAMPLES_CHANGED,
  SAMPLE_EDIT_ROLES,
  SAMPLE_STATUSES,
  currentRound,
  fetchSamples,
  fetchStages,
  isLate,
  isOverdue,
  sampleStatusLabel,
  saveStage,
  type Sample,
  type SampleStage,
} from '../../lib/samples'

type Tab = 'tracking' | 'approval' | 'stages'

/** Abhi kis kaam par atka hai (tracking report ke liye) */
function currentStep(s: Sample) {
  const r = currentRound(s)
  if (!r) return '—'
  if (s.status === 'requested') return 'Waiting to start'
  if (s.status === 'development') {
    if (r.qc_result === 'fail' && !r.stitching_at) return 'Rework after QC fail'
    const next = DEV_STEPS.find((d) => !r[d.field])
    return next ? `Next: ${next.label}` : 'Internal QC'
  }
  if (s.status === 'ready') return 'Ready to dispatch'
  if (s.status === 'dispatched') return `With buyer since ${formatDate(r.dispatch_date)}`
  if (s.status === 'revision') return 'Revision to start'
  return sampleStatusLabel(s.status)
}

const daysBetween = (a: string, b: string) => Math.round((new Date(b + 'T00:00:00').getTime() - new Date(a + 'T00:00:00').getTime()) / 86400000)

export default function SamplesPage() {
  const { profile } = useAuth()
  const role = profile?.role?.code ?? ''
  const canEdit = SAMPLE_EDIT_ROLES.includes(role)
  const isAdmin = role === 'super_admin'
  const navigate = useNavigate()
  const [tab, setTab] = useState<Tab>('tracking')
  const [rows, setRows] = useState<Sample[]>([])
  const [stages, setStages] = useState<SampleStage[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('open')
  const [stage, setStage] = useState('')
  const { toast, show } = useToast()

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [s, st] = await Promise.all([fetchSamples(), fetchStages(true)])
      setRows(s)
      setStages(st)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load samples')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    window.addEventListener(SAMPLES_CHANGED, load)
    return () => window.removeEventListener(SAMPLES_CHANGED, load)
  }, [load])

  const counts = useMemo(() => {
    const m: Record<string, number> = {}
    rows.forEach((s) => (m[s.status] = (m[s.status] ?? 0) + 1))
    return m
  }, [rows])
  const open = rows.filter((s) => OPEN_SAMPLE_STATUSES.includes(s.status))
  const overdue = rows.filter(isOverdue)
  const late = rows.filter(isLate)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((s) => {
      if (status === 'open' && !OPEN_SAMPLE_STATUSES.includes(s.status)) return false
      if (status === 'overdue' && !isOverdue(s) && !isLate(s)) return false
      if (!['all', 'open', 'overdue'].includes(status) && s.status !== status) return false
      if (stage && String(s.stage_id) !== stage) return false
      if (!q) return true
      return [s.sample_no, s.style_ref, s.buyer?.legal_name ?? '', s.order?.order_no ?? '', s.enquiry?.enquiry_no ?? '', s.order_style?.style_no ?? '', s.developer?.full_name ?? ''].some((v) =>
        v.toLowerCase().includes(q),
      )
    })
  }, [rows, search, status, stage])

  /* Approval Status report */
  const approval = useMemo(() => {
    const today = todayISO()
    const list = rows.filter((s) => s.status !== 'cancelled' && (!stage || String(s.stage_id) === stage))
    const approved = list.filter((s) => s.status === 'approved')
    const avgRev = approved.length ? approved.reduce((t, s) => t + s.revision_no, 0) / approved.length : 0
    const firstTime = approved.filter((s) => s.revision_no === 1).length
    return {
      list: list.map((s) => {
        const r = currentRound(s)
        return {
          s,
          sent: r?.dispatch_date ?? null,
          due: r?.feedback_due_date ?? null,
          waiting: s.status === 'dispatched' && r?.dispatch_date ? daysBetween(r.dispatch_date, today) : null,
          result: s.status === 'approved' ? 'Approved' : s.status === 'rejected' ? 'Rejected' : s.status === 'revision' ? 'Changes requested' : s.status === 'dispatched' ? 'Pending with buyer' : 'Not sent yet',
          comments: r?.buyer_comments || r?.fit_corrections || '',
        }
      }),
      approved: approved.length,
      pending: list.filter((s) => s.status === 'dispatched').length,
      revision: list.filter((s) => s.status === 'revision').length,
      rejected: list.filter((s) => s.status === 'rejected').length,
      avgRev,
      firstTime,
    }
  }, [rows, stage])

  function exportCSV() {
    const stamp = todayISO()
    if (tab === 'approval')
      return downloadCSV(
        `Sample_Approval_Status_${stamp}.csv`,
        ['Sample No', 'Stage', 'Revision', 'Buyer', 'Order / Enquiry', 'Style', 'Dispatched', 'Courier', 'AWB', 'Feedback due', 'Days with buyer', 'Overdue', 'Approval status', 'Approved on', 'Buyer comments / fit corrections'],
        approval.list.map(({ s, sent, due, waiting, result, comments }) => {
          const r = currentRound(s)
          return [
            s.sample_no,
            s.stage?.name,
            `Rev ${s.revision_no}`,
            s.buyer?.legal_name,
            s.order?.order_no ?? s.enquiry?.enquiry_no,
            s.order_style?.style_no ? `${s.order_style.style_no} ${s.style_ref}` : s.style_ref,
            sent,
            r?.courier,
            r?.tracking_no,
            due,
            waiting,
            isOverdue(s) ? 'Yes' : '',
            result,
            s.approved_at,
            comments,
          ]
        }),
      )
    return downloadCSV(
      `Sample_Tracking_${stamp}.csv`,
      ['Sample No', 'Stage', 'Revision', 'Buyer', 'Order / Enquiry', 'Style', 'Qty', 'Required date', 'Developer', 'Merchandiser', 'Current step', 'Status', 'Late / overdue', 'Requested on'],
      filtered.map((s) => [
        s.sample_no,
        s.stage?.name,
        `Rev ${s.revision_no}`,
        s.buyer?.legal_name,
        s.order?.order_no ?? s.enquiry?.enquiry_no,
        s.order_style?.style_no ? `${s.order_style.style_no} ${s.style_ref}` : s.style_ref,
        s.quantity,
        s.required_date,
        s.developer?.full_name,
        s.merchandiser?.full_name,
        currentStep(s),
        sampleStatusLabel(s.status),
        isOverdue(s) ? 'Buyer approval overdue' : isLate(s) ? 'Past required date' : '',
        s.created_at.slice(0, 10),
      ]),
    )
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Sampling</h2>
          <p className="mt-1 text-sm text-text-muted">
            {open.length} open · {counts.dispatched ?? 0} with buyer · {counts.approved ?? 0} approved
            {overdue.length > 0 && <span className="font-semibold text-red-700"> · {overdue.length} approval overdue</span>}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="btn-ghost" aria-label="Refresh" title="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          {tab !== 'stages' && (
            <button onClick={exportCSV} className="btn-ghost">
              <Download size={16} /> Export CSV
            </button>
          )}
          {canEdit && (
            <Link to="/sampling/new" className="btn-primary">
              <Plus size={17} /> New sample
            </Link>
          )}
        </div>
      </div>

      <div className="flex gap-1 overflow-x-auto border-b border-linen-200">
        {(
          [
            ['tracking', 'Sample Tracking'],
            ['approval', 'Approval Status'],
            ...(isAdmin ? ([['stages', 'Sample stages']] as const) : []),
          ] as const
        ).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`relative shrink-0 px-3 py-2.5 text-sm font-medium ${tab === k ? 'text-ink-800' : 'text-text-muted hover:text-ink-700'}`}>
            {l}
            {tab === k && <motion.span layoutId="smp-tab" className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-ink-600" />}
          </button>
        ))}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={17} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {tab !== 'stages' && (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          {tab === 'tracking' && (
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
              {[
                { value: 'open', label: 'Open', n: open.length },
                { value: 'overdue', label: 'Late / overdue', n: overdue.length + late.length },
                { value: 'all', label: 'All', n: rows.length },
                ...SAMPLE_STATUSES.map((s) => ({ value: s.value, label: s.label, n: counts[s.value] ?? 0 })),
              ].map((s) => (
                <button
                  key={s.value}
                  onClick={() => setStatus(s.value)}
                  className={`relative flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
                    status === s.value ? 'text-white' : 'bg-white text-text-strong ring-1 ring-linen-300 hover:ring-ink-200'
                  }`}
                >
                  {status === s.value && <motion.span layoutId="smp-chip" className="absolute inset-0 rounded-full bg-ink-700" />}
                  <span className="relative">{s.label}</span>
                  <span className={`relative text-xs ${status === s.value ? 'text-ink-100' : s.value === 'overdue' && s.n ? 'font-bold text-red-600' : 'text-text-muted'}`}>{s.n}</span>
                </button>
              ))}
            </div>
          )}
          <select value={stage} onChange={(e) => setStage(e.target.value)} className="input-select lg:ml-auto lg:w-48">
            <option value="">All stages</option>
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-2xl bg-linen-200/60" />
          ))}
        </div>
      ) : tab === 'tracking' ? (
        <section className="rounded-2xl bg-linen-50 ring-1 ring-linen-200">
          <div className="border-b border-linen-200 p-4">
            <div className="flex items-center gap-2 rounded-xl border border-linen-300 bg-white px-3 focus-within:border-ink-500 focus-within:shadow-[0_0_0_4px_rgb(82_96_191/0.12)]">
              <Search size={17} className="text-text-muted" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by sample no, style, buyer, order, enquiry or developer…"
                className="w-full bg-transparent py-2.5 text-sm outline-none placeholder:text-[#b3ad9f]"
              />
            </div>
          </div>
          {filtered.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-ink-50 text-ink-600">
                <FlaskConical size={22} />
              </div>
              <p className="mt-3 text-sm text-text-muted">{rows.length === 0 ? 'No samples yet. Request one from an order, an enquiry, or with "New sample".' : 'No samples match this filter.'}</p>
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs tracking-wide text-text-muted uppercase">
                      <th className="px-5 py-3 font-medium">Sample</th>
                      <th className="px-5 py-3 font-medium">Buyer / style</th>
                      <th className="px-5 py-3 font-medium">Developer</th>
                      <th className="px-5 py-3 font-medium">Required</th>
                      <th className="px-5 py-3 font-medium">Current step</th>
                      <th className="px-5 py-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((s, i) => (
                      <motion.tr
                        key={s.id}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(i, 15) * 0.03 }}
                        onClick={() => navigate(`/sampling/${s.id}`)}
                        className="cursor-pointer border-t border-linen-200 transition-colors hover:bg-white/70"
                      >
                        <td className="px-5 py-3">
                          <p className="font-mono text-[13px] font-semibold whitespace-nowrap text-ink-800">{s.sample_no}</p>
                          <p className="text-xs text-text-muted">
                            {s.stage?.name} · Rev {s.revision_no}
                          </p>
                        </td>
                        <td className="max-w-[260px] px-5 py-3">
                          <p className="font-medium text-text-strong">{s.buyer?.legal_name}</p>
                          <p className="truncate text-xs text-text-muted">
                            {s.order?.order_no ?? s.enquiry?.enquiry_no ?? ''} {s.order_style?.style_no ? `· ${s.order_style.style_no}` : ''} · {s.style_ref}
                          </p>
                        </td>
                        <td className="px-5 py-3 text-text-strong">{s.developer?.full_name ?? '—'}</td>
                        <td className="px-5 py-3 whitespace-nowrap text-text-muted">{formatDate(s.required_date)}</td>
                        <td className="px-5 py-3 text-text-strong">{currentStep(s)}</td>
                        <td className="px-5 py-3">
                          <div className="flex flex-col items-start gap-1">
                            <SampleStatusBadge status={s.status} />
                            <SampleFlags s={s} />
                          </div>
                        </td>
                      </motion.tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="divide-y divide-linen-200 lg:hidden">
                {filtered.map((s) => (
                  <li key={s.id}>
                    <Link to={`/sampling/${s.id}`} className="block space-y-1.5 p-4 hover:bg-white/70">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[13px] font-semibold text-ink-800">{s.sample_no}</span>
                        <SampleStatusBadge status={s.status} />
                      </div>
                      <p className="text-sm font-medium text-text-strong">
                        {s.stage?.name} · Rev {s.revision_no} · {s.buyer?.legal_name}
                      </p>
                      <p className="truncate text-sm text-text-muted">{s.style_ref}</p>
                      <p className="text-xs text-text-muted">
                        {currentStep(s)} · need by {formatDate(s.required_date)}
                      </p>
                      <SampleFlags s={s} />
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      ) : tab === 'approval' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              ['Approved', approval.approved, 'text-emerald-700'],
              ['Pending with buyer', approval.pending, 'text-ink-700'],
              ['Approval overdue', overdue.filter((s) => !stage || String(s.stage_id) === stage).length, 'text-red-700'],
              ['Changes requested', approval.revision, 'text-orange-700'],
              ['Rejected', approval.rejected, 'text-red-700'],
              ['Avg revisions to approve', approval.approved ? approval.avgRev.toFixed(1) : '—', 'text-text-strong'],
            ].map(([l, n, cls]) => (
              <div key={l as string} className="rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
                <p className={`font-display text-2xl font-semibold ${cls}`}>{n}</p>
                <p className="mt-0.5 text-xs text-text-muted">{l}</p>
              </div>
            ))}
          </div>
          {approval.approved > 0 && (
            <p className="text-sm text-text-muted">
              First-time approval: <b className="text-text-strong">{Math.round((approval.firstTime / approval.approved) * 100)}%</b> ({approval.firstTime} of {approval.approved} approved at Rev 1)
            </p>
          )}
          <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr className="text-left text-xs tracking-wide text-text-muted uppercase">
                  <th className="px-4 py-3 font-medium">Sample</th>
                  <th className="px-4 py-3 font-medium">Buyer / style</th>
                  <th className="px-4 py-3 font-medium">Dispatched</th>
                  <th className="px-4 py-3 font-medium">Feedback due</th>
                  <th className="px-4 py-3 text-right font-medium">Days with buyer</th>
                  <th className="px-4 py-3 font-medium">Approval status</th>
                  <th className="px-4 py-3 font-medium">Buyer comments</th>
                </tr>
              </thead>
              <tbody>
                {approval.list.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-text-muted">
                      No samples yet.
                    </td>
                  </tr>
                ) : (
                  approval.list.map(({ s, sent, due, waiting, result, comments }) => (
                    <tr key={s.id} onClick={() => navigate(`/sampling/${s.id}`)} className="cursor-pointer border-t border-linen-200 hover:bg-white/70">
                      <td className="px-4 py-3">
                        <p className="font-mono text-[13px] font-semibold whitespace-nowrap text-ink-800">{s.sample_no}</p>
                        <p className="text-xs text-text-muted">
                          {s.stage?.name} · Rev {s.revision_no}
                        </p>
                      </td>
                      <td className="max-w-[220px] px-4 py-3">
                        <p className="font-medium text-text-strong">{s.buyer?.legal_name}</p>
                        <p className="truncate text-xs text-text-muted">{s.style_ref}</p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-text-muted">{formatDate(sent)}</td>
                      <td className={`px-4 py-3 whitespace-nowrap ${isOverdue(s) ? 'font-semibold text-red-700' : 'text-text-muted'}`}>{formatDate(due)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{waiting ?? '—'}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                            result === 'Approved'
                              ? 'bg-emerald-50 text-emerald-700'
                              : result === 'Rejected'
                                ? 'bg-red-50 text-red-700'
                                : result === 'Changes requested'
                                  ? 'bg-orange-50 text-orange-700'
                                  : result === 'Pending with buyer'
                                    ? isOverdue(s)
                                      ? 'bg-red-50 text-red-700'
                                      : 'bg-ink-50 text-ink-700'
                                    : 'bg-linen-200 text-text-muted'
                          }`}
                        >
                          {isOverdue(s) ? 'Overdue' : result}
                        </span>
                        {s.approved_at && <p className="mt-1 text-[11px] text-text-muted">{formatDate(s.approved_at)}</p>}
                      </td>
                      <td className="max-w-[240px] truncate px-4 py-3 text-text-muted">{comments || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        </div>
      ) : (
        <StagesEditor stages={stages} onSaved={(m) => (show('success', m), load())} onError={(m) => show('error', m)} />
      )}
      <Toast toast={toast} />
    </div>
  )
}

/* ---------------- Super Admin: configurable stages ---------------- */

function StagesEditor({ stages, onSaved, onError }: { stages: SampleStage[]; onSaved: (m: string) => void; onError: (m: string) => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  async function add() {
    if (!name.trim()) return setErr('Enter the stage name')
    setErr(null)
    setBusy('new')
    try {
      await saveStage({ name, sort_order: Math.max(0, ...stages.map((s) => s.sort_order)) + 1 })
      setName('')
      onSaved('Stage added')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(null)
    }
  }
  async function toggle(s: SampleStage) {
    setBusy(String(s.id))
    try {
      await saveStage({ ...s, is_active: !s.is_active })
      onSaved(s.is_active ? `${s.name} hidden from new requests` : `${s.name} active`)
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="max-w-2xl rounded-2xl bg-linen-50 p-5 ring-1 ring-linen-200">
      <div className="mb-4 flex items-start gap-3">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-ink-50 text-ink-600">
          <Settings2 size={18} />
        </span>
        <div>
          <p className="font-semibold text-text-strong">Sample stages</p>
          <p className="text-sm text-text-muted">Proto, Fit, Size Set, PP, TOP are built in. Add buyer-specific stages here (e.g. Photo sample, Wash test, GPT).</p>
        </div>
      </div>
      <ul className="space-y-2">
        {stages.map((s) => (
          <li key={s.id} className="flex items-center gap-3 rounded-xl bg-white px-3 py-2.5 ring-1 ring-linen-200">
            <span className={`flex-1 text-sm font-medium ${s.is_active ? 'text-text-strong' : 'text-text-muted line-through'}`}>{s.name}</span>
            <button onClick={() => toggle(s)} disabled={busy !== null} className="btn-ghost !py-1.5 text-xs">
              {busy === String(s.id) ? <Spinner className="h-3.5 w-3.5 border-ink-200 border-t-ink-600" /> : s.is_active ? 'Hide' : 'Activate'}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} className="input" placeholder="New stage name, e.g. Photo sample" />
        <button onClick={add} disabled={busy !== null} className="btn-primary shrink-0">
          {busy === 'new' ? <Spinner /> : <Plus size={16} />} Add
        </button>
      </div>
      <ErrorBox text={err} className="mt-3" />
    </section>
  )
}
