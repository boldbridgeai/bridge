// Bridge AI Sync, the Obsidian plugin (obsidian-plugin/): what it may read here, and how its syncs
// went. Off until you turn it on (Settings › Meetings & Voice › Meetings › Bridge AI Sync for
// Obsidian), at this computer. On, Bridge AI makes the plugin a key of its own, good only for
// reading your meetings' notes (and your dictations, if you say so) and saying how a sync went, and
// keeps it with this server's address in obsidian-sync.json in the data folder, readable by you
// only. The plugin reads that file each time it syncs and keeps nothing of it in your vault, and it
// talks only to 127.0.0.1: nothing leaves this computer. Off, the file and the key go; on again,
// it's a new key. The plugin never writes to Bridge AI: what you change in your vault stays there.
//
// Its routes (index.js), with that key or Bridge AI's own, and with that key nothing else (apiauth.js):
//   GET  /api/sync/meetings                      each meeting and a mark of what its notes are made
//                                                from (rev), the ones deleted or merged away, and
//                                                the days with dictations
//   GET  /api/sync/meetings/:id                  its notes (meetings.js markdown)
//   GET  /api/sync/meetings/:id/pictures/:file   a picture of it
//   GET  /api/sync/dictations/:date              a day's dictations as a note (dictnotes.js)
//   POST /api/sync/status                        how a sync went: when, what it wrote, why it
//                                                failed, and the vault
// and, with Memory in your vault on (on with Bridge AI Sync unless turned off: memvault.js, BR-304):
//   GET  /api/sync/memory                        each project's page, kept note, person and
//                                                organization page with its mark (rev), those gone,
//                                                the decisions' base, and what to adopt
//   GET  /api/sync/memory/...                    one of them as Markdown (<scope>/<note id>,
//                                                projects/<id>/page, people/<term>, orgs/<term>)
//   POST /api/sync/proposals                     your changes to a note's Bridge AI part, and ticked
//                                                items: proposals only, kept or dropped in To Keep
// What it said last is kept (obsidian-sync-status.json) for Settings to show, and while it writes
// meetings into a vault, Bridge AI's own saving steps aside for that vault (notesSynced).
//
// While Obsidian is closed (BR-309): with Bridge AI Sync on and no word from the plugin for 15
// minutes, Bridge AI writes new and changed meeting notes, dictation days (when the plugin has them)
// and what other parts add (addVaultSource: memory notes) into the vault folder the plugin last
// reported, at the paths the plugin would use (the folders and names picked in its settings come with
// its status), settled as it settles them (shared/notesync.js), so
// the vault and whatever syncs it (iCloud, Obsidian Sync, git) has them before Obsidian opens. Each is
// kept in obsidian-sync-adopt.json ({ key, path, rev }); the plugin's next GET /api/sync/meetings
// gets them as `adopt` and takes them as its own (its state, not written again), and its next status
// clears them. A note already in the vault (found by its properties, wherever you moved it) is
// updated where it is, never moved, and one you changed is left as you made it, marked waiting.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { dataFile, writeFileAtomic, IS_MAC, IS_WIN, HOME } from './paths.js'
import { same } from './apitoken.js'
import * as counts from './counts.js'
import * as notesync from '../shared/notesync.js'
import * as power from './power.js'
import * as memVault from './memvault.js'

export const FILE = dataFile('obsidian-sync.json')
const STATUS = dataFile('obsidian-sync-status.json')
const ABOUT = 'Bridge AI Sync for Obsidian reads this file to reach Bridge AI on this computer. The key in it only reads your meetings\' notes and your kept project memory, and can propose changes to that memory, never keep them. Turn Bridge AI Sync off in Bridge AI\'s Settings and this file goes.'
let cfg = {}
let key = null
export const on = () => cfg.obsidianSync?.on === true
export const withDictations = () => on() && cfg.obsidianSync?.dictations === true
// Memory in your vault (BR-304): on with Bridge AI Sync, unless turned off.
export const withMemory = () => on() && cfg.obsidianSync?.memory !== false

