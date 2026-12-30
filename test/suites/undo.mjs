// Undo and Recently Deleted (server/trash.js, src/undo.js), in Chromium and WebKit. What a person
// deletes is kept 30 days and comes back as it was. Meetings: one with its sound, video, pictures,
// transcript with a word put right, notes, summary, folder, files and a saved note, deleted, looked
// for everywhere it shouldn't be (the list, search, questions, Insights, Home, memory, what agents
// and Bridge AI Sync are told, a folder backup), then restored and compared file by file; in a
// combined meeting, which it leaves, comes back into, or takes with it when it's one of two; a crash
// at each step of deleting and of restoring; a move that fails, which deletes nothing; its id taken
// meanwhile, which keeps both; one deleted for good, with nothing of it left anywhere; no way to what's
// there through Files, a Place or a link; 30 days passing. Who may: the app's window and a kept phone, never a
// program with the key, a browser tab, an agent or a phone not kept. On the page: the note with
// Undo, ⌘Z ten steps back across kinds and ⇧⌘Z again, a text field, a whiteboard and a terminal
// keeping their own ⌘Z; Recently Deleted in Meetings and in Settings with Restore, Delete Now and
// Delete All Now, found in ⌘K; the question before; on a computer and a phone, light and dark.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { startKit, startModel, checks, until, sleep, browser, page, shot, spills, phoneFaults, noServiceWorker, asPerson, kitCookie, tapPlace, rawFetch, ROOT, TEST, IS_WIN } from '../lib/harness.mjs'

const { ok, done } = checks('undo')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const model = await startModel('undo')
// The clock, in ms ahead of the real one: what the test writes to it.
const clock = path.join(TEST, '.out', `undo-clock-${which}`)
fs.mkdirSync(path.dirname(clock), { recursive: true })
fs.writeFileSync(clock, '0')
const kit = await startKit('undo', { window: true, config: { home: { on: true } }, env: { NODE_OPTIONS: `--import=${pathToFileURL(path.join(TEST, 'stand-ins', 'clock.mjs')).href}`, BRIDGE_TEST_CLOCK_FILE: clock } })
const { api, app } = kit
const MEET = path.join(kit.data, 'meetings')
const TRASH = path.join(MEET, '.trash')
const dirOf = (id) => path.join(MEET, id)
const metaOf = (id) => JSON.parse(fs.readFileSync(path.join(dirOf(id), 'meeting.json'), 'utf8'))
const err = async (fn) => { try { await fn(); return null } catch (e) { return { status: e.status, code: e.j?.code, text: e.message } } }
const listed = async () => (await api('/meetings')).meetings
const bin = async () => (await app('/trash')).items
const entries = () => { try { return fs.readdirSync(TRASH) } catch { return [] } }
const entryOf = (id) => JSON.parse(fs.readFileSync(path.join(TRASH, id, 'entry.json'), 'utf8'))
// Every file under a folder: its path and what's in it.
const filesIn = (dir, at = '') => Object.fromEntries(fs.readdirSync(path.join(dir, at), { withFileTypes: true }).sort((x, y) => (x.name < y.name ? -1 : 1)).flatMap((d) => (d.isDirectory() ? Object.entries(filesIn(dir, path.join(at, d.name))) : [[path.join(at, d.name), crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, at, d.name))).digest('hex')]])))
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y)
const differ = (x, y) => [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => x[k] !== y[k])
const settled = async (id) => until(() => { try { return entryOf(id).state === 'in' } catch { return false } }, 8000, 50)

