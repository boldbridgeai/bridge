// Tools on the phone alone: the tools the phone does itself, bundled in the phone apps and run with
// no computer and no network (`npm run tools:build`, served by the apps like the demo and Cloud
// Agents). The start screen offers it before any computer is paired, so someone who finds the app
// can use it the same minute. What needs a computer is listed after, with the way to pair one, or to
// open the one that's paired (the Tools shortcut opens this page either way).
// ?tool=<id>: that tool's form, open from the start (the apps' shortcuts). What was shared to Bridge AI
// from another app, with no computer paired, opens here too, in a sheet of the tools that take it
// (src/share/OnPhone.jsx).
// A tool minimized while it runs is in the tray at the foot (JobTray.jsx), the rest of the page yours;
// leaving for the start screen meanwhile would stop it (it runs in this page), so that asks first.
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import ErrorBoundary from '../components/ErrorBoundary.jsx'
import Icon from '../components/Icon.jsx'
import { ToolsGrid } from '../components/tools/ToolsPage.jsx'
import { openTool, workRunning } from '../components/tools/toolsapi.js'
import JobTray from '../components/tools/JobTray.jsx'
import { apply } from '../appearance.js'
import { loadLang, t } from '../i18n/index.js'
import { usePhoneTools, computerOnly, deviceName } from './catalog.js'
import PhoneHost from './PhoneHost.jsx'
import SharedOnPhone from '../share/OnPhone.jsx'
import { toComputer } from '../share/phone.js'
import '../styles.css'
import './phonetools.css'

// The apps' way back to their start screen, to pair a computer (none in a browser).
const home = window.bridgeAndroid?.home ? () => window.bridgeAndroid.home()
  : window.bridgeNative?.post ? () => window.bridgeNative.post({ type: 'home' })
    : null
// The computer this phone is paired with, as the app tells this page: { name } ('' with none given), or
// null with none paired. Back to the start screen is that computer's own page then, which asks where
// what you shared goes.
const paired = (() => {
  try {
    const c = window.bridgeAndroid?.computer ? JSON.parse(window.bridgeAndroid.computer()) : window.bridgeNative?.computer
    return c && typeof c === 'object' ? { name: String(c.name || '').trim().slice(0, 60) } : null
  } catch { return null }
})()
const toStart = home && (() => { if (!workRunning() || window.confirm(t('A tool is still working on this phone. Leave, and stop it?'))) home() })

function PhoneTools() {
  const mine = usePhoneTools()
  const [away] = useState(computerOnly)
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('tool')
    if (mine && id && mine.tools.some((x) => x.id === id)) openTool(id, [], 'page', { where: 'phone' })
  }, [!!mine]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="pt-app">
      <header className="pt-top">
        {toStart && <button type="button" className="pt-back" onClick={toStart} aria-label={t('Start screen')} title={t('Start screen')}><Icon name="back" size={18} /></button>}
        <div className="pt-title">
          <h1>{t('Tools')}</h1>
          <span className="muted small">{paired ? t('On {device}', { device: deviceName() }) : t('On {device}, with no computer', { device: deviceName() })}</span>
        </div>
        {toStart && <button type="button" className="btn small pt-pair" onClick={toStart}><span>{toComputer(paired)}</span></button>}
      </header>
      {mine ? <ToolsGrid mine={mine} away={away} paired={paired} phone /> : <section className="tl-page"><div className="skeleton-rows"><div /><div /><div /></div></section>}
      <PhoneHost pair={toStart} paired={paired} />
      <JobTray />
      {/* What was shared to Bridge AI from another app: the tools here that take it. */}
      <SharedOnPhone pair={toStart} paired={paired} />
    </div>
  )
}

apply()
loadLang().finally(() => createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary name="Tools" full>
      <PhoneTools />
    </ErrorBoundary>
  </StrictMode>,
))
