// A meeting's Word file, ready to send as it is: from the nodes shared/meetdoc.js reads a meeting
// into, with its pictures as bytes. The same in the page (Save as Word, Export…) and on the server
// (a zip of meetings), as docx writes it without a browser. Word's own structure throughout, so it
// reads as a document made in Word does:
//   - Title, then Heading 1 to 3 (each with its outline level, so Word's navigation pane lists them),
//     Normal text in Calibri 11 pt with room between paragraphs, Quote, Caption, List Paragraph.
//   - Real lists: bullets, numbers (each list counting from its own start), checklists' boxes.
//   - Tables with a header row (shaded, repeated on each page) and columns sized to what's in them.
//   - Pictures in line, as wide as the page at most, with a caption under each and alt text.
//   - A transcript's speaker in bold and the time quieter, a turn kept on one page.
//   - From the second page, the title and date at the top; on every page, its number of how many.
//   - Links that work: a web or mail address, and a contents list's to where each meeting starts.
// meetDocx(nodes, { title, date, paper }) -> the .docx's bytes (Uint8Array). paper: 'a4' or 'letter'.
// An image node carries its picture as data (bytes) or src (a data: URL), with width and height in
// px; one Word can't show (not a PNG, JPEG, GIF or BMP) or without either is left out.
import { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ExternalHyperlink, InternalHyperlink, Bookmark, ImageRun, LevelFormat, AlignmentType, BorderStyle, Header, Footer, PageNumber, ShadingType, TableLayoutType } from 'docx'

const FONT = 'Arial'
const INK = '1F1F1F'
const ACCENT = '1F3A5F' // headings: a deep blue, calm on white
const QUIET = '6E6E73'
const LINE = 'D0D4DA'
const PAPER = { a4: { width: 11906, height: 16838 }, letter: { width: 12240, height: 15840 } }
const MARGIN = 1440 // an inch, Word's own
const TWIP_PX = 15 // twips in a CSS pixel (96 to the inch)
const HEADINGS = [HeadingLevel.TITLE, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3]

const STYLES = {
  default: {
    document: { run: { font: FONT, size: 21, color: INK }, paragraph: { spacing: { after: 140, line: 276 } } },
    title: { run: { font: FONT, size: 44, bold: true, color: '111111' }, paragraph: { spacing: { after: 100 }, keepNext: true } },
    heading1: { run: { font: FONT, size: 28, bold: true, color: ACCENT }, paragraph: { spacing: { before: 360, after: 120 }, keepNext: true, keepLines: true, outlineLevel: 0 } },
    heading2: { run: { font: FONT, size: 24, bold: true, color: ACCENT }, paragraph: { spacing: { before: 280, after: 100 }, keepNext: true, keepLines: true, outlineLevel: 1 } },
    heading3: { run: { font: FONT, size: 21, bold: true, color: '3A3A3C' }, paragraph: { spacing: { before: 220, after: 80 }, keepNext: true, keepLines: true, outlineLevel: 2 } },
    listParagraph: { paragraph: { spacing: { after: 60 } } },
    hyperlink: { run: { color: '1F5FBF', underline: { type: 'single', color: '1F5FBF' } } },
  },
  paragraphStyles: [
    // (Normal says its font too: Quick Look and Pages read a paragraph's style, not the document's defaults.)
    { id: 'Normal', name: 'Normal', quickFormat: true, run: { font: FONT, size: 21, color: INK }, paragraph: { spacing: { after: 140, line: 276 } } },
    { id: 'Quote', name: 'Quote', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { italics: true, color: '4A4A4F' }, paragraph: { indent: { left: 567 }, spacing: { before: 80, after: 140 }, border: { left: { style: BorderStyle.SINGLE, size: 12, color: LINE, space: 8 } } } },
    { id: 'Caption', name: 'caption', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 18, color: '4A4A4F' }, paragraph: { spacing: { before: 60, after: 240 }, keepLines: true } },
    { id: 'Lead', name: 'Lead', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 23, color: '3A3A3C' }, paragraph: { spacing: { after: 120 } } },
    { id: 'Subtitle', name: 'Subtitle', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 20, color: QUIET }, paragraph: { spacing: { after: 280 } } },
    { id: 'Picture', name: 'Picture', basedOn: 'Normal', next: 'Caption', run: {}, paragraph: { spacing: { before: 120, after: 0 }, keepNext: true } },
    { id: 'TableText', name: 'Table Text', basedOn: 'Normal', next: 'TableText', run: { size: 20 }, paragraph: { spacing: { before: 40, after: 40, line: 252 } } },
    { id: 'Turn', name: 'Transcript', basedOn: 'Normal', next: 'Turn', run: {}, paragraph: { spacing: { after: 120 }, keepLines: true } },
  ],
  characterStyles: [
    { id: 'Time', name: 'Time', basedOn: 'DefaultParagraphFont', run: { size: 18, color: QUIET } },
    { id: 'Code', name: 'Code', basedOn: 'DefaultParagraphFont', run: { font: 'Menlo', size: 19 } },
  ],
}

