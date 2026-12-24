import { expect, test } from 'vitest'
import { lossChange, names, plus } from '../src/format'
import { parse } from '../src/ui'

test('typed numbers are read as written or refused', () => {
  for (const [text, want] of [['0', 0], ['10', 10], ['0.50', 0.5], ['.5', 0.5], ['2.', 2], ['1,500', 1500], ['250,000', 250000], ['1,234,567.89', 1234567.89], [' 7 ', 7]] as const) expect(parse(text), text).toBe(want)
  for (const text of ['', '.', ',', '0,50', '0,500', '1,50', '12,34', '1,2345', '1.2.3', '-1', '1e5', '5 000', 'abc', '$5', '1,234,56']) expect(parse(text), text).toBeNull()
})
test('a rule that loses is never described as a gain', () => {
  expect(lossChange(-0.0216)).toBe('cut decision loss by 0.022')
  expect(lossChange(0.0216)).toBe('raised decision loss by 0.022')
  expect(lossChange(0.0001)).toBe('made no difference to decision loss')
  expect([plus(0.0216), plus(-0.0216)]).toEqual(['+0.022', '-0.022'])
})
test('long lists are cut with a count', () => expect([names(['a', 'b']), names([...'abcdef'])]).toEqual(['a, b', 'a, b, c, d and 2 more']))
