import { AlertCircle, AlertTriangle, CalendarDays, CheckCircle2, Download, Plus, RefreshCw, Trash2, XCircle } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Empty, Pill, Tabs, Th } from '../../components/purchase/Bits'
import Modal from '../../components/ui/Modal'
import { ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatDate, todayISO } from '../../lib/enquiries'
import {
  LINE_TYPES,
  OPS_EDIT_ROLES,
  PLAN_STATUSES,
  PPC_EDIT_ROLES,
  PROD_CHANGED,
  addDays,
  addHoliday,
  dailyTarget,
  deleteHoliday,
  fetchHolidays,
  fetchLines,
  fetchOperations,
  fetchPlanEvents,
  fetchPlans,
  fetchProdStyles,
  fetchReadiness,
  fetchWeeklyOff,
  isWorkingDay,
  lineMinutes,
  nf,
  notifyProdChanged,
  pct,
  saveLine,
  saveOperations,
  savePlan,
  setPlanStatus,
  workingDayAdd,
  type Holiday,
  type Line,
  type Operation,
  type Plan,
  type PlanEvent,
  type ProdStyle,
  type Readiness,
} from '../../lib/production'
import { downloadCSV } from '../../lib/reports'

type Tab = 'plans' | 'board' | 'lines' | 'calendar' | 'operations'
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** PDF Page 6 — Module 8: PPC (Production Planning & Control) */
export default function PpcPage() {
  const { profile } = useAuth()
  const role = profile?.role?.code ?? ''
  const canEdit = PPC_EDIT_ROLES.includes(role)
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'plans'
  const { toast, show } = useToast()

  const [lines, setLines] = useState<Line[]>([])
  const [plans, setPlans] = useState<Plan[]>([])
  const [styles, setStyles] = useState<ProdStyle[]>([])
  const [hol, setHol] = useState<Holiday[]>([])
  const [off, setOff] = useState<number[]>([0])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [edit, setEdit] = useState<Plan | 'new' | null>(null)
  const [lineEdit, setLineEdit] = useState<Line | 'new' | null>(null)
  const [statusF, setStatusF] = useState('open')
  const [procF, setProcF] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [l, p, s, h, o] = await Promise.all([fetchLines(), fetchPlans(), fetchProdStyles(), fetchHolidays(), fetchWeeklyOff()])
      setLines(l)
      setPlans(p)
      setStyles(s)
      setHol(h)
      setOff(o)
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

  const styleMap = useMemo(() => new Map(styles.map((s) => [s.order_style_id, s])), [styles])
  const holSet = useMemo(() => new Set(hol.map((h) => h.holiday_date)), [hol])
  const today = todayISO()
  const list = plans.filter((p) => (statusF === 'open' ? ['planned', 'in_progress'].includes(p.status) : !statusF || p.status === statusF) && (!procF || p.process === procF))
  const behind = plans.filter((p) => ['planned', 'in_progress'].includes(p.status) && p.progress && p.progress.planned_to_date > 0 && p.progress.actual_qty < p.progress.planned_to_date * 0.9)
  const late = plans.filter((p) => {
    const ex = styleMap.get(p.order_style_id)?.ex_factory_date
    return ['planned', 'in_progress'].includes(p.status) && ex && p.planned_finish > ex
  })

  const tabs: [Tab, string][] = [
    ['plans', `Production plan (${plans.filter((p) => ['planned', 'in_progress'].includes(p.status)).length})`],
    ['board', 'Line loading'],
    ['lines', `Lines & capacity (${lines.length})`],
    ['calendar', 'Working calendar'],
    ['operations', 'Operation bulletin (SMV)'],
  ]

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">PPC — Production planning</h2>
          <p className="mt-1 text-sm text-text-muted">
            {lines.filter((l) => l.is_active && l.line_type === 'sewing').length} sewing lines ·{' '}
            <span className={behind.length ? 'font-semibold text-red-700' : ''}>{behind.length} behind plan</span> ·{' '}
            <span className={late.length ? 'font-semibold text-red-700' : ''}>{late.length} finishing after ex-factory</span>
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="btn-ghost" aria-label="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          {tab === 'plans' && (
            <button
              onClick={() =>
                downloadCSV(
                  `Production_Plan_${today}.csv`,
                  ['Plan', 'Order', 'Style', 'Process', 'Line', 'Qty', 'Target/day', 'Start', 'Finish', 'Ex-factory', 'Actual', 'Planned till today', 'Status', 'Priority', 'Re-plans'],
                  list.map((p) => {
                    const s = styleMap.get(p.order_style_id)
                    return [p.plan_no, s?.order_no, s?.style_no, p.process, p.line?.name, p.planned_qty, p.daily_target, p.planned_start, p.planned_finish, s?.ex_factory_date, p.progress?.actual_qty, p.progress?.planned_to_date, p.status, p.priority, p.replan_count]
                  }),
                )
              }
              className="btn-ghost"
            >
              <Download size={16} /> Export CSV
            </button>
          )}
          {canEdit && tab === 'plans' && (
            <button onClick={() => setEdit('new')} className="btn-primary">
              <Plus size={16} /> New plan
            </button>
          )}
          {canEdit && tab === 'lines' && (
            <button onClick={() => setLineEdit('new')} className="btn-primary">
              <Plus size={16} /> Add line
            </button>
          )}
        </div>
      </div>

      <Tabs tabs={tabs} value={tab} onChange={(t) => setParams({ tab: t }, { replace: true })} />

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={17} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-xl bg-linen-200/60" />
          ))}
        </div>
      ) : (
        <>
          {tab === 'plans' && (
            <>
              <div className="flex flex-wrap gap-2">
                <select value={statusF} onChange={(e) => setStatusF(e.target.value)} className="input-select">
                  <option value="open">Open (planned + in progress)</option>
                  {PLAN_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                  <option value="">All</option>
                </select>
                <select value={procF} onChange={(e) => setProcF(e.target.value)} className="input-select">
                  <option value="">All processes</option>
                  {LINE_TYPES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
                {list.length === 0 ? (
                  <Empty text={canEdit ? 'No plans yet. Click “New plan” to load a style on a line.' : 'No plans yet.'} />
                ) : (
                  <table className="w-full min-w-[1100px] text-sm">
                    <thead>
                      <tr>
                        <Th>Plan</Th>
                        <Th>Order · style</Th>
                        <Th>Line</Th>
                        <Th right>Qty · /day</Th>
                        <Th>Start → finish</Th>
                        <Th>Ex-factory</Th>
                        <Th>Actual vs plan (till today)</Th>
                        <Th>Status</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((p) => {
                        const s = styleMap.get(p.order_style_id)
                        const lateP = s?.ex_factory_date && p.planned_finish > s.ex_factory_date
                        const a = p.progress?.actual_qty ?? 0
                        const ptd = p.progress?.planned_to_date ?? 0
                        const beh = ['planned', 'in_progress'].includes(p.status) && ptd > 0 && a < ptd * 0.9
                        return (
                          <tr key={p.id} onClick={() => setEdit(p)} className="cursor-pointer border-t border-linen-200 hover:bg-white/70">
                            <td className="px-3 py-2.5">
                              <p className="font-mono text-[13px] font-semibold whitespace-nowrap text-ink-800">{p.plan_no}</p>
                              <p className="text-xs text-text-muted capitalize">
                                {p.process} · P{p.priority}
                                {p.replan_count > 0 && ` · re-planned ${p.replan_count}×`}
                              </p>
                            </td>
                            <td className="px-3 py-2.5">
                              <p className="font-mono text-[13px]">
                                {s?.order_no} · {s?.style_no}
                              </p>
                              <p className="max-w-[240px] truncate text-xs text-text-muted">
                                {s?.buyer_name} · {s?.description}
                              </p>
                            </td>
                            <td className="px-3 py-2.5">{p.line?.name}</td>
                            <td className="px-3 py-2.5 text-right tabular-nums">
                              <b>{nf(p.planned_qty)}</b>
                              <span className="block text-xs text-text-muted">{nf(p.daily_target)}/day</span>
                            </td>
                            <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                              {formatDate(p.planned_start)} → <b className={lateP ? 'text-red-700' : ''}>{formatDate(p.planned_finish)}</b>
                            </td>
                            <td className={`px-3 py-2.5 text-xs whitespace-nowrap ${lateP ? 'font-semibold text-red-700' : ''}`}>
                              {formatDate(s?.ex_factory_date ?? null)}
                              {lateP && <span className="block">⚠ plan finishes after</span>}
                            </td>
                            <td className="min-w-[200px] px-3 py-2.5">
                              <div className="h-2 overflow-hidden rounded-full bg-linen-200">
                                <div className={`h-full rounded-full ${beh ? 'bg-red-500' : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, pct(a, p.planned_qty))}%` }} />
                              </div>
                              <p className={`mt-1 text-xs tabular-nums ${beh ? 'font-semibold text-red-700' : 'text-text-muted'}`}>
                                {nf(a)} done · {nf(ptd)} planned till today {beh && '· behind'}
                              </p>
                            </td>
                            <td className="px-3 py-2.5">
                              <Pill list={PLAN_STATUSES} value={p.status} />
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                )}
              </section>
            </>
          )}

          {tab === 'board' && <Board lines={lines} plans={plans} styleMap={styleMap} holSet={holSet} off={off} onOpen={setEdit} />}

          {tab === 'lines' && (
            <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
              <table className="w-full min-w-[960px] text-sm">
                <thead>
                  <tr>
                    <Th>Line / work-centre</Th>
                    <Th>Type · floor</Th>
                    <Th>Supervisor</Th>
                    <Th right>Operators · machines</Th>
                    <Th right>Shift</Th>
                    <Th right>Efficiency</Th>
                    <Th right>Capacity / day</Th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.id} onClick={() => canEdit && setLineEdit(l)} className={`border-t border-linen-200 ${canEdit ? 'cursor-pointer hover:bg-white/70' : ''} ${l.is_active ? '' : 'opacity-50'}`}>
                      <td className="px-3 py-2.5">
                        <span className="font-mono text-[13px] font-semibold">{l.code}</span> · {l.name}
                      </td>
                      <td className="px-3 py-2.5 capitalize">
                        {l.line_type} {l.floor && <span className="text-xs text-text-muted normal-case">· {l.floor}</span>}
                      </td>
                      <td className="px-3 py-2.5">{l.supervisor ?? '—'}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {l.operators} · {l.machines}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {l.shifts} × {l.shift_hours} h
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{l.efficiency_pct}%</td>
                      <td className="px-3 py-2.5 text-right text-xs tabular-nums">
                        {l.line_type === 'sewing' ? (
                          <>
                            {nf(lineMinutes(l))} min · <b>{nf(dailyTarget(l, 15))} pcs</b> at SMV 15
                          </>
                        ) : (
                          <b>{nf(l.daily_capacity)} pcs</b>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {tab === 'calendar' && <CalendarTab hol={hol} off={off} canEdit={canEdit} onChanged={(m) => (show('success', m), load())} onError={(m) => show('error', m)} />}

          {tab === 'operations' && <OperationsTab styles={styles} lines={lines} canEdit={OPS_EDIT_ROLES.includes(role)} onSaved={(m) => (show('success', m), load())} />}
        </>
      )}

      <PlanModal value={edit} lines={lines} styles={styles} plans={plans} holSet={holSet} off={off} canEdit={canEdit} onClose={() => setEdit(null)} onDone={(m) => (setEdit(null), show('success', m), notifyProdChanged())} />
      <LineModal value={lineEdit} onClose={() => setLineEdit(null)} onSaved={(m) => (setLineEdit(null), show('success', m), load())} />
      <Toast toast={toast} />
    </div>
  )
}

/* ---------------- Line loading board (Gantt) ---------------- */

function Board({ lines, plans, styleMap, holSet, off, onOpen }: { lines: Line[]; plans: Plan[]; styleMap: Map<string, ProdStyle>; holSet: Set<string>; off: number[]; onOpen: (p: Plan) => void }) {
  const [start, setStart] = useState(() => addDays(todayISO(), -3))
  const days = useMemo(() => Array.from({ length: 42 }, (_, i) => addDays(start, i)), [start])
  const open = plans.filter((p) => p.status !== 'cancelled')
  const colors = ['bg-ink-500', 'bg-emerald-500', 'bg-marigold-500', 'bg-violet-500', 'bg-cyan-600', 'bg-rose-500']
  const orderColor = new Map<string, string>()
  open.forEach((p) => !orderColor.has(p.order_id) && orderColor.set(p.order_id, colors[orderColor.size % colors.length]))
  const today = todayISO()

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button onClick={() => setStart(addDays(start, -14))} className="btn-ghost !py-1.5">
          ← 2 weeks
        </button>
        <button onClick={() => setStart(addDays(todayISO(), -3))} className="btn-ghost !py-1.5">
          Today
        </button>
        <button onClick={() => setStart(addDays(start, 14))} className="btn-ghost !py-1.5">
          2 weeks →
        </button>
        <span className="ml-2 text-text-muted">
          {formatDate(days[0])} – {formatDate(days[days.length - 1])} · grey = weekly off / holiday · red cell = two plans on the same line (overload)
        </span>
      </div>
      <div className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
        <table className="text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 min-w-[170px] bg-linen-50 px-3 py-2 text-left font-medium text-text-muted">Line</th>
              <th className="px-2 py-2 text-right font-medium text-text-muted">Load</th>
              {days.map((d) => (
                <th key={d} className={`w-7 min-w-7 px-0 py-2 text-center font-normal ${d === today ? 'text-ink-800 font-bold' : 'text-text-muted'} ${!isWorkingDay(d, holSet, off) ? 'bg-linen-200/70' : ''}`}>
                  <span className="block">{DOW[new Date(d + 'T00:00:00').getDay()][0]}</span>
                  {d.slice(8)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines
              .filter((l) => l.is_active)
              .map((l) => {
                const lp = open.filter((p) => p.line_id === l.id)
                const wd = days.filter((d) => isWorkingDay(d, holSet, off))
                const booked = wd.filter((d) => lp.some((p) => d >= p.planned_start && d <= p.planned_finish)).length
                const util = pct(booked, wd.length)
                return (
                  <tr key={l.id} className="border-t border-linen-200">
                    <td className="sticky left-0 z-10 bg-linen-50 px-3 py-2">
                      <p className="font-medium text-text-strong">{l.name}</p>
                      <p className="text-text-muted capitalize">{l.line_type}</p>
                    </td>
                    <td className={`px-2 text-right font-semibold tabular-nums ${util >= 95 ? 'text-red-700' : util >= 70 ? 'text-marigold-600' : 'text-emerald-700'}`}>{util}%</td>
                    {days.map((d) => {
                      const ps = lp.filter((p) => d >= p.planned_start && d <= p.planned_finish)
                      const work = isWorkingDay(d, holSet, off)
                      const p = ps[0]
                      return (
                        <td key={d} className={`h-10 p-0 ${!work ? 'bg-linen-200/70' : ''}`}>
                          {p && work && (
                            <button
                              onClick={() => onOpen(p)}
                              title={ps.map((x) => `${x.plan_no} · ${styleMap.get(x.order_style_id)?.order_no} ${styleMap.get(x.order_style_id)?.style_no} · ${x.daily_target}/day`).join('\n')}
                              className={`block h-6 w-full ${ps.length > 1 ? 'bg-red-600' : orderColor.get(p.order_id)} ${d === p.planned_start ? 'rounded-l-md' : ''} ${d === p.planned_finish ? 'rounded-r-md' : ''} opacity-90 hover:opacity-100`}
                            />
                          )}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-3 text-xs">
        {[...orderColor.entries()].map(([oid, c]) => {
          const s = [...styleMap.values()].find((x) => x.order_id === oid)
          return (
            <span key={oid} className="flex items-center gap-1.5">
              <span className={`h-3 w-3 rounded ${c}`} /> {s?.order_no} · {s?.buyer_name}
            </span>
          )
        })}
      </div>
    </section>
  )
}

/* ---------------- Plan modal (new / edit / re-plan) ---------------- */

function PlanModal({
  value,
  lines,
  styles,
  plans,
  holSet,
  off,
  canEdit,
  onClose,
  onDone,
}: {
  value: Plan | 'new' | null
  lines: Line[]
  styles: ProdStyle[]
  plans: Plan[]
  holSet: Set<string>
  off: number[]
  canEdit: boolean
  onClose: () => void
  onDone: (m: string) => void
}) {
  const p = value && value !== 'new' ? value : null
  const [f, setF] = useState({ order_style_id: '', process: 'sewing', line_id: '', planned_qty: '', smv: '', efficiency_pct: '', daily_target: '', planned_start: '', priority: '3', remarks: '', reason: '' })
  const [ready, setReady] = useState<Readiness[] | null>(null)
  const [events, setEvents] = useState<PlanEvent[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [cancelNote, setCancelNote] = useState<string | null>(null)

  useEffect(() => {
    if (!value) return
    setErr(null)
    setCancelNote(null)
    setEvents([])
    if (p) {
      setF({
        order_style_id: p.order_style_id,
        process: p.process,
        line_id: p.line_id,
        planned_qty: String(p.planned_qty),
        smv: p.smv != null ? String(p.smv) : '',
        efficiency_pct: p.efficiency_pct != null ? String(p.efficiency_pct) : '',
        daily_target: String(p.daily_target),
        planned_start: p.planned_start,
        priority: String(p.priority),
        remarks: p.remarks ?? '',
        reason: '',
      })
      fetchPlanEvents(p.id).then(setEvents).catch(() => {})
    } else setF({ order_style_id: '', process: 'sewing', line_id: '', planned_qty: '', smv: '', efficiency_pct: '', daily_target: '', planned_start: todayISO(), priority: '3', remarks: '', reason: '' })
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setReady(null)
    if (f.order_style_id) fetchReadiness(f.order_style_id).then(setReady).catch(() => setReady([]))
  }, [f.order_style_id])

  if (!value) return null
  const s = styles.find((x) => x.order_style_id === f.order_style_id)
  const l = lines.find((x) => x.id === f.line_id)
  const smv = f.smv ? Number(f.smv) : f.process === 'sewing' ? (s?.smv ?? null) : null
  const autoTarget = l ? dailyTarget(l, smv, f.efficiency_pct ? Number(f.efficiency_pct) : null) : 0
  const target = Number(f.daily_target) || autoTarget
  const days = target > 0 && Number(f.planned_qty) > 0 ? Math.ceil(Number(f.planned_qty) / target) : 0
  const finish = days && f.planned_start ? workingDayAdd(f.planned_start, days, holSet, off) : null
  const lateF = finish && s?.ex_factory_date && finish > s.ex_factory_date
  const startOff = f.planned_start && !isWorkingDay(f.planned_start, holSet, off)
  const clash = l && finish ? plans.filter((x) => x.id !== p?.id && x.line_id === l.id && !['cancelled', 'completed'].includes(x.status) && x.planned_start <= finish && x.planned_finish >= f.planned_start) : []
  const already = s ? plans.filter((x) => x.id !== p?.id && x.order_style_id === s.order_style_id && x.process === f.process && x.status !== 'cancelled').reduce((t, x) => t + x.planned_qty, 0) : 0
  const locked = !canEdit || (p && ['completed', 'cancelled'].includes(p.status))
  const changed = p && (p.line_id !== f.line_id || String(p.planned_qty) !== f.planned_qty || String(p.daily_target) !== String(target) || p.planned_start !== f.planned_start)

  async function save() {
    setBusy(true)
    setErr(null)
    try {
      await savePlan({ id: p?.id, ...f, daily_target: f.daily_target || (autoTarget || ''), smv: f.smv || (smv ?? '') })
      onDone(p ? 'Plan saved' : 'Plan created')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }
  async function status(st: string, note?: string) {
    setBusy(true)
    setErr(null)
    try {
      await setPlanStatus(p!.id, st, note)
      onDone(`Plan ${st.replace('_', ' ')}`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      size="lg"
      title={p ? `${p.plan_no}` : 'New production plan'}
      subtitle={p ? `${s?.order_no} · ${s?.style_no} · ${p.process}` : 'Load a style on a line — finish date is worked out from the daily target and the working calendar'}
      footer={
        <>
          {p && canEdit && p.status === 'planned' && (
            <button onClick={() => status('in_progress')} disabled={busy} className="btn-ghost mr-auto">
              Start
            </button>
          )}
          {p && canEdit && p.status === 'in_progress' && (
            <button onClick={() => status('completed')} disabled={busy} className="btn-ghost mr-auto">
              <CheckCircle2 size={15} /> Mark completed
            </button>
          )}
          {p && canEdit && ['planned', 'in_progress'].includes(p.status) && (
            <button onClick={() => setCancelNote('')} disabled={busy} className="btn-ghost text-red-700">
              <XCircle size={15} /> Cancel plan
            </button>
          )}
          <button onClick={onClose} className="btn-ghost">
            Close
          </button>
          {!locked && (
            <button onClick={save} disabled={busy} className="btn-primary">
              {busy && <Spinner />} {p ? (changed ? 'Save re-plan' : 'Save') : 'Create plan'}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Order · style" required className="sm:col-span-2">
            <select
              value={f.order_style_id}
              disabled={!!p}
              onChange={(e) => {
                const ns = styles.find((x) => x.order_style_id === e.target.value)
                setF({ ...f, order_style_id: e.target.value, planned_qty: ns ? String(ns.total_qty) : '' })
              }}
              className="input-select w-full"
            >
              <option value="">Select…</option>
              {styles
                .filter((x) => !['shipped', 'closed'].includes(x.order_status))
                .map((x) => (
                  <option key={x.order_style_id} value={x.order_style_id}>
                    {x.order_no} · {x.style_no} — {x.description ?? ''} ({nf(x.total_qty)} pcs, ex-factory {formatDate(x.ex_factory_date)})
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Process">
            <select value={f.process} disabled={!!p} onChange={(e) => setF({ ...f, process: e.target.value, line_id: '' })} className="input-select w-full">
              {LINE_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Line / work-centre" required>
            <select value={f.line_id} disabled={!!locked} onChange={(e) => setF({ ...f, line_id: e.target.value, daily_target: '' })} className="input-select w-full">
              <option value="">Select…</option>
              {lines
                .filter((x) => x.is_active && x.line_type === f.process)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name} ({x.operators} operators, {x.efficiency_pct}%)
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Planned qty (pcs)" required hint={s ? `Style qty ${nf(s.total_qty)}${already ? ` · ${nf(already)} already planned` : ''}` : undefined}>
            <input type="number" min={1} value={f.planned_qty} disabled={!!locked} onChange={(e) => setF({ ...f, planned_qty: e.target.value })} className="input" />
          </Field>
          <Field label="Planned start" required hint={startOff ? '⚠ weekly off / holiday' : undefined}>
            <input type="date" value={f.planned_start} disabled={!!locked} onChange={(e) => setF({ ...f, planned_start: e.target.value })} className="input" />
          </Field>
          {f.process === 'sewing' && (
            <Field label="SMV (min / pc)" hint={s?.smv ? `From operation bulletin: ${s.smv}` : 'Add operations in “Operation bulletin”, or type it'}>
              <input type="number" min={0} step="any" value={f.smv} disabled={!!locked} onChange={(e) => setF({ ...f, smv: e.target.value, daily_target: '' })} className="input" placeholder={s?.smv ? String(s.smv) : ''} />
            </Field>
          )}
          {f.process === 'sewing' && (
            <Field label="Efficiency %" hint={l ? `Line default ${l.efficiency_pct}%` : undefined}>
              <input type="number" min={1} value={f.efficiency_pct} disabled={!!locked} onChange={(e) => setF({ ...f, efficiency_pct: e.target.value, daily_target: '' })} className="input" placeholder={l ? String(l.efficiency_pct) : ''} />
            </Field>
          )}
          <Field label="Daily target (pcs)" hint={autoTarget ? `Calculated: ${nf(autoTarget)}/day` : 'Enter manually'}>
            <input type="number" min={1} value={f.daily_target} disabled={!!locked} onChange={(e) => setF({ ...f, daily_target: e.target.value })} className="input" placeholder={autoTarget ? String(autoTarget) : ''} />
          </Field>
          <Field label="Priority">
            <select value={f.priority} disabled={!!locked} onChange={(e) => setF({ ...f, priority: e.target.value })} className="input-select w-full">
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  P{n}
                  {n === 1 ? ' — most urgent' : n === 5 ? ' — lowest' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Remarks" className="sm:col-span-3">
            <input value={f.remarks} disabled={!!locked} onChange={(e) => setF({ ...f, remarks: e.target.value })} className="input" placeholder="e.g. Indigo first, White after; changeover 1 day" />
          </Field>
        </div>

        {days > 0 && (
          <div className={`rounded-xl px-4 py-3 text-sm ring-1 ${lateF ? 'bg-red-50 text-red-800 ring-red-200' : 'bg-white ring-linen-200'}`}>
            <p>
              <b>{nf(Number(f.planned_qty))}</b> pcs ÷ <b>{nf(target)}</b>/day = <b>{days} working days</b> → finishes <b>{formatDate(finish)}</b>
              {s?.ex_factory_date && (
                <>
                  {' '}
                  · ex-factory {formatDate(s.ex_factory_date)} {lateF ? <b>— ⚠ after ex-factory, delivery at risk</b> : '✓'}
                </>
              )}
            </p>
            {smv && l && (
              <p className="mt-1 text-xs text-text-muted">
                Target = {l.operators} operators × {l.shifts} shift × {l.shift_hours} h × 60 × {f.efficiency_pct || l.efficiency_pct}% ÷ SMV {smv}
              </p>
            )}
          </div>
        )}
        {clash.length > 0 && (
          <div className="flex items-start gap-2 rounded-xl bg-marigold-100 px-4 py-3 text-sm text-marigold-600">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" /> Line already loaded in these dates: {clash.map((c) => `${c.plan_no} (${formatDate(c.planned_start)}–${formatDate(c.planned_finish)})`).join(', ')}
          </div>
        )}

        {ready && (
          <div>
            <p className="mb-2 text-sm font-semibold">Readiness before start</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {ready.map((r) => (
                <div key={r.check_code} className={`flex items-start gap-2 rounded-xl p-2.5 text-sm ring-1 ${r.ok ? 'bg-emerald-50 ring-emerald-200' : 'bg-white ring-linen-200'}`}>
                  {r.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0 text-marigold-600" />}
                  <span>
                    <b>{r.label}</b>
                    <span className="block text-xs text-text-muted">{r.detail}</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {p && changed && !locked && (
          <Field label="Reason for re-planning" required>
            <input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} className="input" placeholder="e.g. Fabric arrived 4 days late / priority order loaded on L1" />
          </Field>
        )}
        {cancelNote !== null && (
          <div className="flex gap-2">
            <input value={cancelNote} onChange={(e) => setCancelNote(e.target.value)} className="input" placeholder="Why cancel?" />
            <button onClick={() => status('cancelled', cancelNote)} disabled={busy} className="btn-primary !bg-red-600">
              Cancel plan
            </button>
          </div>
        )}
        <ErrorBox text={err} />
        {events.length > 0 && (
          <div>
            <p className="mb-2 text-sm font-semibold">History</p>
            <ul className="space-y-1.5 text-xs">
              {events.map((e) => (
                <li key={e.id}>
                  <b className="capitalize">{e.event.replace('_', ' ')}</b> · {e.note} <span className="text-text-muted">· {new Date(e.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} · {e.by?.full_name}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  )
}

/* ---------------- Line master modal ---------------- */

function LineModal({ value, onClose, onSaved }: { value: Line | 'new' | null; onClose: () => void; onSaved: (m: string) => void }) {
  const l = value && value !== 'new' ? value : null
  const [f, setF] = useState<Partial<Line>>({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!value) return
    setErr(null)
    setF(l ?? { line_type: 'sewing', operators: 25, helpers: 4, machines: 28, shifts: 1, shift_hours: 8, efficiency_pct: 60, daily_capacity: 0, is_active: true })
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!value) return null
  const set = (k: keyof Line, v: unknown) => setF((x) => ({ ...x, [k]: v }))
  const sample = f.line_type === 'sewing' ? dailyTarget({ operators: Number(f.operators) || 0, shifts: Number(f.shifts) || 1, shift_hours: Number(f.shift_hours) || 8, efficiency_pct: Number(f.efficiency_pct) || 60, daily_capacity: 0 }, 15) : 0
  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      size="lg"
      title={l ? l.name : 'Add line / work-centre'}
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
                if (!f.code?.trim() || !f.name?.trim()) throw new Error('Enter code and name')
                await saveLine(l?.id ?? null, f)
                onSaved('Line saved')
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
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Code" required>
          <input value={f.code ?? ''} onChange={(e) => set('code', e.target.value)} className="input" placeholder="L3" />
        </Field>
        <Field label="Name" required>
          <input value={f.name ?? ''} onChange={(e) => set('name', e.target.value)} className="input" placeholder="Sewing line 3" />
        </Field>
        <Field label="Type">
          <select value={f.line_type} onChange={(e) => set('line_type', e.target.value)} className="input-select w-full">
            {LINE_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Floor">
          <input value={f.floor ?? ''} onChange={(e) => set('floor', e.target.value)} className="input" placeholder="First floor" />
        </Field>
        <Field label="Supervisor">
          <input value={f.supervisor ?? ''} onChange={(e) => set('supervisor', e.target.value)} className="input" placeholder="e.g. Ramesh" />
        </Field>
        <Field label="Operators">
          <input type="number" min={0} value={f.operators ?? 0} onChange={(e) => set('operators', e.target.value)} className="input" />
        </Field>
        <Field label="Helpers">
          <input type="number" min={0} value={f.helpers ?? 0} onChange={(e) => set('helpers', e.target.value)} className="input" />
        </Field>
        <Field label="Machines">
          <input type="number" min={0} value={f.machines ?? 0} onChange={(e) => set('machines', e.target.value)} className="input" />
        </Field>
        <Field label="Shifts / day">
          <select value={f.shifts ?? 1} onChange={(e) => set('shifts', Number(e.target.value))} className="input-select w-full">
            {[1, 2, 3].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </Field>
        <Field label="Hours / shift">
          <input type="number" min={1} step="0.5" value={f.shift_hours ?? 8} onChange={(e) => set('shift_hours', e.target.value)} className="input" />
        </Field>
        <Field label="Efficiency %" hint="Average achieved efficiency of this line">
          <input type="number" min={1} max={150} value={f.efficiency_pct ?? 60} onChange={(e) => set('efficiency_pct', e.target.value)} className="input" />
        </Field>
        <Field label="Daily capacity (pcs)" hint={f.line_type === 'sewing' ? 'Used only when the style has no SMV' : 'Cutting / finishing pcs per day'}>
          <input type="number" min={0} value={f.daily_capacity ?? 0} onChange={(e) => set('daily_capacity', e.target.value)} className="input" />
        </Field>
        <label className="flex items-center gap-2 pt-7 text-sm">
          <input type="checkbox" checked={f.is_active ?? true} onChange={(e) => set('is_active', e.target.checked)} /> Active
        </label>
        {f.line_type === 'sewing' && (
          <p className="rounded-xl bg-white p-3 text-sm ring-1 ring-linen-200 sm:col-span-3">
            Capacity: {f.operators || 0} × {f.shifts || 1} × {f.shift_hours || 8} h × 60 = <b>{nf((Number(f.operators) || 0) * (Number(f.shifts) || 1) * (Number(f.shift_hours) || 8) * 60)} minutes/day</b>. At SMV 15 and {f.efficiency_pct || 60}% efficiency ≈{' '}
            <b>{nf(sample)} pcs/day</b>.
          </p>
        )}
        <ErrorBox text={err} className="sm:col-span-3" />
      </div>
    </Modal>
  )
}

/* ---------------- Calendar ---------------- */

function CalendarTab({ hol, off, canEdit, onChanged, onError }: { hol: Holiday[]; off: number[]; canEdit: boolean; onChanged: (m: string) => void; onError: (m: string) => void }) {
  const [d, setD] = useState('')
  const [n, setN] = useState('')
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
      <div className="rounded-2xl bg-linen-50 p-5 ring-1 ring-linen-200">
        <p className="flex items-center gap-2 font-semibold">
          <CalendarDays size={17} /> Weekly off
        </p>
        <p className="mt-2 text-sm">{off.map((x) => DOW[x]).join(', ') || 'None'}</p>
        <p className="mt-1 text-xs text-text-muted">Plans skip weekly offs and holidays when working out the finish date. Weekly off is a company setting (weekly_off_days) kept by the Super Admin.</p>
      </div>
      <div className="rounded-2xl bg-linen-50 p-5 ring-1 ring-linen-200">
        <p className="font-semibold">Holidays ({hol.length})</p>
        {canEdit && (
          <div className="mt-3 flex flex-wrap gap-2">
            <input type="date" value={d} onChange={(e) => setD(e.target.value)} className="input !w-44" />
            <input value={n} onChange={(e) => setN(e.target.value)} className="input !w-56" placeholder="e.g. Holi" />
            <button
              onClick={async () => {
                if (!d || !n.trim()) return onError('Enter date and name')
                try {
                  await addHoliday(d, n)
                  setD('')
                  setN('')
                  onChanged('Holiday added')
                } catch (e) {
                  onError(e instanceof Error ? e.message : 'Failed')
                }
              }}
              className="btn-primary"
            >
              <Plus size={15} /> Add
            </button>
          </div>
        )}
        <ul className="mt-3 divide-y divide-linen-200 text-sm">
          {hol.map((h) => (
            <li key={h.holiday_date} className="flex items-center gap-3 py-2">
              <span className="w-28 tabular-nums">{formatDate(h.holiday_date)}</span>
              <span className="text-text-muted">{DOW[new Date(h.holiday_date + 'T00:00:00').getDay()]}</span>
              <span className="flex-1">{h.name}</span>
              {canEdit && (
                <button
                  onClick={async () => {
                    try {
                      await deleteHoliday(h.holiday_date)
                      onChanged('Holiday removed')
                    } catch (e) {
                      onError(e instanceof Error ? e.message : 'Failed')
                    }
                  }}
                  className="text-red-600"
                  aria-label="Remove"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </li>
          ))}
          {hol.length === 0 && <li className="py-2 text-text-muted">No holidays added.</li>}
        </ul>
      </div>
    </div>
  )
}

/* ---------------- Operation bulletin ---------------- */

type OpRow = { operation: string; machine: string; smv: string; operators: string }
function OperationsTab({ styles, lines, canEdit, onSaved }: { styles: ProdStyle[]; lines: Line[]; canEdit: boolean; onSaved: (m: string) => void }) {
  const [sid, setSid] = useState('')
  const [rows, setRows] = useState<OpRow[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    setRows([])
    if (!sid) return
    fetchOperations(sid).then((ops: Operation[]) => setRows(ops.map((o) => ({ operation: o.operation, machine: o.machine ?? '', smv: String(o.smv), operators: String(o.operators) }))))
  }, [sid])
  const total = rows.reduce((t, r) => t + (Number(r.smv) || 0), 0)
  const ops = rows.reduce((t, r) => t + (Number(r.operators) || 0), 0)
  const sew = lines.filter((l) => l.is_active && l.line_type === 'sewing')
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select value={sid} onChange={(e) => setSid(e.target.value)} className="input-select sm:w-[460px]">
          <option value="">Select order style…</option>
          {styles.map((s) => (
            <option key={s.order_style_id} value={s.order_style_id}>
              {s.order_no} · {s.style_no} — {s.description ?? ''} {s.smv ? `(SMV ${s.smv})` : ''}
            </option>
          ))}
        </select>
      </div>
      {sid && (
        <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr>
                <Th>#</Th>
                <Th>Operation</Th>
                <Th>Machine</Th>
                <Th right>SMV (min)</Th>
                <Th right>Operators</Th>
                <Th right>Pcs/hour @100%</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-t border-linen-200">
                  <td className="px-3 py-1.5 text-text-muted">{i + 1}</td>
                  <td className="px-3 py-1.5">
                    <input value={r.operation} disabled={!canEdit} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, operation: e.target.value } : y)))} className="input !py-1.5 text-sm" placeholder="e.g. Collar attach" />
                  </td>
                  <td className="px-3 py-1.5">
                    <input value={r.machine} disabled={!canEdit} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, machine: e.target.value } : y)))} className="input !w-28 !py-1.5 text-sm" placeholder="SNLS" />
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <input type="number" min={0} step="any" value={r.smv} disabled={!canEdit} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, smv: e.target.value } : y)))} className="input !w-24 !py-1.5 text-right text-sm" />
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <input type="number" min={0} step="0.5" value={r.operators} disabled={!canEdit} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, operators: e.target.value } : y)))} className="input !w-20 !py-1.5 text-right text-sm" />
                  </td>
                  <td className="px-3 py-1.5 text-right text-xs tabular-nums">{Number(r.smv) > 0 ? nf(((Number(r.operators) || 1) * 60) / Number(r.smv)) : '—'}</td>
                  <td className="px-3 py-1.5 text-right">
                    {canEdit && (
                      <button onClick={() => setRows((x) => x.filter((_, j) => j !== i))} className="text-red-600" aria-label="Remove">
                        <Trash2 size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              <tr className="border-t border-linen-300 font-semibold">
                <td />
                <td className="px-3 py-2">Total</td>
                <td />
                <td className="px-3 py-2 text-right tabular-nums">{total.toFixed(2)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{ops}</td>
                <td colSpan={2} />
              </tr>
            </tbody>
          </table>
          <div className="flex flex-wrap items-center gap-3 border-t border-linen-200 p-3">
            {canEdit && (
              <button onClick={() => setRows((x) => [...x, { operation: '', machine: '', smv: '', operators: '1' }])} className="btn-ghost !py-1.5 text-sm">
                <Plus size={14} /> Add operation
              </button>
            )}
            {total > 0 &&
              sew.map((l) => (
                <span key={l.id} className="rounded-lg bg-white px-2.5 py-1 text-xs ring-1 ring-linen-200">
                  {l.name}: <b>{nf(dailyTarget(l, total))}/day</b> ({nf(dailyTarget(l, total) / (l.shifts * l.shift_hours))}/hour)
                </span>
              ))}
            {canEdit && (
              <button
                onClick={async () => {
                  setBusy(true)
                  setErr(null)
                  try {
                    await saveOperations(sid, rows.map((r, i) => ({ seq: i + 1, operation: r.operation, machine: r.machine, smv: Number(r.smv) || 0, operators: Number(r.operators) || 1 })))
                    onSaved(`Operation bulletin saved · SMV ${total.toFixed(2)}`)
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : 'Could not save')
                  } finally {
                    setBusy(false)
                  }
                }}
                disabled={busy}
                className="btn-primary ml-auto !py-1.5 text-sm"
              >
                {busy && <Spinner />} Save bulletin
              </button>
            )}
          </div>
          <ErrorBox text={err} className="m-3" />
        </section>
      )}
    </div>
  )
}
