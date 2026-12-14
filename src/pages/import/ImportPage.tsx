import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, ArrowLeft, Boxes, Building2, CheckCircle2, Download, FileSpreadsheet, Handshake, Loader2, Package, RotateCcw, Upload, Users, XCircle } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { ENTITIES, downloadTemplate, errorReportCSV, mapRows, readFile, runImport, type Entity, type RowResult } from '../../lib/importer'

const ICONS: Record<Entity, typeof Users> = { buyers: Handshake, vendors: Building2, items: Package, opening_stock: Boxes, employees: Users }

type Parsed = ReturnType<typeof mapRows> & { fileName: string }

/** PDF Section 25 — Excel / CSV import for masters and opening stock */
export default function ImportPage() {
  const { profile } = useAuth()
  const role = profile?.role?.code ?? ''
  const allowed = ENTITIES.filter((e) => e.roles.includes(role))
  const [entity, setEntity] = useState<Entity | null>(null)
  const [parsed, setParsed] = useState<Parsed | null>(null)
  const [check, setCheck] = useState<RowResult[] | null>(null)
  const [done, setDone] = useState<RowResult[] | null>(null)
  const [busy, setBusy] = useState<'' | 'read' | 'check' | 'import'>('')
  const [err, setErr] = useState<string | null>(null)
  const [drag, setDrag] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const def = ENTITIES.find((e) => e.key === entity)

  function reset(keepEntity = true) {
    setParsed(null)
    setCheck(null)
    setDone(null)
    setErr(null)
    if (!keepEntity) setEntity(null)
  }

  async function onFile(f: File | undefined) {
    if (!f || !def) return
    reset()
    setBusy('read')
    try {
      const raw = await readFile(f)
      const p = { ...mapRows(raw, def.cols), fileName: f.name }
      if (p.missing.length) throw new Error(`Required column(s) missing: ${p.missing.join(', ')}. Download the template and keep its header row.`)
      if (!p.rows.length) throw new Error('No data rows found under the header.')
      setParsed(p)
      setBusy('check')
      setCheck(await runImport(def.key, p.rows, true))
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not read the file')
    } finally {
      setBusy('')
      if (input.current) input.current.value = ''
    }
  }

  async function doImport() {
    if (!def || !parsed) return
    setBusy('import')
    setErr(null)
    try {
      setDone(await runImport(def.key, parsed.rows, false))
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Import failed')
    } finally {
      setBusy('')
    }
  }

  const res = done ?? check
  const counts = useMemo(() => ({ ok: res?.filter((r) => r.status === 'ok').length ?? 0, skipped: res?.filter((r) => r.status === 'skipped').length ?? 0, error: res?.filter((r) => r.status === 'error').length ?? 0 }), [res])
  const byRow = useMemo(() => new Map((res ?? []).map((r) => [r.row, r])), [res])

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h2 className="font-display text-2xl font-semibold text-ink-900">Import from Excel / CSV</h2>
        <p className="mt-1 text-sm text-text-muted">Bring masters and opening stock in bulk. Every row is checked first; nothing is saved until you press Import.</p>
      </div>

      {err && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={17} className="mt-0.5 shrink-0" /> {err}
        </div>
      )}

      {!def ? (
        <>
          {allowed.length === 0 && <p className="rounded-xl bg-linen-50 p-6 text-sm text-text-muted ring-1 ring-linen-200">Your role has nothing to import.</p>}
          <motion.div initial="h" animate="s" variants={{ h: {}, s: { transition: { staggerChildren: 0.06 } } }} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {allowed.map((e) => {
              const Icon = ICONS[e.key]
              return (
                <motion.button
                  key={e.key}
                  variants={{ h: { opacity: 0, y: 12 }, s: { opacity: 1, y: 0 } }}
                  whileHover={{ y: -3 }}
                  onClick={() => setEntity(e.key)}
                  className="rounded-2xl bg-linen-50 p-5 text-left ring-1 ring-linen-200 transition-shadow hover:shadow-[0_12px_30px_-18px_rgb(40_48_112/0.35)]"
                >
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-ink-50 text-ink-700">
                    <Icon size={19} />
                  </span>
                  <p className="mt-3 font-display text-lg font-semibold text-ink-900">{e.label}</p>
                  <p className="mt-1 text-sm text-text-muted">{e.desc}</p>
                  <p className="mt-3 text-xs text-text-muted">{e.cols.length} columns · {e.cols.filter((c) => c.required).length} required</p>
                </motion.button>
              )
            })}
          </motion.div>
          <p className="text-xs text-text-muted">Order: Items before Opening stock. Purchase orders, GRNs and production entries come from the normal screens, not from import.</p>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <button onClick={() => reset(false)} className="btn-ghost !px-2.5" aria-label="Back">
              <ArrowLeft size={16} />
            </button>
            <h3 className="font-display text-xl font-semibold text-ink-900">{def.label}</h3>
            <div className="ml-auto flex gap-2">
              <button onClick={() => downloadTemplate(def.key)} className="btn-ghost">
                <Download size={15} /> Excel template
              </button>
              {parsed && (
                <button onClick={() => reset()} className="btn-ghost">
                  <RotateCcw size={15} /> Another file
                </button>
              )}
            </div>
          </div>

          {/* Steps */}
          <ol className="grid gap-3 sm:grid-cols-3">
            {['Download the template and fill it', 'Upload .xlsx or .csv — every row is checked', 'Press Import — only good rows are saved'].map((s, i) => {
              const step = done ? 3 : parsed ? 2 : 1
              return (
                <li key={s} className={`flex items-center gap-3 rounded-xl px-4 py-3 text-sm ring-1 ${i + 1 <= step ? 'bg-ink-50 ring-ink-200 text-ink-800' : 'bg-linen-50 ring-linen-200 text-text-muted'}`}>
                  <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-semibold ${i + 1 < step || done ? 'bg-emerald-600 text-white' : i + 1 === step ? 'bg-ink-700 text-white' : 'bg-linen-200'}`}>
                    {i + 1 < step || done ? <CheckCircle2 size={15} /> : i + 1}
                  </span>
                  {s}
                </li>
              )
            })}
          </ol>

          {!parsed && (
            <div
              onDragOver={(e) => {
                e.preventDefault()
                setDrag(true)
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDrag(false)
                onFile(e.dataTransfer.files[0])
              }}
              onClick={() => input.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-14 text-center transition ${drag ? 'border-ink-500 bg-ink-50' : 'border-linen-300 bg-linen-50 hover:border-ink-300'}`}
            >
              {busy ? <Loader2 size={30} className="animate-spin text-ink-600" /> : <Upload size={30} className="text-ink-600" />}
              <p className="mt-3 font-medium text-text-strong">{busy === 'read' ? 'Reading file…' : busy === 'check' ? 'Checking rows…' : 'Drop the file here or click to choose'}</p>
              <p className="mt-1 text-xs text-text-muted">.xlsx or .csv · first sheet · header row with the template column names · up to 5,000 rows</p>
              <input ref={input} type="file" accept=".xlsx,.csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
            </div>
          )}

          {!parsed && (
            <div className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
              <p className="px-4 pt-3 text-sm font-semibold text-text-strong">Columns</p>
              <table className="w-full text-sm">
                <tbody>
                  {def.cols.map((c) => (
                    <tr key={c.key} className="border-t border-linen-200">
                      <td className="w-56 px-4 py-2 font-medium text-text-strong">
                        {c.label}
                        {c.required && <span className="text-red-600"> *</span>}
                      </td>
                      <td className="px-4 py-2 text-text-muted">{c.hint}</td>
                      <td className="px-4 py-2 font-mono text-xs text-ink-700">{c.example}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {parsed && (
            <>
              <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-linen-50 px-5 py-4 ring-1 ring-linen-200">
                <FileSpreadsheet size={20} className="text-ink-600" />
                <span className="font-medium text-text-strong">{parsed.fileName}</span>
                <span className="text-sm text-text-muted">· {parsed.rows.length} rows</span>
                <div className="ml-auto flex flex-wrap items-center gap-2 text-sm">
                  <Pill cls="bg-emerald-100 text-emerald-800" n={counts.ok} label={done ? 'imported' : 'ready'} />
                  <Pill cls="bg-linen-200 text-text-strong" n={counts.skipped} label="already exist" />
                  <Pill cls="bg-red-100 text-red-800" n={counts.error} label="errors" />
                </div>
              </div>
              {parsed.unknown.length > 0 && <p className="text-xs text-marigold-700">Ignored columns (not in the template): {parsed.unknown.join(', ')}</p>}

              <AnimatePresence>
                {done && (
                  <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-emerald-800">
                    <CheckCircle2 size={22} className="shrink-0" />
                    <div>
                      <p className="font-semibold">{counts.ok} rows imported.</p>
                      <p className="text-sm">
                        {counts.skipped ? `${counts.skipped} skipped because they already exist. ` : ''}
                        {counts.error ? `${counts.error} rows had errors — download them, fix and upload again.` : ''}
                      </p>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="flex flex-wrap gap-2">
                {!done && (
                  <button onClick={doImport} disabled={!!busy || counts.ok === 0} className="btn-primary">
                    {busy === 'import' ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />} Import {counts.ok} good row{counts.ok === 1 ? '' : 's'}
                  </button>
                )}
                {counts.error > 0 && (
                  <button onClick={() => errorReportCSV(def.cols, parsed.rows, res!)} className="btn-ghost">
                    <Download size={15} /> Download error rows
                  </button>
                )}
              </div>

              <div className="max-h-[560px] overflow-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
                <table className="w-full min-w-[900px] text-sm">
                  <thead className="sticky top-0 bg-linen-100">
                    <tr className="text-left text-xs text-text-muted">
                      <th className="px-3 py-2 font-medium">#</th>
                      <th className="px-3 py-2 font-medium">Result</th>
                      {parsed.matched.map((c) => (
                        <th key={c.key} className="px-3 py-2 font-medium whitespace-nowrap">
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.rows.map((r, i) => {
                      const x = byRow.get(i + 1)
                      return (
                        <tr key={i} className={`border-t border-linen-200 ${x?.status === 'error' ? 'bg-red-50/60' : ''}`}>
                          <td className="px-3 py-1.5 text-xs text-text-muted">{i + 1}</td>
                          <td className="px-3 py-1.5">
                            {x?.status === 'ok' && (
                              <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
                                <CheckCircle2 size={13} /> {done ? 'Imported' : 'OK'}
                              </span>
                            )}
                            {x?.status === 'skipped' && <span className="text-xs text-text-muted">{x.message}</span>}
                            {x?.status === 'error' && (
                              <span className="inline-flex items-start gap-1 text-xs text-red-700">
                                <XCircle size={13} className="mt-0.5 shrink-0" /> {x.message}
                              </span>
                            )}
                          </td>
                          {parsed.matched.map((c) => (
                            <td key={c.key} className="max-w-56 truncate px-3 py-1.5" title={r[c.key]}>
                              {r[c.key]}
                            </td>
                          ))}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}

function Pill({ cls, n, label }: { cls: string; n: number; label: string }) {
  return (
    <span className={`rounded-full px-2.5 py-1 font-medium ${cls}`}>
      {n} {label}
    </span>
  )
}
