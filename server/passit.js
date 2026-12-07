// Pass It: copy on one of your devices, paste on another. Words, links, pictures and files go between
// your computers (a Mac, Windows, Linux) and your phones, only ever the ones paired or linked with
// this computer, and only when you say: Pass It (a button, ⌘K, the menu bar), or a phone's tap. Copy
// Here, Paste There (Settings › Devices & Access › Pass It) sends what you copy here on to the
// computers you tick, by itself, and lists each one it sent.
//
// How it goes: over the end-to-end encrypted link each device already has (machines.js between
// computers, relay.js with a phone), so a relay sees sizes and times, never what's passed, and keeps
// nothing of it. What waits for a device that's off (a phone that hasn't looked, a computer that's
// asleep) waits here, on the computer it came from, and is sent once it's back; nothing waits longer
// than KEEP_HOURS (shared/passit.js), and nothing is kept longer either: what came in is listed for a
// day, then goes, and what was sent keeps only its line once it's there.
//
// Never what a password manager copies: clipboard.js never reads past its marks, on any system, and
// the phone apps check theirs (the iPhone's types, Android's EXTRA_IS_SENSITIVE) before anything
// leaves the phone. Its settings (Copy Here, Paste There, or whether phones may take what you copied)
// are changed only by a person: in this computer's own app window, or on a phone paired with it
// (index.js), never by a program with the key, a browser tab, Tailscale or another computer.
//
// Kept in ~/.bridge-ai/passit/ (only you can read it): passit.json (the list and its settings) and
// files/<id>, the bytes of what's passed.
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { execFile } from 'node:child_process'
import { dataFile, ensureDir, writeFileAtomic } from './paths.js'
import * as clipboard from './clipboard.js'
import * as machines from './machines.js'
import * as relay from './relay.js'
import { ITSELF } from './relayproof.js'
import { KEEP_HOURS, LIMITS, KINDS, IMAGE_TYPES, TEXT_MAX, FILE_MAX, kindOfText, cleanName, sizeWords, tooBig } from '../shared/passit.js'

const DIR = dataFile('passit')
const FILE = path.join(DIR, 'passit.json')
const FILES = path.join(DIR, 'files')
const HOUR = 3600e3
const KEEP = KEEP_HOURS * HOUR
const ID = /^[\w-]{16}$/
// How often what waits for a computer is tried again (and anything past its day let go).
const RETRY_MS = Number(process.env.BRIDGE_PASSIT_RETRY_MS) || 15000

const read = () => { try { const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); return { items: Array.isArray(d.items) ? d.items : [], settings: d.settings && typeof d.settings === 'object' ? d.settings : {} } } catch { return { items: [], settings: {} } } }
let st = null
const state = () => (st ||= read())
const save = () => { ensureDir(DIR); try { fs.chmodSync(DIR, 0o700) } catch { /* as it is */ } writeFileAtomic(FILE, JSON.stringify(state()), { mode: 0o600 }) }
// Each item's bytes in a folder of its own, under its own name, so a file put on the clipboard pastes
// as itself (Finder, Explorer).
const bytesOf = (it) => path.join(FILES, it.id, it.name || 'File')
const dropBytes = (it) => { if (it.file) { fs.rm(path.join(FILES, it.id), { recursive: true, force: true }, () => {}); it.file = false } }
const newId = () => randomBytes(12).toString('base64url')
// Where a picture read off the clipboard waits for a moment (only you can read it).
const tmpDir = () => { const d = ensureDir(path.join(DIR, 'tmp')); for (const x of [DIR, d]) { try { fs.chmodSync(x, 0o700) } catch { /* as it is */ } } return d }
// A file that came in is marked on a Mac as from elsewhere (com.apple.quarantine, as a download is),
// so opening one asks first, as for anything downloaded.
const quarantine = (file) => (process.platform !== 'darwin' ? Promise.resolve() : new Promise((resolve) => execFile('/usr/bin/xattr', ['-w', 'com.apple.quarantine', `0081;${Math.floor(Date.now() / 1000).toString(16)};Bridge AI;`, file], { timeout: 5000 }, () => resolve())))

