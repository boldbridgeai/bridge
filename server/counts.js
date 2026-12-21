// Usage stats: which of Bridge AI's features are on and get used, how long it's used, the computer
// it runs on, and whether it crashed, as numbers in ranges, sent to the project to see what to build
// and fix. On unless you turn it off (Settings › About & Updates, Share anonymous usage counts,
// where Details on the card a window shows the first time goes, StatsNotice.jsx, beside Send crash
// reports by themselves). Nothing is sent before that card has been on screen (counts.shown),
// unless you turned it on yourself, or no window has shown it for a day (a server on its own, or in
// Docker: A server no window looks at, below). DO_NOT_TRACK=1 or BRIDGE_TELEMETRY=0 keeps it off, and with no endpoint
// set it isn't offered. Turning it off stops it at once and forgets what wasn't sent yet. A choice
// made (counts.share true or false) is kept, whatever the default.
//
// Two reports, each only the names and values on the public list (shared/telemetry-schema.json):
// - a week's (<data>/telemetry/<week>.json), sent once the week is over: the install (version, its
//   update channel and rollout bucket, and on Early Access who the code is for; system and its
//   version, chip, memory, cores, how it's installed, other computers linked and phones paired, as
//   counts), the features it has on, the agents installed, the counts of what was
//   used, days used, and time in use and running (a window of it in front, with someone typing,
//   clicking or touching it in the last two minutes: the window says so once a minute; and how long
//   it ran at all), each as a range ("1-5 hours"), never minutes or times of day. Among the counts,
//   the models behind Bridge AI's own answers (a chat, AI Assist, meeting notes, dictation…) and
//   the ones agents start on, each as its family on the list ("claude-sonnet", "gpt-5"), never its
//   name; how each answer was reached (a sign-in, a key, a cloud, this computer); and which part of
//   Bridge AI asked. And amounts, each as a range ("1-10M"): the tokens Claude Code and Codex used
//   for Bridge AI (from their own logs, for the conversations it ran) and those in its own answers,
//   hours of meetings recorded, words dictated (never the words), and time in use in each part of
//   Bridge AI (Meetings, Studio, an agent…).
// - a day's (<data>/telemetry/days/<day>.json), sent the next day: the version that day (and the
//   one before it, the day it updated), its channel, bucket and tester as the week's has them, the
//   OS and how it's installed, how many times it started, whether it crashed, and how long it was
//   in use (a range: "15-30 minutes"), so each version's adoption and crash-free days, and the
//   minutes a day it's used, can be seen, on each channel and at each step of a rollout.
// - a first one (telemetry/sent/first.json), once: a couple of minutes after Bridge AI first runs on
//   a computer, that there's a new install, the day it was installed, and its version, channel,
//   system, chip and how it's installed, so a new install is counted the day it happens (a day's
//   report only goes the day after, and only if Bridge AI runs again).
// A copy of each report sent stays in telemetry/sent. Neither ever has a name (Early Access from a
// Bold Bridge account says the account's id), a path, a repo or branch, a prompt, a transcript,
// what an agent wrote, an email, a host, an account, an exact time, or an ID for you or this
// computer: each report's nonce is new. The rollout bucket is one of a hundred, shared with about
// one computer in a hundred.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { DATA, ROOT, dataFile } from './paths.js'
import { TOOLS } from '../src/tools.js'

export const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared', 'telemetry-schema.json'), 'utf8'))
const NAMES = new Set(Object.keys(SCHEMA.counters))
const DIR = dataFile('telemetry')
const SENT = path.join(DIR, 'sent')
// Where usage stats and crash reports go: one setting, for a fork or a company that runs the counts
// server (counts/) on its own Cloudflare (counts/README.md, CONTRIBUTING.md › Running your own). The
// first there is of:
//   BRIDGE_STATS_URL in the environment;
//   "stats": { "url": "https://…" } in the settings (config.json; in config.example.json, a build's own);
//   the public list's endpoints (shared/telemetry-schema.json): the project's server.
// It's the counts server's address: a week's report goes to <url>/v1/week, a day's to <url>/v1/day,
// and crash reports to <url>/v1/report, or at a counts. name, to the same server's crashes. name
// (as counts/wrangler.toml puts them). Empty: nothing goes anywhere, and neither is offered. https
// only, but for this computer. However it's set, Settings › About & Updates says where they go, and
// turning them off is one click. BRIDGE_COUNTS_URL and BRIDGE_CRASHES_URL (the tests) set one
// report's address each, over all of it.
export function where(c = cfg) {
  const fromEnv = process.env.BRIDGE_STATS_URL
  const [from, raw] = fromEnv != null ? ['BRIDGE_STATS_URL', fromEnv] : typeof c?.stats?.url === 'string' ? ['The stats.url setting', c.stats.url] : [null, null]
  let week = SCHEMA.endpoint || ''
  let crashes = SCHEMA.crashReports?.endpoint || ''
  let problem = null
  if (from) {
    const base = raw.trim().replace(/\/+$/, '').replace(/\/v1\/(week|day|report)$/, '')
    let u = null
    try { u = base ? new URL(base) : null } catch { /* not a link */ }
    week = crashes = ''
    if (base && !(u?.protocol === 'https:' || (u?.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname)))) problem = `${from} isn't an https address (${raw.trim().slice(0, 80)}), so usage stats and crash reports go nowhere.`
    else if (base) {
      week = `${base}/v1/week`
      crashes = u.hostname.startsWith('counts.') ? `${u.protocol}//crashes.${u.host.slice('counts.'.length)}${u.pathname.replace(/\/$/, '')}/v1/report` : `${base}/v1/report`
    }
  }
  if (process.env.BRIDGE_COUNTS_URL != null) week = process.env.BRIDGE_COUNTS_URL.trim()
  if (process.env.BRIDGE_CRASHES_URL != null) crashes = process.env.BRIDGE_CRASHES_URL.trim()
  return { week, crashes, from: from || 'build', problem }
}
const endpoint = () => where().week
// Someone who said no to all of it, for every program on this computer.
const refused = () => (process.env.DO_NOT_TRACK === '1' || process.env.BRIDGE_TELEMETRY === '0' ? (process.env.DO_NOT_TRACK === '1' ? 'DO_NOT_TRACK' : 'BRIDGE_TELEMETRY=0') : null)

