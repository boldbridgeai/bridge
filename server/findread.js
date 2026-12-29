// What Insights' findings (findings.js) go by, taken from an agent's own log as insights.js reads it,
// a line at a time and once: how much each reply read, when a conversation was compacted, the questions
// it stopped at and what you answered, errors of the computer's or the project's (never a test that
// failed), merge conflicts and the file each was in, usage limits, what you said that reads as a
// standing rule, and a little of what was said (talk: for the report you ask for, report.js). Kept with the rest of a conversation's
// numbers in insights/sessions.json, on this computer. At most so many of each, so one long log can't fill it.
//
// Words of yours and an agent's (what was said, asked and answered, an error's line, and the name of a
// file in conflict) are kept only while the record of your time is on, without the keys and passwords in
// them (plain), and Delete This Record deletes them for good (only: insights.js words). They're in no
// usage stats, no crash report and nothing shared; a model gets some of them only for a report you ask
// for, and only the one you pick.
import crypto from 'node:crypto'
import os from 'node:os'
import { INVISIBLE, unpaste } from '../shared/plaintext.js'
import { resetAt } from '../shared/limitreset.js'
import { detectLimitOrOffline } from '../shared/router.js'
import { STEP_MS } from './usagesplit.js'
import { holds } from './secrets.js'
import { allTyped, ownWords, PASTED, personal } from './reportabout.js'

