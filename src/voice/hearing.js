// Someone talking, in the microphone's sound (16 kHz samples, a few hundredths of a second at a time): when
// they start, when they've gone quiet, and what they said between, for a conversation (converse.js). No browser
// here, and no clock but the sound's own, so it's the same on a busy page (tests: talk-converse.mjs).
//
// Started: a voice, not just a sound. It has a pitch (70 to 400 Hz) with the mouth's higher tones over it, for
// most of a sixth of a second, over the room's own noise. A cough, a click, a key or a chair has no pitch, and
// much of "mm-hm", said with the mouth shut, no higher tones; what gets past that is told by its words.
// Gone quiet: nothing near as loud as they were.
export const RATE = 16000
const HOP = 256 // 16 ms
const WIN = 512 // 32 ms
const NEED = 6 // frames of a voice...
const OF = 10 // ...in the last these many
const SHORT = 4 // or this many of a sound that goes on (LONG of the last OF loud): "stop" is mostly not its vowel
const LONG = 8
const FLOOR = 0.004
const OVER = 3 // times the room's noise
const PITCH = 0.5 // how alike a frame is to itself one period later
const OPEN = 0.12 // the share of it over about 700 Hz
const FALL = 0.06 // of the loudest they've been: under that is quiet
const BEFORE = Math.round(0.5 * RATE) // kept from before they started: its first sound is quieter than a voice
// Said softly at first, or under what the speaker is playing, the first words aren't yet the voice that starts it: so
// the start is looked for back from there, as long as there's something near enough to a voice's loudness.
const BACK = 3 * RATE // at most
const GAP = 0.4 * RATE // the longest quiet between two of those words
const NEAR = 1.8 // times the room's noise
const NEAR_FLOOR = 0.002
const NEAR_GATE = 0.65 // of what a voice has to be over to start it, while the speaker plays
const NEAR_VOICE = 0.15 // of how loud they are as it starts: quieter is someone else, or a television

const K = 1 - Math.exp(-2 * Math.PI * 700 / RATE)
// A frame's pitch (0 to 1) and how open it is.
function voiceOf(x, energy) {
  const n = x.length >> 2
  const y = new Float32Array(n)
  for (let i = 0; i < n; i++) y[i] = (x[4 * i] + x[4 * i + 1] + x[4 * i + 2] + x[4 * i + 3]) / 4
  let pitch = 0
  for (let lag = 10; lag <= 57; lag++) {
    let a = 0
    let b = 0
    let c = 0
    for (let i = 0; i + lag < n; i++) { a += y[i] * y[i + lag]; b += y[i] * y[i]; c += y[i + lag] * y[i + lag] }
    const r = a / Math.sqrt(b * c + 1e-12)
    if (r > pitch) pitch = r
  }
  let l1 = 0
  let l2 = 0
  let hi = 0
  for (const v of x) { l1 += K * (v - l1); const h = v - l1; l2 += K * (h - l2); const g = h - l2; hi += g * g }
  return { pitch, open: Math.sqrt(hi / (energy + 1e-12)) }
}

