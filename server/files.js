// File and git access inside an agent's working folder: reading, and saving a text file you
// edited in the viewer. Every path is resolved with realpath and must stay inside the agent's root.
// All of it is non-blocking: macOS holds a call into a protected folder (Desktop, Documents...)
// until you answer its prompt, and a blocking one would freeze the whole server meanwhile.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { execFile } from 'node:child_process'
import { Worker } from 'node:worker_threads'
import { OFFICE } from './office.js'
import { loginPath } from './agents.js'
import { git, files as onFiles, withFiles, yours, SKIPPED_WHY, remoteName, NOT_REPO } from './gitsafe.js'
import { DATA } from './paths.js'
import { holding, KEPT_OUT, DELETED } from './holding.js'
import { openToRead } from './openread.js'
import { tally } from './perf.js'
import { isLockFile } from '../shared/lockfile.js'

const HIDDEN = new Set(['.git', 'node_modules', '.DS_Store', '__pycache__', '.venv', 'venv', '.next', 'dist', '.cache', '.turbo'])
const MAX_TEXT = 1024 * 1024
const IMAGE = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.avif': 'image/avif', '.bmp': 'image/bmp', '.heic': 'image/heic', '.heif': 'image/heif', '.tif': 'image/tiff', '.tiff': 'image/tiff' }
const PDF = { '.pdf': 'application/pdf' }
// Videos and sounds play in the viewer (the browser's own player, asking for the parts it needs as
// you watch). Whether this browser can play one is up to it: the viewer says so when it can't.
const VIDEO = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.ogv': 'video/ogg', '.avi': 'video/x-msvideo', '.3gp': 'video/3gpp' }
const AUDIO = { '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.weba': 'audio/webm', '.aif': 'audio/aiff', '.aiff': 'audio/aiff', '.caf': 'audio/x-caf' }
export const typeOf = (name) => { const ext = path.extname(String(name)).toLowerCase(); return IMAGE[ext] || PDF[ext] || VIDEO[ext] || AUDIO[ext] || null }

// Kept out whatever the root (Files' home folder and drives too): Bridge AI's own folder, which
// holds the keys your devices' links are made with, and your keys' folders. An agent working in one
// of them (the chief of staff's folder is in Bridge AI's) still has its own folder.
// Asked of the disk, so no other way to spell one gets in (holding.js).
// And what you deleted (Recently Deleted, trash.js), from any root at all: only you see that, there.
const keepsOut = (message) => Object.assign(new Error(message), { code: 'keptOut' })
const isDeleted = async (p) => (await holding(p, DELETED)).length > 0
// A file asked for by its path alone, with no folder it's in (one linked to a meeting): refused in any
// of them, whether it's there or not.
export async function refuseKept(p) {
  const kept = await holding(p, [...DELETED, ...KEPT_OUT])
  if (!kept.length) return
  throw Object.assign(keepsOut(kept.some((d) => DELETED.includes(d)) ? 'That\'s in Recently Deleted: restore it first.'
    : kept.includes(DATA) ? 'That\'s in Bridge AI\'s own folder, which holds your keys and your meetings, so it can\'t be linked or opened from here.'
      : 'That\'s in a folder that holds your keys, so it can\'t be linked or opened from here.'), { status: 403 })
}
const within = (p, dir) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep)

export async function safePath(root, rel = '') {
  const realRoot = await fsp.realpath(root)
  const target = path.resolve(realRoot, rel.replace(/^\/+/, ''))
  let real
  // macOS turning Bridge AI away (EPERM) is said as that, so the app can say how to allow it.
  try { real = await fsp.realpath(target) } catch (e) { throw e.code === 'EPERM' || e.code === 'EACCES' ? e : new Error('Not found') }
  // A drive's root (/, C:\) already ends in its separator.
  if (!within(real, realRoot)) throw new Error('Outside the agent folder')
  const kept = await holding(real, [...DELETED, ...KEPT_OUT])
  if (kept.some((d) => DELETED.includes(d))) throw keepsOut('Bridge AI keeps out of this folder: it holds what you deleted. Restore it in Recently Deleted first.')
  if (kept.length) {
    const own = await holding(realRoot, kept)
    if (kept.some((k) => !own.includes(k))) throw keepsOut('Bridge AI keeps out of this folder: it holds keys')
  }
  return { real, realRoot, rel: path.relative(realRoot, real) }
}
const exists = (p) => fsp.access(p).then(() => true, () => false)

export async function listDir(root, rel, { showHidden = false } = {}) {
  const { real, rel: r } = await safePath(root, rel)
  const shown = (await fsp.readdir(real, { withFileTypes: true }))
    .filter((e) => (showHidden ? e.name !== '.git' && e.name !== '.DS_Store' : !HIDDEN.has(e.name) && !e.name.startsWith('.') && !isLockFile(e.name)))
  // Every entry's stat at once, so a big folder isn't one wait after another.
  const entries = (await Promise.all(shown.map(async (e) => {
    const st = await fsp.stat(path.join(real, e.name)).catch(() => null) // null: a broken link
    return { name: e.name, path: path.join(r, e.name), dir: !!st?.isDirectory(), size: st?.size ?? 0, mtime: st?.mtimeMs ?? 0 }
  })))
    .sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
  return { path: r, entries }
}

function looksBinary(buf) {
  const n = Math.min(buf.length, 8000)
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true
  return false
}

