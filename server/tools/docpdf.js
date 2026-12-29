// Document-to-PDF tools: Private Markdown to PDF (md-to-pdf), Web Page to PDF (web-to-pdf), and
// Office files to PDF (office-to-pdf). Built on pdf-lib + sharp + marked + mammoth + exceljs
// (with LibreOffice soffice when installed on the computer). Blocks all remote/external URL loads
// by default unless explicitly opted in.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { marked } from 'marked'
import { PDFDocument, StandardFonts, PDFName, PDFString, rgb } from 'pdf-lib'
import * as office from '../office.js'
import { entriesIn, dataOf } from '../zip.js'
import * as webget from './webget.js'
import { winAnsiSafe } from './pdfforms.js'
import { why } from './why.js'
import { safePath } from '../files.js'

const IS_MAC = process.platform === 'darwin'
let sharpMod = null
try { sharpMod = (await import('sharp')).default } catch { sharpMod = null }
let canvasMod = null
async function getCanvas() {
  if (canvasMod !== null) return canvasMod
  try { canvasMod = await import('@napi-rs/canvas') } catch { canvasMod = false }
  return canvasMod
}

// Page dimensions in PDF points (72 pt = 1 in).
const PAGE_SIZES = {
  a4: [595.28, 841.89],
  letter: [612, 792],
  slide: [792, 445.5], // 16:9 widescreen presentation
}

// WinAnsi character check: Helvetica/Courier cover ASCII + WinAnsi Latin-1 supplement.
const WINANSI_RE = /^[\n\r\t \x20-\x7E\xA0-\xFF€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/
const isRemoteUrl = (u) => /^https?:/i.test(String(u || '').trim())
const isDataImage = (u) => /^data:image\/[a-z0-9.+-]+;base64,/i.test(String(u || '').trim())

// ---------- HTML entities & clean decoding ----------
const HTML_ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', copy: '©', reg: '®', trade: '™', bull: '•', middot: '·' }
function decodeHtml(s) {
  return String(s || '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return m
      try { return String.fromCodePoint(code) } catch { return m }
    }
    return HTML_ENT[e.toLowerCase()] ?? m
  })
}

// ---------- Safe local/data/opt-in-remote image loader ----------
// nearOk: the one origin a picture may come from on this computer or your network (a web page's
// own, at an address you typed: webget.js); one anywhere else near is left out, in near.
async function loadImage(src, { baseDir = null, baseUrl = null, allowRemote = false, blocked = [], near = [], nearOk = null, signal = null } = {}) {
  const raw = String(src || '').trim()
  if (!raw) return null
  if (isDataImage(raw)) {
    const idx = raw.indexOf(',')
    if (idx < 0) return null
    const buf = Buffer.from(raw.slice(idx + 1), 'base64')
    if (!buf.length || buf.length > 20e6) return null
    return normalizeImage(buf)
  }
  // Check remote URLs (including protocol-relative //host/path).
  let remoteHref = null
  if (raw.startsWith('//')) remoteHref = `https:${raw}`
  else if (isRemoteUrl(raw)) remoteHref = raw
  else if (baseUrl) {
    try {
      const resolved = new URL(raw, baseUrl)
      if (resolved.protocol === 'http:' || resolved.protocol === 'https:') remoteHref = resolved.href
    } catch { return null }
  }
  if (remoteHref) {
    if (!allowRemote) {
      blocked.push(remoteHref)
      return null
    }
    try {
      const res = await webget.get(remoteHref, { nearOk, most: 10e6, timeout: 10_000, signal, accept: 'image/*' })
      if (res.status < 200 || res.status >= 300 || !res.body.length) return null
      return normalizeImage(res.body)
    } catch (e) {
      if (e.code === 'near') near.push(remoteHref)
      return null
    }
  }
  // Local file image (relative to the source document's directory; never escapes baseDir).
  if (!baseDir) return null
  const cleanRel = raw.split(/[?#]/)[0].replace(/^file:\/\//i, '')
  let decodedRel
  try { decodedRel = decodeURIComponent(cleanRel) } catch { decodedRel = cleanRel }
  const root = await fsp.realpath(baseDir).catch(() => path.resolve(baseDir))
  const candidate = path.isAbsolute(decodedRel) ? decodedRel : path.resolve(root, decodedRel)
  const real = await fsp.realpath(candidate).catch(() => null)
  if (!real) return null
  const prefix = root.endsWith(path.sep) ? root : root + path.sep
  if (real !== root && !real.startsWith(prefix)) return null
  // (Nor one Bridge AI keeps out of, in a folder under the document's: files.js.)
  if (!await safePath(root, path.relative(root, real)).catch(() => null)) return null
  const st = await fsp.stat(real).catch(() => null)
  if (!st?.isFile() || st.size > 20e6) return null
  const buf = await fsp.readFile(real)
  return normalizeImage(buf)
}

const MOST_PIXELS = 100e6
async function normalizeImage(buf) {
  if (!sharpMod) {
    // Minimal PNG/JPEG detection when sharp is unavailable.
    if (buf[0] === 0x89 && buf[1] === 0x50) return { data: buf, type: 'png', width: 400, height: 300 }
    if (buf[0] === 0xff && buf[1] === 0xd8) return { data: buf, type: 'jpeg', width: 400, height: 300 }
    return null
  }
  try {
    // (A picture of more than 100 megapixels is left out: decoded, it would take gigabytes.)
    const img = sharpMod(buf, { failOn: 'none', limitInputPixels: MOST_PIXELS }).autoOrient()
    const meta = await img.metadata()
    if (!meta.width || !meta.height) return null
    const turned = (meta.orientation || 1) >= 5
    const width = turned ? meta.height : meta.width
    const height = turned ? meta.width : meta.height
    if (meta.hasAlpha) {
      const data = await img.png({ compressionLevel: 7 }).toBuffer()
      return { data, type: 'png', width, height }
    }
    const data = await img.jpeg({ quality: 88, mozjpeg: true }).toBuffer()
    return { data, type: 'jpeg', width, height }
  } catch {
    return null
  }
}

// ---------- Markdown AST -> structured blocks ----------
function scanRawHtmlRemotes(html, { allowRemote = false, blocked = [] }) {
  const s = String(html || '')
  const outImages = []
  // Check <img src="...">
  for (const m of s.matchAll(/<img\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi)) {
    const src = decodeHtml(m[1] ?? m[2] ?? m[3] ?? '').trim()
    const altM = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[0])
    const alt = decodeHtml(altM?.[1] ?? altM?.[2] ?? '')
    if (src) outImages.push({ type: 'image', src, alt })
  }
  // Check external <link>, <script>, <iframe>, <audio>, <video>, <source> and CSS url(...)
  if (!allowRemote) {
    for (const m of s.matchAll(/<(?:link|script|iframe|embed|object|audio|video|source)\b[^>]*\b(?:src|href|data)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
      const u = decodeHtml(m[1] ?? m[2] ?? m[3] ?? '').trim()
      if (isRemoteUrl(u) || u.startsWith('//')) blocked.push(u.startsWith('//') ? `https:${u}` : u)
    }
    for (const m of s.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]+))\s*\)/gi)) {
      const u = decodeHtml(m[1] ?? m[2] ?? m[3] ?? '').trim()
      if (isRemoteUrl(u) || u.startsWith('//')) blocked.push(u.startsWith('//') ? `https:${u}` : u)
    }
  }
  return outImages
}

