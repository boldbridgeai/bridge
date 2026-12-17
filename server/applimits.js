// Computer Use's limits by app (Settings › You › App Limits; shared/screenpilot.js appLimit and its
// defaults): what it may do in each app, Allowed, View Only (looking and pointing) or Never (nothing
// there at all), set by the person, over the defaults (banks and password managers View Only,
// terminals Click Only, Finder and System Settings asking first).
//   list()       for Settings: the apps with a limit (by default or by you) that are installed here or
//                that Computer Use came across, each with its default and yours; and the rest of
//                those, for Add App
//   set()        a choice: tightening from anything that may ask; loosening (anything looser than
//                the app's limit now) only from someone at this computer in Bridge AI's own window,
//                with no agent holding the screen (index.js checks, then passes loosen: true)
//   forExecutor  what screenexec.js and screenuse.js take: limits(), neverNames(), seen()
// Kept where an agent can't change them: the choices sealed (signstore.js, with the app's key from
// the Keychain, bound to their name), so a file written by another program doesn't open as yours.
// Beside them, in the open, the ones you tightened (tightened.json), so a sealed file that's gone or
// won't open keeps them; anything there only ever tightens. A looser-than-default choice is taken
// only from a file sealed with the app's own key (never a key file in the data folder, which any
// program running as you can read). Apps came across (seen.json, in the open) only fill the list.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { DATA, HOME, writeFileAtomic } from './paths.js'
import * as sealed from './signstore.js'
import { appKeys } from './appkeys.js'
import { APP_LEVELS, levelRank, defaultLimit, appKey } from '../shared/screenpilot.js'

const DIR = path.join(DATA, 'computer-use')
const FILE = path.join(DIR, 'apps.bin')
const TIGHT = path.join(DIR, 'tightened.json')
const SEEN = path.join(DIR, 'seen.json')
const NAME = 'computer-use-apps'
const NOTE = 'computerUseApps' // { n, tight }: how many choices there are, and what's tightened, kept with the signatures' sealed list too
const OWN = /^dev\.bridge-ai\.app(?:\.|$)/i // Bridge AI's own: never used, whatever's set (shared/screenpilot.js)
const SEEN_MAX = 200
const LOOK_MS = 8000
const KEEP_MS = 60 * 60_000
// What a person may pick (the defaults' own, Click Only and Asks First, by going back to the default).
export const PICKS = ['allow', 'view', 'never']
const okId = (id) => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{1,150}$/.test(id)
const plainName = (n) => String(n || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60)
const err = (status, message, code) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) })
const readJson = (f) => { try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); return j && typeof j === 'object' && !Array.isArray(j) ? j : {} } catch { return {} } }

