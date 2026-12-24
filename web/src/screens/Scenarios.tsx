import { useEffect, useState } from 'react'
import client from '#client'
import { Lines } from '../charts'
import { big, int, names, pct, points, usd } from '../format'
import { useAsync, useWidth } from '../hooks'
import { Check, Details, Figure, Legend, Loading, NumberField, Slider, Table, Trouble, Updating, Verdict } from '../ui'
import { Failed, useWorkspace } from '../workspace'
import { PriceFields, priceMissing } from './Decision'
import type { Result, Settings } from '../types'

const more = (n: number) => (Math.round(n) === 0 ? 'no change' : `${int(Math.abs(n))} ${n > 0 ? 'more' : 'fewer'}`)

export function Scenarios() {
  const { settings: base, set: apply, result, version } = useWorkspace()
  const [patch, setPatch] = useState<Partial<Settings>>({})
  useEffect(() => setPatch({}), [base?.evidence_id])
  const s = base && { ...base, ...patch }
  const what = useAsync(s && result.data ? (signal) => client.evaluate(s, signal) : null, `${version} ${JSON.stringify(patch)}`, 90)
  const a = result.data
  const b = what.data?.settings.evidence_id === s?.evidence_id ? what.data : null
  if (!s || !a || !b || result.error) return <div className="wrap page"><h1>Scenario analysis</h1>{result.error ? <Failed /> : what.error ? <><Trouble error={what.error} retry={what.retry} /><p><button type="button" className="second" onClick={() => setPatch({})}>Reset the scenario</button></p></> : <Loading what="the scenario" />}</div>
  const fresh = result.fresh && what.fresh
  const set = (p: Partial<Settings>) => setPatch((old) => ({ ...old, ...p }))
  const changed = Object.keys(patch).length > 0
  // Every task in the file, also the ones set to zero, with the weights exactly as they are used.
  const shares = s.shares ?? b.mix
  const total = Object.values(shares).reduce((x, y) => x + y, 0)
  // Either answer can lack a task, because a task without a share is left out of it.
  const flips = Object.keys(b.mix).map((task) => { const [was, is] = [a, b].map((r) => r.tasks.find((t) => t.task === task)); return { task, was, is } }).filter((f) => f.was?.verdict !== f.is?.verdict)
  const months = Array.from({ length: 13 }, (_, i) => (i * s.months) / 12)
  const over = (r: Result) => (r.economics.monthly_net === null || r.economics.upfront === null ? null : r.economics.monthly_net * s.months - r.economics.upfront)
  const path = (r: Result): [number, number][] => (r.economics.monthly_net === null || r.economics.upfront === null ? [] : months.map((m) => [m, r.economics.monthly_net! * m - r.economics.upfront!]))
  const rows: [string, (r: Result) => string][] = [
    ['Tasks switched', (r) => `${r.tasks.filter((t) => t.verdict === 'switch').length} of ${r.tasks.length}`], ['Net saving a month', (r) => usd(r.economics.monthly_net)], ['Cost of evaluation', (r) => usd(r.economics.upfront)],
    [`Net over ${s.months} months`, (r) => usd(over(r))], ['Pays back after', (r) => (r.economics.never_pays_back ? 'Never' : r.economics.break_even_requests === null ? 'Unknown' : `${big(r.economics.break_even_requests)} requests`)],
    ['Wrong answers a month', (r) => (r.tasks.some((t) => t.verdict === 'switch') ? `${more(r.economics.extra_errors_per_month)}, cautious case ${more(r.economics.extra_errors_per_month_cautious)}` : 'no change')], ['Undecided tasks could save, a month', (r) => usd(r.economics.missed_undecided)], ['Rejected tasks could save, a month', (r) => usd(r.economics.missed_rejected)],
  ]
  return (
    <div className="wrap page split wide">
      <header>
        <h1>What if things change?</h1>
        <p className="lede" aria-live="polite">{what.error ? 'This scenario could not be worked out.' : !changed ? 'Move a control to compare a scenario with your current decision.' : flips.length ? `This scenario changes the verdict on ${names(flips.map((t) => t.task))}.` : 'The verdicts stay the same. Only the money moves.'}</p>
      </header>
      <form className="controls" aria-label="Scenario settings" onSubmit={(e) => e.preventDefault()}>
        <NumberField label="Requests per month" value={s.monthly_requests} onChange={(v) => v !== null && set({ monthly_requests: v })} hint={`${big(s.monthly_requests * 12)} a year`} />
        <Slider label="Quality limit per task" min={0} max={0.15} step={0.005} value={s.task_floor} format={points} onChange={(v) => set({ task_floor: v })} />
        <Slider label="New model's price after a change" min={0.25} max={4} step={0.05} value={s.challenger_price_multiple} format={(v) => (v === 1 ? 'unchanged' : `${v.toFixed(2)} times today`)} onChange={(v) => set({ challenger_price_multiple: v })} />
        <Slider label="Time the new model is down" min={0} max={0.2} step={0.005} value={s.challenger_outage} format={(v) => pct(v, 1)} onChange={(v) => set({ challenger_outage: v })} hint="Requests go back to the current model meanwhile." />
        <Slider label="New model's calls that need a retry" min={0} max={0.5} step={0.01} value={s.challenger_retry_rate} format={(v) => pct(v)} onChange={(v) => set({ challenger_retry_rate: v })} hint="Each retry is paid for again." />
        <Details summary="Task mix">
          <p className="note">These are weights, scaled to 100%. They start from the shared items in the file. Enter your own request counts. Zero leaves a task out, and one task must stay.</p>
          {Object.keys(b.mix).map((t) => <NumberField key={t} label={t} after={total ? pct((shares[t] ?? 0) / total) : ''} value={shares[t] ?? 0} max={1e6} onChange={(v) => { const n = { ...shares, [t]: v ?? 0 }; if (Object.values(n).some((x) => x > 0)) set({ shares: n }) }} />)}
        </Details>
        <Details summary="Testing and errors">
          <NumberField label="Price per graded answer" before="$" value={s.label_price} empty="unknown" max={1e6} onChange={(v) => set({ label_price: v })} />
          <NumberField label="Graded items to pay for" value={s.planned_labels} empty={`${b.economics.labels} in this file`} max={1e6} onChange={(v) => set({ planned_labels: v === null ? null : Math.round(v) })} hint="Counts cost only. It does not add evidence." />
          <NumberField label="Cost of one extra wrong answer" before="$" value={s.error_cost} max={1e6} onChange={(v) => v !== null && set({ error_cost: v })} hint="Part scores count in proportion." />
          <NumberField label="Months until the next choice" value={s.months} min={1} max={120} onChange={(v) => v !== null && set({ months: v })} />
          <Check label="The current model is already graded" value={s.incumbent_graded} onChange={(v) => set({ incumbent_graded: v })} hint="If not, both models must be run and graded." />
          <Check label="Use the history of known models" value={s.use_history} onChange={(v) => set({ use_history: v, ...(!v && { history_id: null }) })} hint="Off means the plain rule decides everything." />
        </Details>
        <Details key={`prices${s.evidence_id}`} summary="Prices" start={priceMissing(b)}><PriceFields r={b} s={s} set={set} /></Details>
        <div className="actions"><button type="button" disabled={!changed} onClick={() => setPatch({})}>Reset the scenario</button><button type="button" className="second" disabled={!changed || !fresh} onClick={() => { apply(patch); setPatch({}) }}>Use these settings everywhere</button></div>
      </form>
      <div aria-busy={!fresh}>
        <Updating on={!fresh && !what.error} />
        {what.error ? <Trouble error={what.error} retry={what.retry} /> : <>
        <Table caption="Current decision and scenario" hideCaption rows={rows} columns={[{ head: 'Result', cell: (r) => r[0] }, { head: 'Current decision', num: true, cell: (r) => r[1](a) }, { head: 'Scenario', num: true, cell: (r) => <b className={r[1](a) !== r[1](b) ? 'moved' : undefined}>{r[1](b)}</b> }]} />
        {changed && flips.length > 0 && <ul className="flips">{flips.map(({ task, was, is }) => <li key={task}><b>{task}</b>{was ? <Verdict v={was.verdict} /> : <span>Left out</span>}<span>becomes</span>{is ? <Verdict v={is.verdict} /> : <span>Left out</span>}<small>{is?.why ?? 'Its share is zero, so it is not part of this scenario.'}</small></li>)}</ul>}
        {path(b).length > 0 ? (
          <Figure title="Money over time, after paying for the evaluation" table={{ caption: 'Net dollars by month', rows: months, columns: [{ head: 'Month', cell: (m) => m.toFixed(1) }, { head: 'Current decision', num: true, cell: (m) => usd(path(a).find((p) => p[0] === m)?.[1]) }, { head: 'Scenario', num: true, cell: (m) => usd(path(b).find((p) => p[0] === m)?.[1]) }] }} note="Prices, volume and quality are held constant. Real deployments drift.">
            <Lines label="Net dollars over time" series={[{ label: 'Current decision', color: 'var(--ink-2)', dash: true, points: path(a) }, { label: 'Scenario', color: 'var(--pooled)', points: path(b) }]} x={(v) => (Number.isInteger(v) ? String(v) : v.toFixed(1))} y={(v) => (Math.abs(v) >= 10_000 ? `${v < 0 ? '-' : ''}$${Math.round(Math.abs(v) / 1000)}k` : usd(v, 0))} xName="months" />
            <Legend items={[{ label: 'Current decision', color: 'var(--ink-2)', dash: true }, { label: 'Scenario', color: 'var(--pooled)' }]} />
          </Figure>
        ) : <p className="notice">Money over time is unknown because a price or the cost of grading is missing. Enter it in the settings.</p>}
        <Tornado r={b} />
        </>}
      </div>
    </div>
  )
}

