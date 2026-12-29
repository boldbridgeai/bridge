import { useEffect, useRef, useState, useCallback } from 'react'
import { locale, t } from './i18n/index.js'
import { consentAsked, settleConsent } from './aiconsent.js'
import { codeAsked, codeHeaders, settleCode } from './terminalcode.js'
import { apply as applyList, applyObj } from '../shared/listdelta.js'
import { watchPulse } from './pulse.js'
import { askAgainNow } from './lazyRetry.js'
import { plainError, isCause } from '../shared/failures.js'

// Opened on a phone through your own relay (relay/): the app runs inside the relay's page, which
// carries its requests to your computer over an end-to-end encrypted link.
const relayPage = (() => { try { return window.parent !== window ? window.parent.bridgeRelay || null : null } catch { return null } })()
export const viaRelay = !!relayPage
// In a tab of another Bridge AI window (an agent on another of your devices, shown there).
export const embedded = (() => { try { return window.self !== window.top && !relayPage } catch { return true } })()
// The computers this phone has ({ list, open, add, forget, subscribe, waiting, sync, unskip }): in the
// iPhone or Android app, every one it's paired with; in a phone's browser, once the relay page reaches
// more than one computer (your other computers, each through its own relay), so it's asked each time.
// null otherwise.
export const phoneComputers = () => { try { return relayPage?.computers || null } catch { return null } }
// ...and the relay page told your devices changed on the computer it shows, so one linked now comes to
// the phone (through its own relay), and one unlinked goes, at once (none from before: it looks later).
export const phoneDevicesChanged = () => { try { relayPage?.devicesChanged?.() } catch { /* not ours */ } }
// ...and the app's own screens, from inside a computer's page: its start screen (pair or open a
// computer) and its Cloud agents. The relay page offers them when it can (bridgeRelay.start and
// .openCloud); until then, the same as its own screens do: the pairing screen's list of computers
// (computers.add), and asking the app for Cloud agents (the iPhone app hears the relay page, the
// frame above this one; Android's bridge is in every frame), when the app has them. null in a
// browser, which has neither (a relay page from before says it's in an app by its computers alone).
export const phoneApp = (() => {
  const relayComputers = phoneComputers()
  if (!relayComputers || relayPage.app === false) return null
  let native = null
  try { native = window.parent.bridgeNative?.post ? window.parent.bridgeNative : null } catch { /* not ours */ }
  const android = typeof window.bridgeAndroid?.openBundled === 'function' ? window.bridgeAndroid : null
  let bundled = []
  try { bundled = native?.bundled || JSON.parse(android?.bundled?.() || '[]') } catch { /* none */ }
  const cloud = typeof relayPage.openCloud === 'function' ? () => relayPage.openCloud()
    : !bundled.includes('cloud') ? null : native ? () => native.post({ type: 'open', name: 'cloud' }) : android ? () => android.openBundled('cloud') : null
  return { start: typeof relayPage.start === 'function' ? () => relayPage.start() : () => relayComputers.add(), cloud }
})()
// ...which shows the agents at work on an Android phone's lock screen (older relay pages can't). Not an
// iPhone's: its card can't be kept current once the app is closed, and the Mac it's paired with shows it
// in its menu bar too, beside Bridge AI's own icon (mobile/LOCK-SCREEN-CARD.md).
const iphone = (() => { try { return window.parent !== window && window.parent.bridgeNative?.post ? window.parent.bridgeNative : null } catch { return null } })()
export const relayActivity = iphone ? null : relayPage?.activity || null
// One an earlier version left up on an iPhone goes as Bridge AI opens there. (The app takes down every
// card that isn't the named computer's, and puts up none for a state that's over: no computer has no name.)
const noCard = { type: 'activity', state: { computer: '', working: 0, blocked: 0, finished: 0, agents: [], ended: true } }
export const clearLockCard = () => { try { iphone?.post(noCard) } catch { /* an app from before the card */ } }
// ...and the app's own QR code scanner ({ pair, link }: src/scan.js; none in a browser, or an older app).
export const relayScan = relayPage?.scan || null
// What the phone sent while your computer was offline, and how each is doing ({ list, subscribe, dismiss }).
export const relayOutbox = relayPage?.outbox || null
export function useOutbox(paneId) {
  const [items, setItems] = useState(() => relayOutbox?.list(paneId) || [])
  useEffect(() => relayOutbox?.subscribe(() => setItems(relayOutbox.list(paneId))), [paneId])
  return items
}

