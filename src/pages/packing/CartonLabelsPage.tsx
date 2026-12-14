import QRCode from 'qrcode'
import { Printer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { COMPANY } from '../../config/brand'
import { sizeText } from '../../lib/packing'
import type { CartonRow } from '../../lib/export'
import { supabase } from '../../lib/supabase'

/** Carton labels with QR (PDF Module 13: carton number and barcode/QR generation) — 2 per row (A4) */
export default function CartonLabelsPage() {
  const [params] = useSearchParams()
  const ids = (params.get('ids') ?? '').split(',').filter(Boolean)
  const order = params.get('order') ?? undefined
  const [rows, setRows] = useState<(CartonRow & { qr: string })[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    ;(async () => {
      let qb = supabase.from('cartons_v').select('*').order('seq')
      qb = order ? qb.eq('order_id', order) : qb.in('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000'])
      const c = ((await qb).data ?? []) as CartonRow[]
      // "carton X of Y" — order ke kul cartons
      const { count } = c.length ? await supabase.from('cartons').select('id', { count: 'exact', head: true }).eq('order_id', c[0].order_id) : { count: 0 }
      setTotal(count ?? 0)
      setRows(await Promise.all(c.map(async (x) => ({ ...x, qr: await QRCode.toDataURL(`EGCT:${x.carton_no}|${x.qty}`, { margin: 1, width: 180 }) }))))
      setLoading(false)
      document.title = `Carton labels (${c.length})`
    })()
  }, [order, ids.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps
  if (loading) return <FullPageLoader />
  return (
    <div className="min-h-screen bg-linen-200/60 py-6 print:bg-white print:py-0">
      <style>{`@page { size: A4; margin: 8mm; } @media print { .no-print { display: none !important; } }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between px-4">
        <p className="text-sm text-text-muted">{rows.length} label(s) · 2 per row</p>
        <button onClick={() => window.print()} className="btn-primary">
          <Printer size={16} /> Print
        </button>
      </div>
      <div className="mx-auto grid max-w-[210mm] grid-cols-2 gap-2 bg-white p-3 print:p-0">
        {rows.map((c) => (
          <div key={c.id} className="flex break-inside-avoid gap-3 border-2 border-black p-3 text-[11px] leading-snug text-black">
            <img src={c.qr} alt="QR" className="h-24 w-24 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[13px] font-bold">{c.carton_no}</p>
              <p className="text-[12px] font-bold">
                CARTON {c.seq} OF {total}
              </p>
              <p>{c.buyer_name}</p>
              <p>
                PO {c.buyer_po_no ?? '—'} · {c.order_no}
              </p>
              <p>
                Style {c.buyer_style_no ?? c.style_no} · <b>{c.color}</b>
              </p>
              <p>
                Sizes <b>{sizeText(c.size_qty, c.sizes)}</b> · Qty <b>{c.qty}</b>
              </p>
              <p>
                NW {c.net_wt_kg ?? '—'} kg · GW {c.gross_wt_kg ?? '—'} kg {c.length_cm && `· ${c.length_cm}×${c.width_cm}×${c.height_cm} cm`}
              </p>
              {c.marks && <p className="mt-1 whitespace-pre-line border-t border-gray-400 pt-1 text-[10px]">{c.marks}</p>}
              <p className="mt-1 text-[10px] text-gray-600">{COMPANY.name} · Made in India</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
