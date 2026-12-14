import { ArrowLeft, Calculator, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { Card, ErrorBox, Field, Spinner } from '../../components/ui/common'
import { CURRENCIES } from '../../lib/buyers'
import { fetchEnquiry, todayISO, type Enquiry } from '../../lib/enquiries'
import { addDaysISO } from '../../lib/followups'
import {
  COST_HEADS,
  INCOTERMS,
  calc,
  createQuotation,
  effectiveMargin,
  fetchQuotation,
  money,
  notifyQuotesChanged,
  updateQuotation,
  type CostKey,
  type QuotationInput,
} from '../../lib/quotations'
import { supabase } from '../../lib/supabase'

type Form = {
  quote_date: string
  valid_until: string
  description: string
  quantity: string
  cost_currency: string
  overhead_pct: string
  margin_pct: string
  exchange_rate: string
  currency: string
  quoted_price: string
  payment_terms: string
  incoterm: string
  delivery_date: string
  commercial_terms: string
} & Record<CostKey, string>

const num = (s: string) => (s.trim() === '' ? 0 : Number(s))
const clean = (v: string) => v.replace(/[^0-9.]/g, '')

export default function QuotationFormPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const isEdit = !!id
  const navigate = useNavigate()

  const [enquiry, setEnquiry] = useState<Enquiry | null>(null)
  const [title, setTitle] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [priceTouched, setPriceTouched] = useState(false)

  const [f, setF] = useState<Form>({
    quote_date: todayISO(),
    valid_until: addDaysISO(30),
    description: '',
    quantity: '',
    cost_currency: 'INR',
    fabric_cost: '',
    trims_cost: '',
    cutting_cost: '',
    sewing_cost: '',
    washing_cost: '',
    finishing_cost: '',
    packing_cost: '',
    freight_cost: '',
    other_cost: '',
    overhead_pct: '8',
    margin_pct: '15',
    exchange_rate: '',
    currency: 'USD',
    quoted_price: '',
    payment_terms: '',
    incoterm: 'FOB',
    delivery_date: '',
    commercial_terms: '',
  })
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }))

  useEffect(() => {
    let cancel = false
    ;(async () => {
      try {
        if (isEdit && id) {
          const q = await fetchQuotation(id)
          if (!q) throw new Error('Quotation not found.')
          if (!q.is_latest || !['draft', 'changes_requested'].includes(q.status))
            throw new Error('Only the latest Draft or Changes-requested revision can be edited.')
          const e = await fetchEnquiry(q.enquiry_id)
          if (cancel) return
          setEnquiry(e)
          setTitle(`${q.quotation_no} · Rev ${q.revision_no}`)
          const s = (n: number | null) => (n == null ? '' : String(n))
          setF({
            quote_date: q.quote_date,
            valid_until: q.valid_until ?? '',
            description: q.description ?? '',
            quantity: s(q.quantity),
            cost_currency: q.cost_currency,
            fabric_cost: s(q.fabric_cost),
            trims_cost: s(q.trims_cost),
            cutting_cost: s(q.cutting_cost),
            sewing_cost: s(q.sewing_cost),
            washing_cost: s(q.washing_cost),
            finishing_cost: s(q.finishing_cost),
            packing_cost: s(q.packing_cost),
            freight_cost: s(q.freight_cost),
            other_cost: s(q.other_cost),
            overhead_pct: s(q.overhead_pct),
            margin_pct: s(q.margin_pct),
            exchange_rate: s(q.exchange_rate),
            currency: q.currency,
            quoted_price: s(q.quoted_price),
            payment_terms: q.payment_terms ?? '',
            incoterm: q.incoterm ?? '',
            delivery_date: q.delivery_date ?? '',
            commercial_terms: q.commercial_terms ?? '',
          })
          setPriceTouched(true)
        } else {
          const enqId = params.get('enquiry')
          if (!enqId) throw new Error('Open an enquiry and click "New quotation".')
          const e = await fetchEnquiry(enqId)
          if (!e) throw new Error('Enquiry not found.')
          const { data: b } = await supabase.from('buyers').select('payment_terms, shipping_preferences').eq('id', e.buyer_id).maybeSingle()
          if (cancel) return
          setEnquiry(e)
          setF((p) => ({
            ...p,
            description: [e.garment_type, e.fabric].filter(Boolean).join(' – '),
            quantity: e.expected_qty ? String(e.expected_qty) : '',
            currency: e.currency,
            exchange_rate: e.currency === p.cost_currency ? '1' : '',
            delivery_date: e.required_delivery_date ?? '',
            payment_terms: b?.payment_terms ?? '',
            commercial_terms: b?.shipping_preferences ? `Shipping: ${b.shipping_preferences}` : '',
          }))
        }
      } catch (err) {
        if (!cancel) setError(err instanceof Error ? err.message : 'Could not load data')
      } finally {
        if (!cancel) setLoading(false)
      }
    })()
    return () => {
      cancel = true
    }
  }, [id, isEdit, params])

  const c = useMemo(
    () =>
      calc({
        ...(Object.fromEntries(COST_HEADS.map((h) => [h.key, num(f[h.key])])) as Record<CostKey, number>),
        overhead_pct: num(f.overhead_pct),
        margin_pct: num(f.margin_pct),
        exchange_rate: num(f.exchange_rate) || 1,
      }),
    [f],
  )

  // Quoted price khud na badla ho to calculated price follow kare
  useEffect(() => {
    if (!priceTouched && num(f.exchange_rate) > 0 && c.total > 0) setF((p) => ({ ...p, quoted_price: c.price.toFixed(2) }))
  }, [c.price, c.total, priceTouched, f.exchange_rate])

  const quoted = num(f.quoted_price)
  const qty = num(f.quantity)
  const effMargin = effectiveMargin(c.total + c.overhead, quoted, num(f.exchange_rate) || 1)
  const target = enquiry?.target_price ?? null
  const sameCcy = f.currency === f.cost_currency

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!enquiry) return
    if (!sameCcy && !(num(f.exchange_rate) > 0)) return setError(`Enter the exchange rate (1 ${f.currency} = ? ${f.cost_currency}).`)
    if (f.valid_until && f.valid_until < f.quote_date) return setError('Valid-until date cannot be before the quotation date.')
    if (f.quantity && (!Number.isInteger(qty) || qty <= 0)) return setError('Quantity must be a whole number.')
    if (COST_HEADS.some((h) => Number.isNaN(num(f[h.key])))) return setError('Cost values must be numbers.')

    const input: QuotationInput = {
      enquiry_id: enquiry.id,
      quote_date: f.quote_date,
      valid_until: f.valid_until || null,
      description: f.description.trim() || null,
      quantity: f.quantity ? qty : null,
      cost_currency: f.cost_currency,
      ...(Object.fromEntries(COST_HEADS.map((h) => [h.key, num(f[h.key])])) as Record<CostKey, number>),
      overhead_pct: num(f.overhead_pct),
      margin_pct: num(f.margin_pct),
      exchange_rate: sameCcy ? 1 : num(f.exchange_rate),
      currency: f.currency,
      quoted_price: f.quoted_price ? quoted : null,
      payment_terms: f.payment_terms.trim() || null,
      incoterm: f.incoterm || null,
      delivery_date: f.delivery_date || null,
      commercial_terms: f.commercial_terms.trim() || null,
    }

    setSaving(true)
    try {
      let qid = id
      if (isEdit && id) await updateQuotation(id, input)
      else qid = await createQuotation(input)
      notifyQuotesChanged()
      navigate(`/quotations/${qid}`, { replace: true, state: { toast: isEdit ? 'Quotation updated' : 'Quotation created as Draft' } })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save')
      setSaving(false)
    }
  }

  if (loading) return <FullPageLoader />
  if (!enquiry)
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-text-muted">{error}</p>
        <Link to="/quotations" className="btn-ghost mt-4">
          <ArrowLeft size={16} /> Quotations
        </Link>
      </div>
    )

  const back = isEdit ? `/quotations/${id}` : `/enquiries/${enquiry.id}`

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex items-center gap-3">
        <Link to={back} className="btn-ghost !px-2.5" aria-label="Back">
          <ArrowLeft size={18} />
        </Link>
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">{isEdit ? 'Edit quotation' : 'New quotation'}</h2>
          <p className="text-sm text-text-muted">
            {title ?? 'Quotation number is generated automatically on save'} · {enquiry.enquiry_no} · {enquiry.buyer?.legal_name}
          </p>
        </div>
      </div>

      <form onSubmit={submit} className="space-y-6" noValidate>
        <Card title="Quotation details">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Quotation date" required>
              <input type="date" value={f.quote_date} onChange={(e) => set('quote_date', e.target.value)} className="input" />
            </Field>
            <Field label="Valid until" hint="Validity of this offer">
              <input type="date" value={f.valid_until} onChange={(e) => set('valid_until', e.target.value)} className="input" />
            </Field>
            <Field label="Quantity (pcs)">
              <input value={f.quantity} onChange={(e) => set('quantity', e.target.value.replace(/[^0-9]/g, ''))} className="input" inputMode="numeric" />
            </Field>
            <Field label="Buyer target price">
              <div className="input bg-linen-100 text-text-muted">{target != null ? money(target, enquiry.currency) : '—'}</div>
            </Field>
            <Field label="Style / product description" className="sm:col-span-2 lg:col-span-4">
              <input value={f.description} onChange={(e) => set('description', e.target.value)} className="input" placeholder="e.g. Kids crew-neck T-shirt – 100% Cotton single jersey, 160 GSM" />
            </Field>
          </div>
        </Card>

        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <Card title="Cost sheet (per piece)" subtitle="Cost heads as per the blueprint (Module 5)">
            <div className="mb-4 flex flex-wrap items-end gap-3">
              <Field label="Cost currency">
                <select
                  value={f.cost_currency}
                  onChange={(e) => {
                    const v = e.target.value
                    setF((p) => ({ ...p, cost_currency: v, exchange_rate: v === p.currency ? '1' : p.exchange_rate === '1' ? '' : p.exchange_rate }))
                  }}
                  className="input-select w-28"
                >
                  {CURRENCIES.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {COST_HEADS.map((h) => (
                <Field key={h.key} label={h.label}>
                  <div className="flex items-center rounded-xl border border-linen-300 bg-white pl-3 focus-within:border-ink-500 focus-within:shadow-[0_0_0_4px_rgb(82_96_191/0.12)]">
                    <span className="text-xs text-text-muted">{f.cost_currency}</span>
                    <input
                      value={f[h.key]}
                      onChange={(e) => set(h.key, clean(e.target.value))}
                      inputMode="decimal"
                      placeholder="0.00"
                      className="w-full bg-transparent px-2 py-2.5 text-right text-sm tabular-nums outline-none"
                    />
                  </div>
                </Field>
              ))}
            </div>
            <div className="mt-5 grid gap-3 border-t border-linen-200 pt-5 sm:grid-cols-3">
              <Field label="Overhead %">
                <input value={f.overhead_pct} onChange={(e) => set('overhead_pct', clean(e.target.value))} className="input text-right" inputMode="decimal" />
              </Field>
              <Field label="Margin %">
                <input value={f.margin_pct} onChange={(e) => set('margin_pct', e.target.value.replace(/[^0-9.-]/g, ''))} className="input text-right" inputMode="decimal" />
              </Field>
              <Field label="Exchange rate assumption" hint={sameCcy ? 'Same currency' : `1 ${f.currency} = ? ${f.cost_currency}`}>
                <input
                  value={sameCcy ? '1' : f.exchange_rate}
                  disabled={sameCcy}
                  onChange={(e) => set('exchange_rate', clean(e.target.value))}
                  className="input text-right disabled:bg-linen-100"
                  inputMode="decimal"
                  placeholder="e.g. 105"
                />
              </Field>
            </div>
          </Card>

          {/* Live calculation */}
          <div className="space-y-6">
            <section className="weave relative overflow-hidden rounded-2xl bg-ink-700 p-6 text-white lg:sticky lg:top-20">
              <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-marigold-300 uppercase">
                <Calculator size={14} /> Live calculation
              </p>
              <dl className="mt-4 space-y-2 text-sm">
                <Row label="Total cost" value={money(c.total, f.cost_currency)} />
                <Row label={`Overhead (${num(f.overhead_pct)}%)`} value={money(c.overhead, f.cost_currency)} />
                <Row label={`Margin (${num(f.margin_pct)}%)`} value={money(c.selling - c.total - c.overhead, f.cost_currency)} />
                <div className="my-2 border-t border-white/15" />
                <Row label="Selling price" value={money(c.selling, f.cost_currency)} strong />
                {!sameCcy && <Row label={`÷ ${num(f.exchange_rate) || '?'} (rate)`} value="" />}
              </dl>
              <div className="mt-4 rounded-xl bg-white/10 p-4 ring-1 ring-white/15">
                <p className="text-xs text-ink-100/80">Calculated price / pc</p>
                <p className="mt-1 font-display text-3xl font-semibold text-marigold-300">
                  {!sameCcy && !(num(f.exchange_rate) > 0) ? '—' : money(c.price, f.currency)}
                </p>
                {target != null && c.price > 0 && (sameCcy || num(f.exchange_rate) > 0) && (
                  <p className={`mt-1 text-xs ${c.price <= target ? 'text-emerald-300' : 'text-red-200'}`}>
                    Buyer target {money(target, enquiry.currency)} · {c.price <= target ? 'within target' : `${money(c.price - target)} above target`}
                  </p>
                )}
              </div>
            </section>
          </div>
        </div>

        <Card title="Commercial offer (what the buyer sees)">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Quote currency">
              <select
                value={f.currency}
                onChange={(e) => {
                  const v = e.target.value
                  setF((p) => ({ ...p, currency: v, exchange_rate: v === p.cost_currency ? '1' : p.exchange_rate === '1' ? '' : p.exchange_rate }))
                }}
                className="input-select w-full"
              >
                {CURRENCIES.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
            <Field label="Quoted price / pc" required hint={effMargin != null && quoted > 0 ? `Effective margin: ${effMargin.toFixed(1)}%` : undefined}>
              <div className="flex gap-2">
                <input
                  value={f.quoted_price}
                  onChange={(e) => {
                    setPriceTouched(true)
                    set('quoted_price', clean(e.target.value))
                  }}
                  className="input text-right font-semibold"
                  inputMode="decimal"
                />
                <button
                  type="button"
                  onClick={() => {
                    setPriceTouched(false)
                    set('quoted_price', c.price.toFixed(2))
                  }}
                  title="Use calculated price"
                  className="grid w-11 shrink-0 place-items-center rounded-xl text-ink-700 ring-1 ring-linen-300 hover:bg-ink-50"
                >
                  <Wand2 size={16} />
                </button>
              </div>
            </Field>
            <Field label="Total value">
              <div className="input bg-linen-100 font-medium">{qty && quoted ? money(qty * quoted, f.currency) : '—'}</div>
            </Field>
            <Field label="Incoterm">
              <select value={f.incoterm} onChange={(e) => set('incoterm', e.target.value)} className="input-select w-full">
                <option value="">—</option>
                {INCOTERMS.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
            <Field label="Payment terms" className="sm:col-span-2">
              <input value={f.payment_terms} onChange={(e) => set('payment_terms', e.target.value)} className="input" placeholder="e.g. T/T 30% advance, 70% against BL copy" />
            </Field>
            <Field label="Delivery / ex-factory date" className="sm:col-span-2">
              <input type="date" value={f.delivery_date} onChange={(e) => set('delivery_date', e.target.value)} className="input" />
            </Field>
            <Field label="Other commercial terms" className="sm:col-span-2 lg:col-span-4" hint="Shown on the quotation PDF">
              <textarea
                value={f.commercial_terms}
                onChange={(e) => set('commercial_terms', e.target.value)}
                rows={3}
                className="input resize-none"
                placeholder="e.g. Price valid for the quantity above. Testing charges extra. ±3% quantity tolerance."
              />
            </Field>
          </div>
        </Card>

        <ErrorBox text={error} />

        <div className="sticky bottom-0 -mx-4 flex justify-end gap-2 border-t border-linen-200 bg-linen-100/90 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border sm:px-5">
          <Link to={back} className="btn-ghost">
            Cancel
          </Link>
          <button type="submit" disabled={saving} className="btn-primary min-w-36">
            {saving && <Spinner />} {isEdit ? 'Save changes' : 'Save as draft'}
          </button>
        </div>
      </form>
    </div>
  )
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-ink-100/80">{label}</dt>
      <dd className={`tabular-nums ${strong ? 'font-semibold text-white' : 'text-white/90'}`}>{value}</dd>
    </div>
  )
}
