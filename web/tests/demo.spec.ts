import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const file = new URL('../dist-demo/index.html', import.meta.url)
const PAGES = ['studio', 'explanation', 'evidence', 'scenarios', 'challenge', 'research', 'method', '', 'models', 'models/claude-opus-5.6', 'stack', 'arena', 'costs', 'how']

test('the one-file demo works from disk with the network off', async ({ page, context }) => {
  const asked: string[] = [], errors: string[] = []
  page.on('request', (r) => { if (!r.url().startsWith('data:') && !r.url().startsWith('blob:')) asked.push(r.url()) })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await context.setOffline(true)
  await page.goto(`${file.href}#/studio`)
  await expect(page.locator('.verdictline')).toHaveText('Switch 2 of 5 tasks to Comet-mini (example). 2 tasks need better evidence.')
  await expect(page.getByText('This part of the offline demo uses invented data.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Import results' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Save this decision' })).toHaveCount(0)
  await page.getByRole('slider').first().fill('0.1')
  await expect(page.locator('.verdictline')).toContainText('Switch 3 of 5')
  for (const p of PAGES) {
    await page.evaluate((h) => { location.hash = `#/${h}` }, p)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.locator('.loading')).toHaveCount(0)
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
    expect(violations.map((v) => `${p}: ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([])
  }
  await page.evaluate(() => { location.hash = '#/challenge' })
  await page.getByRole('button', { name: 'Start this case' }).click()
  await page.getByRole('button', { name: '64 more' }).click()
  await page.getByRole('button', { name: 'Switch', exact: true }).click()
  await expect(page.locator('.calls > div')).toHaveCount(3)
  expect(errors).toEqual([])
  expect(asked.filter((u) => !u.startsWith(file.href))).toEqual([])
})

test('the full build holds no challenge answers, and the demo says that it does', () => {
  const dist = fileURLToPath(new URL('../dist/', import.meta.url))
  const page = readFileSync(`${dist}index.html`, 'utf8')
  const script = readFileSync(dist + page.match(/assets\/index-[^"]+\.js/)![0], 'utf8')
  const cases = JSON.parse(readFileSync(new URL('../../switchboard/replay/cases.json', import.meta.url), 'utf8')).cases
  for (const c of cases) { expect(script).not.toContain(c.sequence); expect(script).not.toContain(c.about) }
  // The cost study used a source with unclear terms, so nothing of it may be in either build.
  for (const text of [script, readFileSync(file, 'utf8')]) for (const word of ['LiveCodeBench', 'SWE-bench', 'econ_policies', 'econ_by_model', 'break_even_history']) expect(text).not.toContain(word)
  expect(readFileSync(file, 'utf8')).toContain('In this offline file the answers sit inside the page')
})
