import { PackagePlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { ORDER_EDIT_ROLES, fetchOrders, type Order } from '../../lib/orders'
import { money } from '../../lib/quotations'
import { OrderStatusBadge } from '../../pages/orders/OrderDetailPage'
import { Card } from '../ui/common'

/** Enquiry / quotation page par: linked orders + "Create order" */
export function OrdersCard({ enquiryId, quotationId, allowCreate }: { enquiryId?: string; quotationId?: string; allowCreate: boolean }) {
  const { profile } = useAuth()
  const canEdit = ORDER_EDIT_ROLES.includes(profile?.role?.code ?? '')
  const [rows, setRows] = useState<Order[] | null>(null)

  useEffect(() => {
    fetchOrders(enquiryId ? { enquiryId } : { quotationId })
      .then(setRows)
      .catch(() => setRows([]))
  }, [enquiryId, quotationId])

  if (rows === null) return null
  if (rows.length === 0 && !(allowCreate && canEdit)) return null

  const href = quotationId ? `/orders/new?quotation=${quotationId}` : `/orders/new?enquiry=${enquiryId}`

  return (
    <Card
      title={`Orders (${rows.length})`}
      action={
        allowCreate &&
        canEdit && (
          <Link to={href} className="btn-primary !py-2">
            <PackagePlus size={15} /> Create order
          </Link>
        )
      }
    >
      {rows.length === 0 ? (
        <p className="text-sm text-text-muted">No order yet. Create the order once the buyer PO is received.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((o) => (
            <li key={o.id}>
              <Link to={`/orders/${o.id}`} className="flex flex-wrap items-center gap-3 rounded-xl bg-white p-3 ring-1 ring-linen-200 hover:ring-ink-200">
                <span className="font-mono text-[13px] font-semibold text-ink-800">{o.order_no}</span>
                <span className="text-sm text-text-muted">PO {o.buyer_po_no ?? '—'}</span>
                <span className="text-sm tabular-nums">
                  {o.total_qty.toLocaleString('en-IN')} pcs · {money(o.total_value, o.currency, 0)}
                </span>
                <span className="ml-auto">
                  <OrderStatusBadge status={o.status} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
