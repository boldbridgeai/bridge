// Bridge AI's tools in the app (src/tools.js lists them; server/tools/ runs them): the catalog as
// this computer has it, the files picked in Studio or an agent's Files (for ⌘K), the ways a tool is
// opened (ToolHost.jsx shows its form, ToolDialog.jsx, or the tools that fit some files), a run, the
// jobs, and a job handed to Chief of Staff.
import { useEffect, useMemo, useState } from 'react'
import { api, apiOn, apiUrl, cloudOnly, usePoll, refetch, viaRelay, onThisComputer } from '../../api.js'
import { useFeature } from '../../trials.js'
import { t } from '../../i18n/index.js'
import { TOOLS, ASKS, GROUPS, fits, extOf, toolSaid, atOnce, askText, asksFirst, groupLabel, groupColor, keptOf, offered, secret } from '../../tools.js'
import { usePhoneTools } from '../../phonetools/catalog.js'
import { asked } from '../../counts.js'
import { unasked } from '../../../shared/remote.js'

export { TOOLS, ASKS, GROUPS, fits, extOf, atOnce, askText, asksFirst, groupLabel, groupColor, keptOf, offered }

// ---------- The catalog ----------
// What this computer offers (null until it's in, or while Tools is off): { tools, asks, groups,
// platform, downloads }. Kept for what can't wait for it (a message box hearing a tool's name).
let known = null
export const catalogNow = () => known
export function useTools() {
  const on = useFeature('tools') && !cloudOnly
  const { data } = usePoll(on ? '/tools' : null, 10 * 60 * 1000)
  useEffect(() => { if (on && data) known = data; if (!on) known = null }, [on, data])
  return on ? data : null
}
// What the Tools page offers where you are (src/tools.js offered), which every count of tools counts,
// Home's as the page's: on a phone, its own tools too. null until it's all in.
export function useOffered() {
  const cat = useTools()
  const mine = usePhoneTools(viaRelay)
  return useMemo(() => (!cat || (viaRelay && !mine) ? null : offered(cat, { mine: mine?.tools, here: onThisComputer() })), [cat, mine])
}
// The group's name here (This Mac, This PC, This Computer).
export const groupName = (cat, id) => { const g = GROUPS.find((x) => x.id === id); return g ? t(groupLabel(g, cat?.platform)) : id }

// What a file's kind is called, in a word (for "Tools for 2 PDFs").
const KIND = { pdf: 'pdf', jpg: 'picture', jpeg: 'picture', png: 'picture', heic: 'picture', heif: 'picture', webp: 'picture', gif: 'picture', tif: 'picture', tiff: 'picture', avif: 'picture', bmp: 'picture' }
export function filesLabel(files) {
  if (files.length === 1) return files[0].name
  const kinds = new Set(files.map((f) => KIND[extOf(f.name)] || 'file'))
  const k = kinds.size === 1 ? [...kinds][0] : 'file'
  return k === 'pdf' ? t('{n} PDFs', { n: files.length }) : k === 'picture' ? t('{n} pictures', { n: files.length }) : t('{n} files', { n: files.length })
}
// The tools that take these files, as this computer has them (never a folder); the jobs for Chief
// of Staff that do. any: the ones that take any file too (Hash a File), which aren't what makes a
// file's Tools button or menu worth showing.
const anyFile = (x) => (x.takes || []).includes('*')
export const toolsFor = (cat, files, { any = false } = {}) => (files.some((f) => f.dir) ? [] : (cat?.tools || []).filter((x) => x.files !== 'none' && (any || !anyFile(x)) && fits(x, files.map((f) => f.name), x)))
// (One made for these files first: Unzip before Zip Files for an archive.)
const own = (a) => ((a.fields || []).some((f) => f.takes) ? 1 : 0)
export const asksFor = (cat, files) => (cat?.asks || []).filter((a) => askTakes(a, files)).sort((a, b) => own(b) - own(a))
// A job takes what's picked when its form has a place for it: one folder (Rename Many Files), files
// or a folder (Zip Files), an archive (Unzip). Never another computer's files: this computer's Chief
// of Staff can't reach them.
function askTakes(a, files) {
  if (!files.length || files.some((f) => f.machine)) return false
  const field = (a.fields || []).find((f) => f.type === 'folder' || f.type === 'paths')
  if (!field) return false
  if (field.type === 'folder') return files.length === 1 && !!files[0].dir
  if (field.one && files.length > 1) return false
  return !field.takes || files.every((f) => !f.dir && field.takes.includes(extOf(f.name)))
}

