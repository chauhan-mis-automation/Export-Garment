import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Download,
  Eye,
  FileText,
  GitPullRequestArrow,
  Link2,
  Pencil,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { NOTIFICATIONS_REFRESH } from '../../components/NotificationBell'
import { FullPageLoader } from '../../components/ProtectedRoute'
import Modal from '../../components/ui/Modal'
import { Card, ErrorBox, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatBytes, formatDate, label } from '../../lib/enquiries'
import { diffSnapshots } from '../../lib/orderDiff'
import {
  ORDER_APPROVE_ROLES,
  ORDER_DOC_CATEGORIES,
  ORDER_EDIT_ROLES,
  ORDER_STATUSES,
  SHIPMENT_MODES,
  decideAmendment,
  deleteOrder,
  deleteOrderDocument,
  fetchAmendments,
  fetchOrder,
  fetchOrderDocuments,
  fetchOrderEvents,
  matrixTotal,
  notifyOrdersChanged,
  orderDocumentUrl,
  orderStatusLabel,
  setOrderStatus,
  uploadOrderDocument,
  type Amendment,
  type Order,
  type OrderDocCategory,
  type OrderDocument,
  type OrderEvent,
  type OrderStatus,
} from '../../lib/orders'
import { money } from '../../lib/quotations'
import { SamplesCard } from '../../components/samples/SampleBits'
import { TnaOrderCard } from '../../components/tna/TnaBits'
import { BomCard } from '../../components/orders/BomCard'

