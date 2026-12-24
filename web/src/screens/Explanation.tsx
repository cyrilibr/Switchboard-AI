import { useEffect, useRef } from 'react'
import { RangePlot, scaleFor } from '../RangePlot'
import { WORD, int, pct, plural, points, signed, usd } from '../format'
import { Figure, Loading, Notes, Stats, Updating, Verdict } from '../ui'
import { Stack } from '../charts'
import { Failed, useWorkspace } from '../workspace'
import { explainLink } from './Decision'
import type { Estimate } from '../types'

export function Explanation({ task }: { task?: string }) {
  const { result } = useWorkspace()
  const r = result.data
  const list = useRef<HTMLUListElement>(null)
  const ready = r !== null
  useEffect(() => {
    const row = list.current, here = row?.querySelector<HTMLElement>('[aria-current]')
    if (row && here) row.scrollLeft = here.offsetLeft - row.offsetLeft - 12
  }, [task, ready])
  if (!r || result.error) return <div className="wrap page"><h1>Decision explanation</h1>{result.error ? <Failed /> : <Loading what="the decision" />}</div>
  const t = r.tasks.find((x) => x.task === task) ?? r.tasks[0]!
  const before: Estimate | null = t.prior && { method: 'pooled', mean: t.prior.mean, sd: t.prior.sd, low: t.prior.mean - t.prior.sd, high: t.prior.mean + t.prior.sd, verdict: 'insufficient' }
  const floor = r.policy.task_floor
  const pulled = before && t.plain && t.pooled && (t.pooled.mean > Math.max(before.mean, t.plain.mean) || t.pooled.mean < Math.min(before.mean, t.plain.mean))
  const scale = scaleFor([before, t.plain, t.pooled], floor)
  const steps: { label: string; about: string; e: Estimate | null; color: string }[] = [
    ...(before ? [{ label: 'Before testing', about: `What ${r.prior.message.replace(/ from evidence.*/, '')} suggest about a newcomer`, e: before, color: 'var(--ink-2)' }] : []),
    { label: 'Your answers alone', about: `${plural(t.counts.n, 'shared answer')}, plain rule`, e: t.plain, color: 'var(--plain)' },
    ...(t.pooled ? [{ label: 'All evidence', about: 'Partial pooling, which decides here. It also uses your other tasks', e: t.pooled, color: 'var(--pooled)' }] : []),
  ]
  const c = t.counts
  const same = c.n - c.better - c.worse
  const rate = (failed: number, calls: number) => `${int(failed)} of ${int(calls)} (${pct(calls ? failed / calls : 0, 1)})`
  return (
    <div className="wrap page split">
      <nav className="tasklist" aria-label="Tasks">
        <ul ref={list}>{r.tasks.map((x) => <li key={x.task}><a href={explainLink(x.task)} aria-current={x.task === t.task ? 'page' : undefined}><b>{x.task}</b><Verdict v={x.verdict} /></a></li>)}</ul>
      </nav>
      <article aria-busy={!result.fresh}>
        <Updating on={!result.fresh} />
        {task && task !== t.task && <p className="notice">{task} is not part of the current decision, because its share is zero or this file does not have it.</p>}
        <h1>{t.task}: {WORD[t.verdict].toLowerCase()}</h1>
        <p className="lede">{t.why}</p>
        <p><strong>What would change this.</strong> {t.change}</p>

        <Figure title="How the estimate was reached" table={{ caption: 'Estimates in points, new model minus current', rows: steps, columns: [{ head: 'Step', cell: (x) => x.label }, { head: 'Estimate', num: true, cell: (x) => (x.e ? signed(x.e.mean) : 'none') }, { head: 'From', num: true, cell: (x) => (x.e ? signed(x.e.low) : '') }, { head: 'To', num: true, cell: (x) => (x.e ? signed(x.e.high) : '') }] }}
          note={`The dark line is your limit of ${points(floor)} worse. The shaded side is more loss than you accept. The thin line marks no difference. Each bar is the range its rule uses to decide, not a promise that the truth lies inside.${pulled ? ' The last estimate lies outside the first two because this model did ' + (t.pooled!.mean > before!.mean ? 'better' : 'worse') + ' than expected on your other tasks.' : ''}`}>
          <div className="belief">{steps.map((x) => <div key={x.label}><span><b>{x.label}</b><small>{x.about}</small></span><RangePlot e={x.e} floor={floor} scale={scale} color={x.color} h={46} /><span className="num">{x.e ? `${signed(x.e.mean)} points` : 'No estimate'}</span></div>)}</div>
        </Figure>

        <section aria-labelledby="rules">
          <h2 id="rules">Two rules, side by side</h2>
          <div className="rules">
            <div><h3>Partial pooling</h3>{t.pooled ? <><Verdict v={t.pooled.verdict} /><p>Combines your answers on every task with what is known about earlier models. Its range is one standard deviation either way, a width that was tuned on earlier models. It is not a 90% range.</p></> : <p>Not used on this task. {(t.notes.find((n) => n.code.startsWith('prior_other')) ?? (r.prior.id === null ? null : r.notes.find((n) => n.code === 'no_prior' || n.code === 'prior_mismatch')))?.text ?? r.prior.message}</p>}</div>
            <div><h3>Plain rule</h3>{t.plain ? <><Verdict v={t.plain.verdict} /><p>Uses only your paired answers. Each end of its range is an approximate one-sided 90% threshold. With few disagreements it can be too sure: a rare serious loss may not have shown up yet.</p></> : <p>No verdict. The evidence did not pass its checks.</p>}</div>
          </div>
          <p className="note">These verdicts look at quality only. Price and data checks come on top and can change the final answer.</p>
        </section>

        <Figure title="Where the two models differ" table={{ caption: 'Paired answers', rows: [['New model better', c.better], ['Same result', same], ['New model worse', c.worse], ['Current model failed', c.incumbent_failed], ['New model failed', c.challenger_failed], ['Missing on one side', c.missing]] as [string, number][], columns: [{ head: 'Outcome', cell: (x) => x[0] }, { head: 'Items', num: true, cell: (x) => int(x[1]) }] }}
          note="These are counts of items. The verdict also weighs how large each difference is, which matters when answers earn part scores.">
          {c.n > 0 ? <Stack label={`${int(c.better)} better, ${int(same)} the same, ${int(c.worse)} worse`} format={int} rows={[{ label: 'Shared answers', parts: [{ label: 'New model better', value: c.better, color: 'var(--pooled)' }, { label: 'Same result', value: same, color: '#dbe4de', pale: true }, { label: 'New model worse', value: c.worse, color: 'var(--plain)' }] }]} /> : <p>No shared answers to compare.</p>}
          {c.n > 0 && <ul className="legend"><li><i style={{ background: 'var(--pooled)' }} />New model better: {int(c.better)}</li><li><i style={{ background: '#dbe4de' }} />Same result: {int(same)}</li><li><i style={{ background: 'var(--plain)' }} />New model worse: {int(c.worse)}</li></ul>}
        </Figure>

        <section aria-labelledby="quality">
          <h2 id="quality">Data and cost</h2>
          <Stats items={[
            { label: 'Failed calls', value: `${rate(c.incumbent_failed, c.incumbent_calls)} and ${rate(c.challenger_failed, c.challenger_calls)}`, sub: 'Current and new model, each out of its own calls. Above 2% on either side, no switch or quality verdict is given.' },
            { label: 'Unreadable answers', value: `${int(c.unparsed_incumbent)} and ${int(c.unparsed_challenger)}`, sub: 'Counted as wrong.' },
            { label: 'Cost per request', value: t.cost.incumbent === null && t.cost.challenger === null ? 'Unknown' : `${usd(t.cost.incumbent)} and ${usd(t.cost.challenger)}`, sub: t.cost.saving === null ? 'Enter prices on the decision page. Nothing is assumed in the meantime.' : `Current and new model, from ${t.cost.basis.incumbent === t.cost.basis.challenger ? t.cost.basis.incumbent : `${t.cost.basis.incumbent} and ${t.cost.basis.challenger}`}. "Listed" and "entered" are prices, "logged" is what the file recorded.` },
          ]} />
          <Notes notes={t.notes} />
        </section>
      </article>
    </div>
  )
}
