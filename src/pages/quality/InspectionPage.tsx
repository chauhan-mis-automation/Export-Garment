import { AlertTriangle, ArrowLeft, CheckCircle2, Plus, Printer, Save, Send, Trash2, XCircle } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import OpsFiles from '../../components/OpsFiles'
import { Pill } from '../../components/purchase/Bits'
import { FullPageLoader } from '../../components/ProtectedRoute'
import Modal from '../../components/ui/Modal'
import { Card, ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatDate, todayISO } from '../../lib/enquiries'
import { fetchCutOrders, fetchLines, fetchProdStyles, nf, type CutOrder, type Line, type ProdStyle } from '../../lib/production'
import {
  CAPA_ROLES,
  DISPOSITIONS,
  INSP_TYPES,
  QC_ENTRY_ROLES,
  QC_MANAGER_ROLES,
  RESULTS,
  SEVERITY,
  aqlSample,
  decideConcession,
  fetchAqlPlans,
  fetchDefects,
  fetchInspection,
  fetchQcBatches,
  notifyQcChanged,
  saveCapa,
  saveInspection,
  submitInspection,
  typeLabel,
  type AqlPlan,
  type Defect,
  type InspDefect,
  type Inspection,
} from '../../lib/quality'
import { supabase } from '../../lib/supabase'
import { CapaForm } from './QualityPage'
import { fetchEmployees, setInspectionOperator, type Employee } from '../../lib/hr'

type Batch = Awaited<ReturnType<typeof fetchQcBatches>>[number]
type Form = Record<string, string>
const CAT_FOR: Record<string, string[]> = {
  fabric: ['fabric'],
  trims: ['trims'],
  cutting: ['cutting', 'fabric', 'measurement'],
  inline: ['sewing', 'measurement'],
  endline: ['sewing', 'finishing', 'measurement'],
  finishing: ['finishing', 'sewing', 'measurement', 'packing'],
  final: ['sewing', 'finishing', 'measurement', 'packing', 'fabric'],
}

