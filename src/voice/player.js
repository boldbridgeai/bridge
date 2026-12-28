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
// promise (true once it has all been heard), heard(): how much of it has been, 0 to 1, stop() }. A browser that won't
// let the page make sound (no tap yet) is said, not waited for.
export async function playSound(buffer, { from = 0 } = {}) {
  const c = context()
  clearTimeout(resting)
  if (c.state !== 'running') {
    await Promise.race([c.resume().catch(() => {}), new Promise((r) => { setTimeout(r, 1500) })])
    if (c.state !== 'running') throw new Error('This browser holds sound back until you click or tap the page')
  }
  const s = c.createBufferSource()
  const g = c.createGain()
  s.buffer = buffer
  s.connect(g)
  g.connect(out)
  const start = Math.max(from, c.currentTime + 0.005)
  s.start(start)
  const end = start + buffer.duration
  let stopped = null
  const share = (t) => Math.max(0, Math.min(1, (t - start) / buffer.duration))
  const done = new Promise((resolve) => { s.onended = () => { g.disconnect(); resolve(stopped == null) } })
  return {
    start, end, done,
    heard: () => share(stopped ?? c.currentTime),
    stop() {
      if (stopped != null) return
      stopped = c.currentTime
      g.gain.setValueAtTime(1, stopped)
      g.gain.linearRampToValueAtTime(0, stopped + FADE)
      try { s.stop(Math.max(stopped + FADE, start)) } catch { /* it had ended */ }
    },
  }
}
