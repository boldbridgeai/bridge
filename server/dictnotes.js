// Your dictations as Markdown, a note a day, beside your meetings' notes: Settings › Meetings &
// Voice › Dictation › Dictation History › Save them as Markdown too (off until you turn it on) puts
// them in the folder meetings are saved in, under Dictations (<folder>/Dictations/2026-12-01.md),
// each with the time and the app or agent it went to. A day's note is written a few seconds after
// one of its dictations is added, changed or deleted, and every day's once when it's turned on.
//
// Each is settled as a meeting's note is (shared/notesync.js): in an Obsidian vault what you write
// outside Bridge AI's part stays; a note whose part you changed isn't updated by itself (Settings
// says so, the note says bridge_update: waiting) until Save all again keeps yours beside it. A day
// with none left (deleted, or older than you keep them for) keeps its note, marked bridge_deleted.
// Bridge AI Sync takes the same notes (syncDays, day), when you let it have your dictations.
//
// What's kept about them is in the data folder (dictation-notes.json): the hash of Bridge AI's part
// of each note as written, the notes left as you changed them, and when the last was written or why
// it couldn't be.
import fs from 'node:fs'
import path from 'node:path'
import * as dictations from './dictations.js'
import * as notesync from '../shared/notesync.js'
import * as counts from './counts.js'
import { dataFile, writeFileAtomic } from './paths.js'

let cfg = {}
let notesFolder = () => null
let vaultOf = async () => null
// folder(): where meetings are saved; vault(dir): the Obsidian vault it's in.
// Turned on (not as Bridge AI starts): every day's note written once.
let wasOn = false
let started = false
export function configure(c, { folder, vault } = {}) {
  cfg = c || {}
  if (folder) notesFolder = folder
  if (vault) vaultOf = vault
  if (on() && !wasOn && started) saveAll().catch(() => {})
  wasOn = on()
}
export const start = () => { started = true }
export const on = () => cfg.dictation?.saveNotes === true && dictations.keeping()
export const folder = () => path.join(notesFolder(), 'Dictations')

const STATE = dataFile('dictation-notes.json')
const readState = () => { try { const j = JSON.parse(fs.readFileSync(STATE, 'utf8')); return { files: j.files || {}, held: j.held || [], last: j.last || null, error: j.error || null } } catch { return { files: {}, held: [], last: null, error: null } } }
const saveState = (s) => { try { writeFileAtomic(STATE, JSON.stringify(s), { mode: 0o600 }) } catch { /* said next time it's read */ } }

