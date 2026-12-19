// Reduce Size: a meeting's video of the screen, kept on this computer, made again smaller in its place
// for the room it takes (the owner, 9 Dec: hundreds of MB for one meeting). At Small unless another
// size is picked (shared/screensizes.js: its width, frames a second and bits), one video from its
// Video view or the meeting's details, or every video above a size from Settings › Meetings & Voice
// (Reduce all videos). Nothing leaves this computer.
//   How: ffmpeg where it's here (H.264 and AAC in an MP4 that plays from the start as it loads, at
// the size's width and frames a second, its bits held to the size's at most); on a Mac without it,
// macOS's own avconvert with Apple's M4V presets (720p for Small, 1080p for Medium, at the frames a
// second it was made at, with Apple's own bits: a screen of slides comes out small, one that moves a
// lot may not); else it says it can't, and why. avconvert reads no WebM (a video made in Firefox):
// that needs ffmpeg, and says so.
//   Never losing the video: it's made beside the original, in a folder of its own named at random
// (.reducing-XXXXXX, so nothing there before is written over), then checked: read as an MP4 (mp4Of:
// its header, a picture track, each of its chunks inside the file, the file whole), as long as the
// video, with its sound when the original had some, and played (ffmpeg decodes its first picture and
// its last seconds; avconvert converts its last second). Only then does it take the original's
// place, in one rename (meetvideo.js swap). The encoder failing, its time limit, Cancel, a check
// failing, one no smaller, the video changed or deleted meanwhile, or Bridge AI closing (the encoder
// is stopped as it quits, and what's left is tidied once it's open again) each leave the original as
// it was, and the folder it was being made in goes.
//   Bounds: one at a time (an encoder takes every core), the rest waiting their turn; a time limit
// (two minutes and the video's own length, a day at most); room on the disk first for a copy as big
// as the original, with 1 GB left for recordings (diskroom.js), and while it's made, stopped once it
// grows as big as the original or the disk gets that low; and it runs at a lower priority than
// everything else here (a meeting recording meanwhile, the app). What's run is fixed arguments and
// absolute paths, with no shell. What's said when it fails names files by their names, never the
// folders they're in.
//   Not for a meeting merged with another while the two can still be separated (meetings.js
// separate puts each file back by its name), nor while one of its meetings is merged or separated
// (meetings.js canMerge asks busy).
//   Who starts it: a person (index.js reducePerson: this computer's own window, or a phone paired with
// it), never a program with the key or an agent.
//   BRIDGE_FFMPEG, BRIDGE_AVCONVERT (tests): another program in their place, or 'none'.
//   BRIDGE_TEST_SHRINK_MS (tests, with BRIDGE_FIX_DRYRUN): the time limit in its place.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { DATA, IS_MAC, IS_WIN } from './paths.js'
import { tool } from './fixes.js'
import * as diskroom from './diskroom.js'
import * as meetVideo from './meetvideo.js'
import { SIZES } from '../shared/screensizes.js'

const DIR = path.join(DATA, 'meetings')
const TARGETS = ['small', 'medium']
const NAMES = { small: 'Small', medium: 'Medium' }
// avconvert's presets for each (they write .m4v only, renamed .mp4 once it's in place).
const PRESETS = { small: 'PresetAppleM4V720pHD', medium: 'PresetAppleM4V1080pHD' }
const LIMIT_MS = (process.env.BRIDGE_FIX_DRYRUN && Number(process.env.BRIDGE_TEST_SHRINK_MS)) || 0
// Its time limit: two minutes and the video's length, as its list says it or, longer, as its size
// says at a megabit a second (one whose length wasn't counted); a day at most (setTimeout takes no more
// than about 24 days, and fires at once past that).
const limitOf = (seconds, bytes) => LIMIT_MS || Math.round(120e3 + Math.min(86400, Math.max(Number(seconds) || 0, (Number(bytes) || 0) / 125_000, 0)) * 1000)
const CHECK_MS = 60e3
const KEEP_MS = 15 * 60e3 // an ended one, said to the page (videos.json keeps how each went besides)
const PART = /^video-[\w-]+\.reducing(\.check)?\.(mp4|m4v)$/ // (before 3.27.0's own folders)
const WORK = /^\.reducing-[\w-]+$/

