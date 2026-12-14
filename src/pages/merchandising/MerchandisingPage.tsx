import { motion } from 'framer-motion'
import { AlertCircle, CalendarClock, ChevronLeft, ChevronRight, Download, Flag, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ProgressBar, RiskBadge } from '../../components/tna/TnaBits'
import Modal from '../../components/ui/Modal'
import { ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { fetchBuyerOptions, formatDate, label, todayISO } from '../../lib/enquiries'
import { orderStatusLabel } from '../../lib/orders'
import { downloadCSV } from '../../lib/reports'
import { supabase } from '../../lib/supabase'
import {
  APPROVAL_STATUSES,
  MILESTONE_CATEGORIES,
  RISK_STATUSES,
  TNA_CHANGED,
  TNA_EDIT_ROLES,
  approvalStatusLabel,
  approvalTypeLabel,
  daysLate,
  daysSince,
  deleteTemplate,
  dueOf,
  fetchApprovals,
  fetchTemplates,
  fetchTnaOrders,
  isOverdueMs,
  nextMilestone,
  progress,
  riskLabel,
  saveTemplate,
  type Milestone,
  type OrderApproval,
  type Template,
  type TemplateItem,
  type TnaOrder,
} from '../../lib/tna'

type Tab = 'board' | 'calendar' | 'approvals' | 'overdue' | 'templates'

export default function MerchandisingPage() {
  const { profile } = useAuth()
  const canEdit = TNA_EDIT_ROLES.includes(profile?.role?.code ?? '')
  const navigate = useNavigate()
  const { toast, show } = useToast()
  const [tab, setTab] = useState<Tab>('board')
  const [orders, setOrders] = useState<TnaOrder[]>([])
  const [aps, setAps] = useState<OrderApproval[]>([])
  const [templates, setTemplates] = useState<Template[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [risk, setRisk] = useState('all')
  const [search, setSearch] = useState('')
  const [mine, setMine] = useState(false)
  const [apFilter, setApFilter] = useState<'open' | 'all'>('open')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [o, a, t] = await Promise.all([fetchTnaOrders(), fetchApprovals(), fetchTemplates()])
      setOrders(o)
      setAps(a)
      setTemplates(t)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    window.addEventListener(TNA_CHANGED, load)
    return () => window.removeEventListener(TNA_CHANGED, load)
  }, [load])

  const live = useMemo(() => orders.filter((o) => !['shipped', 'closed'].includes(o.status)), [orders])
  const counts = useMemo(() => {
    const m: Record<string, number> = {}
    live.forEach((o) => {
      const r = o.tna?.risk_status ?? 'on_track'
      m[r] = (m[r] ?? 0) + 1
    })
    return m
  }, [live])

  const board = useMemo(() => {
    const q = search.trim().toLowerCase()
    return live.filter((o) => {
      if (risk !== 'all' && (o.tna?.risk_status ?? 'on_track') !== risk) return false
      if (mine && o.merchandiser?.id !== profile?.id && o.tna?.backup_merchandiser_id !== profile?.id) return false
      if (!q) return true
      return [o.order_no, o.buyer_po_no ?? '', o.buyer?.legal_name ?? '', o.merchandiser?.full_name ?? ''].some((v) => v.toLowerCase().includes(q))
    })
  }, [live, risk, search, mine, profile?.id])

  const overdueRows = useMemo(
    () =>
      live
        .flatMap((o) => o.milestones.filter(isOverdueMs).map((m) => ({ o, m })))
        .sort((a, b) => daysLate(b.m) - daysLate(a.m)),
    [live],
  )

  const apRows = useMemo(
    () =>
      aps
        .filter((a) => a.order && !['shipped', 'closed'].includes(a.order.status))
        .filter((a) => apFilter === 'all' || a.status !== 'approved')
        .map((a) => ({ a, age: a.status === 'submitted' ? daysSince(a.submitted_date) : null }))
        .sort((x, y) => (y.age ?? -1) - (x.age ?? -1)),
    [aps, apFilter],
  )

  function exportCSV() {
    const stamp = todayISO()
    if (tab === 'approvals')
      return downloadCSV(
        `Approval_Status_${stamp}.csv`,
        ['Order', 'Buyer', 'Merchandiser', 'Type', 'Style', 'Item', 'Round', 'Status', 'Submitted', 'Ageing (days)', 'Decision date', 'Buyer comments'],
        apRows.map(({ a, age }) => [
          a.order?.order_no,
          a.order?.buyer?.legal_name,
          a.order?.merchandiser?.full_name,
          approvalTypeLabel(a.approval_type),
          a.style?.style_no ?? 'All',
          a.item_ref,
          a.round_no,
          approvalStatusLabel(a.status),
          a.submitted_date,
          age,
          a.decision_date,
          a.buyer_comments,
        ]),
      )
    if (tab === 'overdue')
      return downloadCSV(
        `Overdue_Milestone_Report_${stamp}.csv`,
        ['Order', 'Buyer', 'Merchandiser', 'Milestone', 'Critical', 'Owner', 'Planned', 'Revised', 'Days overdue', 'Order risk'],
        overdueRows.map(({ o, m }) => [o.order_no, o.buyer?.legal_name, o.merchandiser?.full_name, m.name, m.is_critical ? 'Yes' : '', m.owner?.full_name, m.planned_date, m.revised_date, daysLate(m), riskLabel(o.tna?.risk_status ?? 'on_track')]),
      )
    // T&A calendar: ek row per milestone
    return downloadCSV(
      `TA_Calendar_${stamp}.csv`,
      ['Order', 'Buyer', 'Buyer PO', 'Ex-factory', 'Risk', 'Milestone', 'Category', 'Critical', 'Owner', 'Planned', 'Revised', 'Revision reason', 'Actual', 'Status'],
      board.flatMap((o) =>
        o.milestones.map((m) => [
          o.order_no,
          o.buyer?.legal_name,
          o.buyer_po_no,
          o.ex_factory_date,
          riskLabel(o.tna?.risk_status ?? 'on_track'),
          m.name,
          label(MILESTONE_CATEGORIES, m.category),
          m.is_critical ? 'Yes' : '',
          m.owner?.full_name,
          m.planned_date,
          m.revised_date,
          m.revised_reason,
          m.actual_date,
          m.is_na ? 'N/A' : m.actual_date ? 'Done' : isOverdueMs(m) ? `${daysLate(m)} days overdue` : 'Open',
        ]),
      ),
    )
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Merchandising & T&A</h2>
          <p className="mt-1 text-sm text-text-muted">
            {live.length} active orders · {counts.delayed ?? 0} delayed · {counts.escalated ?? 0} escalated · {overdueRows.length} overdue milestones ·{' '}
            {aps.filter((a) => a.status === 'submitted').length} approvals with buyer
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="btn-ghost" aria-label="Refresh" title="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          {tab !== 'templates' && tab !== 'calendar' && (
            <button onClick={exportCSV} className="btn-ghost">
              <Download size={16} /> Export CSV
            </button>
          )}
        </div>
      </div>

      <div className="flex gap-1 overflow-x-auto border-b border-linen-200">
        {(
          [
            ['board', 'Order T&A'],
            ['calendar', 'T&A Calendar'],
            ['approvals', 'Approval Status'],
            ['overdue', `Overdue Milestones (${overdueRows.length})`],
            ['templates', 'Templates'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`relative shrink-0 px-3 py-2.5 text-sm font-medium ${tab === k ? 'text-ink-800' : 'text-text-muted hover:text-ink-700'}`}>
            {l}
            {tab === k && <motion.span layoutId="mer-tab" className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-ink-600" />}
          </button>
        ))}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={17} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-20 animate-pulse rounded-2xl bg-linen-200/60" />
          ))}
        </div>
      ) : tab === 'board' ? (
        <>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
              {[{ value: 'all', label: 'All', n: live.length }, ...RISK_STATUSES.map((r) => ({ value: r.value, label: r.label, n: counts[r.value] ?? 0 }))].map((s) => (
                <button
                  key={s.value}
                  onClick={() => setRisk(s.value)}
                  className={`relative flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
                    risk === s.value ? 'text-white' : 'bg-white text-text-strong ring-1 ring-linen-300 hover:ring-ink-200'
                  }`}
                >
                  {risk === s.value && <motion.span layoutId="mer-chip" className="absolute inset-0 rounded-full bg-ink-700" />}
                  <span className="relative">{s.label}</span>
                  <span className={`relative text-xs ${risk === s.value ? 'text-ink-100' : 'text-text-muted'}`}>{s.n}</span>
                </button>
              ))}
              <label className="flex shrink-0 items-center gap-2 rounded-full bg-white px-3.5 py-1.5 text-sm ring-1 ring-linen-300">
                <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> My orders
              </label>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-linen-300 bg-white px-3 lg:ml-auto lg:w-80">
              <Search size={16} className="text-text-muted" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Order, PO, buyer, merchandiser…" className="w-full bg-transparent py-2 text-sm outline-none" />
            </div>
          </div>
          {board.length === 0 ? (
            <div className="rounded-2xl bg-linen-50 px-6 py-16 text-center ring-1 ring-linen-200">
              <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-ink-50 text-ink-600">
                <CalendarClock size={22} />
              </div>
              <p className="mt-3 text-sm text-text-muted">{live.length === 0 ? 'No confirmed orders yet. T&A starts automatically when an order is confirmed.' : 'No orders match this filter.'}</p>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {board.map((o, i) => {
                const next = nextMilestone(o.milestones)
                const od = o.milestones.filter(isOverdueMs)
                const pct = progress(o.milestones)
                return (
                  <motion.button
                    key={o.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(i, 12) * 0.03 }}
                    onClick={() => navigate(`/merchandising/orders/${o.id}`)}
                    className="rounded-2xl bg-linen-50 p-4 text-left ring-1 ring-linen-200 transition hover:bg-white hover:ring-ink-200"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-mono text-[13px] font-semibold text-ink-800">{o.order_no}</p>
                        <p className="truncate text-sm font-medium text-text-strong">{o.buyer?.legal_name}</p>
                        <p className="text-xs text-text-muted">
                          PO {o.buyer_po_no ?? '—'} · {orderStatusLabel(o.status)} · {o.merchandiser?.full_name ?? 'no merchandiser'}
                        </p>
                      </div>
                      <div className="text-right">
                        <RiskBadge risk={o.tna?.risk_status} />
                        <p className="mt-1 text-xs text-text-muted">Ex-factory {formatDate(o.ex_factory_date)}</p>
                      </div>
                    </div>
                    {o.milestones.length === 0 ? (
                      <p className="mt-3 rounded-lg bg-marigold-100 px-3 py-2 text-xs font-medium text-marigold-600">No T&A yet — open to create it</p>
                    ) : (
                      <>
                        <div className="mt-3 flex items-center gap-3">
                          <ProgressBar value={pct} risk={o.tna?.risk_status} />
                          <span className="text-xs font-semibold tabular-nums">{pct}%</span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                          {next && (
                            <span className="text-text-strong">
                              Next: <b>{next.name}</b> · {formatDate(dueOf(next))}
                            </span>
                          )}
                          {od.length > 0 && <span className="font-semibold text-red-700">{od.length} overdue</span>}
                        </div>
                      </>
                    )}
                  </motion.button>
                )
              })}
            </div>
          )}
        </>
      ) : tab === 'calendar' ? (
        <MonthCalendar orders={live} />
      ) : tab === 'approvals' ? (
        <section className="rounded-2xl bg-linen-50 ring-1 ring-linen-200">
          <div className="flex flex-wrap items-center gap-2 border-b border-linen-200 p-4">
            {(['open', 'all'] as const).map((k) => (
              <button key={k} onClick={() => setApFilter(k)} className={`rounded-full px-3.5 py-1.5 text-sm font-medium ${apFilter === k ? 'bg-ink-700 text-white' : 'bg-white ring-1 ring-linen-300'}`}>
                {k === 'open' ? 'Pending' : 'All'}
              </button>
            ))}
            <p className="ml-auto text-xs text-text-muted">Ageing = days since submitted to buyer. 7+ days sends a reminder to merchandiser, backup and Director.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr className="text-left text-xs tracking-wide text-text-muted uppercase">
                  <th className="px-4 py-3 font-medium">Order</th>
                  <th className="px-4 py-3 font-medium">Approval</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Submitted</th>
                  <th className="px-4 py-3 text-right font-medium">Ageing</th>
                  <th className="px-4 py-3 font-medium">Comments</th>
                </tr>
              </thead>
              <tbody>
                {apRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-text-muted">
                      Nothing pending.
                    </td>
                  </tr>
                ) : (
                  apRows.map(({ a, age }) => {
                    const st = APPROVAL_STATUSES.find((x) => x.value === a.status)
                    return (
                      <tr key={a.id} onClick={() => navigate(`/merchandising/orders/${a.order_id}`)} className="cursor-pointer border-t border-linen-200 hover:bg-white/70">
                        <td className="px-4 py-3">
                          <p className="font-mono text-[13px] font-semibold text-ink-800">{a.order?.order_no}</p>
                          <p className="text-xs text-text-muted">{a.order?.buyer?.legal_name}</p>
                        </td>
                        <td className="max-w-[240px] px-4 py-3">
                          <p className="font-medium text-text-strong">
                            {approvalTypeLabel(a.approval_type)} {a.round_no > 1 && <span className="text-xs text-text-muted">· round {a.round_no}</span>}
                          </p>
                          <p className="truncate text-xs text-text-muted">
                            {a.style?.style_no ?? 'All styles'}
                            {a.item_ref && ` · ${a.item_ref}`}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${st?.cls}`}>{st?.label}</span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-text-muted">{formatDate(a.submitted_date)}</td>
                        <td className={`px-4 py-3 text-right font-semibold tabular-nums ${age != null && age >= 7 ? 'text-red-700' : ''}`}>{age != null ? `${age}d` : '—'}</td>
                        <td className="max-w-[240px] truncate px-4 py-3 text-text-muted">{a.buyer_comments ?? '—'}</td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : tab === 'overdue' ? (
        <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="text-left text-xs tracking-wide text-text-muted uppercase">
                <th className="px-4 py-3 font-medium">Order</th>
                <th className="px-4 py-3 font-medium">Milestone</th>
                <th className="px-4 py-3 font-medium">Owner</th>
                <th className="px-4 py-3 font-medium">Due</th>
                <th className="px-4 py-3 text-right font-medium">Days overdue</th>
                <th className="px-4 py-3 font-medium">Order risk</th>
              </tr>
            </thead>
            <tbody>
              {overdueRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-text-muted">
                    No overdue milestones. 🎉
                  </td>
                </tr>
              ) : (
                overdueRows.map(({ o, m }) => (
                  <tr key={m.id} onClick={() => navigate(`/merchandising/orders/${o.id}`)} className="cursor-pointer border-t border-linen-200 hover:bg-white/70">
                    <td className="px-4 py-3">
                      <p className="font-mono text-[13px] font-semibold text-ink-800">{o.order_no}</p>
                      <p className="text-xs text-text-muted">{o.buyer?.legal_name}</p>
                    </td>
                    <td className="px-4 py-3 font-medium text-text-strong">
                      {m.is_critical && <Flag size={12} className="mr-1 inline text-red-600" />}
                      {m.name}
                    </td>
                    <td className="px-4 py-3 text-text-strong">{m.owner?.full_name ?? '—'}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-text-muted">{formatDate(dueOf(m))}</td>
                    <td className="px-4 py-3 text-right font-semibold text-red-700 tabular-nums">{daysLate(m)}</td>
                    <td className="px-4 py-3">
                      <RiskBadge risk={o.tna?.risk_status} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>
      ) : (
        <TemplatesTab templates={templates} canEdit={canEdit} onSaved={(m) => (show('success', m), load())} onError={(m) => show('error', m)} />
      )}
      <Toast toast={toast} />
    </div>
  )
}

/* ---------------- Month calendar (all orders' milestones) ---------------- */

function MonthCalendar({ orders }: { orders: TnaOrder[] }) {
  const navigate = useNavigate()
  const [month, setMonth] = useState(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const items = useMemo(() => {
    const m: Record<string, { o: TnaOrder; ms: Milestone }[]> = {}
    orders.forEach((o) =>
      o.milestones.forEach((ms) => {
        if (ms.is_na) return
        const d = ms.actual_date ?? dueOf(ms)
        if (!d) return
        ;(m[d] ??= []).push({ o, ms })
      }),
    )
    return m
  }, [orders])

  const start = new Date(month)
  start.setDate(1 - ((month.getDay() + 6) % 7)) // Monday start
  const days = Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const today = todayISO()

  return (
    <section className="rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
      <div className="mb-3 flex items-center gap-2">
        <button onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} className="btn-ghost !px-2" aria-label="Previous month">
          <ChevronLeft size={16} />
        </button>
        <p className="w-40 text-center font-display text-lg font-semibold text-ink-900">{month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</p>
        <button onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} className="btn-ghost !px-2" aria-label="Next month">
          <ChevronRight size={16} />
        </button>
        <div className="ml-auto hidden flex-wrap gap-3 text-xs text-text-muted sm:flex">
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> Done
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-red-500" /> Overdue
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-ink-500" /> Planned
          </span>
        </div>
      </div>
      <div className="overflow-x-auto">
        <div className="grid min-w-[760px] grid-cols-7 gap-px overflow-hidden rounded-xl bg-linen-200 ring-1 ring-linen-200">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <div key={d} className="bg-linen-100 px-2 py-1.5 text-xs font-semibold text-text-muted">
              {d}
            </div>
          ))}
          {days.map((d) => {
            const k = iso(d)
            const list = items[k] ?? []
            const inMonth = d.getMonth() === month.getMonth()
            return (
              <div key={k} className={`min-h-[104px] bg-white p-1.5 ${inMonth ? '' : 'opacity-40'}`}>
                <p className={`mb-1 text-xs font-semibold ${k === today ? 'inline-grid h-5 w-5 place-items-center rounded-full bg-ink-700 text-white' : 'text-text-muted'}`}>{d.getDate()}</p>
                <div className="space-y-0.5">
                  {list.slice(0, 4).map(({ o, ms }) => {
                    const cls = ms.actual_date ? 'bg-emerald-50 text-emerald-800' : isOverdueMs(ms) ? 'bg-red-50 text-red-800' : 'bg-ink-50 text-ink-800'
                    return (
                      <button key={ms.id} onClick={() => navigate(`/merchandising/orders/${o.id}`)} title={`${o.order_no} · ${ms.name}`} className={`block w-full truncate rounded px-1.5 py-0.5 text-left text-[11px] ${cls}`}>
                        {ms.is_critical && '⚑ '}
                        <b>{o.order_no.slice(-4)}</b> {ms.name}
                      </button>
                    )
                  })}
                  {list.length > 4 && <p className="px-1.5 text-[11px] text-text-muted">+{list.length - 4} more</p>}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

/* ---------------- Templates (configurable, buyer-specific) ---------------- */

const OWNER_ROLES = [
  ['merchandiser', 'Merchandiser'],
  ['purchase_manager', 'Purchase Manager'],
  ['store_manager', 'Store Manager'],
  ['ppc_manager', 'PPC Manager'],
  ['cutting_supervisor', 'Cutting Supervisor'],
  ['production_manager', 'Production Manager'],
  ['qc_manager', 'QC Manager'],
  ['packing_team', 'Packing Team'],
  ['export_manager', 'Export Manager'],
] as const

function TemplatesTab({ templates, canEdit, onSaved, onError }: { templates: Template[]; canEdit: boolean; onSaved: (m: string) => void; onError: (m: string) => void }) {
  const [edit, setEdit] = useState<Template | 'new' | null>(null)
  async function remove(t: Template) {
    if (!confirm(`Delete template "${t.name}"? Existing order T&As are not affected.`)) return
    try {
      await deleteTemplate(t.id)
      onSaved('Template deleted')
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Could not delete')
    }
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-text-muted">A buyer-specific template is used automatically for that buyer’s orders; otherwise the default.</p>
        {canEdit && (
          <button onClick={() => setEdit('new')} className="btn-primary">
            <Plus size={16} /> New template
          </button>
        )}
      </div>
      {templates.map((t) => (
        <div key={t.id} className="rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold text-text-strong">{t.name}</p>
            {t.is_default && <span className="rounded-full bg-ink-700 px-2 py-0.5 text-xs font-semibold text-white">Default</span>}
            {t.buyer && <span className="rounded-full bg-marigold-100 px-2 py-0.5 text-xs font-semibold text-marigold-600">{t.buyer.legal_name}</span>}
            {!t.is_active && <span className="rounded-full bg-linen-200 px-2 py-0.5 text-xs text-text-muted">Inactive</span>}
            <span className="text-xs text-text-muted">{t.items.length} milestones</span>
            {canEdit && (
              <div className="ml-auto flex gap-2">
                <button onClick={() => setEdit(t)} className="btn-ghost !py-1.5 text-sm">
                  Edit
                </button>
                {!t.is_default && (
                  <button onClick={() => remove(t)} className="btn-ghost !py-1.5 text-sm !text-red-600">
                    Delete
                  </button>
                )}
              </div>
            )}
          </div>
          <ol className="mt-3 flex flex-wrap gap-1.5">
            {t.items.map((it) => (
              <li key={it.sort_order} className={`rounded-lg px-2 py-1 text-xs ${it.is_critical ? 'bg-red-50 text-red-800' : 'bg-white text-text-strong ring-1 ring-linen-200'}`}>
                {it.sort_order}. {it.name}{' '}
                <span className="text-text-muted">
                  ({it.anchor === 'confirmation' ? 'conf' : 'ex-f'} {it.offset_days >= 0 ? '+' : ''}
                  {it.offset_days}d)
                </span>
              </li>
            ))}
          </ol>
        </div>
      ))}
      <TemplateModal value={edit} onClose={() => setEdit(null)} onSaved={(m) => (setEdit(null), onSaved(m))} />
    </div>
  )
}

function TemplateModal({ value, onClose, onSaved }: { value: Template | 'new' | null; onClose: () => void; onSaved: (m: string) => void }) {
  const t = value && value !== 'new' ? value : null
  const [name, setName] = useState('')
  const [buyer, setBuyer] = useState('')
  const [active, setActive] = useState(true)
  const [items, setItems] = useState<(TemplateItem & { _k: string })[]>([])
  const [buyers, setBuyers] = useState<{ id: string; legal_name: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!value) return
    setError(null)
    setBusy(false)
    fetchBuyerOptions()
      .then(setBuyers)
      .catch(() => undefined)
    if (t) {
      setName(t.name)
      setBuyer(t.buyer_id ?? '')
      setActive(t.is_active)
      setItems(t.items.map((i) => ({ ...i, _k: crypto.randomUUID() })))
    } else {
      // naya template: default template se copy
      supabase
        .from('tna_template_items')
        .select('*, tpl:tna_templates!inner(is_default)')
        .eq('tpl.is_default', true)
        .order('sort_order')
        .then(({ data }) => setItems(((data ?? []) as TemplateItem[]).map((i) => ({ ...i, id: undefined, _k: crypto.randomUUID() }))))
      setName('')
      setBuyer('')
      setActive(true)
    }
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps

  const setItem = (k: string, patch: Partial<TemplateItem>) => setItems((x) => x.map((i) => (i._k === k ? { ...i, ...patch } : i)))

  async function save() {
    setError(null)
    if (!name.trim()) return setError('Enter the template name')
    if (!items.length) return setError('Add at least one milestone')
    if (items.some((i) => !i.name.trim())) return setError('Every milestone needs a name')
    setBusy(true)
    try {
      // depends_on_sort ko naye order ke hisaab se map karo
      const oldToNew: Record<number, number> = {}
      items.forEach((i, idx) => (oldToNew[i.sort_order] = idx + 1))
      await saveTemplate(
        { id: t?.id, name, buyer_id: buyer || null, is_active: active },
        items.map((i) => ({ ...i, depends_on_sort: i.depends_on_sort != null ? (oldToNew[i.depends_on_sort] ?? null) : null })),
      )
      onSaved(t ? 'Template saved' : 'Template created')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
      setBusy(false)
    }
  }

  return (
    <Modal
      open={!!value}
      onClose={() => !busy && onClose()}
      title={t ? 'Edit T&A template' : 'New T&A template'}
      subtitle="Dates: days after order confirmation (+) or before ex-factory (−)"
      size="lg"
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button onClick={save} disabled={busy} className="btn-primary">
            {busy && <Spinner />} Save template
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Template name" required>
            <input value={name} onChange={(e) => setName(e.target.value)} className="input" placeholder="e.g. ABC Fashion — knits" />
          </Field>
          <Field label="Buyer" hint="Empty = all buyers">
            <select value={buyer} onChange={(e) => setBuyer(e.target.value)} className="input-select w-full" disabled={!!t?.is_default}>
              <option value="">All buyers</option>
              {buyers.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.legal_name}
                </option>
              ))}
            </select>
          </Field>
          <label className="flex items-end gap-2 pb-3 text-sm">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} disabled={!!t?.is_default} /> Active
          </label>
        </div>
        <div className="overflow-x-auto rounded-xl ring-1 ring-linen-200">
          <table className="w-full min-w-[820px] bg-white text-sm">
            <thead>
              <tr className="bg-linen-100 text-left text-xs text-text-muted">
                <th className="px-2 py-2">#</th>
                <th className="px-2 py-2">Milestone</th>
                <th className="px-2 py-2">From</th>
                <th className="px-2 py-2">Days</th>
                <th className="px-2 py-2">After</th>
                <th className="px-2 py-2">Owner</th>
                <th className="px-2 py-2">Critical</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((it, idx) => (
                <tr key={it._k} className="border-t border-linen-200">
                  <td className="px-2 py-1.5 text-xs text-text-muted">{idx + 1}</td>
                  <td className="px-2 py-1.5">
                    <input value={it.name} onChange={(e) => setItem(it._k, { name: e.target.value })} className="input !py-1.5 text-sm" />
                  </td>
                  <td className="px-2 py-1.5">
                    <select value={it.anchor} onChange={(e) => setItem(it._k, { anchor: e.target.value as TemplateItem['anchor'] })} className="input-select !py-1.5 text-sm">
                      <option value="confirmation">Confirmation</option>
                      <option value="ex_factory">Ex-factory</option>
                    </select>
                  </td>
                  <td className="w-20 px-2 py-1.5">
                    <input type="number" value={it.offset_days} onChange={(e) => setItem(it._k, { offset_days: Number(e.target.value) })} className="input !px-2 !py-1.5 text-sm" />
                  </td>
                  <td className="px-2 py-1.5">
                    <select
                      value={it.depends_on_sort ?? ''}
                      onChange={(e) => setItem(it._k, { depends_on_sort: e.target.value ? Number(e.target.value) : null })}
                      className="input-select !py-1.5 text-sm"
                    >
                      <option value="">—</option>
                      {items
                        .filter((x) => x._k !== it._k)
                        .map((x) => (
                          <option key={x._k} value={x.sort_order}>
                            {x.name || '(unnamed)'}
                          </option>
                        ))}
                    </select>
                  </td>
                  <td className="px-2 py-1.5">
                    <select value={it.owner_role ?? ''} onChange={(e) => setItem(it._k, { owner_role: e.target.value || null })} className="input-select !py-1.5 text-sm">
                      <option value="">—</option>
                      {OWNER_ROLES.map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-1.5 text-center">
                    <input type="checkbox" checked={it.is_critical} onChange={(e) => setItem(it._k, { is_critical: e.target.checked })} />
                  </td>
                  <td className="px-1">
                    <button type="button" onClick={() => setItems((x) => x.filter((i) => i._k !== it._k))} className="p-1.5 text-red-600" aria-label="Remove">
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button
          type="button"
          onClick={() =>
            setItems((x) => [
              ...x,
              { _k: crypto.randomUUID(), sort_order: Math.max(0, ...x.map((i) => i.sort_order)) + 1, code: null, name: '', category: 'other', anchor: 'ex_factory', offset_days: -10, depends_on_sort: null, is_critical: false, owner_role: null },
            ])
          }
          className="btn-ghost !py-2 text-sm"
        >
          <Plus size={15} /> Add milestone
        </button>
        <ErrorBox text={error} />
        <p className="text-xs text-text-muted">Tip: built-in milestones (approvals, PP meeting, PP approval) keep their automation links even after renaming.</p>
      </div>
    </Modal>
  )
}
