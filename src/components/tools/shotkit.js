// Screenshot Studio's workings with no screen of their own (ScreenshotStudio.jsx draws them; the
// tests run them as they are): a scrolling page's pictures joined into one, the size a framed
// picture comes out at, what's under Blur and Redact taken out for good, and a PNG with nothing in
// it but the picture.

// ---------- A scrolling page, joined ----------
// Each row of a picture as one number: its brightness, pixel by pixel in 32 steps, hashed. The left
// 2% and right 6% are left out, where a scroll bar comes and goes; a step is wide enough that the
// same text drawn again mostly lands in the same one.
export function rowSigs(data, w, h) {
  const x0 = Math.floor(w * 0.02)
  const x1 = Math.max(x0 + 1, Math.floor(w * 0.94))
  const out = new Uint32Array(h)
  for (let y = 0; y < h; y++) {
    let k = 2166136261
    for (let x = x0, i = (y * w + x0) * 4; x < x1; x++, i += 4) k = Math.imul(k ^ ((data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 11), 16777619)
    out[y] = k >>> 0
  }
  return out
}

// How far what's between lo and hi moved from prev to cur, in rows (up, as when you scroll down: more
// than 0; down: less). Each row is looked at with the few below it (a bar or a button is rows all
// alike; with what's under it, each is its own), and each that's unlike the rest of prev (there at
// most twice: not blank space) votes for where it is in cur now. The move with the most votes, for
// the rows prev and cur share at it, if at least half of them and six say so; else null (it went too
// far for the pictures to overlap, or it's something else). expect: the move asked for, which wins a
// tie.
export function moved(prev, cur, lo, hi, expect = 0) {
  const K = Math.max(1, Math.min(8, Math.floor((hi - lo) / 4)))
  const n = hi - lo - K + 1
  if (n < 2) return null
  const keys = (s) => {
    const out = new Uint32Array(n)
    for (let i = 0; i < n; i++) { let k = 2166136261; for (let j = 0; j < K; j++) k = Math.imul(k ^ s[lo + i + j], 16777619); out[i] = k >>> 0 }
    return out
  }
  const P = keys(prev)
  const C = keys(cur)
  const seen = new Map()
  for (const k of P) seen.set(k, (seen.get(k) || 0) + 1)
  const odd = (k) => { const c = seen.get(k) || 0; return c > 0 && c <= 2 }
  const where = new Map()
  for (let i = 0; i < n; i++) if (odd(C[i])) { const l = where.get(C[i]); if (l) l.push(i); else where.set(C[i], [i]) }
  // (How many of prev's rows before i are worth a vote: what a move is scored against.)
  const pre = new Int32Array(n + 1)
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + (odd(P[i]) ? 1 : 0)
  const votes = new Map()
  for (let i = 0; i < n; i++) {
    if (!odd(P[i])) continue
    for (const at of where.get(P[i]) || []) { const d = i - at; if (d) votes.set(d, (votes.get(d) || 0) + 1) }
  }
  let best = null
  for (const [d, v] of votes) {
    const of = d > 0 ? pre[n] - pre[d] : pre[n + d] // prev's rows still in cur at that move
    const score = of ? v / of : 0
    if (v < 6 || score < 0.5) continue
    if (!best || score > best.score + 1e-9 || (Math.abs(score - best.score) <= 1e-9 && (expect ? Math.abs(d - expect) < Math.abs(best.d - expect) : v > best.v))) best = { d, v, score }
  }
  return best ? best.d : null
}

// The pictures of one window as it scrolls, joined: add(rowSigs of each, in turn) says which rows of
// which picture to keep (strips: { frame, from, to }, frame counting from 0), in order, as soon as
// that's known; end() the last of them; need() the pictures it may still ask for (the rest can go).
// The rows at the top and the bottom that stay put as it scrolls (a header, a footer) are kept
// once: the header from the first picture, the footer from the last. A picture the same as the one
// before adds nothing (still); one that doesn't overlap the one before is kept whole, its moving part
// after the last (lost: something may be missing between them). One scrolled back up is passed over
// (back) until it's past where it was. It stops at most rows tall (full). Each answer: { n, strips,
// still, back, lost, moved, height, full }; height counts the footer to come.
export function makeStitcher({ w, h, most = 20000 }) {
  let prev = null // the rows of the picture the next is compared with,
  let prevN = -1 // and which picture that is
  let last = -1 // the latest picture taken in (the footer's)
  let n = -1
  let T = null // the header's rows (from the first move on)
  let B = null // the footer's
  let kept = 0 // rows kept so far, the footer aside
  let full = false
  let lost = 0
  const height = () => (T == null ? h : kept + B)
  const say = (more = {}) => ({ n, strips: [], still: false, back: false, lost: false, moved: 0, height: height(), full, ...more })
  function add(sig, { expect = 0 } = {}) {
    n++
    if (!sig || sig.length !== h) return say({ error: 'size' })
    if (full) return say()
    if (!prev) { prev = sig; prevN = n; last = n; return say() }
    const lo0 = T ?? 0
    const hi0 = h - (B ?? 0)
    let same = true
    for (let y = lo0; y < hi0 && same; y++) same = sig[y] === prev[y]
    if (same) { last = n; return say({ still: true }) }
    const strips = []
    if (T == null) {
      // Its first move: the rows at the top and bottom that didn't change are its header and footer.
      let top = 0
      while (top < h && sig[top] === prev[top]) top++
      let bot = 0
      while (bot < h - top && sig[h - 1 - bot] === prev[h - 1 - bot]) bot++
      // (Scrolled back up first: nothing's known yet.)
      const back = moved(prev, sig, top, h - bot, expect)
      if (back != null && back < 0) { last = n; return say({ still: true, back: true }) }
      T = top
      B = bot
      kept = h - B
      strips.push({ frame: prevN, from: 0, to: h - B })
    }
    const lo = T
    const hi = h - B
    const d = moved(prev, sig, lo, hi, expect)
    if (d != null && d < 0) { last = n; return say({ strips, still: true, back: true }) }
    const from = d ? hi - d : lo
    if (!d) lost++
    let to = hi
    if (kept + (to - from) + B > most) { to = Math.max(from, from + (most - B - kept)); full = true }
    if (to > from) { strips.push({ frame: n, from, to }); kept += to - from }
    prev = sig
    prevN = n
    last = n
    return say({ strips, lost: !d, moved: d || hi - lo })
  }
  // The rest: the footer from the latest picture (or, if it never moved, the first picture whole).
  function end() {
    if (last < 0) return { strips: [], height: 0, lost }
    if (T == null) return { strips: [{ frame: prevN, from: 0, to: h }], height: h, lost }
    return { strips: B > 0 ? [{ frame: last, from: h - B, to: h }] : [], height: kept + B, lost }
  }
  const need = () => [...new Set(T == null ? [prevN, last] : [last])].filter((x) => x >= 0)
  return { add, end, need, get header() { return T }, get footer() { return B }, get full() { return full } }
}

// ---------- Framing it ----------
// A framed picture's size and where the picture goes in it, at its own pixels: pad, the space around
// it (percent of its longer side); ratio, 'auto' (the picture and that space) or a shape the whole
// is made ('16:9', '4:5'), the smallest of that shape with the picture and its space inside;
// radius, its corners' (percent of its shorter side). Whole pixels, the picture's own kept 1:1.
export const RATIOS = { auto: null, '16:9': [16, 9], '4:5': [4, 5] }
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || 0))
export function frameLayout(w, h, { pad = 0, ratio = 'auto', radius = 0 } = {}) {
  const p = Math.round((clamp(pad, 0, 25) / 100) * Math.max(w, h))
  const cw = w + 2 * p
  const ch = h + 2 * p
  let W = cw
  let H = ch
  const r = RATIOS[ratio]
  if (r) { const k = Math.ceil(Math.max(cw / r[0], ch / r[1]) - 1e-9); W = r[0] * k; H = r[1] * k }
  return { W, H, x: Math.floor((W - w) / 2), y: Math.floor((H - h) / 2), w, h, pad: p, radius: Math.round((clamp(radius, 0, 20) / 100) * Math.min(w, h)) }
}
// The most a picture this browser draws may be: a side, and all of it (iPhones' Safari stops at about
// 16.7 million pixels). The scale that brings W x H within them (1 when it is).
export function fitScale(W, H, { side = 16384, area = 100_000_000 } = {}) {
  return Math.min(1, side / W, side / H, Math.sqrt(area / (W * H)))
}

