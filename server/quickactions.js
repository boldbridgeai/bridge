// Bridge AI's tools in Finder's right-click menu, under Quick Actions (Settings › You › On This Mac ›
// Quick Actions in Finder): each one a small Quick Action of Bridge AI's own in your Services folder
// (~/Library/Services), put there only when you turn them on, here or on your phone, made again as
// Bridge AI starts (where it is, and its data folder, may have moved), and taken away when you turn
// them off. Only the ones this computer can run (a tool that isn't offered here has none), each shown
// only for the files it takes (Finder asks it: PDFs, pictures).
//
// Picked in Finder, one leaves a note in Bridge AI's data folder (finder/: this install's key, the
// tool and the files, NUL apart), and opens Bridge AI when its server doesn't answer. Bridge AI takes
// each note as it comes (and any left while it was closed, as it starts): the tool runs on the files
// at once, door finder, its new file beside them and a notification saying so or why not
// (desktop/toolprogress.js); one that asks something first (Add Password…, with its …), and a merge
// of files from more than one folder, waits as its form in Bridge AI, with a notification that brings
// it forward. What couldn't start (the files a tool doesn't take, Quick Actions turned off) is said
// in a notification too (tellApp: finder).
//
// A note is a request from whatever wrote it, not from a person: it runs only the tools listed here,
// never one only a person starts, and only with this install's key (finder-key in the data folder,
// readable by you alone, made anew each time the Quick Actions are made, and in each of them; the one
// before is taken for a minute more, for one picked as they were being made again, but not once
// they're turned on afresh). One without it is said too, never by what it asked for. A note is
// taken away before it's read (one that can't be, an immutable file, is never run, so never run
// twice), read only if it's a file of its own (not a link or a pipe), and at most 10 are taken a
// minute (of those with the key): the rest are let go, said once.
//
// Nothing here needs a permission: writing to your own Services folder asks nothing of macOS, and a
// Quick Action only passes the paths Finder gave it. macOS may ask once about the folder the files
// are in when Bridge AI first reads one there, as for any file you give it.
//
// A test's own Services folder: BRIDGE_SERVICES_DIR. macOS's list of Services is told to look again
// (pbs -update) only for the real Services folder of whoever is signed in (a test's home is its own,
// so never), or by a test's stand-in (BRIDGE_PBS).
//
// configure({ data, app, port, offered, run, tellApp, on, toolsOn, counted }): the data folder; the
// Bridge AI app (its .app, null from code); the port its server answers on; offered(): the tools this
// computer runs now (the catalog's ids); run(job): tools.run; tellApp(event, data): the app's own
// feed; on(): whether Quick Actions are on, toolsOn(): Tools (settings); counted(name).
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { TOOLS } from '../src/tools.js'

const IS_MAC = process.platform === 'darwin'
// [tool, its name in Finder, the kinds of file it's shown for, Automator's word for them, asks first]
export const QUICK = [
  ['pdf-compress', 'Compress PDF', ['com.adobe.pdf'], 'PDF'],
  ['pdf-merge', 'Merge PDFs', ['com.adobe.pdf'], 'PDF'],
  ['pdf-searchable', 'Make Searchable', ['com.adobe.pdf'], 'PDF'],
  ['pdf-protect', 'Add Password…', ['com.adobe.pdf'], 'PDF', true],
  ['pdf-redact', 'Black Out Text…', ['com.adobe.pdf'], 'PDF', true],
  ['text-extract', 'Extract Text', ['com.adobe.pdf', 'public.image'], null],
  ['img-convert', 'Convert Pictures…', ['public.image'], 'image', true],
  ['img-compress', 'Compress Pictures', ['public.image'], 'image'],
  ['img-cutout', 'Remove Background', ['public.image'], 'image'],
  ['images-to-pdf', 'Pictures to PDF', ['public.image'], 'image'],
].map(([tool, name, types, kind, asks = false]) => ({ tool, name, types, kind, asks }))
const MOST_FILES = 200
const MOST_A_MINUTE = 10
const SAID_A_MINUTE = 5
const KEY_BEFORE_MS = 60_000
const ID = 'dev.bridge-ai.quick-action.'

