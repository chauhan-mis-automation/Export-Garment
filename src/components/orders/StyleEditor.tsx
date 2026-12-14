import { AnimatePresence, motion } from 'framer-motion'
import { ChevronDown, Copy, Trash2, X } from 'lucide-react'
import { useState, type KeyboardEvent } from 'react'
import { PRODUCT_CATEGORY_SUGGESTIONS, FABRIC_SUGGESTIONS } from '../../lib/enquiries'
import { SEASON_SUGGESTIONS, SIZE_PRESETS, matrixTotal, type OrderStyle } from '../../lib/orders'
import { money } from '../../lib/quotations'
import { Field } from '../ui/common'

export type FormStyle = OrderStyle & { _k: string }

export const emptyStyle = (): FormStyle => ({
  _k: crypto.randomUUID(),
  buyer_style_no: '',
  description: '',
  season: '',
  collection: '',
  fabric_type: '',
  product_category: '',
  unit_price: null,
  colors: [],
  sizes: [],
  qty_breakdown: {},
})

/** Chip input: type + Enter (ya comma) */
function ChipInput({ values, onChange, placeholder }: { values: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [text, setText] = useState('')
  function add(raw: string) {
    const parts = raw
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)
      .filter((p) => !values.some((v) => v.toLowerCase() === p.toLowerCase()))
    if (parts.length) onChange([...values, ...parts])
    setText('')
  }
  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      add(text)
    } else if (e.key === 'Backspace' && !text && values.length) onChange(values.slice(0, -1))
  }
  return (
    <div className="flex min-h-[46px] flex-wrap items-center gap-1.5 rounded-xl border border-linen-300 bg-white px-2.5 py-2 focus-within:border-ink-500 focus-within:shadow-[0_0_0_4px_rgb(82_96_191/0.12)]">
      {values.map((v) => (
        <span key={v} className="flex items-center gap-1 rounded-lg bg-ink-50 px-2 py-1 text-sm font-medium text-ink-700">
          {v}
          <button type="button" onClick={() => onChange(values.filter((x) => x !== v))} className="text-ink-400 hover:text-red-600" aria-label={`Remove ${v}`}>
            <X size={13} />
          </button>
        </span>
      ))}
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
        onBlur={() => text.trim() && add(text)}
        placeholder={values.length ? '' : placeholder}
        className="min-w-[120px] flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-[#b3ad9f]"
      />
    </div>
  )
}

