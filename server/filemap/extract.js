// Local, strictly async text extraction for AI File Map.
// Reads plain text / Markdown / code / CSV / JSON / HTML via async bounded reads,
// .docx via mammoth (falling back to office.js), .xlsx/.xlsm via exceljs (falling back
// to office.js), .pptx via office.js, and .pdf via pdfjs-dist. Never makes sync fs calls
// and never crashes on binary, encrypted, or corrupt files. Nothing leaves this computer.
import fsp from 'node:fs/promises'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import zlib from 'node:zlib'
import { ROOT } from '../paths.js'
import * as office from '../office.js'
import { entriesIn, packedOf } from '../zip.js'

export const DEFAULT_MAX_BYTES = 64 * 1024
export const DEFAULT_MAX_CHARS = 64 * 1024
const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024 // cap .docx / .xlsx / .pptx / .pdf buffer reads at 25 MB
const MAX_PDF_PAGES = 40
const MAX_XLSX_SHEETS = 20
const MAX_XLSX_ROWS = 400
// What an Office file (a zip) may unpack to before mammoth or exceljs read it: they unpack each part
// whole, with no limit, so a small file that unpacks to gigabytes (a zip bomb) would fill memory.
const ZIP_PART_MAX = 64 * 1024 * 1024
const ZIP_TOTAL_MAX = 160 * 1024 * 1024
// A part's size, unpacked and counted as it comes (nothing kept): -1 past max, -2 when it won't
// unpack (raw: a zip's deflate; else zlib's, as a PDF's FlateDecode).
const unpackedSize = (packed, max, raw = true) => new Promise((resolve) => {
  const z = raw ? zlib.createInflateRaw() : zlib.createInflate()
  let n = 0
  z.on('data', (c) => { n += c.length; if (n > max) { z.destroy(); resolve(-1) } })
  z.on('end', () => resolve(n))
  z.on('error', () => resolve(n > 0 ? n : -2))
  z.end(packed)
})

export const PLAIN_EXTS = new Set([
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.jsonl',
  '.yaml', '.yml', '.xml', '.html', '.htm', '.vtt', '.srt',
  '.log', '.rtf', '.ini', '.conf', '.toml',
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs',
  '.py', '.rb', '.go', '.rs', '.java', '.kt', '.swift',
  '.c', '.h', '.cpp', '.hpp', '.cs', '.php', '.sql', '.sh',
  '.css', '.scss', '.less', '.vue', '.svelte', '.graphql', '.proto',
])

export const OFFICE_EXTS = new Set(['.docx', '.xlsx', '.xlsm', '.pptx'])
// Saved mail is never read into the index (nor named in it: filemap/index.js): agents get mail only
// when someone @-mentions it, and the index is what the CLI, the Chief of Staff and MCP search.
export const MAIL_FILE = /\.(eml|emlx|msg|mbox|mbx|pst|ost|olm|nws)$/i
export const PDF_EXTS = new Set(['.pdf'])

export const KIND_BY_EXT = {
  '.pdf': 'pdf',
  '.docx': 'doc', '.doc': 'doc', '.odt': 'doc', '.rtf': 'doc', '.pages': 'doc',
  '.md': 'doc', '.markdown': 'doc', '.txt': 'text',
  '.pptx': 'deck', '.ppt': 'deck', '.odp': 'deck', '.key': 'deck',
  '.xlsx': 'sheet', '.xlsm': 'sheet', '.xls': 'sheet', '.ods': 'sheet', '.numbers': 'sheet',
  '.csv': 'sheet', '.tsv': 'sheet',
  '.html': 'page', '.htm': 'page',
  '.eml': 'mail', '.msg': 'mail',
  '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.gif': 'image', '.webp': 'image',
  '.heic': 'image', '.heif': 'image', '.svg': 'image', '.tif': 'image', '.tiff': 'image', '.bmp': 'image',
  '.mp4': 'video', '.mov': 'video', '.m4v': 'video', '.webm': 'video', '.mkv': 'video',
  '.mp3': 'audio', '.m4a': 'audio', '.wav': 'audio', '.aac': 'audio', '.flac': 'audio', '.ogg': 'audio',
  '.zip': 'archive', '.tar': 'archive', '.gz': 'archive', '.7z': 'archive', '.rar': 'archive',
  '.drawio': 'diagram', '.excalidraw': 'diagram',
}

