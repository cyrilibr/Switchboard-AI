import { useEffect, useId, useState } from 'react'
import client from '#client'
import { clean, csv, rubricVersion, summary, value, type Case, type Grade, type Prefer, type Round, type Setup } from '../advisor/arena'
import { DATA, MODEL, model, outOf100, task as taskOf, vendor } from '../advisor/data'
import { store } from '../advisor/state'
import { plural } from '../format'
import { Choice, Details, Table } from '../ui'

const KEY = 'switchboard-arena-1'
const RUBRIC: Record<string, string> = {
  writing: 'Does what was asked. Keeps the facts of the original. The tone fits the reader. I could send it after small edits.', learning: 'The facts are right. A beginner could follow it. It answers the question that was asked.', math: 'The final answer is right. Every step follows from the one before.',
  coding: 'It runs. It does what was asked and nothing else breaks. I checked it with a test or by hand.', research: 'Every fact I checked is right. Sources exist and say what is claimed. It admits what it does not know.', data: 'The numbers match my own check. The method suits the data. Conclusions do not go further than the data.',
  documents: 'The answer is in the document. Nothing important is missing. It says so when the document does not answer.', vision: 'It describes what is really in the image. Small text and numbers are right.', slides: 'The file opens and looks finished. Nothing overlaps or is cut off. It says what I asked for, and the numbers are right.', summarize: 'All main points are there. Nothing was added. The length fits.', translate: 'The meaning is the same. It reads like a native text. Names and numbers are right.',
}
const GRADES: { value: Grade; label: string }[] = [{ value: 'right', label: 'Good' }, { value: 'partly', label: 'Partly' }, { value: 'wrong', label: 'Not usable' }]
const side = (id: string | undefined) => (id && MODEL.has(id) ? { name: model(id).name, provider: vendor(id).name, checkpoint: '' } : { name: '', provider: '', checkpoint: '' })

function read(): Round | null {
  try {
    const r = JSON.parse(store().getItem(KEY) ?? 'null') as Round | null
    return r && Array.isArray(r.cases) && typeof r.setup?.a?.name === 'string' && typeof r.setup?.b?.name === 'string' && typeof r.setup.task === 'string' && typeof r.setup.rubric === 'string' ? r : null
  } catch { return null }
}
const makerOf = (name: string) => { const m = DATA.models.find((x) => x.name === name); return m ? vendor(m.id).name : '' }