/** One inspection: any QC checkpoint (PDF Module 12) */
export default function InspectionPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { profile, rights } = useAuth()
  const role = profile?.role?.code ?? ''
  const { toast, show } = useToast()
  const isNew = !id || id === 'new'
  const [insp, setInsp] = useState<Inspection | null>(null)
  const [type, setType] = useState(params.get('type') ?? 'final')
  const [f, setF] = useState<Form>({ insp_date: todayISO(), order_style_id: params.get('style') ?? '', color: '', batch_id: params.get('batch') ?? '', cut_order_id: params.get('cut') ?? '', line_id: '', operator_name: '', operation: '', aql_plan_id: '', lot_qty: '', sample_size: '', inspected_qty: '', gsm_required: '', gsm_actual: '', width_required: '', width_actual: '', shade_result: '', points_per_100: '', measurement_ok: '', buyer_criteria: '', remarks: '' })
  const [defs, setDefs] = useState<InspDefect[]>([])
  const [styles, setStyles] = useState<ProdStyle[]>([])
  const [lines, setLines] = useState<Line[]>([])
  const [cuts, setCuts] = useState<CutOrder[]>([])
  const [batches, setBatches] = useState<Batch[]>([])
  const [master, setMaster] = useState<Defect[]>([])
  const [plans, setPlans] = useState<AqlPlan[]>([])
  const [aql, setAql] = useState<{ sample_size: number; critical_accept: number; major_accept: number; minor_accept: number } | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [submitOpen, setSubmitOpen] = useState(false)
  const [capaOpen, setCapaOpen] = useState(false)

  const load = useCallback(async () => {
    const [s, l, c, b, d, p] = await Promise.all([fetchProdStyles().catch(() => []), fetchLines().catch(() => []), fetchCutOrders().catch(() => []), fetchQcBatches().catch(() => []), fetchDefects(), fetchAqlPlans()])
    setStyles(s)
    setLines(l)
    setCuts(c)
    setBatches(b)
    setMaster(d.filter((x) => x.is_active))
    setPlans(p.filter((x) => x.is_active))
    if (!isNew) {
      const i = await fetchInspection(id!)
      setInsp(i)
      if (i) {
        setType(i.insp_type)
        const str = (v: unknown) => (v == null ? '' : String(v))
        setF({
          insp_date: i.insp_date,
          order_style_id: str(i.order_style_id),
          color: str(i.color),
          batch_id: str(i.batch_id),
          cut_order_id: str(i.cut_order_id),
          line_id: str(i.line_id),
          operator_name: str(i.operator_name),
          operation: str(i.operation),
          aql_plan_id: str(i.aql_plan_id),
          lot_qty: str(i.lot_qty),
          sample_size: str(i.sample_size),
          inspected_qty: str(i.inspected_qty),
          gsm_required: str(i.gsm_required),
          gsm_actual: str(i.gsm_actual),
          width_required: str(i.width_required),
          width_actual: str(i.width_actual),
          shade_result: str(i.shade_result),
          points_per_100: str(i.points_per_100),
          measurement_ok: str(i.measurement_ok),
          buyer_criteria: str(i.buyer_criteria),
          remarks: str(i.remarks),
        })
        setDefs(i.defects)
        if (i.major_accept != null) setAql({ sample_size: i.sample_size, critical_accept: i.critical_accept ?? 0, major_accept: i.major_accept, minor_accept: i.minor_accept ?? 0 })
      }
    } else {
      const def = p.find((x) => x.is_default)
      setF((x) => ({ ...x, aql_plan_id: def?.id ?? '' }))
    }
    setLoading(false)
  }, [id, isNew])
  useEffect(() => {
    load()
  }, [load])

  const locked = insp?.status === 'submitted' || !QC_ENTRY_ROLES.includes(role)
  const s = styles.find((x) => x.order_style_id === f.order_style_id)
  const b = batches.find((x) => x.id === f.batch_id)
  const useAql = ['finishing', 'final', 'endline'].includes(type)
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }))

  // AQL sample size live (lot size badle to)
  useEffect(() => {
    if (locked || !useAql || !f.aql_plan_id || !(Number(f.lot_qty) > 0)) return
    aqlSample(f.aql_plan_id, Number(f.lot_qty))
      .then((r) => {
        setAql(r)
        if (r) setF((x) => ({ ...x, sample_size: String(r.sample_size), inspected_qty: x.inspected_qty && x.inspected_qty !== x.sample_size ? x.inspected_qty : String(r.sample_size) }))
      })
      .catch(() => setAql(null))
  }, [f.aql_plan_id, f.lot_qty, useAql, locked])

  const count = (sev: string) => defs.filter((d) => d.severity === sev).reduce((a, d) => a + (Number(d.qty) || 0), 0)
  const cr = count('critical')
  const mj = count('major')
  const mn = count('minor')
  const autoResult = aql ? (cr > aql.critical_accept || mj > aql.major_accept || mn > aql.minor_accept ? 'fail' : 'pass') : null
  const points = defs.reduce((a, d) => a + (Number(d.points) || 0), 0)
  const catList = CAT_FOR[type] ?? []
  const masterFor = useMemo(() => [...master].sort((a, c) => Number(!catList.includes(a.category)) - Number(!catList.includes(c.category)) || a.name.localeCompare(c.name)), [master, catList])

  const [emps, setEmps] = useState<Employee[]>([])
  const [empId, setEmpId] = useState('')
  useEffect(() => {
    if (type === 'inline') fetchEmployees().then((x) => setEmps(x.filter((e) => e.is_active && e.emp_type !== 'staff')), () => setEmps([]))
  }, [type])
  async function save(goSubmit = false) {
    setBusy('save')
    setErr(null)
    try {
      const nid = await saveInspection({ id: insp?.id, insp_type: type, ...f, defects: defs })
      if (empId) await setInspectionOperator(nid as string, empId)
      notifyQcChanged()
      if (isNew) navigate(`/quality/${nid}`, { replace: true })
      else await load()
      show('success', 'Saved')
      if (goSubmit) setSubmitOpen(true)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(null)
    }
  }

  if (loading) return <FullPageLoader />
  if (!isNew && !insp) return <p className="py-16 text-center text-text-muted">Inspection not found.</p>
  const selectedCut = cuts.find((c) => c.id === f.cut_order_id)

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Link to="/quality" className="btn-ghost !px-2.5" aria-label="Back">
            <ArrowLeft size={18} />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl font-semibold text-ink-900">{insp ? <span className="font-mono">{insp.inspection_no}</span> : 'New inspection'}</h2>
              <span className="rounded-full bg-ink-50 px-2.5 py-1 text-xs text-ink-700">{typeLabel(type)}</span>
              {insp?.status === 'draft' && <span className="rounded-full bg-linen-200 px-2.5 py-1 text-xs">Draft</span>}
              {insp?.result && <Pill list={RESULTS} value={insp.result} />}
              {insp?.disposition && <span className="rounded-full bg-linen-200 px-2.5 py-1 text-xs capitalize">{insp.disposition}</span>}
            </div>
            <p className="mt-1 text-sm text-text-muted">{INSP_TYPES.find((x) => x.value === type)?.hint}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {insp && (
            <button onClick={() => window.open(`/quality/${insp.id}/print`, '_blank')} className="btn-ghost">
              <Printer size={16} /> Report
            </button>
          )}
          {insp?.status === 'submitted' && insp.result !== 'pass' && CAPA_ROLES.includes(role) && (
            <button onClick={() => setCapaOpen(true)} className="btn-ghost">
              <Plus size={16} /> Raise CAPA
            </button>
          )}
          {!locked && (
            <>
              <button onClick={() => save(false)} disabled={busy !== null} className="btn-ghost">
                {busy === 'save' ? <Spinner className="h-4 w-4 border-ink-300 border-t-ink-700" /> : <Save size={16} />} Save draft
              </button>
              <button onClick={() => save(true)} disabled={busy !== null} className="btn-primary">
                <Send size={16} /> Submit result
              </button>
            </>
          )}
        </div>
      </div>

      <ErrorBox text={err} />

      {insp?.concession_status && (
        <ConcessionBox insp={insp} canDecide={rights.includes('qc_concession') || role === 'super_admin'} onDone={(m) => (show('success', m), notifyQcChanged(), load())} />
      )}

      <Card title="What is inspected">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Date">
            <input type="date" value={f.insp_date} disabled={locked} onChange={(e) => set('insp_date', e.target.value)} className="input" />
          </Field>
          {['fabric', 'trims'].includes(type) ? (
            <Field label={type === 'fabric' ? 'Fabric roll / lot' : 'Trims lot'} required className="sm:col-span-2">
              <select
                value={f.batch_id}
                disabled={locked}
                onChange={(e) => {
                  const nb = batches.find((x) => x.id === e.target.value)
                  setF((x) => ({ ...x, batch_id: e.target.value, lot_qty: nb ? String(nb.qty) : x.lot_qty, inspected_qty: nb ? String(nb.qty) : x.inspected_qty }))
                }}
                className="input-select w-full"
              >
                <option value="">Select…</option>
                {batches
                  .filter((x) => (type === 'fabric' ? x.item?.category === 'fabric' : x.item?.category !== 'fabric'))
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.item?.name} · {x.roll_no ?? '—'} · lot {x.lot_no ?? '—'} · shade {x.shade ?? '—'} · {nf(x.qty, 1)} {x.item?.uom} {x.status === 'quarantine' ? '· QC hold' : ''}
                    </option>
                  ))}
              </select>
            </Field>
          ) : (
            <Field label="Order · style" required className="sm:col-span-2">
              <select value={f.order_style_id} disabled={locked || !!insp} onChange={(e) => setF((x) => ({ ...x, order_style_id: e.target.value, color: '', cut_order_id: '' }))} className="input-select w-full">
                <option value="">Select…</option>
                {styles.map((x) => (
                  <option key={x.order_style_id} value={x.order_style_id}>
                    {x.order_no} · {x.style_no} — {x.description ?? ''} ({x.buyer_name})
                  </option>
                ))}
              </select>
            </Field>
          )}
          {!['fabric', 'trims'].includes(type) && (
            <Field label="Colour">
              <select value={f.color} disabled={locked} onChange={(e) => set('color', e.target.value)} className="input-select w-full">
                <option value="">All / mixed</option>
                {s?.colors.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
          )}
          {type === 'cutting' && (
            <Field label="Cut order">
              <select
                value={f.cut_order_id}
                disabled={locked}
                onChange={(e) => {
                  const c = cuts.find((x) => x.id === e.target.value)
                  const good = c ? c.output.reduce((a, o) => a + o.cut_qty - o.rejected_qty, 0) : 0
                  setF((x) => ({ ...x, cut_order_id: e.target.value, color: c?.color ?? x.color, lot_qty: good ? String(good) : x.lot_qty }))
                }}
                className="input-select w-full"
              >
                <option value="">—</option>
                {cuts
                  .filter((c) => c.order_style_id === f.order_style_id && ['cut', 'handed_over'].includes(c.status))
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.cut_no} · {c.color}
                    </option>
                  ))}
              </select>
            </Field>
          )}
          {['inline', 'endline', 'finishing'].includes(type) && (
            <Field label={type === 'finishing' ? 'Section / line' : 'Sewing line'}>
              <select value={f.line_id} disabled={locked} onChange={(e) => set('line_id', e.target.value)} className="input-select w-full">
                <option value="">—</option>
                {lines
                  .filter((l) => (type === 'finishing' ? l.line_type === 'finishing' : l.line_type === 'sewing'))
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
              </select>
            </Field>
          )}
          {type === 'inline' && (
            <>
              <Field label="Operator">
                {emps.length > 0 ? (
                  <select
                    value={empId}
                    disabled={locked}
                    onChange={(e) => {
                      setEmpId(e.target.value)
                      const m = emps.find((x) => x.id === e.target.value)
                      if (m) set('operator_name', `${m.full_name} (${m.emp_code})`)
                    }}
                    className="input-select"
                  >
                    <option value="">{f.operator_name || 'Select operator…'}</option>
                    {emps
                      .filter((m) => !f.line_id || m.line_id === f.line_id || !m.line_id)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.full_name} · {m.emp_code}
                        </option>
                      ))}
                  </select>
                ) : (
                  <input value={f.operator_name} disabled={locked} onChange={(e) => set('operator_name', e.target.value)} className="input" placeholder="e.g. Rekha (M-12)" />
                )}
              </Field>
              <Field label="Operation">
                <input value={f.operation} disabled={locked} onChange={(e) => set('operation', e.target.value)} className="input" placeholder="e.g. Collar attach" />
              </Field>
            </>
          )}
          {useAql && (
            <Field label="AQL plan" hint={s ? 'Buyer plan is used if the buyer has one' : undefined}>
              <select value={f.aql_plan_id} disabled={locked} onChange={(e) => set('aql_plan_id', e.target.value)} className="input-select w-full">
                <option value="">No AQL (manual result)</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label={['fabric', 'trims'].includes(type) ? `Lot qty ${b ? `(${b.item?.uom})` : ''}` : 'Lot size (pcs)'} hint={type === 'final' && s ? `Order style qty ${nf(s.total_qty)}` : type === 'cutting' && selectedCut ? 'Good pieces in this cut' : undefined}>
            <input type="number" min={0} value={f.lot_qty} disabled={locked} onChange={(e) => set('lot_qty', e.target.value)} className="input" />
          </Field>
          <Field label={useAql ? 'Sample size' : ['fabric', 'trims'].includes(type) ? 'Qty inspected' : 'Pieces checked'} hint={aql && useAql ? `AQL: ${aql.sample_size} pcs` : undefined}>
            <input type="number" min={0} value={useAql ? f.sample_size : f.inspected_qty} disabled={locked} onChange={(e) => (useAql ? setF((x) => ({ ...x, sample_size: e.target.value, inspected_qty: e.target.value })) : set('inspected_qty', e.target.value))} className="input" />
          </Field>
        </div>
      </Card>

      {type === 'fabric' && (
        <Card title="Fabric parameters" subtitle="GSM, width, shade and 4-point defect system — buyer criteria below">
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="GSM required">
              <input type="number" value={f.gsm_required} disabled={locked} onChange={(e) => set('gsm_required', e.target.value)} className="input" />
            </Field>
            <Field label="GSM actual" hint={f.gsm_required && f.gsm_actual ? `${(((Number(f.gsm_actual) - Number(f.gsm_required)) / Number(f.gsm_required)) * 100).toFixed(1)}%` : undefined}>
              <input type="number" value={f.gsm_actual} disabled={locked} onChange={(e) => set('gsm_actual', e.target.value)} className="input" />
            </Field>
            <Field label="Width required">
              <input value={f.width_required} disabled={locked} onChange={(e) => set('width_required', e.target.value)} className="input" placeholder='44"' />
            </Field>
            <Field label="Width actual">
              <input value={f.width_actual} disabled={locked} onChange={(e) => set('width_actual', e.target.value)} className="input" placeholder='43.5"' />
            </Field>
            <Field label="Shade">
              <select value={f.shade_result} disabled={locked} onChange={(e) => set('shade_result', e.target.value)} className="input-select w-full">
                <option value="">—</option>
                <option value="ok">OK vs approved lab dip</option>
                <option value="within band">Within shade band</option>
                <option value="reject">Out of shade — reject</option>
              </select>
            </Field>
            <Field label="Points / 100 sq yd" hint={points ? `Defect lines: ${points} points` : 'Many buyers accept ≤ 40'}>
              <input type="number" value={f.points_per_100} disabled={locked} onChange={(e) => set('points_per_100', e.target.value)} className="input" />
            </Field>
          </div>
        </Card>
      )}

      <Card
        title={`Defects (${defs.reduce((a, d) => a + (Number(d.qty) || 0), 0)})`}
        subtitle={aql ? `AQL accept: critical ${aql.critical_accept} · major ${aql.major_accept} · minor ${aql.minor_accept} — reject at one more` : 'Pick from the defect master; severity can be changed per defect'}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="text-left text-xs text-text-muted uppercase">
                <th className="py-2 font-medium">Defect</th>
                <th className="py-2 font-medium">Severity</th>
                <th className="py-2 font-medium">Location</th>
                <th className="py-2 pr-6 text-right font-medium">Qty</th>
                {type === 'fabric' && <th className="py-2 text-right font-medium">Points</th>}
                <th className="py-2 font-medium">Remarks</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {defs.map((d, i) => {
                const up = (patch: Partial<InspDefect>) => setDefs((x) => x.map((y, j) => (j === i ? { ...y, ...patch } : y)))
                return (
                  <tr key={i} className="border-t border-linen-200">
                    <td className="py-1.5 pr-2">
                      {locked ? (
                        d.defect_name
                      ) : (
                        <select
                          value={d.defect_id ?? ''}
                          onChange={(e) => {
                            const m = master.find((x) => x.id === e.target.value)
                            up({ defect_id: e.target.value || null, defect_name: m?.name ?? d.defect_name, severity: m?.severity ?? d.severity })
                          }}
                          className="input-select !w-56 !py-1.5 text-sm"
                        >
                          <option value="">{d.defect_name || 'Select…'}</option>
                          {masterFor.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({m.category})
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="py-1.5 pr-2">
                      {locked ? (
                        <span className={`rounded px-1.5 py-0.5 text-xs ${SEVERITY.find((x) => x.value === d.severity)?.cls}`}>{d.severity}</span>
                      ) : (
                        <select value={d.severity} onChange={(e) => up({ severity: e.target.value as InspDefect['severity'] })} className="input-select !w-28 !py-1.5 text-sm">
                          {SEVERITY.map((x) => (
                            <option key={x.value} value={x.value}>
                              {x.label}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="py-1.5 pr-2">{locked ? d.location : <input value={d.location ?? ''} onChange={(e) => up({ location: e.target.value })} className="input !w-40 !py-1.5 text-sm" placeholder="Collar / L sleeve / m 12" />}</td>
                    <td className="py-1.5 pr-6 text-right">{locked ? d.qty : <input type="number" min={1} value={d.qty} onChange={(e) => up({ qty: Number(e.target.value) })} className="input !w-20 !py-1.5 text-right text-sm" />}</td>
                    {type === 'fabric' && (
                      <td className="py-1.5 pr-2 text-right">{locked ? d.points : <input type="number" min={0} max={4} value={d.points ?? ''} onChange={(e) => up({ points: e.target.value === '' ? null : Number(e.target.value) })} className="input !w-16 !py-1.5 text-right text-sm" />}</td>
                    )}
                    <td className="py-1.5 pr-2">{locked ? d.remarks : <input value={d.remarks ?? ''} onChange={(e) => up({ remarks: e.target.value })} className="input !w-44 !py-1.5 text-sm" />}</td>
                    <td className="py-1.5 text-right">
                      {!locked && (
                        <button onClick={() => setDefs((x) => x.filter((_, j) => j !== i))} className="text-red-600" aria-label="Remove">
                          <Trash2 size={15} />
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {!locked && (
          <button onClick={() => setDefs((x) => [...x, { defect_id: null, defect_name: '', severity: 'major', location: '', qty: 1, points: null, remarks: '' }])} className="btn-ghost mt-2 !py-1.5 text-sm">
            <Plus size={14} /> Add defect
          </button>
        )}
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          {[
            ['Critical', cr, aql?.critical_accept],
            ['Major', mj, aql?.major_accept],
            ['Minor', mn, aql?.minor_accept],
          ].map(([l, v, a]) => (
            <div key={String(l)} className={`rounded-xl p-3 ring-1 ${a != null && Number(v) > Number(a) ? 'bg-red-50 ring-red-200' : 'bg-white ring-linen-200'}`}>
              <p className="text-xs text-text-muted">{l}</p>
              <p className="font-display text-xl font-semibold tabular-nums">
                {String(v)} {a != null && <span className="text-sm font-normal text-text-muted">/ accept {String(a)}</span>}
              </p>
            </div>
          ))}
          <div className={`rounded-xl p-3 ring-1 ${autoResult === 'fail' ? 'bg-red-50 ring-red-200' : autoResult === 'pass' ? 'bg-emerald-50 ring-emerald-200' : 'bg-white ring-linen-200'}`}>
            <p className="text-xs text-text-muted">{aql ? 'AQL result' : 'Result'}</p>
            <p className="font-display text-xl font-semibold">{insp?.result ? insp.result.toUpperCase() : autoResult ? autoResult.toUpperCase() : '— manual'}</p>
            {Number(f.inspected_qty) > 0 && <p className="text-[11px] text-text-muted">DHU {(((cr + mj + mn) / Number(f.inspected_qty)) * 100).toFixed(1)}%</p>}
          </div>
        </div>
      </Card>

      <Card title="Checks & remarks">
        <div className="grid gap-4 sm:grid-cols-3">
          {['cutting', 'finishing', 'final', 'endline'].includes(type) && (
            <Field label="Measurement check">
              <select value={f.measurement_ok} disabled={locked} onChange={(e) => set('measurement_ok', e.target.value)} className="input-select w-full">
                <option value="">—</option>
                <option value="true">Within tolerance</option>
                <option value="false">Out of tolerance</option>
              </select>
            </Field>
          )}
          <Field label="Buyer-specific criteria" className="sm:col-span-2">
            <input value={f.buyer_criteria} disabled={locked} onChange={(e) => set('buyer_criteria', e.target.value)} className="input" placeholder="e.g. Shade band A–B only, no needle marks, metal-detected" />
          </Field>
          <Field label="Remarks" className="sm:col-span-3">
            <textarea rows={2} value={f.remarks} disabled={locked} onChange={(e) => set('remarks', e.target.value)} className="input" />
          </Field>
        </div>
      </Card>

      {insp && <OpsFiles type="inspection" id={insp.id} refNo={insp.inspection_no} orderId={insp.order_id} categories={['qc_photo', 'qc_report', 'rework_evidence', 'lab_report', 'inspection_certificate']} title="Defect photos & reports" />}

      <SubmitModal
        open={submitOpen}
        insp={insp}
        auto={autoResult}
        onClose={() => setSubmitOpen(false)}
        onDone={(r) => (setSubmitOpen(false), show('success', `Submitted — ${r.toUpperCase()}`), notifyQcChanged(), load())}
        isQcMgr={QC_MANAGER_ROLES.includes(role)}
      />
      <RaiseCapa open={capaOpen} insp={insp} onClose={() => setCapaOpen(false)} onDone={(m) => (setCapaOpen(false), show('success', m))} />
      <Toast toast={toast} />
    </div>
  )
}

function SubmitModal({ open, insp, auto, onClose, onDone, isQcMgr }: { open: boolean; insp: Inspection | null; auto: string | null; onClose: () => void; onDone: (r: string) => void; isQcMgr: boolean }) {
  const [result, setResult] = useState('')
  const [disp, setDisp] = useState('')
  const [qty, setQty] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (open) {
      setResult(auto ?? '')
      setDisp('')
      setQty(insp ? String(insp.lot_qty) : '')
      setNote('')
      setErr(null)
    }
  }, [open, auto, insp])
  if (!open || !insp) return null
  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      title={`Submit ${insp.inspection_no}`}
      subtitle="After submit the inspection is locked"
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
                onDone(await submitInspection(insp.id, result || null, disp || null, qty ? Number(qty) : null, note || null))
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Failed')
                setBusy(false)
              }
            }}
            disabled={busy}
            className="btn-primary"
          >
            {busy && <Spinner />} Submit
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {['final', 'finishing'].includes(insp.insp_type) && !isQcMgr && (
          <p className="flex items-start gap-2 rounded-xl bg-marigold-100 px-3 py-2 text-sm text-marigold-600">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" /> Only the QC Manager can submit {insp.insp_type} inspections.
          </p>
        )}
        <Field label="Result" hint={auto ? `AQL says ${auto.toUpperCase()}` : 'No AQL plan — choose the result'}>
          <div className="flex gap-2">
            {RESULTS.map((r) => (
              <button key={r.value} onClick={() => setResult(r.value)} className={`rounded-full px-4 py-1.5 text-sm ring-1 ${result === r.value ? 'bg-ink-800 text-white ring-ink-800' : 'bg-white ring-linen-300'}`}>
                {r.label}
              </button>
            ))}
          </div>
        </Field>
        {(result === 'fail' || result === 'hold') && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="What happens to the lot" required={result === 'fail'}>
              <select value={disp} onChange={(e) => setDisp(e.target.value)} className="input-select w-full">
                <option value="">Select…</option>
                {DISPOSITIONS.filter((d) => d.value !== 'accept').map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Qty affected">
              <input type="number" min={0} value={qty} onChange={(e) => setQty(e.target.value)} className="input" />
            </Field>
          </div>
        )}
        <Field label={auto && result && result !== auto ? 'Why different from AQL?' : disp === 'concession' ? 'Reason for concession (goes to approver)' : 'Note'} required={!!(auto && result && result !== auto) || disp === 'concession'}>
          <input value={note} onChange={(e) => setNote(e.target.value)} className="input" />
        </Field>
        {disp === 'concession' && <p className="text-xs text-text-muted">Concession = accept a failed lot. It needs approval (Admin → Security & approvals → QC concession).</p>}
        <ErrorBox text={err} />
      </div>
    </Modal>
  )
}

function ConcessionBox({ insp, canDecide, onDone }: { insp: Inspection; canDecide: boolean; onDone: (m: string) => void }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const cls = insp.concession_status === 'pending' ? 'bg-marigold-100 ring-marigold-300' : insp.concession_status === 'approved' ? 'bg-emerald-50 ring-emerald-200' : 'bg-red-50 ring-red-200'
  return (
    <div className={`rounded-2xl p-4 text-sm ring-1 ${cls}`}>
      <p className="font-semibold">
        Concession {insp.concession_status}
        {insp.concession_at && ` · ${formatDate(insp.concession_at)}`}
      </p>
      {insp.concession_note && <p className="mt-1">{insp.concession_note}</p>}
      {insp.concession_status === 'pending' && canDecide && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} className="input flex-1 !py-1.5" placeholder="Approver note (required to reject)" />
          {(['reject', 'approve'] as const).map((a) => (
            <button
              key={a}
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                setErr(null)
                try {
                  await decideConcession(insp.id, a === 'approve', note)
                  onDone(a === 'approve' ? 'Concession approved' : 'Concession rejected')
                } catch (e) {
                  setErr(e instanceof Error ? e.message : 'Failed')
                } finally {
                  setBusy(false)
                }
              }}
              className={a === 'approve' ? 'btn-primary !bg-emerald-600 !py-1.5' : 'btn-ghost !py-1.5 text-red-700'}
            >
              {a === 'approve' ? <CheckCircle2 size={15} /> : <XCircle size={15} />} {a === 'approve' ? 'Approve' : 'Reject'}
            </button>
          ))}
        </div>
      )}
      {err && <p className="mt-2 text-red-700">{err}</p>}
    </div>
  )
}

function RaiseCapa({ open, insp, onClose, onDone }: { open: boolean; insp: Inspection | null; onClose: () => void; onDone: (m: string) => void }) {
  const [f, setF] = useState<Record<string, string>>({})
  const [people, setPeople] = useState<{ id: string; full_name: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!open || !insp) return
    setErr(null)
    const top = [...insp.defects].sort((a, b) => b.qty - a.qty)[0]
    setF({ inspection_id: insp.id, problem: `${typeLabel(insp.insp_type)} ${insp.inspection_no} ${insp.result}${top ? ` — mostly ${top.defect_name} (${top.qty})` : ''}`, root_cause: '', corrective_action: '', preventive_action: '', owner_id: '', due_date: '', status: 'open' })
    supabase
      .from('profiles')
      .select('id, full_name')
      .eq('is_active', true)
      .order('full_name')
      .then(({ data }) => setPeople(data ?? []))
  }, [open, insp])
  if (!open || !insp) return null
  return (
    <Modal
      open
      size="lg"
      onClose={() => !busy && onClose()}
      title="Raise CAPA"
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
                await saveCapa(f)
                onDone('CAPA raised — owner notified')
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Failed')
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
      <CapaForm f={f} setF={setF} insps={[insp]} people={people} />
      <ErrorBox text={err} className="mt-3" />
    </Modal>
  )
}