// ---------- What's under Blur and Redact, gone ----------
// A rectangle as whole pixels of a W x H picture, outward (a pixel partly in it is in it), within it.
export function snapRect(r, W, H) {
  const x0 = Math.max(0, Math.floor(Math.min(r.x, r.x + r.w)))
  const y0 = Math.max(0, Math.floor(Math.min(r.y, r.y + r.h)))
  const x1 = Math.min(W, Math.ceil(Math.max(r.x, r.x + r.w)))
  const y1 = Math.min(H, Math.ceil(Math.max(r.y, r.y + r.h)))
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) }
}
// A number from 0 to 1 for a pixel, the same each time for the same place (never from what's there).
const noise = (x, y, s) => { let k = Math.imul(x + 0x9e37, 0x85ebca6b) ^ Math.imul(y + 0x7f4a, 0xc2b2ae35) ^ s; k = Math.imul(k ^ (k >>> 15), 0x2c1b3c6d); k ^= k >>> 12; return ((k >>> 0) % 1009) / 1008 }
// Blur, worked out from what's around it, never from what's under it: the colour of the pixels just
// outside each side, blended across, with a little grain. data: W x H RGBA, whose rect has been
// covered already (cover), so nothing hidden is left to read, whatever's beside it.
export function blurFill(data, W, H, rect) {
  const r = snapRect(rect, W, H)
  if (!r.w || !r.h) return
  const side = (x0, y0, x1, y1) => {
    const a = [0, 0, 0]
    let n = 0
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) { const i = (y * W + x) * 4; a[0] += data[i]; a[1] += data[i + 1]; a[2] += data[i + 2]; n++ }
    return n ? a.map((v) => v / n) : null
  }
  const E = 3
  const sides = [side(r.x, r.y - E, r.x + r.w, r.y), side(r.x, r.y + r.h, r.x + r.w, r.y + r.h + E), side(r.x - E, r.y, r.x, r.y + r.h), side(r.x + r.w, r.y, r.x + r.w + E, r.y + r.h)]
  const have = sides.filter(Boolean)
  const mean = have.length ? [0, 1, 2].map((c) => have.reduce((s, v) => s + v[c], 0) / have.length) : [128, 128, 128]
  const [top, bottom, left, right] = sides.map((v) => v || mean)
  const seed = Math.imul(r.x + 1, 73856093) ^ Math.imul(r.y + 1, 19349663) ^ Math.imul(r.w, 83492791) ^ r.h
  for (let y = 0; y < r.h; y++) {
    const v = (y + 0.5) / r.h
    for (let x = 0; x < r.w; x++) {
      const u = (x + 0.5) / r.w
      const g = (noise(r.x + x, r.y + y, seed) - 0.5) * 14
      const i = ((r.y + y) * W + r.x + x) * 4
      for (let c = 0; c < 3; c++) data[i + c] = Math.max(0, Math.min(255, Math.round(((top[c] * (1 - v) + bottom[c] * v) + (left[c] * (1 - u) + right[c] * u)) / 2 + g)))
      data[i + 3] = 255
    }
  }
}
// The first step for every Blur and Redact: what's under each covered over (Redact's colour, or a
// grey Blur then works on), before any Blur looks around it.
export function cover(data, W, H, rect, rgb = [128, 128, 128]) {
  const r = snapRect(rect, W, H)
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) { const i = (y * W + x) * 4; data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2]; data[i + 3] = 255 }
}

