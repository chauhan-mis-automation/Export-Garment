import { Download, Eye, FileText, Trash2, Upload } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { OPS_CATEGORIES, deleteOpsFile, fetchOpsFiles, openOpsFile, uploadOpsFile, type OpsFile } from '../lib/quality'
import { Card, Spinner } from './ui/common'

/** Photos / documents attached to a QC inspection, CAPA, shipment, invoice… (private storage, shows in Documents) */
export default function OpsFiles({ type, id, refNo, orderId, categories, title = 'Files & photos', canUpload = true }: { type: string; id: string; refNo?: string | null; orderId?: string | null; categories: string[]; title?: string; canUpload?: boolean }) {
  const { profile } = useAuth()
  const [files, setFiles] = useState<OpsFile[]>([])
  const [cat, setCat] = useState(categories[0])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const load = useCallback(() => fetchOpsFiles(type, id).then(setFiles).catch(() => setFiles([])), [type, id])
  useEffect(() => {
    load()
  }, [load])
  const isAdmin = ['super_admin', 'director'].includes(profile?.role?.code ?? '')

  async function onFiles(list: FileList | null) {
    if (!list?.length) return
    setBusy(true)
    setErr(null)
    try {
      for (const f of Array.from(list)) await uploadOpsFile({ type, id, ref: refNo, orderId }, f, cat)
      await load()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Upload failed')
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <Card title={title} subtitle="Private storage · also listed in Documents">
      {canUpload && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <select value={cat} onChange={(e) => setCat(e.target.value)} className="input-select !py-1.5 text-sm">
            {categories.map((c) => (
              <option key={c} value={c}>
                {OPS_CATEGORIES[c] ?? c}
              </option>
            ))}
          </select>
          <input ref={input} type="file" multiple className="hidden" onChange={(e) => onFiles(e.target.files)} accept="image/*,.pdf,.xlsx,.xls,.doc,.docx,.csv" />
          <button onClick={() => input.current?.click()} disabled={busy} className="btn-ghost !py-1.5 text-sm">
            {busy ? <Spinner className="h-4 w-4 border-ink-300 border-t-ink-700" /> : <Upload size={14} />} Upload
          </button>
          {err && <span className="text-sm text-red-700">{err}</span>}
        </div>
      )}
      {files.length === 0 ? (
        <p className="text-sm text-text-muted">No files yet.</p>
      ) : (
        <ul className="divide-y divide-linen-200 text-sm">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-2 py-2">
              <FileText size={15} className="shrink-0 text-text-muted" />
              <span className="min-w-0 flex-1 truncate">
                {f.file_name}
                <span className="ml-2 text-xs text-text-muted">
                  {OPS_CATEGORIES[f.category] ?? f.category} · {new Date(f.created_at).toLocaleDateString('en-IN')}
                </span>
              </span>
              <button onClick={() => openOpsFile(f).catch((e) => setErr(e.message))} className="text-ink-700" aria-label="Open">
                <Eye size={15} />
              </button>
              <button onClick={() => openOpsFile(f, true).catch((e) => setErr(e.message))} className="text-ink-700" aria-label="Download">
                <Download size={15} />
              </button>
              {(isAdmin || f.uploaded_by === profile?.id) && (
                <button
                  onClick={async () => {
                    if (!confirm(`Delete ${f.file_name}?`)) return
                    try {
                      await deleteOpsFile(f)
                      load()
                    } catch (e) {
                      setErr(e instanceof Error ? e.message : 'Failed')
                    }
                  }}
                  className="text-red-600"
                  aria-label="Delete"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
