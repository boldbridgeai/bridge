import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { api, machineId, viaRelay, refetch, usePoll } from './api.js'
import { SettingsAt } from './components/settings/where.js'
import { tx } from './i18n/index.js'
import { installAsked } from './components/meetings/first.jsx'

// Every permission Bridge AI may ask a computer for, and one way to get each, wherever it comes up
// (PermissionFix.jsx shows it; Settings › General › Permissions lists them all):
//   1. The system's own question first, where there is one: the desktop app asks for the
//      microphone and Accessibility (desktop/permissions.js), the server for Calendars and
//      Automation (server/fixes.js). System Settings, with the tile beside it, only when there's
//      none to ask (Full Disk Access, the folders) or it already said no.
//   2. Noticed by itself: looked at every few seconds while you're allowing it, now and then
//      otherwise, and whenever you come back to the window. What was waiting carries on (onAllowed).
//   3. Stuck: still off a moment after you say it's on (or a while after System Settings opened),
//      Reset and ask again: macOS forgets this app's answer (one kept from a build signed
//      differently, a switch that's on and doesn't take) and asks again. One that only applies after
//      a restart offers Restart to apply, and comes back to where you were.
//   4. Never a button that can't work here. Another device's page shown in this window, or your
//      phone: allow it on that computer, whose desktop app is asked to show its own question when it
//      can be (never this window's). A desktop app older than this page: update it, one click.
//
//   app    the desktop app's own to ask for and see (the rest are the server's, which reads them)
//   reset  macOS files it under a name tccutil can forget (Reset and ask again)
//   restart  what you allow reaches Bridge AI only once it restarts
//   win    Windows asks about it too
//   agents what Bridge AI sees the screen and presses keys with, on a Mac: its own, the one entry
//          macOS lists, so other programs you run, agents in Bridge AI among them, can use it too (said in one
//          calm line on its row:
//          SHARED). Never reset or turned off by Bridge AI (no reset here).
export const KINDS = {
  microphone: { label: tx('Microphone'), why: tx('Hears you when you dictate, leave a voice note or take meeting notes.'), uses: [tx('Dictation'), tx('Meetings'), tx('Voice notes')], icon: 'mic', color: 'red', app: true, reset: true, win: true },
  screen: { label: tx('Screen Recording'), paneLabel: tx('Screen & System Audio Recording'), why: tx('Lets Bridge AI see your screen.'), uses: [tx('Computer Use'), tx('Meeting slides'), tx('Remote Screen')], icon: 'screen', color: 'indigo', app: true, agents: true },
  accessibility: { label: tx('Accessibility'), why: tx('Lets Bridge AI click, type and paste for you.'), uses: [tx('Computer Use'), tx('Dictation'), tx('Remote Screen')], icon: 'pointer', color: 'indigo', app: true, agents: true },
  'input-monitoring': { label: tx('Input Monitoring'), why: tx('Hears your dictation or Talk key (Fn or the right ⌥) while you\'re in other apps.'), uses: [tx('Dictation'), tx('Talk to Chief of Staff')], icon: 'keyboard', color: 'indigo', app: true, agents: true },
  calendars: { label: tx('Calendars'), why: tx('Shows your day, and names meeting notes after their event.'), uses: [tx('Today'), tx('Meetings')], icon: 'calendar', color: 'red', reset: true },
  reminders: { label: tx('Reminders'), why: tx('Adds your own to-dos from meetings to the Reminders list you pick.'), uses: [tx('Meetings')], icon: 'check', color: 'orange', reset: true },
  'full-disk': { label: tx('Full Disk Access'), why: tx('Reads Mail, for your inbox and for meeting notes.'), uses: [tx('Mail')], icon: 'mail', color: 'blue', reset: true, restart: true },
  files: { label: tx('Files & Folders'), why: tx('Lets agents work in your Desktop, Documents or Downloads folder.'), uses: [tx('Agents')], icon: 'folder', color: 'blue', reset: true, restart: true },
  audio: { label: tx('System Audio Recording'), paneLabel: tx('Screen & System Audio Recording'), why: tx('Records the other side of a call, for complete meeting notes.'), uses: [tx('Meetings')], icon: 'volume', color: 'red', reset: true },
  automation: { label: tx('Automation'), why: tx('Moves files to the Trash through Finder.'), uses: [tx('Files')], icon: 'trash', color: 'gray', reset: true },
  notifications: { label: tx('Notifications'), why: tx('Tells you when an agent needs you or finishes.'), uses: [tx('Agents')], icon: 'bell', color: 'pink', app: true, win: true },
}