const readFile = () => { try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); return j && typeof j.key === 'string' && /^[\w-]{32,100}$/.test(j.key) ? j : null } catch { return null } }
// Settings as they are now (index.js applyConfig): on, the file with a key and this server's address
// (the key kept while there's one, a new one when there isn't); off, no file and no key.
export function apply(c, { port }) {
  cfg = c || {}
  if (!on()) {
    key = null
    try { fs.rmSync(FILE, { force: true }) } catch { /* said in Settings: the file is still there */ }
    return
  }
  const had = readFile()
  const url = `http://127.0.0.1:${port || 7420}`
  key = had?.key || crypto.randomBytes(32).toString('base64url')
  if (had?.key === key && had.url === url) return
  try { writeFileAtomic(FILE, `${JSON.stringify({ about: ABOUT, url, key }, null, 2)}\n`, { mode: 0o600 }) } catch { /* Settings says the plugin can't reach it */ }
}
// The plugin's key, as a request sends it.
export const keyOk = (bearer) => !!key && on() && same(bearer, key)

// ---------- How its syncs went ----------
const num = (v) => Math.max(0, Math.min(1e6, Math.round(Number(v) || 0)))
const str = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null)
export function status() { try { return JSON.parse(fs.readFileSync(STATUS, 'utf8')) } catch { return null } }
// What the plugin says after each sync. It counts (synced or failed, and how many notes it wrote,
// as a range), and what it hears back says whether Bridge AI's own saving writes into its vault too.
export function report(body = {}, { folder } = {}) {
  const r = {
    at: new Date().toISOString(), ok: body.ok === true, error: body.ok === true ? null : str(body.error, 300) || 'It didn\'t say why.',
    wrote: num(body.wrote), updated: num(body.updated), held: num(body.held), marked: num(body.marked),
    vault: str(body.vault, 1000), folder: str(body.folder, 300), version: str(body.version, 20),
    // (Where its settings put each kind of note, from 0.3.0: cleaned, always inside the vault.)
    layout: body.layout && typeof body.layout === 'object' ? notesync.layoutOf(body.layout) : null,
  }
  try { writeFileAtomic(STATUS, JSON.stringify(r), { mode: 0o600 }) } catch { /* shown as it was */ }
  heard()
  adopted()
  if (r.ok) counts.add('obsidian.synced'); else counts.add('obsidian.failed')
  if (r.wrote + r.updated) counts.add('obsidian.notes', r.wrote + r.updated)
  memVault.wrote(num(body.memory))
  return { ok: true, sameVault: folder ? !!notesSynced(folder) : false }
}
const fold = (p) => (IS_MAC || IS_WIN ? p.toLowerCase() : p)
// The vault Bridge AI Sync writes meetings in, when the folder given is in it: while it's on and it
// last synced there in the last three days. Bridge AI's own saving steps aside for that folder.
export function notesSynced(dir) {
  if (!on() || !dir) return null
  const s = status()
  // (While Bridge AI writes the vault for a closed Obsidian, it's the plugin's still: no three days.)
  if (!s?.vault || !(Date.now() - Date.parse(s.at) < 3 * 864e5 || closedWrite())) return null
  const v = fold(path.resolve(s.vault)), d = fold(path.resolve(dir))
  return d === v || d.startsWith(v.endsWith(path.sep) ? v : `${v}${path.sep}`) ? s.vault : null
}
// For Settings: on or off, dictations too, whether the plugin can find its key, and its last sync;
// and the vault setup was pointed at (My notes are in Obsidian), if it was.
export function view({ folder } = {}) {
  const c = closedNow()
  const a = readAdopt()
  const s = status()
  return { on: on(), dictations: withDictations(), memory: withMemory(), memoryNotice: withMemory() ? memVault.notice(s?.vault, memoryFolder(s)) : null, ready: on() && !!readFile(), file: FILE, last: s, sameVault: folder ? notesSynced(folder) : null, closed: c ? { writing: true, vault: c.vault, at: a.at || null, wrote: a.wrote || 0, error: a.error || null } : null, vault: linked() }
}

