import { useId, useMemo } from 'react'
import { NEAR, advise, margin, owned, requestCost } from '../advisor/advise'
import { Cords, type Cord } from '../advisor/Cords'
import { DATA, INPUT, NO_NEEDS, OLD, ROLE, age, behind, bench, day, headline, limit, model, outOf100, paid, per1000, range, setting, source, span, task, tokens, value, vendor, votes } from '../advisor/data'
import { suggest, type Understood } from '../advisor/intent'
import { newRequest, useAdvisor } from '../advisor/state'
import { Tradeoff } from '../advisor/Tradeoff'
import type { Advice, Benchmark, Input, Needs, Pick, Priority, Question, Role, Stage as StageOf } from '../advisor/types'
import { int, names, plural } from '../format'
import { Check, Choice, Details, NumberField, Select, Slider } from '../ui'

export const EXAMPLES = [
  ['Engineer', 'I need to debug a Python pipeline and write documentation.'],
  ['Student', 'Understand photosynthesis for my biology exam and check my algebra homework.'],
  ['Analyst', 'Analyse survey results in Excel and turn them into slides for my manager.'],
  ['Writer', 'Edit my essay and translate it into French.'],
  ['Team', 'Summarise customer feedback and look up facts about our competitors, on a tight budget.'],
  ['With what I have', 'I only have my existing subscriptions and want to summarize a PDF.'],
] as const

const PRIORITY: { value: Priority; label: string }[] = [{ value: 'quality', label: 'Best score' }, { value: 'balanced', label: 'Balanced' }, { value: 'economy', label: 'Low cost' }]
const STRENGTH: Record<string, [string, string]> = { direct: ['Direct test', 'confirmed'], partial: ['Related test', 'exploratory'], none: ['No fitting test', 'synthetic'] }
/** How many models this test cannot tell from the best, the best included. */
const alike = (s: StageOf) => s.ranked.filter((r) => r.close).length
const WHY: Record<Role, (s: StageOf) => string> = {
  best: (s) => {
    const n = alike(s) - 1
    return `${bench(s.benchmark!).unit === 'rating' ? "The best rating from people's votes in this test" : 'The highest score in this test'}${n > 0 ? `, but ${n === 1 ? 'another model is' : `${n} others are`} too close to tell apart` : ''}.`
  },
  balanced: () => 'The cheapest model that is not clearly behind the best.', economy: (s) => `The cheapest model ${limit(s.give_up!, bench(s.benchmark!))}.`,
  low: () => 'The newest model in the lower third of prices.', middle: () => 'The newest model in the middle third of prices.', high: () => 'The newest model in the upper third of prices.',
}
const LEFT_OUT: Record<string, string> = {
  inputs: 'cannot take the files you need', tools: 'cannot call tools', open_weights: 'cannot be downloaded', context: 'cannot hold a text that long, or do not say so', output: 'cannot write an answer that long, or do not say so',
  mine: 'not in your stack', beta: 'only offered as a test version', app: 'have no chat app',
}
const RARE = ['data', 'documents', 'slides', 'vision', 'summarize', 'translate']
/** What our own test says about such a reading. Kinds that people rarely ask for did worse, so they have their own figure. */
function trust(found: Understood['tasks']): string {
  const rare = found.filter((t) => RARE.includes(t.id)).map((t) => `“${task(t.id).label}”`)
  if (rare.length) return `In our test on real requests, finds of rarer kinds such as ${names(rare)} were right only 27 times in 64, so please check.`
  return found[0]!.words.length ? 'In our test on real requests, a kind named from a keyword was right 85 times in 100.' : 'In our test on real requests, such a guess was right 68 times in 100 in English and 46 in French.'
}
/** What a test's own runs cost for one piece of work, or the list price of requests like the user's. */
const costs = (c: number | null, b: Benchmark | null) => (b?.cost ? `${paid(c)} for one ${b.cost}` : `${per1000(c)} for 1,000 requests`)

