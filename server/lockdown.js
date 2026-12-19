// The built app's server loads only its own code (app-root), before anything else of it loads: the
// app starts it with `--import` this file, and index.js imports it first too. Node looks further for
// a package it doesn't find beside the code: in NODE_PATH, ~/.node_modules, ~/.node_libraries, and
// every parent folder's node_modules (the app's own, /Applications/node_modules, /node_modules). A
// package asked for and missing here (ws's optional bufferutil, say) would then be another program's
// code running inside the server, with its keys. So, on Electron's Node (the built app):
//   - those global folders are made again with HOME (USERPROFILE on Windows) and NODE_PATH empty,
//     then HOME put back for everything else (the agents and terminals the server starts);
//   - anything require() or import resolves to outside app-root is refused, with why;
//   - each file of its own code is held, as it loads, to the copy's list as it was built
//     (app-root.list, which the app hands over from its own archive on a pipe of the server's own,
//     BRIDGE_ROOT_FD, with BRIDGE_ROOT_LIST_SHA256, its hash): one changed since, or not on the list,
//     is refused. The app checks the whole copy before it starts the server; this keeps a file
//     changed after that (the server loads some of its code only when it's first needed) from loading.
//     The processes the server starts on the app's Node (the terminal host, workers) take the list
//     from a file of the server's own (BRIDGE_ROOT_LIST, in a folder only you can open, made each
//     start), held to the same hash. That file is there again whenever one starts (keeper below): a
//     computer's cleaner of temporary files takes it while the server runs for days.
//   - in the Mac app, a server or process of its own without the list doesn't run at all.
// The app runs this from the bytes it checked against the list (desktop/serverflags.js lockdownOf), so
// this file changed on disk is never the one that runs: __BRIDGE_ROOT__ is then the copy's folder.
// From source (Node itself) nothing here applies.
import Module from 'node:module'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

const KEY = Symbol.for('bridge-ai.server-lockdown')
// eslint-disable-next-line no-undef
const ROOT = (() => { const r = typeof __BRIDGE_ROOT__ === 'string' ? __BRIDGE_ROOT__ : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'); try { return fs.realpathSync(r) } catch { return r } })()
// Inside the built Mac app (Bridge AI.app/Contents/Resources/app-root): the list is a must there.
export const inMacApp = (root) => process.platform === 'darwin' && /\.app[\\/]Contents[\\/]Resources[\\/]app-root$/.test(root)

// Whether file is inside root (both real paths).
export function inside(root, file) {
  let real = file
  try { real = fs.realpathSync(file) } catch { /* as given */ }
  const rel = path.relative(root, real)
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel)
}
const refused = (request, where) => Object.assign(new Error(`Bridge AI's server loads only its own code: "${request}" would come from ${where}`), { code: 'ERR_BRIDGE_OUTSIDE' })

// Node's global folders made again with no home and no NODE_PATH (Module._initPaths reads them).
export function noGlobalFolders() {
  const keys = process.platform === 'win32' ? ['USERPROFILE', 'HOME'] : ['HOME']
  const kept = Object.fromEntries(keys.map((k) => [k, process.env[k]]))
  delete process.env.NODE_PATH
  for (const k of keys) process.env[k] = ''
  try { Module._initPaths() } finally { for (const k of keys) { if (kept[k] == null) delete process.env[k]; else process.env[k] = kept[k] } }
}
// Everything resolved from here on, by require() or import, inside root (or one of Node's own).
export function onlyFrom(root) {
  const resolve = Module._resolveFilename
  Module._resolveFilename = function (request, ...rest) {
    const f = resolve.call(this, request, ...rest)
    if (Module.isBuiltin(f) || inside(root, f)) return f
    throw refused(request, f)
  }
  if (typeof Module.registerHooks === 'function') {
    Module.registerHooks({
      resolve(specifier, context, next) {
        const r = next(specifier, context)
        if (!r?.url || r.url.startsWith('node:') || Module.isBuiltin(specifier)) return r
        if (!r.url.startsWith('file:')) throw refused(specifier, r.url)
        const f = fileURLToPath(r.url)
        if (!inside(root, f)) throw refused(specifier, f)
        return r
      },
    })
  }
}

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex')
const changed = (rel, why) => Object.assign(new Error(`Bridge AI's server loads only its own code as it was built: ${rel} ${why}`), { code: 'ERR_BRIDGE_CHANGED' })
// Each file under root loaded from here on (require() or import) held to the list (listText: its
// lines, "<sha256 or bin>\t<chip>\t<path>", as desktop/rootlist.js makes them). Programs ("bin": a
// native addon, .node) are held to the app's own signature as they load (req: the app's code-signing
// requirement, BRIDGE_CODE_REQ; codesign), as the app checked them before it started the server; with
// none (a build signed ad hoc), macOS's own check as it loads them is all. The list is kept for the
// server's own use too (listed: the page it serves is sent only as these bytes, index.js).
const LISTED = Symbol.for('bridge-ai.root-list')
export const listed = () => globalThis[LISTED] || null
export function heldTo(root, listText, { req = null } = {}) {
  const want = new Map()
  for (const line of String(listText).split('\n')) { const [hash, , rel] = line.split('\t'); if (rel) want.set(rel, hash) }
  if (!globalThis[LISTED]) Object.defineProperty(globalThis, LISTED, { value: Object.freeze({ root, hashOf: (rel) => want.get(rel) || null }) })
  const signed = new Map() // file -> true, checked once a run
  const programOk = (f) => {
    if (!req || process.platform !== 'darwin') return true
    if (signed.has(f)) return signed.get(f)
    const r = spawnSync('/usr/bin/codesign', ['--verify', '--strict', '-R', `=${req}`, f], { timeout: 60_000 })
    signed.set(f, r.status === 0)
    return r.status === 0
  }
  const check = (url, source) => {
    if (typeof url !== 'string' || !url.startsWith('file:')) return
    let f = fileURLToPath(url)
    try { f = fs.realpathSync(f) } catch { /* as given */ }
    if (!inside(root, f)) return
    const rel = path.relative(root, f).split(path.sep).join('/')
    const w = want.get(rel)
    if (!w) throw changed(rel, 'isn\'t on the list of its files')
    if (w === 'bin') { if (!programOk(f)) throw changed(rel, 'isn\'t signed as the app is'); return }
    const disk = () => fs.readFileSync(f)
    let ok
    if (source == null) ok = sha256(disk()) === w
    else if (typeof source === 'string') {
      const b = Buffer.from(source)
      ok = sha256(b) === w || sha256(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), b])) === w
    } else ok = sha256(Buffer.from(source.buffer ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength) : source)) === w
    if (!ok) throw changed(rel, 'has changed since it was built')
  }
  if (typeof Module.registerHooks !== 'function') throw changed('(all of it)', 'can\'t be checked as it loads on this Node')
  Module.registerHooks({
    load(url, context, next) {
      const r = next(url, context)
      if (r?.format !== 'builtin') check(url, r?.source)
      return r
    },
  })
  return want.size
}
// The list the app handed over, if it's the one it says (its SHA-256): its text, else it throws.
export function listFrom(file, sha) {
  const text = fs.readFileSync(file, 'utf8')
  if (sha256(text) !== sha) throw changed('app-root.list', 'isn\'t the one the app handed over')
  return text
}

