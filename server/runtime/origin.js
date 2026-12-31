// Where the last line an agent was given came from (3.30.0, BR-300): a person (typed or sent from a
// window of Bridge AI's or the paired phone) or Bridge AI's own queue (a helper's report, a
// meeting's item, a routine, a bot, anything else no person sent). Kept per pane, in memory only.
//
// What a person sends is marked so by its route (asPerson, only for a request from the app's own
// window or a kept phone: never a program holding a key or the cookie made from it, the Chief of
// Staff's included), and carried through to when the line goes in, held in the queue or not
// (queue.js keeps it on the item). A line whose origin isn't known is taken as Bridge AI's:
// unattended unless a person is shown to have sent it. Project memory asks it whether a Chief of
// Staff's turn was attended (a rule may be proposed only then), and the playbook guard is told as each
// line goes in (onSubmit).
// The mark holds only while that request is being answered, and never for what Bridge AI does by
// itself meanwhile (asBridge: its look at the fleet, which a person's line sets going, delivers
// helpers' reports too): a timer begun in a person's request isn't the person.
//
// 'page': a line from Bridge AI's own signed-in page on a server with no app (npm start, Docker),
// where there's no window to prove itself. Any program with the key could send the same, so project
// memory doesn't take it as attended; the playbook guard, which can only list there, goes by it.
//
// 'tab', 'newphone': from a browser tab beside the app, or a phone not kept yet, which can't be told
// from a program's. Unattended, as a program's is, but Chief of Staff is told so with the line
// (shared/chieftold.js), so it says a note of its waits rather than that it's made. 'left', a message
// a phone left while this computer was off, 'typed', a line of yours that went in to a box with a
// program's words in it (stray, below), 'mid', one that went in while a Chief of Staff was still at
// work on something you didn't send (useTurns, below), and 'quoted', one Bridge AI wrote with somebody
// else's words beside yours (withOthers: an idea a program changed) or one of somebody else's you changed
// and sent again (agentmemory.js hasOthers), are as those are.
//
// And whether it was said out loud (3.31.0, Talk to Chief of Staff: server/talk.js): a line sent by
// the talk route (asSpoken, only for a request from Bridge AI's own page or a paired phone) is marked
// spoken through to when it goes in, held in the queue or not. While a Chief of Staff's last line is
// one said out loud, the work it hands out is said first and held a moment (talk.js hold).
import { AsyncLocalStorage } from 'node:async_hooks'

const store = new AsyncLocalStorage()
const spokenStore = new AsyncLocalStorage()
const last = new Map() // paneId -> { from: 'person' | 'page' | 'bridge', at, n, spoken }
const listeners = new Set()
let n = 0
const LONGEST_MS = 10 * 60_000 // a request that's never answered isn't a person's for ever
const SAID = new Set(['person', 'page', 'tab', 'newphone', 'left', 'typed', 'mid', 'quoted'])
const known = (from) => (SAID.has(from) ? from : 'bridge')

