// Bridge AI's tools (src/tools.js lists them): one engine for every way in. Here: what this computer
// can run (catalog: a tool that can't run here isn't offered at all, anywhere), the files a run is
// given (a file in a root the app's routes know, one sent from a device, or a path on this computer),
// and the run itself, as a job with how far it's got, what it made, and why it stopped when it did.
//
// A tool writes a new file and never over one: beside the file it was given (a file sent from a
// device: in Downloads), with the tool's word in its name ("Contract (compressed).pdf"), the next free
// name when that's taken, and in Downloads when its own folder can't be written, which it says. Its
// work is done in a folder of its own in the system's temporary folder, removed after. Nothing goes
// to a model, but the words of a document you Translate, which go to your AI Assist model.
//
// A local tool (Format JSON, Hash a File…) is worked out in the window as you type; it's here only
// for a file (local.js). One that takes no file isn't run here: the window does it all.
//
// A tool with a screen of its own (Network Speed, What's Using Space, Battery Health, Disk Speed:
// machine.js) takes no file either: it reads this computer, says how far it's got as it goes, and
// what it found is kept, for the screen and the phone (screen). One of each runs at a time.
//
// A long job keeps going with the window closed (it runs here, not in the window): once it has run a
// few seconds the computer is kept awake until no job runs (awake.js), its progress is said to the
// desktop app (the Dock, the menu bar) and Home (jobs()), and as it ends, a notification (ended).
//
// AI apps (bridge_tool, door mcp) and Terminal (`bridge-ai tool`, door cli) run only the tools you
// let them (appsMay, src/tools.js); Terminal may name a folder for what's made (out), and nothing
// is written outside it. A tool only a person starts (person: Post-Quantum Check, which reaches
// other computers) runs for this computer's own window or your phone (index.js's person), never for
// an AI app, Terminal, Chief of Staff or another of your computers.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { spawnTool } from '../screenhelper.js'
import { TOOLS, ASKS, GROUPS, fits, extOf, PICTURES } from '../../src/tools.js'
import { placeEn } from '../../shared/places.js'
import * as pdf from './pdf.js'
import * as pdfforms from './pdfforms.js'
import * as docpdf from './docpdf.js'
import * as pdfextra from './pdfextra.js'
import * as pictures from './pictures.js'
import * as text from './text.js'
import * as local from './local.js'
import * as machine from './machine.js'
import * as space from './space.js'
import * as security from './security.js'
import { readable } from '../doctext.js'
import { why, ToolError } from './why.js'

const IS_MAC = process.platform === 'darwin'
const RUN = {
  'pdf-merge': pdf.merge, 'pdf-split': pdf.split, 'pdf-compress': pdf.compress, 'pdf-searchable': pdf.searchable,
  'pdf-protect': pdf.protect, 'pdf-unlock': pdf.unprotect, 'pdf-redact': pdf.redact, 'pdf-rotate': pdf.rotate,
  'pdf-reorder': pdf.reorder, 'pdf-extract': pdf.extract, 'pdf-delete': pdf.remove, 'images-to-pdf': pdf.fromPictures,
  'pdf-forms': pdfforms.forms, 'pdf-to-images': pdfextra.pdfToImages, 'pdf-crop': pdfextra.pdfCrop,
  'pdf-page-numbers': pdfextra.pdfPageNumbers, 'md-to-pdf': docpdf.mdToPdf, 'web-to-pdf': docpdf.webToPdf,
  'office-to-pdf': docpdf.officeToPdf, 'pdf-translate': pdfextra.pdfTranslate,
  'img-convert': pictures.convert, 'img-compress': pictures.compress, 'img-resize': pictures.resize, 'img-strip': pictures.strip,
  'img-cutout': pictures.cutout, 'img-faces': pictures.faces, 'img-watermark': pictures.watermark,
  'img-rotate': pictures.rotate, 'img-crop': pictures.crop, 'img-redact': pictures.redact,
  'text-capture': text.capture, 'text-extract': text.extract, 'text-translate': text.translate, 'text-speak': text.speak,
  words: local.words, json: local.json, 'csv-json': local.csvJson, hash: local.hash, diff: local.diff,
  'net-speed': machine.netSpeed, space: machine.space, battery: machine.battery, 'disk-speed': machine.diskSpeed, 'space-recs': space.recommend,
  'pq-check': (c) => security.pqCheck(c, { keep: (r) => machine.keep('pq-check', r), person: c.person }),
}
// (finder: a Quick Action in Finder's right-click menu, quickactions.js: a note any program running
// as you could leave, so never a person, and never a tool only a person starts.)
export const DOORS = ['menu', 'drop', 'palette', 'page', 'chief', 'mcp', 'say', 'cli', 'finder']
// The doors other AI apps come in by: only the tools you let them run (appMay).
export const APP_DOORS = new Set(['mcp', 'cli'])
// The options that let a run fetch from the web (docpdf.js): never from another app (APP_DOORS).
const OUTBOUND = ['allowRemoteImages', 'allowRemoteAssets']

