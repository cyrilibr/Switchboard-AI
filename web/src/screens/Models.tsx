import { useId, useState } from 'react'
import { requestCost } from '../advisor/advise'
import { BENCH, DATA, INPUT, MODEL, bench, day, headline, model, paid, per1000, scoresOf, setting, source, span, tokens, value, vendor } from '../advisor/data'
import { Tradeoff } from '../advisor/Tradeoff'
import type { Benchmark, Model, Price, Row, Score } from '../advisor/types'
import { plural, usd } from '../format'
import { Check, Details, Select, Table } from '../ui'

const MOST = 4
const cost = (m: Model) => requestCost(m, 1500, 800)
const CHECKED: Record<string, string> = { confirmed: "Read on the maker's page", catalogue: 'From the models.dev catalogue, not checked with the maker', disputed: 'Sources disagree', unknown: 'No price was found' }
const money = (x: number | null) => (x === null ? 'Unknown' : usd(x, x < 0.1 ? 3 : 2))

/** One value in one test, always with its range and setting. A missing value is a word, never a zero. */
function Cell({ id, b }: { id: string; b: string }) {
  const s = headline(id, b)
  if (!s) return <span className="unmeasured">Not measured</span>
  return <><b>{value(s.score, bench(b))}</b><small className="under">{span(s)}, {setting(s.setting)}</small></>
}
const unitOf = (b: Benchmark) => (b.unit === 'rating' ? 'rating' : 'out of 100')
/** "Up to 32,000", "32,001 to 256,000", "Above 256,000": each price with the request sizes it holds for. */
export function sizes(p: Price): { size: string; in: number | null; out: number | null }[] {
  const n = (x: number) => x.toLocaleString('en-US'), t = p.tiers ?? []
  return [{ size: t.length ? `Up to ${n(t[0]!.over)} tokens in` : 'Any length', in: p.in, out: p.out }, ...t.map((x, i) => ({ size: t[i + 1] ? `${n(x.over + 1)} to ${n(t[i + 1]!.over)} tokens in` : `Above ${n(x.over)} tokens in`, in: x.in, out: x.out }))]
}

const LICENCE: Record<string, string> = { 'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/', 'Apache-2.0': 'https://www.apache.org/licenses/LICENSE-2.0', MIT: 'https://github.com/anomalyco/models.dev/blob/dev/LICENSE' }

