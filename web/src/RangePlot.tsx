import { points, signed } from './format'
import { useTween, useWidth } from './hooks'
import type { Estimate } from './types'

export interface Scale { lo: number; hi: number }
export const scaleFor = (xs: (Estimate | null)[], floor: number): Scale => {
  const all = xs.filter((e) => e !== null)
  const lo = Math.min(-floor - 0.05, ...all.map((e) => e.low)) - 0.02
  const hi = Math.max(0.05, ...all.map((e) => e.high)) + 0.02
  return { lo, hi }
}
export const at = (s: Scale, v: number, w: number, pad = 0) => pad + ((v - s.lo) / (s.hi - s.lo)) * (w - 2 * pad)

/** One estimate against the limit. Left of the line is more loss than the visitor accepts. */
export function RangePlot({ e, floor, scale, color = 'var(--ink)', h = 30 }: { e: Estimate | null; floor: number; scale: Scale; color?: string; h?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const [lo = 0, mid = 0, hi = 0, line = 0] = useTween(e ? [e.low, e.mean, e.high, -floor] : [0, 0, 0, -floor], 360)
  const x = (v: number) => at(scale, v, w, 6)
  return (
    <div className="range" ref={ref} role="img" aria-label={e ? `Estimate ${signed(e.mean)} points, range ${signed(e.low)} to ${signed(e.high)}, limit ${signed(-floor)}` : `No estimate. Limit ${signed(-floor)} points`}>
      {w > 0 && (
        <svg width={w} height={h} aria-hidden="true">
          <rect x="0" width={Math.max(x(line), 0)} height={h} fill="var(--past)" />
          <line x1={x(0)} x2={x(0)} y1="0" y2={h} stroke="var(--line)" />
          <line x1={x(line)} x2={x(line)} y1="0" y2={h} stroke="var(--ink)" strokeWidth="1.5" />
          {e && <><line x1={x(lo)} x2={x(hi)} y1={h / 2} y2={h / 2} stroke={color} strokeWidth="6" strokeLinecap="round" opacity=".38" /><circle cx={x(mid)} cy={h / 2} r="5" fill={color} stroke="#fff" strokeWidth="2" /></>}
          {!e && <text x={x(line) - 10} y={h / 2 + 4} className="axis" textAnchor="end">no usable estimate</text>}
        </svg>
      )}
    </div>
  )
}

export function RangeAxis({ scale, floor }: { scale: Scale; floor: number }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const x = (v: number) => at(scale, v, w, 6)
  return (
    <div className="range" ref={ref} aria-hidden="true">
      {w > 0 && <svg width={w} height="20"><text className="axis strong" x={Math.max(x(-floor), 62)} y="14" textAnchor="end">limit {points(floor)}</text>{x(0) - Math.max(x(-floor), 62) > 34 && <text className="axis" x={x(0)} y="14" textAnchor="middle">level</text>}{w - x(0) > 70 && <text className="axis" x={w - 4} y="14" textAnchor="end">better</text>}</svg>}
    </div>
  )
}