export function OrderStatusBadge({ status }: { status: string }) {
  const s = ORDER_STATUSES.find((x) => x.value === status)
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${s?.cls ?? ''}`}>{s?.label ?? status}</span>
}

const EVENT_LABEL = (e: string) =>
  e === 'created'
    ? 'Order created'
    : e.startsWith('status:')
      ? `Status → ${orderStatusLabel(e.slice(7))}`
      : e === 'amendment_requested'
        ? 'Amendment requested'
        : e === 'amendment_approved'
          ? 'Amendment approved'
          : e === 'amendment_rejected'
            ? 'Amendment rejected'
            : e

export default function OrderDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { profile, rights } = useAuth()
  const role = profile?.role?.code ?? ''
  const canEdit = ORDER_EDIT_ROLES.includes(role)
  const canApprove = ORDER_APPROVE_ROLES.includes(role) // order ko ek step peeche le jaana
  const canDecide = rights.includes('order_amendment') // Admin → Security: approval hierarchy
  const { toast, show } = useToast()

  const [o, setO] = useState<Order | null>(null)
  const [events, setEvents] = useState<OrderEvent[]>([])
  const [amends, setAmends] = useState<Amendment[]>([])
  const [docs, setDocs] = useState<OrderDocument[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [statusTo, setStatusTo] = useState<OrderStatus | null>(null)
  const [deciding, setDeciding] = useState<{ a: Amendment; approve: boolean } | null>(null)
  const [uploadOpen, setUploadOpen] = useState(false)

  const load = useCallback(async () => {
    if (!id) return
    try {
      const x = await fetchOrder(id)
      setO(x)
      if (!x) return setErr('Order not found, or you do not have permission to view it.')
      const [ev, am, dc] = await Promise.all([fetchOrderEvents(id), fetchAmendments(id), fetchOrderDocuments(id)])
      setEvents(ev)
      setAmends(am)
      setDocs(dc)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load data')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    setLoading(true)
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
  if (!o)
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-text-muted">{err}</p>
        <Link to="/orders" className="btn-ghost mt-4">
          <ArrowLeft size={16} /> Orders
        </Link>
      </div>
    )

  const flow = ORDER_STATUSES.map((s) => s.value)
  const idx = flow.indexOf(o.status)
  const pending = amends.find((a) => a.status === 'pending')
  const isDraft = o.status === 'draft'
  const next = flow[idx + 1] as OrderStatus | undefined

  async function remove() {
    if (!o || !confirm(`Delete draft ${o.order_no}? This cannot be undone.`)) return
    try {
      await deleteOrder(o.id)
      notifyOrdersChanged()
      navigate('/orders', { replace: true })
    } catch (e) {
      show('error', e instanceof Error ? e.message : 'Could not delete')
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="flex items-start gap-3">
          <Link to="/orders" className="btn-ghost !px-2.5" aria-label="Back">
            <ArrowLeft size={18} />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-xl font-semibold text-ink-900 sm:text-2xl">{o.order_no}</h2>
              <span className="rounded-md bg-ink-700 px-2 py-0.5 text-xs font-semibold text-white">v{o.version_no}</span>
              <OrderStatusBadge status={o.status} />
              {pending && <span className="rounded-full bg-orange-50 px-2.5 py-1 text-xs font-medium text-orange-700">Amendment pending</span>}
            </div>
            <p className="mt-1 text-sm text-text-muted">
              {o.buyer?.legal_name} · PO {o.buyer_po_no ?? '—'}
              {o.po_date && ` (${formatDate(o.po_date)})`}
              {o.merchandiser && ` · Merchandiser: ${o.merchandiser.full_name}`}
            </p>
          </div>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2 md:justify-end">
            {isDraft ? (
              <>
                <button onClick={remove} className="btn-ghost !text-red-600" title="Delete draft" aria-label="Delete draft">
                  <Trash2 size={15} />
                </button>
                <Link to={`/orders/${o.id}/edit`} className="btn-ghost">
                  <Pencil size={15} /> Edit
                </Link>
                <button onClick={() => setStatusTo('confirmed')} className="btn-primary">
                  <CheckCircle2 size={16} /> Confirm order
                </button>
              </>
            ) : (
              <>
                {o.status !== 'closed' && !pending && (
                  <Link to={`/orders/${o.id}/amend`} className="btn-ghost">
                    <GitPullRequestArrow size={15} /> Request amendment
                  </Link>
                )}
                {next && !pending && (
                  <button onClick={() => setStatusTo(next)} className="btn-primary">
                    Move to {orderStatusLabel(next)} <ChevronRight size={16} />
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Pending amendment */}
      {pending && (
        <section className="rounded-2xl border border-orange-200 bg-orange-50 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-semibold text-orange-800">
                Amendment pending approval · v{pending.from_version} → v{pending.to_version}
              </p>
              <p className="mt-0.5 text-sm text-orange-800">
                “{pending.reason}” — {pending.requester?.full_name}, {new Date(pending.requested_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
              </p>
            </div>
            {canDecide && (
              <div className="flex gap-2">
                <button onClick={() => setDeciding({ a: pending, approve: false })} className="btn-ghost !text-red-600">
                  <X size={15} /> Reject
                </button>
                <button onClick={() => setDeciding({ a: pending, approve: true })} className="btn-primary !bg-emerald-600 hover:!bg-emerald-700">
                  <Check size={16} /> Approve
                </button>
              </div>
            )}
          </div>
          <ul className="mt-3 list-disc space-y-0.5 pl-5 text-sm text-text-strong">
            {diffSnapshots(pending.previous, pending.proposed).map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
          {!canDecide && <p className="mt-3 text-xs text-orange-800">Waiting for an approver (Admin → Security & approvals).</p>}
        </section>
      )}

      {/* Status stepper */}
      <Card title="Order status">
        <ol className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
          {ORDER_STATUSES.map((s, i) => (
            <li key={s.value} className="flex shrink-0 items-center gap-1">
              <span
                className={`rounded-xl px-3 py-2 text-xs font-medium sm:text-sm ${
                  i === idx ? 'bg-ink-700 text-white' : i < idx ? 'bg-ink-50 text-ink-700' : 'bg-white text-text-muted ring-1 ring-linen-200'
                }`}
              >
                {i < idx && <Check size={12} className="mr-1 inline" strokeWidth={3} />}
                {s.label}
              </span>
              {i < ORDER_STATUSES.length - 1 && <ChevronRight size={14} className="text-linen-300" />}
            </li>
          ))}
        </ol>
        {canEdit && !isDraft && !pending && (
          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-text-muted">Set status:</span>
            {ORDER_STATUSES.filter((s, i) => s.value !== 'draft' && i !== idx && (i > idx || (canApprove && i === idx - 1))).map((s) => (
              <button key={s.value} onClick={() => setStatusTo(s.value)} className="rounded-lg bg-white px-2.5 py-1 text-xs font-medium ring-1 ring-linen-300 hover:ring-ink-200">
                {s.label}
              </button>
            ))}
          </div>
        )}
      </Card>

      {/* Summary */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Total quantity" value={`${o.total_qty.toLocaleString('en-IN')} pcs`} />
        <Stat label="Order value" value={money(o.total_value, o.currency)} />
        <Stat label="Ex-factory date" value={o.ex_factory_date ? formatDate(o.ex_factory_date) : '—'} />
        <Stat label="Delivery date" value={o.delivery_date ? formatDate(o.delivery_date) : '—'} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-6">
          {/* Styles */}
          {o.styles.map((s, i) => (
            <Card key={s.id} title={`Style ${i + 1} · ${s.style_no}`}>
              <div className="mb-4 grid gap-3 sm:grid-cols-3">
                <Info label="Description" value={s.description} wide />
                <Info label="Buyer style no." value={s.buyer_style_no} />
                <Info label="Season / collection" value={[s.season, s.collection].filter(Boolean).join(' · ')} />
                <Info label="Fabric type" value={s.fabric_type} />
                <Info label="Product category" value={s.product_category} />
                <Info label="Unit price" value={s.unit_price != null ? money(s.unit_price, o.currency) : null} />
              </div>
              {s.colors.length > 0 && s.sizes.length > 0 ? (
                <div className="overflow-x-auto rounded-xl ring-1 ring-linen-200">
                  <table className="w-full bg-white text-sm">
                    <thead>
                      <tr className="bg-linen-100 text-xs text-text-muted">
                        <th className="px-3 py-2 text-left font-medium">Color \ Size</th>
                        {s.sizes.map((z) => (
                          <th key={z} className="px-3 py-2 text-right font-semibold text-text-strong">
                            {z}
                          </th>
                        ))}
                        <th className="px-3 py-2 text-right font-semibold text-text-strong">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.colors.map((c) => (
                        <tr key={c} className="border-t border-linen-200">
                          <td className="px-3 py-2 font-medium">{c}</td>
                          {s.sizes.map((z) => (
                            <td key={z} className="px-3 py-2 text-right tabular-nums">
                              {(s.qty_breakdown[c]?.[z] ?? 0).toLocaleString('en-IN')}
                            </td>
                          ))}
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">
                            {s.sizes.reduce((t, z) => t + (s.qty_breakdown[c]?.[z] ?? 0), 0).toLocaleString('en-IN')}
                          </td>
                        </tr>
                      ))}
                      <tr className="border-t border-linen-300 bg-linen-50 font-semibold">
                        <td className="px-3 py-2">Total</td>
                        {s.sizes.map((z) => (
                          <td key={z} className="px-3 py-2 text-right tabular-nums">
                            {s.colors.reduce((t, c) => t + (s.qty_breakdown[c]?.[z] ?? 0), 0).toLocaleString('en-IN')}
                          </td>
                        ))}
                        <td className="px-3 py-2 text-right text-ink-800 tabular-nums">{matrixTotal(s.qty_breakdown).toLocaleString('en-IN')}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-text-muted">No color × size quantity entered.</p>
              )}
              {s.unit_price != null && (
                <p className="mt-2 text-right text-sm text-text-muted">
                  Style value: <b className="text-text-strong">{money(matrixTotal(s.qty_breakdown) * s.unit_price, o.currency)}</b>
                </p>
              )}
            </Card>
          ))}
          {o.styles.length === 0 && (
            <Card title="Styles">
              <p className="text-sm text-text-muted">No styles yet.</p>
            </Card>
          )}

          <Card title="Delivery & shipment plan">
            <div className="grid gap-3 sm:grid-cols-2">
              <Info label="Shipment mode" value={label(SHIPMENT_MODES, o.shipment_mode)} />
              <Info label="Destination" value={o.destination} />
              <Info label="Incoterm" value={o.incoterm} />
              <Info label="Payment terms" value={o.payment_terms} />
            </div>
            {o.shipments.length > 0 && (
              <div className="mt-4 overflow-x-auto rounded-xl ring-1 ring-linen-200">
                <table className="w-full bg-white text-sm">
                  <thead>
                    <tr className="bg-linen-100 text-left text-xs text-text-muted">
                      <th className="px-3 py-2 font-medium">#</th>
                      <th className="px-3 py-2 font-medium">Ex-factory</th>
                      <th className="px-3 py-2 text-right font-medium">Qty</th>
                      <th className="px-3 py-2 font-medium">Mode</th>
                      <th className="px-3 py-2 font-medium">Destination</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.shipments.map((x) => (
                      <tr key={x.shipment_no} className="border-t border-linen-200">
                        <td className="px-3 py-2 font-semibold">{x.shipment_no}</td>
                        <td className="px-3 py-2">{x.ex_factory_date ? formatDate(x.ex_factory_date) : '—'}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{x.qty?.toLocaleString('en-IN') ?? '—'}</td>
                        <td className="px-3 py-2">{label(SHIPMENT_MODES, x.shipment_mode)}</td>
                        <td className="px-3 py-2">{x.destination ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {o.remarks && <p className="mt-4 text-sm whitespace-pre-line text-text-strong">{o.remarks}</p>}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Linked records">
            <ul className="space-y-2 text-sm">
              <LinkRow label="Enquiry" to={o.enquiry ? `/enquiries/${o.enquiry.id}` : null} text={o.enquiry?.enquiry_no} />
              <LinkRow label="Quotation" to={o.quotation ? `/quotations/${o.quotation.id}` : null} text={o.quotation ? `${o.quotation.quotation_no} Rev ${o.quotation.revision_no}` : null} />
            </ul>
            <p className="mt-3 text-xs text-text-muted">Costs, production, packing, shipment and payment will link here as those modules are built.</p>
          </Card>

          <TnaOrderCard orderId={o.id} status={o.status} />

          <BomCard orderId={o.id} status={o.status} />

          <SamplesCard orderId={o.id} />

          <Card
            title={`Documents (${docs.length})`}
            action={
              canEdit && (
                <button onClick={() => setUploadOpen(true)} className="btn-ghost !py-2">
                  <Upload size={15} /> Upload
                </button>
              )
            }
          >
            {docs.length === 0 ? (
              <p className="text-sm text-text-muted">Upload the buyer PO and other order documents.</p>
            ) : (
              <ul className="space-y-2">
                {docs.map((d) => (
                  <DocRow key={d.id} d={d} canDelete={canEdit} onError={(m) => show('error', m)} onDeleted={load} />
                ))}
              </ul>
            )}
          </Card>

          <Card title={`Version history (v${o.version_no})`}>
            {amends.length === 0 ? (
              <p className="text-sm text-text-muted">No amendments. This is the original version.</p>
            ) : (
              <ul className="space-y-3">
                {amends.map((a) => (
                  <li key={a.id} className="rounded-xl bg-white p-3 ring-1 ring-linen-200">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-ink-50 px-2 py-0.5 font-mono text-xs font-semibold text-ink-700">
                        v{a.from_version} → v{a.to_version}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                          a.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : a.status === 'rejected' ? 'bg-red-50 text-red-700' : 'bg-orange-50 text-orange-700'
                        }`}
                      >
                        {a.status === 'approved' ? 'Approved' : a.status === 'rejected' ? 'Rejected' : 'Pending'}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm text-text-strong">“{a.reason}”</p>
                    <ul className="mt-1 list-disc pl-5 text-xs text-text-muted">
                      {diffSnapshots(a.previous, a.proposed)
                        .slice(0, 6)
                        .map((l, i) => (
                          <li key={i}>{l}</li>
                        ))}
                    </ul>
                    <p className="mt-1.5 text-[11px] text-text-muted">
                      {a.requester?.full_name} · {formatDate(a.requested_at)}
                      {a.decider && ` · ${a.status} by ${a.decider.full_name}`}
                      {a.decision_note && ` — “${a.decision_note}”`}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="History">
            <ol className="relative space-y-4 border-l border-linen-300 pl-5">
              {events.map((e) => (
                <li key={e.id} className="relative">
                  <span className="absolute top-1 -left-[25px] h-2.5 w-2.5 rounded-full bg-ink-500 ring-4 ring-linen-50" />
                  <p className="text-sm font-medium text-text-strong">{EVENT_LABEL(e.event)}</p>
                  {e.note && <p className="text-sm text-text-strong">“{e.note}”</p>}
                  <p className="text-xs text-text-muted">
                    {new Date(e.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                    {e.by && ` · ${e.by.full_name}`}
                  </p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      <StatusModal
        key={statusTo ?? 'none'}
        order={o}
        to={statusTo}
        onClose={() => setStatusTo(null)}
        onDone={(s) => {
          setStatusTo(null)
          notifyOrdersChanged()
          show('success', `Order moved to ${orderStatusLabel(s)}`)
          load()
        }}
      />
      <DecideModal
        key={deciding ? `${deciding.a.id}-${deciding.approve}` : 'none'}
        cfg={deciding}
        onClose={() => setDeciding(null)}
        onDone={(approve) => {
          setDeciding(null)
          notifyOrdersChanged()
          window.dispatchEvent(new Event(NOTIFICATIONS_REFRESH))
          show('success', approve ? 'Amendment approved — order updated' : 'Amendment rejected')
          load()
        }}
      />
      <UploadModal
        key={uploadOpen ? 'u' : 'n'}
        open={uploadOpen}
        orderId={o.id}
        onClose={() => setUploadOpen(false)}
        onDone={(failed) => {
          setUploadOpen(false)
          show(failed ? 'error' : 'success', failed ? `${failed} file(s) failed to upload` : 'Files uploaded')
          load()
        }}
      />
      <Toast toast={toast} />
    </div>
  )
}

/* ---------------- bits ---------------- */

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
      <p className="text-xs text-text-muted">{label}</p>
      <p className="mt-1 font-display text-xl font-semibold text-ink-900">{value}</p>
    </div>
  )
}

function Info({ label, value, wide }: { label: string; value: ReactNode; wide?: boolean }) {
  return (
    <div className={`rounded-xl bg-white px-4 py-3 ring-1 ring-linen-200 ${wide ? 'sm:col-span-3' : ''}`}>
      <p className="text-xs text-text-muted">{label}</p>
      <div className="mt-1 text-sm text-text-strong">{value || '—'}</div>
    </div>
  )
}

function LinkRow({ label, to, text }: { label: string; to: string | null; text?: string | null }) {
  return (
    <li className="flex items-center justify-between rounded-xl bg-white px-3 py-2.5 ring-1 ring-linen-200">
      <span className="text-text-muted">{label}</span>
      {to ? (
        <Link to={to} className="flex items-center gap-1 font-mono text-[13px] font-semibold text-ink-700 hover:underline">
          <Link2 size={13} /> {text}
        </Link>
      ) : (
        <span className="text-text-muted">—</span>
      )}
    </li>
  )
}

function DocRow({ d, canDelete, onDeleted, onError }: { d: OrderDocument; canDelete: boolean; onDeleted: () => void; onError: (m: string) => void }) {
  const [busy, setBusy] = useState(false)
  async function open(download: boolean) {
    try {
      window.open(await orderDocumentUrl(d, download), '_blank', 'noopener')
    } catch (x) {
      onError(x instanceof Error ? x.message : 'Could not open file')
    }
  }
  async function remove() {
    if (!confirm(`Delete "${d.file_name}"?`)) return
    setBusy(true)
    try {
      await deleteOrderDocument(d)
      onDeleted()
    } catch (x) {
      onError(x instanceof Error ? x.message : 'Could not delete')
      setBusy(false)
    }
  }
  return (
    <li className="flex items-center gap-3 rounded-xl bg-white p-3 ring-1 ring-linen-200">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-ink-50 text-ink-600">
        <FileText size={17} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-text-strong">{d.file_name}</p>
        <p className="text-xs text-text-muted">
          {label(ORDER_DOC_CATEGORIES, d.category)} · {formatBytes(d.size_bytes)}
        </p>
      </div>
      <button onClick={() => open(false)} className="grid h-8 w-8 place-items-center rounded-lg text-ink-700 hover:bg-ink-50" aria-label="View">
        <Eye size={16} />
      </button>
      <button onClick={() => open(true)} className="grid h-8 w-8 place-items-center rounded-lg text-ink-700 hover:bg-ink-50" aria-label="Download">
        <Download size={16} />
      </button>
      {canDelete && (
        <button onClick={remove} disabled={busy} className="grid h-8 w-8 place-items-center rounded-lg text-red-600 hover:bg-red-50" aria-label="Delete">
          {busy ? <Spinner className="h-4 w-4 border-red-200 border-t-red-600" /> : <Trash2 size={16} />}
        </button>
      )}
    </li>
  )
}

function StatusModal({ order, to, onClose, onDone }: { order: Order; to: OrderStatus | null; onClose: () => void; onDone: (s: OrderStatus) => void }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const confirming = order.status === 'draft' && to === 'confirmed'

  async function go() {
    if (!to) return
    setBusy(true)
    setError(null)
    try {
      await setOrderStatus(order.id, to, note)
      onDone(to)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change status')
      setBusy(false)
    }
  }

  return (
    <Modal
      open={!!to}
      onClose={onClose}
      title={confirming ? 'Confirm order' : `Move to ${orderStatusLabel(to ?? '')}`}
      subtitle={`${order.order_no} · ${orderStatusLabel(order.status)} → ${orderStatusLabel(to ?? '')}`}
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button onClick={go} disabled={busy} className="btn-primary">
            {busy && <Spinner />} {confirming ? 'Confirm order' : 'Update status'}
          </button>
        </>
      }
    >
      {confirming && (
        <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-text-strong">
          <li>The order gets locked — later changes go through an amendment with approval.</li>
          <li>The linked enquiry is marked as Won.</li>
          <li>The merchandiser gets a notification to start development.</li>
        </ul>
      )}
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-text-strong">Note (optional)</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="input resize-none" />
      </label>
      <ErrorBox text={error} className="mt-4" />
    </Modal>
  )
}

