// What the computer's voice sounds like on this device: each sentence's sound played by the browser's
// own mixer (Web Audio), at an exact time, so the pause between two is the one meant (speak.js) with no
// click or gap of the player's own, and stopping fades out in a few hundredths of a second instead of
// cutting mid-wave. It's the page's own sound, so the microphone's echo cancellation takes it out.
const FADE = 0.03 // seconds, as it's stopped

let ctx = null
let out = null
let resting = null
const Ctx = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null
function context() {
  if (!Ctx) return null
  if (!ctx) { ctx = new Ctx({ latencyHint: 'interactive' }); out = ctx.createGain(); out.connect(ctx.destination) }
  return ctx
}
const session = (type) => { try { if (navigator.audioSession) navigator.audioSession.type = type } catch { /* this Safari decides by itself */ } }

// As you press Talk: a phone (iOS above all) lets a page make sound only from a tap, and lets what a
// tap started go on long after. There, the sound also plays with the ringer switched off, as a call's does.
export function unlockSound() {
  const c = context()
  if (!c) return
  clearTimeout(resting)
  session('play-and-record')
  if (c.state !== 'running') c.resume().catch(() => {})
  const s = c.createBufferSource()
  s.buffer = c.createBuffer(1, 1, 22050)
  s.connect(out)
  s.start()
}
// The conversation over: the sound card let go of, a little later (a report may still be said).
export function restSound(after = 20_000) {
  clearTimeout(resting)
  resting = setTimeout(() => { session('auto'); if (ctx?.state === 'running') ctx.suspend().catch(() => {}) }, after)
}

// A WAV of 16-bit sound (server/voice.js wavOf) as the mixer has it: read here rather than by the
// browser, which would take its time and pad some.
export function soundOf(wav) {
  const c = context()
  if (!c) throw new Error('This browser can\'t play sound')
  const v = new DataView(wav)
  const tag = (at) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3))
  if (wav.byteLength < 44 || tag(0) !== 'RIFF') throw new Error('The voice\'s sound came broken')
  let rate = 22050
  let channels = 1
  let at = 12
  while (at + 8 <= wav.byteLength) {
    const size = v.getUint32(at + 4, true)
    if (tag(at) === 'fmt ') { channels = v.getUint16(at + 10, true); rate = v.getUint32(at + 12, true) }
    if (tag(at) === 'data') {
      // (A program that writes as it goes, as eSpeak NG does, leaves the size open: what's there.)
      const n = Math.floor(Math.min(size, wav.byteLength - at - 8) / 2 / channels)
      if (!n) break
      const b = c.createBuffer(1, n, rate)
      const x = b.getChannelData(0)
      for (let i = 0; i < n; i++) x[i] = v.getInt16(at + 8 + i * 2 * channels, true) / 32768
      return b
    }
    at += 8 + size + (size % 2)
  }
  throw new Error('The voice made no sound')
}

