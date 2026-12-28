// One agent in a window of its own (the ⧉ button in an agent's header), or one of Studio's files
// (the ⧉ in its header). The main window shows that it's out here; "Bring back" closes this window
// and opens it there again (windows.js).
// Also an agent on another of your devices, in a tab of a window on this one (embedded): there
// it's not a window, so it says nothing to the others and has nothing to close.
import { SettleHost } from '../settled.jsx'
import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import Console, { carryAgentView } from './Console.jsx'
import { carryDraft } from './Composer.jsx'
import ErrorBoundary from './ErrorBoundary.jsx'
import Icon from './Icon.jsx'
import SignInHost from './SignInSheet.jsx'
import { useFleet, usePoll, machineId, embedded } from '../api.js'
import { StudioPage } from '../lazy.jsx'
import { CHANNEL, STUDIO, openWindow, studioId, studioOf, tell } from './windows.js'
import { flushPlaces } from './studio/place.js'
import Dictation from '../dictation/Dictation.jsx'
import { t } from '../i18n/index.js'
import { agentName } from '../agentTitle.js'

// What the agent is called, as in its header (without Claude's spinner glyph).
// A chief of staff's thread other than Main goes by its topic.
export const nameOf = (a) => (a.chief ? (a.thread && !a.thread.main ? `Chief of Staff · ${a.title}` : 'Chief of Staff') : String(agentName(a)).replace(/^[^\p{L}\p{N}]+/u, '') || t('Agent'))

// The agent an id is now, for words said to it (dictation/controller.js): { id, name }, following it to
// the pane it went on in after a restart. null: closed, or a terminal, with no message box to wait in.
// (The agents not known just now: the id as it is.)
export function agentIn(fleet, id) {
  if (!id) return null
  if (!fleet?.agents) return { id, name: null }
  const seen = new Set()
  let at = id, a = null
  while (!(a = fleet.agents.find((x) => x.paneId === at)) && fleet.replaced?.[at] && !seen.has(at)) { seen.add(at); at = fleet.replaced[at] }
  return a && !a.shellTab && !a.shell ? { id: at, name: nameOf(a) } : null
}

export const popOut = (agent) => openWindow(agent.paneId, nameOf(agent))

export default function Solo({ paneId }) {
  useToMain()
  return paneId.startsWith(STUDIO) && StudioPage ? <SoloFile id={paneId} /> : <SoloAgent paneId={paneId} />
}

// What only the main window has (Settings, another file's or agent's tab), asked for in this one:
// it's told, and comes to the front.
const TO_MAIN = { 'bridge-open-settings': 'settings', 'bridge-open-studio': 'studio' }
function useToMain() {
  useEffect(() => {
    if (embedded) return undefined
    const on = (e) => { tell({ type: 'show', what: TO_MAIN[e.type], detail: e.detail || {} }); window.bridgeApp?.focusMain?.() }
    for (const k of Object.keys(TO_MAIN)) window.addEventListener(k, on)
    return () => { for (const k of Object.keys(TO_MAIN)) window.removeEventListener(k, on) }
  }, [])
}

// One of Studio's files. Brought back or closed, what's unsaved in it is saved first (leaving,
// Studio.jsx); if it can't be, the window stays, saying why.
function SoloFile({ id: first }) {
  const [id, setId] = useState(first)
  const leaving = useRef(null) // () => whether everything in it is saved
  const f = studioOf(id)
  const safe = useCallback(async () => { flushPlaces(); return leaving.current ? leaving.current() : true }, [])
  useEffect(() => {
    if (embedded) return undefined
    const ch = new BroadcastChannel(CHANNEL)
    const hello = () => ch.postMessage({ type: 'open', paneId: id })
    ch.onmessage = async (e) => {
      const { type, paneId } = e.data || {}
      if (type === 'ping') hello()
      if (paneId !== id) return
      if (type === 'focus') window.focus()
      if (type === 'close') { hello(); if (await safe()) window.close(); else window.focus() }
    }
    hello()
    const bye = () => { flushPlaces(); ch.postMessage({ type: 'closed', paneId: id }) }
    window.addEventListener('pagehide', bye)
    return () => { bye(); window.removeEventListener('pagehide', bye); ch.close() }
  }, [id, safe])
  const name = f.path.split('/').pop()
  useEffect(() => { document.title = `${name} · Bridge AI` }, [name])
  const back = async () => {
    if (!(await safe())) return
    tell({ type: 'back', paneId: id })
    window.bridgeApp?.focusMain?.()
    setTimeout(() => window.close(), 50)
  }
  // Moved, it's shown where it went, in this window; another file (a signed copy) in one of its own.
  const open = (to, o) => {
    const next = studioId(to)
    if (!o?.replace) { openWindow(next, to.path.split('/').pop()); return }
    setId(next)
    try { const u = new URL(window.location.href); u.searchParams.set('window', next); window.history.replaceState(null, '', u.toString()) } catch { /* its address stays */ }
  }
  return (
    <div className="solo">
      <SettleHost />
      <ErrorBoundary name="This view" resetKey={id}>
        <section className="pane view-pane" data-area="studio">
          <Suspense fallback={null}><StudioPage key={id} {...f} onOpen={open} own={{ back: embedded ? null : back, leaving }} /></Suspense>
        </section>
      </ErrorBoundary>
    </div>
  )
}