export async function readFile(root, rel) {
  const { real, rel: r } = await safePath(root, rel)
  const st = await fsp.stat(real)
  if (st.isDirectory()) throw new Error('Is a folder')
  const ext = path.extname(real).toLowerCase()
  const base = { path: r, name: path.basename(real), ext, size: st.size, mtime: st.mtimeMs }
  if (IMAGE[ext]) return { ...base, kind: 'image', type: IMAGE[ext] }
  if (PDF[ext]) return { ...base, kind: 'pdf' }
  if (VIDEO[ext]) return { ...base, kind: 'video', type: VIDEO[ext] }
  if (AUDIO[ext]) return { ...base, kind: 'audio', type: AUDIO[ext] }
  if (OFFICE[ext]) return { ...base, kind: 'office', office: OFFICE[ext] }
  const fh = await openToRead(real)
  const len = Math.min(st.size, MAX_TEXT)
  const buf = Buffer.alloc(len)
  await fh.read(buf, 0, len, 0).finally(() => fh.close())
  if (looksBinary(buf)) return { ...base, kind: 'binary' }
  return { ...base, kind: 'text', text: buf.toString('utf8'), truncated: st.size > MAX_TEXT }
}

// Save a text file edited in the viewer. Only files that already exist (so a path can't be made
// up), and only if nobody changed it since you opened it: `mtime` is what you loaded, and a
// different one on disk means an agent wrote to it meanwhile (pass force to overwrite anyway).
const MAX_SAVE = 5 * 1024 * 1024
export async function writeFile(root, rel, text, { mtime, force = false } = {}) {
  if (typeof text !== 'string') throw new Error('Expected the file text')
  if (Buffer.byteLength(text) > MAX_SAVE) throw new Error('Too large to save from here (5 MB at most)')
  const { real } = await safePath(root, rel)
  const st = await fsp.stat(real)
  if (!st.isFile()) throw new Error('Not a file')
  if (!force && mtime != null && Math.abs(st.mtimeMs - Number(mtime)) > 1) {
    const err = new Error('The file changed on disk since you opened it')
    err.conflict = true
    throw err
  }
  await fsp.writeFile(real, text)
  return readFile(root, rel)
}

// A file as it is, for the viewer's picture, PDF or player, or to download. Served by the route in
// parts when asked (Range), straight from disk, so a long video starts at once and seeks anywhere.
export async function rawFile(root, rel) {
  const { real } = await safePath(root, rel)
  const ext = path.extname(real).toLowerCase()
  return { file: real, name: path.basename(real), type: typeOf(real) || 'application/octet-stream', media: !!(VIDEO[ext] || AUDIO[ext]) }
}

// Sends a file of yours as it is, read as openToRead reads (Express's sendFile can't be told to):
// a part of it when asked (Range: 206, or 416 saying how long it is past its end), 304 when the
// browser has it already, and as fast as the other end takes it.
export async function serveFile(req, res, file) {
  const fh = await openToRead(file)
  let handed = false
  try {
    const st = await fh.stat()
    if (st.isDirectory()) throw Object.assign(new Error('Is a folder'), { code: 'EISDIR' })
    const size = st.size
    res.set({ 'Accept-Ranges': 'bytes', 'Last-Modified': st.mtime.toUTCString(), ETag: `W/"${size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"` })
    if (!res.get('Cache-Control')) res.set('Cache-Control', 'public, max-age=0')
    if (req.fresh) return void res.status(304).end()
    let start = 0
    let end = size - 1
    const ifRange = req.headers['if-range']
    const ranges = req.headers.range && (!ifRange || ifRange === res.get('ETag') || ifRange === res.get('Last-Modified')) ? req.range(size, { combine: true }) : null
    if (ranges === -1) return void res.status(416).set('Content-Range', `bytes */${size}`).json({ error: 'That part of the file isn\'t there' })
    const part = Array.isArray(ranges) && ranges.type === 'bytes' && ranges.length === 1
    if (part) ({ start, end } = ranges[0])
    const len = size ? end - start + 1 : 0
    res.status(part ? 206 : 200).set('Content-Length', String(len))
    if (part) res.set('Content-Range', `bytes ${start}-${end}/${size}`)
    if (req.method === 'HEAD' || !len) return void res.end()
    const stream = fh.createReadStream({ start, end, highWaterMark: 64 * 1024 })
    handed = true
    res.on('close', () => stream.destroy())
    stream.on('error', () => res.destroy())
    stream.pipe(res)
  } finally { if (!handed) await fh.close().catch(() => {}) }
}

