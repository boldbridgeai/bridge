// Push notifications to phones and browsers (Web Push). Each device that turns notifications on
// subscribes with the browser's push service (Apple's, Google's, Mozilla's); the subscription is
// kept in DATA/push.json with this computer's own key pair (VAPID), made on first use. Messages are
// end-to-end encrypted to the device, so the push service can't read them.
// iPhone: works once Bridge AI is added to the Home Screen (iOS 16.4 or later).
// The phone apps (mobile/) come the same way: theirs is a subscription too, with an address on Bridge
// AI's notification service (push/), which passes what's sealed here on to Apple or Google. Theirs
// says how much it may hold (max: Apple's and Google's 4 KB).
import fs from 'node:fs'
import crypto from 'node:crypto'
import * as webpush from './webpush.js'
import path from 'node:path'
import { dataFile, ensureDir, writeFileAtomic } from './paths.js'

const FILE = dataFile('push.json')
const read = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')) } catch { return {} } }
const write = (d) => { ensureDir(path.dirname(FILE)); writeFileAtomic(FILE, JSON.stringify(d, null, 2), { mode: 0o600 }) }

function state() {
  const d = read()
  if (!d.keys) {
    d.keys = webpush.generateVAPIDKeys()
    d.devices = []
    write(d)
  }
  d.devices ||= []
  return d
}

export const publicKey = () => state().keys.publicKey

// Devices on this computer (its browser) still get notified while you're at it; phones don't.
// Those added before this was noted: a computer's name says so ("Mac, Chrome").
const isHere = (dev) => dev.here ?? /^(Mac|Windows|Linux)\b/.test(dev.label)

// (Read only: nothing is made for asking, as Settings and your other computers do.)
export function devices() {
  return (read().devices || []).map((dev) => ({ id: dev.id, label: dev.label, addedAt: dev.addedAt, lastOk: dev.lastOk, here: isHere(dev) }))
}

// device: the paired phone (or other computer) it came through (relay.js), so removing that one
// stops its notifications too (forgetDevice); none for this computer's own browser, or Tailscale.
// auto: the app gives its new address by itself (src/pwa.js). Not for a phone you removed here: that takes
// turning them on there again.
export function subscribe(sub, label, here = false, device = null, { auto = false } = {}) {
  if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) throw new Error('Not a push subscription')
  // (BRIDGE_TEST_PUSH_LOCAL, tests: the notification service run on this computer.)
  if (!/^https:\/\//.test(sub.endpoint) && !(process.env.BRIDGE_TEST_PUSH_LOCAL && /^http:\/\/127\.0\.0\.1:\d+\//.test(sub.endpoint))) throw new Error('Push endpoints must be https')
  const d = state()
  const id = Buffer.from(sub.endpoint).toString('base64url').slice(-16)
  if (auto && device && d.off?.includes(device)) throw Object.assign(new Error('Notifications were turned off for this device'), { status: 409, code: 'removed' })
  if (d.off) d.off = d.off.filter((x) => x !== device)
  const max = Number.isInteger(sub.max) && sub.max >= 500 && sub.max <= 4000 ? sub.max : null
  // A phone app has one address at a time: a new one (Apple or Google gave it another) is instead of
  // its last, and it was turned on when that was.
  const was = d.devices.find((x) => x.sub.endpoint === sub.endpoint || (max && device && x.sub.max && x.device === device))
  d.devices = d.devices.filter((x) => x.sub.endpoint !== sub.endpoint && x !== was)
  if (d.again) d.again = d.again.filter((x) => x.id !== id && !(max && device && x.device === device))
  d.devices.push({ id, label: String(label || 'Device').slice(0, 60), here: !!here, ...(device ? { device: String(device).slice(0, 40) } : {}), addedAt: (max && was?.addedAt) || new Date().toISOString(), ...(max && was?.lastOk ? { lastOk: was.lastOk } : {}), sub: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, ...(max ? { max } : {}) } })
  write(d)
  return { id }
}

// Whether that address, of this paired device's, was let go because the service no longer took it, not
// because someone turned it off or removed it: the app makes another.
export const mayRenew = (id, device) => !!device && (read().again || []).some((x) => x.id === id && x.device === device)

// Whether a paired device has turned notifications on through it (Sign on Phone can wake it).
export const hasDevice = (device) => !!device && (read().devices || []).some((x) => x.device === device)

// A paired device removed: the notifications it turned on go with it.
export function forgetDevice(device) {
  if (!device) return { removed: 0 }
  const d = state()
  const before = d.devices.length
  d.devices = d.devices.filter((x) => x.device !== device)
  const again = (d.again || []).filter((x) => x.device !== device)
  const off = (d.off || []).filter((x) => x !== device)
  if (d.devices.length !== before || again.length !== (d.again || []).length || off.length !== (d.off || []).length) write({ ...d, again, off })
  return { removed: before - d.devices.length }
}

