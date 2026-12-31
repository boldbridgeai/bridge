// Find a thread by what it was about, on this computer: open, closed, or never opened in Bridge AI.
// GET /api/find (index.js), which ⌘K, the phone's Search, History, the Chief of Staff's `bridge find`
// and your other computers ask (each asks every computer; this one only ever looks at itself).
//
// Every word, in any order, whatever the capitals or accents (shared/findwords.js), across a thread's
// name, its space, folder, project and branch, your first message, and what you and the agent said.
// A name says more than a first message, which says more than words said; among equals, those from
// when you said it was ("last week"), then the latest.
//
// What it reads, and nothing else: the agents open here, the ones you closed (archive.json), and the
// conversation logs: Claude Code's and Codex's (as search.js), Bridge AI's own chats
// (chatagent.js), and Gemini CLI's, Antigravity CLI's, Qwen Code's, Copilot CLI's, Cursor Agent's and
// Grok Build's
// (otherlogs.js). Only what you and the agents said is matched and shown, never a tool's output. Left
// out always: Computer Use's runs (as search.js leaves them out), the bots' answers to other people
// and what Bridge AI asks an agent for itself (consult.js): conversations that were never yours.
//
// It stops at a time (BUDGET) and says so (partial), reads logs a piece at a time, a few at once, and
// ends as soon as whoever asked goes away (signal). ripgrep, where there is one, says first which
// logs hold the longest word; without it every log is read here, the latest first.
import fs from 'node:fs'
import crypto from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import readline from 'node:readline'
import { spawn } from 'node:child_process'
import { loginPath } from './agents.js'
import { DATA, IS_WIN, dataFile } from './paths.js'
import { sayOf as sayOfLine, ownRun, ownRuns, ownLog, ownLogs } from './search.js'
import { OTHER, geminiPlaces, grokFolder, grokBegan, MAX_WHOLE } from './otherlogs.js'
import { logsOf } from './agenttokens.js'
import { codexRoot, codexMeta, locate, readsLog, written } from './transcripts.js'
import { CLAUDE_LOGS, CODEX_LOGS } from './localhome.js'
import { parse, fold, has, inWhen, marks, sentence } from '../shared/findwords.js'
import { SESSION_ID as ID } from '../shared/findclean.js'
import { standing } from '../shared/standing.js'
import { PILOT_AGENT_PROMPT } from '../shared/screenpilot.js'

const HOME = os.homedir()
const CLAUDE = path.join(HOME, '.claude', 'projects')
const CLAUDES = [CLAUDE, CLAUDE_LOGS] // yours, and those of agents on this computer's models (localhome.js)
const CHATS = () => dataFile('chat-logs')
const BUDGET = Number(process.env.BRIDGE_FIND_MS) || 3200 // under the 4 s another computer waits for this one
const BUDGET_ALL = 30000 // "Look through the rest"
const AT_ONCE = 4 // logs read at the same time
const MAX_FILES = 20000
const PIECE = 512 * 1024
const MAX_LINE = 16 * 1024 * 1024 // a line longer than this (a picture) is passed over
const MAX_PACKED = 64 * 1024 * 1024 // a packed log, unpacked
const MAX_PACKED_FILE = 32 * 1024 * 1024 // and as it is on disk: a longer one can't be under that
const PART = 64 * 1024 // a long message is looked through this much at a time
const UUID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/
const slug = (p) => p.replace(/[^a-zA-Z0-9]/g, '-')
const inside = (dir, p) => p === dir || p.startsWith(dir + path.sep)
const real = (p) => { try { return fs.realpathSync(p) } catch { return p } }
// (A line of a shape no CLI writes says nothing, and never stops a look.)
const sayOf = (kind, e) => { try { const m = sayOfLine(kind, e); return m && !m.meta && typeof m.text !== 'string' ? null : m } catch { return null } }
const tilde = (p) => (!p ? null : inside(HOME, p) ? `~${p.slice(HOME.length)}` : p)
const oneLine = (s, n) => { const t = String(s || '').slice(0, PART).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }

// What a log says is only ever words: a folder or a branch that isn't one is none, and the rest of the
// logs are looked at all the same.
const text = (v, max) => (typeof v === 'string' && v && v.length <= max && !v.includes('\0') ? v : null)
const folder = (v) => text(v, 4096)
const branchOf = (v) => text(v, 1024)?.slice(0, 200) || null