// "1-5 hours": how a week's minutes are sent.
export function timeRange(min) {
  const h = (min || 0) / 60
  return !(min > 0) ? '0' : h < 1 ? 'under 1 hour' : h < 5 ? '1-5 hours' : h < 10 ? '5-10 hours' : h < 20 ? '10-20 hours' : h < 40 ? '20-40 hours' : '40+ hours'
}
// "15-30 minutes": how a day's minutes in use are sent.
export function minuteRange(min) {
  return !(min > 0) ? '0' : min < 5 ? 'under 5 minutes' : min < 15 ? '5-15 minutes' : min < 30 ? '15-30 minutes' : min < 60 ? '30-60 minutes' : min < 120 ? '1-2 hours' : min < 240 ? '2-4 hours' : min < 480 ? '4-8 hours' : '8+ hours'
}
// "2-5": how a count is sent.
export function bucket(n) {
  if (!(n > 0)) return '0'
  if (n === 1) return '1'
  return n <= 5 ? '2-5' : n <= 20 ? '6-20' : n <= 100 ? '21-100' : '100+'
}
// "1-10M": how a week's tokens are sent.
export function tokenRange(n) {
  return !(n > 0) ? '0' : n < 1e5 ? 'under 100K' : n < 1e6 ? '100K-1M' : n < 1e7 ? '1-10M' : n < 1e8 ? '10-100M' : n < 1e9 ? '100M-1B' : '1B+'
}
// "1K-5K": how a week's words dictated are sent.
export function wordRange(n) {
  return !(n > 0) ? '0' : n < 100 ? 'under 100' : n < 1000 ? '100-1K' : n < 5000 ? '1K-5K' : n < 20000 ? '5K-20K' : '20K+'
}
// "2-4 GB": how the most memory Bridge AI held at once in a week is sent (memory.peak), from its MB.
export function memoryUseRange(mb) {
  const gb = (mb || 0) / 1024
  return !(mb > 0) ? '0' : gb < 0.5 ? 'under 500 MB' : gb < 1 ? '500 MB-1 GB' : gb < 2 ? '1-2 GB' : gb < 4 ? '2-4 GB' : gb < 8 ? '4-8 GB' : gb < 16 ? '8-16 GB' : '16+ GB'
}
// The amounts on the list (tokens, minutes, words, memory), each sent as one of its ranges.
const AMOUNTS = Object.fromEntries(Object.entries(SCHEMA.amounts || {}).filter(([k]) => k !== 'about'))
const RANGE = { tokenRanges: tokenRange, wordRanges: wordRange, timeRanges: timeRange, memoryUseRanges: memoryUseRange }
// The ISO week a moment is in, on this computer's calendar: '2026-W44'. BRIDGE_COUNTS_NOW (tests)
// stands in for now.
export const now = () => (process.env.BRIDGE_COUNTS_NOW ? new Date(process.env.BRIDGE_COUNTS_NOW) : new Date())
export function weekOf(d = now()) {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const day = (t.getDay() + 6) % 7 // Monday 0
  t.setDate(t.getDate() - day + 3) // that week's Thursday decides the year
  const first = new Date(t.getFullYear(), 0, 4)
  const n = 1 + Math.round(((t - first) / 864e5 - 3 + ((first.getDay() + 6) % 7)) / 7)
  return `${t.getFullYear()}-W${String(n).padStart(2, '0')}`
}

let cfg = null // the server's settings: counts.share (on unless false), counts.shown, counts.since, counts.window, counts.stopped
let context = async () => ({}) // what the report says about this install (index.js)
let saveSettings = () => {} // (patch) => saved
let toldLater = () => {} // a day passed with no window to say so (waited): index.js tells Bridge AI's relay
export function configure(c, { about, save, told: onTold } = {}) { cfg = c; if (about) context = about; if (save) saveSettings = save; if (onTold) toldLater = onTold }
// On unless you turned it off (counts.share false). 3.22.1 had it off unless turned on: an install
// that never chose either way is on again, and says so (its card); one that chose keeps its choice.
const sharing = () => !!(cfg && cfg.counts?.share !== false && endpoint() && !refused())
// Told: you turned it on yourself, or the card that says it's on has been on screen, or no window has
// shown it for a day (waited). Nothing is sent before then (counted, yes: kept here, and forgotten if
// you turn it off).
const told = () => cfg?.counts?.share === true || !!cfg?.counts?.shown || waited()
export const toldNow = () => told()
// Whether it's on now and you've been told, for Bridge AI's relay (relay.js): it counts a computer
// only then.
export const sharingNow = () => sharing() && told()