// push(samples, { gate }): what's just been heard, a Float32Array (-1 to 1); gate: quieter than this isn't
// them (what the speaker is playing, as far as the microphone may still hear it). → { level, started, talking,
// quiet }: level: how loud (0 to 1); started: true once, as they start; quiet: milliseconds since the last of
// their words, while talking.
// so far(): what they've said since their first word (or since cut), with a moment from before it, as samples;
// cut(at): the start of it moved up to there (a time of at()); at(): the sound's own time, in samples.
// stirs(): nobody's talking yet, but the last moment had some of a voice in it: it may be the first of a word.
// voiced(): how long they've had a voice since they started, ms; loudness(): how loud they've been, on the whole.
// over(all): done with: nobody's talking till the next start. all: it was what they said, so none of its sound is part
// of the next.
export function makeHearing() {
  let tail = new Float32Array(0)
  let noise = 0.002
  let hits = []
  let n = 0 // samples taken in
  let kept = [] // [{ at, x }]: since the start, or the last BACK and BEFORE of them
  let past = [] // the frames before the start: { at (its end), rms, near (its loudness may be a word's) }
  let since = 0 // nothing before this is the start of what comes
  let turn = null // { from, last, peak, voiced, sum }
  const frame = (x, gate) => {
    let e = 0
    for (const v of x) e += v * v
    const rms = Math.sqrt(e / x.length)
    // (The room's own level: down at once, up slowly.)
    noise = rms < noise ? noise * 0.7 + rms * 0.3 : Math.min(noise * 1.01, 0.05)
    const near = rms > Math.max(NEAR_FLOOR, noise * NEAR, gate * NEAR_GATE)
    if (rms < Math.max(FLOOR, noise * OVER, gate)) return { rms, near, loud: false, voice: false }
    const v = voiceOf(x, e)
    return { rms, near, loud: true, voice: v.pitch > PITCH && v.open > OPEN }
  }
  // Where what they say began, as a voice is heard at `end`.
  const began = (end) => {
    const least = Math.max(...hits.map((h) => h.rms)) * NEAR_VOICE
    let first = end - WIN - HOP * OF
    for (let i = past.length - 1; i >= 0 && past[i].at >= first - GAP; i--) if (past[i].near && past[i].rms > least) first = Math.min(first, past[i].at - WIN)
    return Math.max(0, since, first - BEFORE)
  }
  return {
    push(x, { gate = 0 } = {}) {
      kept.push({ at: n, x: x.slice() })
      const from = n - tail.length
      const all = new Float32Array(tail.length + x.length)
      all.set(tail)
      all.set(x, tail.length)
      n += x.length
      let i = 0
      let level = 0
      let started = false
      for (; i + WIN <= all.length; i += HOP) {
        const f = frame(all.subarray(i, i + WIN), gate)
        const end = from + i + WIN
        if (f.rms > level) level = f.rms
        hits.push(f)
        if (hits.length > OF) hits.shift()
        if (!turn) { past.push({ at: end, rms: f.rms, near: f.near }); if (past.length > BACK / HOP) past.shift() }
        const voices = hits.filter((h) => h.voice).length
        if (!turn && (voices >= NEED || (voices >= SHORT && hits.filter((h) => h.loud).length >= LONG))) {
          started = true
          turn = { from: began(end), start: end, last: end, peak: 0, voiced: voices, sum: 0, count: 0 }
          past = []
        } else if (turn && f.voice) turn.voiced++
        if (turn) {
          if (f.voice) { turn.peak = Math.max(turn.peak * 0.999, f.rms); turn.sum += f.rms; turn.count++ }
          if (f.loud && f.rms > turn.peak * FALL) turn.last = end
        }
      }
      tail = all.slice(i)
      if (!turn) while (kept.length && n - kept[0].at > BACK + BEFORE + HOP * OF + WIN) kept.shift()
      return { level, started, talking: !!turn, quiet: turn ? Math.max(0, (n - turn.last) / RATE * 1000) : 0 }
    },
    at: () => n,
    last: () => turn?.last ?? n,
    stirs: () => !turn && hits.filter((h) => h.voice).length > 1,
    voiced: () => (turn ? turn.voiced * HOP / RATE * 1000 : 0),
    loudness: () => (turn?.count ? turn.sum / turn.count : 0),
    soFar() {
      const from = turn?.from ?? n
      const out = new Float32Array(Math.max(0, n - from))
      for (const k of kept) { const a = Math.max(0, from - k.at); if (a < k.x.length) out.set(k.x.subarray(a), Math.max(0, k.at + a - from)) }
      return out
    },
    cut(at) { if (turn) { turn.from = Math.max(turn.from, Math.min(at, n)); while (kept.length && kept[0].at + kept[0].x.length <= turn.from) kept.shift() } },
    over(all = false) { since = all || !turn ? n : turn.last; turn = null; hits = []; past = [] },
    reset() { since = n; turn = null; hits = []; past = []; kept = []; tail = new Float32Array(0) },
  }
}

// As 16-bit samples, for the computer (pcm.js wav).
export const toPcm = (x) => { const out = new Int16Array(x.length); for (let i = 0; i < x.length; i++) { const v = Math.max(-1, Math.min(1, x[i])); out[i] = v < 0 ? v * 0x8000 : v * 0x7fff } return out }
export const fromPcm = (x) => { const out = new Float32Array(x.length); for (let i = 0; i < x.length; i++) out[i] = x[i] / 0x8000; return out }
