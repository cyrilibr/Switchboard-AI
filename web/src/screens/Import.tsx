import { useEffect, useRef, useState } from 'react'
import client from '#client'
import { int } from '../format'
import { ApiError, type EvidenceFull, type PriorInfo } from '../types'
import { useAsync } from '../hooks'
import { Select, Table, Trouble } from '../ui'
import { useWorkspace } from '../workspace'

const COLUMNS = [
  ['item_id', 'yes', 'The same id in every run. This is what pairs two answers.'],
  ['task', 'yes', 'The kind of work, such as "Ticket triage".'],
  ['task_version', 'no', 'Names the exact work and its grading rules, such as "triage rubric 3". One value per task. A history is used on a task only if both files state the same version, so change it when the work or the grading changes.'],
  ['model', 'yes', 'Model name.'],
  ['status', 'yes', 'correct, partial, incorrect, unparsed, failed_call, empty or missing. Leave it blank to derive it from the score.'],
  ['score', 'yes', '0 to 1. Leave it empty when the call failed.'],
  ['run_id', 'no', 'Needed if a model was run more than once.'],
  ['input_tokens, output_tokens', 'no', 'Needed to work out cost from a price.'],
  ['cost', 'no', 'Logged cost of this call in dollars. Used unless you enter a price for that run.'],
  ['provider, checkpoint, run_date, lineage', 'no', 'Identify the run. A history is used only if provider and checkpoint match. Lineage names the model family and is needed to check a history fairly.'],
  ['prompt_hash', 'no', 'Catches the same prompt counted twice. Prompt text is never stored.'],
]

/** A history leaves one model family out and needs three models besides it. */
const enough = (e: { runs?: { model: string }[]; report?: EvidenceFull['report'] }) => new Set((e.report?.runs ?? e.runs ?? []).map((r) => r.model)).size >= 4

function verdictOn({ usable, validation: v }: PriorInfo): string {
  const loss = `decision loss ${v.pooled_loss?.toFixed(3)} against ${v.plain_loss?.toFixed(3)}`
  const families = v.families_unknown?.length ? ` ${v.families_unknown.length} models state no family and were treated as unrelated, which can make this check too easy.` : ''
  if (!usable && v.reason) return v.reason
  const unknown = usable && v.tasks_unidentified?.length ? ` It cannot be used on ${v.tasks_unidentified.join(', ')}, because the task version, provider or checkpoint is missing there.` : ''
  return (usable ? `Ready to use. With whole model families left out, pooling did at least as well as the plain rule (${loss}).` : `Stored but not used. With whole model families left out, pooling did worse than the plain rule (${loss}).`) + unknown + families
}