function inlineTokensToRuns(tokens, style = {}, extraBlocks = [], opts = {}) {
  const runs = []
  for (const tk of tokens || []) {
    if (tk.type === 'text') {
      if (tk.tokens?.length) runs.push(...inlineTokensToRuns(tk.tokens, style, extraBlocks, opts))
      else runs.push({ text: decodeHtml(tk.text), ...style })
    } else if (tk.type === 'escape') {
      runs.push({ text: decodeHtml(tk.text), ...style })
    } else if (tk.type === 'strong') {
      runs.push(...inlineTokensToRuns(tk.tokens, { ...style, bold: true }, extraBlocks, opts))
    } else if (tk.type === 'em') {
      runs.push(...inlineTokensToRuns(tk.tokens, { ...style, italic: true }, extraBlocks, opts))
    } else if (tk.type === 'del') {
      runs.push(...inlineTokensToRuns(tk.tokens, { ...style, strike: true }, extraBlocks, opts))
    } else if (tk.type === 'codespan') {
      runs.push({ text: decodeHtml(tk.text), ...style, code: true })
    } else if (tk.type === 'br') {
      runs.push({ br: true })
    } else if (tk.type === 'link') {
      const href = /^https?:|^mailto:/i.test(tk.href || '') ? tk.href : null
      runs.push(...inlineTokensToRuns(tk.tokens, { ...style, href }, extraBlocks, opts))
    } else if (tk.type === 'image') {
      extraBlocks.push({ type: 'image', src: tk.href, alt: decodeHtml(tk.text || '') })
    } else if (tk.type === 'html') {
      const imgs = scanRawHtmlRemotes(tk.raw || tk.text, opts)
      extraBlocks.push(...imgs)
      const plain = decodeHtml(String(tk.raw || tk.text || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
      if (plain.trim()) runs.push({ text: plain, ...style })
    } else if (tk.tokens) {
      runs.push(...inlineTokensToRuns(tk.tokens, style, extraBlocks, opts))
    } else if (tk.text) {
      runs.push({ text: decodeHtml(tk.text), ...style })
    }
  }
  return runs
}

function mdTokensToBlocks(tokens, opts = {}) {
  const blocks = []
  for (const tk of tokens || []) {
    if (tk.type === 'space') continue
    if (tk.type === 'heading') {
      const extra = []
      const runs = inlineTokensToRuns(tk.tokens, {}, extra, opts)
      if (runs.length) blocks.push({ type: 'heading', level: tk.depth || 1, runs })
      blocks.push(...extra)
    } else if (tk.type === 'paragraph' || tk.type === 'text') {
      const extra = []
      const runs = tk.tokens ? inlineTokensToRuns(tk.tokens, {}, extra, opts) : [{ text: decodeHtml(tk.text || '') }]
      if (runs.some((r) => r.br || (r.text && r.text.trim()))) blocks.push({ type: 'paragraph', runs })
      blocks.push(...extra)
    } else if (tk.type === 'code') {
      blocks.push({ type: 'code', lang: tk.lang || '', text: String(tk.text || '') })
    } else if (tk.type === 'blockquote') {
      blocks.push({ type: 'blockquote', blocks: mdTokensToBlocks(tk.tokens, opts) })
    } else if (tk.type === 'list') {
      const items = (tk.items || []).map((it) => ({
        checked: it.task ? !!it.checked : null,
        blocks: mdTokensToBlocks(it.tokens, opts),
      }))
      blocks.push({ type: 'list', ordered: !!tk.ordered, start: Number(tk.start) || 1, items })
    } else if (tk.type === 'table') {
      const header = (tk.header || []).map((cell) => inlineTokensToRuns(cell.tokens, { bold: true }, [], opts))
      const rows = (tk.rows || []).map((row) => row.map((cell) => inlineTokensToRuns(cell.tokens, {}, [], opts)))
      blocks.push({ type: 'table', header, rows })
    } else if (tk.type === 'hr') {
      blocks.push({ type: 'hr' })
    } else if (tk.type === 'html') {
      const imgs = scanRawHtmlRemotes(tk.raw || tk.text, opts)
      blocks.push(...imgs)
      const cleaned = decodeHtml(String(tk.raw || tk.text || '').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, '')).trim()
      if (cleaned) blocks.push({ type: 'paragraph', runs: [{ text: cleaned }] })
    }
  }
  return blocks
}

export function markdownToBlocks(md, opts = {}) {
  const tokens = marked.lexer(String(md || '').replace(/\r\n?/g, '\n'), { gfm: true })
  return mdTokensToBlocks(tokens, opts)
}

// ---------- HTML parser -> structured blocks ----------
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])
const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'template', 'head', 'svg'])
const BLOCK_TAGS = new Set(['address', 'article', 'aside', 'blockquote', 'dd', 'details', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul'])

function parseAttrs(str) {
  const attrs = {}
  for (const m of String(str || '').matchAll(/([a-z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gi)) {
    attrs[m[1].toLowerCase()] = decodeHtml(m[2] ?? m[3] ?? m[4] ?? '')
  }
  return attrs
}

function parseHtmlTree(html) {
  const root = { tag: 'root', attrs: {}, children: [] }
  const stack = [root]
  const cleaned = String(html || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<!DOCTYPE[^>]*>/gi, '')
  const tokenRe = /<(\/?)([a-z][a-z0-9:-]*)([^>]*)>|([^<]+)/gi
  let m
  while ((m = tokenRe.exec(cleaned))) {
    const parent = stack[stack.length - 1]
    if (m[4] !== undefined) {
      if (m[4]) parent.children.push({ text: m[4] })
      continue
    }
    const closing = m[1] === '/'
    const tag = m[2].toLowerCase()
    const rawAttr = m[3] || ''
    const selfClose = /\/\s*$/.test(rawAttr) || VOID_TAGS.has(tag)
    if (closing) {
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tag === tag) { stack.length = i; break }
      }
      continue
    }
    const node = { tag, attrs: parseAttrs(rawAttr), children: [] }
    parent.children.push(node)
    if (!selfClose) stack.push(node)
  }
  return root
}

function collectHtmlRemotes(node, blocked) {
  if (!node || node.text !== undefined) return
  const t = node.tag
  if (t === 'link' || t === 'script' || t === 'iframe' || t === 'embed' || t === 'object' || t === 'audio' || t === 'video' || t === 'source') {
    const u = node.attrs?.href || node.attrs?.src || node.attrs?.data || ''
    if (isRemoteUrl(u) || u.startsWith('//')) blocked.push(u.startsWith('//') ? `https:${u}` : u)
  }
  if (node.attrs?.style) {
    for (const m of node.attrs.style.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]+))\s*\)/gi)) {
      const u = (m[1] ?? m[2] ?? m[3] ?? '').trim()
      if (isRemoteUrl(u) || u.startsWith('//')) blocked.push(u.startsWith('//') ? `https:${u}` : u)
    }
  }
  if (t === 'style') {
    const css = node.children.map((c) => c.text || '').join('')
    for (const m of css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]+))\s*\)|@import\s+(?:"([^"]*)"|'([^']*)')/gi)) {
      const u = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? '').trim()
      if (isRemoteUrl(u) || u.startsWith('//')) blocked.push(u.startsWith('//') ? `https:${u}` : u)
    }
  }
  for (const ch of node.children || []) collectHtmlRemotes(ch, blocked)
}

