// Undo for what's done to memory at once (server/meetmemory.js, projmemory.js, trash.js), in Chromium and
// WebKit: Tidy Up, two names merged, and the changes the nightly tidy proposed and you kept. Each is kept 30
// days in Recently Deleted, for a person only, and comes back as it was: all of it at once, or one by one.
// Names under their own ids, in their place, with those they were said not to be; a merge taken apart
// again, the projects and notes about each where they were; notes, proposals and MEMORY.md file by file.
// What changed since is never written over: a name learned again, a note edited, a project linked to
// another; it's said, and what can't come back yet waits. Stopped halfway, both ways. Deleted for good, one
// or all, nothing of it is left, nor in what was merged into it before. Someone who said !forget me to a bot
// is in none of it: what they told the bot isn't written there, and putting everything back changes
// nothing of the bot's. On the page: the note with Undo and ⌘Z for each, To Keep's Undo, and the list with
// each of several, on a computer and a phone, light and dark. (The copies in an Obsidian vault are
// obsidian-sync's.)
import fs from 'node:fs'
import path from 'node:path'
import { checks, until, sleep, browser, page, shot, spills, phoneFaults, rawFetch, listening, asPerson } from '../lib/harness.mjs'
import { botKit, M } from '../lib/bots.mjs'

const { ok, done } = checks('undo-memory')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const DAY = 864e5
const ago = (d) => new Date(Date.now() - d * DAY).toISOString()
const PID = 'prj_atlasaaa', OTHER = 'prj_boreasaa', S = `p.${PID}`
const nid = (s) => `n_${s.padEnd(10, 'a').slice(0, 10)}`
// Made-up names only.
const name = (id, term, more = {}) => ({ id, term, heard: [], note: '', source: 'learned', seen: (more.meetings || []).length, meetings: [], updatedAt: ago(2), ...more })
const TERMS = [
  name('tdanaruiz', 'Dana Ruiz', { kind: 'person', kindBy: 'you', source: 'you', heard: ['dana rees'], meetings: ['m1'] }),
  name('tdana', 'Dana', { note: 'runs the depot', noteBy: 'learned', heard: ['donna'], meetings: ['m2', 'm3'], dictations: [] }),
  name('tindia', 'India', { meetings: ['m1'] }),
  name('tnorth', 'Northwind', { kind: 'org', kindBy: 'you', note: 'customer', noteBy: 'you', meetings: ['m1', 'm2'] }),
  name('tmonday', 'Monday', { meetings: ['m2'] }),
  name('tgerman', 'German', { meetings: ['m2'] }),
  name('tspain', 'Spain', { meetings: ['m3'] }),
  name('tatlas', 'Atlas', { kind: 'project', kindBy: 'you', source: 'you', meetings: ['m1'] }),
  name('tatlasapp', 'Atlas app', { kind: 'project', meetings: ['m2'] }),
  name('toffice', 'Office', { meetings: ['m3'] }),
]
const APART = [['tdana', 'tspain'], ['tindia', 'tnorth'], ['tgerman', 'tmonday']]
const write = (data, where, id, o) => fs.writeFileSync(path.join(data, 'projects', PID, where, where === 'memory' ? `${o.type}-${id}.md` : `${id}.md`), `---\nid: ${id}\n${Object.entries(o).filter(([k]) => k !== 'body').map(([k, v]) => `${k}: ${v}`).join('\n')}\nscope: ${S}\n---\n${o.body}\n`)
const VENUE = { type: 'fact', title: 'The venue is the old mill', by: 'agent', by_name: 'Codex', source: 'you', created: ago(12), modified: ago(12), body: 'Booked for the launch.' }
function seed(data) {
  fs.mkdirSync(path.join(data, 'meetings'), { recursive: true })
  fs.writeFileSync(path.join(data, 'meetings', 'memory.json'), JSON.stringify({ terms: TERMS, apart: APART }, null, 2))
  for (const [id, title, term] of [[PID, 'Atlas', 'tatlasapp'], [OTHER, 'Boreas', null]]) {
    const dir = path.join(data, 'projects', id)
    for (const d of ['memory', 'proposed', 'trash']) fs.mkdirSync(path.join(dir, d), { recursive: true })
    fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ id, name: title, also: [], path: null, term, createdAt: ago(40) }))
  }
  const note = (...a) => write(data, ...a)
  note('memory', nid('old'), { type: 'decision', title: 'Ship the export in January', by: 'meeting', by_name: 'Weekly sync', source: 'you', created: ago(30), modified: ago(30), body: 'Dana ships the export in January.' })
  note('memory', nid('new'), { type: 'decision', title: 'Ship the export in March', by: 'chief', source: 'you', created: ago(2), modified: ago(2), body: 'Only after the audit.' })
  note('memory', nid('deck'), { type: 'open', title: 'Send the deck to finance', by: 'meeting', by_name: 'Weekly sync', source: 'you', created: ago(28), modified: ago(28), body: 'Priya sends it by the harbor gate.' })
  note('memory', nid('venue'), VENUE)
  note('memory', nid('who'), { type: 'person', title: 'Dana runs the depot', by: 'you', source: 'you', term: 'tdana', created: ago(9), modified: ago(9), body: 'Ask Dana about vans.' })
  note('proposed', nid('about'), { type: 'person', title: 'Dana likes early calls', by: 'meeting', by_name: 'Weekly sync', source: 'you', term: 'tdana', created: ago(1), modified: ago(1), fingerprint: 'made-up', body: 'Before nine.' })
}
const tidied = (id, act, target, more = {}) => ({ id: nid(id), type: 'decision', by: 'tidy', by_name: 'Nightly tidy', source: `tidy:${ago(0).slice(0, 10)}`, act, target: nid(target), created: ago(0), modified: ago(0), fingerprint: id, seen: 1, ...more })
const CHANGES = [
  tidied('xreplace', 'replace', 'old', { title: 'Contradicts a newer one', replaces: nid('new'), body: 'Both can not hold.' }),
  tidied('xretire', 'retire', 'deck', { title: 'Past its date', type: 'open', body: 'Keep takes it out.' }),
  tidied('xvenue', 'replace', 'venue', { title: 'Kept twice', replaces: nid('new'), body: 'Said twice.' }),
]

