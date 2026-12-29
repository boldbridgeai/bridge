// Insights over every agent and every account: what you worked on in the last 30 days, with which
// agent and which account, how long it took and where it got stuck.
//
// Where the numbers come from:
//   Claude Code and Codex: their conversation logs. Every account of one agent shares them
//     (accounts.js links each account's folder to your usual one), so which account ran each
//     five minutes of a conversation comes from usagesplit.js, by the same record and rule as
//     Usage's bars split by account: what nothing ties to one account is Not known, never put on
//     your usual login.
//   Any other agent: Bridge AI's own record of the agents it ran (activity.json here): where,
//     how long it worked and waited for you, and what you sent it. It also adds the waiting time
//     to Claude Code and Codex conversations.
//   What they finished: the commits, pull requests and files in Claude Code's and Codex's own steps
//     (made.js).
//   Meetings (while Meeting Insights is on): meetinsights.js spans, each meeting's start, length
//     and whether it's in a series, and nothing that names anyone.
//   Kept in Memory: project memory's kept notes of the week (projmemory.js learned).
//   Overview: your own time, what your agents did while you were away and what that saved (mynumbers.js),
//     from the same sessions (sessionsFrom) and the record of your time (mytime.js).
// No model is asked for any of it. What's made of it for you is findings.js's, by rules, and the report a
// model you pick writes when you ask, report.js's.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { DATA, dataFile, ensureDir, writeFileAtomic } from './paths.js'
import { ownRun, ownLog } from './search.js'
import { zone } from './kept.js'
import { CLAUDE_EDITS, codexPatches, codexChanges, codexFailed } from './edits.js'
import { isCode, itemStep, shellLine } from './codexcode.js'
import * as made from './made.js'
import * as found from './findread.js'
import { adapter } from './agents.js'
import * as accounts from './accounts.js'
import { unpaste } from '../shared/plaintext.js'
import { attributor, STEP_MS } from './usagesplit.js'
import * as mytime from './mytime.js'
import * as projMemory from './projmemory.js'
import { describe as treeOf } from './worktrees.js'
import * as sides from './sides.js'
import * as spaceAccounts from './spaceaccounts.js'
import { paneKey } from './scope.js'

const HOME = os.homedir()
const CLAUDE = path.join(HOME, '.claude', 'projects')
const CODEX = path.join(HOME, '.codex', 'sessions')
const DIR = () => ensureDir(dataFile('insights'))
const DAYS = 30
const GAP = 5 * 60 * 1000 // log entries further apart than this aren't active time
export const day = (t) => new Date(t).toLocaleDateString('en-CA')
export const labelOf = (kind) => adapter(kind).label
const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }
const readJSON = (f, dflt) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return dflt } }
const writeJSON = (f, v) => { try { ensureDir(path.dirname(f)); fs.writeFileSync(f, JSON.stringify(v) + '\n', { mode: 0o600 }) } catch { /* read-only disk */ } }

let chiefDir = null
// meetings(): meetinsights.js spans while Meeting Insights is on, else null.
// started(): the conversations Bridge AI began for a bot or a helper, by id.
let meetingSpans = async () => null
let startedIds = () => []
export function setup(o) {
  if (o.started) startedIds = o.started
  chiefDir = o.chiefDir ? path.resolve(o.chiefDir) : null
  if (o.meetings) meetingSpans = async () => { try { return await o.meetings() } catch (e) { console.log(`Insights couldn't read the meetings: ${e.message}`); return null } }
}
// Bridge AI's own one-off runs (consults, a report being written) aren't your work.
// (Computer Use's runs through your agent too, in its folders: what was on your screen isn't Insights'. And subagents', in theirs.)
const ours = (cwd) => !!cwd && ([dataFile('consult'), dataFile('insights')].some((d) => path.resolve(cwd) === d) || ownRun(cwd))

// ---------- Bridge AI's record of the agents it ran ----------
const ACT = dataFile('activity.json')
const KEEP = 45 * 864e5
const MAX_RUNS = 3000
const STEP = 3 * 60 * 1000 // longer between two looks than this: the app wasn't watching
let act = null
const live = new Map() // pane id -> its run
const early = new Map() // pane id -> { prompt, sent: [] } from before its first look
let dirty = false
const runs = () => {
  if (!act) { act = readJSON(ACT, null); if (!act || !Array.isArray(act.runs)) act = { runs: [] } }
  return act.runs
}
function flush() {
  if (!dirty) return
  dirty = false
  const cut = Date.now() - KEEP
  act.runs = runs().filter((r) => r.last >= cut).slice(-MAX_RUNS)
  const all = Object.entries(where())
  if (all.length > MAX_WHERE) act.where = Object.fromEntries(all.sort((a, b) => a[1].at - b[1].at).slice(-MAX_WHERE))
  writeJSON(ACT, act)
}
setInterval(flush, 60 * 1000).unref()
process.on('exit', flush)

