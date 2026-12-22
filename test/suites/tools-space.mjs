// What's Using Space's Recommendations (server/tools/space.js), with no browser, on a made-up home
// folder of the test's own (never anyone's), with stand-ins for Spotlight (stand-ins/mdls.cjs), Docker
// (stand-ins/docker.cjs) and the Trash (stand-ins/trash.cjs: into a folder in that home).
//   What it finds and its maths: Xcode's build files, simulators not used in 6 months (by their
//   files' dates), npm's, pnpm's, Yarn's, pip's, Cargo's and Homebrew's caches and the iPhone symbols
//   Xcode copies (and nothing else of theirs: not Yarn 2's cache a project runs from), what
//   Docker says it could free (said, never counted to go), older iPhone backups (only with Full Disk
//   Access), disk images in Downloads past 90 days and second copies of downloads (only once
//   Downloads may be looked in, or Look in Downloads at the computer), apps not opened in 6 months
//   with what they left in Library by their bundle id alone (never by name; never Containers; never
//   Apple's own ids, Safari's web apps among them, nor an id like .GlobalPreferences; never Bridge AI
//   nor one running now; nothing when another copy has the id: a folder down, or anywhere Spotlight
//   knows); each item's size its paths' added up, the total and what comes back by itself;
//   Spotlight not keeping dates said; a folder linked to one macOS asks about, or in a cloud drive,
//   not looked in, and said; second copies from 1 MB, never a key or a certificate, never one older
//   than its original; Docker run with nothing of yours; Chief of Staff told counts, never names.
//   Where it can't run: on Linux and Windows, only what's theirs (no Xcode, simulators, iPhone
//   backups or apps; their own cache folders).
//   The Trash: only what was found and shown, of its kind, still the same file; a path not found, of
//   another item, replaced since, a link put in its place, a folder above swapped for a link, a
//   kept-out folder, Downloads from a phone before macOS let Bridge AI in, an app from a phone, more
//   than a look finds, a look that changed, a look over 6 hours old, an app opened or started since,
//   something changed since (a backup made again), a second copy whose original went, what an app's
//   look names that isn't its own leftover (MobileSync, com.apple.TCC): each refused and left. Each
//   goes aside first and is checked again there; a folder swapped for a link as the Trash is called
//   moves nothing of what it points to, and one the staging can't stop (the Trash program looks the
//   path up again) is said plainly and not called moved. Put back never over anything (a new
//   download of its name, the folder made again: kept beside it, visible, and said), never left
//   hidden; what a stopped server set aside, back or said at the next start. Who may move: this
//   computer's window (not while an agent has the screen) or a proven phone; the phone's name kept
//   for the computer to say. What went comes off the look, and what came back is kept for Home.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { checks, OUT, TEST } from '../lib/harness.mjs'

const { ok, skip, done } = checks('tools-space')
const canLink = (() => { try { const a = path.join(OUT, `link-check-${process.pid}`); fs.symlinkSync(OUT, a, 'dir'); fs.unlinkSync(a); return true } catch { return false } })()
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const machine = await import('../../server/tools/machine.js')
const sp = await import('../../server/tools/space.js')
const IS_WIN = process.platform === 'win32'
// What it writes to the server's log (console.warn), whose last lines go with a crash report: kept
// here to check it never names a file or a folder of yours.
const warned = []
const warn = console.warn
console.warn = (...a) => { warned.push(a.join(' ')); warn(...a) }

const DIR = path.join(OUT, 'tools-space')
fs.rmSync(DIR, { recursive: true, force: true })
const H = path.join(DIR, 'home')
const TRASH = path.join(H, '.Trash')
const TRASH_LOG = path.join(DIR, 'trash.log')
const KEPT = path.join(DIR, 'tools-kept.json')
fs.mkdirSync(H, { recursive: true })
machine.configure({ kept: () => KEPT })

const DAY = 864e5
const W = (rel, bytes, daysAgo = 0) => {
  const f = path.join(H, rel)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(f, Buffer.alloc(bytes, 7))
  if (daysAgo) { const t = new Date(Date.now() - daysAgo * DAY); fs.utimesSync(f, t, t) }
  return f
}
// A folder and everything in it, dated daysAgo (as one nothing has touched since).
const age = (rel, daysAgo) => {
  const t = new Date(Date.now() - daysAgo * DAY)
  const walk = (p) => { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const q = path.join(p, e.name); if (e.isDirectory()) walk(q); fs.utimesSync(q, t, t) } fs.utimesSync(p, t, t) }
  walk(path.join(H, rel))
}
const OLD_SIM = '11111111-2222-3333-4444-555555555555', NEW_SIM = 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE'
const KB = 1000
// Xcode, simulators, caches.
W('Library/Developer/Xcode/DerivedData/App-abc/Build/Intermediates/main.o', 600 * KB)
W('Library/Developer/Xcode/DerivedData/Lib-def/Index/store', 300 * KB)
W(`Library/Developer/CoreSimulator/Devices/${OLD_SIM}/data/Library/app.db`, 400 * KB)
age(`Library/Developer/CoreSimulator/Devices/${OLD_SIM}`, 220)
W(`Library/Developer/CoreSimulator/Devices/${NEW_SIM}/data/Library/app.db`, 400 * KB)
W('.npm/_cacache/content-v2/sha512/aa/file', 500 * KB)
W('.npm/_logs/debug.log', 300 * KB) // npm's own logs: not its cache
W('Library/pnpm/store/v3/files/00/x', 250 * KB)
W('Library/Caches/pnpm/metadata/x.json', 150 * KB)
W('.cargo/registry/cache/index/serde.crate', 200 * KB)
W('.cargo/registry/src/index/serde/lib.rs', 150 * KB)
W('.cargo/bin/cargo', 400 * KB) // Cargo itself: never
W('Library/Caches/Homebrew/downloads/node.tar.gz', 350 * KB)
W('Library/Caches/Yarn/v6/npm-left-pad-1.3.0/package.json', 220 * KB)
W('.yarn/berry/cache/left-pad-npm-1.3.0.zip', 300 * KB) // Yarn 2's: a project may run from it, never
W('Library/Caches/pip/http-v2/a/b/wheel', 260 * KB)
W('Library/Developer/Xcode/iOS DeviceSupport/iPhone15,2 18.1 (22B83)/Symbols/usr/lib/dyld', 700 * KB)
W('Library/Developer/Xcode/UserData/KeyBindings/mine.idekeybindings', 120 * KB) // Xcode's settings: never
// iPhone backups: one not made again in months, one this week.
W('Library/Application Support/MobileSync/Backup/OLDPHONE/Manifest.db', 700 * KB)
age('Library/Application Support/MobileSync/Backup/OLDPHONE', 200)
W('Library/Application Support/MobileSync/Backup/NEWPHONE/Manifest.db', 700 * KB)
// Downloads: old and new disk images, a second copy, a different file of a like name.
W('Downloads/Old Installer.dmg', 800 * KB, 120)
W('Downloads/New Installer.dmg', 800 * KB, 3)
W('Downloads/Tools/Setup.pkg', 300 * KB, 200)
W('Downloads/Report.pdf', 1100 * KB)
W('Downloads/Report (1).pdf', 1100 * KB)
W('Downloads/Report 2.pdf', 120 * KB) // not the same size: not a copy
W('Downloads/Notes copy.txt', 50 * KB) // no original beside it
W('Downloads/server.key', 1100 * KB); W('Downloads/server (1).key', 1100 * KB) // keys: never, though the same size
W('Downloads/Photo.jpg', 1100 * KB); W('Downloads/Photo-1.jpg', 1100 * KB) // "-1" isn't how a browser names a copy
W('Downloads/small.txt', 200 * KB); W('Downloads/small (1).txt', 200 * KB) // under 1 MB: same size by chance too often
W('Downloads/Clip (1).zip', 1100 * KB); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30); W('Downloads/Clip.zip', 1100 * KB) // the "copy" made first
W('Downloads/Bundle.pkg/Contents/Archive.pax', 300 * KB)
age('Downloads/Bundle.pkg', 150) // a disk image that's a folder, untouched inside
// Apps: one not opened in a year, one never opened (added long ago), one used last week, Bridge AI.
const APPS = path.join(DIR, 'Applications')
const A = (name, bytes) => { const f = path.join(APPS, `${name}.app`, 'Contents', 'MacOS', name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.alloc(bytes, 1)) }
A('Old Editor', 900 * KB); A('Never Opened', 400 * KB); A('Daily', 900 * KB); A('Bridge AI', 900 * KB); A('Menu Helper', 300 * KB)
W('Library/Caches/com.example.never.app/c.bin', 150 * KB) // a bundle id ending in .app
W('Library/Application Support/com.example.oldeditor/state.db', 300 * KB)
W('Library/Application Support/Old Editor/settings.json', 20 * KB)
W('Library/Preferences/com.example.oldeditor.plist', 4 * KB)
W('Library/Caches/com.example.oldeditor/c.bin', 100 * KB)
W('Library/Containers/com.example.oldeditor/Data/x', 100 * KB) // macOS asks first: never
W('Library/Application Support/com.example.daily/state.db', 100 * KB)
W('.ssh/id_test', 3 * KB)
const MDLS = path.join(DIR, 'mdls.json')
const iso = (d) => new Date(Date.now() - d * DAY).toISOString()
const APPS_KNOWN = { 'Old Editor.app': { id: 'com.example.oldeditor', added: iso(700), used: iso(365) }, 'Never Opened.app': { id: 'com.example.never.app', added: iso(400) }, 'Daily.app': { id: 'com.example.daily', added: iso(500), used: iso(6) }, 'Bridge AI.app': { id: 'dev.bridge-ai.app', added: iso(400), used: iso(400) }, 'Menu Helper.app': { id: 'com.example.menuhelper', added: iso(400) } }
fs.writeFileSync(MDLS, JSON.stringify(APPS_KNOWN))
// Running now: the menu bar helper (never "opened", so Spotlight has no date for it).
const PS_ALL = path.join(DIR, 'ps-all.txt')
fs.writeFileSync(PS_ALL, `/sbin/launchd\n${path.join(APPS, 'Menu Helper.app', 'Contents', 'MacOS', 'Menu Helper')}\n`)

