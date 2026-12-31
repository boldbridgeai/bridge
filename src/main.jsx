// First: what the page that opened this one passed it, before anything reads what's saved; and
// what's sent to this window before it listens, kept until it does (windowEvents.js).
import './passed.js'
import { started } from './windowEvents.js'
import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import Solo from './components/Solo.jsx'
import { Badge } from './components/remote/Here.jsx'
import NotLetIn from './components/remote/NotLetIn.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import './styles.css'
import { apply, freshDesktop } from './appearance.js'
import { loadLang } from './i18n/index.js'
import { registerServiceWorker, reportPresence, heedApp } from './pwa.js'
import { countActiveTime, keepMyTime } from './activeTime.js'
import { answerBusy } from './busy.js'
import { resume as resumeSending } from './sendbox.js'
import { watchScrolling } from './scrolling.js'
import { steadyClicks } from './steadyclick.js'

apply()
// A scroll bar's thumb while you scroll that area from the keys too, not only while you're over it.
watchScrolling()
// A click lands on what was pressed, though the page moved it meanwhile.
steadyClicks()
// ?window=<pane>: one agent in a window of its own. ?float=1: the desktop app's floating card.
// ?dictate=1: its dictation window (dictation/Hud.jsx). ?anywhere=1: Ask From Any App's window over other
// apps (ask/Ask.jsx). ?card=1: the one card under the menu bar's icon (card/window.jsx). ?talkcard=1: Talk's
// small card over other apps (voice/MiniTalk.jsx). ?remote=capture and ?remote=badge: Remote
// Screen and Preview's window that takes the screen (never shown) and its badge, while this screen is
// seen from another of your devices; ?remote=companion: an agent's companion over each display while
// it has this screen (remote/Companion.jsx); ?remote=view&machine=<id>&name=<name>: another computer's
// screen in a window of its own (desktop/remote.js). ?shot=bar: Screenshot Studio's bar over
// everything while it captures a scrolling page (desktop/screenshot.js).
const solo = new URLSearchParams(location.search).get('window')
const float = new URLSearchParams(location.search).get('float') === '1'
const hud = new URLSearchParams(location.search).get('dictate') === '1'
const ask = new URLSearchParams(location.search).get('anywhere') === '1'
const card = new URLSearchParams(location.search).get('card') === '1'
const talkcard = new URLSearchParams(location.search).get('talkcard') === '1'
const remoteWin = /^(capture|badge|view|companion)$/.exec(new URLSearchParams(location.search).get('remote') || '')?.[1] || null
const shotBar = new URLSearchParams(location.search).get('shot') === 'bar'
const viewOf = () => { const q = new URLSearchParams(location.search); return { machine: q.get('machine') || null, name: q.get('name') || '' } }
if (float) document.documentElement.classList.add('is-float')
if (hud) document.documentElement.classList.add('is-hud')
if (ask) document.documentElement.classList.add('is-ask')
if (card) document.documentElement.classList.add('is-card')
if (talkcard) document.documentElement.classList.add('is-talkcard')
// The app's own window, not one of the small ones over other apps or for the screen.
const own = !float && !hud && !ask && !card && !talkcard && !remoteWin && !shotBar
registerServiceWorker()
if (own) { reportPresence(); heedApp(); countActiveTime(); keepMyTime() }
// The Mac's desktop picture as the wallpaper: looked at again, once, a moment after the window opens.
if (own) setTimeout(freshDesktop, 4000)
// Messages the last page left on their way to an agent go now (sendbox.js).
if (own) resumeSending()
// Every window of the desktop app says what an update would lose in it (busy.js).
answerBusy()

// A crash on cue, for the tests of the crash screen: a saved value no version of the app writes.
// "brief": only in the window's first 2.5 seconds, as when its server is still starting.
function TestCrash() {
  let v = null
  try { v = localStorage.getItem('cc-test-crash') } catch { /* no storage */ }
  if (v && !(v === 'brief' && performance.now() > 2500)) throw new Error('A crash made by a test')
  return null
}

// Desktop overlay and secondary windows load on demand so the main window and phones never fetch them.
const subLoader = remoteWin === 'capture' ? () => import('./components/remote/Capture.jsx')
  : remoteWin === 'companion' ? () => import('./components/remote/Companion.jsx')
  : remoteWin === 'view' ? () => import('./components/remote/ScreenView.jsx')
  : float ? () => import('./components/meetings/FloatCard.jsx')
  : hud ? () => import('./dictation/Hud.jsx')
  : ask ? () => import('./ask/Ask.jsx')
  : card ? () => import('./card/window.jsx')
  : talkcard ? () => import('./voice/MiniTalk.jsx')
  : shotBar ? () => import('./components/tools/ShotBar.jsx')
  : null

// After everything else, so its effect runs once all of theirs have: the window is drawn, and
// listening, so what was sent to it meanwhile goes now (windowEvents.js).
function Drawn() {
  useEffect(started, [])
  return null
}

// Drawn once its language's words are in (Settings › Appearance › Language).
Promise.all([loadLang().catch(() => {}), subLoader ? subLoader().then((m) => m.default) : null]).then(([, Sub]) => createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary name="Bridge AI" full={own}>
      <TestCrash />
      {/* A device the computer it shows hasn't let in: one card for the whole window (NotLetIn.jsx). */}
      <NotLetIn>
        {remoteWin === 'capture' || remoteWin === 'companion' ? <Sub /> : remoteWin === 'badge' ? <Badge /> : remoteWin === 'view' ? <Sub {...viewOf()} windowed onClose={() => window.close()} /> : float ? <Sub /> : hud ? <Sub /> : ask ? <Sub /> : card || talkcard ? <Sub /> : shotBar ? <Sub /> : solo ? <Solo paneId={solo} /> : <App />}
      </NotLetIn>
    </ErrorBoundary>
    <Drawn />
  </StrictMode>,
))
