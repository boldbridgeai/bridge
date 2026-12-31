// The page your phone opens on your relay. It pairs with your computer once, then keeps an
// end-to-end encrypted link to it through the relay and shows Bridge AI, from your computer, in a
// frame. The service worker (sw.js) hands every request the app makes to this page, which sends it
// over the link; the app's live terminal uses bridgeRelay.WebSocket below.
//
// In the iPhone app (mobile/ios) there's no service worker: the app serves this page itself and
// hands each request the frame makes to bridgeTunnel() below (window.bridgeNative is the app). The
// Android app (mobile/android) serves its own copy of this page at the relay's address, where its
// service worker runs as in Chrome, adding window.bridgeAndroid.
//
// The apps can be paired with several computers, each with its own relay: they keep the list, and
// this page shows it (on the waiting screens, and to Bridge AI's Settings as bridgeRelay.computers).
//
// Paired with one computer, the phone reaches your other computers linked with it too, each through
// its own relay, so one being off doesn't stop the others: the computer it's connected to hands it a
// one-time code from each, made for a key this page makes for that computer alone, and this page
// pairs with each in the background (syncComputers). In the iPhone app each goes on the app's list;
// in a browser or the Android app, where each relay is its own site, each is kept here, beside this
// page's own pairing, and shown here when you switch to it (relay is then that computer's).
//
// With your computer offline, it shows Bridge AI from what the phone kept (offline.js) under a
// banner saying so, and messages you send wait for the computer (in the relay, sealed for it).
//
// When Bridge AI on your computer is updated while this page is open, Bridge AI in the frame loads
// its new version by itself (src/fresh.js); one from before that can't, and this page does it for
// it (fresh() below).
//
// In the apps, what you share to Bridge AI from another app (photos, files, links, words) is held by
// the app and handed to Bridge AI in the frame from here (bridgeRelay.shared, below), which shows
// where it can go.
import { phoneHello, phoneFinish, newKey, rawPublic, b64u, splitCode, normCode, formatCode, plainFrame, readPlain, K, pack, unpack, json, text, utf8, CHUNK, WINDOW, more, granter } from './link.js'
import * as offline from './offline.js'

const $ = (id) => document.getElementById(id)
// A start screen in front of Bridge AI (or Bridge AI, with null). Bridge AI stays loaded behind it,
// so its banner goes with it, and comes back with it (showApp).
const show = (id) => { for (const s of ['pair', 'wait', 'home']) $(s).hidden = s !== id; $('use-app').hidden = true; if (id) { $('app').hidden = true; $('away').hidden = true; bar(null); listOthers(); offerDemo() } sharedCard() }
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const onAndroid = /Android/.test(navigator.userAgent)
// The iPhone app; the Android app runs this same page, and says so in its user agent.
const native = window.bridgeNative || null
// What you shared from another app, while the app holds it (below): { id, items, left } or null.
let shared = null
let sharedHeard = false // Bridge AI in the frame took it (subscribed) since the frame last loaded
let sharedStuck = false // ...or didn't, a while after it loaded: Bridge AI there is from before
// The iPhone app opens this page at an address of its own each time (?load=…), so WebKit loads it as
// a new page rather than the same one again in place: in a page loaded again in place, Back to where
// Bridge AI had opened in it took Bridge AI's frame to a blank page, a black screen. The address is
// put back as it was. This page loading itself again goes through the app the same way (reloadPage),
// which also gives it the app's word as it is now: loaded again in place, it had the one from when
// the app last opened it (no pairing yet, after pairing then), and showed the pairing screen.
if (/[?&]load=/.test(location.search)) history.replaceState(history.state, '', location.pathname + location.hash)
function reloadPage() {
  if (native) native.post({ type: 'home' })
  else location.reload()
}
const inApp = !!native || /BridgeAIApp\//.test(navigator.userAgent)
const standalone = inApp || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
// The relay: this page's own address, or in the iPhone app the one it was paired through. In a browser
// or the Android app, one of your other computers reached through this page when you switched to it
// (kept here: CURRENT), unless a pairing link for this address is being opened.
const CURRENT = 'bridge-relay-current'
const remembered = () => { try { return localStorage.getItem(CURRENT) || null } catch { return null } }
let relay = native ? native.relay : !/[#&]pair=/.test(location.hash) && remembered() && remembered() !== location.origin ? remembered() : location.origin
// Another of your computers, shown here through its own relay rather than this page's.
const elsewhere = () => !native && relay !== location.origin

// ---------- what this phone keeps (IndexedDB: its key can be stored without being readable) ----------
const store = (() => {
  let dbp
  const db = () => (dbp ||= new Promise((ok, no) => {
    const r = indexedDB.open('bridge-relay', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('kv')
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  }))
  const tx = async (mode, fn) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction('kv', mode); const r = fn(t.objectStore('kv')); t.oncomplete = () => ok(r?.result); t.onerror = () => no(t.error) }) }
  return { get: (k) => tx('readonly', (s) => s.get(k)), set: (k, v) => tx('readwrite', (s) => s.put(v, k)), del: (k) => tx('readwrite', (s) => s.delete(k)) }
})()

// The pairing. The iPhone app can't keep a key in IndexedDB, so it keeps the pairing in the
// iPhone's Keychain, on this phone only (bridgeNative.pairing at start, { type: 'keep' } to change it).
const ECDH = { name: 'ECDH', namedCurve: 'P-256' }
const pairing = native
  ? {
      get: async () => {
        const p = native.pairing
        if (!p?.device) return null
        const device = { privateKey: await crypto.subtle.importKey('jwk', p.device.priv, ECDH, true, ['deriveBits']), publicKey: await crypto.subtle.importKey('jwk', p.device.pub, ECDH, true, []) }
        return { ...p, device }
      },
      set: async (p) => {
        native.pairing = await forKeychain(p)
        native.post({ type: 'keep', pairing: native.pairing })
      },
      del: async () => { native.pairing = null; native.post({ type: 'keep', pairing: null }) },
    }
  : { get: () => store.get(pairingKey(relay)), set: (p) => store.set(pairingKey(relay), p), del: () => store.del(pairingKey(relay)) }
// Where a computer's pairing is kept in a browser or the Android app: this page's own as it always
// was, and each of your other computers reached through this page under its relay.
function pairingKey(r) { return r === location.origin ? 'pairing' : `pairing@${r}` }
// A pairing as the iPhone app keeps it in the Keychain: its key written out (the app made it so it can be).
async function forKeychain(p) {
  return { ...p, device: { priv: await crypto.subtle.exportKey('jwk', p.device.privateKey), pub: await crypto.subtle.exportKey('jwk', p.device.publicKey) } }
}

function deviceName() {
  const ua = navigator.userAgent
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || isIOS ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Device'
  return standalone ? `${os} (app)` : `${os}, browser`
}

// ---------- several computers (the apps) ----------
// Each computer has its own relay and its own pairing. The iPhone app keeps both; on Android each
// relay is its own site with its own pairing, and the app keeps the list.
const android = typeof window.bridgeAndroid?.computers === 'function' ? window.bridgeAndroid : null
const apps = native
  ? {
      list: () => native.computers || [],
      open: (r) => native.post({ type: 'switch', url: r }),
      forget: (r) => native.post({ type: 'forget', url: r }),
      name: (n) => native.post({ type: 'name', name: n }),
      paired: () => {}, // the app saves it with the pairing
      other: () => false, // a link to another relay pairs right here (setRelay)
    }
  : android
    ? {
        list: () => { try { return JSON.parse(android.computers()) } catch { return [] } },
        open: (r) => android.open(r),
        forget: (r) => android.forget(r),
        name: (n) => android.name(n),
        paired: () => android.paired(),
        other: (link) => { if (link.origin === relay) return false; android.pair(link.href); return true }, // another relay is another page
        activity: (state) => android.activity?.(JSON.stringify(state)),
      }
    : null
let adding = false // pairing another computer: the link to this one rests meanwhile
const computerName = (c) => c.name || new URL(c.relay).hostname.split('.')[0]

// ---------- your other computers, reached through this page (a browser, the Android app) ----------
// Each with its own pairing beside this page's own (pairingKey), and listed here (IndexedDB
// 'handed'): [{ relay, name, via, viaName, id, at }], via being the computer that handed it. Read as
// the page starts (start). ownName: what this page's own computer is called, as it last said.
let handedHere = []
let ownName = null
let ownPaired = !!native
const keepHandedList = () => store.set('handed', handedHere).catch(() => {})
// The iPhone app keeps each on its list, and the computer that handed it says which in its pairing
// (handed: [{ relay, name }]), as each says which computer handed it (via: { relay, name }).
const handedVia = (r) => (native ? (r === relay ? paired?.handed || [] : []) : handedHere.filter((h) => h.via === r))
const viaOf = (r) => (native ? (r === relay ? paired?.via?.name || null : (paired?.handed || []).some((h) => h.relay === r) ? thisName() : null) : handedHere.find((h) => h.relay === r)?.viaName || null)

// Every computer on this phone, for the start screen and Bridge AI's menus: the apps' list, and the
// computers reached through this page. (In a browser, this page's own once it's paired.)
function computersAll() {
  const list = apps ? apps.list().map((c) => ({ relay: c.relay, name: c.name || null })) : ownPaired ? [{ relay: location.origin, name: ownName }] : []
  for (const h of handedHere) if (!list.some((c) => c.relay === h.relay)) list.push({ relay: h.relay, name: h.name || null })
  return list
}
// With several computers, say which one.
const thisComputer = () => { const list = computersAll(); const c = list.length > 1 && list.find((x) => x.relay === relay); return c ? computerName(c) : 'Your computer' }
// ...its name however many there are (what a computer handed through it is said to come through).
const thisName = () => computersAll().find((x) => x.relay === relay)?.name || (relay === location.origin && ownName) || null
// The computers this phone has besides the one showing.
const others = () => computersAll().filter((c) => c.relay !== relay)
// Open one: the apps' own (another site, or the iPhone app's list), or one reached through this page,
// shown here (the page loads again, on it).
function openComputer(r) {
  if (!native && (r === location.origin || handedHere.some((h) => h.relay === r))) {
    try { localStorage.setItem(CURRENT, r) } catch { return notice('This browser doesn\'t let this page remember which computer to show. Allow it to keep data for this site, then try again.') }
    location.replace(`${location.origin}/`)
    return
  }
  apps?.open(r)
}

let othersTimer = null
function listOthers() {
  // (Asked again every few seconds while a start screen shows them.)
  clearTimeout(othersTimer)
  if ((!$('wait').hidden || !$('pair').hidden) && others().length) othersTimer = setTimeout(listOthers, 10000)
  for (const box of document.querySelectorAll('.others')) {
    const list = computersAll().filter((c) => (apps || handedHere.length) && (adding || c.relay !== relay))
    box.hidden = !list.length
    box.replaceChildren(...(list.length ? [Object.assign(document.createElement('p'), { className: 'small', textContent: adding ? 'Or go back to:' : 'Your other computers:' })] : []), ...list.map((c) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'ghost', textContent: computerName(c) })
      const st = c.relay === relay ? null : otherState(c.relay, 10000)
      if (st && 'online' in st && !st.asking) b.append(Object.assign(document.createElement('span'), { className: 'state', textContent: st.online ? ' · online' : st.online === false ? ` · offline${st.lastSeen ? ` since ${when(st.lastSeen)}` : ''}` : ' · can\'t reach its relay' }))
      b.onclick = () => (c.relay === relay ? reloadPage() : openComputer(c.relay))
      return b
    }))
  }
}

// ---------- whether the other computers are on ----------
// A computer's relay says whether it's there as soon as a phone connects, before any pairing, so a
// connection closed as soon as it says tells the start screen (and Bridge AI's menu, through
// bridgeRelay.computers) which of your other computers are on: { online: true | false | null (its
// relay can't be reached), lastSeen }. Asked once a minute at most for each, only while something
// shows them.
const others$ = new Map() // relay -> { online, lastSeen, at, asking }
const othersSubs = new Set()
// What's shown of them changed: the start screen, the banner and Bridge AI's menus hear it.
function tellOthers() {
  listOthers()
  if (away) awayMore()
  for (const f of othersSubs) try { f() } catch { /* theirs */ }
}
// maxAge: how old an answer may be (on the start screen and the banner, where your other computers
// are a way on right now: a few seconds).
function otherState(r, maxAge = 60000) {
  const was = others$.get(r)
  if (!was || (!was.asking && Date.now() - was.at > maxAge)) askOther(r, was)
  return was || null
}
function askOther(r, was) {
  others$.set(r, { ...was, asking: true, at: Date.now() })
  let sock = null
  let over = false
  const done = (st) => {
    if (over) return
    over = true
    clearTimeout(timer)
    if (sock) { sock.onopen = sock.onmessage = sock.onclose = null; try { sock.close() } catch { /* closed */ } }
    others$.set(r, { online: st.online, lastSeen: st.lastSeen ?? was?.lastSeen ?? null, at: Date.now() })
    tellOthers()
  }
  const timer = setTimeout(() => done({ online: null }), 6000)
  try { sock = new WebSocket(`${r.replace(/^http/, 'ws')}/_relay/link`) } catch { return done({ online: null }) }
  sock.onmessage = (e) => {
    if (typeof e.data !== 'string' || e.data === 'pong') return
    try { const m = JSON.parse(e.data); if ('host' in m) done({ online: !!m.host, lastSeen: m.seen || null }) } catch { /* not that */ }
  }
  sock.onclose = () => done({ online: null })
}

