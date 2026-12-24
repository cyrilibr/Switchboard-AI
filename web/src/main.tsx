import { StrictMode, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import client from '#client'
import '@fontsource-variable/hanken-grotesk/wght.css'
import '@fontsource-variable/newsreader/opsz.css'
import './styles.css'
import { useHash } from './hooks'
import { AdvisorProvider } from './advisor/state'
import { Advisor } from './screens/Advisor'
import { Arena } from './screens/Arena'
import { Challenge } from './screens/Challenge'
import { Costs } from './screens/Costs'
import { Decision } from './screens/Decision'
import { Explanation } from './screens/Explanation'
import { How } from './screens/How'
import { Method } from './screens/Method'
import { Models } from './screens/Models'
import { Planner } from './screens/Planner'
import { Research } from './screens/Research'
import { Scenarios } from './screens/Scenarios'
import { Stack } from './screens/Stack'
import { WorkspaceProvider } from './workspace'

const MAIN = [['', 'Advisor', 'Model advisor'], ['models', 'Models', 'Model explorer'], ['stack', 'My stack', 'My AI stack'], ['arena', 'Compare', 'Compare two answers'], ['costs', 'Costs', 'Cost calculator'], ['studio', 'Decision Studio', 'Decision Studio']] as const
const HOW = ['how', '', 'How the Advisor chooses'] as const // reached from the Advisor and the footer
/** Everything that works on graded results. The addresses are those of release 1. */
const STUDIO = [
  ['studio', 'Decision', 'Decision center'], ['explanation', 'Explanation', 'Decision explanation'], ['evidence', 'Evidence', 'Evidence planner'], ['scenarios', 'Scenarios', 'Scenario analysis'],
  ['challenge', 'Challenge', 'Blind migration challenge'], ['research', 'Research', 'Research and reliability'], ['method', 'Method', 'Methodology and model evidence'],
] as const

function App() {
  const [page = '', arg, second, third] = useHash()
  const studio = STUDIO.some((p) => p[0] === page)
  const known = [...STUDIO, ...MAIN, HOW].find((p) => p[0] === page)
  const main = useRef<HTMLElement>(null)
  const first = useRef(true)
  useEffect(() => {
    document.title = `${known?.[2] ?? 'Page not found'}, Switchboard AI`
    if (first.current) { first.current = false; return }
    scrollTo({ top: 0 })
    main.current?.focus({ preventScroll: true })
  }, [page, arg, known])
  useEffect(() => { document.querySelectorAll('header nav [aria-current], .substudio [aria-current]').forEach((x) => x.scrollIntoView({ block: 'nearest', inline: 'center' })) }, [page])
  return (
    <>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); main.current?.focus() }}>Skip to content</a>
      <header className="top"><div className="wrap">
        <a className="brand" href="#/"><svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true"><path d="M8 8c0 14 16 2 16 16" fill="none" stroke="var(--cord-switch)" strokeWidth="4.5" strokeLinecap="round" /><circle cx="8" cy="8" r="4.6" fill="#0a241c" stroke="#c9a35b" strokeWidth="2.6" /><circle cx="24" cy="24" r="4.6" fill="#0a241c" stroke="#c9a35b" strokeWidth="2.6" /></svg>Switchboard</a>
        <nav aria-label="Main"><ul>{MAIN.map(([id, short, full]) => <li key={id}><a href={`#/${id}`} aria-current={page === id ? 'page' : studio && id === 'studio' ? 'true' : undefined} title={full}>{short}</a></li>)}</ul></nav>
      </div></header>
      {studio && <div className="substudio"><nav className="wrap" aria-label="Decision Studio"><ul>{STUDIO.map(([id, short, full]) => <li key={id}><a href={`#/${id}`} aria-current={page === id ? 'page' : undefined} title={full}>{short}</a></li>)}</ul></nav></div>}
      {studio && client.demo && <aside className="demobar" aria-label="About this demo"><p className="wrap">This part of the offline demo uses invented data. <a href="#/method">What it leaves out</a></p></aside>}
      <main id="main" ref={main} tabIndex={-1}>
        {page === '' && <Advisor />}
        {page === 'models' && <Models key={arg ?? ''} id={arg} />}
        {page === 'stack' && <Stack />}
        {page === 'arena' && <Arena key={[arg, second, third].join()} task={arg} a={second} b={third} />}
        {page === 'costs' && <Costs />}
        {page === 'how' && <How />}
        {studio && <WorkspaceProvider>
          {page === 'studio' && <Decision />}
          {page === 'explanation' && <Explanation task={arg} />}
          {page === 'evidence' && <Planner />}
          {page === 'scenarios' && <Scenarios />}
          {page === 'challenge' && <Challenge />}
          {page === 'research' && <Research />}
          {page === 'method' && <Method />}
        </WorkspaceProvider>}
        {!known && <div className="wrap page"><h1>There is no page here</h1><p><a href="#/">Go to the advisor</a></p></div>}
      </main>
      <footer><div className="wrap"><p>Switchboard AI runs on this computer and sends nothing anywhere. Estimates are uncertain and promise nothing about future quality. <a href="#/how">How the Advisor chooses</a></p></div></footer>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><AdvisorProvider><App /></AdvisorProvider></StrictMode>)
