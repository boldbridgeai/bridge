// Fill & Flatten PDF Forms + Detect Fields (pdf-forms):
// Reads existing AcroForm fields (text, checkbox, radio, dropdown, option list), detects fillable
// regions on flat or scanned PDFs (underlines, colon-label lines, vector underlines, bordered empty
// boxes and checkboxes) and turns them into real interactive AcroForm fields with sensible names,
// fills values, and optionally flattens them permanently onto the page. Zero network; works via UI,
// Chief of Staff and bridge_tool MCP.
import fsp from 'node:fs/promises'
import zlib from 'node:zlib'
import { PDFDocument, StandardFonts, PDFName, PDFArray, PDFDict, PDFRef, PDFTextField, PDFCheckBox, PDFRadioGroup, PDFDropdown, PDFOptionList, rgb } from 'pdf-lib'
import { load } from './pdf.js'
import { why } from './why.js'

let pdfjsMod = null
export async function getPdfjs() {
  if (!pdfjsMod) pdfjsMod = await import('pdfjs-dist/legacy/build/pdf.mjs')
  return pdfjsMod
}

// pdf.js unpacks a stream whole, so a small PDF whose page unpacks to hundreds of megabytes would
// fill this computer's memory. Before it reads one, each of its streams is unpacked here and counted
// with nothing kept (64 MB a stream, 512 MB in all); one that isn't zlib's fails at once and isn't
// counted (pictures: their size is pdf.js's own limit). A filter that can't be counted here (LZW,
// run-length, or zlib under ASCII hex or 85: old and rare) turns it away too. (As AI File Map's
// filemap/extract.js pdfFits does.)
const STREAM_MOST = 64 * 1024 * 1024
const PDF_MOST = 512 * 1024 * 1024
const unpackedSize = (packed, most) => new Promise((resolve) => {
  const z = zlib.createInflate()
  let n = 0
  z.on('data', (c) => { n += c.length; if (n > most) { z.destroy(); resolve(-1) } })
  z.on('end', () => resolve(n))
  z.on('error', () => resolve(n > 0 ? n : -2))
  z.end(packed)
})
export async function pdfjsFits(buf) {
  const s = buf.toString('latin1')
  if (/\/(LZWDecode|RunLengthDecode)\b/.test(s)) return false
  const re = /(?<!end)stream\r?\n/g
  let total = 0
  for (let m; (m = re.exec(s));) {
    const start = m.index + m[0].length
    const end = s.indexOf('endstream', start)
    if (end < 0) break
    re.lastIndex = end + 9
    const dict = s.slice(Math.max(0, m.index - 1024), m.index)
    const own = dict.slice(dict.lastIndexOf('obj') + 1)
    if (/\/(ASCIIHexDecode|ASCII85Decode)\b/.test(own) && /\/FlateDecode\b/.test(own)) return false
    const n = await unpackedSize(buf.subarray(start, end), STREAM_MOST)
    if (n === -1 || (n > 0 && (total += n) > PDF_MOST)) return false
  }
  return true
}
// The same, said: throws for a PDF that unpacks to too much.
export async function pdfjsCheck(buf, input) {
  if (!(await pdfjsFits(buf))) throw why(`${input.name} unpacks to too much inside to open here (one part of it more than ${STREAM_MOST / 1024 / 1024} MB, or more than ${PDF_MOST / 1024 / 1024} MB in all).`, 'Open it in Preview, export it as a PDF again, and try that copy.')
}