const words = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`)
// A file's path in what a program said, as its name alone: what's kept and said never shows the
// folders on this computer.
const unpath = (s) => String(s || '').replace(/(?:[A-Za-z]:)?(?:[\\/][^\s\\/'"():,]+){2,}/g, (p) => path.basename(p))
const said = (msg, code) => Object.assign(new Error(unpath(msg)), { status: 400, code, said: true })
const cancelled = () => Object.assign(new Error('Stopped. The video is as it was.'), { cancelled: true })
const readJSON = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } }

// What makes it here: { by: 'ffmpeg' | 'avconvert', bin } or { by: null, why }. Looked at again
// after half a minute (ffmpeg installed meanwhile).
let found = null
export async function encoder() {
  if (found && Date.now() - found.at < 30e3) return found.it
  const e = process.env.BRIDGE_FFMPEG
  const ff = e === 'none' ? null : e || await tool('ffmpeg').catch(() => null)
  const a = process.env.BRIDGE_AVCONVERT
  const av = a === 'none' ? null : a || (IS_MAC && fs.existsSync('/usr/bin/avconvert') ? '/usr/bin/avconvert' : null)
  const it = ff && path.isAbsolute(ff) ? { by: 'ffmpeg', bin: ff } : av && path.isAbsolute(av) ? { by: 'avconvert', bin: av } : { by: null, why: noEncoder() }
  found = { at: Date.now(), it }
  return it
}
const noEncoder = () => (IS_MAC ? 'Reduce size needs ffmpeg on this computer. Install it with Homebrew (brew install ffmpeg), then try again.'
  : IS_WIN ? 'Reduce size needs ffmpeg on this computer. Install it (winget install ffmpeg), then try again.'
    : 'Reduce size needs ffmpeg on this computer. Install it with your package manager (sudo apt install ffmpeg), then try again.')

// Why video v can't be made smaller at size k here (enc: encoder()), as { code, msg }, or null.
function refusal(v, k, enc) {
  if (v.state === 'recording') return { code: 'recording', msg: 'It\'s still recording. Reduce its size once it stops.' }
  if (v.held) return { code: 'merged', msg: `"${v.held.title}" was merged into this meeting, and the two can still be separated until ${new Date(v.held.until).toDateString()}. Its videos can be made smaller after that.` }
  if (!meetVideo.smallerOf(v)?.[k]) return { code: 'small', msg: `It's already about as small as ${NAMES[k]} makes it.` }
  if (!enc.by) return { code: 'encoder', msg: enc.why }
  if (enc.by === 'avconvert' && /\.webm$/i.test(v.file)) return { code: 'webm', msg: 'This video is a WebM (recorded in Firefox), which macOS\'s own converter can\'t read. Install ffmpeg to reduce it (brew install ffmpeg), then try again.' }
  return null
}

// The ones asked for, and how each is going, by meeting and video: { id, vid, title, to, state
// ('waiting', 'reducing', 'checking', then 'done', 'failed' or 'cancelled'), progress (0 to 1), from
// (its bytes before), bytes (after), why, at, endedAt }. Ended ones are said for a while.
const jobs = new Map()
let line = Promise.resolve() // one at a time
const live = (j) => ['waiting', 'reducing', 'checking'].includes(j.state)
const viewOf = ({ kill, cancelled: c, stop, ...j }) => j // eslint-disable-line no-unused-vars
function end(job, state, why = null) { Object.assign(job, { state, why, endedAt: new Date().toISOString(), kill: null }) }