// ---------- A server no window looks at ----------
// A server on its own, or in Docker, may have no window to show the card (a phone shows none). On by
// default and not said yet, it says so in its log as it starts, and what's counted goes once a day has
// passed since it first did (counts.since), with both switches in Settings › About & Updates (from a
// phone too) meanwhile. Not once a window of Bridge AI on this computer has opened (counts.window:
// activeTime.js says so as one opens): the card is that window's to show, after setup, and nothing
// goes before it. Only while usage stats are on by default: a choice made, on or off, is kept, and
// DO_NOT_TRACK=1 or BRIDGE_TELEMETRY=0 keeps both off. (With usage stats off by choice, crash reports
// left on by default go only once the card has been on screen, as before: crashes.js.)
const DAY_MS = 864e5
const byDefault = () => sharing() && cfg?.counts?.share !== true
function waited() {
  const at = Date.parse(cfg?.counts?.since || '')
  return byDefault() && !cfg?.counts?.window && at > 0 && now() - at >= DAY_MS
}
function waiting() {
  if (!byDefault() || told() || cfg.counts?.window) return
  if (!cfg.counts?.since) saveSettings({ counts: { since: now().toISOString() } })
  // (Crash reports too, while they're on by default: crashes.js sends them once this has been said.)
  const crashes = cfg.crashReports?.send === undefined && !!where().crashes
  console.log(`${crashes ? 'Usage stats and crash reports are' : 'Usage stats are'} on. Nothing is sent until a window of Bridge AI has said so, or a day has passed. To turn them off: Settings › About & Updates, or BRIDGE_TELEMETRY=0 (PRIVACY.md).`)
}

// This week's counts, in memory and written down a few seconds after they change.
let week = null // { week, counts: { name: n }, amounts: { name: n }, days: [1..7], active, open (minutes), nonce, installAge, about }
let writing = null
const fileOf = (w) => path.join(DIR, `${w}.json`)
let loading = null // two counts at once wait for the same week
function current() {
  const w = weekOf()
  if (week?.week === w) return Promise.resolve(week)
  loading ||= (async () => {
    if (week) await flush()
    const kept = await fs.promises.readFile(fileOf(w), 'utf8').then(JSON.parse, () => null)
    week = kept?.week === w ? kept : await fresh(w)
    return week
  })().finally(() => { loading = null })
  return loading
}
// A week with nothing counted yet. What it says about this install is taken when it starts and
// with each count, so the report sent after the week is the one shown during it.
const fresh = async (w) => ({ week: w, counts: {}, amounts: {}, days: [], active: 0, open: 0, before: await weeksBefore(w), nonce: crypto.randomBytes(12).toString('hex'), installAge: await installAge(), about: await context() })
// A week with nothing in it isn't written down. One that was only open, never used, is kept while
// the week goes on (it may be used yet) but isn't sent (send()).
const used = (w) => !!(Object.keys(w.counts).length || Object.keys(w.amounts || {}).length || w.active > 0)
async function flush() {
  if (!week || !(used(week) || week.open > 0)) return
  await fs.promises.mkdir(DIR, { recursive: true })
  if (used(week) && !week.noted) { await noteWeek(week.week); week.noted = true }
  await fs.promises.writeFile(fileOf(week.week), JSON.stringify(week))
}
// The weeks Bridge AI was used (telemetry/weeks.json, the last eight), for how many of the last four
// it was used (recentWeeks): kept on this computer, never sent, so no report says which weeks.
const WEEKS = path.join(DIR, 'weeks.json')
const weeksUsed = () => fs.promises.readFile(WEEKS, 'utf8').then(JSON.parse, () => [])
async function noteWeek(w) {
  const list = await weeksUsed()
  if (!list.includes(w)) await fs.promises.writeFile(WEEKS, JSON.stringify([...list, w].sort().slice(-8)))
}
// The week k weeks before w (its Thursday decides it, as for weekOf).
const weekBack = (w, k) => weekOf(new Date(weekSpan(w)[0] - (7 * k - 3) * 864e5))
async function weeksBefore(w) {
  const list = await weeksUsed()
  return [1, 2, 3].filter((k) => list.includes(weekBack(w, k))).length
}
const later = () => { clearTimeout(writing); writing = setTimeout(() => flush().catch(() => {}), Number(process.env.BRIDGE_COUNTS_WRITE_MS || 5000)); writing.unref?.() }
function today(w) { const d = ((now().getDay() + 6) % 7) + 1; if (!w.days.includes(d)) w.days.push(d) }

