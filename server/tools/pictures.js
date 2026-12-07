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

// ---------- Rotate and Flip ----------
export async function rotate(ctx) {
  const angleChoice = String(ctx.opts.angle ?? '90')
  let deg = angleChoice === 'custom' ? Number(ctx.opts.customAngle ?? 0) : Number(angleChoice)
  if (!Number.isFinite(deg)) deg = 0
  deg = ((deg % 360) + 360) % 360
  const flip = String(ctx.opts.flip || 'none')
  if (deg === 0 && flip === 'none') throw why('Choose a turn or a flip.', 'Pick an angle or a flip direction.')
  await each(ctx, async (input) => {
    const src = await source(ctx, input)
    const meta = await sharp(src, { failOn: 'none' }).metadata()
    const kind = kindOf(input.ext)
    const alphaBg = meta.hasAlpha || ['png', 'webp', 'avif', 'gif'].includes(kind)
    let img = sharp(src, { failOn: 'none' }).autoOrient()
    if (deg !== 0) {
      img = img.rotate(deg, { background: alphaBg ? { r: 0, g: 0, b: 0, alpha: 0 } : { r: 255, g: 255, b: 255, alpha: 1 } })
    }
    // Note: in sharp, flop() is horizontal mirror (left-right) and flip() is vertical mirror (top-bottom).
    if (flip === 'horizontal' || flip === 'both') img = img.flop()
    if (flip === 'vertical' || flip === 'both') img = img.flip()
    const suffix = deg && flip !== 'none' ? 'rotated, flipped' : deg ? 'rotated' : 'flipped'
    await write(ctx, img, kind, `${input.base} (${suffix})`, input, { q: 90, keep: true })
  })
}

// ---------- Crop ----------
const ASPECTS = { '1:1': [1, 1], '16:9': [16, 9], '4:3': [4, 3], '4:5': [4, 5], '9:16': [9, 16] }
export async function crop(ctx) {
  const preset = String(ctx.opts.preset || '1:1')
  const gravity = String(ctx.opts.gravity || 'center')
  const unit = ctx.opts.unit === 'px' ? 'px' : 'percent'
  await each(ctx, async (input) => {
    const src = await source(ctx, input)
    const m = await sharp(src, { failOn: 'none' }).metadata()
    const turned = (m.orientation || 1) >= 5
    const W = turned ? m.height : m.width
    const H = turned ? m.width : m.height
    if (!W || !H) throw why(`${input.name} couldn't be read as a picture.`, null)

    let img = sharp(src, { failOn: 'none' }).autoOrient()
    if (preset !== 'custom') {
      const [rw, rh] = ASPECTS[preset] || [1, 1]
      let cropW, cropH
      if (W / H > rw / rh) {
        cropH = H
        cropW = Math.max(1, Math.min(W, Math.round((H * rw) / rh)))
      } else {
        cropW = W
        cropH = Math.max(1, Math.min(H, Math.round((W * rh) / rw)))
      }
      if (gravity === 'attention') {
        img = img.resize({ width: cropW, height: cropH, fit: 'cover', position: sharp.strategy.attention })
      } else {
        let left = Math.floor((W - cropW) / 2)
        let top = Math.floor((H - cropH) / 2)
        if (gravity === 'left') left = 0
        else if (gravity === 'right') left = W - cropW
        else if (gravity === 'top') top = 0
        else if (gravity === 'bottom') top = H - cropH
        left = Math.max(0, Math.min(W - cropW, left))
        top = Math.max(0, Math.min(H - cropH, top))
        img = img.extract({ left, top, width: cropW, height: cropH })
      }
    } else {
      const rawL = Number(ctx.opts.left ?? 0)
      const rawT = Number(ctx.opts.top ?? 0)
      const rawW = Number(ctx.opts.width ?? 0)
      const rawH = Number(ctx.opts.height ?? 0)
      if (!Number.isFinite(rawW) || !Number.isFinite(rawH) || rawW <= 0 || rawH <= 0) {
        throw why('Crop width and height must be greater than 0.', null)
      }
      const pxL = unit === 'percent' ? Math.round((rawL / 100) * W) : Math.round(rawL)
      const pxT = unit === 'percent' ? Math.round((rawT / 100) * H) : Math.round(rawT)
      const pxW = unit === 'percent' ? Math.round((rawW / 100) * W) : Math.round(rawW)
      const pxH = unit === 'percent' ? Math.round((rawH / 100) * H) : Math.round(rawH)
      if (pxL >= W || pxT >= H || pxL + pxW <= 0 || pxT + pxH <= 0) {
        throw why(`That crop area is outside ${input.name} (${W}×${H}).`, 'Choose coordinates inside the picture.')
      }
      const left = Math.max(0, Math.min(W - 1, pxL))
      const top = Math.max(0, Math.min(H - 1, pxT))
      const width = Math.max(1, Math.min(W - left, pxL < 0 ? pxW + pxL : pxW))
      const height = Math.max(1, Math.min(H - top, pxT < 0 ? pxH + pxT : pxH))
      img = img.extract({ left, top, width, height })
    }
    await write(ctx, img, kindOf(input.ext), `${input.base} (cropped)`, input, { q: 90, keep: true })
  })
}

