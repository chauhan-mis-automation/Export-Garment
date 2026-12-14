import { ArrowLeft, PackagePlus, Trophy } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatDate } from '../../lib/enquiries'
import { inr, qtyFmt } from '../../lib/inventory'
import { PUR_EDIT_ROLES, fetchPOs, fetchRFQ, notifyPurchaseChanged, rfqCreatePos, saveQuote, selectQuote, type PO, type RFQ } from '../../lib/purchase'

/** RFQ → vendor quotations → comparative statement → vendor selection → PO (PDF Module 6) */
export default function RfqPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { profile } = useAuth()
  const canEdit = PUR_EDIT_ROLES.includes(profile?.role?.code ?? '')
  const { toast, show } = useToast()
  const [r, setR] = useState<RFQ | null>(null)
  const [pos, setPos] = useState<PO[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!id) return
    try {
      const x = await fetchRFQ(id)
      setR(x)
      if (x?.status === 'closed') setPos((await fetchPOs()).filter((p) => p.rfq_id === x.id))
    } finally {
      setLoading(false)
    }
  }, [id])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    const msg = (location.state as { toast?: string } | null)?.toast
    if (msg) {
      show('success', msg)
      navigate(location.pathname, { replace: true, state: null })
    }
  }, [location, navigate, show])

  if (loading) return <FullPageLoader />
  if (!r) return <p className="py-16 text-center text-text-muted">RFQ not found.</p>
  const open = r.status === 'open' && canEdit
  const vendors = r.vendors.map((v) => v.vendor)

  function patchLocal(qid: string, patch: Record<string, unknown>) {
    setR((x) => (x ? { ...x, lines: x.lines.map((l) => ({ ...l, quotes: l.quotes.map((q) => (q.id === qid ? { ...q, ...patch } : q)) })) } : x))
  }
  async function saveField(qid: string, k: string, v: string) {
    const val = v === '' ? null : Number(v)
    try {
      await saveQuote(qid, { [k]: val })
    } catch (e) {
      show('error', e instanceof Error ? e.message : 'Could not save')
    }
  }
  async function pick(lineId: string, qid: string) {
    const line = r!.lines.find((l) => l.id === lineId)!
    setR((x) => (x ? { ...x, lines: x.lines.map((l) => (l.id === lineId ? { ...l, quotes: l.quotes.map((q) => ({ ...q, is_selected: q.id === qid })) } : l)) } : x))
    try {
      await selectQuote(
        line.quotes.map((q) => q.id),
        qid,
      )
    } catch (e) {
      show('error', e instanceof Error ? e.message : 'Could not save')
    }
  }
  async function makePos() {
    setBusy(true)
    try {
      const n = await rfqCreatePos(r!.id)
      notifyPurchaseChanged()
      show('success', `${n} draft PO(s) created — check and submit them`)
      await load()
    } catch (e) {
      show('error', e instanceof Error ? e.message : 'Could not create POs')
    } finally {
      setBusy(false)
    }
  }

  const landed = (rate: number | null, gst: number | null, qty: number) => (rate == null ? null : rate * qty * (1 + (gst ?? 0) / 100))
  const totals = vendors.map((v) =>
    r.lines.reduce((t, l) => {
      const q = l.quotes.find((x) => x.vendor_id === v.id)
      const lv = q ? landed(q.rate, q.gst_pct, l.qty) : null
      return lv == null ? t : t + lv
    }, 0),
  )

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <Link to="/purchase?tab=rfq" className="btn-ghost !px-2.5" aria-label="Back">
            <ArrowLeft size={18} />
          </Link>
          <div>
            <h2 className="font-mono text-xl font-semibold text-ink-900">{r.rfq_no}</h2>
            <p className="mt-1 text-sm text-text-muted">
              {r.pr?.pr_no} · due {formatDate(r.due_date)} · {r.status === 'open' ? 'Enter each vendor’s rate, GST and lead time, then pick the vendor per line.' : 'Closed — POs created'}
            </p>
          </div>
        </div>
        {open && (
          <button onClick={makePos} disabled={busy} className="btn-primary">
            {busy ? <Spinner /> : <PackagePlus size={16} />} Create PO(s) from selection
          </button>
        )}
      </div>

      <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
        <table className="w-full min-w-[900px] text-sm">
          <thead>
            <tr className="text-left text-xs text-text-muted">
              <th className="px-3 py-3 font-medium uppercase">Item</th>
              {vendors.map((v) => (
                <th key={v.id} className="min-w-[210px] px-3 py-3 text-sm font-semibold text-text-strong">
                  {v.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.lines.map((l) => {
              const vals = l.quotes.map((q) => landed(q.rate, q.gst_pct, l.qty)).filter((x): x is number => x != null)
              const best = vals.length ? Math.min(...vals) : null
              return (
                <tr key={l.id} className="border-t border-linen-200 align-top">
                  <td className="px-3 py-3">
                    <p className="font-medium text-text-strong">{l.item?.name}</p>
                    <p className="text-xs text-text-muted">
                      {qtyFmt(l.qty)} {l.item?.uom} {l.item?.specification ? `· ${l.item.specification}` : ''}
                    </p>
                    {l.item?.last_rate != null && <p className="text-[11px] text-text-muted">Last rate {inr(l.item.last_rate)}</p>}
                  </td>
                  {vendors.map((v) => {
                    const q = l.quotes.find((x) => x.vendor_id === v.id)
                    if (!q) return <td key={v.id} />
                    const lv = landed(q.rate, q.gst_pct, l.qty)
                    const isBest = lv != null && best != null && Math.abs(lv - best) < 0.01
                    return (
                      <td key={v.id} className={`px-3 py-3 ${q.is_selected ? 'bg-emerald-50' : ''}`}>
                        {open ? (
                          <div className="grid grid-cols-3 gap-1.5">
                            {(
                              [
                                ['rate', 'Rate ₹'],
                                ['gst_pct', 'GST %'],
                                ['lead_days', 'Days'],
                              ] as const
                            ).map(([k, lab]) => (
                              <label key={k} className="text-[11px] text-text-muted">
                                {lab}
                                <input
                                  type="number"
                                  min={0}
                                  value={(q[k] as number | null) ?? ''}
                                  onChange={(e) => patchLocal(q.id, { [k]: e.target.value === '' ? null : Number(e.target.value) })}
                                  onBlur={(e) => saveField(q.id, k, e.target.value)}
                                  className="input mt-0.5 !px-1.5 !py-1 text-right text-sm"
                                />
                              </label>
                            ))}
                          </div>
                        ) : (
                          <p className="text-sm">
                            {q.rate == null ? '—' : `${inr(q.rate)} + ${q.gst_pct ?? 0}% · ${q.lead_days ?? '—'}d`}
                          </p>
                        )}
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className={`text-xs tabular-nums ${isBest ? 'font-semibold text-emerald-700' : 'text-text-muted'}`}>
                            {lv == null ? 'No quote' : inr(lv, 0)} {isBest && <Trophy size={11} className="inline" />}
                          </span>
                          {open && q.rate != null && (
                            <label className="flex items-center gap-1 text-xs">
                              <input type="radio" name={`sel-${l.id}`} checked={q.is_selected} onChange={() => pick(l.id, q.id)} /> Select
                            </label>
                          )}
                          {!open && q.is_selected && <span className="text-xs font-semibold text-emerald-700">Selected</span>}
                        </div>
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-linen-300">
              <td className="px-3 py-3 text-right text-xs font-semibold text-text-muted uppercase">Total incl. GST</td>
              {totals.map((t, i) => (
                <td key={vendors[i].id} className="px-3 py-3 font-semibold tabular-nums">
                  {t ? inr(t, 0) : '—'}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </section>
      <p className="text-xs text-text-muted">🏆 = lowest landed cost (rate × qty + GST) for that line. You can pick a different vendor for each line — one PO per vendor is created.</p>

      {pos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {pos.map((p) => (
            <Link key={p.id} to={`/purchase/po/${p.id}`} className="btn-ghost">
              {p.po_no} · {p.vendor?.name}
            </Link>
          ))}
        </div>
      )}
      <Toast toast={toast} />
    </div>
  )
}
