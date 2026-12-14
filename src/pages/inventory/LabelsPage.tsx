import QRCode from 'qrcode'
import { Printer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { COMPANY } from '../../config/brand'
import { formatDate } from '../../lib/enquiries'
import { supabase } from '../../lib/supabase'
import { qtyFmt, type Batch } from '../../lib/inventory'

/** Roll / batch QR labels (PDF: Barcode/QR support where operationally justified) */
export default function LabelsPage() {
  const [params] = useSearchParams()
  const ids = (params.get('ids') ?? '').split(',').filter(Boolean)
  const [rows, setRows] = useState<(Batch & { qr: string })[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    ;(async () => {
      const { data } = await supabase
        .from('stock_batches')
        .select('*, item:items(id, item_code, name, uom, category, roll_tracked), warehouse:warehouses(code, name), location:locations(code), order:order_refs_v(order_no)')
        .in('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000'])
      const list = (data ?? []) as unknown as Batch[]
      const withQr = await Promise.all(
        list.map(async (b) => ({
          ...b,
          // QR mein batch id + mukhya details (scan karke stock screen par dhoondh sakte hain)
          qr: await QRCode.toDataURL(`EGB:${b.id}|${b.item?.item_code}|${b.roll_no ?? ''}|${b.lot_no ?? ''}|${b.shade ?? ''}`, { margin: 1, width: 160 }),
        })),
      )
      setRows(withQr)
      setLoading(false)
      document.title = `Labels (${withQr.length})`
    })()
  }, [ids.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <FullPageLoader />
  return (
    <div className="min-h-screen bg-linen-200/60 py-6 print:bg-white print:py-0">
      <style>{`@page { size: A4; margin: 8mm; } @media print { .no-print { display: none !important; } }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between px-4">
        <p className="text-sm text-text-muted">{rows.length} label(s) · 3 per row, cut along the borders</p>
        <button onClick={() => window.print()} className="btn-primary">
          <Printer size={16} /> Print
        </button>
      </div>
      <div className="mx-auto grid max-w-[210mm] grid-cols-3 gap-2 bg-white p-3 print:p-0">
        {rows.map((b) => (
          <div key={b.id} className="flex break-inside-avoid gap-2 border border-dashed border-gray-400 p-2 text-[10px] leading-tight text-black">
            <img src={b.qr} alt="QR" className="h-20 w-20 shrink-0" />
            <div className="min-w-0">
              <p className="truncate text-[11px] font-bold">{b.item?.name}</p>
              <p>{b.item?.item_code}</p>
              {b.roll_no && (
                <p>
                  Roll <b>{b.roll_no}</b>
                </p>
              )}
              <p>
                Lot {b.lot_no ?? '—'} · Shade <b>{b.shade ?? '—'}</b>
              </p>
              {(b.width || b.gsm) && <p>{[b.width, b.gsm && `${b.gsm} GSM`].filter(Boolean).join(' · ')}</p>}
              <p>
                Qty <b>{qtyFmt(b.qty)}</b> {b.item?.uom}
              </p>
              <p>{b.order?.order_no ?? 'Free stock'}</p>
              <p className="text-gray-600">
                {COMPANY.name} · {formatDate(b.received_date)}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
