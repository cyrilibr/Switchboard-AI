/** Fails unless both values have the same keys and words, and finite numbers within 1e-6 (relative, or absolute near zero). */
export function same(mine: unknown, theirs: unknown, path: string): void {
  const no = (why: string): never => { throw new Error(`${path}: ${why}`) }
  if (typeof theirs === 'number') {
    if (typeof mine !== 'number' || !Number.isFinite(mine) || !Number.isFinite(theirs)) return no(`${String(mine)} against ${theirs}, and both must be finite`)
    if (Math.abs(mine - theirs) > 1e-6 * Math.max(1, Math.abs(theirs))) no(`${mine} is not ${theirs}`)
  } else if (theirs && typeof theirs === 'object') {
    if (!mine || typeof mine !== 'object' || Array.isArray(mine) !== Array.isArray(theirs)) return no('missing or of another kind')
    const a = Object.keys(mine), b = Object.keys(theirs)
    for (const k of b) if (!a.includes(k)) no(`has no ${k}`)
    for (const k of a) if (!b.includes(k)) no(`has an unexpected ${k}`)
    for (const k of b) same((mine as Record<string, unknown>)[k], (theirs as Record<string, unknown>)[k], `${path}.${k}`)
  } else if (mine !== theirs) no(`${String(mine)} is not ${String(theirs)}`)
}