// What's being sent now, inside a person's request that's still being answered: 'person' (or 'page',
// 'tab', 'newphone'), else null.
export const current = () => { const s = store.getStore(); return s && !s.over && Date.now() - s.at < LONGEST_MS ? s.from : null }
// Whether a request is a person's: the app's own window here (its MAC) or a kept, paired phone, as
// only they may keep memory (index.js: projmemory.js canKeep). Not the page's cookie alone: any
// program that can read the key can make it, the Chief of Staff's shell included, and a line it
// sent its own pane with it would make its turn attended (BR-303). Until told, the page's.
// (Answers 'person', 'page' where there's no app, 'tab' or 'newphone'; or only whether it's a person's.)
let personCheck = (req) => !!req?.viaPage
export const usePerson = (fn) => { personCheck = fn }
const fromOf = (req) => { try { const p = personCheck(req); return SAID.has(p) ? p : p ? 'person' : null } catch { return null } }
export const whose = (req) => fromOf(req)
const personOf = (req) => { const p = fromOf(req); return p === 'person' || p === 'page' ? p : null }
// Run fn as a person's sending, when the request is a person's (personOf), until it's answered: also
// when the answer can't reach them (their phone's connection dropped), so a line still going in then
// is theirs.
export function asPerson(req, fn) {
  const from = req ? fromOf(req) : null
  if (!from) return fn()
  const mark = { from, at: Date.now(), over: false }
  const res = req.res
  if (typeof res?.end === 'function') { const end = res.end; res.end = function (...a) { mark.over = true; return end.apply(this, a) } }
  return store.run(mark, fn)
}
// Bridge AI's own doing, whatever set it going: no one's line, and nothing said out loud.
export const asBridge = (fn) => store.run(null, () => spokenStore.run(null, fn))
// A line of yours with words in it that aren't, or ('mid') that goes on with what isn't yours: not yours
// alone. (Another's stays whose it was.)
export function withOthers(fn, as = 'quoted') {
  const s = store.getStore()
  return s && mine(current()) ? store.run(Object.create(s, { from: { value: as } }), fn) : fn()
}
// What's being sent now, said out loud (asSpoken, until what it runs is done): true, else false.
export const spokenNow = () => { const s = spokenStore.getStore(); return !!s && !s.over }
export function asSpoken(fn) {
  const mark = { over: false }
  const end = () => { mark.over = true }
  let r
  try { r = spokenStore.run(mark, fn) } catch (e) { end(); throw e }
  if (typeof r?.then === 'function') r.then(end, end)
  else end()
  return r
}
// ---------- What a program left in the box ----------
// Words or keys a program typed in a pane's terminal and nobody has sent yet, by its attach socket, its
// keys or its text: they'd go in with your next line, and as yours. So the pane is noted as they go in,
// and a line of yours there is 'typed' until its box is known to be empty (index.js clearStray, and each
// look at the fleet). n: how many characters or keys that was. The panes are kept over a restart too
// (useStrays: agentmemory.js), as an agent that carries on has its box as it was. stays: a whole message left there
// (index.js onHanded), which only one sent after it is known to have taken along, or an Enter of yours with no
// question up (sentOn). (Not kept which of them that was: after a restart, all of them.)
const strays = new Map() // paneId -> { at, n, stays? }
let keepStrays = () => {}
export function useStrays(panes, keep) { for (const p of panes) strays.set(String(p), { at: Date.now(), n: 0, stays: true }); keepStrays = keep }
export function stray(paneId, n = 0, stays = false) {
  const pane = String(paneId), was = strays.get(pane)
  strays.set(pane, { at: Date.now(), n: (was?.n || 0) + n, stays: stays || !!was?.stays })
  if (!was) keepStrays([...strays.keys()])
}
export function sentOn(paneId) { const rec = strays.get(String(paneId)); if (rec) Object.assign(rec, { stays: false, rested: true }) }
export const strayed = (paneId) => strays.get(String(paneId)) || null
export const strayPanes = () => [...strays.keys()]
// (rec: the note as it was when the box was looked at, so words typed since aren't let go with it.)
export const unstray = (paneId, rec) => { if (rec && strays.get(String(paneId)) === rec && strays.delete(String(paneId))) keepStrays([...strays.keys()]) }
export const mine = (from) => from === 'person' || from === 'page'
const flat = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
// Whether any of what a text said (12 characters of it in a row, or all of a shorter one) is in it now.
export function keeps(was, now) {
  const a = flat(was), b = flat(now)
  const n = Math.min(12, a.length)
  if (!n) return false
  const had = new Set()
  for (let i = 0; i + n <= b.length; i++) had.add(b.slice(i, i + n))
  for (let i = 0; i + n <= a.length; i++) if (had.has(a.slice(i, i + n))) return true
  return false
}
// ---------- A line of yours on somebody else's turn ----------
// Whose turn it is in a Chief of Staff's pane is kept in one place (agentmemory.js turns), and asked
// here as a line goes in: one of yours typed in while it's still at work on something you didn't send
// is 'mid', since what it does from then on is both. Asked once for each line, just before it's typed
// (before), so what the Chief is told with it and whose turn it then is are the same answer.
let othersTurn = () => false
export const useTurns = (fn) => { othersTurn = fn }
const midAs = new Map() // paneId -> { from, mid, at }
const MID_MS = 30_000 // a line that took longer to go in is asked about again
export function goesAs(paneId, from, agent = null) {
  if (!mine(from)) return from
  const pane = String(paneId)
  if (strays.has(pane)) return 'typed'
  const had = midAs.get(pane)
  return (had && had.from === from && Date.now() - had.at < MID_MS ? had.mid : othersTurn(pane, agent)) ? 'mid' : from
}

