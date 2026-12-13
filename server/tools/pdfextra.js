// Additional PDF tools: PDF to Pictures (pdf-to-images), Crop PDF (pdf-crop), Add Page Numbers
// (pdf-page-numbers), and Layout-Preserving PDF Translation (pdf-translate). Pure Node using
// pdfjs-dist + pdf-lib + sharp (zero network except pdf-translate's words to the user's AI Assist
// model, matching text-translate's consent and model flow).
//
// On a Mac, PDF to Pictures and Crop PDF's Auto-trim draw the pages with the Mac's own PDFKit
// (native/bridgetools pages and trim) instead: as Preview draws them, and faster. Measured on
// 12 Dec 2026 (an M-series Mac, 150 and 300 DPI): macOS's English licence (15 pages) 0.9 s against
// pdf.js's 2.6 s at 150 DPI, 3.2 s against 9.0 s at 300; ENERGY STAR's guide 0.11 s against 0.15 s;
// a scan the same; and macOS's Japanese licence, whose pages pdf.js drew blank here (its fonts
// aren't ones pdf.js can draw in Node), drawn whole. Its PNGs are no bigger on real documents (the
// licence's a fifth smaller), though a page of a few lines comes out about twice pdf.js's; a JPEG is
// made from the page as before (sharp's mozjpeg: half the size of macOS's own at the same quality).
// Elsewhere, or when the helper can't draw one, pdf.js as before.
// (Compress PDF stays pdf-lib and sharp: PDFKit's own picture options made none of three PDFs
// smaller.)
import fsp from 'node:fs/promises'
import path from 'node:path'
import { StandardFonts, degrees, rgb } from 'pdf-lib'
import { load, pagesOf } from './pdf.js'
import { getPdfjs, pdfjsCheck, winAnsiSafe } from './pdfforms.js'
import { translateAll, languageName } from './text.js'
import { inBoxes, stripPage } from './pdfunder.js'
import { why } from './why.js'

let sharpMod = null
try { sharpMod = (await import('sharp')).default } catch { sharpMod = null }
let canvasMod = null
async function getCanvas() {
  if (canvasMod !== null) return canvasMod
  try { canvasMod = await import('@napi-rs/canvas') } catch { canvasMod = false }
  return canvasMod
}

