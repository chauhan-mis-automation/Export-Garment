import { motion } from 'framer-motion'
import { AlertCircle, ClipboardList, Download, Plus, RefreshCw, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { formatDate, label, todayISO } from '../../lib/enquiries'
import { diffSnapshots } from '../../lib/orderDiff'
import {
  ACTIVE_ORDER_STATUSES,
  ORDERS_CHANGED,
  ORDER_EDIT_ROLES,
  ORDER_STATUSES,
  SHIPMENT_MODES,
  fetchAmendments,
  fetchOrders,
  orderStatusLabel,
  type Amendment,
  type Order,
} from '../../lib/orders'
import { money } from '../../lib/quotations'
import { downloadCSV, fmtCcyMap, sumByCurrency } from '../../lib/reports'
import { OrderStatusBadge } from './OrderDetailPage'

type Tab = 'register' | 'amendments' | 'status'

export default function OrdersPage() {
  const { profile } = useAuth()
  const canEdit = ORDER_EDIT_ROLES.includes(profile?.role?.code ?? '')
  const navigate = useNavigate()
  const [tab, setTab] = useState<Tab>('register')
  const [orders, setOrders] = useState<Order[]>([])
  const [amends, setAmends] = useState<Amendment[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [params] = useSearchParams()
  const [status, setStatus] = useState(params.get('status') ?? 'all')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [o, a] = await Promise.all([fetchOrders(), fetchAmendments()])
      setOrders(o)
      setAmends(a)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load orders')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    window.addEventListener(ORDERS_CHANGED, load)
    return () => window.removeEventListener(ORDERS_CHANGED, load)
  }, [load])

  const counts = useMemo(() => {
    const m: Record<string, number> = {}
    orders.forEach((o) => (m[o.status] = (m[o.status] ?? 0) + 1))
    return m
  }, [orders])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return orders.filter((o) => {
      if (status === 'active' && !ACTIVE_ORDER_STATUSES.includes(o.status)) return false
      if (status !== 'all' && status !== 'active' && o.status !== status) return false
      if (!q) return true
      return [o.order_no, o.buyer_po_no ?? '', o.buyer?.legal_name ?? '', ...o.styles.flatMap((s) => [s.style_no ?? '', s.buyer_style_no ?? '', s.description ?? ''])].some((v) =>
        v.toLowerCase().includes(q),
      )
    })
  }, [orders, search, status])

  const active = orders.filter((o) => ACTIVE_ORDER_STATUSES.includes(o.status))

  function exportCSV() {
    const stamp = todayISO()
    if (tab === 'amendments')
      return downloadCSV(
        `PO_Amendment_Report_${stamp}.csv`,
        ['Order No', 'Buyer', 'Version', 'Reason', 'Changes', 'Requested by', 'Requested on', 'Status', 'Decided by', 'Note'],
        amends.map((a) => [
          a.order?.order_no,
          a.order?.buyer?.legal_name,
          `v${a.from_version} → v${a.to_version}`,
          a.reason,
          diffSnapshots(a.previous, a.proposed).join(' | '),
          a.requester?.full_name,
          a.requested_at.slice(0, 10),
          a.status,
          a.decider?.full_name,
          a.decision_note,
        ]),
      )
    return downloadCSV(
      `${tab === 'status' ? 'Order_Status_Report' : 'Order_Booking_Register'}_${stamp}.csv`,
      ['Order No', 'Version', 'Buyer', 'Buyer PO', 'PO date', 'Confirmed on', 'Styles', 'Total qty', 'Currency', 'Order value', 'Ex-factory', 'Delivery', 'Mode', 'Destination', 'Merchandiser', 'Status'],
      filtered.map((o) => [
        o.order_no,
        o.version_no,
        o.buyer?.legal_name,
        o.buyer_po_no,
        o.po_date,
        o.confirmation_date,
        o.styles.map((s) => s.style_no).join(' '),
        o.total_qty,
        o.currency,
        o.total_value,
        o.ex_factory_date,
        o.delivery_date,
        label(SHIPMENT_MODES, o.shipment_mode),
        o.destination,
        o.merchandiser?.full_name,
        orderStatusLabel(o.status),
      ]),
    )
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Orders</h2>
          <p className="mt-1 text-sm text-text-muted">
            {active.length} active · {counts.draft ?? 0} draft · {counts.shipped ?? 0} shipped · open value {fmtCcyMap(sumByCurrency(active, (o) => o.currency, (o) => o.total_value))}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="btn-ghost" aria-label="Refresh" title="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          <button onClick={exportCSV} className="btn-ghost">
            <Download size={16} /> Export CSV
          </button>
          {canEdit && (
            <Link to="/orders/new" className="btn-primary">
              <Plus size={17} /> New order
            </Link>
          )}
        </div>
      </div>

      <div className="flex gap-1 border-b border-linen-200">
        {(
          [
            ['register', 'Order Booking Register'],
            ['amendments', `PO Amendments (${amends.length})`],
            ['status', 'Order Status Report'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`relative px-3 py-2.5 text-sm font-medium ${tab === k ? 'text-ink-800' : 'text-text-muted hover:text-ink-700'}`}>
            {l}
            {tab === k && <motion.span layoutId="ord-tab" className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-ink-600" />}
          </button>
        ))}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={17} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-2xl bg-linen-200/60" />
          ))}
        </div>
      ) : tab === 'register' ? (
        <>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
            {[{ value: 'all', label: 'All', n: orders.length }, { value: 'active', label: 'Active', n: active.length }, ...ORDER_STATUSES.map((s) => ({ ...s, n: counts[s.value] ?? 0 }))].map(
              (s) => (
                <button
                  key={s.value}
                  onClick={() => setStatus(s.value)}
                  className={`relative flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
                    status === s.value ? 'text-white' : 'bg-white text-text-strong ring-1 ring-linen-300 hover:ring-ink-200'
                  }`}
                >
                  {status === s.value && <motion.span layoutId="ord-chip" className="absolute inset-0 rounded-full bg-ink-700" />}
                  <span className="relative">{s.label}</span>
                  <span className={`relative text-xs ${status === s.value ? 'text-ink-100' : 'text-text-muted'}`}>{s.n}</span>
                </button>
              ),
            )}
          </div>
          <section className="rounded-2xl bg-linen-50 ring-1 ring-linen-200">
            <div className="border-b border-linen-200 p-4">
              <div className="flex items-center gap-2 rounded-xl border border-linen-300 bg-white px-3 focus-within:border-ink-500 focus-within:shadow-[0_0_0_4px_rgb(82_96_191/0.12)]">
                <Search size={17} className="text-text-muted" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by order no, buyer PO, buyer, style no or description…"
                  className="w-full bg-transparent py-2.5 text-sm outline-none placeholder:text-[#b3ad9f]"
                />
              </div>
            </div>
            {filtered.length === 0 ? (
              <div className="px-6 py-16 text-center">
                <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-ink-50 text-ink-600">
                  <ClipboardList size={22} />
                </div>
                <p className="mt-3 text-sm text-text-muted">
                  {orders.length === 0 ? 'No orders yet. Create one from an accepted quotation, a won enquiry, or with "New order".' : 'No orders match this filter.'}
                </p>
              </div>
            ) : (
              <>
                <div className="hidden overflow-x-auto lg:block">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs tracking-wide text-text-muted uppercase">
                        <th className="px-5 py-3 font-medium">Order</th>
                        <th className="px-5 py-3 font-medium">Buyer / PO</th>
                        <th className="px-5 py-3 font-medium">Styles</th>
                        <th className="px-5 py-3 text-right font-medium">Qty</th>
                        <th className="px-5 py-3 text-right font-medium">Value</th>
                        <th className="px-5 py-3 font-medium">Ex-factory</th>
                        <th className="px-5 py-3 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((o, i) => (
                        <motion.tr
                          key={o.id}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: Math.min(i, 15) * 0.03 }}
                          onClick={() => navigate(`/orders/${o.id}`)}
                          className="cursor-pointer border-t border-linen-200 transition-colors hover:bg-white/70"
                        >
                          <td className="px-5 py-3">
                            <p className="font-mono text-[13px] font-semibold text-ink-800">
                              {o.order_no} <span className="text-text-muted">v{o.version_no}</span>
                            </p>
                            <p className="text-xs text-text-muted">{o.merchandiser?.full_name ?? '—'}</p>
                          </td>
                          <td className="px-5 py-3">
                            <p className="font-medium text-text-strong">{o.buyer?.legal_name}</p>
                            <p className="text-xs text-text-muted">PO {o.buyer_po_no ?? '—'}</p>
                          </td>
                          <td className="max-w-[220px] px-5 py-3">
                            <p className="truncate text-text-strong">{o.styles.map((s) => s.description || s.style_no).join(', ') || '—'}</p>
                            <p className="text-xs text-text-muted">{o.styles.length} style(s)</p>
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums">{o.total_qty.toLocaleString('en-IN')}</td>
                          <td className="px-5 py-3 text-right font-medium whitespace-nowrap tabular-nums">{money(o.total_value, o.currency, 0)}</td>
                          <td className="px-5 py-3 whitespace-nowrap text-text-muted">{o.ex_factory_date ? formatDate(o.ex_factory_date) : '—'}</td>
                          <td className="px-5 py-3">
                            <OrderStatusBadge status={o.status} />
                            {o.amendments?.some((a) => a.status === 'pending') && <p className="mt-1 text-[11px] font-medium text-orange-700">Amendment pending</p>}
                          </td>
                        </motion.tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="divide-y divide-linen-200 lg:hidden">
                  {filtered.map((o) => (
                    <li key={o.id}>
                      <Link to={`/orders/${o.id}`} className="block p-4 active:bg-white/70">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-mono text-[13px] font-semibold text-ink-800">
                              {o.order_no} <span className="text-text-muted">v{o.version_no}</span>
                            </p>
                            <p className="truncate font-medium text-text-strong">{o.buyer?.legal_name}</p>
                          </div>
                          <OrderStatusBadge status={o.status} />
                        </div>
                        <p className="mt-1 text-sm text-text-muted">
                          PO {o.buyer_po_no ?? '—'} · {o.total_qty.toLocaleString('en-IN')} pcs · {money(o.total_value, o.currency, 0)}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </>
      ) : tab === 'amendments' ? (
        <section className="space-y-3">
          {amends.length === 0 ? (
            <p className="rounded-2xl bg-linen-50 p-8 text-center text-sm text-text-muted ring-1 ring-linen-200">No PO amendments yet.</p>
          ) : (
            amends.map((a) => (
              <Link key={a.id} to={`/orders/${a.order_id}`} className="block rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200 transition hover:ring-ink-200">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[13px] font-semibold text-ink-800">{a.order?.order_no}</span>
                  <span className="text-sm text-text-muted">{a.order?.buyer?.legal_name}</span>
                  <span className="rounded-md bg-ink-50 px-2 py-0.5 font-mono text-xs font-semibold text-ink-700">
                    v{a.from_version} → v{a.to_version}
                  </span>
                  <span
                    className={`ml-auto rounded-full px-2.5 py-1 text-xs font-medium ${
                      a.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : a.status === 'rejected' ? 'bg-red-50 text-red-700' : 'bg-orange-50 text-orange-700'
                    }`}
                  >
                    {a.status === 'approved' ? 'Approved' : a.status === 'rejected' ? 'Rejected' : 'Pending approval'}
                  </span>
                </div>
                <p className="mt-1.5 text-sm text-text-strong">“{a.reason}”</p>
                <p className="mt-1 text-xs text-text-muted">{diffSnapshots(a.previous, a.proposed).slice(0, 4).join(' · ')}</p>
                <p className="mt-1 text-[11px] text-text-muted">
                  {a.requester?.full_name} · {formatDate(a.requested_at)}
                  {a.decider && ` · ${a.status} by ${a.decider.full_name}`}
                </p>
              </Link>
            ))
          )}
        </section>
      ) : (
        <StatusReport orders={orders} />
      )}
    </div>
  )
}

