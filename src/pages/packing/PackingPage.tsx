import { AlertCircle, Boxes, Download, FileText, Package, PackageOpen, QrCode, RefreshCw, Save } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Empty, Tabs, Th } from '../../components/purchase/Bits'
import Modal from '../../components/ui/Modal'
import { ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { todayISO } from '../../lib/enquiries'
import {
  PACK_CHANGED,
  PACK_EDIT_ROLES,
  SPEC_EDIT_ROLES,
  cbm,
  fetchCartons,
  fetchFgStock,
  fetchSpecs,
  notifyPackChanged,
  packCartons,
  saveSpec,
  sizeText,
  unpackCartons,
  type Carton,
  type FgStock,
  type PackSpec,
} from '../../lib/packing'
import { fetchProdStyles, nf, type ProdStyle } from '../../lib/production'
import { downloadCSV } from '../../lib/reports'

type Tab = 'stock' | 'cartons' | 'specs' | 'recon'

/** PDF Page 8 — Module 13: Finished Goods & Packing */
export default function PackingPage() {
  const { profile } = useAuth()
  const role = profile?.role?.code ?? ''
  const canPack = PACK_EDIT_ROLES.includes(role)
  const canSpec = SPEC_EDIT_ROLES.includes(role)
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'stock'
  const { toast, show } = useToast()
  const [stock, setStock] = useState<FgStock[]>([])
  const [cartons, setCartons] = useState<Carton[]>([])
  const [specs, setSpecs] = useState<PackSpec[]>([])
  const [styles, setStyles] = useState<ProdStyle[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [orderF, setOrderF] = useState(params.get('order') ?? '')
  const [statusF, setStatusF] = useState('')
  const [sel, setSel] = useState<string[]>([])
  const [packFor, setPackFor] = useState<{ style: ProdStyle; color: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [a, b, c, d] = await Promise.all([fetchFgStock(), fetchCartons(), fetchSpecs(), fetchProdStyles()])
      setStock(a)
      setCartons(b)
      setSpecs(c)
      setStyles(d)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load')
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    load()
    window.addEventListener(PACK_CHANGED, load)
    return () => window.removeEventListener(PACK_CHANGED, load)
  }, [load])

  const sm = useMemo(() => new Map(styles.map((s) => [s.order_style_id, s])), [styles])
  const orders = useMemo(() => Array.from(new Map(styles.map((s) => [s.order_id, { id: s.order_id, no: s.order_no, buyer: s.buyer_name }])).values()), [styles])
  // style × colour groups for FG stock
  const groups = useMemo(() => {
    const m = new Map<string, { style: ProdStyle; color: string; rows: FgStock[] }>()
    styles.forEach((s) => s.colors.forEach((c) => m.set(s.order_style_id + '|' + c, { style: s, color: c, rows: [] })))
    stock.forEach((r) => m.get(r.order_style_id + '|' + r.color)?.rows.push(r))
    return [...m.values()].filter((g) => (!orderF || g.style.order_id === orderF) && (g.rows.length || cartons.some((c) => c.order_style_id === g.style.order_style_id)))
  }, [styles, stock, cartons, orderF])
  const cartonList = cartons.filter((c) => (!orderF || c.order_id === orderF) && (!statusF || c.status === statusF))
  const totals = (xs: Carton[]) => ({ n: xs.length, pcs: xs.reduce((a, c) => a + c.qty, 0), nw: xs.reduce((a, c) => a + (Number(c.net_wt_kg) || 0), 0), gw: xs.reduce((a, c) => a + (Number(c.gross_wt_kg) || 0), 0), cbm: xs.reduce((a, c) => a + cbm(c), 0) })
  const t = totals(cartonList)

  const tabs: [Tab, string][] = [
    ['stock', 'FG stock'],
    ['cartons', `Cartons (${cartons.length})`],
    ['recon', 'Packed vs pending'],
    ['specs', 'Packing instructions'],
  ]

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Finished goods & packing</h2>
          <p className="mt-1 text-sm text-text-muted">
            FG inward → carton packing (solid / ratio) → carton QR labels → packing list → shipment · {nf(cartons.length)} cartons · {nf(cartons.reduce((a, c) => a + c.qty, 0))} pcs packed
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select value={orderF} onChange={(e) => setOrderF(e.target.value)} className="input-select !w-64">
            <option value="">All orders</option>
            {orders.map((o) => (
              <option key={o.id} value={o.id}>
                {o.no} · {o.buyer}
              </option>
            ))}
          </select>
          <button onClick={load} className="btn-ghost" aria-label="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          {orderF && (
            <button onClick={() => window.open(`/packing/list?order=${orderF}`, '_blank')} className="btn-primary">
              <FileText size={16} /> Packing list
            </button>
          )}
        </div>
      </div>
      <Tabs tabs={tabs} value={tab} onChange={(x) => setParams({ tab: x, ...(orderF ? { order: orderF } : {}) }, { replace: true })} />
      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={17} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {loading ? (
        <div className="h-40 animate-pulse rounded-xl bg-linen-200/60" />
      ) : (
        <>
          {tab === 'stock' &&
            (groups.length === 0 ? (
              <Empty text="No finished goods yet. Finishing → Stage-wise WIP → FG inward." />
            ) : (
              <div className="space-y-4">
                {groups.map((g) => {
                  const rows = g.style.sizes.map((z) => g.rows.find((r) => r.size === z) ?? { size: z, order_qty: g.style.qty_breakdown[g.color]?.[z] ?? 0, inward_qty: 0, packed_qty: 0, loose_qty: 0 })
                  const sum = (k: 'order_qty' | 'inward_qty' | 'packed_qty' | 'loose_qty') => rows.reduce((a, r) => a + Number(r[k]), 0)
                  return (
                    <div key={g.style.order_style_id + g.color} className="overflow-x-auto rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm">
                          <b className="font-mono">
                            {g.style.order_no} · {g.style.style_no}
                          </b>{' '}
                          · <b>{g.color}</b> · {g.style.buyer_name}
                        </p>
                        {canPack && sum('loose_qty') > 0 && (
                          <button onClick={() => setPackFor({ style: g.style, color: g.color })} className="btn-primary ml-auto !py-1.5 text-sm">
                            <Package size={14} /> Pack cartons
                          </button>
                        )}
                      </div>
                      <table className="mt-2 text-sm">
                        <thead>
                          <tr className="text-xs text-text-muted">
                            <th className="pr-6 text-left font-medium" />
                            {g.style.sizes.map((z) => (
                              <th key={z} className="px-3 text-right font-semibold text-text-strong">
                                {z}
                              </th>
                            ))}
                            <th className="pl-6 text-right font-medium">Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(
                            [
                              ['Order qty', 'order_qty', ''],
                              ['FG inward', 'inward_qty', ''],
                              ['Packed in cartons', 'packed_qty', ''],
                              ['Loose FG (to pack)', 'loose_qty', 'font-semibold text-emerald-700'],
                            ] as const
                          ).map(([l, k, cls]) => (
                            <tr key={k} className="border-t border-linen-200">
                              <td className="py-1 pr-6 text-text-muted">{l}</td>
                              {rows.map((r) => (
                                <td key={r.size} className={`px-3 py-1 text-right tabular-nums ${cls}`}>
                                  {nf(Number(r[k]))}
                                </td>
                              ))}
                              <td className={`py-1 pl-6 text-right font-semibold tabular-nums ${cls}`}>{nf(sum(k))}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                })}
              </div>
            ))}

          {tab === 'cartons' && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <select value={statusF} onChange={(e) => setStatusF(e.target.value)} className="input-select">
                  <option value="">All cartons</option>
                  <option value="packed">Packed (not in a shipment)</option>
                  <option value="allocated">Allocated to shipment</option>
                  <option value="shipped">Shipped</option>
                </select>
                <span className="text-sm text-text-muted">
                  {t.n} cartons · {nf(t.pcs)} pcs · NW {nf(t.nw, 1)} kg · GW {nf(t.gw, 1)} kg · {t.cbm.toFixed(2)} CBM
                </span>
                <button
                  onClick={() =>
                    downloadCSV(
                      `Cartons_${todayISO()}.csv`,
                      ['Carton', 'Order', 'Style', 'Colour', 'Sizes', 'Qty', 'Net kg', 'Gross kg', 'L', 'W', 'H', 'CBM', 'Status', 'Packed'],
                      cartonList.map((c) => [c.carton_no, sm.get(c.order_style_id)?.order_no, sm.get(c.order_style_id)?.style_no, c.color, sizeText(c.size_qty), c.qty, c.net_wt_kg, c.gross_wt_kg, c.length_cm, c.width_cm, c.height_cm, cbm(c).toFixed(4), c.status, c.packed_date]),
                    )
                  }
                  className="btn-ghost ml-auto"
                >
                  <Download size={16} /> Export CSV
                </button>
                {sel.length > 0 && (
                  <>
                    <button onClick={() => window.open(`/packing/labels?ids=${sel.join(',')}`, '_blank')} className="btn-ghost">
                      <QrCode size={16} /> {sel.length} label(s)
                    </button>
                    {canPack && (
                      <button
                        onClick={async () => {
                          if (!confirm(`Unpack ${sel.length} carton(s)? Pieces go back to loose FG stock.`)) return
                          try {
                            await unpackCartons(sel)
                            setSel([])
                            show('success', 'Cartons unpacked')
                            notifyPackChanged()
                          } catch (e) {
                            show('error', e instanceof Error ? e.message : 'Failed')
                          }
                        }}
                        className="btn-ghost text-red-700"
                      >
                        <PackageOpen size={16} /> Unpack
                      </button>
                    )}
                  </>
                )}
              </div>
              <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
                {cartonList.length === 0 ? (
                  <Empty text="No cartons. FG stock → Pack cartons." />
                ) : (
                  <table className="w-full min-w-[980px] text-sm">
                    <thead>
                      <tr>
                        <th className="w-8 px-3">
                          <input type="checkbox" checked={sel.length > 0 && sel.length === cartonList.length} onChange={(e) => setSel(e.target.checked ? cartonList.map((c) => c.id) : [])} aria-label="Select all" />
                        </th>
                        <Th>Carton</Th>
                        <Th>Style · colour</Th>
                        <Th>Sizes</Th>
                        <Th right>Qty</Th>
                        <Th right>Net · gross kg</Th>
                        <Th>Dimensions</Th>
                        <Th>Status</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {cartonList.map((c) => (
                        <tr key={c.id} className="border-t border-linen-200">
                          <td className="px-3">
                            <input type="checkbox" checked={sel.includes(c.id)} onChange={(e) => setSel((x) => (e.target.checked ? [...x, c.id] : x.filter((y) => y !== c.id)))} aria-label="Select" />
                          </td>
                          <td className="px-3 py-2 font-mono text-[13px] whitespace-nowrap">{c.carton_no}</td>
                          <td className="px-3 py-2">
                            <span className="font-mono text-xs">{sm.get(c.order_style_id)?.style_no}</span> · {c.color}
                          </td>
                          <td className="px-3 py-2 text-xs">{sizeText(c.size_qty, sm.get(c.order_style_id)?.sizes)}</td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">{c.qty}</td>
                          <td className="px-3 py-2 text-right text-xs tabular-nums">
                            {c.net_wt_kg ?? '—'} · {c.gross_wt_kg ?? '—'}
                          </td>
                          <td className="px-3 py-2 text-xs">{c.length_cm ? `${c.length_cm}×${c.width_cm}×${c.height_cm} cm` : '—'}</td>
                          <td className="px-3 py-2 text-xs capitalize">{c.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            </>
          )}

          {tab === 'recon' && (
            <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
              <table className="w-full min-w-[980px] text-sm">
                <thead>
                  <tr>
                    <Th>Order · style · colour</Th>
                    <Th right>Order qty</Th>
                    <Th right>FG inward</Th>
                    <Th right>Packed</Th>
                    <Th right>Pending to pack</Th>
                    <Th right>Cartons</Th>
                    <Th right>Expected cartons</Th>
                    <Th right>Shipped</Th>
                  </tr>
                </thead>
                <tbody>
                  {styles
                    .filter((s) => !orderF || s.order_id === orderF)
                    .flatMap((s) =>
                      s.colors.map((col) => {
                        const ord = s.sizes.reduce((a, z) => a + (s.qty_breakdown[col]?.[z] ?? 0), 0)
                        const st = stock.filter((r) => r.order_style_id === s.order_style_id && r.color === col)
                        const cs = cartons.filter((c) => c.order_style_id === s.order_style_id && c.color === col)
                        const packed = cs.reduce((a, c) => a + c.qty, 0)
                        const spec = specs.find((x) => x.order_style_id === s.order_style_id)
                        const exp = spec ? Math.ceil(ord / spec.pcs_per_carton) : null
                        const shipped = cs.filter((c) => c.status === 'shipped').reduce((a, c) => a + c.qty, 0)
                        return (
                          <tr key={s.order_style_id + col} className="border-t border-linen-200">
                            <td className="px-3 py-2">
                              <span className="font-mono text-[13px]">
                                {s.order_no} · {s.style_no}
                              </span>{' '}
                              · {col}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">{nf(ord)}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{nf(st.reduce((a, r) => a + r.inward_qty, 0))}</td>
                            <td className="px-3 py-2 text-right font-semibold tabular-nums">{nf(packed)}</td>
                            <td className={`px-3 py-2 text-right tabular-nums ${ord - packed > 0 ? 'text-marigold-600' : 'text-emerald-700'}`}>{nf(Math.max(0, ord - packed))}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{cs.length}</td>
                            <td className="px-3 py-2 text-right text-xs text-text-muted tabular-nums">{exp != null ? `${exp} (${nf(ord)} ÷ ${spec!.pcs_per_carton})` : 'set instructions'}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{nf(shipped)}</td>
                          </tr>
                        )
                      }),
                    )}
                </tbody>
              </table>
            </section>
          )}

          {tab === 'specs' && (
            <div className="space-y-4">
              {styles
                .filter((s) => !orderF || s.order_id === orderF)
                .map((s) => (
                  <SpecCard key={s.order_style_id} style={s} spec={specs.find((x) => x.order_style_id === s.order_style_id)} canEdit={canSpec} onSaved={(m) => (show('success', m), load())} onError={(m) => show('error', m)} />
                ))}
            </div>
          )}
        </>
      )}

      <PackModal value={packFor} spec={packFor ? specs.find((x) => x.order_style_id === packFor.style.order_style_id) : undefined} stock={stock} onClose={() => setPackFor(null)} onDone={(m) => (setPackFor(null), show('success', m), notifyPackChanged())} />
      <Toast toast={toast} />
    </div>
  )
}

function SpecCard({ style, spec, canEdit, onSaved, onError }: { style: ProdStyle; spec?: PackSpec; canEdit: boolean; onSaved: (m: string) => void; onError: (m: string) => void }) {
  const blank: PackSpec = { order_style_id: style.order_style_id, wash_required: false, pcs_per_carton: 40, pack_type: 'solid', ratio: {}, polybag: '', folding: '', tags: '', carton_l_cm: null, carton_w_cm: null, carton_h_cm: null, net_wt_per_pc_kg: null, carton_tare_kg: null, marks: '', instructions: '' }
  const [f, setF] = useState<PackSpec>(spec ?? blank)
  const [busy, setBusy] = useState(false)
  useEffect(() => setF(spec ?? blank), [spec]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof PackSpec, v: unknown) => setF((x) => ({ ...x, [k]: v }))
  const ratioSum = Object.values(f.ratio).reduce((a, b) => a + (Number(b) || 0), 0)
  return (
    <div className="rounded-2xl bg-linen-50 p-5 ring-1 ring-linen-200">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <p className="text-sm">
          <b className="font-mono">
            {style.order_no} · {style.style_no}
          </b>{' '}
          — {style.description} · {nf(style.total_qty)} pcs
        </p>
        {!spec && <span className="rounded-full bg-marigold-100 px-2 text-xs text-marigold-600">not set</span>}
        {canEdit && (
          <button
            onClick={async () => {
              setBusy(true)
              try {
                if (f.pack_type === 'ratio' && ratioSum !== Number(f.pcs_per_carton)) throw new Error(`Ratio adds up to ${ratioSum}, but pcs per carton is ${f.pcs_per_carton}`)
                await saveSpec(f)
                onSaved('Packing instructions saved')
              } catch (e) {
                onError(e instanceof Error ? e.message : 'Failed')
              } finally {
                setBusy(false)
              }
            }}
            disabled={busy}
            className="btn-primary ml-auto !py-1.5 text-sm"
          >
            {busy ? <Spinner /> : <Save size={14} />} Save
          </button>
        )}
      </div>
      <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-4">
        <Field label="Pack type">
          <select value={f.pack_type} onChange={(e) => set('pack_type', e.target.value)} className="input-select w-full">
            <option value="solid">Solid (1 colour, 1 size per carton)</option>
            <option value="ratio">Ratio / assorted sizes</option>
          </select>
        </Field>
        <Field label="Pcs per carton" hint={f.pcs_per_carton ? `${style.total_qty} ÷ ${f.pcs_per_carton} ≈ ${Math.ceil(style.total_qty / f.pcs_per_carton)} cartons` : undefined}>
          <input type="number" min={1} value={f.pcs_per_carton} onChange={(e) => set('pcs_per_carton', e.target.value)} className="input" />
        </Field>
        {f.pack_type === 'ratio' && (
          <Field label={`Size ratio (= ${ratioSum})`} className="sm:col-span-2">
            <div className="flex flex-wrap gap-1">
              {style.sizes.map((z) => (
                <label key={z} className="text-center text-xs">
                  <span className="block font-semibold">{z}</span>
                  <input type="number" min={0} value={f.ratio[z] ?? ''} onChange={(e) => set('ratio', { ...f.ratio, [z]: Number(e.target.value) || 0 })} className="input !w-16 !px-2 !py-1 text-center text-sm" />
                </label>
              ))}
            </div>
          </Field>
        )}
        <Field label="Carton L × W × H (cm)">
          <div className="flex gap-1">
            {(['carton_l_cm', 'carton_w_cm', 'carton_h_cm'] as const).map((k) => (
              <input key={k} type="number" min={0} value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} className="input !px-2 text-center" />
            ))}
          </div>
        </Field>
        <Field label="Net wt per pc (kg)">
          <input type="number" min={0} step="any" value={f.net_wt_per_pc_kg ?? ''} onChange={(e) => set('net_wt_per_pc_kg', e.target.value)} className="input" />
        </Field>
        <Field label="Empty carton + packing (kg)" hint="Gross = net + this">
          <input type="number" min={0} step="any" value={f.carton_tare_kg ?? ''} onChange={(e) => set('carton_tare_kg', e.target.value)} className="input" />
        </Field>
        <Field label="Washing needed">
          <select value={f.wash_required ? '1' : ''} onChange={(e) => set('wash_required', !!e.target.value)} className="input-select w-full">
            <option value="">No</option>
            <option value="1">Yes — washing stage in finishing</option>
          </select>
        </Field>
        <Field label="Folding">
          <input value={f.folding ?? ''} onChange={(e) => set('folding', e.target.value)} className="input" placeholder="e.g. Half fold with tissue" />
        </Field>
        <Field label="Polybag">
          <input value={f.polybag ?? ''} onChange={(e) => set('polybag', e.target.value)} className="input" placeholder="12×16 with suffocation warning" />
        </Field>
        <Field label="Tags / ticketing">
          <input value={f.tags ?? ''} onChange={(e) => set('tags', e.target.value)} className="input" placeholder="Price tag at left side seam" />
        </Field>
        <Field label="Carton marks" className="sm:col-span-2">
          <textarea rows={2} value={f.marks ?? ''} onChange={(e) => set('marks', e.target.value)} className="input" placeholder={'SHREE FASHION / PO SFR/PO/1187\nSTYLE SF-KUR-101 / MADE IN INDIA'} />
        </Field>
        <Field label="Buyer packing instructions" className="sm:col-span-2">
          <textarea rows={2} value={f.instructions ?? ''} onChange={(e) => set('instructions', e.target.value)} className="input" />
        </Field>
      </fieldset>
    </div>
  )
}

function PackModal({ value, spec, stock, onClose, onDone }: { value: { style: ProdStyle; color: string } | null; spec?: PackSpec; stock: FgStock[]; onClose: () => void; onDone: (m: string) => void }) {
  const [per, setPer] = useState<Record<string, string>>({})
  const [n, setN] = useState('1')
  const [w, setW] = useState({ net: '', gross: '', l: '', wd: '', h: '', marks: '' })
  const [date, setDate] = useState(todayISO())
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!value) return
    setErr(null)
    setDate(todayISO())
    setN('1')
    setW({ net: '', gross: '', l: spec?.carton_l_cm ? String(spec.carton_l_cm) : '', wd: spec?.carton_w_cm ? String(spec.carton_w_cm) : '', h: spec?.carton_h_cm ? String(spec.carton_h_cm) : '', marks: spec?.marks ?? '' })
    setPer(spec?.pack_type === 'ratio' ? Object.fromEntries(Object.entries(spec.ratio).map(([k, v]) => [k, String(v)])) : {})
  }, [value, spec])
  if (!value) return null
  const { style, color } = value
  const loose = (z: string) => stock.find((r) => r.order_style_id === style.order_style_id && r.color === color && r.size === z)?.loose_qty ?? 0
  const perTotal = Object.values(per).reduce((a, v) => a + (Number(v) || 0), 0)
  const maxN = perTotal ? Math.min(...style.sizes.filter((z) => Number(per[z]) > 0).map((z) => Math.floor(loose(z) / Number(per[z])))) : 0
  const net = w.net ? Number(w.net) : spec?.net_wt_per_pc_kg ? spec.net_wt_per_pc_kg * perTotal : null
  const gross = w.gross ? Number(w.gross) : net != null && spec?.carton_tare_kg != null ? net + Number(spec.carton_tare_kg) : null
  return (
    <Modal
      open
      size="lg"
      onClose={() => !busy && onClose()}
      title="Pack cartons"
      subtitle={`${style.order_no} · ${style.style_no} · ${color} — carton numbers continue for the order`}
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button
            onClick={async () => {
              setBusy(true)
              setErr(null)
              try {
                const k = await packCartons({ order_style_id: style.order_style_id, color, size_qty: Object.fromEntries(Object.entries(per).map(([a, b]) => [a, Number(b) || 0])), cartons: Number(n), net_wt_kg: w.net, gross_wt_kg: w.gross, length_cm: w.l, width_cm: w.wd, height_cm: w.h, marks: w.marks, packed_date: date })
                onDone(`${k} carton(s) packed`)
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Failed')
                setBusy(false)
              }
            }}
            disabled={busy}
            className="btn-primary"
          >
            {busy ? <Spinner /> : <Boxes size={16} />} Pack {n || 0} carton(s) · {nf(perTotal * (Number(n) || 0))} pcs
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {spec ? (
          <p className="text-sm text-text-muted">
            Instructions: {spec.pack_type === 'solid' ? 'solid pack' : `ratio ${sizeText(spec.ratio, style.sizes)}`} · {spec.pcs_per_carton} pcs/carton {spec.instructions && `· ${spec.instructions}`}
          </p>
        ) : (
          <p className="text-sm text-marigold-600">No packing instructions for this style yet (tab “Packing instructions”).</p>
        )}
        <div>
          <p className="mb-1 text-sm font-medium">Pieces per carton (size-wise)</p>
          <div className="flex flex-wrap gap-2">
            {style.sizes.map((z) => (
              <label key={z} className="text-center text-xs">
                <span className="block font-semibold">{z}</span>
                <input type="number" min={0} value={per[z] ?? ''} onChange={(e) => setPer((x) => ({ ...x, [z]: e.target.value }))} className="input !w-20 !px-2 !py-1.5 text-center text-sm" />
                <span className="block text-text-muted">{nf(loose(z))} loose</span>
              </label>
            ))}
          </div>
          {spec?.pack_type === 'solid' && <p className="mt-1 text-xs text-text-muted">Solid pack: fill one size only, e.g. M = {spec.pcs_per_carton}</p>}
        </div>
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="No. of cartons" required hint={maxN ? `Max ${maxN} from loose stock` : undefined}>
            <input type="number" min={1} value={n} onChange={(e) => setN(e.target.value)} className="input" />
          </Field>
          <Field label="Net wt / carton (kg)" hint={!w.net && net != null ? `Auto ${net.toFixed(2)}` : undefined}>
            <input type="number" min={0} step="any" value={w.net} onChange={(e) => setW({ ...w, net: e.target.value })} className="input" />
          </Field>
          <Field label="Gross wt / carton (kg)" hint={!w.gross && gross != null ? `Auto ${gross.toFixed(2)}` : undefined}>
            <input type="number" min={0} step="any" value={w.gross} onChange={(e) => setW({ ...w, gross: e.target.value })} className="input" />
          </Field>
          <Field label="Packed on">
            <input type="date" max={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} className="input" />
          </Field>
          <Field label="L × W × H (cm)" className="sm:col-span-2">
            <div className="flex gap-1">
              <input type="number" value={w.l} onChange={(e) => setW({ ...w, l: e.target.value })} className="input !px-2 text-center" />
              <input type="number" value={w.wd} onChange={(e) => setW({ ...w, wd: e.target.value })} className="input !px-2 text-center" />
              <input type="number" value={w.h} onChange={(e) => setW({ ...w, h: e.target.value })} className="input !px-2 text-center" />
            </div>
          </Field>
          <Field label="Marks" className="sm:col-span-2">
            <input value={w.marks} onChange={(e) => setW({ ...w, marks: e.target.value })} className="input" />
          </Field>
        </div>
        <ErrorBox text={err} />
      </div>
    </Modal>
  )
}
