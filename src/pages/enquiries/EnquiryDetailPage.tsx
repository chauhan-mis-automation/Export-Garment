import { ArrowLeft, Download, Eye, FileText, Image as ImageIcon, Mail, Pencil, Phone, Trash2, Upload } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { FullPageLoader } from '../../components/ProtectedRoute'
import Modal from '../../components/ui/Modal'
import { Card, ErrorBox, Spinner, Toast, useToast } from '../../components/ui/common'
import { useAuth } from '../../context/AuthContext'
import {
  ATTACHMENT_CATEGORIES,
  ENQUIRY_EDIT_ROLES,
  SOURCES,
  STATUSES,
  attachmentUrl,
  changeStatus,
  deleteAttachment,
  fetchEnquiry,
  fetchStatusHistory,
  formatBytes,
  formatDate,
  label,
  uploadAttachment,
  type Attachment,
  type Enquiry,
  type Status,
  type StatusHistory,
} from '../../lib/enquiries'
import { ActivityCard, FollowupsCard } from '../../components/followups/FollowupWidgets'
import { MeetingsCard } from '../../components/followups/MeetingWidgets'
import { OrdersCard } from '../../components/orders/OrdersCard'
import { QuotationsCard } from '../../components/quotations/QuotationsCard'
import { SamplesCard } from '../../components/samples/SampleBits'
import { FilePicker, type QueuedFile } from './EnquiryFormPage'
import { PriorityBadge, StatusBadge } from './EnquiriesPage'