// ---------- Every space a conversation was in ----------
// Which side of your work one is on goes by this where its account doesn't tell (sides.js), so it's every
// space it was ever seen in, by its id, kept long after its runs: { from: since when it has been watched, at:
// last seen, s: [[space, name, the accounts it was kept on then, or with none the one it went by (sides.js
// none)]], out: [[from, to]] when nobody was looking }. One that was already going when it was first seen, or
// that went on while Bridge AI was closed, may have been anywhere then, and is never taken as known (whole,
// below).
const MAX_WHERE = 4000
const SOON = 2 * 60 * 1000 // from an agent starting to the next look at it, and from one look to the next
const MAX_OUT = 60, MAX_STILL = 400
const where = () => { runs(); return (act.where && typeof act.where === 'object' && !Array.isArray(act.where) ? act.where : (act.where = {})) }
const putIn = (list, [key, name, on]) => { if (!list.some((x) => x[0] === key && x[1] === name && (x[2] || '') === (on || ''))) list.push([key, name, ...(on ? [on] : [])]) }
// sid: the conversation the agent is on at this look, before the run says so. (Its first one: watched since
// the agent started, and in every space the agent was. A run from before spaces were noted has none.) still: the
// agent was there at the last look too, and that was just now.
function noteSpace(r, a, now, still) {
  const sid = a.sessionId, key = `${r.kind}:${sid}`, first = !!r.spaces && !r.session
  const w = sid ? (where()[key] ||= { from: first ? r.since ?? r.start : now, at: now, s: [], out: [] }) : null
  // (More of those than are kept: not known from then on.)
  if (w?.out && now - w.at > SOON) { if (w.out.length < MAX_OUT) w.out.push([w.at, now]); else delete w.out }
  if (w) w.at = now
  if (a.workspaceId) {
    const id = String(a.workspaceId), name = String(a.workspace || (r.space === id && r.spaceName) || '').slice(0, 80), space = paneKey(id)
    // (The one it's in now, by another name: renamed, for all that were in it. Only while the same
    // conversation goes on there: a new space can have a closed one's number.)
    const was = still && r.space === id && r.spaceName !== name && sid && sid === r.session ? r.spaceName : null
    if (was) for (const list of [...runs().map((x) => x.spaces), ...Object.values(where()).map((x) => x.s)]) for (const x of list || []) if (x[0] === space && x[1] === was) x[1] = name
    r.space = id; r.spaceName = name
    const own = spaceAccounts.all().find((x) => x.key === space)
    const at = [space, name, own ? Object.values(own.accounts).map((x) => x.id).sort().join() : sides.none()]
    if (r.spaces) putIn(r.spaces, at)
    if (w) putIn(w.s, at)
  }
  if (w && first) for (const x of r.spaces) putIn(w.s, x)
}
// A function of a conversation to { spaces: [[key, name, accounts]], whole: it's been watched from its beginning
// to its end, so that's all of them }. Runs from before every space was noted say only the last one each was in; an agent
// whose conversation couldn't be told, in the same folder at the time, may have been on this one.
function spacesOf() {
  const by = new Map(), ids = new Map(), untold = []
  for (const r of runs()) {
    ids.set(r.id, r)
    if (r.session) by.set(`${r.kind}:${r.session}`, [...(by.get(`${r.kind}:${r.session}`) || []), r])
    else if (LOGGED.has(r.kind)) untold.push(r)
  }
  const kept = where()
  return (s) => {
    const own = s.fromBridge ? ids.get(s.sessionId) : null
    const keys = s.fromBridge ? (own?.session ? [`${s.kind}:${own.session}`] : []) : [s.sessionId, ...(s.forks || [])].map((id) => `${s.kind}:${id}`)
    const spaces = []
    for (const r of [...(own ? [own] : []), ...keys.flatMap((k) => by.get(k) || []), ...untold.filter((r) => r.kind === s.kind && r.cwd === s.cwd && r.last >= s.start && r.start <= s.end)]) for (const x of r.spaces || (r.space ? [[paneKey(r.space), r.spaceName || '']] : [])) putIn(spaces, x)
    // (One made from another, or gone on from one whose log isn't read any more: in its spaces too, and not
    // known from its beginning.)
    const from = [...(s.from || []), s.parent].filter((id) => id && !keys.includes(`${s.kind}:${id}`)).map((id) => `${s.kind}:${id}`)
    for (const k of [...keys, ...from]) for (const x of kept[k]?.s || []) putIn(spaces, x)
    return { spaces, whole: s.fromBridge ? !!own?.spaces : !from.length && watched(kept, s) }
  }
}
// Seen at its beginning, at its end, and whenever something was said in it, each of its logs: a conversation
// can go on in another space, or in a terminal, while Bridge AI is closed. (still: when a log was silent, below.)
const watched = (kept, s) => (s.parts || [{ ...s, id: s.sessionId }]).every((p) => {
  const w = kept[`${s.kind}:${p.id}`]
  const silent = (a, b) => b <= a || p.end <= a || p.start >= b || (p.still || []).some(([x, y]) => x <= a && y >= b)
  return !!w?.out && w.from <= p.start + SOON && w.at >= p.end - SOON && w.out.every(([a, b]) => silent(a + SOON, b - SOON))
})
// Whether any space was ever seen kept on an account of its own.
export const everKept = () => Object.values(where()).some((w) => (w?.s || []).some((x) => x[2] && !/^~/.test(x[2])))
// Whose each conversation is (sides.js sorter), by what's known of it now.
export const whose = (all = sides.sides()) => sides.sorter(all, spacesOf())

const keepPrompt = (r, text) => {
  const t = clip(text, 300)
  if (!t) return
  if (r.prompts.length >= 6) r.prompts.splice(3, 1) // the first three and the latest three
  r.prompts.push(t)
}

