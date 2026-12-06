// What's Using Space's Recommendations (src/tools.js space-recs, a part of What's Using Space's
// screen): what can go from this computer, how much each gives back, and whether it comes back by
// itself (a cache refills, a build is made again). It only reads names, sizes and dates, never what
// a file says, in a fixed list of places: Xcode's build files and unused simulators, older iPhone
// backups, npm's, pnpm's, Cargo's and Homebrew's caches, what Docker says it could free, disk images
// in Downloads you haven't touched in 90 days and the second copies of downloads, and apps not
// opened in six months with the files they leave in your Library. Sizes are worked out here, file by
// file (the room each takes on the disk), as What's Using Space measures.
//
// Nothing is asked of macOS on the way: Downloads is looked in once Bridge AI has been let in (or
// when you press Look in Downloads, at the computer, where macOS can ask), iPhone backups only with
// Full Disk Access, and apps' own data in Library/Containers never. Each left out is said, with
// what would let it in.
//
// What's ticked goes to the Trash (never deleted outright) only after you've seen every path and
// said OK: on this computer or from your phone, which names the computer. Only a path this look
// found, of the kind it found, still the very file it found, is moved (trash below).
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { why } from './why.js'
import { keep, keptOf, fmtBytes } from './machine.js'

// Which system it looks as (BRIDGE_SPACE_OS, tests: as Linux or Windows would, on any computer).
const OS = () => process.env.BRIDGE_SPACE_OS || process.platform
const isMac = () => OS() === 'darwin'
const isWin = () => OS() === 'win32'
const DAY = 864e5
const UNUSED_DAYS = 180 // an app or a simulator not used in six months
const OLD_DAYS = 90 // a disk image left in Downloads, and an iPhone backup not made again, this long
// The least an item is worth suggesting (a test says its own: BRIDGE_SPACE_MIN).
const least = () => (process.env.BRIDGE_SPACE_MIN != null ? Number(process.env.BRIDGE_SPACE_MIN) : 1e6)

// What the server gives it (index.js): the folders macOS asks about (guardOf, mayLook, noteAsked,
// notFromAfar), the folders Bridge AI keeps out of (keptOut), Downloads, whether it has Full Disk
// Access (fullDisk), and how a path goes to the Trash (trash). A test gives its own, and its home.
let deps = {}
export function configure(d) { deps = { ...deps, ...d } }
const HOME = () => deps.home?.() || os.homedir()
const LIB = () => path.join(HOME(), 'Library')
const under = (p, dir) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep)
const tilde = (p) => { const h = HOME(); return under(p, h) ? `~${p.slice(h.length)}` : p }
const untilde = (p) => { const s = String(p || ''); return /^~(?=$|[\\/])/.test(s) ? path.join(HOME(), s.slice(1)) : s }
const downloads = () => deps.downloads?.() || path.join(HOME(), 'Downloads')
const local = () => process.env.LOCALAPPDATA || path.join(HOME(), 'AppData', 'Local')
export const appDirs = () => [process.env.BRIDGE_APPLICATIONS || '/Applications', path.join(HOME(), 'Applications')]