// What index.js gives: tellApp (the desktop app's own feed: a notification as something arrives),
// changed() (every window looks again), notifyPhone(id, note) (a phone's notification, when it has
// them on), admits(id) (a phone let in here: remote.js).
let deps = { tellApp: () => {}, changed: () => {}, notifyPhone: () => {}, admits: () => true }
export const use = (o) => { deps = { ...deps, ...o } }

// ---------- settings: only from this computer's window or a phone of yours (index.js) ----------
//   toClipboard  what arrives goes on this computer's clipboard (on unless turned off)
//   phonesTake   a phone of yours may take what you copied here, on a tap there (off unless you turn
//                it on: kept only once chosen, so one never chosen, as on an install from before this
//                was off by default, is off, and one you turned on stays on)
//   auto         Copy Here, Paste There: the linked computers what you copy here goes to by itself
export function settings() {
  const s = state().settings
  return { toClipboard: s.toClipboard !== false, phonesTake: s.phonesTake === true, auto: Array.isArray(s.auto) ? s.auto.filter((id) => machines.list().some((m) => m.id === id && m.state === 'linked')) : [] }
}
export function setSettings(next = {}) {
  const s = state().settings
  if (typeof next.toClipboard === 'boolean') s.toClipboard = next.toClipboard
  if (typeof next.phonesTake === 'boolean') s.phonesTake = next.phonesTake
  if (Array.isArray(next.auto)) {
    const linked = new Set(machines.list().filter((m) => m.state === 'linked').map((m) => m.id))
    const bad = next.auto.find((id) => !linked.has(id))
    if (bad) throw Object.assign(new Error('Copy Here, Paste There goes only to your computers linked with this one.'), { status: 400 })
    s.auto = [...new Set(next.auto)].slice(0, 16)
  }
  save()
  watchNow()
  deps.changed()
  return settings()
}

// ---------- where things can go ----------
// Your linked computers and the phones paired here (kept, and let in), apart from the one asking.
// For a phone: this computer first.
export function targets(asker) {
  const out = []
  if (asker.kind !== 'here') out.push({ kind: 'here', id: 'here', name: relay.thisName(), online: true })
  for (const m of machines.list()) {
    if (m.state !== 'linked' || (asker.kind === 'computer' && asker.id === m.id)) continue
    out.push({ kind: 'computer', id: m.id, name: m.name, os: m.os || null, online: !!m.online, ...(m.online ? {} : { why: m.error || `${m.name} is offline` }) })
  }
  for (const d of relay.status().devices || []) {
    if (d.kind === 'computer' || d.fresh || !deps.admits(d.id) || (asker.kind === 'phone' && asker.id === d.id)) continue
    out.push({ kind: 'phone', id: d.id, name: d.name, online: !!d.connected })
  }
  return out
}
const targetOf = (asker, to) => targets(asker).find((t) => t.id === to) || null

// ---------- the list ----------
const preview = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 140)
// What a device may see: everything, here; a phone, what it passed and what's for it.
const mine = (asker, it) => asker.kind === 'here' || it.to.id === asker.id || it.from.id === asker.id
const shown = (it, asker) => ({
  id: it.id, kind: it.kind, way: it.way, state: it.state, at: it.at, done: it.done || null, why: it.why || null,
  from: it.from, to: it.to, fromYou: it.from.id === asker.id, toYou: it.to.id === asker.id, name: it.name || null, type: it.type || null, size: it.size, preview: it.preview, auto: !!it.auto, pulled: !!it.pulled, onClipboard: !!it.onClipboard,
  // Words and links whole, for Copy (what was passed out keeps only its line once it's there).
  ...(it.text != null && (asker.kind === 'here' || it.to.id === asker.id) ? { text: it.text } : {}),
  hasFile: !!it.file,
})
// canSet: the one asking may change the settings (index.js: this computer's own window, or a phone
// paired here), so it's given them whole; a browser tab here sees them too, to say where they change.
export function list(asker, { canSet = false } = {}) {
  tidy()
  const items = state().items.filter((it) => mine(asker, it)).sort((a, b) => b.at - a.at).map((it) => shown(it, asker))
  const s = settings()
  const c = clipboard.can()
  return {
    here: relay.thisName(), items, targets: targets(asker), limits: LIMITS, keepHours: KEEP_HOURS,
    // What this computer's clipboard can do, and why not (said, never a button that does nothing).
    clipboard: { read: c.read, write: c.write, watch: c.watch, why: c.why || null, os: c.os },
    settings: asker.kind === 'here' || canSet ? s : { phonesTake: s.phonesTake },
    auto: asker.kind === 'here' || canSet ? autoState() : null,
    canSet: !!canSet,
  }
}

