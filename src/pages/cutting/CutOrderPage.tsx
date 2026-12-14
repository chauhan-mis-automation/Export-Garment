import { AlertTriangle, ArrowLeft, CheckCircle2, Plus, Printer, Scissors, Send, Trash2, XCircle } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Pill } from '../../components/purchase/Bits'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { Card, ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatDate, todayISO } from '../../lib/enquiries'
import {
  CUT_DEFECTS,
  CUT_EDIT_ROLES,
  CUT_QC_ROLES,
  CUT_STATUSES,
  QC_STATUSES,
  cancelCutOrder,
  cuttingQc,
  fetchBundles,
  fetchCutDefects,
  fetchCutEvents,
  fetchCutOrder,
  fetchIssuedRolls,
  fetchLays,
  fetchLines,
  fetchProdStyles,
  handoverBundles,
  nf,
  notifyProdChanged,
  postCutting,
  saveLays,
  type Bundle,
  type CutDefect,
  type CutEvent,
  type CutOrder,
  type Line,
  type ProdStyle,
} from '../../lib/production'

type LayRow = { batch_id: string; roll_no: string; lot_no: string; shade: string; plies: string; fabric_used: string; end_bits: string; remarks: string }
type Roll = Awaited<ReturnType<typeof fetchIssuedRolls>>[number]