// ---------- What's picked ----------
// The files picked where you are (Studio's home, an agent's Files): ⌘K offers the tools for them.
// Each: { root, path, name, dir, machine } (machine: another of your computers', or null).
let current = { files: [], from: null }
export function shareSelection(files, from) { current = { files: files || [], from } }
export function dropSelection(from) { if (current.from === from) current = { files: [], from: null } }
export const selection = () => current.files

// ---------- Opening ----------
// A tool's form (id), or the tools for some files (no id). files: as picked, { root, path, name,
// machine }, or { blob } (a file of this device's, sent when it runs), or { file } (a path on this
// computer: the desktop app's). door: how it was reached (usage stats).
export const openTool = (id, files = [], door = 'page', more = {}) => window.dispatchEvent(new CustomEvent('bridge-tool', { detail: { id, files, door, ...more } }))
// A job for Chief of Staff (id), with the files picked: its form, or, for one that asks nothing,
// Chief of Staff started on it.
export const openAsk = (id, files = [], door = 'page') => window.dispatchEvent(new CustomEvent('bridge-tool', { detail: { ask: id, files, door } }))
export const offerTools = (files, door = 'menu') => window.dispatchEvent(new CustomEvent('bridge-tool', { detail: { id: null, files, door } }))

// The Tools part of a file's right-click menu (Studio's home, an agent's Files: FileExtras.jsx Menu
// items): the tools for these files, the few first, then all of them; for a folder, the jobs Chief
// of Staff does with one. A tool that asks nothing runs at once; one that does opens its form (…).
export function toolsMenuItems(cat, files, { chief = true } = {}) {
  if (!cat || !files.length) return []
  const fit = toolsFor(cat, files)
  const any = toolsFor(cat, files, { any: true }).filter(anyFile)
  const jobs = chief ? asksFor(cat, files) : []
  if (!fit.length && !jobs.length && !any.length) return []
  const tool = (x) => ({ label: atOnce(x) ? t(x.name) : `${t(x.name)}…`, icon: x.icon, run: () => openTool(x.id, files, 'menu', { now: atOnce(x) }) })
  // (The tools made for this kind of file first; with none, Chief of Staff's jobs for it, and the
  // ones any file takes.)
  return [
    'sep',
    { head: t('Tools for {what}', { what: filesLabel(files) }) },
    ...fit.slice(0, 4).map(tool),
    ...(fit.length ? [] : jobs.slice(0, 3).map((a) => ({ label: `${t(a.name)}…`, icon: a.icon, title: t('Chief of Staff does it'), run: () => openAsk(a.id, files, 'menu') }))),
    ...(fit.length ? [] : any.filter((x) => x.files !== 'join' || files.length >= (x.min || 1)).slice(0, 2).map(tool)),
    (fit.length > 4 || (fit.length > 0 && (jobs.length > 0 || any.length > 0))) && { label: t('All tools…'), icon: 'toolbox', run: () => offerTools(files, 'menu') },
  ].filter(Boolean)
}

// ---------- Running ----------
// One of this device's files sent to the computer first (as a message box's attachment is).
export async function sendUp(file, machine = null) {
  if (file.size > 50 * 1024 * 1024) throw new Error(t('{name} is too big to send from here (over 50 MB). Use it from Files on the computer.', { name: file.name }))
  const r = await fetch(machine ? `/m/${machine}/api/upload?name=${encodeURIComponent(file.name)}` : apiUrl(`/upload?name=${encodeURIComponent(file.name)}`), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || t('{name} couldn\'t be sent to the computer.', { name: file.name }))
  return { upload: j.path, name: file.name }
}
// Runs it: resolves with the job as it is after a moment (asked again until it's done: useJob).
export async function runTool({ id, files, opts = {}, door = 'page', machine = null }) {
  const inputs = []
  for (const f of files) {
    if (f.blob) inputs.push(await sendUp(f.blob, machine))
    else if (f.file) inputs.push({ file: f.file })
    else if (f.upload) inputs.push({ upload: f.upload, name: f.name })
    else inputs.push({ root: f.root, path: f.path })
  }
  const j = await apiOn(machine, '/tools/run', { method: 'POST', body: { tool: id, inputs, opts, door } })
  // (What it was run on, kept in this window, so its form comes back as it was from the tray.)
  remember(j, machine, { form: { files, opts, door } })
  return j
}
export const stopJob = (j) => apiOn(j.machine || null, `/tools/jobs/${j.id}/stop`, { method: 'POST' }).catch(() => {})

