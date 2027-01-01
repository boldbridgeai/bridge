// Where things live. The repo holds code only; everything that's yours (settings, routines,
// ideas, the chief of staff's memory, caches) lives in the data folder, ~/.bridge-ai by default
// (set BRIDGE_HOME to move it). Nothing personal ever lands in the repo.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseWithout } from './reserved.js'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const HOME = os.homedir()
export const DATA = path.resolve(process.env.BRIDGE_HOME || path.join(HOME, '.bridge-ai'))
// Where subagents' copies of your folders are (multisubagent.js), outside the data folder (its keys and
// every session's own files): in your cache folder, or beside a data folder moved with BRIDGE_HOME
// (never the shared temp folder).
export const SUBAGENTS = process.env.BRIDGE_HOME ? `${DATA}-subagents`
  : process.platform === 'darwin' ? path.join(HOME, 'Library', 'Caches', 'Bridge AI', 'subagents')
    : process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local'), 'Bridge AI', 'subagents')
      : path.join(process.env.XDG_CACHE_HOME || path.join(HOME, '.cache'), 'bridge-ai', 'subagents')
// The data folder as the server's log says it: ~/.bridge-ai, or that it's a folder of its own, never
// its path (the log's last lines go with a crash report, and where you moved it is yours).
export const DATA_SAID = DATA === path.join(HOME, '.bridge-ai') ? '~/.bridge-ai' : 'a folder of its own (BRIDGE_HOME)'
export const CACHE = path.join(DATA, 'cache')
export const IS_WIN = process.platform === 'win32'
export const IS_MAC = process.platform === 'darwin'

// Inside the desktop app the server runs on the app's own Node (Electron as Node), so nobody
// needs Node installed. NODE says how to run a Node script either way. The flag that makes
// Electron act as Node is dropped from our own environment so programs we start (an agent opening
// VS Code, say) don't inherit it.
export const IN_APP = !!process.versions.electron
// Inside the Mac app (its copy, …/Bridge AI.app/Contents/Resources/app-root).
export const IN_MAC_APP = IS_MAC && /\.app[\\/]Contents[\\/]Resources[\\/]app-root$/.test(ROOT)
// Bridge AI Screen's own tools (bridgekeys, callwatch, bridgecapture): in the Mac app they're inside
// its app (Contents/Helpers/Bridge AI Screen.app/Contents/MacOS), under its seal, and nowhere else;
// from source, native/bin (scripts/calltap.js).
export const screenTool = (name) => (IN_MAC_APP ? path.join(ROOT, '..', '..', 'Helpers', 'Bridge AI Screen.app', 'Contents', 'MacOS', name) : path.join(ROOT, 'native', 'bin', name))
if (IN_APP) delete process.env.ELECTRON_RUN_AS_NODE
export const NODE = { bin: process.execPath, env: IN_APP ? { ELECTRON_RUN_AS_NODE: '1' } : {} }
// What a process of the server's own on the app's Node starts with, as the server does
// (desktop/serverflags.js): SIGUSR1 opening no inspector, and lockdown.js before anything of it, so it
// loads nothing from outside the app's copy. The terminal host (runtime/hostlink.js) starts with them;
// a fork takes the server's own (Node passes them on, as long as no execArgv is given in its place).
// The very lockdown the server was started with (the app's checked bytes, a data: URL), never the
// file as it is now.
export const OWN_NODE_FLAGS = IN_APP ? ['--disable-sigusr1', '--import', (() => { const i = process.execArgv.indexOf('--import'); const v = i >= 0 ? String(process.execArgv[i + 1] || '') : ''; return v.startsWith('data:text/javascript') ? v : pathToFileURL(path.join(ROOT, 'server', 'lockdown.js')).href })()] : []
// Asked just before starting one of those (the speech engine, the natural voice, the terminal host, a
// projects job): the list of the app's files it's held to as it loads (lockdown.js, BRIDGE_ROOT_LIST
// in process.env), there again if a cleaner of temporary files took it while the server ran. Without
// it, the process stops as it loads. From source: nothing to do.
const KEPT_LIST = Symbol.for('bridge-ai.root-list-kept')
export function keepRootList() { try { return globalThis[KEPT_LIST]?.() ?? null } catch { return null } }