// WinAnsi safe text for StandardFonts Helvetica (avoids pdf-lib encoding throws on fancy dashes/symbols).
const WINANSI_SWAPS = [
  [/[\u2010-\u2015\u2212]/g, '-'],
  [/[\u2018\u2019\u201A]/g, "'"],
  [/[\u201C\u201D\u201E]/g, '"'],
  [/\u2026/g, '...'],
  [/[\u00A0\u2000-\u200B\u202F\u205F\u3000]/g, ' '],
  [/\u2192/g, '->'],
  [/\u2190/g, '<-'],
  [/[\u2022\u25CF]/g, '*'],
  [/[\u2611\u2713\u2714]/g, 'X'],
  [/[\u2610\u25A1\u25A2]/g, '[ ]'],
  [/[\u200B-\u200D\uFEFF\u00AD]/g, ''],
]
export function winAnsiSafe(text) {
  let s = String(text ?? '')
  for (const [re, to] of WINANSI_SWAPS) s = s.replace(re, to)
  // Keep printable ASCII + WinAnsi Latin-1 supplement; replace unencodable chars cleanly.
  return s.replace(/[^\n\r\t \x20-\x7E\xA0-\xFF€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/g, '?')
}

// ---------- Reading existing AcroForm fields ----------
function fieldPageMap(doc) {
  const map = new Map() // widget ref tag -> 1-based page number
  const pages = doc.getPages()
  for (let i = 0; i < pages.length; i++) {
    const annots = pages[i].node.lookup(PDFName.of('Annots'))
    if (!(annots instanceof PDFArray)) continue
    for (const ref of annots.asArray()) {
      if (ref instanceof PDFRef) map.set(ref.tag, i + 1)
    }
  }
  return map
}

export function listFields(doc) {
  let fields
  try { fields = doc.getForm().getFields() } catch { return [] }
  if (!fields.length) return []
  const byWidget = fieldPageMap(doc)
  return fields.map((f) => {
    const name = f.getName()
    let page = 1
    try {
      const widgets = f.acroField.getWidgets()
      for (const w of widgets) {
        const pRef = w.P()
        if (pRef) {
          const idx = doc.getPages().findIndex((p) => p.ref.tag === pRef.tag)
          if (idx >= 0) { page = idx + 1; break }
        }
        const ref = doc.context.getObjectRef(w.dict)
        if (ref && byWidget.has(ref.tag)) { page = byWidget.get(ref.tag); break }
      }
    } catch { /* default page 1 */ }
    const readOnly = typeof f.isReadOnly === 'function' ? !!f.isReadOnly() : false
    if (f instanceof PDFTextField) {
      let value = ''
      try { value = f.getText() || '' } catch { value = '' }
      return { name, type: 'text', value, multiline: !!f.isMultiline?.(), readOnly, page }
    }
    if (f instanceof PDFCheckBox) {
      let checked = false
      try { checked = !!f.isChecked() } catch { checked = false }
      return { name, type: 'checkbox', checked, value: checked ? 'true' : 'false', readOnly, page }
    }
    if (f instanceof PDFRadioGroup) {
      let value = ''
      let options = []
      try { value = f.getSelected() || '' } catch { value = '' }
      try { options = f.getOptions() || [] } catch { options = [] }
      return { name, type: 'radio', value, options, readOnly, page }
    }
    if (f instanceof PDFDropdown) {
      let value = ''
      let options = []
      try { value = (f.getSelected() || []).join(', ') } catch { value = '' }
      try { options = f.getOptions() || [] } catch { options = [] }
      return { name, type: 'dropdown', value, options, readOnly, page }
    }
    if (f instanceof PDFOptionList) {
      let value = ''
      let options = []
      try { value = (f.getSelected() || []).join(', ') } catch { value = '' }
      try { options = f.getOptions() || [] } catch { options = [] }
      return { name, type: 'list', value, options, readOnly, page }
    }
    return { name, type: 'other', value: '', readOnly, page }
  })
}

// ---------- Matrix & geometry helpers ----------
function mulMat(m1, m2) {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ]
}
const applyPt = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

function boxOverlap(a, b) {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y)
  const x1 = Math.min(a.x + a.width, b.x + b.width), y1 = Math.min(a.y + a.height, b.y + b.height)
  if (x1 <= x0 || y1 <= y0) return 0
  const inter = (x1 - x0) * (y1 - y0)
  const smaller = Math.min(a.width * a.height, b.width * b.height)
  return smaller > 0 ? inter / smaller : 0
}

