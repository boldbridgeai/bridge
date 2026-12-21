// Crashes, so one can be reported on GitHub (shared/crashreport.js), by the person, from text they
// read first; and sent to the project's crash server as that same text, by itself unless Send crash
// reports is turned off, or when they click Send to Bold Bridge on one (shared/telemetry-schema.json,
// crashReports).
// Each crash is counted too, in the usage counts, when those are on.
//   The server's own: an error nothing caught, written down as the server stops (watch).
//   The desktop app's window or graphics process going away: the app says so (POST /api/crashes), at
//   once as settling (not counted, sent or offered yet), then again a few seconds later, made sure
//   of, or takes it back (drop) when the app was ending; one still settling as the app starts again
//   is kept or let go (left: desktop/crashes.js leftOver).
//   The server ending some other way while the desktop app ran it: the app writes that down itself
//   (desktop/crashes.js), with what the server printed in logs/server.log.
// The last one waits in cache/crash.json, so the window can offer to report it once the server is
// back, until it's reported or put away.
// And Report this, on a failure people saw (failures.js): its report, shown in full before anything
// goes, sent the same way when they click Send (problemReport, below).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { DATA, ROOT, cacheFile, ensureDir } from './paths.js'
import { machine } from './machine.js'
import { osVersion, chipOf } from './system.js'
import { reportText, scrub } from '../shared/crashreport.js'
import { keep as keepContext, contextOf } from '../shared/crashcontext.js'
import { details as problemDetails } from '../shared/problemreport.js'
import * as counts from './counts.js'
import * as failures from './failures.js'

const FILE = cacheFile('crash.json')
const KINDS = new Set(['server', 'window', 'gpu'])
const clip = (s, n) => String(s ?? '').slice(0, n)

// An error nothing caught ends the server, as it would anyway, once it's written down. Synchronous:
// it's the last thing the server does, and the file is in Bridge AI's own folder. In the log, as
// codes (asCodes), since its last lines go with a crash report; in full in a terminal.
export function watch(version) {
  process.on('uncaughtException', (err, origin) => {
    try {
      ensureDir(path.dirname(FILE))
      fs.writeFileSync(FILE, JSON.stringify({ kind: 'server', at: new Date().toISOString(), version, message: clip(err?.message || err, 500), stack: clip(err?.stack, 6000), origin, ...codeOf(err) }))
    } catch { /* couldn't write it down; it still stops */ }
    let said = err
    if (!process.stderr.isTTY) { try { const x = asCodes({ message: err?.message || String(err), stack: err?.stack, ...codeOf(err) }); said = `${x.message}${x.stack ? `\n${x.stack}` : ''}` } catch { said = 'no code' } }
    console.error(origin === 'unhandledRejection' ? 'Bridge AI: a promise failed and nothing caught it:' : 'Bridge AI: an error nothing caught:', said)
    process.exit(1)
  })
}

// An error's own code and its cause's (Node's ERR_… and errno codes: codes() keeps only those), kept
// with the crash so its codes say them.
const codeOf = (e) => ({ code: typeof e?.code === 'string' ? clip(e.code, 60) : null, cause: e?.cause && typeof e.cause === 'object' && typeof e.cause.code === 'string' ? { code: clip(e.cause.code, 60) } : null })

