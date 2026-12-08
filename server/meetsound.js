// A meeting's sound as one file, for sharing it from a phone (Share, src/share/out.js). Its recording
// is kept as it came (meetings.js): a file for each side, your mic (audio-you) and the call's sound
// (audio-them), and a part for each time it was recorded again (audio-you-2), each part starting
// where audioFrom says, else where the one before it ends. Here they're put together, each at its
// time and both sides heard at once, as one M4A (AAC: Messages, Mail, WhatsApp and every phone play
// it), with ffmpeg when it's on this computer; without ffmpeg the recording is WAVs, mixed here into
// one, which a Mac's own afconvert makes an M4A (elsewhere it stays a WAV). Made when it's first
// asked for and kept in Bridge AI's cache until the recording changes (a day at most, and never past
// the meeting: deleted or merged into another, its sound goes too, forget); never while the meeting
// records. Nothing here sends it anywhere.
//   Bounds: one is made at a time (each converter takes a core, and a phone asking for many waits
// its turn); each converter has a time limit (a minute, and a tenth of the sound's length) and ffmpeg
// is told how long the sound is (-t); it isn't made without room for it and a gigabyte besides on the
// disk (diskroom.js: a recording stops under 250 MB), and the cache keeps 2 GB at most.
//   BRIDGE_FFMPEG, BRIDGE_AFCONVERT (tests): another program in their place, or 'none'.
//   BRIDGE_TEST_SOUND_MS (tests, with BRIDGE_FIX_DRYRUN): the time limit in its place.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { DATA, IS_MAC, cacheFile, ensureDir } from './paths.js'
import { tool } from './fixes.js'
import * as diskroom from './diskroom.js'

const DIR = path.join(DATA, 'meetings')
const RATE = 16000
const KBPS = 32 // the M4A's bit rate: speech at 16 kHz, about 14 MB an hour
const KEEP_MS = 24 * 3600e3
const KEEP_BYTES = 2 * 1024 ** 3 // the cache at most: the oldest go first
const ROOM = diskroom.LOW_BYTES // left free on the disk besides it, for recordings
const LIMIT_MS = (process.env.BRIDGE_FIX_DRYRUN && Number(process.env.BRIDGE_TEST_SOUND_MS)) || 0
const limitOf = (seconds) => LIMIT_MS || 60e3 + seconds * 100
const FILES = /^audio-(you|them)(?:-(\d+))?\.(ogg|wav)$/

const dirOf = (id) => {
  if (!/^[\w-]+$/.test(String(id || ''))) throw Object.assign(new Error('No such meeting'), { status: 404 })
  return path.join(DIR, id)
}
const readJSON = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } }
const ffmpegBin = async () => { const e = process.env.BRIDGE_FFMPEG; return e === 'none' ? null : e || tool('ffmpeg') }
const afconvertBin = () => { const e = process.env.BRIDGE_AFCONVERT; return e === 'none' ? null : e || (IS_MAC && fs.existsSync('/usr/bin/afconvert') ? '/usr/bin/afconvert' : null) }

// An Ogg Opus file's length: its last page's position (in 48 kHz samples), less what its start skips.
function oggSeconds(file) {
  let fd = null
  try {
    fd = fs.openSync(file, 'r')
    const size = fs.fstatSync(fd).size
    const head = Buffer.alloc(Math.min(size, 4096))
    fs.readSync(fd, head, 0, head.length, 0)
    const op = head.indexOf('OpusHead')
    const skip = op >= 0 && op + 12 <= head.length ? head.readUInt16LE(op + 10) : 0
    const n = Math.min(size, 140 * 1024) // (a page is 64 KB at most)
    const tail = Buffer.alloc(n)
    fs.readSync(fd, tail, 0, n, size - n)
    for (let at = tail.lastIndexOf('OggS'); at >= 0; at = tail.lastIndexOf('OggS', at - 1)) {
      if (at + 14 > n) continue
      const g = tail.readBigInt64LE(at + 6)
      if (g >= 0n) return Math.max(0, (Number(g) - skip) / 48000)
    }
    return 0
  } catch { return 0 } finally { if (fd != null) try { fs.closeSync(fd) } catch { /* closed */ } }
}
// A WAV's length (Bridge AI's own: 16 kHz mono 16-bit, the sound from byte 44).
const wavSeconds = (file) => { try { return Math.max(0, fs.statSync(file).size - 44) / 2 / RATE } catch { return 0 } }