// ---------- your other computers, each through its own relay ----------
// Once this page is connected to a computer, it asks which of your other computers are linked with it
// (GET /api/relay/handoff), and for each this phone hasn't paired with yet, a one-time code made for a
// key this page makes for that computer alone (POST /api/relay/handoff, which that computer answers:
// server/machines.js handoff). It pairs with it then, through that computer's own relay, as a scanned
// code would (shortLink), and keeps it (keepHanded). The computer it's for decides: it may refuse, and
// this phone is a new phone there, as with Pair a device's code. One no longer linked with the computer
// that handed it, or that removed this phone, goes (dropHanded). What isn't on this phone yet, and why,
// is said (waiting), never left unsaid.
const SYNC_MS = 2 * 60000
let syncing = null
let syncTimer = null
let notYet = [] // [{ relay, name, why, text }]: linked with the computer showing, not on this phone yet
let skipped = [] // relays you forgot here: not paired again by themselves (Add, in Bridge AI's Settings)
const okRelay = (u) => relayOrigin(u) === u
function syncSoon(ms = 0) {
  clearTimeout(syncTimer)
  syncTimer = setTimeout(() => { syncTimer = null; syncComputers().catch((e) => console.error(e)) }, ms)
}
setInterval(() => { if (document.visibilityState === 'visible' && session && !syncTimer) syncSoon(0) }, SYNC_MS)
let syncAgain = false // asked for while one was on its way: another once it's done
function syncComputers() {
  if (syncing) { syncAgain = true; return syncing }
  syncAgain = false
  syncing = (async () => {
    if (!session || !paired?.hostKey || adding || away) return
    const r = await call('GET', '/api/relay/handoff').catch(() => null)
    // A Bridge AI from before (or not now): it's reached through this computer, as before.
    if (r?.status !== 200 || !Array.isArray(r.json?.computers)) return
    const here = r.json.here || thisName() || 'this computer'
    const list = r.json.computers.filter((c) => c && okRelay(c.relay))
    // No longer linked with the computer that handed it: it goes from this phone too, and is told so
    // when it can be reached (it forgets this phone itself too, as it's unlinked, or once it's back).
    for (const h of handedVia(relay)) if (!list.some((c) => c.relay === h.relay)) await dropHanded(h.relay, { tell: true })
    const have = new Set([relay, ...computersAll().map((c) => c.relay)])
    const next = []
    for (const c of list) {
      if (have.has(c.relay)) continue
      const name = String(c.name || '').slice(0, 60) || computerName(c)
      const wait = (why, text) => next.push({ relay: c.relay, name, why, text })
      if (skipped.includes(c.relay)) { wait('forgotten', `You forgot ${name} on this phone. Add it again to reach it through its own relay.`); continue }
      if (!r.json.kept) { wait('keep', `Keep this phone in Bridge AI on ${here}, where it says this phone paired, and ${name} comes to it too. Until then, this phone reaches ${name} through ${here}.`); continue }
      if (c.notLetIn) { wait('notLetIn', `${name} hasn't let this phone in. That's changed on ${name} itself, in Settings › Remote Access.`); continue }
      if (c.norelay) { wait('norelay', `${name} stopped using its relay, so this phone reaches it through ${here} until it has one again.`); continue }
      if (!c.online) { wait(c.why || 'offline', `${String(c.error || `${name} is offline`).replace(/[.\s]*$/, '.')} It comes to this phone once it's back.`); continue }
      // (This page can't reach its relay at all: said, and not asked for another code while it's open.)
      const was = notYet.find((w) => w.relay === c.relay && w.why === 'blocked')
      if (was) { next.push(was); continue }
      try { await adopt(c, name, here) } catch (e) { wait(e.code || 'failed', e.message) }
    }
    notYet = next
    // Waiting for you to keep this phone on the computer showing (or that one there), or for a computer
    // just linked to finish linking: it looks again soon, so they come as soon as that's done.
    if (next.some((w) => w.why === 'keep' || w.why === 'keepThere' || w.why === 'linking')) syncSoon(15000)
  })().catch((e) => console.error(e)).finally(() => { syncing = null; tellOthers(); if (syncAgain) syncSoon(300) })
  return syncing
}

// One of them, paired: a code from it (through the computer showing), then a link of its own to it.
async function adopt(c, name, here) {
  const device = await newKey(!!native) // (the iPhone app has to be able to write it to the Keychain)
  const r = await call('POST', '/api/relay/handoff', { relay: c.relay, d: b64u(await rawPublic(device)) }).catch((e) => ({ status: 0, json: { error: e.message } }))
  if (r.status !== 200) throw Object.assign(new Error(r.json?.error || `${here} couldn't ask ${name} just now. Trying again in a while.`), { code: r.json?.code || 'failed' })
  const got = r.json
  let link = null
  try { link = new URL(String(got.link)) } catch { /* said below */ }
  const to = link && relayOrigin(link.origin)
  const code = link ? normCode(new URLSearchParams(link.hash.slice(1)).get('pair')) : ''
  // (With the key it gave, sealed through the computer showing: the one answering at its relay must
  // have it, or this phone doesn't pair.)
  if (!to || to !== relayOrigin(got.relay) || code.length !== 20 || typeof got.host !== 'string' || !/^[\w-]{87}$/.test(got.host)) throw Object.assign(new Error(`${name}'s answer through ${here} wasn't a pairing code. Trying again in a while.`), { code: 'failed' })
  const host = (() => { try { return new URL(to).host } catch { return to } })()
  let l
  try { l = await shortLink(to, { device, pair: splitCode(code), host: got.host }) } catch (e) {
    const text = {
      blocked: `This page can't reach ${name}'s relay (${host}) from a browser. This phone reaches ${name} through ${here} instead; the Bridge AI app reaches it through its own relay.`,
      unreachable: `Can't reach ${host}, the relay ${name} uses, from this phone. It reaches ${name} through ${here} meanwhile, and tries again in a while.`,
      offline: `${name} is offline. It comes to this phone once it's back.`,
      unchecked: `${name}'s answer through its relay couldn't be checked, so this phone didn't pair with it. Trying again in a while.`,
      limit: e.message,
    }[e.code] || `${name} didn't take the code (${e.message}). Trying again in a while.`
    throw Object.assign(new Error(text), { code: e.code || 'failed' })
  }
  // Its name for this phone there, and whether it lets it in yet (New, once a guardrail is set there).
  await l.request('GET', '/api/relay').catch(() => null)
  l.close()
  await keepHanded(to, String(got.name || name).slice(0, 60), { device, hostKey: l.hostKey, pairedAt: Date.now(), via: { relay, name: here } }, c.id || null)
}

// Kept: in the iPhone app, on its list (the computer showing stays the one showing); in a browser or
// the Android app, here beside this page's own pairing.
async function keepHanded(to, name, p, id) {
  if (native) {
    const kept = await forKeychain(p)
    native.post({ type: 'relay', url: to })
    native.post({ type: 'keep', pairing: kept })
    native.post({ type: 'name', name })
    native.post({ type: 'relay', url: relay })
    paired = { ...paired, handed: [...(paired.handed || []).filter((h) => h.relay !== to), { relay: to, name }] }
    await pairing.set(paired)
  } else {
    await store.set(pairingKey(to), p)
    handedHere = [...handedHere.filter((h) => h.relay !== to), { relay: to, name, via: relay, viaName: p.via.name, id, at: Date.now() }]
    await keepHandedList()
  }
  skipped = skipped.filter((x) => x !== to)
  tellOthers()
}

// Gone from this phone: its pairing and what this phone kept of it. tell: it's told first, when it can
// be reached (you forgot it here); otherwise it removed this phone already, or forgets it as it's
// unlinked.
async function dropHanded(r, { tell = false } = {}) {
  if (native) {
    native.post({ type: 'forget', url: r })
    // (The computer showing says it handed it, while this phone still has that one: not once it's forgotten.)
    if (native.pairing && (paired?.handed || []).some((h) => h.relay === r)) { paired = { ...paired, handed: paired.handed.filter((h) => h.relay !== r) }; await pairing.set(paired) }
  } else {
    if (tell) await unpairAt(r).catch(() => {})
    await store.del(pairingKey(r)).catch(() => {})
    await offline.clearFor(r).catch(() => {})
    handedHere = handedHere.filter((h) => h.relay !== r)
    await keepHandedList()
  }
  tellOthers()
}
// This phone off a computer reached through this page: told over a link of its own.
async function unpairAt(r) {
  const p = await store.get(pairingKey(r))
  if (!p?.hostKey) return
  const l = await shortLink(r, { device: p.device, hostKey: p.hostKey, ms: 6000 })
  try {
    const me = await l.request('GET', '/api/relay')
    if (me?.json?.here) await l.request('DELETE', `/api/relay/devices/${encodeURIComponent(me.json.here)}`)
  } finally { l.close() }
}
const SKIPPED = 'bridge-relay-skipped'
const keepSkipped = () => { try { localStorage.setItem(SKIPPED, JSON.stringify(skipped)) } catch { /* this time only, then */ } }

// A short link of its own to one of your computers, through its relay, beside this page's: to pair
// with it (pair: the code, the first time; host: the key it should have, said sealed by the computer
// that handed the code), or tell it this phone is going (hostKey: its key from then). Its relay's word
// that it's offline, a refusal, or an answer that can't be checked ends it, saying which (code).
// { hostKey, request(m, u, body) -> { status, json }, close() }
function shortLink(to, { device, pair = null, hostKey = null, host = null, ms = 12000 }) {
  return new Promise((resolve, reject) => {
    const failed = (code, msg = code) => Object.assign(new Error(msg), { code })
    const url = `${to.replace(/^http/, 'ws')}/_relay/link`
    // (A page that may not reach that address, as Bridge AI's relay's page in a browser may reach only
    // addresses on it: said as that, not as a relay that doesn't answer.)
    const csp = (e) => { if (String(e.blockedURI || '').startsWith(to.replace(/^http/, 'ws'))) fail(failed('blocked')) }
    document.addEventListener('securitypolicyviolation', csp)
    let ws
    try { ws = new WebSocket(url) } catch { document.removeEventListener('securitypolicyviolation', csp); return reject(failed('blocked')) }
    ws.binaryType = 'arraybuffer'
    let state = null
    let session = null
    let over = false
    let inbox = Promise.resolve()
    let next = 1
    const streams = new Map()
    const fail = (e) => {
      if (over) return
      over = true
      document.removeEventListener('securitypolicyviolation', csp)
      clearTimeout(timer)
      ws.onopen = ws.onmessage = ws.onclose = null
      try { ws.close() } catch { /* closed */ }
      for (const s of streams.values()) s.no(e)
      streams.clear()
      if (!session) reject(e)
    }
    const timer = setTimeout(() => fail(failed(state ? 'noAnswer' : 'unreachable')), ms)
    let opened = false
    ws.onopen = () => { opened = true }
    ws.onclose = () => fail(failed(!opened ? 'unreachable' : state ? 'noAnswer' : 'unreachable'))
    const send = async (kind, id, body) => ws.send(await session.seal(pack(kind, id, body)))
    ws.onmessage = (e) => {
      inbox = inbox.then(async () => {
        if (over) return
        if (typeof e.data === 'string') {
          if (e.data[0] !== '{') return
          const m = JSON.parse(e.data)
          if (m.t === 'limit') return fail(failed('limit', String(m.text || 'Bridge AI\'s relay can\'t take this right now.').slice(0, 300)))
          if (m.t || state) return
          if (!m.host) return fail(failed('offline'))
          state = await phoneHello(device, pair, deviceName())
          ws.send(plainFrame(state.hello))
          return
        }
        if (!session) {
          const msg = readPlain(e.data)
          if (msg?.t === 'refuse') return fail(failed('refused', WHY[msg.why] || String(msg.why || 'refused')))
          let done
          try { done = await phoneFinish(state, device, msg, { hostKey, pair }) } catch { return fail(failed('unchecked')) }
          // (Pairing: always with the key it should have, said sealed; never one the relay picked.)
          if ((host || pair) && done.hostKey !== host) return fail(failed('unchecked'))
          // (A welcome with no device in it: it removed this phone, and says so next.)
          if (!msg.device) return fail(failed('refused', 'It removed this phone.'))
          session = done.session
          clearTimeout(timer)
          await send(K.ABOUT, 0, { name: deviceName() })
          resolve({
            hostKey: done.hostKey,
            close: () => fail(failed('closed')),
            request: (m, u, body) => new Promise((ok, no) => {
              if (over) return no(failed('closed'))
              const id = next++
              let head = null
              const parts = []
              const t = setTimeout(() => { streams.delete(id); no(failed('noAnswer')) }, 10000)
              streams.set(id, {
                no: (x) => { clearTimeout(t); no(x) },
                onHead: (x) => { head = x },
                onChunk: (c) => parts.push(c),
                onEnd: () => { clearTimeout(t); let j = null; try { j = JSON.parse(parts.map((c) => text(c)).join('')) } catch { /* not JSON */ } ok({ status: head?.s || 0, json: j }) },
                onError: (x) => { clearTimeout(t); no(failed('error', x)) },
              })
              const b = body ? utf8(JSON.stringify(body)) : null
              ;(async () => {
                await send(K.REQ, id, { m, u, h: [['content-type', 'application/json']], body: !!b })
                if (b) { await send(K.BODY, id, b); await send(K.END, id) }
              })().catch((x) => { streams.delete(id); clearTimeout(t); no(x) })
            }),
          })
          return
        }
        const { kind, id, body } = unpack(await session.open(e.data))
        if (kind === K.GONE) return fail(failed('refused', 'It removed this phone.'))
        if (kind === K.PING) return send(K.PONG, 0)
        const s = streams.get(id)
        if (!s) return
        if (kind === K.HEAD) s.onHead(json(body))
        else if (kind === K.BODY) s.onChunk(body.slice())
        else if (kind === K.END) { streams.delete(id); s.onEnd() }
        else if (kind === K.ERR) { streams.delete(id); s.onError(text(body)) }
      }).catch(() => fail(failed('unchecked')))
    }
  })
}

// The demo, Cloud agents and the phone's own tools, bundled in the apps (the Android app says what
// it has): the demo is Bridge AI on made-up agents; Cloud agents runs agents in the cloud with keys
// kept on this phone; Tools does what the phone can itself (PDFs, pictures, text, passwords), with
// no computer at all. All on the pairing and waiting screens alike, paired or not, whatever your
// computers are doing.
const bundledUis = native?.bundled || (() => { try { return JSON.parse(window.bridgeAndroid?.bundled?.() || '[]') } catch { return [] } })()
function offerDemo() {
  for (const el of document.querySelectorAll('.demo-try')) el.hidden = !bundledUis.includes('demo') || adding
  for (const el of document.querySelectorAll('.cloud-try')) el.hidden = !bundledUis.includes('cloud') || adding
  for (const el of document.querySelectorAll('.tools-try')) el.hidden = !bundledUis.includes('tools') || adding
  // (No computer to pair yet? is asked once: above Tools when it's offered, else above the demo.)
  for (const el of document.querySelectorAll('.demo-try-lead')) el.hidden = bundledUis.includes('tools') && !adding
}
const openBundled = (name) => (native ? native.post({ type: 'open', name }) : window.bridgeAndroid.openBundled(name))
for (const b of document.querySelectorAll('.demo-open')) b.onclick = () => openBundled('demo')
for (const b of document.querySelectorAll('.cloud-open')) b.onclick = () => openBundled('cloud')
for (const b of document.querySelectorAll('.tools-open')) b.onclick = () => openBundled('tools')
// The device's name on the card: Tools on This iPhone.
const thisDevice = /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : 'Phone'
for (const el of document.querySelectorAll('.tools-open-title')) el.textContent = `Tools on This ${thisDevice}`

// ---------- the phone's own tools, for Bridge AI ----------
// Bridge AI's frame runs the phone's own tools itself (src/phonetools), and asks the app, through
// this page, for what only the app can do: the scanner, reading text, cutting out a background,
// saving what a tool made, copying a password for 90 seconds, and on an iPhone reading a PDF's text
// and writing a picture as HEIC. Share (src/share/out.js) hands it what's shared from the phone too,
// and Android's app takes a big one a part at a time (part, then drop if it's cancelled). The app
// answers this page alone (its
// main frame), never a frame, so a frame's request goes through here: the iPhone's handler, which
// answers (webkit.messageHandlers.tools), or Android's channel (window.bridgeTools). Each says
// only what it was asked, and nothing leaves the phone. null where there's no app (a browser).
const toolsIos = native && window.webkit?.messageHandlers?.tools ? window.webkit.messageHandlers.tools : null
const toolsAndroid = typeof window.bridgeTools?.postMessage === 'function' ? window.bridgeTools : null
const toolsWaiting = new Map()
let toolsSeq = 0
if (toolsAndroid) {
  toolsAndroid.onmessage = (e) => {
    let m
    try { m = JSON.parse(e.data) } catch { return }
    const w = toolsWaiting.get(m.id)
    if (!w) return
    toolsWaiting.delete(m.id)
    if (m.error) w.no(new Error(m.error)); else w.ok(m.result)
  }
}
const TOOL_OPS = new Set(['caps', 'scan', 'ocr', 'pdftext', 'cutout', 'decode', 'heic', 'save', 'share', 'copy', 'part', 'drop'])
function phoneTools(op, args = {}) {
  if (!TOOL_OPS.has(op)) return Promise.reject(new Error('Not a tool the phone has'))
  const m = { ...(args && typeof args === 'object' ? args : {}), op }
  if (toolsIos) return toolsIos.postMessage(m)
  return new Promise((ok, no) => {
    const id = ++toolsSeq
    toolsWaiting.set(id, { ok, no })
    toolsAndroid.postMessage(JSON.stringify({ ...m, id }))
  })
}