/** Moves one input at a time and shows how far the result travels. */
function Tornado({ r }: { r: Result }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const mid = r.economics.net_over_period
  const rows = r.sensitivity.filter((x) => x.low.net !== null && x.high.net !== null).sort((x, y) => Math.abs(y.high.net! - y.low.net!) - Math.abs(x.high.net! - x.low.net!))
  if (mid === null || !rows.length) return null
  const all = rows.flatMap((x) => [x.low.net!, x.high.net!, mid])
  const lo = Math.min(...all, 0), hi = Math.max(...all, 0)
  const x = (v: number) => 4 + ((v - lo) / (hi - lo || 1)) * (w - 8)
  return (
    <Figure title={`What the ${r.economics.months}-month result depends on most`} note="Each input is moved alone. The number of switched tasks can change too, which is why some bars run one way only."
      table={{ caption: 'Sensitivity', rows: r.sensitivity, columns: [{ head: 'Input', cell: (q) => q.input }, { head: 'Lower', cell: (q) => q.low.label }, { head: 'Net', num: true, cell: (q) => usd(q.low.net) }, { head: 'Tasks switched', num: true, cell: (q) => q.low.switched }, { head: 'Higher', cell: (q) => q.high.label }, { head: 'Net', num: true, cell: (q) => usd(q.high.net) }, { head: 'Tasks switched', num: true, cell: (q) => q.high.switched }] }}>
      <div className="tornado">{rows.map((q, i) => (
        <div key={q.input}><span><b>{q.input}</b><small>{q.low.label}: {usd(q.low.net)}. {q.high.label}: {usd(q.high.net)}.</small></span>
          <div ref={i === 0 ? ref : undefined}>{w > 0 && <svg width={w} height="30" aria-hidden="true"><line x1={x(0)} x2={x(0)} y1="0" y2="30" stroke="var(--line)" />{([['low', '#8fb4d9'], ['high', 'var(--pooled)']] as const).map(([k, c]) => <rect key={k} x={Math.min(x(mid), x(q[k].net!))} width={Math.abs(x(mid) - x(q[k].net!))} y="8" height="14" rx="3" fill={c} />)}<line x1={x(mid)} x2={x(mid)} y1="2" y2="28" stroke="var(--ink)" strokeWidth="1.5" /></svg>}</div>
        </div>))}</div>
      <ul className="legend"><li><i style={{ background: '#8fb4d9' }} />Lower value</li><li><i style={{ background: 'var(--pooled)' }} />Higher value</li><li>Dark line: {usd(mid)}, as set</li></ul>
    </Figure>
  )
}
