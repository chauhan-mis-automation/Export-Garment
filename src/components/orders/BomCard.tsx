import { Calculator, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { BOM_EDIT_ROLES, BOM_VIEW_ROLES, createBom, fetchBomStyles, type BomStyle } from '../../lib/bom'
import { BomStatusBadge } from '../../pages/bom/BomPage'
import { Card, Spinner } from '../ui/common'

/** Order detail: har style ka BOM status (Module 5) */
export function BomCard({ orderId, status }: { orderId: string; status: string }) {
  const { profile } = useAuth()
  const role = profile?.role?.code ?? ''
  const navigate = useNavigate()
  const [rows, setRows] = useState<BomStyle[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!BOM_VIEW_ROLES.includes(role) || status === 'draft') return
    fetchBomStyles()
      .then((s) => setRows(s.filter((x) => x.order_id === orderId)))
      .catch(() => setRows(null))
  }, [orderId, role, status])
  if (!rows || rows.length === 0) return null
  async function create(s: BomStyle) {
    setBusy(s.order_style_id)
    setErr(null)
    try {
      const id = await createBom(s.order_style_id, s.order_id)
      navigate(`/bom/${id}`, { state: { toast: 'BOM created — add the materials' } })
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not create')
      setBusy(null)
    }
  }
  return (
    <Card title="BOM & costing" action={<Link to="/bom" className="btn-ghost !py-2"><Calculator size={15} /> All BOMs</Link>}>
      <ul className="space-y-2">
        {rows.map((s) => (
          <li key={s.order_style_id} className="flex flex-wrap items-center gap-3 rounded-xl bg-white p-3 ring-1 ring-linen-200">
            <span className="font-mono text-[13px] font-semibold text-ink-800">{s.style_no}</span>
            <span className="min-w-0 flex-1 truncate text-sm text-text-muted">{s.description}</span>
            {s.bom_id ? (
              <Link to={`/bom/${s.bom_id}`} className="flex items-center gap-2 text-sm text-ink-700 hover:underline">
                {s.bom_no} · Rev {s.revision_no} <BomStatusBadge status={s.bom_status} />
              </Link>
            ) : BOM_EDIT_ROLES.includes(role) ? (
              <button onClick={() => create(s)} disabled={busy !== null} className="btn-primary !py-1.5 text-sm">
                {busy === s.order_style_id ? <Spinner /> : <Plus size={14} />} Create BOM
              </button>
            ) : (
              <BomStatusBadge status={null} />
            )}
          </li>
        ))}
      </ul>
      {err && <p className="mt-2 text-sm text-red-700">{err}</p>}
    </Card>
  )
}