// A list's own numbers (each list counting from its start) and bullets, a level indented each.
const levels = (format, text) => Array.from({ length: 6 }, (_, level) => ({ level, format, text: text(level), alignment: AlignmentType.START, style: { paragraph: { indent: { left: 567 * (level + 1), hanging: 340 } } } }))
const NUMBERING = { config: [
  { reference: 'bullets', levels: levels(LevelFormat.BULLET, (l) => ['•', '◦', '▪', '•', '◦', '▪'][l]) },
  { reference: 'numbers', levels: levels(LevelFormat.DECIMAL, (l) => `%${l + 1}.`) },
  { reference: 'check', levels: levels(LevelFormat.BULLET, () => '☐') },
  { reference: 'checked', levels: levels(LevelFormat.BULLET, () => '☑') },
] }

const KINDS = [['png', [0x89, 0x50, 0x4e, 0x47]], ['jpg', [0xff, 0xd8, 0xff]], ['gif', [0x47, 0x49, 0x46, 0x38]], ['bmp', [0x42, 0x4d]]]
const kindOf = (b) => KINDS.find(([, sig]) => sig.every((x, i) => b[i] === x))?.[0] || null
function bytesOf(a) {
  if (a.data) return a.data instanceof Uint8Array ? a.data : new Uint8Array(a.data)
  const m = /^data:[^;,]*;base64,(.+)$/i.exec(a.src || '')
  if (!m) return null
  const bin = atob(m[1])
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}
const plain = (rs) => (rs || []).map((r) => (r.type === 'hardBreak' ? ' ' : r.text || '')).join('').replace(/\s+/g, ' ').trim()

