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

// Plays one, starting no sooner than `from` (the mixer's time): { start, end (its times), done: a
// promise (true once it has all been heard), heard(): how much of it has been, 0 to 1, stop(), pause(), resume() }.
// Paused, it goes quiet at once and keeps its place; going on, it picks up a moment before that, as a
// person does. A browser that won't let the page make sound (no tap yet) is said, not waited for.
const BACK = 0.3 // seconds said again as it goes on
export async function playSound(buffer, { from = 0 } = {}) {
  const c = context()
  clearTimeout(resting)
  if (c.state !== 'running') {
    await Promise.race([c.resume().catch(() => {}), new Promise((r) => { setTimeout(r, 1500) })])
    if (c.state !== 'running') throw new Error('This browser holds sound back until you click or tap the page')
  }
  let s, g, at // what's playing, and the mixer's time its first sample would have been at
  let stopped = null
  let paused = null
  let finish
  let error = null
  let without = 0
  const done = new Promise((resolve) => { finish = (x) => { clearInterval(watch); resolve(x) } })
  const share = (t) => Math.max(0, Math.min(1, (t - at) / buffer.duration))
  const begin = (when, offset) => {
    const mine = c.createBufferSource()
    const gain = c.createGain()
    s = mine
    g = gain
    s.buffer = buffer
    s.connect(g)
    g.connect(out)
    if (offset) { g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(1, when + FADE) }
    s.start(when, offset)
    at = when - offset
    played.push({ buffer, at, until: at + buffer.duration })
    s.onended = () => { gain.disconnect(); if (s === mine && paused == null) finish(stopped == null) }
  }
  const quiet = (t) => {
    g.gain.cancelScheduledValues(t)
    g.gain.setValueAtTime(1, t)
    g.gain.linearRampToValueAtTime(0, t + FADE)
    const p = played.at(-1)
    if (p) p.until = Math.min(p.until, t + FADE)
    try { s.stop(Math.max(t + FADE, at)) } catch { /* it had ended */ }
  }
  // A call, or another app, can take the page's sound in the middle, and nothing says when it's back: it's asked for
  // again, and after three seconds without it this has failed (error).
  const watch = setInterval(() => {
    if (stopped != null) { clearInterval(watch); return }
    if (c.state === 'running' || paused != null) { without = 0; return }
    c.resume().catch(() => {})
    if (++without < 6) return
    error = 'Something else took the sound'
    stopped = c.currentTime
    quiet(stopped)
    finish(false)
  }, 500)
  while (played.length > 8) played.shift()
  const start = Math.max(from, c.currentTime + 0.005)
  begin(start, 0)
  return {
    start, done, seconds: buffer.duration,
    get error() { return error },
    get end() { return at + buffer.duration },
    heard: () => share(stopped ?? paused ?? c.currentTime),
    stop() {
      if (stopped != null) return
      stopped = paused ?? c.currentTime
      if (paused == null) quiet(stopped); else finish(false)
    },
    pause() {
      if (stopped != null || paused != null || c.currentTime >= at + buffer.duration) return
      paused = c.currentTime
      quiet(paused)
    },
    resume() {
      if (stopped != null || paused == null) return
      const place = Math.max(0, paused - at - BACK)
      paused = null
      begin(c.currentTime + 0.005, place)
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
