import { ApiError, type Client } from './types'

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let reply: Response
  try {
    reply = await fetch(`/api${path}`, init)
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new ApiError('The local server is not answering. Check that its window is still open, then try again.', 'offline')
  }
  const body = await reply.json().catch(() => null)
  if (!reply.ok) {
    const e = body?.error
    throw new ApiError(e?.message ?? `The server answered with an error (${reply.status}).`, e?.code ?? 'unknown', e?.problems, e?.total)
  }
  return body as T
}
const post = <T,>(path: string, body: unknown = {}, signal?: AbortSignal) => call<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })

const client: Client = {
  demo: false,
  evidence: () => call('/evidence'),
  evidenceOne: (id) => call(`/evidence/${id}`),
  loadExample: () => post('/evidence/example'),
  importFile: (file, source, licence) => {
    const q = new URLSearchParams({ filename: file.name })
    if (source) q.set('source', source)
    if (licence) q.set('licence', licence)
    return call(`/evidence?${q}`, { method: 'POST', body: file })
  },
  priors: () => call('/priors'),
  registerPrior: (evidence_id) => post('/priors', { evidence_id }),
  evaluate: (s, signal) => post('/scenarios', s, signal),
  plan: (s, signal) => post('/plan', s, signal),
  save: (s, sha) => post('/decisions', { ...s, expected_sha256: sha }),
  decisions: () => call('/decisions'),
  recordUrl: (id, format) => `/api/decisions/${id}/record?format=${format}`,
  exampleUrl: '/api/evidence/example.csv',
  research: () => call('/research'),
  cases: () => call('/challenge/cases'),
  start: (id, s) => post('/challenge', { case: id, ...s }),
  probe: (id, labels) => post(`/challenge/${id}/probe`, { labels }),
  commit: (id, choice) => post(`/challenge/${id}/commit`, { choice }),
}
export default client
