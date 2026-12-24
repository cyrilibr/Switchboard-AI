import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const port = process.env.SWITCHBOARD_PORT ?? '8397' // another port lets two browsers be tested at the same time
const root = fileURLToPath(new URL('..', import.meta.url))
/** Runs against the real server with a new database, and against the built one-file demo opened from disk. */
export default defineConfig({
  testDir: 'tests', workers: 3, fullyParallel: true, timeout: 30_000, reporter: 'list',
  projects: [{ name: 'main', testMatch: ['app.spec.ts', 'demo.spec.ts', 'advisor.spec.ts'] }, { name: 'import', testMatch: ['import.spec.ts', 'remediation.spec.ts'], dependencies: ['main'] }],
  use: { browserName: process.env.SWITCHBOARD_BROWSER === 'firefox' ? 'firefox' : 'chromium', baseURL: `http://127.0.0.1:${port}/`, viewport: { width: 1440, height: 900 } },
  webServer: { command: process.env.SWITCHBOARD_PYTHON ? `"${process.env.SWITCHBOARD_PYTHON}" tests/serve.py` : `"${root}.venv/Scripts/python.exe" tests/serve.py`, url: `http://127.0.0.1:${port}/api/health`, reuseExistingServer: false },
})