// ---------- Copying to another of your devices (transfers.js) ----------
// A file or a folder to copy, as a list: each file in it (its path inside, with /, its size and
// time) and each folder (so an empty one comes too). A link inside is left out (it can lead
// anywhere) and counted, and so are the system's own leftovers (.DS_Store, Thumbs.db).
const LEFTOVERS = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini'])
export const MAX_COPY = 10000
export async function copyList(root, rel) {
  const { real } = await safePath(root, rel)
  const st = await fsp.stat(real)
  const name = path.basename(real)
  if (!st.isDirectory()) return { name, dir: false, files: [{ rel: '', size: st.size, mtime: st.mtimeMs }], dirs: [], total: st.size, links: 0 }
  await holdsDeleted(real)
  const files = []
  const dirs = []
  let links = 0
  const walk = async (dir, pre, depth) => {
    if (depth > 64) throw new Error('That folder goes too deep to copy from here')
    const ents = (await fsp.readdir(dir, { withFileTypes: true })).filter((e) => !LEFTOVERS.has(e.name))
    const inside = (e) => (pre ? `${pre}/${e.name}` : e.name)
    links += ents.filter((e) => e.isSymbolicLink()).length
    const found = await Promise.all(ents.filter((e) => e.isFile()).map(async (e) => {
      const s = await fsp.stat(path.join(dir, e.name)).catch(() => null)
      return s && { rel: inside(e), size: s.size, mtime: s.mtimeMs }
    }))
    files.push(...found.filter(Boolean))
    if (files.length > MAX_COPY) throw Object.assign(new Error(`${name} has more than ${MAX_COPY.toLocaleString('en')} files, too many to copy from here. Zip it first and copy that.`), { status: 413 })
    for (const e of ents.filter((x) => x.isDirectory())) { dirs.push(inside(e)); await walk(path.join(dir, e.name), inside(e), depth + 1) }
  }
  await walk(real, '', 0)
  return { name, dir: true, files, dirs, total: files.reduce((n, f) => n + f.size, 0), links }
}

// A file's SHA-256, worked out off the server's main thread (a worker reads it as it goes), and
// kept while the file doesn't change: what a copy is checked against where it lands.
// Read as openread.js reads, without counting as opening it. signal: stops reading it.
// (A worker run from this text, eval: Node's own modules only (node:), never a file of the server's:
// lockdown.js holds the server's files to the build's list in each thread that starts with it, and
// this text isn't a file it can see. screen-helper's test holds every such worker to that.)
const HASHER = `
const { parentPort, workerData } = require('node:worker_threads')
const fs = require('node:fs')
const h = require('node:crypto').createHash('sha256')
const read = (flags) => fs.createReadStream(workerData.file, { flags, highWaterMark: 1 << 20 })
  .on('data', (c) => h.update(c))
  .on('end', () => parentPort.postMessage({ sha: h.digest('hex') }))
  .on('error', (e) => (flags !== 'r' && e.code === 'EPERM' ? read('r') : parentPort.postMessage({ error: e.message, code: e.code })))
read(fs.constants.O_NOATIME ? fs.constants.O_RDONLY | fs.constants.O_NOATIME : 'r')
`
let hashing = 0
const hashQueue = []
export async function hashFile(file, { signal } = {}) {
  // Two at a time: each reads a whole file.
  if (hashing >= 2) await new Promise((r) => hashQueue.push(r))
  hashing++
  try {
    signal?.throwIfAborted()
    return await new Promise((resolve, reject) => {
      const w = new Worker(HASHER, { eval: true, workerData: { file } })
      const stop = () => { w.terminate(); reject(Object.assign(new Error('Stopped'), { code: 'ABORT_ERR' })) }
      signal?.addEventListener('abort', stop, { once: true })
      const off = () => signal?.removeEventListener('abort', stop)
      w.once('message', (m) => { off(); w.terminate(); if (m.error) reject(Object.assign(new Error(m.error), { code: m.code })); else resolve(m.sha) })
      w.once('error', (e) => { off(); reject(e) })
    })
  } finally { hashing--; hashQueue.shift()?.() }
}
const hashes = new Map() // real path -> { size, mtime, sha }
export async function sha256Of(root, rel) {
  const { real } = await safePath(root, rel)
  const st = await fsp.stat(real)
  if (st.isDirectory()) throw new Error('Is a folder')
  const hit = hashes.get(real)
  if (hit && hit.size === st.size && hit.mtime === st.mtimeMs) return { sha256: hit.sha, size: st.size, mtime: st.mtimeMs }
  const sha = await hashFile(real)
  hashes.set(real, { size: st.size, mtime: st.mtimeMs, sha })
  if (hashes.size > 500) hashes.delete(hashes.keys().next().value)
  return { sha256: sha, size: st.size, mtime: st.mtimeMs }
}

// An HTML page and the files next to it (styles, scripts, images), served by path so the page's
// relative links work. The route serves it sandboxed, away from this app's origin.
const SITE = { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.csv': 'text/plain; charset=utf-8', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' }
export async function siteFile(root, rel) {
  const { real } = await safePath(root, rel)
  if ((await fsp.stat(real)).isDirectory()) throw new Error('Not found')
  const ext = path.extname(real).toLowerCase()
  return { file: real, type: SITE[ext] || IMAGE[ext] || PDF[ext] || 'application/octet-stream', html: ext === '.html' || ext === '.htm' }
}

// Every git here goes through gitsafe.js, and enters the folder itself (-C) rather than being
// started in it: on macOS the server waits while a new program enters its folder, so one macOS is
// still asking about (your Desktop, say) would freeze everything, not just this call. What git keeps
// goes through git(); what reads or writes your files (status, a diff, undoing a change) through
// withFiles(), so nothing a repository's own settings name is ever run for them; your own commit
// and push through yours(), as in your terminal.
const gitOut = async (cwd, args, timeout = 10000) => { const r = await git(cwd, args, { timeout }); return r.ok ? r.out : null }
const said = (r) => `${r.out || ''}${r.err ? `${r.out ? '\n' : ''}${r.err}` : ''}`.trim()

