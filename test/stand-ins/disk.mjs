// The disk filling up, for a test's server (node --import this): BRIDGE_TEST_DISK names a file of the
// bytes free on the disk the folders in BRIDGE_TEST_DISK_ROOTS are on (path.delimiter between them:
// a home folder, a temporary folder), which the test writes as it goes (read every tenth of a second
// at most); none there, the disk is as it is. What it says is what the disk says it has (statfs), and
// at 0 the disk is full: each write that would add bytes to a file there fails as a full disk's does
// (ENOSPC: no space left on device, write), the file left with what it had before it, and a file
// written whole from the start (writeFile with "w") emptied first, as opening it did. Making a file
// or a folder, renaming and removing still go, as they mostly do on a full disk. What this process
// writes through fs is caught (sync, a callback or a promise, a stream, a FileHandle), so is each
// process it starts on Node with this; a program that isn't Node isn't.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { syncBuiltinESMExports } from 'node:module'

const FILE = process.env.BRIDGE_TEST_DISK || ''
const real = (p) => { try { return fs.realpathSync(p) } catch { return p } }
const ROOTS = [...new Set(String(process.env.BRIDGE_TEST_DISK_ROOTS || '').split(path.delimiter).filter(Boolean).flatMap((r) => [path.resolve(r), real(path.resolve(r))]))]
let looked = -Infinity
let room = null
// Bytes free now, or null when the disk is as it is.
const free = () => {
  const now = performance.now()
  if (now - looked < 100) return room
  looked = now
  try { const n = Number(fs.readFileSync(FILE, 'utf8').trim()); room = Number.isFinite(n) && n >= 0 ? n : null } catch { room = null }
  return room
}
const full = () => free() === 0
const pathOf = (p) => (p instanceof URL ? fileURLToPath(p) : Buffer.isBuffer(p) ? p.toString() : typeof p === 'string' ? p : null)
const on = (p) => {
  const f = pathOf(p)
  if (!f) return false
  const abs = path.resolve(f)
  return ROOTS.some((r) => abs === r || abs.startsWith(r + path.sep))
}
const nospace = () => Object.assign(new Error('ENOSPC: no space left on device, write'), { errno: -28, code: 'ENOSPC', syscall: 'write' })
const bytes = (d) => (d == null ? 0 : typeof d === 'string' ? Buffer.byteLength(d) : ArrayBuffer.isView(d) ? d.byteLength : Array.isArray(d) ? d.reduce((n, x) => n + bytes(x), 0) : typeof d === 'object' && typeof d[Symbol.asyncIterator] === 'function' ? 1 : 1)
const truncates = (o) => !String((typeof o === 'object' ? o?.flag : null) || 'w').startsWith('a')

