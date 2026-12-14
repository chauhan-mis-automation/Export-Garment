import { ArrowLeft, FlaskConical } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { MeasurementEditor } from '../../components/samples/SampleBits'
import { Card, ErrorBox, Field, Spinner } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { fetchBuyerOptions } from '../../lib/enquiries'
import {
  fetchDevelopers,
  fetchLinkOptions,
  fetchSample,
  fetchSampleMerchandisers,
  fetchStages,
  notifySamplesChanged,
  saveSample,
  type Measurements,
  type SampleStage,
} from '../../lib/samples'

type Opts = Awaited<ReturnType<typeof fetchLinkOptions>>
type Person = { id: string; full_name: string }
type LinkType = 'order' | 'enquiry' | 'none'

const blank = {
  stage_id: '',
  link: 'order' as LinkType,
  order_id: '',
  order_style_id: '',
  enquiry_id: '',
  buyer_id: '',
  style_ref: '',
  quantity: '1',
  size_color: '',
  required_date: '',
  developer_id: '',
  merchandiser_id: '',
  construction_details: '',
  feedback_days: '7',
}

/**
 * /sampling/new                — blank
 * /sampling/new?order=<id>     — order se (Fit / PP / TOP)
 * /sampling/new?enquiry=<id>   — enquiry se (Proto)
 * /sampling/:id/edit
 */
