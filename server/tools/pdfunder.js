// Translate PDF's words under its own: a page's original words taken out of the page where the
// translation is written over them, so the copy doesn't carry them (selectable, searchable, copied
// out) under white boxes. The page's content is read operator by operator, following where text is
// drawn (cm, q/Q, BT, Tm, Td, TD, T*, TL, Ts), and a run of text that starts inside one of the boxes
// (a Tj, TJ, ' or " and the shows after it until the text is placed afresh) is taken out; ' and "
// keep their move to the next line, and an /ActualText around it goes too. Only the page's own
// content is changed: words in a form XObject or a pattern, or drawn as a clip, stay, and so does
// anything on a page whose content can't be read here. pdfTranslate reads the page again after
// and says so when any of its original words are still there.
import { PDFArray, PDFName, PDFRawStream, PDFRef, decodePDFRawStream } from 'pdf-lib'

const WS = ' \t\n\r\f\0'
const DELIM = '()<>[]{}/%'
const isWs = (c) => WS.includes(c)
const isRegular = (c) => c !== undefined && !isWs(c) && !DELIM.includes(c)
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)$/
const SETS_TEXT_AT = new Set(['BT', 'Tm', 'Td', 'TD', 'T*'])
const SHOWS = new Set(['Tj', 'TJ', '\'', '"'])

const bail = (why) => { throw Object.assign(new Error(why), { code: 'unread' }) }
const skip = (s, i) => {
  for (;;) {
    while (i < s.length && isWs(s[i])) i++
    if (s[i] !== '%') return i
    while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++
  }
}
// One operand from i: its end, and its value where it's a number or a name.
function operand(s, i) {
  const c = s[i]
  if (c === '(') {
    let depth = 0
    for (let j = i; j < s.length; j++) {
      if (s[j] === '\\') { j++; continue }
      if (s[j] === '(') depth++
      else if (s[j] === ')' && --depth === 0) return { end: j + 1 }
    }
    bail('a string that doesn\'t end')
  }
  if (c === '<' && s[i + 1] === '<') {
    let j = i + 2
    for (;;) {
      j = skip(s, j)
      if (j >= s.length) bail('a dictionary that doesn\'t end')
      if (s[j] === '>' && s[j + 1] === '>') return { end: j + 2 }
      j = operand(s, j).end
    }
  }
  if (c === '<') {
    const j = s.indexOf('>', i)
    if (j < 0) bail('a hex string that doesn\'t end')
    return { end: j + 1 }
  }
  if (c === '[') {
    let j = i + 1
    for (;;) {
      j = skip(s, j)
      if (j >= s.length) bail('an array that doesn\'t end')
      if (s[j] === ']') return { end: j + 1 }
      j = operand(s, j).end
    }
  }
  if (c === '/') {
    let j = i + 1
    while (isRegular(s[j])) j++
    return { end: j, name: s.slice(i, j) }
  }
  let j = i
  while (isRegular(s[j])) j++
  if (j === i) bail(`a stray ${c}`)
  const tok = s.slice(i, j)
  if (NUMBER.test(tok)) return { end: j, num: Number(tok) }
  if (tok === 'true' || tok === 'false' || tok === 'null') return { end: j }
  return { end: j, op: tok }
}
// The operators in a content stream, each with its operands and where it is: [{ op, args, start, end }].
export function operators(s) {
  const out = []
  let args = []
  let i = 0
  for (;;) {
    i = skip(s, i)
    if (i >= s.length) break
    const o = operand(s, i)
    if (!o.op) { args.push({ ...o, start: i }); i = o.end; continue }
    let end = o.end
    if (o.op === 'BI') {
      // An inline picture: its dictionary to ID, then its bytes to EI (on its own between spaces).
      const id = /(^|[\s/\]>)])ID[\s]/g
      id.lastIndex = end
      const at = id.exec(s)
      if (!at) bail('a picture that doesn\'t end')
      const ei = /\sEI(?=[\s]|$)/g
      ei.lastIndex = at.index + at[0].length
      const stop = ei.exec(s)
      if (!stop) bail('a picture that doesn\'t end')
      end = stop.index + stop[0].length
    }
    out.push({ op: o.op, args, start: args[0]?.start ?? i, end })
    args = []
    i = end
  }
  return out
}

const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
]
const ID = [1, 0, 0, 1, 0, 0]

// Whether a point is in one of the boxes: { x, y (the line's start, on its baseline), width, fs, angle }.
export const inBoxes = (boxes, x, y) => boxes.some((b) => {
  const a = (b.angle || 0) * Math.PI / 180
  const dx = x - b.x, dy = y - b.y
  const u = dx * Math.cos(a) + dy * Math.sin(a)
  const v = -dx * Math.sin(a) + dy * Math.cos(a)
  return u >= -Math.max(2, b.fs * 0.5) && u <= b.width + 2 && v >= -b.fs * 0.35 && v <= b.fs * 0.9
})

