// Whether a Claude Code or Codex agent's Chat may be behind: its log found and read (whosechat.js,
// transcripts.js), and yet its terminal shows words or steps of its that aren't in Chat, or what was
// sent to it isn't in the log a while after. That's a conversation gone on in a file, or written in a
// way, Bridge AI doesn't know of yet. Chat then says so in a line, with its terminal a tap away
// (Console.jsx), until it has them.
//
// Told only by what's missing, never by how long nothing came: a long command, a long think, one
// waiting on you and one that's done show nothing Chat hasn't got, however quiet its log. So of its
// screen, from the bottom up to the first thing Chat does have:
//   words    a reply of its (its own mark, ⏺ or •)
//   steps    one that names what it did (Bash(npm run deploy), Ran npm run deploy)
// and never what its terminal says itself and its log needn't have (counts of steps, a background
// command over, a survey, messages queued in it). While it works a reply being written is on its
// screen before its log, so what's missing has to have stayed a while, and be more than one thing, or
// long, or come with a message of yours missing. A log that has the words where Chat shows nothing
// after your last message is written in a way Bridge AI can't read; else the words are in it and
// Chat leaves them out on purpose.
//   makeChatLag({ read, missing, late }).look(agent, chat, file)  true when Chat may be behind
//     read(paneId, lines)  its terminal's last lines; missing(agent): when the first and the last of
//     the messages its log should have and hasn't went in, and its log was written to ({ first, last,
//     written }, ms), or null; late: ms a message may take; chat: its messages, as Chat has them;
//     file: its log
import fs from 'node:fs'
import { plain } from './termchat.js'

const SETTLED = 4000 // for its log to have what it ended on
const LINES = 200
const TAIL = 4 * 1024 * 1024 // of its log looked through before anything is said
const LONG = 60 // letters: a reply of its, not a line its terminal says
const LEAST = 12

