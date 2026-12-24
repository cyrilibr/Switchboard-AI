import { useState } from 'react'
import { WORD, int, pct } from './format'
import { useTween, useWidth } from './hooks'
import { Mark } from './ui'
import type { VerdictName } from './types'

export interface Line { task: string; verdict: VerdictName; share: number }
const ROW = 66
const GAP = 25
const CORD: Record<VerdictName, string> = { switch: 'var(--cord-switch)', keep: 'var(--cord-keep)', insufficient: 'var(--cord-open)' }
const ORDER: VerdictName[] = ['switch', 'insufficient', 'keep']

/** Used when the cords would cross the labels or leave the board: the same three groups as lists. */
function Groups({ lines, link }: { lines: Line[]; link: (task: string) => string }) {
  const item = (l: Line) => <li key={l.task}><a href={link(l.task)}>{l.task}</a><small>{pct(l.share)}</small></li>
  return (
    <div className="groups">
      {ORDER.map((v) => {
        const of = lines.filter((l) => l.verdict === v).sort((a, b) => b.share - a.share)
        return (
          <section key={v} aria-label={`${WORD[v]}, ${of.length} tasks`}>
            <h3><Mark v={v} />{WORD[v]}<b>{int(of.length)}</b></h3>
            {of.length > 0 && <ul>{of.slice(0, 4).map(item)}</ul>}
            {of.length > 4 && <details><summary>{int(of.length - 4)} more</summary><ul>{of.slice(4).map(item)}</ul></details>}
          </section>
        )
      })}
    </div>
  )
}