// The recording's parts: [{ file, name, src, at (seconds into the meeting), seconds }], each side's in
// order. [] when it has none (one brought in with its notes only, a combined meeting).
export function parts(id) {
  const dir = dirOf(id)
  const m = readJSON(path.join(dir, 'meeting.json'))
  if (!m) throw Object.assign(new Error('No such meeting'), { status: 404 })
  let names = []
  try { names = fs.readdirSync(dir).filter((f) => FILES.test(f)) } catch { /* none */ }
  const out = []
  for (const src of ['you', 'them']) {
    const mine = names.map((f) => FILES.exec(f)).filter((x) => x[1] === src).sort((a, b) => Number(a[2] || 1) - Number(b[2] || 1))
    let at = 0
    for (const x of mine) {
      const file = path.join(dir, x[0])
      const seconds = x[3] === 'wav' ? wavSeconds(file) : oggSeconds(file)
      at = m.audioFrom?.[x[0].replace(/\.\w+$/, '')] ?? at
      if (seconds > 0) out.push({ file, name: x[0], src, at, seconds })
      at += seconds
    }
  }
  return out
}

// What it would be made as here: m4a (ffmpeg, or afconvert from a WAV) or wav.
async function kindHere(list) {
  if (await ffmpegBin()) return 'm4a'
  if (list.some((p) => p.name.endsWith('.ogg'))) return null // (recorded with ffmpeg, which has gone since)
  return afconvertBin() ? 'm4a' : 'wav'
}
const keyOf = (list, kind) => JSON.stringify([kind, ...list.map((p) => { try { const s = fs.statSync(p.file); return [p.name, p.at, s.size, s.mtimeMs] } catch { return [p.name] } })])
const cached = (id, kind) => cacheFile('meetsound', `${id}.${kind}`)

// For the page's Share: { seconds, size, exact, type, ext } (size about what it will be until it's
// made, then exact), or null when the meeting has no recording.
export async function info(id) {
  const list = parts(id)
  if (!list.length) return null
  const seconds = Math.max(...list.map((p) => p.at + p.seconds))
  const kind = await kindHere(list)
  if (!kind) return { seconds, size: 0, exact: false, type: 'audio/mp4', ext: 'm4a', why: 'Its recording needs ffmpeg to be read. Install it with Homebrew: brew install ffmpeg' }
  const made = readJSON(`${cached(id, kind)}.json`)
  let size = kind === 'm4a' ? Math.round((seconds * KBPS * 1000) / 8) + 4096 : Math.round(seconds * RATE * 2) + 44
  let exact = false
  if (made?.key === keyOf(list, kind)) { try { size = fs.statSync(cached(id, kind)).size; exact = true } catch { /* made again */ } }
  return { seconds, size, exact, type: kind === 'm4a' ? 'audio/mp4' : 'audio/wav', ext: kind }
}

// A converter, given ms to finish: past that it's stopped (the one started here, by its pid) and
// said, so one that never answers can't hold the meeting's sound for good.
const run = (bin, args, ms) => new Promise((resolve, reject) => {
  const p = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] })
  let err = ''
  let late = false
  const limit = setTimeout(() => { late = true; p.kill('SIGKILL') }, ms)
  p.stderr.on('data', (b) => { err = (err + b).slice(-800) })
  p.on('error', (e) => { clearTimeout(limit); reject(e) })
  p.on('close', (code) => {
    clearTimeout(limit)
    if (late) reject(new Error(`it took longer than ${ms >= 120e3 ? `${Math.round(ms / 60e3)} minutes` : `${Math.round(ms / 1000)} seconds`}, so it was stopped`))
    else if (code === 0) resolve()
    else reject(new Error(err.trim().split('\n').pop() || `exit code ${code}`))
  })
})
const lengthOf = (list) => Math.max(...list.map((p) => p.at + p.seconds))

