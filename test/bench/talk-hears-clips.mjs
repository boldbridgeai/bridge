// What's said in talk-hears.mjs (talk-hears.json), and its files: one for each stretch between two pauses, 16 kHz, so
// that the pauses are as long as they say.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export const RATE = 16000
export const D = JSON.parse(fs.readFileSync(new URL('./talk-hears.json', import.meta.url), 'utf8'))
export const fileOf = (dir, voice, speed, text) => path.join(dir, `${crypto.createHash('sha1').update(`${voice}|${speed || 1}|${text}`).digest('hex').slice(0, 16)}.wav`)
export const stretches = [...D.clips.flatMap((c) => c.said.filter((x) => typeof x === 'string').map((text) => ({ voice: c.voice, speed: c.speed || 1, text }))), { voice: D.behind.voice, speed: 1, text: D.behind.text }]

const pcmOf = (dir, c, text) => { const b = fs.readFileSync(fileOf(dir, c.voice, c.speed, text)); return new Int16Array(b.buffer.slice(b.byteOffset + 44, b.byteOffset + b.length)) }
// (The same sound each time.)
const random = (seed) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
// A room: a fan's hum and rumble under a hiss, about as loud as `loud` (0 to 1).
function room(n, loud, rnd) {
  const x = new Float32Array(n)
  let low = 0
  for (let i = 0; i < n; i++) { low += ((rnd() * 2 - 1) - low) * 0.06; x[i] = low * 3.2 + (rnd() * 2 - 1) * 0.5 + Math.sin(2 * Math.PI * 118 * i / RATE) * 0.35 }
  const rms = Math.sqrt(x.reduce((a, v) => a + v * v, 0) / n)
  return x.map((v) => v / rms * loud)
}
// A clip's sound, and its words with about when each is said. soft: how loud its first stretch is, beside the rest;
// noise: the room's; behind: someone else talking all along, that loud beside them.
export function clip(dir, c) {
  const rnd = random(c.said.join('').length * 7919 + 17)
  const list = []
  const words = []
  let n = Math.round(0.4 * RATE)
  c.said.forEach((x, i) => {
    if (typeof x === 'number') { n += Math.round(x / 1000 * RATE); return }
    const p = pcmOf(dir, c, x)
    list.push([n, p, !i && c.soft ? c.soft : 1])
    let k = 0
    for (const w of x.split(' ')) { words.push({ w, from: (n + k / x.length * p.length) / RATE, to: (n + Math.min(x.length, k + w.length) / x.length * p.length) / RATE }); k += w.length + 1 }
    n += p.length
  })
  const end = n / RATE
  n += Math.round(0.4 * RATE)
  const out = room(n, c.noise || 0.0008, rnd)
  for (const [at, p, loud] of list) for (let i = 0; i < p.length; i++) out[at + i] += p[i] / 32768 * loud
  if (c.behind) { const p = pcmOf(dir, D.behind, D.behind.text); for (let i = 0; i < n; i++) out[i] += (p[i] || 0) / 32768 * c.behind }
  return { ...c, words, end, text: words.map((w) => w.w).join(' '), pcm: Int16Array.from(out, (v) => Math.max(-1, Math.min(1, v)) * 32767) }
}