function findTitle(node) {
  if (!node || node.text !== undefined) return ''
  if (node.tag === 'title') return decodeHtml(node.children.map((c) => c.text || '').join('')).replace(/\s+/g, ' ').trim()
  for (const ch of node.children || []) {
    const got = findTitle(ch)
    if (got) return got
  }
  return ''
}

function htmlTextOf(node) {
  if (!node) return ''
  if (node.text !== undefined) return decodeHtml(node.text)
  if (SKIP_TAGS.has(node.tag)) return ''
  if (node.tag === 'br') return '\n'
  return (node.children || []).map(htmlTextOf).join('')
}

function htmlInlineRuns(nodes, style = {}, extraBlocks = [], { baseUrl = null } = {}) {
  const runs = []
  for (const n of nodes || []) {
    if (n.text !== undefined) {
      const txt = decodeHtml(n.text).replace(/\s+/g, ' ')
      if (txt) runs.push({ text: txt, ...style })
      continue
    }
    if (SKIP_TAGS.has(n.tag)) continue
    if (n.tag === 'br') { runs.push({ br: true }); continue }
    if (n.tag === 'img') {
      if (n.attrs?.src) extraBlocks.push({ type: 'image', src: n.attrs.src, alt: n.attrs.alt || '' })
      continue
    }
    let nextStyle = style
    if (n.tag === 'b' || n.tag === 'strong') nextStyle = { ...style, bold: true }
    else if (n.tag === 'i' || n.tag === 'em') nextStyle = { ...style, italic: true }
    else if (n.tag === 'code' || n.tag === 'kbd' || n.tag === 'samp') nextStyle = { ...style, code: true }
    else if (n.tag === 's' || n.tag === 'del' || n.tag === 'strike') nextStyle = { ...style, strike: true }
    else if (n.tag === 'a') {
      let href = n.attrs?.href || ''
      if (href && baseUrl && !/^[a-z]+:/i.test(href) && !href.startsWith('#')) {
        try { href = new URL(href, baseUrl).href } catch { href = '' }
      }
      nextStyle = { ...style, href: /^https?:|^mailto:/i.test(href) ? href : null }
    }
    runs.push(...htmlInlineRuns(n.children, nextStyle, extraBlocks, { baseUrl }))
  }
  return runs
}

function htmlNodesToBlocks(nodes, opts = {}) {
  const blocks = []
  let inlineBuf = []
  const flushInline = () => {
    if (!inlineBuf.length) return
    const extra = []
    const runs = htmlInlineRuns(inlineBuf, {}, extra, opts)
    inlineBuf = []
    // Trim leading/trailing whitespace-only runs.
    const clean = runs.filter((r, i, arr) => r.br || (r.text && (r.text.trim() || (i > 0 && i < arr.length - 1))))
    if (clean.some((r) => r.br || r.text?.trim())) blocks.push({ type: 'paragraph', runs: clean })
    blocks.push(...extra)
  }

  for (const n of nodes || []) {
    if (n.text !== undefined) {
      if (n.text.trim()) inlineBuf.push(n)
      else if (inlineBuf.length) inlineBuf.push(n)
      continue
    }
    if (SKIP_TAGS.has(n.tag)) continue
    if (!BLOCK_TAGS.has(n.tag) && n.tag !== 'img') {
      inlineBuf.push(n)
      continue
    }
    flushInline()
    const t = n.tag
    if (/^h[1-6]$/.test(t)) {
      const extra = []
      const runs = htmlInlineRuns(n.children, {}, extra, opts)
      if (runs.some((r) => r.text?.trim())) blocks.push({ type: 'heading', level: Number(t[1]), runs })
      blocks.push(...extra)
    } else if (t === 'p') {
      const extra = []
      const runs = htmlInlineRuns(n.children, {}, extra, opts)
      if (runs.some((r) => r.br || r.text?.trim())) blocks.push({ type: 'paragraph', runs })
      blocks.push(...extra)
    } else if (t === 'pre') {
      blocks.push({ type: 'code', lang: '', text: htmlTextOf(n).replace(/^\n+|\n+$/g, '') })
    } else if (t === 'blockquote') {
      blocks.push({ type: 'blockquote', blocks: htmlNodesToBlocks(n.children, opts) })
    } else if (t === 'hr') {
      blocks.push({ type: 'hr' })
    } else if (t === 'img') {
      if (n.attrs?.src) blocks.push({ type: 'image', src: n.attrs.src, alt: n.attrs.alt || '' })
    } else if (t === 'ul' || t === 'ol') {
      const items = (n.children || []).filter((c) => c.tag === 'li').map((li) => ({
        checked: null,
        blocks: htmlNodesToBlocks(li.children, opts),
      }))
      if (items.length) blocks.push({ type: 'list', ordered: t === 'ol', start: Number(n.attrs?.start) || 1, items })
    } else if (t === 'table') {
      const allRows = []
      const collectRows = (el) => {
        for (const c of el.children || []) {
          if (c.tag === 'tr') allRows.push(c)
          else if (['thead', 'tbody', 'tfoot'].includes(c.tag)) collectRows(c)
        }
      }
      collectRows(n)
      if (allRows.length) {
        const parseRow = (tr, forceBold = false) => (tr.children || []).filter((c) => c.tag === 'th' || c.tag === 'td').map((cell) => {
          const runs = htmlInlineRuns(cell.children, { bold: forceBold || cell.tag === 'th' }, [], opts)
          return runs.length ? runs : [{ text: '' }]
        })
        const firstIsHeader = (allRows[0].children || []).some((c) => c.tag === 'th')
        const header = firstIsHeader ? parseRow(allRows[0], true) : []
        const rows = (firstIsHeader ? allRows.slice(1) : allRows).map((tr) => parseRow(tr, false))
        blocks.push({ type: 'table', header, rows })
      }
    } else {
      blocks.push(...htmlNodesToBlocks(n.children, opts))
    }
  }
  flushInline()
  return blocks
}

