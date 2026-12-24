/** The decision engine for the offline demo, ported from `switchboard/engine` and `switchboard/api/service.py`.
 *  The full app never loads this file. `tests/parity.test.ts` holds it to answers produced by the Python engine. */
import data from './demo.json'
import type { Economics, Estimate, Note, Plan, PlanStep, PriceInfo, Result, Rule, Settings, TaskResult, VerdictName } from './types'

type Counts = TaskResult['counts']
type Bare = Pick<Counts, 'n' | 'sum_diff' | 'sum_abs'>
export interface Prior { tasks: string[]; mean: number[]; var_shared: number; var_task: number; disagreement: number[]; reference: string[]; task_versions?: (string | null)[] }
interface Usage { n: number; tin: number | null; tout: number | null; with_tokens: number }

export const POOLED = 1, PLAIN = 1.2816
const MIN_PAIRS = 4, MAX_FAILED = 0.02, FEW = 10, COVERAGE = 0.95, NOTHING: Bare = { n: 0, sum_diff: 0, sum_abs: 0 }
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const eye = (n: number, f: (i: number, j: number) => number) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => f(i, j)))
const times = (m: number[][], v: number[]) => m.map((r) => sum(r.map((x, i) => x * v[i]!)))

function inverse(m: number[][]): number[][] {
  const n = m.length
  const a = m.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))])
  for (let c = 0; c < n; c++) {
    const p = a.slice(c).reduce((best, r, i) => (Math.abs(r[c]!) > Math.abs(a[best]![c]!) ? i + c : best), c)
    ;[a[c], a[p]] = [a[p]!, a[c]!]
    const d = a[c]![c]!
    a[c] = a[c]!.map((x) => x / d)
    for (let r = 0; r < n; r++) if (r !== c) { const f = a[r]![c]!; a[r] = a[r]!.map((x, k) => x - f * a[c]![k]!) }
  }
  return a.map((r) => r.slice(n))
}

function estimate(method: Rule, mean: number, sd: number, caution: number, floor: number): Estimate {
  const low = mean - caution * sd, high = mean + caution * sd
  return { method, mean, sd, low, high, verdict: low >= -floor ? 'switch' : high < -floor ? 'keep' : 'insufficient' }
}
export const plain = (c: Bare, floor: number) => (c.n < MIN_PAIRS ? null : estimate('plain', c.sum_diff / c.n, Math.sqrt((c.sum_abs + 1) / (c.n + 2) / c.n), PLAIN, floor))

const covariance = (p: Prior) => eye(p.tasks.length, (i, j) => p.var_shared + (i === j ? p.var_task : 0))
/** At least one disagreement is always assumed, as in `engine/production.py`. */
const noise = (p: Prior, c: Bare, i: number) => Math.max(c.sum_abs + 4 * p.disagreement[i]!, 1) / (c.n + 4)

export function pooled(p: Prior, counts: Record<string, Bare>, floor: number): { of: Record<string, Estimate>; cov: number[][] } {
  const rows = p.tasks.map((t) => counts[t] ?? NOTHING)
  const w = rows.map((c, i) => c.n / noise(p, c, i))
  const precision = inverse(covariance(p))
  const cov = inverse(precision.map((r, i) => r.map((x, j) => x + (i === j ? w[i]! : 0))))
  const mean = times(cov, times(precision, p.mean).map((x, i) => x + (w[i]! * rows[i]!.sum_diff) / Math.max(rows[i]!.n, 1)))
  return { of: Object.fromEntries(p.tasks.map((t, i) => [t, estimate('pooled', mean[i]!, Math.sqrt(cov[i]![i]!), POOLED, floor)])), cov }
}
function mismatch(p: Prior, counts: Record<string, Bare>): boolean {
  const seen = p.tasks.map((_, i) => i).filter((i) => (counts[p.tasks[i]!]?.n ?? 0) > 0)
  if (!seen.length) return false
  const at = (i: number) => counts[p.tasks[i]!]!
  const gap = seen.map((i) => at(i).sum_diff / at(i).n - p.mean[i]!)
  const cov = eye(seen.length, (a, b) => p.var_shared + (a === b ? p.var_task + noise(p, at(seen[a]!), seen[a]!) / at(seen[a]!).n : 0))
  return sum(times(inverse(cov), gap).map((x, i) => x * gap[i]!)) > data.chi2[seen.length - 1]!
}