function DecideModal({ cfg, onClose, onDone }: { cfg: { a: Amendment; approve: boolean } | null; onClose: () => void; onDone: (approve: boolean) => void }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function go() {
    if (!cfg) return
    if (!cfg.approve && !note.trim()) return setError('Please write why it is rejected.')
    setBusy(true)
    setError(null)
    try {
      await decideAmendment(cfg.a.id, cfg.approve, note)
      onDone(cfg.approve)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      setBusy(false)
    }
  }
  return (
    <Modal
      open={!!cfg}
      onClose={onClose}
      title={cfg?.approve ? 'Approve amendment' : 'Reject amendment'}
      subtitle={cfg ? `v${cfg.a.from_version} → v${cfg.a.to_version} · ${cfg.a.reason}` : undefined}
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button onClick={go} disabled={busy} className={`btn-primary ${cfg?.approve ? '!bg-emerald-600 hover:!bg-emerald-700' : '!bg-red-600 hover:!bg-red-700'}`}>
            {busy && <Spinner />} {cfg?.approve ? 'Approve & apply' : 'Reject'}
          </button>
        </>
      }
    >
      {cfg && (
        <ul className="mb-4 list-disc space-y-0.5 pl-5 text-sm text-text-strong">
          {diffSnapshots(cfg.a.previous, cfg.a.proposed).map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      )}
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-text-strong">
          Note {!cfg?.approve && <span className="text-red-500">*</span>}
        </span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="input resize-none" />
      </label>
      <ErrorBox text={error} className="mt-4" />
    </Modal>
  )
}

