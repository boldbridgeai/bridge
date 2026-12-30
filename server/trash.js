// Recently Deleted: what a person deletes is kept for KEEP_DAYS, to be put back as it was (Restore, or
// Undo and ⌘Z in the app), then goes by itself; Delete Now takes it off the disk at once.
//
// Each kind of thing (meetings: meetings.js; what's only written down, such as a routine or an idea:
// records below) says where its deleted ones wait (root: a hidden folder beside the live ones, so moving
// there is one rename on the same disk, and nothing that lists the live ones finds them), what moves
// (files), what else changes as it goes (finish: it leaves its combined meeting, its saved notes say
// it's deleted) and how it comes back (back). A thing there is a folder of its own:
//   <root>/<id>/entry.json   what it is, when it was deleted and until when it's kept, its state, and
//                            what it takes to put it back (data)
//   <root>/<id>/…            the thing itself, moved whole
//
// Never lost halfway: entry.json is written before anything moves. A move that fails puts back what
// had moved and says so, and nothing is deleted. The state says where it had got to if Bridge AI
// stops in between, and the next start carries on from there (recover):
//   going   nothing moved yet: it wasn't deleted, and stays where it is. Moved: finish does the rest.
//   in      deleted, all done
//   back    being put back: carried on
//   done    put back, and only its folder is left to clear (something had it open): not here any more
// Deleted for good: its folder is renamed out of the list first, then goes (a crash in between
// leaves nothing to restore, and the next start clears it).
//
// Several done at once (a Tidy Up of memory) are one there: data.items, each with an id of its own. Put
// back or deleted for good all together by <id>, or one by <id>#<its id>, and the rest wait on. back says
// which of them couldn't be put back yet (stays: their ids): those wait on too.
//
// What goes for good takes with it all that was its own: what was deleted because of it, and what was
// taken out of it before (owns). purged: what else was kept of it elsewhere.
//
// Who may see, restore or empty it is index.js's to ask: a person only, as for deleting.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { DATA, IS_WIN, writeFileAtomic } from './paths.js'
import { noRoom } from './diskroom.js'

export const KEEP_DAYS = 30
const DAY = 864e5
const ID = /^[0-9a-z]{6,12}-[0-9a-f]{12}$/
const GONE = /^[0-9a-z]{6,12}-[0-9a-f]{12}\.gone$/
const fail = (message, status = 400, code) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) })

// kind -> { root(), files(entry) -> [{ from, to }], finish(entry, dir), back(entry, dir), can(entry), view(entry), owns(entry, other), purged(entries) }
// (only: the one of data.items it's asked for, in what back and owns are given.)
const kinds = new Map()
export const register = (kind, o) => { kinds.set(kind, o) }
const roots = () => [...new Set([...kinds.values()].map((k) => k.root()))]
const names = (root) => { try { return fs.readdirSync(root) } catch { return [] } }
const there = (f) => { try { fs.lstatSync(f); return true } catch { return false } }

