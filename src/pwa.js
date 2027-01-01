import { api, viaRelay, embedded, machineId, signsLive } from './api.js'
import { hasScreen } from '../shared/remote.js'
import { handed } from './screenHanded.js'
import { openInsights } from './components/insights/open.js'
import { openModels } from './components/models/open.js'
import { iosApp, androidApp } from './download.js'

// Bridge AI as an app on your phone (or in your browser): the service worker, push notifications
// for this device, and links from notifications. The desktop app has its own notifications, so
// none of that runs there; it does say when you're at the computer (reportPresence).
const inDesktopApp = () => typeof window !== 'undefined' && !!window.bridgeApp

export function registerServiceWorker() {
  if (!import.meta.env.PROD || inDesktopApp() || embedded || !('serviceWorker' in navigator) || !window.isSecureContext) return
  navigator.serviceWorker.register('/sw.js').catch(() => {})
  // A tapped notification while the app is open: go where it points.
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.type === 'open') openWhenReady(e.data.url) })
}

// The phone apps: a notification tapped there, at what it's about (the relay page says where:
// bridgeOpenLink), and this phone's address for them, kept current.
export function heedApp() {
  if (embedded || (!iosApp && !androidApp)) return
  window.addEventListener('bridge-open-link', (e) => { if (/^\/(?:\?[^#]*)?$/.test(e.detail?.url || '')) openWhenReady(e.detail.url) })
  keepPush()
}

// A tap can come while Bridge AI is still opening, with nothing there yet to go to it: it waits until
// the agents have loaded (App.jsx calls openFirst then), and goes before this page's own address.
let ready = false
let tapped = null
function openWhenReady(url) { if (ready) openLink(url); else tapped = url }
export function openFirst() {
  ready = true
  const url = tapped
  tapped = null
  openLink(url || undefined)
}

// "@screen " at the start of an agent's message box (as ScreenUse.jsx screenDraft does), before the
// agent opens.
function screenDraft(pane) {
  try {
    const key = `cc-draft-${pane}`
    const d = JSON.parse(localStorage.getItem(key)) || { text: '', files: [] }
    if (!hasScreen(d.text)) d.text = `@screen ${String(d.text || '').replace(/^\s+/, '')}`
    localStorage.setItem(key, JSON.stringify(d))
  } catch { /* no storage: it opens without it */ }
  window.dispatchEvent(new CustomEvent('bridge-draft', { detail: { pane } }))
}

// ?agent=<pane> opens that agent (&ask=1: at its Chat, where its question card is; &inbox=1: the
// needs-you inbox instead, at that agent's question; &file=<path>: its Files at that file, a video
// it made, say, which plays there); ?card=<id> shows a Today card; ?settings=<section> opens Settings
// there; ?meeting=<id> opens that meeting; ?sign=<id> the pad your computer asked this phone to sign
// on (Sign on Phone); ?issues=<repo>#<n> Issues at that pull request; ?tools=<job> what a long job
// that ended made, its form as it was in the window that started it, else Tools, where it is;
// ?insights=week Insights (Monday's recap), ?models= Open Models, ?keep=1 To Keep. Used by
// notifications.
// &screen=1 with ?agent: that agent's message box with @screen in it (Remote Screen's Hand to an
// agent, from another of your devices).
export function openLink(href = location.href) {
  const url = new URL(href, location.origin)
  const agent = url.searchParams.get('agent')
  if (agent && url.searchParams.get('screen') === '1') {
    const n = url.searchParams.get('nonce')
    if (n && /^[\w-]{10,100}$/.test(n)) handed.set(agent, n)
    screenDraft(agent)
  }
  const card = url.searchParams.get('card')
  const file = url.searchParams.get('file')
  if (agent && url.searchParams.get('inbox')) window.dispatchEvent(new CustomEvent('bridge-needs-you', { detail: { paneId: agent } }))
  else if (agent) window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: agent, view: file ? 'files' : url.searchParams.get('ask') ? 'chat' : undefined, path: file || undefined } }))
  if (card) window.dispatchEvent(new CustomEvent('bridge-open-card', { detail: { id: card } }))
  const meeting = url.searchParams.get('meeting')
  if (meeting && /^[\w.-]{1,80}$/.test(meeting)) window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id: meeting } }))
  // ?settings=<section>: Settings there (a Share Link opened: Settings › Sharing).
  const settings = url.searchParams.get('settings')
  if (settings && /^[\w-]{1,30}$/.test(settings)) window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: settings } }))
  const sign = url.searchParams.get('sign')
  if (sign && /^[\w-]{10,60}$/.test(sign)) signsLive.open(sign)
  // ?issues=<repo>#<n>: Issues, at that pull request (a ready card).
  const issues = url.searchParams.get('issues')
  if (issues != null && /^([\w.-]+\/[\w.-]+\/[\w.-]+#\d+)?$/.test(issues)) window.dispatchEvent(new CustomEvent('bridge-open-issues', { detail: { pr: issues || null } }))
  // ?tools=<job>: what a long job that ended made (a notification of one): its form, as it was, in the
  // window that started it (ToolHost.jsx), else Tools, where it is.
  const tools = url.searchParams.get('tools')
  if (tools && /^[\w-]{1,40}$/.test(tools)) window.dispatchEvent(new CustomEvent('bridge-tool-job', { detail: { id: tools } }))
  else if (tools != null && /^[\w-]{0,40}$/.test(tools)) window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:tools' } }))
  // ?insights=week: Insights, at the week's recap (Monday's notification); ?insights=<a tab or part of
  // it>, there (insights/open.js: overview, meetings, usage, better, learned, record).
  const insights = url.searchParams.get('insights')
  if (insights != null) openInsights(insights)
  // ?models=: Open Models; ?models=hub at its search, =big with what's too large (models/open.js).
  const models = url.searchParams.get('models')
  if (models != null) openModels(/^(here|fit|hub|big)$/.test(models) ? models : null)
  // ?keep=1: To Keep (an edit of yours to Chief of Staff's playbook that waits there).
  const keep = url.searchParams.get('keep') === '1'
  if (keep) window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:to-keep' } }))
  // (What history keeps for this page stays: Back and Forward's step, src/backForward.js.)
  if (keep || agent || card || settings || meeting || sign || issues != null || tools != null || insights != null || models != null) history.replaceState(history.state, '', url.pathname)
}

// Say when you're using Bridge AI on this computer (its window in front, or you typed or clicked in
// it), so your phone stays quiet meanwhile. Only from this computer's own page: a phone never says
// it, nor a window showing another computer (it would go to that one, which takes it from no page
// but its own). It goes even as the page is left or reloaded (keepalive), which would otherwise cut
// it off: leaving is worth saying too.
export function reportPresence() {
  if (viaRelay || embedded || machineId || !/^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname)) return
  const id = Math.random().toString(36).slice(2)
  let told = 0
  const say = async (input) => {
    // The desktop app also knows how long since you last touched the computer at all.
    const idle = await window.bridgeApp?.idle?.().catch(() => null)
    api('/presence', { method: 'POST', keepalive: true, body: { id, focused: document.hasFocus() && !document.hidden, input, idle } }).catch(() => {})
  }
  const onInput = () => { if (Date.now() - told > 20000) { told = Date.now(); say(true) } }
  for (const ev of ['focus', 'blur']) window.addEventListener(ev, () => say(false))
  document.addEventListener('visibilitychange', () => say(false))
  for (const ev of ['keydown', 'pointerdown']) window.addEventListener(ev, onInput, true)
  setInterval(() => { if (document.hasFocus()) say(false) }, 30000)
  say(false)
}