// ---------- Sizes ----------
// A folder's (or a file's) room on the disk, its files counted once each (a file with two names
// once), links never followed, and when anything in it last changed. null when it isn't there.
async function sizeOf(abs, { signal, seen = new Set() } = {}) {
  const top = await fsp.lstat(abs).catch(() => null)
  if (!top || top.isSymbolicLink()) return null
  let size = 0, files = 0, newest = top.mtimeMs, entries = 0
  const add = (st) => {
    if (st.nlink > 1) { const k = `${st.dev}:${st.ino}`; if (seen.has(k)) return; seen.add(k) }
    size += process.platform === 'win32' || st.blocks == null ? st.size : st.blocks * 512
    files++
    if (st.mtimeMs > newest) newest = st.mtimeMs
  }
  if (!top.isDirectory()) { add(top); return { size, files, newest } }
  const stack = [abs]
  while (stack.length) {
    if (signal?.aborted) throw why('Stopped.', null)
    const dir = stack.pop()
    let ents
    try { ents = await fsp.readdir(dir, { withFileTypes: true }) } catch { continue }
    for (let i = 0; i < ents.length; i += 64) {
      const part = ents.slice(i, i + 64).filter((e) => !e.isSymbolicLink())
      const sts = await Promise.all(part.map((e) => fsp.lstat(path.join(dir, e.name)).catch(() => null)))
      sts.forEach((st, k) => {
        if (!st) return
        entries++
        if (st.isDirectory()) { stack.push(path.join(dir, part[k].name)); if (st.mtimeMs > newest) newest = st.mtimeMs } else add(st)
      })
    }
    if (entries > 3_000_000) break
  }
  return { size, files, newest }
}
// A path as this look found it: shown from ~, its size, and which file it was (dev and inode), so
// the very same one is what goes.
async function found(abs, o) {
  const st = await fsp.lstat(abs, { bigint: true }).catch(() => null)
  if (!st || st.isSymbolicLink()) return null
  const m = await sizeOf(abs, o)
  return m && { p: tilde(abs), size: m.size, newest: m.newest, id: `${st.dev}:${st.ino}` }
}
const there = (p) => fsp.lstat(p).then(() => true, () => false)
const kids = async (dir) => { try { return (await fsp.readdir(dir, { withFileTypes: true })).filter((e) => !e.isSymbolicLink()) } catch (e) { return e.code === 'EPERM' || e.code === 'EACCES' ? 'denied' : [] } }

// ---------- What it looks at ----------
// Each kind: where it looks (each is checked again before anything goes: allowed below), whether it
// comes back by itself, and whether it's ticked to start with. The caches are each their own, so
// each is seen; Docker's is said, not moved (Docker frees its own).
const CACHES = {
  npm: { name: 'npm\'s cache', sub: 'Downloaded again when a project needs it', where: () => [isWin() ? path.join(local(), 'npm-cache', '_cacache') : path.join(HOME(), '.npm', '_cacache')] },
  pnpm: { name: 'pnpm\'s store', sub: 'Downloaded again when a project needs it', where: () => (isMac() ? [path.join(LIB(), 'pnpm', 'store'), path.join(LIB(), 'Caches', 'pnpm')] : isWin() ? [path.join(local(), 'pnpm', 'store'), path.join(local(), 'pnpm-cache')] : [path.join(HOME(), '.local', 'share', 'pnpm', 'store'), path.join(HOME(), '.cache', 'pnpm')]) },
  cargo: { name: 'Cargo\'s cache', sub: 'Crates downloaded again on the next build', where: () => [path.join(HOME(), '.cargo', 'registry', 'cache'), path.join(HOME(), '.cargo', 'registry', 'src'), path.join(HOME(), '.cargo', 'git', 'checkouts')] },
  homebrew: { name: 'Homebrew\'s downloads', sub: 'Downloaded again when something is installed', where: () => (isMac() ? [path.join(LIB(), 'Caches', 'Homebrew')] : isWin() ? [] : [path.join(HOME(), '.cache', 'Homebrew')]) },
}
const DERIVED = () => path.join(LIB(), 'Developer', 'Xcode', 'DerivedData')
const SIMS = () => path.join(LIB(), 'Developer', 'CoreSimulator', 'Devices')
const BACKUPS = () => path.join(LIB(), 'Application Support', 'MobileSync', 'Backup')
// Where an app leaves its files in your Library, by its bundle id (B) or its name (N). Never
// Containers or Group Containers: macOS asks before an app looks in another's.
const LEFTOVERS = [['Application Support', 'B'], ['Application Support', 'N'], ['Caches', 'B'], ['Preferences', 'B.plist'], ['Saved Application State', 'B.savedState'], ['HTTPStorages', 'B'], ['HTTPStorages', 'B.binarycookies'], ['WebKit', 'B'], ['Logs', 'B'], ['Logs', 'N']]
// Folders in Library macOS asks about first (machine.js PRIVATE's, in the folders above): never looked in.
const ASKED_FIRST = new Set(['application support/addressbook', 'application support/callhistorydb', 'application support/com.apple.tcc', 'application support/mobilesync', 'application support/knowledge', 'application support/fileprovider'])
const LEFTOVER_DIRS = () => [...new Set(LEFTOVERS.map(([d]) => path.join(LIB(), d)))]
const IMAGE = /\.(dmg|iso|img|pkg|mpkg|xip|msi)$/i
// A second copy of a download: "Report (1).pdf", "Report 2.pdf", "Report copy.pdf", "Report-1.pdf".
const COPY = /^(.+?)(?: \(\d{1,3}\)| \d{1,3}| copy(?: \d{1,3})?|-\d{1,2})(\.[^.\s]{1,8})?$/i
export const originalOf = (name) => { const m = COPY.exec(name); return m ? `${m[1]}${m[2] || ''}` : null }

