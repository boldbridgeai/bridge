// Whether an open model fits this computer, how much it can read at a time here, and how fast it
// should be, all worked out before anything is downloaded. Pure: tests ask it about any computer.
//
// Fit. A model needs its file, what it keeps of what it reads (gguf.js cacheBytes: from the file's
// own numbers) and a little to work in. The computer needs some for itself: macOS or Windows, Bridge
// AI, a browser, a meeting's speech model. So:
//   good   it fits beside everything else.
//   tight  it runs, with little left for other apps: said wherever it's offered or started.
//   no     it would push the computer into using its disk as memory (swapping), and make everything
//          on it crawl: not offered, with the memory it runs well with.
// On Apple Silicon the graphics part may use about two thirds of the memory (three quarters from 48
// GB), which is what llama.cpp's device list says; a graphics card has memory of its own, and what
// doesn't fit there runs on the processor.
//
// Speed. Each word reads the whole model from memory (or the part of it at work, for one made of
// experts), so it goes by how fast the chip's memory is. That's measured, not worked out: how fast
// llama.cpp writes with one 3.83 GB model (a 7B at Q4_0) on each chip, as its users report it:
//   Apple Silicon: github.com/ggml-org/llama.cpp/discussions/4167
//   Graphics cards on Windows and Linux (Vulkan): github.com/ggml-org/llama.cpp/discussions/10879
// scaled to this model's size. On an M4 with 24 GB it says 49, 27 and 49 tokens a second for three
// models measured there at 46 to 50, 27 and 53 to 56 (bridge-utils research, 1 November), and 29 for
// GPT-OSS 20B, measured at 24 to 32. It's an estimate and shown as one, a round range; once the model has written something here, the speed it
// had takes its place (llm.js noteSpeed).
import { cacheBytes } from './gguf.js'

const GB = 1e9
// ---------- Memory ----------
// What the computer keeps for itself (memGB as the OS counts it, in decimal GB): for a good fit, and
// the least it can do with.
const itself = (T) => Math.min(12, Math.max(4, 0.3 * T))
const atLeast = (T) => Math.min(8, Math.max(3.5, 0.2 * T))
// Beside its file and what it reads: llama.cpp's own working memory.
const working = (bytes) => 0.5 + 0.015 * (bytes / GB)
// The memory to have free as one starts, in GB: a tenth more than worked out. (GPT-OSS 20B took 14.9
// GB where this says 13.6, on an M4 with 24 GB, 24 December; small ones took a little less than it says.)
export const roomToStart = (need) => Math.round(need * 11) / 10
// The most Apple Silicon's graphics may use, where llama.cpp hasn't said.
const appleMost = (T) => (T <= 39 ? 2 / 3 : 3 / 4) * T

// The whole file's size, in bytes.
export const bytesOf = (mod) => mod.bytes || (mod.files || []).reduce((n, f) => n + (f.bytes || 0), 0) || (mod.mb || 0) * 1e6
// What it keeps of what it reads: the file's own numbers, else about what one its size has.
export const cacheOf = (mod) => mod.cache || { per: Math.round(75_000 * Math.cbrt(Math.max(0.5, bytesOf(mod) / 0.6e9))), slide: 0, window: 0 }
// The memory it takes, in GB, reading ctx tokens at a time.
export const needGB = (mod, ctx) => bytesOf(mod) / GB + cacheBytes(cacheOf(mod), ctx) / GB + working(bytesOf(mod))