// ---------- the apps' scanner ----------
// Their Scan the QR code, on the pairing screen here and for Bridge AI in the frame (bridgeRelay.scan:
// the phone's menu, and beside each place it takes a pairing link). pair(): what's scanned pairs as
// an opened pairing link does, asking first. link(): for Link a device, the app hands back what was
// scanned instead (bridge-scan), only a Bridge AI pairing link and only for the scan just asked for,
// and Bridge AI uses it as if it had been pasted. So a page can open the scanner and no more: what a
// scan does is what the person scanning points it at. In a browser there's none here, and Bridge AI
// uses the camera itself (src/scan.js).
const scanLink = native ? () => native.post({ type: 'scan', for: 'link' }) : typeof window.bridgeAndroid?.scanLink === 'function' ? () => window.bridgeAndroid.scanLink() : null
let scanned = null // link(): waiting for what the app scanned
addEventListener('bridge-scan', (e) => { const done = scanned; scanned = null; done?.(typeof e.detail?.link === 'string' ? e.detail.link : null) })
const scanner = native || window.bridgeAndroid
  ? {
      pair: () => (native ? native.post({ type: 'scan' }) : window.bridgeAndroid.scan()),
      link: scanLink && (() => new Promise((done) => { scanned?.(null); scanned = done; scanLink() })),
    }
  : null

// Pair another computer: the pairing screen, for a link (a code alone doesn't say which relay).
function addComputer() {
  adding = true
  clearTimeout(retryTimer)
  abandon()
  awayBanner(false)
  appShown = false
  frameTo('about:blank')
  linkOnly()
  $('pair').querySelector('h1').textContent = 'Add a computer'
  $('pair-err').hidden = true
  $('code').value = ''
  show('pair')
}
function linkOnly() {
  $('pair-how').textContent = 'Or paste the link from Copy link:'
  $('code').placeholder = 'https://…/#pair=…'
  $('code').style.textTransform = 'none'
}

// ---------- what you shared from another app (the apps) ----------
// Photos, files, links or words shared to Bridge AI from another app on the phone: the iPhone's share
// extension and Android's share target (mobile/). The app holds them in a folder of its own (the
// iPhone's taken out of the extension's shared container as soon as the app has them) until you
// send them or let them go, and gives them here: bridgeNative.shared as the page loads (iPhone),
// bridgeAndroid.shared() (Android), and bridgeShared(it) when more come while the page is open. It's
// { id, items: [{ n, kind: 'file' | 'text' | 'link', name, type, size, text }], left: [{ name, size,
// why }] }, left being what the phone didn't take (too big, too many). Bridge AI in the frame (from
// your computer: src/share) shows where they can go, reads each file from the app at
// /_relay/shared/<id>/<n> (a part at a time, with Range), and says when they've gone (done), so the
// app lets go of them. With no Bridge AI to show it (no computer paired yet, one that isn't
// answering, or Bridge AI there from before this), a card here says so, with Let Them Go, and Open in
// Tools where the app has the phone's own tools (bundled: src/phonetools), which take them there
// (src/share/OnPhone.jsx). With no computer paired the app opens those tools with them itself.
const SHARED_MAX = 100
const SHARED_ID = /^[A-Za-z0-9_-]{8,64}$/
const sharedText = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '')
function sharedOf(b) {
  if (!b || typeof b !== 'object' || !SHARED_ID.test(String(b.id || ''))) return null
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, SHARED_MAX).map((x, i) => ({
    n: Number.isSafeInteger(x?.n) ? x.n : i,
    kind: ['file', 'text', 'link'].includes(x?.kind) ? x.kind : 'file',
    name: sharedText(x?.name, 255) || 'file',
    type: sharedText(x?.type, 120) || 'application/octet-stream',
    size: Number.isSafeInteger(x?.size) && x.size >= 0 ? x.size : 0,
    text: sharedText(x?.text, 100000),
  })).filter((x) => x.kind === 'file' || x.text)
  const left = (Array.isArray(b.left) ? b.left : []).slice(0, SHARED_MAX).map((x) => ({ name: sharedText(x?.name, 255) || 'file', size: Number(x?.size) || 0, why: sharedText(x?.why, 40) || 'big' }))
  return items.length || left.length ? { id: b.id, items, left, from: sharedText(b.from, 80) || null } : null
}
const sharedSubs = new Set()
function sharedChanged() {
  for (const fn of [...sharedSubs]) { try { fn(shared) } catch { sharedSubs.delete(fn) } } // (a frame that's gone)
  sharedCard()
}
// The app: more shared while this page is open (it holds only the newest).
window.bridgeShared = (b) => {
  shared = sharedOf(b)
  sharedStuck = false
  sharedChanged()
  if (shared && appShown && !$('app').hidden) watchShared()
}
// Sent, or let go: the app deletes its copies.
function sharedDone(id) {
  if (!shared || shared.id !== id) return
  shared = null
  sharedStuck = false
  if (native) native.post({ type: 'shared-done', id })
  else window.bridgeAndroid?.sharedDone?.(id)
  sharedChanged()
}
// Bridge AI in the frame from before this doesn't take it: said, a while after it loaded.
let sharedTimer = 0
function watchShared() {
  clearTimeout(sharedTimer)
  sharedTimer = setTimeout(() => { if (shared && !sharedHeard && appShown && !$('app').hidden) { sharedStuck = true; sharedCard() } }, 8000)
}
const sharedApi = {
  get: () => shared,
  // fn(shared or null) each time it changes; the way to stop hearing it.
  subscribe: (fn) => { sharedHeard = true; if (sharedStuck) { sharedStuck = false; sharedCard() } sharedSubs.add(fn); return () => { sharedSubs.delete(fn) } },
  // Where Bridge AI reads file n of it (the app answers, never the relay or the computer).
  url: (n) => (shared ? `/_relay/shared/${shared.id}/${Math.max(0, Number(n) | 0)}` : null),
  done: (id) => sharedDone(id),
}
function sharedWhat(b) {
  const files = b.items.filter((x) => x.kind === 'file')
  if (b.items.length === 1) return b.items[0].kind === 'link' ? 'A link' : b.items[0].kind === 'text' ? 'Some words' : b.items[0].name
  if (files.length === b.items.length && files.every((x) => /^image\//.test(x.type))) return `${files.length} pictures`
  return files.length === b.items.length ? `${files.length} files` : `${b.items.length} things`
}
function sharedCard() {
  const el = $('shared')
  if (!el) return
  const showing = !!shared && ($('app').hidden || sharedStuck)
  el.hidden = !showing
  if (!showing) return
  const what = shared.items.length ? sharedWhat(shared) : 'Nothing'
  const name = thisComputer() === 'Your computer' ? 'your computer' : thisComputer()
  // (The phone's own tools take files: words and links go to a computer.)
  const tools = bundledUis.includes('tools') && shared.items.some((x) => x.kind === 'file')
  $('shared-tools').hidden = !tools
  $('shared-title').textContent = shared.items.length ? `${what} from another app` : 'Nothing could be taken from that app'
  const left = shared.left.length ? ` ${shared.left.length === 1 ? `${shared.left[0].name} was` : `${shared.left.length} files were`} too big to take from the phone (2 GB at most).` : ''
  $('shared-text').textContent = (sharedStuck
    ? `Bridge AI on ${name} can't take things shared from the phone yet. Update Bridge AI there, then share again${tools ? ', or open them in one of this phone\'s own tools' : ''}.`
    : !paired?.hostKey && !$('pair').hidden
      ? (tools ? 'Open them in one of this phone\'s own tools, or pair a computer to send them to it. They wait here meanwhile.' : 'Pair a computer to send them to it. They wait here meanwhile.')
      : `They wait here until Bridge AI on ${name} opens, then it asks where they go.`) + left
}
$('shared-go').onclick = () => { if (shared) sharedDone(shared.id) }
// The phone's own tools, with them (the app gives them to that page: it lets go of them once one
// of its tools has them, or you let them go there).
$('shared-tools').onclick = () => { if (shared) openBundled('tools') }
shared = sharedOf(native ? native.shared : (() => { try { return JSON.parse(window.bridgeAndroid?.shared?.() || 'null') } catch { return null } })())

// ---------- agents at work, on the lock screen (the apps) ----------
// Bridge AI tells this page about its agents (bridgeRelay.activity). While any are working or
// waiting on you, the Android app shows them on the lock screen, in a notification it keeps current.
// The ones that ran meanwhile stay on it as finished, until all are done.
// Not on an iPhone: iOS stops the app soon after it's left, so its card (a Live Activity) said how
// things were then, and the Mac it's paired with showed it in its menu bar, beside Bridge AI's own icon
// (mobile/LOCK-SCREEN-CARD.md). One left up goes here: the app takes down every card that isn't the
// named computer's, and puts up none for a state that's over.
if (native) native.post({ type: 'activity', state: { computer: '', working: 0, blocked: 0, finished: 0, agents: [], ended: true } })
const lock = { agents: new Map(), sent: '', session: undefined }
function activity(agents, view) {
  if (!apps?.activity || !Array.isArray(agents) || away) return // what it last sent isn't news
  const now = Date.now()
  // Another herdr session in view (view.session): the last one's agents are out of view, not
  // finished. They keep their place on the card as last seen, filed under their session (the same
  // pane ids name other agents now), and pick up again when that session is back in view.
  const session = view?.session ?? null
  if (lock.session !== undefined && session !== lock.session) {
    const next = new Map()
    for (const a of lock.agents.values()) {
      if (a.elsewhere) { next.set(a.id, a); continue } // (another computer's: not in a session here)
      const from = a.away || lock.session
      const bare = a.away ? a.id.slice(a.away.length + 1) : a.id
      if (from === session) next.set(bare, { ...a, id: bare, away: null })
      else next.set(`${from}/${bare}`, { ...a, id: `${from}/${bare}`, away: from })
    }
    lock.agents = next
  }
  lock.session = session
  const busy = (st) => st === 'working' || st === 'blocked'
  for (const a of agents) {
    const was = lock.agents.get(a.id)
    if (busy(a.status)) lock.agents.set(a.id, { id: a.id, name: String(a.name || 'Agent').slice(0, 60), status: a.status, since: was?.status === a.status ? was.since : now, ...(a.computer ? { elsewhere: true } : {}) })
    else if (was && was.status !== 'done') lock.agents.set(a.id, { ...was, status: 'done', since: now })
  }
  // Closed meanwhile.
  for (const [id, a] of lock.agents) if (!a.away && a.status !== 'done' && !agents.some((x) => x.id === id)) lock.agents.set(id, { ...a, status: 'done', since: now })
  const list = [...lock.agents.values()].map(({ away: _, ...a }) => a)
  const shown = (a) => { const { elsewhere: _, ...x } = a; return x }
  if (!list.length) return
  const count = (st) => list.filter((a) => a.status === st).length
  const order = { blocked: 0, working: 1, done: 2 }
  const c = computersAll().find((x) => x.relay === relay)
  // Agents on your other computers too (Bridge AI says which, and names each with its computer).
  const several = list.some((a) => a.elsewhere)
  const state = {
    computer: several ? 'Your computers' : c ? computerName(c) : 'Your computer',
    working: count('working'), blocked: count('blocked'), finished: count('done'),
    agents: list.sort((a, b) => order[a.status] - order[b.status] || a.since - b.since).slice(0, 4).map(shown),
    ended: !count('working') && !count('blocked'),
  }
  const key = JSON.stringify(state)
  if (key !== lock.sent) { lock.sent = key; apps.activity(state) }
  if (state.ended) lock.agents.clear() // the next one starts a new card
}

// Bridge AI's window once it has loaded, to be told something: not the blank one before it, nor one
// still loading, which hear nothing. Until then what's to be told waits for it (showApp, and its onload).
const upWindow = () => {
  try {
    const w = appShown && $('app').contentWindow
    return w && w.location.href !== 'about:blank' && w.document.readyState === 'complete' ? w : null
  } catch { return null }
}
// The lock screen card was tapped: show that agent.
let openOnLoad = null
let talkOnLoad = false
window.bridgeOpenAgent = (paneId) => {
  const w = upWindow()
  if (w) w.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } }))
  else openOnLoad = paneId
}
// Talk, listening at once (bridgeai://talk: a widget, the lock screen, a shortcut).
window.bridgeOpenTalk = () => {
  const w = upWindow()
  if (w) w.dispatchEvent(new CustomEvent('bridge-open-talk'))
  else talkOnLoad = true
}