// This device's notifications that say an agent needs you, once it doesn't: gone as Bridge AI is open here
// and has looked (data, at: useNeedsYou), so what's left in the list is what still waits. Not one that came
// about when that look was made, which may be newer than it, nor one of a computer that can't say just now
// what waits there (unsure): only what it says is answered goes. (With Bridge AI closed here they stay until
// tapped or cleared: a push that shows nothing isn't allowed on an iPhone.)
export async function tidyNotes(data, at) {
  if (!data?.items || inDesktopApp() || embedded || machineId || !('serviceWorker' in navigator)) return
  const reg = await navigator.serviceWorker.getRegistration('/').catch(() => null)
  const list = await reg?.getNotifications?.().catch(() => null)
  const waits = new Set(data.items.filter((i) => i.type !== 'review').map((i) => (i.machine ? `elsewhere-${i.machine}-${String(i.paneId || i.id).slice(0, 40)}` : `${i.held ? 'held' : 'agent'}-${i.paneId}`)))
  const sure = (data.devices || []).filter((d) => d.unsure === false).flatMap((d) => (d.id ? [`elsewhere-${d.id}-`] : ['agent-', 'held-'])) // (held-: a message waiting for it, notify.js heldUp)
  for (const n of list || []) if (n.data?.kind === 'needs-you' && sure.some((x) => n.tag.startsWith(x)) && !waits.has(n.tag) && n.data.at < at - 10_000) n.close()
}

