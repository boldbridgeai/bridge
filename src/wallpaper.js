import { hexOf, mixed } from './colors.js'
import { t, tx } from './i18n/index.js'

// A wallpaper behind the window's frame (Settings › You › Appearance): one of a few of Bridge AI's
// own, the Mac's desktop picture (in the app on a Mac), or a picture of yours. What's kept is a small
// copy, blurred once as it's picked, so the frame over it reads like frosted glass while nothing is
// blurred or drawn again as the window sits there (no backdrop-filter, no animation). Its lightest
// and darkest colors go with it, for the frame's tint over it to keep text readable (colors.js
// frameLook). Kept in this browser (or the app), never sent anywhere; your own picture is never kept
// as it was, only that blurred copy.

export const WALL_KEY = 'cc-wallpaper' // the one shown, when it isn't your picture: { kind, url, light, dark, avg, src }
export const PICTURE_KEY = 'cc-wallpaper-picture' // your picture, kept while another is shown

// Bridge AI's own: gradients, drawn as the picture is.
export const PRESETS = [
  { id: 'sunset', name: tx('Sunset'), angle: 180, stops: [['#ffe3a3', 0], ['#f2a65a', 0.6], ['#b5533c', 1]] },
  { id: 'lake', name: tx('Lake'), angle: 200, stops: [['#9fd3f2', 0], ['#4c8fc9', 0.6], ['#2e4f6e', 1]] },
  { id: 'meadow', name: tx('Meadow'), angle: 140, stops: [['#cfe3b6', 0], ['#6fa35a', 0.55], ['#2f5d3a', 1]] },
]
export const KINDS = ['none', ...PRESETS.map((p) => p.id), 'desktop', 'picture']
export const gradientCss = (p) => `linear-gradient(${p.angle}deg, ${p.stops.map(([c, at]) => `${c} ${Math.round(at * 100)}%`).join(', ')})`

// The Mac's desktop picture: only in the app on a Mac (desktop/look.js).
export const canDesktop = () => { try { return !!window.bridgeApp?.desktop && typeof window.bridgeApp.desktopPicture === 'function' } catch { return false } }

const read = (k) => { try { return JSON.parse(localStorage.getItem(k)) } catch { return null } }
const good = (r) => !!r && typeof r.url === 'string' && r.url.startsWith('data:image/') && typeof r.light === 'string' && typeof r.dark === 'string'
// The kept copy of the wallpaper `kind`, or null (none, or it's gone: storage cleared).
export function readWall(kind) {
  if (!kind || kind === 'none') return null
  const r = read(kind === 'picture' ? PICTURE_KEY : WALL_KEY)
  return good(r) && r.kind === kind ? r : null
}
export const readPicture = () => { const r = read(PICTURE_KEY); return good(r) ? r : null }
// Kept for this browser; it says so when there's no room.
export function keep(rec) {
  try { localStorage.setItem(rec.kind === 'picture' ? PICTURE_KEY : WALL_KEY, JSON.stringify(rec)) } catch {
    throw new Error(t("There's no room left in this browser's storage to keep the picture."))
  }
}

// The kept copy as the page shows it: an address of its own (a blob), so the page's style holds a
// short address rather than the whole picture. One at a time.
let shown = { url: null, href: null }
export function hrefOf(rec) {
  if (!rec?.url) return null
  if (shown.url === rec.url) return shown.href
  let href = rec.url
  try {
    const [head, b64] = rec.url.split(',')
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    href = URL.createObjectURL(new Blob([bytes], { type: /data:([^;]+)/.exec(head)?.[1] || 'image/jpeg' }))
  } catch { /* the data address itself, then */ }
  if (shown.href?.startsWith('blob:')) { const old = shown.href; setTimeout(() => URL.revokeObjectURL(old), 1000) }
  shown = { url: rec.url, href }
  return href
}

// ---------- making the copy ----------
const SIDE = 480 // its longer side at most: blurred, a bigger one looks no different behind the frame
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c }