// The folders macOS asks about (Downloads, not asked yet), the kept-out ones, Full Disk Access.
let asked = new Set(), fda = true
const DL = path.join(H, 'Downloads')
const trashStandIn = path.join(TEST, 'stand-ins', 'trash.cjs')
// What the Trash was given, each time (beforeTrash: what happens just then, a test's).
const staged = []
let beforeTrash = null
const toTrash = (abs) => new Promise((resolve, reject) => {
  staged.push(abs)
  if (beforeTrash) beforeTrash(abs)
  const p = spawn(process.execPath, [trashStandIn, abs], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, BRIDGE_TEST_TRASH_DIR: TRASH, BRIDGE_TEST_TRASH_LOG: TRASH_LOG } })
  let err = ''
  p.stderr.on('data', (b) => { err += b })
  p.on('close', (code) => (code ? reject(new Error(err.trim())) : resolve()))
})
sp.configure({
  home: () => H, downloads: () => DL,
  guardOf: (p) => (p === DL || p.startsWith(DL + path.sep) ? 'Downloads' : null),
  mayLook: (p) => [...asked].some((d) => p === d || p.startsWith(d + path.sep)),
  noteAsked: (p) => asked.add(p),
  notFromAfar: (p, { here }) => { if (!here && (p === DL || p.startsWith(DL + path.sep)) && !asked.has(DL)) throw new Error('macOS hasn\'t let Bridge AI into Downloads on this computer yet.') },
  keptOut: () => [path.join(H, '.ssh')],
  fullDisk: async () => fda,
  trash: toTrash,
})
const env = (vars, fn) => async () => {
  const was = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]))
  for (const [k, v] of Object.entries(vars)) { if (v == null) delete process.env[k]; else process.env[k] = v }
  try { return await fn() } finally { for (const [k, v] of Object.entries(was)) { if (v == null) delete process.env[k]; else process.env[k] = v } }
}
// (Looked at as a Mac's on any computer. Off a Mac there's no /usr/bin/trash, which a phone's move
// needs there, so the Trash is said to be the stand-in's.)
const BASE = { BRIDGE_MDFIND: path.join(TEST, 'stand-ins', 'mdfind.cjs'), BRIDGE_TEST_MDFIND: path.join(DIR, 'mdfind.json'), BRIDGE_PS: path.join(TEST, 'stand-ins', 'battery-report.cjs'), BRIDGE_TEST_PS_ALL: PS_ALL, BRIDGE_SPACE_MIN: '100000', BRIDGE_APPLICATIONS: APPS, BRIDGE_MDLS: path.join(TEST, 'stand-ins', 'mdls.cjs'), BRIDGE_TEST_MDLS: MDLS, BRIDGE_DOCKER: path.join(TEST, 'stand-ins', 'docker.cjs'), BRIDGE_TEST_DOCKER: path.join(TEST, 'fixtures', 'machine', 'docker-df.txt'), BRIDGE_SPACE_OS: 'darwin', ...(process.platform === 'darwin' ? {} : { BRIDGE_TRASH: trashStandIn }) }
function ctx(opts = {}, { here = true } = {}) {
  const ctl = new AbortController()
  const c = { opts, here, signal: ctl.signal, ctl, seen: [], out: null, said: null, progress: () => {}, data: (x) => { c.out = x; c.seen.push(x) }, text: (s) => { c.said = s } }
  return c
}
const look = async (opts, o, vars = {}) => env({ ...BASE, ...vars }, async () => { const c = ctx(opts, o); await sp.recommend(c); return c })()
const room = (rel) => { let n = 0; const walk = (p) => { const st = fs.lstatSync(p); if (st.isDirectory()) { for (const e of fs.readdirSync(p)) walk(path.join(p, e)) } else n += IS_WIN ? st.size : st.blocks * 512 }; walk(path.join(H, rel)); return n }
const byId = (r) => Object.fromEntries(r.items.map((x) => [x.id, x]))
const paths = (x) => (x?.paths || []).map((p) => p.p).sort()
const appIn = (r, name) => r.items.find((x) => x.kind === 'apps' && x.name === name)
const fails = async (p) => { try { await p; return null } catch (e) { return e } }

