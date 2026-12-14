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
//   Made as a job (one at a time), saying how far it's got by step and meeting: the Smart Summaries
// missing written first (smart-summary's, through setHelpers; without them, or with no model, the
// summary it has, said), the combined summary, the documents, the pictures, the videos (smaller copies
// first when asked: meetshrink.js copySmaller, the originals untouched) and the sound
// (meetsound.js). Written as it goes (zipout.js: a video is read and written a megabyte at a time,
// stored as it is, zip64 past 4 GB) into a hidden file beside where it goes, renamed into place only
// once it's whole. Cancel stops it at once and deletes what was written; a failure does the same, and
// says why. Room on the disk is looked at first (the zip, any smaller copies, and 1 GB kept free for
// recordings). What's said names files, never the folders on this computer.
//   For a phone (to: 'phone'): made the same way into Bridge AI's cache, where the phone takes it from
// (index.js, through the relay) for its share sheet, and gone a day later.
//   BRIDGE_TEST_EXPORT_MS (tests, with BRIDGE_FIX_DRYRUN): a pause after each part, to look at it.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { marked } from 'marked'
import { DATA, IS_MAC, IS_WIN, cacheFile } from './paths.js'
import * as meetings from './meetings.js'
import * as meetVideo from './meetvideo.js'
import * as meetSound from './meetsound.js'
import * as meetShrink from './meetshrink.js'
import * as diskroom from './diskroom.js'
import { zipTo } from './zipout.js'
import { seriesOf } from '../shared/meetseries.js'
import { cleanName } from '../shared/passit.js'

