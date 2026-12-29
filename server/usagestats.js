// Full usage history for the Stats view: every day since you started, split by model and by
// project, plus Claude Code's own activity counts (messages, sessions, tool calls, hours).
// Tokens and cost come from ccusage over the local logs; counts from ~/.claude/stats-cache.json.
// Every account is in it: each account's folder links to your usual one's logs (accounts.js). By
// account: the conversations and hours from Insights, the tokens from Usage's daily bars split by
// account (usage.js, usagesplit.js), both by the same rule, with Not known for what nothing ties
// to one account.
// "all" is Claude Code and Codex together.
// Kept as it was last worked out (kept.js), so the page opens at once: ccusage runs behind it, at a low
// priority. Claude Code clears its logs after a month: a day that's gone from them stays as it was
// kept, for a year.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ccusage, tell } from './ccusage.js'
import * as insights from './insights.js'
import * as accounts from './accounts.js'
import { usage } from './usage.js'
import { kept } from './kept.js'
import { modelLabel } from '../src/models.js'

const HOME = os.homedir()
const ymd = (d) => d.toLocaleDateString('en-CA')

// ccusage names projects by their log folder ("-Users-me-Desktop-x"); the logs record the real cwd.
const names = new Map()
function projectPath(id) {
  if (names.has(id)) return names.get(id)
  let cwd = null
  const dir = path.join(HOME, '.claude', 'projects', id)
  try {
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl')).slice(0, 5)) {
      const fd = fs.openSync(path.join(dir, f), 'r')
      const buf = Buffer.alloc(64 * 1024)
      const n = fs.readSync(fd, buf, 0, buf.length, 0)
      fs.closeSync(fd)
      const m = /"cwd":"([^"]+)"/.exec(buf.toString('utf8', 0, n))
      if (m) { cwd = m[1]; break }
    }
  } catch { /* folder gone */ }
  if (!cwd) cwd = id.replace(/^-/, '/').replace(/-/g, '/')
  names.set(id, cwd)
  return cwd
}
// Codex's logs aren't in a folder a project: each says at its top where it ran. A log's never changes.
const ranIn = new Map()
async function codexFolder(id) {
  if (ranIn.has(id)) return ranIn.get(id)
  let cwd = null
  const fh = await fs.promises.open(path.join(process.env.CODEX_HOME || path.join(HOME, '.codex'), 'sessions', `${id}.jsonl`), 'r').catch(() => null)
  if (fh) {
    try {
      const buf = Buffer.alloc(16 * 1024)
      const { bytesRead } = await fh.read(buf, 0, buf.length, 0)
      const m = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(buf.toString('utf8', 0, bytesRead))
      if (m) cwd = insights.folderOf(JSON.parse(`"${m[1]}"`))
    } catch { /* not known */ } finally { await fh.close() }
  }
  ranIn.set(id, cwd)
  return cwd
}
// ccusage has Codex's tokens by day, and by conversation: each day's shared out to the folders by what the
// conversations at work that day used (one over several days, the same on each). The days' totals stay
// ccusage's. -> { folder id: rows }, as Claude Code's come; NONE for what no log says a folder of.
const NONE = 'none'
async function byFolder(rows, quiet) {
  const got = await ccusage(['codex', 'session'], quiet).catch(() => null)
  const days = new Map() // day -> { folder id: tokens }
  for (const s of got?.sessions || []) {
    const from = /rollout-(\d{4}-\d\d-\d\d)T/.exec(s.sessionFile || '')?.[1]
    const last = Date.parse(s.lastActivity)
    if (!from || !(s.totalTokens > 0) || !Number.isFinite(last)) continue
    const cwd = await codexFolder(s.sessionId)
    // (Named as Claude Code names its log folders, so a folder both worked in is one project.)
    const id = cwd ? cwd.replace(/[^a-zA-Z0-9]/g, '-') : NONE
    if (cwd) names.set(id, cwd)
    const on = []
    for (let d = new Date(`${from}T12:00`); ymd(d) <= ymd(new Date(last)) && on.length < 60; d = new Date(d.getTime() + 864e5)) on.push(ymd(d))
    if (!on.length) on.push(ymd(new Date(last)))
    for (const d of on) { const x = days.get(d) || days.set(d, {}).get(d); x[id] = (x[id] || 0) + s.totalTokens / on.length }
  }
  const out = {}
  const part = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? v * f : v && typeof v === 'object' && !Array.isArray(v) ? part(v, f) : v]))
  for (const r of rows) {
    const x = days.get(r.date) || { [NONE]: 1 }
    const all = Object.values(x).reduce((a, b) => a + b, 0)
    for (const [id, n] of Object.entries(x)) (out[id] ||= []).push(part(r, n / all))
  }
  return out
}
const tilde = (p) => (p === HOME ? '~' : p.startsWith(HOME + '/') ? `~${p.slice(HOME.length)}` : p)

