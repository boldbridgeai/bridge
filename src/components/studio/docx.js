import { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ExternalHyperlink, ImageRun, LevelFormat, AlignmentType, BorderStyle } from 'docx'
import { docxStyles } from './look.js'

// A new Word file, from a document as a Tiptap JSON: headings, paragraphs with bold, italic,
// underline, strikethrough, code and links, bulleted and numbered lists (nested), checklists, tables, quotes (in
// Word's Quote style), code blocks, rules and pictures. Studio makes a new document with it; a Word
// file that's already there is saved by ooxml.js, which keeps all of it. look: the fonts, sizes and
// colours to give it (look.js). A heading stays on the page with what follows it. A meeting's export
// (meetings/exporting.js) adds a few of its own: a muted mark (a time, in grey), a paragraph kept
// whole on one page (keep), a picture's caption under it, never a page apart, and a heading on a new
// page (newPage: each meeting of several exported together).
const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6]

function runs(nodes = [], extra = {}) {
  const out = []
  for (const n of nodes) {
    if (n.type === 'hardBreak') { out.push(new TextRun({ break: 1 })); continue }
    if (n.type === 'image') { const r = image(n); if (r) out.push(r); continue }
    if (n.type !== 'text') continue
    const marks = Object.fromEntries((n.marks || []).map((m) => [m.type, m.attrs || true]))
    const style = { text: n.text, bold: !!marks.bold, italics: !!marks.italic, underline: marks.underline ? {} : undefined, strike: !!marks.strike, ...(marks.code ? { font: 'Menlo' } : {}), ...(marks.muted ? { color: '6E6E73' } : {}), ...extra }
    if (marks.link?.href) out.push(new ExternalHyperlink({ link: marks.link.href, children: [new TextRun({ ...style, style: 'Hyperlink' })] }))
    else out.push(new TextRun(style))
  }
  return out
}

