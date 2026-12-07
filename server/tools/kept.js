// Tools keep your work: what you left in a tool's form (its files, its options, what you typed) is
// kept for 7 days on the computer that runs the tool, so switching tools, closing the window or
// coming back from the phone loses nothing. In the data folder (tools-work.json), not a browser's
// storage, so this computer's window and a phone looking at it see the same; never in a backup or a
// move (backup.js takes only what it names). A password is never kept. Off (tools.keepWork: false):
// nothing is kept, and what was is let go at once. Clear: all of it, or one tool's.
//
// Each tool: { at, files, opts, typed }. files: where each is on this computer ({ root, path, name,
// size, machine } or { file, name, size }: never a file's contents, and never one sent from a device
// (an upload is only for the run it came for), nor a bot's files, nor one in a folder Bridge AI keeps
// out of); opts: by the tool's own option ids, each as its kind allows (a choice one of its choices,
// a number in its range); typed: a local tool's fields (what you paste or type), by their ids. At
// most the latest 12 tools; a field of typed text is cut at 200,000 characters.
// Read back (list): a file that isn't there any more, or is now in a folder Bridge AI keeps out of,
// is let go (and the file written without it); from a device, one in a folder macOS hasn't let
// Bridge AI into yet isn't shown, but is kept for this computer.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { TOOLS, KEPT_DAYS } from '../../src/tools.js'
import { writeFileAtomic } from '../paths.js'

const DAY = 24 * 3600 * 1000
const MOST = 12
const MAX_TYPED = 200_000
const MAX_FILES = 50
// (Never kept, whatever its kind: an option named like a key or a password.)
const SECRET = /password|passphrase|secret|token|api[-_]?key|credential/i
// file(): where it's kept; on(): Keep Your Work is on; and to check a kept file is still there
// (index.js gives the tools engine's own): rootOf(root) its folder, safePath(dir, rel) where that is
// really (refusing a kept-out folder), notFromAfar(abs, { here }), keptOut() the folders Bridge AI
// keeps out of (its own data, ~/.ssh, ~/.gnupg, the keychains).
let conf = { file: null, on: () => true, now: () => Date.now(), rootOf: null, safePath: null, notFromAfar: null, keptOut: () => [] }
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

const under = (p, dir) => { const a = path.resolve(p); const b = path.resolve(dir); return a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep) }
const keptOut = (p) => (conf.keptOut?.() || []).some((d) => d && under(p, d))

// Whether a kept file is still to be offered: { keep, file } (its size as it is now), or why not:
// gone (not there, or now somewhere Bridge AI keeps out of: let go) or hidden (asked from a device,
// in a folder macOS hasn't let Bridge AI into yet: kept for this computer, not shown there).
async function checkFile(f, here) {
  if (f.file) {
    if (keptOut(f.file)) return { gone: true }
    try { conf.notFromAfar?.(f.file, { here }) } catch { return { hidden: true } }
    const real = await fsp.realpath(f.file).catch(() => null)
    if (!real || keptOut(real)) return { gone: true }
    const st = await fsp.stat(real).catch(() => null)
    return st?.isFile() ? { keep: true, file: { ...f, size: st.size } } : { gone: true }
  }
  // A file on another computer of yours: that one says whether it's there when it's run.
  if (f.machine || !conf.rootOf || !conf.safePath) return { keep: true, file: f }
  const dir = await Promise.resolve().then(() => conf.rootOf(f.root)).catch(() => null)
  if (!dir) return { gone: true }
  try { conf.notFromAfar?.(path.resolve(dir, String(f.path).replace(/^[\\/]+/, '')), { here }) } catch { return { hidden: true } }
  const at = await conf.safePath(dir, f.path).catch(() => null)
  if (!at) return { gone: true }
  const st = await fsp.stat(at.real).catch(() => null)
  return st?.isFile() ? { keep: true, file: { ...f, size: st.size } } : { gone: true }
}