// ---------- A sound that's still being made ----------
// What the natural voice sends as it makes it (speak.js, exchange.js): its pieces put one right after another, to the
// sample, as the mixer has them. Brought to the mixer's own rate here, across the joins (a browser does each
// piece by itself, and roughly: a tick at every join, and a duller voice). push(bytes): 16-bit sound; end(): that's
// all of it; fail(error): there's no more, and why. expect: about how long it'll be, seconds. skip: samples of it
// heard before (it was cut short, and is made again): left out.
const WIDE = 16 // samples of it on each side that make one of the mixer's
export function growing(rate, { expect = 0, skip = 0 } = {}) {
  const c = context()
  if (!c) throw new Error('This browser can\'t play sound')
  const to = c.sampleRate
  const turn = steps(rate, to)
  const waits = new Set()
  const it = { parts: [], seconds: 0, expect, before: skip / rate, had: 0, over: false, error: null, hears: (fn) => { waits.add(fn); return () => waits.delete(fn) } }
  const tell = () => { for (const fn of [...waits]) fn() }
  let left = skip
  let frames = 0
  const add = (x) => {
    if (!x.length) return
    const b = c.createBuffer(1, x.length, to)
    b.getChannelData(0).set(x)
    it.parts.push({ buffer: b, at: frames / to })
    frames += x.length
    it.seconds = frames / to
  }
  it.push = (bytes) => {
    if (it.over) return
    const v = new DataView(bytes)
    const n = bytes.byteLength >> 1
    it.had += n
    const drop = Math.min(left, n)
    left -= drop
    const x = new Float32Array(n - drop)
    for (let i = 0; i < x.length; i++) x[i] = v.getInt16((i + drop) * 2, true) / 32768
    add(turn(x))
    tell()
  }
  it.end = () => { if (it.over) return; add(turn(new Float32Array(0), true)); it.over = true; tell() }
  it.fail = (e) => { if (it.over) return; it.over = true; it.error = e; tell() }
  // There from this many seconds of it on (or all there is of it).
  it.enough = (secs) => new Promise((r) => { const see = () => { if (!it.over && (!it.seconds || it.seconds < secs)) return; off(); r(it) }; const off = it.hears(see); see() })
  return it
}
// From one rate to another, a piece at a time, as if it were whole: (samples, last) → the ones that can be told so
// far. Each is weighed out of those around it (a windowed sinc), never drawn as a line between two.
export function steps(from, to) {
  if (from === to) return (x) => x
  const gcd = (a, b) => (b ? gcd(b, a % b) : a)
  const g = gcd(from, to)
  const p = from / g
  const q = to / g
  const cut = Math.min(1, to / from)
  const half = Math.ceil(WIDE / cut)
  const tables = new Map() // how far between two samples -> the weights of those around it
  const weights = (phase) => {
    let w = tables.get(phase)
    if (w) return w
    w = new Float32Array(2 * half)
    let sum = 0
    for (let k = 0; k < w.length; k++) {
      const d = k - half + 1 - phase / q
      const y = Math.PI * d * cut
      w[k] = (Math.abs(y) < 1e-9 ? 1 : Math.sin(y) / y) * (Math.abs(d) >= half ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * d / half))
      sum += w[k]
    }
    for (let k = 0; k < w.length; k++) w[k] /= sum
    tables.set(phase, w)
    return w
  }
  let kept = new Float32Array(half) // (nothing, before the first)
  let base = -half // which sample of it kept[0] is
  let n = 0 // of what's given out
  return (x, last = false) => {
    const all = new Float32Array(kept.length + x.length + (last ? half + 1 : 0))
    all.set(kept)
    all.set(x, kept.length)
    const end = base + all.length
    const most = last ? Math.ceil((end - half - 1) * q / p) : Math.max(n, Math.ceil((end - half) * q / p))
    const out = new Float32Array(Math.max(0, most - n))
    for (let i = 0; i < out.length; i++, n++) {
      const at = Math.floor(n * p / q)
      const w = weights((n * p) % q)
      const o = at - half + 1 - base
      let v = 0
      for (let k = 0; k < w.length; k++) v += w[k] * all[o + k]
      out[i] = v
    }
    const need = Math.floor(n * p / q) - half + 1
    kept = all.slice(Math.max(0, need - base))
    base = Math.max(base, need)
    return out
  }
}