// The phone apps' Cloud agents (src/cloud, `vite build --mode cloud`): this UI for cloud agents
// alone, on the phone with no computer, so everything else is left out.
export const cloudOnly = import.meta.env.MODE === 'cloud'
// Where that keeps keys, in its own words.
export const keyStore = /Android/i.test(navigator.userAgent) ? "Android's Keystore" : /iPhone|iPad|Macintosh/i.test(navigator.userAgent) ? "this iPhone's Keychain" : "the phone's secure storage"

// Another of your devices, shown through this one (server/machines.js): its own Bridge AI, at
// /m/<id>/ here, so everything it asks for goes to /m/<id>/api/... and on to that device.
// The demo is a static site, so there it's ?m=<id> instead (src/demo).
const onMachine = /^\/m\/([A-Za-z0-9_-]{1,20})\//.exec(location.pathname) || (import.meta.env.MODE === 'demo' ? /[?&]m=([A-Za-z0-9_-]{1,20})(?:&|$)/.exec(location.search) : null)
export const machineId = onMachine ? onMachine[1] : null
export const BASE = onMachine ? `/m/${onMachine[1]}` : ''
// An address on the device shown: apiUrl('/files?x') is /api/files?x, or /m/<id>/api/files?x.
export const apiUrl = (p) => `${BASE}/api${p}`
// A page of one of your devices, by this computer's id for it (null: this computer), at rest ("/",
// "/?window=…"). Asked for here, this computer's server sends another device's to a port of its own
// while this page is on this computer (the desktop app, or a browser here), so to the browser it's
// another site with nothing of this page's, and back again (server/machinepages.js); through a phone,
// Tailscale or another name for this computer it's at /m/<id>/ here as before. apart: so what it
// needs of this page is passed to it (passed.js).
export const apart = import.meta.env.MODE !== 'demo' && !viaRelay
export const machineUrl = (id, rest = '/') => `${id ? `/m/${id}` : ''}${rest}`
// Bridge AI on the computer it runs on (the desktop app, or a browser there), not a phone, and
// not another device shown through this one: Finder, file paths and the mic are this computer's.
export const onThisComputer = () => !machineId && !viaRelay && (!!window.bridgeApp?.desktop || ['127.0.0.1', 'localhost'].includes(location.hostname))

