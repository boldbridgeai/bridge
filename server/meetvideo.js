// The screen as a video while a meeting records (Record the screen too; the page's side is
// src/components/meetings/videorec.js). The page records the window or screen it watches, with the
// meeting's sound, and sends it here in pieces every two seconds or so. Each piece goes on the end
// of the file as it comes, so Bridge AI closing or the computer crashing loses only the last few
// seconds, and what was kept plays as it is: MP4 (fragmented, as the browser writes it) where the
// browser makes it, else WebM. A meeting keeps its videos in its own folder (video-1.mp4, and
// video-2.mp4 when it's recorded again or a screen is watched again), with videos.json saying where
// each starts in the meeting, how long and how big it is, and how it ended. Nothing here sends one
// anywhere: it stays on this computer.
//
// Before each piece, the disk: with less than meetings.videoKeepFreeGB free (2 GB unless set), the
// video stops there and says why. The meeting itself records on.
//
// One kept can be made again smaller (Reduce Size, meetshrink.js): each says about how big it would
// come to at the sizes smaller than its own (smaller), and how its last one went (reduced, or
// reduceFailed); the smaller one takes its place here (swap), in one rename. Not while its meeting
// can still be separated from one merged into it (reduceHeld: meetings.js separate puts the files
// back by their names).
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { DATA, IS_MAC, IS_WIN, writeFileAtomic } from './paths.js'
import { freeBytes } from './machine.js'
import { elapsed, trashHome } from './meetings.js'
import * as trash from './trash.js'
import { SIZES as MADE_AT, BEFORE } from '../shared/screensizes.js'

const DIR = path.join(DATA, 'meetings')
let cfg = {}
export const configure = (c) => { cfg = c || {} }

const dirOf = (id) => {
  if (!/^[\w-]+$/.test(String(id || ''))) throw new Error('No such meeting')
  return path.join(DIR, id)
}
const readJSON = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return d } }
const meetingOf = (id) => readJSON(path.join(dirOf(id), 'meeting.json'))
const listFile = (id) => path.join(dirOf(id), 'videos.json')
const all = (id) => { const v = readJSON(listFile(id), []); return Array.isArray(v) ? v : [] }
const save = (id, list) => writeFileAtomic(listFile(id), JSON.stringify(list, null, 2))
function patch(id, vid, p) {
  const list = all(id)
  const v = list.find((x) => x.id === String(vid))
  if (!v) throw new Error('No such video')
  Object.assign(v, p)
  save(id, list)
  return v
}

const EXT = { 'video/mp4': 'mp4', 'video/webm': 'webm' }
const extOf = (type) => EXT[String(type || '').split(';')[0].trim().toLowerCase()] || null
// What's in its sound: your mic, and the call's as Bridge AI records it (a Mac), or the shared
// screen's own (a browser tab's, Windows').
const SOUNDS = ['mic', 'call', 'screen']
// How big it was made (videorec.js SIZES; Settings › Meetings & Voice › Screen recording).
const SIZES = ['small', 'medium', 'full']
// Its bits a second, picture and sound: as made at its size, or before 3.26.0 (none said).
const bitsOf = (k) => { const s = MADE_AT[k] || BEFORE; return s.video + s.audio }
// About how big it would come to made again at size k: as much smaller as k's bits are than those it
// was made at, and never more than k's bits over its length (an hour at Small: about 160 MB). A
// screen of slides takes less than either, so it's said as "about".
export function about(v, k) {
  if (!MADE_AT[k]) return null
  const scaled = (v.bytes || 0) * (bitsOf(k) / bitsOf(v.size))
  const cap = v.seconds > 0 ? (bitsOf(k) / 8) * v.seconds + 64 * 1024 : Infinity
  return Math.round(Math.min(scaled, cap))
}
// The sizes it's worth making it again at (a fifth smaller and 5 MB less at least), smallest first,
// with about how big each comes to: { small: 61e6, medium: 140e6 }; null when none is.
export function smallerOf(v) {
  if (!(v.bytes > 0) || v.state === 'recording') return null
  const out = {}
  for (const k of ['small', 'medium']) {
    const n = about(v, k)
    if (n != null && n <= v.bytes * 0.8 && v.bytes - n >= 5e6) out[k] = n
  }
  return Object.keys(out).length ? out : null
}
const keepFree = () => { const g = cfg.meetings?.videoKeepFreeGB; return (typeof g === 'number' && g >= 0 ? g : 2) * 1e9 }
const gb = (b) => { const g = Math.max(0, b / 1e9); return `${g < 10 ? g.toFixed(1) : Math.round(g)} GB` }
const low = (free, starting) => (starting
  ? `Only ${gb(free)} is free on this computer's disk, and recording the screen keeps ${gb(keepFree())} free. Make some room, then try again.`
  : `Stopped with ${gb(free)} free on this computer's disk, to keep ${gb(keepFree())} free. What was recorded until then is kept.`)

