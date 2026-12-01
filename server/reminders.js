// Apple Reminders, through Bridge AI's own helper (native/bridgereminders.swift, EventKit): the one
// thing Bridge AI writes outside itself, and only your own to-dos, in the list you pick (todos.js
// decides what goes). Reminders reaches your iPhone, Watch and Siri through your own iCloud, so
// nothing more is built for that, and nothing leaves this computer through Bridge AI.
//
// On a Mac only, with the helper built (a Mac that built Bridge AI without Xcode's tools has none):
// elsewhere available() is false and nothing offers Reminders. macOS asks you once, the first time a
// to-do is added (ask), never at setup; status() only looks. BRIDGE_REMINDERS: a stand-in for the
// helper (tests: test/stand-ins/bridgereminders.cjs); in a test's dry run there's none without it.
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { ROOT, IS_MAC } from './paths.js'

const DRYRUN = process.env.BRIDGE_FIX_DRYRUN === '1'
export const bin = () => {
  if (DRYRUN && !process.env.BRIDGE_REMINDERS) return null
  const f = process.env.BRIDGE_REMINDERS || path.join(ROOT, 'native', 'bin', 'bridgereminders')
  return (IS_MAC || process.env.BRIDGE_REMINDERS) && fs.existsSync(f) ? f : null
}
export const available = () => !!bin()

const fail = (message, code, more = {}) => Object.assign(new Error(message), code ? { code } : {}, more)
const WORDS = new Set(['granted', 'denied', 'restricted', 'unknown'])
// The helper, run with args and what it's told on stdin: { code, out, err }.
function run(args, input = null, timeout = 20000) {
  const b = bin()
  if (!b) return Promise.reject(fail('Reminders is on a Mac only.', 'reminders_unavailable'))
  return new Promise((resolve) => {
    const p = execFile(b, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, out, errOut) => resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, killed: !!err?.killed, out: String(out || '').trim(), err: String(errOut || '').trim() }))
    if (input != null) p.stdin?.end(JSON.stringify(input))
    else p.stdin?.end()
  })
}
// Its answer as JSON; without access, why (code reminders_access, with the state); its own error.
async function call(args, input) {
  const r = await run(args, input)
  if (r.code === 3 && WORDS.has(r.out)) throw accessError(r.out)
  let j = null
  try { j = JSON.parse(r.out) } catch { /* not JSON */ }
  if (j && !Array.isArray(j) && typeof j.error === 'string') throw fail(j.error, 'reminders_failed')
  if (r.code !== 0 || j == null) throw fail(r.killed ? 'Reminders took too long to answer.' : `Reminders couldn't be read: ${(r.err || r.out || 'no answer').split('\n')[0].slice(0, 200)}`, 'reminders_failed')
  return j
}
export function accessError(state) {
  if (state === 'restricted') return fail('A profile on this Mac doesn\'t let apps use Reminders. Ask whoever manages it.', 'reminders_access', { state })
  if (state === 'denied') return fail('Bridge AI isn\'t allowed to add to Reminders. Turn it on in System Settings › Privacy & Security › Reminders.', 'reminders_access', { state })
  return fail('macOS asks whether Bridge AI may add to Reminders the first time, on the Mac itself.', 'reminders_access', { state: 'unknown' })
}

// Whether it may: granted, denied, restricted or unknown (not asked yet). Never asks. Kept half a
// minute, as pages ask often (fresh: looked at now, before adding and in Settings › Permissions).
let seen = { at: 0, state: null }
export async function status({ fresh = false } = {}) {
  if (!available()) return null
  if (!fresh && seen.state && Date.now() - seen.at < 30000) return seen.state
  const r = await run(['status'], null, 10000).catch(() => null)
  const state = WORDS.has(r?.out) ? r.out : 'unknown'
  seen = { at: Date.now(), state }
  return state
}
// macOS's own question ("Bridge AI would like full access to your reminders"), the first time only:
// granted, denied or restricted. Two minutes to answer.
let asking = null
export function ask() {
  if (asking) return asking
  asking = run([], null, 130000).then((r) => { const s = WORDS.has(r.out) ? r.out : 'denied'; seen = { at: Date.now(), state: s }; return s }).finally(() => { asking = null })
  return asking
}

// Your lists: [{ id, title, color, default, account, writable }].
export const lists = async () => (await call(['lists'])).filter((l) => l && typeof l.id === 'string').map((l) => ({ id: l.id, title: String(l.title || ''), color: /^#[0-9a-f]{6}$/i.test(l.color || '') ? l.color : null, default: l.default === true, account: String(l.account || ''), writable: l.writable !== false }))
// To-dos added to a list (null: your default one): items [{ title, notes, due }]. { list, ids }: an
// id for each, or null where that one couldn't be added (with why).
export async function add(items, list = null) {
  const r = await call(['add'], { list: list || null, items: items.map((x) => ({ title: String(x.title || '').slice(0, 400), notes: x.notes ? String(x.notes).slice(0, 4000) : '', due: x.due || null })) })
  return { list: { id: String(r.list?.id || ''), title: String(r.list?.title || '') }, items: (r.items || []).map((x) => (typeof x?.id === 'string' ? { id: x.id } : { error: String(x?.error || 'Not added') })) }
}
// Each as it is now: { [id]: { found, done, doneAt, title, due, list, listTitle } }.
export async function get(ids) {
  const out = {}
  for (let i = 0; i < ids.length; i += 400) {
    for (const x of await call(['get'], ids.slice(i, i + 400))) if (x?.id) out[x.id] = { found: x.found !== false, done: x.done === true, doneAt: x.doneAt || null, title: x.title || '', due: x.due || null, list: x.list || null, listTitle: x.listTitle || null }
  }
  return out
}
export const done = async (id, on) => (await call(['done', String(id), on ? 'yes' : 'no'])).done === true
// The time it reminds you (a day planned): Bridge AI's alarm at was goes, one at at comes (null: none).
export const alarm = async (id, at, was = null) => { await call(['alarm', String(id), at || 'none', ...(was ? [was] : [])]); return true }
