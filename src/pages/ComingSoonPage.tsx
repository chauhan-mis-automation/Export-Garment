import { Hammer } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { allNavItems } from '../config/nav'

export default function ComingSoonPage() {
  const { pathname } = useLocation()
  const item = allNavItems.find((i) => pathname.startsWith(i.path))

  return (
    <div className="mx-auto mt-10 max-w-lg rounded-2xl bg-linen-50 p-10 text-center ring-1 ring-linen-200">
      <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-marigold-100 text-marigold-600">
        <Hammer size={26} />
      </div>
      <h2 className="mt-5 font-display text-2xl font-semibold text-ink-900">{item?.label ?? 'Module'}</h2>
      <p className="mt-2 text-sm text-text-muted">This module is under development and will be available soon.</p>
    </div>
  )
}