// Environment for starting the desktop app or its update installer: drops the server's own internal
// settings (lockdown's list, signing requirement, pipes, Electron's run-as-Node/logging, and on Linux
// proxy settings including NO_PROXY that serverflags adds) so desktop/startgate.js never refuses to
// open the app. Keeps BRIDGE_HOME, BRIDGE_PORT and BRIDGE_TELEMETRY.
const APP_BRIDGE_KEEP = new Set(['BRIDGE_HOME', 'BRIDGE_PORT', 'BRIDGE_TELEMETRY'])
const APP_ENV_DROP = new Set(['ELECTRON_RUN_AS_NODE', 'ELECTRON_ENABLE_LOGGING', 'ELECTRON_LOG_FILE', 'NODE_USE_ENV_PROXY'])
const LINUX_PROXY_DROP = new Set(['http_proxy', 'https_proxy', 'all_proxy', 'no_proxy'])
export function cleanAppEnv(base = process.env, extra = {}, { platform = process.platform } = {}) {
  const out = {}
  for (const [k, v] of Object.entries(base || {})) {
    if (v == null) continue
    if (APP_ENV_DROP.has(k)) continue
    if (k.startsWith('BRIDGE_') && !APP_BRIDGE_KEEP.has(k)) continue
    if (platform === 'linux' && LINUX_PROXY_DROP.has(k.toLowerCase())) continue
    out[k] = v
  }
  for (const [k, v] of Object.entries(extra || {})) {
    if (v == null) delete out[k]
    else out[k] = v
  }
  return out
}

export const expand = (p) => (typeof p === 'string' && p.startsWith('~') ? path.join(HOME, p.slice(1)) : p)
export const dataFile = (...parts) => path.join(DATA, ...parts)
export const cacheFile = (...parts) => path.join(CACHE, ...parts)
export const ensureDir = (dir) => { fs.mkdirSync(dir, { recursive: true }); return dir }
// The data folder is yours alone (meeting recordings, transcripts, notes and logs are in it): made, and
// kept, readable by you only, whatever the umask, so another user on a shared computer or a container
// host can't read it. (Windows keeps a profile's folders to its user already.)
export function ownDataFolder(dir = DATA) {
  try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }) } catch { /* said where it's used */ }
  if (process.platform !== 'win32') try { if ((fs.statSync(dir).mode & 0o077) !== 0) fs.chmodSync(dir, 0o700) } catch { /* not ours to change */ }
}

// A file put in another's place, tried again briefly where it's refused for a moment (see below).
export function replaceFile(from, to) {
  for (const wait of [15, 30, 60, 120, null]) {
    try { fs.renameSync(from, to); return } catch (e) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e
      if (wait) pause(wait)
    }
  }
  fs.copyFileSync(from, to)
  fs.rmSync(from, { force: true })
}
// What a save cut off part way left beside its file, in a folder: gone (as Bridge AI starts, when nothing
// is being saved there). It has the words of what it was to be.
export function sweepSaves(dir) {
  let l = []
  try { l = fs.readdirSync(dir).filter((n) => /\.\d+-[0-9a-z]+\.tmp$/.test(n)) } catch { /* no such folder */ }
  for (const n of l) try { fs.rmSync(path.join(dir, n), { force: true }) } catch { /* the next time */ }
  return l.length
}

