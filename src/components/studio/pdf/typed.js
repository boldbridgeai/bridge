// A signature or initials typed in a style (shared/signtype.js), set as ink: the same whether it's
// a style's preview on the pad, what the pad keeps, or what your phone typed shown on the pad here.
// Kept as a drawn one is, a PNG of just the ink, three times the size it's set at, so it stays
// sharp on a page; the fonts are the app's own (signfonts.css), loaded before they're drawn (a
// canvas doesn't wait for a font as the page does).
import { TYPE_STYLES } from '../../../../shared/signtype.js'
import './signfonts.css'

export const STYLES = TYPE_STYLES
const fontOf = (id, px) => `${px}px "bridge-sign-${id}"`
// The size a style is set at to keep (CSS pixels, before the three times).
export const KEEP_PX = 48

// Each style's font, loaded once: resolves when it can be drawn, rejects with why (and is tried
// again the next time it's asked for).
const loads = new Map()
export function loadStyle(id) {
  if (!loads.has(id)) {
    const p = (document.fonts?.load ? document.fonts.load(fontOf(id, KEEP_PX)) : Promise.reject(new Error('This browser can\'t load fonts for a canvas')))
      .then((faces) => { if (!faces?.length && !document.fonts.check(fontOf(id, KEEP_PX))) throw new Error('The style\'s font didn\'t load'); return true })
    p.catch(() => loads.delete(id))
    loads.set(id, p)
  }
  return loads.get(id)
}

// The letters a style hasn't got (the browser writes them in a plain font instead), as a string;
// '' when it has them all. Only once its font is loaded. Told by width: a letter the style has is
// as wide with either plain font behind it; one it hasn't takes that font's width.
const LATIN = /^[ -\u00ff\u0131\u0152\u0153\u02bb\u02bc\u02c6\u02da\u02dc\u2000-\u206f\u20ac\u2122\u2212]$/
const known = new Map()
let ruler = null
export function lacks(text, id) {
  ruler ||= document.createElement('canvas').getContext('2d')
  const out = []
  for (const ch of new Set(Array.from(String(text || '')))) {
    if (ch === ' ') continue
    const k = `${id} ${ch}`
    if (!known.has(k)) {
      let ok = LATIN.test(ch)
      if (ok) {
        ruler.font = `40px "bridge-sign-${id}", monospace`
        const a = ruler.measureText(ch).width
        ruler.font = `40px "bridge-sign-${id}", serif`
        ok = Math.abs(a - ruler.measureText(ch).width) < 0.01
      }
      known.set(k, ok)
    }
    if (!known.get(k)) out.push(ch)
  }
  return out.join(' ')
}

// The words set in a style at px, as ink: a canvas of just them with a margin round them, or null
// with nothing to show. Its bounds are the ink's own, found from its pixels: a script's swashes
// reach past the room the font gives its letters.
export function typeset(text, id, ink, px) {
  const s = String(text || '')
  if (!s.trim()) return null
  const c = document.createElement('canvas')
  let ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.font = fontOf(id, px)
  const W = Math.min(16000, Math.ceil(ctx.measureText(s).width + px * 2.4)), H = Math.ceil(px * 2.8)
  c.width = W
  c.height = H
  ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.font = fontOf(id, px)
  ctx.fillStyle = ink
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(s, px * 1.2, px * 1.65)
  const d = ctx.getImageData(0, 0, W, H).data
  let x0 = W, y0 = H, x1 = -1, y1 = -1
  for (let y = 0; y < H; y++) {
    const row = y * W * 4
    for (let x = 0; x < W; x++) {
      if (d[row + x * 4 + 3] > 6) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        y1 = y
      }
    }
  }
  if (x1 < 0) return null
  const pad = Math.ceil(px * 0.08)
  const out = document.createElement('canvas')
  out.width = x1 - x0 + 1 + pad * 2
  out.height = y1 - y0 + 1 + pad * 2
  out.getContext('2d').drawImage(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1, pad, pad, x1 - x0 + 1, y1 - y0 + 1)
  return out
}

// What the pad keeps: { png, width, height }, or null with nothing typed. Three times the size it's
// set at, as a drawn one is, unless that would be too big to keep (a very long name): then smaller.
export function typedToPng(text, id, ink) {
  for (const scale of [3, 2, 1.5]) {
    const c = typeset(text, id, ink, KEEP_PX * scale)
    if (!c) return null
    const png = c.toDataURL('image/png')
    if (png.length * 0.75 < 1.4 * 1024 * 1024 || scale === 1.5) return { png, width: c.width, height: c.height }
  }
  return null
}

// A set of words drawn into a canvas of W by H (its own pixels), as large as fits inside a margin
// (a share of the smaller side), centred, its shape kept, and never larger than it was set.
export function drawInto(ctx, set, W, H, margin = 0.12) {
  const m = Math.min(W, H) * margin
  const k = Math.min(1, (W - m * 2) / set.width, (H - m * 2) / set.height)
  if (!(k > 0)) return
  const w = set.width * k, h = set.height * k
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(set, (W - w) / 2, (H - h) / 2, w, h)
}
