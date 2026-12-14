import { AlertCircle, ChevronDown, Download, History, RefreshCw, Search } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Spinner } from '../../components/ui/common'
import { AUDIT_TABLES, fetchAudit, fieldLabel, fmtVal, logSessionEvent, type AuditFilter, type AuditRow } from '../../lib/admin'
import { todayISO } from '../../lib/enquiries'
import { downloadCSV } from '../../lib/reports'
import { supabase } from '../../lib/supabase'

const ACTION_CLS: Record<string, string> = {
  INSERT: 'bg-emerald-50 text-emerald-700',
  UPDATE: 'bg-ink-50 text-ink-700',
  DELETE: 'bg-red-50 text-red-700',
  LOGIN: 'bg-linen-200 text-text-strong',
  LOGOUT: 'bg-linen-200 text-text-strong',
  TIMEOUT: 'bg-marigold-100 text-marigold-600',
  EXPORT: 'bg-violet-50 text-violet-700',
}
const ACTION_LABEL: Record<string, string> = { INSERT: 'Created', UPDATE: 'Changed', DELETE: 'Deleted', LOGIN: 'Login', LOGOUT: 'Logout', TIMEOUT: 'Auto logout', EXPORT: 'Data export' }

/** PDF Page 11: Audit logs — user, action, timestamp, old/new values and record reference */
export default function AuditLogPage() {
  const [rows, setRows] = useState<AuditRow[]>([])
  const [loading, setLoading] = useState(true)
  const [more, setMore] = useState(false)
  const [busyMore, setBusyMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [f, setF] = useState<AuditFilter>({})
  const [q, setQ] = useState('')
  const [users, setUsers] = useState<{ id: string; full_name: string }[]>([])
  // user id → naam (Decided by, Created by, Approved by …)
  const nameOr = (v: unknown) => (typeof v === 'string' && users.find((u) => u.id === v)?.full_name) || fmtVal(v)
  const [open, setOpen] = useState<number | null>(null)

  const load = useCallback(async (filter: AuditFilter) => {
    setLoading(true)
    setError(null)
    try {
      const r = await fetchAudit(filter)
      setRows(r)
      setMore(r.length === 100)
    } catch (e) {
      const m = e instanceof Error ? e.message : 'Could not load'
      setError(/audit_log/.test(m) ? 'Run migration 011 in Supabase first.' : m)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load(f)
  }, [f, load])
  useEffect(() => {
    supabase
      .from('profiles')
      .select('id, full_name')
      .order('full_name')
      .then(({ data }) => setUsers(data ?? []))
  }, [])

  async function loadMore() {
    setBusyMore(true)
    try {
      const r = await fetchAudit(f, rows[rows.length - 1]?.id)
      setRows((x) => [...x, ...r])
      setMore(r.length === 100)
    } finally {
      setBusyMore(false)
    }
  }

  function exportCSV() {
    downloadCSV(
      `Audit_Log_${todayISO()}.csv`,
      ['Time', 'User', 'Action', 'Screen', 'Record', 'Fields changed', 'Old values', 'New values'],
      rows.map((r) => [
        new Date(r.created_at).toLocaleString('en-IN'),
        r.user_name,
        ACTION_LABEL[r.action] ?? r.action,
        AUDIT_TABLES[r.table_name] ?? r.table_name,
        r.record_ref,
        r.changed?.join(', '),
        r.old_values ? JSON.stringify(r.old_values) : '',
        r.new_values ? JSON.stringify(r.new_values) : '',
      ]),
    )
    logSessionEvent('export', `Audit log · ${rows.length} rows`)
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Audit log</h2>
          <p className="mt-1 text-sm text-text-muted">Every create, change and delete with old → new values, plus logins and data exports. Nobody can edit or delete this log.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => load(f)} className="btn-ghost" aria-label="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          <button onClick={exportCSV} disabled={!rows.length} className="btn-ghost">
            <Download size={16} /> Export CSV
          </button>
        </div>
      </div>

      <div className="grid gap-2 rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200 sm:grid-cols-2 lg:grid-cols-6">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            setF((x) => ({ ...x, q }))
          }}
          className="flex items-center gap-2 rounded-xl border border-linen-300 bg-white px-3 lg:col-span-2"
        >
          <Search size={16} className="text-text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => setF((x) => ({ ...x, q }))} placeholder="Record: ORD-2026-0001, buyer name…" className="w-full bg-transparent py-2 text-sm outline-none" />
        </form>
        <select value={f.table ?? ''} onChange={(e) => setF((x) => ({ ...x, table: e.target.value || undefined }))} className="input-select">
          <option value="">All screens</option>
          {Object.entries(AUDIT_TABLES).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <select value={f.user ?? ''} onChange={(e) => setF((x) => ({ ...x, user: e.target.value || undefined }))} className="input-select">
          <option value="">All users</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.full_name}
            </option>
          ))}
        </select>
        <input type="date" value={f.from ?? ''} onChange={(e) => setF((x) => ({ ...x, from: e.target.value || undefined }))} className="input" title="From" />
        <input type="date" value={f.to ?? ''} onChange={(e) => setF((x) => ({ ...x, to: e.target.value || undefined }))} className="input" title="To" />
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={17} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-xl bg-linen-200/60" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl bg-linen-50 px-6 py-16 text-center ring-1 ring-linen-200">
          <History className="mx-auto text-ink-600" />
          <p className="mt-3 text-sm text-text-muted">No entries for this filter.</p>
        </div>
      ) : (
        <section className="overflow-hidden rounded-2xl bg-linen-50 ring-1 ring-linen-200">
          <ul className="divide-y divide-linen-200">
            {rows.map((r) => {
              const isOpen = open === r.id
              const keys = r.action === 'UPDATE' ? (r.changed ?? []) : Object.keys(r.new_values ?? r.old_values ?? {}).filter((k) => !['id', 'created_at', 'updated_at'].includes(k))
              return (
                <li key={r.id}>
                  <button onClick={() => setOpen(isOpen ? null : r.id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-white/70">
                    <span className="w-36 shrink-0 text-xs text-text-muted tabular-nums">{new Date(r.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    <span className="w-32 shrink-0 truncate text-sm font-medium text-text-strong">{r.user_name ?? '—'}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${ACTION_CLS[r.action] ?? ''}`}>{ACTION_LABEL[r.action] ?? r.action}</span>
                    <span className="text-sm text-text-muted">{AUDIT_TABLES[r.table_name] ?? r.table_name}</span>
                    <span className="font-mono text-[13px] font-semibold text-ink-800">{r.record_ref}</span>
                    {r.action === 'UPDATE' && <span className="min-w-0 flex-1 truncate text-xs text-text-muted">{r.changed?.map(fieldLabel).join(', ')}</span>}
                    {keys.length > 0 && <ChevronDown size={15} className={`ml-auto text-text-muted transition ${isOpen ? 'rotate-180' : ''}`} />}
                  </button>
                  {isOpen && keys.length > 0 && (
                    <div className="overflow-x-auto px-4 pb-4">
                      <table className="w-full rounded-xl bg-white text-sm ring-1 ring-linen-200">
                        <thead>
                          <tr className="text-left text-xs text-text-muted">
                            <th className="px-3 py-2 font-medium">Field</th>
                            {r.action !== 'INSERT' && <th className="px-3 py-2 font-medium">Old value</th>}
                            {r.action !== 'DELETE' && <th className="px-3 py-2 font-medium">New value</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {keys.map((k) => (
                            <tr key={k} className="border-t border-linen-200 align-top">
                              <td className="px-3 py-2 font-medium whitespace-nowrap text-text-strong">{fieldLabel(k)}</td>
                              {r.action !== 'INSERT' && <td className="px-3 py-2 break-all text-red-700">{nameOr(r.old_values?.[k])}</td>}
                              {r.action !== 'DELETE' && <td className="px-3 py-2 break-all text-emerald-700">{nameOr(r.new_values?.[k])}</td>}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          {more && (
            <div className="border-t border-linen-200 p-3 text-center">
              <button onClick={loadMore} disabled={busyMore} className="btn-ghost">
                {busyMore && <Spinner className="h-4 w-4 border-ink-200 border-t-ink-600" />} Load older entries
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