export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
// Through the relay, the app is a frame inside the relay's page: ask the page that was opened.
const topWin = () => { try { return window.top.matchMedia ? window.top : window } catch { return window } }
export const isStandalone = () => topWin().matchMedia?.('(display-mode: standalone)').matches || topWin().navigator.standalone === true

// ---------- The phone apps ----------
// Theirs come through the app itself (push/README.md), which this page asks: { do: 'state' | 'on' |
// 'off' | 'renew' (another address), key: the computer's own key }. It answers with bridge-push: { permission, on, subscription,
// error, can: false when this phone can't have them at all }. null in a browser, and in an app from before it could.
const appPush = iosApp?.push ? (m) => iosApp.post({ type: 'push', ...m }) : androidApp && typeof window.bridgeAndroid?.push === 'function' ? (m) => window.bridgeAndroid.push(JSON.stringify(m)) : null
function askApp(what, key, ms) {
  return new Promise((resolve, reject) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    let timer = null
    const off = () => { clearTimeout(timer); window.removeEventListener('bridge-push', on) }
    const on = (e) => { if (e.detail?.id === id) { off(); resolve(e.detail) } }
    window.addEventListener('bridge-push', on)
    timer = setTimeout(() => { off(); reject(new Error('The app didn\'t answer. Close it and open it again, then try once more.')) }, ms)
    try { appPush({ id, do: what, key }) } catch (e) { off(); reject(e) }
  })
}
const pushKey = async () => (await api('/push/key')).publicKey
// The address given to this computer last, so one that changed since (Apple or Google gave the app
// another token) is given again. By the computer's key: the app's pages share one storage.
const givenAt = (key) => `bridge-push:${key.slice(-24)}`
const given = { get: (key) => { try { return localStorage.getItem(givenAt(key)) } catch { return null } }, set: (key, v) => { try { if (v) localStorage.setItem(givenAt(key), v); else localStorage.removeItem(givenAt(key)) } catch { /* asked again next time */ } } }
const idOf = (endpoint) => btoa(endpoint).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '').slice(-16) // (server/push.js subscribe)
async function giveIt(key, subscription, auto = false) {
  await api('/push/subscribe', { method: 'POST', body: { subscription, label: deviceName(), ...(auto ? { auto } : {}) } })
  given.set(key, subscription.endpoint)
}
// On, as both the phone and the computer have it: one you removed on the computer is off here too.
async function appState() {
  const key = await pushKey()
  const st = await askApp('state', key, 15000)
  const sub = st.on ? st.subscription : null
  if (!sub) return { on: false, permission: st.permission, error: st.error, ...(st.can === false ? { can: false } : {}) }
  if (given.get(key) !== sub.endpoint) {
    try { await giveIt(key, sub, true); return { on: true, permission: st.permission } } catch (e) {
      if (e.code !== 'removed') throw e
      await askApp('off', key, 15000).catch(() => {}) // (you removed this phone on the computer since)
      return { on: false, permission: st.permission }
    }
  }
  const there = (await api('/push/devices')).some((d) => d.id === idOf(sub.endpoint))
  // (The notification service stopped taking that address: the app makes another, by itself.)
  if (!there && (await api(`/push/renew?id=${encodeURIComponent(idOf(sub.endpoint))}`).catch(() => null))?.renew) {
    const next = await askApp('renew', key, 45000)
    if (next.on && next.subscription.endpoint !== sub.endpoint) { await giveIt(key, next.subscription, true); return { on: true, permission: next.permission } }
    return { on: false, permission: next.permission, error: next.error }
  }
  if (!there) { given.set(key, null); await askApp('off', key, 15000).catch(() => {}) }
  return { on: there, permission: st.permission }
}
// As Bridge AI opens in the app: a new address goes to the computer by itself.
export function keepPush() { if (appPush) appState().catch(() => { /* next time */ }) }