/** Histories already registered, and a way to register a file that was imported earlier. */
export function Histories() {
  const { evidence, refresh, version } = useWorkspace()
  const [file, setFile] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const list = useAsync(() => client.priors(), version.split(' ')[0]!)
  const files = (evidence.data ?? []).filter(enough)
  const chosen = files.find((e) => String(e.id) === file) ?? files.at(-1)
  const register = () => {
    setBusy(true); setError(null)
    client.registerPrior(chosen!.id).then(refresh).catch(setError).finally(() => setBusy(false))
  }
  const items = (h: PriorInfo) => Object.values(h.validation.support ?? {}).map((x) => x.probe + x.judge)
  return (
    <div className="histories">
      <h3>Registered histories</h3>
      {list.error && <Trouble error={list.error} retry={list.retry} />}
      {list.data?.length === 0 && <p>None yet.</p>}
      {!!list.data?.length && <Table caption="Registered histories" hideCaption rows={list.data} columns={[{ head: 'History', cell: (h) => `${h.id}, ${h.body.source}` }, { head: 'Models', num: true, cell: (h) => h.body.known_models }, { head: 'Tasks', cell: (h) => h.body.tasks.map((t, i) => `${t} (${h.body.task_versions?.[i] ?? 'no version'})`).join(', ') }, { head: 'Families left out in turn', cell: (h) => h.validation.families_held_out?.join(', ') ?? 'none' }, { head: 'Items per task in the check', num: true, cell: (h) => (items(h).length ? `${int(Math.min(...items(h)))} to ${int(Math.max(...items(h)))}` : 'none') }, { head: 'Result', cell: verdictOn }]} />}
      {chosen ? <div className="setup"><Select label="Imported file with at least four models" value={String(chosen.id)} options={files.map((e) => ({ value: String(e.id), label: e.filename }))} onChange={setFile} /><button type="button" className="second" disabled={busy} onClick={register}>{busy ? 'Checking the history' : 'Register as history'}</button></div>
        : <p>No imported file has the four models a history needs.</p>}
      {error && <p role="alert" className="error">{error.message}</p>}
    </div>
  )
}

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null)
  const pick = useRef<HTMLInputElement>(null)
  const { refresh, use } = useWorkspace()
  const [source, setSource] = useState('')
  const [licence, setLicence] = useState('')
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const [error, setError] = useState<ApiError | Error | null>(null)
  const [done, setDone] = useState<EvidenceFull | null>(null)
  const [prior, setPrior] = useState<PriorInfo | Error | null>(null)
  useEffect(() => { box.current?.showModal() }, [])

  async function send(file: File | undefined) {
    if (!file || busy) return
    setBusy(true); setError(null); setDone(null); setPrior(null)
    try {
      setDone(await client.importFile(file, source, licence))
      await refresh()
    } catch (e) { setError(e as Error) } finally { setBusy(false); if (pick.current) pick.current.value = '' }
  }
  async function judge() {
    const all = await refresh()
    const e = all.find((x) => x.id === done!.id)
    if (e) { use(e); box.current?.close() }
  }
  const runs = done?.report.runs.length ?? 0
  return (
    <dialog ref={box} className="import" aria-labelledby="import-title" onClose={onClose}>
      <header><h2 id="import-title">Import results</h2><button type="button" className="quiet" onClick={() => box.current?.close()}>Close</button></header>
      {!done && (
        <>
          <p>One row per model answer, as CSV or JSONL. The file stays on this computer. If any row is wrong, nothing is stored.</p>
          <div className="pair">
            <label className="field">Where the results come from (optional)<span className="box"><input value={source} maxLength={300} onChange={(e) => setSource(e.target.value)} /></span></label>
            <label className="field">Licence (optional)<span className="box"><input value={licence} maxLength={100} onChange={(e) => setLicence(e.target.value)} /></span></label>
          </div>
          <div className={`drop${over ? ' over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void send(e.dataTransfer.files[0]) }}>
            <input ref={pick} id="results-file" className="sr" type="file" accept=".csv,.jsonl" disabled={busy} onChange={(e) => void send(e.target.files?.[0])} />
            <label htmlFor="results-file" className="button">{busy ? 'Checking the file' : 'Choose a file'}</label>
            <span>or drop it here. Up to 50 MB and 500,000 rows.</span>
          </div>
          {error && (
            <div className="trouble" role="alert">
              <p>{error.message}</p>
              {error instanceof ApiError && error.problems.length > 0 && <ol>{error.problems.map((p, i) => <li key={i}>{p.row ? `Row ${p.row}: ` : ''}{p.message}</li>)}</ol>}
              {error instanceof ApiError && error.total > error.problems.length && <p>{int(error.total - error.problems.length)} more problems are not shown.</p>}
            </div>
          )}
          <details><summary>Columns the file can have</summary><Table caption="Columns" hideCaption rows={COLUMNS} columns={[{ head: 'Column', cell: (r) => <code>{r[0]}</code> }, { head: 'Required', cell: (r) => r[1] }, { head: 'Meaning', cell: (r) => r[2] }]} /></details>
          <p><a href={client.exampleUrl} download>Download the example file</a> to see the format. Its models and results are invented.</p>
        </>
      )}
      {done && (
        <div role="status">
          <h3>Imported {int(done.rows)} answers</h3>
          <p>{int(done.report.items)} items, {done.report.tasks.length} tasks, {runs} runs.</p>
          {done.report.warnings.length > 0 ? <><h4>Worth checking</h4><ul className="notes">{done.report.warnings.map((w, i) => <li key={i}>{w.message}</li>)}</ul></> : <p>No data problems found.</p>}
          <div className="actions">
            {runs > 1 && <button type="button" onClick={() => void judge()}>Decide with these results</button>}
            {enough(done) && !prior && <button type="button" className="second" onClick={() => client.registerPrior(done.id).then((p) => { setPrior(p); return refresh() }, setPrior)}>Use as history of known models</button>}
            <button type="button" className="quiet" onClick={() => setDone(null)}>Import another file</button>
          </div>
          {runs < 2 && <p>This file has one run. A decision needs answers from two models on the same items, in one file.</p>}
          {prior instanceof Error && <p role="alert" className="error">{prior.message}</p>}
          {prior && !(prior instanceof Error) && <p>{verdictOn(prior)}</p>}
        </div>
      )}
    </dialog>
  )
}