// One more of a feature used (name: on the list). While sharing is off, nothing at all.
export async function add(name, by = 1) { return addAll([name], by) }
// Several at once (an answer's model, route and feature), with one look at this install.
async function addAll(names, by = 1) {
  const list = names.filter((n) => NAMES.has(n))
  if (!sharing() || !list.length) return
  const w = await current()
  for (const name of list) w.counts[name] = (w.counts[name] || 0) + by
  w.about = await context()
  today(w)
  later()
}
// More of an amount on the list (amounts): tokens, minutes or words. While sharing is off, nothing.
export async function amount(name, by) {
  if (!sharing() || !AMOUNTS[name] || !(by > 0)) return
  const w = await current()
  w.amounts ||= {}
  w.amounts[name] = (w.amounts[name] || 0) + by
  today(w)
  later()
}
// The most of an amount at once this week, not its sum (memory.peak: the most memory Bridge AI held
// at once, in MB, sent as its range). While sharing is off, nothing.
export async function peak(name, n) {
  if (!sharing() || !AMOUNTS[name] || !(n > 0)) return
  const w = await current()
  w.amounts ||= {}
  if (n > (w.amounts[name] || 0)) { w.amounts[name] = n; today(w); later() }
}
// The most of something at once this week (agents.peak).
export async function most(name, n) {
  if (!sharing() || !NAMES.has(name) || !(n > (week?.counts[name] || 0))) return
  const w = await current()
  if (n > (w.counts[name] || 0)) { w.counts[name] = n; later() }
}
// The kind of agent started, as the list names it.
export const started = (kind) => add(NAMES.has(`agents.started.${kind}`) ? `agents.started.${kind}` : 'agents.started.other')
// A model's family, as the list names it (modelFamilies): the first whose pattern fits, else
// other. Never the name, which can be anything a provider or a model server calls it.
const FAMILIES = Object.entries(SCHEMA.modelFamilies || {}).filter(([k]) => k !== 'about').map(([k, re]) => [k, new RegExp(re, 'i')])
export const familyOf = (model) => FAMILIES.find(([, re]) => re.test(String(model || '')))?.[0] || 'other'
// Its vendor, by the list's vendors (anthropic, openai, google, xai, open), else other.
const VENDOR = Object.fromEntries(Object.entries(SCHEMA.vendors || {}).filter(([k]) => k !== 'about').flatMap(([v, fams]) => fams.map((f) => [f, v])))
export const vendorOf = (model) => VENDOR[familyOf(model)] || 'other'
// An agent started on a model, or switched to one: its family, or default when none was picked.
export const agentModel = (model) => add(model ? `agents.model.${familyOf(model)}` : 'agents.model.default')
// An answer Bridge AI asked a model for itself (chatmodels.js reply()): the model's family (the one
// the provider says answered, when it says), how it was reached, and the part of Bridge AI that
// asked (usagelog.js FEATURES). And its tokens (usagelog.js usageOf: in, the cache included, and
// out), but for one through an agent's sign-in: that agent's own logs have it (agentTokens()).
const VIA = (route) => (route === 'cli' ? 'signin' : route === 'bridge' ? 'builtin' : /^(ollama|lmstudio)$/.test(route) ? 'local' : /^(azure|bedrock|vertex)$/.test(route) ? 'cloud' : 'key')
export async function answered(id, feature, said, usage = null) {
  const [route, ...rest] = String(id || '').split(':')
  await addAll([`models.${familyOf(said || rest.join(':') || route)}`, `models.via.${VIA(route)}`, NAMES.has(`ai.${feature}`) ? `ai.${feature}` : 'ai.other'])
  const tokens = (usage?.in || 0) + (usage?.out || 0)
  if (route !== 'cli') { await amount('tokens.models', tokens); await amount(`tokens.vendor.${vendorOf(said || rest.join(':') || route)}`, tokens) }
}
// An answer that failed (reason: key, limit, timeout or other), not one you stopped.
export const modelFailed = (reason) => add(NAMES.has(`fail.model.${reason}`) ? `fail.model.${reason}` : 'fail.model.other')
// Why an answer failed, as modelFailed says it: the key or sign-in refused, a usage or rate
// limit, too long, or anything else.
export function failReason(e) {
  const s = `${e?.code || ''} ${e?.status || ''} ${e?.message || e || ''}`
  if (e?.code === 'limit' || /\b429\b|rate.?limit|usage limit|quota|out of (credits|usage)|hit your/i.test(s)) return 'limit'
  if (/\b40[13]\b|unauthori[sz]ed|forbidden|invalid.{0,20}(api.?)?key|api key|\bno .{0,40}key\b|key saved|needs its key|turned the key down|authenticat|not signed in|sign in|log ?in/i.test(s)) return 'key'
  if (e?.name === 'TimeoutError' || /timed? ?out|timeout|took too long|ETIMEDOUT/i.test(s)) return 'timeout'
  return 'other'
}
// A failure people saw, by its cause (fail.<area>.<reason>: failures.js), as the list names it: one
// that isn't on it counts as its area's other. Never what it was about.
export const causeOf = (cause) => (!/^fail\.[a-z]/.test(String(cause)) ? null : NAMES.has(cause) ? cause : NAMES.has(`fail.${String(cause).split('.')[1]}.other`) ? `fail.${String(cause).split('.')[1]}.other` : null)
export const failure = (cause) => (causeOf(cause) ? add(causeOf(cause)) : Promise.resolve())
// An agent at its plan's usage limit (kind: claude, codex, gemini, else other).
export const limited = (kind) => add(NAMES.has(`limits.${kind}`) ? `limits.${kind}` : 'limits.other')
// Something an agent needed you for, answered: on the phone or here, and how long it waited.
export function needAnswered({ waited = null, phone = false } = {}) {
  const fast = waited == null ? null : waited < 60e3 ? 'needs.within.1m' : waited < 600e3 ? 'needs.within.10m' : waited < 3600e3 ? 'needs.within.1h' : 'needs.later'
  return addAll([phone ? 'needs.answered.phone' : 'needs.answered.desktop', ...(fast ? [fast] : [])])
}
// Minutes of speech turned into text, by engine (parakeet, whisper, apple, or a service's id).
export const transcribed = (engine, seconds) => amount(AMOUNTS[`time.speech.${engine}`] ? `time.speech.${engine}` : 'time.speech.other', (seconds || 0) / 60)
// A bot's answer posted (platform: slack, discord, teams, else other).
export const botAnswered = (platform) => add(NAMES.has(`bots.answered.${platform}`) ? `bots.answered.${platform}` : 'bots.answered.other')
// A tool run (tools/index.js): which tool, and the way in (a right-click, a drop, ⌘K, the Tools
// page, Chief of Staff, the MCP server, its name said in a message box). Never a file or its name.
export const toolRan = (id, door) => addAll([NAMES.has(`tools.run.${id}`) ? `tools.run.${id}` : 'tools.run.other', NAMES.has(`tools.from.${door}`) ? `tools.from.${door}` : 'tools.from.other'])
// What a window says was used (POST /api/counts/add): only what's counted there, AI Assist's
// suggestions kept or dismissed, a phone asked about AI providers at setup or at first use and what
// it said (src/components/AiConsent.jsx), the floating card resized, Appearance's look (an accent of
// your own or a wallpaper turned on, a theme file imported, the terminal's font changed: never
// which; Home's tiles solid or glass and the density picked), a job handed to Chief of Staff from Tools (tools.ask.<job>), a local tool worked out in the
// window (tools.run.<tool>: Format JSON, Change Case…, and Screenshot Studio's pictures made, which
// never reach this computer's tools); and
// what the desktop app counts itself, its menu in the menu bar opened and what was picked in it, by
// kind (desktop/menubar.js); and something shared from a phone to its share sheet (src/share/out.js):
// what kind of thing and which way, never which or its name. One pattern (look-file reads it); only
// names on the list (add) count. And a failure the window saw itself (the mic not allowed, the
// computer not answering): its cause, fail.<area>.<reason>, never what it was about.
const LOCAL = new Set(TOOLS.filter((x) => x.local || x.link === 'screenshot').map((x) => `tools.run.${x.id}`))
const ownTool = (name) => !String(name).startsWith('tools.run.') || LOCAL.has(String(name))
export const fromWindow = (name) => (/^(assist\.(accepted|dismissed)\.[a-z]+|consent\.(asked|allowed)\.(setup|later)|float\.resized|insights\.shared|look\.(accent\.on|wallpaper\.on|theme\.imported|terminal\.font|homeTiles\.(solid|glass)|density\.(comfortable|compact))|menuBar\.[a-zA-Z]+|share\.(meeting|file|studio|result|via\.(app|web|download))|tools\.ask\.[a-z-]+|tools\.run\.[a-z-]+|fail\.[a-z][a-zA-Z]+\.[a-z][a-zA-Z]+)$/.test(String(name)) && ownTool(name) ? add(name) : Promise.resolve())

