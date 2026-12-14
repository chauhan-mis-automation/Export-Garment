import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Globe,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Power,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import Modal from '../../components/ui/Modal'
import { useAuth } from '../../context/AuthContext'
import {
  BUYER_EDIT_ROLES,
  COMM_PREFS,
  COUNTRY_SUGGESTIONS,
  CURRENCIES,
  PAYMENT_TERM_SUGGESTIONS,
  fetchBuyers,
  saveBuyer,
  setBuyerActive,
  type Buyer,
  type BuyerContact,
  type CommPref,
} from '../../lib/buyers'

type Toast = { type: 'success' | 'error'; text: string } | null

const prefIcon: Record<CommPref, typeof Mail> = { email: Mail, whatsapp: MessageCircle, phone: Phone }

export default function BuyersPage() {
  const { profile } = useAuth()
  const canEdit = BUYER_EDIT_ROLES.includes(profile?.role?.code ?? '')

  const [buyers, setBuyers] = useState<Buyer[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [toast, setToast] = useState<Toast>(null)

  const [search, setSearch] = useState('')
  const [country, setCountry] = useState('all')
  const [status, setStatus] = useState<'all' | 'active' | 'inactive'>('active')

  const [editing, setEditing] = useState<Buyer | 'new' | null>(null)
  const [viewing, setViewing] = useState<Buyer | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      setBuyers(await fetchBuyers())
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load buyers')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(t)
  }, [toast])

  const countries = useMemo(() => [...new Set(buyers.map((b) => b.country))].sort(), [buyers])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return buyers.filter((b) => {
      if (country !== 'all' && b.country !== country) return false
      if (status === 'active' && !b.is_active) return false
      if (status === 'inactive' && b.is_active) return false
      if (!q) return true
      return [b.legal_name, b.country, b.website ?? '', ...b.contacts.flatMap((c) => [c.name, c.email ?? '', c.phone ?? ''])].some(
        (v) => v.toLowerCase().includes(q),
      )
    })
  }, [buyers, search, country, status])

  async function toggleActive(b: Buyer) {
    try {
      await setBuyerActive(b.id, !b.is_active)
      setToast({ type: 'success', text: `${b.legal_name} marked ${b.is_active ? 'inactive' : 'active'}` })
      setViewing(null)
      load()
    } catch (e) {
      setToast({ type: 'error', text: e instanceof Error ? e.message : 'Could not change status' })
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Buyers</h2>
          <p className="mt-1 text-sm text-text-muted">
            {buyers.filter((b) => b.is_active).length} active buyers · {countries.length} countries
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="btn-ghost" aria-label="Refresh" title="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          {canEdit && (
            <button onClick={() => setEditing('new')} className="btn-primary">
              <Plus size={17} /> Add buyer
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={17} className="mt-0.5 shrink-0" /> {loadError}
        </div>
      )}

      <section className="rounded-2xl bg-linen-50 ring-1 ring-linen-200">
        {/* Toolbar */}
        <div className="flex flex-col gap-3 border-b border-linen-200 p-4 md:flex-row md:items-center">
          <div className="flex flex-1 items-center gap-2 rounded-xl border border-linen-300 bg-white px-3 focus-within:border-ink-500 focus-within:shadow-[0_0_0_4px_rgb(82_96_191/0.12)]">
            <Search size={17} className="text-text-muted" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by buyer, country, contact or email…"
              className="w-full bg-transparent py-2.5 text-sm outline-none placeholder:text-[#b3ad9f]"
            />
          </div>
          <div className="flex gap-2">
            <select value={country} onChange={(e) => setCountry(e.target.value)} className="input-select flex-1 md:w-48">
              <option value="all">All countries</option>
              {countries.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as typeof status)}
              className="input-select flex-1 md:w-36"
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="all">All status</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="space-y-3 p-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-linen-200/60" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-ink-50 text-ink-600">
              <Building2 size={22} />
            </div>
            <p className="mt-3 text-sm text-text-muted">
              {buyers.length === 0 ? 'No buyers yet.' : 'No buyers match this filter.'}
            </p>
            {buyers.length === 0 && canEdit && (
              <button onClick={() => setEditing('new')} className="btn-primary mt-4">
                <Plus size={17} /> Add your first buyer
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs tracking-wide text-text-muted uppercase">
                    <th className="px-5 py-3 font-medium">Buyer</th>
                    <th className="px-5 py-3 font-medium">Main contact</th>
                    <th className="px-5 py-3 font-medium">Currency</th>
                    <th className="px-5 py-3 font-medium">Payment terms</th>
                    <th className="px-5 py-3 font-medium">Prefers</th>
                    <th className="px-5 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((b, i) => (
                    <motion.tr
                      key={b.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: Math.min(i, 15) * 0.03 }}
                      onClick={() => setViewing(b)}
                      className="cursor-pointer border-t border-linen-200 transition-colors hover:bg-white/70"
                    >
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <BuyerAvatar name={b.legal_name} active={b.is_active} />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-text-strong">{b.legal_name}</p>
                            <p className="truncate text-xs text-text-muted">{b.country}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        {b.contacts[0] ? (
                          <>
                            <p className="text-text-strong">{b.contacts[0].name}</p>
                            <p className="text-xs text-text-muted">
                              {b.contacts[0].email ?? b.contacts[0].phone ?? ''}
                              {b.contacts.length > 1 && ` · +${b.contacts.length - 1} more`}
                            </p>
                          </>
                        ) : (
                          <span className="text-text-muted">—</span>
                        )}
                      </td>
                      <td className="px-5 py-3">
                        <span className="rounded-md bg-ink-50 px-2 py-1 font-mono text-xs font-medium text-ink-700">{b.currency}</span>
                      </td>
                      <td className="max-w-[220px] truncate px-5 py-3 text-text-muted">{b.payment_terms ?? '—'}</td>
                      <td className="px-5 py-3">
                        <PrefIcons prefs={b.communication_preferences} />
                      </td>
                      <td className="px-5 py-3" onClick={(e) => e.stopPropagation()}>
                        <div className="flex justify-end gap-1">
                          {canEdit && (
                            <>
                              <IconBtn title="Edit" onClick={() => setEditing(b)} className="text-ink-700 hover:bg-ink-50">
                                <Pencil size={15} />
                              </IconBtn>
                              <IconBtn
                                title={b.is_active ? 'Mark inactive' : 'Mark active'}
                                onClick={() => toggleActive(b)}
                                className={b.is_active ? 'text-red-600 hover:bg-red-50' : 'text-emerald-700 hover:bg-emerald-50'}
                              >
                                <Power size={15} />
                              </IconBtn>
                            </>
                          )}
                        </div>
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <ul className="divide-y divide-linen-200 md:hidden">
              {filtered.map((b) => (
                <li key={b.id}>
                  <button onClick={() => setViewing(b)} className="flex w-full items-start gap-3 p-4 text-left active:bg-white/70">
                    <BuyerAvatar name={b.legal_name} active={b.is_active} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-text-strong">{b.legal_name}</p>
                      <p className="truncate text-xs text-text-muted">
                        {b.country} · {b.contacts[0]?.name ?? 'No contact'}
                      </p>
                      <div className="mt-2 flex items-center gap-2">
                        <span className="rounded-md bg-ink-50 px-2 py-0.5 font-mono text-xs font-medium text-ink-700">{b.currency}</span>
                        <PrefIcons prefs={b.communication_preferences} />
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <BuyerDetailModal
        buyer={viewing}
        canEdit={canEdit}
        onClose={() => setViewing(null)}
        onEdit={(b) => {
          setViewing(null)
          setEditing(b)
        }}
        onToggle={toggleActive}
      />

      <BuyerFormModal
        key={editing === 'new' ? 'new' : editing?.id ?? 'none'}
        buyer={editing}
        onClose={() => setEditing(null)}
        onSaved={(msg) => {
          setEditing(null)
          setToast({ type: 'success', text: msg })
          load()
        }}
      />

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className={`fixed right-4 bottom-4 left-4 z-[70] flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium shadow-lg sm:left-auto ${
              toast.type === 'success' ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
            }`}
          >
            {toast.type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
            {toast.text}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/* ================= Small pieces ================= */

function BuyerAvatar({ name, active }: { name: string; active: boolean }) {
  const initials = name
    .replace(/\b(ltd|limited|inc|llc|gmbh|pvt|co)\b\.?/gi, '')
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
  return (
    <div
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-sm font-semibold ring-1 ${
        active ? 'bg-ink-50 text-ink-700 ring-ink-100' : 'bg-linen-200 text-text-muted ring-linen-300'
      }`}
    >
      {initials || '?'}
    </div>
  )
}

function PrefIcons({ prefs }: { prefs: CommPref[] }) {
  if (!prefs.length) return <span className="text-text-muted">—</span>
  return (
    <div className="flex gap-1">
      {prefs.map((p) => {
        const Icon = prefIcon[p]
        return (
          <span key={p} title={p} className="grid h-7 w-7 place-items-center rounded-lg bg-marigold-100 text-marigold-600">
            <Icon size={14} />
          </span>
        )
      })}
    </div>
  )
}

function IconBtn({ children, className, ...rest }: { children: ReactNode; className: string; title: string; onClick: () => void }) {
  return (
    <button {...rest} className={`grid h-8 w-8 place-items-center rounded-lg transition ${className}`}>
      {children}
    </button>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-4">
      <legend className="mb-3 text-xs font-semibold tracking-[0.14em] text-marigold-600 uppercase">{title}</legend>
      {children}
    </fieldset>
  )
}

function Field({ label, required, hint, children }: { label: string; required?: boolean; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-text-strong">
        {label} {required && <span className="text-red-500">*</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-text-muted">{hint}</span>}
    </label>
  )
}

/* ================= Detail modal ================= */

function BuyerDetailModal({
  buyer,
  canEdit,
  onClose,
  onEdit,
  onToggle,
}: {
  buyer: Buyer | null
  canEdit: boolean
  onClose: () => void
  onEdit: (b: Buyer) => void
  onToggle: (b: Buyer) => void
}) {
  const b = buyer
  return (
    <Modal
      open={!!b}
      onClose={onClose}
      size="lg"
      title={b?.legal_name ?? ''}
      subtitle={b ? `${b.country}${b.is_active ? '' : ' · Inactive'}` : undefined}
      footer={
        canEdit && b ? (
          <>
            <button onClick={() => onToggle(b)} className="btn-ghost">
              <Power size={15} /> {b.is_active ? 'Mark inactive' : 'Mark active'}
            </button>
            <button onClick={() => onEdit(b)} className="btn-primary">
              <Pencil size={15} /> Edit
            </button>
          </>
        ) : undefined
      }
    >
      {b && (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <Info label="Address" value={b.address} wide />
            <Info
              label="Website"
              value={
                b.website ? (
                  <a
                    href={/^https?:\/\//.test(b.website) ? b.website : `https://${b.website}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-ink-600 hover:underline"
                  >
                    <Globe size={14} /> {b.website}
                  </a>
                ) : null
              }
            />
            <Info label="Communication preferences" value={<PrefIcons prefs={b.communication_preferences} />} />
            <Info label="Currency" value={b.currency} />
            <Info label="Payment terms" value={b.payment_terms} />
            <Info label="Shipping preferences" value={b.shipping_preferences} wide />
            <Info label="Quality requirements" value={b.quality_requirements} wide />
          </div>

          <div>
            <p className="mb-3 text-xs font-semibold tracking-[0.14em] text-marigold-600 uppercase">
              Contacts ({b.contacts.length})
            </p>
            {b.contacts.length === 0 ? (
              <p className="text-sm text-text-muted">No contacts.</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {b.contacts.map((c) => (
                  <li key={c.id} className="rounded-xl bg-white p-4 ring-1 ring-linen-200">
                    <p className="font-medium text-text-strong">{c.name}</p>
                    {c.designation && <p className="text-xs text-text-muted">{c.designation}</p>}
                    <div className="mt-2 space-y-1 text-sm">
                      {c.email && (
                        <a href={`mailto:${c.email}`} className="flex items-center gap-2 text-ink-600 hover:underline">
                          <Mail size={14} /> {c.email}
                        </a>
                      )}
                      {c.phone && (
                        <a href={`tel:${c.phone}`} className="flex items-center gap-2 text-ink-600 hover:underline">
                          <Phone size={14} /> {c.phone}
                        </a>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}

function Info({ label, value, wide }: { label: string; value: ReactNode; wide?: boolean }) {
  return (
    <div className={`rounded-xl bg-white px-4 py-3 ring-1 ring-linen-200 ${wide ? 'sm:col-span-2' : ''}`}>
      <p className="text-xs text-text-muted">{label}</p>
      <div className="mt-1 text-sm whitespace-pre-line text-text-strong">{value || '—'}</div>
    </div>
  )
}

/* ================= Add / Edit form ================= */

type FormContact = BuyerContact & { _k: string }
const emptyContact = (): FormContact => ({ _k: crypto.randomUUID(), name: '', designation: '', email: '', phone: '' })

function BuyerFormModal({
  buyer,
  onClose,
  onSaved,
}: {
  buyer: Buyer | 'new' | null
  onClose: () => void
  onSaved: (msg: string) => void
}) {
  const existing = buyer && buyer !== 'new' ? buyer : null
  const [f, setF] = useState({
    legal_name: existing?.legal_name ?? '',
    country: existing?.country ?? '',
    address: existing?.address ?? '',
    website: existing?.website ?? '',
    communication_preferences: existing?.communication_preferences ?? (['email'] as CommPref[]),
    payment_terms: existing?.payment_terms ?? '',
    currency: existing?.currency ?? 'USD',
    shipping_preferences: existing?.shipping_preferences ?? '',
    quality_requirements: existing?.quality_requirements ?? '',
  })
  const [contacts, setContacts] = useState<FormContact[]>(
    existing?.contacts.length ? existing.contacts.map((c) => ({ ...c, _k: c.id ?? crypto.randomUUID() })) : [emptyContact()],
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }))

  function togglePref(p: CommPref) {
    set(
      'communication_preferences',
      f.communication_preferences.includes(p)
        ? f.communication_preferences.filter((x) => x !== p)
        : [...f.communication_preferences, p],
    )
  }

  function updateContact(i: number, k: keyof BuyerContact, v: string) {
    setContacts((cs) => cs.map((c, idx) => (idx === i ? { ...c, [k]: v } : c)))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!f.legal_name.trim()) return setError('Enter the legal name.')
    if (!f.country.trim()) return setError('Enter the country.')
    const filled = contacts.map(({ _k: _omit, ...c }) => c).filter((c) => c.name.trim() || c.email?.trim() || c.phone?.trim())
    if (filled.some((c) => !c.name.trim())) return setError('Enter a name for each contact (or remove empty rows).')
    if (filled.some((c) => c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email.trim())))
      return setError('One of the contact emails is invalid.')

    setSaving(true)
    try {
      await saveBuyer({ ...f, id: existing?.id }, filled)
      onSaved(existing ? 'Buyer updated' : `${f.legal_name.trim()} added`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={buyer !== null}
      onClose={onClose}
      size="lg"
      title={existing ? 'Edit buyer' : 'Add buyer'}
      subtitle={existing?.legal_name ?? 'Buyer / company master'}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button type="submit" form="buyer-form" disabled={saving} className="btn-primary">
            {saving && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
            {existing ? 'Save changes' : 'Add buyer'}
          </button>
        </>
      }
    >
      <form id="buyer-form" onSubmit={submit} className="space-y-7" noValidate>
        <Section title="Company">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Legal name" required>
              <input value={f.legal_name} onChange={(e) => set('legal_name', e.target.value)} className="input" placeholder="ABC Fashion Ltd" />
            </Field>
            <Field label="Country" required>
              <input
                value={f.country}
                onChange={(e) => set('country', e.target.value)}
                className="input"
                placeholder="United Kingdom"
                list="country-list"
              />
              <datalist id="country-list">
                {COUNTRY_SUGGESTIONS.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>
          </div>
          <Field label="Address">
            <textarea value={f.address} onChange={(e) => set('address', e.target.value)} rows={2} className="input resize-none" />
          </Field>
          <Field label="Website">
            <input value={f.website} onChange={(e) => set('website', e.target.value)} className="input" placeholder="www.abcfashion.com" />
          </Field>
          <div>
            <span className="mb-1.5 block text-sm font-medium text-text-strong">Communication preferences</span>
            <div className="flex flex-wrap gap-2">
              {COMM_PREFS.map((p) => {
                const on = f.communication_preferences.includes(p.value)
                const Icon = prefIcon[p.value]
                return (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => togglePref(p.value)}
                    aria-pressed={on}
                    className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium ring-1 transition ${
                      on ? 'bg-ink-700 text-white ring-ink-700' : 'bg-white text-text-strong ring-linen-300 hover:ring-ink-200'
                    }`}
                  >
                    <Icon size={15} /> {p.label}
                  </button>
                )
              })}
            </div>
          </div>
        </Section>

        <Section title="Buyer terms">
          <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
            <Field label="Currency">
              <select value={f.currency} onChange={(e) => set('currency', e.target.value)} className="input-select w-full">
                {CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Payment terms">
              <input
                value={f.payment_terms}
                onChange={(e) => set('payment_terms', e.target.value)}
                className="input"
                list="payment-terms-list"
                placeholder="T/T 30% advance, 70% against BL copy"
              />
              <datalist id="payment-terms-list">
                {PAYMENT_TERM_SUGGESTIONS.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </Field>
          </div>
          <Field label="Shipping preferences" hint="e.g. shipment mode, port, forwarder, Incoterm (FOB/CIF)">
            <textarea
              value={f.shipping_preferences}
              onChange={(e) => set('shipping_preferences', e.target.value)}
              rows={2}
              className="input resize-none"
              placeholder="Sea freight, FOB Nhava Sheva"
            />
          </Field>
          <Field label="Quality requirements" hint="e.g. AQL level, testing, packing standards">
            <textarea
              value={f.quality_requirements}
              onChange={(e) => set('quality_requirements', e.target.value)}
              rows={2}
              className="input resize-none"
              placeholder="AQL 2.5 final inspection"
            />
          </Field>
        </Section>

        <Section title="Contacts">
          <div className="space-y-3">
            <AnimatePresence initial={false}>
              {contacts.map((c, i) => (
                <motion.div
                  key={c._k}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="relative grid gap-3 rounded-xl bg-white p-4 ring-1 ring-linen-200 sm:grid-cols-2">
                    <input value={c.name} onChange={(e) => updateContact(i, 'name', e.target.value)} className="input" placeholder="Name *" />
                    <input
                      value={c.designation ?? ''}
                      onChange={(e) => updateContact(i, 'designation', e.target.value)}
                      className="input"
                      placeholder="Designation (Buyer, Merchandiser…)"
                    />
                    <input
                      value={c.email ?? ''}
                      onChange={(e) => updateContact(i, 'email', e.target.value)}
                      className="input"
                      placeholder="Email"
                      type="email"
                    />
                    <div className="flex gap-2">
                      <input
                        value={c.phone ?? ''}
                        onChange={(e) => updateContact(i, 'phone', e.target.value)}
                        className="input"
                        placeholder="Phone / WhatsApp"
                        inputMode="tel"
                      />
                      <button
                        type="button"
                        onClick={() => setContacts((cs) => cs.filter((_, idx) => idx !== i))}
                        className="grid w-11 shrink-0 place-items-center rounded-xl text-red-600 ring-1 ring-linen-300 transition hover:bg-red-50"
                        aria-label="Remove contact"
                        title="Remove contact"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
            <button
              type="button"
              onClick={() => setContacts((cs) => [...cs, emptyContact()])}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-ink-200 py-3 text-sm font-medium text-ink-700 transition hover:bg-ink-50"
            >
              <UserPlus size={16} /> Add contact
            </button>
          </div>
        </Section>

        <AnimatePresence>
          {error && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                <AlertCircle size={17} className="mt-0.5 shrink-0" /> {error}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </form>
    </Modal>
  )
}