// The list the app handed this server on its pipe (fd), if it's the one it says: its text.
export function listOnFd(fd, sha) {
  const text = fs.readFileSync(fd, 'utf8')
  if (sha256(text) !== sha) throw changed('app-root.list', 'isn\'t the one the app handed over')
  return text
}
// The list kept for the processes this server starts (the terminal host, workers): a file in a folder
// of its own, made for this start, only you can open. Its path, or null.
export function keepForChildren(text) {
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-root-'))
    fs.chmodSync(dir, 0o700)
    const f = path.join(dir, 'app-root.list')
    fs.writeFileSync(f, text, { mode: 0o600, flag: 'wx' })
    return f
  } catch { return null }
}
// The kept list there whenever a process of the server's own starts. A computer's cleaner of
// temporary files takes a file nobody changed for a few days (macOS's each night at 3:35 after 3
// days, Windows' Storage Sense, systemd-tmpfiles), and a server that had run that long then started
// none of its own processes at all: each stopped as it loaded, on a list it couldn't read (the speech
// engine said only "stopped (1): Node.js v24"). Each ask: the file touched, so a cleaner leaves it,
// or, gone (or not the file it was, word for word, or no longer yours), made again in a new folder of its own. Its
// path, or null. (What it says is held to its hash by each process that reads it, whoever made it.)
export function keeper(text, file = null) {
  let at = file
  const size = Buffer.byteLength(text)
  const mine = (st) => !process.getuid || st.uid === process.getuid()
  return () => {
    try {
      const st = fs.lstatSync(at)
      const dir = fs.lstatSync(path.dirname(at))
      // (Its words too, not just its size: one changed by a byte would be refused by every process after.)
      if (st.isFile() && st.size === size && mine(st) && dir.isDirectory() && mine(dir) && fs.readFileSync(at, 'utf8') === text) {
        // (Touched as the file it is, never one a link put there leads to.)
        try { const now = new Date(); fs.lutimesSync(at, now, now) } catch { /* a cleaner may take it sooner */ }
        return at
      }
    } catch { /* gone */ }
    at = keepForChildren(text)
    return at
  }
}
// What paths.js keepRootList asks before it starts one (process.env.BRIDGE_ROOT_LIST is then its path).
const KEPT = Symbol.for('bridge-ai.root-list-kept')

if (process.versions.electron && !globalThis[KEY]) {
  globalThis[KEY] = true
  noGlobalFolders()
  onlyFrom(ROOT)
  const sha = process.env.BRIDGE_ROOT_LIST_SHA256 || ''
  const fd = process.env.BRIDGE_ROOT_FD
  delete process.env.BRIDGE_ROOT_FD
  let text = null
  if (fd && /^\d+$/.test(fd)) {
    text = listOnFd(Number(fd), sha)
    const kept = keepForChildren(text)
    if (kept) process.env.BRIDGE_ROOT_LIST = kept
    else delete process.env.BRIDGE_ROOT_LIST
  } else if (process.env.BRIDGE_ROOT_LIST) text = listFrom(process.env.BRIDGE_ROOT_LIST, sha)
  // Handed the list's hash but no list (it couldn't be kept for it): refused, on every computer, as
  // in the Mac app, never run with nothing held to the list.
  else if (sha) throw changed('app-root.list', 'wasn\'t handed over, so nothing of the server\'s is loaded')
  if (text != null) {
    heldTo(ROOT, text, { req: process.env.BRIDGE_CODE_REQ || null })
    const keep = keeper(text, process.env.BRIDGE_ROOT_LIST || null)
    const again = () => { const f = keep(); if (f) process.env.BRIDGE_ROOT_LIST = f; else delete process.env.BRIDGE_ROOT_LIST; return f }
    Object.defineProperty(globalThis, KEPT, { value: again })
    // (The server's, touched now and then too, for a process started some other way.)
    if (fd) setInterval(again, 6 * 60 * 60 * 1000).unref()
  } else if (inMacApp(ROOT)) throw changed('app-root.list', 'wasn\'t handed over, so nothing of the server\'s is loaded')
}
