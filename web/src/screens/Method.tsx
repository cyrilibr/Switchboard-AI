import client from '#client'
import { int, pct, usd } from '../format'
import { useAsync } from '../hooks'
import { Loading, Table, Trouble } from '../ui'
import { Histories } from './Import'
import { useWorkspace } from '../workspace'

const ROLE: Record<string, string> = { development: 'Used to design the method', reserved: 'Kept hidden, opened once' }

const FAMILY: Record<string, string> = { llama31: 'Llama 3.1', qwen25: 'Qwen2.5', glm: 'GLM', gemma2: 'Gemma 2', granite33: 'Granite 3.3', internlm3: 'InternLM3', minicpm: 'MiniCPM', nemotron2: 'Nemotron Nano 2', qwen3: 'Qwen3' }

export function Method() {
  const { settings: s, result } = useWorkspace()
  const e = useAsync(s ? () => client.evidenceOne(s.evidence_id) : null, String(s?.evidence_id))
  const research = useAsync(() => client.research(), 'research')
  const r = result.fresh ? result.data : null
  return (
    <div className="wrap page prose">
      <h1>How a verdict is made</h1>
      <p className="lede">No language model is involved. A verdict comes from paired answers, a limit you set, and arithmetic you can repeat.</p>
      <ol className="steps">
        <li><h2>Pair the answers</h2><p>Both models must answer the same items. Pairing removes the luck of who got the easier questions. A failed call is dropped with its partner and never scored as wrong. If more than 2% of calls failed on either side, the task gets no verdict.</p></li>
        <li><h2>Estimate the gap</h2><p>The plain rule takes the average difference with a margin either side, each end an approximate one-sided 90% threshold. Partial pooling also uses a history of at least four known models: how newcomers usually compare with the best model you have. The more answers you bring, the less the history counts.</p></li>
        <li><h2>Compare with your limit</h2><p>The range after that margin is the decision range. If all of it is inside your limit, the task can switch. If all of it is past the limit, keep the current model. If the limit falls inside it, there is not enough evidence.</p></li>
        <li><h2>Check the money</h2><p>A switch must also save money. Unknown prices stay unknown and block the switch. If a new model cannot save anything, more testing is pointless and the verdict is keep.</p></li>
      </ol>

      <section aria-labelledby="pool"><h2 id="pool">When pooling is used</h2>
        <ul className="plainlist">
          <li>The history must cover the task, share no items with your evidence, and not contain the new model.</li>
          <li>Both files must state the same task version for that task. A shared task name is not enough, because two teams can use one name for different work. The version is your own statement that the work and its grading are the same, so name the rubric and not just a number.</li>
          <li>Your current model must be the best known one on that task, with the same provider and checkpoint, because that is the comparison the history describes.</li>
          <li>In its own check, with whole model families left out, pooling must do no worse than the plain rule. That needs at least four models, and three must remain when a family is left out.</li>
          <li>Your results must fall inside what the history predicts 95% of the time.</li>
        </ul>
        <p>If any of these fails, the plain rule decides and the reason is shown. Invented example histories are used only with the invented example.</p>
        {!client.demo && <Histories />}
      </section>

      <section aria-labelledby="evidence"><h2 id="evidence">Models in the current evidence</h2>
        {e.error ? <Trouble error={e.error} retry={e.retry} /> : !e.data ? <Loading what="the evidence" /> : (
          <>
            <Table caption={`Runs in ${e.data.filename}`} rows={e.data.report.runs} columns={[{ head: 'Model', cell: (x) => x.model }, { head: 'Run', cell: (x) => x.run }, { head: 'Provider', cell: (x) => x.provider ?? 'not recorded' }, { head: 'Checkpoint', cell: (x) => x.checkpoint ?? 'not recorded' }, { head: 'Date', cell: (x) => x.run_date ?? 'not recorded' }, { head: 'Answers', num: true, cell: (x) => int(x.rows) }, { head: 'Price in and out, per million tokens', cell: (x) => { const p = r?.prices[x.run]; return !p || p.input === null || p.output === null ? 'unknown' : `${usd(p.input, 2)} and ${usd(p.output, 2)}, ${p.basis}` } }]} />
            <Table caption="Data quality" rows={e.data.report.cells} columns={[{ head: 'Task', cell: (x) => x.task }, { head: 'Task version', cell: (x) => e.data!.report.task_versions?.[x.task] ?? 'not stated' }, { head: 'Run', cell: (x) => x.run }, { head: 'Rows', num: true, cell: (x) => int(x.rows) }, { head: 'Failed', num: true, cell: (x) => pct(x.failed, 1) }, { head: 'Unreadable', num: true, cell: (x) => pct(x.unparsed, 1) }, { head: 'Missing', num: true, cell: (x) => pct(x.missing, 1) }]} />
            {e.data.report.warnings.length > 0 && <><h3>Warnings raised at import</h3><ul className="notes">{e.data.report.warnings.map((w, i) => <li key={i}>{w.message}</li>)}</ul></>}
            <p className="note">File fingerprint: <code className="hash">{e.data.sha256}</code></p>
          </>
        )}
      </section>

      <section aria-labelledby="cohort"><h2 id="cohort">Models behind the research</h2>
        {research.data ? <><p>Eleven models shaped the method, and eight stayed hidden until it was frozen.</p><details><summary>See all {research.data.models.length} models</summary><Table caption="Research models" hideCaption rows={research.data.models} columns={[{ head: 'Model', cell: (x) => x.name }, { head: 'Family', cell: (x) => FAMILY[x.lineage] ?? x.lineage }, { head: 'Role', cell: (x) => ROLE[x.role] }]} /></details><p className="note">{research.data.attribution} The archive records names and dates only, so a name is the only identity available.</p></> : research.error ? <Trouble error={research.error} retry={research.retry} /> : <Loading what="the research models" />}
      </section>

      <section aria-labelledby="limits"><h2 id="limits">Limits you should know</h2>
        <ul className="plainlist">
          <li>Tested on one public benchmark, with small open models from six hidden families. Business traffic will differ, and has not been tested.</li>
          <li>A decision range is an approximation and not a guarantee. With a true loss of 5.1 points and no gains, 25 answers would all come out equal about 27% of the time, and the plain rule would approve. A rare loss needs more answers to show.</li>
          <li>The range covers chance in the graded items, not errors in grading or a change in the model behind the same name.</li>
          <li>This page compares one current model at a time. If different tasks run on different models today, the local API accepts a current model for each task.</li>
          <li>Each task has its own limit. Several small losses can add up, and the overall figure is a warning, not a stop.</li>
          <li>Label price, request volume and the cost of an error are your assumptions. The result is only as good as they are.</li>
          <li>Public scores never enter a verdict. They describe other work, scored by someone else. Only the Advisor uses them, to suggest what to try. <a href="#/how">See how it chooses</a>.</li>
        </ul>
      </section>
      {client.demo && <section aria-labelledby="demo"><h2 id="demo">About this file</h2><p>This is one self-contained file. It works without a network and sends nothing anywhere. The Advisor, Models, My stack, Compare and Costs pages are complete here. Decision Studio is a demonstration: it recalculates verdicts, scenarios and plans for one invented example, and holds all eight challenge cases, answers included. The full application adds file import, your own model history, saved records and exports, and keeps challenge answers on its server.</p></section>}
    </div>
  )
}