// ---------- Jobs ----------
// The jobs this window started (each with the computer it ran on), as they move: asked again when
// the computer says tools changed (its live feed), and every second while one is running. Each also
// has, in this window only: form (what it was run on: { files, opts, door }), screen and tab (a tool
// with a screen of its own, and the part of it, that shows it), and mini (minimized: put in the
// tray from its form or screen while it ran, so its end is news).
const mine = new Map() // id -> job
const subs = new Set()
const told = () => { for (const f of subs) f([...mine.values()]) }
// A job that's done says so to the window, so the folders open there show what it made.
function remember(j, machine = null, more = {}) {
  if (!j?.id) return
  const was = mine.get(j.id)
  mine.set(j.id, { ...was, ...j, machine, ...more })
  if (j.state !== 'running' && was?.state !== j.state && j.outputs?.length) window.dispatchEvent(new CustomEvent('bridge-tools-made', { detail: { id: j.id } }))
  told()
  if (j.state === 'running') tick()
}
export function forget(id) { if (mine.delete(id)) told() }
// Minimized: its form or screen gone while it runs, the job in the tray (JobTray.jsx) until it's
// opened again or, once it's ended, its card is closed. A screen's job (MachineTool.jsx) is put in
// this window's jobs as it's minimized, with the screen that shows it.
export function minimize(j, more = {}) {
  if (!j?.id) return
  remember(j, mine.get(j.id)?.machine ?? j.machine ?? null, { ...more, mini: true })
}
export const jobNow = (id) => mine.get(id) || null
async function look() {
  const running = [...mine.values()].filter((j) => j.state === 'running')
  for (const j of running) { const x = await apiOn(j.machine, `/tools/jobs/${j.id}`).catch(() => null); if (x) remember(x, j.machine) }
  return running.length
}
let ticking = null
function tick() {
  if (ticking) return
  ticking = setInterval(async () => { if (!(await look())) { clearInterval(ticking); ticking = null } }, 1000)
}
if (typeof window !== 'undefined') window.addEventListener('bridge-changed', (e) => { if (e.detail === 'tools') look() })
export function useJobs() {
  const [list, setList] = useState(() => [...mine.values()])
  useEffect(() => { const f = (l) => { setList(l); if (l.some((j) => j.state === 'running')) tick() }; subs.add(f); f([...mine.values()]); return () => subs.delete(f) }, [])
  return list
}
export const jobOf = (list, id) => list.find((j) => j.id === id) || null
// How far a job has got, 0 to 1, or null when it can't say.
export const fractionOf = (j) => (j.fraction != null ? j.fraction : j.total > 1 ? j.done / j.total : null)
// A job's form or screen, opened again from the tray, a notification or the toast that it ended
// (ToolHost.jsx): as it was, while it runs, or with what it made.
export const openJob = (id) => window.dispatchEvent(new CustomEvent('bridge-tool-job', { detail: { id } }))

// ---------- The tray ----------
// What runs in this window itself and was minimized (a tool the phone runs, PhoneTool.jsx): its card
// in the tray beside the computer's jobs, as it says it is ({ key, name, icon, color, state: running,
// done, failed or stopped, line, why, fix, frac, at, open(), stop(), close() }).
const works = new Map()
const workSubs = new Set()
const workTold = () => { for (const f of workSubs) f([...works.values()]) }
export function putWork(key, x) { works.set(key, { at: works.get(key)?.at || Date.now(), ...x, key }); workTold() }
export function dropWork(key) { if (works.delete(key)) workTold() }
export const workRunning = () => [...works.values()].some((x) => x.state === 'running')
export function useWorks() {
  const [list, setList] = useState(() => [...works.values()])
  useEffect(() => { workSubs.add(setList); setList([...works.values()]); return () => workSubs.delete(setList) }, [])
  return list
}
// A line at the foot of the window (the tray's, JobTray.jsx): { text, tone, act: { label, run }, ms }.
let note = null
const noteSubs = new Set()
export function sayNote(text, more = {}) {
  note = text ? { text, at: Date.now(), ...more } : null
  for (const f of noteSubs) f(note)
}
export function useNote() {
  const [n, setN] = useState(note)
  useEffect(() => { noteSubs.add(setN); setN(note); return () => noteSubs.delete(setN) }, [])
  return n
}
// Closed while it runs: it keeps going, in the tray, said the first time (in this browser) and not
// again.
const SAID_KEY = 'bridge-tools-said-keeps'
export function keepsGoing(name) {
  try { if (localStorage.getItem(SAID_KEY) === '1') return; localStorage.setItem(SAID_KEY, '1') } catch { /* no storage: said each time */ }
  sayNote(t('{name} keeps going in the corner. Open it there when you want it.', { name }), { ms: 6000 })
}

