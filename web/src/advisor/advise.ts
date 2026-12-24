/** Shortlist rules. The same as switchboard/advisor/advise.py, which says why each rule is there; tests/advisor.json keeps them equal. */
import type { Advice, Benchmark, Model, Needs, Pick, Question, Role, Score, Snapshot, Stack, Stage, Step, Task } from './types'

export const NEAR = 0.1
const GIVE_UP = 0.2
const by = (...keys: [number | string, number | string][]) => { for (const [a, b] of keys) if (a !== b) return a < b ? -1 : 1; return 0 }

export function requestCost(m: Model, tokensIn: number, tokensOut: number): number | null {
  const p = m.price
  if (!p || p.in === null || p.out === null) return null
  let rate: { in: number; out: number } = { in: p.in, out: p.out }
  for (const t of p.tiers ?? []) if (tokensIn > t.over) rate = t
  return (tokensIn * rate.in + tokensOut * rate.out) / 1e6
}

/** A perfect score reports no error, which would claim certainty. Then the rule of three gives its limit. */
export const error = (s: Score, items = 1) => s.se || 3 / items / 1.96

/** A distance as a share of 1. For ratings made from votes: how far above half the better one's share of the votes would be. */
export const points = (apart: number, unit: Benchmark['unit']) => (unit === 'share' ? apart : 1 / (1 + 10 ** (-apart / 400)) - 0.5)
/** The largest distance that this test cannot tell from chance, before the limit NEAR. */
export const margin = (a: Score, b: Score, t: Benchmark) => points(1.96 * Math.sqrt(error(a, t.n) ** 2 + error(b, t.n) ** 2), t.unit)

export const owned = (m: Model, s: Stack) => (s.models.includes(m.id) ? 'yes' : s.apps.includes(m.vendor) ? 'maybe' : 'no')

export function refusal(m: Model, needs: Needs, stack: Stack, tokensIn: number, tokensOut: number): string | null {
  const short = (limit: number | null, need: number) => limit === null || limit < need
  if (needs.inputs.some((i) => !m.inputs.includes(i))) return 'inputs'
  if (needs.tools && !m.tools) return 'tools'
  if (needs.open_weights && !m.open_weights) return 'open_weights'
  if (short(m.context, Math.max(needs.context, tokensIn + tokensOut))) return 'context'
  if (short(m.max_output, tokensOut)) return 'output'
  if (needs.only_mine && owned(m, stack) === 'no') return 'mine'
  if (m.status === 'beta' && owned(m, stack) !== 'yes') return 'beta'
  return null
}

