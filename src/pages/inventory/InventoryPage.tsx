import { AlertCircle, AlertTriangle, ArrowRightLeft, CheckCircle2, ClipboardList, Download, Lock, Plus, QrCode, RefreshCw, Search, Send, SlidersHorizontal, Undo2, Unlock, XCircle } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Empty, Tabs, Th } from '../../components/purchase/Bits'
import Modal from '../../components/ui/Modal'
import { ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatDate, todayISO } from '../../lib/enquiries'
import {
  INV_CHANGED,
  ISSUE_PURPOSES,
  ITEM_CATEGORIES,
  ITEM_EDIT_ROLES,
  MOVE_LABEL,
  STORE_ROLES,
  addLocation,
  batchLabel,
  daysOld,
  decideAdjustment,
  fetchAdjustments,
  fetchBatches,
  fetchCounts,
  fetchIssueMoves,
  fetchIssueTargets,
  fetchIssues,
  fetchItems,
  fetchMoves,
  fetchStock,
  fetchWarehouses,
  inr,
  notifyInvChanged,
  postOpening,
  postReturn,
  qtyFmt,
  requestAdjustment,
  reserveStock,
  saveItem,
  saveWarehouse,
  setBatchStatus,
  startCount,
  transferStock,
  type Adjustment,
  type Batch,
  type IssueDoc,
  type Item,
  type Move,
  type StockCount,
  type StockRow,
  type Warehouse,
} from '../../lib/inventory'
import { UOMS } from '../../lib/bom'
import { downloadCSV } from '../../lib/reports'

type Tab = 'stock' | 'rolls' | 'issues' | 'ledger' | 'adjustments' | 'counts' | 'items' | 'warehouses' | 'reports'