// One video, made again at size to (Small unless said): it waits its turn behind any being made
// smaller. Refused, saying why, while it records, when it's already about as small as that, or when
// nothing here can make it. Asked again while it's waiting or being made: the one under way.
export async function start(id, vid, { to = 'small' } = {}) {
  const k = TARGETS.includes(to) ? to : 'small'
  const v = meetVideo.entry(id, vid)
  if (!v) throw Object.assign(new Error('No such video'), { status: 404 })
  const key = `${id}/${v.id}`
  const was = jobs.get(key)
  if (was && live(was)) return viewOf(was)
  const enc = await encoder()
  // (Asked again while that was looked at: the one under way.)
  const now = jobs.get(key)
  if (now && live(now)) return viewOf(now)
  const no = refusal(v, k, enc)
  if (no) throw said(no.msg, no.code)
  const job = { id: String(id), vid: v.id, title: String(readJSON(path.join(v.dir, 'meeting.json'))?.title || ''), to: k, state: 'waiting', progress: 0, from: v.bytes, bytes: null, why: null, at: new Date().toISOString(), endedAt: null }
  jobs.set(key, job)
  const turn = line.then(() => reduce(job))
  line = turn.catch(() => {})
  return viewOf(job)
}

// Every meeting's videos here, and those above size to (Settings' Reduce all videos): how many, how
// big they are now and about how big after. go: each of those started, one after another.
export async function all({ to = 'small', go = false } = {}) {
  const k = TARGETS.includes(to) ? to : 'small'
  const enc = await encoder()
  const kept = meetVideo.everywhere().filter((x) => x.video.bytes > 0 && x.video.state !== 'recording')
  // (Not one that couldn't be made smaller before: its Video view says why, and Reduce size there tries
  // again. Nor one that can't be here: a WebM where only macOS's converter is.)
  const over = kept.filter((x) => x.video.smaller?.[k] && !x.video.reduceFailed && !(enc.by === 'avconvert' && x.video.ext === 'webm'))
  const sum = (l, f) => l.reduce((n, x) => n + f(x), 0)
  const out = { to: k, count: kept.length, bytes: sum(kept, (x) => x.video.bytes), over: over.length, from: sum(over, (x) => x.video.bytes), about: sum(over, (x) => x.video.smaller[k]), encoder: enc.by, why: enc.why || null }
  if (!go) return out
  if (!enc.by) throw said(enc.why, 'encoder')
  if (!over.length) throw said(`No video here is bigger than ${NAMES[k]} makes it.`, 'small')
  const started = []
  for (const x of over) { try { started.push(await start(x.id, x.video.id, { to: k })) } catch { /* that one: said if it's asked for alone */ } }
  return { ...out, started: started.length }
}

// Cancel one (id and vid), or every one waiting and being made (all). The video stays as it was.
export function cancel({ id, vid, all: every = false } = {}) {
  let n = 0
  for (const j of jobs.values()) {
    if (!live(j) || (!every && (j.id !== String(id) || j.vid !== String(vid)))) continue
    j.cancelled = true
    if (j.state === 'waiting') end(j, 'cancelled', 'Stopped. The video is as it was.')
    else j.kill?.()
    n++
  }
  return { cancelled: n }
}

// How it stands: what makes it here (or why nothing does) and the ones asked for.
export async function status() {
  for (const [k, j] of jobs) if (!live(j) && Date.now() - Date.parse(j.endedAt) > KEEP_MS) jobs.delete(k)
  const enc = await encoder()
  return { encoder: enc.by, why: enc.why || null, jobs: [...jobs.values()].map(viewOf) }
}

// Whether one of a meeting's videos is waiting or being made smaller (meetings.js canMerge: not merged
// or separated meanwhile).
export const busy = (id) => [...jobs.values()].some((j) => j.id === String(id) && live(j))

