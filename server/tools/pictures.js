// The picture tools (src/tools.js): convert, compress, resize, take out the location and details,
// remove the background, blur faces and a watermark, each on many pictures at once. sharp (libvips)
// does them on every computer; a Mac reads and writes HEIC with its own sips, and its Vision finds
// what's in front and the faces (native/bridgetools). Pictures for Pictures to PDF come from here too.
import fsp from 'node:fs/promises'
import path from 'node:path'
import { why } from './why.js'

export const IS_MAC = process.platform === 'darwin'
let sharp = null
let loadError = null
try { sharp = (await import('sharp')).default } catch (e) { loadError = e }
// Whether sharp runs here (when it doesn't, the picture tools aren't offered, and Compress PDF makes
// a PDF smaller without its pictures).
export const ok = !!sharp
export const whyNot = () => (sharp ? null : String(loadError?.message || 'sharp didn\'t load').split('\n')[0])
// What sharp can't read itself, read through sips on a Mac first.
const VIA_SIPS = new Set(['heic', 'heif', 'bmp'])
export const readsHere = (ext) => (VIA_SIPS.has(ext) ? IS_MAC : true)
export const writes = () => ['jpeg', 'png', 'webp', ...(IS_MAC ? ['heic'] : [])]

const extOf = (p) => path.extname(p).slice(1).toLowerCase()
const SIPS = '/usr/bin/sips'
// A picture as sharp reads it: itself, or a PNG of it made by sips (HEIC, BMP).
async function source(ctx, input) {
  if (!VIA_SIPS.has(input.ext)) return input.abs
  if (!IS_MAC) throw why(`${input.name} is a kind of picture this computer can't read.`, 'Convert it on a Mac, or pick a JPEG or PNG.')
  const out = path.join(await ctx.tmp(), `${ctx.done}-${input.base}.png`)
  await ctx.run(SIPS, ['-s', 'format', 'png', input.abs, '--out', out])
  return out
}
const open = async (ctx, input) => {
  try { return sharp(await source(ctx, input), { failOn: 'none' }).autoOrient() } catch (e) { throw e.said ? e : why(`${input.name} couldn't be read as a picture: it may be damaged.`, null) }
}
// Written as a kind: sharp's own, or HEIC through sips (from a PNG with nothing else in it).
// Named with the picture's own ending when it stays its kind (photo.jpeg stays .jpeg).
const EXT = { jpeg: 'jpg', png: 'png', webp: 'webp', heic: 'heic', avif: 'avif', tiff: 'tiff', gif: 'gif' }
async function write(ctx, img, kind, name, input, { q = 82, keep = true } = {}) {
  const ext = kindOf(input.ext) === kind && !VIA_SIPS.has(input.ext) ? input.ext : EXT[kind]
  if (kind === 'heic') {
    const png = path.join(await ctx.tmp(), `${ctx.done}-out.png`)
    await img.png().toFile(png)
    const heic = path.join(await ctx.tmp(), `${ctx.done}-out.heic`)
    await ctx.run(SIPS, ['-s', 'format', 'heic', '-s', 'formatOptions', String(q), png, '--out', heic])
    return ctx.save(`${name}.${ext}`, { file: heic }, { from: input })
  }
  let x = keep ? img.keepMetadata() : img.keepIccProfile()
  x = kind === 'jpeg' ? x.jpeg({ quality: q, mozjpeg: true }) : kind === 'png' ? x.png({ compressionLevel: 9, adaptiveFiltering: true, ...(q < 80 ? { palette: true, quality: q, effort: 8 } : {}) })
    : kind === 'webp' ? x.webp({ quality: q, effort: 5 }) : kind === 'avif' ? x.avif({ quality: Math.round(q * 0.7) }) : kind === 'tiff' ? x.tiff({ compression: q < 80 ? 'jpeg' : 'lzw', quality: q }) : x.gif({ effort: 8 })
  return ctx.save(`${name}.${ext}`, await x.toBuffer(), { from: input })
}
const kindOf = (ext) => ({ jpg: 'jpeg', jpeg: 'jpeg', png: 'png', webp: 'webp', heic: 'heic', heif: 'heic', avif: 'avif', tif: 'tiff', tiff: 'tiff', gif: 'gif', bmp: 'png' })[ext] || 'jpeg'
// Each picture in turn; one that can't be read says so, by its name.
const each = async (ctx, fn) => {
  for (const input of ctx.inputs) {
    try { await fn(input) } catch (e) { throw e.said ? e : why(`${input.name} couldn't be read as a picture: it may be damaged, or a kind this computer can't read.`, null) }
    ctx.step()
  }
}
const mb = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)