// A notification was tapped (the phone apps, push/README.md): Bridge AI at what it's about, now or as
// it opens. Only an address of its own page's (/?agent=…).
let linkOnLoad = null
window.bridgeOpenLink = (url) => {
  if (typeof url !== 'string' || !/^\/(?:\?[^#]*)?$/.test(url)) return
  const w = upWindow()
  if (w) w.dispatchEvent(new CustomEvent('bridge-open-link', { detail: { url } }))
  else linkOnLoad = url
}
// Said while Bridge AI was loading, after it was sent to its address.
function sayLate() {
  const [link, agent, talk] = [linkOnLoad, openOnLoad, talkOnLoad]
  linkOnLoad = openOnLoad = null
  talkOnLoad = false
  if (link) window.bridgeOpenLink(link)
  else if (agent) window.bridgeOpenAgent(agent)
  else if (talk) window.bridgeOpenTalk()
}
// One of its buttons, on Android, where this phone's key for your computer is this page's (the iPhone
// app has it, and answers by itself). Its token goes to the computer, which types the answer if the
// agent still asks that; what came of it goes back to the app, and anything but a yes opens it.
window.bridgeAnswerNote = (id, token, url) => {
  const parts = []
  let status = 0
  const over = (r, how) => {
    const why = how === 'offline' && !paired?.hostKey ? 'unpaired' : how
    try { window.bridgeAndroid.noteAnswered(JSON.stringify({ id, ok: r?.ok === true, ...(why ? { why } : {}), ...(typeof r?.said === 'string' ? { said: r.said.slice(0, 200) } : {}) })) } catch { /* an app from before */ }
    if (r?.ok !== true) window.bridgeOpenLink(r?.url || url || '/')
  }
  const heard = {
    postMessage: (x) => {
      if (x.head) status = x.head.s
      else if (x.chunk) parts.push(text(new Uint8Array(x.chunk)))
      else if (x.end) {
        let r = null
        try { r = JSON.parse(parts.join('')) } catch { /* not an answer */ }
        // no: the computer's word that it wasn't taken. offline: it never went (whileAway), or unpaired: nor could
        // it, with this phone's pairing gone (removed on the computer, say). Neither: nobody here knows.
        if (status === 200 && r) over(r, r.ok === true ? null : 'no')
        else over(null, r?.offline ? 'offline' : status >= 400 && status < 500 ? 'no' : null)
      } else if (x.error) over(null)
    },
  }
  const ask = { m: 'POST', u: '/api/notify/answer', h: [['content-type', 'application/json']], body: utf8(JSON.stringify({ token: String(token) })) }
  // With no link to it, it never goes, and it says so: a question answered later may not be the same one.
  Promise.resolve(loaded).catch(() => {}).then(() => (paired?.hostKey ? ready() : Promise.reject(new Error('not paired'))))
    .then(() => tunnel(ask, heard), () => over(null, 'offline')).catch(() => over(null))
}

// ---------- the link ----------
let ws = null
let session = null
let paired = null // { device, hostKey, deviceId }
let code = null // a pairing code from the QR code or typed in
let waiting = null // a handshake in progress: { state, pair, resolve }
let holding = null // a welcome with no device: what the computer says next is waited for (onData)
const HOLD_MS = 3000
// After the link drops: again at once, then less and less often (the network coming back, or Bridge
// AI back on the screen, tries again straight away: check() below).
const FIRST_TRY = 250
const LAST_TRY = 10000
let backoff = FIRST_TRY
let retryTimer = null
let started = false // start() has read the pairing, or is reading it with the link on its way
let loaded = null // reading the pairing (start)
let asking = false // a pairing link's "Pair with …?" is up: the link to the relay comes up meanwhile, and the tap pairs
// The service worker while it's on its way (null once it's there, and in the iPhone app, which has
// none). What Bridge AI asks for goes through it, so Bridge AI waits for it (showApp); the link
// doesn't, and comes up meanwhile.
let worker = null
// One that isn't there WORKER_MS after Bridge AI should open (a browser can leave it installing for
// good): one the browser has made active is used all the same; otherwise the page says so, with Try
// again (which loads the page afresh), rather than staying blank, whenever Bridge AI would show (the
// link back after it dropped, too), and Bridge AI still opens if it comes meanwhile (slowWorker).
const WORKER_MS = 10000
let workerSlow = false // it wasn't there by then, and still isn't: said whenever Bridge AI would show
let slowShown = false // that's what the start screen says now
let readyWaiters = []
let appShown = false
let shown = 0 // each time Bridge AI is opened in the frame
let relayKeeps = false // this relay keeps notes for the computer (offline.js)
let away = false // showing what the computer last sent: it's offline, or the relay can't be reached
let unchecked = false // turned away, or answered with another key: said, and tried again (refused)
const streams = new Map() // id -> { onHead, onChunk, onEnd, onError }
let nextId = 1
let inbox = Promise.resolve()
let notes = Promise.resolve() // the relay's word about the notes it keeps, one at a time (onText)

// Wait for the link, unless the relay already said the computer is away (or it can't be reached).
const ready = (ms = away ? 0 : 15000) => (session ? Promise.resolve() : ws?.readyState === 1 && !hostOnline ? Promise.reject(new Error(offlineText())) : new Promise((ok, no) => {
  const w = { ok, no }
  readyWaiters.push(w)
  setTimeout(() => { readyWaiters = readyWaiters.filter((x) => x !== w); no(new Error(offlineText())) }, ms)
}))
// The pairing's gone, so there's no link to wait for.
const noLink = () => { for (const w of readyWaiters.splice(0)) w.no(new Error('This phone isn\'t paired with your computer any more.')) }
let hostSeen = null
let hostOnline = false
const offlineText = () => (silent ? 'Your computer isn\'t answering right now.' : hostOnline ? 'Reconnecting to your computer…' : hostSeen ? `Your computer is offline (since ${new Date(hostSeen).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}).` : 'Your computer isn\'t connected to the relay right now.')

// Bridge AI's hosted relay turned this phone away for now: the computer's Bold Bridge account has
// used its allowance (its 8-hour window, or its week), the whole relay has carried all it can today,
// too much at once, as many phones and tabs connected as it takes, the account is stopped, or it's
// switched off. Until then, no trying again.
let limited = { until: 0 }
const OWN = 'For no limits, put the relay on your own Cloudflare account (Settings › Devices & Access › Phone, on the computer).'
function onLimit(m) {
  const until = Math.min(Math.max(Number(m.until) || 0, Date.now() + 3000), Date.now() + 8 * 24 * 3600000)
  const text = m.why === 'window'
    ? `This computer's Bold Bridge account has used its allowance on Bridge AI's relay for now. It resets at ${when(until)}. ${OWN}`
    : m.why === 'week'
      ? `This computer's Bold Bridge account has used this week's allowance on Bridge AI's relay. It resets on ${when(until)}. ${OWN}`
      : m.why === 'all'
        ? `Bridge AI's relay has carried all it can today, for every computer on it. It starts again at ${when(until)}. For no limits, put the relay on your own Cloudflare account (Settings › Devices & Access › Phone, on the computer), or use Tailscale.`
        : String(m.text || 'Bridge AI\'s relay can\'t take this right now.').slice(0, 300)
  const title = { window: 'Relay allowance used for now', week: 'Relay allowance used this week', all: 'Daily limit reached', off: 'Bridge AI\'s relay is off', phones: 'Too many connected', suspended: 'Account suspended', relay: 'No relay on this account', deleted: 'Account deleted', token: 'Not signed in on the computer' }[m.why] || 'One moment…'
  limited = { why: m.why, text, until, title }
  if (appShown) bar(text, true)
  else if (!asking) waitScreen(title, text, false) // (asking: said once you tap Pair)
}

function bar(msg, off) {
  clearTimeout(barTimer)
  $('bar').hidden = !msg
  $('bar').classList.toggle('off', !!off)
  $('bar').classList.remove('ok', 'brief', 'go')
  $('bar-text').textContent = msg || ''
  $('bar-go').hidden = true
}
// A moment's news (what became of a message), unless something lasting is showing.
let barTimer = null
function notice(msg, ok) {
  if (!$('bar').hidden && !$('bar').classList.contains('brief')) return
  bar(msg, !ok)
  $('bar').classList.add('brief')
  $('bar').classList.toggle('ok', !!ok)
  barTimer = setTimeout(() => bar(null), ok ? 6000 : 12000)
}

// ---------- while your computer is offline ----------
const when = (t) => new Date(t).toLocaleString([], new Date(t).toDateString() === new Date().toDateString() ? { hour: 'numeric', minute: '2-digit' } : { weekday: 'short', hour: 'numeric', minute: '2-digit' })
function awayBanner(on = true) {
  away = on
  document.body.classList.toggle('away', on)
  $('away').hidden = !on || $('app').hidden // over Bridge AI only, not a start screen
  try { $('app').contentDocument.documentElement.classList.toggle('bridge-saved', on) } catch { /* not loaded */ }
  if (!on) return
  bar(null)
  const relayDown = ws?.readyState !== 1 || !heardStatus
  $('away-title').textContent = unchecked ? `Can't connect to ${thisComputer() === 'Your computer' ? 'your computer' : thisComputer()}: the answer through the relay couldn't be checked.` : silent ? `${thisComputer()} isn't answering.` : relayDown ? 'Can\'t reach your relay right now.' : hostSeen ? `${thisComputer()} has been offline since ${when(hostSeen)}.` : `${thisComputer()} is offline.`
  $('away-text').textContent = `Showing what it last sent. Messages you send ${relayKeeps && !relayDown && !silent ? 'go out when it\'s back' : 'wait on this phone until it\'s back'}.`
  // The way to your other computers, Cloud Agents and the demo, in the apps.
  $('away-more').hidden = !others().length && !bundledUis.length
  awayMore()
}
$('away-more').onclick = () => whyWaiting()
// ...and, with another of your computers on, a button straight to it.
let awayTimer = null
function awayMore() {
  // (Asked again every few seconds while the banner is up: one of them may come on meanwhile.)
  clearTimeout(awayTimer)
  if (away && others().length) awayTimer = setTimeout(awayMore, 10000)
  const on = others().find((c) => otherState(c.relay, 10000)?.online)
  $('away-open').hidden = !on
  if (on) {
    $('away-open').textContent = `Open ${computerName(on)}`
    $('away-open').onclick = () => openComputer(on.relay)
  }
  document.body.style.setProperty('--away', `${$('away').offsetHeight}px`)
}
// Open Bridge AI from what this phone kept, if it kept it.
async function openSaved() {
  if (!paired?.hostKey || adding || !(await offline.hasCopy())) return false
  awayBanner()
  showApp()
  return true
}
// Back: the app asks for everything again (its polls listen for this), and what waited goes out.
function backOnline() {
  if (away) {
    awayBanner(false)
    try { $('app').contentWindow.dispatchEvent(new Event('bridge-settings')) } catch { /* not loaded */ }
  }
  offline.online().catch(() => {})
  // A new link: the computer may have started again on a new version (an update ends that way).
  fresh().catch(() => {})
}
const clip = (s) => (s.length > 40 ? `${s.slice(0, 40)}…` : s)
offline.use({
  relay: () => relay,
  pairing: () => paired,
  send: (obj) => { if (!relayKeeps || ws?.readyState !== 1) return false; ws.send(JSON.stringify(obj)); return true },
  call,
})
offline.subscribe((done) => {
  if (!appShown || !done.length) return
  const failed = done.filter((it) => it.state === 'failed')
  if (failed.length) notice(`"${clip(failed[0].text)}" wasn't delivered: ${failed[0].whyText}.`)
  else notice(done.length === 1 ? 'Your message was delivered.' : `${done.length} messages were delivered.`, true)
})

let heard = 0 // when the connection last brought anything
let since = 0 // when it was opened
let pongs = false // the relay answers a ping (one from before that doesn't can't be checked)
let pongAt = 0 // when it last did
let probe = null // a check of the connection under way
function connect() {
  clearTimeout(retryTimer)
  if (adding) return
  if (ws && ws.readyState <= 1) return
  // One still closing (it hadn't said so: an iPhone back from the background) is let go first, with
  // its session: kept, what was sealed for it went out on the new connection, which the computer
  // couldn't open, so it ended that one too.
  if (ws) abandon()
  const sock = new WebSocket(`${relay.replace(/^http/, 'ws')}/_relay/link`)
  ws = sock
  sock.binaryType = 'arraybuffer'
  relayKeeps = false
  heard = since = Date.now()
  heardStatus = false
  sock.onopen = () => { heard = Date.now(); try { sock.send('ping') } catch { /* closing */ } }
  // One message at a time, in order: a response's pieces must reach the app in sequence.
  sock.onmessage = (e) => {
    heard = Date.now()
    if (e.data === 'pong') { pongs = true; pongAt = Date.now(); return } // the relay's answer to a ping
    inbox = inbox.then(() => (ws !== sock ? null : typeof e.data === 'string' ? onText(JSON.parse(e.data)) : onData(e.data))).catch(fail)
  }
  sock.onclose = (e) => { if (ws === sock) lost(e.code) }
}

function lost(code) {
  // Bridge AI's hosted relay said to wait (a limit, or it's switched off): until then.
  if (limited.until > Date.now()) {
    dropSession(limited.text)
    retryTimer = setTimeout(connect, limited.until - Date.now() + Math.random() * 3000)
    return
  }
  dropSession(offlineText())
  retryTimer = setTimeout(connect, code === 4001 ? 300 : backoff)
  backoff = Math.min(backoff * 2, LAST_TRY)
  // The relay can't be reached (no signal?), after a few tries: what this phone kept, or the
  // start screen saying so.
  if (backoff >= 4000 && code !== 4001) { if (away) awayBanner(); else if (!appShown && paired?.hostKey) notThere() }
}

// Done with this connection, without waiting to hear that it closed: one that died can take minutes
// to say so.
function abandon(msg) {
  const sock = ws
  ws = null
  clearTimeout(probe)
  probe = null
  if (sock) {
    sock.onopen = sock.onmessage = sock.onclose = null
    try { sock.close() } catch { /* closed */ }
  }
  dropSession(msg)
}
function reconnect() {
  abandon(offlineText())
  backoff = FIRST_TRY
  connect()
}

// Is the link still there? A connection can die without a word (the phone slept, or moved to another
// network) and the browser may take minutes to notice, while every request waits on it. So when
// Bridge AI is back on the screen or the network changes, every so often while it's open, and when an
// answer is slow, this pings the relay, which answers at once. No answer: a new connection, now.
// Back on the screen or on the network (`now`) with no connection: one straight away, not at the next
// try. Back on the network ('online') with one still on its way: it began without a network, so
// another straight away too (that one failing a moment later had the next try wait up to 10 s).
const PROBE_MS = 5000
function check(now) {
  if (!started || adding || !relay || limited.until > Date.now()) return
  if (!ws || ws.readyState >= 2) { if (now) { backoff = FIRST_TRY; connect() } return }
  if (ws.readyState === 0) { if (now === 'online' || Date.now() - since > PROBE_MS) reconnect(); else if (now) backoff = FIRST_TRY; return }
  if (!pongs || probe) return
  const sock = ws
  const at = Date.now()
  try { sock.send('ping') } catch { reconnect(); return }
  probe = setTimeout(() => { probe = null; if (ws === sock && heard < at) reconnect() }, PROBE_MS)
}
addEventListener('online', () => check('online'))
addEventListener('pageshow', (e) => { if (e.persisted) check(true) })
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { check(true); if (Date.now() - fromComputer > 2000) askComputer() } })
setInterval(() => { if (document.visibilityState === 'visible') check() }, 20000)

// Is the computer itself still there? The relay answers the pings above, but a computer whose network
// went without a word (Wi-Fi off, a lid closed on the move) can look connected to its relay for a
// while, and everything asked of it waited. So the phone asks the computer, through the link (PING):
// when it's heard nothing from it for a while with Bridge AI on the screen, or something asked has
// had no word back. No answer while the relay still answers: it isn't answering (the banner, with
// your other computers a tap away), and the phone keeps trying. No answer from the relay either: this
// phone's own connection went, and it's only replaced. A computer from before this doesn't answer
// PING, and its welcome says so.
const IDLE_ASK_MS = 6000 // nothing from the computer this long: ask
const SLOW_MS = 3000 // something asked of it with no word back this long: ask now
const ANSWER_MS = 4000 // no answer this long: it isn't there
const HELLO_MS = 5000 // no welcome this long, on a connection its relay just answered: ask the relay again
let answers = false // the computer answers PING
let fromComputer = 0 // when it last sent anything on this link
let unanswered = 0 // when something went to it with nothing back since
let asked = null // a PING out: its timer
let askedAt = 0
let silent = false // it stopped answering, though its relay may not know yet
let helloTimer = null
function heardComputer() {
  fromComputer = Date.now()
  unanswered = 0
  clearTimeout(asked)
  asked = null
}
function askComputer() {
  if (!session || !answers || asked) return
  askedAt = Date.now()
  asked = setTimeout(notAnswering, ANSWER_MS)
  send(K.PING, 0).catch(() => {})
  if (pongs) try { ws.send('ping') } catch { /* closing */ }
}
function notAnswering() {
  asked = null
  silent = !pongs || pongAt >= askedAt
  reconnect()
}
setInterval(() => {
  if (!session || !answers || asked || document.visibilityState !== 'visible') return
  const now = Date.now()
  if (now - fromComputer > IDLE_ASK_MS || (unanswered && now - unanswered > SLOW_MS)) askComputer()
}, 1000)

// The relay's own messages: whether your computer is there, or about the notes it keeps.
async function onText(m) {
  await loaded // this phone's pairing, read while the link came up (start)
  if (m.t === 'limit') return onLimit(m)
  // What the relay says about the notes it keeps is kept on this phone (IndexedDB), in order, but
  // not ahead of the link: the computer's welcome, which comes right after, doesn't wait for it.
  if (m.t) { notes = notes.then(() => offline.fromRelay(m)).catch((e) => console.error(e)); return }
  if (m.q === 1 && !relayKeeps) { relayKeeps = true; offline.relayReady().catch(() => {}) }
  return onStatus(m)
}

async function onStatus(st) {
  hostOnline = !!st.host
  hostSeen = st.seen || hostSeen
  heardStatus = true
  if (asking) return // the tap pairs, or says it's offline
  if (!st.host) {
    silent = false
    dropSession(offlineText()) // with Bridge AI showing, the banner
    if (!appShown) await notThere()
    else if (!$('wait').hidden) whyWaiting() // on the start screen from the banner
    return
  }
  await handshake()
}

// ---------- when the computer isn't there ----------
// Opening Bridge AI, this computer is offline, its relay can't be reached, or it doesn't answer. The
// start screen says which within a few seconds, never just "Connecting…", with your other computers
// (in the apps), what this phone kept of it, Cloud Agents and the demo, and keeps trying meanwhile:
// once it's back, Bridge AI opens. With no other computer to go to, what it last sent opens by itself
// instead, under a banner whose Start screen leads here.
let heardStatus = false // the relay has said whether the computer is there, on this connection
const STUCK_MS = 5000
let stuckTimer = null
function watchStart() {
  clearTimeout(stuckTimer)
  stuckTimer = setTimeout(() => {
    if (appShown || session || adding || !$('pair').hidden || limited.until > Date.now()) return
    if (heardStatus && !hostOnline) return // said so already (onStatus)
    if (heardStatus || !paired?.hostKey) whyWaiting()
    else notThere()
  }, STUCK_MS)
}
async function notThere() {
  if (paired?.moved || others().length || !(await openSaved())) whyWaiting()
}
function whyWaiting() {
  // It moved, and this phone followed it (or was told so, sealed): that, whatever this address says.
  if (paired?.moved && !adding) return movedAway(paired.moved)
  const name = thisComputer()
  const it = name === 'Your computer' ? 'your computer' : name
  if (unchecked) waitScreen(`Can't connect to ${it}`, uncheckedText(), true)
  else if (heardStatus && !hostOnline) {
    // Offline for a day or more: it may have moved to another relay, or stopped using this one,
    // while this phone was away (it says so to a phone that's connected, and at this address for two
    // weeks after a move). So that's said too, with Pair again.
    const long = !!hostSeen && Date.now() - hostSeen > LONG_GONE
    waitScreen(`${name} is offline`, `${hostSeen ? `Offline since ${when(hostSeen)}. ` : ''}It opens here as soon as it's back on, with Bridge AI running.${long ? ` If it moved to another relay or stopped using this one, pair this phone with it again: ${pairHow(it)}` : ''}`, true)
    $('pair-again').hidden = !long
  } else if (heardStatus) waitScreen(`${name} isn't answering`, 'It\'s online, but hasn\'t answered yet. Bridge AI keeps trying.', true)
  else {
    waitScreen(`Can't reach ${it}`, 'Its relay doesn\'t answer: check this phone\'s connection. Bridge AI keeps trying.', true)
    // Bridge AI's relay answers that this address isn't there any more: the computer moved to
    // another relay, or stopped using this one (it removes the address then).
    addressGone().then((gone) => {
      if (!gone || $('wait').hidden || heardStatus) return
      waitScreen(`${name} isn't at this address any more`, `It moved to another relay, or stopped using this one. To use it here again, pair this phone with it: ${pairHow(it)}`, true)
      $('pair-again').hidden = false
    })
  }
}
const LONG_GONE = 24 * 3600 * 1000
const pairHow = (it) => `on ${it}, click Pair a device in Settings, and scan its code ${apps ? 'here, with Add a computer' : 'with this phone\'s camera'}.`
// Whether this page's relay says its address is gone (Bridge AI's relay answers 404 for an address
// it removed). Only where the page is at the relay's own address (a browser, the Android app).
async function addressGone() {
  if (native || relay !== location.origin) return false
  const r = await fetch('/_relay/health', { cache: 'no-store' }).catch(() => null)
  return r?.status === 404
}
$('pair-again').onclick = () => {
  if (apps) return addComputer()
  $('pair').querySelector('h1').textContent = 'Pair with your computer'
  $('pair-err').hidden = true
  show('pair')
}
$('saved-open').onclick = () => openSaved()

// The start screen on request (Bridge AI's menu, bridgeRelay.start): with this computer there, a
// way back to it; without, why not.
function startScreen() {
  if (!session) return whyWaiting()
  const name = thisComputer()
  const it = name === 'Your computer' ? 'your computer' : name
  waitScreen(`Connected to ${it}`, '', false)
  $('app-open').textContent = `Back to ${it}`
  $('app-open').hidden = false
}
$('app-open').onclick = () => showApp()

async function handshake() {
  if (!paired && !code) return show('pair')
  if (!paired) paired = { device: await newKey(!!native) } // the app has to be able to write it to the Keychain
  const pair = paired.hostKey ? null : splitCode(code)
  const state = await phoneHello(paired.device, pair, deviceName())
  // moved: this page follows the computer's sealed word that its key here was replaced when this
  // phone followed it to another relay (MOVE again), so it's told that rather than turned away.
  state.hello.moved = 1
  waiting = { state, pair }
  ws.send(plainFrame(state.hello))
  // No welcome: the computer isn't answering, though its relay says it's there. A new connection
  // in a moment asks the relay again (which lets go of a computer that's gone quiet).
  clearTimeout(helloTimer)
  const sock = ws
  helloTimer = setTimeout(() => {
    if (ws !== sock || !waiting) return
    silent = true
    abandon(offlineText())
    retryTimer = setTimeout(connect, backoff)
    backoff = Math.min(backoff * 2, LAST_TRY)
  }, HELLO_MS)
}

async function onData(buf) {
  if (waiting) {
    const msg = readPlain(buf)
    const { state, pair } = waiting
    waiting = null
    if (msg?.t === 'refuse') return refused(msg.why)
    let done
    try { done = await phoneFinish(state, paired.device, msg, { hostKey: paired.hostKey, pair }) } catch (e) { return refused(paired.hostKey ? 'not-checked' : e.message) }
    clearTimeout(helloTimer)
    session = done.session
    linkChanged()
    // First, sealed: what this phone says about itself (the computer believes nothing in the clear).
    send(K.ABOUT, 0, { name: deviceName() }).catch(() => {})
    answers = msg.ping === 1
    silent = false
    unchecked = false
    heardComputer()
    backoff = FIRST_TRY
    if (!paired.hostKey) {
      paired = { device: paired.device, hostKey: done.hostKey, code, pairedAt: Date.now() }
      await pairing.set(paired)
      if (!native) { ownPaired = true; try { localStorage.removeItem(CURRENT) } catch { /* as it is */ } }
      code = null
      if (location.hash) history.replaceState(null, '', location.pathname + location.search)
      if (isIOS && !standalone) { show('home'); return }
    }
    // A welcome with no device in it: the computer let this phone in only to tell it something,
    // sealed, which comes next (it was removed: GONE; or its key here was replaced when it followed
    // the computer to another relay: MOVE again). Bridge AI isn't opened for that, so nothing of it
    // starts loading only to be cut off. Anything else from the computer opens it, as does nothing
    // within a few seconds (the relay could take device out of a welcome): asked with a PING.
    if (!msg.device) {
      const s = session
      holding = setTimeout(() => { if (session === s) opened() }, HOLD_MS)
      send(K.PING, 0).catch(() => {})
      return
    }
    opened()
    return
  }
  if (!session) return
  let plain
  try { plain = await session.open(buf) } catch { ws.close(4002, 'bad record'); return }
  const { kind, id, body } = unpack(plain)
  heardComputer()
  if (kind === K.GONE) return removedThere()
  if (kind === K.MOVE) { let m = null; try { m = json(body) } catch { /* not that */ } return moved(m) }
  // Anything else: a session for using it. Bridge AI opens, if it was held (above); and this pairing
  // still works here (the computer is back at this address, or this phone never finished pairing at
  // the new one), so what was kept about the move no longer holds. (At the address it moved from,
  // MOVE comes first, and is kept again.)
  if (holding) opened()
  if (paired?.moved) forgetMoved()
  if (kind === K.PING) return send(K.PONG, 0)
  if (kind === K.PONG) return
  const s = streams.get(id)
  if (!s) return
  if (kind === K.HEAD) s.onHead?.(json(body))
  else if (kind === K.BODY) s.onChunk?.(body.slice())
  else if (kind === K.END) { streams.delete(id); s.onEnd?.() }
  else if (kind === K.ERR) { streams.delete(id); s.onError?.(text(body)) }
  else if (kind === K.WS_OPENED) s.onOpen?.()
  else if (kind === K.WS_MSG) s.onMessage?.(body[0] === 1 ? text(body.subarray(1)) : body.slice(1).buffer)
  else if (kind === K.WS_CLOSE) { streams.delete(id); s.onClose?.(json(body)) }
}

// Connected: Bridge AI opens (or comes back), and what waited for the link goes.
function opened() {
  clearTimeout(holding)
  holding = null
  // (Android's list is of its own sites: one reached through this page isn't one of them.)
  if (!elsewhere()) apps?.paired()
  // Your other computers linked with this one, each through its own relay: a little after Bridge AI
  // opens, so it doesn't wait on them.
  syncSoon(2500)
  for (const w of readyWaiters.splice(0)) w.ok()
  bar(null)
  showApp()
  backOnline()
}

// A code that didn't work gets one answer, whatever was wrong with it (a computer from before
// said which).
const BAD_CODE = 'That code didn\'t work: it may be mistyped, used or expired. Make a new one on the computer (Pair a device).'
const WHY = {
  'not-paired': 'Your computer doesn\'t know this phone. Pair it with a code from Pair a device on the computer.',
  'code-expired': BAD_CODE,
  'wrong-code': BAD_CODE,
  unsupported: 'Update Bridge AI on your computer, then try again.',
}
// Turned away. Pairing with a code: why, on the pairing screen. Paired already: the refusal came in
// the clear, or with a key that isn't your computer's, and the relay could have sent either, so it
// changes nothing kept (the pairing, what waits to go out): it says so and keeps trying. Only your
// Forget, or your computer saying so sealed (removedThere), unpairs this phone.
const uncheckedText = () => `The answer through the relay couldn't be checked, so nothing on this phone was changed. Bridge AI keeps trying. If ${thisComputer() === 'Your computer' ? 'your computer' : thisComputer()} was set up again or moved to another relay, scan a new code from it to pair again.`
async function refused(why) {
  dropSession()
  clearTimeout(helloTimer)
  if (paired?.hostKey) {
    unchecked = true
    if (appShown && !$('app').hidden && !paired.moved) bar(uncheckedText(), true)
    else whyWaiting()
    // Its connection is let go (the relay may hold it open), and another tried in a while.
    abandon()
    retryTimer = setTimeout(connect, backoff)
    backoff = Math.min(backoff * 2, LAST_TRY)
    return
  }
  awayBanner(false)
  bar(null)
  paired = null
  code = null
  appShown = false
  frameTo('about:blank') // stop the app asking for things it can no longer get
  show('pair')
  $('pair-err').hidden = false
  $('pair-err').textContent = WHY[why] || why
}
// Your computer removed this phone, and said so sealed (GONE): the pairing goes, and what this
// phone kept for it. (why: what to say instead, when it forgot it another way.)
async function removedThere(why) {
  const name = thisComputer() === 'Your computer' ? 'your computer' : thisComputer()
  // One reached through this page: it goes from here, and this page shows its own computer again,
  // saying why.
  if (elsewhere()) {
    dropSession()
    abandon()
    await dropHanded(relay)
    sayNext(why || `This phone was removed on ${name}. To use it there again, pair it with a new code from Pair a device there.`)
    try { localStorage.removeItem(CURRENT) } catch { /* as it is */ }
    location.replace(`${location.origin}/`)
    return
  }
  dropSession()
  abandon()
  awayBanner(false)
  bar(null)
  await pairing.del()
  await offline.clear()
  paired = null
  noLink()
  code = null
  unchecked = false
  appShown = false
  frameTo('about:blank')
  show('pair')
  $('pair-err').hidden = false
  $('pair-err').textContent = why || `This phone was removed on ${name}. To use it again, pair it with a new code from Pair a device there.`
}

// ---------- your computer moved to another relay, or forgot this phone ----------
// Said only by the computer itself, sealed (MOVE): the relay can't say it, and the new address still
// has to answer with the computer's own key before anything goes there. Moved (Bridge AI's relay,
// your own Cloudflare): this phone follows it at once, still paired. The iPhone app takes its
// pairing there, key and all; a browser or the Android app keeps a key per address (each relay is a
// site of its own), so it pairs there again with the code made for this phone alone (link): a tap.
// Forgot (you stopped using the relay on it): the pairing goes, and the pairing screen says why,
// with how to pair again.
let moving = false
const relayOrigin = (u) => { try { const x = new URL(String(u || '')); return x.protocol === 'https:' || (x.protocol === 'http:' && (x.hostname === '127.0.0.1' || /\.localhost$/i.test(x.hostname))) ? x.origin : null } catch { return null } }
async function moved(m) {
  const name = String(m?.name || '').trim().slice(0, 60) || (thisComputer() === 'Your computer' ? 'your computer' : thisComputer())
  if (m?.forgot) return removedThere(`${name} stopped using its relay, so it forgot this phone. To use it again: on ${name}, set up the phone in Settings › Devices & Access › Phone, click Pair a device, and scan its code ${apps ? 'here (Add a computer)' : 'with this phone\'s camera'}.`)
  const to = relayOrigin(m?.url)
  // This phone followed it before and was paired there with a new key, so the key here isn't this
  // phone's any more (again): not followed by itself, but said, with the way on (movedAway).
  if (m?.again) {
    if (!to) return
    const was = { url: to, name: m.name ? name : null, hosted: !!m.hosted }
    await keepMoved(was)
    dropSession()
    abandon()
    awayBanner(false)
    bar(null)
    appShown = false
    frameTo('about:blank')
    return movedAway(was)
  }
  const link = (() => { try { const l = new URL(String(m?.link || '')); return relayOrigin(l.href) === to && /[#&]pair=/.test(l.hash) ? l.href : null } catch { return null } })()
  if (!to || to === relay || moving) return
  moving = true
  // One reached through this page: it pairs there with the code made for this phone alone, here, as
  // the same phone (its key here goes along), and shows it there.
  if (elsewhere()) return movedHere(to, link, name, m)
  const where = m.hosted ? 'Bridge AI\'s relay' : 'its own relay'
  if (!native && !link) { moving = false; return waitScreen(`${name} moved to ${where}`, `Pair this phone with it there: on ${name}, open Settings › Devices & Access › Phone, click Pair a device, and scan its code.`, false) }
  dropSession()
  abandon()
  awayBanner(false)
  bar(null)
  appShown = false
  frameTo('about:blank')
  waitScreen(`${name} moved to ${where}`, native ? 'Following it there…' : 'Following it there: pair this phone with it there, one tap.', false)
  const from = relay
  if (native) {
    // The pairing, kept under the new address; the old one let go; and the app opened there.
    const keep = native.pairing
    native.post({ type: 'relay', url: to })
    if (keep) native.post({ type: 'keep', pairing: keep })
    if (m.name) native.post({ type: 'name', name })
    native.post({ type: 'forget', url: from })
    native.post({ type: 'switch', url: to })
    return
  }
  // A browser or the Android app keeps its pairing here, at the address it leaves: what the
  // computer said goes with it, for when this page is opened here again (movedAway).
  await keepMoved({ url: to, name: m.name ? name : null, hosted: !!m.hosted })
  if (android) android.pair(link)
  else location.href = link
}

async function movedHere(to, link, name, m) {
  const where = m.hosted ? 'Bridge AI\'s relay' : 'its own relay'
  dropSession()
  abandon()
  awayBanner(false)
  bar(null)
  appShown = false
  frameTo('about:blank')
  waitScreen(`${name} moved to ${where}`, 'Following it there…', false)
  const was = relay
  const h = handedHere.find((x) => x.relay === was)
  try {
    if (!link || !h) throw new Error('no code')
    const code = normCode(new URLSearchParams(new URL(link).hash.slice(1)).get('pair'))
    const l = await shortLink(to, { device: paired.device, pair: splitCode(code), host: paired.hostKey })
    l.close()
    await store.set(pairingKey(to), { ...paired, hostKey: l.hostKey, pairedAt: Date.now() })
    await store.del(pairingKey(was)).catch(() => {})
    await offline.clearFor(was).catch(() => {})
    handedHere = handedHere.map((x) => (x.relay === was ? { ...x, relay: to } : x))
    await keepHandedList()
    openComputer(to)
  } catch {
    // Not followed (no code came, or it didn't take): it goes from here, and the computer that handed
    // it hands it again at its new address (its link to that computer follows it there).
    await dropHanded(was)
    sayNext(`${name} moved to ${where}. This phone reaches it there once ${h?.viaName || 'the computer it came through'} hands it on again, in a moment.`)
    openComputer(location.origin)
  }
}

// What the computer said, sealed, about where it went, kept with this phone's pairing at the address
// it left (a browser, the Android app: the iPhone app takes its pairing along instead). Opened here
// again, this page says so, with the way on, whether or not the computer is still here to say it.
// Only the computer's sealed word (MOVE) keeps it; the relay's word changes nothing kept. It goes
// once this pairing works here again.
async function keepMoved(m) {
  if (native || !paired?.hostKey) return
  paired = { ...paired, moved: { ...m, at: Date.now() } }
  await pairing.set(paired).catch(() => {})
}
function forgetMoved() {
  if (!paired?.moved) return
  const { moved: _, ...rest } = paired
  paired = rest
  pairing.set(paired).catch(() => {})
}
// The way on: its new address, where this page goes as any page does (the page there trusts only
// an answer with the key it keeps for the computer, or a new code), or Pair again. Moved back to
// this address since: pair again here.
function movedAway(m) {
  const name = m.name || thisComputer()
  const it = m.name || (thisComputer() === 'Your computer' ? 'your computer' : thisComputer())
  if (m.url === relay) {
    waitScreen(`Pair this phone with ${it} again`, `This phone followed ${it} to another relay and was paired with it there, which replaced its pairing at this address. ${name} is back at this address, so pair it again here: ${pairHow(it)}`, true)
  } else {
    const host = (() => { try { return new URL(m.url).host } catch { return m.url } })()
    waitScreen(`${name} moved to ${m.hosted ? 'Bridge AI\'s relay' : 'its own relay'}`, `This phone's pairing at this address no longer works. ${name} is at ${host} now: open it there. If this phone isn't paired with it there yet, pair it again: ${pairHow(it)}`, true)
    // In the apps, only a computer they list (Add a computer pairs another).
    const open = apps ? apps.list().some((c) => c.relay === m.url) : true
    $('moved-open').hidden = !open
    $('moved-open').onclick = () => (apps ? apps.open(m.url) : (location.href = `${m.url}/`))
  }
  $('retry').hidden = true // (the computer said where it is: nothing to try here)
  $('pair-again').hidden = false
}

// Whether the computer can be reached, for what's going on in Bridge AI's page (a conversation: src/voice/link.js).
const linkSubs = new Set()
function linkChanged() { for (const f of [...linkSubs]) try { f() } catch { linkSubs.delete(f) /* its page is gone */ } }
function dropSession(msg) {
  session = null
  linkChanged()
  waiting = null
  clearTimeout(holding)
  holding = null
  for (const [, s] of [...streams]) {
    if (s.onLost) s.onLost(msg || 'Connection lost')
    else { s.onError?.(msg || 'Connection lost'); s.onClose?.({ c: 1006, r: 'connection lost' }) }
  }
  streams.clear()
  clearTimeout(asked)
  asked = null
  if (msg && appShown && !$('app').hidden) { if ((!hostOnline || silent) && paired?.hostKey) awayBanner(); else bar(msg, !hostOnline) }
}

function fail(e) { console.error(e); try { ws?.close(4002, 'error') } catch { /* closed */ } }

// Sealed records go out in the order they were sealed.
let outbox = Promise.resolve()
function send(kind, id, body) {
  const s = session
  if (!s) return Promise.reject(new Error(offlineText()))
  if (!unanswered && kind !== K.PONG && kind !== K.PING && kind !== K.MORE && kind !== K.CANCEL && kind !== K.ABOUT) unanswered = Date.now()
  const p = outbox.then(async () => { const rec = await s.seal(pack(kind, id, body)); if (session === s) ws.send(rec) })
  outbox = p.catch(() => {})
  return p
}

// ---------- requests from the service worker (or the iPhone app) ----------
const gzip = typeof DecompressionStream === 'function' // can unpack what comes compressed
navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'fetch') tunnel(e.data, e.ports[0]) })
navigator.serviceWorker?.startMessages?.()

// The iPhone app's side: it calls this for each request, and gets the answer back in pieces.
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s) }
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const cancels = new Map() // the app's request id -> cancel
window.bridgeTunnel = (rid, { m, u, h, body }) => {
  const port = {
    postMessage: (x) => native.post({ type: 'res', id: rid, ...(x.chunk ? { chunk: b64(new Uint8Array(x.chunk)) } : x) }),
    set onmessage(fn) { cancels.set(rid, () => fn({ data: { cancel: true } })) },
  }
  const req = { m, u, h: h || [], body: body ? unb64(body).buffer : null }
  ;(async () => { if (!(await fromBlocks(req, port))) tunnel(req, port) })()
}
window.bridgeCancel = (rid) => { cancels.get(rid)?.(); cancels.delete(rid) }

