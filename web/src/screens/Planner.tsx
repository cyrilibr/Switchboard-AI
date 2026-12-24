import { useState } from 'react'
import client from '#client'
import { Stack } from '../charts'
import { big, int, pct, plural, usd } from '../format'
import { useAsync } from '../hooks'
import { Choice, Loading, NumberField, Table, Trouble, Updating, Verdict } from '../ui'
import { Failed, useWorkspace } from '../workspace'
import type { PlanStep, PlanTask } from '../types'

const STEPS = [16, 32, 64, 128, 256, 512]
const FIRST = 8

export function Planner() {
  const { settings: s, set, result, version } = useWorkspace()
  const [extra, setExtra] = useState(128)
  const [all, setAll] = useState(false)
  const plan = useAsync(s && result.data ? (signal) => client.plan(s, signal) : null, version, 120)
  if (!s || !plan.data || plan.error || result.error) return <div className="wrap page"><h1>Evidence planner</h1>{result.error ? <Failed /> : plan.error ? <Trouble error={plan.error} retry={plan.retry} /> : <Loading what="the plan" />}</div>
  const open = plan.data.tasks.filter((t) => t.verdict === 'insufficient')
  const settled = plan.data.tasks.filter((t) => t.verdict !== 'insufficient')
  const at = (t: PlanTask) => t.steps!.find((x) => x.extra_labels === extra)!
  return (
    <div className="wrap page" aria-busy={!plan.fresh}>
      <h1>Is more evidence worth buying?</h1>
      <p className="lede">{open.length ? `${plural(open.length, 'task is', 'tasks are')} undecided. Grading more answers costs money now and may still not settle them.` : 'Every task is settled at your current limits. More answers would only confirm what you know.'}</p>
      <div className="setup">
        <NumberField label="Price per graded answer" before="$" value={s.label_price} empty="unknown" max={1e6} onChange={(v) => set({ label_price: v })} hint="Assumed. This usually dominates the cost." />
        <NumberField label="Requests per month" value={s.monthly_requests} onChange={(v) => v !== null && set({ monthly_requests: v })} hint="Assumed." />
        <NumberField label="Months the switch would last" value={s.months} min={1} max={120} onChange={(v) => v !== null && set({ months: v })} hint="Until you expect to choose again." />
        <Choice label="Current model's answers to new items" value={s.incumbent_graded ? 'yes' : 'no'} options={[{ value: 'yes', label: 'Already graded' }, { value: 'no', label: 'Must be graded too' }]} onChange={(v) => set({ incumbent_graded: v === 'yes' })} />
      </div>
      <Choice label="Extra graded answers per task" value={extra} options={STEPS.map((n) => ({ value: n, label: String(n) }))} onChange={setExtra} />
      <Updating on={!plan.fresh} />

      {(all ? open : open.slice(0, FIRST)).map((t) => {
        const priced = t.message === null, now = t.steps && at(t)
        const words = priced ? { up: 'Switch approved', down: 'Switch ruled out', open: 'Still undecided' } : { up: 'Quality passes', down: 'Quality fails', open: 'Quality still open' }
        const ups = (x: PlanStep) => (priced ? x.chance_switch : x.chance_quality)
        return (
        <section key={t.task} className="plan" aria-labelledby={`p-${t.task}`}>
          <header><h2 id={`p-${t.task}`}>{t.task}</h2><Verdict v={t.verdict} /></header>
          {t.message && <p className="notice">{t.message}</p>}
          {t.steps && now && (
            <div className="planbody">
              <div>
                <p className="reading">{priced ? <>With {extra} more answers, there is a <b>{pct(now.chance_switch)}</b> chance of approving the switch, <b>{pct(now.chance_keep)}</b> of ruling it out, and <b>{pct(now.chance_unsettled)}</b> of still not knowing.{now.chance_quality - now.chance_switch > 0.005 && ` Quality alone would pass with ${pct(now.chance_quality)}. In the other cases the switch would not save money.`}</> : <>With {extra} more answers, quality alone has a <b>{pct(now.chance_quality)}</b> chance of passing your limit.</>}</p>
                <Stack label={`Forecast for ${t.task} by number of extra answers`} format={(v) => pct(v)} rows={t.steps.map((x) => ({ label: `+${x.extra_labels}`, parts: [{ label: words.up, value: ups(x), color: 'var(--switch)' }, { label: words.open, value: Math.max(1 - ups(x) - x.chance_keep, 0), color: '#e9d9b4', hatch: true }, { label: words.down, value: x.chance_keep, color: 'var(--keep)' }] }))} />
                <ul className="legend"><li><i style={{ background: 'var(--switch)' }} />{words.up}</li><li><i className="hatch" style={{ background: '#e9d9b4' }} />{words.open}</li><li><i style={{ background: 'var(--keep)' }} />{words.down}</li></ul>
              </div>
              <div>
                <Table caption={`Cost and return for ${t.task}`} rows={t.steps} columns={[{ head: 'Answers', cell: (x) => `+${x.extra_labels}` }, { head: 'Cost', num: true, cell: (x) => usd(x.spend) }, { head: 'Requests to pay back', num: true, cell: (x) => (x.break_even_requests !== null ? big(x.break_even_requests) : x.never_pays_back ? 'Never' : 'Unknown') }, { head: 'Expected return', num: true, cell: (x) => <span className={x.expected_net !== null && x.expected_net < 0 ? 'loses' : undefined}>{usd(x.expected_net, 0)}</span> }]} />
                <p className="note">{now.expected_net === null ? (priced ? 'Enter a price per graded answer to see whether testing pays.' : t.now === 0 ? 'Whether testing pays stays unknown until both models have graded answers on the same items.' : 'Whether testing pays stays unknown until every price is entered.') : now.expected_net < 0 ? `At ${usd(s.label_price, 2)} an answer, ${extra} more are not expected to pay back within ${plural(s.months, 'month')}.` : `On average, ${extra} more answers would earn ${usd(now.expected_net, 0)} after their own cost over ${plural(s.months, 'month')}. Any single test can still lose its whole cost.`} "Requests to pay back" counts requests on this task only, and assumes the switch is approved and quality is as estimated today.</p>
              </div>
            </div>
          )}
        </section>
        )
      })}
      {open.length > FIRST && <p><button type="button" className="second" aria-expanded={all} onClick={() => setAll(!all)}>{all ? `Show the first ${FIRST} undecided tasks` : `Show all ${open.length} undecided tasks`}</button></p>}
      {settled.length > 0 && <section aria-labelledby="settled"><h2 id="settled">Already settled</h2><Table caption="Settled tasks" hideCaption rows={settled} columns={[{ head: 'Task', cell: (t) => t.task }, { head: 'Verdict', cell: (t) => <Verdict v={t.verdict} /> }, { head: 'Shared answers', num: true, cell: (t) => int(t.now) }, { head: 'Reason', cell: (t) => t.reason_title }]} /></section>}
      <section aria-labelledby="how"><h2 id="how">How far to trust this forecast</h2><p>The forecast starts from the estimate the decision uses today, including what your other tasks taught it, and assumes it is honest about its own uncertainty. It also assumes that the two models keep disagreeing as often as now and that the same rule goes on deciding. Nobody has checked these chances against later outcomes. If the graded items do not resemble your real traffic, or calls are failing, no number of extra answers fixes that. In our research, when the true gap was within 5 points of the limit, 512 answers on one task still left many cases open.</p></section>
    </div>
  )
}
