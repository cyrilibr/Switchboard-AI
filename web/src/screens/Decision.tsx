import { useState } from 'react'
import client from '#client'
import { Board } from '../Board'
import { RangeAxis, RangePlot, scaleFor } from '../RangePlot'
import { COLOR, big, gap, pct, plural, points, usd } from '../format'
import { useAsync } from '../hooks'
import { Details, Loading, Mark, Notes, NumberField, Select, Slider, Stats, Trouble, Updating, Verdict } from '../ui'
import { Failed, useWorkspace } from '../workspace'
import { ImportDialog } from './Import'
import { ApiError, type PriceInfo, type Result, type Settings } from '../types'

export const explainLink = (task: string) => `#/explanation/${encodeURIComponent(task)}`
const FIRST = 25 // rows shown before the visitor asks for all of them

/** Where the cost of a run really came from, task by task. The price on file is not proof that it was used. */
const costSources = (r: Result, run: string) => new Set(r.tasks.flatMap((t) => (run === r.settings.challenger_run ? [t.cost.basis.challenger] : run === (r.settings.incumbent_by_task[t.task] ?? r.settings.incumbent_run) ? [t.cost.basis.incumbent] : [])))
const runName = (r: Result, run: string) => { const { model } = r.prices[run]!; return Object.entries(r.prices).some(([other, q]) => other !== run && q.model === model) ? `${model}, ${run}` : model }
const SOURCE: Record<string, string> = { logged: 'the costs logged in the file', listed: 'list prices', entered: 'the prices you entered' }
function CostBasis({ r }: { r: Result }) {
  return <p className="basis">{Object.keys(r.prices).map((run) => {
    const used = costSources(r, run), known = Object.keys(SOURCE).filter((k) => used.has(k)).map((k) => SOURCE[k])
    return `The cost of ${runName(r, run)} ${known.length ? `comes from ${known.join(' on some tasks and ')}${known.length > 1 ? ' on others' : ''}${used.has('unknown') ? ', and is unknown on the rest' : ''}` : 'is unknown'}.`
  }).join(' ')}</p>
}
const priceNote = (p: PriceInfo, used: Set<string>) => {
  if (used.has('logged')) return `The costs logged in the file are used${used.size > 1 ? ' on some tasks' : p.basis === 'listed' || p.basis === 'entered' ? ', not these prices' : ', so no price is needed'}.`
  if (p.basis === 'entered') return 'Entered by you.'
  if (p.basis === 'listed') return p.source?.startsWith('Invented') ? 'Invented, like the rest of this example.' : `List price for this model name, read on ${p.as_of}. ${p.source}. Check that it is what you pay.`
  return p.basis === 'partial' ? 'One price is still missing. The cost stays unknown until you enter both.' : 'No price is known. Savings stay unknown until you enter both.'
}

/** One quote per run, because one model name can stand for two providers or versions. */
export function PriceFields({ r, s, set }: { r: Result; s: Settings; set: (p: Partial<Settings>) => void }) {
  return (
    <div className="prices">
      {Object.entries(r.prices).map(([run, p]) => {
        // Read from the settings, not from the last answer, so that quick typing never puts back an older price.
        const own = run in s.prices
        const now = own ? { input_per_million: s.prices[run]?.input_per_million ?? null, output_per_million: s.prices[run]?.output_per_million ?? null } : { input_per_million: p.input, output_per_million: p.output }
        const change = (k: keyof typeof now) => (v: number | null) => set({ prices: { ...s.prices, [run]: { ...now, [k]: v } } })
        const basis = s.cost_basis[run] ?? 'auto'
        return (
          <fieldset key={run}>
            <legend>{runName(r, run)}</legend>
            <NumberField label="Input, per million tokens" before="$" value={now.input_per_million} empty="unknown" max={1e6} onChange={change('input_per_million')} />
            <NumberField label="Output, per million tokens" before="$" value={now.output_per_million} empty="unknown" max={1e6} onChange={change('output_per_million')} />
            {p.logged && <Select label="Cost taken from" value={basis} options={[{ value: 'auto', label: 'Automatic' }, { value: 'logged', label: 'Costs logged in the file' }, { value: 'price', label: 'The prices above' }]} onChange={(v) => {
              const { [run]: _, ...rest } = s.cost_basis
              set({ cost_basis: v === 'auto' ? rest : { ...rest, [run]: v as 'logged' | 'price' } })
            }} />}
            <small>{priceNote(p, costSources(r, run))}</small>
          </fieldset>
        )
      })}
    </div>
  )
}
/** True when some task cannot be costed, so the price fields should be in view. */
export const priceMissing = (r: Result) => r.tasks.some((t) => t.cost.saving === null)