let deps = { data: null, app: () => null, port: () => 7420, offered: async () => [], run: null, tellApp: () => {}, on: () => false, toolsOn: () => true, counted: () => {} }
export function configure(d) { deps = { ...deps, ...d } }
export const servicesDir = () => process.env.BRIDGE_SERVICES_DIR || path.join(os.homedir(), 'Library', 'Services')
export const inbox = () => path.join(deps.data, 'finder')
const lastFile = () => path.join(deps.data, 'finder-last.json')
const keyFile = () => path.join(deps.data, 'finder-key')
export const keyNow = () => { try { return fs.readFileSync(keyFile(), 'utf8').trim() } catch { return '' } }
// A new key, as the Quick Actions are made: 32 random bytes, readable by you alone.
function newKey() {
  const k = crypto.randomBytes(32).toString('hex')
  fs.writeFileSync(keyFile(), k, { mode: 0o600 })
  fs.chmodSync(keyFile(), 0o600)
  return k
}
// The keys before it that are still taken: { key, until } (Infinity while they're being made again).
let before = []
const bundleOf = (q) => path.join(servicesDir(), `Bridge AI – ${q.name.replace(/…$/, '')}.workflow`)

// ---------- The Quick Actions ----------
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const sh = (s) => `'${String(s).replace(/'/g, "'\\''")}'`
const plist = (body) => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${body}\n</plist>\n`
// What runs in Finder: the note, then Bridge AI opened (in the background) if its server doesn't
// answer. A plain sentence on stderr and exit 1 is what Finder shows when it can't.
export function script(q, { data = deps.data, app = deps.app?.(), port = deps.port?.(), key = keyNow() } = {}) {
  const dir = path.join(data, 'finder')
  return [
    '# Bridge AI: ' + q.name.replace(/…$/, '') + ', on the files picked in Finder. Bridge AI made this (Settings › You ›',
    '# On This Mac › Quick Actions in Finder) and takes it away when that\'s turned off.',
    `inbox=${sh(dir)}`,
    `[ -d "$inbox" ] || { echo "Bridge AI isn't set up on this Mac any more: remove its Quick Actions in Finder › Quick Actions › Customize." >&2; exit 1; }`,
    'note="$inbox/$(date +%s)-$$-$RANDOM"',
    `print -rN -- ${sh(key)} ${sh(q.tool)} "$@" > "$note.part" && mv -f "$note.part" "$note.ask" || { rm -f "$note.part"; echo "Bridge AI couldn't be asked: its data folder can't be written." >&2; exit 1; }`,
    ...(app ? [`/usr/bin/curl -fsS -m 2 -o /dev/null http://127.0.0.1:${Number(port) || 7420}/api/health 2>/dev/null || open -g -a ${sh(app)} || { echo "Bridge AI couldn't be opened. Open it, and it does what you picked." >&2; exit 1; }`] : []),
    'exit 0',
  ].join('\n')
}
// Its Info.plist (what Finder lists it as, and for which files) and its document.wflow (Automator's:
// one Run Shell Script, the files as its arguments).
export function bundleFiles(q, o = {}) {
  const types = q.types.map((t) => `\t\t\t\t<string>${t}</string>`).join('\n')
  const info = plist(`<dict>
\t<key>CFBundleDevelopmentRegion</key>
\t<string>en_US</string>
\t<key>CFBundleIdentifier</key>
\t<string>${ID}${q.tool}</string>
\t<key>CFBundleName</key>
\t<string>${xml(q.name)}</string>
\t<key>CFBundleShortVersionString</key>
\t<string>1.0</string>
\t<key>NSServices</key>
\t<array>
\t\t<dict>
\t\t\t<key>NSBackgroundColorName</key>
\t\t\t<string>background</string>
\t\t\t<key>NSIconName</key>
\t\t\t<string>NSActionTemplate</string>
\t\t\t<key>NSMenuItem</key>
\t\t\t<dict>
\t\t\t\t<key>default</key>
\t\t\t\t<string>${xml(q.name)}</string>
\t\t\t</dict>
\t\t\t<key>NSMessage</key>
\t\t\t<string>runWorkflowAsService</string>
\t\t\t<key>NSRequiredContext</key>
\t\t\t<dict>
\t\t\t\t<key>NSApplicationIdentifier</key>
\t\t\t\t<string>com.apple.finder</string>
\t\t\t</dict>
\t\t\t<key>NSSendFileTypes</key>
\t\t\t<array>
${types}
\t\t\t</array>
\t\t</dict>
\t</array>
</dict>`)
  const input = `com.apple.Automator.fileSystemObject${q.kind ? `.${q.kind}` : ''}`
  const uuid = () => crypto.randomUUID().toUpperCase()
  const doc = plist(`<dict>
\t<key>AMApplicationBuild</key>
\t<string>528</string>
\t<key>AMApplicationVersion</key>
\t<string>2.10</string>
\t<key>AMDocumentVersion</key>
\t<string>2</string>
\t<key>actions</key>
\t<array>
\t\t<dict>
\t\t\t<key>action</key>
\t\t\t<dict>
\t\t\t\t<key>AMAccepts</key>
\t\t\t\t<dict>
\t\t\t\t\t<key>Container</key>
\t\t\t\t\t<string>List</string>
\t\t\t\t\t<key>Optional</key>
\t\t\t\t\t<true/>
\t\t\t\t\t<key>Types</key>
\t\t\t\t\t<array>
\t\t\t\t\t\t<string>com.apple.cocoa.string</string>
\t\t\t\t\t</array>
\t\t\t\t</dict>
\t\t\t\t<key>AMActionVersion</key>
\t\t\t\t<string>2.0.3</string>
\t\t\t\t<key>AMApplication</key>
\t\t\t\t<array>
\t\t\t\t\t<string>Automator</string>
\t\t\t\t</array>
\t\t\t\t<key>AMParameterProperties</key>
\t\t\t\t<dict>
\t\t\t\t\t<key>COMMAND_STRING</key>
\t\t\t\t\t<dict/>
\t\t\t\t\t<key>CheckedForUserDefaultShell</key>
\t\t\t\t\t<dict/>
\t\t\t\t\t<key>inputMethod</key>
\t\t\t\t\t<dict/>
\t\t\t\t\t<key>shell</key>
\t\t\t\t\t<dict/>
\t\t\t\t\t<key>source</key>
\t\t\t\t\t<dict/>
\t\t\t\t</dict>
\t\t\t\t<key>AMProvides</key>
\t\t\t\t<dict>
\t\t\t\t\t<key>Container</key>
\t\t\t\t\t<string>List</string>
\t\t\t\t\t<key>Types</key>
\t\t\t\t\t<array>
\t\t\t\t\t\t<string>com.apple.cocoa.string</string>
\t\t\t\t\t</array>
\t\t\t\t</dict>
\t\t\t\t<key>ActionBundlePath</key>
\t\t\t\t<string>/System/Library/Automator/Run Shell Script.action</string>
\t\t\t\t<key>ActionName</key>
\t\t\t\t<string>Run Shell Script</string>
\t\t\t\t<key>ActionParameters</key>
\t\t\t\t<dict>
\t\t\t\t\t<key>COMMAND_STRING</key>
\t\t\t\t\t<string>${xml(script(q, o))}</string>
\t\t\t\t\t<key>CheckedForUserDefaultShell</key>
\t\t\t\t\t<true/>
\t\t\t\t\t<key>inputMethod</key>
\t\t\t\t\t<integer>1</integer>
\t\t\t\t\t<key>shell</key>
\t\t\t\t\t<string>/bin/zsh</string>
\t\t\t\t\t<key>source</key>
\t\t\t\t\t<string></string>
\t\t\t\t</dict>
\t\t\t\t<key>BundleIdentifier</key>
\t\t\t\t<string>com.apple.RunShellScript</string>
\t\t\t\t<key>CFBundleVersion</key>
\t\t\t\t<string>2.0.3</string>
\t\t\t\t<key>CanShowSelectedItemsWhenRun</key>
\t\t\t\t<false/>
\t\t\t\t<key>CanShowWhenRun</key>
\t\t\t\t<true/>
\t\t\t\t<key>Category</key>
\t\t\t\t<array>
\t\t\t\t\t<string>AMCategoryUtilities</string>
\t\t\t\t</array>
\t\t\t\t<key>Class Name</key>
\t\t\t\t<string>RunShellScriptAction</string>
\t\t\t\t<key>InputUUID</key>
\t\t\t\t<string>${uuid()}</string>
\t\t\t\t<key>Keywords</key>
\t\t\t\t<array>
\t\t\t\t\t<string>Shell</string>
\t\t\t\t\t<string>Script</string>
\t\t\t\t\t<string>Command</string>
\t\t\t\t\t<string>Run</string>
\t\t\t\t\t<string>Unix</string>
\t\t\t\t</array>
\t\t\t\t<key>OutputUUID</key>
\t\t\t\t<string>${uuid()}</string>
\t\t\t\t<key>UUID</key>
\t\t\t\t<string>${uuid()}</string>
\t\t\t\t<key>UnlocalizedApplications</key>
\t\t\t\t<array>
\t\t\t\t\t<string>Automator</string>
\t\t\t\t</array>
\t\t\t\t<key>arguments</key>
\t\t\t\t<dict/>
\t\t\t\t<key>isViewVisible</key>
\t\t\t\t<integer>1</integer>
\t\t\t</dict>
\t\t\t<key>isViewVisible</key>
\t\t\t<integer>1</integer>
\t\t</dict>
\t</array>
\t<key>connectors</key>
\t<dict/>
\t<key>workflowMetaData</key>
\t<dict>
\t\t<key>applicationBundleID</key>
\t\t<string>com.apple.finder</string>
\t\t<key>applicationBundleIDsByPath</key>
\t\t<dict>
\t\t\t<key>/System/Library/CoreServices/Finder.app</key>
\t\t\t<string>com.apple.finder</string>
\t\t</dict>
\t\t<key>applicationPath</key>
\t\t<string>/System/Library/CoreServices/Finder.app</string>
\t\t<key>applicationPaths</key>
\t\t<array>
\t\t\t<string>/System/Library/CoreServices/Finder.app</string>
\t\t</array>
\t\t<key>inputTypeIdentifier</key>
\t\t<string>${input}</string>
\t\t<key>outputTypeIdentifier</key>
\t\t<string>com.apple.Automator.nothing</string>
\t\t<key>presentationMode</key>
\t\t<integer>15</integer>
\t\t<key>processesInput</key>
\t\t<false/>
\t\t<key>serviceApplicationBundleID</key>
\t\t<string>com.apple.finder</string>
\t\t<key>serviceApplicationPath</key>
\t\t<string>/System/Library/CoreServices/Finder.app</string>
\t\t<key>serviceInputTypeIdentifier</key>
\t\t<string>${input}</string>
\t\t<key>serviceOutputTypeIdentifier</key>
\t\t<string>com.apple.Automator.nothing</string>
\t\t<key>serviceProcessesInput</key>
\t\t<false/>
\t\t<key>systemImageName</key>
\t\t<string>NSActionTemplate</string>
\t\t<key>useAutomaticInputType</key>
\t\t<false/>
\t\t<key>workflowTypeIdentifier</key>
\t\t<string>com.apple.Automator.servicesMenu</string>
\t</dict>
</dict>`)
  return { info, doc }
}
// Whether a bundle there is one of Bridge AI's own (its id says so): only those are ever changed or
// taken away; one of yours by the same name is left as it is.
const ours = (bundle) => { try { return fs.readFileSync(path.join(bundle, 'Contents', 'Info.plist'), 'utf8').includes(`<string>${ID}`) } catch { return false } }
const there = (bundle) => fs.existsSync(bundle)