export function Arena({ task, a, b }: { task?: string; a?: string; b?: string }) {
  const [round, setRound] = useState<Round | null>(read)
  const start = DATA.tasks.some((t) => t.id === task) ? task! : 'writing'
  const [kind, setKind] = useState(start)
  const [setup, setSetup] = useState<Setup>({ task: taskOf(start).label, rubric: RUBRIC[start]!, a: side(a), b: side(b) })
  useEffect(() => { try { if (round) store().setItem(KEY, JSON.stringify(round)); else store().removeItem(KEY) } catch { /* the grades then last until the page closes */ } }, [round])
  const ids = { a: useId(), b: useId(), t: useId(), r: useId(), l: useId() }
  const names = [clean(setup.a.name), clean(setup.b.name)]
  const ready = names[0] && names[1] && names[0].toLowerCase() !== names[1].toLowerCase() && clean(setup.task)
  // A link from the Advisor asks for a task and a pair of models. Grades of another comparison are neither dropped nor silently shown instead.
  const other = round && names[0] && (round.setup.task !== setup.task || clean(round.setup.a.name) !== names[0] || clean(round.setup.b.name) !== names[1])
  const [keep, setKeep] = useState(false)
  const field = (k: 'a' | 'b', label: string) => <div className="field"><label htmlFor={ids[k]}>{label}</label><span className="box"><input id={ids[k]} list={ids.l} value={setup[k].name} maxLength={120} autoComplete="off" placeholder="Name of the model" onChange={(e) => setSetup({ ...setup, [k]: { ...setup[k], name: e.target.value, provider: makerOf(e.target.value) } })} /></span></div>
  return (
    <div className="wrap page">
      <h1>Compare two answers blind</h1>
      <p className="lede">Give two models the same request, paste both answers here, and judge them without seeing who wrote which. Names change how we judge, so they stay hidden until you have decided.</p>
      {round?.cases.length && other && !keep ? (
        <section aria-labelledby="which"><h2 id="which">You have another comparison open</h2>
          <p>You asked for {names[1] ? `${names[0]} and ${names[1]}` : names[0]}. This browser still holds {plural(round.cases.length, 'case')} of {round.setup.a.name} and {round.setup.b.name} on “{round.setup.task}”. Only one comparison can be open, so save its grades first if you need them.</p>
          <div className="actions"><button type="button" onClick={() => setKeep(true)}>Go on with {round.setup.a.name} and {round.setup.b.name}</button>
            <button type="button" className="second" onClick={() => saveGrades(round)}>Save its grades as a file</button>
            <button type="button" className="quiet" onClick={() => setRound(null)}>Delete {plural(round.cases.length, 'case')} and start the new one</button></div>
        </section>
      ) : !round || (other && !keep) ? (
        <section aria-labelledby="setup"><h2 id="setup">What are you comparing?</h2>
          <div className="setup">
            {field('a', 'First model')}{field('b', 'Second model')}
            <datalist id={ids.l}>{DATA.models.map((m) => <option key={m.id} value={m.name} />)}</datalist>
          </div>
          <Choice label="Kind of task" value={kind} options={DATA.tasks.map((t) => ({ value: t.id, label: t.label }))} onChange={(k) => { setKind(k); setSetup({ ...setup, task: taskOf(k).label, rubric: RUBRIC[k]! }) }} />
          <div className="field"><label htmlFor={ids.r}>What makes an answer good</label><textarea id={ids.r} rows={3} maxLength={2000} value={setup.rubric} onChange={(e) => setSetup({ ...setup, rubric: e.target.value })} /><small>Decide this before you read any answer. Change it to fit your work.</small></div>
          <Details summary="Exact versions, if you know them"><div className="setup">{(['a', 'b'] as const).map((k) => <div className="field" key={k}><label htmlFor={`${ids[k]}c`}>Version of the {k === 'a' ? 'first' : 'second'} model</label><span className="box"><input id={`${ids[k]}c`} value={setup[k].checkpoint} maxLength={120} autoComplete="off" onChange={(e) => setSetup({ ...setup, [k]: { ...setup[k], checkpoint: e.target.value } })} /></span></div>)}</div></Details>
          <div className="actions"><button type="button" disabled={!ready} onClick={() => setRound({ setup, cases: [] })}>Start comparing</button>{names[0] && names[0].toLowerCase() === names[1]?.toLowerCase() && <p className="error">Choose two different models.</p>}</div>
        </section>
      ) : <Play round={round} setRound={setRound} />}
    </div>
  )
}

