import { ArrowLeft, Ban, CheckCircle2, MessageSquare, PackageCheck, Plus, Printer, Save, Send, Trash2, Truck, XCircle } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ItemSelect, Pill, Th, useItems } from '../../components/purchase/Bits'
import { FullPageLoader } from '../../components/ProtectedRoute'
import Modal from '../../components/ui/Modal'
import { Card, ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatDate, todayISO } from '../../lib/enquiries'
import { fetchIssueTargets, fetchWarehouses, inr, qtyFmt, type Warehouse } from '../../lib/inventory'
import {
  GRN_ROLES,
  OPEN_PO,
  PO_STATUSES,
  PUR_EDIT_ROLES,
  deletePO,
  fetchEvents,
  fetchGRNs,
  fetchPO,
  fetchVendors,
  notifyPurchaseChanged,
  poAction,
  savePO,
  type GRN,
  type PO,
  type POLine,
  type PurchaseEvent,
  type Vendor,
} from '../../lib/purchase'

const EVENT: Record<string, string> = { created: 'Created', submit: 'Submitted for approval', approve: 'Approved', reject: 'Sent back', send: 'Sent to vendor', followup: 'Vendor follow-up', cancel: 'Cancelled', close: 'Short-closed', grn: 'Material received' }

/** PO: item, specification, qty, rate, GST, delivery schedule, terms — approval by amount (PDF Module 6) */
export default function PoPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { profile, rights } = useAuth()
  const role = profile?.role?.code ?? ''
  const canEdit = PUR_EDIT_ROLES.includes(role)
  const canGrn = GRN_ROLES.includes(role)
  const canApprove = rights.includes('purchase_order') || rights.includes('purchase_order_small')
  const { items } = useItems()
  const { toast, show } = useToast()

  const [po, setPo] = useState<PO | null>(null)
  const [h, setH] = useState<Partial<PO>>({})
  const [lines, setLines] = useState<POLine[]>([])
  const [grns, setGrns] = useState<GRN[]>([])
  const [events, setEvents] = useState<PurchaseEvent[]>([])
  const [vendors, setVendors] = useState<Vendor[]>([])
  const [whs, setWhs] = useState<Warehouse[]>([])
  const [orders, setOrders] = useState<{ id: string; no: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [act, setAct] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!id) return
    try {
      const p = await fetchPO(id)
      setPo(p)
      if (!p) return
      setH(p)
      setLines(p.lines.map((l) => ({ ...l, _k: l.id })))
      setDirty(false)
      const [g, e] = await Promise.all([fetchGRNs(p.id), fetchEvents('po', p.id)])
      setGrns(g)
      setEvents(e)
    } finally {
      setLoading(false)
    }
  }, [id])
  useEffect(() => {
    load()
    fetchVendors().then(setVendors).catch(() => undefined)
    fetchWarehouses().then(setWhs).catch(() => undefined)
    fetchIssueTargets().then((t) => setOrders(Array.from(new Map(t.map((x) => [x.order_id, { id: x.order_id, no: x.order_no }])).values())))
  }, [load])
  useEffect(() => {
    const msg = (location.state as { toast?: string } | null)?.toast
    if (msg) {
      show('success', msg)
      navigate(location.pathname, { replace: true, state: null })
    }
  }, [location, navigate, show])

  if (loading) return <FullPageLoader />
  if (!po)
    return (
      <div className="py-16 text-center">
        <p className="text-text-muted">PO not found, or you do not have permission to view it.</p>
        <Link to="/purchase?tab=po" className="btn-ghost mt-4">
          <ArrowLeft size={16} /> Purchase
        </Link>
      </div>
    )

  const editable = canEdit && ['draft', 'rejected'].includes(po.status)
  const open = OPEN_PO.includes(po.status)
  const late = open && po.delivery_date && po.delivery_date < todayISO()
  const sub = lines.reduce((t, l) => t + Number(l.qty || 0) * Number(l.rate || 0), 0)
  const tax = lines.reduce((t, l) => t + (Number(l.qty || 0) * Number(l.rate || 0) * Number(l.gst_pct || 0)) / 100, 0)
  const setL = (k: string, patch: Partial<POLine>) => {
    setLines((x) => x.map((l) => (l._k === k ? { ...l, ...patch } : l)))
    setDirty(true)
  }
  const setHd = (patch: Partial<PO>) => {
    setH((x) => ({ ...x, ...patch }))
    setDirty(true)
  }

  async function save(quiet = false) {
    if (lines.some((l) => !l.item_id || !(Number(l.qty) > 0))) {
      show('error', 'Every line needs an item and quantity')
      return false
    }
    setSaving(true)
    try {
      await savePO(po!, h, lines)
      if (!quiet) show('success', 'PO saved')
      await load()
      notifyPurchaseChanged()
      return true
    } catch (e) {
      show('error', e instanceof Error ? e.message : 'Could not save')
      return false
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <Link to="/purchase?tab=po" className="btn-ghost !px-2.5" aria-label="Back">
            <ArrowLeft size={18} />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-xl font-semibold text-ink-900">{po.po_no}</h2>
              <Pill list={PO_STATUSES} value={po.status} />
              {late && <span className="rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">Delivery overdue</span>}
            </div>
            <p className="mt-1 text-sm text-text-muted">
              {po.vendor?.name} · {formatDate(po.po_date)} {po.rfq && `· from ${po.rfq.rfq_no}`} {po.order && `· for ${po.order.order_no}`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!['draft'].includes(po.status) && (
            <Link to={`/purchase/po/${po.id}/print`} target="_blank" className="btn-ghost">
              <Printer size={15} /> Print PO
            </Link>
          )}
          {editable && (
            <>
              {po.status === 'draft' && (
                <button
                  onClick={async () => {
                    if (!confirm(`Delete draft ${po.po_no}?`)) return
                    try {
                      await deletePO(po.id)
                      notifyPurchaseChanged()
                      navigate('/purchase?tab=po')
                    } catch (e) {
                      show('error', e instanceof Error ? e.message : 'Could not delete')
                    }
                  }}
                  className="btn-ghost !text-red-600"
                >
                  <Trash2 size={15} /> Delete
                </button>
              )}
              <button onClick={() => save()} disabled={saving || !dirty} className="btn-ghost">
                <Save size={15} /> Save
              </button>
              <button
                onClick={async () => {
                  if (dirty && !(await save(true))) return
                  setAct('submit')
                }}
                className="btn-primary"
              >
                <Send size={15} /> Submit for approval
              </button>
            </>
          )}
          {po.status === 'pending_approval' && canApprove && (
            <>
              <button onClick={() => setAct('reject')} className="btn-ghost !text-red-600">
                <XCircle size={15} /> Send back
              </button>
              <button onClick={() => setAct('approve')} className="btn-primary !bg-emerald-600 hover:!bg-emerald-700">
                <CheckCircle2 size={15} /> Approve
              </button>
            </>
          )}
          {po.status === 'approved' && canEdit && (
            <button onClick={() => setAct('send')} className="btn-primary">
              <Send size={15} /> Mark sent to vendor
            </button>
          )}
          {open && canEdit && (
            <button onClick={() => setAct('followup')} className="btn-ghost">
              <MessageSquare size={15} /> Vendor follow-up
            </button>
          )}
          {open && canGrn && (
            <Link to={`/purchase/po/${po.id}/grn`} className="btn-primary">
              <PackageCheck size={15} /> Receive material (GRN)
            </Link>
          )}
          {open && canEdit && (
            <button onClick={() => setAct(grns.length ? 'close' : 'cancel')} className="btn-ghost !text-red-600">
              <Ban size={15} /> {grns.length ? 'Short-close' : 'Cancel PO'}
            </button>
          )}
        </div>
      </div>

      {po.decision_note && <div className={`rounded-2xl border p-4 text-sm ${po.status === 'rejected' ? 'border-red-200 bg-red-50 text-red-800' : 'border-linen-300 bg-linen-100'}`}>“{po.decision_note}”</div>}
      {po.status === 'pending_approval' && (
        <div className="rounded-2xl border border-marigold-300 bg-marigold-100 p-4 text-sm text-marigold-600">Waiting for approval. POs up to the limit go to the Purchase Manager, bigger ones to the Director (Admin → Security & approvals).</div>
      )}

      <Card title="Order details">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Vendor">
            {editable ? (
              <select value={h.vendor_id ?? ''} onChange={(e) => setHd({ vendor_id: e.target.value })} className="input-select w-full">
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-sm font-medium">
                {po.vendor?.name}
                <span className="block text-xs text-text-muted">
                  {po.vendor?.gstin ?? ''} {po.vendor?.phone ?? ''}
                </span>
              </p>
            )}
          </Field>
          <Field label="For order">
            {editable ? (
              <select value={h.order_id ?? ''} onChange={(e) => setHd({ order_id: e.target.value || null })} className="input-select w-full">
                <option value="">General / stock</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.no}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-sm font-medium">{po.order?.order_no ?? 'General / stock'}</p>
            )}
          </Field>
          <Field label="Expected delivery" required>
            {editable ? <input type="date" value={h.delivery_date ?? ''} onChange={(e) => setHd({ delivery_date: e.target.value })} className="input" /> : <p className={`text-sm font-medium ${late ? 'text-red-700' : ''}`}>{formatDate(po.delivery_date)}</p>}
          </Field>
          <Field label="Deliver to">
            {editable ? (
              <select value={h.warehouse_id ?? ''} onChange={(e) => setHd({ warehouse_id: e.target.value })} className="input-select w-full">
                {whs.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-sm font-medium">{po.warehouse?.name ?? '—'}</p>
            )}
          </Field>
          <Field label="Payment terms" className="sm:col-span-2">
            {editable ? <input value={h.payment_terms ?? ''} onChange={(e) => setHd({ payment_terms: e.target.value })} className="input" /> : <p className="text-sm">{po.payment_terms ?? '—'}</p>}
          </Field>
          <Field label="Terms & conditions" className="sm:col-span-2">
            {editable ? (
              <textarea value={h.terms ?? ''} onChange={(e) => setHd({ terms: e.target.value })} rows={2} className="input resize-y" placeholder="e.g. Shade as per approved lab dip; shrinkage ≤ 5%; test report with delivery" />
            ) : (
              <p className="text-sm whitespace-pre-line">{po.terms ?? '—'}</p>
            )}
          </Field>
          {open && po.next_followup && (
            <p className={`text-sm sm:col-span-4 ${po.next_followup <= todayISO() ? 'font-semibold text-marigold-600' : 'text-text-muted'}`}>Next vendor follow-up: {formatDate(po.next_followup)}</p>
          )}
        </div>
      </Card>

      <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
        <table className="w-full min-w-[1080px] text-sm">
          <thead>
            <tr>
              <Th>Item & specification</Th>
              <Th right>Qty</Th>
              <Th right>Rate ₹</Th>
              <Th right>GST %</Th>
              <Th right>Amount</Th>
              <Th>Delivery</Th>
              {!editable && <Th right>Received</Th>}
              {!editable && <Th right>Accepted / rejected</Th>}
              {editable && <Th />}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const it = items.find((i) => i.id === l.item_id) ?? l.item
              const amt = Number(l.qty || 0) * Number(l.rate || 0)
              return (
                <tr key={l._k} className="border-t border-linen-200 align-top">
                  <td className="min-w-[280px] px-3 py-2">
                    {editable ? (
                      <div className="space-y-1">
                        <ItemSelect
                          items={items}
                          value={l.item_id}
                          onChange={(v, i) => setL(l._k!, { item_id: v, specification: l.specification || i?.specification || null, gst_pct: l.gst_pct || i?.gst_pct || 0, rate: l.rate || i?.last_rate || 0 })}
                        />
                        <input value={l.specification ?? ''} onChange={(e) => setL(l._k!, { specification: e.target.value })} className="input !py-1 text-xs" placeholder="Specification for vendor" />
                      </div>
                    ) : (
                      <>
                        <p className="font-medium text-text-strong">{it?.name}</p>
                        <p className="text-xs text-text-muted">
                          {l.item?.item_code} {l.specification ? `· ${l.specification}` : ''} {l.order ? `· ${l.order.order_no}` : ''}
                        </p>
                      </>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {editable ? (
                      <input type="number" min={0} value={l.qty} onChange={(e) => setL(l._k!, { qty: Number(e.target.value) })} className="input !w-28 !py-1.5 text-right text-sm" />
                    ) : (
                      <span className="tabular-nums">
                        {qtyFmt(l.qty)} {it?.uom}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">{editable ? <input type="number" min={0} step="any" value={l.rate} onChange={(e) => setL(l._k!, { rate: Number(e.target.value) })} className="input !w-24 !py-1.5 text-right text-sm" /> : <span className="tabular-nums">{qtyFmt(l.rate, 4)}</span>}</td>
                  <td className="px-3 py-2 text-right">{editable ? <input type="number" min={0} value={l.gst_pct} onChange={(e) => setL(l._k!, { gst_pct: Number(e.target.value) })} className="input !w-16 !py-1.5 text-right text-sm" /> : <span>{l.gst_pct}%</span>}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{inr(amt)}</td>
                  <td className="px-3 py-2">{editable ? <input type="date" value={l.delivery_date ?? ''} onChange={(e) => setL(l._k!, { delivery_date: e.target.value })} className="input !py-1.5 text-sm" /> : formatDate(l.delivery_date ?? po.delivery_date)}</td>
                  {!editable && <td className="px-3 py-2 text-right tabular-nums">{qtyFmt(l.received_qty)}</td>}
                  {!editable && (
                    <td className="px-3 py-2 text-right tabular-nums">
                      <span className="text-emerald-700">{qtyFmt(l.accepted_qty)}</span> / <span className={Number(l.rejected_qty) ? 'text-red-700' : 'text-text-muted'}>{qtyFmt(l.rejected_qty)}</span>
                      {Number(l.accepted_qty) < Number(l.qty) && open && <span className="block text-[11px] text-orange-700">balance {qtyFmt(Number(l.qty) - Number(l.accepted_qty))}</span>}
                    </td>
                  )}
                  {editable && (
                    <td className="px-2 py-2">
                      <button
                        onClick={() => {
                          setLines((x) => x.filter((y) => y._k !== l._k))
                          setDirty(true)
                        }}
                        className="p-1.5 text-red-600"
                        aria-label="Remove"
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-linen-300 text-sm">
              <td colSpan={4} className="px-3 py-2 text-right text-text-muted">
                Subtotal · GST · <b>Total</b>
              </td>
              <td className="px-3 py-2 text-right tabular-nums" colSpan={editable ? 3 : 4}>
                {inr(sub)} · {inr(tax)} · <b>{inr(sub + tax)}</b>
              </td>
            </tr>
          </tfoot>
        </table>
        {editable && (
          <div className="border-t border-linen-200 p-3">
            <button
              onClick={() => {
                setLines((x) => [...x, { _k: crypto.randomUUID(), sort_order: x.length + 1, item_id: '', specification: '', qty: 0, rate: 0, gst_pct: 0, delivery_date: null, order_id: null, order_style_id: null }])
                setDirty(true)
              }}
              className="btn-ghost !py-1.5 text-sm"
            >
              <Plus size={14} /> Add line
            </button>
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={`GRNs (${grns.length})`}>
          {grns.length === 0 ? (
            <p className="text-sm text-text-muted">Nothing received yet.</p>
          ) : (
            <ul className="space-y-2">
              {grns.map((g) => (
                <li key={g.id} className="rounded-xl bg-white p-3 text-sm ring-1 ring-linen-200">
                  <div className="flex items-center gap-2">
                    <Truck size={15} className="text-ink-600" />
                    <span className="font-mono text-[13px] font-semibold">{g.grn_no}</span>
                    <span className="text-xs text-text-muted">
                      {formatDate(g.received_date)} · challan {g.challan_no ?? '—'} · invoice {g.invoice_no ?? '—'}
                    </span>
                  </div>
                  <ul className="mt-1 text-xs">
                    {g.lines.map((l) => (
                      <li key={l.id}>
                        {l.item?.name}: received {qtyFmt(l.received_qty)}, accepted <b className="text-emerald-700">{qtyFmt(l.accepted_qty)}</b>
                        {Number(l.rejected_qty) > 0 && (
                          <span className="text-red-700">
                            , rejected {qtyFmt(l.rejected_qty)} ({l.reject_reason})
                          </span>
                        )}
                        {Number(l.short_qty) > 0 && <span className="text-orange-700">, short vs challan {qtyFmt(l.short_qty)}</span>}
                        {Number(l.excess_qty) > 0 && <span className="text-orange-700">, excess {qtyFmt(l.excess_qty)}</span>}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="History">
          <ul className="space-y-2 text-sm">
            {events.map((e) => (
              <li key={e.id}>
                <b>{EVENT[e.event] ?? e.event}</b> {e.note && `— ${e.note}`}
                <span className="block text-xs text-text-muted">
                  {new Date(e.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} · {e.by?.full_name ?? 'System'}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <ActionModal
        kind={act}
        po={po}
        onClose={() => setAct(null)}
        onDone={async (m) => {
          setAct(null)
          notifyPurchaseChanged()
          show('success', m)
          await load()
        }}
      />
      {dirty && editable && (
        <div className="sticky bottom-4 z-20 flex items-center justify-between rounded-2xl bg-ink-900 px-4 py-3 text-sm text-white shadow-lg">
          <span>Unsaved changes</span>
          <button onClick={() => save()} disabled={saving} className="rounded-lg bg-marigold-400 px-3 py-1.5 font-semibold text-ink-900">
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      )}
      <Toast toast={toast} />
    </div>
  )
}

function ActionModal({ kind, po, onClose, onDone }: { kind: string | null; po: PO; onClose: () => void; onDone: (m: string) => void }) {
  const [note, setNote] = useState('')
  const [date, setDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    setNote('')
    setDate(kind === 'send' ? (po.delivery_date ? new Date(new Date(po.delivery_date).getTime() - 3 * 86400000).toISOString().slice(0, 10) : '') : '')
    setErr(null)
    setBusy(false)
  }, [kind, po.delivery_date])
  const cfg: Record<string, { t: string; ok: string; needNote?: boolean; date?: string; noteLabel?: string }> = {
    submit: { t: 'Submit PO for approval', ok: 'Submitted for approval' },
    approve: { t: `Approve ${po.po_no} (${inr(po.grand_total)})`, ok: 'PO approved' },
    reject: { t: 'Send back', ok: 'Sent back', needNote: true },
    send: { t: 'Mark as sent to vendor', ok: 'Marked sent — follow-up date set', date: 'First follow-up on', noteLabel: 'Note (e.g. emailed to vendor)' },
    followup: { t: 'Vendor follow-up', ok: 'Follow-up saved', needNote: true, date: 'Next follow-up on', noteLabel: 'What did the vendor say?' },
    cancel: { t: 'Cancel PO', ok: 'PO cancelled', needNote: true },
    close: { t: 'Short-close PO', ok: 'PO short-closed', needNote: true, noteLabel: 'Why is the balance not needed?' },
  }
  const c = kind ? cfg[kind] : null
  return (
    <Modal
      open={!!kind}
      onClose={() => !busy && onClose()}
      title={c?.t ?? ''}
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button
            onClick={async () => {
              if (c?.needNote && !note.trim()) return setErr('Please write a note')
              setBusy(true)
              setErr(null)
              try {
                await poAction(po.id, kind!, note, date || null)
                onDone(c!.ok)
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Failed')
                setBusy(false)
              }
            }}
            disabled={busy}
            className={`btn-primary ${['reject', 'cancel', 'close'].includes(kind ?? '') ? '!bg-red-600' : kind === 'approve' ? '!bg-emerald-600' : ''}`}
          >
            {busy && <Spinner />} Confirm
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {c?.date && (
          <Field label={c.date}>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input" />
          </Field>
        )}
        <Field label={c?.noteLabel ?? (c?.needNote ? 'Reason' : 'Comment (optional)')} required={c?.needNote}>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className="input resize-none" />
        </Field>
        <ErrorBox text={err} />
      </div>
    </Modal>
  )
}
