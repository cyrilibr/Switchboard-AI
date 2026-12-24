import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url))

/** Puts the script and styles inside index.html, so the demo is one file that opens from disk. The page forbids itself any connection and any code but its own. */
function oneFile(): Plugin {
  return {
    name: 'one-file',
    enforce: 'post',
    generateBundle(_, bundle) {
      const page = bundle['index.html']
      if (page?.type !== 'asset') return
      let html = String(page.source)
      const allowed: Record<'script' | 'style', string[]> = { script: [], style: [] }
      const put = (kind: 'script' | 'style', text: string) => { const own = text.replace(/\r\n?/g, '\n'); allowed[kind].push(`'sha256-${createHash('sha256').update(own).digest('base64')}'`); return own }
      for (const [name, part] of Object.entries(bundle)) {
        if (part.type === 'chunk') {
          const code = put('script', part.code.replace(/<\/script/gi, '<\\/script'))
          html = html.replace(/<script type="module"[^>]*><\/script>/, '').replace('</body>', () => `<script type="module">${code}</script></body>`)
        } else if (name.endsWith('.css')) html = html.replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${put('style', String(part.source))}</style>`)
        else continue
        delete bundle[name]
      }
      const policy = `default-src 'none'; script-src ${allowed.script.join(' ')}; style-src ${allowed.style.join(' ')}; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'`
      html = html.replace('<meta charset="utf-8" />', (m) => `${m}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`)
      // The font licence asks for its text to travel with the fonts.
      page.source = `${html}\n<!--\n${readFileSync(at('../docs/licences.md'), 'utf8')}\n-->\n`
    },
  }
}

export default defineConfig(({ mode }) => {
  const demo = mode === 'demo'
  return {
    base: './',
    plugins: [react(), ...(demo ? [oneFile()] : [])],
    // The demo swaps the server client for a bundled one. The full app never contains challenge answers.
    resolve: { alias: { '#client': at(demo ? './src/client.demo.ts' : './src/client.http.ts') } },
    build: { outDir: demo ? 'dist-demo' : 'dist', assetsInlineLimit: demo ? Number.MAX_SAFE_INTEGER : 0, modulePreload: false },
    server: { proxy: { '/api': 'http://127.0.0.1:8321' } },
  }
})