export function htmlToBlocks(html, { baseUrl = null, allowRemote = false, blocked = [] } = {}) {
  const tree = parseHtmlTree(html)
  if (!allowRemote) collectHtmlRemotes(tree, blocked)
  const title = findTitle(tree)
  const findBody = (n) => {
    if (!n || n.text !== undefined) return null
    if (n.tag === 'body') return n
    for (const ch of n.children || []) { const b = findBody(ch); if (b) return b }
    return null
  }
  const body = findBody(tree) || tree
  return { title, blocks: htmlNodesToBlocks(body.children, { baseUrl }) }
}

// ---------- Pure-Node pdf-lib typographic layout engine ----------
const INK = rgb(0.11, 0.11, 0.13)
const MUTED = rgb(0.42, 0.44, 0.48)
const LINK_CLR = rgb(0.09, 0.36, 0.78)
const RULE_CLR = rgb(0.82, 0.84, 0.87)
const CODE_BG = rgb(0.95, 0.96, 0.98)
const QUOTE_BG = rgb(0.96, 0.97, 0.99)
const QUOTE_BAR = rgb(0.32, 0.52, 0.84)
const TH_BG = rgb(0.93, 0.95, 0.98)
const HEAD_SIZES = [21, 16, 13.5, 11.5, 10.5, 10]

async function renderUnicodeLinePng(line, maxW, lineHeight, fontSize) {
  const canvasLib = await getCanvas()
  if (!canvasLib?.createCanvas) return null
  const S = 2.5
  const cw = Math.max(20, Math.ceil(maxW * S))
  const ch = Math.max(12, Math.ceil(lineHeight * S))
  const canvas = canvasLib.createCanvas(cw, ch)
  const c = canvas.getContext('2d')
  c.fillStyle = '#ffffff'
  c.fillRect(0, 0, cw, ch)
  let x = 0
  for (const seg of line) {
    const fsz = (seg.size || fontSize) * S
    c.font = `${seg.italic ? 'italic ' : ''}${seg.bold ? 'bold ' : ''}${fsz}px ${seg.code ? 'Menlo, Consolas, monospace' : 'Helvetica, Arial, sans-serif'}`
    c.fillStyle = seg.href ? '#175cc7' : seg.muted ? '#6b707a' : '#1c1c21'
    c.fillText(seg.text, x, ch * 0.72)
    x += c.measureText(seg.text).width
  }
  return { data: canvas.toBuffer('image/png'), width: maxW, height: lineHeight }
}

