// Failures people see, by cause (shared/failures.js: fail.<area>.<reason>, and plain words for them).
// Each one is:
// - counted in the usage stats (counts.js, only while those are on): its cause, never what it was about;
// - written to the server's log as codes only (codes below): its cause, where (the route, as the code
//   names it), an HTTP status, errno and ERR_ codes, an exit code or signal, and the first place in
//   Bridge AI's own code it came from. Never its words: the log's last lines go with a crash report
//   (crashes.js), and an error's words can hold a meeting's title, a file's name, what an agent said.
//   The same cause and failure again within ten minutes (a view asking again and again) is neither
//   written nor counted again;
// - kept here, codes only and for ten minutes, for Report this (crashes.js problemReport): nothing of
//   it goes anywhere unless someone clicks Send.
// And every failed answer the server gives says it in plain words (plainAnswers), its codes in the
// log once.
import fs from 'node:fs'
import crypto from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as counts from './counts.js'
import { cacheFile } from './paths.js'
import { plainError, rawIn, isCause, meaningOf } from '../shared/failures.js'
import { ERRNO, ERR_CODE, SIGNAL, ERROR_NAME, isCode } from '../shared/problemreport.js'

const ONCE_MS = 10 * 60e3
// Report this sends what was kept for its cause in the last ten minutes: this failure's, not one from
// hours before.
const RECENT_MS = 10 * 60e3
const KEEP = 40
const kept = [] // oldest first: { key, at, cause, codes, times }
const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// ---------- Codes: what's known to say nothing of anyone (shared/problemreport.js) ----------
// Everything else in an error (its words, what a process wrote, a path, a host) is left out, not
// cleaned: what could be personal can't be listed, what's safe can.
const STATUS_IN = [/\b(?:HTTP(?:\/[\d.]+)?|status(?:\s+code)?)\s*:?\s*([1-5]\d\d)\b/i, /\(([1-5]\d\d)\)/, /\b([1-5]\d\d)\s+(?:Bad Request|Unauthorized|Payment Required|Forbidden|Not Found|Method Not Allowed|Request Timeout|Conflict|Gone|Payload Too Large|Unprocessable|Too Many Requests|Internal Server Error|Not Implemented|Bad Gateway|Service Unavailable|Gateway Timeout)\b/i]
const EXIT_IN = /\b(?:exited|exit(?:ed)? with|ended with)\s+(?:code|status)\s+(-?\d{1,5})\b|\bexit (?:code|status) (-?\d{1,5})\b/i
const OSSTATUS_IN = /\b(?:OSStatus|error)\s+(-\d{2,6})\b/
const RUNTIME_IN = /\b(Node\.js|Electron) (v\d{1,3}\.\d{1,3}\.\d{1,3})\b/
// A frame in Bridge AI's own code: its file from the app's folder, line and column, and the function.
const FRAME = /^\s*at\s+(?:async\s+)?(?:(?:new\s+)?([\w$.<>[\]]{1,80})\s+\()?(.+?):(\d{1,6}):(\d{1,6})\)?\s*$/
const OWN = /^(?:server|shared|desktop|src|bin|scripts|counts|relay|public)\/[\w./-]{1,160}\.(?:m?js|cjs|jsx)$/
function frameOf(line) {
  const m = FRAME.exec(String(line))
  if (!m) return null
  let file = m[2]
  try { if (file.startsWith('file://')) file = fileURLToPath(file) } catch { return null }
  if (!path.isAbsolute(file)) return null
  const rel = path.relative(APP, file).split(path.sep).join('/')
  if (rel.startsWith('..') || !OWN.test(rel)) return null
  return `<app>/${rel}:${m[3]}:${m[4]}${m[1] && m[1] !== 'Object.<anonymous>' ? ` (${m[1]})` : ''}`
}
const textOf = (d) => {
  if (d == null) return ''
  if (Array.isArray(d)) return d.map(textOf).join('\n')
  if (typeof d === 'object') return [d.message, d.detail, typeof d.stderr === 'string' ? d.stderr : null].filter((x) => typeof x === 'string').join('\n')
  return String(d)
}
const add = (set, v) => { if (v != null && v !== '' && set.length < 8 && !set.includes(v)) set.push(v) }
// The codes in a failure: { status, codes: [errno, ERR_, a signal, OSStatus, an error's kind], exit,
// runtime, frames: [up to three in Bridge AI's own code], kind: what the raw text was (shared/failures.js
// RAW: errno, http, network…), said: what it means, in Bridge AI's own fixed words }. d: an Error (its
// own status, code, signal and stack), text, or a list of either; where: the route.
export function codes(d, { where = null, status = null } = {}) {
  const out = { where: null, status: null, codes: [], exit: null, runtime: null, frames: [], kind: null, said: null }
  if (typeof where === 'string' && /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) \/[\w/:.*()?|^$\\[\]+-]{0,160}$/.test(where)) out.where = where
  const errs = [].concat(d ?? []).filter((x) => x && typeof x === 'object')
  const text = textOf(d)
  for (const e of errs) {
    const st = Number(e.status ?? e.statusCode)
    if (out.status == null && Number.isInteger(st) && st >= 100 && st <= 599) out.status = st
    if (isCode(e.code)) add(out.codes, e.code)
    if (typeof e.code === 'number' && Number.isInteger(e.code) && Math.abs(e.code) < 1e5 && out.exit == null) out.exit = e.code
    if (isCode(e.signal)) add(out.codes, e.signal)
    if (isCode(e.name)) add(out.codes, e.name)
    for (const l of String(e.stack || '').split('\n')) if (out.frames.length < 3) add(out.frames, frameOf(l))
  }
  for (const l of text.split(/\r?\n/)) if (out.frames.length < 3) add(out.frames, frameOf(l))
  if (out.status == null) {
    const st = Number(status) || Number(STATUS_IN.map((re) => re.exec(text)?.[1]).find(Boolean))
    if (st >= 100 && st <= 599) out.status = st
  }
  for (const re of [ERRNO, ERR_CODE, SIGNAL, ERROR_NAME]) for (const m of text.matchAll(re)) add(out.codes, m[0])
  const os = OSSTATUS_IN.exec(text)?.[1]
  if (os) add(out.codes, `OSStatus ${os}`)
  if (out.exit == null) { const x = EXIT_IN.exec(text); if (x) out.exit = Number(x[1] ?? x[2]) }
  const rt = RUNTIME_IN.exec(text)
  if (rt) out.runtime = `${rt[1]} ${rt[2]}`
  out.kind = rawIn(text)
  // (What it means, when it's raw: one of shared/failures.js's own fixed lines, with nothing of it in.)
  if (out.kind) out.said = meaningOf(text, { status: out.status, fixed: true })[0]
  return out
}
// Codes as one line, for the log and for Report this.
export function codesLine(x) {
  if (!x) return ''
  return [
    x.where,
    x.status != null ? `status ${x.status}` : null,
    ...x.codes,
    x.exit != null ? `exit ${x.exit}` : null,
    x.runtime,
    x.kind ? `${x.kind}: ${x.said || '?'}` : null,
    x.frames[0] ? `at ${x.frames[0]}` : null,
  ].filter(Boolean).join(', ')
}

