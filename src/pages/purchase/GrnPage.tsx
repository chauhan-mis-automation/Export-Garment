import { ArrowLeft, PackageCheck, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { Card, ErrorBox, Field, Spinner } from '../../components/ui/common'
import { todayISO } from '../../lib/enquiries'
import { fetchWarehouses, notifyInvChanged, qtyFmt, type Warehouse } from '../../lib/inventory'
import { OPEN_PO, fetchPO, notifyPurchaseChanged, postGrn, type PO } from '../../lib/purchase'

type Roll = { _k: string; roll_no: string; lot_no: string; shade: string; color: string; width: string; gsm: string; length: string; supplier_batch: string }
type L = { po_line_id: string; challan: string; received: string; accepted: string; rejected: string; reason: string; location_id: string; rolls: Roll[] }

const REASONS = ['Damaged', 'Wrong shade', 'Quality / defects', 'Wrong specification', 'Short width / GSM', 'Other']
const newRoll = (prev?: Roll): Roll => ({
  _k: crypto.randomUUID(),
  roll_no: prev ? String((parseInt(prev.roll_no.replace(/\D/g, '')) || 0) + 1).padStart(prev.roll_no.replace(/\D/g, '').length || 1, '0') : '',
  lot_no: prev?.lot_no ?? '',
  shade: prev?.shade ?? '',
  color: prev?.color ?? '',
  width: prev?.width ?? '',
  gsm: prev?.gsm ?? '',
  length: '',
  supplier_batch: prev?.supplier_batch ?? '',
})

/** Material inward + GRN against PO: short / excess / damaged / rejected, roll-wise fabric (PDF Module 6 + 7) */
export default function GrnPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [po, setPo] = useState<PO | null>(null)
  const [whs, setWhs] = useState<Warehouse[]>([])
  const [loading, setLoading] = useState(true)
  const [h, setH] = useState({ received_date: todayISO(), challan_no: '', invoice_no: '', invoice_date: '', invoice_amount: '', vehicle_no: '', warehouse_id: '', remarks: '' })
  const [lines, setLines] = useState<L[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    ;(async () => {
      try {
        const [p, w] = await Promise.all([fetchPO(id!), fetchWarehouses()])
        setPo(p)
        setWhs(w.filter((x) => x.is_active))
        if (p) {
          setH((x) => ({ ...x, warehouse_id: p.warehouse_id ?? w[0]?.id ?? '' }))
          setLines(
            p.lines
              .filter((l) => Number(l.accepted_qty) < Number(l.qty))
              .map((l) => ({ po_line_id: l.id!, challan: '', received: '', accepted: '', rejected: '', reason: '', location_id: '', rolls: l.item?.roll_tracked ? [newRoll()] : [] })),
          )
        }
      } finally {
        setLoading(false)
      }
    })()
  }, [id])

  const wh = whs.find((w) => w.id === h.warehouse_id)
  const byId = useMemo(() => Object.fromEntries((po?.lines ?? []).map((l) => [l.id!, l])), [po])
  if (loading) return <FullPageLoader />
  if (!po) return <p className="py-16 text-center text-text-muted">PO not found.</p>
  if (!OPEN_PO.includes(po.status))
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-text-muted">Material can be received only against an approved / sent PO. This PO is {po.status.replace('_', ' ')}.</p>
        <Link to={`/purchase/po/${po.id}`} className="btn-ghost mt-4">
          <ArrowLeft size={16} /> Back to PO
        </Link>
      </div>
    )

  const setLine = (pid: string, patch: Partial<L>) => setLines((x) => x.map((l) => (l.po_line_id === pid ? { ...l, ...patch } : l)))
  const setRoll = (pid: string, k: string, patch: Partial<Roll>) =>
    setLines((x) => x.map((l) => (l.po_line_id === pid ? { ...l, rolls: l.rolls.map((r) => (r._k === k ? { ...r, ...patch } : r)) } : l)))

  async function submit() {
    setErr(null)
    const used = lines.filter((l) => Number(l.received) > 0)
    if (!used.length) return setErr('Enter the received quantity for at least one item')
    for (const l of used) {
      const pl = byId[l.po_line_id]
      const rec = Number(l.received)
      const acc = l.accepted === '' ? rec - (Number(l.rejected) || 0) : Number(l.accepted)
      const rej = rec - acc
      if (acc < 0 || rej < 0) return setErr(`${pl.item?.name}: accepted cannot be more than received`)
      if (rej > 0 && !l.reason) return setErr(`${pl.item?.name}: select the rejection reason`)
      if (pl.item?.roll_tracked && acc > 0) {
        const rolls = l.rolls.filter((r) => Number(r.length) > 0)
        const sum = rolls.reduce((t, r) => t + Number(r.length), 0)
        if (rolls.some((r) => !r.roll_no.trim() || !r.lot_no.trim() || !r.shade.trim())) return setErr(`${pl.item?.name}: every roll needs roll no, lot and shade`)
        if (Math.abs(sum - acc) > 0.01) return setErr(`${pl.item?.name}: roll lengths add up to ${sum}, but accepted is ${acc}`)
      }
    }
    setBusy(true)
    try {
      await postGrn({
        po_id: po!.id,
        ...h,
        invoice_amount: h.invoice_amount || null,
        lines: used.map((l) => {
          const rec = Number(l.received)
          const acc = l.accepted === '' ? rec - (Number(l.rejected) || 0) : Number(l.accepted)
          return {
            po_line_id: l.po_line_id,
            challan_qty: l.challan || null,
            received_qty: rec,
            accepted_qty: acc,
            rejected_qty: rec - acc,
            reject_reason: l.reason || null,
            location_id: l.location_id || null,
            rolls: l.rolls.filter((r) => Number(r.length) > 0).map((r) => ({ ...r, _k: undefined })),
          }
        }),
      })
      notifyPurchaseChanged()
      notifyInvChanged()
      navigate(`/purchase/po/${po!.id}`, { state: { toast: 'GRN saved — stock updated' } })
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save GRN')
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex items-start gap-3">
        <Link to={`/purchase/po/${po.id}`} className="btn-ghost !px-2.5" aria-label="Back">
          <ArrowLeft size={18} />
        </Link>
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Receive material (GRN)</h2>
          <p className="mt-1 text-sm text-text-muted">
            {po.po_no} · {po.vendor?.name} · GRN number is generated on save
          </p>
        </div>
      </div>

      <Card title="Inward details">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Received on" required>
            <input type="date" max={todayISO()} value={h.received_date} onChange={(e) => setH({ ...h, received_date: e.target.value })} className="input" />
          </Field>
          <Field label="Warehouse" required>
            <select value={h.warehouse_id} onChange={(e) => setH({ ...h, warehouse_id: e.target.value })} className="input-select w-full">
              {whs.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Vendor challan no.">
            <input value={h.challan_no} onChange={(e) => setH({ ...h, challan_no: e.target.value })} className="input" />
          </Field>
          <Field label="Vehicle no.">
            <input value={h.vehicle_no} onChange={(e) => setH({ ...h, vehicle_no: e.target.value })} className="input" placeholder="GJ01 AB 1234" />
          </Field>
          <Field label="Purchase invoice no.">
            <input value={h.invoice_no} onChange={(e) => setH({ ...h, invoice_no: e.target.value })} className="input" />
          </Field>
          <Field label="Invoice date">
            <input type="date" value={h.invoice_date} onChange={(e) => setH({ ...h, invoice_date: e.target.value })} className="input" />
          </Field>
          <Field label="Invoice amount (₹)">
            <input type="number" min={0} value={h.invoice_amount} onChange={(e) => setH({ ...h, invoice_amount: e.target.value })} className="input" />
          </Field>
          <Field label="Remarks">
            <input value={h.remarks} onChange={(e) => setH({ ...h, remarks: e.target.value })} className="input" />
          </Field>
        </div>
      </Card>

      {lines.map((l) => {
        const pl = byId[l.po_line_id]
        const bal = Number(pl.qty) - Number(pl.accepted_qty)
        const rec = Number(l.received) || 0
        const acc = l.accepted === '' ? rec - (Number(l.rejected) || 0) : Number(l.accepted)
        const rej = rec - acc
        const short = l.challan !== '' ? Number(l.challan) - rec : 0
        const rollSum = l.rolls.reduce((t, r) => t + (Number(r.length) || 0), 0)
        return (
          <section key={l.po_line_id} className="rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold text-text-strong">
                {pl.item?.name} <span className="text-xs font-normal text-text-muted">{pl.specification}</span>
              </p>
              <p className="text-sm text-text-muted">
                Ordered {qtyFmt(pl.qty)} · accepted so far {qtyFmt(pl.accepted_qty)} · <b className="text-text-strong">balance {qtyFmt(bal)} {pl.item?.uom}</b>
              </p>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <Field label="Challan qty">
                <input type="number" min={0} value={l.challan} onChange={(e) => setLine(l.po_line_id, { challan: e.target.value })} className="input" />
              </Field>
              <Field label="Received qty" required>
                <input type="number" min={0} value={l.received} onChange={(e) => setLine(l.po_line_id, { received: e.target.value })} className="input" />
              </Field>
              <Field label="Rejected qty">
                <input type="number" min={0} value={l.rejected} onChange={(e) => setLine(l.po_line_id, { rejected: e.target.value, accepted: '' })} className="input" />
              </Field>
              <Field label="Rejection reason">
                <select value={l.reason} onChange={(e) => setLine(l.po_line_id, { reason: e.target.value })} className="input-select w-full" disabled={!(Number(l.rejected) > 0)}>
                  <option value="">—</option>
                  {REASONS.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </Field>
              <Field label="Rack / bin">
                <select value={l.location_id} onChange={(e) => setLine(l.po_line_id, { location_id: e.target.value })} className="input-select w-full">
                  <option value="">—</option>
                  {wh?.locations
                    .filter((x) => x.is_active)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.code}
                      </option>
                    ))}
                </select>
              </Field>
              <div className="rounded-xl bg-white p-2 text-xs ring-1 ring-linen-200">
                <p>
                  Accepted: <b className="text-emerald-700">{qtyFmt(acc)}</b>
                </p>
                {rej > 0 && <p className="text-red-700">Rejected stock: {qtyFmt(rej)}</p>}
                {short > 0 && <p className="text-orange-700">Short vs challan: {qtyFmt(short)}</p>}
                {acc > bal && <p className="text-orange-700">Excess over PO: {qtyFmt(acc - bal)}</p>}
              </div>
            </div>
            {pl.item?.roll_tracked && rec > 0 && (
              <div className="mt-4">
                <p className="mb-2 text-sm font-semibold text-text-strong">
                  Fabric rolls{' '}
                  <span className={`text-xs font-normal ${Math.abs(rollSum - acc) > 0.01 ? 'text-orange-700' : 'text-emerald-700'}`}>
                    · total {qtyFmt(rollSum)} of {qtyFmt(acc)} {pl.item.uom} accepted
                  </span>
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[860px] text-sm">
                    <thead>
                      <tr className="text-left text-[11px] text-text-muted uppercase">
                        {['Roll no*', 'Lot*', 'Shade*', 'Colour', 'Width', 'GSM', `Length (${pl.item.uom})*`, 'Supplier batch', ''].map((x) => (
                          <th key={x} className="px-1 py-1 font-medium">
                            {x}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {l.rolls.map((r) => (
                        <tr key={r._k}>
                          {(['roll_no', 'lot_no', 'shade', 'color', 'width', 'gsm', 'length', 'supplier_batch'] as const).map((k) => (
                            <td key={k} className="px-1 py-1">
                              <input type={k === 'length' ? 'number' : 'text'} value={r[k]} onChange={(e) => setRoll(l.po_line_id, r._k, { [k]: e.target.value })} className="input !px-2 !py-1 text-sm" />
                            </td>
                          ))}
                          <td className="px-1">
                            <button onClick={() => setLine(l.po_line_id, { rolls: l.rolls.filter((x) => x._k !== r._k) })} className="p-1 text-red-600" aria-label="Remove roll">
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button onClick={() => setLine(l.po_line_id, { rolls: [...l.rolls, newRoll(l.rolls[l.rolls.length - 1])] })} className="btn-ghost mt-2 !py-1.5 text-xs">
                  <Plus size={13} /> Add roll (copies lot & shade)
                </button>
              </div>
            )}
          </section>
        )
      })}

      <ErrorBox text={err} />
      <div className="flex justify-end gap-2">
        <Link to={`/purchase/po/${po.id}`} className="btn-ghost">
          Cancel
        </Link>
        <button onClick={submit} disabled={busy} className="btn-primary">
          {busy ? <Spinner /> : <PackageCheck size={16} />} Save GRN & update stock
        </button>
      </div>
    </div>
  )
}