export async function renderBlocksToPdf(blocks, {
  title = '',
  pageSize = 'a4',
  landscape = false,
  margin = 50,
  baseDir = null,
  baseUrl = null,
  allowRemote = false,
  blocked = [],
  near = [],
  nearOk = null,
  signal = null,
  pageNumbers = true,
} = {}) {
  const doc = await PDFDocument.create()
  doc.setCreator('Bridge AI')
  if (title) doc.setTitle(winAnsiSafe(title))

  const fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
    boldItalic: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
    mono: await doc.embedFont(StandardFonts.Courier),
    monoBold: await doc.embedFont(StandardFonts.CourierBold),
  }
  const pickFont = (r) => {
    if (r.code) return r.bold ? fonts.monoBold : fonts.mono
    if (r.bold && r.italic) return fonts.boldItalic
    if (r.bold) return fonts.bold
    if (r.italic) return fonts.italic
    return fonts.regular
  }

  const rawDims = PAGE_SIZES[pageSize] || PAGE_SIZES.a4
  const [PW, PH] = landscape && rawDims[0] < rawDims[1] ? [rawDims[1], rawDims[0]] : rawDims
  const M = Math.max(24, Math.min(100, Number(margin) || 50))
  const contentW = PW - 2 * M
  const topY = PH - M
  const bottomY = M + (pageNumbers ? 16 : 0)

  let page = doc.addPage([PW, PH])
  let y = topY
  const newPage = () => { page = doc.addPage([PW, PH]); y = topY }
  const ensure = (h) => { if (y - h < bottomY && y < topY - 4) newPage() }

  // Word-wrap inline runs into lines no wider than maxW.
  const measureRun = (text, r, size) => {
    const f = pickFont(r)
    const sz = r.code ? size * 0.9 : size
    return f.widthOfTextAtSize(winAnsiSafe(text), sz)
  }

  function wrapRuns(runs, maxW, size, { pre = false } = {}) {
    const lines = [[]]
    let cx = 0
    const pushSeg = (text, r, w) => {
      const line = lines[lines.length - 1]
      const last = line[line.length - 1]
      if (last && last.bold === !!r.bold && last.italic === !!r.italic && last.code === !!r.code && last.href === (r.href || null) && last.strike === !!r.strike && last.muted === !!r.muted) {
        last.text += text
        last.w += w
      } else {
        line.push({ text, bold: !!r.bold, italic: !!r.italic, code: !!r.code, strike: !!r.strike, href: r.href || null, muted: !!r.muted, size, w })
      }
      cx += w
    }
    const nextLine = () => { lines.push([]); cx = 0 }
    for (const r of runs) {
      if (r.br) { nextLine(); continue }
      const rawText = String(r.text || '')
      const parts = pre ? [rawText] : rawText.split(/(\s+)/).filter(Boolean)
      for (const part of parts) {
        if (!pre && /^\s+$/.test(part)) {
          if (cx === 0) continue
          const sw = measureRun(' ', r, size)
          if (cx + sw <= maxW) pushSeg(' ', r, sw)
          continue
        }
        const pw = measureRun(part, r, size)
        if (cx > 0 && cx + pw > maxW) nextLine()
        if (pw <= maxW) {
          pushSeg(part, r, pw)
          continue
        }
        // Long unbreakable token (URL or wide word): break by character.
        let chunk = ''
        for (const ch of [...part]) {
          const cw = measureRun(chunk + ch, r, size)
          if (chunk && cx + cw > maxW) {
            pushSeg(chunk, r, measureRun(chunk, r, size))
            nextLine()
            chunk = ch
          } else {
            chunk += ch
          }
        }
        if (chunk) pushSeg(chunk, r, measureRun(chunk, r, size))
      }
    }
    // Trim trailing empty lines except single blank line in pre.
    while (lines.length > 1 && !lines[lines.length - 1].length) lines.pop()
    return lines
  }

  function addLinkAnnotation(pg, x, y0, w, h, url) {
    try {
      const annot = doc.context.register(doc.context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [x, y0, x + w, y0 + h],
        Border: [0, 0, 0],
        A: { Type: 'Action', S: 'URI', URI: PDFString.of(url) },
      }))
      const had = pg.node.lookup(PDFName.of('Annots'))
      if (had && typeof had.push === 'function') had.push(annot)
      else pg.node.set(PDFName.of('Annots'), doc.context.obj([annot]))
    } catch { /* best-effort link */ }
  }

  async function drawWrappedLines(lines, { x, maxW, size, lineHeight, color = INK, bullet = null }) {
    for (let li = 0; li < lines.length; li++) {
      ensure(lineHeight)
      const base = y - size * 0.85
      if (li === 0 && bullet) bullet(page, base)
      const line = lines[li]
      const fullText = line.map((s) => s.text).join('')
      if (!WINANSI_RE.test(fullText)) {
        const png = await renderUnicodeLinePng(line, maxW, lineHeight, size)
        if (png) {
          const emb = await doc.embedPng(png.data)
          page.drawImage(emb, { x, y: y - lineHeight, width: png.width, height: png.height })
          y -= lineHeight
          continue
        }
      }
      let curX = x
      for (const seg of line) {
        const f = pickFont(seg)
        const sz = seg.code ? size * 0.9 : size
        const safe = winAnsiSafe(seg.text)
        const segW = f.widthOfTextAtSize(safe, sz)
        if (seg.code) {
          page.drawRectangle({ x: curX - 1.5, y: base - sz * 0.22, width: segW + 3, height: sz * 1.25, color: CODE_BG })
        }
        page.drawText(safe, {
          x: curX,
          y: base,
          size: sz,
          font: f,
          color: seg.href ? LINK_CLR : seg.muted ? MUTED : color,
        })
        if (seg.href) {
          page.drawLine({ start: { x: curX, y: base - 1.5 }, end: { x: curX + segW, y: base - 1.5 }, thickness: 0.5, color: LINK_CLR })
          addLinkAnnotation(page, curX, base - 2, segW, sz + 3, seg.href)
        }
        if (seg.strike) {
          page.drawLine({ start: { x: curX, y: base + sz * 0.3 }, end: { x: curX + segW, y: base + sz * 0.3 }, thickness: 0.6, color })
        }
        curX += segW
      }
      y -= lineHeight
    }
  }

  async function drawTable(block, ind) {
    const allRows = block.header?.length ? [block.header, ...(block.rows || [])] : (block.rows || [])
    if (!allRows.length) return
    const colCount = Math.max(1, ...allRows.map((r) => r.length))
    const tableW = contentW - ind
    const cellPadX = 5
    const cellPadY = 4
    const fontSize = colCount > 7 ? 7.5 : colCount > 5 ? 8.5 : 9.5
    const lineH = fontSize * 1.35

    // Estimate natural column weights from text length (clamped so no column starves).
    const weights = Array(colCount).fill(4)
    for (const row of allRows.slice(0, 60)) {
      for (let c = 0; c < colCount; c++) {
        const txt = (row[c] || []).map((r) => r.text || '').join('')
        weights[c] = Math.max(weights[c], Math.min(36, txt.length + 2))
      }
    }
    const totalWeight = weights.reduce((a, b) => a + b, 0)
    const minColW = Math.min(44, tableW / colCount)
    const colWidths = weights.map((w) => Math.max(minColW, (w / totalWeight) * tableW))
    const scale = tableW / colWidths.reduce((a, b) => a + b, 0)
    for (let c = 0; c < colCount; c++) colWidths[c] *= scale

    const layoutRow = (row) => {
      const cells = Array.from({ length: colCount }, (_, c) => {
        const runs = row[c] || [{ text: '' }]
        const lines = wrapRuns(runs, Math.max(16, colWidths[c] - cellPadX * 2), fontSize)
        return lines
      })
      const maxLines = Math.max(1, ...cells.map((ls) => ls.length))
      return { cells, height: maxLines * lineH + cellPadY * 2 }
    }

    const headerLayout = block.header?.length ? layoutRow(block.header) : null
    const drawRow = async (rl, isHeader) => {
      const x0 = M + ind
      page.drawRectangle({
        x: x0,
        y: y - rl.height,
        width: tableW,
        height: rl.height,
        color: isHeader ? TH_BG : undefined,
        borderColor: RULE_CLR,
        borderWidth: 0.5,
      })
      let cx = x0
      for (let c = 0; c < colCount; c++) {
        if (c > 0) page.drawLine({ start: { x: cx, y }, end: { x: cx, y: y - rl.height }, thickness: 0.5, color: RULE_CLR })
        let cy = y - cellPadY
        for (const line of rl.cells[c]) {
          const base = cy - fontSize * 0.85
          const fullText = line.map((s) => s.text).join('')
          if (!WINANSI_RE.test(fullText)) {
            const png = await renderUnicodeLinePng(line, Math.max(16, colWidths[c] - cellPadX * 2), lineH, fontSize)
            if (png) {
              const emb = await doc.embedPng(png.data)
              page.drawImage(emb, { x: cx + cellPadX, y: cy - lineH, width: png.width, height: png.height })
              cy -= lineH
              continue
            }
          }
          let tx = cx + cellPadX
          for (const seg of line) {
            const f = pickFont({ ...seg, bold: seg.bold || isHeader })
            const sz = seg.code ? fontSize * 0.9 : fontSize
            const safe = winAnsiSafe(seg.text)
            page.drawText(safe, { x: tx, y: base, size: sz, font: f, color: seg.href ? LINK_CLR : INK })
            tx += f.widthOfTextAtSize(safe, sz)
          }
          cy -= lineH
        }
        cx += colWidths[c]
      }
      y -= rl.height
    }

    if (headerLayout) {
      ensure(headerLayout.height + 24)
      await drawRow(headerLayout, true)
    }
    for (const row of block.rows || []) {
      const rl = layoutRow(row)
      if (y - rl.height < bottomY && y < topY - 4) {
        newPage()
        if (headerLayout) await drawRow(headerLayout, true)
      }
      await drawRow(rl, false)
    }
    y -= 8
  }

  async function drawBlocks(list, { ind = 0, quote = false, inList = false, firstBullet = null } = {}) {
    for (let i = 0; i < (list || []).length; i++) {
      const b = list[i]
      const bullet = i === 0 ? firstBullet : null
      if (b.type === 'pageBreak') {
        if (y < topY - 4) newPage()
        continue
      }
      if (b.type === 'heading') {
        const size = HEAD_SIZES[Math.min(HEAD_SIZES.length - 1, Math.max(0, (b.level || 1) - 1))]
        const lh = size * 1.35
        if (y < topY - 4) y -= size * 0.55
        const runs = (b.runs || []).map((r) => ({ ...r, bold: true }))
        const lines = wrapRuns(runs, contentW - ind, size)
        ensure(lines.length * lh + 24)
        await drawWrappedLines(lines, { x: M + ind, maxW: contentW - ind, size, lineHeight: lh, color: INK, bullet })
        if (b.level <= 2) {
          page.drawLine({ start: { x: M + ind, y: y + 2 }, end: { x: PW - M, y: y + 2 }, thickness: b.level === 1 ? 0.8 : 0.4, color: RULE_CLR })
          y -= 5
        } else {
          y -= 3
        }
      } else if (b.type === 'paragraph') {
        const size = 10.5
        const lh = size * 1.48
        const runs = (b.runs || []).map((r) => (quote ? { ...r, italic: true, muted: true } : r))
        const lines = wrapRuns(runs, contentW - ind, size)
        await drawWrappedLines(lines, { x: M + ind, maxW: contentW - ind, size, lineHeight: lh, color: quote ? MUTED : INK, bullet })
        y -= inList ? 3 : 7
      } else if (b.type === 'code') {
        const size = 9
        const lh = size * 1.42
        const pad = 8
        const rawLines = String(b.text || '').replace(/\t/g, '  ').split('\n')
        const wrapped = rawLines.flatMap((ln) => wrapRuns([{ text: ln || ' ', code: true }], contentW - ind - pad * 2, size, { pre: true }))
        // Render in page-sized chunks so long code blocks paginate cleanly.
        let idx = 0
        while (idx < wrapped.length) {
          ensure(lh + pad * 2)
          const avail = Math.max(1, Math.floor((y - bottomY - pad * 2) / lh))
          const chunk = wrapped.slice(idx, idx + avail)
          const boxH = chunk.length * lh + pad * 2
          page.drawRectangle({ x: M + ind, y: y - boxH, width: contentW - ind, height: boxH, color: CODE_BG, borderColor: RULE_CLR, borderWidth: 0.5 })
          y -= pad
          await drawWrappedLines(chunk, { x: M + ind + pad, maxW: contentW - ind - pad * 2, size, lineHeight: lh, color: INK })
          y -= pad + 6
          idx += chunk.length
        }
      } else if (b.type === 'blockquote') {
        const startY = y
        const startPage = page
        await drawBlocks(b.blocks, { ind: ind + 14, quote: true })
        if (page === startPage && startY > y) {
          page.drawRectangle({ x: M + ind + 2, y: y + 4, width: 2.5, height: startY - y - 4, color: QUOTE_BAR })
        }
        y -= 4
      } else if (b.type === 'list') {
        let num = b.start || 1
        for (const item of b.items || []) {
          const marker = b.ordered ? `${num++}.` : item.checked === true ? '[x]' : item.checked === false ? '[ ]' : '•'
          const markFn = (pg, base) => {
            pg.drawText(winAnsiSafe(marker), { x: M + ind + 2, y: base, size: 10, font: fonts.bold, color: MUTED })
          }
          await drawBlocks(item.blocks, { ind: ind + 18, quote, inList: true, firstBullet: markFn })
        }
        if (!inList) y -= 5
      } else if (b.type === 'table') {
        await drawTable(b, ind)
      } else if (b.type === 'hr') {
        ensure(16)
        y -= 6
        page.drawLine({ start: { x: M + ind, y }, end: { x: PW - M, y }, thickness: 0.75, color: RULE_CLR })
        y -= 10
      } else if (b.type === 'image') {
        const loaded = await loadImage(b.src, { baseDir, baseUrl, allowRemote, blocked, near, nearOk, signal })
        if (!loaded) {
          if (b.alt) {
            const noteRuns = [{ text: `[Image: ${b.alt}]`, italic: true, muted: true }]
            await drawWrappedLines(wrapRuns(noteRuns, contentW - ind, 9), { x: M + ind, maxW: contentW - ind, size: 9, lineHeight: 13, color: MUTED })
            y -= 4
          }
          continue
        }
        const emb = loaded.type === 'png' ? await doc.embedPng(loaded.data) : await doc.embedJpg(loaded.data)
        const maxImgW = contentW - ind
        const maxImgH = (topY - bottomY) * 0.72
        const ptW = loaded.width * 0.75
        const ptH = loaded.height * 0.75
        const s = Math.min(1, maxImgW / ptW, maxImgH / ptH)
        const drawW = ptW * s, drawH = ptH * s
        ensure(drawH + 10)
        page.drawImage(emb, { x: M + ind, y: y - drawH, width: drawW, height: drawH })
        y -= drawH + 10
      }
    }
  }

  await drawBlocks(blocks)

  // Footers: page numbers when multi-page.
  const pages = doc.getPages()
  if (pageNumbers && pages.length > 1) {
    for (let i = 0; i < pages.length; i++) {
      const pg = pages[i]
      const label = `${i + 1} / ${pages.length}`
      const lw = fonts.regular.widthOfTextAtSize(label, 8.5)
      pg.drawText(label, { x: PW - M - lw, y: M * 0.45, size: 8.5, font: fonts.regular, color: MUTED })
      if (title) {
        const short = winAnsiSafe(title).slice(0, 72)
        pg.drawText(short, { x: M, y: M * 0.45, size: 8.5, font: fonts.regular, color: MUTED })
      }
    }
  }
  return { bytes: await doc.save({ useObjectStreams: true, addDefaultPage: false }), pageCount: pages.length, blocked }
}

