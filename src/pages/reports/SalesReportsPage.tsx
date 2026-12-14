import { motion } from 'framer-motion'
import { AlertCircle, Download, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { PRIORITIES, SOURCES, STATUSES, formatDate, label, todayISO } from '../../lib/enquiries'
import { dueState } from '../../lib/followups'
import {
  OPEN_STATUSES,
  conversion,
  daysBetween,
  downloadCSV,
  fetchSalesData,
  fmtCcyMap,
  inRange,
  rangeFor,
  sumByCurrency,
  type RangeKey,
} from '../../lib/reports'

type Data = Awaited<ReturnType<typeof fetchSalesData>>
type Tab = 'summary' | 'register' | 'followups' | 'conversion' | 'ageing' | 'salesperson'

const TABS: { key: Tab; label: string }[] = [
  { key: 'summary', label: 'Summary' },
  { key: 'register', label: 'Enquiry Register' },
  { key: 'followups', label: 'Follow-up Report' },
  { key: 'conversion', label: 'Conversion & Lost' },
  { key: 'ageing', label: 'Enquiry Ageing' },
  { key: 'salesperson', label: 'Salesperson Performance' },
]

const RANGES: { key: RangeKey; label: string }[] = [
  { key: 'this_month', label: 'This month' },
  { key: 'last_3_months', label: 'Last 3 months' },
  { key: 'this_year', label: 'This year' },
  { key: 'all', label: 'All time' },
  { key: 'custom', label: 'Custom' },
]

const pct = (n: number | null) => (n == null ? '—' : `${n.toFixed(1)}%`)
const SENT_Q = ['sent', 'accepted', 'rejected']

export default function SalesReportsPage() {
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('summary')
  const [rangeKey, setRangeKey] = useState<RangeKey>('this_year')
  const [custom, setCustom] = useState({ from: '', to: todayISO() })

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setData(await fetchSalesData())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load reports')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const range = useMemo(() => rangeFor(rangeKey, custom), [rangeKey, custom])
  const rangeLabel =
    rangeKey === 'all'
      ? 'All time'
      : `${range.from ? formatDate(range.from) : '…'} – ${range.to ? formatDate(range.to) : '…'}`

  /* ---------- Derived data ---------- */
  const d = useMemo(() => {
    if (!data) return null
    const enq = data.enquiries.filter((e) => inRange(e.enquiry_date, range))
    const fu = data.followups.filter((f) => inRange(f.due_date, range))
    const qt = data.quotations.filter((q) => inRange(q.quote_date, range))
    const won = enq.filter((e) => e.status === 'won')
    const lost = enq.filter((e) => e.status === 'lost')
    const open = enq.filter((e) => OPEN_STATUSES.includes(e.status))
    const sentQ = qt.filter((q) => SENT_Q.includes(q.status))
    const acceptedQ = qt.filter((q) => q.status === 'accepted')

    // last status change per enquiry (ageing in current stage)
    const lastChange = new Map<string, string>()
    data.history.forEach((h) => lastChange.set(h.enquiry_id, h.changed_at))

    return { enq, fu, qt, won, lost, open, sentQ, acceptedQ, lastChange }
  }, [data, range])

  function exportTab() {
    if (!d || !data) return
    const stamp = todayISO()
    if (tab === 'register' || tab === 'summary')
      return downloadCSV(
        `Enquiry_Register_${stamp}.csv`,
        ['Enquiry No', 'Date', 'Buyer', 'Country', 'Source', 'Priority', 'Category', 'Garment', 'Qty', 'Currency', 'Target price', 'Delivery date', 'Owner', 'Status', 'Lost reason'],
        d.enq.map((e) => [
          e.enquiry_no,
          e.enquiry_date,
          e.buyer?.legal_name,
          e.buyer?.country,
          label(SOURCES, e.source),
          label(PRIORITIES, e.priority),
          e.product_category,
          e.garment_type,
          e.expected_qty,
          e.currency,
          e.target_price,
          e.required_delivery_date,
          e.owner?.full_name,
          label(STATUSES, e.status),
          e.lost_reason,
        ]),
      )
    if (tab === 'followups')
      return downloadCSV(
        `Follow-up_Report_${stamp}.csv`,
        ['Due date', 'Task', 'Enquiry', 'Buyer', 'Assigned to', 'Status', 'Done on', 'On time'],
        d.fu.map((f) => [
          f.due_date,
          f.title,
          f.enquiry?.enquiry_no,
          f.enquiry?.buyer?.legal_name,
          f.assignee?.full_name,
          f.status === 'done' ? 'Done' : dueState(f.due_date) === 'overdue' ? 'Overdue' : 'Pending',
          f.done_at?.slice(0, 10),
          f.status === 'done' ? (f.done_at!.slice(0, 10) <= f.due_date ? 'Yes' : 'No') : '',
        ]),
      )
    if (tab === 'conversion')
      return downloadCSV(
        `Lost_Enquiry_Report_${stamp}.csv`,
        ['Enquiry No', 'Date', 'Buyer', 'Source', 'Owner', 'Status', 'Lost reason'],
        [...d.won, ...d.lost].map((e) => [e.enquiry_no, e.enquiry_date, e.buyer?.legal_name, label(SOURCES, e.source), e.owner?.full_name, label(STATUSES, e.status), e.lost_reason]),
      )
    if (tab === 'ageing') {
      const open = data.enquiries.filter((e) => OPEN_STATUSES.includes(e.status))
      return downloadCSV(
        `Enquiry_Ageing_${stamp}.csv`,
        ['Enquiry No', 'Date', 'Buyer', 'Stage', 'Age (days)', 'Days in stage', 'Owner'],
        open.map((e) => [
          e.enquiry_no,
          e.enquiry_date,
          e.buyer?.legal_name,
          label(STATUSES, e.status),
          daysBetween(e.enquiry_date),
          daysBetween(d.lastChange.get(e.id) ?? e.enquiry_date),
          e.owner?.full_name,
        ]),
      )
    }
    if (tab === 'salesperson')
      return downloadCSV(
        `Salesperson_Performance_${stamp}.csv`,
        ['Salesperson', 'Enquiries', 'Open', 'Won', 'Lost', 'Conversion %', 'Quotations sent', 'Quoted value', 'Follow-ups done', 'Follow-ups overdue'],
        salespeople(data, d).map((s) => [s.name, s.enquiries, s.open, s.won, s.lost, s.conv?.toFixed(1), s.quotesSent, fmtCcyMap(s.quotedValue), s.fuDone, s.fuOverdue]),
      )
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Sales Reports</h2>
          <p className="mt-1 text-sm text-text-muted">{rangeLabel}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap rounded-xl bg-linen-200/60 p-1">
            {RANGES.map((r) => (
              <button
                key={r.key}
                onClick={() => setRangeKey(r.key)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${rangeKey === r.key ? 'bg-white text-ink-800 shadow-sm' : 'text-text-muted'}`}
              >
                {r.label}
              </button>
            ))}
          </div>
          {rangeKey === 'custom' && (
            <div className="flex items-center gap-2">
              <input type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="input !w-40 !py-2" />
              <span className="text-text-muted">–</span>
              <input type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="input !w-40 !py-2" />
            </div>
          )}
          <button onClick={load} className="btn-ghost" aria-label="Refresh" title="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          <button onClick={exportTab} disabled={!d} className="btn-ghost">
            <Download size={16} /> Export CSV
          </button>
        </div>
      </div>

      <div className="-mx-4 flex gap-1 overflow-x-auto border-b border-linen-200 px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`relative shrink-0 px-3 py-2.5 text-sm font-medium transition ${tab === t.key ? 'text-ink-800' : 'text-text-muted hover:text-ink-700'}`}
          >
            {t.label}
            {tab === t.key && <motion.span layoutId="rep-tab" className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-ink-600" />}
          </button>
        ))}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={17} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {loading || !d || !data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-linen-200/60" />
          ))}
        </div>
      ) : (
        <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="space-y-6">
          {tab === 'summary' && <Summary d={d} />}
          {tab === 'register' && <Register d={d} />}
          {tab === 'followups' && <FollowupReport d={d} />}
          {tab === 'conversion' && <ConversionReport d={d} />}
          {tab === 'ageing' && <Ageing data={data} d={d} />}
          {tab === 'salesperson' && <Salesperson data={data} d={d} />}
        </motion.div>
      )}
    </div>
  )
}

type D = {
  enq: Data['enquiries']
  fu: Data['followups']
  qt: Data['quotations']
  won: Data['enquiries']
  lost: Data['enquiries']
  open: Data['enquiries']
  sentQ: Data['quotations']
  acceptedQ: Data['quotations']
  lastChange: Map<string, string>
}

/* ================= UI bits ================= */

function Kpi({ label, value, sub, tone = 'text-ink-900' }: { label: string; value: ReactNode; sub?: ReactNode; tone?: string }) {
  return (
    <div className="rounded-2xl bg-linen-50 p-5 ring-1 ring-linen-200">
      <p className="text-sm text-text-muted">{label}</p>
      <p className={`mt-2 font-display text-3xl font-semibold ${tone}`}>{value}</p>
      {sub && <p className="mt-1 text-xs text-text-muted">{sub}</p>}
    </div>
  )
}

function Panel({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl bg-linen-50 p-5 ring-1 ring-linen-200 sm:p-6">
      <h3 className="text-xs font-semibold tracking-[0.14em] text-marigold-600 uppercase">{title}</h3>
      {subtitle && <p className="mt-1 text-sm text-text-muted">{subtitle}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

function Bars({ rows, color = 'bg-ink-500', suffix = '' }: { rows: { label: string; value: number; hint?: string }[]; color?: string; suffix?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  if (!rows.length) return <p className="text-sm text-text-muted">No data in this period.</p>
  return (
    <ul className="space-y-2.5">
      {rows.map((r, i) => (
        <li key={r.label} className="grid grid-cols-[minmax(90px,180px)_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate text-text-strong" title={r.label}>
            {r.label}
          </span>
          <span className="h-2.5 overflow-hidden rounded-full bg-linen-200">
            <motion.span
              initial={{ width: 0 }}
              animate={{ width: `${(r.value / max) * 100}%` }}
              transition={{ duration: 0.6, delay: i * 0.04, ease: [0.22, 1, 0.36, 1] }}
              className={`block h-full rounded-full ${color}`}
            />
          </span>
          <span className="min-w-10 text-right font-medium tabular-nums">
            {r.value}
            {suffix}
            {r.hint && <span className="ml-1 text-xs font-normal text-text-muted">{r.hint}</span>}
          </span>
        </li>
      ))}
    </ul>
  )
}

function Table({ head, rows, empty = 'No data in this period.' }: { head: string[]; rows: ReactNode[][]; empty?: string }) {
  if (!rows.length) return <p className="text-sm text-text-muted">{empty}</p>
  return (
    <div className="-mx-5 overflow-x-auto sm:-mx-6">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs tracking-wide text-text-muted uppercase">
            {head.map((h, i) => (
              <th key={h} className={`px-5 py-2.5 font-medium whitespace-nowrap sm:px-6 ${i > 0 && /^(#|Qty|Age|Days|Won|Lost|Open|Done|Overdue|Pending|Enquiries|Assigned|Conversion|On time|Quotations)/.test(h) ? 'text-right' : ''}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-linen-200">
              {r.map((c, j) => (
                <td key={j} className={`px-5 py-2.5 sm:px-6 ${j > 0 && typeof c === 'number' ? 'text-right tabular-nums' : ''}`}>
                  {c ?? '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const EnqLink = ({ id, no }: { id: string; no: string }) => (
  <Link to={`/enquiries/${id}`} className="font-mono text-[13px] font-semibold text-ink-700 hover:underline">
    {no}
  </Link>
)

/* ================= Summary ================= */

function Summary({ d }: { d: D }) {
  const conv = conversion(d.won.length, d.lost.length)
  const byStatus = STATUSES.map((s) => ({ label: s.label, value: d.enq.filter((e) => e.status === s.value).length })).filter((r) => r.value > 0)
  const bySource = SOURCES.map((s) => ({ label: s.label, value: d.enq.filter((e) => e.source === s.value).length }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value)
  const months = new Map<string, number>()
  d.enq.forEach((e) => {
    const k = e.enquiry_date.slice(0, 7)
    months.set(k, (months.get(k) ?? 0) + 1)
  })
  const byMonth = [...months.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-12)
    .map(([k, v]) => ({ label: new Date(k + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }), value: v }))

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Enquiries" value={d.enq.length} sub={`${d.open.length} open`} />
        <Kpi label="Won" value={d.won.length} tone="text-emerald-700" sub={`${d.lost.length} lost`} />
        <Kpi label="Conversion ratio" value={pct(conv)} tone="text-ink-700" sub="Won ÷ (Won + Lost)" />
        <Kpi
          label="Quotation value (sent)"
          value={<span className="text-xl sm:text-2xl">{fmtCcyMap(sumByCurrency(d.sentQ, (q) => q.currency, (q) => q.total_value))}</span>}
          sub={`Accepted: ${fmtCcyMap(sumByCurrency(d.acceptedQ, (q) => q.currency, (q) => q.total_value))}`}
        />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Pipeline by status">
          <Bars rows={byStatus} />
        </Panel>
        <Panel title="Enquiries by channel">
          <Bars rows={bySource} color="bg-marigold-400" />
        </Panel>
      </div>
      <Panel title="Enquiries per month">
        <Bars rows={byMonth} color="bg-violet-500" />
      </Panel>
    </>
  )
}

/* ================= Enquiry register ================= */

function Register({ d }: { d: D }) {
  return (
    <Panel title={`Enquiry Register (${d.enq.length})`} subtitle="All enquiries in the selected period. Use Export CSV for Excel.">
      <Table
        head={['Enquiry', 'Date', 'Buyer', 'Channel', 'Garment', 'Qty', 'Target', 'Owner', 'Status']}
        rows={d.enq.map((e) => [
          <EnqLink id={e.id} no={e.enquiry_no} />,
          formatDate(e.enquiry_date),
          e.buyer?.legal_name,
          label(SOURCES, e.source),
          e.garment_type,
          e.expected_qty ?? null,
          e.target_price != null ? `${e.currency} ${e.target_price.toFixed(2)}` : null,
          e.owner?.full_name,
          label(STATUSES, e.status),
        ])}
      />
    </Panel>
  )
}

/* ================= Follow-up report ================= */

function FollowupReport({ d }: { d: D }) {
  const done = d.fu.filter((f) => f.status === 'done')
  const onTime = done.filter((f) => f.done_at && f.done_at.slice(0, 10) <= f.due_date)
  const overdue = d.fu.filter((f) => f.status === 'open' && dueState(f.due_date) === 'overdue')
  const pending = d.fu.filter((f) => f.status === 'open' && dueState(f.due_date) !== 'overdue')

  const people = new Map<string, { name: string; total: number; done: number; onTime: number; pending: number; overdue: number }>()
  d.fu.forEach((f) => {
    const p = people.get(f.assigned_to) ?? { name: f.assignee?.full_name ?? '—', total: 0, done: 0, onTime: 0, pending: 0, overdue: 0 }
    p.total++
    if (f.status === 'done') {
      p.done++
      if (f.done_at && f.done_at.slice(0, 10) <= f.due_date) p.onTime++
    } else if (dueState(f.due_date) === 'overdue') p.overdue++
    else p.pending++
    people.set(f.assigned_to, p)
  })

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Follow-ups due in period" value={d.fu.length} />
        <Kpi label="Done" value={done.length} tone="text-emerald-700" sub={`${pct(done.length ? (onTime.length / done.length) * 100 : null)} on time`} />
        <Kpi label="Pending" value={pending.length} tone="text-ink-700" />
        <Kpi label="Overdue" value={overdue.length} tone="text-red-600" />
      </div>
      <Panel title="By salesperson">
        <Table
          head={['Salesperson', 'Assigned', 'Done', 'On time', 'Pending', 'Overdue']}
          rows={[...people.values()].sort((a, b) => b.total - a.total).map((p) => [p.name, p.total, p.done, p.onTime, p.pending, p.overdue])}
        />
      </Panel>
      <Panel title={`Overdue follow-ups (${overdue.length})`}>
        <Table
          head={['Due', 'Task', 'Enquiry', 'Buyer', 'Assigned to']}
          empty="No overdue follow-ups. 🎉"
          rows={overdue
            .sort((a, b) => a.due_date.localeCompare(b.due_date))
            .map((f) => [
              <span className="text-red-700">{formatDate(f.due_date)}</span>,
              f.title,
              f.enquiry ? <EnqLink id={f.enquiry_id} no={f.enquiry.enquiry_no} /> : null,
              f.enquiry?.buyer?.legal_name,
              f.assignee?.full_name,
            ])}
        />
      </Panel>
    </>
  )
}

/* ================= Conversion & lost ================= */

function ConversionReport({ d }: { d: D }) {
  const reasons = new Map<string, number>()
  d.lost.forEach((e) => {
    const k = (e.lost_reason ?? 'Not specified').trim().replace(/\s+/g, ' ')
    const key = [...reasons.keys()].find((x) => x.toLowerCase() === k.toLowerCase()) ?? k
    reasons.set(key, (reasons.get(key) ?? 0) + 1)
  })
  const bySource = SOURCES.map((s) => {
    const w = d.won.filter((e) => e.source === s.value).length
    const l = d.lost.filter((e) => e.source === s.value).length
    const all = d.enq.filter((e) => e.source === s.value).length
    return { label: s.label, all, w, l, conv: conversion(w, l) }
  }).filter((r) => r.all > 0)

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Closed enquiries" value={d.won.length + d.lost.length} sub={`${d.open.length} still open`} />
        <Kpi label="Won" value={d.won.length} tone="text-emerald-700" />
        <Kpi label="Lost" value={d.lost.length} tone="text-red-600" />
        <Kpi label="Conversion ratio" value={pct(conversion(d.won.length, d.lost.length))} tone="text-ink-700" sub="Won ÷ (Won + Lost)" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Lost reasons">
          <Bars rows={[...reasons.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k, value: v }))} color="bg-red-400" />
        </Panel>
        <Panel title="Conversion by channel">
          <Table head={['Channel', 'Enquiries', 'Won', 'Lost', 'Conversion']} rows={bySource.map((r) => [r.label, r.all, r.w, r.l, pct(r.conv)])} />
        </Panel>
      </div>
      <Panel title={`Lost enquiries (${d.lost.length})`}>
        <Table
          head={['Enquiry', 'Date', 'Buyer', 'Owner', 'Lost reason']}
          rows={d.lost.map((e) => [<EnqLink id={e.id} no={e.enquiry_no} />, formatDate(e.enquiry_date), e.buyer?.legal_name, e.owner?.full_name, e.lost_reason])}
        />
      </Panel>
    </>
  )
}

/* ================= Ageing ================= */

function Ageing({ data, d }: { data: Data; d: D }) {
  // Ageing hamesha "aaj" tak ki saari open enquiries par (date filter nahi lagta)
  const open = data.enquiries
    .filter((e) => OPEN_STATUSES.includes(e.status))
    .map((e) => ({ e, age: daysBetween(e.enquiry_date), inStage: daysBetween(d.lastChange.get(e.id) ?? e.enquiry_date) }))
    .sort((a, b) => b.age - a.age)
  const buckets = [
    { label: '0–7 days', test: (n: number) => n <= 7 },
    { label: '8–15 days', test: (n: number) => n >= 8 && n <= 15 },
    { label: '16–30 days', test: (n: number) => n >= 16 && n <= 30 },
    { label: '30+ days', test: (n: number) => n > 30 },
  ].map((b) => ({ label: b.label, value: open.filter((o) => b.test(o.age)).length }))
  const byStage = STATUSES.filter((s) => OPEN_STATUSES.includes(s.value)).map((s) => {
    const rows = open.filter((o) => o.e.status === s.value)
    const avg = rows.length ? Math.round(rows.reduce((t, o) => t + o.inStage, 0) / rows.length) : 0
    return { label: s.label, value: rows.length, hint: rows.length ? `avg ${avg}d in stage` : undefined }
  })

  return (
    <>
      <p className="text-sm text-text-muted">Ageing is calculated as of today for all open enquiries (the date filter does not apply).</p>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Open enquiries by age">
          <Bars rows={buckets} color="bg-marigold-400" />
        </Panel>
        <Panel title="Open enquiries by stage">
          <Bars rows={byStage} />
        </Panel>
      </div>
      <Panel title={`Open enquiries (${open.length})`} subtitle="Oldest first">
        <Table
          head={['Enquiry', 'Buyer', 'Stage', 'Age (days)', 'Days in stage', 'Owner']}
          empty="No open enquiries."
          rows={open.map((o) => [
            <EnqLink id={o.e.id} no={o.e.enquiry_no} />,
            o.e.buyer?.legal_name,
            label(STATUSES, o.e.status),
            o.age,
            o.inStage,
            o.e.owner?.full_name,
          ])}
        />
      </Panel>
    </>
  )
}

/* ================= Salesperson ================= */

function salespeople(data: Data, d: D) {
  const m = new Map<
    string,
    { name: string; enquiries: number; open: number; won: number; lost: number; conv: number | null; quotesSent: number; quotedValue: Record<string, number>; fuDone: number; fuOverdue: number }
  >()
  const get = (id: string, name?: string) => {
    if (!m.has(id)) m.set(id, { name: name ?? '—', enquiries: 0, open: 0, won: 0, lost: 0, conv: null, quotesSent: 0, quotedValue: {}, fuDone: 0, fuOverdue: 0 })
    const x = m.get(id)!
    if (name && x.name === '—') x.name = name
    return x
  }
  d.enq.forEach((e) => {
    const p = get(e.owner_id, e.owner?.full_name)
    p.enquiries++
    if (e.status === 'won') p.won++
    else if (e.status === 'lost') p.lost++
    else p.open++
  })
  d.sentQ.forEach((q) => {
    if (!q.enquiry) return
    const p = get(q.enquiry.owner_id, data.enquiries.find((e) => e.owner_id === q.enquiry!.owner_id)?.owner?.full_name)
    p.quotesSent++
    if (q.total_value != null) p.quotedValue[q.currency] = (p.quotedValue[q.currency] ?? 0) + q.total_value
  })
  d.fu.forEach((f) => {
    const p = get(f.assigned_to, f.assignee?.full_name)
    if (f.status === 'done') p.fuDone++
    else if (dueState(f.due_date) === 'overdue') p.fuOverdue++
  })
  return [...m.values()].map((p) => ({ ...p, conv: conversion(p.won, p.lost) })).sort((a, b) => b.enquiries - a.enquiries)
}

function Salesperson({ data, d }: { data: Data; d: D }) {
  const rows = salespeople(data, d)
  return (
    <>
      <Panel title="Salesperson performance">
        <Table
          head={['Salesperson', 'Enquiries', 'Open', 'Won', 'Lost', 'Conversion', 'Quotations sent', 'Quoted value', 'Overdue follow-ups']}
          rows={rows.map((p) => [p.name, p.enquiries, p.open, p.won, p.lost, pct(p.conv), p.quotesSent, fmtCcyMap(p.quotedValue), p.fuOverdue])}
        />
      </Panel>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Won enquiries">
          <Bars rows={rows.map((p) => ({ label: p.name, value: p.won }))} color="bg-emerald-500" />
        </Panel>
        <Panel title="Conversion ratio">
          <Bars rows={rows.filter((p) => p.conv != null).map((p) => ({ label: p.name, value: Math.round(p.conv!) }))} color="bg-ink-500" suffix="%" />
        </Panel>
      </div>
    </>
  )
}
