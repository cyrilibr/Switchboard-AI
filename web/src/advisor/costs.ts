import { requestCost } from './advise'
import type { Model } from './types'

export interface Load { tokens_in: number; tokens_out: number; thinking: number; requests: number }

/** List price of a month. Hidden thinking is billed as output. */
export const monthly = (m: Model, l: Load): number | null => { const c = requestCost(m, l.tokens_in, l.tokens_out + l.thinking); return c === null ? null : c * l.requests }

/** Output tokens per request at which `next` costs as much as `now` does today. Null when it never does or a price is unknown. */
export function evenOutput(now: Model, next: Model, l: Load): number | null {
  const today = requestCost(now, l.tokens_in, l.tokens_out + l.thinking), base = requestCost(next, l.tokens_in, 0), more = requestCost(next, l.tokens_in, 1)
  if (today === null || base === null || more === null || more <= base || base >= today) return null
  return (today - base) / (more - base)
}

/** Months until a saving has paid for the check. Null when it never does or something is unknown. */
export const payback = (saving: number | null, check: number | null): number | null => (saving === null || check === null || saving <= 0 ? null : check / saving)
