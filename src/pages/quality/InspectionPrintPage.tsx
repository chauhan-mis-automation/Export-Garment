import { Printer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { COMPANY } from '../../config/brand'
import { formatDate } from '../../lib/enquiries'
import { fetchProdStyles, type ProdStyle } from '../../lib/production'
import { fetchInspection, typeLabel, type Inspection } from '../../lib/quality'

/** Printable inspection report (PDF Module 12: inspection report) */
export default function InspectionPrintPage() {
  const { id } = useParams()
  const [i, setI] = useState<Inspection | null>(null)
  const [s, setS] = useState<ProdStyle | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    ;(async () => {
      const x = await fetchInspection(id!)
      setI(x)
      if (x?.order_style_id) setS((await fetchProdStyles().catch(() => [])).find((y) => y.order_style_id === x.order_style_id) ?? null)
      setLoading(false)
      if (x) document.title = `${x.inspection_no} — inspection report`
    })()
  }, [id])
  if (loading) return <FullPageLoader />
  if (!i) return <p className="p-10 text-center">Not found</p>
  const c = (v: string) => i.defects.filter((d) => d.severity === v).reduce((a, d) => a + d.qty, 0)
  const row = (k: string, v: React.ReactNode) =>
    v == null || v === '' ? null : (
      <tr>
        <td className="w-48 border border-gray-300 bg-gray-50 px-2 py-1 font-medium">{k}</td>
        <td className="border border-gray-300 px-2 py-1">{v}</td>
      </tr>
    )
  return (
    <div className="min-h-screen bg-linen-200/60 py-6 print:bg-white print:py-0">
      <style>{`@page { size: A4; margin: 12mm; } @media print { .no-print { display: none !important; } }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] justify-end px-4">
        <button onClick={() => window.print()} className="btn-primary">
          <Printer size={16} /> Print / Save PDF
        </button>
      </div>
      <div className="mx-auto max-w-[210mm] bg-white p-8 text-[12px] text-black print:p-0">
        <div className="flex items-start justify-between border-b-2 border-black pb-3">
          <div>
            <p className="text-lg font-bold">{COMPANY.name}</p>
            <p>{COMPANY.address}</p>
          </div>
          <div className="text-right">
            <p className="text-base font-bold uppercase">{typeLabel(i.insp_type)} report</p>
            <p className="font-mono">{i.inspection_no}</p>
            <p>{formatDate(i.insp_date)}</p>
          </div>
        </div>
        <table className="mt-4 w-full border-collapse">
          <tbody>
            {row('Buyer / order', s ? `${s.buyer_name} · ${s.order_no} · PO ${s.buyer_po_no ?? '—'}` : null)}
            {row('Style', s ? `${s.style_no} ${s.buyer_style_no ? `(${s.buyer_style_no})` : ''} — ${s.description ?? ''}` : null)}
            {row('Colour', i.color)}
            {row('Material', i.item ? `${i.item.name} · roll ${i.batch?.roll_no ?? '—'} · lot ${i.batch?.lot_no ?? '—'} · shade ${i.batch?.shade ?? '—'}` : null)}
            {row('Supplier', i.vendor?.name)}
            {row('Line / operator', [i.line?.name, i.operator_name, i.operation].filter(Boolean).join(' · '))}
            {row('Cut order', i.cut?.cut_no)}
            {row('Lot size · sample · inspected', `${i.lot_qty} · ${i.sample_size} · ${i.inspected_qty}`)}
            {row('AQL accept (critical / major / minor)', i.major_accept != null ? `${i.critical_accept} / ${i.major_accept} / ${i.minor_accept}` : null)}
            {row('GSM required / actual', i.gsm_required ? `${i.gsm_required} / ${i.gsm_actual ?? '—'}` : null)}
            {row('Width required / actual', i.width_required ? `${i.width_required} / ${i.width_actual ?? '—'}` : null)}
            {row('Shade', i.shade_result)}
            {row('Points / 100 sq yd', i.points_per_100)}
            {row('Measurement', i.measurement_ok == null ? null : i.measurement_ok ? 'Within tolerance' : 'Out of tolerance')}
            {row('Buyer criteria', i.buyer_criteria)}
          </tbody>
        </table>
        <p className="mt-4 mb-1 font-bold">Defects</p>
        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-gray-100">
              {['Defect', 'Severity', 'Location', 'Qty', 'Remarks'].map((h) => (
                <th key={h} className="border border-gray-300 px-2 py-1 text-left">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {i.defects.map((d, k) => (
              <tr key={k}>
                <td className="border border-gray-300 px-2 py-1">{d.defect_name}</td>
                <td className="border border-gray-300 px-2 py-1 capitalize">{d.severity}</td>
                <td className="border border-gray-300 px-2 py-1">{d.location}</td>
                <td className="border border-gray-300 px-2 py-1 text-right">{d.qty}</td>
                <td className="border border-gray-300 px-2 py-1">{d.remarks}</td>
              </tr>
            ))}
            {i.defects.length === 0 && (
              <tr>
                <td colSpan={5} className="border border-gray-300 px-2 py-1 text-center">
                  No defects
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <p className="mt-2">
          Total: critical <b>{c('critical')}</b> · major <b>{c('major')}</b> · minor <b>{c('minor')}</b>
        </p>
        <div className="mt-4 rounded border-2 border-black p-3 text-center text-lg font-bold uppercase">
          Result: {i.result ?? 'Draft'} {i.disposition && i.disposition !== 'accept' && `· ${i.disposition}`} {i.concession_status && `· concession ${i.concession_status}`}
        </div>
        {i.remarks && <p className="mt-3">Remarks: {i.remarks}</p>}
        <div className="mt-12 flex justify-between">
          <p>Inspector: {i.inspector?.full_name}</p>
          <p>QC Manager signature: ____________________</p>
        </div>
      </div>
    </div>
  )
}
