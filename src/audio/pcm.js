// Sound from the mic as 16 kHz mono 16-bit PCM, made in the page by a small audio worklet: what the
// speech engines on the computer take as it is, so nothing needs converting there (no ffmpeg).
// Meetings (meetings/recorder.js) send it to the server a second at a time; dictation and voice
// notes (dictation/controller.js) keep it until you stop and send it once, as a WAV file (and, for
// live words, send it as it comes too).
//
// The audio context runs at 16 kHz where the browser can (it resamples); where it can't (Firefox
// won't join a mic to a context at another rate), it runs at the mic's own rate and the worklet
// brings it down to 16 kHz itself.

import { t } from '../i18n/index.js'

export const RATE = 16000

// Posts { pcm } about once a second (an ArrayBuffer of Int16 samples), { level } (the loudest since
// the last, 0 to 1) about ten times a second, and { flushed } after a 'flush' has sent what it had
// (a { flush: name } is answered { flushed: name }).
// (pcm-worklet.js: a built file of its own, as the page's script policy wants.)
const WORKLET_URL = new URL('./pcm-worklet.js', import.meta.url)

export async function addWorklet(ctx) {
  await ctx.audioWorklet.addModule(WORKLET_URL.href)
}

// In the desktop app on a Mac, macOS is asked first (desktop/main.js): its own question the first
// time, rather than the mic turned down with no question. Elsewhere, nothing to ask.
export const askMic = () => window.bridgeApp?.askMedia?.('microphone').catch(() => null) ?? Promise.resolve(null)

// Why the mic was turned down, when the desktop app can help: { mic: true, stale } for MicFix
// (Composer.jsx), stale when macOS says Bridge AI is allowed and blocks it all the same (an answer
// from a version signed differently). null in a browser or off a Mac: the browser's own setting.
export async function micRefused(e) {
  if (e?.name !== 'NotAllowedError' || !window.bridgeApp?.mediaAccess) return null
  const s = await window.bridgeApp.mediaAccess('microphone').catch(() => null)
  return s == null ? null : { mic: true, stale: s === 'granted' }
}
// What to say when the mic was turned down and there's nothing to fix here.
export const micBlocked = () => (window.bridgeApp ? t('The microphone is blocked. Allow it for Bridge AI, then try again.') : t('The microphone is blocked. Allow it for this page in your browser\'s site settings.'))

// The mic for dictation: one voice, close to it, with the browser's echo and noise handling.
export const microphone = async () => {
  await askMic()
  return navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
}

const FLUSH_MS = 5000

// Records a stream until stop() (the samples, an Int16Array) or cancel(). onLevel(0..1) for a meter.
// onPcm(samples): each piece as it comes, every `every` ms (live words: dictation/controller.js).
// sounding: settles once the sound starts coming, which can be a while after this returns (the
// audio device starting up on a busy computer, a Bluetooth headset switching over to its mic), and
// keeps coming: two of the worklet's levels (each after about 96 ms of sound) 50 to 200 ms apart.
// Not on its first piece: a device starting up can hand over a moment of sound and then little for
// a second or more (CI's macOS WebKit did), and a hold timed from that moment had a fraction of
// what was said ("Too short to hear"). What comes before it settles is recorded all the same.
export async function startPcm(stream, { onLevel, onPcm, every = 0 } = {}) {
  let ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: RATE })
  let input
  try {
    input = ctx.createMediaStreamSource(stream)
  } catch {
    ctx.close().catch(() => {})
    ctx = new (window.AudioContext || window.webkitAudioContext)()
    input = ctx.createMediaStreamSource(stream)
  }
  await addWorklet(ctx)
  const node = new AudioWorkletNode(ctx, 'bridge-pcm', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' })
  const chunks = []
  let next = null // who has it from here on (handTo)
  let flushed = null
  let heard
  const sounding = new Promise((resolve) => { heard = resolve })
  let levelAt = null
  node.port.onmessage = (e) => {
    if (e.data.level != null) {
      const now = performance.now()
      if (levelAt != null && now - levelAt >= 50 && now - levelAt <= 200) heard()
      levelAt = now
      onLevel?.(e.data.level)
    }
    else if (e.data.pcm) { const c = new Int16Array(e.data.pcm); if (next) { next(c); return } chunks.push(c); onPcm?.(c) }
    else if (e.data.flushed) flushed?.(e.data.flushed)
  }
  input.connect(node)
  if (ctx.state !== 'running') ctx.resume().catch(() => {})
  const started = performance.now()
  const tick = every ? setInterval(() => node.port.postMessage('flush'), every) : null
  let done = false
  const end = () => {
    if (done) return
    done = true
    clearInterval(tick)
    try { input.disconnect() } catch { /* gone */ }
    stream.getTracks().forEach((t) => t.stop())
    ctx.close().catch(() => {})
  }
  return {
    sounding,
    track: stream.getAudioTracks()[0] || null,
    // Listened to on and on by another (Talk's conversation, voice/converse.js): what's been heard so far, then
    // each piece as it comes, `samples` at a time. Nothing is kept here from then on; cancel() still ends it.
    handTo(fn, samples) {
      onLevel = null
      clearInterval(tick)
      for (const c of chunks.splice(0)) fn(c)
      next = fn
      node.port.postMessage({ every: samples })
      node.port.postMessage('flush')
    },
    get seconds() { return (performance.now() - started) / 1000 },
    async stop() {
      if (done) return new Int16Array(0)
      // What the worklet still holds (up to a second), then everything in order: once it answers
      // this flush, not live words' last one, which can come just after. It answers at once,
      // suspended or not, but a busy page takes the answer late, and WebKit runs a timer that's due
      // ahead of an answer that's waiting: a short wait lost the end of what was said, or all of a
      // short one ("Too short to hear"). So the wait is only for a worklet that's gone.
      clearInterval(tick)
      await new Promise((resolve) => { flushed = (f) => { if (f === 'stop') resolve() }; node.port.postMessage({ flush: 'stop' }); setTimeout(resolve, FLUSH_MS) })
      end()
      const out = new Int16Array(chunks.reduce((n, c) => n + c.length, 0))
      let o = 0
      for (const c of chunks) { out.set(c, o); o += c.length }
      return out
    },
    cancel: end,
  }
}

// The samples as a WAV file: 16-bit PCM, mono, at `rate`.
export function wav(samples, rate = RATE) {
  const b = new ArrayBuffer(44 + samples.length * 2)
  const v = new DataView(b)
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE')
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  str(36, 'data'); v.setUint32(40, samples.length * 2, true)
  new Int16Array(b, 44).set(samples)
  return new Blob([b], { type: 'audio/wav' })
}