const WINANSI_RE = /^[\n\r\t \x20-\x7E\xA0-\xFF€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/
const normRot = (a) => ((Math.round(Number(a) || 0) % 360) + 360) % 360
const pageBox = (page) => {
  try {
    const c = page.getCropBox()
    if (c && c.width > 0 && c.height > 0) return c
  } catch { /* fallback to mediaBox */ }
  return page.getMediaBox()
}

// ---------- 1. PDF to Pictures (pdf-to-images) ----------
export async function pdfToImages(ctx) {
  const format = ctx.opts.format === 'jpeg' ? 'jpeg' : 'png'
  const ext = format === 'jpeg' ? 'jpg' : 'png'
  const dpi = Math.max(36, Math.min(600, Number(ctx.opts.dpi) || 150))
  const quality = Math.max(10, Math.min(100, Number(ctx.opts.quality) || 88))
  const pdfjs = await getPdfjs()

  for (const input of ctx.inputs) {
    // Validate PDF first for consistent error messages (damaged/encrypted/fake PDFs).
    const doc = await load(input)
    const count = doc.getPageCount()
    const which = String(ctx.opts.pages || '').trim()
      ? [...new Set(pagesOf(ctx.opts.pages, count))]
      : Array.from({ length: count }, (_, i) => i)
    const buf = await fsp.readFile(input.abs)
    await pdfjsCheck(buf, input)
    const multi = which.length > 1
    const nameOf = (idx) => (multi || count > 1 ? `${input.base} p${idx + 1}.${ext}` : `${input.base}.${ext}`)
    const said = () => ctx.note(`${input.name}: ${which.length} ${which.length === 1 ? 'page' : 'pages'} saved as ${format.toUpperCase()} at ${dpi} DPI${multi ? ', in a folder beside it' : ''}.`)
    const dir = multi ? await ctx.folder(`${input.base} (pictures)`, { from: input }) : null
    if (await macPages(ctx, input, which, { dpi, format, quality, dir, nameOf })) { said(); ctx.step(); continue }
    const task = pdfjs.getDocument({ data: new Uint8Array(buf), verbosity: 0, isEvalSupported: false, useSystemFonts: true })
    try {
      const pdf = await task.promise
      for (let k = 0; k < which.length; k++) {
        ctx.check()
        const idx = which[k]
        const page = await pdf.getPage(idx + 1)
        const vp1 = page.getViewport({ scale: 1 })
        const rawScale = dpi / 72
        const maxScale = 8000 / Math.max(1, vp1.width, vp1.height)
        const scale = Math.min(rawScale, maxScale)
        const vp = page.getViewport({ scale })
        const w = Math.max(1, Math.ceil(vp.width))
        const h = Math.max(1, Math.ceil(vp.height))
        const cc = pdf.canvasFactory.create(w, h)
        cc.context.fillStyle = '#ffffff'
        cc.context.fillRect(0, 0, w, h)
        await page.render({ canvasContext: cc.context, viewport: vp }).promise
        const pngBuf = cc.canvas.toBuffer('image/png')
        let outBuf = pngBuf
        if (format === 'jpeg') {
          if (sharpMod) outBuf = await sharpMod(pngBuf).flatten({ background: '#ffffff' }).jpeg({ quality, mozjpeg: true }).toBuffer()
          else outBuf = cc.canvas.toBuffer('image/jpeg', quality)
        } else if (sharpMod) {
          outBuf = await sharpMod(pngBuf).png({ compressionLevel: 8 }).toBuffer()
        }
        await ctx.save(nameOf(idx), outBuf, multi ? { dir } : { from: input })
        ctx.progress((k + 1) / which.length)
      }
      said()
    } finally {
      await task.destroy().catch(() => {})
    }
    ctx.step()
  }
}

// The pages drawn by the Mac's own PDFKit (native/bridgetools pages), ten at a time so how far it's
// got is said as it goes, each saved as pdf.js's would be. false: not here (not a Mac, or no
// helper), or it couldn't draw them (pdf.js does, as on every computer); nothing made by then is
// kept, so the folder has each page once.
async function macPages(ctx, input, which, { dpi, format, quality, dir, nameOf }) {
  if (!ctx.mac || (format === 'jpeg' && !sharpMod)) return false
  const tmp = path.join(await ctx.tmp(), `pages-${ctx.done}`)
  const made = ctx.saved
  try {
    for (let k = 0; k < which.length; k += 10) {
      const part = which.slice(k, k + 10)
      const said = JSON.parse(await ctx.helper(['pages', input.abs, tmp], { input: JSON.stringify({ pages: part, dpi }) }))
      if (said.pages?.length !== part.length) throw new Error('not every page was drawn')
      for (const [n, p] of said.pages.entries()) {
        ctx.check()
        // (Only a picture it made in its own folder: a page it names anywhere else is never read.)
        const file = path.resolve(String(p.file || ''))
        if (!file.startsWith(path.resolve(tmp) + path.sep) || !(await fsp.lstat(file).catch(() => null))?.isFile()) throw new Error('a page outside its folder')
        let bytes = await fsp.readFile(file)
        if (format === 'jpeg') bytes = await sharpMod(bytes).flatten({ background: '#ffffff' }).jpeg({ quality, mozjpeg: true }).toBuffer()
        await fsp.rm(file, { force: true })
        await ctx.save(nameOf(p.page - 1), bytes, dir ? { dir } : { from: input })
        ctx.progress((k + n + 1) / which.length)
      }
    }
    return true
  } catch {
    ctx.check()
    await ctx.unsave(made)
    return false
  }
}

// ---------- 2. Crop PDF (pdf-crop) ----------
const UNIT_PT = { pt: 1, mm: 72 / 25.4, in: 72 }

// Maps visual (displayed) top/right/bottom/left trims into raw PDF CropBox/MediaBox coordinates,
// respecting /Rotate (0, 90, 180, 270 clockwise display rotation).
function applyVisualMargins(box, rot, { top, right, bottom, left }) {
  const { x: bx, y: by, width: bw, height: bh } = box
  const r = normRot(rot)
  let x, y, width, height
  if (r === 90) {
    x = bx + top
    y = by + left
    width = bw - top - bottom
    height = bh - left - right
  } else if (r === 180) {
    x = bx + right
    y = by + top
    width = bw - left - right
    height = bh - top - bottom
  } else if (r === 270) {
    x = bx + bottom
    y = by + right
    width = bw - top - bottom
    height = bh - left - right
  } else {
    x = bx + left
    y = by + bottom
    width = bw - left - right
    height = bh - top - bottom
  }
  return { x, y, width, height }
}

async function detectWhitespaceMargins(pdf, pageNumber, paddingPt) {
  const page = await pdf.getPage(pageNumber)
  const vp = page.getViewport({ scale: 1 })
  const w = Math.max(1, Math.ceil(vp.width))
  const h = Math.max(1, Math.ceil(vp.height))
  const cc = pdf.canvasFactory.create(w, h)
  cc.context.fillStyle = '#ffffff'
  cc.context.fillRect(0, 0, w, h)
  await page.render({ canvasContext: cc.context, viewport: vp }).promise
  const data = cc.context.getImageData(0, 0, w, h).data
  let minX = w, minY = h, maxX = -1, maxY = -1
  for (let py = 0; py < h; py++) {
    const rowOff = py * w * 4
    for (let px = 0; px < w; px++) {
      const i = rowOff + px * 4
      if (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245) {
        if (px < minX) minX = px
        if (px > maxX) maxX = px
        if (py < minY) minY = py
        if (py > maxY) maxY = py
      }
    }
  }
  if (maxX < minX || maxY < minY) return null // blank page
  const scaleX = vp.width / w
  const scaleY = vp.height / h
  return {
    left: Math.max(0, minX * scaleX - paddingPt),
    top: Math.max(0, minY * scaleY - paddingPt),
    right: Math.max(0, (w - 1 - maxX) * scaleX - paddingPt),
    bottom: Math.max(0, (h - 1 - maxY) * scaleY - paddingPt),
  }
}

// What's on each page as the Mac's own PDFKit draws it (native/bridgetools trim): the white around
// it, less the padding kept, by page (from 0), null for a blank one. null: not here, or it couldn't
// say (pdf.js looks, as on every computer).
async function macTrims(ctx, input, which, paddingPt) {
  if (!ctx.mac) return null
  try {
    const said = JSON.parse(await ctx.helper(['trim', input.abs], { input: JSON.stringify({ pages: which }), timeout: 2 * 60_000 }))
    const less = (v) => Math.max(0, Number(v) - paddingPt)
    return new Map(said.pages.map((p) => [p.page - 1, p.blank ? null : { left: less(p.left), top: less(p.top), right: less(p.right), bottom: less(p.bottom) }]))
  } catch { ctx.check(); return null }
}

export async function pdfCrop(ctx) {
  const mode = ctx.opts.mode === 'custom' ? 'custom' : 'auto'
  const unitFactor = UNIT_PT[ctx.opts.unit] || 1
  const padding = Math.max(0, Math.min(144, Number(ctx.opts.padding ?? 12)))
  const custom = {
    top: Math.max(0, Number(ctx.opts.top) || 0) * unitFactor,
    right: Math.max(0, Number(ctx.opts.right) || 0) * unitFactor,
    bottom: Math.max(0, Number(ctx.opts.bottom) || 0) * unitFactor,
    left: Math.max(0, Number(ctx.opts.left) || 0) * unitFactor,
  }
  if (mode === 'custom' && custom.top + custom.right + custom.bottom + custom.left <= 0) {
    throw why('Give at least one margin greater than 0 to crop.', 'Set Top, Right, Bottom or Left margins, or use Auto-trim whitespace.')
  }
  const pdfjs = mode === 'auto' ? await getPdfjs() : null

  for (const input of ctx.inputs) {
    const doc = await load(input)
    const count = doc.getPageCount()
    const which = String(ctx.opts.pages || '').trim()
      ? [...new Set(pagesOf(ctx.opts.pages, count))]
      : Array.from({ length: count }, (_, i) => i)
    let task = null
    let pdf = null
    let trims = null
    let croppedPages = 0
    try {
      if (mode === 'auto') {
        const buf = await fsp.readFile(input.abs)
        await pdfjsCheck(buf, input)
        trims = await macTrims(ctx, input, which, padding)
        if (!trims) {
          task = pdfjs.getDocument({ data: new Uint8Array(buf), verbosity: 0, isEvalSupported: false, useSystemFonts: true })
          pdf = await task.promise
        }
      }
      for (let k = 0; k < which.length; k++) {
        ctx.check()
        const idx = which[k]
        const page = doc.getPage(idx)
        const box = pageBox(page)
        const rot = normRot(page.getRotation().angle)
        const margins = mode === 'auto' ? (trims ? trims.get(idx) : await detectWhitespaceMargins(pdf, idx + 1, padding)) : custom
        if (!margins) continue
        if (margins.top + margins.right + margins.bottom + margins.left < 0.5) continue
        const next = applyVisualMargins(box, rot, margins)
        if (next.width < 18 || next.height < 18) {
          if (mode === 'custom') throw why(`Page ${idx + 1} would be cropped away: the margins are bigger than the page.`, 'Use smaller margins.')
          continue
        }
        page.setCropBox(next.x, next.y, next.width, next.height)
        page.setTrimBox(next.x, next.y, next.width, next.height)
        page.setMediaBox(next.x, next.y, next.width, next.height)
        croppedPages++
        ctx.progress((k + 1) / which.length)
      }
    } finally {
      if (task) await task.destroy().catch(() => {})
    }
    if (!croppedPages) {
      ctx.note(`${input.name} had no margins to trim, so no copy was made.`)
      ctx.step()
      continue
    }
    const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false })
    await ctx.save(`${input.base} (cropped).pdf`, bytes, { from: input })
    ctx.note(`${input.name}: cropped ${croppedPages} ${croppedPages === 1 ? 'page' : 'pages'}.`)
    ctx.step()
  }
}

