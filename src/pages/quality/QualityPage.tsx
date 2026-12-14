import { AlertCircle, CheckCircle2, Download, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Empty, Pill, Tabs, Th } from '../../components/purchase/Bits'
import Modal from '../../components/ui/Modal'
import { ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatDate, todayISO } from '../../lib/enquiries'
import { fetchLines, fetchProdStyles, nf, type Line, type ProdStyle } from '../../lib/production'
import {
  CAPA_ROLES,
  CAPA_STATUSES,
  DEFECT_CATS,
  INSP_TYPES,
  QC_CHANGED,
  QC_ENTRY_ROLES,
  QC_MANAGER_ROLES,
  RESULTS,
  SEVERITY,
  fetchAqlPlans,
  fetchCapas,
  fetchDefects,
  fetchInspections,
  saveAqlPlan,
  saveCapa,
  saveDefect,
  typeLabel,
  type AqlPlan,
  type AqlRow,
  type Capa,
  type Defect,
  type Inspection,
} from '../../lib/quality'
import { downloadCSV } from '../../lib/reports'
import { supabase } from '../../lib/supabase'

type Tab = 'inspections' | 'concessions' | 'capa' | 'analysis' | 'masters'

/** PDF Page 8 — Module 12: QA/QC Management */
export default function QualityPage() {
  const { profile, rights } = useAuth()
  const role = profile?.role?.code ?? ''
  const canEntry = QC_ENTRY_ROLES.includes(role)
  const isQcMgr = QC_MANAGER_ROLES.includes(role)
  const canConcede = rights.includes('qc_concession') || role === 'super_admin'
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'inspections'
  const { toast, show } = useToast()
  const [insps, setInsps] = useState<Inspection[]>([])
  const [capas, setCapas] = useState<Capa[]>([])
  const [styles, setStyles] = useState<ProdStyle[]>([])
  const [lines, setLines] = useState<Line[]>([])
  const [defects, setDefects] = useState<Defect[]>([])
  const [plans, setPlans] = useState<AqlPlan[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [typeF, setTypeF] = useState('')
  const [resF, setResF] = useState('')
  const [q, setQ] = useState('')
  const [newOpen, setNewOpen] = useState(false)
  const [capaEdit, setCapaEdit] = useState<Capa | 'new' | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [i, c, s, l, d, p] = await Promise.all([fetchInspections(), fetchCapas(), fetchProdStyles(), fetchLines(), fetchDefects(), fetchAqlPlans()])
      setInsps(i)
      setCapas(c)
      setStyles(s)
      setLines(l)
      setDefects(d)
      setPlans(p)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load')
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    load()
    window.addEventListener(QC_CHANGED, load)
    return () => window.removeEventListener(QC_CHANGED, load)
  }, [load])

  const sm = useMemo(() => new Map(styles.map((s) => [s.order_style_id, s])), [styles])
  const t = q.trim().toLowerCase()
  const list = insps.filter(
    (i) =>
      (!typeF || i.insp_type === typeF) &&
      (!resF || (resF === 'draft' ? i.status === 'draft' : i.result === resF)) &&
      (!t || [i.inspection_no, sm.get(i.order_style_id ?? '')?.order_no, sm.get(i.order_style_id ?? '')?.style_no, i.item?.name, i.vendor?.name, i.batch?.roll_no, i.batch?.lot_no].some((x) => (x ?? '').toLowerCase().includes(t))),
  )
  const pendingConc = insps.filter((i) => i.concession_status === 'pending')
  const openCapa = capas.filter((c) => ['open', 'in_progress'].includes(c.status))
  const overdueCapa = openCapa.filter((c) => c.due_date && c.due_date < todayISO())
  const done = insps.filter((i) => i.status === 'submitted')
  const passRate = done.length ? Math.round((done.filter((i) => i.result === 'pass').length / done.length) * 100) : null

  const tabs: [Tab, string][] = [
    ['inspections', `Inspections (${insps.length})`],
    ['concessions', `Concessions${pendingConc.length ? ` (${pendingConc.length})` : ''}`],
    ['capa', `CAPA${openCapa.length ? ` (${openCapa.length} open)` : ''}`],
    ['analysis', 'Defect analysis'],
    ['masters', 'Defect master & AQL'],
  ]

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Quality (QA/QC)</h2>
          <p className="mt-1 text-sm text-text-muted">
            Fabric → trims → cutting → inline → end-line → finishing → final AQL · {passRate != null ? `${passRate}% pass rate` : 'no inspections yet'} ·{' '}
            <span className={overdueCapa.length ? 'font-semibold text-red-700' : ''}>{overdueCapa.length} CAPA overdue</span>
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="btn-ghost" aria-label="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          {tab === 'inspections' && (
            <button
              onClick={() =>
                downloadCSV(
                  `QC_Inspections_${todayISO()}.csv`,
                  ['No', 'Date', 'Type', 'Order', 'Style', 'Colour', 'Material / roll', 'Vendor', 'Line', 'Lot', 'Sample', 'Critical', 'Major', 'Minor', 'Result', 'Disposition', 'Concession', 'Inspector'],
                  list.map((i) => {
                    const s = sm.get(i.order_style_id ?? '')
                    const c = (v: string) => i.defects.filter((d) => d.severity === v).reduce((a, d) => a + d.qty, 0)
                    return [i.inspection_no, i.insp_date, typeLabel(i.insp_type), s?.order_no, s?.style_no, i.color, [i.item?.name, i.batch?.roll_no, i.batch?.lot_no].filter(Boolean).join(' '), i.vendor?.name, i.line?.name, i.lot_qty, i.sample_size, c('critical'), c('major'), c('minor'), i.result ?? 'draft', i.disposition, i.concession_status, i.inspector?.full_name]
                  }),
                )
              }
              className="btn-ghost"
            >
              <Download size={16} /> Export CSV
            </button>
          )}
          {canEntry && tab === 'inspections' && (
            <button onClick={() => setNewOpen(true)} className="btn-primary">
              <Plus size={16} /> New inspection
            </button>
          )}
          {CAPA_ROLES.includes(role) && tab === 'capa' && (
            <button onClick={() => setCapaEdit('new')} className="btn-primary">
              <Plus size={16} /> New CAPA
            </button>
          )}
        </div>
      </div>

      <Tabs tabs={tabs} value={tab} onChange={(x) => setParams({ tab: x }, { replace: true })} />
      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={17} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {loading ? (
        <div className="h-40 animate-pulse rounded-xl bg-linen-200/60" />
      ) : (
        <>
          {tab === 'inspections' && (
            <>
              <div className="flex flex-wrap gap-2">
                <div className="flex items-center gap-2 rounded-xl border border-linen-300 bg-white px-3 sm:w-72">
                  <Search size={16} className="text-text-muted" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="No, order, style, roll, vendor…" className="w-full bg-transparent py-2 text-sm outline-none" />
                </div>
                <select value={typeF} onChange={(e) => setTypeF(e.target.value)} className="input-select">
                  <option value="">All checkpoints</option>
                  {INSP_TYPES.map((x) => (
                    <option key={x.value} value={x.value}>
                      {x.label}
                    </option>
                  ))}
                </select>
                <select value={resF} onChange={(e) => setResF(e.target.value)} className="input-select">
                  <option value="">All results</option>
                  <option value="draft">Draft</option>
                  {RESULTS.map((x) => (
                    <option key={x.value} value={x.value}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </div>
              <InspTable list={list} sm={sm} onOpen={(id) => navigate(`/quality/${id}`)} />
            </>
          )}

          {tab === 'concessions' && (
            <>
              <p className="text-sm text-text-muted">A failed lot accepted only with approval (Admin → Security & approvals → QC concession). {canConcede ? 'Open one to approve or reject.' : ''}</p>
              <InspTable list={insps.filter((i) => i.concession_status)} sm={sm} onOpen={(id) => navigate(`/quality/${id}`)} />
            </>
          )}

          {tab === 'capa' && (
            <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
              {capas.length === 0 ? (
                <Empty text="No CAPA yet. Raise one from a failed inspection or with “New CAPA”." />
              ) : (
                <table className="w-full min-w-[960px] text-sm">
                  <thead>
                    <tr>
                      <Th>CAPA</Th>
                      <Th>Problem · root cause</Th>
                      <Th>Corrective · preventive</Th>
                      <Th>Owner</Th>
                      <Th>Due</Th>
                      <Th>Status</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {capas.map((c) => {
                      const od = ['open', 'in_progress'].includes(c.status) && c.due_date && c.due_date < todayISO()
                      return (
                        <tr key={c.id} onClick={() => CAPA_ROLES.includes(role) && setCapaEdit(c)} className="cursor-pointer border-t border-linen-200 hover:bg-white/70">
                          <td className="px-3 py-2.5">
                            <p className="font-mono text-[13px] font-semibold">{c.capa_no}</p>
                            <p className="text-xs text-text-muted">{c.inspection?.inspection_no ?? formatDate(c.created_at)}</p>
                          </td>
                          <td className="max-w-[260px] px-3 py-2.5">
                            <p>{c.problem}</p>
                            {c.root_cause && <p className="text-xs text-text-muted">Root cause: {c.root_cause}</p>}
                          </td>
                          <td className="max-w-[260px] px-3 py-2.5 text-xs">
                            {c.corrective_action ?? '—'}
                            {c.preventive_action && <span className="block text-text-muted">Prevent: {c.preventive_action}</span>}
                          </td>
                          <td className="px-3 py-2.5">{c.owner?.full_name ?? '—'}</td>
                          <td className={`px-3 py-2.5 text-xs ${od ? 'font-semibold text-red-700' : ''}`}>
                            {formatDate(c.due_date)}
                            {od && ' · overdue'}
                          </td>
                          <td className="px-3 py-2.5">
                            <Pill list={CAPA_STATUSES} value={c.status} />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {tab === 'analysis' && <Analysis insps={done} sm={sm} lines={lines} />}

          {tab === 'masters' && <Masters defects={defects} plans={plans} canEdit={isQcMgr} onSaved={(m) => (show('success', m), load())} />}
        </>
      )}

      <NewInspModal open={newOpen} onClose={() => setNewOpen(false)} onGo={(type) => navigate(`/quality/new?type=${type}`)} />
      <CapaModal value={capaEdit} insps={insps} onClose={() => setCapaEdit(null)} onSaved={(m) => (setCapaEdit(null), show('success', m), load())} />
      <Toast toast={toast} />
    </div>
  )
}

function InspTable({ list, sm, onOpen }: { list: Inspection[]; sm: Map<string, ProdStyle>; onOpen: (id: string) => void }) {
  return (
    <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
      {list.length === 0 ? (
        <Empty text="Nothing here." />
      ) : (
        <table className="w-full min-w-[1000px] text-sm">
          <thead>
            <tr>
              <Th>Inspection</Th>
              <Th>Checkpoint</Th>
              <Th>Order · style / material</Th>
              <Th right>Lot · sample</Th>
              <Th right>Cr · Mj · Mn</Th>
              <Th>Result</Th>
              <Th>Disposition</Th>
            </tr>
          </thead>
          <tbody>
            {list.map((i) => {
              const s = sm.get(i.order_style_id ?? '')
              const c = (v: string) => i.defects.filter((d) => d.severity === v).reduce((a, d) => a + d.qty, 0)
              return (
                <tr key={i.id} onClick={() => onOpen(i.id)} className="cursor-pointer border-t border-linen-200 hover:bg-white/70">
                  <td className="px-3 py-2.5">
                    <p className="font-mono text-[13px] font-semibold text-ink-800">{i.inspection_no}</p>
                    <p className="text-xs text-text-muted">
                      {formatDate(i.insp_date)} · {i.inspector?.full_name}
                    </p>
                  </td>
                  <td className="px-3 py-2.5">{typeLabel(i.insp_type)}</td>
                  <td className="px-3 py-2.5">
                    {s ? (
                      <p className="font-mono text-[13px]">
                        {s.order_no} · {s.style_no} {i.color && <span className="font-sans">· {i.color}</span>}
                      </p>
                    ) : null}
                    {(i.item || i.batch) && (
                      <p className="text-xs text-text-muted">
                        {i.item?.name} {i.batch?.roll_no && `· ${i.batch.roll_no}`} {i.batch?.lot_no && `· lot ${i.batch.lot_no}`} {i.vendor?.name && `· ${i.vendor.name}`}
                      </p>
                    )}
                    {(i.line || i.cut) && (
                      <p className="text-xs text-text-muted">
                        {i.line?.name} {i.cut?.cut_no} {i.operator_name && `· ${i.operator_name}`}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {nf(i.lot_qty)} · {nf(i.sample_size)}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    <span className={c('critical') ? 'font-bold text-red-700' : ''}>{c('critical')}</span> · {c('major')} · {c('minor')}
                  </td>
                  <td className="px-3 py-2.5">{i.status === 'draft' ? <span className="rounded-full bg-linen-200 px-2.5 py-1 text-xs">Draft</span> : <Pill list={RESULTS} value={i.result ?? ''} />}</td>
                  <td className="px-3 py-2.5 text-xs capitalize">
                    {i.disposition ?? '—'}
                    {i.concession_status && <span className={`ml-1 rounded-full px-2 py-0.5 ${i.concession_status === 'pending' ? 'bg-marigold-100 text-marigold-600' : i.concession_status === 'approved' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{i.concession_status}</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}

function NewInspModal({ open, onClose, onGo }: { open: boolean; onClose: () => void; onGo: (t: string) => void }) {
  if (!open) return null
  return (
    <Modal open onClose={onClose} title="New inspection" subtitle="Pick the QC checkpoint">
      <div className="grid gap-2 sm:grid-cols-2">
        {INSP_TYPES.map((t) => (
          <button key={t.value} onClick={() => onGo(t.value)} className="rounded-xl bg-white p-3 text-left ring-1 ring-linen-200 hover:ring-ink-300">
            <p className="font-medium text-text-strong">{t.label}</p>
            <p className="text-xs text-text-muted">{t.hint}</p>
          </button>
        ))}
      </div>
    </Modal>
  )
}

/* ---------------- Defect analysis ---------------- */
function Analysis({ insps, sm, lines }: { insps: Inspection[]; sm: Map<string, ProdStyle>; lines: Line[] }) {
  const [typeF, setTypeF] = useState('')
  const xs = insps.filter((i) => !typeF || i.insp_type === typeF)
  const group = (key: (i: Inspection) => string | null | undefined) => {
    const m = new Map<string, { insp: number; fail: number; checked: number; defects: number }>()
    xs.forEach((i) => {
      const k = key(i)
      if (!k) return
      const x = m.get(k) ?? { insp: 0, fail: 0, checked: 0, defects: 0 }
      x.insp++
      if (i.result === 'fail') x.fail++
      x.checked += Number(i.inspected_qty) || 0
      x.defects += i.defects.reduce((a, d) => a + d.qty, 0)
      m.set(k, x)
    })
    return [...m.entries()].sort((a, b) => b[1].defects - a[1].defects)
  }
  const byDefect = useMemo(() => {
    const m = new Map<string, { qty: number; sev: string }>()
    xs.forEach((i) => i.defects.forEach((d) => m.set(d.defect_name, { qty: (m.get(d.defect_name)?.qty ?? 0) + d.qty, sev: d.severity })))
    return [...m.entries()].sort((a, b) => b[1].qty - a[1].qty)
  }, [xs])
  const totalDef = byDefect.reduce((a, [, v]) => a + v.qty, 0)
  const byMonth = group((i) => i.insp_date.slice(0, 7))
  const blocks: [string, [string, { insp: number; fail: number; checked: number; defects: number }][]][] = [
    ['By style', group((i) => (i.order_style_id ? `${sm.get(i.order_style_id)?.style_no ?? ''} · ${sm.get(i.order_style_id)?.order_no ?? ''}` : null))],
    ['By supplier (fabric / trims)', group((i) => i.vendor?.name)],
    ['By line', group((i) => (i.line_id ? lines.find((l) => l.id === i.line_id)?.name : null))],
    ['By operator', group((i) => i.operator_name)],
    ['By checkpoint', group((i) => typeLabel(i.insp_type))],
  ]
  return (
    <div className="space-y-4">
      <select value={typeF} onChange={(e) => setTypeF(e.target.value)} className="input-select">
        <option value="">All checkpoints</option>
        {INSP_TYPES.map((x) => (
          <option key={x.value} value={x.value}>
            {x.label}
          </option>
        ))}
      </select>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
          <p className="mb-3 text-sm font-semibold">Top defects (Pareto)</p>
          {byDefect.length === 0 && <p className="text-sm text-text-muted">No defects recorded.</p>}
          <ul className="space-y-2">
            {byDefect.slice(0, 12).map(([name, v]) => (
              <li key={name} className="text-sm">
                <div className="flex justify-between">
                  <span>
                    {name} <span className={`ml-1 rounded px-1.5 text-[10px] ${SEVERITY.find((s) => s.value === v.sev)?.cls}`}>{v.sev}</span>
                  </span>
                  <span className="tabular-nums">
                    {v.qty} · {Math.round((v.qty / totalDef) * 100)}%
                  </span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-linen-200">
                  <div className="h-full rounded-full bg-ink-500" style={{ width: `${(v.qty / byDefect[0][1].qty) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
          <p className="mb-3 text-sm font-semibold">Defect trend by month</p>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-text-muted">
                <th className="text-left font-medium">Month</th>
                <th className="text-right font-medium">Inspections</th>
                <th className="text-right font-medium">Failed</th>
                <th className="text-right font-medium">Defects</th>
                <th className="text-right font-medium">DHU %</th>
              </tr>
            </thead>
            <tbody>
              {byMonth
                .sort((a, b) => b[0].localeCompare(a[0]))
                .map(([k, v]) => (
                  <tr key={k} className="border-t border-linen-200">
                    <td className="py-1.5">{k}</td>
                    <td className="py-1.5 text-right tabular-nums">{v.insp}</td>
                    <td className="py-1.5 text-right tabular-nums text-red-700">{v.fail}</td>
                    <td className="py-1.5 text-right tabular-nums">{v.defects}</td>
                    <td className="py-1.5 text-right tabular-nums">{v.checked ? ((v.defects / v.checked) * 100).toFixed(1) : '—'}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-text-muted">DHU = defects per hundred units checked</p>
        </div>
        {blocks.map(([title, rows]) => (
          <div key={title} className="rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
            <p className="mb-3 text-sm font-semibold">{title}</p>
            {rows.length === 0 ? (
              <p className="text-sm text-text-muted">No data.</p>
            ) : (
              <table className="w-full text-sm">
                <tbody>
                  {rows.slice(0, 10).map(([k, v]) => (
                    <tr key={k} className="border-t border-linen-200">
                      <td className="py-1.5">{k}</td>
                      <td className="py-1.5 text-right text-xs text-text-muted tabular-nums">{v.insp} insp.</td>
                      <td className="py-1.5 text-right text-xs text-red-700 tabular-nums">{v.fail} failed</td>
                      <td className="py-1.5 text-right font-semibold tabular-nums">{v.defects} defects</td>
                      <td className="py-1.5 text-right text-xs tabular-nums">{v.checked ? `${((v.defects / v.checked) * 100).toFixed(1)} DHU` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

/* ---------------- CAPA modal ---------------- */
function CapaModal({ value, insps, onClose, onSaved }: { value: Capa | 'new' | null; insps: Inspection[]; onClose: () => void; onSaved: (m: string) => void }) {
  const c = value && value !== 'new' ? value : null
  const [f, setF] = useState({ inspection_id: '', problem: '', root_cause: '', corrective_action: '', preventive_action: '', owner_id: '', due_date: '', status: 'open' })
  const [people, setPeople] = useState<{ id: string; full_name: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!value) return
    setErr(null)
    supabase
      .from('profiles')
      .select('id, full_name')
      .eq('is_active', true)
      .order('full_name')
      .then(({ data }) => setPeople(data ?? []))
    setF(
      c
        ? { inspection_id: c.inspection_id ?? '', problem: c.problem, root_cause: c.root_cause ?? '', corrective_action: c.corrective_action ?? '', preventive_action: c.preventive_action ?? '', owner_id: c.owner_id ?? '', due_date: c.due_date ?? '', status: c.status }
        : { inspection_id: '', problem: '', root_cause: '', corrective_action: '', preventive_action: '', owner_id: '', due_date: '', status: 'open' },
    )
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!value) return null
  return (
    <Modal
      open
      size="lg"
      onClose={() => !busy && onClose()}
      title={c ? c.capa_no : 'New CAPA'}
      subtitle="Corrective and Preventive Action — owner and due date"
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button
            onClick={async () => {
              setBusy(true)
              setErr(null)
              try {
                await saveCapa({ id: c?.id, ...f })
                onSaved('CAPA saved')
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Could not save')
              } finally {
                setBusy(false)
              }
            }}
            disabled={busy}
            className="btn-primary"
          >
            {busy && <Spinner />} Save
          </button>
        </>
      }
    >
      <CapaForm f={f} setF={(x) => setF(x as typeof f)} insps={insps} people={people} />
      <ErrorBox text={err} className="mt-3" />
    </Modal>
  )
}

export function CapaForm({ f, setF, insps, people }: { f: Record<string, string>; setF: (f: Record<string, string>) => void; insps: Inspection[]; people: { id: string; full_name: string }[] }) {
  const set = (k: string, v: string) => setF({ ...f, [k]: v })
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Inspection (optional)">
        <select value={f.inspection_id} onChange={(e) => set('inspection_id', e.target.value)} className="input-select w-full">
          <option value="">—</option>
          {insps
            .filter((i) => i.status === 'submitted')
            .map((i) => (
              <option key={i.id} value={i.id}>
                {i.inspection_no} · {typeLabel(i.insp_type)} · {i.result}
              </option>
            ))}
        </select>
      </Field>
      <Field label="Status">
        <select value={f.status} onChange={(e) => set('status', e.target.value)} className="input-select w-full">
          {CAPA_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Problem" required className="sm:col-span-2">
        <textarea rows={2} value={f.problem} onChange={(e) => set('problem', e.target.value)} className="input" placeholder="e.g. Skip stitch on collar in 8% of pieces on Line 1" />
      </Field>
      <Field label="Root cause" className="sm:col-span-2">
        <input value={f.root_cause} onChange={(e) => set('root_cause', e.target.value)} className="input" placeholder="e.g. Needle size wrong for 3-layer collar" />
      </Field>
      <Field label="Corrective action">
        <textarea rows={2} value={f.corrective_action} onChange={(e) => set('corrective_action', e.target.value)} className="input" placeholder="Fix now" />
      </Field>
      <Field label="Preventive action">
        <textarea rows={2} value={f.preventive_action} onChange={(e) => set('preventive_action', e.target.value)} className="input" placeholder="Stop it happening again" />
      </Field>
      <Field label="Owner">
        <select value={f.owner_id} onChange={(e) => set('owner_id', e.target.value)} className="input-select w-full">
          <option value="">—</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.full_name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Due date">
        <input type="date" value={f.due_date} onChange={(e) => set('due_date', e.target.value)} className="input" />
      </Field>
    </div>
  )
}

/* ---------------- Masters: defects + AQL plans ---------------- */
function Masters({ defects, plans, canEdit, onSaved }: { defects: Defect[]; plans: AqlPlan[]; canEdit: boolean; onSaved: (m: string) => void }) {
  const [d, setD] = useState<Defect | 'new' | null>(null)
  const [p, setP] = useState<AqlPlan | 'new' | null>(null)
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
        <div className="mb-3 flex items-center justify-between">
          <p className="text-sm font-semibold">Defect master ({defects.length})</p>
          {canEdit && (
            <button onClick={() => setD('new')} className="btn-ghost !py-1 text-xs">
              <Plus size={13} /> Add
            </button>
          )}
        </div>
        <div className="max-h-[520px] overflow-y-auto">
          <table className="w-full text-sm">
            <tbody>
              {defects.map((x) => (
                <tr key={x.id} onClick={() => canEdit && setD(x)} className={`border-t border-linen-200 ${canEdit ? 'cursor-pointer hover:bg-white/70' : ''} ${x.is_active ? '' : 'opacity-50'}`}>
                  <td className="py-1.5 font-mono text-xs">{x.code}</td>
                  <td className="py-1.5">{x.name}</td>
                  <td className="py-1.5 text-xs text-text-muted capitalize">{x.category}</td>
                  <td className="py-1.5 text-right">
                    <span className={`rounded px-1.5 py-0.5 text-[11px] ${SEVERITY.find((s) => s.value === x.severity)?.cls}`}>{x.severity}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
        <div className="mb-3 flex items-center justify-between">
          <p className="text-sm font-semibold">AQL plans (buyer-wise)</p>
          {canEdit && (
            <button onClick={() => setP('new')} className="btn-ghost !py-1 text-xs">
              <Plus size={13} /> Add plan
            </button>
          )}
        </div>
        <p className="mb-3 text-xs text-text-muted">PDF: AQL level, sample size and accept/reject follow each buyer's approved standard — set them here, nothing is fixed.</p>
        <ul className="space-y-2">
          {plans.map((x) => (
            <li key={x.id}>
              <button onClick={() => canEdit && setP(x)} className="w-full rounded-xl bg-white p-3 text-left text-sm ring-1 ring-linen-200 hover:ring-ink-200">
                <p className="font-medium">
                  {x.name} {x.is_default && <span className="ml-1 rounded-full bg-ink-50 px-2 text-xs text-ink-700">default</span>}
                </p>
                <p className="text-xs text-text-muted">
                  Level {x.inspection_level} · critical {x.aql_critical} · major {x.aql_major} · minor {x.aql_minor} · {x.rows.length} lot ranges
                </p>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <DefectModal value={d} onClose={() => setD(null)} onSaved={(m) => (setD(null), onSaved(m))} />
      <AqlModal value={p} onClose={() => setP(null)} onSaved={(m) => (setP(null), onSaved(m))} />
    </div>
  )
}

function DefectModal({ value, onClose, onSaved }: { value: Defect | 'new' | null; onClose: () => void; onSaved: (m: string) => void }) {
  const x = value && value !== 'new' ? value : null
  const [f, setF] = useState<Partial<Defect>>({})
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (value) {
      setErr(null)
      setF(x ?? { category: 'sewing', severity: 'major', is_active: true })
    }
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!value) return null
  return (
    <Modal
      open
      onClose={onClose}
      title={x ? x.name : 'Add defect'}
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button
            onClick={async () => {
              try {
                if (!f.code?.trim() || !f.name?.trim()) throw new Error('Enter code and name')
                await saveDefect(x?.id ?? null, f)
                onSaved('Defect saved')
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Failed')
              }
            }}
            className="btn-primary"
          >
            Save
          </button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Code" required>
          <input value={f.code ?? ''} onChange={(e) => setF({ ...f, code: e.target.value })} className="input" placeholder="SW-SKIP" />
        </Field>
        <Field label="Name" required>
          <input value={f.name ?? ''} onChange={(e) => setF({ ...f, name: e.target.value })} className="input" />
        </Field>
        <Field label="Category">
          <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} className="input-select w-full">
            {DEFECT_CATS.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <Field label="Default severity">
          <select value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value as Defect['severity'] })} className="input-select w-full">
            {SEVERITY.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.is_active ?? true} onChange={(e) => setF({ ...f, is_active: e.target.checked })} /> Active
        </label>
        <ErrorBox text={err} className="sm:col-span-2" />
      </div>
    </Modal>
  )
}

function AqlModal({ value, onClose, onSaved }: { value: AqlPlan | 'new' | null; onClose: () => void; onSaved: (m: string) => void }) {
  const x = value && value !== 'new' ? value : null
  const [f, setF] = useState<Omit<AqlPlan, 'id' | 'rows'>>({ name: '', buyer_id: null, inspection_level: 'II', aql_critical: 0, aql_major: 2.5, aql_minor: 4, notes: '', is_default: false, is_active: true })
  const [rows, setRows] = useState<AqlRow[]>([])
  const [buyers, setBuyers] = useState<{ id: string; legal_name: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!value) return
    setErr(null)
    supabase
      .from('buyers')
      .select('id, legal_name')
      .order('legal_name')
      .then(({ data }) => setBuyers(data ?? []))
    if (x) {
      const { id: _i, rows: r, ...rest } = x
      void _i
      setF(rest)
      setRows(r.map((y) => ({ ...y })))
    } else {
      setF({ name: '', buyer_id: null, inspection_level: 'II', aql_critical: 0, aql_major: 2.5, aql_minor: 4, notes: '', is_default: false, is_active: true })
      setRows([{ lot_min: 2, lot_max: 8, sample_size: 2, critical_accept: 0, major_accept: 0, minor_accept: 0 }])
    }
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!value) return null
  const setRow = (i: number, k: keyof AqlRow, v: string) => setRows((r) => r.map((y, j) => (j === i ? { ...y, [k]: Number(v) } : y)))
  return (
    <Modal
      open
      size="lg"
      onClose={() => !busy && onClose()}
      title={x ? x.name : 'New AQL plan'}
      subtitle="Lot size → sample size → accept numbers (reject = accept + 1)"
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button
            onClick={async () => {
              setBusy(true)
              setErr(null)
              try {
                if (!f.name.trim()) throw new Error('Enter the plan name')
                await saveAqlPlan(x?.id ?? null, f, rows)
                onSaved('AQL plan saved')
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Failed')
              } finally {
                setBusy(false)
              }
            }}
            disabled={busy}
            className="btn-primary"
          >
            {busy && <Spinner />} Save
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Plan name" required className="sm:col-span-2">
            <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="input" placeholder="e.g. Shree Fashion — AQL 2.5 / 4.0" />
          </Field>
          <Field label="Buyer (uses this plan)">
            <select value={f.buyer_id ?? ''} onChange={(e) => setF({ ...f, buyer_id: e.target.value || null })} className="input-select w-full">
              <option value="">—</option>
              {buyers.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.legal_name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Inspection level">
            <input value={f.inspection_level} onChange={(e) => setF({ ...f, inspection_level: e.target.value })} className="input" />
          </Field>
          <Field label="AQL critical · major · minor">
            <div className="flex gap-1">
              {(['aql_critical', 'aql_major', 'aql_minor'] as const).map((k) => (
                <input key={k} type="number" step="any" value={f[k]} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} className="input !px-2 text-center" />
              ))}
            </div>
          </Field>
          <label className="flex items-center gap-2 pt-7 text-sm">
            <input type="checkbox" checked={f.is_default} onChange={(e) => setF({ ...f, is_default: e.target.checked })} /> Default plan
          </label>
          <Field label="Notes" className="sm:col-span-3">
            <input value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value })} className="input" />
          </Field>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-text-muted">
              <th className="text-left font-medium">Lot from</th>
              <th className="text-left font-medium">Lot to</th>
              <th className="text-left font-medium">Sample</th>
              <th className="text-left font-medium">Critical Ac</th>
              <th className="text-left font-medium">Major Ac</th>
              <th className="text-left font-medium">Minor Ac</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {(['lot_min', 'lot_max', 'sample_size', 'critical_accept', 'major_accept', 'minor_accept'] as const).map((k) => (
                  <td key={k} className="py-0.5 pr-1">
                    <input type="number" min={0} value={r[k]} onChange={(e) => setRow(i, k, e.target.value)} className="input !px-2 !py-1 text-sm" />
                  </td>
                ))}
                <td>
                  <button onClick={() => setRows((x) => x.filter((_, j) => j !== i))} className="text-red-600" aria-label="Remove">
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button
          onClick={() => setRows((x) => [...x, { lot_min: (x[x.length - 1]?.lot_max ?? 0) + 1, lot_max: (x[x.length - 1]?.lot_max ?? 0) * 2 || 10, sample_size: 0, critical_accept: 0, major_accept: 0, minor_accept: 0 }])}
          className="btn-ghost !py-1 text-xs"
        >
          <Plus size={13} /> Add lot range
        </button>
        <ErrorBox text={err} />
        {x && !x.is_default && (
          <p className="flex items-center gap-1 text-xs text-text-muted">
            <CheckCircle2 size={12} /> Tick “Default plan” to use it when a buyer has no plan of its own.
          </p>
        )}
      </div>
    </Modal>
  )
}