// ---------- Apps: when each was last opened (Spotlight's own record) ----------
// mdls, for its bundle id, when it was added and when it was last used: Spotlight's metadata, never
// the app's files. BRIDGE_MDLS (tests): a stand-in.
const mdlsBin = () => process.env.BRIDGE_MDLS || '/usr/bin/mdls'
const NAMES = ['kMDItemCFBundleIdentifier', 'kMDItemDateAdded', 'kMDItemLastUsedDate']
const spotDate = (v) => { const m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) ([+-]\d\d)(\d\d)$/.exec(String(v).trim()); return m ? Date.parse(`${m[1]}T${m[2]}${m[3]}:${m[4]}`) : null }
// Its lines, one block of the three for each app in the order given.
export function parseMdls(text) {
  const out = []
  let cur = null
  for (const line of String(text || '').split('\n')) {
    const m = /^(kMDItem\w+)\s*=\s*(.*)$/.exec(line.trim())
    if (!m || !NAMES.includes(m[1])) continue
    if (m[1] === NAMES[0] || !cur) { cur = { id: null, added: null, used: null }; out.push(cur) }
    const v = m[2].trim()
    if (v === '(null)') continue
    if (m[1] === NAMES[0]) cur.id = v.replace(/^"|"$/g, '')
    else if (m[1] === NAMES[1]) cur.added = spotDate(v)
    else cur.used = spotDate(v)
  }
  return out
}
const prog = (bin, args, { timeout = 30_000, signal } = {}) => new Promise((resolve) => {
  const js = /\.[cm]?js$/.test(bin)
  let p
  try { p = spawn(js ? process.execPath : bin, js ? [bin, ...args] : args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }) } catch { return resolve({ code: -1, out: '' }) }
  let out = ''
  const stop = () => { try { p.kill() } catch { /* gone */ } }
  const timer = setTimeout(stop, timeout)
  signal?.addEventListener('abort', stop, { once: true })
  p.stdout.on('data', (b) => { out += b; if (out.length > 8e6) stop() })
  p.stderr.on('data', () => {})
  p.on('error', () => { clearTimeout(timer); resolve({ code: -1, out: '' }) })
  p.on('close', (code) => { clearTimeout(timer); signal?.removeEventListener('abort', stop); resolve({ code, out }) })
})
async function spotlight(apps, signal) {
  const all = []
  for (let i = 0; i < apps.length; i += 40) {
    const part = apps.slice(i, i + 40)
    const args = [...NAMES.flatMap((n) => ['-name', n]), ...part]
    let got = parseMdls((await prog(mdlsBin(), args, { signal })).out)
    // (One it couldn't read throws the blocks out of step: then one at a time.)
    if (got.length !== part.length) got = await Promise.all(part.map(async (a) => parseMdls((await prog(mdlsBin(), [...NAMES.flatMap((n) => ['-name', n]), a], { signal })).out)[0] || { id: null, added: null, used: null }))
    all.push(...got)
  }
  return all
}

// ---------- Docker: what it says it could free ----------
// docker system df's JSON lines; its sizes in its own units (1000s). Said, never moved: Docker frees
// its own (docker system prune). BRIDGE_DOCKER (tests): a stand-in, or "none".
const dockerBin = () => {
  const own = process.env.BRIDGE_DOCKER
  if (own) return own === 'none' ? null : own
  return ['/usr/local/bin/docker', '/opt/homebrew/bin/docker', path.join(HOME(), '.docker', 'bin', 'docker'), '/usr/bin/docker'].find((p) => fs.existsSync(p)) || null
}
const UNIT = { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, kB: 1e3 }
export const dockerBytes = (s) => { const m = /([\d.]+)\s*([kKMGT]?B)\b/.exec(String(s || '')); return m ? Math.round(Number(m[1]) * (UNIT[m[2]] || UNIT[m[2].toUpperCase()] || 1)) : 0 }
export function parseDockerDf(text) {
  const rows = String(text || '').split('\n').map((l) => { try { return JSON.parse(l) } catch { return null } }).filter((r) => r && r.Type)
  if (!rows.length) return null
  return { reclaim: rows.reduce((n, r) => n + dockerBytes(r.Reclaimable), 0), size: rows.reduce((n, r) => n + dockerBytes(r.Size), 0) }
}

