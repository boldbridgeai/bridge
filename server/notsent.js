// Messages of yours held for an agent that was closed before they could go in: queue.js lets go of them
// once it's been gone two minutes. They're kept here until there's a message box to put them back in, with
// why: the agent's own, once its conversation is open again (from History, ⌘K or a terminal), the Chief of
// Staff's once one is running, or, for an agent that can't be opened again, the box a new one is started
// from. The page with that box asks for them (take) and says once they're in it (got): only then do they
// go from here, so an answer lost on the way loses nothing. History says which closed agents have some.
import fs from 'node:fs'
import path from 'node:path'
import { cacheFile, writeFileAtomic } from './paths.js'
import { mine } from './runtime/origin.js'
import { paneKey, inView } from './scope.js'

const FILE = cacheFile('notsent.json')
const MOST = 200
const GIVEN_MS = 60_000 // given to a page that hasn't said it has them: no other gets them meanwhile
export const START = 'new' // the box a new agent is started from
// { id, text, at, box, name, asks?, others?, maybe? }: whose box it goes back in, and the name of who it was for.
// maybe: it was being typed in as its agent closed, or was stopped as it was, and nothing says whether it went.
let kept = (() => { try { const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); return Array.isArray(d) ? d : [] } catch { return [] } })()
const save = (list = kept) => { fs.mkdirSync(path.dirname(FILE), { recursive: true }); writeFileAtomic(FILE, JSON.stringify(list), { mode: 0o600 }) }

export const threadBox = (kind, sessionId) => `${kind}:${sessionId}`
const boxOf = (a) => (a.chief && a.thread?.main ? 'chief' : a.reopens ? threadBox(a.kind, a.sessionId) : START)

// Whose box each agent's go back in and its name, noted while it's there to say, held for or not yet: one
// sent and its agent closed a second later has both too. (closed(pane): what the list of closed agents says
// of one closed before Bridge AI last started.)
const who = new Map() // pane (scope.js) -> { box, name, a }
export function know(agents, held, nameOf) {
  const here = new Set([...agents.map((a) => a.paneId), ...Object.keys(held)].map(paneKey))
  for (const k of who.keys()) if (inView(k) && !here.has(k)) who.delete(k)
  for (const a of agents) who.set(paneKey(a.paneId), { box: boxOf(a), name: nameOf(a), a })
}
// Those let go of for a pane. A model menu's change and what Bridge AI or a program sent aren't yours to
// have back, nor is one that went in as it closed (went(agent, one)). Returns { box, name, n: how many,
// maybe: one of them may have gone in }, or null when none is.
export function keep(pane, items, closed = () => null, went = () => false) {
  const k = paneKey(pane)
  const c = who.has(k) ? null : closed(pane)
  const { box, name, a } = who.get(k) || (c ? { box: threadBox(c.kind, c.sessionId), name: c.label || null, a: c } : { box: START, name: null, a: null })
  const yours = items.filter((x) => x.origin && !x.pick && !(a && went(a, x)))
  if (!yours.length) return null
  // (others: words in one that aren't known to be yours alone, as queue.js has them.)
  const next = [...kept, ...yours.map((x) => { const others = mine(x.origin) ? x.others || [] : [...(x.others || []), x.text]; return { id: x.id, text: x.text, at: x.at, box, name, ...('asks' in x ? { asks: x.asks } : {}), ...(others.length ? { others } : {}), ...(x.typed || x.maybe ? { maybe: true } : {}) } })].slice(-MOST)
  save(next) // (not written down, a full disk say: none of them is here either, and it's tried again)
  kept = next
  who.delete(k)
  return { box, name, n: yours.length, maybe: yours.some((x) => x.typed || x.maybe) }
}

const isFor = (x, a) => x.box === `pane:${paneKey(a.paneId)}` || (x.box !== START && x.box === boxOf(a))
export const count = (box) => kept.filter((x) => x.box === box).length
export const countFor = (a) => (kept.length ? kept.filter((x) => isFor(x, a)).length : 0)
// Opened again with nothing said yet, it starts a conversation of its own: they're for the pane it's in.
export function follow(box, pane) {
  if (!count(box)) return
  for (const x of kept) if (x.box === box) x.box = `pane:${paneKey(pane)}`
  save()
}
// a: the agent whose box is asking, or null for the box a new one is started from. by: the page asking.
const given = new Map() // id -> { by, at }
export function take(a, by) {
  const free = (x) => { const g = given.get(x.id); return !g || g.by === by || Date.now() - g.at > GIVEN_MS }
  const list = kept.filter((x) => (a ? isFor(x, a) : x.box === START) && free(x))
  for (const x of list) given.set(x.id, { by, at: Date.now() })
  return list
}
export function got(ids) {
  const had = kept.length
  kept = kept.filter((x) => !ids.includes(x.id))
  for (const id of ids) given.delete(id)
  if (kept.length !== had) save()
}
