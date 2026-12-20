// Failures people see, by cause (shared/failures.js: fail.<area>.<reason>, and plain words for them).
// Each one is:
// - counted in the usage stats (counts.js, only while those are on): its cause, never what it was about;
// - written to the server's log, with what's behind it (an error's own words, what a process wrote),
//   the home folder as ~. The same cause with the same words again within ten minutes (a view asking
//   again and again) is neither written nor counted again;
// - kept here, its last few, for Report this (crashes.js problemReport, which takes out what's
//   personal): nothing of it goes anywhere unless someone clicks Send.
// And every failed answer the server gives says it in plain words (plainAnswers): the raw text it had
// goes to the log instead, once.
import fs from 'node:fs'
import os from 'node:os'
import * as counts from './counts.js'
import { cacheFile } from './paths.js'
import { plainError, rawIn, isCause } from '../shared/failures.js'

const ONCE_MS = 10 * 60e3
const KEEP = 40
const kept = [] // oldest first: { key, at, cause, lines, times }
const home = os.homedir()
const homeless = (s) => (home && home.length > 1 ? String(s).split(home).join('~') : String(s))

// What's behind a failure, as lines: an error's own words, what a process wrote (its detail or
// stderr), the first frames of its stack; or text, or a list of either.
function linesOf(d) {
  if (d == null || d === '') return []
  if (Array.isArray(d)) return d.flatMap(linesOf)
  if (typeof d === 'object') {
    const frames = String(d.stack || '').split('\n').filter((l) => /^\s+at\s/.test(l)).slice(0, 3)
    return [d.message, d.detail && d.detail !== d.message ? d.detail : null, typeof d.stderr === 'string' ? d.stderr : null, ...frames].filter(Boolean).flatMap((x) => String(x).split(/\r?\n/))
  }
  return String(d).split(/\r?\n/)
}

// A failure: counted and in the log (once a while for the same cause and words), kept for Report this.
// The cause as counted (one off the list: its area's other), or null when it isn't one.
export function failed(cause, detail = null) {
  const c = counts.causeOf(cause)
  if (!c) return null
  const lines = linesOf(detail).map((l) => homeless(l).replace(/\s+$/, '').slice(0, 300)).filter((l) => l.trim()).slice(0, 12)
  const key = `${c}\n${lines[0] || ''}`
  const now = Date.now()
  const same = kept.findLast((x) => x.key === key)
  if (same && now - same.at < ONCE_MS) { same.times++; return c }
  counts.failure(c).catch(() => {})
  kept.push({ key, at: now, cause: c, lines, times: 1 })
  if (kept.length > KEEP) kept.shift()
  console.log(`Failed (${c})${lines.length ? `: ${lines[0]}` : ''}${lines.slice(1).map((l) => `\n  ${l}`).join('')}`)
  return c
}
// What failed, on the error (e.failure), where it's known: counted where it's said to people (fail),
// not here, since something else may still do it (another speech model standing in).
export const tag = (e, cause) => { if (e && typeof e === 'object' && !isCause(e.failure)) e.failure = cause; return e }
// An error people see, counted and in the log once, by its cause (the one it was tagged with, else
// this one): throw fail(e, 'fail.speech.other').
const COUNTED = Symbol('counted')
export function fail(e, cause, detail) {
  const err = e instanceof Error ? e : new Error(String(e ?? ''))
  if (err[COUNTED]) return err
  const c = failed(isCause(err.failure) ? err.failure : cause, detail ?? err)
  if (c) { err.failure = c; err[COUNTED] = true }
  return err
}
// For an answer: { cause } when the error has one.
export const causeIn = (e) => (isCause(e?.failure) ? { cause: e.failure } : {})
// What's kept for a cause, newest last, for Report this: { at, times, lines }.
export const recent = (cause, n = 3) => kept.filter((x) => x.cause === cause).slice(-n).map((x) => ({ at: new Date(x.at).toISOString(), times: x.times, lines: x.lines }))

// ---------- Every failed answer, in plain words ----------
// The raw text a failed answer had, in the log once (ten minutes) for each way in and text.
const told = new Map()
function said(where, text) {
  const key = `${where}\n${text}`
  const now = Date.now()
  if (now - (told.get(key) || 0) < ONCE_MS) return
  told.set(key, now)
  if (told.size > 200) for (const [k, t] of told) if (now - t >= ONCE_MS || told.size > 200) told.delete(k)
  console.log(`Said in plain words (${where}): ${homeless(text).slice(0, 2000)}`)
}
// Each answer with an error (status 400 or more, JSON with an error in words): a raw one becomes
// what it means (plainError), its text in the log. And a failure in one of the areas people stay or
// go by (areaOf: speech, meetings, agents, models, updates, the relay, Computer Use, permissions,
// start-up) that something broke in (a 5xx), without a cause of its own, is counted as its area's
// other and carries that cause, so Report this can send it.
export function plainAnswers(app, { areaOf = () => null } = {}) {
  app.use((req, res, next) => {
    const json = res.json.bind(res)
    res.json = (body) => {
      if (res.statusCode < 400 || !body || typeof body !== 'object' || Array.isArray(body) || typeof body.error !== 'string') return json(body)
      const where = `${req.method} ${req.path.replace(/\/[^/]{24,}/g, '/…')}`
      let out = body
      const raw = rawIn(body.error)
      // (Said by what it says, not by the status: a 502 here is this server's, not a service's.)
      if (raw) out = { ...out, error: plainError(body.error) }
      const area = !isCause(out.cause) && res.statusCode >= 500 ? areaOf(req.path) : null
      const c = area ? failed(`fail.${area}.other`, `${where}: ${body.error}`) : null
      if (c) out = { ...out, cause: c }
      else if (raw) said(where, body.error)
      return json(out)
    }
    next()
  })
}

// ---------- What the desktop app saw before the server was there ----------
// It couldn't start the server (a port taken, its own files changed), or its window couldn't reach
// it: desktop/failures.js writes each down (cache/failures.json, a cause and a line each); the server
// counts them as it starts, once, and keeps them for Report this.
const PENDING = cacheFile('failures.json')
export async function fromDesktop() {
  let list = []
  try { list = JSON.parse(await fs.promises.readFile(PENDING, 'utf8')) } catch { return [] }
  await fs.promises.rm(PENDING, { force: true }).catch(() => {})
  return (Array.isArray(list) ? list : []).slice(-20).filter((x) => isCause(x?.cause)).map((x) => failed(x.cause, typeof x.line === 'string' ? x.line.slice(0, 300) : null)).filter(Boolean)
}