// A phone opening Bridge AI on this computer (phone.sessions; key: the phone's device, or tailnet):
// once a visit, a new visit after half an hour without one.
const visits = new Map()
export function phoneVisit(key) {
  const t = Date.now(), last = visits.get(key)
  visits.set(key, t)
  return last && t - last < 30 * 60e3 ? Promise.resolve() : add('phone.sessions')
}

// First-time milestones (firsts.*): each counted once on this computer, the week it happens. The
// ones reached are kept in telemetry/firsts.json (forgotten, as the rest is, when sharing is off).
const FIRSTS = path.join(DIR, 'firsts.json')
let firstsDone = null
export async function first(what) {
  if (!sharing() || !NAMES.has(`firsts.${what}`)) return
  firstsDone ||= fs.promises.readFile(FIRSTS, 'utf8').then(JSON.parse, () => [])
  const done = await firstsDone
  if (done.includes(what)) return
  done.push(what)
  await fs.promises.mkdir(DIR, { recursive: true })
  await fs.promises.writeFile(FIRSTS, JSON.stringify(done))
  await add(`firsts.${what}`)
}
// Words dictated (the count, never the words).
export const dictated = (text) => amount('words.dictated', String(text || '').split(/\s+/).filter(Boolean).length)

// How long Bridge AI has been on this computer, from when its data folder was made.
async function installAge() {
  const st = await fs.promises.stat(DATA).catch(() => null)
  const born = st && (st.birthtimeMs > 0 ? st.birthtimeMs : st.ctimeMs)
  if (!born) return null
  const weeks = (now() - born) / (7 * 864e5)
  return weeks < 1 ? 'week 1' : weeks < 4 ? '2-4 weeks' : weeks < 12 ? '5-12 weeks' : '13+ weeks'
}
// A week's report, exactly as it's sent.
export function report(w) {
  const c = w.about || {}
  return {
    schema: SCHEMA.schema,
    week: w.week,
    app: c.app, ...channelOf(c), os: c.os, osVersion: c.osVersion, arch: c.arch, chip: c.chip, memory: c.memory, cores: c.cores,
    install: c.install, layout: c.layout, runtime: c.runtime, phone: c.phone, phones: c.phones, computers: c.computers,
    installAge: w.installAge || null,
    daysActive: w.days.length,
    recentWeeks: Math.min(4, (w.before || 0) + (used(w) ? 1 : 0)),
    activeTime: timeRange(w.active),
    openTime: timeRange(w.open),
    features: features({ ...(c.features || {}), ...(w.window || {}) }),
    agents: (c.agents || []).filter((k) => AGENT_KINDS.has(k)).sort(),
    counts: Object.fromEntries(Object.entries(w.counts).filter(([k, n]) => NAMES.has(k) && n > 0).sort(([a], [b]) => a.localeCompare(b)).map(([k, n]) => [k, bucket(n)])),
    amounts: Object.fromEntries(amountsOf(w).map(([k, n]) => [k, RANGE[AMOUNTS[k].ranges](n)])),
    totals: Object.fromEntries(amountsOf(w).filter(([k]) => AMOUNTS[k].total).map(([k, n]) => [k, twoFigures(n)])),
    nonce: w.nonce,
  }
}
// A week's amounts that aren't 0, by name: its own, and the tokens agents used (agentTokens()).
function amountsOf(w) {
  const all = { ...(w.amounts || {}) }
  for (const [k, n] of Object.entries(w.agentTokens || {})) all[k] = (all[k] || 0) + n
  return Object.entries(all).filter(([k, n]) => AMOUNTS[k] && n > 0).sort(([a], [b]) => a.localeCompare(b))
}
// A total as it's sent: two significant figures (3,417,882 as 3,400,000; 7.25 minutes as 7.3).
export const twoFigures = (n) => (n > 0 ? Number(Number(n).toPrecision(2)) : 0)
// When an ISO week starts and ends, on this computer's calendar: [Monday 00:00, the next one).
export function weekSpan(w) {
  const [y, n] = String(w).split('-W').map(Number)
  const jan4 = new Date(y, 0, 4)
  const start = new Date(y, 0, 4 - ((jan4.getDay() + 6) % 7) + (n - 1) * 7)
  return [start.getTime(), new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7).getTime()]
}
// The tokens Claude Code and Codex used for Bridge AI in a week, from their own logs (usagesplit.js
// viaBridge): looked up as the week's report is shown or sent, rather than counted as they go.
async function agentTokens(w) {
  if (!sharing()) return w
  const [from, to] = weekSpan(w.week)
  const { viaBridge } = await import('./usagesplit.js')
  const out = {}
  for (const kind of ['claude', 'codex']) {
    const { tokens, byModel } = await viaBridge(kind, from, to).catch(() => ({ tokens: 0, byModel: {} }))
    if (!(tokens > 0)) continue
    out[`tokens.agents.${kind}`] = tokens
    for (const [model, n] of Object.entries(byModel)) out[`tokens.vendor.${vendorOf(model)}`] = (out[`tokens.vendor.${vendorOf(model)}`] || 0) + n
  }
  return { ...w, agentTokens: out }
}
// The update channel (stable, early or nightly), for Early Access from a Bold Bridge account who the
// code is for (the account's id; none with no code), and the staged rollout's bucket (0-99, random):
// each version's counts and crashes, told apart by channel and by how soon it reached a computer.
const channelOf = (c) => ({ channel: ['early', 'nightly'].includes(c.channel) ? c.channel : 'stable', tester: c.channel === 'early' && c.tester ? String(c.tester).slice(0, 32) : null, rollout: Number.isInteger(c.rollout) ? c.rollout : null })
// Only the features on the public list, each with one of its values.
const FEATURES = SCHEMA.features || {}
const AGENT_KINDS = new Set(SCHEMA.agents || [])
const features = (f) => Object.fromEntries(Object.keys(FEATURES).sort().filter((k) => FEATURES[k].values.includes(f[k])).map((k) => [k, f[k]]))
// What a window of Bridge AI says about itself, once as it opens: its language and its look. (And
// that one has opened here, while that matters: A server no window looks at.)
export async function windowSaid(b = {}) {
  if (byDefault() && !told() && !cfg.counts?.window) saveSettings({ counts: { window: dayOf() } })
  if (!sharing()) return { counted: false }
  const w = await current()
  w.window = features({ language: b.language, appearance: b.appearance, theme: b.theme })
  later()
  return { counted: true }
}
// What Settings shows: whether sharing is offered here and on, where reports go, what can be
// counted, and the reports sent.
export async function status() {
  const sent = await fs.promises.readdir(SENT).then((f) => f.filter((x) => /^\d{4}-W\d\d\.json$/.test(x)).map((x) => x.slice(0, -5)).sort().reverse(), () => [])
  let to = null
  try { to = endpoint() ? new URL(endpoint()).host : null } catch { /* not a link */ }
  return {
    available: !!to && !refused(),
    refused: refused(),
    problem: refused() ? null : where().problem, // the address set for them isn't one
    share: sharing(),
    // The card, until you choose: on by default, not chosen (StatsNotice.jsx).
    notice: sharing() && cfg?.counts?.share !== true,
    told: told(), // what's counted can go: the card has been on screen, or you turned it on
    to,
    stopped: cfg?.counts?.stopped || null,
    counters: SCHEMA.counters,
    amounts: Object.fromEntries(Object.entries(AMOUNTS).map(([k, v]) => [k, v.about])),
    sent,
  }
}
// The next report, exactly as it would go: a week that's over and waiting first, else this week so
// far (it goes once the week is over). While sharing is off nothing is counted, so it's a week with
// no counts: what a report says about this install, and nothing else.
export async function preview() {
  if (!sharing()) return { share: false, week: weekOf(), report: report({ ...(await fresh(weekOf())), nonce: '(new for each report)' }) }
  const waiting = (await pending())[0]
  const w = waiting ? JSON.parse(await fs.promises.readFile(fileOf(waiting), 'utf8')) : await current()
  return { share: true, week: w.week, report: report(await agentTokens(w)), goes: waiting ? 'next' : 'after this week', empty: !used(w) }
}
export async function sentReport(w) {
  if (!/^\d{4}-W\d\d$/.test(String(w))) throw new Error('No such week')
  return JSON.parse(await fs.promises.readFile(path.join(SENT, `${w}.json`), 'utf8'))
}