function useAdvice(): { read: Understood; q: Question; advice: Advice; example: boolean } {
  const { ask, stack } = useAdvisor()
  const example = !ask.text.trim() && !Object.values(ask.forced).some(Boolean)
  const text = example ? EXAMPLES[0][1] : ask.text
  return useMemo(() => {
    const read = suggest(text)
    const found = read.tasks.map((t) => t.id as string)
    const tasks = [...found.filter((t) => ask.forced[t] !== false), ...DATA.tasks.map((t) => t.id).filter((t) => ask.forced[t] && !found.includes(t))]
    const needs: Needs = { ...NO_NEEDS, app: true, ...read.form, ...ask.needs }
    // A chat plan has a flat price, so there the best score comes first unless the text asks for something else.
    const priority = ask.priority ?? (needs.app && read.priority === 'balanced' ? 'quality' : read.priority)
    const benchmarks = { ...Object.fromEntries(tasks.flatMap((t) => (read.tests[t] ? [[t, read.tests[t].id]] : []))), ...ask.benchmarks }
    const q: Question = { tasks, priority, needs, stack, give_up: ask.give_up, tokens_in: ask.tokens_in, tokens_out: ask.tokens_out, benchmarks }
    return { read, q, advice: advise(q, DATA), example }
  }, [text, example, ask, stack])
}

export function Advisor() {
  const { ask, put } = useAdvisor()
  const { read, q, advice, example } = useAdvice()
  const id = useId()
  const cords: Cord[] = advice.stages.map((s) => {
    const p = s.picks[0], label = task(s.task).label
    if (!p) return { task: s.task, label, to: `none-${s.task}`, name: 'Nothing fits', sub: 'Loosen a requirement below', loose: true }
    if (!s.benchmark) return { task: s.task, label, to: `try-${s.task}`, name: `${s.picks.length} to try`, sub: 'No fitting test, so no ranking', loose: true }
    return { task: s.task, label, to: p.model, name: model(p.model).name, sub: `${ROLE[p.roles[0]!]}, ${vendor(p.model).name}`, loose: false }
  })
  return (
    <>
      <section className="hero ask" aria-labelledby="lead">
        <div className="wrap">
          <div className="pitch">
            <h1 id="lead">What do you need done?</h1>
            <div className="request">
              <label htmlFor={id}>Describe it in your own words. Switchboard shows which AI models fit, and what that is based on.</label>
              <textarea id={id} rows={3} maxLength={20000} value={ask.text} placeholder={EXAMPLES[0][1]} aria-describedby={`${id}p`} onChange={(e) => put(e.target.value.trim() ? { text: e.target.value } : { ...newRequest(ask), text: e.target.value })} />
              <small id={`${id}p`}>This text stays in this page. It is not sent or saved. Word lists and a small word model, both part of this page, read it.</small>
            </div>
            <div className="examples" role="group" aria-label="Examples">{EXAMPLES.map(([who, text]) => <button key={who} type="button" className="ghost" aria-pressed={ask.text === text} onClick={() => put({ ...newRequest(ask), text })}>{who}</button>)}</div>
          </div>
          <div className="stage">
            <p className="caption" role="status">{example ? `An example: “${EXAMPLES[0][1]}”` : cords.length ? `${plural(cords.length, 'kind of task', 'kinds of task')} found` : ''}</p>
            {cords.length > 0 ? <Cords cords={cords} /> : <p className="verdictline">No kind of task was recognised. Pick one below.</p>}
            {cords.some((c) => c.loose) && <p className="caption">An amber cord means that no fitting public test was found.</p>}
          </div>
        </div>
      </section>
      <div className="wrap page advice">
        <Understanding read={read} q={q} />
        {advice.stages.length > 0 && <Next advice={advice} q={q} />}
        {advice.stages.map((s) => <Stage key={s.task} s={s} q={q} read={read} />)}
        {advice.stages.length > 0 && <Limits q={q} />}
      </div>
    </>
  )
}