export function Models({ id }: { id?: string }) {
  const [text, setText] = useState(''), [maker, setMaker] = useState(''), [input, setInput] = useState(''), [open, setOpen] = useState(false)
  const [test, setTest] = useState(DATA.benchmarks[0]!.id), [sort, setSort] = useState('new'), [picked, setPicked] = useState<string[]>([])
  const box = useId()
  if (id !== undefined && id !== '') return MODEL.has(id) ? <Dossier m={model(id)} /> : <div className="wrap page"><h1>This model is not in the list</h1><p><a href="#/models">See all models</a></p></div>
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const found = DATA.models.filter((m) => words.every((w) => `${m.name} ${vendor(m.id).name} ${m.api_id}`.toLowerCase().includes(w)) && (!maker || m.vendor === maker) && (!input || m.inputs.includes(input)) && (!open || m.open_weights))
  const score = (m: Model) => headline(m.id, test)?.score ?? -1 // only for sorting: unmeasured models come last and are shown in words
  const shown = [...found].sort((a, b) => (sort === 'price' ? (cost(a) ?? Infinity) - (cost(b) ?? Infinity) : sort === 'score' ? score(b) - score(a) : b.released.localeCompare(a.released)) || a.name.localeCompare(b.name))
  const b = bench(test)
  const rows: Row[] = found.flatMap((m) => { const s = headline(m.id, test); return s ? [{ model: m.id, score: s.score, gap: 0, close: false, cost: b.cost ? s.cost ?? null : cost(m) }] : [] }).sort((x, y) => y.score - x.score)
  const tick = (m: string, on: boolean) => setPicked(on ? [...picked, m].slice(0, MOST) : picked.filter((x) => x !== m))
  return (
    <div className="wrap page">
      <h1>Models</h1>
      <p className="lede">{DATA.models.length} current models from {Object.keys(DATA.vendors).length} makers. {new Set(DATA.scores.map((s) => s.model)).size} of them have a result in at least one of {DATA.benchmarks.length} public tests. As of {day(DATA.built)}.</p>
      <section aria-label="Find models">
        <div className="setup finder">
          <div className="field"><label htmlFor={box}>Search</label><span className="box"><input id={box} type="search" value={text} placeholder="Name or maker" autoComplete="off" onChange={(e) => setText(e.target.value)} /></span></div>
          <Select label="Maker" value={maker} options={[{ value: '', label: 'All makers' }, ...Object.entries(DATA.vendors).map(([value, v]) => ({ value, label: v.name }))]} onChange={setMaker} />
          <Select label="Must read" value={input} options={[{ value: '', label: 'Anything' }, ...['pdf', 'image', 'audio', 'video'].map((value) => ({ value, label: INPUT[value]! }))]} onChange={setInput} />
          <Select label="Test shown" value={test} options={DATA.benchmarks.map((x) => ({ value: x.id, label: `${x.short}, ${x.measured} models` }))} onChange={setTest} />
          <Select label="Order" value={sort} options={[{ value: 'new', label: 'Newest first' }, { value: 'score', label: 'Highest score first' }, { value: 'price', label: 'Lowest price first' }]} onChange={setSort} />
          <Check label="Weights can be downloaded" value={open} onChange={setOpen} />
        </div>
        <p role="status">{plural(shown.length, 'model')} shown, {rows.length} with a score in this test.{picked.length > 0 && ` ${picked.length} chosen to compare.`}</p>
      </section>
      {picked.length > 0 && <Compare ids={picked} drop={(m) => tick(m, false)} />}
      {shown.length > 0 ? <Table caption={`Models, with scores from ${b.name}`} rows={shown} columns={[
        { head: 'Model', cell: (m) => <><a href={`#/models/${m.id}`}>{m.name}</a><small className="under">{vendor(m.id).name}</small></> },
        { head: `${b.short}, ${unitOf(b)}`, cell: (m) => <Cell id={m.id} b={test} /> },
        ...(b.cost ? [{ head: `Cost of one ${b.cost} in this test`, num: true, cell: (m: Model) => { const c = headline(m.id, test)?.cost; return c === undefined ? '' : paid(c) } }] : []),
        { head: 'API price of 1,000 requests', num: true, cell: (m) => per1000(cost(m)) },
        { head: 'Reads', cell: (m) => m.inputs.map((i) => INPUT[i]).join(', ') },
        { head: 'Released', cell: (m) => day(m.released) },
        { head: 'Compare', cell: (m) => <input type="checkbox" className="tick" aria-label={`Compare ${m.name}`} checked={picked.includes(m.id)} disabled={!picked.includes(m.id) && picked.length >= MOST} onChange={(e) => tick(m.id, e.target.checked)} /> },
      ]} /> : <p>No model matches. Remove a filter to see more.</p>}
      <Tradeoff rows={rows} benchmark={test} named={picked.length ? picked : rows.slice(0, 1).map((r) => r.model)} title={`${b.short}: result and cost`} />
      <section aria-labelledby="tests"><h2 id="tests">What the tests measure</h2>
        <Table caption="Tests" hideCaption rows={DATA.benchmarks} columns={[{ head: 'Test', cell: (x) => <a href={x.url} target="_blank" rel="noreferrer">{x.name}</a> }, { head: 'Version', cell: (x) => `${x.version}, ${x.items}` }, { head: 'What it measures', cell: (x) => x.measures }, { head: 'What to keep in mind', cell: (x) => x.limits }, { head: 'Models', num: true, cell: (x) => x.measured }]} />
        <p>Each result was measured by the organisation named, not by the maker of the model and not by Switchboard. Models are compared inside one test only. There is no overall score, because the tests ask for different things. List prices assume 1,500 tokens in and 800 out.</p>
        <p>A rating comes from votes between two anonymous answers. Only the distance counts: a model that is 100 points ahead would get about 64 of 100 votes.</p>
      </section>
      <section aria-labelledby="sources"><h2 id="sources">Sources</h2>
        <ul className="plainlist">{DATA.sources.map((s) => <li key={s.id}><a href={s.url} target="_blank" rel="noreferrer">{s.name}</a>, <a href={LICENCE[s.licence]} target="_blank" rel="noreferrer">{s.licence}</a>, read on {day(s.retrieved)}. Used and changed: {s.used}.</li>)}</ul>
      </section>
    </div>
  )
}

