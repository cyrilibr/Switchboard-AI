import { useEffect, useRef, useState } from 'react'
import client from '#client'
import { WORD, big, gap, int, plural, points, signed, usd } from '../format'
import { useAsync, useTween, useWidth } from '../hooks'
import { Choice, Loading, Mark, NumberField, Slider, Table, Trouble, Verdict } from '../ui'
import type { CaseInfo, Outcome, Round, RoundSettings, VerdictName } from '../types'

const SAID: Record<Outcome, string> = { good_switch: 'Right to switch', harmful_switch: 'Harmful switch', good_keep: 'Right to keep', missed_saving: 'Missed a safe saving', avoided_harm: 'Held back, and avoided harm', held_back: 'Held back from a safe saving' }
/** The research loss: a harmful switch costs 1, a safe saving left behind costs 0.25. */
const LOSS: Record<Outcome, number> = { good_switch: 0, good_keep: 0, avoided_harm: 0, harmful_switch: 1, missed_saving: 0.25, held_back: 0.25 }
const WHO = [['you', 'You'], ['pooled', 'Partial pooling'], ['plain', 'Plain rule']] as const

export function Challenge() {
  const cases = useAsync(() => client.cases(), 'cases')
  const [done, setDone] = useState<Round[]>([])
  const [pick, setPick] = useState(0)
  const [round, setRound] = useState<Round | null>(null)
  const top = useRef<HTMLHeadingElement>(null)
  useEffect(() => { top.current?.focus({ preventScroll: true }); scrollTo({ top: 0 }) }, [round?.id, round?.committed, pick])
  if (!cases.data) return <div className="wrap page"><h1>Blind migration challenge</h1>{cases.error ? <Trouble error={cases.error} retry={cases.retry} /> : <Loading what="the cases" />}</div>
  const c = cases.data[pick]
  if (!c) return <Tally rounds={done} onAgain={() => { setDone([]); setPick(0); setRound(null) }} />
  return (
    <div className="challenge">
      <div className="wrap">
        <header className="chead"><p>Case {pick + 1} of {cases.data.length}</p><ol aria-hidden="true">{cases.data.map((x, i) => <li key={x.id} className={i < pick ? 'past' : i === pick ? 'now' : ''} />)}</ol></header>
        {!round || round.case.id !== c.id ? <Setup c={c} first={pick === 0} heading={top} onStart={setRound} />
          : <Play round={round} heading={top} set={(r) => { setRound(r); if (r.committed) setDone((d) => [...d, r]) }} onNext={() => setPick(pick + 1)} last={pick === cases.data!.length - 1} />}
      </div>
    </div>
  )
}

const same = (c: CaseInfo) => `${Math.round((1 - c.cost_new / c.cost_now) * 100)}% cheaper`

function Setup({ c, first, heading, onStart }: { c: CaseInfo; first: boolean; heading: React.RefObject<HTMLHeadingElement | null>; onStart: (r: Round) => void }) {
  const [s, setS] = useState<RoundSettings>({ tolerance: 0.05, monthly_requests: 100_000, budget: 256 })
  const [state, setState] = useState<'idle' | 'busy' | Error>('idle')
  const start = () => { setState('busy'); client.start(c.id, s).then(onStart, setState) }
  return (
    <>
    <div className="setupcase">
      <div>
        <h1 ref={heading} tabIndex={-1}>{c.task}</h1>
        <p className="lede">{c.about} Someone proposes a replacement model that is {same(c)}. You do not know its name, or whether it is good enough.</p>
        <dl className="facts"><div><dt>Current model</dt><dd>{usd(c.cost_now, 4)} a request</dd></div><div><dt>Candidate</dt><dd>{usd(c.cost_new, 4)} a request</dd></div><div><dt>One graded answer</dt><dd>{usd(c.label_price, 2)}</dd></div></dl>
        {first && <p>Buy graded answers, watch the decision range narrow, then commit. Looking after every batch makes the range seem surer than it is. Only then will you see the truth, and what our two rules would have done with the same evidence.</p>}
        <p className="fine">Every case is invented. The true gap was set by hand and the answers were drawn at random from it.{client.demo ? ' In this offline file the answers sit inside the page, so a determined reader could look them up.' : ' The truth stays on the server until you commit.'}</p>
      </div>
      <div className="terms">
        <Slider label="Most quality you would give up" min={0.01} max={0.15} step={0.01} value={s.tolerance} format={points} onChange={(v) => setS({ ...s, tolerance: v })} />
        <NumberField label="Requests per month" value={s.monthly_requests} min={100} max={1e9} onChange={(v) => v !== null && setS({ ...s, monthly_requests: v })} />
        <Choice label="Most answers you can buy" value={s.budget} options={([64, 128, 256, 512] as const).map((n) => ({ value: n, label: String(n) }))} onChange={(v) => setS({ ...s, budget: v })} />
        <button type="button" className="bright" disabled={state === 'busy'} onClick={start}>Start this case</button>
        {state instanceof Error && <Trouble error={state} retry={start} />}
      </div>
    </div>
    <Funnel r={{ spent: 0, settings: s, trail: [], committed: false }} />
    </>
  )
}