// How many are waiting or being made smaller now (what a restart of the server would cut: the app's
// replacePipeless asks, through /api/system/busy).
export const running = () => [...jobs.values()].filter(live).length

// Bridge AI quitting: every encoder stops now (what it was making is tidied as it starts again).
export function stopAll() {
  for (const j of jobs.values()) if (live(j)) { j.cancelled = true; j.kill?.() }
}

// A meeting deleted: what's waiting or being made for it stops.
export function forget(id) {
  for (const j of jobs.values()) if (j.id === String(id) && live(j)) { j.cancelled = true; if (j.state === 'waiting') end(j, 'cancelled', 'The meeting was deleted.'); else j.kill?.() }
}

// What a Reduce Size left when Bridge AI closed in the middle of one (the original is as it was): its
// files go, once Bridge AI is open again.
export async function tidy() {
  let names = []
  try { names = await fsp.readdir(DIR) } catch { return }
  for (const id of names) {
    if (!/^[\w-]+$/.test(id)) continue
    for (const f of await fsp.readdir(path.join(DIR, id)).catch(() => [])) {
      if (WORK.test(f) ? busy(id) : !PART.test(f)) continue
      await fsp.rm(path.join(DIR, id, f), { recursive: true, force: true }).catch(() => {})
    }
  }
}

// A program run with these arguments (no shell), given ms to finish: past that it's stopped (the one
// started here, by its pid) and said. Cancel stops it too (job.kill). onOut: what it says, as it says
// it (its progress).
const run = (bin, args, { ms, job = null, onOut = null }) => new Promise((resolve, reject) => {
  if (job?.cancelled) { reject(cancelled()); return }
  const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] })
  try { if (p.pid) os.setPriority(p.pid, 10) } catch { /* as it is */ }
  let said1 = ''
  let late = false
  if (job) job.kill = () => { try { p.kill('SIGKILL') } catch { /* gone */ } }
  const limit = setTimeout(() => { late = true; try { p.kill('SIGKILL') } catch { /* gone */ } }, ms)
  const hear = (b) => { said1 = (said1 + b).slice(-4000); try { onOut?.(String(b)) } catch { /* not its progress */ } }
  p.stdout.on('data', hear)
  p.stderr.on('data', hear)
  p.on('error', (e) => { clearTimeout(limit); if (job) job.kill = null; reject(new Error(unpath(e.message))) })
  p.on('close', (code) => {
    clearTimeout(limit)
    if (job) job.kill = null
    if (job?.cancelled) reject(cancelled())
    else if (job?.stop) reject(said(job.stop))
    else if (late) reject(new Error(`it took longer than ${ms >= 120e3 ? `${Math.round(ms / 60e3)} minutes` : `${Math.round(ms / 1000)} seconds`}, so it was stopped`))
    else if (code === 0) resolve({ said: said1 })
    else reject(new Error(unpath(lastWords(said1)) || `exit code ${code}`))
  })
})
// The last thing a program said that isn't its progress (ffmpeg's key=value lines, avconvert's
// percentages and its closing line).
const lastWords = (s) => unpath(String(s).split(/[\r\n]+/).map((x) => x.trim()).filter((x) => x && !/^[\w.]+=\S*$/.test(x) && !/^avconvert (progress|completed)/.test(x)).pop()?.replace(/^avconvert:\s*/, '') || '').slice(0, 200)