export default function StyleEditor({
  style,
  index,
  currency,
  onChange,
  onRemove,
  onDuplicate,
  canRemove,
}: {
  style: FormStyle
  index: number
  currency: string
  onChange: (s: FormStyle) => void
  onRemove: () => void
  onDuplicate: () => void
  canRemove: boolean
}) {
  const [open, setOpen] = useState(true)
  const set = <K extends keyof FormStyle>(k: K, v: FormStyle[K]) => onChange({ ...style, [k]: v })
  const total = matrixTotal(style.qty_breakdown)

  function setQty(color: string, size: string, v: string) {
    const n = v === '' ? 0 : Math.max(0, Math.floor(Number(v) || 0))
    const row = { ...(style.qty_breakdown[color] ?? {}) }
    if (n) row[size] = n
    else delete row[size]
    onChange({ ...style, qty_breakdown: { ...style.qty_breakdown, [color]: row } })
  }

  // colors/sizes hatane par matrix bhi saaf
  function setColors(colors: string[]) {
    const m = Object.fromEntries(Object.entries(style.qty_breakdown).filter(([c]) => colors.includes(c)))
    onChange({ ...style, colors, qty_breakdown: m })
  }
  function setSizes(sizes: string[]) {
    const m = Object.fromEntries(
      Object.entries(style.qty_breakdown).map(([c, row]) => [c, Object.fromEntries(Object.entries(row).filter(([s]) => sizes.includes(s)))]),
    )
    onChange({ ...style, sizes, qty_breakdown: m })
  }

  const colTotal = (size: string) => style.colors.reduce((t, c) => t + (style.qty_breakdown[c]?.[size] ?? 0), 0)
  const rowTotal = (color: string) => style.sizes.reduce((t, s) => t + (style.qty_breakdown[color]?.[s] ?? 0), 0)

  return (
    <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-linen-200">
      <div className="flex items-center gap-3 border-b border-linen-200 bg-linen-50 px-4 py-3">
        <button type="button" onClick={() => setOpen((o) => !o)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <ChevronDown size={17} className={`shrink-0 text-text-muted transition ${open ? '' : '-rotate-90'}`} />
          <span className="rounded-md bg-ink-700 px-2 py-0.5 text-xs font-semibold text-white">Style {index + 1}</span>
          <span className="font-mono text-xs text-text-muted">{style.style_no ?? 'ST-… (auto)'}</span>
          <span className="truncate text-sm font-medium text-text-strong">{style.description || style.buyer_style_no || ''}</span>
        </button>
        <span className="hidden text-sm font-semibold text-text-strong tabular-nums sm:block">
          {total.toLocaleString('en-IN')} pcs{style.unit_price ? ` · ${money(total * style.unit_price, currency, 0)}` : ''}
        </span>
        <button type="button" onClick={onDuplicate} className="rounded-lg p-1.5 text-text-muted hover:bg-linen-200 hover:text-ink-700" title="Duplicate style" aria-label="Duplicate style">
          <Copy size={15} />
        </button>
        {canRemove && (
          <button type="button" onClick={onRemove} className="rounded-lg p-1.5 text-text-muted hover:bg-red-50 hover:text-red-600" title="Remove style" aria-label="Remove style">
            <Trash2 size={15} />
          </button>
        )}
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="space-y-5 p-4 sm:p-5">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Buyer style no.">
                  <input value={style.buyer_style_no ?? ''} onChange={(e) => set('buyer_style_no', e.target.value)} className="input" placeholder="e.g. ABC-TS-2201" />
                </Field>
                <Field label="Product description" className="sm:col-span-1 lg:col-span-3">
                  <input value={style.description ?? ''} onChange={(e) => set('description', e.target.value)} className="input" placeholder="e.g. Kids crew-neck T-shirt with front print" />
                </Field>
                <Field label="Season">
                  <input value={style.season ?? ''} onChange={(e) => set('season', e.target.value)} className="input" list="season-list" placeholder="SS27" />
                </Field>
                <Field label="Collection">
                  <input value={style.collection ?? ''} onChange={(e) => set('collection', e.target.value)} className="input" placeholder="e.g. Summer Basics" />
                </Field>
                <Field label="Fabric type">
                  <input value={style.fabric_type ?? ''} onChange={(e) => set('fabric_type', e.target.value)} className="input" list="fabric-list" />
                </Field>
                <Field label="Product category">
                  <input value={style.product_category ?? ''} onChange={(e) => set('product_category', e.target.value)} className="input" list="pcat-list" />
                </Field>
                <Field label={`Unit price (${currency})`} required>
                  <input
                    value={style.unit_price ?? ''}
                    onChange={(e) => {
                      const v = e.target.value.replace(/[^0-9.]/g, '')
                      set('unit_price', v === '' ? null : (v as unknown as number))
                    }}
                    className="input text-right"
                    inputMode="decimal"
                    placeholder="0.00"
                  />
                </Field>
              </div>

              <div className="grid gap-3 lg:grid-cols-2">
                <Field label="Colors" hint="Type a color and press Enter">
                  <ChipInput values={style.colors} onChange={setColors} placeholder="e.g. Black, White, Navy" />
                </Field>
                <div>
                  <Field label="Sizes" hint="Type a size and press Enter, or pick a preset">
                    <ChipInput values={style.sizes} onChange={setSizes} placeholder="e.g. S, M, L, XL" />
                  </Field>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {SIZE_PRESETS.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => setSizes(p.sizes)}
                        className="rounded-lg bg-linen-100 px-2.5 py-1 text-xs font-medium text-text-strong ring-1 ring-linen-300 hover:ring-ink-200"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Color × size matrix */}
              {style.colors.length > 0 && style.sizes.length > 0 ? (
                <div className="overflow-x-auto rounded-xl ring-1 ring-linen-200">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-linen-100 text-xs text-text-muted">
                        <th className="px-3 py-2 text-left font-medium">Color \ Size</th>
                        {style.sizes.map((s) => (
                          <th key={s} className="min-w-[78px] px-2 py-2 text-center font-semibold text-text-strong">
                            {s}
                          </th>
                        ))}
                        <th className="px-3 py-2 text-right font-semibold text-text-strong">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {style.colors.map((c) => (
                        <tr key={c} className="border-t border-linen-200">
                          <td className="px-3 py-1.5 font-medium whitespace-nowrap text-text-strong">{c}</td>
                          {style.sizes.map((s) => (
                            <td key={s} className="px-1.5 py-1.5">
                              <input
                                value={style.qty_breakdown[c]?.[s] ?? ''}
                                onChange={(e) => setQty(c, s, e.target.value.replace(/[^0-9]/g, ''))}
                                inputMode="numeric"
                                className="w-full rounded-lg border border-linen-200 bg-white px-2 py-1.5 text-center tabular-nums outline-none focus:border-ink-500"
                                aria-label={`${c} ${s} quantity`}
                              />
                            </td>
                          ))}
                          <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{rowTotal(c).toLocaleString('en-IN')}</td>
                        </tr>
                      ))}
                      <tr className="border-t border-linen-300 bg-linen-50 font-semibold">
                        <td className="px-3 py-2">Total</td>
                        {style.sizes.map((s) => (
                          <td key={s} className="px-2 py-2 text-center tabular-nums">
                            {colTotal(s).toLocaleString('en-IN')}
                          </td>
                        ))}
                        <td className="px-3 py-2 text-right text-ink-800 tabular-nums">{total.toLocaleString('en-IN')}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="rounded-xl bg-linen-50 px-4 py-3 text-sm text-text-muted ring-1 ring-linen-200">
                  Add colors and sizes to enter the color-wise and size-wise quantity.
                </p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <datalist id="season-list">
        {SEASON_SUGGESTIONS.map((x) => (
          <option key={x} value={x} />
        ))}
      </datalist>
      <datalist id="fabric-list">
        {FABRIC_SUGGESTIONS.map((x) => (
          <option key={x} value={x} />
        ))}
      </datalist>
      <datalist id="pcat-list">
        {PRODUCT_CATEGORY_SUGGESTIONS.map((x) => (
          <option key={x} value={x} />
        ))}
      </datalist>
    </div>
  )
}