const bots = await botKit('undo-memory', { env: ({ data }) => { seed(data); return {} } })
const { slack, kit } = bots
const { api } = kit
const app = asPerson(kit) // (as Bridge AI's own window asks: only a person keeps or drops a note)
const D = kit.data
const read = (f) => { try { return fs.readFileSync(path.join(D, f), 'utf8') } catch { return null } }
const err = async (fn) => { try { await fn(); return null } catch (e) { return { status: e.status, text: e.message } } }
const part = async (title, fn) => { try { await fn() } catch (e) { ok(false, `${title}: ran to its end`, String(e.stack || e).slice(0, 900)) } }
const bin = async () => (await app('/trash')).items
const restore = (...ids) => app('/trash/restore', { ids })
const undo = (key) => app('/undo', { key })
const del = (p) => app(p, null, 'DELETE')
const memory = () => JSON.parse(read('meetings/memory.json'))
// (By their ids: the order they're shown in isn't the file's.)
const names = () => { const m = memory(); return JSON.stringify([m.terms.sort((x, y) => (x.id < y.id ? -1 : 1)), [...m.apart].map((p) => [...p].sort()).sort()]) }
const term = (id) => memory().terms.find((x) => x.id === id) || null
const project = (id = PID) => JSON.parse(read(`projects/${id}/project.json`))
const note = (id, where = 'memory') => { const dir = path.join(D, 'projects', PID, where); for (const f of fs.readdirSync(dir)) { const t = fs.readFileSync(path.join(dir, f), 'utf8'); if (t.includes(`id: ${id}`)) return t } return null }
const field = (text, k) => new RegExp(`^${k}: (.+)$`, 'm').exec(text || '')?.[1] || null
// Every file of a folder in the data folder: its path and what's in it.
const filesIn = (dir) => { const out = {}; const walk = (d) => { for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else out[path.relative(D, f)] = fs.readFileSync(f, 'utf8') } }; walk(path.join(D, dir)); return out }
const notesNow = () => { const all = filesIn(`projects/${PID}`); for (const k of Object.keys(all)) if (/state\.json$/.test(k)) delete all[k]; return all }
const differ = (x, y) => [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => x[k] !== y[k]).map((k) => [k, x[k] ?? null, y[k] ?? null])
// Where some words are in the data folder, the log and this suite's own Slack aside.
const wordsAt = (re) => { const out = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (e.isFile() && re.test(fs.readFileSync(f, 'utf8'))) out.push(path.relative(D, f)) } }; walk(D); return out }
const propose = (...list) => { for (const { id, ...o } of list) write(D, 'proposed', id, o) }
const keepAll = () => app('/memory/review/keep-group', { scope: S, source: CHANGES[0].source, ids: CHANGES.map((x) => x.id) })
const takeBack = (key) => app('/memory/review/undo-group', { undo: key })