// What the server gives it (index.js): root ids to folders (rootOf), Studio's home's roots
// (explorer.js), files.js's safePath, where files sent from a device are kept (uploads), Downloads,
// the usage counts, AI Assist's model (model: { pick(text), reply }), the voices (voice), a
// document's words (textOf), and this build's folder (root); and for the screens (machine.js), where
// what they found is kept, the folders macOS asks about, the drives and this computer's name. For
// long jobs: what keeps the computer awake (awake: awake.js keeper), and ended(job, ms), said as each
// ends; appMay(tool): whether AI apps and Terminal may run it.
let deps = {}
export function configure(d) {
  deps = d
  machine.configure({ kept: d.kept, guardOf: d.guardOf, cloudOf: d.cloudOf, mayLook: d.mayLook, noteAsked: d.noteAsked, keptOut: d.keptOut, drives: d.drives, locate: d.locate, notFromAfar: d.notFromAfar, relay: d.relay })
  space.configure({ guardOf: d.guardOf, mayLook: d.mayLook, noteAsked: d.noteAsked, notFromAfar: d.notFromAfar, keptOut: d.keptOut, cloudOf: d.cloudOf, downloads: d.downloads, fullDisk: d.fullDisk, trash: d.trash, trashDir: d.trashDir })
}

// ---------- What this computer can run ----------
// native/bridgetools: a Mac's Vision, PDFKit and Core Image (scripts/calltap.js builds it).
export const helperBin = () => process.env.BRIDGE_TOOLS_HELPER || path.join(deps.root || '.', 'native', 'bin', 'bridgetools')
export const hasHelper = () => (IS_MAC || !!process.env.BRIDGE_TOOLS_HELPER) && fs.existsSync(helperBin())
const darwin = () => (IS_MAC ? Number(os.release().split('.')[0]) || 0 : 0)
const macOS14 = () => Number(process.env.BRIDGE_TOOLS_DARWIN || darwin()) >= 23
// Whether this computer has a battery (Battery Health isn't offered without one), asked once.
let battery = null
const said = (bin, args) => new Promise((ok, no) => {
  const p = spawn(bin, args, { windowsHide: true })
  let s = ''
  const timer = setTimeout(() => p.kill(), 15000)
  p.stdout.on('data', (b) => { s += b })
  p.on('close', () => { clearTimeout(timer); ok(s) })
  p.on('error', (e) => { clearTimeout(timer); no(e) })
})
async function hasBattery() {
  if (battery == null) battery = machine.hasBattery(said).catch(() => false)
  return battery
}

// The voices Read Aloud can use here: the natural voice once it's downloaded, and the computer's own
// (a Mac's and Windows' always, Linux's where eSpeak NG is). none: why there's none, and its fix.
async function voices() {
  const st = await deps.voice?.status?.({ lang: deps.lang?.() || 'en' }).catch(() => null)
  const out = []
  if (st?.natural?.have) out.push({ id: 'natural', label: `Natural voice (${st.natural.label})` })
  if (IS_MAC || process.platform === 'win32') out.push({ id: 'system', label: IS_MAC ? 'This Mac\'s voice' : 'This PC\'s voice' })
  else if (st?.espeak) out.push({ id: 'system', label: 'eSpeak NG' })
  const later = !out.some((v) => v.id === 'natural') && st?.natural ? 'The natural voice can be downloaded in Settings › Meetings & Voice › Spoken Answers.' : null
  return { list: out, later, canNatural: !!st?.natural, natural: st?.natural?.have ? st.natural.voices[0].key : null }
}

