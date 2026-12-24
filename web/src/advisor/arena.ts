/** The rules of the personal comparison. Prompts and answers never enter a stored or exported record. */
export type Grade = 'right' | 'partly' | 'wrong' | 'failed'
export type Prefer = 'a' | 'b' | 'same'
export interface Side { name: string; provider: string; checkpoint: string }
export interface Setup { task: string; rubric: string; a: Side; b: Side }
export interface Case { id: string; date: string; a: Grade; b: Grade; prefer: Prefer | null }
export interface Round { setup: Setup; cases: Case[] }

export const STATUS: Record<Grade, [string, string]> = { right: ['correct', '1'], partly: ['partial', '0.5'], wrong: ['incorrect', '0'], failed: ['failed_call', ''] }
export const value = (g: Grade) => (g === 'failed' ? null : Number(STATUS[g][1]))

/** One printable line that a spreadsheet will not run as a formula. */
export const clean = (s: string) => s.replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ').trim().replace(/^[=+\-@\s]+/, '').slice(0, 120).trim()

/** Changes when the task or the wording of the rubric changes, so that results graded by different rules are never pooled. */
export function rubricVersion(s: Pick<Setup, 'task' | 'rubric'>): string {
  let h = 0x811c9dc5
  for (const c of `${clean(s.task)}\n${s.rubric.trim().replace(/\s+/g, ' ')}`) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193) >>> 0
  return `arena-${h.toString(16).padStart(8, '0')}`
}

/** Exact two-sided chance of a split at least this uneven if neither side were better. Ties say nothing about direction. */
export function signTest(wins: number, losses: number): number {
  const n = wins + losses, k = Math.min(wins, losses)
  let log = -n * Math.LN2, sum = 0 // logarithms, because 0.5 ** n is 0 for a computer from n = 1075 on
  for (let i = 0; i <= k; i++) { sum += Math.exp(log); log += Math.log((n - i) / (i + 1)) }
  return Math.min(1, 2 * sum)
}

export function summary(cases: Case[]) {
  const both = cases.filter((c) => c.a !== 'failed' && c.b !== 'failed')
  const mean = (k: 'a' | 'b') => (both.length ? both.reduce((s, c) => s + value(c[k])!, 0) / both.length : null)
  const count = (p: Prefer) => both.filter((c) => c.prefer === p).length
  return { both: both.length, failed: { a: cases.filter((c) => c.a === 'failed').length, b: cases.filter((c) => c.b === 'failed').length }, score: { a: mean('a'), b: mean('b') }, a: count('a'), b: count('b'), same: count('same'), chance: signTest(count('a'), count('b')) }
}

const cell = (s: string) => `"${s.replace(/"/g, '""')}"`

/** Rows for Decision Studio, in its import format. It allows one date per run, so cases from several days all get the last one. The page says so. */
export function csv(r: Round): string {
  const head = ['item_id', 'task', 'task_version', 'model', 'run_id', 'provider', 'checkpoint', 'run_date', 'status', 'score']
  const last = r.cases.reduce((d, c) => (c.date > d ? c.date : d), '')
  const rows = r.cases.flatMap((c) => (['a', 'b'] as const).map((k) => {
    const s = r.setup[k], name = clean(s.name)
    return [c.id, clean(r.setup.task), rubricVersion(r.setup), name, `arena-${k}-${name}-${last}`.slice(0, 200), clean(s.provider), clean(s.checkpoint), last, ...STATUS[c[k]]].map(cell).join(',')
  }))
  return `${[head.join(','), ...rows].join('\n')}\n`
}
