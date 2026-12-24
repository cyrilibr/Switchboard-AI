/** Screenshots of every workspace. Usage: node tests/shots.mjs URL OUT_DIR [only-this-width] [page,page] */
import { chromium } from '@playwright/test'

const [url, out, only, pages] = process.argv.slice(2)
const all = { advisor: '', models: 'models', model: 'models/claude-opus-5.6', stack: 'stack', arena: 'arena', costs: 'costs', decision: 'studio', explanation: 'explanation/Policy%20answers', evidence: 'evidence', scenarios: 'scenarios', challenge: 'challenge', research: 'research', method: 'method', how: 'how' }
const browser = await chromium.launch()
for (const width of [1440, 820, 360].filter((w) => !only || only === 'all' || Number(only) === w)) {
  const page = await browser.newPage({ viewport: { width, height: width === 360 ? 740 : 900 } })
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(width, m.type(), m.text()))
  page.on('pageerror', (e) => console.log(width, 'page error', e.message))
  for (const [name, hash] of Object.entries(all).filter(([n]) => !pages || pages.split(',').includes(n))) {
    await page.goto(`${url}#/${hash}`)
    await page.locator('h1').first().waitFor()
    await page.locator('.loading').first().waitFor({ state: 'detached' }).catch(() => {})
    await page.waitForTimeout(1500)
    if (name === 'challenge') {
      await page.screenshot({ path: `${out}/${name}-start-${width}.png`, fullPage: true })
      await page.getByRole('button', { name: 'Start this case' }).click()
      for (const n of [32, 64, 128]) { await page.getByRole('button', { name: `${n} more` }).click(); await page.waitForTimeout(250) }
      await page.waitForTimeout(1000)
      await page.screenshot({ path: `${out}/${name}-play-${width}.png`, fullPage: true })
      await page.getByRole('button', { name: 'Switch', exact: true }).click()
      await page.waitForTimeout(1500)
    }
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if (wide > 0) console.log(width, name, `overflows by ${wide}px`)
    await page.screenshot({ path: `${out}/${name}-${width}.png`, fullPage: true })
  }
  await page.close()
}
await browser.close()
