import { motion, type Variants } from 'framer-motion'
import {
  AlertTriangle,
  ArrowUpRight,
  BellRing,
  Boxes,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  Factory,
  Handshake,
  IndianRupee,
  Receipt,
  RefreshCw,
  Ship,
  ShoppingCart,
  Users,
  Wallet,
} from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { BarChart, C, CountUp, HBars, Legend, LineChart, Pipeline, Ring, SegmentBar, Spark, inrShort, nfmt } from '../components/charts/Charts'
import { MyTasksCard } from '../components/tna/TnaBits'
import { useAuth } from '../context/AuthContext'
import { ENQUIRY_EDIT_ROLES } from '../lib/enquiries'
import { formatDate } from '../lib/enquiries'
import { countMyDueFollowups } from '../lib/followups'
import { countTodayMeetings } from '../lib/meetings'
import { supabase } from '../lib/supabase'

/* ---------- data shape from dashboard_data() (migration 020) ---------- */
type Dash = {
  roles: Record<'price' | 'orders' | 'production' | 'quality' | 'material' | 'export' | 'finance' | 'hr' | 'sales', boolean>
  sales?: { open_enquiries: number; quotes_pending: number; won_month: number; funnel: { label: string; n: number }[] }
  orders?: {
    active: number
    active_pcs: number
    active_value: number | null
    pipeline: { label: string; n: number; pcs: number }[]
    monthly: { label: string; n: number; value: number }[] | null
    top_buyers: { name: string; n: number; pcs: number; value: number }[] | null
    due_soon: { order_no: string; buyer: string; ex_factory_date: string; total_qty: number; status: string; risk: string; days_left: number }[]
    risk: { on_track: number; at_risk: number; delayed: number; escalated: number }
  }
  production?: { today_output: number; today_target: number; cut_week: number; wip: number; plans_behind: number; trend: { label: string; target: number; output: number }[]; lines_today: { name: string; target: number; output: number }[] }
  quality?: { inspections_30: number; pass_rate_30: number | null; failed_30: number; capa_open: number; top_defects: { name: string; qty: number }[] }
  material?: { shortage_lines: number; po_open: number; po_pending: number; po_late: number; pr_pending: number; below_min: number; qc_hold: number; stock_value: number; by_category: { category: string; value: number }[]; deliveries: { po_no: string; vendor: string; delivery_date: string; status: string; days_left: number }[] }
  export?: { shipped_month: number; shipped_pcs_month: number; cartons_ready: number; release_pending: number; upcoming: { shipment_no: string; buyer: string; etd: string; status: string; mode: string; days_left: number; docs_pending: number }[] }
  finance?: { receivable: number; overdue: number; received_month: number; payable: number; ageing: { label: string; amount: number }[]; cash_monthly: { label: string; invoiced: number; received: number }[] }
  hr?: { headcount: number; present_today: number; absent_today: number; marked_today: number; ot_month: number; leave_pending: number }
}

const list: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.06 } } }
const item: Variants = { hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] } } }
const ORDER_STATUS_KEY = ['confirmed', 'development', 'material_planning', 'production', 'qc', 'packing', 'shipped']
const CAT: Record<string, string> = { fabric: 'Fabric', trims: 'Trims', packing: 'Packing', wip: 'WIP', finished_goods: 'Finished goods', other: 'Other' }

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

