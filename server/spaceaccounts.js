// An account for each space: Work in one, Personal in another. A space's own account, for each agent
// that has several (accounts.js), is where every new agent in it starts, however it's started, and
// what `claude` or `codex` typed in a terminal opened there runs on. An account picked for one launch
// still wins, for that agent (accounts.notePick). A space with none set goes by your default, as ever.
//
// Nothing here ever falls back to another account. One that was removed, or that can't be told apart
// any more, leaves the space saying so, and nothing new starts in it until you pick again.
//
// Which space is which. Bridge AI's own runtime numbers a space once and keeps the number across
// restarts, so its id says. herdr numbers its spaces per session (each has a w1), and gives a closed
// one's number out again, so there the id counts only with the name the space had. A rename is
// followed when it's made here (renaming), or when a conversation that was in the space still is;
// any other could be a new space with a closed one's number, so it's asked about. Either way a space that went (its last tab closed) and is newly made by the
// same name has its account again: that's what a restart of its last agent, or Resume in History,
// does. Only a new one: a space that's renamed keeps what it had, your default too, whatever the
// name it's given was once used for. Two of the same name that herdr may have renumbered are asked
// about, never guessed.
import fs from 'node:fs'
import { DATA, dataFile, ensureDir, writeFileAtomic } from './paths.js'
import { adapter } from './agents.js'
import { paneKey } from './scope.js'
import * as accounts from './accounts.js'

const FILE = dataFile('space-accounts.json')
const MAX = 400
// The tabs that sign accounts in run there (index.js), each on the account it's for.
export const NOT_FOR = 'Setup'

let kept = null // [{ key, name, accounts: { claude: { id, label }, codex: null (your default, chosen) }, at }], oldest first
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
const seenAs = new Set() // keys: this server has seen that space by the name kept for it
const views = new Map() // herdr session (paneKey('')) -> Map(key -> name) of its spaces at the last look
const live = () => views.get(paneKey('')) || new Map()
const talks = new Map() // herdr session -> Map(key -> Set of its agents' conversations) at the last look
const held = new Map() // herdr session -> its last look with any spaces, while there are none
const named = new Map() // key -> { name, at }: a rename made from here, till it's seen
const doubts = new Map() // key -> Map(agent -> { id, label }): an account that's this space's, or another's of its name

const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()
const scopeOf = (key) => (key.startsWith('@') ? key.slice(0, key.indexOf('/') + 1) : '')
const goneKey = (name) => `${paneKey('')}gone:${name}`
// Kept by its name alone from now on, for one made again by it: the last one closed by that name.
function letGo(e) {
  seenAs.delete(e.key)
  doubts.delete(e.key)
  const key = goneKey(e.name)
  if (e.key !== key) e.was = [...new Set([...(e.was || []), e.key.slice(paneKey('').length)])].slice(-20)
  kept = load().filter((x) => x === e || x.key !== key)
  kept = [...kept.filter((x) => x !== e), e] // newest last
  e.key = key
}

// A space renamed from Bridge AI, told just before it is: the same space by its new name.
export function renaming(id, label) {
  const key = paneKey(id)
  named.set(key, { name: label, at: Date.now() })
  return () => named.delete(key) // (it wasn't, after all)
}
const RENAME_MS = 60_000

