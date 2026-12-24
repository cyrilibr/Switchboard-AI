import { useState } from 'react'
import client from '#client'
import { Bars, Lines, Stack } from '../charts'
import { int, lossChange, pct, plus } from '../format'
import { useAsync } from '../hooks'
import { Choice, Figure, Legend, Loading, Status, Table, Trouble } from '../ui'
import type { Row } from '../types'

const n = (r: Row | undefined, k: string) => Number(r?.[k] ?? NaN)
const FAMILY: Record<string, string> = { gemma2: 'Gemma 2', granite33: 'Granite 3.3', internlm3: 'InternLM3', minicpm: 'MiniCPM 4.1', nemotron2: 'Nemotron Nano 2', qwen3: 'Qwen3 (three models)' }
const DISTANCE: Record<string, string> = { '1 harmful by >10': 'Worse than the limit by over 10', '2 harmful by 5-10': 'Worse by 5 to 10', '3 harmful by 0-5': 'Worse by up to 5', '4 safe by 0-5': 'Safe by up to 5', '5 safe by 5-10': 'Safe by 5 to 10', '6 safe by >10': 'Safe by over 10' }
const RULES = [{ value: 'paired-pool', label: 'Partial pooling' }, { value: 'simple', label: 'Tuned simple rule' }, { value: 'simple-certified', label: 'Plain rule' }]
const COLOURS: Record<string, string> = { 'paired-pool': 'var(--pooled)', simple: '#6a7f2a', 'simple-certified': 'var(--plain)' }
const of = (r: Row | undefined, k = 'approved_harmful', all = 'approved') => `${int(n(r, k))} of ${int(n(r, all))}`