// A WebSocket to this server (the live terminal), through the relay's link when there is one.
export const openSocket = (path) => openSocketAt(BASE, path)
// ...or on one of your devices by where its pages are here (/m/<id>, or '' for this one).
export const openSocketAt = (base, path) => (relayPage ? new relayPage.WebSocket(`${base}${path}`) : new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${base}${path}`))

export const api = (path, opts) => call(apiUrl(path), opts)
// The same on one of your devices by this computer's id for it (null: this one), through /m/<id>/
// as a window showing it does: the dictation window, sending to an agent you looked at there.
export const apiOn = (machine, path, opts) => call(`${machine ? `/m/${machine}` : ''}/api${path}`, opts)
// What a page asks for in the background (an update, crash reports, what's set up, the lists a
// menu or a dialog needs): asked at a low priority, so where requests wait their turn (a window
// switched to another computer: six at a time, each a trip through its relay) what's on screen is
// asked first. Where nothing waits, it changes nothing. There, in the page's first moments, they
// wait until what's on screen has been asked for.
const LATER = /\/api\/(updates|crashes|insights|ideas|routines|previews|chat\/models|setup\/plan|fix|presence|agent-kinds)(\/|\?|$)/
// (At most once a minute: where loading again can't show that page, the hot-reloading UI of
// `npm start -- dev`, the calls just fail.)
const signedOut = () => {
  try { if (Date.now() - Number(sessionStorage.getItem('cc-signed-out') || 0) < 60_000) return; sessionStorage.setItem('cc-signed-out', String(Date.now())) } catch { return }
  location.reload()
}
// This device isn't let in by the computer this window shows, or the one it comes through (Which
// Devices May Connect there, server/letin.js): heard once, from that computer's answer ({ computer,
// through }) and where it came from, for the card over the whole window (remote/NotLetIn.jsx). Only
// from this window's own computer: one another of yours turns away (a copy, Needs You there) says
// so where it's tried.
let shut = null
const shutSubs = new Set()
export const notLetIn = { get: () => shut, subscribe: (fn) => { shutSubs.add(fn); return () => shutSubs.delete(fn) } }
function shutOut(url, data) {
  const at = url.startsWith(`${BASE}/api/`) ? BASE : url.startsWith('/api/') ? '' : null
  if (shut || at == null || data?.code !== 'notLetIn') return
  shut = { computer: String(data.computer || ''), through: data.through ? String(data.through) : null, update: typeof data.update === 'string' ? data.update : null, at }
  for (const f of shutSubs) f(shut)
}

// What only you can do, turned down here for being asked in a browser tab, or a save there that waits
// for you to keep it: OpenInApp.jsx offers to open it in the app, where that's what this page is.
export function saidElsewhere(url, status, data) {
  const waits = status < 400 && typeof data?.waits === 'string' ? data.waits : null
  if (waits || (status === 403 && ['person', 'window'].includes(data?.code))) window.dispatchEvent(new CustomEvent('bridge-in-app', { detail: { url, waits } }))
}

const SETTLE = 1500
// An answer's JSON, {} for one with none (empty, or not JSON). One whose body didn't come whole (the
// link to the computer dropped while it came: a phone's link through the relay) fails, as the request
// would have with no answer at all: taken as {}, a view got that where its list should be, and broke.
// (Safari's, for one that isn't JSON, is a SyntaxError by its name only.)
const jsonOf = (res) => res.json().catch((e) => { if (e instanceof SyntaxError || e?.name === 'SyntaxError') return {}; throw e })
// A request that failed, said in words (shared/failures.js): the server's answer as it said it (in
// words already, from a server as new as this page), else what it means; a request that got no
// answer, that Bridge AI isn't answering (on this computer, or the one this page shows). failure: what
// failed, when the server said (its cause, for Report this). A stop asked for (AbortError) stays as it is.
const whereOf = (url) => (url.startsWith('/m/') || viaRelay ? 'computer' : 'server')
export const failedAnswer = (url, res, data) => Object.assign(new Error(plainError(data.error || '', { status: res.status, where: whereOf(url) })), { status: res.status, data }, data.code ? { code: data.code } : {}, isCause(data.cause) ? { failure: data.cause } : {})
export const noAnswer = (url, e) => (e?.name === 'AbortError' ? e : Object.assign(new Error(plainError(e, { where: whereOf(url) })), { noAnswer: true, said: e?.message }))
async function call(url, { asked = [], ...opts } = {}) {
  const later = LATER.test(url)
  if (later && machineId && apart && performance.now() < SETTLE) await new Promise((r) => setTimeout(r, SETTLE - performance.now()))
  const res = await fetch(url, {
    ...(later ? { priority: 'low' } : {}),
    ...opts,
    headers: { 'Content-Type': 'application/json', ...codeHeaders(url), ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }).catch((e) => { throw noAnswer(url, e) })
  const data = await jsonOf(res).catch((e) => { throw noAnswer(url, e) })
  // This browser isn't let in any more (its cookie was cleared, or Bridge AI's key changed): loaded
  // again, once, the server says how to get back in (server/apiauth.js).
  if (res.status === 401 && data.code === 'apiKey') signedOut()
  if (res.status === 403) shutOut(url, data)
  saidElsewhere(url, res.status, data)
  // From a phone, what this sends would go on to an AI provider you haven't allowed yet: the line
  // asks (aiconsent.js). Allow tells the computer it showed and sends this again (once for each
  // provider it goes to); Not Now sends nothing and throws, saying so (code 'consentDeclined').
  if (consentAsked(res.status, data, asked)) {
    await settleConsent(url, data)
    return call(url, { ...opts, asked: [...asked, data.consent.provider.id] })
  }
  // Bridge AI running with no app here: the code it shows in its terminal, then this again.
  if (codeAsked(res.status, data, asked)) {
    await settleCode(data)
    return call(url, { ...opts, asked: [...asked, 'terminalCode'] })
  }
  // code: set when the app can offer a fix (EPERM, noBrew, calendarAccess...). status: there was an
  // answer (a failed fetch has none). data: all of it (what came with it: the account's devices...).
  if (!res.ok) throw failedAnswer(url, res, data)
  return data
}

// The device this page comes from, whichever one it shows: its list of your devices says where
// each one is (/m/<id>/ here).
export async function hostApi(path, { asked = [], ...opts } = {}) {
  const res = await fetch(`/api${path}`, { ...opts, headers: { 'Content-Type': 'application/json', ...codeHeaders(`/api${path}`), ...(opts.headers || {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined }).catch((e) => { throw noAnswer('/api', e) })
  const data = await jsonOf(res).catch((e) => { throw noAnswer('/api', e) })
  if (consentAsked(res.status, data, asked)) {
    await settleConsent(`/api${path}`, data)
    return hostApi(path, { ...opts, asked: [...asked, data.consent.provider.id] })
  }
  if (codeAsked(res.status, data, asked)) {
    await settleCode(data)
    return hostApi(path, { ...opts, asked: [...asked, 'terminalCode'] })
  }
  if (res.status === 403) shutOut(`/api${path}`, data)
  if (!res.ok) throw Object.assign(failedAnswer('/api', res, data), { code: typeof data.code === 'string' ? data.code : undefined })
  return data
}

// Tell every poller that settings changed (location, name, default agent…), so cards that
// depend on them refetch now instead of at their next interval.
export const settingsChanged = () => window.dispatchEvent(new Event('bridge-settings'))
// The same for one endpoint (after an account switch, every view of /quota).
export const refetch = (path) => window.dispatchEvent(new CustomEvent('bridge-refetch', { detail: path }))

// Poll an endpoint while the tab is visible. Returns { data, error, loading, stale, refresh }.
// stale: data is a path's it no longer shows (the last range's, until the new one's comes).
// After an error it retries within a minute, whatever the interval.
// Polled GETs are shared across the app: components asking for the same path at the same time
// share one request, and a view that mounts again starts from the last answer (then refreshes)
// instead of an empty state.
// A path said to have changed (bridge-settings, refetch) takes neither an answer kept from before
// nor one asked for before and still on its way: that answer is from before the change (Enter Key
// changed on another device, its look at /config already on its way, kept the old setting for the
// 10 minutes until the next). Each request and change is numbered in one count; a change's number
// is the event's, so every view hearing it shares the one request made after it.
let count = 0
const changed = new Map() // path -> the number of its last change
const eventNumbers = new WeakMap() // event -> its number
const changedNow = (path, e) => {
  if (!eventNumbers.has(e)) eventNumbers.set(e, ++count)
  changed.set(path, Math.max(changed.get(path) || 0, eventNumbers.get(e)))
}
const lastData = new Map() // path -> { data, at, n }
const inflight = new Map() // path -> { p, n, at, letGo }
// A look that's had no answer in this long isn't joined by the next (it's asked again), and is given
// up a while after: with neither, one answer lost on the way left every view of that path as it was
// until a reload.
const JOIN_MS = 20_000
const GIVE_UP_MS = 120_000
// A stream found quiet (pulse.js): the looks still waiting went the same way, and a browser has six
// connections to a computer, so left waiting they'd keep the new streams from opening. They're let go,
// and asked again.
const linkGone = () => { for (const x of inflight.values()) if (Date.now() - x.at > 1000) x.letGo() }
async function lookAt(path, x) {
  for (let again = false; ; again = true) {
    const c = new AbortController()
    let gone = false
    x.letGo = () => { gone = true; c.abort() }
    const late = setTimeout(() => c.abort(new DOMException('No answer', 'TimeoutError')), GIVE_UP_MS)
    try { return await api(path, { signal: c.signal }) } catch (e) { if (!gone || again) throw e } finally { clearTimeout(late) }
  }
}
function sharedGet(path, force) {
  const since = changed.get(path) || 0
  const hit = lastData.get(path)
  if (!force && hit && Date.now() - hit.at < 1500 && hit.n > since) return Promise.resolve(hit.data)
  const going = inflight.get(path)
  if (!force && going && going.n > since && Date.now() - going.at < JOIN_MS) return going.p
  const n = ++count
  const x = { n, at: Date.now(), letGo: () => {} }
  const p = x.p = lookAt(path, x).then((data) => { if (!(lastData.get(path)?.n > n)) lastData.set(path, { data, at: Date.now(), n }); return data }).finally(() => { if (inflight.get(path)?.p === p) inflight.delete(path) })
  inflight.set(path, x)
  return p
}

// The last answer any view had for a path, without asking (null if none yet): what Settings'
// where() reads to know whether Bold Bridge accounts exist.
export const peek = (path) => lastData.get(path)?.data ?? null

// Something happened that what's polled may follow (an agent's state changed, you sent something
// here with Enter: a message, a /model typed in its terminal): each poll that eased off while
// nothing changed (quiet, below) asks at its usual pace again. (Not each key: on a slow link those
// looks went beside the keys.)
export const busy = () => window.dispatchEvent(new Event('bridge-busy'))
let sentAt = 0
if (typeof window !== 'undefined') window.addEventListener('keydown', (e) => { if (e.isTrusted && e.key === 'Enter' && Date.now() - sentAt > 2000) { sentAt = Date.now(); busy() } }, true)

// quiet (ms): while its answer stays the same, asked half as often each time, down to once in that
// long, and at intervalMs again once it changes or something happens (busy): what an agent's chat
// shows beside it (its model, what it has running, your places) asked about once a minute while
// you only look, not every 10 or 15 seconds, which through a relay counts against its allowance.
export function usePoll(path, intervalMs, { enabled = true, quiet = 0 } = {}) {
  const [state, setState] = useState(() => {
    const hit = path && lastData.get(path)
    return hit ? { data: hit.data, of: path, error: null, loading: false } : { data: null, of: null, error: null, loading: true }
  })
  const pathRef = useRef(path)
  pathRef.current = path

  // Timed and on-mount loads share requests; a refresh you ask for (after a change, or with
  // ?refresh=1) always goes to the server.
  // An answer for a path this no longer shows (a slow week's, after a day's came) is dropped.
  // (An answer to a look made before the last one shown is let go: it's older, and would put back
  // what was there before.)
  const looks = useRef(0)
  const shownLook = useRef(0)
  const load = useCallback(async (suffix = '', shared = false) => {
    const asked = pathRef.current
    if (!asked) return
    const look = ++looks.current
    const newest = () => { if (look < shownLook.current) return false; shownLook.current = look; return true }
    try {
      const data = suffix ? await api(asked + suffix) : await sharedGet(asked, !shared)
      if (asked === pathRef.current && newest()) setState({ data, of: asked, error: null, errorCode: null, errorCause: null, loading: false })
      return data
    } catch (error) {
      if (asked === pathRef.current && newest()) setState((s) => ({ ...s, error: error.message, errorCode: error.code || null, errorCause: error.failure || null, loading: false }))
    }
  }, [])
  const refresh = useCallback((suffix = '') => load(suffix, false), [load])

  useEffect(() => {
    if (!enabled || !path) return
    setState((s) => ({ ...s, loading: !s.data }))
    let dead = false
    let id = null
    let wait = intervalMs // quiet: how long until the next look, longer while nothing changes
    let at = Date.now()
    let was
    const look = async () => {
      at = Date.now()
      let late
      const data = await Promise.race([load('', true), new Promise((r) => { late = setTimeout(r, JOIN_MS) })])
      clearTimeout(late)
      if (!quiet || dead) return
      const now = data === undefined ? was : JSON.stringify(data)
      wait = now === was ? Math.min(quiet, wait * 2) : intervalMs
      was = now
    }
    // (Hidden, it looks again once it's shown: onVis.)
    const next = (ms = Math.max(0, at + wait - Date.now())) => { clearTimeout(id); id = setTimeout(tick, ms) }
    const tick = async () => { if (dead || document.hidden) return; await look(); if (!dead) next() }
    const awake = () => { if (wait > intervalMs) { wait = intervalMs; next() } }
    if (quiet) { tick(); window.addEventListener('bridge-busy', awake) } else {
      load('', true)
      id = setInterval(() => { if (!document.hidden) load('', true) }, intervalMs)
    }
    const onVis = () => { if (document.hidden) return; if (quiet) { wait = intervalMs; next(0) } else load('', true) }
    // Settings changed: drop the cached answer, then reload (once, shared by every view using it).
    const onSettings = (e) => { changedNow(path, e); load('', true) }
    const onRefetch = (e) => { if (e.detail === path) onSettings(e) }
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('bridge-settings', onSettings)
    window.addEventListener('bridge-refetch', onRefetch)
    return () => { dead = true; clearInterval(id); clearTimeout(id); window.removeEventListener('bridge-busy', awake); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('bridge-settings', onSettings); window.removeEventListener('bridge-refetch', onRefetch) }
  }, [path, intervalMs, enabled, load, quiet])

  useEffect(() => {
    if (!state.error || !enabled || !path || intervalMs <= 60000) return
    const t = setTimeout(() => load('', true), 60000)
    return () => clearTimeout(t)
  }, [state.error, enabled, path, intervalMs, refresh])

  // An answer kept from earlier while a newer one is worked out (updating: server/kept.js, insights.js):
  // asked again soon, less often the longer it takes.
  const asks = useRef(0)
  useEffect(() => {
    if (state.data?.updating !== true) { asks.current = 0; return }
    if (!enabled || !path) return
    const id = setTimeout(() => { asks.current++; if (!document.hidden) load('', true) }, Math.min(15_000, 2000 * 1.5 ** asks.current))
    return () => clearTimeout(id)
  }, [state.data, enabled, path, load])

  const { of, ...rest } = state
  return { ...rest, stale: !!state.data && of !== path, refresh }
}

// Who's viewing one of your screens now, on this computer or another of yours (event: screen,
// server/screentell.js), for the card in every window (remote/Here.jsx ScreenLive).
let screens = []
const screenSubs = new Set()
export const screensLive = { get: () => screens, subscribe: (fn) => { screenSubs.add(fn); return () => screenSubs.delete(fn) } }
const screensHeard = (list) => { screens = Array.isArray(list) ? list : []; for (const f of screenSubs) f(screens) }

// What this phone is asked to sign (Sign on Phone, event: sign, server/signphone.js), and one a
// notification opened (?sign=<id>, pwa.js), for the pad over the whole screen (PhoneSign.jsx).
let signs = []
let signOpened = null
const signSubs = new Set()
const signsTold = () => { for (const f of signSubs) f(signs) }
export const signsLive = {
  get: () => signs, subscribe: (fn) => { signSubs.add(fn); return () => signSubs.delete(fn) },
  open: (id) => { signOpened = id; signsTold() }, take: () => { const id = signOpened; signOpened = null; return id }, opened: () => signOpened,
}
const signsHeard = (list) => { signs = Array.isArray(list) ? list : []; signsTold() }

// The models loading again now (event: loading, server/letgo.js), for "Loading the model…"
// (ModelLoading.jsx): [{ kind, label }].
let loadingNow = []
const loadingSubs = new Set()
export const modelsLoading = { get: () => loadingNow, subscribe: (fn) => { loadingSubs.add(fn); return () => loadingSubs.delete(fn) } }
const loadingHeard = (list) => { loadingNow = Array.isArray(list) ? list : []; for (const f of loadingSubs) f(loadingNow) }

// What the fleet's feed from this window's computer says it also sends (event: feed, server/index.js):
// a word when your devices or what else waits on you changes (changed: ['machines', 'needs']), so
// what looks at those looks then, and seldom meanwhile (Machines.jsx useMachines, NeedsYou.jsx).
// Nothing from a computer from before, or while the feed is down: they look as often as they did.
let told = { changed: [] }
const feedSubs = new Set()
const feedIs = (f) => { told = f; for (const fn of feedSubs) fn(told) }
export const feed = {
  tells: (what) => told.changed.includes(what),
  subscribe: (fn) => { feedSubs.add(fn); return () => feedSubs.delete(fn) },
}

// Live fleet over server-sent events, with a polling fallback. d=1: after the first, only what
// changed of it (event: fd, shared/listdelta.js applyObj); a computer from before sends it whole
// each time, as it did, and the page takes either.
export function useFleet() {
  const [fleet, setFleet] = useState(null)
  const [live, setLive] = useState(false)
  useEffect(() => {
    let es
    let timer
    let last = null // the fleet as the feed last had it: what its changes are on
    const got = (f) => { last = f; setFleet(f); setLive(true); busy() }
    const connect = () => {
      last = null
      es = new EventSource(`${BASE}/api/events?d=1`)
      es.addEventListener('fleet', (e) => { try { got(JSON.parse(e.data)) } catch { /* partial frame */ } })
      es.addEventListener('fd', (e) => { try { if (last) got(applyObj(last, JSON.parse(e.data))) } catch { /* partial frame */ } })
      es.addEventListener('feed', (e) => { try { const f = JSON.parse(e.data); feedIs({ changed: Array.isArray(f.changed) ? f.changed : [] }) } catch { /* not that */ } })
      es.addEventListener('changed', (e) => { try { window.dispatchEvent(new CustomEvent('bridge-changed', { detail: JSON.parse(e.data).what })) } catch { /* not that */ } })
      // The config changed on the server (a Beta Feature turned on or off, here or on another device).
      es.addEventListener('config', () => refetch('/config'))
      // A choice about usage stats or crash reports, in this window or another (StatsNotice.jsx).
      es.addEventListener('counts', () => window.dispatchEvent(new Event('bridge-counts')))
      es.addEventListener('screen', (e) => { try { screensHeard(JSON.parse(e.data).list) } catch { /* not that */ } })
      es.addEventListener('sign', (e) => { try { signsHeard(JSON.parse(e.data).list) } catch { /* not that */ } })
      es.addEventListener('loading', (e) => { try { loadingHeard(JSON.parse(e.data).list) } catch { /* not that */ } })
      // Project memory changed (kept, dropped or proposed, here or from a phone): Memory, To Keep, a
      // project's notes and Needs You follow at once.
      es.addEventListener('memory', (e) => {
        let scope = null
        try { scope = JSON.parse(e.data).scope || null } catch { /* not that */ }
        for (const p of ['/memory', '/memory/review', '/memory/projects', ...(scope?.startsWith('p.') ? [`/memory/projects/${encodeURIComponent(scope.slice(2))}`] : [])]) refetch(p)
        window.dispatchEvent(new CustomEvent('bridge-memory', { detail: { scope } }))
      })
      // A call's prompt on the computer changed (recording.jsx CallPrompt, away from it, asks then).
      es.addEventListener('calls', () => window.dispatchEvent(new Event('bridge-calls')))
      // Back after it dropped: a part of the app waiting for its code is asked for again now.
      es.onopen = () => { if (dropped) { askAgainNow(); window.dispatchEvent(new Event('bridge-calls')) } dropped = false }
      const lost = (ms) => { unwatch(); setLive(false); es.close(); feedIs({ changed: [] }); loadingHeard([]); dropped = true; clearTimeout(timer); timer = setTimeout(connect, ms) }
      es.onerror = () => lost(3000)
      unwatch = watchPulse(es, () => { linkGone(); lost(0) })
    }
    let unwatch = () => {}
    let dropped = false
    connect()
    api('/fleet').then((f) => { if (!last) setFleet(f) }).catch(() => {})
    return () => { unwatch(); es?.close(); clearTimeout(timer); feedIs({ changed: [] }) }
  }, [])
  return { fleet, live }
}

export const fmtTime = (iso) => iso ? new Date(iso).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) : ''

export function fmtRelative(iso) {
  if (!iso) return ''
  const ms = new Date(iso) - Date.now()
  const abs = Math.abs(ms)
  const h = abs / 3.6e6
  const s = h < 1 ? `${Math.round(abs / 6e4)}m` : h < 48 ? `${Math.round(h)}h` : `${Math.round(h / 24)}d`
  return ms >= 0 ? t('in {time}', { time: s }) : t('{time} ago', { time: s })
}

// Like usePoll, but the server pushes updates as they happen (Server-Sent Events at `${path}/live`).
// Polls every `fallbackMs` only in a browser without EventSource.
// After the first, the stream sends only what changed in its messages (event: d, shared/listdelta.js;
// a server from before sends the whole of it each time, as it did). What came last for each of the
// last few is kept here, so going back to it (Chat again, from its Terminal) shows it at once, and the
// stream brings it up to date: on a slow link it took a trip and the whole conversation to show again.
const kept = new Map() // path -> data
const keep = (path, data) => { kept.delete(path); kept.set(path, data); while (kept.size > 8) kept.delete(kept.keys().next().value) }
// tail: of a long conversation, only about the last that many messages first (a computer from
// before sends it all); its more says where the rest is, which Chat asks for as it's scrolled to.
export function useLive(path, fallbackMs = 2000, { tail = 0 } = {}) {
  const [state, setState] = useState(() => (path && kept.has(path) ? { data: kept.get(path), error: null, loading: false } : { data: null, error: null, loading: true }))
  useEffect(() => {
    if (!path) return
    let dead = false
    let es = null
    let poll = null
    let data = kept.get(path) || null
    setState(data ? { data, error: null, loading: false } : { data: null, error: null, loading: true })
    const got = (d) => { data = d; keep(path, d); setState({ data: d, error: null, loading: false }) }
    // (A browser with no EventSource: asked every fallbackMs, the next only once the last is in.)
    const startPoll = () => {
      if (poll || dead) return
      const tick = async () => {
        if (!document.hidden) await api(path).then((d) => { if (!dead) got(d) }).catch((e) => { if (!dead) setState((s) => ({ ...s, error: e.message, loading: false })) })
        if (!dead) poll = setTimeout(tick, fallbackMs)
      }
      poll = setTimeout(tick, 0)
    }
    // A stream refused or cut off for good (its computer out of reach for a while: a window showing
    // another computer is answered 503 then) is opened again a little later, and later each time (3 s,
    // up to 15 s; at once when the window is shown again), what came last staying shown meanwhile. It
    // fell back to asking for the whole conversation every 2 s for as long as the page was open:
    // through a relay, a long one asked again before the last had come, the requests taking every
    // connection the window has to that computer (six), so all else it asked waited behind them,
    // stale until it was reloaded.
    let again = null
    let unwatch = () => {}
    let wait = 3000
    const shown = () => { if (!document.hidden && again) { clearTimeout(again); again = null; wait = 3000; open() } }
    const open = () => {
      again = null
      if (dead) return
      let whole = false // the stream's own first (the whole of it) has come: what changed is on that
      const s = es = new EventSource(`${BASE}/api${path}/live?d=1${tail ? `&n=${tail}` : ''}`)
      s.onmessage = (e) => { try { if (!dead) { whole = true; wait = 3000; got(JSON.parse(e.data)) } } catch { /* partial frame */ } }
      s.addEventListener('d', (e) => { try { if (!dead && whole && data) { const c = JSON.parse(e.data); got({ ...c.r, messages: applyList(data.messages || [], c) }) } } catch { /* partial frame */ } })
      s.addEventListener('problem', (e) => { try { if (!dead) setState((st) => ({ ...st, error: JSON.parse(e.data).error, loading: false })) } catch { /* ignore */ } })
      s.onerror = () => {
        if (s.readyState !== EventSource.CLOSED || dead) return // (otherwise it reconnects by itself)
        unwatch()
        s.close()
        clearTimeout(again)
        again = setTimeout(open, wait)
        wait = Math.min(wait * 2, 15000)
      }
      unwatch()
      unwatch = watchPulse(s, () => { linkGone(); s.close(); if (!dead) open() })
    }
    if (typeof EventSource === 'undefined') startPoll()
    else { open(); document.addEventListener('visibilitychange', shown) }
    return () => { dead = true; unwatch(); es?.close(); clearTimeout(poll); clearTimeout(again); document.removeEventListener('visibilitychange', shown) }
  }, [path, fallbackMs, tail])
  return state
}

// Open a pane (an agent, or a shell tab as "tab:<id>") in your own terminal app via `bridge-ai attach`.
export const openInTerminal = (paneId) => api(`/panes/${encodeURIComponent(paneId)}/terminal`, { method: 'POST' })
