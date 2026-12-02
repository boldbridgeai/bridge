// The local tools (src/tools.js) on a file: the same rules the window works out as you type
// (src/textkit.js), here for a file on the computer, as every way in runs a tool (a right-click,
// ⌘K, Chief of Staff's `bridge tool`, the MCP server). Count Words, Hash a File and Compare Two Texts
// only say what they found; Format JSON and CSV ↔ JSON make a new file beside the one given, never
// over it. Nothing goes anywhere.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import crypto from 'node:crypto'
import { count, formatJson, csvToJson, jsonToCsv, compare, changesOnly, unified, asText, fill } from '../../src/textkit.js'
import { why } from './why.js'

const PLAIN = new Set(['txt', 'text', 'md', 'markdown'])
const MOST = 50 * 1024 * 1024
// A file's text, as it is (UTF-8), or why it can't be read as text.
async function textFile(input, most = MOST) {
  if (input.size > most) throw why(`${input.name} is too big to read here (over ${Math.round(most / 1024 / 1024)} MB).`, null)
  const s = asText(await fsp.readFile(input.abs))
  if (s == null) throw why(`${input.name} isn't text: it's a file of another kind.`, 'Pick a text file, or paste the text in the form.')
  return s
}

// ---------- Count Words ----------
export async function words(ctx) {
  const counts = []
  for (const input of ctx.inputs) {
    // (A plain file read as it is; a document's words as Bridge AI reads them.)
    const text = PLAIN.has(input.ext) ? await textFile(input) : await ctx.textOf(input.abs, 20_000_000).catch((e) => { throw why(`${input.name} couldn't be read: ${String(e.message || e).replace(/\.$/, '')}.`, null) })
    counts.push({ name: input.name, ...count(text) })
    ctx.step()
  }
  ctx.data({ counts })
  const one = counts.length === 1 ? counts[0] : null
  ctx.text(counts.map((c) => `${counts.length > 1 ? `${c.name}: ` : ''}${c.words} words, ${c.characters} characters, ${c.sentences} sentences, ${c.paragraphs} paragraphs`).join('\n'))
  if (one && !one.words) ctx.note(`There are no words in ${one.name}.`)
}

// ---------- Format JSON ----------
const INDENT = { 2: 2, 4: 4, tab: '\t', 0: 0 }
export async function json(ctx) {
  const files = []
  let first = null
  for (const input of ctx.inputs) {
    const r = formatJson(await textFile(input), { indent: INDENT[ctx.opts.indent] ?? 2, sort: !!ctx.opts.sort })
    ctx.step()
    if (r.why) {
      const where = `line ${r.line}, column ${r.col}`
      files.push({ name: input.name, why: r.why, line: r.line, col: r.col, near: r.near || null, key: r.key || null, n: r.n || null, char: r.char || null })
      first ||= `${input.name} isn't valid JSON: ${where}: ${fill(r.why, r)}`
      continue
    }
    await ctx.save(`${input.base} (${ctx.opts.indent === '0' ? 'one line' : 'formatted'}).json`, Buffer.from(`${r.text}\n`), { from: input })
    files.push({ name: input.name, top: r.top, keys: r.keys, depth: r.depth, dups: r.dups.slice(0, 20) })
    if (ctx.inputs.length === 1) ctx.text(r.text)
    if (r.dups.length) ctx.note(`In ${input.name}, ${r.dups.length === 1 ? `the name "${r.dups[0]}" is` : `${r.dups.length} names are`} in one object twice: most readers keep the last.`)
  }
  ctx.data({ files })
  if (files.every((f) => f.why)) throw why(first, 'Fix it where it says, then try again.')
  for (const f of files.filter((x) => x.why)) ctx.note(`${f.name} isn't valid JSON (line ${f.line}, column ${f.col}): no copy of it was made.`)
}

// ---------- CSV ↔ JSON ----------
export async function csvJson(ctx) {
  const files = []
  for (const input of ctx.inputs) {
    const src = await textFile(input)
    const toCsv = input.ext === 'json'
    const r = toCsv ? jsonToCsv(src) : csvToJson(src, { header: ctx.opts.header !== false })
    ctx.step()
    if (r.why) throw why(`${input.name} couldn't be made ${toCsv ? 'a table' : 'JSON'}: ${fill(r.why, r)}${r.line && !/line/.test(r.why) ? ` (line ${r.line}${r.col ? `, column ${r.col}` : ''})` : ''}`, null)
    await ctx.save(`${input.base}.${toCsv ? 'csv' : 'json'}`, Buffer.from(toCsv ? r.text : `${r.text}\n`), { from: input })
    files.push({ name: input.name, to: toCsv ? 'csv' : 'json', rows: r.rows, columns: r.columns, notes: r.notes })
    for (const n of r.notes) ctx.note(`${input.name}: ${n}`)
    if (ctx.inputs.length === 1) ctx.text(r.text)
  }
  ctx.data({ files })
}

// ---------- Hash a File ----------
// SHA-256, SHA-1 and MD5 in one read, however big the file.
export async function hash(ctx) {
  const total = ctx.inputs.reduce((n, f) => n + f.size, 0) || 1
  let done = 0
  const hashes = []
  for (const input of ctx.inputs) {
    const hs = ['sha256', 'sha1', 'md5'].map((a) => [a, crypto.createHash(a)])
    await new Promise((resolve, reject) => {
      const rs = fs.createReadStream(input.abs, { highWaterMark: 1 << 20 })
      const stop = () => rs.destroy(why('Stopped.', null))
      ctx.signal.addEventListener('abort', stop, { once: true })
      rs.on('data', (b) => { for (const [, h] of hs) h.update(b); done += b.length; ctx.progress(done / total) })
      rs.on('error', (e) => { ctx.signal.removeEventListener('abort', stop); reject(e.said ? e : why(`${input.name} couldn't be read: ${e.code === 'EACCES' || e.code === 'EPERM' ? 'Bridge AI isn\'t allowed to' : String(e.message).split('\n')[0]}.`, null)) })
      rs.on('end', () => { ctx.signal.removeEventListener('abort', stop); resolve() })
    })
    hashes.push({ name: input.name, bytes: input.size, ...Object.fromEntries(hs.map(([a, h]) => [a, h.digest('hex')])) })
  }
  ctx.data({ hashes })
  ctx.text(hashes.map((h) => `${hashes.length > 1 ? `${h.name}\n` : ''}SHA-256  ${h.sha256}\nSHA-1    ${h.sha1}\nMD5      ${h.md5}`).join('\n\n'))
}

// ---------- Compare Two Texts ----------
export async function diff(ctx) {
  const [a, b] = ctx.inputs
  const [ta, tb] = [await textFile(a, 20 * 1024 * 1024), await textFile(b, 20 * 1024 * 1024)]
  ctx.check()
  const c = compare(ta, tb, { space: !!ctx.opts.space, letterCase: !!ctx.opts.letters })
  ctx.data({ diff: changesOnly(c), names: [a.name, b.name] })
  if (c.same) ctx.note(`${a.name} and ${b.name} are the same${ctx.opts.space || ctx.opts.letters ? ', as you asked them compared' : ''}.`)
  else ctx.text(unified(c, { names: [a.name, b.name] }))
}