// ---------- A PNG with only the picture in it ----------
// Its chunks: [{ type, start, end }] (end past its CRC), and what comes after its end (bytes).
export function pngChunks(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (b.length < 8 || SIG.some((v, i) => b[i] !== v)) return null
  const list = []
  let i = 8
  while (i + 12 <= b.length) {
    const len = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0
    const type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7])
    const end = i + 12 + len
    if (end > b.length) break
    list.push({ type, start: i, end })
    i = end
    if (type === 'IEND') break
  }
  return { chunks: list, after: b.length - i }
}
// What a picture needs and nothing else: its size and kind, its colours and its pixels. No text, no
// time, no camera or place (eXIf), no pixels per inch, no profile naming a display, and nothing past
// its end.
const KEEP = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'cHRM'])
export function cleanPng(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const p = pngChunks(b)
  if (!p) return null
  const parts = [b.subarray(0, 8), ...p.chunks.filter((c) => KEEP.has(c.type)).map((c) => b.subarray(c.start, c.end))]
  const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0))
  let at = 0
  for (const x of parts) { out.set(x, at); at += x.length }
  return out
}
// A PNG's size, from its header: { w, h } or null.
export function pngSize(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const p = pngChunks(b)
  const ih = p?.chunks[0]?.type === 'IHDR' ? p.chunks[0].start + 8 : -1
  if (ih < 0) return null
  const u32 = (i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0
  return { w: u32(ih), h: u32(ih + 4) }
}

// ---------- Marks ----------
// How thick a mark is drawn on a W x H picture: thicker on a big one (a Retina screen's twice).
export const unitFor = (W, H) => Math.max(2, Math.round(Math.min(W, H) / 220))
// The numbered steps, in the order they were put down: 1, 2, 3… (again, once one is taken away).
export const numbered = (items) => { let k = 0; return items.map((x) => (x.type === 'step' ? { ...x, n: ++k } : x)) }
// A file's name for a picture taken at d, as the Mac names its own: "Screenshot 2026-12-06 at 14.05.33.png".
export function shotName(d = new Date(), base = 'Screenshot') {
  const z = (v) => String(v).padStart(2, '0')
  return `${base} ${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} at ${z(d.getHours())}.${z(d.getMinutes())}.${z(d.getSeconds())}.png`
}