// File-name search: git's index when it's a repo, otherwise a bounded walk.
export async function findFiles(root, q, limit = 60) {
  const { realRoot } = await safePath(root, '')
  let files = null
  const tracked = await gitOut(realRoot, ['ls-files', '--cached', '--others', '--exclude-standard'])
  // (None at all: a folder another repository around it ignores, or a new one. Its files are there all the same.)
  if (tracked?.trim()) files = tracked.split('\n').filter(Boolean)
  if (!files) {
    files = []
    const walk = async (dir, depth) => {
      if (depth > 6 || files.length > 8000) return
      for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
        if (HIDDEN.has(e.name) || e.name.startsWith('.') || isLockFile(e.name)) continue
        const p = path.join(dir, e.name)
        if (e.isDirectory()) await walk(p, depth + 1)
        else files.push(path.relative(realRoot, p))
      }
    }
    await walk(realRoot, 0)
  }
  const needle = q.toLowerCase()
  const score = (f) => {
    const lf = f.toLowerCase()
    const base = path.basename(lf)
    if (base === needle) return 0
    if (base.startsWith(needle)) return 1
    if (base.includes(needle)) return 2
    if (lf.includes(needle)) return 3
    // subsequence match on the basename
    let i = 0
    for (const ch of base) if (ch === needle[i]) i++
    return i === needle.length ? 4 : 9
  }
  return files.map((f) => [score(f), f]).filter(([s]) => s < 9).sort((a, b) => a[0] - b[0] || a[1].length - b[1].length).slice(0, limit).map(([, f]) => f)
}

// The folder's changes (Changes). skipped: they weren't read, and why, said in Changes in a line of
// its own ('elsewhere': the repository's settings keep its files in another folder, which is never
// looked at; 'unreadable': git couldn't read them, with why). filters: the changed files that go
// through a program only the repository's settings name, which isn't run here, so they can read as
// changed when they aren't (filtered on each).
export async function gitStatus(root) {
  const { realRoot } = await safePath(root, '')
  const r = await withFiles(realRoot, async (run, at) => {
    const st = await run(['status', '--porcelain=v1', '--untracked-files=all', '--', '.'], { timeout: 10000 })
    return st.ok ? { at, out: st.out, stat: at.sha ? await run(['diff', 'HEAD', '--numstat', '--', '.'], { timeout: 10000 }) : null } : { at, failed: st.err }
  })
  if (r.noGit) return { repo: false, noGit: true }
  if (r.notRepo) return { repo: false }
  if (r.skipped) return { repo: false, skipped: r.skipped, ...(SKIPPED_WHY[r.skipped] ? { why: SKIPPED_WHY[r.skipped] } : {}) }
  if (!r.at) return { repo: false, skipped: 'unreadable', why: firstErr(r.err) }
  if (r.failed != null) return { repo: false, skipped: 'unreadable', why: firstErr(r.failed) }
  const { top, branch: onBranch, sha } = r.at
  // (As git status -b says them: the branch, and where it's pushed to and how far apart they are.)
  const track = onBranch && sha ? ((await gitOut(realRoot, ['for-each-ref', '--format=%(upstream:short)%00%(upstream:track,nobracket)', `refs/heads/${onBranch}`])) || '').trim().split('\0') : []
  const branch = !onBranch ? 'HEAD (no branch)' : sha ? onBranch : `No commits yet on ${onBranch}`
  const ahead = Number(/ahead (\d+)/.exec(track[1] || '')?.[1] || 0)
  const behind = Number(/behind (\d+)/.exec(track[1] || '')?.[1] || 0)
  const lines = r.out.split('\n').filter(Boolean)
  const prefix = path.relative(top, realRoot)
  const files = lines.map((l) => {
    const x = l[0], y = l[1]
    let p = l.slice(3)
    if (p.includes(' -> ')) p = p.split(' -> ')[1]
    p = p.replace(/^"|"$/g, '')
    const rel = prefix ? path.relative(prefix, p) : p
    const status = x === '?' ? 'untracked' : x === 'A' || y === 'A' ? 'added' : x === 'D' || y === 'D' ? 'deleted' : x === 'R' ? 'renamed' : 'modified'
    return { path: rel, status, staged: x !== ' ' && x !== '?' }
  })
  const counts = {}
  for (const l of (r.stat?.ok ? r.stat.out : '').split('\n').filter(Boolean)) {
    const [a, d, p] = l.split('\t')
    counts[prefix ? path.relative(prefix, p) : p] = { add: Number(a) || 0, del: Number(d) || 0 }
  }
  for (const f of files) Object.assign(f, counts[f.path] || {})
  const filters = await filteredBy(realRoot, files, r.at.own)
  const last = sha ? (await gitOut(realRoot, ['log', '-1', '--format=%h%x09%s%x09%cr']))?.trim().split('\t') : null
  // Where a push would go: the branch's upstream, else origin, else the only remote (none: no push).
  const upstream = track[0] || null
  const remotes = (await gitOut(realRoot, ['remote']) || '').split('\n').filter(Boolean)
  const remote = remotes.find((x) => upstream?.startsWith(`${x}/`)) || (remotes.includes('origin') ? 'origin' : remotes[0]) || null
  return { repo: true, branch, ahead, behind, upstream, remote, detached: !onBranch || !sha, files, lastCommit: last ? { hash: last[0], subject: last[1], when: last[2] } : null, ...(filters.length ? { filters } : {}) }
}
// git's own last words, for a line in Changes.
const firstErr = (s) => String(s || '').split('\n').map((l) => l.replace(/^(fatal|error):\s*/, '').trim()).filter(Boolean)[0]?.slice(0, 200) || ''
// The filters only the repository's settings name (own) that the changed files go through, each
// file marked filtered: as they aren't run here, those files can read as changed when they aren't.
async function filteredBy(dir, list, own) {
  if (!own?.length || !list.length) return []
  const r = await git(dir, ['check-attr', '-z', 'filter', '--', ...list.slice(0, 500).map((f) => f.path)])
  const parts = r.ok ? r.out.split('\0') : []
  const by = new Map()
  for (let i = 0; i + 2 < parts.length; i += 3) if (own.includes(parts[i + 2])) by.set(parts[i], parts[i + 2])
  for (const f of list) if (by.has(f.path)) f.filtered = true
  return [...new Set(by.values())]
}
// The filter only the repository's settings name that a file goes through (as git writes it), or null.
async function ownFilterOn(top, relTop, own) {
  if (!own?.length) return null
  const parts = (await git(top, ['check-attr', '-z', 'filter', '--', relTop])).out.split('\0')
  return own.includes(parts[2]) ? parts[2] : null
}