const fileIn = (dir) => path.join(dir, 'entry.json')
function read(dir, id = path.basename(dir)) {
  try {
    const e = JSON.parse(fs.readFileSync(fileIn(dir), 'utf8'))
    return e && e.id === id && kinds.has(e.kind) && e.data && typeof e.data === 'object' ? e : null
  } catch { return null }
}
const save = (dir, e) => { writeFileAtomic(fileIn(dir), JSON.stringify(e, null, 1), { mode: 0o600 }); return e }
const dirOf = (e) => path.join(kinds.get(e.kind).root(), e.id)
// Every one there, whatever its state, newest first.
function every() {
  const out = []
  for (const root of roots()) for (const n of names(root)) if (ID.test(n)) { const e = read(path.join(root, n)); if (e && e.state !== 'done') out.push(e) }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1))
}
function need(id) {
  if (ID.test(String(id || ''))) for (const root of roots()) { const e = read(path.join(root, String(id))); if (e && e.state !== 'done') return e }
  throw fail("That isn't in Recently Deleted any more: it was restored, or deleted for good.", 404, 'gone')
}
// One of several: its entry's id and its own, and the entry with that one and with the others.
const parted = (id) => { const [, whole, part] = /^([^#]+)#(.+)$/s.exec(String(id || '')) || []; return whole ? [whole, part] : [String(id || ''), null] }
const itemsOf = (e) => (Array.isArray(e.data.items) ? e.data.items : null)
const only = (e, part) => ({ ...e, only: part, data: { ...e.data, items: itemsOf(e).filter((x) => String(x.id) === part) } })
function needOne(id) {
  const [whole, part] = parted(id)
  const e = need(whole)
  if (part != null && !itemsOf(e)?.some((x) => String(x.id) === part)) throw fail("That isn't in Recently Deleted any more: it was restored, or deleted for good.", 404, 'gone')
  return [e, part]
}
// The entry with only these of its items left, or none of it when that's none.
const left = (e, ids) => { const items = itemsOf(e).filter((x) => ids.has(String(x.id))); return items.length ? items : null }
export const find = (fn) => every().find((e) => e.state !== 'back' && fn(e)) || null
export const folderOf = (e) => dirOf(e)
export const waiting = (kind) => every().filter((e) => e.kind === kind)
// What it takes to put one back, changed while it waits (a meeting's combined one came back without it).
export function note(id, data) { const e = need(id); return save(dirOf(e), { ...e, data: { ...e.data, ...data } }) }

// One rename. (Windows won't move a folder while a file in it is open, as while it's scanned: tried
// again for a moment.)
const pause = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms) } catch { /* not here */ } }
export function move(from, to) {
  for (const wait of IS_WIN ? [40, 120, 300, null] : [null]) {
    try { fs.renameSync(from, to); return } catch (e) {
      if (wait == null || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e
      pause(wait)
    }
  }
}
const whyNot = (e) => (noRoom(e) ? "there's no room left on this computer's disk. Make some room (Delete All Now in Recently Deleted does), then try again"
  : ['EPERM', 'EACCES', 'EBUSY'].includes(e?.code) ? "something else is using it, or Bridge AI isn't allowed to move it. Try again in a moment"
    : e?.code === 'EXDEV' ? "it's on another disk" : ['ENOTDIR', 'EEXIST', 'EROFS'].includes(e?.code) ? "Bridge AI can't write to the folder it keeps deleted things in" : String(e?.code || e?.message || e))

// Deleted, to be kept: moved into Recently Deleted. because: the one whose deleting took this with it
// (a combined meeting left with one of its meetings): shown, restored and deleted with that one.
// Throws, having deleted nothing, when it can't be kept. -> the entry (state going: finished says when
// what else changes is done).
export function put(kind, { title, data = {}, because = null }) {
  const k = kinds.get(kind)
  const now = Date.now()
  const id = `${now.toString(36)}-${crypto.randomBytes(6).toString('hex')}`
  const e = { v: 1, id, kind, title: String(title || '').slice(0, 300), at: new Date(now).toISOString(), until: new Date(now + KEEP_DAYS * DAY).toISOString(), ...(because ? { because } : {}), state: 'going', data }
  const dir = path.join(k.root(), id)
  const moved = []
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    save(dir, e)
    for (const f of k.files(e)) { move(f.from, path.join(dir, f.to)); moved.push(f) }
  } catch (err) {
    let whole = true
    for (const f of moved.reverse()) { try { move(path.join(dir, f.to), f.from) } catch { whole = false } }
    if (whole) { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* never made, or the next start's to clear */ } }
    throw fail(`It couldn't be moved to Recently Deleted, so it wasn't deleted: ${whyNot(err)}.`, noRoom(err) ? 507 : 500, 'trash')
  }
  sizes.delete(id)
  return e
}
// What else changes as one goes (fn), once it's moved. When that can't be done it wasn't deleted: what
// moved goes back where it was, and nothing of it stays here for the next start to delete after all.
export function orNot(e, fn) {
  try { fn(e) } catch (err) {
    const dir = dirOf(e)
    let whole = true
    for (const f of kinds.get(e.kind).files(e)) { try { if (there(path.join(dir, f.to)) && !there(f.from)) move(path.join(dir, f.to), f.from) } catch { whole = false } }
    if (whole) over(e)
    throw fail(whole ? `It couldn't be deleted: ${whyNot(err)}.` : `Not all of it could be deleted (${whyNot(err)}). It's in Recently Deleted, to restore.`, noRoom(err) ? 507 : 500, 'trash')
  }
}
// Nothing of it waits here any more: out of the list by a rename, then its folder goes. One that can't be
// renamed now (something has it open) says it's done, so the next start doesn't put it back over what's
// newer; what's left is cleared later (sweep).
function over(e) {
  let at = null
  try { at = aside(e) } catch { try { save(dirOf(e), { ...e, state: 'done', data: {} }) } catch { /* no room to say so either */ } }
  try { if (at) fs.rmSync(at, { recursive: true, force: true }) } catch { /* the next look */ }
}
// What's only written down: a routine, an idea, a saved prompt, a line in one of Bridge AI's own files.
// Its entry holds what it takes to put it back (data), in the data folder's own .trash. out(data): takes
// it out of its file; asked again after a stop, so one that's out already is left as it is. back(data):
// puts it back, and says what of it to show; from the start again when it fails halfway, as the entry is
// all there is of it (record). who: who asked, for a kind that keeps a record of it (none: carried on with
// at a start). -> the way to delete one: (title, data) -> its id here.
const RECORDS = path.join(DATA, '.trash')
export function records(kind, { root = () => RECORDS, files = () => [], out, back, ...more }) {
  register(kind, { ...more, record: true, root, files, back: (e, dir, who) => back(e.data, e, dir, who), finish: async (e) => { await out(e.data); finished(e.id) } })
  return async (title, data) => {
    const e = put(kind, { title, data })
    try { await out(e.data) } catch (err) { throw await undone(e, err) }
    finished(e.id)
    return e.id
  }
}
// Not all of it could be taken out. What was is put back, the way Restore does (a back writes nothing for
// one that's still there, so it can't fail when nothing was taken out either); when that can't be done
// either it stays here, where all of it is, and the next start takes the rest out. -> what to say
async function undone(e, err) {
  let r
  try { r = await kinds.get(e.kind).back(e, dirOf(e)) } catch { return fail(`Not all of it could be deleted (${whyNot(err)}). It's in Recently Deleted, to restore.`, noRoom(err) ? 507 : 500, 'trash') }
  over(e)
  return fail(`It couldn't be deleted: ${whyNot(err)}.${r?.says ? ` ${r.says}` : ''}`, noRoom(err) ? 507 : 500, 'trash')
}
// Back in its list where it was (n), unless it's there.
export const putBackIn = (list, x, n) => { const out = [...(list || [])]; if (!out.some((y) => y.id === x.id)) out.splice(Math.min(n >= 0 ? n : out.length, out.length), 0, x); return out }
// Not deleted after all, with nothing of it moved: its entry goes.
export const unput = (id) => { try { over(need(id)) } catch { /* not there */ } }
// These of its items taken out for good, wherever they wait; the entry with them when it has no other.
export async function without(kind, is) {
  for (const e of waiting(kind)) {
    const rest = new Set((itemsOf(e) || []).filter((x) => !is(x)).map((x) => String(x.id)))
    if (rest.size === (itemsOf(e) || []).length) continue
    if (rest.size) note(e.id, { items: left(e, rest) })
    else await purge(e.id)
  }
}
export function finished(id) { try { const e = need(id); if (e.state === 'going') save(dirOf(e), { ...e, state: 'in' }) } catch { /* restored meanwhile, or no room to say so: the next start does it again */ } }

// What has a trash of its own already (a project's or a role's memory note, 30 days: projmemory.js): shown,
// put back and deleted here with the rest, by <kind>~<its id there>.
const others = new Map() // kind -> { list() -> [{ id, title, at, until, bytes, of }], restore(id), purge(id) }
export const also = (kind, o) => { others.set(kind, o) }
function otherOf(id) {
  const [, kind, of] = /^([a-z]+)~(.+)$/s.exec(String(id || '')) || []
  return others.has(kind) ? { kind, of, ...others.get(kind) } : null
}

// Put back as it was. -> what the kind says of it ({ title, ... }).
const restoring = new Map() // id -> its restore, so two presses are one
export function restore(id, who) {
  const key = String(id)
  if (!restoring.has(key)) restoring.set(key, bringBack(key, who).finally(() => restoring.delete(key)))
  return restoring.get(key)
}
async function bringBack(id, who) {
  const o = otherOf(id)
  if (o) return { id, kind: o.kind, ...(await o.restore(o.of)) }
  const [e, part] = needOne(id)
  const k = kinds.get(e.kind)
  k.can?.(e)
  const dir = dirOf(e)
  const { only: _, ...whole } = e // (which one it was stopped at, once: said again below)
  try { save(dir, { ...whole, state: 'back', ...(part != null ? { only: part } : {}) }) } catch (err) { if (!noRoom(err)) throw err } // (With no room to say so, it's still only a rename.)
  let r
  try { r = await k.back({ ...(part != null ? only(whole, part) : whole), state: 'back' }, dir, who) } catch (err) {
    // (Still here, to be tried again: as it's written there by now, with the id it was given when its own
    // was taken, or a second try would put it over the one that has it.)
    const files = k.files(e)
    if (k.record || !files.length || files.some((f) => there(path.join(dir, f.to)))) { try { const { only: __, ...now } = read(dir) || whole; save(dir, { ...now, state: e.state === 'back' ? 'in' : e.state }) } catch { /* no room */ } }
    throw err.status ? err : fail(`It couldn't be put back: ${whyNot(err)}. It's still in Recently Deleted.`, 500, 'trash')
  }
  // (Those of several that weren't asked for, or couldn't be put back yet, wait on.)
  const { stays = [], ...said } = r || {}
  const rest = itemsOf(e) && left(e, new Set([...stays.map(String), ...(part != null ? itemsOf(e).map((x) => String(x.id)).filter((x) => x !== part) : [])]))
  if (rest) save(dir, { ...whole, state: 'in', data: { ...whole.data, items: rest } })
  else over(e)
  return { id, kind: e.kind, title: e.title, ...said }
}

// All that goes for good with one: what went because of it, and what was taken out of it before.
function withIt(e, all = every()) {
  const out = [e]
  const ids = new Set([e.id])
  for (const x of out) for (const y of all) {
    if (ids.has(y.id) || restoring.has(y.id) || !(y.because === x.id || kinds.get(x.kind).owns?.(x, y))) continue
    ids.add(y.id); out.push(y)
  }
  return out
}
// Out of the list, by a rename: its folder, to clear.
const aside = (e) => { const dir = dirOf(e); move(dir, `${dir}.gone`); sizes.delete(e.id); return `${dir}.gone` }
function tellPurged(went) {
  for (const [kind, k] of kinds) {
    const of = went.filter((x) => x.kind === kind)
    try { if (of.length) k.purged?.(of) } catch (e) { console.log(`Recently Deleted: what else was kept of one ${kind} deleted for good didn't all go (${e.code || 'no code'}).`) }
  }
}
// Deleted for good, with all that goes with it (went: every one of them, by id).
export async function purge(id) {
  await restoring.get(String(id))?.catch(() => {}) // (being put back just now: then it isn't here to delete)
  const o = otherOf(id)
  if (o) { await o.purge(o.of); return { id, kind: o.kind, went: [id] } }
  const [e, part] = needOne(id)
  // (One of several: it, and what was its own.)
  const rest = part != null && left(e, new Set(itemsOf(e).map((x) => String(x.id)).filter((x) => x !== part)))
  if (rest) {
    const one = only(e, part)
    const own = withIt(one).slice(1)
    save(dirOf(e), { ...e, data: { ...e.data, items: rest } })
    const dirs = own.map(aside)
    tellPurged(own)
    await clear(dirs)
    return { id: String(id), kind: e.kind, title: e.title, went: [String(id), ...own.map((x) => x.id)] }
  }
  const all = withIt(e)
  const dirs = all.map(aside)
  tellPurged(all)
  await clear(dirs)
  return { id: part != null ? String(id) : e.id, kind: e.kind, title: e.title, went: all.map((x) => x.id) }
}
// Those of a kind deleted for good whose folder is still on the disk (something has it open): how many.
export function uncleared(kind, is) {
  const root = kinds.get(kind).root()
  return names(root).filter((n) => { const e = GONE.test(n) && read(path.join(root, n), n.replace(/\.gone$/, '')); return e && e.kind === kind && is(e) }).length
}
async function clear(dirs) {
  let left = null
  for (const d of dirs) { try { await fs.promises.rm(d, { recursive: true, force: true, maxRetries: 3 }) } catch (e) { left = e } }
  if (left) throw fail(`Some of it couldn't be deleted from the disk just now (${left.code || left.message}). Bridge AI tries again by itself.`, 500, 'trash')
}

// ---------- Undo, where it was deleted ----------
// What any page may delete (a picture in a meeting, a routine) comes with a key to put it back: Undo
// works there, a browser tab too, for that one and nothing else that's here.
const undoKeys = new Map() // its id here -> its key, the last 200
export function withUndo(r) {
  if (!r?.kept) return r
  const key = crypto.randomUUID()
  undoKeys.set(r.kept, key)
  if (undoKeys.size > 200) undoKeys.delete(undoKeys.keys().next().value)
  return { ...r, undo: key }
}
// The one a key puts back (index.js /api/undo): a page asks the same way for this and for what isn't kept here.
export const keyFor = (key) => { for (const [id, k] of undoKeys) if (k === key) { try { return need(id).id } catch { return null } } return null }
export const hasKeys = (ids, keys) => ids.length > 0 && ids.every((id) => undoKeys.has(id) && undoKeys.get(id) === keys?.[id])

// ---------- What's there ----------
// How much room one takes. What's there doesn't change, so it's counted once.
const sizes = new Map() // id -> bytes
// How many of these kinds, as the list shows them.
export function count(...of) {
  const all = every().filter((e) => e.state !== 'back')
  const ids = new Set(all.map((e) => e.id))
  return all.filter((e) => of.includes(e.kind) && !(e.because && ids.has(e.because))).length
}
async function sizeOf(dir) {
  let n = 0
  for (const d of await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const f = path.join(dir, d.name)
    if (d.isDirectory()) n += await sizeOf(f)
    else if (d.isFile() && d.name !== 'entry.json') n += (await fs.promises.stat(f).catch(() => null))?.size || 0
  }
  return n
}
async function bytesOf(e) {
  if (!sizes.has(e.id)) sizes.set(e.id, await sizeOf(dirOf(e)))
  return sizes.get(e.id) || 0
}
// Newest first: { id, kind, title, at, until, bytes, with: [{ kind, title }], ...what its kind says }.
export async function list() {
  const all = every().filter((e) => e.state !== 'back')
  const ids = new Set(all.map((e) => e.id))
  const out = []
  for (const e of all) {
    if (e.because && ids.has(e.because)) continue
    const more = all.filter((x) => x.because === e.id)
    let bytes = await bytesOf(e)
    for (const x of more) bytes += await bytesOf(x)
    out.push({ id: e.id, kind: e.kind, title: e.title, at: e.at, until: e.until, bytes, ...(more.length ? { with: more.map((x) => ({ kind: x.kind, title: x.title })) } : {}), ...(kinds.get(e.kind).view?.(e) || {}) })
  }
  for (const [kind, o] of others) { try { for (const x of o.list()) out.push({ ...x, id: `${kind}~${x.id}`, kind }) } catch (e) { console.log(`Recently Deleted: the ${kind}s there couldn't be read (${e.code || 'no code'}).`) } }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
}

// ---------- By itself ----------
// What's been there KEEP_DAYS goes, and what a crash left of one deleted for good. An entry.json that
// can't be read (written by a later version, say) is left until the folder has been there as long.
export async function sweep(now = Date.now()) {
  const old = [], went = []
  for (const root of roots()) for (const n of names(root)) {
    const dir = path.join(root, n)
    if (GONE.test(n)) { old.push(dir); continue }
    if (!ID.test(n)) continue
    const e = read(dir)
    if (e?.state === 'done') { try { old.push(aside(e)) } catch { /* the next look */ } continue }
    let until = e ? Date.parse(e.until) : NaN
    if (!Number.isFinite(until)) { try { until = fs.statSync(dir).mtimeMs + KEEP_DAYS * DAY } catch { continue } }
    if (until > now || restoring.has(n)) continue
    try {
      if (e) for (const x of withIt(e)) { old.push(aside(x)); went.push(x) }
      else if (there(dir)) { move(dir, `${dir}.gone`); old.push(`${dir}.gone`) }
    } catch { /* the next look */ }
  }
  tellPurged(went)
  await clear(old).catch((e) => console.log(`Recently Deleted: ${e.message}`))
  return old.length
}
// At the start: what Bridge AI was in the middle of when it stopped.
export async function recover() {
  for (const e of every().reverse()) {
    const k = kinds.get(e.kind)
    const dir = dirOf(e)
    try {
      if (e.state === 'going') {
        const files = k.files(e)
        // (One with no file of its own, a link say, is only what's written of it: finish does it.)
        if (files.length && !files.some((f) => there(path.join(dir, f.to)))) { fs.rmSync(dir, { recursive: true, force: true }); continue }
        for (const f of files) if (!there(path.join(dir, f.to)) && there(f.from)) move(f.from, path.join(dir, f.to))
        await k.finish(e, dir)
      } else if (e.state === 'back') await bringBack(e.only != null ? `${e.id}#${e.only}` : e.id)
    } catch (err) { console.log(`Recently Deleted: one ${e.kind} couldn't be carried on with (${err.code || err.message}); it's still there.`) }
  }
  await sweep()
}
const EVERY = 6 * 3600e3
setInterval(() => { sweep().catch(() => {}) }, EVERY).unref?.()