function Play({ round: r, set, heading, onNext, last }: { round: Round; set: (r: Round) => void; heading: React.RefObject<HTMLHeadingElement | null>; onNext: () => void; last: boolean }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const act = (p: Promise<Round>) => { setBusy(true); setError(null); p.then(set, setError).finally(() => setBusy(false)) }
  const now = r.trail.at(-1)
  return (
    <div className="play">
      <h1 ref={heading} tabIndex={-1}>{r.committed ? (r.safe ? 'The candidate was good enough' : 'The candidate was not good enough') : r.case.task}</h1>
      <p className="lede" role="status">
        {r.committed ? `In truth it is ${gap(r.true_gap!)}, and your limit was ${points(r.settings.tolerance)} worse. You chose ${WORD[r.choice!].toLowerCase()} after ${plural(r.spent, 'answer')}.`
          : now ? `After ${r.spent} answers the candidate looks ${gap(now.mean)}. The decision range runs from ${gap(now.low)} to ${gap(now.high)}.` : `Nothing is known yet. The first 16 answers draw a first estimate and its range. You can buy up to ${r.settings.budget}.`}
      </p>
      <Funnel r={r} />
      {!r.committed && (
        <div className="moves">
          <fieldset disabled={busy}><legend>Buy graded answers <small>{int(r.remaining)} left, {usd(r.case.label_price, 2)} each</small></legend>
            <div className="actions">{[16, 32, 64, 128, 256].filter((n) => n <= Math.max(r.settings.budget / 2, 16)).map((n) => <button key={n} type="button" className="ghost" disabled={n > r.remaining} onClick={() => act(client.probe(r.id, n))}>{n} more</button>)}</div>
          </fieldset>
          <fieldset disabled={busy}><legend>Commit <small>this is final</small></legend>
            <div className="actions commit">{(['switch', 'insufficient', 'keep'] as VerdictName[]).map((v) => <button key={v} type="button" className={`pick ${v}`} onClick={() => act(client.commit(r.id, v))}><Mark v={v} size={16} />{v === 'insufficient' ? 'Ask for more evidence' : WORD[v]}</button>)}</div>
          </fieldset>
        </div>
      )}
      {error && <Trouble error={error} />}
      <Answers r={r} />
      {r.committed && <Reveal r={r} onNext={onNext} last={last} />}
    </div>
  )
}

