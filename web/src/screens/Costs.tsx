import { useState } from 'react'
import { NEAR, advise, margin, points } from '../advisor/advise'
import { DATA, NO_NEEDS, bench, headline, model, outOf100, paid, task as taskOf, votes } from '../advisor/data'
import { evenOutput, monthly, payback } from '../advisor/costs'
import { useAdvisor } from '../advisor/state'
import type { Score } from '../advisor/types'
import { big, int, plural, usd } from '../format'
import { NumberField, Select, Slider, Stats, Table } from '../ui'

const dollars = (x: number | null) => (x === null ? 'Unknown' : usd(x, Math.abs(x) >= 100 ? 0 : 2))
/** The best and the cheapest pick for coding, whatever the current catalogue holds. */
function pair(): [string, string] {
  const picks = advise({ tasks: ['coding'], priority: 'quality', needs: NO_NEEDS, stack: { apps: [], models: [] }, give_up: null, tokens_in: 1500, tokens_out: 800, benchmarks: {} }, DATA).stages[0]!.picks.map((p) => p.model)
  return picks.length > 1 ? [picks[0]!, picks.at(-1)!] : [DATA.models[0]!.id, DATA.models[1]!.id]
}
/** The only public count of hidden thinking for most of these models. */
const wrote = (id: string) => { const s = headline(id, 'livebench-data'); return s?.tokens ? `In LiveBench it wrote ${int(s.tokens)} tokens, thinking included, for one question about a small table, at its highest effort.` : 'Billed as output. No public count was found for this model.' }

/** What the second model would lose or win against the first in one test. A wide margin is said, never used to play a gap down. */
function difference(a: Score, b: Score, one: string, two: string): string {
  const t = bench(a.benchmark), apart = points(Math.abs(a.score - b.score), t.unit), wide = margin(a, b, t), rating = t.unit === 'rating'
  const said = rating ? `${two} would get ${Math.round(votes(b.score, a.score))} of 100 votes against ${one}.` : `${one} scored ${outOf100(a.score)} and ${two} scored ${outOf100(b.score)}.`
  if (apart <= Math.min(wide, NEAR)) return `${said} That difference is within the margin of error.`
  const gap = rating ? '' : ` That is ${outOf100(apart)} points ${b.score < a.score ? 'lower' : 'higher'}.`
  return `${said}${gap}${apart <= wide ? ` The test is small: differences of up to ${outOf100(wide)} ${rating ? 'votes' : 'points'} can be chance, so it does not settle this.` : ''}`
}

