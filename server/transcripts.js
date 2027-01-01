// Turn an agent's on-disk transcript into chat messages.
// Claude Code: ~/.claude/projects/<cwd slug>/<session>.jsonl
// Codex:       $CODEX_HOME/sessions/YYYY/MM/DD/rollout-<local time>-<thread id>[_<rollout id>].jsonl
//              (~/.codex without CODEX_HOME), packed to .jsonl.zst once a week old
import { plainText, unpaste } from '../shared/plaintext.js'
import { withoutTold } from '../shared/chieftold.js'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import zlib from 'node:zlib'
import { CLAUDE_EDITS, claudeEdit, codexPatch, codexPatches, codexChanges, codexFailed, stepPlan, stepTask } from './edits.js'
import { isCode, codeCalls, codePlan, patchOf, hintOf, itemStep, sameStep } from './codexcode.js'
import { dataFile } from './paths.js'
import { OTHER } from './otherlogs.js'
import { readAdded } from './logread.js'
import { tally } from './perf.js'
import { excerpt } from '../shared/excerpt.js'
import { detectLimitOrOffline } from '../shared/router.js'
import { nameOfId } from '../src/models.js'
import { CLAUDE_LOGS, CODEX_LOGS } from './localhome.js'

const HOME = os.homedir()
const HOME_REAL = (() => { try { return fs.realpathSync(HOME) } catch { return HOME } })()
const TAIL_BYTES = 3 * 1024 * 1024
const pathCache = new Map()

function shortenHome(s) {
  for (const h of HOME_REAL !== HOME ? [HOME, HOME_REAL] : [HOME]) {
    if (s === h || s.startsWith(`${h}/`) || s.startsWith(`${h}\\`)) return `~${s.slice(h.length)}`
  }
  return s
}

