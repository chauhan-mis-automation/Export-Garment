import { ArrowLeft, ClipboardCheck } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { FullPageLoader } from '../../components/ProtectedRoute'
import { ErrorBox, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { STORE_ROLES, batchLabel, fetchCountLines, fetchCounts, notifyInvChanged, qtyFmt, saveCountLine, submitCount, type CountLine, type StockCount } from '../../lib/inventory'

/** Physical verification: system qty vs counted qty → differences become adjustment requests (approval) */
export default function CountPage() {
  const { id } = useParams()
  const { profile } = useAuth()
  const canEdit = STORE_ROLES.includes(profile?.role?.code ?? '')
  const { toast, show } = useToast()
  const [c, setC] = useState<StockCount | null>(null)
  const [lines, setLines] = useState<CountLine[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [all, ls] = await Promise.all([fetchCounts(), fetchCountLines(id!)])
    setC(all.find((x) => x.id === id) ?? null)
    setLines(ls.sort((a, b) => (a.batch?.item?.name ?? '').localeCompare(b.batch?.item?.name ?? '')))
    setLoading(false)
  }, [id])
  useEffect(() => {
    load()
  }, [load])

  if (loading) return <FullPageLoader />
  if (!c) return <p className="py-16 text-center text-text-muted">Count not found.</p>
  const open = c.status === 'open' && canEdit
  const done = lines.filter((l) => l.counted_qty != null).length
  const diffs = lines.filter((l) => l.counted_qty != null && Number(l.counted_qty) !== Number(l.system_qty)).length

  async function saveLine(l: CountLine, v: string, remarks?: string) {
    const val = v === '' ? null : Number(v)
    setLines((x) => x.map((y) => (y.id === l.id ? { ...y, counted_qty: val, remarks: remarks ?? y.remarks } : y)))
    try {
      await saveCountLine(l.id, val, remarks ?? l.remarks)
    } catch (e) {
      show('error', e instanceof Error ? e.message : 'Could not save')
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Link to="/inventory?tab=counts" className="btn-ghost !px-2.5" aria-label="Back">
            <ArrowLeft size={18} />
          </Link>
          <div>
            <h2 className="font-mono text-xl font-semibold text-ink-900">{c.count_no}</h2>
            <p className="mt-1 text-sm text-text-muted">
              {c.warehouse?.name} · counted {done}/{lines.length} · <span className={diffs ? 'font-semibold text-orange-700' : ''}>{diffs} difference(s)</span>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
        {open && done < lines.length && (
          <button
            onClick={async () => {
              const left = lines.filter((l) => l.counted_qty == null)
              if (!confirm(`Mark ${left.length} uncounted line(s) as "same as system"?`)) return
              setBusy(true)
              for (const l of left) await saveLine(l, String(l.system_qty))
              setBusy(false)
            }}
            disabled={busy}
            className="btn-ghost"
          >
            Rest = same as system
          </button>
        )}
        {open && (
          <button
            onClick={async () => {
              if (!confirm(`Submit ${c.count_no}? ${diffs} difference(s) will go for approval as stock adjustments.`)) return
              setBusy(true)
              setErr(null)
              try {
                const n = await submitCount(c.id)
                notifyInvChanged()
                show('success', n ? `${n} adjustment(s) sent for approval` : 'Count matched — no differences')
                await load()
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Could not submit')
              } finally {
                setBusy(false)
              }
            }}
            disabled={busy}
            className="btn-primary"
          >
            {busy ? <Spinner /> : <ClipboardCheck size={16} />} Submit count
          </button>
        )}
        </div>
      </div>
      <ErrorBox text={err} />
      <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr className="text-left text-xs text-text-muted uppercase">
              <th className="px-3 py-3 font-medium">Item</th>
              <th className="px-3 py-3 font-medium">Roll / lot / location</th>
              <th className="px-3 py-3 text-right font-medium">System</th>
              <th className="px-3 py-3 text-right font-medium">Counted</th>
              <th className="px-3 py-3 text-right font-medium">Difference</th>
              <th className="px-3 py-3 font-medium">Remarks</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const d = l.counted_qty == null ? null : Number(l.counted_qty) - Number(l.system_qty)
              return (
                <tr key={l.id} className="border-t border-linen-200">
                  <td className="px-3 py-2 font-medium">{l.batch?.item?.name}</td>
                  <td className="px-3 py-2 text-xs">
                    {l.batch ? batchLabel(l.batch) : ''} · {l.batch?.location?.code ?? 'no rack'}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {qtyFmt(l.system_qty)} {l.batch?.item?.uom}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {open ? (
                      <div className="flex items-center justify-end gap-1">
                        <button onClick={() => saveLine(l, String(l.system_qty))} className="text-[11px] text-ink-700 hover:underline">
                          same
                        </button>
                        <input
                          type="number"
                          min={0}
                          defaultValue={l.counted_qty ?? ''}
                          key={String(l.counted_qty)}
                          onBlur={(e) => e.target.value !== String(l.counted_qty ?? '') && saveLine(l, e.target.value)}
                          className="input !w-28 !py-1.5 text-right text-sm"
                        />
                      </div>
                    ) : (
                      qtyFmt(l.counted_qty)
                    )}
                  </td>
                  <td className={`px-3 py-2 text-right font-semibold tabular-nums ${d == null ? '' : d < 0 ? 'text-red-700' : d > 0 ? 'text-orange-700' : 'text-emerald-700'}`}>{d == null ? '—' : d === 0 ? '✓' : `${d > 0 ? '+' : ''}${qtyFmt(d)}`}</td>
                  <td className="px-3 py-2">{open ? <input defaultValue={l.remarks ?? ''} onBlur={(e) => e.target.value !== (l.remarks ?? '') && saveLine(l, l.counted_qty == null ? '' : String(l.counted_qty), e.target.value)} className="input !py-1.5 text-sm" /> : <span className="text-xs">{l.remarks}</span>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>
      <Toast toast={toast} />
    </div>
  )
}