await part('what it finds, and its maths', async () => {
  machine.forgetKept()
  const c = await look()
  const r = c.out
  const it = byId(r)
  ok(paths(it.xcode).join() === '~/Library/Developer/Xcode/DerivedData/App-abc,~/Library/Developer/Xcode/DerivedData/Lib-def' && it.xcode.regrows && it.xcode.tick && it.xcode.size === room('Library/Developer/Xcode/DerivedData'), 'Xcode\'s build files: each project\'s folder in DerivedData, its size as it takes on the disk, comes back by itself, ticked', it.xcode)
  ok(paths(it.simulators).join() === `~/Library/Developer/CoreSimulator/Devices/${OLD_SIM}` && it.simulators.size === room(`Library/Developer/CoreSimulator/Devices/${OLD_SIM}`), 'simulators: only the one nothing has changed in for 6 months', paths(it.simulators))
  ok(paths(it.npm).join() === '~/.npm/_cacache' && it.npm.size === room('.npm/_cacache'), 'npm: its cache, not its logs', paths(it.npm))
  ok(paths(it.pnpm).join() === '~/Library/Caches/pnpm,~/Library/pnpm/store' && it.pnpm.size === room('Library/pnpm/store') + room('Library/Caches/pnpm'), 'pnpm: its store and its cache, added up', it.pnpm)
  ok(paths(it.cargo).join() === '~/.cargo/registry/cache,~/.cargo/registry/src' && !JSON.stringify(r).includes('.cargo/bin'), 'Cargo: its downloaded crates, never Cargo itself (.cargo/bin)', paths(it.cargo))
  ok(paths(it.homebrew).join() === '~/Library/Caches/Homebrew', 'Homebrew: its downloads', paths(it.homebrew))
  ok(paths(it.yarn).join() === '~/Library/Caches/Yarn' && it.yarn.regrows && it.yarn.tick && it.yarn.size === room('Library/Caches/Yarn') && !JSON.stringify(r).includes('.yarn/berry'), 'Yarn: its cache (Yarn 1\'s), back by itself, ticked; never Yarn 2\'s, which a project may run from', paths(it.yarn))
  ok(paths(it.pip).join() === '~/Library/Caches/pip' && it.pip.regrows && it.pip.size === room('Library/Caches/pip'), 'pip: its cache', paths(it.pip))
  ok(paths(it.devicesupport).join() === '~/Library/Developer/Xcode/iOS DeviceSupport' && it.devicesupport.regrows && it.devicesupport.tick && it.devicesupport.size === room('Library/Developer/Xcode/iOS DeviceSupport') && !JSON.stringify(r).includes('UserData'), 'Xcode\'s iPhone symbols: the folder it copies them to, back when the phone is next connected; never Xcode\'s own settings beside it', paths(it.devicesupport))
  ok(it.docker?.advice === 'docker system prune' && it.docker.size === 1.2e9 + 300e6 + 512.5e6 && !it.docker.paths.length && !it.docker.tick, 'Docker: what it says it can free (its images, volumes and build cache), with how; nothing of it to move', it.docker)
  ok(paths(it.iphone).join() === '~/Library/Application Support/MobileSync/Backup/OLDPHONE' && it.iphone.kept === 1 && !it.iphone.tick && !it.iphone.regrows, 'iPhone backups: the one not made again in 90 days (the newer kept), not ticked, never back by itself', it.iphone)
  ok(!it['disk-images'] && !it.duplicates && r.skipped.some((x) => x.id === 'downloads' && x.why === 'asks'), 'Downloads, not let in yet: not looked in, and said', r.skipped)
  const old = appIn(r, 'Old Editor')
  ok(old && paths(old).join() === ['~/Library/Application Support/com.example.oldeditor', '~/Library/Caches/com.example.oldeditor', '~/Library/Preferences/com.example.oldeditor.plist', path.join(APPS, 'Old Editor.app')].sort().join() && old.left === 3 && old.bid === 'com.example.oldeditor' && old.size === room('Library/Application Support/com.example.oldeditor') + room('Library/Caches/com.example.oldeditor') + room('Library/Preferences/com.example.oldeditor.plist') + old.paths.find((p) => p.p.endsWith('.app')).size, 'an app not opened in a year, with the 3 files it left in Library (by its bundle id), its size theirs added up', old)
  ok(!JSON.stringify(r).includes('Containers'), 'never what it keeps in Library/Containers (macOS asks first)')
  ok(appIn(r, 'Never Opened')?.last == null && old.id === `app:${path.join(APPS, 'Old Editor.app')}` && !appIn(r, 'Daily') && !appIn(r, 'Bridge AI') && !appIn(r, 'Menu Helper'), 'one never opened (added long ago) too, each known by where it is; not one used last week, nor Bridge AI, nor one running now (a menu bar helper Spotlight never saw opened)', Object.keys(it))
  ok(paths(appIn(r, 'Never Opened')).includes('~/Library/Caches/com.example.never.app'), 'what it left, found by its bundle id (one ending in .app too)', paths(appIn(r, 'Never Opened')))
  const can = r.items.filter((x) => !x.advice)
  ok(r.total === can.reduce((n, x) => n + x.size, 0) && r.regrows === can.filter((x) => x.regrows).reduce((n, x) => n + x.size, 0) && r.items.every((x) => x.advice || x.size === x.paths.reduce((n, p) => n + p.size, 0)), 'the maths: each its paths added up; what can go, all but Docker\'s; what comes back by itself, the caches, build files and simulators', { total: r.total, regrows: r.regrows })
  const order = r.items.map((x) => (x.regrows ? 0 : x.kind === 'apps' ? 2 : 1))
  ok(order.every((x, i) => !i || order[i - 1] <= x), 'what comes back by itself first, then what to look at first, apps last', r.items.map((x) => x.id))
  ok(/can go, in \d+ recommendations \(2 of them apps not opened in 6 months\), .* of it coming back by itself\./.test(c.said) && /Nothing goes until you tick it and say OK/.test(c.said) && !/Old Editor|Never Opened|npm|Xcode|Report/.test(c.said) && machine.keptOf('space-recs')[0]?.at === r.at, 'said in a line for Chief of Staff: how much and how many, never an app\'s or a file\'s name; and kept for the screen and the phone', c.said)
  ok(c.seen.some((x) => x.phase === 'caches') && c.seen.some((x) => x.phase === 'apps'), 'what it\'s looking at, as it goes')
})

await part('Downloads, Full Disk Access, Spotlight and Docker not there', async () => {
  // Look in Downloads from a phone: still not (nobody at the computer to answer macOS).
  let r = (await look({ downloads: true }, { here: false })).out
  ok(!byId(r)['disk-images'] && r.skipped.some((x) => x.id === 'downloads') && !asked.size, 'Look in Downloads from a phone: not looked in')
  r = (await look({ downloads: true })).out
  const it = byId(r)
  ok(asked.has(DL) && paths(it['disk-images']).join() === '~/Downloads/Bundle.pkg,~/Downloads/Old Installer.dmg,~/Downloads/Tools/Setup.pkg' && !it['disk-images'].tick, 'Look in Downloads, at the computer: macOS asks then, and disk images untouched in 90 days are found (one in a folder, and one that\'s a folder, by what\'s in it), not ticked', paths(it['disk-images']))
  ok(paths(it.duplicates).join() === '~/Downloads/Report (1).pdf', 'second copies: the same name as a browser or Finder gives a copy, and size, as a file beside it, from 1 MB; not one of another size, one with no original, a key or certificate (server (1).key), a name with -1, one under 1 MB', paths(it.duplicates))
  if (process.platform === 'darwin') ok(!paths(it.duplicates).includes('~/Downloads/Clip (1).zip'), 'nor a "copy" made before its original', paths(it.duplicates))
  fda = false
  r = (await look()).out
  ok(!byId(r).iphone && r.skipped.some((x) => x.id === 'iphone' && x.why === 'fda') && byId(r)['disk-images'], 'without Full Disk Access: iPhone backups not looked at, and said; Downloads, let in, looked in by itself now')
  fda = true
  r = (await look({}, {}, { BRIDGE_TEST_DOCKER: 'off' })).out
  ok(!byId(r).docker && r.skipped.some((x) => x.id === 'docker' && x.why === 'off'), 'Docker not running: said')
  r = (await look({}, {}, { BRIDGE_DOCKER: 'none' })).out
  ok(!byId(r).docker && !r.skipped.some((x) => x.id === 'docker'), 'no Docker here: nothing said of it')
  fs.writeFileSync(path.join(DIR, 'mdls-none.json'), '{}')
  r = (await look({}, {}, { BRIDGE_TEST_MDLS: path.join(DIR, 'mdls-none.json') })).out
  ok(!r.items.some((x) => x.kind === 'apps') && r.skipped.some((x) => x.id === 'apps' && x.why === 'spotlight'), 'Spotlight keeping no dates: no app suggested, and said')
  ok(sp.originalOf('Report (1).pdf') === 'Report.pdf' && sp.originalOf('Report 2.pdf') === 'Report.pdf' && sp.originalOf('Report copy.pdf') === 'Report.pdf' && sp.originalOf('Report copy 3.pdf') === 'Report.pdf' && sp.originalOf('Photo-1.jpg') === null && sp.originalOf('Report.pdf') === null && sp.originalOf('2024.pdf') === null, 'a second copy\'s name: (1), 2, copy, copy 3 (not -1); an original isn\'t one')
  ok(sp.dockerBytes('1.2GB (45%)') === 1.2e9 && sp.dockerBytes('512.5MB') === 512.5e6 && sp.dockerBytes('12kB') === 12e3 && sp.dockerBytes('0B') === 0, 'Docker\'s sizes, in its own units')
  const md = sp.parseMdls('kMDItemCFBundleIdentifier = "com.a"\nkMDItemDateAdded          = 2026-01-02 03:04:05 +0000\nkMDItemLastUsedDate       = (null)\nkMDItemCFBundleIdentifier = (null)\nkMDItemDateAdded          = (null)\nkMDItemLastUsedDate       = 2026-11-30 04:39:27 +0000\n')
  ok(md.length === 2 && md[0].id === 'com.a' && md[0].added === Date.parse('2026-01-02T03:04:05Z') && md[0].used === null && md[1].id === null && md[1].used === Date.parse('2026-11-30T04:39:27Z'), 'mdls\'s words: a block for each app, (null) as not known', md)
})