function Understanding({ read, q }: { read: Understood; q: Question }) {
  const { ask, put, stack } = useAdvisor()
  const need = (patch: Partial<Needs>) => put({ needs: { ...ask.needs, ...patch } })
  const input = (i: Input) => (on: boolean) => need({ inputs: on ? [...q.needs.inputs, i] : q.needs.inputs.filter((x) => x !== i) })
  const mine = stack.apps.length + stack.models.length
  const said = read.tasks.map((t) => (t.words.length ? `${task(t.id).label} from “${t.words.map((w) => w.replace('*', '')).slice(0, 3).join('”, “')}”` : `${task(t.id).label}, a guess from the whole text`))
  const off = read.tasks.filter((t) => ask.forced[t.id] === false).map((t) => task(t.id).label)
  return (
    <section aria-labelledby="understood" className="understood">
      <h2 id="understood">Is this what you meant?</h2>
      <fieldset className="choice many">
        <legend>Kinds of task</legend>
        <div>{DATA.tasks.map((t) => <label key={t.id}><input type="checkbox" checked={q.tasks.includes(t.id)} onChange={(e) => put({ forced: { ...ask.forced, [t.id]: e.target.checked } })} /><span>{t.label}</span></label>)}</div>
        <small>{said.length ? `Found: ${said.join('; ')}. ${trust(read.tasks)}` : 'Nothing was recognised. Choose what fits.'}</small>
      </fieldset>
      {off.length > 0 && <p className="notice">You switched off {names(off)}, but your text mentions it. <button type="button" className="quiet" onClick={() => put({ forced: {} })}>Use the kinds found in the text</button></p>}
      {read.unreadable && <p className="notice">Most of this text is in letters that the reader does not know. It reads English and some French. Choose the kinds of task yourself.</p>}
      <div className="ways">
        <Choice label="Where will you use it?" value={q.needs.app ? 'app' : 'api'} options={[{ value: 'app', label: 'In a chat app' }, { value: 'api', label: 'By API, in my own software' }]} onChange={(v) => need({ app: v === 'app' })} />
        <Choice label="What matters most" value={q.priority} options={PRIORITY} onChange={(priority) => put({ priority })} />
        <small className="note">{q.needs.app ? 'A chat plan has a flat price, so the best score comes first. “Low cost” goes by what the maker charges developers.' : 'Models are compared by what they charge per use.'}</small>
      </div>
      <fieldset className="wants">
        <legend>Requirements</legend>
        <Check label="Reads PDF files" value={q.needs.inputs.includes('pdf')} onChange={input('pdf')} />
        <Check label="Reads images" value={q.needs.inputs.includes('image')} onChange={input('image')} />
        <Check label="Runs on your own machines" value={q.needs.open_weights} onChange={(open_weights) => need({ open_weights })} hint="Only models whose weights can be downloaded." />
        <Check label="Only what I already use" value={q.needs.only_mine} onChange={(only_mine) => need({ only_mine })} hint={mine ? `${plural(stack.apps.length, 'app')} and ${plural(stack.models.length, 'model')} in your stack.` : 'Your stack is still empty.'} />
      </fieldset>
      {q.needs.only_mine && !mine && <p className="notice">You have not said what you use yet, so the answers below come from all models. <a href="#/stack">Add your apps and models</a></p>}
      {read.needs.makes_images && <p className="notice">You seem to want a new image or video. Switchboard covers models that read and write text. It has no evidence about image or video generators.</p>}
      {read.needs.recent && <p className="notice">You asked about something recent. A model only knows what it was trained on unless its app searches the web. Ask for sources and check their dates.</p>}
      {read.needs.sensitive && !q.needs.open_weights && <p className="notice">You mentioned private information. Read a provider's data terms before you paste it anywhere. Models whose weights can be downloaded can run without sending it out.</p>}
      <Details summary="More requirements and request size">
        <div className="assume">
          <Check label="Reads audio" value={q.needs.inputs.includes('audio')} onChange={input('audio')} />
          <Check label="Reads video" value={q.needs.inputs.includes('video')} onChange={input('video')} />
          <Check label="Can call tools" value={q.needs.tools} onChange={(tools) => need({ tools })} hint="For software that lets the model run functions." />
          <Select label="Longest text it must hold" value={String(q.needs.context)} options={[{ value: '0', label: 'Any length' }, { value: '200000', label: '200,000 tokens, a long book' }, { value: '1000000', label: '1 million tokens' }]} onChange={(v) => need({ context: Number(v) })} />
          <NumberField label="Tokens you send per request" value={q.tokens_in} max={1e7} onChange={(v) => v !== null && put({ tokens_in: Math.round(v) })} hint="Assumed. 1,500 tokens are about 1,100 words." />
          <NumberField label="Tokens you get back" value={q.tokens_out} max={1e6} onChange={(v) => v !== null && put({ tokens_out: Math.round(v) })} hint="Assumed. Hidden thinking is billed on top and is not included." />
        </div>
      </Details>
    </section>
  )
}

/** One clear thing to do, before any detail. */
function Next({ advice, q }: { advice: Advice; q: Question }) {
  const first = advice.stages.find((s) => s.picks.length)
  if (!first) return <p className="notice">No model meets all your requirements for these tasks. Remove one requirement and the list fills again.</p>
  const start = first.picks[0]!, other = first.picks.find((p) => model(p.model).vendor !== model(start.model).vendor) ?? first.picks[1]
  const app = vendor(start.model), sure = owned(model(start.model), q.stack) === 'yes'
  const all = advice.one_model
  const measured = advice.stages.filter((s) => s.ranked.length).length
  return (
    <section aria-labelledby="next" className="next">
      <h2 id="next">Start with {model(start.model).name}{advice.stages.length > 1 ? ` for ${task(first.task).label.toLowerCase()}` : ''}</h2>
      <p className="lede">{first.benchmark ? `${WHY[start.roles[0]!](first)} ${task(first.task).strength === 'direct' ? 'The test fits this kind of task.' : 'The test is related to this kind of task, but not the same.'}` : 'No public test fits this kind of task, so this is a place to begin and not a ranking.'} Give it your request and judge the answer yourself{other ? `, then give the same request to ${model(other.model).name} and compare` : ''}.</p>
      <div className="actions">
        {app.app_url && <a className="button" href={app.app_url} target="_blank" rel="noreferrer">Open {app.app}</a>}
        <a className={`button${app.app_url ? ' second' : ''}`} href={`#/arena/${first.task}/${start.model}${other ? `/${other.model}` : ''}`}>Compare two answers blind</a>
      </div>
      <p className="note">{!app.app_url ? `${app.name} offers this model to developers only.` : sure ? `Opens the website of ${app.name}. You confirmed that you can use this model.` : `Opens the website of ${app.name}. Your plan may not include this model, so check the model list there.`}</p>
      {advice.stages.length > 1 && <p>{all ? <><b>One model for everything measured:</b> {model(all).name} is close to the best in {measured === 2 ? 'both' : `all ${measured}`} measured tasks.{measured < advice.stages.length && ` ${advice.stages.length - measured === 1 ? 'The other task has' : 'The other tasks have'} no score to compare.`}</> : measured > 1 ? 'No single model with a known price is close to the best in every measured task. Using a different one for each task fits the evidence better.' : 'Each task is listed on its own below, because a good score in one says little about another.'}</p>}
    </section>
  )
}

function Stage({ s, q, read }: { s: StageOf; q: Question; read: Understood }) {
  const { ask, put } = useAdvisor()
  const t = task(s.task), [word, kind] = STRENGTH[t.strength]!
  const b = s.benchmark ? bench(s.benchmark) : null, rating = b?.unit === 'rating'
  const newest = [...s.not_measured].sort((x, y) => model(y).released.localeCompare(model(x).released)).map((i) => model(i).name)
  const out = Object.entries(s.excluded)
  const top = s.ranked[0]
  const makers = new Set(s.picks.map((p) => model(p.model).vendor))
  const rival = s.ranked.find((r) => !makers.has(model(r.model).vendor))
  const hint = read.tests[s.task], judge = (test: string) => put({ benchmarks: { ...ask.benchmarks, [s.task]: test } })
  return (
    <section id={`stage-${s.task}`} aria-labelledby={`h-${s.task}`} className="stageof">
      <header>
        <h2 id={`h-${s.task}`}>{t.label}</h2>
        <p><span className={`status ${kind}`}>{word}</span> {b && b.id !== t.lead ? b.measures : t.why}</p>
        {b && b.id !== t.lead && hint?.id === b.id && !ask.benchmarks[s.task] && <p>Judged by “{b.short}”, because you wrote “{hint.words[0]!.replace('*', '')}”. <button type="button" className="quiet" onClick={() => judge(t.lead!)}>Use “{bench(t.lead!).short}” instead</button></p>}
        {b && <p className="note">Scores come from <a href={b.url} target="_blank" rel="noreferrer">{b.name}</a>: {b.items}, read on {day(source(b).retrieved)}. {b.limits}</p>}
      </header>
      {s.beyond_stack && <p className="notice">Nothing in your stack {s.benchmark ? 'has a score here and meets' : 'meets'} your requirements. These models are outside it. <a href="#/stack">Check your stack</a></p>}
      {s.picks.length === 0 && <p>{s.eligible === 0 ? 'No model meets all your requirements.' : `${plural(s.eligible, 'model meets', 'models meet')} your requirements, but none was measured in this test.`}</p>}
      {s.picks.length > 0 && <ol className="picks">{s.picks.map((p, i) => <PickRow key={p.model} p={p} first={i === 0} s={s} q={q} />)}</ol>}
      {b && makers.size === 1 && !q.needs.only_mine && <p>{s.picks.length > 1 ? 'These all come from' : 'This comes from'} {vendor(s.picks[0]!.model).name}. {rival ? <>The best from another maker is <a href={`#/models/${rival.model}`}>{model(rival.model).name}</a>. It {rating ? behind(rival.gap, b) : `scored ${outOf100(rival.score)}`}{!q.needs.app && ` and costs ${costs(rival.cost, b)}`}.</> : 'No other maker has a score here that meets your requirements.'}</p>}
      {b && s.picks.length === 1 && s.measured > 1 && <p>One model is the best supported, the balanced and the low-cost choice at once, so there is only one to show.</p>}
      <Details summary="Why these, and what is missing">
        <ul className="plainlist">
          <li>{plural(s.eligible, 'model meets', 'models meet')} your requirements{out.length > 0 && `. Left out: ${out.map(([k, n]) => `${n} ${LEFT_OUT[k]}`).join(', ')}`}.</li>
          {b && newest.length > 0 && <li><b>Not measured here:</b> {names(newest, 6)}. That is missing evidence, not a low score.</li>}
          {!b && <li>The three are the newest models in the lower, middle and upper third of prices, from different makers where possible. This says nothing about quality.</li>}
          {b && <li>Each model is shown at the highest effort setting that was measured, not at its luckiest score. In a chat app you may get a lower setting.</li>}
          {b?.cost && <li>Costs are what the runs behind these scores cost at list prices, hidden thinking included. Your requests may be shorter or longer than one {b.cost} of this test.</li>}
          {s.unknown_price > 0 && <li>{plural(s.unknown_price, 'model has', 'models have')} no known price, so {s.unknown_price === 1 ? 'it' : 'they'} cannot be the balanced or low-cost choice.</li>}
          {b && alike(s) > 1 && <li>{alike(s)} of {s.ranked.length} measured models are within the margin of error of the best. Another run of the test could put a different one first, so the balanced choice is the cheapest of them inside your limit.</li>}
        </ul>
        {b && <div className="assume">
          <div><Slider label={`${rating ? 'Votes out of 100' : 'Points'} you would give up for a lower price`} min={0} max={0.5} step={0.01} value={s.give_up!} format={(v) => `${Math.round(v * 100)}`} onChange={(give_up) => put({ give_up })} hint={ask.give_up === null ? 'The usual limit of this test. If you move it, your limit applies to every task.' : 'Your limit. It applies to every task.'} />
            {ask.give_up !== null && <button type="button" className="quiet" onClick={() => put({ give_up: null })}>Back to the usual limits</button>}</div>
          {t.support.length > 0 && <Select label="Judge this task by" value={s.benchmark!} options={[t.lead!, ...t.support].map((i) => ({ value: i, label: `${bench(i).short} (${bench(i).name})` }))} onChange={judge} />}
        </div>}
        {b && s.steps.length > 1 && <><h3>Where the answer changes</h3><ul className="flips">{s.steps.map((x, i) => <li key={x.model}>{i === 0 ? 'Giving up nothing' : `From ${outOf100(x.give_up)} ${rating ? 'votes in 100' : 'points'}`}: <b>{model(x.model).name}</b> {costs(x.cost, b)}</li>)}</ul></>}
      </Details>
      {b && top && s.ranked.length > 2 && !q.needs.app && <Tradeoff rows={s.ranked} benchmark={b.id} named={s.picks.map((p) => p.model)} giveUp={s.give_up!} title={`${b.short}: what a better result costs`} />}
    </section>
  )
}

function PickRow({ p, first, s, q }: { p: Pick; first: boolean; s: StageOf; q: Question }) {
  const m = model(p.model), v = vendor(p.model), b = s.benchmark ? bench(s.benchmark) : null
  const h = b ? headline(p.model, b.id) : undefined, best = b ? headline(s.ranked[0]!.model, b.id)! : undefined
  const have = owned(m, q.stack), rating = b?.unit === 'rating'
  const newer = b ? s.not_measured.filter((i) => model(i).vendor === m.vendor && model(i).released > m.released).map((i) => model(i).name) : []
  // The bar runs from 0 to 100: the score itself, or the votes out of 100 that the model would get against the best one.
  const at = (x: number) => (rating ? votes(x, best!.score) : x * 100)
  const [lo, hi] = h ? range(h).map(at) : [0, 0]
  const unsettled = h && p.gap! > NEAR && p.gap! <= margin(best!, h, b!)
  const apart = !p.gap ? !rating && 'the best score here' : [!rating && behind(p.gap, b!), p.close ? 'within the margin of error' : unsettled && 'but this small test cannot settle it'].filter(Boolean).join(', ')
  return (
    <li className={first ? 'first' : undefined}>
      <div><h3><a href={`#/models/${m.id}`}>{m.name}</a></h3><small>{v.name}{m.status === 'beta' && ', test version'}</small><span className="roles">{p.roles.map((r) => ROLE[r]).join(', ')}</span></div>
      <div>{h && b ? <>
        <span className="score">{rating ? p.gap ? <><b>{Math.round(50 - p.gap * 100)}</b> of 100 votes against the best</> : <><b>Best</b> rating here</> : <><b>{outOf100(h.score)}</b> of 100</>}
          <small>{apart}</small></span>
        <span className="meter" role="img" aria-label={`95% range ${Math.round(lo!)} to ${Math.round(hi!)} of 100`}><i style={{ left: `${lo}%`, width: `${hi! - lo!}%` }} /><b style={{ left: `${at(h.score)}%` }} /><s style={{ left: `${at(best!.score)}%` }} /></span>
        <small>{rating ? `Rating ${value(h.score, b)}, probably ${span(h)}${h.votes ? `, from ${int(h.votes)} votes` : ''}` : `Probably ${span(h)}`}. {h.setting === 'unknown' ? 'Effort setting not stated' : `Measured at ${setting(h.setting)}`}, {day(h.run)}.</small>
      </> : <><b>No score</b><small>{WHY[p.roles[0]!](s)}</small></>}</div>
      {q.needs.app
        ? <div><b>In {v.app}</b><small>{have === 'yes' ? 'You confirmed that you can use it.' : 'Check that your plan offers this model.'}</small>{!b && <small>{per1000(p.cost)} for 1,000 requests by API</small>}</div>
        : <div><b>{b?.cost ? paid(p.cost) : per1000(p.cost)}</b><small>{b?.cost ? `for one ${b.cost} of this test, hidden thinking included. List price of 1,000 of your requests: ${per1000(requestCost(m, q.tokens_in, q.tokens_out))}` : 'for 1,000 requests by API'}{m.price.check !== 'confirmed' && ', price not checked with the maker'}{m.price.low && ', sometimes less'}</small></div>}
      <div className="links">{v.app_url && <a href={v.app_url} target="_blank" rel="noreferrer">Open {v.app}</a>}<a href={v.docs} target="_blank" rel="noreferrer">For developers<span className="sr">: {m.name}</span></a>{!q.needs.app && <small>{have === 'yes' ? 'You can use it' : have === 'maybe' ? `Check your ${v.app} plan` : ''}</small>}</div>
      {first && <p className="why">{h && `${p.roles.map((r) => WHY[r](s)).join(' ')} `}It takes {m.inputs.map((i) => (i === 'pdf' ? 'PDF files' : INPUT[i]!.toLowerCase())).join(', ')} through its API and holds up to {tokens(m.context)} tokens. The app may differ.{newer.length > 0 && ` Newer from ${v.name}, but not measured here: ${names(newer, 3)}.`}</p>}
    </li>
  )
}

function Limits({ q }: { q: Question }) {
  return (
    <section aria-labelledby="limits">
      <h2 id="limits">Before you rely on this</h2>
      <ul className="plainlist">
        <li>A public test shows how a model did on that test. It does not predict how it will do on your request. <a href="#/arena">Compare two answers</a> for a quick check. For work you repeat many times, <a href="#/studio">Decision Studio</a> tests a change on your own graded results.</li>
        <li>{q.needs.app ? 'Which models a chat plan includes, and how much you may use them, changes often and is not known here. The app may also run a model at a lower setting than the test did.' : 'Prices are list prices for developers who pay per use. A chat subscription is a separate product with its own limits.'}</li>
        <li>Models and prices as of {day(DATA.built)}{age > OLD ? <b>, which is {age} days ago. Newer models are missing and prices may be wrong.</b> : '. Newer models are missing.'} <a href="#/models">See all {DATA.models.length} models and the sources</a></li>
        <li>An AI model made by Anthropic wrote most of this software under the owner's direction. Anthropic's Claude models are among those compared. The rules and all scores are open to check on the <a href="#/how">method page</a>.</li>
      </ul>
    </section>
  )
}