export function kindOfFile(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase()
  if (KIND_BY_EXT[ext]) return KIND_BY_EXT[ext]
  if (PLAIN_EXTS.has(ext)) return 'code'
  return 'other'
}

export function isExtractable(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase()
  if (MAIL_FILE.test(String(filePath || ''))) return false
  return PLAIN_EXTS.has(ext) || OFFICE_EXTS.has(ext) || PDF_EXTS.has(ext)
}

// Whether an Office file's every part unpacks within bounds (each actually unpacked and counted, off
// the main thread, as the size it states can lie): false for a zip bomb, or what isn't a zip.
export async function zipFits(buf) {
  const parts = entriesIn(buf)
  if (!parts) return false
  let total = 0
  for (const e of parts.values()) {
    if (e.size > ZIP_PART_MAX || (total += e.size) > ZIP_TOTAL_MAX) return false
    if (e.method === 0) continue
    if (e.method !== 8) return false
    const packed = packedOf(buf, e)
    if (!packed) return false
    if ((await unpackedSize(packed, ZIP_PART_MAX)) !== e.size) return false
  }
  return true
}
// The same for a PDF, whose streams pdf.js unpacks whole: each of its streams counted as above (one
// that isn't packed with zlib's deflate fails at once and isn't counted), pictures too (a dictionary
// can say anything), within a larger total. A filter that can't be counted here (LZW, run-length: old,
// and rare) leaves it to be found by its name only.
const PDF_TOTAL_MAX = 512 * 1024 * 1024
export async function pdfFits(buf) {
  const s = buf.toString('latin1')
  if (/\/(LZWDecode|RunLengthDecode)\b/.test(s)) return false
  const re = /(?<!end)stream\r?\n/g
  let total = 0
  for (let m; (m = re.exec(s));) {
    const start = m.index + m[0].length
    const end = s.indexOf('endstream', start)
    if (end < 0) break
    re.lastIndex = end + 9
    const n = await unpackedSize(buf.subarray(start, end), ZIP_PART_MAX, false)
    if (n === -1 || (n > 0 && (total += n) > PDF_TOTAL_MAX)) return false
  }
  return true
}
const bounded = async (buf) => { if (!(await zipFits(buf))) throw Object.assign(new Error('unpacks too big'), { code: 'zipBomb' }) }

function looksBinary(buf) {
  const len = Math.min(buf.length, 4096)
  for (let i = 0; i < len; i++) {
    if (buf[i] === 0) return true
  }
  return false
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr|section|article|header|footer)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
}

function stripRtf(rtf) {
  return String(rtf || '')
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\'[0-9a-f]{2}/gi, ' ')
    .replace(/\\[a-z]+-?\d* ?/gi, ' ')
    .replace(/[{}]/g, ' ')
}