// macOS's list of Services, told to look again: only the real Services folder of whoever is signed
// in (never a test's), or a test's stand-in.
function refresh() {
  const pbs = process.env.BRIDGE_PBS || (!process.env.BRIDGE_SERVICES_DIR && os.homedir() === os.userInfo().homedir ? '/System/Library/CoreServices/pbs' : null)
  if (!IS_MAC || !pbs) return
  execFile(pbs, ['-update'], { timeout: 15000 }, () => {})
}

// The ones this computer runs now, made (again) in the Services folder; any of Bridge AI's own for a
// tool it doesn't run any more taken away. What couldn't be written is said. fresh: turned on just
// now, not made again: no key from before is taken.
export async function install({ fresh = false } = {}) {
  if (!IS_MAC) throw Object.assign(new Error('Quick Actions are a Mac\'s, in Finder.'), { status: 400 })
  const offered = new Set(await deps.offered())
  fs.mkdirSync(inbox(), { recursive: true })
  const was = keyNow()
  before = fresh ? [] : [...before.filter((x) => Date.now() < x.until), ...(was ? [{ key: was, until: Infinity }] : [])]
  try { await make(newKey(), offered) } finally {
    const until = Date.now() + KEY_BEFORE_MS
    before = before.map((x) => (x.until === Infinity ? { ...x, until } : x))
  }
  refresh()
}
async function make(key, offered) {
  const dir = servicesDir()
  await fsp.mkdir(dir, { recursive: true })
  for (const q of QUICK) {
    const b = bundleOf(q)
    if (there(b) && !ours(b)) continue
    if (!offered.has(q.tool)) { if (there(b)) await fsp.rm(b, { recursive: true, force: true }); continue }
    const { info, doc } = bundleFiles(q, { key })
    const tmp = `${b}.part`
    await fsp.rm(tmp, { recursive: true, force: true })
    await fsp.mkdir(path.join(tmp, 'Contents', 'Resources'), { recursive: true })
    await fsp.writeFile(path.join(tmp, 'Contents', 'Info.plist'), info)
    await fsp.writeFile(path.join(tmp, 'Contents', 'Resources', 'document.wflow'), doc)
    await fsp.rm(b, { recursive: true, force: true })
    await fsp.rename(tmp, b)
  }
}
// Every one of Bridge AI's own taken away (one of yours by the same name left).
export async function uninstall() {
  for (const q of QUICK) { const b = bundleOf(q); if (there(b) && ours(b)) await fsp.rm(b, { recursive: true, force: true }) }
  refresh()
}