function Compare({ ids, drop }: { ids: string[]; drop: (id: string) => void }) {
  const all = ids.map(model)
  const line = (head: string, cell: (m: Model) => React.ReactNode) => ({ head, cell })
  const rows = [
    line('Made by', (m) => vendor(m.id).name), line('Released', (m) => day(m.released)), line('Reads', (m) => m.inputs.map((i) => INPUT[i]).join(', ')), line('Holds up to', (m) => `${tokens(m.context)} tokens`),
    line('Price in, per million tokens', (m) => money(m.price.in)), line('Price out, per million tokens', (m) => money(m.price.out)), line('Weights can be downloaded', (m) => (m.open_weights ? 'Yes' : 'No')),
    ...DATA.benchmarks.map((b) => line(`${b.short}, ${unitOf(b)}`, (m) => <Cell id={m.id} b={b.id} />)),
  ]
  const shared = DATA.benchmarks.filter((b) => ids.every((i) => headline(i, b.id))).length
  return (
    <section aria-labelledby="side"><h2 id="side">Side by side</h2>
      <Table caption="Chosen models side by side" hideCaption rows={rows} columns={[{ head: '', cell: (r) => r.head }, ...all.map((m) => ({ head: m.name, cell: (r: (typeof rows)[number]) => r.cell(m) }))]} />
      {ids.length > 1 && <p>{shared === 0 ? 'No test measured all of these models, so their scores cannot be compared directly.' : `${plural(shared, 'test')} measured all of them. Compare along a row only. When two ranges overlap widely, the test does not settle which is better.`}</p>}
      <div className="actions">{all.map((m) => <button key={m.id} type="button" className="quiet" onClick={() => drop(m.id)}>Remove {m.name}</button>)}</div>
    </section>
  )
}

function Dossier({ m }: { m: Model }) {
  const v = vendor(m.id), p = m.price
  const scores = scoresOf(m.id)
  return (
    <div className="wrap page">
      <p className="back"><a href="#/models">All models</a></p>
      <h1>{m.name}</h1>
      <p className="lede">Made by {v.name}, released {day(m.released)}{m.status === 'beta' && ', offered as a test version'}. It reads {m.inputs.map((i) => INPUT[i]!.replace(/^[TIAV]/, (c) => c.toLowerCase())).join(', ')} and holds up to {tokens(m.context)} tokens.</p>
      <div className="actions">{v.app_url && <a className="button" href={v.app_url} target="_blank" rel="noreferrer">Open {v.app}</a>}<a className="button second" href={v.docs} target="_blank" rel="noreferrer">Developer documentation</a></div>
      <section aria-labelledby="scores"><h2 id="scores">Test results</h2>
        {scores.length ? <Table caption="All results, every setting" hideCaption rows={DATA.benchmarks.flatMap((b): { b: Benchmark; s: Score | null }[] => { const of = scores.filter((s) => s.benchmark === b.id); return of.length ? of.map((s) => ({ b, s })) : [{ b, s: null }] })} columns={[
          { head: 'Test', cell: ({ b }) => <a href={b.url} target="_blank" rel="noreferrer">{b.name}</a> },
          { head: 'Result', num: true, cell: ({ b, s }) => (s ? <><b>{value(s.score, b)}</b> {b.unit === 'share' && 'of 100'}</> : <span className="unmeasured">Not measured</span>) },
          { head: '95% range', num: true, cell: ({ s }) => (s ? span(s) : '') },
          { head: 'Setting', cell: ({ s }) => (s ? `${setting(s.setting)}${s.headline ? ', used in comparisons' : ''}` : '') },
          { head: 'Cost in this test', num: true, cell: ({ b, s }) => (s?.cost === undefined ? '' : `${paid(s.cost)} for one ${b.cost}`) },
          { head: 'Source', cell: ({ b, s }) => (s ? `${source(b).name}, ${day(s.run)}` : '') },
        ]} /> : <p>No result from the tests used here. That says nothing about how good the model is.</p>}
        {m.evidence_note && <p className="notice">{m.evidence_note}</p>}{m.host_note && <p className="note">{m.host_note}</p>}
      </section>
      <section aria-labelledby="price"><h2 id="price">API prices</h2>
        <Table caption="Prices per million tokens" rows={sizes(p)} columns={[{ head: 'Size of a request', cell: (r) => r.size }, { head: 'Input', num: true, cell: (r) => money(r.in) }, { head: 'Output', num: true, cell: (r) => money(r.out) }]} />
        <p>{CHECKED[p.check]}, {day(p.as_of)}. {p.note} {p.low && `Lowest listed: ${money(p.low[0]!)} in, ${money(p.low[1]!)} out.`} {v.prices && <a href={v.prices} target="_blank" rel="noreferrer">Current prices</a>}</p>
      </section>
      <Details summary="Technical details"><ul className="plainlist"><li>API name: <code>{m.api_id}</code></li><li>Longest answer: {m.max_output ? `${m.max_output.toLocaleString('en-US')} tokens` : 'unknown'}</li><li>Knowledge up to: {m.knowledge ?? 'not stated'}</li><li>Tool calls: {m.tools ? 'yes' : 'no'}</li><li>Weights can be downloaded: {m.open_weights ? 'yes' : 'no'}</li><li>Tests with results: {new Set(scores.map((s) => s.benchmark)).size} of {BENCH.size}</li></ul></Details>
    </div>
  )
}
