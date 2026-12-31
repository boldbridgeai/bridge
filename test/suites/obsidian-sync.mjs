// Your notes in Obsidian, with no browser, in folders standing in for vaults (made here in the kit's
// home, each with a .obsidian folder; never yours): shared/notesync.js, Save (server/meetings.js),
// dictations as notes (server/dictnotes.js), Bridge AI Sync's key and routes (server/obsidian.js,
// apiauth.js) and the plugin's own sync (obsidian-plugin/src/engine.js and client.js).
//   Settling a note: Bridge AI's part between the markers replaced and yours outside it kept, a tick
//   (and a Tasks plugin date) carried over, your properties and tags kept, a note you changed held
//   and marked waiting, taking Bridge AI's version keeping yours as a copy.
//   The export: front matter with the date, attendees, people and projects as [[links]] and tags,
//   links between the two notes from the vault's root, pictures beside it; saved again it's the same
//   (no duplicate, the same time); an action item ticked in Bridge AI ticked in the note; your text
//   outside the markers and your ticks kept as the meeting changes; a note you changed held (said on
//   the meeting and in Settings), and Save writing Bridge AI's version with yours kept beside it; a
//   renamed meeting whose note you changed keeping that note rather than a second copy; a deleted
//   meeting's notes kept and marked; a folder that can't be written saying why.
//   One name (BR-496), in a second kit: meetings of one name on one day, saved together or one after the
//   other, each in a file of its own ("… 2") and in the same one again; two an earlier version saved over
//   each other apart again as Bridge AI starts; a file of yours with the name left as it is; one renamed,
//   renamed back, or renamed only in its capitals; without front matter; one deleted; and the same for
//   subtitles, Word files, Smart Summaries, and Smart Summaries of several.
//   Dictations: a note a day when turned on, updated as one is added, marked when its day's are gone.
//   Bridge AI Sync: off until turned on (no key file); on, a key file readable by you only with this
//   server's address; that key reads only the sync routes; the plugin writes the meetings, their
//   pictures and dictations into its vault, a second sync writes nothing, a note you moved is
//   updated where it is with your text kept, a note you changed is held until you take Bridge AI's
//   version (yours kept), a deleted meeting's note is marked; pointed at the vault Save writes in it
//   takes those notes over (no second copy) and Bridge AI's own saving steps aside; and each way it
//   can fail (Bridge AI Sync off, a key turned off, Bridge AI not running, an address elsewhere, a
//   meeting that can't be fetched) says why, in the plugin and in Bridge AI's Settings.
//   While Obsidian is closed (BR-309), both ways round, in vaults of their own. Bridge AI first: the
//   plugin quiet, Bridge AI writes the meetings into its folder at the plugin's paths (Settings says
//   so); a note you changed there is held, not written over; one you moved is updated where you put
//   it, none written where it was; the plugin, opening, takes them as its own (adopt) and writes no
//   second copy; its status clears the list. The plugin first: it syncs and goes quiet; Bridge AI
//   writes nothing it has already; a meeting changed is updated in place; the plugin then takes it
//   over with nothing written twice.
//   Folders and names picked in the plugin (BR-492), in a vault that changes the links to a note it
//   moves, as Obsidian does: meeting notes and transcripts each in a folder, subfolders and a name of
//   their own, linked; two meetings that would share a name both kept, and a file of yours there
//   untouched; other folders picked, the notes here stay and a new one goes in the new place; Move
//   notes moves the rest and leaves the one you moved, none taken for a note you changed (one you did
//   change still is), the folders left empty gone; meeting notes only, with no link to a transcript;
//   what an older Bridge AI wrote for a closed Obsidian put where Settings says; and this one writing
//   it there in the first place.
//   Memory in your vault (BR-304), in a vault of its own: a project's kept notes, its page (notes as
//   [[links]], open items as tasks, the notepad), People, Organizations and Decisions.base written;
//   nothing for a project with only a proposal; said once where the copy is; a second sync writes
//   nothing. An edit inside a note's fence comes back once as a proposal (by: vault, the note it
//   would change beside it), and Keep settles the note; one dropped leaves it waiting, and Take
//   Bridge AI's version keeps yours beside it; a ticked open item on the page, and a ticked action
//   item in a meeting's note, each become Mark done; a note dropped in Bridge AI is marked; the
//   switch off stops it. The plugin's key reaches only the three memory routes, never keeps, and
//   the 51st item of a sync is refused.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import http from 'node:http'
import JSZip from 'jszip'
import { startKit, checks, until, rawFetch, IS_WIN, windowHeader } from '../lib/harness.mjs'
import * as notesync from '../../shared/notesync.js'
import { sync, take, moveNotes, keyOf } from '../../obsidian-plugin/src/engine.js'
import { client as bridgeClient, access } from '../../obsidian-plugin/src/client.js'

const { ok, skip, done } = checks('obsidian-sync')

// The plugin as Obsidian's list and its own repository take it: one version in the manifest, the
// package and versions.json; the command line's two commands, only where Obsidian has them; and
// Settings sending you to the plugin's page, not to a list it isn't in yet.
{
  const plug = (f) => fs.readFileSync(new URL(`../../obsidian-plugin/${f}`, import.meta.url), 'utf8')
  const man = JSON.parse(plug('manifest.json')), pkg = JSON.parse(plug('package.json')), vers = JSON.parse(plug('versions.json'))
  ok(man.version === pkg.version && vers[man.version] === man.minAppVersion && man.id === 'bridge-ai-sync' && !/obsidian/i.test(man.id + man.name) && /\.$/.test(man.description), 'the plugin: one version in its manifest, package and versions.json, and a name and description Obsidian\'s list takes', man.version)
  const main = plug('src/main.js')
  ok(/if \(typeof this\.registerCliHandler === 'function'\)/.test(main) && /registerCliHandler\('bridge-ai-sync:sync'/.test(main) && /registerCliHandler\('bridge-ai-sync:status'/.test(main), 'the plugin: sync and status on Obsidian\'s command line, where Obsidian has one')
  const tab = ['ObsidianSync.jsx', 'obsidianplugin.js'].map((f) => fs.readFileSync(new URL(`../../src/components/settings/${f}`, import.meta.url), 'utf8')).join('\n')
  const readme = plug('README.md')
  ok(/Project memory/.test(readme) && /go back to Bridge AI, as proposals/.test(readme) && !/Nothing goes back/.test(readme), 'the plugin\'s page says what goes back to Bridge AI: changes to project memory, as proposals')
  ok(/github\.com\/boldbridgeai\/bridge-ai-sync#install/.test(tab) && !/browse for Bridge AI Sync/.test(tab) && /## Install/.test(plug('README.md')), 'Settings links to the plugin\'s page, which says how to install it, and doesn\'t send you browsing for it')
}
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const read = (f) => { try { return fs.readFileSync(f, 'utf8') } catch { return null } }
const pad = (n) => String(n).padStart(2, '0')
const localDay = (iso) => { const d = new Date(iso); return [String(d.getFullYear()), pad(d.getMonth() + 1), pad(d.getDate())] }
const prop = (text, key) => notesync.valueOf(notesync.split(text || '').front, key)
// Every note under a folder, with its properties.
const walk = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])) } catch { return [] } }
const notesIn = (dir) => walk(dir).filter((f) => f.endsWith('.md')).map((f) => ({ file: f, text: read(f) }))
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const itemKey = (s) => crypto.createHash('sha1').update(s.replace(/[*_`~]/g, '').replace(/\s+/g, ' ').trim().replace(/[.;,!]+$/, '').toLowerCase()).digest('hex').slice(0, 10)

// ---------- Settling a note (shared/notesync.js), on its own ----------
await part('settling', async () => {
  const next = (block) => ({ front: [['meeting_id', ' m1'], ['type', ' note'], ['title', ' "Sync"'], ['tags', ' ["meeting"]'], ['source', ' bridge-ai']], block })
  const first = notesync.settle(null, next('# Sync\n\n## Action items\n\n- [ ] Priya: send the deck\n- [ ] Dan: fix the login bug'), { marked: true })
  ok(first.state === 'new' && first.text.includes(`${notesync.START}\n# Sync`) && first.text.includes(`${notesync.END}\n`) && prop(first.text, 'bridge_rev') === first.rev, 'a new note in a vault: Bridge AI\'s part between the markers, its hash as bridge_rev', first.text)
  // You: a property and a tag of your own, text above and below, one item ticked (as Obsidian's Tasks plugin ticks it).
  let mine = first.text.replace('tags: ["meeting"]', 'tags: ["meeting", "q4"]\nstatus: draft').replace(notesync.START, `My intro.\n\n${notesync.START}`)
    .replace('- [ ] Dan: fix the login bug', '- [x] Dan: fix the login bug ✅ 2026-12-01')
  mine += '\n## My thoughts\nCall Priya first.\n'
  const again = notesync.settle(mine, next('# Sync\n\nBring the numbers.\n\n## Action items\n\n- [ ] Priya: send the deck\n- [ ] Dan: fix the login bug'), { marked: true })
  ok(again.state === 'updated' && again.text.includes('Bring the numbers.') && again.text.includes('My intro.') && again.text.includes('Call Priya first.')
    && again.text.includes('- [x] Dan: fix the login bug ✅ 2026-12-01') && again.text.includes('- [ ] Priya: send the deck')
    && /tags: \["meeting", "q4"\]/.test(again.text) && prop(again.text, 'status') === 'draft', 'updated: Bridge AI\'s part replaced; your text above and below, your property and tag, and your tick (with its date) kept', again.text)
  const edited = again.text.replace('Bring the numbers.', 'Bring the numbers (I changed this).')
  const held = notesync.settle(edited, next('# Sync\n\nSomething new.'), { marked: true })
  ok(held.state === 'held' && held.text.includes('I changed this') && !held.text.includes('Something new.') && prop(held.text, 'bridge_update') === 'waiting', 'you changed Bridge AI\'s part: held as you made it, marked waiting', held.text)
  const forced = notesync.settle(held.text, next('# Sync\n\nSomething new.'), { marked: true, force: true })
  ok(forced.state === 'updated' && forced.copy === held.text && forced.text.includes('Something new.') && forced.text.includes('Call Priya first.') && !prop(forced.text, 'bridge_update'), 'Bridge AI\'s version taken anyway: yours handed back as the copy to keep, your text outside the markers still there', forced)
  ok(notesync.asKept(held.text, '2026-12-01').includes('bridge_kept: 2026-12-01') && keyOf({ source: 'bridge-ai', meeting_id: 'm1', type: 'note', bridge_kept: '2026-12-01' }) === null, 'the copy kept is marked bridge_kept, and never taken for the meeting\'s note')
  const plain = notesync.settle(null, { front: null, block: '# Sync' }, { marked: false })
  ok(plain.text === '# Sync\n' && notesync.settle(plain.text, { front: null, block: '# Sync 2' }, { was: plain.rev }).state === 'updated' && notesync.settle('# Mine\n', { front: null, block: '# Sync 2' }, { was: plain.rev }).state === 'held', 'outside a vault: no markers, the whole note compared with what was written')
})

// ---------- A kit with meetings, and a vault ----------
const A = '2026-11-30-aaa001', B = '2026-11-29-bbb002', C = '2026-11-28-ccc003'
let VAULT = null
let NOTES = null
const seed = ({ data, home }) => {
  VAULT = path.join(home, 'Documents', 'Vault')
  NOTES = path.join(VAULT, 'Meetings')
  fs.mkdirSync(path.join(VAULT, '.obsidian'), { recursive: true })
  const meeting = (id, title, at, { attendees = [], summary, said = [], notes = '', captures = [] } = {}) => {
    const d = path.join(data, 'meetings', id)
    fs.mkdirSync(path.join(d, 'captures'), { recursive: true })
    for (const c of captures) fs.writeFileSync(path.join(d, c.file), PNG)
    fs.writeFileSync(path.join(d, 'meeting.json'), JSON.stringify({ id, title, startedAt: at, endedAt: new Date(Date.parse(at) + 1800e3).toISOString(), status: 'done', seconds: 1800, kind: 'general', call: 'off', summarizedAt: at, event: attendees.length ? { title, start: at, end: null, attendees, agenda: null } : null, captures }))
    fs.writeFileSync(path.join(d, 'summary.md'), `${summary}\n`)
    fs.writeFileSync(path.join(d, 'transcript.jsonl'), said.map((l) => `${JSON.stringify({ engine: 'test', ...l })}\n`).join(''))
    if (notes) fs.writeFileSync(path.join(d, 'notes.md'), notes)
  }
  meeting(A, 'Weekly sync', '2026-11-30T12:00:00.000Z', {
    attendees: ['Priya Shah <priya@example.com>', 'Dan Ruiz', 'Tester'],
    summary: '## Summary\n\nWe planned the Atlas launch.\n\n## Decisions\n\n- Ship on Friday.\n\n## Action items\n\n- [ ] Priya: send the deck (Friday)\n- [ ] Dan: fix the login bug',
    said: [{ src: 'you', t0: 1, t1: 4, text: 'Let\'s plan the launch.' }, { src: 'them', t0: 5, t1: 9, text: 'Friday works for us.' }],
    captures: [{ id: 'c1', file: 'captures/c1.png', t: 30, kind: 'screen', note: 'The plan' }],
  })
  meeting(B, 'Hiring loop', '2026-11-29T12:00:00.000Z', { summary: '## Summary\n\nTwo candidates.', said: [{ src: 'you', t0: 1, t1: 3, text: 'Two to see today.' }] })
  meeting(C, 'Atlas kickoff', '2026-11-28T12:00:00.000Z', { summary: '## Summary\n\nKicked off.\n\n## Action items\n\n- [ ] Me: book the room', said: [{ src: 'you', t0: 1, t1: 3, text: 'Welcome, everyone.' }] })
  fs.writeFileSync(path.join(data, 'meetings', 'memory.json'), JSON.stringify({ terms: [{ id: 't1', term: 'Atlas', kind: 'project', heard: [], also: [], note: '', source: 'learned', seen: 1, meetings: [A], dictations: [], updatedAt: '2026-11-30T12:00:00.000Z' }] }))
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ keepAgents: false, home: { on: false }, name: 'Tester', setupDone: true, meetings: { folder: NOTES }, obsidianSync: { closedWrite: false } }))
  // (Bridge AI writing a closed Obsidian's vault, BR-309: off until its own part, which looks for a
  // quiet plugin after 2 seconds instead of 15 minutes.)
  return { BRIDGE_DICTATION_NOTES_MS: '300', BRIDGE_VAULT_QUIET_MS: '2000', BRIDGE_VAULT_WRITE_MS: '700' }
}
// (Meetings are deleted from the app's own window: server/index.js deletePerson.)
const kit = await startKit('obsidian-sync', { window: true, env: seed })
const api = kit.api
const settings = (p) => api('/settings', p, 'PATCH')
const [Y, M, D] = localDay('2026-11-30T12:00:00.000Z')
const noteA = path.join(NOTES, Y, M, D, 'Weekly sync-summary.md')
const trA = path.join(NOTES, Y, M, D, 'Weekly sync-transcript.md')
const sameMeeting = (dir, id) => notesIn(dir).filter((n) => prop(n.text, 'meeting_id') === id && !prop(n.text, 'bridge_kept'))