export async function meetDocx(nodes, { title = '', date = '', paper = 'a4' } = {}) {
  const page = PAPER[paper] || PAPER.a4
  const textWidth = page.width - 2 * MARGIN
  const widePx = Math.floor(textWidth / TWIP_PX) - 1
  const tallPx = Math.floor((page.height - 2 * MARGIN) / TWIP_PX) - 80
  let lists = 0
  let pictures = 0

  const runs = (rs = [], extra = {}) => {
    const out = []
    for (const r of rs) {
      if (r.type === 'hardBreak') { out.push(new TextRun({ break: 1 })); continue }
      if (r.type !== 'text' || !r.text) continue
      const m = Object.fromEntries((r.marks || []).map((k) => [k.type, k.attrs || true]))
      const o = { text: r.text, bold: !!m.bold || undefined, italics: !!m.italic || undefined, strike: !!m.strike || undefined, ...(m.code ? { style: 'Code' } : {}), ...(m.muted ? { style: 'Time' } : {}), ...extra }
      const href = m.link?.href
      if (href && href.startsWith('#')) out.push(new InternalHyperlink({ anchor: href.slice(1), children: [new TextRun({ ...o, style: 'Hyperlink' })] }))
      else if (href) out.push(new ExternalHyperlink({ link: href, children: [new TextRun({ ...o, style: 'Hyperlink' })] }))
      else out.push(new TextRun(o))
    }
    return out
  }

  // A picture as wide as the page at most (wide: a picture of the screen, which a small one grows
  // to twice its size towards), never taller than the page, named as Word names them with its alt text.
  const picture = (n) => {
    const a = n.attrs || {}
    const data = bytesOf(a)
    const type = data && kindOf(data)
    const w0 = Number(a.width), h0 = Number(a.height)
    if (!type || !(w0 > 0) || !(h0 > 0)) return null
    const f = Math.min(a.wide ? 2 : 1, widePx / w0, tallPx / h0)
    const alt = String(a.alt || plain(a.caption)).replace(/\s+/g, ' ').trim().slice(0, 300)
    return new ImageRun({ type, data, transformation: { width: Math.max(1, Math.round(w0 * f)), height: Math.max(1, Math.round(h0 * f)) }, altText: { name: `Picture ${++pictures}`, title: alt.slice(0, 80) || undefined, description: alt || undefined } })
  }

  // A table's columns, sized by how much is in each (a long What, a short Who and When).
  const table = (n, ind) => {
    const rows = n.content || []
    const cols = Math.max(1, ...rows.map((r) => (r.content || []).length))
    const weight = Array.from({ length: cols }, (_, i) => Math.min(60, Math.max(8, ...rows.map((r) => plain(r.content?.[i]?.content?.flatMap((p) => p.content || [])).length))))
    const all = weight.reduce((a, b) => a + b, 0)
    const width = textWidth - ind
    const widths = weight.map((w) => Math.round((w / all) * width))
    const edge = { style: BorderStyle.SINGLE, size: 4, color: LINE }
    return new Table({
      width: { size: Math.round((width / textWidth) * 100), type: WidthType.PERCENTAGE },
      columnWidths: widths,
      layout: TableLayoutType.FIXED,
      indent: ind ? { size: ind, type: WidthType.DXA } : undefined,
      borders: { top: edge, bottom: edge, left: edge, right: edge, insideHorizontal: edge, insideVertical: edge },
      rows: rows.map((r, i) => new TableRow({
        tableHeader: i === 0 && (r.content || []).some((c) => c.type === 'tableHeader'),
        cantSplit: true,
        children: Array.from({ length: cols }, (_, j) => {
          const c = r.content?.[j]
          const head = c?.type === 'tableHeader'
          return new TableCell({
            width: { size: widths[j], type: WidthType.DXA },
            margins: { top: 60, bottom: 60, left: 100, right: 100 },
            ...(head ? { shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'EEF1F5' } } : {}),
            children: (c?.content?.length ? c.content : [{ type: 'paragraph' }]).map((p) => new Paragraph({ style: 'TableText', children: runs(p.content, head ? { bold: true } : {}) })),
          })
        }),
      })),
    })
  }

  const blocks = (list = [], ctx = { level: -1, ind: 0 }) => {
    const out = []
    for (const n of list) {
      switch (n.type) {
        case 'heading': {
          const level = Math.min(3, Math.max(0, n.attrs?.level ?? 1))
          const children = runs(n.content)
          out.push(new Paragraph({ heading: HEADINGS[level], ...(n.attrs?.newPage ? { pageBreakBefore: true } : {}), children: n.attrs?.anchor ? [new Bookmark({ id: n.attrs.anchor, children })] : children }))
          break
        }
        case 'paragraph': {
          const facts = n.attrs?.facts
          out.push(new Paragraph({ ...(facts ? { style: 'Subtitle' } : n.attrs?.lead ? { style: 'Lead' } : n.attrs?.keep ? { style: 'Turn' } : {}), ...(ctx.quote ? { style: 'Quote' } : {}), ...(ctx.ind && !ctx.list ? { indent: { left: ctx.ind } } : {}), children: runs(n.content, facts ? { color: QUIET } : {}) }))
          break
        }
        // A list item's first paragraph carries its bullet or number; what else is in it is
        // indented under it, and a list in it is a level down.
        case 'bulletList': case 'orderedList': case 'taskList': {
          const level = ctx.level + 1
          const instance = ++lists
          for (const item of n.content || []) {
            const ref = n.type === 'bulletList' ? 'bullets' : n.type === 'orderedList' ? 'numbers' : item.attrs?.checked ? 'checked' : 'check'
            for (const [i, c] of (item.content || []).entries()) {
              if (c.type === 'paragraph') out.push(new Paragraph({ style: 'ListParagraph', children: runs(c.content), ...(i === 0 ? { numbering: { reference: ref, level: Math.min(5, level), instance: ref === 'numbers' ? instance : 0 } } : { indent: { left: 567 * (level + 1) } }) }))
              else out.push(...blocks([c], { ...ctx, level, ind: 567 * (level + 1), list: true }))
            }
          }
          break
        }
        case 'blockquote': out.push(...blocks(n.content, { ...ctx, quote: true })); break
        case 'codeBlock': for (const line of (n.content?.map((x) => x.text).join('') || '').split('\n')) out.push(new Paragraph({ spacing: { after: 0 }, children: [new TextRun({ text: line || ' ', style: 'Code' })] })); out.push(new Paragraph({ spacing: { after: 80 }, children: [] })); break
        case 'horizontalRule': out.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: LINE, space: 1 } }, children: [] })); break
        // A picture on a line of its own, its caption under it on the same page.
        case 'image': {
          const pic = picture(n)
          if (!pic) break
          const caption = n.attrs?.caption?.length ? n.attrs.caption : null
          out.push(new Paragraph({ style: 'Picture', ...(ctx.ind ? { indent: { left: ctx.ind } } : {}), ...(caption ? { keepNext: true } : { keepNext: false, spacing: { after: 200 } }), children: [pic] }))
          if (caption) out.push(new Paragraph({ style: 'Caption', ...(ctx.ind ? { indent: { left: ctx.ind } } : {}), children: runs(caption) }))
          break
        }
        case 'table': out.push(table(n, ctx.ind), new Paragraph({ spacing: { after: 120 }, children: [] })); break
        default: if (n.content) out.push(...blocks(n.content, ctx))
      }
    }
    return out
  }

  const quiet = { size: 17, color: QUIET }
  const top = [title, date].filter(Boolean).join('  ·  ')
  const doc = new Document({
    title: title || undefined,
    creator: 'Bridge AI',
    styles: STYLES,
    numbering: NUMBERING,
    features: { updateFields: false },
    sections: [{
      properties: { titlePage: true, page: { size: { width: page.width, height: page.height }, margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN, header: 708, footer: 708 } } },
      headers: {
        first: new Header({ children: [new Paragraph({ children: [] })] }),
        default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: top ? [new TextRun({ text: top, ...quiet })] : [] })] }),
      },
      footers: {
        first: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: ['Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES], ...quiet })] })] }),
        default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: ['Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES], ...quiet })] })] }),
      },
      children: blocks(nodes),
    }],
  })
  return new Uint8Array(await Packer.toArrayBuffer(doc))
}

// The paper where this is: US Letter in the US, Canada, Mexico and the Philippines, else A4 (as
// docpdf.js picks it for a PDF). locale: navigator.language in the page, the server's own there.
export const paperFor = (locale) => (/-(US|CA|MX|PH)\b/i.test(String(locale || '')) ? 'letter' : 'a4')
