// Your reminders, made by saying or typing "Remind me to…" from any app (Ask From Any App,
// askapp.js): what to be reminded of, and when (shared/ask/when.js reads it from your words), or no
// time, until you give it one or tick it off. When one comes due, the desktop app shows it over
// whatever you're in (desktop/askapp.js asks for the ones due: due()), and your phones get a
// notification when you're away from the computer (notify.js, as for an agent that needs you).
// Home lists the ones with a time under Coming Up, and Settings › Meetings & Voice › Ask From Any
// App all of them, to tick off, put off or delete.
//
// Kept in the data folder (reminders.json): [{ id, text, at, made, from, fired, shown, done }]. at:
// when it's due (ISO), or null; from: the kind of app it was made in (shared/ask/apps.js), never
// which; fired: when it came due; shown: when the desktop app showed it; done: when you ticked it
// off. Done ones go after a week, and the list keeps 300 at most.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { dataFile, writeFileAtomic } from './paths.js'

const MAX = 300
const WEEK = 7 * 864e5
const iso = (v) => { const t = v instanceof Date ? +v : typeof v === 'number' ? v : Date.parse(v || ''); return Number.isFinite(t) && t > 0 ? new Date(t).toISOString() : null }
const one = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 500)

// notify(note): tells your phones (notify.js send, with where you are). onChange(): one was made,
// changed or came due (Home looks again). now(): the clock (tests).
export function make({ file = dataFile('reminders.json'), notify = async () => {}, onChange = () => {}, now = () => Date.now() } = {}) {
  let list = (() => { try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(j) ? j.filter((x) => x?.id && typeof x.text === 'string') : [] } catch { return [] } })()
  const save = () => {
    const t = now()
    list = list.filter((x) => !x.done || t - Date.parse(x.done) < WEEK).slice(-MAX)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    writeFileAtomic(file, `${JSON.stringify(list, null, 2)}\n`)
    try { onChange() } catch { /* Home looks again soon anyway */ }
  }
  const find = (id) => {
    const x = list.find((r) => r.id === String(id))
    if (!x) throw Object.assign(new Error('That reminder isn\'t there any more'), { status: 404 })
    return x
  }
  // Open ones: due first (the soonest first), then those with no time, newest first; with all, the
  // last week's done ones too.
  function all({ done = false } = {}) {
    const open = list.filter((x) => !x.done)
    const timed = open.filter((x) => x.at).sort((a, b) => a.at.localeCompare(b.at))
    const loose = open.filter((x) => !x.at).sort((a, b) => b.made.localeCompare(a.made))
    return [...timed, ...loose, ...(done ? list.filter((x) => x.done).sort((a, b) => b.done.localeCompare(a.done)) : [])]
  }
  function add({ text, at = null, from = null } = {}) {
    const words = one(text)
    if (!words) throw new Error('Say what to be reminded of')
    const item = { id: crypto.randomBytes(6).toString('base64url'), text: words, at: iso(at), made: new Date(now()).toISOString(), from: typeof from === 'string' ? from.slice(0, 20) : null, fired: null, shown: null, done: null }
    list.push(item)
    save()
    return item
  }
  // A new time (put off: it comes due again then), its words, or ticked off (done) or not.
  function update(id, patch = {}) {
    const x = find(id)
    if ('at' in patch) { x.at = iso(patch.at); x.fired = null; x.shown = null }
    if (typeof patch.text === 'string' && one(patch.text)) x.text = one(patch.text)
    if (typeof patch.done === 'boolean') x.done = patch.done ? new Date(now()).toISOString() : null
    save()
    return x
  }
  function remove(id) {
    const x = find(id)
    list = list.filter((r) => r !== x)
    save()
    return { removed: x.id }
  }
  // Each one whose time has come: fired, and your phones told (unless you're at the computer, where
  // the desktop app shows it).
  async function tick() {
    const t = now()
    const due = list.filter((x) => !x.done && x.at && !x.fired && Date.parse(x.at) <= t)
    if (!due.length) return []
    for (const x of due) x.fired = new Date(t).toISOString()
    save()
    for (const x of due) await notify({ kind: 'reminder', title: 'Reminder', body: x.text, url: '/', tag: `reminder-${x.id}` }).catch(() => {})
    return due
  }
  // For the desktop app: the ones that came due and it hasn't shown yet, marked shown.
  function due() {
    const out = list.filter((x) => !x.done && x.fired && !x.shown)
    if (!out.length) return []
    const t = new Date(now()).toISOString()
    for (const x of out) x.shown = t
    save()
    return out
  }
  return { all, add, update, remove, tick, due }
}
