import { AlertCircle, Download, Plus, RefreshCw, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Empty, Pill, Tabs, Th } from '../../components/purchase/Bits'
import Modal from '../../components/ui/Modal'
import { ErrorBox, Field, Spinner } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatDate, todayISO } from '../../lib/enquiries'
import {
  CUT_CREATE_ROLES,
  CUT_STATUSES,
  PROD_CHANGED,
  QC_STATUSES,
  createCutOrder,
  cutSoFar,
  fetchBundles,
  fetchCutOrders,
  fetchPlans,
  fetchProdStyles,
  nf,
  type Bundle,
  type CutOrder,
  type Plan,
  type ProdStyle,
} from '../../lib/production'
import { downloadCSV } from '../../lib/reports'

type Tab = 'orders' | 'plan' | 'bundles'

/** PDF Page 7 — Module 9: Cutting Department Management */
export default function CuttingPage() {
  const { profile } = useAuth()
  const canCreate = CUT_CREATE_ROLES.includes(profile?.role?.code ?? '')
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'orders'
  const [cuts, setCuts] = useState<CutOrder[]>([])
  const [styles, setStyles] = useState<ProdStyle[]>([])
  const [plans, setPlans] = useState<Plan[]>([])
  const [bundles, setBundles] = useState<Bundle[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [statusF, setStatusF] = useState('')
  const [bStatus, setBStatus] = useState('cut')
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [c, s, p, b] = await Promise.all([fetchCutOrders(), fetchProdStyles(), fetchPlans(), fetchBundles({})])
      setCuts(c)
      setStyles(s)
      setPlans(p)
      setBundles(b)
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

  const sm = useMemo(() => new Map(styles.map((s) => [s.order_style_id, s])), [styles])
  const t = q.trim().toLowerCase()
  const list = cuts.filter((c) => {
    const s = sm.get(c.order_style_id)
    return (!statusF || c.status === statusF || (statusF === 'qc' && c.status === 'cut' && c.qc_status !== 'passed')) && (!t || [c.cut_no, c.color, s?.order_no, s?.style_no, s?.buyer_name].some((x) => (x ?? '').toLowerCase().includes(t)))
  })
  const tot = (c: CutOrder) => c.output.reduce((a, o) => ({ planned: a.planned + o.planned_qty, cut: a.cut + o.cut_qty, rej: a.rej + o.rejected_qty }), { planned: 0, cut: 0, rej: 0 })
  const pendingQc = cuts.filter((c) => c.status === 'cut' && c.qc_status !== 'passed').length
  const waiting = bundles.filter((b) => b.status === 'cut')

  const tabs: [Tab, string][] = [
    ['orders', `Cut orders (${cuts.filter((c) => c.status !== 'cancelled').length})`],
    ['plan', 'Order vs cut (colour × size)'],
    ['bundles', `Bundles (${waiting.length} waiting for sewing)`],
  ]

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Cutting</h2>
          <p className="mt-1 text-sm text-text-muted">
            Cut plan → roll issue → lay / marker → cutting → bundles → QC → sewing handover ·{' '}
            <span className={pendingQc ? 'font-semibold text-marigold-600' : ''}>{pendingQc} waiting for QC</span>
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="btn-ghost" aria-label="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          <button
            onClick={() =>
              downloadCSV(
                `Cutting_${todayISO()}.csv`,
                ['Cut no', 'Order', 'Style', 'Colour', 'Plies', 'Planned', 'Cut', 'Rejected', 'Good', 'Fabric used', 'Remnant', 'Cut date', 'Status', 'QC'],
                list.map((c) => {
                  const s = sm.get(c.order_style_id)
                  const x = tot(c)
                  return [c.cut_no, s?.order_no, s?.style_no, c.color, c.plies, x.planned, x.cut, x.rej, x.cut - x.rej, c.fabric_used, c.remnant_qty, c.cut_date, c.status, c.qc_status]
                }),
              )
            }
            className="btn-ghost"
          >
            <Download size={16} /> Export CSV
          </button>
          {canCreate && (
            <button onClick={() => setCreating(true)} className="btn-primary">
              <Plus size={16} /> New cut order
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
          {tab === 'orders' && (
            <>
              <div className="flex flex-wrap gap-2">
                <div className="flex items-center gap-2 rounded-xl border border-linen-300 bg-white px-3 sm:w-72">
                  <Search size={16} className="text-text-muted" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cut no, order, style, colour…" className="w-full bg-transparent py-2 text-sm outline-none" />
                </div>
                <select value={statusF} onChange={(e) => setStatusF(e.target.value)} className="input-select">
                  <option value="">All statuses</option>
                  <option value="qc">Waiting for QC</option>
                  {CUT_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
                {list.length === 0 ? (
                  <Empty text={canCreate ? 'No cut orders yet. Click “New cut order”.' : 'No cut orders yet.'} />
                ) : (
                  <table className="w-full min-w-[1000px] text-sm">
                    <thead>
                      <tr>
                        <Th>Cut order</Th>
                        <Th>Order · style</Th>
                        <Th>Colour · ratio</Th>
                        <Th right>Planned</Th>
                        <Th right>Cut · rejected</Th>
                        <Th right>Fabric</Th>
                        <Th>Status</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((c) => {
                        const s = sm.get(c.order_style_id)
                        const x = tot(c)
                        return (
                          <tr key={c.id} onClick={() => navigate(`/cutting/${c.id}`)} className="cursor-pointer border-t border-linen-200 hover:bg-white/70">
                            <td className="px-3 py-2.5">
                              <p className="font-mono text-[13px] font-semibold text-ink-800">{c.cut_no}</p>
                              <p className="text-xs text-text-muted">{c.cut_date ? `Cut ${formatDate(c.cut_date)}` : `Created ${formatDate(c.created_at)}`}</p>
                            </td>
                            <td className="px-3 py-2.5">
                              <p className="font-mono text-[13px]">
                                {s?.order_no} · {s?.style_no}
                              </p>
                              <p className="max-w-[220px] truncate text-xs text-text-muted">{s?.buyer_name}</p>
                            </td>
                            <td className="px-3 py-2.5">
                              <b>{c.color}</b>
                              <span className="block text-xs text-text-muted">
                                {Object.entries(c.ratio)
                                  .map(([k, v]) => `${k}:${v}`)
                                  .join(' ')}{' '}
                                × {c.plies} plies
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums">{nf(x.planned)}</td>
                            <td className="px-3 py-2.5 text-right tabular-nums">
                              {c.status === 'planned' || c.status === 'spreading' ? (
                                '—'
                              ) : (
                                <>
                                  <b>{nf(x.cut)}</b> · <span className={x.rej ? 'text-red-700' : ''}>{nf(x.rej)}</span>
                                </>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right text-xs tabular-nums">{c.fabric_used != null ? `${nf(c.fabric_used, 1)} m` : '—'}</td>
                            <td className="px-3 py-2.5">
                              <div className="flex flex-wrap gap-1">
                                <Pill list={CUT_STATUSES} value={c.status} />
                                {['cut', 'handed_over'].includes(c.status) && <Pill list={QC_STATUSES} value={c.qc_status} />}
                              </div>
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

          {tab === 'plan' && (
            <div className="space-y-4">
              {styles
                .filter((s) => !['shipped', 'closed'].includes(s.order_status))
                .map((s) => (
                  <div key={s.order_style_id} className="overflow-x-auto rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
                    <p className="text-sm">
                      <b className="font-mono">
                        {s.order_no} · {s.style_no}
                      </b>{' '}
                      — {s.description} · {s.buyer_name} · ex-factory {formatDate(s.ex_factory_date)}
                      {plans.some((p) => p.order_style_id === s.order_style_id && p.process === 'cutting' && p.status !== 'cancelled') && (
                        <span className="ml-2 rounded-full bg-ink-50 px-2 py-0.5 text-xs text-ink-700">
                          Cutting plan{' '}
                          {plans
                            .filter((p) => p.order_style_id === s.order_style_id && p.process === 'cutting' && p.status !== 'cancelled')
                            .map((p) => `${formatDate(p.planned_start)}–${formatDate(p.planned_finish)}`)
                            .join(', ')}
                        </span>
                      )}
                    </p>
                    <table className="mt-2 text-sm">
                      <thead>
                        <tr className="text-xs text-text-muted">
                          <th className="pr-4 text-left font-medium">Colour</th>
                          {s.sizes.map((z) => (
                            <th key={z} className="px-3 text-right font-semibold">
                              {z}
                            </th>
                          ))}
                          <th className="pl-4 text-right font-medium">Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {s.colors.map((col) => {
                          const done = cutSoFar(cuts, s.order_style_id, col)
                          const ord = s.qty_breakdown[col] ?? {}
                          const sumO = s.sizes.reduce((a, z) => a + (ord[z] ?? 0), 0)
                          const sumC = s.sizes.reduce((a, z) => a + (done[z] ?? 0), 0)
                          return (
                            <tr key={col} className="border-t border-linen-200">
                              <td className="py-1.5 pr-4 font-medium">{col}</td>
                              {s.sizes.map((z) => {
                                const o = ord[z] ?? 0
                                const d = done[z] ?? 0
                                return (
                                  <td key={z} className="px-3 py-1.5 text-right tabular-nums">
                                    <span className={d >= o && o > 0 ? 'font-semibold text-emerald-700' : d > 0 ? 'text-ink-700' : 'text-text-muted'}>{nf(d)}</span>
                                    <span className="text-text-muted"> / {nf(o)}</span>
                                  </td>
                                )
                              })}
                              <td className="py-1.5 pl-4 text-right font-semibold tabular-nums">
                                {nf(sumC)} / {nf(sumO)} <span className="text-xs font-normal text-text-muted">({sumO ? Math.round((sumC / sumO) * 100) : 0}%)</span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                    <p className="mt-1 text-xs text-text-muted">Cut (good) or planned in open cut orders / order quantity</p>
                  </div>
                ))}
              {styles.length === 0 && <Empty text="No confirmed orders yet." />}
            </div>
          )}

          {tab === 'bundles' && (
            <>
              <div className="flex flex-wrap gap-2">
                <select value={bStatus} onChange={(e) => setBStatus(e.target.value)} className="input-select">
                  <option value="cut">Waiting for sewing</option>
                  <option value="issued">Issued to sewing line</option>
                  <option value="sewn">Sewn</option>
                  <option value="">All</option>
                </select>
              </div>
              <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
                {bundles.filter((b) => !bStatus || b.status === bStatus).length === 0 ? (
                  <Empty text="No bundles." />
                ) : (
                  <table className="w-full min-w-[820px] text-sm">
                    <thead>
                      <tr>
                        <Th>Bundle</Th>
                        <Th>Style</Th>
                        <Th>Colour · size</Th>
                        <Th>Shade · lot</Th>
                        <Th right>Qty</Th>
                        <Th>Line</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {bundles
                        .filter((b) => !bStatus || b.status === bStatus)
                        .map((b) => (
                          <tr key={b.id} onClick={() => navigate(`/cutting/${b.cut_order_id}`)} className="cursor-pointer border-t border-linen-200 hover:bg-white/70">
                            <td className="px-3 py-2 font-mono text-[13px]">{b.bundle_no}</td>
                            <td className="px-3 py-2 font-mono text-xs">{sm.get(b.order_style_id)?.style_no}</td>
                            <td className="px-3 py-2">
                              {b.color} · <b>{b.size}</b>
                            </td>
                            <td className="px-3 py-2 text-xs">
                              {b.shade ?? '—'} · {b.lot_no ?? '—'}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">{b.qty}</td>
                            <td className="px-3 py-2 text-xs">{b.line?.name ?? '—'}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                )}
              </section>
            </>
          )}
        </>
      )}

      <NewCutModal open={creating} styles={styles} cuts={cuts} plans={plans} onClose={() => setCreating(false)} onDone={(id) => navigate(`/cutting/${id}`)} />
    </div>
  )
}

function NewCutModal({ open, styles, cuts, plans, onClose, onDone }: { open: boolean; styles: ProdStyle[]; cuts: CutOrder[]; plans: Plan[]; onClose: () => void; onDone: (id: string) => void }) {
  const [f, setF] = useState({ order_style_id: '', color: '', plies: '', marker_ref: '', marker_length: '', marker_width: '', marker_efficiency: '', bundle_size: '20', remarks: '', plan_id: '' })
  const [ratio, setRatio] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (open) {
      setF({ order_style_id: '', color: '', plies: '', marker_ref: '', marker_length: '', marker_width: '', marker_efficiency: '', bundle_size: '20', remarks: '', plan_id: '' })
      setRatio({})
      setErr(null)
    }
  }, [open])
  if (!open) return null
  const s = styles.find((x) => x.order_style_id === f.order_style_id)
  const done = s && f.color ? cutSoFar(cuts, s.order_style_id, f.color) : {}
  const ord = s && f.color ? (s.qty_breakdown[f.color] ?? {}) : {}
  const plies = Number(f.plies) || 0
  const total = s ? s.sizes.reduce((t, z) => t + (Number(ratio[z]) || 0) * plies, 0) : 0
  const ratioSum = s ? s.sizes.reduce((t, z) => t + (Number(ratio[z]) || 0), 0) : 0
  const cutPlans = s ? plans.filter((p) => p.order_style_id === s.order_style_id && p.process === 'cutting' && p.status !== 'cancelled') : []
  // Suggest: balance ka sabse chhota common multiple — simple: plies = max(balance[size] / ratio[size])
  const suggest = s && ratioSum ? Math.max(0, ...s.sizes.filter((z) => Number(ratio[z]) > 0).map((z) => Math.ceil(Math.max(0, (ord[z] ?? 0) - (done[z] ?? 0)) / Number(ratio[z])))) : 0

  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      size="lg"
      title="New cut order"
      subtitle="One colour per cut order · planned qty = size ratio × plies"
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
                const id = await createCutOrder({ ...f, ratio: Object.fromEntries(Object.entries(ratio).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Number(v)])) })
                onDone(id)
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Could not create')
                setBusy(false)
              }
            }}
            disabled={busy}
            className="btn-primary"
          >
            {busy && <Spinner />} Create cut order
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Order · style" required className="sm:col-span-2">
            <select value={f.order_style_id} onChange={(e) => (setF({ ...f, order_style_id: e.target.value, color: '', plan_id: '' }), setRatio({}))} className="input-select w-full">
              <option value="">Select…</option>
              {styles
                .filter((x) => !['shipped', 'closed'].includes(x.order_status))
                .map((x) => (
                  <option key={x.order_style_id} value={x.order_style_id}>
                    {x.order_no} · {x.style_no} — {x.description ?? ''}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Colour" required>
            <select value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} className="input-select w-full" disabled={!s}>
              <option value="">Select…</option>
              {s?.colors.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
        </div>

        {s && f.color && (
          <div className="overflow-x-auto rounded-xl bg-white p-3 ring-1 ring-linen-200">
            <table className="text-sm">
              <thead>
                <tr className="text-xs text-text-muted">
                  <th className="pr-4 text-left font-medium" />
                  {s.sizes.map((z) => (
                    <th key={z} className="px-2 text-center font-semibold text-text-strong">
                      {z}
                    </th>
                  ))}
                  <th className="pl-3 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="py-1 pr-4 text-xs text-text-muted">Order qty</td>
                  {s.sizes.map((z) => (
                    <td key={z} className="px-2 text-center tabular-nums">
                      {nf(ord[z] ?? 0)}
                    </td>
                  ))}
                  <td className="pl-3 text-right tabular-nums">{nf(s.sizes.reduce((t, z) => t + (ord[z] ?? 0), 0))}</td>
                </tr>
                <tr>
                  <td className="py-1 pr-4 text-xs text-text-muted">Already cut / planned</td>
                  {s.sizes.map((z) => (
                    <td key={z} className="px-2 text-center tabular-nums text-text-muted">
                      {nf(done[z] ?? 0)}
                    </td>
                  ))}
                  <td />
                </tr>
                <tr>
                  <td className="py-1 pr-4 text-xs font-semibold">Size ratio (pcs per ply)</td>
                  {s.sizes.map((z) => (
                    <td key={z} className="px-1">
                      <input type="number" min={0} value={ratio[z] ?? ''} onChange={(e) => setRatio((r) => ({ ...r, [z]: e.target.value }))} className="input !w-16 !px-2 !py-1 text-center text-sm" />
                    </td>
                  ))}
                  <td className="pl-3 text-right text-xs">= {ratioSum} pcs/ply</td>
                </tr>
                <tr className="border-t border-linen-200">
                  <td className="py-1 pr-4 text-xs font-semibold">This cut (ratio × plies)</td>
                  {s.sizes.map((z) => {
                    const v = (Number(ratio[z]) || 0) * plies
                    const over = v + (done[z] ?? 0) > (ord[z] ?? 0) * 1.03
                    return (
                      <td key={z} className={`px-2 text-center font-semibold tabular-nums ${over ? 'text-orange-700' : ''}`}>
                        {nf(v)}
                      </td>
                    )
                  })}
                  <td className="pl-3 text-right font-semibold tabular-nums">{nf(total)}</td>
                </tr>
              </tbody>
            </table>
            {suggest > 0 && (
              <p className="mt-2 text-xs text-text-muted">
                To cut the balance with this ratio you need about <b>{suggest} plies</b>.{' '}
                <button onClick={() => setF({ ...f, plies: String(suggest) })} className="text-ink-700 underline">
                  Use {suggest}
                </button>{' '}
                Orange = more than order + 3%.
              </p>
            )}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Plies (layers)" required>
            <input type="number" min={1} value={f.plies} onChange={(e) => setF({ ...f, plies: e.target.value })} className="input" />
          </Field>
          <Field label="Marker ref">
            <input value={f.marker_ref} onChange={(e) => setF({ ...f, marker_ref: e.target.value })} className="input" placeholder="MK-KUR-01" />
          </Field>
          <Field label="Marker length (m)" hint={Number(f.marker_length) && ratioSum ? `≈ ${(Number(f.marker_length) / ratioSum).toFixed(2)} m per pc` : undefined}>
            <input type="number" min={0} step="any" value={f.marker_length} onChange={(e) => setF({ ...f, marker_length: e.target.value })} className="input" />
          </Field>
          <Field label="Marker width">
            <input value={f.marker_width} onChange={(e) => setF({ ...f, marker_width: e.target.value })} className="input" placeholder='44"' />
          </Field>
          <Field label="Marker efficiency %">
            <input type="number" min={0} max={100} value={f.marker_efficiency} onChange={(e) => setF({ ...f, marker_efficiency: e.target.value })} className="input" />
          </Field>
          <Field label="Bundle size (pcs)" hint="Pieces per bundle ticket">
            <input type="number" min={1} value={f.bundle_size} onChange={(e) => setF({ ...f, bundle_size: e.target.value })} className="input" />
          </Field>
          {cutPlans.length > 0 && (
            <Field label="Cutting plan (PPC)" className="sm:col-span-2">
              <select value={f.plan_id} onChange={(e) => setF({ ...f, plan_id: e.target.value })} className="input-select w-full">
                <option value="">—</option>
                {cutPlans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.plan_no} · {p.line?.name} · {formatDate(p.planned_start)}–{formatDate(p.planned_finish)}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Remarks" className="sm:col-span-3">
            <input value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} className="input" />
          </Field>
        </div>
        <ErrorBox text={err} />
      </div>
    </Modal>
  )
}
