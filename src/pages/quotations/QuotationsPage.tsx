import { motion } from 'framer-motion'
import { AlertCircle, Download, FileSpreadsheet, RefreshCw, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { formatDate, todayISO } from '../../lib/enquiries'
import { Q_STATUSES, QUOTES_CHANGED, fetchQuotations, money, toCSV, type Quotation } from '../../lib/quotations'

export function QStatusBadge({ status }: { status: string }) {
  const s = Q_STATUSES.find((x) => x.value === status)
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${s?.cls ?? ''}`}>{s?.label ?? status}</span>
}

export function ValidityBadge({ q }: { q: Pick<Quotation, 'valid_until' | 'status'> }) {
  if (!q.valid_until || ['accepted', 'rejected'].includes(q.status)) return null
  const expired = q.valid_until < todayISO()
  return (
    <span className={`inline-flex rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ${expired ? 'bg-red-50 text-red-700 ring-red-200' : 'bg-white text-text-muted ring-linen-300'}`}>
      {expired ? 'Expired' : `Valid till ${formatDate(q.valid_until)}`}
    </span>
  )
}

export default function QuotationsPage() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<Quotation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [allRevs, setAllRevs] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setRows(await fetchQuotations({ latestOnly: !allRevs }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load quotations')
    } finally {
      setLoading(false)
    }
  }, [allRevs])

  useEffect(() => {
    load()
    window.addEventListener(QUOTES_CHANGED, load)
    return () => window.removeEventListener(QUOTES_CHANGED, load)
  }, [load])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((r) => {
      if (status !== 'all' && r.status !== status) return false
      if (!q) return true
      return [r.quotation_no, r.enquiry?.enquiry_no ?? '', r.enquiry?.buyer?.legal_name ?? '', r.description ?? ''].some((v) => v.toLowerCase().includes(q))
    })
  }, [rows, search, status])

  const counts = useMemo(() => {
    const m: Record<string, number> = {}
    rows.forEach((r) => (m[r.status] = (m[r.status] ?? 0) + 1))
    return m
  }, [rows])

  function exportCSV() {
    const blob = new Blob(['﻿' + toCSV(filtered)], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `Quotation_Register_${todayISO()}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Quotation Register</h2>
          <p className="mt-1 text-sm text-text-muted">
            {rows.length} {allRevs ? 'revisions' : 'quotations'} · {counts.pending_approval ?? 0} pending approval · {counts.sent ?? 0} sent ·{' '}
            {counts.accepted ?? 0} accepted
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="btn-ghost" aria-label="Refresh" title="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          <button onClick={exportCSV} disabled={!filtered.length} className="btn-ghost">
            <Download size={16} /> Export CSV
          </button>
        </div>
      </div>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
        {[{ value: 'all', label: 'All', n: rows.length }, ...Q_STATUSES.map((s) => ({ ...s, n: counts[s.value] ?? 0 }))].map((s) => (
          <button
            key={s.value}
            onClick={() => setStatus(s.value)}
            className={`relative flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
              status === s.value ? 'text-white' : 'bg-white text-text-strong ring-1 ring-linen-300 hover:ring-ink-200'
            }`}
          >
            {status === s.value && <motion.span layoutId="q-chip" className="absolute inset-0 rounded-full bg-ink-700" />}
            <span className="relative">{s.label}</span>
            <span className={`relative text-xs ${status === s.value ? 'text-ink-100' : 'text-text-muted'}`}>{s.n}</span>
          </button>
        ))}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={17} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      <section className="rounded-2xl bg-linen-50 ring-1 ring-linen-200">
        <div className="flex flex-col gap-3 border-b border-linen-200 p-4 md:flex-row md:items-center">
          <div className="flex flex-1 items-center gap-2 rounded-xl border border-linen-300 bg-white px-3 focus-within:border-ink-500 focus-within:shadow-[0_0_0_4px_rgb(82_96_191/0.12)]">
            <Search size={17} className="text-text-muted" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by quotation no, enquiry no, buyer or description…"
              className="w-full bg-transparent py-2.5 text-sm outline-none placeholder:text-[#b3ad9f]"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-text-strong select-none">
            <input type="checkbox" checked={allRevs} onChange={(e) => setAllRevs(e.target.checked)} className="h-4 w-4 accent-[#3f4ca8]" />
            Show all revisions
          </label>
        </div>

        {loading ? (
          <div className="space-y-3 p-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-linen-200/60" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-ink-50 text-ink-600">
              <FileSpreadsheet size={22} />
            </div>
            <p className="mt-3 text-sm text-text-muted">
              {rows.length === 0 ? 'No quotations yet. Create one from an enquiry page (Quotations → New quotation).' : 'No quotations match this filter.'}
            </p>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs tracking-wide text-text-muted uppercase">
                    <th className="px-5 py-3 font-medium">Quotation</th>
                    <th className="px-5 py-3 font-medium">Buyer / enquiry</th>
                    <th className="px-5 py-3 font-medium">Description</th>
                    <th className="px-5 py-3 text-right font-medium">Price / pc</th>
                    <th className="px-5 py-3 text-right font-medium">Total value</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r, i) => (
                    <motion.tr
                      key={r.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: Math.min(i, 15) * 0.03 }}
                      onClick={() => navigate(`/quotations/${r.id}`)}
                      className="cursor-pointer border-t border-linen-200 transition-colors hover:bg-white/70"
                    >
                      <td className="px-5 py-3">
                        <p className="font-mono text-[13px] font-semibold text-ink-800">
                          {r.quotation_no} <span className="text-text-muted">Rev {r.revision_no}</span>
                        </p>
                        <p className="mt-0.5 text-xs text-text-muted">{formatDate(r.quote_date)}</p>
                      </td>
                      <td className="px-5 py-3">
                        <p className="font-medium text-text-strong">{r.enquiry?.buyer?.legal_name}</p>
                        <p className="font-mono text-xs text-text-muted">{r.enquiry?.enquiry_no}</p>
                      </td>
                      <td className="max-w-[220px] px-5 py-3">
                        <p className="truncate text-text-strong">{r.description ?? '—'}</p>
                        {r.quantity && <p className="text-xs text-text-muted">{r.quantity.toLocaleString('en-IN')} pcs</p>}
                      </td>
                      <td className="px-5 py-3 text-right font-medium whitespace-nowrap text-text-strong">{money(r.quoted_price, r.currency)}</td>
                      <td className="px-5 py-3 text-right whitespace-nowrap text-text-strong">{money(r.total_value, r.currency, 0)}</td>
                      <td className="px-5 py-3">
                        <QStatusBadge status={r.status} />
                        <div className="mt-1">
                          <ValidityBadge q={r} />
                        </div>
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-linen-200 lg:hidden">
              {filtered.map((r) => (
                <li key={r.id}>
                  <Link to={`/quotations/${r.id}`} className="block p-4 active:bg-white/70">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-mono text-[13px] font-semibold text-ink-800">
                          {r.quotation_no} <span className="text-text-muted">Rev {r.revision_no}</span>
                        </p>
                        <p className="truncate font-medium text-text-strong">{r.enquiry?.buyer?.legal_name}</p>
                      </div>
                      <QStatusBadge status={r.status} />
                    </div>
                    <p className="mt-1 text-sm text-text-muted">
                      {money(r.quoted_price, r.currency)} / pc{r.total_value != null && ` · ${money(r.total_value, r.currency, 0)}`}
                    </p>
                    <div className="mt-1.5">
                      <ValidityBadge q={r} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  )
}