// What kind of graphics llama.cpp has here: 'apple' (the computer's memory, up to a limit), 'card'
// (memory of its own), 'shared' (part of the processor, on the computer's memory), or null for none
// it can use. (Not an Intel Mac's: Metal there gives wrong answers.)
export function gpuKind(m, gpu) {
  if (!gpu || (m.platform === 'darwin' && m.arch === 'x64')) return null
  if (m.platform === 'darwin') return 'apple'
  if (/\bGB10\b/i.test(gpu)) return 'shared'
  return /NVIDIA|GeForce|Quadro|Tesla|\b[RG]TX\b|Radeon.{0,8}\b(RX|PRO|VII)\b|\bRX ?\d{3,4}|Instinct|Arc.{0,8}\b[AB]\d{3}\b/i.test(gpu) ? 'card' : 'shared'
}
// Room for a model here, in GB: { good, tight, card } (card: how much of the graphics card's own
// memory it may use, when there's one and its size is known).
export function roomFor(m, { gpu = null, gpuMB = null } = {}) {
  const T = m.memGB || 0
  const kind = gpuKind(m, gpu)
  const good = T - itself(T)
  const tight = T - atLeast(T)
  if (kind === 'apple') {
    const said = gpuMB ? (gpuMB * 1048576) / GB : 0
    const most = said && said < T * 0.95 ? said : appleMost(T)
    // (A good fit leaves room for your other apps, however much of the memory macOS lets graphics have:
    // on an M4 with 24 GB, macOS 27 says 18.2 GiB, which is most of it.)
    return { good: Math.min(good, Math.min(most, appleMost(T)) * 0.9), tight: Math.min(tight, most), card: null }
  }
  return { good, tight, card: kind === 'card' && gpuMB ? ((gpuMB * 1048576) / GB) * 0.92 : null }
}
// The memory it may use, in MB, to keep what it read of other conversations, so going back to one
// doesn't mean reading it all again (llama-server's --cache-ram, which takes up to 8 GB unless it's
// told): half of what this computer has to spare beside the model, and of what's free now, 4 GB at most.
export function spareMB(m, need, free = null) {
  const T = m.memGB || 0
  const left = Math.min(T - itself(T) - need, free == null ? Infinity : free - roomToStart(need))
  return Math.max(0, Math.min(4096, Math.floor((left / 2) * 4) * 256))
}
// How it is with ctx tokens at a time: 'good', 'tight' or 'no'.
function levelAt(mod, ctx, m, o, room) {
  const need = needGB(mod, ctx)
  if (room.card != null) {
    if (need <= room.card) return (m.memGB || 0) >= 6 ? 'good' : 'tight'
    // Part on the card, the rest in the computer's memory and on its processor. (That it's slower for
    // it is the speed's to say.)
    const rest = need - room.card
    return rest <= room.good ? 'good' : rest <= room.tight ? 'tight' : 'no'
  }
  return need <= room.good ? 'good' : need <= room.tight ? 'tight' : 'no'
}

// How much a model reads at a time here at most, before its memory is looked at: 32K tokens with 16
// GB of memory or more, 16K under it, and never more than it can.
export const mostContext = (memGB, mod = null) => Math.min(mod?.context || 32768, memGB >= 16 ? 32768 : 16384)
// How a model fits this computer: { level, ctx, need }: ctx, the most it reads at a time that still
// fits well (or, for a tight one, without taking much more). o.ctx: with this many tokens and no
// fewer (a coding agent's, say).
export function fitOf(mod, m, o = {}) {
  const room = roomFor(m, o)
  const most = o.ctx ? Math.min(o.ctx, mod.context || o.ctx) : mostContext(m.memGB, mod)
  const steps = o.ctx ? [most] : [most, 16384, 8192].filter((x, i, all) => x <= most && all.indexOf(x) === i)
  const at = steps.map((ctx) => ({ ctx, need: needGB(mod, ctx), level: levelAt(mod, ctx, m, o, room) }))
  const good = at.find((x) => x.level === 'good')
  if (good) return good
  const least = at.at(-1)
  if (least.level === 'no') return least
  return at.find((x) => x.level === 'tight' && x.need <= least.need + 0.75) || least
}
// Memory as people know it: 17.2 GB as the OS counts it is a "16 GB" computer, and so is one that
// gives a little of it to its graphics; 14 is 14.
const GIB = 1.073741824
const SIZES = [2, 4, 6, 8, 12, 16, 18, 24, 32, 36, 48, 64, 96, 128, 192, 256, 512]
export const sizeGB = (memGB) => { const g = (memGB || 0) / GIB; return SIZES.find((x) => Math.abs(g - x) / x <= 0.07) || Math.max(1, Math.round(g)) }
// The memory a computer needs to run it well, in the sizes they come in (as Apple Silicon has it);
// null when none is enough.
export const SOLD = [8, 16, 24, 32, 48, 64, 96, 128, 192, 256, 512]
export const memoryFor = (mod) => SOLD.find((g) => fitOf(mod, { platform: 'darwin', arch: 'arm64', memGB: g * GIB }, { gpu: 'Apple' }).level === 'good') || null
// What a computer of this one's kind needs for it: { least, well }, the memory it runs with at all
// (tight) and well, in the sizes they come in, or null when none is enough. By the same sums that say
// how it fits here, and with this computer's own size held to what's true of it, so the two can't
// disagree: least is this computer's memory or less exactly when it runs here. Kind: Apple Silicon,
// a graphics card (this one: what fits in its own memory needs little of the computer's), or neither;
// a Mac without graphics it can use is told of Apple Silicon. smallest: the model a computer has to
// have room for to run any (llm.js).
export function needsFor(mod, m, o = {}, smallest = null) {
  const kind = gpuKind(m, o.gpu)
  const apple = kind === 'apple' || (m.platform === 'darwin' && (mod.gpu || m.arch === 'arm64'))
  const own = sizeGB(m.memGB)
  const level = (c, g) => (smallest && fitOf(smallest, c, { ...g, ctx: undefined }).level === 'no' ? 'no' : fitOf(mod, c, g).level)
  const at = (g) => (g === own && !(apple && kind !== 'apple') ? level(m, o)
    : apple ? level({ platform: 'darwin', arch: 'arm64', memGB: g * GIB }, { ctx: o.ctx, gpu: 'Apple' }) : level({ ...m, memGB: g * GIB }, o))
  const first = (ok) => {
    const here = ok(at(own))
    return SOLD.filter((g) => (here ? g < own : g > own)).find((g) => ok(at(g))) || (here ? own : null)
  }
  return { least: first((l) => l !== 'no'), well: first((l) => l === 'good') }
}
// The graphics card that holds all of it, in GB, in the sizes they come in; null when none does.
const CARD = [4, 6, 8, 12, 16, 24, 32, 48, 96]
export const cardFor = (mod) => CARD.find((g) => allOnCard(mod, { platform: 'win32', arch: 'x64', memGB: 64 }, { gpu: 'NVIDIA', gpuMB: g * 1024 })) || null
// The largest file that runs well here, in GB, for "Runs models up to about 14 GB well": on a
// processor alone, one small enough to keep up.
export function largestGB(m, o = {}) {
  const room = roomFor(m, o)
  const gb = ((room.card ?? room.good) - 0.5) / 1.075
  const most = gpuKind(m, o.gpu) ? gb : Math.min(3.5, gb)
  return most < 1 ? 0 : most >= 10 ? Math.round(most) : Math.floor(most * 2) / 2
}