// Each tool as this computer has it: offered or not, and what it takes and asks here. A tool that
// can't run here (a Mac's own, elsewhere) isn't in the list at all.
async function shape(t) {
  const needs = t.needs || []
  // (Screenshot Studio works in the window, wherever it's opened: nothing of this computer's decides it.)
  if (t.link === 'screenshot') return { ...t, note: null }
  if (needs.includes('battery') && !(await hasBattery())) return null
  if (t.id === 'net-speed') {
    // Where its test goes, said before it starts.
    const via = machine.netVia()
    return { ...t, via, note: { text: via === 'apple' ? 'The test sends data to Apple\'s servers (the Mac\'s own speed test) to measure the connection. Nothing else is sent.' : 'The test sends data to Cloudflare\'s speed test (speed.cloudflare.com) to measure the connection. Nothing else is sent.' } }
  }
  if ((needs.includes('mac') || needs.includes('mac14')) && !hasHelper()) return null
  if (needs.includes('mac14') && !macOS14()) return null
  const picture = t.group === 'pictures' && !['img-cutout', 'img-faces'].includes(t.id)
  if (picture && !pictures.ok) return null
  let takes = t.takes ? t.takes.filter((x) => (PICTURES.includes(x) ? pictures.readsHere(x) : true)) : t.takes
  let opts = t.opts
  let note = null
  if (t.id === 'img-convert') opts = opts.map((o) => (o.id === 'to' ? { ...o, choices: o.choices.filter(([v]) => pictures.writes().includes(v)) } : o))
  if (t.id === 'text-speak') {
    const v = await voices()
    if (!v.list.length && !v.canNatural) return null
    if (!v.list.length) note = { text: 'There\'s no voice to read with yet.', fix: v.later, blocked: true }
    else if (v.later) note = { text: v.later }
    opts = [{ ...opts[0], choices: v.list.map((x) => [x.id, x.label]), default: v.list[0]?.id || '' }]
    takes = takes.filter((x) => (x === 'pdf' ? hasHelper() : x === 'rtf' ? IS_MAC : true))
  }
  if (t.id === 'text-translate' || t.id === 'pdf-translate') {
    const m = await deps.model?.pick?.('', { short: true }).catch((e) => ({ error: e.message })) || null
    // (Translate PDF takes the original words out from under its own where it can: pdfunder.js.)
    const under = t.id === 'pdf-translate' ? ' The original words are taken out where the translation replaces them. Where they can\'t be, they stay in the file under it, and the result says so.' : ''
    note = m?.id ? { text: `The document's words go to ${m.label || 'your AI Assist model'} to be translated; the file stays here.${under}` } : { text: m?.error || 'There\'s no model to translate with yet.', fix: 'Add one in Settings › Agents & Models › Model Providers.', blocked: true }
  }
  if (t.id === 'md-to-pdf') {
    note = { text: 'External URLs and remote images are blocked by default. Nothing leaves this computer unless you turn on Allow remote images.' }
  }
  if (t.id === 'web-to-pdf') {
    note = { text: 'Local HTML files stay on this computer with external resources blocked by default. Entering a web address fetches that page directly.' }
  }
  if (t.id === 'images-to-pdf' && !pictures.ok) takes = ['jpg', 'jpeg', 'png']
  // Count Words: the documents Bridge AI can read here (a PDF's words need a Mac's reader).
  if (t.id === 'words') takes = takes.filter((x) => ['txt', 'text', 'md', 'markdown'].includes(x) || readable(`x.${x}`))
  return { ...t, takes, opts, note }
}
// (A part of another's screen, within it, isn't offered on its own: Recommendations is What's Using
// Space's.) freed: what went to the Trash from Recommendations lately, for Home.
export async function catalog() {
  const tools = (await Promise.all(TOOLS.filter((t) => !t.within).map(shape))).filter(Boolean)
  return { tools, asks: ASKS, groups: GROUPS, platform: process.platform, downloads: tilde(downloads()), freed: space.freed() }
}
export const toolOf = async (id) => { const t = TOOLS.find((x) => x.id === id); return t ? shape(t) : null }
// Whether AI apps and Terminal may run it (its switch in Tools They Can Run).
export const appMay = (t) => !deps.appMay || !!deps.appMay(t)
// The tools AI apps (bridge_tool) and Terminal (`bridge-ai tool`) are offered, each with whether
// you let them run it (on): those that take files. Not here: what needs someone at the computer
// (Capture Text), what sends a document to a model (Translate: the app calling can translate it
// itself), one that opens its own place in the app, and one that can't run until something's set up.
const NOT_FOR_APPS = new Set(['text-capture', 'text-translate', 'pdf-translate'])
export async function forApps() {
  return (await catalog()).tools.filter((t) => !t.link && t.files !== 'none' && !NOT_FOR_APPS.has(t.id) && !t.note?.blocked).map((t) => ({ ...t, on: appMay(t) }))
}

