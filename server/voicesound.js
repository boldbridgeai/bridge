// The sound of one sentence made ready to play (tts-worker.js): the engine's own silence taken off both
// ends (Supertonic leaves a quarter to half a second before a sentence and up to 0.6 s after it, never
// the same twice), so the pause between two sentences is the one the page means; each as loud as the
// next (they come up to 7 dB apart, a single word loudest); and its ends faded, so nothing clicks. No
// engine here, so any of them can be put through it.
const FRAME = 0.01 // seconds measured at a time
const BEFORE = 0.03 // kept before the first sound, and after the last (a word's end dies away)
const AFTER = 0.09
const FADE = 0.006
export const LOUD = 0.11 // how loud speech is made (RMS of what's spoken, about -19 dB)
const MOST = 4 // and the most it's turned up

const levels = (x, rate) => {
  const n = Math.max(1, Math.round(rate * FRAME))
  const out = []
  for (let i = 0; i < x.length; i += n) {
    let e = 0
    const to = Math.min(x.length, i + n)
    for (let j = i; j < to; j++) e += x[j] * x[j]
    out.push(Math.sqrt(e / (to - i)))
  }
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
    let v = samples[from + i] * gain
    // (A peak over 0.8 is rounded off rather than cut.)
    const a = Math.abs(v)
    if (a > 0.8) v = Math.sign(v) * (0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18))
    x[i] = v * Math.min(1, i / fade, (x.length - 1 - i) / fade)
  }
  return x
}
