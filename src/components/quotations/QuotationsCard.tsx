import { FilePlus2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { formatDate, type Enquiry } from '../../lib/enquiries'
import { QUOTES_CHANGED, fetchQuotations, money, type Quotation } from '../../lib/quotations'
import { QStatusBadge, ValidityBadge } from '../../pages/quotations/QuotationsPage'
import { Card } from '../ui/common'

/** Enquiry detail page: is enquiry ki quotations (latest revision) */
export function QuotationsCard({ enquiry, canEdit }: { enquiry: Enquiry; canEdit: boolean }) {
  const [rows, setRows] = useState<Quotation[]>([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      setRows(await fetchQuotations({ latestOnly: true, enquiryId: enquiry.id }))
    } catch {
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [enquiry.id])

  useEffect(() => {
    load()
    window.addEventListener(QUOTES_CHANGED, load)
    return () => window.removeEventListener(QUOTES_CHANGED, load)
  }, [load])

  const closed = enquiry.status === 'won' || enquiry.status === 'lost'

  return (
    <Card
      title={`Quotations (${rows.length})`}
      action={
        canEdit &&
        !closed && (
          <Link to={`/quotations/new?enquiry=${enquiry.id}`} className="btn-ghost !py-2">
            <FilePlus2 size={15} /> New quotation
          </Link>
        )
      }
    >
      {loading ? (
        <div className="h-12 animate-pulse rounded-xl bg-linen-200/60" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-text-muted">No quotation yet. Create one after costing.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((q) => (
            <li key={q.id}>
              <Link to={`/quotations/${q.id}`} className="flex flex-wrap items-center gap-3 rounded-xl bg-white p-3 ring-1 ring-linen-200 transition hover:ring-ink-200">
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-[13px] font-semibold text-ink-800">
                    {q.quotation_no} <span className="text-text-muted">Rev {q.revision_no}</span>
                  </p>
                  <p className="text-xs text-text-muted">
                    {formatDate(q.quote_date)}
                    {q.total_value != null && ` · Total ${money(q.total_value, q.currency, 0)}`}
                  </p>
                </div>
                <span className="text-sm font-semibold text-text-strong tabular-nums">{money(q.quoted_price, q.currency)}/pc</span>
                <div className="flex flex-col items-end gap-1">
                  <QStatusBadge status={q.status} />
                  <ValidityBadge q={q} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
