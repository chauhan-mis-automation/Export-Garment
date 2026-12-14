import { AlertCircle, CheckCircle2, Download, Lock, Plus, Save, Send, Trash2, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Empty, Tabs, Th } from '../../components/purchase/Bits'
import Modal from '../../components/ui/Modal'
import { ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { fetchEmployees, type Employee } from '../../lib/hr'
import { useAuth } from '../../context/AuthContext'
import { formatDate, todayISO } from '../../lib/enquiries'
import {
  DOWNTIME_REASONS,
  HOUR_SLOTS,
  PROD_CHANGED,
  SEW_EDIT_ROLES,
  TRANSFER_ROLES,
  fetchHourly,
  fetchLines,
  fetchOperations,
  fetchPlans,
  fetchProdStyles,
  fetchSewDays,
  fetchTransfers,
  fetchWip,
  nf,
  notifyProdChanged,
  pct,
  saveHourly,
  sewingDayAction,
  slotLabel,
  thisMonth,
  transferToFinishing,
  type Hourly,
  type Line,
  type Operation,
  type Plan,
  type ProdStyle,
  type SewDay,
  type Transfer,
  type Wip,
} from '../../lib/production'
import { downloadCSV } from '../../lib/reports'

type Tab = 'hourly' | 'summary' | 'wip' | 'transfers'
type Row = { _k: string; id?: string; hour_slot: string; order_style_id: string; operation_id: string; employee_id: string; target: string; output: string; rework: string; rejected: string; operators: string; downtime_min: string; downtime_reason: string; remarks: string; _delete?: boolean }
const blank = (slot: string, style = '', target = '', ops = ''): Row => ({ _k: crypto.randomUUID(), hour_slot: slot, order_style_id: style, operation_id: '', employee_id: '', target, output: '', rework: '', rejected: '', operators: ops, downtime_min: '', downtime_reason: '', remarks: '' })

/** PDF Page 7 — Module 10: Sewing / Stitching Production */
export default function SewingPage() {
  const { profile, rights } = useAuth()
  const role = profile?.role?.code ?? ''
  const canEdit = SEW_EDIT_ROLES.includes(role)
  const canApprove = rights.includes('production_day') || role === 'super_admin'
  const canTransfer = TRANSFER_ROLES.includes(role)
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'hourly'
  const { toast, show } = useToast()

  const [lines, setLines] = useState<Line[]>([])
  const [styles, setStyles] = useState<ProdStyle[]>([])
  const [plans, setPlans] = useState<Plan[]>([])
  const [wip, setWip] = useState<Wip[]>([])
  const [transfers, setTransfers] = useState<Transfer[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [xfer, setXfer] = useState<Wip | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [l, s, p, w, t] = await Promise.all([fetchLines(), fetchProdStyles(), fetchPlans(), fetchWip(), fetchTransfers()])
      setLines(l)
      setStyles(s)
      setPlans(p)
      setWip(w)
      setTransfers(t)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load')
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    load()
    window.addEventListener(PROD_CHANGED, load)
    return () => window.removeEventListener(PROD_CHANGED, load)
  }, [load])

  const sewLines = lines.filter((l) => l.line_type === 'sewing' && l.is_active)
  const sm = useMemo(() => new Map(styles.map((s) => [s.order_style_id, s])), [styles])
  const tabs: [Tab, string][] = [
    ['hourly', 'Hourly production'],
    ['summary', 'Daily summary'],
    ['wip', `Line WIP (${wip.filter((w) => w.wip_qty > 0 || w.ready_to_transfer > 0).length})`],
    ['transfers', `Sent to finishing (${transfers.length})`],
  ]

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h2 className="font-display text-2xl font-semibold text-ink-900">Sewing production</h2>
        <p className="mt-1 text-sm text-text-muted">Hourly target vs actual · input / output / WIP · downtime · efficiency · supervisor approval · transfer to finishing</p>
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
          {tab === 'hourly' && <HourlyTab lines={sewLines} styles={styles} plans={plans} wip={wip} canEdit={canEdit} canApprove={canApprove} initDate={params.get('date')} initLine={params.get('line')} show={show} />}
          {tab === 'summary' && <SummaryTab lines={sewLines} sm={sm} />}
          {tab === 'wip' && (
            <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
              {wip.length === 0 ? (
                <Empty text="Nothing on the lines yet. Cutting hands over bundles; production is entered hourly." />
              ) : (
                <table className="w-full min-w-[960px] text-sm">
                  <thead>
                    <tr>
                      <Th>Line</Th>
                      <Th>Order · style</Th>
                      <Th right>Input (bundles)</Th>
                      <Th right>Output</Th>
                      <Th right>Rework · rejected</Th>
                      <Th right>WIP on line</Th>
                      <Th right>Sent to finishing</Th>
                      <Th right>Ready to send</Th>
                      <Th />
                    </tr>
                  </thead>
                  <tbody>
                    {wip.map((w) => (
                      <tr key={w.order_style_id + w.line_id} className="border-t border-linen-200">
                        <td className="px-3 py-2.5">{lines.find((l) => l.id === w.line_id)?.name}</td>
                        <td className="px-3 py-2.5 font-mono text-[13px]">
                          {w.order_no} · {w.style_no}
                          <span className="block font-sans text-xs text-text-muted">{sm.get(w.order_style_id)?.description}</span>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {nf(w.input_qty)} <span className="text-xs text-text-muted">({w.bundles})</span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{nf(w.output_qty)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {nf(w.rework_qty)} · <span className={w.rejected_qty ? 'text-red-700' : ''}>{nf(w.rejected_qty)}</span>
                        </td>
                        <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${w.wip_qty < 0 ? 'text-red-700' : ''}`}>
                          {nf(w.wip_qty)}
                          {w.wip_qty < 0 && <span className="block text-[11px] font-normal">output more than input — hand over bundles</span>}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{nf(w.transferred_qty)}</td>
                        <td className="px-3 py-2.5 text-right font-semibold text-emerald-700 tabular-nums">{nf(w.ready_to_transfer)}</td>
                        <td className="px-3 py-2.5 text-right">
                          {canTransfer && w.ready_to_transfer > 0 && (
                            <button onClick={() => setXfer(w)} className="btn-ghost !py-1 text-xs">
                              <Send size={13} /> To finishing
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
          {tab === 'transfers' && (
            <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
              {transfers.length === 0 ? (
                <Empty text="Nothing sent to finishing yet." />
              ) : (
                <table className="w-full min-w-[760px] text-sm">
                  <thead>
                    <tr>
                      <Th>Transfer</Th>
                      <Th>Date</Th>
                      <Th>Line</Th>
                      <Th>Order · style</Th>
                      <Th right>Qty</Th>
                      <Th>Remarks</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {transfers.map((t) => (
                      <tr key={t.id} className="border-t border-linen-200">
                        <td className="px-3 py-2.5 font-mono text-[13px] font-semibold">{t.transfer_no}</td>
                        <td className="px-3 py-2.5">{formatDate(t.transfer_date)}</td>
                        <td className="px-3 py-2.5">{t.line?.name}</td>
                        <td className="px-3 py-2.5 font-mono text-[13px]">
                          {sm.get(t.order_style_id)?.order_no} · {sm.get(t.order_style_id)?.style_no} {t.color && <span className="font-sans">· {t.color}</span>}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{nf(t.qty)}</td>
                        <td className="px-3 py-2.5 text-xs">{t.remarks}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
        </>
      )}
      <TransferModal w={xfer} style={xfer ? sm.get(xfer.order_style_id) : undefined} onClose={() => setXfer(null)} onDone={(m) => (setXfer(null), show('success', m), notifyProdChanged())} />
      <Toast toast={toast} />
    </div>
  )
}

/* ---------------- Hourly entry ---------------- */

function HourlyTab({ lines, styles, plans, wip, canEdit, canApprove, initDate, initLine, show }: { lines: Line[]; styles: ProdStyle[]; plans: Plan[]; wip: Wip[]; canEdit: boolean; canApprove: boolean; initDate: string | null; initLine: string | null; show: (t: 'success' | 'error', m: string) => void }) {
  const [date, setDate] = useState(initDate ?? todayISO())
  const [lineId, setLineId] = useState(initLine ?? lines[0]?.id ?? '')
  const [shift, setShift] = useState(1)
  const [rows, setRows] = useState<Row[]>([])
  const [day, setDay] = useState<SewDay | null>(null)
  const [ops, setOps] = useState<Record<string, Operation[]>>({})
  const [allEmps, setAllEmps] = useState<Employee[]>([])
  useEffect(() => {
    fetchEmployees().then((x) => setAllEmps(x.filter((e) => e.is_active && ['operator', 'helper', 'contract'].includes(e.emp_type))), () => setAllEmps([]))
  }, [])
  const emps = useMemo(() => [...allEmps].sort((a, b) => Number(b.line_id === lineId) - Number(a.line_id === lineId) || a.full_name.localeCompare(b.full_name)), [allEmps, lineId])
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const line = lines.find((l) => l.id === lineId)

  // Is line ke styles: plan + bundles issued
  const lineStyles = useMemo(() => {
    const ids = new Set([...plans.filter((p) => p.line_id === lineId && p.process === 'sewing' && p.status !== 'cancelled').map((p) => p.order_style_id), ...wip.filter((w) => w.line_id === lineId).map((w) => w.order_style_id)])
    return styles.filter((s) => ids.has(s.order_style_id))
  }, [plans, wip, styles, lineId])
  const planFor = (sid: string) => plans.find((p) => p.line_id === lineId && p.order_style_id === sid && p.process === 'sewing' && p.status !== 'cancelled')
  const hourTarget = (sid: string) => {
    const p = planFor(sid)
    return p && line ? String(Math.round(p.daily_target / (line.shifts * line.shift_hours))) : ''
  }

  const load = useCallback(async () => {
    if (!lineId) return
    setErr(null)
    const [h, d] = await Promise.all([fetchHourly({ date, lineId }), fetchSewDays({ from: date, to: date })])
    const mine = h.filter((x) => x.shift === shift)
    const dd = d.find((x) => x.line_id === lineId && x.shift === shift) ?? null
    setDay(dd)
    setNote(dd?.supervisor_remarks ?? '')
    const def = lineStyles[0]?.order_style_id ?? ''
    const byslot = HOUR_SLOTS.flatMap((slot) => {
      const ex = mine.filter((x) => x.hour_slot === slot)
      if (ex.length)
        return ex.map((x: Hourly) => ({
          _k: x.id,
          id: x.id,
          hour_slot: slot,
          order_style_id: x.order_style_id,
          operation_id: x.operation_id ?? '',
          employee_id: x.employee_id ?? '',
          target: String(x.target),
          output: String(x.output),
          rework: String(x.rework || ''),
          rejected: String(x.rejected || ''),
          operators: x.operators != null ? String(x.operators) : '',
          downtime_min: x.downtime_min ? String(x.downtime_min) : '',
          downtime_reason: x.downtime_reason ?? '',
          remarks: x.remarks ?? '',
        }))
      return [blank(slot, def, def ? hourTarget(def) : '', line ? String(line.operators) : '')]
    })
    setRows(byslot)
  }, [date, lineId, shift, lineStyles]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    const ids = [...new Set(rows.map((r) => r.order_style_id).filter(Boolean))]
    ids.filter((i) => !ops[i]).forEach((i) => fetchOperations(i).then((o) => setOps((x) => ({ ...x, [i]: o }))))
  }, [rows]) // eslint-disable-line react-hooks/exhaustive-deps

  const locked = !canEdit || day?.status === 'approved'
  const set = (k: string, patch: Partial<Row>) => setRows((x) => x.map((r) => (r._k === k ? { ...r, ...patch } : r)))
  // Line output rows (operation khaali) — summary / cumulative inhi se
  const lineRows = rows.filter((r) => !r._delete && !r.operation_id && r.order_style_id && (r.output !== '' || r.id))
  let cumT = 0
  let cumO = 0
  const cum = new Map<string, { t: number; o: number }>()
  rows.forEach((r) => {
    if (r._delete || r.operation_id || !r.order_style_id || (r.output === '' && !r.id)) return
    cumT += Number(r.target) || 0
    cumO += Number(r.output) || 0
    cum.set(r._k, { t: cumT, o: cumO })
  })
  const T = lineRows.reduce((a, r) => a + (Number(r.target) || 0), 0)
  const O = lineRows.reduce((a, r) => a + (Number(r.output) || 0), 0)
  const RW = lineRows.reduce((a, r) => a + (Number(r.rework) || 0), 0)
  const RJ = lineRows.reduce((a, r) => a + (Number(r.rejected) || 0), 0)
  const DT = rows.filter((r) => !r._delete && !r.operation_id).reduce((a, r) => a + (Number(r.downtime_min) || 0), 0)
  const earned = lineRows.reduce((a, r) => a + (Number(r.output) || 0) * (styles.find((s) => s.order_style_id === r.order_style_id)?.smv ?? 0), 0)
  const avail = lineRows.reduce((a, r) => a + (Number(r.operators) || line?.operators || 0) * 60, 0)
  const eff = avail && earned ? Math.round((earned / avail) * 1000) / 10 : null

  async function save() {
    setBusy('save')
    setErr(null)
    try {
      const toSave = rows
        .filter((r) => r._delete || r.id || (r.order_style_id && (r.output !== '' || r.downtime_min !== '')))
        .map((r) => ({ ...r, entry_date: date, line_id: lineId, shift, operators: (r.operators === '' ? null : Number(r.operators)) as number | null, operation_id: r.operation_id || null }))
      for (const r of toSave) if (!r._delete && !r.order_style_id) throw new Error(`${slotLabel(r.hour_slot)}: select the style`)
      await saveHourly(toSave as unknown as Partial<Hourly>[])
      show('success', 'Production saved')
      notifyProdChanged()
      await load()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(null)
    }
  }
  async function act(a: 'submit' | 'approve' | 'reopen') {
    setBusy(a)
    setErr(null)
    try {
      if (a === 'reopen' && !note.trim()) throw new Error('Write why you reopen the day (in the remarks box)')
      await sewingDayAction(date, lineId, shift, a, note)
      show('success', a === 'submit' ? 'Sent for approval' : a === 'approve' ? 'Day approved and locked' : 'Day reopened')
      notifyProdChanged()
      await load()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed')
    } finally {
      setBusy(null)
    }
  }

  if (!lines.length) return <Empty text="No sewing lines. PPC → Lines & capacity → Add line." />
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Date">
          <input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} className="input !w-44" />
        </Field>
        <Field label="Line">
          <select value={lineId} onChange={(e) => setLineId(e.target.value)} className="input-select !w-56">
            {lines.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
                {l.supervisor ? ` · ${l.supervisor}` : ''}
              </option>
            ))}
          </select>
        </Field>
        {(line?.shifts ?? 1) > 1 && (
          <Field label="Shift">
            <select value={shift} onChange={(e) => setShift(Number(e.target.value))} className="input-select !w-28">
              {Array.from({ length: line!.shifts }, (_, i) => (
                <option key={i} value={i + 1}>
                  Shift {i + 1}
                </option>
              ))}
            </select>
          </Field>
        )}
        <span className={`mb-2 rounded-full px-3 py-1 text-xs font-medium ${day?.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : day?.status === 'submitted' ? 'bg-marigold-100 text-marigold-600' : 'bg-linen-200 text-text-strong'}`}>
          {day?.status === 'approved' ? (
            <>
              <Lock size={11} className="mr-1 inline" />
              Approved
            </>
          ) : day?.status === 'submitted' ? (
            'Waiting for approval'
          ) : (
            'Open'
          )}
        </span>
        {line && (
          <span className="mb-2 text-xs text-text-muted">
            {line.operators} operators · {line.shift_hours} h · {line.efficiency_pct}% · {lineStyles.length ? `Styles on line: ${lineStyles.map((s) => s.style_no).join(', ')}` : 'No style planned / handed over to this line yet'}
          </span>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-5">
        <Kpi label="Target" value={nf(T)} />
        <Kpi label="Output" value={nf(O)} sub={`${pct(O, T)}% achieved`} warn={T > 0 && O < T * 0.9} />
        <Kpi label="Rework · rejected" value={`${nf(RW)} · ${nf(RJ)}`} warn={RJ > 0} />
        <Kpi label="Downtime" value={`${DT} min`} warn={DT > 30} />
        <Kpi label="Efficiency" value={eff != null ? `${eff}%` : '—'} sub={eff == null ? 'Needs SMV (PPC → Operation bulletin)' : 'output × SMV ÷ operator minutes'} />
      </div>

      <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
        <table className="w-full min-w-[1250px] text-sm">
          <thead>
            <tr>
              <Th>Hour</Th>
              <Th>Style · operation</Th>
              <Th right>Target</Th>
              <Th right>Output</Th>
              <Th right>Gap</Th>
              <Th right>Cumulative</Th>
              <Th right>Rework</Th>
              <Th right>Rejected</Th>
              <Th right>Operators</Th>
              <Th>Downtime</Th>
              <Th>Remarks</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((r) => !r._delete)
              .map((r) => {
                const gap = r.output !== '' ? (Number(r.output) || 0) - (Number(r.target) || 0) : null
                const c = cum.get(r._k)
                const sOps = ops[r.order_style_id] ?? []
                return (
                  <tr key={r._k} className={`border-t border-linen-200 ${r.operation_id ? 'bg-violet-50/40' : ''}`}>
                    <td className="px-3 py-1.5 text-xs font-medium whitespace-nowrap">{slotLabel(r.hour_slot)}</td>
                    <td className="px-2 py-1.5">
                      <div className="flex gap-1">
                        <select value={r.order_style_id} disabled={locked} onChange={(e) => set(r._k, { order_style_id: e.target.value, operation_id: '', target: r.target || hourTarget(e.target.value) })} className="input-select !w-40 !py-1 text-xs">
                          <option value="">Style…</option>
                          {(lineStyles.length ? lineStyles : styles).map((s) => (
                            <option key={s.order_style_id} value={s.order_style_id}>
                              {s.style_no} · {s.order_no}
                            </option>
                          ))}
                        </select>
                        {sOps.length > 0 && (
                          <select value={r.operation_id} disabled={locked} onChange={(e) => set(r._k, { operation_id: e.target.value, employee_id: e.target.value ? r.employee_id : '' })} className="input-select !w-36 !py-1 text-xs" title="Line output = finished pieces off the line">
                            <option value="">Line output</option>
                            {sOps.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.seq}. {o.operation}
                              </option>
                            ))}
                          </select>
                        )}
                        {r.operation_id && emps.length > 0 && (
                          <select value={r.employee_id} disabled={locked} onChange={(e) => set(r._k, { employee_id: e.target.value })} className="input-select !w-36 !py-1 text-xs" title="Operator-wise output (HR → Productivity)">
                            <option value="">Operator…</option>
                            {emps.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.full_name} · {m.emp_code}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <Num v={r.target} dis={locked} on={(v) => set(r._k, { target: v })} />
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <Num v={r.output} dis={locked} on={(v) => set(r._k, { output: v })} strong />
                    </td>
                    <td className={`px-2 py-1.5 text-right font-semibold tabular-nums ${gap == null ? '' : gap < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{gap == null ? '' : gap > 0 ? `+${gap}` : gap}</td>
                    <td className="px-2 py-1.5 text-right text-xs tabular-nums whitespace-nowrap">{c ? `${nf(c.o)} / ${nf(c.t)} · ${pct(c.o, c.t)}%` : ''}</td>
                    <td className="px-2 py-1.5 text-right">
                      <Num v={r.rework} dis={locked} on={(v) => set(r._k, { rework: v })} />
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <Num v={r.rejected} dis={locked} on={(v) => set(r._k, { rejected: v })} />
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <Num v={r.operators} dis={locked} on={(v) => set(r._k, { operators: v })} />
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex gap-1">
                        <input type="number" min={0} max={60} value={r.downtime_min} disabled={locked} onChange={(e) => set(r._k, { downtime_min: e.target.value })} placeholder="min" className="input !w-14 !px-1.5 !py-1 text-right text-xs" />
                        {Number(r.downtime_min) > 0 && (
                          <select value={r.downtime_reason} disabled={locked} onChange={(e) => set(r._k, { downtime_reason: e.target.value })} className="input-select !w-36 !py-1 text-xs">
                            <option value="">Reason…</option>
                            {DOWNTIME_REASONS.map((x) => (
                              <option key={x}>{x}</option>
                            ))}
                          </select>
                        )}
                      </div>
                    </td>
                    <td className="px-2 py-1.5">
                      <input value={r.remarks} disabled={locked} onChange={(e) => set(r._k, { remarks: e.target.value })} className="input !w-36 !py-1 text-xs" />
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap">
                      {!locked && (
                        <>
                          <button onClick={() => setRows((x) => { const i = x.findIndex((y) => y._k === r._k); const n = [...x]; n.splice(i + 1, 0, blank(r.hour_slot, '', '', r.operators)); return n })} className="text-ink-700" title="Another style / operation in this hour" aria-label="Add row">
                            <Plus size={15} />
                          </button>
                          {(r.id || rows.filter((y) => y.hour_slot === r.hour_slot && !y._delete).length > 1) && (
                            <button onClick={() => set(r._k, { _delete: true })} className="ml-1 text-red-600" aria-label="Remove">
                              <Trash2 size={14} />
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                )
              })}
          </tbody>
        </table>
      </section>
      <p className="text-xs text-text-muted">“Line output” rows (finished pieces off the line) count for output, WIP and efficiency. Operation-wise rows (purple) are for operation tracking only.</p>

      <div className="flex flex-wrap items-end gap-2">
        <Field label="Supervisor remarks" className="min-w-[280px] flex-1">
          <input value={note} onChange={(e) => setNote(e.target.value)} disabled={day?.status === 'approved' && !canApprove} className="input" placeholder="e.g. 2 operators absent, collar machine down 10 min" />
        </Field>
        {!locked && (
          <button onClick={save} disabled={busy !== null} className="btn-ghost">
            {busy === 'save' ? <Spinner className="h-4 w-4 border-ink-300 border-t-ink-700" /> : <Save size={16} />} Save
          </button>
        )}
        {canEdit && day?.status !== 'approved' && day?.status !== 'submitted' && (
          <button onClick={() => act('submit')} disabled={busy !== null} className="btn-primary">
            {busy === 'submit' ? <Spinner /> : <Send size={16} />} Submit day for approval
          </button>
        )}
        {canApprove && day?.status === 'submitted' && (
          <button onClick={() => act('approve')} disabled={busy !== null} className="btn-primary !bg-emerald-600">
            {busy === 'approve' ? <Spinner /> : <CheckCircle2 size={16} />} Approve day
          </button>
        )}
        {canApprove && day?.status && day.status !== 'open' && (
          <button onClick={() => act('reopen')} disabled={busy !== null} className="btn-ghost">
            <Undo2 size={16} /> Reopen
          </button>
        )}
      </div>
      {day?.approval_note && <p className="text-xs text-text-muted">Approver note: {day.approval_note}</p>}
      <ErrorBox text={err} />
    </div>
  )
}

function Num({ v, on, dis, strong }: { v: string; on: (v: string) => void; dis: boolean; strong?: boolean }) {
  return <input type="number" min={0} value={v} disabled={dis} onChange={(e) => on(e.target.value)} className={`input !w-16 !px-1.5 !py-1 text-right text-sm ${strong ? 'font-semibold' : ''}`} />
}
function Kpi({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <div className={`rounded-2xl p-3 ring-1 ${warn ? 'bg-red-50 ring-red-200' : 'bg-linen-50 ring-linen-200'}`}>
      <p className="text-xs text-text-muted">{label}</p>
      <p className={`font-display text-xl font-semibold tabular-nums ${warn ? 'text-red-700' : 'text-text-strong'}`}>{value}</p>
      {sub && <p className="text-[11px] text-text-muted">{sub}</p>}
    </div>
  )
}

/* ---------------- Daily summary ---------------- */

function SummaryTab({ lines, sm }: { lines: Line[]; sm: Map<string, ProdStyle> }) {
  const [range, setRange] = useState(thisMonth())
  const [rows, setRows] = useState<Hourly[]>([])
  const [days, setDays] = useState<SewDay[]>([])
  useEffect(() => {
    Promise.all([fetchHourly({ from: range.from, to: range.to }), fetchSewDays(range)]).then(([h, d]) => {
      setRows(h)
      setDays(d)
    })
  }, [range])
  const agg = useMemo(() => {
    const m = new Map<string, { date: string; line_id: string; t: number; o: number; rw: number; rj: number; dt: number; earned: number; avail: number; styles: Set<string>; reasons: Set<string> }>()
    rows
      .filter((r) => !r.operation_id)
      .forEach((r) => {
        const k = r.entry_date + r.line_id
        const x = m.get(k) ?? { date: r.entry_date, line_id: r.line_id, t: 0, o: 0, rw: 0, rj: 0, dt: 0, earned: 0, avail: 0, styles: new Set(), reasons: new Set() }
        const line = lines.find((l) => l.id === r.line_id)
        x.t += r.target
        x.o += r.output
        x.rw += r.rework
        x.rj += r.rejected
        x.dt += r.downtime_min
        x.earned += r.output * (sm.get(r.order_style_id)?.smv ?? 0)
        x.avail += (r.operators ?? line?.operators ?? 0) * 60
        x.styles.add(sm.get(r.order_style_id)?.style_no ?? '')
        if (r.downtime_reason) x.reasons.add(r.downtime_reason)
        m.set(k, x)
      })
    return [...m.values()].sort((a, b) => b.date.localeCompare(a.date) || a.line_id.localeCompare(b.line_id))
  }, [rows, lines, sm])
  const byLine = lines.map((l) => {
    const xs = agg.filter((a) => a.line_id === l.id)
    const t = xs.reduce((s, x) => s + x.t, 0)
    const o = xs.reduce((s, x) => s + x.o, 0)
    const e = xs.reduce((s, x) => s + x.earned, 0)
    const av = xs.reduce((s, x) => s + x.avail, 0)
    return { l, t, o, eff: av && e ? Math.round((e / av) * 1000) / 10 : null, days: xs.length, dt: xs.reduce((s, x) => s + x.dt, 0) }
  })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="From">
          <input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} className="input !w-44" />
        </Field>
        <Field label="To">
          <input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} className="input !w-44" />
        </Field>
        <button
          onClick={() =>
            downloadCSV(
              `Sewing_Daily_${range.from}_${range.to}.csv`,
              ['Date', 'Line', 'Styles', 'Target', 'Output', 'Achievement %', 'Rework', 'Rejected', 'Downtime min', 'Downtime reasons', 'Efficiency %', 'Status'],
              agg.map((a) => [a.date, lines.find((l) => l.id === a.line_id)?.name, [...a.styles].join(' '), a.t, a.o, pct(a.o, a.t), a.rw, a.rj, a.dt, [...a.reasons].join('; '), a.avail && a.earned ? Math.round((a.earned / a.avail) * 1000) / 10 : '', days.find((d) => d.entry_date === a.date && d.line_id === a.line_id)?.status ?? 'open']),
            )
          }
          className="btn-ghost"
        >
          <Download size={16} /> Export CSV
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {byLine.map((x) => (
          <div key={x.l.id} className="rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
            <p className="font-medium">{x.l.name}</p>
            <p className="font-display text-xl font-semibold tabular-nums">
              {nf(x.o)} <span className="text-sm font-normal text-text-muted">/ {nf(x.t)}</span>
            </p>
            <p className="text-xs text-text-muted">
              {pct(x.o, x.t)}% achieved · {x.eff != null ? `${x.eff}% eff.` : 'eff. —'} · {x.days} days · {x.dt} min down
            </p>
          </div>
        ))}
      </div>
      <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
        {agg.length === 0 ? (
          <Empty text="No production in this period." />
        ) : (
          <table className="w-full min-w-[980px] text-sm">
            <thead>
              <tr>
                <Th>Date</Th>
                <Th>Line</Th>
                <Th>Styles</Th>
                <Th right>Target</Th>
                <Th right>Output</Th>
                <Th right>Achieved</Th>
                <Th right>Rework · rej.</Th>
                <Th>Downtime</Th>
                <Th right>Efficiency</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {agg.map((a) => {
                const st = days.find((d) => d.entry_date === a.date && d.line_id === a.line_id)?.status ?? 'open'
                const e = a.avail && a.earned ? Math.round((a.earned / a.avail) * 1000) / 10 : null
                return (
                  <tr key={a.date + a.line_id} className="border-t border-linen-200">
                    <td className="px-3 py-2">{formatDate(a.date)}</td>
                    <td className="px-3 py-2">{lines.find((l) => l.id === a.line_id)?.name}</td>
                    <td className="px-3 py-2 font-mono text-xs">{[...a.styles].join(', ')}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{nf(a.t)}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{nf(a.o)}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${a.o < a.t * 0.9 ? 'text-red-700' : 'text-emerald-700'}`}>{pct(a.o, a.t)}%</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {a.rw} · {a.rj}
                    </td>
                    <td className="px-3 py-2 text-xs">{a.dt ? `${a.dt} min · ${[...a.reasons].join(', ')}` : '—'}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{e != null ? `${e}%` : '—'}</td>
                    <td className="px-3 py-2 text-xs capitalize">{st}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>
      <p className="text-xs text-text-muted">Efficiency = output × SMV ÷ (operators × 60 per hour entered).</p>
    </div>
  )
}

/* ---------------- Transfer to finishing ---------------- */

function TransferModal({ w, style, onClose, onDone }: { w: Wip | null; style?: ProdStyle; onClose: () => void; onDone: (m: string) => void }) {
  const [qty, setQty] = useState('')
  const [date, setDate] = useState(todayISO())
  const [color, setColor] = useState('')
  const [remarks, setRemarks] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (w) {
      setQty(String(w.ready_to_transfer))
      setDate(todayISO())
      setColor('')
      setRemarks('')
      setErr(null)
    }
  }, [w])
  if (!w) return null
  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      title="Send to finishing"
      subtitle={`${w.order_no} · ${w.style_no} · ${w.ready_to_transfer} pcs ready`}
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
                await transferToFinishing({ line_id: w.line_id, order_style_id: w.order_style_id, qty: Number(qty), transfer_date: date, color, remarks })
                onDone('Sent to finishing')
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Failed')
                setBusy(false)
              }
            }}
            disabled={busy}
            className="btn-primary"
          >
            {busy && <Spinner />} Send
          </button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Quantity" required>
          <input type="number" min={1} max={w.ready_to_transfer} value={qty} onChange={(e) => setQty(e.target.value)} className="input" />
        </Field>
        <Field label="Date">
          <input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} className="input" />
        </Field>
        {style && style.colors.length > 1 && (
          <Field label="Colour">
            <select value={color} onChange={(e) => setColor(e.target.value)} className="input-select w-full">
              <option value="">Mixed / all</option>
              {style.colors.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Remarks" className="sm:col-span-2">
          <input value={remarks} onChange={(e) => setRemarks(e.target.value)} className="input" placeholder="e.g. Batch 1 for thread cutting & press" />
        </Field>
        <ErrorBox text={err} className="sm:col-span-2" />
      </div>
    </Modal>
  )
}
