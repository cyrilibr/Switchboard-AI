import { readFileSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import SNAPSHOT from '../../switchboard/catalogue/snapshot.json' with { type: 'json' }

const demo = new URL('../dist-demo/index.html', import.meta.url).href
const box = (page: Page) => page.getByRole('textbox', { name: /Describe it in your own words/ })
const stage = (page: Page, name: string) => page.locator('.stageof', { has: page.getByRole('heading', { name, exact: true, level: 2 }) })
const kind = (page: Page, name: string) => page.getByRole('group', { name: 'Kinds of task' }).getByRole('checkbox', { name, exact: true })
const pick = (page: Page, name: string) => page.getByRole('group', { name: 'Kinds of task' }).getByText(name, { exact: true })
const go = (page: Page, hash: string) => page.evaluate((h) => { location.hash = h }, `#/${hash}`)
const inApi = (page: Page) => page.getByText('By API, in my own software', { exact: true }).click()
/** Judges one pair of answers and gives back the answer that was shown first, which got the better grade. */
const judge = async (page: Page, a: string, b: string) => {
  await page.getByLabel('The request you gave to both').fill('secret request')
  await page.getByLabel(`Answer from ${a}`).fill('alpha text')
  await page.getByLabel(`Answer from ${b}`).fill('beta text')
  await page.getByRole('button', { name: 'Hide the names and judge' }).click()
  await expect(page.locator('main')).not.toContainText(a)
  await expect(page.locator('main')).not.toContainText(b)
  await expect(page.getByRole('button', { name: 'Save and show the names' })).toBeDisabled()
  const one = await page.locator('.answer').first().textContent()
  await page.getByRole('group', { name: 'Grade for answer 1' }).getByText('Good', { exact: true }).click()
  await page.getByRole('group', { name: 'Grade for answer 2' }).getByText('Not usable', { exact: true }).click()
  await page.getByRole('group', { name: 'Which would you rather have?' }).getByText('Answer 1', { exact: true }).click()
  await page.getByRole('button', { name: 'Save and show the names' }).click()
  return one
}
/** The demo keeps the stack for the tab only, the app keeps it. */
const setStack = async (page: Page, stack: object) => { await page.evaluate((s) => { for (const box of [localStorage, sessionStorage]) box.setItem('switchboard-stack-1', s) }, JSON.stringify(stack)); await page.reload() }

for (const [where, base] of [['app', '/'], ['offline file', demo]] as const) {
  test.describe(where, () => {
    test.beforeEach(async ({ page, context }) => {
      page.on('pageerror', (e) => { throw e })
      if (where !== 'app') await context.setOffline(true)
      await page.goto(base)
    })

    test('the first screen answers before anything is typed, then answers the visitor', async ({ page }) => {
      await expect(page.getByText('An example:', { exact: false })).toBeVisible()
      await expect(page.getByRole('heading', { level: 2, name: /^Start with .+ for coding$/ })).toBeVisible()
      const sent: string[] = []
      page.on('request', (r) => sent.push(r.url() + (r.postData() ?? '')))
      await box(page).fill('Please translate my zebra letter')
      await expect(kind(page, 'Translation')).toBeChecked()
      await expect(stage(page, 'Coding')).toHaveCount(0)
      await expect(stage(page, 'Translation')).toContainText('No fitting test')
      await expect(page.getByText('An example:', { exact: false })).toHaveCount(0)
      expect(sent.filter((x) => x.includes('zebra') || x.includes('/api/advise'))).toEqual([])
      expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('zebra')
    })

    test('coding and documentation: two kinds of task, each with its own test and unit', async ({ page }) => {
      await box(page).fill('I need to debug a Python pipeline and write documentation.')
      await expect(kind(page, 'Coding')).toBeChecked()
      await expect(kind(page, 'Writing and editing')).toBeChecked()
      const coding = stage(page, 'Coding'), writing = stage(page, 'Writing and editing')
      expect(await coding.locator('.picks > li').count()).toBeGreaterThan(1)
      await expect(coding).toContainText('LiveBench 2.0, coding')
      await expect(coding.locator('.score').first()).toContainText('of 100')
      await coding.getByText('Why these, and what is missing').click()
      await expect(coding).toContainText('That is missing evidence, not a low score.')
      await expect(writing).toContainText('Arena, writing and language')
      await expect(writing.locator('.score').first()).toHaveText('Best rating here')
      await expect(writing.locator('.score').nth(1)).toContainText(/^\d\d? of 100 votes against the best/)
      await expect(page.getByText('a kind named from a keyword was right 85 times in 100', { exact: false })).toBeVisible()
      await pick(page, 'Writing and editing').click()
      await expect(writing).toHaveCount(0)
      await pick(page, 'Maths').click()
      await expect(stage(page, 'Maths')).toContainText('Direct test')
    })

    test('my subscriptions and a PDF: a marked way out first, then only what I use', async ({ page }) => {
      await box(page).fill('I only have my existing subscriptions and want to summarize a PDF.')
      await expect(page.getByRole('checkbox', { name: 'Reads PDF files' })).toBeChecked()
      await expect(page.getByRole('checkbox', { name: /Only what I already use/ })).toBeChecked()
      await expect(page.getByText('You have not said what you use yet', { exact: false })).toBeVisible()
      await expect(stage(page, 'Summarising and extracting')).toContainText('These models are outside it')
      await page.getByRole('link', { name: 'Add your apps and models' }).click()
      await page.getByRole('checkbox', { name: /^Claude/ }).first().check()
      await page.getByRole('group', { name: 'Models you can choose there' }).getByRole('checkbox', { name: 'Claude Sonnet 5.6' }).check()
      await page.getByRole('link', { name: /^Ask the advisor/ }).click()
      await expect(box(page)).toHaveValue(/subscriptions/) // the request survives a visit to another page
      const list = stage(page, 'Summarising and extracting').locator('.picks > li')
      await expect(list.first()).toContainText('Anthropic')
      for (const text of await list.allTextContents()) expect(text).toContain('Anthropic')
      await expect(list.getByText('Check that your plan offers this model.')).not.toHaveCount(0)
      await box(page).fill('Fix a bug in my code with my existing subscriptions')
      await expect(stage(page, 'Coding').locator('.picks > li', { hasText: 'Claude Sonnet 5.6' })).toContainText('You confirmed that you can use it.')
      await page.reload()
      await page.evaluate(() => { location.hash = '#/stack' })
      await expect(page.getByRole('checkbox', { name: 'Claude Sonnet 5.6' }).first()).toBeChecked()
    })

    test('the page claims no more for a reading or for one model than was measured', async ({ page }) => {
      const box = page.getByLabel('Describe it in your own words', { exact: false }), next = page.getByRole('region', { name: /^Start with/ })
      await box.fill('debug my python script')
      await expect(page.getByText('a kind named from a keyword was right 85 times in 100', { exact: false })).toBeVisible()
      await box.fill('debug my python script, write documentation and summarize a report')
      await expect(page.getByText('such as “Summarising and extracting” were right only 27 times in 64', { exact: false })).toBeVisible()
      await page.getByText('More requirements and request size').click()
      await page.getByLabel('Reads audio').check() // no model that hears was measured on summaries
      await expect(next).toContainText('is close to the best in both measured tasks. The other task has no score to compare.')
    })

    test('priority and tolerance change the answer, and the score shown is the published one', async ({ page }) => {
      await box(page).fill('solve my calculus equations')
      await inApi(page)
      const first = stage(page, 'Maths').locator('.picks > li').first()
      await page.getByText('Best score', { exact: true }).click()
      await expect(first).toContainText('Best supported')
      const name = (await first.getByRole('heading').textContent())!
      const m = SNAPSHOT.models.find((x) => x.name === name)!, s = SNAPSHOT.scores.find((x) => x.model === m.id && x.benchmark === 'frontiermath-1-3' && x.headline)!
      expect(s.score).toBe(Math.max(...SNAPSHOT.scores.filter((x) => x.benchmark === 'frontiermath-1-3' && x.headline).map((x) => x.score)))
      await expect(first.locator('.score b')).toHaveText((s.score * 100).toFixed(1).replace('.0', ''))
      await page.getByText('Low cost', { exact: true }).first().click()
      await expect(first).toContainText('Low cost')
      const cheap = await first.getByRole('heading').textContent()
      await stage(page, 'Maths').getByText('Why these, and what is missing').click()
      await page.getByRole('slider', { name: /Points you would give up/ }).fill('0')
      await expect(first.getByRole('heading')).not.toHaveText(cheap!)
    })

    test('in a chat app the score decides, by API also the price of the very runs that were scored', async ({ page }) => {
      await box(page).fill('debug my python code')
      const list = stage(page, 'Coding').locator('.picks > li')
      await expect(page.getByRole('radio', { name: 'In a chat app' })).toBeChecked()
      await expect(list.first()).toContainText('Best supported')
      expect((await list.allTextContents()).join()).not.toContain('$')
      await inApi(page)
      await expect(list.first()).toContainText('Balanced')
      await expect(list.first()).toContainText('for one task of this test, hidden thinking included')
      const shown = await Promise.all((await list.all()).map(async (x) => [await x.getByRole('heading').textContent(), await x.textContent()] as const))
      for (const [name, text] of shown) {
        const id = SNAPSHOT.models.find((m) => m.name === name)!.id, s = SNAPSHOT.scores.find((x) => x.model === id && x.benchmark === 'livebench-coding' && x.headline)! as { cost?: number }
        expect(text).toContain(`$${s.cost!.toFixed(2)}`)
      }
      await box(page).fill('make a website for my bakery')
      await expect(stage(page, 'Coding')).toContainText('Judged by “Votes on web pages and apps”, because you wrote “website”.')
      await page.getByRole('button', { name: 'Use “Fixing real bugs” instead' }).click()
      await expect(stage(page, 'Coding')).toContainText('LiveBench 2.0, coding')
    })

    test('a kind of task that was switched off is named, and a new request starts afresh', async ({ page }) => {
      await box(page).fill('debug my python code')
      await pick(page, 'Coding').click()
      await expect(stage(page, 'Coding')).toHaveCount(0)
      await expect(page.getByText('You switched off Coding, but your text mentions it.', { exact: false })).toBeVisible()
      await page.getByRole('button', { name: 'Use the kinds found in the text' }).click()
      await expect(stage(page, 'Coding')).toBeVisible()
      await pick(page, 'Coding').click()
      await box(page).fill('')
      await box(page).fill('fix the bug in my javascript')
      await expect(stage(page, 'Coding')).toBeVisible()
    })

    test('a model from my own stack is never listed as something I lack', async ({ page }) => {
      await setStack(page, { apps: ['openai'], models: ['claude-fable-5.2'] })
      await go(page, 'stack')
      const last = (name: string) => page.locator('tr', { has: page.getByRole('rowheader', { name, exact: true }) }).getByRole('cell').last()
      await expect(last('Maths')).toHaveText('You have it')
      await expect(last('Coding')).toHaveText('GPT-6.3 Astra, 88.6 of 100. Check your ChatGPT plan')
      await expect(last('Writing and editing')).toHaveText('Gemini 4 Carbon, rating 1540')
    })

    test('a link to another pair does not silently show or drop the open comparison', async ({ page }) => {
      await go(page, 'arena/coding/claude-sonnet-5.5/gpt-6.1-sol')
      await page.getByRole('button', { name: 'Start comparing' }).click()
      await go(page, 'arena/coding/claude-opus-5.6/gpt-6.3-astra') // nothing was graded, so nothing can be lost
      await expect(page.getByLabel('First model', { exact: true })).toHaveValue('Claude Opus 5.6')
      await go(page, 'arena/coding/claude-sonnet-5.5/gpt-6.1-sol')
      await judge(page, 'Claude Sonnet 5.5', 'GPT-6.1 Sol')
      for (const link of ['arena/writing/claude-sonnet-5.5/gpt-6.1-sol', 'arena/coding/claude-sonnet-5.6/gpt-6.3-astra']) {
        await go(page, link)
        await expect(page.getByText('This browser still holds 1 case of Claude Sonnet 5.5 and GPT-6.1 Sol on “Coding”.', { exact: false })).toBeVisible()
      }
      await page.getByRole('button', { name: 'Go on with Claude Sonnet 5.5 and GPT-6.1 Sol' }).click()
      await expect(page.getByRole('heading', { name: /^You prefer .+ so far$/ })).toBeVisible()
      await page.reload()
      await page.getByRole('button', { name: 'Delete 1 case and start the new one' }).click()
      await page.getByRole('button', { name: 'Start comparing' }).click()
      await expect(page.getByLabel('Answer from GPT-6.3 Astra')).toBeVisible()
    })

    test('making the window smaller never cuts the page or its cords off', async ({ page }) => {
      await box(page).fill('debug my python code and write documentation')
      for (const p of ['', 'studio', 'explanation', 'evidence', 'scenarios', 'challenge', 'research', 'method', 'models', 'models/gpt-6.3-astra', 'stack', 'arena', 'costs', 'how']) {
        await page.setViewportSize({ width: 1440, height: 900 })
        await go(page, p)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await expect(page.locator('.loading')).toHaveCount(0)
        for (const width of [820, 360]) {
          await page.setViewportSize({ width, height: 800 })
          await expect.poll(() => page.evaluate(() => {
            const wide = [...document.querySelectorAll('main svg')].filter((x) => { const a = x.getBoundingClientRect(), b = x.parentElement!.getBoundingClientRect(); return a.right > b.right + 1 || a.width > innerWidth })
            return [document.documentElement.scrollWidth - document.documentElement.clientWidth, wide.length]
          }), { message: `${p || 'advisor'} at ${width}` }).toEqual([0, 0])
        }
      }
    })

    test('words that mean nothing here lead to a choice, not to a guess', async ({ page }) => {
      await box(page).fill('hello there')
      await expect(page.getByText('No kind of task was recognised.', { exact: false })).toBeVisible()
      await expect(page.locator('.stageof')).toHaveCount(0)
      await box(page).fill('generate an image of a dragon')
      await expect(page.getByText('It has no evidence about image or video generators.', { exact: false })).toBeVisible()
    })

    test('the model list filters, compares inside one test and names what is missing', async ({ page }) => {
      await page.evaluate(() => { location.hash = '#/models' })
      await expect(page.getByRole('status').filter({ hasText: '57 models shown' })).toBeVisible()
      await page.getByLabel('Search').fill('opus')
      await page.getByRole('checkbox', { name: 'Compare Claude Opus 5.6' }).check()
      await page.getByRole('checkbox', { name: 'Compare Claude Opus 5.5' }).check()
      const side = page.getByRole('region', { name: 'Chosen models side by side' })
      await expect(side.locator('tr', { hasText: 'Expert science questions' })).toContainText('Not measured')
      await expect(page.getByText(/tests? measured all of them/)).toBeVisible()
      await page.getByLabel('Search').fill('no such thing')
      await expect(page.getByText('No model matches.', { exact: false })).toBeVisible()
      await page.evaluate(() => { location.hash = '#/models/claude-opus-5.6' })
      await expect(page.locator('tr', { hasText: 'OTIS' })).toContainText('93.3 to 100') // 45 problems cannot prove perfection
      await page.evaluate(() => { location.hash = '#/models/nothing' })
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('This model is not in the list')
    })

    test('two answers are judged blind, and only grades leave the page', async ({ page }) => {
      await page.evaluate(() => { location.hash = '#/arena/coding/claude-sonnet-5.5/gpt-6.1-sol' })
      await page.getByRole('button', { name: 'Start comparing' }).click()
      const winner = (await judge(page, 'Claude Sonnet 5.5', 'GPT-6.1 Sol')) === 'alpha text' ? 'Claude Sonnet 5.5' : 'GPT-6.1 Sol'
      await expect(page.getByRole('heading', { name: `You prefer ${winner} so far` })).toBeVisible()
      await expect(page.getByText('fewer than six clear preferences could easily be chance', { exact: false })).toBeVisible()
      const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save grades for Decision Studio' }).click()])
      const text = readFileSync(await file.path(), 'utf8')
      expect(text.trim().split('\n')).toHaveLength(3)
      for (const word of ['secret', 'alpha', 'beta']) { expect(text).not.toContain(word); expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(word) }
    })

    test('costs keep the unknown unknown', async ({ page }) => {
      await page.evaluate(() => { location.hash = '#/costs' })
      await expect(page.getByText('Enter what one graded answer costs you', { exact: false })).toBeVisible()
      await page.getByLabel('Model today').selectOption({ label: 'Claude Opus 5.6' })
      await page.getByLabel('Requests a month').fill('1000')
      await expect(page.locator('.stats')).toContainText('$22')
      await page.getByLabel('Model you consider').selectOption({ label: 'GPT-6.1 Terra' })
      await page.getByLabel('Kind of task').selectOption({ label: 'Learning and explaining' })
      await expect(page.getByText('Claude Opus 5.6 was not measured in this test', { exact: false })).toBeVisible()
      const second = await page.locator('.stats dd').nth(1).textContent()
      await page.getByLabel('Hidden thinking of Claude Opus 5.6').fill('5000') // billed as output, and only for this model
      await expect(page.locator('.stats')).toContainText('$122')
      expect(await page.locator('.stats dd').nth(1).textContent()).toBe(second)
    })
  })
}

test('the advisor works from the keyboard alone', async ({ page }) => {
  await page.goto(demo)
  const to = async (target: Locator) => { for (let i = 0; i < 80; i++) { if (await target.evaluate((e) => e === document.activeElement)) return; await page.keyboard.press('Tab') } throw new Error('Tab never reached it') }
  await to(box(page))
  await page.keyboard.type('solve my calculus equations')
  await to(kind(page, 'Coding'))
  await page.keyboard.press('Space')
  await expect(stage(page, 'Coding')).toBeVisible()
  await expect(stage(page, 'Maths')).toBeVisible()
  await to(page.getByRole('radio', { name: 'Best score' })) // Tab reaches the chosen one of a group, the arrows change it
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'Low cost' })).toBeChecked()
  const why = stage(page, 'Maths').locator('summary', { hasText: 'Why these' })
  await to(why)
  await page.keyboard.press('Enter')
  await expect(stage(page, 'Maths').getByRole('slider', { name: /Points you would give up/ })).toBeVisible()
  await to(page.getByRole('link', { name: /See all 57 models/ }))
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Models')
  await expect(page.locator('main')).toBeFocused()
})