// ---------- Semantic field naming ----------
const SEMANTIC = [
  [/^(full\s*name|your\s*name|printed\s*name|applicant\s*name|customer\s*name|name)$/i, 'name'],
  [/^first\s*name$/i, 'first_name'],
  [/^last\s*name|surname|family\s*name$/i, 'last_name'],
  [/^(e-?mail(\s*address)?)$/i, 'email'],
  [/^(phone(\s*number)?|tel(ephone)?(\s*number)?|mobile|cell(\s*phone)?)$/i, 'phone'],
  [/^(date|today'?s\s*date)$/i, 'date'],
  [/^(dob|date\s*of\s*birth|birth\s*date)$/i, 'date_of_birth'],
  [/^(sign(ature)?|sign\s*here|signed(\s*by)?|authorized\s*signature)$/i, 'signature'],
  [/^(street\s*address|mailing\s*address|home\s*address|address)$/i, 'address'],
  [/^city$/i, 'city'],
  [/^(state|province|state\s*\/\s*province)$/i, 'state'],
  [/^(zip(\s*code)?|postal(\s*code)?)$/i, 'postal_code'],
  [/^country$/i, 'country'],
  [/^(company(\s*name)?|organi[sz]ation|employer|business\s*name)$/i, 'company'],
  [/^(job\s*title|title|role|position)$/i, 'title'],
  [/^(notes?|comments?|remarks?|additional\s*notes?)$/i, 'notes'],
  [/^i\s+agree\b|agree\s+to\b|accept\s+(the\s+)?terms/i, 'agree'],
]

function makeFieldName(rawLabel, kind, used) {
  let clean = String(rawLabel || '')
    .replace(/[_☐□▢⬜[\]()]/g, ' ')
    .replace(/^\s*(?:\d+[.)]|[a-z][.)])\s+/i, '')
    .replace(/[:*#]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  let base = ''
  if (clean) {
    for (const [re, name] of SEMANTIC) {
      if (re.test(clean)) { base = name; break }
    }
    if (!base) {
      // Take up to first 5 meaningful words for a concise readable name.
      const words = clean.toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').trim().split(/\s+/).filter(Boolean)
      base = words.slice(0, 5).join('_').slice(0, 36).replace(/_+$/, '')
    }
  }
  if (!base) base = kind === 'checkbox' ? 'checkbox' : 'field'
  if (/^\d/.test(base)) base = `field_${base}`
  if (!used.has(base)) { used.add(base); return base }
  for (let n = 2; n < 1000; n++) {
    const cand = `${base}_${n}`
    if (!used.has(cand)) { used.add(cand); return cand }
  }
  return `${base}_${Date.now()}`
}

// ---------- Vector path extraction from pdf.js operator list ----------
function extractVectors(opList, OPS) {
  const lines = [] // { x0, y0, x1, y1, horizontal, vertical, len }
  const rects = [] // { x, y, width, height }
  const STROKE_OPS = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke])
  const ALL_PAINT = new Set([...STROKE_OPS, OPS.fill, OPS.eoFill])
  const stack = []
  let ctm = [1, 0, 0, 1, 0, 0]
  let curPts = []

  const flushSubpath = (pts, closed, stroked) => {
    if (pts.length < 2) return
    // Check individual segments for horizontal / vertical lines.
    if (stroked) {
      const segCount = closed ? pts.length : pts.length - 1
      for (let k = 0; k < segCount; k++) {
        const a = pts[k], b = pts[(k + 1) % pts.length]
        const dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1])
        if (dx >= 40 && dy <= 2.5) {
          lines.push({ x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y: (a[1] + b[1]) / 2, len: dx, horizontal: true })
        }
      }
    }
    // Check if the subpath forms a closed axis-aligned rectangle (4 or 5 vertices).
    if (pts.length >= 4 && pts.length <= 6) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
      for (const [x, y] of pts) {
        if (x < minX) minX = x; if (y < minY) minY = y
        if (x > maxX) maxX = x; if (y > maxY) maxY = y
      }
      const w = maxX - minX, h = maxY - minY
      if (w >= 7 && h >= 7) {
        const axisAligned = pts.every(([x, y]) => (Math.abs(x - minX) <= 1.5 || Math.abs(x - maxX) <= 1.5) && (Math.abs(y - minY) <= 1.5 || Math.abs(y - maxY) <= 1.5))
        if (axisAligned) rects.push({ x: minX, y: minY, width: w, height: h, stroked })
      }
    }
  }

  const parseDrawOps = (arr, stroked) => {
    let pts = []
    let i = 0
    while (i < arr.length) {
      const op = arr[i]
      if (op === 0) { // moveTo
        if (pts.length >= 2) flushSubpath(pts, false, stroked)
        pts = [applyPt(ctm, arr[i + 1], arr[i + 2])]
        i += 3
      } else if (op === 1) { // lineTo
        pts.push(applyPt(ctm, arr[i + 1], arr[i + 2]))
        i += 3
      } else if (op === 2) { // curveTo
        pts.push(applyPt(ctm, arr[i + 5], arr[i + 6]))
        i += 7
      } else if (op === 3) { // quadraticCurveTo
        pts.push(applyPt(ctm, arr[i + 3], arr[i + 4]))
        i += 5
      } else if (op === 4) { // closePath
        flushSubpath(pts, true, stroked)
        pts = []
        i += 1
      } else {
        break
      }
    }
    if (pts.length >= 2) flushSubpath(pts, false, stroked)
  }

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i]
    const args = opList.argsArray[i]
    if (fn === OPS.save) stack.push([...ctm])
    else if (fn === OPS.restore) ctm = stack.pop() || [1, 0, 0, 1, 0, 0]
    else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) ctm = mulMat(ctm, args)
    else if (fn === OPS.constructPath && Array.isArray(args)) {
      // pdfjs v6: [paintOp, [Float32Array], minMax]
      if (typeof args[0] === 'number' && Array.isArray(args[1]) && args[1][0] && typeof args[1][0].length === 'number') {
        const paintOp = args[0]
        if (ALL_PAINT.has(paintOp)) parseDrawOps(args[1][0], STROKE_OPS.has(paintOp))
      } else if (Array.isArray(args[0]) && Array.isArray(args[1])) {
        // Legacy pdfjs format: [ops, coords]
        const ops = args[0], coords = args[1]
        let ci = 0
        curPts = []
        for (const o of ops) {
          if (o === OPS.moveTo) { if (curPts.length >= 2) flushSubpath(curPts, false, true); curPts = [applyPt(ctm, coords[ci++], coords[ci++])] }
          else if (o === OPS.lineTo) curPts.push(applyPt(ctm, coords[ci++], coords[ci++]))
          else if (o === OPS.rectangle) {
            const rx = coords[ci++], ry = coords[ci++], rw = coords[ci++], rh = coords[ci++]
            const p0 = applyPt(ctm, rx, ry), p1 = applyPt(ctm, rx + rw, ry), p2 = applyPt(ctm, rx + rw, ry + rh), p3 = applyPt(ctm, rx, ry + rh)
            flushSubpath([p0, p1, p2, p3], true, true)
          }
        }
        if (curPts.length >= 2) flushSubpath(curPts, false, true)
      }
    } else if (fn === OPS.rectangle && Array.isArray(args) && args.length >= 4) {
      const [rx, ry, rw, rh] = args
      const p0 = applyPt(ctm, rx, ry), p1 = applyPt(ctm, rx + rw, ry), p2 = applyPt(ctm, rx + rw, ry + rh), p3 = applyPt(ctm, rx, ry + rh)
      flushSubpath([p0, p1, p2, p3], true, true)
    }
  }
  return { lines, rects }
}

