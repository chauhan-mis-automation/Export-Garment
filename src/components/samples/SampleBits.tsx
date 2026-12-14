import { AlertTriangle, FlaskConical, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { formatDate } from '../../lib/enquiries'
import { SIZE_PRESETS } from '../../lib/orders'
import {
  POM_SUGGESTIONS,
  SAMPLE_EDIT_ROLES,
  SAMPLE_STATUSES,
  fetchSamples,
  isLate,
  isOverdue,
  type Measurements,
  type Sample,
} from '../../lib/samples'
import { Card } from '../ui/common'

export function SampleStatusBadge({ status }: { status: string }) {
  const s = SAMPLE_STATUSES.find((x) => x.value === status)
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${s?.cls ?? ''}`}>{s?.label ?? status}</span>
}

export function SampleFlags({ s }: { s: Sample }) {
  if (isOverdue(s))
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
        <AlertTriangle size={12} /> Buyer approval overdue
      </span>
    )
  if (isLate(s))
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-700">
        <AlertTriangle size={12} /> Past required date
      </span>
    )
  return null
}

/* ---------------- Measurement chart (POM × size, tolerance) ---------------- */

export function MeasurementTable({ m }: { m: Measurements }) {
  if (!m.rows.length) return <p className="text-sm text-text-muted">No measurement chart entered. Upload one as a file if the buyer sent it.</p>
  return (
    <div className="overflow-x-auto rounded-xl ring-1 ring-linen-200">
      <table className="w-full bg-white text-sm">
        <thead>
          <tr className="bg-linen-100 text-left text-xs text-text-muted">
            <th className="px-3 py-2 font-medium">Point of measure</th>
            <th className="px-3 py-2 text-center font-medium">Tol ±</th>
            {m.sizes.map((s) => (
              <th key={s} className="px-3 py-2 text-center font-semibold text-text-strong">
                {s}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {m.rows.map((r, i) => (
            <tr key={i} className="border-t border-linen-200">
              <td className="px-3 py-2 font-medium text-text-strong">{r.pom}</td>
              <td className="px-3 py-2 text-center text-text-muted tabular-nums">{r.tol || '—'}</td>
              {m.sizes.map((s) => (
                <td key={s} className="px-3 py-2 text-center tabular-nums">
                  {r.values[s] || '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function MeasurementEditor({ value, onChange, suggestSizes }: { value: Measurements; onChange: (m: Measurements) => void; suggestSizes?: string[] }) {
  const [newSize, setNewSize] = useState('')
  const m = value
  const setRow = (i: number, patch: Partial<Measurements['rows'][number]>) => onChange({ ...m, rows: m.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) })
  const addSizes = (list: string[]) => {
    const sizes = [...m.sizes]
    list.map((s) => s.trim()).filter(Boolean).forEach((s) => !sizes.includes(s) && sizes.push(s))
    onChange({ ...m, sizes })
  }
  const removeSize = (s: string) =>
    onChange({
      sizes: m.sizes.filter((x) => x !== s),
      rows: m.rows.map((r) => {
        const v = { ...r.values }
        delete v[s]
        return { ...r, values: v }
      }),
    })

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-text-strong">Sizes:</span>
        {m.sizes.map((s) => (
          <span key={s} className="inline-flex items-center gap-1 rounded-full bg-ink-50 py-1 pr-1.5 pl-2.5 text-xs font-semibold text-ink-700">
            {s}
            <button type="button" onClick={() => removeSize(s)} className="rounded-full p-0.5 hover:bg-ink-100" aria-label={`Remove ${s}`}>
              <X size={12} />
            </button>
          </span>
        ))}
        <input
          value={newSize}
          onChange={(e) => setNewSize(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault()
              addSizes(newSize.split(','))
              setNewSize('')
            }
          }}
          onBlur={() => {
            if (newSize.trim()) addSizes(newSize.split(','))
            setNewSize('')
          }}
          placeholder="Add size + Enter"
          className="input !w-36 !py-1.5 text-sm"
        />
        {suggestSizes && suggestSizes.length > 0 && (
          <button type="button" onClick={() => addSizes(suggestSizes)} className="rounded-full bg-marigold-100 px-2.5 py-1 text-xs font-medium text-marigold-600 hover:bg-marigold-200">
            Use order sizes ({suggestSizes.join(', ')})
          </button>
        )}
        {SIZE_PRESETS.slice(0, 3).map((p) => (
          <button key={p.label} type="button" onClick={() => addSizes(p.sizes)} className="rounded-full bg-white px-2.5 py-1 text-xs text-text-muted ring-1 ring-linen-300 hover:text-ink-700">
            {p.label}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl ring-1 ring-linen-200">
        <table className="w-full bg-white text-sm">
          <thead>
            <tr className="bg-linen-100 text-left text-xs text-text-muted">
              <th className="min-w-[190px] px-2 py-2 font-medium">Point of measure</th>
              <th className="w-20 px-2 py-2 text-center font-medium">Tol ±</th>
              {m.sizes.map((s) => (
                <th key={s} className="w-20 px-2 py-2 text-center font-semibold text-text-strong">
                  {s}
                </th>
              ))}
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {m.rows.map((r, i) => (
              <tr key={i} className="border-t border-linen-200">
                <td className="px-2 py-1.5">
                  <input list="pom-list" value={r.pom} onChange={(e) => setRow(i, { pom: e.target.value })} className="input !py-1.5 text-sm" placeholder="e.g. Chest" />
                </td>
                <td className="px-2 py-1.5">
                  <input value={r.tol} onChange={(e) => setRow(i, { tol: e.target.value })} className="input !px-2 !py-1.5 text-center text-sm" placeholder="0.5" />
                </td>
                {m.sizes.map((s) => (
                  <td key={s} className="px-2 py-1.5">
                    <input
                      value={r.values[s] ?? ''}
                      onChange={(e) => setRow(i, { values: { ...r.values, [s]: e.target.value } })}
                      className="input !px-2 !py-1.5 text-center text-sm tabular-nums"
                    />
                  </td>
                ))}
                <td className="px-1">
                  <button type="button" onClick={() => onChange({ ...m, rows: m.rows.filter((_, j) => j !== i) })} className="p-1.5 text-red-600" aria-label="Remove row">
                    <Trash2 size={15} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <datalist id="pom-list">
          {POM_SUGGESTIONS.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
      </div>
      <button type="button" onClick={() => onChange({ ...m, rows: [...m.rows, { pom: '', tol: '', values: {} }] })} className="btn-ghost !py-2 text-sm">
        <Plus size={15} /> Add measurement point
      </button>
      <p className="text-xs text-text-muted">Measurements in cm or inches — same unit as the buyer's tech pack. Tolerance = allowed ± difference.</p>
    </div>
  )
}

/* ---------------- Card on order / enquiry pages ---------------- */

export function SamplesCard({ orderId, enquiryId }: { orderId?: string; enquiryId?: string }) {
  const { profile } = useAuth()
  const role = profile?.role?.code ?? ''
  const canEdit = SAMPLE_EDIT_ROLES.includes(role)
  const [rows, setRows] = useState<Sample[] | null>(null)

  useEffect(() => {
    fetchSamples(orderId ? { orderId } : { enquiryId })
      .then(setRows)
      .catch(() => setRows(null))
  }, [orderId, enquiryId])

  if (rows === null) return null
  if (rows.length === 0 && !canEdit) return null
  const href = orderId ? `/sampling/new?order=${orderId}` : `/sampling/new?enquiry=${enquiryId}`

  return (
    <Card
      title={`Samples (${rows.length})`}
      action={
        canEdit && (
          <Link to={href} className="btn-ghost !py-2">
            <FlaskConical size={15} /> Request sample
          </Link>
        )
      }
    >
      {rows.length === 0 ? (
        <p className="text-sm text-text-muted">No sample requested yet. {orderId ? 'Request Fit / PP / TOP samples for this order.' : 'Request a proto sample for this enquiry.'}</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((s) => (
            <li key={s.id}>
              <Link to={`/sampling/${s.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-white p-3 ring-1 ring-linen-200 hover:ring-ink-200">
                <span className="font-mono text-[13px] font-semibold text-ink-800">{s.sample_no}</span>
                <span className="rounded-md bg-linen-100 px-2 py-0.5 text-xs font-semibold text-text-strong">
                  {s.stage?.name} · Rev {s.revision_no}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm text-text-muted">{s.order_style?.style_no ? `${s.order_style.style_no} · ` : ''}{s.style_ref}</span>
                <span className="text-xs text-text-muted">{s.status === 'approved' ? `Approved ${formatDate(s.approved_at)}` : s.required_date ? `Need by ${formatDate(s.required_date)}` : ''}</span>
                <SampleFlags s={s} />
                <SampleStatusBadge status={s.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