// A meeting that's done, with a line said in it.
let nth = 0
const meeting = async (title, text = 'We agreed on the plan.', more = {}) => {
  const x = await api('/meetings', { title, call: false })
  await api(`/meetings/${x.id}/stop`, {})
  await until(async () => (await api(`/meetings/${x.id}`)).status === 'done', 10000)
  fs.appendFileSync(path.join(dirOf(x.id), 'transcript.jsonl'), `${JSON.stringify({ src: 'you', t0: 1, t1: 4, text, engine: 'test' })}\n`)
  const startedAt = new Date(Date.now() - (++nth) * 3600e3).toISOString()
  await until(async () => {
    fs.writeFileSync(path.join(dirOf(x.id), 'meeting.json'), JSON.stringify({ ...metaOf(x.id), startedAt, endedAt: new Date(Date.parse(startedAt) + 600e3).toISOString(), seconds: 600, ...more }))
    await sleep(250)
    return metaOf(x.id).seconds === 600
  }, 10000)
  return x.id
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

// One with a picture of the screen, a file sent with it and a video of the screen.
const withThings = async (title, text) => {
  const id = await meeting(title, text)
  const dir = dirOf(id)
  for (const d of ['captures', 'files']) fs.mkdirSync(path.join(dir, d), { recursive: true })
  fs.writeFileSync(path.join(dir, 'captures', 'c1.png'), PNG)
  fs.writeFileSync(path.join(dir, 'files', 'Deck.pdf'), '%PDF-1.4 made up')
  fs.writeFileSync(path.join(dir, 'video-1.webm'), crypto.randomBytes(90_000))
  fs.writeFileSync(path.join(dir, 'videos.json'), JSON.stringify([{ id: '1', file: 'video-1.webm', t: 0, seconds: 300, bytes: 90_000, ext: 'webm', type: 'video/webm', sound: 'mic', size: 'small', state: 'done', label: 'Slides' }], null, 2))
  const mine = { captures: [{ id: 'c1', t: 12, file: 'captures/c1.png', kind: 'you', note: 'The cover', read: 'done', text: 'Cover' }], links: [{ id: 'l1', kind: 'file', path: path.join(dir, 'files', 'Deck.pdf'), name: 'Deck.pdf', size: 16, from: 'you', addedAt: new Date().toISOString() }] }
  await until(async () => { fs.writeFileSync(path.join(dir, 'meeting.json'), JSON.stringify({ ...metaOf(id), ...mine })); await sleep(250); return metaOf(id).captures?.length === 1 && metaOf(id).links?.length === 1 }, 8000)
  return id
}

// Each part to its end, whatever another came to.
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: ran to its end`, String(e.stack || e).slice(0, 700)) } }

try {
  await api('/setup', { name: 'Tester' })
  await api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await api('/settings', { meetings: { engine: 'openai', model: 'openai:gpt-5', autoSummary: false, cleanup: false, nameSpeakers: false, insights: true } }, 'PATCH')

  // ---------- One meeting, everything in it ----------
  await part('One meeting, everything in it', async () => {
    const A = await meeting('Quarterly review', 'Aardvark pricing goes up in March.')
    const dir = dirOf(A)
    // What a meeting can have in it, each kind of file.
    fs.writeFileSync(path.join(dir, 'audio.webm'), crypto.randomBytes(50_000))
    fs.writeFileSync(path.join(dir, 'video.webm'), crypto.randomBytes(80_000))
    fs.writeFileSync(path.join(dir, 'summary.md'), '## Summary\n- Aardvark pricing goes up.\n\n## Action items\n- [ ] Tester: send the aardvark price list\n')
    fs.mkdirSync(path.join(dir, 'captures'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'captures', 'one.png'), PNG)
    await api(`/meetings/${A}/notes`, { text: 'aardvark margin question' }, 'PUT')
    await api(`/meetings/${A}`, { folder: 'Clients' }, 'PATCH')
    const saved = await api(`/meetings/${A}/save`, {})
    const note = saved.file
    ok(!!note && fs.existsSync(note), 'a meeting saved as a note to start with', saved)
    await sleep(600)
    const before = filesIn(dir)
    const m0 = await api(`/meetings/${A}`)
    const noteWas = fs.readFileSync(note, 'utf8')

    const r = await app(`/meetings/${A}`, null, 'DELETE')
    ok(r.ok && /^[0-9a-z]+-[0-9a-f]{12}$/.test(r.kept || '') && !fs.existsSync(dir), 'deleted: its folder is gone from the meetings, and it says where it is', r)
    ok(await settled(r.kept), 'what else a delete does is done a moment later', entries())
    ok(same(filesIn(path.join(TRASH, r.kept, 'meeting')), before), 'it moved whole: every file in it as it was', differ(filesIn(path.join(TRASH, r.kept, 'meeting')), before))
    if (!IS_WIN) ok((fs.statSync(path.join(TRASH, r.kept)).mode & 0o777) === 0o700 && (fs.statSync(path.join(TRASH, r.kept, 'entry.json')).mode & 0o777) === 0o600, 'only you can read what is kept there')
    // Nowhere meanwhile.
    ok(!(await listed()).some((x) => x.id === A), 'not in the list')
    ok((await err(() => api(`/meetings/${A}`)))?.code === 'no_meeting', 'its page is gone', await err(() => api(`/meetings/${A}`)))
    ok(!(await api('/meetings/search?q=aardvark')).results.length, 'not in search')
    const a0 = model.asked(/Answer from these meetings only/).length
    await api('/meetings/ask', { question: 'What did we say about aardvark pricing in March?' }).catch(() => {})
    ok(!/goes up in March/.test(model.asked(/Answer from these meetings only/).slice(a0)[0] || ''), 'not in what a question about your meetings reads')
    ok(!JSON.stringify(await api('/meetings/insights?days=all')).includes('Quarterly review'), 'not in Meeting Insights')
    ok(!JSON.stringify(await api('/home').catch((e) => ({ e: e.message }))).includes('aardvark') && !JSON.stringify(await api('/todos').catch(() => ({}))).includes('aardvark'), 'nor on Home or in To-dos')
    ok(!JSON.stringify(await api('/meetings/folders').catch(() => ({}))).includes(A), 'nor its folder\'s')
    for (const p of [`/meetings/${encodeURIComponent('.trash')}`, `/meetings/${encodeURIComponent(`.trash/${r.kept}/meeting`)}`]) ok((await err(() => api(p)))?.status >= 400, 'no way to it through the meetings\' own addresses', p)
    const marked = fs.readFileSync(note, 'utf8')
    ok(/^bridge_deleted: \d{4}-\d{2}-\d{2}$/m.test(marked), 'its saved note is marked deleted', marked.slice(0, 300))

    // Recently Deleted.
    const t = await app('/trash')
    const it = t.items.find((x) => x.id === r.kept)
    ok(t.can === true && t.days === 30 && it?.kind === 'meeting' && it.title === 'Quarterly review' && it.bytes >= 130_000 && it.seconds === 600, 'Recently Deleted has it: its name, its length and the room it takes', it)
    ok(Math.round((Date.parse(it.until) - Date.parse(it.at)) / 864e5) === 30, 'and until when it is kept: 30 days', it)

    // Restored.
    const back = await app('/trash/restore', { ids: [r.kept] })
    ok(back.done?.length === 1 && back.done[0].meeting === A && !back.failed.length, 'Restore: back under its own id', back)
    ok(same(filesIn(dir), before), 'every file in it as it was, byte for byte', differ(filesIn(dir), before))
    const m1 = await api(`/meetings/${A}`)
    ok(m1.folder === 'Clients' && m1.notes === m0.notes && m1.summary === m0.summary && m1.transcript?.length === m0.transcript.length && m1.title === m0.title, 'its folder, notes, summary, transcript and name', { folder: m1.folder })
    ok((await listed()).some((x) => x.id === A) && (await api('/meetings/search?q=aardvark')).results.length === 1, 'in the list and in search again')
    const unmarked = await until(() => { const s = fs.readFileSync(note, 'utf8'); return !/bridge_deleted/.test(s) && s }, 5000, 100)
    ok(unmarked === noteWas, 'its saved note is as it was before, not marked any more', (unmarked || '').slice(0, 300))
    ok(!(await bin()).length && !entries().filter((x) => !x.startsWith('.')).length, 'nothing left in Recently Deleted', entries())
    ok((await app('/trash/restore', { ids: [r.kept] })).failed?.[0]?.code === 'gone', 'restored twice: said, nothing done')

    // Deleted for good.
    const r2 = await app(`/meetings/${A}`, null, 'DELETE')
    await settled(r2.kept)
    const gone = await app('/trash/delete', { ids: [r2.kept] })
    ok(gone.done?.length === 1 && !entries().length && !(await bin()).length, 'Delete Now: off the disk', [gone, entries()])
    fs.rmSync(note, { force: true })
  })

  // ---------- Who may ----------
  await part('Who may', async () => {
    const A = await meeting('Pay review', 'Salaries for next year.')
    const e = await err(() => api(`/meetings/${A}`, null, 'DELETE'))
    ok(e?.status === 403 && e.code === 'person' && fs.existsSync(dirOf(A)), 'a program with the key can\'t delete a meeting, as before', e)
    const { kept } = await app(`/meetings/${A}`, null, 'DELETE')
    await settled(kept)
    const seen = await api('/trash')
    ok(seen.can === false && !seen.items.length && !JSON.stringify(seen).includes('Pay review'), 'nor see what is in Recently Deleted', seen)
    const e1 = await err(() => api('/trash/restore', { ids: [kept] }))
    const e2 = await err(() => api('/trash/delete', { ids: [kept] }))
    const e3 = await err(() => api('/trash/delete', { all: true }))
    ok([e1, e2, e3].every((x) => x?.status === 403 && x.code === 'person') && entries().includes(kept) && !fs.existsSync(dirOf(A)), 'nor restore it, delete it for good, or empty it', [e1, e2, e3])
    await app('/trash/delete', { all: true })
    ok(!entries().length, 'Delete All Now, by you: empty')
  })

  // ---------- In a combined meeting ----------
  await part('In a combined meeting', async () => {
    const [A, B, C] = [await meeting('Offsite evening', 'Dinner plans.'), await meeting('Offsite afternoon', 'Zebra hiring.'), await meeting('Offsite morning', 'Roadmap themes.')]
    const W = (await api('/meetings/combine', { ids: [A, B, C], title: 'The offsite' })).id
    fs.writeFileSync(path.join(dirOf(W), 'summary.md'), '## Summary\n- All of the offsite.\n')
    await api(`/meetings/${W}/notes`, { text: 'my own words on all of it' }, 'PUT')
    await sleep(400)
    const w0 = metaOf(W)
    const order = w0.parts
    // One of three.
    const d1 = (await app(`/meetings/${B}`, null, 'DELETE')).kept
    ok(!metaOf(W).parts.includes(B) && metaOf(W).summaryStale === 'parts', 'one of three deleted: the combined meeting goes on without it', metaOf(W).parts)
    await app('/trash/restore', { ids: [d1] })
    ok(same(metaOf(W).parts, order) && metaOf(B).partOf === W && !metaOf(W).summaryStale && metaOf(W).seconds === w0.seconds, 'restored: in its place in it again, its summary up to date as it was', metaOf(W))
    // Down to one: it goes too, and comes back.
    const d2 = (await app(`/meetings/${A}`, null, 'DELETE')).kept
    const d3 = (await app(`/meetings/${B}`, null, 'DELETE')).kept
    await settled(d3)
    let t = await bin()
    ok(!fs.existsSync(dirOf(W)) && !metaOf(C).partOf && t.length === 2 && t.find((x) => x.id === d3)?.with?.[0]?.title === 'The offsite', 'with one meeting left it is separated, and kept with the one that took it', t)
    await app('/trash/restore', { ids: [d3] })
    ok(fs.existsSync(dirOf(W)) && same(metaOf(W).parts, order.filter((x) => x !== A)) && metaOf(B).partOf === W && metaOf(C).partOf === W && (await api(`/meetings/${W}`)).notes === 'my own words on all of it', 'that one restored: the combined meeting is back, with its notes', fs.existsSync(dirOf(W)) && metaOf(W))
    await app('/trash/restore', { ids: [d2] })
    ok(same(metaOf(W).parts, order) && metaOf(A).partOf === W && !(await bin()).length, 'and the other one: all three in it, in order', metaOf(W))
    // Separated on its own.
    const d4 = (await app(`/meetings/${W}`, null, 'DELETE')).kept
    await settled(d4)
    ok([A, B, C].every((x) => fs.existsSync(dirOf(x)) && !metaOf(x).partOf), 'Separate: its meetings stay, on their own')
    await app('/trash/restore', { ids: [d4] })
    ok(same(metaOf(W).parts, order) && [A, B, C].every((x) => metaOf(x).partOf === W) && !metaOf(W).summaryStale, 'and Undo combines them again as they were', metaOf(W))
    // All of them, the combined one and its meetings, in one go.
    const all = await app('/meetings/bulk', { ids: [A, B, C, W], action: 'delete' })
    await until(() => entries().every((x) => entryOf(x).state === 'in'), 8000, 50)
    ok(all.kept?.length === 4 && ![A, B, C, W].some((x) => fs.existsSync(dirOf(x))), 'all four deleted at once', all)
    const r = await app('/trash/restore', { ids: [...all.kept].reverse() })
    ok(r.done.length === 4 && same(metaOf(W).parts, order) && [A, B, C].every((x) => metaOf(x).partOf === W) && !(await bin()).length, 'and restored at once: combined as they were', [r, metaOf(W).parts])
    // A combined one with none of its meetings here.
    const again = await app('/meetings/bulk', { ids: [A, B, C, W], action: 'delete' })
    await until(() => entries().every((x) => entryOf(x).state === 'in'), 8000, 50)
    const wk = again.kept.find((k) => entryOf(k).data.id === W)
    const no = await app('/trash/restore', { ids: [wk] })
    ok(no.failed?.[0]?.code === 'parts' && /Restore the meetings in it first/.test(no.failed[0].error) && entries().includes(wk), 'alone, with its meetings deleted: it says to restore them first', no)
    await app('/trash/delete', { all: true })
    ok(!entries().length, 'Delete All Now: nothing left', entries())
  })

  // ---------- What's in a meeting: a picture, a file, its video ----------
  await part('What\'s in a meeting: a picture, a file, its video', async () => {
    const A = await withThings('Design review', 'The new cover.')
    const dir = dirOf(A)
    await api(`/meetings/${A}/notes`, { text: 'before\n![The cover](captures/c1.png)\nafter' }, 'PUT')
    const was = { files: filesIn(dir), meta: metaOf(A) }
    const gone = async (what, path1, asks = api) => { const r = await asks(`/meetings/${A}/${path1}`, null, 'DELETE'); ok(!!r.kept, `${what}: deleted, and kept`, r); return r }
    const back = (what) => ok(same(filesIn(dir)['captures/c1.png'], was.files['captures/c1.png']) && same(filesIn(dir)['video-1.webm'], was.files['video-1.webm']) && same(filesIn(dir)['files/Deck.pdf'], was.files['files/Deck.pdf']) && same(metaOf(A).captures, was.meta.captures) && same(metaOf(A).links, was.meta.links) && same(filesIn(dir)['videos.json'], was.files['videos.json']) && same(filesIn(dir)['notes.md'], was.files['notes.md']), `${what}: put back where it was, the file and its place`, differ(filesIn(dir), was.files))
    let r = await gone('a picture', 'captures/c1')
    ok(!fs.existsSync(path.join(dir, 'captures', 'c1.png')) && !metaOf(A).captures.length && !/cover\]/.test(fs.readFileSync(path.join(dir, 'notes.md'), 'utf8')), 'it is out of the meeting and out of your notes')
    const no = await err(() => api('/trash/restore', { ids: [r.kept] }))
    const no2 = await err(() => api('/trash/restore', { ids: [r.kept], keys: { [r.kept]: 'guess' } }))
    ok(no?.status === 403 && no2?.status === 403, 'a program without what the delete answered can\'t put it back', [no, no2])
    await api('/trash/restore', { ids: [r.kept], keys: { [r.kept]: r.undo } })
    back('the picture, by whoever took it out')
    const link = metaOf(A).links[0].id
    r = await gone('a file sent with it', `links/${link}`)
    ok(!fs.existsSync(path.join(dir, 'files', 'Deck.pdf')) && (await bin())[0]?.title === 'Deck.pdf' && (await bin())[0].of === 'Design review', 'Recently Deleted names it, and its meeting', await bin())
    await app('/trash/restore', { ids: [r.kept] })
    back('the file')
    ok((await err(() => api(`/meetings/${A}/videos/1`, null, 'DELETE')))?.code === 'person', 'a program can\'t delete a video, as before')
    r = await gone('its video', 'videos/1', app)
    ok(!fs.existsSync(path.join(dir, 'video-1.webm')) && !(await api(`/meetings/${A}`)).videos?.length, 'the video is out of the meeting')
    await app('/trash/restore', { ids: [r.kept] })
    back('the video')
    // One of them deleted, then its meeting: the meeting first.
    const p1 = (await api(`/meetings/${A}/captures/c1`, null, 'DELETE')).kept
    const m1 = (await app(`/meetings/${A}`, null, 'DELETE')).kept
    await settled(m1)
    const x = await app('/trash/restore', { ids: [p1] })
    ok(x.failed[0]?.code === 'parts' && /Restore "Design review" first/.test(x.failed[0].error), 'a picture whose meeting was deleted too: restore the meeting first', x)
    const both = await app('/trash/restore', { ids: [m1, p1] })
    ok(both.done.length === 2, 'both, in that order', both)
    back('the picture in it')
    await app(`/meetings/${A}`, null, 'DELETE'); await app('/trash/delete', { all: true })
  })

  // ---------- Its id taken meanwhile ----------
  await part('Its id taken meanwhile', async () => {
    const A = await meeting('Kickoff', 'First words.')
    const copy = path.join(kit.dir, 'copy')
    fs.cpSync(dirOf(A), copy, { recursive: true })
    const { kept } = await app(`/meetings/${A}`, null, 'DELETE')
    await settled(kept)
    fs.cpSync(copy, dirOf(A), { recursive: true }) // (as Restore From a Folder brings it back)
    fs.writeFileSync(path.join(dirOf(A), 'notes.md'), 'typed since')
    const r = await app('/trash/restore', { ids: [kept] })
    const id = r.done[0]?.meeting
    ok(id && id !== A && metaOf(id).title === 'Kickoff (restored)' && fs.readFileSync(path.join(dirOf(A), 'notes.md'), 'utf8') === 'typed since' && metaOf(A).title === 'Kickoff', 'the same meeting here again meanwhile: both stay, the restored one saying so', r)
    // What a folder with no meeting in it, made just after, holds isn't lost either.
    const B = await meeting('Standup', 'Short one.')
    const b0 = filesIn(dirOf(B))
    const k2 = (await app(`/meetings/${B}`, null, 'DELETE')).kept
    fs.mkdirSync(dirOf(B)); fs.writeFileSync(path.join(dirOf(B), 'late.json'), '{}')
    await app('/trash/restore', { ids: [k2] })
    const { 'late.json': late, ...rest } = filesIn(dirOf(B))
    ok(late && same(rest, b0), 'something written for it after it was deleted is in it, and nothing of it was replaced', differ(rest, b0))
    await app('/meetings/bulk', { ids: [A, id, B], action: 'delete' }); await app('/trash/delete', { all: true })
  })

  // ---------- It can't be moved ----------
  if (!IS_WIN) await part('It can\'t be moved', async () => {
    const A = await meeting('Budget', 'Numbers.')
    const was = filesIn(dirOf(A))
    fs.rmSync(TRASH, { recursive: true, force: true })
    fs.writeFileSync(TRASH, 'in the way')
    const e = await err(() => app(`/meetings/${A}`, null, 'DELETE'))
    ok(e?.status === 500 && /couldn't be moved to Recently Deleted, so it wasn't deleted/.test(e.text) && same(filesIn(dirOf(A)), was) && (await listed()).some((x) => x.id === A), 'when it can\'t be moved nothing is deleted, and it says so', e)
    fs.rmSync(TRASH)
    fs.mkdirSync(TRASH, { mode: 0o500 })
    const e2 = await err(() => app(`/meetings/${A}`, null, 'DELETE'))
    ok(!!e2 && same(filesIn(dirOf(A)), was), 'nor when Recently Deleted can\'t be written to', e2)
    fs.chmodSync(TRASH, 0o700)
    await app(`/meetings/${A}`, null, 'DELETE'); await app('/trash/delete', { all: true })
  })

  // ---------- Only part of it can be done ----------
  if (!IS_WIN) await part('Only part of deleting it can be done', async () => {
    // What was moved, and then the meeting itself can't be written: it wasn't deleted, now or at the next start.
    const id = await withThings('Kick-off', 'Where we start.')
    const dir = dirOf(id), was = filesIn(dir), m0 = metaOf(id)
    const said = []
    fs.chmodSync(dir, 0o500)
    for (const what of ['links/l1', 'captures/c1']) said.push(await err(() => app(`/meetings/${id}/${what}`, null, 'DELETE')))
    fs.chmodSync(dir, 0o700)
    const locked = path.join(kit.dir, 'locked')
    fs.mkdirSync(locked); fs.renameSync(path.join(dir, 'videos.json'), path.join(locked, 'videos.json')); fs.symlinkSync(path.join(locked, 'videos.json'), path.join(dir, 'videos.json'))
    fs.chmodSync(locked, 0o500)
    said.push(await err(() => app(`/meetings/${id}/videos/1`, null, 'DELETE')))
    fs.chmodSync(locked, 0o700)
    fs.rmSync(path.join(dir, 'videos.json')); fs.renameSync(path.join(locked, 'videos.json'), path.join(dir, 'videos.json'))
    ok(said.length === 3 && said.every((e) => /^It couldn't be deleted: /.test(e?.text)), 'a file, a picture and a video that couldn\'t be deleted all the way: each says so', said)
    ok(same(filesIn(dir), was) && !entries().length, 'and each is where it was, not in Recently Deleted', [differ(filesIn(dir), was), entries()])
    await kit.crash(() => {})
    ok(metaOf(id).links?.length === 1 && metaOf(id).captures?.length === 1 && m0.links.length === 1 && fs.existsSync(path.join(dir, 'video-1.webm')) && !entries().length, 'nor does the next start delete them after all', metaOf(id))
    await app(`/meetings/${id}`, null, 'DELETE'); await app('/trash/delete', { all: true })
  })
  if (!IS_WIN) await part('Restored, and its folder in Recently Deleted can\'t go yet', async () => {
    // (A file in it open elsewhere, say.)
    const id = await withThings('Retro', 'What went well.')
    let k = (await app(`/meetings/${id}/captures/c1`, null, 'DELETE')).kept
    fs.chmodSync(TRASH, 0o500)
    const r = await app('/trash/restore', { ids: [k] })
    ok(r.done?.length === 1 && !r.failed.length && metaOf(id).captures.length === 1 && !(await bin()).length, 'restored, with its folder there that can\'t go yet: it says it\'s back, and it isn\'t listed', r)
    fs.chmodSync(TRASH, 0o700)
    k = (await app(`/meetings/${id}/captures/c1`, null, 'DELETE')).kept
    await kit.crash(() => {})
    ok(!metaOf(id).captures.length && (await bin()).map((x) => x.id).join() === k && await until(() => entries().join() === k, 5000, 50), 'and the next start doesn\'t restore it again over what you did since: it clears it', [metaOf(id).captures, entries()])
    await app(`/meetings/${id}`, null, 'DELETE'); await app('/trash/delete', { all: true })
  })
  if (!IS_WIN) await part('Restored at the second try, with its id taken', async () => {
    const A = await meeting('Offsite', 'Two days.')
    const copy = path.join(kit.dir, 'offsite')
    fs.cpSync(dirOf(A), copy, { recursive: true })
    const k = (await app(`/meetings/${A}`, null, 'DELETE')).kept
    await settled(k)
    fs.cpSync(copy, dirOf(A), { recursive: true })
    fs.chmodSync(MEET, 0o500)
    const no = await app('/trash/restore', { ids: [k] })
    fs.chmodSync(MEET, 0o700)
    const yes = await app('/trash/restore', { ids: [k] })
    const at = yes.done?.[0]?.meeting
    ok(/still in Recently Deleted/.test(no.failed?.[0]?.error) && at && at !== A && metaOf(at).id === at && metaOf(at).title === 'Offsite (restored)' && metaOf(A).title === 'Offsite', 'restored at the second try beside one that has its id: once, under one name of its own', [no, yes, at && metaOf(at).title])
    await app('/meetings/bulk', { ids: [A, at], action: 'delete' }); await app('/trash/delete', { all: true })
  })

  // ---------- Stopped in the middle ----------
  await part('Stopped in the middle', async () => {
    const [A, B, C] = [await meeting('Sprint two', 'Second.'), await meeting('Sprint one', 'First.'), await meeting('Demo', 'Third.')]
    const W = (await api('/meetings/combine', { ids: [A, B], title: 'Both sprints' })).id
    const saved = (await api(`/meetings/${C}/save`, {})).file
    await sleep(500)
    const whole = path.join(kit.dir, 'whole')
    fs.cpSync(MEET, whole, { recursive: true })
    const noteWas = fs.readFileSync(saved, 'utf8')
    const at = Date.now().toString(36)
    const entry = (n, id, title, state, data = {}) => {
      const key = `${at}-${String(n).repeat(12)}`
      fs.mkdirSync(path.join(TRASH, key), { recursive: true })
      fs.writeFileSync(path.join(TRASH, key, 'entry.json'), JSON.stringify({ v: 1, id: key, kind: 'meeting', title, at: new Date().toISOString(), until: new Date(Date.now() + 30 * 864e5).toISOString(), state, data: { id, saved: [], ...data } }))
      return key
    }
    // Deleting, stopped before the move: it wasn't deleted.
    await kit.crash(() => { entry(1, C, 'Demo', 'going', { saved: [saved] }) })
    ok(fs.existsSync(path.join(dirOf(C), 'meeting.json')) && !entries().length && (await listed()).some((x) => x.id === C), 'stopped before it moved: it is still a meeting, and not in Recently Deleted', entries())
    // Stopped just after the move, with nothing else done.
    let k
    await kit.crash(() => { k = entry(2, C, 'Demo', 'going', { saved: [saved] }); fs.renameSync(dirOf(C), path.join(TRASH, k, 'meeting')) })
    ok(await settled(k) && /bridge_deleted/.test(fs.readFileSync(saved, 'utf8')) && (await bin()).some((x) => x.id === k), 'stopped just after: the next start does the rest (its note marked)', entries())
    await app('/trash/restore', { ids: [k] })
    ok(fs.readFileSync(saved, 'utf8') === noteWas, 'and restored, its note is as it was')
    // One of two in a combined meeting, stopped just after the move: the combined one is kept with it.
    await kit.crash(() => { k = entry(3, A, 'Sprint two', 'going', { whole: { id: W, parts: metaOf(W).parts, stale: null, summary: null } }); fs.renameSync(dirOf(A), path.join(TRASH, k, 'meeting')) })
    await settled(k)
    ok(!fs.existsSync(dirOf(W)) && !metaOf(B).partOf && (await bin()).find((x) => x.id === k)?.with?.length === 1, 'one of a combined two, stopped just after: the next start separates it, and keeps it', await bin())
    // Restoring it, stopped before the move, and after it.
    await kit.crash(() => { fs.writeFileSync(path.join(TRASH, k, 'entry.json'), JSON.stringify({ ...entryOf(k), state: 'back' })) })
    ok(await until(() => fs.existsSync(dirOf(W)) && metaOf(A).partOf === W && metaOf(B).partOf === W, 8000, 100), 'stopped before it moved back: the next start restores it, and the combined meeting', entries())
    // (The meetings are back in place a moment before the restore is done and its entry goes.)
    ok(await until(() => !entries().length, 8000, 100), 'and nothing of it is left there', entries())
    k = (await app(`/meetings/${A}`, null, 'DELETE')).kept
    await settled(k)
    await kit.crash(() => { fs.writeFileSync(path.join(TRASH, k, 'entry.json'), JSON.stringify({ ...entryOf(k), state: 'back' })); fs.renameSync(path.join(TRASH, k, 'meeting'), dirOf(A)) })
    ok(await until(() => fs.existsSync(dirOf(W)) && metaOf(A).partOf === W && metaOf(B).partOf === W && !entries().length, 8000, 100), 'stopped just after it moved back: the next start does the rest', entries())
    // Deleted for good, stopped halfway.
    k = (await app(`/meetings/${C}`, null, 'DELETE')).kept
    await settled(k)
    await kit.crash(() => { fs.renameSync(path.join(TRASH, k), path.join(TRASH, `${k}.gone`)) })
    ok(await until(() => !entries().length, 5000, 100), 'deleted for good, stopped halfway: the next start clears it', entries())
    const now = filesIn(MEET); const then = filesIn(whole)
    const lost = Object.keys(then).filter((f) => !f.startsWith(`${C}${path.sep}`) && !(f in now))
    ok(!lost.length, 'after all of that nothing of the meetings kept is missing', lost)
    fs.rmSync(whole, { recursive: true, force: true })
    fs.rmSync(saved, { force: true })
  })

  // ---------- For good: nothing of it stays ----------
  await part('For good', async () => {
    const walk = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.isFile() ? [path.join(d, e.name)] : [])) } catch { return [] } }
    const holds = (at, re) => walk(at).filter((f) => { try { return re.test(fs.readFileSync(f, 'utf8')) } catch { return false } }).map((f) => path.relative(kit.data, f))
    const MANY = path.join(kit.data, 'meeting-smart'), CACHE = path.join(kit.data, 'cache')
    const goneIn = () => JSON.parse(fs.readFileSync(path.join(MEET, 'gone.json'), 'utf8'))
    const mine = /quuxify|Zorblatt/i
    const [A, B] = [await withThings('Zorblatt layoffs', 'We let the quuxify team go in March.'), await meeting('Another one', 'The wumpus clause.')]
    fs.writeFileSync(path.join(dirOf(A), 'summary.md'), '## Summary\n- **quuxify** team goes.\n\n### Quuxify plan\n')
    await api(`/meetings/${A}/notes`, { text: 'quuxify margin\n\n![cover](captures/c1.png)\n\nthe quuxify severance' }, 'PUT')
    fs.mkdirSync(MANY, { recursive: true })
    fs.writeFileSync(path.join(MANY, 'both.json'), JSON.stringify({ ids: [A, B], markdown: 'The quuxify team and the wumpus clause' }))
    // Deleted before it: the other one (the summary of both waits with that), and all that was in it.
    const kb = (await app(`/meetings/${B}`, null, 'DELETE')).kept
    await settled(kb)
    const out = [await app(`/meetings/${A}/captures/c1`, null, 'DELETE'), await app(`/meetings/${A}/links/l1`, null, 'DELETE'), await app(`/meetings/${A}/videos/1`, null, 'DELETE')].map((x) => x.kept)
    await api('/meetings/insights?days=all')
    ok(holds(CACHE, mine).length === 1 && holds(TRASH, mine).length >= 3 && fs.existsSync(path.join(TRASH, kb, 'many', 'both.json')), 'before: its words are in what Insights read, and wait with what was taken out of it', [holds(CACHE, mine), holds(TRASH, mine)])
    let ka = (await app(`/meetings/${A}`, null, 'DELETE')).kept
    await settled(ka)
    ok(await until(() => !holds(CACHE, mine).length, 3000, 50), 'deleted: its words leave what Insights read then, not at the next look', holds(CACHE, mine))
    ok(goneIn()[A]?.title === 'Zorblatt layoffs', 'Bridge AI Sync is told, by name while it can come back', goneIn()[A])
    await app('/trash/restore', { ids: [ka] })
    await api('/meetings/insights?days=all')
    ok(holds(CACHE, mine).length === 1, 'restored: Insights reads it again', holds(CACHE, mine))
    ka = (await app(`/meetings/${A}`, null, 'DELETE')).kept
    await settled(ka)
    const r = await app('/trash/delete', { ids: [ka, out[0]] })
    await sleep(300)
    ok(!holds(TRASH, mine).length && !entries().some((x) => x === ka || out.includes(x)), 'deleted for good: the picture, the file and the video taken out of it before go with it, and your notes in them', [holds(TRASH, mine), entries()])
    ok(!holds(MANY, mine).length && !holds(TRASH, /both|"ids"/).length && entries().includes(kb), 'and the summary across meetings that names it, while the other meeting still waits', entries())
    ok(r.failed.length === 0, 'with nothing said to have failed', r.failed)
    ok(goneIn()[A] && !goneIn()[A].title && goneIn()[B]?.title === 'Another one', 'its name leaves what Bridge AI Sync is told: only that it went', goneIn())
    ok(!holds(kit.data, mine).length, 'nowhere in the data folder is a word of it left', holds(kit.data, mine))
    await app('/trash/restore', { ids: [kb] })
    ok(fs.existsSync(dirOf(B)), 'the other one still comes back')
  })

  // ---------- Not through Files ----------
  await part('Not through Files', async () => {
    const id = await meeting('Private one', 'The gryphon clause.')
    const k = (await app(`/meetings/${id}`, null, 'DELETE')).kept
    await settled(k)
    // A program with the key makes itself a browser tab.
    const hop = await rawFetch((await api('/browser-link', {})).url, { redirect: 'manual' })
    const cookie = String(hop.headers.get('set-cookie') || '').split(';')[0]
    const tab = async (p, body, method = body ? 'POST' : 'GET') => { const r = await rawFetch(`${kit.url}/api${p}`, { method, headers: { cookie, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, text: (await r.text()).slice(0, 5000) } }
    const work = path.join(kit.home, 'Work'), link = path.join(kit.home, 'Shortcut'), later = path.join(kit.home, 'Later')
    for (const d of [work, later]) fs.mkdirSync(d, { recursive: true })
    fs.writeFileSync(path.join(work, 'Plan.md'), 'A plan')
    fs.symlinkSync(kit.data, link, 'junction')
    const other = kit.data.replace(/[^/\\]+$/, (x) => x.toUpperCase())
    const spelled = [kit.data, MEET, TRASH, path.join(link, 'meetings'), `${work}/../../${path.relative(path.dirname(kit.home), MEET).split(path.sep).join('/')}`,
      ...(other !== kit.data && fs.existsSync(other) ? [other, path.join(other, 'Meetings')] : []),
      ...(process.platform === 'darwin' ? [path.join('/System/Volumes/Data', fs.realpathSync(MEET))] : [])]
    const said = []
    for (const p of spelled) said.push([p, await tab('/places', { path: p })])
    ok(said.every(([, x]) => x.status >= 400 && /Bridge AI's own folder/.test(x.text)), `a Place can't be Bridge AI's own folder or in it, however it's spelled (${spelled.length} ways)`, said.filter(([, x]) => !(x.status >= 400 && /own folder/.test(x.text))))
    const [p1, p2] = [await tab('/places', { path: work }), await tab('/places', { path: later })].map((x) => JSON.parse(x.text).place?.id)
    const at = (x) => `/agents/${encodeURIComponent(`place:${x}`)}`
    ok(/A plan/.test((await tab(`${at(p1)}/file?path=Plan.md`)).text), 'any other folder still can')
    fs.rmdirSync(later); fs.symlinkSync(MEET, later, 'junction')
    const swapped = await tab(`${at(p2)}/file?path=${encodeURIComponent(`.trash/${k}/meeting/transcript.jsonl`)}`)
    ok(swapped.status >= 400 && !/gryphon/.test(swapped.text), 'nor one made a link to it since', swapped)
    // One somebody has already.
    const file = path.join(kit.data, 'places.json')
    fs.writeFileSync(file, JSON.stringify({ places: [...JSON.parse(fs.readFileSync(file, 'utf8')).places, { id: 'feedbeef', path: MEET, name: 'meetings', addedAt: new Date().toISOString() }] }))
    await kit.restart()
    const had = [await tab(`${at('feedbeef')}/files`), await tab(`${at('feedbeef')}/file?path=${encodeURIComponent(`.trash/${k}/meeting/transcript.jsonl`)}`), await tab(`${at('feedbeef')}/fileop`, { op: 'rename', path: `.trash/${k}`, name: 'gone-from-the-list' })]
    ok(had.every((x) => x.status >= 400 && /Bridge AI's own folder/.test(x.text) && !/gryphon/.test(x.text)), 'one there already stops working, and says why', had)
    ok(/feedbeef/.test((await tab('/places')).text) && (await tab('/places/feedbeef', null, 'DELETE')).status === 200 && !/feedbeef/.test((await tab('/places')).text), 'and can be taken out of Files')
    ok((await bin()).some((x) => x.id === k), 'what was deleted is still there to restore')
    // Linked to a meeting by its path, which a page can then download.
    const C = await meeting('Still here')
    const l = await tab(`/meetings/${C}/links`, { path: path.join(TRASH, k, 'meeting', 'transcript.jsonl') })
    ok(l.status >= 400 && /Recently Deleted/.test(l.text) && !metaOf(C).links?.length, 'nor linked to another meeting, to be read from there', l)
    // Files itself, with an agent working in Bridge AI's folder.
    const js = `import * as f from ${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'files.js')).href)}
      const [data, k, sys] = process.argv.slice(1); const out = {}
      const t = async (n, fn) => { try { out[n] = { ok: await fn() } } catch (e) { out[n] = { code: e.code || null, why: e.message } } }
      await t('list', () => f.listDir(data, 'meetings/.trash', { showHidden: true }))
      await t('read', () => f.readFile(data + '/meetings', '.trash/' + k + '/meeting/transcript.jsonl'))
      await t('in', () => f.readFile(data + '/meetings/.trash', k + '/meeting/transcript.jsonl'))
      await t('rename', () => f.rename(data, 'meetings/.trash', 'x'))
      await t('above', () => f.rename(data, 'meetings', 'x'))
      await t('copy', () => f.duplicate(data, 'meetings'))
      await t('send', () => f.copyList(data, 'meetings'))
      if (sys) await t('sys', () => f.readFile('/', sys + '/config.json'))
      await t('own', () => f.listDir(data, 'meetings').then((x) => x.entries.length > 0))
      console.log(JSON.stringify(out)); process.exit(0)`
    const run = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', js, kit.data, k, process.platform === 'darwin' ? path.join('System/Volumes/Data', fs.realpathSync(kit.data)) : ''], { encoding: 'utf8', env: { ...process.env, HOME: kit.home, BRIDGE_HOME: kit.data, NODE_OPTIONS: '' } }).trim().split('\n').pop())
    const { own, ...no } = run
    ok(own?.ok === true && Object.values(no).every((x) => x.code === 'keptOut'), 'nor by Files, whatever folder it opens: read, renamed or copied', run)
    ok(fs.existsSync(path.join(TRASH, k, 'meeting', 'transcript.jsonl')) && !fs.existsSync(path.join(kit.data, 'meetings copy')), 'all of it where it was')
    fs.unlinkSync(later); fs.unlinkSync(link)
    await app('/trash/delete', { all: true })
  })

  // ---------- 30 days ----------
  await part('30 days', async () => {
    // (The app's own window, by a header that has no time in it: the server's clock is weeks ahead.)
    const app = asPerson({ url: kit.url, cookie: kitCookie(kit.port), windowSecret: kit.windowSecret }, { testHeader: true })
    const bin = async () => (await app('/trash')).items
    try {
    const [A, B] = [await meeting('Old one', 'Long ago.'), await meeting('Newer one', 'Not so long ago.')]
    const k1 = (await app(`/meetings/${A}`, null, 'DELETE')).kept
    await settled(k1)
    const nameIn = (id) => JSON.parse(fs.readFileSync(path.join(MEET, 'gone.json'), 'utf8'))[id]?.title
    ok(nameIn(A) === 'Old one', 'its name is with Bridge AI Sync\'s list while it waits', nameIn(A))
    fs.writeFileSync(clock, String(20 * 864e5)); await sleep(200)
    const k2 = (await app(`/meetings/${B}`, null, 'DELETE')).kept
    await settled(k2)
    fs.writeFileSync(clock, String(29.9 * 864e5)); await sleep(200)
    await kit.restart()
    ok((await bin()).length === 2, 'a day short of 30, both are still there', await bin())
    fs.writeFileSync(clock, String(30.1 * 864e5)); await sleep(200)
    await kit.restart()
    ok(await until(() => !entries().includes(k1), 5000, 100) && (await bin()).map((x) => x.id).join() === k2, 'past 30 days the first is gone by itself, and the newer one stays', await bin())
    ok(await until(() => !nameIn(A), 3000, 60) && nameIn(B) === 'Newer one', 'and its name with it', [nameIn(A), nameIn(B)])
    await app('/trash/delete', { all: true })
    } finally { fs.writeFileSync(clock, '0'); await sleep(200); await kit.restart() }
  })
  // ---------- On the page ----------
  const KEY = 'ControlOrMeta'
  const note = (p) => p.locator('.undo-note')
  const saidNote = async (p, re, ms = 6000) => !!(await until(async () => re.test(await note(p).innerText().catch(() => '')), ms, 60))
  const noteIn = (p) => until(async () => (await note(p).evaluate((x) => Number(getComputedStyle(x).opacity)).catch(() => 0)) === 1, 3000, 40) // (it fades in)
  const rowOf = (p, title) => p.locator('.mt-home .mt-row', { hasText: title })
  const choose = async (p, title, item) => { await rowOf(p, title).locator('.mt-row-open').click({ button: 'right' }); await p.locator('.ctx-menu button', { hasText: item }).first().click() }
  const toMeetings = async (p, phone) => { if (phone) await tapPlace(p, 'meetings'); else await p.locator('.rail-nav-btn', { hasText: 'Meetings' }).click(); await p.locator('.mt-home .mt-row').first().waitFor({ timeout: 15000 }) }
  await app('/meetings/bulk', { ids: (await listed()).map((x) => x.id), action: 'delete' })
  await app('/trash/delete', { all: true })
  const [REVIEW, PLAN, SYNC] = [await withThings('Quarterly review with the whole platform team and their guests', 'Numbers.'), await meeting('Hiring plan', 'Two roles.'), await meeting('Weekly sync', 'Short.')]
  await part('On the page', async () => {
    const { ctx, p, errors } = await page(b, kit.url, { window: kit.windowSecret })
    await toMeetings(p)
    // The question before, and the note with Undo.
    await choose(p, 'Quarterly review', 'Delete meeting')
    const ask = p.locator('.mt-dialog')
    const words = await ask.innerText()
    ok(/It stays in Recently Deleted for 30 days, where you can restore it\./.test(words) && !/can't be undone/.test(words) && /Archive instead/.test(words), 'the question says it is kept 30 days, and still offers the archive', words)
    await shot(p, `${tag}undo-ask`)
    await ask.locator('.btn.danger').click()
    ok(await saidNote(p, /Deleted Quarterly review .*Undo/s), 'deleted: the note says so, with Undo', await note(p).innerText().catch(() => null))
    ok(await until(async () => !(await rowOf(p, 'Quarterly review').count()), 3000, 40), 'and it is out of the list')
    await noteIn(p); await shot(p, `${tag}undo-note`)
    await sleep(6000)
    ok(await note(p).count() === 1, 'it stays long enough to reach (6 seconds on, it is still there)')
    await note(p).locator('button').click()
    ok(await saidNote(p, /is back\./) && await rowOf(p, 'Quarterly review').waitFor({ timeout: 6000 }).then(() => true, () => false) && fs.existsSync(dirOf(REVIEW)), 'Undo: it is back in the list, and the note says so')

    // ⌘Z, step by step, across kinds.
    await choose(p, 'Hiring plan', 'Archive')
    await saidNote(p, /Archived Hiring plan/)
    await choose(p, 'Weekly sync', 'Move to a folder')
    await p.locator('.mt-folder-new input').fill('Team'); await p.locator('.mt-folder-new button').click()
    await saidNote(p, /In Team\./)
    await choose(p, 'Quarterly review', 'Delete meeting'); await ask.locator('.btn.danger').click()
    await saidNote(p, /Deleted Quarterly/)
    ok(metaOf(PLAN).archived && metaOf(SYNC).folder === 'Team' && !fs.existsSync(dirOf(REVIEW)), 'three things done: one archived, one in a folder, one deleted')
    await p.keyboard.press(`${KEY}+z`)
    ok(await saidNote(p, /Quarterly review .* is back\./) && fs.existsSync(dirOf(REVIEW)) && metaOf(SYNC).folder === 'Team', '⌘Z: the last one, the meeting deleted, is back')
    await p.keyboard.press(`${KEY}+z`)
    ok(await saidNote(p, /Weekly sync is back where it was/) && !metaOf(SYNC).folder && metaOf(PLAN).archived, 'again: out of its folder')
    await p.keyboard.press(`${KEY}+z`)
    ok(await saidNote(p, /Hiring plan is back in the list/) && !metaOf(PLAN).archived, 'and again: out of the archive')
    await p.keyboard.press(`${KEY}+Shift+z`)
    ok(await saidNote(p, /Archived Hiring plan/) && metaOf(PLAN).archived, '⇧⌘Z does it again')
    // Someone typing keeps their own.
    await p.locator('.mt-search').fill('plan')
    await p.locator('.mt-search').press(`${KEY}+z`)
    await sleep(700)
    ok(metaOf(PLAN).archived === true, 'typing in the search box, ⌘Z is the box\'s: nothing of the meetings changes')
    await p.locator('.mt-search').fill('')
    await p.evaluate(() => { const x = document.createElement('div'); x.className = 'xterm'; x.tabIndex = 0; x.id = 'a-terminal'; x.style.cssText = 'position:fixed;left:0;top:0;width:40px;height:40px;z-index:999'; document.body.append(x) })
    await p.locator('#a-terminal').click(); await p.keyboard.press(`${KEY}+z`); await p.evaluate(() => document.activeElement.blur()); await p.keyboard.press(`${KEY}+z`)
    await sleep(700)
    ok(metaOf(PLAN).archived === true, 'in a terminal, or just pressed in one, it is the terminal\'s')
    await p.evaluate(() => document.getElementById('a-terminal').remove())
    // Edit › Undo in the desktop app's menu.
    ok(await p.evaluate(() => window.bridgeMenuUndo('undo')) === true && await until(() => !metaOf(PLAN).archived, 5000, 60), 'Edit › Undo, picked in the menu, takes back the same')
    await p.locator('.mt-search').focus()
    ok(await p.evaluate(() => window.bridgeMenuUndo('undo')) === false, 'and leaves it to the text while a field has the cursor')
    await p.evaluate(() => document.activeElement.blur())

    // Ten steps, and no more.
    for (let i = 0; i < 11; i++) { await choose(p, 'Weekly sync', 'Move to'); await p.locator('.mt-folder-new input').fill(`F${i}`); await p.locator('.mt-folder-new button').click(); await until(() => metaOf(SYNC).folder === `F${i}`, 4000, 40); await p.locator('.mt-dialog').waitFor({ state: 'detached' }) }
    const seen = []
    for (let i = 0; i < 12; i++) { const f = metaOf(SYNC).folder; await p.keyboard.press(`${KEY}+z`); await until(() => metaOf(SYNC).folder !== f, 1500, 40); seen.push(metaOf(SYNC).folder) }
    ok(seen.slice(0, 10).join() === 'F9,F8,F7,F6,F5,F4,F3,F2,F1,F0' && seen.slice(10).every((x) => x === 'F0'), 'ten steps back, one at a time, and it stops there', seen)
    await api(`/meetings/${SYNC}`, { folder: null }, 'PATCH')

    // Combined, and one taken out.
    await p.locator('.mt-select').click()
    for (const x of ['Hiring plan', 'Weekly sync']) await rowOf(p, x).locator('.mt-row-open').click({ modifiers: [KEY] })
    await p.locator('.mt-bulk-more').click(); await p.locator('.ctx-menu button', { hasText: /^Combine$/ }).first().click()
    ok(await saidNote(p, /Combined 2 meetings into/), 'combined: said, with Undo', await note(p).innerText().catch(() => null))
    const W = (await listed()).find((x) => x.parts)?.id
    await p.keyboard.press(`${KEY}+z`)
    ok(!!W && await until(() => !fs.existsSync(dirOf(W)), 6000, 60) && !metaOf(PLAN).partOf, '⌘Z separates it again')
    ok(await until(async () => (await saidNote(p, /Separated/)), 3000), 'and says so')
    await p.keyboard.press(`${KEY}+Shift+z`)
    ok(await until(() => fs.existsSync(dirOf(W)) && metaOf(PLAN).partOf === W && metaOf(SYNC).partOf === W, 6000, 60), '⇧⌘Z combines them again: the same one')
    await p.keyboard.press(`${KEY}+z`)
    await until(() => !fs.existsSync(dirOf(W)), 6000, 60)
    await app('/trash/delete', { all: true })

    // A picture and a video, on the meeting's page.
    await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id } })), REVIEW)
    await p.locator('.mt-page').waitFor({ timeout: 10000 })
    const asked = []
    p.on('dialog', (d) => { asked.push(d.message()); d.dismiss().catch(() => {}) })
    const pic = p.locator('.mt-pic button[aria-label="Remove this picture"]')
    await pic.first().click({ timeout: 10000 }) // (in the transcript, beside your notes)
    ok(await saidNote(p, /Picture removed\..*Undo/s) && !asked.length && !metaOf(REVIEW).captures.length, 'a picture removed: no question, the note with Undo', { asked, note: await note(p).innerText().catch(() => null) })
    await noteIn(p); await shot(p, `${tag}undo-picture`)
    await note(p).locator('button').click().catch(() => {})
    ok(await until(() => metaOf(REVIEW).captures.length === 1, 5000, 60), 'Undo puts it back')
    ok(errors.length === 0, 'no errors on the page', errors)
    await ctx.close()
  })

  // ---------- Recently Deleted, and the way to it ----------
  await part('Recently Deleted, and the way to it', async () => {
    const gone = []
    for (const [t, x] of [['Interview with a candidate', 'Hello.'], ['Vendor call', 'Prices.'], ['A meeting with a very long name that goes on about the roadmap, the budget and who does what next', 'Long.']]) gone.push(await meeting(t, x))
    for (const id of gone) await app(`/meetings/${id}`, null, 'DELETE')
    const v = (await app(`/meetings/${REVIEW}/videos/1`, null, 'DELETE')).kept
    const { ctx, p, errors } = await page(b, kit.url, { window: kit.windowSecret })
    await toMeetings(p)
    const tab = p.locator('.mt-places [data-deleted]')
    ok(await tab.innerText().then((x) => /Recently Deleted · 4/.test(x), () => false), 'at the end of the Meetings list, how many', await tab.innerText().catch(() => null))
    await tab.click()
    await p.locator('.rd-row').first().waitFor({ timeout: 8000 })
    const text = await p.locator('.rd').innerText()
    ok(await p.locator('.rd-row').count() === 4 && /Vendor call/.test(text) && /Video of Quarterly review/.test(text) && /Deleted just now, kept 30 more days/.test(text) && /\d+ KB/.test(text) && !/Ask about your meetings/.test(await p.locator('.mt-home').innerText()), 'each with its name, when, its size and how long it is kept', text)
    await shot(p, `${tag}undo-list`)
    await p.locator('.rd-row', { hasText: 'Vendor call' }).locator('.btn').click()
    ok(await saidNote(p, /Vendor call is back/) && fs.existsSync(dirOf(gone[1])), 'Restore', await note(p).innerText().catch(() => null))
    // Delete Now, twice: Delete for Good is where it was, and nothing goes until it's pressed.
    const now = p.locator('.rd-row', { hasText: 'Interview' }).locator('.rd-now')
    const reads = async (re, ms = 2000) => !!(await until(async () => re.test(await now.innerText()), ms, 40))
    const at0 = await now.boundingBox(), kept0 = (await bin()).length
    await now.click()
    ok(await reads(/^Delete for Good$/) && JSON.stringify(await now.boundingBox()) === JSON.stringify(at0) && /for good/.test(await now.getAttribute('aria-label')), 'Delete Now, pressed once: Delete for Good in the same place, the same size', [at0, await now.boundingBox(), await now.innerText()])
    ok(await p.locator('.rd-row', { hasText: 'Interview' }).getByText('Notes you saved to your notes folder stay.').isVisible().catch(() => false), 'and that notes saved to your notes folder stay')
    await shot(p, `${tag}undo-sure`)
    await p.locator('.rd-head p').click()
    ok(await reads(/^Delete Now$/), 'a press elsewhere puts it back')
    await now.click(); await reads(/for Good/); await p.keyboard.press('Escape')
    ok(await reads(/^Delete Now$/), 'Esc too')
    await now.click()
    ok(await reads(/for Good/) && await reads(/^Delete Now$/, 8000), 'and waiting a few seconds')
    await now.dblclick()
    await sleep(500)
    ok(await reads(/for Good/) && (await bin()).length === kept0, 'a double click is one press: nothing is deleted')
    ok((await bin()).some((x) => x.title === 'Interview with a candidate'), 'after all of that it is still there')
    await now.click()
    ok(await saidNote(p, /deleted for good/) && (await bin()).length === 2 && !fs.existsSync(dirOf(gone[0])), 'Delete Now')
    // Settings, and found in ⌘K by what someone would look for.
    for (const w of ['deleted', 'trash', 'undo', 'restore', 'recover']) {
      await p.keyboard.press(`${KEY}+k`)
      await p.locator('.palette input').fill(w)
      ok(await p.locator('.pal-item[data-id="s:deleted"]').waitFor({ timeout: 5000 }).then(() => true, () => false), `⌘K finds it by "${w}"`)
      if (w !== 'recover') { await p.keyboard.press('Escape'); await p.locator('.palette').waitFor({ state: 'detached', timeout: 4000 }).catch(() => {}) }
    }
    await p.locator('.pal-item[data-id="s:deleted"]').click()
    const inSet = p.locator('.modal.settings .rd')
    await inSet.locator('.rd-row').first().waitFor({ timeout: 8000 })
    ok(await inSet.locator('.rd-row').count() === 2, 'in Settings, all of it')
    await shot(p, `${tag}undo-settings`)
    await inSet.locator('.rd-all').click()
    ok(/Delete all 2 for good\?/.test(await p.locator('.mt-dialog').innerText()) && /can't be undone/.test(await p.locator('.mt-dialog').innerText()), 'Delete All Now asks once')
    ok(/Notes you saved to your notes folder stay\./.test(await p.locator('.mt-dialog').innerText()), 'and says the same of saved notes')
    await shot(p, `${tag}undo-all`)
    await p.locator('.mt-dialog .btn.danger').click()
    ok(await until(() => !entries().length, 6000, 60) && await inSet.locator('.rd-none').waitFor({ timeout: 5000 }).then(() => true, () => false), 'then it is empty')
    ok(errors.length === 0, 'no errors on the page', errors)
    await ctx.close()
    ok(!!v, 'the video was kept')
  })

  // ---------- Dark, and a phone ----------
  await part('Dark, and a phone', async () => {
    for (const id of [PLAN, SYNC]) await app(`/meetings/${id}`, null, 'DELETE')
    const d = await page(b, kit.url, { window: kit.windowSecret, mode: 'dark' })
    await toMeetings(d.p)
    await d.p.locator('.mt-places [data-deleted]').click(); await d.p.locator('.rd-row').first().waitFor({ timeout: 8000 })
    await shot(d.p, `${tag}undo-list-dark`)
    await d.p.locator('.rd-row', { hasText: 'Hiring plan' }).locator('.btn').click()
    await saidNote(d.p, /is back/)
    await d.p.locator('.mt-places button', { hasText: 'All' }).first().click()
    await choose(d.p, 'Hiring plan', 'Delete meeting')
    await shot(d.p, `${tag}undo-ask-dark`)
    await d.p.locator('.mt-dialog .btn.danger').click()
    await saidNote(d.p, /Deleted Hiring plan/)
    await noteIn(d.p); await shot(d.p, `${tag}undo-note-dark`)
    await d.ctx.close()
    for (const [mode, width] of [['light', 390], ['dark', 390], ['light', 320]]) {
      const x = await page(b, kit.url, { window: kit.windowSecret, phone: true, mode })
      const at = `undo-phone${width === 390 ? '' : width}${mode === 'dark' ? '-dark' : ''}`
      if (width !== 390) await x.p.setViewportSize({ width, height: 700 })
      await toMeetings(x.p, true)
      await x.p.locator('.mt-places [data-deleted]').click(); await x.p.locator('.rd-row').first().waitFor({ timeout: 8000 })
      const f = await phoneFaults(x.p, '.rd')
      ok(!f.wider && !f.small && !f.past && !f.covered && !(await spills(x.p, '.rd')).length, `phone ${width} ${mode}: Recently Deleted fits, and its buttons are big enough`, [f, await spills(x.p, '.rd')])
      await shot(x.p, `${tag}${at}-list`)
      const one = x.p.locator('.rd-row').last().locator('.rd-now')
      const was = await one.boundingBox(), n = (await bin()).length
      await one.tap()
      ok(await until(async () => /^Delete for Good$/.test(await one.innerText()), 2000, 40) && JSON.stringify(await one.boundingBox()) === JSON.stringify(was) && was.height >= 40, `phone ${width} ${mode}: Delete Now tapped once is Delete for Good in the same place`, [was, await one.boundingBox()])
      const g = await phoneFaults(x.p, '.rd')
      ok(!g.wider && !g.small && !g.past && !g.covered && !(await spills(x.p, '.rd')).length, `phone ${width} ${mode}: and it still fits`, [g, await spills(x.p, '.rd')])
      await shot(x.p, `${tag}${at}-sure`)
      await x.p.locator('.rd-head p').tap()
      ok(await until(async () => /^Delete Now$/.test(await one.innerText()), 2000, 40) && (await bin()).length === n, `phone ${width} ${mode}: a tap elsewhere puts it back, nothing deleted`)
      if (width === 320) {
        await one.tap(); await sleep(700); await one.tap()
        ok(await until(async () => (await bin()).length === n - 1, 6000, 60), 'phone 320: tapped twice, it is deleted for good')
      }
      await x.p.locator('.mt-places button', { hasText: 'All' }).first().click()
      await x.p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id } })), REVIEW)
      await x.p.locator('.mt-page').waitFor({ timeout: 10000 })
      await x.p.locator('.pane-head button[aria-label="More actions"]').click()
      await x.p.locator('.menu button', { hasText: 'Delete meeting' }).first().click()
      await x.p.locator('.mt-confirm').waitFor({ timeout: 5000 })
      ok(!(await phoneFaults(x.p, '.mt-dialog')).wider && !(await spills(x.p, '.mt-dialog')).length, `phone ${width} ${mode}: the question fits`, [await phoneFaults(x.p, '.mt-dialog'), await spills(x.p, '.mt-dialog')])
      await shot(x.p, `${tag}${at}-ask`)
      await x.p.locator('.mt-dialog .btn.danger').click()
      ok(await saidNote(x.p, /Deleted Quarterly/), `phone ${width} ${mode}: deleted, with the note`)
      const box = await note(x.p).locator('button').boundingBox()
      const nb = await note(x.p).boundingBox()
      ok(box.width >= 44 && box.height >= 40 && nb.x >= 0 && nb.x + nb.width <= width, `phone ${width} ${mode}: Undo is big enough to tap, and the note is on the screen`, [box, nb])
      await noteIn(x.p); await shot(x.p, `${tag}${at}-note`)
      await note(x.p).locator('button').tap()
      ok(await until(() => fs.existsSync(dirOf(REVIEW)), 6000, 60) && await saidNote(x.p, /is back\./), `phone ${width} ${mode}: Undo brings it back`)
      ok(!x.errors.length, 'no errors on the page', x.errors)
      await x.ctx.close()
    }
  })

  // ---------- Where it isn't kept, or isn't yours to see ----------
  await part('Where it isn\'t kept, or isn\'t yours to see', async () => {
    // A browser tab: no way in, said; a picture taken out there is still undone there.
    const { ctx, p } = await page(b, kit.url)
    await toMeetings(p)
    ok(!(await p.locator('.mt-places [data-deleted]').count()), 'a browser tab shows no Recently Deleted in Meetings')
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'deleted' } })))
    ok(await p.locator('.modal.settings .rd').innerText({ timeout: 8000 }).then((x) => /Only you can see what was deleted/.test(x) && !/Weekly sync|Hiring plan/.test(x), () => false), 'and in Settings it says where it is seen')
    await ctx.close()
    // Another computer with a Bridge AI from before this: it says it's for good, before it is.
    // (No service worker: in WebKit, what a page asks once it has one isn't answered here.)
    const o = await page(b, kit.url, { window: kit.windowSecret, before: async (c) => { await noServiceWorker(c); await c.route(/\/api\/meetings(\?|$)/, async (r) => { try { const a = await r.fetch(); const j = await a.json(); delete j.keepDays; delete j.deleted; await r.fulfill({ response: a, json: j }) } catch { /* the page closed meanwhile */ } }) } })
    await toMeetings(o.p)
    await choose(o.p, 'Quarterly review', 'Delete meeting')
    const w = await o.p.locator('.mt-dialog').innerText()
    ok(/This can't be undone\./.test(w) && !/Recently Deleted/.test(w), 'a computer with no Recently Deleted yet: the question says it can\'t be undone', w)
    await o.ctx.close()
  })
} catch (e) { ok(false, 'the suite ran to its end', e.stack) }
finally {
  await b.close()
  kit.stop()
  model.stop?.()
  fs.rmSync(clock, { force: true })
}
done()
