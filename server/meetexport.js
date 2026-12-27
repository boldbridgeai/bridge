// Export: meetings out of Bridge AI with everything in them (src/components/meetings/exportall.jsx
// asks for it). One meeting, several picked, or a folder's, as a zip made here on the computer from
// the files on disk, or as one document (made by the page, as Export… always has: meetings.js
// exportMany, which this shapes: oneDocument). The owner (14 Dec): a meeting's screen video sat apart
// from its transcript and notes, nothing took all of it out at once, and a workshop over several days
// was hard to follow a meeting at a time.
//   The zip, named by its folder or topic and its dates ("Design workshop (8–10 Dec 2026).zip"), in
// the notes folder (where Export… saves), never over a file that's there:
//     00 Combined summary.docx            two meetings or more: a summary across them, then each one's
//     2026-12-08 Workshop day 1/          a folder for each meeting, in the order they happened
//       Summary.docx  Transcript.docx  Notes.docx (with notes)
//       Screenshots/00-12-33 Plan slide.png   Pictures/Picture 1.png
//       Screen video.mp4  Sound.m4a (when ticked)
//   Word unless PDF or Markdown is picked; each part a tick-box (everything but the sound to start
// with), with its size before anything's made (plan). Names safe on a Mac and on Windows (no / \ : * ?
// " < > |, no names Windows keeps for itself, nothing hidden), none the same twice in a folder, and a
// meeting's dates in its own time zone (meetings.js keeps it from 3.28; the computer's before).
//   The documents: Word as Smart Summary's (meetsmart.js summaryDocx, transcriptDocx, combinedDocx,
// and its shared/meetdoc.js and meetdocx.js for your notes and for a summary without one); PDF from
// the same Markdown by the computer's own Markdown to PDF (tools/docpdf.js); Markdown as it is, its
// pictures by where they are in the zip. A picture that couldn't go in is counted and said (lost).
//   Made as a job (one at a time), saying how far it's got by step and meeting: the Smart Summaries
// missing written first (meetsmart.js; with no model, or one that fails, the summary it has, said),
// the combined summary, the documents, the pictures, the videos (smaller copies
// first when asked: meetshrink.js copySmaller, the originals untouched) and the sound
// (meetsound.js). Written as it goes (zipout.js: a video is read and written a megabyte at a time,
// stored as it is, zip64 past 4 GB) into a hidden file beside where it goes, renamed into place only
// once it's whole. Cancel stops it at once and deletes what was written; a failure does the same, and
// says why. Room on the disk is looked at first (the zip, any smaller copies, and 1 GB kept free for
// recordings). What's said names files, never the folders on this computer.
//   For a phone (to: 'phone'): made the same way into Bridge AI's cache, where only the device that
// asked takes it from (index.js, through the relay) for its share sheet, and gone a day later. A job
// is its starter's: its status, Cancel and zip only for the device that started it (owner), and this
// computer.
//   The half-written zip beside where it goes is named with this install's id (ME), so a notes folder
// two computers share has each tidy only its own (and another's only once it's a day old). Its own
// are kept in a list in the cache, so tidying them as Bridge AI opens looks into no folder (the
// notes folder is in Documents to start with, which macOS asks about); another's are looked for
// only while an export is being saved there.
//   The work over a whole meeting (its transcript read, its documents made) gives way between
// meetings, and a PDF is made in a worker (meetpdfworker.js), a Word file in meetsmart.js's: the
// server goes on answering while it's made.
//   The combined summary across them goes in only when it's of exactly these meetings and up to date
// (acrossOf); else one is written first when it can be, or each meeting's summary goes in, said.
// What's read into a zip is only a meeting's own files: a picture by meetings.js captureAt, a video by
// meetvideo.js entry, each inside its meeting's folder once links are followed.
//   BRIDGE_TEST_EXPORT_MS (tests, with BRIDGE_FIX_DRYRUN): a pause after each part, to look at it;
// BRIDGE_TEST_EXPORT_KEEP_MS: how long a finished one is kept, in place of a day;
// BRIDGE_TEST_EXPORT_WORK_FREE: a file holding the bytes free on the disk smaller copies are made on,
// as if that were another disk.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { Worker } from 'node:worker_threads'
import { DATA, IS_MAC, IS_WIN, cacheFile } from './paths.js'
import * as meetings from './meetings.js'
import * as meetSmart from './meetsmart.js'
import { labelOf } from './modellist.js'
import * as meetVideo from './meetvideo.js'
import * as meetSound from './meetsound.js'
import * as meetShrink from './meetshrink.js'
import * as diskroom from './diskroom.js'
import { zipTo } from './zipout.js'
import { unpicturedNote } from '../shared/unpictured.js'
import { seriesOf } from '../shared/meetseries.js'
import { cleanName } from '../shared/passit.js'

