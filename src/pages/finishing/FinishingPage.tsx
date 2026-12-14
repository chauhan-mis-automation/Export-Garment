import { AlertCircle, CheckCircle2, Download, PackageCheck, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Empty, Tabs, Th } from '../../components/purchase/Bits'
import Modal from '../../components/ui/Modal'
import { ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import { formatDate, todayISO } from '../../lib/enquiries'
import {
  FG_ROLES,
  FIN_EDIT_ROLES,
  PACK_CHANGED,
  STAGES,
  addFinLogs,
  approveFinishing,
  deleteFinLog,
  fetchFgInwards,
  fetchFinLogs,
  fetchFinWip,
  fetchPassedInspections,
  fetchTransferRefs,
  notifyPackChanged,
  postFgInward,
  sizeText,
  stageLabel,
  type FgInward,
  type FinLog,
  type FinWip,
  type TransferRef,
} from '../../lib/packing'
import { fetchProdStyles, nf, thisMonth, type ProdStyle } from '../../lib/production'
import { downloadCSV } from '../../lib/reports'

type Tab = 'wip' | 'entries' | 'fg'

/** PDF Page 7 — Module 11: Finishing & Final Processing */
export default function FinishingPage() {
  const { profile, rights } = useAuth()
  const role = profile?.role?.code ?? ''
  const canEdit = FIN_EDIT_ROLES.includes(role)
  const canApprove = rights.includes('finishing_entry') || role === 'super_admin'
  const canFg = FG_ROLES.includes(role)
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'wip'
  const { toast, show } = useToast()
  const [wip, setWip] = useState<FinWip[]>([])
  const [logs, setLogs] = useState<FinLog[]>([])
  const [fg, setFg] = useState<FgInward[]>([])
  const [styles, setStyles] = useState<ProdStyle[]>([])
  const [refs, setRefs] = useState<TransferRef[]>([])
  const [range, setRange] = useState(thisMonth())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [entryOpen, setEntryOpen] = useState(false)
  const [fgFor, setFgFor] = useState<FinWip | null>(null)
  const [sel, setSel] = useState<string[]>([])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [w, l, f, s, r] = await Promise.all([fetchFinWip(), fetchFinLogs(range.from, range.to), fetchFgInwards(), fetchProdStyles(), fetchTransferRefs().catch(() => [])])
      setWip(w)
      setLogs(l)
      setFg(f)
      setStyles(s)
      setRefs(r)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load')
    } finally {
      setLoading(false)
    }
  }, [range])
  useEffect(() => {
    load()
    window.addEventListener(PACK_CHANGED, load)
    return () => window.removeEventListener(PACK_CHANGED, load)
  }, [load])

  const sm = useMemo(() => new Map(styles.map((s) => [s.order_style_id, s])), [styles])
  const pending = logs.filter((l) => l.status === 'entered')
  const tabs: [Tab, string][] = [
    ['wip', `Stage-wise WIP (${wip.length})`],
    ['entries', `Daily entries${pending.length ? ` (${pending.length} to approve)` : ''}`],
    ['fg', `FG inward (${fg.length})`],
  ]

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Finishing</h2>
          <p className="mt-1 text-sm text-text-muted">Sewing received → trimming → washing → pressing → checking → folding / polybag → finishing QC → FG inward</p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="btn-ghost" aria-label="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          {canEdit && (
            <button onClick={() => setEntryOpen(true)} className="btn-primary">
              <Plus size={16} /> Finishing entry
            </button>
          )}
        </div>
      </div>
      <Tabs tabs={tabs} value={tab} onChange={(x) => setParams({ tab: x }, { replace: true })} />
      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={17} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {loading ? (
        <div className="h-40 animate-pulse rounded-xl bg-linen-200/60" />
      ) : (
        <>
          {tab === 'wip' && (
            <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
              {wip.length === 0 ? (
                <Empty text="Nothing in finishing yet. Sewing sends pieces with “To finishing”." />
              ) : (
                <table className="w-full min-w-[1150px] text-sm">
                  <thead>
                    <tr>
                      <Th>Order · style · colour</Th>
                      <Th right>Received</Th>
                      <Th right>Trimming</Th>
                      <Th right>Washing</Th>
                      <Th right>Pressing</Th>
                      <Th right>Checking</Th>
                      <Th right>Packed (polybag)</Th>
                      <Th right>Rework · rejected</Th>
                      <Th right>In FG</Th>
                      <Th right>Ready for FG</Th>
                      <Th />
                    </tr>
                  </thead>
                  <tbody>
                    {wip.map((w) => {
                      const seq = [
                        ['trimming', w.trimming],
                        ...(w.wash_required || w.washing ? [['washing', w.washing]] : []),
                        ['pressing', w.pressing],
                        ['checking', w.checking],
                        ['packing', w.packing],
                      ] as [string, number][]
                      // stage WIP = pichle stage ka output − is stage ka output
                      const wipAt = (i: number) => (i === 0 ? w.received : seq[i - 1][1]) - seq[i][1]
                      const cell = (st: string) => {
                        const i = seq.findIndex((x) => x[0] === st)
                        if (i < 0) return <span className="text-text-muted">n/a</span>
                        const p = wipAt(i)
                        return (
                          <>
                            {nf(seq[i][1])}
                            {p > 0 && <span className="block text-[11px] text-marigold-600">{nf(p)} waiting</span>}
                          </>
                        )
                      }
                      return (
                        <tr key={w.order_style_id + w.color} className="border-t border-linen-200">
                          <td className="px-3 py-2.5">
                            <p className="font-mono text-[13px]">
                              {w.order_no} · {w.style_no}
                            </p>
                            <p className="text-xs font-medium">{w.color}</p>
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{nf(w.received)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{cell('trimming')}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{cell('washing')}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{cell('pressing')}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{cell('checking')}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {cell('packing')}
                            {w.packing - w.packing_approved > 0 && <span className="block text-[11px] text-text-muted">{nf(w.packing - w.packing_approved)} not approved</span>}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {nf(w.rework)} · <span className={w.rejected ? 'text-red-700' : ''}>{nf(w.rejected)}</span>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{nf(w.fg_inward)}</td>
                          <td className="px-3 py-2.5 text-right font-semibold text-emerald-700 tabular-nums">{nf(w.ready_for_fg)}</td>
                          <td className="px-3 py-2.5 text-right">
                            {canFg && w.ready_for_fg > 0 && (
                              <button onClick={() => setFgFor(w)} className="btn-ghost !py-1 text-xs whitespace-nowrap">
                                <PackageCheck size={13} /> FG inward
                              </button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {tab === 'entries' && (
            <>
              <div className="flex flex-wrap items-end gap-2">
                <Field label="From">
                  <input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} className="input !w-44" />
                </Field>
                <Field label="To">
                  <input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} className="input !w-44" />
                </Field>
                <button
                  onClick={() =>
                    downloadCSV(
                      `Finishing_${range.from}_${range.to}.csv`,
                      ['Date', 'Order', 'Style', 'Colour', 'Batch ref', 'Stage', 'Output', 'Rework', 'Rejected', 'Status', 'By', 'Remarks'],
                      logs.map((l) => [l.entry_date, sm.get(l.order_style_id)?.order_no, sm.get(l.order_style_id)?.style_no, l.color, l.transfer?.transfer_no, stageLabel(l.stage), l.output_qty, l.rework_qty, l.rejected_qty, l.status, l.by?.full_name, l.remarks]),
                    )
                  }
                  className="btn-ghost"
                >
                  <Download size={16} /> Export CSV
                </button>
                {canApprove && sel.length > 0 && (
                  <button
                    onClick={async () => {
                      try {
                        const n = await approveFinishing(sel)
                        setSel([])
                        show('success', `${n} entr${n === 1 ? 'y' : 'ies'} approved — handed over`)
                        notifyPackChanged()
                      } catch (e) {
                        show('error', e instanceof Error ? e.message : 'Failed')
                      }
                    }}
                    className="btn-primary ml-auto !bg-emerald-600"
                  >
                    <CheckCircle2 size={16} /> Approve {sel.length}
                  </button>
                )}
              </div>
              <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
                {logs.length === 0 ? (
                  <Empty text="No finishing entries in this period." />
                ) : (
                  <table className="w-full min-w-[980px] text-sm">
                    <thead>
                      <tr>
                        <th className="w-8 px-3">
                          {canApprove && <input type="checkbox" checked={pending.length > 0 && sel.length === pending.length} onChange={(e) => setSel(e.target.checked ? pending.map((l) => l.id) : [])} aria-label="Select all" />}
                        </th>
                        <Th>Date</Th>
                        <Th>Order · style · colour</Th>
                        <Th>Stage</Th>
                        <Th right>Output</Th>
                        <Th right>Rework · rej.</Th>
                        <Th>Batch ref</Th>
                        <Th>Status</Th>
                        <Th />
                      </tr>
                    </thead>
                    <tbody>
                      {logs.map((l) => (
                        <tr key={l.id} className="border-t border-linen-200">
                          <td className="px-3">{canApprove && l.status === 'entered' && <input type="checkbox" checked={sel.includes(l.id)} onChange={(e) => setSel((x) => (e.target.checked ? [...x, l.id] : x.filter((y) => y !== l.id)))} aria-label="Select" />}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{formatDate(l.entry_date)}</td>
                          <td className="px-3 py-2">
                            <span className="font-mono text-[13px]">
                              {sm.get(l.order_style_id)?.order_no} · {sm.get(l.order_style_id)?.style_no}
                            </span>{' '}
                            · {l.color}
                          </td>
                          <td className="px-3 py-2">{stageLabel(l.stage)}</td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">{nf(l.output_qty)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {l.rework_qty} · {l.rejected_qty}
                          </td>
                          <td className="px-3 py-2 font-mono text-xs">{l.transfer?.transfer_no ?? '—'}</td>
                          <td className="px-3 py-2 text-xs">{l.status === 'approved' ? <span className="text-emerald-700">Approved</span> : <span className="text-marigold-600">Waiting</span>}</td>
                          <td className="px-3 py-2 text-right">
                            {canEdit && l.status === 'entered' && (
                              <button
                                onClick={async () => {
                                  if (!confirm('Delete this entry?')) return
                                  try {
                                    await deleteFinLog(l.id)
                                    load()
                                  } catch (e) {
                                    show('error', e instanceof Error ? e.message : 'Failed')
                                  }
                                }}
                                className="text-red-600"
                                aria-label="Delete"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
              {canApprove && <p className="text-xs text-text-muted">Supervisor approval = stage handover. Approved entries are locked. Only approved polybag-packed pieces can go to FG.</p>}
            </>
          )}

          {tab === 'fg' && (
            <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
              {fg.length === 0 ? (
                <Empty text="No finished goods inward yet. After finishing QC passes, use “FG inward” in Stage-wise WIP." />
              ) : (
                <table className="w-full min-w-[860px] text-sm">
                  <thead>
                    <tr>
                      <Th>Inward</Th>
                      <Th>Order · style · colour</Th>
                      <Th>Sizes</Th>
                      <Th right>Qty</Th>
                      <Th>QC</Th>
                      <Th>By</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {fg.map((x) => (
                      <tr key={x.id} className="border-t border-linen-200">
                        <td className="px-3 py-2.5">
                          <p className="font-mono text-[13px] font-semibold">{x.inward_no}</p>
                          <p className="text-xs text-text-muted">{formatDate(x.inward_date)}</p>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="font-mono text-[13px]">
                            {sm.get(x.order_style_id)?.order_no} · {sm.get(x.order_style_id)?.style_no}
                          </span>{' '}
                          · {x.color}
                        </td>
                        <td className="px-3 py-2.5 text-xs">{sizeText(x.size_qty, sm.get(x.order_style_id)?.sizes)}</td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{nf(x.total_qty)}</td>
                        <td className="px-3 py-2.5 font-mono text-xs">{x.inspection?.inspection_no}</td>
                        <td className="px-3 py-2.5 text-xs">{x.by?.full_name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
        </>
      )}

      <EntryModal open={entryOpen} styles={styles} refs={refs} wip={wip} onClose={() => setEntryOpen(false)} onDone={(m) => (setEntryOpen(false), show('success', m), notifyPackChanged())} />
      <FgModal w={fgFor} style={fgFor ? sm.get(fgFor.order_style_id) : undefined} onClose={() => setFgFor(null)} onDone={(m) => (setFgFor(null), show('success', m), notifyPackChanged())} />
      <Toast toast={toast} />
    </div>
  )
}

function EntryModal({ open, styles, refs, wip, onClose, onDone }: { open: boolean; styles: ProdStyle[]; refs: TransferRef[]; wip: FinWip[]; onClose: () => void; onDone: (m: string) => void }) {
  const [f, setF] = useState({ entry_date: todayISO(), order_style_id: '', color: '', transfer_id: '' })
  const [rows, setRows] = useState<Record<string, { out: string; rw: string; rj: string; rem: string }>>({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (open) {
      setF({ entry_date: todayISO(), order_style_id: '', color: '', transfer_id: '' })
      setRows({})
      setErr(null)
    }
  }, [open])
  if (!open) return null
  const s = styles.find((x) => x.order_style_id === f.order_style_id)
  const w = wip.find((x) => x.order_style_id === f.order_style_id && x.color === f.color)
  const stages = STAGES.filter((st) => st.value !== 'washing' || w?.wash_required || w?.washing)
  const set = (st: string, k: 'out' | 'rw' | 'rj' | 'rem', v: string) => setRows((r) => ({ ...r, [st]: { ...{ out: '', rw: '', rj: '', rem: '' }, ...r[st], [k]: v } }))
  return (
    <Modal
      open
      size="lg"
      onClose={() => !busy && onClose()}
      title="Finishing entry"
      subtitle="Enter today’s output for one or more stages"
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button
            onClick={async () => {
              setBusy(true)
              setErr(null)
              try {
                if (!f.order_style_id || !f.color) throw new Error('Select style and colour')
                const list = Object.entries(rows)
                  .filter(([, v]) => Number(v.out) > 0 || Number(v.rw) > 0 || Number(v.rj) > 0)
                  .map(([stage, v]) => ({ entry_date: f.entry_date, order_style_id: f.order_style_id, color: f.color, transfer_id: f.transfer_id || null, stage, output_qty: Number(v.out) || 0, rework_qty: Number(v.rw) || 0, rejected_qty: Number(v.rj) || 0, remarks: v.rem || null }))
                if (!list.length) throw new Error('Enter output for at least one stage')
                await addFinLogs(list)
                onDone(`${list.length} stage entr${list.length === 1 ? 'y' : 'ies'} saved — waiting for supervisor approval`)
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Could not save')
                setBusy(false)
              }
            }}
            disabled={busy}
            className="btn-primary"
          >
            {busy && <Spinner />} Save
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Date">
            <input type="date" max={todayISO()} value={f.entry_date} onChange={(e) => setF({ ...f, entry_date: e.target.value })} className="input" />
          </Field>
          <Field label="Order · style" required className="sm:col-span-2">
            <select value={f.order_style_id} onChange={(e) => setF({ ...f, order_style_id: e.target.value, color: styles.find((x) => x.order_style_id === e.target.value)?.colors[0] ?? '', transfer_id: '' })} className="input-select w-full">
              <option value="">Select…</option>
              {styles.map((x) => (
                <option key={x.order_style_id} value={x.order_style_id}>
                  {x.order_no} · {x.style_no} — {x.description ?? ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Colour" required>
            <select value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} className="input-select w-full">
              {s?.colors.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="Sewing batch ref (optional)" className="sm:col-span-2">
            <select value={f.transfer_id} onChange={(e) => setF({ ...f, transfer_id: e.target.value })} className="input-select w-full">
              <option value="">—</option>
              {refs
                .filter((r) => r.order_style_id === f.order_style_id)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.transfer_no} · {r.qty} pcs · {formatDate(r.transfer_date)} {r.color ? `· ${r.color}` : ''}
                  </option>
                ))}
            </select>
          </Field>
          {w && (
            <p className="self-end pb-2 text-xs text-text-muted sm:col-span-2">
              Received {nf(w.received)} · trimmed {nf(w.trimming)} · pressed {nf(w.pressing)} · checked {nf(w.checking)} · packed {nf(w.packing)}
            </p>
          )}
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-text-muted uppercase">
              <th className="py-2 font-medium">Stage</th>
              <th className="py-2 text-right font-medium">Output</th>
              <th className="py-2 text-right font-medium">Rework</th>
              <th className="py-2 text-right font-medium">Rejected</th>
              <th className="py-2 font-medium">Remarks</th>
            </tr>
          </thead>
          <tbody>
            {stages.map((st) => (
              <tr key={st.value} className="border-t border-linen-200">
                <td className="py-1.5 pr-2">{st.label}</td>
                {(['out', 'rw', 'rj'] as const).map((k) => (
                  <td key={k} className="py-1.5 pr-2 text-right">
                    <input type="number" min={0} value={rows[st.value]?.[k] ?? ''} onChange={(e) => set(st.value, k, e.target.value)} className="input !w-20 !py-1.5 text-right text-sm" />
                  </td>
                ))}
                <td className="py-1.5">
                  <input value={rows[st.value]?.rem ?? ''} onChange={(e) => set(st.value, 'rem', e.target.value)} className="input !py-1.5 text-sm" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <ErrorBox text={err} />
      </div>
    </Modal>
  )
}

function FgModal({ w, style, onClose, onDone }: { w: FinWip | null; style?: ProdStyle; onClose: () => void; onDone: (m: string) => void }) {
  const [insps, setInsps] = useState<Awaited<ReturnType<typeof fetchPassedInspections>>>([])
  const [insp, setInsp] = useState('')
  const [sizes, setSizes] = useState<Record<string, string>>({})
  const [date, setDate] = useState(todayISO())
  const [remarks, setRemarks] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!w) return
    setErr(null)
    setSizes({})
    setRemarks('')
    setDate(todayISO())
    fetchPassedInspections().then((x) => {
      const ok = x.filter((i) => i.order_style_id === w.order_style_id && (!i.color || i.color === w.color) && (i.result === 'pass' || i.concession_status === 'approved'))
      setInsps(ok)
      setInsp(ok[0]?.id ?? '')
    })
  }, [w])
  if (!w || !style) return null
  const total = Object.values(sizes).reduce((a, v) => a + (Number(v) || 0), 0)
  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      title="Finished goods inward"
      subtitle={`${w.order_no} · ${w.style_no} · ${w.color} · ${nf(w.ready_for_fg)} pcs ready`}
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button
            onClick={async () => {
              setBusy(true)
              setErr(null)
              try {
                await postFgInward({ order_style_id: w.order_style_id, color: w.color, size_qty: Object.fromEntries(Object.entries(sizes).map(([k, v]) => [k, Number(v) || 0])), inspection_id: insp, inward_date: date, remarks })
                onDone(`${total} pcs moved to finished goods`)
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Failed')
                setBusy(false)
              }
            }}
            disabled={busy}
            className="btn-primary"
          >
            {busy && <Spinner />} Post FG inward
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Passed finishing / final QC" required hint={insps.length ? undefined : 'No passed finishing QC for this style — Quality → New inspection → Finishing QC'}>
          <select value={insp} onChange={(e) => setInsp(e.target.value)} className="input-select w-full">
            <option value="">Select…</option>
            {insps.map((i) => (
              <option key={i.id} value={i.id}>
                {i.inspection_no} · {i.insp_type} · {formatDate(i.insp_date)} · {i.result === 'pass' ? 'pass' : 'concession'}
              </option>
            ))}
          </select>
        </Field>
        <div>
          <p className="mb-1 text-sm font-medium">Size-wise quantity</p>
          <div className="flex flex-wrap gap-2">
            {style.sizes.map((z) => (
              <label key={z} className="text-center text-xs">
                <span className="block font-semibold">{z}</span>
                <input type="number" min={0} value={sizes[z] ?? ''} onChange={(e) => setSizes((x) => ({ ...x, [z]: e.target.value }))} className="input !w-20 !px-2 !py-1.5 text-center text-sm" />
                <span className="block text-text-muted">order {nf(style.qty_breakdown[w.color]?.[z] ?? 0)}</span>
              </label>
            ))}
          </div>
          <p className={`mt-2 text-sm ${total > w.ready_for_fg ? 'font-semibold text-red-700' : 'text-text-muted'}`}>
            Total {nf(total)} of {nf(w.ready_for_fg)} ready
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date">
            <input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} className="input" />
          </Field>
          <Field label="Remarks">
            <input value={remarks} onChange={(e) => setRemarks(e.target.value)} className="input" />
          </Field>
        </div>
        <ErrorBox text={err} />
      </div>
    </Modal>
  )
}