// ---------- Every job on the computer ----------
// The jobs running on this computer, and the ones that ended in the last few minutes, wherever they
// were started (another window, the phone, an AI app, Terminal), and whether the computer is kept
// awake for them (server/tools/index.js active()): for the Tools page and Home. Asked again each
// second while one runs, when the computer says tools changed, and else every half minute. null
// while Tools is off.
export function useRunning({ enabled = true } = {}) {
  const on = useFeature('tools') && !cloudOnly && enabled
  const [busy, setBusy] = useState(false)
  const { data, refresh } = usePoll(on ? '/tools/jobs' : null, busy ? 1000 : 30_000)
  useEffect(() => { setBusy(!!data?.running?.length) }, [data])
  useEffect(() => {
    if (!on) return undefined
    const f = (e) => { if (e.detail === 'tools') refresh() }
    window.addEventListener('bridge-changed', f)
    return () => window.removeEventListener('bridge-changed', f)
  }, [on, refresh])
  return on ? data : null
}

// ---------- Kept work ----------
// What each tool's form was left with (server/tools/kept.js): its files, options and typed text, for
// 7 days, on the computer that runs it, so this computer's window and the phone see the same. Off in
// Settings › You › Tools (Keep Your Work). { on, days, items: [{ tool, at, files, opts, typed }] }.
export function useKept() {
  const on = useFeature('tools') && !cloudOnly
  const { data } = usePoll(on ? '/tools/work' : null, 60_000)
  return on ? data : null
}
// One tool's, as it was left (null: nothing kept, or Keep Your Work is off).
export const keptFor = (id, machine = null) => apiOn(machine, '/tools/work').then((d) => (d?.on === false ? null : d?.items?.find((w) => w.tool === id) || null), () => null)
// A form's work, kept a moment after it changes, and at once as it closes (keepNow), so what was
// picked just before isn't lost. A file of this device's own, or one sent from it, isn't kept: only
// where a file is on the computer, never a file's contents. A password isn't even sent (secret).
const saving = new Map() // tool -> { timer, send }
// (At once, as the page goes, a request that outlives it: one small enough, as browsers allow.)
const OUTLIVES = 60_000
export function keepWork(id, { files = [], opts = {}, typed = {} }, machine = null) {
  clearTimeout(saving.get(id)?.timer)
  const tool = TOOLS.find((x) => x.id === id)
  const unsecret = (list, values) => Object.fromEntries(Object.entries(values).filter(([k]) => !secret((list || []).find((o) => o.id === k) || { id: k })))
  const body = {
    files: files.filter((f) => !f.blob && !f.upload).map((f) => ({ root: f.root, path: f.path, file: f.file, name: f.name, size: f.size, machine: f.machine || null })),
    opts: unsecret(tool?.opts, opts),
    typed: unsecret(tool?.fields, typed),
  }
  const send = (now = false) => {
    saving.delete(id)
    const keepalive = now === true && JSON.stringify(body).length < OUTLIVES
    return apiOn(machine, `/tools/work/${encodeURIComponent(id)}`, { method: 'PUT', body, ...(keepalive ? { keepalive } : {}) }).then(() => refetch('/tools/work'), () => {})
  }
  saving.set(id, { timer: setTimeout(send, 600), send })
}
// What's waiting to be kept, sent now: one tool's (its form closing), or every form's (the window
// going); resolves once the computer has it.
export const keepNow = (id = null) => Promise.all([...saving].filter(([k]) => id == null || k === id).map(([, s]) => { clearTimeout(s.timer); return s.send(true) }))
// The window going: a tab or the desktop app's window closed (beforeunload, then pagehide), the
// phone's app sent to the background (hidden: it may never come back). The desktop app asks too,
// before it quits or as a window closes (desktop/toolprogress.js keepForms).
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => { keepNow() })
  window.addEventListener('pagehide', () => { keepNow() })
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') keepNow() })
  window.bridgeKeepWork = () => keepNow().then(() => true)
}
// One tool's kept work let go (Start Afresh), or all of it (Clear).
export async function clearKept(id = null, machine = null) {
  if (id) { clearTimeout(saving.get(id)?.timer); saving.delete(id) }
  await apiOn(machine, id ? `/tools/work/${encodeURIComponent(id)}` : '/tools/work', { method: 'DELETE' })
  refetch('/tools/work')
}
// A kept tool's line for Recent: its file, or what was typed, in your words.
export function keptLine(w) {
  const k = keptOf(w)
  if (k.file) return k.more ? t('{name} and {n} more', { name: k.file, n: k.more }) : k.file
  if (k.lines) return t('{n} lines kept', { n: k.lines })
  if (k.text) return `“${k.text}”`
  return t('Its options kept')
}