// A picture in the document (a data: URL, as Studio holds them), at its own size up to the page's.
// One with a caption (a meeting's picture of the screen) has a thin grey edge, so a white one doesn't
// run into the page. Its format is read from its bytes, not from what its URL says: Word shows a
// PNG, JPEG, GIF or BMP in line, and nothing else (a WebP, a HEIC), so anything else is left out
// (null) rather than put in a file Word can't show it in. Each is named as Word names them (Picture
// 1, 2…), with its alt text (its own, or its caption's words), which Word and screen readers show.
const KINDS = [['png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]], ['jpg', [0xff, 0xd8, 0xff]], ['gif', [0x47, 0x49, 0x46, 0x38]], ['bmp', [0x42, 0x4d]]]
const pictureKind = (data) => KINDS.find(([, sig]) => sig.every((b, i) => data[i] === b))?.[0] || null
let pictures = 0
function image(n) {
  const m = /^data:[^;,]*;base64,(.+)$/i.exec(n.attrs?.src || '')
  if (!m) return null
  const bin = atob(m[1])
  const data = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i)
  const type = pictureKind(data)
  if (!type) return null
  const w = Math.min(600, Number(n.attrs?.width) || 480)
  const h = Number(n.attrs?.height) ? Math.round((Number(n.attrs.height) * w) / (Number(n.attrs.width) || w)) : Math.round(w * 0.6)
  if (!(w >= 1 && h >= 1)) return null
  const caption = Array.isArray(n.attrs?.caption) ? n.attrs.caption : null
  const edge = caption ? { outline: { type: 'solidFill', solidFillType: 'rgb', value: 'D1D1D6', width: 9525 } } : {}
  const alt = String(n.attrs?.alt || (caption || []).map((x) => x.text || '').join('')).replace(/\s+/g, ' ').trim().slice(0, 300)
  return new ImageRun({ type, data, transformation: { width: w, height: h }, altText: { name: `Picture ${++pictures}`, description: alt || undefined }, ...edge })
}

function blocks(nodes = [], ctx = { list: null, level: 0 }) {
  const out = []
  for (const n of nodes) {
    switch (n.type) {
      case 'heading': out.push(new Paragraph({ heading: HEADINGS[(n.attrs?.level || 1) - 1], keepNext: true, ...(n.attrs?.newPage ? { pageBreakBefore: true } : {}), children: runs(n.content) })); break
      case 'paragraph': out.push(new Paragraph({ children: runs(n.content), ...(n.attrs?.keep ? { keepLines: true } : {}) })); break
      // A list item's first paragraph carries its bullet or number; what follows in it is indented
      // under it, and a list inside it is a level down.
      case 'bulletList': case 'orderedList': {
        const ref = n.type === 'bulletList' ? 'bullets' : 'numbers'
        const level = ctx.list ? ctx.level + 1 : 0
        for (const item of n.content || []) {
          for (const [i, c] of (item.content || []).entries()) {
            if (c.type === 'paragraph') out.push(new Paragraph({ children: runs(c.content), ...(i === 0 ? { numbering: { reference: ref, level } } : { indent: { left: 720 * (level + 1) } }) }))
            else out.push(...blocks([c], { list: ref, level }))
          }
        }
        break
      }
      // A checklist: each item's box, ticked or not, as a list's bullet (how Word keeps one).
      case 'taskList': {
        const level = ctx.list ? ctx.level + 1 : 0
        for (const item of n.content || []) {
          const ref = item.attrs?.checked ? 'checked' : 'check'
          for (const [i, c] of (item.content || []).entries()) {
            if (c.type === 'paragraph') out.push(new Paragraph({ children: runs(c.content), ...(i === 0 ? { numbering: { reference: ref, level } } : { indent: { left: 720 * (level + 1) } }) }))
            else out.push(...blocks([c], { list: ref, level }))
          }
        }
        break
      }
      case 'blockquote': for (const p of n.content || []) { if (p.type === 'paragraph') out.push(new Paragraph({ style: 'Quote', children: runs(p.content) })); else out.push(...blocks([p], ctx)) } break
      case 'codeBlock': for (const line of (n.content?.map((t) => t.text).join('') || '').split('\n')) out.push(new Paragraph({ children: [new TextRun({ text: line, font: 'Menlo', size: 20 })] })); break
      case 'horizontalRule': out.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'BBBBBB', space: 1 } }, children: [] })); break
      // A picture on a line of its own (left out, with its caption, when Word couldn't show it).
      case 'image': {
        const pic = image(n)
        if (!pic) break
        const caption = Array.isArray(n.attrs?.caption) && n.attrs.caption.length ? n.attrs.caption : null
        out.push(new Paragraph({ children: [pic], ...(caption ? { keepNext: true, spacing: { before: 120 } } : {}) }))
        if (caption) out.push(new Paragraph({ children: runs(caption, { size: 18 }), keepLines: true, spacing: { after: 200 } }))
        break
      }
      case 'table': out.push(table(n)); break
      default: if (n.content) out.push(...blocks(n.content, ctx))
    }
  }
  return out
}

function table(n) {
  const rows = (n.content || []).map((r) => new TableRow({
    children: (r.content || []).map((c) => new TableCell({ children: blocks(c.content || [{ type: 'paragraph' }]), columnSpan: c.attrs?.colspan || 1, rowSpan: c.attrs?.rowspan || 1 })),
  }))
  return new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } })
}

// Word's own Quote style (indented, italic, grey), which a quote is written in.
const QUOTE = { id: 'Quote', name: 'Quote', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { italics: true, color: '595959' }, paragraph: { indent: { left: 720, right: 720 }, spacing: { before: 120, after: 120 } } }
const levels = (format, text) => Array.from({ length: 6 }, (_, level) => ({ level, format, text: text(level), alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } } }))
export async function docxOf(json, look = null) {
  pictures = 0
  const doc = new Document({
    styles: { ...docxStyles(look), paragraphStyles: [QUOTE] },
    numbering: { config: [
      { reference: 'bullets', levels: levels(LevelFormat.BULLET, (l) => ['•', '◦', '▪', '•', '◦', '▪'][l]) },
      { reference: 'numbers', levels: levels(LevelFormat.DECIMAL, (l) => `%${l + 1}.`) },
      { reference: 'check', levels: levels(LevelFormat.BULLET, () => '☐') },
      { reference: 'checked', levels: levels(LevelFormat.BULLET, () => '☑') },
    ] },
    sections: [{ children: blocks(json?.content || []) }],
  })
  return new Uint8Array(await (await Packer.toBlob(doc)).arrayBuffer())
}
