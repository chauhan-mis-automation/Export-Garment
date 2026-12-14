import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCopy,
  Copy,
  GitBranch,
  Lock,
  Plus,
  Printer,
  Save,
  Send,
  SlidersHorizontal,
  Trash2,
  Undo2,
  XCircle,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { NOTIFICATIONS_REFRESH } from '../../components/NotificationBell'
import { FullPageLoader } from '../../components/ProtectedRoute'
import Modal from '../../components/ui/Modal'
import { Card, ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import {
  ACTUAL_ROLES,
  BOM_EDIT_ROLES,
  CMT_HEADS,
  COMPONENT_TYPES,
  COST_VIEW_ROLES,
  MATERIAL_CURRENCIES,
  UOMS,
  bomAction,
  copyBomLines,
  costCalc,
  deleteBom,
  fetchBom,
  fetchBomEvents,
  fetchBomStyle,
  fetchBomStyles,
  fetchRevisions,
  fetchStylePrices,
  fmtQty,
  lineCalc,
  notifyBomChanged,
  saveActuals,
  saveBom,
  type Bom,
  type BomCost,
  type BomEvent,
  type BomLine,
  type BomStyle,
  type ComponentType,
} from '../../lib/bom'
import { formatDate } from '../../lib/enquiries'
import { money } from '../../lib/quotations'
import { BomStatusBadge } from './BomPage'

const EVENT_LABEL: Record<string, string> = {
  created: 'BOM created',
  submitted: 'Submitted for approval',
  approved: 'Approved',
  rejected: 'Sent back',
  recalled: 'Recalled to draft',
  revision_created: 'New revision created',
  actuals_updated: 'Actual consumption updated',
  lines_copied: 'Materials copied',
}

const newLine = (i: number, type: ComponentType = 'main_fabric'): BomLine => ({
  _k: crypto.randomUUID(),
  sort_order: i,
  component_type: type,
  item_name: '',
  specification: '',
  uom: type === 'main_fabric' || type === 'lining' || type === 'interlining' ? 'm' : 'pcs',
  consumption: 0,
  size_consumption: {},
  wastage_pct: type === 'main_fabric' ? 5 : 2,
  applies_colors: [],
  applies_sizes: [],
  supplier: '',
  rate: 0,
  actual_qty: null,
  actual_note: null,
})

/** PDF Page 5 — Module 5: BOM + cost sheet per style */
export default function BomDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { profile, rights } = useAuth()
  const role = profile?.role?.code ?? ''
  const canEditRole = BOM_EDIT_ROLES.includes(role)
  const canCost = COST_VIEW_ROLES.includes(role)
  const canActual = ACTUAL_ROLES.includes(role)
  const canApprove = rights.includes('costing')
  const { toast, show } = useToast()

  const [b, setB] = useState<Bom | null>(null)
  const [style, setStyle] = useState<BomStyle | null>(null)
  const [price, setPrice] = useState<number | null>(null)
  const [lines, setLines] = useState<BomLine[]>([])
  const [cost, setCost] = useState<BomCost | null>(null)
  const [header, setHeader] = useState({ notes: '', material_currency: 'INR' })
  const [revs, setRevs] = useState<Awaited<ReturnType<typeof fetchRevisions>>>([])
  const [events, setEvents] = useState<(BomEvent & { revision_no: number })[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [action, setAction] = useState<'submit' | 'approve' | 'reject' | 'revise' | null>(null)
  const [variant, setVariant] = useState<BomLine | null>(null)
  const [copyOpen, setCopyOpen] = useState(false)

  const load = useCallback(async () => {
    if (!id) return
    try {
      const x = await fetchBom(id)
      setB(x)
      if (!x) return setErr('BOM not found, or you do not have permission to view it.')
      setLines(x.lines.map((l) => ({ ...l, _k: l.id })))
      setCost(x.cost)
      setHeader({ notes: x.notes ?? '', material_currency: x.material_currency })
      setDirty(false)
      const [st, rv, ev] = await Promise.all([fetchBomStyle(x.order_style_id), fetchRevisions(x.bom_no), fetchBomEvents(x.bom_no)])
      setStyle(st)
      setRevs(rv)
      setEvents(ev)
      if (canCost) {
        const p = await fetchStylePrices([x.order_id])
        setPrice(p[x.order_style_id]?.price ?? null)
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load')
    } finally {
      setLoading(false)
    }
  }, [id, canCost])

  useEffect(() => {
    setLoading(true)
    load()
  }, [load])

  useEffect(() => {
    const msg = (location.state as { toast?: string } | null)?.toast
    if (msg) {
      show('success', msg)
      navigate(location.pathname, { replace: true, state: null })
    }
  }, [location, navigate, show])

  const qb = useMemo(() => style?.qty_breakdown ?? {}, [style])
  const calc = useMemo(() => costCalc(lines, cost, qb, style?.total_qty ?? 0, price), [lines, cost, qb, style, price])

  if (loading) return <FullPageLoader />
  if (!b)
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-text-muted">{err}</p>
        <Link to="/bom" className="btn-ghost mt-4">
          <ArrowLeft size={16} /> BOM & Costing
        </Link>
      </div>
    )

  const editable = canEditRole && ['draft', 'rejected'].includes(b.status)
  const mc = header.material_currency
  const sc = style?.currency ?? ''

  const setLine = (k: string, patch: Partial<BomLine>) => {
    setLines((x) => x.map((l) => (l._k === k ? { ...l, ...patch } : l)))
    setDirty(true)
  }
  const setC = (patch: Partial<BomCost>) => {
    setCost((c) => ({ ...(c as BomCost), ...patch }))
    setDirty(true)
  }

  async function save(quiet = false) {
    if (!b) return false
    const bad = lines.find((l) => !l.item_name.trim())
    if (bad) {
      show('error', 'Every material line needs an item name')
      return false
    }
    setSaving(true)
    try {
      await saveBom(b, lines, canCost ? cost : null, { notes: header.notes.trim() || null, material_currency: header.material_currency })
      if (!quiet) show('success', 'BOM saved')
      await load()
      notifyBomChanged()
      return true
    } catch (e) {
      show('error', e instanceof Error ? e.message : 'Could not save')
      return false
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!b || !confirm(`Delete draft ${b.bom_no}? This cannot be undone.`)) return
    try {
      await deleteBom(b.id)
      notifyBomChanged()
      navigate('/bom')
    } catch (e) {
      show('error', e instanceof Error ? e.message : 'Could not delete')
    }
  }

  const sameCcy = mc === sc

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <Link to="/bom" className="btn-ghost !px-2.5" aria-label="Back">
            <ArrowLeft size={18} />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-xl font-semibold text-ink-900">{b.bom_no}</h2>
              <span className="rounded-md bg-linen-200 px-2 py-0.5 text-xs font-semibold text-text-strong">Rev {b.revision_no}</span>
              <BomStatusBadge status={b.status} />
            </div>
            <p className="mt-1 text-sm text-text-muted">
              {style?.buyer_name} ·{' '}
              <Link to={`/orders/${b.order_id}`} className="text-ink-700 hover:underline">
                {style?.order_no}
              </Link>{' '}
              · {style?.style_no} {style?.description ? `— ${style.description}` : ''} · {style?.total_qty.toLocaleString('en-IN')} pcs · ex-factory {formatDate(style?.ex_factory_date ?? null)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <button onClick={() => window.print()} className="btn-ghost" title="Print BOM">
            <Printer size={15} /> Print
          </button>
          {editable && (
            <>
              {b.revision_no === 1 && (
                <button onClick={remove} className="btn-ghost !text-red-600">
                  <Trash2 size={15} /> Delete
                </button>
              )}
              <button onClick={() => setCopyOpen(true)} className="btn-ghost">
                <Copy size={15} /> Copy from…
              </button>
              <button onClick={() => save()} disabled={saving || !dirty} className="btn-ghost">
                {saving ? <Spinner className="h-4 w-4 border-ink-200 border-t-ink-600" /> : <Save size={15} />} Save
              </button>
              <button
                onClick={async () => {
                  if (dirty && !(await save(true))) return
                  setAction('submit')
                }}
                className="btn-primary"
              >
                <Send size={15} /> Submit for approval
              </button>
            </>
          )}
          {b.status === 'pending_approval' && canApprove && (
            <>
              <button onClick={() => setAction('reject')} className="btn-ghost !text-red-600">
                <XCircle size={15} /> Send back
              </button>
              <button onClick={() => setAction('approve')} className="btn-primary !bg-emerald-600 hover:!bg-emerald-700">
                <CheckCircle2 size={15} /> Approve
              </button>
            </>
          )}
          {canEditRole && b.is_latest && ['approved', 'pending_approval'].includes(b.status) && (
            <button onClick={() => setAction('revise')} className="btn-ghost">
              {b.status === 'approved' ? <GitBranch size={15} /> : <Undo2 size={15} />} {b.status === 'approved' ? 'New revision' : 'Recall to draft'}
            </button>
          )}
        </div>
      </div>

      {b.status === 'approved' && (
        <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          <Lock size={18} className="mt-0.5 shrink-0" />
          <p>
            <b>Approved</b> {b.approver ? `by ${b.approver.full_name} ` : ''}on {formatDate(b.approved_at)}. Material requirement has been sent to Purchase and Store. Locked — use “New revision” for changes.
            {b.decision_note && <span className="block">“{b.decision_note}”</span>}
          </p>
        </div>
      )}
      {b.status === 'rejected' && b.decision_note && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <b>Sent back:</b> “{b.decision_note}” — edit and submit again.
        </div>
      )}
      {b.status === 'pending_approval' && <div className="rounded-2xl border border-marigold-300 bg-marigold-100 p-4 text-sm text-marigold-600">Waiting for approval (approvers are set in Admin → Security & approvals → Costing).</div>}
      {b.status === 'superseded' && (
        <div className="rounded-2xl border border-linen-300 bg-linen-100 p-4 text-sm text-text-strong">
          This is an older revision kept for history.{' '}
          {revs[0] && (
            <Link to={`/bom/${revs[0].id}`} className="font-semibold text-ink-700 hover:underline">
              Open Rev {revs[0].revision_no}
            </Link>
          )}
        </div>
      )}
      {b.revision_note && <p className="text-sm text-text-muted">Revision reason: “{b.revision_note}”</p>}

      {/* Order quantity (colour × size) */}
      {style && (
        <div className="overflow-x-auto rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
          <p className="mb-2 text-xs font-semibold tracking-wide text-text-muted uppercase">Order quantity — requirement is calculated from this</p>
          <table className="text-sm">
            <thead>
              <tr className="text-xs text-text-muted">
                <th className="pr-4 text-left font-medium">Colour</th>
                {style.sizes.map((s) => (
                  <th key={s} className="px-3 text-right font-semibold text-text-strong">
                    {s}
                  </th>
                ))}
                <th className="pl-4 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {style.colors.map((c) => {
                const row = qb[c] ?? {}
                const t = Object.values(row).reduce((a, n) => a + (Number(n) || 0), 0)
                return (
                  <tr key={c}>
                    <td className="pr-4 font-medium text-text-strong">{c}</td>
                    {style.sizes.map((s) => (
                      <td key={s} className="px-3 text-right tabular-nums">
                        {(Number(row[s]) || 0).toLocaleString('en-IN')}
                      </td>
                    ))}
                    <td className="pl-4 text-right font-semibold tabular-nums">{t.toLocaleString('en-IN')}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* MATERIALS */}
      <section className="rounded-2xl bg-linen-50 ring-1 ring-linen-200">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-linen-200 p-4">
          <div>
            <h3 className="text-xs font-semibold tracking-[0.14em] text-marigold-600 uppercase">Bill of materials</h3>
            <p className="mt-1 text-xs text-text-muted">Required = order qty × consumption/pc × (1 + wastage%). Pieces, cones, rolls are rounded up.</p>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs text-text-muted">Rates in</label>
            <select
              value={mc}
              disabled={!editable}
              onChange={(e) => {
                setHeader((h) => ({ ...h, material_currency: e.target.value }))
                setDirty(true)
              }}
              className="input-select !py-1.5 text-sm"
            >
              {MATERIAL_CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1060px] table-fixed text-sm">
            <colgroup>
              <col style={{ width: 136 }} />
              <col />
              <col style={{ width: 96 }} />
              <col style={{ width: 88 }} />
              <col style={{ width: 70 }} />
              <col style={{ width: 112 }} />
              <col style={{ width: 88 }} />
              <col style={{ width: 128 }} />
              <col style={{ width: 120 }} />
              {editable && <col style={{ width: 36 }} />}
            </colgroup>
            <thead>
              <tr className="text-left text-[11px] tracking-wide text-text-muted uppercase">
                <th className="px-2 py-2.5 font-medium">Component</th>
                <th className="px-2 py-2.5 font-medium">Item · specification · supplier</th>
                <th className="px-2 py-2.5 font-medium">UOM</th>
                <th className="px-2 py-2.5 text-right font-medium">Cons/pc</th>
                <th className="px-2 py-2.5 text-right font-medium">Wastage %</th>
                <th className="px-2 py-2.5 font-medium">Applies to</th>
                <th className="px-2 py-2.5 text-right font-medium">Rate ({mc})</th>
                <th className="px-2 py-2.5 text-right font-medium">Required</th>
                <th className="px-2 py-2.5 text-right font-medium">Est. cost ({mc})</th>
                {editable && <th />}
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-text-muted">
                    No materials yet. {editable && 'Add lines below, or copy from another style.'}
                  </td>
                </tr>
              )}
              {lines.map((l) => {
                const x = lineCalc(l, qb)
                const variantN = l.applies_colors.length + l.applies_sizes.length + Object.keys(l.size_consumption ?? {}).length
                return (
                  <tr key={l._k} className="border-t border-linen-200 align-top">
                    <td className="px-2 py-2">
                      {editable ? (
                        <select value={l.component_type} onChange={(e) => setLine(l._k!, { component_type: e.target.value as ComponentType })} className="input-select w-full !py-1.5 !pl-2 text-sm">
                          {COMPONENT_TYPES.map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="font-medium text-text-strong">{COMPONENT_TYPES.find((t) => t.value === l.component_type)?.label}</span>
                      )}
                    </td>
                    <td className="px-2 py-2">
                      {editable ? (
                        <div className="space-y-1">
                          <input value={l.item_name} onChange={(e) => setLine(l._k!, { item_name: e.target.value })} className="input !py-1.5 text-sm" placeholder="e.g. Single jersey 100% cotton" />
                          <input value={l.specification ?? ''} onChange={(e) => setLine(l._k!, { specification: e.target.value })} className="input !py-1 text-xs" placeholder="Spec: 180 GSM, 72&quot; open width, Black" />
                          <input value={l.supplier ?? ''} onChange={(e) => setLine(l._k!, { supplier: e.target.value })} className="input !py-1 text-xs" placeholder="Approved supplier" />
                        </div>
                      ) : (
                        <>
                          <p className="font-medium text-text-strong">{l.item_name}</p>
                          {l.specification && <p className="text-xs text-text-muted">{l.specification}</p>}
                          {l.supplier && <p className="text-xs text-ink-700">Supplier: {l.supplier}</p>}
                        </>
                      )}
                    </td>
                    <td className="px-2 py-2">
                      {editable ? (
                        <select value={l.uom} onChange={(e) => setLine(l._k!, { uom: e.target.value })} className="input-select w-full !py-1.5 !pl-2 text-sm">
                          {UOMS.map((u) => (
                            <option key={u}>{u}</option>
                          ))}
                        </select>
                      ) : (
                        l.uom
                      )}
                    </td>
                    <td className="px-2 py-2 text-right">
                      {editable ? <NumIn value={l.consumption} onChange={(v) => setLine(l._k!, { consumption: v })} step="any" /> : <span className="tabular-nums">{fmtQty(l.consumption, 4)}</span>}
                    </td>
                    <td className="px-2 py-2 text-right">{editable ? <NumIn value={l.wastage_pct} onChange={(v) => setLine(l._k!, { wastage_pct: v })} /> : <span className="tabular-nums">{l.wastage_pct}%</span>}</td>
                    <td className="px-2 py-2">
                      <button
                        onClick={() => setVariant(l)}
                        disabled={!editable && variantN === 0}
                        className={`inline-flex max-w-full items-center gap-1 truncate rounded-lg px-2 py-1 text-xs whitespace-nowrap ring-1 ${variantN ? 'bg-ink-50 font-semibold text-ink-700 ring-ink-100' : 'bg-white text-text-muted ring-linen-300'}`}
                      >
                        <SlidersHorizontal size={12} />
                        {l.applies_colors.length || l.applies_sizes.length ? [...l.applies_colors, ...l.applies_sizes].join(', ') : 'All'}
                        {Object.keys(l.size_consumption ?? {}).length > 0 && ' · size cons'}
                      </button>
                    </td>
                    <td className="px-2 py-2 text-right">{editable ? <NumIn value={l.rate} onChange={(v) => setLine(l._k!, { rate: v })} step="any" /> : <span className="tabular-nums">{fmtQty(l.rate, 4)}</span>}</td>
                    <td className="px-2 py-2 text-right">
                      <p className="font-semibold whitespace-nowrap tabular-nums">
                        {fmtQty(x.required, 3)} {l.uom}
                      </p>
                      <p className="text-[11px] whitespace-nowrap text-text-muted tabular-nums" title={`base + wastage · for ${x.orderQty.toLocaleString('en-IN')} pcs`}>
                        {fmtQty(x.base, 3)} + {fmtQty(x.wastage, 3)} wastage
                      </p>
                    </td>
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{money(x.estCost, undefined, 0)}</td>
                    {editable && (
                      <td className="px-1 py-2">
                        <button
                          onClick={() => {
                            setLines((xs) => xs.filter((y) => y._k !== l._k))
                            setDirty(true)
                          }}
                          className="p-1.5 text-red-600"
                          aria-label="Remove line"
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
            {lines.length > 0 && (
              <tfoot>
                <tr className="border-t border-linen-300 font-semibold">
                  <td colSpan={8} className="px-2 py-2.5 text-right text-text-muted">
                    Total material cost
                  </td>
                  <td className="px-2 py-2.5 text-right whitespace-nowrap tabular-nums">{money(lines.reduce((t, l) => t + lineCalc(l, qb).estCost, 0), undefined, 0)}</td>
                  {editable && <td />}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        {editable && (
          <div className="flex flex-wrap gap-2 border-t border-linen-200 p-3">
            {(['main_fabric', 'thread', 'button', 'zipper', 'label', 'packing'] as ComponentType[]).map((t) => (
              <button
                key={t}
                onClick={() => {
                  setLines((x) => [...x, newLine(x.length + 1, t)])
                  setDirty(true)
                }}
                className="btn-ghost !py-1.5 text-xs"
              >
                <Plus size={13} /> {COMPONENT_TYPES.find((c) => c.value === t)?.label}
              </button>
            ))}
            <button
              onClick={() => {
                setLines((x) => [...x, newLine(x.length + 1, 'other')])
                setDirty(true)
              }}
              className="btn-ghost !py-1.5 text-xs"
            >
              <Plus size={13} /> Other
            </button>
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          {/* COST SHEET */}
          {canCost && cost && (
            <Card title="Cost sheet (per piece)" subtitle={`Material from the BOM above. CMT and other heads per piece in ${mc}.`}>
              <div className="grid gap-6 md:grid-cols-2">
                <div className="space-y-2 text-sm">
                  <Row label="Fabric (main, lining, interlining)" v={money(calc.fabric, mc)} />
                  <Row label="Trims" v={money(calc.trims, mc)} />
                  <Row label="Packing material" v={money(calc.packingMat, mc)} />
                  {CMT_HEADS.map((h) => (
                    <div key={h.key} className="flex items-center justify-between gap-3">
                      <span className="text-text-strong">{h.label}</span>
                      {editable ? <NumIn value={cost[h.key]} onChange={(v) => setC({ [h.key]: v } as Partial<BomCost>)} step="any" className="!w-28" /> : <span className="tabular-nums">{money(cost[h.key], mc)}</span>}
                    </div>
                  ))}
                  <Row label="Total cost" v={money(calc.total, mc)} strong />
                </div>
                <div className="space-y-3 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span>Overhead %</span>
                    {editable ? <NumIn value={cost.overhead_pct} onChange={(v) => setC({ overhead_pct: v })} className="!w-24" /> : <span>{cost.overhead_pct}%</span>}
                  </div>
                  <Row label="Overhead" v={money(calc.overhead, mc)} />
                  <Row label="Cost incl. overhead" v={money(calc.costMat, mc)} strong />
                  <div className="flex items-center justify-between gap-3">
                    <span>
                      Exchange rate <span className="text-xs text-text-muted">(1 {sc} = ? {mc})</span>
                    </span>
                    {editable ? <NumIn value={cost.exchange_rate} onChange={(v) => setC({ exchange_rate: v })} step="any" className="!w-24" /> : <span>{cost.exchange_rate}</span>}
                  </div>
                  {!sameCcy && Number(cost.exchange_rate) === 1 && <p className="text-xs text-orange-700">Order is in {sc} and rates in {mc} — enter the exchange rate (e.g. 105).</p>}
                  <div className="flex items-center justify-between gap-3">
                    <span>Target margin % (on cost)</span>
                    {editable ? <NumIn value={cost.margin_pct} onChange={(v) => setC({ margin_pct: v })} className="!w-24" /> : <span>{cost.margin_pct}%</span>}
                  </div>
                  <div className="rounded-xl bg-white p-3 ring-1 ring-linen-200">
                    <Row label={`Cost / pc (${sc})`} v={money(calc.costSell, sc)} strong />
                    <Row label="Target price" v={money(calc.target, sc)} />
                    <Row label="Order price (selling)" v={money(calc.price, sc)} />
                    <div className={`mt-2 flex items-center justify-between rounded-lg px-2 py-1.5 font-semibold ${calc.gmPct != null && calc.gmPct < 0 ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>
                      <span>Gross margin</span>
                      <span className="tabular-nums">
                        {calc.gm == null ? '—' : `${money(calc.gm, sc)} / pc · ${calc.gmPct!.toFixed(1)}%`}
                      </span>
                    </div>
                    {calc.price != null && calc.price < calc.target && <p className="mt-1 text-xs text-orange-700">Order price is below the target price.</p>}
                    {calc.revenue != null && (
                      <p className="mt-2 text-xs text-text-muted">
                        Order: {money(calc.revenue, sc)} revenue · {money(calc.costTotal, sc)} cost · {money(calc.revenue - calc.costTotal, sc)} gross margin
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </Card>
          )}

          {/* ACTUAL */}
          {b.status !== 'draft' && <ActualCard b={b} lines={lines} qb={qb} canActual={canActual} canCmt={canEditRole && canCost} calc={calc} mc={mc} sc={sc} onSaved={async () => (show('success', 'Actuals saved'), await load(), notifyBomChanged())} onError={(m) => show('error', m)} />}

          <Card title="Notes">
            {editable ? (
              <textarea
                value={header.notes}
                onChange={(e) => {
                  setHeader((h) => ({ ...h, notes: e.target.value }))
                  setDirty(true)
                }}
                rows={3}
                className="input resize-y"
                placeholder="e.g. Marker efficiency 82%, fabric width 72 inch, size ratio 1:2:2:1"
              />
            ) : (
              <p className="text-sm whitespace-pre-line text-text-strong">{b.notes || '—'}</p>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title={`Revisions (${revs.length})`}>
            <ul className="space-y-2">
              {revs.map((r) => (
                <li key={r.id}>
                  <Link to={`/bom/${r.id}`} className={`flex items-center gap-2 rounded-xl p-2.5 text-sm ring-1 ${r.id === b.id ? 'bg-ink-50 ring-ink-100' : 'bg-white ring-linen-200 hover:ring-ink-200'}`}>
                    <span className="font-mono text-xs font-semibold">Rev {r.revision_no}</span>
                    <BomStatusBadge status={r.status} />
                    <span className="ml-auto text-xs text-text-muted">{formatDate(r.approved_at ?? r.created_at)}</span>
                  </Link>
                  {r.revision_note && <p className="mt-0.5 px-2 text-xs text-text-muted">“{r.revision_note}”</p>}
                </li>
              ))}
            </ul>
          </Card>
          <Card title="History">
            <ol className="relative space-y-4 border-l border-linen-300 pl-5">
              {events.map((e) => (
                <li key={e.id} className="relative">
                  <span className="absolute top-1 -left-[25px] h-2.5 w-2.5 rounded-full bg-ink-500 ring-4 ring-linen-50" />
                  <p className="text-sm font-medium text-text-strong">
                    {EVENT_LABEL[e.event] ?? e.event} <span className="text-xs text-text-muted">· Rev {e.revision_no}</span>
                  </p>
                  {e.note && <p className="text-sm text-text-strong">“{e.note}”</p>}
                  <p className="text-xs text-text-muted">
                    {new Date(e.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                    {e.by && ` · ${e.by.full_name}`}
                  </p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      {dirty && editable && (
        <div className="print:hidden sticky bottom-4 z-20 flex items-center justify-between gap-3 rounded-2xl bg-ink-900 px-4 py-3 text-sm text-white shadow-lg">
          <span>You have unsaved changes</span>
          <div className="flex gap-2">
            <button onClick={() => load()} className="rounded-lg px-3 py-1.5 text-ink-100 hover:bg-white/10">
              Discard
            </button>
            <button onClick={() => save()} disabled={saving} className="rounded-lg bg-marigold-400 px-3 py-1.5 font-semibold text-ink-900">
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      )}

      <VariantModal
        line={variant}
        style={style}
        editable={editable}
        onClose={() => setVariant(null)}
        onSave={(patch) => {
          if (variant) setLine(variant._k!, patch)
          setVariant(null)
        }}
      />
      <ActionModal
        kind={action}
        b={b}
        onClose={() => setAction(null)}
        onDone={async (msg, newId) => {
          setAction(null)
          notifyBomChanged()
          window.dispatchEvent(new Event(NOTIFICATIONS_REFRESH))
          if (newId && newId !== b.id) navigate(`/bom/${newId}`, { state: { toast: msg } })
          else {
            show('success', msg)
            await load()
          }
        }}
      />
      <CopyModal
        open={copyOpen}
        b={b}
        onClose={() => setCopyOpen(false)}
        onDone={async (n) => {
          setCopyOpen(false)
          show('success', `${n} line(s) copied`)
          await load()
        }}
      />
      <Toast toast={toast} />
    </div>
  )
}

function Row({ label, v, strong }: { label: string; v: ReactNode; strong?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-3 ${strong ? 'border-t border-linen-200 pt-2 font-semibold text-text-strong' : 'text-text-strong'}`}>
      <span>{label}</span>
      <span className="tabular-nums">{v}</span>
    </div>
  )
}

function NumIn({ value, onChange, step = 'any', className = '' }: { value: number | null; onChange: (v: number) => void; step?: string; className?: string }) {
  return (
    <input
      type="number"
      min={0}
      step={step}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value))}
      className={`input !px-2 !py-1.5 text-right text-sm tabular-nums ${className}`}
    />
  )
}

/* ---------- Colour / size variations ---------- */
function VariantModal({ line, style, editable, onClose, onSave }: { line: BomLine | null; style: BomStyle | null; editable: boolean; onClose: () => void; onSave: (p: Partial<BomLine>) => void }) {
  const [colors, setColors] = useState<string[]>([])
  const [sizes, setSizes] = useState<string[]>([])
  const [sc, setSc] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!line) return
    setColors(line.applies_colors)
    setSizes(line.applies_sizes)
    setSc(Object.fromEntries(Object.entries(line.size_consumption ?? {}).map(([k, v]) => [k, String(v)])))
  }, [line])
  if (!line || !style) return null
  const toggle = (arr: string[], set: (x: string[]) => void, v: string) => set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v])
  const chip = (on: boolean) => `rounded-full px-3 py-1.5 text-sm font-medium ring-1 transition ${on ? 'bg-ink-700 text-white ring-ink-700' : 'bg-white ring-linen-300'}`
  return (
    <Modal
      open={!!line}
      onClose={onClose}
      title={`Variations — ${line.item_name || 'material'}`}
      subtitle="Colour / size-wise BOM. Nothing selected = applies to all."
      footer={
        editable ? (
          <>
            <button onClick={onClose} className="btn-ghost">
              Cancel
            </button>
            <button
              onClick={() =>
                onSave({
                  applies_colors: colors,
                  applies_sizes: sizes,
                  size_consumption: Object.fromEntries(Object.entries(sc).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)])),
                })
              }
              className="btn-primary"
            >
              Apply
            </button>
          </>
        ) : (
          <button onClick={onClose} className="btn-ghost">
            Close
          </button>
        )
      }
    >
      <div className="space-y-5">
        <Field label="Only for these colours" hint="e.g. a black zip only on the Black colourway">
          <div className="flex flex-wrap gap-2">
            {style.colors.map((c) => (
              <button key={c} type="button" disabled={!editable} onClick={() => toggle(colors, setColors, c)} className={chip(colors.includes(c))}>
                {c}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Only for these sizes">
          <div className="flex flex-wrap gap-2">
            {style.sizes.map((s) => (
              <button key={s} type="button" disabled={!editable} onClick={() => toggle(sizes, setSizes, s)} className={chip(sizes.includes(s))}>
                {s}
              </button>
            ))}
          </div>
        </Field>
        <Field label={`Size-wise consumption (${line.uom}/pc)`} hint={`Empty = default ${line.consumption} ${line.uom}/pc`}>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {style.sizes.map((s) => (
              <label key={s} className="text-xs">
                <span className="mb-1 block font-semibold text-text-strong">{s}</span>
                <input type="number" min={0} step="any" disabled={!editable} value={sc[s] ?? ''} placeholder={String(line.consumption)} onChange={(e) => setSc((x) => ({ ...x, [s]: e.target.value }))} className="input !px-2 !py-1.5 text-sm" />
              </label>
            ))}
          </div>
        </Field>
      </div>
    </Modal>
  )
}

/* ---------- Submit / approve / reject / revise ---------- */
function ActionModal({ kind, b, onClose, onDone }: { kind: 'submit' | 'approve' | 'reject' | 'revise' | null; b: Bom; onClose: () => void; onDone: (msg: string, newId?: string) => void }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    setNote('')
    setError(null)
    setBusy(false)
  }, [kind])
  const recall = kind === 'revise' && b.status === 'pending_approval'
  const cfg = {
    submit: { t: 'Submit for approval', btn: 'Submit', ok: 'Submitted — approvers notified', need: false, label: 'Note for the approver (optional)' },
    approve: { t: 'Approve BOM & cost sheet', btn: 'Approve', ok: 'Approved — Purchase and Store notified', need: false, label: 'Comment (optional)' },
    reject: { t: 'Send back', btn: 'Send back', ok: 'Sent back to the merchandiser', need: true, label: 'What needs to change?' },
    revise: recall
      ? { t: 'Recall to draft', btn: 'Recall', ok: 'Back to draft', need: true, label: 'Why are you recalling it?' }
      : { t: `Create Rev ${b.revision_no + 1}`, btn: 'Create revision', ok: `Rev ${b.revision_no + 1} created`, need: true, label: 'Reason for the revision' },
  }
  const c = kind ? cfg[kind] : null
  async function go() {
    if (!kind || !c) return
    if (c.need && !note.trim()) return setError('Please write a note')
    setBusy(true)
    setError(null)
    try {
      const id = await bomAction(b.id, kind, note)
      onDone(c.ok, id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      setBusy(false)
    }
  }
  return (
    <Modal
      open={!!kind}
      onClose={() => !busy && onClose()}
      title={c?.t ?? ''}
      subtitle={`${b.bom_no} · Rev ${b.revision_no}`}
      footer={
        <>
          <button onClick={onClose} disabled={busy} className="btn-ghost">
            Cancel
          </button>
          <button onClick={go} disabled={busy} className={`btn-primary ${kind === 'reject' ? '!bg-red-600 hover:!bg-red-700' : kind === 'approve' ? '!bg-emerald-600 hover:!bg-emerald-700' : ''}`}>
            {busy && <Spinner />} {c?.btn}
          </button>
        </>
      }
    >
      {kind === 'revise' && !recall && <p className="mb-3 text-sm text-text-strong">A copy of this BOM and cost sheet becomes Rev {b.revision_no + 1} (draft). Rev {b.revision_no} stays approved until the new one is approved.</p>}
      <Field label={c?.label ?? ''} required={c?.need}>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className="input resize-none" />
      </Field>
      <ErrorBox text={error} className="mt-3" />
    </Modal>
  )
}

/* ---------- Copy lines from another style ---------- */
function CopyModal({ open, b, onClose, onDone }: { open: boolean; b: Bom; onClose: () => void; onDone: (n: number) => void }) {
  const [list, setList] = useState<BomStyle[]>([])
  const [from, setFrom] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    setFrom('')
    setError(null)
    fetchBomStyles().then((s) => setList(s.filter((x) => x.bom_id && x.bom_id !== b.id)))
  }, [open, b.id])
  async function go() {
    if (!from) return setError('Select a style')
    setBusy(true)
    try {
      onDone(await copyBomLines(b.id, from))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not copy')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Copy materials from another style"
      subtitle="Lines are added to this draft; colour/size limits are cleared"
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button onClick={go} disabled={busy} className="btn-primary">
            {busy ? <Spinner /> : <ClipboardCopy size={15} />} Copy
          </button>
        </>
      }
    >
      <select value={from} onChange={(e) => setFrom(e.target.value)} className="input-select w-full">
        <option value="">Select…</option>
        {list.map((s) => (
          <option key={s.bom_id!} value={s.bom_id!}>
            {s.order_no} · {s.style_no} — {s.description ?? ''} ({s.bom_no} Rev {s.revision_no})
          </option>
        ))}
      </select>
      <ErrorBox text={error} className="mt-3" />
    </Modal>
  )
}

/* ---------- Estimated vs actual consumption ---------- */
function ActualCard({
  b,
  lines,
  qb,
  canActual,
  canCmt,
  calc,
  mc,
  sc,
  onSaved,
  onError,
}: {
  b: Bom
  lines: BomLine[]
  qb: BomStyle['qty_breakdown']
  canActual: boolean
  canCmt: boolean
  calc: ReturnType<typeof costCalc>
  mc: string
  sc: string
  onSaved: () => void
  onError: (m: string) => void
}) {
  const [vals, setVals] = useState<Record<string, { q: string; n: string }>>({})
  const [cmt, setCmt] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    setVals(Object.fromEntries(b.lines.map((l) => [l.id!, { q: l.actual_qty == null ? '' : String(l.actual_qty), n: l.actual_note ?? '' }])))
    setCmt(b.cost?.actual_cmt_cost == null ? '' : String(b.cost.actual_cmt_cost))
    setEditing(false)
  }, [b])
  async function save() {
    setBusy(true)
    try {
      await saveActuals(
        b.id,
        b.lines.map((l) => ({ id: l.id!, actual_qty: vals[l.id!]?.q === '' ? null : Number(vals[l.id!]?.q), actual_note: vals[l.id!]?.n || null })),
        canCmt && cmt !== '' ? Number(cmt) : null,
      )
      onSaved()
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card
      title="Estimated vs actual consumption"
      subtitle="Fills automatically when Store issues material to cutting for this style (Inventory → Issue). You can also enter it by hand."
      action={
        canActual &&
        (editing ? (
          <div className="flex gap-2">
            <button onClick={() => setEditing(false)} className="btn-ghost !py-1.5 text-sm">
              Cancel
            </button>
            <button onClick={save} disabled={busy} className="btn-primary !py-1.5 text-sm">
              {busy && <Spinner />} Save actuals
            </button>
          </div>
        ) : (
          <button onClick={() => setEditing(true)} className="btn-ghost !py-1.5 text-sm">
            Enter actuals
          </button>
        ))
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="text-left text-xs text-text-muted">
              <th className="py-2 font-medium">Material</th>
              <th className="py-2 text-right font-medium">Required</th>
              <th className="py-2 text-right font-medium">Actual</th>
              <th className="py-2 text-right font-medium">Variance</th>
              <th className="py-2 pl-3 font-medium">Note</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const x = lineCalc(l, qb)
              const v = vals[l.id!] ?? { q: '', n: '' }
              const var_ = v.q === '' ? null : Number(v.q) - x.required
              return (
                <tr key={l.id} className="border-t border-linen-200">
                  <td className="py-2 font-medium text-text-strong">{l.item_name}</td>
                  <td className="py-2 text-right tabular-nums">
                    {fmtQty(x.required, 3)} {l.uom}
                  </td>
                  <td className="py-2 text-right">
                    {editing ? (
                      <input type="number" min={0} value={v.q} onChange={(e) => setVals((s) => ({ ...s, [l.id!]: { ...v, q: e.target.value } }))} className="input !w-28 !px-2 !py-1 text-right text-sm" />
                    ) : (
                      <span className="tabular-nums">{v.q === '' ? '—' : fmtQty(Number(v.q), 3)}</span>
                    )}
                  </td>
                  <td className={`py-2 text-right font-semibold tabular-nums ${var_ == null ? '' : var_ > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                    {var_ == null ? '—' : `${var_ > 0 ? '+' : ''}${fmtQty(var_, 3)} (${x.required ? ((var_ / x.required) * 100).toFixed(1) : '0'}%)`}
                  </td>
                  <td className="py-2 pl-3">
                    {editing ? (
                      <input value={v.n} onChange={(e) => setVals((s) => ({ ...s, [l.id!]: { ...v, n: e.target.value } }))} className="input !py-1 text-sm" placeholder="e.g. marker 80% vs 84%" />
                    ) : (
                      <span className="text-xs text-text-muted">{v.n || ''}</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {canCmt && (
        <div className="mt-4 grid gap-3 rounded-xl bg-white p-3 text-sm ring-1 ring-linen-200 sm:grid-cols-3">
          <div>
            <p className="text-xs text-text-muted">Actual CMT & other / pc ({mc})</p>
            {editing ? <input type="number" min={0} value={cmt} onChange={(e) => setCmt(e.target.value)} placeholder={String(calc.cmt)} className="input mt-1 !py-1.5" /> : <p className="font-semibold tabular-nums">{cmt === '' ? `— (est. ${calc.cmt})` : cmt}</p>}
          </div>
          <div>
            <p className="text-xs text-text-muted">Cost / pc — estimated → actual</p>
            <p className="font-semibold tabular-nums">
              {money(calc.costSell, sc)} → {money(calc.actualCostSell, sc)}
            </p>
          </div>
          <div>
            <p className="text-xs text-text-muted">Gross margin — estimated → actual</p>
            <p className="font-semibold tabular-nums">
              {calc.gmPct == null ? '—' : `${calc.gmPct.toFixed(1)}%`} → {calc.actualGmPct == null ? '—' : `${calc.actualGmPct.toFixed(1)}%`}
            </p>
            {!calc.actualComplete && <p className="text-[11px] text-orange-700">Partly estimated until all actuals are entered</p>}
          </div>
        </div>
      )}
    </Card>
  )
}
