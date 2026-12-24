/** Reads a request in this browser. The same as switchboard/advisor/intent.py, which says why each rule is there; tests/advisor.json keeps them equal. */
import NEEDS from '../../../switchboard/advisor/needs.json'
import READER from '../../../switchboard/advisor/reader.json'
import RULES from '../../../switchboard/advisor/rules.json'
import TESTS from '../../../switchboard/advisor/tests.json'
import type { Needs, Priority, TaskId } from './types'

const MAX_CHARS = 20_000, HEAD = 60, TAIL = 30
const NOT = /\b(?:do not|don['\u2019]?t|never|without|no need to) (?:write|writing|use|using|include|including|provide|give|giving|add|adding|need|want|explain|explaining|any)\b(?:(?! (?:but|just|and|only|instead)\b)[^.,;:!?\n]){0,40}/gu
const OTHER = /[\u0370-\u1dff\u1f00-\u1fff\u3040-\u9fff\uac00-\ud7af]/g

// Python counts characters, JavaScript counts UTF-16 units: spread the text so that an emoji is one in both.
const plain = (text: string) => [...text].slice(0, MAX_CHARS).join('').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export function tokens(text: string): string[] {
  const words = plain(text).replace(NOT, ' ').match(/[a-z0-9]+[+#]*/g) ?? []
  return words.length <= HEAD + TAIL ? words : [...words.slice(0, HEAD), '|', ...words.slice(-TAIL)]
}

const find = (line: string, term: string) => line.indexOf(term.endsWith('*') ? ` ${term.slice(0, -1)}` : ` ${term} `)

function hits<K extends string>(line: string, rules: Record<K, string[]>): [K, string[]][] {
  return (Object.entries(rules) as [K, string[]][]).map(([k, terms]): [K, string[]] => [k, terms.filter((t) => find(line, t) >= 0)]).filter(([, found]) => found.length > 0)
}

const pieces = (words: string[]) => words.map((w) => ` ${w} `).flatMap((w) => [3, 4].flatMap((n) => Array.from({ length: Math.max(0, w.length - n + 1) }, (_, i) => w.slice(i, i + n))))

/** How strongly the trained model sees each task, 0 to 1. */
function scores(words: string[]): number[] {
  const total = READER.bias.map((b) => b / 100)
  for (const [terms, table] of [[words, new Map(Object.entries(READER.words))], [pieces(words), new Map(Object.entries(READER.pieces))]] as const) {
    const count = new Map<string, number>()
    for (const t of terms) if (table.has(t)) count.set(t, (count.get(t) ?? 0) + 1)
    const raw = [...count].map(([t, n]) => ({ row: table.get(t)!, v: (1 + Math.log(n)) * table.get(t)![0]! }))
    const size = Math.sqrt(raw.reduce((s, { v }) => s + v * v, 0)) || 1
    for (const { row, v } of raw) for (let j = 0; j < total.length; j++) total[j]! += ((v / size) * row[j + 1]!) / 10
  }
  return total.map((z) => 1 / (1 + Math.exp(-z)))
}

export type NeedWord = keyof typeof NEEDS | 'image'
export interface Understood {
  tasks: { id: TaskId; words: string[] }[]
  needs: Partial<Record<NeedWord, string[]>>
  /** The test whose words appear in the request, for kinds of task that have more than one. */
  tests: Record<string, { id: string; words: string[] }>
  /** Mostly written in letters that the reader does not know. */
  unreadable: boolean
  priority: Priority
  form: Needs
}

export function suggest(text: string): Understood {
  const words = tokens(text), line = ` ${words.join(' ')} `
  const needs: Understood['needs'] = Object.fromEntries(hits(line, NEEDS))
  const named = hits<TaskId>(line, RULES).filter(([id]) => !(needs.makes_images && id === 'vision'))
  const looks = named.find(([id]) => id === 'vision')
  if (looks) needs.image = looks[1]
  const first = (terms: string[]) => Math.min(...terms.map((t) => find(line, t)))
  // Sorting is stable, so tasks that start at the same word keep the order of the rules.
  let tasks = named.map(([id, found]) => ({ id, words: found })).sort((a, b) => first(a.words) - first(b.words))
  if (words.length && !tasks.length && !needs.makes_images) {
    const p = scores(words), top = p.indexOf(Math.max(...p))
    if (p[top]! >= READER.cut) tasks = [{ id: READER.tasks[top] as TaskId, words: [] }]
  }
  const tests = Object.fromEntries(Object.entries(TESTS as Record<string, Record<string, string[]>>).flatMap(([t, of]) => { const x = hits(line, of)[0]; return x ? [[t, { id: x[0], words: x[1] }]] : [] }))
  return {
    tasks, needs, tests, unreadable: (plain(text).match(OTHER)?.length ?? 0) > words.join('').length, priority: needs.economy ? 'economy' : needs.quality ? 'quality' : 'balanced',
    form: { inputs: (['pdf', 'image'] as const).filter((i) => needs[i]), tools: false, open_weights: !!needs.open_weights, context: needs.context ? 200_000 : 0, only_mine: !!needs.only_mine },
  }
}