try {
  await api('/setup', { name: 'Tester' })
  const hop = await rawFetch((await api('/browser-link', {})).url, { redirect: 'manual' })
  const cookie = String(hop.headers.get('set-cookie') || '').split(';')[0]
  const tab = async (p, body, method = body ? 'POST' : 'GET') => { const r = await rawFetch(`${kit.url}/api${p}`, { method, headers: { cookie, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, j: await r.json().catch(() => null) } }

  // ---------- Tidy Up ----------
  const GONE = ['tindia', 'tmonday', 'tspain']
  const tidy = (remove = GONE, keep = ['tgerman']) => app('/memory/tidy', { remove, keep })
  await part('Tidy Up, all at once', async () => {
    const was = names()
    const r = await tidy()
    ok(r.removed === 3 && r.kept && r.undo && GONE.every((id) => !term(id)) && term('tgerman').keep === true && !memory().apart.some((p) => p.some((x) => GONE.includes(x))), 'three names out, one kept as it is', r)
    const it = await bin()
    ok(it.length === 1 && it[0].kind === 'name' && it[0].several?.map((x) => x.title).join() === 'India,Monday,Spain' && Math.round((Date.parse(it[0].until) - Date.parse(it[0].at)) / DAY) === 30, 'one Tidy Up in Recently Deleted, with each name in it, for 30 days', it)
    const [a, c, d] = [await err(() => api('/trash/restore', { ids: [r.kept] })), await tab('/trash/restore', { ids: [`${r.kept}#tindia`] }), await tab('/trash')]
    ok(a?.status === 403 && c.status === 403 && !/India/.test(JSON.stringify(d.j)), 'a program or a browser tab can\'t put it back, and isn\'t told of it', [a, c, d])
    const back = await undo(r.undo)
    ok(back.names?.length === 3 && names() === was && !(await bin()).length, 'Undo: every name as it was, in its place, and the one kept offered again', [back, was, names()])
    ok((await err(() => undo(r.undo)))?.status === 410, 'once')
    const u = await tab('/memory/tidy', { remove: ['tindia'] })
    const v = await tab('/undo', { key: u.j.undo })
    ok(u.status === 200 && v.status === 200 && names() === was, 'done in a browser tab, its own Undo puts it back', [u, v])
  })
  await part('Tidy Up, one by one', async () => {
    const was = names()
    const r = await tidy(GONE, ['tnorth'])
    const one = (await restore(`${r.kept}#tmonday`)).done[0]
    let it = (await bin())[0]
    ok(one?.title === 'Monday' && term('tmonday') && !term('tindia') && !term('tspain') && it?.several?.map((x) => x.title).join() === 'India,Spain' && term('tnorth').keep, 'one of them back, the others waiting', [one, it])
    ok((await restore(`${r.kept}#tmonday`)).failed[0]?.code === 'gone', 'and it can\'t be put back twice')
    await restore(`${r.kept}#tspain`)
    it = (await bin())[0]
    ok(it?.title === 'India' && !it.several, 'the last one waits as itself', it)
    await restore(r.kept)
    const now = JSON.parse(names()), then = JSON.parse(was)
    ok(JSON.stringify(now[1]) === JSON.stringify(then[1]) && now[0].every((x) => { const y = then[0].find((z) => z.id === x.id); return JSON.stringify({ ...x, keep: undefined }) === JSON.stringify({ ...y, keep: undefined }) }) && !(await bin()).length, 'all of them back one at a time: each as it was, and who it was said not to be', [now, then])
    const x = await app('/memory/tidy', { keep: ['tgerman', 'toffice'] })
    ok(x.stayed === 2 && x.undo && term('toffice').keep, 'only keeping some: nothing in Recently Deleted, and an Undo', x)
    await undo(x.undo)
    ok(!term('toffice').keep && !term('tgerman').keep && !(await bin()).length, 'which offers them again')
    const y = await app('/memory/apart', { a: 'tatlas', b: 'tatlasapp' }), z = memory().apart.length
    await undo(y.undo)
    ok(z === memory().apart.length + 1, 'Not the same: undone too')
  })
  await part('What was learned again since', async () => {
    const r = await tidy(GONE, [])
    const mine = await app('/meetings/memory', { term: 'India', kind: 'org', note: 'the new office' })
    const alone = await restore(`${r.kept}#tindia`)
    ok(alone.failed[0]?.code === 'there' && /"India" is in memory already/.test(alone.failed[0].error), 'a name in memory again: the old one isn\'t put over it, and it says so', alone)
    const all = (await restore(r.kept)).done[0]
    ok(all?.names?.join() === 'Monday,Spain' && all.there?.join() === 'India' && term(mine.id)?.note === 'the new office' && !term('tindia') && (await bin())[0]?.title === 'India', 'all of them asked for: the others are back, that one waits, and it\'s said', all)
    await del(`/meetings/memory/${mine.id}`)
    const [newer, older] = await bin()
    await app('/trash/delete', { ids: [newer.id] })
    await restore(older.id)
    ok(term('tindia')?.meetings.join() === 'm1' && !(await bin()).length, 'and once the new one is out, the old one comes back')
  })

  // ---------- Merged ----------
  const merge = (into = 'tdanaruiz', from = 'tdana') => app('/memory/merge', { into, from })
  const terms = () => [field(note(nid('who')), 'term'), field(note(nid('about'), 'proposed'), 'term'), project().term]
  await part('Merged, and two again', async () => {
    // (Once there and back first, so every file is as Bridge AI itself writes it.)
    await undo((await merge()).undo)
    const [was, files] = [names(), notesNow()]
    const r = await merge()
    const a = term('tdanaruiz')
    ok(a.also.join() === 'Dana' && a.note === 'runs the depot' && a.meetings.length === 3 && a.heard.includes('donna') && !term('tdana') && terms().slice(0, 2).join() === 'tdanaruiz,tdanaruiz', 'merged: one name with both, and the notes about it follow', [a, terms()])
    const it = (await bin())[0]
    ok(it?.kind === 'merge' && it.title === 'Dana' && it.into === 'Dana Ruiz', 'in Recently Deleted: which into which', it)
    const back = await undo(r.undo)
    ok(names() === was && !differ(files, notesNow()).length && back.into === 'Dana Ruiz' && !back.since, 'Undo: two names again, and every note and proposal about each as it was, file by file', [differ(files, notesNow()), was, names()])
    // Dropped while they were one: a note about the first is still about the first.
    const m2 = await merge()
    await del(`/memory/notes/${S}/${nid('who')}`)
    await restore(m2.kept)
    await restore((await bin()).find((x) => x.kind === 'note').id)
    ok(terms()[0] === 'tdana', 'a note dropped meanwhile is about the right one when it\'s back', terms())
    // Said not to be the same, one tidied away and then the other merged: put back in that order too.
    const s = await tidy(['tspain'], []), m3 = await merge()
    await restore(s.kept); await restore(m3.kept)
    ok(names() === was && memory().apart.some((x) => x.includes('tdana') && x.includes('tspain')), 'two you said aren\'t the same, both back in the other order: still not the same', [was, names()])
    const p = await merge('tatlas', 'tatlasapp')
    const linked = project().term
    await undo(p.undo)
    ok(linked === 'tatlas' && project().term === 'tatlasapp' && names() === was, 'a project\'s link too', [linked, project()])
  })
  await part('Merged, and changed since', async () => {
    const was = term('tdana')
    let r = await merge()
    await app('/meetings/memory/tdanaruiz', { note: 'moved to the harbor', heard: ['dana rees', 'donna', 'dina'] }, 'PATCH')
    let back = (await restore(r.kept)).done[0]
    const a = term('tdanaruiz')
    ok(back.since === true && a.note === 'moved to the harbor' && a.heard.join() === 'dana rees,dina' && !a.also && JSON.stringify(term('tdana')) === JSON.stringify(was), 'what you wrote on it since stays, and it says so; the other is as it was', [back, a, term('tdana')])
    await app('/meetings/memory/tdanaruiz', { note: '', heard: ['dana rees'] }, 'PATCH')
    r = await merge('tatlas', 'tatlasapp')
    const f = path.join(D, 'projects', PID, 'project.json')
    fs.writeFileSync(f, JSON.stringify({ ...project(), term: 'tnorth' }))
    back = (await restore(r.kept)).done[0]
    ok(back.since === true && project().term === 'tnorth' && term('tatlasapp'), 'a project linked to another since stays linked there, and it says so', [back, project()])
    fs.writeFileSync(f, JSON.stringify({ ...project(), term: 'tatlasapp' }))
    // Done to the one it went into since: that first.
    r = await merge()
    const out = await del('/meetings/memory/tdanaruiz')
    const no = (await restore(r.kept)).failed[0]
    ok(no?.code === 'first' && /Restore that first/.test(no.error) && !term('tdana'), 'the one it went into is out of memory: it says to restore that first', no)
    await restore(out.kept); await restore(r.kept)
    ok(term('tdana') && term('tdanaruiz') && !(await bin()).length, 'and then both are back')
  })

  // ---------- The nightly tidy's changes, kept ----------
  await part('The nightly tidy, kept and taken back', async () => {
    propose(...CHANGES)
    await takeBack((await keepAll()).undo)
    const files = notesNow()
    const r = await keepAll()
    const index = read(`projects/${PID}/memory/MEMORY.md`)
    ok(r.kept === 3 && !r.problems.length && field(note(nid('old')), 'replaced_by') === nid('new') && field(note(nid('deck')), 'retired') && !/in January|deck to finance|old mill/.test(index) && /in March/.test(index), 'Keep all: three notes changed', [r, index])
    const it = (await bin())[0]
    ok(it?.kind === 'tidied' && it.of === 'Atlas' && it.several?.length === 3 && it.several.some((x) => x.title === 'Ship the export in January' && x.act === 'replace' && x.by === 'Ship the export in March'), 'one in Recently Deleted, with what was done to each', it)
    ok((await err(() => api('/memory/review/undo-group', { undo: r.undo })))?.status === 403, 'a program can\'t take it back')
    const back = await takeBack(r.undo)
    ok(back.ok && !differ(files, notesNow()).length && !(await bin()).length, 'Undo: every note, MEMORY.md and what was waiting, file by file as before', [back, differ(files, notesNow())])
    // One by one, from Recently Deleted.
    const r2 = await keepAll(), id = r2.kept && (await bin())[0].id
    const one = (await restore(`${id}#${nid('xretire')}`)).done[0]
    ok(one?.title === 'Send the deck to finance' && !field(note(nid('deck')), 'retired') && field(note(nid('old')), 'replaced_by') && (await bin())[0].several.length === 2, 'one note back as it was, the others still changed', one)
    await restore(id)
    ok(!differ(files, notesNow()).length, 'then the rest: as before', differ(files, notesNow()))
    const single = await app(`/memory/review/${S}/${nid('xretire')}/keep`, {})
    ok(single.undo && (await bin())[0]?.title === 'Send the deck to finance' && (await bin())[0].act === 'retire', 'one kept by itself is there by its name', await bin())
    await takeBack(single.undo)
    ok(!differ(files, notesNow()).length, 'and taken back', differ(files, notesNow()))
    // Marked past its date by you, after the tidy had said it no longer holds: yours, and whole.
    const again = await app(`/memory/review/${S}/${nid('xretire')}/keep`, {})
    await app(`/memory/notes/${S}/${nid('deck')}`, { past: true }, 'PATCH')
    const no = await err(() => takeBack(again.undo))
    ok(no?.status === 409 && /changed since/.test(no.text) && field(note(nid('deck')), 'retired') && field(note(nid('deck')), 'valid_until'), 'one you marked past its date since stays so, and it says so', [no, note(nid('deck'))])
    await app(`/memory/notes/${S}/${nid('deck')}`, { past: false, was: null }, 'PATCH')
    await takeBack(again.undo)
    ok(!field(note(nid('deck')), 'retired') && !(await bin()).length && note(nid('xretire'), 'proposed'), 'and once you\'ve unmarked it, the tidy\'s change waits again', [note(nid('deck')), await bin()])
  })
  await part('The nightly tidy, and changed since', async () => {
    const r = await keepAll(), id = (await bin())[0].id
    await app(`/memory/notes/${S}/${nid('old')}`, { body: 'Dana ships it, with Priya.' }, 'PATCH')
    await app(`/memory/notes/${S}/${nid('deck')}`, { past: false, was: null }, 'PATCH')
    await app(`/memory/notes/${S}/${nid('deck')}`, { retired: '2026-01-01' }, 'PATCH')
    await del(`/memory/notes/${S}/${nid('venue')}`)
    const back = await takeBack(r.undo)
    const old = note(nid('old'))
    ok(!field(old, 'replaced_by') && /with Priya/.test(old), 'a note edited since: back in use, your words kept', old)
    ok(back.since?.join() === 'Send the deck to finance' && field(note(nid('deck')), 'retired') === '2026-01-01', 'one you retired yourself since stays so, and it says so', back)
    ok(back.there?.join() === 'The venue is the old mill' && (await bin()).some((x) => x.id === id && x.title === 'The venue is the old mill'), 'one you deleted since waits: restored first, and it says so', [back, await bin()])
    ok((await restore(id)).failed[0]?.code === 'first', 'asked for again, it says so again')
    // That note deleted for good: nothing of it waits.
    await app('/trash/delete', { ids: [(await bin()).find((x) => x.kind === 'note').id] })
    ok(!(await bin()).length && !wordsAt(/old mill/).length, 'and deleted for good, what was kept of its change goes with it', [await bin(), wordsAt(/old mill/)])
  })
  await part('What a meeting proposed, kept and taken back', async () => {
    const g = (await api('/memory/review')).scopes.find((x) => x.scope === S).groups.find((x) => x.items.some((y) => y.id === nid('about')))
    const at = (f) => app('/memory/review/keep-group', { scope: S, source: g.source, ids: [nid('about')], ...f })
    let r = await at()
    await takeBack(r.undo)
    ok(!note(nid('about')) && note(nid('about'), 'proposed') && !(await bin()).length, 'a new note: waiting again, with nothing in Recently Deleted')
    r = await at()
    await app(`/memory/notes/${S}/${nid('about')}`, { body: 'Before eight.' }, 'PATCH')
    const no = await err(() => takeBack(r.undo))
    ok(no?.status === 409 && /changed since/.test(no.text) && /Before eight/.test(note(nid('about'))), 'edited since: it stays, and it says so', no)
  })

  // ---------- Stopped halfway ----------
  await part('Stopped halfway', async () => {
    propose(CHANGES[0], CHANGES[1])
    const entry = (id) => path.join(D, '.trash', id, 'entry.json')
    const set = (id, more) => fs.writeFileSync(entry(id), JSON.stringify({ ...JSON.parse(fs.readFileSync(entry(id), 'utf8')), ...more }))
    await sleep(300)
    const was = names()
    const before = { 'meetings/memory.json': read('meetings/memory.json'), ...filesIn('projects') }
    const t = await tidy(['tindia', 'tspain'], []), m = await merge(), k = await app('/memory/review/keep-group', { scope: S, source: CHANGES[0].source, ids: CHANGES.slice(0, 2).map((x) => x.id) })
    const kid = (await bin()).find((x) => x.kind === 'tidied').id
    const after = [names(), terms().join(), field(note(nid('old')), 'replaced_by')]
    // Doing it, stopped once it was written down and before anything changed: the next start does it.
    const files = { ...filesIn('projects') }
    await kit.crash(() => { for (const f of Object.keys(files)) if (!(f in before)) fs.rmSync(path.join(D, f)); for (const [f, text] of Object.entries(before)) fs.writeFileSync(path.join(D, f), text); for (const id of [t.kept, m.kept, kid]) set(id, { state: 'going' }) })
    ok(k.kept === 2 && await until(() => JSON.stringify([names(), terms().join(), field(note(nid('old')), 'replaced_by')]) === JSON.stringify(after), 15000, 200), 'stopped as it began: the next start does the rest', [names(), after[0], terms()])
    ok(await until(() => [t.kept, m.kept, kid].every((id) => JSON.parse(fs.readFileSync(entry(id), 'utf8')).state === 'in'), 8000, 100), 'and each waits in Recently Deleted')
    // Putting back: one of several, and all of the others.
    await kit.crash(() => { set(t.kept, { state: 'back', only: 'tspain' }); set(m.kept, { state: 'back' }); set(kid, { state: 'back' }) })
    ok(await until(() => term('tspain') && term('tdana') && !field(note(nid('old')), 'replaced_by') && !fs.existsSync(entry(m.kept)) && !fs.existsSync(entry(kid)), 15000, 200) && !term('tindia'), 'stopped putting back: the next start does it, and only the one asked for of several', [term('tindia'), term('tspain'), term('tdana')])
    await restore(t.kept)
    ok(names() === was && !(await bin()).length, 'then all of it is as it was', [was, names()])
  })

  // ---------- Gone for good, and forgotten ----------
  await part('Deleted for good', async () => {
    await app('/meetings/memory', { term: 'Quillfeather Vane', kind: 'person', note: 'the harbor pilot' })
    await app('/meetings/memory', { term: 'Quillfeather', note: 'steers the pilot boat' })
    const [whole, first] = ['Quillfeather Vane', 'Quillfeather'].map((x) => memory().terms.find((y) => y.term === x).id)
    await merge(whole, first)
    const r = await tidy([whole, 'toffice'], [])
    ok(wordsAt(/Quillfeather/).some((f) => f.startsWith('.trash')), 'a person merged, then tidied away: both wait')
    await api('/memory') // (About You, made again without them, and Chief of Staff's copy)
    await until(() => !/Quillfeather/.test(read('chief/about-you.md') || ''), 5000)
    const gone = await app('/trash/delete', { ids: [`${r.kept}#${whole}`] })
    ok(gone.done.length === 1 && !wordsAt(/Quillfeather|harbor pilot|pilot boat/).length && (await bin()).length === 1, 'that one deleted for good: nothing of the person is left, nor of the name merged into it before', [gone, wordsAt(/Quillfeather|harbor pilot|pilot boat/), await bin()])
    await restore(r.kept)
    ok(term('toffice') && !memory().terms.some((x) => /Quillfeather/.test(x.term)), 'and the rest of that Tidy Up restored doesn\'t bring them back')
  })
  await part('Someone who said !forget me', async () => {
    await api('/agents/catalog')
    await api('/bots', { name: 'Helpdesk' })
    await app('/bots/b1/tokens', { appToken: 'xapp-test', botToken: 'xoxb-test' })
    await app('/bots/b1/settings', { answerIn: 'thread', askers: [{ id: 'U0DANA', name: 'Dana' }] })
    await bots.connected()
    await app('/bots/b1/memory', { kind: 'person', of: 'U0DANA', ofName: 'Dana', text: 'Dana keeps bees at Foxglove' })
    propose(CHANGES[0], CHANGES[1])
    await sleep(300)
    await tidy(['tindia'], []); await merge()
    await app('/memory/review/keep-group', { scope: S, source: CHANGES[0].source, ids: CHANGES.slice(0, 2).map((x) => x.id) })
    const kept = JSON.stringify(filesIn('.trash'))
    ok((await bin()).length === 3 && !/Foxglove/.test(kept), 'what was tidied and merged keeps nothing a bot was told')
    const q = await slack.ask({ user: 'U0DANA', text: `${M} !forget me` })
    const said = await until(async () => (await slack.state()).posted.find((x) => x.thread_ts === q.ts), 15000)
    ok(/deleted what I remembered about you/.test(said?.text || '') && !/Foxglove/.test(read('bots/b1/memory.json')), 'they say !forget me: it\'s gone from what the bot remembers', said?.text)
    const left = wordsAt(/Foxglove/)
    const its = JSON.stringify([read('bots/b1/memory.json'), read('bots/b1/people.json')])
    for (const x of await bin()) await restore(x.id)
    ok(!(await bin()).length && term('tdana') && wordsAt(/Foxglove/).join() === left.join() && JSON.stringify([read('bots/b1/memory.json'), read('bots/b1/people.json')]) === its, 'everything put back after it: nothing of theirs is back, and the bot\'s own is as it was', wordsAt(/Foxglove/))
  })

  // ---------- On the page ----------
  const KEY = process.platform === 'darwin' ? 'Meta' : 'Control'
  const said = (p) => p.locator('.undo-note')
  const saidNote = async (p, re, ms = 6000) => !!(await until(async () => re.test(await said(p).innerText().catch(() => '')), ms, 60))
  const noteIn = (p) => until(async () => (await said(p).evaluate((x) => Number(getComputedStyle(x).opacity)).catch(() => 0)) === 1, 3000, 40) // (it fades in)
  const toMemory = async (p) => {
    await listening(p, 'bridge-open-meeting')
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } })))
    await p.locator('.mt-view .pane-head .seg button[data-view="memory"]').click({ timeout: 10000 })
    await p.locator('.mm-page').first().waitFor({ timeout: 10000 })
  }
  const toKeep = async (p) => { await toMemory(p); await p.evaluate((s) => window.dispatchEvent(new CustomEvent('bridge-memory-focus', { detail: { kind: 'keep', scope: s } })), S); await p.locator('.mk-view').first().waitFor({ timeout: 10000 }) }
  const settingsAt = async (p) => { await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'deleted' } }))); await p.locator('.rd').waitFor({ timeout: 10000 }) }
  const LONG = 'The Northwind and Boreas harbor renovation steering group for the winter of 2027'
  await part('On the page', async () => {
    write(D, 'memory', nid('venue'), VENUE)
    await app(`/memory/notes/${S}/${nid('deck')}`, { retired: '' }, 'PATCH')
    propose(...CHANGES)
    await sleep(300)
    const { ctx, p, errors } = await page(b, kit.url, { window: kit.windowSecret, width: 1440, height: 900 })
    await p.locator('.rail-nav-btn').first().waitFor({ timeout: 20000 })
    await toMemory(p)
    const was = names()
    await p.locator('.mm-tidy button', { hasText: 'Review' }).click()
    ok(/Recently Deleted for 30 days/.test(await p.locator('.mm-tidy').innerText()), 'Tidy Up says where what you remove waits')
    const n = await p.locator('.mm-tidy-row').count()
    await p.locator('.mm-tidy-row[data-term="German"] input').uncheck()
    await p.locator('.mm-tidy button', { hasText: `Remove ${n - 1}, keep the rest` }).click()
    ok(await saidNote(p, new RegExp(`Took ${n - 1} names out of memory\\.`)) && /Undo/.test(await said(p).innerText()) && await until(async () => !(await p.locator('.mm-tidy').count()), 6000), 'a Tidy Up: said, with Undo', await said(p).innerText().catch(() => null))
    await noteIn(p); await shot(p, `${tag}undo-memory-tidy`)
    await said(p).locator('button').click()
    ok(await saidNote(p, new RegExp(`${n - 1} names are back\\.`)) && names() === was && await until(async () => (await p.locator('.mm-tidy').count()) === 1, 6000), 'Undo: they\'re back, and offered again', [was, names()])
    await p.locator('.mm-same button', { hasText: 'Review' }).click()
    await p.locator('.mm-same-row', { hasText: 'Dana' }).locator('button', { hasText: 'Keep "Dana Ruiz"' }).click()
    ok(await saidNote(p, /Merged Dana into Dana Ruiz\./) && !term('tdana'), 'a merge: said, with Undo')
    await p.locator('.mm-page').first().click({ position: { x: 4, y: 4 } }).catch(() => {})
    await p.keyboard.press(`${KEY}+z`)
    ok(await saidNote(p, /Dana Ruiz and Dana are two names again\./) && names() === was, '⌘Z: two names again', await said(p).innerText().catch(() => null))
    await p.keyboard.press(`${KEY}+Shift+z`)
    ok(await saidNote(p, /Merged Dana into Dana Ruiz\./) && !term('tdana'), '⇧⌘Z: merged again')
    await toKeep(p)
    const card = p.locator('.mk-group[data-group^="tidy:"]')
    await card.locator('button', { hasText: 'Keep all 3' }).click()
    ok(await until(async () => /Kept all 3/.test(await p.locator('.mn-done').innerText().catch(() => '')), 6000) && field(note(nid('old')), 'replaced_by'), 'To Keep: all three of the nightly tidy kept')
    await shot(p, `${tag}undo-memory-kept`)
    await p.locator('.mn-done button', { hasText: 'Undo' }).click()
    ok(await until(() => !field(note(nid('old')), 'replaced_by'), 6000) && await until(async () => (await card.locator('.mk-card').count()) === 3, 6000) && await saidNote(p, /3 are waiting to be kept again\./), 'Undo there: the notes are as they were, and the three wait again')
    await card.locator('.mk-card', { hasText: 'Past its date' }).locator('.mk-keep').click()
    ok(await until(() => field(note(nid('deck')), 'retired'), 6000) && await until(async () => /Kept: Past its date/.test(await p.locator('.mn-done').innerText().catch(() => '')), 6000), 'one kept by itself')
    await p.locator('.mk-head h2').click()
    await p.keyboard.press(`${KEY}+z`)
    ok(await until(() => !field(note(nid('deck')), 'retired'), 6000) && await saidNote(p, /"Past its date" is waiting to be kept again\./), '⌘Z there too')
    await card.locator('button', { hasText: 'Keep all 3' }).click()
    await until(() => field(note(nid('old')), 'replaced_by'), 6000)
    // The list.
    const long = (await app('/meetings/memory', { term: LONG, kind: 'project' })).id
    await tidy([...GONE, long], [])
    await settingsAt(p)
    const row = (k) => p.locator(`.rd > .rd-list > .rd-row[data-kind="${k}"]`)
    await row('name').waitFor({ timeout: 8000 })
    const text = await p.locator('.rd').innerText()
    ok(/Tidy Up: 4 names/.test(text) && /"Dana" merged into "Dana Ruiz"/.test(text) && /Merged .+, kept 30 more days/.test(text) && /Nightly tidy: 3 notes/.test(text) && /Changed .+, kept 30 more days/.test(text) && /Atlas/.test(text), 'Recently Deleted: a Tidy Up, a merge and the nightly tidy, each by what it did', text.slice(0, 900))
    await row('name').locator('button', { hasText: 'Show them' }).click()
    await row('tidied').locator('button', { hasText: 'Show them' }).click()
    ok((await row('name').locator('[data-part]').count()) === 4 && /Replaced by "Ship the export in March"/.test(await row('tidied').innerText()) && /Retired: past its date/.test(await row('tidied').innerText()), 'opened: each of them, and what was done to it', await row('tidied').innerText())
    await p.locator('.rd').scrollIntoViewIfNeeded(); await shot(p, `${tag}undo-memory-list`)
    await row('name').locator('[data-part="tspain"] .btn').click()
    ok(await saidNote(p, /Spain is back\./) && term('tspain') && await until(async () => (await row('name').locator('[data-part]').count()) === 3, 6000), 'one restored there, the rest still waiting')
    const now = row('name').locator('[data-part="tmonday"] .rd-now')
    await now.click(); await sleep(650); await now.click()
    ok(await saidNote(p, /Monday is deleted for good\./) && !term('tmonday') && await until(async () => (await row('name').locator('[data-part]').count()) === 2, 6000), 'one deleted for good there, pressed twice')
    await row('merge').locator('.rd-now').click(); await sleep(650); await row('merge').locator('.rd-now').click()
    ok(await saidNote(p, /The names stay merged\. That can't be undone any more\./) && await until(async () => !(await row('merge').count()), 6000), 'a merge\'s Delete Now says what it does: they stay merged')
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
    // The note after a Tidy Up, on a phone and in the dark, and its Undo there.
    const still = names()
    for (const [mode, phone] of [['dark', false], ['light', true], ['dark', true]]) {
      const x = await page(b, kit.url, { window: kit.windowSecret, mode, ...(phone ? { phone: true } : { width: 1440, height: 900 }) })
      await x.p.locator('.rail-nav-btn, .tabbar').first().waitFor({ timeout: 20000 })
      await toMemory(x.p)
      await x.p.locator('.mm-tidy button', { hasText: 'Review' }).click()
      await x.p.locator('.mm-tidy button', { hasText: /^Remove / }).click()
      const told = await saidNote(x.p, /Took .+ out of memory\./)
      await noteIn(x.p); await shot(x.p, `${tag}undo-memory-tidy-${phone ? 390 : 1440}${mode === 'dark' ? '-dark' : ''}`)
      const f = phone ? await phoneFaults(x.p, '.undo-note') : {}
      await said(x.p).locator('button').click()
      ok(told && !f.wider && !f.small && !f.past && !f.covered && await until(() => names() === still, 6000), `${phone ? 'phone' : 'computer'} ${mode}: a Tidy Up, said, and undone there`, [told, f, names()])
      await x.ctx.close()
    }
    // A phone, and the dark. (One by itself there too, beside the several.)
    await tidy(['tspain'], [])
    for (const [mode, width, phone] of [['dark', 1440, false], ['light', 390, true], ['dark', 390, true], ['light', 320, true]]) {
      const x = await page(b, kit.url, { window: kit.windowSecret, mode, ...(phone ? { phone: true } : { width, height: 900 }) })
      if (phone && width !== 390) await x.p.setViewportSize({ width, height: 700 })
      await x.p.locator('.rail-nav-btn, .tabbar').first().waitFor({ timeout: 20000 })
      await sleep(1000)
      await settingsAt(x.p)
      const alone = x.p.locator('.rd-row[data-kind="name"]', { hasText: 'Spain' })
      await alone.waitFor({ timeout: 8000 })
      ok(!(await alone.locator('button', { hasText: 'Show them' }).count()), `${phone ? 'phone' : 'computer'} ${width} ${mode}: one name by itself has nothing to open`)
      if (width !== 320) { await alone.scrollIntoViewIfNeeded(); await shot(x.p, `${tag}undo-memory-one-${width}${mode === 'dark' ? '-dark' : ''}`) }
      for (const k of ['name', 'tidied']) await x.p.locator(`.rd-row[data-kind="${k}"] button`, { hasText: 'Show them' }).click({ timeout: 8000 })
      await x.p.locator('[data-part]').first().waitFor({ timeout: 5000 })
      const f = phone ? await phoneFaults(x.p, '.rd') : {}, s = await spills(x.p, '.rd')
      ok(!f.wider && !f.small && !f.past && !f.covered && !s.length, `${phone ? 'phone' : 'computer'} ${width} ${mode}: the list fits, long names too`, [f, s])
      await shot(x.p, `${tag}undo-memory-list-${width}${mode === 'dark' ? '-dark' : ''}`)
      await x.ctx.close()
    }
    // To Keep and its Undo on a phone.
    await restore((await bin()).find((x) => x.kind === 'tidied').id)
    const x = await page(b, kit.url, { window: kit.windowSecret, phone: true })
    await x.p.locator('.tabbar').first().waitFor({ timeout: 20000 })
    await toKeep(x.p)
    await x.p.locator('.mk-group[data-group^="tidy:"] button', { hasText: 'Keep all 3' }).click()
    await x.p.locator('.mn-done button', { hasText: 'Undo' }).waitFor({ timeout: 6000 })
    const f = await phoneFaults(x.p, '.mk-view')
    await shot(x.p, `${tag}undo-memory-phone-kept`)
    await x.p.locator('.mn-done button', { hasText: 'Undo' }).click()
    ok(!f.wider && !f.past && await until(() => !field(note(nid('old')), 'replaced_by'), 6000) && await until(async () => (await x.p.locator('.mk-group[data-group^="tidy:"] .mk-card').count()) === 3, 6000), 'phone: To Keep\'s Undo puts the notes back', f)
    await x.ctx.close()
  })
} catch (e) { ok(false, 'ran to its end', String(e.stack || e).slice(0, 900)) } finally { await b.close?.().catch(() => {}); await kit.stop?.(); await slack.stop?.() }
process.exit(done().fail ? 1 : 0)
