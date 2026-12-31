// A bot's trace (Bots, a beta feature: frontdesk.js): everything it sees and does, kept on this
// computer as it happens, so all of its activity can be looked up, followed thread by thread and
// exported. It's the record itself, not a copy: the front desk's questions, Needs You's drafts and
// Settings › Bots › Activity are all read from it.
//
// One event per thing that happens (received, refused, queued, context, run.started, run.read,
// run.finished, draft, draft.edited, approval.asked, sent, discarded, posted.failed, reaction,
// status, file.uploaded, message.changed, message.deleted, memory.proposed, memory.kept,
// memory.edited, memory.deleted, change.proposed, change.approved, change.failed, pr.opened,
// forgotten, settings.changed, connection, trace.deleted), each a line of JSON: when, which bot and
// whose, Slack's team, channel, thread_ts and ts, the person, and the event's own fields. Never a
// token.
//
// Kept as JSON Lines, one file a month (bots/<id>/trace/2026-11.jsonl), readable by you only
// (0600), and only ever added to. Each line carries the hash of the line before it (prev), and the
// newest line's hash is kept beside them (head), so a line changed, added or taken out shows:
// check() walks the chain and says where it breaks. Older months go whole once they're past the
// time you keep it for (prune), and that is itself an event; the chain then starts at the oldest
// line kept.
//
// What a line's hash covers: everything in it, with each of the words people wrote (a text, the
// before and after of an edit, a message read as context, a memory's words) taken as their own
// hash. So someone's words can be blanked when they say !forget me (forget(): the words gone, their
// hash kept beside them in `blanked`) and the chain still holds, while the record that an exchange
// happened, when and with whom, stays as it was, and anything else changed in the line still shows.
// (Lines written before this, without v: 2, are hashed whole; one of those blanked keeps the hash it
// had in `was`, which then stands for it. So does any line where something else of theirs is blanked
// too, as a file's name is: with the hash of the line as it's kept then, in `as`, so anything changed
// in it since still shows.)
//
// Beside the lines, files the events point to: each answering agent's transcript (runs/) and the
// diff of each change (changes/), in a folder a month, readable by you only, gzipped once they're a
// month old, and deleted with their month; and the files its runs made and sent back (files/,
// botfiles.js), deleted with their month too but never gzipped, so each still opens as it is.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { promisify } from 'node:util'
import { replaceFile, writeFileAtomic } from './paths.js'

// How long it's kept, by the setting's value (days; null: for good).
export const KEEP = { '90d': 90, '1y': 365, forever: null }
export const keepOf = (v) => (Object.hasOwn(KEEP, v) ? v : '1y')
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex')
const MONTH = /^(\d{4})-(\d{2})\.jsonl$/
const BESIDE = ['runs', 'changes', 'files'] // the files the events point to, a folder a month in each
const GZIPPED = ['runs', 'changes'] // (a file a run made stays as it was)
const GZIP_DAYS = 30

// ---------- What a line's hash covers ----------
// The paths of the words people wrote in an event: its text, before and after; each message read as
// context and each pinned one; a memory's item.
export function wordPaths(e) {
  const out = []
  for (const k of ['text', 'before', 'after']) if (typeof e[k] === 'string') out.push(k)
  for (const k of ['messages', 'pins']) if (Array.isArray(e[k])) e[k].forEach((m, i) => { if (typeof m?.text === 'string') out.push(`${k}.${i}.text`) })
  if (e.item && typeof e.item.text === 'string') out.push('item.text')
  return out
}
const getAt = (o, p) => p.split('.').reduce((x, k) => (x == null ? x : x[k]), o)
const setAt = (o, p, v) => { const ks = p.split('.'); const last = ks.pop(); const t = ks.reduce((x, k) => (x == null ? x : x[k]), o); if (t != null) t[last] = v }
// The line as its hash sees it: each of the words as its own hash, the ones blanked by the hash
// kept for them.
function digestOf(e) {
  const d = JSON.parse(JSON.stringify(e))
  const blanked = d.blanked || {}
  delete d.blanked
  delete d.was
  delete d.as
  for (const p of wordPaths(d)) setAt(d, p, `#${sha(getAt(d, p))}`)
  for (const [p, h] of Object.entries(blanked)) setAt(d, p, `#${h}`)
  return JSON.stringify(d)
}
const asKept = ({ as, ...e }) => sha(JSON.stringify(e)) // eslint-disable-line no-unused-vars
// A line's hash: of its digest (v: 2), or of the line itself (older lines; `was` once blanked).
export function hashOfLine(raw, e = null) {
  let x = e
  if (!x) { try { x = JSON.parse(raw) } catch { return sha(raw) } }
  if (x?.as) return x.as === asKept(x) ? x.was : sha(raw)
  if (x?.v === 2) return sha(digestOf(x))
  return x?.was || sha(raw)
}