const DIR = path.join(DATA, 'meetings')
export const MANY = 200 // meetings in one zip at most (one document: meetings.js MANY)
const WORK_FREE = (process.env.BRIDGE_FIX_DRYRUN && process.env.BRIDGE_TEST_EXPORT_WORK_FREE) || null
const KEEP_MS = (process.env.BRIDGE_FIX_DRYRUN && Number(process.env.BRIDGE_TEST_EXPORT_KEEP_MS)) || 24 * 3600e3 // a zip made for a phone, and how long a finished job is said
const PAUSE = (process.env.BRIDGE_FIX_DRYRUN && Number(process.env.BRIDGE_TEST_EXPORT_MS)) || 0
const FORMATS = ['docx', 'pdf', 'md']
const PARTS = ['combined', 'summary', 'transcript', 'notes', 'pictures', 'videos', 'sound']
const DEFAULTS = { combined: true, summary: true, transcript: true, notes: true, pictures: true, videos: true, sound: false }
const words = diskroom.size
const unpath = (s) => String(s || '').slice(0, 2000).replace(/(?:[A-Za-z]:)?(?:[\\/][^\s\\/'"():,]+){2,}/g, (p) => path.basename(p))
const stopped = () => Object.assign(new Error('Stopped'), { name: 'AbortError' })
const live = (m) => ['recording', 'paused'].includes(m.status)

// A meeting's Smart Summary (meetsmart.js), and one across several: null where there's none (or
// it can't be, past its 20 meetings).
const smartOf = (id) => { try { return meetSmart.smartOf(id) } catch { return null } }
// Between one meeting's work and the next: what else the server has to answer goes first.
const breathe = () => new Promise((r) => setImmediate(r))
const manyOf = (q) => { try { return meetSmart.manyView(q) } catch { return null } }
// One it could be written from: something said, a summary or your notes.
const writable = (m, x) => !m.parts && (x.said || x.summary.lead.some((v) => String(v).trim()) || !!x.all)

// ---------- Which meetings ----------
// By id, or a folder's (the ones not archived, as its tab shows them); in the order they happened.
// Those still recording are left out, saying so.
function pick({ ids = null, folder = null } = {}, most = MANY) {
  const all = meetings.list()
  let ms
  if (folder) {
    const f = String(folder).trim()
    ms = all.filter((m) => m.folder === f && !m.archived)
    if (!ms.length) throw Object.assign(new Error(`No meetings are in "${f}"`), { status: 404 })
  } else {
    const want = [...new Set([].concat(ids || []).map(String).filter(Boolean))]
    if (!want.length) throw new Error('Select the meetings first')
    ms = want.map((id) => all.find((m) => m.id === id)).filter(Boolean)
    if (!ms.length) throw Object.assign(new Error('Those meetings aren\'t here any more'), { status: 404 })
  }
  ms.sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt))
  const left = ms.filter(live).map((m) => ({ id: m.id, title: m.title, why: 'Still recording: export it once it stops.' }))
  ms = ms.filter((m) => !live(m))
  if (!ms.length) throw new Error(left.length === 1 ? 'It\'s still recording. Export it once it stops.' : 'They\'re still recording. Export them once they stop.')
  if (ms.length > most) throw new Error(`Up to ${most} meetings go in one zip, and ${ms.length} are picked. Export them in two goes.`)
  return { ms, left, folder: folder ? String(folder).trim() : null }
}

// ---------- Names ----------
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad = (n) => String(n).padStart(2, '0')
// When it started, in its own time zone (the computer's, for one from before it was kept).
export function when(m) {
  const d = new Date(m.startedAt)
  try {
    const f = new Intl.DateTimeFormat('en-GB', { timeZone: m.tz || undefined, year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]))
    return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute }
  } catch { return { y: d.getFullYear(), mo: d.getMonth() + 1, d: d.getDate(), h: d.getHours(), mi: d.getMinutes() } }
}
const ymd = (w) => `${w.y}-${pad(w.mo)}-${pad(w.d)}`
// "8 Dec 2026", "8–10 Dec 2026", "28 Nov – 3 Dec 2026", "28 Dec 2026 – 3 Jan 2027".
export function datesOf(ms) {
  const a = when(ms[0])
  const z = when(ms.at(-1))
  if (ymd(a) === ymd(z)) return `${a.d} ${MON[a.mo - 1]} ${a.y}`
  if (a.y === z.y && a.mo === z.mo) return `${a.d}–${z.d} ${MON[a.mo - 1]} ${a.y}`
  if (a.y === z.y) return `${a.d} ${MON[a.mo - 1]} – ${z.d} ${MON[z.mo - 1]} ${z.y}`
  return `${a.d} ${MON[a.mo - 1]} ${a.y} – ${z.d} ${MON[z.mo - 1]} ${z.y}`
}
// A name safe in a zip opened on a Mac or on Windows: no slash, colon or the rest Windows refuses,
// nothing that turns what follows round or can't be seen, no name Windows keeps for itself (CON,
// AUX…), not hidden (no dot first), no dot or space last; short enough for Windows' paths.
export function safe(s, fallback = 'Meeting', most = 80) {
  const v = cleanName(String(s ?? '').replace(/[\\/:|]+/g, '-').replace(/[*?"<>]+/g, '').replace(/\s+/g, ' '), fallback)
  if (v.length <= most) return v
  const cut = v.slice(0, most)
  return (cut.replace(/\s+\S*$/, '') || cut).replace(/[.\s-]+$/, '') || fallback
}
// Its topic: the folder it was asked for, one meeting's own name, the folder they're all in, the
// name a series shares (shared/meetseries.js), else Meetings.
export function topicOf(ms, folder = null) {
  if (folder) return folder
  if (ms.length === 1) return ms[0].title
  const fs1 = [...new Set(ms.map((m) => m.folder || ''))]
  if (fs1.length === 1 && fs1[0]) return fs1[0]
  return seriesOf(ms)?.name || 'Meetings'
}
// "Design workshop (8–10 Dec 2026)": the zip's name, and the one document's.
export const nameOf = (ms, folder = null) => `${safe(topicOf(ms, folder), 'Meetings', 90)} (${datesOf(ms)})`
// The one document's name, from the dialog (meetings.js saveExportMany).
export const docName = (o) => { const { ms, folder } = pick(o, meetings.MANY); return nameOf(ms, folder) }
// A name not taken yet in a folder of the zip (case aside, as a Mac and Windows have it): "… (2)".
function namer() {
  const taken = new Set()
  return (want, ext = '') => {
    let n = 1
    let name = `${want}${ext}`
    while (taken.has(name.toLowerCase())) name = `${want} (${++n})${ext}`
    taken.add(name.toLowerCase())
    return name
  }
}
// A meeting's folder in the zip: "2026-12-08 Workshop day 1".
const folderOf = (m) => `${ymd(when(m))} ${safe(m.title, 'Meeting', 60)}`
const hms = (s) => { const t = Math.max(0, Math.round(Number(s) || 0)); return `${pad(Math.floor(t / 3600))}-${pad(Math.floor((t % 3600) / 60))}-${pad(t % 60)}` }

// ---------- What's in a meeting ----------
const dirOf = (id) => {
  if (!/^[\w-]+$/.test(String(id || ''))) throw new Error('No such meeting')
  return path.join(DIR, id)
}
const sizeOf = (f) => { try { return fs.statSync(f).size } catch { return 0 } }
const extOf = (f) => (path.extname(f).slice(1).toLowerCase() || 'png').replace('jpeg', 'jpg')
// Its pictures as files: Screenshots (of the screen, as it went) and Pictures (pasted in your notes),
// each with the name it has in the zip.
function picturesOf(m) {
  const shots = namer()
  const pics = namer()
  const out = []
  let n = 0
  for (const c of [...(m.captures || [])].sort((a, b) => (Number(a.t) || 0) - (Number(b.t) || 0))) {
    let file
    try { file = meetings.captureFile(m.id, c.id) } catch { continue }
    if (!fs.existsSync(file)) continue
    const note = safe(String(c.note || '').replace(/\s+/g, ' ').trim(), '', 50)
    const paste = c.kind === 'paste'
    const name = paste ? pics(`Picture ${++n}${note ? ` ${note}` : ''}`, `.${extOf(file)}`) : shots(`${hms(c.t)}${note ? ` ${note}` : ''}`, `.${extOf(file)}`)
    out.push({ id: c.id, rel: c.file, file, kind: paste ? 'pictures' : 'screenshots', zip: `${paste ? 'Pictures' : 'Screenshots'}/${name}`, t: c.t, note: String(c.note || '').trim(), bytes: sizeOf(file) })
  }
  return out
}
const videosOf = (m) => meetVideo.list(m.id).filter((v) => v.bytes > 0 && v.state !== 'recording')
// A video's file only as meetvideo.js names one (entry: video-<n>.mp4 or .webm, in its list), inside
// its meeting's own folder once links are followed; else null.
function videoFile(id, vid) {
  const e = meetVideo.entry(id, vid)
  if (!e) return null
  try {
    const root = fs.realpathSync(e.dir)
    const real = fs.realpathSync(e.path)
    return real.startsWith(`${root}${path.sep}`) ? real : null
  } catch { return null }
}

// About how big each part comes to, as Word, PDF and Markdown (the share route's sums: so much for
// the words, and each picture in a document as a JPEG no bigger than the page needs).
const docBytes = (chars, pics = 0) => ({ docx: 12 * 1024 + Math.round(chars * 0.45) + pics, pdf: 24 * 1024 + Math.round(chars * 1.1) + pics, md: Math.round(chars * 1.02) + 200 })
function sizesOf(m, x, pictures, smart) {
  const said = x.timeline.reduce((a, l) => a + String(l.text || l.head || '').length + 24, 0)
  const inline = pictures.filter((p) => p.kind === 'screenshots').reduce((a, p) => a + Math.min(p.bytes, 600 * 1024), 0)
  const sumText = smart?.markdown?.length || [...x.summary.lead, ...x.summary.items, ...x.summary.decisions, ...x.summary.rest].join('\n').length
  return {
    summary: docBytes(sumText + x.facts.length + x.links.length + x.meetings.length),
    transcript: docBytes(said + x.facts.length, inline),
    notes: x.all ? docBytes(x.all.length + x.facts.length) : null,
  }
}

// ---------- The plan: what would go in, and how big ----------
// For the dialog, before anything's made: each meeting with each part's size (documents as each
// format), the pictures, the videos (and about how big smaller), the sound; the Smart Summaries
// missing and the model that would write them (or why none can); the zip's name, where it goes and
// the room there.
export async function plan(o = {}) {
  const { ms, left, folder } = pick(o)
  const enc = await meetShrink.encoder().catch(() => ({ by: null }))
  const out = []
  const missing = []
  for (const m of ms) {
    await breathe()
    const x = meetings.exportPieces(m.id)
    const pictures = picturesOf(m)
    const smart = smartOf(m.id)
    if (!smart && writable(m, x)) missing.push(m.id)
    const docs = sizesOf(m, x, pictures, smart)
    const vids = videosOf(m)
    const sound = m.parts ? null : await meetSound.info(m.id).catch(() => null)
    out.push({
      id: m.id, title: m.title, startedAt: m.startedAt, day: ymd(when(m)), folder: folderOf(m), seconds: m.seconds || 0,
      summary: docs.summary, transcript: x.timeline.length ? docs.transcript : null, notes: docs.notes,
      screenshots: { n: pictures.filter((p) => p.kind === 'screenshots').length, bytes: pictures.filter((p) => p.kind === 'screenshots').reduce((a, p) => a + p.bytes, 0) },
      pictures: { n: pictures.filter((p) => p.kind === 'pictures').length, bytes: pictures.filter((p) => p.kind === 'pictures').reduce((a, p) => a + p.bytes, 0) },
      videos: { n: vids.length, bytes: vids.reduce((a, v) => a + v.bytes, 0), smaller: vids.reduce((a, v) => a + (v.smaller?.small ?? v.bytes), 0), shrinkable: vids.filter((v) => v.smaller?.small).length },
      sound: sound && sound.size > 0 ? { bytes: sound.size, exact: !!sound.exact, ext: sound.ext } : null,
      smart: smart ? { at: smart.at || null, model: smart.model || null, edited: !!smart.edited } : null,
    })
  }
  // The combined summary, as it would go in: the Smart Summary across them once it's written (and
  // written first, when it isn't or they've changed since), else each one's summary together.
  let combined = null
  if (ms.length > 1) {
    const v = manyOf(whichOf(ms, folder))
    const fresh = acrossOf(ms, folder, v)
    combined = { smart: !!fresh, stale: !!v?.markdown && !fresh, edited: !fresh && !!v?.edited, write: !fresh && !!v && !v.edited, bytes: docBytes((fresh?.markdown || digestOf(ms)).length + 400) }
  }
  let model = null
  let why = null
  if (missing.length || combined?.write) {
    const id = await meetSmart.modelNow(missing[0] || ms[0].id).catch(() => null)
    if (id) model = { id, name: labelOf(id) }
    else why = 'there\'s no model for meeting notes: add one in Model Providers'
  }
  const where = meetings.saving().folder
  const free = await diskroom.free(fs.existsSync(where) ? where : path.dirname(where)).catch(() => null)
  return {
    name: `${nameOf(ms, folder)}.zip`, topic: topicOf(ms, folder), dates: datesOf(ms), folder, where, free, keep: diskroom.LOW_BYTES,
    meetings: out, left,
    smart: { on: true, missing: missing.length, model, why },
    combined,
    smaller: enc.by ? { by: enc.by } : null,
    many: MANY, oneMany: meetings.MANY,
  }
}
// Which meetings, as meetsmart.js keeps one across them: a folder's by the folder, else by their ids.
const whichOf = (ms, folder) => (folder ? { folder } : { ids: ms.map((m) => m.id) })

// ---------- The documents ----------
// Word is Smart Summary's own (meetsmart.js, shared/meetdoc.js and meetdocx.js); a PDF is made from
// the same Markdown by tools/docpdf.js (as Markdown to PDF is); Markdown is that, as it is. Each is
// { data, lost } (lost: pictures that couldn't go in).
const mdText = (s) => String(s || '').replace(/\s+/g, ' ').trim().replace(/([\\`*_[\]<>#|])/g, '\\$1')
const dateOf = (m) => { const w = when(m); return `${w.d} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][w.mo - 1]} ${w.y}` }
// A Smart Summary's pictures (pic:p3) as the meeting's files they are (captures/…).
const smartMd = (s) => { const pics = new Map((s?.pics || []).map((p) => [p.id, p.file])); return String(s?.markdown || '').replace(/!\[([^\]\n]{0,500})\]\(pic:(p\d{1,4})\)/g, (all, alt, id) => (pics.get(id) ? `![${alt}](${pics.get(id)})` : '')) }
// Each document's Markdown: the summary (its Smart Summary, else its own, without your notes: they're
// a document of their own), the transcript (its pictures where they were taken, and your notes at a
// time unless they're left out) and your notes. A combined meeting has no transcript.
function summaryMd(m, x, smart) {
  if (smart) return smartMd(smart)
  const s = x.summary
  const body = [...s.lead, ...s.items, ...s.decisions, ...s.rest].filter((v) => String(v).trim())
  return [`# ${mdText(m.title)}`, x.facts, ...(body.length ? body : ['*No summary was written for this meeting.*']), x.meetings, x.links].filter(Boolean).join('\n\n')
}
const timelineOf = (x, notes) => (notes ? x.timeline : x.timeline.filter((l) => l.kind !== 'note'))
function transcriptMd(m, x, { notes = true } = {}) {
  const tl = timelineOf(x, notes)
  const out = [`# ${mdText(m.title)}`, x.facts, tl.length ? (x.said ? '## Transcript' : '## From the screen') : '*Nothing was transcribed in this meeting.*']
  for (const l of tl) {
    if (l.head != null) { out.push(`### ${mdText(l.head) || 'Section'}`); continue }
    if (l.kind === 'pic') { const caption = `Screenshot ${l.t}${l.text ? `: ${mdText(l.text)}` : ''}`; out.push(`![${caption.replace(/[[\]]/g, '')}](<${l.pic}>)\n*${caption}*`); continue }
    const head = `**${mdText(l.label)}**  ${l.t}`
    out.push(l.kind === 'note' ? `> ${head}  \n> ${mdText(l.text)}` : `${head}  \n${mdText(l.text)}`)
  }
  return `${out.filter(Boolean).join('\n\n')}\n`
}
const notesMd = (m, x) => [`# ${mdText(m.title)}`, x.facts, `## My notes\n\n${x.all}`].join('\n\n')

// Each meeting's summary together, for the combined summary where no Smart Summary across them is
// written: the contents, then each one's summary, action items and decisions under its name and date.
const longDay = (m) => { const w = when(m); return `${new Date(Date.UTC(w.y, w.mo - 1, w.d)).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}, ${pad(w.h)}:${pad(w.mi)}` }
const lengthOf = (s) => { const n = Math.round(s / 60); return s < 60 ? `${Math.round(s)} s` : n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ''}` }
const levelDown = (md, by = 1) => String(md).replace(/^(#{1,6}) /gm, (all, h) => `${'#'.repeat(Math.min(6, h.length + by))} `)
function digestOf(ms) {
  return ms.map((m) => {
    let x
    try { x = { summary: meetings.summaryOf(m.id) } } catch { return '' }
    const smart = smartOf(m.id)
    const body = smart ? [levelDown(smartMd(smart).replace(/^# [^\n]*\n*/, '').replace(/!\[[^\]\n]{0,500}\]\([^)\n]{0,500}\)\n*/g, ''))] : [...x.summary.lead, ...x.summary.items, ...x.summary.decisions].filter((v) => String(v).trim()).map((v) => levelDown(v))
    return [`## ${mdText(m.title)}`, `*${longDay(m)}${Number(m.seconds) >= 1 ? `, ${lengthOf(Number(m.seconds))}` : ''}*`, body.length ? body.join('\n\n') : '*No summary was written for this meeting.*'].join('\n\n')
  }).filter(Boolean).join('\n\n')
}
// links: each linked to where its meeting starts in one document (#m1…, as meetdoc.js anchors them).
const contentsOf = (ms, links = false) => `## Contents\n\n${ms.map((m, i) => `${i + 1}. ${links ? `[${mdText(m.title)}](#m${i + 1})` : mdText(m.title)}, ${longDay(m)}${Number(m.seconds) >= 1 ? `, ${lengthOf(Number(m.seconds))}` : ''}`).join('\n')}`
// The combined summary: the Smart Summary across them when it's written, else each one's summary
// together. Its contents link to where each meeting starts only in one document (links), and are
// plain lines anywhere else. -> { markdown, smart, stale, write (it would be written first) }.
export async function combinedOf(o = {}, { links = false } = {}) {
  const { ms, folder } = pick(o)
  if (ms.length < 2) throw new Error('A combined summary is of two meetings or more')
  const v = manyOf(whichOf(ms, folder))
  const fresh = acrossOf(ms, folder, v)
  const markdown = fresh
    ? (links ? fresh.markdown : fresh.markdown.replace(/\]\(#m\d{1,4}\)/g, ']()').replace(/\[([^\]\n]{0,500})\]\(\)/g, '$1'))
    : [`# ${mdText(topicOf(ms, folder))}`, `**${ms.length} meetings, ${datesOf(ms)}**`, contentsOf(ms, links), digestOf(ms)].join('\n\n')
  return { markdown, smart: !!fresh, stale: !!v?.markdown && !fresh, edited: !fresh && !!v?.edited, at: fresh?.at || null, model: fresh?.model || null, write: !fresh && !!v && !v.edited }
}
// The summary across exactly these meetings, when one is kept and up to date: kept for these same
// meetings (the ones it was written from, as meetsmart.js keeps them, are these), and none of them
// changed since. Else null, and it isn't used: one is written first where it can be, or each one's
// summary goes in instead. (A folder's that a meeting has left since, or one kept for other meetings,
// would say what isn't in the export.)
function acrossOf(ms, folder, v = manyOf(whichOf(ms, folder))) {
  if (!v?.markdown || v.stale) return null
  const same = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join()
  const mine = ms.map((m) => m.id)
  const kept = Array.isArray(v.from) ? v.from : Array.isArray(v.kept) ? v.kept : v.ids
  return same(v.ids || [], mine) && same(kept || [], mine) ? v : null
}
// The meetings with no Smart Summary yet that one could be written for (something said, a summary or
// notes): their ids, one meeting read at a time.
async function missingOf(ms) {
  const out = []
  for (const m of ms) {
    if (smartOf(m.id)) continue
    await breathe()
    if (writable(m, meetings.exportPieces(m.id))) out.push(m.id)
  }
  return out
}
// What an export would have AI write first (index.js asks a phone's OK for each one's provider before
// it starts): the meetings with no Smart Summary of their own yet, and when the summary across them is
// written too, every one of them (it writes again the ones changed since, each with its own model).
export async function writesFor(o = {}) {
  let picked
  try { picked = pick(o) } catch { return [] }
  const { ms, folder } = picked
  const p = { ...DEFAULTS, ...(o.parts || {}) }
  const out = new Set(p.summary ? await missingOf(ms) : [])
  if (p.combined && ms.length > 1 && !acrossOf(ms, folder)) {
    const v = manyOf(whichOf(ms, folder))
    if (v && !v.edited) for (const m of ms) out.add(m.id)
  }
  return [...out]
}

// Word: Smart Summary's builder, the pictures read from the meeting's folder (meetsmart.withPictures).
// (Made in meetsmart.js's Word workers, off the server's own thread, stopped with the export: docxFile.)
const word = async (nodes, o, signal) => Buffer.from(await meetSmart.docxFile(nodes, o, { signal }))
async function wordOf(id, nodes, o, signal = null) {
  const r = id ? await meetSmart.withPictures(id, nodes, { signal }) : { nodes, lost: 0 }
  return { data: await word(r.nodes, o, signal), lost: r.lost }
}
// PDF: from the Markdown, its pictures read from the meeting's folder and no further (tools/docpdf.js
// keeps them in it). A picture it couldn't read is counted as lost.
// (Made in a worker of its own, meetpdfworker.js: laying out a long transcript's pages takes the
// best part of a second. Stopped with the export: the worker ended.)
function pdfOf(md, { dir, title, signal }) {
  return new Promise((ok, no) => {
    if (signal?.aborted) return no(stopped())
    const w = new Worker(new URL('./meetpdfworker.js', import.meta.url), { workerData: { md, dir, title } })
    const off = () => { w.terminate(); no(stopped()) }
    signal?.addEventListener('abort', off, { once: true })
    const end = () => signal?.removeEventListener('abort', off)
    w.once('message', (m) => { end(); w.terminate(); if (m.error) no(new Error(m.error)); else ok({ data: Buffer.from(m.data.buffer, m.data.byteOffset, m.data.byteLength), lost: m.lost }) })
    w.once('error', (e) => { end(); no(e) })
    w.once('exit', (code) => { end(); if (code && !signal?.aborted) no(new Error('The PDF couldn\'t be made')) })
  })
}
// Markdown: each of the meeting's pictures by where it is in the zip (at(file)), else its words. (Each
// part of a match held to a line and a length, so a document of "![" lines takes no longer than its
// length to read.)
const atZip = (md, at) => String(md).replace(/!\[([^\]\n]{0,500})\]\(<?(captures\/[\w.-]{1,200})>?\)(\n\*[^\n]{0,1000}\*)?/g, (all, alt, rel, cap) => { const to = at(rel); return to ? `![${alt}](<${to}>)${cap || ''}` : (cap ? cap.trim() : `*${alt || 'Picture'}*`) })
// One of a meeting's documents (what: summary, transcript, notes) as the format asked for.
async function docOf(what, e, j) {
  const { m, x, smart } = e
  const dir = meetings.fileDir(m.id)
  const notes = j.parts.notes
  if (j.format === 'docx') {
    // (Each document read from its Markdown in meetsmart.js's workers, nodesFile, as its Word file is
    // made there: marked takes seconds on text made to be slow.)
    const signal = j.ctl.signal
    const o = { title: m.title, date: dateOf(m) }
    if (what === 'summary') {
      if (smart) return meetSmart.summaryDocx(m.id, { signal })
      return wordOf(m.id, await meetSmart.nodesFile({ kind: 'meeting', r: meetings.exportOf(m.id, { parts: { notes: false, transcript: false } }) }, { signal }), o, signal)
    }
    if (what === 'transcript') {
      if (notes) return meetSmart.transcriptDocx(m.id, { signal })
      return wordOf(m.id, await meetSmart.nodesFile({ kind: 'transcript', head: `# ${mdText(m.title)}\n\n${x.facts}`, timeline: timelineOf(x, false) }, { signal }), o, signal)
    }
    return wordOf(m.id, await meetSmart.nodesFile({ kind: 'markdown', md: notesMd(m, x), title: true }, { signal }), o, signal)
  }
  const md = what === 'summary' ? summaryMd(m, x, smart) : what === 'transcript' ? transcriptMd(m, x, { notes }) : notesMd(m, x)
  if (j.format === 'pdf') return pdfOf(md, { dir, title: m.title, signal: j.ctl.signal })
  return { data: Buffer.from(`${atZip(what === 'summary' ? unpicturedNote(md) : md, e.at).trim()}\n`, 'utf8'), lost: 0 }
}
// The combined summary as the format asked for.
async function combinedDoc(j) {
  const q = whichOf(j.ms, j.folder)
  if (j.format === 'docx') {
    if (acrossOf(j.ms, j.folder)) { const r = await meetSmart.combinedDocx(q, { signal: j.ctl.signal }).catch(() => null); if (r) return { data: r.data, lost: 0 } }
    const nodes = await meetSmart.nodesFile({ kind: 'markdown', md: (await combinedOf({ ids: j.ms.map((m) => m.id), folder: j.folder })).markdown, title: true }, { signal: j.ctl.signal })
    return wordOf(null, nodes, { title: topicOf(j.ms, j.folder), date: datesOf(j.ms) }, j.ctl.signal)
  }
  const { markdown } = await combinedOf({ ids: j.ms.map((m) => m.id), folder: j.folder })
  if (j.format === 'pdf') return pdfOf(markdown, { dir: null, title: topicOf(j.ms, j.folder), signal: j.ctl.signal })
  return { data: Buffer.from(`${unpicturedNote(markdown).trim()}\n`, 'utf8'), lost: 0 }
}

// ---------- One document (made by the page) ----------
// What the page makes the one document from (Export…'s, meetings.js exportMany): each meeting's Smart
// Summary in place of its own when it's written and the summary is ticked, the parts ticked, and the
// combined summary after the title (two or more). Named by its topic and dates. One meeting alone:
// itself, with no title and contents over it (single). keep(your notes): as exportOf takes it.
export async function oneDocument(o = {}, keep = undefined) {
  const { ms, folder } = pick(o, meetings.MANY)
  const p = { ...DEFAULTS, ...(o.parts || {}) }
  const smart = {}
  if (p.summary) for (const m of ms) { const s = smartOf(m.id); if (s) smart[m.id] = smartMd(s) }
  const x = await meetings.exportManySoon(ms.map((m) => m.id), { parts: { summary: p.summary, notes: p.notes, transcript: p.transcript }, smart, keep })
  x.name = nameOf(ms, folder)
  if (ms.length === 1) return { ...x, title: ms[0].title, markdown: '', single: true }
  // Its title, when and the contents; then the combined summary, when it's ticked.
  x.markdown = p.combined ? (await combinedOf({ ids: ms.map((m) => m.id), folder }, { links: true })).markdown : [`# ${mdText(topicOf(ms, folder))}`, `**${ms.length} meetings, ${datesOf(ms)}**`, contentsOf(ms, true)].join('\n\n')
  x.title = topicOf(ms, folder)
  return x
}

// ---------- The job ----------
const jobs = new Map() // id -> job
const viewOf = (j) => ({
  id: j.id, state: j.state, step: j.step, i: j.i, n: j.n, title: j.title, got: j.got, total: j.total, p: Math.min(1, j.p || 0),
  name: j.name, to: j.to, file: j.state === 'done' ? j.shown : null, bytes: j.bytes, lost: j.lost, notes: j.notes, error: j.error, at: j.at, endedAt: j.endedAt,
})
// One at a time, until it has unwound: a cancelled one holds its place until what it wrote is gone.
const running = () => [...jobs.values()].find((j) => j.active) || null
const pause = () => (PAUSE ? new Promise((r) => setTimeout(r, PAUSE)) : null)
// A job, for the one asking: this computer ('here'), or the device that started it (owner), only.
// asker: 'here', a paired device's id as the relay proves it, 'tailnet' or 'linked' (index.js
// exportAsker), or null (none it can tell: nothing).
function jobFor(id, asker) {
  const j = jobs.get(String(id))
  if (!j) throw Object.assign(new Error('That export isn\'t here any more'), { status: 404 })
  if (asker !== 'here' && !(asker && asker === j.owner)) throw Object.assign(new Error('That export was started on another device. Export it again from this one.'), { status: 403, code: 'notYours' })
  return j
}
// How many exports are being made now (what a restart of the server would cut: /api/system/busy).
export const runningNow = () => [...jobs.values()].filter((j) => j.active || j.state === 'running').length
export function status(id, { asker = 'here' } = {}) {
  for (const [k, j] of jobs) if (!j.active && Date.now() - Date.parse(j.endedAt || j.at) > KEEP_MS) jobs.delete(k)
  return viewOf(jobFor(id, asker))
}
// Cancel: it stops now (an encoder making a smaller copy too), and what was written is deleted.
export function cancel(id, { asker = 'here' } = {}) {
  const j = jobFor(id, asker)
  if (j.state === 'running') { j.ctl.abort(); j.state = 'cancelled'; j.endedAt = new Date().toISOString() }
  return viewOf(j)
}
// The zip a job made, for Show in Finder and Open, and for the phone to take: a day at most, and
// only for the device that started it, or this computer (asker, as jobFor).
export function fileOf(id, { asker = 'here' } = {}) {
  const gone = () => Object.assign(new Error('That zip isn\'t there any more. Export it again.'), { status: 404 })
  if (!jobs.has(String(id))) throw gone()
  const j = jobFor(id, asker)
  const old = j.endedAt && Date.now() - Date.parse(j.endedAt) > KEEP_MS
  if (j.state !== 'done' || old || !j.file || !fs.existsSync(j.file)) throw gone()
  return j.file
}
const OPENER = IS_MAC ? 'open' : IS_WIN ? 'explorer.exe' : 'xdg-open'
export function reveal(id, { open = false } = {}) {
  const f = fileOf(id)
  // (Explorer reads /select, and the path as one, quoted: a comma in a name otherwise ends it.)
  const args = open ? [f] : IS_MAC ? ['-R', f] : IS_WIN ? [`/select,"${f}"`] : [path.dirname(f)]
  if (process.env.BRIDGE_FIX_DRYRUN) return { ok: true, dry: [OPENER, ...args] }
  const p = spawn(OPENER, args, { stdio: 'ignore', detached: true, windowsVerbatimArguments: IS_WIN && !open })
  p.on('error', () => {})
  p.unref()
  return { ok: true }
}

// What a phone's zip and a job's work leave in the cache, and a zip left half-written beside where it
// was going (Bridge AI closed in the middle of one): all of it gone as Bridge AI opens (all: no job
// is under way then, and none from before can be asked for), and what's a day old each hour.
const WORK = () => cacheFile('meetexport')
// This install's id, in each half-written zip's name: made once, kept in the cache.
let me = null
const ME = () => {
  if (me) return me
  const f = cacheFile('meetexport.id')
  try { const s = fs.readFileSync(f, 'utf8').trim(); if (/^[a-f0-9]{12}$/.test(s)) return (me = s) } catch { /* none yet */ }
  me = crypto.randomBytes(6).toString('hex')
  try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, me) } catch { /* kept for this run */ }
  return me
}
const partName = (j) => `.bridge-export-${ME()}-${j.id}.zip.part`
// .bridge-export-<install>-<job>.zip.part (and the older .bridge-export-<job>.zip.part, no install's).
const PART = /^\.bridge-export-(?:([a-f0-9]{12})-)?[a-f0-9]{1,32}\.zip\.part$/
const DAY_MS = 24 * 3600e3
// The half-written zips this install has started (their paths), until each is in place or gone.
const LEDGER = () => cacheFile('meetexport-parts.json')
const ownPart = (f) => typeof f === 'string' && path.isAbsolute(f) && PART.exec(path.basename(f))?.[1] === ME()
const ledger = () => { try { const a = JSON.parse(fs.readFileSync(LEDGER(), 'utf8')); return Array.isArray(a) ? a.filter(ownPart) : [] } catch { return [] } }
const setLedger = async (a) => { try { await fsp.mkdir(path.dirname(LEDGER()), { recursive: true }); await fsp.writeFile(LEDGER(), JSON.stringify([...new Set(a)])) } catch { /* tidied when next looked for */ } }
// Beside where a zip is being saved now (so the folder is being written to anyway): another
// install's half-written one a day old, and one of this install's not under way.
async function sweep(dir, j) {
  for (const f of await fsp.readdir(dir).catch(() => [])) {
    const m = PART.exec(f)
    if (!m || f === partName(j)) continue
    const at = path.join(dir, f)
    const st = m[1] === ME() ? null : await fsp.stat(at).catch(() => null)
    if (m[1] === ME() || (st && Date.now() - st.mtimeMs > DAY_MS)) await fsp.rm(at, { force: true }).catch(() => {})
  }
}
export async function tidy({ all = false } = {}) {
  const busy = running()
  for (const d of await fsp.readdir(WORK()).catch(() => [])) {
    if (busy && d === busy.id) continue
    const at = path.join(WORK(), d)
    const st = await fsp.stat(at).catch(() => null)
    if (st && (all || Date.now() - st.mtimeMs > KEEP_MS)) await fsp.rm(at, { recursive: true, force: true }).catch(() => {})
  }
  // Beside where zips go: this install's own, by the list (none is being written but the one under
  // way), with no look into the folder they're in.
  const keep = []
  for (const f of ledger()) {
    if (busy && f === busy.part) { keep.push(f); continue }
    await fsp.rm(f, { force: true }).catch(() => {})
  }
  await setLedger(keep)
}