// ---------- The look ----------
// A job (index.js runs it as any screen's): what it found, kept for the screen and the phone, and in
// a line for Chief of Staff. opts.downloads: Look in Downloads, pressed at the computer (macOS asks).
export async function recommend(c) {
  const now = Date.now()
  const items = []
  const skipped = []
  const o = { signal: c.signal }
  const steps = ['xcode', 'simulators', 'caches', 'docker', 'iphone', 'downloads', 'apps'].filter((s) => isMac() || !['xcode', 'simulators', 'iphone', 'apps'].includes(s))
  let step = 0
  const say = (phase) => { c.progress(Math.min(0.98, step++ / steps.length)); c.data({ phase }) }
  const push = (x) => { if (x.size >= least() || x.advice) items.push(x) }
  const sum = (paths) => paths.reduce((n, p) => n + p.size, 0)

  if (isMac()) {
    // Xcode's build files: each project's folder in DerivedData, made again on its next build.
    say('xcode')
    const derived = await kids(DERIVED())
    if (Array.isArray(derived)) {
      const paths = (await Promise.all(derived.filter((e) => e.isDirectory()).map((e) => found(path.join(DERIVED(), e.name), o)))).filter(Boolean)
      if (paths.length) push({ id: 'xcode', kind: 'xcode', name: 'Xcode\'s build files', sub: 'Made again on the next build', regrows: true, tick: true, size: sum(paths), paths })
    }
    // Simulators nothing has changed in for six months (by their files' own dates).
    say('simulators')
    const sims = await kids(SIMS())
    if (Array.isArray(sims)) {
      const all = (await Promise.all(sims.filter((e) => e.isDirectory() && /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i.test(e.name)).map((e) => found(path.join(SIMS(), e.name), o)))).filter(Boolean)
      const paths = all.filter((p) => now - p.newest > UNUSED_DAYS * DAY)
      if (paths.length) push({ id: 'simulators', kind: 'simulators', name: 'Simulators not used in 6 months', sub: paths.length === 1 ? 'One simulator · Xcode makes a new one when you need it' : `${paths.length} simulators · Xcode makes new ones when you need them`, n: paths.length, regrows: true, tick: true, size: sum(paths), paths })
    }
  }

  // The caches: each comes back as it's needed.
  say('caches')
  for (const [id, k] of Object.entries(CACHES)) {
    const paths = (await Promise.all(k.where().map((p) => found(p, o)))).filter((p) => p && p.size > 0)
    if (paths.length) push({ id, kind: id, name: k.name, sub: k.sub, regrows: true, tick: true, size: sum(paths), paths })
  }

  // Docker: what it says it could free, said with how (it isn't moved: Docker frees its own).
  say('docker')
  const docker = dockerBin()
  if (docker) {
    const r = await prog(docker, ['system', 'df', '--format', '{{json .}}'], { timeout: 15_000, signal: c.signal })
    const df = r.code === 0 ? parseDockerDf(r.out) : null
    if (df && df.reclaim >= least()) push({ id: 'docker', kind: 'docker', name: 'Docker\'s images and build cache', sub: 'Docker frees these itself', advice: 'docker system prune', regrows: false, tick: false, size: df.reclaim, paths: [] })
    else if (!df) skipped.push({ id: 'docker', why: 'off' })
  }

  // Older iPhone and iPad backups: only with Full Disk Access (macOS keeps them from apps without).
  if (isMac()) {
    say('iphone')
    const fda = await deps.fullDisk?.().catch(() => false) ?? true
    const backups = fda ? await kids(BACKUPS()) : 'denied'
    // (Said only where there are backups to look at: the folder for them is there.)
    if (backups === 'denied') { if (await there(path.join(LIB(), 'Application Support', 'MobileSync'))) skipped.push({ id: 'iphone', why: 'fda' }) } else if (backups.length) {
      const all = (await Promise.all(backups.filter((e) => e.isDirectory()).map((e) => found(path.join(BACKUPS(), e.name), o)))).filter(Boolean)
      const paths = all.filter((p) => now - p.newest > OLD_DAYS * DAY)
      if (paths.length) push({ id: 'iphone', kind: 'iphone', name: 'Older iPhone and iPad backups', sub: `Not made again in ${OLD_DAYS} days · look first`, n: paths.length, kept: all.length - paths.length, regrows: false, tick: false, size: sum(paths), paths })
    }
  }

  // Downloads: disk images left there 90 days, and second copies of a download. Only once macOS has
  // let Bridge AI in, or when you press Look in Downloads at the computer (macOS asks then).
  say('downloads')
  const dl = downloads()
  const guarded = deps.guardOf?.(dl)
  const may = !guarded || deps.mayLook?.(dl) || (c.opts?.downloads && c.here)
  if (!may) skipped.push({ id: 'downloads', why: 'asks' })
  else if (await there(dl)) {
    if (guarded && c.opts?.downloads && c.here) deps.noteAsked?.(dl)
    const images = [], copies = []
    const look = async (dir, depth) => {
      const ents = await kids(dir)
      if (!Array.isArray(ents)) return
      const byName = new Map()
      const sts = await Promise.all(ents.map((e) => fsp.lstat(path.join(dir, e.name)).catch(() => null)))
      ents.forEach((e, i) => { if (sts[i] && !sts[i].isDirectory()) byName.set(e.name, sts[i]) })
      for (const [i, e] of ents.entries()) {
        const st = sts[i]
        if (!st) continue
        const abs = path.join(dir, e.name)
        // (A disk image can be a folder: a .pkg or a .sparsebundle's kin.)
        if (IMAGE.test(e.name) && now - st.mtimeMs > OLD_DAYS * DAY) { images.push({ abs, st }); continue }
        if (st.isDirectory()) { if (depth < 2 && !/\.(app|photoslibrary)$/i.test(e.name)) await look(abs, depth + 1); continue }
        const orig = originalOf(e.name)
        const twin = orig && orig !== e.name && byName.get(orig)
        if (twin && st.size > 0 && twin.size === st.size) copies.push({ abs, st, of: orig })
      }
    }
    await look(dl, 0)
    const pathsOf = async (l) => (await Promise.all(l.map((x) => found(x.abs, o)))).filter(Boolean)
    const imgs = await pathsOf(images.filter((x) => !copies.some((y) => y.abs === x.abs)))
    if (imgs.length) push({ id: 'disk-images', kind: 'disk-images', name: 'Old disk images in Downloads', sub: `Older than ${OLD_DAYS} days · look first`, n: imgs.length, regrows: false, tick: false, size: sum(imgs), paths: imgs })
    const dups = await pathsOf(copies)
    if (dups.length) push({ id: 'duplicates', kind: 'duplicates', name: 'Second copies of downloads', sub: 'The same name and size as a file beside them · look first', n: dups.length, regrows: false, tick: false, size: sum(dups), paths: dups })
  }

  // Apps not opened in six months, each with what it left in your Library.
  if (isMac()) {
    say('apps')
    const apps = []
    for (const dir of appDirs()) {
      const ents = await kids(dir)
      if (Array.isArray(ents)) for (const e of ents) if (e.isDirectory() && /\.app$/i.test(e.name) && !/^Bridge AI\b/i.test(e.name)) apps.push(path.join(dir, e.name))
    }
    const spot = apps.length ? await spotlight(apps, c.signal) : []
    // (Spotlight keeping no dates at all: it isn't indexing, so nothing can be said of any app.)
    if (apps.length && !spot.some((s) => s?.used || s?.added)) skipped.push({ id: 'apps', why: 'spotlight' })
    else {
      for (const [i, app] of apps.entries()) {
        const s = spot[i] || {}
        if (s.id === 'dev.bridge-ai.app' || /^com\.apple\.(Safari|systempreferences|finder)$/i.test(s.id || '')) continue
        const last = s.used || null
        if (last ? now - last <= UNUSED_DAYS * DAY : !s.added || now - s.added <= UNUSED_DAYS * DAY) continue
        const self = await found(app, o)
        if (!self) continue
        const name = path.basename(app, '.app')
        const left = []
        for (const [d, f] of LEFTOVERS) {
          // (Apple's own keep theirs in Containers; and never one of the folders macOS asks about.)
          if (f.startsWith('B') && (!s.id || /^com\.apple\./i.test(s.id))) continue
          const leaf = f.startsWith('B') ? `${s.id}${f.slice(1)}` : name
          if (!leaf || /[\\/]/.test(leaf) || leaf.length < 3) continue
          if (ASKED_FIRST.has(`${d}/${leaf}`.toLowerCase())) continue
          const p = await found(path.join(LIB(), d, leaf), o)
          if (p && !left.some((x) => x.p === p.p)) left.push(p)
        }
        push({ id: `app:${name}`, kind: 'apps', name, last, regrows: false, tick: false, size: self.size + sum(left), left: left.length, paths: [self, ...left] })
      }
    }
  }

  // Comes back by itself first, then the rest; the biggest first in each; apps last.
  const order = (x) => (x.regrows ? 0 : x.kind === 'apps' ? 2 : 1)
  items.sort((a, b) => order(a) - order(b) || b.size - a.size)
  const can = items.filter((x) => !x.advice)
  const result = {
    at: new Date().toISOString(), items: items.map(({ paths, ...x }) => ({ ...x, paths: paths.map(({ newest, ...p }) => ({ ...p, at: new Date(newest).toISOString() })) })),
    skipped, total: can.reduce((n, x) => n + x.size, 0), regrows: can.filter((x) => x.regrows).reduce((n, x) => n + x.size, 0),
  }
  c.progress(1)
  c.data(result)
  c.text(said(result))
  keep('space-recs', result)
}
// In a line, for Chief of Staff (`bridge tool run space-recs`).
export function said(r) {
  if (!r.items.length) return 'Nothing to suggest: no big caches, build files, old downloads or unused apps were found.'
  const list = r.items.slice(0, 8).map((x) => `${x.kind === 'apps' ? `${x.name} (an app not opened in 6 months)` : x.name} ${fmtBytes(x.size)}`).join(', ')
  return `${fmtBytes(r.total)} can go, ${fmtBytes(r.regrows)} of it comes back by itself: ${list}. Nothing goes until you tick it and say OK in What's Using Space's Recommendations.`
}

