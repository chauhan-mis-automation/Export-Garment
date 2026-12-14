import { Printer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { COMPANY } from '../../config/brand'
import { formatDate } from '../../lib/enquiries'
import { fetchInvLines, fetchInvoice, fetchShipment, money, type InvLine, type Invoice, type Shipment } from '../../lib/export'

/** Printable proforma / commercial invoice */
export default function InvoicePrintPage() {
  const { id } = useParams()
  const [inv, setInv] = useState<Invoice | null>(null)
  const [lines, setLines] = useState<InvLine[]>([])
  const [ship, setShip] = useState<Shipment | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    ;(async () => {
      const i = await fetchInvoice(id!)
      setInv(i)
      if (i) {
        setLines(await fetchInvLines(i.id))
        if (i.shipment_id) setShip(await fetchShipment(i.shipment_id).catch(() => null))
        document.title = i.invoice_no
      }
      setLoading(false)
    })()
  }, [id])
  if (loading) return <FullPageLoader />
  if (!inv) return <p className="p-10 text-center">Not found</p>
  const td = 'border border-gray-400 px-2 py-1'
  const taxPct = ['igst', 'cgst_sgst'].includes(inv.tax_mode) ? inv.tax_pct : 0
  return (
    <div className="min-h-screen bg-linen-200/60 py-6 print:bg-white print:py-0">
      <style>{`@page { size: A4; margin: 12mm; } @media print { .no-print { display: none !important; } }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] justify-end px-4">
        <button onClick={() => window.print()} className="btn-primary">
          <Printer size={16} /> Print / Save PDF
        </button>
      </div>
      <div className="mx-auto max-w-[210mm] bg-white p-8 text-[11.5px] text-black print:p-0">
        {inv.status !== 'issued' && <p className="mb-2 text-center text-lg font-bold text-red-600 uppercase">{inv.status === 'draft' ? 'Draft — not issued' : 'Cancelled'}</p>}
        <div className="flex items-start justify-between border-b-2 border-black pb-3">
          <div>
            <p className="text-lg font-bold">{COMPANY.name}</p>
            <p>{COMPANY.address}</p>
          </div>
          <div className="text-right">
            <p className="text-lg font-bold uppercase">{inv.inv_type === 'proforma' ? 'Proforma invoice' : 'Commercial invoice'}</p>
            <p className="font-mono">{inv.invoice_no}</p>
            <p>Date {formatDate(inv.invoice_date)}</p>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-4">
          <div>
            <p className="font-bold">Buyer / consignee</p>
            <p>{inv.buyer?.legal_name}</p>
            <p className="whitespace-pre-line">{inv.buyer?.address}</p>
            <p>{inv.buyer?.country}</p>
          </div>
          <div className="space-y-0.5">
            <p>
              <b>Buyer PO:</b> {inv.order?.buyer_po_no ?? '—'} · <b>Order:</b> {inv.order?.order_no}
            </p>
            <p>
              <b>Incoterm:</b> {inv.incoterm ?? '—'} · <b>Currency:</b> {inv.currency}
            </p>
            <p>
              <b>Payment terms:</b> {inv.payment_terms ?? '—'}
            </p>
            {inv.due_date && (
              <p>
                <b>Due date:</b> {formatDate(inv.due_date)}
              </p>
            )}
            {ship && (
              <>
                <p>
                  <b>Shipment:</b> {ship.shipment_no} · {ship.mode} · {ship.vessel_flight ?? ''}
                </p>
                <p>
                  <b>From</b> {ship.port_loading ?? '—'} <b>to</b> {ship.port_discharge ?? '—'} {ship.final_destination && `/ ${ship.final_destination}`}
                </p>
                <p>
                  <b>Container:</b> {ship.container_no ?? '—'} · <b>BL/AWB:</b> {ship.bl_awb_no ?? '—'}
                </p>
              </>
            )}
          </div>
        </div>
        <table className="mt-4 w-full border-collapse">
          <thead>
            <tr className="bg-gray-100">
              <th className={td}>#</th>
              <th className={td}>Description of goods</th>
              <th className={td}>HSN</th>
              <th className={td}>Qty</th>
              <th className={td}>Rate ({inv.currency})</th>
              <th className={td}>Amount ({inv.currency})</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={l.id ?? i}>
                <td className={td}>{i + 1}</td>
                <td className={td}>{l.description}</td>
                <td className={td}>{l.hsn_code}</td>
                <td className={`${td} text-right`}>
                  {l.qty} {l.uom}
                </td>
                <td className={`${td} text-right`}>{Number(l.rate).toFixed(2)}</td>
                <td className={`${td} text-right`}>{Number(l.amount ?? l.qty * l.rate).toFixed(2)}</td>
              </tr>
            ))}
            <tr>
              <td className={td} colSpan={5}>
                Subtotal
              </td>
              <td className={`${td} text-right`}>{Number(inv.subtotal).toFixed(2)}</td>
            </tr>
            {taxPct > 0 && (
              <tr>
                <td className={td} colSpan={5}>
                  {inv.tax_mode === 'igst' ? `IGST ${taxPct}%` : `CGST ${taxPct / 2}% + SGST ${taxPct / 2}%`}
                </td>
                <td className={`${td} text-right`}>{Number(inv.tax_amount).toFixed(2)}</td>
              </tr>
            )}
            <tr className="bg-gray-100 font-bold">
              <td className={td} colSpan={5}>
                TOTAL
              </td>
              <td className={`${td} text-right`}>{money(inv.total, inv.currency)}</td>
            </tr>
          </tbody>
        </table>
        {inv.tax_mode === 'export_lut' && <p className="mt-2">Supply meant for export under LUT {inv.lut_ref ? `(${inv.lut_ref})` : ''} without payment of IGST.</p>}
        {inv.notes && <p className="mt-2 whitespace-pre-line">{inv.notes}</p>}
        {inv.bank_details && (
          <div className="mt-3">
            <p className="font-bold">Bank details</p>
            <p className="whitespace-pre-line">{inv.bank_details}</p>
          </div>
        )}
        <p className="mt-3">We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.</p>
        <p className="mt-12 text-right">For {COMPANY.name} — Authorised signatory</p>
      </div>
    </div>
  )
}
