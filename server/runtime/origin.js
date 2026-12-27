// Where the last line an agent was given came from (3.30.0, BR-300): a person (typed or sent from a
// window of Bridge AI's or the paired phone) or Bridge AI's own queue (a helper's report, a
// meeting's item, a routine, a bot, anything else no person sent). Kept per pane, in memory only.
//
// What a person sends is marked so by its route (asPerson, only for a request from the app's own
// window or a kept phone: never a program holding a key or the cookie made from it, the Chief of
// Staff's included), and carried through to when the line goes in, held in the queue or not
// (queue.js keeps it on the item). A line whose origin isn't known is taken as Bridge AI's:
// unattended unless a person is shown to have sent it. Project memory asks it whether a Chief of Staff's turn was attended (a rule may be
// proposed only then), and the playbook guard is told as each line goes in (onSubmit).
//
// And whether it was said out loud (3.31.0, Talk to Chief of Staff: server/talk.js): a line sent by
// the talk route (asSpoken, only for a request from Bridge AI's own page or a paired phone) is marked
// spoken through to when it goes in, held in the queue or not. While a Chief of Staff's last line is
// one said out loud, the work it hands out is said first and held a moment (talk.js hold).
import { AsyncLocalStorage } from 'node:async_hooks'

const store = new AsyncLocalStorage()
const spokenStore = new AsyncLocalStorage()
const last = new Map() // paneId -> { from: 'person' | 'bridge', at, n, spoken }
const listeners = new Set()
let n = 0

// What's being sent now, inside a person's request: 'person', else null.
export const current = () => store.getStore() || null
// Whether a request is a person's: the app's own window here (its MAC) or a kept, paired phone, as
// only they may keep memory (index.js: projmemory.js canKeep). Not the page's cookie alone: any
// program that can read the key can make it, the Chief of Staff's shell included, and a line it
// sent its own pane with it would make its turn attended (BR-303). Until told, the page's.
let personCheck = (req) => !!req?.viaPage
export const usePerson = (fn) => { personCheck = fn }
const isPerson = (req) => { try { return !!personCheck(req) } catch { return false } }
// Run fn as a person's sending, when the request is a person's (isPerson).
export function asPerson(req, fn) {
  if (!req || !isPerson(req)) return fn()
  return store.run('person', fn)
}
// What's being sent now, said out loud (asSpoken): true, else false.
export const spokenNow = () => spokenStore.getStore() === true
export const asSpoken = (fn) => spokenStore.run(true, fn)
// A line went in to this pane: from a person, or (anything else) Bridge AI's; spoken, said out loud.
export function submitted(paneId, from, agent = null, { spoken = spokenNow() } = {}) {
  if (!paneId) return
  const rec = { from: from === 'person' ? 'person' : 'bridge', at: Date.now(), n: ++n, ...(spoken ? { spoken: true } : {}) }
  last.set(String(paneId), rec)
  if (last.size > 500) last.delete(last.keys().next().value)
  for (const fn of listeners) { try { fn(String(paneId), rec, agent) } catch { /* a listener's problem */ } }
}
// Keys in a pane's terminal with Enter among them: a person's line when they typed it in Bridge AI's
// window or on a kept phone; a program's (one that sends keys with the key) is Bridge AI's, as its
// lines are. typing: just before they go in. (Ctrl+M is Enter to a terminal.)
const ENTER = /^(enter|return|ctrl\+m)$/i
const entered = (steps) => steps.some((s) => (Array.isArray(s?.keys) && s.keys.some((k) => ENTER.test(String(k)))) || (typeof s?.text === 'string' && /\r/.test(s.text)))
const typist = (req) => (isPerson(req) ? 'person' : 'bridge')
export function typing(req, paneId, steps = []) { if (req && entered(steps)) before(paneId, typist(req)) }
export function typed(req, paneId, steps = []) { if (req && entered(steps)) submitted(paneId, typist(req)) }
// (Enter on its own, from a program: what it typed before goes in with it. A person's answers what the
// agent asks, which isn't a line.)
export function pressed(req, paneId, keys = []) { if (req && !isPerson(req)) typed(req, paneId, [{ keys }]) }
// A line about to go in (before it's typed: so what it starts can be told from what was there).
const befores = new Set()
export function before(paneId, from, agent = null) {
  if (!paneId) return
  for (const fn of befores) { try { fn(String(paneId), from === 'person' ? 'person' : 'bridge', agent) } catch { /* a listener's problem */ } }
}
export const onBefore = (fn) => { befores.add(fn); return () => befores.delete(fn) }
// An agent about to be started or opened again in this folder (either runtime), before it reads
// anything there.
const starts = new Set()
export function starting(cwd) { for (const fn of starts) { try { fn(cwd) } catch { /* a listener's problem */ } } }
export const onStarting = (fn) => { starts.add(fn); return () => starts.delete(fn) }
// The last line's origin for a pane: { from, at, n } or null (nothing seen since Bridge AI started).
export const of = (paneId) => last.get(String(paneId)) || null
export const attended = (paneId) => of(paneId)?.from === 'person'
// Whether the last line this pane was given was said out loud, within the last `ms`.
export const spokenTurn = (paneId, ms) => { const r = of(paneId); return !!r?.spoken && Date.now() - r.at < ms }
export const onSubmit = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
// (Tests and a pane that went: forgotten.)
export const forget = (paneId) => { last.delete(String(paneId)) }