// A line went in to this pane: from a person, or (anything else) Bridge AI's; spoken, said out loud.
export function submitted(paneId, from, agent = null, { spoken = spokenNow() } = {}) {
  if (!paneId) return
  const as = goesAs(paneId, from, agent)
  midAs.delete(String(paneId))
  const rec = { from: known(as), at: Date.now(), n: ++n, ...(spoken ? { spoken: true } : {}) }
  last.set(String(paneId), rec)
  if (last.size > 500) last.delete(last.keys().next().value)
  for (const fn of listeners) { try { fn(String(paneId), rec, agent) } catch { /* a listener's problem */ } }
}
// Keys in a pane's terminal with Enter among them: a person's line when they typed it in Bridge AI's
// window or on a kept phone; a program's (one that sends keys with the key) is Bridge AI's, as its
// lines are. typing: just before they go in. (Ctrl+M is Enter to a terminal.)
const ENTER = /^(enter|return|ctrl\+m)$/i
// (As a terminal is sent it: a return, or Enter as the newer keyboard protocols and a keypad write it.)
const ENTERS = /[\r\n]|\x1bOM|(?:\x1b\[|\x9b)(?:0*(?:10|13|57414)(?:[;:][\d;:]*)?u|0*27;[\d:]*;0*(?:10|13)~)/ // eslint-disable-line no-control-regex
const PART = /^(?:\x1b(?:O|\[[\d;:]*)?|\x9b[\d;:]*)$/ // eslint-disable-line no-control-regex
// What a terminal's socket types, piece by piece: whether each has an Enter in it, one that comes in
// two pieces too. (A key's name goes on for ever: taken as one.)
export function enterWatch() {
  let part = ''
  return (d) => {
    const all = part + d
    const last = all.slice(Math.max(all.lastIndexOf('\x1b'), all.lastIndexOf('\x9b'), 0))
    part = PART.test(last) ? last : ''
    const hit = ENTERS.test(all) || part.length > 60
    if (hit) part = ''
    return hit
  }
}
export const entered = (steps) => steps.some((s) => (Array.isArray(s?.keys) && s.keys.some((k) => ENTER.test(String(k)))) || (typeof s?.text === 'string' && ENTERS.test(s.text.replace(/\n/g, ''))))
// from: who typed them (index.js typesIn).
export function typing(from, paneId, steps = []) { if (entered(steps)) before(paneId, from) }
export function typed(from, paneId, steps = []) { if (entered(steps)) submitted(paneId, from) }
// (Enter on its own, from a program: what it typed before goes in with it, whoever presses it. A
// person's answers what the agent asks, which isn't a line.)
export function pressed(from, paneId, keys = []) { if (!mine(from) || strays.has(String(paneId))) { midAs.delete(String(paneId)); typed(from, paneId, [{ keys }]) } }
// A line about to go in (before it's typed: so what it starts can be told from what was there).
const befores = new Set()
export function before(paneId, from, agent = null) {
  if (!paneId) return
  const pane = String(paneId)
  midAs.delete(pane)
  if (mine(from)) midAs.set(pane, { from, mid: !!othersTurn(pane, agent), at: Date.now() })
  if (midAs.size > 500) midAs.delete(midAs.keys().next().value)
  for (const fn of befores) { try { fn(pane, known(goesAs(paneId, from, agent)), agent) } catch { /* a listener's problem */ } }
}
export const onBefore = (fn) => { befores.add(fn); return () => befores.delete(fn) }
// An agent about to be started or opened again in this folder (either runtime), before it reads
// anything there: waited for.
const starts = new Set()
export async function starting(cwd) { for (const fn of starts) { try { await fn(cwd) } catch { /* a listener's problem */ } } }
export const onStarting = (fn) => { starts.add(fn); return () => starts.delete(fn) }
// The last line's origin for a pane: { from, at, n } or null (nothing seen since Bridge AI started).
export const of = (paneId) => last.get(String(paneId)) || null
export const attended = (paneId) => of(paneId)?.from === 'person'
// Whether the last line this pane was given was said out loud, within the last `ms`.
export const spokenTurn = (paneId, ms) => { const r = of(paneId); return !!r?.spoken && Date.now() - r.at < ms }
export const onSubmit = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
// (Tests and a pane that went: forgotten.)
export const forget = (paneId) => { unstray(paneId, strayed(paneId)); for (const m of [last, midAs]) m.delete(String(paneId)) }