// A file a job made: opened in Studio when Studio opens it, else in its own app on the computer;
// shown in Finder; or downloaded to this device (a phone, another computer's window).
export const outputUrl = (j, o) => `${j.machine ? `/m/${j.machine}` : ''}/api${o.url.replace(/^\/api/, '')}`
export const here = () => !viaRelay

// ---------- Saying a tool's name ----------
// In Chief of Staff's message box, with files attached: a message that's just a tool's name runs it
// on them at once, with no model (when its form asks nothing; else its form opens). files: the
// attachments ({ name, path }). Returns the tool, or null when it's a message for Chief of Staff.
export function toolInWords(text, files) {
  const cat = catalogNow()
  if (!cat || !files.length) return null
  return toolSaid(text, files.map((f) => f.name), cat.tools) || null
}

// ---------- Jobs for Chief of Staff ----------
// A file's or a folder's path on this computer, as Chief of Staff reads it (a job form's list: its
// path as picked, or asked of Files for one named by its root and path, as Studio's Tools button
// on an open file names it).
async function pathOf(x) {
  if (typeof x === 'string') return x
  if (x.path) return x.path
  if (x.root != null && x.rel != null) {
    const i = await api(`/files/info?root=${encodeURIComponent(x.root)}&path=${encodeURIComponent(x.rel)}`).catch(() => null)
    if (i?.full) return i.full
  }
  throw new Error(t('Where {name} is couldn\'t be found on this computer.', { name: x.name || x.rel || '' }))
}
// A job's form as Chief of Staff gets it: each folder or list of files as paths (values: the form's,
// a paths field as { list, typed }).
async function asPaths(ask, values) {
  const out = { ...values }
  for (const f of ask.fields || []) {
    const v = values[f.id]
    if (f.type === 'paths') out[f.id] = v?.list?.length ? await Promise.all(v.list.map(pathOf)) : v?.typed?.trim() ? [v.typed.trim()] : []
  }
  return out
}
// Started in Chief of Staff (its main thread, started first if it isn't running), with the words
// its form made: at once. Opens it.
export async function askChief(ask, values = {}) {
  const v = await asPaths(ask, values)
  const { text, missing } = askText({ ...ask, prompt: ask.prompt && t(ask.prompt), within: ask.within && t(ask.within) }, v)
  if (missing) throw new Error(t('{field} is needed.', { field: t(missing.label) }))
  // A file's name is only ever its name: one with quotes or a line break in it (which could read as
  // words to Chief of Staff) goes in its message box for you to look at, not straight to it.
  const paths = (ask.fields || []).filter((f) => f.type === 'folder' || f.type === 'paths').flatMap((f) => [].concat(v[f.id] || []))
  const ready = !paths.some((p) => /["`\u0000-\u001f]/.test(p))
  asked(ask.id)
  let pane = null
  try {
    const f = await api('/fleet')
    pane = (f.agents.find((a) => a.chief && a.thread?.main) || f.agents.find((a) => a.chief))?.paneId || null
    if (!pane) pane = (await api('/chief/launch', { method: 'POST' })).paneId
  } catch (e) { throw new Error(e.message) }
  if (!pane) throw new Error(t('Chief of Staff couldn\'t start.'))
  if (ready) await api(`/agents/${encodeURIComponent(pane)}/prompt`, { method: 'POST', body: { text, typed: true, screen: false } })
  else {
    try {
      const key = `cc-draft-${pane}`
      localStorage.setItem(key, JSON.stringify({ text: unasked(text), files: [] }))
    } catch { /* no storage: it opens without it */ }
    window.dispatchEvent(new CustomEvent('bridge-draft', { detail: { pane } }))
  }
  window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: pane, view: 'chat' } }))
  refetch('/fleet')
  return { pane, ready }
}
// Anything else about some files, in your words (the tools for some files' last line).
// (Its English is marked for the translations, and translated where it shows, as src/tools.js's is.)
const tx = (s) => s
export const OTHER = { id: 'other', icon: 'helm', name: tx('Ask Chief of Staff'), group: 'files', about: tx('Chief of Staff gets the files, and what you ask about them.'),
  fields: [{ id: 'files', type: 'paths', label: tx('Files'), required: true }, { id: 'what', type: 'paste', rows: 3, label: tx('What you need'), placeholder: tx('Summarize them, and say what\'s different'), required: true }],
  prompt: tx('About {files}: {what}') }
