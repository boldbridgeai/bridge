// Stand-in for native/bridgereminders (Apple Reminders through EventKit, on a Mac), so the server's
// side (server/reminders.js, todos.js) and the pages can be checked on any computer, with no
// Reminders touched and no macOS question asked. A pretend Reminders store, in the JSON file
// $BRIDGEREMINDERS_STATE, which the test reads and changes as it goes (ticking one off "on the
// phone", deleting one), each time it's started:
//   { "status": "unknown" | "granted" | "denied" | "restricted",
//     "answer": "granted" | "denied",       what macOS's question gets, the first time it's asked
//     "lists": [{ "id", "title", "color", "default" }],
//     "items": { "<id>": { "title", "notes", "due", "list", "done", "doneAt", "alarms": [iso…] } },
//     "next": 1 }                           the next id's number
// Each start is noted in $BRIDGEREMINDERS_LOG ({ args, input }), so a test can see what was asked,
// and that nothing was asked at all where it shouldn't be.
//   (no command)       macOS's question: the status, once answered as "answer" says
//   status             the status word, never asking
//   lists | add | get | done <id> yes|no | alarm <id> <when>|none [<was>]
//                      as the helper does; without access, the status word and exit 3
const fs = require('node:fs')
const FILE = process.env.BRIDGEREMINDERS_STATE
const read = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')) } catch { return {} } }
const write = (s) => { const tmp = `${FILE}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(s, null, 1)); fs.renameSync(tmp, FILE) }
const [cmd = '', ...rest] = process.argv.slice(2)
const input = ['add', 'get'].includes(cmd) ? (() => { try { return JSON.parse(fs.readFileSync(0, 'utf8')) } catch { return null } })() : null
if (process.env.BRIDGEREMINDERS_LOG) fs.appendFileSync(process.env.BRIDGEREMINDERS_LOG, `${JSON.stringify({ args: [cmd, ...rest].filter(Boolean), input })}\n`)
const out = (o, code = 0) => { process.stdout.write(`${typeof o === 'string' ? o : JSON.stringify(o)}\n`); process.exit(code) }
const s = { status: 'unknown', lists: [], items: {}, next: 1, ...read() }

if (cmd === 'status') out(s.status)
if (!cmd) {
  if (s.status === 'unknown') { s.status = s.answer || 'granted'; write(s) }
  out(s.status)
}
if (!['lists', 'add', 'get', 'done', 'alarm'].includes(cmd)) out('usage', 2)
if (s.status !== 'granted') out(s.status, 3)
const def = s.lists.find((l) => l.default) || s.lists[0]
if (cmd === 'lists') out(s.lists.map((l) => ({ id: l.id, title: l.title, color: l.color || '#ff9500', default: l === def, account: 'iCloud', writable: true })))
if (cmd === 'add') {
  if (!input || !Array.isArray(input.items)) out({ error: 'Send {"list": id or null, "items": [...]} on stdin.' }, 2)
  const list = input.list ? s.lists.find((l) => l.id === input.list) : def
  if (!list) out({ error: input.list ? "That list isn't in Reminders any more." : 'Reminders has no list to add to. Make one in Reminders first.' }, 2)
  const items = input.items.map((it) => {
    if (!String(it.title || '').trim()) return { error: 'No words for it.' }
    const id = `rem-${s.next++}`
    s.items[id] = { title: it.title, notes: it.notes || '', due: it.due || null, list: list.id, done: false, doneAt: null, alarms: [] }
    return { id }
  })
  write(s)
  out({ list: { id: list.id, title: list.title }, items })
}
if (cmd === 'get') {
  out((input || []).map((id) => {
    const r = s.items[id]
    if (!r) return { id, found: false }
    const l = s.lists.find((x) => x.id === r.list)
    return { id, found: true, done: !!r.done, ...(r.doneAt ? { doneAt: r.doneAt } : {}), title: r.title, ...(r.due ? { due: r.due } : {}), list: r.list, listTitle: l?.title || '' }
  }))
}
const r = s.items[rest[0]]
if (!r) out({ error: "That reminder isn't in Reminders any more." }, 2)
if (cmd === 'done') {
  const on = rest[1] === 'yes'
  if (r.done !== on) { r.done = on; r.doneAt = on ? new Date().toISOString() : null; write(s) }
  out({ ok: true, done: r.done })
}
if (cmd === 'alarm') {
  const [, when, was] = rest
  if (was) r.alarms = r.alarms.filter((a) => Math.abs(Date.parse(a) - Date.parse(was)) >= 61000)
  if (when && when !== 'none') r.alarms.push(when)
  write(s)
  out({ ok: true })
}