// A long piece of work done a little at a time, so whatever else Bridge AI is doing goes on meanwhile:
// after(): null while there's time left, else what to wait for before going on.
export const easing = (ms = 8) => {
  let t = performance.now()
  return () => (performance.now() - t < ms ? null : new Promise((r) => { setImmediate(() => { t = performance.now(); r() }) }))
}
const CHUNK = 1 << 18
const [read, write, flush] = [fs.read, fs.write, fs.fsync].map((f) => promisify(f))
let rewrites = 0

// dir: the bot's own folder. base(): what every event carries besides its own (the bot, its owner,
// the workspace).
export function makeTrace(dir, base = () => ({})) {
  const tdir = path.join(dir, 'trace')
  const HEAD = path.join(tdir, 'head')
  const months = () => { try { return fs.readdirSync(tdir).filter((f) => MONTH.test(f)).sort() } catch { return [] } }
  const linesOf = (f) => { try { return fs.readFileSync(path.join(tdir, f), 'utf8').split('\n').filter(Boolean) } catch { return [] } }
  // The newest line's hash, from the file (what's there is what the next line follows).
  let last
  const newest = () => {
    if (last !== undefined) return last
    last = null
    for (const f of months().reverse()) { const l = linesOf(f); if (l.length) { last = hashOfLine(l.at(-1)); break } }
    return last
  }

  // An event added: its line written at the end of this month's file, then the head.
  function append(type, fields = {}) {
    const prev = newest()
    const e = { at: new Date().toISOString(), type, v: 2, ...base(), ...fields, prev }
    const line = JSON.stringify(e)
    fs.mkdirSync(tdir, { recursive: true, mode: 0o700 })
    const file = path.join(tdir, `${e.at.slice(0, 7)}.jsonl`)
    fs.appendFileSync(file, `${line}\n`, { mode: 0o600 })
    last = hashOfLine(line, e)
    try { writeFileAtomic(HEAD, last, { mode: 0o600 }) } catch { /* the chain still says it */ }
    return e
  }

  // Every event, oldest first; from/to (ISO times) narrow it, a month's file read only when it can
  // hold some. A line that isn't JSON is skipped here (check() says so).
  function events({ from = null, to = null } = {}) {
    const out = []
    for (const f of months()) {
      const [, y, m] = MONTH.exec(f)
      const start = `${y}-${m}-01T00:00:00.000Z`
      const end = new Date(Date.UTC(Number(y), Number(m), 1)).toISOString()
      if ((from && end <= from) || (to && start > to)) continue
      for (const l of linesOf(f)) {
        let e
        try { e = JSON.parse(l) } catch { continue }
        if ((from && e.at < from) || (to && e.at > to)) continue
        out.push(e)
      }
    }
    return out
  }
  // The same, one at a time (each(e)), a little at a time (easing): those there as it's called, oldest
  // first. having: only the lines with this in them.
  async function walk(each, { after = easing(), having = null } = {}) {
    // (All of them opened first: one written again meanwhile is read as it was.)
    const files = months().map((f) => { try { return fs.openSync(path.join(tdir, f), 'r') } catch { return null } }).filter((fd) => fd != null)
    try {
      const sizes = files.map((fd) => fs.fstatSync(fd).size)
      for (const [i, fd] of files.entries()) {
        await linesOfFd(fd, 0, sizes[i], (raw) => {
          if (having && !raw.includes(having)) return
          let e
          try { e = JSON.parse(raw) } catch { return }
          each(e)
        }, after)
      }
    } finally { for (const fd of files) fs.closeSync(fd) }
  }
  // Each line of a part of a file (from, to), with where it is there. (One deleted meanwhile has none.)
  async function linesIn(file, first, size, each, after) {
    let fd
    try { fd = fs.openSync(file, 'r') } catch (e) { if (e.code === 'ENOENT') return; throw e }
    try { await linesOfFd(fd, first, size, each, after) } finally { fs.closeSync(fd) }
  }
  async function linesOfFd(fd, first, size, each, after) {
    let rest = Buffer.alloc(0)
    let at = first // where rest starts
    for (let got = first; got < size;) {
      const { bytesRead, buffer } = await read(fd, Buffer.allocUnsafe(Math.min(CHUNK, size - got)), 0, Math.min(CHUNK, size - got), got)
      if (!bytesRead) break
      got += bytesRead
      const buf = rest.length ? Buffer.concat([rest, buffer.subarray(0, bytesRead)]) : buffer.subarray(0, bytesRead)
      let from = 0
      for (let nl = buf.indexOf(10); nl >= 0; nl = buf.indexOf(10, from)) {
        if (nl > from) each(buf.toString('utf8', from, nl), at + from, at + nl)
        from = nl + 1
        const p = after()
        if (p) await p
      }
      rest = buf.subarray(from)
      at += from
    }
    if (rest.length) each(rest.toString('utf8'), at, at + rest.length)
  }
  // The lines as written, for an export of the record itself.
  function lines({ from = null, to = null, keep = () => true } = {}) {
    const out = []
    for (const f of months()) for (const l of linesOf(f)) {
      let e
      try { e = JSON.parse(l) } catch { continue }
      if ((from && e.at < from) || (to && e.at > to) || !keep(e)) continue
      out.push(l)
    }
    return out
  }

  // Whether the chain holds: each line JSON, each one's prev the hash of the one before (across
  // months), and the newest the head kept beside them. The first line kept is taken as it is (the
  // one before it went with a month that was deleted). Remembered until a file changes.
  let checked = { sig: null, out: null }
  function check() {
    const files = months()
    const sig = files.map((f) => { try { const s = fs.statSync(path.join(tdir, f)); return `${f}:${s.size}:${s.mtimeMs}` } catch { return f } }).join('|') + (() => { try { return `|${fs.readFileSync(HEAD, 'utf8')}` } catch { return '' } })()
    if (checked.sig === sig) return checked.out
    let prev
    let n = 0
    let since = null
    let broken = null
    let first = null // where the first line kept is, when it follows one that isn't there
    let pruned = false // a month was deleted for its age, which explains that
    let blanked = 0
    for (const f of files) {
      const all = linesOf(f)
      for (let i = 0; i < all.length && !broken; i++) {
        let e
        try { e = JSON.parse(all[i]) } catch { broken = { file: f, line: i + 1, why: 'not a record' }; break }
        if (prev === undefined && e.prev != null) first = { file: f, line: i + 1, why: 'the lines before it are missing' }
        if (prev !== undefined && e.prev !== prev) broken = { file: f, line: i + 1, why: e.prev == null ? 'the line before it is missing' : 'the line before it was changed or taken out' }
        if (e.type === 'trace.deleted') pruned = true
        if (e.blanked) blanked++
        since ||= e.at
        prev = hashOfLine(all[i], e)
        n++
      }
      if (broken) break
    }
    if (!broken && first && !pruned) broken = first
    if (!broken && prev) {
      let head = null
      try { head = fs.readFileSync(HEAD, 'utf8').trim() } catch { /* none: nothing to compare */ }
      if (head && head !== prev) broken = { file: files.at(-1), line: linesOf(files.at(-1)).length, why: 'the newest line was changed, or lines were added or taken out at the end' }
    }
    checked = { sig, out: { ok: !broken, events: n, since, files: files.length, broken, blanked } }
    return checked.out
  }

  // Someone's words blanked where they're in it (!forget me): pick(e) gives the paths of the words to
  // blank in an event ([] for none), and of anything else of theirs in it (a file's name). Each is set to
  // null, or to what's left of it where only a part is theirs ([path, what stays]), and its hash kept in
  // `blanked`, so the chain holds; a month's file is written whole again, as it was but for those. It's
  // done a little at a time: what's added meanwhile is looked at and kept too. kept(e): each event as it's
  // kept, in order; done(): called with nothing added since the last of them. How many events changed.
  async function forget(pick, { kept = () => {}, done = () => {}, after = easing() } = {}) {
    let n = 0
    const blank = (raw, e) => {
      const cuts = new Map((pick(e) || []).map((p) => (Array.isArray(p) ? p : [p, null])).filter(([p, rest]) => typeof getAt(e, p) === 'string' && getAt(e, p) !== rest))
      if (!cuts.size) return raw
      const words = wordPaths(e)
      if (!e.was && (e.v !== 2 || [...cuts].some(([p, rest]) => rest != null || !words.includes(p)))) { e.was = hashOfLine(raw, e); if (e.v === 2) e.as = true }
      e.blanked = { ...(e.blanked || {}) }
      for (const [p, rest] of cuts) { e.blanked[p] = sha(getAt(e, p)); setAt(e, p, rest) }
      if (e.as) e.as = asKept(e)
      n++
      return JSON.stringify(e)
    }
    const cut = (raw) => {
      let e
      try { e = JSON.parse(raw) } catch { return raw }
      const line = blank(raw, e)
      kept(e)
      return line
    }
    const seen = new Map() // a month's file -> how much of it has been looked at
    for (let f; (f = months().find((x) => sizeOf(path.join(tdir, x)) > (seen.get(x) || 0)));) {
      const file = path.join(tdir, f)
      const changed = [] // { from, to, line }: the lines that change, by where they are
      let size = seen.get(f) || 0
      for (let to = sizeOf(file); to > size; to = sizeOf(file)) {
        await linesIn(file, size, to, (raw, a, b) => { const line = cut(raw); if (line !== raw) changed.push({ from: a, to: b, line }) }, after)
        size = to
      }
      seen.set(f, changed.length ? await rewrite(file, size, changed, cut) : size)
    }
    done()
    if (n) checked = { sig: null, out: null }
    return n
  }
  const sizeOf = (file) => { try { return fs.statSync(file).size } catch { return 0 } }
  // A month's file as it was, but for the lines that changed: beside it first, then in its place, with
  // what was added to it since (from size on), all at once, so nothing's added in between. Its size then.
  async function rewrite(file, size, changed, cut) {
    const tmp = `${file}.${process.pid}-${(rewrites++).toString(36)}.tmp`
    let from = null
    let to = null
    const close = () => { for (const fd of [from, to]) if (fd != null) fs.closeSync(fd); from = to = null }
    try {
      from = fs.openSync(file, 'r')
      to = fs.openSync(tmp, 'w', 0o600)
      const copy = async (a, b) => {
        for (let p = a; p < b;) {
          const { bytesRead, buffer } = await read(from, Buffer.allocUnsafe(Math.min(CHUNK, b - p)), 0, Math.min(CHUNK, b - p), p)
          if (!bytesRead) throw new Error('its record changed while it was being read')
          await put(buffer.subarray(0, bytesRead))
          p += bytesRead
        }
      }
      const put = async (buf) => { for (let n = 0; n < buf.length;) n += (await write(to, buf, n, buf.length - n)).bytesWritten }
      let done = 0
      for (const x of changed) { await copy(done, x.from); await put(Buffer.from(x.line)); done = x.to }
      await copy(done, size)
      await flush(to)
      // (From here on nothing waits.)
      const grown = sizeOf(file) - size
      if (grown < 0) return size // (its month deleted meanwhile)
      if (grown) {
        const added = Buffer.alloc(grown)
        fs.readSync(from, added, 0, grown, size)
        fs.writeFileSync(to, added.toString('utf8').split('\n').map((raw) => (raw ? cut(raw) : raw)).join('\n'))
        fs.fsyncSync(to)
      }
      close()
      replaceFile(tmp, file)
      return sizeOf(file)
    } finally {
      close()
      fs.rmSync(tmp, { force: true })
    }
  }

  // ---------- Files beside it ----------
  // A file kept beside the record (kind: runs or changes), in this month's folder: its path from the
  // trace folder, for the event that points to it.
  function keep(kind, name, content) {
    if (!BESIDE.includes(kind)) throw new Error(`No such kind of file: ${kind}`)
    const month = new Date().toISOString().slice(0, 7)
    const d = path.join(tdir, kind, month)
    fs.mkdirSync(d, { recursive: true, mode: 0o700 })
    const safe = String(name).replace(/[^\w.-]+/g, '-').slice(0, 120)
    writeFileAtomic(path.join(d, safe), content, { mode: 0o600 })
    return `${kind}/${month}/${safe}`
  }
  const inside = (rel) => { const p = path.resolve(tdir, String(rel || '')); return BESIDE.some((k) => p.startsWith(path.join(tdir, k) + path.sep)) ? p : null }
  // Its words back (gunzipped when it's been gzipped since), or null.
  function readKept(rel) {
    const p = inside(rel)
    if (!p) return null
    try { return fs.readFileSync(p) } catch { /* gzipped, perhaps */ }
    try { return zlib.gunzipSync(fs.readFileSync(`${p}.gz`)) } catch { return null }
  }
  // Every one of a kind by its name (each of a question's transcripts), whether an event points to it or
  // Bridge AI stopped before one could: each as what deletes it.
  function named(kind, is) {
    const names = (d) => { try { return fs.readdirSync(d) } catch { return [] } }
    return names(path.join(tdir, kind)).flatMap((m) => names(path.join(tdir, kind, m)).filter(is).map((f) => () => fs.rmSync(path.join(tdir, kind, m, f), { force: true })))
  }
  // Those a month old, gzipped (the file's name stays, with .gz after it).
  function gzipOld() {
    const cut = Date.now() - GZIP_DAYS * 86400000
    let n = 0
    for (const kind of GZIPPED) {
      let ms = []
      try { ms = fs.readdirSync(path.join(tdir, kind)) } catch { continue }
      for (const m of ms) {
        let fs2 = []
        try { fs2 = fs.readdirSync(path.join(tdir, kind, m)) } catch { continue }
        for (const f of fs2.filter((x) => !x.endsWith('.gz'))) {
          const p = path.join(tdir, kind, m, f)
          try {
            if (fs.statSync(p).mtimeMs > cut) continue
            writeFileAtomic(`${p}.gz`, zlib.gzipSync(fs.readFileSync(p)), { mode: 0o600 })
            fs.rmSync(p)
            n++
          } catch { /* next time */ }
        }
      }
    }
    return n
  }
  const dropMonth = (month) => { for (const kind of BESIDE) fs.rmSync(path.join(tdir, kind, month), { recursive: true, force: true }) }

  // Months wholly older than `days` ago, deleted (null: kept for good), with the files beside them.
  // What went, for the event.
  function prune(days) {
    if (days == null) return []
    const cut = new Date(Date.now() - days * 86400000)
    const gone = []
    for (const f of months()) {
      const [, y, m] = MONTH.exec(f)
      if (new Date(Date.UTC(Number(y), Number(m), 1)) > cut) continue
      try { fs.rmSync(path.join(tdir, f), { force: true }); dropMonth(f.replace(/\.jsonl$/, '')); gone.push(f.replace(/\.jsonl$/, '')) } catch { /* left for next time */ }
    }
    if (gone.length) { last = undefined; checked = { sig: null, out: null } }
    return gone
  }

  // Every month deleted (a bot's activity history, deleted when you said so), and one line in their place
  // saying so, which starts the chain again: that line back, with what went (months). The files beside
  // them go first and the newest month last, that line written over it, so where Bridge AI stops in
  // between there's still a record that says it was being deleted.
  function clear(type, fields = {}) {
    const all = months()
    for (const kind of BESIDE) fs.rmSync(path.join(tdir, kind), { recursive: true, force: true })
    const e = { at: new Date().toISOString(), type, v: 2, ...base(), months: all.map((f) => f.replace(/\.jsonl$/, '')), ...fields, prev: null }
    const file = `${e.at.slice(0, 7)}.jsonl`
    for (const f of all) if (f !== file) fs.rmSync(path.join(tdir, f), { force: true })
    fs.mkdirSync(tdir, { recursive: true, mode: 0o700 })
    const line = JSON.stringify(e)
    writeFileAtomic(path.join(tdir, file), `${line}\n`, { mode: 0o600 })
    last = hashOfLine(line, e)
    try { writeFileAtomic(HEAD, last, { mode: 0o600 }) } catch { /* the chain still says it */ }
    checked = { sig: null, out: null }
    return e
  }

  return { append, events, walk, lines, check, prune, clear, forget, keep, readKept, named, gzipOld, dir: tdir }
}