export async function convert(ctx) {
  const to = writes().includes(ctx.opts.to) ? ctx.opts.to : 'jpeg'
  await each(ctx, async (input) => {
    let img = await open(ctx, input)
    // JPEG has no see-through parts: those go white.
    if (to === 'jpeg') img = img.flatten({ background: '#ffffff' })
    const same = kindOf(input.ext) === to
    await write(ctx, img, to, same ? `${input.base} (converted)` : input.base, input, { q: 88 })
  })
}

const LEVEL = { small: { q: 60, side: 2400 }, balanced: { q: 74, side: 0 }, quality: { q: 86, side: 0 } }
export async function compress(ctx) {
  const level = LEVEL[ctx.opts.level] || LEVEL.balanced
  let saved = 0
  await each(ctx, async (input) => {
    let img = await open(ctx, input)
    if (level.side) img = img.resize({ width: level.side, height: level.side, fit: 'inside', withoutEnlargement: true })
    const kind = kindOf(input.ext)
    const before = (await fsp.stat(input.abs)).size
    // Made first, and kept only when it's smaller.
    let made = null
    await write({ ...ctx, save: async (name, data) => { made = { name, data } } }, img, kind, `${input.base} (compressed)`, input, { q: level.q })
    const size = made.data.file ? (await fsp.stat(made.data.file)).size : made.data.length
    if (size >= before * 0.97) { ctx.note(`${input.name} is already about as small as it gets, so no copy was made.`); return }
    saved += before - size
    await ctx.save(made.name, made.data, { from: input })
  })
  if (saved) ctx.note(`${mb(saved)} lighter in all.`)
}

export async function resize(ctx) {
  await each(ctx, async (input) => {
    let img = await open(ctx, input)
    const m = await img.metadata()
    const turned = (m.orientation || 1) >= 5
    const w = turned ? m.height : m.width
    const h = turned ? m.width : m.height
    if (ctx.opts.by === 'percent') {
      const p = Math.max(1, Math.min(100, Number(ctx.opts.percent) || 50)) / 100
      img = img.resize({ width: Math.max(1, Math.round(w * p)), height: Math.max(1, Math.round(h * p)), fit: 'fill' })
    } else {
      const side = Math.max(16, Number(ctx.opts.side) || 2000)
      if (Math.max(w, h) <= side) { ctx.note(`${input.name} is already ${w}×${h}, no bigger than that, so no copy was made.`); return }
      img = img.resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
    }
    await write(ctx, img, kindOf(input.ext), `${input.base} (resized)`, input, { q: 88 })
  })
}

// No location, camera, date or anything else besides the picture (and its colours), the right way up.
export async function strip(ctx) {
  await each(ctx, async (input) => {
    const img = await open(ctx, input)
    await write(ctx, img, kindOf(input.ext), `${input.base} (details removed)`, input, { q: 92, keep: false })
  })
}