// The card that says it's on has been on screen (StatsNotice.jsx): from now on what's counted goes.
export function shown() {
  if (cfg?.counts?.shown) return status()
  saveSettings({ counts: { shown: new Date().toISOString().slice(0, 10) } })
  setTimeout(() => { send().catch(() => {}).then(() => sendFirst().catch(() => {})) }, Number(process.env.BRIDGE_COUNTS_FIRST_MS || 120000)).unref?.()
  return status()
}
// Turned on, or off. Off forgets what was counted and not sent yet.
export async function setShare(on) {
  if (on && (!endpoint() || refused())) throw new Error(refused() ? `Usage counts are off on this computer (${refused()})` : 'There\'s nowhere to send usage counts yet')
  saveSettings({ counts: { share: !!on, stopped: null } })
  // Turned on in an install's first week: its first report goes a little later, as it would have
  // from the start (sendFirst sends it once, never before this).
  if (on) setTimeout(() => { sendFirst().catch(() => {}) }, Number(process.env.BRIDGE_COUNTS_FIRST_MS || 120000)).unref?.()
  if (!on) {
    clearTimeout(writing)
    week = null
    day = null
    for (const f of await fs.promises.readdir(DIR).catch(() => [])) if (/^\d{4}-W\d\d\.json$/.test(f)) await fs.promises.rm(path.join(DIR, f), { force: true })
    await fs.promises.rm(DAYS, { recursive: true, force: true })
    await fs.promises.rm(LAST, { force: true })
    await fs.promises.rm(WEEKS, { force: true })
    await fs.promises.rm(FIRSTS, { force: true })
    firstsDone = null
  }
  return status()
}