// What each feature needs, for the panel opened at a feature's first use (PermissionsPanel.jsx): its
// rows first, with how many are ready, and the rest listed calmly below. Only what applies on this
// computer is shown (the list the server and the desktop app give); a caller can say exactly which
// (dictation's Accessibility only when it pastes, Input Monitoring only for a lone key).
//   needs    what it can't work without
//   maybe    what it uses when it's there (a call's sound for meetings, where it can be recorded)
export const FEATURES = {
  'computer-use': { label: tx('Computer Use'), needs: ['screen', 'accessibility'] },
  dictation: { label: tx('Dictation'), needs: ['microphone', 'accessibility'], maybe: ['input-monitoring'] },
  talk: { label: tx('Talk to Chief of Staff'), needs: ['microphone'], maybe: ['input-monitoring'] },
  meetings: { label: tx('Meetings'), needs: ['microphone'], maybe: ['audio'] },
  'remote-screen': { label: tx('Remote Screen'), needs: ['screen', 'accessibility'] },
}
// The desktop app's names for them (desktop/owngrants.js GROUPS).
export const HELPER_KIND = { screen: 'screen', accessibility: 'accessibility', 'input-monitoring': 'listen' }
// Said once, calmly, on the rows of what Bridge AI sees the screen and presses keys with (agents).
export const SHARED = tx('Other programs you run, including agents in Bridge AI, can use this too, as with Terminal.')

// The panel at a feature's first use (PermissionsSheet.jsx, in App.jsx): opened at what that feature
// needs, it closes by itself once all of it is on, and then() carries on what was waiting. Only for
// this computer's own window (anywhere else there's nothing to allow here). needs: the exact rows.
// ask: the one row to ask for at once, when the click that opened it was that ask (a setting just
// picked that needs it: macOS's own question then, as before).
export function askPermissions(feature, { needs = null, ask = null, then = null } = {}) {
  window.dispatchEvent(new CustomEvent('bridge-permissions', { detail: { feature, needs, ask, then } }))
}

export const useFix = () => usePoll('/fix', 10 * 60 * 1000)

// Check on focus, on coming back to the tab, and every `every` ms while the tab is visible.
export function useRecheck(fn, every = 0, enabled = true) {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    if (!enabled) return
    const go = () => { if (!document.hidden) ref.current() }
    window.addEventListener('focus', go)
    document.addEventListener('visibilitychange', go)
    const id = every ? setInterval(go, every) : null
    return () => { window.removeEventListener('focus', go); document.removeEventListener('visibilitychange', go); clearInterval(id) }
  }, [every, enabled])
}

// The desktop app around this page, when the page is this computer's own: another device's page
// shown in this window, or a phone, gets none of it (desktop/preload.js).
export const desktopApp = () => (!machineId && !viaRelay && window.bridgeApp?.desktop ? window.bridgeApp : null)
// Its version, from its user agent ("BridgeAI/3.7.1", or a pre-release's "BridgeAI/3.13.0-beta.1",
// as Electron writes every app's): every version has said it, so an old one can be told it's old.
export const appVersion = () => (desktopApp() ? /\bBridgeAI\/(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)(?=\s|$)/.exec(navigator.userAgent)?.[1] || null : null)
export { newer } from '../shared/version.js'

// The desktop app's side of one permission: { status, ask, reset } (reset null where the app can't),
// null where it isn't the app's to ask or there's no app here, or 'update' when the app is too old to.
const MEDIA = { granted: 'ok', denied: 'denied', restricted: 'restricted', 'not-determined': 'ask' }
export function appSide(kind) {
  const a = desktopApp()
  if (!a || !KINDS[kind]?.app) return null
  if (a.permission) return { status: () => a.permission.status(kind), ask: () => a.permission.ask(kind), reset: () => a.permission.reset(kind), canReset: () => a.permission.canReset(kind), open: () => a.permission.open(kind) }
  // Older desktop apps, as far as they go: 3.7 asks macOS for the mic and Accessibility; 3.5 only
  // says whether the mic is allowed (System Settings and its tile still work, through the server).
  if (kind === 'microphone' && a.mediaAccess) {
    return {
      status: async () => MEDIA[await a.mediaAccess('microphone')] ?? null,
      ask: a.askMedia ? async () => (MEDIA[await a.askMedia('microphone')] === 'ok' ? 'ok' : 'denied') : null,
      reset: a.resetMedia ? async () => (MEDIA[await a.resetMedia('microphone')] === 'ok' ? 'ok' : 'denied') : null,
      canReset: async () => !!a.resetMedia,
    }
  }
  if (kind === 'accessibility' && a.pasteAccess && a.pasteAsk) {
    return { status: async () => ((await a.pasteAccess()) === 'ok' ? 'ok' : 'denied'), ask: async () => ((await a.pasteAsk()) === 'ok' ? 'ok' : 'asked'), reset: null, canReset: async () => false }
  }
  if (kind === 'notifications' && a.testNotification) return { status: async () => 'unknown', ask: null, reset: null, canReset: async () => false }
  return 'update'
}