// A failure: counted and in the log, as codes (once a while for the same cause and failure), and
// kept, as codes, for Report this. The cause as counted (one off the list: its area's other), or null
// when it isn't one. o: { where: the route, status }.
export function failed(cause, detail = null, o = {}) {
  const c = counts.causeOf(cause)
  if (!c) return null
  // (Where: the request it happened in, when it did, as plainAnswers saw it come in.)
  const req = asked.getStore()
  const x = codes(detail, { where: req ? `${req.method} ${routeOf(req)}` : null, ...o })
  // (The same failure: the same codes and the same first words, compared here and never kept.)
  const first = textOf(detail).split(/\r?\n/).find((l) => l.trim()) || ''
  const key = `${c}\n${codesLine(x)}\n${crypto.createHash('sha256').update(first).digest('hex').slice(0, 16)}`
  const now = Date.now()
  const same = kept.findLast((k) => k.key === key)
  if (same && now - same.at < ONCE_MS) { same.times++; same.last = now; return c }
  counts.failure(c).catch(() => {})
  kept.push({ key, at: now, last: now, cause: c, codes: x, times: 1 })
  if (kept.length > KEEP) kept.shift()
  const line = codesLine(x)
  console.log(`Failed (${c})${line ? `: ${line}` : ''}${x.frames.slice(1).map((f) => `\n  at ${f}`).join('')}`)
  return c
}
// What failed, on the error (e.failure), where it's known: counted where it's said to people (fail),
// not here, since something else may still do it (another speech model standing in).
export const tag = (e, cause) => { if (e && typeof e === 'object' && !isCause(e.failure)) e.failure = cause; return e }
// An error people see, counted and in the log once, by its cause (the one it was tagged with, else
// this one): throw fail(e, 'fail.speech.other'). One that's a 409 (not now: a meeting still
// recording, something already going) is the person's own timing, not a failure: not counted.
const COUNTED = Symbol('counted')
export function fail(e, cause, detail) {
  const err = e instanceof Error ? e : new Error(String(e ?? ''))
  if (err[COUNTED] || err.status === 409) return err
  const c = failed(isCause(err.failure) ? err.failure : cause, detail ?? err)
  if (c) { err.failure = c; err[COUNTED] = true }
  return err
}
// For an answer: { cause } when the error has one.
export const causeIn = (e) => (isCause(e?.failure) ? { cause: e.failure } : {})
// What's kept for a cause from the last ten minutes, newest last, for Report this: { at, times, codes }.
export const recent = (cause, n = 3, now = Date.now()) => kept.filter((x) => x.cause === cause && now - x.last < RECENT_MS && now >= x.at).slice(-n).map((x) => ({ at: new Date(x.at).toISOString(), times: x.times, codes: x.codes }))

