// What a file's page couldn't hand to the file's computer as it was left (Studio.jsx): the save
// failed, that computer didn't answer, or the window closed with the save still on its way. Kept in
// this browser (IndexedDB; in memory too, while the window's open) until that computer has it, and
// sent again by itself: saved if nobody changed the file meanwhile, else as its recovery draft there
// (server/studio.js), which the file opens with.
//
// One a file: { key, f, name, kind, inParts, mtime (the file's, as it was opened), at, bytes, save }.
// save: it was left, so it's saved; else it's what's in a page still open, kept as a draft only.
import { BASE } from '../../api.js'
import { t } from '../../i18n/index.js'
import { holdWindow } from '../../busy.js'
import { saveFile, keepDraft } from './files.js'

const DB = 'bridge-studio'
const LEFT = 'left'
const OLD = 30_000 // one written since may be another window's, still on its way
const MOST = 30_000 // between tries
const all = new Map() // key -> the entry
const unwritten = new Set() // keys only in memory (no IndexedDB here): closing the window asks first
const sending = new Map() // key -> a send on its way
let timer = null
let tries = 0

const keyFor = (f) => `${BASE}\n${f.root}\n${f.path}`
let opened = null
const db = () => (opened ||= new Promise((resolve, reject) => {
  const r = indexedDB.open(DB, 1)
  r.onupgradeneeded = () => { r.result.createObjectStore(LEFT, { keyPath: 'key' }) }
  r.onsuccess = () => resolve(r.result)
  r.onerror = () => reject(r.error)
}).catch((e) => { opened = null; throw e }))
const store = async (mode, fn) => {
  const tx = (await db()).transaction(LEFT, mode)
  const done = new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error) })
  const r = fn(tx.objectStore(LEFT))
  await done
  return r?.result
}

// Kept here from now on, in place of what was kept of that file before. Given back: letGo (saved, or
// kept there; not if something newer of the file was kept here meanwhile), by (the page's own save of
// it, on its way: what it's given comes to null if it wasn't made), since (the file's time as that save
// goes: the one before it was made), and asDraft (that save failed: its draft kept there, 'draft', or,
// not taken there either, still here and tried again, 'here').
export function hold(f, bytes, { name, kind = null, inParts = false, mtime = null, save = false } = {}) {
  const e = { key: keyFor(f), f: { root: f.root, path: f.path }, name, kind, inParts, mtime, at: Date.now(), save, bytes: typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes }
  all.set(e.key, e)
  unwritten.add(e.key)
  const write = () => store('readwrite', (s) => s.put(e)).then(() => { if (all.get(e.key) === e) unwritten.delete(e.key) }, () => {})
  write()
  return {
    letGo: () => letGo(e),
    by: (saving) => { const p = saving.then((r) => r != null, () => false).finally(() => { if (sending.get(e.key) === p) sending.delete(e.key) }); sending.set(e.key, p) },
    since: (time) => { e.mtime = time; if (all.get(e.key) === e) write() },
    asDraft: async () => {
      try { await keepDraft(e.f, e.bytes, { kind: e.kind, inParts: e.inParts, mtime: e.mtime }); letGo(e); return 'draft' } catch { again(); return 'here' }
    },
  }
}
// A file being left, till what's in it is held: a big sheet or deck takes a moment to write. Closing the
// window meanwhile asks first, as for one held, and the file opened again waits for it (heldOf). Call
// what's given back once it's held, or can't be.
const leaving = new Map() // key -> { name, done }
const TAKING = 10_000 // waited for at most
export function takingFrom(f, name) {
  const key = keyFor(f)
  let end
  const x = { name, done: new Promise((r) => { end = r }) }
  leaving.set(key, x)
  return () => { if (leaving.get(key) === x) leaving.delete(key); end() }
}
function letGo(e) {
  if (all.get(e.key) !== e) return
  all.delete(e.key)
  unwritten.delete(e.key)
  store('readwrite', (s) => s.delete(e.key)).catch(() => {})
}
// Sent: true once its computer has it.
function send(e) {
  if (sending.has(e.key)) return sending.get(e.key)
  const go = (async () => {
    try {
      if (e.save) {
        try { await saveFile(e.f, e.bytes, { mtime: e.mtime, inParts: e.inParts }); letGo(e); return true } catch (x) { if (!x.status) return false }
      }
      await keepDraft(e.f, e.bytes, { kind: e.kind, inParts: e.inParts, mtime: e.mtime })
      letGo(e)
      return true
    } catch { return false }
  })().finally(() => sending.delete(e.key))
  sending.set(e.key, go)
  return go
}
async function sendAll() {
  clearTimeout(timer); timer = null
  const got = await Promise.all([...all.values()].map(send))
  if (got.every(Boolean)) { tries = 0; return }
  again()
}
// Tried again in a moment, and less often as it goes on not answering.
export function again() { timer ||= setTimeout(() => { timer = null; sendAll() }, Math.min(MOST, 1000 * 2 ** tries++)) }

// What's kept here of a file as it opens: sent first (its computer answers now, so it opens with it),
// or, not taken there, given to open with: { bytes, mtime, at }.
export async function heldOf(f) {
  const key = keyFor(f)
  if (leaving.has(key)) await Promise.race([leaving.get(key).done, new Promise((r) => setTimeout(r, TAKING))])
  // (One a window closed a moment ago left isn't taken on yet: looked for.)
  if (!all.has(key)) { const e = await store('readonly', (s) => s.get(key)).catch(() => null); if (e && !all.has(key)) all.set(key, e) }
  const e = all.get(key)
  if (!e || await send(e) || all.get(key) !== e || await send(e)) return null
  return all.get(e.key) === e ? { bytes: e.bytes, mtime: e.mtime, at: e.at, kind: e.kind, inParts: e.inParts } : null
}
export function dropHeld(f) { const e = all.get(keyFor(f)); if (e) letGo(e) }

// Those of a window that closed before they were sent: carried on here.
function takeOn() {
  store('readonly', (s) => s.getAll()).then((list) => {
    let young = false
    for (const e of list || []) {
      if (all.has(e.key) || !e.key.startsWith(`${BASE}\n`)) continue
      if (Date.now() - e.at > OLD) all.set(e.key, e)
      else young = true
    }
    if (all.size) again()
    if (young) setTimeout(takeOn, OLD)
  }, () => {})
}
if (typeof window !== 'undefined') {
  if (typeof indexedDB !== 'undefined') takeOn()
  window.addEventListener('online', () => { if (all.size) { tries = 0; sendAll() } })
  holdWindow(() => {
    const names = new Set([...[...leaving.values()].map((x) => x.name), ...[...unwritten].map((k) => all.get(k)?.name)].filter(Boolean))
    return names.size > 0 && t("Your last changes to {name} aren't saved yet. Close or quit again to discard them.", { name: [...names].join(', ') })
  })
}

// What's said once a file is left with changes that weren't saved: they're kept, and where.
export const saidLeft = (name, where, error) => (where === 'draft'
  ? t("Your last changes to {name} couldn't be saved: {error} They're kept: open it again in Studio to see them.", { name, error })
  : t("Your last changes to {name} aren't saved yet: {error} They're kept on this device and saved as soon as possible.", { name, error }))