// ---------- To the Trash ----------
// Whether abs is a path of this kind, where it was found: an item of DerivedData, a simulator, a
// backup, one of the caches as it is, in Downloads, an app in an Applications folder or what it left
// in Library. Checked against where each is now (the real folders), so nothing else can be named.
async function allowed(kind, abs) {
  const real = async (p) => fsp.realpath(p).catch(() => null)
  const parent = await real(path.dirname(abs))
  if (!parent) return false
  const at = path.join(parent, path.basename(abs))
  const childOf = async (dir) => { const d = await real(dir); return !!d && parent === d }
  const oneOf = async (list) => (await Promise.all(list.map(real))).some((r) => r && r === at)
  if (kind === 'xcode') return childOf(DERIVED())
  if (kind === 'simulators') return childOf(SIMS())
  if (kind === 'iphone') return childOf(BACKUPS())
  if (CACHES[kind]) return oneOf(CACHES[kind].where())
  if (kind === 'disk-images' || kind === 'duplicates') { const d = await real(downloads()); return !!d && at !== d && under(at, d) }
  if (kind === 'apps') {
    if (/\.app$/i.test(at)) return (await Promise.all(appDirs().map(childOf))).some(Boolean)
    return (await Promise.all(LEFTOVER_DIRS().map(childOf))).some(Boolean)
  }
  return false
}
const forbidden = (abs) => (deps.keptOut?.() || []).some((k) => under(abs, k) || under(k, abs))