// ffmpeg: each part delayed to its time, all of them heard together, as AAC.
async function withFfmpeg(ff, list, out, ms) {
  const ins = list.flatMap((p) => ['-i', p.file])
  const delayed = list.map((p, i) => `[${i}:a]aresample=${RATE},aformat=channel_layouts=mono,adelay=${Math.round(p.at * 1000)}[a${i}]`)
  const graph = list.length === 1 ? `${delayed[0]};[a0]anull[out]` : `${delayed.join(';')};${list.map((_, i) => `[a${i}]`).join('')}amix=inputs=${list.length}:duration=longest:dropout_transition=0:normalize=0[out]`
  await run(ff, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...ins, '-filter_complex', graph, '-map', '[out]', '-t', String(Math.ceil(lengthOf(list)) + 1), '-ac', '1', '-ar', String(RATE), '-c:a', 'aac', '-b:a', `${KBPS}k`, '-movflags', '+faststart', '-f', 'mp4', out], ms)
}

// Without ffmpeg: the WAVs mixed here, ten seconds at a time (so a long one never fills memory).
async function mixWavs(list, out) {
  const total = Math.ceil(lengthOf(list) * RATE)
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + total * 2, 4); h.write('WAVE', 8); h.write('fmt ', 12)
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24)
  h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(total * 2, 40)
  const w = await fsp.open(out, 'w')
  const r = await Promise.all(list.map((p) => fsp.open(p.file, 'r')))
  try {
    await w.write(h, 0, 44, 0)
    const STEP = RATE * 10
    for (let s = 0; s < total; s += STEP) {
      const n = Math.min(STEP, total - s)
      const sum = new Int32Array(n)
      for (const [i, p] of list.entries()) {
        const start = Math.round(p.at * RATE)
        const a = Math.max(s, start)
        const b = Math.min(s + n, start + Math.floor(p.seconds * RATE))
        if (b <= a) continue
        const buf = Buffer.alloc((b - a) * 2)
        const { bytesRead } = await r[i].read(buf, 0, buf.length, 44 + (a - start) * 2)
        for (let k = 0; k < bytesRead >> 1; k++) sum[a - s + k] += buf.readInt16LE(k * 2)
      }
      const o = Buffer.alloc(n * 2)
      for (let k = 0; k < n; k++) o.writeInt16LE(Math.max(-32768, Math.min(32767, sum[k])), k * 2)
      await w.write(o, 0, o.length, 44 + s * 2)
    }
  } finally {
    await w.close()
    for (const x of r) await x.close().catch(() => {})
  }
}

// What's made, kept a day, and 2 GB of it at most (the oldest go first): looked at as another is
// made, and by the server a while after it starts and each hour (index.js), so one made and never
// asked for again doesn't stay. need: room wanted for one about to be made.
export async function tidy(dir = cacheFile('meetsound'), need = 0) {
  const all = []
  for (const f of await fsp.readdir(dir).catch(() => [])) {
    const p = path.join(dir, f)
    const s = await fsp.stat(p).catch(() => null)
    if (!s) continue
    if (Date.now() - s.mtimeMs > KEEP_MS) await fsp.rm(p, { force: true }).catch(() => {})
    else if (!/\.part(\.wav)?$/.test(f)) all.push({ p, s }) // (not one being made)
  }
  let held = all.reduce((n, x) => n + x.s.size, 0)
  for (const x of all.sort((a, b) => a.s.mtimeMs - b.s.mtimeMs)) {
    if (held + need <= KEEP_BYTES) break
    await fsp.rm(x.p, { force: true }).catch(() => {})
    held -= x.s.size
  }
}