const MOST = 60
const clip = (s, n) => { const x = String(s || '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x }
const slot = (t) => Math.floor(t / STEP_MS)

// ctx: five minutes -> [replies, tokens they read and wrote]; start: what the first reply read, less your
// message; packed: [time, before, after]; asked: [time, question, answer, how long it waited];
// walls: [time, the error]; clash: [time, file]; limits: [time, which, until]; said: [time, sentence, its message's mark (markOf)];
// talk: [time, what you said, what the agent had said before it, its mark (markOf), 1 when it was all a paste].
export const nothing = () => ({ ctx: {}, start: null, packed: [], asked: [], walls: [], clash: [], limits: [], said: [], talk: [] })
const put = (list, x) => { if (list.length < MOST) list.push(x) }

// ---------- Words that are kept ----------
// Whole, or null when it looks like it has a key, a token or a password in it (secrets.js): then none of
// it is kept, or given to a model.
const LOOK = 20_000
export function plain(text) {
  const s = String(text || '')
  return holds(s.length > LOOK ? s.slice(0, LOOK) : s) ? null : s
}
const WORDS = ['said', 'asked', 'walls', 'clash', 'talk']
// What's kept of one conversation's words. on: the record is on; from: only what was said since then (it was
// deleted, or turned on again).
export function only(f, { on, from = 0 }) {
  if (f) for (const k of WORDS) if (f[k]?.length && (!on || f[k].some((x) => !(x[0] >= from)))) f[k] = on ? f[k].filter((x) => x[0] >= from) : []
  return f
}

// ---------- Each reply ----------
export function reply(f, t, tokens, first = 0) {
  if (!Number.isFinite(t) || !(tokens > 0)) return
  const c = f.ctx[slot(t)] ||= [0, 0]
  c[0]++
  c[1] += tokens
  if (f.start === null) f.start = Math.max(0, tokens - first)
}
export const packed = (f, t, before, after) => { if (Number.isFinite(t)) put(f.packed, [t, before || null, after || null]) }

// ---------- What you say again and again ----------
// Sentences of a short message of yours that read as a rule to keep to, not a thing to do now.
// (English words only, for now: in another language none is found, rather than a wrong one.)
const RULE = /\b(?:never|always|don['’]?t|do not|must(?:n['’]t)?|make sure|remember to|instead of|rather than|without|no more|only use|before you|after you|every time|each time|from now on|stop (?:using|adding|writing|doing)|^no )\b/i
// (What an agent is told as it takes over from another is Bridge AI's own, in your place: handoff.js.)
export const ours = (text) => /^\s*\[Bridge AI handover from /.test(String(text || '').slice(0, 200))
const TASK = /\?$|^(?:ok|okay|thanks|yes|no)[.!,]?$/i
export function said(f, t, text) {
  const words = String(text).split(/\s+/).length
  // (Only from a short message in one part: a longer one may have been pasted.)
  if (!Number.isFinite(t) || words > 120 || !allTyped(text) || ours(text) || /```|^\s*[[{<]/.test(text)) return
  const mark = markOf(text)
  for (const raw of String(text).replace(/\r\n?/g, '\n').replace(INVISIBLE, '').split(/(?<=[.!?])\s+|\n+/)) {
    const s = raw.replace(/^[-*•\d.)\s]+/, '').trim()
    const n = s.split(/\s+/).length
    if (n < 3 || n > 24 || s.length > 160 || !RULE.test(s) || TASK.test(s)) continue
    const kept = plain(s)
    if (kept && kept === s && !personal(s)) put(f.said, [t, s, mark]) // (with a key in it, it's no rule to keep)
  }
}

// ---------- What was said, cut short ----------
// A few of your messages from each conversation: the first, those where you put the agent right (by their
// words, or as you had just stopped it), and the last two; each with how the agent's words before it began.
// A long one is cut short, one with a key or a password in it (plain) isn't kept at all, and what was pasted
// in one is only marked as that (reportabout.js ownWords): it's someone else's words, or a program's.
export const FIX = /\b(?:no|not|never|still|again|undo|revert|wrong|why did you|why are you|i (?:said|asked|meant|only|told)|only|instead|broken?|fail(?:s|ed|ing)?|doesn['’]?t|didn['’]?t|isn['’]?t|wasn['’]?t|don['’]?t|put .{1,40} back|stop|actually|rather|without)\b/i
const FIXES = 6, LAST = 2, MINE = 260, THEIRS = 150
const HOME = os.homedir()
const short = (text, n) => {
  const kept = plain(text)
  return kept && clip(kept.slice(0, 3000).replace(INVISIBLE, '').split(HOME).join('~'), n)
}
export const listen = () => ({ first: null, fixes: [], last: [], stopped: false })
// (Told apart from others by how it begins, as the log has it: insights.js noteSent's marks.)
export const markOf = (text) => crypto.createHash('sha1').update(unpaste(text).replace(INVISIBLE, '').replace(/\s+/g, ' ').trim().slice(0, 80)).digest('hex').slice(0, 12)
// (One that's a paste from end to end: Bridge AI's own long messages reach an agent so, and what someone
// else wrote does too. It's read as yours, and no rule is made of it, nor of any that isn't plainly all typed
// by you: reportcheck.js.)
const ALL_PASTED = /^\s*<pasted_content\b[^<>\n]{0,200}>[\s\S]*<\/pasted_content\b[^<>\n]{0,200}>\s*$/
export function heard(h, t, text, before) {
  if (!Number.isFinite(t) || ours(text)) return
  const x = [t, text, before]
  if (!h.first) h.first = x
  else if ((h.stopped || FIX.test(String(text).slice(0, 400))) && h.fixes.length < FIXES) h.fixes.push(x)
  else { h.last.push(x); if (h.last.length > LAST) h.last.shift() }
  h.stopped = false
}
export const talkOf = (h) => [h.first, ...h.fixes, ...h.last].filter(Boolean).sort((a, b) => a[0] - b[0])
  .map(([t, text, before]) => { const all = ALL_PASTED.test(text); const s = plain(text) && short(ownWords(all ? unpaste(text) : text), MINE); return s && s !== PASTED && [t, s, (before && short(before, THEIRS)) || '', markOf(text), ...(all || !allTyped(text) ? [1] : [])] }).filter(Boolean)

// ---------- What stopped it ----------
// The error of a step that failed, when it's one the computer or the project has: the line as it was
// printed. An agent's own slip (an edit that didn't match, a failing test, a wrong flag) isn't one.
const WALL = /command not found|not recognized as an internal|EADDRINUSE|address already in use|ECONNREFUSED|connection refused|could not connect|permission denied|EACCES|cannot find module|no module named|not logged in|authentication (?:failed|required)|invalid credentials|could not read username|no space left|certificate has expired|unable to resolve host|could not resolve host/i
export function wall(f, t, out) {
  if (!Number.isFinite(t)) return
  const line = String(out || '').slice(0, 20_000).split('\n').find((l) => l.length < 400 && WALL.test(l))
  const kept = line && plain(line.replace(/^.*?(?:\(eval\)|bash|zsh|sh)(?::\s*(?:line\s*)?\d+)?:\s*/, ''))
  if (kept) put(f.walls, [t, clip(kept, 140)])
}
// Git's own line for each file it couldn't merge by itself.
export function conflicts(f, t, out) {
  if (!Number.isFinite(t)) return
  for (const m of String(out || '').matchAll(/^CONFLICT \([^)]*\): .*?\b(?:in|of) (\S.*?)(?: (?:left in tree|deleted in|added in).*)?\.?$/gm)) {
    const file = plain(clip(m[1], 200))
    if (file && !f.clash.some(([at, x]) => x === file && t - at < 3600000)) put(f.clash, [t, file])
  }
}
// A usage limit it ran into, and when it said that would be over.
export function limit(f, t, text) {
  if (!Number.isFinite(t)) return
  const hit = detectLimitOrOffline(text)
  if (hit?.kind !== 'limit') return
  const last = f.limits.at(-1)
  if (last && t < (last[2] || last[0] + 3600000)) return // (said again before it was over)
  const which = /hit your (.+?) limit/i.exec(text)?.[1]?.toLowerCase() || hit.window || null
  put(f.limits, [t, which && clip(which, 30), resetAt(text, t)])
}
// A question it stopped at, and your answer.
export function answered(f, asked, t, answers, out) {
  if (!Number.isFinite(t) || !asked?.at) return
  for (const q of asked.questions) {
    const a = answers && typeof answers[q] === 'string' ? answers[q] : new RegExp(`"${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*=\\s*"([^"]{1,200})"`).exec(String(out || ''))?.[1]
    if (a && plain(q) === q && plain(a) === a) put(f.asked, [asked.at, clip(q, 200), clip(a, 120), Math.max(0, t - asked.at)]) // (with a key in either, it's no answer to give for good)
  }
}
// Two logs of one conversation, as one.
export function join(a, b) {
  if (!b) return a
  for (const [k, v] of Object.entries(b.ctx || {})) { const c = a.ctx[k] ||= [0, 0]; c[0] += v[0]; c[1] += v[1] }
  for (const k of ['packed', 'asked', 'walls', 'clash', 'limits', 'said', 'talk']) a[k] = [...a[k], ...(b[k] || [])].sort((x, y) => x[0] - y[0])
  return a
}
export const copy = (f) => (f ? { ...f, ctx: Object.fromEntries(Object.entries(f.ctx || {}).map(([k, v]) => [k, [...v]])) } : null)
