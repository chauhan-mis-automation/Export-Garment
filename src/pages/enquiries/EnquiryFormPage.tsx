import { ArrowLeft, FileUp, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { Card, ErrorBox, Field, Spinner } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { CURRENCIES } from '../../lib/buyers'
import {
  ATTACHMENT_CATEGORIES,
  FABRIC_SUGGESTIONS,
  GARMENT_TYPE_SUGGESTIONS,
  MAX_FILE_MB,
  PRIORITIES,
  PRODUCT_CATEGORY_SUGGESTIONS,
  SOURCES,
  createEnquiry,
  fetchBuyerOptions,
  fetchEnquiry,
  fetchSalespeople,
  formatBytes,
  todayISO,
  updateEnquiry,
  uploadAttachment,
  type AttachmentCategory,
  type EnquiryInput,
  type Priority,
  type Source,
} from '../../lib/enquiries'

type BuyerOpt = Awaited<ReturnType<typeof fetchBuyerOptions>>[number]
export type QueuedFile = { key: string; file: File; category: AttachmentCategory }

const guessCategory = (f: File): AttachmentCategory =>
  f.type.startsWith('image/') ? 'reference_image' : /tech.?pack/i.test(f.name) ? 'tech_pack' : 'buyer_attachment'

export default function EnquiryFormPage() {
  const { id } = useParams()
  const isEdit = !!id
  const navigate = useNavigate()
  const { profile } = useAuth()

  const [buyers, setBuyers] = useState<BuyerOpt[]>([])
  const [people, setPeople] = useState<{ id: string; full_name: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [enquiryNo, setEnquiryNo] = useState<string | null>(null)

  const [f, setF] = useState({
    enquiry_date: todayISO(),
    buyer_id: '',
    contact_id: '',
    source: 'email' as Source,
    owner_id: profile?.id ?? '',
    priority: 'medium' as Priority,
    product_category: '',
    garment_type: '',
    fabric: '',
    expected_qty: '',
    size_color_details: '',
    target_price: '',
    currency: 'USD',
    required_delivery_date: '',
  })
  const [files, setFiles] = useState<QueuedFile[]>([])
  const [saving, setSaving] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }))

  useEffect(() => {
    let cancel = false
    ;(async () => {
      try {
        const [b, p, e] = await Promise.all([fetchBuyerOptions(), fetchSalespeople(), id ? fetchEnquiry(id) : Promise.resolve(null)])
        if (cancel) return
        setBuyers(b)
        setPeople(p)
        if (e) {
          setEnquiryNo(e.enquiry_no)
          setF({
            enquiry_date: e.enquiry_date,
            buyer_id: e.buyer_id,
            contact_id: e.contact_id ?? '',
            source: e.source,
            owner_id: e.owner_id,
            priority: e.priority,
            product_category: e.product_category ?? '',
            garment_type: e.garment_type ?? '',
            fabric: e.fabric ?? '',
            expected_qty: e.expected_qty?.toString() ?? '',
            size_color_details: e.size_color_details ?? '',
            target_price: e.target_price?.toString() ?? '',
            currency: e.currency,
            required_delivery_date: e.required_delivery_date ?? '',
          })
        } else if (id) {
          setError('Enquiry not found.')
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
  }, [id])

  const buyer = useMemo(() => buyers.find((b) => b.id === f.buyer_id), [buyers, f.buyer_id])
  const buyerChoices = useMemo(() => buyers.filter((b) => b.is_active || b.id === f.buyer_id), [buyers, f.buyer_id])

  function pickBuyer(bid: string) {
    const b = buyers.find((x) => x.id === bid)
    setF((p) => ({ ...p, buyer_id: bid, contact_id: b?.contacts[0]?.id ?? '', currency: b?.currency ?? p.currency }))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!f.buyer_id) return setError('Select a buyer.')
    if (!f.owner_id) return setError('Select an owner / salesperson.')
    const qty = f.expected_qty ? Number(f.expected_qty) : null
    if (qty !== null && (!Number.isInteger(qty) || qty <= 0)) return setError('Expected quantity must be a valid number.')
    const price = f.target_price ? Number(f.target_price) : null
    if (price !== null && (Number.isNaN(price) || price < 0)) return setError('Target price must be a valid number.')
    if (f.required_delivery_date && f.required_delivery_date < f.enquiry_date)
      return setError('Delivery date cannot be before the enquiry date.')

    const input: EnquiryInput = {
      enquiry_date: f.enquiry_date,
      buyer_id: f.buyer_id,
      contact_id: f.contact_id || null,
      source: f.source,
      owner_id: f.owner_id,
      priority: f.priority,
      product_category: f.product_category.trim() || null,
      garment_type: f.garment_type.trim() || null,
      fabric: f.fabric.trim() || null,
      expected_qty: qty,
      size_color_details: f.size_color_details.trim() || null,
      target_price: price,
      currency: f.currency,
      required_delivery_date: f.required_delivery_date || null,
    }

    let enquiryId = id
    try {
      setSaving('Saving…')
      if (isEdit && id) await updateEnquiry(id, input)
      else enquiryId = (await createEnquiry(input)).id
    } catch (err) {
      setSaving(null)
      return setError(err instanceof Error ? err.message : 'Could not save')
    }

    // Files upload (enquiry save hone ke baad)
    const failed: string[] = []
    for (let i = 0; i < files.length; i++) {
      setSaving(`Uploading ${i + 1}/${files.length}…`)
      try {
        await uploadAttachment(enquiryId!, files[i].file, files[i].category)
      } catch (err) {
        failed.push(err instanceof Error ? err.message : files[i].file.name)
      }
    }
    setSaving(null)
    navigate(`/enquiries/${enquiryId}`, {
      replace: true,
      state: { toast: failed.length ? `Enquiry saved, but ${failed.length} file(s) failed to upload` : isEdit ? 'Enquiry updated' : 'Enquiry created' },
    })
  }

  if (loading) return <FullPageLoader />

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-center gap-3">
        <Link to={isEdit ? `/enquiries/${id}` : '/enquiries'} className="btn-ghost !px-2.5" aria-label="Back">
          <ArrowLeft size={18} />
        </Link>
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">{isEdit ? 'Edit enquiry' : 'New enquiry'}</h2>
          <p className="text-sm text-text-muted">{enquiryNo ?? 'Enquiry number is generated automatically on save'}</p>
        </div>
      </div>

      {buyers.length === 0 && (
        <div className="rounded-xl border border-marigold-300 bg-marigold-100 px-4 py-3 text-sm text-marigold-600">
          Add a buyer first —{' '}
          <Link to="/buyers" className="font-semibold underline">
            Buyers
          </Link>
        </div>
      )}

      <form onSubmit={submit} className="space-y-6" noValidate>
        <Card title="Enquiry details">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Buyer" required className="lg:col-span-2">
              <select value={f.buyer_id} onChange={(e) => pickBuyer(e.target.value)} className="input-select w-full">
                <option value="">Select buyer…</option>
                {buyerChoices.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.legal_name} — {b.country}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Buyer contact">
              <select
                value={f.contact_id}
                onChange={(e) => set('contact_id', e.target.value)}
                disabled={!buyer}
                className="input-select w-full disabled:bg-linen-100"
              >
                <option value="">{buyer?.contacts.length ? 'Select contact…' : 'No contacts'}</option>
                {buyer?.contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.designation ? ` (${c.designation})` : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Enquiry channel / source" required>
              <select value={f.source} onChange={(e) => set('source', e.target.value as Source)} className="input-select w-full">
                {SOURCES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Enquiry date" required>
              <input type="date" value={f.enquiry_date} onChange={(e) => set('enquiry_date', e.target.value)} className="input" />
            </Field>
            <Field label="Owner / salesperson" required>
              <select value={f.owner_id} onChange={(e) => set('owner_id', e.target.value)} className="input-select w-full">
                <option value="">Select…</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                  </option>
                ))}
              </select>
            </Field>
            <div className="sm:col-span-2 lg:col-span-3">
              <span className="mb-1.5 block text-sm font-medium text-text-strong">Priority</span>
              <div className="flex gap-2">
                {PRIORITIES.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => set('priority', p.value)}
                    aria-pressed={f.priority === p.value}
                    className={`flex-1 rounded-xl px-4 py-2 text-sm font-medium ring-1 transition sm:flex-none ${
                      f.priority === p.value ? 'bg-ink-700 text-white ring-ink-700' : 'bg-white text-text-strong ring-linen-300 hover:ring-ink-200'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Card>

        <Card title="Buyer requirement">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Product category">
              <input value={f.product_category} onChange={(e) => set('product_category', e.target.value)} className="input" list="cat-list" placeholder="Kidswear" />
              <datalist id="cat-list">
                {PRODUCT_CATEGORY_SUGGESTIONS.map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>
            </Field>
            <Field label="Garment type">
              <input value={f.garment_type} onChange={(e) => set('garment_type', e.target.value)} className="input" list="gt-list" placeholder="T-shirt" />
              <datalist id="gt-list">
                {GARMENT_TYPE_SUGGESTIONS.map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>
            </Field>
            <Field label="Fabric">
              <input value={f.fabric} onChange={(e) => set('fabric', e.target.value)} className="input" list="fab-list" placeholder="100% Cotton single jersey" />
              <datalist id="fab-list">
                {FABRIC_SUGGESTIONS.map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>
            </Field>
            <Field label="Expected quantity (pcs)">
              <input
                value={f.expected_qty}
                onChange={(e) => set('expected_qty', e.target.value.replace(/[^0-9]/g, ''))}
                className="input"
                inputMode="numeric"
                placeholder="10000"
              />
            </Field>
            <Field label="Target price (per pc)">
              <div className="flex gap-2">
                <select value={f.currency} onChange={(e) => set('currency', e.target.value)} className="input-select w-24 shrink-0">
                  {CURRENCIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <input
                  value={f.target_price}
                  onChange={(e) => set('target_price', e.target.value.replace(/[^0-9.]/g, ''))}
                  className="input"
                  inputMode="decimal"
                  placeholder="4.10"
                />
              </div>
            </Field>
            <Field label="Required delivery date">
              <input type="date" value={f.required_delivery_date} onChange={(e) => set('required_delivery_date', e.target.value)} className="input" />
            </Field>
            <Field label="Size / color details" className="sm:col-span-2 lg:col-span-3" hint="e.g. Sizes S–XL, colors Black & White, ratio 1:2:2:1">
              <textarea
                value={f.size_color_details}
                onChange={(e) => set('size_color_details', e.target.value)}
                rows={3}
                className="input resize-none"
              />
            </Field>
          </div>
        </Card>

        <Card title="Attachments" subtitle={`Tech pack, reference images, specification files · max ${MAX_FILE_MB} MB per file`}>
          <FilePicker files={files} onChange={setFiles} />
          {isEdit && <p className="mt-3 text-xs text-text-muted">Files uploaded earlier are shown on the enquiry detail page.</p>}
        </Card>

        <ErrorBox text={error} />

        <div className="sticky bottom-0 -mx-4 flex justify-end gap-2 border-t border-linen-200 bg-linen-100/90 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border sm:px-5">
          <Link to={isEdit ? `/enquiries/${id}` : '/enquiries'} className="btn-ghost">
            Cancel
          </Link>
          <button type="submit" disabled={!!saving} className="btn-primary min-w-36">
            {saving ? (
              <>
                <Spinner /> {saving}
              </>
            ) : isEdit ? (
              'Save changes'
            ) : (
              'Create enquiry'
            )}
          </button>
        </div>
      </form>
    </div>
  )
}

/* ---------- File picker (reused on detail page) ---------- */
export function FilePicker({ files, onChange }: { files: QueuedFile[]; onChange: (f: QueuedFile[]) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [drag, setDrag] = useState(false)

  function add(list: FileList | null) {
    if (!list) return
    onChange([...files, ...Array.from(list).map((file) => ({ key: crypto.randomUUID(), file, category: guessCategory(file) }))])
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setDrag(true)
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDrag(false)
          add(e.dataTransfer.files)
        }}
        className={`flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-8 text-center transition ${
          drag ? 'border-ink-500 bg-ink-50' : 'border-linen-300 bg-white hover:border-ink-200 hover:bg-ink-50/40'
        }`}
      >
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-ink-50 text-ink-600">
          <FileUp size={20} />
        </span>
        <span className="text-sm font-medium text-text-strong">Drop files here or click to browse</span>
        <span className="text-xs text-text-muted">PDF, images, Excel, Word…</span>
      </button>
      <input ref={input} type="file" multiple hidden onChange={(e) => (add(e.target.files), (e.target.value = ''))} />

      {files.length > 0 && (
        <ul className="space-y-2">
          {files.map((q) => (
            <li key={q.key} className="flex flex-col gap-2 rounded-xl bg-white p-3 ring-1 ring-linen-200 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-text-strong">{q.file.name}</p>
                <p className="text-xs text-text-muted">{formatBytes(q.file.size)}</p>
              </div>
              <div className="flex gap-2">
                <select
                  value={q.category}
                  onChange={(e) => onChange(files.map((x) => (x.key === q.key ? { ...x, category: e.target.value as AttachmentCategory } : x)))}
                  className="input-select flex-1 !py-2 sm:w-44"
                >
                  {ATTACHMENT_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => onChange(files.filter((x) => x.key !== q.key))}
                  className="grid w-10 place-items-center rounded-xl text-red-600 ring-1 ring-linen-300 hover:bg-red-50"
                  aria-label="Remove file"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
