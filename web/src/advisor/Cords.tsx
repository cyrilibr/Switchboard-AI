import { useTween, useWidth } from '../hooks'

export interface Cord { task: string; label: string; to: string; name: string; sub: string; loose: boolean }

/** The answer as a switchboard: one cord per task, plugged into the model to start with. Tasks that share a model share its socket. */
export function Cords({ cords }: { cords: Cord[] }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const ends = [...new Map(cords.map((c) => [c.to, c])).values()]
  const row = 74, h = Math.max(cords.length, ends.length, 2) * row + 20
  const left = Math.min(150, w * 0.32), right = Math.min(230, w * 0.44)
  const x1 = left + 12, x2 = w - right - 14
  const y1 = (i: number) => 10 + (h - 20) * ((i + 0.5) / cords.length)
  const y2 = (to: string) => 10 + (h - 20) * ((ends.findIndex((e) => e.to === to) + 0.5) / ends.length)
  const now = useTween(cords.flatMap((c, i) => [y1(i), y2(c.to)]), 520)
  return (
    <div ref={ref}><div className="patch" style={{ height: h }}>
      {w > 0 && <svg width={w} height={h} aria-hidden="true">
        <defs>
          <pattern id="holes2" width="29" height="29" patternUnits="userSpaceOnUse"><circle cx="14.5" cy="14.5" r="3.1" fill="#0b271f" /><path d="M11.6 15.6a3.1 3.1 0 0 0 5.8 0" fill="none" stroke="#2c5a4b" strokeWidth=".8" /></pattern>
          <linearGradient id="brass2" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#f0d89f" /><stop offset=".45" stopColor="#c9a35b" /><stop offset="1" stopColor="#7d5f2a" /></linearGradient>
        </defs>
        <rect x={x1 + 22} width={Math.max(x2 - x1 - 44, 0)} height={h} fill="url(#holes2)" opacity=".5" />
        {cords.map((c, i) => <circle key={c.task} cx={x1} cy={now[i * 2]} r="8" fill="#0a241c" stroke="url(#brass2)" strokeWidth="3.5" />)}
        {ends.map((e) => <circle key={e.to} cx={x2} cy={y2(e.to)} r="8" fill="#0a241c" stroke="url(#brass2)" strokeWidth="3.5" />)}
        {cords.map((c, i) => {
          const [a, b] = [now[i * 2]!, now[i * 2 + 1]!], span = x2 - x1
          const d = `M${x1} ${a}C${x1 + span * 0.42} ${a + 34} ${x2 - span * 0.42} ${b + 34} ${x2 - 12} ${b}`
          return (
            <g key={c.task} className="cord">
              <path d={d} transform="translate(0 6)" stroke="#041610" strokeOpacity=".42" strokeWidth="9" />
              <path className="body" pathLength={1} d={d} stroke={c.loose ? 'var(--cord-open)' : 'var(--cord-switch)'} strokeWidth="8" />
              <path d={d} stroke="#fff" strokeOpacity=".3" strokeWidth="4" strokeDasharray="2.5 4.5" />
              <rect x={x2 - 24} y={b - 6} width="18" height="12" rx="3" fill="url(#brass2)" />
            </g>
          )
        })}
      </svg>}
      <ul className="from" style={{ width: left }}>{cords.map((c, i) => <li key={c.task} style={{ top: y1(i) }}><a href={`#stage-${c.task}`} onClick={(e) => { e.preventDefault(); document.getElementById(`stage-${c.task}`)?.scrollIntoView() }}>{c.label}</a></li>)}</ul>
      <ul className="to" style={{ width: right }}>{ends.map((e) => <li key={e.to} style={{ top: y2(e.to) }}><b>{e.name}</b><small>{e.sub}</small></li>)}</ul>
    </div></div>
  )
}