function shortlist(data: Snapshot, task: Task, q: Question, benchmark?: string): Stage {
  const excluded: Record<string, number> = {}, fit: Model[] = []
  for (const m of data.models) {
    const why = refusal(m, q.needs, q.stack, q.tokens_in, q.tokens_out) ?? (q.needs.app && !data.vendors[m.vendor]!.app_url ? 'app' : null)
    if (why) excluded[why] = (excluded[why] ?? 0) + 1
    else fit.push(m)
  }
  const lead = benchmark && [task.lead, ...task.support].includes(benchmark) ? benchmark : task.lead
  const listed = new Map(fit.map((m) => [m.id, requestCost(m, q.tokens_in, q.tokens_out)]))
  const base: Stage = { task: task.id, benchmark: lead, excluded, eligible: fit.length, unknown_price: fit.filter((m) => listed.get(m.id) === null).length, give_up: null, measured: 0, not_measured: [], ranked: [], steps: [], picks: [], beyond_stack: false }
  if (lead === null) return { ...base, picks: spread(fit, (i) => listed.get(i) ?? null) }
  const test = data.benchmarks.find((b) => b.id === lead)!, limit = q.give_up ?? test.give_up ?? GIVE_UP
  const head = new Map(data.scores.filter((s) => s.benchmark === lead && s.headline).map((s) => [s.model, s]))
  const score = (i: string) => head.get(i)!.score
  const cost = (i: string) => head.get(i)!.cost ?? listed.get(i) ?? null
  const ids = fit.map((m) => m.id).filter((i) => head.has(i)).sort((a, b) => by([score(b), score(a)], [cost(a) ?? Infinity, cost(b) ?? Infinity], [a, b]))
  base.give_up = limit
  base.measured = ids.length
  base.not_measured = fit.map((m) => m.id).filter((i) => !head.has(i)).sort()
  const best = head.get(ids[0] ?? '')
  if (!best) return base
  const ranked = ids.map((model) => {
    const gap = Math.round(points(best.score - score(model), test.unit) * 1e4) / 1e4
    return { model, score: score(model), gap, close: gap <= Math.min(margin(best, head.get(model)!, test), NEAR), cost: cost(model) }
  })
  const cheapest = (rows: typeof ranked) => rows.filter((r) => r.cost !== null && r.gap <= limit).sort((a, b) => by([a.cost!, b.cost!], [b.score, a.score], [a.model, b.model]))[0]
  const chosen: Partial<Record<Role, (typeof ranked)[number]>> = { best: ranked[0], balanced: cheapest(ranked.filter((r) => r.close)), economy: cheapest(ranked) }
  const steps: Step[] = []
  for (const r of ranked) if (r.cost !== null && r.cost < (steps.at(-1)?.cost ?? Infinity)) steps.push({ model: r.model, give_up: r.gap, cost: r.cost })
  const first: Role = q.priority === 'quality' ? 'best' : q.priority
  const picks: Pick[] = []
  for (const role of [first, ...(['best', 'balanced', 'economy'] as const).filter((r) => r !== first)]) {
    const r = chosen[role], old = picks.find((p) => p.model === r?.model)
    if (old) old.roles.push(role)
    else if (r) picks.push({ ...r, roles: [role] })
  }
  return { ...base, ranked, steps, picks }
}

function spread(fit: Model[], cost: (i: string) => number | null): Pick[] {
  const known = fit.filter((m) => cost(m.id) !== null).sort((a, b) => by([cost(a.id)!, cost(b.id)!], [a.id, b.id]))
  const n = Math.min(known.length, 3), makers = new Set<string>()
  const roles: Role[] = n > 2 ? ['low', 'middle', 'high'] : (['low', 'high'] as const).slice(0, n)
  return roles.map((role, k) => {
    const part = known.slice(Math.floor((k * known.length) / n), Math.floor(((k + 1) * known.length) / n))
    const other = part.filter((m) => !makers.has(m.vendor)), fresh = other.length ? other : part
    const newest = fresh.map((m) => m.released).sort().at(-1)
    const m = fresh.find((x) => x.released === newest)!
    makers.add(m.vendor)
    return { model: m.id, roles: [role], score: null, gap: null, close: false, cost: cost(m.id) }
  })
}

function oneModel(data: Snapshot, q: Question, stages: Stage[]): string | null {
  const measured = stages.filter((s) => s.ranked.length)
  if (measured.length < 2) return null
  const good = data.models.filter((m) => measured.every((s) => s.ranked.some((r) => r.model === m.id && r.close && r.gap <= s.give_up!)))
  return good.map((m) => ({ id: m.id, cost: requestCost(m, q.tokens_in, q.tokens_out) })).filter((m) => m.cost !== null).sort((a, b) => by([a.cost!, b.cost!], [a.id, b.id]))[0]?.id ?? null
}

export function advise(q: Question, data: Snapshot): Advice {
  const run = (query: Question) => query.tasks.map((t) => shortlist(data, data.tasks.find((x) => x.id === t)!, query, query.benchmarks[t]))
  let stages = run(q)
  if (q.needs.only_mine && stages.some((s) => !s.picks.length)) {
    const wide = run({ ...q, needs: { ...q.needs, only_mine: false } })
    stages = stages.map((s, i) => (s.picks.length ? s : { ...wide[i]!, beyond_stack: true }))
  }
  return { built: data.built, stages, one_model: oneModel(data, q, stages) }
}
