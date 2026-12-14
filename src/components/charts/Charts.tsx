import { animate, motion } from 'framer-motion'
import { useEffect, useRef, useState, type ReactNode } from 'react'

/*
 * Small, dependency-free SVG charts for the dashboard.
 * Palette (validated on the linen surface): series-1 ink #3f4ca8, series-2 marigold #e09a2d, series-3 teal #14a37f.
 * Marigold is below 3:1 on the surface, so every chart that uses it carries a legend + tooltip (text never wears series colour).
 */
export const C = { s1: '#3f4ca8', s2: '#e09a2d', s3: '#14a37f', grid: '#e6e0d5', axis: '#6b6e82', good: '#0f8a5f', warn: '#c3801b', bad: '#c53030', track: '#ece7dd' }

export const inrShort = (n: number) => {
  const v = Math.abs(n)
  const s = v >= 1e7 ? `${(v / 1e7).toFixed(v >= 1e8 ? 0 : 1)} Cr` : v >= 1e5 ? `${(v / 1e5).toFixed(v >= 1e6 ? 0 : 1)} L` : v >= 1e3 ? `${(v / 1e3).toFixed(v >= 1e4 ? 0 : 1)}k` : `${Math.round(v)}`
  return (n < 0 ? '−' : '') + s
}
export const nfmt = (n: number) => Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })

/* ---------- animated number ---------- */
export function CountUp({ value, format = nfmt, className }: { value: number; format?: (n: number) => string; className?: string }) {
  const [v, setV] = useState(0)
  useEffect(() => {
    const c = animate(0, value || 0, { duration: 0.9, ease: [0.22, 1, 0.36, 1], onUpdate: setV })
    return () => c.stop()
  }, [value])
  return (
    <span className={`tabular-nums ${className ?? ''}`}>
      {format(v)}
    </span>
  )
}

/* ---------- tooltip ---------- */
function Tip({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  return (
    <div className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg bg-ink-900 px-2.5 py-1.5 text-xs whitespace-nowrap text-white shadow-lg" style={{ left: x, top: y - 8 }}>
      {children}
    </div>
  )
}
const Dot = ({ c }: { c: string }) => <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: c }} />

export function Legend({ items }: { items: { label: string; color: string; dash?: boolean }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center">
          {i.dash ? <span className="mr-1.5 inline-block h-0 w-4 border-t-2 border-dashed" style={{ borderColor: i.color }} /> : <Dot c={i.color} />}
          {i.label}
        </span>
      ))}
    </div>
  )
}

function niceMax(v: number) {
  if (v <= 0) return 1
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  const n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p
}

/* ---------- vertical bars (+ optional dashed target line, same unit) ---------- */
export function BarChart({
  data,
  height = 220,
  color = C.s1,
  format = nfmt,
  target,
  targetLabel = 'Target',
  valueLabel = 'Value',
}: {
  data: { label: string; value: number; target?: number }[]
  height?: number
  color?: string
  format?: (n: number) => string
  target?: boolean
  targetLabel?: string
  valueLabel?: string
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(600)
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const pad = { l: 44, r: 8, t: 12, b: 26 }
  const max = niceMax(Math.max(1, ...data.map((d) => Math.max(d.value, target ? d.target ?? 0 : 0))))
  const ih = height - pad.t - pad.b
  const iw = Math.max(10, w - pad.l - pad.r)
  const bw = iw / Math.max(1, data.length)
  const barW = Math.max(4, Math.min(28, bw * 0.55))
  const y = (v: number) => pad.t + ih - (v / max) * ih
  const ticks = [0, 0.5, 1].map((t) => t * max)
  const every = Math.ceil(data.length / Math.max(1, Math.floor(iw / 48)))
  return (
    <div ref={wrap} className="relative" onMouseLeave={() => setHover(null)}>
      <svg width={w} height={height} role="img" aria-label="Bar chart">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke={C.grid} strokeWidth={1} />
            <text x={pad.l - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" fontSize={11} fill={C.axis}>
              {format(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = pad.l + bw * i + bw / 2
          const h = Math.max(0, pad.t + ih - y(d.value))
          return (
            <g key={d.label + i} onMouseEnter={() => setHover(i)}>
              <rect x={pad.l + bw * i} y={pad.t} width={bw} height={ih} fill="transparent" />
              {hover === i && <rect x={pad.l + bw * i + 2} y={pad.t} width={bw - 4} height={ih} fill={C.track} opacity={0.6} rx={4} />}
              <motion.path
                initial={{ scaleY: 0 }}
                animate={{ scaleY: 1 }}
                transition={{ duration: 0.6, delay: i * 0.025, ease: [0.22, 1, 0.36, 1] }}
                style={{ originY: 1, transformBox: 'fill-box' }}
                d={roundedTop(cx - barW / 2, y(d.value), barW, h, Math.min(4, barW / 2, h))}
                fill={color}
              />
              {i % every === 0 && (
                <text x={cx} y={height - 8} textAnchor="middle" fontSize={11} fill={C.axis}>
                  {d.label}
                </text>
              )}
            </g>
          )
        })}
        {target &&
          segments(data.map((d, i) => ({ x: pad.l + bw * i + bw / 2, v: d.target ?? 0 }))).map((seg, si) =>
            seg.length === 1 ? (
              <line key={si} x1={seg[0].x - bw * 0.35} x2={seg[0].x + bw * 0.35} y1={y(seg[0].v)} y2={y(seg[0].v)} stroke={C.s2} strokeWidth={2} strokeDasharray="5 4" />
            ) : (
              <motion.polyline
                key={si}
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.9, delay: 0.3 }}
                points={seg.map((p) => `${p.x},${y(p.v)}`).join(' ')}
                fill="none"
                stroke={C.s2}
                strokeWidth={2}
                strokeDasharray="5 4"
                strokeLinejoin="round"
              />
            ),
          )}
      </svg>
      {hover != null && data[hover] && (
        <Tip x={pad.l + bw * hover + bw / 2} y={y(Math.max(data[hover].value, target ? data[hover].target ?? 0 : 0))}>
          <p className="font-semibold">{data[hover].label}</p>
          <p>
            <Dot c={color} />
            {valueLabel}: {format(data[hover].value)}
          </p>
          {target && (
            <p>
              <Dot c={C.s2} />
              {targetLabel}: {format(data[hover].target ?? 0)}
            </p>
          )}
        </Tip>
      )}
    </div>
  )
}