// ---------- 3. Add Page Numbers (pdf-page-numbers) ----------
// Maps visual (vx, vy) on the displayed page (origin bottom-left, vx right, vy up) into raw PDF
// coordinates and text baseline rotation so numbers appear visually upright on rotated pages too.
function visualToRawPoint(box, rot, vx, vy) {
  const { x: bx, y: by, width: bw, height: bh } = box
  const r = normRot(rot)
  if (r === 90) return { x: bx + bw - vy, y: by + vx, angle: 90 }
  if (r === 180) return { x: bx + bw - vx, y: by + bh - vy, angle: 180 }
  if (r === 270) return { x: bx + vy, y: by + bh - vx, angle: 270 }
  return { x: bx + vx, y: by + vy, angle: 0 }
}

export async function pdfPageNumbers(ctx) {
  const position = String(ctx.opts.position || 'bottom-center')
  const format = String(ctx.opts.format || 'number')
  const start = Math.max(0, Math.min(99999, Math.floor(Number(ctx.opts.start ?? 1))))
  const skipFirst = !!ctx.opts.skipFirst
  const fontSize = Math.max(6, Math.min(36, Number(ctx.opts.fontSize) || 10))
  const margin = Math.max(8, Math.min(144, Number(ctx.opts.margin) || 28))

  for (const input of ctx.inputs) {
    const doc = await load(input)
    const count = doc.getPageCount()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const which = new Set(String(ctx.opts.pages || '').trim() ? pagesOf(ctx.opts.pages, count) : Array.from({ length: count }, (_, i) => i))
    const totalNum = start + count - 1
    let stamped = 0

    for (let i = 0; i < count; i++) {
      if (!which.has(i)) continue
      if (skipFirst && i === 0) continue
      const page = doc.getPage(i)
      const box = pageBox(page)
      const rot = normRot(page.getRotation().angle)
      const vw = rot % 180 === 0 ? box.width : box.height
      const vh = rot % 180 === 0 ? box.height : box.width
      const num = start + i
      const label = format === 'page-of' ? `Page ${num} of ${totalNum}` : format === 'of' ? `${num} of ${totalNum}` : String(num)
      const tw = font.widthOfTextAtSize(label, fontSize)

      const isTop = position.startsWith('top-')
      const align = position.endsWith('-left') ? 'left' : position.endsWith('-right') ? 'right' : 'center'
      const vx = align === 'left' ? margin : align === 'right' ? Math.max(margin, vw - margin - tw) : Math.max(4, (vw - tw) / 2)
      const vy = isTop ? Math.max(margin, vh - margin - fontSize * 0.85) : margin
      const pt = visualToRawPoint(box, rot, vx, vy)

      page.drawText(label, {
        x: pt.x,
        y: pt.y,
        size: fontSize,
        font,
        color: rgb(0.25, 0.27, 0.31),
        rotate: degrees(pt.angle),
      })
      stamped++
    }
    const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false })
    await ctx.save(`${input.base} (numbered).pdf`, bytes, { from: input })
    ctx.note(`${input.name}: added page numbers to ${stamped} ${stamped === 1 ? 'page' : 'pages'}.`)
    ctx.step()
  }
}