/** An operator's board. Each task is a cord: thicker means more traffic, and the plug sits where that traffic should go. */
export function Board({ lines, current, next, link }: { lines: Line[]; current: string; next: string; link: (task: string) => string }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const [hot, setHot] = useState<string | null>(null)
  const small = w < 520
  const left = small ? 112 : Math.min(190, w * 0.27)
  const right = small ? 104 : Math.min(196, w * 0.29)
  const h = Math.max(lines.length * ROW + 40, w < 520 ? 360 : 430)
  const zone: Record<VerdictName, number> = { switch: h * 0.17, insufficient: h * 0.5, keep: h * 0.83 }
  const x1 = left + 14
  const x2 = w - right - 16
  const ends = lines.map((l, i) => {
    const group = lines.filter((o) => o.verdict === l.verdict)
    const loose = l.verdict === 'insufficient'
    return { y1: 20 + (h - 40) * ((i + 0.5) / lines.length), x: x2 - (loose ? 30 + group.indexOf(l) * GAP : 0), y: zone[l.verdict] + (loose ? 14 : (group.indexOf(l) - (group.length - 1) / 2) * GAP), loose: loose ? 1 : 0, wide: Math.min(5 + l.share * 22, 15) }
  })
  const now = useTween(ends.flatMap((e) => [e.y1, e.x, e.y, e.loose, e.wide]), 700)
  const most = Math.max(...ORDER.map((v) => lines.filter((l) => l.verdict === v).length))
  const loose = lines.filter((l) => l.verdict === 'insufficient').length
  // Plugs in one zone must stay inside it, and hanging plugs must stay clear of the sockets on the left.
  const fits = most * GAP <= h * 0.33 && 30 + Math.max(loose - 1, 0) * GAP + 22 <= x2 - x1 && lines.length <= 10
  const say = ORDER.map((v) => [v, lines.filter((l) => l.verdict === v).map((l) => l.task)] as const).filter(([, t]) => t.length).map(([v, t]) => `${WORD[v]}: ${t.join(', ')}`).join('. ')

  if (w > 0 && !fits) return <div className="boardbox" ref={ref}><Groups lines={lines} link={link} /></div>
  return (
    <div className="boardbox" ref={ref}><div className="board" style={{ height: h }}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label={`Switchboard. ${say}.`}>
          <defs>
            <pattern id="holes" width="29" height="29" patternUnits="userSpaceOnUse"><circle cx="14.5" cy="14.5" r="3.1" fill="#0b271f" /><path d="M11.6 15.6a3.1 3.1 0 0 0 5.8 0" fill="none" stroke="#2c5a4b" strokeWidth=".8" /></pattern>
            <linearGradient id="brass" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#f0d89f" /><stop offset=".45" stopColor="#c9a35b" /><stop offset="1" stopColor="#7d5f2a" /></linearGradient>
          </defs>
          <rect x={x1 + 26} width={Math.max(x2 - x1 - 52, 0)} height={h} fill="url(#holes)" opacity=".5" />
          {ends.map((_, i) => <circle key={i} cx={x1} cy={now[i * 5]} r="8" fill="#0a241c" stroke="url(#brass)" strokeWidth="3.5" />)}
          {ORDER.filter((v) => v !== 'insufficient').map((v) => {
            const n = Math.max(lines.filter((l) => l.verdict === v).length, 1)
            return Array.from({ length: n }, (_, i) => <circle key={`${v}${i}`} cx={x2} cy={zone[v] + (i - (n - 1) / 2) * GAP} r="8" fill="#0a241c" stroke="url(#brass)" strokeWidth="3.5" />)
          })}
          {lines.map((l, i) => {
            const [y1, x, y, loose, wide] = now.slice(i * 5, i * 5 + 5) as [number, number, number, number, number]
            const span = x - x1
            const sag = 26 + l.share * 40
            // A loose cord hangs from its plug, so it arrives from above and points down.
            const d = `M${x1} ${y1}C${x1 + span * 0.42} ${y1 + sag * (1 - loose)} ${x - span * 0.42 * (1 - loose)} ${y + sag * (1 - loose) - loose * 88} ${x - 13 * (1 - loose)} ${y - 13 * loose}`
            return (
              <g key={l.task} className={hot && hot !== l.task ? 'cord dim' : 'cord'}>
                <path d={d} transform="translate(0 6)" stroke="#041610" strokeOpacity=".42" strokeWidth={wide + 1} />
                <path className="body" pathLength={1} d={d} stroke={CORD[l.verdict]} strokeWidth={wide} />
                <path d={d} stroke="#fff" strokeOpacity=".3" strokeWidth={wide * 0.5} strokeDasharray="2.5 4.5" />
                <g transform={`translate(${x} ${y}) rotate(${loose * 90})`}><rect x="-17" y="-5.5" width="17" height="11" rx="2.5" fill="url(#brass)" /><rect x="0" y="-2.6" width={5 + loose * 9} height="5.2" rx="2.4" fill="url(#brass)" /></g>
              </g>
            )
          })}
        </svg>
      )}
      {w > 0 && (
        <>
          <ul className="jacks" style={{ width: left - 6 }}>
            {lines.map((l, i) => (
              <li key={l.task} style={{ top: ends[i]!.y1 }}>
                <button type="button" onClick={() => { location.hash = link(l.task) }} onPointerEnter={() => setHot(l.task)} onPointerLeave={() => setHot(null)} onFocus={() => setHot(l.task)} onBlur={() => setHot(null)} title={l.task} aria-label={`${l.task}, ${pct(l.share)} of requests, ${WORD[l.verdict]}. Explain this verdict`}>
                  <b>{l.task}</b><small>{pct(l.share)} of requests</small>
                </button>
              </li>
            ))}
          </ul>
          <ul className="zones" style={{ width: right - 8 }} aria-hidden="true">
            {ORDER.map((v) => <li key={v} style={{ top: zone[v] }}><b><Mark v={v} />{v === 'insufficient' ? 'Undecided' : WORD[v]}</b><small>{v === 'switch' ? next : v === 'keep' ? current : 'stays put for now'}</small></li>)}
          </ul>
        </>
      )}
    </div></div>
  )
}