// Saves a file whole or not at all: written next to it, flushed to disk and renamed over it, so a
// crash or a power cut leaves the last save or this one, never half of each. mode: as
// writeFileSync's (0o600 for a file with keys or tokens); without one, the file keeps the mode it
// has. A rename onto a file another program has open (on Windows: an antivirus scan, a backup, an
// editor) can be refused for a moment: it's tried again briefly, then written in place as before.
// A file that's a link (to a dotfiles folder, say) stays one: the file it leads to is replaced.
let saves = 0
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
export function writeFileAtomic(to, data, { mode } = {}) {
  let file = to
  try { file = fs.realpathSync(to) } catch { /* a new file */ }
  let keep = mode
  if (keep == null) { try { keep = fs.statSync(file).mode & 0o777 } catch { /* a new file */ } }
  const tmp = `${file}.${process.pid}-${(saves++).toString(36)}.tmp`
  let fd = null
  try {
    fd = fs.openSync(tmp, 'w', keep ?? 0o666)
    if (keep != null && !IS_WIN) fs.fchmodSync(fd, keep) // exactly, whatever the umask
    fs.writeFileSync(fd, data)
    fs.fsyncSync(fd)
    fs.closeSync(fd)
    fd = null
    for (const wait of [15, 30, 60, 120, null]) {
      try { fs.renameSync(tmp, file); return } catch (e) {
        if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e
        if (wait) { pause(wait); continue }
        fs.writeFileSync(file, data, keep == null ? undefined : { mode: keep })
        fs.rmSync(tmp, { force: true })
      }
    }
  } catch (e) {
    if (fd != null) try { fs.closeSync(fd) } catch { /* closed */ }
    try { fs.rmSync(tmp, { force: true }) } catch { /* not there */ }
    throw e
  }
}

const readJSON = (file) => { try { return parseWithout(fs.readFileSync(file, 'utf8')) } catch { return {} } }

// Out of Beta Features in 3.22.0, each a setting in its own place now: Home (home.on), Scheduled
// Routines (routines.on), Meeting Insights (meetings.insights), Bridge AI as an MCP Server
// (mcpServer.on) and Tidy What I Say (dictation.tidy). And in 3.23.1: Usage Across Every Provider
// (usage.everywhere), Answers in AI Assist (meetings.answers), Speakers From the Call's Video
// (meetings.callVideo), Remote Screen and Preview (remoteScreen.on) and Share Links (shareLinks.on).
// And later Bots (bots.on; its Beta Features switch was slack-bot), in its own section of Settings.
// A Beta Features switch for one (trials.<id>), in a settings file from before or sent by a page or a
// backup from before, is that setting as it was left: on stays on, off stays off. Tidy What I Say's
// Beta off leaves tidying off whatever its own switch said (it wasn't tidying); on leaves its own
// switch as it was. One never set takes the setting's default (index.js FEATURES). The Beta Features
// switch itself goes: what's saved is the setting.
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})
export const OUT_OF_BETA = {
  home: (s, on) => ({ home: { ...obj(s.home), on } }),
  routines: (s, on) => ({ routines: { ...obj(s.routines), on } }),
  'meeting-insights': (s, on) => ({ meetings: { ...obj(s.meetings), insights: on } }),
  'mcp-server': (s, on) => ({ mcpServer: { ...obj(s.mcpServer), on } }),
  'dictation-cleanup': (s, on) => (on ? {} : { dictation: { ...obj(s.dictation), tidy: false } }),
  'usage-everywhere': (s, on) => ({ usage: { ...obj(s.usage), everywhere: on } }),
  'assist-answers': (s, on) => ({ meetings: { ...obj(s.meetings), answers: on } }),
  'call-video': (s, on) => ({ meetings: { ...obj(s.meetings), callVideo: on } }),
  'remote-screen': (s, on) => ({ remoteScreen: { ...obj(s.remoteScreen), on } }),
  'share-links': (s, on) => ({ shareLinks: { ...obj(s.shareLinks), on } }),
  'slack-bot': (s, on) => ({ bots: { ...obj(s.bots), on } }),
}
// The settings with those switches made into theirs: the same object when there are none.
export function outOfBeta(s) {
  const was = s?.trials
  if (!was || typeof was !== 'object' || Array.isArray(was)) return s
  const ids = Object.keys(OUT_OF_BETA).filter((id) => id in was)
  if (!ids.length) return s
  let next = { ...s }
  for (const id of ids) if (typeof was[id] === 'boolean') next = { ...next, ...OUT_OF_BETA[id](next, was[id]) }
  const rest = Object.fromEntries(Object.entries(was).filter(([k]) => !ids.includes(k)))
  if (Object.keys(rest).length) next.trials = rest
  else delete next.trials
  return next
}