// ---------- the choices ----------
// { id (lower case): { level, name, at } }; level null: listed (Add App) at its default.
let mine = {}
let tight = {} // id -> level, each stricter than its default when written
let opened = false // the sealed file opened (or wasn't there): false, only tightened.json counts
let byApp = false // sealed with the app's own key
let ends = {} // route -> the base URL the person allowed Computer Use to send the screen to
let lost = false // the sealed file is gone while what's kept with the signatures says there were choices
let lostHard = false // ...and what was tightened can't be known either (that list itself gone or put back)
let ver = 0 // each save a version higher, kept in the sealed file and with the signatures' list
let loading = null
let seen = readJson(SEEN)
function clean(o) {
  const out = {}
  for (const [k, v] of Object.entries(o || {})) {
    if (!okId(k) || !v || typeof v !== 'object') continue
    out[appKey(k)] = { level: APP_LEVELS.includes(v.level) ? v.level : null, name: plainName(v.name) || null, at: typeof v.at === 'string' ? v.at.slice(0, 30) : null }
  }
  return out
}
const levels = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, v]) => okId(k) && APP_LEVELS.includes(v)).map(([k, v]) => [appKey(k), v]))
// Two maps of what's tightened as one, the stricter of each.
const stricter = (a, b) => { const out = { ...a }; for (const [k, v] of Object.entries(b)) if (!out[k] || levelRank(v) > levelRank(out[k])) out[k] = v; return out }
async function load() {
  tight = levels(readJson(TIGHT))
  // (What's tightened, as kept with the signatures' sealed list: where that list is, read; nothing is
  // made by looking. It counts with what's in the open, the stricter of the two, so neither file taken
  // away nor an older copy of the sealed one put back loosens anything.)
  const there = fs.existsSync(path.join(sealed.DIR, 'store.bin'))
  const note = there ? await sealed.noteOf(NOTE).catch(() => null) : null
  tight = stricter(tight, levels(note?.tight))
  try {
    const buf = await fsp.readFile(FILE)
    const j = JSON.parse((await sealed.open(NAME, buf)).toString('utf8'))
    ver = Number.isInteger(j.ver) ? j.ver : 0
    // (An older copy of it put back, as what's kept with the signatures' list says: none of it taken,
    // what's tightened holds, and it's said.)
    if (Number(note?.v) > ver) { const e = new Error('older'); e.code = 'older'; throw e }
    mine = clean(j.apps)
    ends = Object.fromEntries(Object.entries(j.endpoints && typeof j.endpoints === 'object' ? j.endpoints : {}).filter(([k, v]) => /^[a-z]{2,20}$/.test(k) && typeof v === 'string' && v.length < 300))
    opened = true
  } catch (e) {
    mine = {}
    ends = {}
    // (None yet: nothing chosen, unless what's kept with the signatures says there were: then they
    // were taken away; what was tightened holds (above), nothing is loosened, and it's said, until the
    // person sets them again. That list itself gone while the app heard of a version of it, or an older
    // copy of it put back: what was tightened can't be known either, so Computer Use and an agent's
    // screen tools wait. One that doesn't open: only what's tightened counts.)
    opened = e.code === 'ENOENT'
    if (e.code === 'older') { lost = true; ver = Number(note.v) }
    if (opened) {
      const older = there ? await sealed.olderNote().catch(() => null) : null
      const hard = !!older || (!there && (appKeys().state?.v || 0) > 0)
      if (Number(note?.n) > 0 || hard) { lost = true; lostHard = hard; opened = false }
    }
  }
  byApp = sealed.sealedWith()?.by === 'app'
}
export const ready = () => (loading ||= load().catch(() => { opened = false }))
ready()

// Each app's limit now, by id: its choice, taken looser than its default only from the app's own
// sealed file, and never looser than what's tightened in the open.
let cache = null
function limitsNow() {
  if (cache) return cache
  const out = {}
  for (const [id, v] of Object.entries(mine)) {
    if (!v.level) continue
    if (levelRank(v.level) < levelRank(defaultLimit(id)) && !byApp) continue
    out[id] = v.level
  }
  for (const [id, lvl] of Object.entries(tight)) {
    const now = out[id] || defaultLimit(id)
    if (levelRank(lvl) > levelRank(now)) out[id] = lvl
  }
  cache = out
  return out
}
export const levelOf = (id) => limitsNow()[appKey(id)] || defaultLimit(id)

async function save() {
  cache = null
  await fsp.mkdir(DIR, { recursive: true, mode: 0o700 })
  ver = Math.max(ver, Number((await sealed.noteOf(NOTE).catch(() => null))?.v) || 0) + 1
  writeFileAtomic(FILE, await sealed.seal(NAME, Buffer.from(JSON.stringify({ v: 1, ver, apps: mine, endpoints: ends }))), { mode: 0o600 })
  opened = true
  lost = false
  lostHard = false
  byApp = sealed.sealedWith()?.by === 'app'
  // (What's tightened past its default, in the open too, and with the signatures' sealed list: only
  // ever tighter.)
  const t = {}
  for (const [id, v] of Object.entries(mine)) if (v.level && levelRank(v.level) > levelRank(defaultLimit(id))) t[id] = v.level
  writeFileAtomic(TIGHT, JSON.stringify(t, null, 1), { mode: 0o600 })
  tight = t
  await sealed.setNote(NOTE, { n: Object.keys(mine).length + Object.keys(ends).length, tight: t, v: ver }).catch(() => {})
}