function StatusReport({ orders }: { orders: Order[] }) {
  const today = todayISO()
  const in30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)
  const live = orders.filter((o) => !['draft', 'shipped', 'closed'].includes(o.status))
  const late = live.filter((o) => o.ex_factory_date && o.ex_factory_date < today)
  const upcoming = live.filter((o) => o.ex_factory_date && o.ex_factory_date >= today && o.ex_factory_date <= in30).sort((a, b) => a.ex_factory_date!.localeCompare(b.ex_factory_date!))
  const max = Math.max(1, ...ORDER_STATUSES.map((s) => orders.filter((o) => o.status === s.value).length))

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Open orders" value={live.length} />
        <Kpi label="Open order value" value={fmtCcyMap(sumByCurrency(live, (o) => o.currency, (o) => o.total_value))} small />
        <Kpi label="Ex-factory in next 30 days" value={upcoming.length} />
        <Kpi label="Past ex-factory date" value={late.length} tone={late.length ? 'text-red-600' : undefined} />
      </div>
      <section className="rounded-2xl bg-linen-50 p-6 ring-1 ring-linen-200">
        <h3 className="text-xs font-semibold tracking-[0.14em] text-marigold-600 uppercase">Orders by status</h3>
        <ul className="mt-4 space-y-2.5">
          {ORDER_STATUSES.map((s, i) => {
            const n = orders.filter((o) => o.status === s.value).length
            return (
              <li key={s.value} className="grid grid-cols-[140px_1fr_40px] items-center gap-3 text-sm">
                <span>{s.label}</span>
                <span className="h-2.5 overflow-hidden rounded-full bg-linen-200">
                  <motion.span initial={{ width: 0 }} animate={{ width: `${(n / max) * 100}%` }} transition={{ delay: i * 0.04 }} className={`block h-full rounded-full ${s.dot}`} />
                </span>
                <span className="text-right font-medium tabular-nums">{n}</span>
              </li>
            )
          })}
        </ul>
      </section>
      <section className="rounded-2xl bg-linen-50 p-6 ring-1 ring-linen-200">
        <h3 className="text-xs font-semibold tracking-[0.14em] text-marigold-600 uppercase">Delivery commitments</h3>
        {late.length + upcoming.length === 0 ? (
          <p className="mt-3 text-sm text-text-muted">No ex-factory dates due in the next 30 days.</p>
        ) : (
          <ul className="mt-4 space-y-2">
            {[...late, ...upcoming].map((o) => (
              <li key={o.id}>
                <Link to={`/orders/${o.id}`} className="flex flex-wrap items-center gap-3 rounded-xl bg-white p-3 ring-1 ring-linen-200 hover:ring-ink-200">
                  <span className={`rounded-md px-2 py-0.5 text-xs font-medium ring-1 ${o.ex_factory_date! < today ? 'bg-red-50 text-red-700 ring-red-200' : 'bg-ink-50 text-ink-700 ring-ink-100'}`}>
                    {formatDate(o.ex_factory_date)}
                  </span>
                  <span className="font-mono text-[13px] font-semibold text-ink-800">{o.order_no}</span>
                  <span className="text-sm">{o.buyer?.legal_name}</span>
                  <span className="text-sm text-text-muted">{o.total_qty.toLocaleString('en-IN')} pcs</span>
                  <span className="ml-auto">
                    <OrderStatusBadge status={o.status} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function Kpi({ label, value, tone, small }: { label: string; value: string | number; tone?: string; small?: boolean }) {
  return (
    <div className="rounded-2xl bg-linen-50 p-5 ring-1 ring-linen-200">
      <p className="text-sm text-text-muted">{label}</p>
      <p className={`mt-2 font-display font-semibold ${small ? 'text-xl' : 'text-3xl'} ${tone ?? 'text-ink-900'}`}>{value}</p>
    </div>
  )
}