// A content stream with the text that starts inside the boxes taken out: { text, removed }, or
// throws (code 'unread') when it can't be read.
export function strip(s, boxes) {
  const ops = operators(s)
  let ctm = ID, tm = ID, tlm = ID, tl = 0, rise = 0, mode = 0
  const saved = []
  const cut = [] // [start, end, put in its place]
  const marks = [] // marked content open now: { o (its operator), actual: it has an /ActualText, cut }
  let run = null // the shows since the text was last placed: whether they go
  const num = (o, k) => o.args[k]?.num ?? 0
  const move = (tx, ty) => { tlm = mul([1, 0, 0, 1, tx, ty], tlm); tm = tlm }
  for (const o of ops) {
    const { op } = o
    if (SETS_TEXT_AT.has(op) || op === '\'' || op === '"') run = null
    if (op === 'q') saved.push({ ctm, tl, rise, mode })
    else if (op === 'Q') ({ ctm, tl, rise, mode } = saved.pop() || { ctm, tl, rise, mode })
    else if (op === 'cm' && o.args.length === 6) ctm = mul(o.args.map((a) => a.num ?? 0), ctm)
    else if (op === 'BT') { tm = ID; tlm = ID }
    else if (op === 'Tm' && o.args.length === 6) { tlm = o.args.map((a) => a.num ?? 0); tm = tlm }
    else if (op === 'Td') move(num(o, 0), num(o, 1))
    else if (op === 'TD') { tl = -num(o, 1); move(num(o, 0), num(o, 1)) }
    else if (op === 'T*') move(0, -tl)
    else if (op === 'TL') tl = num(o, 0)
    else if (op === 'Ts') rise = num(o, 0)
    else if (op === 'Tr') mode = num(o, 0)
    else if (op === 'BDC' || op === 'BMC') marks.push({ o, actual: op === 'BDC' && /\/ActualText\b/.test(s.slice(o.start, o.end)), cut: false })
    else if (op === 'EMC') { const m = marks.pop(); if (m?.actual && m.cut) cut.push([m.o.start, m.o.end, `${m.o.args[0]?.name || '/Span'} BMC`]) }
    if (!SHOWS.has(op)) continue
    if (op === '"' && o.args.length < 3) bail('a " without its spacing')
    if (op === '\'' || op === '"') move(0, -tl)
    if (!run) {
      // Where this run starts: the text's origin, raised by Ts, on the page. (Drawn as a clip, it stays.)
      const at = mul([1, 0, 0, 1, 0, rise], mul(tm, ctm))
      run = { goes: mode < 4 && inBoxes(boxes, at[4], at[5]) }
    }
    if (!run.goes) continue
    if (mode >= 4) bail('text that clips what\'s drawn after it')
    cut.push([o.start, o.end, op === '\'' ? 'T*' : op === '"' ? `${s.slice(o.args[0].start, o.args[0].end)} Tw ${s.slice(o.args[1].start, o.args[1].end)} Tc T*` : ''])
    for (const m of marks) m.cut = true
  }
  if (!cut.length) return { text: s, removed: 0 }
  cut.sort((a, b) => a[0] - b[0])
  let out = ''
  let at = 0
  for (const [from, to, put] of cut) { out += s.slice(at, from) + (put ? ` ${put} ` : ' '); at = to }
  return { text: out + s.slice(at), removed: cut.filter((c) => !/BMC$/.test(c[2])).length }
}

// A page's content as one string (its streams joined), or null when one can't be read here.
function contentOf(doc, page) {
  const c = page.node.Contents()
  const list = c instanceof PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : c ? [c] : []
  const parts = []
  for (const st of list) {
    if (!(st instanceof PDFRawStream)) return null
    try { parts.push(Buffer.from(decodePDFRawStream(st).decode()).toString('latin1')) } catch { return null }
  }
  return parts.join('\n')
}

// The objects a page's content is kept in (its streams, and an array of them kept as one), by ref.
function contentRefs(doc, page) {
  const out = []
  const add = (x) => {
    if (x instanceof PDFRef) { out.push(x); add(doc.context.lookup(x)) } else if (x instanceof PDFArray) x.asArray().forEach(add)
  }
  add(page.node.get(PDFName.of('Contents')))
  return out
}

// Takes the text out of a page (pdf-lib's) where it starts inside the boxes: { removed, undo }, or
// null when the page's content can't be read here (it's left as it was). The page's old content goes
// from the file too (pdf-lib would write it, unused, as it was), unless another page draws it.
export function stripPage(doc, page, boxes) {
  const s = contentOf(doc, page)
  if (s == null || !boxes.length) return null
  let r
  try { r = strip(s, boxes) } catch (e) { if (e.code === 'unread') return null; throw e }
  if (!r.removed) return { removed: 0, undo: () => {} }
  const before = page.node.get(PDFName.of('Contents'))
  const others = new Set(doc.getPages().filter((p) => p !== page).flatMap((p) => contentRefs(doc, p)).map(String))
  const old = contentRefs(doc, page).filter((ref) => !others.has(String(ref))).map((ref) => [ref, doc.context.lookup(ref)])
  const ref = doc.context.register(doc.context.flateStream(Buffer.from(r.text, 'latin1')))
  page.node.set(PDFName.of('Contents'), doc.context.obj([ref]))
  for (const [x] of old) doc.context.delete(x)
  return {
    removed: r.removed,
    undo: () => {
      for (const [x, obj] of old) doc.context.assign(x, obj)
      page.node.set(PDFName.of('Contents'), before)
      doc.context.delete(ref)
    },
  }
}