// A choice for one app: level 'allow', 'view', 'never', or null for its default. loosen: the caller
// checked this asker may loosen (someone at the computer in the app's own window). Throws 403 for a
// loosening without it, saying where it's done.
export async function set(id, level, { name = null, loosen = false, where = 'this computer' } = {}) {
  await ready()
  if (!okId(id)) throw err(400, 'Which app? Its bundle id, such as com.apple.Safari.')
  if (OWN.test(id)) throw err(400, 'Bridge AI\'s own windows are never used by Computer Use, whatever\'s set here.')
  if (level !== null && !PICKS.includes(level)) throw err(400, 'Allowed, View Only or Never.')
  const k = appKey(id)
  const was = levelOf(k)
  const to = level || defaultLimit(k)
  if (levelRank(to) < levelRank(was) && !loosen) throw err(403, `An app's limit is loosened only at ${where}, in Bridge AI's own window, while no agent is using the screen. Tightening it works from anywhere.`, 'loosen')
  // (A sealed file that didn't open: left as it is, for a run that can open it, and tightening only,
  // in the open, as anything looser couldn't be told from a copy put back.)
  if (!opened) {
    if (levelRank(to) < levelRank(was)) throw err(409, 'Your app limits couldn\'t be opened this time, so none is loosened until they can. Quit and reopen Bridge AI.', 'sealed')
    if (levelRank(to) > levelRank(defaultLimit(k))) {
      tight = { ...tight, [k]: to }
      await fsp.mkdir(DIR, { recursive: true, mode: 0o700 })
      writeFileAtomic(TIGHT, JSON.stringify(tight, null, 1), { mode: 0o600 })
      cache = null
      const was = await sealed.noteOf(NOTE).catch(() => null)
      await sealed.setNote(NOTE, { n: Math.max(1, Number(was?.n) || 0), tight, v: Number(was?.v) || ver }).catch(() => {})
    }
    return { id: k, level: levelOf(k) }
  }
  const known = mine[k] || {}
  mine = { ...mine, [k]: { level: level || null, name: plainName(name) || known.name || nameOf(k) || null, at: new Date().toISOString() } }
  await save()
  return { id: k, level: levelOf(k) }
}

// ---------- the apps here ----------
// Came across by Computer Use (an app under its point, or in front): kept for the list.
let seenTimer = null
export function noteSeen(id, name) {
  if (!okId(id)) return
  const k = appKey(id)
  const n = plainName(name)
  if (seen[k] && (seen[k].name === n || !n)) return
  seen = { ...seen, [k]: { name: n || seen[k]?.name || null, at: new Date().toISOString() } }
  const keys = Object.keys(seen)
  if (keys.length > SEEN_MAX) for (const x of keys.sort((a, b) => String(seen[a].at).localeCompare(String(seen[b].at))).slice(0, keys.length - SEEN_MAX)) delete seen[x]
  clearTimeout(seenTimer)
  seenTimer = setTimeout(() => { try { fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }); writeFileAtomic(SEEN, JSON.stringify(seen), { mode: 0o600 }) } catch { /* only for the list */ } }, 1000)
  seenTimer.unref?.()
}

// Installed: the apps in the Applications folders (and Finder), by the bundle id in each one's
// Info.plist (read as text), else Spotlight's for it. Nothing here asks the system anything that needs
// your say. Looked for in the background, kept an hour.
const plistId = (text) => /<key>CFBundleIdentifier<\/key>\s*<string>([^<]{2,150})<\/string>/.exec(text)?.[1]?.trim() || null
const plistName = (text) => /<key>CFBundleDisplayName<\/key>\s*<string>([^<]{1,80})<\/string>/.exec(text)?.[1]?.trim() || /<key>CFBundleName<\/key>\s*<string>([^<]{1,80})<\/string>/.exec(text)?.[1]?.trim() || null
function output(bin, args) {
  return new Promise((resolve) => { execFile(bin, args, { timeout: LOOK_MS, maxBuffer: 8 * 1024 * 1024 }, (e, out) => resolve(e && !out ? '' : String(out || ''))) })
}
export async function lookInstalled({ env = process.env, home = HOME, platform = process.platform } = {}) {
  if (platform !== 'darwin') return {}
  // (BRIDGE_APPLICATIONS, the tests': the computer's own Applications folder, and nothing of the system's.)
  const test = !!env.BRIDGE_APPLICATIONS
  const dirs = test ? [env.BRIDGE_APPLICATIONS, path.join(home, 'Applications')] : ['/Applications', '/Applications/Utilities', '/System/Applications', '/System/Applications/Utilities', path.join(home, 'Applications')]
  const found = {}
  const unread = []
  for (const dir of dirs) {
    const names = await fsp.readdir(dir).catch(() => [])
    for (const f of names.filter((x) => x.endsWith('.app')).slice(0, 600)) {
      const at = path.join(dir, f)
      const text = await fsp.readFile(path.join(at, 'Contents', 'Info.plist'), 'utf8').catch(() => '')
      const id = text.startsWith('bplist') ? null : plistId(text)
      const name = plainName((text.startsWith('bplist') ? null : plistName(text)) || f.slice(0, -4))
      if (okId(id)) found[appKey(id)] = { name }
      else unread.push({ at, name })
    }
  }
  if (!test) {
    found['com.apple.finder'] ||= { name: 'Finder' }
    // (Info.plists in binary: their ids from Spotlight's index, in one ask.)
    if (unread.length) {
      const out = await output('/usr/bin/mdfind', [...dirs.flatMap((d) => ['-onlyin', d]), '-attr', 'kMDItemCFBundleIdentifier', 'kMDItemContentType == "com.apple.application-bundle"'])
      const byPath = new Map()
      for (const line of out.split('\n')) { const m = /^(\/.*?\.app) {3}kMDItemCFBundleIdentifier = (.+)$/.exec(line.trim()); if (m) byPath.set(m[1], m[2].trim()) }
      for (const u of unread) { const id = byPath.get(u.at); if (okId(id)) found[appKey(id)] ||= { name: u.name } }
    }
  }
  return found
}
let installed = null // { at, apps }
let looking = null
function refresh() {
  looking ||= lookInstalled().catch(() => ({})).then((apps) => { installed = { at: Date.now(), apps }; looking = null; return installed })
  return looking
}
const nameOf = (k) => mine[k]?.name || installed?.apps?.[k]?.name || seen[k]?.name || null