// A meeting deleted, or merged into another (meetings.js): what was made of its sound goes with it.
export function forget(id) {
  if (!/^[\w-]+$/.test(String(id || ''))) return
  for (const kind of ['m4a', 'wav']) for (const f of [cached(id, kind), `${cached(id, kind)}.json`]) { try { fs.rmSync(f, { force: true }) } catch { /* gone */ } }
}

// The file: { file, type, ext, size }, made now unless it's made already from the recording as it is.
// recording: whether it's still recording (meetings.js), when it isn't made at all.
const making = new Map() // id -> its making
let line = Promise.resolve() // one made at a time
export function file(id, { recording = false } = {}) {
  if (recording) return Promise.reject(Object.assign(new Error('It\'s still recording. Share its sound once it stops.'), { status: 409, code: 'recording' }))
  if (!making.has(id)) {
    making.set(id, (async () => {
      const it = await planOf(id)
      if (it.made) return fileOf(it)
      const turn = line.then(() => make(id))
      line = turn.catch(() => {})
      return turn
    })().finally(() => making.delete(id)))
  }
  return making.get(id)
}
// What it's made from and as, and whether it's made already from the recording as it is.
async function planOf(id) {
  const list = parts(id)
  if (!list.length) throw Object.assign(new Error('This meeting has no recording to share.'), { status: 404, code: 'none' })
  const kind = await kindHere(list)
  if (!kind) throw Object.assign(new Error('Its recording needs ffmpeg to be read. Install it with Homebrew: brew install ffmpeg'), { status: 501, code: 'ffmpeg' })
  const out = cached(id, kind)
  const key = keyOf(list, kind)
  return { list, kind, out, key, made: readJSON(`${out}.json`)?.key === key && fs.existsSync(out) }
}
const fileOf = (it) => ({ file: it.out, type: it.kind === 'm4a' ? 'audio/mp4' : 'audio/wav', ext: it.kind, size: fs.statSync(it.out).size })
async function make(id) {
  const it = await planOf(id) // (again: it waited its turn)
  if (it.made) return fileOf(it)
  const { list, kind, out, key } = it
  const seconds = lengthOf(list)
  const dir = ensureDir(path.dirname(out))
  // Room for it (a WAV of its length at most, the biggest it is on the way) and a gigabyte besides.
  const need = Math.ceil(seconds * RATE * 2) + 44
  await tidy(dir, need)
  const free = await diskroom.free(dir)
  if (free != null && free < need + ROOM) throw Object.assign(new Error(`There isn't room on this computer to make it one file: ${diskroom.size(free)} free. Free some space there, then try again.`), { status: 507, code: 'room' })
  const tmp = `${out}.${process.pid}.part`
  const ms = limitOf(seconds)
  try {
    const ff = await ffmpegBin()
    if (ff) await withFfmpeg(ff, list, tmp, ms)
    else {
      await mixWavs(list, `${tmp}.wav`)
      if (kind === 'm4a') {
        try { await run(afconvertBin(), ['-f', 'm4af', '-d', 'aac', '-b', String(KBPS * 1000), `${tmp}.wav`, tmp], ms) } finally { await fsp.rm(`${tmp}.wav`, { force: true }) }
      } else await fsp.rename(`${tmp}.wav`, tmp)
    }
    await fsp.rename(tmp, out)
  } catch (e) {
    await fsp.rm(tmp, { force: true }).catch(() => {})
    await fsp.rm(`${tmp}.wav`, { force: true }).catch(() => {})
    throw Object.assign(new Error(`The recording couldn't be made one file: ${e.message}`), { status: 500 })
  }
  fs.writeFileSync(`${out}.json`, JSON.stringify({ key }))
  // (Deleted while it was made: nothing of it is kept.)
  if (!fs.existsSync(path.join(dirOf(id), 'meeting.json'))) { forget(id); throw Object.assign(new Error('No such meeting'), { status: 404 }) }
  return fileOf(it)
}
