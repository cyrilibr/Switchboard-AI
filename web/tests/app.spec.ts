import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const PORT = process.env.SWITCHBOARD_PORT ?? '8397'
const PAGES = ['studio', 'explanation', 'evidence', 'scenarios', 'challenge', 'research', 'method', '', 'models', 'models/claude-opus-5.6', 'stack', 'arena', 'costs', 'how']
const open = async (page: Page, hash = 'studio') => { await page.goto(`/#/${hash}`); await expect(page.getByRole('heading', { level: 1 })).toBeVisible(); await expect(page.locator('.loading')).toHaveCount(0) }
const row = (page: Page, task: string) => page.locator('.taskrow', { hasText: task })
const slide = (page: Page, name: string, value: string) => page.getByRole('slider', { name }).fill(value)

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => { throw e })
  page.on('request', (r) => { if (!r.url().startsWith(`http://127.0.0.1:${PORT}/`) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) throw new Error(`The page asked for ${r.url()}`) })
})

test('the first screen explains itself and the limit moves the cords', async ({ page }) => {
  await open(page)
  await expect(page.getByText('invented example', { exact: false }).first()).toBeVisible()
  const board = page.getByRole('img', { name: /^Switchboard\./ })
  await expect(board).toHaveAccessibleName(/Switch: Order extraction, Ticket triage\./)
  await slide(page, 'Quality you would give up on any task', '0.1')
  await expect(board).toHaveAccessibleName(/Switch: Order extraction, Policy answers, Ticket triage\./)
  await expect(page.locator('.verdictline')).toContainText('Switch 3 of 5')
  await slide(page, 'Quality you would give up on any task', '0')
  await expect(row(page, 'Order extraction').locator('.verdict')).toHaveText('Undecided')
})

test('what the page shows is what the engine returned', async ({ page }) => {
  const reply = page.waitForResponse('**/api/scenarios')
  await open(page)
  const r = await (await reply).json()
  await expect(page.locator('.verdictline')).toHaveText(r.headline)
  await expect(page.locator('.stats')).toContainText(`$${Math.round(r.economics.monthly_net).toLocaleString('en-US')}`)
  for (const t of r.tasks) await expect(row(page, t.task).locator('.verdict')).toHaveText({ switch: 'Switch', keep: 'Keep', insufficient: 'Undecided' }[t.verdict as string]!)
})

test('an unknown price stays unknown and blocks the switch', async ({ page }) => {
  await open(page)
  await page.getByText('Change prices and assumptions').click()
  await page.getByRole('group', { name: 'Comet-mini (example)' }).getByLabel('Input, per million tokens').fill('')
  await expect(page.getByText('One price is still missing.', { exact: false })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Comet-mini (example)' }).getByLabel('Output, per million tokens')).not.toHaveValue('')
  await expect(row(page, 'Ticket triage')).toContainText('Price missing')
  await expect(row(page, 'Ticket triage')).toContainText('Unknown')
  await expect(page.locator('.stats')).toContainText('Unknown')
})

test('a decision can be saved, exported and found again', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Save this decision' }).click()
  await expect(page.getByText('Decision saved.')).toBeVisible()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: /^Document for record/ }).first().click()])
  const text = readFileSync(await file.path(), 'utf8')
  for (const part of ['Comet-mini', 'Order extraction', '2.0.0-rc.2', '66197d17d392']) expect(text).toContain(part)
  await page.reload()
  await expect(page.locator('.records li').first()).toContainText('Switch 2 of 5')
})

test('explanations follow the task and show both rules', async ({ page }) => {
  await open(page)
  await row(page, 'Policy answers').getByRole('link').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Policy answers: undecided')
  await expect(page.getByRole('heading', { name: 'Partial pooling' })).toBeVisible()
  await expect(page.locator('.lede')).toContainText('With 70 shared answers here, your other tasks and earlier models taken together')
  await expect(page.getByText('lies outside the first two because this model did better than expected on your other tasks')).toBeVisible()
  await page.locator('.tasklist').getByRole('link', { name: /SQL drafts/ }).click()
  await expect(page.locator('.lede')).toContainText('18 of 150 calls by the current model failed')
  await expect(page.getByRole('link', { name: /SQL drafts/ })).toHaveAttribute('aria-current', 'page')
})

test('the planner reacts to price and admits when testing does not pay', async ({ page }) => {
  await open(page, 'evidence')
  await page.getByLabel('Price per graded answer').fill('50')
  await expect(page.getByText('not expected to pay back', { exact: false })).toBeVisible()
  await page.getByLabel('Price per graded answer').fill('')
  await expect(page.getByText('Enter a price per graded answer to see', { exact: false })).toBeVisible()
  await page.getByText('512', { exact: true }).first().click()
  await expect(page.locator('.reading')).toContainText('With 512 more answers')
})

