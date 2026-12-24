import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

const PORT = process.env.SWITCHBOARD_PORT ?? '8397'
// One test for each audit finding (SB) and review finding (NR) that shows on screen. SWITCHBOARD_ROOT and SWITCHBOARD_DEMO point them at another release.
const demo = process.env.SWITCHBOARD_DEMO ? pathToFileURL(process.env.SWITCHBOARD_DEMO).href : new URL('../dist-demo/index.html', import.meta.url).href
const row = (page: Page, task: string) => page.locator('.taskrow', { hasText: task })
const ready = async (page: Page) => { await expect(page.locator('.verdictline')).toBeVisible(); await expect(page.locator('.loading')).toHaveCount(0) }
const go = async (page: Page, hash: string) => { await page.evaluate((h) => { location.hash = `#/${h}` }, hash || 'studio'); await expect(page.getByRole('heading', { level: 1 })).toBeVisible() }
let file = 0
type Line = [item: string, task: string, model: string, score: number | string, extra?: Record<string, string | number>]
async function post(page: Page, lines: Line[]): Promise<{ id: number; name: string }> {
  const keys = [...new Set(lines.flatMap((l) => Object.keys(l[4] ?? {})))]
  const csv = [['item_id', 'task', 'model', 'status', 'score', ...keys].join(','), ...lines.map(([i, t, m, s, e]) => [i, t, m, s === '' ? 'failed_call' : '', s, ...keys.map((k) => e?.[k] ?? '')].join(','))].join('\n')
  const name = `r${process.pid}-${Date.now()}-${file++}.csv`
  const r = await page.request.post(`http://127.0.0.1:${PORT}/api/evidence?filename=${name}`, { data: csv, headers: { Origin: `http://127.0.0.1:${PORT}` } })
  expect(r.status(), await r.text()).toBe(201)
  return { id: (await r.json()).id, name }
}
/** Imports rows through the API and opens them. */
async function use(page: Page, lines: Line[], pick = true): Promise<string> {
  const { name } = await post(page, lines)
  await page.goto('/#/studio')
  await page.reload() // the same address with another part after # does not load the page again
  await ready(page)
  if (pick) { await page.getByLabel('Evidence', { exact: true }).selectOption({ label: name }); await ready(page) }
  return name
}
const pairs = (n: number, task: string, a: number, b: number, extra: [object, object] = [{}, {}], models = ['Left', 'Right']): Line[] =>
  Array.from({ length: n }, (_, i) => [[`${task}${i}`, task, models[0]!, a, extra[0]], [`${task}${i}`, task, models[1]!, b, extra[1]]] as Line[]).flat()
const prices = (page: Page, model: string) => { const g = page.getByRole('group', { name: model }); return { input: g.getByLabel('Input, per million tokens'), output: g.getByLabel('Output, per million tokens') } }

test('SB-01 a price that is only half entered approves nothing', async ({ page }) => {
  await use(page, pairs(80, 'Same', 1, 1, [{ input_tokens: 500, output_tokens: 1000 }, { input_tokens: 500, output_tokens: 1000 }]))
  const old = prices(page, 'Left'), next = prices(page, 'Right')
  await old.input.pressSequentially('10'); await old.output.pressSequentially('10'); await next.input.pressSequentially('1')
  await page.waitForTimeout(600) // long enough for an answer to arrive, so that a wrong one is seen
  await expect(next.output).toHaveValue('')
  await expect(next.output).toBeVisible()
  await expect(row(page, 'Same')).toContainText('Price missing')
  await next.output.pressSequentially('0')
  await expect(row(page, 'Same').locator('.verdict')).toHaveText('Switch') // zero, when it is typed, is a price
  await next.output.fill('20')
  await expect(row(page, 'Same').locator('.verdict')).toHaveText('Keep')
  await next.input.fill('')
  await expect(row(page, 'Same')).toContainText('Unknown')
  await expect(next.output).toHaveValue('20')
  await next.input.fill('1')
  await expect(row(page, 'Same').locator('.verdict')).toHaveText('Keep')
})

