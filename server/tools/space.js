// What's Using Space's Recommendations (src/tools.js space-recs, a part of What's Using Space's
// screen): what can go from this computer, how much each gives back, and whether it comes back by
// itself (a cache refills, a build is made again). It only reads names, sizes and dates, never what
// a file says, in a fixed list of places: Xcode's build files, unused simulators and the iPhone
// symbols it copies, older iPhone backups, npm's, pnpm's, Yarn's, pip's, Cargo's and Homebrew's
// caches, what Docker says it could free, disk images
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
// said OK, in this computer's own window or on your phone, which names the computer (personOf). Only
// a path this look found, of the kind it found, still the very file it found and unchanged since, is
// moved, and only once it's been moved aside in its own folder and checked again (trash below).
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
// A look older than this isn't acted on: what it found may have changed, or another file taken its
// place (a file's number can be used again).
const LOOK_MS = 6 * 3600e3

// ---------- Who may move ----------
// A person's own ask: one of this computer's app windows, but not while an agent has the screen with
// nobody at it lately (@screen: it could press OK), or a phone of yours paired here and let in, the
// relay proving it. window(req), held(), phone(req) -> its device: index.js's. { as, name } or null.
export const personOf = ({ window, held, phone }) => (req) => {
  if (window(req)) return held() ? null : { as: 'window', name: null }
  const d = phone(req)
  return d ? { as: 'phone', name: String(d.name || 'Your phone').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g, '').slice(0, 60) } : null
}

// What the server gives it (index.js): the folders macOS asks about (guardOf, mayLook, noteAsked,
// notFromAfar), the cloud drives (cloudOf), the folders Bridge AI keeps out of (keptOut), Downloads,
// whether it has Full Disk Access (fullDisk), and how a path goes to the Trash (trash). A test gives
// its own, and its home.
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
// Where a path really is, its links followed one at a time from the top, never looking inside a
// folder macOS asks about first (Desktop, Documents, Downloads, a removable or network drive) that
// Bridge AI hasn't been let into: { asks: that folder } instead, so a folder of these linked there
// (a developer's Library/Developer on an external drive) raises no question; nor a cloud drive's
// ({ cloud }). { real } otherwise, the path as it would be (there or not).
export async function whereIs(p) {
  if (process.platform === 'win32') return { real: path.resolve(p) }
  let parts = path.resolve(p).split(path.sep).filter(Boolean)
  let at = path.sep
  for (let hops = 0; parts.length;) {
    const next = path.join(at, parts.shift())
    if (deps.guardOf?.(next) && !deps.mayLook?.(next)) return { asks: next }
    // (A cloud drive's files may be stand-ins, fetched when read: never looked in.)
    if (deps.cloudOf?.(next)) return { cloud: next }
    const st = await fsp.lstat(next).catch(() => null)
    if (!st) return { real: path.join(next, ...parts) }
    if (st.isSymbolicLink()) {
      if (++hops > 40) return { real: null }
      const to = await fsp.readlink(next).catch(() => null)
      if (to == null) return { real: null }
      parts = [...path.resolve(at, to).split(path.sep).filter(Boolean), ...parts]
      at = path.sep
      continue
    }
    at = next
  }
  return { real: at }
}
// The real folder to look in, or null (and said, when it's linked to one macOS would ask about, or
// it's in a cloud drive).
async function root(dir, skipped) {
  const w = await whereIs(dir)
  const why = w.asks ? 'asks' : w.cloud ? 'cloud' : null
  if (why) { if (!skipped.some((x) => x.id === 'linked' && x.p === tilde(dir))) skipped.push({ id: 'linked', why, p: tilde(dir) }); return null }
  return w.real
}
// (Never a folder of its own, set aside as something went to the Trash: settle's to deal with.)
const kids = async (dir) => { try { return (await fsp.readdir(dir, { withFileTypes: true })).filter((e) => !e.isSymbolicLink() && !e.name.startsWith('.bridge-moving-')) } catch (e) { return e.code === 'EPERM' || e.code === 'EACCES' ? 'denied' : [] } }