test('a scenario is compared, reset and applied', async ({ page }) => {
  await open(page, 'scenarios')
  await slide(page, "New model's price after a change", '4')
  await expect(page.locator('tr', { hasText: 'Net saving a month' }).locator('.moved')).toBeVisible()
  await page.getByRole('button', { name: 'Reset the scenario' }).click()
  await expect(page.getByText('Move a control to compare', { exact: false })).toBeVisible()
  await page.getByText('Task mix', { exact: true }).click()
  await page.getByLabel('Ticket triage').fill('0')
  await expect(page.locator('tr', { hasText: 'Tasks switched' })).toContainText('1 of 4')
  await page.getByRole('button', { name: 'Use these settings everywhere' }).click()
  await page.getByRole('link', { name: 'Decision', exact: true }).click()
  await expect(page.locator('.verdictline')).toContainText('of 4 tasks')
})

test('the challenge reveals nothing before the commitment', async ({ page }) => {
  const seen: string[] = []
  page.on('response', async (r) => { if (r.url().includes('/api/challenge')) seen.push(await r.text()) })
  await open(page, 'challenge')
  await page.getByRole('button', { name: 'Start this case' }).click()
  await page.getByRole('button', { name: '64 more' }).click()
  await expect(page.locator('.play .lede')).toContainText('After 64 answers')
  for (const body of seen) for (const word of ['true_gap', 'sequence', 'verdict', 'safe', 'calls', 'pooled']) expect(body).not.toContain(word)
  await expect(page.getByText('true gap', { exact: false })).toHaveCount(0)
  await page.getByRole('button', { name: 'Ask for more evidence' }).click()
  await expect(page.getByRole('heading', { name: 'The candidate was good enough' })).toBeVisible()
  await expect(page.locator('.calls > div')).toHaveCount(3)
  await page.getByRole('button', { name: 'Next case' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Contract clauses')
})

test('all eight cases can be played to a result', async ({ page }) => {
  await open(page, 'challenge')
  for (let i = 0; i < 8; i++) {
    await page.getByRole('button', { name: 'Start this case' }).click()
    await page.getByRole('button', { name: '16 more' }).click()
    await expect(page.locator('.play .lede')).toContainText('After 16')
    await page.getByRole('button', { name: 'Keep', exact: true }).click()
    await page.getByRole('button', { name: i < 7 ? 'Next case' : 'See your results' }).click()
  }
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('You decided 8 cases')
  // Four cases are safe at 5 points (refunds, search, meetings, routing), each missed at 0.25.
  await expect(page.locator('tr', { hasText: 'You' }).first()).toContainText('0.13')
})

test('research figures equal the published tables', async ({ page }) => {
  await open(page, 'research')
  const bundle = JSON.parse(readFileSync(new URL('../../switchboard/replay/research.json', import.meta.url), 'utf8'))
  const figure = page.locator('.figure', { hasText: 'More evidence turns silence into decisions' })
  await figure.getByRole('button', { name: 'Show table' }).click()
  const want = bundle.tables.reliability.rows.filter((r: Record<string, unknown>) => r.method === 'paired-pool' && Number(r.budget) > 0)
  const cells = await figure.locator('tbody tr').evaluateAll((rows) => rows.map((r) => [...r.children].map((c) => c.textContent)))
  expect(cells).toEqual(want.map((r: Record<string, number>) => [r.budget!.toLocaleString('en-US'), r.switch_rate! - r.harmful_switch!, r.harmful_switch, r.abstain_rate, r.keep_rate, r.safe_pairs_captured].map((v) => (typeof v === 'number' ? `${(v * 100).toFixed(1)}%` : v))))
  await figure.getByRole('button', { name: 'Show chart' }).click()
  await page.getByText('Plain rule', { exact: true }).first().click()
  await figure.getByRole('button', { name: 'Show table' }).click()
  await expect(figure.locator('tbody tr')).toHaveCount(want.length)
  await page.getByText('Tuned simple rule', { exact: true }).first().click()
  await expect(figure.locator('tbody tr')).toHaveCount(want.length)
  for (const text of ['27 of 797', '782 times, 27 of them harmful', '-0.022', 'cut decision loss by 0.022']) await expect(page.locator('main')).toContainText(text)
  await expect(page.locator('main')).not.toContainText('LiveCodeBench')
})

test('a stopped server gives a clear error and a way back', async ({ page }) => {
  await page.route('**/api/**', (r) => r.abort())
  await page.goto('/#/studio')
  await expect(page.getByRole('alert').first()).toContainText('The local server is not answering')
  await page.unroute('**/api/**')
  await page.getByRole('button', { name: 'Try again' }).first().click()
  await expect(page.locator('.verdictline')).toBeVisible()
})

test('the keyboard reaches every main action', async ({ page }) => {
  await open(page)
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('main')).toBeFocused()
  await page.keyboard.press('Tab')
  const slider = page.getByRole('slider')
  await expect(slider).toBeFocused()
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight')
  await expect(slider).toHaveValue('0.1')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Import results' })).toBeFocused()
})

for (const width of [1440, 820, 360]) {
  test(`no accessibility faults or sideways scrolling at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const faults: string[] = []
    for (const p of PAGES) {
      await open(page, p)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), p).toBeLessThanOrEqual(0)
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
      faults.push(...violations.map((v) => `${p}: ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`))
    }
    expect(faults).toEqual([])
  })
}

test('reduced motion stops animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
})
