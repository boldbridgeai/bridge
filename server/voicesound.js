// The sound of one sentence made ready to play (tts-worker.js): the engine's own silence taken off both
// ends (Supertonic leaves a quarter to half a second before a sentence and up to 0.6 s after it, never
// the same twice), so the pause between two sentences is the one the page means; each as loud as the
// next (they come up to 7 dB apart, a single word loudest); and its ends faded, so nothing clicks. No
// engine here, so any of them can be put through it: whole (ready), or as it's made (flowing).
const FRAME = 0.01 // seconds measured at a time
const BEFORE = 0.03 // kept before the first sound, and after the last (a word's end dies away)
const AFTER = 0.09
const FADE = 0.006
export const LOUD = 0.11 // how loud speech is made (RMS of what's spoken, about -19 dB)
const MOST = 4 // and the most it's turned up

// A peak over 0.8 is rounded off rather than cut.
const round = (v) => { const a = Math.abs(v); return a > 0.8 ? Math.sign(v) * (0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18)) : v }
const rmsOf = (x, from, to) => { let e = 0; for (let j = from; j < to; j++) e += x[j] * x[j]; return Math.sqrt(e / Math.max(1, to - from)) }

const levels = (x, rate) => {
  const n = Math.max(1, Math.round(rate * FRAME))
  const out = []
  for (let i = 0; i < x.length; i += n) out.push(rmsOf(x, i, Math.min(x.length, i + n)))
  return { n, out }
}

// samples: Float32Array (-1 to 1) → the same kind, trimmed, levelled and faded. All quiet: as it came.
export function ready(samples, rate) {
  const { n, out } = levels(samples, rate)
  const top = out.reduce((m, v) => Math.max(m, v), 0)
  if (top < 0.001) return samples
  const floor = Math.max(0.0015, top * 0.02)
  const first = out.findIndex((v) => v > floor)
  let last = out.length - 1
  while (last > first && out[last] <= floor) last--
  const from = Math.max(0, first * n - Math.round(BEFORE * rate))
  const to = Math.min(samples.length, (last + 1) * n + Math.round(AFTER * rate))
  const loud = out.filter((v) => v > top * 0.1)
  const rms = Math.sqrt(loud.reduce((s, v) => s + v * v, 0) / loud.length)
  const gain = Math.min(MOST, LOUD / rms)
  const x = new Float32Array(to - from)
  const fade = Math.max(1, Math.round(FADE * rate))
  for (let i = 0; i < x.length; i++) {
    x[i] = round(samples[from + i] * gain) * Math.min(1, i / fade, (x.length - 1 - i) / fade)
  }
  return x
}

// The same for a voice that gives its sound as it's made (Phonon), a piece at a time and none of it waited for but
// the quiet: what may be the end of the sentence is kept till there's more of it, or there isn't. How loud it is is
// known only as it goes: it begins from how loud this voice was before (was) and moves to what this sentence is, too
// slowly to be heard doing it.
//   push(samples) and end() → what's ready to play; level(): how loud it was, for the next one's `was`.
const QUIET = 0.002 // under it, nothing's being said (Phonon's own quiet is 0)
const SPOKEN = 0.015 // over it, it counts towards how loud the voice is
const TYPICAL = 0.1
const PRIOR = 40 // frames of this sentence that weigh as much as what the voice was before
const STEP = 1.004 // the most its level moves in a frame (about 3.5 dB a second)
export function flowing(rate, { was = TYPICAL } = {}) {
  const n = Math.round(rate * FRAME)
  const fade = Math.max(1, Math.round(FADE * rate))
  const before = Math.round(BEFORE / FRAME)
  const after = Math.round(AFTER / FRAME)
  let rest = new Float32Array(0) // less than a frame, as it came
  let kept = [] // frames not given out yet: the quiet before it begins, or what may be its end
  let begun = false
  let first = true // the next frame given out is the first
  let gain = null
  let sum = 0
  let count = 0
  const want = () => Math.min(MOST, LOUD / Math.sqrt((was * was * PRIOR + sum) / (PRIOR + count)))
  const give = (frames, last = false) => {
    const out = new Float32Array(frames.reduce((k, f) => k + f.length, 0))
    let at = 0
    for (const f of frames) {
      const to = want()
      gain = gain == null ? to : Math.max(gain / STEP, Math.min(gain * STEP, to))
      for (let i = 0; i < f.length; i++) out[at + i] = round(f[i] * gain)
      at += f.length
    }
    if (first && out.length) { first = false; for (let i = 0; i < fade && i < out.length; i++) out[i] *= i / fade }
    if (last) for (let i = 0; i < fade && i < out.length; i++) out[out.length - 1 - i] *= i / fade
    return out
  }
  return {
    push(x) {
      const all = new Float32Array(rest.length + x.length)
      all.set(rest)
      all.set(x, rest.length)
      const out = []
      let i = 0
      for (; i + n <= all.length; i += n) {
        const f = all.slice(i, i + n)
        const loud = rmsOf(f, 0, n)
        if (loud > SPOKEN) { sum += loud * loud; count++ }
        kept.push(f)
        if (loud <= QUIET) { if (!begun) while (kept.length > before) kept.shift(); continue }
        begun = true
        // (All but the newest, which is faded if it turns out to be the last.)
        out.push(...kept.splice(0, kept.length - 1))
      }
      rest = all.slice(i)
      return give(out)
    },
    end() {
      if (!begun) return new Float32Array(0)
      // (Of what's kept, the first is the last that was heard: a word's end dies away after it.)
      return give([...kept, rest].filter((f) => f.length).slice(0, 1 + after), true)
    },
    level: () => (count ? Math.sqrt((was * was * PRIOR + sum) / (PRIOR + count)) : was),
  }
}