function HistoryChoice({ s, set, version }: { s: Settings; set: (p: Partial<Settings>) => void; version: string }) {
  const list = useAsync(client.demo ? null : () => client.priors(), version)
  const known = (list.data ?? []).filter((h) => h.usable)
  return <Select label="History of known models" value={!s.use_history ? 'off' : s.history_id === null ? 'auto' : String(s.history_id)}
    options={[{ value: 'auto', label: 'The newest one that fits' }, ...known.map((h) => ({ value: String(h.id), label: `History ${h.id}, ${h.body.source}` })), { value: 'off', label: 'None, use the plain rule only' }]}
    onChange={(v) => set(v === 'off' ? { use_history: false, history_id: null } : { use_history: true, history_id: v === 'auto' ? null : Number(v) })} />
}

export function Decision() {
  const { evidence, settings: s, set, use, result, version } = useWorkspace()
  const [importing, setImporting] = useState(false)
  const [all, setAll] = useState(false)
  const broken = evidence.error ?? result.error
  const r = broken ? null : result.data
  const one = evidence.data?.find((e) => e.id === s?.evidence_id)
  const runs = one?.runs.map((x) => ({ value: x.run, label: x.run === x.model ? x.model : one.runs.filter((y) => y.model === x.model).length > 1 ? `${x.model}, ${x.run}` : x.model })) ?? []
  const switched = r?.tasks.some((t) => t.verdict === 'switch')
  const scale = r ? scaleFor(r.tasks.map((t) => t.used), r.policy.task_floor) : null
  return (
    <>
      <section className="hero" aria-labelledby="lead">
        <div className="wrap">
          <div className="pitch">
            <h1 id="lead">Which work can the new model take over?</h1>
            <p>Switchboard compares a possible replacement with the model you run today, one task at a time. Each task gets one of three answers: switch, keep, or not enough evidence yet.</p>
            {s && r && (
              <div className="lever">
                <Slider label="Quality you would give up on any task" min={0} max={0.15} step={0.005} value={s.task_floor} format={points} onChange={(v) => set({ task_floor: v })} live />
                <p>Move it and watch the cords. A task is only plugged into the new model when its whole decision range stays inside this limit.</p>
              </div>
            )}
            <div className="actions">
              {client.demo ? <a className="button bright" href="#/challenge">Try the blind challenge</a> : <><button type="button" className="bright" onClick={() => setImporting(true)}>Import results</button><a className="button ghost" href="#/challenge">Try the blind challenge</a></>}
            </div>
          </div>
          <div className="stage" aria-busy={!result.fresh}>
            {r && <h2 id="headline" className="verdictline" aria-live="polite">{r.headline}</h2>}
            {r?.evidence.synthetic && <p className="caption">This is an invented example. The models, tasks and results describe nothing real.</p>}
            <Updating on={!!r && !result.fresh} />
            {r ? <Board lines={r.tasks} current={r.incumbents.length === 1 ? r.incumbents[0]! : 'Current models'} next={r.challenger.name} link={explainLink} />
              : broken ? <Failed /> : <Loading what="the decision" />}
            {r && <p className="caption">Cord thickness shows share of requests.</p>}
          </div>
        </div>
      </section>

      {s && one && (
        <div className="wrap page" aria-busy={!result.fresh}>
          <section aria-labelledby="tasks">
            <h2 id="tasks">Task by task</h2>
            <div className="setup">
              <Select label="Evidence" value={String(s.evidence_id)} options={evidence.data!.filter((e) => e.runs.length > 1).map((e) => ({ value: String(e.id), label: `${e.filename}${e.synthetic ? ' (invented example)' : ''}` }))} onChange={(v) => use(evidence.data!.find((e) => String(e.id) === v)!)} />
              <Select label="Current model" value={s.incumbent_run} options={runs.filter((x) => x.value !== s.challenger_run)} onChange={(v) => set({ incumbent_run: v, incumbent_by_task: {} })} />
              <Select label="New model" value={s.challenger_run} options={runs.filter((x) => x.value !== s.incumbent_run)} onChange={(v) => set({ challenger_run: v })} />
              <NumberField label="Requests per month" value={s.monthly_requests} onChange={(v) => v !== null && set({ monthly_requests: v })} hint="Assumed. Enter your own." />
            </div>
            {!client.demo && <p><button type="button" className="second" onClick={() => set({ incumbent_run: s.challenger_run, challenger_run: s.incumbent_run, incumbent_by_task: {} })}>Swap current and new model</button></p>}
            {r && scale && <div className="tasks" role="table" aria-label="Verdict for each task">
              <div className="taskrow head" role="row"><span role="columnheader">Task</span><span role="columnheader">Verdict</span><span role="columnheader"><span className="sr">Estimated difference in points</span><RangeAxis scale={scale} floor={r.policy.task_floor} /></span><span role="columnheader" className="num">Saving a month</span><span role="columnheader"><span className="sr">Explanation</span></span></div>
              {(all ? r.tasks : r.tasks.slice(0, FIRST)).map((t) => (
                <div className="taskrow" role="row" key={t.task}>
                  <span role="rowheader"><b>{t.task}</b><small>{pct(t.share)} of requests, {plural(t.counts.n, 'shared answer')}</small></span>
                  <span role="cell"><Verdict v={t.verdict} /><small>{t.reason_title}</small></span>
                  <span role="cell"><RangePlot e={t.used} floor={r.policy.task_floor} scale={scale} color={COLOR[t.verdict]} /></span>
                  <span role="cell" className="num">{t.monthly === null ? 'Unknown' : t.verdict === 'switch' ? usd(t.monthly) : <><s className="sr">not taken: </s><span className="possible">{t.monthly > 0 ? `${usd(t.monthly)} possible` : 'none'}</span></>}</span>
                  <span role="cell"><a href={explainLink(t.task)}>Explain<span className="sr"> {t.task}</span></a></span>
                </div>
              ))}
            </div>}
            {r && r.tasks.length > FIRST && <p><button type="button" className="second" aria-expanded={all} onClick={() => setAll(!all)}>{all ? `Show the first ${FIRST} tasks` : `Show all ${r.tasks.length} tasks`}</button></p>}
          </section>

          {r && <><section aria-labelledby="money">
            <h2 id="money">What it is worth</h2>
            <Stats items={[
              { label: 'Net saving a month', value: usd(r.economics.monthly_net), sub: r.economics.monthly_cost_now === null ? 'The current bill is unknown.' : `The current bill is ${usd(r.economics.monthly_cost_now)}.` },
              { label: 'Cost of this evaluation', value: usd(r.economics.upfront), sub: s.label_price === null ? 'Enter a price per graded answer below.' : `${plural(r.economics.labels, 'item')}, ${usd(s.label_price, 2)} each to grade.` },
              { label: 'Pays back after', value: r.economics.never_pays_back ? 'Never' : r.economics.break_even_requests === null ? 'Unknown' : `${big(r.economics.break_even_requests)} requests`, sub: r.economics.never_pays_back ? 'Nothing is saved at these settings.' : r.economics.break_even_requests !== null && s.monthly_requests > 0 ? `About ${(r.economics.break_even_requests / s.monthly_requests).toFixed(1)} months at your volume.` : undefined },
              { label: 'Overall quality', value: switched ? gap(r.overall.quality_change).replace(/^n/, 'N') : 'Unchanged', sub: !switched ? 'No task is switched.' : `Cautious case: ${gap(r.overall.quality_change_low)}. Your overall limit is ${points(r.overall.limit)} lost.` },
            ]} />
            <CostBasis r={r} />
            <Details key={s.evidence_id} summary="Change prices and assumptions" start={priceMissing(r)}>
              <div className="assume">
                <NumberField label="Price per graded answer" before="$" value={s.label_price} empty="unknown" max={1e6} onChange={(v) => set({ label_price: v })} hint="What a trusted check costs. Assumed." />
                <NumberField label="Cost of one extra wrong answer" before="$" value={s.error_cost} max={1e6} onChange={(v) => v !== null && set({ error_cost: v })} hint="Assumed. Zero counts model bills only. Part scores count in proportion." />
                <HistoryChoice s={s} set={set} version={version} />
              </div>
              <PriceFields r={r} s={s} set={set} />
              <p><a href="#/scenarios">Test outages, price changes and other task mixes</a></p>
            </Details>
          </section>

          <div className="ends">
          <section aria-labelledby="notes">
            <h2 id="notes">Before you act on this</h2>
            <Notes notes={r.notes} />
            <p>Estimates are uncertain. Your limits are applied to estimates, so they do not promise how the new model will behave in production. {r.prior.id ? `History used: ${r.prior.message}` : r.prior.message}</p>
          </section>
          <Saved s={s} r={r} />
          </div>
          <section aria-labelledby="public">
            <h2 id="public">Public scores and your own results</h2>
            <p>The <a href="#/">Advisor</a> uses public tests to suggest which models to try. That is a starting point, because those tests are not your work. This page uses only graded answers to your own requests, where both models answered the same items. No public score enters a verdict here.</p>
          </section></>}
        </div>
      )}
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
    </>
  )
}

