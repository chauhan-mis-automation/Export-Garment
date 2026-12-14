import { AlertCircle, Download, Plus, RefreshCw, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Empty, Pill, Tabs, Th } from '../../components/purchase/Bits'
import Modal from '../../components/ui/Modal'
import { ErrorBox, Field, Spinner } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatDate, todayISO } from '../../lib/enquiries'
import { DOC_STATUSES, EXP_CHANGED, MODES, SHIP_CREATE_ROLES, SHIP_STATUSES, createShipment, fetchAllShipDocs, fetchBuyers, fetchShipments, type ShipDoc, type Shipment } from '../../lib/export'
import { downloadCSV } from '../../lib/reports'

type Tab = 'shipments' | 'upcoming' | 'documents'

/** PDF Page 8–9 — Module 14: Export Documentation & Shipment */
export default function ExportPage() {
  const { profile } = useAuth()
  const canCreate = SHIP_CREATE_ROLES.includes(profile?.role?.code ?? '')
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'shipments'
  const [ships, setShips] = useState<Shipment[]>([])
  const [docs, setDocs] = useState<ShipDoc[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [statusF, setStatusF] = useState('open')
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [s, d] = await Promise.all([fetchShipments(), fetchAllShipDocs()])
      setShips(s)
      setDocs(d)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load')
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    load()
    window.addEventListener(EXP_CHANGED, load)
    return () => window.removeEventListener(EXP_CHANGED, load)
  }, [load])

  const today = todayISO()
  const open = (s: Shipment) => !['delivered', 'cancelled'].includes(s.status)
  const t = q.trim().toLowerCase()
  const list = ships.filter((s) => (statusF === 'open' ? open(s) : !statusF || s.status === statusF) && (!t || [s.shipment_no, s.buyer?.legal_name, s.booking_no, s.container_no, s.bl_awb_no, s.port_discharge].some((x) => (x ?? '').toLowerCase().includes(t))))
  const late = ships.filter((s) => s.etd && s.etd < today && ['planning', 'booked', 'ready', 'released'].includes(s.status))
  const pendingDocs = useMemo(() => {
    const m = new Map<string, ShipDoc[]>()
    docs.filter((d) => (d.required && d.status === 'pending') || d.status === 'discrepancy').forEach((d) => m.set(d.shipment_id, [...(m.get(d.shipment_id) ?? []), d]))
    return m
  }, [docs])
  const next30 = ships.filter((s) => open(s) && s.etd && s.etd >= today && s.etd <= new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)).sort((a, b) => (a.etd ?? '').localeCompare(b.etd ?? ''))
  const tabs: [Tab, string][] = [
    ['shipments', `Shipments (${ships.filter(open).length} open)`],
    ['upcoming', `Next 30 days (${next30.length})`],
    ['documents', `Document tracker (${[...pendingDocs.values()].reduce((a, x) => a + x.length, 0)} pending)`],
  ]

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Export & dispatch</h2>
          <p className="mt-1 text-sm text-text-muted">
            Booking → cartons → documents → release approval → dispatch → BL/AWB → ETA ·{' '}
            <span className={late.length ? 'font-semibold text-red-700' : ''}>{late.length} past ETD and not dispatched</span>
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="btn-ghost" aria-label="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          <button
            onClick={() =>
              downloadCSV(
                `Shipments_${today}.csv`,
                ['Shipment', 'Buyer', 'Mode', 'Status', 'Booking', 'Vessel / flight', 'Container', 'Seal', 'POL', 'POD', 'ETD', 'ETA', 'Dispatched', 'Shipping bill', 'BL / AWB', 'Docs pending'],
                list.map((s) => [s.shipment_no, s.buyer?.legal_name, s.mode, s.status, s.booking_no, s.vessel_flight, s.container_no, s.seal_no, s.port_loading, s.port_discharge, s.etd, s.eta, s.dispatch_date, s.shipping_bill_no, s.bl_awb_no, pendingDocs.get(s.id)?.length ?? 0]),
              )
            }
            className="btn-ghost"
          >
            <Download size={16} /> Export CSV
          </button>
          {canCreate && (
            <button onClick={() => setCreating(true)} className="btn-primary">
              <Plus size={16} /> New shipment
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
          {tab === 'shipments' && (
            <>
              <div className="flex flex-wrap gap-2">
                <div className="flex items-center gap-2 rounded-xl border border-linen-300 bg-white px-3 sm:w-72">
                  <Search size={16} className="text-text-muted" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Shipment, buyer, booking, container, BL…" className="w-full bg-transparent py-2 text-sm outline-none" />
                </div>
                <select value={statusF} onChange={(e) => setStatusF(e.target.value)} className="input-select">
                  <option value="open">Open</option>
                  {SHIP_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                  <option value="">All</option>
                </select>
              </div>
              <ShipTable list={list} pendingDocs={pendingDocs} onOpen={(id) => navigate(`/export/${id}`)} />
            </>
          )}
          {tab === 'upcoming' && <ShipTable list={next30} pendingDocs={pendingDocs} onOpen={(id) => navigate(`/export/${id}`)} />}
          {tab === 'documents' && (
            <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
              {pendingDocs.size === 0 ? (
                <Empty text="All required documents are prepared." />
              ) : (
                <table className="w-full min-w-[860px] text-sm">
                  <thead>
                    <tr>
                      <Th>Shipment</Th>
                      <Th>Document</Th>
                      <Th>Status</Th>
                      <Th>Discrepancy</Th>
                      <Th>ETD</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...pendingDocs.entries()].flatMap(([sid, ds]) => {
                      const s = ships.find((x) => x.id === sid)
                      if (!s || !open(s)) return []
                      return ds.map((d) => (
                        <tr key={d.id} onClick={() => navigate(`/export/${sid}`)} className="cursor-pointer border-t border-linen-200 hover:bg-white/70">
                          <td className="px-3 py-2.5">
                            <span className="font-mono text-[13px] font-semibold">{s.shipment_no}</span>
                            <span className="block text-xs text-text-muted">{s.buyer?.legal_name}</span>
                          </td>
                          <td className="px-3 py-2.5">{d.label}</td>
                          <td className="px-3 py-2.5">
                            <Pill list={DOC_STATUSES} value={d.status} />
                          </td>
                          <td className="px-3 py-2.5 text-xs text-red-700">{d.discrepancy}</td>
                          <td className={`px-3 py-2.5 text-xs ${s.etd && s.etd < today ? 'font-semibold text-red-700' : ''}`}>{formatDate(s.etd)}</td>
                        </tr>
                      ))
                    })}
                  </tbody>
                </table>
              )}
            </section>
          )}
        </>
      )}
      <NewShipModal open={creating} onClose={() => setCreating(false)} onDone={(id) => navigate(`/export/${id}`)} />
    </div>
  )
}

