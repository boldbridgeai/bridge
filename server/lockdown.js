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
//     (app-root.list, which the app hands over from its own archive: BRIDGE_ROOT_LIST, a file, and
//     BRIDGE_ROOT_LIST_SHA256, its hash, which the file must have): one changed since, or not on the
//     list, is refused. The app checks the whole copy before it starts the server; this keeps a file
//     changed after that (the server loads some of its code only when it's first needed) from loading.
// From source (Node itself) nothing here applies.
import Module from 'node:module'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const KEY = Symbol.for('bridge-ai.server-lockdown')
const ROOT = (() => { const r = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'); try { return fs.realpathSync(r) } catch { return r } })()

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
// lines, "<sha256 or bin>\t<chip>\t<path>", as desktop/rootlist.js makes them). Programs ("bin") are
// held to the app's signature instead (codesig.js, and macOS as it loads them).
export function heldTo(root, listText) {
  const want = new Map()
  for (const line of String(listText).split('\n')) { const [hash, , rel] = line.split('\t'); if (rel) want.set(rel, hash) }
  const check = (url, source) => {
    if (typeof url !== 'string' || !url.startsWith('file:')) return
    let f = fileURLToPath(url)
    try { f = fs.realpathSync(f) } catch { /* as given */ }
    if (!inside(root, f)) return
    const rel = path.relative(root, f).split(path.sep).join('/')
    const w = want.get(rel)
    if (!w) throw changed(rel, 'isn\'t on the list of its files')
    if (w === 'bin') return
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

if (process.versions.electron && !globalThis[KEY]) {
  globalThis[KEY] = true
  noGlobalFolders()
  onlyFrom(ROOT)
  if (process.env.BRIDGE_ROOT_LIST) heldTo(ROOT, listFrom(process.env.BRIDGE_ROOT_LIST, process.env.BRIDGE_ROOT_LIST_SHA256 || ''))
}