/** The decision range narrowing as answers are bought. The truth and the pooled range appear only after committing. */
function Funnel({ r }: { r: Pick<Round, 'spent' | 'settings' | 'trail' | 'committed'> & Partial<Round> }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const h = w < 520 ? 250 : 320
  const L = 48, R = 16, T = 16, B = 34
  const top = 0.15, low = -0.25
  const [shown = 0] = useTween([r.spent], 800)
  const [open = 0] = useTween([r.committed ? 1 : 0], 900)
  const px = (n: number) => L + (n / r.settings.budget) * (w - L - R)
  const py = (v: number) => T + ((top - Math.max(low, Math.min(top, v))) / (top - low)) * (h - T - B)
  const trail = r.trail.filter((t) => t.n <= Math.max(shown, 16))
  const band = (xs: { n: number; low: number; high: number }[]) => (xs.length ? `M${xs.map((t) => `${px(t.n)},${py(t.high)}`).join('L')}L${[...xs].reverse().map((t) => `${px(t.n)},${py(t.low)}`).join('L')}Z` : '')
  const pool = r.rule_trail?.map((t) => ({ n: t.n, ...t.pooled }))
  const lim = py(-r.settings.tolerance)
  const end = trail.at(-1)
  return (
    <figure className="funnel">
      <div ref={ref} style={{ height: h }}>
        {w > 0 && (
          <svg width={w} height={h} role="img" aria-label={end ? `Decision range after ${r.spent} answers: ${signed(end.low)} to ${signed(end.high)} points. Limit ${signed(-r.settings.tolerance)}.` : 'No answers yet'}>
            <rect x={L} y={lim} width={w - L - R} height={h - B - lim} fill="#0b271f" opacity=".6" />
            {[0.1, 0, -0.1, -0.2].map((v) => <g key={v}><line x1={L} x2={w - R} y1={py(v)} y2={py(v)} stroke="#2c5a4b" /><text className="axis" x={L - 8} y={py(v) + 4} textAnchor="end">{signed(v, 0)}</text></g>)}
            {[0, 0.25, 0.5, 0.75, 1].map((f) => <text key={f} className="axis" x={px(f * r.settings.budget)} y={h - 10} textAnchor={f === 1 ? 'end' : 'middle'}>{f * r.settings.budget}</text>)}
            <path d={band(trail)} fill="var(--cord-open)" opacity=".28" />
            <polyline points={trail.map((t) => `${px(t.n)},${py(t.mean)}`).join(' ')} fill="none" stroke="var(--cord-open)" strokeWidth="2.5" strokeLinejoin="round" />
            {pool && <g opacity={open}><path d={band(pool)} fill="none" stroke="#8fc0ee" strokeWidth="1.5" strokeDasharray="4 4" /><polyline points={pool.map((t) => `${px(t.n)},${py(t.mean)}`).join(' ')} fill="none" stroke="#8fc0ee" strokeWidth="2.5" /></g>}
            {end && <><line x1={px(end.n)} x2={px(end.n)} y1={py(end.low)} y2={py(end.high)} stroke="var(--cord-open)" strokeWidth="7" strokeLinecap="round" opacity=".7" /><circle cx={px(end.n)} cy={py(end.mean)} r="6" fill="#fff" /></>}
            <line x1={L} x2={w - R} y1={lim} y2={lim} stroke="#fff" strokeWidth="2" />
            <text className="axis bright" x={w - R - 8} y={h - B - 9} textAnchor="end">more loss than you accept</text>
            {r.committed && <g><line x1={L} x2={L + (w - L - R) * open} y1={py(r.true_gap!)} y2={py(r.true_gap!)} stroke={r.safe ? 'var(--cord-switch)' : 'var(--cord-keep)'} strokeWidth="4" /><text className="axis bright" opacity={open} x={L + 8} y={py(r.true_gap!) + (r.safe ? -9 : 19)}>true gap {signed(r.true_gap!)}</text></g>}
          </svg>
        )}
      </div>
      <figcaption>Points better or worse than the current model, by answers bought. {r.committed ? 'Amber is what you saw. Blue is partial pooling on the same answers.' : r.spent ? 'The amber band is the decision range from your answers alone.' : 'Your evidence will appear here. The white line is your limit.'}</figcaption>
    </figure>
  )
}

function Answers({ r }: { r: Round }) {
  if (!r.spent) return null
  return (
    <div className="answers">
      <p><b>{r.better}</b> better, <b>{r.same}</b> the same, <b>{r.worse}</b> worse</p>
      <div aria-hidden="true">{[...r.answers].map((a, i) => <i key={i} className={a === '+' ? 'up' : a === '-' ? 'down' : ''} style={{ animationDelay: `${(i % 64) * 6}ms` }} />)}</div>
    </div>
  )
}