function Play({ round, setRound }: { round: Round; setRound: (r: Round | null) => void }) {
  const [text, setText] = useState({ ask: '', a: '', b: '' })
  const [failed, setFailed] = useState({ a: false, b: false })
  const [order, setOrder] = useState<['a', 'b'] | ['b', 'a'] | null>(null) // null while the answers are being pasted
  const [grade, setGrade] = useState<Partial<Record<'a' | 'b', Grade>>>({})
  const [prefer, setPrefer] = useState<Prefer | null>(null)
  const [last, setLast] = useState<Case | null>(null)
  const id = useId()
  const { setup, cases } = round
  const ready = (['a', 'b'] as const).every((k) => failed[k] || text[k].trim()) && !(failed.a && failed.b)
  const add = (c: Omit<Case, 'id' | 'date'>) => {
    const now = new Date(), done: Case = { id: `arena-${now.getTime().toString(36)}-${cases.length + 1}`, date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`, ...c }
    setRound({ setup, cases: [...cases, done] }); setLast(done); setOrder(null); setGrade({}); setPrefer(null); setText({ ask: '', a: '', b: '' }); setFailed({ a: false, b: false })
  }
  const begin = () => {
    setLast(null)
    if (failed.a || failed.b) return setOrder(failed.a ? ['b', 'a'] : ['a', 'b'])
    setOrder(crypto.getRandomValues(new Uint8Array(1))[0]! % 2 ? ['b', 'a'] : ['a', 'b'])
  }
  const shown = order?.filter((k) => !failed[k]) ?? []
  const done = shown.every((k) => grade[k]) && (shown.length < 2 || prefer)
  const paste = (k: 'a' | 'b') => (
    <div className="field"><label htmlFor={id + k}>Answer from {setup[k].name}</label><textarea id={id + k} rows={7} value={text[k]} disabled={failed[k]} onChange={(e) => setText({ ...text, [k]: e.target.value })} />
      <label className="check"><input type="checkbox" checked={failed[k]} onChange={(e) => setFailed({ ...failed, [k]: e.target.checked })} /><span>It gave no answer</span></label></div>
  )
  return (
    <>
      {!order && <section aria-labelledby="paste"><h2 id="paste">Case {cases.length + 1}</h2>
        {last && <p className="notice" role="status">{verdict(last, setup)} Saved. Add another case below.</p>}
        <div className="field"><label htmlFor={`${id}q`}>The request you gave to both (optional)</label><textarea id={`${id}q`} rows={2} value={text.ask} onChange={(e) => setText({ ...text, ask: e.target.value })} /><small>Requests and answers stay in this page and are forgotten after each case. Only your grades are kept, {client.demo ? 'until you close this tab' : 'in this browser'}.</small></div>
        <div className="pair">{paste('a')}{paste('b')}</div>
        <div className="actions"><button type="button" disabled={!ready} onClick={begin}>Hide the names and judge</button></div>
        <p className="note">If you remember which answer is which, ask someone else to paste them, or wait a while.</p>
      </section>}
      {order && <section aria-labelledby="judge"><h2 id="judge">Judge the {shown.length === 1 ? 'answer' : 'answers'}</h2>
        {text.ask.trim() && <p className="quote">{text.ask}</p>}
        <p><b>Good means:</b> {setup.rubric}</p>
        <div className="pair blind">{shown.map((k, i) => <div key={k}><h3>Answer {i + 1}</h3><div className="answer" tabIndex={0} role="region" aria-label={`Answer ${i + 1}`}>{text[k]}</div>
          <Choice label={`Grade for answer ${i + 1}`} value={grade[k] ?? ''} options={GRADES as { value: Grade | ''; label: string }[]} onChange={(g) => setGrade({ ...grade, [k]: g as Grade })} /></div>)}</div>
        {shown.length === 2 && <Choice label="Which would you rather have?" value={prefer ?? ''} options={[{ value: order[0], label: 'Answer 1' }, { value: 'same', label: 'No difference' }, { value: order[1], label: 'Answer 2' }] as { value: Prefer | ''; label: string }[]} onChange={(p) => setPrefer(p as Prefer)} />}
        <div className="actions"><button type="button" disabled={!done} onClick={() => add({ a: failed.a ? 'failed' : grade.a!, b: failed.b ? 'failed' : grade.b!, prefer: shown.length === 2 ? prefer : null })}>Save and show the names</button><button type="button" className="quiet" onClick={() => setOrder(null)}>Back to pasting</button></div>
      </section>}
      {cases.length > 0 && !order && <Result round={round} setRound={setRound} />}
      {cases.length === 0 && !order && <p><button type="button" className="quiet" onClick={() => setRound(null)}>Change the models or the rules</button></p>}
    </>
  )
}

function saveGrades(round: Round) {
  const x = document.createElement('a')
  x.href = URL.createObjectURL(new Blob([csv(round)], { type: 'text/csv' }))
  x.download = 'my-comparison.csv'
  x.click()
  setTimeout(() => URL.revokeObjectURL(x.href), 1000)
}
const verdict = (c: Case, s: Setup) => (c.a === 'failed' ? `${s.a.name} gave no answer.` : c.b === 'failed' ? `${s.b.name} gave no answer.` : c.prefer === 'same' ? 'You saw no difference.' : `You preferred ${s[c.prefer as 'a' | 'b'].name}.`)
const WORD: Record<Grade, string> = { right: 'Good', partly: 'Partly', wrong: 'Not usable', failed: 'No answer' }

function Result({ round, setRound }: { round: Round; setRound: (r: Round | null) => void }) {
  const { setup, cases } = round, r = summary(cases)
  const [sure, setSure] = useState(false)
  const clear = r.a + r.b, lead = r.a === r.b ? null : r.a > r.b ? setup.a.name : setup.b.name
  const days = new Set(cases.map((c) => c.date)).size
  return (
    <section aria-labelledby="sofar"><h2 id="sofar">{lead ? `You prefer ${lead} so far` : 'No preference so far'}</h2>
      <Table caption="Your judgements so far" hideCaption rows={(['a', 'b'] as const).map((k) => k)} columns={[
        { head: 'Model', cell: (k) => setup[k].name }, { head: 'Preferred', num: true, cell: (k) => `${r[k]} of ${r.both}` }, { head: 'Average grade', num: true, cell: (k) => (r.score[k] === null ? 'None yet' : `${outOf100(r.score[k])} of 100`) }, { head: 'No answer', num: true, cell: (k) => r.failed[k] }]} />
      <p>{clear < 6 ? `This is your impression from ${plural(cases.length, 'case')}. Even if one model won every time, fewer than six clear preferences could easily be chance.`
        : r.chance < 0.05 ? `If you had no real preference, a split this uneven would come up about ${(r.chance * 100).toFixed(r.chance < 0.01 ? 1 : 0)} times in 100. It is your preference on these cases, not proof that one model is better in general. Looking after every case also makes a lucky streak more likely.`
          : `A split like this comes up about ${Math.round(r.chance * 100)} times in 100 by chance alone, so it does not settle the question.`} {r.same > 0 && `You saw no difference in ${plural(r.same, 'case')}.`}</p>
      {days > 1 && <p className="note">Your cases come from {days} days. Models behind an app can change without notice, so a later case may have been a different version. Decision Studio allows one date for each model, so the saved file gives all cases the last date.</p>}
      <Details summary="Every case"><Table caption="Every case" hideCaption rows={cases} columns={[{ head: 'Case', cell: (c) => cases.indexOf(c) + 1 }, { head: setup.a.name, cell: (c) => WORD[c.a] }, { head: setup.b.name, cell: (c) => WORD[c.b] }, { head: 'Preferred', cell: (c) => (c.prefer === null ? '' : c.prefer === 'same' ? 'No difference' : setup[c.prefer].name) }, { head: 'Date', cell: (c) => c.date }]} /></Details>
      <div className="actions"><button type="button" onClick={() => saveGrades(round)}>Save grades for Decision Studio</button>{sure ? <><button type="button" className="second" onClick={() => setRound(null)}>Delete {plural(cases.length, 'case')}</button><button type="button" className="quiet" onClick={() => setSure(false)}>Keep them</button></> : <button type="button" className="quiet" onClick={() => setSure(true)}>Start over</button>}</div>
      <p className="note">The file holds the task, the models, the last date and your grades ({plural(cases.filter((c) => value(c.a) !== null || value(c.b) !== null).length, 'case')}, rules {rubricVersion(setup)}). It holds no request and no answer. {client.demo ? 'The full app can import it.' : <>Import it in <a href="#/studio">Decision Studio</a>.</>} That needs far more cases, usually hundreds, before it recommends a switch. The file has no token counts, so Decision Studio can judge quality from it but no saving. <a href="#/costs">Costs</a> compares list prices.</p>
    </section>
  )
}
