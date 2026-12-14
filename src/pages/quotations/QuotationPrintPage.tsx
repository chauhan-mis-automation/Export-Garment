import { Printer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { BRAND, COMPANY } from '../../config/brand'
import { formatDate } from '../../lib/enquiries'
import { fetchQuotation, money, type Quotation } from '../../lib/quotations'


export default function QuotationPrintPage() {
  const { id } = useParams()
  const [q, setQ] = useState<Quotation | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    fetchQuotation(id)
      .then((x) => {
        setQ(x)
        if (!x) setErr('Quotation not found.')
        else document.title = `${x.quotation_no}-Rev${x.revision_no}`
      })
      .catch((e) => setErr(e instanceof Error ? e.message : 'Could not load'))
      .finally(() => setLoading(false))
  }, [id])

  if (loading) return <FullPageLoader />
  if (!q) return <p className="p-10 text-center text-text-muted">{err}</p>

  const draft = !['approved', 'sent', 'accepted'].includes(q.status)

  return (
    <div className="min-h-screen bg-linen-200/60 py-8 print:bg-white print:py-0">
      <style>{`@page { size: A4; margin: 14mm; } @media print { .no-print { display: none !important; } body { background: white; } }`}</style>

      <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between px-4">
        <p className="text-sm text-text-muted">Use “Save as PDF” in the print dialog to download.</p>
        <button onClick={() => window.print()} className="btn-primary">
          <Printer size={16} /> Print / Save PDF
        </button>
      </div>

      <article className="relative mx-auto max-w-[210mm] overflow-hidden bg-white px-10 py-10 text-[13px] leading-relaxed text-text-strong shadow-xl print:max-w-none print:p-0 print:shadow-none">
        {draft && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <span className="-rotate-30 text-[110px] font-bold tracking-widest text-red-500/10 select-none">DRAFT</span>
          </div>
        )}

        {/* Header */}
        <header className="flex items-start justify-between border-b-2 border-ink-700 pb-5">
          <div className="flex items-center gap-3">
            <div className="grid h-12 w-12 place-items-center rounded-xl bg-ink-700">
              <span className="font-display text-2xl font-semibold text-marigold-300">{BRAND.initial}</span>
            </div>
            <div>
              <p className="font-display text-xl font-semibold text-ink-900">{COMPANY.name}</p>
              <p className="text-xs text-text-muted">{COMPANY.tagline}</p>
              <p className="text-xs text-text-muted">{COMPANY.address}</p>
              {COMPANY.contact && <p className="text-xs text-text-muted">{COMPANY.contact}</p>}
            </div>
          </div>
          <div className="text-right">
            <p className="font-display text-2xl font-semibold tracking-wide text-ink-900">QUOTATION</p>
            <p className="mt-1 font-mono text-sm font-semibold">
              {q.quotation_no} · Rev {q.revision_no}
            </p>
            <p className="text-xs text-text-muted">Date: {formatDate(q.quote_date)}</p>
            {q.valid_until && <p className="text-xs text-text-muted">Valid until: {formatDate(q.valid_until)}</p>}
          </div>
        </header>

        {/* Buyer */}
        <section className="mt-6 grid grid-cols-2 gap-6">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.14em] text-marigold-600 uppercase">To</p>
            <p className="mt-1 font-semibold">{q.enquiry?.buyer?.legal_name}</p>
            {q.enquiry?.buyer?.address && <p className="whitespace-pre-line text-text-muted">{q.enquiry.buyer.address}</p>}
            <p className="text-text-muted">{q.enquiry?.buyer?.country}</p>
            {q.enquiry?.contact && (
              <p className="mt-1">
                Attn: {q.enquiry.contact.name}
                {q.enquiry.contact.email && <span className="text-text-muted"> · {q.enquiry.contact.email}</span>}
              </p>
            )}
          </div>
          <div className="text-right">
            <p className="text-[11px] font-semibold tracking-[0.14em] text-marigold-600 uppercase">Reference</p>
            <p className="mt-1">Enquiry: {q.enquiry?.enquiry_no}</p>
            {q.preparer && <p className="text-text-muted">Prepared by: {q.preparer.full_name}</p>}
          </div>
        </section>

        {/* Item table */}
        <table className="mt-8 w-full border-collapse">
          <thead>
            <tr className="bg-ink-700 text-left text-xs text-white">
              <th className="px-3 py-2 font-medium">#</th>
              <th className="px-3 py-2 font-medium">Description</th>
              <th className="px-3 py-2 text-right font-medium">Quantity</th>
              <th className="px-3 py-2 text-right font-medium">Unit price ({q.currency})</th>
              <th className="px-3 py-2 text-right font-medium">Amount ({q.currency})</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-linen-300 align-top">
              <td className="px-3 py-3">1</td>
              <td className="px-3 py-3">{q.description ?? '—'}</td>
              <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">{q.quantity ? `${q.quantity.toLocaleString('en-IN')} pcs` : '—'}</td>
              <td className="px-3 py-3 text-right tabular-nums">{money(q.quoted_price)}</td>
              <td className="px-3 py-3 text-right tabular-nums">{money(q.total_value)}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4} className="px-3 py-3 text-right font-semibold">
                Total {q.incoterm ? `(${q.incoterm})` : ''}
              </td>
              <td className="px-3 py-3 text-right text-base font-semibold whitespace-nowrap tabular-nums">{money(q.total_value, q.currency)}</td>
            </tr>
          </tfoot>
        </table>

        {/* Terms */}
        <section className="mt-6">
          <p className="text-[11px] font-semibold tracking-[0.14em] text-marigold-600 uppercase">Terms &amp; conditions</p>
          <table className="mt-2 w-full">
            <tbody>
              {[
                ['Price basis', q.incoterm ? `${q.incoterm}, per piece in ${q.currency}` : `Per piece in ${q.currency}`],
                ['Payment terms', q.payment_terms],
                ['Delivery / ex-factory', q.delivery_date ? formatDate(q.delivery_date) : null],
                ['Validity', q.valid_until ? `This offer is valid until ${formatDate(q.valid_until)}` : null],
              ]
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <tr key={k} className="border-b border-linen-200">
                    <td className="w-44 py-1.5 pr-4 text-text-muted">{k}</td>
                    <td className="py-1.5">{v}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          {q.commercial_terms && <p className="mt-3 whitespace-pre-line">{q.commercial_terms}</p>}
        </section>

        <footer className="mt-16 flex items-end justify-between">
          <p className="text-xs text-text-muted">We look forward to working with you.</p>
          <div className="text-center">
            <div className="h-12" />
            <p className="border-t border-text-strong px-8 pt-1 text-xs">For {COMPANY.name}</p>
            <p className="text-[11px] text-text-muted">Authorised signatory</p>
          </div>
        </footer>
      </article>
    </div>
  )
}
