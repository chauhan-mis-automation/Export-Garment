import { motion } from 'framer-motion'
import { AlertCircle, FileSearch, Paperclip, Plus, RefreshCw, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { DueBadge } from '../../components/followups/FollowupWidgets'
import { useAuth } from '../../context/AuthContext'
import {
  ENQUIRY_EDIT_ROLES,
  PRIORITIES,
  SOURCES,
  STATUSES,
  fetchEnquiries,
  formatDate,
  label,
  type Enquiry,
} from '../../lib/enquiries'

export function StatusBadge({ status }: { status: string }) {
  const s = STATUSES.find((x) => x.value === status)
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${s?.cls ?? ''}`}>{s?.label ?? status}</span>
}

export function PriorityBadge({ priority }: { priority: string }) {
  const p = PRIORITIES.find((x) => x.value === priority)
  return <span className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ring-1 ${p?.cls ?? ''}`}>{p?.label ?? priority}</span>
}

function nextFollowup(r: Enquiry) {
  return (r.followups ?? []).filter((f) => f.status === 'open').sort((a, b) => a.due_date.localeCompare(b.due_date))[0]
}

const OPEN = ['new', 'contacted', 'requirement_received', 'costing', 'quotation_sent', 'negotiation']

export default function EnquiriesPage() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const canEdit = ENQUIRY_EDIT_ROLES.includes(profile?.role?.code ?? '')

  const [rows, setRows] = useState<Enquiry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<string>('open')
  const [priority, setPriority] = useState('all')
  const [source, setSource] = useState('all')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setRows(await fetchEnquiries())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load enquiries')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const counts = useMemo(() => {
    const m: Record<string, number> = {}
    rows.forEach((r) => (m[r.status] = (m[r.status] ?? 0) + 1))
    return m
  }, [rows])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((r) => {
      if (status === 'open' && !OPEN.includes(r.status)) return false
      if (status !== 'open' && status !== 'all' && r.status !== status) return false
      if (priority !== 'all' && r.priority !== priority) return false
      if (source !== 'all' && r.source !== source) return false
      if (!q) return true
      return [r.enquiry_no, r.buyer?.legal_name ?? '', r.garment_type ?? '', r.product_category ?? '', r.fabric ?? '', r.owner?.full_name ?? '']
        .some((v) => v.toLowerCase().includes(q))
    })
  }, [rows, search, status, priority, source])

  const openCount = rows.filter((r) => OPEN.includes(r.status)).length

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Enquiries</h2>
          <p className="mt-1 text-sm text-text-muted">
            {openCount} open · {counts.won ?? 0} won · {counts.lost ?? 0} lost
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="btn-ghost" aria-label="Refresh" title="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          {canEdit && (
            <Link to="/enquiries/new" className="btn-primary">
              <Plus size={17} /> New enquiry
            </Link>
          )}
        </div>
      </div>

      {/* Status chips */}
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
        {[{ value: 'open', label: 'Open', n: openCount }, ...STATUSES.map((s) => ({ ...s, n: counts[s.value] ?? 0 })), { value: 'all', label: 'All', n: rows.length }].map(
          (s) => (
            <button
              key={s.value}
              onClick={() => setStatus(s.value)}
              className={`relative flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
                status === s.value ? 'text-white' : 'bg-white text-text-strong ring-1 ring-linen-300 hover:ring-ink-200'
              }`}
            >
              {status === s.value && <motion.span layoutId="enq-chip" className="absolute inset-0 rounded-full bg-ink-700" />}
              <span className="relative">{s.label}</span>
              <span className={`relative text-xs ${status === s.value ? 'text-ink-100' : 'text-text-muted'}`}>{s.n}</span>
            </button>
          ),
        )}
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
              placeholder="Search by enquiry no, buyer, garment, fabric or salesperson…"
              className="w-full bg-transparent py-2.5 text-sm outline-none placeholder:text-[#b3ad9f]"
            />
          </div>
          <div className="flex gap-2">
            <select value={priority} onChange={(e) => setPriority(e.target.value)} className="input-select flex-1 md:w-36">
              <option value="all">All priority</option>
              {PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
            <select value={source} onChange={(e) => setSource(e.target.value)} className="input-select flex-1 md:w-40">
              <option value="all">All sources</option>
              {SOURCES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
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
              <FileSearch size={22} />
            </div>
            <p className="mt-3 text-sm text-text-muted">{rows.length === 0 ? 'No enquiries yet.' : 'No enquiries match this filter.'}</p>
            {rows.length === 0 && canEdit && (
              <Link to="/enquiries/new" className="btn-primary mt-4">
                <Plus size={17} /> Create your first enquiry
              </Link>
            )}
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs tracking-wide text-text-muted uppercase">
                    <th className="px-5 py-3 font-medium">Enquiry</th>
                    <th className="px-5 py-3 font-medium">Buyer</th>
                    <th className="px-5 py-3 font-medium">Requirement</th>
                    <th className="px-5 py-3 text-right font-medium">Target price</th>
                    <th className="px-5 py-3 font-medium">Delivery</th>
                    <th className="px-5 py-3 font-medium">Owner</th>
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
                      onClick={() => navigate(`/enquiries/${r.id}`)}
                      className="cursor-pointer border-t border-linen-200 transition-colors hover:bg-white/70"
                    >
                      <td className="px-5 py-3">
                        <p className="font-mono text-[13px] font-semibold text-ink-800">{r.enquiry_no}</p>
                        <div className="mt-1 flex items-center gap-2">
                          <PriorityBadge priority={r.priority} />
                          <span className="text-xs text-text-muted">{formatDate(r.enquiry_date)}</span>
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        <p className="font-medium text-text-strong">{r.buyer?.legal_name}</p>
                        <p className="text-xs text-text-muted">via {label(SOURCES, r.source)}</p>
                      </td>
                      <td className="px-5 py-3">
                        <p className="text-text-strong">
                          {r.garment_type ?? '—'}
                          {r.expected_qty ? <span className="text-text-muted"> · {r.expected_qty.toLocaleString('en-IN')} pcs</span> : null}
                        </p>
                        <p className="flex items-center gap-1 text-xs text-text-muted">
                          {r.fabric ?? r.product_category ?? ''}
                          {r.attachments.length > 0 && (
                            <span className="ml-1 inline-flex items-center gap-0.5">
                              <Paperclip size={12} />
                              {r.attachments.length}
                            </span>
                          )}
                        </p>
                      </td>
                      <td className="px-5 py-3 text-right font-medium whitespace-nowrap text-text-strong">
                        {r.target_price != null ? `${r.currency} ${r.target_price.toFixed(2)}` : '—'}
                      </td>
                      <td className="px-5 py-3 whitespace-nowrap text-text-muted">{formatDate(r.required_delivery_date)}</td>
                      <td className="px-5 py-3 text-text-strong">{r.owner?.full_name ?? '—'}</td>
                      <td className="px-5 py-3">
                        <StatusBadge status={r.status} />
                        {nextFollowup(r) && (
                          <div className="mt-1.5 flex items-center gap-1 text-[11px] text-text-muted">
                            Next: <DueBadge due={nextFollowup(r)!.due_date} />
                          </div>
                        )}
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-linen-200 lg:hidden">
              {filtered.map((r) => (
                <li key={r.id}>
                  <Link to={`/enquiries/${r.id}`} className="block p-4 active:bg-white/70">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-mono text-[13px] font-semibold text-ink-800">{r.enquiry_no}</p>
                        <p className="truncate font-medium text-text-strong">{r.buyer?.legal_name}</p>
                      </div>
                      <StatusBadge status={r.status} />
                    </div>
                    <p className="mt-1 truncate text-sm text-text-muted">
                      {r.garment_type ?? '—'}
                      {r.expected_qty ? ` · ${r.expected_qty.toLocaleString('en-IN')} pcs` : ''}
                      {r.target_price != null ? ` · ${r.currency} ${r.target_price.toFixed(2)}` : ''}
                    </p>
                    <div className="mt-2 flex items-center gap-2 text-xs text-text-muted">
                      <PriorityBadge priority={r.priority} />
                      <span>{formatDate(r.enquiry_date)}</span>
                      <span>· {r.owner?.full_name}</span>
                      {nextFollowup(r) && (
                        <span className="ml-auto">
                          <DueBadge due={nextFollowup(r)!.due_date} />
                        </span>
                      )}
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