// Yours, then the ones of agents on a model of this computer's, which are kept apart (localhome.js).
const CLAUDE_ROOT = path.join(HOME, '.claude', 'projects')
const claudeFile = (sessionId, cwd) => claudeFileIn(CLAUDE_ROOT, sessionId, cwd) || claudeFileIn(CLAUDE_LOGS, sessionId, cwd)
function claudeFileIn(root, sessionId, cwd) {
  const direct = path.join(root, cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`)
  if (fs.existsSync(direct)) return direct
  // The agent may have changed directory after starting; scan project dirs. A Claude Code that has
  // never saved a session has no projects folder yet: no transcript, not an error. One moved to
  // another folder is in both (the old folder's copy as it was then, movefolder.js): the newest is
  // where it goes on.
  let dirs = []
  try { dirs = fs.readdirSync(root) } catch { return null }
  let found = null
  for (const dir of dirs) {
    const p = path.join(root, dir, `${sessionId}.jsonl`)
    let at
    try { at = fs.statSync(p).mtimeMs } catch { continue }
    if (!found || at > found.at) found = { p, at }
  }
  return found?.p || null
}

// Codex's logs, as codex-rs/rollout/src (recorder.rs precompute_new_rollout_path, rollout_file_name.rs,
// compression.rs) has them in 0.174: under $CODEX_HOME/sessions (~/.codex without it), a folder for
// each day by the computer's own date, rollout-<local time>-<thread id>.jsonl. A thread rewound to an
// earlier message (thread/revert) goes on in a new log, rollout-<time>-<thread id>_<rollout id>.jsonl
// (older versions: <old id>_<new id>); follow those to the newest, so Chat shows the conversation as
// it stands (also when you rewound in Codex's own terminal). A log a week old is packed, .jsonl.zst,
// and unpacked again when the conversation is opened.
export const codexRoot = () => path.join(process.env.CODEX_HOME || path.join(HOME, '.codex'), 'sessions')
const codexDay = (root, d) => path.join(root, String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'))
// The day folders a log begun lately is in: today's and yesterday's, and tomorrow's. Since 0.160 the
// log is written by Codex's shared background server (its daemon, app-server-daemon), on that
// server's own local date: one started by another program in another time zone (TZ) files today's
// logs under a day this computer hasn't come to yet.
const codexDays = (root = codexRoot()) => [0, 1, -1].map((n) => codexDay(root, new Date(Date.now() - n * 864e5)))
const ROLLOUT_ID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl(?:\.zst)?$/
function codexFile(sessionId, depth = 0) {
  const p = codexById(sessionId)
  if (!p || depth > 8) return p
  let next = null
  for (const dir of new Set([path.dirname(p), ...codexDays(p.startsWith(CODEX_LOGS + path.sep) ? CODEX_LOGS : codexRoot())])) {
    let names = []
    try { names = fs.readdirSync(dir) } catch { continue }
    for (const n of names) {
      if (!n.endsWith('.jsonl') || !n.includes(`${sessionId}_`)) continue
      let t
      try { t = fs.statSync(path.join(dir, n)).mtimeMs } catch { continue }
      if (!next || t > next.t) next = { t, id: n.slice(n.indexOf(`${sessionId}_`) + sessionId.length + 1, -6) }
    }
  }
  return next?.id ? codexFile(next.id, depth + 1) || p : p
}
// The log named by a thread's or a rollout's id (kept once found; looked for again if it went, as
// it does when Codex packs or unpacks it).
function codexById(id) {
  const key = `codex-exact:${id}`
  let p = pathCache.get(key)
  if (!p || !fs.existsSync(p)) { p = codexFileExact(id); if (p) pathCache.set(key, p); else pathCache.delete(key) }
  return p
}
const codexFileExact = (sessionId) => codexFileIn(codexRoot(), sessionId) || codexFileIn(CODEX_LOGS, sessionId)
function codexFileIn(root, sessionId) {
  if (!fs.existsSync(root)) return null
  // (A file Codex moves while this looks, packing or unpacking it, is passed over.)
  const isDir = (p) => { try { return fs.statSync(p).isDirectory() } catch { return false } }
  const walk = (dir, depth) => {
    let names = []
    try { names = fs.readdirSync(dir).sort().reverse() } catch { return null }
    for (const name of names) {
      const p = path.join(dir, name)
      if (depth < 3) {
        if (isDir(p)) {
          const hit = walk(p, depth + 1)
          if (hit) return hit
        }
      } else if (name.endsWith(`${sessionId}.jsonl`)) {
        return p
      } else if (name.endsWith(`${sessionId}.jsonl.zst`)) {
        return fs.existsSync(p.slice(0, -4)) ? p.slice(0, -4) : p
      }
    }
    return null
  }
  return walk(root, 0)
}

// A Codex log's first line, its session_meta: { id (the thread's), timestamp (when it began), cwd,
// source, thread_source, parent_thread_id, forked_from_id, history_base, history_mode, cli_version }.
// Codex writes its base instructions in it too (since 0.90), 7 to 25 KB of them, so it's read to its
// end (up to 4 MB). Kept by file: it never changes. null when it can't be read.
const metas = new Map()
export function codexMeta(file) {
  let st
  try { st = fs.statSync(file) } catch { return null }
  const key = `${st.ino}:${st.birthtimeMs}`
  const hit = metas.get(file)
  if (hit?.key === key) return hit.meta
  let line = null
  if (file.endsWith('.zst')) line = unpacked(file).toString('utf8').split('\n', 1)[0]
  else {
    const fd = fs.openSync(file, 'r')
    try {
      const parts = []
      for (let at = 0, n = 1; n > 0 && at < 4 * 1024 * 1024;) {
        const buf = Buffer.alloc(64 * 1024)
        n = fs.readSync(fd, buf, 0, buf.length, at)
        const nl = buf.subarray(0, n).indexOf(10)
        parts.push(buf.subarray(0, nl >= 0 ? nl : n))
        at += n
        if (nl >= 0) { line = Buffer.concat(parts).toString('utf8'); break }
      }
    } finally { fs.closeSync(fd) }
  }
  let meta = null
  try { const e = JSON.parse(line); meta = e?.type === 'session_meta' && e.payload && typeof e.payload === 'object' ? e.payload : null } catch { /* still being written, or not Codex's */ }
  if (meta || st.size > 4 * 1024 * 1024) { metas.set(file, { key, meta }); if (metas.size > 500) metas.delete(metas.keys().next().value) }
  return meta
}
// A packed log (.jsonl.zst), unpacked. (Node.js 22.15 and later unpack Zstandard; before, it says so.)
function unpacked(file) {
  if (typeof zlib.zstdDecompressSync !== 'function') throw new Error('Codex packed this conversation away, and this version of Node.js can\'t unpack it')
  return zlib.zstdDecompressSync(fs.readFileSync(file), { maxOutputLength: 512 * 1024 * 1024 })
}
// What a Codex log goes on from: a thread forked from another, or rewound to an earlier message,
// starts a new log whose session_meta names the log before it and how much of that it keeps
// (history_base: { thread_id: that log's rollout id, end_byte_offset }), and holds only what came
// after (codex-rs/thread-store/src/local/rollout_lineage.rs). Those entries, oldest first, back
// through up to 8 logs and 3 MB.
function codexBefore(first, depth = 0, budget = TAIL_BYTES) {
  const base = first?.type === 'session_meta' ? first.payload?.history_base : null
  const end = Number(base?.end_byte_offset) || 0
  if (!base?.thread_id || end <= 0 || depth > 8 || budget <= 0) return []
  const file = codexById(String(base.thread_id))
  if (!file) return []
  let buf
  let start = 0
  if (file.endsWith('.zst')) {
    const all = unpacked(file)
    const upTo = Math.min(end, all.length)
    start = Math.max(0, upTo - budget)
    buf = all.subarray(start, upTo)
  } else {
    const upTo = Math.min(end, fs.statSync(file).size)
    start = Math.max(0, upTo - budget)
    buf = Buffer.alloc(upTo - start)
    const fd = fs.openSync(file, 'r')
    try { fs.readSync(fd, buf, 0, buf.length, start) } finally { fs.closeSync(fd) }
  }
  const lines = buf.toString('utf8').split('\n')
  if (start > 0) lines.shift() // cut mid-line
  const entries = parseLines(lines.filter(Boolean))
  const before = start === 0 ? codexBefore(entries[0], depth + 1, budget - buf.length) : []
  return [...before, ...entries.filter((e) => e.type !== 'session_meta')]
}

// A conversation that goes on in another folder now (movefolder.js): looked for again, where it is.
export const forget = (kind, sessionId) => { pathCache.delete(`${kind}:${sessionId}`) }

export function locate(kind, sessionId, cwd) {
  if (kind === 'codex') return codexFile(sessionId) // checks for newer forks each time (cached underneath)
  // Bridge AI's own chat (chatagent.js) logs in Codex's format, so it's read as Codex is.
  if (kind === 'chat') { const f = /^[\w-]{8,64}$/.test(sessionId || '') && dataFile('chat-logs', `${sessionId}.jsonl`); return f && fs.existsSync(f) ? f : null }
  const key = `${kind}:${sessionId}`
  const cached = pathCache.get(key)
  if (cached && fs.existsSync(cached) && !(kind === 'agy' && cached.endsWith('transcript.jsonl') && fs.existsSync(path.join(path.dirname(cached), 'transcript_full.jsonl')))) return cached
  // Gemini CLI, Antigravity CLI, Qwen Code, Copilot CLI, Cursor Agent and Grok Build: their own logs (otherlogs.js).
  const file = kind === 'claude' ? claudeFile(sessionId, cwd) : OTHER[kind] && sessionId && (cwd || kind === 'agy' || kind === 'copilot' || kind === 'grok') ? OTHER[kind].locate(String(sessionId), cwd || '') : null
  if (file) pathCache.set(key, file)
  return file
}

// Whether Bridge AI reads this kind of agent's conversation from its own log (Claude Code, Codex, its
// own chat, and otherlogs.js's). The others' Chat is made from their terminal (termchat.js).
export const readsLog = (kind) => kind === 'claude' || kind === 'codex' || kind === 'chat' || !!OTHER[kind]

// Whether an agent's conversation was ever written: true or false for an agent whose log Bridge AI
// reads, null for one it can't tell. An agent closed before its first message (Claude Code is given
// its session's id as it starts, and writes the log only then) has none to resume.
export function written({ kind, sessionId, cwd }) {
  if (!readsLog(kind)) return null
  try { return !!locate(kind, String(sessionId || ''), String(cwd || '')) } catch { return null }
}

// The end of the file, as whole lines; `start` is where the first whole line begins. at: and where
// each line begins (offs), for a cut in the middle of it (cutAt).
function readTail(file, bytes = TAIL_BYTES, at = false) {
  const { size } = fs.statSync(file)
  let start = Math.max(0, size - bytes)
  const fd = fs.openSync(file, 'r')
  let buf = Buffer.alloc(size - start)
  fs.readSync(fd, buf, 0, buf.length, start)
  fs.closeSync(fd)
  tally('logBytes', buf.length)
  if (start > 0) { const nl = buf.indexOf(10); buf = nl < 0 ? Buffer.alloc(0) : buf.subarray(nl + 1); start = nl < 0 ? size : start + nl + 1 } // the first line is likely partial
  if (!at) return { lines: buf.toString('utf8').split('\n').filter(Boolean), start }
  const lines = []
  const offs = []
  for (let from = 0; from < buf.length;) {
    let nl = buf.indexOf(10, from)
    if (nl < 0) nl = buf.length
    if (nl > from) { lines.push(buf.toString('utf8', from, nl)); offs.push(start + from) }
    from = nl + 1
  }
  return { lines, start, offs }
}
const tailLines = (file, bytes) => readTail(file, bytes).lines

// The end of a log as its entries, each line read and parsed once: what was added since the last
// look is read on from where that one stopped (an agent only adds to its log), and lines that went
// out of the last `bytes` are let go. The same as readTail(file, bytes, true) with each line parsed
// (parseLines), but a chat open on an agent at work read and parsed its last 3 MB again for each
// line it added, most of what the chat cost the server (perf-load). { entries, start, at: each
// entry's place in the file }. At most a few logs are kept, the ones read last, and none for long
// (kept(), below).
const tails = new Map() // file -> { ino, size, mtimeMs, end, start, recs: [{ off, nl, ok, e }], rest, at, used }
const TAILS = 4
const parsed = (text) => { try { return { ok: true, e: JSON.parse(text) } } catch { return { ok: false, e: undefined } } }
function tailEntries(file, bytes = TAIL_BYTES) {
  const st = fs.statSync(file)
  let c = tails.get(file)
  // Anything but lines added at its end (another file in its place, a shorter one, one written
  // over at the same size): read as it is now.
  if (c && (c.ino !== st.ino || st.size < c.size || (st.size === c.size && st.mtimeMs !== c.mtimeMs))) c = null
  if (!c || st.size > c.size) {
    const from = c ? c.end : Math.max(0, st.size - bytes)
    // (From the new line before where it stopped, which is still there if lines were only added.)
    const back = c && from > 0 ? 1 : 0
    const whole = Buffer.alloc(st.size - from + back)
    const fd = fs.openSync(file, 'r')
    try { fs.readSync(fd, whole, 0, whole.length, from - back) } finally { fs.closeSync(fd) }
    tally('logBytes', whole.length)
    if (back && whole[0] !== 10) { tails.delete(file); return tailEntries(file, bytes) }
    const buf = whole.subarray(back)
    let i = 0
    if (!c) {
      c = { ino: st.ino, end: from, start: from, recs: [], at: new WeakMap() }
      // (The first line is likely partial, as readTail has it; none at all: as it says, nothing.)
      if (from > 0) { const nl = buf.indexOf(10); if (nl < 0) { tails.delete(file); return { entries: [], start: st.size, at: new WeakMap() } } i = nl + 1; c.start = c.end = from + i }
    }
    // Each whole line (ending in a new line) once; what's after the last is read again next time.
    for (let nl = buf.indexOf(10, i); nl >= 0; i = nl + 1, nl = buf.indexOf(10, i)) {
      const r = { off: from + i, nl: from + nl, ...(nl > i ? parsed(buf.toString('utf8', i, nl)) : { ok: false, e: undefined }) }
      if (r.ok && r.e && typeof r.e === 'object') c.at.set(r.e, r.off)
      c.recs.push(r)
    }
    c.end = from + i
    c.rest = i < buf.length ? buf.toString('utf8', i) : ''
    Object.assign(c, { size: st.size, mtimeMs: st.mtimeMs })
    // Lines now further back than `bytes`: let go, from the first whole one after that point, as
    // readTail starts.
    const cut = st.size - bytes
    if (cut > 0 && cut >= c.start) {
      const k = c.recs.findIndex((r) => r.nl >= cut)
      if (k < 0) { tails.delete(file); return tailEntries(file, bytes) }
      c.start = c.recs[k].nl + 1
      c.recs = c.recs.slice(k + 1)
    }
  }
  c.used = Date.now()
  tails.delete(file)
  tails.set(file, c)
  while (tails.size > TAILS) tails.delete(tails.keys().next().value)
  const entries = []
  for (const r of c.recs) if (r.ok) entries.push(r.e)
  // (A last line with no new line after it yet, as readTail reads it: parsed each time.)
  if (c.rest) { const r = parsed(c.rest); if (r.ok) { entries.push(r.e); if (r.e && typeof r.e === 'object') c.at.set(r.e, c.end) } }
  return { entries, start: c.start, at: c.at }
}

// What's been made of the end of a log, kept while the log stays as it is: the same file, its size
// and the time it was written (an agent only ever adds to its log), and where an Undo left the
// conversation (undone, below), which moves its end with nothing written. Each was read again from
// the file every time it was asked for: a chat's stream looks every 3 s for a new session, the
// board's tiles ask every 5 s in each window, the agent map every 4 s, so a computer with 20
// agents and three windows on their chats read 7 MB a second of logs that hadn't changed (perf-load).
// kept(keep) gives made(file, sessionId, what, fn): fn()'s answer, made again only once the log or
// the Undo has moved on since. At most `keep` logs are kept, the ones asked about last, and none
// that nothing has asked about for two minutes.
const stampOf = (file, sessionId) => {
  const st = fs.statSync(file)
  const u = sessionId ? undone.get(sessionId) : null
  return `${st.ino}:${st.size}:${st.mtimeMs}${u ? `:${u.leaf}>${u.newest}` : ''}`
}
const keeps = [tails]
function kept(keep) {
  const logs = new Map() // file -> { stamp, made: Map(what -> answer), used }
  keeps.push(logs)
  return (file, sessionId, what, fn) => {
    const stamp = stampOf(file, sessionId)
    let hit = logs.get(file)
    if (hit?.stamp !== stamp) hit = { stamp, made: new Map() }
    hit.used = Date.now()
    logs.delete(file)
    logs.set(file, hit)
    while (logs.size > keep) logs.delete(logs.keys().next().value)
    if (!hit.made.has(what)) hit.made.set(what, fn())
    return hit.made.get(what)
  }
}
setInterval(() => { const old = Date.now() - 120000; for (const logs of keeps) for (const [f, x] of logs) if (x.used < old) logs.delete(f) }, 60000).unref?.()

function toolLabel(block) {
  const input = block.input || {}
  const file = typeof input.file_path === 'string' ? input.file_path : typeof input.path === 'string' ? input.path : ''
  const raw = input.description || input.command || input.file_path || input.pattern || input.url || input.prompt || input.path || ''
  const line = String(raw).split('\n')[0]
  const isPath = !input.description && !input.command && (raw === input.file_path || raw === input.path)
  const shown = isPath ? shortenHome(line) : line
  const hint = shown.length <= 140 ? shown : isPath ? `…${shown.slice(-139)}` : shown.slice(0, 140)
  const plan = stepPlan(block.name, input)
  const task = !plan && stepTask(block.name, input)
  return { tool: block.name, hint, ...(file ? { file: file.split('\n')[0].slice(0, 2000) } : {}), ...(plan && { plan }), ...(task && { task }) }
}

// Only the conversation as it stands. Claude never deletes from its log: after a rewind (an
// edited message) the old turns stay in the file, and each entry points at its parent. So start
// at the newest entry and follow the parents back; entries off that path were rewound away.
// A /compact starts a new chain. Its first entry (the compact boundary) points back to the old one:
// older Claude versions with logicalParentUuid, newer ones through the messages it kept from before
// (compactMetadata.preservedMessages), which sit just before the boundary. So the walk goes back by
// place in the file, to the latest of those it finds, and on through every compaction. Each
// message is kept once, where it first appeared. `frontier` lists the ids to look for further back
// in the file (null at the start of the conversation). `leaf`: start there instead (after an undo,
// see markUndone; '' when it went back to before the first message).
const backTo = (e) => (e.parentUuid ? [e.parentUuid] : [e.logicalParentUuid, ...(e.compactMetadata?.preservedMessages?.allUuids || e.compactMetadata?.preservedMessages?.uuids || []), e.compactMetadata?.preservedSegment?.headUuid].filter(Boolean))
function activeBranch(entries, leaf) {
  if (leaf === '') return { kept: [], frontier: null }
  const at = new Map() // uuid -> indexes, ascending
  entries.forEach((e, i) => { if (e.uuid && !e.isSidechain) { if (!at.has(e.uuid)) at.set(e.uuid, []); at.get(e.uuid).push(i) } })
  let i = leaf ? (at.get(leaf) || []).at(-1) ?? -1 : entries.findLastIndex((e) => e.uuid && !e.isSidechain)
  if (i < 0) return leaf ? { kept: [], frontier: [leaf] } : { kept: entries, frontier: null }
  const keep = new Set()
  let frontier = null
  for (;;) {
    keep.add(i)
    const e = entries[i]
    const ids = backTo(e)
    frontier = ids.length ? ids : null
    if (!frontier) break
    const prev = Math.max(-1, ...ids.flatMap((u) => (at.get(u) || []).filter((j) => j < i)))
    if (prev < 0) break // further back than this part of the file
    i = prev
  }
  const seen = new Set()
  return { kept: entries.filter((e, j) => !e.uuid || (keep.has(j) && !seen.has(e.uuid) && seen.add(e.uuid))), frontier }
}

const parseLines = (lines) => { const out = []; for (const line of lines) { try { out.push(JSON.parse(line)) } catch { /* partial line */ } } return out }
function parseClaude(lines, sessionId) { const entries = parseLines(lines); return claudeMessages(activeBranch(entries, leafOf(sessionId, entries)).kept) }

// A tool message that edits files carries its call id and { path, add, del } per file (edits.js).
const changesOf = (edits) => edits.map(({ path, add, del }) => ({ path, add, del }))

// The first message of an agent started by a hand-off (handoff.js): in Chat, a line saying where
// it came from, with the handover itself folded under it, rather than a wall of text from you.
export const HANDOVER = /^\[Bridge AI handover from ([^\]\n]{1,60})\]\s*/
const handover = (text, ts) => {
  const m = HANDOVER.exec(text)
  return m && { role: 'event', status: 'completed', text: `Handed over from ${m[1]}`, summary: text.slice(m[0].length).slice(0, 40000), handover: m[1], ts }
}
const withHandover = (msgs) => msgs.map((m) => {
  if (m.role !== 'user') return m
  const h = handover(m.text, m.ts)
  return h ? { ...h, ...(m.id && { id: m.id }) } : m
})

// A model switch (/model, typed anywhere): Claude Code logs the command, then what it said, as
// local command entries (type "system" in newer versions, "user" in older ones).
// eslint-disable-next-line no-control-regex
const noAnsi = (s) => String(s || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
const entryText = (e) => (typeof e.content === 'string' ? e.content : typeof e.message?.content === 'string' ? e.message.content : '')
const MODEL_CMD = /<command-name>\/model<\/command-name>/
const LOCAL_OUT = /<local-command-stdout>([\s\S]*?)<\/local-command-stdout>/
// { arg } for the /model command entry, { said } for its output, null for anything else.
function modelStep(e) {
  if (e.isSidechain) return null
  const t = entryText(e)
  if (!t) return null
  if (MODEL_CMD.test(t)) return { arg: (/<command-args>([^<]*)<\/command-args>/.exec(t)?.[1] || '').trim() }
  if (/<command-name>/.test(t)) return { other: true }
  const out = LOCAL_OUT.exec(t)
  return out ? { said: noAnsi(out[1]).trim() } : null
}
const SET_MODEL = /^(set model to|kept model as)\b/i

// The words of a message Claude Code took in mid-turn ('' for one that isn't yours, a background
// task's notice), or null for any other entry.
function queuedPrompt(e) {
  const at = e.type === 'attachment' && e.attachment?.type === 'queued_command' ? e.attachment : null
  if (!at || e.isSidechain) return null
  if ((at.commandMode || 'prompt') !== 'prompt' || (at.origin?.kind && at.origin.kind !== 'human')) return ''
  const p = at.prompt
  return unpaste(typeof p === 'string' ? p : Array.isArray(p) ? p.filter((b) => b.type === 'text').map((b) => b.text).join('\n\n') : '').trim()
}

function claudeMessages(entries) {
  const out = []
  const calls = new Map() // edit call id -> { m: its message, b: the call }, for the count its result brings
  // Each message keeps its entry's id, so pages of older messages join up without repeats.
  let cur = null
  let k = 0
  let modelCmd = false // the last local command was /model: its output says how the switch went
  const add = (m) => out.push(cur ? { ...m, id: `${cur}:${k++}` } : m)
  for (const e of entries) {
    cur = e.uuid || null
    k = 0
    const step = modelStep(e)
    if (step?.arg != null || step?.other) modelCmd = step.arg != null
    if (step?.arg != null) continue
    if (step?.said != null) {
      // "Set model to Sonnet 4.5": a line in the chat, like Claude's own terminal shows it.
      if (modelCmd || SET_MODEL.test(step.said)) add({ role: 'event', status: /^set model/i.test(step.said) ? 'completed' : SET_MODEL.test(step.said) ? '' : 'failed', text: step.said.split('\n')[0].replace(/`/g, '').slice(0, 200), ts: e.timestamp })
      modelCmd = false
      continue
    }
    // A message you sent while it worked, which it took in between two steps: Claude Code logs it as
    // an attachment, not as a message from you. mid: it didn't start a reply of its own.
    const mid = queuedPrompt(e)
    if (mid != null) { if (mid) add({ role: 'user', text: mid, ts: e.timestamp, mid: true }); continue }
    if ((e.type !== 'user' && e.type !== 'assistant') || e.isMeta || e.isSidechain) continue
    // Claude's summary of earlier turns (after /compact or "summarize"): a note, not your message.
    if (e.isCompactSummary) {
      const c = e.message?.content
      const summary = typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => b.text || '').join('\n') : ''
      add({ role: 'event', status: 'completed', text: 'Earlier conversation summarized', summary: summary.slice(0, 40000), ts: e.timestamp })
      continue
    }
    const content = e.message?.content
    const ts = e.timestamp
    if (typeof content === 'string') {
      if (e.type === 'user' && /^<(command-|local-command|system-reminder)/.test(content.trim())) continue
      // Claude's own "background task finished" notice: a short event line, not a message from you.
      if (e.type === 'user' && /^<task-notification>/.test(content.trim())) {
        const tag = (t) => (new RegExp(`<${t}>([\\s\\S]*?)</${t}>`).exec(content) || [])[1]?.trim()
        add({ role: 'event', status: tag('status') || '', text: tag('summary') || 'A background task finished', ts })
        continue
      }
      const said = e.type === 'user' ? unpaste(content) : content
      add((e.type === 'user' && handover(said, ts)) || { role: e.type, text: said, ts })
      continue
    }
    if (!Array.isArray(content)) continue
    // Images you pasted into the agent: kept in its log, served back by imageFrom().
    const images = e.type === 'user' && e.uuid ? content.map((b, i) => (b.type === 'image' ? { uuid: e.uuid, i } : null)).filter(Boolean) : []
    if (images.length) {
      const text = content.filter((b) => b.type === 'text' && b.text?.trim() && !/^<(system-reminder|command-)/.test(b.text.trim())).map((b) => unpaste(b.text)).join('\n\n')
      add({ role: 'user', text, images, ts })
      continue
    }
    for (const b of content) {
      if (b.type === 'text' && b.text?.trim()) {
        if (e.type === 'user' && /^<(system-reminder|command-)/.test(b.text.trim())) continue
        const said = e.type === 'user' ? unpaste(b.text) : b.text
        add((e.type === 'user' && handover(said, ts)) || { role: e.type, text: said, ts })
      } else if (b.type === 'tool_use') {
        const edit = CLAUDE_EDITS.has(b.name) && claudeEdit(b.name, b.input)
        add({ role: 'tool', ...toolLabel(b), ...(edit && { call: b.id, changes: changesOf([edit]) }), ts })
        if (edit) calls.set(b.id, { m: out.at(-1), b })
      } else if (b.type === 'tool_result' && calls.has(b.tool_use_id)) {
        // The edit ran: count what Claude applied, or nothing if it failed or you said no.
        const { m, b: call } = calls.get(b.tool_use_id)
        m.changes = b.is_error ? [] : changesOf([claudeEdit(call.name, call.input, typeof e.toolUseResult === 'object' ? e.toolUseResult : null)])
      }
    }
  }
  return out
}