// ---------- While Obsidian is closed (BR-309) ----------
const ADOPT = dataFile('obsidian-sync-adopt.json')
const QUIET_MS = () => Number(process.env.BRIDGE_VAULT_QUIET_MS) || 15 * 60_000
const EVERY_MS = () => Number(process.env.BRIDGE_VAULT_WRITE_MS) || 5 * 60_000
const readAdopt = () => { try { const j = JSON.parse(fs.readFileSync(ADOPT, 'utf8')); return { items: Array.isArray(j.items) ? j.items : [], seen: j.seen && typeof j.seen === 'object' ? j.seen : {}, ...j } } catch { return { items: [], seen: {} } } }
const saveAdopt = (a) => { try { writeFileAtomic(ADOPT, JSON.stringify(a), { mode: 0o600 }) } catch { /* written again next time */ } }
// On unless turned off (obsidianSync.closedWrite: false): Bridge AI writes for a closed Obsidian.
const closedWrite = () => on() && cfg.obsidianSync?.closedWrite !== false
// The plugin asked (a sync under way) or said how one went: Bridge AI's own writing steps aside.
let heardAt = 0
export const heard = () => { heardAt = Date.now() }
// The vault and the plugin's folder in it, while Obsidian is closed: Sync on, a vault reported, and
// no word from the plugin for 15 minutes. null otherwise.
export function closedNow() {
  if (!closedWrite()) return null
  const s = status()
  if (!s?.vault) return null
  const last = Math.max(Date.parse(s.at) || 0, heardAt)
  if (Date.now() - last < QUIET_MS()) return null
  return { vault: s.vault, layout: layoutNow(s) }
}
// Where the plugin puts each kind of note: as its settings said last, or (an older one) all of it in
// its one folder.
export const layoutNow = (s = status()) => notesync.layoutOf(s?.layout || { folder: s?.folder || 'Bridge AI' })
export const memoryFolder = (s = status()) => notesync.folderFor(layoutNow(s), 'memory')
// What Bridge AI wrote since the plugin last took them: the list the plugin gets (adoptList), and
// what its status clears (those it was given).
let givenAt = 0
export function adoptList() { givenAt = Date.now(); heard(); return readAdopt().items }
function adopted() {
  const a = readAdopt()
  const left = a.items.filter((x) => Date.parse(x.at) > givenAt)
  if (left.length !== a.items.length) saveAdopt({ ...a, items: left })
}

// Where things are, as the plugin's engine has it (obsidian-plugin/src/engine.js): vault paths with /,
// no . or .. parts.
const cleanRel = (p) => String(p || '').split(/[\\/]+/).filter((x) => x && x !== '.' && x !== '..').join('/')
const TOKEN = /\[\[bridge-ai:(note|transcript|meeting\/[\w-]+)\]\]( ?)/g
const PICTURE = /!\[([^\]]*)\]\(<?bridge-ai:picture\/([^)>]+)>?\)/g
const linkTo = (p) => `[[${String(p).replace(/\.md$/i, '')}]]`
const needed = (front, add) => { const have = new Set((front || []).map(([k]) => k)); return [...(front || []), ...add.filter(([k]) => !have.has(k))] }
// Which note it is, by its properties (the engine's keyOf, and each source's own).
const sourceKeys = []
function keyOfFront(f) {
  if (!f || String(f.source) !== 'bridge-ai' || f.bridge_kept) return null
  for (const k of sourceKeys) { const x = k(f); if (x) return x }
  if (String(f.type) === 'dictations' && f.date) return `dictations:${String(f.date).slice(0, 10)}`
  if (f.meeting_id) return `meeting:${f.meeting_id}:${String(f.type) === 'transcript' ? 'transcript' : 'note'}`
  return null
}
// The notes of Bridge AI's in the vault, by key: every Markdown file's properties (its first 8 KB),
// none in a folder of Obsidian's own or a hidden one; 20,000 files at most.
function vaultIndex(vault) {
  const out = new Map()
  let n = 0
  const walk = (dir, rel, depth) => {
    let names = []
    try { names = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const d of names) {
      if (n > 20000 || d.name.startsWith('.')) continue
      const p = path.join(dir, d.name), r = rel ? `${rel}/${d.name}` : d.name
      if (d.isDirectory() && depth < 12) walk(p, r, depth + 1)
      else if (d.isFile() && d.name.toLowerCase().endsWith('.md')) {
        n++
        let text = ''
        try { const fd = fs.openSync(p, 'r'); const b = Buffer.alloc(8192); const k = fs.readSync(fd, b, 0, 8192, 0); fs.closeSync(fd); text = b.subarray(0, k).toString('utf8') } catch { continue }
        const { front } = notesync.split(text)
        if (front == null) continue
        const f = Object.fromEntries(notesync.entries(front).filter(([k]) => k).map(([k]) => [k, notesync.valueOf(front, k)]))
        const key = keyOfFront(f)
        if (key && !out.has(key)) out.set(key, r)
      }
    }
  }
  walk(vault, '', 0)
  return out
}
// A vault path as a file here: inside the vault, its folder too (no link out of it).
function fileIn(vault, rel) {
  const root = path.resolve(vault)
  const file = path.resolve(root, ...cleanRel(rel).split('/'))
  if (!file.startsWith(root + path.sep)) return null
  let dir = path.dirname(file)
  while (!fs.existsSync(dir) && dir.startsWith(root)) dir = path.dirname(dir)
  try { const real = fs.realpathSync(dir), realRoot = fs.realpathSync(root); if (real !== realRoot && !real.startsWith(realRoot + path.sep)) return null } catch { return null }
  try { if (fs.lstatSync(file).isSymbolicLink()) return null } catch { /* a new file */ }
  return file
}
// The parts that have notes for the vault: meetings and dictations (index.js useSources), and more
// (addVaultSource: lane C's memory notes). A source: list() [{ key, rev, seen? }], note(item)
// { sub, name, front, block } for one note, keyOf(front) optional.
let sources = { meetings: null, dictations: null }
export const useSources = (s) => { sources = { ...sources, ...s } }
const extra = new Map()
export const addVaultSource = (name, src) => { extra.set(name, src); if (src.keyOf) sourceKeys.push(src.keyOf) }