test('old data says that it is old, and unconfirmed models are not called confirmed', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-10T12:00:00Z'))
  await page.goto(demo)
  await expect(page.getByText('Models and prices as of', { exact: false })).not.toContainText('days ago')
  await page.clock.setFixedTime(new Date('2027-06-01T12:00:00Z'))
  await page.reload()
  await expect(page.getByText('Models and prices as of', { exact: false })).toContainText('159 days ago. Newer models are missing and prices may be wrong.')
  await setStack(page, { apps: ['openai', 'anthropic'], models: ['claude-sonnet-5.6'] })
  await go(page, 'stack')
  await expect(page.locator('tr', { hasText: 'Writing and editing' })).toContainText('Check your plan')
})

test('the offline file forbids itself connections and foreign code', async ({ page }) => {
  await page.goto(demo)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const blocked = await page.evaluate(async () => {
    const seen: string[] = []
    document.addEventListener('securitypolicyviolation', (e) => seen.push(e.effectiveDirective))
    const script = document.createElement('script')
    script.textContent = 'window.planted = true'
    document.body.append(script)
    const image = new Image()
    image.src = 'https://example.com/x.png'
    await fetch('https://example.com/').catch(() => {})
    await new Promise((done) => setTimeout(done, 200))
    return { seen, planted: 'planted' in window }
  })
  expect(blocked.planted).toBe(false)
  for (const d of ['connect-src', 'img-src']) expect(blocked.seen).toContain(d)
  expect(blocked.seen.some((d) => d.startsWith('script-src'))).toBe(true)
})

test('every page fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto(demo)
  for (const p of ['', 'models', 'models/gpt-6.3-astra', 'stack', 'arena', 'costs', 'how', 'studio']) {
    await page.evaluate((h) => { location.hash = `#/${h}` }, p)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), p).toBeLessThanOrEqual(0)
  }
})