// One piece at a time for each video, in the order they came.
const lanes = new Map()
function inLane(key, fn) {
  const p = (lanes.get(key) || Promise.resolve()).then(fn, fn)
  const tail = p.catch(() => {})
  lanes.set(key, tail)
  tail.then(() => { if (lanes.get(key) === tail) lanes.delete(key) })
  return p
}

// A new video for a meeting that's recording, starting now in the meeting (where its transcript is
// up to). type: what the page records (video/mp4 or video/webm); label: the window or screen's
// name; sound: what its sound has in it (SOUNDS); size: how big it's made (SIZES). Refused with the
// disk nearly full.
export async function start(id, { type, label, sound, size } = {}) {
  const m = meetingOf(id)
  if (!m) throw new Error('No such meeting')
  if (m.parts) throw new Error('A combined meeting has no recording of its own')
  if (m.status !== 'recording' && m.status !== 'paused') throw new Error('Start recording the meeting first')
  const ext = extOf(type)
  if (!ext) throw new Error('A video is kept as MP4 or WebM')
  const free = await freeBytes(dirOf(id))
  if (free != null && free < keepFree()) throw Object.assign(new Error(low(free, true)), { code: 'disk' })
  const list = all(id)
  let n = list.length + 1
  while (list.some((x) => x.id === String(n)) || fs.existsSync(path.join(dirOf(id), `video-${n}.${ext}`))) n++
  const now = new Date().toISOString()
  const v = { id: String(n), file: `video-${n}.${ext}`, type: String(type).slice(0, 100), t: Math.round((elapsed(id) || 0) * 100) / 100, at: now, lastAt: now, bytes: 0, seconds: 0, seq: -1, state: 'recording', why: null, label: String(label || '').slice(0, 80), sound: SOUNDS.includes(sound) ? sound : 'mic', size: SIZES.includes(size) ? size : null }
  await fs.promises.writeFile(path.join(dirOf(id), v.file), '')
  save(id, [...all(id), v])
  return { ...view(v), free }
}

// A piece of a video, put on the end of its file. seq: its number, so one sent again (a dropped
// connection) isn't written twice; seconds: how long the video is now, as the page counts it.
// A video that can't go on (the disk nearly full, its file can't be written) stops and says why,
// with a code the page stops on: 'disk', 'failed', or the state it ended in.
export function piece(id, vid, buf, { seq, seconds } = {}) {
  return inLane(`${id}/${vid}`, async () => {
    const v = all(id).find((x) => x.id === String(vid))
    if (!v) throw Object.assign(new Error('No such video'), { code: 'gone' })
    if (v.state !== 'recording') throw Object.assign(new Error(v.why || 'This video has ended'), { code: v.state === 'done' ? 'ended' : v.state })
    if (seq != null && seq !== '' && Number(seq) <= v.seq) return { dup: true, bytes: v.bytes }
    if (!Buffer.isBuffer(buf) || !buf.length) throw new Error('Nothing in that piece')
    const free = await freeBytes(dirOf(id))
    if (free != null && free - buf.length < keepFree()) {
      const why = low(free, false)
      patch(id, vid, { state: 'stopped', why, endedAt: new Date().toISOString() })
      throw Object.assign(new Error(why), { code: 'disk' })
    }
    try { await fs.promises.appendFile(path.join(dirOf(id), v.file), buf) } catch (e) {
      const why = `It couldn't be written to this computer's disk (${e.code || e.message}). What was recorded until then is kept.`
      patch(id, vid, { state: 'failed', why, endedAt: new Date().toISOString() })
      throw Object.assign(new Error(why), { code: 'failed' })
    }
    const s = Number(seconds)
    const now = patch(id, vid, { seq: seq != null && seq !== '' ? Number(seq) : v.seq + 1, bytes: v.bytes + buf.length, seconds: Number.isFinite(s) && s > v.seconds ? Math.round(s * 10) / 10 : v.seconds, lastAt: new Date().toISOString() })
    return { bytes: now.bytes, seconds: now.seconds, free, ...(now.stopAsked ? { stop: true } : {}) }
  })
}

// Stop recording the screen, asked from somewhere other than the page making the video (a phone,
// the meeting open in another window): the page hears it with its next piece (stop), sends what's
// left and ends it, so nothing recorded is lost. The meeting's sound records on.
export function askStop(id, vid) {
  return inLane(`${id}/${vid}`, async () => {
    const v = all(id).find((x) => x.id === String(vid))
    if (!v) throw new Error('No such video')
    if (v.state !== 'recording') return view(v)
    return view(patch(id, vid, { stopAsked: true }))
  })
}