await part('another copy\'s files, and a folder linked where macOS asks', async () => {
  // Another copy of Old Editor in ~/Applications, used last week: its bundle id's files are that one's
  // too, so not counted as left behind; its name differs, so the files by name still are.
  const copy = path.join(H, 'Applications', 'Old Editor Copy.app', 'Contents', 'MacOS', 'x')
  fs.mkdirSync(path.dirname(copy), { recursive: true }); fs.writeFileSync(copy, 'x')
  const both = path.join(DIR, 'mdls-copy.json')
  fs.writeFileSync(both, JSON.stringify({ ...APPS_KNOWN, 'Old Editor Copy.app': { id: 'com.example.oldeditor', added: iso(30), used: iso(2) } }))
  let r = (await look({}, {}, { BRIDGE_TEST_MDLS: both })).out
  ok(paths(appIn(r, 'Old Editor')).join() === path.join(APPS, 'Old Editor.app'), 'an app whose bundle id another copy in use has: only the app, nothing counted as left behind', paths(appIn(r, 'Old Editor')))
  fs.rmSync(path.join(H, 'Applications'), { recursive: true })
  if (!canLink) { skip('a folder linked to one macOS asks about', 'this computer doesn\'t let the test make links'); return }
  // Simulators kept in Downloads (macOS asks about it), Library's folder linked there.
  const sims = path.join(H, 'Library/Developer/CoreSimulator')
  fs.renameSync(sims, path.join(DL, 'CoreSimulator'))
  fs.symlinkSync(path.join(DL, 'CoreSimulator'), sims, 'dir')
  const was = asked
  asked = new Set()
  r = (await look()).out
  ok(!byId(r).simulators && r.skipped.some((x) => x.id === 'linked' && x.p === '~/Library/Developer/CoreSimulator/Devices') && !asked.size, 'a folder linked into one macOS asks about (Downloads, not let in): not looked in, and said', r.skipped)
  asked = was
  fs.unlinkSync(sims)
  fs.renameSync(path.join(DL, 'CoreSimulator'), sims)
  ok((await sp.whereIs(path.join(H, 'Library'))).real === fs.realpathSync(path.join(H, 'Library')), 'a folder\'s real place, its links followed one at a time')
})

await part('where it can\'t run: Linux and Windows', async () => {
  W('.local/share/pnpm/store/v3/x', 300 * KB)
  W('.cache/Homebrew/downloads/x.tar.gz', 300 * KB)
  W('AppData/Local/npm-cache/_cacache/x', 300 * KB)
  W('.cache/yarn/v6/x', 300 * KB); W('.cache/pip/http/x', 300 * KB)
  W('AppData/Local/Yarn/Cache/v6/x', 300 * KB); W('AppData/Local/pip/Cache/http/x', 300 * KB)
  let r = (await look({}, {}, { BRIDGE_SPACE_OS: 'linux' })).out
  let ids = r.items.map((x) => x.id)
  ok(paths(byId(r).yarn).join() === '~/.cache/yarn' && paths(byId(r).pip).join() === '~/.cache/pip' && !byId(r).devicesupport, 'Linux: Yarn\'s and pip\'s caches where they keep them there; no Xcode symbols', ids)
  ok(!ids.some((x) => ['xcode', 'simulators', 'iphone'].includes(x) || x.startsWith('app:')) && !r.skipped.some((x) => ['iphone', 'apps'].includes(x.id)) && paths(byId(r).pnpm).join() === '~/.local/share/pnpm/store' && paths(byId(r).homebrew).join() === '~/.cache/Homebrew' && paths(byId(r).npm).join() === '~/.npm/_cacache', 'Linux: no Xcode, simulators, iPhone backups or apps (nor a word of them); its own pnpm and Homebrew folders', ids)
  r = (await look({}, {}, { BRIDGE_SPACE_OS: 'win32', LOCALAPPDATA: path.join(H, 'AppData', 'Local') })).out
  ids = r.items.map((x) => x.id)
  ok(paths(byId(r).npm).join() === '~/AppData/Local/npm-cache/_cacache' && !byId(r).homebrew && !ids.some((x) => x.startsWith('app:')), 'Windows: npm\'s cache where it keeps it there, and no Homebrew', ids)
  ok(paths(byId(r).yarn).join() === '~/AppData/Local/Yarn/Cache' && paths(byId(r).pip).join() === '~/AppData/Local/pip/Cache' && !byId(r).devicesupport, 'Windows: Yarn\'s and pip\'s caches where they keep them there; no Xcode symbols', ids)
})

// ---------- To the Trash ----------
const exists = (rel) => fs.existsSync(path.join(H, rel))
const inTrash = () => (fs.existsSync(TRASH) ? fs.readdirSync(TRASH) : [])
await part('to the Trash: what was ticked and shown', async () => {
  machine.forgetKept()
  fs.rmSync(path.join(DIR, 'tools-kept.json'), { force: true })
  const r = (await look({ downloads: true })).out
  const it = byId(r)
  const want = (x) => ({ id: x.id, paths: x.paths.map((p) => p.p) })
  staged.length = 0
  const stale = await fails(env(BASE, () => sp.trash({ at: 'then', items: [want(it.xcode)] }))())
  ok(stale?.said && /changed since you looked/.test(stale.message), 'a look that has changed since: refused, said')
  const m = await env(BASE, () => sp.trash({ at: r.at, items: [want(it.xcode), want(it.npm), want(it.duplicates), want(it.devicesupport)] }))()
  ok(m.moved.length === 5 && !m.failed.length && m.bytes === it.xcode.size + it.npm.size + it.duplicates.size + it.devicesupport.size, 'what was ticked moved, its size what came back', m)
  ok(staged.length === 5 && staged.every((x) => /[\\/]\.bridge-moving-[^\\/]+[\\/][^\\/]+$/.test(x)) && !fs.readdirSync(path.join(H, 'Library/Developer/Xcode/DerivedData')).some((n) => n.startsWith('.bridge-moving-')), 'each went aside first, into a folder of its own beside it, checked there, then to the Trash; nothing left behind of that', staged)
  ok(!exists('Library/Developer/Xcode/DerivedData/App-abc') && !exists('.npm/_cacache') && !exists('Downloads/Report (1).pdf') && exists('Library/Developer/Xcode/DerivedData') && exists('.npm/_logs/debug.log') && exists('Downloads/Report.pdf'), 'gone from where they were; DerivedData itself, npm\'s logs and the original download stay')
  ok(['App-abc', 'Lib-def', '_cacache', 'Report (1).pdf', 'iOS DeviceSupport'].every((n) => inTrash().includes(n)) && exists('Library/Developer/Xcode/UserData'), 'in the Trash (the test\'s own), to put back; Xcode\'s settings beside its symbols stay', inTrash())
  const after = machine.keptOf('space-recs')[0]
  ok(after.at === r.at && !byId(after).xcode && !byId(after).npm && !byId(after).duplicates && byId(after).cargo && after.total === r.total - m.bytes, 'what went comes off the look; the rest stay, the total less what went', after.items.map((x) => x.id))
  const f = sp.freed()
  ok(f?.bytes === m.bytes && f.n === 5, 'what came back, kept for Home', f)
})