// ---------- 4. Layout-preserving PDF Translation (pdf-translate) ----------
function groupTextBlocks(items, styles, pageRight) {
  const clean = items
    .filter((it) => typeof it.str === 'string' && it.str.length > 0)
    .map((it) => {
      const [a, b, c, d, tx, ty] = it.transform
      const fs = Math.max(6, Math.hypot(a, b) || Math.hypot(c, d) || it.height || 10)
      const angle = Math.round((Math.atan2(b, a) * 180) / Math.PI)
      const w = Math.max(it.width || 0, it.str.length * fs * 0.42)
      const style = styles?.[it.fontName] || {}
      const fname = `${it.fontName || ''} ${style.fontFamily || ''}`
      return {
        str: it.str,
        x: tx,
        y: ty,
        width: w,
        fs,
        angle,
        x1: tx + w,
        bold: /bold|black|heavy|demi/i.test(fname),
        italic: /italic|oblique/i.test(fname),
        mono: /mono|courier|code/i.test(fname),
      }
    })
    .filter((it) => it.str.trim().length > 0)

  // Group into line segments (separate columns/table cells stay apart when gap > fs * 1.8).
  const lines = []
  for (const it of [...clean].sort((a, b) => (Math.abs(a.y - b.y) > 2 ? b.y - a.y : a.x - b.x))) {
    const match = lines.find((ln) =>
      Math.abs(ln.angle - it.angle) <= 2
      && Math.abs(ln.y - it.y) <= Math.max(ln.fs, it.fs) * 0.45
      && it.x >= ln.x1 - it.fs * 0.6
      && it.x - ln.x1 <= Math.max(ln.fs, it.fs) * 1.8
    )
    if (match) {
      const gap = it.x - match.x1
      match.text += (gap > match.fs * 0.18 && !match.text.endsWith(' ') && !it.str.startsWith(' ') ? ' ' : '') + it.str
      match.x1 = Math.max(match.x1, it.x1)
      match.width = match.x1 - match.x
      match.fs = Math.max(match.fs, it.fs)
    } else {
      lines.push({ x: it.x, y: it.y, x1: it.x1, width: it.width, fs: it.fs, angle: it.angle, bold: it.bold, italic: it.italic, mono: it.mono, text: it.str })
    }
  }

  // Merge consecutive horizontal lines into coherent paragraph blocks ONLY when same style,
  // same left edge, and tight vertical spacing (so table cells & headings remain independent!).
  const blocks = []
  for (const ln of lines) {
    const prev = blocks.at(-1)
    const samePara = prev
      && prev.angle === 0 && ln.angle === 0
      && prev.bold === ln.bold && prev.mono === ln.mono
      && Math.abs(prev.fs - ln.fs) <= prev.fs * 0.12
      && Math.abs(prev.x - ln.x) <= prev.fs * 1.2
      && prev.lastY - ln.y > prev.fs * 0.8
      && prev.lastY - ln.y <= prev.fs * 1.65
      && prev.width > prev.fs * 12 // narrow columns / short headings stay separate
    if (samePara) {
      prev.lines.push(ln)
      prev.text = `${prev.text} ${ln.text}`.replace(/\s+/g, ' ').trim()
      prev.lastY = ln.y
      prev.x1 = Math.max(prev.x1, ln.x1)
      prev.width = prev.x1 - prev.x
    } else {
      blocks.push({
        x: ln.x,
        y: ln.y,
        lastY: ln.y,
        x1: ln.x1,
        width: ln.width,
        fs: ln.fs,
        angle: ln.angle,
        bold: ln.bold,
        italic: ln.italic,
        mono: ln.mono,
        text: ln.text.trim(),
        lines: [ln],
      })
    }
  }

  // Compute safe max width per block so translated text doesn't collide with a neighbor on the same row.
  for (const b of blocks) {
    const neighborRight = blocks
      .filter((o) => o !== b && o.x > b.x + b.width * 0.5 && o.lastY <= b.y + b.fs && o.y >= b.lastY - b.fs)
      .reduce((min, o) => Math.min(min, o.x - 6), pageRight)
    b.maxWidth = Math.max(b.width, Math.min(neighborRight - b.x, b.width * 1.25 + 24))
  }
  return blocks
}