// ---------- What's left out ----------
// A bot's answer to someone else (frontdesk.js briefOf begins each so), when its session isn't known.
const BOT_BRIEF = /^(?:You're .{1,120} bot in .{1,60}, set up in Bridge AI[.:]|Your brief is in .{1,400}front-desk.{1,200} Read it first)/
// Computer Use's own rules, which an agent that has them in its first message was started with.
const PILOT = PILOT_AGENT_PROMPT.slice(0, 60)
const OWN = () => ['chats', 'chief', 'worktrees'].map((d) => path.join(DATA, d))
function notYours(cwd) {
  if (!cwd) return false
  if (ownRun(cwd)) return true
  const p = path.resolve(String(cwd))
  for (const root of new Set([DATA, real(DATA)])) if (inside(root, p)) return !OWN().some((d) => inside(d, p) || inside(real(d), p))
  return false
}
// The same by Claude Code's folder name for a log, when the log itself doesn't say its folder.
const OURS = ['front-desk', 'consult', 'computer-use', 'insights']
const oursIn = () => [...new Set([...[DATA, real(DATA)].flatMap((d) => OURS.map((x) => path.join(d, x))), ...ownRuns()])]
const notYoursSlug = (name) => ownLog(name) || oursIn().some((d) => name.startsWith(slug(d)))
// And by Cursor Agent's.
const cursorSlug = (p) => path.resolve(p).replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '')
const notYoursCursor = (name) => oursIn().map(cursorSlug).some((s) => name === s || name.startsWith(`${s}-`))
// And by an older Gemini CLI's: the folder's path as SHA-256, so Bridge AI's own folders' are made to compare.
const HASHED = /^[0-9a-f]{64}$/
async function ourHashes() {
  const out = new Set()
  const walk = async (dir, depth) => {
    if (out.size > 5000) return
    out.add(crypto.createHash('sha256').update(dir).digest('hex'))
    if (depth < 3) for (const e of await ents(dir)) if (e.isDirectory()) await walk(path.join(dir, e.name), depth + 1)
  }
  for (const d of oursIn()) await walk(d, 0)
  return out
}

// ---------- The logs ----------
// Real files only: a link in these folders is never followed.
async function statAll(list, signal) {
  const out = []
  for (let i = 0; i < list.length; i += 64) {
    if (signal?.aborted) return out
    await Promise.all(list.slice(i, i + 64).map(async (x) => {
      try { const st = await fs.promises.lstat(x.file); if (st.isFile() && st.size) out.push({ ...x, mtime: st.mtimeMs, size: st.size, ino: st.ino }) } catch { /* gone */ }
    }))
  }
  return out
}
const ents = (dir) => fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])
async function claudeLogs() {
  const dirs = (await Promise.all(CLAUDES.map(async (root) => (await ents(root)).filter((d) => d.isDirectory() && !notYoursSlug(d.name)).map((d) => path.join(root, d.name))))).flat()
  return (await Promise.all(dirs.map(async (dir) => (await ents(dir)).filter((f) => f.isFile() && f.name.endsWith('.jsonl')).map((f) => ({ kind: 'claude', id: path.basename(f.name, '.jsonl'), file: path.join(dir, f.name) }))))).flat()
}
async function codexLogs() {
  const walk = async (dir, depth) => (await Promise.all((await ents(dir)).map(async (e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return depth < 3 ? walk(p, depth + 1) : []
    return e.isFile() && /\.jsonl(?:\.zst)?$/.test(e.name) && UUID.test(e.name) ? [{ kind: 'codex', id: UUID.exec(e.name)[1], file: p, packed: e.name.endsWith('.zst') }] : []
  }))).flat()
  const all = (await Promise.all([codexRoot(), CODEX_LOGS].map((r) => walk(r, 0)))).flat()
  // (One being packed or unpacked is there both ways for a moment.)
  const open = new Set(all.filter((x) => !x.packed).map((x) => x.file))
  return all.filter((x) => !x.packed || !open.has(x.file.slice(0, -4)))
}
const chatLogs = async () => (await ents(CHATS())).filter((f) => f.isFile() && f.name.endsWith('.jsonl')).map((f) => ({ kind: 'chat', id: path.basename(f.name, '.jsonl'), file: path.join(CHATS(), f.name) }))
async function otherLogs() {
  const out = []
  let hashes = null
  for (const place of geminiPlaces()) {
    for (const file of await logsOf('gemini', place.tmp).catch(() => [])) {
      const dir = path.dirname(path.dirname(file))
      const name = path.basename(dir)
      if (HASHED.test(name) && (hashes ||= await ourHashes()).has(name)) continue
      // (Each project's folder says whose it is, too.)
      if (!place.folders[name]) place.folders[name] = await fs.promises.readFile(path.join(dir, '.project_root'), 'utf8').then((s) => (path.isAbsolute(s.trim()) ? folder(s.trim()) : null), () => null) || undefined
      out.push({ kind: 'gemini', id: null, file, at: name, cwd: folder(place.folders[name]) })
    }
  }
  for (const file of await logsOf('qwen').catch(() => [])) out.push({ kind: 'qwen', id: path.basename(file, '.jsonl'), file })
  for (const file of await logsOf('copilot').catch(() => [])) out.push({ kind: 'copilot', id: path.basename(path.dirname(file)), file })
  for (const file of await logsOf('cursor').catch(() => [])) { const at = path.basename(path.dirname(path.dirname(path.dirname(file)))); if (!notYoursCursor(at)) out.push({ kind: 'cursor', id: path.basename(file, '.jsonl'), file, at }) }
  for (const file of await logsOf('agy').catch(() => [])) out.push({ kind: 'agy', id: path.basename(path.dirname(path.dirname(path.dirname(file)))), file })
  for (const file of await logsOf('grok').catch(() => [])) out.push({ kind: 'grok', id: path.basename(path.dirname(file)), file, cwd: folder(grokFolder(path.basename(path.dirname(path.dirname(file))))) })
  return out
}
// Every log, the latest first.
async function logs(signal) {
  const all = (await Promise.all([claudeLogs(), codexLogs(), chatLogs(), otherLogs()])).flat()
  return (await statAll(all, signal)).sort((a, b) => b.mtime - a.mtime)
}

