import { AlertTriangle, ArrowLeft, CheckCircle2, FileText, Plus, Receipt, Save, Send, Ship, Truck, XCircle } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import OpsFiles from '../../components/OpsFiles'
import { Pill } from '../../components/purchase/Bits'
import { FullPageLoader } from '../../components/ProtectedRoute'
import Modal from '../../components/ui/Modal'
import { Card, ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatDate, todayISO } from '../../lib/enquiries'
import {
  DOC_STATUSES,
  INV_EDIT_ROLES,
  MODES,
  SB_STATUSES,
  SHIP_EDIT_ROLES,
  SHIP_STATUSES,
  addShipDoc,
  allocateCartons,
  createInvoice,
  fetchFreeCartons,
  fetchInvoices,
  fetchReadiness,
  fetchShipCartons,
  fetchShipDocs,
  fetchShipEvents,
  fetchShipment,
  money,
  notifyExpChanged,
  saveShipDoc,
  saveShipment,
  shipmentAction,
  type CartonRow,
  type Invoice,
  type Readiness,
  type ShipDoc,
  type ShipEvent,
  type Shipment,
} from '../../lib/export'
import { cbm, sizeText } from '../../lib/packing'

/** One shipment: booking, cartons, documents, release, dispatch, tracking */
export default function ShipmentPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { profile, rights } = useAuth()
  const role = profile?.role?.code ?? ''
  const canEdit = SHIP_EDIT_ROLES.includes(role)
  const canRelease = rights.includes('shipment_release') || role === 'super_admin'
  const canInvoice = INV_EDIT_ROLES.includes(role)
  const { toast, show } = useToast()
  const [s, setS] = useState<Shipment | null>(null)
  const [f, setF] = useState<Partial<Shipment>>({})
  const [cartons, setCartons] = useState<CartonRow[]>([])
  const [docs, setDocs] = useState<ShipDoc[]>([])
  const [ready, setReady] = useState<Readiness[]>([])
  const [events, setEvents] = useState<ShipEvent[]>([])
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [act, setAct] = useState<{ action: string; title: string; needNote?: boolean; date?: boolean } | null>(null)

  const load = useCallback(async () => {
    const x = await fetchShipment(id!)
    setS(x)
    setF(x ?? {})
    if (x) {
      const [c, d, r, e, inv] = await Promise.all([fetchShipCartons(x.id), fetchShipDocs(x.id), fetchReadiness(x.id).catch(() => []), fetchShipEvents(x.id), fetchInvoices().catch(() => [])])
      setCartons(c)
      setDocs(d)
      setReady(r)
      setEvents(e)
      setInvoices(inv.filter((i) => i.shipment_id === x.id))
    }
    setLoading(false)
  }, [id])
  useEffect(() => {
    load()
  }, [load])

  if (loading) return <FullPageLoader />
  if (!s) return <p className="py-16 text-center text-text-muted">Shipment not found.</p>
  const pre = ['planning', 'booked', 'ready'].includes(s.status)
  const done = ['dispatched', 'on_board', 'arrived', 'delivered', 'cancelled'].includes(s.status)
  const set = (k: keyof Shipment, v: string) => setF((x) => ({ ...x, [k]: v }))
  const tot = { n: cartons.length, pcs: cartons.reduce((a, c) => a + c.qty, 0), gw: cartons.reduce((a, c) => a + (Number(c.gross_wt_kg) || 0), 0), nw: cartons.reduce((a, c) => a + (Number(c.net_wt_kg) || 0), 0), cbm: cartons.reduce((a, c) => a + cbm(c), 0) }
  const orders = [...new Set(cartons.map((c) => c.order_no))]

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
  const txt = (k: keyof Shipment, label: string, ph = '', lockAfter = false, cls = '') => (
    <Field label={label} className={cls}>
      <input value={(f[k] as string) ?? ''} disabled={!canEdit || s.status === 'cancelled' || (lockAfter && done)} onChange={(e) => set(k, e.target.value)} className="input" placeholder={ph} />
    </Field>
  )
  const dt = (k: keyof Shipment, label: string) => (
    <Field label={label}>
      <input type="date" value={(f[k] as string) ?? ''} disabled={!canEdit || s.status === 'cancelled'} onChange={(e) => set(k, e.target.value)} className="input" />
    </Field>
  )

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Link to="/export" className="btn-ghost !px-2.5" aria-label="Back">
            <ArrowLeft size={18} />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-xl font-semibold text-ink-900">{s.shipment_no}</h2>
              <Pill list={SHIP_STATUSES} value={s.status} />
              {s.release_status && <span className={`rounded-full px-2.5 py-1 text-xs ${s.release_status === 'pending' ? 'bg-marigold-100 text-marigold-600' : s.release_status === 'approved' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>release {s.release_status}</span>}
            </div>
            <p className="mt-1 text-sm text-text-muted">
              {s.buyer?.legal_name} · <span className="capitalize">{s.mode}</span> · {s.port_loading ?? '—'} → {s.port_discharge ?? s.final_destination ?? '—'} · ETD {formatDate(s.etd)} · {orders.join(', ')}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => window.open(`/packing/list?shipment=${s.id}`, '_blank')} className="btn-ghost" disabled={!cartons.length}>
            <FileText size={16} /> Packing list
          </button>
          {canEdit && s.status === 'planning' && (
            <button onClick={() => run('book', async () => (await saveShipment(s.id, f), await shipmentAction(s.id, 'book')), 'Booked')} disabled={busy !== null} className="btn-ghost">
              Mark booked
            </button>
          )}
          {canEdit && pre && s.release_status !== 'pending' && (
            <button onClick={() => setAct({ action: 'request_release', title: 'Request shipment release' })} className="btn-primary">
              <Send size={16} /> Request release
            </button>
          )}
          {canRelease && s.release_status === 'pending' && (
            <>
              <button onClick={() => setAct({ action: 'reject_release', title: 'Reject release', needNote: true })} className="btn-ghost text-red-700">
                <XCircle size={16} /> Reject
              </button>
              <button onClick={() => setAct({ action: 'approve_release', title: 'Approve release' })} className="btn-primary !bg-emerald-600">
                <CheckCircle2 size={16} /> Approve release
              </button>
            </>
          )}
          {canEdit && s.status === 'released' && (
            <button onClick={() => setAct({ action: 'dispatch', title: 'Dispatch shipment', date: true })} className="btn-primary">
              <Truck size={16} /> Dispatch
            </button>
          )}
          {canEdit && s.status === 'dispatched' && (
            <button onClick={() => setAct({ action: 'on_board', title: 'On board (sailed / flown)', date: true })} className="btn-ghost">
              <Ship size={16} /> On board
            </button>
          )}
          {canEdit && ['dispatched', 'on_board'].includes(s.status) && (
            <button onClick={() => setAct({ action: 'arrived', title: 'Arrived at destination' })} className="btn-ghost">
              Arrived
            </button>
          )}
          {canEdit && ['dispatched', 'on_board', 'arrived'].includes(s.status) && (
            <button onClick={() => setAct({ action: 'delivered', title: 'Delivered to buyer', date: true })} className="btn-ghost">
              Delivered
            </button>
          )}
          {canEdit && !done && (
            <button onClick={() => setAct({ action: 'cancel', title: 'Cancel shipment', needNote: true })} className="btn-ghost text-red-700">
              Cancel
            </button>
          )}
        </div>
      </div>
      <ErrorBox text={err} />

      {s.status !== 'cancelled' && !done && (
        <div className="grid gap-2 sm:grid-cols-4">
          {ready.map((r) => (
            <div key={r.check_code} className={`flex items-start gap-2 rounded-xl p-3 text-sm ring-1 ${r.ok ? 'bg-emerald-50 ring-emerald-200' : 'bg-white ring-linen-200'}`}>
              {r.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0 text-marigold-600" />}
              <span>
                <b>{r.label}</b>
                <span className="block text-xs text-text-muted">{r.detail}</span>
              </span>
            </div>
          ))}
        </div>
      )}

      <Card
        title="Booking, container & tracking"
        action={
          canEdit && s.status !== 'cancelled' ? (
            <button onClick={() => run('save', () => saveShipment(s.id, f), 'Saved')} disabled={busy !== null} className="btn-primary !py-1.5 text-sm">
              {busy === 'save' ? <Spinner /> : <Save size={14} />} Save
            </button>
          ) : undefined
        }
      >
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Mode">
            <select value={f.mode ?? 'sea'} disabled={!canEdit || done} onChange={(e) => set('mode', e.target.value)} className="input-select w-full">
              {MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </Field>
          {txt('incoterm', 'Incoterm', 'FOB', true)}
          {txt('forwarder', 'Forwarder')}
          {txt('forwarder_contact', 'Forwarder contact')}
          {txt('shipping_line', s.mode === 'air' ? 'Airline' : 'Shipping line / carrier')}
          {txt('booking_no', 'Booking no.')}
          {dt('booking_date', 'Booking date')}
          {dt('cutoff_date', 'Cut-off date')}
          {txt('vessel_flight', s.mode === 'air' ? 'Flight no.' : 'Vessel')}
          {txt('voyage', 'Voyage')}
          {txt('container_type', 'Container type', "20' / 40' / 40'HC / LCL", true)}
          {txt('container_no', 'Container no.', '', true)}
          {txt('seal_no', 'Seal no.', '', true)}
          {txt('vehicle_no', 'Truck / vehicle no.')}
          {txt('port_loading', 'Port of loading', '', true)}
          {txt('port_discharge', 'Port of discharge', '', true)}
          {txt('final_destination', 'Final destination')}
          {dt('etd', 'ETD')}
          {dt('eta', 'ETA')}
          <Field label="Dispatched · on board · delivered">
            <p className="pt-2 text-sm">
              {formatDate(s.dispatch_date)} · {formatDate(s.on_board_date)} · {formatDate(s.delivered_date)}
            </p>
          </Field>
        </div>
        <p className="mt-5 mb-3 text-xs font-semibold tracking-wider text-marigold-600 uppercase">Customs & statutory references</p>
        <div className="grid gap-4 sm:grid-cols-4">
          {txt('shipping_bill_no', 'Shipping bill no.')}
          {dt('shipping_bill_date', 'Shipping bill date')}
          <Field label="Shipping bill status">
            <select value={f.shipping_bill_status ?? ''} disabled={!canEdit} onChange={(e) => set('shipping_bill_status', e.target.value)} className="input-select w-full">
              <option value="">—</option>
              {SB_STATUSES.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </Field>
          {txt('lut_ref', 'GST LUT ref', 'AD0712260001234')}
          {txt('bl_awb_no', s.mode === 'air' ? 'AWB no.' : 'BL no.')}
          {dt('bl_awb_date', s.mode === 'air' ? 'AWB date' : 'BL date')}
          {txt('eway_bill_no', 'E-way bill no.')}
          {txt('coo_no', 'Certificate of origin no.')}
          {txt('inspection_cert_ref', 'Inspection certificate ref')}
          <Field label="Shipping instructions to forwarder" className="sm:col-span-3">
            <textarea rows={2} value={f.shipping_instructions ?? ''} disabled={!canEdit} onChange={(e) => set('shipping_instructions', e.target.value)} className="input" placeholder="Consignee, notify party, marks, documents needed…" />
          </Field>
          {txt('remarks', 'Remarks', '', false, 'sm:col-span-4')}
        </div>
        <p className="mt-3 text-xs text-text-muted">Customs (ICEGATE), DGFT and carrier filings are done on their portals — record the reference numbers here (PDF: statutory filing scope separate).</p>
      </Card>

      <Card
        title={`Cartons (${tot.n})`}
        subtitle={`${tot.pcs} pcs · NW ${tot.nw.toFixed(1)} kg · GW ${tot.gw.toFixed(1)} kg · ${tot.cbm.toFixed(2)} CBM`}
        action={
          canEdit && pre ? (
            <button onClick={() => setAddOpen(true)} className="btn-ghost !py-1.5 text-sm">
              <Plus size={14} /> Add cartons
            </button>
          ) : undefined
        }
      >
        {cartons.length === 0 ? (
          <p className="text-sm text-text-muted">No cartons yet. Packed cartons of this buyer can be added (partial shipment: add only some).</p>
        ) : (
          <CartonGroups rows={cartons} onRemove={canEdit && pre ? (ids) => run('rm', () => allocateCartons(s.id, ids, true), 'Removed from shipment') : undefined} />
        )}
      </Card>

      <Card title="Document checklist" subtitle="Status, reference, date and discrepancy for every export document">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="text-left text-xs text-text-muted uppercase">
                <th className="py-2 font-medium">Document</th>
                <th className="py-2 font-medium">Status</th>
                <th className="py-2 font-medium">Ref no.</th>
                <th className="py-2 font-medium">Date</th>
                <th className="py-2 font-medium">Discrepancy / remarks</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <DocRow key={d.id} d={d} canEdit={(canEdit || role === 'accounts_manager') && s.status !== 'cancelled'} onSaved={() => (show('success', 'Document updated'), load())} onError={(m) => setErr(m)} />
              ))}
            </tbody>
          </table>
        </div>
        {canEdit && (
          <button
            onClick={() => {
              const l = prompt('Document name (e.g. GSP Form A, Fumigation certificate)')
              if (l) run('doc', () => addShipDoc(s.id, l), 'Document added')
            }}
            className="btn-ghost mt-2 !py-1.5 text-sm"
          >
            <Plus size={14} /> Add document
          </button>
        )}
      </Card>

      <Card
        title="Invoices"
        action={
          canInvoice && cartons.length > 0 ? (
            <button
              onClick={() =>
                run(
                  'inv',
                  async () => {
                    const nid = await createInvoice({ shipment_id: s.id, inv_type: 'commercial' })
                    navigate(`/accounts/invoices/${nid}`)
                  },
                  'Commercial invoice created',
                )
              }
              disabled={busy !== null}
              className="btn-ghost !py-1.5 text-sm"
            >
              <Receipt size={14} /> Create commercial invoice
            </button>
          ) : undefined
        }
      >
        {invoices.length === 0 ? (
          <p className="text-sm text-text-muted">No invoice yet.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {invoices.map((i) => (
              <li key={i.id}>
                <Link to={`/accounts/invoices/${i.id}`} className="font-mono text-ink-700 hover:underline">
                  {i.invoice_no}
                </Link>{' '}
                · {i.inv_type} · {money(i.total, i.currency)} · <span className="capitalize">{i.status}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <OpsFiles type="shipment" id={s.id} refNo={s.shipment_no} orderId={cartons[0]?.order_id ?? null} categories={['shipping_bill', 'bl_awb', 'commercial_invoice', 'packing_list', 'coo', 'inspection_certificate', 'eway_bill', 'insurance', 'shipping_instruction', 'other']} title="Shipment documents (files)" canUpload={canEdit || role === 'accounts_manager'} />

      {events.length > 0 && (
        <Card title="History">
          <ul className="space-y-1.5 text-sm">
            {events.map((e) => (
              <li key={e.id}>
                <b className="capitalize">{e.event.replaceAll('_', ' ')}</b> {e.note && `· ${e.note}`}{' '}
                <span className="text-xs text-text-muted">
                  · {new Date(e.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} · {e.by?.full_name}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <AddCartons open={addOpen} buyerId={s.buyer_id} onClose={() => setAddOpen(false)} onAdd={(ids) => run('add', () => allocateCartons(s.id, ids), `${ids.length} carton(s) added`).then(() => setAddOpen(false))} />
      <ActionModal value={act} onClose={() => setAct(null)} onRun={(note, date) => run('act', () => shipmentAction(s.id, act!.action, note, date), `${act!.title} — done`).then(() => setAct(null))} busy={busy === 'act'} />
      <Toast toast={toast} />
    </div>
  )
}

function CartonGroups({ rows, onRemove }: { rows: CartonRow[]; onRemove?: (ids: string[]) => void }) {
  const groups = new Map<string, CartonRow[]>()
  rows.forEach((c) => groups.set(`${c.order_no}|${c.style_no}|${c.color}`, [...(groups.get(`${c.order_no}|${c.style_no}|${c.color}`) ?? []), c]))
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xs text-text-muted uppercase">
          <th className="py-2 font-medium">Order · style · colour</th>
          <th className="py-2 font-medium">Cartons</th>
          <th className="py-2 text-right font-medium">Pcs</th>
          <th className="py-2 pl-4 font-medium">Sizes</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {[...groups.entries()].map(([k, cs]) => {
          const sz: Record<string, number> = {}
          cs.forEach((c) => Object.entries(c.size_qty).forEach(([z, v]) => (sz[z] = (sz[z] ?? 0) + v)))
          return (
            <tr key={k} className="border-t border-linen-200">
              <td className="py-2">
                <span className="font-mono text-[13px]">
                  {cs[0].order_no} · {cs[0].style_no}
                </span>{' '}
                · {cs[0].color}
              </td>
              <td className="py-2 font-mono text-xs">
                {cs.length} ({cs[0].carton_no.split('-C')[1]}
                {cs.length > 1 && `–${cs[cs.length - 1].carton_no.split('-C')[1]}`})
              </td>
              <td className="py-2 text-right font-semibold tabular-nums">{cs.reduce((a, c) => a + c.qty, 0)}</td>
              <td className="py-2 pl-4 text-xs">{sizeText(sz, cs[0].sizes)}</td>
              <td className="py-2 text-right">
                {onRemove && (
                  <button onClick={() => confirm(`Remove ${cs.length} carton(s) from this shipment?`) && onRemove(cs.map((c) => c.id))} className="text-xs text-red-700 hover:underline">
                    Remove
                  </button>
                )}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function DocRow({ d, canEdit, onSaved, onError }: { d: ShipDoc; canEdit: boolean; onSaved: () => void; onError: (m: string) => void }) {
  const [x, setX] = useState(d)
  useEffect(() => setX(d), [d])
  const dirty = JSON.stringify(x) !== JSON.stringify(d)
  return (
    <tr className={`border-t border-linen-200 ${!x.required && x.status === 'pending' ? 'opacity-60' : ''}`}>
      <td className="py-1.5 pr-2">
        {x.label}
        {x.required ? <span className="ml-1 text-xs text-red-600">*</span> : <span className="ml-1 text-[11px] text-text-muted">if required</span>}
      </td>
      <td className="py-1.5 pr-2">
        {canEdit ? (
          <select value={x.status} onChange={(e) => setX({ ...x, status: e.target.value })} className="input-select !w-36 !py-1 text-xs">
            {DOC_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        ) : (
          <Pill list={DOC_STATUSES} value={x.status} />
        )}
      </td>
      <td className="py-1.5 pr-2">{canEdit ? <input value={x.ref_no ?? ''} onChange={(e) => setX({ ...x, ref_no: e.target.value })} className="input !w-36 !py-1 text-xs" /> : x.ref_no}</td>
      <td className="py-1.5 pr-2">{canEdit ? <input type="date" value={x.doc_date ?? ''} onChange={(e) => setX({ ...x, doc_date: e.target.value })} className="input !w-36 !py-1 text-xs" /> : formatDate(x.doc_date)}</td>
      <td className="py-1.5 pr-2">
        {canEdit ? (
          <input value={(x.status === 'discrepancy' ? x.discrepancy : x.remarks) ?? ''} onChange={(e) => setX(x.status === 'discrepancy' ? { ...x, discrepancy: e.target.value } : { ...x, remarks: e.target.value })} className={`input !py-1 text-xs ${x.status === 'discrepancy' ? 'ring-1 ring-red-300' : ''}`} placeholder={x.status === 'discrepancy' ? 'What is wrong? e.g. HS code mismatch on SB' : ''} />
        ) : (
          <span className="text-xs">{x.discrepancy ?? x.remarks}</span>
        )}
      </td>
      <td className="py-1.5 text-right">
        {canEdit && dirty && (
          <button
            onClick={async () => {
              try {
                await saveShipDoc(x)
                onSaved()
              } catch (e) {
                onError(e instanceof Error ? e.message : 'Failed')
              }
            }}
            className="btn-primary !px-2 !py-1 text-xs"
          >
            Save
          </button>
        )}
      </td>
    </tr>
  )
}

function AddCartons({ open, buyerId, onClose, onAdd }: { open: boolean; buyerId: string; onClose: () => void; onAdd: (ids: string[]) => void }) {
  const [rows, setRows] = useState<CartonRow[]>([])
  const [sel, setSel] = useState<string[]>([])
  useEffect(() => {
    if (open) {
      setSel([])
      fetchFreeCartons(buyerId).then(setRows)
    }
  }, [open, buyerId])
  if (!open) return null
  const pcs = rows.filter((r) => sel.includes(r.id)).reduce((a, r) => a + r.qty, 0)
  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title="Add cartons to shipment"
      subtitle="Packed cartons of this buyer not yet in any shipment"
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button onClick={() => sel.length && onAdd(sel)} disabled={!sel.length} className="btn-primary">
            Add {sel.length} carton(s) · {pcs} pcs
          </button>
        </>
      }
    >
      {rows.length === 0 ? (
        <p className="text-sm text-text-muted">No free packed cartons for this buyer. FG & Packing → Pack cartons.</p>
      ) : (
        <div className="max-h-[420px] overflow-y-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-text-muted uppercase">
                <th className="w-8 py-2">
                  <input type="checkbox" checked={sel.length === rows.length} onChange={(e) => setSel(e.target.checked ? rows.map((r) => r.id) : [])} aria-label="All" />
                </th>
                <th className="py-2 font-medium">Carton</th>
                <th className="py-2 font-medium">Style · colour</th>
                <th className="py-2 font-medium">Sizes</th>
                <th className="py-2 text-right font-medium">Qty</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-linen-200">
                  <td className="py-1.5">
                    <input type="checkbox" checked={sel.includes(r.id)} onChange={(e) => setSel((x) => (e.target.checked ? [...x, r.id] : x.filter((y) => y !== r.id)))} aria-label="Select" />
                  </td>
                  <td className="py-1.5 font-mono text-xs">{r.carton_no}</td>
                  <td className="py-1.5">
                    {r.style_no} · {r.color}
                  </td>
                  <td className="py-1.5 text-xs">{sizeText(r.size_qty, r.sizes)}</td>
                  <td className="py-1.5 text-right tabular-nums">{r.qty}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  )
}

function ActionModal({ value, onClose, onRun, busy }: { value: { action: string; title: string; needNote?: boolean; date?: boolean } | null; onClose: () => void; onRun: (note: string, date: string) => void; busy: boolean }) {
  const [note, setNote] = useState('')
  const [date, setDate] = useState(todayISO())
  useEffect(() => {
    setNote('')
    setDate(todayISO())
  }, [value])
  if (!value) return null
  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      title={value.title}
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button onClick={() => onRun(note, date)} disabled={busy} className={`btn-primary ${['reject_release', 'cancel'].includes(value.action) ? '!bg-red-600' : ''}`}>
            {busy && <Spinner />} Confirm
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {value.action === 'dispatch' && <p className="text-sm text-text-muted">All cartons become “shipped”. Orders reaching 97% shipped are marked Shipped and the T&A shipment milestone is completed. Accounts gets a reminder to raise the invoice.</p>}
        {value.action === 'request_release' && <p className="text-sm text-text-muted">Cartons and final inspection must be OK. The approver (Admin → Security & approvals → Shipment release) gets a notification.</p>}
        {value.date && (
          <Field label="Date">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input" />
          </Field>
        )}
        <Field label={value.needNote ? 'Reason' : 'Note'} required={value.needNote}>
          <input value={note} onChange={(e) => setNote(e.target.value)} className="input" />
        </Field>
      </div>
    </Modal>
  )
}