// Plays one, starting no sooner than `from` (the mixer's time): { start, end (its times), done: a
// promise (true once it has all been heard), seconds, heard(): how much of it has been, 0 to 1, stop(), pause(), resume() }.
// One still being made is played as it comes. Should it not come in time, it goes quiet, and on once there's enough
// of it again. Paused, it goes quiet at once and keeps its place; going on, it picks up a moment before that, as a
// person does. A browser that won't let the page make sound (no tap yet) is said, not waited for.
const BACK = 0.3 // seconds said again as it goes on
const DRY = 0.012 // the fade where it stops short of its end
const AGAIN = 0.5 // seconds of it there before it goes on after that
const whole = (buffer) => ({ parts: [{ buffer, at: 0 }], seconds: buffer.duration, expect: 0, before: 0, over: true, error: null, hears: () => () => {} })
export async function playSound(sound, { from = 0 } = {}) {
  const c = context()
  clearTimeout(resting)
  if (c.state !== 'running') {
    await Promise.race([c.resume().catch(() => {}), new Promise((r) => { setTimeout(r, 1500) })])
    if (c.state !== 'running') throw new Error('This browser holds sound back until you click or tap the page')
  }
  const x = sound.parts ? sound : whole(sound)
  // (On one of the mixer's own samples, so its pieces join.)
  const grid = (t) => (sound.parts ? Math.ceil(t * c.sampleRate) / c.sampleRate : t)
  let at = 0 // the mixer's time its first sample would have been at
  let g = null
  let live = [] // the pieces laid out to play: { s, mark }
  let next = 0 // the first that isn't
  let place = 0 // where in it this began
  let dry = null // when what's laid out ends, with more to come
  let stopped = null
  let paused = null
  let finish
  const done = new Promise((resolve) => { finish = resolve })
  const all = () => (x.over && !x.error ? x.seconds : Math.max(x.seconds, x.expect - x.before))
  const share = (t) => Math.max(0, Math.min(1, (x.before + Math.max(0, Math.min(t - at, x.seconds))) / ((x.before + all()) || 1)))
  const wet = (now) => { if (dry == null) return; g.gain.cancelScheduledValues(dry - DRY - 0.001); g.gain.setValueAtTime(1, Math.max(now, dry - DRY)); dry = null }
  const over = () => { if (paused != null || !x.over || next < x.parts.length || live.length) return; off(); g.disconnect(); finish(stopped == null) }
  function lay() {
    if (stopped != null || paused != null) return
    const now = c.currentTime
    for (; next < x.parts.length; next++) {
      const p = x.parts[next]
      const skip = Math.max(0, place - p.at)
      if (skip >= p.buffer.duration) continue
      if (dry != null && dry < now + DRY + 0.01) {
        if (!x.over && x.seconds - p.at < AGAIN) return
        const t = grid(Math.max(now, dry) + 0.02)
        at = t - p.at - skip
        g.gain.setValueAtTime(0, t)
        g.gain.linearRampToValueAtTime(1, t + DRY)
        dry = null
      } else wet(now)
      const s = c.createBufferSource()
      s.buffer = p.buffer
      s.connect(g)
      const when = at + p.at + skip
      s.start(sound.parts ? when + 1e-7 : when, skip)
      const mark = { buffer: p.buffer, at: at + p.at, until: at + p.at + p.buffer.duration }
      played.push(mark)
      playedTo?.(tellOf(mark))
      const one = { s, mark }
      live.push(one)
      s.onended = () => { live = live.filter((y) => y !== one); over() }
    }
    if (x.over && !x.error) wet(now)
    else if (dry == null) {
      dry = at + x.seconds
      if (live.length && dry > now + DRY) { g.gain.setValueAtTime(1, dry - DRY); g.gain.linearRampToValueAtTime(0, dry) }
    }
    over()
  }
  const begin = (when, offset) => {
    g = c.createGain()
    g.connect(out)
    if (offset) { g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(1, when + FADE) }
    at = grid(when - offset)
    place = offset
    next = 0
    dry = null
    lay()
  }
  const quiet = (t) => {
    g.gain.cancelScheduledValues(t)
    g.gain.setValueAtTime(1, t)
    g.gain.linearRampToValueAtTime(0, t + FADE)
    const mine = g
    setTimeout(() => mine.disconnect(), (FADE + 0.1) * 1000)
    for (const { s, mark } of live) { mark.until = Math.min(mark.until, t + FADE); s.onended = null; try { s.stop(t + FADE) } catch { /* it had ended */ } }
    live = []
    playedTo?.(null)
  }
  while (played.length && played[0].until < c.currentTime - 2) played.shift()
  const start = Math.max(from, c.currentTime + 0.005)
  const off = x.hears(lay)
  begin(start, 0)
  return {
    start, done,
    get seconds() { return all() },
    get end() { return at + x.seconds },
    heard: () => share(stopped ?? paused ?? c.currentTime),
    stop() {
      if (stopped != null) return
      stopped = paused ?? c.currentTime
      if (paused == null) quiet(stopped)
      off()
      finish(false)
    },
    pause() {
      if (stopped != null || paused != null || (x.over && c.currentTime >= at + x.seconds)) return
      paused = Math.min(c.currentTime, at + x.seconds)
      quiet(c.currentTime)
    },
    resume() {
      if (stopped != null || paused == null) return
      const p = Math.max(0, paused - at - BACK)
      paused = null
      begin(c.currentTime + 0.005, p)
    },
  }
}