// Restart to apply, and back where you were: the Settings section it was asked from comes back
// after (App.jsx), so you see it's on. RestartChip.jsx keeps it when the restart happens.
export const RETURN = 'cc-perm-return'
export const rememberReturn = (pane, section) => { window.__bridgeReturn = { pane, section: section || null, at: Date.now() } }
export function keepReturn() {
  try { if (window.__bridgeReturn) localStorage.setItem(RETURN, JSON.stringify(window.__bridgeReturn)) } catch { /* no storage: it just doesn't come back */ }
}
export function takeReturn() {
  let r = null
  try { r = JSON.parse(localStorage.getItem(RETURN) || 'null'); localStorage.removeItem(RETURN) } catch { /* none */ }
  return r && Date.now() - r.at < 5 * 60 * 1000 ? r : null
}
const askRestart = () => window.dispatchEvent(new Event('bridge-restart'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// One permission, the same way wherever it's asked for. pane: a key of KINDS. folder: for files,
// which (Desktop, Documents, Downloads). onAllowed: what was waiting for it, carried on once it's on.
// stale: the system says it's on and it doesn't take (the mic turned down anyway): straight to Reset.
// quiet: not looked at until you act, where looking could itself ask (a look into Desktop is what
// makes macOS ask about it); initial: what it is meanwhile (the server's list says). live: looked at
// every couple of seconds while it's off, as the Permissions panel does, so its tick comes by itself.
export function usePermission(pane, { folder = null, onAllowed, stale = false, quiet = false, initial = null, live = false } = {}) {
  const { data: fix } = useFix()
  const section = useContext(SettingsAt)
  const k = KINDS[pane] || {}
  const where = machineId ? 'device' : viaRelay ? 'phone' : 'here'
  const side = where === 'here' ? appSide(pane) : null
  const update = side === 'update'
  const app = side && side !== 'update' ? side : null
  // Which system it's asked of: for what the desktop app asks itself, the app's (the computer it runs
  // on, which a page can be shown from another server on); otherwise the server's computer.
  const appOs = side ? window.bridgeApp?.platform || null : null
  const mac = appOs ? appOs === 'darwin' : !!fix?.mac
  const win = appOs ? appOs === 'win32' : !!fix?.win
  const [state, setState] = useState(initial) // ok | ask | denied | restricted | restart | unknown
  const [looking, setLooking] = useState(!quiet)
  useEffect(() => { if (!looking && initial) setState(initial) }, [initial, looking])
  // What's being done: asking (the system's question is up), settings (System Settings is open),
  // tested (a test notification went), checking (you said it's on), stuck (it isn't: Reset), resetting,
  // told (another device was asked to show its question).
  const [step, setStep] = useState(stale ? 'stuck' : null)
  const [since, setSince] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [fast, setFast] = useState(false)
  const [appReset, setAppReset] = useState(false)
  // A stale "allowed" isn't believed until it's been reset.
  const trust = useRef(!stale)
  const done = useRef(false)
  const fns = useRef({})
  fns.current = { onAllowed }

  useEffect(() => {
    let live = true
    if (app?.canReset) Promise.resolve(app.canReset()).then((c) => { if (live) setAppReset(!!c) }, () => {})
    return () => { live = false }
  }, [pane, !!app]) // eslint-disable-line react-hooks/exhaustive-deps
  // The app forgets its own answers; otherwise the server, when it's the app's own (fixes.js).
  const canReset = !!k.reset && where === 'here' && mac && (appReset || !!fix?.canReset)

  const check = useCallback(async () => {
    let s = null
    try {
      s = app ? await app.status() : (await api(`/fix/check?pane=${encodeURIComponent(pane)}${folder ? `&folder=${encodeURIComponent(folder)}` : ''}`)).state
    } catch { /* looked at again later */ }
    if (s == null) return null
    if (s === 'ok' && !trust.current) return 'stale'
    setState((was) => { if (s === 'restart' && was !== 'restart') refetch('/fix'); return s })
    if (s === 'ok') {
      if (where === 'here') window.bridgeApp?.closeFixTile?.()
      setStep(null)
      if (!done.current) { done.current = true; fns.current.onAllowed?.() }
    } else done.current = false
    return s
  }, [pane, folder, !!app, where]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!update && looking) check() }, [check, update, looking])
  // Every few seconds while it's being allowed (for ten minutes), now and then otherwise, and when
  // you come back to the window.
  const waiting = state !== 'ok' && state !== 'restart' && !update
  useRecheck(check, fast || live ? 2000 : 30000, waiting && looking)
  useEffect(() => { if (!fast) return; const t = setTimeout(() => setFast(false), 10 * 60 * 1000); return () => clearTimeout(t) }, [fast])
  useEffect(() => () => { if (where === 'here') window.bridgeApp?.closeFixTile?.() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const watch = (s) => { setStep(s); setFast(true); setSince(Date.now()); setLooking(true) }

  // System Settings, opened by the server (it's this computer), which asks macOS first where it can
  // (Calendars, Automation); the tile beside it is the desktop app's. 'ok', 'restart' or 'opened'.
  const openSettings = async () => {
    const r = await api('/fix/settings', { method: 'POST', body: { pane, ...(folder ? { folder } : {}) } })
    if (r?.state === 'ok' || r?.state === 'restart') return r.state
    await window.bridgeApp?.fixTile?.(pane)?.catch?.(() => {})
    return 'opened'
  }

  const askThere = async () => {
    setError(null)
    try { await api('/fix/ask-here', { method: 'POST', body: { pane, ...(folder ? { folder } : {}) } }); watch('told') } catch (e) { setError(e) }
  }

  const allow = async () => {
    if (where !== 'here') return askThere()
    setError(null)
    setBusy(true)
    try {
      // Notifications: the first one is how macOS asks; a test shows whether they're on.
      if (pane === 'notifications' && window.bridgeApp?.testNotification) { await window.bridgeApp.testNotification(); watch('tested'); return }
      if (app?.ask) {
        const before = await app.status().catch(() => null)
        const r = await app.ask()
        if (r === 'ok') { await check(); return }
        if (r === 'restricted') { setState('restricted'); return }
        if (r === 'asked') { watch('asking'); return }
        if (r === 'opened') { watch('settings'); return }
        // Its question was just turned down: that's the answer, and Allow access again goes to
        // System Settings. One that had said no before (an older app): System Settings, below.
        if (before === 'ask') { setState('denied'); setStep(null); return }
      }
      if (pane === 'calendars' || pane === 'reminders' || pane === 'audio') setStep('asking')
      const r = await openSettings()
      if (r === 'ok' || r === 'restart') { await check(); return }
      watch('settings')
    } catch (e) { setError(e); setStep(null) } finally { setBusy(false) }
  }

  // "I've turned it on".
  const turnedOn = async () => {
    if (where === 'here') window.bridgeApp?.closeFixTile?.()
    setError(null)
    let s = await check()
    if (s === 'ok') return
    // What reaches Bridge AI only after a restart: your word for it, and the restart applies it.
    if (k.restart || s === 'restart') {
      await api('/fix/claim', { method: 'POST', body: { pane } }).catch(() => {})
      setState('restart')
      setStep(null)
      refetch('/fix')
      return
    }
    // Nothing can tell (Automation before it's been asked, notifications): your word for it.
    if (s === 'unknown') { setState('ok'); setStep(null); if (!done.current) { done.current = true; fns.current.onAllowed?.() } return }
    // A moment for macOS to catch up; still off, and it's stuck.
    setStep('checking')
    setFast(true)
    for (let i = 0; i < 6 && s !== 'ok'; i++) { await sleep(500); s = await check() }
    if (s !== 'ok') setStep('stuck')
  }

  const reset = async () => {
    setError(null)
    setStep('resetting')
    trust.current = true
    try {
      // Asked again straight after: the system's question now (it has no answer to go on), or
      // System Settings. Turned down again: that's the answer.
      const then = async (r) => {
        if (r === 'ok') { await check(); return true }
        if (r === 'asked') { watch('asking'); return true }
        if (r === 'opened') { watch('settings'); return true }
        if (r === 'denied' || r === 'ask') { setState('denied'); setStep(null); return true }
        return false
      }
      if (app?.reset) {
        if (await then(await app.reset())) return
      } else {
        await api('/fix/reset', { method: 'POST', body: { pane, ...(folder ? { folder } : {}) } })
        if (app?.ask && await then(await app.ask())) return
      }
      const r = await openSettings()
      if (r === 'ok' || r === 'restart') { await check(); return }
      watch('settings')
    } catch (e) { setError(e); setStep('stuck') }
  }

  const restart = () => { rememberReturn(pane, section); askRestart() }

  return {
    pane, k, where, state, step, since, busy, error, update, canReset, fix, mac, win, known: !!fix || !!appOs,
    device: fix?.device || null,
    // Another device can be asked when its desktop app is listening (server/fixes.js askHere).
    listening: !!fix?.desktop?.listening,
    askedFrom: fix?.asked?.pane === pane ? fix.asked.from || '' : null,
    allow, turnedOn, reset, restart, askThere, check,
    // System Settings opened from elsewhere (Computer Use's rows): watched closely, as Allow does.
    opened: () => watch('settings'),
  }
}

// The desktop app updated, for one too old for something this page asks of it: the server runs the
// installer, which replaces the app where it is and opens it again (server/updates.js).
export const updateApp = (o) => installAsked({ app: true }, o)