// ---------- Raster fallback for scanned forms (no text & no vectors) ----------
async function detectScannedRegions(pdf, page, pageView, rot) {
  const found = []
  try {
    const vp = page.getViewport({ scale: 1 })
    const w = Math.ceil(vp.width), h = Math.ceil(vp.height)
    if (w < 20 || h < 20 || w * h > 16e6) return []
    const cc = pdf.canvasFactory.create(w, h)
    cc.context.fillStyle = '#ffffff'
    cc.context.fillRect(0, 0, w, h)
    await page.render({ canvasContext: cc.context, viewport: vp }).promise
    const img = cc.context.getImageData(0, 0, w, h).data
    const dark = (x, y) => {
      const idx = (y * w + x) * 4
      return img[idx] < 160 && img[idx + 1] < 160 && img[idx + 2] < 160
    }
    // Scan for clean horizontal underlines (dark run >= 65px wide with predominantly white strip above).
    const visitedY = new Set()
    for (let y = 20; y < h - 10; y++) {
      if (visitedY.has(y)) continue
      let x = 10
      while (x < w - 10) {
        if (!dark(x, y)) { x++; continue }
        const start = x
        while (x < w - 10 && dark(x, y)) x++
        const run = x - start
        if (run >= 65 && run <= w * 0.85) {
          // Verify thin line (not a solid filled bar) and mostly white space above it.
          let whiteAbove = 0, totalAbove = 0
          for (let sx = start + 4; sx < x - 4; sx += 4) {
            for (let sy = Math.max(0, y - 14); sy < y - 3; sy += 3) {
              totalAbove++
              if (!dark(sx, sy)) whiteAbove++
            }
          }
          const thick = dark(start + Math.floor(run / 2), y + 4) && dark(start + Math.floor(run / 2), y - 4)
          if (!thick && totalAbove > 0 && whiteAbove / totalAbove > 0.92) {
            // Convert visual (x, y from top) -> PDF user space
            const [vx0, vy0] = [start, h - y]
            const [vx1, vy1] = [x, h - Math.max(0, y - 18)]
            const [px0, py0] = vp.convertToPdfPoint(start, y)
            const [px1, py1] = vp.convertToPdfPoint(x, Math.max(0, y - 18))
            found.push({
              kind: 'text',
              x: Math.min(px0, px1),
              y: Math.min(py0, py1),
              width: Math.abs(px1 - px0),
              height: Math.max(16, Math.abs(py1 - py0)),
              label: '',
              priority: 1,
            })
            for (let dy = -4; dy <= 4; dy++) visitedY.add(y + dy)
          }
        }
      }
    }
  } catch { /* raster scan best-effort */ }
  return found
}

