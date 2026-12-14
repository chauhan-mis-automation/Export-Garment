import { ArrowLeft, CheckCircle2, Plus, Printer, Save, Trash2, XCircle } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import OpsFiles from '../../components/OpsFiles'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { Card, ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatDate } from '../../lib/enquiries'
import { INV_EDIT_ROLES, TAX_MODES, deleteInvoice, fetchBalances, fetchInvLines, fetchInvoice, invoiceAction, money, notifyExpChanged, saveInvoice, type InvBalance, type InvLine, type Invoice } from '../../lib/export'

/** Proforma / commercial invoice (PDF Module 14 + 15) */
export default function InvoicePage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const canEdit = INV_EDIT_ROLES.includes(profile?.role?.code ?? '')
  const { toast, show } = useToast()
  const [inv, setInv] = useState<Invoice | null>(null)
  const [f, setF] = useState<Partial<Invoice>>({})
  const [lines, setLines] = useState<InvLine[]>([])
  const [bal, setBal] = useState<InvBalance | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(async () => {
    const i = await fetchInvoice(id!)
    setInv(i)
    setF(i ?? {})
    if (i) {
      setLines(await fetchInvLines(i.id))
      setBal((await fetchBalances().catch(() => [])).find((b) => b.id === i.id) ?? null)
    }
    setLoading(false)
  }, [id])
  useEffect(() => {
    load()
  }, [load])
  if (loading) return <FullPageLoader />
  if (!inv) return <p className="py-16 text-center text-text-muted">Invoice not found.</p>
  const draft = inv.status === 'draft' && canEdit
  const sub = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0)
  const taxPct = ['igst', 'cgst_sgst'].includes(f.tax_mode ?? '') ? Number(f.tax_pct) || 0 : 0
  const tax = Math.round(sub * taxPct) / 100
  const set = (k: keyof Invoice, v: string) => setF((x) => ({ ...x, [k]: v }))

  async function run(key: string, fn: () => Promise<unknown>, msg: string) {
    setBusy(key)
    setErr(null)
    try {
      await fn()
      show('success', msg)
      notifyExpChanged()
      await load()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Link to="/accounts" className="btn-ghost !px-2.5" aria-label="Back">
            <ArrowLeft size={18} />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-xl font-semibold text-ink-900">{inv.invoice_no}</h2>
              <span className="rounded-full bg-ink-50 px-2.5 py-1 text-xs text-ink-700 capitalize">{inv.inv_type}</span>
              <span className={`rounded-full px-2.5 py-1 text-xs capitalize ${inv.status === 'issued' ? 'bg-emerald-50 text-emerald-700' : inv.status === 'cancelled' ? 'bg-red-50 text-red-700' : 'bg-linen-200'}`}>{inv.status}</span>
              {bal && bal.balance <= 0.009 && <span className="rounded-full bg-emerald-600 px-2.5 py-1 text-xs text-white">Paid</span>}
            </div>
            <p className="mt-1 text-sm text-text-muted">
              {inv.buyer?.legal_name} · {inv.order?.order_no} {inv.order?.buyer_po_no && `· PO ${inv.order.buyer_po_no}`} {inv.shipment && `· ${inv.shipment.shipment_no}`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => window.open(`/accounts/invoices/${inv.id}/print`, '_blank')} className="btn-ghost">
            <Printer size={16} /> Print / PDF
          </button>
          {draft && (
            <>
              <button
                onClick={() => {
                  if (confirm('Delete this draft invoice?')) run('del', async () => (await deleteInvoice(inv.id), navigate('/accounts')), 'Deleted')
                }}
                className="btn-ghost text-red-700"
              >
                <Trash2 size={16} />
              </button>
              <button onClick={() => run('save', () => saveInvoice(inv.id, f, lines), 'Saved')} disabled={busy !== null} className="btn-ghost">
                {busy === 'save' ? <Spinner className="h-4 w-4 border-ink-300 border-t-ink-700" /> : <Save size={16} />} Save
              </button>
              <button
                onClick={() =>
                  run(
                    'issue',
                    async () => {
                      await saveInvoice(inv.id, f, lines)
                      await invoiceAction(inv.id, 'issue')
                    },
                    'Invoice issued — locked',
                  )
                }
                disabled={busy !== null}
                className="btn-primary"
              >
                <CheckCircle2 size={16} /> Issue
              </button>
            </>
          )}
          {canEdit && inv.status === 'issued' && (
            <button
              onClick={() => {
                const r = prompt('Why cancel this invoice?')
                if (r) run('cancel', () => invoiceAction(inv.id, 'cancel', r), 'Invoice cancelled')
              }}
              className="btn-ghost text-red-700"
            >
              <XCircle size={16} /> Cancel invoice
            </button>
          )}
        </div>
      </div>
      <ErrorBox text={err} />
      {inv.cancel_reason && <p className="rounded-xl bg-red-50 px-4 py-2 text-sm text-red-700">Cancelled: {inv.cancel_reason}</p>}

      <Card title="Invoice details">
        <fieldset disabled={!draft} className="grid gap-4 sm:grid-cols-4">
          <Field label="Invoice date">
            <input type="date" value={f.invoice_date ?? ''} onChange={(e) => set('invoice_date', e.target.value)} className="input" />
          </Field>
          <Field label="Due date">
            <input type="date" value={f.due_date ?? ''} onChange={(e) => set('due_date', e.target.value)} className="input" />
          </Field>
          <Field label="Currency">
            <input value={f.currency ?? ''} onChange={(e) => set('currency', e.target.value.toUpperCase())} className="input" />
          </Field>
          <Field label="Exchange rate (1 = ₹)">
            <input type="number" step="any" value={f.exchange_rate ?? ''} onChange={(e) => set('exchange_rate', e.target.value)} className="input" />
          </Field>
          <Field label="Incoterm">
            <input value={f.incoterm ?? ''} onChange={(e) => set('incoterm', e.target.value)} className="input" />
          </Field>
          <Field label="Payment terms" className="sm:col-span-3">
            <input value={f.payment_terms ?? ''} onChange={(e) => set('payment_terms', e.target.value)} className="input" />
          </Field>
          <Field label="GST">
            <select value={f.tax_mode ?? 'none'} onChange={(e) => set('tax_mode', e.target.value)} className="input-select w-full">
              {TAX_MODES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          {['igst', 'cgst_sgst'].includes(f.tax_mode ?? '') ? (
            <Field label="GST %">
              <input type="number" value={f.tax_pct ?? 0} onChange={(e) => set('tax_pct', e.target.value)} className="input" />
            </Field>
          ) : (
            <Field label="LUT ref">
              <input value={f.lut_ref ?? ''} onChange={(e) => set('lut_ref', e.target.value)} className="input" />
            </Field>
          )}
          <Field label="Bank details (printed)" className="sm:col-span-2">
            <textarea rows={2} value={f.bank_details ?? ''} onChange={(e) => set('bank_details', e.target.value)} className="input" placeholder="Bank, A/c no., IFSC, SWIFT" />
          </Field>
          <Field label="Notes / declaration" className="sm:col-span-4">
            <textarea rows={2} value={f.notes ?? ''} onChange={(e) => set('notes', e.target.value)} className="input" placeholder='e.g. "Supply meant for export under LUT without payment of IGST"' />
          </Field>
        </fieldset>
      </Card>

      <Card title="Lines">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="text-left text-xs text-text-muted uppercase">
                <th className="py-2 font-medium">Description</th>
                <th className="py-2 font-medium">HSN</th>
                <th className="py-2 text-right font-medium">Qty</th>
                <th className="py-2 font-medium">UOM</th>
                <th className="py-2 text-right font-medium">Rate ({f.currency})</th>
                <th className="py-2 text-right font-medium">Amount</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const up = (p: Partial<InvLine>) => setLines((x) => x.map((y, j) => (j === i ? { ...y, ...p } : y)))
                return (
                  <tr key={i} className="border-t border-linen-200">
                    <td className="py-1.5 pr-2">{draft ? <input value={l.description} onChange={(e) => up({ description: e.target.value })} className="input !py-1.5 text-sm" /> : l.description}</td>
                    <td className="py-1.5 pr-2">{draft ? <input value={l.hsn_code ?? ''} onChange={(e) => up({ hsn_code: e.target.value })} className="input !w-24 !py-1.5 text-sm" placeholder="6204" /> : l.hsn_code}</td>
                    <td className="py-1.5 pr-2 text-right">{draft ? <input type="number" value={l.qty} onChange={(e) => up({ qty: Number(e.target.value) })} className="input !w-24 !py-1.5 text-right text-sm" /> : l.qty}</td>
                    <td className="py-1.5 pr-2">{draft ? <input value={l.uom} onChange={(e) => up({ uom: e.target.value })} className="input !w-16 !py-1.5 text-sm" /> : l.uom}</td>
                    <td className="py-1.5 pr-2 text-right">{draft ? <input type="number" step="any" value={l.rate} onChange={(e) => up({ rate: Number(e.target.value) })} className="input !w-24 !py-1.5 text-right text-sm" /> : l.rate}</td>
                    <td className="py-1.5 text-right font-semibold tabular-nums">{money((Number(l.qty) || 0) * (Number(l.rate) || 0), f.currency)}</td>
                    <td className="py-1.5 text-right">
                      {draft && (
                        <button onClick={() => setLines((x) => x.filter((_, j) => j !== i))} className="text-red-600" aria-label="Remove">
                          <Trash2 size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {draft && (
          <button onClick={() => setLines((x) => [...x, { sort_order: x.length + 1, order_id: inv.order_id, order_style_id: null, description: '', hsn_code: '', qty: 1, uom: 'pcs', rate: 0 }])} className="btn-ghost mt-2 !py-1.5 text-sm">
            <Plus size={14} /> Add line (freight, testing…)
          </button>
        )}
        <div className="mt-4 ml-auto w-full max-w-sm space-y-1 text-sm">
          <p className="flex justify-between">
            <span>Subtotal</span>
            <span className="tabular-nums">{money(sub, f.currency)}</span>
          </p>
          {taxPct > 0 && (
            <p className="flex justify-between">
              <span>
                {f.tax_mode === 'igst' ? 'IGST' : 'CGST + SGST'} {taxPct}%
              </span>
              <span className="tabular-nums">{money(tax, f.currency)}</span>
            </p>
          )}
          <p className="flex justify-between border-t border-linen-300 pt-1 text-base font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{money(sub + tax, f.currency)}</span>
          </p>
          {f.currency !== 'INR' && <p className="text-right text-xs text-text-muted">≈ {money((sub + tax) * Number(f.exchange_rate || 1), 'INR')}</p>}
          {bal && (
            <p className="flex justify-between text-xs">
              <span>
                Received {money(bal.paid, inv.currency)} · due {formatDate(bal.due_date)}
              </span>
              <span className={bal.balance > 0.009 ? 'font-semibold text-red-700' : 'text-emerald-700'}>Balance {money(bal.balance, inv.currency)}</span>
            </p>
          )}
        </div>
      </Card>
      <OpsFiles type="invoice" id={inv.id} refNo={inv.invoice_no} orderId={inv.order_id} categories={['commercial_invoice', 'proforma_invoice', 'bank_document', 'other']} title="Invoice files (signed copy, bank documents)" canUpload={canEdit} />
      <Toast toast={toast} />
    </div>
  )
}