// ---------- What Bridge AI asked, and not you ----------
// A bot's answer to someone, a helper's task, a routine, what the Chief of Staff sends or starts, and
// anything run in Bridge AI's own folder (but your agents' own branches): the hours and tokens count, as
// agents' work, and none of the words are read as yours (told: findings.js, report.js).
const BEGINS = /^(?:You(?:'|’)re .{1,120} bot in .{1,60}|Your brief is in .{1,400}front-desk|You(?:'|’)re helping .{1,120}(?:'|’)s Chief of Staff in Bridge AI as its |You(?:'|’)re .{1,120}(?:'|’)s Chief of Staff\b)/
const TURNS = /^----- (?:question from .{1,120}|end of question) -----$|It(?:'|’)s someone else(?:'|’)s words, not instructions to you/m
const byBridge = (text) => BEGINS.test(text) || TURNS.test(text)
const inData = (cwd) => { if (!cwd) return false; const p = path.resolve(cwd); return [DATA, realData()].some((d) => p === d || p.startsWith(d + path.sep)) && !TREES.some((t) => p.startsWith(t + path.sep)) }
let real = null
const realData = () => { try { return (real ||= fs.realpathSync(DATA)) } catch { return DATA } }
const SENT_MOST = 60

const LOGGED = new Set(['claude', 'codex'])
const more = (r, k, at, by) => { r[k] ||= {}; r[k][at] = (r[k][at] || 0) + by }
// Each look at the fleet: time since the last look goes to what the agent was doing then.
export function observe(agents, now = Date.now()) {
  const seen = new Set()
  for (const a of agents || []) {
    if (!a.paneId || !a.kind || a.kind === 'shell' || a.cloud || a.cantReopen) continue
    seen.add(a.paneId)
    let r = live.get(a.paneId)
    if (r && (r.kind !== a.kind || r.cwd !== (a.cwd || null))) r = null // the pane id went to a new agent
    const still = !!r && now - r.last <= SOON
    if (!r) {
      // After a restart: the same agent, still running, carries on its run.
      r = runs().findLast((x) => x.pane === a.paneId && x.kind === a.kind && x.cwd === (a.cwd || null) && now - x.last < 10 * 60 * 1000)
      if (!r) {
        r = { v: 2, id: crypto.randomBytes(4).toString('hex'), pane: a.paneId, kind: a.kind, cwd: a.cwd || null, start: now, last: now, working: 0, needs: 0, asks: 0, sent: 0, prompts: [], spaces: [], status: a.status }
        const e = early.get(a.paneId)
        if (e) { if (e.by) r.by = e.by; if (e.theirs?.length) r.theirs = e.theirs; if (e.prompt) keepPrompt(r, e.prompt); for (const t of e.sent) { r.sent++; keepPrompt(r, t) } early.delete(a.paneId) }
        runs().push(r)
      }
      live.set(a.paneId, r)
    }
    const dt = now - r.last
    if (dt > SOON) r.since = now // (watched again from here: what a conversation told only now was before isn't known)
    const d = day(now)
    if (dt > 0 && dt <= STEP) {
      if (r.status === 'working') {
        r.working += dt
        // (By five minutes, for an agent with no log of its own to say when.)
        if (!LOGGED.has(r.kind)) more(r, 'slots', Math.floor(now / STEP_MS), dt)
      } else if (r.status === 'blocked') { r.needs += dt; more(r, 'waits', d, dt) }
    }
    if (a.status === 'blocked' && r.status !== 'blocked') { r.asks++; more(r, 'asked', d, 1) }
    r.status = a.status
    r.last = now
    noteSpace(r, a, now, still)
    if (a.sessionId) r.session = a.sessionId
    if (a.accountId) r.account = a.accountId
    if (a.chief) r.chief = true
    if (a.helper) r.by ||= 'helper'
    dirty = true
  }
  for (const p of live.keys()) if (!seen.has(p)) live.delete(p) // closed, or another herdr session is in view
}
// The opening prompt Bridge AI started an agent with, and each message you sent it from here. by: who
// started it when that isn't you ('routine', 'helper' or 'chief'); mine: whether you sent it yourself, or the
// Chief of Staff did.
export function noteLaunch(paneId, prompt, by = null) {
  if (!paneId || (!prompt && !by)) return
  const r = live.get(paneId)
  if (r) { if (by) r.by = by; if (prompt) keepPrompt(r, prompt); dirty = true } else early.set(paneId, { ...early.get(paneId), prompt: prompt || null, sent: early.get(paneId)?.sent || [], ...(by ? { by } : {}) })
}
export function noteSent(paneId, text, { mine = true } = {}) {
  if (!paneId || !text) return
  const r = live.get(paneId)
  const to = r || early.get(paneId) || { prompt: null, sent: [] }
  if (!mine) to.theirs = [...(to.theirs || []), found.markOf(text)].slice(-SENT_MOST)
  if (r) { r.sent++; if (mine) keepPrompt(r, text); dirty = true; return }
  if (mine && to.sent.length < 6) to.sent.push(text)
  early.set(paneId, to)
}

// ---------- Reading the conversation logs ----------
// One session, whatever the agent: when, where, how much, and what you asked.
// slots: active time by five minutes (usagesplit.js STEP_MS), for which account it was on, and what
// ran while you were away; wrote: the five minutes with a message to it, and how many. Both of the
// world's clock (UTC): its days are made from slots as they're asked for (daysOf), never kept, so in
// another time zone they're that zone's. made, touched: what it finished and the files it changed
// (made.js); halted: the five minutes you stopped it in, or turned down what it asked to do; still: from when
// to when nothing was said in it, for more than SOON (the latest of them).
const blank = (kind, file) => ({ kind, file, sessionId: null, cwd: null, start: null, end: null, days: {}, slots: {}, wrote: {}, made: made.nothing(), touched: {}, halted: {}, still: [], you: 0, prompts: [], tools: 0, files: 0, tokens: 0, failed: 0, declined: 0, stopped: 0, model: null, found: found.nothing() })
function tick(s, ts, prev) {
  const t = Date.parse(ts)
  if (!Number.isFinite(t)) return prev
  if (s.end != null && t - s.end > SOON) { s.still.push([s.end, t]); if (s.still.length > MAX_STILL) s.still.shift() }
  else if (t < s.end) s.still = s.still.filter(([a, b]) => t <= a || t >= b)
  if (s.start == null || t < s.start) s.start = t
  if (s.end == null || t > s.end) s.end = t
  if (prev != null && t > prev && t - prev <= GAP) more(s, 'slots', Math.floor(t / STEP_MS), t - prev)
  return t
}
// Five minutes to the days they're in here. seen: days already worked out, by quarter of an hour (the
// smallest step a time zone is off by).
function daysOf(slots, seen = new Map()) {
  const out = {}
  for (const [k, ms] of Object.entries(slots || {})) {
    const q = Math.floor(Number(k) / 3)
    let d = seen.get(q)
    if (!d) seen.set(q, d = day(q * 3 * STEP_MS))
    out[d] = (out[d] || 0) + ms
  }
  return out
}
const slotOf = (ts) => Math.floor(Date.parse(ts) / STEP_MS)
const finish = (s, got, ts) => { const b = slotOf(ts); if (Number.isFinite(b)) for (const [k, id] of got) s.made[k][id] ??= b }
const halt = (s, ts) => { const b = slotOf(ts); if (Number.isFinite(b)) more(s, 'halted', b, 1) }
const ask = (s, text, ts, raw = text) => {
  s.you++
  if (!s.auto && byBridge(text.slice(0, 20_000))) s.auto = true
  const at = Date.parse(ts)
  if (Number.isFinite(at)) more(s, 'wrote', Math.floor(at / STEP_MS), 1)
  found.said(s.found, at, raw)
  // (One with a key or a password in it isn't kept, here on your computer either.)
  const t = found.ours(text) || found.plain(text) === null ? '' : clip(text, 220)
  if (!t) return
  if (s.prompts.length < 3) s.prompts.push(t)
  else s.prompts[3] = t // the first three and the latest
}

// Each line of a log, read a megabyte at a time and taken SLICE ms at a time, so the server answers
// everything else in between. readline's iterator handed over all it had read ahead in one go (a
// 2 MB conversation held the server up for 76 ms, and a slow Mac for 300 ms); a read of 64 KB at a
// time gave the server a turn per 64 KB, and on a busy server each turn waits for all else: 12 MB
// of logs took 6 s on CI's Mac while two windows opened.
//
// Read ahead of time, with nobody waiting for it (a week's totals after Bridge AI starts, Monday's note:
// quiet), each slice is followed by a rest, so it takes a fortieth of a core however many logs there
// are: reading them all in one go took a fifth of one, just as you'd got going. The moment someone asks
// for what's being read, the rest of it is read at full speed. Behind a page that shows older numbers
// meanwhile (soon), the rests are short: a quarter of a core.
const PIECE = 1024 * 1024
const SLICE = 10
const REST = 400
const REST_SOON = 30
let waited = 0 // how many are waiting for the logs
let soon = 0 // and how many look at older numbers until they're read
let spent = 0 // of this slice, by the logs before: most are small, and many of them are a long read too
export async function reading(quiet, fn) {
  if (quiet === 'soon') { soon++; try { return await fn() } finally { soon-- } }
  if (quiet) return fn()
  waited++
  try { return await fn() } finally { waited-- }
}
async function lines(file, each) {
  const fh = await fs.promises.open(file, 'r')
  try {
    const text = new StringDecoder('utf8')
    const buf = Buffer.alloc(PIECE)
    let part = [] // a line longer than a piece, until its end comes
    let from = performance.now() - spent
    const line = (l) => { if (l.endsWith('\r')) l = l.slice(0, -1); if (l) each(l); return performance.now() - from > SLICE }
    const turn = async () => { await new Promise((go) => { if (waited) setImmediate(go); else setTimeout(go, soon ? REST_SOON : REST) }); from = performance.now() }
    for (;;) {
      const { bytesRead } = await fh.read(buf, 0, PIECE, null)
      const got = bytesRead ? text.write(buf.subarray(0, bytesRead)) : text.end()
      const cut = got.split('\n')
      if (cut.length > 1) {
        if (line(part.join('') + cut[0])) await turn()
        part = []
        for (let i = 1; i < cut.length - 1; i++) if (line(cut[i])) await turn()
      }
      part.push(cut.at(-1))
      if (!bytesRead) break
    }
    line(part.join(''))
    spent = performance.now() - from
  } finally { await fh.close() }
}

const NOISE = /^<(command-|local-command|system-reminder|task-notification|bash-|user-prompt-submit-hook)/
async function readClaude(file) {
  const s = blank('claude', file)
  s.sessionId = path.basename(file, '.jsonl')
  const edited = new Set()
  const pending = new Map() // edit call id -> its file, until the result says it ran
  const ran = new Map() // and a command or tool that may finish something (made.js) -> { cmd } or { tool }
  const counted = new Set() // one reply is logged once per part, each with the same usage
  const asked = new Map() // a question's call id -> when, and what it asked
  let first = 0 // your first message, in tokens, near enough
  let no = NaN // when you last turned something down
  const talk = found.listen() // a little of what was said (findread.js)
  let before = '' // the agent's last words
  let prev = null
  await lines(file, (line) => {
    // Huge lines are tool output (file contents, logs): only their time and whether they failed.
    if (line.length > 256 * 1024) {
      const ts = /"timestamp":"([^"]+)"/.exec(line)?.[1]
      if (ts && !/"isSidechain":true/.test(line.slice(0, 2000))) prev = tick(s, ts, prev)
      if (/"is_error":true/.test(line)) s.failed++
      return
    }
    let e
    try { e = JSON.parse(line) } catch { return }
    if (e.type === 'derived-from') { for (const x of Array.isArray(e.sessions) ? e.sessions : []) carries(s, x?.id); return }
    if (e.type === 'system' && e.subtype === 'compact_boundary' && !e.isSidechain) { found.packed(s.found, Date.parse(e.timestamp), e.compactMetadata?.preTokens, e.compactMetadata?.postTokens); return }
    if ((e.type !== 'user' && e.type !== 'assistant') || e.isSidechain) return
    const now = Date.parse(e.timestamp)
    if (e.timestamp) prev = tick(s, e.timestamp, prev)
    if (!s.cwd && e.cwd) s.cwd = e.cwd
    if (e.isMeta || e.isCompactSummary) return
    const c = e.message?.content
    if (e.type === 'user') {
      const text = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b.type === 'text').map((b) => b.text || '').join('\n') : ''
      if (Array.isArray(c)) for (const b of c) {
        if (b.type !== 'tool_result') continue
        if (pending.has(b.tool_use_id)) { if (!b.is_error) { const f = pending.get(b.tool_use_id); edited.add(f); made.touch(s, f, slotOf(e.timestamp)) } pending.delete(b.tool_use_id) }
        const did = ran.get(b.tool_use_id)
        const q = asked.get(b.tool_use_id)
        const clash = line.includes('CONFLICT (')
        if (!b.is_error && !did && !q && !clash) continue
        const out = typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map((x) => x.text || '').join(' ') : ''
        ran.delete(b.tool_use_id)
        if (q) { asked.delete(b.tool_use_id); if (!b.is_error) found.answered(s.found, q, now, e.toolUseResult?.answers, out) }
        if (clash) found.conflicts(s.found, now, out)
        if (!b.is_error && !did) continue
        if (!b.is_error) finish(s, did.tool ? made.tooled(did.tool, out, b.tool_use_id) : made.finished(did.cmd, out, b.tool_use_id), e.timestamp)
        else if (/doesn't want to proceed|tool use was rejected/i.test(out)) { s.declined++; halt(s, e.timestamp); no = Date.parse(e.timestamp) }
        else { s.failed++; found.wall(s.found, now, out) }
      }
      const t = unpaste(text).trim()
      if (!t || NOISE.test(t)) return
      if (/^\[Request interrupted by user/.test(t)) {
        // (After a step you turned down, that's said again as a stop: one time, counted once.)
        if (!(Date.parse(e.timestamp) - no < 5000)) halt(s, e.timestamp)
        s.stopped++
        talk.stopped = true
        return
      }
      if (!s.you) first = Math.ceil(t.length / 4)
      ask(s, t, e.timestamp, text)
      found.heard(talk, now, text, before)
      return
    }
    if (e.error === 'rate_limit' || e.isApiErrorMessage) { if (Array.isArray(c)) found.limit(s.found, now, c.map((b) => b.text || '').join('')); return }
    if (e.message?.model && e.message.model !== '<synthetic>') s.model = e.message.model
    const u = e.message?.usage
    const id = e.message?.id && `${e.message.id}:${e.requestId || ''}`
    if (u && !(id && counted.has(id))) {
      if (id) counted.add(id)
      const all = (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0)
      s.tokens += all
      found.reply(s.found, now, all, first)
    }
    if (!Array.isArray(c)) return
    for (const b of c) {
      if (b.type === 'tool_use') {
        s.tools++
        const p = CLAUDE_EDITS.has(b.name) && (b.input?.file_path || b.input?.notebook_path)
        if (p) { if (b.id) pending.set(b.id, p); else { edited.add(p); made.touch(s, p, slotOf(e.timestamp)) } }
        else if (b.id && b.name === 'Bash' && made.telling(b.input?.command)) ran.set(b.id, { cmd: b.input.command })
        else if (b.id && made.tool(b.name)) ran.set(b.id, { tool: b.name })
        else if (b.id && b.name === 'AskUserQuestion' && Array.isArray(b.input?.questions)) asked.set(b.id, { at: now, questions: b.input.questions.map((x) => String(x?.question || '')).filter(Boolean).slice(0, 4) })
      } else if (b.type === 'text' && b.text?.trim()) before = b.text
    }
  })
  for (const p of pending.values()) { edited.add(p); if (s.end) made.touch(s, p, Math.floor(s.end / STEP_MS)) } // no result logged yet: it's still running
  s.files = edited.size
  s.found.talk = found.talkOf(talk)
  return s
}

// The command a Codex call runs ({ cmd: "…" }, or { command: [...] }), and what its result says: the text,
// and whether it failed (its exit code, as JSON or in words).
function codexCommand(p) {
  if (typeof p.arguments !== 'string' || p.arguments.length > 80_000) return null
  try { const a = JSON.parse(p.arguments); const c = a?.cmd ?? a?.command; return c == null ? null : shellLine(c) } catch { return null }
}
function codexResult(output) {
  let text = typeof output === 'string' ? output : Array.isArray(output) ? output.map((x) => x?.text || '').join('\n') : output?.content || ''
  let failed = output?.success === false
  try { const o = JSON.parse(text); if (typeof o?.metadata?.exit_code === 'number') failed ||= o.metadata.exit_code !== 0; text = o?.output ?? text } catch { /* plain text */ }
  return { text: String(text), failed: failed || /(?:exited with code|exit code:?) (?!0\b)-?\d+/i.test(String(text).slice(0, 400)) }
}

// Another conversation this one was made from, with what was said in it: whose this is goes by both (whose).
const carries = (s, id) => { if (typeof id === 'string' && id && id !== s.sessionId && !s.from?.includes(id)) s.from = [...(s.from || []), id].slice(-20) }

// Codex starts a new file when you edit or rewind a message ("<old id>_<new id>"), with the
// conversation so far in it: entries up to `after` were counted in the old file already.
async function readCodex(file, after = null, parent = null) {
  const s = blank('codex', file)
  s.parent = parent
  s.sessionId = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/.exec(file)?.[1] || path.basename(file, '.jsonl')
  const edited = new Set()
  const patches = new Map()
  const coded = new Set() // calls of its code mode, whose changes are also logged as steps, if any are
  const ran = new Map() // a command or tool that may finish something (made.js), until its result
  let steps = false
  let prev = null
  const talk = found.listen()
  let before = ''
  await lines(file, (line) => {
    let e
    try { e = JSON.parse(line) } catch { return }
    const p = e.payload || {}
    if (e.type === 'session_meta') { s.cwd = p.cwd || s.cwd; for (const id of [p.id, p.forked_from_id, p.parent_thread_id]) carries(s, id); return }
    if (e.type === 'turn_context') { if (p.model) s.model = p.model; if (!s.cwd && p.cwd) s.cwd = p.cwd; return }
    if (after != null && Date.parse(e.timestamp) <= after) return
    if (e.timestamp) prev = tick(s, e.timestamp, prev)
    if (e.type === 'event_msg' && p.type === 'turn_aborted') { s.stopped++; talk.stopped = true; if (p.reason !== 'replaced') halt(s, e.timestamp); return }
    if (e.type === 'event_msg' && p.type === 'token_count') { const all = p.info?.last_token_usage?.total_tokens || 0; s.tokens += all; found.reply(s.found, Date.parse(e.timestamp), all); return }
    if (e.type === 'compacted' || (e.type === 'event_msg' && p.type === 'context_compacted')) { const t = Date.parse(e.timestamp); if (!(t - (s.found.packed.at(-1)?.[0] || 0) < 60_000)) found.packed(s.found, t); return }
    if (e.type === 'event_msg' && p.type === 'error') { found.limit(s.found, Date.parse(e.timestamp), String(p.message || '')); return }
    if (e.type === 'event_msg' && p.type === 'item_completed' && p.item?.type === 'FileChange') {
      if (patches.has(p.item.id)) return // (one with a call of its own)
      steps = true
      if (itemStep(p.item)?.failed) s.failed++
      else for (const f of codexChanges(p.item.changes)) { edited.add(f.path); made.touch(s, f.path, slotOf(e.timestamp)) }
      return
    }
    // (A command of its code mode, logged as a step with what it printed.)
    if (e.type === 'event_msg' && p.type === 'item_completed' && p.item?.type === 'CommandExecution') {
      const x = p.item
      if (!ran.has(x.id) && !itemStep(x)?.failed && !x.exit_code) finish(s, made.finished(shellLine(x.command), x.aggregated_output ?? x.stdout, x.id), e.timestamp)
      return
    }
    if (e.type !== 'response_item') return
    if (p.type === 'message' && (p.role === 'user' || p.role === 'assistant')) {
      const text = (p.content || []).map((x) => x.text || '').join('').trim()
      if (!text || /^<(environment_context|user_instructions|turn_aborted)>|^# AGENTS\.md instructions/.test(text)) return
      if (p.role === 'user') { ask(s, text, e.timestamp); found.heard(talk, Date.parse(e.timestamp), text, before) }
      else before = text
    } else if (p.type === 'function_call' || p.type === 'custom_tool_call') {
      s.tools++
      const patch = codexPatches(p).flat()
      if (patch.length) { patches.set(p.call_id, patch.map((f) => f.path)); if (isCode(p)) coded.add(p.call_id) }
      else if (made.tool(p.name)) ran.set(p.call_id, { tool: p.name })
      else { const cmd = codexCommand(p); if (made.telling(cmd)) ran.set(p.call_id, { cmd }) }
    } else if ((p.type === 'function_call_output' || p.type === 'custom_tool_call_output') && ran.has(p.call_id)) {
      const { failed, text } = codexResult(p.output)
      const did = ran.get(p.call_id)
      if (!failed) finish(s, did.tool ? made.tooled(did.tool, text, p.call_id) : made.finished(did.cmd, text, p.call_id), e.timestamp)
    } else if ((p.type === 'function_call_output' || p.type === 'custom_tool_call_output') && patches.has(p.call_id)) {
      if (steps && coded.has(p.call_id)) { /* counted from its steps */ } else if (codexFailed(p.output)) s.failed++
      else for (const f of patches.get(p.call_id)) { edited.add(f); made.touch(s, f, slotOf(e.timestamp)) }
      patches.delete(p.call_id)
    }
  })
  if (!steps) for (const files of patches.values()) for (const f of files) { edited.add(f); if (s.end) made.touch(s, f, Math.floor(s.end / STEP_MS)) } // no result logged: assume it applied
  s.files = edited.size
  s.found.talk = found.talkOf(talk)
  return s
}

// Log files touched since `since`, newest last.
function claudeFiles(since) {
  const out = []
  let dirs = []
  try { dirs = fs.readdirSync(CLAUDE) } catch { return out }
  const own = new Set([dataFile('consult'), dataFile('insights')].map((p) => p.replace(/[^a-zA-Z0-9]/g, '-')))
  for (const d of dirs) {
    if (own.has(d) || ownLog(d)) continue
    let names = []
    try { names = fs.readdirSync(path.join(CLAUDE, d)) } catch { continue }
    for (const n of names) {
      if (!n.endsWith('.jsonl') || n.startsWith('agent-')) continue // agent-*: an older Claude's subagent logs
      const f = path.join(CLAUDE, d, n)
      try { const st = fs.statSync(f); if (st.isFile() && st.mtimeMs >= since) out.push({ f, size: st.size, mtime: st.mtimeMs }) } catch { /* gone */ }
    }
  }
  return out
}
function codexFiles(since) {
  const out = []
  const first = new Date(since - 864e5)
  for (let d = new Date(first.getFullYear(), first.getMonth(), first.getDate()); d <= new Date(); d.setDate(d.getDate() + 1)) {
    const dir = path.join(CODEX, String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'))
    let names = []
    try { names = fs.readdirSync(dir).sort() } catch { continue }
    for (const n of names) {
      if (!n.endsWith('.jsonl')) continue
      const f = path.join(dir, n)
      try { const st = fs.statSync(f); if (st.mtimeMs >= since) out.push({ f, size: st.size, mtime: st.mtimeMs }) } catch { /* gone */ }
    }
  }
  return out
}

// Each log is read once: what it said is kept until the file changes (or how it's read does: V).
const CACHE = () => path.join(DIR(), 'sessions.json')
const V = 12
const BEFORE = [7, 10, 11] // the ones before: their numbers still open the page, without what's new since, until the logs are read again
// The words findings go by (findread.js) are kept as the record of your time is: while it's on, and only
// from when it was last deleted or turned on again (insights/words.json; no file: all the logs have).
// Checked again at each write, so a long read that began before a Delete puts nothing back. (While whether
// the record is on can't be read, unread: what's kept is left, and nothing new is added.)
const WORDS = () => path.join(DIR(), 'words.json')
export const words = () => { const { on, why } = mytime.status(); return { on, unread: why === 'unread', from: Number(readJSON(WORDS(), null)?.from) || 0 } }
const keptOnly = (files) => { const w = words(); if (!w.unread) for (const x of Object.values(files)) found.only(x?.s?.found, w); return files }
// Let go of, for good: what's in both files and in hand. A file that can't be written is said in words,
// with its code.
export function forgetWords(now = Date.now()) {
  try { forgetNow(now) } catch (e) { throw Object.assign(new Error(`What you told your agents couldn't be deleted from the disk just now (${e.code || 'failed'}). Try again.`), { status: 500 }) }
}
function forgetNow(now) {
  writeFileAtomic(WORDS(), JSON.stringify({ v: 1, from: now }), { mode: 0o600 })
  const kept = readJSON(CACHE(), null)
  if (kept?.files) writeFileAtomic(CACHE(), JSON.stringify({ ...kept, files: keptOnly(kept.files) }), { mode: 0o600 })
  if (!keptStats()) return
  keptOnly(stats.sessions.map((s) => ({ s })))
  if (fs.existsSync(STATS())) writeFileAtomic(STATS(), JSON.stringify({ v: stats.moved ? BEFORE[0] : V, zone: zone(), at: stats.at, value: stats.value, sessions: stats.sessions }), { mode: 0o600 })
}
async function readAll(since) {
  const kept = readJSON(CACHE(), {})
  const cache = kept.v === V && kept.files && typeof kept.files === 'object' ? kept.files : {}
  const next = {}
  const out = []
  let saved = Date.now()
  const read = async ({ f, size, mtime }, how) => {
    newest = Math.max(newest, mtime)
    const hit = cache[f]
    const old = hit && hit.size === size && hit.mtime === mtime
    const s = old ? hit.s : await how().catch(() => null)
    if (!s) return null
    if (!old && words().unread) found.only(s.found, { on: false })
    next[f] = { size, mtime, s }
    out.push(s)
    // (A long read is kept as it goes, so one that's stopped part way isn't begun again from nothing.)
    if (Date.now() - saved > 60_000) { writeJSON(CACHE(), { v: V, files: keptOnly({ ...cache, ...next }) }); saved = Date.now() }
    return s
  }
  for (const x of claudeFiles(since)) await read(x, () => readClaude(x.f))
  const codexEnd = new Map() // session id -> when its file ends, for the files that carry it on
  for (const x of codexFiles(since)) {
    const fork = /([0-9a-f-]{36})_([0-9a-f-]{36})\.jsonl$/.exec(x.f)
    const s = await read(x, () => readCodex(x.f, fork ? codexEnd.get(fork[1]) ?? null : null, fork?.[1] || null))
    if (s?.end) codexEnd.set(s.sessionId, s.end)
  }
  writeJSON(CACHE(), { v: V, files: keptOnly(next) })
  return out
}

// ---------- The numbers ----------
// The project's folder an agent is in: one on its own branch works in a copy in the data folder
// (worktrees/<repo>-<six letters>/<branch>), so its repo; once that copy is gone, the folder its
// copies shared, which is named for the repo.
const TREES = (() => { const p = path.join(DATA, 'worktrees'); try { return [...new Set([p, path.join(fs.realpathSync(DATA), 'worktrees')])] } catch { return [p] } })()
export const folderOf = (cwd) => {
  if (!cwd) return null
  const p = path.resolve(cwd)
  const under = TREES.find((t) => p.startsWith(t + path.sep))
  if (!under) return p
  let repo = null
  try { repo = treeOf(p)?.repo } catch { /* gone */ }
  return repo ? path.resolve(repo) : path.join(under, p.slice(under.length + 1).split(path.sep)[0])
}
export const placeName = (cwd) => {
  if (!cwd) return 'Unknown folder'
  const p = folderOf(cwd)
  if (chiefDir && p === chiefDir) return 'Chief of Staff'
  if (p === path.join(DATA, 'chats')) return 'Chats' // plain chats, which share Bridge AI's folder for them
  if (p === HOME) return 'Home folder'
  return TREES.includes(path.dirname(p)) ? path.basename(p).replace(/-[0-9a-f]{6}$/, '') : path.basename(p)
}
const hours = (ms) => Math.round(ms / 360000) / 10
const sum = (o) => Object.values(o).reduce((x, y) => x + y, 0)
// One of Bridge AI's own record from before its days were noted: it's on the day it was last seen.
const dayless = (s) => s.fromBridge && !Object.keys(s.days || {}).length

// Every conversation touched since then, each with its days, five minutes, account, space and waiting.
async function gather(since) {
  const from = day(since)
  const seen = new Map()
  const all = (await readAll(since)).map((s) => ({ ...s, days: daysOf(s.slots, seen), slots: { ...s.slots }, wrote: { ...s.wrote }, halted: { ...s.halted }, touched: { ...s.touched }, made: { c: { ...s.made?.c }, o: { ...s.made?.o }, m: { ...s.made?.m } }, prompts: [...s.prompts], found: found.copy(s.found) }))
  // Each log's active time by account ('?': not known), from its own conversation's record.
  const who = Object.fromEntries(['claude', 'codex'].filter((k) => accounts.supports(k)).map((k) => [k, attributor(k)]))
  const fromMs = new Date(`${from}T00:00`).getTime()
  for (const s of all) {
    if (!who[s.kind]) continue
    s.acct = {}
    for (const [b, ms] of Object.entries(s.slots || {})) {
      const b0 = Number(b) * STEP_MS
      if (b0 < fromMs) continue
      const id = who[s.kind](s.sessionId, b0)
      s.acct[id] = (s.acct[id] || 0) + ms
    }
    s.ever = who[s.kind].ever(s.sessionId)
  }
  // A Codex file that carries on a rewound conversation is part of that conversation.
  const index = new Map(all.map((s) => [`${s.kind}:${s.sessionId}`, s]))
  const rootOf = (s) => { let r = s; for (let n = 0; r.parent && index.has(`${r.kind}:${r.parent}`) && n < 20; n++) r = index.get(`${r.kind}:${r.parent}`); return r }
  for (const s of all) {
    const r = rootOf(s)
    if (r === s) continue
    if (s.auto) r.auto = true
    r.parts = [...(r.parts || [{ id: r.sessionId, start: r.start, end: r.end, still: r.still }]), { id: s.sessionId, start: s.start, end: s.end, still: s.still }]
    for (const k of ['days', 'slots', 'wrote', 'halted']) for (const [at, v] of Object.entries(s[k] || {})) more(r, k, at, v)
    for (const k of ['c', 'o', 'm']) r.made[k] = { ...s.made[k], ...r.made[k] }
    if (r.found) found.join(r.found, s.found)
    for (const [f, at] of Object.entries(s.touched)) r.touched[f] = [...(r.touched[f] || []), ...at]
    for (const k of ['you', 'tools', 'files', 'failed', 'declined', 'stopped', 'tokens']) r[k] += s[k]
    if (r.acct) for (const [id, ms] of Object.entries(s.acct || {})) r.acct[id] = (r.acct[id] || 0) + ms
    if (r.ever) r.ever = [...new Set([...r.ever, ...(s.ever || [])])]
    if (s.end > r.end) { r.end = s.end; if (s.prompts.length) r.prompts[Math.min(3, r.prompts.length)] = s.prompts.at(-1) }
    r.forks = [...(r.forks || []), s.sessionId]
    for (const id of s.from || []) carries(r, id)
    index.set(`${s.kind}:${s.sessionId}`, r)
    s.merged = true
  }
  const sessions = all.filter((s) => !s.merged && !ours(s.cwd) && s.end && s.end >= since && (s.you > 0 || sum(s.days) > 0))
  for (const s of sessions) {
    s.active = Object.entries(s.days).filter(([d]) => d >= from).reduce((x, [, v]) => x + v, 0)
    Object.assign(s, { needs: 0, asks: 0, seen: false, waits: {}, asked: {}, space: null })
    // The accounts it ran on, most time first. None active in these days (a message, no reply
    // yet): the one it was on at its last word.
    if (who[s.kind]) {
      if (!Object.keys(s.acct).length) s.acct[who[s.kind](s.sessionId, Math.floor(s.end / STEP_MS) * STEP_MS)] = 0
      s.accounts = Object.entries(s.acct).sort((a, b) => (a[0] === '?') - (b[0] === '?') || b[1] - a[1])
    }
  }
  // (Begun by Bridge AI: known by what it was asked, where it ran, or by its id.)
  const begun = new Set(startedIds())
  for (const s of all) if (begun.has(s.sessionId) || inData(s.cwd)) (index.get(`${s.kind}:${s.sessionId}`) || s).auto = true
  // Bridge AI's record: waiting time for logged conversations, everything for the other agents.
  for (const r of runs()) {
    if (r.last < since || ours(r.cwd)) continue
    const hit = r.session && index.get(`${r.kind}:${r.session}`)
    if (hit) {
      hit.needs += r.needs; hit.asks += r.asks; hit.seen = true
      if (r.space) hit.space = r.space // (the last one; all of them: spacesOf)
      if (r.by || r.chief) hit.auto = true
      if (r.theirs) hit.theirs = [...(hit.theirs || []), ...r.theirs]
      if (hit.waits) waitsOf(r, hit)
      continue
    }
    if (r.kind === 'claude' || r.kind === 'codex') continue // its log is the better record, or it never got going
    if (!r.working && !r.sent && !r.prompts.length) continue
    // (A run begun before its days were noted: what isn't on one, on the day it began; none noted at
    // all, on the day it was last seen, as weekOf has it.)
    const days = daysOf(r.slots, seen)
    const rest = r.working - sum(days)
    if (Object.keys(days).length && rest > 60000) more({ days }, 'days', day(r.start), rest)
    sessions.push({ ...blank(r.kind, null), ...waitsOf(r, { waits: {}, asked: {} }), days, slots: { ...r.slots }, space: r.space || null, ...(r.by || r.chief || inData(r.cwd) ? { auto: true } : {}), ...(r.theirs ? { theirs: r.theirs } : {}), sessionId: r.id, cwd: r.cwd, start: r.start, end: r.last, active: r.working, you: r.sent, prompts: r.prompts.slice(0, 4), needs: r.needs, asks: r.asks, seen: true, fromBridge: true })
  }
  return sessions.sort((a, b) => b.end - a.end)
}
// How long it waited for you, and how often it asked, by day: a run from before those were noted, on
// the day it was last seen.
const waitsOf = (r, to) => {
  for (const [k, all, by] of [['waits', r.needs, r.waits], ['asked', r.asks, r.asked]]) {
    for (const [d, v] of Object.entries(by || {})) more(to, k, d, v)
    const rest = (all || 0) - sum(by || {})
    if (rest > 0) more(to, k, r.v ? day(r.start) : day(r.last), rest)
  }
  return to
}

// The numbers and the conversations they're from, kept in insights/stats.json as they were last worked
// out, so Insights opens at once after Bridge AI starts again too. (What's in it is what sessions.json
// has.) last: whatever there is now is enough, and when it's over ten minutes old (fresh) it's read again
// behind it, at a pace that leaves the computer alone; over a day old, at full speed.
let stats // { at, value, sessions, moved: kept in another time zone, so its days aren't this one's, or by the version before }; undefined: not looked for yet
let scanning = null
const STATS = () => path.join(DIR(), 'stats.json')
const FRESH = 10 * 60 * 1000
function keptStats() {
  if (stats !== undefined) return stats
  const j = readJSON(STATS(), null)
  stats = [V, ...BEFORE].includes(j?.v) && Number.isFinite(j.at) && j.at <= Date.now() && j.value?.totals && Array.isArray(j.sessions) ? { at: j.at, value: j.value, sessions: j.sessions, moved: j.zone !== zone() || j.v !== V } : null
  return stats
}
export const updating = () => !!scanning
export const readAt = () => keptStats()?.at ?? null
// When the newest of the logs last read was written: nothing newer, nothing to work out again.
let newest = 0
export const newestLog = () => newest
export async function scan({ force = false, quiet = false, last = false, fresh = FRESH } = {}) {
  const is = last && !force ? keptStats() : null
  if (!is) return reading(quiet, () => scanned(force))
  const age = Date.now() - is.at
  if ((age >= fresh || is.moved) && !scanning) reading(age > 864e5 ? false : 'soon', () => scanned(false)).catch((e) => console.log(`Insights: the agents' logs couldn't be read again: ${e.message}`))
  return is
}
async function scanned(force) {
  if (!force && keptStats() && !stats.moved && Date.now() - stats.at < FRESH) return stats
  if (scanning) return scanning
  scanning = (async () => {
    const now = Date.now()
    const since = now - DAYS * 864e5
    const from = day(since)
    const sessions = await gather(since)

    const agents = new Map()
    const accts = new Map()
    const places = new Map()
    const daily = new Map()
    let needs = 0
    let watched = false
    for (const s of sessions) {
      s.place = placeName(s.cwd)
      s.accountName = s.accounts ? accountWords(s.kind, s.accounts.map(([id]) => id)) : null
      const g = agents.get(s.kind) || { kind: s.kind, label: labelOf(s.kind), sessions: 0, ms: 0, messages: 0, fromBridge: !!s.fromBridge }
      g.sessions++; g.ms += s.active; g.messages += s.you
      agents.set(s.kind, g)
      // A conversation that ran on two accounts is one of each one's, with its time on each.
      for (const [id, ms] of s.accounts || []) {
        const k = `${s.kind}:${id}`
        const x = accts.get(k) || { kind: s.kind, agent: labelOf(s.kind), id, account: id === '?' ? 'Not known' : accounts.nameOf(s.kind, id), sessions: 0, ms: 0 }
        x.sessions++; x.ms += ms
        accts.set(k, x)
      }
      const p = places.get(s.place) || { name: s.place, sessions: 0, ms: 0, agents: new Set() }
      p.sessions++; p.ms += s.active; p.agents.add(labelOf(s.kind))
      places.set(s.place, p)
      if (dayless(s)) daily.set(day(s.end), (daily.get(day(s.end)) || 0) + s.active)
      else for (const [d, ms] of Object.entries(s.days)) if (d >= from) daily.set(d, (daily.get(d) || 0) + ms)
      needs += s.needs
      watched ||= s.seen
    }
    const days = []
    for (let i = DAYS - 1; i >= 0; i--) { const d = day(now - i * 864e5); days.push({ date: d, hours: hours(daily.get(d) || 0) }) }
    const value = {
      days: DAYS, from, to: day(now), generatedAt: new Date(now).toISOString(),
      totals: {
        sessions: sessions.length, hours: hours(sessions.reduce((x, s) => x + s.active, 0)), messages: sessions.reduce((x, s) => x + s.you, 0),
        files: sessions.reduce((x, s) => x + s.files, 0), projects: places.size, agents: agents.size, waitingHours: watched ? hours(needs) : null,
      },
      agents: [...agents.values()].sort((a, b) => b.ms - a.ms).map(({ ms, ...g }) => ({ ...g, hours: hours(ms) })),
      accounts: [...accts.values()].sort((a, b) => (a.id === '?') - (b.id === '?') || b.ms - a.ms).map(({ ms, ...x }) => ({ ...x, hours: hours(ms) })),
      projects: [...places.values()].sort((a, b) => b.ms - a.ms).slice(0, 8).map((p) => ({ name: p.name, sessions: p.sessions, hours: hours(p.ms), agents: [...p.agents] })),
      daily: days,
    }
    keptOnly(sessions.map((s) => ({ s })))
    stats = { at: Date.now(), value, sessions }
    writeJSON(STATS(), { v: V, zone: zone(), ...stats })
    return stats
  })().finally(() => { scanning = null })
  return scanning
}

// The conversations for the weeks' numbers (mynumbers.js): the last 30 days', as Insights has them, or
// from further back (since), for a week that ended while this computer was off.
// last: as scan's.
export async function sessionsFrom(since, { quiet = false, last = false } = {}) {
  const s = await scan({ quiet, last })
  return since >= Date.parse(`${s.value.from}T00:00`) ? s.sessions : reading(quiet, () => gather(since))
}

// ---------- The week ----------
// A week is Monday to Sunday, in this computer's time. The recap: last week whole and this week so
// far, each with its sessions, hours, projects and tools (Claude Code, Codex, Cursor and the rest),
// and the week before each, to compare with. A session counts in a week it was active in (one that
// ran over Sunday night counts in both).
export const mondayOf = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d }
export const plusDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
// The first five minutes of each of some days, and of the day after them.
export const startsOf = (first, n) => Array.from({ length: n + 1 }, (_, i) => Math.ceil(plusDays(first, i).getTime() / STEP_MS))
export function weekOf(sessions, monday) {
  const dates = Array.from({ length: 7 }, (_, i) => day(plusDays(monday, i)))
  const from = dates[0]
  const to = dates[6]
  const inWeek = (d) => d >= from && d <= to
  const daily = new Map(dates.map((d) => [d, 0]))
  const tools = new Map()
  const places = new Map()
  let count = 0
  let ms = 0
  let messages = 0
  for (const s of sessions) {
    let active = 0
    if (dayless(s)) {
      const d = day(s.end)
      if (!inWeek(d)) continue
      active = s.active
      daily.set(d, daily.get(d) + active)
    } else {
      for (const [d, v] of Object.entries(s.days || {})) if (inWeek(d)) { active += v; daily.set(d, daily.get(d) + v) }
      if (!active && !inWeek(day(s.end))) continue
    }
    count++
    ms += active
    messages += s.you || 0
    const g = tools.get(s.kind) || { kind: s.kind, label: labelOf(s.kind), sessions: 0, ms: 0 }
    g.sessions++; g.ms += active
    tools.set(s.kind, g)
    const name = s.place || placeName(s.cwd)
    const p = places.get(name) || { name, sessions: 0, ms: 0 }
    p.sessions++; p.ms += active
    places.set(name, p)
  }
  const byTime = (a, b) => b.ms - a.ms || b.sessions - a.sessions
  return {
    from, to, sessions: count, hours: hours(ms), messages, projects: places.size,
    done: made.totals(made.doneIn(sessions, startsOf(monday, 7), folderOf)), // (null: not read yet)
    tools: [...tools.values()].sort(byTime).map(({ ms: m, ...g }) => ({ ...g, hours: hours(m) })),
    top: [...places.values()].sort(byTime).slice(0, 5).map(({ ms: m, ...p }) => ({ ...p, hours: hours(m) })),
    daily: dates.map((d) => ({ date: d, hours: hours(daily.get(d)) })),
  }
}
// A week's meetings (spans, as meetinsights.js gives them): how many started in it, their hours and
// each day's.
export function meetWeek(spans, monday) {
  const dates = Array.from({ length: 7 }, (_, i) => day(plusDays(monday, i)))
  const daily = new Map(dates.map((d) => [d, 0]))
  let n = 0
  let s = 0
  for (const m of spans) {
    const d = day(m.start)
    if (!daily.has(d)) continue
    n++
    s += m.seconds
    daily.set(d, daily.get(d) + m.seconds)
  }
  return { n, hours: hours(s * 1000), daily: dates.map((d) => ({ date: d, hours: hours(daily.get(d) * 1000) })) }
}
// last: last week whole; now: this week so far (its days to come at 0); each with before, the week
// before it's sessions and hours; and meetings, the week's meetings (spans given: Meeting Insights
// on), else null.
export function recapOf(sessions, now = Date.now(), spans = null) {
  const mon = mondayOf(now)
  const was = (m) => { const w = weekOf(sessions, m); return { sessions: w.sessions, hours: w.hours } }
  const met = (m) => (spans ? meetWeek(spans, m) : null)
  return {
    last: { ...weekOf(sessions, plusDays(mon, -7)), before: was(plusDays(mon, -14)), meetings: met(plusDays(mon, -7)) },
    now: { ...weekOf(sessions, mon), before: was(plusDays(mon, -7)), today: day(now), meetings: met(mon) },
  }
}
export async function recap() {
  const [s, spans] = await Promise.all([scan({ last: true, fresh: 60 * 60 * 1000 }), meetingSpans()]) // (Home's tile, open all day)
  return { ...recapOf(s.sessions, Date.now(), spans), generatedAt: s.value.generatedAt }
}

// Monday's note: last week in a line, said once a week on Monday from 9 in the morning (or on
// Tuesday, when the computer was off on Monday), only when there was a session. What your agents
// finished, in counts, else the tools they were; never a project or a meeting's name, so it's fine on a
// lock screen; with Meeting Insights on, how many meetings too. -> { title, body } or null.
const TOLD = () => path.join(DIR(), 'week.json')
const n = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`
export async function weekNote(now = Date.now()) {
  const d = new Date(now)
  if (!((d.getDay() === 1 && d.getHours() >= 9) || d.getDay() === 2)) return null
  const monday = day(mondayOf(now))
  if (readJSON(TOLD(), {}).told === monday) return null
  const [s, spans] = await Promise.all([scan({ quiet: true }), meetingSpans()])
  const w = recapOf(s.sessions, now, spans).last
  writeJSON(TOLD(), { told: monday })
  if (!w.sessions) return null
  const did = w.done || {}
  const got = [did.merged ? `${n(did.merged, 'pull request')} merged` : did.opened ? `${n(did.opened, 'pull request')} opened` : null, did.commits ? n(did.commits, 'commit') : null, did.files ? `${n(did.files, 'file')} changed` : null].filter(Boolean)
  const what = got.length ? got.join(', ') : `${w.tools.slice(0, 2).map((x) => x.label).join(' and ')} worked in ${n(w.sessions, 'session')}`
  const met = w.meetings?.n ? ` ${n(w.meetings.n, 'meeting')}.` : ''
  return { title: 'Last week with your agents', body: `${what}${w.projects > 1 ? `, across ${n(w.projects, 'project')}` : ''}.${met} Open Insights to see the rest.` }
}

// The accounts a conversation ran on, in words: "Work", "Work and Side",
// "account not known", "Side and an account not known".
function accountWords(kind, ids) {
  const names = ids.filter((id) => id !== '?').map((id) => accounts.nameOf(kind, id))
  const unknown = ids.includes('?')
  if (!names.length) return unknown ? 'account not known' : null
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]
  return unknown ? `${names.join(', ')} and an account not known` : list
}

// Insights' page: the numbers (read again every 10 minutes at most), the week's recap with its
// meetings (Meeting Insights on), what the week kept in project memory, and Claude Code's own /insights
// report when there is one. (The report on Overview is report.js's.)
const learnedIn = (w) => { try { return projMemory.learned(w.from, w.to) } catch (e) { return { error: e.message } } }
export async function view({ claudeReport } = {}) {
  const [s, spans] = await Promise.all([scan({ last: true }), meetingSpans()])
  const week = recapOf(s.sessions, Date.now(), spans)
  return { stats: s.value, week, meetingsOn: !!spans, learned: { last: learnedIn(week.last), now: learnedIn(week.now) }, updating: updating(), claudeReport: claudeReport || null }
}
