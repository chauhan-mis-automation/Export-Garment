import { AlertCircle, Download, Eye, FileText, FolderOpen, History, RefreshCw, Search, Upload } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import Modal from '../../components/ui/Modal'
import { ErrorBox, Field, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import {
  DOC_APPROVAL,
  DOC_APPROVE_ROLES,
  DOC_CATEGORIES,
  DOC_SOURCES,
  fetchAccessLog,
  fetchDocuments,
  openDocument,
  setDocumentApproval,
  uploadNewVersion,
  versionChain,
  type AccessRow,
  type DocRow,
} from '../../lib/documents'
import { formatBytes, formatDate, todayISO } from '../../lib/enquiries'
import { downloadCSV } from '../../lib/reports'

/** PDF Page 9–10 — Module 17: order-centric document repository */
export default function DocumentsPage() {
  const { profile } = useAuth()
  const role = profile?.role?.code ?? ''
  const canApprove = DOC_APPROVE_ROLES.includes(role) || ['qc_manager', 'export_manager', 'production_manager'].includes(role)
  const isAdmin = ['super_admin', 'director'].includes(role)
  const { toast, show } = useToast()
  const [rows, setRows] = useState<DocRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [source, setSource] = useState('')
  const [cat, setCat] = useState('')
  const [buyer, setBuyer] = useState('')
  const [appr, setAppr] = useState('')
  const [latestOnly, setLatestOnly] = useState(true)
  const [detail, setDetail] = useState<DocRow | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setRows(await fetchDocuments())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load')
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const buyers = useMemo(() => Array.from(new Set(rows.map((r) => r.buyer_name).filter(Boolean))).sort() as string[], [rows])
  const cats = useMemo(() => Array.from(new Set(rows.map((r) => r.category))).sort(), [rows])
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return rows.filter((r) => {
      if (latestOnly && !r.is_latest) return false
      if (source && r.source !== source) return false
      if (cat && r.category !== cat) return false
      if (buyer && r.buyer_name !== buyer) return false
      if (appr === 'none' ? r.approval_status : appr && r.approval_status !== appr) return false
      if (!s) return true
      return [r.file_name, r.order_no ?? '', r.enquiry_no ?? '', r.sample_no ?? '', r.style_no ?? '', r.entity_ref ?? '', r.buyer_name ?? '', r.owner_name ?? ''].some((v) => v.toLowerCase().includes(s))
    })
  }, [rows, q, source, cat, buyer, appr, latestOnly])

  async function open(d: DocRow, download: boolean) {
    try {
      await openDocument(d, download)
    } catch (e) {
      show('error', e instanceof Error ? e.message : 'Could not open')
    }
  }

  function exportCSV() {
    downloadCSV(
      `Document_Register_${todayISO()}.csv`,
      ['File', 'Category', 'Module', 'Buyer', 'Enquiry', 'Order', 'Sample', 'Style', 'Version', 'Approval', 'Uploaded by', 'Uploaded on', 'Size'],
      list.map((r) => [
        r.file_name,
        DOC_CATEGORIES[r.category] ?? r.category,
        DOC_SOURCES.find((s) => s.value === r.source)?.label,
        r.buyer_name,
        r.enquiry_no,
        r.order_no,
        r.sample_no,
        r.style_no,
        r.version_no,
        r.approval_status ?? '',
        r.owner_name,
        r.created_at.slice(0, 10),
        formatBytes(r.size_bytes),
      ]),
    )
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink-900">Documents</h2>
          <p className="mt-1 text-sm text-text-muted">
            All enquiry, order and sample files in one place · {rows.filter((r) => r.is_latest).length} documents · you only see files your role may open
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="btn-ghost" aria-label="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          <button onClick={exportCSV} disabled={!list.length} className="btn-ghost">
            <Download size={16} /> Export register
          </button>
        </div>
      </div>

      <div className="grid gap-2 rounded-2xl bg-linen-50 p-4 ring-1 ring-linen-200 sm:grid-cols-2 lg:grid-cols-6">
        <div className="flex items-center gap-2 rounded-xl border border-linen-300 bg-white px-3 lg:col-span-2">
          <Search size={16} className="text-text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="File, order, enquiry, sample, style…" className="w-full bg-transparent py-2 text-sm outline-none" />
        </div>
        <select value={source} onChange={(e) => setSource(e.target.value)} className="input-select">
          <option value="">All modules</option>
          {DOC_SOURCES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <select value={cat} onChange={(e) => setCat(e.target.value)} className="input-select">
          <option value="">All categories</option>
          {cats.map((c) => (
            <option key={c} value={c}>
              {DOC_CATEGORIES[c] ?? c}
            </option>
          ))}
        </select>
        <select value={buyer} onChange={(e) => setBuyer(e.target.value)} className="input-select">
          <option value="">All buyers</option>
          {buyers.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
        <select value={appr} onChange={(e) => setAppr(e.target.value)} className="input-select">
          <option value="">Any approval</option>
          <option value="none">Not reviewed</option>
          {DOC_APPROVAL.map((a) => (
            <option key={a.value} value={a.value}>
              {a.label}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm lg:col-span-6">
          <input type="checkbox" checked={latestOnly} onChange={(e) => setLatestOnly(e.target.checked)} /> Latest version only
        </label>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={17} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-xl bg-linen-200/60" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-2xl bg-linen-50 px-6 py-16 text-center ring-1 ring-linen-200">
          <FolderOpen className="mx-auto text-ink-600" />
          <p className="mt-3 text-sm text-text-muted">{rows.length ? 'No documents match this filter.' : 'No documents yet. Files uploaded on enquiries, orders and samples appear here.'}</p>
        </div>
      ) : (
        <section className="overflow-x-auto rounded-2xl bg-linen-50 ring-1 ring-linen-200">
          <table className="w-full min-w-[980px] text-sm">
            <thead>
              <tr className="text-left text-xs tracking-wide text-text-muted uppercase">
                <th className="px-4 py-3 font-medium">Document</th>
                <th className="px-4 py-3 font-medium">Linked to</th>
                <th className="px-4 py-3 font-medium">Version</th>
                <th className="px-4 py-3 font-medium">Approval</th>
                <th className="px-4 py-3 font-medium">Uploaded</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {list.map((d) => {
                const ap = DOC_APPROVAL.find((a) => a.value === d.approval_status)
                return (
                  <tr key={`${d.source}-${d.id}`} className="border-t border-linen-200 hover:bg-white/70">
                    <td className="max-w-[300px] px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-ink-50 text-ink-600">
                          <FileText size={16} />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-medium text-text-strong">{d.file_name}</p>
                          <p className="text-xs text-text-muted">
                            {DOC_CATEGORIES[d.category] ?? d.category} · {formatBytes(d.size_bytes)}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-text-strong">{d.buyer_name ?? '—'}</p>
                      <p className="text-xs">
                        {d.order_no && (
                          <Link to={`/orders/${d.order_id}`} className="mr-2 font-mono text-ink-700 hover:underline">
                            {d.order_no}
                          </Link>
                        )}
                        {d.enquiry_no && (
                          <Link to={`/enquiries/${d.enquiry_id}`} className="mr-2 font-mono text-ink-700 hover:underline">
                            {d.enquiry_no}
                          </Link>
                        )}
                        {d.sample_no && (
                          <Link to={`/sampling/${d.sample_id}`} className="mr-2 font-mono text-ink-700 hover:underline">
                            {d.sample_no}
                          </Link>
                        )}
                        {d.entity_ref && (
                          <Link to={d.entity_type === 'inspection' ? `/quality/${d.entity_id}` : d.entity_type === 'shipment' ? `/export/${d.entity_id}` : d.entity_type === 'invoice' ? `/accounts/invoices/${d.entity_id}` : '#'} className="mr-2 font-mono text-ink-700 hover:underline">
                            {d.entity_ref}
                          </Link>
                        )}
                        {d.style_no && <span className="text-text-muted">{d.style_no}</span>}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-md bg-linen-200 px-2 py-0.5 font-mono text-xs font-semibold">v{d.version_no}</span>
                      {!d.is_latest && <span className="ml-1 text-[11px] text-orange-700">superseded</span>}
                    </td>
                    <td className="px-4 py-3">{ap ? <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${ap.cls}`}>{ap.label}</span> : <span className="text-xs text-text-muted">—</span>}</td>
                    <td className="px-4 py-3 text-xs text-text-muted">
                      {formatDate(d.created_at)}
                      <br />
                      {d.owner_name ?? '—'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <button onClick={() => open(d, false)} className="grid h-8 w-8 place-items-center rounded-lg text-ink-700 hover:bg-ink-50" aria-label="View" title="View">
                          <Eye size={16} />
                        </button>
                        <button onClick={() => open(d, true)} className="grid h-8 w-8 place-items-center rounded-lg text-ink-700 hover:bg-ink-50" aria-label="Download" title="Download">
                          <Download size={16} />
                        </button>
                        <button onClick={() => setDetail(d)} className="grid h-8 w-8 place-items-center rounded-lg text-ink-700 hover:bg-ink-50" aria-label="Versions & history" title="Versions, approval & history">
                          <History size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      )}

      <DocModal
        doc={detail}
        all={rows}
        canApprove={canApprove}
        isAdmin={isAdmin}
        onClose={() => setDetail(null)}
        onChanged={async (m) => {
          setDetail(null)
          show('success', m)
          await load()
        }}
        onError={(m) => show('error', m)}
      />
      <Toast toast={toast} />
    </div>
  )
}

function DocModal({
  doc,
  all,
  canApprove,
  isAdmin,
  onClose,
  onChanged,
  onError,
}: {
  doc: DocRow | null
  all: DocRow[]
  canApprove: boolean
  isAdmin: boolean
  onClose: () => void
  onChanged: (m: string) => void
  onError: (m: string) => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [remarks, setRemarks] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [access, setAccess] = useState<AccessRow[]>([])

  useEffect(() => {
    if (!doc) return
    setFile(null)
    setRemarks(doc.remarks ?? '')
    setErr(null)
    setBusy(null)
    setAccess([])
    if (isAdmin) fetchAccessLog(doc).then(setAccess)
  }, [doc, isAdmin])

  if (!doc) return null
  const chain = versionChain(all, doc)
  const latest = chain[0] ?? doc

  async function upload() {
    if (!file) return setErr('Choose the new file')
    setBusy('upload')
    setErr(null)
    try {
      await uploadNewVersion(latest, file)
      onChanged(`Uploaded as v${latest.version_no + 1}`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Upload failed')
      setBusy(null)
    }
  }
  async function approve(status: string | null) {
    setBusy(status ?? 'clear')
    setErr(null)
    try {
      await setDocumentApproval(latest, status, remarks)
      onChanged(status ? `Marked ${status}` : 'Approval cleared')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save')
      setBusy(null)
    }
  }

  return (
    <Modal open={!!doc} onClose={() => !busy && onClose()} title={latest.file_name} subtitle={`${DOC_CATEGORIES[latest.category] ?? latest.category} · ${latest.order_no ?? latest.enquiry_no ?? latest.sample_no ?? ''}`} size="lg">
      <div className="space-y-5">
        <div>
          <p className="mb-2 text-sm font-semibold text-text-strong">Version history</p>
          <ul className="space-y-1.5">
            {chain.map((v) => {
              const ap = DOC_APPROVAL.find((a) => a.value === v.approval_status)
              return (
                <li key={v.id} className={`flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 text-sm ring-1 ${v.id === latest.id ? 'bg-ink-50 ring-ink-100' : 'bg-white ring-linen-200'}`}>
                  <span className="font-mono text-xs font-semibold">v{v.version_no}</span>
                  <span className="min-w-0 flex-1 truncate">{v.file_name}</span>
                  {ap && <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${ap.cls}`}>{ap.label}</span>}
                  <span className="text-xs text-text-muted">
                    {formatDate(v.created_at)} · {v.owner_name ?? '—'}
                  </span>
                  <button
                    onClick={() => openDocument(v, false).catch((e) => onError(e.message))}
                    className="grid h-7 w-7 place-items-center rounded-lg text-ink-700 hover:bg-white"
                    aria-label={`View v${v.version_no}`}
                  >
                    <Eye size={15} />
                  </button>
                </li>
              )
            })}
          </ul>
        </div>

        <div className="rounded-xl bg-white p-3 ring-1 ring-linen-200">
          <p className="mb-2 text-sm font-semibold text-text-strong">Upload a new version</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-ink-50 file:px-3 file:py-2 file:text-ink-700" />
            <button onClick={upload} disabled={busy !== null || !file} className="btn-primary shrink-0">
              {busy === 'upload' ? <Spinner /> : <Upload size={15} />} Upload v{latest.version_no + 1}
            </button>
          </div>
          <p className="mt-1 text-xs text-text-muted">Older versions are kept and stay viewable.</p>
        </div>

        {canApprove && (
          <div className="rounded-xl bg-white p-3 ring-1 ring-linen-200">
            <p className="mb-2 text-sm font-semibold text-text-strong">Approval status (v{latest.version_no})</p>
            <Field label="Remarks">
              <input value={remarks} onChange={(e) => setRemarks(e.target.value)} className="input" placeholder="e.g. Final tech pack confirmed by buyer on email" />
            </Field>
            <div className="mt-3 flex flex-wrap gap-2">
              {DOC_APPROVAL.map((a) => (
                <button key={a.value} onClick={() => approve(a.value)} disabled={busy !== null} className={`rounded-full px-3.5 py-2 text-sm font-medium ring-1 ${latest.approval_status === a.value ? 'bg-ink-700 text-white ring-ink-700' : 'bg-white ring-linen-300'}`}>
                  {busy === a.value && <Spinner className="mr-1 h-3 w-3 border-ink-200 border-t-ink-600" />}
                  {a.label}
                </button>
              ))}
              {latest.approval_status && (
                <button onClick={() => approve(null)} disabled={busy !== null} className="btn-ghost !py-2 text-sm">
                  Clear
                </button>
              )}
            </div>
          </div>
        )}

        {isAdmin && (
          <div>
            <p className="mb-2 text-sm font-semibold text-text-strong">Access history (v{latest.version_no})</p>
            {access.length === 0 ? (
              <p className="text-sm text-text-muted">Nobody has opened this version yet.</p>
            ) : (
              <ul className="max-h-48 space-y-1 overflow-auto text-sm">
                {access.map((a) => (
                  <li key={a.id} className="flex justify-between gap-3 rounded-lg bg-white px-3 py-1.5 ring-1 ring-linen-200">
                    <span>
                      {a.user?.full_name ?? '—'} · <span className="text-text-muted">{a.action === 'download' ? 'downloaded' : 'viewed'}</span>
                    </span>
                    <span className="text-xs text-text-muted">{new Date(a.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <ErrorBox text={err} />
      </div>
    </Modal>
  )
}