// ---------- Every failed answer, in plain words ----------
// A raw failed answer's codes, in the log once (ten minutes) for each way in and codes.
const told = new Map()
function said(where, x) {
  const line = codesLine(x)
  const key = line
  const now = Date.now()
  if (now - (told.get(key) || 0) < ONCE_MS) return
  told.set(key, now)
  if (told.size > 200) for (const [k, t] of told) if (now - t >= ONCE_MS || told.size > 200) told.delete(k)
  console.log(`Said in plain words: ${line}`)
}
// Each answer with an error (status 400 or more, JSON with an error in words): a raw one becomes
// what it means (plainError), its codes in the log. And a failure in one of the areas people stay or
// go by (areaOf: speech, meetings, agents, models, updates, the relay, Computer Use, permissions,
// start-up) that something broke in (a 5xx), without a cause of its own, is counted as its area's
// other and carries that cause, so Report this can send it. Where it was is the route as the code
// names it (/api/meetings/:id/merge), never the address asked for, which can hold a name.
const asked = new AsyncLocalStorage() // the request a failure happened in
const routeOf = (req) => {
  const r = req.route?.path
  if (typeof r === 'string') return `${req.baseUrl || ''}${r}`
  return /^\/api\/[a-z][\w-]{0,40}/.exec(req.path)?.[0] || '/'
}
export function plainAnswers(app, { areaOf = () => null } = {}) {
  app.use((req, res, next) => {
    const json = res.json.bind(res)
    res.json = (body) => {
      if (res.statusCode < 400 || !body || typeof body !== 'object' || Array.isArray(body) || typeof body.error !== 'string') return json(body)
      const where = `${req.method} ${routeOf(req)}`
      let out = body
      const raw = rawIn(body.error)
      // (Said by what it says, not by the status: a 502 here is this server's, not a service's.)
      if (raw) out = { ...out, error: plainError(body.error) }
      const area = !isCause(out.cause) && res.statusCode >= 500 ? areaOf(req.path) : null
      const c = area ? failed(`fail.${area}.other`, body.error, { where, status: res.statusCode }) : null
      if (c) out = { ...out, cause: c }
      else if (raw) said(where, codes(body.error, { where, status: res.statusCode }))
      return json(out)
    }
    asked.run(req, next)
  })
}

// ---------- What the desktop app saw before the server was there ----------
// It couldn't start the server (a port taken, its own files changed), or its window couldn't reach
// it: desktop/failures.js writes each down (cache/failures.json, a cause and a line each); the server
// counts them as it starts, once, and keeps their codes for Report this.
const PENDING = cacheFile('failures.json')
export async function fromDesktop() {
  let list = []
  try { list = JSON.parse(await fs.promises.readFile(PENDING, 'utf8')) } catch { return [] }
  await fs.promises.rm(PENDING, { force: true }).catch(() => {})
  return (Array.isArray(list) ? list : []).slice(-20).filter((x) => isCause(x?.cause)).map((x) => failed(x.cause, typeof x.line === 'string' ? x.line.slice(0, 300) : null)).filter(Boolean)
}