export default function SampleFormPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [title, setTitle] = useState<string | null>(null)
  const [stages, setStages] = useState<SampleStage[]>([])
  const [opts, setOpts] = useState<Opts>({ orders: [], enquiries: [] })
  const [buyers, setBuyers] = useState<{ id: string; legal_name: string; is_active: boolean }[]>([])
  const [devs, setDevs] = useState<Person[]>([])
  const [merchs, setMerchs] = useState<Person[]>([])
  const [f, setF] = useState(blank)
  const [m, setM] = useState<Measurements>({ sizes: [], rows: [] })
  const set = <K extends keyof typeof blank>(k: K, v: (typeof blank)[K]) => setF((x) => ({ ...x, [k]: v }))

  useEffect(() => {
    ;(async () => {
      try {
        const [st, o, b, d, mc] = await Promise.all([fetchStages(true), fetchLinkOptions(), fetchBuyerOptions(), fetchDevelopers(), fetchSampleMerchandisers()])
        setStages(st)
        setOpts(o)
        setBuyers(b)
        setDevs(d)
        setMerchs(mc)
        const me = profile?.id && mc.some((p) => p.id === profile.id) ? profile.id : ''
        if (id) {
          const s = await fetchSample(id)
          if (!s) throw new Error('Sample not found')
          if (['approved', 'rejected', 'cancelled'].includes(s.status)) throw new Error('This sample is closed and locked. It can no longer be edited.')
          setTitle(`${s.sample_no} · ${s.stage?.name} · Rev ${s.revision_no}`)
          setF({
            stage_id: String(s.stage_id),
            link: s.order_id ? 'order' : s.enquiry_id ? 'enquiry' : 'none',
            order_id: s.order_id ?? '',
            order_style_id: s.order_style_id ?? '',
            enquiry_id: s.enquiry_id ?? '',
            buyer_id: s.buyer_id,
            style_ref: s.style_ref,
            quantity: s.quantity == null ? '' : String(s.quantity),
            size_color: s.size_color ?? '',
            required_date: s.required_date ?? '',
            developer_id: s.developer_id ?? '',
            merchandiser_id: s.merchandiser_id ?? '',
            construction_details: s.construction_details ?? '',
            feedback_days: String(s.feedback_days),
          })
          setM(s.measurements)
        } else {
          const oid = params.get('order')
          const eid = params.get('enquiry')
          const ord = o.orders.find((x) => x.id === oid)
          const enq = o.enquiries.find((x) => x.id === eid)
          const firstStyle = ord?.styles[0]
          setF({
            ...blank,
            stage_id: String(st.find((x) => x.is_active && x.name === (enq ? 'Proto' : 'Fit'))?.id ?? ''),
            link: ord ? 'order' : enq ? 'enquiry' : 'order',
            order_id: ord?.id ?? '',
            order_style_id: firstStyle?.id ?? '',
            enquiry_id: enq?.id ?? '',
            buyer_id: ord?.buyer_id ?? enq?.buyer_id ?? '',
            style_ref: firstStyle ? firstStyle.description || firstStyle.style_no : enq ? [enq.product_category, enq.garment_type].filter(Boolean).join(' ') : '',
            merchandiser_id: (ord?.merchandiser_id && mc.some((p) => p.id === ord.merchandiser_id) ? ord.merchandiser_id : '') || me,
          })
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not load')
      } finally {
        setLoading(false)
      }
    })()
  }, [id, params, profile?.id])

  const order = opts.orders.find((o) => o.id === f.order_id)
  const style = order?.styles.find((s) => s.id === f.order_style_id)
  const enquiry = opts.enquiries.find((e) => e.id === f.enquiry_id)
  const stageList = useMemo(() => stages.filter((s) => s.is_active || String(s.id) === f.stage_id), [stages, f.stage_id])

  function pickOrder(oid: string) {
    const o = opts.orders.find((x) => x.id === oid)
    const st = o?.styles[0]
    setF((x) => ({
      ...x,
      order_id: oid,
      order_style_id: st?.id ?? '',
      buyer_id: o?.buyer_id ?? '',
      style_ref: st ? st.description || st.style_no : x.style_ref,
      merchandiser_id: x.merchandiser_id || (o?.merchandiser_id && merchs.some((p) => p.id === o.merchandiser_id) ? o.merchandiser_id : ''),
    }))
  }
  function pickStyle(sid: string) {
    const st = order?.styles.find((x) => x.id === sid)
    setF((x) => ({ ...x, order_style_id: sid, style_ref: st ? st.description || st.style_no : x.style_ref }))
  }
  function pickEnquiry(eid: string) {
    const e = opts.enquiries.find((x) => x.id === eid)
    setF((x) => ({
      ...x,
      enquiry_id: eid,
      buyer_id: e?.buyer_id ?? '',
      style_ref: x.style_ref || (e ? [e.product_category, e.garment_type].filter(Boolean).join(' ') : ''),
    }))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!f.stage_id) return setError('Select the sample type (Proto, Fit, Size Set, PP, TOP…).')
    if (f.link === 'order' && !f.order_id) return setError('Select the order, or choose another "Linked to" option.')
    if (f.link === 'enquiry' && !f.enquiry_id) return setError('Select the enquiry, or choose another "Linked to" option.')
    if (f.link === 'none' && !f.buyer_id) return setError('Select the buyer.')
    if (!f.style_ref.trim()) return setError('Style / product description is required.')
    const days = Number(f.feedback_days)
    if (!(days >= 1 && days <= 90)) return setError('Buyer feedback days must be between 1 and 90.')
    const rows = m.rows.filter((r) => r.pom.trim())
    setSaving(true)
    try {
      const sid = await saveSample(id ?? null, {
        stage_id: f.stage_id,
        buyer_id: f.buyer_id || null,
        order_id: f.link === 'order' ? f.order_id || null : null,
        order_style_id: f.link === 'order' ? f.order_style_id || null : null,
        enquiry_id: f.link === 'enquiry' ? f.enquiry_id || null : null,
        style_ref: f.style_ref.trim(),
        quantity: f.quantity || null,
        size_color: f.size_color.trim() || null,
        required_date: f.required_date || null,
        developer_id: f.developer_id || null,
        merchandiser_id: f.merchandiser_id || null,
        construction_details: f.construction_details.trim() || null,
        measurements: { sizes: m.sizes, rows: rows.map((r) => ({ pom: r.pom.trim(), tol: r.tol.trim(), values: r.values })) },
        feedback_days: days,
      })
      notifySamplesChanged()
      navigate(`/sampling/${sid}`, { replace: true, state: { toast: id ? 'Sample saved' : 'Sample requested — developer notified' } })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save')
      setSaving(false)
    }
  }

  if (loading) return <FullPageLoader />
  if (error && id && !title)
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-text-muted">{error}</p>
        <Link to={`/sampling/${id}`} className="btn-ghost mt-4">
          <ArrowLeft size={16} /> Back
        </Link>
      </div>
    )

  const back = id ? `/sampling/${id}` : params.get('order') ? `/orders/${params.get('order')}` : params.get('enquiry') ? `/enquiries/${params.get('enquiry')}` : '/sampling'

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-center gap-3">
        <Link to={back} className="btn-ghost !px-2.5" aria-label="Back">
          <ArrowLeft size={18} />
        </Link>
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">{id ? 'Edit sample' : 'New sample request'}</h2>
          <p className="text-sm text-text-muted">{title ?? 'Sample number (SMP-…) is generated automatically on save'}</p>
        </div>
      </div>

      <form onSubmit={submit} className="space-y-6" noValidate>
        <Card title="Sample request">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Sample type / stage" required>
              <select value={f.stage_id} onChange={(e) => set('stage_id', e.target.value)} className="input-select w-full">
                <option value="">Select…</option>
                {stageList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Linked to" required className="sm:col-span-1 lg:col-span-3">
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ['order', 'Order style (Fit / PP / TOP)'],
                    ['enquiry', 'Enquiry (Proto, before order)'],
                    ['none', 'Buyer only'],
                  ] as const
                ).map(([k, l]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => set('link', k)}
                    className={`rounded-full px-3.5 py-2 text-sm font-medium transition ${f.link === k ? 'bg-ink-700 text-white' : 'bg-white text-text-strong ring-1 ring-linen-300 hover:ring-ink-200'}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </Field>

            {f.link === 'order' && (
              <>
                <Field label="Order" required className="sm:col-span-2" hint={order ? `Buyer: ${order.buyer?.legal_name ?? ""}` : undefined}>
                  <select value={f.order_id} onChange={(e) => pickOrder(e.target.value)} className="input-select w-full">
                    <option value="">Select order…</option>
                    {opts.orders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.order_no} — {o.buyer?.legal_name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Style" className="sm:col-span-2">
                  <select value={f.order_style_id} onChange={(e) => pickStyle(e.target.value)} className="input-select w-full" disabled={!order}>
                    <option value="">—</option>
                    {order?.styles.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.style_no} {s.description ? `— ${s.description}` : ''}
                      </option>
                    ))}
                  </select>
                </Field>
              </>
            )}
            {f.link === 'enquiry' && (
              <Field label="Enquiry" required className="sm:col-span-2" hint={enquiry ? `Buyer: ${enquiry.buyer?.legal_name ?? ""}` : undefined}>
                <select value={f.enquiry_id} onChange={(e) => pickEnquiry(e.target.value)} className="input-select w-full">
                  <option value="">Select enquiry…</option>
                  {opts.enquiries.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.enquiry_no} — {e.buyer?.legal_name} {e.garment_type ? `· ${e.garment_type}` : ''}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {f.link === 'none' && (
              <Field label="Buyer" required className="sm:col-span-2">
                <select value={f.buyer_id} onChange={(e) => set('buyer_id', e.target.value)} className="input-select w-full">
                  <option value="">Select buyer…</option>
                  {buyers
                    .filter((b) => b.is_active || b.id === f.buyer_id)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.legal_name}
                      </option>
                    ))}
                </select>
              </Field>
            )}

            <Field label="Style / product description" required className="sm:col-span-2">
              <input value={f.style_ref} onChange={(e) => set('style_ref', e.target.value)} className="input" placeholder="e.g. Men's crew neck T-shirt, 180 GSM" />
            </Field>
            <Field label="Quantity (pcs)">
              <input type="number" min={1} value={f.quantity} onChange={(e) => set('quantity', e.target.value)} className="input" />
            </Field>
            <Field label="Size / colour">
              <input value={f.size_color} onChange={(e) => set('size_color', e.target.value)} className="input" placeholder="e.g. M · Black" />
            </Field>
            <Field label="Required date">
              <input type="date" value={f.required_date} onChange={(e) => set('required_date', e.target.value)} className="input" />
            </Field>
            <Field label="Developer (sampling team)" hint={devs.length ? 'Gets a notification' : 'No Sampling Team user yet — add one in Users & Roles'}>
              <select value={f.developer_id} onChange={(e) => set('developer_id', e.target.value)} className="input-select w-full">
                <option value="">—</option>
                {devs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Merchandiser">
              <select value={f.merchandiser_id} onChange={(e) => set('merchandiser_id', e.target.value)} className="input-select w-full">
                <option value="">—</option>
                {merchs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Buyer feedback expected in (days)" hint="After dispatch. Then an overdue alert is sent.">
              <input type="number" min={1} max={90} value={f.feedback_days} onChange={(e) => set('feedback_days', e.target.value)} className="input" />
            </Field>
          </div>
        </Card>

        <Card title="Construction details" subtitle="Stitching, seams, trims, labels, wash — anything the sampling team must follow">
          <textarea
            value={f.construction_details}
            onChange={(e) => set('construction_details', e.target.value)}
            rows={5}
            className="input resize-y"
            placeholder={'e.g.\nNeck: 1x1 rib, 2 cm, twin-needle topstitch\nShoulder: back-neck tape\nHem & sleeves: 2.5 cm coverstitch\nLabel: main label at back neck, care label left side seam'}
          />
          <p className="mt-2 text-xs text-text-muted">Tech pack and reference images are uploaded on the sample page after saving.</p>
        </Card>

        <Card title="Measurement chart" subtitle="Point of measure × size, with tolerance">
          <MeasurementEditor value={m} onChange={setM} suggestSizes={style?.sizes?.filter((s) => !m.sizes.includes(s)).length ? style.sizes : undefined} />
        </Card>

        <ErrorBox text={error} />
        <div className="flex justify-end gap-2">
          <Link to={back} className="btn-ghost">
            Cancel
          </Link>
          <button type="submit" disabled={saving} className="btn-primary">
            {saving ? <Spinner /> : <FlaskConical size={16} />} {id ? 'Save changes' : 'Request sample'}
          </button>
        </div>
      </form>
    </div>
  )
}