// Once a day is up: what waited is let go (said in its line for another day), and the rest goes.
function tidy() {
  const now = Date.now()
  let changed = false
  const items = state().items
  for (const it of items) {
    if (now - it.at > KEEP && (it.state === 'waiting' || it.state === 'sending')) { it.state = 'expired'; it.why = `${it.to.name} wasn't reachable for ${KEEP_HOURS} hours, so it wasn't passed.`; dropBytes(it); changed = true }
    if (now - it.at > KEEP && it.file) { dropBytes(it); changed = true }
  }
  const keep = items.filter((it) => now - it.at <= 2 * KEEP && (now - it.at <= KEEP || it.state === 'expired' || it.state === 'failed'))
  if (keep.length !== items.length) { for (const it of items) if (!keep.includes(it)) dropBytes(it); state().items = keep; changed = true }
  if (changed) save()
}

// What an item holds here: its bytes, or its words (kept until they're there, and what came in for
// its day), each counted towards every limit alike.
const held = (it) => (it.file || it.text != null ? Number(it.size) || 0 : 0)
// Room for one more of n bytes: what came in or was delivered longest ago goes first; what waits
// stays, and once what waits takes all the room (bytes or items), nothing more is taken.
function makeRoom(n, waitingFor = null) {
  const items = state().items
  if (waitingFor) {
    const waiting = items.filter((it) => it.to.id === waitingFor && (it.state === 'waiting' || it.state === 'sending')).reduce((s, it) => s + held(it), 0)
    if (waiting + n > LIMITS.waitingMB * 1048576) throw Object.assign(new Error(`${sizeWords(waiting)} is waiting for that device already, and Pass It keeps up to ${LIMITS.waitingMB} MB for one that's off. Try again once it has taken what's waiting.`), { status: 413, code: 'waitingFull' })
  }
  const kept = () => items.reduce((s, it) => s + held(it), 0)
  for (const it of [...items].sort((a, b) => a.at - b.at)) {
    if (kept() + n <= LIMITS.keptMB * 1048576 && items.length < LIMITS.items) break
    if (it.state === 'waiting' || it.state === 'sending') continue
    dropBytes(it)
    // (Words are let go with their line.)
    if (items.length >= LIMITS.items || it.text != null) items.splice(items.indexOf(it), 1)
  }
  if (kept() + n > LIMITS.keptMB * 1048576 || items.length >= LIMITS.items) throw Object.assign(new Error(`Pass It keeps up to ${LIMITS.keptMB} MB and ${LIMITS.items} things on ${relay.thisName()}, and what's waiting to be passed takes that now. Try again once your devices have taken what's waiting.`), { status: 413, code: 'full' })
}

// Each device's items in the last minute (a device can't fill this computer), and all the phones
// another of your computers passes on for, together, twice that (it says which phone each is for,
// so a new one each time would be a new limit each time).
const recent = new Map()
function rate(asker) {
  const now = Date.now()
  const counts = [[asker.id, LIMITS.perMinute, asker.name || 'That device'], ...(asker.via ? [[`via:${asker.via}`, 2 * LIMITS.perMinute, `Your phones through ${asker.through}`]] : [])]
  const seen = counts.map(([k]) => (recent.get(k) || []).filter((t) => t > now - 60000))
  for (const [i, [, most, who]] of counts.entries()) if (seen[i].length >= most) throw Object.assign(new Error(`${who} passed ${most} things in the last minute. Wait a moment, then try again.`), { status: 429, code: 'busy' })
  for (const [i, [k]] of counts.entries()) { seen[i].push(now); recent.set(k, seen[i]) }
}