function parseCodex(lines) { return codexMessages(parseLines(lines)) }
// Codex's async messages (a question asked while it works, or a note to you) are logged only as
// events, not as messages. Shown as what it said; the question's tool call adds nothing to that.
const ASYNC_TOOLS = new Set(['request_user_input_async', 'send_message_to_user_async'])
const asyncText = (it) => (it.questions?.length
  ? it.questions.map((q) => [`**${String(q.title || '').trim()}**`, ...(q.options || []).map((o) => `- ${o}`)].join('\n')).join('\n\n')
  : (it.content || []).map((c) => c.text || '').join('').trim())
// Your answer from Codex's own question editor, as the question and what you said.
function replyText(text) {
  const m = REPLY.exec(text)
  if (!m) return null
  try { return JSON.parse(m[1].trim()).map((r) => `> ${String(r.question || '').trim()}\n\n${String(r.answer || '').trim()}`).join('\n\n') } catch { return null }
}
// Bridge AI's own chat (chatagent.js) logs which model gave each answer: by, the label under it
// ({ name, local }; a log from before has only the model's id); instead, when Auto went past a model
// first, which and why ({ name, kind: 'limit'|'overload'|'offline'|'error', resets }); short, when
// Auto gave a short, plain question to the flow's model for short work; failed, Bridge AI's own words
// for an answer that couldn't be had (no model, every one failing).
const LOCAL_ID = /^(ollama|lmstudio|bridge):/
const clip = (v, n = 80) => String(v ?? '').slice(0, n)
function answeredBy(p) {
  if (p.bridge_error) return { failed: true }
  const id = typeof p.model === 'string' ? p.model : ''
  const by = p.by?.name ? { name: clip(p.by.name), local: !!p.by.local } : id ? { name: clip(nameOfId(id)), local: LOCAL_ID.test(id) } : null
  if (!by) return null
  const i = p.instead
  const instead = i?.name && ['limit', 'overload', 'offline', 'error'].includes(i.kind) ? { name: clip(i.name), kind: i.kind, resets: i.resets ? clip(i.resets, 60) : null } : null
  return { by, ...(p.auto && { auto: true }), ...(instead && { instead }), ...(p.auto && p.short && !instead && { short: true }), ...(p.tight && { tight: { smaller: p.tight.smaller ? clip(p.tight.smaller) : null } }) }
}
// What Codex puts in the conversation as your words but you didn't say: its context (the folder,
// your AGENTS.md, a side conversation's start), each a block of its own between its tags
// (codex-rs/context-fragments), or AGENTS.md's heading.
const CODEX_CONTEXT = /^(?:<environment_context>|<user_instructions>|<([a-z][a-z0-9_]*)>[\s\S]*<\/\1>$|# AGENTS\.md instructions for )/
// An error that ended a Codex turn, { text, info }, or null: in its task_complete, the only place it
// keeps one (error: ErrorEvent, codex-rs/protocol/src/protocol.rs; policy.rs keeps no error events),
// or an error event of its own. info: its codex_error_info, one word ("usage_limit_exceeded").
function codexError(e) {
  if (e.type !== 'event_msg') return null
  const p = e.payload || {}
  const x = p.type === 'error' ? p : p.type === 'task_complete' || p.type === 'turn_complete' ? p.error : null
  const text = String((x && typeof x === 'object' ? x.message : x) || '').trim()
  if (!text) return null
  const i = x.codex_error_info
  return { text, info: typeof i === 'string' ? i : i && typeof i === 'object' ? Object.keys(i)[0] || '' : '' }
}
function codexMessages(entries) {
  const out = []
  const calls = new Map() // apply_patch call id -> its message
  // Steps by their call's id, and those read from its code (code mode) that no logged step is yet:
  // each takes its place when it's logged, as the id it has is its own.
  const direct = new Map()
  let guessed = []
  for (const e of entries) {
    const p = e.payload || {}
    // Rolled back (thread/rollback): its last turns taken off, your message and what followed it.
    if (e.type === 'event_msg' && p.type === 'thread_rolled_back' && p.num_turns > 0) {
      let n = Number(p.num_turns)
      let i = out.length
      while (n > 0 && i > 0) if (out[--i].role === 'user') n--
      if (!n) out.length = i
      continue
    }
    const err = codexError(e)
    if (err) {
      const text = err.text.split('\n')[0].slice(0, 300)
      if (!(out.at(-1)?.error && out.at(-1).text === text)) out.push({ role: 'event', status: 'failed', error: true, text, ts: e.timestamp })
      continue
    }
    if (e.type === 'response_item' && p.type === 'message' && (p.role === 'user' || p.role === 'assistant')) {
      let text = (p.content || []).map((c) => c.text || '').join('').trim()
      if (p.role === 'user') text = replyText(text) || text
      if (!text || (p.role === 'user' && CODEX_CONTEXT.test(text))) continue
      out.push((p.role === 'user' && handover(text, e.timestamp)) || { role: p.role, text, ts: e.timestamp, ...(p.role === 'assistant' && answeredBy(p)) })
    } else if (e.type === 'event_msg' && p.type === 'item_completed' && p.item?.type === 'AgentMessage' && p.item.delivery === 'async') {
      const text = asyncText(p.item)
      if (text) out.push({ role: 'assistant', text, ts: e.timestamp, ...(p.item.questions?.length && { asked: true }) })
    } else if (e.type === 'event_msg' && p.type === 'item_completed') {
      const step = itemStep(p.item)
      if (!step) continue
      const g = guessed.filter((x) => sameStep(x.m.tool, step))
      const from = direct.get(step.id) || (step.cmd ? g.find((x) => x.cmd === step.cmd) || g.find((x) => x.cmd == null) : g[0])?.m
      const m = from || { role: 'tool', tool: step.tool, hint: '', ts: e.timestamp }
      if (from) guessed = guessed.filter((x) => x.m !== from); else out.push(m)
      if (step.hint) m.hint = step.hint
      if (step.changes) { m.call = step.id; m.changes = step.failed ? [] : changesOf(codexChanges(step.changes)) }
    } else if (e.type === 'response_item' && (p.type === 'function_call' || p.type === 'custom_tool_call') && ASYNC_TOOLS.has(p.name)) {
      continue
    } else if (e.type === 'response_item' && p.type === 'function_call' && p.name === 'wait' && /"cell_id"/.test(p.arguments || '')) {
      continue // (for one of its own calls still running)
    } else if (e.type === 'response_item' && isCode(p)) {
      const steps = codeCalls(p.input)
      let n = 0
      for (const { tool, input } of steps) {
        const found = codexPatch({ type: p.type, input: patchOf({ tool, input }) })
        const patch = found?.length ? found : null
        const plan = stepPlan(tool, input)
        const m = { role: 'tool', tool, hint: patch ? patch.map((f) => f.path).join(', ').slice(0, 140) : hintOf(tool, input), ...(patch && { call: `${p.call_id}~${n++}`, changes: changesOf(patch) }), ...(plan && { plan }), ts: e.timestamp }
        out.push(m)
        if (patch) calls.set(p.call_id, [...(calls.get(p.call_id) || []), m])
        if (!plan) guessed.push({ m, cmd: typeof input?.cmd === 'string' ? input.cmd : null })
      }
      if (!steps.length) { const m = { role: 'tool', tool: 'exec', hint: '', ts: e.timestamp }; out.push(m) }
    } else if (e.type === 'response_item' && (p.type === 'function_call' || p.type === 'custom_tool_call')) {
      const patch = codexPatch(p)
      let hint = patch ? patch.map((f) => f.path).join(', ') : typeof p.input === 'string' ? p.input.split('\n')[0] : ''
      if (!patch && p.type === 'function_call') { try { const a = JSON.parse(p.arguments); hint = Array.isArray(a.command) ? a.command.join(' ') : a.command || a.cmd || '' } catch { /* keep empty */ } }
      let plan = null
      if (p.name === 'update_plan') { try { plan = stepPlan(p.name, JSON.parse(p.arguments || '{}')) } catch { /* not JSON */ } }
      out.push({ role: 'tool', tool: p.name, hint: String(hint).slice(0, 140), ...(patch?.length && { call: p.call_id, changes: changesOf(patch) }), ...(plan && { plan }), ts: e.timestamp })
      if (p.call_id) direct.set(p.call_id, out.at(-1))
      if (patch?.length) calls.set(p.call_id, [out.at(-1)])
    } else if (e.type === 'response_item' && (p.type === 'function_call_output' || p.type === 'custom_tool_call_output') && calls.has(p.call_id) && codexFailed(p.output)) {
      for (const m of calls.get(p.call_id)) if (!m.call?.startsWith('exec-')) m.changes = [] // the patch didn't apply
    }
  }
  return out
}

// The usage limit it's stopped at, if it is, from its log: Claude Code's "You've hit your weekly
// limit · resets Oct 29 at 5am (America/Los_Angeles)", and whether it carries on by itself at the
// reset ("Usage limit reached · continuing automatically at 3:10am", which it does for the 5-hour
// limit, not for one more than a day away). Over once it has replied since, or been asked again (a
// message from you, a background task's notice), which it answers or meets the limit again.
// { text, window, resets, auto, at }, or null.
const textOfEntry = (e) => { const c = e.message?.content; return typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => b.text || '').join('') : '' }
const askedAgain = (e) => {
  if (e.type !== 'user' || e.isMeta || e.isSidechain) return false
  const c = e.message?.content
  const text = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b.type === 'text').map((b) => b.text || '').join('') : ''
  if (/^\s*<(command-|local-command|system-reminder)/.test(text)) return false // /usage, /model: not a turn
  return !!text.trim() || (Array.isArray(c) && c.some((b) => b.type === 'image'))
}
// Whether a reply that isn't marked as an error is one all the same: a short line that starts by
// saying so ("You've hit your weekly limit", "API Error: …"), never one that only mentions a limit or
// a refused connection, as an answer about a server does.
const SAYS_ERROR = /^\W*(?:(?:api|network|connection|request|stream|fatal)?\s*error\b\s*[:(·-]|\w*Error:|fetch failed\b|(?:you['’]ve|you have)\s+(?:hit|reached|exceeded|run out of)\b|(?:\w+[ -]){0,3}(?:usage|spend|rate|quota|session|weekly|daily|monthly|5-hour) limit (?:has been )?(?:reached|exceeded|hit)\s*(?:[.·|:]|$)|(?:quota exceeded|insufficient_quota|out of credits|credit balance is too low|too many requests)\b)/i
const errorIn = (text) => (text.length < 300 && !/\n\s*\n/.test(text.trim()) && SAYS_ERROR.test(text) ? detectLimitOrOffline(text) : null)
function claudeLimit(kept, entries) {
  for (let i = kept.length - 1; i >= 0; i--) {
    const e = kept[i]
    if (askedAgain(e)) return null
    if (e.type !== 'assistant') continue
    const full = textOfEntry(e)
    const hit = e.error || e.isApiErrorMessage || e.message?.model === '<synthetic>' ? detectLimitOrOffline(full) : errorIn(full)
    if (e.error !== 'rate_limit' && !hit) { if (!e.isApiErrorMessage) return null; continue }
    const text = full.split('\n')[0].trim()
    const m = /hit your (.+?) limit\s*[·•-]\s*resets (.+?)(?:\s*\(([^)]+)\))?\s*$/i.exec(text)
    // Its latest word on carrying on: set for a time, done ("Usage limit reset · continuing
    // automatically"), or called off.
    let auto = null
    for (const x of entries) {
      if (x.type !== 'system' || (e.timestamp && x.timestamp && x.timestamp < e.timestamp)) continue
      const t = String(x.content || '')
      const a = /continuing automatically at ([^·]+?)\s*(?:·|$)/i.exec(t)
      if (a) auto = a[1].trim()
      else if (/continuing automatically|Automatic continue|will not resume|did not resume/i.test(t)) auto = null
    }
    return { text: text.slice(0, 200), kind: hit?.kind || 'limit', window: m?.[1]?.toLowerCase() || hit?.window || null, resets: m?.[2] || hit?.resets || null, auto, at: e.timestamp || null }
  }
  return null
}
// Whether its sign-in ended, by its own error and nothing else, and when it last had an answer:
// { ended: { at, text } | null, ok }, ms. Claude Code writes one as an API error of its own that says
// to sign in ("Please run /login · API Error: 401 …"), Codex as an error event. A reply that says
// "/login", an answer about signing in or a file with those words in it, is neither. Nor is any other
// refusal ('authentication_failed' covers a gateway's and a network's too: "API Error: 403 Request not
// allowed"), which signing in doesn't mend: that shows as it was said. Asked again since: it's trying,
// so not ended till it says so again.
const SIGN_IN = /\bplease run \/login\b|\brun \/login\b|\bnot logged in\b|\blogin expired\b|\boauth token (?:has )?(?:expired|been revoked|revoked)\b/i
const CODEX_SIGN_IN = /\bsign in again\b|\blog ?in again\b|\bnot (?:logged|signed) in\b|refresh token (?:was already used|has expired|was revoked|was invalidated)|token_(?:invalidated|expired|revoked)/i
const OWN_KEY = /external api key|ANTHROPIC_API_KEY|organization/i // a key or a rule of yours, which signing in doesn't mend
// (Turned away, though signed in, whatever it says to do: only a sign-in it says is over is one.)
const REFUSED = /\b403\b|request not allowed|\bgateway\b|\bproxy\b/i
const OVER = /\b(?:expired|revoked)\b/i
const ms = (e) => Date.parse(e.timestamp || '') || 0
function claudeSignIn(kept) {
  let asked = false
  for (let i = kept.length - 1; i >= 0; i--) {
    const e = kept[i]
    if (askedAgain(e)) { asked = true; continue }
    // (/login typed in its own terminal, and it worked.)
    if (e.type === 'user' && !e.isSidechain && /^\s*<local-command-stdout>\s*Login successful/i.test(textOfEntry(e))) return { ended: null, ok: ms(e) }
    if (e.type !== 'assistant' || e.isSidechain) continue
    if (!(e.isApiErrorMessage || e.message?.model === '<synthetic>')) return { ended: null, ok: ms(e) }
    if (asked) continue
    const text = textOfEntry(e).trim().split('\n')[0].slice(0, 300)
    if (SIGN_IN.test(text) && !OWN_KEY.test(text) && (!REFUSED.test(text) || OVER.test(text))) return { ended: { at: ms(e), text }, ok: okBefore(kept, i) }
    asked = true // another error of its own: only when it last answered is left to find
  }
  return { ended: null, ok: 0 }
}
const okBefore = (kept, i) => { for (let j = i - 1; j >= 0; j--) { const e = kept[j]; if (e.type === 'assistant' && !e.isSidechain && !e.isApiErrorMessage && e.message?.model !== '<synthetic>') return ms(e) } return 0 }
function codexSignIn(entries) {
  let ended = null, over = false
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i], p = e.payload || {}
    const said = (e.type === 'event_msg' && p.type === 'agent_message') || (e.type === 'response_item' && p.type === 'message' && p.role === 'assistant' && !p.bridge_error)
    if (said) return { ended, ok: ms(e) }
    if (over || ended || e.type !== 'event_msg') continue
    if (p.type === 'user_message') over = true
    else if (codexError(e)) {
      const { text: full, info } = codexError(e)
      const text = full.split('\n')[0].trim().slice(0, 300)
      if (CODEX_SIGN_IN.test(text) || (info === 'unauthorized' && !/\bapi key\b/i.test(text) && !REFUSED.test(text))) ended = { at: ms(e), text }; else over = true
    }
  }
  return { ended, ok: 0 }
}
// (For a test: from a log's entries.)
export const signInOf = (kind, entries) => (kind === 'codex' ? codexSignIn(entries) : claudeSignIn(entries))
// Codex's: a turn that ended saying so ("You’ve hit your usage limit… or try again at 3:05 PM."), or an
// offline/spend-limit error, with nothing from it since, nor asked again.
const LIMIT_INFO = /(?:usage|rate|spend)_limit_exceeded$/
function codexLimit(entries) {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]
    const p = e.payload || {}
    if (e.type === 'response_item' && p.type === 'message' && p.role === 'assistant') {
      const msg = (p.content || []).map((c) => c.text || '').join('').trim()
      const hit = p.bridge_error ? detectLimitOrOffline(msg) : errorIn(msg)
      if (hit) return { text: msg.split('\n')[0].trim().slice(0, 200), kind: hit.kind, window: hit.window || null, resets: hit.resets || null, auto: null, at: e.timestamp || null }
      return null
    }
    if (e.type === 'event_msg' && (p.type === 'agent_message' || p.type === 'user_message')) return null
    if (e.type === 'response_item' && p.type === 'message' && p.role === 'user') {
      const said = (p.content || []).map((c) => c.text || '').join('').trim()
      if (said && !CODEX_CONTEXT.test(said)) return null
    }
    const err = codexError(e)
    if (err) {
      const hit = detectLimitOrOffline(err.text) || (LIMIT_INFO.test(err.info) ? { kind: 'limit' } : null)
      if (hit) {
        const text = err.text.split('\n')[0].trim()
        return { text: text.slice(0, 200), kind: hit.kind, window: hit.window || null, resets: /try again (?:at|in) (.+?)\.?$/i.exec(text)?.[1] || hit.resets || null, auto: null, at: e.timestamp || null }
      }
    }
  }
  return null
}
// Other logged CLIs (Antigravity CLI, Gemini CLI, Copilot CLI, Cursor Agent, Qwen Code): a short
// last assistant reply reporting a usage/spend limit or offline failure.
function otherLimit(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.role === 'user') return null
    if (m.role !== 'assistant') continue
    const text = String(m.text || '').trim()
    if (!text || text.length >= 500) return null
    const hit = errorIn(text)
    if (!hit) return null
    return { text: text.split('\n')[0].trim().slice(0, 200), kind: hit.kind, window: hit.window || null, resets: hit.resets || null, auto: null, at: m.ts || null }
  }
  return null
}

