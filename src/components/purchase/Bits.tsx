import { useEffect, useMemo, useState } from 'react'
import { fetchItems, type Item } from '../../lib/inventory'

export function Pill({ list, value }: { list: readonly { value: string; label: string; cls: string }[]; value: string }) {
  const s = list.find((x) => x.value === value)
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${s?.cls ?? 'bg-linen-200'}`}>{s?.label ?? value}</span>
}

/** Item master se chuno (search ke saath) */
export function ItemSelect({ value, onChange, items, className = '' }: { value: string; onChange: (id: string, item: Item | undefined) => void; items: Item[]; className?: string }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value, items.find((i) => i.id === e.target.value))} className={`input-select w-full !py-1.5 text-sm ${className}`}>
      <option value="">Select item…</option>
      {items.map((i) => (
        <option key={i.id} value={i.id}>
          {i.name}
          {i.specification ? ` — ${i.specification}` : ''} ({i.uom})
        </option>
      ))}
    </select>
  )
}

export function useItems(activeOnly = true) {
  const [items, setItems] = useState<Item[]>([])
  const [tick, setTick] = useState(0)
  useEffect(() => {
    fetchItems(activeOnly)
      .then(setItems)
      .catch(() => setItems([]))
  }, [activeOnly, tick])
  return useMemo(() => ({ items, reload: () => setTick((t) => t + 1) }), [items])
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: [T, string][]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-linen-200">
      {tabs.map(([k, l]) => (
        <button key={k} onClick={() => onChange(k)} className={`relative shrink-0 px-3 py-2.5 text-sm font-medium ${value === k ? 'text-ink-800' : 'text-text-muted hover:text-ink-700'}`}>
          {l}
          {value === k && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-ink-600" />}
        </button>
      ))}
    </div>
  )
}

export function Th({ children, right }: { children?: React.ReactNode; right?: boolean }) {
  return <th className={`px-3 py-3 text-xs font-medium tracking-wide text-text-muted uppercase ${right ? 'text-right' : 'text-left'}`}>{children}</th>
}

export function Empty({ text }: { text: string }) {
  return <p className="px-6 py-12 text-center text-sm text-text-muted">{text}</p>
}