// Start one: o = { ids | folder, format, parts, smaller, to ('computer' | 'phone'), owner (who
// started it, as jobFor's asker: only it, and this computer, see it, stop it and take its zip),
// allowed (the AI providers a phone allowed, for what's written first: meetsmart.js) }. One at a time.
export async function start(o = {}) {
  if (!o.owner) throw Object.assign(new Error('Export from Bridge AI on your computer, or from a phone paired with it.'), { status: 403, code: 'notYours' })
  const busy = running()
  if (busy) throw Object.assign(new Error(busy.state === 'running' ? 'Another export is being made. Wait for it, or cancel it, then try again.' : 'The export you stopped is still being tidied away. Try again in a moment.'), { status: 409, code: 'busy', data: { unwinding: busy.state !== 'running' } })
  const { ms, left, folder } = pick(o)
  const format = FORMATS.includes(o.format) ? o.format : 'docx'
  const p = Object.fromEntries(PARTS.map((k) => [k, typeof o.parts?.[k] === 'boolean' ? o.parts[k] : DEFAULTS[k]]))
  if (ms.length < 2) p.combined = false
  if (!PARTS.some((k) => p[k])) throw new Error('Tick something to put in the zip')
  const id = crypto.randomBytes(6).toString('hex')
  const j = {
    id, state: 'running', step: 'starting', i: 0, n: ms.length, title: '', got: 0, total: 0, p: 0, at: new Date().toISOString(), endedAt: null,
    name: `${nameOf(ms, folder)}.zip`, to: o.to === 'phone' ? 'phone' : 'computer', notes: left.map((x) => `${x.title}: ${x.why}`), error: null,
    ms, folder, format, parts: p, smaller: !!o.smaller && p.videos, ctl: new AbortController(), file: null, shown: null, bytes: 0, lost: 0,
    active: true, owner: String(o.owner), allowed: Array.isArray(o.allowed) ? o.allowed : null,
  }
  jobs.set(id, j)
  run(j).catch(() => {}).finally(() => { j.active = false })
  return viewOf(j)
}