// For Settings: { apps: [{ id, name, default, mine, level, installed, seen }], more: [{ id, name }],
// opened }. Each listed one has a limit by default or by you; more: the rest installed or came
// across, for Add App.
export async function list() {
  await ready()
  if (!installed || Date.now() - installed.at > KEEP_MS) await Promise.race([refresh(), new Promise((r) => { setTimeout(r, 2500).unref?.() })])
  const ids = new Set([...Object.keys(installed?.apps || {}), ...Object.keys(seen), ...Object.keys(mine), ...Object.keys(tight)])
  const apps = []
  const more = []
  for (const id of ids) {
    if (OWN.test(id)) continue
    const name = nameOf(id) || id
    const def = defaultLimit(id)
    const own = mine[id]
    if (def !== 'allow' || own || tight[id]) apps.push({ id, name, default: def, mine: own?.level || null, level: levelOf(id), installed: !!installed?.apps?.[id], seen: !!seen[id] })
    else more.push({ id, name })
  }
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id)
  return { apps: apps.sort(byName), more: more.sort(byName).slice(0, 400), opened, lost, lostHard, looked: !!installed }
}
// Taken away outside Bridge AI (lost): set again from here, at the computer in its own window (index.js
// checks): what's tightened in the open is kept as chosen, the rest at their defaults.
export async function again() {
  await ready()
  mine = Object.fromEntries(Object.entries(tight).map(([id, level]) => [id, { level, name: nameOf(id), at: new Date().toISOString() }]))
  ends = {}
  await save()
  return { lost }
}
export const isLost = () => lost
export const isLostHard = () => lostHard

// ---------- where Computer Use may send the screen ----------
// A model whose address was set by hand (chatmodels.js endpointOf: { route, base }): only once the
// person allowed that very address, at the computer in Bridge AI's own window (index.js checks), and
// only from a file sealed with the app's own key. A different address later is asked about again.
export const endpointOk = (ep) => !ep || (byApp && opened && ends[ep.route] === ep.base)
export async function allowEndpoint(ep) {
  await ready()
  if (!ep?.route || typeof ep.base !== 'string') throw err(400, 'Which address?')
  if (!opened) throw err(409, lost ? 'Your App Limits were taken away outside Bridge AI: set them again in Settings › You › App Limits first.' : 'Your Computer Use choices couldn\'t be opened this time, so no address is allowed until they can. Quit and reopen Bridge AI.', 'sealed')
  ends = { ...ends, [ep.route]: ep.base.slice(0, 300) }
  await save()
  return { ok: true, allowed: endpointOk(ep) }
}

// What the executors take (screenexec.js apps).
export const forExecutor = {
  ready: () => ready(),
  lost: () => lostHard,
  endpointOk: (ep) => endpointOk(ep),
  limits: () => limitsNow(),
  neverNames: () => Object.entries(limitsNow()).filter(([, l]) => l === 'never').map(([id]) => nameOf(id)).filter(Boolean).map((n) => n.toLowerCase()),
  seen: (id, name) => noteSeen(id, name),
}