export default function CutOrderPage() {
  const { id } = useParams()
  const { profile } = useAuth()
  const role = profile?.role?.code ?? ''
  const canCut = CUT_EDIT_ROLES.includes(role)
  const canQc = CUT_QC_ROLES.includes(role)
  const { toast, show } = useToast()
  const [c, setC] = useState<CutOrder | null>(null)
  const [s, setS] = useState<ProdStyle | null>(null)
  const [lays, setLays] = useState<LayRow[]>([])
  const [savedLays, setSavedLays] = useState(0)
  const [rolls, setRolls] = useState<Roll[]>([])
  const [bundles, setBundles] = useState<Bundle[]>([])
  const [defects, setDefects] = useState<CutDefect[]>([])
  const [events, setEvents] = useState<CutEvent[]>([])
  const [lines, setLines] = useState<Line[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [post, setPost] = useState<{ cut_date: string; fabric_used: string; remnant_qty: string; bundle_size: string; remarks: string; sizes: Record<string, { cut: string; rej: string }> }>({ cut_date: todayISO(), fabric_used: '', remnant_qty: '', bundle_size: '20', remarks: '', sizes: {} })
  const [qc, setQc] = useState<{ remarks: string; defects: { defect: string; qty: string; remarks: string }[] }>({ remarks: '', defects: [] })
  const [sel, setSel] = useState<string[]>([])
  const [line, setLine] = useState('')

  const load = useCallback(async () => {
    const co = await fetchCutOrder(id!)
    setC(co)
    if (co) {
      const [styles, l, b, d, e, ln, r] = await Promise.all([fetchProdStyles(), fetchLays(co.id), fetchBundles({ cutOrderId: co.id }), fetchCutDefects(co.id), fetchCutEvents(co.id), fetchLines(), fetchIssuedRolls(co.order_style_id).catch(() => [])])
      setS(styles.find((x) => x.order_style_id === co.order_style_id) ?? null)
      setSavedLays(l.filter((x) => Number(x.plies) > 0).length)
      setLays(l.map((x) => ({ batch_id: x.batch_id ?? '', roll_no: x.roll_no ?? '', lot_no: x.lot_no ?? '', shade: x.shade ?? '', plies: String(x.plies), fabric_used: x.fabric_used != null ? String(x.fabric_used) : '', end_bits: x.end_bits != null ? String(x.end_bits) : '', remarks: x.remarks ?? '' })))
      setBundles(b)
      setDefects(d)
      setEvents(e)
      setLines(ln)
      setRolls(r)
      setPost((p) => ({
        ...p,
        bundle_size: String(co.bundle_size),
        fabric_used: l.reduce((t, x) => t + (Number(x.fabric_used) || 0), 0) ? String(l.reduce((t, x) => t + (Number(x.fabric_used) || 0), 0)) : '',
        sizes: Object.fromEntries(co.output.map((o) => [o.size, { cut: String(o.cut_qty || o.planned_qty), rej: String(o.rejected_qty || 0) }])),
      }))
    }
    setLoading(false)
  }, [id])
  useEffect(() => {
    load()
  }, [load])

  const sizeOrder = useMemo(() => (s ? [...(c?.output ?? [])].sort((a, b) => s.sizes.indexOf(a.size) - s.sizes.indexOf(b.size)) : (c?.output ?? [])), [c, s])
  if (loading) return <FullPageLoader />
  if (!c) return <p className="py-16 text-center text-text-muted">Cut order not found.</p>

  const pre = c.status === 'planned' || c.status === 'spreading'
  const tot = c.output.reduce((a, o) => ({ planned: a.planned + o.planned_qty, cut: a.cut + o.cut_qty, rej: a.rej + o.rejected_qty }), { planned: 0, cut: 0, rej: 0 })
  const good = tot.cut - tot.rej
  const layPlies = lays.reduce((t, l) => t + (Number(l.plies) || 0), 0)
  const shades = new Set(lays.filter((l) => Number(l.plies) > 0).map((l) => `${l.shade}|${l.lot_no}`))
  const ratioSum = Object.values(c.ratio).reduce((a, b) => a + b, 0)
  const plannedCons = c.marker_length && ratioSum ? c.marker_length / ratioSum : null
  const actualCons = c.fabric_used && good ? c.fabric_used / good : null
  const waiting = bundles.filter((b) => b.status === 'cut')

  async function run(key: string, fn: () => Promise<unknown>, msg: string) {
    setBusy(key)
    setErr(null)
    try {
      await fn()
      show('success', msg)
      notifyProdChanged()
      await load()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Link to="/cutting" className="btn-ghost !px-2.5" aria-label="Back">
            <ArrowLeft size={18} />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-xl font-semibold text-ink-900">{c.cut_no}</h2>
              <Pill list={CUT_STATUSES} value={c.status} />
              {!pre && c.status !== 'cancelled' && <Pill list={QC_STATUSES} value={c.qc_status} />}
            </div>
            <p className="mt-1 text-sm text-text-muted">
              {s?.buyer_name} · {s?.order_no} · {s?.style_no} — {s?.description} · <b className="text-text-strong">{c.color}</b> · ex-factory {formatDate(s?.ex_factory_date ?? null)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {bundles.length > 0 && (
            <button onClick={() => window.open(`/cutting/tickets?cut=${c.id}`, '_blank')} className="btn-ghost">
              <Printer size={16} /> Bundle tickets
            </button>
          )}
          {pre && canCut && (
            <button
              onClick={() => {
                const r = prompt('Why cancel this cut order?')
                if (r) run('cancel', () => cancelCutOrder(c.id, r), 'Cut order cancelled')
              }}
              className="btn-ghost text-red-700"
            >
              <XCircle size={16} /> Cancel
            </button>
          )}
        </div>
      </div>

      <ErrorBox text={err} />

      {/* Plan vs actual */}
      <Card title="Size-wise plan vs actual" subtitle={`Ratio ${Object.entries(c.ratio).map(([k, v]) => `${k}:${v}`).join(' ')} × ${c.plies} plies · marker ${c.marker_ref ?? '—'}${c.marker_length ? ` · ${c.marker_length} m` : ''}${c.marker_width ? ` · ${c.marker_width}` : ''}${c.marker_efficiency ? ` · ${c.marker_efficiency}% eff.` : ''}`}>
        <div className="overflow-x-auto">
          <table className="text-sm">
            <thead>
              <tr className="text-xs text-text-muted">
                <th className="pr-6 text-left font-medium" />
                {sizeOrder.map((o) => (
                  <th key={o.size} className="px-3 text-right font-semibold text-text-strong">
                    {o.size}
                  </th>
                ))}
                <th className="pl-6 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="py-1 pr-6 text-text-muted">Planned</td>
                {sizeOrder.map((o) => (
                  <td key={o.size} className="px-3 text-right tabular-nums">
                    {nf(o.planned_qty)}
                  </td>
                ))}
                <td className="pl-6 text-right font-semibold tabular-nums">{nf(tot.planned)}</td>
              </tr>
              {!pre && (
                <>
                  <tr>
                    <td className="py-1 pr-6 text-text-muted">Cut</td>
                    {sizeOrder.map((o) => (
                      <td key={o.size} className="px-3 text-right tabular-nums">
                        {nf(o.cut_qty)}
                      </td>
                    ))}
                    <td className="pl-6 text-right font-semibold tabular-nums">{nf(tot.cut)}</td>
                  </tr>
                  <tr>
                    <td className="py-1 pr-6 text-text-muted">Rejected</td>
                    {sizeOrder.map((o) => (
                      <td key={o.size} className={`px-3 text-right tabular-nums ${o.rejected_qty ? 'text-red-700' : ''}`}>
                        {nf(o.rejected_qty)}
                      </td>
                    ))}
                    <td className="pl-6 text-right font-semibold tabular-nums text-red-700">{nf(tot.rej)}</td>
                  </tr>
                  <tr className="border-t border-linen-200">
                    <td className="py-1 pr-6 font-semibold">Good · vs plan</td>
                    {sizeOrder.map((o) => {
                      const d = o.cut_qty - o.rejected_qty - o.planned_qty
                      return (
                        <td key={o.size} className="px-3 text-right tabular-nums">
                          <b>{nf(o.cut_qty - o.rejected_qty)}</b> <span className={`text-xs ${d < 0 ? 'text-red-700' : d > 0 ? 'text-orange-700' : 'text-emerald-700'}`}>{d === 0 ? '✓' : `${d > 0 ? '+' : ''}${d}`}</span>
                        </td>
                      )
                    })}
                    <td className="pl-6 text-right font-semibold tabular-nums">{nf(good)}</td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
        {!pre && (
          <div className="mt-4 grid gap-3 text-sm sm:grid-cols-4">
            <Stat label="Fabric used" value={c.fabric_used != null ? `${nf(c.fabric_used, 2)} m` : '—'} />
            <Stat label="Consumption / pc" value={actualCons ? `${actualCons.toFixed(3)} m` : '—'} sub={plannedCons ? `marker ${plannedCons.toFixed(3)} m` : undefined} warn={!!(actualCons && plannedCons && actualCons > plannedCons * 1.03)} />
            <Stat label="Rejection" value={tot.cut ? `${((tot.rej / tot.cut) * 100).toFixed(1)}%` : '—'} warn={tot.cut > 0 && tot.rej / tot.cut > 0.02} />
            <Stat label="Remnant (return to store)" value={c.remnant_qty != null ? `${nf(c.remnant_qty, 2)} m` : '—'} sub={c.remnant_qty ? 'Store: Inventory → Issue / return' : undefined} />
          </div>
        )}
      </Card>

      {/* Lay / spreading */}
      <Card
        title="Lay / spreading (roll-wise)"
        subtitle={rolls.length ? `${rolls.length} roll(s) issued from store for this style` : 'No fabric rolls issued from store for this style yet — Store: Inventory → Issue material'}
      >
        {pre && canCut ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-text-muted uppercase">
                    <th className="py-2 font-medium">Roll (issued)</th>
                    <th className="py-2 font-medium">Roll / lot / shade</th>
                    <th className="py-2 text-right font-medium">Plies</th>
                    <th className="py-2 text-right font-medium">Fabric used (m)</th>
                    <th className="py-2 text-right font-medium">End bits (m)</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {lays.map((l, i) => {
                    const set = (patch: Partial<LayRow>) => setLays((x) => x.map((y, j) => (j === i ? { ...y, ...patch } : y)))
                    return (
                      <tr key={i} className="border-t border-linen-200">
                        <td className="py-1.5 pr-2">
                          <select
                            value={l.batch_id}
                            onChange={(e) => {
                              const r = rolls.find((x) => x.batch_id === e.target.value)
                              set({ batch_id: e.target.value, roll_no: r?.roll_no ?? l.roll_no, lot_no: r?.lot_no ?? l.lot_no, shade: r?.shade ?? l.shade })
                            }}
                            className="input-select !w-56 !py-1.5 text-sm"
                          >
                            <option value="">— manual —</option>
                            {rolls.map((r) => (
                              <option key={r.batch_id} value={r.batch_id}>
                                {r.roll_no ?? '—'} · {r.shade ?? '—'} · {nf(r.issued, 1)} m
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-1.5 pr-2">
                          <div className="flex gap-1">
                            <input value={l.roll_no} onChange={(e) => set({ roll_no: e.target.value })} placeholder="Roll" className="input !w-20 !px-2 !py-1.5 text-sm" />
                            <input value={l.lot_no} onChange={(e) => set({ lot_no: e.target.value })} placeholder="Lot" className="input !w-20 !px-2 !py-1.5 text-sm" />
                            <input value={l.shade} onChange={(e) => set({ shade: e.target.value })} placeholder="Shade" className="input !w-16 !px-2 !py-1.5 text-sm" />
                          </div>
                        </td>
                        <td className="py-1.5 text-right">
                          <input type="number" min={0} value={l.plies} onChange={(e) => set({ plies: e.target.value })} className="input !w-20 !py-1.5 text-right text-sm" />
                        </td>
                        <td className="py-1.5 text-right">
                          <input type="number" min={0} step="any" value={l.fabric_used} onChange={(e) => set({ fabric_used: e.target.value })} className="input !w-24 !py-1.5 text-right text-sm" />
                        </td>
                        <td className="py-1.5 text-right">
                          <input type="number" min={0} step="any" value={l.end_bits} onChange={(e) => set({ end_bits: e.target.value })} className="input !w-20 !py-1.5 text-right text-sm" />
                        </td>
                        <td className="py-1.5 text-right">
                          <button onClick={() => setLays((x) => x.filter((_, j) => j !== i))} className="text-red-600" aria-label="Remove">
                            <Trash2 size={15} />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button onClick={() => setLays((x) => [...x, { batch_id: '', roll_no: '', lot_no: '', shade: '', plies: '', fabric_used: '', end_bits: '', remarks: '' }])} className="btn-ghost !py-1.5 text-sm">
                <Plus size={14} /> Add roll
              </button>
              <span className={`text-sm ${layPlies && layPlies !== c.plies ? 'font-semibold text-orange-700' : 'text-text-muted'}`}>
                {layPlies} of {c.plies} plies
              </span>
              <button
                onClick={() => run('lays', () => saveLays({ cut_order_id: c.id, lays: lays.map((l) => ({ ...l, batch_id: l.batch_id || null })) }), 'Lay details saved')}
                disabled={busy !== null}
                className="btn-primary ml-auto !py-1.5 text-sm"
              >
                {busy === 'lays' && <Spinner />} Save lays
              </button>
            </div>
            {shades.size > 1 && (
              <p className="mt-3 flex items-start gap-2 rounded-xl bg-orange-50 px-3 py-2 text-sm text-orange-800">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" /> Different shades / lots in this lay. Bundles will be made shade-wise so one garment never mixes shades.
              </p>
            )}
          </>
        ) : lays.length === 0 ? (
          <p className="text-sm text-text-muted">No lay details.</p>
        ) : (
          <table className="text-sm">
            <tbody>
              {lays.map((l, i) => (
                <tr key={i} className="border-t border-linen-200">
                  <td className="py-1.5 pr-6">Lay {i + 1}</td>
                  <td className="py-1.5 pr-6">
                    Roll {l.roll_no || '—'} · Lot {l.lot_no || '—'} · Shade <b>{l.shade || '—'}</b>
                  </td>
                  <td className="py-1.5 pr-6 text-right tabular-nums">{l.plies} plies</td>
                  <td className="py-1.5 pr-6 text-right tabular-nums">{l.fabric_used ? `${l.fabric_used} m` : ''}</td>
                  <td className="py-1.5 text-right tabular-nums text-text-muted">{l.end_bits ? `end bits ${l.end_bits} m` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {/* Post cutting */}
      {pre && canCut && (
        <Card title="Post cutting" subtitle="Actual cut and rejected pieces size-wise. Bundles are numbered on save.">
          <div className="overflow-x-auto">
            <table className="text-sm">
              <thead>
                <tr className="text-xs text-text-muted">
                  <th className="pr-4 text-left font-medium" />
                  {sizeOrder.map((o) => (
                    <th key={o.size} className="px-1 text-center font-semibold text-text-strong">
                      {o.size}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="pr-4 text-xs text-text-muted">Cut qty</td>
                  {sizeOrder.map((o) => (
                    <td key={o.size} className="px-1 py-1">
                      <input
                        type="number"
                        min={0}
                        value={post.sizes[o.size]?.cut ?? ''}
                        onChange={(e) => setPost((p) => ({ ...p, sizes: { ...p.sizes, [o.size]: { ...p.sizes[o.size], cut: e.target.value } } }))}
                        className="input !w-20 !px-2 !py-1.5 text-center text-sm"
                      />
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="pr-4 text-xs text-text-muted">Rejected</td>
                  {sizeOrder.map((o) => (
                    <td key={o.size} className="px-1 py-1">
                      <input
                        type="number"
                        min={0}
                        value={post.sizes[o.size]?.rej ?? ''}
                        onChange={(e) => setPost((p) => ({ ...p, sizes: { ...p.sizes, [o.size]: { ...p.sizes[o.size], rej: e.target.value } } }))}
                        className="input !w-20 !px-2 !py-1.5 text-center text-sm"
                      />
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-5">
            <Field label="Cut date">
              <input type="date" value={post.cut_date} onChange={(e) => setPost({ ...post, cut_date: e.target.value })} className="input" />
            </Field>
            <Field label="Fabric used (m)">
              <input type="number" min={0} step="any" value={post.fabric_used} onChange={(e) => setPost({ ...post, fabric_used: e.target.value })} className="input" />
            </Field>
            <Field label="Remnant (m)" hint="Balance to return to store">
              <input type="number" min={0} step="any" value={post.remnant_qty} onChange={(e) => setPost({ ...post, remnant_qty: e.target.value })} className="input" />
            </Field>
            <Field label="Bundle size">
              <input type="number" min={1} value={post.bundle_size} onChange={(e) => setPost({ ...post, bundle_size: e.target.value })} className="input" />
            </Field>
            <Field label="Remarks">
              <input value={post.remarks} onChange={(e) => setPost({ ...post, remarks: e.target.value })} className="input" />
            </Field>
          </div>
          <div className="mt-4 flex justify-end">
            <button
              onClick={() =>
                (savedLays > 0 ||
                  confirm('No lays are saved yet — bundles will not carry roll shade / lot, so shade control is lost.\n\nPress Cancel, fill “Lay / spreading” and click “Save lays” first.\nPress OK to post anyway.')) &&
                run(
                  'post',
                  () => postCutting({ cut_order_id: c.id, ...post, sizes: Object.entries(post.sizes).map(([size, v]) => ({ size, cut_qty: Number(v.cut) || 0, rejected_qty: Number(v.rej) || 0 })) }),
                  'Cutting posted — bundles created',
                )
              }
              disabled={busy !== null}
              className="btn-primary"
            >
              {busy === 'post' ? <Spinner /> : <Scissors size={16} />} Post cutting & make bundles
            </button>
          </div>
        </Card>
      )}

      {/* QC */}
      {!pre && c.status !== 'cancelled' && (
        <Card title="Cutting QC" subtitle={c.qc_at ? `${QC_STATUSES.find((x) => x.value === c.qc_status)?.label} · ${new Date(c.qc_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}${c.qc_remarks ? ` · ${c.qc_remarks}` : ''}` : 'Check panels (size, notches, shade, holes) before sending to sewing'}>
          {defects.length > 0 && (
            <ul className="mb-3 space-y-1 text-sm">
              {defects.map((d) => (
                <li key={d.id}>
                  <b>{d.defect}</b> · {d.qty} pcs {d.remarks && <span className="text-text-muted">· {d.remarks}</span>}
                </li>
              ))}
            </ul>
          )}
          {canQc && c.qc_status !== 'passed' && (
            <div className="space-y-3">
              {qc.defects.map((d, i) => (
                <div key={i} className="flex flex-wrap gap-2">
                  <select value={d.defect} onChange={(e) => setQc((x) => ({ ...x, defects: x.defects.map((y, j) => (j === i ? { ...y, defect: e.target.value } : y)) }))} className="input-select !w-56 !py-1.5 text-sm">
                    <option value="">Defect…</option>
                    {CUT_DEFECTS.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                  <input type="number" min={0} value={d.qty} onChange={(e) => setQc((x) => ({ ...x, defects: x.defects.map((y, j) => (j === i ? { ...y, qty: e.target.value } : y)) }))} placeholder="Pcs" className="input !w-20 !py-1.5 text-sm" />
                  <input value={d.remarks} onChange={(e) => setQc((x) => ({ ...x, defects: x.defects.map((y, j) => (j === i ? { ...y, remarks: e.target.value } : y)) }))} placeholder="Remark" className="input !w-64 !py-1.5 text-sm" />
                </div>
              ))}
              <button onClick={() => setQc((x) => ({ ...x, defects: [...x.defects, { defect: '', qty: '', remarks: '' }] }))} className="btn-ghost !py-1.5 text-sm">
                <Plus size={14} /> Add defect
              </button>
              <div className="flex flex-wrap gap-2">
                <input value={qc.remarks} onChange={(e) => setQc({ ...qc, remarks: e.target.value })} className="input flex-1" placeholder="QC remarks (required if failed)" />
                <button onClick={() => run('qcf', () => cuttingQc({ cut_order_id: c.id, passed: false, ...qc }), 'QC failed — cutting team notified')} disabled={busy !== null} className="btn-ghost text-red-700">
                  <XCircle size={16} /> Fail
                </button>
                <button onClick={() => run('qcp', () => cuttingQc({ cut_order_id: c.id, passed: true, ...qc }), 'QC passed — bundles can go to sewing')} disabled={busy !== null} className="btn-primary !bg-emerald-600">
                  <CheckCircle2 size={16} /> Pass
                </button>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Bundles */}
      {bundles.length > 0 && (
        <Card title={`Bundles (${bundles.length})`} subtitle={`${waiting.length} waiting · ${bundles.filter((b) => b.status !== 'cut').length} with sewing`}>
          {canCut && waiting.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <select value={line} onChange={(e) => setLine(e.target.value)} className="input-select !py-1.5 text-sm">
                <option value="">Sewing line…</option>
                {lines
                  .filter((l) => l.is_active && l.line_type === 'sewing')
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
              </select>
              <button
                onClick={() => {
                  if (!line) return setErr('Select the sewing line')
                  if (!sel.length) return setErr('Tick the bundles to hand over')
                  run('hand', () => handoverBundles(sel, line), `${sel.length} bundle(s) handed to sewing`).then(() => setSel([]))
                }}
                disabled={busy !== null || c.qc_status !== 'passed'}
                className="btn-primary !py-1.5 text-sm"
                title={c.qc_status !== 'passed' ? 'Cutting QC must pass first' : ''}
              >
                {busy === 'hand' ? <Spinner /> : <Send size={14} />} Hand over {sel.length ? `${sel.length} bundle(s) · ${bundles.filter((b) => sel.includes(b.id)).reduce((t, b) => t + b.qty, 0)} pcs` : ''}
              </button>
              {c.qc_status !== 'passed' && <span className="text-xs text-marigold-600">Cutting QC must pass before handover</span>}
              {sel.length > 0 && (
                <button onClick={() => window.open(`/cutting/tickets?ids=${sel.join(',')}`, '_blank')} className="btn-ghost ml-auto !py-1.5 text-sm">
                  <Printer size={14} /> Print selected tickets
                </button>
              )}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-sm">
              <thead>
                <tr className="text-left text-xs text-text-muted uppercase">
                  <th className="w-8 py-2">
                    <input type="checkbox" checked={waiting.length > 0 && sel.length === waiting.length} onChange={(e) => setSel(e.target.checked ? waiting.map((b) => b.id) : [])} aria-label="Select all" />
                  </th>
                  <th className="py-2 font-medium">Bundle</th>
                  <th className="py-2 font-medium">Size</th>
                  <th className="py-2 font-medium">Shade · lot</th>
                  <th className="py-2 pr-6 text-right font-medium">Qty</th>
                  <th className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {bundles.map((b) => (
                  <tr key={b.id} className="border-t border-linen-200">
                    <td className="py-1.5">{b.status === 'cut' && <input type="checkbox" checked={sel.includes(b.id)} onChange={(e) => setSel((x) => (e.target.checked ? [...x, b.id] : x.filter((y) => y !== b.id)))} aria-label="Select" />}</td>
                    <td className="py-1.5 font-mono text-[13px]">{b.bundle_no}</td>
                    <td className="py-1.5 font-semibold">{b.size}</td>
                    <td className="py-1.5 text-xs">
                      {b.shade ?? '—'} · {b.lot_no ?? '—'}
                    </td>
                    <td className="py-1.5 pr-6 text-right tabular-nums">{b.qty}</td>
                    <td className="py-1.5 text-xs">{b.status === 'cut' ? <span className="text-marigold-600">Waiting</span> : b.status === 'issued' ? `With ${b.line?.name}` : `Sewn · ${b.line?.name}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {events.length > 0 && (
        <Card title="History">
          <ul className="space-y-1.5 text-sm">
            {events.map((e) => (
              <li key={e.id}>
                <b className="capitalize">{e.event.replace('_', ' ')}</b> {e.note && `· ${e.note}`}{' '}
                <span className="text-xs text-text-muted">
                  · {new Date(e.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} · {e.by?.full_name}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Toast toast={toast} />
    </div>
  )
}

function Stat({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <div className={`rounded-xl p-3 ring-1 ${warn ? 'bg-orange-50 ring-orange-200' : 'bg-white ring-linen-200'}`}>
      <p className="text-xs text-text-muted">{label}</p>
      <p className={`font-semibold tabular-nums ${warn ? 'text-orange-800' : ''}`}>{value}</p>
      {sub && <p className="text-[11px] text-text-muted">{sub}</p>}
    </div>
  )
}
