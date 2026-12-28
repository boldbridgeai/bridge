// What Insights' findings (findings.js) go by, taken from an agent's own log as insights.js reads it,
// a line at a time and once: how much each reply read, when a conversation was compacted, the questions
// it stopped at and what you answered, errors of the computer's or the project's (never a test that
// failed), merge conflicts and the file each was in, usage limits, and what you said that reads as a
// standing rule. Kept with the rest of a conversation's numbers in insights/sessions.json, on this
// computer. At most so many of each, so one long log can't fill it.
//
// Words of yours and an agent's (what was said, asked and answered, an error's line, and the name of a file
// in conflict) are kept only
// while the record of your time is on, without the keys and passwords in them (plain), and Delete This
// Record deletes them for good (only: insights.js words). They're in no usage stats, no report and nothing
// shared.
import { resetAt } from '../shared/limitreset.js'
import { detectLimitOrOffline } from '../shared/router.js'
import { STEP_MS } from './usagesplit.js'
import { redactText } from './mcp.js'
import { secretInText } from './botattach.js'

const MOST = 60
const clip = (s, n) => { const x = String(s || '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x }
const slot = (t) => Math.floor(t / STEP_MS)

// ctx: five minutes -> [replies, tokens they read and wrote]; start: what the first reply read, less your
// message; packed: [time, before, after]; asked: [time, question, answer, how long it waited];
// walls: [time, the error]; clash: [time, file]; limits: [time, which, until]; said: [time, sentence].
export const nothing = () => ({ ctx: {}, start: null, packed: [], asked: [], walls: [], clash: [], limits: [], said: [] })
const put = (list, x) => { if (list.length < MOST) list.push(x) }

// ---------- Words that are kept ----------
// Without its keys, tokens and passwords (mcp.js's, as everywhere here); null when what's left still looks
// like it has one, or it says a password in words ("the password is …"): then none of it is kept.
const TELLS = /\b(?:pass\s?(?:word|code|phrase)|passwd|pwd|pin|secret|credentials?|api[ _-]?key|token|login)s?\b/i
const VALUE = /(?<![\w-])(?=[^\s"'“”]*\d)(?=[^\s"'“”]*[A-Za-z!@#$%^&*])[^\s"'“”]{6,}|\b\d{4,}\b/
export function plain(text) {
  const s = redactText(String(text || ''))
  return secretInText(s) || (TELLS.test(s) && VALUE.test(s)) ? null : s
}
const WORDS = ['said', 'asked', 'walls', 'clash']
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
const TASK = /\?$|^(?:ok|okay|thanks|yes|no)[.!,]?$/i
export function said(f, t, text) {
  const words = String(text).split(/\s+/).length
  if (!Number.isFinite(t) || words > 120 || /```|^\s*[[{<]/.test(text)) return
  for (const raw of String(text).split(/(?<=[.!?])\s+|\n+/)) {
    const s = raw.replace(/^[-*•\d.)\s]+/, '').trim()
    const n = s.split(/\s+/).length
    if (n < 3 || n > 24 || s.length > 160 || !RULE.test(s) || TASK.test(s)) continue
    const kept = plain(s)
    if (kept && kept === s) put(f.said, [t, s]) // (with a key in it, it's no rule to keep)
  }
}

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
  for (const k of ['packed', 'asked', 'walls', 'clash', 'limits', 'said']) a[k] = [...a[k], ...(b[k] || [])].sort((x, y) => x[0] - y[0])
  return a
}
export const copy = (f) => (f ? { ...f, ctx: Object.fromEntries(Object.entries(f.ctx || {}).map(([k, v]) => [k, [...v]])) } : null)