try {
  // ---------- The export (Save) ----------
  await part('export', async () => {
    const r = await api(`/meetings/${A}/save`, {})
    ok(r.file === noteA && r.files.length === 2 && r.files.includes(trA), 'saved: the summary note and the transcript note, in the vault, by date', r)
    const n = read(noteA)
    const rel = path.relative(VAULT, trA).split(path.sep).join('/').replace(/\.md$/, '')
    ok(prop(n, 'meeting_id') === A && prop(n, 'date') === `${Y}-${M}-${D}` && /attendees: \["Priya Shah <priya@example.com>", "Dan Ruiz", "Tester"\]/.test(n) && /tags: \["meeting"\]/.test(n) && prop(n, 'source') === 'bridge-ai' && !!prop(n, 'updated') && !!prop(n, 'bridge_rev'),
      'front matter: its id, date, attendees, tags, source, when it last changed and the hash of Bridge AI\'s part', n?.slice(0, 700))
    ok(/people: \["\[\[Priya Shah\]\]", "\[\[Dan Ruiz\]\]"\]/.test(n) && /projects: \["\[\[Atlas\]\]"\]/.test(n), 'people (not you) and the project Memory knows it for, as [[links]]', n?.slice(0, 700))
    ok(n.includes(`transcript: "[[${rel}]]"`) && n.includes(`Transcript: [[${rel}]]`) && read(trA).includes(`note: "[[${path.relative(VAULT, noteA).split(path.sep).join('/').replace(/\.md$/, '')}]]"`), 'the two notes linked, from the vault\'s root', n)
    ok(n.includes(notesync.START) && n.includes(notesync.END) && n.includes('- [ ] Priya: send the deck (Friday)') && /!\[0:30 The plan\]\(attachments\/c1\.png\)/.test(n) && fs.existsSync(path.join(path.dirname(noteA), 'attachments', 'c1.png')), 'in a vault: Bridge AI\'s part between markers, the action items as tasks, the picture beside it', n)
    const before = notesIn(NOTES).map((x) => x.file).sort()
    const r2 = await api(`/meetings/${A}/save`, {})
    ok(read(noteA) === n && JSON.stringify(notesIn(NOTES).map((x) => x.file).sort()) === JSON.stringify(before) && !r2.kept.length, 'saved again: the same notes, byte for byte (the same updated time), and no second copy', { r2, after: notesIn(NOTES).map((x) => x.file) })
    // An action item ticked in Bridge AI: ticked in the note.
    await api(`/meetings/${A}/work/${itemKey('Priya: send the deck (Friday)')}/done`, { done: true })
    ok(await until(() => read(noteA)?.includes('- [x] Priya: send the deck (Friday)'), 15000), 'an action item ticked in Bridge AI is ticked in the saved note', read(noteA))
  })

  await part('your edits kept', async () => {
    // Yours: a line after Bridge AI's part, and a tick of your own.
    fs.writeFileSync(noteA, `${read(noteA).replace('- [ ] Dan: fix the login bug', '- [x] Dan: fix the login bug')}\n## My thoughts\nCall Priya first.\n`)
    await api(`/meetings/${A}/notes`, { text: 'Bring the Q3 numbers.' }, 'PUT')
    const n = await until(() => (read(noteA)?.includes('Bring the Q3 numbers.') ? read(noteA) : null), 20000)
    ok(n && n.includes('Call Priya first.') && n.includes('- [x] Dan: fix the login bug') && !prop(n, 'bridge_update'), 'the meeting changed: saved again by itself, with your text after the markers and your tick kept', n)
    const m = await api(`/meetings/${A}`)
    ok(!m.savedHeld && !m.saveError, 'and nothing held', { held: m.savedHeld, error: m.saveError })
  })

  await part('a note you changed', async () => {
    fs.writeFileSync(noteA, read(noteA).replace('We planned the Atlas launch.', 'We planned the Atlas launch (my words).'))
    await api(`/meetings/${A}/notes`, { text: 'Bring the Q3 and Q4 numbers.' }, 'PUT')
    const m = await until(async () => { const x = await api(`/meetings/${A}`); return x.savedHeld?.length ? x : null }, 20000)
    const n = read(noteA)
    ok(m?.savedHeld?.includes(noteA) && n.includes('(my words)') && !n.includes('Q3 and Q4') && prop(n, 'bridge_update') === 'waiting', 'you changed Bridge AI\'s part: not updated by itself, said on the meeting, and the note marked waiting', { held: m?.savedHeld, n })
    const s = await api('/meetings/saving')
    ok(s.held.some((x) => x.id === A) && s.last?.id, 'Settings says which meeting wasn\'t updated, and when one was last saved', s)
    const r = await api(`/meetings/${A}/save`, {})
    const copy = r.kept.find((f) => /\(your edits\)\.md$/.test(f))
    const now = read(noteA)
    ok(copy && read(copy).includes('(my words)') && prop(read(copy), 'bridge_kept') && now.includes('Q3 and Q4') && !now.includes('(my words)') && now.includes('Call Priya first.') && !prop(now, 'bridge_update'), 'Save: Bridge AI\'s version written, yours kept beside it (marked bridge_kept), your text after the markers still there', { r, now })
    ok(!(await api(`/meetings/${A}`)).savedHeld, 'and nothing held now')
  })

  await part('renamed while changed', async () => {
    fs.writeFileSync(noteA, read(noteA).replace('Ship on Friday.', 'Ship on Friday, or Monday.'))
    await api(`/meetings/${A}`, { title: 'Weekly sync (Atlas)' }, 'PATCH')
    const m = await until(async () => { const x = await api(`/meetings/${A}`); return x.savedHeld?.length && x.savedFiles?.some((f) => f.includes('Weekly sync (Atlas)-transcript')) ? x : null }, 15000)
    ok(m && sameMeeting(NOTES, A).length === 2 && read(noteA)?.includes('Friday, or Monday') && !fs.existsSync(path.join(path.dirname(noteA), 'Weekly sync (Atlas)-summary.md')) && fs.existsSync(path.join(path.dirname(trA), 'Weekly sync (Atlas)-transcript.md')) && !fs.existsSync(trA),
      'renamed: the transcript you didn\'t change moves to the new name; the note you changed stays as it is, and no second copy is written', { held: m?.savedHeld, notes: sameMeeting(NOTES, A).map((x) => x.file) })
    const s = await api('/meetings/saving')
    ok(s.misplaced >= 1, 'Settings offers to move it', s.misplaced)
    await api('/meetings/move-saved', {})
    const renamed = path.join(path.dirname(noteA), 'Weekly sync (Atlas)-summary.md')
    ok(fs.existsSync(renamed) && prop(read(noteA), 'bridge_kept') && sameMeeting(NOTES, A).length === 2, 'Move them here: the new note written, yours kept where it was, marked bridge_kept (still one note per meeting)', sameMeeting(NOTES, A).map((x) => x.file))
  })

  await part('a deleted meeting', async () => {
    const r = await api(`/meetings/${B}/save`, {})
    await kit.app(`/meetings/${B}`, null, 'DELETE')
    const marked = await until(() => r.files.every((f) => prop(read(f), 'bridge_deleted')), 10000)
    ok(marked && r.files.every((f) => fs.existsSync(f)), 'deleted in Bridge AI: its notes stay, marked bridge_deleted', r.files.map(read))
  })

  await part('a folder that can\'t be written', async () => {
    fs.writeFileSync(path.join(kit.home, 'blocker'), 'not a folder')
    await settings({ meetings: { folder: path.join(kit.home, 'blocker', 'notes') } })
    let err = null
    try { await api(`/meetings/${C}/save`, {}) } catch (e) { err = e.message }
    const m = await api(`/meetings/${C}`)
    const s = await api('/meetings/saving')
    ok(err && m.saveError && s.failed.some((x) => x.id === C && x.error === m.saveError), 'a save that can\'t be written says why, on the meeting and in Settings', { err, saveError: m.saveError, failed: s.failed })
    await settings({ meetings: { folder: NOTES } })
    await api(`/meetings/${C}/save`, {})
    ok(!(await api(`/meetings/${C}`)).saveError && !(await api('/meetings/saving')).failed.some((x) => x.id === C), 'saved once it can be: the error goes')
  })

  // ---------- Dictations, a note a day ----------
  await part('dictations', async () => {
    await settings({ dictation: { saveNotes: true } })
    const d = await api('/dictations', { text: 'Book the flight to Lisbon.', ms: 2000, how: 'pasted', app: { name: 'Slack' } })
    const today = localDay(new Date().toISOString()).join('-')
    const file = path.join(NOTES, 'Dictations', `${today}.md`)
    const n = await until(() => (read(file)?.includes('Lisbon') ? read(file) : null), 15000)
    ok(n && prop(n, 'type') === 'dictations' && prop(n, 'date') === today && /### \d\d:\d\d · Slack/.test(n) && n.includes(notesync.START), 'a dictation: in that day\'s note, with its time and the app it went to', n)
    await api(`/dictations/${d.id}`, null, 'DELETE')
    ok(await until(() => prop(read(file), 'bridge_deleted'), 15000), 'its day\'s dictations all deleted: the note stays, marked', read(file))
    const st = await api('/dictations/notes')
    ok(st.on && st.last?.at && !st.error, 'Settings says when the last was written', st)
  })

  // ---------- Bridge AI Sync ----------
  const KEYFILE = path.join(kit.data, 'obsidian-sync.json')
  const PLUGIN = path.join(kit.home, 'Documents', 'Plugin vault')
  fs.mkdirSync(path.join(PLUGIN, '.obsidian'), { recursive: true })
  // A folder standing in for Obsidian's vault, as main.js gives the engine Obsidian's.
  // relink: a note moved has the links to it put right in every other note, shortest form, as Obsidian
  // does (Settings › Files and links › Automatically update internal links).
  const fsVault = (root, { busy = () => false, relink = false } = {}) => {
    const abs = (p) => path.join(root, ...p.split('/'))
    return {
      tidy: async (dirs) => { for (let d of dirs) for (; d; d = d.split('/').slice(0, -1).join('/')) { try { fs.rmdirSync(abs(d)) } catch { break } } },
      list: async () => walk(root).filter((f) => f.endsWith('.md')).map((f) => { const text = read(f); const { front } = notesync.split(text); return { path: path.relative(root, f).split(path.sep).join('/'), front: front == null ? null : Object.fromEntries(notesync.entries(front).filter(([k]) => k).map(([k]) => [k, notesync.valueOf(front, k)])) } }).filter((n) => n.front?.source === 'bridge-ai'),
      read: async (p) => read(abs(p)),
      write: async (p, text) => { fs.mkdirSync(path.dirname(abs(p)), { recursive: true }); fs.writeFileSync(abs(p), text) },
      exists: async (p) => fs.existsSync(abs(p)),
      rename: async (a, b) => { fs.mkdirSync(path.dirname(abs(b)), { recursive: true }); fs.renameSync(abs(a), abs(b)); if (relink) for (const n of notesIn(root)) { const t = n.text.split(`[[${a.replace(/\.md$/, '')}`).join(`[[${path.posix.basename(b, '.md')}`); if (t !== n.text) fs.writeFileSync(n.file, t) } },
      writeBinary: async (p, bytes) => { fs.mkdirSync(path.dirname(abs(p)), { recursive: true }); fs.writeFileSync(abs(p), bytes) },
      attachment: async (name) => { let p = `attachments/${name}`; for (let i = 1; fs.existsSync(abs(p)); i++) p = `attachments/${name.replace(/(\.\w+)$/, ` ${i}$1`)}`; return p },
      busy,
    }
  }
  const state = {}
  const run = (o = {}) => sync({ client: bridgeClient(kit.data), vault: fsVault(o.root || PLUGIN, o), state: o.state || state, settings: { folder: 'Bridge AI' }, full: !!o.full })

  await part('off until turned on', async () => {
    ok(!fs.existsSync(KEYFILE), 'Bridge AI Sync is off to start with: no key file')
    let e = null
    try { access(kit.data) } catch (x) { e = x }
    ok(e?.kind === 'off' && /isn't turned on in Bridge AI/.test(e.message) && /Bridge AI Sync for Obsidian/.test(e.message), 'the plugin says it isn\'t turned on, and where to turn it on', e?.message)
  })

  await part('the key', async () => {
    await settings({ obsidianSync: { on: true, dictations: true } })
    const j = JSON.parse(read(KEYFILE) || '{}')
    ok(j.url === `http://127.0.0.1:${kit.port}` && /^[\w-]{32,}$/.test(j.key || ''), 'on: a key file with this computer\'s address and a key of its own', j.url)
    if (IS_WIN) skip('the key file readable by you only', 'Windows keeps a profile\'s folders to its user')
    else ok((fs.statSync(KEYFILE).mode & 0o077) === 0, 'readable by you only', (fs.statSync(KEYFILE).mode & 0o777).toString(8))
    const as = (key, p, init = {}) => rawFetch(`${kit.url}/api${p}`, { ...init, headers: { authorization: `Bearer ${key}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } })
    const list = await as(j.key, '/sync/meetings')
    const body = await list.json()
    ok(list.status === 200 && body.meetings.some((m) => m.id === A && m.rev && m.ready) && body.gone.some((g) => g.id === B), 'with it: the meetings, each with its mark, and the ones deleted', body)
    const others = await Promise.all(['/meetings', '/settings', `/meetings/${A}`, '/sync'].map((p) => as(j.key, p).then((r) => r.status)))
    const writes = await Promise.all([as(j.key, `/meetings/${A}/save`, { method: 'POST', body: '{}' }), as(j.key, '/settings', { method: 'PATCH', body: '{"obsidianSync":{"on":false}}' })].map((x) => x.then((r) => r.status)))
    ok(others.every((s) => s === 401) && writes.every((s) => s === 401), 'that key reads only Bridge AI Sync\'s routes: nothing else, and no change to anything', { others, writes })
    ok((await as('not-the-key', '/sync/meetings')).status === 401, 'and nothing without it')
  })

  await part('the plugin syncs', async () => {
    const r = await run()
    const [y, m, d] = localDay('2026-11-30T12:00:00.000Z')
    const note = path.join(PLUGIN, 'Bridge AI', y, m, d, 'Weekly sync (Atlas)-summary.md')
    const tr = path.join(PLUGIN, 'Bridge AI', y, m, d, 'Weekly sync (Atlas)-transcript.md')
    const n = read(note)
    ok(!r.failed.length && r.wrote >= 4 && n && read(tr), 'the meetings written into the vault, in its folder, laid out as Bridge AI\'s Save names them', { r, files: notesIn(PLUGIN).map((x) => x.file) })
    ok(n.includes(`transcript: "[[Bridge AI/${y}/${m}/${d}/Weekly sync (Atlas)-transcript]]"`) && /people: \["\[\[Priya Shah\]\]"/.test(n) && n.includes('- [x] Priya: send the deck (Friday)'), 'with the link to its transcript, people as links, the action item ticked in Bridge AI', n)
    const pic = /!\[\[(attachments\/c1\.png)\|0:30 The plan\]\]/.exec(n)
    ok(pic && fs.readFileSync(path.join(PLUGIN, pic[1])).equals(PNG), 'and the picture, fetched and shown', n)
    const day = notesIn(path.join(PLUGIN, 'Bridge AI', 'Dictations'))
    ok(r.dictations === true, 'dictations shared with it (none left today, so no day note)', { dictations: r.dictations, days: day.map((x) => x.file) })
    const files = notesIn(PLUGIN).map((x) => x.text)
    const r2 = await run()
    ok(r2.wrote === 0 && r2.updated === 0 && JSON.stringify(notesIn(PLUGIN).map((x) => x.text)) === JSON.stringify(files), 'a second sync writes nothing: no duplicates, nothing rewritten', r2)
    const full = await run({ full: true })
    ok(full.wrote === 0 && full.updated === 0 && full.same >= 4, 'nor does looking at every note again', full)
    const st = await api('/sync')
    ok(st.on && st.ready, 'Bridge AI says it\'s on and the plugin can reach it', st)
  })

  await part('another folder picked', async () => {
    const before = notesIn(PLUGIN).map((x) => x.file).sort()
    const r = await sync({ client: bridgeClient(kit.data), vault: fsVault(PLUGIN), state, settings: { folder: 'Elsewhere' }, full: true })
    ok(!r.failed.length && r.wrote === 0 && JSON.stringify(notesIn(PLUGIN).map((x) => x.file).sort()) === JSON.stringify(before), 'another folder picked: the notes already written stay where they are, none written twice', { r, after: notesIn(PLUGIN).map((x) => x.file) })
  })

  await part('moved and edited in the vault', async () => {
    const [y, m, d] = localDay('2026-11-30T12:00:00.000Z')
    const was = path.join(PLUGIN, 'Bridge AI', y, m, d, 'Weekly sync (Atlas)-summary.md')
    const moved = path.join(PLUGIN, 'Projects', 'Atlas weekly.md')
    fs.mkdirSync(path.dirname(moved), { recursive: true })
    fs.renameSync(was, moved)
    fs.writeFileSync(moved, `${read(moved)}\nFollow up with Dan.\n`)
    await api(`/meetings/${A}/notes`, { text: 'Bring the Q3, Q4 and Q1 numbers.' }, 'PUT')
    const r = await run()
    const n = read(moved)
    ok(!r.failed.length && n.includes('Q3, Q4 and Q1') && n.includes('Follow up with Dan.') && !fs.existsSync(was) && sameMeeting(PLUGIN, A).length === 2, 'a note you moved is updated where you put it, your text kept, with no second copy', { r, files: sameMeeting(PLUGIN, A).map((x) => x.file) })
  })

  await part('a conflict in the vault', async () => {
    const note = path.join(PLUGIN, 'Projects', 'Atlas weekly.md')
    fs.writeFileSync(note, read(note).replace('We planned the Atlas launch.', 'We planned the Atlas launch (vault edit).'))
    await api(`/meetings/${A}`, { title: 'Weekly sync (Atlas launch)' }, 'PATCH')
    const r = await until(async () => { const x = await run(); return x.held.length ? x : null }, 10000)
    const n = read(note)
    ok(r?.held.includes('Projects/Atlas weekly.md') && n.includes('(vault edit)') && n.includes('Weekly sync (Atlas)') && prop(n, 'bridge_update') === 'waiting', 'you changed Bridge AI\'s part: held as you made it, marked waiting', { held: r?.held, n })
    const copy = await take({ client: bridgeClient(kit.data), vault: fsVault(PLUGIN), state, file: 'Projects/Atlas weekly.md' })
    const now = read(note)
    ok(copy && read(path.join(PLUGIN, ...copy.split('/'))).includes('(vault edit)') && prop(read(path.join(PLUGIN, ...copy.split('/'))), 'bridge_kept') && now.includes('Weekly sync (Atlas launch)') && !now.includes('(vault edit)') && now.includes('Follow up with Dan.') && !prop(now, 'bridge_update'),
      'taking Bridge AI\'s version: yours kept beside it, marked bridge_kept; Bridge AI\'s written, your text outside it still there', { copy, now })
    const again = await run()
    ok(!again.held.length && sameMeeting(PLUGIN, A).length === 2, 'and the next sync holds nothing, still one note each', again)
  })

  await part('deleted in Bridge AI', async () => {
    const r0 = await run()
    const c = notesIn(PLUGIN).filter((x) => prop(x.text, 'meeting_id') === C)
    await kit.app(`/meetings/${C}`, null, 'DELETE')
    const r = await run()
    ok(c.length && r.marked >= 1 && c.every((x) => prop(read(x.file), 'bridge_deleted') && fs.existsSync(x.file)), 'a meeting deleted in Bridge AI: the plugin keeps its notes, marked bridge_deleted', { r0, r, c: c.map((x) => x.file) })
    // Put back from Recently Deleted: its notes written again, not marked; deleted again, marked again.
    await kit.app('/trash/restore', { ids: [(await kit.app('/trash')).items.find((x) => x.kind === 'meeting').id] }) // (the last one deleted)
    const r1 = await run()
    ok(c.every((x) => !prop(read(x.file), 'bridge_deleted') && prop(read(x.file), 'meeting_id') === C), 'restored: its notes are written again, not marked any more', { r1, text: c.map((x) => read(x.file).slice(0, 300)) })
    await kit.app(`/meetings/${C}`, null, 'DELETE')
    await run()
    ok(c.every((x) => prop(read(x.file), 'bridge_deleted')), 'deleted again: marked again')
  })

  await part('dictations through the plugin', async () => {
    await api('/dictations', { text: 'Call the venue about Tuesday.', ms: 1500, how: 'sent', agent: { id: 'p1', name: 'api' } })
    const r = await run()
    const days = notesIn(path.join(PLUGIN, 'Bridge AI', 'Dictations'))
    ok(!r.failed.length && days.some((x) => x.text.includes('Call the venue about Tuesday.') && prop(x.text, 'type') === 'dictations'), 'a dictation: in a day\'s note in the plugin\'s Dictations folder', { r, days: days.map((x) => x.file) })
    await settings({ obsidianSync: { dictations: false } })
    const off = await run()
    ok(off.dictations === false, 'not shared any more: the plugin says so (and fetches none)', off)
    await settings({ obsidianSync: { dictations: true } })
  })

  await part('taking over the notes Save wrote', async () => {
    const own = {}
    const before = sameMeeting(NOTES, A).map((x) => x.file).sort()
    const r = await run({ root: VAULT, state: own })
    const after = sameMeeting(NOTES, A).map((x) => x.file).sort()
    ok(!r.failed.length && JSON.stringify(before) === JSON.stringify(after) && !fs.existsSync(path.join(VAULT, 'Bridge AI', ...localDay('2026-11-30T12:00:00.000Z'))), 'pointed at the vault Save writes in, the plugin updates those notes where they are: no second copy', { before, after, r })
    await bridgeClient(kit.data).report({ ok: true, wrote: r.wrote, updated: r.updated, held: r.held.length, vault: VAULT, folder: 'Bridge AI', version: '0.1.0' })
    const st = await api('/sync')
    const m = await api(`/meetings/${A}`)
    ok(st.last?.ok && st.last.vault === VAULT && st.sameVault === VAULT && m.notesSynced === VAULT, 'it says so; Bridge AI shows its last sync and leaves saving in that vault to it', { st, notesSynced: m.notesSynced })
    const text = read(sameMeeting(NOTES, A).find((x) => prop(x.text, 'type') === 'note').file)
    await api(`/meetings/${A}/notes`, { text: 'Changed after the plugin took over.' }, 'PUT')
    await new Promise((res) => setTimeout(res, 7000))
    ok(read(sameMeeting(NOTES, A).find((x) => prop(x.text, 'type') === 'note').file) === text, 'Bridge AI\'s own saving stepped aside for that vault (the plugin writes it)')
  })

  await part('failures say why', async () => {
    // A sync that failed, said to Bridge AI: Settings shows why.
    await bridgeClient(kit.data).report({ ok: false, error: 'Weekly sync: Couldn\'t write Bridge AI/2026: no space left', vault: PLUGIN })
    const st = await api('/sync')
    ok(st.last && !st.last.ok && /no space left/.test(st.last.error), 'a failed sync: Bridge AI\'s Settings says why', st.last)
    // An address that isn't this computer: refused before anything is sent.
    const elsewhere = path.join(kit.home, 'elsewhere')
    fs.mkdirSync(elsewhere, { recursive: true })
    fs.writeFileSync(path.join(elsewhere, 'obsidian-sync.json'), JSON.stringify({ url: 'http://example.com:7420', key: 'x'.repeat(40) }))
    let e = null
    try { access(elsewhere) } catch (x) { e = x }
    ok(e?.kind === 'address' && /isn't on this computer/.test(e.message), 'an address elsewhere: refused, nothing sent', e?.message)
    // Bridge AI not running: the address of a port with nothing on it.
    const down = path.join(kit.home, 'down')
    fs.mkdirSync(down, { recursive: true })
    fs.writeFileSync(path.join(down, 'obsidian-sync.json'), JSON.stringify({ url: 'http://127.0.0.1:9', key: 'x'.repeat(40) }))
    e = null
    try { await bridgeClient(down).list() } catch (x) { e = x }
    ok(e?.kind === 'down' && /isn't running on this computer/.test(e.message), 'Bridge AI not running: said so', e?.message)
    // A meeting that can't be fetched: named with why, the rest still synced.
    const flaky = { ...bridgeClient(kit.data) }
    const real = flaky.meeting
    flaky.meeting = (id) => (id === A ? Promise.reject(new Error('Bridge AI answered 502.')) : real(id))
    const r = await sync({ client: flaky, vault: fsVault(PLUGIN), state: {}, settings: { folder: 'Bridge AI' }, full: true })
    ok(r.failed.length === 1 && r.failed[0].id === A && /502/.test(r.failed[0].why) && r.failed[0].title, 'a meeting that can\'t be fetched: named, with why, and the rest go on', r.failed)
    // A Bridge AI from before project memory (3.29) turns the plugin's key away from it (401), and one
    // from before that says there's no such page: the meetings sync, and nothing is said to be wrong.
    for (const code of [401, 404]) {
      const older = http.createServer((q, s) => {
        const at = q.url.split('?')[0]
        const say = (n, j) => s.writeHead(n, { 'content-type': 'application/json' }).end(JSON.stringify(j))
        if (/^\/api\/sync\/(memory|proposals)/.test(at)) return say(code, { error: 'Bridge AI needs its key for this.', code: 'apiKey' })
        const bearer = { headers: { authorization: q.headers.authorization } }
        return rawFetch(`${kit.url}${q.url}`, bearer).then(async (x) => s.writeHead(x.status, { 'content-type': x.headers.get('content-type') || 'application/json' }).end(Buffer.from(await x.arrayBuffer())), (x) => say(502, { error: x.message }))
      })
      await new Promise((go) => older.listen(0, '127.0.0.1', go))
      try {
        const at = path.join(kit.home, `older-${code}`), root = path.join(kit.home, `Older vault ${code}`)
        fs.mkdirSync(at, { recursive: true }); fs.mkdirSync(path.join(root, '.obsidian'), { recursive: true })
        fs.writeFileSync(path.join(at, 'obsidian-sync.json'), JSON.stringify({ url: `http://127.0.0.1:${older.address().port}`, key: JSON.parse(read(KEYFILE)).key }))
        const o = await sync({ client: bridgeClient(at), vault: fsVault(root), state: {}, settings: { folder: 'Bridge AI' }, full: true })
        const all = (await bridgeClient(at).list()).meetings.map((m) => m.id), got = notesIn(root).map((n) => prop(n.text, 'meeting_id'))
        ok(all.length > 0 && all.every((id) => got.includes(id)) && !o.failed.length && o.memory === null, `a Bridge AI with no project memory (${code}): every meeting synced, and nothing is said to have failed`, { all, got, failed: o.failed, memory: o.memory })
      } finally { await new Promise((go) => older.close(go)) }
    }
    // Turned off: the key file goes, and the key the plugin had stops working.
    const old = JSON.parse(read(KEYFILE)).key
    await settings({ obsidianSync: { on: false } })
    ok(!fs.existsSync(KEYFILE), 'turned off: the key file goes')
    e = null
    try { access(kit.data) } catch (x) { e = x }
    ok(e?.kind === 'off', 'and the plugin says Bridge AI Sync isn\'t on', e?.message)
    fs.writeFileSync(KEYFILE, JSON.stringify({ url: `http://127.0.0.1:${kit.port}`, key: old }))
    e = null
    try { await bridgeClient(kit.data).list() } catch (x) { e = x }
    ok(e?.kind === 'key' && /didn't take the plugin's key/.test(e.message), 'a key turned off: refused, and the plugin says to turn it off and on again', e?.message)
    fs.rmSync(KEYFILE, { force: true })
    await settings({ obsidianSync: { on: true } })
    const fresh = JSON.parse(read(KEYFILE) || '{}').key
    ok(fresh && fresh !== old && (await bridgeClient(kit.data).list()).meetings.length > 0, 'on again: a new key, and it syncs')
  })

  // ---------- While Obsidian is closed (BR-309) ----------
  const metas = (dir) => notesIn(dir).filter((n) => prop(n.text, 'source') === 'bridge-ai' && !prop(n.text, 'bridge_kept'))
  const byKey = (dir) => { const m = new Map(); for (const n of metas(dir)) { const k = keyOf(Object.fromEntries(notesync.entries(notesync.split(n.text).front).filter(([x]) => x).map(([x]) => [x, notesync.valueOf(notesync.split(n.text).front, x)]))); if (k) m.set(k, [...(m.get(k) || []), n.file]) } return m }
  const twice = (dir) => [...byKey(dir)].filter(([, files]) => files.length > 1)
  // Two more meetings (B and C were deleted above).
  const MD = '2026-11-27-ddd004', ME = '2026-11-26-eee005'
  for (const [id, title, at, summary] of [[MD, 'Hiring loop', '2026-11-27T12:00:00.000Z', '## Summary\n\nTwo candidates.'], [ME, 'Office move', '2026-11-26T12:00:00.000Z', '## Summary\n\nWe move in March.']]) {
    const d = path.join(kit.data, 'meetings', id)
    fs.mkdirSync(d, { recursive: true })
    fs.writeFileSync(path.join(d, 'meeting.json'), JSON.stringify({ id, title, startedAt: at, endedAt: new Date(Date.parse(at) + 1800e3).toISOString(), status: 'done', seconds: 1800, kind: 'general', call: 'off', summarizedAt: at, event: null, captures: [] }))
    fs.writeFileSync(path.join(d, 'summary.md'), `${summary}\n`)
    fs.writeFileSync(path.join(d, 'transcript.jsonl'), `${JSON.stringify({ engine: 'test', src: 'you', t0: 1, t1: 3, text: 'Hello.' })}\n`)
  }
  await part('Obsidian closed: Bridge AI writes first', async () => {
    const CLOSED = path.join(kit.home, 'Documents', 'Closed vault')
    fs.mkdirSync(path.join(CLOSED, '.obsidian'), { recursive: true })
    await settings({ obsidianSync: { closedWrite: true } })
    await bridgeClient(kit.data).report({ ok: true, wrote: 0, updated: 0, held: 0, vault: CLOSED, folder: 'Bridge AI', version: '0.1.1' })
    const wrote = await until(() => (byKey(CLOSED).size >= 4 ? byKey(CLOSED) : null), 20000, 300)
    ok(wrote && [...wrote.keys()].some((k) => k === `meeting:${MD}:note`) && [...wrote.values()].flat().every((f) => f.startsWith(path.join(CLOSED, 'Bridge AI') + path.sep)), 'the plugin quiet: Bridge AI wrote the meetings into its folder in the vault', wrote && [...wrote.keys()])
    const st = await api('/sync')
    ok(st.closed?.writing === true && st.closed.vault === CLOSED, 'Settings: Obsidian is closed, Bridge AI is writing your notes into the vault', st.closed)
    const adopt = JSON.parse(read(path.join(kit.data, 'obsidian-sync-adopt.json')) || '{}').items || []
    ok(adopt.length >= 4 && adopt.every((x) => x.key && x.path && x.rev && !x.path.startsWith('/')), 'each kept to be adopted: its key, its path in the vault, its mark', adopt.slice(0, 2))
    // You, meanwhile, in the vault: a change in Bridge AI's part of A's note, and B's note moved.
    const aNote = wrote.get(`meeting:${A}:note`)[0]
    fs.writeFileSync(aNote, read(aNote).replace('We planned the Atlas launch.', 'We planned the Atlas launch (my words).'))
    const bNote = wrote.get(`meeting:${MD}:note`)[0]
    const moved = path.join(CLOSED, 'Hiring', 'Hiring loop.md')
    fs.mkdirSync(path.dirname(moved), { recursive: true })
    fs.renameSync(bNote, moved)
    await api(`/meetings/${A}/notes`, { text: 'A note of mine, added later.' }, 'PUT')
    await api(`/meetings/${MD}/notes`, { text: 'Second candidate on Thursday.' }, 'PUT')
    const after = await until(() => (/Second candidate on Thursday/.test(read(moved) || '') ? read(moved) : null), 20000, 300)
    ok(!!after && !fs.existsSync(bNote) && twice(CLOSED).length === 0, 'a meeting changed: updated where you moved its note, none written where it was', { moved: !!after, old: fs.existsSync(bNote) })
    const aNow = read(aNote)
    ok(/my words/.test(aNow) && prop(aNow, 'bridge_update') === 'waiting' && !/A note of mine, added later/.test(aNow), 'your change in its part: held as you made it, marked waiting, never written over', aNow.slice(0, 400))
    // Obsidian opens: the plugin takes them over.
    const st2 = {}
    const r = await run({ root: CLOSED, state: st2 })
    ok(r.adopted >= 3 && twice(CLOSED).length === 0 && r.wrote === 0, 'the plugin, opening: Bridge AI\'s notes taken as its own, no second copy, nothing new written', { adopted: r.adopted, wrote: r.wrote, twice: twice(CLOSED) })
    ok(st2.at[`meeting:${ME}:note`] && fs.existsSync(path.join(CLOSED, ...st2.at[`meeting:${ME}:note`].split('/'))) && st2.seen[`meeting:${ME}`], 'its state: where each is, and what it last was', Object.keys(st2.at))
    ok(/my words/.test(read(aNote)) && fs.existsSync(moved), '(your change still held, your move kept)')
    await bridgeClient(kit.data).report({ ok: true, wrote: r.wrote, updated: r.updated, held: r.held.length, vault: CLOSED, folder: 'Bridge AI', version: '0.1.1' })
    ok(!(JSON.parse(read(path.join(kit.data, 'obsidian-sync-adopt.json')) || '{}').items || []).length && !(await api('/sync')).closed, 'its status clears the list, and Bridge AI steps aside')
  })
  await part('Obsidian closed: the plugin wrote first', async () => {
    const QUIET = path.join(kit.home, 'Documents', 'Quiet vault')
    fs.mkdirSync(path.join(QUIET, '.obsidian'), { recursive: true })
    const st3 = {}
    const r = await run({ root: QUIET, state: st3, full: true })
    await bridgeClient(kit.data).report({ ok: true, wrote: r.wrote, updated: r.updated, held: r.held.length, vault: QUIET, folder: 'Bridge AI', version: '0.1.1' })
    const stamp = () => Object.fromEntries(walk(QUIET).map((f) => [f, fs.statSync(f).mtimeMs]))
    const before = stamp()
    await until(async () => (await api('/sync')).closed?.at && Date.parse((await api('/sync')).closed.at) > Date.now() - 1500, 20000, 300)
    await new Promise((res) => setTimeout(res, 1500))
    ok(JSON.stringify(stamp()) === JSON.stringify(before) && twice(QUIET).length === 0, 'the plugin wrote them, then went quiet: Bridge AI writes nothing it has already', Object.keys(stamp()).length)
    await api(`/meetings/${ME}/notes`, { text: 'Room booked for Monday.' }, 'PUT')
    const cNote = path.join(QUIET, ...st3.at[`meeting:${ME}:note`].split('/'))
    ok(await until(() => /Room booked for Monday/.test(read(cNote) || ''), 20000, 300), 'a meeting changed: Bridge AI updated it in place')
    const r2 = await run({ root: QUIET, state: st3 })
    ok(r2.adopted >= 1 && r2.wrote === 0 && twice(QUIET).length === 0 && /Room booked for Monday/.test(read(cNote)), 'the plugin, back: takes it over, nothing written twice', { adopted: r2.adopted, wrote: r2.wrote })
  })
  await part('folders and names picked in the plugin', async () => {
    const OWN = path.join(kit.home, 'Documents', 'Own vault')
    fs.mkdirSync(path.join(OWN, '.obsidian'), { recursive: true })
    const at = (...p) => path.join(OWN, ...p)
    const files = () => notesIn(OWN).map((n) => path.relative(OWN, n.file).split(path.sep).join('/')).sort()
    const st = {}
    const client = bridgeClient(kit.data)
    const vault = fsVault(OWN, { relink: true })
    let set = { folder: 'notes/meetings/', transcriptFolder: 'notes/transcripts', own: true, noteSub: '{year}/{month}', noteName: '{date} {title}', transcriptSub: '', transcriptName: '{title}-transcript' }
    const go = (o = {}) => sync({ client, vault, state: st, settings: set, ...o })
    const [y, m, d] = localDay('2026-11-27T12:00:00.000Z')
    const r = await go()
    const note = `notes/meetings/${y}/${m}/${y}-${m}-${d} Hiring loop.md`, tr = 'notes/transcripts/Hiring loop-transcript.md'
    ok(!r.failed.length && read(at(note)) && read(at(tr)) && files().filter((f) => !f.includes('/Dictations/') && !f.includes('/Memory/')).every((f) => f.startsWith('notes/transcripts/') ? !f.slice(18).includes('/') : f.startsWith('notes/meetings/2026/')), 'meeting notes and transcripts each in the folder, subfolders and name picked for them', { failed: r.failed, files: files() })
    ok(read(at(note))?.includes(`[[${tr.replace(/\.md$/, '')}]]`) && prop(read(at(tr)), 'note') === `[[${note.replace(/\.md$/, '')}]]`, 'and linked to each other', read(at(note)))
    const same = await go({ full: true })
    ok(same.wrote === 0 && same.updated === 0 && same.moved === 0 && !same.held.length, 'looked at again: nothing written, nothing moved', same)

    // Two more: the same name on the same day, and a file of yours where a transcript would go.
    const twin = '2026-11-27-fff006'
    const from = path.join(kit.data, 'meetings', MD), to = path.join(kit.data, 'meetings', twin)
    fs.cpSync(from, to, { recursive: true })
    fs.writeFileSync(path.join(to, 'meeting.json'), JSON.stringify({ ...JSON.parse(read(path.join(from, 'meeting.json'))), id: twin }))
    const two = await go()
    const loops = ['note', 'transcript'].map((t) => notesIn(OWN).filter((n) => /Hiring loop/.test(n.file) && prop(n.text, 'type') === t))
    ok(!two.failed.length && loops.every((l) => l.length === 2 && new Set(l.map((n) => prop(n.text, 'meeting_id'))).size === 2) && fs.existsSync(at('notes/transcripts/Hiring loop-transcript 2.md')), 'two meetings that would have one name: both kept, the second as "… 2"', files())
    const calm = await go({ full: true })
    ok(calm.wrote === 0 && calm.updated === 0 && calm.moved === 0, 'and they stay as they are', calm)
    fs.mkdirSync(at('Work'), { recursive: true })
    fs.writeFileSync(at('Work', 'Office move.md'), 'Mine.\n')

    // A meeting renamed: its two notes move with it, and Obsidian changes the link in each to the other.
    await api(`/meetings/${twin}`, { title: 'Hiring loop, part two' }, 'PATCH')
    const ren = await until(async () => { const x = await go(); return x.moved ? x : null }, 10000)
    ok(ren?.moved === 2 && !ren.held.length && files().includes('notes/transcripts/Hiring loop, part two-transcript.md') && !notesIn(OWN).some((n) => prop(n.text, 'bridge_update')), 'a meeting renamed: its notes move with it, and the links Obsidian changed in them aren\'t taken for your changes', { ren, files: files() })
    await api(`/meetings/${twin}`, { title: 'Hiring loop' }, 'PATCH')
    await until(async () => { const x = await go(); return x.moved ? x : null }, 10000)

    // One you moved, one whose Bridge AI part you changed, and other folders and names picked.
    const office = files().find((f) => f.startsWith('notes/meetings/') && f.includes('Office move'))
    fs.mkdirSync(at('Kept'), { recursive: true })
    fs.renameSync(at(office), at('Kept/Office.md'))
    const weekly = notesIn(OWN).find((n) => prop(n.text, 'meeting_id') === A && prop(n.text, 'type') === 'note')
    fs.writeFileSync(weekly.file, weekly.text.replace('We planned the Atlas launch.', 'We planned the Atlas launch (mine).'))
    ok(read(weekly.file).includes('(mine)'), '(a note with your change in it)', weekly.text.slice(0, 500))
    const before = files()
    set = { ...set, folder: 'Work', transcriptFolder: '', noteSub: '', noteName: '{title}', transcriptName: '{title}' }
    const stay = await go({ full: true })
    ok(stay.wrote === 0 && stay.moved === 0 && JSON.stringify(files()) === JSON.stringify(before), 'other folders and names picked: the notes here stay where they are', { stay, files: files() })
    const late = '2026-11-25-abc007'
    fs.cpSync(from, path.join(kit.data, 'meetings', late), { recursive: true })
    fs.writeFileSync(path.join(kit.data, 'meetings', late, 'meeting.json'), JSON.stringify({ ...JSON.parse(read(path.join(from, 'meeting.json'))), id: late, title: 'Budget #4 [draft]', startedAt: '2026-11-25T12:00:00.000Z' }))
    await go()
    ok(read(at('Work/Budget _4 _draft_.md')) && read(at('Work/Budget _4 _draft_-transcript.md')), 'and a new one goes in the new place, with nothing in its name that breaks a link, its transcript beside it under a name of its own', files())
    const mv = await moveNotes({ client, vault, state: st, settings: set })
    const after = files()
    ok(!mv.failed.length && mv.moved >= 5 && !after.some((f) => /^notes\//.test(f)) && after.includes('Work/Hiring loop.md') && after.includes('Work/Hiring loop 2.md') && after.includes('Work/Hiring loop-transcript.md') && after.length === before.length + 2, 'Move notes: the ones the plugin wrote go there', { moved: mv.moved, failed: mv.failed, after })
    ok(after.includes('Kept/Office.md') && read(at('Work/Office move.md')) === 'Mine.\n' && !!read(at('Work/Office move-transcript.md')), 'the one you moved stays where you put it, and your own file is untouched', after)
    ok(mv.held.length === 1 && read(at(mv.held[0])).includes('(mine)') && notesIn(OWN).filter((n) => prop(n.text, 'bridge_update')).length === 1, 'only the note you changed is held: links Obsidian put right aren\'t taken for your changes', { held: mv.held })
    ok(read(at('Work/Hiring loop.md')).includes('[[Work/Hiring loop-transcript') && prop(read(at('Kept/Office.md')), 'transcript') === '[[Work/Office move-transcript]]', 'the links between them right', read(at('Work/Hiring loop.md')))
    ok(!fs.existsSync(at('notes/meetings')) && !fs.existsSync(at('notes/transcripts')), 'and the folders left empty gone', walk(OWN))
    const quiet = await go({ full: true })
    ok(quiet.wrote === 0 && quiet.updated === 0 && quiet.moved === 0 && quiet.held.length === 1, 'the next sync writes nothing', quiet)

    // Meeting notes only: the transcripts here stay, and a new meeting has none, nor a link to one.
    set = { ...set, what: 'note' }
    const last = '2026-11-24-abd008'
    fs.cpSync(from, path.join(kit.data, 'meetings', last), { recursive: true })
    fs.writeFileSync(path.join(kit.data, 'meetings', last, 'meeting.json'), JSON.stringify({ ...JSON.parse(read(path.join(from, 'meeting.json'))), id: last, title: 'One to one', startedAt: '2026-11-24T12:00:00.000Z' }))
    await go()
    const one = read(at('Work/One to one.md'))
    ok(one && !/bridge-ai:|Transcript:/.test(one) && !prop(one, 'transcript') && !files().some((f) => f.includes('One to one-transcript')) && files().includes('Work/Hiring loop-transcript.md'), 'meeting notes only: a new meeting has no transcript here and no link to one; the ones here stay', { one, files: files() })
    set = { ...set, what: 'both' }
    await go()
    ok(files().includes('Work/One to one-transcript.md') && read(at('Work/One to one.md')).includes('[[Work/One to one-transcript]]'), 'both again: its transcript comes, linked', files())

    // While Obsidian is closed. An older Bridge AI wrote one in the plugin's folder, its own way.
    const shut = path.join(kit.home, 'Documents', 'Shut vault')
    fs.mkdirSync(path.join(shut, '.obsidian'), { recursive: true })
    const sv = fsVault(shut), ss = {}
    await sync({ client, vault: sv, state: {}, settings: { folder: 'Work' }, full: true })
    const wrote = [...byKey(shut)].filter(([k]) => k.startsWith('meeting:')).map(([key, [f]]) => ({ key, path: path.relative(shut, f).split(path.sep).join('/'), rev: 'x', seen: key.split(':').slice(0, 2).join(':') }))
    const older = { ...client, list: async () => ({ ...(await client.list()), adopt: wrote }) }
    const own2 = { folder: 'Work', transcriptFolder: 'Said', own: true, noteSub: '{quarter}', transcriptSub: '' }
    const ad = await sync({ client: older, vault: sv, state: ss, settings: own2 })
    const inShut = walk(shut).filter((f) => f.endsWith('.md') && !/Dictations|Memory/.test(f)).map((f) => path.relative(shut, f).split(path.sep).join('/'))
    ok(ad.adopted === wrote.length && wrote.length > 4 && inShut.length === wrote.length && inShut.every((f) => /^(Work\/Q4\/[^/]+-summary( 2)?|Said\/[^/]+-transcript( 2)?)\.md$/.test(f)), 'what an older Bridge AI wrote for a closed Obsidian goes where Settings says, none twice', { adopted: ad.adopted, inShut })
    // This one is told where the plugin puts them, and writes them there itself.
    const shut2 = path.join(kit.home, 'Documents', 'Shut vault 2')
    fs.mkdirSync(path.join(shut2, '.obsidian'), { recursive: true })
    await settings({ obsidianSync: { closedWrite: true } })
    await client.report({ ok: true, wrote: 0, updated: 0, held: 0, vault: shut2, folder: 'Work', layout: { ...own2, what: 'transcript' }, version: '0.3.0' })
    const n2 = await until(() => { const f = walk(shut2).filter((x) => /-transcript( \d)?\.md$/.test(x)); return f.length >= 5 ? f : null }, 20000, 300)
    ok(n2 && n2.every((f) => path.dirname(f) === path.join(shut2, 'Said')) && !byKey(shut2).has(`meeting:${MD}:note`) && twice(shut2).length === 0 && byKey(shut2).has(`meeting:${twin}:transcript`), 'closed, Bridge AI writes them where the plugin would: its folders, its names, only the notes wanted', { n2, all: [...byKey(shut2).keys()] })
    const o2 = await sync({ client, vault: fsVault(shut2), state: {}, settings: { ...own2, what: 'transcript' } })
    ok(o2.wrote === 0 && o2.moved === 0 && o2.adopted >= 5, 'and the plugin, opening, has nothing to move', { wrote: o2.wrote, moved: o2.moved, adopted: o2.adopted })
    for (const id of [twin, late, last]) await kit.app(`/meetings/${id}`, null, 'DELETE')
  })
  await part('Obsidian closed: only into a vault', async () => {
    // (Where the vault is comes from the plugin's key: a folder that isn't a vault, a repository's,
    // gets nothing, and Settings says why. BR-303.)
    const REPO = path.join(kit.home, 'code', 'not-a-vault')
    fs.mkdirSync(REPO, { recursive: true })
    await bridgeClient(kit.data).report({ ok: true, wrote: 0, updated: 0, held: 0, vault: REPO, folder: '.claude/commands', version: '0.1.1' })
    const said = await until(async () => { const c = (await api('/sync')).closed; return c?.error && /isn't an Obsidian vault/.test(c.error) ? c : null }, 20000, 300)
    ok(said && walk(REPO).length === 0, 'reported as the vault, a folder with no .obsidian in it: nothing written there, and Settings says why', { error: said?.error, files: walk(REPO) })
    await settings({ obsidianSync: { closedWrite: false } })
    // (The plugin's vault as it was, for what follows.)
    await bridgeClient(kit.data).report({ ok: true, wrote: 0, updated: 0, held: 0, vault: path.join(kit.home, 'Documents', 'Quiet vault'), folder: 'Bridge AI', version: '0.1.1' })
  })

  // ---------- Memory in your vault (BR-304) ----------
  await part('memory in the vault', async () => {
    const MEMV = path.join(kit.home, 'Documents', 'Memory vault')
    fs.mkdirSync(path.join(MEMV, '.obsidian'), { recursive: true })
    // Two projects: Atlas with kept notes, Empty with a proposal only.
    const P1 = 'prj_atlasabc', P2 = 'prj_emptyabc'
    for (const [id, name] of [[P1, 'Atlas'], [P2, 'Empty one']]) {
      fs.mkdirSync(path.join(kit.data, 'projects', id), { recursive: true })
      fs.writeFileSync(path.join(kit.data, 'projects', id, 'project.json'), JSON.stringify({ id, name, also: [], path: null, term: null, createdAt: new Date().toISOString() }))
    }
    // As Bridge AI's own window (its cookie and its header): only it keeps, edits and drops.
    const page = async (p, body, method) => {
      const url = `${kit.url}/api${p}`
      const m = method || (body ? 'POST' : 'GET')
      const text = body ? JSON.stringify(body) : null
      const c = kit.cookie
      const r = await rawFetch(url, { method: m, headers: { 'content-type': 'application/json', cookie: `${c.name}=${c.value}`, 'x-bridge-window': windowHeader(kit.windowSecret, m, url, text) }, body: text ?? undefined })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status })
      return j
    }
    await api('/meetings/memory', { term: 'Priya Shah', kind: 'person' })
    await api('/meetings/memory', { term: 'Northwind', kind: 'org' })
    const S1 = `p.${P1}`
    const d1 = (await page(`/memory/projects/${P1}/notes`, { type: 'decision', title: 'Ship the export in January', body: 'Priya Shah ships it after billing lands.', owner: 'Priya Shah', due: '2027-01-09' })).note
    const f1 = (await page(`/memory/projects/${P1}/notes`, { type: 'fact', title: 'Northwind is the first customer', body: 'Northwind signed in December.' })).note
    const o1 = (await page(`/memory/projects/${P1}/notes`, { type: 'open', title: 'fix the login bug', body: 'Dan: fix the login bug', owner: 'Dan Ruiz', source: `meeting:${A}` })).note
    const o2 = (await page(`/memory/projects/${P1}/notes`, { type: 'open', title: 'Book the venue', body: 'Book the venue for the launch.', owner: 'Dan Ruiz', due: '2027-02-01' })).note
    await page(`/memory/projects/${P1}/notes`, { notepad: 'Launch checklist lives here.' })
    await page('/memory/propose', { scope: `p.${P2}`, type: 'fact', title: 'Only waiting here', body: 'Nothing kept yet.' })
    const j = JSON.parse(read(KEYFILE) || '{}')
    const as = (p, init = {}) => rawFetch(`${kit.url}/api${p}`, { ...init, headers: { authorization: `Bearer ${j.key}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } })

    const ms = {}
    const mrun = (o = {}) => sync({ client: bridgeClient(kit.data), vault: fsVault(MEMV), state: ms, settings: { folder: 'Bridge AI' }, full: !!o.full })
    const MEM = path.join(MEMV, 'Bridge AI', 'Memory')
    const r = await mrun()
    const pageFile = path.join(MEM, 'Projects', 'Atlas', 'Atlas.md')
    const d1File = path.join(MEM, 'Projects', 'Atlas', 'Ship the export in January.md')
    const pg = read(pageFile), dn = read(d1File)
    ok(!r.failed.length && pg && dn && fs.existsSync(path.join(MEM, 'Projects', 'Atlas', 'Northwind is the first customer.md')), 'kept notes written, one file each, under Memory/Projects/<Project>/', { failed: r.failed, memory: r.memory, files: walk(MEM) })
    ok(prop(dn, 'type') === 'memory' && prop(dn, 'memory_type') === 'decision' && prop(dn, 'bridge_id') === d1.id && prop(dn, 'memory_owner') === 'Priya Shah' && prop(dn, 'memory_due') === '2027-01-09'
      && prop(dn, 'memory_project') === '[[Bridge AI/Memory/Projects/Atlas/Atlas|Atlas]]' && !!prop(dn, 'bridge_rev') && dn.includes(`${notesync.START}\n# Ship the export in January\n\nPriya Shah ships it after billing lands.`),
    'a note: prefixed properties (its kind, project as a link, owner, due), and its title and words between the markers', dn)
    ok(pg.includes('## Decisions\n- [[Bridge AI/Memory/Projects/Atlas/Ship the export in January|Ship the export in January]]') && pg.includes('- [ ] [[Bridge AI/Memory/Projects/Atlas/Book the venue|Book the venue]] (Dan Ruiz, due 2027-02-01)') && pg.includes('## Notepad\nLaunch checklist lives here.') && prop(pg, 'memory_page') === 'project',
      'the project\'s page: its notes as [[links]], open items as tasks, the notepad', pg)
    const priya = read(path.join(MEM, 'People', 'Priya Shah.md')), nw = read(path.join(MEM, 'Organizations', 'Northwind.md'))
    ok(priya?.includes('## Owns') && priya.includes('Ship the export in January') && nw?.includes('## Named in') && nw.includes('Northwind is the first customer'), 'People and Organizations: from meeting memory, with the notes that are theirs or name them', { priya, nw })
    const base = read(path.join(MEM, 'Decisions.base'))
    ok(base?.includes('memory_type == "decision"') && base.includes('memory_due'), 'Decisions.base: every decision, by project, date, owner and due', base)
    ok(!fs.existsSync(path.join(MEM, 'Projects', 'Empty one')) && !walk(MEM).some((f) => read(f)?.includes('Only waiting here')), 'nothing for a project with only a proposal, and no proposal copied anywhere')
    ok(/Your memory is copied into .*Bridge AI\/Memory\. If this vault syncs \(iCloud, Obsidian Sync, git\), the copy goes with it\./.test(r.memory?.notice || '') && /Bridge AI\/Memory/.test((await api('/sync')).memoryNotice || ''), 'said once where the copy is, in the plugin and in Settings', { notice: r.memory?.notice })
    const r2 = await mrun()
    ok(r2.memory && r2.memory.wrote === 0 && !r2.memory.notice && r2.wrote === 0 && r2.updated === 0, 'a second sync writes nothing, and doesn\'t say it again', r2.memory)

    // The plugin's key: these three memory routes, nothing else of memory, and never a keep.
    const reach = await Promise.all([['/sync/memory'], [`/sync/memory/${S1}/${d1.id}`], [`/sync/memory/projects/${P1}/page`], ['/sync/proposals', { method: 'POST', body: '{"items":[]}' }]].map(([p, i]) => as(p, i).then((x) => x.status)))
    const not = await Promise.all([['/memory'], ['/memory/review'], ['/memory/projects'], [`/memory/projects/${P1}`], ['/memory/review/keep-group', { method: 'POST', body: JSON.stringify({ scope: S1, source: 'you' }) }], [`/memory/review/${S1}/${d1.id}/keep`, { method: 'POST', body: '{}' }],
      [`/memory/notes/${S1}/${d1.id}`, { method: 'PATCH', body: '{"title":"x"}' }], [`/memory/notes/${S1}/${d1.id}`, { method: 'DELETE' }], ['/memory/propose', { method: 'POST', body: '{"title":"x"}' }], [`/memory/projects/${P1}/notes`, { method: 'POST', body: '{"title":"x"}' }]].map(([p, i]) => as(p, i).then((x) => x.status)))
    ok(reach.every((x) => x === 200) && not.every((x) => x === 401), 'the plugin\'s key reaches the memory list, a note, a page and proposals, and no other memory route', { reach, not })
    const many = await as('/sync/proposals', { method: 'POST', body: JSON.stringify({ items: [], ticks: Array.from({ length: 51 }, (_, i) => ({ key: `memory:${S1}:page`, item: `Item ${i}` })) }) })
    ok(many.status === 413 && /At most 50/.test((await many.json()).error), 'the 51st item of a sync is refused', many.status)

    // An edit inside the fence: back once as a proposal, kept, and the note settles.
    fs.writeFileSync(d1File, read(d1File).replace('ships it after billing lands.', 'ships it after billing and tax land.'))
    const r3 = await mrun()
    ok(r3.memory.proposed === 1 && prop(read(d1File), 'bridge_update') === 'proposed' && read(d1File).includes('billing and tax'), 'an edit inside the fence: sent as a proposal, the note marked proposed and left as you made it', r3.memory)
    const rv = await api('/memory/review')
    const prop1 = rv.scopes.find((x) => x.scope === S1)?.groups.flatMap((g) => g.items).find((x) => x.act === 'edit' && x.target === d1.id)
    ok(prop1 && prop1.by === 'vault' && prop1.body.includes('billing and tax') && prop1.before?.body === 'Priya Shah ships it after billing lands.' && /^vault:/.test(prop1.source), 'in To Keep: by your vault, with the note as it is now beside it', prop1)
    const r4 = await mrun()
    ok(r4.memory.proposed === 0 && (await api('/memory/review')).scopes.find((x) => x.scope === S1).groups.flatMap((g) => g.items).filter((x) => x.act === 'edit').length === 1, 'sent once: the next sync doesn\'t send it again', r4.memory)
    await page(`/memory/review/${S1}/${prop1.id}/keep`, {})
    const kept = await api(`/memory/projects/${P1}`)
    ok(kept.notes.decision.find((x) => x.id === d1.id)?.body === 'Priya Shah ships it after billing and tax land.', 'Keep: your words are the note\'s, its id the same')
    const r5 = await mrun()
    const settled = read(d1File)
    ok(!r5.failed.length && !prop(settled, 'bridge_update') && prop(settled, 'bridge_rev') === notesync.revOf(notesync.parts(notesync.split(settled).body).block) && settled.includes('billing and tax') && !r5.held.length, 'and at the next sync the note settles as Bridge AI\'s again', { settled, held: r5.held })

    // Dropped: the note waits, and Take Bridge AI's version keeps yours beside it.
    const f1File = path.join(MEM, 'Projects', 'Atlas', 'Northwind is the first customer.md')
    fs.writeFileSync(f1File, read(f1File).replace('Northwind signed in December.', 'Northwind signed in November.'))
    await mrun()
    const p2 = (await api('/memory/review')).scopes.find((x) => x.scope === S1).groups.flatMap((g) => g.items).find((x) => x.act === 'edit' && x.target === f1.id)
    await page(`/memory/review/${S1}/${p2.id}/drop`, {})
    const r6 = await mrun()
    const waitingNote = read(f1File)
    ok(prop(waitingNote, 'bridge_update') === 'waiting' && waitingNote.includes('November') && r6.held.some((h) => h.endsWith('Northwind is the first customer.md')), 'Drop: the note is left as you made it, marked waiting', { held: r6.held })
    const copy = await take({ client: bridgeClient(kit.data), vault: fsVault(MEMV), state: ms, file: 'Bridge AI/Memory/Projects/Atlas/Northwind is the first customer.md' })
    ok(copy && read(path.join(MEMV, ...copy.split('/'))).includes('November') && read(f1File).includes('December') && !prop(read(f1File), 'bridge_update'), 'Take Bridge AI\'s version: Bridge AI\'s back, yours kept beside it', copy)

    // Ticks: an open item on the project's page, an action item in a meeting's note: Mark done.
    fs.writeFileSync(pageFile, read(pageFile).replace('- [ ] [[Bridge AI/Memory/Projects/Atlas/Book the venue', '- [x] [[Bridge AI/Memory/Projects/Atlas/Book the venue'))
    const aNote = notesIn(MEMV).find((x) => prop(x.text, 'meeting_id') === A && prop(x.text, 'type') === 'note')
    ok(aNote && aNote.text.includes('- [ ] Dan: fix the login bug'), '(the meeting\'s note, with its action item, in the vault)', aNote?.file)
    fs.writeFileSync(aNote.file, aNote.text.replace('- [ ] Dan: fix the login bug', '- [x] Dan: fix the login bug'))
    const r7 = await mrun()
    const done = (await api('/memory/review')).scopes.find((x) => x.scope === S1).groups.flatMap((g) => g.items).filter((x) => x.act === 'done')
    ok(r7.memory.ticked === 2 && done.some((x) => x.target === o2.id) && done.some((x) => x.target === o1.id), 'a ticked open item on the page, and a ticked action item in a meeting\'s note: each a Mark done proposal for its open item', { memory: r7.memory, done })
    const r8 = await mrun()
    ok(r8.memory.ticked === 0, 'each tick sent once', r8.memory)
    await page(`/memory/review/${S1}/${done.find((x) => x.target === o2.id).id}/keep`, {})
    ok((await api(`/memory/projects/${P1}`)).notes.open.find((x) => x.id === o2.id)?.valid_until === new Date().toISOString().slice(0, 10), 'kept: the open item is good until today')

    // A note dropped in Bridge AI: marked in the vault, never deleted.
    await page(`/memory/notes/${S1}/${o1.id}`, null, 'DELETE')
    await mrun()
    const o1File = path.join(MEM, 'Projects', 'Atlas', 'fix the login bug.md')
    ok(fs.existsSync(o1File) && prop(read(o1File), 'bridge_deleted'), 'a note dropped in Bridge AI: kept in the vault, marked', read(o1File)?.slice(0, 300))
    // And back (Recently Deleted, or Undo): its copy written again, no longer marked, though it says what it did.
    const bin = async (kind) => (await page('/trash')).items.find((x) => x.kind === kind)
    await page('/trash/restore', { ids: [(await bin('note')).id] })
    await mrun()
    ok(!prop(read(o1File), 'bridge_deleted') && read(o1File).includes('Dan: fix the login bug'), 'restored: its copy is no longer marked', read(o1File)?.slice(0, 300))
    const quiet = await mrun()
    ok(quiet.memory.wrote === 0 && !quiet.memory.updated, 'and written once', quiet.memory)
    const people = ['People/Priya Shah.md', 'Organizations/Northwind.md'].map((f) => path.join(MEM, f))
    const pages = () => people.map((f) => read(f))
    const marked = () => pages().map((x) => !!prop(x, 'bridge_deleted')).join()
    const were = pages()
    const id = (term) => JSON.parse(read(path.join(kit.data, 'meetings', 'memory.json'))).terms.find((x) => x.term === term)?.id
    const tidy = await page('/memory/tidy', { remove: [id('Priya Shah'), id('Northwind')] })
    await mrun()
    const went = marked()
    await page('/undo', { key: tidy.undo })
    await mrun()
    ok(tidy.removed === 2 && went === 'true,true' && JSON.stringify(pages()) === JSON.stringify(were), 'two names tidied up: their pages marked; undone: both as they were, links and all', { went, now: pages(), were })
    const other = (await api('/meetings/memory', { term: 'Northwind Traders', kind: 'org' })).id
    const merged = await page('/memory/merge', { into: other, from: id('Northwind') })
    await mrun()
    const one = marked()
    await page('/undo', { key: merged.undo })
    await mrun()
    ok(one === 'false,true' && JSON.stringify(pages()) === JSON.stringify(were), 'a name merged into another: its page marked; two again: as it was', { one, now: pages() })

    // The switch off: nothing more of memory.
    await settings({ obsidianSync: { memory: false } })
    const off = await mrun()
    ok(off.memory?.off === true && (await as(`/sync/memory/${S1}/${d1.id}`)).status === 403 && (await api('/sync')).memory === false, 'Memory in your vault off: the plugin gets none of it, and says so', off.memory)
    await settings({ obsidianSync: { memory: true } })
  })
} finally {
  kit.stop()
}

// ---------- One name, several meetings (BR-496) ----------
// In a folder that's no vault. Meetings an earlier version saved over each other are in it from the start.
const SAME = (n) => `2026-11-${n}T12:00:00.000Z`
const docx = async (word) => { const z = new JSZip(); z.file('word/document.xml', `<w:document>${word}</w:document>`); return z.generateAsync({ type: 'nodebuffer' }) }
const seedNames = ({ data, home }) => {
  const notes = path.join(home, 'Notes')
  const one = (id, title, at, said, more = {}) => {
    const d = path.join(data, 'meetings', id)
    fs.mkdirSync(d, { recursive: true })
    fs.writeFileSync(path.join(d, 'meeting.json'), JSON.stringify({ id, title, startedAt: at, endedAt: new Date(Date.parse(at) + 1800e3).toISOString(), status: 'done', seconds: 1800, kind: 'general', call: 'off', summarizedAt: at, event: null, captures: [], ...more }))
    fs.writeFileSync(path.join(d, 'summary.md'), `## Summary\n\n${said}\n`)
    fs.writeFileSync(path.join(d, 'transcript.jsonl'), `${JSON.stringify({ engine: 'test', src: 'you', t0: 1, t1: 3, text: `Said in it: ${said}` })}\n`)
  }
  for (const [i, x] of ['One', 'Two', 'Three'].entries()) one(`m${i + 1}`, 'Weekly sync', SAME(20).replace('12:00', `12:0${i}`), `${x} of the syncs.`)
  for (const [i, x] of ['First', 'Second'].entries()) one(`p${i + 1}`, 'Pricing', SAME(21).replace('12:00', `12:0${i}`), `${x} pricing call.`)
  one('c1', 'budget review', SAME(22), 'The budget.')
  one('d1', 'Standup', SAME(23), 'Early standup.')
  one('d2', 'Standup', SAME(23).replace('12:00', '12:30'), 'Late standup.')
  // As 3.31.3 left two of one name: both say they're saved in the one file, which has the later one's words.
  const [y, m, d] = localDay(SAME(24))
  const file = path.join(notes, y, m, d, 'Handover-summary.md'), tr = path.join(notes, y, m, d, 'Handover-transcript.md')
  const block = '# Handover\n\n## Summary\n\nLater handover.'
  const front = (type) => `---\nmeeting_id: h2\ntype: ${type}\nsource: bridge-ai\nbridge_rev: ${notesync.revOf(block)}\n---\n`
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${front('note')}${block}\n`)
  fs.writeFileSync(tr, `${front('transcript')}${block}\n`)
  const was = (h) => ({ saved: file, savedFiles: [file, tr], savedHashes: { [file]: h, [tr]: h }, savedKinds: { [file]: 'note', [tr]: 'transcript' } })
  one('h1', 'Handover', SAME(24), 'Early handover.', { ...was('r0000000000000000'), savedAt: '2026-11-24T13:00:00.000Z' })
  one('h2', 'Handover', SAME(24).replace('12:00', '12:30'), 'Later handover.', { ...was(notesync.revOf(block)), savedAt: '2026-11-24T13:30:00.000Z' })
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ keepAgents: false, home: { on: false }, name: 'Tester', setupDone: true, meetings: { folder: notes } }))
  return { BRIDGE_TEST_SAVE_APART_MS: '300' }
}
const kit2 = await startKit('obsidian-sync-names', { window: true, env: seedNames })
try {
  const { api: api2 } = kit2
  const N = path.join(kit2.home, 'Notes')
  const folderOf = (n) => path.join(N, ...localDay(SAME(n)))
  const names = (n) => { try { return fs.readdirSync(folderOf(n)).sort() } catch { return [] } }
  const put = (p, body) => fetch(`${kit2.url}/api${p}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body }).then((r) => r.json())
  const save = (id) => api2(`/meetings/${id}/save`, {})
  const has = (f, words) => !!read(f)?.includes(words)

  await part('saved over each other before', async () => {
    const at = folderOf(24)
    const back = await until(() => has(path.join(at, 'Handover-summary 2.md'), 'Early handover.') && has(path.join(at, 'Handover-transcript 2.md'), 'Early handover.'), 15000)
    ok(back && has(path.join(at, 'Handover-summary.md'), 'Later handover.'), 'two meetings an earlier version saved to one file: as Bridge AI starts, the one written over has a file of its own again', names(24))
  })

  await part('two meetings, one name', async () => {
    const at = folderOf(20)
    // All at once, as three that finish together are.
    const [a, b2, c] = await Promise.all(['m1', 'm2', 'm3'].map(save))
    const all = [a, b2, c].flatMap((r) => r.files)
    ok(new Set(all).size === 6 && ['One', 'Two', 'Three'].every((w, i) => [a, b2, c][i].files.every((f) => has(f, `${w} of the syncs.`))), 'three meetings of one name on one day, saved together: each in files of its own, with its own words', { files: names(20) })
    ok(JSON.stringify(names(20)) === JSON.stringify(['Weekly sync-summary 2.md', 'Weekly sync-summary 3.md', 'Weekly sync-summary.md', 'Weekly sync-transcript 2.md', 'Weekly sync-transcript 3.md', 'Weekly sync-transcript.md']), 'named "… 2" and "… 3", as Bridge AI Sync names them', names(20))
    ok([a, b2, c].every((r) => { const n = (f) => / (\d)\.md$/.exec(f)?.[1] || '1'; return n(r.files[0]) === n(r.files[1]) && has(r.files[0], `[[${path.basename(r.files[1], '.md')}]]`) }), 'a note and its transcript have the same number, and the link between them', [a, b2, c].map((r) => r.files.map((f) => path.basename(f))))
    const again = await save('m2')
    await api2('/meetings/m2/notes', { text: 'Bring the numbers.' }, 'PUT')
    const kept = await until(() => has(b2.file, 'Bring the numbers.'), 15000)
    ok(kept && again.file === b2.file && names(20).length === 6, 'saved again, by you and by itself as it changes: its own file again, no other one', names(20))
    ok((await api2('/meetings/saving')).misplaced === 0, 'and Settings doesn\'t say it\'s in the wrong place', (await api2('/meetings/saving')).misplaced)
    // One you changed: held, whichever of them is saved.
    fs.writeFileSync(a.file, read(a.file).replace('One of the syncs.', 'One of the syncs, in my words.'))
    await save('m2'); await save('m3')
    ok(has(a.file, 'in my words'), 'one you changed isn\'t written over by another meeting\'s save')
    // Renamed: only its own files move, and it keeps clear of the others'.
    await api2('/meetings/m3', { title: 'Planning' }, 'PATCH')
    const moved = await until(() => has(path.join(at, 'Planning-summary.md'), 'Three of the syncs.') && !fs.existsSync(c.file), 15000)
    ok(moved && has(b2.file, 'Two of the syncs.') && has(a.file, 'in my words'), 'one renamed: its notes move to the new name, the others stay', names(20))
    await api2('/meetings/m3', { title: 'Weekly sync' }, 'PATCH')
    const home2 = await until(() => has(c.file, 'Three of the syncs.') && !fs.existsSync(path.join(at, 'Planning-summary.md')), 15000)
    ok(home2 && has(b2.file, 'Two of the syncs.') && has(a.file, 'in my words'), 'and back: the first number free, over neither of them', names(20))
  })

  await part('a file of yours with that name', async () => {
    const at = folderOf(21)
    fs.mkdirSync(at, { recursive: true })
    fs.writeFileSync(path.join(at, 'Pricing-summary.md'), 'My own page about pricing.\n')
    const r = await save('p1')
    ok(read(path.join(at, 'Pricing-summary.md')) === 'My own page about pricing.\n' && path.basename(r.file) === 'Pricing-summary 2.md' && !r.held.length && !r.kept.length, 'a file of yours where the note would go: left as it is, and the note goes beside it', { files: names(21), r })
    // No front matter: nothing in the file says whose it is.
    await api2('/settings', { meetings: { frontmatter: false } }, 'PATCH')
    const [x, y] = [await save('p1'), await save('p2')]
    ok(x.file === r.file && y.file !== x.file && has(x.file, 'First pricing call.') && has(y.file, 'Second pricing call.') && (await save('p1')).file === x.file, 'without front matter: each still in a file of its own', names(21))
    await api2('/settings', { meetings: { frontmatter: true } }, 'PATCH')
  })

  await part('only the case of its name changed', async () => {
    const r = await save('c1')
    await api2('/meetings/c1', { title: 'Budget review' }, 'PATCH')
    const now = await until(() => { const l = names(22); return l.includes('Budget review-summary.md') && l.length === 2 ? l : null }, 10000)
    ok(now && has(path.join(path.dirname(r.file), 'Budget review-summary.md'), 'The budget.'), 'renamed from "budget review" to "Budget review": its notes are still there, under the new name', names(22))
  })

  await part('exports', async () => {
    const at = folderOf(23)
    await save('d1'); await save('d2')
    // Subtitles and text of the transcript.
    const [s1, s2] = [await api2('/meetings/d1/transcript/srt', {}), await api2('/meetings/d2/transcript/srt', {})]
    ok(s1.file !== s2.file && has(s1.file, 'Early standup.') && has(s2.file, 'Late standup.') && path.basename(s2.file) === 'Standup 2.srt', 'the transcripts of two meetings of one name saved as subtitles: two files', names(23))
    ok((await api2('/meetings/d1/transcript/srt', {})).file === s1.file, 'saved again: over its own')
    fs.writeFileSync(s1.file, `${read(s1.file)}\nMy own line.\n`)
    const s3 = await api2('/meetings/d1/transcript/srt', {})
    ok(has(s1.file, 'My own line.') && path.basename(s3.file) === 'Standup (updated).srt' && s3.kept === s1.file && has(s3.file, 'Early standup.'), 'one you changed since: kept as it is, the new one beside it, and it says so', { s3, files: names(23) })
    // Word files.
    const w1 = await put('/meetings/d1/export?format=docx', await docx('one')), w2 = await put('/meetings/d2/export?format=docx', await docx('two'))
    ok(path.basename(w1.file || '') === 'Standup-summary.docx' && path.basename(w2.file || '') === 'Standup-summary 2.docx' && !w2.kept, 'saved as Word: the second beside its own note, not as an update of the first', { w1, w2 })
    const w3 = await put('/meetings/d2/export?format=docx', await docx('two again'))
    ok(w3.file === w2.file && fs.readdirSync(at).filter((f) => f.endsWith('.docx')).length === 2, 'and again: over its own', w3)
    const g1 = await put('/meetings/d1/export?format=smart-docx', await docx('smart one')), g2 = await put('/meetings/d2/export?format=smart-docx', await docx('smart two'))
    ok(path.basename(g1.file || '') === 'Standup Smart Summary.docx' && path.basename(g2.file || '') === 'Standup Smart Summary 2.docx', 'their Smart Summaries: two files', { g1, g2 })
    // Two pairs of meetings from the same day, each pair's Smart Summary together.
    const pair = async (ids, word) => put(`/meetings/many/keep?format=docx&smart=1&ids=${ids}`, await docx(word))
    const t1 = await pair('m1,m2', 'pair one'), t2 = await pair('m2,m3', 'pair two'), t3 = await pair('m2,m3', 'pair two, again')
    ok(t1.file && t2.file && t1.file !== t2.file && t3.file === t2.file, 'the Smart Summaries of two different pairs from one day: two files, each saved again over its own', [t1, t2, t3])
    fs.appendFileSync(t1.file, 'mine')
    const was = fs.readFileSync(t1.file)
    const t4 = await pair('m1,m2', 'pair one, again')
    ok(t4.file !== t1.file && fs.readFileSync(t1.file).equals(was), 'one you changed since isn\'t written over', t4)
  })

  await part('one of two deleted', async () => {
    const at = folderOf(24)
    const [f1, f2] = [path.join(at, 'Handover-summary 2.md'), path.join(at, 'Handover-summary.md')]
    // (h1's record still naming the file that has h2's words, as an earlier version left it.)
    const meta = path.join(kit2.data, 'meetings', 'h1', 'meeting.json')
    fs.writeFileSync(meta, JSON.stringify({ ...JSON.parse(read(meta)), savedFiles: [f2, f1] }))
    await kit2.app('/meetings/h1', null, 'DELETE')
    ok(await until(() => prop(read(f1), 'bridge_deleted'), 10000) && !prop(read(f2), 'bridge_deleted'), 'a meeting deleted: its note says so, the other meeting\'s doesn\'t', { one: read(f1), other: read(f2) })
  })
} finally {
  kit2.stop()
}
process.exit(done().fail ? 1 : 0)