// ---------- What it looks at ----------
// Each kind: where it looks (each is checked again before anything goes: allowed below), whether it
// comes back by itself, and whether it's ticked to start with. The caches are each their own, so
// each is seen; Docker's is said, not moved (Docker frees its own).
const CACHES = {
  npm: { name: 'npm\'s cache', sub: 'Downloaded again when a project needs it', where: () => [isWin() ? path.join(local(), 'npm-cache', '_cacache') : path.join(HOME(), '.npm', '_cacache')] },
  pnpm: { name: 'pnpm\'s store', sub: 'Downloaded again when a project needs it', where: () => (isMac() ? [path.join(LIB(), 'pnpm', 'store'), path.join(LIB(), 'Caches', 'pnpm')] : isWin() ? [path.join(local(), 'pnpm', 'store'), path.join(local(), 'pnpm-cache')] : [path.join(HOME(), '.local', 'share', 'pnpm', 'store'), path.join(HOME(), '.cache', 'pnpm')]) },
  cargo: { name: 'Cargo\'s cache', sub: 'Crates downloaded again on the next build', where: () => [path.join(HOME(), '.cargo', 'registry', 'cache'), path.join(HOME(), '.cargo', 'registry', 'src'), path.join(HOME(), '.cargo', 'git', 'checkouts')] },
  homebrew: { name: 'Homebrew\'s downloads', sub: 'Downloaded again when something is installed', where: () => (isMac() ? [path.join(LIB(), 'Caches', 'Homebrew')] : isWin() ? [] : [path.join(HOME(), '.cache', 'Homebrew')]) },
  // (Yarn 1's: a project's node_modules are copies. Not Yarn 2 and later's ~/.yarn/berry/cache: a
  // Plug'n'Play project runs from it, and wouldn't until installed again.)
  yarn: { name: 'Yarn\'s cache', sub: 'Downloaded again when a project needs it', where: () => [isMac() ? path.join(LIB(), 'Caches', 'Yarn') : isWin() ? path.join(local(), 'Yarn', 'Cache') : path.join(HOME(), '.cache', 'yarn')] },
  pip: { name: 'pip\'s cache', sub: 'Downloaded again when a package is installed', where: () => [isMac() ? path.join(LIB(), 'Caches', 'pip') : isWin() ? path.join(local(), 'pip', 'Cache') : path.join(HOME(), '.cache', 'pip')] },
  // The symbols Xcode copies from each iPhone and iPad you've run an app on, copied again when it's
  // next connected.
  devicesupport: { name: 'Xcode\'s iPhone symbols', sub: 'Copied again from your iPhone when you next connect it', where: () => (isMac() ? [path.join(LIB(), 'Developer', 'Xcode', 'iOS DeviceSupport')] : []) },
}
const DERIVED = () => path.join(LIB(), 'Developer', 'Xcode', 'DerivedData')
const SIMS = () => path.join(LIB(), 'Developer', 'CoreSimulator', 'Devices')
const BACKUPS = () => path.join(LIB(), 'Application Support', 'MobileSync', 'Backup')
// Where an app leaves its files in your Library, named by its bundle id and nothing else (a folder by
// an app's name can be another's: Firefox's holds Firefox Developer Edition's profiles). Never
// Containers or Group Containers: macOS asks before an app looks in another's.
const LEFTOVERS = [['Application Support', ''], ['Caches', ''], ['Preferences', '.plist'], ['Saved Application State', '.savedState'], ['HTTPStorages', ''], ['HTTPStorages', '.binarycookies'], ['WebKit', ''], ['Logs', '']]
// Folders in Library macOS asks about first (machine.js PRIVATE's, in the folders above): never looked in.
const ASKED_FIRST = new Set(['application support/addressbook', 'application support/callhistorydb', 'application support/com.apple.tcc', 'application support/mobilesync', 'application support/knowledge', 'application support/fileprovider'])
const LEFTOVER_DIRS = () => [...new Set(LEFTOVERS.map(([d]) => path.join(LIB(), d)))]
// A bundle id whose files can be told apart: reverse-DNS (letters, digits and dashes, in parts with
// dots between), not Apple's own (the system's, and Safari's web apps: com.apple.Safari.WebApp.…).
export const idOk = (id) => typeof id === 'string' && id.length <= 155 && /^[A-Za-z0-9][A-Za-z0-9-]*(\.[A-Za-z0-9][A-Za-z0-9-]*)+$/.test(id) && !/^com\.apple\./i.test(id)
// What an app with this id may leave in that Library folder: its names there, or none.
const leavesOf = (d, id) => (idOk(id) ? LEFTOVERS.filter(([x]) => x === d).map(([, ext]) => `${id}${ext}`).filter((leaf) => !ASKED_FIRST.has(`${d}/${leaf}`.toLowerCase())) : [])
const IMAGE = /\.(dmg|iso|img|pkg|mpkg|xip|msi)$/i
// A second copy of a download, as a browser or Finder names one: "Report (1).pdf", "Report 2.pdf",
// "Report copy.pdf". Told by its name and size only (what's in it is never read), so only from 1 MB
// up (two files that size are the same size by chance hardly ever) and never a key, a certificate or
// a profile (two of those can be the same size and say different things).
const COPY = /^(.+?)(?: \(\d{1,3}\)| \d{1,3}| copy(?: \d{1,3})?)(\.[^.\s]{1,8})?$/i
const DUP_LEAST = 1e6
const SECRETLIKE = /\.(key|pem|p12|pfx|crt|cer|der|csr|asc|gpg|pgp|sig|kdbx|keychain|ovpn|mobileprovision|provisionprofile|jks|keystore|env)$/i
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
const prog = (bin, args, { timeout = 30_000, signal, env = null } = {}) => new Promise((resolve) => {
  const js = /\.[cm]?js$/.test(bin)
  let p
  try { p = spawn(js ? process.execPath : bin, js ? [bin, ...args] : args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, ...(env ? { env } : {}) }) } catch { return resolve({ code: -1, out: '' }) }
  let out = ''
  const stop = () => { try { p.kill() } catch { /* gone */ } }
  const timer = setTimeout(stop, timeout)
  signal?.addEventListener('abort', stop, { once: true })
  p.stdout.on('data', (b) => { out += b; if (out.length > 8e6) stop() })
  p.stderr.on('data', () => {})
  p.on('error', () => { clearTimeout(timer); resolve({ code: -1, out: '' }) })
  p.on('close', (code) => { clearTimeout(timer); signal?.removeEventListener('abort', stop); resolve({ code, out }) })
})
// Every app Spotlight knows with this bundle id, anywhere (an in-use copy in a subfolder, or on another
// disk): mdfind's paths. BRIDGE_MDFIND (tests): a stand-in, or "none".
const mdfindBin = async () => (process.env.BRIDGE_MDFIND === 'none' ? null : process.env.BRIDGE_MDFIND || (await there('/usr/bin/mdfind') ? '/usr/bin/mdfind' : null))
async function withId(id, signal) {
  const bin = await mdfindBin()
  if (!bin || !idOk(id)) return []
  return (await prog(bin, [`kMDItemCFBundleIdentifier == "${id}"`], { timeout: 15_000, signal })).out.split('\n').map((l) => l.trim()).filter((l) => l && !/\/\.Trash(es)?\//.test(l))
}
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
// Only Docker Desktop's own (inside its app, which macOS guards) or the system's: never one in a folder
// any program of yours could put another in, run with what Bridge AI may read.
const dockerBin = async () => {
  const own = process.env.BRIDGE_DOCKER
  if (own) return own === 'none' ? null : own
  for (const p of ['/Applications/Docker.app/Contents/Resources/bin/docker', '/usr/bin/docker']) if (await there(p)) return p
  return null
}
// Run with nothing of yours: the system's PATH, an empty settings folder (no contexts that run other
// programs, no plugins, no credentials), and its own socket named.
async function dockerEnv() {
  const own = path.join(HOME(), '.docker', 'run', 'docker.sock')
  const host = process.env.BRIDGE_DOCKER ? process.env.DOCKER_HOST || `unix://${own}` : await there(own) ? `unix://${own}` : 'unix:///var/run/docker.sock'
  const config = await fsp.mkdtemp(path.join(os.tmpdir(), 'bridge-docker-'))
  return { env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: config, DOCKER_CONFIG: config, DOCKER_HOST: host, ...(process.env.BRIDGE_TEST_DOCKER ? { BRIDGE_TEST_DOCKER: process.env.BRIDGE_TEST_DOCKER, BRIDGE_TEST_DOCKER_ENV: process.env.BRIDGE_TEST_DOCKER_ENV || '' } : {}) }, done: () => fsp.rm(config, { recursive: true, force: true }).catch(() => {}) }
}
const UNIT = { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, kB: 1e3 }
export const dockerBytes = (s) => { const m = /([\d.]+)\s*([kKMGT]?B)\b/.exec(String(s || '')); return m ? Math.round(Number(m[1]) * (UNIT[m[2]] || UNIT[m[2].toUpperCase()] || 1)) : 0 }
export function parseDockerDf(text) {
  const rows = String(text || '').split('\n').map((l) => { try { return JSON.parse(l) } catch { return null } }).filter((r) => r && r.Type)
  if (!rows.length) return null
  return { reclaim: rows.reduce((n, r) => n + dockerBytes(r.Reclaimable), 0), size: rows.reduce((n, r) => n + dockerBytes(r.Size), 0) }
}

