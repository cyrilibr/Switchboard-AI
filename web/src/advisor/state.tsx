import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import client from '#client'
import { DATA, MODEL } from './data'
import type { Needs, Priority, Stack } from './types'

/** What the visitor typed and changed. It lives in this page only: reloading forgets it, and it is never stored or sent. */
export interface Ask {
  text: string
  /** Tasks switched on or off by hand. They win over the ones found in the text. */
  forced: Record<string, boolean>
  priority: Priority | null
  needs: Partial<Needs>
  /** Null while each test uses its own limit. */
  give_up: number | null
  tokens_in: number
  tokens_out: number
  benchmarks: Record<string, string>
}
export const FRESH: Ask = { text: '', forced: {}, priority: null, needs: {}, give_up: null, tokens_in: 1500, tokens_out: 800, benchmarks: {} }
/** A new request forgets what was corrected for the last one. What the visitor uses, and whether by app or API, stays. */
export const newRequest = (a: Ask): Ask => ({ ...FRESH, tokens_in: a.tokens_in, tokens_out: a.tokens_out, needs: Object.fromEntries(Object.entries(a.needs).filter(([k]) => k === 'only_mine' || k === 'app')) })
/** Pages opened from disk all share one lasting storage, so the offline demo uses the kind that ends with the tab. */
export const store = () => (client.demo ? sessionStorage : localStorage)

interface Shared { ask: Ask; put: (patch: Partial<Ask>) => void; stack: Stack; setStack: (s: Stack) => void; kept: boolean }
const Context = createContext<Shared | null>(null)
export const useAdvisor = () => use(Context)!
const KEY = 'switchboard-stack-1'

/** Reads a saved or imported stack. Names this release does not know are dropped, never guessed. */
export function readStack(raw: string | null): Stack {
  try {
    const s = JSON.parse(raw ?? 'null') as Partial<Stack> | null
    const list = (x: unknown, known: (id: string) => boolean) => (Array.isArray(x) ? [...new Set(x.filter((i): i is string => typeof i === 'string' && known(i)))] : [])
    return { apps: list(s?.apps, (i) => Object.hasOwn(DATA.vendors, i)), models: list(s?.models, (i) => MODEL.has(i)) }
  } catch { return { apps: [], models: [] } }
}

export function AdvisorProvider({ children }: { children: ReactNode }) {
  const [ask, set] = useState(FRESH)
  const [stack, setStack] = useState(() => { try { return readStack(store().getItem(KEY)) } catch { return readStack(null) } })
  const [kept, setKept] = useState(true)
  useEffect(() => { try { store().setItem(KEY, JSON.stringify(stack)); setKept(true) } catch { setKept(false) } }, [stack])
  const put = useCallback((patch: Partial<Ask>) => set((a) => ({ ...a, ...patch })), [])
  const value = useMemo(() => ({ ask, put, stack, setStack, kept }), [ask, put, stack, kept])
  return <Context value={value}>{children}</Context>
}