// What's kept, the latest first, past 7 days let go (and the file written without them), each with
// only its files that are still there. here: asked at the computer itself.
export async function list({ here = true } = {}) {
  if (!conf.on()) return []
  const d = read()
  const all = Object.entries(d.tools)
  const keep = all.filter(([id, w]) => fresh(w) && TOOLS.some((t) => t.id === id))
  const checked = await Promise.all(keep.map(async ([id, w]) => {
    const files = Array.isArray(w.files) ? w.files : []
    const seen = await Promise.all(files.map((f) => checkFile(f, here)))
    return [id, w, seen]
  }))
  // Let go of the ones gone (as the file has them now: one put meanwhile is left as it was).
  const gone = new Map(checked.filter(([, , seen]) => seen.some((s) => s.gone)).map(([id, w, seen]) => [id, { at: w.at, files: w.files.filter((_, i) => !seen[i].gone) }]))
  if (keep.length !== all.length || gone.size) {
    const now = read()
    const next = Object.fromEntries(Object.entries(now.tools).filter(([id, w]) => fresh(w) && TOOLS.some((t) => t.id === id)).flatMap(([id, w]) => {
      const g = gone.get(id)
      if (!g || g.at !== w.at) return [[id, w]]
      const left = { ...w, files: g.files }
      return worthKeeping(TOOLS.find((t) => t.id === id), left) ? [[id, left]] : []
    }))
    write({ tools: next })
  }
  return checked.map(([tool, w, seen]) => ({ tool, ...w, files: seen.filter((s) => s.keep).map((s) => s.file) }))
    .filter((w) => worthKeeping(TOOLS.find((t) => t.id === w.tool), w))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}
export const get = async (id, o) => (await list(o)).find((w) => w.tool === id) || null

const str = (s, n) => String(s ?? '').slice(0, n)
// A file as the form names it, and nothing else of it: where it is on this computer (never one sent
// from a device, nor a bot's, nor one in a folder Bridge AI keeps out of).
function fileOf(f) {
  if (!f || typeof f !== 'object' || f.upload) return null
  const name = str(f.name, 255)
  const size = Number.isFinite(f.size) ? f.size : null
  const machine = f.machine ? str(f.machine, 80) : null
  if (typeof f.file === 'string' && f.file) {
    if (!path.isAbsolute(f.file) || keptOut(f.file)) return null
    return { file: str(f.file, 4096), name, size }
  }
  if (f.root != null && typeof f.path === 'string' && f.path) {
    if (String(f.root).startsWith('botfiles:')) return null
    return { root: str(f.root, 200), path: str(f.path, 4096), name, size, ...(machine ? { machine } : {}) }
  }
  return null
}
// An option as its kind allows: on or off; a number in its range; one of a choice's own; a language's
// code; text (cut). Anything else: not kept.
function optOf(x, v) {
  if (v == null) return undefined
  if (x.type === 'check') return typeof v === 'boolean' ? v : undefined
  if (x.type === 'number') {
    if (v === '') return ''
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
    return Number.isFinite(n) ? Math.max(x.min ?? -Infinity, Math.min(x.max ?? Infinity, n)) : undefined
  }
  if (x.type === 'choice') return x.choices?.some(([c]) => c === String(v)) ? String(v) : undefined
  if (x.type === 'language') { const s = String(v).trim(); return !s || /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(s) ? s : undefined }
  if (typeof v === 'string') return str(v, 20000)
  if (typeof v === 'number' && Number.isFinite(v)) return v
  return undefined
}
const optsOf = (t, opts) => {
  const o = {}
  if (!opts || typeof opts !== 'object' || Array.isArray(opts)) return o
  for (const x of t.opts || []) {
    if (x.type === 'password' || SECRET.test(x.id) || !Object.hasOwn(opts, x.id)) continue
    const v = optOf(x, opts[x.id])
    if (v !== undefined) o[x.id] = v
  }
  return o
}
// Anything to come back to: a file, typed text, or an option not as the form opens.
function worthKeeping(t, w) {
  if (!t) return false
  if (w.files?.length || Object.values(w.typed || {}).some((v) => String(v).trim())) return true
  return (t.opts || []).some((x) => x.id in (w.opts || {}) && w.opts[x.id] !== (x.default ?? (x.type === 'check' ? false : '')))
}
// A tool's work as its form has it now. Nothing for a tool that isn't one, or one with a screen of
// its own (what that finds is kept apart: machine.js).
export function put(id, { files = [], opts = {}, typed = {} } = {}) {
  if (!conf.on()) return null
  const t = TOOLS.find((x) => x.id === id)
  if (!t || t.screen || t.link) throw Object.assign(new Error('There\'s no tool by that name.'), { status: 404 })
  const o = optsOf(t, opts)
  const ty = {}
  for (const x of t.fields || []) if (x.type !== 'password' && typeof typed?.[x.id] === 'string') ty[x.id] = str(typed[x.id], MAX_TYPED)
  const fl = (Array.isArray(files) ? files : []).slice(0, MAX_FILES).map(fileOf).filter(Boolean)
  const d = read()
  // A form as it opens keeps nothing: nothing to come back to.
  if (!worthKeeping(t, { files: fl, opts: o, typed: ty })) delete d.tools[id]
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