/** Why the history cannot speak for a task, as in `engine/production.py`. A shared task name is not enough. Both runs of the example come with their exact versions, so only the name of the current model can differ. */
function misfit(p: Prior, task: string, current: string, version: string | undefined): string | null {
  const i = p.tasks.indexOf(task)
  return p.reference[i] !== current ? 'prior_other_incumbent' : !version || version !== p.task_versions?.[i] ? 'prior_other_task' : null
}

function gate(c: Counts): string | null {
  if (c.incumbent_calls && c.incumbent_failed / c.incumbent_calls > MAX_FAILED) return 'failures_incumbent'
  if (c.challenger_calls && c.challenger_failed / c.challenger_calls > MAX_FAILED) return 'failures_challenger'
  return c.n === 0 ? 'no_labels' : c.n < MIN_PAIRS ? 'too_few_pairs' : null
}
const recurring = (saving: number | null, difference: number | null, error: number) => (saving === null || (difference === null && error) ? null : saving + error * (difference ?? 0))
function evaluationCost(labels: number, price: number | null, graded: boolean, old: number | null, next: number | null): number | null {
  if (labels === 0) return 0
  if (price === null || next === null || (!graded && old === null)) return null
  return labels * (price + next) + (graded ? 0 : labels * (price + old!))
}
export function breakEven(spend: number | null, gain: number | null): number | null {
  if (spend === 0) return 0
  if (spend === null || gain === null || gain <= 0) return null
  const exact = spend / gain, near = Math.round(exact)
  return near && Math.abs(exact - near) <= 1e-9 * exact ? near : Math.ceil(exact)
}

const pts = (x: number) => { const v = Number((Math.abs(x) * 100).toFixed(1)); return `${v} point${v === 1 ? '' : 's'}` }
const share = (x: number) => `${Number((x * 100).toPrecision(4))}%`
const side = (x: number) => (Math.abs(x) < 0.0005 ? 'level with the current one' : `${pts(x)} ${x > 0 ? 'better' : 'worse'}`)
const note = (code: string): Note => ({ code, title: (data.notes as Record<string, string[]>)[code]![0]!, text: (data.notes as Record<string, string[]>)[code]![1]! })

function explain(reason: string, c: Counts, e: Estimate | null, saving: number | null, floor: number): [string, string] {
  const limit = `${pts(floor)} worse`
  const basis = e?.method === 'pooled' ? `With ${c.n} shared answers here, your other tasks and earlier models taken together` : `On ${c.n} shared answers`
  const looks = e && `${basis}, the new model looks ${side(e.mean)}, and the decision range runs from ${side(e.low)} to ${side(e.high)}.`
  switch (reason) {
    case 'clears_floor': return [`${looks} All of that range is inside your limit of ${limit}.`, 'A stricter limit, a price rise or new failures would reopen this.']
    case 'below_floor': return [`${looks} All of that range is past your limit of ${limit}.`, 'More answers are unlikely to help. Accepting a larger loss would.']
    case 'range_crosses_floor': return [`${looks} Your limit of ${limit} falls inside that range, so either answer could be right.`, 'More graded answers would narrow the range. The evidence planner estimates how many.']
    case 'price_unknown': return [`${looks} Quality is acceptable, but a price is missing, so the saving is unknown.`, 'Enter both prices.']
    case 'no_recurring_saving': return [`The new model ${saving !== null && saving <= 0 ? 'costs at least as much per request' : 'would cost more in extra errors than it saves'} on this task, so more evidence cannot make the switch pay.`, 'A lower price for the new model would.']
    case 'failures_incumbent': return [`${c.incumbent_failed} of ${c.incumbent_calls} calls by the current model failed (${share(c.incumbent_failed / c.incumbent_calls)}). Your data may no longer be representative, and scoring failures as wrong would make it look weaker than it is, which is how harmful switches get approved.`, 'Rerun the failed calls and import the file again.']
    default: throw new Error(`The example has no case for ${reason}.`) // the bundled data has no missing labels and no failures on the new model
  }
}