let writing = null
// Bridge AI writing the vault for a closed Obsidian: { wrote, updated, held, adopt } or null (not now).
export function writeClosed() {
  writing ||= writeNow().finally(() => { writing = null })
  return writing
}
async function writeNow() {
  const c = closedNow()
  if (!c) return null
  const vault = path.resolve(c.vault)
  try { if (!fs.statSync(vault).isDirectory()) throw new Error('not a folder') } catch {
    const a = readAdopt(); saveAdopt({ ...a, at: new Date().toISOString(), error: `The vault isn't there: ${vault}` }); return null
  }
  // (Only a folder Obsidian keeps as a vault, its .obsidian folder in it: where to write comes from
  // the plugin's key, which mustn't steer Bridge AI's writing into any other folder, a repository's
  // .claude/ for one: BR-303.)
  try { if (!fs.statSync(path.join(vault, '.obsidian')).isDirectory()) throw new Error('not a vault') } catch {
    const a = readAdopt(); saveAdopt({ ...a, at: new Date().toISOString(), error: `That folder isn't an Obsidian vault (it has no .obsidian folder), so Bridge AI didn't write in it: ${vault}` }); return null
  }
  const a = readAdopt()
  // What there is, and its marks: when everything is as last written, the vault isn't looked at at
  // all (no walk through its files every few minutes while nothing changes).
  const list = sources.meetings ? await sources.meetings.list() : { meetings: [] }
  const days = sources.dictations && withDictations() ? await sources.dictations.list() : []
  const more = []
  for (const [name, src] of extra) { try { more.push([name, src, await src.list()]) } catch (e) { more.push([name, src, [], e]) } }
  const pending = (list.meetings || []).some((m) => m.ready && a.seen[`meeting:${m.id}`] !== m.rev) || days.some((d) => a.seen[`dictations:${d.date}`] !== d.rev) || more.some(([, , items]) => items.some((it) => a.seen[it.key] !== it.rev))
  if (!pending && a.vault === vault) return { wrote: 0, updated: 0, held: 0, adopt: 0, error: null, idle: true }
  const index = vaultIndex(vault)
  const out = { wrote: 0, updated: 0, held: 0, adopt: 0 }
  const stamp = new Date().toISOString()
  const put = (key, rel, next, { rev, seen }) => {
    const file = fileIn(vault, rel)
    if (!file) return
    let cur = null
    try { cur = fs.readFileSync(file, 'utf8') } catch { /* new */ }
    const r = notesync.settle(cur, next, { marked: true })
    if (r.text !== cur) { fs.mkdirSync(path.dirname(file), { recursive: true }); writeFileAtomic(file, r.text) }
    if (r.state === 'held') { out.held++; return }
    if (r.state === 'new') out.wrote++; else if (r.state === 'updated') out.updated++
    index.set(key, rel)
    if (r.state === 'new' || r.state === 'updated') {
      a.items = [...a.items.filter((x) => x.key !== key), { key, path: rel, rev, ...(seen ? { seen } : {}), at: stamp }].slice(-2000)
      out.adopt++
    }
  }
  // A new note's path: the one the plugin would give it, or the next one free (another meeting's note,
  // or a file of yours, is there already).
  const at = c.layout
  const newAt = async (key, kind, x) => notesync.freePath(notesync.notePath(at, kind, x), async (p) => {
    for (const [k, rel] of index) if (rel.toLowerCase() === p.toLowerCase()) return k !== key
    const file = fileIn(vault, p)
    return !!file && fs.existsSync(file)
  })
  let error = null
  try {
    // Meetings: as the engine writes them, pictures left for the plugin (it fetches them once open,
    // so a meeting with any isn't marked as seen for it).
    for (const m of list.meetings || []) {
      if (!m.ready) continue
      const seenKey = `meeting:${m.id}`
      if (a.seen[seenKey] === m.rev && (index.has(`${seenKey}:note`) || index.has(`${seenKey}:transcript`))) continue
      let md
      try { md = await sources.meetings.note(m.id) } catch { continue }
      const notes = notesync.wanted(md?.notes || [], at)
      if (!notes.length) { a.seen[seenKey] = m.rev; continue }
      const where = {}
      for (const n of notes) {
        const k = `${seenKey}:${n.type}`
        where[n.type] = index.get(k) || await newAt(k, n.type, { title: md.title ?? m.title, startedAt: m.startedAt, sub: n.sub, name: n.name })
        index.set(k, where[n.type])
      }
      for (const n of notes) {
        const key = `${seenKey}:${n.type}`
        const linked = (text) => String(text).replace(TOKEN, (all, k, sp) => { const to = k === 'note' || k === 'transcript' ? where[k] : index.get(`meeting:${k.slice(8)}:note`); return to ? `${linkTo(to)}${sp}` : '' })
        const pics = PICTURE.test(n.block)
        PICTURE.lastIndex = 0
        const block = linked(n.block).replace(PICTURE, '')
        const front = needed(n.front && n.front.map(([k, v]) => [k, linked(v)]), [['meeting_id', ` ${m.id}`], ['type', ` ${n.type}`], ['source', ' bridge-ai']])
        put(key, where[n.type], { front, block }, { rev: m.rev, seen: pics ? null : seenKey })
      }
      a.seen[seenKey] = m.rev
    }
    // A day of dictations, when the plugin has them.
    if (sources.dictations && withDictations()) {
      for (const d of days) {
        const key = `dictations:${d.date}`
        if (a.seen[key] === d.rev && index.has(key)) continue
        const note = await sources.dictations.day(d.date)
        put(key, index.get(key) || await newAt(key, 'dictations', note), { front: needed(note.front, [['type', ' dictations'], ['date', ` ${d.date}`], ['source', ' bridge-ai']]), block: note.block }, { rev: d.rev, seen: key })
        a.seen[key] = d.rev
      }
    }
    for (const [name, src, items, failed] of more) {
      if (failed) { error = `${name}: ${String(failed.message).slice(0, 200)}`; continue }
      try {
        for (const it of items) {
          if (a.seen[it.key] === it.rev && index.has(it.key)) continue
          const note = await src.note(it, { layout: at })
          if (!note) continue
          put(it.key, index.get(it.key) || await newAt(it.key, 'memory', note), { front: note.front, block: note.block }, { rev: it.rev, seen: it.seen || it.key })
          a.seen[it.key] = it.rev
        }
      } catch (e) { error = `${name}: ${String(e.message).slice(0, 200)}` }
    }
  } catch (e) { error = e?.code === 'EPERM' || e?.code === 'EACCES' ? `Bridge AI isn't allowed to write in ${vault}.` : String(e?.message || e).slice(0, 300) }
  // (Only what's still a meeting, a day or a source's: the rest of what was seen goes.)
  const keys = Object.keys(a.seen)
  if (keys.length > 5000) for (const k of keys.slice(0, keys.length - 5000)) delete a.seen[k]
  saveAdopt({ ...a, vault, at: stamp, wrote: (out.wrote + out.updated) || a.wrote || 0, error })
  if (out.wrote + out.updated) { counts.add('obsidian.notes', out.wrote + out.updated); console.log(`Obsidian is closed: Bridge AI wrote ${out.wrote} new and ${out.updated} changed notes into ${vault}.`) }
  return { ...out, error }
}
// Looked at every 5 minutes (on battery, every 15), and soon after a meeting's notes are written.
let timer = null
export function startClosed() {
  if (timer) return
  timer = power.repeat(() => writeClosed(), EVERY_MS)
}
let soon = null
export function nudge(ms = 3000) {
  if (!closedNow()) return
  clearTimeout(soon)
  soon = setTimeout(() => { writeClosed().catch(() => {}) }, ms)
  soon.unref?.()
}