function Reveal({ r, onNext, last }: { r: Round; onNext: () => void; last: boolean }) {
  const year = 12 * r.monthly_saving!
  return (
    <section aria-label="Result">
      <div className="calls">{WHO.map(([k, name]) => <div key={k} className={LOSS[r.outcomes![k]] === 0 ? 'ok' : LOSS[r.outcomes![k]] === 1 ? 'harm' : 'miss'}><h2>{name}</h2><Verdict v={r.calls![k]} /><p>{SAID[r.outcomes![k]]}</p></div>)}</div>
      <dl className="facts"><div><dt>Saving if you switch</dt><dd>{usd(year, 0)} a year</dd></div><div><dt>Extra wrong answers if you switch</dt><dd>{big(r.extra_errors_per_month!)} a month</dd></div><div><dt>Your testing bill</dt><dd>{usd(r.testing_cost, 2)}</dd></div></dl>
      <p>{r.outcomes!.you === 'harmful_switch' ? `Your switch saves ${usd(year, 0)} a year and adds about ${big(12 * r.extra_errors_per_month!)} wrong answers. Your own limit says that is too many.` : r.outcomes!.you === 'good_switch' ? `Your switch saves ${usd(year, 0)} a year inside the limit you set. Testing cost ${usd(r.testing_cost, 0)}.` : r.safe ? `The switch was safe, so ${usd(year, 0)} a year stays on the table. More evidence might have shown it.` : 'Holding back was right. The saving would have cost more quality than you accept.'} One case proves little: with this much randomness, a careful choice can still turn out wrong.</p>
      <div className="actions"><button type="button" className="bright" onClick={onNext}>{last ? 'See your results' : 'Next case'}</button></div>
    </section>
  )
}

function Tally({ rounds, onAgain }: { rounds: Round[]; onAgain: () => void }) {
  const sum = (k: 'you' | 'plain' | 'pooled') => { const o = rounds.map((r) => r.outcomes![k]); return { harm: o.filter((x) => x === 'harmful_switch').length, miss: o.filter((x) => x === 'missed_saving' || x === 'held_back').length, good: o.filter((x) => x === 'good_switch').length, loss: o.reduce((a, x) => a + LOSS[x], 0) / Math.max(rounds.length, 1) } }
  const rows = WHO.map(([k, name]) => ({ name, ...sum(k) }))
  return (
    <div className="challenge"><div className="wrap play">
      <h1>{rounds.length ? `You decided ${plural(rounds.length, 'case')}` : 'No cases played yet'}</h1>
      <p className="lede">A harmful switch costs 1 and a safe saving left behind costs 0.25, the same weights as in our research. Lower is better.</p>
      <Table caption="Your results beside the two rules" hideCaption rows={rows} columns={[{ head: 'Decided by', cell: (x) => x.name }, { head: 'Decision loss', num: true, cell: (x) => x.loss.toFixed(2) }, { head: 'Good switches', num: true, cell: (x) => x.good }, { head: 'Harmful switches', num: true, cell: (x) => x.harm }, { head: 'Safe savings missed', num: true, cell: (x) => x.miss }]} />
      <Table caption="Each case" rows={rounds} columns={[{ head: 'Case', cell: (r) => r.case.task }, { head: 'True gap', num: true, cell: (r) => signed(r.true_gap!) }, { head: 'Answers', num: true, cell: (r) => r.spent }, ...WHO.map(([k, name]) => ({ head: name, cell: (r: Round) => <Verdict v={r.calls![k]} /> }))]} />
      <p>Both rules used the answers you bought, so they depend on your budget. Eight invented cases cannot rank anyone. The measured comparison is in <a href="#/research">Research</a>.</p>
      <div className="actions"><button type="button" className="bright" onClick={onAgain}>Play again</button></div>
    </div></div>
  )
}