// The page stopped it: the meeting stopped, the screen stopped being shared, or why it couldn't go
// on (the browser's recorder failed). One with nothing in it is let go.
export function end(id, vid, { seconds, why } = {}) {
  return inLane(`${id}/${vid}`, async () => {
    const v = all(id).find((x) => x.id === String(vid))
    if (!v) throw new Error('No such video')
    if (v.state !== 'recording') return view(v)
    if (!v.bytes && !why) { await fs.promises.rm(path.join(dirOf(id), v.file), { force: true }); save(id, all(id).filter((x) => x.id !== v.id)); return { gone: true } }
    const s = Number(seconds)
    return view(patch(id, vid, { state: why ? 'failed' : 'done', why: why ? String(why).slice(0, 300) : null, endedAt: new Date().toISOString(), ...(Number.isFinite(s) && s > v.seconds ? { seconds: Math.round(s * 10) / 10 } : {}) }))
  })
}

// A meeting's videos, for its page. One still recording when its meeting isn't, with nothing sent
// for a while, was cut off: Bridge AI or its window closed while it recorded.
const CUT_WHY = 'Bridge AI or its window closed while the screen was recorded. What was sent until then is kept.'
export function list(id) {
  let m
  try { m = meetingOf(id) } catch { return [] }
  if (!m) return []
  const live = m.status === 'recording' || m.status === 'paused'
  const held = heldBy(id, m)
  return all(id).map((v) => {
    const cut = v.state === 'recording' && !live && Date.now() - Date.parse(v.lastAt || v.at) > 30_000
    return view(cut ? { ...v, state: 'cut', why: CUT_WHY } : v, held)
  })
}
// The meeting merged into this one last that can still be separated from it (what it was is kept,
// meetings.js merged/<id>/merge.json): { title, until }, or null.
function heldBy(id, m) {
  const x = [...(m.merged || [])].reverse().find((r) => /^[\w-]+$/.test(String(r.id)) && fs.existsSync(path.join(dirOf(id), 'merged', r.id, 'merge.json')))
  return x ? { title: String(x.title || ''), until: x.until || null } : null
}
const view = (v, held = null) => ({ id: v.id, type: v.type, ext: path.extname(v.file).slice(1), t: v.t, at: v.at, endedAt: v.endedAt || null, bytes: v.bytes, seconds: v.seconds, state: v.state, why: v.why || null, label: v.label || '', sound: v.sound, size: v.size || null, ...(v.stopAsked && v.state === 'recording' ? { stopping: true } : {}), smaller: held ? null : smallerOf(v), reduced: v.reduced || null, reduceFailed: v.reduceFailed || null, ...(held && v.bytes > 0 ? { reduceHeld: held } : {}) })
// A video's own name, as start() makes it: video-<n>.mp4 or .webm.
const OWN = /^video-\d+\.(mp4|webm)$/

export function file(id, vid) {
  const v = all(id).find((x) => x.id === String(vid))
  if (!v) throw new Error('No such video')
  return path.join(dirOf(id), v.file)
}

// For Reduce Size (meetshrink.js): a video as it's kept ({ ...its entry, dir, path, cut }), or null.
// Only a video named as start() names one (a list naming anything else is left alone).
export function entry(id, vid) {
  let dir
  try { dir = dirOf(id) } catch { return null }
  if (!/^\d+$/.test(String(vid))) return null
  const v = list(id).find((x) => x.id === String(vid))
  const raw = v && all(id).find((x) => x.id === v.id)
  if (!raw || !OWN.test(String(raw.file)) || raw.file !== `video-${raw.id}${path.extname(raw.file)}`) return null
  return { ...raw, state: v.state, why: v.why, held: v.reduceHeld || null, dir, path: path.join(dir, raw.file) }
}
// Every meeting's videos kept here (for Reduce all videos): [{ id, title, video }], the meetings
// whose folders can be read.
export function everywhere() {
  const out = []
  let names = []
  try { names = fs.readdirSync(DIR) } catch { return out }
  for (const id of names) {
    if (!/^[\w-]+$/.test(id) || !fs.existsSync(path.join(DIR, id, 'videos.json'))) continue
    const m = readJSON(path.join(DIR, id, 'meeting.json'))
    if (!m) continue
    // (Only one named as start() names it: Reduce all goes no further than Reduce size would.)
    const own = new Set(all(id).filter((x) => OWN.test(String(x.file)) && x.file === `video-${x.id}${path.extname(x.file)}`).map((x) => x.id))
    for (const v of list(id)) if (own.has(v.id)) out.push({ id, title: String(m.title || ''), video: v })
  }
  return out
}