/** PDF Page 6 — Module 7: Inventory & Warehouse Management */
export default function InventoryPage() {
  const { profile, rights } = useAuth()
  const role = profile?.role?.code ?? ''
  const isStore = STORE_ROLES.includes(role)
  const canItems = ITEM_EDIT_ROLES.includes(role)
  const canAdjApprove = rights.includes('stock_adjustment')
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'stock'
  const setTab = (t: Tab, extra: Record<string, string> = {}) => setParams({ tab: t, ...extra }, { replace: true })
  const { toast, show } = useToast()

  const [stock, setStock] = useState<StockRow[]>([])
  const [batches, setBatches] = useState<Batch[]>([])
  const [items, setItems] = useState<Item[]>([])
  const [whs, setWhs] = useState<Warehouse[]>([])
  const [moves, setMoves] = useState<Move[]>([])
  const [issues, setIssues] = useState<IssueDoc[]>([])
  const [adjs, setAdjs] = useState<Adjustment[]>([])
  const [counts, setCounts] = useState<StockCount[]>([])
  const [orders, setOrders] = useState<{ id: string; no: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [itemF, setItemF] = useState(params.get('item') ?? '')
  const [statusF, setStatusF] = useState('available')
  const [sel, setSel] = useState<string[]>([])
  const [batchAct, setBatchAct] = useState<{ kind: 'transfer' | 'reserve' | 'adjust'; b: Batch } | null>(null)
  const [itemEdit, setItemEdit] = useState<Item | 'new' | null>(null)
  const [opening, setOpening] = useState(false)
  const [retIssue, setRetIssue] = useState<IssueDoc | null>(null)
  const [whEdit, setWhEdit] = useState<Warehouse | 'new' | null>(null)
  const [adjDecide, setAdjDecide] = useState<{ a: Adjustment; ok: boolean } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [s, b, it, w, m, is, ad, c, t] = await Promise.all([
        fetchStock(),
        fetchBatches(),
        fetchItems(),
        fetchWarehouses(),
        fetchMoves({ limit: 1000 }),
        fetchIssues(),
        fetchAdjustments(),
        fetchCounts(),
        fetchIssueTargets(),
      ])
      setStock(s)
      setBatches(b)
      setItems(it)
      setWhs(w)
      setMoves(m)
      setIssues(is)
      setAdjs(ad)
      setCounts(c)
      setOrders(Array.from(new Map(t.map((x) => [x.order_id, { id: x.order_id, no: x.order_no }])).values()))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load')
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    load()
    window.addEventListener(INV_CHANGED, load)
    return () => window.removeEventListener(INV_CHANGED, load)
  }, [load])

  const t = q.trim().toLowerCase()
  const match = (...v: (string | null | undefined)[]) => !t || v.some((x) => (x ?? '').toLowerCase().includes(t))
  const stockList = stock.filter((s) => (s.on_hand > 0 || s.rejected > 0 || s.quarantine > 0 || s.min_stock > 0) && (!cat || s.category === cat) && match(s.name, s.item_code, s.specification))
  const lowStock = stock.filter((s) => s.is_active && s.min_stock > 0 && s.free_qty < s.min_stock)
  const batchList = batches.filter(
    (b) => (!itemF || b.item_id === itemF) && (!statusF || b.status === statusF) && (!cat || b.item?.category === cat) && match(b.item?.name, b.roll_no, b.lot_no, b.shade, b.order?.order_no, b.location?.code),
  )
  const pendingAdj = adjs.filter((a) => a.status === 'pending').length

  const ageing = useMemo(() => {
    const buckets = [
      { label: '0–30 days', min: 0, max: 30 },
      { label: '31–90 days', min: 31, max: 90 },
      { label: '91–180 days', min: 91, max: 180 },
      { label: '180+ days', min: 181, max: 99999 },
    ]
    return buckets.map((bk) => {
      const bs = batches.filter((b) => b.status !== 'rejected' && daysOld(b.received_date) >= bk.min && daysOld(b.received_date) <= bk.max)
      return { ...bk, count: bs.length, value: bs.reduce((s, b) => s + b.qty * b.rate, 0) }
    })
  }, [batches])
  const slow = useMemo(() => stock.filter((s) => s.on_hand > 0 && s.last_move_at && daysOld(s.last_move_at) >= 90).map((s) => ({ ...s, idle: daysOld(s.last_move_at!) })), [stock])
  const valuation = useMemo(
    () =>
      ITEM_CATEGORIES.map((c) => {
        const rows = stock.filter((s) => s.category === c.value)
        return { ...c, items: rows.filter((r) => r.on_hand > 0).length, value: rows.reduce((s, r) => s + Number(r.value), 0) }
      }).filter((x) => x.value > 0 || x.items),
    [stock],
  )
  const rejected = batches.filter((b) => b.status === 'rejected')

  function exportCSV() {
    const st = todayISO()
    if (tab === 'rolls')
      return downloadCSV(
        `Stock_Rolls_Batches_${st}.csv`,
        ['Item', 'Roll', 'Lot', 'Shade', 'Colour', 'Width', 'GSM', 'Qty', 'UOM', 'Rate', 'Value', 'Warehouse', 'Rack/bin', 'Reserved for', 'Status', 'Received', 'Age (days)'],
        batchList.map((b) => [b.item?.name, b.roll_no, b.lot_no, b.shade, b.color, b.width, b.gsm, b.qty, b.item?.uom, b.rate, Math.round(b.qty * b.rate * 100) / 100, b.warehouse?.name, b.location?.code, b.order?.order_no, b.status, b.received_date, daysOld(b.received_date)]),
      )
    if (tab === 'ledger')
      return downloadCSV(
        `Stock_Ledger_${st}.csv`,
        ['Date', 'Type', 'Document', 'Item', 'Roll / lot / shade', 'Qty', 'Rate', 'Order', 'By', 'Note'],
        moves.filter((m) => (!itemF || m.item?.item_code === items.find((i) => i.id === itemF)?.item_code) && match(m.item?.name, m.doc_no, m.order?.order_no)).map((m) => [new Date(m.created_at).toLocaleString('en-IN'), MOVE_LABEL[m.move_type] ?? m.move_type, m.doc_no, m.item?.name, m.batch ? batchLabel(m.batch) : '', m.qty, m.rate, m.order?.order_no, m.by?.full_name, m.note]),
      )
    if (tab === 'reports')
      return downloadCSV(
        `Slow_Dead_Stock_${st}.csv`,
        ['Item', 'Category', 'On hand', 'UOM', 'Value', 'Days since last movement', 'Class'],
        slow.map((s) => [s.name, s.category, s.on_hand, s.uom, s.value, s.idle, s.idle >= 180 ? 'Dead' : 'Slow-moving']),
      )
    return downloadCSV(
      `Stock_Summary_${st}.csv`,
      ['Code', 'Item', 'Category', 'UOM', 'On hand', 'Reserved', 'Available (ATP)', 'Quarantine', 'Rejected', 'Min stock', 'Reorder qty', 'Value (₹)', 'Below minimum'],
      stockList.map((s) => [s.item_code, s.name, s.category, s.uom, s.on_hand, s.reserved, s.free_qty, s.quarantine, s.rejected, s.min_stock, s.reorder_qty, s.value, s.min_stock > 0 && s.free_qty < s.min_stock ? 'Yes' : '']),
    )
  }

  async function batchStatus(b: Batch, s: string) {
    try {
      await setBatchStatus(b.id, s)
      show('success', s === 'quarantine' ? 'Put on QC hold' : 'Released')
      load()
    } catch (e) {
      show('error', e instanceof Error ? e.message : 'Failed')
    }
  }

  const tabs: [Tab, string][] = [
    ['stock', 'Stock'],
    ['rolls', 'Rolls & batches'],
    ['issues', 'Issue / return'],
    ['ledger', 'Stock ledger'],
    ['adjustments', `Adjustments${pendingAdj ? ` (${pendingAdj})` : ''}`],
    ['counts', 'Physical verification'],
    ['items', `Items (${items.length})`],
    ['warehouses', 'Warehouses'],
    ['reports', 'Ageing & valuation'],
  ]

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Inventory</h2>
          <p className="mt-1 text-sm text-text-muted">
            {stock.filter((s) => s.on_hand > 0).length} items in stock · {inr(stock.reduce((s, x) => s + Number(x.value), 0), 0)} value ·{' '}
            <span className={lowStock.length ? 'font-semibold text-red-700' : ''}>{lowStock.length} below minimum</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={load} className="btn-ghost" aria-label="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          {['stock', 'rolls', 'ledger', 'reports'].includes(tab) && (
            <button onClick={exportCSV} className="btn-ghost">
              <Download size={16} /> Export CSV
            </button>
          )}
          {isStore && (
            <button onClick={() => setOpening(true)} className="btn-ghost">
              <Plus size={16} /> Opening stock
            </button>
          )}
          {isStore && (
            <button onClick={() => navigate('/inventory/issue/new')} className="btn-primary">
              <Send size={16} /> Issue material
            </button>
          )}
        </div>
      </div>

      <Tabs tabs={tabs} value={tab} onChange={(x) => setTab(x)} />

      {['stock', 'rolls', 'ledger', 'items'].includes(tab) && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 rounded-xl border border-linen-300 bg-white px-3 sm:w-72">
            <Search size={16} className="text-text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Item, roll, lot, shade, order…" className="w-full bg-transparent py-2 text-sm outline-none" />
          </div>
          {tab !== 'ledger' && (
            <select value={cat} onChange={(e) => setCat(e.target.value)} className="input-select">
              <option value="">All categories</option>
              {ITEM_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          )}
          {(tab === 'rolls' || tab === 'ledger') && (
            <select value={itemF} onChange={(e) => setItemF(e.target.value)} className="input-select sm:w-64">
              <option value="">All items</option>
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
          )}
          {tab === 'rolls' && (
            <select value={statusF} onChange={(e) => setStatusF(e.target.value)} className="input-select">
              <option value="available">Available</option>
              <option value="quarantine">QC hold</option>
              <option value="rejected">Rejected stock</option>
              <option value="">All</option>
            </select>
          )}
          {tab === 'rolls' && sel.length > 0 && (
            <button onClick={() => window.open(`/inventory/labels?ids=${sel.join(',')}`, '_blank')} className="btn-primary ml-auto">
              <QrCode size={15} /> Print {sel.length} QR label(s)
            </button>
          )}
          {tab === 'items' && canItems && (
            <button onClick={() => setItemEdit('new')} className="btn-primary ml-auto">
              <Plus size={15} /> Add item
            </button>
          )}
        </div>
      )}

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
          {tab === 'stock' && lowStock.length > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-marigold-300 bg-marigold-100 px-4 py-3 text-sm text-marigold-600">
              <AlertTriangle size={17} className="mt-0.5 shrink-0" />
              <span>
                <b>Reorder:</b> {lowStock.map((s) => `${s.name} (${qtyFmt(s.free_qty)} / min ${qtyFmt(s.min_stock)} ${s.uom})`).join(', ')}. Purchase and Store get a reminder.
              </span>
            </div>
          )}
          <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
            {tab === 'stock' &&
              (stockList.length === 0 ? (
                <Empty text="No stock yet. Stock comes in through GRN (Purchase) or Opening stock." />
              ) : (
                <table className="w-full min-w-[980px] text-sm">
                  <thead>
                    <tr>
                      <Th>Item</Th>
                      <Th right>On hand</Th>
                      <Th right>Reserved</Th>
                      <Th right>Available (ATP)</Th>
                      <Th right>Min stock</Th>
                      <Th right>QC hold / rejected</Th>
                      <Th right>Value</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {stockList.map((s) => {
                      const low = s.min_stock > 0 && s.free_qty < s.min_stock
                      return (
                        <tr
                          key={s.item_id}
                          onClick={() => {
                            setItemF(s.item_id)
                            setTab('rolls', { item: s.item_id })
                          }}
                          className="cursor-pointer border-t border-linen-200 hover:bg-white/70"
                        >
                          <td className="px-3 py-2.5">
                            <p className="font-medium text-text-strong">{s.name}</p>
                            <p className="text-xs text-text-muted">
                              {s.item_code} · {ITEM_CATEGORIES.find((c) => c.value === s.category)?.label} {s.specification ? `· ${s.specification}` : ''} · {s.batches} {s.roll_tracked ? 'rolls' : 'batches'}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                            {qtyFmt(s.on_hand)} {s.uom}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{qtyFmt(s.reserved)}</td>
                          <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${low ? 'text-red-700' : 'text-emerald-700'}`}>{qtyFmt(s.free_qty)}</td>
                          <td className="px-3 py-2.5 text-right text-text-muted tabular-nums">{s.min_stock ? qtyFmt(s.min_stock) : '—'}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {s.quarantine > 0 && <span className="text-marigold-600">{qtyFmt(s.quarantine)}</span>} {s.rejected > 0 && <span className="text-red-700">/ {qtyFmt(s.rejected)}</span>}
                            {!s.quarantine && !s.rejected && '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{inr(s.value, 0)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              ))}

            {tab === 'rolls' &&
              (batchList.length === 0 ? (
                <Empty text="Nothing matches this filter." />
              ) : (
                <table className="w-full min-w-[1100px] text-sm">
                  <thead>
                    <tr>
                      <th className="w-8 px-3">
                        <input type="checkbox" checked={sel.length > 0 && sel.length === batchList.length} onChange={(e) => setSel(e.target.checked ? batchList.map((b) => b.id) : [])} aria-label="Select all" />
                      </th>
                      <Th>Item</Th>
                      <Th>Roll / lot / shade</Th>
                      <Th>Width · GSM</Th>
                      <Th right>Qty</Th>
                      <Th>Location</Th>
                      <Th>Reserved for</Th>
                      <Th>Age</Th>
                      <Th />
                    </tr>
                  </thead>
                  <tbody>
                    {batchList.map((b) => (
                      <tr key={b.id} className={`border-t border-linen-200 ${b.status === 'rejected' ? 'bg-red-50/50' : b.status === 'quarantine' ? 'bg-marigold-100/40' : ''}`}>
                        <td className="px-3">
                          <input type="checkbox" checked={sel.includes(b.id)} onChange={(e) => setSel((x) => (e.target.checked ? [...x, b.id] : x.filter((y) => y !== b.id)))} aria-label="Select" />
                        </td>
                        <td className="px-3 py-2">
                          <p className="font-medium text-text-strong">{b.item?.name}</p>
                          <p className="text-xs text-text-muted">{b.status === 'available' ? b.item?.item_code : b.status === 'quarantine' ? 'QC hold' : 'Rejected stock'}</p>
                        </td>
                        <td className="px-3 py-2">
                          <p className="font-mono text-[13px]">{b.roll_no ?? '—'}</p>
                          <p className="text-xs text-text-muted">
                            Lot {b.lot_no ?? '—'} · Shade <b>{b.shade ?? '—'}</b> {b.color ? `· ${b.color}` : ''}
                          </p>
                        </td>
                        <td className="px-3 py-2 text-xs">{[b.width, b.gsm].filter(Boolean).join(' · ') || '—'}</td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">
                          {qtyFmt(b.qty)} {b.item?.uom}
                        </td>
                        <td className="px-3 py-2 text-xs">
                          {b.warehouse?.code}
                          {b.location && ` / ${b.location.code}`}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs">{b.order?.order_no ?? <span className="font-sans text-emerald-700">Free</span>}</td>
                        <td className="px-3 py-2 text-xs">{daysOld(b.received_date)}d</td>
                        <td className="px-3 py-2">
                          {isStore && (
                            <div className="flex justify-end gap-1">
                              <IconBtn title="Transfer" onClick={() => setBatchAct({ kind: 'transfer', b })}>
                                <ArrowRightLeft size={15} />
                              </IconBtn>
                              <IconBtn title="Reserve for order / free" onClick={() => setBatchAct({ kind: 'reserve', b })}>
                                <ClipboardList size={15} />
                              </IconBtn>
                              <IconBtn title="Adjustment" onClick={() => setBatchAct({ kind: 'adjust', b })}>
                                <SlidersHorizontal size={15} />
                              </IconBtn>
                              {b.status === 'available' ? (
                                <IconBtn title="Put on QC hold" onClick={() => batchStatus(b, 'quarantine')}>
                                  <Lock size={15} />
                                </IconBtn>
                              ) : (
                                <IconBtn title="Release to available" onClick={() => batchStatus(b, 'available')}>
                                  <Unlock size={15} />
                                </IconBtn>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ))}

            {tab === 'issues' &&
              (issues.length === 0 ? (
                <Empty text="No material issued yet." />
              ) : (
                <table className="w-full min-w-[900px] text-sm">
                  <thead>
                    <tr>
                      <Th>Issue</Th>
                      <Th>Order / style</Th>
                      <Th>Purpose</Th>
                      <Th>Issued to</Th>
                      <Th>Note</Th>
                      <Th />
                    </tr>
                  </thead>
                  <tbody>
                    {issues.map((i) => (
                      <tr key={i.id} className="border-t border-linen-200">
                        <td className="px-3 py-2.5">
                          <p className="font-mono text-[13px] font-semibold text-ink-800">{i.issue_no}</p>
                          <p className="text-xs text-text-muted">
                            {new Date(i.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} · {i.by?.full_name}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[13px]">
                          {i.order?.order_no ?? '—'} {i.style && `· ${i.style.style_no}`}
                        </td>
                        <td className="px-3 py-2.5">{ISSUE_PURPOSES.find((p) => p.value === i.purpose)?.label ?? i.purpose}</td>
                        <td className="px-3 py-2.5">{i.issued_to ?? '—'}</td>
                        <td className="px-3 py-2.5 text-xs">
                          {i.shade_override && <span className="block font-semibold text-orange-700">Shade mix allowed: {i.shade_override}</span>}
                          {i.remarks}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {isStore && (
                            <button onClick={() => setRetIssue(i)} className="btn-ghost !py-1 text-xs">
                              <Undo2 size={13} /> Return
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ))}

            {tab === 'ledger' && (
              <table className="w-full min-w-[1000px] text-sm">
                <thead>
                  <tr>
                    <Th>Date</Th>
                    <Th>Type</Th>
                    <Th>Document</Th>
                    <Th>Item</Th>
                    <Th>Roll / lot</Th>
                    <Th right>Qty</Th>
                    <Th>Order</Th>
                    <Th>By</Th>
                  </tr>
                </thead>
                <tbody>
                  {moves
                    .filter((m) => (!itemF || m.item?.item_code === items.find((i) => i.id === itemF)?.item_code) && match(m.item?.name, m.doc_no, m.order?.order_no))
                    .map((m) => (
                      <tr key={m.id} className="border-t border-linen-200">
                        <td className="px-3 py-2 text-xs whitespace-nowrap">{new Date(m.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                        <td className="px-3 py-2">{MOVE_LABEL[m.move_type] ?? m.move_type}</td>
                        <td className="px-3 py-2 font-mono text-xs">{m.doc_no}</td>
                        <td className="px-3 py-2">{m.item?.name}</td>
                        <td className="px-3 py-2 text-xs">{m.batch ? batchLabel(m.batch) : '—'}</td>
                        <td className={`px-3 py-2 text-right font-semibold tabular-nums ${m.qty < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                          {m.qty > 0 ? '+' : ''}
                          {qtyFmt(m.qty)} {m.item?.uom}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs">{m.order?.order_no ?? ''}</td>
                        <td className="px-3 py-2 text-xs">{m.by?.full_name}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            )}

            {tab === 'adjustments' &&
              (adjs.length === 0 ? (
                <Empty text="No adjustments. Request one from Rolls & batches → adjust, or through physical verification." />
              ) : (
                <table className="w-full min-w-[900px] text-sm">
                  <thead>
                    <tr>
                      <Th>Adjustment</Th>
                      <Th>Item / roll</Th>
                      <Th right>Change</Th>
                      <Th>Reason</Th>
                      <Th>Status</Th>
                      <Th />
                    </tr>
                  </thead>
                  <tbody>
                    {adjs.map((a) => (
                      <tr key={a.id} className="border-t border-linen-200">
                        <td className="px-3 py-2.5">
                          <p className="font-mono text-[13px] font-semibold">{a.adj_no}</p>
                          <p className="text-xs text-text-muted">
                            {formatDate(a.created_at)} · {a.requester?.full_name} · {a.source === 'verification' ? 'physical verification' : 'manual'}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          {a.item?.name}
                          <span className="block text-xs text-text-muted">{a.batch ? batchLabel(a.batch) : ''}</span>
                        </td>
                        <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${a.qty_change < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                          {a.qty_change > 0 ? '+' : ''}
                          {qtyFmt(a.qty_change)} {a.item?.uom}
                        </td>
                        <td className="max-w-[260px] px-3 py-2.5 text-xs">{a.reason}</td>
                        <td className="px-3 py-2.5">
                          <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${a.status === 'pending' ? 'bg-marigold-100 text-marigold-600' : a.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{a.status}</span>
                          {a.decision_note && <p className="mt-1 text-[11px] text-text-muted">{a.decision_note}</p>}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {a.status === 'pending' && canAdjApprove && (
                            <div className="flex justify-end gap-1">
                              <IconBtn title="Reject" onClick={() => setAdjDecide({ a, ok: false })}>
                                <XCircle size={16} className="text-red-600" />
                              </IconBtn>
                              <IconBtn title="Approve" onClick={() => setAdjDecide({ a, ok: true })}>
                                <CheckCircle2 size={16} className="text-emerald-600" />
                              </IconBtn>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ))}

            {tab === 'counts' && (
              <div className="space-y-3 p-4">
                {isStore && <StartCount whs={whs} onStarted={(id) => navigate(`/inventory/count/${id}`)} />}
                {counts.length === 0 ? (
                  <p className="text-sm text-text-muted">No physical verification yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {counts.map((c) => (
                      <li key={c.id}>
                        <button onClick={() => navigate(`/inventory/count/${c.id}`)} className="flex w-full items-center gap-3 rounded-xl bg-white p-3 text-left text-sm ring-1 ring-linen-200 hover:ring-ink-200">
                          <span className="font-mono font-semibold">{c.count_no}</span>
                          <span>{c.warehouse?.name}</span>
                          <span className="text-text-muted">{c.lines.length} lines</span>
                          <span className={`ml-auto rounded-full px-2.5 py-1 text-xs ${c.status === 'open' ? 'bg-marigold-100 text-marigold-600' : 'bg-emerald-50 text-emerald-700'}`}>{c.status === 'open' ? 'Counting' : `Submitted ${formatDate(c.submitted_at)}`}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {tab === 'items' && (
              <table className="w-full min-w-[900px] text-sm">
                <thead>
                  <tr>
                    <Th>Item</Th>
                    <Th>Category</Th>
                    <Th>UOM</Th>
                    <Th>HSN · GST</Th>
                    <Th right>Min · reorder</Th>
                    <Th right>Last rate</Th>
                    <Th>Roll-wise</Th>
                  </tr>
                </thead>
                <tbody>
                  {items
                    .filter((i) => (!cat || i.category === cat) && match(i.name, i.item_code, i.specification))
                    .map((i) => (
                      <tr key={i.id} onClick={() => canItems && setItemEdit(i)} className={`border-t border-linen-200 ${canItems ? 'cursor-pointer hover:bg-white/70' : ''} ${i.is_active ? '' : 'opacity-50'}`}>
                        <td className="px-3 py-2.5">
                          <p className="font-medium text-text-strong">{i.name}</p>
                          <p className="text-xs text-text-muted">
                            {i.item_code} {i.specification ? `· ${i.specification}` : ''}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">{ITEM_CATEGORIES.find((c) => c.value === i.category)?.label}</td>
                        <td className="px-3 py-2.5">{i.uom}</td>
                        <td className="px-3 py-2.5 text-xs">
                          {i.hsn_code ?? '—'} · {i.gst_pct}%
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {i.min_stock ? qtyFmt(i.min_stock) : '—'} · {i.reorder_qty ? qtyFmt(i.reorder_qty) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{i.last_rate != null ? inr(i.last_rate) : '—'}</td>
                        <td className="px-3 py-2.5">{i.roll_tracked ? 'Yes' : ''}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            )}

            {tab === 'warehouses' && (
              <div className="space-y-3 p-4">
                {isStore && (
                  <button onClick={() => setWhEdit('new')} className="btn-primary">
                    <Plus size={15} /> Add warehouse
                  </button>
                )}
                {whs.map((w) => (
                  <WarehouseCard key={w.id} w={w} canEdit={isStore} onEdit={() => setWhEdit(w)} onChanged={(m) => (show('success', m), load())} onError={(m) => show('error', m)} />
                ))}
              </div>
            )}

            {tab === 'reports' && (
              <div className="grid gap-6 p-4 lg:grid-cols-2">
                <div className="rounded-xl bg-white p-4 ring-1 ring-linen-200">
                  <p className="mb-3 text-sm font-semibold">Stock ageing (by received date)</p>
                  <table className="w-full text-sm">
                    <tbody>
                      {ageing.map((a) => (
                        <tr key={a.label} className="border-t border-linen-200">
                          <td className="py-2">{a.label}</td>
                          <td className="py-2 text-right tabular-nums">{a.count} rolls/batches</td>
                          <td className="py-2 text-right font-semibold tabular-nums">{inr(a.value, 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="rounded-xl bg-white p-4 ring-1 ring-linen-200">
                  <p className="mb-3 text-sm font-semibold">Valuation by category (weighted purchase rate)</p>
                  <table className="w-full text-sm">
                    <tbody>
                      {valuation.map((v) => (
                        <tr key={v.value} className="border-t border-linen-200">
                          <td className="py-2">{v.label}</td>
                          <td className="py-2 text-right tabular-nums">{v.items} items</td>
                          <td className="py-2 text-right font-semibold tabular-nums">{inr(v.value, 0)}</td>
                        </tr>
                      ))}
                      <tr className="border-t border-linen-300 font-semibold">
                        <td className="py-2">Total</td>
                        <td />
                        <td className="py-2 text-right tabular-nums">{inr(valuation.reduce((s, v) => s + v.value, 0), 0)}</td>
                      </tr>
                    </tbody>
                  </table>
                  <p className="mt-2 text-xs text-text-muted">Rejected stock is not valued.</p>
                </div>
                <div className="rounded-xl bg-white p-4 ring-1 ring-linen-200 lg:col-span-2">
                  <p className="mb-3 text-sm font-semibold">Slow-moving (90+ days) and dead stock (180+ days without movement)</p>
                  {slow.length === 0 ? (
                    <p className="text-sm text-text-muted">None.</p>
                  ) : (
                    <table className="w-full text-sm">
                      <tbody>
                        {slow.map((s) => (
                          <tr key={s.item_id} className="border-t border-linen-200">
                            <td className="py-2">{s.name}</td>
                            <td className="py-2 text-right tabular-nums">
                              {qtyFmt(s.on_hand)} {s.uom}
                            </td>
                            <td className="py-2 text-right tabular-nums">{inr(s.value, 0)}</td>
                            <td className="py-2 text-right">
                              <span className={`rounded-full px-2 py-0.5 text-xs ${s.idle >= 180 ? 'bg-red-50 text-red-700' : 'bg-marigold-100 text-marigold-600'}`}>
                                {s.idle >= 180 ? 'Dead' : 'Slow'} · {s.idle}d
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
                <div className="rounded-xl bg-white p-4 ring-1 ring-linen-200 lg:col-span-2">
                  <p className="mb-3 text-sm font-semibold">Rejected stock (return to vendor / debit note)</p>
                  {rejected.length === 0 ? (
                    <p className="text-sm text-text-muted">None.</p>
                  ) : (
                    <ul className="space-y-1 text-sm">
                      {rejected.map((b) => (
                        <li key={b.id}>
                          {b.item?.name} · {qtyFmt(b.qty)} {b.item?.uom} · {b.lot_no} · {formatDate(b.received_date)}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </section>
        </>
      )}

      <BatchModal act={batchAct} whs={whs} orders={orders} onClose={() => setBatchAct(null)} onDone={(m) => (setBatchAct(null), show('success', m), notifyInvChanged())} />
      <ItemModal value={itemEdit} onClose={() => setItemEdit(null)} onSaved={(m) => (setItemEdit(null), show('success', m), load())} />
      <OpeningModal open={opening} items={items.filter((i) => i.is_active)} whs={whs} orders={orders} onClose={() => setOpening(false)} onDone={(m) => (setOpening(false), show('success', m), load())} />
      <ReturnModal issue={retIssue} onClose={() => setRetIssue(null)} onDone={(m) => (setRetIssue(null), show('success', m), load())} />
      <WarehouseModal value={whEdit} onClose={() => setWhEdit(null)} onSaved={(m) => (setWhEdit(null), show('success', m), load())} />
      <AdjDecideModal value={adjDecide} onClose={() => setAdjDecide(null)} onDone={(m) => (setAdjDecide(null), show('success', m), load())} />
      <Toast toast={toast} />
    </div>
  )
}

function IconBtn({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} title={title} aria-label={title} className="grid h-8 w-8 place-items-center rounded-lg text-ink-700 hover:bg-ink-50">
      {children}
    </button>
  )
}

function useBusy() {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setErr(null)
    try {
      await fn()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }
  return { busy, err, setErr, run }
}

function Foot({ onClose, onOk, busy, label = 'Save', danger }: { onClose: () => void; onOk: () => void; busy: boolean; label?: string; danger?: boolean }) {
  return (
    <>
      <button onClick={onClose} className="btn-ghost">
        Cancel
      </button>
      <button onClick={onOk} disabled={busy} className={`btn-primary ${danger ? '!bg-red-600' : ''}`}>
        {busy && <Spinner />} {label}
      </button>
    </>
  )
}

function BatchModal({ act, whs, orders, onClose, onDone }: { act: { kind: 'transfer' | 'reserve' | 'adjust'; b: Batch } | null; whs: Warehouse[]; orders: { id: string; no: string }[]; onClose: () => void; onDone: (m: string) => void }) {
  const [qty, setQty] = useState('')
  const [wh, setWh] = useState('')
  const [loc, setLoc] = useState('')
  const [ord, setOrd] = useState('')
  const [reason, setReason] = useState('')
  const { busy, err, setErr, run } = useBusy()
  useEffect(() => {
    if (!act) return
    setQty(act.kind === 'transfer' ? String(act.b.qty) : '')
    setWh(act.b.warehouse_id)
    setLoc('')
    setOrd(act.b.order_id ?? '')
    setReason('')
    setErr(null)
  }, [act, setErr])
  if (!act) return null
  const b = act.b
  const w = whs.find((x) => x.id === wh)
  const go = () =>
    run(async () => {
      if (act.kind === 'transfer') {
        await transferStock(b.id, Number(qty), wh, loc || null)
        onDone('Stock transferred')
      } else if (act.kind === 'reserve') {
        await reserveStock(b.id, ord || null)
        onDone(ord ? 'Reserved for the order' : 'Stock freed')
      } else {
        await requestAdjustment(b.id, Number(qty), reason)
        onDone('Adjustment sent for approval')
      }
    })
  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      title={act.kind === 'transfer' ? 'Transfer stock' : act.kind === 'reserve' ? 'Reserve for order' : 'Request stock adjustment'}
      subtitle={`${b.item?.name} · ${batchLabel(b)} · ${qtyFmt(b.qty)} ${b.item?.uom}`}
      footer={<Foot onClose={onClose} onOk={go} busy={busy} label={act.kind === 'adjust' ? 'Send for approval' : 'Save'} />}
    >
      <div className="space-y-4">
        {act.kind === 'transfer' && (
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={`Qty (max ${qtyFmt(b.qty)})`} required>
              <input type="number" min={0} max={b.qty} value={qty} onChange={(e) => setQty(e.target.value)} className="input" />
            </Field>
            <Field label="To warehouse">
              <select value={wh} onChange={(e) => (setWh(e.target.value), setLoc(''))} className="input-select w-full">
                {whs.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Rack / bin">
              <select value={loc} onChange={(e) => setLoc(e.target.value)} className="input-select w-full">
                <option value="">—</option>
                {w?.locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.code}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
        {act.kind === 'reserve' && (
          <Field label="Reserve for order" hint="Reserved stock is used only for that order; ‘Free’ stock is available to promise to any order">
            <select value={ord} onChange={(e) => setOrd(e.target.value)} className="input-select w-full">
              <option value="">Free (not reserved)</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.no}
                </option>
              ))}
            </select>
          </Field>
        )}
        {act.kind === 'adjust' && (
          <>
            <Field label="Change (+ add / − remove)" required hint="Stock changes only after approval (Admin → Security & approvals → Stock adjustment)">
              <input type="number" value={qty} onChange={(e) => setQty(e.target.value)} className="input" placeholder="-5" />
            </Field>
            <Field label="Reason" required>
              <input value={reason} onChange={(e) => setReason(e.target.value)} className="input" placeholder="e.g. Damaged during handling" />
            </Field>
          </>
        )}
        <ErrorBox text={err} />
      </div>
    </Modal>
  )
}

function ItemModal({ value, onClose, onSaved }: { value: Item | 'new' | null; onClose: () => void; onSaved: (m: string) => void }) {
  const it = value && value !== 'new' ? value : null
  const [f, setF] = useState<Partial<Item>>({})
  const { busy, err, setErr, run } = useBusy()
  useEffect(() => {
    if (!value) return
    setErr(null)
    setF(it ?? { category: 'trims', uom: 'pcs', gst_pct: 12, min_stock: 0, reorder_qty: 0, roll_tracked: false, is_active: true })
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof Item, v: unknown) => setF((x) => ({ ...x, [k]: v }))
  return (
    <Modal
      open={!!value}
      onClose={() => !busy && onClose()}
      title={it ? it.name : 'Add item'}
      subtitle={it?.item_code ?? 'Item code is generated automatically'}
      size="lg"
      footer={
        <Foot
          onClose={onClose}
          busy={busy}
          onOk={() =>
            run(async () => {
              if (!f.name?.trim()) throw new Error('Enter the item name')
              await saveItem(it?.id ?? null, f)
              onSaved(it ? 'Item saved' : 'Item added')
            })
          }
        />
      }
    >
      {value && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Item name" required className="sm:col-span-2">
            <input value={f.name ?? ''} onChange={(e) => set('name', e.target.value)} className="input" placeholder="e.g. Cotton cambric 60×60" />
          </Field>
          <Field label="Category">
            <select
              value={f.category}
              onChange={(e) => {
                set('category', e.target.value)
                if (e.target.value === 'fabric') {
                  set('roll_tracked', true)
                  set('uom', 'm')
                  set('gst_pct', 5)
                }
              }}
              className="input-select w-full"
            >
              {ITEM_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Specification" className="sm:col-span-3">
            <input value={f.specification ?? ''} onChange={(e) => set('specification', e.target.value)} className="input" placeholder='e.g. 44" width, 120 GSM, RFD' />
          </Field>
          <Field label="UOM">
            <select value={f.uom} onChange={(e) => set('uom', e.target.value)} className="input-select w-full">
              {UOMS.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          </Field>
          <Field label="HSN code">
            <input value={f.hsn_code ?? ''} onChange={(e) => set('hsn_code', e.target.value)} className="input" placeholder="5208" />
          </Field>
          <Field label="GST %">
            <input type="number" min={0} value={f.gst_pct ?? 0} onChange={(e) => set('gst_pct', Number(e.target.value))} className="input" />
          </Field>
          <Field label="Minimum stock" hint="Below this → reorder alert">
            <input type="number" min={0} value={f.min_stock ?? 0} onChange={(e) => set('min_stock', Number(e.target.value))} className="input" />
          </Field>
          <Field label="Reorder qty">
            <input type="number" min={0} value={f.reorder_qty ?? 0} onChange={(e) => set('reorder_qty', Number(e.target.value))} className="input" />
          </Field>
          <div className="flex flex-col justify-end gap-2 pb-2 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={!!f.roll_tracked} onChange={(e) => set('roll_tracked', e.target.checked)} /> Track roll-wise (fabric)
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={f.is_active ?? true} onChange={(e) => set('is_active', e.target.checked)} /> Active
            </label>
          </div>
          <ErrorBox text={err} className="sm:col-span-3" />
        </div>
      )}
    </Modal>
  )
}

function OpeningModal({ open, items, whs, orders, onClose, onDone }: { open: boolean; items: Item[]; whs: Warehouse[]; orders: { id: string; no: string }[]; onClose: () => void; onDone: (m: string) => void }) {
  const [f, setF] = useState({ item_id: '', warehouse_id: '', location_id: '', order_id: '', qty: '', rate: '', note: '' })
  const [rolls, setRolls] = useState<{ roll_no: string; lot_no: string; shade: string; width: string; gsm: string; length: string }[]>([])
  const { busy, err, setErr, run } = useBusy()
  useEffect(() => {
    if (open) {
      setF({ item_id: '', warehouse_id: whs[0]?.id ?? '', location_id: '', order_id: '', qty: '', rate: '', note: '' })
      setRolls([])
      setErr(null)
    }
  }, [open, whs, setErr])
  const it = items.find((i) => i.id === f.item_id)
  const w = whs.find((x) => x.id === f.warehouse_id)
  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title="Opening stock"
      subtitle="Material already in the store when you start using the ERP"
      size="lg"
      footer={
        <Foot
          onClose={onClose}
          busy={busy}
          onOk={() =>
            run(async () => {
              const n = await postOpening({ ...f, rolls: it?.roll_tracked ? rolls.filter((r) => Number(r.length) > 0) : [] })
              onDone(`${n} roll(s)/batch(es) added`)
            })
          }
        />
      }
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Item" required className="sm:col-span-2">
          <select
            value={f.item_id}
            onChange={(e) => {
              const i = items.find((x) => x.id === e.target.value)
              setF({ ...f, item_id: e.target.value, rate: String(i?.last_rate ?? '') })
              setRolls(i?.roll_tracked ? [{ roll_no: '', lot_no: '', shade: '', width: '', gsm: '', length: '' }] : [])
            }}
            className="input-select w-full"
          >
            <option value="">Select…</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} ({i.uom})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Rate ₹ / unit">
          <input type="number" min={0} value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} className="input" />
        </Field>
        <Field label="Warehouse">
          <select value={f.warehouse_id} onChange={(e) => setF({ ...f, warehouse_id: e.target.value, location_id: '' })} className="input-select w-full">
            {whs.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Rack / bin">
          <select value={f.location_id} onChange={(e) => setF({ ...f, location_id: e.target.value })} className="input-select w-full">
            <option value="">—</option>
            {w?.locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.code}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Reserved for order">
          <select value={f.order_id} onChange={(e) => setF({ ...f, order_id: e.target.value })} className="input-select w-full">
            <option value="">Free stock</option>
            {orders.map((o) => (
              <option key={o.id} value={o.id}>
                {o.no}
              </option>
            ))}
          </select>
        </Field>
        {!it?.roll_tracked && (
          <Field label={`Quantity ${it ? `(${it.uom})` : ''}`} required>
            <input type="number" min={0} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} className="input" />
          </Field>
        )}
        {it?.roll_tracked && (
          <div className="sm:col-span-3">
            <p className="mb-1 text-sm font-semibold">Rolls</p>
            {rolls.map((r, i) => (
              <div key={i} className="mb-1 grid grid-cols-6 gap-1">
                {(['roll_no', 'lot_no', 'shade', 'width', 'gsm', 'length'] as const).map((k) => (
                  <input key={k} value={r[k]} placeholder={k.replace('_no', '').replace('length', `length (${it.uom})`)} onChange={(e) => setRolls((x) => x.map((y, j) => (j === i ? { ...y, [k]: e.target.value } : y)))} className="input !px-2 !py-1 text-sm" />
                ))}
              </div>
            ))}
            <button onClick={() => setRolls((x) => [...x, { ...x[x.length - 1], roll_no: '', length: '' }])} className="btn-ghost !py-1 text-xs">
              <Plus size={13} /> Add roll
            </button>
          </div>
        )}
        <ErrorBox text={err} className="sm:col-span-3" />
      </div>
    </Modal>
  )
}

function ReturnModal({ issue, onClose, onDone }: { issue: IssueDoc | null; onClose: () => void; onDone: (m: string) => void }) {
  const [moves, setMoves] = useState<Move[]>([])
  const [vals, setVals] = useState<Record<number, string>>({})
  const [remarks, setRemarks] = useState('')
  const { busy, err, setErr, run } = useBusy()
  useEffect(() => {
    if (!issue) return
    setVals({})
    setRemarks('')
    setErr(null)
    fetchIssueMoves(issue.id).then(setMoves)
  }, [issue, setErr])
  if (!issue) return null
  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      title={`Return to store — ${issue.issue_no}`}
      subtitle="Balance fabric / remnants / unused trims"
      footer={
        <Foot
          onClose={onClose}
          busy={busy}
          onOk={() =>
            run(async () => {
              await postReturn({
                issue_id: issue.id,
                remarks,
                lines: moves.filter((m) => Number(vals[m.id]) > 0).map((m) => ({ batch_id: m.batch_id, qty: Number(vals[m.id]) })),
              })
              onDone('Return saved — stock updated')
            })
          }
        />
      }
    >
      <div className="space-y-3">
        {moves.map((m) => (
          <div key={m.id} className="flex items-center gap-3 rounded-xl bg-white p-2 text-sm ring-1 ring-linen-200">
            <div className="flex-1">
              <p className="font-medium">{m.item?.name}</p>
              <p className="text-xs text-text-muted">
                {m.batch ? batchLabel(m.batch) : ''} · issued {qtyFmt(-m.qty)} {m.item?.uom}
              </p>
            </div>
            <input type="number" min={0} value={vals[m.id] ?? ''} onChange={(e) => setVals((x) => ({ ...x, [m.id]: e.target.value }))} placeholder="Return qty" className="input !w-28 !py-1.5 text-right text-sm" />
          </div>
        ))}
        <Field label="Remarks">
          <input value={remarks} onChange={(e) => setRemarks(e.target.value)} className="input" placeholder="e.g. Remnant after cutting" />
        </Field>
        <ErrorBox text={err} />
      </div>
    </Modal>
  )
}

function StartCount({ whs, onStarted }: { whs: Warehouse[]; onStarted: (id: string) => void }) {
  const [wh, setWh] = useState('')
  const { busy, err, run } = useBusy()
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-3 ring-1 ring-linen-200">
      <span className="text-sm font-medium">Start physical verification:</span>
      <select value={wh} onChange={(e) => setWh(e.target.value)} className="input-select !py-1.5 text-sm">
        <option value="">Select warehouse…</option>
        {whs.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </select>
      <button
        onClick={() =>
          run(async () => {
            if (!wh) throw new Error('Select the warehouse')
            onStarted(await startCount(wh))
          })
        }
        disabled={busy}
        className="btn-primary !py-1.5 text-sm"
      >
        {busy && <Spinner />} Start count
      </button>
      {err && <span className="text-sm text-red-700">{err}</span>}
    </div>
  )
}

function WarehouseCard({ w, canEdit, onEdit, onChanged, onError }: { w: Warehouse; canEdit: boolean; onEdit: () => void; onChanged: (m: string) => void; onError: (m: string) => void }) {
  const [code, setCode] = useState('')
  return (
    <div className={`rounded-xl bg-white p-4 ring-1 ring-linen-200 ${w.is_active ? '' : 'opacity-60'}`}>
      <div className="flex items-center gap-2">
        <span className="font-mono text-sm font-semibold">{w.code}</span>
        <span className="font-medium">{w.name}</span>
        {w.address && <span className="text-xs text-text-muted">· {w.address}</span>}
        {canEdit && (
          <button onClick={onEdit} className="ml-auto text-sm text-ink-700 hover:underline">
            Edit
          </button>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {w.locations.map((l) => (
          <span key={l.id} className="rounded-md bg-linen-100 px-2 py-1 font-mono text-xs">
            {l.code}
          </span>
        ))}
        {canEdit && (
          <span className="flex items-center gap-1">
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Rack/bin e.g. A-01" className="input !w-36 !py-1 text-xs" />
            <button
              onClick={async () => {
                if (!code.trim()) return
                try {
                  await addLocation(w.id, code)
                  setCode('')
                  onChanged('Rack/bin added')
                } catch (e) {
                  onError(e instanceof Error ? e.message : 'Failed')
                }
              }}
              className="btn-ghost !px-2 !py-1 text-xs"
            >
              <Plus size={12} /> Add
            </button>
          </span>
        )}
      </div>
    </div>
  )
}

function WarehouseModal({ value, onClose, onSaved }: { value: Warehouse | 'new' | null; onClose: () => void; onSaved: (m: string) => void }) {
  const w = value && value !== 'new' ? value : null
  const [f, setF] = useState({ code: '', name: '', address: '', is_active: true })
  const { busy, err, setErr, run } = useBusy()
  useEffect(() => {
    if (!value) return
    setErr(null)
    setF(w ? { code: w.code, name: w.name, address: w.address ?? '', is_active: w.is_active } : { code: '', name: '', address: '', is_active: true })
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal
      open={!!value}
      onClose={() => !busy && onClose()}
      title={w ? 'Edit warehouse' : 'Add warehouse'}
      footer={
        <Foot
          onClose={onClose}
          busy={busy}
          onOk={() =>
            run(async () => {
              if (!f.code.trim() || !f.name.trim()) throw new Error('Enter code and name')
              await saveWarehouse(w?.id ?? null, f)
              onSaved('Warehouse saved')
            })
          }
        />
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Code" required>
          <input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} className="input" placeholder="FAB" />
        </Field>
        <Field label="Name" required>
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="input" placeholder="Fabric store" />
        </Field>
        <Field label="Address / floor" className="sm:col-span-2">
          <input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} className="input" />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} /> Active
        </label>
        <ErrorBox text={err} className="sm:col-span-2" />
      </div>
    </Modal>
  )
}

function AdjDecideModal({ value, onClose, onDone }: { value: { a: Adjustment; ok: boolean } | null; onClose: () => void; onDone: (m: string) => void }) {
  const [note, setNote] = useState('')
  const { busy, err, setErr, run } = useBusy()
  useEffect(() => {
    setNote('')
    setErr(null)
  }, [value, setErr])
  if (!value) return null
  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      title={`${value.ok ? 'Approve' : 'Reject'} ${value.a.adj_no}`}
      subtitle={`${value.a.item?.name} · ${value.a.qty_change > 0 ? '+' : ''}${value.a.qty_change} ${value.a.item?.uom}`}
      footer={
        <Foot
          onClose={onClose}
          busy={busy}
          danger={!value.ok}
          label={value.ok ? 'Approve' : 'Reject'}
          onOk={() =>
            run(async () => {
              await decideAdjustment(value.a.id, value.ok, note)
              onDone(value.ok ? 'Adjustment approved — stock updated' : 'Adjustment rejected')
            })
          }
        />
      }
    >
      <p className="mb-3 text-sm">Reason: {value.a.reason}</p>
      <Field label={value.ok ? 'Comment (optional)' : 'Why rejected?'} required={!value.ok}>
        <input value={note} onChange={(e) => setNote(e.target.value)} className="input" />
      </Field>
      <ErrorBox text={err} className="mt-3" />
    </Modal>
  )
}
