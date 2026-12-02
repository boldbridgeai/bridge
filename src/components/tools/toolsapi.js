// Bridge AI's tools in the app (src/tools.js lists them; server/tools/ runs them): the catalog as
// this computer has it, the files picked in Studio or an agent's Files (for ⌘K), the ways a tool is
// opened (ToolHost.jsx shows its form, ToolDialog.jsx, or the tools that fit some files), a run, the
// jobs, and a job handed to Chief of Staff.
import { useEffect, useState } from 'react'
import { api, apiOn, apiUrl, cloudOnly, usePoll, refetch, viaRelay } from '../../api.js'
import { useFeature } from '../../trials.js'
import { t } from '../../i18n/index.js'
import { TOOLS, ASKS, GROUPS, fits, extOf, toolSaid, atOnce, askText, groupLabel } from '../../tools.js'
import { asked } from '../../counts.js'

export { TOOLS, ASKS, GROUPS, fits, extOf, atOnce, askText, groupLabel }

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
// The tools that take these files, as this computer has them; the jobs for Chief of Staff that do.
export const toolsFor = (cat, files) => (cat?.tools || []).filter((x) => x.files !== 'none' && fits(x, files.map((f) => f.name), x))
export const asksFor = (cat, files) => (cat?.asks || []).filter((a) => askTakes(a, files))
function askTakes(a, files) {
  if (!files.length || a.needs !== 'files') return false
  const dirs = files.every((f) => f.dir)
  if (a.id === 'rename' || a.id === 'duplicates' || a.id === 'space') return files.length === 1 && dirs
  if (a.id === 'zip') return true
  if (dirs) return false
  const exts = files.map((f) => extOf(f.name))
  if (a.id === 'json') return files.length === 1 && exts[0] === 'json'
  if (a.id === 'csv-json') return files.length === 1 && ['csv', 'json'].includes(exts[0])
  if (a.id === 'words') return files.length === 1 && ['txt', 'md', 'markdown', 'docx', 'pdf', 'rtf'].includes(exts[0])
  if (a.id === 'diff') return files.length === 2
  if (a.id === 'hash') return files.length === 1
  return false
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
export const offerTools = (files, door = 'menu') => window.dispatchEvent(new CustomEvent('bridge-tool', { detail: { id: null, files, door } }))

// The Tools part of a file's right-click menu (Studio's home, an agent's Files: FileExtras.jsx Menu
// items): the tools for these files, the few first, then all of them; for a folder, the jobs Chief
// of Staff does with one. A tool that asks nothing runs at once; one that does opens its form (…).
export function toolsMenuItems(cat, files, { onError = () => {}, chief = true } = {}) {
  if (!cat || !files.length) return []
  const fit = toolsFor(cat, files)
  const jobs = chief ? asksFor(cat, files) : []
  if (!fit.length && !jobs.length) return []
  return [
    'sep',
    { head: t('Tools for {what}', { what: filesLabel(files) }) },
    ...fit.slice(0, 4).map((x) => ({ label: atOnce(x) ? t(x.name) : `${t(x.name)}…`, icon: x.icon, run: () => openTool(x.id, files, 'menu', { now: atOnce(x) }) })),
    ...(fit.length ? [] : jobs.slice(0, 3).map((a) => ({ label: `${t(a.name)}…`, icon: a.icon, title: t('Chief of Staff does it'), run: () => askChief(a, files).catch((e) => onError(e.message)) }))),
    (fit.length > 4 || (fit.length > 0 && jobs.length > 0)) && { label: t('All tools…'), icon: 'toolbox', run: () => offerTools(files, 'menu') },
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
  remember(j, machine)
  return j
}
export const stopJob = (j) => apiOn(j.machine || null, `/tools/jobs/${j.id}/stop`, { method: 'POST' }).catch(() => {})

// ---------- Jobs ----------
// The jobs this window started (each with the computer it ran on), as they move: asked again when
// the computer says tools changed (its live feed), and every second while one is running.
const mine = new Map() // id -> job
const subs = new Set()
const told = () => { for (const f of subs) f([...mine.values()]) }
// A job that's done says so to the window, so the folders open there show what it made.
function remember(j, machine = null) {
  if (!j?.id) return
  const was = mine.get(j.id)
  mine.set(j.id, { ...was, ...j, machine })
  if (j.state !== 'running' && was?.state !== j.state && j.outputs?.length) window.dispatchEvent(new CustomEvent('bridge-tools-made', { detail: { id: j.id } }))
  told()
}
export function forget(id) { mine.delete(id); told() }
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
// Started in Chief of Staff (its main thread): at once when it has what it needs (the files, or
// nothing to ask), else in its message box with the blanks to fill. Opens it either way.
export async function askChief(ask, files = []) {
  const paths = files.map((f) => f.full || f.file || f.path).filter(Boolean)
  const said = askText({ ...ask, prompt: ask.prompt && t(ask.prompt), blank: ask.blank && t(ask.blank), within: ask.within && t(ask.within) }, paths)
  const { text } = said
  // A file's name is only ever its name: one with quotes or a line break in it (which could read as
  // words to Chief of Staff) goes in its message box for you to look at, not straight to it.
  const ready = said.ready && !paths.some((p) => /["`\u0000-\u001f]/.test(p))
  asked(ask.id)
  let pane = null
  try {
    const f = await api('/fleet')
    pane = (f.agents.find((a) => a.chief && a.thread?.main) || f.agents.find((a) => a.chief))?.paneId || null
    if (!pane) pane = (await api('/chief/launch', { method: 'POST' })).paneId
  } catch (e) { throw new Error(e.message) }
  if (ready) await api(`/agents/${encodeURIComponent(pane)}/prompt`, { method: 'POST', body: { text, typed: true } })
  else {
    try {
      const key = `cc-draft-${pane}`
      localStorage.setItem(key, JSON.stringify({ text, files: [] }))
    } catch { /* no storage: it opens without it */ }
    window.dispatchEvent(new CustomEvent('bridge-draft', { detail: { pane } }))
  }
  window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: pane, view: 'chat' } }))
  refetch('/fleet')
  return { pane, ready }
}