// Pictures left out for pointing at this computer or your local network (webget.js), said once.
const nearNote = (ctx, near, name = '') => {
  if (near.length) ctx.note(`${name ? `${name}: ` : ''}${near.length === 1 ? '1 picture points' : `${near.length} pictures point`} at this computer or your local network, so ${near.length === 1 ? 'it was' : 'they were'} left out.`)
}

const slug = (s) => String(s || '').replace(/[^A-Za-z0-9 _-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)

// ---------- 1. Private Markdown to PDF (md-to-pdf) ----------
export async function mdToPdf(ctx) {
  const pageSize = ctx.opts.pageSize || 'a4'
  const allowRemote = !!ctx.opts.allowRemoteImages
  const typed = String(ctx.opts.markdown || '').trim()

  if (!ctx.inputs.length) {
    if (!typed) throw why('Choose a Markdown file or paste Markdown text to convert.', null)
    const blocked = [], near = []
    const blocks = markdownToBlocks(typed, { allowRemote, blocked })
    const h1 = blocks.find((b) => b.type === 'heading')?.runs?.map((r) => r.text || '').join('') || ''
    const { bytes, pageCount } = await renderBlocksToPdf(blocks, { title: h1 || 'Markdown', pageSize, allowRemote, blocked, near, signal: ctx.signal })
    await ctx.save(`${slug(h1) || 'Markdown'}.pdf`, bytes)
    if (blocked.length) ctx.note(`Blocked ${blocked.length} external ${blocked.length === 1 ? 'URL' : 'URLs'} (remote images are off by default).`)
    nearNote(ctx, near)
    ctx.note(`Made a ${pageCount}-page PDF.`)
    ctx.step()
    return
  }

  for (const input of ctx.inputs) {
    const md = await fsp.readFile(input.abs, 'utf8')
    const blocked = [], near = []
    const blocks = markdownToBlocks(md, { allowRemote, blocked })
    const { bytes, pageCount } = await renderBlocksToPdf(blocks, {
      title: input.base,
      pageSize,
      baseDir: input.dir,
      allowRemote,
      blocked,
      near,
      signal: ctx.signal,
    })
    await ctx.save(`${input.base}.pdf`, bytes, { from: input })
    if (blocked.length) ctx.note(`${input.name}: blocked ${blocked.length} external ${blocked.length === 1 ? 'URL' : 'URLs'} (enable "Allow remote images" to load them).`)
    nearNote(ctx, near, input.name)
    ctx.note(`${input.name}: ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}.`)
    ctx.step()
  }
}

// ---------- 2. Web Page to PDF (web-to-pdf) ----------
export async function webToPdf(ctx) {
  const pageSize = ctx.opts.pageSize || 'a4'
  const allowRemote = !!ctx.opts.allowRemoteAssets
  const rawUrl = String(ctx.opts.url || '').trim()

  if (ctx.inputs.length) {
    for (const input of ctx.inputs) {
      const html = await fsp.readFile(input.abs, 'utf8')
      const blocked = [], near = []
      const { title, blocks } = htmlToBlocks(html, { allowRemote, blocked })
      const { bytes, pageCount } = await renderBlocksToPdf(blocks, {
        title: title || input.base,
        pageSize,
        baseDir: input.dir,
        allowRemote,
        blocked,
        near,
        signal: ctx.signal,
      })
      await ctx.save(`${input.base}.pdf`, bytes, { from: input })
      if (blocked.length) ctx.note(`${input.name}: blocked ${blocked.length} external ${blocked.length === 1 ? 'resource' : 'resources'} (enable "Allow remote images & assets" to load them).`)
      nearNote(ctx, near, input.name)
      ctx.note(`${input.name}: ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}.`)
      ctx.step()
    }
    return
  }

  if (!rawUrl) throw why('Choose an HTML file or enter a web page address (starting with https://).', null)
  let u
  try { u = new URL(rawUrl) } catch { throw why(`"${rawUrl.slice(0, 80)}" isn't a valid web address.`, 'Start it with https://') }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    throw why('Only http and https web addresses can be fetched.', 'Choose a local HTML file instead, or use an https:// address.')
  }
  // An address on this computer or your network is fetched only when it's the one you typed (a page
  // you're running yourself), and then only from that same address: never one a page sends Bridge AI
  // on to, nor a name that turns out to lead here (webget.js).
  const nearOk = webget.nearName(u.hostname) ? u.origin : null
  let html, at = u
  try {
    const res = await webget.get(u.href, { nearOk, most: 10e6, timeout: 20_000, signal: ctx.signal, accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5' })
    if (res.status < 200 || res.status >= 300) throw why(`That page answered with HTTP ${res.status}.`, 'Check the address and try again.')
    html = res.body.toString('utf8')
    at = new URL(res.url)
  } catch (e) {
    if (e?.said) throw e
    if (e?.code === 'near') throw why(`That page leads to ${e.where || 'an address'} on this computer or your local network, so it wasn't fetched.`, 'Bridge AI fetches an address there only when you type it yourself.')
    if (e?.code === 'tooBig') throw why('That web page is too large to convert (over 10 MB).', null)
    throw why(`Couldn't fetch that web page: ${e?.code === 'timeout' ? 'it took too long to answer' : e.message}`, 'Check the address and your connection.')
  }

  const blocked = [], near = []
  const { title, blocks } = htmlToBlocks(html, { baseUrl: at.href, allowRemote, blocked })
  const { bytes, pageCount } = await renderBlocksToPdf(blocks, {
    title: title || u.hostname,
    pageSize,
    baseUrl: at.href,
    allowRemote,
    blocked,
    near,
    nearOk,
    signal: ctx.signal,
  })
  await ctx.save(`${slug(title || u.hostname) || 'Web page'}.pdf`, bytes)
  if (blocked.length) ctx.note(`Blocked ${blocked.length} embedded external ${blocked.length === 1 ? 'resource' : 'resources'} (turn on "Allow remote images & assets" to include them).`)
  nearNote(ctx, near)
  ctx.note(`Converted ${u.hostname}: ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}.`)
  ctx.step()
}

// ---------- 3. Office files to PDF (office-to-pdf) ----------
function cellText(v) {
  if (v == null) return ''
  if (typeof v === 'object') {
    if (v instanceof Date) return v.toISOString().slice(0, 10)
    if (v.result !== undefined) return cellText(v.result)
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text || '').join('')
    if (typeof v.text === 'string') return v.text
    if (typeof v.hyperlink === 'string') return v.text || v.hyperlink
    return String(v)
  }
  return String(v)
}

// A Word or Excel file is a zip: every part is unpacked here first, each only so far (zip.js), before
// mammoth or exceljs unpack it with no limit of their own, so a small file that would unpack to
// gigabytes is turned away instead of filling this computer's memory. Its bytes, as checked.
const PART_MOST = 60 * 1024 * 1024
const ALL_MOST = 300 * 1024 * 1024
async function officeBytes(input) {
  const big = () => why(`${input.name} is too big inside to convert here: it unpacks to more than ${ALL_MOST / 1024 / 1024} MB, or one part of it to more than ${PART_MOST / 1024 / 1024} MB.`, 'Open it in Word or Excel and save a smaller copy.')
  if (input.size > ALL_MOST) throw big()
  const buf = await fsp.readFile(input.abs)
  const parts = entriesIn(buf)
  if (!parts) throw why(`${input.name} couldn't be opened: it isn't a Word or Excel file, or it's damaged.`, 'Open it and save it again as .docx or .xlsx.')
  let declared = 0, unpacked = 0
  for (const e of parts.values()) {
    declared += e.size
    if (e.size > PART_MOST || declared > ALL_MOST) throw big()
    let data
    try { data = dataOf(buf, e, { max: PART_MOST }) } catch (x) {
      if (x instanceof RangeError || x?.code === 'ERR_BUFFER_TOO_LARGE') throw big()
      throw why(`${input.name} couldn't be opened: it may be damaged.`, 'Open it and save it again.')
    }
    unpacked += data?.length || 0
    if (unpacked > ALL_MOST) throw big()
  }
  return buf
}

async function spreadsheetToBlocks(abs, ext, buf = null) {
  const blocks = []
  let sheets = null
  // Prefer exceljs (handles formulas, dates, richText, styles cleanly); fallback to built-in office.sheet().
  try {
    const mod = await import('exceljs')
    const ExcelJS = mod.default || mod
    const wb = new ExcelJS.Workbook()
    if (ext === 'csv' || ext === 'tsv') {
      const raw = (await fsp.readFile(abs, 'utf8')).replace(/^\uFEFF/, '')
      const { sheets: parsed } = await office.sheet(abs)
      sheets = parsed
    } else {
      await (buf ? wb.xlsx.load(buf) : wb.xlsx.readFile(abs))
      sheets = wb.worksheets.map((ws) => {
        const rows = []
        let maxCols = 0
        ws.eachRow({ includeEmpty: false }, (row) => {
          if (rows.length >= 1000) return
          const vals = []
          const count = Math.min(40, row.cellCount || (Array.isArray(row.values) ? row.values.length - 1 : 0))
          for (let c = 1; c <= count; c++) vals.push(cellText(row.getCell(c).value))
          while (vals.length && !vals[vals.length - 1]) vals.pop()
          if (vals.length) { rows.push(vals); maxCols = Math.max(maxCols, vals.length) }
        })
        return { name: ws.name, rows: rows.map((r) => Array.from({ length: maxCols }, (_, i) => r[i] ?? '')) }
      })
    }
  } catch {
    const res = await office.sheet(abs)
    sheets = res.sheets
  }

  for (let i = 0; i < (sheets || []).length; i++) {
    const sh = sheets[i]
    if (i > 0) blocks.push({ type: 'pageBreak' })
    blocks.push({ type: 'heading', level: 2, runs: [{ text: sh.name || `Sheet ${i + 1}`, bold: true }] })
    if (!sh.rows?.length) {
      blocks.push({ type: 'paragraph', runs: [{ text: '(Empty sheet)', italic: true, muted: true }] })
      continue
    }
    const header = sh.rows[0].map((v) => [{ text: String(v ?? ''), bold: true }])
    const rows = sh.rows.slice(1).map((r) => r.map((v) => [{ text: String(v ?? '') }]))
    blocks.push({ type: 'table', header, rows })
  }
  return blocks
}

async function pptxToBlocks(abs) {
  const out = await office.outline(abs)
  const blocks = []
  for (let i = 0; i < out.sections.length; i++) {
    const s = out.sections[i]
    if (i > 0) blocks.push({ type: 'pageBreak' })
    const items = s.blocks || []
    if (items.length) {
      blocks.push({ type: 'heading', level: 1, runs: [{ text: items[0].text, bold: true }] })
      if (items.length > 1) {
        blocks.push({ type: 'list', ordered: false, items: items.slice(1).map((b) => ({ checked: null, blocks: [{ type: 'paragraph', runs: [{ text: b.text }] }] })) })
      }
    } else {
      blocks.push({ type: 'heading', level: 1, runs: [{ text: s.title || `Slide ${i + 1}`, bold: true }] })
    }
    if (s.notes) {
      blocks.push({ type: 'hr' })
      blocks.push({ type: 'paragraph', runs: [{ text: `Speaker notes: ${s.notes}`, italic: true, muted: true }] })
    }
  }
  return blocks
}

export async function officeToPdf(ctx) {
  const pageSize = ctx.opts.pageSize || 'a4'
  const useSoffice = !process.env.BRIDGE_NO_SOFFICE && !!office.soffice()

  for (const input of ctx.inputs) {
    const ext = input.ext
    // Use LibreOffice when installed for highest-fidelity native rendering.
    if (useSoffice && !['csv', 'tsv'].includes(ext)) {
      try {
        const pdfPath = await office.convert(input.abs, 'pdf')
        await ctx.save(`${input.base}.pdf`, { file: pdfPath }, { from: input })
        ctx.note(`${input.name}: converted locally with LibreOffice.`)
        ctx.step()
        continue
      } catch {
        // Fall through to built-in converter for modern formats (.docx, .xlsx, .pptx).
      }
    }

    if (ext === 'docx') {
      const mammoth = (await import('mammoth')).default || (await import('mammoth'))
      const buf = await officeBytes(input)
      let html
      try {
        const res = await mammoth.convertToHtml({ buffer: buf })
        html = res.value || ''
      } catch (e) {
        throw why(`${input.name} couldn't be opened as a Word document: it may be damaged.`, 'Open it in Word and save it again as .docx.')
      }
      const { blocks } = htmlToBlocks(html, { allowRemote: false, blocked: [] })
      const { bytes, pageCount } = await renderBlocksToPdf(blocks, { title: input.base, pageSize, allowRemote: false, signal: ctx.signal })
      await ctx.save(`${input.base}.pdf`, bytes, { from: input })
      ctx.note(`${input.name}: ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}.`)
    } else if (['xlsx', 'xlsm', 'csv', 'tsv'].includes(ext)) {
      const blocks = await spreadsheetToBlocks(input.abs, ext, ['xlsx', 'xlsm'].includes(ext) ? await officeBytes(input) : null)
      const { bytes, pageCount } = await renderBlocksToPdf(blocks, { title: input.base, pageSize, landscape: true, margin: 36, allowRemote: false, signal: ctx.signal })
      await ctx.save(`${input.base}.pdf`, bytes, { from: input })
      ctx.note(`${input.name}: ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}.`)
    } else if (ext === 'pptx') {
      const blocks = await pptxToBlocks(input.abs)
      const { bytes, pageCount } = await renderBlocksToPdf(blocks, { title: input.base, pageSize: 'slide', landscape: true, margin: 44, allowRemote: false, signal: ctx.signal })
      await ctx.save(`${input.base}.pdf`, bytes, { from: input })
      ctx.note(`${input.name}: ${pageCount} ${pageCount === 1 ? 'slide' : 'slides'}.`)
    } else if (IS_MAC && ['doc', 'rtf', 'odt'].includes(ext)) {
      const html = await ctx.run('/usr/bin/textutil', ['-convert', 'html', '-stdout', input.abs])
      const { blocks } = htmlToBlocks(html, { allowRemote: false, blocked: [] })
      const { bytes, pageCount } = await renderBlocksToPdf(blocks, { title: input.base, pageSize, allowRemote: false, signal: ctx.signal })
      await ctx.save(`${input.base}.pdf`, bytes, { from: input })
      ctx.note(`${input.name}: ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}.`)
    } else {
      throw why(`Converting .${ext} files needs LibreOffice installed on this computer.`, 'Save it as .docx, .xlsx or .pptx first, or install LibreOffice.')
    }
    ctx.step()
  }
}
