import { AlertTriangle, ArrowLeft, PackagePlus, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import StyleEditor, { emptyStyle, type FormStyle } from '../../components/orders/StyleEditor'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { Card, ErrorBox, Field, Spinner } from '../../components/ui/common'
import { CURRENCIES } from '../../lib/buyers'
import { fetchEnquiry } from '../../lib/enquiries'
import {
  SHIPMENT_MODES,
  fetchMerchandisers,
  fetchOrder,
  matrixTotal,
  notifyOrdersChanged,
  requestAmendment,
  saveOrder,
  type OrderHeaderInput,
  type OrderShipment,
  type OrderStyle,
} from '../../lib/orders'
import { INCOTERMS, fetchQuotation, money } from '../../lib/quotations'
import { supabase } from '../../lib/supabase'

type BuyerOpt = { id: string; legal_name: string; country: string; currency: string; payment_terms: string | null; is_active: boolean }
type FormShip = OrderShipment & { _k: string }

const emptyShip = (): FormShip => ({ _k: crypto.randomUUID(), ex_factory_date: '', qty: null, shipment_mode: '', destination: '', remarks: '' })

/**
 * /orders/new                     — blank
 * /orders/new?quotation=<id>      — accepted quotation se (PDF p.12)
 * /orders/new?enquiry=<id>        — won enquiry se
 * /orders/:id/edit                — Draft edit
 * /orders/:id/amend               — confirmed order: amendment request (approval ke baad lagu)
 */
export default function OrderFormPage({ mode }: { mode: 'new' | 'edit' | 'amend' }) {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()

  const [buyers, setBuyers] = useState<BuyerOpt[]>([])
  const [people, setPeople] = useState<{ id: string; full_name: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [title, setTitle] = useState<string | null>(null)
  const [hint, setHint] = useState<string | null>(null)
  const [reason, setReason] = useState('')

  const [h, setH] = useState({
    buyer_id: '',
    enquiry_id: '' as string | null,
    quotation_id: '' as string | null,
    buyer_po_no: '',
    po_date: '',
    confirmation_date: '',
    currency: 'USD',
    payment_terms: '',
    incoterm: 'FOB',
    shipment_mode: 'sea',
    destination: '',
    delivery_date: '',
    ex_factory_date: '',
    merchandiser_id: '',
    remarks: '',
  })
  const [styles, setStyles] = useState<FormStyle[]>([emptyStyle()])
  const [ships, setShips] = useState<FormShip[]>([])
  const set = <K extends keyof typeof h>(k: K, v: (typeof h)[K]) => setH((p) => ({ ...p, [k]: v }))

  useEffect(() => {
    let cancel = false
    ;(async () => {
      try {
        const [{ data: b }, p] = await Promise.all([
          supabase.from('buyers').select('id, legal_name, country, currency, payment_terms, is_active').order('legal_name'),
          fetchMerchandisers(),
        ])
        if (cancel) return
        setBuyers((b ?? []) as BuyerOpt[])
        setPeople(p)

        if (mode !== 'new' && id) {
          const o = await fetchOrder(id)
          if (!o) throw new Error('Order not found.')
          if (mode === 'edit' && o.status !== 'draft') throw new Error('This order is confirmed. Use "Request amendment" instead.')
          if (mode === 'amend' && (o.status === 'draft' || o.status === 'closed')) throw new Error('Only confirmed (not closed) orders can be amended.')
          if (mode === 'amend' && o.amendments?.some((a) => a.status === 'pending')) throw new Error('This order already has a pending amendment.')
          if (cancel) return
          setTitle(`${o.order_no} · v${o.version_no}`)
          const s = (v: string | null) => v ?? ''
          setH({
            buyer_id: o.buyer_id,
            enquiry_id: o.enquiry_id,
            quotation_id: o.quotation_id,
            buyer_po_no: s(o.buyer_po_no),
            po_date: s(o.po_date),
            confirmation_date: s(o.confirmation_date),
            currency: o.currency,
            payment_terms: s(o.payment_terms),
            incoterm: s(o.incoterm),
            shipment_mode: s(o.shipment_mode),
            destination: s(o.destination),
            delivery_date: s(o.delivery_date),
            ex_factory_date: s(o.ex_factory_date),
            merchandiser_id: s(o.merchandiser_id),
            remarks: s(o.remarks),
          })
          setStyles(o.styles.length ? o.styles.map((x) => ({ ...x, _k: x.id ?? crypto.randomUUID() })) : [emptyStyle()])
          setShips(o.shipments.map((x) => ({ ...x, _k: crypto.randomUUID() })))
          return
        }

        // Naya order — quotation / enquiry se prefill
        const qid = params.get('quotation')
        const eid = params.get('enquiry')
        if (qid) {
          const q = await fetchQuotation(qid)
          if (!q) throw new Error('Quotation not found.')
          const e = await fetchEnquiry(q.enquiry_id)
          const buyer = (b ?? []).find((x) => x.id === q.enquiry?.buyer?.id)
          if (cancel) return
          setH((p) => ({
            ...p,
            buyer_id: q.enquiry?.buyer?.id ?? '',
            enquiry_id: q.enquiry_id,
            quotation_id: q.id,
            currency: q.currency,
            payment_terms: q.payment_terms ?? buyer?.payment_terms ?? '',
            incoterm: q.incoterm ?? 'FOB',
            delivery_date: q.delivery_date ?? '',
          }))
          setStyles([
            {
              ...emptyStyle(),
              description: q.description ?? '',
              unit_price: q.quoted_price,
              fabric_type: e?.fabric ?? '',
              product_category: e?.product_category ?? '',
            },
          ])
          setHint(`From ${q.quotation_no} Rev ${q.revision_no}: ${q.quantity?.toLocaleString('en-IN') ?? '—'} pcs at ${money(q.quoted_price, q.currency)}. Enter the color × size breakdown from the buyer PO.`)
        } else if (eid) {
          const e = await fetchEnquiry(eid)
          if (!e) throw new Error('Enquiry not found.')
          const buyer = (b ?? []).find((x) => x.id === e.buyer_id)
          if (cancel) return
          setH((p) => ({ ...p, buyer_id: e.buyer_id, enquiry_id: e.id, currency: e.currency, payment_terms: buyer?.payment_terms ?? '', delivery_date: e.required_delivery_date ?? '' }))
          setStyles([
            { ...emptyStyle(), description: [e.garment_type, e.fabric].filter(Boolean).join(' – '), fabric_type: e.fabric ?? '', product_category: e.product_category ?? '' },
          ])
          setHint(`From ${e.enquiry_no}: ${e.expected_qty?.toLocaleString('en-IN') ?? '—'} pcs expected. Size/color note: ${e.size_color_details ?? '—'}`)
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
  }, [id, mode, params])

  const totalQty = useMemo(() => styles.reduce((t, s) => t + matrixTotal(s.qty_breakdown), 0), [styles])
  const totalValue = useMemo(() => styles.reduce((t, s) => t + matrixTotal(s.qty_breakdown) * (Number(s.unit_price) || 0), 0), [styles])
  const shipTotal = ships.reduce((t, s) => t + (Number(s.qty) || 0), 0)

  function pickBuyer(bid: string) {
    const b = buyers.find((x) => x.id === bid)
    setH((p) => ({ ...p, buyer_id: bid, currency: b?.currency ?? p.currency, payment_terms: b?.payment_terms ?? p.payment_terms }))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!h.buyer_id) return setError('Select a buyer.')
    if (mode === 'amend' && !reason.trim()) return setError('Write the reason for this amendment (e.g. buyer revised PO).')
    if (styles.some((s) => s.unit_price != null && String(s.unit_price) !== '' && Number.isNaN(Number(s.unit_price)))) return setError('Unit price must be a number.')
    if (h.ex_factory_date && h.delivery_date && h.ex_factory_date > h.delivery_date) return setError('Ex-factory date should not be after the delivery date.')

    const header: OrderHeaderInput = {
      buyer_id: h.buyer_id,
      enquiry_id: h.enquiry_id || null,
      quotation_id: h.quotation_id || null,
      buyer_po_no: h.buyer_po_no.trim() || null,
      po_date: h.po_date || null,
      confirmation_date: h.confirmation_date || null,
      currency: h.currency,
      payment_terms: h.payment_terms.trim() || null,
      incoterm: h.incoterm || null,
      shipment_mode: h.shipment_mode || null,
      destination: h.destination.trim() || null,
      delivery_date: h.delivery_date || null,
      ex_factory_date: h.ex_factory_date || null,
      merchandiser_id: h.merchandiser_id || null,
      remarks: h.remarks.trim() || null,
    }
    const styleRows: OrderStyle[] = styles.map(({ _k: _x, ...s }) => ({
      ...s,
      unit_price: s.unit_price == null || String(s.unit_price) === '' ? null : Number(s.unit_price),
    }))
    const shipRows: OrderShipment[] = ships
      .map(({ _k: _x, ...s }) => ({ ...s, qty: s.qty == null || String(s.qty) === '' ? null : Number(s.qty) }))
      .filter((s) => s.ex_factory_date || s.qty)

    setSaving(true)
    try {
      if (mode === 'amend' && id) {
        await requestAmendment(id, reason, header, styleRows, shipRows)
        notifyOrdersChanged()
        navigate(`/orders/${id}`, { replace: true, state: { toast: 'Amendment sent for approval' } })
      } else {
        const oid = await saveOrder(mode === 'edit' ? (id ?? null) : null, header, styleRows, shipRows)
        notifyOrdersChanged()
        navigate(`/orders/${oid}`, { replace: true, state: { toast: mode === 'edit' ? 'Order saved' : 'Order created as Draft' } })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save')
      setSaving(false)
    }
  }

  if (loading) return <FullPageLoader />
  if (error && mode !== 'new' && !title)
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-text-muted">{error}</p>
        <Link to={id ? `/orders/${id}` : '/orders'} className="btn-ghost mt-4">
          <ArrowLeft size={16} /> Back
        </Link>
      </div>
    )

  const back = id ? `/orders/${id}` : h.quotation_id ? `/quotations/${h.quotation_id}` : h.enquiry_id ? `/enquiries/${h.enquiry_id}` : '/orders'
  const heading = mode === 'amend' ? 'Request order amendment' : mode === 'edit' ? 'Edit order (Draft)' : 'New order'

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex items-center gap-3">
        <Link to={back} className="btn-ghost !px-2.5" aria-label="Back">
          <ArrowLeft size={18} />
        </Link>
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">{heading}</h2>
          <p className="text-sm text-text-muted">{title ?? 'Internal order number is generated automatically on save'}</p>
        </div>
      </div>

      {mode === 'amend' && (
        <div className="flex items-start gap-3 rounded-2xl border border-marigold-300 bg-marigold-100 p-4 text-sm text-marigold-600">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <div className="flex-1">
            <p className="font-semibold">Changes are applied only after a Director / Super Admin approves them.</p>
            <p className="mt-0.5">The current version stays saved in the order's version history.</p>
            <label className="mt-3 block text-text-strong">
              <span className="mb-1.5 block font-medium">
                Reason for amendment <span className="text-red-500">*</span>
              </span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} className="input" placeholder="e.g. Buyer revised PO: Black M increased to 2,000 pcs" />
            </label>
          </div>
        </div>
      )}
      {hint && <div className="rounded-xl border border-ink-100 bg-ink-50 px-4 py-3 text-sm text-ink-800">{hint}</div>}

      <form onSubmit={submit} className="space-y-6" noValidate>
        <Card title="Buyer PO">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Buyer" required className="sm:col-span-2">
              <select value={h.buyer_id} onChange={(e) => pickBuyer(e.target.value)} className="input-select w-full" disabled={!!h.quotation_id || !!h.enquiry_id}>
                <option value="">Select buyer…</option>
                {buyers
                  .filter((b) => b.is_active || b.id === h.buyer_id)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.legal_name} — {b.country}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Buyer PO number" hint="Required to confirm the order">
              <input value={h.buyer_po_no} onChange={(e) => set('buyer_po_no', e.target.value)} className="input" placeholder="e.g. PO-ABC-778" />
            </Field>
            <Field label="PO date">
              <input type="date" value={h.po_date} onChange={(e) => set('po_date', e.target.value)} className="input" />
            </Field>
            <Field label="Order confirmation date" hint="Set automatically when confirmed, if empty">
              <input type="date" value={h.confirmation_date} onChange={(e) => set('confirmation_date', e.target.value)} className="input" />
            </Field>
            <Field label="Merchandiser" hint="Gets a notification">
              <select value={h.merchandiser_id} onChange={(e) => set('merchandiser_id', e.target.value)} className="input-select w-full">
                <option value="">—</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Currency">
              <select value={h.currency} onChange={(e) => set('currency', e.target.value)} className="input-select w-full">
                {CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Incoterm">
              <select value={h.incoterm} onChange={(e) => set('incoterm', e.target.value)} className="input-select w-full">
                <option value="">—</option>
                {INCOTERMS.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
            <Field label="Payment terms" className="sm:col-span-2 lg:col-span-4">
              <input value={h.payment_terms} onChange={(e) => set('payment_terms', e.target.value)} className="input" />
            </Field>
          </div>
        </Card>

        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold tracking-[0.14em] text-marigold-600 uppercase">Styles &amp; quantity</h3>
              <p className="mt-1 text-sm text-text-muted">Color-wise and size-wise quantity for each style</p>
            </div>
            <div className="rounded-xl bg-ink-700 px-4 py-2 text-sm text-white">
              Total <b className="ml-1 tabular-nums">{totalQty.toLocaleString('en-IN')} pcs</b>
              <span className="mx-2 text-ink-200">·</span>
              <b className="text-marigold-300 tabular-nums">{money(totalValue, h.currency)}</b>
            </div>
          </div>
          {styles.map((s, i) => (
            <StyleEditor
              key={s._k}
              style={s}
              index={i}
              currency={h.currency}
              canRemove={styles.length > 1}
              onChange={(ns) => setStyles((all) => all.map((x) => (x._k === s._k ? ns : x)))}
              onRemove={() => setStyles((all) => all.filter((x) => x._k !== s._k))}
              onDuplicate={() =>
                setStyles((all) => [...all, { ...s, _k: crypto.randomUUID(), id: undefined, style_no: undefined, buyer_style_no: '', qty_breakdown: {} }])
              }
            />
          ))}
          <button
            type="button"
            onClick={() => setStyles((all) => [...all, emptyStyle()])}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-ink-200 py-3 text-sm font-medium text-ink-700 transition hover:bg-ink-50"
          >
            <PackagePlus size={16} /> Add another style
          </button>
        </div>

        <Card title="Delivery & shipment">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Delivery date">
              <input type="date" value={h.delivery_date} onChange={(e) => set('delivery_date', e.target.value)} className="input" />
            </Field>
            <Field label="Ex-factory date">
              <input type="date" value={h.ex_factory_date} onChange={(e) => set('ex_factory_date', e.target.value)} className="input" />
            </Field>
            <Field label="Shipment mode">
              <select value={h.shipment_mode} onChange={(e) => set('shipment_mode', e.target.value)} className="input-select w-full">
                <option value="">—</option>
                {SHIPMENT_MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Destination">
              <input value={h.destination} onChange={(e) => set('destination', e.target.value)} className="input" placeholder="e.g. Felixstowe, UK" />
            </Field>
          </div>

          <div className="mt-6">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-medium text-text-strong">Partial shipment plan</p>
              {ships.length > 0 && (
                <p className={`text-xs ${shipTotal === totalQty ? 'text-emerald-700' : 'text-orange-700'}`}>
                  Planned {shipTotal.toLocaleString('en-IN')} of {totalQty.toLocaleString('en-IN')} pcs
                  {shipTotal !== totalQty && ' — does not match order quantity'}
                </p>
              )}
            </div>
            {ships.length === 0 ? (
              <p className="text-sm text-text-muted">Single shipment. Add rows if the order ships in parts.</p>
            ) : (
              <div className="space-y-2">
                {ships.map((s, i) => (
                  <div key={s._k} className="grid items-center gap-2 rounded-xl bg-white p-3 ring-1 ring-linen-200 sm:grid-cols-[60px_150px_120px_130px_1fr_40px]">
                    <span className="text-sm font-semibold text-ink-700">#{i + 1}</span>
                    <input type="date" value={s.ex_factory_date ?? ''} onChange={(e) => setShips((a) => a.map((x) => (x._k === s._k ? { ...x, ex_factory_date: e.target.value } : x)))} className="input !py-2" aria-label="Ex-factory date" />
                    <input
                      value={s.qty ?? ''}
                      onChange={(e) => {
                        const v = e.target.value.replace(/[^0-9]/g, '')
                        setShips((a) => a.map((x) => (x._k === s._k ? { ...x, qty: v === '' ? null : Number(v) } : x)))
                      }}
                      className="input !py-2 text-right"
                      placeholder="Qty"
                      inputMode="numeric"
                      aria-label="Quantity"
                    />
                    <select value={s.shipment_mode ?? ''} onChange={(e) => setShips((a) => a.map((x) => (x._k === s._k ? { ...x, shipment_mode: e.target.value } : x)))} className="input-select !py-2" aria-label="Mode">
                      <option value="">Mode</option>
                      {SHIPMENT_MODES.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                    <input value={s.destination ?? ''} onChange={(e) => setShips((a) => a.map((x) => (x._k === s._k ? { ...x, destination: e.target.value } : x)))} className="input !py-2" placeholder="Destination / remarks" aria-label="Destination" />
                    <button type="button" onClick={() => setShips((a) => a.filter((x) => x._k !== s._k))} className="grid h-10 place-items-center rounded-xl text-red-600 hover:bg-red-50" aria-label="Remove shipment">
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => setShips((a) => [...a, { ...emptyShip(), shipment_mode: h.shipment_mode, destination: h.destination }])}
              className="btn-ghost mt-3 !py-2"
            >
              <Plus size={15} /> Add shipment
            </button>
          </div>

          <Field label="Remarks" className="mt-5">
            <textarea value={h.remarks} onChange={(e) => set('remarks', e.target.value)} rows={2} className="input resize-none" />
          </Field>
        </Card>

        <ErrorBox text={error} />

        <div className="sticky bottom-0 -mx-4 flex justify-end gap-2 border-t border-linen-200 bg-linen-100/90 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border sm:px-5">
          <Link to={back} className="btn-ghost">
            Cancel
          </Link>
          <button type="submit" disabled={saving} className="btn-primary min-w-40">
            {saving && <Spinner />} {mode === 'amend' ? 'Send for approval' : mode === 'edit' ? 'Save changes' : 'Save as draft'}
          </button>
        </div>
      </form>
    </div>
  )
}