// What's passed, checked: { kind, text } or { kind: 'image' | 'file', name, type, buf | from (a path) }.
function check(what) {
  const kind = KINDS.includes(what?.kind) ? what.kind : null
  if (!kind) throw Object.assign(new Error('Pass It takes words, a link, a picture or a file.'), { status: 400 })
  if (kind === 'text' || kind === 'link') {
    const text = String(what.text ?? '')
    if (!text.trim()) throw Object.assign(new Error('There\'s nothing to pass: copy or type something first.'), { status: 400, code: 'empty' })
    const big = tooBig(kind, Buffer.byteLength(text))
    if (big) throw Object.assign(new Error(big), { status: 413, code: 'tooBig' })
    return { kind: kindOfText(text), text, size: Buffer.byteLength(text), preview: preview(text) }
  }
  const size = what.buf ? what.buf.length : (() => { try { return fs.statSync(what.from).size } catch { return -1 } })()
  if (size < 0) throw Object.assign(new Error('That file isn\'t there any more.'), { status: 404 })
  if (!size) throw Object.assign(new Error('That file is empty, so there\'s nothing to pass.'), { status: 400, code: 'empty' })
  const big = tooBig(kind, size)
  if (big) throw Object.assign(new Error(big), { status: 413, code: 'tooBig' })
  const name = cleanName(what.name, kind === 'image' ? 'Picture' : 'File')
  const type = typeof what.type === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(what.type) ? what.type.toLowerCase() : 'application/octet-stream'
  return { kind: kind === 'image' && !IMAGE_TYPES.includes(type) ? 'file' : kind, name, type, size, preview: name }
}
const keepBytes = (it, what) => {
  ensureDir(path.join(FILES, it.id))
  for (const d of [DIR, FILES, path.join(FILES, it.id)]) { try { fs.chmodSync(d, 0o700) } catch { /* as it is */ } }
  if (what.buf) fs.writeFileSync(bytesOf(it), what.buf, { mode: 0o600 })
  else fs.copyFileSync(what.from, bytesOf(it))
  fs.chmodSync(bytesOf(it), 0o600)
}
const fromOf = (asker) => ({ kind: asker.kind, id: asker.id, name: asker.name || null, ...(asker.through ? { through: asker.through } : {}) })

// ---------- passing ----------
// From the one asking (this computer, or a phone through it) to a device of yours. Returns the item.
export async function send(asker, to, what, { auto = false, pulled = false } = {}) {
  const target = targetOf(asker, to)
  if (!target) throw Object.assign(new Error('That device isn\'t one of yours linked or paired with this computer.'), { status: 404, code: 'notYours' })
  if (target.kind === 'here') return receive(asker, what)
  const c = check(what)
  rate(asker)
  // (A phone of another computer's, passing on through this one: one hop only.)
  if (asker.kind === 'phone' && asker.through && target.kind === 'computer') throw Object.assign(new Error(`Pass it from ${asker.through} instead: it goes one step from the phone.`), { status: 403 })
  makeRoom(c.size, target.kind === 'phone' || !target.online ? target.id : null)
  const it = { id: newId(), way: 'out', ...c, from: fromOf(asker), to: { kind: target.kind, id: target.id, name: target.name }, state: target.kind === 'phone' ? 'waiting' : 'sending', at: Date.now(), ...(auto ? { auto: true } : {}), ...(pulled ? { pulled: true } : {}) }
  if (c.kind !== 'text' && c.kind !== 'link') { keepBytes(it, what); it.file = true }
  state().items.push(it)
  save()
  deps.changed()
  if (target.kind === 'phone') {
    if (!pulled) deps.notifyPhone(target.id, { title: `${it.kind === 'link' ? 'A link' : it.kind === 'image' ? 'A picture' : it.kind === 'file' ? 'A file' : 'Words'} from ${relay.thisName()}`, body: it.kind === 'file' || it.kind === 'image' ? `${it.name}: open Pass It to save it.` : it.preview, url: '/?settings=passit', tag: `passit-${it.id}` })
    return shown(it, asker)
  }
  await deliver(it)
  return shown(it, asker)
}