// The iPhone app's videos and sounds. WebKit asks the app for one a few kilobytes at a time (each
// frame of a video on its own), and each would be a trip to your computer and back, hundreds a
// minute. So a part of a file it asks for is read here a block at a time (and the next block ahead
// of time), and the small asks are answered from the blocks. A few are kept, for a little while.
const BLOCK = 1024 * 1024
const KEPT_BLOCKS = 8
const BLOCK_SECONDS = 30
const blocks = new Map() // `${u} ${i}` -> { at, p: Promise<{ head, body, total, tag }> }, oldest first
const header = (h, name) => (h || []).find(([k]) => String(k).toLowerCase() === name)?.[1] || ''
// A block, read in here: { head, body }. Anything but the part asked for (the whole file, from a
// computer that doesn't answer in parts) is stopped at once, not read in.
const fetchAll = (req) => new Promise((resolve, reject) => {
  let head = null
  let stop = null
  let n = 0
  const parts = []
  const no = (why) => { stop?.({ data: { cancel: true } }); reject(new Error(why)) }
  tunnel(req, {
    postMessage: (x) => {
      if (x.head) { head = x.head; if (head.s !== 206) no('not in parts') }
      else if (x.chunk) { parts.push(new Uint8Array(x.chunk)); n += x.chunk.byteLength; if (n > BLOCK) no('too much') }
      else if (x.end) {
        const body = new Uint8Array(n)
        let o = 0
        for (const p of parts) { body.set(p, o); o += p.byteLength }
        resolve({ head, body })
      } else if (x.error) reject(new Error(x.error))
    },
    set onmessage(fn) { stop = fn },
  })
})
function block({ u, h }, i) {
  const key = `${u} ${i}`
  const had = blocks.get(key)
  blocks.delete(key)
  if (had && Date.now() - had.at < BLOCK_SECONDS * 1000) { blocks.set(key, had); return had.p }
  const asks = h.filter(([k]) => !/^(range|if-range)$/i.test(k)).concat([['Range', `bytes=${i * BLOCK}-${(i + 1) * BLOCK - 1}`]])
  const p = fetchAll({ m: 'GET', u, h: asks }).then(({ head, body }) => {
    const cr = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(header(head?.h, 'content-range'))
    if (head?.s !== 206 || !cr || Number(cr[1]) !== i * BLOCK) throw new Error('not in parts')
    return { head, body, total: Number(cr[3]), tag: header(head.h, 'etag') }
  })
  blocks.set(key, { at: Date.now(), p })
  p.catch(() => { if (blocks.get(key)?.p === p) blocks.delete(key) })
  while (blocks.size > KEPT_BLOCKS) blocks.delete(blocks.keys().next().value)
  return p
}
// True when it answered; false for anything it doesn't take (no range, one open to the end, a big
// one, a file that doesn't come in parts), which goes over the link as it is.
async function fromBlocks(req, port) {
  const r = req.m === 'GET' && /^bytes=(\d+)-(\d+)$/.exec(header(req.h, 'range'))
  if (!r) return false
  const a = Number(r[1])
  if (Number(r[2]) < a || Number(r[2]) - a >= 2 * BLOCK) return false
  let cancelled = false
  port.onmessage = (x) => { if (x.data?.cancel) cancelled = true }
  let parts
  try {
    const first = await block(req, Math.floor(a / BLOCK))
    if (a >= first.total) return false // past the end: the computer says so
    const b = Math.min(Number(r[2]), first.total - 1)
    const last = Math.floor(b / BLOCK)
    parts = [first]
    for (let i = Math.floor(a / BLOCK) + 1; i <= last; i++) parts.push(await block(req, i))
    // The file changed while it was being read: start over from the computer.
    if (parts.some((x) => x.tag !== first.tag || x.total !== first.total)) { for (const k of [...blocks.keys()]) if (k.startsWith(`${req.u} `)) blocks.delete(k); return false }
    if (cancelled) return true
    const out = new Uint8Array(b - a + 1)
    let o = 0
    for (const [k, x] of parts.entries()) {
      const from = k === 0 ? a % BLOCK : 0
      const piece = x.body.subarray(from, Math.min(x.body.byteLength, from + out.byteLength - o))
      out.set(piece, o)
      o += piece.byteLength
    }
    const keep = ['content-type', 'etag', 'last-modified', 'cache-control'].map((n) => [n, header(first.head.h, n)]).filter(([, v]) => v)
    port.postMessage({ head: { s: 206, h: [...keep, ['accept-ranges', 'bytes'], ['content-range', `bytes ${a}-${b}/${first.total}`], ['content-length', String(out.byteLength)]] } })
    port.postMessage({ chunk: out.buffer }, [out.buffer])
    port.postMessage({ end: true })
    // The next block, before it's asked for.
    if ((last + 1) * BLOCK < first.total) block(req, last + 1).catch(() => {})
    return true
  } catch {
    return false
  }
}