// An error as codes only (failures.js): its kind (and Node's [ERR_…] after it), its codes and what its
// shape means in Bridge AI's own words, and the places in Bridge AI's code it went through: the
// server's files, or the window's built ones (a file of dist/assets) by line and column. Never its
// words, which can hold anything: a meeting's title, a file's name, what an agent said. The places
// are read from the stack after the message, which can hold lines shaped like anything. message: the
// codes and the first place, so two crashes in different places are told apart (by their titles too);
// stack: the places. { message, stack, code, cause }.
const NAME_AT = /^\s*([A-Z][A-Za-z]{1,40})(?: \[(ERR_[A-Z0-9_]{2,60})\])?(?::|$)/
// A frame of the window's code: Chromium's "at f (url)" or "at url", WebKit's "f@url", its url a file
// in assets/ (at the page's address, or a computer's of yours: /m/<id>/), at a line and column.
const ASSET_FRAME = /^\s{0,8}(?:at\s{1,4}(?:[\w$.<>[\] ]{0,80}\()?|[\w$.<>[\]]{0,80}@)https?:\/\/[^\s/()]{1,200}(?:\/m\/[\w-]{1,80})?\/assets\/([\w.-]{1,100}\.m?js):(\d{1,7}):(\d{1,7})\)?\s*$/
let built = null // the names of dist/assets' files, read once: a frame names one of them or isn't kept
const ownAsset = (f) => { if (!built) { try { built = new Set(fs.readdirSync(path.join(ROOT, 'dist', 'assets'))) } catch { built = new Set() } } return built.has(f) }
const assetOf = (l) => { const m = ASSET_FRAME.exec(l); return m && ownAsset(m[1]) ? `<app>/assets/${m[1]}:${m[2]}:${m[3]}` : null }
function asCodes({ message = '', stack = '', code = null, cause = null } = {}) {
  const msg = String(message || '')
  const st = String(stack || '')
  const head = NAME_AT.exec(st) || NAME_AT.exec(msg)
  const at = msg ? st.indexOf(msg) : -1
  const rest = at >= 0 && at < 200 ? st.slice(at + msg.length) : st
  const x = failures.codes({ message: msg, name: head?.[1], code: code || head?.[2] || null, cause })
  const places = [...new Set(rest.split('\n').slice(0, 80).map((l) => failures.frameOf(l) || assetOf(l)).filter(Boolean))].slice(0, 12)
  const codes = failures.codesLine({ ...x, kind: null, frames: [] })
  const line = [codes, places[0] && `at ${places[0]}`, x.kind && `(${x.kind}: ${x.said || '?'})`].filter(Boolean).join(' ')
  return { message: line || 'no code', stack: places.map((p) => `    at ${p}`).join('\n') }
}
// A line of logs/ui-errors.log as codes: when, the version, and the codes of what it said. Not the part
// of the window it names, nor a line that only looks like one (an error's own lines are in the log too).
const UI_LINE = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z) (\d{1,4}\.\d{1,4}\.\d{1,6}(?:-[0-9A-Za-z.]{1,40})?) \[[^\]]{0,60}\] ([\s\S]*?)(?: \([^()]*\))?$/
const uiLineCodes = (l) => { const m = UI_LINE.exec(l); return m ? `${m[1]} ${m[2]} ${asCodes({ message: m[3] }).message}` : null }

let last // undefined: not read yet; null: none
async function read() {
  if (last === undefined) last = await fs.promises.readFile(FILE, 'utf8').then((t) => JSON.parse(t), () => null).catch(() => null)
  return last
}
// The crash waiting to be reported, if any (not one still settling): { kind, at, version, message?,
// reason?, sent, card }. card: what the window's card says of it (cardOf), or null for none.
export async function pending() {
  const c = await read()
  return { crash: c && KINDS.has(c.kind) && !c.settling ? { kind: c.kind, at: c.at, version: c.version, message: c.message ? clip(c.message, 300) : null, reason: c.reason || null, sent: !!c.sent, card: cardOf(c) } : null }
}
// The card a crash gets in the window. The graphics process restarting itself after its GPU context
// was lost (exit 34: Chromium's own way to carry on) with the window drawing again after, or nothing
// in front to tell by, gets none: it's counted, sent if that's on, and kept for Report on GitHub, and
// the person saw nothing or a flicker. One after which Chromium went on without the GPU (it kept
// going: gpu_compositing no longer enabled once it settled), or the window didn't draw again, gets
// one of its own; any other graphics crash, the window's and the server's, theirs as before.
export function cardOf(c) {
  if (c?.kind !== 'gpu') return c?.kind || null
  const k = contextOf(c.context) || {}
  if (/\bgpu_compositing (?:disabled|unavailable)_/.test(k.features || '')) return 'gpuSoftware'
  if (k.recovered === 'no') return 'gpuBlank'
  return k.exit === 'exited with 34' ? null : 'gpu'
}
// The desktop app's window or graphics process went away (a crash, or macOS or Windows ending it),
// with what the app knew as it went (shared/crashcontext.js: only its fields, as codes in the report).
// b.id: the app's own for it, so the same crash said again (made sure of) is the one kept, at the
// time it went; b.settling: said as it went, kept only (not counted, sent or offered) until then.
export async function record(b = {}, version) {
  if (!['window', 'gpu'].includes(b.kind)) throw Object.assign(new Error('Not a crash this records'), { status: 400 })
  const id = typeof b.id === 'string' && /^[\w-]{1,40}$/.test(b.id) ? b.id : null
  const was = await read()
  const at = id && was?.id === id && was.settling ? was.at : new Date().toISOString()
  last = { kind: b.kind, ...(id ? { id } : {}), at, version, reason: clip(b.reason, 40) || null, exitCode: Number.isFinite(b.exitCode) ? b.exitCode : null, context: keepContext(b.context), ...(b.settling ? { settling: true } : { counted: true }) }
  await fs.promises.mkdir(path.dirname(FILE), { recursive: true })
  await fs.promises.writeFile(FILE, JSON.stringify(last))
  if (b.settling) return pending()
  return settled(b.kind)
}
async function settled(kind) {
  counts.add(`crashes.${kind}`)
  counts.crashed().catch(() => {})
  await auto({ kind: 'last' })
  return pending()
}
// Taken back: the app was ending as it went (the one still settling with that id only).
export async function drop(b = {}) {
  const c = await read()
  if (c?.settling && typeof b.id === 'string' && c.id === b.id) return dismiss()
  return pending()
}
// As the app starts again, one still settling from its last run: kept (b.keep: that run ended
// without a word), with no telling whether it came back; else let go.
export async function left(b = {}) {
  const c = await read()
  if (!c?.settling) return pending()
  if (!b.keep) return dismiss()
  last = { ...c, context: keepContext({ ...(c.context || {}), recovered: null }), counted: true }
  delete last.settling
  await fs.promises.writeFile(FILE, JSON.stringify(last))
  return settled(c.kind)
}
// Reported, or put away.
export async function dismiss() {
  last = null
  await fs.promises.rm(FILE, { force: true })
  return { crash: null }
}