// Defaults from the repo, then your settings: ~/.bridge-ai/config.json (and config.local.json
// next to the code, for people who prefer keeping it there; it's gitignored).
export function loadConfig() {
  const yours = outOfBeta({ ...readJSON(dataFile('config.json')), ...readJSON(path.join(ROOT, 'config.local.json')) })
  // Show more models was saved as chinaModels before 3.0.1: one saved that way still counts.
  if (yours.moreModels === undefined && yours.chinaModels !== undefined) yours.moreModels = yours.chinaModels
  const example = readJSON(path.join(ROOT, 'config.example.json'))
  const merged = { ...example, ...yours }
  // A beta feature on to start with (config.example.json's trials) stays on beside the ones you
  // turned on, until you turn it off.
  if (example.trials && yours.trials && typeof yours.trials === 'object') merged.trials = { ...example.trials, ...yours.trials }
  if (process.env.BRIDGE_PORT) merged.port = Number(process.env.BRIDGE_PORT)
  // Only for a container whose port is published to 127.0.0.1 on its machine (docker-compose.yml):
  // there the server has to listen on the container's own network to be reached at all.
  if (process.env.BRIDGE_HOST) merged.host = process.env.BRIDGE_HOST
  return merged
}

// A program installed by npm in this repo (ccusage, quota-axi). Windows names it <bin>.cmd.
export const localBin = (name) => path.join(ROOT, 'node_modules', '.bin', IS_WIN ? `${name}.cmd` : name)

// A Homebrew install, typed into a terminal tab. Homebrew now stops before installing anything
// that brings other packages along ("Do you want to proceed with the installation? [y/n]"), and in
// a Setup tab nobody is looking at, that waits forever. HOMEBREW_NO_ASK says go ahead; an older
// Homebrew ignores it, where its --yes flag would be refused. brew: as the caller quotes it.
export const brewInstall = (brew, pkgs) => `HOMEBREW_NO_ASK=1 ${brew} install ${pkgs}`

// A `node` command for computers without Node, for the tools Bridge AI runs that expect one (the
// chief of staff's `bridge` helper, usage stats). It goes at the END of PATH, so an installed Node
// always wins. Only inside the desktop app; returns null otherwise.
let shimDir = null
export function nodeShimDir() {
  if (!IN_APP) return null
  if (shimDir) return shimDir
  const dir = ensureDir(cacheFile('node'))
  if (IS_WIN) fs.writeFileSync(path.join(dir, 'node.cmd'), `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${process.execPath}" %*\r\n`)
  else fs.writeFileSync(path.join(dir, 'node'), `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "${process.execPath}" "$@"\n`, { mode: 0o755 })
  return (shimDir = dir)
}
// Node.js that Bridge AI installed for you (nodejs.js), when the computer has none of its own: after
// your PATH, before the shim. The shim always goes last, also when Node.js was installed while
// Bridge AI ran: a PATH read then already has the shim, and Node.js went after it, so tools found
// npx in Node.js's folder but ran on the shim.
export const OWN_NODE = dataFile('tools', 'node')
const ownNodeBin = () => { const d = path.join(OWN_NODE, 'bin'); return fs.existsSync(path.join(d, IS_WIN ? 'node.exe' : 'node')) ? d : null }
export const withNodeShim = (PATH = '') => {
  const shim = nodeShimDir()
  const dirs = PATH.split(path.delimiter).filter((d) => d && d !== shim)
  const own = ownNodeBin()
  return [...dirs, ...(own && !dirs.includes(own) ? [own] : []), shim].filter(Boolean).join(path.delimiter)
}
if (IN_APP) process.env.PATH = withNodeShim(process.env.PATH)

// A name as a disk that ignores case and Unicode's forms takes it (a Mac's: ſecrets is secrets, the
// Kelvin sign is k, and both ß and ẞ are ss), to compare two by. Never one to open a file with.
export const asDisk = (name) => String(name).normalize('NFD').toLowerCase().toUpperCase().toLowerCase().normalize('NFC')