const RULE = /^\s*─{3,}/
const MARK = { claude: /^[⏺●] (?=\S)/, codex: /^• (?=\S)/ }
// Its terminal's own words, or ones that say no more than how many: nothing to look for.
const OWN = {
  claude: /ctrl\+o|^\w+ (?:for )?\d+ [\w ]+(?:, \w+ (?:for )?\d+ [\w ]+)*…?$|^How is Claude doing|^API Error|^(?:Background command|Agent|Monitor event:?|Async hook) ["“\w]+.*(?:completed|failed|stopped|finished)|^User (?:approved|rejected|declined|answered|denied)|^(?:Entered|Exited) plan mode|^Unknown command|^Set (?:model|effort)/i,
  codex: /esc to interrupt|^(?:Working|Explor(?:ed|ing)|Updated Plan|Queued|Messages? to be submitted|Model changed|Context compacted|Conversation interrupted|Waited for|Token usage|You (?:approved|denied|canceled)|Edited \d+ files)\b/i,
}
// A step that says what of: Claude Code's Bash(npm test), Codex's Ran npm test.
const STEP = {
  claude: /^[A-Za-z][\w.:-]*(?: [\w.:-]+){0,5}(?: \(MCP\))?\(/,
  codex: /^(?:You ran|Ran|Running|Called|Calling|Edited|Added|Deleted|Viewed Image|Searched(?: the web)?(?: for)?|Searching(?: the web)?(?: for)?|Read|Listed)\s+/,
}
// As they're compared: letters and digits alone, addresses left out (a terminal shows a link's words).
export const letters = (s) => String(s || '').replace(/https?:\S+/g, ' ').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

// Its turn stopped, by you or by an error, as its terminal says it: there may be no reply to wait for.
const STOPPED = /^■ |^\s*⎿\s+(?:Interrupted|API Error)/

// What the agent says and does on its screen, top to bottom: { rows: [{ w (its first letters), n (how
// many it has in all), step }], stopped }.
// null when its input box isn't there (a list or a question over it, its program gone), or it shows
// one of its helpers' conversations.
export function rowsOf(screen, kind) {
  const mark = MARK[kind]
  if (!mark) return null
  const lines = plain(screen).split('\n').map((l) => l.trimEnd())
  let box = -1
  for (let i = lines.length - 1; i > 0 && box < 0; i--) {
    if (kind === 'claude' ? /^[❯›](?:[ \u00a0]|$)/.test(lines[i]) && RULE.test(lines[i - 1]) : /^›(?: (?!\d+\. )|$)/.test(lines[i])) box = i
  }
  if (box < 0 || (kind === 'claude' && lines.slice(box).some((l) => /^\s*[◯○] main\s*$/.test(l)))) return null
  const rows = []
  let open = null // the row whose further lines these are
  let stopped = false
  for (const l of lines.slice(0, box)) {
    if (STOPPED.test(l)) stopped = true
    if (mark.test(l)) { rows.push(open = { text: l.replace(mark, '') }); stopped = false }
    else if (/^ {2}\s*[⎿└├│↳]/.test(l) || /^\S/.test(l)) open = null
    else if (open && l.trim()) open.text += ` ${l.trim()}`
  }
  return { stopped, rows: rows.map(({ text }) => {
    if (OWN[kind].test(text)) return null
    const step = STEP[kind].exec(text)
    const said = step ? text.slice(step[0].length).split('…')[0].replace(/\s\(\+\d+ [-−]\d+\)/g, '') : text
    const all = letters(said)
    return all.length >= LEAST ? { w: all.slice(0, 400), n: all.length, step: !!step } : null
  }).filter(Boolean) }
}
// Whether words are there, but for what a terminal shows another way (a link, a table, a cut).
export function isIn(w, all) {
  let of = 0
  let got = 0
  for (let i = 0; i + LEAST <= w.length; i += 6) { of++; if (all.includes(w.slice(i, i + LEAST))) got++ }
  return got >= of * 0.4
}
// Whether Chat has anything of the agent's since your last message (or says it was stopped).
const answered = (messages) => {
  const i = messages.findLastIndex((m) => m.role === 'user' && !m.mid)
  return i < 0 || i < messages.length - 1 || /^\[Request interrupted/.test(messages[i].text || '')
}
let lastEnd = { key: null, all: null } // (kept while it stands still: it's looked at again and again then)
async function logEnd(file) {
  try {
    const { size, mtimeMs } = await fs.promises.stat(file)
    const key = `${file} ${size} ${mtimeMs}`
    if (lastEnd.key === key) return lastEnd.all
    const fd = await fs.promises.open(file)
    try {
      const buf = Buffer.alloc(Math.min(size, TAIL))
      await fd.read(buf, 0, buf.length, size - buf.length)
      lastEnd = { key, all: letters(buf.toString('utf8').replace(/\\["\\/bfnrt]/g, ' ')) }
      return lastEnd.all
    } finally { await fd.close() }
  } catch { return null }
}

// every: ms between looks at one terminal (a page's stream asks more often).
export function makeChatLag({ read, missing = () => null, late = 20000, every = 1500 }) {
  const panes = new Map() // pane -> { conv, at, is, going, since (row -> when first seen missing), known }
  async function check(a, chat, file, p) {
    const now = Date.now()
    const working = a.status === 'working'
    const screen = await read(a.paneId, LINES)
    const gone = missing(a)
    // (Not while its log goes on: the message is in it in other words. Nor while it tidies itself up
    // first: what was sent goes in after.)
    const settled = Math.min(SETTLED, late)
    if (working && gone && now - gone.first >= 2 * late && now - gone.last >= settled && !(gone.written > gone.first + settled) && !/compacting/i.test(plain(screen).slice(-3000))) return true
    const seen = rowsOf(screen, a.kind)
    if (!seen) return false
    // (Not in your messages: a reply that only says them again isn't there.)
    const has = letters(chat.messages.filter((m) => m.role !== 'user').map((m) => `${m.text || ''} ${m.hint || ''}`).join(' '))
    const out = []
    for (const r of seen.rows.reverse()) { if (p.known.has(r.w) || isIn(r.w, has)) break; out.push(r) }
    const was = p.since
    // (By how it begins, as it's being written; the only one, by all of it: it's still being written
    // while that changes.)
    const alone = working && out.length === 1
    const key = (r) => (alone ? `${r.n} ${r.w}` : r.w.slice(0, 40))
    p.since = new Map(out.map((r) => [key(r), was.get(key(r)) || now]))
    const first = out.at(-1)
    if (!first || now - p.since.get(key(first)) < (!working ? settled : alone && !gone ? 2 * late : late)) return p.is && !!first
    const bare = !working && !seen.stopped && !answered(chat.messages)
    if (!(out.length > 1 || gone || bare || first.w.length >= LONG)) return false
    // Before it's said: whether its log has them all the same.
    const log = await logEnd(file)
    const left = out.filter((r) => !log || !isIn(r.w, log))
    if (bare && left.length < out.length && out.some((r) => !r.step)) return true
    for (const r of out) if (!left.includes(r)) p.known.add(r.w)
    if (p.known.size > 300) p.known = new Set([...p.known].slice(-100))
    return left.length > 1 || (left.length === 1 && (!!gone || bare || left[0].w.length >= LONG))
  }
  async function look(a, chat, file) {
    if (!MARK[a.kind] || !file) return false
    const conv = `${a.sessionId}`
    let p = panes.get(a.paneId)
    if (p?.conv !== conv) {
      if (panes.size > 300) panes.delete(panes.keys().next().value)
      panes.set(a.paneId, p = { conv, at: 0, is: false, going: null, since: new Map(), known: new Set() })
    }
    // (Asking you, at its limit or signed out: said in words of their own.)
    if (a.status === 'blocked' || a.asking || a.signIn || chat.limit || a.gone) { p.is = false; return false }
    if (p.going) return p.going
    if (Date.now() - p.at < every) return p.is
    p.at = Date.now()
    p.going = check(a, chat, file, p).catch(() => false).then((is) => { p.is = is; p.going = null; return is })
    return p.going
  }
  return { look }
}