// `acks`: the reader says how much of the answer it has taken in ({ ack: n }, the service worker
// does), and only that much more is asked of the computer. Without it (the iPhone app, which
// hands each piece straight to WebKit), what came is given back as it comes.
async function tunnel({ m, u, h, body, acks }, port) {
  let id = 0
  let cancelled = false
  port.onmessage = (x) => {
    if (x.data?.cancel) { cancelled = true; streams.delete(id); send(K.CANCEL, id).catch(() => {}) }
    else if (x.data?.ack) streams.get(id)?.onAck?.(x.data.ack)
  }
  // A read the link dropped before its answer began goes again, once, on the next link: the app
  // waits a moment longer rather than see it fail.
  for (let tries = m === 'GET' ? 2 : 1; tries > 0; tries--) {
    try { await ready() } catch (err) { whileAway({ m, u, body }, port, err.message).catch((e) => port.postMessage({ error: e.message })); return }
    if (cancelled) return
    id = nextId++
    if (!(await relayed(id, { m, u, h, body }, port, tries > 1, () => cancelled, !!acks))) return
  }
}

// One go at a request over the link. True when the link dropped before any of the answer came and
// `again` says it may go again.
function relayed(id, { m, u, h, body }, port, again, cancelled, acks) {
  return new Promise((resolve) => {
    let keep = null // what this phone keeps of the answer, for when the computer is offline
    let packed = null // the answer comes compressed: unpacked here, as it comes
    let headed = false
    let over = false
    // What the reader took in goes back to the computer, so no more than WINDOW is ever on its way.
    const grant = granter((n) => { if (streams.has(id)) send(K.MORE, id, more(n)).catch(() => {}) })
    const out = {
      chunk: (c) => { keep?.chunk(c); const n = c.byteLength; if (!cancelled()) port.postMessage({ chunk: c.buffer }, [c.buffer]); if (!acks && !z.z) grant(n) },
      end: () => { keep?.end(); port.postMessage({ end: true }) },
    }
    const failed = (msg, lost) => {
      if (over) return
      over = true
      clearTimeout(slow)
      streams.delete(id)
      if (lost && again && !headed) return resolve(true)
      packed?.stop()
      port.postMessage({ error: msg })
      resolve(false)
    }
    // No answer yet after a while: make sure the link is still there.
    const slow = setTimeout(() => check(), 5000)
    streams.set(id, {
      onHead: (head) => {
        headed = true
        clearTimeout(slow)
        resolve(false)
        if (m === 'GET') keep = offline.tap(u, head, { assets: !!native })
        port.postMessage({ head: { s: head.s, h: head.h } })
        if (head.z === 'gzip') packed = unzip(out, (msg) => port.postMessage({ error: msg }))
      },
      onChunk: (c) => (packed ? packed.chunk(c) : out.chunk(c)),
      onEnd: () => { over = true; if (packed) packed.end(); else out.end() },
      onError: (msg) => failed(msg),
      onLost: (msg) => failed(msg, true),
      onAck: (n) => { if (!z.z) grant(n) },
    })
    // The app's own files (the same for everyone who has this version, nothing of yours) come
    // compressed, if this browser can unpack them: a third of the size. Nothing else is. They're
    // small, and come whole; anything else comes WINDOW at a time.
    const z = gzip && m === 'GET' && u.startsWith('/assets/') ? { z: 'gzip' } : { w: WINDOW }
    ;(async () => {
      const b = body ? new Uint8Array(body) : null
      await send(K.REQ, id, { m, u, h, body: !!b, ...z })
      if (b) {
        for (let o = 0; o < b.byteLength; o += CHUNK) await send(K.BODY, id, b.subarray(o, o + CHUNK))
        await send(K.END, id)
      }
    })().catch((err) => failed(err.message, !session))
  })
}

// An answer that comes compressed (gzip), passed on unpacked and in order.
function unzip(to, onError) {
  const ds = new DecompressionStream('gzip')
  const w = ds.writable.getWriter()
  const r = ds.readable.getReader()
  const whole = (c) => (c.byteOffset === 0 && c.byteLength === c.buffer.byteLength ? c : c.slice())
  const read = (async () => { for (let x = await r.read(); !x.done; x = await r.read()) to.chunk(whole(x.value)) })()
  read.catch(() => {})
  return {
    chunk: (c) => { w.write(c).catch(() => {}) },
    end: () => { w.close().catch(() => {}); read.then(() => to.end(), () => onError('The answer couldn\'t be unpacked')) },
    stop: () => { w.abort().catch(() => {}) },
  }
}