for (const where of ['app', 'demo']) {
  const start = async (page: Page) => { if (where === 'app') await page.request.post(`http://127.0.0.1:${PORT}/api/evidence/example`, { data: {}, headers: { Origin: `http://127.0.0.1:${PORT}` } }); await page.goto(where === 'app' ? '/#/studio' : `${demo}#/studio`); await ready(page); if (where === 'app') { await page.getByLabel('Evidence', { exact: true }).selectOption({ label: 'evaluation.csv (invented example)' }); await ready(page) } }

  test(`SB-01 clearing a price and typing 0,50 (${where})`, async ({ page }) => {
    await start(page)
    await page.getByText('Change prices and assumptions').click()
    const p = prices(page, 'Comet-mini (example)'), kept = await p.input.inputValue()
    await p.output.fill('')
    await expect(row(page, 'Ticket triage')).toContainText('Price missing')
    await p.input.press('Tab')
    await expect(p.input).toHaveValue(kept)
    const label = page.getByLabel('Price per graded answer')
    await label.fill('')
    await label.pressSequentially('0,50')
    await label.press('Tab')
    await expect(label).toHaveValue('0,50')
    await expect(label).toHaveAttribute('aria-invalid', 'true')
    await expect(page.locator('.stats > div', { hasText: 'Cost of this evaluation' })).toContainText('Unknown')
    await label.fill('0.50')
    await expect(page.locator('.stats > div', { hasText: 'Cost of this evaluation' })).toContainText('$')
  })

  test(`SB-09 both columns cover the same months and an excluded task can come back (${where})`, async ({ page }) => {
    await start(page)
    await go(page, 'scenarios')
    await page.getByText('Testing and errors', { exact: true }).click()
    await page.getByLabel('Months until the next choice').fill('6')
    const net = page.locator('tr', { hasText: 'Net over 6 months' })
    await expect(net.locator('td')).toHaveText(['$1,542', '$1,542'])
    await page.getByText('Task mix', { exact: true }).click()
    await page.getByLabel('Call summaries').fill('0')
    await expect(page.locator('tr', { hasText: 'Tasks switched' })).toContainText('2 of 4')
    await page.getByRole('button', { name: 'Use these settings everywhere' }).click()
    // The crash that NR-01 reports needs the new decision on screen. Typing sooner tests only the old one.
    await expect(page.locator('tr', { hasText: 'Tasks switched' }).locator('td')).toHaveText(['2 of 4', '2 of 4'])
    await expect(page.getByLabel('Call summaries')).toHaveValue('0')
    await page.getByLabel('Call summaries').fill('70')
    await expect(page.locator('tr', { hasText: 'Tasks switched' }).locator('td')).toHaveText(['2 of 4', '2 of 5'])
  })

  for (const reload of [false, true]) test(`NR-01 a task that was left out can be restored once the decision has settled (${where}${reload ? ', after a reload' : ''})`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await start(page)
    const table = page.locator('.taskrow'), before = await table.allTextContents(), headline = await page.locator('.verdictline').textContent()
    const switched = page.locator('tr', { hasText: 'Tasks switched' }).locator('td'), flip = page.locator('.flips li'), share = page.getByLabel('Call summaries')
    const apply = page.getByRole('button', { name: 'Use these settings everywhere' })
    await go(page, 'scenarios')
    await page.getByText('Task mix', { exact: true }).click()
    await share.fill('0')
    await expect(switched).toHaveText(['2 of 5', '2 of 4'])
    await expect(flip).toHaveText(/Call summaries.*Keep.*becomes.*Left out/)
    await apply.click()
    await expect(switched).toHaveText(['2 of 4', '2 of 4'])
    await expect(page.locator('[aria-busy=true]')).toHaveCount(0)
    if (reload) { await page.reload(); await expect(switched).toHaveText(['2 of 4', '2 of 4']); await page.getByText('Task mix', { exact: true }).click() }
    await expect(share).toHaveValue('0')
    await share.fill('70')
    await expect(switched).toHaveText(['2 of 4', '2 of 5'])
    await expect(flip).toHaveCount(1)
    await expect(flip).toHaveText(/Call summaries.*Left out.*becomes.*Keep.*180 shared answers/)
    await expect(page.locator('.controls .field', { has: share })).toContainText('9%') // 70 of 790
    await share.fill('180')
    await expect(page.locator('.controls .field', { has: share })).toContainText('20%')
    await expect(apply).toBeEnabled()
    await apply.click()
    await expect(switched).toHaveText(['2 of 5', '2 of 5'])
    await go(page, '')
    await expect(page.locator('.verdictline')).toHaveText(headline!)
    expect(await table.allTextContents()).toEqual(before) // every restored figure is the one shown at the start
    expect(errors).toEqual([])
  })

  test(`SB-09 the switched rows add up to the monthly total during an outage (${where})`, async ({ page }) => {
    await start(page)
    await go(page, 'scenarios')
    await page.getByRole('slider', { name: 'Time the new model is down' }).fill('0.2')
    await expect(page.locator('tr', { hasText: 'Net saving a month' }).locator('.moved')).toBeVisible()
    await page.getByRole('button', { name: 'Use these settings everywhere' }).click()
    await go(page, '')
    const total = page.locator('.stats > div', { hasText: 'Net saving a month' }).locator('dd').first()
    await expect(total).toHaveText('$266')
    const parts = await page.locator('.taskrow', { has: page.locator('.verdict.switch') }).locator('.num').allTextContents()
    expect(parts).toHaveLength(2)
    expect(Math.abs(parts.reduce((x, y) => x + Number(y.replace(/[$,]/g, '')), 0) - 266)).toBeLessThanOrEqual(1)
  })

  test(`SB-04 the forecast starts from the estimate on screen (${where})`, async ({ page }) => {
    await start(page)
    await go(page, 'evidence')
    await expect(page.locator('.plan', { hasText: 'Policy answers' }).locator('.reading')).toContainText('48% chance')
  })
}