if (FILE && ROOTS.length) {
  // Files opened there, by their fd: written to through it, the same.
  const fds = new Set()
  const { openSync, open, closeSync, close } = fs
  fs.openSync = (p, ...a) => { const fd = openSync(p, ...a); if (on(p)) fds.add(fd); return fd }
  fs.open = (p, ...a) => { const done = a.pop(); return open(p, ...a, (e, fd) => { if (!e && on(p)) fds.add(fd); done(e, fd) }) }
  fs.closeSync = (fd) => { fds.delete(fd); return closeSync(fd) }
  fs.close = (fd, ...a) => { fds.delete(fd); return close(fd, ...a) }
  const there = (x) => (typeof x === 'number' ? fds.has(x) : on(x))
  // A whole file written from the start: emptied as it's opened, then the write fails.
  const emptied = (p, o) => { if (typeof p !== 'number' && truncates(o)) try { closeSync(openSync(p, 'w')) } catch { /* not there to empty */ } }
  const { writeFileSync, writeFile, appendFileSync, appendFile, writeSync, write, writevSync, writev, copyFileSync, copyFile } = fs
  fs.writeFileSync = (p, d, o) => { if (full() && there(p) && bytes(d)) { emptied(p, o); throw nospace() } return writeFileSync(p, d, o) }
  fs.writeFile = (p, d, ...a) => { const done = a.pop(); if (full() && there(p) && bytes(d)) { emptied(p, a[0]); return process.nextTick(done, nospace()) } return writeFile(p, d, ...a, done) }
  fs.appendFileSync = (p, d, o) => { if (full() && there(p) && bytes(d)) throw nospace(); return appendFileSync(p, d, o) }
  fs.appendFile = (p, d, ...a) => { const done = a.pop(); if (full() && there(p) && bytes(d)) return process.nextTick(done, nospace()); return appendFile(p, d, ...a, done) }
  fs.writeSync = (fd, d, ...a) => { if (full() && fds.has(fd) && bytes(d)) throw nospace(); return writeSync(fd, d, ...a) }
  fs.write = (fd, d, ...a) => { const done = a.pop(); if (full() && fds.has(fd) && bytes(d)) return process.nextTick(done, nospace()); return write(fd, d, ...a, done) }
  fs.writevSync = (fd, b, ...a) => { if (full() && fds.has(fd) && bytes(b)) throw nospace(); return writevSync(fd, b, ...a) }
  fs.writev = (fd, b, ...a) => { const done = a.pop(); if (full() && fds.has(fd) && bytes(b)) return process.nextTick(done, nospace()); return writev(fd, b, ...a, done) }
  fs.copyFileSync = (s, d, ...a) => { if (full() && on(d)) throw nospace(); return copyFileSync(s, d, ...a) }
  fs.copyFile = (s, d, ...a) => { const done = a.pop(); if (full() && on(d)) return process.nextTick(done, nospace()); return copyFile(s, d, ...a, done) }
  // As promises, and through a FileHandle.
  const fsp = fs.promises
  const held = new WeakSet()
  const { open: popen, writeFile: pwriteFile, appendFile: pappendFile, copyFile: pcopyFile } = fsp
  fsp.open = async (p, ...a) => { const h = await popen(p, ...a); if (on(p)) held.add(h); return h }
  const thereP = (x) => (x && typeof x === 'object' && typeof x.fd === 'number' ? held.has(x) : there(x))
  fsp.writeFile = async (p, d, o) => { if (full() && thereP(p) && bytes(d)) { emptied(p, o); throw nospace() } return pwriteFile(p, d, o) }
  fsp.appendFile = async (p, d, o) => { if (full() && thereP(p) && bytes(d)) throw nospace(); return pappendFile(p, d, o) }
  fsp.copyFile = async (s, d, ...a) => { if (full() && on(d)) throw nospace(); return pcopyFile(s, d, ...a) }
  {
    const h = await popen(fileURLToPath(import.meta.url), 'r')
    const FH = Object.getPrototypeOf(h)
    await h.close()
    for (const name of ['write', 'writev', 'writeFile', 'appendFile']) {
      const was = FH[name]
      if (typeof was === 'function') FH[name] = function (d, ...a) { if (full() && held.has(this) && bytes(d)) return Promise.reject(nospace()); return was.call(this, d, ...a) }
    }
  }
  // What the disk says it has (statfs): the bytes free in its blocks, at most what it has.
  const told = (st) => {
    const n = free()
    if (n == null || !st) return st
    const size = Number(st.bsize) || 4096
    const blocks = Math.min(Number(st.bavail), Math.floor(n / size))
    return Object.assign(st, { bavail: typeof st.bavail === 'bigint' ? BigInt(blocks) : blocks, bfree: typeof st.bfree === 'bigint' ? BigInt(blocks) : blocks })
  }
  const { statfsSync, statfs } = fs
  const pstatfs = fsp.statfs
  if (statfsSync) fs.statfsSync = (p, ...a) => (on(p) ? told(statfsSync(p, ...a)) : statfsSync(p, ...a))
  if (statfs) fs.statfs = (p, ...a) => { const done = a.pop(); return statfs(p, ...a, (e, st) => done(e, e || !on(p) ? st : told(st))) }
  if (pstatfs) fsp.statfs = async (p, ...a) => (on(p) ? told(await pstatfs(p, ...a)) : pstatfs(p, ...a))
  syncBuiltinESMExports()
}