// A model by the one name it has everywhere (src/models.js); what isn't a model's id is as it was.
export const modelName = (m) => (/^<|\s/.test(String(m || '')) || !m ? m : modelLabel(m))

function readStatsCache() {
  try { return JSON.parse(fs.readFileSync(path.join(HOME, '.claude', 'stats-cache.json'), 'utf8')) } catch { return null }
}

const LABEL = { claude: 'Claude Code', codex: 'Codex' }

// Tokens and conversations by account over the last 30 days, for the agents shown. An agent with
// more than one account lists them all, an unused one at nothing, so none looks left out. Tokens:
// Usage's daily bars' by account (the same 30 days); with one account, all of them are its.
async function byAccount(kinds, force) {
  const st = await insights.scan({ force, last: true }).catch(() => null)
  const rows = (st?.value.accounts || []).filter((a) => kinds.includes(a.kind)).map(({ kind, agent, id, account, sessions, hours }) => ({ kind, agent, id, account, sessions, hours, tokens: 0 }))
  const row = (kind, id) => rows.find((r) => r.kind === kind && r.id === id)
    || rows[rows.push({ kind, agent: LABEL[kind] || kind, id, account: id === '?' ? 'Not known' : accounts.nameOf(kind, id), sessions: 0, hours: 0, tokens: 0 }) - 1]
  for (const kind of kinds.filter((k) => accounts.supports(k))) {
    const u = await usage(kind, force ? { ttlMs: 0 } : {}).catch(() => null)
    if (!u?.supported) continue
    const folders = accounts.folders(kind)
    const only = folders.length === 1 ? folders[0].id : null
    const tok = {}
    const add = (id, n) => { tok[id] = (tok[id] || 0) + n }
    // No split (one account, or it couldn't be worked out, which Usage says): its one account's, else not known.
    for (const d of u.daily) if (d.by) for (const [id, x] of Object.entries(d.by)) add(id, x[1]); else if (d.tokens) add(only || '?', d.tokens)
    for (const [id, n] of Object.entries(tok)) if (n > 0) row(kind, id).tokens = Math.round(n)
  }
  const groups = accounts.groups()
  for (const g of groups) {
    if (!kinds.includes(g.kind) || g.accounts.length < 2) continue
    for (const a of g.accounts) row(g.kind, a.id)
  }
  // Each with its color, as Usage shows the account; Not known last.
  for (const r of rows) {
    const g = groups.find((x) => x.kind === r.kind)
    const a = [...(g?.accounts || []), ...(g?.usual ? [g.usual] : [])].find((x) => x.id === r.id)
    if (a) Object.assign(r, { account: a.label, color: a.color })
  }
  return rows.sort((a, b) => (a.id === '?') - (b.id === '?'))
}

// One agent's history alone (the usage view across providers, usageall.js), kept as the Stats view's.
export const history = (provider, { force = false } = {}) => one(provider, force)

export async function usageStats(provider = 'all', { force = false } = {}) {
  if (provider === 'all') return combined(force)
  if (!['claude', 'codex'].includes(provider)) return { supported: false }
  const value = await one(provider, force)
  return { ...value, accounts: await byAccount([provider], force) }
}

