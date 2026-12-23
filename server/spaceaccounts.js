// An account for each space: Work in one, Personal in another. A space's own account, for each agent
// that has several (accounts.js), is where every new agent in it starts, however it's started, and
// what `claude` or `codex` typed in a terminal opened there runs on. An account picked for one launch
// still wins, for that agent (accounts.notePick). A space with none set goes by your default, as ever.
//
// Nothing here ever falls back to another account. One that was removed, or that can't be told apart
// any more, leaves the space saying so, and nothing new starts in it until you pick again.
//
// Which space is which. Bridge AI's own runtime numbers a space once and keeps the number across
// restarts, so its id says. herdr numbers its spaces per session (each has a w1), and doesn't say
// whether a number lasts past a restart, so there the id counts only with the name the space had; a
// rename seen as it happens is followed. Either way a space that went (its last tab closed) and is
// made again by the same name has its account again: that's what a restart of its last agent, or
// Resume in History, does. The name alone is enough only while no other space has that choice.
import fs from 'node:fs'
import { DATA, dataFile, ensureDir, writeFileAtomic } from './paths.js'
import { adapter } from './agents.js'
import { paneKey } from './scope.js'
import * as accounts from './accounts.js'

const FILE = dataFile('space-accounts.json')
const MAX = 400
// The tabs that sign accounts in run there (index.js), each on the account it's for.
export const NOT_FOR = 'Setup'

let kept = null // [{ key, name, accounts: { claude: { id, label } }, at }], oldest first
function load() {
  if (kept) return kept
  let d = null
  try { d = JSON.parse(fs.readFileSync(FILE, 'utf8')) } catch { /* none yet */ }
  kept = (Array.isArray(d?.spaces) ? d.spaces : []).filter((e) => e && typeof e.key === 'string' && e.accounts && typeof e.accounts === 'object')
  return kept
}
function save() {
  if (kept.length > MAX) kept = kept.slice(-MAX)
  ensureDir(DATA)
  writeFileAtomic(FILE, JSON.stringify({ spaces: kept }, null, 2) + '\n', { mode: 0o600 })
}

let lasting = true // the runtime's ids are one space's for good (built-in)
export const idsLast = (yes) => { lasting = !!yes }
const seenAs = new Map() // key -> true: this server has seen that space by the name kept for it
let live = new Map() // key -> name, of the spaces at the last look

const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()
const scopeOf = (key) => (key.startsWith('@') ? key.slice(0, key.indexOf('/') + 1) : '')

// The spaces as they are now: renames followed, and one made again by its name given its account back.
export function look(workspaces) {
  const list = load()
  const now = new Map((workspaces || []).filter((w) => w.id !== 'cloud').map((w) => [paneKey(w.id), w.label]))
  live = now
  if (!list.length) return
  let changed = false
  const here = paneKey('')
  for (const e of list) {
    if (scopeOf(e.key) !== here || !now.has(e.key)) continue
    const name = now.get(e.key)
    if (name === e.name) seenAs.set(e.key, true)
    else if (lasting || seenAs.get(e.key)) { e.name = name; changed = true }
  }
  for (const [key, name] of now) {
    if (list.some((e) => e.key === key && e.name === name)) continue
    const e = orphan(name)
    if (!e || same(name, NOT_FOR)) continue
    const other = list.find((x) => x.key === key) // the id's old holder: another space's now
    if (other) other.key = `${here}gone:${other.name}`
    e.key = key
    e.name = name
    seenAs.set(key, true)
    changed = true
  }
  if (changed) save()
}
// A choice whose space isn't there any more (or whose id is another space's now), by its name.
const orphan = (name) => load().findLast((e) => scopeOf(e.key) === paneKey('') && same(e.name, name) && !(live.has(e.key) && live.get(e.key) === e.name && (lasting || seenAs.get(e.key)))) || null

const entryOf = ({ id = null, label = null }) => {
  if (id) {
    const key = paneKey(id)
    const e = load().find((x) => x.key === key)
    // (Not looked at since it was made, or renamed while Bridge AI wasn't looking.)
    if (e) return e
    if (live.has(key) && !label) label = live.get(key)
  }
  return label && !same(label, NOT_FOR) ? orphan(label) : null
}
const unsure = (e, id) => !lasting && !!id && live.has(paneKey(id)) && live.get(paneKey(id)) !== e.name && !seenAs.get(e.key)

