// Pictures on the phone, in the page: read the way the phone shows them (turned as the camera says),
// drawn on a canvas and written as JPEG, PNG or WebP where this browser writes it; and a JPEG's or
// PNG's details (where it was taken, the camera, the date) taken out without drawing it again, so
// nothing of the picture itself changes. A picture the page can't read (HEIC, in Android's WebView)
// is read by the app (native.js decode).
import { decode as appDecode, inApp } from './native.js'

const why = (message, fix = null) => Object.assign(new Error(message), { fix, said: true })
export const extOf = (name) => { const m = /\.([^./\\]+)$/.exec(String(name || '')); return m ? m[1].toLowerCase() : '' }
export const baseOf = (name) => String(name || 'Picture').replace(/\.[^./\\]+$/, '') || 'Picture'
export const KIND = { jpg: 'jpeg', jpeg: 'jpeg', png: 'png', webp: 'webp', heic: 'heic', heif: 'heic', avif: 'avif', gif: 'gif', bmp: 'png', tif: 'tiff', tiff: 'tiff' }
export const TYPE = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
export const EXT = { jpeg: 'jpg', png: 'png', webp: 'webp' }

// The most a canvas holds on an iPhone (4096 × 4096): a bigger picture is drawn smaller to fit, and
// that's said.
export const MOST_PIXELS = 16_777_216

// Whether this browser writes a kind (Safari, and so the iPhone app, writes no WebP).
const wrote = {}
export function canWrite(kind) {
  if (!(kind in wrote)) {
    try { const c = document.createElement('canvas'); c.width = c.height = 2; wrote[kind] = c.toDataURL(TYPE[kind]).startsWith(`data:${TYPE[kind]}`) } catch { wrote[kind] = false }
  }
  return wrote[kind]
}

// ---------- Reading one ----------
async function bitmapOf(blob) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }) } catch { /* the old way, below */ }
  }
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    return img
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000) }
}
const sizeOf = (src) => ({ width: src.naturalWidth || src.width, height: src.naturalHeight || src.height })
// A file as a picture to draw: { src, width, height, close }. One this page can't read is read by the
// app, when there is one.
export async function readPicture(file) {
  let src = null
  try { src = await bitmapOf(file) } catch { src = null }
  if (!src || !sizeOf(src).width) {
    const turned = inApp() ? await appDecode(file).catch(() => null) : null
    if (turned) { try { src = await bitmapOf(turned) } catch { src = null } }
  }
  const { width = 0, height = 0 } = src ? sizeOf(src) : {}
  if (!src || !width || !height) {
    const heic = KIND[extOf(file.name)] === 'heic'
    throw why(heic ? `${file.name} is a HEIC picture, which this phone's browser can't read.` : `${file.name} couldn't be read as a picture: it may be damaged, or a kind this phone can't read.`,
      heic ? 'Open it in the Bridge AI app, or pick it from Photos, which hands it over as a JPEG.' : null)
  }
  return { src, width, height, close: () => src.close?.() }
}

// ---------- Writing one ----------
// Drawn at w × h (smaller, when that's more than a canvas holds), as kind (jpeg, png, webp), at
// quality q (0 to 1). JPEG has no see-through parts: those go white. paint(x, w, h): drawn over the
// picture (a watermark). -> { blob, width, height, fitted }
export async function drawn(pic, { width = pic.width, height = pic.height, kind = 'jpeg', q = 0.9, paint = null } = {}) {
  let w = Math.max(1, Math.round(width))
  let h = Math.max(1, Math.round(height))
  let fitted = false
  if (w * h > MOST_PIXELS) { const k = Math.sqrt(MOST_PIXELS / (w * h)); w = Math.floor(w * k); h = Math.floor(h * k); fitted = true }
  // Made much smaller: halved a step at a time first, so it stays sharp rather than grainy.
  let src = pic.src
  let sw = pic.width
  let sh = pic.height
  while (sw / 2 >= w && sh / 2 >= h) {
    const c = document.createElement('canvas')
    c.width = Math.round(sw / 2); c.height = Math.round(sh / 2)
    const x = c.getContext('2d')
    x.imageSmoothingQuality = 'high'
    x.drawImage(src, 0, 0, c.width, c.height)
    src = c; sw = c.width; sh = c.height
  }
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const x = c.getContext('2d')
  if (!x) throw why('This phone ran out of room to draw the picture.', 'Close other apps and try again, or try a smaller picture.')
  if (kind === 'jpeg') { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h) }
  x.imageSmoothingQuality = 'high'
  x.drawImage(src, 0, 0, w, h)
  if (paint) { x.save(); paint(x, w, h); x.restore() }
  const type = TYPE[kind] || 'image/jpeg'
  const blob = await new Promise((ok) => c.toBlob(ok, type, q))
  if (!blob || !blob.size) throw why('This phone ran out of room to draw the picture.', 'Close other apps and try again, or try a smaller picture.')
  return { blob, width: w, height: h, fitted }
}
// Whether a picture has see-through parts (looked at drawn small).
export function seeThrough(pic) {
  const c = document.createElement('canvas')
  const k = Math.min(1, 256 / Math.max(pic.width, pic.height))
  c.width = Math.max(1, Math.round(pic.width * k)); c.height = Math.max(1, Math.round(pic.height * k))
  const x = c.getContext('2d', { willReadFrequently: true })
  x.drawImage(pic.src, 0, 0, c.width, c.height)
  const d = x.getImageData(0, 0, c.width, c.height).data
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true
  return false
}

