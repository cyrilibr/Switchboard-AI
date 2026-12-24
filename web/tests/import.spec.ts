import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

// Runs after the others: a new import becomes the first thing later visitors see.
const open = async (page: Page) => { await page.goto('/#/studio'); await expect(page.locator('.verdictline')).toBeVisible() }
const row = (page: Page, task: string) => page.locator('.taskrow', { hasText: task })

test('bad files are refused with row numbers, good files can be judged', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Import results' }).click()
  const pick = page.locator('#results-file')
  await pick.setInputFiles({ name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from('item_id,task,model,status,score\n1,A,m1,correct,1\n2,A,m1,wonderful,1\n3,A,m1,,7\n') })
  await expect(page.getByRole('alert')).toContainText('Row 3')
  await expect(page.getByRole('alert')).toContainText('Row 4')
  let csv = 'item_id,task,model,status,score\n'
  for (let i = 0; i < 80; i++) for (const m of ['old', 'new']) csv += `q${i},Sorting,${m},,${i % 10 === 0 ? 0 : 1}\n`
  await pick.setInputFiles({ name: 'mine.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await expect(page.getByText('Imported 160 answers')).toBeVisible()
  await page.getByRole('button', { name: 'Decide with these results' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(row(page, 'Sorting')).toContainText('Price missing')
  await expect(page.getByLabel('Price per graded answer')).toHaveValue('')
  await expect(page.getByText('This is an invented example', { exact: false })).toHaveCount(0)
})

test('grades from Compare can be judged in Decision Studio', async ({ page }) => {
  const side = (name: string, provider: string) => ({ name, provider, checkpoint: '' })
  const cases = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, date: '2026-12-24', a: 'right', b: i < 9 ? 'wrong' : 'right', prefer: i < 9 ? 'a' : 'same' }))
  await page.goto('/#/arena')
  await page.evaluate((r) => localStorage.setItem('switchboard-arena-1', r), JSON.stringify({ setup: { task: 'Coding', rubric: 'It runs.', a: side('Claude Sonnet 5.5', 'Anthropic'), b: side('GPT-6.1 Sol', 'OpenAI') }, cases }))
  await page.reload()
  await expect(page.getByRole('heading', { name: 'You prefer Claude Sonnet 5.5' })).toBeVisible()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save grades for Decision Studio' }).click()])
  await open(page)
  // A slow list of files: the page still knows only the old ones when the new one is opened, and must not go back to them.
  await page.route('**/api/evidence', async (r) => { if (r.request().method() === 'GET') await new Promise((go) => setTimeout(go, 700)); await r.continue() })
  await page.getByRole('button', { name: 'Import results' }).click()
  await page.locator('#results-file').setInputFiles({ name: 'my-comparison.csv', mimeType: 'text/csv', buffer: readFileSync(await file.path()) })
  await expect(page.getByText('Imported 24 answers')).toBeVisible()
  await page.getByRole('button', { name: 'Decide with these results' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByLabel('Evidence', { exact: true }).locator('option:checked')).toHaveText('my-comparison.csv')
  await expect(row(page, 'Coding')).toContainText('12 shared answers')
})