export async function gitDiff(root, rel) {
  const { real, realRoot } = await safePath(root, rel)
  const relToRoot = path.relative(realRoot, real)
  const st = await fsp.lstat(real).catch(() => null)
  let d = null, tracked = true
  // The file against its own last version, which gives the same words: git diff HEAD with a path reads
  // its way through the whole repository (7 to 20 s of CPU in one of 100,000 files, each time asked).
  if (st?.isFile() || st?.isSymbolicLink()) {
    d = await onFiles(realRoot, ['diff', '--no-color', '-U3', `HEAD:./${relToRoot.split(path.sep).join('/')}`, '--', relToRoot])
    if (d.ok) return { diff: d.out } // (none: it's as it was committed)
    tracked = !!(await git(realRoot, ['ls-files', '--', `:(literal)${relToRoot.split(path.sep).join('/')}`])).out.trim()
  }
  // One that's deleted, or new and staged.
  if (tracked) d = await onFiles(realRoot, ['diff', 'HEAD', '--no-color', '-U3', '--', relToRoot])
  if (d?.ok && tracked && d.out) return { diff: d.out }
  // Untracked: show the whole file as added.
  const f = await readFile(root, rel)
  if (f.kind !== 'text') return { diff: '', note: `${f.kind} file` }
  return { diff: `--- /dev/null\n+++ b/${relToRoot}\n@@ new file @@\n` + f.text.split('\n').map((l) => `+${l}`).join('\n'), untracked: true }
}

// ---------- Acting on changes (the Changes tab) ----------
async function repoOf(root, rel) {
  const { realRoot } = await safePath(root, '')
  const t = await git(realRoot, ['rev-parse', '--show-toplevel'], { timeout: 10000 })
  if (!t.ok) throw new Error(NOT_REPO(t))
  const top = t.out.trim()
  // A path that no longer exists (deleted) can't go through realpath; check it lexically.
  const abs = path.resolve(realRoot, String(rel || '').replace(/^\/+/, ''))
  if (rel && abs !== realRoot && !abs.startsWith(realRoot + path.sep)) throw new Error('Outside the agent folder')
  if (rel && await isDeleted(abs)) throw keepsOut('Bridge AI keeps out of this folder: it holds what you deleted. Restore it in Recently Deleted first.')
  return { realRoot, top, abs, relTop: rel ? path.relative(top, abs) : null }
}
// Undoing a change writes the file as git would check it out. One that goes through a program only
// the repository's settings name (git-crypt, say) isn't, rather than being written wrong, and says so.
const ownFilterRefused = (rel, name) => new Error(`Bridge AI didn't undo ${rel}: this repository's own git settings have a program of theirs write it (filter "${name}"), which Bridge AI doesn't run. Undo it in a terminal with git checkout -- ${rel}`)
// The folder's changes for the windows showing them: one look shared by all who ask while it's going
// (not one from before a commit or an undo here). every: when the next should be, in ms, when this one
// was slow (100,000 files): ten times as long as it took, to a minute, instead of every 8 seconds; and
// the same for one file's diff.
const whenNext = (from) => { const wait = (performance.now() - from) * 10; return wait > 8000 ? { every: Math.min(64_000, 8000 * 2 ** Math.ceil(Math.log2(wait / 8000))) } : {} }
export const diffOf = async (root, rel) => { const from = performance.now(); return { ...await gitDiff(root, rel), ...whenNext(from) } }
const reading = new Map() // root -> the look going on
export function changesOf(root) {
  const going = reading.get(root)
  if (going) return going
  const from = performance.now()
  tally('gitLists')
  const p = gitStatus(root).then((st) => ({ ...st, ...whenNext(from) })).finally(() => { if (reading.get(root) === p) reading.delete(root) })
  reading.set(root, p)
  return p
}

// withFiles' answer when it couldn't read the folder at all, as an error.
const unread = (r) => new Error(r.skipped || r.notRepo ? NOT_REPO(r) : r.err || "git couldn't read this folder")

