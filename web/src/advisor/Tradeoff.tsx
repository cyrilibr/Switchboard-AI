import { useState } from 'react'
import { useWidth } from '../hooks'
import { Figure } from '../ui'
import { bench, headline, model, paid, per1000, setting, source, span, value } from './data'
import type { Row } from './types'

/** Result against cost inside one test. The filled points are the ones nothing cheaper beats. */
export function Tradeoff({ rows, benchmark, named, giveUp, title }: { rows: Row[]; benchmark: string; named: string[]; giveUp?: number; title: string }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const [hot, setHot] = useState<string | null>(null)
  const b = bench(benchmark), rating = b.unit === 'rating', unit = rating ? 'rating' : 'score out of 100'
  // A test that reports costs is drawn with those, in dollars for one piece of work. Otherwise it is the list price of 1,000 requests.
  const scale = b.cost ? 1 : 1000, money = b.cost ? paid : per1000, what = b.cost ? `cost of one ${b.cost} in this test` : 'list price of 1,000 requests'
  const priced = rows.filter((r): r is Row & { cost: number } => r.cost !== null && r.cost > 0)
  const h = 340, pad = { l: 46, r: 18, t: 16, b: 46 }
  const logs = priced.map((r) => Math.log10(r.cost * scale))
  const lo = Math.floor(Math.min(...logs) * 2) / 2 - 0.1, hi = Math.ceil(Math.max(...logs) * 2) / 2 + 0.1
  const scores = priced.map((r) => r.score), step = rating ? 100 : 0.2
  const low = rating ? Math.floor(Math.min(...scores) / 50) * 50 : Math.max(0, Math.floor(Math.min(...scores) * 10 - 0.5) / 10), high = rating ? Math.ceil((Math.max(...scores) + 10) / 50) * 50 : 1
  const x = (cost: number) => pad.l + ((Math.log10(cost * scale) - lo) / (hi - lo)) * (w - pad.l - pad.r)
  const y = (s: number) => pad.t + ((high - s) / (high - low)) * (h - pad.t - pad.b)
  const front = new Set(priced.filter((r) => !priced.some((o) => o !== r && o.cost <= r.cost && o.score >= r.score && (o.cost < r.cost || o.score > r.score))).map((r) => r.model))
  const ticksX = [0.001, 0.01, 0.1, 1, 10, 100, 1000].filter((t) => Math.log10(t) >= lo && Math.log10(t) <= hi)
  const ticksY = Array.from({ length: Math.floor((high - low) / step + 1e-6) + 1 }, (_, i) => (rating ? Math.floor(high / step) : 1 / step) * step - i * step).filter((t) => t >= low - 1e-9)
  // How far below the best a model may be: points, or the rating distance at which it would lose that many more votes.
  const floor = giveUp === undefined || (rating && giveUp >= 0.5) ? null : Math.max(...scores) - (rating ? 400 * Math.log10((0.5 + giveUp) / (0.5 - giveUp)) : giveUp)
  const over = priced.find((r) => r.model === hot)
  const s = over && headline(over.model, benchmark)
  // Names go to the points in question, from the top down, and a name that would cover another is left to the table.
  const placed: { x: number; y: number }[] = []
  const labels = [...new Set(named)].flatMap((id) => {
    const r = priced.find((p) => p.model === id)
    if (!r || !w) return []
    const at = { x: x(r.cost), y: y(r.score) }
    if (placed.some((p) => Math.abs(p.y - at.y) < 17 && Math.abs(p.x - at.x) < 170)) at.y += 19
    if (placed.some((p) => Math.abs(p.y - at.y) < 17 && Math.abs(p.x - at.x) < 170)) return []
    placed.push(at)
    return [{ ...at, id, end: at.x > w * 0.62 }]
  })
  if (priced.length < 2) return null
  return (
    <Figure title={title} table={{ caption: `${b.name}: result and cost`, rows, columns: [
      { head: 'Model', cell: (r) => model(r.model).name }, { head: rating ? 'Rating' : 'Score out of 100', num: true, cell: (r) => value(r.score, b) },
      { head: '95% range', num: true, cell: (r) => span(headline(r.model, benchmark)!) }, { head: 'Setting measured', cell: (r) => setting(headline(r.model, benchmark)!.setting) },
      { head: b.cost ? `Cost of one ${b.cost}` : 'Price of 1,000 requests', num: true, cell: (r) => money(r.cost) }] }}
      note={`${rows.length} models with a result from ${source(b).name}. ${b.cost ? 'Costs are what the runs behind these scores cost, hidden thinking included.' : 'Prices use your request size and leave out hidden thinking, so the real gap between models can be larger.'} The cost axis is logarithmic.${rating ? ' Ratings come from votes: 100 points more means about 64 of 100 votes.' : ''}`}>
      <div className="plot" ref={ref} onMouseLeave={() => setHot(null)}>
        {w > 0 && <svg width={w} height={h} role="img" aria-label={`${title} ${rows.length} models. The same numbers are in the table.`}
          onMouseMove={(e) => { const box = e.currentTarget.getBoundingClientRect(), px = e.clientX - box.left, py = e.clientY - box.top; const near = priced.map((r) => ({ r, d: Math.hypot(x(r.cost) - px, y(r.score) - py) })).sort((a, c) => a.d - c.d)[0]; setHot(near && near.d < 28 ? near.r.model : null) }}>
          {floor !== null && floor > low && <><rect x={pad.l} width={w - pad.l - pad.r} y={y(high)} height={Math.max(y(floor) - y(high), 0)} fill="var(--switch)" opacity=".07" /><text className="axis" x={w - pad.r - 6} y={y(floor) + 15} textAnchor="end">below: more than you would give up</text></>}
          {ticksY.map((t) => <g key={t}><line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke="var(--grid)" /><text className="axis" x={pad.l - 8} y={y(t) + 4} textAnchor="end">{Math.round(rating ? t : t * 100)}</text></g>)}
          {ticksX.map((t) => <g key={t}><line x1={x(t / scale)} x2={x(t / scale)} y1={pad.t} y2={h - pad.b} stroke="var(--grid)" /><text className="axis" x={x(t / scale)} y={h - pad.b + 18} textAnchor="middle">${t}</text></g>)}
          <text className="axis strong" x={w - pad.r} y={h - 6} textAnchor="end">{what}</text><text className="axis strong" x={pad.l + 8} y={12}>{unit}</text>
          {[...priced].sort((a, c) => Number(front.has(a.model)) - Number(front.has(c.model))).map((r) => <circle key={r.model} cx={x(r.cost)} cy={y(r.score)} r={front.has(r.model) ? 6 : 4.5} fill={front.has(r.model) ? 'var(--switch)' : '#9fb0a6'} stroke="#fff" strokeWidth="2" />)}
          {over && <circle cx={x(over.cost)} cy={y(over.score)} r="9" fill="none" stroke="var(--ink)" strokeWidth="1.5" />}
          {labels.map((l) => <text key={l.id} className="axis strong" x={l.x + (l.end ? -11 : 11)} y={l.y + 4} textAnchor={l.end ? 'end' : 'start'} stroke="#fff" strokeWidth="3.5" paintOrder="stroke">{model(l.id).name}</text>)}
        </svg>}
        {over && s && <div className="tip" style={{ left: Math.min(Math.max(x(over.cost), 110), w - 110), top: y(over.score) > 130 ? y(over.score) - 106 : y(over.score) + 16 }}><b>{model(over.model).name}</b><span>{rating ? 'Rating' : 'Score'}<em>{value(over.score, b)}</em></span><span>Range<em>{span(s)}</em></span><span>{b.cost ? `One ${b.cost}` : '1,000 requests'}<em>{money(over.cost)}</em></span></div>}
        <ul className="legend"><li><svg width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="5.5" fill="var(--switch)" /></svg>Nothing cheaper does as well</li><li><svg width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="4.5" fill="#9fb0a6" /></svg>Another model is cheaper and at least as good here</li></ul>
      </div>
    </Figure>
  )
}