// Your computer is offline: answer from what this phone kept, leave a message for the computer,
// or say it needs the computer. Nothing kept answers calmly, and the app shows it as empty.
async function whileAway({ m, u, body }, port, why) {
  const answer = (s, obj) => {
    const b = utf8(JSON.stringify(obj))
    port.postMessage({ head: { s, h: [['content-type', 'application/json'], ['cache-control', 'no-store']] } })
    port.postMessage({ chunk: b.buffer }, [b.buffer])
    port.postMessage({ end: true })
  }
  if (!paired?.hostKey) return port.postMessage({ error: why })
  if (m === 'GET' || m === 'HEAD') {
    const hit = await offline.saved(u)
    if (hit) {
      port.postMessage({ head: { s: hit.s, h: [...hit.h, ['x-bridge-saved', String(hit.at)]] } })
      if (m === 'GET') port.postMessage({ chunk: hit.body.buffer }, [hit.body.buffer])
      return port.postMessage({ end: true })
    }
    if (!u.startsWith('/api/')) return port.postMessage({ error: why }) // a page or a file
    return answer(503, { error: 'Not saved on this phone. It shows when your computer is back.', offline: true })
  }
  const q = offline.queueable(m, u, body)
  if (q?.error) return answer(503, { error: q.error, offline: true })
  if (q) return answer(202, { ok: true, offline: true, id: (await offline.add(q)).id })
  answer(503, { error: 'That needs your computer, and it\'s offline right now.', offline: true })
}

// A request of this page's own over the link (the outbox's, and fresh()'s): { status, json, text }.
function call(m, u, body) {
  return new Promise((resolve, reject) => {
    if (!session) return reject(new Error(offlineText()))
    const id = nextId++
    let head = null
    const parts = []
    streams.set(id, {
      onHead: (x) => { head = x },
      onChunk: (c) => parts.push(c),
      onEnd: () => {
        let j = null
        const all = parts.map((c) => text(c)).join('')
        try { j = JSON.parse(all) } catch { /* not JSON */ }
        resolve({ status: head?.s || 0, json: j, text: all })
      },
      onError: (msg) => reject(new Error(msg)),
    })
    const b = body ? utf8(JSON.stringify(body)) : null
    ;(async () => {
      await send(K.REQ, id, { m, u, h: [['content-type', 'application/json']], body: !!b })
      if (!b) return
      for (let o = 0; o < b.byteLength; o += CHUNK) await send(K.BODY, id, b.subarray(o, o + CHUNK))
      await send(K.END, id)
    })().catch((e) => { streams.delete(id); reject(e) })
  })
}

// ---------- WebSockets for the app (the live terminal), through the link ----------
class RelaySocket extends EventTarget {
  constructor(url) {
    super()
    const u = new URL(url, location.href)
    this.url = u.href
    this.readyState = 0
    this.binaryType = 'blob'
    this.id = nextId++
    streams.set(this.id, {
      onOpen: () => { this.readyState = 1; this.emit('open', new Event('open')) },
      onMessage: (data) => this.emit('message', new MessageEvent('message', { data: typeof data === 'string' || this.binaryType === 'arraybuffer' ? data : new Blob([data]) })),
      onClose: (c) => this.closed(c?.c || 1006, c?.r || ''),
    })
    ready().then(() => send(K.WS_OPEN, this.id, { u: u.pathname + u.search })).catch(() => this.closed(1006, 'offline'))
  }
  emit(type, ev) { this[`on${type}`]?.(ev); this.dispatchEvent(ev) }
  send(data) {
    if (this.readyState !== 1) return
    const body = typeof data === 'string' ? new Uint8Array([1, ...utf8(data)]) : new Uint8Array([0, ...new Uint8Array(data.buffer || data)])
    send(K.WS_MSG, this.id, body).catch(() => {})
  }
  close(code = 1000, reason = '') {
    if (this.readyState >= 2) return
    this.readyState = 2
    send(K.WS_CLOSE, this.id, { c: code, r: reason }).catch(() => {})
    this.closed(code, reason)
  }
  closed(code, reason) {
    if (this.readyState === 3) return
    this.readyState = 3
    streams.delete(this.id)
    this.emit('close', new CloseEvent('close', { code, reason, wasClean: code === 1000 }))
  }
}
RelaySocket.CONNECTING = 0; RelaySocket.OPEN = 1; RelaySocket.CLOSING = 2; RelaySocket.CLOSED = 3
// What Bridge AI's menus and Settings get of your computers (bridgeRelay.computers). waiting(): the
// computers linked with the one showing that aren't on this phone yet, each with why; sync(): looks
// again now (Bridge AI says when your devices change); add: the apps' pairing screen (none in a
// browser); unskip(r): one you forgot here is paired again. forget(r): it's told, so it stops listing
// this phone (the one showing, through its page; one reached through this page, over a link of its
// own), and the computers this phone reached through it go with it. One forgotten here isn't paired
// again by itself.
const computersApi = {
  list: () => computersAll().map((c) => {
    const here = c.relay === relay
    const st = here ? { online: session ? true : heardStatus ? hostOnline : null, lastSeen: hostSeen } : otherState(c.relay)
    const known = !here && !!st && 'online' in st
    return { ...c, name: computerName(c), current: here, online: st?.online ?? null, lastSeen: st?.lastSeen ?? null, why: known && st.online == null ? 'unreachable' : null, via: viaOf(c.relay) }
  }),
  subscribe: (fn) => { othersSubs.add(fn); return () => othersSubs.delete(fn) },
  open: (r) => openComputer(r),
  add: apps ? () => addComputer() : null,
  waiting: () => notYet.map((w) => ({ ...w })),
  sync: () => syncSoon(300),
  unskip: (r) => { skipped = skipped.filter((x) => x !== r); keepSkipped(); notYet = notYet.filter((w) => w.relay !== r); tellOthers(); syncSoon(0) },
  forget: async (r) => {
    const through = handedVia(r).map((h) => h.relay)
    const here = !native && handedHere.some((h) => h.relay === r)
    if (r === relay && session) {
      const w = $('app').contentWindow
      await w.fetch('/api/relay').then((x) => x.json()).then((j) => j.here && w.fetch('/api/relay/devices/' + encodeURIComponent(j.here), { method: 'DELETE' })).catch(() => {})
    }
    if (r === relay) { await pairing.del(); await offline.clear() }
    for (const x of through) await dropHanded(x, { tell: true })
    skipped = [...new Set([...skipped, r, ...through])].slice(-50)
    keepSkipped()
    if (here) {
      await dropHanded(r, { tell: r !== relay })
      if (r === relay) openComputer(location.origin)
    } else if (apps) {
      if (native && r !== relay && native.pairing && (paired?.handed || []).some((h) => h.relay === r)) { paired = { ...paired, handed: paired.handed.filter((h) => h.relay !== r) }; await pairing.set(paired) }
      apps.forget(r)
    } else if (r === location.origin) { ownPaired = false; location.reload() }
  },
}
window.bridgeRelay = {
  WebSocket: RelaySocket,
  // up(): connected to it now. ask(): it seems to have gone quiet, so it's asked now, not in a while.
  link: { up: () => !!session, ask: () => askComputer(), subscribe: (f) => { linkSubs.add(f); return () => linkSubs.delete(f) } },
  activity,
  unpair: async () => { await pairing.del(); await offline.clear(); reloadPage() },
  // What this phone sent while the computer was offline, and how each is doing (offline.js).
  outbox: { list: offline.list, subscribe: offline.subscribe, dismiss: offline.dismiss },
  // The computers this phone has ({ relay, name, current, online, lastSeen, why, via }), for Bridge
  // AI's Settings and its menu: in the apps, every one; in a browser, once this page reaches more than
  // one, or has one it can't reach that way yet and says why (null until then, as ever). online: true
  // or false, or null while it isn't known, or when its
  // relay can't be reached (why: 'unreachable'); subscribe(fn) hears of each change, and returns the
  // way to stop. via: the computer it came through. app: in the iPhone or Android app.
  get computers() { return apps || handedHere.length || notYet.length ? computersApi : null },
  app: !!apps,
  // Your devices changed on the computer showing (Bridge AI says so): one linked now comes to this
  // phone, one unlinked goes, without waiting for the next look.
  devicesChanged: () => syncSoon(300),
  // The apps' own start screen, over Bridge AI: your computers, Cloud Agents and the demo.
  start: apps || bundledUis.length ? () => startScreen() : null,
  // Cloud Agents, bundled in the apps (not in a browser).
  openCloud: bundledUis.includes('cloud') ? () => openBundled('cloud') : null,
  // What the phone's own tools ask of the app (above; null in a browser).
  tools: toolsIos || toolsAndroid ? phoneTools : null,
  // The apps' QR code scanner ({ pair, link }, above; null in a browser).
  scan: scanner,
  // What you shared from another app ({ get, subscribe, url, done }, above).
  shared: sharedApi,
  // Bridge AI's new version, once the computer has one (src/fresh.js).
  reload: () => { reloadApp().catch(() => reloadFrame()) },
  // The relay this page reaches its computer through, and following the computer to another one,
  // as its sealed word says (src/moved.js asks it over the link: { url, name, hosted, link }).
  relay: () => relay,
  move: (m) => moved(m),
}

// ---------- Bridge AI on the computer updated ----------
// The page Bridge AI is made of names its built code by a hash of it (assets/index-<hash>.js), so
// two pages with different names are different versions. Bridge AI in the frame from 3.8.3 on
// compares its own with the computer's and loads the new one by itself (src/fresh.js,
// window.bridgeFresh); this asks it to look whenever the link is new or the page is back on the
// screen. One from before (what the phone kept of an older version, or an older computer that has
// since updated) can't, so this compares for it and loads the new one when nothing's going on in it.
// Otherwise the bar says so, with Reload.
const entryOf = (doc) => {
  for (const sc of doc?.querySelectorAll?.('script[type="module"][src]') || []) { const m = /\/assets\/([^/]+\.js)$/.exec(new URL(sc.getAttribute('src'), location.href).pathname); if (m) return m[1] }
  return null
}
const frameWin = () => { try { const w = $('app').contentWindow; return w?.document?.readyState === 'complete' ? w : null } catch { return null } }
// Nothing under way in it: no recording, no field being typed in, no dialog.
function frameQuiet(w) {
  const el = w.document.activeElement
  const typing = el && el !== w.document.body && (el.isContentEditable || (/^(TEXTAREA|INPUT)$/.test(el.tagName) && !!el.value))
  return !typing && !w.document.querySelector('.rec-pill, [role="dialog"], [aria-modal="true"]')
}
let stale = false // the frame is out of date, and was busy when that was found
async function fresh() {
  if (!appShown || !session || $('app').hidden) return
  const w = frameWin()
  if (!w) return
  if (typeof w.bridgeFresh?.check === 'function') return w.bridgeFresh.check()
  const mine = entryOf(w.document)
  if (!mine) return
  const r = await call('GET', '/', null).catch(() => null)
  const theirs = r?.status === 200 ? entryOf(new DOMParser().parseFromString(r.text || '', 'text/html')) : null
  if (!theirs || theirs === mine || frameWin() !== w) return
  if (frameQuiet(w)) return reloadFrame()
  stale = true
  const j = await call('GET', '/api/relay', null).catch(() => null)
  const name = j?.json?.computer || (thisComputer() === 'Your computer' ? 'your computer' : thisComputer())
  if (!stale || !appShown) return
  bar(`Bridge AI on ${name} was updated`)
  $('bar').classList.add('go')
  $('bar-go').hidden = false
}
function reloadFrame() {
  stale = false
  if (!$('bar-go').hidden) bar(null)
  try { $('app').contentWindow.location.reload() } catch { frameTo(frameSrc || '/') }
}
// Bridge AI's own Reload (src/fresh.js), and this bar's: the frame again, or the whole page when the
// computer updated the relay too (it does that after updating itself: server/relay.js), so this
// page's own files are new as well. The iPhone app brings its own copy of this page.
let relayBuild = null // the relay's build when this page opened
async function reloadApp() {
  if (!native && relayBuild) {
    const now = await fetch('/_relay/health', { cache: 'no-store' }).then((r) => r.json()).then((j) => j.build || null, () => null)
    if (now && now !== relayBuild) return location.reload()
  }
  reloadFrame()
}
$('bar-go').onclick = () => reloadApp()
// Back on the screen with the link still there (else the new link asks): has it changed meanwhile?
// Out of date and busy before: now's the time, if it's quiet.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !session) return
  const w = frameWin()
  if (stale && w && !w.bridgeFresh && frameQuiet(w)) reloadFrame()
  else fresh().catch(() => {})
})

// ---------- the app ----------
// What the frame shows, Bridge AI (from showApp) or nothing (about:blank), always in place of what it
// showed: never a step of its own in the page's history. Back (the browser's, the Android app's)
// goes through those too, and took the frame back to a blank page, or to Bridge AI as it was before
// this page last loaded it (WebKit shows that blank too): a black screen until the app was closed.
let frameSrc = null // what showApp last gave it
let recoverTimer = 0
function frameTo(url) {
  const f = $('app')
  const to = new URL(url, location.href).href
  try { f.contentWindow.location.replace(to); return } catch { /* no page in it yet: by its address */ }
  f.src = to
}
// ...and one left blank all the same while Bridge AI should be in it (Back to what the window showed
// before this page loaded again: the computer showing before, the page before an update): Bridge AI
// again, where it opens.
const frameBlank = (f) => {
  try {
    const href = f.contentWindow.location.href
    if (!href || href === 'about:blank') return true
    const d = f.contentDocument
    return d?.readyState === 'complete' && !d.getElementById('root') && !d.querySelector('script')
  } catch { return false }
}
// WebKit can ignore a synchronous location.replace() called inside about:blank's own onload during
// a Back navigation, or restore a blank frame from bfcache without firing onload. Deferring
// recovery and checking again shortly after (falling back to f.src) keeps the frame from staying black.
function recoverFrame(expect = shown) {
  clearTimeout(recoverTimer)
  const f = $('app')
  if (!appShown || expect !== shown || f.hidden || !frameSrc || !frameBlank(f)) return
  const src = frameSrc
  recoverTimer = setTimeout(() => {
    if (!appShown || expect !== shown || f.hidden || frameSrc !== src || !frameBlank(f)) return
    frameTo(src)
    recoverTimer = setTimeout(() => {
      if (!appShown || expect !== shown || f.hidden || frameSrc !== src || !frameBlank(f)) return
      f.src = new URL(src, location.href).href
    }, 300)
  }, 0)
}
addEventListener('pageshow', () => { if (appShown) setTimeout(() => recoverFrame(shown), 50) })
addEventListener('popstate', () => { if (appShown) setTimeout(() => recoverFrame(shown), 120) })

// Back, as the iPhone app's swipe from the edge asks it, rather than WebKit going back through
// everything the app showed before this page: a start screen in front of Bridge AI goes, as its
// Back to it does, or else the view before in Bridge AI (src/phoneBack.js). True when it went back;
// false from the first, where the app does what it does there.
window.bridgeBack = () => {
  if (!$('wait').hidden && !$('app-open').hidden) { $('app-open').click(); return true }
  if (!appShown || $('app').hidden) return false
  try {
    const went = $('app').contentWindow.bridgePhoneBack?.() === true
    if (went) setTimeout(() => recoverFrame(shown), 150)
    return went
  } catch { return false }
}