// A short clip that comes with the app (a voice's sample), as the mixer has it.
export async function clipOf(url) {
  const res = await fetch(url)
  if (!res.ok) throw new Error('The sample didn\'t load')
  const c = context()
  if (!c) throw new Error('This browser can\'t play sound')
  const b = await res.arrayBuffer()
  // (With both, for a WebKit whose own promise comes only with later versions.)
  return new Promise((resolve, reject) => { c.decodeAudioData(b, resolve, () => reject(new Error('The sample couldn\'t be played here')))?.catch?.(() => {}) })
}

// How loud what was just played was (the loudest 20 ms of the last `back` seconds, as it reached the
// speaker): what the microphone may still hear of it (ears.js).
const played = [] // { buffer, at, until }, on the mixer's clock
const loud = new WeakMap() // a sound -> its level, 20 ms at a time
function levels(b) {
  let l = loud.get(b)
  if (l) return l
  const x = b.getChannelData(0)
  const n = Math.round(b.sampleRate * 0.02)
  l = new Float32Array(Math.ceil(x.length / n))
  for (let i = 0; i < l.length; i++) { let e = 0; const to = Math.min(x.length, (i + 1) * n); for (let j = i * n; j < to; j++) e += x[j] * x[j]; l[i] = Math.sqrt(e / n) }
  loud.set(b, l)
  return l
}
export function justPlayed(back = 0.4) {
  if (!ctx || ctx.state !== 'running') return 0
  const now = ctx.currentTime - (ctx.outputLatency || 0)
  let most = 0
  for (const p of played) {
    const a = Math.max(p.at, now - back)
    const b = Math.min(p.until, now)
    if (b <= a) continue
    const l = levels(p.buffer)
    for (let i = Math.max(0, Math.floor((a - p.at) / 0.02)); i <= (b - p.at) / 0.02 && i < l.length; i++) if (l[i] > most) most = l[i]
  }
  return most
}
// How long after it's played the sound is heard, seconds (a wireless speaker's can be a quarter of one).
export const lag = () => ctx?.outputLatency || 0
// How loud it is right now, for the card's moving bars.
export const playingNow = () => justPlayed(0.06)
// And told to the card over other apps (levels.js): each piece as it's laid out to play, null as it's cut off. from: its
// first moment, on the clock both windows have; loud: 20 ms each. comingUp(): those playing now or still to.
let playedTo = null
export const onPlayed = (f) => { playedTo = f }
const tellOf = (p) => ({ from: Date.now() + (p.at - ctx.currentTime + lag()) * 1000, loud: [...levels(p.buffer).slice(0, Math.max(0, Math.ceil((p.until - p.at) / 0.02 - 0.01)))].map((v) => Math.round(v * 1000) / 1000) })
export const comingUp = () => (ctx ? played.filter((p) => p.until > ctx.currentTime - lag()).map(tellOf) : [])