// ---------- Export ----------
// For an audit: the events as CSV (one row each) or Markdown (each conversation, its events in
// order). JSON Lines is the record's own lines (lines() above).
const csvCell = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
// The words an event carries, whichever field holds them.
// (Words blanked by !forget me read as such.)
const FORGOTTEN = '(forgotten)'
export const wordsOf = (e) => ((e.blanked?.text && e.text == null) || (e.blanked?.after && e.after == null) ? FORGOTTEN : null) ?? e.text ?? e.after ?? e.item?.text ?? (e.blanked?.['item.text'] ? FORGOTTEN : null) ?? e.why ?? e.error ?? e.url ?? (e.messages ? e.messages.map((m) => `${m.person?.name || m.person?.id || '?'}: ${m.text ?? FORGOTTEN}`).join(' | ') : e.files ? e.files.map((x) => x.what || x.name).join(', ') : e.name ? `${e.removed ? 'removed' : 'added'} :${e.name}:` : e.setting ? `${e.setting}: ${JSON.stringify(e.old)} → ${JSON.stringify(e.new)}` : e.branch || e.what || e.command || '')
export function toCsv(events) {
  const head = ['at', 'type', 'conversation', 'question', 'channel', 'thread_ts', 'ts', 'person_id', 'person', 'words']
  return [head.join(','), ...events.map((e) => [e.at, e.type, e.conv, e.q, e.channel, e.thread_ts, e.ts, e.person?.id, e.person?.name, wordsOf(e)].map(csvCell).join(','))].join('\r\n') + '\r\n'
}
export function toMarkdown(events, { bot = '', where = (e) => e.where || e.channel || '' } = {}) {
  const by = new Map()
  for (const e of events) { const k = e.conv || '(the bot itself)'; if (!by.has(k)) by.set(k, []); by.get(k).push(e) }
  const out = [`# ${bot || 'Bot'}: activity`, '']
  for (const [k, list] of by) {
    const first = list.find((x) => x.type === 'received') || list[0]
    out.push(`## ${first.conv ? `${where(first) || 'Slack'}, ${first.at.slice(0, 16).replace('T', ' ')} UTC` : 'Connection and settings'}`, '', first.conv ? `Conversation \`${k}\`` : '', '')
    for (const e of list) {
      const words = String(wordsOf(e)).replace(/\s+/g, ' ').trim()
      out.push(`- ${e.at.slice(11, 19)} **${e.type}**${e.person?.name ? ` (${e.person.name})` : ''}${words ? `: ${words.length > 600 ? `${words.slice(0, 599)}…` : words}` : ''}`)
    }
    out.push('')
  }
  return out.join('\n')
}