// Everything in the last 3 MB: no cap on the count, so nothing falls between this and the older pages.
// tail: only the latest part of a Claude Code conversation, about that many messages, for a page
// that asks for the rest as it's scrolled to (Chat on a phone's slow link: a long one came whole the
// first time); from: the first message that was sent before, so what's sent next starts there too.
// (Kept while its log stays as it is: kept(), above. Each caller has its own copy of the messages.)
// When none can be shown, why (why): 'no-session', no conversation found for it yet; 'not-found', its
// log isn't where its conversation's id says; 'unreadable', its log is there but nothing in it can be
// read (problem: what went wrong), a version that writes it some other way. Chat says so, and shows
// what its terminal showed instead (index.js chatOf).
const transcripts = kept(8)
const own = (t) => ({ ...t, messages: t.messages.map((m) => ({ ...m })) })
export function transcript({ kind, sessionId, cwd }, limit = 2000, { tail = 0, from = null } = {}) {
  if (!sessionId) return { supported: false, messages: [], why: 'no-session' }
  const file = locate(kind, sessionId, cwd)
  if (!file) return { supported: false, messages: [], why: 'not-found' }
  const make = () => transcriptOf(kind, sessionId, file, limit, tail, from)
  try { return own(transcripts(file, sessionId, OTHER[kind] ? `${kind}|${limit}` : `${kind}|${limit}|${tail}|${from}`, make)) } catch (e) {
    return { supported: false, messages: [], why: 'unreadable', problem: String(e?.message || e).slice(0, 200) }
  }
}
// A log that has grown past its first few entries and still holds no message to show: written in a
// way this version can't read.
export const UNREAD_AFTER = 10
function transcriptOf(kind, sessionId, file, limit, tail, from) {
  if (OTHER[kind]) {
    const messages = withHandover(OTHER[kind].read(file)).slice(-limit)
    return { supported: true, messages, more: null, limit: otherLimit(messages), ...(!messages.length && linesIn(file) >= UNREAD_AFTER && { why: 'unreadable' }) }
  }
  const cut = tail > 0 && kind === 'claude'
  // (at: each entry's place in the file. A Codex log packed away is read whole, unpacked; one that
  // goes on from another, with what it keeps of that one first, when this one is read from its start.)
  if (kind !== 'claude') {
    let { entries, start } = file.endsWith('.zst') ? { entries: parseLines(unpacked(file).toString('utf8').split('\n')), start: 0 } : tailEntries(file, TAIL_BYTES)
    if (kind === 'codex' && start === 0 && entries[0]?.payload?.history_base) entries = [entries[0], ...codexBefore(entries[0]), ...entries.slice(1)]
    const messages = codexMessages(entries)
    return { supported: true, messages: messages.slice(-limit), more: start > 0 ? { before: start } : null, limit: kind === 'codex' || kind === 'chat' ? codexLimit(entries) : null, ...(kind === 'codex' ? { signIn: codexSignIn(entries) } : {}), ...(!messages.length && entries.length >= UNREAD_AFTER && { why: 'unreadable' }) }
  }
  const { entries, start, at } = tailEntries(file, TAIL_BYTES)
  const { kept, frontier } = activeBranch(entries, leafOf(sessionId, entries))
  const messages = claudeMessages(kept)
  // More before this: the file goes back further, and the conversation does too.
  const t = { supported: true, messages: messages.slice(-limit), more: start > 0 && frontier ? { before: start, after: frontier.join(',') } : null, limit: claudeLimit(kept, entries), signIn: claudeSignIn(kept), ...(!messages.length && entries.length >= UNREAD_AFTER && { why: 'unreadable' }) }
  return cut ? cutAt(t, kept, at, tail, from) : t
}
// How many lines a log has, counted in its last MB.
export function linesIn(file) {
  const { size } = fs.statSync(file)
  const buf = Buffer.alloc(Math.min(size, 1024 * 1024))
  const fd = fs.openSync(file, 'r')
  try { fs.readSync(fd, buf, 0, buf.length, size - buf.length) } finally { fs.closeSync(fd) }
  let n = 0
  for (let i = buf.indexOf(10); i >= 0; i = buf.indexOf(10, i + 1)) n++
  return n
}
// The messages from the start of an entry on: `from` while it's still among them, else the entry
// that leaves `tail` or a few more. more says where the rest is in the file, as it does for what's
// before the part read (earlier() reads from there back), and from which message it starts.
function cutAt(t, kept, at, tail, from) {
  const m = t.messages
  let i = from ? m.findIndex((x) => x.id === from) : -1
  if (i < 0) i = m.length - tail
  // (Back to its entry's first message, so what's before is whole entries.)
  while (i > 0 && !/:0$/.test(m[i].id || '')) i--
  if (i <= 0) return t
  const uuid = m[i].id.slice(0, m[i].id.lastIndexOf(':'))
  const e = kept.find((x) => x.uuid === uuid)
  const back = e ? backTo(e) : []
  if (!e || !at.has(e) || !back.length) return t
  return { ...t, messages: m.slice(i), more: { before: at.get(e), after: back.join(',') }, from: m[i].id }
}

// Older messages, before what Chat has (`before`: a place in the file; `after`: for Claude, the
// entry the conversation continues back from). Reads backwards a few MB at a time until it has
// about `want` messages, or 64 MB, or the start. Agent logs can run to hundreds of MB, mostly tool
// output and pictures, so the whole file is never read at once.
const CHUNK = 4 * 1024 * 1024
export function earlier({ kind, sessionId, cwd }, before, after, want = 60) {
  const file = sessionId && !OTHER[kind] && locate(kind, sessionId, cwd)
  if (!file) return { messages: [], more: null }
  const fd = fs.openSync(file, 'r')
  try {
    let end = Math.min(Number(before) || 0, fs.fstatSync(fd).size)
    let carry = Buffer.alloc(0) // the start of a line whose rest is in the chunk read before
    let lineStart = end
    let frontier = kind === 'claude' && after ? String(after).split(',').filter(Boolean) : null
    let pos = end // the walk's place in the file: the next entry is before it
    const at = new Map() // uuid -> [{ off, e }]
    const kept = [] // { off, e }
    let read = 0
    while (end > 0 && read < 64 * 1024 * 1024) {
      const start = Math.max(0, end - CHUNK)
      const chunk = Buffer.alloc(end - start)
      fs.readSync(fd, chunk, 0, chunk.length, start)
      read += chunk.length
      let data = Buffer.concat([chunk, carry])
      let base = start
      if (start > 0) { const nl = data.indexOf(10); carry = data.subarray(0, nl < 0 ? data.length : nl); data = nl < 0 ? Buffer.alloc(0) : data.subarray(nl + 1); base = nl < 0 ? end : start + nl + 1 } else carry = Buffer.alloc(0)
      lineStart = base
      end = start
      // Each line with where it starts in the file.
      let off = base
      for (const line of data.toString('utf8').split('\n')) {
        const here = off
        off += Buffer.byteLength(line) + 1
        if (!line) continue
        let e
        try { e = JSON.parse(line) } catch { continue }
        if (kind !== 'claude') { kept.push({ off: here, e }); continue }
        if (!e.uuid || e.isSidechain) continue
        if (!at.has(e.uuid)) at.set(e.uuid, [])
        at.get(e.uuid).push({ off: here, e })
      }
      if (kind === 'claude') {
        while (frontier) {
          const prev = frontier.flatMap((u) => at.get(u) || []).filter((x) => x.off < pos).sort((x, y) => y.off - x.off)[0]
          if (!prev) break
          kept.push(prev)
          pos = prev.off
          const ids = backTo(prev.e)
          frontier = ids.length ? ids : null
        }
        if (!frontier) break
      }
      const n = list().filter((m) => m.role === 'user' || m.role === 'assistant').length
      if (n >= want) break
    }
    function list() {
      const seen = new Set()
      const es = [...kept].sort((x, y) => x.off - y.off).map((x) => x.e).filter((e) => !e.uuid || (!seen.has(e.uuid) && seen.add(e.uuid)))
      return kind === 'claude' ? claudeMessages(es) : codexMessages(es)
    }
    const more = lineStart > 0 && (kind !== 'claude' || frontier) ? { before: lineStart, ...(frontier ? { after: frontier.join(',') } : {}) } : null
    return { messages: list(), more }
  } finally { fs.closeSync(fd) }
}