// One item to the computer it's for, through the link. Waits (and is tried again) while that one's
// off; anything it says no to is said in the item's line.
const delivering = new Set()
async function deliver(it) {
  if (delivering.has(it.id)) return
  delivering.add(it.id)
  try {
    const m = machines.list().find((x) => x.id === it.to.id && x.state === 'linked')
    if (!m) { it.state = 'failed'; it.why = `${it.to.name} isn't linked with this computer any more.`; dropBytes(it); return }
    if (!m.online) { it.state = 'waiting'; it.why = `Waiting for ${m.name}: it's offline. It's passed once it's back, within ${KEEP_HOURS} hours.`; return }
    const body = it.file ? fs.readFileSync(bytesOf(it)) : Buffer.from(it.text)
    const q = new URLSearchParams({ kind: it.kind, ...(it.name ? { name: it.name } : {}), ...(it.type ? { type: it.type } : {}), ...(it.auto ? { auto: '1' } : {}) })
    // As this computer itself, or for the phone of its it came from (that computer says so).
    const who = it.from.kind === 'phone' ? machines.forDevice(it.from.id) : [[ITSELF, '1']]
    let r
    try {
      r = await machines.exchange(m.id, { method: 'POST', u: `/api/passit/in?${q}`, headers: [['content-type', 'application/octet-stream'], ...who], body, ms: 30000 })
    } catch (e) {
      it.state = 'waiting'
      it.why = `Waiting for ${m.name}: ${e.message}. It's tried again by itself.`
      return
    }
    const j = await r.json()
    if (r.status === 404 && j?.error === 'Not found') { it.state = 'failed'; it.why = `Update Bridge AI on ${m.name} to pass things to it.`; dropBytes(it); return }
    if (r.status >= 400) { it.state = 'failed'; it.why = j?.error || `${m.name} said no (${r.status}).`; dropBytes(it); return }
    it.state = 'delivered'
    it.done = Date.now()
    it.why = null
    it.onClipboard = !!j?.item?.onClipboard
    // There now: the bytes go from here, and only its line stays.
    dropBytes(it)
    if (it.kind === 'text' || it.kind === 'link') it.text = null
  } finally {
    delivering.delete(it.id)
    save()
    deps.changed()
  }
}
// What waits for a computer, tried again while it's on (every RETRY_MS, and as Pass It is looked at).
export async function retry() {
  tidy()
  const online = new Set(machines.list().filter((m) => m.online).map((m) => m.id))
  for (const it of state().items) if (it.way === 'out' && it.to.kind === 'computer' && (it.state === 'waiting' || it.state === 'sending') && online.has(it.to.id)) await deliver(it).catch(() => {})
}

// Something for this computer, from a device of yours (a linked computer itself, or a phone paired
// here or through one): kept for a day, put on the clipboard (unless that's turned off), and said.
export async function receive(asker, what, { auto = false } = {}) {
  const c = check(what)
  rate(asker)
  makeRoom(c.size)
  const it = { id: newId(), way: 'in', ...c, from: fromOf(asker), to: { kind: 'here', id: 'here', name: relay.thisName() }, state: 'delivered', at: Date.now(), done: Date.now(), ...(auto ? { auto: true } : {}) }
  if (c.kind !== 'text' && c.kind !== 'link') { keepBytes(it, what); it.file = true; await quarantine(bytesOf(it)) }
  state().items.push(it)
  if (settings().toClipboard && clipboard.can().write) {
    try { await clipboard.write(it.file ? { kind: it.kind, path: bytesOf(it), type: it.type } : { kind: it.kind, text: it.text }); it.onClipboard = true; lastOwn = hashOf(it) } catch (e) { it.why = `It didn't go on the clipboard: ${e.message}` }
  }
  save()
  deps.changed()
  const who = asker.through ? `${asker.name}, through ${asker.through}` : asker.name || 'your device'
  const what2 = it.kind === 'link' ? 'A link' : it.kind === 'image' ? 'A picture' : it.kind === 'file' ? 'A file' : 'Words'
  deps.tellApp('passed', { id: it.id, title: `${what2} from ${who}`, body: it.onClipboard ? `On the clipboard: paste it anywhere. ${it.preview}` : it.preview, auto: !!auto })
  return shown(it, { kind: 'here' })
}