// The last lines of a log in the data folder (at most the last 256 KB of it is read).
const LINE_MAX = 400
async function tail(file, n, clean = (l) => l) {
  try {
    const h = await fs.promises.open(file, 'r')
    try {
      const { size } = await h.stat()
      const len = Math.min(size, 256 * 1024)
      const buf = Buffer.alloc(len)
      await h.read(buf, 0, len, size - len)
      // (Each line has what's personal taken out whole (clean), then is cut to LINE_MAX at a space:
      // a cut first could go through a path and leave its first words with nothing after them.)
      return buf.toString('utf8').split('\n').map((l) => l.trimEnd()).filter(Boolean).slice(-n).map((l) => clean(l)).map((l) => (l.length > LINE_MAX ? `${l.slice(0, LINE_MAX).replace(/\S*$/, '')}…` : l))
    } finally { await h.close() }
  } catch { return [] }
}

// The issue's text for a crash, with what's personal taken out: { title, what, details }.
// b: { kind: 'ui', where, message, stack, language } from the window's crash screen, or
// { kind: 'last' } for the crash waiting in cache/crash.json. ctx: { version, settings, names }.
// codes: one sent by itself, which no one reads first: the error and the window's errors before it
// as codes only (asCodes), never their words.
export async function report(b = {}, { version, settings = {}, names = [], codes = false } = {}) {
  let c = b.kind === 'last' ? await read() : { kind: 'ui', where: clip(b.where, 60), message: clip(b.message, 500), stack: clip(b.stack, 6000), at: new Date().toISOString() }
  if (!c) throw Object.assign(new Error('There\'s no crash to report'), { status: 404 })
  if (codes && (c.message || c.stack)) c = { ...c, ...asCodes(c) }
  const m = await machine().catch(() => ({}))
  const install = process.versions.electron ? `desktop app, Electron ${process.versions.electron}` : process.env.BRIDGE_DOCKER ? `Docker image, Node ${process.versions.node}` : `from source, Node ${process.versions.node}`
  const system = `${m.platform || process.platform}${m.os ? ` ${m.os}` : ''} ${m.arch || process.arch}${m.rosetta ? ' (under Rosetta)' : ''}${m.emulated ? ' (emulated)' : ''}${m.docker ? ' (in Docker)' : ''}`
  // A crash in the window: the errors before it, a line each. Otherwise what the server printed
  // last (the desktop app keeps it).
  const opts = { home: os.homedir(), app: ROOT, names }
  const clean = (l) => scrub(l, opts)
  const log = c.kind === 'ui'
    ? { name: 'ui-errors.log', lines: (await tail(path.join(DATA, 'logs', 'ui-errors.log'), 400, clean)).filter((l) => /^\d{4}-\d\d-\d\dT/.test(l)).slice(-8).map((l) => (codes ? uiLineCodes(l) : l)).filter(Boolean) }
    : { name: 'server.log', lines: await tail(path.join(DATA, 'logs', 'server.log'), 30, clean) }
  const text = reportText(c, { about: { version: c.version || version, install, system, language: clip(b.language, 20) || null }, settings, log })
  return { kind: c.kind, title: scrub(text.title, opts), what: scrub(text.what, opts), details: scrub(text.details, opts) }
}

