// The times files say, on a server whose clock a test moves on as it runs (node --import this after
// clock.mjs, with BRIDGE_TEST_CLOCK_FILE: a file of ms ahead, read every tenth of a second at most):
// for a test that moves what's on disk back by as much as each jump (week-of-use: days passing), the
// times read (stat, lstat, fstat) move on with the clock, and those set on a file (utimes, lutimes,
// futimes; a Date, or seconds) go back by as much, so a file says the time it was written then, by
// the clock it was written by.
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'

const file = process.env.BRIDGE_TEST_CLOCK_FILE || ''
const Real = Object.getPrototypeOf(Date) === Function.prototype ? Date : Object.getPrototypeOf(Date)
if (file) {
  let ahead = 0
  let looked = -Infinity
  const more = () => {
    if (performance.now() - looked < 100) return ahead
    looked = performance.now()
    try { ahead = Number(fs.readFileSync(file, 'utf8')) || 0 } catch { ahead = 0 }
    return ahead
  }
  const shift = (st) => {
    const d = more()
    if (d && st && typeof st.mtimeMs === 'number') for (const k of ['atime', 'mtime', 'ctime', 'birthtime']) { st[`${k}Ms`] += d; st[k] = new Real(st[`${k}Ms`]) }
    return st
  }
  for (const name of ['stat', 'lstat', 'fstat']) {
    const sync = fs[`${name}Sync`]
    fs[`${name}Sync`] = (...a) => shift(sync(...a))
    const cb = fs[name]
    fs[name] = (...a) => { const done = a.pop(); return cb(...a, (e, st) => done(e, shift(st))) }
    const pr = fs.promises[name]
    if (pr) fs.promises[name] = (...a) => pr(...a).then(shift)
  }
  const back = (t) => { const d = more(); return t instanceof Date ? new Real(t.getTime() - d) : typeof t === 'number' || (typeof t === 'string' && t.trim() && Number.isFinite(Number(t))) ? Number(t) - d / 1000 : t }
  for (const name of ['utimes', 'lutimes', 'futimes']) {
    const sync = fs[`${name}Sync`]
    if (sync) fs[`${name}Sync`] = (p, a, m) => sync(p, back(a), back(m))
    const cb = fs[name]
    if (cb) fs[name] = (p, a, m, done) => cb(p, back(a), back(m), done)
    const pr = fs.promises[name]
    if (pr) fs.promises[name] = (p, a, m) => pr(p, back(a), back(m))
  }
  syncBuiltinESMExports()
}
