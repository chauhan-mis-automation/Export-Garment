import { matrixTotal, type Snapshot } from './orders'

const HEADER_FIELDS: [string, string][] = [
  ['buyer_po_no', 'Buyer PO no.'],
  ['po_date', 'PO date'],
  ['confirmation_date', 'Confirmation date'],
  ['currency', 'Currency'],
  ['payment_terms', 'Payment terms'],
  ['incoterm', 'Incoterm'],
  ['shipment_mode', 'Shipment mode'],
  ['destination', 'Destination'],
  ['delivery_date', 'Delivery date'],
  ['ex_factory_date', 'Ex-factory date'],
  ['remarks', 'Remarks'],
]

const v = (x: unknown) => (x == null || x === '' ? '—' : String(x))
const num = (x: unknown) => (x == null || x === '' ? null : Number(x))

/** Amendment mein kya badla — readable lines */
export function diffSnapshots(prev: Snapshot, next: Snapshot): string[] {
  const out: string[] = []
  const po = (prev.order ?? {}) as Record<string, unknown>
  const no = (next.order ?? {}) as Record<string, unknown>
  for (const [k, label] of HEADER_FIELDS) {
    if (v(po[k]) !== v(no[k])) out.push(`${label}: ${v(po[k])} → ${v(no[k])}`)
  }

  const prevStyles = prev.styles ?? []
  const nextStyles = next.styles ?? []
  const byId = new Map(prevStyles.filter((s) => s.id).map((s) => [s.id!, s]))
  nextStyles.forEach((ns, i) => {
    const ps = ns.id ? byId.get(ns.id) : undefined
    const name = ps?.style_no ?? ns.style_no ?? `Style ${i + 1}`
    if (!ps) {
      out.push(`New style added: ${ns.description || ns.buyer_style_no || name} (${matrixTotal(ns.qty_breakdown).toLocaleString('en-IN')} pcs)`)
      return
    }
    byId.delete(ns.id!)
    if (num(ps.unit_price) !== num(ns.unit_price)) out.push(`${name} unit price: ${v(ps.unit_price)} → ${v(ns.unit_price)}`)
    const colors = new Set([...Object.keys(ps.qty_breakdown ?? {}), ...Object.keys(ns.qty_breakdown ?? {})])
    colors.forEach((c) => {
      const sizes = new Set([...Object.keys(ps.qty_breakdown?.[c] ?? {}), ...Object.keys(ns.qty_breakdown?.[c] ?? {})])
      sizes.forEach((sz) => {
        const a = Number(ps.qty_breakdown?.[c]?.[sz] ?? 0)
        const b = Number(ns.qty_breakdown?.[c]?.[sz] ?? 0)
        if (a !== b) out.push(`${name} ${c} / ${sz}: ${a.toLocaleString('en-IN')} → ${b.toLocaleString('en-IN')}`)
      })
    })
    for (const [k, label] of [
      ['description', 'description'],
      ['season', 'season'],
      ['collection', 'collection'],
      ['fabric_type', 'fabric'],
      ['product_category', 'category'],
      ['buyer_style_no', 'buyer style no.'],
    ] as const) {
      if (v(ps[k]) !== v(ns[k])) out.push(`${name} ${label}: ${v(ps[k])} → ${v(ns[k])}`)
    }
  })
  byId.forEach((ps) => out.push(`Style removed: ${ps.style_no ?? ''} ${ps.description ?? ''}`.trim()))

  const pt = prevStyles.reduce((t, s) => t + matrixTotal(s.qty_breakdown), 0)
  const nt = nextStyles.reduce((t, s) => t + matrixTotal(s.qty_breakdown), 0)
  if (pt !== nt) out.unshift(`Total quantity: ${pt.toLocaleString('en-IN')} → ${nt.toLocaleString('en-IN')} pcs`)

  const sig = (s: Snapshot) => JSON.stringify((s.shipments ?? []).map((x) => [x.ex_factory_date ?? null, num(x.qty), x.shipment_mode ?? null, x.destination ?? null]))
  if (sig(prev) !== sig(next)) out.push(`Shipment plan changed (${(prev.shipments ?? []).length} → ${(next.shipments ?? []).length} shipments)`)

  if (v(po.merchandiser_id) !== v(no.merchandiser_id)) out.push('Merchandiser changed')
  return out.length ? out : ['No changes']
}