// ---------- Sending crash reports (on unless turned off) ----------
// The crash server: the usage counts server's, wherever that's set (counts.where: the public list's,
// or a fork's or a company's own); BRIDGE_CRASHES_URL (tests) stands in for it.
const endpoint = () => counts.where(cfg).crashes
const refused = () => (process.env.DO_NOT_TRACK === '1' ? 'DO_NOT_TRACK' : process.env.BRIDGE_TELEMETRY === '0' ? 'BRIDGE_TELEMETRY=0' : null)
const SENT = path.join(DATA, 'telemetry', 'crashes')
// Sent by themselves at most this many a day, and the same crash once a day.
const PER_DAY = 5
let cfg = null // the server's settings: crashReports.send, crashReports.stopped
let context = async () => ({}) // { version, settings, names } for report()
let saveSettings = () => {}
export function configure(c, { about, save } = {}) { cfg = c; if (about) context = about; if (save) saveSettings = save }
// On unless you turned it off (crashReports.send false), as usage stats are; sent by themselves only
// once you've been told (counts.js toldNow: the card on screen, you turned it on, or a day on a
// server no window looks at). One report at a time with Send to Bold Bridge needs nothing turned on.
const on = () => !!(cfg && cfg.crashReports?.send !== false && endpoint() && !refused())
const told = () => cfg?.crashReports?.send === true || counts.toldNow()
const hostOf = (u) => { try { return new URL(u).host } catch { return null } }

async function sentList() {
  const files = await fs.promises.readdir(SENT).catch(() => [])
  return files.filter((f) => /^[\w-]+\.json$/.test(f)).sort().reverse()
}
// What Settings shows: whether it can be turned on here, whether it is, where reports go, and the
// ones sent (newest first).
export async function sending() {
  const to = endpoint() ? hostOf(endpoint()) : null
  const sent = []
  for (const f of (await sentList()).slice(0, 20)) {
    const r = await fs.promises.readFile(path.join(SENT, f), 'utf8').then(JSON.parse, () => null)
    if (r) sent.push({ id: f.slice(0, -5), at: r.at, kind: r.report?.kind, title: r.report?.title })
  }
  return { available: !!to && !refused(), refused: refused(), send: on(), to, stopped: cfg?.crashReports?.stopped || null, sent }
}
export async function setSending(v) {
  if (v && (!endpoint() || refused())) throw Object.assign(new Error(refused() ? `Crash reports are off on this computer (${refused()})` : 'There\'s nowhere to send crash reports yet'), { status: 400 })
  saveSettings({ crashReports: { send: !!v, stopped: null } })
  return sending()
}
export async function sentReport(id) {
  if (!/^[\w-]+$/.test(String(id))) throw Object.assign(new Error('No such report'), { status: 404 })
  return JSON.parse(await fs.promises.readFile(path.join(SENT, `${id}.json`), 'utf8'))
}