/** split a target line where target = 0 (holidays / no plan), so it doesn't dive to zero */
function segments(pts: { x: number; v: number }[]) {
  const out: { x: number; v: number }[][] = []
  let cur: { x: number; v: number }[] = []
  for (const p of pts) {
    if (p.v > 0) cur.push(p)
    else if (cur.length) {
      out.push(cur)
      cur = []
    }
  }
  if (cur.length) out.push(cur)
  return out
}

function roundedTop(x: number, y: number, w: number, h: number, r: number) {
  if (h <= 0) return ''
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`
}

/* ---------- two-series line chart with crosshair ---------- */
export function LineChart({
  data,
  series,
  height = 220,
  format = nfmt,
}: {
  data: { label: string; [k: string]: number | string }[]
  series: { key: string; label: string; color: string }[]
  height?: number
  format?: (n: number) => string
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(600)
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const pad = { l: 48, r: 12, t: 12, b: 26 }
  const max = niceMax(Math.max(1, ...data.flatMap((d) => series.map((s) => Number(d[s.key]) || 0))))
  const ih = height - pad.t - pad.b
  const iw = Math.max(10, w - pad.l - pad.r)
  const x = (i: number) => pad.l + (data.length <= 1 ? iw / 2 : (iw * i) / (data.length - 1))
  const y = (v: number) => pad.t + ih - (v / max) * ih
  return (
    <div
      ref={wrap}
      className="relative"
      onMouseMove={(e) => {
        const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect()
        const px = e.clientX - r.left
        const i = Math.round(((px - pad.l) / iw) * (data.length - 1))
        setHover(Math.max(0, Math.min(data.length - 1, i)))
      }}
      onMouseLeave={() => setHover(null)}
    >
      <svg width={w} height={height} role="img" aria-label="Line chart">
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={w - pad.r} y1={y(t * max)} y2={y(t * max)} stroke={C.grid} />
            <text x={pad.l - 8} y={y(t * max)} textAnchor="end" dominantBaseline="middle" fontSize={11} fill={C.axis}>
              {format(t * max)}
            </text>
          </g>
        ))}
        {data.map((d, i) => (
          <text key={i} x={x(i)} y={height - 8} textAnchor="middle" fontSize={11} fill={C.axis}>
            {d.label}
          </text>
        ))}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke={C.axis} strokeDasharray="3 3" opacity={0.6} />}
        {series.map((s, si) => (
          <g key={s.key}>
            <motion.polyline
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 1, delay: si * 0.15, ease: 'easeOut' }}
              points={data.map((d, i) => `${x(i)},${y(Number(d[s.key]) || 0)}`).join(' ')}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {data.map((d, i) => (
              <circle key={i} cx={x(i)} cy={y(Number(d[s.key]) || 0)} r={hover === i ? 5 : 4} fill={s.color} stroke="#faf8f4" strokeWidth={2} />
            ))}
          </g>
        ))}
      </svg>
      {hover != null && data[hover] && (
        <Tip x={x(hover)} y={y(Math.max(...series.map((s) => Number(data[hover][s.key]) || 0)))}>
          <p className="font-semibold">{data[hover].label}</p>
          {series.map((s) => (
            <p key={s.key}>
              <Dot c={s.color} />
              {s.label}: {format(Number(data[hover][s.key]) || 0)}
            </p>
          ))}
        </Tip>
      )}
    </div>
  )
}

/* ---------- ranked horizontal bars ---------- */
export function HBars({ rows, color = C.s1, format = nfmt, empty = 'No data yet' }: { rows: { label: string; value: number; sub?: string }[]; color?: string; format?: (n: number) => string; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  const [hover, setHover] = useState<number | null>(null)
  if (!rows.length || rows.every((r) => !r.value)) return <p className="py-6 text-center text-sm text-text-muted">{empty}</p>
  return (
    <ul className="space-y-2.5">
      {rows.map((r, i) => (
        <li key={r.label + i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} className="group">
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate text-text-strong" title={r.label}>
              {r.label}
            </span>
            <span className="shrink-0 font-semibold text-text-strong tabular-nums">
              {format(r.value)}
              {r.sub && <span className="ml-1 text-xs font-normal text-text-muted">{r.sub}</span>}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full" style={{ background: C.track }}>
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${(r.value / max) * 100}%` }}
             
              transition={{ duration: 0.7, delay: i * 0.05, ease: [0.22, 1, 0.36, 1] }}
              className="h-full rounded-full"
              style={{ background: color, opacity: hover == null || hover === i ? 1 : 0.55 }}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}