function wrapWinAnsi(text, font, size, maxW) {
  const words = winAnsiSafe(text).split(/\s+/).filter(Boolean)
  const out = []
  let line = ''
  for (const w of words) {
    const cand = line ? `${line} ${w}` : w
    if (line && font.widthOfTextAtSize(cand, size) > maxW) {
      out.push(line)
      line = w
    } else {
      line = cand
    }
  }
  if (line) out.push(line)
  return out.length ? out : ['']
}

async function renderBlockPng(text, widthPt, heightPt, fs, { bold, italic, mono }) {
  const canvasLib = await getCanvas()
  if (!canvasLib?.createCanvas) return null
  const S = 3
  const cw = Math.max(20, Math.ceil(widthPt * S))
  const ch = Math.max(14, Math.ceil(heightPt * S))
  const canvas = canvasLib.createCanvas(cw, ch)
  const c = canvas.getContext('2d')
  c.fillStyle = '#ffffff'
  c.fillRect(0, 0, cw, ch)
  let sz = fs
  const setFont = (s) => { c.font = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${s * S}px ${mono ? 'Menlo, Consolas, monospace' : 'Helvetica, Arial, sans-serif'}` }
  let lines = [text]
  for (let tries = 0; tries < 8; tries++) {
    setFont(sz)
    const chars = [...text]
    lines = []
    let cur = ''
    for (const ch0 of chars) {
      if (cur && c.measureText(cur + ch0).width > cw - 4) { lines.push(cur); cur = ch0 }
      else cur += ch0
    }
    if (cur) lines.push(cur)
    if (lines.length * sz * 1.25 <= heightPt * 1.05 || sz <= 5.5) break
    sz = Math.max(5.5, sz * 0.85)
  }
  setFont(sz)
  c.fillStyle = '#141418'
  const lh = sz * 1.25 * S
  lines.forEach((ln, i) => {
    const py = (i + 0.85) * lh
    if (py <= ch + 2) c.fillText(ln, 1, py)
  })
  return canvas.toBuffer('image/png')
}

// A page's words as pdf.js reads them, where each starts: [{ str, x, y }].
const itemsOf = (tc) => tc.items.filter((it) => typeof it.str === 'string' && it.str.trim()).map((it) => ({ str: it.str, x: it.transform[4], y: it.transform[5] }))

// The original words taken out of each page where a translation goes over them (pdfunder.js), then
// the pages read again: a page whose other words aren't all where they were is put back as it was.
// The pages (0-based) where some of the original words are still in the file, under the translation.
async function takeOutOriginals(doc, pdfjs, flat, translated, pageItems) {
  const boxes = new Map()
  flat.forEach(({ pageIdx, block: b }, i) => {
    if (!translated[i] || translated[i] === b.text) return
    if (!boxes.has(pageIdx)) boxes.set(pageIdx, [])
    for (const ln of b.lines) boxes.get(pageIdx).push({ x: ln.x, y: ln.y, width: ln.width, fs: ln.fs, angle: ln.angle })
  })
  const left = new Set()
  const done = new Map()
  for (const [i, list] of boxes) {
    const r = stripPage(doc, doc.getPage(i), list)
    if (r?.removed) done.set(i, r.undo)
    else left.add(i)
  }
  if (done.size) {
    const bytes = await doc.save({ addDefaultPage: false, updateFieldAppearances: false, useObjectStreams: false })
    const task = pdfjs.getDocument({ data: bytes, verbosity: 0, isEvalSupported: false, disableFontFace: true, useSystemFonts: true })
    try {
      const pdf = await task.promise
      for (const [i, undo] of done) {
        const now = itemsOf(await (await pdf.getPage(i + 1)).getTextContent())
        const under = (it) => inBoxes(boxes.get(i), it.x, it.y)
        const was = pageItems[i].filter((it) => !under(it))
        const kept = now.filter((it) => !under(it))
        const same = was.length === kept.length && was.every((w, k) => w.str === kept[k].str && Math.abs(w.x - kept[k].x) < 1 && Math.abs(w.y - kept[k].y) < 1)
        if (!same) { undo(); left.add(i) } else if (now.some(under)) left.add(i)
      }
    } catch {
      for (const [i, undo] of done) { undo(); left.add(i) }
    } finally {
      await task.destroy().catch(() => {})
    }
  }
  return [...left].sort((a, b) => a - b)
}

export async function pdfTranslate(ctx) {
  const lang = languageName(String(ctx.opts.to || '').trim())
  if (!lang) throw why('Pick the language to translate into.', null)
  const pdfjs = await getPdfjs()

  for (const input of ctx.inputs) {
    const doc = await load(input)
    const buf = await fsp.readFile(input.abs)
    await pdfjsCheck(buf, input)
    const task = pdfjs.getDocument({ data: new Uint8Array(buf), verbosity: 0, isEvalSupported: false, disableFontFace: true, useSystemFonts: true })
    let pageBlocks = []
    const pageItems = []
    try {
      const pdf = await task.promise
      for (let i = 0; i < pdf.numPages; i++) {
        const page = await pdf.getPage(i + 1)
        const tc = await page.getTextContent()
        const box = pageBox(doc.getPage(i))
        pageBlocks.push(groupTextBlocks(tc.items, tc.styles, box.x + box.width - 18))
        pageItems.push(itemsOf(tc))
      }
    } finally {
      await task.destroy().catch(() => {})
    }

    const flat = []
    pageBlocks.forEach((blocks, pageIdx) => blocks.forEach((b) => flat.push({ pageIdx, block: b })))
    if (!flat.some((x) => /\p{L}/u.test(x.block.text))) {
      throw why(`${input.name} has no selectable text to translate: it looks like a scan.`, 'Run Make Searchable on it first, then translate that copy.')
    }

    const translated = await translateAll(ctx, flat.map((x) => x.block.text), lang)
    const left = await takeOutOriginals(doc, pdfjs, flat, translated, pageItems)
    if (left.length) {
      const pages = left.map((i) => i + 1)
      const said = pages.length === 1 ? `page ${pages[0]}` : `pages ${pages.slice(0, -1).join(', ')} and ${pages.at(-1)}`
      ctx.note(`${ctx.inputs.length > 1 ? `${input.name}: the` : 'The'} original words are still in the file, under the translation (${said}).`)
    }

    const fonts = {
      regular: await doc.embedFont(StandardFonts.Helvetica),
      bold: await doc.embedFont(StandardFonts.HelveticaBold),
      italic: await doc.embedFont(StandardFonts.HelveticaOblique),
      boldItalic: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
      mono: await doc.embedFont(StandardFonts.Courier),
    }
    const pickFont = (b) => (b.mono ? fonts.mono : b.bold && b.italic ? fonts.boldItalic : b.bold ? fonts.bold : b.italic ? fonts.italic : fonts.regular)

    for (let i = 0; i < flat.length; i++) {
      const { pageIdx, block: b } = flat[i]
      const text = translated[i]
      if (!text || text === b.text) continue
      const page = doc.getPage(pageIdx)

      // 1. Whiteout every original text line box cleanly without erasing nearby images or table borders,
      // on a page whose original words are still there (elsewhere they're gone, and the page's own
      // background shows through).
      for (const ln of (left.includes(pageIdx) ? b.lines : [])) {
        if (Math.abs(ln.angle) <= 2) {
          page.drawRectangle({
            x: ln.x - 1,
            y: ln.y - ln.fs * 0.24,
            width: ln.width + 2,
            height: ln.fs * 1.18,
            color: rgb(1, 1, 1),
          })
        } else {
          page.drawRectangle({
            x: ln.x - 1,
            y: ln.y - 1,
            width: ln.width + 2,
            height: ln.fs * 1.15,
            color: rgb(1, 1, 1),
            rotate: degrees(ln.angle),
          })
        }
      }

      // 2. Fit and draw translated text in place at matching position and scale.
      const availH = Math.max(b.fs * 1.3, (b.y - b.lastY) + b.fs * 1.35)
      const availW = Math.max(b.maxWidth, 24)
      if (!WINANSI_RE.test(text) && Math.abs(b.angle) <= 2) {
        const png = await renderBlockPng(text, availW, availH, b.fs, b)
        if (png) {
          const emb = await doc.embedPng(png)
          page.drawImage(emb, { x: b.x, y: b.lastY - b.fs * 0.22, width: availW, height: availH })
          continue
        }
      }

      const font = pickFont(b)
      let size = b.fs
      let wrapped = wrapWinAnsi(text, font, size, availW)
      const minSize = Math.max(5.5, b.fs * 0.52)
      while (wrapped.length * size * 1.22 > availH * 1.08 && size > minSize) {
        size = Math.max(minSize, size * 0.88)
        wrapped = wrapWinAnsi(text, font, size, availW)
      }
      const lineStep = Math.max(size * 1.18, b.lines.length > 1 ? (b.y - b.lastY) / Math.max(1, wrapped.length - 1) : size * 1.2)
      wrapped.forEach((ln, li) => {
        const dy = li * Math.min(lineStep, size * 1.35)
        page.drawText(ln, {
          x: b.x,
          y: b.y - dy,
          size,
          font,
          color: rgb(0.08, 0.08, 0.1),
          ...(Math.abs(b.angle) > 2 ? { rotate: degrees(b.angle) } : {}),
        })
      })
    }

    const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false })
    await ctx.save(`${input.base} (${lang}).pdf`, bytes, { from: input })
    ctx.step()
  }
  return `Translated into ${lang} by ${ctx.model.label || 'your AI Assist model'}.`
}