function quotes(s: Settings): Record<string, PriceInfo> {
  return Object.fromEntries(Object.entries(data.listed as Record<string, PriceInfo>).map(([run, listed]): [string, PriceInfo] => {
    const choice = s.cost_basis[run] ?? null
    if (!(run in s.prices)) return [run, { ...listed, choice }]
    const input = s.prices[run]?.input_per_million ?? null, output = s.prices[run]?.output_per_million ?? null
    const none = input === null && output === null
    return [run, { ...listed, choice, input, output, basis: none ? 'unknown' : input === null || output === null ? 'partial' : 'entered', as_of: null, source: none ? null : 'Entered by you', stale: false }]
  }))
}
/** The example has no logged costs, so choosing them leaves the cost unknown. */
function unitCost(p: PriceInfo, u: Usage | null): [number | null, string] {
  if (!u || p.choice === 'logged' || p.input === null || p.output === null || u.tin === null || u.tout === null || u.with_tokens < COVERAGE * u.n) return [null, 'unknown']
  return [(u.tin * p.input + u.tout * p.output) / 1e6, p.basis]
}

function pessimistic(mean: number[], cov: number[][], w: number[], caution: number) {
  return -sum(w.map((x, i) => x * mean[i]!)) + caution * Math.sqrt(Math.max(sum(times(cov, w).map((x, i) => x * w[i]!)), 0))
}