// Throw away every change to one file: back to the last commit, or gone if it's new.
export async function discardFile(root, rel) {
  const { realRoot, top, abs, relTop } = await repoOf(root, rel)
  const r = await withFiles(realRoot, async (run, at) => {
    const tracked = await git(top, ['cat-file', '-e', `HEAD:${relTop}`])
    if (tracked.ok) {
      const own = await ownFilterOn(top, relTop, at.own)
      if (own) throw ownFilterRefused(rel, own)
      const co = await run(['checkout', 'HEAD', '--', relTop], { write: true, cwd: top, timeout: 20000 })
      if (!co.ok) throw new Error(said(co) || "Couldn't restore the file")
    } else {
      // (-f: git rm would otherwise look at a nested repository's files by starting a git inside it,
      // with that repository's own programs. Only the index is changed: the file itself is taken away
      // below, and only a plain file.)
      await run(['rm', '--cached', '-f', '--quiet', '--', relTop], { write: true, cwd: top, timeout: 20000 })
      // Its folder, links followed, must be in the agent's: a link in the repo to your home folder isn't.
      const dir = await fsp.realpath(path.dirname(abs)).catch(() => null)
      if (!dir || (dir !== realRoot && !dir.startsWith(realRoot + path.sep))) throw new Error('Outside the agent folder')
      if ((await fsp.lstat(abs).catch(() => null))?.isFile()) await fsp.rm(abs)
    }
    return { ok: true }
  })
  reading.clear()
  if (!r.ok) throw unread(r)
  return { ok: true }
}

// Throw away one change (hunk) in a file: the hunk-th "@@" block of its diff against HEAD.
export async function discardHunk(root, rel, hunk) {
  const { realRoot, top, relTop } = await repoOf(root, rel)
  const r = await withFiles(realRoot, async (run, at) => {
    const own = await ownFilterOn(top, relTop, at.own)
    if (own) throw ownFilterRefused(rel, own)
    const diff = (await run(['diff', 'HEAD', '--no-color', '-U3', '--', relTop], { cwd: top, timeout: 20000 })).out
    const at0 = diff.indexOf('\n@@')
    if (at0 < 0) throw new Error('No changes to undo in that file')
    const header = diff.slice(0, at0 + 1)
    const hunks = diff.slice(at0 + 1).split(/\n(?=@@ )/)
    const h = hunks[Number(hunk)]
    if (h == null) throw new Error('That change is no longer there; reload the diff')
    const patch = `${header}${h.endsWith('\n') ? h : `${h}\n`}`
    const ap = await run(['apply', '-R', '--whitespace=nowarn', '-'], { write: true, cwd: top, input: patch, timeout: 20000 })
    if (!ap.ok) throw new Error(`Couldn't undo that change: ${said(ap).slice(0, 200)}`)
    return { ok: true }
  })
  reading.clear()
  if (!r.ok) throw unread(r)
  return { ok: true }
}

// Commit the given files (or every change in the folder) with a message: your own commit, as git
// commit in your terminal is, so the repository's hooks and filters run (gitsafe.js yours).
export async function commit(root, { message, paths = null }) {
  const msg = String(message || '').trim()
  if (!msg) throw new Error('Write a commit message')
  const { realRoot, top } = await repoOf(root, '')
  const list = Array.isArray(paths) && paths.length ? paths.map((p) => path.relative(top, path.resolve(realRoot, String(p)))) : [path.relative(top, realRoot) || '.']
  if (list.some((p) => p.startsWith('..'))) throw new Error('Outside the agent folder')
  const add = await yours(top, ['add', '-A', '--', ...list])
  if (!add.ok) throw new Error(said(add) || "Couldn't stage the files")
  const r = await yours(top, ['commit', '-m', msg, '--', ...list], { timeout: 120000 })
  if (!r.ok && /tell me who you are|Author identity unknown|user\.email/i.test(said(r))) throw new Error('git doesn\'t know your name and email yet, which each commit carries. In a terminal: git config --global user.name "Your Name", then git config --global user.email "you@example.com"')
  if (!r.ok) throw new Error(said(r).slice(-600) || 'The commit failed')
  reading.clear()
  const head = (await gitOut(top, ['log', '-1', '--format=%h']))?.trim()
  return { ok: true, hash: head, output: said(r).slice(-400) }
}