// ---------- Speed ----------
// Tokens a second with the 3.83 GB model. The lowest reported for a chip sold with more or fewer
// graphics cores (its name doesn't say which this is).
const TRIED = 3.83
const APPLE = {
  M1: [14.2, 35.5, 54.6, 74.9], M2: [21.9, 37.9, 61, 88.6], M3: [21.3, 30.7, 56.6, 88.4], M4: [24.1, 49.6, 70, null],
  M5: [31.9, 66.3, 100, 179], M6: [35.7, null, null, null],
}
const CARDS = [
  ['RTX 5090', 264], ['RTX 5080', 185], ['RTX 5070 Ti', 136], ['RTX 5060 Ti', 94], ['RTX 4090', 188], ['RTX 4080', 129], ['RTX 4080 SUPER', 147], ['RTX 4070 Ti SUPER', 129],
  ['RTX 4070 Ti', 111], ['RTX 4070 SUPER', 109], ['RTX 4070', 92], ['RTX 4060', 60], ['RTX 4050', 42], ['RTX 3090', 164], ['RTX 3080', 139], ['RTX 3070', 79], ['RTX 3060 Ti', 87],
  ['RTX 3060', 76], ['RTX 2080 Ti', 98], ['RTX 2070', 65], ['GTX 1080 Ti', 68], ['GTX 1070', 41], ['GTX 1050', 21],
  ['RX 9070 XT', 139], ['RX 9070', 120], ['RX 9060 XT', 71], ['RX 7900 XTX', 183], ['RX 7900 XT', 134], ['RX 7900 GRE', 116], ['RX 7800 XT', 121], ['RX 7600 XT', 53], ['RX 7600', 53],
  ['RX 6900 XT', 108], ['RX 6800', 100], ['RX 6700 XT', 84], ['RX 6600', 51], ['RX 5700 XT', 71], ['RX 580', 39], ['B580', 70], ['B570', 50], ['A770', 53], ['A750', 43],
  ['AI Max', 52], ['8060S', 52], ['890M', 22], ['880M', 22],
].sort((a, b) => b[0].length - a[0].length)
// How fast this graphics part is with it, or null when nobody has said (the page says the speed
// shows after its first answer).
export function chipSpeed(gpu) {
  const name = String(gpu || '').replace(/\((R|TM|C)\)/gi, '').replace(/\s+/g, ' ')
  const a = /\bApple (M(\d+))(?: (Pro|Max|Ultra))?\b/i.exec(name)
  if (a) {
    const i = a[3] ? ['pro', 'max', 'ultra'].indexOf(a[3].toLowerCase()) + 1 : 0
    // (One newer than these, or not reported yet: the newest of its kind before it, or less.)
    for (let g = Number(a[2]); g > 0; g--) if (APPLE[`M${g}`]?.[i]) return APPLE[`M${g}`][i]
    return null
  }
  const card = CARDS.find(([n]) => new RegExp(`\\b${n.replace(/ /g, ' ?')}\\b`, 'i').test(name))
  if (!card) return null
  // A laptop's is the same name with less behind it.
  return /laptop|mobile|max-q/i.test(name) && !/^RTX (4060|4050)$/.test(card[0]) ? card[1] * 0.65 : card[1]
}
// The part of the file at work for each token: all of it, less what a model looks up rather than
// works through (Gemma's small ones), or the few experts it uses at a time and what they share. (A
// mixture of experts (mix) has a quarter more at work than its active parameters say: GPT-OSS 20B
// wrote 24 to 32 tokens a second on an M4, 24 December.)
export function activeGB(mod) {
  const gb = bytesOf(mod) / GB
  if (mod.active && mod.billions) return gb * Math.min(1, (mod.active / mod.billions) * (mod.mix ? 1.25 : 1))
  if (mod.experts?.all && mod.experts.used) return gb * Math.min(1, 0.1 + 0.9 * (mod.experts.used / mod.experts.all))
  return gb
}
// GB a second a processor gets through: a laptop's to a fast desktop's.
const PROCESSOR = [18, 42]
const FIXED = 0.005 // seconds a token takes whatever the model's size
const seconds = (gb, tried) => { const all = 1 / tried; const fixed = Math.min(FIXED, all * 0.35); return fixed + (gb * (all - fixed)) / TRIED }
// Tokens a second it should write here, as { low, high }, or null when there's nothing to go by.
// o.need: the memory it takes, for one that doesn't all fit on the graphics card.
export function speedRange(mod, m, o = {}) {
  const gb = activeGB(mod)
  if (!gb) return null
  const kind = gpuKind(m, o.gpu)
  const tried = kind ? chipSpeed(o.gpu) : null
  // On a processor, or graphics that share its memory and nobody has measured: that memory's speed.
  if (!kind || (kind === 'shared' && !tried)) return { low: 1 / (FIXED + gb / PROCESSOR[0]), high: 1 / (FIXED + gb / PROCESSOR[1]) }
  if (!tried) return null
  let t = seconds(gb, tried)
  const room = roomFor(m, o)
  const need = o.need || needGB(mod, mostContext(m.memGB, mod))
  if (room.card != null && need > room.card) {
    const on = room.card / need
    t = seconds(gb * on, tried) + (gb * (1 - on)) / ((PROCESSOR[0] + PROCESSOR[1]) / 2)
  }
  // (Reported by people measuring; in use it's a little less.)
  const here = 0.85 / t
  return { low: here * 0.8, high: here * 1.2 }
}
function tokensPerSecond(mod, m, o) { const r = speedRange(mod, m, o); return r ? (r.low + r.high) / 2 : null }
export { tokensPerSecond }

// Words, for people: a word is about a token and a third. Round numbers: 3 to 5, 30 to 45.
const WORDS = 0.75
const round = (n) => (n < 1 ? 1 : n < 10 ? Math.round(n) : n < 100 ? Math.round(n / 5) * 5 : Math.round(n / 10) * 10)
export function inWords(range) {
  if (!range) return null
  const low = round(range.low * WORDS)
  return { low, high: Math.max(low, round(range.high * WORDS)) }
}
export const wordsOf = (tokens) => round(tokens * WORDS)
// Words a second under which one is said to be slow: slower than people read.
export const PACE = 5
export const isSlow = (words) => !!words && words.high < PACE
// Whether all of it goes in the graphics card's own memory, leaving the computer's alone.
export const allOnCard = (mod, m, o) => { const { card } = roomFor(m, o); return card != null && needGB(mod, Math.min(16384, mod.context || 16384)) <= card }
// Pages it reads at a time (500 words each), leaving room to answer: 32K tokens are about 40.
export const pagesOf = (ctx) => { const p = ((ctx - 4096) * WORDS) / 500; return p >= 15 ? Math.round(p / 10) * 10 : Math.max(1, Math.round(p / 2) * 2) }