/** What-if sums at list prices. Everything the visitor enters is an assumption, and the page says so. */
export function Costs() {
  const { ask } = useAdvisor()
  const [load, set] = useState({ tokens_in: ask.tokens_in, tokens_out: ask.tokens_out, requests: 10_000 })
  const [[now, next], choose] = useState(pair), [think, setThink] = useState({ now: 0, next: 0 })
  const [cases, setCases] = useState<number | null>(300), [grade, setGrade] = useState<number | null>(null), [plan, setPlan] = useState<number | null>(null)
  const [task, setTask] = useState('coding')
  const a = model(now), b = model(next), la = { ...load, thinking: think.now }, lb = { ...load, thinking: think.next }
  const ma = monthly(a, la), mb = monthly(b, lb), saving = ma === null || mb === null ? null : ma - mb
  const check = cases === null || grade === null ? null : cases * grade
  const months = payback(saving, check), even = evenOutput(a, b, la)
  const options = [...DATA.models].sort((x, y) => x.name.localeCompare(y.name)).map((m) => ({ value: m.id, label: m.name }))
  const lead = taskOf(task).lead!, sa = headline(now, lead), sb = headline(next, lead)
  const longer = (l: typeof la, x: number) => ({ ...l, tokens_out: l.tokens_out * x, thinking: l.thinking * x })
  const what = ([[0.5, 'Half as long'], [1, 'As entered'], [2, 'Twice as long'], [5, 'Five times as long']] as const).map(([x, name]) => ({ name, a: monthly(a, longer(la, x)), b: monthly(b, longer(lb, x)) }))
  const each = ma === null || load.requests === 0 ? null : ma / load.requests, eachB = mb === null || load.requests === 0 ? null : mb / load.requests
  return (
    <div className="wrap page">
      <h1>What would it cost?</h1>
      <p className="lede">Sums at list prices for developers who pay per use. Nothing here was measured on your account, and every number you enter is an assumption.</p>
      <section aria-labelledby="work"><h2 id="work">Your workload</h2>
        <div className="setup">
          <Select label="Model today" value={now} options={options} onChange={(id) => choose([id, next])} /><Select label="Model you consider" value={next} options={options} onChange={(id) => choose([now, id])} />
          <NumberField label="Requests a month" value={load.requests} max={1e10} onChange={(v) => v !== null && set({ ...load, requests: v })} />
          <NumberField label="Tokens you send per request" value={load.tokens_in} max={1e7} onChange={(v) => v !== null && set({ ...load, tokens_in: v })} />
          <NumberField label="Tokens you get back" value={load.tokens_out} max={1e6} onChange={(v) => v !== null && set({ ...load, tokens_out: v })} />
          <NumberField label={`Hidden thinking of ${a.name}`} after="tokens" value={think.now} max={1e6} onChange={(v) => v !== null && setThink({ ...think, now: v })} hint={wrote(now)} />
          <NumberField label={`Hidden thinking of ${b.name}`} after="tokens" value={think.next} max={1e6} onChange={(v) => v !== null && setThink({ ...think, next: v })} hint={wrote(next)} />
        </div>
        <p className="note">Thinking is billed as output, but you do not see it. It starts at 0 here, which is too low for most current models.</p>
      </section>
      <section aria-labelledby="month"><h2 id="month">{saving === null ? 'A price is unknown, so there is no answer' : saving > 0 ? `${b.name} costs ${dollars(saving)} less a month` : saving < 0 ? `${b.name} costs ${dollars(-saving)} more a month` : 'Both cost the same'}</h2>
        <Stats items={[{ label: `${a.name}, a month`, value: dollars(ma) }, { label: `${b.name}, a month`, value: dollars(mb) },
          { label: 'Break-even answer length', value: even === null ? 'None' : `${int(even)} tokens`, sub: even === null ? 'At this request size, no answer length makes the two cost the same.' : `${b.name} stays cheaper while its answers, thinking included, are shorter than this. You assume ${int(load.tokens_out + think.next)}.` }]} />
        <Table caption="If answers turn out shorter or longer than you assume" rows={what} columns={[{ head: 'Answers and thinking', cell: (r) => r.name }, { head: a.name, num: true, cell: (r) => dollars(r.a) }, { head: b.name, num: true, cell: (r) => dollars(r.b) }, { head: 'Difference', num: true, cell: (r) => dollars(r.a === null || r.b === null ? null : r.a - r.b) }]} />
        <p className="note">Models differ in how much they write and think for the same request. Measure a few of your own calls before you trust a saving.</p>
      </section>
      <section aria-labelledby="quality"><h2 id="quality">What you might give up</h2>
        <div className="setup"><Select label="Kind of task" value={task} options={DATA.tasks.filter((t) => t.lead).map((t) => ({ value: t.id, label: t.label }))} onChange={setTask} /></div>
        <p>{sa && sb ? <>In {bench(lead).name}: {difference(sa, sb, a.name, b.name)} {sa.cost !== undefined && sb.cost !== undefined && `One ${bench(lead).cost} cost ${paid(sa.cost)} with ${a.name} and ${paid(sb.cost)} with ${b.name}, hidden thinking included.`} {taskOf(task).why}</> : `${[sa ? '' : a.name, sb ? '' : b.name].filter(Boolean).join(' and ')} ${sa || sb ? 'was' : 'were'} not measured in this test, so what you would give up is unknown.`} A public score cannot tell you whether a switch is safe for your work.</p>
      </section>
      <section aria-labelledby="worth"><h2 id="worth">Is checking first worth it?</h2>
        <div className="setup"><Slider label="Answers you would grade" min={50} max={2000} step={50} value={cases ?? 300} format={int} onChange={setCases} /><NumberField label="Cost of grading one" before="$" value={grade} empty="unknown" max={1e5} onChange={setGrade} hint="A person's time, or an automatic check." /></div>
        <p>{check === null ? 'Enter what one graded answer costs you to see when a check pays for itself.' : saving === null || saving <= 0 ? `A check would cost ${dollars(check)}. This switch saves nothing, so only better quality could justify it.` : `A check costs ${dollars(check)}. If the switch holds up, it has paid for the check after ${months! < 0.1 ? 'a few days' : plural(Math.ceil(months! * 10) / 10, 'month')}.`} <a href="#/studio">Decision Studio</a> works out how many answers you need.</p>
      </section>
      <section aria-labelledby="sub"><h2 id="sub">Subscription or pay per use?</h2>
        <div className="setup"><NumberField label="Monthly price of the subscription" before="$" value={plan} empty="unknown" max={1e5} onChange={setPlan} hint="Not listed here, because plans change often. Enter yours." /></div>
        <p>{plan === null ? 'Enter a price to see how many requests of your size it would buy by API.' : `${dollars(plan)} pays for about ${each ? big(Math.floor(plan / each)) : 'an unknown number of'} requests to ${a.name} or ${eachB ? big(Math.floor(plan / eachB)) : 'an unknown number of'} to ${b.name} at list price.`} A subscription has usage limits that are not known here, and it cannot be used as API credit.</p>
      </section>
    </div>
  )
}