test('SB-03 history can be switched off when the first answer fails', async ({ page }) => {
  await page.route('**/api/scenarios', (r) => (r.request().postDataJSON().use_history ? r.fulfill({ status: 500, json: { error: { code: 'internal', message: 'Something broke.' } } }) : r.continue()))
  await page.goto('/#/studio')
  await expect(page.getByRole('alert')).toContainText('Something broke.')
  await page.getByRole('button', { name: 'Decide without history' }).click()
  await expect(page.locator('.verdictline')).toBeVisible()
})

test('SB-05 without a price the planner speaks of quality only', async ({ page }) => {
  await use(page, pairs(20, 'Same', 1, 1))
  await go(page, 'evidence')
  await expect(page.locator('.plan')).toContainText('A price is missing')
  await expect(page.locator('.reading')).toContainText('quality alone')
  await expect(page.locator('.plan')).not.toContainText('chance of approving')
})

test('SB-10 part scores are counted as items', async ({ page }) => {
  await use(page, pairs(100, 'Graded', 0.5, 0.6))
  await go(page, 'explanation')
  await expect(page.locator('.legend')).toContainText('New model better: 100')
  await expect(page.locator('.legend')).toContainText('Same result: 0')
})

test('SB-11 a failed update hides the old verdict on every page', async ({ page }) => {
  await page.goto('/#/studio')
  await ready(page)
  await page.route('**/api/scenarios', (r) => r.abort())
  await page.getByRole('slider').first().fill('0.15')
  await expect(page.getByRole('alert').first()).toBeVisible()
  await expect(page.locator('.verdictline')).toHaveCount(0)
  await expect(page.locator('.verdict')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Save this decision' })).toHaveCount(0)
  for (const p of ['explanation', 'evidence', 'scenarios']) {
    await go(page, p)
    await expect(page.getByRole('alert').first()).toBeVisible()
    await expect(page.locator('.verdict')).toHaveCount(0)
  }
  await page.unroute('**/api/scenarios')
  await page.getByRole('button', { name: 'Try again' }).first().click()
  await go(page, '')
  await ready(page)
  await expect(page.getByRole('slider').first()).toHaveValue('0.15')
})

test('SB-11 nothing can be saved while a new answer is on its way, and the saved one is the one shown', async ({ page }) => {
  await page.goto('/#/studio')
  await ready(page)
  const save = page.getByRole('button', { name: 'Save this decision' })
  await expect(save).toBeEnabled()
  let free = () => {}
  const wait = new Promise<void>((done) => { free = done })
  await page.route('**/api/scenarios', async (r) => { await wait; await r.continue() })
  await page.getByRole('slider').first().fill('0.12')
  await expect(save).toBeDisabled()
  await expect(page.getByText('Working out your new settings.', { exact: false })).toBeVisible()
  free()
  await expect(save).toBeEnabled()
  const shown = await page.locator('.verdictline').textContent()
  await save.click()
  await expect(page.getByText('Decision saved.')).toBeVisible()
  await expect(page.locator('.records li').first().locator('b')).toHaveText(shown!)
})

test('SB-11 a changed history is shown for review before it can be saved', async ({ page }) => {
  await page.goto('/#/studio')
  await ready(page)
  await page.route('**/api/decisions', (r) => (r.request().method() === 'POST' ? r.continue({ postData: JSON.stringify({ ...r.request().postDataJSON(), expected_sha256: '0'.repeat(64) }) }) : r.continue()))
  await page.getByRole('button', { name: 'Save this decision' }).click()
  await expect(page.getByText('has changed since this answer was shown', { exact: false })).toBeVisible()
  await expect(page.getByText('Decision saved.')).toHaveCount(0)
})

test('SB-13 roles can be swapped and an earlier import can become a history', async ({ page }) => {
  await use(page, pairs(80, 'Swap', 1, 0, [{ cost: 0.01 }, { cost: 0.002 }], ['New', 'Old']))
  await expect(page.getByLabel('Current model', { exact: true })).toHaveValue('New')
  await page.getByRole('button', { name: 'Swap current and new model' }).click()
  await expect(page.getByLabel('Current model', { exact: true })).toHaveValue('Old')
  await expect(page.getByLabel('New model', { exact: true })).toHaveValue('New')
  await expect(page.locator('.verdictline')).toContainText('Keep')
  const four: Line[] = Array.from({ length: 200 }, (_, i) => ['A', 'B', 'C', 'D'].map((m, k): Line => [`h${i}`, 'Known', m, (i * 7919 + k * 104729) % 97 < 85 - 3 * k ? 1 : 0, { lineage: m, provider: 'P', checkpoint: m }])).flat()
  const name = await use(page, four)
  await go(page, 'method')
  await page.getByLabel('Imported file with at least four models').selectOption({ label: name })
  await page.getByRole('button', { name: 'Register as history' }).click()
  await expect(page.locator('.histories tbody tr', { hasText: name })).toBeVisible()
})

for (const width of [360, 820]) for (const n of [1, 5, 12, 200]) {
  test(`SB-19 ${n} long task names fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const task = (i: number) => `Long task number ${i} about contract clauses and invoices seen at ${width}`
    await use(page, Array.from({ length: n }, (_, i) => pairs(6, task(i), 1, 1, [{ cost: 0.01 }, { cost: 0.002 }])).flat())
    // Everything drawn must stay on the board, and no two labels may cover each other.
    const bad = await page.evaluate(() => {
      const stage = document.querySelector('.stage')!.getBoundingClientRect(), out: string[] = []
      for (const e of document.querySelectorAll('.stage svg g > g, .stage li, .stage circle')) { const r = e.getBoundingClientRect(); if (r.width && (r.left < stage.left - 2 || r.right > stage.right + 2)) out.push(`${e.tagName} from ${Math.round(r.left)} to ${Math.round(r.right)}`) }
      const jacks = [...document.querySelectorAll('.jacks li')].map((e) => e.getBoundingClientRect())
      for (const plug of document.querySelectorAll('.board svg g > g')) for (const j of jacks) if (plug.getBoundingClientRect().left < j.right - 2) out.push('a plug lies on the labels')
      jacks.forEach((r, i) => { const next = jacks[i + 1]; if (next && next.top < r.bottom - 1) out.push('labels overlap') })
      return out
    })
    expect(bad).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    for (const more of await page.locator('.groups summary').all()) await more.click()
    await expect(page.locator('.stage').locator('.jacks button, .groups a')).toHaveCount(n)
  })
}

test('SB-21 two runs with one model name have their own prices', async ({ page }) => {
  const run = (id: string, out: number, cost: number) => ({ run_id: id, provider: id, checkpoint: id, input_tokens: 1000, output_tokens: out, cost })
  await use(page, Array.from({ length: 80 }, (_, i): Line[] => [[`v${i}`, 'Versions', 'claude-sonnet-4', 1, run('old', 1000, 0.002)], [`v${i}`, 'Versions', 'claude-sonnet-4', 1, run('new', 100, 0.02)]]).flat())
  await expect(row(page, 'Versions').locator('.verdict')).toHaveText('Keep')
  const basis = page.locator('.basis'), notes = page.locator('section', { has: page.getByRole('heading', { name: 'Before you act on this' }) })
  await expect(basis).toHaveText('The cost of claude-sonnet-4, old comes from the costs logged in the file. The cost of claude-sonnet-4, new comes from the costs logged in the file.')
  await expect(notes).toContainText('Logged cost and price disagree') // NR-02
  await expect(notes).not.toContainText('Costs come from different places')
  await page.getByText('Change prices and assumptions').click()
  const first = page.getByRole('group', { name: 'claude-sonnet-4, old' })
  await expect(first).toContainText('The costs logged in the file are used, not these prices.')
  await expect(first).not.toContainText('List price')
  await first.getByLabel('Cost taken from').selectOption('price')
  await expect(basis).toContainText('claude-sonnet-4, old comes from list prices.')
  await expect(first).toContainText('List price for this model name')
  await expect(notes).toContainText('Costs come from different places')
  await first.getByLabel('Cost taken from').selectOption('auto')
  const old = prices(page, 'claude-sonnet-4, old'), next = prices(page, 'claude-sonnet-4, new')
  await old.input.fill('3'); await old.output.fill('15'); await next.input.fill('1'); await next.output.fill('1')
  await expect(old.output).toHaveValue('15')
  await expect(row(page, 'Versions').locator('.verdict')).toHaveText('Switch')
  await page.getByRole('group', { name: 'claude-sonnet-4, old' }).getByLabel('Cost taken from').selectOption('logged')
  await expect(basis).toContainText('claude-sonnet-4, new comes from the prices you entered.')
  await page.getByRole('group', { name: 'claude-sonnet-4, new' }).getByLabel('Cost taken from').selectOption('logged')
  await expect(first).toContainText('The costs logged in the file are used, not these prices.')
  await expect(row(page, 'Versions').locator('.verdict')).toHaveText('Keep')
})

/** The invented history under other names, as in the review of 1.1.0-rc.1: "Ticket triage" becomes "qa". */
function known(tag: string, version: (task: string) => string, provider = 'Acme'): Line[] {
  const [head, ...rows] = readFileSync(fileURLToPath(new URL('../../samples/history.csv', import.meta.url)), 'utf8').trim().split('\n').map((l) => l.split(','))
  const at = (r: string[], k: string) => r[head!.indexOf(k)]!, models = [...new Set(rows.map((r) => at(r, 'model')))]
  return rows.map((r) => { const task = at(r, 'task') === 'Ticket triage' ? 'qa' : at(r, 'task'); return [`${tag}${at(r, 'item_id')}`, task, `${tag}Model-${models.indexOf(at(r, 'model'))}`, at(r, 'score'), { lineage: at(r, 'lineage'), provider, checkpoint: 'v2.1', run_date: '2026-12-01', task_version: version(task) }] })
}
const register = (page: Page, id: number) => page.request.post(`http://127.0.0.1:${PORT}/api/priors`, { data: { evidence_id: id }, headers: { Origin: `http://127.0.0.1:${PORT}` } }).then((r) => r.json())

test('a task that only shares its name with the history is decided by the plain rule, and says so', async ({ page }) => {
  const tag = `c${process.pid}${Date.now()}`, about = { provider: 'Acme', checkpoint: 'v2.1', run_date: '2026-12-01' }
  const ours = await register(page, (await post(page, known(tag, () => 'rubric 1'))).id)
  expect(ours.usable).toBe(true)
  const lines = (qa: string) => [['Order extraction', 100, 2, 0], ['Policy answers', 100, 2, 0], ['SQL drafts', 100, 2, 0], ['qa', 40, 0, 3]].flatMap(([task, n, up, down]) => Array.from({ length: n as number }, (_, i): Line[] => {
    const more = { ...about, task_version: task === 'qa' ? qa : 'rubric 1' }
    return [[`${task} ${i}`, task as string, `${tag}Model-0`, i < (up as number) ? 0 : 1, { ...more, cost: 0.01 }], [`${task} ${i}`, task as string, 'NewModel', i >= (up as number) && i < (up as number) + (down as number) ? 0 : 1, { ...more, cost: 0.002 }]]
  }).flat())
  await use(page, lines('legal rubric 7'))
  await expect(row(page, 'qa').locator('.verdict')).toHaveText('Undecided')
  await expect(page.locator('section', { has: page.getByRole('heading', { name: 'Before you act on this' }) })).toContainText('History may describe other work')
  await row(page, 'qa').getByRole('link').click()
  await expect(page.locator('.rules')).toContainText('Not used on this task. The history has a task with this name, but its task version is missing or different.')
  await go(page, 'explanation/Order%20extraction')
  await expect(page.locator('.rules')).not.toContainText('Not used on this task')
  await use(page, lines('rubric 1')) // the same version on both sides is a statement that the work is the same
  await expect(row(page, 'qa').locator('.verdict')).toHaveText('Switch')
})

test('the same safeguard works in the offline demo', async ({ page }, info) => {
  await page.goto(`${demo}#/studio`); await ready(page)
  await go(page, 'explanation/Policy%20answers')
  await expect(page.locator('.rules')).not.toContainText('Not used on this task')
  let changed = 0 // the shipped file itself, with another version of one task in its evidence
  const html = readFileSync(fileURLToPath(demo), 'utf8').replace(/("Policy answers":\s*["'`])policy-rubric-1/g, (_, start: string) => { changed++; return `${start}another rubric` })
  expect(changed).toBeGreaterThan(0)
  // The file refuses to run a changed script, so the copy to be tested has to lose its policy too.
  writeFileSync(info.outputPath('changed.html'), html)
  writeFileSync(info.outputPath('demo.html'), html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, ''))
  await page.goto(pathToFileURL(info.outputPath('changed.html')).href)
  await expect(page.getByRole('heading')).toHaveCount(0)
  await page.goto(`${pathToFileURL(info.outputPath('demo.html')).href}#/explanation/Policy%20answers`)
  await expect(page.locator('.rules')).toContainText('Not used on this task. The history has a task with this name, but its task version is missing or different.')
  await go(page, 'explanation/Ticket%20triage')
  await expect(page.locator('.rules')).not.toContainText('Not used on this task')
})

test('NR-03 a history that states no version is not shown as ready to use', async ({ page }) => {
  const { name, id } = await post(page, known(`u${process.pid}${Date.now()}`, () => '', ''))
  const h = await register(page, id)
  await page.goto('/#/studio'); await ready(page)
  await go(page, 'method')
  const line = page.getByRole('table', { name: 'Registered histories' }).locator('tr', { hasText: name })
  await expect(line).toContainText('does not state the provider, task version')
  await expect(line).not.toContainText('Ready to use')
  await go(page, '')
  await page.getByText('Change prices and assumptions').click()
  await expect(page.getByLabel('History of known models').locator(`option[value="${h.id}"]`)).toHaveCount(0)
})

test('NR-04 the planner tells missing pairs from missing prices', async ({ page }) => {
  const tag = `p${process.pid}${Date.now()}`, about = { provider: 'Acme', checkpoint: 'v2.1', run_date: '2026-12-01', task_version: 'rubric 1' }
  await register(page, (await post(page, known(tag, () => 'rubric 1'))).id)
  await use(page, [...Array.from({ length: 20 }, (_, i): Line => [`a${i}`, 'qa', `${tag}Model-0`, 1, { ...about, cost: 0.01 }]), ...Array.from({ length: 20 }, (_, i): Line => [`b${i}`, 'qa', 'NewModel', 1, { ...about, cost: 0.002 }])])
  await go(page, 'evidence')
  await expect(page.locator('.plan')).toContainText('No item here has a graded answer from both models')
  await expect(page.locator('.plan')).toContainText('until both models have graded answers on the same items')
  await expect(page.locator('.plan')).not.toContainText('price is missing')
  await expect(page.locator('.plan')).not.toContainText('until every price is entered')
})
