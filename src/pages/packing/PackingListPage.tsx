import { Printer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { COMPANY } from '../../config/brand'
import { formatDate, todayISO } from '../../lib/enquiries'
import { cbm } from '../../lib/packing'
import { supabase } from '../../lib/supabase'
import type { CartonRow } from '../../lib/export'

type ShipHead = { shipment_no: string; mode: string | null; port_loading: string | null; port_discharge: string | null; final_destination: string | null; vessel_flight: string | null; container_no: string | null; seal_no: string | null; etd: string | null; invoice_no?: string | null }

/** Packing list (PDF Module 13 + 14) — order-wise or shipment-wise; print / save as PDF */
export default function PackingListPage() {
  const [params] = useSearchParams()
  const order = params.get('order') ?? undefined
  const shipment = params.get('shipment') ?? undefined
  const [cartons, setCartons] = useState<CartonRow[]>([])
  const [ship, setShip] = useState<ShipHead | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    ;(async () => {
      let qb = supabase.from('cartons_v').select('*').order('order_no').order('seq')
      qb = shipment ? qb.eq('shipment_id', shipment) : qb.eq('order_id', order ?? '')
      const { data } = await qb
      setCartons((data ?? []) as CartonRow[])
      if (shipment) {
        const { data } = await supabase.from('shipments').select('shipment_no, mode, port_loading, port_discharge, final_destination, vessel_flight, container_no, seal_no, etd').eq('id', shipment).maybeSingle()
        setShip((data as ShipHead) ?? null)
      }
      setLoading(false)
    })()
  }, [order, shipment])
  if (loading) return <FullPageLoader />
  const first = cartons[0]
  const orderNos = [...new Set(cartons.map((c) => c.order_no))].join(', ')
  const pos = [...new Set(cartons.map((c) => c.buyer_po_no).filter(Boolean))].join(', ')
  const sizes = [...new Set(cartons.flatMap((c) => c.sizes ?? Object.keys(c.size_qty)))]
  // consecutive same cartons ko range mein (C0001–C0010) jodo
  type Grp = { from: CartonRow; to: CartonRow; n: number; c: CartonRow }
  const groups: Grp[] = []
  cartons.forEach((c) => {
    const g = groups[groups.length - 1]
    if (g && g.c.order_style_id === c.order_style_id && g.c.color === c.color && JSON.stringify(g.c.size_qty) === JSON.stringify(c.size_qty) && g.to.seq + 1 === c.seq && g.c.net_wt_kg === c.net_wt_kg) {
      g.to = c
      g.n++
    } else groups.push({ from: c, to: c, n: 1, c })
  })
  const tot = { n: cartons.length, pcs: cartons.reduce((a, c) => a + c.qty, 0), nw: cartons.reduce((a, c) => a + (Number(c.net_wt_kg) || 0), 0), gw: cartons.reduce((a, c) => a + (Number(c.gross_wt_kg) || 0), 0), cbm: cartons.reduce((a, c) => a + cbm(c), 0) }
  document.title = `Packing list ${ship?.shipment_no ?? orderNos}`
  const td = 'border border-gray-400 px-1.5 py-1'
  return (
    <div className="min-h-screen bg-linen-200/60 py-6 print:bg-white print:py-0">
      <style>{`@page { size: A4 landscape; margin: 10mm; } @media print { .no-print { display: none !important; } }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[297mm] justify-end px-4">
        <button onClick={() => window.print()} className="btn-primary">
          <Printer size={16} /> Print / Save PDF
        </button>
      </div>
      <div className="mx-auto max-w-[297mm] bg-white p-8 text-[11px] text-black print:p-0">
        <div className="flex items-start justify-between border-b-2 border-black pb-3">
          <div>
            <p className="text-lg font-bold">{COMPANY.name}</p>
            <p>{COMPANY.address}</p>
          </div>
          <div className="text-right">
            <p className="text-lg font-bold">PACKING LIST</p>
            {ship && <p className="font-mono">{ship.shipment_no}</p>}
            <p>Date {formatDate(todayISO())}</p>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-4">
          <div>
            <p className="font-bold">Buyer</p>
            <p>{first?.buyer_name}</p>
          </div>
          <div>
            <p>
              <b>Order:</b> {orderNos}
            </p>
            <p>
              <b>Buyer PO:</b> {pos || '—'}
            </p>
          </div>
          {ship && (
            <div>
              <p>
                <b>Mode:</b> {ship.mode} · <b>Vessel/flight:</b> {ship.vessel_flight ?? '—'}
              </p>
              <p>
                <b>From:</b> {ship.port_loading ?? '—'} → <b>To:</b> {ship.port_discharge ?? '—'} {ship.final_destination && `/ ${ship.final_destination}`}
              </p>
              <p>
                <b>Container:</b> {ship.container_no ?? '—'} · <b>Seal:</b> {ship.seal_no ?? '—'} · <b>ETD:</b> {formatDate(ship.etd)}
              </p>
            </div>
          )}
        </div>
        <table className="mt-4 w-full border-collapse">
          <thead>
            <tr className="bg-gray-100">
              <th className={td}>Carton no.</th>
              <th className={td}>Ctns</th>
              <th className={td}>Style</th>
              <th className={td}>Colour</th>
              {sizes.map((z) => (
                <th key={z} className={td}>
                  {z}
                </th>
              ))}
              <th className={td}>Pcs/ctn</th>
              <th className={td}>Total pcs</th>
              <th className={td}>NW/ctn</th>
              <th className={td}>GW/ctn</th>
              <th className={td}>Total NW</th>
              <th className={td}>Total GW</th>
              <th className={td}>L×W×H cm</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const s = g.c
              return (
                <tr key={g.from.id}>
                  <td className={`${td} font-mono whitespace-nowrap`}>{g.n > 1 ? `${g.from.carton_no.split('-C')[1]}–${g.to.carton_no.split('-C')[1]}` : g.from.carton_no.split('-C')[1]}</td>
                  <td className={`${td} text-right`}>{g.n}</td>
                  <td className={td}>{s.buyer_style_no ?? s.style_no}</td>
                  <td className={td}>{g.c.color}</td>
                  {sizes.map((z) => (
                    <td key={z} className={`${td} text-right`}>
                      {g.c.size_qty[z] ?? ''}
                    </td>
                  ))}
                  <td className={`${td} text-right`}>{g.c.qty}</td>
                  <td className={`${td} text-right font-bold`}>{g.c.qty * g.n}</td>
                  <td className={`${td} text-right`}>{g.c.net_wt_kg ?? ''}</td>
                  <td className={`${td} text-right`}>{g.c.gross_wt_kg ?? ''}</td>
                  <td className={`${td} text-right`}>{g.c.net_wt_kg ? (Number(g.c.net_wt_kg) * g.n).toFixed(2) : ''}</td>
                  <td className={`${td} text-right`}>{g.c.gross_wt_kg ? (Number(g.c.gross_wt_kg) * g.n).toFixed(2) : ''}</td>
                  <td className={td}>{g.c.length_cm ? `${g.c.length_cm}×${g.c.width_cm}×${g.c.height_cm}` : ''}</td>
                </tr>
              )
            })}
            <tr className="bg-gray-100 font-bold">
              <td className={td}>TOTAL</td>
              <td className={`${td} text-right`}>{tot.n}</td>
              <td className={td} colSpan={2 + sizes.length + 1} />
              <td className={`${td} text-right`}>{tot.pcs}</td>
              <td className={td} colSpan={2} />
              <td className={`${td} text-right`}>{tot.nw.toFixed(2)}</td>
              <td className={`${td} text-right`}>{tot.gw.toFixed(2)}</td>
              <td className={td}>{tot.cbm.toFixed(3)} CBM</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-3">
          Total cartons: <b>{tot.n}</b> · Total pieces: <b>{tot.pcs}</b> · Net weight: <b>{tot.nw.toFixed(2)} kg</b> · Gross weight: <b>{tot.gw.toFixed(2)} kg</b> · Volume: <b>{tot.cbm.toFixed(3)} CBM</b>
        </p>
        <p className="mt-10 text-right">For {COMPANY.name} — Authorised signatory</p>
      </div>
    </div>
  )
}