const DIR = path.join(DATA, 'meetings')
export const MANY = 200 // meetings in one zip at most (one document: meetings.js MANY)
const KEEP_MS = 24 * 3600e3 // a zip made for a phone, and how long a finished job is said
const PAUSE = (process.env.BRIDGE_FIX_DRYRUN && Number(process.env.BRIDGE_TEST_EXPORT_MS)) || 0
const FORMATS = ['docx', 'pdf', 'md']
const PARTS = ['combined', 'summary', 'transcript', 'notes', 'pictures', 'videos', 'sound']
const DEFAULTS = { combined: true, summary: true, transcript: true, notes: true, pictures: true, videos: true, sound: false }
const words = diskroom.size
const unpath = (s) => String(s || '').replace(/(?:[A-Za-z]:)?(?:[\\/][^\s\\/'"():,]+){2,}/g, (p) => path.basename(p))
const stopped = () => Object.assign(new Error('Stopped'), { name: 'AbortError' })
const live = (m) => ['recording', 'paused'].includes(m.status)

// What smart-summary gives (its server code, set by index.js), each optional:
//   smartOf(id) -> { markdown, pics, at, model, edited, stale } | null: a meeting's Smart Summary;
//   writeSmart(id, { signal }) -> Promise: one written (as POST /api/meetings/:id/smart does);
//   smartModel() -> Promise<{ id, name } | { why }>: what it would be written with;
//   combinedOf(ids) -> { markdown, ... } | null and writeCombined(ids, { signal }): the summary across;
//   wordOf(doc) -> Promise<Buffer>: its Word builder, run here (shared/meetdocx.js).
// Without them, each meeting's own summary goes in, laid out the same, and it says so.
let helpers = {}
export const setHelpers = (h) => { helpers = { ...helpers, ...h } }
export const smartOn = () => typeof helpers.smartOf === 'function'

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
// Its topic: the folder it was asked for, the folder they're all in, one meeting's own name, the
// name a series shares (shared/meetseries.js), else Meetings.
export function topicOf(ms, folder = null) {
  if (folder) return folder
  const fs1 = [...new Set(ms.map((m) => m.folder || ''))]
  if (fs1.length === 1 && fs1[0]) return fs1[0]
  if (ms.length === 1) return ms[0].title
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
// missing and what would write them; the zip's name, where it goes and the room there.
export async function plan(o = {}) {
  const { ms, left, folder } = pick(o)
  const enc = await meetShrink.encoder().catch(() => ({ by: null }))
  const out = []
  let missing = []
  for (const m of ms) {
    const x = meetings.exportPieces(m.id)
    const pictures = picturesOf(m)
    const smart = smartOn() ? await Promise.resolve(helpers.smartOf(m.id)).catch(() => null) : null
    if (smartOn() && !smart?.markdown && !m.parts) missing.push(m.id)
    const docs = sizesOf(m, x, pictures, smart)
    const vids = videosOf(m)
    const sound = m.parts ? null : await meetSound.info(m.id).catch(() => null)
    const w = when(m)
    out.push({
      id: m.id, title: m.title, startedAt: m.startedAt, day: ymd(w), folder: folderOf(m), seconds: m.seconds || 0,
      summary: docs.summary, transcript: x.timeline.length ? docs.transcript : null, notes: docs.notes,
      screenshots: { n: pictures.filter((p) => p.kind === 'screenshots').length, bytes: pictures.filter((p) => p.kind === 'screenshots').reduce((a, p) => a + p.bytes, 0) },
      pictures: { n: pictures.filter((p) => p.kind === 'pictures').length, bytes: pictures.filter((p) => p.kind === 'pictures').reduce((a, p) => a + p.bytes, 0) },
      videos: { n: vids.length, bytes: vids.reduce((a, v) => a + v.bytes, 0), smaller: vids.reduce((a, v) => a + (v.smaller?.small ?? v.bytes), 0), shrinkable: vids.filter((v) => v.smaller?.small).length },
      sound: sound && sound.size > 0 ? { bytes: sound.size, exact: !!sound.exact, ext: sound.ext } : null,
      smart: smart?.markdown ? { at: smart.at || null, model: smart.model || null } : null,
    })
  }
  // The combined summary, as it would go in: smart-summary's when it's written, else theirs together.
  let combined = null
  if (ms.length > 1) {
    const c = smartOn() && helpers.combinedOf ? await Promise.resolve(helpers.combinedOf(ms.map((m) => m.id))).catch(() => null) : null
    combined = { smart: !!c?.markdown, write: !c?.markdown && !!helpers.writeCombined, bytes: docBytes((c?.markdown || digestOf(ms)).length + 400) }
  }
  let model = null
  if (smartOn() && (missing.length || combined?.write)) model = helpers.smartModel ? await Promise.resolve(helpers.smartModel()).catch((e) => ({ why: e.message })) : null
  if (!helpers.writeSmart) missing = []
  const where = meetings.saving().folder
  const free = await diskroom.free(fs.existsSync(where) ? where : path.dirname(where)).catch(() => null)
  return {
    name: `${nameOf(ms, folder)}.zip`, topic: topicOf(ms, folder), dates: datesOf(ms), folder, where, free, keep: diskroom.LOW_BYTES,
    meetings: out, left,
    smart: { on: smartOn(), missing: missing.length, model: model?.id ? { id: model.id, name: model.name || model.id } : null, why: model?.why || null },
    combined,
    smaller: enc.by ? { by: enc.by } : null,
    many: MANY, oneMany: meetings.MANY,
  }
}

// ---------- The documents ----------
// A document as its parts, each written out as Word, PDF or Markdown: { md } Markdown; { said, t,
// text } a turn of the transcript; { note, t, text } a note of yours at a time; { pic } a picture of
// the screen where it was taken (its file, its time and note); { head } a section's heading.
const mdText = (s) => String(s || '').replace(/\s+/g, ' ').trim().replace(/([\\`*_[\]<>#|])/g, '\\$1')
const factsOf = (x) => x.facts
function summaryDoc(m, x, smart) {
  const s = x.summary
  const body = smart?.markdown ? [String(smart.markdown).trim().replace(/^# [^\n]*\n*/, '')] : [...s.lead, ...s.items, ...s.decisions, ...s.rest].filter((v) => String(v).trim())
  return [{ md: [`# ${mdText(m.title)}`, factsOf(x), ...(body.length ? body : ['*No summary was written for this meeting.*']), x.meetings, x.links].filter(Boolean).join('\n\n') }]
}
function transcriptDoc(m, x, { notes = true } = {}) {
  const tl = notes ? x.timeline : x.timeline.filter((l) => l.kind !== 'note')
  const out = [{ md: [`# ${mdText(m.title)}`, factsOf(x), tl.length ? (x.said ? '## Transcript' : '## From the screen') : '*Nothing was transcribed in this meeting.*'].filter(Boolean).join('\n\n') }]
  const caps = new Map((m.captures || []).map((c) => [c.file, c]))
  for (const l of tl) {
    if (l.head != null) out.push({ head: l.head || 'Section' })
    else if (l.kind === 'pic') out.push({ pic: { rel: l.pic, id: caps.get(l.pic)?.id, t: l.t, note: l.text || '' } })
    else out.push({ [l.kind === 'note' ? 'note' : 'said']: l.label, t: l.t, text: l.text })
  }
  return out
}
const notesDoc = (m, x) => [{ md: [`# ${mdText(m.title)}`, factsOf(x), `## My notes\n\n${x.all}`].join('\n\n') }]

// Each meeting's summary together, for the combined summary where smart-summary hasn't written one:
// the contents, then each one's summary, action items and decisions under its name and date.
const longDay = (m) => { const w = when(m); return `${new Date(Date.UTC(w.y, w.mo - 1, w.d)).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}, ${pad(w.h)}:${pad(w.mi)}` }
const lengthOf = (s) => { const n = Math.round(s / 60); return s < 60 ? `${Math.round(s)} s` : n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ''}` }
const levelDown = (md, by = 1) => String(md).replace(/^(#{1,6}) /gm, (all, h) => `${'#'.repeat(Math.min(6, h.length + by))} `)
function digestOf(ms) {
  return ms.map((m) => {
    let x
    try { x = meetings.exportPieces(m.id) } catch { return '' }
    const s = x.summary
    const body = [...s.lead, ...s.items, ...s.decisions].filter((v) => String(v).trim())
    return [`## ${mdText(m.title)}`, `*${longDay(m)}${Number(m.seconds) >= 1 ? `, ${lengthOf(Number(m.seconds))}` : ''}*`, body.length ? levelDown(body.join('\n\n')) : '*No summary was written for this meeting.*'].join('\n\n')
  }).filter(Boolean).join('\n\n')
}
const contentsOf = (ms) => `## Contents\n\n${ms.map((m, i) => `${i + 1}. ${mdText(m.title)}, ${longDay(m)}${Number(m.seconds) >= 1 ? `, ${lengthOf(Number(m.seconds))}` : ''}`).join('\n')}`
// The combined summary: smart-summary's when it's written, else each one's summary together.
// -> { markdown, smart }.
export async function combinedOf(o = {}) {
  const { ms, folder } = pick(o)
  if (ms.length < 2) throw new Error('A combined summary is of two meetings or more')
  const c = smartOn() && helpers.combinedOf ? await Promise.resolve(helpers.combinedOf(ms.map((m) => m.id))).catch(() => null) : null
  const head = [`# ${mdText(topicOf(ms, folder))}`, `**${ms.length} meetings, ${datesOf(ms)}**`, contentsOf(ms)]
  const body = c?.markdown ? levelDown(String(c.markdown).trim().replace(/^# [^\n]*\n*/, '')) : digestOf(ms)
  return { markdown: [...head, body].join('\n\n'), smart: !!c?.markdown, at: c?.at || null, model: c?.model || null, write: !c?.markdown && smartOn() && !!helpers.writeCombined }
}

// Markdown: a turn under who spoke and when; a picture by where it is in the zip (at(pic): its path
// there, or null when it isn't, then its time and note in words).
function toMarkdown(doc, at = () => null) {
  return `${doc.map((b) => {
    if (b.md != null) return b.md
    if (b.head != null) return `### ${mdText(b.head)}`
    if (b.pic) {
      const caption = `Screenshot ${b.pic.t}${b.pic.note ? `: ${mdText(b.pic.note)}` : ''}`
      const to = at(b.pic)
      return to ? `![${caption.replace(/[[\]]/g, '')}](<${to}>)\n*${caption}*` : `*${caption}*`
    }
    const head = `**${mdText(b.said ?? b.note)}**  ${b.t}`
    return b.note != null ? `> ${head}  \n> ${mdText(b.text)}` : `${head}  \n${mdText(b.text)}`
  }).join('\n\n')}\n`
}
// A picture inside the meeting's folder by its path there (a PDF reads it from the meeting's folder),
// and the Markdown's own pictures (pasted in your notes) by the same.
const capRefs = (md, at) => String(md).replace(/!\[([^\]]*)\]\(<?(captures\/[^)>\s]+)>?\)/g, (all, alt, rel) => { const to = at(rel); return to ? `![${alt}](<${to}>)` : `*Picture${alt ? `: ${alt}` : ''}*` })

// Word, from the document as Tiptap's JSON (Studio's docx.js writes it, as the page's export does;
// smart-summary's Word builder when it's here). A picture as a JPEG no bigger than 2,000 px a side.
let sharpMod
const sharp = async () => { if (sharpMod === undefined) { try { sharpMod = (await import('sharp')).default } catch { sharpMod = null } } return sharpMod }
async function pictureData(file, wide) {
  const s = await sharp()
  let buf = await fsp.readFile(file)
  let w = 0
  let h = 0
  if (s) {
    const img = s(buf, { failOn: 'none', limitInputPixels: 100e6 }).rotate()
    const meta = await img.metadata()
    w = meta.width || 0
    h = meta.height || 0
    if (!w || !h) return null
    const k = Math.min(1, 2000 / w, 2000 / h)
    buf = await img.resize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))).flatten({ background: '#ffffff' }).jpeg({ quality: 88 }).toBuffer()
  } else if (!(buf[0] === 0xff && buf[1] === 0xd8) && !(buf[0] === 0x89 && buf[1] === 0x50)) return null
  else { w = 1200; h = 750 }
  const f = wide ? Math.min(2, 650 / w, 860 / h) : Math.min(1, 600 / w, 860 / h)
  return { src: `data:image/${s ? 'jpeg' : buf[0] === 0x89 ? 'png' : 'jpeg'};base64,${buf.toString('base64')}`, width: Math.max(1, Math.round(w * f)), height: Math.max(1, Math.round(h * f)) }
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': '\'', apos: '\'', nbsp: ' ' }
const unent = (s) => String(s ?? '').replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (a, k) => ENT[k])
function inline(tokens = [], marks = [], images = []) {
  const out = []
  const text = (t, more = marks) => { if (t) out.push({ type: 'text', text: unent(t), ...(more.length ? { marks: more } : {}) }) }
  for (const tk of tokens) {
    if (tk.type === 'text') { if (tk.tokens?.length) out.push(...inline(tk.tokens, marks, images)); else text(tk.text) }
    else if (tk.type === 'escape') text(tk.text)
    else if (tk.type === 'strong') out.push(...inline(tk.tokens, [...marks, { type: 'bold' }], images))
    else if (tk.type === 'em') out.push(...inline(tk.tokens, [...marks, { type: 'italic' }], images))
    else if (tk.type === 'del') out.push(...inline(tk.tokens, [...marks, { type: 'strike' }], images))
    else if (tk.type === 'codespan') text(tk.text, [...marks, { type: 'code' }])
    else if (tk.type === 'br') out.push({ type: 'hardBreak' })
    else if (tk.type === 'link') out.push(...inline(tk.tokens, /^(https?:|mailto:)/i.test(tk.href || '') ? [...marks, { type: 'link', attrs: { href: tk.href } }] : marks, images))
    else if (tk.type === 'image') images.push({ src: tk.href, alt: unent(tk.text || '') })
    else if (tk.type === 'html') text(String(tk.raw || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
    else if (tk.tokens) out.push(...inline(tk.tokens, marks, images))
    else if (tk.text) text(tk.text)
  }
  return out
}
async function blocksOf(tokens = [], picture) {
  const out = []
  const para = async (tk) => {
    const images = []
    const content = tk.tokens ? inline(tk.tokens, [], images) : [{ type: 'text', text: unent(tk.text || '') }]
    if (content.some((n) => n.type !== 'text' || n.text.trim())) out.push({ type: 'paragraph', content })
    for (const im of images) { const p = await picture(im.src, false); if (p) out.push({ type: 'image', attrs: { ...p, alt: im.alt } }) }
  }
  for (const tk of tokens) {
    if (tk.type === 'space') continue
    if (tk.type === 'heading') out.push({ type: 'heading', attrs: { level: Math.min(6, tk.depth || 1) }, content: inline(tk.tokens) })
    else if (tk.type === 'paragraph' || tk.type === 'text') await para(tk)
    else if (tk.type === 'list') {
      const task = tk.items.some((it) => it.task)
      const items = []
      for (const it of tk.items) items.push({ type: task ? 'taskItem' : 'listItem', ...(task ? { attrs: { checked: !!it.checked } } : {}), content: await blocksOf(it.tokens, picture) })
      out.push({ type: task ? 'taskList' : tk.ordered ? 'orderedList' : 'bulletList', content: items })
    } else if (tk.type === 'blockquote') out.push({ type: 'blockquote', content: await blocksOf(tk.tokens, picture) })
    else if (tk.type === 'code') out.push({ type: 'codeBlock', content: tk.text ? [{ type: 'text', text: tk.text }] : [] })
    else if (tk.type === 'hr') out.push({ type: 'horizontalRule' })
    else if (tk.type === 'table') {
      const cell = (c, type) => ({ type, content: [{ type: 'paragraph', content: inline(c.tokens) }] })
      out.push({ type: 'table', content: [{ type: 'tableRow', content: tk.header.map((c) => cell(c, 'tableHeader')) }, ...tk.rows.map((r) => ({ type: 'tableRow', content: r.map((c) => cell(c, 'tableCell')) }))] })
    } else if (tk.type === 'html') { const t = String(tk.raw || '').replace(/<[^>]+>/g, '').trim(); if (t) out.push({ type: 'paragraph', content: [{ type: 'text', text: unent(t) }] }) }
  }
  return out
}
async function toWord(doc, dir) {
  if (typeof helpers.wordOf === 'function') return Buffer.from(await helpers.wordOf(doc, { dir }))
  const picture = async (src, wide) => {
    const rel = String(src || '').replace(/^<|>$/g, '')
    if (!/^captures\/[\w.-]+$/.test(rel)) return null
    return pictureData(path.join(dir, rel), wide).catch(() => null)
  }
  const content = []
  const label = (who, t) => [{ type: 'text', text: who, marks: [{ type: 'bold' }] }, { type: 'text', text: `  ${t}`, marks: [{ type: 'muted' }] }]
  for (const b of doc) {
    if (b.md != null) content.push(...await blocksOf(marked.lexer(b.md, { gfm: true }), picture))
    else if (b.head != null) content.push({ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: b.head || ' ' }] })
    else if (b.pic) {
      const p = await picture(b.pic.rel, true)
      const caption = [...label('Screenshot', b.pic.t), ...(b.pic.note ? [{ type: 'text', text: `  ${b.pic.note}` }] : [])]
      content.push(p ? { type: 'image', attrs: { ...p, wide: true, caption } } : { type: 'paragraph', content: caption })
    } else {
      const p = { type: 'paragraph', attrs: { keep: true }, content: [...label(b.said ?? b.note, b.t), { type: 'hardBreak' }, { type: 'text', text: b.text || ' ' }] }
      content.push(b.note != null ? { type: 'blockquote', content: [p] } : p)
    }
  }
  const { docxOf } = await import('../src/components/studio/docx.js')
  return Buffer.from(await docxOf({ type: 'doc', content }))
}
// PDF, from its Markdown (tools/docpdf.js, as Markdown to PDF makes one here), its pictures read from
// the meeting's folder.
async function toPdf(doc, dir, title, signal) {
  const { markdownToBlocks, renderBlocksToPdf } = await import('./tools/docpdf.js')
  const md = toMarkdown(doc, (p) => p.rel)
  const { bytes } = await renderBlocksToPdf(markdownToBlocks(md), { title, baseDir: dir, signal })
  return Buffer.from(bytes)
}
async function render(doc, format, { dir, title, at, signal }) {
  if (format === 'docx') return toWord(doc, dir)
  if (format === 'pdf') return toPdf(doc, dir, title, signal)
  return Buffer.from(toMarkdown(doc.map((b) => (b.md != null ? { md: capRefs(b.md, at) } : b)), (p) => at(p.rel)), 'utf8')
}

// ---------- One document (made by the page) ----------
// What the page makes the one document from (several.jsx's, meetings.js exportMany): each meeting's
// Smart Summary in place of its own when ticked and written, the parts ticked, and the combined summary
// after the contents (two or more). Named by its topic and dates. One meeting alone: itself, with no
// title and contents over it (single).
export async function oneDocument(o = {}) {
  const { ms, folder } = pick(o, meetings.MANY)
  const p = { ...DEFAULTS, ...(o.parts || {}) }
  const smart = {}
  if (p.summary && smartOn()) for (const m of ms) { const s = await Promise.resolve(helpers.smartOf(m.id)).catch(() => null); if (s?.markdown) smart[m.id] = s.markdown }
  const x = meetings.exportMany(ms.map((m) => m.id), { parts: { summary: p.summary, notes: p.notes, transcript: p.transcript }, smart })
  x.name = nameOf(ms, folder)
  if (ms.length === 1) return { ...x, title: ms[0].title, markdown: '', single: true }
  // Its title, when and the contents; then the combined summary, when it's ticked.
  x.markdown = p.combined ? (await combinedOf({ ids: ms.map((m) => m.id), folder })).markdown : [`# ${mdText(topicOf(ms, folder))}`, `**${ms.length} meetings, ${datesOf(ms)}**`, contentsOf(ms)].join('\n\n')
  x.title = topicOf(ms, folder)
  return x
}

// ---------- The job ----------
const jobs = new Map() // id -> job
const viewOf = (j) => ({
  id: j.id, state: j.state, step: j.step, i: j.i, n: j.n, title: j.title, got: j.got, total: j.total, p: Math.min(1, j.p || 0),
  name: j.name, to: j.to, file: j.state === 'done' ? j.shown : null, bytes: j.bytes, notes: j.notes, error: j.error, at: j.at, endedAt: j.endedAt,
})
const running = () => [...jobs.values()].find((j) => j.state === 'running') || null
const pause = () => (PAUSE ? new Promise((r) => setTimeout(r, PAUSE)) : null)
export function status(id) {
  for (const [k, j] of jobs) if (j.state !== 'running' && Date.now() - Date.parse(j.endedAt || j.at) > KEEP_MS) jobs.delete(k)
  const j = jobs.get(String(id))
  if (!j) throw Object.assign(new Error('That export isn\'t here any more'), { status: 404 })
  return viewOf(j)
}
// Cancel: it stops now (an encoder making a smaller copy too), and what was written is deleted.
export function cancel(id) {
  const j = jobs.get(String(id))
  if (!j) throw Object.assign(new Error('That export isn\'t here any more'), { status: 404 })
  if (j.state === 'running') { j.ctl.abort(); j.state = 'cancelled'; j.endedAt = new Date().toISOString() }
  return viewOf(j)
}
// The zip a job made, for Show in Finder and Open, and for the phone to take.
export function fileOf(id) {
  const j = jobs.get(String(id))
  if (!j || j.state !== 'done' || !j.file || !fs.existsSync(j.file)) throw Object.assign(new Error('That zip isn\'t there any more. Export it again.'), { status: 404 })
  return j.file
}
const OPENER = IS_MAC ? 'open' : IS_WIN ? 'explorer.exe' : 'xdg-open'
export function reveal(id, { open = false } = {}) {
  const f = fileOf(id)
  const args = open ? [f] : IS_MAC ? ['-R', f] : IS_WIN ? [`/select,${f}`] : [path.dirname(f)]
  if (process.env.BRIDGE_FIX_DRYRUN) return { ok: true, dry: [OPENER, ...args] }
  const p = spawn(OPENER, args, { stdio: 'ignore', detached: true })
  p.on('error', () => {})
  p.unref()
  return { ok: true }
}

// What a phone's zip and a job's work leave in the cache, and a zip left half-written beside where it
// was going (Bridge AI closed in the middle of one): gone, once Bridge AI is open again and each hour.
const WORK = () => cacheFile('meetexport')
const PART = /^\.bridge-export-[\w-]+\.zip\.part$/
export async function tidy({ all = false } = {}) {
  const busy = running()
  for (const d of await fsp.readdir(WORK()).catch(() => [])) {
    if (busy && d === busy.id) continue
    const at = path.join(WORK(), d)
    const st = await fsp.stat(at).catch(() => null)
    if (st && (all || Date.now() - st.mtimeMs > KEEP_MS)) await fsp.rm(at, { recursive: true, force: true }).catch(() => {})
  }
  if (busy) return
  const where = meetings.saving().folder
  for (const f of await fsp.readdir(where).catch(() => [])) if (PART.test(f)) await fsp.rm(path.join(where, f), { force: true }).catch(() => {})
}

// Start one: o = { ids | folder, format, parts, smaller, to ('computer' | 'phone') }. One at a time.
export async function start(o = {}) {
  if (running()) throw Object.assign(new Error('Another export is being made. Wait for it, or cancel it, then try again.'), { status: 409, code: 'busy' })
  const { ms, left, folder } = pick(o)
  const format = FORMATS.includes(o.format) ? o.format : 'docx'
  const p = Object.fromEntries(PARTS.map((k) => [k, typeof o.parts?.[k] === 'boolean' ? o.parts[k] : DEFAULTS[k]]))
  if (ms.length < 2) p.combined = false
  if (!PARTS.some((k) => p[k])) throw new Error('Tick something to put in the zip')
  const id = crypto.randomBytes(6).toString('hex')
  const j = {
    id, state: 'running', step: 'starting', i: 0, n: ms.length, title: '', got: 0, total: 0, p: 0, at: new Date().toISOString(), endedAt: null,
    name: `${nameOf(ms, folder)}.zip`, to: o.to === 'phone' ? 'phone' : 'computer', notes: left.map((x) => `${x.title}: ${x.why}`), error: null,
    ms, folder, format, parts: p, smaller: !!o.smaller && p.videos, ctl: new AbortController(), file: null, shown: null, bytes: 0,
  }
  jobs.set(id, j)
  run(j).catch(() => {})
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
    const ids = j.ms.map((m) => m.id)
    // 1. The Smart Summaries missing, written first (what fails is said, and its own summary goes in).
    if (j.parts.summary && smartOn() && helpers.writeSmart) {
      const missing = []
      for (const m of j.ms) if (!m.parts && !(await Promise.resolve(helpers.smartOf(m.id)).catch(() => null))?.markdown) missing.push(m)
      const model = missing.length ? (helpers.smartModel ? await Promise.resolve(helpers.smartModel()).catch((e) => ({ why: e.message })) : { id: 'model' }) : null
      if (missing.length && !model?.id) j.notes.push(`No Smart Summary could be written (${model?.why || 'there\'s no model to write it with'}), so ${missing.length === 1 ? 'its own summary went in for the meeting without one' : `their own summaries went in for the ${missing.length} meetings without one`}.`)
      else {
        for (const [k, m] of missing.entries()) {
          if (signal.aborted) throw stopped()
          say({ step: 'smart', i: k + 1, n: missing.length, title: m.title, p: 0.02 + (0.2 * k) / missing.length })
          try { await helpers.writeSmart(m.id, { signal }) } catch (e) {
            if (signal.aborted) throw stopped()
            j.notes.push(`${m.title}: its Smart Summary couldn't be written (${unpath(e.message)}), so its own summary went in.`)
          }
        }
      }
    }
    // 2. The combined summary, written when it isn't yet.
    if (j.parts.combined && smartOn() && helpers.combinedOf && helpers.writeCombined && !(await Promise.resolve(helpers.combinedOf(ids)).catch(() => null))?.markdown) {
      say({ step: 'combined', i: 1, n: 1, title: '', p: 0.24 })
      try { await helpers.writeCombined(ids, { signal }) } catch (e) {
        if (signal.aborted) throw stopped()
        j.notes.push(`The combined summary couldn't be written by AI (${unpath(e.message)}), so each meeting's summary is in it instead.`)
      }
    }
    if (signal.aborted) throw stopped()
    // What goes in, now: each meeting's pieces, pictures, videos and sound.
    const each = []
    for (const m of j.ms) {
      const x = meetings.exportPieces(m.id)
      const smart = j.parts.summary && smartOn() ? await Promise.resolve(helpers.smartOf(m.id)).catch(() => null) : null
      each.push({ m, x, smart: smart?.markdown ? smart : null, pictures: picturesOf(m), videos: j.parts.videos ? videosOf(m) : [] })
    }
    const folders = namer()
    for (const e of each) e.dir = folders(folderOf(e.m))
    const picBytes = each.reduce((a, e) => a + (j.parts.pictures ? e.pictures.reduce((b, p) => b + p.bytes, 0) : 0), 0)
    const vidBytes = each.reduce((a, e) => a + e.videos.reduce((b, v) => b + v.bytes, 0), 0)
    const shrink = j.smaller ? each.flatMap((e) => e.videos.filter((v) => v.smaller?.small).map((v) => ({ e, v }))) : []
    const vidAfter = vidBytes - shrink.reduce((a, { v }) => a + v.bytes - v.smaller.small, 0)
    const sounds = j.parts.sound ? await Promise.all(each.map(async (e) => (e.m.parts ? null : meetSound.info(e.m.id).catch(() => null)))) : []
    const soundBytes = sounds.reduce((a, s) => a + (s?.size || 0), 0)
    // 3. Room for it: the zip, a smaller copy at a time, and 1 GB kept free for recordings.
    const need = picBytes + vidAfter + soundBytes + each.length * 2e6 + (shrink.length ? Math.max(...shrink.map(({ v }) => v.bytes)) : 0)
    const free = await diskroom.free(dest).catch(() => null)
    if (free != null && free < need + diskroom.LOW_BYTES) throw Object.assign(new Error(`There isn't room on this computer's disk for the zip: it needs about ${words(need)}, with 1 GB kept free for recordings, and ${words(free)} is free. Free some space, or leave the videos out.`), { said: true })
    part = path.join(dest, `.bridge-export-${j.id}.zip.part`)
    zip = await zipTo(part, { signal })
    const total = picBytes + vidAfter + soundBytes + each.length * 1e6
    let done = 0
    const moved = (n) => { done += n; say({ p: 0.25 + (0.75 * Math.min(done, total)) / Math.max(1, total) }) }
    // 4. The combined summary first, then each meeting's documents.
    const at = (e) => (rel) => (j.parts.pictures ? e.pictures.find((p) => p.rel === rel)?.zip || null : null)
    if (j.parts.combined) {
      say({ step: 'docs', i: 0, n: each.length, title: '' })
      const c = await combinedOf({ ids })
      const doc = [{ md: c.markdown }]
      await zip.add(`00 Combined summary.${j.format}`, await render(doc, j.format, { dir: work, title: topicOf(j.ms, j.folder), at: () => null, signal }))
      await pause()
    }
    for (const [k, e] of each.entries()) {
      if (signal.aborted) throw stopped()
      say({ step: 'docs', i: k + 1, n: each.length, title: e.m.title })
      const dir = dirOf(e.m.id)
      const o = { dir, title: e.m.title, at: at(e), signal }
      if (j.parts.summary) await zip.add(`${e.dir}/Summary.${j.format}`, await render(summaryDoc(e.m, e.x, e.smart), j.format, o))
      if (j.parts.transcript && !e.m.parts) await zip.add(`${e.dir}/Transcript.${j.format}`, await render(transcriptDoc(e.m, e.x, { notes: j.parts.notes }), j.format, o))
      if (j.parts.notes && e.x.all) await zip.add(`${e.dir}/Notes.${j.format}`, await render(notesDoc(e.m, e.x), j.format, o))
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
          let src = meetVideo.file(e.m.id, v.id)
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
    await zip?.abort()
    if (part) await fsp.rm(part, { force: true }).catch(() => {})
    if (j.to === 'phone') await fsp.rm(dest, { recursive: true, force: true }).catch(() => {})
    if (signal.aborted || e.name === 'AbortError') { if (j.state === 'running') j.state = 'cancelled' } else {
      const full = diskroom.noRoom(e)
      Object.assign(j, { state: 'failed', error: full ? 'The disk filled up while the zip was being made, so it was stopped and nothing was saved. Free some space, then try again.' : e.said ? e.message : `The zip couldn't be made: ${unpath(e.message)}. Nothing was saved.` })
    }
    j.endedAt ||= new Date().toISOString()
  } finally {
    if (j.to !== 'phone' || j.state !== 'done') await fsp.rm(work, { recursive: true, force: true }).catch(() => {})
    else for (const f of await fsp.readdir(work).catch(() => [])) if (!f.endsWith('.zip')) await fsp.rm(path.join(work, f), { recursive: true, force: true }).catch(() => {})
  }
}
