import { expect, test } from 'vitest'
import { clean, csv, rubricVersion, signTest, summary, type Case, type Setup } from '../src/advisor/arena'
import { evenOutput, monthly, payback } from '../src/advisor/costs'
import { DATA, model, range } from '../src/advisor/data'
import { suggest } from '../src/advisor/intent'
import { FRESH, newRequest, readStack } from '../src/advisor/state'
import { sizes } from '../src/screens/Models'

const setup: Setup = { task: 'Coding', rubric: 'It runs.', a: { name: 'A "one", x', provider: 'P', checkpoint: '' }, b: { name: 'B', provider: '', checkpoint: 'r1' } }
const of = (a: Case['a'], b: Case['b'], prefer: Case['prefer'], i = 1): Case => ({ id: `c${i}`, date: '2026-12-24', a, b, prefer })

test('a failed call is not a wrong answer, and ties take no side', () => {
  const r = summary([of('right', 'wrong', 'a'), of('partly', 'partly', 'same'), of('failed', 'right', null)])
  expect(r).toMatchObject({ both: 2, failed: { a: 1, b: 0 }, score: { a: 0.75, b: 0.25 }, a: 1, b: 0, same: 1 })
  expect(summary([of('failed', 'right', null)]).score).toEqual({ a: null, b: null })
})
test('the sign test is exact', () => {
  for (const [a, b, chance] of [[5, 0, 0.0625], [6, 0, 0.03125], [3, 3, 1], [0, 0, 1], [8, 2, 0.109375]] as const) expect(signTest(a, b)).toBeCloseTo(chance, 12)
  expect(signTest(600, 500)).toBeCloseTo(0.0028195449914364, 14) // worked out with whole numbers in Python
  for (const n of [538, 550, 5000]) expect(signTest(n, n)).toBe(1)
})
test('the exported rows follow the import format', () => {
  const lines = csv({ setup, cases: [of('right', 'failed', null), of('partly', 'wrong', 'a', 2)] }).trim().split('\n')
  expect(lines).toHaveLength(5)
  expect(lines[1]).toMatch(/^"c1","Coding","arena-[0-9a-f]{8}","A ""one"", x",.*"correct","1"$/)
  expect(lines[2]).toMatch(/"failed_call",""$/)
  expect(clean('=HYPERLINK("x")\n\u0000')).toBe('HYPERLINK("x")')
  expect(rubricVersion(setup)).toBe(rubricVersion({ ...setup, rubric: ' It  runs. ' }))
  expect(rubricVersion(setup)).not.toBe(rubricVersion({ ...setup, rubric: 'It runs fast.' }))
})
test('costs: unknown stays unknown, thinking is output, and break-even is exact', () => {
  const now = model('gpt-6.2-astra'), next = model('mistral-5-flash'), load = { tokens_in: 1500, tokens_out: 800, thinking: 200, requests: 1000 }
  expect(monthly({ ...now, price: { ...now.price, out: null } }, load)).toBeNull()
  expect(monthly(now, load)).toBeCloseTo(((1500 * now.price.in! + 1000 * now.price.out!) / 1e6) * 1000, 9)
  const even = evenOutput(now, next, load)!
  expect(monthly(next, { ...load, tokens_out: even, thinking: 0 })).toBeCloseTo(monthly(now, load)!, 6)
  expect([payback(null, 5), payback(-1, 5), payback(10, null), payback(10, 5)]).toEqual([null, null, null, 0.5])
})
test('a saved stack keeps only names that are known', () => {
  expect(readStack('{"apps":["openai","nobody","toString"],"models":["gpt-6.1-sol","gpt-6.1-sol","x",3]}')).toEqual({ apps: ['openai'], models: ['gpt-6.1-sol'] })
  for (const bad of [null, '', '{', '[]', '7', '{"apps":"openai"}']) expect(readStack(bad)).toEqual({ apps: [], models: [] })
})
test('no score is shown as certain', () => { for (const s of DATA.scores) { const [lo, hi] = range(s); expect(hi - lo, `${s.model} ${s.benchmark}`).toBeGreaterThan(0) } })
test('what is asked after a long pasted text is still read', () => {
  for (const before of [1_600, 19_900]) expect(suggest('lorem ipsum dolor sit amet '.repeat(800).slice(0, before) + ' Translate this into French.').tasks[0]!.id).toBe('translate')
})
test('an emptied request takes its corrections along, but not how the visitor works', () => {
  const old = { ...FRESH, text: 'x', forced: { coding: false }, priority: 'economy' as const, needs: { only_mine: true, app: false, inputs: ['pdf' as const], tools: true }, give_up: 0.1, tokens_in: 9000, benchmarks: { coding: 'mirrorcode' } }
  expect(newRequest(old)).toEqual({ ...FRESH, tokens_in: 9000, needs: { only_mine: true, app: false } })
})
test('each price names the request sizes it holds for, without a gap', () => {
  const price = { in: 1, out: 2, check: 'catalogue' as const, as_of: '2026-12-24', tiers: [{ over: 32_000, in: 2, out: 4 }, { over: 256_000, in: 3, out: 6 }] }
  expect(sizes(price)).toEqual([{ size: 'Up to 32,000 tokens in', in: 1, out: 2 }, { size: '32,001 to 256,000 tokens in', in: 2, out: 4 }, { size: 'Above 256,000 tokens in', in: 3, out: 6 }])
  expect(sizes({ ...price, tiers: undefined }).map((x) => x.size)).toEqual(['Any length'])
})
test('the longest request the page accepts is read quickly', () => {
  for (const t of ['debug my python code and '.repeat(800), 'a'.repeat(20000), ' '.repeat(19999) + 'x', 'write a '.repeat(2500), '1 '.repeat(10000)]) {
    const start = performance.now()
    suggest(t)
    expect(performance.now() - start).toBeLessThan(1000)
  }
})