// What you copied here, passed to one of your devices (asker here), or taken by a phone of yours on a
// tap there (asker: that phone, to itself), when this computer lets phones take it.
export async function copied(asker, to) {
  const forPhone = asker.kind === 'phone'
  if (forPhone && !settings().phonesTake) throw Object.assign(new Error(`${relay.thisName()} doesn't let phones take what's copied there. Turn that on in Pass It, on ${relay.thisName()} or a phone paired with it.`), { status: 403, code: 'phonesTakeOff' })
  if (forPhone && asker.through) throw Object.assign(new Error(`Open ${relay.thisName()} on the phone to take what's copied there.`), { status: 403 })
  const got = await clipboard.read({ asked: forPhone, dir: tmpDir() })
  const say = (msg, code, status = 409) => { throw Object.assign(new Error(msg), { status, code }) }
  if (got.unavailable) say(got.unavailable, 'unavailable')
  if (got.withheld) say(got.said, 'withheld')
  if (got.ask) say(`macOS asks before Bridge AI reads what you copied on ${relay.thisName()} without a click there. Pass it from ${relay.thisName()} once, or set Bridge AI to Allow in System Settings › Privacy & Security there.`, 'ask')
  if (got.denied) say(`macOS doesn't let Bridge AI read what you copied on ${relay.thisName()}. That's changed in System Settings › Privacy & Security there.`, 'denied')
  if (got.empty) say(`There's nothing on ${relay.thisName()}'s clipboard to pass. Copy something first.`, 'empty')
  if (got.folder) say('A folder can\'t be passed: copy a file, or send the folder with Send to, in Files.', 'folder')
  if (got.tooBig) say(tooBig(got.kind === 'text' || got.kind === 'link' ? got.kind : 'file', got.tooBig) || 'That\'s too big to pass.', 'tooBig', 413)
  try {
    const what = got.kind === 'image' ? { kind: 'image', name: `Picture.${got.type === 'image/png' ? 'png' : got.type.split('/')[1]}`, type: got.type, from: got.path } : got.kind === 'file' ? { kind: 'file', name: got.name, type: typeOfName(got.name), from: got.path } : { kind: got.kind, text: got.text }
    const it = await send(forPhone ? { kind: 'here', id: 'here', name: relay.thisName() } : asker, forPhone ? asker.id : to, what, { pulled: forPhone })
    // (Said here too, each time: a phone taking what's copied here is never silent.)
    if (forPhone) deps.tellApp('passed', { id: it.id, title: `${asker.name || 'Your phone'} took what you copied`, body: it.preview })
    return it
  } finally {
    if (got.kind === 'image') fs.rm(got.path, { force: true }, () => {})
  }
}
const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', pdf: 'application/pdf', txt: 'text/plain', zip: 'application/zip' }
const typeOfName = (n) => TYPES[String(n).split('.').pop().toLowerCase()] || 'application/octet-stream'

// A phone takes what's for it: { item, text } for words and links (it's then taken); a picture or a
// file is taken as it's downloaded (file()).
const theirs = (asker, id) => {
  const it = ID.test(String(id)) ? state().items.find((x) => x.id === id) : null
  if (!it || !mine(asker, it)) throw Object.assign(new Error('That isn\'t in Pass It any more.'), { status: 404 })
  return it
}
export function take(asker, id) {
  const it = theirs(asker, id)
  if (it.to.id !== asker.id && asker.kind !== 'here') throw Object.assign(new Error('That wasn\'t passed to this device.'), { status: 403 })
  taken(it)
  return { item: shown(it, asker), ...(it.text != null ? { text: it.text } : {}) }
}
function taken(it) {
  if (it.way !== 'out' || it.to.kind !== 'phone' || it.state !== 'waiting') return
  it.state = 'delivered'
  it.done = Date.now()
  save()
  deps.changed()
}
export function file(asker, id) {
  const it = theirs(asker, id)
  if (!it.file || !fs.existsSync(bytesOf(it))) throw Object.assign(new Error('It isn\'t kept here any more: anything passed is kept for a day.'), { status: 404 })
  return { path: bytesOf(it), name: it.name || 'File', type: it.type || 'application/octet-stream', done: () => taken(it) }
}
// What came in, on this computer's clipboard again.
export async function again(id) {
  const it = theirs({ kind: 'here' }, id)
  if (it.way !== 'in') throw Object.assign(new Error('Only what came in is put on the clipboard here.'), { status: 400 })
  if (!it.file && it.text == null) throw Object.assign(new Error('It isn\'t kept here any more.'), { status: 404 })
  await clipboard.write(it.file ? { kind: it.kind, path: bytesOf(it), type: it.type } : { kind: it.kind, text: it.text })
  it.onClipboard = true
  lastOwn = hashOf(it)
  save()
  return shown(it, { kind: 'here' })
}
export function remove(asker, id) {
  const it = theirs(asker, id)
  dropBytes(it)
  state().items = state().items.filter((x) => x !== it)
  save()
  deps.changed()
  return { ok: true }
}
export function clear(asker) {
  const items = state().items
  for (const it of items) if (mine(asker, it) && !(it.state === 'waiting' && asker.kind !== 'here')) dropBytes(it)
  state().items = items.filter((it) => !mine(asker, it) || (it.state === 'waiting' && asker.kind !== 'here'))
  save()
  deps.changed()
  return { ok: true }
}