// Not opened in six months (or, never opened, added that long ago), by Spotlight's dates.
const unused = (s, now) => (s.used ? now - s.used > UNUSED_DAYS * DAY : !!s.added && now - s.added > UNUSED_DAYS * DAY)
// Every program running now, by its path (yours and the system's: ps).
const runningNow = async (signal) => (await prog(process.env.BRIDGE_PS || '/bin/ps', ['-axo', 'comm='], { timeout: 10_000, signal })).out.split('\n').map((l) => l.trim()).filter(Boolean)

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
    const derived = (await root(DERIVED(), skipped)) && await kids(DERIVED())
    if (Array.isArray(derived)) {
      const paths = (await Promise.all(derived.filter((e) => e.isDirectory()).map((e) => found(path.join(DERIVED(), e.name), o)))).filter(Boolean)
      if (paths.length) push({ id: 'xcode', kind: 'xcode', name: 'Xcode\'s build files', sub: 'Made again on the next build', regrows: true, tick: true, size: sum(paths), paths })
    }
    // Simulators nothing has changed in for six months (by their files' own dates).
    say('simulators')
    const sims = (await root(SIMS(), skipped)) && await kids(SIMS())
    if (Array.isArray(sims)) {
      const all = (await Promise.all(sims.filter((e) => e.isDirectory() && /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i.test(e.name)).map((e) => found(path.join(SIMS(), e.name), o)))).filter(Boolean)
      const paths = all.filter((p) => now - p.newest > UNUSED_DAYS * DAY)
      if (paths.length) push({ id: 'simulators', kind: 'simulators', name: 'Simulators not used in 6 months', sub: paths.length === 1 ? 'One simulator · Xcode makes a new one when you need it' : `${paths.length} simulators · Xcode makes new ones when you need them`, n: paths.length, regrows: true, tick: true, size: sum(paths), paths })
    }
  }

  // The caches: each comes back as it's needed.
  say('caches')
  for (const [id, k] of Object.entries(CACHES)) {
    const paths = (await Promise.all(k.where().map(async (p) => (await root(p, skipped)) && found(p, o)))).filter((p) => p && p.size > 0)
    if (paths.length) push({ id, kind: id, name: k.name, sub: k.sub, regrows: true, tick: true, size: sum(paths), paths })
  }

  // Docker: what it says it could free, said with how (it isn't moved: Docker frees its own).
  say('docker')
  const docker = await dockerBin()
  if (docker) {
    const de = await dockerEnv()
    const r = await prog(docker, ['system', 'df', '--format', '{{json .}}'], { timeout: 15_000, signal: c.signal, env: de.env }).finally(de.done)
    const df = r.code === 0 ? parseDockerDf(r.out) : null
    if (df && df.reclaim >= least()) push({ id: 'docker', kind: 'docker', name: 'Docker\'s images and build cache', sub: 'Docker frees these itself', advice: 'docker system prune', regrows: false, tick: false, size: df.reclaim, paths: [] })
    else if (!df) skipped.push({ id: 'docker', why: 'off' })
  }

  // Older iPhone and iPad backups: only with Full Disk Access (macOS keeps them from apps without).
  if (isMac()) {
    say('iphone')
    const fda = await deps.fullDisk?.().catch(() => false) ?? true
    const backups = !fda ? 'denied' : (await root(BACKUPS(), skipped)) ? await kids(BACKUPS()) : []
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
  if (guarded && may && c.opts?.downloads && c.here) deps.noteAsked?.(dl)
  if (!may) skipped.push({ id: 'downloads', why: 'asks' })
  else if ((await root(dl, skipped)) && await there(dl)) {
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
        // (A disk image can be a folder, a .pkg's kind: dated by what's in it, below.)
        if (IMAGE.test(e.name)) { images.push({ abs, st }); continue }
        if (st.isDirectory()) { if (depth < 2 && !/\.(app|photoslibrary)$/i.test(e.name)) await look(abs, depth + 1); continue }
        const orig = originalOf(e.name)
        const twin = orig && orig !== e.name && byName.get(orig)
        // (The copy made after the original, where the disk keeps when each was made.)
        if (twin && st.size >= DUP_LEAST && twin.size === st.size && !SECRETLIKE.test(e.name) && !(st.birthtimeMs && twin.birthtimeMs && st.birthtimeMs < twin.birthtimeMs)) copies.push({ abs, st, of: orig })
      }
    }
    await look(dl, 0)
    const pathsOf = async (l) => (await Promise.all(l.map((x) => found(x.abs, o)))).filter(Boolean)
    const imgs = (await pathsOf(images.filter((x) => !copies.some((y) => y.abs === x.abs)))).filter((p) => now - p.newest > OLD_DAYS * DAY)
    if (imgs.length) push({ id: 'disk-images', kind: 'disk-images', name: 'Old disk images in Downloads', sub: `Older than ${OLD_DAYS} days · look first`, n: imgs.length, regrows: false, tick: false, size: sum(imgs), paths: imgs })
    // (What it's a copy of, and its exact size, for the move to check again.)
    const dups = (await Promise.all(copies.map(async (x) => { const p = await found(x.abs, o); return p && { ...p, of: x.of, bytes: x.st.size } }))).filter(Boolean)
    if (dups.length) push({ id: 'duplicates', kind: 'duplicates', name: 'Second copies of downloads', sub: 'The same name and size as a file beside them · look first', n: dups.length, regrows: false, tick: false, size: sum(dups), paths: dups })
  }

  // Apps not opened in six months, each with what it left in your Library.
  if (isMac()) {
    say('apps')
    // Each app directly in an Applications folder (what may be suggested), and those a folder down
    // (Utilities, a vendor's folder), whose bundle ids count as in use too.
    const apps = [], deeper = []
    for (const dir of appDirs()) {
      const ents = (await root(dir, skipped)) ? await kids(dir) : []
      if (!Array.isArray(ents)) continue
      for (const e of ents) {
        if (!e.isDirectory()) continue
        if (/\.app$/i.test(e.name)) { if (!/^Bridge AI\b/i.test(e.name)) apps.push(path.join(dir, e.name)); continue }
        const inner = await kids(path.join(dir, e.name))
        if (Array.isArray(inner)) for (const x of inner) if (x.isDirectory() && /\.app$/i.test(x.name)) deeper.push(path.join(dir, e.name, x.name))
      }
    }
    const spot = apps.length ? await spotlight([...apps, ...deeper], c.signal) : []
    // (Spotlight keeping no dates at all: it isn't indexing, so nothing can be said of any app.)
    if (apps.length && !spot.slice(0, apps.length).some((s) => s?.used || s?.added)) skipped.push({ id: 'apps', why: 'spotlight' })
    else if (apps.length) {
      // Running now (a menu bar app, a login item: Spotlight may never say it was opened): never.
      const running = await runningNow(c.signal)
      const pick = apps.map((app, i) => ({ app, s: spot[i] || {}, name: path.basename(app, '.app') }))
        .filter(({ app, s }) => s.id !== 'dev.bridge-ai.app' && !/^com\.apple\.(Safari|systempreferences|finder)$/i.test(s.id || '') && unused(s, now) && !running.some((r) => under(r, app)))
      // A bundle id another app has too (another copy, in use or not, here, a folder down, or anywhere
      // Spotlight knows) leaves nothing counted as this one's.
      const ids = new Map()
      for (const s of spot) if (s?.id) ids.set(s.id, (ids.get(s.id) || 0) + 1)
      const leftDirs = []
      for (const d of [...new Set(LEFTOVERS.map(([x]) => x))]) if (await root(path.join(LIB(), d), skipped)) leftDirs.push(d)
      for (const { app, s, name } of pick) {
        const self = await found(app, o)
        if (!self) continue
        const left = []
        const shared = ids.get(s.id) > 1 || (await withId(s.id, c.signal)).some((x) => x !== app)
        if (!shared) {
          for (const d of leftDirs) {
            for (const leaf of leavesOf(d, s.id)) {
              const p = await found(path.join(LIB(), d, leaf), o)
              if (p && !left.some((x) => x.p === p.p)) left.push(p)
            }
          }
        }
        push({ id: `app:${tilde(app)}`, kind: 'apps', name, bid: idOk(s.id) ? s.id : null, last: s.used || null, regrows: false, tick: false, size: self.size + sum(left), left: left.length, paths: [self, ...left] })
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
// In a line, for Chief of Staff (`bridge tool run space-recs`): how much and how many, never what
// (an app's name, a file's, goes no further than this computer's own screens).
export function said(r) {
  if (!r.items.length) return 'Nothing to suggest: no big caches, build files, old downloads or unused apps were found.'
  const can = r.items.filter((x) => !x.advice)
  const apps = can.filter((x) => x.kind === 'apps').length
  return `${fmtBytes(r.total)} can go, in ${can.length} recommendation${can.length === 1 ? '' : 's'}${apps ? ` (${apps} of them apps not opened in 6 months)` : ''}, ${fmtBytes(r.regrows)} of it coming back by itself. Nothing goes until you tick it and say OK in What's Using Space's Recommendations, on this computer or your phone.`
}

// ---------- To the Trash ----------
// Whether abs is a path of this kind, where it was found: an item of DerivedData, a simulator, a
// backup, one of the caches as it is, in Downloads, an app in an Applications folder or what it left
// in Library. Checked against where each is now (the real folders), so nothing else can be named.
// Settles with the path as it really is (to move), or null. item: the row it's in (an app's own
// bundle id, for what it left: only a name made from it, as the look made them).
async function allowed(item, abs) {
  const kind = item.kind
  const real = async (p) => { const w = await whereIs(p); return w.real && await there(w.real) ? w.real : null }
  const parent = await real(path.dirname(abs))
  if (!parent) return null
  const at = path.join(parent, path.basename(abs))
  const childOf = async (dir) => { const d = await real(dir); return !!d && parent === d }
  const oneOf = async (list) => (await Promise.all(list.map(real))).some((r) => r && r === at)
  const leftover = async () => {
    for (const d of [...new Set(LEFTOVERS.map(([x]) => x))]) if (await childOf(path.join(LIB(), d)) && leavesOf(d, item.bid).includes(path.basename(at))) return true
    return false
  }
  const ok = kind === 'xcode' ? await childOf(DERIVED())
    : kind === 'simulators' ? await childOf(SIMS())
      : kind === 'iphone' ? await childOf(BACKUPS())
        : CACHES[kind] ? await oneOf(CACHES[kind].where())
          : kind === 'disk-images' || kind === 'duplicates' ? await (async () => { const d = await real(downloads()); return !!d && at !== d && under(at, d) })()
            // An app directly in an Applications folder, or what it left directly in one of Library's.
            : kind === 'apps' ? ((/\.app$/i.test(at) && (await Promise.all(appDirs().map(childOf))).some(Boolean)) || await leftover())
              : false
  return ok ? at : null
}
const forbidden = (abs) => (deps.keptOut?.() || []).some((k) => under(abs, k) || under(k, abs))
// What a row can't be moved for now, though it's where the look found it: an app opened since, or
// running; something that isn't to come back by itself changed since (a backup made again, a
// simulator used, a download touched); a second copy whose original isn't beside it at its size.
async function stillSo(item, real, kept, running) {
  // (The app itself is its row's first path; what it left comes after, whatever it's called.)
  if (item.kind === 'apps' && kept.p === item.paths[0]?.p) {
    if (running.some((r) => under(r, real))) return 'It\'s open now: quit it first, then look again.'
    const s = (await spotlight([real]))[0] || {}
    if (!unused(s, Date.now())) return 'It\'s been opened since the look.'
  }
  if (!item.regrows || item.kind === 'simulators') {
    const m = await sizeOf(real)
    if (!m) return 'It isn\'t there any more.'
    if (m.newest > Date.parse(kept.at) + 2000) return item.kind === 'simulators' ? 'It\'s been used since the look.' : 'It\'s changed since the look: look again.'
  }
  if (item.kind === 'duplicates') {
    const twin = await fsp.lstat(path.join(path.dirname(real), String(kept.of || ''))).catch(() => null)
    const self = await fsp.lstat(real).catch(() => null)
    if (!kept.of || !twin || twin.isSymbolicLink() || !self || twin.size !== self.size || self.size !== kept.bytes) return 'The file it\'s a copy of isn\'t beside it at the same size any more.'
  }
  return null
}
// Moved aside first, into a folder of its own made just now in the folder it was checked in, and
// checked again there (the same file, and that folder still where it was checked: nothing swapped
// for a link meanwhile), so what goes to the Trash is what was checked. This makes the time for a
// swap shorter, not none: the Trash program looks the path up again (a move by the folder's handle
// would close it). Settles with { at, dir, parentId }; put back and thrown when it isn't so. Each
// folder it's set aside in is written down first (space-moving), so one a stopped server left is put
// back when it starts again (settle). (In a folder only the system may change, /Applications, it
// goes from where it is: nothing else can swap it.)
// (A reason of ours, with its paths as they are: plain() leaves it whole.)
const told = (m) => Object.assign(new Error(m), { ours: true })
const movingNow = () => keptOf('space-moving')[0]?.list || []
const setMoving = (list) => keep('space-moving', { list })
async function stage(real, id) {
  const parent = path.dirname(real)
  const pst = await fsp.lstat(parent, { bigint: true }).catch(() => null)
  if (!pst || pst.isSymbolicLink()) throw new Error('It isn\'t where this look found it any more.')
  const parentId = `${pst.dev}:${pst.ino}`
  let dir
  try { dir = await fsp.mkdtemp(path.join(parent, '.bridge-moving-')) } catch (e) {
    if (pst.uid === 0n && !(Number(pst.mode) & 0o002)) return { at: real, dir: null, parentId }
    throw e
  }
  const at = path.join(dir, path.basename(real))
  setMoving([...movingNow(), { dir, name: path.basename(real), real, parentId, since: new Date().toISOString() }])
  try { await fsp.rename(real, at) } catch (e) { await fsp.rmdir(dir).catch(() => {}); done(dir); throw e }
  const w = await whereIs(at)
  const st = await fsp.lstat(at, { bigint: true }).catch(() => null)
  if (w.real !== at || !st || st.isSymbolicLink() || `${st.dev}:${st.ino}` !== id) {
    const r = await settleOne({ dir, name: path.basename(real), real, parentId })
    throw r.back ? new Error('It moved while it was being checked: look again.') : told(`It moved while it was being checked, so it wasn't moved to the Trash: it's ${r.where}.`)
  }
  return { at, dir, parentId }
}
const done = (dir) => setMoving(movingNow().filter((x) => x.dir !== dir))

// Back where it was, never over anything there now (a download that came meanwhile, the folder Xcode
// made again): a file by a second name made only where the name is free (link, then the first let
// go), a folder by a rename only onto nothing; and only into the very folder it was checked in. When
// it can't go back, it's kept beside it, where it can be seen, under a name of its own ("App (set
// aside by Bridge AI)"), and said where; when even that can't be (the folder it was in swapped
// away), where it was set aside. Never left unsaid.
async function noClobber(from, to) {
  if (await there(to)) return false
  const st = await fsp.lstat(from).catch(() => null)
  if (!st) return false
  try {
    if (st.isDirectory()) await fsp.rename(from, to)
    else { await fsp.link(from, to); await fsp.unlink(from) }
    return true
  } catch { return false }
}
const asideName = (name, n) => { const ext = /^[^.].*(\.[^.\s]{1,8})$/.exec(name)?.[1] || ''; const stem = ext ? name.slice(0, -ext.length) : name; return `${stem} (set aside by Bridge AI${n > 1 ? ` ${n}` : ''})${ext}` }
async function settleOne({ dir, name, real, parentId }) {
  const at = path.join(dir, name)
  const parent = path.dirname(real)
  const pst = await fsp.lstat(parent, { bigint: true }).catch(() => null)
  const same = pst && !pst.isSymbolicLink() && `${pst.dev}:${pst.ino}` === parentId
  let r
  if (!(await there(at))) r = { lost: true, where: `in a folder named ${path.basename(dir)} that was in ${tilde(parent)}, which was moved meanwhile` }
  else if (same && await noClobber(at, real)) r = { back: true }
  else if (same) {
    for (let n = 1; n < 20 && !r; n++) { const to = path.join(parent, asideName(name, n)); if (await noClobber(at, to)) r = { where: `kept at ${tilde(to)}`, p: tilde(to) } }
    r ||= { where: `kept at ${tilde(at)}`, p: tilde(at) }
  } else r = { where: `kept in a folder named ${path.basename(dir)} that was in ${tilde(parent)}, which was moved meanwhile`, lost: true }
  if (r.back || r.p !== tilde(at)) await fsp.rmdir(dir).catch(() => {})
  if (!r.back) {
    noteAside({ p: r.p || null, from: tilde(real), where: r.where, at: new Date().toISOString() })
    console.warn('What\'s Using Space: an item couldn\'t go to the Trash or back where it was (Recommendations says where it\'s kept).')
  }
  done(dir)
  return r
}
// What couldn't go to the Trash or back, said on Recommendations until it's dealt with.
const noteAside = (x) => keep('space-aside', { list: [x, ...aside()].slice(0, 50) })
export const aside = () => (keptOf('space-aside')[0]?.list || []).filter((x) => Date.now() - Date.parse(x.at) < 30 * DAY)
// When the server starts: each item a stopped one left set aside, back where it was or said.
// (One in a folder macOS asks about that Bridge AI isn't let into yet waits for the next start.)
export async function settle() {
  for (const x of movingNow()) {
    if (deps.guardOf?.(x.dir) && !deps.mayLook?.(x.dir)) continue
    await settleOne(x).catch(() => {})
  }
}
// The folders from where it was set aside up to the home folder (or the disk's top), each by
// which folder it is: the same after the Trash took it, or something was swapped meanwhile.
async function chainOf(dir) {
  const out = []
  for (let d = dir; ; d = path.dirname(d)) {
    const st = await fsp.lstat(d, { bigint: true }).catch(() => null)
    out.push([d, st && !st.isSymbolicLink() ? `${st.dev}:${st.ino}` : null])
    if (d === HOME() || d === path.dirname(d)) break
  }
  return out
}
const sameChain = async (chain) => (await chainOf(chain[0][0])).every(([d, id], i) => chain[i] && chain[i][0] === d && chain[i][1] === id && id)
// Whether the Trash now holds the very file that was checked (where it can be read: the Trash of
// this disk, with Full Disk Access on a Mac): true, false, or null where it can't be told.
async function inTrash(id, name) {
  const dir = await Promise.resolve(deps.trashDir?.()).catch(() => null)
  if (!dir) return null
  let ents
  try { ents = await fsp.readdir(dir) } catch { return null }
  for (const e of ents.filter((n) => n === name || n.startsWith(name)).slice(0, 500)) {
    const st = await fsp.lstat(path.join(dir, e), { bigint: true }).catch(() => null)
    if (st && `${st.dev}:${st.ino}` === id) return true
  }
  return false
}

// Moves what was ticked and shown to the Trash: { at, items: [{ id, paths }] } as the person saw
// them, here (in this computer's window) or from a phone (by: { name, kind }). Each path must be one
// this look found for that item, still there as the same file, of its kind (allowed), unchanged since
// (stillSo), and the look not older than LOOK_MS; anything else is refused, said, and left. What went
// comes off the kept look, and what came back is kept for Home (freed), with the phone that did it.
let moving = null
export const isMoving = () => !!moving
export async function trash({ at, items, here = true, by = null } = {}) {
  if (moving) throw why('Moving to the Trash already: one at a time.', 'Wait for it to finish.')
  const look = keptOf('space-recs')[0]
  if (!look || look.at !== at) throw why('These recommendations have changed since you looked.', 'Look again, and pick them again.')
  if (Date.now() - Date.parse(look.at) > LOOK_MS) throw why('These recommendations are from over 6 hours ago.', 'Look again, and pick them again.')
  if (!Array.isArray(items) || !items.length) throw why('Nothing was picked to move to the Trash.', null)
  // (More than any look finds: refused whole, so nothing is left out unsaid.)
  if (items.length > 500 || items.some((x) => (Array.isArray(x?.paths) ? x.paths.length : 0) > 10_000)) throw why('That\'s more than one look finds.', 'Look again, and pick them again.')
  if (isMac() && !here && !process.env.BRIDGE_TRASH && !(await there('/usr/bin/trash'))) throw why('On this computer, Finder moves things to the Trash, and macOS asks about that at the computer first.', 'Move them to the Trash from Bridge AI on the computer itself.')
  moving = (async () => {
    const moved = [], failed = []
    const running = items.some((x) => String(x?.id || '').startsWith('app:')) ? await runningNow() : []
    for (const want of items) {
      const item = look.items.find((x) => x.id === want?.id)
      const asked = Array.isArray(want?.paths) ? want.paths.map(String) : []
      if (!item || item.advice) { failed.push({ path: String(want?.id || ''), why: 'It isn\'t one of these recommendations.' }); continue }
      // An app from another device: macOS may ask at the computer before one goes (App Management),
      // with nobody there to answer.
      if (item.kind === 'apps' && !here) { for (const p of asked) failed.push({ path: p, why: 'An app goes to the Trash from Bridge AI on the computer itself, where macOS may ask first.' }); continue }
      // (An app open now, or opened since: none of it goes, what it left included.)
      const self = item.kind === 'apps' && item.paths[0]
      if (self && asked.length) {
        const real = await allowed(item, path.resolve(untilde(self.p)))
        const no = real ? await stillSo(item, real, self, running) : null
        if (no) { for (const p of asked) failed.push({ path: p, why: no }); continue }
      }
      for (const p of asked) {
        const kept = item.paths.find((x) => x.p === p)
        if (!kept) { failed.push({ path: p, why: 'It isn\'t one this look found.' }); continue }
        const abs = path.resolve(untilde(p))
        try {
          if (forbidden(abs)) throw new Error('Bridge AI keeps out of that folder.')
          deps.notFromAfar?.(abs, { here })
          const real = await allowed(item, abs)
          if (!real || forbidden(real)) throw new Error('It isn\'t where this look found it any more.')
          const st = await fsp.lstat(real, { bigint: true }).catch(() => null)
          if (!st) throw new Error('It isn\'t there any more.')
          if (st.isSymbolicLink() || `${st.dev}:${st.ino}` !== kept.id) throw new Error('Another file is there now: look again.')
          const no = await stillSo(item, real, kept, running)
          if (no) throw new Error(no)
          const staged = await stage(real, kept.id)
          const chain = staged.dir ? await chainOf(staged.dir) : null
          try {
            await deps.trash(staged.at)
          } catch (e) {
            // (Not taken: back where it was, never over what's there now, or said where it is.)
            if (staged.dir) { const r = await settleOne({ dir: staged.dir, name: path.basename(real), real, parentId: staged.parentId }); if (!r.back) throw told(`${plain(e, item)} It's ${r.where}.`) }
            throw e
          }
          // Taken: the folders it went from the same ones, and (where it can be told) the Trash holding
          // the very file that was checked. Else said plainly: what went may not be this.
          const swapped = chain && !(await sameChain(chain))
          const held = swapped ? null : await inTrash(kept.id, path.basename(real))
          if (staged.dir && !swapped) await fsp.rmdir(staged.dir).catch(() => {})
          if (staged.dir) done(staged.dir)
          if (swapped || held === false) {
            console.warn('What\'s Using Space: something changed an item\'s folder while it went to the Trash; what went may not be it (Recommendations says so).')
            noteAside({ p: null, from: tilde(real), where: `perhaps still in a folder named ${path.basename(staged.dir || '')} that was in ${tilde(path.dirname(real))}: something changed that folder as it went to the Trash, so what went may not be it`, at: new Date().toISOString() })
            throw told(`Something changed ${tilde(path.dirname(real))} while it went to the Trash, so what went may not be this one, and this one may still be set aside there. Look in the Trash, then look again here.`)
          }
          // (Gone from where it was, or it didn't move.)
          if (await there(staged.at)) throw new Error('The Trash didn\'t take it.')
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
    // (A look made meanwhile is newer: it stays.)
    if (keptOf('space-recs')[0]?.at === look.at) keep('space-recs', { ...look, items: left, total: can.reduce((n, x) => n + x.size, 0), regrows: can.filter((x) => x.regrows).reduce((n, x) => n + x.size, 0) })
    const bytes = moved.reduce((n, m) => n + m.size, 0)
    if (moved.length) keep('space-freed', { at: new Date().toISOString(), bytes, n: moved.length, from: here ? 'computer' : 'phone', ...(by ? { by: { name: String(by.name || '').slice(0, 60), kind: 'phone' } } : {}) })
    return { moved: moved.map(({ p, size }) => ({ path: p, size })), failed, bytes }
  })()
  try { return await moving } finally { moving = null }
}
// Why one couldn't go, in a few plain words.
function plain(e, item) {
  if (e?.ours) return e.message
  const m = String(e?.message || e || '').split('\n')[0]
  if (/not permitted|EPERM|EACCES|permission|denied/i.test(m) && item.kind === 'apps') return 'macOS didn\'t let Bridge AI move it: drag it to the Trash in Finder, or allow Bridge AI in System Settings › Privacy & Security › App Management.'
  if (/not permitted|EPERM|EACCES|permission|denied/i.test(m)) return 'macOS didn\'t let Bridge AI move it.'
  if (/automation|apple events/i.test(m)) return 'macOS didn\'t let Bridge AI ask Finder to move it to the Trash.'
  return m.replace(/(\/[^\s:]+)+/g, (x) => path.basename(x)).slice(0, 160) || 'It couldn\'t be moved.'
}

// What came back, for Home: what went to the Trash in the last 30 days, and when last.
export function freed() {
  const list = keptOf('space-freed').filter((x) => Date.now() - Date.parse(x.at) < 30 * DAY)
  return list.length ? { bytes: list.reduce((n, x) => n + x.bytes, 0), n: list.reduce((n, x) => n + x.n, 0), at: list[0].at, last: { bytes: list[0].bytes, at: list[0].at, by: list[0].by || null } } : null
}
