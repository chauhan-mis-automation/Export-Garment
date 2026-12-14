import { AlertCircle, Download, FilePlus2, PackagePlus, Plus, RefreshCw, Search, ShoppingCart } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Empty, Pill, Tabs, Th } from '../../components/purchase/Bits'
import Modal from '../../components/ui/Modal'
import { ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatDate, todayISO } from '../../lib/enquiries'
import { inr, qtyFmt } from '../../lib/inventory'
import {
  OPEN_PO,
  PO_STATUSES,
  PR_CREATE_ROLES,
  PR_STATUSES,
  PURCHASE_CHANGED,
  PUR_EDIT_ROLES,
  VENDOR_CATEGORIES,
  createBlankPO,
  createPrFromShortage,
  fetchGRNs,
  fetchPOs,
  fetchPRs,
  fetchRFQs,
  fetchShortages,
  fetchVendors,
  saveVendor,
  supplierPerformance,
  type GRN,
  type PO,
  type PR,
  type RFQ,
  type Shortage,
  type Vendor,
} from '../../lib/purchase'
import { downloadCSV } from '../../lib/reports'

type Tab = 'req' | 'pr' | 'rfq' | 'po' | 'grn' | 'vendors' | 'perf'

/** PDF Page 5–6 — Module 6: Purchase & Vendor Management */
export default function PurchasePage() {
  const { profile } = useAuth()
  const role = profile?.role?.code ?? ''
  const canEdit = PUR_EDIT_ROLES.includes(role)
  const canPR = PR_CREATE_ROLES.includes(role)
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'req'
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true })
  const { toast, show } = useToast()

  const [short, setShort] = useState<Shortage[]>([])
  const [prs, setPrs] = useState<PR[]>([])
  const [rfqs, setRfqs] = useState<RFQ[]>([])
  const [pos, setPos] = useState<PO[]>([])
  const [grns, setGrns] = useState<GRN[]>([])
  const [vendors, setVendors] = useState<Vendor[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [onlyShort, setOnlyShort] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [vendorEdit, setVendorEdit] = useState<Vendor | 'new' | null>(null)
  const [newPo, setNewPo] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [v, s, p, r, o, g] = await Promise.all([fetchVendors(), fetchShortages().catch(() => []), fetchPRs(), fetchRFQs(), fetchPOs(), fetchGRNs()])
      setVendors(v)
      setShort(s)
      setPrs(p)
      setRfqs(r)
      setPos(o)
      setGrns(g)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load')
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    load()
    window.addEventListener(PURCHASE_CHANGED, load)
    return () => window.removeEventListener(PURCHASE_CHANGED, load)
  }, [load])

  const today = todayISO()
  const t = q.trim().toLowerCase()
  const match = (...v: (string | null | undefined)[]) => !t || v.some((x) => (x ?? '').toLowerCase().includes(t))
  const shortList = short.filter((s) => (!onlyShort || s.shortage > 0) && match(s.order_no, s.style_no, s.item_name, s.bom_no))
  const openPos = pos.filter((p) => OPEN_PO.includes(p.status))
  const perf = useMemo(() => supplierPerformance(pos, grns, vendors), [pos, grns, vendors])
  const pendingPr = prs.filter((p) => p.status === 'submitted').length
  const pendingPo = pos.filter((p) => p.status === 'pending_approval').length
  const lateDeliveries = openPos.filter((p) => p.delivery_date && p.delivery_date < today).length

  async function makePR(orderId?: string) {
    setBusy(orderId ?? 'all')
    try {
      const id = await createPrFromShortage(orderId)
      navigate(`/purchase/pr/${id}`, { state: { toast: 'PR created from shortage — sent for approval' } })
    } catch (e) {
      show('error', e instanceof Error ? e.message : 'Could not create PR')
      setBusy(null)
    }
  }

  function exportCSV() {
    const st = todayISO()
    if (tab === 'req')
      return downloadCSV(
        `Material_Requirement_${st}.csv`,
        ['Order', 'Style', 'BOM', 'Material', 'UOM', 'Required', 'Issued', 'Stock for order', 'On order (PO)', 'In PR', 'Free stock', 'Free stock used', 'To buy', 'Required by'],
        shortList.map((s) => [s.order_no, s.style_no, s.bom_no, s.item_name, s.uom, s.required, s.issued, s.reserved_stock, s.on_order, s.in_pr, s.free_stock, s.free_used, s.shortage, s.required_by]),
      )
    if (tab === 'po')
      return downloadCSV(
        `Purchase_Orders_${st}.csv`,
        ['PO', 'Date', 'Vendor', 'Order', 'Status', 'Delivery', 'Subtotal', 'GST', 'Total'],
        pos.filter((p) => match(p.po_no, p.vendor?.name, p.order?.order_no)).map((p) => [p.po_no, p.po_date, p.vendor?.name, p.order?.order_no, p.status, p.delivery_date, p.subtotal, p.tax_total, p.grand_total]),
      )
    if (tab === 'grn')
      return downloadCSV(
        `GRN_Register_${st}.csv`,
        ['GRN', 'Date', 'PO', 'Vendor', 'Challan', 'Invoice', 'Invoice amount', 'Item', 'Received', 'Accepted', 'Rejected', 'Reason', 'Short', 'Excess'],
        grns.flatMap((g) => g.lines.map((l) => [g.grn_no, g.received_date, g.po?.po_no, g.vendor?.name, g.challan_no, g.invoice_no, g.invoice_amount, l.item?.name, l.received_qty, l.accepted_qty, l.rejected_qty, l.reject_reason, l.short_qty, l.excess_qty])),
      )
    if (tab === 'perf')
      return downloadCSV(
        `Supplier_Performance_${st}.csv`,
        ['Vendor', 'POs', 'GRNs', 'On-time %', 'Avg delay (days)', 'Rejection %', 'Ordered (₹)', 'Billed (₹)', 'Overdue POs'],
        perf.map((p) => [p.v.name, p.pos, p.grns, p.onTimePct?.toFixed(0), p.avgDelay.toFixed(1), p.rejectionPct?.toFixed(1), p.ordered, p.billed, p.overdue]),
      )
    if (tab === 'vendors')
      return downloadCSV(
        `Vendors_${st}.csv`,
        ['Code', 'Name', 'Categories', 'GSTIN', 'PAN', 'City', 'State', 'Contact', 'Phone', 'Email', 'Payment terms', 'Credit days', 'Active'],
        vendors.map((v) => [v.vendor_code, v.name, v.categories.join('/'), v.gstin, v.pan, v.city, v.state, v.contact_person, v.phone, v.email, v.payment_terms, v.credit_days, v.is_active ? 'Yes' : 'No']),
      )
    return downloadCSV(
      `PR_Register_${st}.csv`,
      ['PR', 'Date', 'Source', 'Order', 'Status', 'Item', 'Qty', 'Ordered'],
      prs.flatMap((p) => p.lines.map((l) => [p.pr_no, p.created_at.slice(0, 10), p.source, p.order?.order_no ?? l.order?.order_no, p.status, l.item?.name, l.qty, l.ordered_qty])),
    )
  }

  const tabs: [Tab, string][] = [
    ['req', `Material requirement`],
    ['pr', `PR (${pendingPr} pending)`],
    ['rfq', 'RFQ & comparison'],
    ['po', `Purchase orders (${pendingPo} pending)`],
    ['grn', 'GRN'],
    ['vendors', `Vendors (${vendors.length})`],
    ['perf', 'Deliveries & supplier performance'],
  ]

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Purchase</h2>
          <p className="mt-1 text-sm text-text-muted">
            {short.filter((s) => s.shortage > 0).length} materials short · {openPos.length} open POs ·{' '}
            <span className={lateDeliveries ? 'font-semibold text-red-700' : ''}>{lateDeliveries} late deliveries</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={load} className="btn-ghost" aria-label="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          {tab !== 'rfq' && (
            <button onClick={exportCSV} className="btn-ghost">
              <Download size={16} /> Export CSV
            </button>
          )}
          {canPR && (
            <button onClick={() => navigate('/purchase/pr/new')} className="btn-ghost">
              <FilePlus2 size={16} /> Manual PR
            </button>
          )}
          {canEdit && (
            <button onClick={() => setNewPo(true)} className="btn-primary">
              <Plus size={16} /> New PO
            </button>
          )}
        </div>
      </div>

      <Tabs tabs={tabs} value={tab} onChange={setTab} />

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 rounded-xl border border-linen-300 bg-white px-3 sm:w-80">
          <Search size={16} className="text-text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className="w-full bg-transparent py-2 text-sm outline-none" />
        </div>
        {tab === 'req' && (
          <>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={onlyShort} onChange={(e) => setOnlyShort(e.target.checked)} /> Only shortages
            </label>
            {canPR && (
              <button onClick={() => makePR()} disabled={busy !== null || !short.some((s) => s.shortage > 0)} className="btn-primary ml-auto">
                {busy === 'all' ? <Spinner /> : <ShoppingCart size={16} />} Create PR for all shortages
              </button>
            )}
          </>
        )}
        {tab === 'vendors' && canEdit && (
          <button onClick={() => setVendorEdit('new')} className="btn-primary ml-auto">
            <Plus size={16} /> Add vendor
          </button>
        )}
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
      ) : (
        <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
          {tab === 'req' &&
            (shortList.length === 0 ? (
              <Empty text={short.length ? 'No shortage — stock, open POs and PRs cover every approved BOM.' : 'No approved BOMs yet. Material requirement comes from approved BOMs (BOM & Costing).'} />
            ) : (
              <table className="w-full min-w-[1080px] text-sm">
                <thead>
                  <tr>
                    <Th>Order / style</Th>
                    <Th>Material</Th>
                    <Th right>Required</Th>
                    <Th right>Issued</Th>
                    <Th right>Stock for order</Th>
                    <Th right>On order (PO)</Th>
                    <Th right>In PR</Th>
                    <Th right>Free stock used</Th>
                    <Th right>To buy</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {shortList.map((s, i) => {
                    const first = i === 0 || shortList[i - 1].order_style_id !== s.order_style_id
                    return (
                      <tr key={s.bom_line_id} className="border-t border-linen-200">
                        <td className="px-3 py-2.5">
                          {first && (
                            <>
                              <p className="font-mono text-[13px] font-semibold text-ink-800">
                                {s.order_no} · {s.style_no}
                              </p>
                              <p className="text-xs text-text-muted">
                                {s.bom_no} · need by {formatDate(s.required_by)}
                              </p>
                            </>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="font-medium text-text-strong">{s.item_name}</p>
                          {!s.item_id && <p className="text-[11px] text-orange-700">Added to item master when the PR is made</p>}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {qtyFmt(s.required)} {s.uom}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{qtyFmt(s.issued)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{qtyFmt(s.reserved_stock)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{qtyFmt(s.on_order)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{qtyFmt(s.in_pr)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums" title="Unreserved stock in store. Orders with the earliest need-by date get it first. Reserve it in Inventory so no other order uses it.">
                          {Number(s.free_used) > 0 ? <span className="font-medium text-emerald-700">−{qtyFmt(s.free_used)}</span> : <span className="text-text-muted">0</span>}
                          {Number(s.free_stock) > 0 && <span className="block text-[11px] text-text-muted">of {qtyFmt(s.free_stock)} free</span>}
                        </td>
                        <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${s.shortage > 0 ? 'text-red-700' : 'text-emerald-700'}`}>{s.shortage > 0 ? qtyFmt(s.shortage) : '✓'}</td>
                        <td className="px-3 py-2.5 text-right">
                          {first && canPR && shortList.some((x) => x.order_id === s.order_id && x.shortage > 0) && (
                            <button onClick={() => makePR(s.order_id)} disabled={busy !== null} className="btn-ghost !py-1 text-xs whitespace-nowrap">
                              {busy === s.order_id ? <Spinner className="h-3 w-3 border-ink-200 border-t-ink-600" /> : <ShoppingCart size={13} />} PR for {s.order_no}
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            ))}

          {tab === 'pr' &&
            (prs.length === 0 ? (
              <Empty text="No PRs yet." />
            ) : (
              <table className="w-full min-w-[860px] text-sm">
                <thead>
                  <tr>
                    <Th>PR</Th>
                    <Th>Source</Th>
                    <Th>Order</Th>
                    <Th>Items</Th>
                    <Th>Required by</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {prs
                    .filter((p) => match(p.pr_no, p.order?.order_no, ...p.lines.map((l) => l.item?.name)))
                    .map((p) => {
                      const ordered = p.lines.every((l) => l.ordered_qty >= l.qty)
                      return (
                        <tr key={p.id} onClick={() => navigate(`/purchase/pr/${p.id}`)} className="cursor-pointer border-t border-linen-200 hover:bg-white/70">
                          <td className="px-3 py-2.5">
                            <p className="font-mono text-[13px] font-semibold text-ink-800">{p.pr_no}</p>
                            <p className="text-xs text-text-muted">
                              {formatDate(p.created_at)} · {p.requester?.full_name}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 capitalize">{p.source === 'bom' ? 'BOM shortage' : p.source}</td>
                          <td className="px-3 py-2.5 font-mono text-[13px]">{p.order?.order_no ?? (Array.from(new Set(p.lines.map((l) => l.order?.order_no).filter(Boolean))).join(', ') || '—')}</td>
                          <td className="max-w-[300px] truncate px-3 py-2.5">{p.lines.map((l) => l.item?.name).join(', ')}</td>
                          <td className="px-3 py-2.5 whitespace-nowrap">{formatDate(p.required_by)}</td>
                          <td className="px-3 py-2.5">
                            <Pill list={PR_STATUSES} value={p.status} />
                            {p.status === 'approved' && <p className={`mt-1 text-[11px] ${ordered ? 'text-emerald-700' : 'text-orange-700'}`}>{ordered ? 'Fully ordered' : 'To be ordered'}</p>}
                          </td>
                        </tr>
                      )
                    })}
                </tbody>
              </table>
            ))}

          {tab === 'rfq' &&
            (rfqs.length === 0 ? (
              <Empty text="No RFQs yet. Open an approved PR → “Send RFQ”." />
            ) : (
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr>
                    <Th>RFQ</Th>
                    <Th>PR</Th>
                    <Th>Vendors</Th>
                    <Th>Quotes in</Th>
                    <Th>Due</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {rfqs
                    .filter((r) => match(r.rfq_no, r.pr?.pr_no, ...r.vendors.map((v) => v.vendor.name)))
                    .map((r) => {
                      const quotes = r.lines.flatMap((l) => l.quotes)
                      return (
                        <tr key={r.id} onClick={() => navigate(`/purchase/rfq/${r.id}`)} className="cursor-pointer border-t border-linen-200 hover:bg-white/70">
                          <td className="px-3 py-2.5 font-mono text-[13px] font-semibold text-ink-800">{r.rfq_no}</td>
                          <td className="px-3 py-2.5 font-mono text-[13px]">{r.pr?.pr_no}</td>
                          <td className="px-3 py-2.5">{r.vendors.map((v) => v.vendor.name).join(', ')}</td>
                          <td className="px-3 py-2.5 tabular-nums">
                            {quotes.filter((x) => x.rate != null).length}/{quotes.length}
                          </td>
                          <td className="px-3 py-2.5">{formatDate(r.due_date)}</td>
                          <td className="px-3 py-2.5">
                            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${r.status === 'open' ? 'bg-marigold-100 text-marigold-600' : 'bg-linen-200'}`}>{r.status === 'open' ? 'Open' : 'Closed'}</span>
                          </td>
                        </tr>
                      )
                    })}
                </tbody>
              </table>
            ))}

          {tab === 'po' &&
            (pos.length === 0 ? (
              <Empty text="No purchase orders yet." />
            ) : (
              <table className="w-full min-w-[960px] text-sm">
                <thead>
                  <tr>
                    <Th>PO</Th>
                    <Th>Vendor</Th>
                    <Th>Order</Th>
                    <Th right>Total</Th>
                    <Th>Delivery</Th>
                    <Th>Received</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {pos
                    .filter((p) => match(p.po_no, p.vendor?.name, p.order?.order_no))
                    .map((p) => {
                      const qty = p.lines.reduce((s, l) => s + Number(l.qty), 0)
                      const acc = p.lines.reduce((s, l) => s + Number(l.accepted_qty ?? 0), 0)
                      const late = OPEN_PO.includes(p.status) && p.delivery_date && p.delivery_date < today
                      return (
                        <tr key={p.id} onClick={() => navigate(`/purchase/po/${p.id}`)} className="cursor-pointer border-t border-linen-200 hover:bg-white/70">
                          <td className="px-3 py-2.5">
                            <p className="font-mono text-[13px] font-semibold text-ink-800">{p.po_no}</p>
                            <p className="text-xs text-text-muted">{formatDate(p.po_date)}</p>
                          </td>
                          <td className="px-3 py-2.5 font-medium text-text-strong">{p.vendor?.name}</td>
                          <td className="px-3 py-2.5 font-mono text-[13px]">{p.order?.order_no ?? '—'}</td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{inr(p.grand_total)}</td>
                          <td className={`px-3 py-2.5 whitespace-nowrap ${late ? 'font-semibold text-red-700' : ''}`}>
                            {formatDate(p.delivery_date)}
                            {late && <span className="block text-[11px]">overdue</span>}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-linen-200">
                              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${qty ? Math.min(100, (acc / qty) * 100) : 0}%` }} />
                            </div>
                            <p className="mt-0.5 text-[11px] text-text-muted">{qty ? Math.round((acc / qty) * 100) : 0}%</p>
                          </td>
                          <td className="px-3 py-2.5">
                            <Pill list={PO_STATUSES} value={p.status} />
                          </td>
                        </tr>
                      )
                    })}
                </tbody>
              </table>
            ))}

          {tab === 'grn' &&
            (grns.length === 0 ? (
              <Empty text="No GRNs yet. Open an approved PO → “Receive material (GRN)”." />
            ) : (
              <table className="w-full min-w-[960px] text-sm">
                <thead>
                  <tr>
                    <Th>GRN</Th>
                    <Th>PO / vendor</Th>
                    <Th>Challan / invoice</Th>
                    <Th>Items</Th>
                    <Th right>Accepted</Th>
                    <Th right>Rejected</Th>
                  </tr>
                </thead>
                <tbody>
                  {grns
                    .filter((g) => match(g.grn_no, g.po?.po_no, g.vendor?.name, g.invoice_no, g.challan_no))
                    .map((g) => {
                      const rej = g.lines.reduce((s, l) => s + Number(l.rejected_qty), 0)
                      return (
                        <tr key={g.id} onClick={() => navigate(`/purchase/po/${g.po_id}`)} className="cursor-pointer border-t border-linen-200 hover:bg-white/70">
                          <td className="px-3 py-2.5">
                            <p className="font-mono text-[13px] font-semibold text-ink-800">{g.grn_no}</p>
                            <p className="text-xs text-text-muted">
                              {formatDate(g.received_date)} · {g.by?.full_name}
                            </p>
                          </td>
                          <td className="px-3 py-2.5">
                            <p className="font-mono text-[13px]">{g.po?.po_no}</p>
                            <p className="text-xs text-text-muted">{g.vendor?.name}</p>
                          </td>
                          <td className="px-3 py-2.5 text-xs">
                            {g.challan_no ?? '—'} / {g.invoice_no ?? '—'}
                            {g.invoice_amount != null && <span className="block text-text-muted">{inr(g.invoice_amount)}</span>}
                          </td>
                          <td className="max-w-[260px] truncate px-3 py-2.5">{g.lines.map((l) => l.item?.name).join(', ')}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{g.lines.map((l) => `${qtyFmt(l.accepted_qty)} ${l.item?.uom ?? ''}`).join(', ')}</td>
                          <td className={`px-3 py-2.5 text-right tabular-nums ${rej ? 'font-semibold text-red-700' : 'text-text-muted'}`}>{rej ? qtyFmt(rej) : '—'}</td>
                        </tr>
                      )
                    })}
                </tbody>
              </table>
            ))}

          {tab === 'vendors' &&
            (vendors.length === 0 ? (
              <Empty text="No vendors yet." />
            ) : (
              <table className="w-full min-w-[900px] text-sm">
                <thead>
                  <tr>
                    <Th>Vendor</Th>
                    <Th>Categories</Th>
                    <Th>GSTIN / PAN</Th>
                    <Th>Contact</Th>
                    <Th>Payment terms</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {vendors
                    .filter((v) => match(v.name, v.vendor_code, v.gstin, v.city, v.contact_person))
                    .map((v) => (
                      <tr key={v.id} onClick={() => canEdit && setVendorEdit(v)} className={`border-t border-linen-200 ${canEdit ? 'cursor-pointer hover:bg-white/70' : ''}`}>
                        <td className="px-3 py-2.5">
                          <p className="font-medium text-text-strong">{v.name}</p>
                          <p className="font-mono text-xs text-text-muted">
                            {v.vendor_code} · {[v.city, v.state].filter(Boolean).join(', ')}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 text-xs">{v.categories.map((c) => VENDOR_CATEGORIES.find((x) => x.value === c)?.label ?? c).join(', ') || '—'}</td>
                        <td className="px-3 py-2.5 font-mono text-xs">
                          {v.gstin ?? '—'}
                          <br />
                          {v.pan ?? ''}
                        </td>
                        <td className="px-3 py-2.5 text-xs">
                          {v.contact_person ?? '—'}
                          <br />
                          {v.phone ?? ''} {v.email ?? ''}
                        </td>
                        <td className="px-3 py-2.5 text-xs">
                          {v.payment_terms ?? '—'} · {v.credit_days}d
                        </td>
                        <td className="px-3 py-2.5">{v.is_active ? <span className="text-xs text-emerald-700">Active</span> : <span className="text-xs text-text-muted">Inactive</span>}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            ))}

          {tab === 'perf' && (
            <div className="space-y-6 p-4">
              <div>
                <p className="mb-2 text-sm font-semibold text-text-strong">Expected deliveries & vendor follow-up</p>
                {openPos.length === 0 ? (
                  <p className="text-sm text-text-muted">No open POs.</p>
                ) : (
                  <table className="w-full min-w-[760px] rounded-xl bg-white text-sm ring-1 ring-linen-200">
                    <thead>
                      <tr>
                        <Th>PO</Th>
                        <Th>Vendor</Th>
                        <Th>Delivery</Th>
                        <Th>Next follow-up</Th>
                        <Th right>Pending value</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...openPos]
                        .sort((a, b) => (a.delivery_date ?? '9').localeCompare(b.delivery_date ?? '9'))
                        .map((p) => {
                          const late = p.delivery_date && p.delivery_date < today
                          const pend = p.lines.reduce((s, l) => s + Math.max(0, Number(l.qty) - Number(l.accepted_qty ?? 0)) * Number(l.rate) * (1 + Number(l.gst_pct) / 100), 0)
                          return (
                            <tr key={p.id} onClick={() => navigate(`/purchase/po/${p.id}`)} className="cursor-pointer border-t border-linen-200 hover:bg-linen-50">
                              <td className="px-3 py-2 font-mono text-[13px] font-semibold text-ink-800">{p.po_no}</td>
                              <td className="px-3 py-2">{p.vendor?.name}</td>
                              <td className={`px-3 py-2 ${late ? 'font-semibold text-red-700' : ''}`}>
                                {formatDate(p.delivery_date)} {late && '· overdue'}
                              </td>
                              <td className={`px-3 py-2 ${p.next_followup && p.next_followup <= today ? 'font-semibold text-marigold-600' : ''}`}>{formatDate(p.next_followup)}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{inr(pend, 0)}</td>
                            </tr>
                          )
                        })}
                    </tbody>
                  </table>
                )}
              </div>
              <div>
                <p className="mb-2 text-sm font-semibold text-text-strong">Supplier performance</p>
                {perf.length === 0 ? (
                  <p className="text-sm text-text-muted">Appears after the first GRN.</p>
                ) : (
                  <table className="w-full min-w-[860px] rounded-xl bg-white text-sm ring-1 ring-linen-200">
                    <thead>
                      <tr>
                        <Th>Vendor</Th>
                        <Th right>POs</Th>
                        <Th right>GRNs</Th>
                        <Th right>On-time</Th>
                        <Th right>Avg delay</Th>
                        <Th right>Rejection</Th>
                        <Th right>Ordered</Th>
                        <Th right>Billed (GRN invoices)</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {perf.map((p) => (
                        <tr key={p.v.id} className="border-t border-linen-200">
                          <td className="px-3 py-2 font-medium">
                            {p.v.name} {p.overdue > 0 && <span className="ml-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">{p.overdue} overdue</span>}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{p.pos}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{p.grns}</td>
                          <td className={`px-3 py-2 text-right font-semibold tabular-nums ${p.onTimePct != null && p.onTimePct < 80 ? 'text-red-700' : 'text-emerald-700'}`}>{p.onTimePct == null ? '—' : `${p.onTimePct.toFixed(0)}%`}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{p.avgDelay ? `${p.avgDelay.toFixed(1)}d` : '—'}</td>
                          <td className={`px-3 py-2 text-right tabular-nums ${p.rejectionPct != null && p.rejectionPct > 2 ? 'font-semibold text-red-700' : ''}`}>{p.rejectionPct == null ? '—' : `${p.rejectionPct.toFixed(1)}%`}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{inr(p.ordered, 0)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{inr(p.billed, 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <p className="mt-2 text-xs text-text-muted">Vendor outstanding (bills − payments) comes with Accounts (Module 15). Until then “Billed” shows invoice amounts entered on GRNs.</p>
              </div>
            </div>
          )}
        </section>
      )}

      <VendorModal value={vendorEdit} onClose={() => setVendorEdit(null)} onSaved={(m) => (setVendorEdit(null), show('success', m), load())} />
      <NewPoModal open={newPo} vendors={vendors.filter((v) => v.is_active)} onClose={() => setNewPo(false)} onCreated={(id) => navigate(`/purchase/po/${id}`)} />
      <Toast toast={toast} />
    </div>
  )
}

function VendorModal({ value, onClose, onSaved }: { value: Vendor | 'new' | null; onClose: () => void; onSaved: (m: string) => void }) {
  const v = value && value !== 'new' ? value : null
  const [f, setF] = useState<Partial<Vendor>>({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!value) return
    setErr(null)
    setBusy(false)
    setF(v ?? { categories: [], country: 'India', credit_days: 30, is_active: true })
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof Vendor, val: unknown) => setF((x) => ({ ...x, [k]: val }))
  async function save() {
    if (!f.name?.trim()) return setErr('Enter the vendor name')
    if (f.gstin && !/^[0-9]{2}[A-Z0-9]{13}$/i.test(f.gstin.trim())) return setErr('GSTIN must be 15 characters (e.g. 24AAACA1234A1Z5)')
    setBusy(true)
    setErr(null)
    try {
      await saveVendor(v?.id ?? null, f)
      onSaved(v ? 'Vendor saved' : 'Vendor added')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save')
      setBusy(false)
    }
  }
  const inp = (k: keyof Vendor, label: string, ph = '', cls = '') => (
    <Field label={label} className={cls}>
      <input value={(f[k] as string) ?? ''} onChange={(e) => set(k, e.target.value)} className="input" placeholder={ph} />
    </Field>
  )
  return (
    <Modal
      open={!!value}
      onClose={() => !busy && onClose()}
      title={v ? `${v.name}` : 'Add vendor'}
      subtitle={v?.vendor_code ?? 'Vendor code is generated automatically'}
      size="lg"
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button onClick={save} disabled={busy} className="btn-primary">
            {busy && <Spinner />} Save
          </button>
        </>
      }
    >
      {value && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Vendor name" required className="sm:col-span-2">
            <input value={f.name ?? ''} onChange={(e) => set('name', e.target.value)} className="input" placeholder="e.g. Arvind Mills Ltd" />
          </Field>
          <Field label="Supplies" className="sm:col-span-2">
            <div className="flex flex-wrap gap-2">
              {VENDOR_CATEGORIES.map((c) => {
                const on = (f.categories ?? []).includes(c.value)
                return (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() => set('categories', on ? (f.categories ?? []).filter((x) => x !== c.value) : [...(f.categories ?? []), c.value])}
                    className={`rounded-full px-3 py-1.5 text-sm ring-1 ${on ? 'bg-ink-700 text-white ring-ink-700' : 'bg-white ring-linen-300'}`}
                  >
                    {c.label}
                  </button>
                )
              })}
            </div>
          </Field>
          {inp('gstin', 'GSTIN', '24AAACA1234A1Z5')}
          {inp('pan', 'PAN', 'AAACA1234A')}
          {inp('contact_person', 'Contact person')}
          {inp('phone', 'Phone')}
          {inp('email', 'Email')}
          {inp('city', 'City')}
          {inp('state', 'State')}
          {inp('country', 'Country')}
          {inp('address', 'Address', '', 'sm:col-span-2')}
          {inp('payment_terms', 'Payment terms', 'e.g. 45 days from GRN')}
          <Field label="Credit days">
            <input type="number" min={0} value={f.credit_days ?? 0} onChange={(e) => set('credit_days', Number(e.target.value))} className="input" />
          </Field>
          <Field label="Bank details" className="sm:col-span-2">
            <textarea value={f.bank_details ?? ''} onChange={(e) => set('bank_details', e.target.value)} rows={2} className="input resize-none" placeholder="Bank, A/c no, IFSC" />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.is_active ?? true} onChange={(e) => set('is_active', e.target.checked)} /> Active
          </label>
          <ErrorBox text={err} className="sm:col-span-2" />
        </div>
      )}
    </Modal>
  )
}

function NewPoModal({ open, vendors, onClose, onCreated }: { open: boolean; vendors: Vendor[]; onClose: () => void; onCreated: (id: string) => void }) {
  const [vid, setVid] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (open) {
      setVid('')
      setErr(null)
      setBusy(false)
    }
  }, [open])
  async function go() {
    if (!vid) return setErr('Select the vendor')
    setBusy(true)
    try {
      onCreated(await createBlankPO(vid))
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not create')
      setBusy(false)
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New purchase order"
      subtitle="For material from a PR, open the approved PR instead — lines fill in automatically"
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button onClick={go} disabled={busy} className="btn-primary">
            {busy ? <Spinner /> : <PackagePlus size={15} />} Create draft PO
          </button>
        </>
      }
    >
      <Field label="Vendor" required>
        <select value={vid} onChange={(e) => setVid(e.target.value)} className="input-select w-full">
          <option value="">Select…</option>
          {vendors.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
      </Field>
      {vendors.length === 0 && <p className="mt-2 text-sm text-orange-700">Add a vendor first (Vendors tab).</p>}
      <ErrorBox text={err} className="mt-3" />
    </Modal>
  )
}
