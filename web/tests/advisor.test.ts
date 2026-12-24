import { expect, test } from 'vitest'
import cases from './advisor.json'
import SNAPSHOT from '../../switchboard/catalogue/snapshot.json'
import { advise } from '../src/advisor/advise'
import { suggest } from '../src/advisor/intent'
import type { Question, Snapshot } from '../src/advisor/types'
import { same } from './same'

test('the browser reads a request as Python does', () => {
  for (const c of cases.texts) same(suggest(c.text), c.out, JSON.stringify(c.text.slice(0, 60)))
})

test('the browser gives the shortlists of Python', () => {
  for (const [i, c] of cases.real.entries()) same(advise(c.q as unknown as Question, SNAPSHOT as unknown as Snapshot), c.out, `real ${i}`)
  for (const [i, c] of cases.odd.entries()) same(advise(c.q as unknown as Question, cases.odd_data as unknown as Snapshot), c.out, `odd ${i}`)
})

test('the snapshot in use is the one the cases were made with', () => expect(cases.real[0]!.out.built).toBe(SNAPSHOT.built))
