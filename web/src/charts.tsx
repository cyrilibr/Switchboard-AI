import { useState } from 'react'
import { useWidth } from './hooks'

/** Round tick values that cover the range. */
function ticksFor(lo: number, hi: number): number[] {
  const raw = (hi - lo || 1) / 4
  const unit = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].find((m) => m * unit >= raw)! * unit
  const first = Math.floor(lo / step + 1e-9)
  return Array.from({ length: Math.ceil(hi / step - 1e-9) - first + 1 }, (_, i) => (first + i) * step)
}

export interface Series { label: string; color: string; dash?: boolean; points: [number, number][] }

/** Lines over evenly spaced steps, with a crosshair that reads every series at once. */
export function Lines({ series, x, y, label, h = 250, max, min = 0, xName, mark }: { series: Series[]; x: (v: number) => string; y: (v: number) => string; label: string; h?: number; max?: number; min?: number; xName: string; mark?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const [hit, setHit] = useState<number | null>(null)
  const xs = [...new Set(series.flatMap((s) => s.points.map((p) => p[0])))].sort((a, b) => a - b)
  const all = series.flatMap((s) => s.points.map((p) => p[1]))
  const ticks = ticksFor(Math.min(min, ...all), max ?? Math.max(...all))
  const low = ticks[0]!, top = ticks.at(-1)!
  const L = 54, R = 14, T = 12, B = 40
  const px = (v: number) => L + (xs.indexOf(v) / Math.max(xs.length - 1, 1)) * (w - L - R)
  const py = (v: number) => T + (1 - (v - low) / (top - low || 1)) * (h - T - B)
  const every = Math.ceil((xs.length * 46) / Math.max(w - L - R, 1))
  return (
    <div className="plot" ref={ref} style={{ minHeight: h }}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label={label} onPointerLeave={() => setHit(null)}
          onPointerMove={(e) => { const i = Math.round(((e.nativeEvent.offsetX - L) / (w - L - R)) * (xs.length - 1)); setHit(xs[Math.min(Math.max(i, 0), xs.length - 1)] ?? null) }}>
          {ticks.map((t) => <g key={t}><line x1={L} x2={w - R} y1={py(t)} y2={py(t)} stroke="var(--grid)" /><text className="axis" x={L - 8} y={py(t) + 4} textAnchor="end">{y(t)}</text></g>)}
          {low < 0 && <line x1={L} x2={w - R} y1={py(0)} y2={py(0)} stroke="var(--ink-2)" />}
          {xs.map((v, i) => i % every === 0 && <text key={v} className="axis" x={px(v)} y={h - B + 18} textAnchor="middle">{x(v)}</text>)}
          <text className="axis" x={L + (w - L - R) / 2} y={h - 4} textAnchor="middle">{xName}</text>
          {mark !== undefined && xs.includes(mark) && <line x1={px(mark)} x2={px(mark)} y1={T} y2={h - B} stroke="var(--line)" strokeDasharray="3 4" />}
          {hit !== null && <line x1={px(hit)} x2={px(hit)} y1={T} y2={h - B} stroke="var(--ink-2)" />}
          {series.map((s) => <polyline key={s.label} points={s.points.map(([a, b]) => `${px(a)},${py(b)}`).join(' ')} fill="none" stroke={s.color} strokeWidth="2.25" strokeLinejoin="round" strokeDasharray={s.dash ? '6 5' : undefined} />)}
          {hit !== null && series.map((s) => { const p = s.points.find((q) => q[0] === hit); return p && <circle key={s.label} cx={px(hit)} cy={py(p[1])} r="4.5" fill={s.color} stroke="#fff" strokeWidth="2" /> })}
        </svg>
      )}
      {hit !== null && <div className="tip" style={{ left: Math.min(Math.max(px(hit), 90), w - 90) }}><b>{x(hit)} {xName}</b>{series.map((s) => { const p = s.points.find((q) => q[0] === hit); return p && <span key={s.label}><i style={{ background: s.color }} />{s.label}<em>{y(p[1])}</em></span> })}</div>}
    </div>
  )
}

export interface Part { label: string; value: number; color: string; hatch?: boolean; pale?: boolean }
/** Parts of a whole, one row per case. Values are printed where they fit and always in the table. */
export function Stack({ rows, format, label }: { rows: { label: string; parts: Part[]; end?: string }[]; format: (v: number) => string; label: string }) {
  return (
    <div className="stack" role="img" aria-label={label}>
      {rows.map((r) => {
        const total = r.parts.reduce((a, p) => a + p.value, 0) || 1
        return (
          <div key={r.label} className="stackrow">
            <span>{r.label}</span>
            <div>{r.parts.filter((p) => p.value > 0).map((p) => <i key={p.label} title={`${p.label}: ${format(p.value)}`} className={p.hatch ? 'hatch' : p.pale ? 'pale' : undefined} style={{ flexGrow: p.value / total, background: p.color }}>{p.value / total > 0.11 && <em>{format(p.value)}</em>}</i>)}</div>
            {r.end !== undefined && <b>{r.end}</b>}
          </div>
        )
      })}
    </div>
  )
}

/** One length per row, starting at zero. */
export function Bars({ rows, format, max, label }: { rows: { label: string; sub?: string; value: number; color: string }[]; format: (v: number) => string; max?: number; label: string }) {
  const top = max ?? Math.max(...rows.map((r) => r.value))
  return (
    <div className="bars" role="img" aria-label={`${label}. ${rows.map((r) => `${r.label}: ${format(r.value)}`).join('. ')}`}>
      {rows.map((r) => <div key={r.label}><span>{r.label}{r.sub && <small>{r.sub}</small>}</span><div><i style={{ width: `${(r.value / (top || 1)) * 100}%`, background: r.color }} /><b>{format(r.value)}</b></div></div>)}
    </div>
  )
}