// ---------- Its details, taken out ----------
// JPEG: every APP1 (Exif, XMP), APP13 (IPTC) and comment left out, and the rest as it was. Which way
// up it goes, when the camera said so, is kept in a small Exif of its own with nothing else in it.
// -> { bytes, had: { location, camera, date } } or null when it isn't a JPEG this reads.
const ORIENT_EXIF = (o) => Uint8Array.from([0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x01, 0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, o, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00])
function exifFacts(seg) {
  // seg: the APP1's bytes after "Exif\0\0": a TIFF. What it holds, by its tags: GPS (0x8825), the
  // camera (Make 0x010f, Model 0x0110), the date (0x0132, and DateTimeOriginal in the Exif IFD), and
  // the way up (0x0112).
  const out = { location: false, camera: false, date: false, orientation: 1 }
  if (seg.length < 8) return out
  const le = seg[0] === 0x49
  const u16 = (o) => (o + 2 <= seg.length ? (le ? seg[o] | (seg[o + 1] << 8) : (seg[o] << 8) | seg[o + 1]) : 0)
  const u32 = (o) => (o + 4 <= seg.length ? (le ? (seg[o] | (seg[o + 1] << 8) | (seg[o + 2] << 16) | (seg[o + 3] << 24)) >>> 0 : ((seg[o] << 24) | (seg[o + 1] << 16) | (seg[o + 2] << 8) | seg[o + 3]) >>> 0) : 0)
  const ifd = (at, depth) => {
    if (!at || at + 2 > seg.length || depth > 2) return
    const n = Math.min(u16(at), 500)
    for (let i = 0; i < n; i++) {
      const e = at + 2 + i * 12
      const tag = u16(e)
      if (tag === 0x8825) out.location = true
      else if (tag === 0x010f || tag === 0x0110 || tag === 0xa434 || tag === 0xa433) out.camera = true
      else if (tag === 0x0132 || tag === 0x9003 || tag === 0x9004) out.date = true
      else if (tag === 0x0112) out.orientation = u16(e + 8) || 1
      else if (tag === 0x8769) ifd(u32(e + 8), depth + 1)
    }
  }
  ifd(u32(4), 0)
  return out
}
export function stripJpeg(bytes) {
  const b = bytes
  if (b[0] !== 0xff || b[1] !== 0xd8) return null
  const parts = [b.subarray(0, 2)]
  const had = { location: false, camera: false, date: false, other: false }
  let orientation = 1
  let i = 2
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null
    const m = b[i + 1]
    if (m === 0xd9 || m === 0xda) { parts.push(b.subarray(i)); i = b.length; break } // the picture itself, from here on as it was
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { parts.push(b.subarray(i, i + 2)); i += 2; continue }
    const len = (b[i + 2] << 8) | b[i + 3]
    if (len < 2 || i + 2 + len > b.length) return null
    const seg = b.subarray(i, i + 2 + len)
    const body = b.subarray(i + 4, i + 2 + len)
    const isExif = m === 0xe1 && body[0] === 0x45 && body[1] === 0x78 && body[2] === 0x69 && body[3] === 0x66
    if (isExif) {
      const f = exifFacts(body.subarray(6))
      had.location ||= f.location; had.camera ||= f.camera; had.date ||= f.date
      if (f.orientation >= 2 && f.orientation <= 8) orientation = f.orientation
    } else if (m === 0xe1 || m === 0xed || m === 0xfe) had.other = true
    else parts.push(seg)
    i += 2 + len
  }
  if (orientation !== 1) parts.splice(1, 0, ORIENT_EXIF(orientation))
  const size = parts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(size)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return { bytes: out, had }
}
// PNG: its text, its Exif and when it was made left out (tEXt, zTXt, iTXt, eXIf, tIME); its colours
// and everything drawn kept.
const DROP_PNG = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME'])
export function stripPng(bytes) {
  const b = bytes
  const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (b.length < 8 || SIG.some((x, k) => b[k] !== x)) return null
  const parts = [b.subarray(0, 8)]
  const had = { location: false, camera: false, date: false, other: false }
  let i = 8
  while (i + 12 <= b.length) {
    const len = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0
    const type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7])
    const end = i + 12 + len
    if (end > b.length) return null
    if (DROP_PNG.has(type)) {
      if (type === 'eXIf') { const f = exifFacts(b.subarray(i + 8, i + 8 + len)); had.location ||= f.location; had.camera ||= f.camera; had.date ||= f.date }
      else if (type === 'tIME') had.date = true
      else had.other = true
    } else parts.push(b.subarray(i, end))
    i = end
    if (type === 'IEND') break
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return { bytes: out, had }
}