function judge(s: Settings) {
  const prices = quotes(s)
  const usage = data.usage as Record<string, { incumbent: Usage | null; challenger: Usage | null }>
  // The roles are fixed: the page offers no way to swap the two models of the example.
  const [old, next] = data.summary.runs.map((r) => r.model) as [string, string]
  const all = data.counts as Record<string, Counts>
  const tasks = data.summary.tasks.filter((t) => s.shares === null || (s.shares[t] ?? 0) > 0)
  const mix = Object.fromEntries(data.summary.tasks.map((t) => [t, s.shares ? (s.shares[t] ?? 0) : (data.mix as Record<string, number>)[t]!]))
  const total = sum(Object.values(mix))
  const held = Object.fromEntries(tasks.map((t) => [t, gate(all[t]!)]))
  const clean = tasks.filter((t) => held[t] === null || held[t] === 'too_few_pairs')
  const notes: string[] = []
  const prior = s.use_history ? (data.prior as Prior) : null
  const known = tasks.filter((t) => prior?.tasks.includes(t))
  const unfit = Object.fromEntries(known.map((t) => [t, misfit(prior!, t, old, (data.task_versions as Record<string, string>)[t])]))
  let shared = known.filter((t) => unfit[t] === null)
  if (known.length < tasks.length) notes.push('no_prior')
  notes.push(...['prior_other_incumbent', 'prior_other_task'].filter((r) => Object.values(unfit).includes(r)))
  const evidence = Object.fromEntries(shared.filter((t) => clean.includes(t)).map((t) => [t, all[t]!]))
  if (shared.length && mismatch(prior!, evidence)) { shared = []; notes.push('prior_mismatch') }
  const pool = shared.length ? pooled(prior!, evidence, s.task_floor) : null

  const rows = tasks.map((task) => {
    const c = all[task]!
    const [a, basisOld] = unitCost(prices[s.incumbent_run]!, usage[task]!.incumbent)
    const [b, basisNew] = unitCost(prices[s.challenger_run]!, usage[task]!.challenger)
    const now = b === null ? null : (b * s.challenger_price_multiple) / (1 - s.challenger_retry_rate)
    const saving = a === null || now === null ? null : a - now
    const simple = held[task] ? null : plain(c, s.task_floor)
    const pooledHere = pool && shared.includes(task) && !held[task] ? pool.of[task]! : null
    const used = pooledHere ?? simple
    const money = recurring(saving, used?.mean ?? null, s.error_cost)
    const extra: string[] = unfit[task] ? [unfit[task]] : []
    let verdict: VerdictName = 'insufficient', reason = held[task] ?? ''
    if (used && !held[task]) {
      verdict = used.verdict
      reason = { switch: 'clears_floor', keep: 'below_floor', insufficient: 'range_crosses_floor' }[verdict]
      if (verdict === 'switch' && money === null) { verdict = 'insufficient'; reason = 'price_unknown' }
      else if (verdict === 'switch' && money! <= 0) { verdict = 'keep'; reason = 'no_recurring_saving' }
      if (pooledHere && simple && pooledHere.verdict !== simple.verdict) extra.push('rules_disagree')
      if (c.better + c.worse < FEW) extra.push('few_differences')
    }
    const best = used ? used.high : s.error_cost ? null : 0
    if (verdict === 'insufficient' && saving !== null && best !== null && saving + s.error_cost * best <= 0) {
      if (reason.startsWith('failures')) extra.push('no_recurring_saving')
      else { verdict = 'keep'; reason = 'no_recurring_saving' }
    }
    if (saving === null && reason !== 'price_unknown') extra.push('price_unknown')
    if (c.unparsed_challenger || c.unparsed_incumbent) extra.push('unparsed_answers')
    const share = mix[task]! / total, each = verdict === 'switch' ? money : saving === null ? null : Math.max(saving, 0)
    const monthly = each === null ? null : each * share * s.monthly_requests * (1 - s.challenger_outage)
    return { task, c, verdict, reason, extra, share, monthly, used, simple, pooledHere, money, cost: { incumbent: a, challenger: now, saving, basis: { incumbent: basisOld, challenger: basisNew } } }
  })

  const on = rows.map((r) => r.verdict === 'switch')
  const here = rows.map((r) => r.pooledHere !== null)
  const at = (i: number) => prior!.tasks.indexOf(tasks[i]!)
  const cov = eye(rows.length, (i, j) => (here[i] && here[j] ? pool!.cov[at(i)]![at(j)]! : i === j ? (rows[i]!.used?.sd ?? 0) ** 2 : 0))
  const mean = rows.map((r) => r.used?.mean ?? 0)
  const moved = rows.map((r, i) => (on[i] ? r.share : 0))
  const worst = pessimistic(mean, cov, moved, here.every(Boolean) ? POOLED : PLAIN)
  const over = on.some(Boolean) && worst > s.overall_floor
  if (over) notes.push('overall_warning')
  const done = rows.filter((_, i) => on[i])
  const knownAny = done.length > 0 || rows.every((r) => r.reason !== 'price_unknown')
  const gain = knownAny ? sum(done.map((r) => r.share * r.money!)) : null
  const change = sum(moved.map((w, i) => w * mean[i]!)), low = done.length ? -worst : 0

  const live = 1 - s.challenger_outage, volume = s.monthly_requests
  const labels = rows.map((r, i) => (s.planned_labels === null ? r.c.attempted : Math.floor(s.planned_labels / rows.length) + (i < s.planned_labels % rows.length ? 1 : 0)))
  const spend = rows.map((r, i) => evaluationCost(labels[i]!, s.label_price, s.incumbent_graded, r.cost.incumbent, r.cost.challenger))
  const upfront = spend.includes(null) ? null : sum(spend as number[])
  const each = gain === null ? null : gain * live
  const monthly = each === null ? null : each * volume
  const end = (k: 'low' | 'high') => (monthly === null ? null : live * volume * sum(done.map((r) => r.share * (r.cost.saving! + s.error_cost * r.used![k]))))
  const missed = (v: VerdictName) => {
    const left = rows.filter((r) => r.verdict === v)
    return left.some((r) => r.cost.saving === null) ? null : live * volume * sum(left.map((r) => r.share * Math.max(r.cost.saving!, 0)))
  }
  const economics: Economics = {
    monthly_cost_now: rows.some((r) => r.cost.incumbent === null) ? null : volume * sum(rows.map((r) => r.share * r.cost.incumbent!)),
    monthly_net: monthly, monthly_net_low: end('low'), monthly_net_high: end('high'), upfront, labels: sum(labels), months: s.months,
    unshared_calls: sum(rows.map((r) => r.c.incumbent_calls + r.c.challenger_calls - 2 * r.c.attempted)),
    net_over_period: monthly === null || upfront === null ? null : monthly * s.months - upfront, break_even_requests: breakEven(upfront, each), never_pays_back: upfront !== null && upfront > 0 && each !== null && each <= 0,
    extra_errors_per_month: -change * volume * live, extra_errors_per_month_cautious: -low * volume * live, missed_undecided: missed('insufficient'), missed_rejected: missed('keep'),
  }
  return { rows, mix, notes, shared, prior, prices, economics, done, change, low, over, name: next, incumbent: old }
}