// ---------- Redact / Black Out Part of a Picture ----------
function parseRegions(raw) {
  if (Array.isArray(raw)) {
    return raw.map((r) => (Array.isArray(r) ? { x: Number(r[0]), y: Number(r[1]), w: Number(r[2]), h: Number(r[3]) } : { x: Number(r?.x ?? r?.left), y: Number(r?.y ?? r?.top), w: Number(r?.w ?? r?.width), h: Number(r?.h ?? r?.height) }))
  }
  const s = String(raw || '').trim()
  if (!s) return []
  if (s.startsWith('[') || s.startsWith('{')) {
    try {
      const parsed = JSON.parse(s)
      return parseRegions(Array.isArray(parsed) ? parsed : [parsed])
    } catch { /* fall through to line parser */ }
  }
  const boxes = []
  for (const line of s.split(/\r?\n|;/)) {
    const t = line.trim()
    if (!t) continue
    const nums = t.split(/[\s,]+/).map(Number)
    if (nums.length < 4 || nums.slice(0, 4).some((n) => !Number.isFinite(n))) {
      throw why(`"${t.slice(0, 60)}" isn't a box: write four numbers x, y, width, height.`, 'Example: 100, 200, 300, 80 (pixels) or 0.1, 0.2, 0.5, 0.15 (0–1).')
    }
    boxes.push({ x: nums[0], y: nums[1], w: nums[2], h: nums[3] })
  }
  return boxes
}