// Can this device get push notifications, and if not, why not.
export function pushSupport() {
  if (appPush) return { ok: true }
  if (iosApp || androidApp) return { ok: false, why: 'app-from-before' }
  if (inDesktopApp()) return { ok: false, why: 'desktop' }
  if (!window.isSecureContext) return { ok: false, why: 'insecure' }
  if (isIOS() && !isStandalone()) return { ok: false, why: 'ios-home-screen' }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return { ok: false, why: 'unsupported' }
  return { ok: true }
}

async function registration() {
  return navigator.serviceWorker.getRegistration('/') || navigator.serviceWorker.ready
}

export async function pushState() {
  if (!pushSupport().ok) return { on: false, permission: 'default' }
  if (appPush) return appState()
  const reg = await registration()
  const sub = await reg?.pushManager.getSubscription()
  return { on: !!sub, permission: Notification.permission }
}

const fromBase64Url = (s) => {
  const b = atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(b, (c) => c.charCodeAt(0))
}

export function deviceName() {
  const ua = navigator.userAgent
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || isIOS() ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Device'
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) && !/Edg\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ''
  return isStandalone() || iosApp || androidApp ? `${os} (app)` : [os, browser].filter(Boolean).join(', ')
}

export async function enablePush() {
  const support = pushSupport()
  if (!support.ok) throw new Error('Notifications aren\'t available here')
  if (appPush) {
    const key = await pushKey()
    const st = await askApp('on', key, 120000) // (you may be reading what the phone asks)
    if (st.permission === 'denied') throw new Error(`Notifications are off for Bridge AI on this ${isIOS() ? 'iPhone. Open Settings › Notifications › Bridge AI, allow them, and' : 'phone. Open its Settings › Apps › Bridge AI › Notifications, allow them, and'} try again.`)
    if (!st.on || !st.subscription) throw new Error(st.error || 'Notifications weren\'t allowed')
    await giveIt(key, st.subscription)
    return true
  }
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Notifications are blocked for this site. Allow them in your browser or phone settings, then try again.' : 'Notifications weren\'t allowed')
  const reg = await registration()
  const { publicKey } = await api('/push/key')
  // The browser's push service (Apple's, Google's) can be unreachable; don't spin forever.
  const subscribe = reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64Url(publicKey) })
  const timeout = new Promise((_, no) => setTimeout(() => no(new Error('Couldn\'t reach this browser\'s notification service. Check the connection and try again.')), 20000))
  const sub = (await reg.pushManager.getSubscription()) || (await Promise.race([subscribe, timeout]))
  await api('/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON(), label: deviceName() } })
  return true
}

export async function disablePush() {
  if (appPush) {
    const key = await pushKey()
    const was = given.get(key)
    if (was) await api('/push/unsubscribe', { method: 'POST', body: { endpoint: was } })
    given.set(key, null)
    await askApp('off', key, 15000)
    return
  }
  const reg = await registration()
  const sub = await reg?.pushManager.getSubscription()
  if (sub) {
    await api('/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {})
    await sub.unsubscribe().catch(() => {})
  }
}
