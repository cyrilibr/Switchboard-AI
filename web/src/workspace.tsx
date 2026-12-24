import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import client from '#client'
import { useAsync, type Async } from './hooks'
import { Trouble } from './ui'
import { ApiError, type EvidenceSummary, type Result, type Settings } from './types'

const START: Omit<Settings, 'evidence_id' | 'incumbent_run' | 'challenger_run'> = {
  incumbent_by_task: {}, task_floor: 0.05, overall_floor: 0.02, monthly_requests: 250_000, shares: null, prices: {}, challenger_price_multiple: 1, label_price: null,
  error_cost: 0, incumbent_graded: true, planned_labels: null, months: 12, challenger_outage: 0, challenger_retry_rate: 0, use_history: true, history_id: null, cost_basis: {},
}
/** Fresh settings for a file. Only the invented example gets a label price; for real files it stays unknown until someone enters it. */
export function settingsFor(e: EvidenceSummary): Settings {
  return { ...START, evidence_id: e.id, incumbent_run: e.runs[0]!.run, challenger_run: (e.runs[1] ?? e.runs[0])!.run, label_price: e.synthetic ? 0.5 : null, monthly_requests: e.synthetic ? 250_000 : 100_000 }
}

interface Workspace {
  evidence: Async<EvidenceSummary[]>
  settings: Settings | null
  set: (patch: Partial<Settings>) => void
  use: (e: EvidenceSummary) => void
  refresh: () => Promise<EvidenceSummary[]>
  /** Changes with the settings and with every import or registered history. Answers are tied to it. */
  version: string
  result: Async<Result>
}
const Context = createContext<Workspace | null>(null)
export const useWorkspace = () => use(Context)!
const KEY = `switchboard-settings-2-${client.demo ? 'demo' : 'app'}`

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [turn, setTurn] = useState(0)
  const evidence = useAsync(async () => {
    const list = await client.evidence()
    if (list.length) return list
    await client.loadExample()
    return client.evidence()
  }, `evidence${turn}`)
  const [settings, put] = useState<Settings | null>(() => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') } catch { return null } })
  const list = evidence.data, current = evidence.fresh
  useEffect(() => {
    if (!list || !current) return // while the list is read again it does not know a new import yet, and must not replace it
    const mine = list.find((e) => e.id === settings?.evidence_id)
    const runs = mine?.runs.map((r) => r.run) ?? []
    if (settings && runs.includes(settings.incumbent_run) && runs.includes(settings.challenger_run)) return
    const pairs = list.filter((e) => e.runs.length > 1)
    const first = pairs.filter((e) => e.runs.length === 2).at(-1) ?? pairs.at(-1)
    if (first) put(settingsFor(first))
  }, [list, current, settings])
  useEffect(() => { try { if (settings) sessionStorage.setItem(KEY, JSON.stringify(settings)) } catch { /* private windows may refuse storage */ } }, [settings])
  const ready = settings && list?.some((e) => e.id === settings.evidence_id)
  // `turn` counts imports and registered histories, which can change the answer to the same settings.
  const version = `${turn} ${JSON.stringify(settings)}`
  const last = useAsync(ready ? (signal) => client.evaluate(settings, signal) : null, version, 90)
  // An answer about another file is never left on screen, not even while the new one is on its way.
  const result = useMemo(() => (last.data && last.data.settings.evidence_id !== settings?.evidence_id ? { ...last, data: null } : last), [last, settings])
  const set = useCallback((patch: Partial<Settings>) => put((s) => s && { ...s, ...patch }), [])
  const pick = useCallback((e: EvidenceSummary) => put(settingsFor(e)), [])
  const refresh = useCallback(async () => { const l = await client.evidence(); setTurn((t) => t + 1); return l }, [])
  const value = useMemo(() => ({ evidence, settings, set, use: pick, refresh, result, version }), [evidence, settings, set, pick, refresh, result, version])
  return <Context value={value}>{children}</Context>
}

/** Shown instead of a verdict when the current settings could not be worked out. No earlier answer stands in for it. */
export function Failed() {
  const { settings: s, set, use: start, result, evidence } = useWorkspace()
  const error = evidence.error ?? result.error
  if (!error) return null
  const file = evidence.data?.find((e) => e.id === s?.evidence_id)
  const refused = error instanceof ApiError && error.code !== 'offline'
  return (
    <div className="failed">
      <Trouble error={error} retry={evidence.error ? evidence.retry : result.retry} />
      <p>There is no answer for your current settings.</p>
      {refused && s && file && (
        <div className="actions">
          {s.use_history && <button type="button" className="second" onClick={() => set({ use_history: false, history_id: null })}>Decide without history</button>}
          <button type="button" className="second" onClick={() => start(file)}>Reset the settings</button>
        </div>
      )}
    </div>
  )
}