// ---------- Where files are ----------
const HOME = os.homedir()
const tilde = (p) => (p === HOME || p.startsWith(HOME + path.sep) ? `~${p.slice(HOME.length)}` : p)
export const downloads = () => deps.downloads?.() || path.join(HOME, 'Downloads')
const under = (p, dir) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep)
// A file a run is given: { root, path } (Studio's and the agents' roots), { upload, name } (sent from
// a device to this computer's uploads), or { file } (a path here: Chief of Staff, the desktop app).
// here: asked at the computer itself (from a device, a folder macOS hasn't asked about isn't read).
export async function resolve(inp, { here = true } = {}) {
  let abs, name, upload = false
  if (inp?.upload) {
    abs = path.resolve(String(inp.upload))
    if (!deps.uploads || !under(abs, path.resolve(deps.uploads))) throw why('That file wasn\'t sent to this computer for Bridge AI.', null)
    name = String(inp.name || path.basename(abs).replace(/^\d{6}-/, '')).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').slice(-120) || 'file'
    upload = true
  } else {
    let root = inp?.root != null ? String(inp.root) : null
    let rel = String(inp?.path ?? '')
    if (inp?.file) {
      const loc = await deps.locate(path.resolve(String(inp.file).replace(/^~(?=$|[\\/])/, HOME)))
      if (!loc) throw why(`${path.basename(String(inp.file))} isn't on a disk Bridge AI can read.`, null)
      root = loc.root
      rel = loc.path
    }
    if (!root) throw why('Which file? None was given.', null)
    // A bot's files are only to open and send on, never made more of.
    if (root.startsWith('botfiles:')) throw why('A bot\'s files are only to open and send on: copy one somewhere of yours first.', null)
    const dir = await deps.rootOf(root).catch((e) => { throw why(e.message, null) })
    try { deps.notFromAfar?.(path.resolve(dir, rel.replace(/^[\\/]+/, '')), { here }) } catch (e) { throw why(e.message, null) }
    let at
    try { at = await deps.safePath(dir, rel) } catch (e) {
      throw why(e.code === 'keptOut' ? 'Bridge AI keeps out of that folder: it holds keys.' : /outside/i.test(e.message) ? 'That file is outside the folder it was picked in.' : e.code === 'EPERM' || e.code === 'EACCES' ? `macOS hasn't let Bridge AI into the folder ${path.basename(rel)} is in.` : `${path.basename(rel) || 'That file'} isn't there any more.`, e.code === 'EPERM' || e.code === 'EACCES' ? 'Open the folder once in Bridge AI on this computer, and choose Allow.' : null)
    }
    abs = at.real
    name = path.basename(abs)
  }
  const st = await fsp.stat(abs).catch(() => null)
  if (!st) throw why(`${name} isn't there any more.`, null)
  if (!st.isFile()) throw why(`${name} is a folder: pick the files in it.`, null)
  const ext = extOf(name)
  return { abs, name, ext, base: ext ? name.slice(0, -(ext.length + 1)) : name, dir: path.dirname(abs), upload, size: st.size }
}

// ---------- Jobs ----------
const jobs = new Map() // id -> job, the latest 40
const MOST_AT_ONCE = 2
let running = 0
const waiting = []
const slot = () => (running < MOST_AT_ONCE ? (running++, Promise.resolve()) : new Promise((ok) => waiting.push(ok)))
const free = () => { const next = waiting.shift(); if (next) next(); else running-- }

// What a job is, as a window or a device sees it: never a path outside the computer's own words.
export function view(j) {
  if (!j) return null
  return {
    id: j.id, tool: j.tool, name: j.name, state: j.state, at: j.at, ended: j.ended || null, door: j.door,
    total: j.total, done: j.done, fraction: j.fraction ?? null, notes: j.notes, text: j.text, data: j.data ?? null,
    error: j.error, files: j.files.map((f) => f.name), cut: !!j.cut,
    outputs: j.outputs.map((o, i) => ({ n: i, name: o.name, size: o.size, folder: o.folder || false, where: tilde(path.dirname(o.abs)), full: o.abs, root: o.loc?.root || null, path: o.loc?.path || null, url: `/api/tools/jobs/${j.id}/out/${i}` })),
  }
}
export const get = (id) => view(jobs.get(id))
export const job = (id) => jobs.get(id)
// A tool's latest job here (running, or how the last one ended).
const latestOf = (tool) => [...jobs.values()].filter((j) => j.tool === tool).at(-1) || null
// The jobs running here, and the ones that ended in the last 10 minutes (the latest 8), for Home,
// the Tools page, the menu bar and the Dock: wherever they were started (another window, the
// phone, an AI app), as they move. awake: whether the computer is kept awake for them now.
const RECENT_MS = 10 * 60_000
export function active() {
  const all = [...jobs.values()].filter((j) => !j.tool || !TOOLS.find((t) => t.id === j.tool)?.screen)
  const now = all.filter((j) => j.state === 'running')
  const ended = all.filter((j) => j.state !== 'running' && Date.now() - Date.parse(j.ended || 0) < RECENT_MS).slice(-8).reverse()
  return { running: now.map(view), ended: ended.map(view), awake: !!deps.awake?.now() }
}

// ---------- Long jobs ----------
// Kept awake once one has run a few seconds (a quick one needs nothing), until none runs.
const AWAKE_AFTER = 3000
const LONG_MS = 10_000
function awakeFor(j) {
  if (!deps.awake) return
  const t = setTimeout(() => { if (j.state === 'running') { deps.awake.hold('tools'); deps.changed?.(view(j)) } }, AWAKE_AFTER)
  t.unref?.()
  j.promise.finally(() => {
    clearTimeout(t)
    if (![...jobs.values()].some((x) => x.state === 'running')) deps.awake.letGo('tools')
  })
}

