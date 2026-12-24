import { useState } from 'react'
import client from '#client'
import { advise, owned, requestCost } from '../advisor/advise'
import { DATA, NO_NEEDS, bench, day, model, per1000, value, vendor } from '../advisor/data'
import { readStack, useAdvisor } from '../advisor/state'
import type { Pick, Stack as StackOf, Stage } from '../advisor/types'
import { plural } from '../format'
import { Check, Details, Table } from '../ui'

const flip = (list: string[], id: string, on: boolean) => (on ? [...new Set([...list, id])] : list.filter((x) => x !== id))
/** "GPT-6.3 Astra, 88.6 of 100" or "Gemini 4 Carbon, rating 1540". */
const result = (s: Stage, p: Pick) => { const b = bench(s.benchmark!); return `${model(p.model).name}, ${b.unit === 'rating' ? 'rating ' : ''}${value(p.score!, b)}${b.unit === 'share' ? ' of 100' : ''}` }
const byDate = (vendor: string) => DATA.models.filter((m) => m.vendor === vendor).sort((a, b) => b.released.localeCompare(a.released))

export function Stack() {
  const { stack, setStack, kept, put, ask } = useAdvisor()
  const [message, say] = useState('')
  const vendors = Object.entries(DATA.vendors), apps = vendors.filter(([, v]) => v.app)
  const usable = DATA.models.filter((m) => stack.models.includes(m.id) || stack.apps.includes(m.vendor))
  const best = (only_mine: boolean) => advise({ tasks: DATA.tasks.map((t) => t.id), priority: 'quality', needs: { ...NO_NEEDS, only_mine }, stack, give_up: null, tokens_in: 1500, tokens_out: 800, benchmarks: {} }, DATA).stages
  const mine = best(true), all = best(false)
  const change = (s: StackOf) => { setStack(s); say('') }
  const save = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(stack, null, 1)], { type: 'application/json' }))
    a.download = 'my-ai-stack.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const load = async (file: File | undefined) => {
    if (!file || file.size > 1e6) return say(file ? 'That file is too large to be a stack.' : '')
    const s = readStack(await file.text())
    if (s.apps.length + s.models.length === 0) return say('No known apps or models were found in that file. Nothing was changed.')
    setStack(s)
    say(`Loaded ${plural(s.apps.length, 'app')} and ${plural(s.models.length, 'model')}.`)
  }
  return (
    <div className="wrap page">
      <h1>My AI stack</h1>
      <p className="lede">Say what you already use, and the advisor can stay inside it. Nothing is connected to your accounts, and nothing is checked with a provider. {client.demo ? 'This demo forgets the list when you close the tab.' : 'The list is kept in this browser only.'}</p>
      <section aria-labelledby="apps">
        <h2 id="apps">Chat apps you use</h2>
        <p>Plans differ and change. An app here means “probably some of its models”. Tick a model only if you can see it in the app's own model list.</p>
        <ul className="apps">{apps.map(([id, v]) => {
          const on = stack.apps.includes(id)
          return (
            <li key={id} className={on ? 'on' : undefined}>
              <Check label={v.app} hint={v.name} value={on} onChange={(yes) => change({ ...stack, apps: flip(stack.apps, id, yes) })} />
              {on && <fieldset><legend>Models you can choose there</legend>{byDate(id).map((m) => <Check key={m.id} label={m.name} value={stack.models.includes(m.id)} onChange={(yes) => change({ ...stack, models: flip(stack.models, m.id, yes) })} />)}</fieldset>}
            </li>
          )
        })}</ul>
      </section>
      <section aria-labelledby="api">
        <h2 id="api">Models you call by API or run yourself</h2>
        <p>API access is billed per use and is separate from a chat subscription.</p>
        <Details summary="Choose models by maker" start={stack.models.length > 0}>
          <div className="makers">{vendors.map(([id, v]) => <fieldset key={id}><legend>{v.name}</legend>{byDate(id).map((m) => <Check key={m.id} label={m.name} value={stack.models.includes(m.id)} onChange={(yes) => change({ ...stack, models: flip(stack.models, m.id, yes) })} />)}</fieldset>)}</div>
        </Details>
      </section>
      <section aria-labelledby="covers">
        <h2 id="covers">What your stack covers</h2>
        {usable.length === 0 ? <p>Choose an app or a model above. This table then shows where to start for each kind of task.</p> : <>
          <Table caption="Where to start for each kind of task" hideCaption rows={mine} columns={[
            { head: 'Kind of task', cell: (s) => DATA.tasks.find((t) => t.id === s.task)!.label },
            { head: 'Best in your stack', cell: (s) => (s.beyond_stack ? 'Nothing measured in your stack' : !s.benchmark ? `Any. No fitting test, try ${s.picks.map((p) => model(p.model).name).join(' or ')}` : result(s, s.picks[0]!)) },
            { head: 'Status', cell: (s) => { const named = s.benchmark ? s.picks.slice(0, 1) : s.picks, yes = named.filter((p) => stack.models.includes(p.model)).length; return s.beyond_stack || !named.length ? '' : yes === named.length ? 'Confirmed by you' : yes ? `${yes} of ${named.length} confirmed, check your plan` : 'Check your plan' } },
            { head: 'Best of all models', cell: (s) => {
              const top = all.find((x) => x.task === s.task)!, p = top.picks[0]
              if (!top.benchmark || !p) return ''
              const have = owned(model(p.model), stack)
              return have === 'yes' ? 'You have it' : have === 'maybe' ? `${result(top, p)}. Check your ${vendor(p.model).app} plan` : result(top, p)
            } },
          ]} />
          <p className="note">Results of public tests as of {day(DATA.built)}. Small differences are often chance. The Advisor shows the margin of error and what each model costs.</p>
        </>}
        <div className="actions">
          <a className="button" href="#/" onClick={() => put({ needs: { ...ask.needs, only_mine: usable.length > 0 } })}>Ask the advisor{usable.length > 0 && ' within my stack'}</a>
          {usable.length > 0 && <><button type="button" className="second" onClick={save}>Save as a file</button><button type="button" className="quiet" onClick={() => { setStack({ apps: [], models: [] }); say('Your stack is empty again.') }}>Clear my stack</button></>}
          <label className="button second" htmlFor="stackfile">Load a file</label><input id="stackfile" className="sr" type="file" accept=".json" onChange={(e) => { void load(e.target.files?.[0]); e.target.value = '' }} />
        </div>
        <p role="status">{message}{!kept && ' This browser does not allow saving, so the list is lost when you close the page. Save it as a file to keep it.'}</p>
        {usable.length > 0 && <Details summary={`${plural(usable.length, 'model')} in reach`}><Table caption="Models in reach" hideCaption rows={usable} columns={[{ head: 'Model', cell: (m) => <a href={`#/models/${m.id}`}>{m.name}</a> }, { head: 'Access', cell: (m) => (stack.models.includes(m.id) ? 'Confirmed by you' : 'Check your plan') }, { head: 'API price of 1,000 requests', num: true, cell: (m) => per1000(requestCost(m, 1500, 800)) }]} /></Details>}
      </section>
    </div>
  )
}
