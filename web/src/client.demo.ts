/** Stands in for the server when the page is one file on disk. Nothing leaves the page and nothing is kept. */
import caseFile from '../../switchboard/replay/cases.json'
import research from '../../switchboard/replay/research.json'
import data from './demo.json'
import { evaluate, plain, plan, pooled, type Prior } from './engine'
import { ApiError, type CaseInfo, type Client, type EvidenceFull, type EvidenceSummary, type Outcome, type Research, type Round, type RoundSettings, type VerdictName } from './types'

type Secret = CaseInfo & { true_gap: number; sequence: string }
const deck = caseFile.cases as Secret[]
const open = ({ id, task, about, cost_now, cost_new, label_price }: Secret): CaseInfo => ({ id, task, about, cost_now, cost_new, label_price })
const rounds = new Map<string, { c: Secret; s: RoundSettings; spent: number; choice: VerdictName | null }>()

function look(c: Secret, n: number, floor: number) {
  const seen = c.sequence.slice(0, n)
  const up = seen.split('+').length - 1, down = seen.split('-').length - 1
  const k = { n, sum_diff: up - down, sum_abs: up + down }
  return { up, down, plain: plain(k, floor), pooled: pooled(data.challenge_prior as Prior, { t: k }, floor).of.t! }
}
const outcome = (v: VerdictName, safe: boolean): Outcome => (v === 'switch' ? (safe ? 'good_switch' : 'harmful_switch') : v === 'keep' ? (safe ? 'missed_saving' : 'good_keep') : safe ? 'held_back' : 'avoided_harm')

function show(id: string): Round {
  const { c, s, spent, choice } = rounds.get(id)!
  const now = look(c, spent, s.tolerance)
  const at = Array.from({ length: spent / 16 }, (_, i) => ({ n: (i + 1) * 16, ...look(c, (i + 1) * 16, s.tolerance) }))
  const view: Round = { id, committed: choice !== null, case: open(c), settings: s, spent, remaining: s.budget - spent, better: now.up, worse: now.down, same: spent - now.up - now.down, answers: c.sequence.slice(0, spent), trail: at.map((x) => ({ n: x.n, mean: x.plain!.mean, low: x.plain!.low, high: x.plain!.high })) }
  if (!choice) return view
  const safe = c.true_gap >= -s.tolerance
  const calls = { you: choice, plain: spent ? now.plain!.verdict : 'insufficient', pooled: spent ? now.pooled.verdict : 'insufficient' } as const
  return { ...view, choice, true_gap: c.true_gap, safe, calls, outcomes: { you: outcome(calls.you, safe), plain: outcome(calls.plain, safe), pooled: outcome(calls.pooled, safe) }, rule_trail: at.map((x) => ({ n: x.n, plain: x.plain!, pooled: x.pooled })),
    monthly_saving: s.monthly_requests * (c.cost_now - c.cost_new), testing_cost: spent * (c.label_price + c.cost_new), extra_errors_per_month: Math.max(0, -c.true_gap) * s.monthly_requests }
}
const later = async <T,>(f: () => T): Promise<T> => f()
const missing = () => Promise.reject(new ApiError('This needs the full application.', 'demo'))

const client: Client = {
  demo: true,
  evidence: () => later(() => [data.summary as EvidenceSummary]),
  evidenceOne: () => later(() => data.full as unknown as EvidenceFull),
  loadExample: () => later(() => ({ evidence_id: data.summary.id })),
  importFile: missing, priors: missing, registerPrior: missing, save: missing, decisions: missing,
  recordUrl: () => '', exampleUrl: '',
  evaluate: (s) => later(() => evaluate(s)),
  plan: (s) => later(() => plan(s)),
  research: () => later(() => research as unknown as Research),
  cases: () => later(() => deck.map(open)),
  start: (id, s) => later(() => { const key = `${id}-${rounds.size}`; rounds.set(key, { c: deck.find((c) => c.id === id)!, s, spent: 0, choice: null }); return show(key) }),
  probe: (id, labels) => later(() => {
    const r = rounds.get(id)!
    if (r.choice) throw new ApiError('You have already committed to an answer.', 'committed')
    if (r.spent + labels > r.s.budget) throw new ApiError(`Only ${r.s.budget - r.spent} answers are left in your budget.`, 'over_budget')
    r.spent += labels
    return show(id)
  }),
  commit: (id, choice) => later(() => {
    const r = rounds.get(id)!
    if (r.choice) throw new ApiError('You have already committed to an answer.', 'committed')
    r.choice = choice
    return show(id)
  }),
}
export default client
