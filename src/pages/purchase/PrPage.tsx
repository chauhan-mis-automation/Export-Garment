import { ArrowLeft, CheckCircle2, FileText, Plus, Save, Send, Trash2, XCircle } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ItemSelect, Pill, Th, useItems } from '../../components/purchase/Bits'
import { FullPageLoader } from '../../components/ProtectedRoute'
import Modal from '../../components/ui/Modal'
import { Card, ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatDate } from '../../lib/enquiries'
import { fetchIssueTargets, qtyFmt } from '../../lib/inventory'
import {
  PR_CREATE_ROLES,
  PR_STATUSES,
  PUR_EDIT_ROLES,
  createPoFromPr,
  createRfq,
  fetchEvents,
  fetchPR,
  fetchVendors,
  notifyPurchaseChanged,
  prAction,
  saveManualPR,
  type PR,
  type PurchaseEvent,
  type Vendor,
} from '../../lib/purchase'

type Line = { _k: string; item_id: string; qty: string; required_by: string; note: string }

/** PR: approved material requirement ya manual request (PDF Module 6) */
export default function PrPage() {
  const { id } = useParams()
  const isNew = !id || id === 'new'
  const navigate = useNavigate()
  const location = useLocation()
  const { profile, rights } = useAuth()
  const role = profile?.role?.code ?? ''
  const canCreate = PR_CREATE_ROLES.includes(role)
  const canBuy = PUR_EDIT_ROLES.includes(role)
  const canApprove = rights.includes('purchase_requisition')
  const { items } = useItems()
  const { toast, show } = useToast()

  const [pr, setPr] = useState<PR | null>(null)
  const [events, setEvents] = useState<PurchaseEvent[]>([])
  const [vendors, setVendors] = useState<Vendor[]>([])
  const [orders, setOrders] = useState<{ id: string; no: string }[]>([])
  const [loading, setLoading] = useState(!isNew)
  const [err, setErr] = useState<string | null>(null)
  const [h, setH] = useState({ order_id: '', required_by: '', remarks: '' })
  const [lines, setLines] = useState<Line[]>([{ _k: crypto.randomUUID(), item_id: '', qty: '', required_by: '', note: '' }])
  const [saving, setSaving] = useState(false)
  const [act, setAct] = useState<'approve' | 'reject' | 'close' | null>(null)
  const [rfqOpen, setRfqOpen] = useState(false)
  const [poOpen, setPoOpen] = useState(false)

  const load = useCallback(async () => {
    fetchVendors()
      .then((v) => setVendors(v.filter((x) => x.is_active)))
      .catch(() => undefined)
    fetchIssueTargets().then((t) => setOrders(Array.from(new Map(t.map((x) => [x.order_id, { id: x.order_id, no: x.order_no }])).values())))
    if (isNew) return
    try {
      const p = await fetchPR(id!)
      setPr(p)
      if (!p) return setErr('PR not found, or you do not have permission to view it.')
      setH({ order_id: p.order_id ?? '', required_by: p.required_by ?? '', remarks: p.remarks ?? '' })
      setLines(p.lines.map((l) => ({ _k: l.id, item_id: l.item_id, qty: String(l.qty), required_by: l.required_by ?? '', note: l.note ?? '' })))
      setEvents(await fetchEvents('pr', p.id))
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load')
    } finally {
      setLoading(false)
    }
  }, [id, isNew])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    const msg = (location.state as { toast?: string } | null)?.toast
    if (msg) {
      show('success', msg)
      navigate(location.pathname, { replace: true, state: null })
    }
  }, [location, navigate, show])

  if (loading) return <FullPageLoader />
  if (!isNew && !pr)
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-text-muted">{err}</p>
        <Link to="/purchase?tab=pr" className="btn-ghost mt-4">
          <ArrowLeft size={16} /> Purchase
        </Link>
      </div>
    )

  const editable = canCreate && (isNew || (pr && ['draft', 'rejected'].includes(pr.status) && pr.source === 'manual'))
  const toOrder = pr?.lines.filter((l) => l.qty > l.ordered_qty) ?? []

  async function save(submit: boolean) {
    const ls = lines.filter((l) => l.item_id && Number(l.qty) > 0)
    if (!ls.length) return show('error', 'Add at least one item with quantity')
    setSaving(true)
    try {
      const pid = await saveManualPR(isNew ? null : pr!.id, { order_id: h.order_id || null, required_by: h.required_by || null, remarks: h.remarks.trim() || null }, ls.map((l) => ({ item_id: l.item_id, qty: Number(l.qty), required_by: l.required_by || null, note: l.note.trim() || null })))
      if (submit) await prAction(pid, 'submit')
      notifyPurchaseChanged()
      if (isNew) navigate(`/purchase/pr/${pid}`, { replace: true, state: { toast: submit ? 'PR submitted for approval' : 'PR saved as draft' } })
      else {
        show('success', submit ? 'PR submitted for approval' : 'PR saved')
        await load()
      }
    } catch (e) {
      show('error', e instanceof Error ? e.message : 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <Link to="/purchase?tab=pr" className="btn-ghost !px-2.5" aria-label="Back">
            <ArrowLeft size={18} />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-xl font-semibold text-ink-900">{pr?.pr_no ?? 'New purchase requisition'}</h2>
              {pr && <Pill list={PR_STATUSES} value={pr.status} />}
            </div>
            <p className="mt-1 text-sm text-text-muted">
              {pr ? `${pr.source === 'bom' ? 'From approved BOM shortage' : 'Manual request'} · ${pr.requester?.full_name ?? ''} · ${formatDate(pr.created_at)}` : 'Manual request — for BOM materials use Purchase → Material requirement'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {editable && (
            <>
              <button onClick={() => save(false)} disabled={saving} className="btn-ghost">
                <Save size={15} /> Save draft
              </button>
              <button onClick={() => save(true)} disabled={saving} className="btn-primary">
                {saving ? <Spinner /> : <Send size={15} />} Submit for approval
              </button>
            </>
          )}
          {pr?.status === 'submitted' && canApprove && (
            <>
              <button onClick={() => setAct('reject')} className="btn-ghost !text-red-600">
                <XCircle size={15} /> Reject
              </button>
              <button onClick={() => setAct('approve')} className="btn-primary !bg-emerald-600 hover:!bg-emerald-700">
                <CheckCircle2 size={15} /> Approve
              </button>
            </>
          )}
          {pr?.status === 'approved' && canBuy && toOrder.length > 0 && (
            <>
              <button onClick={() => setRfqOpen(true)} className="btn-ghost">
                <FileText size={15} /> Send RFQ to vendors
              </button>
              <button onClick={() => setPoOpen(true)} className="btn-primary">
                <Plus size={15} /> Create PO directly
              </button>
            </>
          )}
          {pr?.status === 'approved' && canBuy && (
            <button onClick={() => setAct('close')} className="btn-ghost">
              Close PR
            </button>
          )}
        </div>
      </div>

      {pr?.decision_note && <div className={`rounded-2xl border p-4 text-sm ${pr.status === 'rejected' ? 'border-red-200 bg-red-50 text-red-800' : 'border-linen-300 bg-linen-100'}`}>“{pr.decision_note}”</div>}

      {editable && (
        <Card title="Request">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="For order (optional)">
              <select value={h.order_id} onChange={(e) => setH({ ...h, order_id: e.target.value })} className="input-select w-full">
                <option value="">General / stock</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.no}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Required by">
              <input type="date" value={h.required_by} onChange={(e) => setH({ ...h, required_by: e.target.value })} className="input" />
            </Field>
            <Field label="Remarks">
              <input value={h.remarks} onChange={(e) => setH({ ...h, remarks: e.target.value })} className="input" placeholder="e.g. Sample yardage for proto" />
            </Field>
          </div>
        </Card>
      )}

      <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr>
              <Th>Item</Th>
              <Th>Order</Th>
              <Th right>Qty</Th>
              <Th right>Ordered (PO)</Th>
              <Th>Required by</Th>
              <Th>Note</Th>
              {editable && <Th />}
            </tr>
          </thead>
          <tbody>
            {editable
              ? lines.map((l) => {
                  const it = items.find((i) => i.id === l.item_id)
                  return (
                    <tr key={l._k} className="border-t border-linen-200">
                      <td className="min-w-[280px] px-3 py-2">
                        <ItemSelect items={items} value={l.item_id} onChange={(v) => setLines((x) => x.map((y) => (y._k === l._k ? { ...y, item_id: v } : y)))} />
                      </td>
                      <td className="px-3 py-2 text-text-muted">{orders.find((o) => o.id === h.order_id)?.no ?? '—'}</td>
                      <td className="px-3 py-2 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <input type="number" min={0} value={l.qty} onChange={(e) => setLines((x) => x.map((y) => (y._k === l._k ? { ...y, qty: e.target.value } : y)))} className="input !w-28 !py-1.5 text-right text-sm" />
                          <span className="text-xs text-text-muted">{it?.uom}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right text-text-muted">—</td>
                      <td className="px-3 py-2">
                        <input type="date" value={l.required_by} onChange={(e) => setLines((x) => x.map((y) => (y._k === l._k ? { ...y, required_by: e.target.value } : y)))} className="input !py-1.5 text-sm" />
                      </td>
                      <td className="px-3 py-2">
                        <input value={l.note} onChange={(e) => setLines((x) => x.map((y) => (y._k === l._k ? { ...y, note: e.target.value } : y)))} className="input !py-1.5 text-sm" />
                      </td>
                      <td className="px-2">
                        <button onClick={() => setLines((x) => x.filter((y) => y._k !== l._k))} className="p-1.5 text-red-600" aria-label="Remove">
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  )
                })
              : pr!.lines.map((l) => (
                  <tr key={l.id} className="border-t border-linen-200">
                    <td className="px-3 py-2.5">
                      <p className="font-medium text-text-strong">{l.item?.name}</p>
                      <p className="text-xs text-text-muted">
                        {l.item?.item_code} {l.item?.specification ? `· ${l.item.specification}` : ''}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[13px]">{l.order?.order_no ?? '—'}</td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                      {qtyFmt(l.qty)} {l.item?.uom}
                    </td>
                    <td className={`px-3 py-2.5 text-right tabular-nums ${l.ordered_qty >= l.qty ? 'text-emerald-700' : ''}`}>{qtyFmt(l.ordered_qty)}</td>
                    <td className="px-3 py-2.5">{formatDate(l.required_by)}</td>
                    <td className="px-3 py-2.5 text-xs text-text-muted">{l.note}</td>
                  </tr>
                ))}
          </tbody>
        </table>
        {editable && (
          <div className="border-t border-linen-200 p-3">
            <button onClick={() => setLines((x) => [...x, { _k: crypto.randomUUID(), item_id: '', qty: '', required_by: '', note: '' }])} className="btn-ghost !py-1.5 text-sm">
              <Plus size={14} /> Add item
            </button>
            {items.length === 0 && <p className="mt-2 text-xs text-orange-700">No items in the item master yet — add them in Inventory → Items.</p>}
          </div>
        )}
      </section>

      {events.length > 0 && (
        <Card title="History">
          <ul className="space-y-2 text-sm">
            {events.map((e) => (
              <li key={e.id}>
                <b className="capitalize">{e.event}</b> {e.note && `— ${e.note}`}{' '}
                <span className="text-xs text-text-muted">
                  · {new Date(e.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} · {e.by?.full_name ?? 'System'}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {pr && (
        <>
          <NoteModal
            kind={act}
            onClose={() => setAct(null)}
            onGo={async (note) => {
              await prAction(pr.id, act!, note)
              setAct(null)
              notifyPurchaseChanged()
              show('success', act === 'approve' ? 'PR approved — Purchase notified' : act === 'reject' ? 'PR rejected' : 'PR closed')
              await load()
            }}
          />
          <RfqModal
            open={rfqOpen}
            vendors={vendors}
            onClose={() => setRfqOpen(false)}
            onGo={async (vs, due) => {
              const rid = await createRfq(pr.id, vs, due || null)
              notifyPurchaseChanged()
              navigate(`/purchase/rfq/${rid}`, { state: { toast: 'RFQ created — enter vendor quotations' } })
            }}
          />
          <DirectPoModal
            open={poOpen}
            vendors={vendors}
            onClose={() => setPoOpen(false)}
            onGo={async (v) => {
              const pid = await createPoFromPr(pr.id, v)
              notifyPurchaseChanged()
              navigate(`/purchase/po/${pid}`, { state: { toast: 'Draft PO created — check rates and submit' } })
            }}
          />
        </>
      )}
      <Toast toast={toast} />
    </div>
  )
}

function NoteModal({ kind, onClose, onGo }: { kind: 'approve' | 'reject' | 'close' | null; onClose: () => void; onGo: (note: string) => Promise<void> }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    setNote('')
    setErr(null)
    setBusy(false)
  }, [kind])
  return (
    <Modal
      open={!!kind}
      onClose={() => !busy && onClose()}
      title={kind === 'approve' ? 'Approve PR' : kind === 'reject' ? 'Reject PR' : 'Close PR'}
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
                await onGo(note)
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Failed')
                setBusy(false)
              }
            }}
            disabled={busy}
            className={`btn-primary ${kind === 'reject' ? '!bg-red-600' : ''}`}
          >
            {busy && <Spinner />} Confirm
          </button>
        </>
      }
    >
      <Field label={kind === 'approve' ? 'Comment (optional)' : 'Reason'} required={kind !== 'approve'}>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className="input resize-none" />
      </Field>
      <ErrorBox text={err} className="mt-3" />
    </Modal>
  )
}

function RfqModal({ open, vendors, onClose, onGo }: { open: boolean; vendors: Vendor[]; onClose: () => void; onGo: (v: string[], due: string) => Promise<void> }) {
  const [sel, setSel] = useState<string[]>([])
  const [due, setDue] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (open) {
      setSel([])
      setDue('')
      setErr(null)
      setBusy(false)
    }
  }, [open])
  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title="Send RFQ"
      subtitle="Pick 2–3 vendors. Enter their quotations on the RFQ page and compare."
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button
            onClick={async () => {
              if (!sel.length) return setErr('Select at least one vendor')
              setBusy(true)
              try {
                await onGo(sel, due)
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Failed')
                setBusy(false)
              }
            }}
            disabled={busy}
            className="btn-primary"
          >
            {busy && <Spinner />} Create RFQ
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex max-h-64 flex-col gap-1.5 overflow-auto">
          {vendors.map((v) => (
            <label key={v.id} className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-linen-200">
              <input type="checkbox" checked={sel.includes(v.id)} onChange={(e) => setSel((x) => (e.target.checked ? [...x, v.id] : x.filter((y) => y !== v.id)))} />
              <span className="font-medium">{v.name}</span>
              <span className="ml-auto text-xs text-text-muted">{v.categories.join(', ')}</span>
            </label>
          ))}
          {vendors.length === 0 && <p className="text-sm text-orange-700">Add vendors first (Purchase → Vendors).</p>}
        </div>
        <Field label="Quotation due by">
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="input" />
        </Field>
        <ErrorBox text={err} />
      </div>
    </Modal>
  )
}

function DirectPoModal({ open, vendors, onClose, onGo }: { open: boolean; vendors: Vendor[]; onClose: () => void; onGo: (v: string) => Promise<void> }) {
  const [v, setV] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (open) {
      setV('')
      setErr(null)
      setBusy(false)
    }
  }, [open])
  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title="Create PO from this PR"
      subtitle="All lines not yet ordered go to one vendor. Rates start from the last purchase rate."
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button
            onClick={async () => {
              if (!v) return setErr('Select the vendor')
              setBusy(true)
              try {
                await onGo(v)
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Failed')
                setBusy(false)
              }
            }}
            disabled={busy}
            className="btn-primary"
          >
            {busy && <Spinner />} Create draft PO
          </button>
        </>
      }
    >
      <select value={v} onChange={(e) => setV(e.target.value)} className="input-select w-full">
        <option value="">Select vendor…</option>
        {vendors.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
      <ErrorBox text={err} className="mt-3" />
    </Modal>
  )
}