async function piece(file, start, length) {
  const h = await fs.promises.open(file, 'r')
  try { const buf = Buffer.alloc(length); const { bytesRead } = await h.read(buf, 0, length, start); return buf.subarray(0, bytesRead) } finally { await h.close() }
}
// One packed log at a time: each is held whole.
let packing = Promise.resolve()
function unpack({ file, size }) {
  const go = async () => {
    if (size > MAX_PACKED_FILE) throw new Error('too long')
    if (typeof zlib.zstdDecompress !== 'function') throw new Error('packed')
    const raw = await fs.promises.readFile(file)
    return new Promise((ok, no) => zlib.zstdDecompress(raw, { maxOutputLength: MAX_PACKED }, (e, b) => (e ? no(e) : ok(b))))
  }
  const p = packing.then(go, go)
  packing = p.catch(() => {})
  return p
}

// ---------- The start of a log ----------
// Whose it is: { id, cwd, branch, first (your first message), skip (never shown), quiet (a program
// ran it, not you: not among the recent ones) }. Kept by file: the start of a log doesn't change.
const heads = new Map()
const HEADS = 6000
const theirWords = (t) => /^(?:<|# AGENTS\.md instructions|\[Request interrupted)/.test(t)
const firstOf = (t) => oneLine(String(t).slice(0, PART).replace(/\n\n\((?:Started|Sent) by .{1,80} chief of staff\.\)\s*$/, ''), 300)
function headFrom(kind, lines, x) {
  const h = { id: x.id, cwd: x.cwd || null, branch: null, first: null }
  for (const line of lines) {
    if (!line) continue
    let e
    try { e = JSON.parse(line) } catch { continue }
    if (!e || typeof e !== 'object') continue
    if (kind === 'claude') {
      if (typeof e.gitBranch === 'string' && e.gitBranch !== 'HEAD') h.branch ||= branchOf(e.gitBranch)
      if (typeof e.entrypoint === 'string' && e.entrypoint.startsWith('sdk')) h.quiet = true
    } else if (e.type === 'session_meta' && kind === 'codex') {
      const m = e.payload || {}
      h.branch ||= branchOf(m.git?.branch)
      if (m.parent_thread_id || (m.thread_source != null && m.thread_source !== 'user') || (m.source && typeof m.source === 'object' && (m.source.subagent || m.source.internal))) h.skip = true
      if (m.source === 'exec' || m.source === 'mcp') h.quiet = true
    }
    const m = sayOf(kind === 'claude' ? 'claude' : 'codex', e)
    if (!m) continue
    if (m.meta) { h.cwd ||= folder(m.cwd); if (kind === 'codex' && m.id) h.id = m.id; continue }
    h.cwd ||= folder(m.cwd)
    if (!h.first && m.role === 'user' && !theirWords(m.text.trim())) { h.first = firstOf(m.text); h.at = m.ts || null }
    if (h.first && h.cwd) break
  }
  return h
}
async function headOf(x) {
  const hit = heads.get(x.file)
  if (hit && hit.ino === x.ino && (hit.h.first || hit.size === x.size)) return hit.h
  let h = null
  if (OTHER[x.kind]) {
    if (x.file.endsWith('.json') && x.size > MAX_WHOLE) throw new Error('too long')
    const line = (await piece(x.file, 0, Math.min(x.size, 256 * 1024))).toString('utf8').split('\n', 1)[0]
    let e = null
    try { e = JSON.parse(line) } catch { /* a whole file of JSON, or cut */ }
    const id = x.kind === 'gemini' ? e?.sessionId || (x.file.endsWith('.json') ? await fs.promises.readFile(x.file, 'utf8').then((s) => JSON.parse(s).sessionId, () => null) : null) : x.kind === 'copilot' ? e?.data?.sessionId || x.id : x.id
    const said = OTHER[x.kind].read(x.file).find((m) => m.role === 'user')
    h = { id, cwd: x.cwd || folder(x.kind === 'qwen' ? e?.cwd : x.kind === 'copilot' ? e?.data?.context?.cwd : null), branch: branchOf(x.kind === 'qwen' ? e?.gitBranch : x.kind === 'copilot' ? e?.data?.context?.branch : null), first: said ? firstOf(said.text) : null }
    if (x.kind === 'grok') { const began = grokBegan(x.file) || ''; if (began.startsWith('subagent')) h.skip = true; else if (began === 'headless') h.quiet = true }
  } else if (x.packed) h = headFrom('codex', (await unpack(x)).subarray(0, 1024 * 1024).toString('utf8').split('\n'), x)
  else {
    for (const n of [64 * 1024, 1024 * 1024]) {
      h = headFrom(x.kind, (await piece(x.file, 0, Math.min(x.size, n))).toString('utf8').split('\n'), x)
      if ((h.first && h.cwd) || x.size <= n) break
    }
    // (Codex's first line can be longer than that: read to its end, as transcripts.js does.)
    if (x.kind === 'codex' && !h.cwd) { const m = codexMeta(x.file); if (m) { h.cwd = folder(m.cwd); h.id = m.id || h.id } }
    if (x.kind === 'claude') h.cwd = (await movedTo(x)) || h.cwd
  }
  if (typeof h.id !== 'string' || !ID.test(h.id) || notYours(h.cwd) || BOT_BRIEF.test(h.first || '') || h.first?.startsWith(PILOT)) h.skip = true
  heads.delete(x.file)
  heads.set(x.file, { ino: x.ino, size: x.size, h })
  if (heads.size > HEADS) heads.delete(heads.keys().next().value)
  return h
}
// The same of a thread known from the closed ones' list, or null: its log is gone, or can't be read.
async function startOf(t) {
  try {
    const file = locate(t.kind, t.id, t.cwd || '')
    const st = file && await fs.promises.lstat(file)
    return st?.isFile() ? await headOf({ kind: t.kind, id: t.id, file, size: st.size, mtime: st.mtimeMs, ino: st.ino, packed: file.endsWith('.zst'), ...(OTHER[t.kind] ? { cwd: t.cwd } : {}) }) : null
  } catch { return null }
}
// Where a Claude Code conversation goes on now, when it moved to another folder (as search.js).
async function movedTo(x) {
  const n = Math.min(x.size, 64 * 1024)
  const tail = (await piece(x.file, x.size - n, n)).toString('utf8')
  if (!tail.includes('"type":"relocated"')) return null
  for (const line of tail.split('\n').reverse()) if (line.includes('"type":"relocated"')) { try { return folder(JSON.parse(line).relocatedCwd) } catch { /* cut off */ } }
  return null
}
// When anything last happened in it, as its log says; else when the log was last written.
async function lastOf(x) {
  if (x.packed) return x.mtime
  try {
    const n = Math.min(x.size, 64 * 1024)
    const all = [...(await piece(x.file, x.size - n, n)).toString('utf8').matchAll(/"(?:timestamp|created_at)":\s*"(\d{4}-\d\d-\d\dT[^"]{5,30})"/g)]
    const at = all.length ? Date.parse(all.at(-1)[1]) : NaN
    return Number.isFinite(at) && at <= Date.now() + 86400000 ? at : x.mtime
  } catch { return x.mtime }
}

// ---------- What was said ----------
// The best message for each word looked for: got(message) keeps the sentence that says the most.
function keeper(words) {
  const seen = new Map() // word -> { n, role, ts, text, marks }
  return {
    seen,
    take(role, said, ts) {
      const whole = String(said || '')
      // (A long message a part at a time, each going on a little into the next; of its parts, only
      // one that says more than those before is looked at closer.)
      const met = new Set()
      let most = 0
      for (let from = 0; from < whole.length; from += PART) {
        const part = whole.length <= PART ? whole : whole.slice(from, from + PART + 200)
        const mine = has(fold(part), words)
        if (!mine.length || (mine.length <= most && mine.every((w) => met.has(w)))) continue
        most = Math.max(most, mine.length)
        for (const w of mine) met.add(w)
        if (!mine.some((w) => (seen.get(w)?.n || 0) <= mine.length)) continue
        const s = sentence(part, mine)
        const hit = { n: mine.length, role: role === 'user' ? 'user' : 'assistant', ts: typeof ts === 'number' ? ts : text(ts, 40), text: s ? s.text : oneLine(part, 200), marks: s ? s.marks : [] }
        for (const w of mine) if ((seen.get(w)?.n || 0) <= hit.n) seen.set(w, hit)
        if (most === words.length) break // (All of them: no later part can say more.)
      }
    },
  }
}
// A log read through, a piece at a time: every line that could have one of the words. words are looked
// for as they'd be written in JSON. over(): time's up, or nobody's asking any more.
async function readThrough(x, words, keep, over) {
  if (OTHER[x.kind]) {
    if (x.file.endsWith('.json') && x.size > MAX_WHOLE) throw new Error('too long')
    const raw = x.size > 8 * 1024 * 1024 ? null : fold(await fs.promises.readFile(x.file, 'utf8'))
    if (raw && !words.some((w) => raw.includes(w)) && !raw.includes('\\u0')) return true
    for (const m of OTHER[x.kind].read(x.file)) if (m.role === 'user' || m.role === 'assistant') keep.take(m.role, m.text || '', m.ts)
    return true
  }
  const kind = x.kind === 'claude' ? 'claude' : 'codex'
  const inJson = words.map((w) => JSON.stringify(w).slice(1, -1))
  const block = (s) => {
    const f = fold(s)
    if (!inJson.some((w) => f.includes(w))) return
    for (const line of s.split('\n')) {
      if (!line) continue
      const l = line.length >= s.length - 1 ? f : fold(line)
      if (!inJson.some((w) => l.includes(w))) continue
      let e
      try { e = JSON.parse(line) } catch { continue }
      const m = sayOf(kind, e)
      if (m && !m.meta) keep.take(m.role, m.text, m.ts)
    }
  }
  if (x.packed) {
    const all = await unpack(x)
    for (let from = 0; from < all.length;) {
      if (over()) return false
      let to = all.lastIndexOf(10, Math.min(all.length, from + PIECE) - 1) + 1
      if (to <= from) { to = all.indexOf(10, from) + 1; if (!to) to = all.length }
      block(all.toString('utf8', from, to))
      from = to
      await new Promise((r) => setImmediate(r))
    }
    return true
  }
  const h = await fs.promises.open(x.file, 'r')
  try {
    let rest = [] // the pieces of a line not ended yet
    let held = 0
    let skipping = false
    for (let at = 0; ;) {
      if (over()) return false
      const buf = Buffer.allocUnsafe(PIECE)
      const { bytesRead } = await h.read(buf, 0, PIECE, at)
      if (!bytesRead) break
      at += bytesRead
      const got = buf.subarray(0, bytesRead)
      const end = got.lastIndexOf(10)
      if (end < 0) { if (!skipping) { rest.push(got); held += got.length; if (held > MAX_LINE) { rest = []; held = 0; skipping = true } } continue }
      let from = 0
      if (skipping) { from = got.indexOf(10) + 1; skipping = false }
      if (from <= end) block(Buffer.concat([...rest, got.subarray(from, end + 1)]).toString('utf8'))
      rest = end + 1 < got.length ? [got.subarray(end + 1)] : []
      held = got.length - end - 1
    }
    if (rest.length && !skipping) block(Buffer.concat(rest).toString('utf8'))
  } finally { await h.close() }
  return true
}

// Which logs hold a word, as ripgrep says: a Set of files, or null (there's no ripgrep, or it took too
// long). Accents: any letter of the word with or without one.
const ACCENTED = (() => {
  const by = {}
  for (const [a, b] of [[0xc0, 0x24f], [0x1e00, 0x1eff]]) for (let c = a; c <= b; c++) { const ch = String.fromCharCode(c); const base = fold(ch); if (/^[a-z]$/.test(base)) by[base] = (by[base] || '') + ch }
  return by
})()
const escapeRe = (c) => c.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&').replace(/\\([/-])/g, '$1')
const looseRe = (w) => [...JSON.stringify(w).slice(1, -1)].map((c) => (ACCENTED[c] ? `(?:[${c}${ACCENTED[c]}]\\p{M}*)` : escapeRe(c))).join('')
async function viaRipgrep(word, signal, ms) {
  const PATH = await loginPath().catch(() => process.env.PATH)
  const roots = [...CLAUDES, codexRoot(), CODEX_LOGS, CHATS()].filter((r) => fs.existsSync(r))
  if (!roots.length || signal?.aborted) return null
  return new Promise((resolve) => {
    const out = new Set()
    let p
    try {
      p = spawn(IS_WIN ? 'rg.exe' : 'rg', ['-l', '-i', '--no-messages', '--no-ignore', '--no-config', '-e', looseRe(word), '--glob', '*.jsonl', '--glob', '!**/subagents/**', ...ownLogs().flatMap((d) => ['--glob', `!${d}*/**`]), ...roots], { env: { ...process.env, PATH }, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    } catch { return resolve(null) }
    let whole = true
    const stop = () => { whole = false; p.kill() }
    const timer = setTimeout(stop, ms)
    signal?.addEventListener('abort', stop, { once: true })
    p.on('error', () => { clearTimeout(timer); resolve(null) })
    readline.createInterface({ input: p.stdout }).on('line', (l) => out.add(l)).on('close', () => {})
    // (1: nothing found; 2: some of it couldn't be read, so what it says isn't all there is.)
    p.on('close', (code) => { clearTimeout(timer); signal?.removeEventListener('abort', stop); resolve(whole && (code === 0 || code === 1) ? out : null) })
  })
}

// ---------- One look at a time or two ----------
// Two at once, and of those that look at everything (all) one: the next search always has a place.
let going = 0
let deep = 0
const waiting = [] // [{ all, go }]
const room = (all) => going < 2 && !(all && deep)
function next() {
  for (let i = 0; i < waiting.length;) { if (room(waiting[i].all)) waiting.splice(i, 1)[0].go(true); else i++ }
}
async function turn(signal, all) {
  if (signal?.aborted) return false
  const take = () => { going++; if (all) deep++ }
  if (room(all)) { take(); return true }
  return new Promise((r) => {
    const gone = () => { const i = waiting.indexOf(me); if (i >= 0) waiting.splice(i, 1); r(false) }
    const me = { all, go: () => { signal?.removeEventListener('abort', gone); take(); r(true) } }
    waiting.push(me)
    signal?.addEventListener('abort', gone, { once: true })
  })
}
const done = (all) => { going--; if (all) deep--; next() }

// chiefDir: the Chief of Staff's folder. fleet(): the agents as the sidebar has them. closed(): the
// ones you closed (archive.js). describe(cwd): a worktree's { repo, branch } (worktrees.js). projectOf, nameOf(agent), canResume(kind), labelOf(kind).
// hidden(): the sessions you took off History's list. sinceOf(agent): when it last had something from you
// or started, in ms, for one with no log. notSent(kind, id): messages of yours that never went in to a closed one (notsent.js). botRuns(): the sessions the bots answered other people in. cloud(q): cloud agents by what they said.
export function makeFinder({ chiefDir, fleet, closed, describe, projectOf, nameOf, canResume, labelOf, hidden = () => new Set(), sinceOf = () => 0, botRuns = () => new Set(), cloud = () => [], notSent = () => 0 }) {
  // (In the Chief of Staff's own folder: its threads.)
  const isChief = (cwd) => !!cwd && [chiefDir, real(chiefDir)].some((d) => inside(d, path.resolve(cwd)))
  // q: what's looked for (nothing: the latest threads). names: only what's known without reading a log
  // (open and closed agents), at once. all: take longer, to look at every log. id: that session alone.
  async function find({ q = '', limit = 30, names = false, all = false, id = null, signal = null, now = Date.now() } = {}) {
    const asked = parse(q, now)
    const words = id ? [] : asked.words
    const recent = !words.length
    const base = { find: 1, q: asked.q, words }
    if (recent && asked.q && !id) return { ...base, results: [], total: 0, partial: [] } // (a letter typed: nothing yet)
    limit = Math.max(1, Math.min(100, Number(limit) || 30))
    if (!names && !(await turn(signal, all))) return { ...base, results: [], total: 0, partial: [{ code: 'stopped' }] }
    try { return { ...base, ...(await look({ words, when: asked.when, recent, limit, names, all, id, signal, q: asked.q })) } } finally { if (!names) done(all) }
  }

  async function look({ words, when, recent, limit, names, all, id, signal, q }) {
    const until = Date.now() + (all ? BUDGET_ALL : BUDGET)
    const over = () => signal?.aborted || Date.now() > until
    const bots = botRuns()
    const off = hidden()
    const f = await fleet()
    // (Those at work now, too: their conversation isn't in the bots' record until it ends.)
    for (const a of f.agents || []) if (a.helper?.list && a.sessionId) bots.add(a.sessionId)
    const threads = new Map() // kind:session -> thread
    const folders = new Map() // a folder's slug, as Cursor Agent names it -> the folder
    const add = (key, x) => { const t = { files: [], keep: keeper(words), first: null, cwd: null, branch: null, ...x }; threads.set(key, t); return t }
    const known = (cwd) => { if (cwd) folders.set(cursorSlug(cwd), cwd) }
    for (const a of f.agents || []) {
      if (a.kind === 'shell' || a.helper?.list || bots.has(a.sessionId) || (!a.cloud && notYours(a.cwd))) continue
      known(!a.cloud && a.cwd)
      add(a.sessionId && !a.cloud ? `${a.kind}:${a.sessionId}` : `pane:${a.paneId}`, { kind: a.kind, id: a.sessionId || null, agent: a, name: nameOf(a), space: a.workspace || null, cwd: a.cloud ? null : a.cwd || null, project: projectOf(a), branch: a.cloud?.branch || a.worktree?.branch || null })
    }
    const theirs = new Set() // those a log said aren't yours: never listed by what the closed ones' list says
    for (const c of closed()) {
      const x = { ...c, cwd: folder(c.cwd) }
      const key = `${x.kind}:${x.sessionId}`
      if (typeof x.sessionId !== 'string' || !ID.test(x.sessionId)) continue
      if (bots.has(x.sessionId) || notYours(x.cwd)) continue
      known(x.cwd)
      const t = threads.get(key)
      if (t) { t.oldPaneId = x.oldPaneId || null; continue }
      const w = describe(x.cwd)
      add(key, { kind: x.kind, id: x.sessionId, closed: x, name: x.label || null, space: x.workspace || null, cwd: x.cwd || null, project: projectOf({ cwd: x.cwd, worktree: w, chief: isChief(x.cwd), plainChat: inside(path.join(DATA, 'chats'), path.resolve(x.cwd || '/')) }), branch: w?.branch || x.branch || null })
    }
    // What's said of a thread besides its conversation, and which words that has.
    const place = (t) => [t.space, t.project, t.cwd && tilde(t.cwd), t.branch].filter(Boolean)
    const known2 = (t) => { const s = fold([t.name, ...place(t), t.first].filter(Boolean).join('\n')); return words.filter((w) => s.includes(w)) }
    const missing = (t) => { const have = new Set([...known2(t), ...t.keep.seen.keys()]); return words.filter((w) => !have.has(w)) }
    for (const t of threads.values()) {
      if (t.closed?.preview) t.keep.take('assistant', t.closed.preview, t.closed.closedAt)
      if (t.agent?.cloud) t.last = Date.parse(t.agent.cloud.updatedAt || '') || 0
    }

    const partial = []
    let looked = 0
    let unread = 0
    let cut = 0
    let elsewhere = 0
    let list = []
    if (!names) {
      list = await logs(signal)
      if (list.length > MAX_FILES) list = list.slice(0, MAX_FILES)
      const count = list.length
      // ripgrep on the longest word. (Of plain letters: it's told of every accent those can have, not of
      // another script's. And not for a conversation in more than one log, whose words can be in several.)
      const longest = words.filter((w) => /^[\x20-\x7e]+$/.test(w)).sort((a, b) => b.length - a.length)[0]
      const seenOnce = new Set()
      const several = new Set()
      if (longest) for (const x of list) { const k = `${x.kind}:${x.id}`; if (seenOnce.has(k)) several.add(k); else seenOnce.add(k) }
      const holds = longest && list.length > 20 ? await viaRipgrep(longest, signal, Math.min(1500, (until - Date.now()) / 2)) : null
      const rgReads = (x) => holds && !x.packed && !several.has(`${x.kind}:${x.id}`) && (x.kind === 'claude' || x.kind === 'codex' || x.kind === 'chat')
      let next = 0
      let enough = false
      let oldest = null
      const full = () => { let n = 0; for (const t of threads.values()) if (t.shown) n++; return n >= limit }
      const one = async (x) => {
        if (id && x.id && x.id !== id && x.kind !== 'codex') return
        // Antigravity CLI's logs don't say which folder they ran in, so what Bridge AI asked it for itself
        // can't be told from what you did: only those of agents it has, or had, here.
        if (x.kind === 'agy' && !threads.has(`agy:${x.id}`) && !off.has(x.id)) { elsewhere++; return }
        const h = await headOf(x)
        const key = `${x.kind}:${h.id || x.id}`
        if (h.skip) { theirs.add(key); if (threads.has(key) && !threads.get(key).agent) threads.delete(key); return }
        if (theirs.has(key) || bots.has(h.id) || (id && h.id !== id)) return
        const cwd = h.cwd || (x.kind === 'cursor' ? folders.get(x.at) : null) || null
        known(h.cwd)
        let t = threads.get(key)
        if (!t) {
          if (recent && !id && off.has(h.id)) return
          if (recent && !id && (h.quiet || !h.first)) return
          const w = describe(cwd)
          t = add(key, { kind: x.kind, id: h.id, name: null, space: null, cwd, project: cwd ? projectOf({ cwd, worktree: w, plainChat: inside(path.join(DATA, 'chats'), path.resolve(cwd)), chief: isChief(cwd) }) : null, branch: w?.branch || null })
        }
        t.files.push(x)
        t.first ||= h.first
        t.cwd ||= cwd
        t.branch ||= h.branch
        if (recent) { t.shown = true; enough ||= full(); return }
        const need = missing(t)
        if (need.length && OTHER[x.kind] && x.size > 8 * 1024 * 1024) cut++
        if (need.length && !(enough && !t.agent && !t.closed) && !(rgReads(x) && need.includes(longest) && !holds.has(x.file)) && !(await readThrough(x, words, t.keep, over))) looked--
        if (!missing(t).length) { t.shown = true; enough ||= full() }
      }
      const work = async () => {
        while (next < list.length && !over() && !(recent && enough)) {
          const x = list[next++]
          looked++
          oldest = x.mtime
          // (Whatever's wrong with one log, the rest are looked at, and it's counted.)
          try { await one(x) } catch { looked--; unread++ }
        }
      }
      await Promise.all(Array.from({ length: AT_ONCE }, work))
      if (signal?.aborted) partial.push({ code: 'stopped' })
      else if (looked + unread < count && !(recent && enough) && !id) partial.push({ code: 'time', looked, of: count, since: oldest ? new Date(oldest).toISOString() : null, ...(all ? { all: true } : {}) })
      if (unread) partial.push({ code: 'unread', n: unread })
      if (elsewhere && words.length) partial.push({ code: 'agyOnly', n: elsewhere })
      if (cut) partial.push({ code: 'cut', n: cut }) // (very long ones, of which only the end is read: otherlogs.js)
      // Agents whose conversations Bridge AI can't read: found by name alone.
      const blind = [...new Set([...threads.values()].filter((t) => !t.agent?.cloud && t.kind && !readsLog(t.kind)).map((t) => labelOf(t.kind)))]
      if (words.length && blind.length) partial.push({ code: 'namesOnly', kinds: blind })
    }

    // ---------- In order ----------
    const rows = []
    for (const [key, t] of threads) {
      if (id ? t.id !== id : words.length && missing(t).length) continue
      if (recent && !id && !t.agent && !t.closed && !t.shown) continue
      const name = fold(t.name || '')
      const at = fold([t.name, ...place(t)].filter(Boolean).join('\n'))
      const opening = fold([t.name, ...place(t), t.first].filter(Boolean).join('\n'))
      const rank = !words.length ? 0 : words.every((w) => name.includes(w)) ? 4 : words.every((w) => at.includes(w)) ? 3 : words.every((w) => opening.includes(w)) ? 2 : 1
      const file = t.files.sort((a, b) => b.mtime - a.mtime)[0] || null
      rows.push({ key, t, rank, file, last: file?.mtime || t.last || Date.parse(t.closed?.closedAt || '') || (t.agent ? Number(sinceOf(t.agent)) || 0 : 0) })
    }
    const order = (a, b) => b.rank - a.rank || inWhen(when, b.last) - inWhen(when, a.last) || b.last - a.last
    rows.sort(order)
    // A closed one whose log wasn't come to (a quick look, or out of time): its start says whose it is.
    const top = []
    let not = 0
    for (const r of rows) {
      if (top.length >= limit) break
      if (r.t.closed && !r.t.agent && !r.file && (await startOf(r.t))?.skip) { not++; continue }
      top.push(r)
    }
    const total = rows.length - not
    await Promise.all(top.map(async (r) => {
      if (r.file) r.last = await lastOf(r.file)
      // (Just closed counts as just used: it's what you'd look for first.)
      if (recent && r.t.closed) r.last = Math.max(r.last, Date.parse(r.t.closed.closedAt) || 0)
    }))
    top.sort(order)
    const results = top.map((r) => shown(r, words))
    // Cloud agents, by what they said (their names are among the open ones above).
    if (words.length && !names && !id) for (const c of cloud(q)) if (!results.some((r) => r.paneId === c.paneId)) results.push({ ...c, state: 'open', name: c.label, project: null, branch: null, why: c.hits?.[0] ? { where: 'said', role: c.hits[0].role, text: c.hits[0].text, marks: marks(c.hits[0].text, words) } : null, last: c.last || 0 })
    return { results, total: Math.max(total, results.length), partial }
  }

  function shown({ t, rank, last }, words) {
    const a = t.agent
    const name = t.name || t.first || null
    let why = null
    if (rank === 4 || rank === 3) {
      const part = rank === 4 ? t.name : place1(t, words)
      why = { where: rank === 4 ? 'name' : 'place', text: part, marks: marks(part, words) }
    } else if (rank === 2) { const s = sentence(t.first, words) || { text: oneLine(t.first, 220), marks: [] }; why = { where: 'first', role: 'user', text: s.text, marks: marks(s.text, words) } } else if (rank === 1) {
      // The sentence that says the most of them, and one more for the words it hasn't.
      const hits = []
      const left = new Set(words)
      for (const h of [...new Set(t.keep.seen.values())].sort((x, y) => y.n - x.n)) {
        const mine = has(fold(h.text), [...left])
        if (hits.length && !mine.length) continue
        hits.push(h); for (const w of mine) left.delete(w)
        if (hits.length === 2 || !left.size) break
      }
      const [h, more] = hits
      why = h ? { where: 'said', role: h.role, ts: h.ts, text: h.text, marks: marks(h.text, words), ...(more ? { more: { role: more.role, ts: more.ts, text: more.text, marks: marks(more.text, words) } } : {}) } : { where: 'first', role: 'user', text: t.first || '', marks: marks(t.first || '', words) }
    }
    const open = !!a
    // Open as an agent, closed, or put aside (threads that settle by themselves say so on their row).
    const state = !open ? 'closed' : a.settled || a.snoozed || a.snoozedUntil ? 'settled' : 'open'
    const never = !open && !!t.closed && written({ kind: t.kind, sessionId: t.id, cwd: t.cwd }) === false
    const cant = open ? null : !t.id || !canResume(t.kind) ? 'kind' : !t.cwd ? 'folder' : null
    const left = open || !t.id ? 0 : notSent(t.kind, t.id)
    return {
      kind: t.kind, kindLabel: a?.kindLabel || labelOf(t.kind), sessionId: t.id, paneId: a?.paneId || null, oldPaneId: t.closed?.oldPaneId || t.oldPaneId || null, archiveId: t.closed?.id || null,
      state, status: standing(a) || null, chief: !!a?.chief || isChief(t.cwd),
      name: name ? oneLine(name, 160) : null, named: !!t.name, first: t.first || null, workspace: t.space, project: t.project, branch: t.branch, cwd: tilde(t.cwd), fullCwd: t.cwd,
      last: Math.round(last) || null, closedAt: t.closed?.closedAt || null, said: t.closed?.preview || null, why, ...(never ? { never: true } : {}), ...(cant ? { cant } : {}), ...(left ? { notSent: left } : {}),
    }
  }
  // Where it is, for a match there: the parts the words are in.
  const place1 = (t, words) => { const parts = [t.space, t.project, t.branch, t.cwd && tilde(t.cwd)].filter(Boolean); const hit = [...new Set(parts)].filter((p) => has(fold(p), words).length); return (hit.length ? hit : parts).join(' › ') }

  return { find }
}