// Claude Code and Codex in one view: days added up, models and projects side by side.
const KEYS = ['cost', 'tokens', 'input', 'output', 'cacheRead', 'cacheWrite', 'messages', 'sessions', 'tools']
async function combined(force) {
  const got = (await Promise.allSettled(['claude', 'codex'].map((p) => one(p, force)))).map((r) => (r.status === 'fulfilled' ? r.value : null)).filter((v) => v?.supported && v.days.some((d) => d.tokens))
  if (!got.length) return { ...(await one('claude', force)), provider: 'all', accounts: await byAccount(['claude', 'codex'], force) }
  const days = new Map()
  const models = []
  const projects = []
  const cells = []
  for (const v of got) {
    const mi = v.models.map((m) => { const i = models.indexOf(m); return i < 0 ? models.push(m) - 1 : i })
    const pi = v.projects.map((p) => {
      const q = p.id === 'all' ? { id: NONE, path: '', name: '' } : p
      const i = projects.findIndex((x) => x.id === q.id)
      return i < 0 ? projects.push(q) - 1 : i
    })
    for (const c of v.cells) cells.push([c[0], pi[c[1]], mi[c[2]], c[3], c[4]])
    for (const d of v.days) {
      const x = days.get(d.date) || Object.fromEntries([['date', d.date], ...KEYS.map((k) => [k, 0])])
      for (const k of KEYS) x[k] += d[k] || 0
      days.set(d.date, x)
    }
  }
  const claude = got.find((v) => v.provider === 'claude')
  return {
    supported: true,
    provider: 'all',
    days: [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1)),
    models,
    projects,
    cells,
    hours: claude?.hours || null,
    tokensFrom: got.map((v) => v.tokensFrom).filter(Boolean).sort()[0] || null,
    totals: claude?.totals || null,
    agents: got.map((v) => v.provider),
    source: `ccusage over the ${got.map((v) => (v.provider === 'claude' ? '~/.claude' : '~/.codex')).join(' and ')} logs${claude?.totals ? "; messages and sessions from Claude Code's stats" : ''}`,
    fetchedAt: got.map((v) => v.fetchedAt).sort()[0],
    updating: got.some((v) => v.updating),
    behind: got.find((v) => v.behind)?.behind || null,
    accounts: await byAccount(['claude', 'codex'], force),
  }
}

const boxes = Object.fromEntries(['claude', 'codex'].map((p) => [p, kept(`usage-${p}`, (o) => workOut(p, o))]))
// Worked out again ahead of time, when a log has been written since (index.js): changed, when.
export const renew = async (changed) => { for (const b of Object.values(boxes)) if (changed > b.at()) await b.renew().catch(() => {}) }

// Every agent's tokens by day, as last worked out, for Insights › Overview's year: never waited for.
export function tokensByDay() {
  const days = {}
  let updating = false
  for (const b of Object.values(boxes)) {
    const is = b.now()
    updating ||= is.updating
    for (const d of is.value?.days || []) if (d.tokens) days[d.date] = (days[d.date] || 0) + d.tokens
  }
  return { days, updating }
}

const blankDay = (date) => ({ date, cost: 0, tokens: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, messages: 0, sessions: 0, tools: 0 })
// behind: these are from fetchedAt, as reading them again failed since (its code, as the page has words for).
async function one(provider, force) {
  const { value, at, updating, behind } = await boxes[provider].get({ force })
  // (Kept on another day: each since, with nothing yet. In a time zone ahead of this one: not tomorrow.)
  const today = ymd(new Date())
  const days = value.days.filter((d) => d.date <= today)
  for (let d = new Date(`${days.at(-1).date}T12:00`); days.at(-1).date < today;) { d = new Date(d.getTime() + 864e5); days.push(blankDay(ymd(d))) }
  return { ...value, days, fetchedAt: new Date(at).toISOString(), updating, behind: behind ? behind.code || 'usageStopped' : null }
}

// The days whose logs have been cleared since they were kept: put back from what was kept. (Not the
// last week's, whose logs are still there: those are as they're read now. moved: kept in another time
// zone, whose days hold other hours, so only those over a day before anything there is now: a zone moves a day by one at most.)
function withCleared(next, last, moved) {
  if (!last?.days) return next
  const from = ymd(new Date(Date.now() - 365 * 864e5)), week = ymd(new Date(Date.now() - 7 * 864e5))
  const has = moved && next.days.find((d) => d.tokens) ? ymd(new Date(Date.parse(`${next.days.find((d) => d.tokens).date}T12:00`) - 864e5)) : null
  const to = has && has < week ? has : week
  const now = new Map(next.days.map((d) => [d.date, d]))
  const gone = new Map(last.days.filter((d) => d.date >= from && d.date < to && d.tokens > (now.get(d.date)?.tokens || 0)).map((d) => [d.date, d]))
  if (!gone.size) return next
  const models = [...next.models], projects = [...next.projects]
  const mi = last.models.map((m) => { const i = models.indexOf(m); return i < 0 ? models.push(m) - 1 : i })
  const pi = last.projects.map((p) => { const i = projects.findIndex((x) => x.id === p.id); return i < 0 ? projects.push(p) - 1 : i })
  const days = new Map(next.days.map((d) => [d.date, d]))
  for (const [date, d] of gone) { const n = days.get(date); days.set(date, { ...d, messages: n?.messages || d.messages, sessions: n?.sessions || d.sessions, tools: n?.tools || d.tools }) }
  const first = [...days.keys()].sort()[0]
  const all = []
  for (let d = new Date(`${first}T12:00`); ymd(d) <= next.days.at(-1).date; d = new Date(d.getTime() + 864e5)) all.push(days.get(ymd(d)) || blankDay(ymd(d)))
  const cells = [...next.cells.filter((c) => !gone.has(c[0])), ...last.cells.filter((c) => gone.has(c[0])).map((c) => [c[0], pi[c[1]], mi[c[2]], c[3], c[4]])]
  return { ...next, days: all, models, projects, cells, tokensFrom: all.find((d) => d.tokens)?.date || null }
}

