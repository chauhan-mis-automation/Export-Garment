import { motion } from 'framer-motion'
import { AlertCircle, Download, Layers, Plus, RefreshCw, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import {
  BOM_CHANGED,
  BOM_EDIT_ROLES,
  BOM_STATUSES,
  COMPONENT_TYPES,
  COST_VIEW_ROLES,
  bomStatusLabel,
  costCalc,
  createBom,
  fetchAllBoms,
  fetchBomStyles,
  fetchStylePrices,
  fmtQty,
  lineCalc,
  type Bom,
  type BomStyle,
} from '../../lib/bom'
import { formatDate, todayISO } from '../../lib/enquiries'
import { money } from '../../lib/quotations'
import { downloadCSV } from '../../lib/reports'

type Tab = 'register' | 'consumption' | 'costing' | 'actual' | 'profit'

export function BomStatusBadge({ status }: { status: string | null }) {
  if (!status) return <span className="rounded-full bg-orange-50 px-2.5 py-1 text-xs font-medium text-orange-700">No BOM</span>
  const s = BOM_STATUSES.find((x) => x.value === status)
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${s?.cls ?? ''}`}>{s?.label ?? status}</span>
}

const pct = (n: number | null) => (n == null ? '—' : `${n.toFixed(1)}%`)

/** PDF Page 5 (Module 5) + Page 14 reports: BOM, Consumption Sheet, Costing Sheet, Estimated vs Actual, Profitability */
export default function BomPage() {
  const { profile } = useAuth()
  const role = profile?.role?.code ?? ''
  const canEdit = BOM_EDIT_ROLES.includes(role)
  const canCost = COST_VIEW_ROLES.includes(role)
  const navigate = useNavigate()
  const { toast, show } = useToast()
  const [tab, setTab] = useState<Tab>('register')
  const [styles, setStyles] = useState<BomStyle[]>([])
  const [boms, setBoms] = useState<Bom[]>([])
  const [prices, setPrices] = useState<Record<string, { price: number | null; currency: string }>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const [creating, setCreating] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [s, b] = await Promise.all([fetchBomStyles(), fetchAllBoms()])
      setStyles(s)
      setBoms(b)
      if (canCost) setPrices(await fetchStylePrices(Array.from(new Set(s.map((x) => x.order_id)))))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load')
    } finally {
      setLoading(false)
    }
  }, [canCost])
  useEffect(() => {
    load()
    window.addEventListener(BOM_CHANGED, load)
    return () => window.removeEventListener(BOM_CHANGED, load)
  }, [load])

  const live = useMemo(() => styles.filter((s) => !['closed'].includes(s.order_status)), [styles])
  const byId = useMemo(() => Object.fromEntries(boms.map((b) => [b.id, b])), [boms])

  /** Reports: approved BOM ho to wahi, warna latest */
  const rows = useMemo(
    () =>
      live
        .map((s) => {
          const b = (s.approved_bom_id && byId[s.approved_bom_id]) || (s.bom_id && byId[s.bom_id]) || null
          const pr = prices[s.order_style_id]
          return { s, b, c: b ? costCalc(b.lines, b.cost, s.qty_breakdown, s.total_qty, pr?.price ?? null) : null }
        })
        .filter((x) => {
          const t = q.trim().toLowerCase()
          if (t && ![x.s.order_no, x.s.style_no, x.s.buyer_name, x.s.description ?? '', x.s.bom_no ?? ''].some((v) => v.toLowerCase().includes(t))) return false
          if (filter === 'none') return !x.s.bom_status
          if (filter !== 'all') return x.s.bom_status === filter
          return true
        }),
    [live, byId, prices, q, filter],
  )

  const counts = useMemo(() => {
    const m: Record<string, number> = { none: 0 }
    live.forEach((s) => (s.bom_status ? (m[s.bom_status] = (m[s.bom_status] ?? 0) + 1) : m.none++))
    return m
  }, [live])

  const profit = useMemo(() => {
    const m = new Map<string, { order_no: string; order_id: string; buyer: string; ccy: string; styles: number; approved: number; revenue: number; cost: number; actual: number; actualPartial: boolean; missing: number }>()
    rows.forEach(({ s, c }) => {
      const r = m.get(s.order_id) ?? { order_no: s.order_no, order_id: s.order_id, buyer: s.buyer_name, ccy: s.currency, styles: 0, approved: 0, revenue: 0, cost: 0, actual: 0, actualPartial: false, missing: 0 }
      r.styles++
      if (s.approved_bom_id) r.approved++
      if (c && c.price != null) {
        r.revenue += c.revenue ?? 0
        r.cost += c.costTotal
        r.actual += (c.actualCostSell ?? c.costSell) * c.qty
        if (!c.actualComplete) r.actualPartial = true
      } else r.missing++
      m.set(s.order_id, r)
    })
    return Array.from(m.values())
  }, [rows])

  async function create(s: BomStyle) {
    setCreating(s.order_style_id)
    try {
      const id = await createBom(s.order_style_id, s.order_id)
      navigate(`/bom/${id}`, { state: { toast: 'BOM created — add the materials' } })
    } catch (e) {
      show('error', e instanceof Error ? e.message : 'Could not create')
      setCreating(null)
    }
  }

  function exportCSV() {
    const st = todayISO()
    if (tab === 'consumption')
      return downloadCSV(
        `Consumption_Sheet_${st}.csv`,
        ['Order', 'Style', 'BOM', 'Status', 'Component', 'Item', 'Specification', 'UOM', 'Consumption/pc', 'Wastage %', 'Applies to', 'Order qty', 'Base qty', 'Required qty', 'Actual qty', 'Variance', 'Supplier'],
        rows.flatMap(({ s, b }) =>
          (b?.lines ?? []).map((l) => {
            const x = lineCalc(l, s.qty_breakdown)
            return [
              s.order_no,
              s.style_no,
              b ? `${b.bom_no} Rev ${b.revision_no}` : '',
              b ? bomStatusLabel(b.status) : '',
              COMPONENT_TYPES.find((t) => t.value === l.component_type)?.label,
              l.item_name,
              l.specification,
              l.uom,
              l.consumption,
              l.wastage_pct,
              [l.applies_colors.join('/'), l.applies_sizes.join('/')].filter(Boolean).join(' · ') || 'All',
              x.orderQty,
              x.base,
              x.required,
              l.actual_qty,
              x.variance,
              l.supplier,
            ]
          }),
        ),
      )
    if (tab === 'costing')
      return downloadCSV(
        `Costing_Sheet_${st}.csv`,
        ['Order', 'Style', 'BOM', 'Status', 'Qty', 'Material ccy', 'Fabric/pc', 'Trims/pc', 'Packing material/pc', 'CMT & other/pc', 'Overhead/pc', 'Cost/pc (material ccy)', 'Selling ccy', 'Exchange rate', 'Cost/pc', 'Target price', 'Order price', 'Gross margin/pc', 'Gross margin %'],
        rows.filter((x) => x.b && x.c).map(({ s, b, c }) => [s.order_no, s.style_no, `${b!.bom_no} Rev ${b!.revision_no}`, bomStatusLabel(b!.status), c!.qty, b!.material_currency, c!.fabric, c!.trims, c!.packingMat, c!.cmt, c!.overhead, c!.costMat, s.currency, b!.cost?.exchange_rate, c!.costSell, c!.target, c!.price, c!.gm, c!.gmPct?.toFixed(1)]),
      )
    if (tab === 'actual')
      return downloadCSV(
        `Estimated_vs_Actual_Cost_${st}.csv`,
        ['Order', 'Style', 'Qty', 'Est. material/pc', 'Actual material/pc', 'Est. cost/pc', 'Actual cost/pc', 'Variance/pc', 'Est. GM %', 'Actual GM %', 'Actuals complete'],
        rows.filter((x) => x.c).map(({ s, c }) => [s.order_no, s.style_no, c!.qty, r(c!.fabric + c!.trims + c!.packingMat), c!.actualMaterial, c!.costSell, c!.actualCostSell, c!.actualCostSell == null ? '' : r(c!.actualCostSell - c!.costSell), c!.gmPct?.toFixed(1), c!.actualGmPct?.toFixed(1), c!.actualComplete ? 'Yes' : 'Partial']),
      )
    if (tab === 'profit')
      return downloadCSV(
        `Order_Profitability_${st}.csv`,
        ['Order', 'Buyer', 'Currency', 'Styles', 'Approved BOMs', 'Revenue', 'Estimated cost', 'Gross margin', 'Gross margin %', 'Actual cost', 'Actual GM %'],
        profit.map((p) => [p.order_no, p.buyer, p.ccy, p.styles, p.approved, r(p.revenue), r(p.cost), r(p.revenue - p.cost), p.revenue ? (((p.revenue - p.cost) / p.revenue) * 100).toFixed(1) : '', r(p.actual), p.revenue ? (((p.revenue - p.actual) / p.revenue) * 100).toFixed(1) : '']),
      )
    return downloadCSV(
      `BOM_Register_${st}.csv`,
      ['Order', 'Buyer', 'Style', 'Description', 'Qty', 'Ex-factory', 'BOM', 'Revision', 'Status'],
      rows.map(({ s }) => [s.order_no, s.buyer_name, s.style_no, s.description, s.total_qty, s.ex_factory_date, s.bom_no, s.revision_no, s.bom_status ? bomStatusLabel(s.bom_status) : 'No BOM']),
    )
  }

  const tabs: [Tab, string][] = [
    ['register', 'BOM register'],
    ['consumption', 'Consumption sheet'],
    ...(canCost
      ? ([
          ['costing', 'Costing sheet'],
          ['actual', 'Estimated vs actual'],
          ['profit', 'Order profitability'],
        ] as [Tab, string][])
      : []),
  ]

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">BOM & Costing</h2>
          <p className="mt-1 text-sm text-text-muted">
            {live.length} styles · {counts.approved ?? 0} approved · {counts.pending_approval ?? 0} pending approval · <span className={counts.none ? 'font-semibold text-orange-700' : ''}>{counts.none} without BOM</span>
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="btn-ghost" aria-label="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          <button onClick={exportCSV} className="btn-ghost">
            <Download size={16} /> Export CSV
          </button>
        </div>
      </div>

      <div className="flex gap-1 overflow-x-auto border-b border-linen-200">
        {tabs.map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`relative shrink-0 px-3 py-2.5 text-sm font-medium ${tab === k ? 'text-ink-800' : 'text-text-muted hover:text-ink-700'}`}>
            {l}
            {tab === k && <motion.span layoutId="bom-tab" className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-ink-600" />}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        {tab === 'register' && (
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
            {[{ value: 'all', label: 'All', n: live.length }, { value: 'none', label: 'No BOM', n: counts.none }, ...BOM_STATUSES.filter((s) => s.value !== 'superseded').map((s) => ({ value: s.value, label: s.label, n: counts[s.value] ?? 0 }))].map((s) => (
              <button
                key={s.value}
                onClick={() => setFilter(s.value)}
                className={`relative flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition ${filter === s.value ? 'text-white' : 'bg-white text-text-strong ring-1 ring-linen-300 hover:ring-ink-200'}`}
              >
                {filter === s.value && <motion.span layoutId="bom-chip" className="absolute inset-0 rounded-full bg-ink-700" />}
                <span className="relative">{s.label}</span>
                <span className={`relative text-xs ${filter === s.value ? 'text-ink-100' : 'text-text-muted'}`}>{s.n}</span>
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2 rounded-xl border border-linen-300 bg-white px-3 lg:ml-auto lg:w-80">
          <Search size={16} className="text-text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Order, style, buyer, BOM…" className="w-full bg-transparent py-2 text-sm outline-none" />
        </div>
      </div>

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
      ) : rows.length === 0 ? (
        <div className="rounded-2xl bg-linen-50 px-6 py-16 text-center ring-1 ring-linen-200">
          <Layers className="mx-auto text-ink-600" />
          <p className="mt-3 text-sm text-text-muted">{live.length ? 'Nothing matches this filter.' : 'No confirmed orders yet. BOMs are made per style once an order is confirmed.'}</p>
        </div>
      ) : (
        <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
          {tab === 'register' && (
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr className="text-left text-xs tracking-wide text-text-muted uppercase">
                  <th className="px-4 py-3 font-medium">Order / style</th>
                  <th className="px-4 py-3 font-medium">Buyer</th>
                  <th className="px-4 py-3 text-right font-medium">Qty</th>
                  <th className="px-4 py-3 font-medium">Ex-factory</th>
                  <th className="px-4 py-3 font-medium">BOM</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {rows.map(({ s }) => (
                  <tr key={s.order_style_id} onClick={() => s.bom_id && navigate(`/bom/${s.bom_id}`)} className={`border-t border-linen-200 ${s.bom_id ? 'cursor-pointer hover:bg-white/70' : ''}`}>
                    <td className="px-4 py-3">
                      <p className="font-mono text-[13px] font-semibold text-ink-800">
                        {s.order_no} · {s.style_no}
                      </p>
                      <p className="max-w-[280px] truncate text-xs text-text-muted">{s.description ?? '—'}</p>
                    </td>
                    <td className="px-4 py-3 text-text-strong">{s.buyer_name}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{s.total_qty.toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-text-muted">{formatDate(s.ex_factory_date)}</td>
                    <td className="px-4 py-3 font-mono text-[13px] whitespace-nowrap">{s.bom_no ? `${s.bom_no} · Rev ${s.revision_no}` : '—'}</td>
                    <td className="px-4 py-3">
                      <BomStatusBadge status={s.bom_status} />
                      {s.approved_bom_id && s.approved_bom_id !== s.bom_id && <p className="mt-1 text-[11px] text-emerald-700">Earlier rev approved</p>}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {!s.bom_id && canEdit && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            create(s)
                          }}
                          disabled={creating !== null}
                          className="btn-primary !py-1.5 text-sm"
                        >
                          {creating === s.order_style_id ? <Spinner /> : <Plus size={14} />} Create BOM
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'consumption' && (
            <table className="w-full min-w-[1000px] text-sm">
              <thead>
                <tr className="text-left text-xs tracking-wide text-text-muted uppercase">
                  <th className="px-3 py-3 font-medium">Order / style</th>
                  <th className="px-3 py-3 font-medium">Material</th>
                  <th className="px-3 py-3 text-right font-medium">Cons/pc</th>
                  <th className="px-3 py-3 text-right font-medium">Wastage</th>
                  <th className="px-3 py-3 text-right font-medium">Order qty</th>
                  <th className="px-3 py-3 text-right font-medium">Required</th>
                  <th className="px-3 py-3 text-right font-medium">Actual</th>
                  <th className="px-3 py-3 text-right font-medium">Variance</th>
                </tr>
              </thead>
              <tbody>
                {rows.flatMap(({ s, b }) =>
                  (b?.lines ?? []).map((l, i) => {
                    const x = lineCalc(l, s.qty_breakdown)
                    return (
                      <tr key={l.id} onClick={() => navigate(`/bom/${b!.id}`)} className="cursor-pointer border-t border-linen-200 hover:bg-white/70">
                        <td className="px-3 py-2">
                          {i === 0 ? (
                            <>
                              <p className="font-mono text-[13px] font-semibold text-ink-800">
                                {s.order_no} · {s.style_no}
                              </p>
                              <p className="text-xs text-text-muted">
                                {b!.bom_no} Rev {b!.revision_no} · {bomStatusLabel(b!.status)}
                              </p>
                            </>
                          ) : null}
                        </td>
                        <td className="px-3 py-2">
                          <p className="font-medium text-text-strong">{l.item_name}</p>
                          <p className="text-xs text-text-muted">
                            {COMPONENT_TYPES.find((t) => t.value === l.component_type)?.label}
                            {(l.applies_colors.length > 0 || l.applies_sizes.length > 0) && ` · only ${[...l.applies_colors, ...l.applies_sizes].join(', ')}`}
                          </p>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {fmtQty(l.consumption, 4)} {l.uom}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{l.wastage_pct}%</td>
                        <td className="px-3 py-2 text-right tabular-nums">{x.orderQty.toLocaleString('en-IN')}</td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">
                          {fmtQty(x.required)} {l.uom}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{fmtQty(l.actual_qty)}</td>
                        <td className={`px-3 py-2 text-right font-semibold tabular-nums ${x.variance == null ? '' : x.variance > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                          {x.variance == null ? '—' : `${x.variance > 0 ? '+' : ''}${fmtQty(x.variance)}`}
                        </td>
                      </tr>
                    )
                  }),
                )}
              </tbody>
            </table>
          )}

          {tab === 'costing' && (
            <table className="w-full min-w-[1000px] text-sm">
              <thead>
                <tr className="text-left text-xs tracking-wide text-text-muted uppercase">
                  <th className="px-3 py-3 font-medium">Order / style</th>
                  <th className="px-3 py-3 text-right font-medium">Material/pc</th>
                  <th className="px-3 py-3 text-right font-medium">CMT & other/pc</th>
                  <th className="px-3 py-3 text-right font-medium">Cost/pc (incl. OH)</th>
                  <th className="px-3 py-3 text-right font-medium">Cost/pc</th>
                  <th className="px-3 py-3 text-right font-medium">Order price</th>
                  <th className="px-3 py-3 text-right font-medium">Gross margin</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ s, b, c }) => (
                  <tr key={s.order_style_id} onClick={() => b && navigate(`/bom/${b.id}`)} className={`border-t border-linen-200 ${b ? 'cursor-pointer hover:bg-white/70' : ''}`}>
                    <td className="px-3 py-2.5">
                      <p className="font-mono text-[13px] font-semibold text-ink-800">
                        {s.order_no} · {s.style_no}
                      </p>
                      <p className="text-xs text-text-muted">{s.total_qty.toLocaleString('en-IN')} pcs</p>
                    </td>
                    {c && b ? (
                      <>
                        <td className="px-3 py-2.5 text-right tabular-nums">{money(c.fabric + c.trims + c.packingMat, b.material_currency)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{money(c.cmt, b.material_currency)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{money(c.costMat, b.material_currency)}</td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{money(c.costSell, s.currency)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{c.price == null ? '—' : money(c.price, s.currency)}</td>
                        <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${c.gmPct != null && c.gmPct < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                          {c.gm == null ? '—' : `${money(c.gm, s.currency)} · ${pct(c.gmPct)}`}
                        </td>
                      </>
                    ) : (
                      <td colSpan={6} className="px-3 py-2.5 text-center text-xs text-text-muted">
                        No BOM yet
                      </td>
                    )}
                    <td className="px-3 py-2.5">
                      <BomStatusBadge status={b?.status ?? null} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'actual' && (
            <table className="w-full min-w-[960px] text-sm">
              <thead>
                <tr className="text-left text-xs tracking-wide text-text-muted uppercase">
                  <th className="px-3 py-3 font-medium">Order / style</th>
                  <th className="px-3 py-3 text-right font-medium">Est. material/pc</th>
                  <th className="px-3 py-3 text-right font-medium">Actual material/pc</th>
                  <th className="px-3 py-3 text-right font-medium">Est. cost/pc</th>
                  <th className="px-3 py-3 text-right font-medium">Actual cost/pc</th>
                  <th className="px-3 py-3 text-right font-medium">Est. GM</th>
                  <th className="px-3 py-3 text-right font-medium">Actual GM</th>
                </tr>
              </thead>
              <tbody>
                {rows
                  .filter((x) => x.c && x.b)
                  .map(({ s, b, c }) => {
                    const est = c!.fabric + c!.trims + c!.packingMat
                    const diff = c!.actualCostSell == null ? null : c!.actualCostSell - c!.costSell
                    return (
                      <tr key={s.order_style_id} onClick={() => navigate(`/bom/${b!.id}`)} className="cursor-pointer border-t border-linen-200 hover:bg-white/70">
                        <td className="px-3 py-2.5">
                          <p className="font-mono text-[13px] font-semibold text-ink-800">
                            {s.order_no} · {s.style_no}
                          </p>
                          {!c!.actualComplete && <p className="text-[11px] text-orange-700">Actuals partly entered — estimates used for the rest</p>}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{money(est, b!.material_currency)}</td>
                        <td className={`px-3 py-2.5 text-right tabular-nums ${c!.actualMaterial != null && c!.actualMaterial > est ? 'text-red-700' : ''}`}>{money(c!.actualMaterial, b!.material_currency)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{money(c!.costSell, s.currency)}</td>
                        <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${diff != null && diff > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                          {money(c!.actualCostSell, s.currency)} {diff != null && Math.abs(diff) >= 0.005 && <span className="text-xs">({diff > 0 ? '+' : ''}{diff.toFixed(2)})</span>}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{pct(c!.gmPct)}</td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{pct(c!.actualGmPct)}</td>
                      </tr>
                    )
                  })}
              </tbody>
            </table>
          )}

          {tab === 'profit' && (
            <table className="w-full min-w-[960px] text-sm">
              <thead>
                <tr className="text-left text-xs tracking-wide text-text-muted uppercase">
                  <th className="px-3 py-3 font-medium">Order</th>
                  <th className="px-3 py-3 text-right font-medium">Revenue</th>
                  <th className="px-3 py-3 text-right font-medium">Estimated cost</th>
                  <th className="px-3 py-3 text-right font-medium">Gross margin</th>
                  <th className="px-3 py-3 text-right font-medium">GM %</th>
                  <th className="px-3 py-3 text-right font-medium">Actual GM %</th>
                  <th className="px-3 py-3 font-medium">BOM coverage</th>
                </tr>
              </thead>
              <tbody>
                {profit.map((p) => {
                  const gm = p.revenue - p.cost
                  const gmPct = p.revenue ? (gm / p.revenue) * 100 : null
                  const agm = p.revenue ? ((p.revenue - p.actual) / p.revenue) * 100 : null
                  return (
                    <tr key={p.order_id} onClick={() => navigate(`/orders/${p.order_id}`)} className="cursor-pointer border-t border-linen-200 hover:bg-white/70">
                      <td className="px-3 py-2.5">
                        <p className="font-mono text-[13px] font-semibold text-ink-800">{p.order_no}</p>
                        <p className="text-xs text-text-muted">{p.buyer}</p>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{money(p.revenue, p.ccy)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{money(p.cost, p.ccy)}</td>
                      <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${gm < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{money(gm, p.ccy)}</td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{pct(gmPct)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {pct(agm)}
                        {p.actualPartial && <span className="block text-[11px] text-orange-700">partly estimated</span>}
                      </td>
                      <td className="px-3 py-2.5 text-xs">
                        <span className={p.approved === p.styles ? 'text-emerald-700' : 'text-orange-700'}>
                          {p.approved}/{p.styles} styles approved
                        </span>
                        {p.missing > 0 && <span className="block text-red-700">{p.missing} style(s) without BOM/price — not counted</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </section>
      )}
      <Toast toast={toast} />
    </div>
  )
}

const r = (n: number) => Math.round(n * 100) / 100