// Weeks that are over and not sent yet, oldest first.
async function pending() {
  const w = weekOf()
  return (await fs.promises.readdir(DIR).catch(() => [])).filter((f) => /^\d{4}-W\d\d\.json$/.test(f)).map((f) => f.slice(0, -5)).filter((x) => x < w).sort()
}
// Each week that's over goes, once, while sharing is on. The endpoint can say stop (the project
// stops collecting): sharing turns off and Settings says why. A week that can't go stays for the
// next try, and is forgotten after eight weeks.
export async function send() {
  if (!sharing() || !told()) return { sent: [] }
  if (week && week.week !== weekOf()) { await flush(); week = null }
  const out = []
  for (const w of await pending()) {
    const file = fileOf(w)
    const kept = await fs.promises.readFile(file, 'utf8').then(JSON.parse, () => null)
    if (!kept || !used({ counts: {}, ...kept })) { await fs.promises.rm(file, { force: true }); continue }
    const body = report(await agentTokens(kept))
    let r
    try {
      r = await fetch(endpoint(), { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'bridge-ai' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) })
    } catch { break }
    const said = await r.json().catch(() => ({}))
    if (said?.stop) { saveSettings({ counts: { share: false, stopped: String(said.why || 'The project stopped collecting usage counts.').slice(0, 300) } }); await setShareOffQuietly(); break }
    if (!r.ok) { if (w < weekOf(new Date(now() - 8 * 7 * 864e5))) await fs.promises.rm(file, { force: true }); break }
    await fs.promises.mkdir(SENT, { recursive: true })
    await fs.promises.writeFile(path.join(SENT, `${w}.json`), JSON.stringify(body, null, 2))
    await fs.promises.rm(file, { force: true })
    out.push(w)
  }
  return { sent: out, days: sharing() ? await sendDays() : [] }
}
async function setShareOffQuietly() {
  week = null
  day = null
  for (const f of await fs.promises.readdir(DIR).catch(() => [])) if (/^\d{4}-W\d\d\.json$/.test(f)) await fs.promises.rm(path.join(DIR, f), { force: true })
  await fs.promises.rm(DAYS, { recursive: true, force: true })
}

// ---------- A day's report ----------
const DAYS = path.join(DIR, 'days')
const LAST = path.join(DIR, 'version.json') // the version this computer ran last, to tell an update
// The day a moment is in, on this computer's calendar: '2026-11-04'.
export const dayOf = (d = now()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
let day = null // { day, app, from, starts, crashed, active (minutes in use), nonce, about }
const sys = (c) => ({ os: c.os, arch: c.arch, install: c.install, ...channelOf(c) })
async function currentDay() {
  const d = dayOf()
  if (day?.day !== d) {
    const kept = await fs.promises.readFile(path.join(DAYS, `${d}.json`), 'utf8').then(JSON.parse, () => null)
    if (kept?.day === d) day = kept
    else {
      const last = await fs.promises.readFile(LAST, 'utf8').then(JSON.parse, () => null)
      day = { day: d, app: last?.app || null, from: null, starts: 0, crashed: false, active: 0, nonce: crypto.randomBytes(12).toString('hex'), about: {} }
    }
  }
  // The version now; an update during the day keeps the one it came from.
  const about = await context()
  if (about.app && about.app !== day.app) { if (day.app) day.from ||= day.app; day.app = about.app }
  day.about = sys(about)
  return day
}
async function writeDay() {
  if (!day) return
  await fs.promises.mkdir(DAYS, { recursive: true })
  await fs.promises.writeFile(path.join(DAYS, `${day.day}.json`), JSON.stringify(day))
  if (day.app) await fs.promises.writeFile(LAST, JSON.stringify({ app: day.app }))
}
// Bridge AI started, or crashed: written down on today's.
export async function launched() { if (!sharing()) return; const d = await currentDay(); d.starts++; await writeDay() }
export async function crashed() { if (!sharing()) return; const d = await currentDay(); d.crashed = true; await writeDay() }
// A day's report, exactly as it's sent.
export function dayReport(d) {
  const c = d.about || {}
  return { schema: SCHEMA.schema, day: d.day, app: d.app, from: d.from || null, ...channelOf(c), os: c.os, arch: c.arch, install: c.install, starts: bucket(d.starts), crashed: !!d.crashed, activeTime: minuteRange(d.active), nonce: d.nonce }
}
const dayEndpoint = () => { const w = endpoint(); try { return /\/v1\/week$/.test(w) ? w.replace(/\/v1\/week$/, '/v1/day') : new URL('/v1/day', w).href } catch { return null } }
// Each day that's over goes, once; one that can't is tried again, and forgotten after two weeks.
async function sendDays() {
  const today = dayOf()
  const out = []
  for (const f of (await fs.promises.readdir(DAYS).catch(() => [])).filter((x) => /^\d{4}-\d\d-\d\d\.json$/.test(x)).sort()) {
    const d = f.slice(0, -5)
    if (d >= today) continue
    const file = path.join(DAYS, f)
    const kept = await fs.promises.readFile(file, 'utf8').then(JSON.parse, () => null)
    if (!kept?.app) { await fs.promises.rm(file, { force: true }); continue }
    const body = dayReport(kept)
    let r
    try { r = await fetch(dayEndpoint(), { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'bridge-ai' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) }) } catch { break }
    const said = await r.json().catch(() => ({}))
    if (said?.stop) { saveSettings({ counts: { share: false, stopped: String(said.why || 'The project stopped collecting usage stats.').slice(0, 300) } }); await setShareOffQuietly(); break }
    if (!r.ok) { if (d < dayOf(new Date(now() - 14 * 864e5))) await fs.promises.rm(file, { force: true }); break }
    await fs.promises.mkdir(path.join(SENT, 'days'), { recursive: true })
    await fs.promises.writeFile(path.join(SENT, 'days', f), JSON.stringify(body, null, 2))
    await fs.promises.rm(file, { force: true })
    out.push(d)
  }
  return out
}