// ---------- The notes Finder leaves ----------
const last = () => { try { return JSON.parse(fs.readFileSync(lastFile(), 'utf8')) } catch { return null } }
const note = (x) => { try { fs.writeFileSync(lastFile(), JSON.stringify({ at: new Date().toISOString(), ...x })) } catch { /* a read-only data folder */ } }
// A note claimed and read: the key it carries, the tool and the files (absolute paths, at most 200),
// or null for one that isn't a Quick Action's (a link, a pipe, not yours). Taken away (renamed out of
// the way) before it's read: one that can't be, never run, so never run twice.
async function read(file) {
  const taken = `${file}.taken`
  try { await fsp.rename(file, taken) } catch { return null }
  let raw = null
  const h = await fsp.open(taken, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0)).catch(() => null)
  try {
    const st = h && await h.stat()
    if (st?.isFile() && (typeof process.getuid !== 'function' || st.uid === process.getuid())) {
      const n = Math.min(st.size, 512 * 1024)
      const buf = Buffer.alloc(n)
      const { bytesRead } = await h.read(buf, 0, n, 0)
      raw = buf.subarray(0, bytesRead)
    }
  } catch { raw = null } finally { await h?.close().catch(() => {}) }
  await fsp.rm(taken, { force: true }).catch(() => {})
  if (!raw) return null
  const [key, tool, ...rest] = raw.toString('utf8').split('\0').filter(Boolean)
  const files = [...new Set(rest.filter((p) => p && path.isAbsolute(p)))].slice(0, MOST_FILES)
  return tool ? { key, tool, files } : null
}
const sameKey = (a, b) => !!a && !!b && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))
const goodKey = (k) => sameKey(k, keyNow()) || before.some((x) => Date.now() < x.until && sameKey(k, x.key))
// At most 10 notes taken a minute (more: let go, said once in that minute).
const taken = []
const refused = [] // ones without the key, said
let saidMany = 0
const tooMany = (list = taken, most = MOST_A_MINUTE) => {
  const now = Date.now()
  while (list.length && now - list[0] > 60_000) list.shift()
  if (list.length >= most) return true
  list.push(now)
  return false
}
// What a Quick Action asked for: its tool on the files, or its form with them.
async function take(file) {
  const n = await read(file)
  if (!n) return
  if (!goodKey(n.key)) {
    console.log('Quick Actions: a note without this install\'s key was let go, not run.')
    note({ tool: null, name: 'A Quick Action', files: n.files.length, error: 'It was from before Bridge AI last set them up, so it didn\'t run. Pick it again.' })
    // (Anything could have left it: said a few times a minute at most, and nothing of what's in it.)
    if (!tooMany(refused, SAID_A_MINUTE)) deps.tellApp('finder', { said: { title: 'A Quick Action didn\'t run', body: 'It was from before Bridge AI last set them up. Pick it again in Finder.' } })
    return
  }
  if (tooMany()) {
    if (Date.now() - saidMany > 60_000) { saidMany = Date.now(); deps.tellApp('finder', { said: { title: 'Bridge AI\'s Quick Actions', body: 'Too many Quick Actions at once: Bridge AI let the rest go. Pick them again in a minute.' } }) }
    return
  }
  const q = QUICK.find((x) => x.tool === n.tool)
  const name = q?.name.replace(/…$/, '') || 'That Quick Action'
  const say = (body) => { deps.tellApp('finder', { said: { title: `${name} couldn't start`, body } }); note({ tool: n.tool, name, files: n.files.length, error: body }) }
  if (!q) return say('It isn\'t one of Bridge AI\'s Quick Actions.')
  if (!deps.on()) return say('Bridge AI\'s Quick Actions are turned off. Turn them on in Settings › You › On This Mac.')
  if (!deps.toolsOn()) return say('Tools are turned off in Bridge AI. Turn them on in Settings › You.')
  if (!n.files.length) return say('Finder gave it no files.')
  if (!(await deps.offered()).includes(q.tool)) return say(`${name} can't run on this computer.`)
  deps.counted('mac.quick.used')
  // (Files made into one from more than one folder: its form, to look at first, never by itself.)
  const join = TOOLS.find((t) => t.id === q.tool)?.files === 'join' && new Set(n.files.map((f) => path.dirname(f))).size > 1
  if (q.asks || join) {
    deps.tellApp('finder', { tool: q.tool, name, files: n.files.map((f) => ({ file: f, name: path.basename(f) })) })
    return note({ tool: q.tool, name, files: n.files.length, form: true })
  }
  try {
    const j = await deps.run({ tool: q.tool, inputs: n.files.map((f) => ({ file: f })), opts: {}, door: 'finder', here: true }, { wait: 0 })
    note({ tool: q.tool, name, files: n.files.length, job: j.id })
  } catch (e) { say(`${e.message}${e.fix ? ` ${e.fix}` : ''}`) }
}
let watcher = null
let taking = Promise.resolve()
// Every note there now, in the order they came, one at a time.
export function sweep() {
  taking = taking.then(async () => {
    const all = (await fsp.readdir(inbox()).catch(() => [])).filter((f) => f.endsWith('.ask')).sort()
    for (const f of all) await take(path.join(inbox(), f)).catch(() => {})
  })
  return taking
}
// Watched while Bridge AI runs (and swept as it starts): a note is taken as it lands.
export function watch() {
  if (!IS_MAC || watcher) return
  try { fs.mkdirSync(inbox(), { recursive: true }) } catch { return }
  try { watcher = fs.watch(inbox(), () => sweep()) } catch { watcher = null }
  sweep()
}
export function unwatch() { watcher?.close(); watcher = null }

// ---------- What Settings shows ----------
// { can, app, tools, on, list: [{ tool, name, there }], missing, last }: whether they can be added
// here (a Mac; app: with Bridge AI's app to open, from code only while it runs; tools: Tools on),
// whether they're on, each one
// this computer runs and whether it's in the Services folder now, how many of those are gone (taken
// out in Finder, or never made), and the last one used.
export async function status() {
  if (!IS_MAC) return null
  const offered = new Set(await deps.offered())
  const list = QUICK.filter((q) => offered.has(q.tool)).map((q) => ({ tool: q.tool, name: q.name, there: there(bundleOf(q)) && ours(bundleOf(q)) }))
  const on = !!deps.on()
  return { can: true, app: !!deps.app?.(), tools: !!deps.toolsOn(), on, list, missing: on ? list.filter((x) => !x.there).length : 0, last: last() }
}
