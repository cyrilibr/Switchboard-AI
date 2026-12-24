import type { VerdictName } from './types'

export const WORD: Record<VerdictName, string> = { switch: 'Switch', keep: 'Keep', insufficient: 'Undecided' }
export const COLOR: Record<VerdictName, string> = { switch: 'var(--switch)', keep: 'var(--keep)', insufficient: 'var(--open)' }

/** Dollars. Unknown stays a word. */
export function usd(x: number | null | undefined, digits?: number): string {
  if (x === null || x === undefined) return 'Unknown'
  const a = Math.abs(x)
  const d = digits ?? (a >= 100 || a === 0 ? 0 : a >= 1 ? 2 : 4)
  return `${x < 0 ? '-' : ''}$${a.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`
}
export const int = (x: number) => Math.round(x).toLocaleString('en-US')
export const pct = (x: number, d = 0) => `${(x * 100).toFixed(d)}%`
/** A quality difference in points, with its sign. */
export const signed = (x: number, d = 1) => `${x > 0 ? '+' : ''}${(x * 100).toFixed(d)}`
/** The same difference in words: "2.6 points worse". */
export const gap = (x: number) => (Math.abs(x) < 0.0005 ? 'no different' : `${points(x)} ${x < 0 ? 'worse' : 'better'}`)
export const points = (x: number) => {
  const v = Math.round(Math.abs(x) * 1000) / 10
  return `${v} ${v === 1 ? 'point' : 'points'}`
}
export const plural = (n: number, one: string, many = `${one}s`) => `${int(n)} ${n === 1 ? one : many}`
/** Large counts in words people say. */
export function big(x: number): string {
  if (x >= 1e9) return `${+(x / 1e9).toFixed(1)} billion`
  if (x >= 1e6) return `${+(x / 1e6).toFixed(1)} million`
  return int(x)
}
/** A list that stays readable when it is long. */
export const names = (all: string[], most = 4) => (all.length <= most ? all.join(', ') : `${all.slice(0, most).join(', ')} and ${int(all.length - most)} more`)
/** Difference in decision loss, first rule minus second, in words. Lower loss is better, and the sign decides the word. */
export const lossChange = (d: number, digits = 3) => (Math.abs(d) < 0.5 / 10 ** digits ? 'made no difference to decision loss' : `${d < 0 ? 'cut' : 'raised'} decision loss by ${Math.abs(d).toFixed(digits)}`)
/** A plain number with its sign. */
export const plus = (x: number, d = 3) => `${x > 0 ? '+' : ''}${x.toFixed(d)}`
