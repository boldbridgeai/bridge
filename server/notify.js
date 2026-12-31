// Notifications: when an agent starts waiting on you, finishes, or a usage quota runs low, tell
// you on every channel you've set up (phone and browser push today; chat apps can plug in the same
// way). Each channel is { name, ready(), send(note) }.
//
// A note is { kind: 'needs-you' | 'finished' | 'quota' | 'routine' | 'screen' | 'tool' | 'week' | 'test', title, body, paneId?,
// url, tag, actions?, onlyHere?, skip? }. actions are answer buttons ({ action, title, token, safe? };
// safe: it lets nothing happen, so a phone app takes it on a locked phone too); onlyHere
// means you're at the computer, so only its own devices get it; skip, devices left out (push.js).
// Settings: "notify": { "needsYou": true, "finished": true, "quotaBelow": 15 (percent left; 0 = off),
// "phoneAtComputer": false, "actions": true, "inbox": true (files landed in Bridge AI Inbox, said by
// the desktop app: transfers.js), "week": true (last week from Insights, on Monday: insights.js) }.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { cacheFile, writeFileAtomic } from './paths.js'
import { askRead } from './askread.js'
import { paneKey, inView, paneOfKey, adopt } from './scope.js'
import { agentName } from '../shared/agentname.js'
import { parseScreen, markOf, steady, lets, leftOut, turnsDown } from '../src/components/questionParse.js'
import { shown, hasUnseen } from '../shared/unseen.js'

const channels = new Set()
export const use = (channel) => { channels.add(channel); return channel }
export const active = () => [...channels].some((c) => c.ready())
let rt = null // the runtime, to read an agent's screen and answer it
export const useRuntime = (r) => { rt = r }
// A video or a sound a finished agent's last words name, in its folder (index.js): its notification
// opens it in Files, where it plays.
let lastFile = () => null
export const useLastFile = (fn) => { lastFile = fn }

export async function send(note) {
  const ready = [...channels].filter((c) => c.ready())
  const results = await Promise.all(ready.map((c) => Promise.resolve().then(() => c.send(note)).then((r) => ({ channel: c.name, ...r }), (e) => ({ channel: c.name, error: e.message }))))
  return results
}

// ---------- You at the computer ----------
// Bridge AI on this computer says when its window is in front (in the desktop app, only while
// you've touched the computer lately) and when you type or click in it. Meanwhile your phone stays
// quiet: you'd see it here anyway. The computer's own notifications aren't affected.
const AWAY = 2 * 60 * 1000
const fronts = new Map() // window id -> when it last said it's in front
let lastInput = 0
export function presence({ id, focused, input, idle }) {
  const now = Date.now()
  if (input) lastInput = now
  for (const [k, t] of fronts) if (now - t > 75000) fronts.delete(k)
  if (focused && !(idle >= AWAY / 1000)) fronts.set(String(id), now)
  else fronts.delete(String(id))
}
export const atComputer = () => Date.now() - lastInput < AWAY || [...fronts.values()].some((t) => Date.now() - t < 75000)
// How a note reaches you: only on this computer while you're at it, and without a sound while
// Bridge AI's sounds are off (the speaker in the top bar).
const reach = (cfg) => ({ ...(cfg.notify?.phoneAtComputer || !atComputer() ? {} : { onlyHere: true }), ...(cfg.alertSounds === false ? { silent: true } : {}) })

// ---------- Muted agents ----------
// Muted from an agent's ⋯ menu, by pane (filed per herdr session, see scope.js), until you unmute it.
const MUTED = cacheFile('muted.json')
let muted = new Set((() => { try { return JSON.parse(fs.readFileSync(MUTED, 'utf8')) } catch { return [] } })())
const saveMuted = () => { fs.mkdirSync(path.dirname(MUTED), { recursive: true }); writeFileAtomic(MUTED, JSON.stringify([...muted])) }
function mutedNow() {
  const byKey = Object.fromEntries([...muted].map((k) => [k, true]))
  if (adopt(byKey)) { muted = new Set(Object.keys(byKey)); saveMuted() }
  return muted
}
export const isMuted = (paneId) => mutedNow().has(paneKey(paneId))
export function mute(paneId, on, live = []) {
  const key = paneKey(paneId)
  if (on) mutedNow().add(key)
  else mutedNow().delete(key)
  // Agents that are gone don't need remembering (another session's are only out of view).
  muted = new Set([...muted].filter((k) => k === key || !inView(k) || live.includes(paneOfKey(k))))
  saveMuted()
}

