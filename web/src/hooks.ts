import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Moves numbers to their new values. Used only when the change means something to the visitor. */
export function useTween(target: number[], ms = 520): number[] {
  const [now, setNow] = useState(target)
  const live = useRef(target)
  const key = target.join()
  useEffect(() => {
    const to = key.split(',').map(Number)
    const from = live.current
    const put = (v: number[]) => { live.current = v; setNow(v) }
    if (from.length !== to.length || calm() || document.hidden) { put(to); return }
    let id = 0
    const t0 = performance.now()
    const step = (t: number) => {
      const p = Math.min(Math.max((t - t0) / ms, 0), 1)
      const e = 1 - (1 - p) ** 4
      put(to.map((v, i) => from[i]! + (v - from[i]!) * e))
      if (p < 1) id = requestAnimationFrame(step)
    }
    id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [key, ms])
  return now.length === target.length ? now : target
}

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.contain = 'inline-size' // or a drawing holds open the box it is measured by, and the page cannot get narrower again
    setW(el.clientWidth)
    const o = new ResizeObserver(() => setW(el.clientWidth))
    o.observe(el)
    return () => o.disconnect()
  }, [])
  return [ref, w]
}

export interface Async<T> {
  data: T | null
  error: Error | null
  loading: boolean
  /** `data` answers the current question. False while a new answer is awaited and after a failure. */
  fresh: boolean
  retry: () => void
}

/** Runs `load` whenever `key` changes. An older answer never replaces a newer one, and data left on screen meanwhile is not `fresh`. */
export function useAsync<T>(load: ((signal: AbortSignal) => Promise<T>) | null, key: string, delay = 0): Async<T> {
  const [turn, setTurn] = useState(0)
  const asked = `${turn} ${key}`
  const [state, set] = useState<{ data: T | null; of: string | null; error: Error | null; failed: string | null }>({ data: null, of: null, error: null, failed: null })
  const fn = useRef(load)
  fn.current = load
  const on = load !== null
  useEffect(() => {
    if (!on) return
    const stop = new AbortController()
    const id = setTimeout(() => {
      fn.current!(stop.signal).then(
        (data) => { if (!stop.signal.aborted) set({ data, of: asked, error: null, failed: null }) },
        (error: Error) => { if (!stop.signal.aborted) set((s) => ({ ...s, error, failed: asked })) },
      )
    }, delay)
    return () => { clearTimeout(id); stop.abort() }
  }, [asked, on, delay])
  // Worked out while rendering, so a changed question never shows the old answer as current, not even for one frame.
  const fresh = on && state.of === asked, failed = on && state.failed === asked
  const retry = useCallback(() => setTurn((t) => t + 1), [])
  return useMemo(() => ({ data: state.data, error: failed ? state.error : null, loading: !fresh && !failed, fresh: fresh && !failed, retry }), [state, failed, fresh, retry])
}

export function useHash(): string[] {
  const read = () => location.hash.replace(/^#\/?/, '').split('/').map((p) => { try { return decodeURIComponent(p) } catch { return '' } })
  const [parts, set] = useState(read)
  useEffect(() => {
    const on = () => set(read())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return parts
}