// A screen's state (machine.js): what it found the last few times, kept on this computer; the job
// running now or how the last one ended; and what it shows before anything runs (the disk a folder
// is on, where the network test goes). The same for this computer's window and a phone.
// person (Recommendations): whether whoever asks may move to the Trash: 'window', 'phone' or null.
// (Post-Quantum Check: whether whoever asks may start it, and how often it may run.)
export async function screen(id, { folder = '', here = true, person = null } = {}) {
  const t = await toolOf(id)
  if (!t?.screen) throw Object.assign(why(TOOLS.some((x) => x.id === id && x.screen) ? 'That tool isn\'t on this computer.' : 'There\'s no screen by that name.', null), { status: 404 })
  return { id, computer: deps.name?.() || null, kept: machine.keptOf(id), job: view(latestOf(id)), note: t.note || null, ...(await machine.info(id, { folder, here })), ...(id === 'space-recs' ? { freed: space.freed(), here, person, aside: space.aside() } : {}), ...(id === 'pq-check' ? security.info({ person }) : {}) }
}
// What a stopped server left set aside as it moved Recommendations to the Trash: back, or said (space.js).
export const settleSpace = () => space.settle()
// Recommendations' ticked ones, to the Trash (space.js): only after the person saw every path and
// said OK, on the computer or a phone. Not while a look is running (what it finds would change).
export async function spaceTrash({ at, items, here = true, by = null }) {
  if (latestOf('space-recs')?.state === 'running') throw why('Recommendations are still looking.', 'Wait for it to finish, then pick again.')
  const r = await space.trash({ at, items, here, by })
  deps.changed?.(null)
  return { ...r, computer: deps.name?.() || null }
}
export function stop(id) {
  const j = jobs.get(id)
  if (!j || j.state !== 'running') return view(j)
  j.ctl.abort()
  return view(j)
}
// An output's file, for the device to download: only what a job made.
// (Still the very file it made: not a link, nor another file put in its place since.)
export function outFile(id, n) {
  const o = jobs.get(id)?.outputs?.[Number(n)]
  if (!o || o.folder) return null
  const st = (() => { try { return fs.lstatSync(o.abs) } catch { return null } })()
  return st?.isFile() && st.ino === o.ino && st.dev === o.dev ? o : null
}