// ---------- Copy Here, Paste There ----------
// What you copy here goes to the computers you ticked, by itself, as you copy it: words, links and
// pictures (a file copied in Finder is passed with Pass It). Never what a password manager marked,
// nor what arrived from one of your devices (lastOwn, and OWN_MARK), nor the same thing twice running.
let stopWatch = null
let lastOwn = null // what Bridge AI itself last put on the clipboard
let lastSent = null
let autoLast = null // { at, ok, why, to } for Settings to say how it's going
const hashOf = (x) => createHash('sha256').update(x.text != null ? `t:${x.text}` : `f:${x.size}:${x.name}`).digest('hex')
function autoState() {
  const c = clipboard.can()
  return { on: settings().auto.length > 0, can: c.watch, why: c.watch ? null : (c.why || 'Copy Here, Paste There works on a Mac for now. Pass It, and the box here, work on this computer as they are.'), last: autoLast }
}
async function onCopy() {
  const to = settings().auto
  if (!to.length) return
  const got = await clipboard.read({ asked: true, dir: tmpDir() }).catch((e) => ({ unavailable: e.message }))
  const note = (o) => { autoLast = { at: Date.now(), ...o }; deps.changed() }
  try {
    if (got.withheld) return note({ ok: false, why: got.said })
    if (got.ask || got.denied) return note({ ok: false, why: 'macOS asks before Bridge AI reads what you copy without a click. Set Bridge AI to Allow in System Settings › Privacy & Security for Copy Here, Paste There.' })
    if (got.unavailable) return note({ ok: false, why: got.unavailable })
    if (got.empty || got.own || got.folder || got.kind === 'file') return
    if (got.tooBig) return note({ ok: false, why: tooBig(got.kind === 'image' ? 'file' : 'text', got.tooBig) })
    const what = got.kind === 'image' ? { kind: 'image', name: 'Picture.png', type: got.type, from: got.path } : { kind: got.kind, text: got.text }
    const h = hashOf(got.kind === 'image' ? { size: got.size, name: 'Picture.png' } : got)
    if (h === lastOwn || h === lastSent) return
    lastSent = h
    const here = { kind: 'here', id: 'here', name: relay.thisName() }
    const sent = []
    for (const id of to) {
      try { const it = await send(here, id, what, { auto: true }); sent.push(it.to.name) } catch (e) { note({ ok: false, why: e.message }) }
    }
    if (sent.length) note({ ok: true, to: sent })
  } finally {
    if (got.kind === 'image') fs.rm(got.path, { force: true }, () => {})
  }
}
let copyChain = Promise.resolve()
function watchNow() {
  const on = settings().auto.length > 0 && clipboard.can().watch
  if (on && !stopWatch) stopWatch = clipboard.watch(() => { copyChain = copyChain.then(onCopy, onCopy) })
  if (!on && stopWatch) { stopWatch(); stopWatch = null }
}

let timer = null
export function start() {
  tidy()
  // (What was being sent as Bridge AI stopped waits again.)
  for (const it of state().items) if (it.state === 'sending') it.state = 'waiting'
  watchNow()
  timer = setInterval(() => { retry().catch(() => {}) }, RETRY_MS)
  timer.unref?.()
}
export function stop() { clearInterval(timer); stopWatch?.(); stopWatch = null }
export { TEXT_MAX, FILE_MAX }
