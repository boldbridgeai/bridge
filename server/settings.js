// Your settings file (~/.bridge-ai/config.json): read, change and validate it from the app, find a
// location, and work out a sensible first-run setup from what's already on this device.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { ROOT, dataFile, ensureDir, DATA, IS_MAC, writeFileAtomic, outOfBeta } from './paths.js'
import { gitReady } from './gitready.js'
import { reservedIn, parseWithout } from './reserved.js'

export const FILE = dataFile('config.json')
// Changes to these only take effect when the server starts again. (herdr.session applies at once.)
export const RESTART_KEYS = ['port', 'host', 'runtime', 'allowedHosts']

const readJSON = (f, d = {}) => { try { return parseWithout(fs.readFileSync(f, 'utf8')) } catch { return d } }
export const readUser = () => readJSON(FILE)
export const readRaw = () => { try { return fs.readFileSync(FILE, 'utf8') } catch { return '{\n}\n' } }
export const defaults = () => readJSON(path.join(ROOT, 'config.example.json'))

function writeUser(obj) {
  ensureDir(DATA)
  writeFileAtomic(FILE, `${JSON.stringify(obj, null, 2)}\n`)
}

// Which top-level keys differ, so the app can say what needs a restart.
const changedKeys = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))

// Your settings with a patch merged in. Objects merge one level deep; null removes a key. A Beta
// Features switch for a feature out of beta, sent the old way, is saved as that feature's setting
// (paths.js outOfBeta).
export function merged(before, p) {
  const next = { ...before }
  for (const [k, v] of Object.entries(p)) {
    if (v === null) delete next[k]
    else if (v && typeof v === 'object' && !Array.isArray(v) && next[k] && typeof next[k] === 'object' && !Array.isArray(next[k])) next[k] = { ...next[k], ...v }
    else next[k] = v
  }
  return outOfBeta(next)
}
// Watching the call's window, once it's settled which (index.js, as Bridge AI starts), isn't left out
// again: the next start would settle it by another switch, turned on for something else.
function staysSettled(before, next) {
  if (typeof before.meetings?.screenWatch !== 'boolean' || typeof next.meetings?.screenWatch === 'boolean') return next
  return { ...next, meetings: { ...next.meetings, screenWatch: false } }
}
// ...saved.
export function patch(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('Settings must be an object')
  namesOk(p)
  const before = readUser()
  const next = staysSettled(before, merged(before, p))
  writeUser(next)
  return changedKeys(before, next)
}

// One key set whole, not merged (null removes it), for a list where taking one out must stick (the
// AI providers a phone may send to, aiconsent.js). The keys that changed.
export function setKey(key, value) {
  const before = readUser()
  const next = { ...before }
  if (value == null) delete next[key]
  else next[key] = value
  writeUser(next)
  return changedKeys(before, next)
}

// A name every object has already (reserved.js), as a setting's at any depth: refused, saying which.
function namesOk(obj) {
  const bad = reservedIn(obj)
  if (bad) throw Object.assign(new Error(`"${bad}" can't be the name of a setting, so nothing was saved.`), { status: 400 })
}
// The groups what may not be changed from just anywhere is looked for in (index.js settingsKept). One
// that isn't a group ("meetings": "x") is refused, never read as one with nothing in it.
const GROUPS = ['trials', 'chief', 'updates', 'remoteScreen', 'mcpServer', 'obsidianSync', 'meetings', 'memory', 'mac', 'desktop', 'computerUse', 'usage', 'shareLinks', 'bots']
export function groupsOk(obj) {
  namesOk(obj)
  const bad = GROUPS.find((k) => obj?.[k] != null && (typeof obj[k] !== 'object' || Array.isArray(obj[k])))
  if (bad) throw Object.assign(new Error(`"${bad}" in the settings holds a group ({ ... }), so nothing was saved.`), { status: 400 })
  switchesOk(obj)
}
// The switches looked at there, and those that are on until turned off: on, off, or not said (null, or
// left out). Anything else could be read as off by one look and as on by the next, so it's never saved.
const SWITCHES = {
  meetings: ['screenWatch', 'callVideo', 'answers'], mcpServer: ['on'], obsidianSync: ['on', 'memory'], usage: ['everywhere'], remoteScreen: ['on'],
  shareLinks: ['on'], memory: ['shareAboutYou'], mac: ['quickActions'], desktop: ['dockHidden'], bots: ['on'], computerUse: ['here'],
}
const oddSwitches = (obj) => [...Object.entries(SWITCHES), ['trials', Object.keys(obj?.trials && typeof obj.trials === 'object' ? obj.trials : {})]]
  .flatMap(([k, fields]) => fields.filter((f) => obj?.[k]?.[f] != null && typeof obj[k][f] !== 'boolean').map((f) => [k, f]))
function switchesOk(obj) {
  const [bad] = oddSwitches(obj)
  if (bad) throw Object.assign(new Error(`"${bad[1]}" in "${bad[0]}" in the settings is true or false, so nothing was saved.`), { status: 400 })
}
// The text you edited, as what the file would hold: a JSON object, its groups groups.
export function parseRaw(text) {
  let obj
  try { obj = JSON.parse(text) } catch (e) { throw Object.assign(new Error(`Not valid JSON: ${e.message}`), { status: 400 }) }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw Object.assign(new Error('The file must hold a JSON object ({ ... })'), { status: 400 })
  groupsOk(obj)
  return outOfBeta(obj)
}
// Replace the whole file with text you edited.
export function replaceRaw(text) {
  const before = readUser()
  const obj = staysSettled(before, parseRaw(text))
  writeUser(obj)
  return changedKeys(before, obj)
}