function ShipTable({ list, pendingDocs, onOpen }: { list: Shipment[]; pendingDocs: Map<string, ShipDoc[]>; onOpen: (id: string) => void }) {
  const today = todayISO()
  return (
    <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
      {list.length === 0 ? (
        <Empty text="No shipments." />
      ) : (
        <table className="w-full min-w-[1050px] text-sm">
          <thead>
            <tr>
              <Th>Shipment</Th>
              <Th>Buyer</Th>
              <Th>Mode · route</Th>
              <Th>Booking · container</Th>
              <Th>ETD → ETA</Th>
              <Th>Docs</Th>
              <Th>Status</Th>
            </tr>
          </thead>
          <tbody>
            {list.map((s) => {
              const lateS = s.etd && s.etd < today && ['planning', 'booked', 'ready', 'released'].includes(s.status)
              const pd = pendingDocs.get(s.id) ?? []
              return (
                <tr key={s.id} onClick={() => onOpen(s.id)} className="cursor-pointer border-t border-linen-200 hover:bg-white/70">
                  <td className="px-3 py-2.5">
                    <p className="font-mono text-[13px] font-semibold text-ink-800">{s.shipment_no}</p>
                    <p className="text-xs text-text-muted">{s.incoterm ?? ''}</p>
                  </td>
                  <td className="px-3 py-2.5">{s.buyer?.legal_name}</td>
                  <td className="px-3 py-2.5 text-xs">
                    <span className="font-medium capitalize">{s.mode}</span> · {s.port_loading ?? '—'} → {s.port_discharge ?? s.final_destination ?? '—'}
                  </td>
                  <td className="px-3 py-2.5 text-xs">
                    {s.booking_no ?? '—'}
                    <span className="block font-mono">{s.container_no}</span>
                  </td>
                  <td className={`px-3 py-2.5 text-xs whitespace-nowrap ${lateS ? 'font-semibold text-red-700' : ''}`}>
                    {formatDate(s.etd)} → {formatDate(s.eta)}
                    {lateS && <span className="block">ETD passed</span>}
                  </td>
                  <td className="px-3 py-2.5 text-xs">{pd.length ? <span className={pd.some((d) => d.status === 'discrepancy') ? 'text-red-700' : 'text-marigold-600'}>{pd.length} pending</span> : <span className="text-emerald-700">OK</span>}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      <Pill list={SHIP_STATUSES} value={s.status} />
                      {s.release_status === 'pending' && <span className="rounded-full bg-marigold-100 px-2 py-0.5 text-xs text-marigold-600">release pending</span>}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}

function NewShipModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (id: string) => void }) {
  const [buyers, setBuyers] = useState<Awaited<ReturnType<typeof fetchBuyers>>>([])
  const [f, setF] = useState({ buyer_id: '', mode: 'sea', incoterm: 'FOB', port_loading: 'Nhava Sheva (JNPT)', port_discharge: '', final_destination: '', etd: '', eta: '', forwarder: '', remarks: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (open) {
      setErr(null)
      fetchBuyers().then(setBuyers)
    }
  }, [open])
  if (!open) return null
  return (
    <Modal
      open
      size="lg"
      onClose={() => !busy && onClose()}
      title="New shipment"
      subtitle="A document checklist is created automatically (export or domestic)"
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
                onDone(await createShipment(f))
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Failed')
                setBusy(false)
              }
            }}
            disabled={busy}
            className="btn-primary"
          >
            {busy && <Spinner />} Create
          </button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Buyer" required className="sm:col-span-2">
          <select
            value={f.buyer_id}
            onChange={(e) => {
              const b = buyers.find((x) => x.id === e.target.value)
              const domestic = (b?.country ?? 'India').toLowerCase() === 'india'
              setF({ ...f, buyer_id: e.target.value, mode: domestic ? 'road' : f.mode, incoterm: domestic ? 'EXW' : f.incoterm, port_loading: domestic ? '' : f.port_loading, final_destination: b?.country ?? '' })
            }}
            className="input-select w-full"
          >
            <option value="">Select…</option>
            {buyers.map((b) => (
              <option key={b.id} value={b.id}>
                {b.legal_name} · {b.country}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Mode">
          <select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })} className="input-select w-full">
            {MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Incoterm">
          <input value={f.incoterm} onChange={(e) => setF({ ...f, incoterm: e.target.value })} className="input" />
        </Field>
        <Field label="Port / place of loading">
          <input value={f.port_loading} onChange={(e) => setF({ ...f, port_loading: e.target.value })} className="input" />
        </Field>
        <Field label="Port of discharge">
          <input value={f.port_discharge} onChange={(e) => setF({ ...f, port_discharge: e.target.value })} className="input" placeholder="e.g. Felixstowe" />
        </Field>
        <Field label="Final destination">
          <input value={f.final_destination} onChange={(e) => setF({ ...f, final_destination: e.target.value })} className="input" />
        </Field>
        <Field label="ETD">
          <input type="date" value={f.etd} onChange={(e) => setF({ ...f, etd: e.target.value })} className="input" />
        </Field>
        <Field label="ETA">
          <input type="date" value={f.eta} onChange={(e) => setF({ ...f, eta: e.target.value })} className="input" />
        </Field>
        <Field label="Forwarder" className="sm:col-span-2">
          <input value={f.forwarder} onChange={(e) => setF({ ...f, forwarder: e.target.value })} className="input" placeholder="e.g. DHL Global Forwarding" />
        </Field>
        <Field label="Remarks">
          <input value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} className="input" />
        </Field>
        <ErrorBox text={err} className="sm:col-span-3" />
      </div>
    </Modal>
  )
}