// The spaces as they are now (fleet: the runtime's { workspaces, agents }): renames followed, one that
// went let go of, and one newly made by its name given its account back. A runtime that can't be
// reached says nothing about them: every space keeps what it had.
export function look(fleet) {
  const workspaces = Array.isArray(fleet) ? fleet : fleet?.workspaces
  if (!Array.isArray(workspaces) || fleet.down) return
  load()
  const here = paneKey('')
  const now = new Map(workspaces.filter((w) => w.id !== 'cloud').map((w) => [paneKey(w.id), w.label]))
  const was = held.get(here) || views.get(here) || null // null: this server's first look at them
  views.set(here, now)
  // (None at all, all at once: who's gone is settled at the next look with any, so the same spaces back
  // after a moment with none are still themselves.)
  if (!now.size && was?.size) { held.set(here, was); return }
  held.delete(here)
  const spoke = talks.get(here) || new Map()
  const speaks = new Map()
  for (const a of fleet.agents || []) if (a.sessionId && a.workspaceId) { const k = paneKey(a.workspaceId); speaks.set(k, (speaks.get(k) || new Set()).add(a.sessionId)) }
  talks.set(here, speaks)
  // Its name changed: still that space?
  const sameSpace = (key, name) => {
    const n = named.get(key)
    if (n && n.name === name && Date.now() - n.at < RENAME_MS) return true
    return [...(speaks.get(key) || [])].some((s) => spoke.get(key)?.has(s))
  }
  for (const k of doubts.keys()) if (scopeOf(k) === here && !now.has(k)) doubts.delete(k)
  if (!kept.length) return
  let changed = false
  for (const e of kept.filter((x) => scopeOf(x.key) === here)) {
    if (!now.has(e.key)) { if (was?.has(e.key)) { letGo(e); changed = true } continue }
    const name = now.get(e.key)
    if (name === e.name) seenAs.add(e.key)
    else if (lasting || (seenAs.has(e.key) && sameSpace(e.key, name))) { e.name = name; changed = true } else seenAs.delete(e.key)
  }
  for (const [key, name] of now) {
    // (Its first look, with ids that last: every space there was one before, its choice under its id.)
    if (was ? was.has(key) : lasting) continue
    if (same(name, NOT_FOR) || kept.some((e) => e.key === key && e.name === name)) continue
    const e = orphan(name)
    if (!e) continue
    const other = kept.find((x) => x.key === key) // the id's old holder: another space's now
    if (other) letGo(other)
    e.key = key
    e.name = name
    seenAs.add(key)
    changed = true
  }
  for (const [k, n] of named) if (now.get(k) === n.name || Date.now() - n.at > RENAME_MS) named.delete(k)
  if (!was && !lasting) doubt(now)
  if (changed) save()
}
// herdr, at a first look: spaces with one name, of which some have an account. Their numbers may have
// changed hands since, so which is which isn't known, unless they'd all start on the same.
function doubt(now) {
  const by = new Map()
  for (const [key, name] of now) { const n = String(name || '').trim().toLowerCase(); by.set(n, [...(by.get(n) || []), key]) }
  for (const keys of by.values()) {
    const own = keys.map((k) => kept.find((e) => e.key === k && same(e.name, now.get(k)))?.accounts || {})
    for (const kind of new Set(own.flatMap(Object.keys))) {
      if (new Set(own.map((o) => o[kind]?.id || null)).size < 2) continue
      const at = own.map((o) => o[kind]).find(Boolean)
      for (const k of keys) doubts.set(k, new Map([...(doubts.get(k) || []), [kind, at]]))
    }
  }
}
// A choice whose space isn't there any more (or whose id is another space's now), by its name.
const free = (e) => !live().has(e.key) || (!lasting && !seenAs.has(e.key) && live().get(e.key) !== e.name)
const orphan = (name) => load().findLast((e) => scopeOf(e.key) === paneKey('') && same(e.name, name) && free(e)) || null

const entryOf = ({ id = null, label = null }) => {
  if (id) {
    const key = paneKey(id)
    const e = load().find((x) => x.key === key)
    if (e || live().has(key)) return e || null
  }
  // (About to be made, or not looked at since it was.)
  return label && !same(label, NOT_FOR) ? orphan(label) : null
}
const unsure = (e, id) => !!e && !lasting && !!id && live().has(paneKey(id)) && live().get(paneKey(id)) !== e.name && !seenAs.has(e.key)

// A space's accounts, by agent: { claude: { id, label, color, problem } }, or null with none set.
// problem: why nothing can start on it now ('removed', 'hidden': your usual login off the list,
// 'unsure': the space may be another one), as text says to a person. space: { id, label } or a label
// alone, for one about to be made.
export function of(space) {
  if (!space) return null
  const e = entryOf(space)
  const twin = space.id ? doubts.get(paneKey(space.id)) : null
  if (!e && !twin) return null
  const out = {}
  for (const [kind, a] of Object.entries({ ...e?.accounts, ...Object.fromEntries(twin || []) })) {
    if (!a || !accounts.supports(kind)) continue // (null: your default, chosen)
    const there = accounts.has(kind, a.id)
    const why = twin?.has(kind) ? 'twin' : unsure(e, space.id) ? 'unsure' : there ? null : a.id === `${kind}-default` ? 'hidden' : 'removed'
    const label = there ? accounts.nameOf(kind, a.id) : a.label || accounts.nameOf(kind, a.id)
    const name = space.label || (space.id && live().get(paneKey(space.id))) || e?.name
    out[kind] = { id: a.id, label, color: there ? accounts.colorOf(kind, a.id) : null, why, problem: why ? sayWhy(kind, { why, label, name, was: e?.name }) : null }
  }
  return Object.keys(out).length ? out : null
}
const sayWhy = (kind, { why, label, name, was }) => (why === 'twin'
  ? `There's more than one space called “${name}”, and Bridge AI can't tell which of them uses ${label} for ${adapter(kind).label}. Choose this one's account again, in its menu, and give each its own name.`
  : why === 'unsure'
  ? `Bridge AI can't tell whether “${name}” is the space you called “${was}”, which uses ${label} for ${adapter(kind).label}. Choose this space's account again, in its menu.`
  : why === 'hidden' ? `“${name}” uses your usual ${adapter(kind).label} login, which you took off the list. Choose another account in the space's menu, or show it again in Settings.`
    : `“${name}” uses the ${adapter(kind).label} account ${label}, which was removed. Choose another in the space's menu.`)