// Moves what was ticked and shown to the Trash: { at, items: [{ id, paths }] } as the person saw
// them, here (at the computer) or not. Each path must be one this look found for that item, still
// there as the same file, and of its kind (allowed); anything else is refused, said, and left. What
// went comes off the kept look, and what came back is kept for Home (freed).
let moving = null
export async function trash({ at, items, here = true } = {}) {
  if (moving) throw why('Moving to the Trash already: one at a time.', 'Wait for it to finish.')
  const look = keptOf('space-recs')[0]
  if (!look || look.at !== at) throw why('These recommendations have changed since you looked.', 'Look again, and pick them again.')
  if (!Array.isArray(items) || !items.length) throw why('Nothing was picked to move to the Trash.', null)
  if (isMac() && !here && !process.env.BRIDGE_TRASH && !fs.existsSync('/usr/bin/trash')) throw why('On this Mac, Finder moves things to the Trash, and macOS asks about that at the computer first.', 'Move them to the Trash from Bridge AI on the computer itself.')
  moving = (async () => {
    const moved = [], failed = []
    for (const want of items.slice(0, 200)) {
      const item = look.items.find((x) => x.id === want?.id)
      const asked = Array.isArray(want?.paths) ? want.paths.map(String) : []
      if (!item || item.advice) { failed.push({ path: String(want?.id || ''), why: 'It isn\'t one of these recommendations.' }); continue }
      for (const p of asked.slice(0, 2000)) {
        const kept = item.paths.find((x) => x.p === p)
        if (!kept) { failed.push({ path: p, why: 'It isn\'t one this look found.' }); continue }
        const abs = path.resolve(untilde(p))
        try {
          if (forbidden(abs)) throw new Error('Bridge AI keeps out of that folder.')
          deps.notFromAfar?.(abs, { here })
          if (!(await allowed(item.kind, abs))) throw new Error('It isn\'t where this look found it any more.')
          const st = await fsp.lstat(abs, { bigint: true }).catch(() => null)
          if (!st) throw new Error('It isn\'t there any more.')
          if (st.isSymbolicLink() || `${st.dev}:${st.ino}` !== kept.id) throw new Error('Another file is there now: look again.')
          await deps.trash(abs)
          // (Gone from where it was, or it didn't move.)
          if (await fsp.lstat(abs).then(() => true, () => false)) throw new Error('The Trash didn\'t take it.')
          moved.push({ id: item.id, p, size: kept.size })
        } catch (e) {
          failed.push({ path: p, why: plain(e, item) })
        }
      }
    }
    // The look, without what went.
    const gone = new Set(moved.map((m) => `${m.id}\n${m.p}`))
    const left = look.items.map((x) => { const paths = x.paths.filter((p) => !gone.has(`${x.id}\n${p.p}`)); return paths.length === x.paths.length ? x : { ...x, paths, size: paths.reduce((n, p) => n + p.size, 0), n: x.n != null ? paths.length : undefined } }).filter((x) => x.advice || x.paths.length)
    const can = left.filter((x) => !x.advice)
    keep('space-recs', { ...look, items: left, total: can.reduce((n, x) => n + x.size, 0), regrows: can.filter((x) => x.regrows).reduce((n, x) => n + x.size, 0) })
    const bytes = moved.reduce((n, m) => n + m.size, 0)
    if (moved.length) keep('space-freed', { at: new Date().toISOString(), bytes, n: moved.length, from: here ? 'computer' : 'phone' })
    return { moved: moved.map(({ p, size }) => ({ path: p, size })), failed, bytes }
  })()
  try { return await moving } finally { moving = null }
}
// Why one couldn't go, in a few plain words.
function plain(e, item) {
  const m = String(e?.message || e || '').split('\n')[0]
  if (/not permitted|EPERM|EACCES|permission|denied/i.test(m) && item.kind === 'apps') return 'macOS didn\'t let Bridge AI move it: drag it to the Trash in Finder, or allow Bridge AI in System Settings › Privacy & Security › App Management.'
  if (/not permitted|EPERM|EACCES|permission|denied/i.test(m)) return 'macOS didn\'t let Bridge AI move it.'
  if (/automation|apple events/i.test(m)) return 'macOS didn\'t let Bridge AI ask Finder to move it to the Trash.'
  return m.replace(/(\/[^\s:]+)+/g, (x) => path.basename(x)).slice(0, 160) || 'It couldn\'t be moved.'
}

// What came back, for Home: what went to the Trash in the last 30 days, and when last.
export function freed() {
  const list = keptOf('space-freed').filter((x) => Date.now() - Date.parse(x.at) < 30 * DAY)
  return list.length ? { bytes: list.reduce((n, x) => n + x.bytes, 0), n: list.reduce((n, x) => n + x.n, 0), at: list[0].at } : null
}