// ---------- Detect fillable fields on a PDF ----------
export async function detectFields(buf, doc) {
  const pdfjs = await getPdfjs()
  const task = pdfjs.getDocument({ data: new Uint8Array(buf), verbosity: 0, isEvalSupported: false, disableFontFace: true, useSystemFonts: true })
  const used = new Set(listFields(doc).map((f) => f.name))
  const detected = []
  try {
    const pdf = await task.promise
    const pages = doc.getPages()
    for (let pIdx = 0; pIdx < Math.min(pdf.numPages, pages.length); pIdx++) {
      const page = await pdf.getPage(pIdx + 1)
      const pdfLibPage = pages[pIdx]
      const media = pdfLibPage.getMediaBox()
      const crop = pdfLibPage.getCropBox() || media
      const [bx, by, bw, bh] = [crop.x, crop.y, crop.width, crop.height]
      const rightEdge = bx + bw - 24
      const tc = await page.getTextContent()
      const items = tc.items
        .filter((it) => typeof it.str === 'string' && it.str.length > 0)
        .map((it) => {
          const [a, b, c, d, tx, ty] = it.transform
          const fs = Math.max(6, Math.hypot(a, b) || Math.hypot(c, d) || it.height || 11)
          const w = Math.max(it.width || 0, it.str.length * fs * 0.4)
          return { str: it.str, x: tx, y: ty, width: w, height: fs, fs, x1: tx + w, y0: ty - fs * 0.25, y1: ty + fs * 0.9 }
        })
      const opList = await page.getOperatorList()
      const { lines, rects } = extractVectors(opList, pdfjs.OPS)
      const candidates = []

      // Helper: text items inside a rectangle
      const textInside = (r, pad = 2) => items.filter((it) => {
        if (!it.str.trim()) return false
        const cx = it.x + it.width / 2, cy = it.y + it.fs * 0.3
        return cx >= r.x + pad && cx <= r.x + r.width - pad && cy >= r.y + pad && cy <= r.y + r.height - pad
      })

      // Helper: find nearest text label to the left, right, or directly above a candidate box.
      const labelLeft = (x, y, h, maxDist = 220) => {
        const cy = y + h / 2
        const hits = items.filter((it) => {
          const s = it.str.replace(/[_\s]+/g, '').trim()
          if (!s) return false
          const icy = it.y + it.fs * 0.35
          return Math.abs(icy - cy) <= Math.max(h, it.fs) * 0.9 && it.x1 <= x + 6 && x - it.x1 <= maxDist
        }).sort((a, b) => b.x1 - a.x1)
        if (!hits.length) return ''
        // Join contiguous label fragments on the same baseline going left.
        const seed = hits[0]
        const row = items.filter((it) => it.str.trim() && Math.abs(it.y - seed.y) <= seed.fs * 0.45 && it.x1 <= x + 6 && it.x >= seed.x - 160).sort((a, b) => a.x - b.x)
        let combined = ''
        for (let i = row.length - 1; i >= 0; i--) {
          if (i < row.length - 1 && row[i + 1].x - row[i].x1 > seed.fs * 2.5) break
          combined = `${row[i].str}${combined ? ' ' : ''}${combined}`
        }
        return combined.trim()
      }
      const labelRight = (x1, y, h, maxDist = 220) => {
        const cy = y + h / 2
        const hits = items.filter((it) => it.str.trim() && Math.abs((it.y + it.fs * 0.35) - cy) <= Math.max(h, it.fs) * 0.9 && it.x >= x1 - 4 && it.x - x1 <= maxDist).sort((a, b) => a.x - b.x)
        if (!hits.length) return ''
        const seed = hits[0]
        const row = hits.filter((it) => Math.abs(it.y - seed.y) <= seed.fs * 0.45)
        let combined = ''
        for (let i = 0; i < row.length; i++) {
          if (i > 0 && row[i].x - row[i - 1].x1 > seed.fs * 2.5) break
          combined += (combined ? ' ' : '') + row[i].str
        }
        return combined.trim()
      }
      const labelAbove = (x, y1, w, maxDist = 24) => {
        const hits = items.filter((it) => it.str.trim() && it.y >= y1 - 2 && it.y - y1 <= maxDist && it.x >= x - 12 && it.x <= x + Math.max(w, 80)).sort((a, b) => (a.y - b.y) || (a.x - b.x))
        return hits.slice(0, 3).map((it) => it.str.trim()).join(' ').trim()
      }

      // 1. Vector bordered rectangles (checkboxes and text boxes / form cells).
      for (const r of rects) {
        // Ignore full-page frames or tiny decorative dots.
        if (r.width > bw * 0.92 && r.height > bh * 0.85) continue
        if (!r.stroked) continue
        const inside = textInside(r)
        if (r.width >= 8 && r.width <= 24 && r.height >= 8 && r.height <= 24 && r.width / r.height >= 0.65 && r.width / r.height <= 1.5) {
          if (inside.length === 0) {
            const lbl = labelRight(r.x + r.width, r.y, r.height) || labelLeft(r.x, r.y, r.height) || labelAbove(r.x, r.y + r.height, r.width)
            candidates.push({ kind: 'checkbox', x: r.x, y: r.y, width: r.width, height: r.height, label: lbl, priority: 4 })
          }
          continue
        }
        if (r.width >= 40 && r.height >= 14 && r.height <= 220) {
          if (inside.length === 0) {
            const lbl = labelLeft(r.x, r.y, r.height) || labelAbove(r.x, r.y + r.height, r.width)
            candidates.push({ kind: 'text', multiline: r.height >= 40, x: r.x + 1, y: r.y + 1, width: r.width - 2, height: r.height - 2, label: lbl, priority: 4 })
          }
        }
      }

      // 2. Vector horizontal underlines (e.g., "Email: _________" drawn with a stroke line).
      for (const ln of lines) {
        if (ln.len < 40 || ln.len > bw * 0.92) continue
        // Skip lines that are just top/bottom edges of already detected rectangles.
        if (rects.some((r) => Math.abs(ln.x0 - r.x) < 4 && Math.abs(ln.x1 - (r.x + r.width)) < 4 && (Math.abs(ln.y - r.y) < 4 || Math.abs(ln.y - (r.y + r.height)) < 4))) continue
        const box = { x: ln.x0, y: ln.y + 1, width: ln.len, height: 18 }
        // Ignore underlines that actually have printed text sitting directly on top of them (underlined headings!).
        if (textInside(box, 1).length > 0) continue
        const lbl = labelLeft(ln.x0, ln.y, 18) || labelAbove(ln.x0, ln.y + 18, ln.len, 16) || items.filter((it) => it.str.trim() && it.x >= ln.x0 - 6 && it.x <= ln.x0 + 80 && ln.y - it.y >= 6 && ln.y - it.y <= 18).map((it) => it.str.trim()).join(' ')
        if (lbl) candidates.push({ kind: 'text', multiline: false, ...box, label: lbl, priority: 3 })
      }

      // 3. Text patterns: underscores (____), checkboxes (☐, □, [ ]), and colon-labels with blank space.
      // Group text items into visual lines (by baseline y).
      const textLines = []
      for (const it of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
        let row = textLines.find((r) => Math.abs(r.y - it.y) <= Math.max(r.fs, it.fs) * 0.45)
        if (!row) { row = { y: it.y, fs: it.fs, items: [] }; textLines.push(row) }
        row.items.push(it)
      }
      for (const row of textLines) {
        row.items.sort((a, b) => a.x - b.x)
        for (let idx = 0; idx < row.items.length; idx++) {
          const it = row.items[idx]
          const str = it.str
          const charW = str.length > 0 ? it.width / str.length : it.fs * 0.55

          // 3a. Inline or standalone checkbox characters: ☐, □, ▢, ⬜, [ ], [_], ( )
          const cbRe = /([☐□▢⬜]|\[\s*_?\s*\]|\(\s+\))/g
          for (const m of str.matchAll(cbRe)) {
            const cx = it.x + m.index * charW
            const cw = Math.max(11, Math.min(18, Math.max(m[0].length * charW, it.fs * 1.05)))
            const cy = it.y - it.fs * 0.15
            const afterInItem = str.slice(m.index + m[0].length).trim()
            const lbl = afterInItem || labelRight(cx + cw, cy, cw) || labelLeft(cx, cy, cw)
            candidates.push({ kind: 'checkbox', x: cx, y: cy, width: cw, height: cw, label: lbl, priority: 3 })
          }

          // 3b. Underscore / dot-leader runs inside a text item: "Full Name: __________" or "____"
          const ulRe = /(_{3,}|\.{6,})/g
          for (const m of str.matchAll(ulRe)) {
            const ux = it.x + m.index * charW
            const uw = Math.max(60, m[0].length * charW)
            const uy = it.y - it.fs * 0.2
            const uh = Math.max(16, it.fs * 1.45)
            const beforeInItem = str.slice(0, m.index).trim()
            const lbl = beforeInItem || labelLeft(ux, uy, uh) || labelAbove(ux, uy + uh, uw, 18)
            candidates.push({ kind: 'text', multiline: false, x: ux, y: uy, width: Math.min(uw, Math.max(60, rightEdge - ux)), height: uh, label: lbl, priority: 3 })
          }

          // 3c. Colon-label followed by blank horizontal space (e.g., "Department:        ")
          const trimmed = str.trim()
          if (/^[A-Za-z][A-Za-z0-9\s/().'-]{1,36}:$/.test(trimmed)) {
            const next = row.items[idx + 1]
            const availEnd = next ? next.x - 10 : rightEdge
            const fx = it.x1 + 6
            const fw = availEnd - fx
            const fy = it.y - it.fs * 0.2
            const fh = Math.max(16, it.fs * 1.45)
            // Skip if a higher-priority vector box or underline sits directly beneath or beside this label.
            const hasFieldBelow = candidates.some((c) => c.priority >= 3 && Math.abs(c.x - it.x) <= 28 && it.y >= c.y + c.height - 4 && it.y - (c.y + c.height) <= 28)
            const hasFieldBeside = candidates.some((c) => c.priority >= 3 && Math.abs((c.y + c.height / 2) - (fy + fh / 2)) <= fh && c.x >= it.x1 - 8 && c.x <= fx + 60)
            if (!hasFieldBelow && !hasFieldBeside && fw >= 70 && !candidates.some((c) => boxOverlap(c, { x: fx, y: fy, width: Math.min(fw, 220), height: fh }) > 0.2)) {
              candidates.push({ kind: 'text', multiline: false, x: fx, y: fy, width: Math.min(fw, 260), height: fh, label: trimmed, priority: 2 })
            }
          }
        }
      }

      // 4. Scanned PDF fallback: page has zero selectable text and zero vector strokes.
      if (!items.length && !lines.length && !rects.length) {
        const scanned = await detectScannedRegions(pdf, page, page.view, page.rotate || 0)
        candidates.push(...scanned)
      }

      // Deduplicate overlapping candidates (prefer higher priority, then larger area).
      candidates.sort((a, b) => (b.priority - a.priority) || (b.y - a.y) || (a.x - b.x))
      const accepted = []
      for (const c of candidates) {
        // Clamp cleanly inside page crop box.
        const x = Math.max(bx + 2, Math.min(bx + bw - 12, c.x))
        const y = Math.max(by + 2, Math.min(by + bh - 12, c.y))
        const width = Math.max(10, Math.min(bx + bw - 2 - x, c.width))
        const height = Math.max(10, Math.min(by + bh - 2 - y, c.height))
        const box = { ...c, x, y, width, height }
        if (accepted.some((k) => boxOverlap(k, box) > 0.35)) continue
        accepted.push(box)
      }
      // Order top-to-bottom, left-to-right for natural tab order and deterministic naming.
      accepted.sort((a, b) => (Math.abs(a.y - b.y) > 10 ? b.y - a.y : a.x - b.x))
      for (const a of accepted) {
        const name = makeFieldName(a.label, a.kind, used)
        detected.push({ pageIndex: pIdx, page: pIdx + 1, name, kind: a.kind, multiline: !!a.multiline, label: a.label, x: a.x, y: a.y, width: a.width, height: a.height })
      }
    }
  } finally {
    await task.destroy().catch(() => {})
  }
  return detected
}

function addDetectedFields(doc, detected, font) {
  const form = doc.getForm()
  for (const f of detected) {
    const page = doc.getPage(f.pageIndex)
    if (f.kind === 'checkbox') {
      const cb = form.createCheckBox(f.name)
      cb.addToPage(page, {
        x: f.x,
        y: f.y,
        width: f.width,
        height: f.height,
        borderWidth: 0.75,
        borderColor: rgb(0.35, 0.45, 0.6),
        backgroundColor: rgb(0.96, 0.98, 1),
      })
    } else {
      const tf = form.createTextField(f.name)
      if (f.multiline) tf.enableMultiline()
      tf.addToPage(page, {
        x: f.x,
        y: f.y,
        width: f.width,
        height: f.height,
        borderWidth: 0.5,
        borderColor: rgb(0.55, 0.65, 0.8),
        backgroundColor: rgb(0.96, 0.98, 1),
        font,
      })
    }
  }
  try { form.updateFieldAppearances(font) } catch { /* best-effort */ }
}

// ---------- Parsing field values ----------
export function parseValues(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw
  const text = String(raw || '').trim()
  if (!text) return {}
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
    } catch { /* fall through to line parser */ }
  }
  const out = {}
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const eq = trimmed.indexOf('=')
    const colon = trimmed.indexOf(':')
    const sep = eq > 0 ? eq : colon > 0 ? colon : -1
    if (sep < 1) continue
    const k = trimmed.slice(0, sep).trim()
    const v = trimmed.slice(sep + 1).trim()
    if (k) out[k] = v
  }
  return out
}

const normKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
const isTruthy = (v) => (typeof v === 'boolean' ? v : /^(true|yes|y|1|on|x|checked|✓|✔)$/i.test(String(v ?? '').trim()))
const isFalsy = (v) => (typeof v === 'boolean' ? !v : /^(false|no|n|0|off|unchecked|)$/i.test(String(v ?? '').trim()))

function formatFieldSummary(fields) {
  if (!fields.length) return 'No form fields found.'
  return fields.map((f) => {
    const opts = f.options?.length ? ` [${f.options.join(' | ')}]` : ''
    const val = f.type === 'checkbox' ? (f.checked ? 'checked' : 'unchecked') : f.value ? JSON.stringify(f.value) : '(empty)'
    return `${f.name} (${f.type}, p.${f.page})${opts}: ${val}`
  }).join('\n')
}

// ---------- Main tool handler ----------
export async function forms(ctx) {
  const action = ctx.opts.action || 'fill'
  const wantDetect = action === 'detect' || (action === 'fill' && ctx.opts.detectFields !== false)
  const wantFlatten = action === 'fill' && !!ctx.opts.flatten
  const values = action === 'fill' ? parseValues(ctx.opts.values) : {}
  const valueEntries = Object.entries(values)

  for (const input of ctx.inputs) {
    const buf = await fsp.readFile(input.abs)
    const doc = await load(input)
    if (wantDetect) await pdfjsCheck(buf, input)
    const font = await doc.embedFont(StandardFonts.Helvetica)
    let existing = listFields(doc)

    // Action: list only — inspects fields without creating a file.
    if (action === 'list') {
      ctx.data({ file: input.name, fields: existing })
      ctx.text(formatFieldSummary(existing))
      ctx.note(existing.length ? `${input.name}: ${existing.length} form ${existing.length === 1 ? 'field' : 'fields'}.` : `${input.name} has no fillable form fields yet (use Detect fillable fields to add them).`)
      ctx.step()
      continue
    }

    // Detect fields when requested and no AcroForm fields exist yet (or explicitly in detect mode).
    let detectedCount = 0
    if (wantDetect && (action === 'detect' || existing.length === 0)) {
      const detected = await detectFields(buf, doc)
      if (detected.length) {
        addDetectedFields(doc, detected, font)
        detectedCount = detected.length
        existing = listFields(doc)
      }
    }

    if (action === 'detect') {
      if (!detectedCount) {
        ctx.note(existing.length ? `${input.name} already has ${existing.length} form fields and no new empty fields were detected.` : `No fillable lines, boxes or checkboxes were detected in ${input.name}.`)
        ctx.text(formatFieldSummary(existing))
        ctx.step()
        continue
      }
      const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false })
      await ctx.save(`${input.base} (fillable).pdf`, bytes, { from: input })
      ctx.data({ file: input.name, detected: detectedCount, fields: existing })
      ctx.text(formatFieldSummary(existing))
      ctx.note(`${input.name}: detected ${detectedCount} fillable ${detectedCount === 1 ? 'field' : 'fields'} (${existing.map((f) => f.name).join(', ')}).`)
      ctx.step()
      continue
    }

    // Action: fill (and optionally detect + flatten)
    if (!existing.length) {
      throw why(`${input.name} has no fillable form fields${wantDetect ? ', and none could be detected automatically' : ''}.`, wantDetect ? 'Try a form with underlines, boxes, or labelled lines.' : 'Turn on "Detect fields on flat pages" to make a flat PDF fillable.')
    }

    const form = doc.getForm()
    const allFields = form.getFields()
    let filledCount = 0
    const unmatched = []
    for (const [rawKey, rawVal] of valueEntries) {
      const nk = normKey(rawKey)
      const match = allFields.find((f) => f.getName() === rawKey)
        || allFields.find((f) => f.getName().toLowerCase() === rawKey.toLowerCase())
        || allFields.find((f) => normKey(f.getName()) === nk)
      if (!match) { unmatched.push(rawKey); continue }
      if (match instanceof PDFTextField) {
        match.setText(winAnsiSafe(rawVal))
        filledCount++
      } else if (match instanceof PDFCheckBox) {
        if (isTruthy(rawVal)) match.check()
        else if (isFalsy(rawVal)) match.uncheck()
        else match.check()
        filledCount++
      } else if (match instanceof PDFRadioGroup || match instanceof PDFDropdown) {
        const opts = match.getOptions() || []
        const want = String(rawVal ?? '').trim()
        const picked = opts.find((o) => o === want) || opts.find((o) => o.toLowerCase() === want.toLowerCase())
        if (!picked) throw why(`"${want}" isn't one of ${match.getName()}'s choices (${opts.join(', ')}).`, 'Pick one of the listed choices.')
        match.select(picked)
        filledCount++
      } else if (match instanceof PDFOptionList) {
        const opts = match.getOptions() || []
        const wants = (Array.isArray(rawVal) ? rawVal : String(rawVal).split(',')).map((s) => String(s).trim()).filter(Boolean)
        const picked = wants.map((w) => opts.find((o) => o === w) || opts.find((o) => o.toLowerCase() === w.toLowerCase())).filter(Boolean)
        if (!picked.length) throw why(`None of "${wants.join(', ')}" matched ${match.getName()}'s choices (${opts.join(', ')}).`, null)
        match.select(picked)
        filledCount++
      }
    }

    // If no values were supplied, no fields were newly detected, and flatten wasn't requested: just inspect!
    if (!valueEntries.length && !detectedCount && !wantFlatten) {
      ctx.data({ file: input.name, fields: existing })
      ctx.text(formatFieldSummary(existing))
      ctx.note(`${input.name}: ${existing.length} form ${existing.length === 1 ? 'field' : 'fields'} listed (enter field = value lines to fill them).`)
      ctx.step()
      continue
    }

    try { form.updateFieldAppearances(font) } catch { /* best-effort */ }
    const snapshot = listFields(doc)
    if (wantFlatten) {
      try { form.flatten() } catch (e) { throw why(`Couldn't flatten the form in ${input.name}: ${e.message}`, null) }
    }
    const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false })
    const suffix = wantFlatten ? (filledCount ? 'filled, flattened' : 'flattened') : filledCount ? 'filled' : 'fillable'
    await ctx.save(`${input.base} (${suffix}).pdf`, bytes, { from: input })
    ctx.data({ file: input.name, detected: detectedCount, filled: filledCount, flattened: wantFlatten, fields: snapshot })
    ctx.text(formatFieldSummary(snapshot))
    const parts = []
    if (detectedCount) parts.push(`${detectedCount} detected`)
    if (filledCount) parts.push(`${filledCount} filled`)
    if (wantFlatten) parts.push('flattened')
    if (unmatched.length) parts.push(`unmatched: ${unmatched.join(', ')}`)
    ctx.note(`${input.name}: ${parts.join(', ') || 'saved'}.`)
    ctx.step()
  }
}