export function normalizeText(text, maxChars = DEFAULT_MAX_CHARS) {
  // Strip C0 control chars except newline & tab, collapse noisy runs, trim to cap.
  // eslint-disable-next-line no-control-regex
  const cleaned = String(text || '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return cleaned.length > maxChars ? cleaned.slice(0, maxChars) : cleaned
}

const pkgRequire = createRequire(path.join(ROOT, 'package.json'))

let mammothMod = undefined
async function loadMammoth() {
  if (mammothMod !== undefined) return mammothMod
  try {
    const m = await import('mammoth')
    mammothMod = m.default || m
  } catch {
    try { mammothMod = pkgRequire('mammoth') } catch { mammothMod = null }
  }
  return mammothMod
}

let excelMod = undefined
async function loadExcelJs() {
  if (excelMod !== undefined) return excelMod
  try {
    const m = await import('exceljs')
    excelMod = m.default || m
  } catch {
    try { excelMod = pkgRequire('exceljs') } catch { excelMod = null }
  }
  return excelMod
}

let pdfjsMod = undefined
async function loadPdfJs() {
  if (pdfjsMod !== undefined) return pdfjsMod
  try {
    const resolved = pkgRequire.resolve('pdfjs-dist/legacy/build/pdf.mjs')
    pdfjsMod = await import(pathToFileURL(resolved).href)
  } catch {
    try { pdfjsMod = await import('pdfjs-dist/legacy/build/pdf.mjs') } catch { pdfjsMod = null }
  }
  return pdfjsMod
}

async function readHead(filePath, maxBytes) {
  const fh = await fsp.open(filePath, 'r')
  try {
    const st = await fh.stat()
    if (!st.isFile() || st.size === 0) return Buffer.alloc(0)
    const len = Math.min(st.size, maxBytes)
    const buf = Buffer.alloc(len)
    const { bytesRead } = await fh.read(buf, 0, len, 0)
    return buf.subarray(0, bytesRead)
  } finally {
    await fh.close().catch(() => {})
  }
}

async function extractPlain(filePath, ext, maxBytes, maxChars) {
  const buf = await readHead(filePath, maxBytes)
  if (!buf.length || looksBinary(buf)) return ''
  let text = buf.toString('utf8')
  if (ext === '.html' || ext === '.htm') text = stripHtml(text)
  else if (ext === '.rtf') text = stripRtf(text)
  return normalizeText(text, maxChars)
}

async function extractDocx(filePath, maxChars) {
  const buf = await fsp.readFile(filePath)
  await bounded(buf)
  const mammoth = await loadMammoth()
  if (mammoth?.extractRawText) {
    try {
      const res = await mammoth.extractRawText({ buffer: buf })
      if (res?.value) return normalizeText(res.value, maxChars)
    } catch { /* fall back to office.js */ }
  }
  const o = await office.outline(filePath)
  const text = (o.sections || []).map((s) => [s.title || '', ...(s.blocks || []).map((b) => b.text)].filter(Boolean).join('\n')).join('\n\n')
  return normalizeText(text, maxChars)
}

async function extractPptx(filePath, maxChars) {
  await bounded(await fsp.readFile(filePath))
  const o = await office.outline(filePath)
  const text = (o.sections || []).map((s) => [s.title || '', ...(s.blocks || []).map((b) => b.text), s.notes || ''].filter(Boolean).join('\n')).join('\n\n')
  return normalizeText(text, maxChars)
}

function cellToString(val) {
  if (val == null) return ''
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') return String(val)
  if (val instanceof Date) return val.toISOString().slice(0, 10)
  if (typeof val === 'object') {
    if (Array.isArray(val.richText)) return val.richText.map((r) => r?.text || '').join('')
    if (val.result !== undefined && val.result !== null) return cellToString(val.result)
    if (typeof val.text === 'string') return val.text
    if (typeof val.hyperlink === 'string') return val.text || val.hyperlink
  }
  return ''
}

async function extractXlsx(filePath, maxChars) {
  const buf = await fsp.readFile(filePath)
  await bounded(buf)
  const ExcelJS = await loadExcelJs()
  if (ExcelJS?.Workbook) {
    try {
      const wb = new ExcelJS.Workbook()
      await wb.xlsx.load(buf)
      const parts = []
      let totalChars = 0
      const sheets = (wb.worksheets || []).slice(0, MAX_XLSX_SHEETS)
      for (const ws of sheets) {
        if (totalChars >= maxChars) break
        const lines = []
        if (ws.name) lines.push(ws.name)
        let rowCount = 0
        ws.eachRow({ includeEmpty: false }, (row) => {
          if (rowCount >= MAX_XLSX_ROWS || totalChars >= maxChars) return
          rowCount++
          const vals = []
          row.eachCell({ includeEmpty: false }, (cell) => {
            const s = cellToString(cell.value).trim()
            if (s) vals.push(s)
          })
          if (vals.length) {
            const line = vals.join(' | ')
            lines.push(line)
            totalChars += line.length + 1
          }
        })
        if (lines.length) parts.push(lines.join('\n'))
      }
      if (parts.length) return normalizeText(parts.join('\n\n'), maxChars)
    } catch { /* fall back to office.js */ }
  }
  const { sheets } = await office.sheet(filePath)
  const text = (sheets || []).slice(0, MAX_XLSX_SHEETS).map((s) => `${s.name || ''}\n${(s.rows || []).slice(0, MAX_XLSX_ROWS).map((r) => r.filter(Boolean).join(' | ')).filter(Boolean).join('\n')}`).join('\n\n')
  return normalizeText(text, maxChars)
}

async function extractPdf(filePath, maxChars) {
  const pdfjs = await loadPdfJs()
  if (!pdfjs?.getDocument) return ''
  const buf = await fsp.readFile(filePath)
  if (!(await pdfFits(buf))) throw Object.assign(new Error('unpacks too big'), { code: 'pdfBomb' })
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
    useSystemFonts: true,
    disableFontFace: true,
    isEvalSupported: false,
    verbosity: 0,
  })
  try {
    const pdf = await loadingTask.promise
    const pages = Math.min(pdf.numPages || 0, MAX_PDF_PAGES)
    const parts = []
    let chars = 0
    for (let i = 1; i <= pages; i++) {
      if (chars >= maxChars) break
      const page = await pdf.getPage(i)
      const content = await page.getTextContent()
      const line = (content.items || []).map((it) => (typeof it?.str === 'string' ? it.str : '')).filter(Boolean).join(' ')
      if (line.trim()) {
        parts.push(line)
        chars += line.length + 1
      }
      page.cleanup?.()
    }
    pdf.cleanup?.()
    return normalizeText(parts.join('\n\n'), maxChars)
  } finally {
    await loadingTask.destroy().catch(() => {})
  }
}