export function unsubscribe({ id, endpoint }) {
  const d = state()
  const before = d.devices.length
  const going = d.devices.filter((x) => x.id === id || x.sub.endpoint === endpoint)
  d.devices = d.devices.filter((x) => !going.includes(x))
  const off = going.filter((x) => x.sub.max && x.device).map((x) => x.device)
  if (off.length) d.off = [...new Set([...(d.off || []), ...off])].slice(-50)
  write(d)
  return { removed: before - d.devices.length }
}

// note.skip: devices left out (Remote Screen's: the one doing the viewing, screentell.js), as
// { devices: [the paired devices they came through], here: this computer's own browsers too,
// hide(device): one a computer the note is about keeps out }.
// note.only: { devices: [...] }, those alone (Sign on Phone's request: the phones it's for).
const skipped = (note, dev) => (!!note.only && !(dev.device && note.only.devices?.includes(dev.device))) || !!note.skip && ((!!dev.device && !!note.skip.devices?.includes(dev.device)) || (!!note.skip.here && isHere(dev)) || (!!dev.device && !!note.skip.hide?.(dev.device)))
// A device not let in here (Which Devices May Connect, remote.js) gets none: what it turned on
// through it is kept for when it's let in again. out(id): it isn't (index.js).
let out = () => false
export const keepOut = (fn) => { out = fn }

// A note as it goes to a device that holds only so much (max bytes; a phone app's). Its answer buttons
// go first: a Yes is only ever under all of what it's for, so never under words cut short. Then its
// words are cut.
export function fit(msg, max) {
  const size = (m) => Buffer.byteLength(JSON.stringify(m))
  if (!max || size(msg) <= max) return msg
  const m = { ...msg, title: String(msg.title || '').slice(0, 120), actions: undefined }
  const words = [...String(msg.body || '')]
  if (size(m) <= max) return m
  let lo = 0
  let hi = words.length
  while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (size({ ...m, body: `${words.slice(0, mid).join('')}…` }) <= max) lo = mid; else hi = mid - 1 }
  return { ...m, body: `${words.slice(0, lo).join('').trimEnd()}…` }
}
// The label a push service puts a newer notification in an older one's place by (Topic): one only this
// computer and that device could make, so it doesn't say which agent, or that two devices' are one.
const topicOf = (dev, tag) => (tag ? crypto.createHmac('sha256', dev.sub.keys.auth).update(String(tag)).digest('base64url').slice(0, 32) : undefined)

// The notification channel (see notify.js). BRIDGE_TEST_PUSH (tests): what would go to each device
// is written to that file instead, a JSON line each, and counts as sent.
export const channel = {
  name: 'push',
  ready: () => (read().devices || []).length > 0,
  async send(note) {
    const d = state()
    const opts = { vapidDetails: { subject: 'https://github.com/boldbridgeai/bridge', publicKey: d.keys.publicKey, privateKey: d.keys.privateKey }, TTL: 60 * 60, urgency: note.kind === 'needs-you' ? 'high' : 'normal' }
    const msg = { title: note.title, body: note.body, url: note.url || '/', tag: note.tag, kind: note.kind, actions: note.actions?.length ? note.actions : undefined, silent: note.silent || undefined }
    let sent = 0
    const gone = new Set()
    const reached = new Map() // address -> when
    await Promise.all(d.devices.filter((dev) => (!note.onlyHere || isHere(dev)) && !skipped(note, dev) && !(dev.device && out(dev.device))).map(async (dev) => {
      const payload = JSON.stringify(fit(msg, dev.sub.max))
      if (process.env.BRIDGE_TEST_PUSH) {
        fs.appendFileSync(process.env.BRIDGE_TEST_PUSH, `${JSON.stringify({ to: dev.label, device: dev.device || null, here: isHere(dev), note: JSON.parse(payload) })}\n`)
        reached.set(dev.sub.endpoint, new Date().toISOString())
        sent++
        return
      }
      try {
        await webpush.sendNotification(dev.sub, payload, { ...opts, topic: topicOf(dev, note.tag) })
        reached.set(dev.sub.endpoint, new Date().toISOString())
        sent++
      } catch (e) {
        // 404/410: the device unsubscribed or the app was removed; forget it.
        if (e.statusCode === 404 || e.statusCode === 410) gone.add(dev.sub.endpoint)
      }
    }))
    // As it is now, not as it was before they went: one removed meanwhile stays removed, and one turned
    // on meanwhile stays on.
    const now = state()
    for (const x of now.devices) if (reached.has(x.sub.endpoint)) x.lastOk = reached.get(x.sub.endpoint)
    const left = now.devices.filter((x) => gone.has(x.sub.endpoint))
    now.devices = now.devices.filter((x) => !gone.has(x.sub.endpoint))
    // A phone app's address the service no longer takes (its key changed, say): the app may make another.
    const again = left.filter((x) => x.sub.max && x.device).map(({ id, device }) => ({ id, device }))
    if (again.length) now.again = [...(now.again || []), ...again].slice(-20)
    write(now)
    return { sent, removed: left.length }
  },
}
