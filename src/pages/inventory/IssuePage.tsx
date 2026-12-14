import { AlertTriangle, ArrowLeft, Send } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Card, ErrorBox, Field, Spinner } from '../../components/ui/common'
import { supabase } from '../../lib/supabase'
import { ISSUE_PURPOSES, batchLabel, fetchBatches, fetchIssueTargets, isShadeMix, notifyInvChanged, postIssue, qtyFmt, type Batch } from '../../lib/inventory'
import { notifyBomChanged } from '../../lib/bom'

type Target = Awaited<ReturnType<typeof fetchIssueTargets>>[number]
type Req = { item_id: string | null; item_name: string; uom: string; required: number; issued: number }

/** Material issue against order / style / cutting / production (PDF Module 7) — shade/lot mixing check */
export default function IssuePage() {
  const navigate = useNavigate()
  const [targets, setTargets] = useState<Target[]>([])
  const [batches, setBatches] = useState<Batch[]>([])
  const [styleId, setStyleId] = useState('')
  const [purpose, setPurpose] = useState('cutting')
  const [issuedTo, setIssuedTo] = useState('')
  const [remarks, setRemarks] = useState('')
  const [qty, setQty] = useState<Record<string, string>>({})
  const [itemF, setItemF] = useState('')
  const [req, setReq] = useState<Req[]>([])
  const [mix, setMix] = useState<string | null>(null)
  const [override, setOverride] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    fetchIssueTargets().then(setTargets)
    fetchBatches().then((b) => setBatches(b.filter((x) => x.status === 'available')))
  }, [])
  const target = targets.find((t) => t.order_style_id === styleId)

  useEffect(() => {
    setReq([])
    if (!target) return
    supabase.rpc('material_requirements', { p_order: target.order_id }).then(({ data }) => {
      setReq(((data ?? []) as (Req & { order_style_id: string })[]).filter((r) => r.order_style_id === styleId))
    })
  }, [target, styleId])

  // is order ke liye reserved pehle, phir free stock; doosre order ka reserved nahi dikhega
  const usable = useMemo(
    () =>
      batches
        .filter((b) => !b.order_id || (target && b.order_id === target.order_id))
        .filter((b) => !itemF || b.item_id === itemF)
        .sort((a, b) => Number(!!b.order_id) - Number(!!a.order_id) || (a.item?.name ?? '').localeCompare(b.item?.name ?? '') || (a.shade ?? '').localeCompare(b.shade ?? '')),
    [batches, target, itemF],
  )
  const itemsInStock = useMemo(() => Array.from(new Map(batches.map((b) => [b.item_id, b.item?.name ?? ''])).entries()), [batches])
  const chosen = Object.entries(qty).filter(([, v]) => Number(v) > 0)
  const shadesPicked = useMemo(() => {
    const m: Record<string, Set<string>> = {}
    chosen.forEach(([id]) => {
      const b = batches.find((x) => x.id === id)
      if (b?.item?.roll_tracked) (m[b.item_id] ??= new Set()).add(`${b.shade ?? ''}|${b.lot_no ?? ''}`)
    })
    return Object.values(m).some((s) => s.size > 1)
  }, [chosen, batches])

  async function submit() {
    setErr(null)
    if (!chosen.length) return setErr('Enter the quantity to issue from at least one roll / batch')
    for (const [id, v] of chosen) {
      const b = batches.find((x) => x.id === id)!
      if (Number(v) > b.qty) return setErr(`${b.item?.name} ${batchLabel(b)}: only ${b.qty} available`)
    }
    if (mix && !override.trim()) return setErr('Write why mixed shades/lots are allowed, or remove one shade')
    setBusy(true)
    try {
      await postIssue({
        order_id: target?.order_id ?? null,
        order_style_id: styleId || null,
        purpose,
        issued_to: issuedTo,
        remarks,
        shade_override: mix ? override : null,
        lines: chosen.map(([batch_id, v]) => ({ batch_id, qty: Number(v) })),
      })
      notifyInvChanged()
      notifyBomChanged()
      navigate('/inventory?tab=issues')
    } catch (e) {
      if (isShadeMix(e)) {
        setMix(e instanceof Error ? e.message : 'Shade mixing')
      } else setErr(e instanceof Error ? e.message : 'Could not issue')
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex items-start gap-3">
        <Link to="/inventory?tab=issues" className="btn-ghost !px-2.5" aria-label="Back">
          <ArrowLeft size={18} />
        </Link>
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Issue material</h2>
          <p className="mt-1 text-sm text-text-muted">Against an order style (cutting / production) or for general use. Issue number is generated on save.</p>
        </div>
      </div>

      <Card title="Issue to">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Order · style" className="sm:col-span-2">
            <select value={styleId} onChange={(e) => (setStyleId(e.target.value), setQty({}), setMix(null))} className="input-select w-full">
              <option value="">General (no order)</option>
              {targets.map((t) => (
                <option key={t.order_style_id} value={t.order_style_id}>
                  {t.order_no} · {t.style_no} — {t.description ?? ''} ({t.buyer_name})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Purpose">
            <select value={purpose} onChange={(e) => setPurpose(e.target.value)} className="input-select w-full">
              {ISSUE_PURPOSES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Issued to">
            <input value={issuedTo} onChange={(e) => setIssuedTo(e.target.value)} className="input" placeholder="e.g. Cutting – Sunil / Line 3" />
          </Field>
          <Field label="Remarks / cutting plan ref" className="sm:col-span-4">
            <input value={remarks} onChange={(e) => setRemarks(e.target.value)} className="input" />
          </Field>
        </div>
      </Card>

      {req.length > 0 && (
        <Card title="BOM requirement for this style" subtitle="From the approved BOM — issue up to the balance">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {req.map((r) => (
              <button
                key={r.item_name}
                onClick={() => setItemF(r.item_id ?? '')}
                className={`rounded-xl bg-white p-3 text-left text-sm ring-1 ${itemF && itemF === r.item_id ? 'ring-ink-400' : 'ring-linen-200'} hover:ring-ink-200`}
              >
                <p className="font-medium">{r.item_name}</p>
                <p className="text-xs text-text-muted">
                  Required {qtyFmt(r.required)} · issued {qtyFmt(r.issued)} ·{' '}
                  <b className={r.required - r.issued > 0 ? 'text-text-strong' : 'text-emerald-700'}>
                    balance {qtyFmt(Math.max(0, r.required - r.issued))} {r.uom}
                  </b>
                </p>
              </button>
            ))}
          </div>
        </Card>
      )}

      <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
        <div className="flex flex-wrap items-center gap-2 border-b border-linen-200 p-3">
          <p className="text-sm font-semibold">Pick rolls / batches</p>
          <select value={itemF} onChange={(e) => setItemF(e.target.value)} className="input-select ml-auto !py-1.5 text-sm">
            <option value="">All items</option>
            {itemsInStock.map(([id, n]) => (
              <option key={id} value={id}>
                {n}
              </option>
            ))}
          </select>
        </div>
        {usable.length === 0 ? (
          <p className="p-6 text-center text-sm text-text-muted">No available stock{target ? ' reserved for this order or free' : ''}.</p>
        ) : (
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="text-left text-xs text-text-muted uppercase">
                <th className="px-3 py-2 font-medium">Item</th>
                <th className="px-3 py-2 font-medium">Roll / lot / shade</th>
                <th className="px-3 py-2 font-medium">Location</th>
                <th className="px-3 py-2 font-medium">Stock</th>
                <th className="px-3 py-2 text-right font-medium">Available</th>
                <th className="px-3 py-2 text-right font-medium">Issue qty</th>
              </tr>
            </thead>
            <tbody>
              {usable.map((b) => (
                <tr key={b.id} className={`border-t border-linen-200 ${Number(qty[b.id]) > 0 ? 'bg-ink-50/50' : ''}`}>
                  <td className="px-3 py-2 font-medium">{b.item?.name}</td>
                  <td className="px-3 py-2 text-xs">
                    {batchLabel(b)} {b.width && `· ${b.width}`}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {b.warehouse?.code}
                    {b.location && ` / ${b.location.code}`}
                  </td>
                  <td className="px-3 py-2 text-xs">{b.order_id ? <span className="font-semibold text-ink-700">Reserved for this order</span> : <span className="text-emerald-700">Free</span>}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {qtyFmt(b.qty)} {b.item?.uom}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="flex items-center justify-end gap-1">
                      <button onClick={() => setQty((x) => ({ ...x, [b.id]: String(b.qty) }))} className="text-[11px] text-ink-700 hover:underline">
                        all
                      </button>
                      <input type="number" min={0} max={b.qty} value={qty[b.id] ?? ''} onChange={(e) => (setQty((x) => ({ ...x, [b.id]: e.target.value })), setMix(null))} className="input !w-28 !py-1.5 text-right text-sm" />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {(shadesPicked || mix) && (
        <div className="space-y-3 rounded-2xl border border-orange-300 bg-orange-50 p-4 text-sm text-orange-800">
          <p className="flex items-start gap-2">
            <AlertTriangle size={17} className="mt-0.5 shrink-0" />
            <span>
              <b>Shade / lot mixing:</b> {mix ?? 'You picked rolls of different shades or lots for the same fabric. Mixed shades in one cut cause shade variation in garments.'}
            </span>
          </p>
          {mix && (
            <Field label="Reason to issue anyway (recorded on the issue)" required>
              <input value={override} onChange={(e) => setOverride(e.target.value)} className="input" placeholder="e.g. Buyer approved shade band A–B; separate lays per shade" />
            </Field>
          )}
        </div>
      )}

      <ErrorBox text={err} />
      <div className="flex justify-end gap-2">
        <Link to="/inventory" className="btn-ghost">
          Cancel
        </Link>
        <button onClick={submit} disabled={busy} className="btn-primary">
          {busy ? <Spinner /> : <Send size={16} />} Issue {chosen.length ? `${chosen.length} line(s)` : ''}
        </button>
      </div>
    </div>
  )
}