export default function DashboardPage() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [d, setD] = useState<Dash | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [mine, setMine] = useState<{ followups?: number; meetings?: number }>({})

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase.rpc('dashboard_data')
    if (error) setErr(error.message.includes('function') ? 'Run migration 020 in Supabase to switch on the live dashboard.' : error.message)
    else {
      setErr(null)
      setD(data as Dash)
    }
    setLoading(false)
  }, [])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    if (profile && ENQUIRY_EDIT_ROLES.includes(profile.role?.code ?? ''))
      Promise.all([countMyDueFollowups(profile.id), countTodayMeetings(profile.id)]).then(([f, m]) => setMine({ followups: f, meetings: m }))
  }, [profile])

  const firstName = profile?.full_name?.split(' ')[0] ?? ''
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const o = d?.orders
  const p = d?.production
  const q = d?.quality
  const m = d?.material
  const x = d?.export
  const f = d?.finance
  const h = d?.hr
  const s = d?.sales
  const eff = p && p.today_target ? Math.round((p.today_output / p.today_target) * 100) : null

  /* ---------- KPI tiles (role-wise) ---------- */
  const kpis: { label: string; value: number; fmt?: (n: number) => string; sub?: string; icon: typeof Users; tint: string; to: string; spark?: number[]; tone?: 'bad' }[] = []
  if (s) kpis.push({ label: 'Open enquiries', value: s.open_enquiries, sub: `${s.quotes_pending} quotations open · ${s.won_month} won this month`, icon: Handshake, tint: 'bg-ink-50 text-ink-700', to: '/enquiries' })
  if (o) kpis.push({ label: 'Active orders', value: o.active, sub: `${nfmt(o.active_pcs)} pcs in hand`, icon: ClipboardList, tint: 'bg-marigold-100 text-marigold-600', to: '/orders' })
  if (o?.active_value != null) kpis.push({ label: 'Order book value', value: o.active_value, fmt: (n) => '₹' + inrShort(n), sub: 'Active orders, in INR', icon: IndianRupee, tint: 'bg-emerald-50 text-emerald-700', to: '/orders' })
  if (p) kpis.push({ label: "Today's sewing output", value: p.today_output, sub: p.today_target ? `of ${nfmt(p.today_target)} target · ${eff}%` : 'No hourly entry yet today', icon: Factory, tint: 'bg-sky-50 text-sky-700', to: '/sewing', spark: p.trend.map((t) => t.output) })
  if (x) kpis.push({ label: 'Shipped this month', value: x.shipped_pcs_month, sub: `${x.shipped_month} shipment(s) · ${x.cartons_ready} cartons ready`, icon: Ship, tint: 'bg-violet-50 text-violet-700', to: '/export' })
  if (f) kpis.push({ label: 'Receivable overdue', value: f.overdue, fmt: (n) => '₹' + inrShort(n), sub: `of ₹${inrShort(f.receivable)} outstanding`, icon: Wallet, tint: f.overdue ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700', to: '/accounts?tab=receivables', tone: f.overdue ? 'bad' : undefined })
  if (m && !o) kpis.push({ label: 'Stock value', value: m.stock_value, fmt: (n) => '₹' + inrShort(n), sub: `${m.below_min} items below minimum`, icon: Boxes, tint: 'bg-ink-50 text-ink-700', to: '/inventory' })
  if (m) kpis.push({ label: 'Material to buy', value: m.shortage_lines, sub: `${m.po_open} open POs · ${m.po_late} late`, icon: ShoppingCart, tint: m.shortage_lines ? 'bg-marigold-100 text-marigold-600' : 'bg-emerald-50 text-emerald-700', to: '/purchase' })
  if (h) kpis.push({ label: 'Present today', value: h.present_today, sub: h.marked_today ? `of ${h.headcount} · ${h.absent_today} absent` : `${h.headcount} employees · attendance not marked`, icon: Users, tint: 'bg-teal-50 text-teal-700', to: '/hr?tab=attendance' })

  /* ---------- alerts with real numbers ---------- */
  const alerts: { icon: typeof Users; title: string; text: string; n: number | undefined; to: string }[] = []
  if (mine.meetings != null) alerts.push({ icon: CalendarClock, title: "Today's meetings", text: 'Scheduled for today', n: mine.meetings, to: '/follow-ups' })
  if (mine.followups != null) alerts.push({ icon: BellRing, title: 'Follow-ups due', text: 'Due today and overdue', n: mine.followups, to: '/follow-ups' })
  if (o) alerts.push({ icon: AlertTriangle, title: 'Delayed / escalated orders', text: 'T&A milestones overdue', n: o.risk.delayed + o.risk.escalated, to: '/merchandising' })
  if (m) alerts.push({ icon: Boxes, title: 'Material shortage', text: 'BOM need not covered by stock / PO', n: m.shortage_lines, to: '/purchase' })
  if (m) alerts.push({ icon: ShoppingCart, title: 'POs past delivery date', text: 'Follow up with vendors', n: m.po_late, to: '/purchase?tab=po' })
  if (q) alerts.push({ icon: ClipboardCheck, title: 'Failed inspections (30 days)', text: `${q.capa_open} CAPA open`, n: q.failed_30, to: '/quality' })
  if (m) alerts.push({ icon: ClipboardCheck, title: 'Stock on QC hold', text: 'Rolls / batches blocked', n: m.qc_hold, to: '/inventory?tab=rolls' })
  if (p) alerts.push({ icon: Factory, title: 'Plans behind schedule', text: 'Actual below 90% of plan', n: p.plans_behind, to: '/ppc' })
  if (x) alerts.push({ icon: Ship, title: 'Shipment release pending', text: 'Waiting for Director', n: x.release_pending, to: '/export' })
  if (f) alerts.push({ icon: Receipt, title: 'Payments overdue', text: 'Buyer receivables past due', n: f.overdue ? f.ageing.filter((a) => a.label !== 'Not due' && a.amount > 0).length : 0, to: '/accounts?tab=receivables' })
  if (h) alerts.push({ icon: Users, title: 'Leave requests pending', text: 'Approve in HR', n: h.leave_pending, to: '/hr?tab=leave' })

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Welcome */}
      <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="weave relative overflow-hidden rounded-2xl bg-ink-700 px-6 py-7 text-white sm:px-8">
        <div className="pointer-events-none absolute -top-16 -right-10 h-56 w-56 rounded-full bg-marigold-500/25 blur-3xl" />
        <motion.div
          className="pointer-events-none absolute -bottom-20 left-1/3 h-48 w-48 rounded-full bg-ink-400/30 blur-3xl"
          animate={{ x: [0, 40, 0], opacity: [0.5, 0.8, 0.5] }}
          transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
        />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs text-ink-100/80">{today}</p>
            <h2 className="mt-1 font-display text-2xl font-semibold sm:text-3xl">
              {greeting()}, <span className="text-marigold-300">{firstName}</span>
            </h2>
            <p className="mt-1.5 text-sm text-ink-100/85">Here is today's snapshot of the company.</p>
          </div>
          <div className="flex flex-wrap gap-2 text-sm">
            {o && <HeroChip label="Orders in hand" value={nfmt(o.active)} />}
            {p && <HeroChip label="Sewn today" value={nfmt(p.today_output)} />}
            {o && <HeroChip label="At risk / delayed" value={nfmt(o.risk.at_risk + o.risk.delayed + o.risk.escalated)} warn={o.risk.at_risk + o.risk.delayed + o.risk.escalated > 0} />}
            <button onClick={load} className="grid h-10 w-10 place-items-center rounded-xl bg-white/10 hover:bg-white/20" aria-label="Refresh">
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>
      </motion.section>

      {err && <p className="rounded-xl border border-marigold-300 bg-marigold-100 px-4 py-3 text-sm text-marigold-600">{err}</p>}

      {/* KPI tiles */}
      {loading && !d ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-32 animate-pulse rounded-2xl bg-linen-200/60" />
          ))}
        </div>
      ) : (
        <motion.div variants={list} initial="hidden" animate="show" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {kpis.slice(0, 8).map((k) => (
            <motion.div key={k.label} variants={item} whileHover={{ y: -3 }}>
              <Link to={k.to} className="group block h-full rounded-2xl bg-linen-50 p-5 ring-1 ring-linen-200 transition-shadow hover:shadow-[0_12px_30px_-18px_rgb(40_48_112/0.35)]">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-text-muted">{k.label}</p>
                  <span className={`grid h-9 w-9 place-items-center rounded-xl ${k.tint}`}>
                    <k.icon size={18} />
                  </span>
                </div>
                <div className="mt-3 flex items-end justify-between gap-2">
                  <p className={`font-display text-3xl font-semibold ${k.tone === 'bad' ? 'text-red-700' : 'text-ink-900'}`}>
                    <CountUp value={k.value} format={k.fmt} />
                  </p>
                  {k.spark && <Spark values={k.spark} />}
                </div>
                {k.sub && <p className="mt-1 text-xs text-text-muted">{k.sub}</p>}
              </Link>
            </motion.div>
          ))}
        </motion.div>
      )}

      <MyTasksCard />

      {/* Order pipeline */}
      {o && (
        <Card title="Order pipeline" sub="Live orders by stage — click a stage to open the list" link="/orders">
          <Pipeline steps={o.pipeline.map((st) => ({ label: st.label, n: st.n, sub: st.pcs ? `${nfmt(st.pcs)} pcs` : undefined }))} onClick={(i) => navigate(`/orders?status=${ORDER_STATUS_KEY[i]}`)} />
        </Card>
      )}

      {/* Production */}
      {p && (
        <div className="grid gap-6 xl:grid-cols-[1.7fr_1fr]">
          <Card title="Sewing output — last 14 days" sub="Pieces off the line vs hourly target" link="/sewing" right={<Legend items={[{ label: 'Output', color: C.s1 }, { label: 'Target', color: C.s2, dash: true }]} />}>
            {p.trend.some((t) => t.output || t.target) ? (
              <BarChart data={p.trend.map((t) => ({ label: t.label, value: t.output, target: t.target }))} target valueLabel="Output" targetLabel="Target" />
            ) : (
              <Empty text="No sewing hourly entries in the last 14 days." />
            )}
          </Card>
          <Card title="Lines today" sub={`Cut this week ${nfmt(p.cut_week)} · sewing WIP ${nfmt(p.wip)}`} link="/sewing">
            <div className="flex items-center gap-5">
              <Ring pct={eff} label="of target" tone={eff == null ? undefined : eff >= 90 ? 'good' : eff >= 70 ? 'warn' : 'bad'} />
              <div className="min-w-0 flex-1">
                <HBars rows={p.lines_today.map((l) => ({ label: l.name, value: l.output, sub: l.target ? `/ ${nfmt(l.target)}` : undefined }))} empty="No output entered today" />
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Orders: bookings + risk */}
      {o && (
        <div className="grid gap-6 xl:grid-cols-2">
          {o.monthly ? (
            <Card title="Order bookings — last 6 months" sub="Confirmed order value, INR" link="/reports">
              <BarChart data={o.monthly.map((mm) => ({ label: mm.label, value: mm.value }))} format={(n) => '₹' + inrShort(n)} valueLabel="Booked" height={230} />
            </Card>
          ) : (
            <Card title="Orders by ex-factory" sub="Next six orders to leave the factory" link="/orders">
              <DueList rows={o.due_soon} />
            </Card>
          )}
          <Card title="Delivery risk (T&A)" sub="Active orders by risk status" link="/merchandising">
            <SegmentBar
              parts={[
                { label: 'On track', value: o.risk.on_track, color: C.good },
                { label: 'At risk', value: o.risk.at_risk, color: C.s2 },
                { label: 'Delayed', value: o.risk.delayed, color: C.bad },
                { label: 'Escalated', value: o.risk.escalated, color: '#7a1f1f' },
              ]}
            />
            {o.monthly && (
              <div className="mt-5">
                <p className="mb-2 text-xs font-semibold tracking-wide text-text-muted uppercase">Next ex-factory</p>
                <DueList rows={o.due_soon.slice(0, 4)} />
              </div>
            )}
          </Card>
        </div>
      )}

      {o?.top_buyers && o.top_buyers.length > 0 && (
        <Card title="Top buyers" sub="Open orders by value" link="/buyers">
          <HBars rows={o.top_buyers.map((b) => ({ label: b.name, value: b.value, sub: `${b.n} order(s) · ${nfmt(b.pcs)} pcs` }))} format={(n) => '₹' + inrShort(n)} />
        </Card>
      )}

      {/* Quality · Material · Export */}
      {(q || m || x) && (
        <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-3">
          {q && (
            <Card title="Quality — 30 days" sub={`${q.inspections_30} inspections · ${q.capa_open} CAPA open`} link="/quality">
              <div className="flex items-center gap-4">
                <Ring pct={q.pass_rate_30} label="pass rate" size={104} tone={q.pass_rate_30 == null ? undefined : q.pass_rate_30 >= 95 ? 'good' : q.pass_rate_30 >= 85 ? 'warn' : 'bad'} />
                <div className="min-w-0 flex-1">
                  <p className="mb-2 text-xs font-semibold tracking-wide text-text-muted uppercase">Top defects</p>
                  <HBars rows={q.top_defects.map((t) => ({ label: t.name, value: t.qty }))} color={C.bad} empty="No defects logged" />
                </div>
              </div>
            </Card>
          )}
          {m && (
            <Card title="Material & purchase" sub={`Stock ₹${inrShort(m.stock_value)} · ${m.pr_pending} PR · ${m.po_pending} PO waiting approval`} link="/purchase">
              <div className="grid grid-cols-3 gap-2">
                <Mini label="To buy" value={m.shortage_lines} bad={m.shortage_lines > 0} />
                <Mini label="Open POs" value={m.po_open} />
                <Mini label="Late POs" value={m.po_late} bad={m.po_late > 0} />
              </div>
              <p className="mt-4 mb-2 text-xs font-semibold tracking-wide text-text-muted uppercase">Coming deliveries</p>
              {m.deliveries.length ? (
                <ul className="space-y-1.5 text-sm">
                  {m.deliveries.map((dl) => (
                    <li key={dl.po_no} className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-ink-700">{dl.po_no}</span>
                      <span className="min-w-0 flex-1 truncate text-text-muted">{dl.vendor}</span>
                      <DaysPill days={dl.days_left} />
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty text="No open purchase orders." small />
              )}
              {m.by_category.length > 0 && (
                <div className="mt-4">
                  <p className="mb-2 text-xs font-semibold tracking-wide text-text-muted uppercase">Stock value by category</p>
                  <HBars rows={m.by_category.map((c) => ({ label: CAT[c.category] ?? c.category, value: c.value }))} format={(n) => '₹' + inrShort(n)} color={C.s3} />
                </div>
              )}
            </Card>
          )}
          {x && (
            <Card title="Shipments" sub={`${x.cartons_ready} cartons packed · ${x.release_pending} release pending`} link="/export">
              {x.upcoming.length ? (
                <ul className="space-y-2">
                  {x.upcoming.map((sh, i) => (
                    <motion.li key={sh.shipment_no} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }} className="rounded-xl bg-white px-3 py-2.5 ring-1 ring-linen-200">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-ink-700">{sh.shipment_no}</span>
                        <span className="rounded-full bg-linen-200 px-2 text-[11px] capitalize">{sh.status}</span>
                        <span className="ml-auto">
                          <DaysPill days={sh.days_left} prefix="ETD" />
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-text-muted">
                        {sh.buyer} · {sh.mode} · ETD {formatDate(sh.etd)}
                        {sh.docs_pending > 0 && <span className="text-marigold-700"> · {sh.docs_pending} docs pending</span>}
                      </p>
                    </motion.li>
                  ))}
                </ul>
              ) : (
                <Empty text="No shipments being prepared." />
              )}
            </Card>
          )}
        </div>
      )}

      {/* Finance · HR */}
      {(f || h) && (
        <div className={`grid gap-6 ${f && h ? 'xl:grid-cols-[1.7fr_1fr]' : ''}`}>
          {f && (
            <Card title="Cash — invoiced vs received" sub={`Received this month ₹${inrShort(f.received_month)} · payable to vendors ₹${inrShort(f.payable)}`} link="/accounts" right={<Legend items={[{ label: 'Invoiced', color: C.s1 }, { label: 'Received', color: C.s3 }]} />}>
              <LineChart data={f.cash_monthly} series={[{ key: 'invoiced', label: 'Invoiced', color: C.s1 }, { key: 'received', label: 'Received', color: C.s3 }]} format={(n) => '₹' + inrShort(n)} height={200} />
              <p className="mt-4 mb-2 text-xs font-semibold tracking-wide text-text-muted uppercase">Receivable ageing</p>
              <div className="grid grid-cols-5 gap-2">
                {f.ageing.map((a, i) => (
                  <div key={a.label} className="rounded-lg bg-white px-2 py-2 text-center ring-1 ring-linen-200">
                    <p className="text-[11px] text-text-muted">{a.label}</p>
                    <p className={`text-sm font-semibold tabular-nums ${i >= 3 && a.amount > 0 ? 'text-red-700' : 'text-text-strong'}`}>₹{inrShort(a.amount)}</p>
                  </div>
                ))}
              </div>
            </Card>
          )}
          {h && (
            <Card title="People today" sub={`${h.headcount} active employees · ${nfmt(h.ot_month)} OT hours this month`} link="/hr">
              <div className="flex items-center gap-5">
                <Ring pct={h.headcount && h.marked_today ? Math.round((h.present_today / h.headcount) * 100) : null} label="present" tone="good" />
                <div className="grid flex-1 grid-cols-2 gap-2">
                  <Mini label="Present" value={h.present_today} />
                  <Mini label="Absent" value={h.absent_today} bad={h.absent_today > 0} />
                  <Mini label="Not marked" value={Math.max(0, h.headcount - h.marked_today)} />
                  <Mini label="Leave pending" value={h.leave_pending} />
                </div>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Sales funnel + alerts */}
      <div className={`grid gap-6 ${s ? 'xl:grid-cols-[1fr_1fr]' : ''}`}>
        {s && (
          <Card title="Sales funnel" sub="Enquiries by stage" link="/enquiries">
            <HBars rows={s.funnel.map((st) => ({ label: st.label, value: st.n }))} color={C.s1} empty="No enquiries yet" />
          </Card>
        )}
        <Card title="Alerts" sub="Items that need attention">
          {alerts.length === 0 ? (
            <Empty text="Nothing for your role right now." />
          ) : (
            <ul className="grid gap-2.5 sm:grid-cols-2">
              {alerts.map((a) => (
                <li key={a.title}>
                  <Link to={a.to} className="flex items-center gap-3 rounded-xl bg-white px-3.5 py-3 ring-1 ring-linen-200 hover:ring-ink-200">
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${a.n ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>
                      <a.icon size={17} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-text-strong">{a.title}</p>
                      <p className="truncate text-xs text-text-muted">{a.text}</p>
                    </div>
                    <span className={`rounded-lg px-2.5 py-1 text-sm font-semibold tabular-nums ${a.n ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>{a.n ?? '—'}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}

/* ---------- small pieces ---------- */
function Card({ title, sub, link, right, children }: { title: string; sub?: string; link?: string; right?: ReactNode; children: ReactNode }) {
  return (
    <motion.section initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }} className="rounded-2xl bg-linen-50 p-5 ring-1 ring-linen-200 sm:p-6">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-lg font-semibold text-ink-900">{title}</h3>
          {sub && <p className="mt-0.5 text-sm text-text-muted">{sub}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-3">
          {right}
          {link && (
            <Link to={link} className="grid h-8 w-8 place-items-center rounded-lg text-ink-600 hover:bg-ink-50" aria-label={`Open ${title}`}>
              <ArrowUpRight size={16} />
            </Link>
          )}
        </div>
      </div>
      {children}
    </motion.section>
  )
}

function HeroChip({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className={`rounded-xl px-3.5 py-2 ${warn ? 'bg-marigold-500/25' : 'bg-white/10'}`}>
      <p className="text-[11px] text-ink-100/80">{label}</p>
      <p className="font-display text-lg font-semibold">{value}</p>
    </div>
  )
}

function Mini({ label, value, bad }: { label: string; value: number; bad?: boolean }) {
  return (
    <div className="rounded-lg bg-white px-3 py-2 ring-1 ring-linen-200">
      <p className="text-[11px] text-text-muted">{label}</p>
      <p className={`text-lg font-semibold tabular-nums ${bad ? 'text-red-700' : 'text-text-strong'}`}>
        <CountUp value={value} />
      </p>
    </div>
  )
}

function DaysPill({ days, prefix }: { days: number; prefix?: string }) {
  const cls = days < 0 ? 'bg-red-50 text-red-700' : days <= 7 ? 'bg-marigold-100 text-marigold-700' : 'bg-linen-200 text-text-strong'
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${cls}`}>{days < 0 ? `${-days}d late` : days === 0 ? `${prefix ?? 'Due'} today` : `${days}d`}</span>
}

function DueList({ rows }: { rows: NonNullable<Dash['orders']>['due_soon'] }) {
  if (!rows.length) return <Empty text="No active orders with an ex-factory date." small />
  const riskCls: Record<string, string> = { on_track: 'bg-emerald-50 text-emerald-700', at_risk: 'bg-marigold-100 text-marigold-700', delayed: 'bg-red-50 text-red-700', escalated: 'bg-red-100 text-red-800' }
  return (
    <ul className="space-y-1.5 text-sm">
      {rows.map((r) => (
        <li key={r.order_no} className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-linen-200">
          <span className="font-mono text-xs font-semibold text-ink-700">{r.order_no}</span>
          <span className="min-w-0 flex-1 truncate text-text-muted">
            {r.buyer} · {nfmt(r.total_qty)} pcs
          </span>
          <span className={`rounded-full px-2 py-0.5 text-[11px] capitalize ${riskCls[r.risk] ?? riskCls.on_track}`}>{r.risk.replace('_', ' ')}</span>
          <DaysPill days={r.days_left} />
        </li>
      ))}
    </ul>
  )
}

function Empty({ text, small }: { text: string; small?: boolean }) {
  return <p className={`text-center text-sm text-text-muted ${small ? 'py-3' : 'py-10'}`}>{text}</p>
}