function headline(rows: { verdict: VerdictName }[], name: string): string {
  const n = rows.filter((r) => r.verdict === 'switch').length, k = rows.length, wait = rows.filter((r) => r.verdict === 'insufficient').length
  const more = wait ? ` ${wait} ${wait === 1 ? 'task needs' : 'tasks need'} better evidence.` : ''
  if (n === k) return `Switch to ${name}${k === 1 ? '' : ` on all ${k} tasks`}.`
  if (n) return `Switch ${n} of ${k} tasks to ${name}.${more}`
  return wait < k ? `Keep the current model.${more}` : 'Not enough evidence to decide yet.'
}

function sensitivity(s: Settings): Result['sensitivity'] {
  const down = Math.max(s.task_floor - 0.02, 0), up = Math.min(s.task_floor + 0.02, 0.5)
  const moves: [string, keyof Settings, number, number, string, string][] = [
    ['Monthly requests', 'monthly_requests', s.monthly_requests / 2, s.monthly_requests * 2, 'halved', 'doubled'],
    ["New model's price", 'challenger_price_multiple', s.challenger_price_multiple / 2, Math.min(s.challenger_price_multiple * 2, 100), 'halved', 'doubled'],
    ['Quality limit per task', 'task_floor', down, up, pts(down), pts(up)],
  ]
  if (s.label_price !== null) moves.push(['Price per graded answer', 'label_price', s.label_price / 2, Math.min(s.label_price * 2, 1e6), 'halved', 'doubled'])
  if (s.error_cost) moves.push(['Cost of a wrong answer', 'error_cost', s.error_cost / 2, Math.min(s.error_cost * 2, 1e6), 'halved', 'doubled'])
  return moves.map(([input, field, a, b, first, second]) => {
    const end = (value: number, label: string) => { const j = judge({ ...s, [field]: value }); return { label, net: j.economics.net_over_period, monthly_net: j.economics.monthly_net, switched: j.done.length } }
    return { input, low: end(a, first), high: end(b, second) }
  })
}

export function evaluate(s: Settings): Result {
  const j = judge(s)
  const tasks = j.rows.map((r): TaskResult => {
    const [why, change] = explain(r.reason, r.c, r.used, r.cost.saving, s.task_floor)
    const i = r.pooledHere ? j.prior!.tasks.indexOf(r.task) : -1
    return { task: r.task, verdict: r.verdict, reason: r.reason, reason_title: (data.titles as Record<string, string>)[r.reason]!, why, change, notes: r.extra.map(note), share: r.share, incumbent: j.incumbent, counts: r.c, used: r.used, plain: r.simple, pooled: r.pooledHere,
      prior: i < 0 ? null : { mean: j.prior!.mean[i]!, sd: Math.sqrt(j.prior!.var_shared + j.prior!.var_task) }, cost: r.cost, recurring: r.money, monthly: r.monthly }
  })
  return {
    engine_version: data.engine_version, mix: j.mix, headline: headline(tasks, j.name), verdict: j.done.length ? 'switch' : tasks.every((t) => t.verdict === 'keep') ? 'keep' : 'insufficient', challenger: data.challenger, incumbents: [j.incumbent],
    evidence: data.evidence, prior: s.use_history ? data.prior_info : { id: null, sha256: null, message: 'History was switched off for this decision.' }, policy: { task_floor: s.task_floor, overall_floor: s.overall_floor }, tasks, notes: j.notes.map(note),
    overall: { quality_change: j.change, quality_change_low: j.low, limit: s.overall_floor, over_limit: j.over, switched_share: sum(j.done.map((r) => r.share)) },
    economics: j.economics, sensitivity: sensitivity(s), prices: j.prices, settings: s,
  }
}