// The entries that mention any of `ids`, from the end of the file back a few MB at a time; a chunk
// that mentions none is skipped unparsed. done() is asked between chunks, so every match in a
// chunk is seen (a call's result comes after the call, further down the same chunk).
function scanBack(file, ids, each, done) {
  const needles = ids.map((id) => Buffer.from(`"${id}"`))
  const fd = fs.openSync(file, 'r')
  try {
    let end = fs.fstatSync(fd).size
    let carry = Buffer.alloc(0)
    while (end > 0 && !done()) {
      const start = Math.max(0, end - CHUNK)
      const chunk = Buffer.alloc(end - start)
      fs.readSync(fd, chunk, 0, chunk.length, start)
      let data = Buffer.concat([chunk, carry])
      if (start > 0) { const nl = data.indexOf(10); carry = data.subarray(0, nl < 0 ? data.length : nl); data = nl < 0 ? Buffer.alloc(0) : data.subarray(nl + 1) } else carry = Buffer.alloc(0)
      end = start
      if (!needles.some((n) => data.indexOf(n) >= 0)) continue
      for (const line of data.toString('utf8').split('\n')) {
        if (!ids.some((id) => line.includes(`"${id}"`))) continue
        let e
        try { e = JSON.parse(line) } catch { continue }
        each(e)
      }
    }
  } finally { fs.closeSync(fd) }
}

// What one reply changed, for Chat: the diffs of its edit calls (ids from the tool messages),
// merged per file in the order they were made. Stops once it has passed every call, so a recent
// reply is quick in a log of hundreds of MB.
const MAX_DIFF_LINES = 1500
export function replyDiffs({ kind, sessionId, cwd }, ids) {
  const want = [...new Set(ids)].filter((id) => /^[\w-]{4,100}(?:~\d{1,3})?$/.test(id)).slice(0, 500)
  if (!sessionId || !want.length) return { files: [] }
  const file = locate(kind, sessionId, cwd)
  if (!file) return { files: [] }
  if (OTHER[kind]) {
    if (!OTHER[kind].diffs) return { files: [] }
    const files = new Map()
    for (const ed of OTHER[kind].diffs(file, want)) {
      if (!ed?.path) continue
      const f = files.get(ed.path) || files.set(ed.path, { path: ed.path, add: 0, del: 0, lines: [], cut: 0 }).get(ed.path)
      f.add += ed.add
      f.del += ed.del
      const room = Math.max(0, MAX_DIFF_LINES - f.lines.length)
      f.lines.push(...ed.lines.slice(0, room))
      f.cut += Math.max(0, ed.lines.length - room)
    }
    return { files: [...files.values()] }
  }
  const call = new Map() // id -> the call (Claude) or its patch (Codex)
  const failed = new Set()
  const result = new Map() // Claude: id -> toolUseResult
  // (Codex's code mode: a call's patches one by one, "<call id>~<which>".)
  const logged = new Set(want.map((id) => id.split('~')[0]))
  scanBack(file, [...logged], (e) => {
    if (kind === 'claude') {
      // Only the conversation's own entries: newer Claude versions also log each API request
      // (api-request-blob), with copies of the calls and results.
      if (e.type !== 'assistant' && e.type !== 'user') return
      for (const b of Array.isArray(e.message?.content) ? e.message.content : []) {
        if (b.type === 'tool_use' && want.includes(b.id)) call.set(b.id, CLAUDE_EDITS.has(b.name) ? { name: b.name, input: b.input } : null)
        else if (b.type === 'tool_result' && want.includes(b.tool_use_id)) { if (b.is_error) failed.add(b.tool_use_id); else if (typeof e.toolUseResult === 'object') result.set(b.tool_use_id, e.toolUseResult) }
      }
    } else {
      const p = e.payload || {}
      if (p.type === 'item_completed' && p.item?.type === 'FileChange' && logged.has(p.item.id)) {
        call.set(p.item.id, codexChanges(p.item.changes))
        if (itemStep(p.item)?.failed) failed.add(p.item.id)
      } else if (logged.has(p.call_id) && (p.type === 'function_call' || p.type === 'custom_tool_call')) {
        if (isCode(p)) codexPatches(p).forEach((x, i) => call.set(`${p.call_id}~${i}`, x))
        else if (!call.has(p.call_id)) call.set(p.call_id, codexPatch(p) || [])
      } else if (logged.has(p.call_id) && /_output$/.test(p.type || '') && codexFailed(p.output)) for (const id of want) if (id.split('~')[0] === p.call_id) failed.add(id)
    }
  }, () => want.every((id) => call.has(id)))
  const files = new Map()
  for (const id of want) {
    const c = call.get(id)
    if (!c || failed.has(id)) continue
    for (const ed of kind === 'claude' ? [claudeEdit(c.name, c.input, result.get(id))] : c) {
      if (!ed.path) continue
      const f = files.get(ed.path) || files.set(ed.path, { path: ed.path, add: 0, del: 0, lines: [], cut: 0 }).get(ed.path)
      f.add += ed.add
      f.del += ed.del
      const room = Math.max(0, MAX_DIFF_LINES - f.lines.length)
      f.lines.push(...ed.lines.slice(0, room))
      f.cut += Math.max(0, ed.lines.length - room)
    }
  }
  return { files: [...files.values()] }
}

// After Undo this reply, Claude has gone back to just before your message (by its entry id), but
// it writes nothing to its log until you send the next one. So remember where it went back to,
// and until the log moves on, the conversation ends there. In memory only: after a restart Claude
// itself resumes from its newest entry again.
const undone = new Map() // sessionId -> { leaf: the entry it went back to ('' for none), newest: the newest entry then }
export function markUndone({ kind, sessionId, cwd }, uuid) {
  const file = kind === 'claude' && sessionId && /^[\w-]{8,64}$/.test(uuid) && locate(kind, sessionId, cwd)
  if (!file) return
  const tail = parseLines(readTail(file).lines)
  const newest = tail.findLast((e) => e.uuid && !e.isSidechain)?.uuid
  let msg = tail.find((e) => e.uuid === uuid)
  if (!msg) scanBack(file, [uuid], (e) => { if (e.uuid === uuid) msg = e }, () => !!msg)
  if (msg && newest) undone.set(sessionId, { leaf: msg.parentUuid || msg.logicalParentUuid || '', newest })
}
function leafOf(sessionId, entries) {
  const u = undone.get(sessionId)
  if (!u) return undefined
  if (entries.findLast((e) => e.uuid && !e.isSidechain)?.uuid === u.newest) return u.leaf
  undone.delete(sessionId) // the log has moved on and says where the conversation is
  return undefined
}