// ---------- The model meeting notes are written with ----------
// One place: Models for Each Task's Meeting notes (jobModels.notes, with the ones to fall back on).
// Settings › Meetings & Voice had a model of its own for the notes (meetings.model), which also went
// ahead of AI Assist's, Mail's, live suggestions', the board's and the cleanup's own. Picked there
// (before 3.22.0, or sent by an app that still has it), it goes first in Meeting notes' row instead,
// so the notes keep it, and every other task goes by its own row. falls: the models the notes fell
// back on with it (index.js notesFallbacks: up to three of the others you have, in the order they
// were tried), after it in the row, so it falls back as it did; a row there before stays after them.
// (A row can't end in Automatic, so those models are named.)
export const MODEL_ID = /^[a-z][\w-]*:\S{1,200}$/
export const notesPick = (o) => (o?.meetings && typeof o.meetings === 'object' && 'model' in o.meetings ? o.meetings.model : undefined)
export function notesModel(o, falls = []) {
  if (notesPick(o) === undefined) return o
  const { model, ...meetings } = o.meetings
  const next = { ...o, meetings }
  if (typeof model === 'string' && MODEL_ID.test(model)) {
    const had = Array.isArray(o.jobModels?.notes) ? o.jobModels.notes : []
    const row = [...new Set([model, ...falls, ...had].filter((x) => typeof x === 'string' && MODEL_ID.test(x)))].slice(0, 6)
    next.jobModels = { ...(o.jobModels && typeof o.jobModels === 'object' ? o.jobModels : {}), notes: row }
  }
  return next
}
// One in the file now (saved before 3.22.0, sent since, or typed into it), moved with what it fell
// back on: the keys that changed.
export function moveNotesModel(falls = []) {
  const before = readUser()
  const next = notesModel(before, falls)
  if (next === before) return []
  writeUser(next)
  return changedKeys(before, next)
}

// As the server starts: a settings file from before 3.22.0 with Beta Features switches for the
// features out of beta, saved with those switches as their settings, once. Nothing is written when
// there are none, or when the file can't be read.
export function settle() {
  const before = readUser()
  const next = outOfBeta(before)
  if (next === before) return []
  writeUser(next)
  return changedKeys(before, next)
}

// And one of those switches in the file that's neither on nor off (typed there, or saved by a version
// that took it): off, and its name comes back, to be said.
export function settleSwitches() {
  const before = readUser()
  const odd = oddSwitches(before)
  if (!odd.length) return []
  const next = { ...before }
  for (const [k, f] of odd) next[k] = { ...next[k], [f]: false }
  writeUser(next)
  return odd.map((x) => x.join('.'))
}

// ---------- Location ----------
// City search through Open-Meteo's geocoder (no key, no account).
export async function geocode(q) {
  const name = String(q || '').trim().slice(0, 80)
  if (name.length < 2) return []
  const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=8&language=en&format=json`, { signal: AbortSignal.timeout(6000) })
  if (!res.ok) throw new Error(`Location search failed (${res.status})`)
  const d = await res.json()
  return (d.results || []).map((r) => ({
    label: r.name, detail: [r.admin1, r.country].filter(Boolean).join(', '),
    lat: Math.round(r.latitude * 1e4) / 1e4, lon: Math.round(r.longitude * 1e4) / 1e4, timezone: r.timezone,
  }))
}

// A first guess without asking for permission: the city in your time zone's name
// (America/Los_Angeles -> Los Angeles). Close enough for weather; you can refine it. private-ok: an example of a time zone's city, not anyone's location
export async function guessLocation() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  const city = tz?.split('/').pop()?.replace(/_/g, ' ')
  if (!city || /^(UTC|GMT|Etc)/i.test(tz)) return null
  try {
    const hit = (await geocode(city)).find((r) => r.timezone === tz) || null
    return hit ? { label: hit.label, lat: hit.lat, lon: hit.lon, timezone: tz, approximate: true } : null
  } catch { return null }
}

// ---------- Your name ----------
const run = (cmd, args) => new Promise((resolve) => execFile(cmd, args, { timeout: 4000, windowsHide: true }, (err, out) => resolve(err ? '' : String(out).trim())))
// "Jane D [Contoso]", "Doe, Jane (Contractor)" -> "Jane": a directory's tags in brackets
// or parentheses go, "Last, First" turns round, and the first word reads best in a greeting.
export const cleanName = (raw) => String(raw || '').replace(/[[({<][^\])}>]*[\])}>]/g, ' ').replace(/[[\](){}<>]/g, ' ').replace(/\s+/g, ' ').trim()
const TITLES = /^(dr|mr|mrs|ms|mx|prof|sir)\.?$/i
export function firstName(raw) {
  let s = cleanName(raw)
  if (/^[^,]+,\s*\S/.test(s)) s = s.slice(s.indexOf(',') + 1).trim()
  const word = s.split(' ').find((w) => /\p{L}/u.test(w) && !w.includes('@') && !TITLES.test(w)) || ''
  return word.replace(/^[^\p{L}]+|[^\p{L}'’.-]+$/gu, '').replace(/\.$/, '')
}
export async function guessName() {
  const full = IS_MAC ? await run('id', ['-F']) : ''
  // Not git on a Mac without the developer tools: it would pop up macOS's install dialog.
  const git = !full && await gitReady() ? await run('git', ['config', '--global', 'user.name']) : ''
  return firstName(full) || firstName(git) || firstName(os.userInfo().username) || ''
}