/** Normal distribution function as a series (Marsaglia 2004). Every term has the same sign, so it is exact to rounding. */
function cdf(x: number): number {
  if (Math.abs(x) > 8) return x > 0 ? 1 : 0
  let term = x, total = x
  for (let k = 3; Math.abs(term) > 1e-17; k += 2) { term *= (x * x) / k; total += term }
  return 0.5 + (total * Math.exp((-x * x) / 2)) / Math.sqrt(2 * Math.PI)
}

/** Same steps as `engine/plan.py`, where the reasoning is written down. */
export function planTask(now: Estimate, each: number, cost: { incumbent: number | null; challenger: number | null }, floor: number, s: Pick<Settings, 'error_cost' | 'label_price' | 'incumbent_graded' | 'challenger_outage'>): Omit<PlanStep, 'expected_net'>[] {
  const k = now.method === 'pooled' ? POOLED : PLAIN, { mean } = now, spread = now.sd ** 2, live = 1 - s.challenger_outage, error = s.error_cost
  const saving = cost.incumbent === null || cost.challenger === null ? null : cost.incumbent - cost.challenger
  const money = recurring(saving, mean, error), earns = money === null ? null : money * live
  return [16, 32, 64, 128, 256, 512].map((extra) => {
    const after = 1 / (1 / spread + extra / each), move = Math.sqrt(Math.max(spread - after, 1e-18)), room = k * Math.sqrt(after)
    const below = (x: number) => cdf((x - mean) / move), passes = -floor + room, fails = -floor - room
    const quality = 1 - below(passes)
    let up = 0, down = below(fails), gain: number | null = null
    if (saving !== null && error === 0) {
      if (saving > 0) up = quality
      else down = 1
      gain = saving * up
    } else if (saving !== null) {
      const pays = -saving / error, least = Math.max(passes, pays)
      up = 1 - below(least)
      down = 1 - up - Math.max(below(passes) - below(Math.max(fails, pays - room)), 0)
      gain = saving * up + error * (mean * up + (move * Math.exp(-(((least - mean) / move) ** 2) / 2)) / Math.sqrt(2 * Math.PI))
    }
    const spend = evaluationCost(extra, s.label_price, s.incumbent_graded, cost.incumbent, cost.challenger)
    return { extra_labels: extra, chance_quality: quality, chance_switch: up, chance_keep: down, chance_unsettled: Math.max(1 - up - down, 0), spend, break_even_requests: breakEven(spend, earns), never_pays_back: earns !== null && earns <= 0 && !!spend, gain_per_request: gain === null ? null : gain * live }
  })
}

export function plan(s: Settings): Plan {
  const j = judge(s)
  const tasks = j.rows.map((r) => {
    const base = { task: r.task, verdict: r.verdict, reason: r.reason, reason_title: (data.titles as Record<string, string>)[r.reason]!, now: r.c.n, share: r.share }
    if (!r.used) return { ...base, steps: null, message: 'Fix the failed calls first. More answers do not repair a biased sample.' }
    const each = r.pooledHere ? noise(j.prior!, r.c, j.prior!.tasks.indexOf(r.task)) : (r.c.sum_abs + 1) / (r.c.n + 2)
    const steps = planTask(r.used, each, r.cost, s.task_floor, s).map((x) => ({ ...x, expected_net: x.spend === null || x.gain_per_request === null ? null : x.gain_per_request * r.share * s.monthly_requests * s.months - x.spend }))
    return { ...base, steps, message: r.cost.saving === null ? 'A price is missing. Until both prices are known, no switch can be approved here, whatever the answers show. The chances are for your quality limit only.' : null }
  })
  return { tasks, label_price: s.label_price, months: s.months }
}