// Extract text from a single local file. Always async, bounded, and fault-tolerant:
// returns { text, skipped } where skipped is null or a short reason ('unsupported', 'too_large', 'unreadable').
export async function extractText(filePath, { maxBytes = DEFAULT_MAX_BYTES, maxChars = DEFAULT_MAX_CHARS, size = null } = {}) {
  const ext = path.extname(String(filePath || '')).toLowerCase()
  if (!isExtractable(filePath)) return { text: '', skipped: 'unsupported' }
  try {
    const fileSize = size != null ? size : (await fsp.stat(filePath)).size
    if (!fileSize) return { text: '', skipped: null }
    if ((OFFICE_EXTS.has(ext) || PDF_EXTS.has(ext)) && fileSize > MAX_DOCUMENT_BYTES) {
      return { text: '', skipped: 'too_large' }
    }
    let text = ''
    if (PLAIN_EXTS.has(ext)) text = await extractPlain(filePath, ext, maxBytes, maxChars)
    else if (ext === '.docx') text = await extractDocx(filePath, maxChars)
    else if (ext === '.pptx') text = await extractPptx(filePath, maxChars)
    else if (ext === '.xlsx' || ext === '.xlsm') text = await extractXlsx(filePath, maxChars)
    else if (ext === '.pdf') text = await extractPdf(filePath, maxChars)
    return { text, skipped: null }
  } catch {
    // Gracefully skip encrypted, corrupt, binary, or unreadable files without breaking the index.
    return { text: '', skipped: 'unreadable' }
  }
}