// ---------- What an agent is asking ----------
// Read from its screen the way its question card is: the question in a line or two, and, when
// it's simple (yes or no, or two short choices, all on one screen), the answers a notification
// button can give. Anything else gets no buttons, and the notification opens the app. One that lets
// something happen has a Yes only where all of what it's about shows with it (whole): the command, or
// the edit's own lines, not a line of it. A character that wouldn't show as it is shows as its code.
const tidy = (s) => String(s || '').replace(/^[☐☒✔●❯›>\s]+/, '').replace(/\s+/g, ' ').trim()
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
const yesNo = (label) => {
  const l = tidy(label).replace(/\s*\((?:[a-z]|esc|enter|shift\+tab)\)$/i, '')
  // "No, and tell Claude what to do differently (esc)": No. A Yes that does more than say yes says so
  // ("Yes, and auto-accept edits"); "Yes, proceed" doesn't.
  if (/^yes\b/i.test(l)) return /^yes(?:, proceed)?$/i.test(l) ? 'Yes' : l
  // And a No that does more than say no says so too ("No, run it without the sandbox").
  return /^no\b/i.test(l) && !(NO.test(l) && turnsDown({}, { label: l })) ? l : l.split(/[,(]/)[0].trim()
}
// The ways agents say a plain No: alone, or with what happens next, which is nothing. Any other says all of
// its words, and isn't one here: a notification's No is pressed at a glance, on a locked phone too.
const NO = /^no(?:,? (?:(?:and )?tell \w[\w .-]{0,30} what to do differently|keep planning|suggest changes|exit|quit|cancel|go back|not now|don['’]t (?:trust|run|allow) (?:it|this)|reject (?:it|this|this change)))?$/i
// A plain No, which lets nothing happen: not "No sandbox", nor "Don't ask again".
const isNo = (title) => /^(?:no|deny|cancel|reject|decline)$/i.test(String(title || '').trim())
const arrowSteps = (q, o) => { const d = o.i - Math.max(0, q.at); return [...(d ? [{ keys: Array(Math.abs(d)).fill(d > 0 ? 'down' : 'up') }] : []), { keys: ['enter'] }] }
// The first line of what it's about, past a heading of its panel's ("Edit file", "Ready to code?") or
// Codex's reason: its command, where it has one.
const firstOf = (shows) => { const ls = String(shows?.text || '').split('\n').map(tidy).filter(Boolean); return (shows?.codex && ls.find((l) => /^\$ /.test(l))) || ls.find((l, i) => !(i === 0 && ls.length > 1 && /^[A-Z][\w ]{1,30}\??$/.test(l))) || '' }
export const MORE = 'Open to see all of it' // (a notification's last line, where it doesn't show whole)
const WHOLE = { lines: 60, chars: 2000 } // longer than this is read in the agent's own view
const ASK = 140 // (the question's own line)
const BRIEF = { lines: 4, chars: 240 } // and longer than this doesn't show whole in a notification
const within = (s, m) => s.length <= m.chars && s.split('\n').length <= m.lines
export function question(ansi) {
  const q = parseScreen(ansi)
  if (!q) {
    // No menu: a plain "Continue? (y/n)" and the like. Say it; answering is for the app.
    // eslint-disable-next-line no-control-regex
    const line = String(ansi || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split(/\r?\n/).map(tidy).filter(Boolean).slice(-8).findLast((l) => l.includes('?'))
    return line ? { text: clip(line, 160), simple: null } : null
  }
  const lines = (q.kind === 'menu' ? q.ask : [q.title]).map(tidy).filter(Boolean)
  const ask = lines.findLast((l) => l.includes('?')) || lines.at(-1) || (q.kind === 'review' ? 'Review your answers' : '')
  // What it's about: the command or file under a heading like "Bash command". Antigravity CLI's,
  // from its own prompt only (questionParse.js roles): all of it where it's short enough to show
  // whole, else its end, never the conversation over it.
  const agy = !!q.roles
  const cmd = agy ? String(q.context || '').split('\n').map((l) => l.trim()).filter(Boolean) : null
  const whole = agy && !q.terminal && cmd.length > 0 && within(cmd.join('\n'), BRIEF) && !leftOut(cmd.join('\n')) && !hasUnseen(cmd.join('\n'))
  // All of what it's about, where the screen is certain to show it all (questionParse.js wholeOf;
  // Antigravity CLI's as above). may: it lets something happen, so it's answered only under all of it.
  const own = agy ? (whole ? cmd.join('\n') : null) : q.shows?.all && ask.length <= ASK && within(q.shows.text, WHOLE) ? q.shows.text : null
  const may = lets(q)
  const about = agy ? (q.terminal ? 'Open in Terminal to answer' : whole ? cmd.join('\n') : `…${cmd.join('\n').slice(-200)}\n${MORE}`)
    : may ? (own && within(own, BRIEF) ? own : [q.shows?.bare ? '' : clip(firstOf(q.shows), 100), MORE].filter(Boolean).join('\n'))
      : clip(firstOf(q.shows) || lines.filter((l, i) => l !== ask && !(i === 0 && lines.length > 1 && /^[\w ]{1,30}$/.test(l)))[0] || '', 100)
  const text = shown([clip(ask, ASK), about].filter(Boolean).join('\n'))
  let simple = null
  if (q.kind !== 'review' && !q.multi && !q.tabs.length) {
    if (q.shortcuts) {
      simple = q.options.slice(0, 3).map((o) => ({ n: o.key || o.n, title: shown(o.label), steps: [{ keys: [o.key || o.n] }], ...(isNo(o.label) ? { no: true } : {}) }))
    } else if (agy) {
      // Antigravity CLI's: Approve (its plain Yes) and Deny (its plain No), only where what it asks
      // about shows whole above them; its "always" answers are chosen in its terminal.
      simple = whole && q.roles.approve && q.roles.deny ? [{ n: q.roles.approve, title: 'Approve' }, { n: q.roles.deny, title: 'Deny', no: true }] : null
    } else {
      const yes = q.options[0] && /^yes\b/i.test(q.options[0].label) ? q.options[0] : null
      const no = q.options.find((o) => /^no\b/i.test(o.label))
      const picks = yes && no ? [[yes, yesNo(yes.label)], [no, yesNo(no.label)]]
        : q.options.length === 2 && q.options.every((o) => o.label.length <= 24) ? q.options.map((o) => [o, tidy(o.label)]) : null
      // A menu without numbers is answered with its arrows and Enter.
      simple = picks?.map(([o, title]) => ({ ...(q.arrows ? { n: `@${o.i}`, steps: arrowSteps(q, o) } : { n: o.n }), title: shown(title), ...(isNo(title) ? { no: true } : {}) })) || null
    }
  }
  // (All of it, what it's about included: two commands or two edits that end alike are two questions.
  // The same at each look, however its agent has drawn it since: steady.)
  const id = crypto.createHash('sha256').update(steady(markOf(q), q, may && !own)).digest('base64url').slice(0, 22)
  // permission: it asks to go ahead. whole: all of what it's about; without it, a permission has only
  // its No from here. brief: it shows whole in a notification too. may: its Yes needs all of it shown.
  const first = simple?.[0]?.title || ''
  const permission = /^(?:approve|allow)\b/i.test(first) || (/^yes\b/i.test(first) && simple.some((o) => /^no\b/i.test(o.title)))
  const some = may && !own ? simple?.filter((o) => o.no) : simple
  return { text, id, simple: some?.length ? some : null, permission, whole: own, may, brief: !may || (!!own && within(own, BRIEF)) }
}
// A cloud agent (cloud.js) has no screen: it says what it's waiting for itself. Nor does a
// question Codex asked while working (asks.js): it's in its log, and it's answered in the app.
const asking = (a) => (a.cloud ? Promise.resolve(a.cloud.ask ? { text: a.cloud.ask, simple: null } : null)
  : a.asking ? Promise.resolve({ text: clip(a.asking.title, 160), simple: null })
  : rt ? askRead(rt, a.paneId).then(question, () => null) : Promise.resolve(null))

// ---------- Answer buttons ----------
// Each button carries a token signed with a key that lasts only as long as this server, bound to
// the agent, the question on its screen and that moment (the agent's state counter). It works
// once, for 10 minutes, and only while the same question is still there; otherwise the app opens.
const KEY = crypto.randomBytes(32)
const TOKEN_MS = 10 * 60 * 1000
const used = new Map() // token id -> when it expires
const sign = (s) => crypto.createHmac('sha256', KEY).update(s).digest('base64url')
const token = (claims) => { const body = Buffer.from(JSON.stringify(claims)).toString('base64url'); return `${body}.${sign(body)}` }
function claimsOf(t) {
  const [body, mac] = String(t || '').split('.')
  if (!body || !mac) return null
  const want = Buffer.from(sign(body))
  const got = Buffer.from(mac)
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null
  try { return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) } catch { return null }
}
function buttons(a, q) {
  if (!q?.simple || !q.brief) return []
  const claims = { p: a.paneId, s: a.seq, h: q.id, i: crypto.randomBytes(9).toString('base64url'), x: Date.now() + TOKEN_MS }
  return q.simple.map((o, j) => ({ action: `a${j}`, title: o.title, token: token({ ...claims, k: o.n }), ...(o.no ? { safe: true } : {}) }))
}
// The app opens its needs-you inbox at that agent's question (older apps open the agent).
export const linkTo = (paneId) => `/?agent=${encodeURIComponent(paneId)}&ask=1&inbox=1`
// What else waits on you, under a needs-you notification's question.
export function alsoWaiting(agents, a) {
  const more = (agents || []).filter((x) => x !== a && x.paneId !== a.paneId && x.status === 'blocked' && !isMuted(x.paneId)).length
  return more ? `\n${more === 1 ? '1 more waits on you' : `${more} more wait on you`}` : ''
}

// ---------- Other buttons ----------
// A notification's buttons for something besides an agent's question (Remote Screen's Stop and
// Block This Device, screentell.js): signed the same way, each carried out by what registered its
// kind (onButton: fn(args, { by }) gives { ok, said }), once, within its time.
const doers = new Map()
export const onButton = (kind, fn) => { doers.set(kind, fn) }
export const button = (kind, args, { action, title, safe = false, ms = 12 * 3600 * 1000 }) => ({ action, title, ...(safe ? { safe: true } : {}), token: token({ b: kind, a: args, i: crypto.randomBytes(9).toString('base64url'), x: Date.now() + ms }) })
async function pressed(c, ctx) {
  const now = Date.now()
  for (const [k, x] of used) if (x < now) used.delete(k)
  if (c.x < now) return { ok: false, why: 'expired', url: '/' }
  if (used.has(c.i)) return { ok: false, why: 'used', url: '/' }
  const fn = doers.get(c.b)
  if (!fn) return { ok: false, why: 'not-valid', url: '/' }
  used.set(c.i, c.x)
  try { return { url: '/', ...(await fn(c.a || {}, ctx)) } } catch (e) { return { ok: false, why: 'changed', said: e.message, url: '/' } }
}

// A button was pressed: type that answer if the same question is still waiting, else say why
// (and where to open the app instead). ctx: { by }, the device it was pressed on, for another kind.
export async function answer(t, ctx = {}) {
  const c = claimsOf(t)
  if (c?.b) return pressed(c, ctx)
  if (!c || !rt) return { ok: false, why: 'not-valid', url: c ? linkTo(c.p) : '/' }
  const url = linkTo(c.p)
  const now = Date.now()
  for (const [k, x] of used) if (x < now) used.delete(k)
  if (c.x < now) return { ok: false, why: 'expired', url }
  if (used.has(c.i)) return { ok: false, why: 'used', url }
  ctx.hold?.() // (throws while an agent has this computer's screen with nobody at it: the button stays good)
  used.set(c.i, c.x)
  // (Its words were all of it: buttons.)
  return { ...(await pick(c.p, { seq: c.s, qid: c.h, n: c.k }, { all: true })), url, paneId: c.p }
}

// Type one of a question's simple answers (n), if the agent is still waiting on that same question
// (qid, and seq: the wait it was asked in). The needs-you inbox answers this way too (needsyou.js).
// Turned down, it says what changed (what): the agent's gone, isn't waiting (its state), waits
// anew, asks something else, or has no such answer.
// shown: all of what it's about, as the page had it on show (NeedsYou.jsx answerIt): an answer that
// lets something happen is typed only with the words it's for. A page or a computer from before that
// sends none, and it's opened to answer. all: a notification, which said all of it.
// One at a time for each agent: it may ask its next question the moment this one's answered, in the
// same wait, so an answer from another device at that moment is checked against what's up by then.
const turns = new Map() // paneId -> the answer being typed
const REDRAW_MS = 250
export function pick(paneId, o, { all = false } = {}) {
  const p = (turns.get(paneId) || Promise.resolve()).then(() => typeIt(paneId, o, all))
  const over = p.catch(() => {}).then(() => { if (turns.get(paneId) === over) turns.delete(paneId) })
  turns.set(paneId, over)
  return p
}
async function typeIt(paneId, { seq, qid, n, shown: had }, all) {
  if (!rt) return { ok: false, why: 'changed', what: 'gone' }
  // Whether it still waits as it did: what it does now, if not.
  const since = async () => {
    const a = (await rt.fleet()).agents.find((x) => x.paneId === paneId)
    return !a ? 'gone' : a.status !== 'blocked' ? a.status : seq != null && a.seq !== seq ? 'another wait' : null
  }
  const over = (what) => ({ ok: false, why: 'changed', what })
  let now = await since()
  if (now) return over(now)
  // (Read as its agent draws it again, it's another text for an instant: looked at once more before it's
  // turned down, in the same wait. It's typed only where a look has the very question it's for, all the same.)
  const look = async () => { const q = question(await askRead(rt, paneId, { fresh: true })); return { q, o: q?.id === qid && q.simple?.find((x) => x.n === n) } }
  const shows = ({ q, o }) => !!o && (!q.may || !!o.no || all || had === q.whole)
  let at = await look()
  if (!shows(at)) {
    await new Promise((r) => setTimeout(r, REDRAW_MS))
    now = await since()
    if (now) return over(now)
    at = await look()
  }
  const { q, o } = at
  if (!o) return { ok: false, why: 'changed', what: q?.id !== qid ? 'another question' : 'no such answer' }
  if (!shows(at)) return { ok: false, why: 'open', message: 'Open it to answer.' }
  await rt.input(paneId, o.steps || [{ keys: [n] }])
  // Still asking the same thing a moment later: the keys didn't take. Over to the app.
  await new Promise((r) => setTimeout(r, 800))
  if (question(await askRead(rt, paneId))?.id === qid) return { ok: false, why: 'not-taken' }
  return { ok: true, answered: o.title }
}

// ---------- Agents ----------
const seen = new Map() // paneId -> { status, seq }
const away = new Set() // panes being reopened as the server started
let primed = false
// Another herdr session in view: its agents are new to us, not news, and the last session's
// agents only left the view (they didn't finish). Called before the first fleet of that session.
export function forget() { seen.clear(); primed = false }
// An agent whose working and stopping isn't news just now: a long session being tidied while you're
// idle (compact.js).
let quiet = () => false
export const quietWhile = (fn) => { quiet = fn }
const labelOf = (a) => (a.chief ? (a.thread && !a.thread.main ? `Chief of Staff · ${a.thread.name}` : 'Chief of Staff') : agentName(a))

// ---------- Agents that couldn't be reopened ----------
// Said once for each, and remembered across starts (Bridge AI starting over and over tries each of
// them every time): again only once it has been back, and not within the hour.
const NOT_BACK = cacheFile('not-reopened.json')
const AGAIN_MS = 3600 * 1000
let toldOf = null // pane key -> { at (when it was said), back (it has been back since) }
const toldNow = () => { if (!toldOf) { try { toldOf = JSON.parse(fs.readFileSync(NOT_BACK, 'utf8')) || {} } catch { toldOf = {} } } return toldOf }
const saveTold = () => { try { fs.mkdirSync(path.dirname(NOT_BACK), { recursive: true }); writeFileAtomic(NOT_BACK, JSON.stringify(toldOf)) } catch { /* next time */ } }
function notBack(a, cfg) {
  const told = toldNow()
  const key = paneKey(a.paneId)
  const was = told[key]
  if (was && !was.back) return
  const lately = was && Date.now() - was.at < AGAIN_MS
  told[key] = { at: lately ? was.at : Date.now() }
  saveTold()
  if (lately || cfg.notify?.needsYou === false || isMuted(a.paneId) || a.helper?.list) return
  send({ kind: 'needs-you', title: `${labelOf(a)} couldn't be reopened`, body: `${a.cantReopen} Open it to try again.`, paneId: a.paneId, url: linkTo(a.paneId), tag: `agent-${a.paneId}`, ...reach(cfg) })
}
// Back, or closed: once the hour is over, nothing to remember of it.
function forgetBack(agents) {
  const told = toldNow()
  let changed = false
  for (const [key, was] of Object.entries(told)) {
    if (!inView(key)) continue
    const a = agents.find((x) => x.paneId === paneOfKey(key))
    if (a?.reopening || a?.cantReopen) continue
    if (Date.now() - was.at >= AGAIN_MS) { delete told[key]; changed = true } else if (!was.back) { was.back = true; changed = true }
  }
  if (changed) saveTold()
}

export function onFleet(fleet, cfg = {}) {
  const want = cfg.notify || {}
  if (!fleet.down) forgetBack(fleet.agents || [])
  for (const a of fleet.agents || []) {
    if (a.cantReopen) notBack(a, cfg)
    if (a.reopening || a.cantReopen) { away.add(a.paneId); continue } // (not back yet: no other news of it)
    const before = seen.get(a.paneId)
    // (Back with what it had finished before Bridge AI started again: said then.)
    if (away.delete(a.paneId) && !before && a.status === 'done') { seen.set(a.paneId, { status: a.status, seq: a.seq }); continue }
    seen.set(a.paneId, { status: a.status, seq: a.seq })
    // A change to "needs you" or "finished", or a new agent that shows up already there (after
    // the first look, so a restart doesn't announce everything again).
    const changed = before ? before.status !== a.status || before.seq !== a.seq : primed
    // (Not the Slack Bot's answering agents: the front desk says when an answer waits, frontdesk.js.)
    if (!changed || isMuted(a.paneId) || a.helper?.list || (a.status !== 'blocked' && quiet(a.paneId))) continue
    const label = labelOf(a)
    const where = a.cloud ? [`${a.cloud.label} cloud`, a.cloud.repo].filter(Boolean).join(' · ') : [a.workspace, a.tab && a.tab !== label ? a.tab : null].filter(Boolean).join(' › ')
    if (a.status === 'blocked' && want.needsYou !== false) {
      // Say what it's asking, so you know whether it can wait, and what else waits (the inbox it
      // opens has them all).
      const also = alsoWaiting(fleet.agents, a)
      asking(a).then((q) => send({ kind: 'needs-you', title: `${label} needs you`, body: `${q?.text || where || 'Open Bridge AI to answer'}${also}`, paneId: a.paneId, url: linkTo(a.paneId), tag: `agent-${a.paneId}`, actions: want.actions === false ? [] : buttons(a, q), ...reach(cfg) })).catch(() => {})
    } else if (a.status === 'done' && want.finished !== false) {
      const file = a.cloud ? null : lastFile(a)
      send({ kind: 'finished', title: `${label} ${a.cloud?.failed ? 'failed' : 'finished'}`, body: file ? `${where ? `${where} · ` : ''}${path.basename(file)}, ready to watch` : where || 'Open Bridge AI to see the result', paneId: a.paneId, url: `/?agent=${encodeURIComponent(a.paneId)}${file ? `&file=${encodeURIComponent(file)}` : ''}`, tag: `agent-${a.paneId}`, ...reach(cfg) })
    }
  }
  primed = true
}

// A message that has waited a while to go to an agent, for what its screen says (queue.js stuck): said once,
// as its sender may be a bot, a routine or Chief of Staff, with nobody at its chat to see it there. (Beside the
// one for the agent's finished work, not in its place.)
export function heldUp({ a, text, why, back = false, tag = 'held' }, cfg = {}) {
  if (cfg.notify?.needsYou === false || isMuted(a.paneId) || a.helper?.list) return
  const says = String(why).replace(/[.]$/, '')
  send({ kind: 'needs-you', title: back ? `A message to ${labelOf(a)} wasn't sent` : `${labelOf(a)} needs you`, body: `${back ? says : `A message is waiting to go to it: ${says}`}. \u201c${clip(String(text).replace(/\s+/g, ' '), 100)}\u201d`, paneId: a.paneId, url: linkTo(a.paneId), tag: `${tag}-${a.paneId}`, ...reach(cfg) })
}

// What was still held for an agent that has closed (queue.js onLost): its words, as there's no chat left to say it.
export function closedWith(texts, cfg = {}) {
  if (cfg.notify?.needsYou === false) return
  for (const text of texts.slice(0, 3)) send({ kind: 'needs-you', title: 'A message wasn\'t sent', body: `Its agent was closed first. \u201c${clip(String(text).replace(/\s+/g, ' '), 300)}\u201d`, url: '/', tag: `closed-${Date.now()}`, ...reach(cfg) })
}

// ---------- Tools ----------
// A long tool job ended (tools/index.js, one of 10 seconds or more; a quick one you're watching
// needs no word): what it made, or why it couldn't, opening Tools. Not one you stopped. With
// Finished (notify.finished: false turns it off, as for agents).
export const LONG_TOOL_MS = 10_000
export function onTool(j, ms, cfg = {}) {
  if (!j || ms < LONG_TOOL_MS || j.state === 'stopped' || cfg.notify?.finished === false) return
  const outs = j.outputs || []
  const made = outs.length === 1 ? `${outs[0].name}, in ${outs[0].where}` : outs.length ? `${outs.length} new files, in ${outs[0].where}` : null
  const body = j.state === 'done' ? made || String(j.text || j.notes?.[0] || 'Open Bridge AI to see what it found').split('\n')[0].slice(0, 200) : `${j.error?.why || 'It stopped.'}${j.error?.fix ? ` ${j.error.fix}` : ''}`
  return send({ kind: 'tool', title: j.state === 'done' ? `${j.name} finished` : `${j.name} couldn't finish`, body, url: `/?tools=${encodeURIComponent(j.id)}`, tag: `tool-${j.id}`, ...reach(cfg) })
}

// ---------- Usage quotas ----------
// Once per quota window: "Claude: 12% left in this 5-hour window".
const warned = new Set()
export function onQuota(quota, cfg = {}) {
  const below = cfg.notify?.quotaBelow ?? 15
  if (!below || !quota?.providers) return
  const NAMES = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini', copilot: 'Copilot', cursor: 'Cursor', grok: 'Grok', zai: 'Z.ai', kimi: 'Kimi', amp: 'Amp' }
  for (const p of quota.providers) {
    if (!p.usable) continue
    for (const w of p.windows || []) {
      if (w.percentRemaining == null || w.percentRemaining > below) continue
      const key = `${p.provider}:${w.id || w.label}:${w.resetsAt || ''}`
      if (warned.has(key)) continue
      warned.add(key)
      const name = NAMES[p.provider] || p.provider
      const resets = w.resetsAt ? ` Resets ${new Date(w.resetsAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.` : ''
      send({ kind: 'quota', title: `${name}: ${w.percentRemaining}% left`, body: `Running low${w.label ? ` (${w.label})` : ''}.${resets}`, url: '/?card=gauge', tag: `quota-${p.provider}-${w.id || w.label}`, ...reach(cfg) })
    }
  }
}
