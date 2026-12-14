import { AlertCircle, RefreshCw } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { RiskBadge } from '../../components/tna/TnaBits'
import { formatDate, todayISO } from '../../lib/enquiries'
import { ACTIVE_ORDER_STATUSES, ORDER_STATUSES, fetchOrders, type Order } from '../../lib/orders'
import { conversion, fetchSalesData, fmtCcyMap, inRange, OPEN_STATUSES, rangeFor, sumByCurrency, type RangeKey } from '../../lib/reports'
import { OPEN_SAMPLE_STATUSES, fetchSamples, isOverdue, type Sample } from '../../lib/samples'
import { APPROVAL_TYPES, RISK_STATUSES, daysSince, fetchApprovals, fetchTnaOrders, isOverdueMs, type OrderApproval, type TnaOrder } from '../../lib/tna'

type Sales = Awaited<ReturnType<typeof fetchSalesData>>
type FilterOpts = { orders: { id: string; order_no: string; buyer_id: string; status: string }[]; styles: { id: string; style_no: string; order_id: string }[]; lines: { id: string; name: string }[]; departments: string[] }

/** PDF Page 10 — Module 18: Management MIS & Analytics (Director / Super Admin) */
export default function MISPage() {
  const [range, setRange] = useState<RangeKey>('this_year')
  const [custom, setCustom] = useState({ from: '', to: '' })
  const [buyer, setBuyer] = useState('')
  const [merch, setMerch] = useState('')
  const [orderId, setOrderId] = useState('')
  const [styleId, setStyleId] = useState('')
  const [lineId, setLineId] = useState('')
  const [dept, setDept] = useState('')
  const [status, setStatus] = useState('')
  const [opts, setOpts] = useState<FilterOpts | null>(null)
  useEffect(() => {
    supabase.rpc('mis_filter_options').then(({ data }) => data && setOpts(data as FilterOpts))
  }, [])
  const [sales, setSales] = useState<Sales | null>(null)
  const [orders, setOrders] = useState<Order[]>([])
  const [samples, setSamples] = useState<Sample[]>([])
  const [tna, setTna] = useState<TnaOrder[]>([])
  const [aps, setAps] = useState<OrderApproval[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const r = await Promise.allSettled([fetchSalesData(), fetchOrders(), fetchSamples(), fetchTnaOrders(), fetchApprovals()])
    if (r[0].status === 'fulfilled') setSales(r[0].value)
    if (r[1].status === 'fulfilled') setOrders(r[1].value)
    if (r[2].status === 'fulfilled') setSamples(r[2].value)
    if (r[3].status === 'fulfilled') setTna(r[3].value)
    if (r[4].status === 'fulfilled') setAps(r[4].value)
    const failed = r.filter((x) => x.status === 'rejected').length
    if (failed) setError(`${failed} section(s) could not load. Make sure migrations up to 011 are run.`)
    setLoading(false)
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const rg = rangeFor(range, custom)
  const buyerId = orders.find((x) => x.buyer?.legal_name === buyer)?.buyer_id ?? null
  const buyers = useMemo(() => Array.from(new Set([...orders.map((o) => o.buyer?.legal_name), ...(sales?.enquiries ?? []).map((e) => e.buyer?.legal_name)].filter(Boolean))).sort() as string[], [orders, sales])
  const merchs = useMemo(() => Array.from(new Map(orders.filter((o) => o.merchandiser).map((o) => [o.merchandiser!.id, o.merchandiser!.full_name])).entries()), [orders])

  /* ---------- Sales MIS ---------- */
  const s = useMemo(() => {
    if (!sales) return null
    const enq = sales.enquiries.filter((e) => inRange(e.enquiry_date, rg) && (!buyer || e.buyer?.legal_name === buyer))
    const ids = new Set(enq.map((e) => e.id))
    const qs = sales.quotations.filter((q) => q.enquiry && ids.has(q.enquiry.id) && ['sent', 'accepted', 'rejected'].includes(q.status))
    const won = enq.filter((e) => e.status === 'won').length
    const lost = enq.filter((e) => e.status === 'lost')
    const reasons: Record<string, number> = {}
    lost.forEach((e) => (reasons[e.lost_reason || 'Not given'] = (reasons[e.lost_reason || 'Not given'] ?? 0) + 1))
    const people: Record<string, { name: string; total: number; won: number; lost: number; open: number }> = {}
    enq.forEach((e) => {
      const p = (people[e.owner_id] ??= { name: e.owner?.full_name ?? '—', total: 0, won: 0, lost: 0, open: 0 })
      p.total++
      if (e.status === 'won') p.won++
      else if (e.status === 'lost') p.lost++
      else if (OPEN_STATUSES.includes(e.status)) p.open++
    })
    return {
      total: enq.length,
      open: enq.filter((e) => OPEN_STATUSES.includes(e.status)).length,
      won,
      lost: lost.length,
      conv: conversion(won, lost.length),
      quoteValue: sumByCurrency(qs, (q) => q.currency, (q) => q.total_value),
      reasons: Object.entries(reasons).sort((a, b) => b[1] - a[1]),
      people: Object.values(people).sort((a, b) => b.total - a.total),
    }
  }, [sales, rg.from, rg.to, buyer]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- Order MIS ---------- */
  const o = useMemo(() => {
    const list = orders.filter((x) => x.status !== 'draft' && (!buyer || x.buyer?.legal_name === buyer) && (!merch || x.merchandiser?.id === merch) && (!orderId || x.id === orderId) && (!status || x.status === status))
    const booked = list.filter((x) => inRange(x.confirmation_date ?? x.created_at, rg))
    const open = list.filter((x) => ACTIVE_ORDER_STATUSES.includes(x.status))
    const byStatus = ORDER_STATUSES.filter((st) => st.value !== 'draft').map((st) => ({ label: st.label, n: list.filter((x) => x.status === st.value).length }))
    const in30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)
    const upcoming = open.filter((x) => x.ex_factory_date && x.ex_factory_date <= in30).sort((a, b) => (a.ex_factory_date ?? '').localeCompare(b.ex_factory_date ?? ''))
    return {
      booked: booked.length,
      bookedValue: sumByCurrency(booked, (x) => x.currency, (x) => x.total_value),
      open: open.length,
      openQty: open.reduce((t, x) => t + x.total_qty, 0),
      openValue: sumByCurrency(open, (x) => x.currency, (x) => x.total_value),
      byStatus,
      upcoming,
      late: open.filter((x) => x.ex_factory_date && x.ex_factory_date < todayISO()),
    }
  }, [orders, rg.from, rg.to, buyer, merch, orderId, status]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- Merchandising MIS ---------- */
  const m = useMemo(() => {
    const live = tna.filter((x) => !['shipped', 'closed'].includes(x.status) && (!buyer || x.buyer?.legal_name === buyer) && (!merch || x.merchandiser?.id === merch) && (!orderId || x.id === orderId) && (!status || x.status === status))
    const liveIds = new Set(live.map((x) => x.id))
    const risk = RISK_STATUSES.map((r) => ({ ...r, n: live.filter((x) => (x.tna?.risk_status ?? 'on_track') === r.value).length }))
    const overdue = live.flatMap((x) => x.milestones.filter(isOverdueMs).map((ms) => ({ o: x, ms })))
    const pend = aps.filter((a) => liveIds.has(a.order_id) && a.status !== 'approved')
    const byType = APPROVAL_TYPES.map((t) => ({ label: t.label, n: pend.filter((a) => a.approval_type === t.value).length })).filter((x) => x.n)
    const aged = pend.filter((a) => a.status === 'submitted' && (daysSince(a.submitted_date) ?? 0) >= 7).length
    const ss = samples.filter((x) => (!buyer || x.buyer?.legal_name === buyer) && x.status !== 'cancelled')
    const approved = ss.filter((x) => x.status === 'approved')
    return {
      live: live.length,
      risk,
      overdue,
      pending: pend.length,
      withBuyer: pend.filter((a) => a.status === 'submitted').length,
      aged,
      byType,
      escalated: live.filter((x) => x.tna?.risk_status === 'escalated'),
      sOpen: ss.filter((x) => OPEN_SAMPLE_STATUSES.includes(x.status)).length,
      sOverdue: ss.filter(isOverdue).length,
      sFirst: approved.length ? Math.round((approved.filter((x) => x.revision_no === 1).length / approved.length) * 100) : null,
    }
  }, [tna, aps, samples, buyer, merch, orderId, status])

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Management MIS</h2>
          <p className="mt-1 text-sm text-text-muted">Company-wide performance on one page — sales to finance and HR.</p>
        </div>
        <button onClick={load} className="btn-ghost" aria-label="Refresh">
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {/* Filters — one row (PDF: date range, buyer, merchandiser, status …) */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-linen-50 p-3 ring-1 ring-linen-200">
        <select value={range} onChange={(e) => setRange(e.target.value as RangeKey)} className="input-select">
          <option value="this_month">This month</option>
          <option value="last_3_months">Last 3 months</option>
          <option value="this_year">This year</option>
          <option value="all">All time</option>
          <option value="custom">Custom…</option>
        </select>
        {range === 'custom' && (
          <>
            <input type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="input !w-40" />
            <input type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="input !w-40" />
          </>
        )}
        <select value={buyer} onChange={(e) => setBuyer(e.target.value)} className="input-select">
          <option value="">All buyers</option>
          {buyers.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
        <select value={merch} onChange={(e) => setMerch(e.target.value)} className="input-select">
          <option value="">All merchandisers</option>
          {merchs.map(([id, n]) => (
            <option key={id} value={id}>
              {n}
            </option>
          ))}
        </select>
        <select
          value={orderId}
          onChange={(e) => {
            setOrderId(e.target.value)
            setStyleId('')
          }}
          className="input-select"
        >
          <option value="">All orders</option>
          {(opts?.orders ?? [])
            .filter((x) => !buyerId || x.buyer_id === buyerId)
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.order_no}
              </option>
            ))}
        </select>
        <select value={styleId} onChange={(e) => setStyleId(e.target.value)} className="input-select">
          <option value="">All styles</option>
          {(opts?.styles ?? [])
            .filter((x) => (!orderId || x.order_id === orderId) && (!buyerId || opts?.orders.find((o) => o.id === x.order_id)?.buyer_id === buyerId))
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.style_no}
              </option>
            ))}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="input-select">
          <option value="">All order statuses</option>
          {ORDER_STATUSES.filter((x) => x.value !== 'draft').map((x) => (
            <option key={x.value} value={x.value}>
              {x.label}
            </option>
          ))}
        </select>
        <select value={lineId} onChange={(e) => setLineId(e.target.value)} className="input-select">
          <option value="">All lines</option>
          {(opts?.lines ?? []).map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <select value={dept} onChange={(e) => setDept(e.target.value)} className="input-select">
          <option value="">All departments</option>
          {(opts?.departments ?? []).map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        {[buyer, merch, orderId, styleId, status, lineId, dept].some(Boolean) && (
          <button
            onClick={() => {
              setBuyer('')
              setMerch('')
              setOrderId('')
              setStyleId('')
              setStatus('')
              setLineId('')
              setDept('')
            }}
            className="btn-ghost !py-1.5 text-sm"
          >
            Clear filters
          </button>
        )}
        <p className="w-full text-xs text-text-muted">
          Date range applies to bookings, output, inspections, invoices, receipts and attendance; open / pending figures are as of today. Line filters production & HR; department filters HR; style filters production, quality & packing.
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-marigold-300 bg-marigold-100 px-4 py-3 text-sm text-marigold-600">
          <AlertCircle size={17} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-64 animate-pulse rounded-2xl bg-linen-200/60" />
          ))}
        </div>
      ) : (
        <>
          {/* SALES */}
          {s && (
            <Section title="Sales MIS" link="/reports" linkLabel="Sales reports">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <Stat label="Enquiries" value={s.total} sub={`${s.open} open`} />
                <Stat label="Won" value={s.won} />
                <Stat label="Lost" value={s.lost} />
                <Stat label="Conversion" value={s.conv == null ? '—' : `${s.conv.toFixed(0)}%`} sub="won ÷ (won + lost)" />
                <Stat label="Quotation value sent" value={fmtCcyMap(s.quoteValue) || '—'} small />
              </div>
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <Panel title="Lost reasons">{s.reasons.length ? <Bars rows={s.reasons.map(([l, n]) => ({ label: l, n }))} unit="enquiries" /> : <Empty />}</Panel>
                <Panel title="Salesperson performance">
                  {s.people.length ? (
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-xs text-text-muted">
                          <th className="py-1.5 font-medium">Salesperson</th>
                          <th className="py-1.5 text-right font-medium">Enquiries</th>
                          <th className="py-1.5 text-right font-medium">Open</th>
                          <th className="py-1.5 text-right font-medium">Won</th>
                          <th className="py-1.5 text-right font-medium">Lost</th>
                          <th className="py-1.5 text-right font-medium">Conv.</th>
                        </tr>
                      </thead>
                      <tbody>
                        {s.people.map((p) => {
                          const c = conversion(p.won, p.lost)
                          return (
                            <tr key={p.name} className="border-t border-linen-200 tabular-nums">
                              <td className="py-1.5 font-medium text-text-strong">{p.name}</td>
                              <td className="py-1.5 text-right">{p.total}</td>
                              <td className="py-1.5 text-right">{p.open}</td>
                              <td className="py-1.5 text-right">{p.won}</td>
                              <td className="py-1.5 text-right">{p.lost}</td>
                              <td className="py-1.5 text-right">{c == null ? '—' : `${c.toFixed(0)}%`}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  ) : (
                    <Empty />
                  )}
                </Panel>
              </div>
            </Section>
          )}

          {/* ORDERS */}
          <Section title="Order MIS" link="/orders" linkLabel="Orders">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Orders booked (period)" value={o.booked} sub={fmtCcyMap(o.bookedValue) || undefined} />
              <Stat label="Open orders" value={o.open} sub={`${o.openQty.toLocaleString('en-IN')} pcs`} />
              <Stat label="Open order value" value={fmtCcyMap(o.openValue) || '—'} small />
              <Stat label="Past ex-factory, not shipped" value={o.late.length} tone={o.late.length ? 'bad' : undefined} />
            </div>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <Panel title="Orders by status">{o.byStatus.some((x) => x.n) ? <Bars rows={o.byStatus} unit="orders" /> : <Empty />}</Panel>
              <Panel title="Delivery commitments — next 30 days">
                {o.upcoming.length ? (
                  <ul className="space-y-1.5 text-sm">
                    {o.upcoming.slice(0, 8).map((x) => (
                      <li key={x.id}>
                        <Link to={`/orders/${x.id}`} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-white">
                          <span className="font-mono text-[13px] font-semibold text-ink-800">{x.order_no}</span>
                          <span className="min-w-0 flex-1 truncate text-text-muted">{x.buyer?.legal_name}</span>
                          <span className="tabular-nums">{x.total_qty.toLocaleString('en-IN')} pcs</span>
                          <span className={`text-xs font-semibold ${x.ex_factory_date! < todayISO() ? 'text-red-700' : 'text-text-strong'}`}>{formatDate(x.ex_factory_date)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty text="No ex-factory dates in the next 30 days." />
                )}
              </Panel>
            </div>
          </Section>

          {/* MERCHANDISING */}
          <Section title="Merchandising MIS" link="/merchandising" linkLabel="Merchandising & T&A">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Stat label="Pending approvals" value={m.pending} sub={`${m.withBuyer} with buyer`} />
              <Stat label="Approvals pending 7+ days" value={m.aged} tone={m.aged ? 'bad' : undefined} />
              <Stat label="Overdue T&A milestones" value={m.overdue.length} tone={m.overdue.length ? 'bad' : undefined} />
              <Stat label="Open samples" value={m.sOpen} sub={m.sOverdue ? `${m.sOverdue} approval overdue` : undefined} />
              <Stat label="First-time sample approval" value={m.sFirst == null ? '—' : `${m.sFirst}%`} />
            </div>
            <div className="mt-4 grid gap-4 lg:grid-cols-3">
              <Panel title={`Order risk (${m.live} active)`}>
                <ul className="space-y-2">
                  {m.risk.map((r) => (
                    <li key={r.value} className="flex items-center gap-3">
                      <span className="w-28">
                        <RiskBadge risk={r.value} />
                      </span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-linen-200">
                        <div className={`h-full rounded-full ${r.dot}`} style={{ width: m.live ? `${(r.n / m.live) * 100}%` : 0 }} title={`${r.label}: ${r.n}`} />
                      </div>
                      <span className="w-6 text-right text-sm font-semibold tabular-nums">{r.n}</span>
                    </li>
                  ))}
                </ul>
              </Panel>
              <Panel title="Pending approvals by type">{m.byType.length ? <Bars rows={m.byType} unit="pending" /> : <Empty text="Nothing pending." />}</Panel>
              <Panel title="Most overdue milestones">
                {m.overdue.length ? (
                  <ul className="space-y-1.5 text-sm">
                    {m.overdue
                      .sort((a, b) => (a.ms.revised_date ?? a.ms.planned_date ?? '').localeCompare(b.ms.revised_date ?? b.ms.planned_date ?? ''))
                      .slice(0, 6)
                      .map(({ o: x, ms }) => (
                        <li key={ms.id}>
                          <Link to={`/merchandising/orders/${x.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-white">
                            <span className="font-mono text-xs font-semibold text-ink-800">{x.order_no}</span>
                            <span className="min-w-0 flex-1 truncate">{ms.name}</span>
                            <span className="text-xs font-semibold text-red-700">{daysSince(ms.revised_date ?? ms.planned_date)}d</span>
                          </Link>
                        </li>
                      ))}
                  </ul>
                ) : (
                  <Empty text="No overdue milestones." />
                )}
              </Panel>
            </div>
            {m.escalated.length > 0 && (
              <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
                <b>Escalated:</b>{' '}
                {m.escalated.map((x, i) => (
                  <span key={x.id}>
                    {i > 0 && ', '}
                    <Link to={`/merchandising/orders/${x.id}`} className="font-mono font-semibold hover:underline">
                      {x.order_no}
                    </Link>{' '}
                    {x.tna?.escalation_note && `(${x.tna.escalation_note})`}
                  </span>
                ))}
              </p>
            )}
          </Section>

          <OpsMIS from={rg.from} to={rg.to} f={{ p_buyer: buyerId, p_order: orderId || null, p_style: styleId || null, p_line: lineId || null, p_department: dept || null, p_status: status || null }} />
        </>
      )}
    </div>
  )
}

function Section({ title, link, linkLabel, children }: { title: string; link: string; linkLabel: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl bg-linen-50 p-5 ring-1 ring-linen-200">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-xs font-semibold tracking-[0.14em] text-marigold-600 uppercase">{title}</h3>
        <Link to={link} className="text-sm text-ink-700 hover:underline">
          {linkLabel} →
        </Link>
      </div>
      {children}
    </section>
  )
}

function Stat({ label, value, sub, small, tone }: { label: string; value: ReactNode; sub?: string; small?: boolean; tone?: 'bad' }) {
  return (
    <div className="rounded-xl bg-white p-3 ring-1 ring-linen-200">
      <p className="text-xs text-text-muted">{label}</p>
      <p className={`mt-1 font-display font-semibold tabular-nums ${small ? 'text-base' : 'text-2xl'} ${tone === 'bad' ? 'text-red-700' : 'text-ink-900'}`}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-text-muted">{sub}</p>}
    </div>
  )
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl bg-white p-4 ring-1 ring-linen-200">
      <p className="mb-3 text-sm font-semibold text-text-strong">{title}</p>
      {children}
    </div>
  )
}

/** Horizontal bars, ek hi rang (magnitude), value text mein — color se identity nahi */
function Bars({ rows, unit }: { rows: { label: string; n: number }[]; unit: string }) {
  const max = Math.max(1, ...rows.map((r) => r.n))
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label} className="group flex items-center gap-3 text-sm" title={`${r.label}: ${r.n} ${unit}`}>
          <span className="w-36 shrink-0 truncate text-text-strong">{r.label}</span>
          <div className="h-3 flex-1">
            <div className="h-full rounded-r-[4px] bg-ink-500 transition-all group-hover:bg-ink-600" style={{ width: `${(r.n / max) * 100}%`, minWidth: r.n ? 4 : 0 }} />
          </div>
          <span className="min-w-8 text-right font-semibold whitespace-nowrap tabular-nums">{r.n.toLocaleString('en-IN')}</span>
        </li>
      ))}
    </ul>
  )
}

function Empty({ text = 'No data for this filter.' }: { text?: string }) {
  return <p className="text-sm text-text-muted">{text}</p>
}

/* ---------------- Operations MIS (Modules 6–16) — one RPC: mis_operations ---------------- */

type Ops = {
  purchase: { pr_pending: number; po_pending_approval: number; po_open: number; po_open_value: number; po_overdue: number; po_value_period: number; shortage_orders: number; shortage_lines: number; delayed_vendors: { name: string; n: number }[] }
  inventory: { value: number; by_category: { category: string; value: number }[]; below_min: number; quarantine_batches: number; aged_90: number }
  ppc: { capacity_utilization: number | null; plans_open: number; behind: number; late_vs_exfactory: number; planned_to_date: number; actual_to_date: number }
  production: { cut: number; sewn: number; sew_target: number; finished: number; sewing_wip: number; downtime_min: number; by_line: { name: string; target: number; output: number; downtime: number }[] }
  quality: { inspections: number; failed: number; final_pass_rate: number | null; capa_open: number; capa_overdue: number; top_defects: { name: string; qty: number }[]; by_supplier: { name: string; failed: number; inspected: number }[]; sewing_rejected: number; sewing_rework: number }
  packing: { order_qty: number; packed: number; cartons_ready: number; cartons_allocated: number; fg_loose: number }
  export: { upcoming: { shipment_no: string; buyer: string; etd: string | null; eta: string | null; status: string; mode: string; docs_pending: number }[]; shipped_pcs: number; late: number; release_pending: number }
  finance: { receivable_inr: number; overdue_inr: number; invoiced_inr: number; received_inr: number; payable_inr: number; payable_overdue_inr: number; unrealized_export_inr: number }
  hr: { employees: number; by_department: { department: string; n: number }[]; attendance_pct: number | null; ot_hours: number; absent_today: number; leave_pending: number }
}
const n0 = (n: number | null | undefined) => (n == null ? '—' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 }))
const rupee = (n: number | null | undefined) => {
  const v = Number(n ?? 0)
  return v >= 1e7 ? `₹${(v / 1e7).toFixed(2)} Cr` : v >= 1e5 ? `₹${(v / 1e5).toFixed(2)} L` : `₹${n0(v)}`
}

type OpsFilter = { p_buyer: string | null; p_order: string | null; p_style: string | null; p_line: string | null; p_department: string | null; p_status: string | null }
function OpsMIS({ from, to, f }: { from: string | null; to: string | null; f: OpsFilter }) {
  const [d, setD] = useState<Ops | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    setErr(null)
    supabase
      .rpc('mis_operations', { p_from: from ?? '2000-01-01', p_to: to ?? todayISO(), ...f })
      .then(({ data, error }) => (error ? setErr(error.message.includes('function') ? 'Run migration 020 to switch on the operations MIS filters.' : error.message) : setD(data as Ops)))
  }, [from, to, f.p_buyer, f.p_order, f.p_style, f.p_line, f.p_department, f.p_status]) // eslint-disable-line react-hooks/exhaustive-deps
  if (err)
    return (
      <div className="flex items-start gap-2 rounded-xl border border-marigold-300 bg-marigold-100 px-4 py-3 text-sm text-marigold-600">
        <AlertCircle size={17} className="mt-0.5 shrink-0" /> Operations MIS: {err}
      </div>
    )
  if (!d) return <div className="h-64 animate-pulse rounded-2xl bg-linen-200/60" />
  const { purchase: pu, inventory: inv, ppc, production: pr, quality: qa, packing: pk, export: ex, finance: fi, hr } = d
  const sewEff = pr.sew_target ? Math.round((pr.sewn / pr.sew_target) * 100) : null
  const planPct = ppc.planned_to_date ? Math.round((ppc.actual_to_date / ppc.planned_to_date) * 100) : null
  return (
    <>
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Purchase MIS" link="/purchase" linkLabel="Purchase">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="PR pending approval" value={pu.pr_pending} />
            <Stat label="PO pending approval" value={pu.po_pending_approval} />
            <Stat label="Open POs" value={pu.po_open} sub={rupee(pu.po_open_value)} />
            <Stat label="POs past delivery" value={pu.po_overdue} tone={pu.po_overdue ? 'bad' : undefined} />
            <Stat label="PO value (period)" value={rupee(pu.po_value_period)} small />
            <Stat label="Material shortage" value={pu.shortage_lines ?? 0} sub={`${pu.shortage_orders ?? 0} orders · BOM vs stock/PO`} tone={pu.shortage_lines ? 'bad' : undefined} />
          </div>
          {pu.delayed_vendors.length > 0 && (
            <div className="mt-4">
              <Panel title="Delayed vendors (open POs past date)">
                <Bars rows={pu.delayed_vendors.map((v) => ({ label: v.name, n: v.n }))} unit="POs" />
              </Panel>
            </div>
          )}
        </Section>
        <Section title="Inventory MIS" link="/inventory" linkLabel="Inventory">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Stock value" value={rupee(inv.value)} small />
            <Stat label="Below minimum" value={inv.below_min} tone={inv.below_min ? 'bad' : undefined} />
            <Stat label="Batches in quarantine" value={inv.quarantine_batches} />
            <Stat label="Stock older than 90 days" value={rupee(inv.aged_90)} small />
          </div>
          {inv.by_category.length > 0 && (
            <div className="mt-4">
              <Panel title="Stock value by category (₹)">
                <Bars rows={inv.by_category.map((c) => ({ label: c.category, n: Math.round(c.value) }))} unit="₹" />
              </Panel>
            </div>
          )}
        </Section>
      </div>

      <Section title="PPC & Production MIS" link="/sewing" linkLabel="Sewing">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
          <Stat label="Capacity utilisation" value={ppc.capacity_utilization == null ? '—' : `${ppc.capacity_utilization}%`} sub="sewing, earned ÷ available min" />
          <Stat label="Plans behind (<90%)" value={ppc.behind} sub={`of ${ppc.plans_open} open plans`} tone={ppc.behind ? 'bad' : undefined} />
          <Stat label="Plan ends after ex-factory" value={ppc.late_vs_exfactory} tone={ppc.late_vs_exfactory ? 'bad' : undefined} />
          <Stat label="Sewing plan vs actual" value={planPct == null ? '—' : `${planPct}%`} sub={`${n0(ppc.actual_to_date)} / ${n0(ppc.planned_to_date)}`} />
          <Stat label="Cut (period)" value={n0(pr.cut)} />
          <Stat label="Sewn (period)" value={n0(pr.sewn)} sub={sewEff == null ? undefined : `${sewEff}% of hourly target`} />
          <Stat label="Packed (finishing)" value={n0(pr.finished)} />
          <Stat label="Sewing WIP" value={n0(pr.sewing_wip)} sub={`${n0(pr.downtime_min)} min downtime`} />
        </div>
        {pr.by_line.length > 0 && (
          <div className="mt-4">
            <Panel title="Line-wise target vs output (period)">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-text-muted">
                    <th className="py-1.5 font-medium">Line</th>
                    <th className="py-1.5 text-right font-medium">Target</th>
                    <th className="py-1.5 text-right font-medium">Output</th>
                    <th className="py-1.5 text-right font-medium">Achieved</th>
                    <th className="py-1.5 text-right font-medium">Downtime (min)</th>
                  </tr>
                </thead>
                <tbody>
                  {pr.by_line.map((l) => {
                    const a = l.target ? Math.round((l.output / l.target) * 100) : null
                    return (
                      <tr key={l.name} className="border-t border-linen-200 tabular-nums">
                        <td className="py-1.5 font-medium text-text-strong">{l.name}</td>
                        <td className="py-1.5 text-right">{n0(l.target)}</td>
                        <td className="py-1.5 text-right">{n0(l.output)}</td>
                        <td className={`py-1.5 text-right font-semibold ${a != null && a < 85 ? 'text-red-700' : ''}`}>{a == null ? '—' : `${a}%`}</td>
                        <td className="py-1.5 text-right">{n0(l.downtime)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </Panel>
          </div>
        )}
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Quality MIS" link="/quality" linkLabel="Quality">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="Inspections (period)" value={qa.inspections} sub={`${qa.failed} failed`} />
            <Stat label="Final inspection pass rate" value={qa.final_pass_rate == null ? '—' : `${qa.final_pass_rate}%`} />
            <Stat label="Open CAPA" value={qa.capa_open} sub={qa.capa_overdue ? `${qa.capa_overdue} overdue` : undefined} tone={qa.capa_overdue ? 'bad' : undefined} />
            <Stat label="Sewing rework (pcs)" value={n0(qa.sewing_rework)} />
            <Stat label="Sewing rejected (pcs)" value={n0(qa.sewing_rejected)} />
          </div>
          <div className="mt-4 grid gap-4">
            <Panel title="Top defects">{qa.top_defects.length ? <Bars rows={qa.top_defects.map((x) => ({ label: x.name, n: x.qty }))} unit="defects" /> : <Empty />}</Panel>
            {qa.by_supplier.length > 0 && (
              <Panel title="Supplier inspections — failed">
                <Bars rows={qa.by_supplier.map((x) => ({ label: `${x.name} (${x.inspected})`, n: x.failed }))} unit="failed" />
              </Panel>
            )}
          </div>
        </Section>
        <Section title="Packing & Export MIS" link="/export" linkLabel="Export">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="Packed (not shipped)" value={n0(pk.packed)} sub={`of ${n0(pk.order_qty)} open order pcs`} />
            <Stat label="Cartons ready / allocated" value={`${pk.cartons_ready} / ${pk.cartons_allocated}`} />
            <Stat label="FG loose (not cartoned)" value={n0(pk.fg_loose)} />
            <Stat label="Shipped (period)" value={n0(ex.shipped_pcs)} sub="pcs" />
            <Stat label="Shipments past ETD" value={ex.late} tone={ex.late ? 'bad' : undefined} />
            <Stat label="Release approval pending" value={ex.release_pending} />
          </div>
          <div className="mt-4">
            <Panel title="Upcoming / open shipments">
              {ex.upcoming.length ? (
                <ul className="space-y-1.5 text-sm">
                  {ex.upcoming.map((x) => (
                    <li key={x.shipment_no} className="flex items-center gap-3 px-2 py-1">
                      <span className="font-mono text-[13px] font-semibold text-ink-800">{x.shipment_no}</span>
                      <span className="min-w-0 flex-1 truncate text-text-muted">{x.buyer}</span>
                      <span className="text-xs capitalize">{x.status}</span>
                      {x.docs_pending > 0 && <span className="rounded-full bg-marigold-100 px-2 text-xs text-marigold-800">{x.docs_pending} docs</span>}
                      <span className={`text-xs font-semibold ${x.etd && x.etd < todayISO() && ['planning', 'booked', 'ready', 'released'].includes(x.status) ? 'text-red-700' : 'text-text-strong'}`}>{x.etd ? formatDate(x.etd) : 'ETD —'}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty text="No open shipments in the next 30 days." />
              )}
            </Panel>
          </div>
        </Section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Finance MIS" link="/accounts" linkLabel="Accounts">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="Receivable" value={rupee(fi.receivable_inr)} small />
            <Stat label="Receivable overdue" value={rupee(fi.overdue_inr)} small tone={fi.overdue_inr ? 'bad' : undefined} />
            <Stat label="Invoiced (period)" value={rupee(fi.invoiced_inr)} small />
            <Stat label="Received (period)" value={rupee(fi.received_inr)} small />
            <Stat label="Payable to vendors" value={rupee(fi.payable_inr)} small sub={fi.payable_overdue_inr ? `${rupee(fi.payable_overdue_inr)} overdue` : undefined} />
            <Stat label="Export receipts not realised" value={rupee(fi.unrealized_export_inr)} small sub="no BRC / realisation ref" />
          </div>
          <p className="mt-3 text-xs text-text-muted">Order-wise profitability: Accounts → Profitability.</p>
        </Section>
        <Section title="HR MIS" link="/hr" linkLabel="HR & attendance">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="Active employees" value={hr.employees} />
            <Stat label="Attendance (period)" value={hr.attendance_pct == null ? '—' : `${hr.attendance_pct}%`} sub="excl. weekly off / holidays" />
            <Stat label="Overtime (period)" value={`${n0(hr.ot_hours)} h`} />
            <Stat label="Absent today" value={hr.absent_today} />
            <Stat label="Leave pending" value={hr.leave_pending} />
          </div>
          {hr.by_department.length > 0 && (
            <div className="mt-4">
              <Panel title="Headcount by department">
                <Bars rows={hr.by_department.map((x) => ({ label: x.department, n: x.n }))} unit="people" />
              </Panel>
            </div>
          )}
        </Section>
      </div>
    </>
  )
}