function UploadModal({ open, orderId, onClose, onDone }: { open: boolean; orderId: string; onClose: () => void; onDone: (failed: number) => void }) {
  const [files, setFiles] = useState<{ key: string; file: File; category: OrderDocCategory }[]>([])
  const [progress, setProgress] = useState<string | null>(null)
  async function upload() {
    let failed = 0
    for (let i = 0; i < files.length; i++) {
      setProgress(`Uploading ${i + 1}/${files.length}…`)
      try {
        await uploadOrderDocument(orderId, files[i].file, files[i].category)
      } catch {
        failed++
      }
    }
    setProgress(null)
    onDone(failed)
  }
  return (
    <Modal
      open={open}
      onClose={() => !progress && onClose()}
      title="Upload documents"
      subtitle="Buyer PO, tech pack, approvals… · max 20 MB per file"
      footer={
        <>
          <button onClick={onClose} disabled={!!progress} className="btn-ghost">
            Cancel
          </button>
          <button onClick={upload} disabled={!files.length || !!progress} className="btn-primary">
            {progress ? (
              <>
                <Spinner /> {progress}
              </>
            ) : (
              <>
                <Upload size={15} /> Upload {files.length || ''}
              </>
            )}
          </button>
        </>
      }
    >
      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-linen-300 bg-white px-4 py-8 text-center hover:border-ink-200">
        <Upload size={20} className="text-ink-600" />
        <span className="text-sm font-medium text-text-strong">Click to choose files</span>
        <input
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const list = Array.from(e.target.files ?? [])
            setFiles((f) => [
              ...f,
              ...list.map((file) => ({ key: crypto.randomUUID(), file, category: (/po/i.test(file.name) ? 'buyer_po' : /tech/i.test(file.name) ? 'tech_pack' : 'other') as OrderDocCategory })),
            ])
            e.target.value = ''
          }}
        />
      </label>
      {files.length > 0 && (
        <ul className="mt-3 space-y-2">
          {files.map((q) => (
            <li key={q.key} className="flex items-center gap-2 rounded-xl bg-white p-2.5 ring-1 ring-linen-200">
              <span className="min-w-0 flex-1 truncate text-sm">{q.file.name}</span>
              <select
                value={q.category}
                onChange={(e) => setFiles((f) => f.map((x) => (x.key === q.key ? { ...x, category: e.target.value as OrderDocCategory } : x)))}
                className="input-select !py-1.5 text-sm"
              >
                {ORDER_DOC_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <button onClick={() => setFiles((f) => f.filter((x) => x.key !== q.key))} className="p-1 text-red-600" aria-label="Remove">
                <X size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
