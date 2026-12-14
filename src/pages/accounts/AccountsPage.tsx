import { AlertCircle, Download, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Empty, Tabs, Th } from '../../components/purchase/Bits'
import Modal from '../../components/ui/Modal'
import { ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatDate, todayISO } from '../../lib/enquiries'
import {
  ACC_ROLES,
  BILL_CATS,
  EXPENSE_CATS,
  EXP_CHANGED,
  INV_EDIT_ROLES,
  PAY_MODES,
  PROFIT_ROLES,
  allocateReceipt,
  createInvoice,
  deleteExpense,
  fetchBalances,
  fetchBills,
  fetchBuyers,
  fetchExpenses,
  fetchInvoices,
  fetchOrdersLite,
  fetchProfit,
  fetchRates,
  fetchReceipts,
  fetchVendorPayments,
  money,
  notifyExpChanged,
  payBill,
  postReceipt,
  saveBill,
  saveExpense,
  saveRate,
  saveRealization,
  type Expense,
  type InvBalance,
  type Invoice,
  type Profit,
  type Rate,
  type Receipt,
  type VendorBill,
  type VendorPayment,
} from '../../lib/export'
import { fetchVendors, type Vendor } from '../../lib/purchase'
import { downloadCSV } from '../../lib/reports'

type Tab = 'invoices' | 'receivables' | 'receipts' | 'payables' | 'expenses' | 'profit' | 'rates'
const inr = (n: number | null | undefined) => money(n, 'INR', 0)

