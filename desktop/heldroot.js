// What the app's own main process loads from its copy of Bridge AI (app-root, outside its archive:
// main.js rootImport, dictation.js's shared/dictation), held as it loads to the list kept inside the
// app's own archive (app-root.list, which Electron's archive integrity and the app's signature cover):
// each file's SHA-256 as it was built. One changed since, or not on the list, isn't loaded (it
// throws), so a file written into app-root never runs as the app. The same check the server makes on
// its own code (server/lockdown.js heldTo); this one is in the archive, so it can't be changed either.
// Anything else loaded once it's in must be the app's own archive's (also: app.asar and what's
// unpacked beside it, which Electron's integrity check and the signature cover): a file from anywhere
// else isn't loaded either.
// hold(root, listText, { also }): installs the check (Node's module hooks, for import and require
// alike); true once it's in, false where this Node has no hooks (then nothing of app-root is loaded:
// rootImport).
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { fileURLToPath } = require('node:url')

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex')
const changed = (rel, why) => Object.assign(new Error(`Bridge AI loads only its own code as it was built: ${rel} ${why}`), { code: 'ERR_BRIDGE_CHANGED' })

const realOf = (p) => { try { return fs.realpathSync(p) } catch { return path.resolve(p) } }
const within = (dir, f) => { const rel = path.relative(dir, f); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel) }
function checker(root, listText, { also = [] } = {}) {
  const real = realOf(root)
  const ours = also.map((d) => path.resolve(d))
  const want = new Map()
  for (const line of String(listText).split('\n')) { const [hash, , rel] = line.split('\t'); if (rel) want.set(rel, hash) }
  return (url, source) => {
    if (typeof url !== 'string' || !url.startsWith('file:')) return
    let f = fileURLToPath(url)
    try { f = fs.realpathSync(f) } catch { /* as given */ }
    const rel = path.relative(real, f)
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      if (ours.some((d) => f === d || within(d, f) || within(realOf(d), f))) return
      throw changed(f, 'isn\'t Bridge AI\'s own (neither its archive nor its copy)')
    }
    const key = rel.split(path.sep).join('/')
    const w = want.get(key)
    if (!w || w === 'bin') throw changed(key, w ? 'is a program, which the main process never loads' : 'isn\'t on the list of its files')
    const bytes = source == null ? fs.readFileSync(f) : typeof source === 'string' ? Buffer.from(source) : Buffer.from(source.buffer ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength) : source)
    if (sha256(bytes) !== w && sha256(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytes])) !== w) throw changed(key, 'has changed since it was built')
  }
}

let held = false
function hold(root, listText, { also = [], Module = require('node:module') } = {}) {
  if (held) return true
  if (typeof Module.registerHooks !== 'function') return false
  const check = checker(root, listText, { also })
  Module.registerHooks({
    load(url, context, next) {
      const r = next(url, context)
      if (r?.format !== 'builtin') check(url, r?.source)
      return r
    },
  })
  held = true
  return true
}

module.exports = { hold, checker, isHeld: () => held }