// The model an agent is on, from the end of its transcript: the model of its latest reply
// (reply), its latest /model and what Claude Code said to it (set: { arg, said, ok, model, at }),
// and the latest one that worked (switched).
// Codex logs the model of each turn (turn_context), with its reasoning level (effort), and each
// change /model makes, typed in its terminal or sent from here (thread_settings_applied: model,
// reasoning_effort, service_tier; codex-rs/protocol/src/protocol.rs, 0.178): switched.
// How hard it thinks (effort: { level, at, said?, ok? }): Claude Code's /effort and what it said
// ("Set effort level to high (saved as your default for new sessions)"), or a level named in what
// /model said; a /model or /effort whose words name none (its own picker's) leaves it unsure
// (effortUnsure: { at }), as Bridge AI can't tell from its log what was picked there. Codex's, from
// the same entries as its model. Reads a small tail only.
// (Kept while its log stays as it is: kept(), above.)
const models = kept(200)
export function modelOf({ kind, sessionId, cwd }) {
  if (!sessionId || (kind !== 'claude' && kind !== 'codex' && kind !== 'chat' && kind !== 'agy' && kind !== 'grok')) return null
  const file = locate(kind, sessionId, cwd)
  if (!file) return null
  const m = models(file, null, kind, () => modelIn(kind, file))
  return { reply: m.reply && { ...m.reply }, set: m.set && { ...m.set }, switched: m.switched && { ...m.switched }, effort: m.effort && { ...m.effort }, effortUnsure: m.effortUnsure && { ...m.effortUnsure } }
}
function modelIn(kind, file) {
  const entries = parseLines(tailLines(file, 512 * 1024).filter((l) => l.includes('model') || l.includes('local-command') || l.includes('/effort')))
  let reply = null
  let set = null
  let switched = null
  let cmd = null
  let effort = null
  let effortUnsure = null
  let effortCmd = null
  for (const e of entries) {
    if (kind === 'agy') {
      if (e.type === 'PLANNER_RESPONSE' && e.model) reply = { model: String(e.model), at: e.created_at || null }
      continue
    }
    // (Grok Build's goes with each message of yours: the one that answers it.)
    if (kind === 'grok') {
      const u = (e.params || e).update
      if (u?.sessionUpdate === 'user_message_chunk' && u._meta?.modelId) reply = { model: String(u._meta.modelId), at: Number(e.timestamp) > 0 ? new Date(Number(e.timestamp) * 1000).toISOString() : null }
      continue
    }
    if (kind !== 'claude') {
      const at = e.timestamp || null
      if (e.type === 'turn_context' && e.payload?.model) {
        reply = { model: String(e.payload.model), at }
        if (typeof e.payload.effort === 'string') effort = { level: e.payload.effort, at }
      } else if (e.type === 'event_msg' && e.payload?.type === 'thread_settings_applied' && e.payload.thread_settings?.model) {
        const ts = e.payload.thread_settings
        switched = { model: String(ts.model), at, ...(typeof ts.service_tier === 'string' || ts.service_tier === null ? { speed: ts.service_tier } : {}) }
        if (typeof ts.reasoning_effort === 'string') effort = { level: ts.reasoning_effort, at }
      }
      continue
    }
    if (e.type === 'assistant' && !e.isSidechain && e.message?.model && e.message.model !== '<synthetic>') reply = { model: e.message.model, at: e.timestamp || null }
    const at = e.timestamp || null
    const t = !e.isSidechain && EFFORT_CMD.test(entryText(e)) ? entryText(e) : null
    if (t) { effortCmd = { arg: (/<command-args>([^<]*)<\/command-args>/.exec(t)?.[1] || '').trim(), at }; cmd = null; continue }
    const step = modelStep(e)
    if (step?.other) { cmd = null; effortCmd = null } else if (step?.arg != null) { cmd = { arg: step.arg, at }; effortCmd = null } else if (step?.said != null && effortCmd) {
      const said = step.said.split('\n')[0].replace(/`/g, '').slice(0, 200)
      const lvl = EFFORT_SAID.exec(said)?.[1]?.toLowerCase() || EFFORT_NOW.exec(said)?.[1]?.toLowerCase()
      if (lvl) effort = { level: lvl, at, said, ok: true }
      else if (/^(effort level: auto|set effort level to auto)/i.test(said)) effort = { level: null, at, said, ok: true }
      else if (!effortCmd.arg) effortUnsure = { at }
      else effort = { ...(effort || { level: null }), at, said, ok: false }
      effortCmd = null
    } else if (step?.said != null && (cmd || SET_MODEL.test(step.said))) {
      // The model id it names, as in "Set model to Opus 5.5 (claude-opus-5-5)", else what was asked for.
      // (Newer ones name it only: "Set model to Sonnet 5.5 and saved as your default…", Claude's id for it claude-sonnet-5-5.)
      const byName = /^set model to (opus|sonnet|haiku|fable) (\d+)(?:\.(\d+))?\b/i.exec(noAnsi(step.said))
      const id = /\((claude-[\w.[\]-]+)\)/.exec(step.said)?.[1] || (byName && !cmd?.arg ? `claude-${byName[1].toLowerCase()}-${byName[2]}${byName[3] ? `-${byName[3]}` : ''}` : null)
      set = { arg: cmd?.arg || null, said: step.said.split('\n')[0].replace(/`/g, '').slice(0, 200), ok: /^set model to\b/i.test(step.said), model: id || cmd?.arg || null, at }
      if (set.ok) switched = set
      // A level it names ("… with high effort"), else, from its own picker (no name typed), unsure.
      const lvl = WITH_EFFORT.exec(step.said)?.[1]?.toLowerCase()
      if (set.ok && lvl) effort = { level: lvl, at, said: set.said, ok: true }
      else if (set.ok && !cmd?.arg) effortUnsure = { at }
      cmd = null
    }
  }
  if (effortUnsure && effort?.at && effort.at >= effortUnsure.at) effortUnsure = null
  return { reply, set, switched, effort, effortUnsure }
}
// Claude Code's /effort, and what it says: "Set effort level to high (…)", "Effort level: auto
// (currently high)" (/effort status); a /model that names a level: "… with high effort".
const EFFORT_CMD = /<command-name>\/effort<\/command-name>/
const EFFORT_SAID = /^set effort level to (low|medium|high|xhigh|max)\b/i
const EFFORT_NOW = /^effort level: (?:auto \(currently )?(low|medium|high|xhigh|max)\b/i
const WITH_EFFORT = /\bwith (low|medium|high|xhigh|max) effort\b/i

// Codex's questions asked while it works (its request_user_input_async tool, Codex 0.160+): it
// logs each as an async agent message with { title, options } and carries on. Its terminal folds
// them into "1 question, ⇧← to answer" and drops them when the turn ends, answered or not, so
// they're read from the log. One is open until you answer it (a reply naming it, from Codex's own
// editor) or send any other message, which is when Codex drops them too. working: its turn is
// still running (null: no turn starts or ends in what was read). The log is read on from where
// the last look stopped.
export const REPLY = /<send_user_message_question_reply>([\s\S]*?)<\/send_user_message_question_reply>/
const askState = new Map() // file -> { size, state }
const ASK_LINE = /"delivery":"async"|"task_started"|"task_complete"|"turn_aborted"|"role":"user"/
export function asksOf({ kind, sessionId, cwd }) {
  if (kind !== 'codex' || !sessionId) return null
  const file = locate(kind, sessionId, cwd)
  if (!file) return null
  let s
  try { s = readOn(askState, file, TAIL_BYTES, () => ({ open: [], working: null }), (state, line) => { if (ASK_LINE.test(line)) askStep(state, JSON.parse(line)) }) } catch { return null }
  return { open: s.open.map((q) => ({ ...q, options: [...q.options] })), working: s.working }
}
// What a log's lines come to, read on from where the last look stopped: from its tail the first time,
// then only what was added (whole lines; a partial one waits). seen: file -> { size, state }.
function readOn(seen, file, bytes, start, step) {
  const { size } = fs.statSync(file)
  let c = seen.get(file)
  if (!c || size < c.size) c = { size: 0, state: start() }
  if (size > c.size) {
    const from = c.size || Math.max(0, size - bytes)
    const fd = fs.openSync(file, 'r')
    const buf = Buffer.alloc(size - from)
    try { fs.readSync(fd, buf, 0, buf.length, from) } finally { fs.closeSync(fd) }
    const end = buf.lastIndexOf(10)
    if (end >= 0) {
      let lines = buf.subarray(0, end).toString('utf8').split('\n')
      if (!c.size && from > 0) lines = lines.slice(1)
      for (const line of lines) { try { step(c.state, line) } catch { /* not JSON */ } }
      c = { size: from + end + 1, state: c.state }
    }
    seen.set(file, c)
  }
  return c.state
}
function askStep(s, e) {
  const p = e.payload || {}
  if (e.type === 'event_msg') {
    if (p.type === 'task_started') s.working = true
    else if (p.type === 'task_complete' || p.type === 'turn_aborted') s.working = false
    const it = p.item
    if (p.type === 'item_completed' && it?.type === 'AgentMessage' && it.delivery === 'async' && Array.isArray(it.questions)) {
      it.questions.forEach((q, index) => {
        const title = String(q?.title || '').trim()
        if (title && !s.open.some((o) => o.id === it.id && o.index === index)) s.open.push({ id: String(it.id || ''), index, title: title.slice(0, 4000), options: (Array.isArray(q.options) ? q.options : []).map(String).filter((o) => o.trim()).slice(0, 32), at: e.timestamp || null })
      })
    }
  } else if (e.type === 'response_item' && p.type === 'message' && p.role === 'user') {
    const text = (p.content || []).map((x) => x.text || '').join('').trim()
    const reply = REPLY.exec(text)
    if (reply) {
      // [{ answer, question, questionItemId }]: the id is ["request_user_input_async", message id, index]
      // (or, from older clients, the message id alone).
      let replies = []
      try { replies = JSON.parse(reply[1].trim()) } catch { /* unreadable: leave them open */ }
      for (const r of Array.isArray(replies) ? replies : []) {
        let qid = r?.questionItemId
        try { qid = JSON.parse(qid) } catch { /* a plain message id */ }
        s.open = s.open.filter((o) => !(Array.isArray(qid) ? o.id === qid[1] && o.index === qid[2] : o.id === qid))
      }
    } else if (text && !text.startsWith('<')) s.open = [] // anything you say (not Codex's own context)
  }
}

// Last thing the agent said, for board tiles, Home and Needs You, the Agent Map, History and
// Routines: its excerpt in plain words (shared/excerpt.js: no Markdown's marks, a table or a code
// block said in a few words). Reads a small tail only. raw: with what it said as it said it, up to
// 4,000 characters (said, and as many from its end: ends), for what reads its words rather than
// shows them (a file it names, a question it ended on); failed: its last turn ended with an error.
// (Kept while its log stays as it is: kept(), above.)
// An agent whose log isn't read or found (Claude Code's and Codex's too, while theirs isn't): its
// Chat made from its terminal says it instead (termchat.js preview, given by index.js).
const previews = kept(200)
let elsewhere = null
export const previewFrom = (fn) => { elsewhere = fn }
export function preview(a, { raw = false } = {}) {
  const { kind, sessionId, cwd } = a
  const own = kind === 'claude' || kind === 'codex' || kind === 'chat'
  const other = () => { if (kind === 'chat' || !elsewhere || !a.paneId) return null; const p = elsewhere(a); if (!p) return null; const { said, ...out } = p; return raw ? { ...out, said } : out }
  if (!sessionId || (!own && !OTHER[kind])) return other()
  const file = locate(kind, sessionId, cwd)
  if (!file) return other()
  const make = () => previewOf(kind, sessionId, file)
  let p
  if (OTHER[kind]) { try { p = previews(file, sessionId, kind, make) } catch { return other() } } else p = previews(file, sessionId, kind, make)
  if (!p) return other()
  const { said, ends, failed, ...out } = p
  return raw ? { ...out, said, ends, failed } : out
}
function previewOf(kind, sessionId, file) {
  let msgs
  if (OTHER[kind]) { try { msgs = withHandover(OTHER[kind].read(file)) } catch { return null } } else {
    let lines
    try { lines = file.endsWith('.zst') ? unpacked(file).toString('utf8').split('\n').slice(-2000) : tailLines(file, 256 * 1024) } catch { return null }
    msgs = kind === 'claude' ? parseClaude(lines, sessionId) : parseCodex(lines)
  }
  // (An error its last turn ended with is what it said last.)
  const last = [...msgs].reverse().find((m) => m.role === 'assistant' || m.role === 'user' || m.error)
  const lastTool = msgs.at(-1)?.role === 'tool' ? msgs.at(-1) : null
  if (!last && !lastTool) return null
  // Its words: Claude Code's "[Request interrupted by user]", logged as yours when a turn is
  // stopped, isn't something anyone said, so the message before it is shown (its role stays).
  const stopped = (m) => m.role === 'user' && /^\[Request interrupted by user[^\]]*\]\s*$/.test(m.text || '')
  const words = last && stopped(last) ? [...msgs].reverse().find((m) => (m.role === 'assistant' || m.role === 'user') && !stopped(m)) || last : last
  return {
    text: words ? excerpt(words.role === 'user' ? withoutTold(words.text) : words.text, 220) : '',
    said: words ? words.text.slice(0, 4000) : '',
    ends: words ? words.text.slice(-4000) : '',
    failed: !!last?.error,
    role: last?.error ? 'assistant' : last?.role || null,
    tool: lastTool ? `${lastTool.tool}${lastTool.hint ? `: ${lastTool.hint}` : ''}` : null,
    ts: msgs.at(-1)?.ts || null,
  }
}

// The start of a conversation, for a handover (handoff.js): its first messages from the top of the
// file (the 3 MB tail Chat reads can miss them in a long one). Reads the first 1 MB only.
export function opening({ kind, sessionId, cwd }) {
  if (OTHER[kind]) { const f = sessionId && locate(kind, sessionId, cwd); try { return f ? withHandover(OTHER[kind].read(f)).slice(0, 40) : [] } catch { return [] } }
  const file = sessionId && (kind === 'claude' || kind === 'codex' || kind === 'chat') && locate(kind, sessionId, cwd)
  if (!file) return []
  let text
  if (file.endsWith('.zst')) { try { text = unpacked(file).subarray(0, 1024 * 1024).toString('utf8') } catch { return [] } } else {
    const fd = fs.openSync(file, 'r')
    try {
      const buf = Buffer.alloc(Math.min(fs.fstatSync(fd).size, 1024 * 1024))
      fs.readSync(fd, buf, 0, buf.length, 0)
      text = buf.toString('utf8')
    } finally { fs.closeSync(fd) }
  }
  const lines = text.split('\n')
  if (lines.length > 1) lines.pop() // likely cut short
  let entries = parseLines(lines.filter(Boolean))
  if (kind === 'codex' && entries[0]?.payload?.history_base) entries = [...codexBefore(entries[0]), ...entries.slice(1)]
  return kind === 'claude' ? claudeMessages(entries.filter((e) => !e.isSidechain)) : codexMessages(entries)
}

// The agent's own to-do list as it last left it: Claude Code's TodoWrite (or its newer TaskCreate
// and TaskUpdate), Codex's update_plan, Antigravity CLI's update_steps. [{ text, status: pending|in_progress|completed }] or null.
export function planOf({ kind, sessionId, cwd }) {
  const file = sessionId && (kind === 'claude' || kind === 'codex' || kind === 'agy') && locate(kind, sessionId, cwd)
  if (!file) return null
  const lines = readTail(file).lines.filter((l) => /TodoWrite|TaskCreate|TaskUpdate|update_plan|update_steps/.test(l))
  let plan = null
  const tasks = new Map() // TaskCreate numbers its tasks in order, from 1
  for (const e of parseLines(lines)) {
    if (kind === 'agy') {
      if (e.type !== 'PLANNER_RESPONSE' || !Array.isArray(e.tool_calls)) continue
      for (const c of e.tool_calls) {
        if (c?.name !== 'update_steps') continue
        let steps = c.args?.steps
        if (typeof steps === 'string') { try { steps = JSON.parse(steps) } catch { steps = null } }
        if (Array.isArray(steps)) plan = steps.map((x) => ({ text: String(x?.title || ''), status: x?.status === 'done' ? 'completed' : String(x?.status || 'pending') }))
      }
      continue
    }
    if (kind === 'codex') {
      const p = e.payload || {}
      if (!isCode(p) && (p.type !== 'function_call' || p.name !== 'update_plan')) continue
      try { const a = isCode(p) ? { plan: codePlan(p.input) } : JSON.parse(p.arguments || '{}'); if (Array.isArray(a.plan)) plan = a.plan.map((x) => ({ text: String(x.step || ''), status: String(x.status || 'pending') })) } catch { /* not JSON */ }
      continue
    }
    if (e.type !== 'assistant' || e.isSidechain || !Array.isArray(e.message?.content)) continue
    for (const b of e.message.content) {
      if (b.type !== 'tool_use') continue
      if (b.name === 'TodoWrite' && Array.isArray(b.input?.todos)) { plan = b.input.todos.map((x) => ({ text: String(x.content || ''), status: String(x.status || 'pending') })); tasks.clear() }
      else if (b.name === 'TaskCreate') tasks.set(String(tasks.size + 1), { text: String(b.input?.subject || b.input?.description || ''), status: 'pending' })
      else if (b.name === 'TaskUpdate' && tasks.has(String(b.input?.taskId))) {
        const t = tasks.get(String(b.input.taskId))
        if (b.input.status === 'deleted') tasks.delete(String(b.input.taskId)); else if (b.input.status) t.status = String(b.input.status)
      }
    }
    if (tasks.size) plan = [...tasks.values()]
  }
  return plan?.filter((x) => x.text) || null
}