/* ---------- ring meter (single % value) ---------- */
export function Ring({ pct, size = 120, label, sub, tone }: { pct: number | null; size?: number; label?: string; sub?: string; tone?: 'good' | 'warn' | 'bad' }) {
  const r = size / 2 - 9
  const circ = 2 * Math.PI * r
  const v = Math.max(0, Math.min(100, pct ?? 0))
  const color = tone === 'bad' ? C.bad : tone === 'warn' ? C.warn : tone === 'good' ? C.good : C.s1
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={C.track} strokeWidth={9} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={9}
          strokeLinecap="round"
          strokeDasharray={circ}
          initial={{ strokeDashoffset: circ }}
          animate={{ strokeDashoffset: circ - (v / 100) * circ }}
         
          transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      <div className="absolute text-center">
        <p className="font-display text-2xl font-semibold text-ink-900">{pct == null ? '—' : <CountUp value={pct} format={(n) => `${Math.round(n)}%`} />}</p>
        {label && <p className="text-[11px] text-text-muted">{label}</p>}
        {sub && <p className="text-[10px] text-text-muted">{sub}</p>}
      </div>
    </div>
  )
}

/* ---------- 100% segmented bar with legend (e.g. order risk) ---------- */
export function SegmentBar({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((t, p) => t + p.value, 0)
  const [hover, setHover] = useState<number | null>(null)
  return (
    <div>
      <div className="flex h-3.5 w-full gap-[2px] overflow-hidden rounded-full" style={{ background: C.track }}>
        {total > 0 &&
          parts
            .filter((p) => p.value > 0)
            .map((p, i) => (
              <motion.div
                key={p.label}
                initial={{ width: 0 }}
                animate={{ width: `${(p.value / total) * 100}%` }}
               
                transition={{ duration: 0.7, delay: i * 0.08 }}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                className="h-full first:rounded-l-full last:rounded-r-full"
                style={{ background: p.color, opacity: hover == null || hover === i ? 1 : 0.6 }}
                title={`${p.label}: ${p.value}`}
              />
            ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {parts.map((p) => (
          <div key={p.label} className="rounded-lg bg-white px-2.5 py-2 ring-1 ring-linen-200">
            <p className="flex items-center text-[11px] text-text-muted">
              <Dot c={p.color} />
              {p.label}
            </p>
            <p className="mt-0.5 text-lg font-semibold text-text-strong tabular-nums">{p.value}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ---------- funnel / pipeline steps ---------- */
export function Pipeline({ steps, onClick }: { steps: { label: string; n: number; sub?: string }[]; onClick?: (i: number) => void }) {
  const max = Math.max(1, ...steps.map((s) => s.n))
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
      {steps.map((s, i) => (
        <button key={s.label} onClick={() => onClick?.(i)} className="group flex flex-col items-stretch text-left">
          <div className="relative h-24 overflow-hidden rounded-xl bg-white ring-1 ring-linen-200">
            <motion.div
              initial={{ height: 0 }}
              animate={{ height: `${Math.max(s.n ? 12 : 0, (s.n / max) * 100)}%` }}
             
              transition={{ duration: 0.7, delay: i * 0.06, ease: [0.22, 1, 0.36, 1] }}
              className="absolute inset-x-0 bottom-0 rounded-t-md bg-ink-100 group-hover:bg-ink-200"
            />
            <div className="relative flex h-full flex-col justify-between p-2.5">
              <span className="text-[11px] font-semibold text-ink-700">{String(i + 1).padStart(2, '0')}</span>
              <span className="font-display text-2xl font-semibold text-ink-900">
                <CountUp value={s.n} />
              </span>
            </div>
          </div>
          <p className="mt-1.5 truncate text-xs font-medium text-text-strong">{s.label}</p>
          {s.sub && <p className="truncate text-[11px] text-text-muted">{s.sub}</p>}
        </button>
      ))}
    </div>
  )
}

/* ---------- sparkline (tiny trend inside a KPI tile) ---------- */
export function Spark({ values, color = C.s1, w = 96, h = 28 }: { values: number[]; color?: string; w?: number; h?: number }) {
  if (values.length < 2) return null
  const max = Math.max(1, ...values)
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - 2 - (v / max) * (h - 4)}`).join(' ')
  return (
    <svg width={w} height={h} aria-hidden>
      <motion.polyline initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1 }} points={pts} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}
