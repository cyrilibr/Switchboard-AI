import { useId, useState, type ReactNode } from 'react'
import { WORD } from './format'
import type { Note, VerdictName } from './types'

/** Verdicts are told apart by word, shape and colour. */
export function Mark({ v, size = 14 }: { v: VerdictName; size?: number }) {
  return (
    <svg className={`mark ${v}`} width={size} height={size} viewBox="0 0 14 14" aria-hidden="true">
      {v === 'switch' && <><circle cx="7" cy="7" r="7" fill="currentColor" /><path d="M3.8 7.2 6.1 9.5l4.2-4.8" fill="none" stroke="var(--on-mark, #fff)" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></>}
      {v === 'keep' && <><rect width="14" height="14" rx="2.5" fill="currentColor" /><path d="M4 7h6" stroke="var(--on-mark, #fff)" strokeWidth="1.8" strokeLinecap="round" /></>}
      {v === 'insufficient' && <path d="M7 1.2 12.8 7 7 12.8 1.2 7Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />}
    </svg>
  )
}
export const Verdict = ({ v }: { v: VerdictName }) => <span className={`verdict ${v}`}><Mark v={v} />{WORD[v]}</span>

export function Slider({ label, value, min, max, step, format, onChange, hint, live }: { label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void; hint?: string; live?: boolean }) {
  const id = useId()
  return (
    <div className="slider">
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id} aria-live={live ? 'polite' : 'off'}>{format(value)}</output>
      <input id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={format(value)} aria-describedby={hint ? `${id}h` : undefined}
        style={{ '--at': `${((Math.min(Math.max(value, min), max) - min) / (max - min)) * 100}%` } as React.CSSProperties} onChange={(e) => onChange(Number(e.target.value))} />
      {hint && <small id={`${id}h`}>{hint}</small>}
    </div>
  )
}

const NUMBER = /^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)?(?:\.\d*)?$/
/** Reads a typed number. Commas count only as thousands separators, so "0,50" is refused and never read as 50. */
export function parse(text: string): number | null {
  const t = text.trim()
  return NUMBER.test(t) && /\d/.test(t) ? Number(t.replace(/,/g, '')) : null
}

/** A number the visitor types. With `empty`, a blank or unreadable entry means unknown and is passed on as null. Without it the last good value stays in use. */
export function NumberField({ label, value, onChange, before, after, hint, min = 0, max = 1e12, empty }: { label: string; value: number | null; onChange: (v: number | null) => void; before?: string; after?: string; hint?: string; min?: number; max?: number; empty?: string }) {
  const id = useId()
  const [typed, setTyped] = useState<{ text: string; value: number | null } | null>(null)
  // What was typed is shown only while it still belongs to the value in use. A reset from outside wins.
  const shown = typed && typed.value === value ? typed.text : value === null ? '' : value.toLocaleString('en-US', { maximumFractionDigits: 10 })
  const read = (text: string) => { const n = parse(text); return n !== null && n >= min && n <= max ? n : null }
  const blank = shown.trim() === '', optional = empty !== undefined
  const bad = blank ? !optional : read(shown) === null
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <span className={`box${bad ? ' bad' : ''}`}>
        {before && <i>{before}</i>}
        <input id={id} inputMode="decimal" autoComplete="off" value={shown} placeholder={empty} aria-invalid={bad} aria-describedby={bad || hint ? `${id}h` : undefined}
          onChange={(e) => {
            const next = read(e.target.value) ?? (optional ? null : value)
            setTyped({ text: e.target.value, value: next })
            if (next !== value) onChange(next)
          }} onBlur={() => { if (!bad || !optional) setTyped(null) }} />
        {after && <i>{after}</i>}
      </span>
      {(bad || hint) && <small id={`${id}h`} className={bad ? 'error' : undefined}>{bad ? `Enter a number from ${min.toLocaleString('en-US')} to ${max.toLocaleString('en-US')}, with a point for decimals.${optional ? ' Until then this counts as unknown.' : value === null ? '' : ` Still using ${value.toLocaleString('en-US')}.`}` : hint}</small>}
    </div>
  )
}

/** A section that opens once by itself if needed and then does only what the visitor asks. */
export function Details({ summary, start = false, children }: { summary: string; start?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(start)
  return <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}><summary>{summary}</summary>{children}</details>
}