// Push the current branch, setting its upstream the first time (or when it tracks another branch,
// as one made from origin/main does). Never forced. Your own push, as in your terminal (gitsafe.js
// yours). Your login shell's PATH finds credential helpers and ssh, and git fails instead of waiting
// for a password nobody can type here.
export async function push(root) {
  const { top } = await repoOf(root, '')
  const branch = (await gitOut(top, ['symbolic-ref', '--quiet', '--short', 'HEAD']))?.trim()
  if (!branch) throw new Error("You're not on a branch (detached HEAD), so there's nothing to push")
  const remotes = (await gitOut(top, ['remote']) || '').split('\n').filter(remoteName)
  if (!remotes.length) throw new Error('This repository has no remote to push to. Add one first (git remote add origin <url>)')
  const upRemote = (await gitOut(top, ['config', '--get', `branch.${branch}.remote`]))?.trim()
  const upMerge = (await gitOut(top, ['config', '--get', `branch.${branch}.merge`]))?.trim()
  const tracked = remotes.includes(upRemote) && upMerge === `refs/heads/${branch}`
  const remote = tracked ? upRemote : remotes.includes('origin') ? 'origin' : remotes[0]
  const env = { ...process.env, PATH: await loginPath(), GIT_TERMINAL_PROMPT: '0' }
  const p = await yours(top, ['push', ...(tracked ? [] : ['--set-upstream']), '--end-of-options', remote, branch], { timeout: 90000, env })
  const r = { ok: p.ok, out: said(p), timedOut: p.timedOut }
  if (r.timedOut) throw new Error(`The push to ${remote} took over 90 seconds and was stopped. It may be waiting for a password or passphrase; try git push in a terminal once`)
  if (!r.ok) { const msg = pushError(r.out, remote, branch); throw Object.assign(new Error(msg), SIGN_IN.test(msg) ? { code: 'pushAuth' } : {}) }
  return { ok: true, branch, remote, upstream: !tracked, output: r.out.slice(-400) }
}
const SIGN_IN = /turned down the sign-in/
function pushError(out, remote, branch) {
  if (/\[rejected\]|\[remote rejected\]|non-fast-forward|fetch first/i.test(out) && !/hook/i.test(out)) return `${remote} has commits on ${branch} that you don't have here. Pull them in first (ask the agent to pull and rebase), then push again`
  if (/Authentication failed|could not read (Username|Password)|terminal prompts disabled|Permission denied|permission to .* denied|access denied|HTTP 40[13]|publickey|Host key verification failed/i.test(out)) return `${remote} turned down the sign-in. Check that git push works from your terminal (gh auth login, or your SSH key)`
  if (/Repository not found|does not appear to be a git repository|not found/i.test(out)) return `Couldn't find the repository at ${remote}, or you don't have access to it`
  if (/Could not resolve host|Connection (refused|timed out)|Network is unreachable|unable to access/i.test(out)) return `Couldn't reach ${remote}. Check your connection`
  return out.split('\n').filter((l) => l.trim() && !/^(To |hint:)/.test(l)).slice(-4).join('\n').slice(-500) || 'The push failed'
}

