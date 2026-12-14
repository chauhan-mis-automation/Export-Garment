import QRCode from 'qrcode'
import { Printer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { fetchBundles, fetchProdStyles, type Bundle, type ProdStyle } from '../../lib/production'

/** Bundle tickets (PDF Module 9: bundle number, size, color, shade and quantity identification) */
export default function BundleTicketsPage() {
  const [params] = useSearchParams()
  const cut = params.get('cut') ?? undefined
  const ids = (params.get('ids') ?? '').split(',').filter(Boolean)
  const [rows, setRows] = useState<(Bundle & { qr: string; style?: ProdStyle })[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    ;(async () => {
      const [b, styles] = await Promise.all([fetchBundles(cut ? { cutOrderId: cut } : { ids }), fetchProdStyles()])
      const sm = new Map(styles.map((s) => [s.order_style_id, s]))
      setRows(await Promise.all(b.map(async (x) => ({ ...x, style: sm.get(x.order_style_id), qr: await QRCode.toDataURL(`EGBN:${x.bundle_no}`, { margin: 1, width: 140 }) }))))
      setLoading(false)
      document.title = `Bundle tickets (${b.length})`
    })()
  }, [cut, ids.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <FullPageLoader />
  return (
    <div className="min-h-screen bg-linen-200/60 py-6 print:bg-white print:py-0">
      <style>{`@page { size: A4; margin: 8mm; } @media print { .no-print { display: none !important; } }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between px-4">
        <p className="text-sm text-text-muted">{rows.length} ticket(s) · tie one ticket to each bundle</p>
        <button onClick={() => window.print()} className="btn-primary">
          <Printer size={16} /> Print
        </button>
      </div>
      <div className="mx-auto grid max-w-[210mm] grid-cols-3 gap-2 bg-white p-3 print:p-0">
        {rows.map((b) => (
          <div key={b.id} className="flex break-inside-avoid gap-2 border border-dashed border-gray-400 p-2 text-[10px] leading-tight text-black">
            <img src={b.qr} alt="QR" className="h-[72px] w-[72px] shrink-0" />
            <div className="min-w-0">
              <p className="font-mono text-[11px] font-bold">{b.bundle_no}</p>
              <p className="truncate">
                {b.style?.order_no} · {b.style?.style_no}
              </p>
              <p className="truncate">{b.style?.buyer_style_no ?? b.style?.description}</p>
              <p className="mt-0.5 text-[13px] font-bold">
                {b.color} · {b.size}
              </p>
              <p>
                Qty <b className="text-[12px]">{b.qty}</b> · Shade <b>{b.shade ?? '—'}</b>
              </p>
              <p>Lot {b.lot_no ?? '—'}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