const REDACT_MOST = 100e6
export async function redact(ctx) {
  const rawBoxes = parseRegions(ctx.opts.regions)
  if (!rawBoxes.length) throw why('Say which areas to black out: one box per line as x, y, width, height.', 'Example: 0.1, 0.2, 0.5, 0.15 or 100, 200, 300, 80.')
  const style = ['black', 'pixelate', 'blur'].includes(ctx.opts.style) ? ctx.opts.style : 'black'
  const units = ['auto', 'px', 'normalized'].includes(ctx.opts.units) ? ctx.opts.units : 'auto'
  const stripMeta = ctx.opts.stripMetadata !== false

  await each(ctx, async (input) => {
    const img = await open(ctx, input)
    // Its pixels are held here twice as it's blacked out: a picture of more than 100 megapixels (one
    // a few hundred KB can say it is) would take gigabytes, so it's turned away first.
    const { width: mw = 0, height: mh = 0 } = await img.metadata()
    if (mw * mh > REDACT_MOST) throw why(`${input.name} is too big to black out here (${Math.round((mw * mh) / 1e6)} megapixels; at most ${REDACT_MOST / 1e6}).`, 'Resize it first, then black out the copy.')
    const { data, info } = await img.raw().toBuffer({ resolveWithObject: true })
    const { width: W, height: H, channels } = info
    const buf = Buffer.from(data)

    const boxes = []
    for (const b of rawBoxes) {
      if (!Number.isFinite(b.x) || !Number.isFinite(b.y) || !Number.isFinite(b.w) || !Number.isFinite(b.h) || b.w <= 0 || b.h <= 0) {
        throw why('Every box needs positive width and height.', null)
      }
      const isNorm = units === 'normalized' || (units === 'auto' && W > 2 && H > 2 && b.x >= 0 && b.y >= 0 && b.w <= 1 && b.h <= 1 && b.x + b.w <= 1.001 && b.y + b.h <= 1.001)
      const x0 = Math.max(0, Math.min(W, Math.round(isNorm ? b.x * W : b.x)))
      const y0 = Math.max(0, Math.min(H, Math.round(isNorm ? b.y * H : b.y)))
      const x1 = Math.max(0, Math.min(W, Math.round(isNorm ? (b.x + b.w) * W : b.x + b.w)))
      const y1 = Math.max(0, Math.min(H, Math.round(isNorm ? (b.y + b.h) * H : b.y + b.h)))
      if (x1 <= x0 || y1 <= y0) throw why(`One of the boxes falls outside ${input.name} (${W}×${H}).`, 'Check the coordinates and try again.')
      boxes.push({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 })
    }

    // Irreversibly replace pixel bytes directly inside the raw buffer.
    for (const box of boxes) {
      if (style === 'black') {
        for (let y = box.top; y < box.top + box.height; y++) {
          let off = (y * W + box.left) * channels
          for (let x = 0; x < box.width; x++) {
            buf[off] = 0
            if (channels >= 3) { buf[off + 1] = 0; buf[off + 2] = 0 }
            if (channels === 4) buf[off + 3] = 255
            else if (channels === 2) buf[off + 1] = 255
            off += channels
          }
        }
      } else {
        const blk = Math.max(10, Math.round(Math.min(box.width, box.height) / 5))
        const mw = Math.max(2, Math.round(box.width / blk))
        const mh = Math.max(2, Math.round(box.height / blk))
        const { data: smallData, info: smallInfo } = await sharp(buf, { raw: { width: W, height: H, channels } })
          .extract(box)
          .resize(mw, mh, { fit: 'fill', kernel: 'cubic' })
          .raw()
          .toBuffer({ resolveWithObject: true })
        let patch = sharp(smallData, { raw: { width: smallInfo.width, height: smallInfo.height, channels: smallInfo.channels } })
          .resize(box.width, box.height, { fit: 'fill', kernel: 'nearest' })
        if (style === 'blur') patch = patch.blur(Math.max(8, Math.min(80, Math.round(Math.min(box.width, box.height) * 0.2))))
        const { data: pData, info: pInfo } = await patch.raw().toBuffer({ resolveWithObject: true })
        for (let row = 0; row < box.height; row++) {
          const srcOff = row * pInfo.width * pInfo.channels
          const dstOff = ((box.top + row) * W + box.left) * channels
          pData.copy(buf, dstOff, srcOff, srcOff + box.width * channels)
        }
      }
    }

    // Encode fresh from the mutated raw pixel buffer (never retaining EXIF thumbnails or layers by default).
    const kind = kindOf(input.ext)
    let made = null
    const fresh = sharp(buf, { raw: { width: W, height: H, channels } })
    await write({ ...ctx, save: async (name, outData) => { made = { name, data: outData } } }, fresh, kind, `${input.base} (redacted)`, input, { q: 92, keep: !stripMeta })

    // Post-encode verification for solid black redaction: confirm pixels underneath are irreversibly cleared.
    if (style === 'black') {
      const verifyInput = made.data.file ? made.data.file : made.data
      const vRaw = await sharp(verifyInput, { failOn: 'none' }).raw().toBuffer({ resolveWithObject: true })
      const lossless = kind === 'png' || kind === 'tiff'
      const maxAllow = lossless ? 0 : 24
      for (const box of boxes) {
        const pad = !lossless && box.width >= 10 && box.height >= 10 ? 2 : 0
        const x0 = box.left + pad, y0 = box.top + pad, x1 = box.left + box.width - pad, y1 = box.top + box.height - pad
        const c = vRaw.info.channels
        for (let y = y0; y < y1; y++) {
          let off = (y * vRaw.info.width + x0) * c
          for (let x = x0; x < x1; x++) {
            const lum = c >= 3 ? Math.max(vRaw.data[off], vRaw.data[off + 1], vRaw.data[off + 2]) : vRaw.data[off]
            if (lum > maxAllow) throw why(`Verification failed on ${input.name}: pixels under the redacted area weren't fully blacked out, so no copy was kept.`, null)
            off += c
          }
        }
      }
    }

    await ctx.save(made.name, made.data, { from: input })
    ctx.note(`${input.name}: ${boxes.length} ${boxes.length === 1 ? 'area' : 'areas'} ${style === 'black' ? 'permanently blacked out' : style === 'pixelate' ? 'pixelated' : 'blurred'}${stripMeta ? ', metadata removed' : ''}.${style === 'black' ? '' : ' Pixelate and Blur can sometimes be undone on text. Use Black for anything private.'}`)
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
