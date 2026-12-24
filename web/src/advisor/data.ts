import SNAPSHOT from '../../../switchboard/catalogue/snapshot.json'
import { usd } from '../format'
import { error } from './advise'
import type { Benchmark, Model, Needs, Role, Score, Snapshot, Task } from './types'

export const DATA = SNAPSHOT as unknown as Snapshot
export const MODEL = new Map(DATA.models.map((m) => [m.id, m]))
export const BENCH = new Map(DATA.benchmarks.map((b) => [b.id, b]))
export const TASK = new Map(DATA.tasks.map((t) => [t.id, t]))
export const model = (id: string): Model => MODEL.get(id)!
export const task = (id: string): Task => TASK.get(id)!
export const bench = (id: string): Benchmark => BENCH.get(id)!
export const source = (b: Benchmark) => DATA.sources.find((s) => s.id === b.source)!
export const vendor = (id: string) => DATA.vendors[model(id).vendor]!
export const scoresOf = (id: string) => DATA.scores.filter((s) => s.model === id)
export const headline = (id: string, benchmark: string): Score | undefined => DATA.scores.find((s) => s.model === id && s.benchmark === benchmark && s.headline)

/** Days since the snapshot was made. Models and prices change within weeks. */
export const age = Math.max(0, Math.floor((Date.now() - Date.parse(DATA.built)) / 864e5))
export const OLD = 60

export const outOf100 = (x: number) => (x * 100).toFixed(1).replace(/\.0$/, '')
export const paid = (cost: number | null) => (cost === null ? 'Unknown' : usd(cost, cost >= 0.1 ? 2 : cost >= 0.01 ? 3 : 4))
export const per1000 = (cost: number | null) => (cost === null ? 'Unknown' : usd(cost * 1000, cost * 1000 < 0.1 ? 3 : 2))
/** A score in the unit of its test. */
export const value = (x: number, b: Benchmark) => (b.unit === 'rating' ? String(Math.round(x)) : outOf100(x))
export const range = (s: Score): [number, number] => { const b = bench(s.benchmark), e = 1.96 * error(s, b.n); return b.unit === 'rating' ? [s.score - e, s.score + e] : [Math.max(0, s.score - e), Math.min(1, s.score + e)] }
export const span = (s: Score) => range(s).map((x) => value(x, bench(s.benchmark))).join('\u00a0to\u00a0')
/** Of 100 votes between two rated models, how many the first would get. A rating means nothing else. */
export const votes = (rating: number, other: number) => 100 / (1 + 10 ** ((other - rating) / 400))
/** What a distance from the best means in words. `gap` comes from the engine. */
export const behind = (gap: number, b: Benchmark) => (b.unit === 'rating' ? `would get ${Math.round(50 - gap * 100)} of 100 votes against the best` : `${outOf100(gap)} below the best`)
export const limit = (giveUp: number, b: Benchmark) => (b.unit === 'rating' ? `that would still get ${Math.max(0, Math.round(50 - giveUp * 100))} of 100 votes against the best` : `within ${outOf100(giveUp)} points of the best`)
export const SETTING: Record<string, string> = { unknown: 'effort setting not stated', highest: 'the highest effort offered', none: 'no extra thinking', minimal: 'minimal effort', low: 'low effort', medium: 'medium effort', high: 'high effort', xhigh: 'extra high effort', max: 'maximum effort' }
export const setting = (s: string) => SETTING[s] ?? `thinking budget ${s}`
export const ROLE: Record<Role, string> = { best: 'Best supported', balanced: 'Balanced', economy: 'Low cost', low: 'Lower price', middle: 'Middle price', high: 'Higher price' }
export const INPUT: Record<string, string> = { text: 'Text', image: 'Images', pdf: 'PDF files', audio: 'Audio', video: 'Video' }
export const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
export const tokens = (n: number | null) => (n === null ? 'an unknown number of' : n >= 1e6 ? `${+(n / 1e6).toFixed(2)} million` : `${Math.round(n / 1000)},000`)
export const NO_NEEDS: Needs = { inputs: [], tools: false, open_weights: false, context: 0, only_mine: false }