function Saved({ s, r }: { s: Settings; r: Result }) {
  const { result, refresh } = useWorkspace()
  const [turn, setTurn] = useState(0)
  const [state, setState] = useState<{ of: string; busy?: boolean; error?: Error } | null>(null)
  const list = useAsync(() => client.decisions(), `saved${turn}`)
  const shown = r.input_sha256 ?? ''
  const save = () => {
    setState({ of: shown, busy: true })
    client.save(s, shown).then(() => { setState({ of: shown }); setTurn((t) => t + 1) }, (error: Error) => {
      setState({ of: shown, error })
      if (error instanceof ApiError && error.code === 'changed') void refresh()
    })
  }
  const about = state?.of === shown || state?.error ? state : null // "saved" is said only of the answer that was saved
  return (
    <section aria-labelledby="records">
      <h2 id="records">Decision records</h2>
      {client.demo ? <p>The full application saves decisions as records that cannot be edited, and exports them. This demo keeps nothing.</p> : (
        <>
          <p>A record keeps the inputs, assumptions, file fingerprint, engine version and outcome. It cannot be edited or deleted here.</p>
          <div className="actions"><button type="button" disabled={!result.fresh || about?.busy} onClick={save}>Save this decision</button><span role="status">{about?.busy ? 'Saving.' : about?.error ? about.error.message : about && 'Decision saved.'}</span></div>
          {list.error && <Trouble error={list.error} retry={list.retry} />}
          {list.data && list.data.length > 0 && (
            <ul className="records">{list.data.slice(0, 8).map((d) => (
              <li key={d.id}>
                <div><b>{d.headline}</b><small>Record {d.id}, {new Date(d.created).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}, from {d.filename}</small></div>
                <span className="marks" aria-hidden="true">{d.verdicts.map((v, i) => <Mark key={i} v={v} />)}</span>
                <span className="links">{(['md', 'csv', 'json'] as const).map((f) => <a key={f} href={client.recordUrl(d.id, f)} download>{{ md: 'Document', csv: 'Spreadsheet', json: 'Data' }[f]}<span className="sr"> for record {d.id}</span></a>)}</span>
              </li>
            ))}</ul>
          )}
        </>
      )}
    </section>
  )
}