export default function EnquiryDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { profile } = useAuth()
  const canEdit = ENQUIRY_EDIT_ROLES.includes(profile?.role?.code ?? '')
  const { toast, show } = useToast()

  const [e, setE] = useState<Enquiry | null>(null)
  const [history, setHistory] = useState<StatusHistory[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  const [statusModal, setStatusModal] = useState<Status | null>(null)
  const [uploadOpen, setUploadOpen] = useState(false)

  const load = useCallback(async () => {
    if (!id) return
    try {
      const [en, h] = await Promise.all([fetchEnquiry(id), fetchStatusHistory(id)])
      setE(en)
      setHistory(h)
      if (!en) setErr('Enquiry not found, or you do not have permission to view it.')
    } catch (x) {
      setErr(x instanceof Error ? x.message : 'Could not load data')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  // Form se aaya toast
  useEffect(() => {
    const msg = (location.state as { toast?: string } | null)?.toast
    if (msg) {
      show(msg.includes('failed') ? 'error' : 'success', msg)
      navigate(location.pathname, { replace: true, state: null })
    }
  }, [location, navigate, show])

  if (loading) return <FullPageLoader />
  if (!e)
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-text-muted">{err}</p>
        <Link to="/enquiries" className="btn-ghost mt-4">
          <ArrowLeft size={16} /> Enquiries
        </Link>
      </div>
    )

  const idx = STATUSES.findIndex((s) => s.value === e.status)
  const closed = e.status === 'won' || e.status === 'lost'

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="flex items-start gap-3">
          <Link to="/enquiries" className="btn-ghost !px-2.5" aria-label="Back">
            <ArrowLeft size={18} />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-xl font-semibold text-ink-900 sm:text-2xl">{e.enquiry_no}</h2>
              <StatusBadge status={e.status} />
              <PriorityBadge priority={e.priority} />
            </div>
            <p className="mt-1 text-sm text-text-muted">
              {e.buyer?.legal_name} · {formatDate(e.enquiry_date)} · via {label(SOURCES, e.source)}
            </p>
          </div>
        </div>
        {canEdit && (
          <Link to={`/enquiries/${e.id}/edit`} className="btn-primary self-start">
            <Pencil size={16} /> Edit
          </Link>
        )}
      </div>

      {/* Pipeline */}
      <Card title="Pipeline" subtitle={canEdit && !closed ? 'Click a stage to change the status' : undefined}>
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {STATUSES.map((s, i) => {
            const isCurrent = s.value === e.status
            const done = e.status !== 'lost' && i < idx && s.value !== 'lost'
            const clickable = canEdit && !isCurrent
            return (
              <button
                key={s.value}
                disabled={!clickable}
                onClick={() => setStatusModal(s.value)}
                className={`relative shrink-0 rounded-xl px-3 py-2 text-xs font-medium transition sm:text-sm ${
                  isCurrent
                    ? s.value === 'lost'
                      ? 'bg-red-600 text-white'
                      : s.value === 'won'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-ink-700 text-white'
                    : done
                      ? 'bg-ink-50 text-ink-700'
                      : 'bg-white text-text-muted ring-1 ring-linen-200'
                } ${clickable ? 'hover:ring-2 hover:ring-ink-200' : 'cursor-default'}`}
              >
                {s.label}
              </button>
            )
          })}
        </div>
        {e.status === 'lost' && e.lost_reason && (
          <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
            <b>Lost reason:</b> {e.lost_reason}
          </p>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-6">
          <OrdersCard key={`${e.id}-${e.status}`} enquiryId={e.id} allowCreate={e.status === 'won'} />

          <QuotationsCard enquiry={e} canEdit={canEdit} />

          <SamplesCard enquiryId={e.id} />

          <Card title="Buyer requirement">
            <div className="grid gap-3 sm:grid-cols-2">
              <Info label="Product category" value={e.product_category} />
              <Info label="Garment type" value={e.garment_type} />
              <Info label="Fabric" value={e.fabric} />
              <Info label="Expected quantity" value={e.expected_qty ? `${e.expected_qty.toLocaleString('en-IN')} pcs` : null} />
              <Info label="Target price" value={e.target_price != null ? `${e.currency} ${e.target_price.toFixed(2)} / pc` : null} />
              <Info label="Required delivery date" value={e.required_delivery_date ? formatDate(e.required_delivery_date) : null} />
              <Info label="Size / color details" value={e.size_color_details} wide />
            </div>
          </Card>

          <Card
            title={`Attachments (${e.attachments.length})`}
            action={
              canEdit && (
                <button onClick={() => setUploadOpen(true)} className="btn-ghost !py-2">
                  <Upload size={15} /> Upload
                </button>
              )
            }
          >
            {e.attachments.length === 0 ? (
              <p className="text-sm text-text-muted">No files.</p>
            ) : (
              <ul className="space-y-2">
                {e.attachments
                  .slice()
                  .sort((a, b) => a.created_at.localeCompare(b.created_at))
                  .map((a) => (
                    <AttachmentRow
                      key={a.id}
                      a={a}
                      canDelete={canEdit}
                      onError={(m) => show('error', m)}
                      onDeleted={() => {
                        show('success', 'File deleted')
                        load()
                      }}
                    />
                  ))}
              </ul>
            )}
          </Card>

          <ActivityCard enquiry={e} canEdit={canEdit} notify={show} />
        </div>

        <div className="space-y-6">
          <MeetingsCard enquiry={e} canEdit={canEdit} notify={show} />

          <FollowupsCard enquiry={e} canEdit={canEdit} notify={show} />

          <Card title="Enquiry info">
            <div className="space-y-3">
              <Info label="Buyer" value={e.buyer ? `${e.buyer.legal_name} (${e.buyer.country})` : null} />
              <Info
                label="Buyer contact"
                value={
                  e.contact ? (
                    <div>
                      <p>
                        {e.contact.name}
                        {e.contact.designation && <span className="text-text-muted"> · {e.contact.designation}</span>}
                      </p>
                      <div className="mt-1 space-y-0.5 text-[13px]">
                        {e.contact.email && (
                          <a href={`mailto:${e.contact.email}`} className="flex items-center gap-1.5 text-ink-600 hover:underline">
                            <Mail size={13} /> {e.contact.email}
                          </a>
                        )}
                        {e.contact.phone && (
                          <a href={`tel:${e.contact.phone}`} className="flex items-center gap-1.5 text-ink-600 hover:underline">
                            <Phone size={13} /> {e.contact.phone}
                          </a>
                        )}
                      </div>
                    </div>
                  ) : null
                }
              />
              <Info label="Owner / salesperson" value={e.owner?.full_name} />
              <Info label="Channel" value={label(SOURCES, e.source)} />
            </div>
          </Card>

          <Card title="Status history">
            <ol className="relative space-y-4 border-l border-linen-300 pl-5">
              {history.map((h) => (
                <li key={h.id} className="relative">
                  <span className="absolute top-1 -left-[25px] h-2.5 w-2.5 rounded-full bg-ink-500 ring-4 ring-linen-50" />
                  <p className="text-sm text-text-strong">
                    {h.from_status ? (
                      <>
                        {label(STATUSES, h.from_status)} → <b>{label(STATUSES, h.to_status)}</b>
                      </>
                    ) : (
                      <>
                        Created as <b>{label(STATUSES, h.to_status)}</b>
                      </>
                    )}
                  </p>
                  <p className="text-xs text-text-muted">
                    {new Date(h.changed_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                    {h.changed_by_profile && ` · ${h.changed_by_profile.full_name}`}
                  </p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      <StatusModal
        key={statusModal ?? 'none'}
        enquiry={e}
        to={statusModal}
        onClose={() => setStatusModal(null)}
        onDone={(s) => {
          setStatusModal(null)
          show('success', `Status: ${label(STATUSES, s)}`)
          load()
        }}
      />

      <UploadModal
        key={uploadOpen ? 'open' : 'closed'}
        open={uploadOpen}
        enquiryId={e.id}
        onClose={() => setUploadOpen(false)}
        onDone={(failed) => {
          setUploadOpen(false)
          show(failed ? 'error' : 'success', failed ? `${failed} file(s) failed to upload` : 'Files uploaded')
          load()
        }}
      />

      <Toast toast={toast} />
    </div>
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

function AttachmentRow({
  a,
  canDelete,
  onDeleted,
  onError,
}: {
  a: Attachment
  canDelete: boolean
  onDeleted: () => void
  onError: (m: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const isImage = a.mime_type?.startsWith('image/')

  async function open(download: boolean) {
    try {
      window.open(await attachmentUrl(a, download), '_blank', 'noopener')
    } catch (x) {
      onError(x instanceof Error ? x.message : 'Could not open file')
    }
  }

  async function remove() {
    if (!confirm(`Delete "${a.file_name}"?`)) return
    setBusy(true)
    try {
      await deleteAttachment(a)
      onDeleted()
    } catch (x) {
      onError(x instanceof Error ? x.message : 'Could not delete')
      setBusy(false)
    }
  }

  return (
    <li className="flex items-center gap-3 rounded-xl bg-white p-3 ring-1 ring-linen-200">
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${isImage ? 'bg-marigold-100 text-marigold-600' : 'bg-ink-50 text-ink-600'}`}>
        {isImage ? <ImageIcon size={18} /> : <FileText size={18} />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-text-strong">{a.file_name}</p>
        <p className="text-xs text-text-muted">
          {label(ATTACHMENT_CATEGORIES, a.category)} · {formatBytes(a.size_bytes)}
        </p>
      </div>
      <div className="flex gap-1">
        <button onClick={() => open(false)} className="grid h-8 w-8 place-items-center rounded-lg text-ink-700 hover:bg-ink-50" title="View" aria-label="View">
          <Eye size={16} />
        </button>
        <button onClick={() => open(true)} className="grid h-8 w-8 place-items-center rounded-lg text-ink-700 hover:bg-ink-50" title="Download" aria-label="Download">
          <Download size={16} />
        </button>
        {canDelete && (
          <button
            onClick={remove}
            disabled={busy}
            className="grid h-8 w-8 place-items-center rounded-lg text-red-600 hover:bg-red-50 disabled:opacity-50"
            title="Delete"
            aria-label="Delete"
          >
            {busy ? <Spinner className="h-4 w-4 border-red-200 border-t-red-600" /> : <Trash2 size={16} />}
          </button>
        )}
      </div>
    </li>
  )
}

function StatusModal({ enquiry, to, onClose, onDone }: { enquiry: Enquiry; to: Status | null; onClose: () => void; onDone: (s: Status) => void }) {
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function confirmChange() {
    if (!to) return
    if (to === 'lost' && !reason.trim()) return setError('Lost reason is required.')
    setSaving(true)
    setError(null)
    try {
      await changeStatus(enquiry.id, to, reason)
      onDone(to)
    } catch (x) {
      setError(x instanceof Error ? x.message : 'Could not change status')
      setSaving(false)
    }
  }

  return (
    <Modal
      open={!!to}
      onClose={onClose}
      title="Change status"
      subtitle={`${enquiry.enquiry_no} · ${label(STATUSES, enquiry.status)} → ${label(STATUSES, to)}`}
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button
            onClick={confirmChange}
            disabled={saving}
            className={`btn-primary ${to === 'lost' ? '!bg-red-600 hover:!bg-red-700' : to === 'won' ? '!bg-emerald-600 hover:!bg-emerald-700' : ''}`}
          >
            {saving && <Spinner />} Mark as {label(STATUSES, to)}
          </button>
        </>
      }
    >
      {to === 'lost' ? (
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-text-strong">
            Lost reason <span className="text-red-500">*</span>
          </span>
          <textarea
            value={reason}
            onChange={(ev) => setReason(ev.target.value)}
            rows={3}
            className="input resize-none"
            placeholder="e.g. Price too high, delivery date not feasible, buyer cancelled…"
            autoFocus
          />
        </label>
      ) : to === 'won' ? (
        <p className="text-sm text-text-strong">
          This enquiry will be marked <b>Won</b>. Once Order booking (Module 2) is built, you will create the order from here.
        </p>
      ) : (
        <p className="text-sm text-text-strong">
          Status <b>{label(STATUSES, to)}</b> will be set and recorded in the status history.
        </p>
      )}
      <ErrorBox text={error} className="mt-4" />
    </Modal>
  )
}

function UploadModal({ open, enquiryId, onClose, onDone }: { open: boolean; enquiryId: string; onClose: () => void; onDone: (failed: number) => void }) {
  const [files, setFiles] = useState<QueuedFile[]>([])
  const [progress, setProgress] = useState<string | null>(null)

  async function upload() {
    let failed = 0
    for (let i = 0; i < files.length; i++) {
      setProgress(`Uploading ${i + 1}/${files.length}…`)
      try {
        await uploadAttachment(enquiryId, files[i].file, files[i].category)
      } catch {
        failed++
      }
    }
    setProgress(null)
    onDone(failed)
  }

  return (
    <Modal
      open={open}
      onClose={() => !progress && onClose()}
      title="Upload files"
      subtitle="Tech pack, reference images, specification files"
      footer={
        <>
          <button onClick={onClose} disabled={!!progress} className="btn-ghost">
            Cancel
          </button>
          <button onClick={upload} disabled={!files.length || !!progress} className="btn-primary">
            {progress ? (
              <>
                <Spinner /> {progress}
              </>
            ) : (
              <>
                <Upload size={15} /> Upload {files.length || ''}
              </>
            )}
          </button>
        </>
      }
    >
      <FilePicker files={files} onChange={setFiles} />
    </Modal>
  )
}