// A blur, as three box blurs in a row (close to a Gaussian one), over the copy's colors.
function boxBlur(d, w, h, r) {
  const n = w * h
  const a = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { a[i * 3] = d[i * 4]; a[i * 3 + 1] = d[i * 4 + 1]; a[i * 3 + 2] = d[i * 4 + 2] }
  const b = new Float32Array(n * 3)
  const pass = (src, dst, len, lines, step, lineStep) => {
    const span = r * 2 + 1
    for (let l = 0; l < lines; l++) {
      const base = l * lineStep
      for (let ch = 0; ch < 3; ch++) {
        const at = (k) => src[(base + Math.min(len - 1, Math.max(0, k)) * step) * 3 + ch]
        let sum = 0
        for (let k = -r; k <= r; k++) sum += at(k)
        for (let k = 0; k < len; k++) {
          dst[(base + k * step) * 3 + ch] = sum / span
          sum += at(k + r + 1) - at(k - r)
        }
      }
    }
  }
  for (let i = 0; i < 3; i++) { pass(a, b, w, h, 1, w); pass(b, a, h, w, w, 1) }
  for (let i = 0; i < n; i++) { d[i * 4] = a[i * 3]; d[i * 4 + 1] = a[i * 3 + 1]; d[i * 4 + 2] = a[i * 3 + 2]; d[i * 4 + 3] = 255 }
}
// Its lightest and darkest, as far as the frame's text goes: each of red, green and blue at its
// highest anywhere in it (and at its lowest), so whatever part of the picture is under the text, the
// frame's color over it is no lighter (no darker) than over that one. A shade further out each way
// for what the picture's compression and the browser's scaling can add. And its middle color.
function colorsOf(d) {
  const hi = [0, 0, 0], lo = [255, 255, 255], sum = [0, 0, 0]
  const n = d.length / 4
  for (let i = 0; i < d.length; i += 4) {
    for (let ch = 0; ch < 3; ch++) {
      const v = d[i + ch]
      sum[ch] += v
      if (v > hi[ch]) hi[ch] = v
      if (v < lo[ch]) lo[ch] = v
    }
  }
  return { light: mixed(hexOf(hi), '#ffffff', 0.04), dark: mixed(hexOf(lo), '#000000', 0.04), avg: hexOf(sum.map((v) => v / n)) }
}
function finish(c, kind, src = null, blurred = true) {
  const x = c.getContext('2d', { willReadFrequently: true })
  const img = x.getImageData(0, 0, c.width, c.height)
  if (blurred) boxBlur(img.data, c.width, c.height, Math.max(3, Math.round(Math.max(c.width, c.height) / 64)))
  x.putImageData(img, 0, 0)
  const { light, dark, avg } = colorsOf(img.data)
  return { kind, url: c.toDataURL('image/jpeg', 0.9), light, dark, avg, src, w: c.width, h: c.height }
}

// One of Bridge AI's own, drawn as CSS would draw its gradient.
export function presetWall(id) {
  const p = PRESETS.find((x) => x.id === id)
  if (!p) return null
  const w = SIDE, h = Math.round(SIDE * 0.625)
  const c = canvasOf(w, h)
  const x = c.getContext('2d', { willReadFrequently: true })
  const a = (p.angle * Math.PI) / 180
  const dx = Math.sin(a), dy = -Math.cos(a)
  const len = Math.abs(w * dx) + Math.abs(h * dy)
  const g = x.createLinearGradient(w / 2 - (dx * len) / 2, h / 2 - (dy * len) / 2, w / 2 + (dx * len) / 2, h / 2 + (dy * len) / 2)
  for (const [col, at] of p.stops) g.addColorStop(at, col)
  x.fillStyle = g
  x.fillRect(0, 0, w, h)
  return finish(c, id, null, false)
}

// A picture (a file you picked, or the Mac's desktop picture) as the kept copy: made smaller, then
// blurred. What can't be opened here says so.
const BIG = 60 * 1024 * 1024
export async function pictureWall(blob, kind = 'picture', src = null) {
  if (!blob) throw new Error(t('No picture was picked.'))
  if (blob.type && !blob.type.startsWith('image/')) throw new Error(t("{name} isn't a picture. Pick a JPEG, PNG, HEIC or WebP.", { name: blob.name || t('That file') }))
  if (blob.size > BIG) throw new Error(t('That picture is too big to use ({size} MB; 60 MB at most).', { size: Math.round(blob.size / 1048576) }))
  let img = null
  try {
    img = typeof createImageBitmap === 'function' ? await createImageBitmap(blob) : null
  } catch { img = null }
  if (!img) {
    const href = URL.createObjectURL(blob)
    try {
      img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = href })
    } catch {
      throw new Error(t("This picture can't be opened here (its kind isn't one this browser reads). Try a JPEG or PNG."))
    } finally { setTimeout(() => URL.revokeObjectURL(href), 1000) }
  }
  const iw = img.width || img.naturalWidth, ih = img.height || img.naturalHeight
  if (!iw || !ih) throw new Error(t("This picture can't be opened here (its kind isn't one this browser reads). Try a JPEG or PNG."))
  const k = Math.min(1, SIDE / Math.max(iw, ih))
  const c = canvasOf(Math.max(16, Math.round(iw * k)), Math.max(16, Math.round(ih * k)))
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
  img.close?.()
  return finish(c, kind, src)
}

// The Mac's desktop picture, from the app (desktop/look.js). known: the one kept now (its src), so
// one that hasn't changed isn't made again: null then.
export async function desktopWall(known = null) {
  if (!canDesktop()) throw new Error(t('The desktop picture is only in the Bridge AI app on a Mac.'))
  let r
  try { r = await window.bridgeApp.desktopPicture({ known }) } catch (e) { r = { error: e?.message } }
  if (r?.same) return null
  if (!r?.data) throw new Error(r?.error || t("This Mac didn't hand over its desktop picture."))
  const bytes = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0))
  return pictureWall(new Blob([bytes], { type: 'image/jpeg' }), 'desktop', r.key || null)
}