async function run(j) {
  const signal = j.ctl.signal
  const say = (p) => { if (j.state === 'running') Object.assign(j, p) }
  const dest = j.to === 'phone' ? path.join(WORK(), j.id) : meetings.saving().folder
  const work = path.join(WORK(), j.id)
  let zip = null
  let part = null
  try {
    await fsp.mkdir(dest, { recursive: true })
    await fsp.mkdir(work, { recursive: true })
    // 1. The Smart Summaries missing, written first, with the model for meeting notes (meetsmart.js):
    // one that can't be is said, and its own summary goes in.
    const missingIds = new Set(j.parts.summary ? await missingOf(j.ms) : [])
    const missing = j.ms.filter((m) => missingIds.has(m.id))
    const q = whichOf(j.ms, j.folder)
    // The one across them: used only when it's of exactly these meetings and up to date; written
    // first when it isn't, unless it's one you changed (written again only when you say so, from
    // Combined summary), or past the 20 meetings it's written for. Else each one's summary, said.
    const many = j.parts.combined ? manyOf(q) : null
    const fresh = j.parts.combined ? acrossOf(j.ms, j.folder, many) : null
    const across = j.parts.combined && !fresh && !!many && !many.edited
    if (j.parts.combined && !fresh && many?.edited) j.notes.push('The combined summary you changed is of other meetings, or they\'ve changed since, so each meeting\'s summary is in it instead. Write it again from Combined summary to bring it up to date.')
    if (j.parts.combined && !many && j.ms.length > meetings.MANY) j.notes.push(`The combined summary is each meeting's summary together: one written across them by AI is for ${meetings.MANY} meetings at most.`)
    const model = missing.length || across ? await meetSmart.modelNow((missing[0] || j.ms[0]).id).catch(() => null) : null
    if ((missing.length || across) && !model) j.notes.push(missing.length ? `No Smart Summary could be written (there's no model for meeting notes), so ${missing.length === 1 ? 'its own summary went in for the meeting without one' : `their own summaries went in for the ${missing.length} meetings without one`}.` : 'The combined summary couldn\'t be written by AI (there\'s no model for meeting notes), so each meeting\'s summary is in it instead.')
    if (model) {
      for (const [k, m] of missing.entries()) {
        if (signal.aborted) throw stopped()
        say({ step: 'smart', i: k + 1, n: missing.length, title: m.title, p: 0.02 + (0.2 * k) / missing.length })
        try { await meetSmart.write(m.id, { signal, ...(j.allowed ? { allowed: j.allowed } : {}) }) } catch (e) {
          if (signal.aborted || e.name === 'AbortError') throw stopped()
          j.notes.push(`${m.title}: its Smart Summary couldn't be written (${unpath(e.message)}), so its own summary went in.`)
        }
      }
      // 2. The one across them, written when it isn't yet, or they've changed since.
      if (across) {
        if (signal.aborted) throw stopped()
        say({ step: 'combined', i: 1, n: 1, title: '', p: 0.24 })
        const off = () => { try { meetSmart.stopMany(q) } catch { /* not under way */ } }
        signal.addEventListener('abort', off, { once: true })
        try { await meetSmart.writeMany(q, { ...(j.allowed ? { allowed: j.allowed } : {}) }) } catch (e) {
          if (signal.aborted || e.name === 'AbortError') throw stopped()
          j.notes.push(`The combined summary couldn't be written by AI (${unpath(e.message)}), so each meeting's summary is in it instead.`)
        } finally { signal.removeEventListener('abort', off) }
      }
    }
    if (signal.aborted) throw stopped()
    // What goes in, now: each meeting's pieces, pictures, videos and sound.
    const each = []
    for (const m of j.ms) {
      await breathe()
      if (signal.aborted) throw stopped()
      const x = meetings.exportPieces(m.id)
      each.push({ m, x, smart: j.parts.summary ? smartOf(m.id) : null, pictures: picturesOf(m), videos: j.parts.videos ? videosOf(m) : [] })
    }
    const folders = namer()
    for (const e of each) e.dir = folders(folderOf(e.m))
    const picBytes = each.reduce((a, e) => a + (j.parts.pictures ? e.pictures.reduce((b, p) => b + p.bytes, 0) : 0), 0)
    const vidBytes = each.reduce((a, e) => a + e.videos.reduce((b, v) => b + v.bytes, 0), 0)
    const shrink = j.smaller ? each.flatMap((e) => e.videos.filter((v) => v.smaller?.small).map((v) => ({ e, v }))) : []
    const vidAfter = vidBytes - shrink.reduce((a, { v }) => a + v.bytes - v.smaller.small, 0)
    const sounds = j.parts.sound ? await Promise.all(each.map(async (e) => (e.m.parts ? null : meetSound.info(e.m.id).catch(() => null)))) : []
    const soundBytes = sounds.reduce((a, s) => a + (s?.size || 0), 0)
    // 3. Room for it: the zip (its documents as big as the words and pictures in them), a smaller copy
    // at a time where those are made (the cache's disk, which may be another), and 1 GB kept free for
    // recordings on each.
    const docs = each.reduce((a, e) => {
      const d = sizesOf(e.m, e.x, e.pictures, e.smart)
      return a + (j.parts.summary ? d.summary[j.format] : 0) + (j.parts.transcript && d.transcript ? d.transcript[j.format] : 0) + (j.parts.notes && d.notes ? d.notes[j.format] : 0)
    }, j.parts.combined ? 256 * 1024 : 0)
    const copyNeed = shrink.length ? Math.max(...shrink.map(({ v }) => v.bytes)) : 0
    const sameDisk = WORK_FREE ? false : await Promise.all([fsp.stat(dest), fsp.stat(work)]).then(([a, b]) => a.dev === b.dev, () => true)
    const need = picBytes + vidAfter + soundBytes + docs + (sameDisk ? copyNeed : 0)
    const free = await diskroom.free(dest).catch(() => null)
    if (free != null && free < need + diskroom.LOW_BYTES) throw Object.assign(new Error(`There isn't room on this computer's disk for the zip: it needs about ${words(need)}, with 1 GB kept free for recordings, and ${words(free)} is free. Free some space, or leave the videos out.`), { said: true })
    const workFree = copyNeed && !sameDisk ? (WORK_FREE ? Number(fs.readFileSync(WORK_FREE, 'utf8')) : await diskroom.free(work).catch(() => null)) : null
    if (workFree != null && workFree < copyNeed + diskroom.LOW_BYTES) throw Object.assign(new Error(`There isn't room on the disk Bridge AI makes smaller videos on: one needs about ${words(copyNeed)}, with 1 GB kept free, and ${words(workFree)} is free. Leave Smaller videos out, or free some space.`), { said: true })
    part = path.join(dest, partName(j))
    j.part = part
    await setLedger([...ledger(), part])
    if (j.to !== 'phone') await sweep(dest, j)
    zip = await zipTo(part, { signal })
    const total = picBytes + vidAfter + soundBytes + each.length * 1e6
    let done = 0
    const moved = (n) => { done += n; say({ p: 0.25 + (0.75 * Math.min(done, total)) / Math.max(1, total) }) }
    // 4. The combined summary first, then each meeting's documents (a picture each couldn't hold is
    // counted, and said).
    const lost = (r) => { j.lost += r.lost || 0; return r.data }
    if (j.parts.combined) {
      say({ step: 'docs', i: 0, n: each.length, title: '' })
      await zip.add(`00 Combined summary.${j.format}`, lost(await combinedDoc(j)))
      await pause()
    }
    for (const [k, e] of each.entries()) {
      if (signal.aborted) throw stopped()
      say({ step: 'docs', i: k + 1, n: each.length, title: e.m.title })
      // (Markdown's pictures by where they are in the zip, when they're in it.)
      e.at = (rel) => (j.parts.pictures ? e.pictures.find((p) => p.rel === rel)?.zip || null : null)
      if (j.parts.summary) await zip.add(`${e.dir}/Summary.${j.format}`, lost(await docOf('summary', e, j)))
      if (j.parts.transcript && !e.m.parts) await zip.add(`${e.dir}/Transcript.${j.format}`, lost(await docOf('transcript', e, j)))
      if (j.parts.notes && e.x.all) await zip.add(`${e.dir}/Notes.${j.format}`, lost(await docOf('notes', e, j)))
      moved(1e6)
      await pause()
    }
    // 5. The pictures as files.
    if (j.parts.pictures) {
      for (const [k, e] of each.entries()) {
        if (!e.pictures.length) continue
        say({ step: 'pictures', i: k + 1, n: each.length, title: e.m.title })
        for (const p of e.pictures) {
          if (signal.aborted) throw stopped()
          try { await zip.addFile(`${e.dir}/${p.zip}`, p.file, { onBytes: moved }) } catch (err) {
            if (signal.aborted || err.name === 'AbortError') throw stopped()
            j.notes.push(`${e.m.title}: a picture couldn't be read (${unpath(err.message)}), so it isn't in the zip.`)
          }
        }
        await pause()
      }
    }
    // 6. The videos: a smaller copy first where it was asked for, else as they are.
    if (j.parts.videos && vidBytes) {
      let vgot = 0
      let made = 0
      for (const e of each) {
        const names = namer()
        for (const [vi, v] of e.videos.entries()) {
          if (signal.aborted) throw stopped()
          const base = e.videos.length > 1 ? `Screen video ${vi + 1}` : 'Screen video'
          let src = videoFile(e.m.id, v.id)
          if (!src) { j.notes.push(`${e.m.title}: a video of it isn't where Bridge AI keeps it, so it isn't in the zip.`); continue }
          let ext = v.ext || extOf(src)
          let copy = null
          if (shrink.some((x) => x.v === v)) {
            made++
            say({ step: 'smaller', i: made, n: shrink.length, title: e.m.title, got: 0, total: 0 })
            copy = path.join(work, `video-${e.m.id}-${v.id}.mp4`)
            try {
              const r = await meetShrink.copySmaller(e.m.id, v.id, copy, { to: 'small', signal, onProgress: (x) => say({ got: x }) })
              if (r.bytes < v.bytes) { src = copy; ext = 'mp4' } else j.notes.push(`${e.m.title}: its video came out no smaller, so it went in as it is.`)
            } catch (err) {
              if (signal.aborted || err.cancelled || err.name === 'AbortError') throw stopped()
              j.notes.push(`${e.m.title}: its video couldn't be made smaller (${unpath(err.message).replace(/\s*The video is as it was\.?$/, '')}), so it went in as it is.`)
            }
          }
          say({ step: 'videos', title: e.m.title, got: vgot, total: vidAfter })
          await zip.addFile(`${e.dir}/${names(base, `.${ext}`)}`, src, { onBytes: (n) => { vgot += n; moved(n); say({ got: vgot, total: Math.max(vidAfter, vgot) }) } })
          if (copy) await fsp.rm(copy, { force: true }).catch(() => {})
          await pause()
        }
      }
    }
    // 7. The sound, made one file (meetsound.js) as it would be shared.
    if (j.parts.sound) {
      const withSound = each.filter((e, k) => sounds[k])
      for (const [k, e] of withSound.entries()) {
        if (signal.aborted) throw stopped()
        say({ step: 'sound', i: k + 1, n: withSound.length, title: e.m.title })
        try {
          const s = await meetSound.file(e.m.id)
          if (signal.aborted) throw stopped()
          await zip.addFile(`${e.dir}/Sound.${s.ext}`, s.file, { onBytes: moved })
        } catch (err) {
          if (signal.aborted || err.name === 'AbortError') throw stopped()
          j.notes.push(`${e.m.title}: its sound couldn't go in (${unpath(err.message)}).`)
        }
        await pause()
      }
    }
    if (signal.aborted) throw stopped()
    // 8. Whole: the list at its end, then into place under its own name, never over a file that's there.
    say({ step: 'saving', i: 0, n: 0, title: '', p: 0.99 })
    const r = await zip.finish()
    if (signal.aborted) throw stopped()
    const stem = j.name.replace(/\.zip$/, '')
    // (A link where it goes, which fails if a file's there; a disk that takes no links, a rename.)
    let file = null
    for (let n = 1; n < 1000 && !file; n++) {
      const f = path.join(dest, n === 1 ? `${stem}.zip` : `${stem} ${n}.zip`)
      try { await fsp.link(part, f); file = f } catch (e) {
        if (e.code === 'EEXIST' || fs.existsSync(f)) continue
        await fsp.rename(part, f)
        file = f
        part = null
      }
    }
    if (!file) throw new Error('There are 999 zips of that name there already. Move some away, then try again.')
    if (part) await fsp.rm(part, { force: true }).catch(() => {})
    part = null
    Object.assign(j, { state: 'done', step: 'done', p: 1, file, shown: file.replace(/^\/Users\/[^/]+/, '~'), name: path.basename(file), bytes: r.bytes, endedAt: new Date().toISOString() })
  } catch (e) {
    if (signal.aborted) await pause()
    await zip?.abort()
    if (part) await fsp.rm(part, { force: true }).catch(() => {})
    if (j.to === 'phone') await fsp.rm(dest, { recursive: true, force: true }).catch(() => {})
    if (signal.aborted || e.name === 'AbortError') { if (j.state === 'running') j.state = 'cancelled' } else {
      const full = diskroom.noRoom(e)
      Object.assign(j, { state: 'failed', error: full ? 'The disk filled up while the zip was being made, so it was stopped and nothing was saved. Free some space, then try again.' : e.said ? e.message : `The zip couldn't be made: ${unpath(e.message)}. Nothing was saved.` })
    }
    j.endedAt ||= new Date().toISOString()
  } finally {
    if (j.part) await setLedger(ledger().filter((f) => f !== j.part))
    if (j.to !== 'phone' || j.state !== 'done') await fsp.rm(work, { recursive: true, force: true }).catch(() => {})
    else for (const f of await fsp.readdir(work).catch(() => [])) if (!f.endsWith('.zip')) await fsp.rm(path.join(work, f), { recursive: true, force: true }).catch(() => {})
  }
}