// One report to the crash server: { title, what, details } as the person left them (Send to Bold
// Bridge), or as report() writes them (sent by itself). Taken out again here, in case something
// personal was typed in. A copy of what went is kept in telemetry/crashes.
export async function send(text, kind, { byItself = false } = {}) {
  if (!endpoint() || refused()) throw Object.assign(new Error(refused() ? `Crash reports are off on this computer (${refused()})` : 'There\'s nowhere to send crash reports yet'), { status: 400 })
  const ctx = await context()
  // (By itself, no one read it first: web addresses and failed lookups cut to a public host or <host>.)
  const opts = { home: os.homedir(), app: ROOT, names: ctx.names || [], hosts: byItself }
  const m = await machine().catch(() => ({}))
  const report = {
    schema: counts.SCHEMA.schema,
    kind: ['ui', 'server', 'window', 'gpu'].includes(kind) ? kind : 'ui',
    app: ctx.version || null,
    // Stable, Early Access or Nightly, and on Early Access from a Bold Bridge account, its id (PRIVACY.md).
    ...channelOf(ctx),
    os: OS(),
    arch: m.arch || process.arch,
    install: INSTALL(),
    title: clip(scrub(text.title, opts), 200),
    ...(text.what ? { what: clip(scrub(text.what, opts), 2000) } : {}),
    details: clip(scrub(text.details, opts), 12000),
  }
  return post(report, { byItself })
}
const OS = () => ({ darwin: 'mac', win32: 'windows' }[process.platform] || 'linux')
const INSTALL = () => (process.versions.electron ? 'desktop' : process.env.BRIDGE_DOCKER ? 'docker' : 'source')
const channelOf = (ctx) => ({ channel: ['early', 'nightly'].includes(ctx.channel) ? ctx.channel : 'stable', tester: ctx.channel === 'early' && ctx.tester ? String(ctx.tester).slice(0, 32) : null })
// A report to the crash server, as it is; a copy of what went kept in telemetry/crashes.
async function post(report, { byItself = false } = {}) {
  const r = await fetch(endpoint(), { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'bridge-ai' }, body: JSON.stringify(report), signal: AbortSignal.timeout(10000) })
  const said = await r.json().catch(() => ({}))
  if (said?.stop) {
    saveSettings({ crashReports: { send: false, stopped: clip(said.why || 'The project stopped collecting crash reports.', 300) } })
    throw Object.assign(new Error(said.why || 'The project stopped collecting crash reports.'), { status: 409 })
  }
  if (!r.ok) throw Object.assign(new Error(r.status === 429 ? 'Bold Bridge has had enough reports for today. Try again tomorrow.' : 'Bold Bridge\'s crash server didn\'t take it. Try again in a minute.'), { status: 502 })
  const at = new Date().toISOString()
  await fs.promises.mkdir(SENT, { recursive: true })
  const id = `${at.replace(/[:.]/g, '-')}-${report.kind}`
  await fs.promises.writeFile(path.join(SENT, `${id}.json`), JSON.stringify({ at, byItself, report }, null, 2))
  return { sent: true, id }
}