await part('to the Trash: anything else refused', async () => {
  const r = machine.keptOf('space-recs')[0]
  const it = byId(r)
  const one = async (items, o = {}) => env(BASE, () => sp.trash({ at: r.at, items, ...o }))()
  // A path this look didn't find, as if it had.
  let m = await one([{ id: 'cargo', paths: ['~/.cargo/bin/cargo'] }])
  ok(!m.moved.length && /isn't one this look found/.test(m.failed[0]?.why) && exists('.cargo/bin/cargo'), 'a path the look didn\'t find (Cargo itself, named under Cargo\'s cache): refused, left', m.failed)
  // Another item's path under this one's id.
  m = await one([{ id: 'cargo', paths: [it.homebrew.paths[0].p] }])
  ok(!m.moved.length && m.failed.length === 1 && exists('Library/Caches/Homebrew'), 'another item\'s path under this one: refused', m.failed)
  // Yarn 2's cache, or Xcode's settings, named under a cache of theirs.
  m = await one([{ id: 'yarn', paths: ['~/.yarn/berry/cache'] }, { id: 'pip', paths: ['~/Library/Developer/Xcode/UserData'] }])
  ok(!m.moved.length && m.failed.length === 2 && m.failed.every((f) => /isn't one this look found/.test(f.why)) && exists('.yarn/berry/cache') && exists('Library/Developer/Xcode/UserData'), 'Yarn 2\'s cache, or Xcode\'s settings, named under a cache: refused, left', m.failed)
  // Docker's advice: nothing to move.
  m = await one([{ id: 'docker', paths: ['~'] }])
  ok(!m.moved.length && /isn't one of these/.test(m.failed[0]?.why), 'Docker\'s: nothing of it moves', m.failed)
  // Replaced since the look (a new file at the same path). (The new one made while the old one is
  // still there, set aside: Linux gives a folder just removed's number to the next one made, so there
  // it was the same file by its number.)
  const rs = path.join(H, '.cargo/registry/src')
  fs.renameSync(rs, `${rs}-was`); W('.cargo/registry/src/index/other.rs', 10 * KB); fs.rmSync(`${rs}-was`, { recursive: true })
  m = await one([{ id: 'cargo', paths: ['~/.cargo/registry/src'] }])
  ok(!m.moved.length && /Another file is there now/.test(m.failed[0]?.why) && exists('.cargo/registry/src/index/other.rs'), 'a folder replaced since the look: refused, left', m.failed)
  // A link put where a simulator was, to a folder of yours.
  W('Documents/Taxes.pdf', 50 * KB)
  if (!canLink) skip('a link put where a simulator was, or a folder above it', 'this computer doesn\'t let the test make links')
  else {
  const sim = path.join(H, 'Library/Developer/CoreSimulator/Devices', OLD_SIM)
  fs.renameSync(sim, path.join(DIR, 'sim-aside'))
  fs.symlinkSync(path.join(H, 'Documents'), sim, 'dir')
  m = await one([{ id: 'simulators', paths: it.simulators.paths.map((p) => p.p) }])
  ok(!m.moved.length && m.failed.length === 1 && exists('Documents/Taxes.pdf') && fs.lstatSync(sim).isSymbolicLink(), 'a link put where a simulator was: refused, and what it points to left', m.failed)
  fs.unlinkSync(sim); fs.renameSync(path.join(DIR, 'sim-aside'), sim)
  // A folder above swapped for a link elsewhere (Homebrew's cache as a link to Documents' folder).
  const brew = path.join(H, 'Library/Caches')
  fs.renameSync(brew, path.join(DIR, 'caches-aside'))
  fs.mkdirSync(path.join(H, 'Elsewhere/Homebrew'), { recursive: true })
  fs.symlinkSync(path.join(H, 'Elsewhere'), brew, 'dir')
  m = await one([{ id: 'homebrew', paths: ['~/Library/Caches/Homebrew'] }])
  ok(!m.moved.length && m.failed.length === 1 && exists('Elsewhere/Homebrew'), 'a folder above it swapped for a link: refused (it isn\'t where the look found it)', m.failed)
  fs.unlinkSync(brew); fs.renameSync(path.join(DIR, 'caches-aside'), brew)
  }
  // Downloads from a phone before macOS let Bridge AI in.
  asked = new Set()
  m = await one([{ id: 'disk-images', paths: it['disk-images'].paths.map((p) => p.p) }], { here: false })
  ok(!m.moved.length && m.failed.every((f) => /hasn't let Bridge AI into Downloads/.test(f.why)) && exists('Downloads/Old Installer.dmg'), 'Downloads from a phone, macOS not asked yet: refused', m.failed)
  asked.add(DL)
  // An app, from a phone: not at all. One macOS won't let go (App Management): said how.
  const oldApp = appIn(r, 'Old Editor')
  m = await one([{ id: oldApp.id, paths: oldApp.paths.map((p) => p.p) }], { here: false })
  ok(!m.moved.length && m.failed.length === oldApp.paths.length && m.failed.every((f) => /from Bridge AI on the computer itself/.test(f.why)) && fs.existsSync(path.join(APPS, 'Old Editor.app')), 'an app, from a phone: refused (macOS may ask at the computer first), nothing of it moved', m.failed)
  sp.configure({ trash: (abs) => (abs.endsWith('.app') ? Promise.reject(new Error('trash: Operation not permitted')) : toTrash(abs)) })
  m = await one([{ id: oldApp.id, paths: oldApp.paths.map((p) => p.p) }])
  ok(m.moved.length === 3 && m.failed.length === 1 && /App Management/.test(m.failed[0].why) && fs.existsSync(path.join(APPS, 'Old Editor.app')) && !exists('Library/Preferences/com.example.oldeditor.plist'), 'an app macOS won\'t let Bridge AI move: its leftovers go, and it says how (Finder, or App Management)', m.failed)
  sp.configure({ trash: toTrash })
  const never = appIn(r, 'Never Opened')
  m = await one([{ id: never.id, paths: never.paths.map((p) => p.p) }])
  ok(m.moved.length === 2 && !m.failed.length && !exists('Library/Caches/com.example.never.app'), 'what an app left, named like an app (com.example.never.app), goes with it', m)
  const many = await fails(one(Array.from({ length: 501 }, () => ({ id: 'cargo', paths: [] }))))
  ok(many?.said && /more than one look finds/.test(many.message), 'more than a look finds: refused whole, not cut short unsaid', many?.message)
  // A kept look made to name a kept-out folder: refused all the same.
  const forged = { ...r, at: new Date().toISOString(), items: [{ id: 'npm', kind: 'npm', size: 1, regrows: true, tick: true, paths: [{ p: '~/.ssh', size: 1, id: 'x' }] }] }
  machine.keep('space-recs', forged)
  m = await env(BASE, () => sp.trash({ at: forged.at, items: [{ id: 'npm', paths: ['~/.ssh'] }] }))()
  ok(!m.moved.length && /keeps out/.test(m.failed[0]?.why) && exists('.ssh/id_test'), 'even a look that names a folder of keys: refused', m.failed)
  ok(!fs.readFileSync(TRASH_LOG, 'utf8').split('\n').some((l) => /\.ssh|Documents|Elsewhere|cargo\/bin|other\.rs/.test(l)), 'nothing refused ever reached the Trash', fs.readFileSync(TRASH_LOG, 'utf8'))
})

// ---------- The check after: put back, never over anything; never left hidden; the Trash holds it ----------
await part('put back never over anything, never left unsaid', async () => {
  const want = (r, id, end) => { const x = byId(r)[id]; return [{ id: x.id, paths: x.paths.filter((q) => q.p.endsWith(end)).map((q) => q.p) }] }
  const DD = path.join(H, 'Library/Developer/Xcode/DerivedData')
  const refuse = (match, then = () => {}) => (abs) => { if (match(abs)) { then(abs); return Promise.reject(new Error('trash: Operation not permitted')) } return toTrash(abs) }
  // A new download of the same name, come while the Trash refused the old one: never overwritten.
  machine.forgetKept()
  W('Downloads/Old Installer.dmg', 1100 * KB, 140)
  let r = (await look({ downloads: true })).out
  const dmg = path.join(H, 'Downloads/Old Installer.dmg')
  sp.configure({ trash: refuse((a) => a.endsWith('Old Installer.dmg'), () => fs.writeFileSync(dmg, 'NEW DOWNLOAD, just saved')) })
  let m = await env(BASE, () => sp.trash({ at: r.at, items: want(r, 'disk-images', '/Old Installer.dmg') }))()
  sp.configure({ trash: toTrash })
  const keptAt = path.join(H, 'Downloads/Old Installer (set aside by Bridge AI).dmg')
  ok(fs.readFileSync(dmg, 'utf8') === 'NEW DOWNLOAD, just saved' && fs.existsSync(keptAt) && fs.statSync(keptAt).size === 1100 * KB && /kept at ~\/Downloads\/Old Installer \(set aside by Bridge AI\)\.dmg/.test(m.failed[0]?.why || '') && !fs.readdirSync(path.join(H, 'Downloads')).some((n) => n.startsWith('.bridge-moving-')), 'the Trash refused it and a new file of its name came meanwhile: the new one stays as it is, the old one is kept beside it where it can be seen, and it says where', m.failed)
  ok(sp.aside().some((x) => x.from === '~/Downloads/Old Installer.dmg' && /set aside by Bridge AI/.test(x.where)), 'and the screen keeps saying so', sp.aside()[0])
  // Xcode made the folder again meanwhile.
  machine.forgetKept()
  W('Library/Developer/Xcode/DerivedData/App-z/Build/o', 300 * KB)
  r = (await look()).out
  sp.configure({ trash: refuse((a) => a.endsWith('App-z'), () => W('Library/Developer/Xcode/DerivedData/App-z/Build/new', 10)) })
  m = await env(BASE, () => sp.trash({ at: r.at, items: want(r, 'xcode', '/App-z') }))()
  sp.configure({ trash: toTrash })
  ok(fs.existsSync(path.join(DD, 'App-z/Build/new')) && fs.existsSync(path.join(DD, 'App-z (set aside by Bridge AI)/Build/o')) && /kept at ~\/Library\/Developer\/Xcode\/DerivedData\/App-z \(set aside by Bridge AI\)/.test(m.failed[0]?.why || '') && !fs.readdirSync(DD).some((n) => n.startsWith('.bridge-moving-')), 'Xcode made the folder again meanwhile: the new one stays, the old one kept beside it, not hidden, and said where', m.failed)
  if (!canLink) { skip('the folder swapped away while the Trash refused', 'this computer doesn\'t let the test make links'); return }
  // The folder it was in swapped away while the Trash refused: where it was set aside, said.
  machine.forgetKept()
  W('Library/Developer/Xcode/DerivedData/App-w/Build/o', 300 * KB)
  W('Documents/App-w/Taxes.pdf', 1 * KB)
  r = (await look()).out
  sp.configure({ trash: refuse((a) => a.includes('DerivedData') && !fs.lstatSync(DD).isSymbolicLink(), () => { fs.renameSync(DD, `${DD}-aside`); fs.symlinkSync(path.join(H, 'Documents'), DD, 'dir') }) })
  m = await env(BASE, () => sp.trash({ at: r.at, items: want(r, 'xcode', '/App-w') }))()
  sp.configure({ trash: toTrash })
  ok(!m.moved.length && /a folder named \.bridge-moving-\w+ that was in ~\/Library\/Developer\/Xcode\/DerivedData, which was moved meanwhile/.test(m.failed[0]?.why || '') && fs.existsSync(path.join(H, 'Documents/App-w/Taxes.pdf')), 'the folder swapped away while the Trash refused it: nothing put back into what it points to, and it says where it was set aside', m.failed)
  fs.unlinkSync(DD); fs.renameSync(`${DD}-aside`, DD)
  // (What was set aside comes back where it was, for what follows.)
  for (const n of fs.readdirSync(DD).filter((x) => x.startsWith('.bridge-moving-'))) { for (const x of fs.readdirSync(path.join(DD, n))) fs.renameSync(path.join(DD, n, x), path.join(DD, x)); fs.rmdirSync(path.join(DD, n)) }
  const leftover = fs.mkdtempSync(path.join(DD, '.bridge-moving-'))
  fs.mkdirSync(path.join(leftover, 'Hidden'))
  r = (await look()).out
  ok(!paths(byId(r).xcode).some((p) => p.includes('.bridge-moving-')), 'a folder set aside as something went is never listed as a project', paths(byId(r).xcode))
  fs.rmSync(leftover, { recursive: true })
})

await part('a server stopped mid-move: what it set aside, back or said when it starts', async () => {
  const DD = path.join(H, 'Library/Developer/Xcode/DerivedData')
  const stagedBy = (name) => { const d = fs.mkdtempSync(path.join(DD, '.bridge-moving-')); fs.mkdirSync(path.join(d, name, 'Build'), { recursive: true }); fs.writeFileSync(path.join(d, name, 'Build', 'o'), 'x'); return d }
  const st = fs.lstatSync(DD, { bigint: true })
  const one = stagedBy('Left-a'), two = stagedBy('Left-b')
  W('Library/Developer/Xcode/DerivedData/Left-b/new', 10) // its name taken since
  machine.keep('space-moving', { list: [one, two].map((d, i) => ({ dir: d, name: i ? 'Left-b' : 'Left-a', real: path.join(DD, i ? 'Left-b' : 'Left-a'), parentId: `${st.dev}:${st.ino}`, since: new Date().toISOString() })) })
  await sp.settle()
  ok(fs.existsSync(path.join(DD, 'Left-a/Build/o')) && fs.existsSync(path.join(DD, 'Left-b/new')) && fs.existsSync(path.join(DD, 'Left-b (set aside by Bridge AI)/Build/o')) && !fs.readdirSync(DD).some((n) => n.startsWith('.bridge-moving-')) && sp.aside().some((x) => x.from.endsWith('/Left-b')) && !machine.keptOf('space-moving')[0]?.list?.length, 'at the next start: one put back where it was; one whose name was taken kept beside it, visible, and said; no hidden folder left', sp.aside().slice(0, 2))
})

await part('after the move: the Trash holds the very file, or it says so', async () => {
  if (!canLink) { skip('a link chain that names the staging folder', 'this computer doesn\'t let the test make links'); return }
  const DD = path.join(H, 'Library/Developer/Xcode/DerivedData')
  machine.forgetKept()
  W('Library/Developer/Xcode/DerivedData/App-v/Build/o', 300 * KB)
  W('Documents/App-v/Taxes.pdf', 1 * KB)
  const r = (await look()).out
  const xc = byId(r).xcode
  // Just as the Trash program looks the path up, DerivedData becomes a link to a folder that names
  // the staging folder, itself a link to Documents: the program's lookup lands on Documents/App-v.
  beforeTrash = (abs) => {
    if (!abs.includes('DerivedData') || fs.lstatSync(DD).isSymbolicLink()) return
    const staging = path.basename(path.dirname(abs))
    fs.renameSync(DD, `${DD}-aside`)
    fs.mkdirSync(path.join(H, 'evil'), { recursive: true })
    fs.symlinkSync(path.join(H, 'Documents'), path.join(H, 'evil', staging), 'dir')
    fs.symlinkSync(path.join(H, 'evil'), DD, 'dir')
  }
  sp.configure({ trashDir: () => TRASH })
  const m = await env(BASE, () => sp.trash({ at: r.at, items: [{ id: xc.id, paths: xc.paths.filter((q) => q.p.endsWith('/App-v')).map((q) => q.p) }] }))()
  beforeTrash = null
  sp.configure({ trashDir: () => null })
  ok(!m.moved.length && /Something changed ~\/Library\/Developer\/Xcode\/DerivedData while it went to the Trash, so what went may not be this one/.test(m.failed[0]?.why || '') && sp.aside().some((x) => x.from.endsWith('/App-v')), 'a swap the staging can\'t stop (the Trash program looks the path up again): not called moved, said plainly, and kept on the screen', m.failed)
  fs.unlinkSync(DD); fs.rmSync(path.join(H, 'evil'), { recursive: true, force: true }); fs.renameSync(`${DD}-aside`, DD)
  // Plain moves: the Trash holds the very file, so it's said moved.
  machine.forgetKept()
  W('Library/Developer/Xcode/DerivedData/App-u/Build/o', 300 * KB)
  const r2 = (await look()).out
  const x2 = byId(r2).xcode
  sp.configure({ trashDir: () => TRASH })
  const m2 = await env(BASE, () => sp.trash({ at: r2.at, items: [{ id: x2.id, paths: x2.paths.filter((q) => q.p.endsWith('/App-u')).map((q) => q.p) }] }))()
  sp.configure({ trashDir: () => null })
  ok(m2.moved.length === 1 && !m2.failed.length, 'a plain move: the Trash holds the very file, so it\'s moved', m2)
})

// ---------- The second review's cases ----------
// Another Applications folder of the test's own, with the apps whose files could be another's.
await part('leftovers that could be another app\'s, or the system\'s', async () => {
  const A2 = path.join(DIR, 'Applications2')
  const mk = (rel) => { const f = path.join(A2, rel, 'Contents', 'MacOS', 'x'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.alloc(200 * KB, 1)) }
  for (const a of ['Firefox.app', 'Firefox Developer Edition.app', 'Odd Prefs.app', 'com.apple.sharedfilelist.app', 'Old Foo.app', 'Sub/Foo.app', 'Google.app', 'Elsewhere.app', 'Google Chrome.app']) mk(a)
  W('Library/Application Support/Firefox/Profiles/dev-edition.default/logins.json', 200 * KB)
  W('Library/Preferences/.GlobalPreferences.plist', 200 * KB)
  W('Library/Application Support/com.apple.sharedfilelist/x.sfl3', 200 * KB)
  W('Library/Application Support/Google/Chrome/Default/Login Data', 200 * KB)
  W('Library/Preferences/com.example.foo.plist', 200 * KB)
  W('Library/Application Support/com.example.elsewhere/data.db', 200 * KB)
  W('Library/Application Support/x.y.z/data.db', 200 * KB)
  const md = path.join(DIR, 'mdls-2.json')
  fs.writeFileSync(md, JSON.stringify({
    'Firefox.app': { id: 'org.mozilla.firefox', added: iso(700), used: iso(300) }, 'Firefox Developer Edition.app': { id: 'org.mozilla.firefoxdeveloperedition', added: iso(100), used: iso(1) },
    'Odd Prefs.app': { id: '.GlobalPreferences', added: iso(400) }, 'com.apple.sharedfilelist.app': { id: 'x.y.z', added: iso(400) },
    'Old Foo.app': { id: 'com.example.foo', added: iso(800), used: iso(400) }, 'Foo.app': { id: 'com.example.foo', added: iso(30), used: iso(1) },
    'Google.app': { id: 'com.apple.Safari.WebApp.6F1C2E3A-0000-4000-8000-000000000000', added: iso(400), used: iso(300) }, 'Google Chrome.app': { id: 'com.google.Chrome', added: iso(400), used: iso(0) },
    'Elsewhere.app': { id: 'com.example.elsewhere', added: iso(400), used: iso(300) },
  }))
  // Spotlight knows another copy of Elsewhere, on another disk.
  fs.writeFileSync(path.join(DIR, 'mdfind.json'), JSON.stringify({ 'com.example.elsewhere': [path.join(A2, 'Elsewhere.app'), '/Volumes/Spare/Applications/Elsewhere.app'] }))
  const r = (await look({}, {}, { BRIDGE_APPLICATIONS: A2, BRIDGE_TEST_MDLS: md })).out
  const ps = (n) => paths(appIn(r, n))
  ok(ps('Firefox').join() === path.join(A2, 'Firefox.app'), 'Firefox not opened in months: only the app, never the Application Support/Firefox that Firefox Developer Edition uses (nothing by an app\'s name)', ps('Firefox'))
  ok(ps('Odd Prefs').join() === path.join(A2, 'Odd Prefs.app') && !sp.idOk('.GlobalPreferences'), 'a bundle id of .GlobalPreferences: the system\'s preferences never listed', ps('Odd Prefs'))
  ok(!ps('com.apple.sharedfilelist').includes('~/Library/Application Support/com.apple.sharedfilelist') && ps('com.apple.sharedfilelist').includes('~/Library/Application Support/x.y.z'), 'an app named com.apple.sharedfilelist: that folder of the system\'s never listed (only what its own bundle id names)', ps('com.apple.sharedfilelist'))
  ok(ps('Google').join() === path.join(A2, 'Google.app') && !sp.idOk('com.apple.Safari.WebApp.6F1C2E3A-0000-4000-8000-000000000000'), 'a Safari web app named Google: nothing of Chrome\'s Application Support/Google (no leftovers for Apple\'s ids)', ps('Google'))
  ok(ps('Old Foo').join() === path.join(A2, 'Old Foo.app'), 'an old copy whose bundle id the copy in use a folder down has: only the app', ps('Old Foo'))
  ok(ps('Elsewhere').join() === path.join(A2, 'Elsewhere.app'), 'one whose bundle id Spotlight finds on another disk too: only the app', ps('Elsewhere'))
  fs.writeFileSync(path.join(DIR, 'mdfind.json'), '{}')
})

await part('at the move: opened, started or changed since; a look too old', async () => {
  machine.forgetKept()
  fs.rmSync(path.join(DIR, 'tools-kept.json'), { force: true })
  A('Runs Later', 300 * KB)
  W('Library/Application Support/com.example.runs/state.db', 200 * KB)
  const md = path.join(DIR, 'mdls-3.json')
  fs.writeFileSync(md, JSON.stringify({ ...APPS_KNOWN, 'Runs Later.app': { id: 'com.example.runs', added: iso(400) } }))
  W('Library/Application Support/MobileSync/Backup/PHONE2/Manifest.db', 300 * KB)
  age('Library/Application Support/MobileSync/Backup/PHONE2', 200)
  const vars = { BRIDGE_TEST_MDLS: md }
  const r = (await look({}, {}, vars)).out
  const want = (x) => ({ id: x.id, paths: x.paths.map((p) => p.p) })
  // Started after the look.
  fs.writeFileSync(PS_ALL, `/sbin/launchd\n${path.join(APPS, 'Runs Later.app', 'Contents', 'MacOS', 'Runs Later')}\n`)
  let m = await env({ ...BASE, ...vars }, () => sp.trash({ at: r.at, items: [want(appIn(r, 'Runs Later'))] }))()
  ok(!m.moved.length && m.failed.length === 2 && m.failed.every((f) => /open now/.test(f.why)) && fs.existsSync(path.join(APPS, 'Runs Later.app')) && exists('Library/Application Support/com.example.runs'), 'an app started after the look: none of it moved, what it left included, and said', m.failed)
  fs.writeFileSync(PS_ALL, '/sbin/launchd\n')
  // Opened since (Spotlight says so now).
  fs.writeFileSync(md, JSON.stringify({ ...APPS_KNOWN, 'Runs Later.app': { id: 'com.example.runs', added: iso(400), used: iso(0) } }))
  m = await env({ ...BASE, ...vars }, () => sp.trash({ at: r.at, items: [want(appIn(r, 'Runs Later'))] }))()
  ok(!m.moved.length && m.failed.every((f) => /opened since/.test(f.why)), 'an app opened since the look: refused', m.failed)
  // A backup made again in place since.
  W('Library/Application Support/MobileSync/Backup/PHONE2/Status.plist', 2 * KB)
  const backups = byId(r).iphone
  m = await env(BASE, () => sp.trash({ at: r.at, items: [{ id: backups.id, paths: backups.paths.filter((p) => p.p.endsWith('PHONE2')).map((p) => p.p) }] }))()
  ok(!m.moved.length && /changed since the look/.test(m.failed[0]?.why) && exists('Library/Application Support/MobileSync/Backup/PHONE2/Manifest.db'), 'a backup made again since the look (it may be the newest now): refused', m.failed)
  // The original of a second copy gone.
  // (and a look over 6 hours old)
  const old = { ...r, at: new Date(Date.now() - 7 * 3600e3).toISOString() }
  machine.keep('space-recs', old)
  const e = await fails(env(BASE, () => sp.trash({ at: old.at, items: [want(byId(r).cargo)] }))())
  ok(e?.said && /over 6 hours ago/.test(e.message) && exists('.cargo/registry/cache'), 'a look over 6 hours old: refused whole, nothing moved (what it found may not be what\'s there now)', e?.message)
})

await part('swapped as the Trash is called: nothing of what a link points to goes', async () => {
  if (!canLink) { skip('a folder swapped for a link as it goes', 'this computer doesn\'t let the test make links'); return }
  machine.forgetKept()
  W('Library/Developer/Xcode/DerivedData/App-x/Build/o', 300 * KB)
  W('Documents/App-x/Taxes.pdf', 1 * KB)
  const r = (await look()).out
  const xc = byId(r).xcode
  const DD = path.join(H, 'Library/Developer/Xcode/DerivedData')
  const before = fs.readFileSync(TRASH_LOG, 'utf8')
  // Just as it goes to the Trash, DerivedData becomes a link to Documents.
  beforeTrash = (abs) => { if (abs.includes('DerivedData') && !fs.lstatSync(DD).isSymbolicLink()) { fs.renameSync(DD, `${DD}-aside`); fs.symlinkSync(path.join(H, 'Documents'), DD, 'dir') } }
  const m = await env(BASE, () => sp.trash({ at: r.at, items: [{ id: xc.id, paths: xc.paths.filter((p) => p.p.endsWith('App-x')).map((p) => p.p) }] }))()
  beforeTrash = null
  const after = fs.readFileSync(TRASH_LOG, 'utf8').slice(before.length)
  ok(!m.moved.length && exists('Documents/App-x/Taxes.pdf') && !/Documents/.test(after), 'DerivedData swapped for a link to Documents as it goes: Documents/App-x stays, nothing of Documents reaches the Trash', { m, after })
  fs.unlinkSync(DD); fs.renameSync(`${DD}-aside`, DD)
  // (What was set aside comes back where it was, for the next look.)
  for (const n of fs.readdirSync(DD).filter((x) => x.startsWith('.bridge-moving-'))) { for (const x of fs.readdirSync(path.join(DD, n))) fs.renameSync(path.join(DD, n, x), path.join(DD, x)); fs.rmdirSync(path.join(DD, n)) }
})

await part('a forged look naming the system\'s, or a cloud drive', async () => {
  // A look made to name MobileSync and com.apple.TCC as an app's leftovers, with their real numbers.
  W('Library/Application Support/com.apple.TCC/TCC.db', 10 * KB)
  const real = (rel) => { const st = fs.lstatSync(path.join(H, rel), { bigint: true }); return { p: `~/${rel}`, size: 1, id: `${st.dev}:${st.ino}`, at: new Date().toISOString() } }
  const forged = { at: new Date().toISOString(), skipped: [], total: 2, regrows: 0, items: [{ id: 'app:x', kind: 'apps', name: 'X', bid: 'com.example.x', size: 2, regrows: false, tick: false, paths: [real('Library/Application Support/MobileSync'), real('Library/Application Support/com.apple.TCC')] }] }
  machine.keep('space-recs', forged)
  const m = await env(BASE, () => sp.trash({ at: forged.at, items: [{ id: 'app:x', paths: forged.items[0].paths.map((p) => p.p) }] }))()
  ok(!m.moved.length && m.failed.length === 2 && exists('Library/Application Support/MobileSync') && exists('Library/Application Support/com.apple.TCC'), 'a look naming MobileSync and com.apple.TCC as an app\'s leftovers: refused at the move too (only names made from that app\'s own bundle id)', m.failed)
  // Downloads in a cloud drive: not looked in, and said.
  const cloud = path.join(H, 'CloudStuff')
  W('CloudStuff/Downloads/Old.dmg', 1100 * KB, 200)
  sp.configure({ cloudOf: (p) => (p === cloud || p.startsWith(cloud + path.sep) ? cloud : null), downloads: () => path.join(cloud, 'Downloads') })
  const r = (await look({ downloads: true })).out
  sp.configure({ cloudOf: () => null, downloads: () => DL })
  ok(!byId(r)['disk-images'] && r.skipped.some((x) => x.id === 'linked' && x.why === 'cloud'), 'Downloads in a cloud drive: not looked in (its files may be stand-ins), and said', r.skipped)
})

await part('Docker, run with nothing of yours', async () => {
  const out = path.join(DIR, 'docker-env.json')
  await look({}, {}, { BRIDGE_TEST_DOCKER_ENV: out })
  const e = JSON.parse(fs.readFileSync(out, 'utf8'))
  ok(e.PATH === '/usr/bin:/bin:/usr/sbin:/sbin' && e.DOCKER_CONFIG && e.HOME === e.DOCKER_CONFIG && Array.isArray(e.inConfig) && !e.inConfig.length && /^unix:\/\//.test(e.DOCKER_HOST || '') && !fs.existsSync(e.DOCKER_CONFIG) && !e.keys.some((k) => /^(SSH_|AWS_|GITHUB|NPM_)/.test(k)), 'docker gets the system\'s PATH, an empty settings folder of its own (gone after), its socket named, and nothing else of yours', e)
})

await part('who may move, and the computer told', async () => {
  const yes = () => true, no = () => false
  const person = (o) => sp.personOf({ window: o.window ? yes : no, held: o.held ? yes : no, phone: () => o.phone || null })({})
  ok(person({ window: true })?.as === 'window' && person({ window: true, held: true }) === null && person({ phone: { name: 'Pocket‮' } })?.name === 'Pocket' && person({}) === null,
    'this computer\'s window (not while an agent has the screen with nobody at it: @screen could press OK), or a proven phone, named (nothing in its name turns text around); nothing else (a program with the key, a forged relay header, a browser tab, another computer)')
  machine.forgetKept()
  const r = (await look()).out
  W('.cargo/registry/cache/index/again.crate', 300 * KB)
  const r2 = (await look()).out
  const cg = byId(r2).cargo
  const m = await env(BASE, () => sp.trash({ at: r2.at, items: [{ id: cg.id, paths: cg.paths.map((p) => p.p) }], here: false, by: { name: 'Pocket', kind: 'phone' } }))()
  ok(m.moved.length && sp.freed()?.last?.by?.name === 'Pocket' && !!r, 'moved from a phone: kept with its name, for the computer\'s windows and Home to say', sp.freed()?.last)
})

await part('the Recycle Bin and the trash programs (read from the code: Windows and older macOS only)', async () => {
  const src = fs.readFileSync(path.join(TEST, '..', 'server', 'files.js'), 'utf8')
  ok(/NukeOnDelete -eq 1\) \{ exit 3 \}/.test(src) && /MaxCapacity/.test(src) && /DriveType -ne 3\) \{ exit 5 \}/.test(src) && /\$env:BRIDGE_TRASH_PATH/.test(src) && !/DeleteFile\(\$\{/.test(src), 'Windows: the Recycle Bin asked first (off for the drive, too small for it, a drive with none: left as it is, said why), the path in the environment')
  ok(/finder: '\/usr\/bin\/osascript'/.test(src) && /gio: \['\/usr\/bin\/gio', '\/bin\/gio'\]/.test(src) && !/run\('osascript'|run\('gio'/.test(src), 'osascript and gio by where the system keeps them, never found on PATH')
})

await part('the server\'s log: never a file\'s name or its folder', async () => {
  const said = warned.filter((l) => l.startsWith('What\'s Using Space:'))
  ok(said.length >= 3 && !said.some((l) => /Old Installer|App-[a-z]\b|Left-b|DerivedData|Downloads|Library|~/.test(l)), 'what couldn\'t go to the Trash or back is in the log without its name or folder (Recommendations says where it is)', said)
})

process.exit(done().fail ? 1 : 0)