// The agents any space here has an account of its own for.
export const chosen = () => [...new Set(load().filter((e) => scopeOf(e.key) === paneKey('')).flatMap((e) => Object.keys(e.accounts).filter((k) => e.accounts[k])))]

// Every space here with accounts of its own, one that's closed too: { id: null once it's closed, name,
// ids: the numbers it has had, accounts: { claude: { id, label } } }. (Insights keeps apart what's kept apart here: sides.js.)
export const all = () => load().filter((e) => scopeOf(e.key) === paneKey('')).map((e) => ({ id: live().has(e.key) ? e.key.slice(paneKey('').length) : null, key: e.key, name: e.name, ids: [...(e.was || []), e.key.slice(paneKey('').length)], accounts: Object.fromEntries(Object.entries(e.accounts).filter(([, a]) => a?.id)) })).filter((e) => Object.keys(e.accounts).length)

// The account a new agent of this kind starts on in that space: its id, or null when the space has
// none of its own. One it can't be started on is an error that says what to do, never another account.
export function pick(space, kind) {
  const a = of(space)?.[kind]
  if (!a) return null
  if (a.problem) throw Object.assign(new Error(a.problem), { code: 'spaceAccount', status: 409, data: { workspaceId: space.id || null, kind } })
  return a.id
}
// What a terminal opened there gets, so an agent typed in it runs on the space's account. One with a
// problem is pointed at nothing of another's: the terminal isn't opened, and it says why. server: a
// project's own server, which needs no sign-in: it starts all the same, with that account's folder
// (envForAll), so nothing there runs on another's either.
export function forTerminal(space, { server = false } = {}) {
  const own = of(space)
  if (!own) return {}
  const ids = {}
  for (const [kind, a] of Object.entries(own)) {
    if (a.problem && !server) throw Object.assign(new Error(a.problem), { code: 'spaceAccount', status: 409, data: { workspaceId: space.id || null, kind } })
    ids[kind] = a.id
  }
  return ids
}
// Choose (id), or your default again (null).
export function set({ id, label }, kind, account) {
  if (!accounts.supports(kind)) throw new Error('That agent has one account here')
  if (id === 'cloud') throw new Error('Cloud agents run on their provider\'s own account')
  if (same(label, NOT_FOR)) throw new Error(`${NOT_FOR} is where Bridge AI signs you in, so it has no account of its own`)
  if (account && !accounts.has(kind, account)) throw new Error('No such account')
  const key = paneKey(id)
  let e = entryOf({ id, label })
  if (unsure(e, id)) { letGo(e); e = null }
  // (Your default, chosen, is kept too: it's this space's, whatever a closed one of its name had.)
  const own = { ...e?.accounts, [kind]: account ? { id: account, label: accounts.nameOf(kind, account) } : null }
  kept = [...load().filter((x) => x !== e && x.key !== key), { key, name: label, accounts: own, at: new Date().toISOString() }]
  seenAs.add(key)
  const twin = doubts.get(key)
  if (twin?.delete(kind) && !twin.size) doubts.delete(key)
  save()
  return of({ id, label })
}
// An account's name kept with it, so a space can still say which one it was after it's removed.
export function renamed(id, label) {
  let hit = false
  for (const e of load()) for (const a of Object.values(e.accounts)) if (a?.id === id && a.label !== label) { a.label = label; hit = true }
  if (hit) save()
}