// ---------- Report this ----------
// A failure people saw, reported by them: under its words in the window, Report this shows what
// would go, all of it, and Send sends it to the crash server (only on that click, never by itself;
// as Send to Bold Bridge on a crash, it needs nothing turned on, but not with DO_NOT_TRACK or
// nowhere to send it). This builds it, all of it, from a list of what's known to say nothing of
// anyone; everything else is left out, not cleaned (an error's words can hold a meeting's title, a
// file's name, what an agent or a model said, and what could be personal can't be listed):
//   cause: fail.<area>.<reason>, as the public list has it (one off the list: its area's other);
//   app, channel, tester, os, arch, install: as a crash report's;
//   title: what the cause is, in the list's words;
//   details: the cause and its words, the version, how it's installed and its channel, the system
//     and chip, and for each time it happened in the last ten minutes (failures.js recent) only its
//     codes (shared/problemreport.js: the route, the HTTP status, errno and ERR_ codes, an exit code
//     or signal, Node's or Electron's version, what kind of failure it was in Bridge AI's own fixed
//     words, and up to three places in Bridge AI's own code, as paths from the app's folder).
// about: { version, channel, tester, system, chip, arch, install }; entries: recent(cause).
export function problemReport(cause, { about = {}, entries = [] } = {}) {
  const c = counts.causeOf(cause)
  if (!c) throw Object.assign(new Error('That isn\'t a failure Bridge AI knows'), { status: 400 })
  const what = String(counts.SCHEMA.counters[c] || c)
  const install = about.install || INSTALL()
  const { channel, tester } = channelOf(about)
  const text = problemDetails(c, what, { ...about, install, channel, tester, arch: about.arch || process.arch }, entries)
  return {
    schema: counts.SCHEMA.schema,
    kind: 'problem',
    cause: c,
    app: about.version || null,
    ...channelOf(about),
    os: OS(),
    arch: about.arch || process.arch,
    install: about.install || INSTALL(),
    title: clip(what, 200),
    details: clip(text, 4000),
  }
}
// Shown, then sent: what Report this shows is kept by its id for a while, and Send sends exactly
// that. At most PREVIEWS wait, the oldest let go first. { available, to, id, report }.
const previews = new Map() // id -> { report, at }, oldest first
const PREVIEW_MS = 30 * 60e3
const PREVIEWS = 20
export async function previewProblem(cause) {
  if (!endpoint() || refused()) return { available: false, refused: refused() }
  const ctx = await context()
  const m = await machine().catch(() => ({}))
  const about = {
    version: ctx.version, channel: ctx.channel, tester: ctx.tester, arch: m.arch || process.arch, install: INSTALL(),
    system: `${await osVersion(m).catch(() => null) || OS()}${m.rosetta ? ' (under Rosetta)' : ''}${m.emulated ? ' (emulated)' : ''}${m.docker ? ' (in Docker)' : ''}`,
    chip: chipOf(os.cpus()[0]?.model, process.arch),
  }
  const c = counts.causeOf(cause)
  const report = problemReport(cause, { about, entries: c ? failures.recent(c) : [] })
  const now = Date.now()
  for (const [k, v] of previews) if (now - v.at > PREVIEW_MS) previews.delete(k)
  while (previews.size >= PREVIEWS) previews.delete(previews.keys().next().value)
  const id = crypto.randomBytes(9).toString('base64url')
  previews.set(id, { report, at: now })
  return { available: true, to: hostOf(endpoint()), id, report }
}
export async function sendProblem(id) {
  const p = previews.get(String(id || ''))
  if (!p) throw Object.assign(new Error('That report isn\'t ready any more. Open Report this again.'), { status: 404 })
  if (!endpoint() || refused()) throw Object.assign(new Error(refused() ? `Reports are off on this computer (${refused()})` : 'There\'s nowhere to send reports'), { status: 400 })
  previews.delete(String(id))
  return post(p.report)
}

// Sent by itself, when that's on: a crash just written down ({ kind: 'last' }) or a part of the
// window that broke ({ kind: 'ui', where, message, stack }). Never more than PER_DAY a day, or the
// same crash twice in a day; a failure to send is let go (Report on GitHub still has it).
const today = () => new Date().toISOString().slice(0, 10)
// One at a time, so two crashes at once can't both pass the check for the same crash (the first
// one's copy is written before the second looks).
let autoQueue = Promise.resolve()
export function auto(b) {
  const run = autoQueue.then(() => autoNow(b))
  autoQueue = run.catch(() => {})
  return run
}
async function autoNow(b) {
  if (!on() || !told()) return { sent: false }
  try {
    const ctx = await context()
    const text = await report(b, { version: ctx.version, settings: ctx.settings || {}, names: ctx.names || [], codes: true })
    const day = today()
    const todays = []
    for (const f of await sentList()) {
      if (!f.startsWith(day)) break
      const r = await fs.promises.readFile(path.join(SENT, f), 'utf8').then(JSON.parse, () => null)
      if (r?.byItself) todays.push(r.report?.title)
    }
    if (todays.length >= PER_DAY || todays.includes(clip(text.title, 200))) return { sent: false }
    const out = await send(text, text.kind, { byItself: true })
    if (b.kind === 'last' && last) { last = { ...last, sent: true }; await fs.promises.writeFile(FILE, JSON.stringify(last)).catch(() => {}) }
    return out
  } catch { return { sent: false } }
}

// As the server starts: a crash from last time it didn't count (its own, or one the desktop app wrote
// down while it wasn't answering) is counted once, and sent if that's on. Not one still settling.
export async function started() {
  const c = await read()
  if (!c || !KINDS.has(c.kind) || c.counted || c.settling) return
  last = { ...c, counted: true }
  await fs.promises.writeFile(FILE, JSON.stringify(last)).catch(() => {})
  counts.add(`crashes.${c.kind}`)
  counts.crashed().catch(() => {})
  if (!c.sent) await auto({ kind: 'last' })
}