const pad = (n) => String(n).padStart(2, '0')
export const dayOf = (at) => { const d = new Date(at); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
const DAY = /^\d{4}-\d{2}-\d{2}$/
// Where one went: the agent (or Chief of Staff), else the app, else a terminal or a box in Bridge AI.
const whereOf = (r) => (r.agent ? (r.agent.chief ? 'Chief of Staff' : r.agent.name || 'An agent') : r.app?.name || (r.place === 'terminal' ? 'A terminal' : r.place === 'field' ? 'Bridge AI' : ''))

// A day's dictations, oldest first, as a note's properties and Bridge AI's part.
export function render(date, items) {
  const d = new Date(`${date}T12:00:00`)
  const title = `Dictations, ${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`
  const said = items.map((r) => { const t = new Date(r.at); return `### ${pad(t.getHours())}:${pad(t.getMinutes())}${whereOf(r) ? ` · ${whereOf(r)}` : ''}\n\n${String(r.text).trim()}` })
  const last = items.length ? items[items.length - 1].at : `${date}T00:00:00.000Z`
  return {
    front: [['type', ' dictations'], ['title', ` ${JSON.stringify(title)}`], ['date', ` ${date}`], ['count', ` ${items.length}`], ['updated', ` ${new Date(last).toISOString()}`], ['tags', ' ["dictation"]'], ['source', ' bridge-ai']],
    block: [`# ${title}`, ...said].join('\n\n'),
  }
}
async function byDay() {
  const out = new Map()
  for (const r of await dictations.all()) { const k = dayOf(r.at); if (!out.has(k)) out.set(k, []); out.get(k).push(r) }
  return out
}
const revOf = (items) => notesync.hashOf(JSON.stringify(items.map((r) => [r.id, r.at, r.text, whereOf(r)])))

// ---------- Saved in your notes folder ----------
const readNote = (f) => fs.promises.readFile(f, 'utf8').catch((e) => { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null; throw e })
async function writeWhole(file, text) {
  await fs.promises.mkdir(path.dirname(file), { recursive: true })
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`)
  try { await fs.promises.writeFile(tmp, text); await fs.promises.rename(tmp, file) } catch (e) {
    await fs.promises.rm(tmp, { force: true }).catch(() => {})
    if (!['EPERM', 'EACCES', 'EBUSY', 'EXDEV'].includes(e.code)) throw e
    await fs.promises.writeFile(file, text)
  }
}
// One day's note as its dictations are now. force: Bridge AI's version even over your changes
// (yours kept beside it first).
async function saveDay(date, groups, st, { force = false } = {}) {
  const items = groups.get(date) || []
  const file = path.join(folder(), `${date}.md`)
  const cur = await readNote(file)
  if (!items.length) {
    if (cur != null && st.files[file]) {
      const marked = notesync.mark(cur, [['bridge_deleted', dayOf(Date.now())], ['bridge_update', null]])
      if (marked && marked !== cur) await writeWhole(file, marked)
    }
    delete st.files[file]
    st.held = st.held.filter((f) => f !== file)
    return 'gone'
  }
  const next = render(date, items)
  const vault = await vaultOf(path.dirname(file))
  const out = notesync.settle(cur, { front: cfg.meetings?.frontmatter !== false ? next.front : null, block: next.block }, { marked: !!vault, was: st.files[file] || null, force })
  if (out.state === 'held') {
    if (!st.held.includes(file)) st.held.push(file)
    if (out.text !== cur) await writeWhole(file, out.text)
    return 'held'
  }
  if (out.copy != null) await writeWhole(await notesync.keptName(file, (p) => fs.promises.access(p).then(() => true, () => false)), notesync.asKept(out.copy, dayOf(Date.now())))
  if (out.text !== cur) await writeWhole(file, out.text)
  st.files[file] = out.rev
  st.held = st.held.filter((f) => f !== file)
  return out.state
}
// The days given (null: every day with a note or a dictation), one after another.
let chain = Promise.resolve()
async function saveDays(dates, opts = {}) {
  const run = chain.then(async () => {
    const st = readState()
    const groups = await byDay()
    const days = dates || [...new Set([...groups.keys(), ...Object.keys(st.files).map((f) => path.basename(f, '.md')).filter((d) => DAY.test(d))])]
    let n = 0
    try {
      for (const d of days) { const s = await saveDay(d, groups, st, opts); if (s === 'new' || s === 'updated') n++ }
      st.last = { at: new Date().toISOString(), days: days.length }
      st.error = null
      if (n) counts.add('notes.dictationDays', n)
    } catch (e) {
      st.error = { at: new Date().toISOString(), why: e?.code === 'EPERM' || e?.code === 'EACCES' ? `Bridge AI isn't allowed to write to ${folder()}.` : String(e?.message || e).slice(0, 300) }
      counts.add('notes.saveFailed')
    }
    saveState(st)
    return { saved: n, error: st.error?.why || null, held: st.held.length }
  })
  chain = run.catch(() => {})
  return run
}
export const saveAll = (opts) => saveDays(null, opts)
// Dictations changed (their times; null: all of them deleted): their days written a few seconds on.
const soon = new Map()
export function changed(ats) {
  if (!on()) return
  const days = ats ? [...new Set(ats.map(dayOf))] : [null]
  for (const d of days) {
    clearTimeout(soon.get(d))
    soon.set(d, setTimeout(() => { soon.delete(d); saveDays(d ? [d] : null).catch(() => {}) }, Number(process.env.BRIDGE_DICTATION_NOTES_MS || 3000)))
  }
}
// For Settings: on or off, where, when the last was written or why it couldn't be, and the notes
// left as you changed them.
export function status() {
  const st = readState()
  return { on: on(), folder: folder(), last: st.last, error: st.error, held: st.held }
}

// ---------- For Bridge AI Sync ----------
// Each day with dictations and a mark of what's in it, so a sync fetches only the days that changed.
export async function syncDays() {
  return [...(await byDay())].map(([date, items]) => ({ date, count: items.length, rev: revOf(items) }))
}
export async function day(date) {
  if (!DAY.test(String(date))) throw Object.assign(new Error('That isn\'t a day'), { status: 400 })
  const items = (await byDay()).get(date) || []
  return { date, rev: revOf(items), count: items.length, sub: 'Dictations', name: date, ...render(date, items) }
}