// The first report: once for an install, while it's in its first week (one that's older was here
// before there was such a report, and isn't new). It can't go (offline, the server down): tried
// again each time a week's is looked for, until the week is out.
const FIRST = path.join(SENT, 'first.json')
const firstEndpoint = () => { const w = endpoint(); try { return /\/v1\/week$/.test(w) ? w.replace(/\/v1\/week$/, '/v1/first') : new URL('/v1/first', w).href } catch { return null } }
// A first report, exactly as it's sent.
export function firstReport(born, c = {}) {
  return { schema: SCHEMA.schema, day: dayOf(new Date(born)), app: c.app || null, channel: channelOf(c).channel, os: c.os, arch: c.arch, install: c.install, nonce: crypto.randomBytes(12).toString('hex') }
}
export async function sendFirst() {
  if (!sharing() || !told() || !firstEndpoint()) return { sent: false }
  if (await fs.promises.access(FIRST).then(() => true, () => false)) return { sent: false }
  const keep = (what) => fs.promises.mkdir(SENT, { recursive: true }).then(() => fs.promises.writeFile(FIRST, JSON.stringify(what, null, 2)))
  const st = await fs.promises.stat(DATA).catch(() => null)
  const born = st && (st.birthtimeMs > 0 ? st.birthtimeMs : st.ctimeMs)
  if (!born || now() - born > 7 * 864e5) { await keep({ sent: false, why: 'Bridge AI was on this computer before first reports began, or for more than a week.' }); return { sent: false } }
  const body = firstReport(born, await context())
  let r
  try { r = await fetch(firstEndpoint(), { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'bridge-ai' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) }) } catch { return { sent: false } }
  const said = await r.json().catch(() => ({}))
  if (said?.stop) { saveSettings({ counts: { share: false, stopped: String(said.why || 'The project stopped collecting usage stats.').slice(0, 300) } }); await setShareOffQuietly(); return { sent: false } }
  // A server from before first reports (a fork's, not updated) says 404: there's nobody to tell.
  if (!r.ok && r.status !== 404) return { sent: false }
  await keep(r.ok ? body : { sent: false, why: 'The usage stats server takes no first reports.' })
  return { sent: r.ok }
}

// A minute of Bridge AI in use, said by a window of it (POST /api/counts/active): counted once a
// minute, however many windows and phones say so, to the part of Bridge AI it was in (area: one of
// the amounts' time.area.*, else other).
let lastActive = -1
export async function activity(area) {
  if (!sharing()) return { counted: false }
  const minute = Math.floor(now() / 60000)
  if (minute === lastActive) return { counted: false }
  lastActive = minute
  const w = await current()
  w.active = (w.active || 0) + 1
  const where = AMOUNTS[`time.area.${area}`] ? `time.area.${area}` : 'time.area.other'
  w.amounts ||= {}
  w.amounts[where] = (w.amounts[where] || 0) + 1
  today(w)
  later()
  // And on the day's: written down every five minutes in use, and as the server stops.
  const d = await currentDay()
  d.active = (d.active || 0) + 1
  if (d.active % 5 === 1) await writeDay()
  return { counted: true }
}
// A minute of Bridge AI running, once a minute (BRIDGE_COUNTS_MINUTE_MS: the tests' minute). A
// computer asleep doesn't run the timer, so the time it slept isn't counted.
const MINUTE_MS = Number(process.env.BRIDGE_COUNTS_MINUTE_MS || 60000)
let ticks = 0
async function running() {
  if (!sharing()) return
  const w = await current()
  w.open = (w.open || 0) + 1
  if (++ticks % 10 === 0) later() // written down every ten minutes, and as the server stops
  // A server that runs past midnight has a day's report for each day it ran.
  if (day?.day !== dayOf()) { await currentDay(); await writeDay() }
}

// Looks for a week to send two minutes after the server starts (and sends an install's first
// report then), then every six hours; and counts the minutes it runs. On by default and not said
// yet: the log says so, for a server no window looks at (waiting).
export function start() {
  launched().catch(() => {})
  waiting()
  // (Told by the day passing, between two looks: Bridge AI's relay hears it now, as when the card shows.)
  let byDay = waited()
  const tick = () => {
    if (!byDay && waited() && !cfg?.counts?.shown) toldLater()
    byDay = waited()
    return send().catch(() => {}).then(() => sendFirst().catch(() => {}))
  }
  setTimeout(tick, Number(process.env.BRIDGE_COUNTS_FIRST_MS || 120000)).unref?.()
  setInterval(tick, 6 * 3600 * 1000).unref?.()
  setInterval(() => running().catch(() => {}), MINUTE_MS).unref?.()
}
// Stopping: this week's counts and today's are written down first (the server's last moment, so at once).
process.on('exit', () => {
  if (week && sharing() && (used(week) || week.open > 0)) try { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(fileOf(week.week), JSON.stringify(week)) } catch { /* next time */ }
  if (day && sharing() && day.app) try { fs.mkdirSync(DAYS, { recursive: true }); fs.writeFileSync(path.join(DAYS, `${day.day}.json`), JSON.stringify(day)) } catch { /* next time */ }
})