// Runs a tool: { tool, inputs, opts, door, here, phone, person }. Settles with the job once it's done,
// or after wait ms (a window asks again for the rest). person: who asked, as index.js proved it
// ('window': this computer's own app window; 'phone': a phone of yours, through the relay), else null.
// apps: whoever asked isn't a person (index.js: not this computer's own window nor a phone of yours),
// so only the tools you let AI apps and Terminal run, whatever door it names.
export async function run({ tool: id, inputs = [], opts = {}, door = 'page', here = true, phone = false, out = null, person = null, apps = false }, { wait = 1500 } = {}) {
  const t = await toolOf(id)
  if (!t) throw why(TOOLS.some((x) => x.id === id) ? 'That tool can\'t run on this computer.' : 'There\'s no tool by that name.', null)
  if (t.person && (!person || APP_DOORS.has(door) || door === 'chief')) throw Object.assign(why(`${t.name} runs only when you start it yourself: in Bridge AI on this computer, or on your phone.`, null), { code: 'person' })
  if ((APP_DOORS.has(door) || apps || door === 'finder') && deps.appMay && !deps.appMay(t)) throw Object.assign(why(`${t.name} is turned off for AI apps and Terminal.`, `You can turn it on in Bridge AI: ${placeEn('mcp-server')} › Tools They Can Run.`), { code: 'toolOff' })
  if (t.link) throw why(`${t.name} opens in its own place in Bridge AI.`, null)
  if (!RUN[t.id]) throw why(`${t.name} works in its form in Bridge AI, as you type or paste: it takes no file.`, null)
  if (t.note?.blocked) throw why(t.note.text, t.note.fix || null)
  if ((t.needs || []).includes('here') && !here) throw why(`${t.name} works at the computer itself.`, null)
  // One of each screen's at a time: asked again while it runs, it's the one running.
  if (t.screen) { const now = latestOf(t.id); if (now?.state === 'running') return view(now) }
  if (t.id === 'space-recs' && space.isMoving()) throw why('Recommendations are moving what you picked to the Trash.', 'Look again once that\'s done.')
  const files = await Promise.all((Array.isArray(inputs) ? inputs : []).slice(0, 500).map((x) => resolve(x, { here })))
  const names = files.map((f) => f.name)
  if (t.files === 'none' && files.length) throw why(`${t.name} takes no files.`, null)
  if (t.files !== 'none' && !files.length && !t.optionalFiles) throw why(`Pick ${t.files === 'join' ? 'the files' : 'a file'} for ${t.name}.`, null)
  if (t.files === 'join' && files.length < (t.min || 1)) throw why(`${t.name} needs ${t.max === t.min ? '' : 'at least '}${t.min} files.`, 'Add another.')
  if (t.max && files.length > t.max) throw why(`${t.name} takes ${t.max} files at a time.`, null)
  if (!fits(t, names, { takes: t.takes })) {
    const odd = files.find((f) => !t.takes?.includes(f.ext))
    throw why(t.files === 'one' && files.length > 1 ? `${t.name} takes one file at a time.` : `${t.name} can't take ${odd ? odd.name : 'these files'}${odd?.ext ? `: it takes ${kinds(t.takes)}` : ''}.`, null)
  }
  const values = checked(t, opts)
  const into = out ? await outFolder(out, here) : null
  // Asked by another app (over MCP, mcptools.js, or Terminal's bridge-ai tool), a run fetches nothing
  // from the web, whatever its options say: no web address, no remote pictures or assets.
  if (APP_DOORS.has(door)) {
    if (values.url) throw why(door === 'mcp' ? `Over MCP, ${t.name} converts files in Places only, not web addresses.` : `From Terminal, ${t.name} converts files only, not web addresses.`, null)
    for (const k of OUTBOUND) if (k in values) values[k] = false
  }
  if (waiting.length >= 20) throw why('Too many tools are waiting their turn already.', 'Try again once some of them are done.')
  const j = {
    id: crypto.randomBytes(6).toString('hex'), tool: t.id, name: t.name, state: 'running', at: new Date().toISOString(), door: DOORS.includes(door) ? door : 'page',
    total: Math.max(1, files.length), done: 0, notes: [], text: null, error: null, files, outputs: [], ctl: new AbortController(), into,
  }
  jobs.set(j.id, j)
  // The latest 40 kept (one running or waiting is never let go, so it can always be seen and stopped).
  for (const [k, x] of jobs) { if (jobs.size <= 40) break; if (x.state !== 'running') jobs.delete(k) }
  deps.counted?.(t.id, j.door, phone)
  j.promise = (async () => {
    await slot()
    let tmp = null
    try {
      // Its own folder for its work, made new (no name another program could have made first).
      tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'bridge-tool-'))
      await prepare(j, t)
      const said = await RUN[t.id](context(j, t, values, tmp, here, into, person))
      if (typeof said === 'string' && said) j.notes.push(said)
      j.state = 'done'
    } catch (e) {
      j.state = j.ctl.signal.aborted ? 'stopped' : 'failed'
      if (j.state === 'failed') {
        j.error = e instanceof ToolError || e?.said ? { why: e.message, fix: e.fix || null } : { why: `${t.name} couldn't finish: ${plain(e)}`, fix: 'Try again; if it happens again, try another file.' }
        deps.failed?.(t.id)
      }
      // What it made before it stopped is gone too: a job is whole or not at all.
      if (j.state === 'stopped') for (const o of j.outputs) await fsp.rm(o.abs, { recursive: true, force: true }).catch(() => {})
      if (j.state === 'stopped') j.outputs = []
    } finally {
      j.ended = new Date().toISOString()
      if (tmp) await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {})
      free()
      deps.changed?.(view(j))
      deps.ended?.(view(j), Date.parse(j.ended) - Date.parse(j.at))
    }
    return view(j)
  })()
  awakeFor(j)
  await Promise.race([j.promise, new Promise((ok) => setTimeout(ok, wait))])
  return view(j)
}
// A folder given for what's made (Terminal's --out): one that's there, on a disk Bridge AI reads,
// not one that holds keys; asked from afar, not one macOS hasn't let Bridge AI into.
async function outFolder(dir, here) {
  const abs = path.resolve(String(dir).replace(/^~(?=$|[\\/])/, HOME))
  const loc = await deps.locate?.(abs).catch(() => null)
  if (!loc) throw why(`${path.basename(abs) || abs} isn't on a disk Bridge AI can read.`, null)
  const root = await deps.rootOf(loc.root).catch((e) => { throw why(e.message, null) })
  try { deps.notFromAfar?.(abs, { here }) } catch (e) { throw why(e.message, null) }
  let at
  try { at = await deps.safePath(root, loc.path) } catch (e) { throw e.code === 'keptOut' ? why('Bridge AI keeps out of that folder: it holds keys.', null) : why(`There's no folder ${path.basename(abs)}.`, 'Make it first, or give a folder that\'s there.') }
  const st = await fsp.stat(at.real).catch(() => null)
  if (!st) throw why(`There's no folder ${path.basename(abs)}.`, 'Make it first, or give a folder that\'s there.')
  if (!st.isDirectory()) throw why(`${path.basename(abs)} isn't a folder.`, null)
  return at.real
}
const safeName = (n) => { const x = String(n || '').replace(/[\\/:\u0000-\u001f]+/g, '_').trim().slice(0, 200); return !x || /^\.+$/.test(x) ? 'file' : x }
const kinds = (list) => { const u = [...new Set((list || []).map((x) => x.toUpperCase().replace('JPEG', 'JPG')))]; return u.length > 4 ? `${u.slice(0, 4).join(', ')} and more` : u.join(', ') }
// An error that isn't a tool's own, in a few plain words (no paths, no code).
const plain = (e) => String(e?.message || e || 'it stopped').split('\n')[0].replace(/(\/[^\s:]+)+/g, (p) => path.basename(p)).slice(0, 160)