// ---------- Memory in your vault (BR-304: memvault.js) ----------
// The plugin's three memory routes (apiauth.js lets its key reach these and no other memory route),
// and memory's notes for Bridge AI's own writing while Obsidian is closed.
const memoryOff = () => Object.assign(new Error('Memory in your vault is off in Bridge AI\'s Settings (Bridge AI Sync for Obsidian).'), { status: 403 })
addVaultSource('memory', { list: () => (withMemory() ? memVault.vaultSource.list() : []), note: memVault.vaultSource.note, keyOf: memVault.vaultSource.keyOf })
export function memoryRoutes(app, wrap) {
  app.get('/api/sync/memory', wrap(() => {
    if (!withMemory()) return { version: 1, off: true, items: [], gone: [], adopt: [] }
    const s = status()
    return { version: 1, ...memVault.list({ vault: s?.vault || null, folder: memoryFolder(s) }), tickable: memVault.tickable(), adopt: adoptList().filter((a) => String(a.key).startsWith('memory:')) }
  }))
  const one = (key) => { if (!withMemory()) throw memoryOff(); return memVault.note(key) }
  app.get('/api/sync/memory/people/:term', wrap((req) => one(`memory:people:${req.params.term}`)))
  app.get('/api/sync/memory/orgs/:term', wrap((req) => one(`memory:orgs:${req.params.term}`)))
  app.get('/api/sync/memory/projects/:pid/page', wrap((req) => one(`memory:p.${req.params.pid}:page`)))
  app.get('/api/sync/memory/:scope/:id', wrap((req) => one(`memory:${req.params.scope}:${req.params.id}`)))
  app.post('/api/sync/proposals', wrap((req) => { if (!withMemory()) throw memoryOff(); return memVault.proposals(req.body || {}) }))
}
export const linked = () => (typeof cfg.obsidianSync?.vault === 'string' && cfg.obsidianSync.vault ? cfg.obsidianSync.vault : null)

// The vaults Obsidian knows on this computer, for setup's My notes are in Obsidian: read from
// Obsidian's own list (obsidian.json in its settings folder), only each vault's folder and whether
// it's the one open, newest first. Nothing inside a vault is looked at (a vault in Documents would
// have macOS ask first), and nothing is written.
export const vaultsFile = (home = HOME) => (IS_MAC ? path.join(home, 'Library', 'Application Support', 'obsidian', 'obsidian.json')
  : IS_WIN ? path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'obsidian', 'obsidian.json')
    : path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'obsidian', 'obsidian.json'))
export function vaults(file = vaultsFile()) {
  let j = null
  try { j = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return [] }
  const list = j?.vaults && typeof j.vaults === 'object' ? Object.values(j.vaults) : []
  return list.filter((v) => v && typeof v.path === 'string' && path.isAbsolute(v.path))
    .map((v) => ({ path: v.path.slice(0, 1000), name: path.basename(v.path), open: v.open === true, ts: Number(v.ts) || 0 }))
    .sort((a, b) => b.open - a.open || b.ts - a.ts).slice(0, 20).map(({ ts, ...v }) => v)
}