// A space's accounts, by agent: { claude: { id, label, color, problem } }, or null with none set.
// problem: why nothing can start on it now ('removed', 'hidden': your usual login off the list,
// 'unsure': the space may be another one), as text says to a person. space: { id, label } or a label
// alone, for one about to be made.
export function of(space) {
  const e = space && entryOf(space)
  if (!e) return null
  const out = {}
  for (const [kind, a] of Object.entries(e.accounts)) {
    if (!accounts.supports(kind)) continue
    const there = accounts.has(kind, a.id)
    const why = unsure(e, space.id) ? 'unsure' : there ? null : a.id === `${kind}-default` ? 'hidden' : 'removed'
    const label = there ? accounts.nameOf(kind, a.id) : a.label || accounts.nameOf(kind, a.id)
    const name = space.label || (space.id && live.get(paneKey(space.id))) || e.name
    out[kind] = { id: a.id, label, color: there ? accounts.colorOf(kind, a.id) : null, why, problem: why ? sayWhy(kind, { why, label, name, was: e.name }) : null }
  }
  return Object.keys(out).length ? out : null
}
const sayWhy = (kind, { why, label, name, was }) => (why === 'unsure'
  ? `Bridge AI can't tell whether “${name}” is the space you called “${was}”, which uses ${label} for ${adapter(kind).label}. Choose this space's account again, in its menu.`
  : why === 'hidden' ? `“${name}” uses your usual ${adapter(kind).label} login, which you took off the list. Choose another account in the space's menu, or show it again in Settings.`
    : `“${name}” uses the ${adapter(kind).label} account ${label}, which was removed. Choose another in the space's menu.`)

// The account a new agent of this kind starts on in that space: its id, or null when the space has
// none of its own. One it can't be started on is an error that says what to do, never another account.
export function pick(space, kind) {
  const a = of(space)?.[kind]
  if (!a) return null
  if (a.problem) throw Object.assign(new Error(a.problem), { code: 'spaceAccount', status: 409, data: { workspaceId: space.id || null, kind } })
  return a.id
}
// What a terminal opened there gets, so an agent typed in it runs on the space's account. One with a
// problem is pointed at nothing of another's: the terminal isn't opened, and it says why.
export function forTerminal(space) {
  const own = of(space)
  if (!own) return {}
  const ids = {}
  for (const [kind, a] of Object.entries(own)) {
    if (a.problem) throw Object.assign(new Error(a.problem), { code: 'spaceAccount', status: 409, data: { workspaceId: space.id || null, kind } })
    ids[kind] = a.id
  }
  return ids
}
// Whether anything typed in one of these spaces' terminals would run on this account.
export const usedIn = (spaces, id) => (spaces || []).some((w) => Object.values(of(w) || {}).some((a) => a.id === id && !a.problem))

// Choose (id), or clear (null: your default again).
export function set({ id, label }, kind, account) {
  if (!accounts.supports(kind)) throw new Error('That agent has one account here')
  if (id === 'cloud') throw new Error('Cloud agents run on their provider\'s own account')
  if (same(label, NOT_FOR)) throw new Error(`${NOT_FOR} is where Bridge AI signs you in, so it has no account of its own`)
  if (account && !accounts.has(kind, account)) throw new Error('No such account')
  const list = load()
  const key = paneKey(id)
  let e = entryOf({ id, label })
  if (e && unsure(e, id)) { e.key = `${paneKey('')}gone:${e.name}`; e = null }
  const own = { ...(e?.accounts || {}) }
  if (account) own[kind] = { id: account, label: accounts.nameOf(kind, account) }
  else delete own[kind]
  kept = list.filter((x) => x !== e && x.key !== key)
  if (Object.keys(own).length) kept.push({ key, name: label, accounts: own, at: new Date().toISOString() })
  seenAs.set(key, true)
  live.set(key, label)
  save()
  return of({ id, label })
}
// An account's name kept with it, so a space can still say which one it was after it's removed.
export function renamed(id, label) {
  let hit = false
  for (const e of load()) for (const a of Object.values(e.accounts)) if (a.id === id && a.label !== label) { a.label = label; hit = true }
  if (hit) save()
}