// The options a run is given, as the form has them: only the tool's own, each as its type takes it.
function checked(t, opts) {
  const v = {}
  for (const o of t.opts || []) {
    let x = opts?.[o.id]
    if (x === undefined || x === null || x === '') x = o.default ?? (o.type === 'check' ? false : '')
    if (o.type === 'check') x = x === true || x === 'true' || x === 1
    else if (o.type === 'number') { x = Number(x); if (!Number.isFinite(x)) x = o.default; x = Math.max(o.min ?? -Infinity, Math.min(o.max ?? Infinity, x)) }
    else if (o.type === 'choice') { x = String(x); if (o.choices.length && !o.choices.some(([c]) => c === x)) x = o.default }
    // A language by its code ("es", "pt-BR"), nothing else: it names the file, and goes to the model.
    else if (o.type === 'language') { x = String(x).trim(); if (!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/i.test(x)) x = '' }
    else {
      const s = x && typeof x === 'object' ? JSON.stringify(x) : String(x)
      x = s.slice(0, o.type === 'paste' ? 500000 : o.type === 'lines' ? 20000 : 2000)
    }
    v[o.id] = x
  }
  const shown = (o) => !o.when || Object.entries(o.when).every(([k, want]) => (Array.isArray(want) ? want.includes(v[k]) : v[k] === want))
  for (const o of t.opts || []) if (o.required && shown(o) && (v[o.id] === '' || v[o.id] == null)) throw why(`${o.label} is needed for ${t.name}.`, null)
  return v
}