function SoloAgent({ paneId: initialPaneId }) {
  const [paneId, setPaneId] = useState(initialPaneId)
  useEffect(() => { setPaneId(initialPaneId) }, [initialPaneId])
  const { fleet } = useFleet()
  // The herdr session it was opened in: another session's pane with the same id is another agent.
  const home = useRef(undefined)
  if (fleet && !fleet.down && home.current === undefined) home.current = fleet.session || ''
  const away = !!fleet && home.current !== undefined && (fleet.session || '') !== home.current
  const agent = away ? null : fleet?.agents?.find((a) => a.paneId === paneId)
  const conf = usePoll('/config', 10 * 60 * 1000).data

  // Follow in-place restarts (model switch, account switch, move folder) inside this popped-out window.
  useEffect(() => {
    const swap = (next) => {
      if (!next || next === paneId) return
      carryDraft(paneId, next)
      carryAgentView(paneId, next)
      setPaneId(next)
      if (!embedded) {
        try {
          const u = new URL(window.location.href)
          if (u.searchParams.has('window')) { u.searchParams.set('window', next); window.history.replaceState(null, '', u.toString()) }
        } catch { /* non-standard url */ }
      }
    }
    const rep = fleet?.replaced
    if (rep && !away && !fleet?.agents?.some((a) => a.paneId === paneId)) {
      let cur = paneId
      const seen = new Set([cur])
      while (rep[cur] && !seen.has(rep[cur])) { cur = rep[cur]; seen.add(cur) }
      if (cur !== paneId && fleet?.agents?.some((a) => a.paneId === cur)) swap(cur)
    }
    const on = (e) => { if (e.detail?.replace === paneId && e.detail?.paneId) swap(e.detail.paneId) }
    window.addEventListener('bridge-open-agent', on)
    return () => window.removeEventListener('bridge-open-agent', on)
  }, [fleet, paneId, away])

  useEffect(() => {
    if (embedded) return
    const ch = new BroadcastChannel(CHANNEL)
    const hello = () => ch.postMessage({ type: 'open', paneId })
    ch.onmessage = (e) => {
      if (e.data?.type === 'ping') hello()
      if (e.data?.type === 'focus' && e.data.paneId === paneId) window.focus()
      if (e.data?.type === 'close' && e.data.paneId === paneId) window.close() // brought back from the main window
    }
    hello()
    const bye = () => ch.postMessage({ type: 'closed', paneId })
    window.addEventListener('pagehide', bye)
    return () => { bye(); window.removeEventListener('pagehide', bye); ch.close() }
  }, [paneId])
  useEffect(() => { if (agent) document.title = `${nameOf(agent)} · Bridge AI` }, [agent?.title, agent?.tab]) // eslint-disable-line react-hooks/exhaustive-deps

  const bringBack = () => {
    tell({ type: 'back', paneId })
    window.bridgeApp?.focusMain?.()
    setTimeout(() => window.close(), 50)
  }
  const back = (
    <button className="btn small" onClick={bringBack} title={t('Close this window and show the agent in Bridge AI again')}>
      <Icon name="popout" size={13} /> {t('Bring back')}
    </button>
  )

  return (
    <div className="solo">
      <SettleHost />
      <SignInHost solo />
      <Dictation conf={conf?.dictation} onScreen={() => paneId} agentAt={(id) => agentIn(fleet, id)} looking={agent && !embedded ? { machine: machineId, pane: paneId, name: nameOf(agent) } : null} />
      {!fleet ? <div className="pad"><div className="skeleton-rows"><div /><div /></div></div>
        : agent
          ? <ErrorBoundary name="This agent's view" resetKey={agent.paneId}><Console agent={agent} variant="focus" extraActions={embedded ? null : back} queued={fleet.queue?.[paneId] || []} delivered={fleet.delivered?.[paneId] || []} /></ErrorBoundary>
          : (
            <div className="viewer-empty">
              <Icon name="x" size={22} />
              <p>{away ? t('This agent is in the herdr session {name}. Switch back to it to see it here.', { name: home.current }) : t("This agent isn't running any more.")}</p>
              {!embedded && <button className="btn small" onClick={() => window.close()}>{t('Close this window')}</button>}
            </div>
          )}
    </div>
  )
}