// The smaller one made of it (tmp, beside it, checked: meetshrink.js) put in its place: renamed over
// it (one rename, so it's the one or the other, never neither), then its entry says so. was: the
// file and size it was made from; a video changed since (deleted, recorded on, its meeting merged
// into another) is left as it is, and tmp isn't used. A WebM made an MP4 is the MP4 first, then the
// list, then the WebM goes.
// One cut off when Bridge AI closed while it recorded is kept as cut off from then on, saying so.
export function swap(id, vid, tmp, { was, size, by, bytes }) {
  return inLane(`${id}/${vid}`, async () => {
    const v = all(id).find((x) => x.id === String(vid))
    const shown = list(id).find((x) => x.id === String(vid))
    const dir = dirOf(id)
    if (!v || !shown || !OWN.test(String(v.file)) || v.file !== was.file || v.bytes !== was.bytes || shown.state === 'recording' || shown.reduceHeld || !fs.existsSync(path.join(dir, v.file))) throw Object.assign(new Error('The video changed while it was made smaller (deleted, or its meeting merged into another), so nothing was replaced.'), { code: 'changed' })
    const to = `video-${v.id}.mp4`
    if (to !== v.file && all(id).some((x) => x.file === to)) throw Object.assign(new Error('Another video has its name.'), { code: 'changed' })
    await fs.promises.rename(tmp, path.join(dir, to))
    const reduced = { at: new Date().toISOString(), from: v.bytes, to: bytes, size, by }
    const cut = shown.state === 'cut' ? { state: 'cut', why: shown.why, endedAt: v.endedAt || v.lastAt || null } : {}
    patch(id, vid, { file: to, type: 'video/mp4', bytes, size, reduced, reduceFailed: null, ...cut })
    if (to !== v.file) await fs.promises.rm(path.join(dir, v.file), { force: true })
    return view({ ...v, file: to, type: 'video/mp4', bytes, size, reduced, reduceFailed: null, ...cut })
  })
}
// Why the last Reduce Size didn't make it smaller (said on its Video view until the next one); null
// clears it.
export function noteReduce(id, vid, failed) {
  return inLane(`${id}/${vid}`, async () => {
    if (!all(id).some((x) => x.id === String(vid))) return null
    return view(patch(id, vid, { reduceFailed: failed ? { at: new Date().toISOString(), why: String(failed.why || '').slice(0, 300) } : null }))
  })
}

// Deleted (to make room): its file and its entry, and nothing else of the meeting (its sound,
// transcript, notes and pictures of the screen stay). Not while it records.
// (In the video's own lane, so it's never taken while a smaller one is put in its place: swap.)
export function remove(id, vid) {
  return inLane(`${id}/${vid}`, async () => {
    const v = list(id).find((x) => x.id === String(vid))
    if (!v) throw new Error('No such video')
    if (v.state === 'recording') throw new Error('It\'s still recording. Stop watching the screen first.')
    const vs = all(id)
    const n = vs.findIndex((x) => x.id === v.id)
    const f = path.basename(file(id, vid))
    const e = trash.put('video', { title: meetingOf(id)?.title || '', data: { meeting: id, of: meetingOf(id)?.title || '', video: vs[n], n, file: fs.existsSync(path.join(dirOf(id), f)) ? f : null } })
    trash.orNot(e, gone)
    return { ok: true, kept: e.id }
  })
}
function gone(e) {
  const { meeting: id, video } = e.data
  if (meetingOf(id) && all(id).some((x) => x.id === video.id)) save(id, all(id).filter((x) => x.id !== video.id))
  trash.finished(e.id)
}
trash.register('video', {
  root: () => path.join(DIR, '.trash'),
  files: (e) => (e.data.file ? [{ from: path.join(dirOf(e.data.meeting), e.data.file), to: e.data.file }] : []),
  finish: gone,
  can: trashHome,
  back: (e, dir) => inLane(`${e.data.meeting}/${e.data.video.id}`, async () => {
    const { meeting: id, video, n, file: f } = e.data
    if (f && fs.existsSync(path.join(dir, f))) trash.move(path.join(dir, f), path.join(dirOf(id), f))
    const vs = all(id)
    if (!vs.some((x) => x.id === video.id)) { vs.splice(Math.min(Math.max(n, 0), vs.length), 0, video); save(id, vs) }
    return { meeting: id }
  }),
  view: (e) => ({ of: e.data.of, meeting: e.data.meeting, seconds: e.data.video.seconds || 0 }),
})

// Shown in Finder (or the Explorer, or the folder it's in).
export function reveal(id, vid) {
  const f = file(id, vid)
  const [bin, args] = IS_MAC ? ['open', ['-R', f]] : IS_WIN ? ['explorer.exe', [`/select,${f}`]] : ['xdg-open', [path.dirname(f)]]
  if (process.env.BRIDGE_FIX_DRYRUN) return { ok: true, dry: [bin, ...args] }
  const p = spawn(bin, args, { stdio: 'ignore', detached: true })
  p.on('error', () => {})
  p.unref()
  return { ok: true }
}