export function Research() {
  const q = useAsync(() => client.research(), 'research')
  const [rule, setRule] = useState('paired-pool')
  const [budget, setBudget] = useState(256)
  if (!q.data) return <div className="wrap page"><h1>Research and reliability</h1>{q.error ? <Trouble error={q.error} retry={q.retry} /> : <Loading what="the research results" />}</div>
  const t = Object.fromEntries(Object.entries(q.data.tables).map(([k, v]) => [k, v.rows]))
  const from = (k: string) => <>Source: <code>{q.data!.tables[k]!.file}</code>.</>
  const rel = t.reliability!.filter((r) => r.method === rule && n(r, 'budget') > 0)
  const line = (m: string): [number, number][] => t.reliability!.filter((r) => r.method === m && n(r, 'budget') > 0).map((r) => [n(r, 'budget'), n(r, 'decision_loss')])
  const at = (m: string, b = 256) => t.reliability!.find((r) => r.method === m && n(r, 'budget') === b)
  const p = at('paired-pool')
  const main = t.comparisons!.find((r) => n(r, 'budget') === 256 && r.b === 'simple')
  const plain = t.against_plain!.find((r) => n(r, 'budget') === 256 && r.arm === 'workload')
  const dist = t.distance!.filter((r) => r.method === rule && n(r, 'budget') === budget)
  const fam = t.by_lineage!.filter((r) => r.method === rule && n(r, 'budget') === 256)
  const safe = (r: Row) => n(r, 'switch_rate') - n(r, 'harmful_switch')
  const stress = [
    ...t.stress_current!.filter((r) => r.method === rule && n(r, 'budget') === 256).map((r) => ({ label: n(r, 'rate') === 0 ? 'Clean data' : `Current model: ${pct(n(r, 'rate'))} of calls fail`, sub: `${pct(n(r, 'safe_pairs_captured'))} of safe switches found`, value: n(r, 'any_harm'), color: n(r, 'rate') === 0 ? 'var(--ink-2)' : 'var(--plain)' })),
    ...t.stress_new!.filter((r) => r.method === rule && n(r, 'budget') === 256 && String(r.stress).startsWith('api-fail')).sort((x, y) => n(x, 'any_harm') - n(y, 'any_harm')).reverse().map((r) => ({ label: `New model: ${/20/.test(String(r.stress)) ? 20 : 5}% of calls fail`, sub: `${pct(n(r, 'safe_pairs_captured'))} of safe switches found`, value: n(r, 'any_harm'), color: 'var(--pooled)' })),
  ]
  const p1b = q.data.phase1b
  const app = (b: number, rule = 'application') => t.application!.find((r) => r.rule === rule && n(r, 'budget') === b)
  const caution = q.data.caution, chosen = RULES.find((x) => x.value === rule)!.label
  const cover = (b: number) => n(t.calibration!.find((r) => r.method === 'paired-pool' && n(r, 'budget') === b), 'cover80')
  const limit = t.prior_check!.find((r) => n(r, 'budget') === 256)
  return (
    <div className="wrap page">
      <h1>How often is it right?</h1>
      <p className="lede">We froze a protocol, kept eight models from six families hidden, and opened them once. This page reports what the frozen rules did. The application adds checks of its own, reported separately below.</p>
      <section aria-labelledby="gain">
        <h2 id="gain">The one registered comparison <Status kind="confirmed" /></h2>
        <p>With 256 graded answers spread over nine tasks, partial pooling {lossChange(n(main, 'diff'))} against a tuned simple rule. The difference is {plus(n(main, 'diff'))}, with a 90% interval from {plus(n(main, 'lo90'))} to {plus(n(main, 'hi90'))}, and {n(main, 'lineages_favouring_a')} of {n(main, 'lineages')} model families in favour. The interval describes these six families. It does not cover every future model.</p>
        <p>Pooling approved {pct(n(p, 'switch_rate'))} of the switches it was asked about, ruled out {pct(n(p, 'keep_rate'))} and gave no verdict on the rest. {of(p)} approvals were harmful, and it found {pct(n(p, 'safe_pairs_captured'))} of the safe switches. <Status kind="descriptive" /></p>
        <p>Against the plain rule, pooling {lossChange(n(plain, 'diff'))}. <Status kind="exploratory" /> The two compared rules differ both in how they estimate and in how much margin they ask for, so this test cannot say which of the two made the difference. That is why the application shows both rules for every task.</p>
        <Table caption="The three frozen rules" rows={RULES} columns={[{ head: 'Rule', cell: (x) => x.label }, { head: 'Estimate', cell: (x) => (x.value === 'paired-pool' ? 'Your answers, other tasks and earlier models' : 'Your paired answers alone') }, { head: 'Margin, in standard deviations', num: true, cell: (x) => caution[x.value]!.toFixed(2) }, { head: 'How the margin was set', cell: (x) => (x.value === 'simple-certified' ? 'Fixed: one-sided 90% under a normal curve' : 'Tuned on development models') }, { head: 'Decision loss at 256', num: true, cell: (x) => n(at(x.value), 'decision_loss').toFixed(3) }]} />
      </section>
      <p>These are public benchmark questions answered by small open models. Nothing here has been tested on real business traffic, and the new model was assumed to be cheaper.</p>

      <Figure title="More evidence turns silence into decisions" status="descriptive" note={<>Shown: {chosen}. {from('reliability')}</>}
        table={{ caption: 'Decisions by number of graded answers', rows: rel, columns: [{ head: 'Answers', cell: (r) => int(n(r, 'budget')) }, { head: 'Safe switch', num: true, cell: (r) => pct(safe(r), 1) }, { head: 'Harmful switch', num: true, cell: (r) => pct(n(r, 'harmful_switch'), 1) }, { head: 'Undecided', num: true, cell: (r) => pct(n(r, 'abstain_rate'), 1) }, { head: 'Keep', num: true, cell: (r) => pct(n(r, 'keep_rate'), 1) }, { head: 'Safe switches found', num: true, cell: (r) => pct(n(r, 'safe_pairs_captured'), 1) }] }}>
        <Choice label="Rule shown in this chart and the three marked “chosen rule”" value={rule} options={RULES} onChange={setRule} />
        <Stack label="Decisions by number of graded answers" format={(v) => pct(v)} rows={rel.map((r) => ({ label: `${int(n(r, 'budget'))} answers`, end: `${of(r)} approvals harmful`, parts: [{ label: 'Safe switch', value: safe(r), color: 'var(--switch)' }, { label: 'Harmful switch', value: n(r, 'harmful_switch'), color: '#b3261e' }, { label: 'Undecided', value: n(r, 'abstain_rate'), color: '#e9d9b4', hatch: true }, { label: 'Keep', value: n(r, 'keep_rate'), color: 'var(--keep)' }] }))} />
        <ul className="legend"><li><i style={{ background: 'var(--switch)' }} />Safe switch</li><li><i style={{ background: '#b3261e' }} />Harmful switch</li><li><i className="hatch" style={{ background: '#e9d9b4' }} />Undecided</li><li><i style={{ background: 'var(--keep)' }} />Keep</li></ul>
      </Figure>

      <div className="two">
        <Figure title="Below about 64 answers, testing changes almost nothing" status="descriptive" note={<>Decision loss charges 1 for a harmful switch and 0.25 for a safe one missed. Lower is better. {from('reliability')}</>}
          table={{ caption: 'Decision loss', rows: line('paired-pool'), columns: [{ head: 'Answers', cell: (r) => int(r[0]) }, { head: 'Partial pooling', num: true, cell: (r) => r[1].toFixed(3) }, { head: 'Tuned simple rule', num: true, cell: (r) => line('simple').find((x) => x[0] === r[0])?.[1].toFixed(3) }, { head: 'Plain rule', num: true, cell: (r) => line('simple-certified').find((x) => x[0] === r[0])?.[1].toFixed(3) }, { head: 'Never switch', num: true, cell: (r) => line('always-keep').find((x) => x[0] === r[0])?.[1].toFixed(3) }] }}>
          <Lines label="Decision loss by graded answers for four rules" xName="graded answers" x={int} y={(v) => v.toFixed(2)} mark={256} series={[{ label: 'Never switch', color: 'var(--ink-2)', dash: true, points: line('always-keep') }, { label: 'Tuned simple rule', color: COLOURS.simple!, points: line('simple') }, { label: 'Plain rule', color: 'var(--plain)', points: line('simple-certified') }, { label: 'Partial pooling', color: 'var(--pooled)', points: line('paired-pool') }]} />
          <Legend items={[{ label: 'Partial pooling', color: 'var(--pooled)' }, { label: 'Plain rule', color: 'var(--plain)' }, { label: 'Tuned simple rule', color: COLOURS.simple! }, { label: 'Never switch', color: 'var(--ink-2)', dash: true }]} />
        </Figure>
        <section className="aside" aria-labelledby="app">
          <h2 id="app">What the application itself would have done <Status kind="exploratory" /></h2>
          <p>The application is stricter than the frozen rule. It wants four shared answers on a task, checks each history on models left out, drops a history that does not fit, and assumes at least one disagreement.</p>
          <p>We replayed the same graded answers through all of that, with a cheaper new model. At 256 answers it approved {int(n(app(256), 'approved'))} times, {int(n(app(256), 'approved_harmful'))} of them harmful, with a decision loss of {n(app(256), 'decision_loss').toFixed(3)}. The frozen rule had {n(app(256, 'frozen pooling'), 'decision_loss').toFixed(3)}. Without any history it had {n(app(256, 'application without history'), 'decision_loss').toFixed(3)}.</p>
          <p>These models had already been seen, so this describes the difference and confirms nothing.</p>
        </section>
      </div>

      <Figure title="Close calls often stay open, even after 512 answers" status="exploratory" note={<>Chosen rule: {chosen}. All graded answers go to one task here. {from('distance')}</>}
        table={{ caption: 'Outcome by true distance from the 5-point limit', rows: dist, columns: [{ head: 'True gap, in points', cell: (r) => DISTANCE[String(r.distance)] }, { head: 'Right', num: true, cell: (r) => pct(n(r, 'right')) }, { head: 'Undecided', num: true, cell: (r) => pct(1 - n(r, 'right') - n(r, 'wrong')) }, { head: 'Wrong', num: true, cell: (r) => pct(n(r, 'wrong'), 1) }, { head: 'Cases', num: true, cell: (r) => int(n(r, 'units')) }] }}>
        <Choice label="Graded answers on the task" value={budget} options={[64, 128, 256, 512].map((v) => ({ value: v, label: String(v) }))} onChange={setBudget} />
        <Stack label="Share settled correctly by distance from the limit" format={(v) => pct(v)} rows={dist.map((r) => ({ label: DISTANCE[String(r.distance)]!, parts: [{ label: 'Right', value: n(r, 'right'), color: 'var(--pooled)' }, { label: 'Undecided', value: 1 - n(r, 'right') - n(r, 'wrong'), color: '#e9d9b4', hatch: true }, { label: 'Wrong', value: n(r, 'wrong'), color: '#b3261e' }] }))} />
        <ul className="legend"><li><i style={{ background: 'var(--pooled)' }} />Right</li><li><i className="hatch" style={{ background: '#e9d9b4' }} />Undecided</li><li><i style={{ background: '#b3261e' }} />Wrong</li></ul>
      </Figure>

      <Figure title="It worked for some model families and not others" status="exploratory" note={<>Chosen rule: {chosen}, at 256 answers. Small counts matter here: a family with few approvals can look very good or very bad by chance. {from('by_lineage')}</>}
        table={{ caption: 'Results by model family at 256 answers', rows: fam, columns: [{ head: 'Family', cell: (r) => FAMILY[String(r.family)] }, { head: 'Tasks where it was harmful', num: true, cell: (r) => pct(n(r, 'base_harm')) }, { head: 'Approved', num: true, cell: (r) => pct(n(r, 'switch_rate'), 1) }, { head: 'Harmful approvals', num: true, cell: (r) => (n(r, 'approved') ? of(r) : 'none approved') }, { head: 'Safe switches found', num: true, cell: (r) => pct(n(r, 'safe_pairs_captured')) }, { head: 'Decision loss', num: true, cell: (r) => n(r, 'decision_loss').toFixed(3) }, { head: 'Never switch', num: true, cell: (r) => n(t.by_lineage!.find((x) => x.method === 'always-keep' && x.budget === 256 && x.family === r.family), 'decision_loss').toFixed(3) }] }}>
        <Stack label="Decisions by model family" format={(v) => pct(v)} rows={fam.map((r) => ({ label: FAMILY[String(r.family)]!, end: n(r, 'approved') ? `${of(r)} approvals harmful` : 'none approved', parts: [{ label: 'Safe switch', value: safe(r), color: 'var(--switch)' }, { label: 'Harmful switch', value: n(r, 'harmful_switch'), color: '#b3261e' }, { label: 'Undecided', value: n(r, 'abstain_rate'), color: '#e9d9b4', hatch: true }, { label: 'Keep', value: n(r, 'keep_rate'), color: 'var(--keep)' }] }))} />
      </Figure>

      <Figure title="Failed calls on the current model cause harm" status="synthetic" note={<>Chosen rule: {chosen}. Share of runs that harm at least one task when failures are scored as wrong answers. Failures were added artificially. This is why Switchboard refuses a verdict above 2% failures on either side. {from('stress_current')}</>}
        table={{ caption: 'Runs with a harmed task', rows: stress, columns: [{ head: 'Damage', cell: (r) => r.label }, { head: 'Runs that harm a task', num: true, cell: (r) => pct(r.value, 1) }, { head: 'Also', cell: (r) => r.sub }] }}>
        <Bars label="Share of runs that harm a task" rows={stress} format={(v) => pct(v)} />
      </Figure>

      <section aria-labelledby="econ">
        <h2 id="econ">Does it pay?</h2>
        <p>That depends on your prices, your volume and what a graded answer costs you, so this page gives no figure. The research did include a cost study, but part of its source data has unclear terms of reuse, and its results are left out of this release. <a href="#/scenarios">Scenarios</a> works it out from your own numbers, and shows an invented example until you enter them.</p>
      </section>

      <section aria-labelledby="neg">
        <h2 id="neg">What did not work</h2>
        <ul className="notes">
          <li><strong>An overall quality limit.</strong> Withdrawing switches to protect the whole workload cut breaches only from {pct(Number(p1b.breach_rate_without), 2)} to {pct(Number(p1b.breach_rate_with), 2)}. We had asked for half, so it is only a warning. <Status kind="development" /></li>
          <li><strong>Ignoring a history that looks wrong.</strong> The safety check fired in {pct(n(limit, 'fires'), 1)} of runs at 256 answers, and falling back to the plain rule {n(limit, 'with_fallback') > n(limit, 'pooled_loss') ? 'was worse there' : 'was no worse there'} ({n(limit, 'with_fallback').toFixed(4)} against {n(limit, 'pooled_loss').toFixed(4)}). We kept it as protection against a history that is too hopeful. <Status kind="development" /></li>
          <li><strong>Stopping early.</strong> A sequential test with a proven error limit found only {pct(n(at('seq-betting'), 'safe_pairs_captured'))} of safe switches at 256 answers, against {pct(n(p, 'safe_pairs_captured'))} for pooling. <Status kind="descriptive" /></li>
          <li><strong>Pooling is too sure of itself with few answers.</strong> A range built to hold 80%, widened for noise in the reference answers, held the reference {pct(cover(16))} of the time at 16 answers and {pct(cover(256))} at 256. The band used for decisions is narrower and was never meant to hold 80%. <Status kind="descriptive" /> A likely reason is a history that was too pessimistic about these models. <Status kind="exploratory" /></li>
          <li><strong>Better estimates.</strong> With few answers, pooling nearly halves the estimation error, yet the decisions barely change, because neither method is sure enough to act. <Status kind="exploratory" /></li>
        </ul>
        <p className="note">The source files named on this page belong to the research project. They are not part of the download, which holds only the figures shown here.</p>
        <p className="note">{q.data.attribution} Protocol fingerprint: <code className="hash">{q.data.protocol_sha256}</code></p>
      </section>
    </div>
  )
}