/** PDF Page 9 — Module 15: Accounts & Finance */
export default function AccountsPage() {
  const { profile } = useAuth()
  const role = profile?.role?.code ?? ''
  const isAcc = ACC_ROLES.includes(role)
  const canInv = INV_EDIT_ROLES.includes(role)
  const canProfit = PROFIT_ROLES.includes(role)
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'invoices'
  const { toast, show } = useToast()
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [bal, setBal] = useState<InvBalance[]>([])
  const [receipts, setReceipts] = useState<Receipt[]>([])
  const [bills, setBills] = useState<VendorBill[]>([])
  const [pays, setPays] = useState<VendorPayment[]>([])
  const [exps, setExps] = useState<Expense[]>([])
  const [profit, setProfit] = useState<Profit[]>([])
  const [rates, setRates] = useState<Rate[]>([])
  const [vendors, setVendors] = useState<Vendor[]>([])
  const [orders, setOrders] = useState<Awaited<ReturnType<typeof fetchOrdersLite>>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [modal, setModal] = useState<'proforma' | 'receipt' | 'bill' | 'expense' | 'rate' | null>(null)
  const [payFor, setPayFor] = useState<VendorBill | null>(null)
  const [allocFor, setAllocFor] = useState<Receipt | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [i, b, r, rt] = await Promise.all([fetchInvoices(), fetchBalances(), fetchReceipts().catch(() => []), fetchRates()])
      setInvoices(i)
      setBal(b)
      setReceipts(r)
      setRates(rt)
      if (isAcc || role === 'purchase_manager') {
        const [vb, vp, v] = await Promise.all([fetchBills(), fetchVendorPayments(), fetchVendors()])
        setBills(vb)
        setPays(vp)
        setVendors(v)
      }
      if (isAcc) setExps(await fetchExpenses())
      if (canProfit) setProfit(await fetchProfit())
      setOrders(await fetchOrdersLite().catch(() => []))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load')
    } finally {
      setLoading(false)
    }
  }, [isAcc, canProfit, role])
  useEffect(() => {
    load()
    window.addEventListener(EXP_CHANGED, load)
    return () => window.removeEventListener(EXP_CHANGED, load)
  }, [load])

  const byBuyer = useMemo(() => {
    const m = new Map<string, { name: string; cur: Set<string>; total: number; overdue: number; buckets: Record<string, number>; advance: number }>()
    bal.filter((b) => b.balance > 0.009).forEach((b) => {
      const x = m.get(b.buyer_id) ?? { name: b.buyer_name, cur: new Set(), total: 0, overdue: 0, buckets: {}, advance: 0 }
      x.cur.add(b.currency)
      x.total += b.balance_inr
      if (b.days_overdue > 0) x.overdue += b.balance_inr
      x.buckets[b.bucket] = (x.buckets[b.bucket] ?? 0) + b.balance_inr
      m.set(b.buyer_id, x)
    })
    receipts.forEach((r) => {
      const un = r.amount - r.allocations.reduce((a, x) => a + x.amount, 0)
      if (un > 0.009) {
        const x = m.get(r.buyer_id) ?? { name: r.buyer?.legal_name ?? '', cur: new Set(), total: 0, overdue: 0, buckets: {}, advance: 0 }
        x.advance += un * r.exchange_rate
        m.set(r.buyer_id, x)
      }
    })
    return [...m.values()].sort((a, b) => b.total - a.total)
  }, [bal, receipts])
  const outstanding = bal.reduce((a, b) => a + b.balance_inr, 0)
  const overdue = bal.filter((b) => b.days_overdue > 0 && b.balance > 0.009)
  const payable = bills.reduce((a, b) => a + b.balance, 0)

  const tabs: [Tab, string][] = [
    ['invoices', `Invoices (${invoices.length})`],
    ['receivables', `Receivables${overdue.length ? ` (${overdue.length} overdue)` : ''}`],
    ['receipts', 'Receipts & realization'],
    ...(isAcc || role === 'purchase_manager' ? ([['payables', 'Vendor bills & payments']] as [Tab, string][]) : []),
    ...(isAcc ? ([['expenses', 'Order expenses']] as [Tab, string][]) : []),
    ...(canProfit ? ([['profit', 'Order profitability']] as [Tab, string][]) : []),
    ['rates', 'Exchange rates'],
  ]

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Accounts & finance</h2>
          <p className="mt-1 text-sm text-text-muted">
            Receivable {inr(outstanding)} · <span className={overdue.length ? 'font-semibold text-red-700' : ''}>overdue {inr(overdue.reduce((a, b) => a + b.balance_inr, 0))}</span>
            {(isAcc || role === 'purchase_manager') && <> · payable {inr(payable)}</>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={load} className="btn-ghost" aria-label="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          {canInv && tab === 'invoices' && (
            <button onClick={() => setModal('proforma')} className="btn-primary">
              <Plus size={16} /> Invoice from order
            </button>
          )}
          {isAcc && tab === 'receipts' && (
            <button onClick={() => setModal('receipt')} className="btn-primary">
              <Plus size={16} /> Receipt
            </button>
          )}
          {isAcc && tab === 'payables' && (
            <button onClick={() => setModal('bill')} className="btn-primary">
              <Plus size={16} /> Vendor bill
            </button>
          )}
          {isAcc && tab === 'expenses' && (
            <button onClick={() => setModal('expense')} className="btn-primary">
              <Plus size={16} /> Expense
            </button>
          )}
          {isAcc && tab === 'rates' && (
            <button onClick={() => setModal('rate')} className="btn-primary">
              <Plus size={16} /> Rate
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
          {tab === 'invoices' && (
            <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
              {invoices.length === 0 ? (
                <Empty text="No invoices. Commercial invoices are made from a shipment (Export → shipment → Create commercial invoice); proforma / advance invoices from an order." />
              ) : (
                <table className="w-full min-w-[980px] text-sm">
                  <thead>
                    <tr>
                      <Th>Invoice</Th>
                      <Th>Buyer</Th>
                      <Th>Order · shipment</Th>
                      <Th right>Total</Th>
                      <Th right>Paid · balance</Th>
                      <Th>Due</Th>
                      <Th>Status</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.map((i) => {
                      const b = bal.find((x) => x.id === i.id)
                      const od = b && b.days_overdue > 0 && b.balance > 0.009
                      return (
                        <tr key={i.id} onClick={() => navigate(`/accounts/invoices/${i.id}`)} className="cursor-pointer border-t border-linen-200 hover:bg-white/70">
                          <td className="px-3 py-2.5">
                            <p className="font-mono text-[13px] font-semibold text-ink-800">{i.invoice_no}</p>
                            <p className="text-xs text-text-muted capitalize">
                              {i.inv_type} · {formatDate(i.invoice_date)}
                            </p>
                          </td>
                          <td className="px-3 py-2.5">{i.buyer?.legal_name}</td>
                          <td className="px-3 py-2.5 font-mono text-xs">
                            {i.order?.order_no} {i.shipment && `· ${i.shipment.shipment_no}`}
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{money(i.total, i.currency)}</td>
                          <td className="px-3 py-2.5 text-right text-xs tabular-nums">{b ? `${money(b.paid, i.currency)} · ${money(b.balance, i.currency)}` : '—'}</td>
                          <td className={`px-3 py-2.5 text-xs ${od ? 'font-semibold text-red-700' : ''}`}>
                            {formatDate(i.due_date)}
                            {od && ` · ${b!.days_overdue}d overdue`}
                          </td>
                          <td className="px-3 py-2.5 text-xs capitalize">{b && b.balance <= 0.009 ? <span className="text-emerald-700">Paid</span> : i.status}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {tab === 'receivables' && (
            <>
              <div className="grid gap-3 sm:grid-cols-5">
                {['not_due', '1-30', '31-60', '61-90', '90+'].map((k) => (
                  <div key={k} className={`rounded-2xl p-4 ring-1 ${k !== 'not_due' && bal.some((b) => b.bucket === k) ? 'bg-red-50 ring-red-200' : 'bg-linen-50 ring-linen-200'}`}>
                    <p className="text-xs text-text-muted">{k === 'not_due' ? 'Not yet due' : `${k} days overdue`}</p>
                    <p className="font-display text-xl font-semibold tabular-nums">{inr(bal.filter((b) => b.bucket === k).reduce((a, b) => a + b.balance_inr, 0))}</p>
                  </div>
                ))}
              </div>
              <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
                <table className="w-full min-w-[900px] text-sm">
                  <thead>
                    <tr>
                      <Th>Buyer</Th>
                      <Th right>Outstanding (₹)</Th>
                      <Th right>Overdue (₹)</Th>
                      <Th right>1–30</Th>
                      <Th right>31–60</Th>
                      <Th right>61–90</Th>
                      <Th right>90+</Th>
                      <Th right>Unadjusted advance</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {byBuyer.map((b) => (
                      <tr key={b.name} className="border-t border-linen-200">
                        <td className="px-3 py-2.5">
                          {b.name} <span className="text-xs text-text-muted">{[...b.cur].join(', ')}</span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{inr(b.total)}</td>
                        <td className={`px-3 py-2.5 text-right tabular-nums ${b.overdue ? 'text-red-700' : ''}`}>{inr(b.overdue)}</td>
                        {['1-30', '31-60', '61-90', '90+'].map((k) => (
                          <td key={k} className="px-3 py-2.5 text-right tabular-nums">
                            {b.buckets[k] ? inr(b.buckets[k]) : '—'}
                          </td>
                        ))}
                        <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">{b.advance ? inr(b.advance) : '—'}</td>
                      </tr>
                    ))}
                    {byBuyer.length === 0 && (
                      <tr>
                        <td colSpan={8} className="p-6 text-center text-text-muted">
                          Nothing outstanding.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </section>
              <div className="flex justify-end">
                <button
                  onClick={() =>
                    downloadCSV(
                      `Receivables_${todayISO()}.csv`,
                      ['Invoice', 'Buyer', 'Order', 'Invoice date', 'Due', 'Currency', 'Total', 'Paid', 'Balance', 'Balance INR', 'Days overdue', 'Bucket', 'Realized INR', 'Last receipt'],
                      bal.map((b) => [b.invoice_no, b.buyer_name, b.order_no, b.invoice_date, b.due_date, b.currency, b.total, b.paid, b.balance, b.balance_inr, b.days_overdue, b.bucket, b.realized_inr, b.last_receipt]),
                    )
                  }
                  className="btn-ghost"
                >
                  <Download size={16} /> Export invoice-wise CSV
                </button>
              </div>
              <p className="text-xs text-text-muted">₹ values at the invoice exchange rate. Overdue invoices remind Accounts, Sales and Director every 7 days.</p>
            </>
          )}

          {tab === 'receipts' && (
            <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
              {receipts.length === 0 ? (
                <Empty text="No receipts." />
              ) : (
                <table className="w-full min-w-[1050px] text-sm">
                  <thead>
                    <tr>
                      <Th>Receipt</Th>
                      <Th>Buyer</Th>
                      <Th right>Amount · ₹</Th>
                      <Th>Bank ref</Th>
                      <Th>Applied to</Th>
                      <Th>Export realization</Th>
                      <Th />
                    </tr>
                  </thead>
                  <tbody>
                    {receipts.map((r) => {
                      const un = r.amount - r.allocations.reduce((a, x) => a + x.amount, 0)
                      return (
                        <tr key={r.id} className="border-t border-linen-200">
                          <td className="px-3 py-2.5">
                            <p className="font-mono text-[13px] font-semibold">{r.receipt_no}</p>
                            <p className="text-xs text-text-muted capitalize">
                              {formatDate(r.receipt_date)} · {r.receipt_type}
                            </p>
                          </td>
                          <td className="px-3 py-2.5">{r.buyer?.legal_name}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            <b>{money(r.amount, r.currency)}</b>
                            <span className="block text-xs text-text-muted">
                              {inr(r.amount_inr)} @ {r.exchange_rate}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-xs">
                            {r.mode} {r.bank_ref && `· ${r.bank_ref}`} {r.bank_name && <span className="block text-text-muted">{r.bank_name}</span>}
                          </td>
                          <td className="px-3 py-2.5 text-xs">
                            {r.allocations.map((a) => `${a.invoice?.invoice_no} ${money(a.amount, r.currency)}`).join(', ') || '—'}
                            {un > 0.009 && <span className="block font-semibold text-emerald-700">Unadjusted {money(un, r.currency)}</span>}
                          </td>
                          <td className="px-3 py-2.5 text-xs">
                            {r.realization_ref ? (
                              <>
                                {r.realization_ref} <span className="block text-text-muted">{formatDate(r.realization_date)}</span>
                              </>
                            ) : r.currency !== 'INR' && isAcc ? (
                              <button
                                onClick={async () => {
                                  const ref = prompt('e-BRC / FIRC / realization reference')
                                  if (!ref) return
                                  try {
                                    await saveRealization(r.id, ref, todayISO())
                                    load()
                                  } catch (e) {
                                    show('error', e instanceof Error ? e.message : 'Failed')
                                  }
                                }}
                                className="text-ink-700 hover:underline"
                              >
                                + add e-BRC
                              </button>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {isAcc && un > 0.009 && (
                              <button onClick={() => setAllocFor(r)} className="btn-ghost !py-1 text-xs">
                                Apply
                              </button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {tab === 'payables' && (
            <>
              <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
                {bills.length === 0 ? (
                  <Empty text="No vendor bills." />
                ) : (
                  <table className="w-full min-w-[1000px] text-sm">
                    <thead>
                      <tr>
                        <Th>Bill</Th>
                        <Th>Vendor</Th>
                        <Th>PO · order</Th>
                        <Th right>Total</Th>
                        <Th right>Paid · balance</Th>
                        <Th>Due</Th>
                        <Th>Status</Th>
                        <Th />
                      </tr>
                    </thead>
                    <tbody>
                      {bills.map((b) => (
                        <tr key={b.id} className="border-t border-linen-200">
                          <td className="px-3 py-2.5">
                            <p className="font-mono text-[13px] font-semibold">{b.bill_ref}</p>
                            <p className="text-xs text-text-muted">
                              {b.bill_no} · {formatDate(b.bill_date)} · {b.category.replace('_', ' ')}
                            </p>
                          </td>
                          <td className="px-3 py-2.5">{b.vendor_name}</td>
                          <td className="px-3 py-2.5 font-mono text-xs">
                            {b.po_no} {b.order_no}
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{inr(b.total)}</td>
                          <td className="px-3 py-2.5 text-right text-xs tabular-nums">
                            {inr(b.paid)} · {inr(b.balance)}
                          </td>
                          <td className={`px-3 py-2.5 text-xs ${b.days_overdue > 0 && b.balance > 0 ? 'font-semibold text-red-700' : ''}`}>{formatDate(b.due_date)}</td>
                          <td className="px-3 py-2.5 text-xs capitalize">{b.pay_status}</td>
                          <td className="px-3 py-2.5 text-right">
                            {isAcc && b.balance > 0.009 && (
                              <button onClick={() => setPayFor(b)} className="btn-ghost !py-1 text-xs">
                                Pay
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
              {pays.length > 0 && (
                <div className="rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
                  <p className="mb-2 text-sm font-semibold">Payments made</p>
                  <table className="w-full text-sm">
                    <tbody>
                      {pays.slice(0, 30).map((p) => (
                        <tr key={p.id} className="border-t border-linen-200">
                          <td className="py-1.5 font-mono text-xs">{p.payment_no}</td>
                          <td className="py-1.5">{formatDate(p.payment_date)}</td>
                          <td className="py-1.5">{p.vendor?.name}</td>
                          <td className="py-1.5 text-xs">
                            {p.bill?.bill_ref} {p.bill?.bill_no && `(${p.bill.bill_no})`}
                          </td>
                          <td className="py-1.5 text-xs">
                            {p.mode} {p.ref_no}
                          </td>
                          <td className="py-1.5 text-right font-semibold tabular-nums">{inr(p.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {tab === 'expenses' && (
            <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
              {exps.length === 0 ? (
                <Empty text="No order expenses. Add freight, testing, courier, commission… against an order." />
              ) : (
                <table className="w-full min-w-[760px] text-sm">
                  <thead>
                    <tr>
                      <Th>Date</Th>
                      <Th>Order</Th>
                      <Th>Category</Th>
                      <Th>Description · ref</Th>
                      <Th right>Amount</Th>
                      <Th />
                    </tr>
                  </thead>
                  <tbody>
                    {exps.map((e) => (
                      <tr key={e.id} className="border-t border-linen-200">
                        <td className="px-3 py-2.5">{formatDate(e.expense_date)}</td>
                        <td className="px-3 py-2.5 font-mono text-[13px]">{e.order?.order_no}</td>
                        <td className="px-3 py-2.5 capitalize">{e.category.replace('_', ' ')}</td>
                        <td className="px-3 py-2.5 text-xs">
                          {e.description} {e.ref_no && `· ${e.ref_no}`}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{inr(e.amount_inr)}</td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            onClick={async () => {
                              if (!confirm('Delete expense?')) return
                              try {
                                await deleteExpense(e.id)
                                load()
                              } catch (x) {
                                show('error', x instanceof Error ? x.message : 'Failed')
                              }
                            }}
                            className="text-red-600"
                            aria-label="Delete"
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {tab === 'profit' && (
            <>
              <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
                <table className="w-full min-w-[1200px] text-sm">
                  <thead>
                    <tr>
                      <Th>Order</Th>
                      <Th right>Order value (₹)</Th>
                      <Th right>Est. cost</Th>
                      <Th right>Est. profit</Th>
                      <Th right>Invoiced · received</Th>
                      <Th right>Material issued</Th>
                      <Th right>Expenses + services</Th>
                      <Th right>Actual cost</Th>
                      <Th right>Actual profit</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {profit.map((p) => {
                      const ep = p.est_revenue_inr ? (p.est_profit_inr / p.est_revenue_inr) * 100 : 0
                      const rev = p.invoiced_inr || p.est_revenue_inr
                      const ap = rev ? (p.actual_profit_inr / rev) * 100 : 0
                      return (
                        <tr key={p.order_id} className="border-t border-linen-200">
                          <td className="px-3 py-2.5">
                            <p className="font-mono text-[13px] font-semibold">{p.order_no}</p>
                            <p className="text-xs text-text-muted">
                              {p.buyer_name} · {p.status} · {p.shipped_qty}/{p.total_qty} shipped
                            </p>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {inr(p.est_revenue_inr)}
                            {p.currency !== 'INR' && <span className="block text-xs text-text-muted">{money(p.order_value, p.currency, 0)} @ {p.fx}</span>}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {inr(p.est_cost_inr)}
                            <span className="block text-[11px] text-text-muted">
                              mat {inr(p.est_material_inr)} · CMT {inr(p.est_cmt_inr)}
                            </span>
                          </td>
                          <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${p.est_profit_inr < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                            {inr(p.est_profit_inr)} <span className="block text-xs font-normal">{ep.toFixed(1)}%</span>
                          </td>
                          <td className="px-3 py-2.5 text-right text-xs tabular-nums">
                            {inr(p.invoiced_inr)}
                            <span className="block text-text-muted">{inr(p.received_inr)}</span>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{inr(p.actual_material_inr)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{inr(p.expenses_inr + p.vendor_services_inr)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{inr(p.actual_cost_inr)}</td>
                          <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${p.actual_profit_inr < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                            {inr(p.actual_profit_inr)} <span className="block text-xs font-normal">{ap.toFixed(1)}%</span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </section>
              <p className="text-xs text-text-muted">
                Estimated = approved BOM (material + CMT + overhead) vs order value. Actual = material issued from store + order expenses + vendor service bills + standard CMT/overhead from the BOM, against invoiced value (or order value until invoiced). Accounting ledger and tax returns stay in your accounting system (PDF note).
              </p>
            </>
          )}

          {tab === 'rates' && (
            <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
              {rates.length === 0 ? (
                <Empty text="No exchange rates. Add today’s USD / GBP / EUR rate — invoices and receipts use the latest rate on or before their date." />
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <Th>Date</Th>
                      <Th>Currency</Th>
                      <Th right>1 unit = ₹</Th>
                      <Th>Source</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {rates.map((r) => (
                      <tr key={r.rate_date + r.currency} className="border-t border-linen-200">
                        <td className="px-3 py-2">{formatDate(r.rate_date)}</td>
                        <td className="px-3 py-2 font-mono">{r.currency}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.rate_inr}</td>
                        <td className="px-3 py-2 text-xs">{r.source}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
        </>
      )}

      <FormModal kind={modal} orders={orders} vendors={vendors} invoices={invoices} onClose={() => setModal(null)} onDone={(m, goto) => (setModal(null), show('success', m), goto ? navigate(goto) : notifyExpChanged())} />
      <PayModal bill={payFor} onClose={() => setPayFor(null)} onDone={(m) => (setPayFor(null), show('success', m), notifyExpChanged())} />
      <AllocModal r={allocFor} bal={bal} onClose={() => setAllocFor(null)} onDone={(m) => (setAllocFor(null), show('success', m), notifyExpChanged())} />
      <Toast toast={toast} />
    </div>
  )
}

function FormModal({ kind, orders, vendors, invoices, onClose, onDone }: { kind: 'proforma' | 'receipt' | 'bill' | 'expense' | 'rate' | null; orders: Awaited<ReturnType<typeof fetchOrdersLite>>; vendors: Vendor[]; invoices: Invoice[]; onClose: () => void; onDone: (m: string, goto?: string) => void }) {
  const [f, setF] = useState<Record<string, string>>({})
  const [buyers, setBuyers] = useState<Awaited<ReturnType<typeof fetchBuyers>>>([])
  const [alloc, setAlloc] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!kind) return
    setErr(null)
    setAlloc({})
    const t = todayISO()
    setF(
      kind === 'proforma'
        ? { order_id: '', inv_type: 'proforma', invoice_date: t }
        : kind === 'receipt'
          ? { buyer_id: '', receipt_date: t, receipt_type: 'balance', currency: 'USD', amount: '', exchange_rate: '', bank_charges: '', mode: 'TT / SWIFT', bank_name: '', bank_ref: '', realization_ref: '', realization_date: '', remarks: '', order_id: '' }
          : kind === 'bill'
            ? { vendor_id: '', bill_no: '', bill_date: t, due_date: '', category: 'material', amount: '', tax_amount: '', order_id: '', remarks: '' }
            : kind === 'expense'
              ? { order_id: '', expense_date: t, category: 'freight', description: '', amount_inr: '', ref_no: '' }
              : { rate_date: t, currency: 'USD', rate_inr: '', source: 'Bank / RBI reference' },
    )
    if (kind === 'receipt') fetchBuyers().then(setBuyers)
  }, [kind])
  if (!kind) return null
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }))
  const openInv = invoices.filter((i) => i.status === 'issued' && i.inv_type === 'commercial' && i.buyer_id === f.buyer_id && i.currency === f.currency)
  const titles = { proforma: 'Invoice from order', receipt: 'Buyer receipt', bill: 'Vendor bill', expense: 'Order expense', rate: 'Exchange rate' }
  async function go() {
    setBusy(true)
    setErr(null)
    try {
      if (kind === 'proforma') {
        const id = await createInvoice(f)
        onDone('Invoice created', `/accounts/invoices/${id}`)
      } else if (kind === 'receipt') {
        await postReceipt({ ...f, allocations: Object.entries(alloc).filter(([, v]) => Number(v) > 0).map(([invoice_id, amount]) => ({ invoice_id, amount: Number(amount) })) })
        onDone('Receipt saved')
      } else if (kind === 'bill') {
        if (!f.vendor_id || !f.bill_no.trim()) throw new Error('Select vendor and enter the bill number')
        await saveBill(f)
        onDone('Vendor bill saved')
      } else if (kind === 'expense') {
        if (!f.order_id || !(Number(f.amount_inr) > 0)) throw new Error('Select order and enter the amount')
        await saveExpense(f)
        onDone('Expense saved')
      } else {
        if (!f.currency || !(Number(f.rate_inr) > 0)) throw new Error('Enter currency and rate')
        await saveRate({ rate_date: f.rate_date, currency: f.currency, rate_inr: Number(f.rate_inr), source: f.source })
        onDone('Rate saved')
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed')
      setBusy(false)
    }
  }
  const sel = (k: string, label: string, opts: [string, string][], cls = '') => (
    <Field label={label} className={cls}>
      <select value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} className="input-select w-full">
        <option value="">Select…</option>
        {opts.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </Field>
  )
  const inp = (k: string, label: string, type = 'text', cls = '', ph = '') => (
    <Field label={label} className={cls}>
      <input type={type} value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} className="input" placeholder={ph} />
    </Field>
  )
  return (
    <Modal
      open
      size={kind === 'receipt' ? 'lg' : undefined}
      onClose={() => !busy && onClose()}
      title={titles[kind]}
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button onClick={go} disabled={busy} className="btn-primary">
            {busy && <Spinner />} Save
          </button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {kind === 'proforma' && (
          <>
            {sel('order_id', 'Order', orders.map((o) => [o.id, `${o.order_no} · ${o.currency} ${o.total_value}`]), 'sm:col-span-2')}
            {sel('inv_type', 'Type', [
              ['proforma', 'Proforma invoice (advance / before shipment)'],
              ['commercial', 'Commercial invoice (whole order)'],
            ])}
            {inp('invoice_date', 'Date', 'date')}
            <p className="text-xs text-text-muted sm:col-span-2">Lines are filled from the order styles (qty × unit price). For a shipment-wise commercial invoice use Export → shipment.</p>
          </>
        )}
        {kind === 'receipt' && (
          <>
            {sel('buyer_id', 'Buyer', buyers.map((b) => [b.id, b.legal_name]))}
            {inp('receipt_date', 'Date', 'date')}
            {sel('receipt_type', 'Type', [
              ['advance', 'Advance'],
              ['milestone', 'Milestone'],
              ['balance', 'Balance / against invoice'],
            ])}
            {sel('order_id', 'Order (for advance)', orders.filter((o) => !f.buyer_id || o.buyer_id === f.buyer_id).map((o) => [o.id, o.order_no]))}
            {inp('currency', 'Currency', 'text', '', 'USD')}
            {inp('amount', 'Amount received', 'number')}
            {inp('exchange_rate', 'Exchange rate (₹)', 'number', '', 'blank = latest rate')}
            {inp('bank_charges', 'Bank charges (₹)', 'number')}
            {sel('mode', 'Mode', PAY_MODES.map((m) => [m, m]))}
            {inp('bank_ref', 'Bank / SWIFT ref')}
            {inp('bank_name', 'Bank')}
            {inp('realization_ref', 'e-BRC / FIRC no. (export)')}
            {inp('realization_date', 'Realization date', 'date')}
            {inp('remarks', 'Remarks')}
            {f.buyer_id && (
              <div className="sm:col-span-2">
                <p className="mb-1 text-sm font-medium">Apply to invoices ({f.currency})</p>
                {openInv.length === 0 ? (
                  <p className="text-xs text-text-muted">No open {f.currency} invoices — the amount stays as unadjusted advance.</p>
                ) : (
                  openInv.map((i) => (
                    <div key={i.id} className="flex items-center gap-2 py-1 text-sm">
                      <span className="flex-1">
                        {i.invoice_no} · total {money(i.total, i.currency)}
                      </span>
                      <input type="number" min={0} value={alloc[i.id] ?? ''} onChange={(e) => setAlloc((x) => ({ ...x, [i.id]: e.target.value }))} className="input !w-32 !py-1 text-right text-sm" />
                    </div>
                  ))
                )}
              </div>
            )}
          </>
        )}
        {kind === 'bill' && (
          <>
            {sel('vendor_id', 'Vendor', vendors.map((v) => [v.id, v.name]), 'sm:col-span-2')}
            {inp('bill_no', 'Vendor bill no.')}
            {sel('category', 'Category', BILL_CATS.map((c) => [c, c.replace('_', ' ')]))}
            {inp('bill_date', 'Bill date', 'date')}
            {inp('due_date', 'Due date', 'date')}
            {inp('amount', 'Taxable amount (₹)', 'number')}
            {inp('tax_amount', 'GST (₹)', 'number')}
            {sel('order_id', 'Order (for job work / freight)', orders.map((o) => [o.id, o.order_no]))}
            {inp('remarks', 'Remarks')}
          </>
        )}
        {kind === 'expense' && (
          <>
            {sel('order_id', 'Order', orders.map((o) => [o.id, o.order_no]))}
            {inp('expense_date', 'Date', 'date')}
            {sel('category', 'Category', EXPENSE_CATS.map((c) => [c, c.replace('_', ' ')]))}
            {inp('amount_inr', 'Amount (₹)', 'number')}
            {inp('description', 'Description', 'text', 'sm:col-span-2', 'e.g. CHA charges, lab test, courier of samples')}
            {inp('ref_no', 'Ref / bill no.')}
          </>
        )}
        {kind === 'rate' && (
          <>
            {inp('rate_date', 'Date', 'date')}
            {inp('currency', 'Currency', 'text', '', 'USD')}
            {inp('rate_inr', '1 unit = ₹', 'number')}
            {inp('source', 'Source')}
          </>
        )}
        <ErrorBox text={err} className="sm:col-span-2" />
      </div>
    </Modal>
  )
}

function PayModal({ bill, onClose, onDone }: { bill: VendorBill | null; onClose: () => void; onDone: (m: string) => void }) {
  const [f, setF] = useState({ amount: '', payment_date: todayISO(), mode: 'NEFT', ref_no: '', remarks: '' })
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (bill) {
      setF({ amount: String(bill.balance), payment_date: todayISO(), mode: 'NEFT', ref_no: '', remarks: '' })
      setErr(null)
    }
  }, [bill])
  if (!bill) return null
  return (
    <Modal
      open
      onClose={onClose}
      title={`Pay ${bill.vendor_name}`}
      subtitle={`${bill.bill_ref} · ${bill.bill_no} · balance ${money(bill.balance)}`}
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button
            onClick={async () => {
              try {
                await payBill(bill, f)
                onDone('Payment recorded')
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Failed')
              }
            }}
            className="btn-primary"
          >
            Save payment
          </button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Amount (₹)">
          <input type="number" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} className="input" />
        </Field>
        <Field label="Date">
          <input type="date" value={f.payment_date} onChange={(e) => setF({ ...f, payment_date: e.target.value })} className="input" />
        </Field>
        <Field label="Mode">
          <select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })} className="input-select w-full">
            {PAY_MODES.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </Field>
        <Field label="UTR / cheque no.">
          <input value={f.ref_no} onChange={(e) => setF({ ...f, ref_no: e.target.value })} className="input" />
        </Field>
        <ErrorBox text={err} className="sm:col-span-2" />
      </div>
    </Modal>
  )
}

function AllocModal({ r, bal, onClose, onDone }: { r: Receipt | null; bal: InvBalance[]; onClose: () => void; onDone: (m: string) => void }) {
  const [inv, setInv] = useState('')
  const [amt, setAmt] = useState('')
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    setInv('')
    setAmt('')
    setErr(null)
  }, [r])
  if (!r) return null
  const un = r.amount - r.allocations.reduce((a, x) => a + x.amount, 0)
  const open = bal.filter((b) => b.buyer_id === r.buyer_id && b.currency === r.currency && b.balance > 0.009)
  return (
    <Modal
      open
      onClose={onClose}
      title={`Apply ${r.receipt_no}`}
      subtitle={`Unadjusted ${money(un, r.currency)}`}
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button
            onClick={async () => {
              try {
                await allocateReceipt(r.id, inv, Number(amt))
                onDone('Applied to invoice')
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Failed')
              }
            }}
            className="btn-primary"
          >
            Apply
          </button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Invoice">
          <select
            value={inv}
            onChange={(e) => {
              setInv(e.target.value)
              const b = open.find((x) => x.id === e.target.value)
              if (b) setAmt(String(Math.min(un, b.balance)))
            }}
            className="input-select w-full"
          >
            <option value="">Select…</option>
            {open.map((b) => (
              <option key={b.id} value={b.id}>
                {b.invoice_no} · balance {money(b.balance, b.currency)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Amount">
          <input type="number" value={amt} onChange={(e) => setAmt(e.target.value)} className="input" />
        </Field>
        <ErrorBox text={err} className="sm:col-span-2" />
      </div>
    </Modal>
  )
}