async function workOut(provider, { quiet, last, moved }) {
  const sc = provider === 'claude' ? readStatsCache() : null
  const first = sc?.firstSessionDate ? new Date(sc.firstSessionDate) : new Date(Date.now() - 365 * 864e5)
  const since = ymd(first).replaceAll('-', '')

  // By project and model, per day. (Codex's by day alone: byFolder shares them out.)
  let raw = await ccusage([provider, 'daily', '--since', since, '--instances', '--breakdown'], quiet).catch(() => null)
  let projectsRaw = raw?.projects
  if (!projectsRaw) {
    raw = await ccusage([provider, 'daily', '--since', since, '--breakdown'], quiet).catch((e) => { tell(e); throw e })
    projectsRaw = provider === 'codex' ? await byFolder(raw.daily || [], quiet) : { all: raw.daily || [] }
  }

  const days = new Map()
  const day = (date) => {
    if (!days.has(date)) days.set(date, blankDay(date))
    return days.get(date)
  }
  // cells: [date, project index, model index, tokens, cost] so the page can filter any way.
  const models = []
  const mIdx = (m) => { let i = models.indexOf(m); if (i < 0) { models.push(m); i = models.length - 1 } return i }
  const projects = []
  const cells = []
  for (const [id, rows] of Object.entries(projectsRaw)) {
    const p = id === 'all' || id === NONE ? null : projectPath(id)
    const pi = projects.push({ id, path: p ? tilde(p) : id === NONE ? '' : 'All', name: p ? path.basename(p) || p : id === NONE ? '' : 'All' }) - 1
    for (const r of rows) {
      const d = day(r.date)
      const cost = r.totalCost ?? r.costUSD ?? 0 // Claude's rows say totalCost, Codex's costUSD
      d.cost += cost
      d.tokens += r.totalTokens || 0
      d.input += r.inputTokens || 0
      d.output += (r.outputTokens || 0) + (r.reasoningOutputTokens || 0)
      d.cacheRead += r.cacheReadTokens || 0
      d.cacheWrite += r.cacheCreationTokens || 0
      // By model: Claude's as a list with each one's cost; Codex's as { model: counts }, with the
      // day's cost shared out by tokens.
      const parts = r.modelBreakdowns || Object.entries(r.models || {}).map(([modelName, m]) => ({ modelName, ...m, cost: r.totalTokens ? (cost * (m.totalTokens || 0)) / r.totalTokens : 0 }))
      for (const b of parts) {
        const t = b.totalTokens || (b.inputTokens || 0) + (b.outputTokens || 0) + (b.reasoningOutputTokens || 0) + (b.cacheReadTokens || 0) + (b.cacheCreationTokens || 0)
        if (t || b.cost) cells.push([r.date, pi, mIdx(modelName(b.modelName)), t, +(b.cost || 0).toFixed(4)])
      }
    }
  }
  for (const a of sc?.dailyActivity || []) {
    const d = day(a.date)
    d.messages = a.messageCount || 0
    d.sessions = a.sessionCount || 0
    d.tools = a.toolCallCount || 0
  }

  // One row per day from the first to today, zeros where nothing happened.
  const out = []
  const start = new Date(`${[...days.keys()].sort()[0] || ymd(first)}T12:00`)
  for (let d = start; ymd(d) <= ymd(new Date()); d = new Date(d.getTime() + 864e5)) out.push(days.get(ymd(d)) || day(ymd(d)))

  const value = {
    supported: true,
    provider,
    days: out,
    models,
    projects,
    cells,
    hours: sc?.hourCounts || null,
    tokensFrom: out.find((d) => d.tokens)?.date || null,
    totals: sc ? { sessions: sc.totalSessions, messages: sc.totalMessages, firstSessionDate: sc.firstSessionDate, longestSession: sc.longestSession, countsThrough: sc.lastComputedDate } : null,
    source: provider === 'claude' ? 'ccusage over ~/.claude logs; messages and sessions from Claude Code\'s stats' : 'ccusage over ~/.codex logs',
  }
  return withCleared(value, last, moved)
}