const esc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c])
export async function watermark(ctx) {
  const words = String(ctx.opts.text || '').trim().slice(0, 120)
  if (!words) throw why('Type the words to put on them.', null)
  const alpha = { light: 0.3, medium: 0.5, strong: 0.75 }[ctx.opts.strength] || 0.5
  await each(ctx, async (input) => {
    const img = await open(ctx, input)
    const { data: base, info } = await img.toBuffer({ resolveWithObject: true })
    const W = info.width, H = info.height
    const text = (size, x, y, anchor, rot = 0) => `<text x="${x}" y="${y}" font-family="Helvetica, Arial, sans-serif" font-weight="600" font-size="${size}" text-anchor="${anchor}" fill="#fff" fill-opacity="${alpha}" stroke="#000" stroke-opacity="${alpha * 0.55}" stroke-width="${Math.max(1, size / 22)}" paint-order="stroke"${rot ? ` transform="rotate(${rot} ${x} ${y})"` : ''}>${esc(words)}</text>`
    let body
    if (ctx.opts.where === 'center') body = text(Math.round(Math.min(W, H) * 0.1), W / 2, H / 2, 'middle', -25)
    else if (ctx.opts.where === 'tile') {
      const size = Math.max(14, Math.round(Math.min(W, H) * 0.045))
      const gap = size * Math.max(6, words.length * 0.75)
      const rows = []
      for (let y = size * 2, r = 0; y < H + size; y += size * 5, r++) for (let x = (r % 2) * gap / 2; x < W + gap; x += gap) rows.push(text(size, Math.round(x), Math.round(y), 'start', -25))
      body = rows.join('')
    } else {
      const size = Math.max(14, Math.round(Math.min(W, H) * 0.045))
      body = text(size, W - size, H - size, 'end')
    }
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${body}</svg>`)
    const out = sharp(base).composite([{ input: svg, top: 0, left: 0 }])
    await write(ctx, out, kindOf(input.ext), `${input.base} (watermarked)`, input, { q: 88 })
  })
}

// ---------- On a Mac's Vision ----------
export async function cutout(ctx) {
  await each(ctx, async (input) => {
    const src = await source(ctx, input)
    const out = path.join(await ctx.tmp(), `${ctx.done}-cutout.png`)
    await ctx.helper(['cutout', src, out])
    await ctx.save(`${input.base} (no background).png`, { file: out }, { from: input })
  })
}
export async function faces(ctx) {
  let none = 0
  await each(ctx, async (input) => {
    const src = await source(ctx, input)
    const kind = ['png', 'heic'].includes(kindOf(input.ext)) ? kindOf(input.ext) : 'jpeg'
    const out = path.join(await ctx.tmp(), `${ctx.done}-faces.${kind === 'jpeg' ? 'jpg' : kind}`)
    const r = JSON.parse(await ctx.helper(['faces', src, out]))
    if (!r.faces) { none++; ctx.note(`No faces were found in ${input.name}, so no copy was made.`); return }
    await ctx.save(`${input.base} (faces blurred).${kind === 'jpeg' ? 'jpg' : kind}`, { file: out }, { from: input })
    ctx.note(`${input.name}: ${r.faces === 1 ? '1 face' : `${r.faces} faces`} blurred.`)
  })
  return none
}

// ---------- For other tools ----------
// A picture as a PDF takes it: a JPEG as it is when it's the right way up, else one made of it; a
// PNG when it has see-through parts. With its size, the right way up.
export async function forPdf(ctx, input) {
  if (!sharp) {
    if (['jpg', 'jpeg', 'png'].includes(input.ext)) return { data: await fsp.readFile(input.abs), alpha: input.ext === 'png', ...await sizeOf(input.abs) }
    throw why(`${input.name} is a kind of picture this computer can't read.`, 'Pick a JPEG or PNG.')
  }
  const img = await open(ctx, input)
  const m = await sharp(await source(ctx, input)).metadata()
  const turned = (m.orientation || 1) >= 5
  const width = turned ? m.height : m.width
  const height = turned ? m.width : m.height
  if (m.format === 'jpeg' && (m.orientation || 1) === 1 && m.space !== 'cmyk') return { data: await fsp.readFile(input.abs), alpha: false, width, height }
  if (m.hasAlpha) return { data: await img.png().toBuffer(), alpha: true, width, height }
  return { data: await img.jpeg({ quality: 90, mozjpeg: true }).toBuffer(), alpha: false, width, height }
}
async function sizeOf(file) {
  const { imageSize } = await import('../../shared/imagesize.js')
  const s = imageSize(await fsp.readFile(file))
  if (!s) throw why('This picture couldn\'t be read.', null)
  return { width: s.width, height: s.height }
}
// A picture from inside a PDF made lighter (Compress PDF): JPEG, no bigger than side.
export async function jpegFrom(buf, { raw = null, side = 2000, q = 72, gray = false } = {}) {
  let img = sharp(buf, raw ? { raw } : { failOn: 'none' })
  const m = raw ? { width: raw.width, height: raw.height, space: gray ? 'b-w' : 'srgb' } : await img.metadata()
  if (!raw && (m.space === 'cmyk' || m.channels === 4)) return null
  if (Math.max(m.width, m.height) > side) img = img.resize({ width: side, height: side, fit: 'inside' })
  img = gray ? img.toColourspace('b-w') : img.toColourspace('srgb')
  const { data, info } = await img.jpeg({ quality: q, mozjpeg: true }).toBuffer({ resolveWithObject: true })
  if (info.channels !== (gray ? 1 : 3)) return null
  return { data, width: info.width, height: info.height }
}
