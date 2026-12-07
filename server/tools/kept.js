// Tools keep your work: what you left in a tool's form (its files, its options, what you typed) is
// kept for 7 days on the computer that runs the tool, so switching tools, closing the window or
// coming back from the phone loses nothing. In the data folder (tools-work.json), not a browser's
// storage, so this computer's window and a phone looking at it see the same; never in a backup or a
// move (backup.js takes only what it names). A password is never kept. Off (tools.keepWork: false):
// nothing is kept, and what was is let go at once. Clear: all of it, or one tool's.
//
// Each tool: { at, files, opts, typed }. files: as the form names them ({ root, path, name, size,
// machine }, { file, name, size } or { upload, name, size }: never a file's contents); opts: by the
// tool's own option ids; typed: a local tool's fields (what you paste or type), by their ids. At
// most the latest 12 tools; a field of typed text is cut at 200,000 characters.
import fs from 'node:fs'
import { TOOLS, KEPT_DAYS } from '../../src/tools.js'
import { writeFileAtomic } from '../paths.js'

const DAY = 24 * 3600 * 1000
const MOST = 12
const MAX_TYPED = 200_000
const MAX_FILES = 50
let conf = { file: null, on: () => true, now: () => Date.now() }
// file(): where it's kept; on(): Keep Your Work is on.
export function configure(c) { conf = { ...conf, ...c } }

const read = () => {
  try { const d = JSON.parse(fs.readFileSync(conf.file(), 'utf8')); return d && typeof d.tools === 'object' && !Array.isArray(d.tools) ? d : { tools: {} } } catch { return { tools: {} } }
}
const write = (d) => {
  const f = conf.file()
  if (!Object.keys(d.tools).length) { try { fs.rmSync(f, { force: true }) } catch { /* gone */ } return }
  writeFileAtomic(f, `${JSON.stringify(d)}\n`, { mode: 0o600 })
}
const fresh = (w) => conf.now() - Date.parse(w?.at || 0) < KEPT_DAYS * DAY

// What's kept, the latest first, past 7 days let go (and the file written without them).
export function list() {
  if (!conf.on()) return []
  const d = read()
  const all = Object.entries(d.tools)
  const keep = all.filter(([id, w]) => fresh(w) && TOOLS.some((t) => t.id === id))
  if (keep.length !== all.length) write({ tools: Object.fromEntries(keep) })
  return keep.map(([tool, w]) => ({ tool, ...w })).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}
export const get = (id) => list().find((w) => w.tool === id) || null

const str = (s, n) => String(s ?? '').slice(0, n)
// A file as the form names it, and nothing else of it.
function fileOf(f) {
  if (!f || typeof f !== 'object') return null
  const name = str(f.name, 255)
  const size = Number.isFinite(f.size) ? f.size : null
  const machine = f.machine ? str(f.machine, 80) : null
  if (typeof f.file === 'string' && f.file) return { file: str(f.file, 4096), name, size }
  if (typeof f.upload === 'string' && f.upload) return { upload: str(f.upload, 4096), name, size }
  if (f.root != null && typeof f.path === 'string') return { root: str(f.root, 200), path: str(f.path, 4096), name, size, ...(machine ? { machine } : {}) }
  return null
}
// A tool's work as its form has it now. Nothing for a tool that isn't one, or one with a screen of
// its own (what that finds is kept apart: machine.js).
export function put(id, { files = [], opts = {}, typed = {} } = {}) {
  if (!conf.on()) return null
  const t = TOOLS.find((x) => x.id === id)
  if (!t || t.screen || t.link) throw Object.assign(new Error('There\'s no tool by that name.'), { status: 404 })
  const o = {}
  for (const x of t.opts || []) {
    if (x.type === 'password' || !(x.id in (opts || {}))) continue
    const v = opts[x.id]
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) o[x.id] = v
    else if (typeof v === 'string') o[x.id] = str(v, 20000)
  }
  const ty = {}
  for (const x of t.fields || []) if (typeof typed?.[x.id] === 'string') ty[x.id] = str(typed[x.id], MAX_TYPED)
  const fl = (Array.isArray(files) ? files : []).slice(0, MAX_FILES).map(fileOf).filter(Boolean)
  const d = read()
  // A form as it opens keeps nothing: nothing to come back to.
  const changed = (t.opts || []).some((x) => x.id in o && o[x.id] !== (x.default ?? (x.type === 'check' ? false : '')))
  if (!fl.length && !Object.values(ty).some((v) => v.trim()) && !changed) delete d.tools[id]
  else d.tools[id] = { at: new Date(conf.now()).toISOString(), files: fl, opts: o, typed: ty }
  const ids = Object.entries(d.tools).sort((a, b) => Date.parse(b[1].at) - Date.parse(a[1].at)).slice(0, MOST).map(([k]) => k)
  write({ tools: Object.fromEntries(ids.map((k) => [k, d.tools[k]])) })
  return d.tools[id] ? { tool: id, ...d.tools[id] } : null
}
// One tool's, or all of it.
export function clear(id = null) {
  if (!id) return write({ tools: {} })
  const d = read()
  if (!(id in d.tools)) return
  delete d.tools[id]
  write(d)
}