// Where a conversation worked, for finding a file it names in Chat (filelinks.js): each full path it
// named anywhere (a Read, Write or Edit's file, a search's folder, what a command printed, its own
// words), and the folders it worked in (each entry's cwd, a shell's cd, Codex's workdir, the folder
// of each file it named), newest first. Read from the end of its log as Chat reads it, and kept
// while the log stays the same (or for a few seconds while it grows).
const USED_BYTES = 8 * 1024 * 1024
const used = new Map() // file -> { size, mtime, at, out }
// A full path in any text: from / or ~/, up to a space, quote, bracket or colon (file.js:12).
const ABS = /(?:^|[\s"'`(<[=,])((?:~\/|\/)[^\s"'`()<>[\]{}|;,:*?$\\]{2,})/g
const CD = /(?:^|[;&|(]|\n)\s*cd\s+("[^"\n]+"|'[^'\n]+'|[^\s;&|)]+)/g
const PATCHED = /^\*\*\* (?:Add|Update|Delete) File: (.+)$|^\*\*\* Move to: (.+)$/gm
const DIR_KEYS = new Set(['cwd', 'workdir', 'working_directory', 'dir_path', 'directory'])
const PATH_KEYS = new Set(['file_path', 'filePath', 'absolute_path', 'notebook_path', 'path', 'file', 'Path', 'ScriptPath'])
const SKIP_KEYS = new Set(['data', 'signature', 'encrypted_content'])
export function usedPaths({ kind, sessionId, cwd }) {
  const none = { named: [], dirs: [] }
  const file = sessionId && locate(kind, sessionId, cwd)
  if (!file) return none
  let st
  try { st = fs.statSync(file) } catch { return none }
  const hit = used.get(file)
  if (hit && ((hit.size === st.size && hit.mtime === st.mtimeMs) || Date.now() - hit.at < 3000)) return hit.out
  let entries = []
  try {
    // Gemini CLI's older logs are one JSON file a session.
    if (file.endsWith('.json')) { if (st.size < 16 * 1024 * 1024) { const j = JSON.parse(fs.readFileSync(file, 'utf8')); entries = Array.isArray(j) ? j : Array.isArray(j.messages) ? j.messages : [j] } } else entries = parseLines(readTail(file, USED_BYTES).lines)
  } catch { return none }
  const named = new Set()
  const dirs = new Set()
  const full = (base, p) => {
    const s = String(p).trim().replace(/^(["'])(.*)\1$/, '$2')
    if (!s || s.length > 1000) return null
    if (s === '~' || s.startsWith('~/')) return path.join(HOME, s.slice(1))
    return path.isAbsolute(s) ? path.normalize(s) : base ? path.resolve(base, s) : null
  }
  const dir = (p) => { if (p) dirs.add(p) }
  const walk = (v, base, key, depth) => {
    if (depth > 14 || v == null) return
    // (Codex's code mode: what its code gives each tool, not the code.)
    if (isCode(v)) { for (const { input } of codeCalls(v.input)) walk(input, base, '', depth + 1); return }
    if (typeof v === 'string') {
      if (!v || v.length > 200000) return
      if (DIR_KEYS.has(key)) return dir(full(base, v))
      if (PATH_KEYS.has(key) && v.length < 1000 && !v.includes('\n')) {
        const p = full(base, v)
        if (p) { named.add(p); dir(path.extname(p) ? path.dirname(p) : p) }
        return
      }
      if (key === 'arguments' && v.startsWith('{')) { try { return walk(JSON.parse(v), base, '', depth + 1) } catch { /* plain text */ } }
      if (key === 'command' || key === 'cmd') for (const m of v.matchAll(CD)) dir(full(base, m[1]))
      if (v.includes('*** ')) for (const m of v.matchAll(PATCHED)) { const p = full(base, m[1] || m[2]); if (p) { named.add(p); dir(path.dirname(p)) } }
      if (v.includes('/')) for (const m of v.matchAll(ABS)) { const p = full(base, m[1].replace(/[.)\]/]+$/, '')); if (p && p !== '/') named.add(p) }
      return
    }
    if (Array.isArray(v)) {
      // Codex's command is a list, ["bash", "-lc", "cd site && npm run build"]: each part read as one.
      for (const x of v) walk(x, base, key, depth + 1)
      return
    }
    if (typeof v !== 'object') return
    // A command run in a folder of its own (Codex's workdir): what it names is from there.
    const here = typeof v.workdir === 'string' ? full(base, v.workdir) || base : base
    for (const [k, x] of Object.entries(v)) if (!SKIP_KEYS.has(k)) walk(x, here, k, depth + 1)
  }
  // Each entry's folder: its own cwd, else the last one said before it (Codex's turn_context), else
  // the agent's.
  let at = cwd || null
  const bases = entries.map((e) => { const c = e?.cwd || e?.payload?.cwd; if (typeof c === 'string' && path.isAbsolute(c)) at = c; return at })
  for (let i = entries.length - 1; i >= 0 && named.size < 20000; i--) {
    if (!entries[i] || typeof entries[i] !== 'object') continue
    walk(entries[i], bases[i], '', 0)
    dir(bases[i])
  }
  const out = { named: [...named], dirs: [...dirs] }
  used.set(file, { size: st.size, mtime: st.mtimeMs, at: Date.now(), out })
  if (used.size > 50) used.delete(used.keys().next().value)
  return out
}

// The calls an agent made since a moment (ms), from its own log: [{ name, input, text }], text all it
// gave the tool, in words; never what a tool answered. From the first thing its agent was told that no
// person typed (othersNews), what it does isn't part of it any more, unless all of it is asked for.
// null when its log can't say (none yet, or one that doesn't say when): the guard on the Chief of
// Staff's playbook, agentmemory.js.
const SINCE_BYTES = 4 * 1024 * 1024
export function callsSince({ kind, sessionId, cwd }, since, { all = false, until = Infinity } = {}) {
  const file = sessionId && locate(kind, sessionId, cwd)
  if (!file) return null
  let entries
  if (file.endsWith('.json')) { const j = JSON.parse(fs.readFileSync(file, 'utf8')); entries = Array.isArray(j) ? j : j.messages || [] } else entries = parseLines(readTail(file, SINCE_BYTES).lines)
  const out = []
  const words = (v, depth = 0) => (typeof v === 'string' ? v : depth > 8 || !v || typeof v !== 'object' ? '' : Object.values(v).map((x) => words(x, depth + 1)).filter(Boolean).join('\n'))
  const plain = (v) => { if (typeof v !== 'string' || !/^\s*["{[]/.test(v)) return v; try { return JSON.parse(v) } catch { return v } }
  const add = (name, given) => { const input = plain(given); out.push({ name: String(name || ''), input, text: words(input) }) }
  const own = new Set() // (its calls' ids: a command one of them left running is the turn's own)
  for (const e of entries) {
    const at = Date.parse(e?.timestamp || e?.created_at || '')
    if (!(at >= since && at < until)) continue
    const c = e.message?.content
    if (!all && othersNews(noticeOf(e), own)) break
    if (e.type === 'assistant' && Array.isArray(c)) for (const b of c) if (b?.type === 'tool_use') { own.add(b.id); add(b.name, b.input) }
    if (e.type === 'assistant' && Array.isArray(e.message?.parts)) for (const p of e.message.parts) if (p?.functionCall) add(p.functionCall.name, p.functionCall.args) // Qwen Code
    if (e.type === 'gemini' && Array.isArray(e.toolCalls)) for (const x of e.toolCalls) add(x?.name, x?.args)
    if (e.type === 'PLANNER_RESPONSE' && Array.isArray(e.tool_calls)) for (const x of e.tool_calls) add(x?.name, Object.fromEntries(Object.entries(x?.args || {}).map(([k, v]) => [k, plain(v)]))) // Antigravity CLI (each value written as JSON)
    if (e.type === 'assistant.message' && Array.isArray(e.data?.toolRequests)) for (const x of e.data.toolRequests) add(x?.name, x?.arguments) // Copilot CLI
    const p = e.payload // Codex, and Bridge AI's own chat
    if (isCode(p)) for (const x of codeCalls(p.input)) add(x.tool, x.input)
    else if (['function_call', 'custom_tool_call', 'local_shell_call'].includes(p?.type)) add(p.name, p.arguments ?? p.input ?? p.action)
  }
  return out
}

// What Claude Code tells its agent that no person typed (a command left running is over, a prompt it was
// asked to schedule is due): a message of its own, or taken in between two steps of a turn (mid). id: the
// call that command was, where it says. null for any other entry.
const firstText = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.find((b) => b?.type === 'text')?.text || '' : '')
function noticeOf(e) {
  const mid = e.type === 'attachment' && e.attachment?.type === 'queued_command'
  if ((!mid && e.type !== 'user') || e.isSidechain) return null
  const text = firstText(mid ? e.attachment.prompt : e.message?.content)
  const from = (mid ? e.attachment.origin : e.origin)?.kind
  const due = e.turnOrigin === 'scheduled' || !!e.scheduledTaskId
  const typed = !due && (!from || from === 'human') && (!mid || (e.attachment.commandMode || 'prompt') === 'prompt') && !/^\s*<task-notification>/.test(text)
  return typed ? null : { mid, id: /<tool-use-id>([^<\s]+)<\/tool-use-id>/.exec(text.split('<summary>')[0])?.[1] || null }
}
// (A command a turn started itself, over while that turn goes on, is that turn's own. One from before
// it isn't, and nor is one that starts a turn by itself.)
const othersNews = (n, own) => !!n && !(n.mid && n.id && own.has(n.id))

// How an agent's turn stands, by its own log, since a moment (ms): { state, others }. state: 'work'
// (something is still to come), 'end' (its reply is done, as the log says: Claude Code's stop_reason,
// Codex's task_complete), 'said' (words last, by a log that doesn't say whether that was all), or null (a
// log that says none of it, nothing in it yet since then, or no log). others: it was told something
// since that no person typed (othersNews). started: when its program was started (ms): what one before
// it left undone, nothing is at work on.
const turnMarks = new Map() // file -> { size, state: [{ at, is, asked, calls, news }] }
const MARKS = 5000
const DONE = new Set(['end_turn', 'stop_sequence', 'refusal'])
export function turnIn({ kind, sessionId, cwd }, since, { started = 0 } = {}) {
  const none = { state: null, others: false }
  const file = (kind === 'claude' || kind === 'codex') && sessionId && locate(kind, sessionId, cwd)
  if (!file) return none
  const marks = marksOf(kind, file)
  const last = marks.at(-1)
  if (!last) return none
  const own = new Set()
  const others = marks.some((m) => { if (m.at < since) return false; if (m.news && othersNews(m.news, own)) return true; for (const id of m.calls || []) own.add(id); return false })
  const left = last.is === 'work' && last.at < started
  return { state: last.is === 'work' && !left ? 'work' : last.at < since ? null : left ? 'end' : last.is, others }
}
const marksOf = (kind, file) => readOn(turnMarks, file, SINCE_BYTES, () => [], (list, line) => {
  const e = JSON.parse(line)
  const at = Date.parse(e?.timestamp || '')
  const m = at && (kind === 'codex' ? codexMark(e) : claudeMark(e, list.at(-1)))
  if (m) list.push({ at, ...m })
  if (list.length > MARKS * 2) list.splice(0, list.length - MARKS)
})
function codexMark(e) {
  const p = e.payload?.type
  return ['task_started', 'turn_started', 'user_message'].includes(p) ? { is: 'work' } : ['task_complete', 'turn_complete', 'turn_aborted'].includes(p) ? { is: 'end' } : null
}
function claudeMark(e, last) {
  if (e.isSidechain) return null
  const news = noticeOf(e)
  if (news) return { is: 'work', news }
  // (How long its turn took, logged as it ends: of a message put in since, nothing.)
  if (e.type === 'system') return e.subtype === 'turn_duration' && !last?.asked ? { is: 'end' } : null
  if (e.type === 'attachment') return e.attachment?.type === 'queued_command' ? { is: 'work', asked: true } : null
  if (e.isMeta || e.isCompactSummary || (e.type !== 'user' && e.type !== 'assistant')) return null
  const c = e.message?.content
  if (e.type === 'user') {
    if (Array.isArray(c) && c.some((b) => b?.type === 'tool_result')) return { is: 'work' }
    const text = firstText(c)
    if (/^\s*\[Request interrupted by user/.test(text)) return { is: 'end' }
    return /^\s*<(command-|local-command|bash-|system-reminder)/.test(text) ? null : { is: 'work', asked: true }
  }
  const calls = Array.isArray(c) ? c.filter((b) => b?.type === 'tool_use').map((b) => b.id) : []
  if (calls.length) return { is: 'work', calls }
  const why = e.message?.stop_reason
  if (e.isApiErrorMessage || DONE.has(why)) return { is: 'end' }
  return { is: why === 'tool_use' || why === 'pause_turn' || !firstText(c).trim() ? 'work' : 'said' }
}

// The session an agent of another kind (otherlogs.js) started after `since` in `cwd`: the oldest there
// that isn't another agent's (taken). hints: what it was started with, and what the others still
// looking were ({ said, others }), for one whose logs don't say which folder they're from
// (Antigravity CLI's). Claude Code's and Codex's are found by whosechat.js, from logsNear and heardIn.
export function discoverSession(kind, cwd, since, taken = new Set(), hints = {}) {
  try { return OTHER[kind]?.discover(cwd, since, taken, hints) || null } catch { return null }
}

const looks = new Map() // cwd -> what the last look for one there saw (whyNoSession)
const realDir = (p) => { const r = path.resolve(String(p || '')); try { return fs.realpathSync.native(r) } catch { return r } }
// The logs of a kind (Claude Code, Codex) an agent in `cwd` may be writing: written to since `since`,
// in its folder, each a conversation of yours: [{ id, file, at (ms, when it was last written) }].
// Codex's are in the day folders they can be in (codexDays), each with a session_meta (codexMeta)
// saying its folder. Not told by when the file was made: Codex makes it only once the first message
// goes in (deferred, rollout/src/recorder.rs), and writes older logs anew when it moves them to its
// newer format (thread-store rollout_migration, on its start) or unpacks one. Claude Code's are the
// ones beside the conversation it had (near, an id), or in its folder's project folder.
// local: the ones of an agent on a model of this computer's, which are kept apart (localhome.js).
export function logsNear(kind, cwd, since, near = null, local = false) {
  const found = []
  if (kind === 'claude') {
    const now = near && locate(kind, near, cwd)
    const slug = (p) => path.join(local ? CLAUDE_LOGS : CLAUDE_ROOT, String(p || '').replace(/[^a-zA-Z0-9]/g, '-'))
    for (const dir of new Set(now ? [path.dirname(now)] : [slug(cwd), slug(realDir(cwd))])) {
      let names = []
      try { names = fs.readdirSync(dir) } catch { continue }
      for (const n of names) {
        const id = n.endsWith('.jsonl') ? n.slice(0, -6) : ''
        if (!/^[\w-]{8,64}$/.test(id)) continue
        const file = path.join(dir, n)
        let st
        try { st = fs.statSync(file) } catch { continue }
        if (st.mtimeMs >= since) found.push({ id, file, at: st.mtimeMs })
      }
    }
    return found
  }
  if (kind !== 'codex') return found
  const root = local ? CODEX_LOGS : codexRoot()
  const here = realDir(cwd)
  const seen = { root, logs: 0, elsewhere: 0, notYours: 0, unreadable: 0 }
  for (const dir of new Set(codexDays(root))) {
    let names = []
    try { names = fs.readdirSync(dir) } catch { continue }
    for (const n of names) {
      if (!n.endsWith('.jsonl')) continue
      const file = path.join(dir, n)
      let st
      try { st = fs.statSync(file) } catch { continue }
      if (st.mtimeMs < since) continue // nothing written since it started
      seen.logs++
      const m = codexMeta(file)
      const id = typeof m?.id === 'string' && m.id ? m.id : ROLLOUT_ID.exec(n)?.[1]
      if (!m || !id) { seen.unreadable++; continue }
      if (m.cwd && realDir(m.cwd) !== here) { seen.elsewhere++; continue }
      if (!codexYours(m)) { seen.notYours++; continue }
      found.push({ id, file, at: st.mtimeMs })
    }
  }
  looks.set(here, { at: Date.now(), ...seen, others: found.length })
  if (looks.size > 50) looks.delete(looks.keys().next().value)
  return found
}
// A Codex conversation's own subagents at work, and theirs: { at (ms, when its log was last written),
// agents: [{ id, at }], tasks: [] }, as subagents.js says what goes on once an agent's turn is over. Each
// is a thread with a log of its own, naming the one that started it (session_meta parent_thread_id), at
// work until its log says its turn is over; one that has written nothing for 20 minutes isn't.
// since: when the agent's program was started (ms): those from before it went with the one before.
export function codexThreads({ sessionId, cwd }, since = 0, now = Date.now()) {
  const own = locate('codex', sessionId, cwd)
  if (!own) return { at: 0, agents: [], tasks: [] }
  const from = Math.max(since, now - 20 * 60_000)
  const lately = []
  for (const dir of codexDays(own.startsWith(CODEX_LOGS + path.sep) ? CODEX_LOGS : codexRoot())) {
    let names = []
    try { names = fs.readdirSync(dir) } catch { continue }
    for (const n of names) {
      if (!n.endsWith('.jsonl')) continue
      const file = path.join(dir, n)
      let at
      try { at = fs.statSync(file).mtimeMs } catch { continue }
      const m = at >= from && codexMeta(file)
      if (m && m.id && m.parent_thread_id && (m.thread_source === 'subagent' || m.source?.subagent?.thread_spawn)) lately.push({ id: m.id, parent: m.parent_thread_id, file, at })
    }
  }
  const mine = new Set([sessionId])
  for (let n = 0; n !== mine.size;) { n = mine.size; for (const x of lately) if (mine.has(x.parent)) mine.add(x.id) }
  const agents = lately.filter((x) => mine.has(x.id) && marksOf('codex', x.file).at(-1)?.is === 'work').map(({ id, at }) => ({ id, at }))
  return { at: fs.statSync(own).mtimeMs, agents, tasks: [] }
}
// A conversation of yours, from Codex's own screen: not a subagent's, a review's, a summary's or a
// one-off run's (codex-rs/protocol/src/protocol.rs SessionMeta: source "cli", "vscode", "exec", "mcp"
// or { subagent | internal | custom }; thread_source "user", "subagent", "guardian_review",
// "memory_consolidation", or a feature's own, such as "tui_side_chat"). Older logs say neither.
const codexYours = (m) => !m.parent_thread_id && (m.thread_source == null || m.thread_source === 'user')
  && m.source !== 'exec' && m.source !== 'mcp' && !(m.source && typeof m.source === 'object' && (m.source.subagent || m.source.internal))
// The conversations a Claude Code log itself says it carries on (its "derived-from" entry, at the
// log's start: a session moved to the background goes on in a log of its own).
const HEAD = 256 * 1024
const forkedFrom = new Map() // file -> the conversations it says it was forked from
function forksOf(file, size) {
  const known = forkedFrom.get(file)
  if (known) return known
  const buf = Buffer.alloc(Math.min(size, HEAD))
  const fd = fs.openSync(file, 'r')
  try { fs.readSync(fd, buf, 0, buf.length, 0) } finally { fs.closeSync(fd) }
  const ids = new Set()
  for (const line of buf.toString('utf8').split('\n')) {
    if (!line.includes('"derived-from"')) continue
    try { const e = JSON.parse(line); if (e.type === 'derived-from') for (const s of e.sessions || []) if (s?.via === 'fork' && s.id) ids.add(s.id) } catch { /* partial line */ }
  }
  // (Kept once there's no more of its start to come, or it has said.)
  if (ids.size || size >= HEAD) { if (forkedFrom.size > 500) forkedFrom.clear(); forkedFrom.set(file, ids) }
  return ids
}
// Words as they're compared, whoever wrote them down: without spaces and line ends (an agent wraps
// and trims), attachments (each agent writes those its own way), the tags a paste comes in, or what
// can't be seen (taken out of a message on its way to a command line: shared/plaintext.js).
export const words = (text) => unpaste(plainText(text)).replace(/<\/?image\b[^>]*>/g, '').replace(/\[Image (?:#\d+|: source: [^\]\n]+)\]/g, '').replace(/(^|\n)[ \t]*Attached:[^\n]*/gi, '').normalize('NFC').replace(/\s+/g, '').toLowerCase()
// A command to Claude Code, as its log has it: /clear for whichever begins a new conversation.
const COMMAND_LOGGED = /<command-name>(\/[\w:.-]+)<\/command-name>/
// What a line of a log says you said: { t (ms), w (words), first (its first line's) }, or null. One
// that's only attachments has no words: raw (what it says of them) and pic (whether one's a picture).
function saidLine(kind, line) {
  if (kind === 'claude' ? !/"type":"(?:user|queued_command)"/.test(line) || line.includes('"type":"tool_result"') : !line.includes('"role":"user"')) return null
  let e
  try { e = JSON.parse(line) } catch { return null }
  let text
  let pic = false
  if (kind === 'claude') {
    text = queuedPrompt(e)
    if (text == null) {
      if (e.type !== 'user' || e.isSidechain || e.isCompactSummary) return null
      const c = e.message?.content
      text = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b.type === 'text' && !/^\s*<system-reminder/.test(b.text || '')).map((b) => b.text || '').join('\n') : ''
      pic = Array.isArray(c) && c.some((b) => b.type === 'image')
      text = unpaste(text)
      const command = COMMAND_LOGGED.exec(text)?.[1]
      if (command) text = /^\/(?:clear|new|reset)$/i.test(command) ? '/clear' : command
      else if (e.isMeta || /^\s*<(?:command-|local-command|system-reminder|task-notification)/.test(text)) return null
    }
  } else {
    if (e.type !== 'response_item' || e.payload?.type !== 'message' || e.payload.role !== 'user') return null
    text = (e.payload.content || []).map((c) => c.text || '').join('').trim()
    if (CODEX_CONTEXT.test(text)) return null
    pic = e.payload.content.some((c) => c.type === 'input_image')
  }
  const t = Date.parse(e.timestamp || '')
  if (t && !words(text) && (pic || String(text).trim())) return { t, w: '', first: '', raw: String(text).slice(0, 2000), pic: pic || /\[Image|<image/.test(text) }
  return t && String(text).trim() ? { t, w: words(text), first: words(String(text).split('\n').find((l) => l.trim())).slice(0, 48) } : null
}
// What you said in a Claude Code or Codex log at or after `since`, and when it began and was last
// added to by its own times: { said: [{ t, w, first }], began, last, from (the conversations it says
// it carries on) }. Read back from its end only as far as `since` (32 MB at most) the first time, then
// only what was added: a chat's stream asks often, of logs of hundreds of MB. null: it can't be read.
const LOOK_BACK = 32 * 1024 * 1024
const HEARD = 100 // logs kept (room: more, for a folder with more to look at)
const HEARD_MOST = 1000
let heardMost = HEARD
export const heardRoom = (n) => { heardMost = Math.min(HEARD_MOST, Math.max(HEARD, n * 2)) }
const heards = new Map() // file -> { ino, end, said, last, began, back (the time it was read back to) }
const stampIn = (line) => Date.parse(/"timestamp":"([^"]{10,40})"/.exec(line)?.[1] || '') || 0
// When a log began, and the conversations it says it carries on, from its start alone: whether it can
// be an agent's at all, before any of the rest is read. Kept, as a log's start doesn't change.
const starts = new Map() // file -> { ino, began, from }
export function startOf(kind, file) {
  let st
  try { st = fs.statSync(file) } catch { return null }
  let s = starts.get(file)
  if (s?.ino === st.ino) return s
  try {
    const buf = Buffer.alloc(Math.min(st.size, 64 * 1024))
    const fd = fs.openSync(file, 'r')
    try { fs.readSync(fd, buf, 0, buf.length, 0) } finally { fs.closeSync(fd) }
    const said = (kind === 'codex' && Date.parse(codexMeta(file)?.timestamp || '')) || stampIn(buf.toString('utf8'))
    s = { ino: st.ino, began: said || st.birthtimeMs, from: kind === 'claude' ? forksOf(file, st.size) : new Set() }
    // (Not kept while its start may still be being written.)
    if (said && (kind === 'codex' || st.size >= HEAD || Date.now() - said > 60000)) { if (starts.size > 5000) starts.clear(); starts.set(file, s) }
    return s
  } catch { return null }
}
export function heardIn(kind, file, since) {
  let st
  try { st = fs.statSync(file) } catch { return null }
  if (file.endsWith('.zst')) return null
  let c = heards.get(file)
  if (c && (c.ino !== st.ino || st.size < c.end || since < c.back)) c = null
  const fd = fs.openSync(file, 'r')
  try {
    const part = (from, to) => { const buf = Buffer.alloc(to - from); fs.readSync(fd, buf, 0, buf.length, from); tally('logBytes', buf.length); return buf }
    // (Whole lines only: one still being written waits for the next look.)
    const take = (buf) => {
      const lines = buf.toString('utf8').split('\n')
      const said = []
      for (const l of lines) { const x = saidLine(kind, l); if (x) said.push(x) }
      return { said, first: stampIn(lines.find(stampIn) || ''), last: stampIn(lines.findLast(stampIn) || '') }
    }
    if (!c) {
      c = { ino: st.ino, end: 0, said: [], last: 0, began: 0, back: since }
      let to = st.size
      const tail = part(Math.max(0, to - CHUNK), to)
      const nl = tail.lastIndexOf(10)
      to = to - tail.length + nl + 1
      c.end = to
      let first = true
      for (let read = 0; to > 0 && read < LOOK_BACK;) {
        let from = Math.max(0, to - CHUNK)
        let buf = first ? tail.subarray(0, nl + 1) : part(from, to)
        if (first) from = to - buf.length
        first = false
        read += buf.length
        const cut = from > 0 ? buf.indexOf(10) + 1 : 0
        // (A line longer than a part, a picture's: passed over.)
        if (from > 0 && cut >= buf.length) { to = from; continue }
        if (cut) { buf = buf.subarray(cut); from += cut }
        const got = take(buf)
        c.said = [...got.said, ...c.said]
        c.last ||= got.last
        to = from
        if (got.first && got.first < since) break
      }
    } else if (st.size > c.end) {
      const buf = part(c.end, st.size)
      const nl = buf.lastIndexOf(10)
      if (nl >= 0) {
        const got = take(buf.subarray(0, nl + 1))
        c.said = [...c.said, ...got.said].slice(-2000)
        c.last = got.last || c.last
        c.end += nl + 1
      }
    }
    if (!c.began && c.end) c.began = (kind === 'codex' && Date.parse(codexMeta(file)?.timestamp || '')) || stampIn(part(0, Math.min(c.end, 64 * 1024)).toString('utf8')) || st.birthtimeMs
  } catch { return null } finally { fs.closeSync(fd) }
  heards.delete(file)
  heards.set(file, c)
  while (heards.size > heardMost) heards.delete(heards.keys().next().value)
  let from = new Set()
  if (kind === 'claude') { try { from = forksOf(file, st.size) } catch { /* gone meanwhile */ } }
  return { said: c.said.filter((x) => x.t >= since), began: c.began, last: c.last, from }
}

// Why no conversation was found for an agent in `cwd`, as the last look saw it, in a few words for
// server.log: where it looked and what it passed over. null for one it doesn't look for itself.
export function whyNoSession(kind, cwd) {
  if (kind !== 'codex') return null
  const l = looks.get(realDir(cwd))
  if (!l) return `not looked for yet in ${shortenHome(codexRoot())}`
  const passed = [[l.others, 'without what was sent to it'], [l.elsewhere, 'in another folder'], [l.notYours, 'not a conversation of yours (a subagent\'s, a review\'s or a one-off run\'s)'], [l.unreadable, 'whose first line couldn\'t be read']].filter(([n]) => n).map(([n, why]) => `${n} ${why}`)
  return `${l.logs ? `${l.logs} log${l.logs === 1 ? '' : 's'} written in ${shortenHome(l.root)} since it started` : `no log written in ${shortenHome(l.root)} since it started`}${passed.length ? `: ${passed.join(', ')}` : ''}`
}

// One image from a Claude transcript (an image you pasted), by its entry and block: { type, data }.
export async function imageFrom({ kind, sessionId, cwd }, uuid, index) {
  if (kind !== 'claude' || !sessionId || !/^[\w-]{8,64}$/.test(uuid)) return null
  const file = locate(kind, sessionId, cwd)
  if (!file) return null
  // The entry's line holds the image as base64; find it without parsing every line.
  const needle = `"uuid":"${uuid}"`
  let img = null
  await readAdded({ offset: 0, carry: Buffer.alloc(0) }, file, (await fs.promises.stat(file)).size, (text) => {
    if (!text.includes(needle)) return false
    for (const line of text.split('\n')) {
      if (!line.includes(needle)) continue
      try {
        const b = JSON.parse(line).message?.content?.[index]
        if (b?.type === 'image' && b.source?.type === 'base64' && /^image\/(png|jpeg|gif|webp)$/.test(b.source.media_type)) { img = { type: b.source.media_type, data: Buffer.from(b.source.data, 'base64') }; return true }
      } catch { /* not this one */ }
    }
    return false
  })
  return img
}