// A file ffmpeg reads, read only as what it is (an MP4, or a WebM) from this computer's disk: never
// guessed from what's in it, so one made to look like a playlist can't have it fetch other files.
const ffIn = (file, ext = 'mp4') => ['-protocol_whitelist', 'file', '-f', /^webm$/i.test(ext) ? 'webm' : 'mov', '-i', file]
// ffmpeg's arguments for size k: its picture fitted inside the size's width and height (never made
// bigger), at its frames a second, H.264 held to its bits a second at most (and fewer for a screen
// that doesn't change), a keyframe every ten seconds (for seeking), and its sound as AAC; the MP4's
// header first, so it plays as it loads. Its progress as it goes (-progress), on its stdout.
function ffArgs(src, ext, out, k) {
  const s = SIZES[k]
  const kb = (n) => `${Math.round(n / 1000)}k`
  return ['-hide_banner', '-loglevel', 'error', '-nostdin', ...ffIn(src, ext), '-map', '0:v:0', '-map', '0:a:0?',
    '-vf', `scale=w='min(${s.w},iw)':h='min(${s.h},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,fps=${s.fps}`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-maxrate', kb(s.video), '-bufsize', kb(s.video * 2), '-g', String(s.fps * 10), '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', kb(s.audio), '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', '-f', 'mp4', out]
}
const progressFrom = (re, of) => (job) => (text) => {
  let m
  let last = null
  while ((m = re.exec(text))) last = m
  if (last) job.progress = Math.max(job.progress, Math.min(0.99, of(Number(last[1]))))
}

async function reduce(job) {
  if (job.cancelled || job.state !== 'waiting') return
  const v = meetVideo.entry(job.id, job.vid)
  const enc = await encoder()
  if (job.cancelled) { end(job, 'cancelled', 'Stopped. The video is as it was.'); return }
  const no = v ? refusal(v, job.to, enc) : { msg: 'The video was deleted before its turn came.' }
  if (no) { end(job, 'failed', no.msg); return }
  let work = null // its own folder, beside the original
  let tmp = null
  let probe = null
  let watch = null
  try {
    // Room for it first: as big as the original at most while it's made (ffmpeg's is held to its
    // size's bits), with 1 GB left besides for recordings.
    const free = await diskroom.free(v.dir)
    if (free != null && free < v.bytes + diskroom.LOW_BYTES) throw said(`There isn't room on this computer's disk to make it smaller: ${words(free)} free, and making it takes up to ${words(v.bytes)} for a while, with 1 GB kept free for recordings. Free some space, then try again.`, 'room')
    if (job.cancelled) throw cancelled()
    work = await fsp.mkdtemp(path.join(v.dir, '.reducing-'))
    tmp = path.join(work, `video.${enc.by === 'avconvert' ? 'm4v' : 'mp4'}`)
    probe = path.join(work, 'check.mp4')
    Object.assign(job, { state: 'reducing', progress: 0, startedAt: new Date().toISOString() })
    // While it's made: stopped once it's as big as the original was (it would come out no smaller),
    // or the disk is down to what's kept for recordings.
    watch = setInterval(async () => {
      const [st, left] = await Promise.all([fsp.stat(tmp).catch(() => null), diskroom.free(v.dir).catch(() => null)])
      const why = st && st.size >= v.bytes * 0.95 ? 'It was coming out no smaller than the original, so it was stopped. The video is as it was.'
        : left != null && left < diskroom.LOW_BYTES ? `The disk was down to ${words(left)} free, so it was stopped to keep room for recordings. The video is as it was.` : null
      if (why && !job.stop) { job.stop = why; job.kill?.() }
    }, 1000)
    watch.unref?.()
    const ms = limitOf(v.seconds, v.bytes)
    if (enc.by === 'ffmpeg') await run(enc.bin, ffArgs(v.path, path.extname(v.file).slice(1), tmp, job.to), { ms, job, onOut: progressFrom(/out_time_us=(\d+)/g, (us) => (v.seconds > 0 ? us / 1e6 / v.seconds : 0))(job) })
    else await run(enc.bin, ['--source', v.path, '--output', tmp, '--preset', PRESETS[job.to], '--progress'], { ms, job, onOut: progressFrom(/([\d.]+)%\s*complete/g, (p) => p / 100)(job) })
    clearInterval(watch)
    if (job.cancelled) throw cancelled()
    if (job.stop) throw said(job.stop)
    Object.assign(job, { state: 'checking', progress: 1 })
    const bytes = await check(tmp, v, enc, probe, job)
    if (bytes >= v.bytes * 0.95) throw said(`It came out no smaller (${words(bytes)}), so the original is kept.`, 'notSmaller')
    if (job.cancelled) throw cancelled()
    await meetVideo.swap(job.id, job.vid, tmp, { was: { file: v.file, bytes: v.bytes }, size: job.to, by: enc.by, bytes })
    job.bytes = bytes
    end(job, 'done')
  } catch (e) {
    if (job.cancelled || e.cancelled) { end(job, 'cancelled', 'Stopped. The video is as it was.'); return }
    const why = unpath(e.said || e.code === 'changed' ? e.message : `${enc.by === 'ffmpeg' ? 'ffmpeg' : 'macOS\'s converter'} couldn't make it smaller: ${e.message}. The video is as it was.`)
    end(job, 'failed', why)
    if (e.code !== 'changed') await meetVideo.noteReduce(job.id, job.vid, { why }).catch(() => {})
  } finally {
    clearInterval(watch)
    if (work) await fsp.rm(work, { recursive: true, force: true }).catch(() => {})
  }
}

// A smaller copy of a video for an export (meetexport.js, Smaller videos in the zip): made the same
// way, at size to, into out (a file of the export's own), and checked the same way; the original stays
// exactly as it is, and nothing about it changes. In the same line as Reduce Size (one encoder at a
// time). signal: Cancel, which stops the encoder at once; onProgress(0 to 1). -> { bytes }, or why not
// (no encoder, a WebM only ffmpeg reads, or the check failing): the export then puts the original in.
export async function copySmaller(id, vid, out, { to = 'small', signal = null, onProgress = null } = {}) {
  const k = TARGETS.includes(to) ? to : 'small'
  const v = meetVideo.entry(id, vid)
  if (!v) throw Object.assign(new Error('No such video'), { status: 404 })
  if (v.state === 'recording') throw said('It\'s still recording.', 'recording')
  const enc = await encoder()
  if (!enc.by) throw said(enc.why, 'encoder')
  if (enc.by === 'avconvert' && /\.webm$/i.test(v.file)) throw said('This video is a WebM (recorded in Firefox), which macOS\'s own converter can\'t read. Install ffmpeg to make it smaller (brew install ffmpeg).', 'webm')
  const job = { cancelled: false, kill: null, stop: null, progress: 0 }
  const stop = () => { job.cancelled = true; job.kill?.() }
  if (signal?.aborted) throw cancelled()
  signal?.addEventListener('abort', stop, { once: true })
  const tick = setInterval(() => onProgress?.(job.progress), 500)
  tick.unref?.()
  const work = await fsp.mkdtemp(path.join(path.dirname(out), '.smaller-'))
  const tmp = path.join(work, `video.${enc.by === 'avconvert' ? 'm4v' : 'mp4'}`)
  const turn = line.then(async () => {
    const ms = limitOf(v.seconds, v.bytes)
    if (enc.by === 'ffmpeg') await run(enc.bin, ffArgs(v.path, path.extname(v.file).slice(1), tmp, k), { ms, job, onOut: progressFrom(/out_time_us=(\d+)/g, (us) => (v.seconds > 0 ? us / 1e6 / v.seconds : 0))(job) })
    else await run(enc.bin, ['--source', v.path, '--output', tmp, '--preset', PRESETS[k], '--progress'], { ms, job, onOut: progressFrom(/([\d.]+)%\s*complete/g, (p) => p / 100)(job) })
    if (job.cancelled) throw cancelled()
    const bytes = await check(tmp, v, enc, path.join(work, 'check.mp4'), job)
    await fsp.rename(tmp, out)
    return { bytes }
  })
  line = turn.catch(() => {})
  try { return await turn } finally {
    clearInterval(tick)
    signal?.removeEventListener('abort', stop)
    await fsp.rm(work, { recursive: true, force: true }).catch(() => {})
  }
}

// The smaller one, before it takes the original's place: read as an MP4 (mp4Of), as long as the video
// (the page counts its length as it records: within five seconds, and a seventh of a long one), and
// played: ffmpeg decodes its first picture and its last three seconds, finding nothing wrong; avconvert
// converts its last second. Its size, or why not (said).
async function check(file, v, enc, probe, job) {
  const bad = (what) => said(`The smaller video didn't pass its check (${what}), so it wasn't used. The video is as it was.`, 'check')
  const m = await mp4Of(file)
  if (!m.ok) throw bad(m.why)
  if (!m.sound && (await soundOf(v.path)) !== false) throw bad('its sound didn\'t come through')
  if (v.seconds >= 5 && (m.seconds < v.seconds * 0.85 - 5 || m.seconds > v.seconds * 1.15 + 5)) throw bad(`it's ${Math.round(m.seconds)} seconds long, not ${Math.round(v.seconds)}`)
  const plays = enc.by === 'ffmpeg'
    ? [['-v', 'error', '-nostdin', '-xerror', ...ffIn(file), '-map', '0:v:0', '-frames:v', '1', '-f', 'null', '-'], ['-v', 'error', '-nostdin', '-xerror', '-sseof', '-3', ...ffIn(file), '-map', '0:v:0', '-f', 'null', '-']]
    : [['--source', file, '--output', probe, '--preset', 'Preset640x480', '--start', Math.max(0, m.seconds - 1.5).toFixed(2), '--duration', '1']]
  for (const args of plays) {
    try {
      const r = await run(enc.bin, args, { ms: CHECK_MS, job })
      if (enc.by === 'ffmpeg' && lastWords(r.said)) throw new Error(lastWords(r.said))
    } catch (e) {
      if (e.cancelled) throw e
      throw bad(`it doesn't play through: ${e.message}`)
    }
  }
  return m.bytes
}

// Whether a video has a sound track: an MP4's header says (as MediaRecorder writes it, in pieces, its
// header has its tracks before any of them); null for one that can't be told (a WebM, a header that
// can't be read), which is checked as having one.
export async function soundOf(file) {
  if (!/\.mp4$/i.test(file)) return null
  let fh = null
  try {
    fh = await fsp.open(file, 'r')
    const { size } = await fh.stat()
    const at = async (pos, n) => { const b = Buffer.alloc(n); const { bytesRead } = await fh.read(b, 0, n, pos); return b.subarray(0, bytesRead) }
    for (let pos = 0, i = 0; pos < size && i < 50; i++) {
      const h = await at(pos, 16)
      if (h.length < 8) return null
      let len = h.readUInt32BE(0)
      const head = len === 1 ? 16 : 8
      if (len === 1) len = Number(h.readBigUInt64BE(8))
      else if (len === 0) len = size - pos
      if (len < head) return null
      if (h.toString('latin1', 4, 8) === 'moov') {
        if (len > 64 * 1024 ** 2) return null
        const mv = await at(pos + head, Math.min(len, size - pos) - head)
        return mv.includes(Buffer.from('soun'))
      }
      pos += len
    }
    return null
  } catch { return null } finally { await fh?.close().catch(() => {}) }
}

// An MP4 as a player reads it: its boxes from its start to its end, whole (ftyp first, a moov and an
// mdat); its length (mvhd); a picture track (hdlr vide) with frames (stsz), each chunk of them
// starting inside the file (stco, co64); and whether it has sound (a soun track with samples).
// { ok, seconds, bytes, sound }, or { ok: false, why }.
export async function mp4Of(file) {
  const bad = (why) => ({ ok: false, why })
  let fh = null
  try {
    fh = await fsp.open(file, 'r')
    const { size } = await fh.stat()
    const at = async (pos, n) => { const b = Buffer.alloc(n); const { bytesRead } = await fh.read(b, 0, n, pos); return b.subarray(0, bytesRead) }
    const top = []
    for (let pos = 0; pos < size;) {
      const h = await at(pos, 16)
      if (h.length < 8 || top.length > 100_000) return bad('it ends in the middle of a part')
      let len = h.readUInt32BE(0)
      let head = 8
      if (len === 1) { if (h.length < 16) return bad('it ends in the middle of a part'); len = Number(h.readBigUInt64BE(8)); head = 16 } else if (len === 0) len = size - pos
      if (len < head || pos + len > size) return bad('it ends before its last part does')
      top.push({ type: h.toString('latin1', 4, 8), pos, len, head })
      pos += len
    }
    if (top[0]?.type !== 'ftyp') return bad('it doesn\'t start as an MP4')
    const moov = top.find((b) => b.type === 'moov')
    if (!moov) return bad('it has no header')
    if (!top.some((b) => b.type === 'mdat')) return bad('it has no picture or sound in it')
    if (moov.len > 256 * 1024 ** 2) return bad('its header is too big to read')
    const mv = await at(moov.pos + moov.head, moov.len - moov.head)
    const kids = (s = 0, e = mv.length) => {
      const out = []
      for (let p = s; p + 8 <= e;) {
        let l = mv.readUInt32BE(p)
        let h = 8
        if (l === 1) { l = Number(mv.readBigUInt64BE(p + 8)); h = 16 } else if (l === 0) l = e - p
        if (l < h || p + l > e) break
        out.push({ type: mv.toString('latin1', p + 4, p + 8), s: p + h, e: p + l })
        p += l
      }
      return out
    }
    const one = (list, t) => list.find((b) => b.type === t)
    const inner = (b) => (b ? kids(b.s, b.e) : [])
    const mvhd = one(kids(), 'mvhd')
    if (!mvhd) return bad('its header doesn\'t say how long it is')
    const v1 = mv[mvhd.s] === 1
    const scale = mv.readUInt32BE(mvhd.s + (v1 ? 20 : 12))
    const dur = v1 ? Number(mv.readBigUInt64BE(mvhd.s + 24)) : mv.readUInt32BE(mvhd.s + 16)
    if (!scale) return bad('its header doesn\'t say how long it is')
    let picture = false
    let sound = false
    for (const trak of kids().filter((b) => b.type === 'trak')) {
      const mdia = one(inner(trak), 'mdia')
      const hdlr = one(inner(mdia), 'hdlr')
      const kind = hdlr ? mv.toString('latin1', hdlr.s + 8, hdlr.s + 12) : null
      if (kind === 'soun') { const st = inner(one(inner(one(inner(mdia), 'minf')), 'stbl')); const z = one(st, 'stsz'); if (z && mv.readUInt32BE(z.s + 8)) sound = true }
      if (kind !== 'vide') continue
      const st = inner(one(inner(one(inner(mdia), 'minf')), 'stbl'))
      const stsz = one(st, 'stsz')
      if (!stsz || !mv.readUInt32BE(stsz.s + 8)) return bad('its picture has no frames')
      const co = one(st, 'co64') || one(st, 'stco')
      if (!co) return bad('its header doesn\'t say where its frames are')
      const wide = co.type === 'co64'
      const n = mv.readUInt32BE(co.s + 4)
      for (let i = 0; i < n; i++) {
        const off = wide ? Number(mv.readBigUInt64BE(co.s + 8 + i * 8)) : mv.readUInt32BE(co.s + 8 + i * 4)
        if (off >= size) return bad('its frames run past its end')
      }
      picture = true
    }
    if (!picture) return bad('it has no picture')
    return { ok: true, seconds: dur / scale, bytes: size, sound }
  } catch (e) {
    return bad(`it can't be read (${e.code || e.message})`)
  } finally {
    await fh?.close().catch(() => {})
  }
}
