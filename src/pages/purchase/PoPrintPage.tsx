import { Printer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { COMPANY } from '../../config/brand'
import { formatDate } from '../../lib/enquiries'
import { qtyFmt } from '../../lib/inventory'
import { fetchPO, type PO } from '../../lib/purchase'

const amt = (n: number) => Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Purchase Order print / PDF (vendor ko bhejne ke liye) */
export default function PoPrintPage() {
  const { id } = useParams()
  const [po, setPo] = useState<PO | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    fetchPO(id!)
      .then((p) => {
        setPo(p)
        if (p) document.title = p.po_no
      })
      .finally(() => setLoading(false))
  }, [id])
  if (loading) return <FullPageLoader />
  if (!po) return <p className="p-10 text-center text-text-muted">PO not found.</p>
  const draft = !['approved', 'sent', 'partially_received', 'received', 'closed'].includes(po.status)
  const v = po.vendor

  return (
    <div className="min-h-screen bg-linen-200/60 py-8 print:bg-white print:py-0">
      <style>{`@page { size: A4; margin: 14mm; } @media print { .no-print { display: none !important; } body { background: white; } }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between px-4">
        <p className="text-sm text-text-muted">Use “Save as PDF” in the print dialog to email it to the vendor.</p>
        <button onClick={() => window.print()} className="btn-primary">
          <Printer size={16} /> Print / Save PDF
        </button>
      </div>
      <div className="relative mx-auto max-w-[210mm] bg-white p-10 text-[13px] leading-relaxed text-[#1f2140] shadow-sm print:p-0 print:shadow-none">
        {draft && <div className="pointer-events-none absolute inset-0 grid place-items-center text-7xl font-bold text-red-500/10 select-none">NOT APPROVED</div>}
        <div className="flex items-start justify-between border-b-2 border-[#2c3170] pb-4">
          <div>
            <p className="font-display text-2xl font-semibold text-[#2c3170]">{COMPANY.name}</p>
            <p className="text-xs text-gray-500">{COMPANY.tagline}</p>
            <p className="text-xs text-gray-500">{COMPANY.address}</p>
          </div>
          <div className="text-right">
            <p className="text-lg font-semibold tracking-wide">PURCHASE ORDER</p>
            <p className="font-mono font-semibold">{po.po_no}</p>
            <p className="text-xs">Date: {formatDate(po.po_date)}</p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-6">
          <div>
            <p className="text-[11px] font-semibold text-gray-500 uppercase">Vendor</p>
            <p className="font-semibold">{v?.name}</p>
            <p className="text-xs whitespace-pre-line">{[v?.address, [v?.city, v?.state].filter(Boolean).join(', '), v?.country].filter(Boolean).join('\n')}</p>
            {v?.gstin && <p className="text-xs">GSTIN: {v.gstin}</p>}
            {v?.contact_person && (
              <p className="text-xs">
                Attn: {v.contact_person} {v.phone ?? ''}
              </p>
            )}
          </div>
          <div className="text-xs">
            <p>
              <b>Deliver to:</b> {po.warehouse?.name ?? COMPANY.name}, {COMPANY.address}
            </p>
            <p>
              <b>Delivery by:</b> {formatDate(po.delivery_date)}
            </p>
            <p>
              <b>Payment terms:</b> {po.payment_terms ?? '—'}
            </p>
            {po.order && (
              <p>
                <b>Our order ref:</b> {po.order.order_no}
              </p>
            )}
          </div>
        </div>
        <table className="mt-5 w-full border-collapse text-xs">
          <thead>
            <tr className="bg-[#2c3170] text-white">
              {['#', 'Item & specification', 'Qty', 'UOM', 'Rate ₹', 'GST %', 'Amount ₹'].map((x, i) => (
                <th key={x} className={`px-2 py-1.5 font-medium ${i >= 2 ? 'text-right' : 'text-left'}`}>
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {po.lines.map((l, i) => (
              <tr key={l.id} className="border-b border-gray-200 align-top">
                <td className="px-2 py-1.5">{i + 1}</td>
                <td className="px-2 py-1.5">
                  <b>{l.item?.name}</b>
                  {l.specification && <span className="block text-gray-600">{l.specification}</span>}
                  {l.delivery_date && <span className="block text-gray-500">Delivery: {formatDate(l.delivery_date)}</span>}
                </td>
                <td className="px-2 py-1.5 text-right">{qtyFmt(l.qty)}</td>
                <td className="px-2 py-1.5 text-right">{l.item?.uom}</td>
                <td className="px-2 py-1.5 text-right">{qtyFmt(l.rate, 4)}</td>
                <td className="px-2 py-1.5 text-right">{l.gst_pct}</td>
                <td className="px-2 py-1.5 text-right">{amt(Number(l.amount ?? 0))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 ml-auto w-64 text-xs">
          <p className="flex justify-between">
            <span>Subtotal</span>
            <span>₹ {amt(po.subtotal)}</span>
          </p>
          <p className="flex justify-between">
            <span>GST</span>
            <span>₹ {amt(po.tax_total)}</span>
          </p>
          <p className="mt-1 flex justify-between border-t border-gray-300 pt-1 text-sm font-semibold">
            <span>Total</span>
            <span>₹ {amt(po.grand_total)}</span>
          </p>
        </div>
        {po.terms && (
          <div className="mt-5 text-xs">
            <p className="font-semibold">Terms & conditions</p>
            <p className="whitespace-pre-line">{po.terms}</p>
          </div>
        )}
        <div className="mt-5 text-xs text-gray-600">
          <p>Please quote our PO number on the challan and invoice. Material is subject to our inspection; rejected material will be returned at vendor’s cost.</p>
        </div>
        <div className="mt-12 flex justify-between text-xs">
          <p>Vendor acceptance</p>
          <p className="text-right">
            For {COMPANY.name}
            <br />
            <br />
            {po.approver ? `Approved by ${po.approver.full_name}` : 'Authorised signatory'}
          </p>
        </div>
      </div>
    </div>
  )
}
