import { expect, test } from 'vitest'
import client from '../src/client.demo'
import data from '../src/demo.json'
import { breakEven, evaluate, plan, planTask, pooled, type Prior } from '../src/engine'
import type { Estimate, Plan, Result, Round, Settings, VerdictName } from '../src/types'
import file from './parity.json'
import { same } from './same'

type Counts = { n: number; sum_diff: number; sum_abs: number }
type Costs = { incumbent: number | null; challenger: number | null }
const cases = file as unknown as {
  decisions: { settings: Settings; result: Result; plan: Plan }[]; other_task: { settings: Settings; result: Result; plan: Plan }[]; rounds: { case: string; spend: number[]; choice: VerdictName; views: Round[] }[]
  units: { pooled: { prior: Prior; counts: Record<string, Counts>; floor: number; out: Estimate }[]; plans: { now: Estimate; noise: number; cost: Costs; settings: Settings; out: unknown[] }[]; break_even: { spend: number | null; gain: number | null; out: number | null }[] }
}

test('the comparison itself catches what it must', () => {
  const good = { a: 0.1, b: { verdict: 'switch', list: [1, 2] } }
  same(good, structuredClone(good), 'x')
  for (const bad of [{ ...good, a: NaN }, { ...good, a: Infinity }, { ...good, a: 0.10001 }, { ...good, a: null }, { b: good.b }, { ...good, extra: 1 }, { ...good, b: { ...good.b, verdict: 'keep' } }, { ...good, b: { ...good.b, unexpected: 'switch' } }, { ...good, b: { ...good.b, list: [1] } }, { ...good, b: { ...good.b, list: [1, 2, 3] } }])
    expect(() => same(bad, good, 'x'), JSON.stringify(bad)).toThrow()
  expect(() => same({ a: NaN }, { a: NaN }, 'x')).toThrow()
})
/** Left out on both sides: `inputs` and `input_sha256`, which only a saved record needs, and the policy fields that cannot be set on the page. */
test('decisions, explanations, money and sensitivity match the Python engine', () => {
  expect(cases.decisions.length).toBeGreaterThan(100)
  cases.decisions.forEach((c, i) => {
    const { task_floor, overall_floor } = c.result.policy
    same(evaluate(c.settings), { ...c.result, policy: { task_floor, overall_floor } }, `decision ${i}`)
  })
})
test('evidence plans match the Python engine', () => cases.decisions.forEach((c, i) => same(plan(c.settings), c.plan, `plan ${i}`)))
test('a task that only shares its name with one in the history uses the plain rule, as in the Python engine', () => {
  const versions = data.task_versions as Record<string, string>, own = versions['Policy answers']!
  const task = (s: Settings) => evaluate(s).tasks.find((t) => t.task === 'Policy answers')!
  const first = cases.other_task[0]!.settings
  expect(task(first).used!.method).toBe('pooled')
  try {
    versions['Policy answers'] = 'another rubric'
    cases.other_task.forEach((c, i) => {
      const { task_floor, overall_floor } = c.result.policy
      same(evaluate(c.settings), { ...c.result, policy: { task_floor, overall_floor } }, `decision ${i}`)
      same(plan(c.settings), c.plan, `plan ${i}`)
    })
    expect([task(first).used!.method, task(first).notes.map((n) => n.code).includes('prior_other_task')]).toEqual(['plain', true])
    delete versions['Policy answers']
    expect(task(first).used!.method).toBe('plain')
  } finally { versions['Policy answers'] = own }
})
test('situations the example cannot show match the Python engine', () => {
  const u = cases.units
  expect([u.pooled.length > 2, u.plans.length > 50, u.break_even.length > 10]).toEqual([true, true, true])
  u.pooled.forEach((c, i) => same(pooled(c.prior, c.counts, c.floor).of.u, c.out, `pooled ${i}`))
  u.plans.forEach((c, i) => same(planTask(c.now, c.noise, c.cost, 0.05, c.settings), c.out, `forecast ${i}`))
  u.break_even.forEach((c) => same(breakEven(c.spend, c.gain), c.out, `break-even of ${c.spend} at ${c.gain}`))
  expect(breakEven(0.07, 0.01)).toBe(7)
})
test('challenge rounds match the server, and hide the same things until the player commits', async () => {
  for (const c of cases.rounds) {
    const s = c.views[0]!.settings
    const mine = [await client.start(c.case, s)]
    for (const n of c.spend) mine.push(await client.probe(mine[0]!.id, n))
    mine.push(await client.commit(mine[0]!.id, c.choice))
    c.views.forEach((v, i) => same({ ...mine[i]!, id: '' }, { ...v, id: '' }, `${c.case} view ${i}`))
    await expect(client.probe(mine[0]!.id, 16)).rejects.toThrow('already committed')
  }
})