// ---------- File actions (the file tree's menu) ----------
// Each acts on one path inside the agent's folder, never the folder itself.
const IS_MAC = process.platform === 'darwin'
const IS_WIN = process.platform === 'win32'
const run = (cmd, args) => new Promise((resolve, reject) => execFile(cmd, args, { timeout: 30000, windowsHide: true }, (err, _o, stderr) => (err ? reject(new Error(String(stderr || err.message).trim().split('\n')[0])) : resolve())))
// A folder with Recently Deleted in it isn't renamed, moved or copied: that would take it out of there.
async function holdsDeleted(real) {
  for (const d of DELETED) if (fs.existsSync(d) && (await holding(d, [real])).length) throw keepsOut('This folder holds what you deleted (Recently Deleted), so Bridge AI leaves it as it is.')
}
async function inside(root, rel) {
  const r = await safePath(root, rel)
  if (r.real === r.realRoot) throw new Error("That's the agent's own folder")
  await holdsDeleted(r.real)
  return r
}
function checkName(name) {
  name = String(name || '').trim()
  if (!name || name === '.' || name === '..' || /[/\\\0]/.test(name) || (IS_WIN && /[<>:"|?*]/.test(name))) throw new Error('Pick a name without slashes')
  return name
}

// "report.docx" -> "report copy.docx", then "report copy 2.docx", like Finder.
export async function duplicate(root, rel) {
  const { real, realRoot } = await inside(root, rel)
  const dir = path.dirname(real)
  const ext = (await fsp.stat(real)).isDirectory() ? '' : path.extname(real)
  const stem = path.basename(real, ext)
  let dest
  for (let n = 1; n < 500; n++) { dest = path.join(dir, `${stem} copy${n > 1 ? ` ${n}` : ''}${ext}`); if (!(await exists(dest))) break }
  await fsp.cp(real, dest, { recursive: true, errorOnExist: true, force: false })
  return { path: path.relative(realRoot, dest) }
}

export async function rename(root, rel, name) {
  const { real, realRoot } = await inside(root, rel)
  const dest = path.join(path.dirname(real), checkName(name))
  if (dest === real) return { path: path.relative(realRoot, real) }
  if (await exists(dest) && dest.toLowerCase() !== real.toLowerCase()) throw new Error(`${path.basename(dest)} already exists here`)
  await fsp.rename(real, dest)
  return { path: path.relative(realRoot, dest) }
}

// A new empty file or folder in `dirRel` ('' is the agent's folder).
export async function create(root, dirRel, name, { folder = false } = {}) {
  const { real, realRoot } = await safePath(root, dirRel)
  if (!(await fsp.stat(real)).isDirectory()) throw new Error('Not a folder')
  const dest = path.join(real, checkName(name))
  if (await exists(dest)) throw new Error(`${path.basename(dest)} already exists here`)
  if (folder) await fsp.mkdir(dest)
  else await fsp.writeFile(dest, '', { flag: 'wx' })
  return { path: path.relative(realRoot, dest) }
}

// To the Trash (Recycle Bin), so it can be put back; never deleted outright.
export async function trash(root, rel) {
  const { real } = await inside(root, rel)
  await toTrash(real)
  return { ok: true }
}
// A path, to the Trash: macOS's own trash (15 and later), else through Finder; the Recycle Bin; gio.
// Each program by where the system keeps it, never one found first on PATH. BRIDGE_TRASH (tests): a
// program that stands in for each, so no test reaches anyone's Trash.
export const TRASHERS = { mac: '/usr/bin/trash', finder: '/usr/bin/osascript', gio: ['/usr/bin/gio', '/bin/gio'] }
// Windows sends to the Recycle Bin what fits it, and deletes outright, without a word, what doesn't
// (its Recycle Bin off for that drive, the file bigger than it holds, a drive with none: a network or
// removable one). So that's asked first, and such a one is left as it is, said why (exit 3, 4, 5).
// The path goes in the environment, never in the command: PowerShell takes curly quotes as quotes too,
// so a name with one can't end the string and run what follows.
export const RECYCLE = `$p = $env:BRIDGE_TRASH_PATH
$root = [IO.Path]::GetPathRoot($p)
$vol = Get-CimInstance Win32_Volume | Where-Object { $_.DriveLetter -and ($_.DriveLetter + '\') -eq $root } | Select-Object -First 1
if (-not $vol -or $vol.DriveType -ne 3) { exit 5 }
$guid = [regex]::Match([string]$vol.DeviceID, '\{[^}]+\}').Value
$k = Get-ItemProperty -LiteralPath "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume\$guid" -ErrorAction SilentlyContinue
if ($k -and $k.NukeOnDelete -eq 1) { exit 3 }
$max = if ($k -and $k.MaxCapacity) { [double]$k.MaxCapacity * 1MB } else { [double]$vol.Capacity * 0.05 }
$item = Get-Item -LiteralPath $p -Force
$size = if ($item.PSIsContainer) { (Get-ChildItem -LiteralPath $p -Recurse -Force -File -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum } else { $item.Length }
if ([double]$size -ge $max) { exit 4 }
Add-Type -AssemblyName Microsoft.VisualBasic
if ($item.PSIsContainer) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin') }`
const RECYCLE_WHY = { 3: 'Windows deletes outright on this drive (its Recycle Bin is off for it), so it\'s left as it is.', 4: 'It\'s bigger than this drive\'s Recycle Bin holds, so Windows would delete it outright: it\'s left as it is.', 5: 'This drive has no Recycle Bin (a network or removable one), so Windows would delete it outright: it\'s left as it is.' }
export async function toTrash(real) {
  const own = process.env.BRIDGE_TRASH
  if (own) await (/\.[cm]?js$/.test(own) ? run(process.execPath, [own, real]) : run(own, [real]))
  else if (IS_MAC) {
    if (fs.existsSync(TRASHERS.mac)) await run(TRASHERS.mac, [real])
    // Older macOS: through Finder, which macOS asks you to allow once (Automation).
    else {
      await run(TRASHERS.finder, ['-e', 'on run argv', '-e', 'tell application "Finder" to delete (POSIX file (item 1 of argv) as alias)', '-e', 'end run', real]).catch((e) => {
        if (/-1743|not authori[sz]ed to send apple events/i.test(e.message)) throw Object.assign(new Error('macOS didn\'t let Bridge AI ask Finder to move it to the Trash.'), { code: 'automation' })
        throw e
      })
    }
  } else if (IS_WIN) {
    await new Promise((resolve, reject) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', RECYCLE], { timeout: 60000, windowsHide: true, env: { ...process.env, BRIDGE_TRASH_PATH: real } }, (err, _o, stderr) => (err ? reject(Object.assign(new Error(RECYCLE_WHY[err.code] || String(stderr || err.message).trim().split('\n')[0]), RECYCLE_WHY[err.code] ? { code: 'noRecycle' } : {})) : resolve())))
  } else {
    const gio = TRASHERS.gio.find((p) => fs.existsSync(p))
    if (!gio) throw new Error("Couldn't move it to the Trash (gio isn't available)")
    await run(gio, ['trash', real])
  }
  return { ok: true }
}

// Show it in Finder / Explorer / the file manager, selected.
export async function reveal(root, rel) {
  const { real } = await safePath(root, rel)
  if (IS_MAC) await run('open', ['-R', real])
  else if (IS_WIN) await run('explorer.exe', [`/select,${real}`]).catch(() => {}) // explorer exits 1 even when it worked
  else await run('xdg-open', [(await fsp.stat(real)).isDirectory() ? real : path.dirname(real)])
  return { ok: true }
}

// Open in its usual app (Word, Excel, Preview…). Documents and media only: never something
// that runs (a script, an app, a shortcut), since this can be asked for from a page. On a Mac a
// Keynote, Pages or Numbers document can be a folder (a package), which opens too.
const OPENABLE = new Set(['.pdf', '.docx', '.doc', '.odt', '.rtf', '.pptx', '.ppt', '.odp', '.key', '.xlsx', '.xlsm', '.xls', '.ods', '.numbers', '.pages', '.csv', '.tsv', '.txt', '.md',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.heic', '.tif', '.tiff', '.bmp', '.mp4', '.mov', '.m4v', '.webm', '.mp3', '.m4a', '.wav', '.aac', '.flac', '.zip', '.epub'])
export async function openDefault(root, rel) {
  const { real } = await inside(root, rel)
  const ext = path.extname(real).toLowerCase()
  const pkg = IS_MAC && ['.key', '.pages', '.numbers'].includes(ext)
  if (((await fsp.stat(real)).isDirectory() && !pkg) || !OPENABLE.has(ext)) throw new Error('Only documents, images and media open from here')
  if (IS_MAC) await run('open', [real])
  else if (IS_WIN) await run('explorer.exe', [real]).catch(() => {})
  else await run('xdg-open', [real])
  return { ok: true }
}
export const canOpen = (name) => OPENABLE.has(path.extname(String(name)).toLowerCase())