function showApp() {
  if (workerSlow && worker) return slowScreen() // said so, until it comes (load) or the page is loaded afresh
  show(null)
  clearTimeout(stuckTimer)
  const f = $('app')
  f.hidden = false
  sharedCard()
  if (away) awayBanner() // back from a start screen to what it last sent
  if (appShown) return
  appShown = true
  const src = linkOnLoad ? linkOnLoad : openOnLoad ? `/?agent=${encodeURIComponent(openOnLoad)}` : talkOnLoad ? '/?talk' : `/${location.search}`
  linkOnLoad = null
  openOnLoad = null
  talkOnLoad = false
  const n = ++shown
  const load = () => {
    if (!appShown || n !== shown) return
    if (workerSlow) { workerSlow = false; if (slowShown) { show(null); f.hidden = false; if (away) awayBanner() } }
    frameSrc = src
    frameTo(src)
  }
  if (worker) {
    const w = worker
    w.then(load, (e) => waitScreen('Something went wrong', e.message, true))
    setTimeout(() => { if (worker === w && appShown && n === shown) slowWorker(w, load) }, WORKER_MS)
  } else load()
  // Match the app's background and bar colour around it (the notch and the Home indicator area).
  f.onload = () => {
    if (appShown && n === shown && frameSrc && frameBlank(f)) { recoverFrame(n); return }
    if (upWindow()) sayLate()
    // (Bridge AI there takes what you shared, or this says it can't.)
    sharedHeard = false
    if (shared) watchShared()
    try {
      const d = f.contentDocument
      d.documentElement.classList.toggle('bridge-saved', away)
      const bg = getComputedStyle(d.body).backgroundColor
      if (bg) document.body.style.background = bg
      const tc = [...d.querySelectorAll('meta[name="theme-color"]')].find((m) => !m.media || matchMedia(m.media).matches)?.content
      if (tc) document.querySelector('meta[name="theme-color"]').content = tc
      document.title = d.title || 'Bridge AI'
      // The apps list this computer by the name it goes by (and so does this page, for one reached
      // through it, and for its own in a browser).
      f.contentWindow.fetch('/api/relay').then((r) => r.json()).then((j) => j.computer && nameThis(String(j.computer).slice(0, 60))).catch(() => {})
      // Some browsers (Safari, the iPhone app) give the page inside the notch's space too, and it
      // keeps clear of the notch itself; then the frame fills the screen instead of doubling the gap.
      const t = d.createElement('div')
      t.style.cssText = 'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top)'
      d.body.appendChild(t)
      document.body.classList.toggle('insets-inside', parseFloat(getComputedStyle(t).paddingTop) > 0)
      t.remove()
    } catch { /* not loaded */ }
  }
}

// The name the computer showing goes by, wherever this phone lists it.
function nameThis(name) {
  if (elsewhere()) {
    const h = handedHere.find((x) => x.relay === relay)
    if (h && h.name !== name) { h.name = name; keepHandedList(); tellOthers() }
  } else if (apps) apps.name(name)
  else if (ownName !== name) { ownName = name; store.set('own-name', name).catch(() => {}); tellOthers() }
}

// A word for the next time this page opens (it loads again on another computer): said once.
const NOTE = 'bridge-relay-note'
function sayNext(text) { try { sessionStorage.setItem(NOTE, text) } catch { /* not said, then */ } }
function saidBefore() {
  let text = null
  try { text = sessionStorage.getItem(NOTE); sessionStorage.removeItem(NOTE) } catch { /* none */ }
  if (!text) return
  if (!paired?.hostKey) { setTimeout(() => { if (!$('pair').hidden) { $('pair-err').hidden = false; $('pair-err').textContent = text } }, 0); return }
  let tries = 0
  const said = () => { if (appShown) notice(text); else if (++tries < 40) setTimeout(said, 500) }
  said()
}

// The service worker still not there (showApp): active after all, Bridge AI opens; else it's said.
async function slowWorker(w, load) {
  const reg = await navigator.serviceWorker?.getRegistration('/').catch(() => null)
  if (worker !== w) return
  if (reg?.active) { worker = null; return load() }
  workerSlow = true
  if (!$('app').hidden) slowScreen() // (another start screen up: said once Bridge AI would show)
}
function slowScreen() {
  waitScreen('Bridge AI is taking a while to open', 'This browser hasn\'t finished setting up this page. Try again loads it afresh; if Bridge AI still doesn\'t open, close this page and open it again.', true)
  slowShown = true
}

function waitScreen(title, msg, retry) {
  slowShown = false
  show('wait')
  $('wait-title').textContent = title
  $('wait-text').textContent = msg || ''
  $('retry').hidden = !retry
  $('pair-again').hidden = true
  $('app-open').hidden = true
  $('moved-open').hidden = true
  // What this phone kept of it, while it isn't there.
  $('saved-open').hidden = true
  if (retry && paired?.hostKey && !adding) offline.hasCopy().then((has) => { $('saved-open').hidden = !has || $('wait').hidden }, () => {})
}

$('retry').onclick = () => { if (workerSlow && worker) { location.reload(); return } if (!appShown) watchStart(); reconnect() }
$('skip').onclick = () => { for (const w of readyWaiters.splice(0)) w.ok(); showApp() }
$('pair-form').onsubmit = async (e) => {
  e.preventDefault()
  // A whole pairing link (from Copy link on the computer) also says which relay to use.
  const typed = $('code').value.trim()
  let link = null
  try { link = /^(https:\/\/|http:\/\/127\.0\.0\.1[:/])/i.test(typed) ? new URL(typed) : null } catch { /* a code */ } // (or a test relay on this computer)
  if (adding && !link) { $('pair-err').hidden = false; $('pair-err').textContent = 'Scan the QR code, or paste the link from Copy link on the other computer.'; return }
  if (link && apps?.other(link)) return
  if (link && native) setRelay(link.origin)
  adding = false
  const c = normCode(link ? new URLSearchParams(link.hash.slice(1)).get('pair') : typed)
  if (!relay) { $('pair-err').hidden = false; $('pair-err').textContent = 'Scan the QR code, or paste the link from Copy link on the computer.'; return }
  if (c.length < 20) { $('pair-err').hidden = false; $('pair-err').textContent = 'The code has 20 letters and digits.'; return }
  $('pair-err').hidden = true
  code = c
  paired = null
  started = true
  asking = false
  waitScreen('Pairing…', '')
  watchStart()
  if (limited.until > Date.now()) waitScreen(limited.title, limited.text, false)
  else if (ws?.readyState === 1 && hostOnline) handshake().catch(fail)
  else if (ws?.readyState === 1 && heardStatus) waitScreen('Your computer is offline', `${offlineText()} Pairing finishes as soon as it's back.`, true)
  else connect() // (or the relay is about to say whether it's there: onStatus pairs)
}
$('code').oninput = (e) => { if (/[:/.]/.test(e.target.value)) return; const v = normCode(e.target.value).slice(0, 20); e.target.value = formatCode(v) }
$('scan').onclick = () => scanner.pair()

// A pairing link opened (the QR code, or a link from anywhere) asks first, "Pair with <name>?",
// with its code ready: one tap pairs. So a page that opens such a link can't pair this phone with a
// computer that isn't yours. The name comes with the link, after the code (what the computer is
// called; none from an older one, or an app that reads only the code).
function askPair(c, name) {
  const who = String(name || '').trim().slice(0, 60)
  const host = (() => { try { return new URL(relay).host } catch { return relay } })()
  $('pair').querySelector('h1').textContent = who ? `Pair with ${who}?` : 'Pair with this computer?'
  // In a phone's browser (the QR code scanned with the camera opens one): it says plainly that this
  // pairs the browser, not the Bridge AI app, and how to use the app instead. Pairing the browser
  // still works.
  const browser = !inApp && !standalone ? (onAndroid ? 'this browser' : isIOS ? 'Safari' : null) : null
  $('pair-intro').textContent = browser
    ? `This link pairs ${browser} on this phone with ${who || 'a computer'} (${host}), not the Bridge AI app. Pair only if it's yours.${isIOS ? ' To use it like an app, add Bridge AI to your Home Screen first (Share › Add to Home Screen) and pair there: each code pairs one device.' : ''}`
    : `This link pairs this phone with ${who || 'a computer'} (${host}), so it can use Bridge AI there. Pair only if it's yours.${isIOS && !standalone ? ' To use it like an app, add Bridge AI to your Home Screen first (Share › Add to Home Screen) and pair there: each code pairs one device.' : ''}`
  $('pair-how').textContent = ''
  $('code').value = formatCode(c)
  $('pair-go').textContent = browser ? `Pair ${browser === 'Safari' ? 'Safari' : 'this browser'}` : 'Pair'
  // Paired already (with another computer, or before): Not now keeps it as it is.
  $('pair-cancel').hidden = !paired
  show('pair')
  if (browser) useApp(who)
}
// The Bridge AI app instead: open it, Add a computer, and scan the code on the computer's screen
// again. On iPhone, Open the Bridge AI app goes straight there (bridgeai://pair, with this link,
// which the app pairs from; an app from before that only opens).
function useApp(who) {
  $('use-app-text').textContent = `Use the Bridge AI app instead: open it, tap Add a computer (or Scan the QR code), and scan the code on ${who || 'your computer'}'s screen.`
  $('use-app-open').hidden = onAndroid
  $('use-app-open').onclick = () => { location.href = `bridgeai://pair?link=${encodeURIComponent(location.href)}` }
  $('use-app-get').href = onAndroid ? 'https://boldbridge.ai/#android' : 'https://boldbridge.ai/phone'
  $('use-app').hidden = false
}
$('pair-cancel').onclick = () => { history.replaceState(null, '', location.pathname + location.search); reloadPage() }

// The iPhone app: a relay from a pairing link. A different relay is a different computer.
function setRelay(origin) {
  if (origin === relay) return
  relay = origin
  hostOnline = false
  pongs = false
  silent = false
  native.post({ type: 'relay', url: origin })
  abandon()
}

async function start() {
  if (native || window.bridgeAndroid) $('scan').hidden = false // the apps scan the QR code themselves
  if (!native) {
    if (!('serviceWorker' in navigator)) { waitScreen('This browser can\'t run Bridge AI', 'Use Safari on iPhone or Chrome on Android.'); return }
    const sw = navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(() => navigator.serviceWorker.ready)
    worker = sw
    sw.then(() => { if (worker === sw) worker = null }, stop)
    fetch('/_relay/health', { cache: 'no-store' }).then((r) => r.json()).then((j) => { relayBuild = j.build || null }, () => {})
  }
  // Opened as usual (not from a pairing link): the link to the relay comes up while this phone's
  // pairing is read, and waits for it (onText). In a browser or the Android app, the computers reached
  // through this page are read with it.
  try { skipped = JSON.parse(localStorage.getItem(SKIPPED) || '[]').filter((x) => typeof x === 'string') } catch { skipped = [] }
  loaded = Promise.all([
    pairing.get().then((p) => { paired = p || null }),
    native ? null : store.get('handed').then((h) => { handedHere = Array.isArray(h) ? h.filter((x) => x && typeof x.relay === 'string') : [] }, () => {}),
    native ? null : store.get('own-name').then((n) => { ownName = typeof n === 'string' ? n : null }, () => {}),
    native || !elsewhere() ? null : store.get('pairing').then((p) => { ownPaired = !!p?.hostKey }, () => {}),
  ]).then(() => { if (!native && !elsewhere()) ownPaired = !!paired?.hostKey })
  const hash = new URLSearchParams(location.hash.slice(1))
  const fromLink = hash.get('pair')
  // (Another of your computers reached through this page: only once it's checked below.)
  if (!fromLink && relay && !elsewhere()) { started = true; connect() }
  await loaded
  if (stopped) return
  // One reached through this page that isn't here any more (forgotten, or it removed this phone), or
  // an address this page never paired with: this page's own, as before, never connected to.
  if (elsewhere() && (!okRelay(relay) || !paired?.hostKey || !handedHere.some((h) => h.relay === relay))) { try { localStorage.removeItem(CURRENT) } catch { /* as it is */ } location.replace(`${location.origin}/`); return }
  saidBefore()
  offline.tidy().catch(() => {})
  // A code you just scanned pairs this phone afresh, even if it was paired before (a new
  // computer, or after it was removed): once you say so (askPair). A phone paired with nothing
  // here connects to the relay meanwhile, so the tap pairs at once.
  if (fromLink && normCode(fromLink) !== paired?.code && relay) {
    askPair(normCode(fromLink), hash.get('name'))
    if (!paired) { asking = true; connect() }
    return
  }
  if (!relay) { // the iPhone app before its first pairing: the link says which relay, a code alone doesn't
    linkOnly()
    show('pair')
    return
  }
  started = true
  if (!paired && !code) { show('pair'); connect(); return }
  const name = thisComputer()
  waitScreen(paired ? `Connecting to ${name === 'Your computer' ? 'your computer' : name}…` : 'Pairing…', '')
  watchStart()
  connect()
}
// What this page needs that this browser won't give (the service worker, somewhere to keep the
// pairing): said, and nothing more is tried.
let stopped = null
function stop(e) {
  stopped = e
  started = false
  asking = false
  abandon()
  clearTimeout(retryTimer)
  waitScreen('Something went wrong', e.message, true)
}
start().catch(stop)
// A pairing link opened while this page is already open: start over with its code.
addEventListener('hashchange', () => { if (/[#&]pair=/.test(location.hash)) location.reload() })

// ---------- Bridge AI's hosted relay, in a browser: whose code this page is ----------
// Kept apart from the rest. On Bridge AI's relay (boldbridge.app, or <id>.localhost when it's tried
// on a computer: relay/HOSTED.md), a browser runs this page as the relay serves it, so the
// encryption rests on the relay serving it unchanged. The iPhone and Android apps carry their own
// copy. So before pairing, one line says so, with the apps a tap away, until it's dismissed. Never
// in the apps, and never on a relay of your own.
function hostedNote() {
  const KEY = 'bridge-hosted-note'
  if (inApp || !/\.(boldbridge\.app|localhost)$/i.test(location.hostname)) return
  try { if (localStorage.getItem(KEY) === '1') return } catch { /* no storage: it shows */ }
  const link = (text, href) => Object.assign(document.createElement('a'), { textContent: text, href, target: '_blank', rel: 'noreferrer' })
  const note = Object.assign(document.createElement('p'), { id: 'hosted-note' })
  note.setAttribute('role', 'note')
  note.style.cssText = 'display:flex;gap:8px;align-items:flex-start;text-align:left;font-size:13px;margin:14px 0 0;padding:8px 6px 8px 12px;border:1px solid var(--line);border-radius:10px'
  const text = document.createElement('span')
  text.append('In a browser, the code that encrypts this page comes from Bridge AI\'s relay. The ', link('iPhone', 'https://boldbridge.ai/phone'), ' and ', link('Android', 'https://boldbridge.ai/#android'), ' apps carry their own.')
  for (const a of text.querySelectorAll('a')) a.style.color = 'inherit'
  const close = Object.assign(document.createElement('button'), { type: 'button', textContent: '×', title: 'Dismiss' })
  close.setAttribute('aria-label', 'Dismiss')
  close.style.cssText = 'flex:none;height:24px;width:24px;padding:0;border-radius:6px;background:transparent;color:var(--muted);font-size:18px;line-height:1'
  close.onclick = () => { note.remove(); try { localStorage.setItem(KEY, '1') } catch { /* for now, then */ } }
  note.append(text, close)
  $('pair').querySelector('p')?.after(note)
}
hostedNote()