/** Says that what is on screen belongs to earlier settings. Shown only if the wait is noticeable. */
export const Updating = ({ on }: { on: boolean }) => <p className={`updating${on ? ' on' : ''}`} role="status">{on ? 'Working out your new settings. What you see is the earlier answer.' : ''}</p>

export function Select({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
    </div>
  )
}

export function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const name = useId()
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div>{options.map((o) => <label key={o.value}><input type="radio" name={name} checked={o.value === value} onChange={() => onChange(o.value)} /><span>{o.label}</span></label>)}</div>
    </fieldset>
  )
}

export function Check({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return <label className="check"><input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} /><span>{label}{hint && <small>{hint}</small>}</span></label>
}

export interface Column<R> { head: string; cell: (r: R) => ReactNode; num?: boolean }
export function Table<R>({ caption, rows, columns, hideCaption }: { caption: string; rows: R[]; columns: Column<R>[]; hideCaption?: boolean }) {
  return (
    <div className="scroll" tabIndex={0} role="region" aria-label={caption}>
      <table>
        <caption className={hideCaption ? 'sr' : undefined}>{caption}</caption>
        <thead><tr>{columns.map((c) => <th key={c.head} scope="col" className={c.num ? 'num' : undefined}>{c.head}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{columns.map((c, j) => (j === 0 ? <th key={c.head} scope="row">{c.cell(r)}</th> : <td key={c.head} className={c.num ? 'num' : undefined}>{c.cell(r)}</td>))}</tr>)}</tbody>
      </table>
    </div>
  )
}

const STATUS: Record<string, [string, string]> = {
  confirmed: ['Confirmed', 'Measured once on models kept unseen until the method was frozen.'],
  descriptive: ['Descriptive', 'Measured in the same one-time test on hidden models, but not the question it was registered to answer.'],
  exploratory: ['Exploratory', 'Looked at after the results were known, or on models already seen. Suggestive only.'],
  synthetic: ['Synthetic', 'Artificial damage or invented data. It shows how the method behaves, not how often this happens.'],
  development: ['Development', 'Measured on the models used to design the method.'],
}
export function Status({ kind }: { kind: string }) {
  const s = STATUS[kind]
  return s ? <span className={`status ${kind}`} title={s[1]}>{s[0]}<span className="sr">. {s[1]}</span></span> : null
}

/** A chart with a sentence that says what it shows, its status, and the same numbers as a table. */
export function Figure<R>({ title, children, status, note, table }: { title: string; children: ReactNode; status?: string; note?: ReactNode; table: { caption: string; rows: R[]; columns: Column<R>[] } }) {
  const [open, setOpen] = useState(false)
  return (
    <figure className="figure">
      <figcaption><h2>{title}</h2><div className="tools">{status && <Status kind={status} />}<button type="button" className="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show chart' : 'Show table'}</button></div></figcaption>
      {open ? <Table {...table} hideCaption /> : children}
      {note && <p className="note">{note}</p>}
    </figure>
  )
}

export const Loading = ({ what }: { what: string }) => <p className="loading" role="status"><span className="cordline" aria-hidden="true" />Loading {what}</p>

export function Trouble({ error, retry }: { error: Error; retry?: () => void }) {
  return <div className="trouble" role="alert"><p>{error.message}</p>{retry && <button type="button" onClick={retry}>Try again</button>}</div>
}

export const Notes = ({ notes }: { notes: Note[] }) => notes.length === 0 ? null : <ul className="notes">{notes.map((n) => <li key={n.code}><strong>{n.title}.</strong> {n.text}</li>)}</ul>

export function Stats({ items }: { items: { label: string; value: ReactNode; sub?: ReactNode; kind?: 'measured' | 'assumed' }[] }) {
  return <dl className="stats">{items.map((i) => <div key={i.label}><dt>{i.label}</dt><dd>{i.value}</dd>{i.sub && <dd className="sub">{i.sub}</dd>}</div>)}</dl>
}
export const Legend = ({ items }: { items: { label: string; color: string; dash?: boolean; band?: boolean }[] }) => (
  <ul className="legend">{items.map((i) => <li key={i.label}><svg width="22" height="10" aria-hidden="true">{i.band ? <rect width="22" height="10" rx="2" fill={i.color} /> : <line x1="0" y1="5" x2="22" y2="5" stroke={i.color} strokeWidth="2.5" strokeDasharray={i.dash ? '5 4' : undefined} />}</svg>{i.label}</li>)}</ul>
)