// What a tool's function is given (pdf.js, pictures.js, text.js use it).
function context(j, t, opts, tmpDir, here, into = null, person = null) {
  const signal = j.ctl.signal
  const check = () => { if (signal.aborted) throw why('Stopped.', null) }
  // Where a file sent from a device goes: Downloads, or, asked from a device while macOS hasn't let
  // Bridge AI into Downloads yet (its question would wait there with nobody to answer it), a folder
  // of Bridge AI's own, from which the device's Save takes it.
  const sentTo = () => {
    if (here) return downloads()
    try { deps.notFromAfar?.(downloads(), { here }); return downloads() } catch { notedAway(); return deps.madeHere?.() || downloads() }
  }
  let away = false
  const notedAway = () => { if (!away) { away = true; j.notes.push('Kept on the computer in Bridge AI\'s own folder (macOS hasn\'t let Bridge AI into Downloads yet): Save brings it to this device.') } }
  // (A folder given for what's made: there, and nowhere else. For an AI app or Terminal, beside the
  // file or there, never Downloads instead: what it can't write there, it says.)
  const outDir = async (from) => (into || (from?.upload ? sentTo() : from?.dir || sentTo()))
  const strict = !!into || APP_DOORS.has(j.door)
  // A new file, never over one: name, then "name 2", "name 3"…; in Downloads when its folder can't be
  // written. data: bytes, or { file } (made elsewhere, copied in). A name is only ever a name: no
  // folder in it, never . or ..
  const save = async (rawName, data, { from = null, dir = null } = {}) => {
    check()
    const name = safeName(rawName)
    let at = dir || await outDir(from)
    let moved = false
    const ext = path.extname(name)
    const stem = name.slice(0, name.length - ext.length)
    for (let n = 1; n < 1000; n++) {
      const file = path.join(at, n === 1 ? name : `${stem} ${n}${ext}`)
      try {
        await fsp.mkdir(at, { recursive: true })
        if (data?.file) await fsp.copyFile(data.file, file, fs.constants.COPYFILE_EXCL)
        else await fsp.writeFile(file, data, { flag: 'wx' })
        const st = await fsp.lstat(file)
        const out = { abs: file, name: path.basename(file), size: st.size, ino: st.ino, dev: st.dev, loc: await deps.locate?.(file).catch(() => null) }
        j.outputs.push(out)
        if (moved) j.notes.push(`Saved in Downloads: Bridge AI couldn't write in the folder ${from?.name || 'it came from'} is in.`)
        return out
      } catch (e) {
        if (e.code === 'EEXIST') continue
        if (['EACCES', 'EPERM', 'EROFS'].includes(e.code) && strict) throw why(`Bridge AI can't write in the folder ${into ? path.basename(into) : `${from?.name || 'the file'} is in`}.`, into ? 'Give a folder it can write in.' : 'Give a folder it can write in (--out), or copy the file somewhere it can.')
        if (['EACCES', 'EPERM', 'EROFS'].includes(e.code) && !moved && !dir) { at = sentTo(); moved = true; n = 0; continue }
        throw why(`The new file couldn't be saved: ${e.code === 'ENOSPC' ? 'the disk is full' : plain(e)}.`, e.code === 'ENOSPC' ? 'Make some room on the disk and try again.' : null)
      }
    }
    throw why('There are too many files with that name already.', null)
  }
  const folder = async (rawName, { from }) => {
    const name = safeName(rawName)
    const at = await outDir(from)
    for (let n = 1; n < 1000; n++) {
      const d = path.join(at, n === 1 ? name : `${name} ${n}`)
      try { await fsp.mkdir(d); j.outputs.push({ abs: d, name: path.basename(d), size: 0, folder: true, loc: await deps.locate?.(d).catch(() => null) }); return d } catch (e) { if (e.code !== 'EEXIST') throw why(`A folder for them couldn't be made: ${plain(e)}.`, null) }
    }
    throw why('There are too many folders with that name already.', null)
  }
  // A program, with no shell; stopped with the job. Settles with what it printed, or throws what it
  // said (bridgetools says one plain sentence). tool: one that sees the screen (screencapture), run
  // as Bridge AI Screen's in the Mac app (screenhelper.js), never as Bridge AI's.
  const run = (bin, args, { input = null, timeout = 10 * 60_000, okCodes = [0], env = null, tool = null } = {}) => new Promise((resolve, reject) => {
    check()
    const p = tool ? spawnTool(tool, args, { direct: bin }) : spawn(bin, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: env ? { ...process.env, ...env } : process.env })
    let out = '', err = ''
    const timer = setTimeout(() => { p.kill() }, timeout)
    const onAbort = () => { try { p.kill() } catch { /* gone */ } }
    signal.addEventListener('abort', onAbort, { once: true })
    p.stdout.on('data', (b) => { out += b; if (out.length > 64e6) p.kill() })
    p.stderr.on('data', (b) => { err = (err + b).slice(-4000) })
    p.on('error', (e) => { clearTimeout(timer); reject(why(e.code === 'EHELPER' ? e.message : `${path.basename(bin)} couldn't start here: ${e.code === 'ENOENT' ? 'it isn\'t on this computer' : plain(e)}.`, null)) })
    p.on('close', (code) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      if (signal.aborted) return reject(why('Stopped.', null))
      if (okCodes.includes(code)) resolve(out)
      else reject(why(err.trim().split('\n').pop() || `${t.name} stopped before it finished.`, null))
    })
    if (input != null) p.stdin.end(input)
    else p.stdin.end()
  })
  let reader = null
  const c = {
    inputs: j.files, opts, here, person, signal, check,
    get done() { return j.done },
    step: () => { check(); j.done = Math.min(j.total, j.done + 1); j.fraction = null; deps.changed?.(view(j)) },
    progress: (f) => { j.fraction = Math.max(0, Math.min(1, f)); deps.changed?.(view(j)) },
    note: (s) => { j.notes.push(s) },
    text: (s) => { j.text = String(s).slice(0, 20000); j.cut = String(s).length > 20000 },
    // What a local tool found, as the form shows it (its counts, hashes, a comparison).
    data: (x) => { j.data = x },
    save, folder, run,
    // How many files it has made so far, and those after the first n taken back (a way that
    // couldn't finish, before another is tried).
    get saved() { return j.outputs.length },
    unsave: async (n) => { for (const o of j.outputs.splice(n)) await fsp.rm(o.abs, { recursive: true, force: true }).catch(() => {}) },
    tmp: async () => tmpDir,
    // The Mac's own Vision and PDFKit (native/bridgetools), when it's here.
    mac: hasHelper(),
    helper: (args, o = {}) => run(helperBin(), args, o),
    pictures: { ok: pictures.ok, forPdf: (input) => pictures.forPdf(c, input), jpegFrom: pictures.jpegFrom },
    copy: (s) => (deps.copy ? deps.copy(s) : pbcopy(s)),
    textOf: (file, max) => deps.textOf(file, max),
    get model() { return j.model },
    get voices() { return j.voices || [] },
    // (One voice for all of a job: another whose download ends meanwhile makes its sound at another rate.)
    speakNatural: async (words) => { reader ??= { voice: (await voices()).natural, lang: deps.lang?.() || 'en' }; return deps.voice.speak(words, { engine: 'natural', ...reader }) },
    get espeak() { return j.espeak },
  }
  return c
}

// Capture Text's words, on this Mac's clipboard.
const pbcopy = (text) => new Promise((resolve) => {
  const p = spawn(process.env.BRIDGE_PBCOPY || '/usr/bin/pbcopy', [], { stdio: ['pipe', 'ignore', 'ignore'] })
  p.on('error', () => resolve())
  p.on('close', () => resolve())
  p.stdin.end(text)
})

// Before a run that needs one: the model a translation goes to, and the voices to read with.
async function prepare(j, t) {
  if (t.id === 'text-translate' || t.id === 'pdf-translate') {
    const bytes = (j.files || []).reduce((n, f) => n + (f.size || 0), 0)
    const tokens = Math.ceil(bytes / 3.2) + 500
    const m = await deps.model.pick('', { tokens, short: bytes <= 24_000 }).catch((e) => { throw why(e.message, 'Add a model in Settings › Agents & Models › Model Providers.') })
    j.model = { id: m.id, label: m.label, reply: deps.model.reply }
  }
  if (t.id === 'text-speak') { j.voices = (await voices()).list; j.espeak = (await deps.espeak?.().catch(() => null)) || 'espeak-ng' }
}
