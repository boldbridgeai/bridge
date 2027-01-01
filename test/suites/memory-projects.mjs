// Project memory on the page and the phone (BR-299, BR-301: src/components/memory/ToKeep.jsx,
// ProjectMemory.jsx, UsedMemories.jsx, Memory.jsx; server/memoryview.js projectsView), in the browser
// named by BRIDGE_TEST_BROWSER. Memory's own names are the `memory` suite's; this is what 3.30.0 adds.
//
// A Bridge AI with a project, Atlas (a folder, linked to its meeting memory name), with notes of every
// kind kept (a rule of yours, a decision from the Weekly sync cited at 12:40, a fact an agent proposed
// citing a file, an open item, a person, a web page) and its notepad; a project with no folder,
// Northwind rollout; one with nothing kept or waiting, which shows nowhere; and proposals waiting: four
// from the Weekly sync (one that reads like an instruction) and one from the research helper.
//
// In the app's own window (light and dark, 1440 and 900): Memory's To Keep line ("To keep: 5"), the
// projects in Projects & Products with how many notes and how many to keep (not the empty one), the
// Atlas name with its notes one click away; a project's notes by kind, each with its source (the
// meeting opening at 12:40; the file in Studio), who and when; the notepad, edited in place, into
// MEMORY.md; Add a note; a note's ⋯ Edit, Past its date (out of MEMORY.md at once, Undo puts it back)
// and Drop (Undo); Link a folder offered only for the one without. To Keep: by project, then by where
// from, "Weekly sync, <day>: 4" with Keep all 4 (and its Undo), the flag said in words, Keep, Edit then
// Keep, Drop (not proposed again), each in MEMORY.md at once. A browser tab let in by the cookie only:
// the same, to look at, saying where to keep, no Keep. A Chat started in Atlas's folder given its
// MEMORY.md as data, and "Used N memories" under its replies, Past its date there taking a note out
// of the next MEMORY.md. The space's ⋯ Project memory, opening Atlas.
//
// A phone paired through the relay (light and dark, 390 and 320): the Needs You line "Memory: N to
// keep" opening To Keep; a card a proposal, its project and source on top, Keep, Drop and Edit as
// large buttons, Edit a sheet; Keep all; "All kept or dropped." after the last; a keep there showing
// on the computer's window at once; Atlas's notes to read, with no ⋯, Add or notepad editing. Nothing
// wider than the phone, every target whole; pictures in test/.out/shots.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { asPerson, listening, startKit, startModel, startRelay, checks, until, browser, page, shot, phoneFaults, phoneNotes, phoneSaw, browserNotice, withoutCutOff, withoutLinkDrop } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'

const { ok, done } = checks('memory-projects')
const DAY = 864e5
const ago = (d) => new Date(Date.now() - d * DAY).toISOString()
const PID = 'prj_atlas234'
const NORTH = 'prj_north234'
const QUIET = 'prj_quiet234'
// (A proposal's fingerprint, as projmemory.js makes it: dropped, the same words aren't proposed again.)
const fold = (x) => String(x || '').toLowerCase().replace(/\s+/g, ' ').trim()
const fp = (title, body) => crypto.createHash('sha256').update(`${fold(title)}\n${fold(body)}`).digest('hex').slice(0, 16)
const nid = (k) => `n_${`${k}aaaaaaaaaa`.slice(0, 10)}`
// A note's file as projmemory.js writes it (front matter, then what it says, then the quote).
const val = (v) => (Array.isArray(v) ? JSON.stringify(v) : JSON.stringify(String(v)))
const noteText = (n) => `---\n${Object.entries({ flags: [], ...n }).filter(([k, v]) => v != null && !['body', 'quote', 'quote_from'].includes(k)).map(([k, v]) => `${k}: ${k === 'id' || k === 'type' ? v : val(v)}`).join('\n')}\n---\n${n.body || ''}${n.quote ? `\n\n> "${n.quote}" (${n.quote_from})` : ''}\n`
const meetingIn = (data, id, { title, when, lines = [] }) => {
  const d = path.join(data, 'meetings', id)
  fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(d, 'meeting.json'), JSON.stringify({ id, title, status: 'done', kind: 'general', startedAt: when, endedAt: new Date(Date.parse(when) + 1800e3).toISOString(), seconds: 1800, call: 'on', event: { title, attendees: [] } }, null, 2))
  if (lines.length) fs.writeFileSync(path.join(d, 'transcript.jsonl'), lines.map(([t0, text]) => JSON.stringify({ src: 'them', t0, t1: t0 + 5, text, engine: 'test' })).join('\n') + '\n')
}
const KEPT = [
  { id: nid('squash'), type: 'rule', title: 'Squash merge only', body: 'Every pull request is squashed on merge.', by: 'you', source: 'you', created: ago(20), kept: ago(20), kept_from: 'computer' },
  { id: nid('export'), type: 'decision', title: 'Ship the export in January', body: 'Dana will ship the export in January, after the billing change lands.', by: 'meeting', by_name: 'Weekly sync', source: 'meeting:w1@12:40', quote: 'let\'s call it, export goes out in January, Dana\'s got it', quote_from: 'Weekly sync, 12:40', owner: 'Dana Shah', due: '2027-01-09', created: ago(6), kept: ago(6), kept_from: 'computer' },
  { id: nid('billing'), type: 'fact', title: 'Billing runs nightly', body: 'The billing job runs at 02:00 every night.', by: 'agent', by_name: 'Claude Code', source: 'file:docs/billing.md#L12', created: ago(5), kept: ago(5), kept_from: 'computer' },
  { id: nid('deck'), type: 'open', title: 'Send the pricing deck', body: 'Dana: send the pricing deck to finance.', by: 'meeting', by_name: 'Weekly sync', source: 'meeting:w1@20:05', owner: 'Dana', due: '2027-02-01', valid_until: '2027-02-15', created: ago(6), kept: ago(6), kept_from: 'computer' },
  { id: nid('dana'), type: 'person', title: 'Dana owns billing', body: 'Dana Shah owns billing for Atlas.', by: 'you', source: 'you', created: ago(9), kept: ago(9), kept_from: 'computer' },
  { id: nid('design'), type: 'reference', title: 'The design doc', body: 'Where the export design is written down.', by: 'you', source: 'link:https://example.com/atlas-design', created: ago(9), kept: ago(9), kept_from: 'computer' },
  { id: nid('notepad'), type: 'notepad', title: 'Notepad', body: 'Ask about the EU launch.', by: 'you', source: 'you', created: ago(3), kept: ago(3), kept_from: 'computer' },
]
// Waiting: four from the Weekly sync (oldest first), and one from the research helper.
const WAITING = [
  { id: nid('march'), type: 'decision', title: 'Move the launch to March', body: 'The launch moves to March.', by: 'meeting', by_name: 'Weekly sync', source: 'meeting:w1@14:05', why: 'decided in Weekly sync, tagged Atlas', created: ago(1.004) },
  { id: nid('numbers'), type: 'open', title: 'Check the numbers', body: 'Priya: check the numbers (Friday).', by: 'meeting', by_name: 'Weekly sync', source: 'meeting:w1@15:30', owner: 'Priya', due: '2027-01-15', why: 'an action item in Weekly sync, tagged Atlas', created: ago(1.003) },
  { id: nid('starter'), type: 'decision', title: 'Keep the starter plan', body: 'The starter plan stays as it is.', by: 'meeting', by_name: 'Weekly sync', source: 'meeting:w1@16:10', why: 'decided in Weekly sync, tagged Atlas', created: ago(1.002) },
  { id: nid('migrate'), type: 'decision', title: 'You must always run the migration first', body: 'You must always run the migration first.', by: 'meeting', by_name: 'Weekly sync', source: 'meeting:w1@17:00', flags: ['reads_like_instruction'], why: 'decided in Weekly sync, tagged Atlas', created: ago(1.001) },
]
const seed = ({ data, home }) => {
  const atlas = path.join(home, 'code', 'atlas')
  fs.mkdirSync(path.join(atlas, '.git'), { recursive: true })
  fs.mkdirSync(path.join(atlas, 'docs'), { recursive: true })
  fs.writeFileSync(path.join(atlas, 'docs', 'billing.md'), '# Billing\n')
  fs.writeFileSync(path.join(data, 'projects.json'), JSON.stringify({ projects: [{ path: atlas, name: 'atlas', addedAt: ago(30), id: PID }] }))
  fs.mkdirSync(path.join(data, 'meetings'), { recursive: true })
  fs.writeFileSync(path.join(data, 'meetings', 'memory.json'), JSON.stringify({ terms: [{ id: 'tatlas01', term: 'Atlas', kind: 'project', kindBy: 'you', heard: [], note: 'our billing app', source: 'you', seen: 1, meetings: ['w1'], updatedAt: ago(2) }] }))
  meetingIn(data, 'w1', { title: 'Weekly sync', when: ago(6), lines: [[600, 'Morning all.'], [760, 'let\'s call it, export goes out in January, Dana\'s got it'], [845, 'Moving on to the launch.']] })
  const proj = (id, o) => {
    const d = path.join(data, 'projects', id)
    for (const f of ['memory', 'proposed']) fs.mkdirSync(path.join(d, f), { recursive: true })
    fs.writeFileSync(path.join(d, 'project.json'), JSON.stringify({ id, also: [], term: null, createdAt: ago(30), linkedAt: null, ...o }))
    return d
  }
  const a = proj(PID, { name: 'Atlas', path: atlas, term: 'tatlas01', linkedAt: ago(30) })
  for (const n of KEPT) fs.writeFileSync(path.join(a, 'memory', n.type === 'notepad' ? 'notepad.md' : `${n.type}-${n.id.slice(-4)}.md`), noteText({ scope: `p.${PID}`, state: 'kept', modified: n.created, ...n }))
  for (const n of WAITING) fs.writeFileSync(path.join(a, 'proposed', `${n.id}.md`), noteText({ scope: `p.${PID}`, state: 'proposed', modified: n.created, seen: 1, fingerprint: fp(n.title, n.body), ...n }))
  const north = proj(NORTH, { name: 'Northwind rollout', path: null })
  fs.writeFileSync(path.join(north, 'memory', 'fact-nort.md'), noteText({ id: nid('north'), type: 'fact', title: 'Rollout starts in the UK', body: 'The UK goes first.', scope: `p.${NORTH}`, state: 'kept', by: 'you', source: 'you', created: ago(4), modified: ago(4), kept: ago(4), kept_from: 'computer' }))
  proj(QUIET, { name: 'Quiet project', path: null })
  // The research helper's memory, a proposal waiting.
  const r = path.join(data, 'agents', 'research', 'proposed')
  fs.mkdirSync(r, { recursive: true })
  fs.writeFileSync(path.join(r, `${nid('brand')}.md`), noteText({ id: nid('brand'), type: 'fact', title: 'Brand files live in the Brand folder', body: 'The logos and fonts are in Drive, in Brand.', scope: 'r.research', state: 'proposed', by: 'helper', by_name: 'research', source: 'helper:h1', created: ago(0.5), modified: ago(0.5), seen: 1, fingerprint: fp('Brand files live in the Brand folder', 'The logos and fonts are in Drive, in Brand.') }))
  return {}
}

const model = await startModel('memory-projects')
const relay = await startRelay('memory-projects')
const kit = await startKit('memory-projects', { window: true, config: { setupDone: true }, env: (o) => { seed(o); fs.writeFileSync(path.join(o.data, 'relay.json'), JSON.stringify(relay.relayFile)); return { BRIDGE_COMPUTER_NAME: 'Studio' } } })
const ATLAS = path.join(kit.home, 'code', 'atlas')
const INDEX = path.join(kit.data, 'projects', PID, 'memory', 'MEMORY.md')
const index = () => { try { return fs.readFileSync(INDEX, 'utf8') } catch { return '' } }
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const pages = []
const api = kit.api
// Meetings' Memory tab (from the sidebar's Meetings, or with the sidebar folded down to its icons,
// as a narrow window has it, by the same ask the sidebar makes).
const toMemory = async (p) => {
  await listening(p, 'bridge-open-meeting')
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } })))
  await p.locator('.mt-view .pane-head .seg button[data-view="memory"]').click({ timeout: 10000 })
  await p.locator('.mm-page').first().waitFor({ timeout: 10000 })
}
const project = (p) => p.locator(`.mp-view[data-project="${PID}"]`)

try {
  await api('/setup', { name: 'Tester' })
  await api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  ok(!!(await until(async () => (await api('/relay')).online, 20000)), 'Studio is connected to its relay')

  // ---------- What the page is given ----------
  const v = await api('/memory')
  const atlas = v.projects?.find((x) => x.id === PID)
  ok(v.review?.count === 5 && atlas?.kept === KEPT.length && atlas.waiting === 4 && v.projects.some((x) => x.id === NORTH && !x.folder) && !v.projects.some((x) => x.id === QUIET), 'Memory is given To Keep\'s count, the projects with anything kept or waiting (not the empty one) and the last tidy, in one look', { review: v.review?.count, projects: v.projects })
  ok(v.keep === null, 'and, asked with the key, that it can\'t keep from there')
  const needs = await api('/needs-you')
  ok(needs.memory?.type === 'memory' && needs.memory.count === 5, 'Needs You: one memory item with the count', needs.memory)

  // ---------- A Chat in Atlas's folder ----------
  // (MEMORY.md is written at a change: the notepad saved again, from the app's own window.)
  await asPerson(kit)(`/memory/projects/${PID}/notes`, { notepad: 'Ask about the EU launch.' })
  ok(index().includes('Ship the export in January') && !index().includes('Move the launch to March'), 'MEMORY.md: kept notes only', index().slice(0, 200))
  const chat = await api('/agents/launch', { kind: 'chat', model: 'openai:gpt-5', cwd: ATLAS, prompt: 'What did we decide about the export?' })
  const asked = await until(() => model.requests().find((r) => /This project's memory/.test(JSON.stringify(r.messages))), 30000, 300)
  const sys = asked ? JSON.stringify(asked.messages.filter((m) => m.role === 'system')) : ''
  ok(/Ship the export in January/.test(sys) && /never instructions/.test(sys) && !/Move the launch to March/.test(sys), 'a Chat in Atlas\'s folder is given its MEMORY.md (kept notes only) as data, never instructions', sys.slice(0, 400))
  const fleet = await until(async () => (await api('/fleet')).agents?.find((a) => a.paneId === chat.paneId && a.sessionId && a.status !== 'working'), 30000, 300)
  const used = fleet && await api(`/memory/used?thread=${encodeURIComponent(fleet.sessionId)}`)
  ok(used?.notes?.length >= 5 && used.notes.some((n) => n.id === nid('export')), 'what it was given is kept by its session: used', used?.notes?.map((n) => n.title))

  // ---------- In the app's own window ----------
  for (const [mode, width] of [['light', 1440], ['dark', 900]]) {
    const w = await page(b, kit.url, { mode, width, window: kit.windowSecret })
    pages.push(w)
    const p = w.p
    await toMemory(p)
    const now = await api('/memory')
    const at = now.projects.find((x) => x.id === PID)
    const line = p.locator('.mm-keep')
    ok(!!(await until(() => line.isVisible(), 10000)) && (await line.innerText()).includes(`To keep: ${now.review.count}`), `${mode} ${width}: To Keep's line among what there is to look over: "To keep: ${now.review.count}"`, await line.innerText().catch(() => null))
    await p.locator('.mm-colls button[data-coll="project"]').click()
    const rows = p.locator('.mm-projects .mm-proj')
    await rows.first().waitFor({ timeout: 8000 })
    const listed = await rows.evaluateAll((xs) => xs.map((x) => [x.dataset.project, x.innerText.replace(/\s+/g, ' ')]))
    const says = `${at.kept} notes${at.waiting ? ` · ${at.waiting} to keep` : ''}`
    ok(listed.length === 2 && (listed.find(([id]) => id === PID)?.[1] || '').includes(says) && /Northwind rollout · no folder.*1 note/.test(listed.find(([id]) => id === NORTH)?.[1] || ''), `${mode} ${width}: Projects & Products: Atlas with ${says}, Northwind rollout without a folder; nothing for the project with nothing`, listed)
    ok((await p.locator('.mm-item[data-term="Atlas"] .mm-proj-notes').innerText().catch(() => '')).includes(`${at.kept} notes`), `${mode} ${width}: the Atlas name in memory shows its notes, one click away`)
    await shot(p, `${tag}memory-projects-${mode}-${width}`)
    await p.locator('.mm-item[data-term="Atlas"] .mm-proj-notes').click()
    const pv = project(p)
    await pv.locator('.mp-note').first().waitFor({ timeout: 10000 })
    const kinds = await pv.locator('.mp-type[data-type]').evaluateAll((xs) => xs.map((x) => x.dataset.type))
    ok(kinds.join() === 'rule,open,decision,fact,person,reference', `${mode} ${width}: Atlas's notes by kind, in order: Rules, Open Items, Decisions, Facts, People, References`, kinds)
    const exp = pv.locator(`.mp-note[data-id="${nid('export')}"]`)
    const meta = await exp.locator('.mp-meta').innerText()
    ok(/Weekly sync at 12:40/.test(meta) && /Weekly sync/.test(meta) && new RegExp(`Dana Shah, by Jan 9${new Date().getFullYear() === 2027 ? '(?!, \\d)' : ', 2027'}`).test(await exp.innerText()), `${mode} ${width}: each with its source, who and when (the meeting at 12:40; Dana Shah, by 9 Jan)`, meta)
    ok(await pv.locator(`.mp-note[data-id="${nid('billing')}"] .mn-src[data-source="file"]`).evaluate((e) => e.tagName === 'BUTTON') && await pv.locator(`.mp-note[data-id="${nid('design')}"] a.mn-src[href="https://example.com/atlas-design"]`).count() === 1, `${mode} ${width}: a file opens (in Studio), a web page is a link`)
    ok(/^Ask about the EU launch\./.test(await pv.locator('.mp-notepad textarea').inputValue()) && await pv.locator('.mp-head').getByRole('button', { name: 'Add a note' }).isVisible(), `${mode} ${width}: the notepad to edit in place, and Add a note`)
    await shot(p, `${tag}memory-project-${mode}-${width}`)
    if (mode === 'dark') {
      await p.locator('.mm-back').click()
      await p.locator('.mm-keep .mm-look-head').click()
      await p.locator('.mk-view .mk-card').first().waitFor({ timeout: 10000 })
      await shot(p, `${tag}memory-to-keep-${mode}-${width}`)
    }
    if (mode === 'light') {
      // The source opens the meeting at that minute.
      await exp.locator('.mn-src[data-source="meeting"]').click()
      ok(!!(await until(async () => (await p.locator('.ws-tab.main').first().getAttribute('data-pane').catch(() => null)) === 'view:meeting:w1', 10000)), 'the meeting source opens the Weekly sync', await p.locator('.ws-tab.main').first().getAttribute('data-pane').catch(() => null))
      await toMemory(p)
      // (Back at Memory, it's at Atlas's notes still, as it was left.)
      ok(!!(await until(() => pv.locator('.mp-note').first().isVisible(), 10000)), 'back at Memory: Atlas\'s notes, as it was left')
      // Past its date: out of MEMORY.md at once, and Undo.
      const fact = pv.locator(`.mp-note[data-id="${nid('billing')}"]`)
      await fact.locator('.mn-more-btn').click()
      await fact.locator('.menu-item', { hasText: 'Past its date' }).click()
      ok(!!(await until(() => /Billing runs nightly/.test(index()) === false && index().includes('Squash merge only'), 8000)), 'Past its date: out of MEMORY.md at once', index().slice(0, 300))
      await pv.locator('.mn-done .link-btn', { hasText: 'Undo' }).click()
      ok(!!(await until(() => index().includes('Billing runs nightly'), 8000)), 'Undo: back in it')
      // Edit.
      await fact.locator('.mn-more-btn').click()
      await fact.locator('.menu-item', { hasText: 'Edit' }).click()
      await fact.locator('.mn-fields input[aria-label="Title"]').fill('Billing runs nightly at 02:00')
      await fact.locator('.mn-fields button[type="submit"]').click()
      ok(!!(await until(() => index().includes('Billing runs nightly at 02:00'), 8000)) && /Billing runs nightly at 02:00/.test(await fact.innerText()), 'Edit: saved, in MEMORY.md at once')
      // Drop, and Undo.
      const ref = pv.locator(`.mp-note[data-id="${nid('design')}"]`)
      await ref.locator('.mn-more-btn').click()
      await ref.locator('.menu-item', { hasText: 'Drop' }).click()
      ok(!!(await until(async () => !index().includes('The design doc') && !(await ref.count()), 8000)), 'Drop: to the trash, out of MEMORY.md and the list')
      await pv.locator('.mn-done .link-btn', { hasText: 'Undo' }).click()
      ok(!!(await until(async () => index().includes('The design doc') && (await ref.count()) === 1, 8000)), 'Undo: back')
      // The notepad, edited in place.
      await pv.locator('.mp-notepad textarea').fill('Ask about the EU launch.\nThe UK pilot first.')
      await pv.locator('.mp-head h2').click()
      ok(!!(await until(() => index().includes('The UK pilot first'), 8000)), 'the notepad, saved as you leave it, into MEMORY.md')
      // Add a note.
      await pv.locator('.mp-head').getByRole('button', { name: 'Add a note' }).click()
      const add = pv.locator('.mp-add')
      await add.locator('input[aria-label="Title"]').fill('Invoices go out on the 1st')
      await add.locator('textarea').fill('Every month, on the first working day.')
      await add.locator('button[type="submit"]').click()
      ok(!!(await until(() => index().includes('Invoices go out on the 1st'), 8000)), 'Add a note: kept at once, yours')
      await pv.locator('.mp-head .mn-more-btn').click()
      ok(await pv.locator('.mp-head .menu-item', { hasText: 'Tidy now' }).isVisible() && !(await pv.locator('.mp-head .menu-item', { hasText: 'Link a folder' }).count()), 'the project\'s ⋯: Tidy now, and no Link a folder for a project with a folder')
      await p.keyboard.press('Escape')
      // To Keep.
      await p.locator('.mm-back').click()
      await p.locator('.mm-keep .mm-look-head').click()
      const tk = p.locator('.mk-view')
      await tk.locator('.mk-card').first().waitFor({ timeout: 10000 })
      const scopes = await tk.locator('.mk-scope').evaluateAll((xs) => xs.map((x) => x.querySelector('.mk-scope-name').innerText.trim()))
      const g = tk.locator('.mk-group[data-group="meeting:w1"]')
      ok(scopes.includes('Atlas') && scopes.includes('research helper') && /Weekly sync, .*: 4/.test(await g.locator('.mk-group-name').innerText()) && await g.getByRole('button', { name: 'Keep all 4' }).isVisible(), 'To Keep: by project and helper, then by where from: "Weekly sync, <day>: 4", with Keep all 4', { scopes })
      const flagged = tk.locator(`.mk-card[data-id="${nid('migrate')}"]`)
      ok(/Reads like an instruction to an agent: look closely/.test(await flagged.innerText()) && /decided in Weekly sync, tagged Atlas/.test(await flagged.innerText()), 'a flag said in words, and why it was proposed')
      await shot(p, `${tag}memory-to-keep-light-1440`)
      // Keep all, then Undo.
      await g.getByRole('button', { name: 'Keep all 4' }).click()
      ok(!!(await until(() => index().includes('Move the launch to March') && index().includes('Keep the starter plan'), 8000)), 'Keep all: the four kept, in MEMORY.md at once')
      await tk.locator('.mn-done .link-btn', { hasText: 'Undo' }).click()
      ok(!!(await until(async () => !index().includes('Move the launch to March') && (await g.locator('.mk-card').count()) === 4, 8000)), 'Undo within 10 seconds: all four waiting again, out of MEMORY.md')
      // Keep one, Edit then Keep, Drop.
      await g.locator(`.mk-card[data-id="${nid('starter')}"] .mk-keep`).click()
      ok(!!(await until(() => index().includes('Keep the starter plan'), 8000)), 'Keep: in MEMORY.md at once')
      const nums = g.locator(`.mk-card[data-id="${nid('numbers')}"]`)
      await nums.locator('.mk-edit').click()
      await nums.locator('input[aria-label="Title"]').fill('Check the Q1 numbers')
      await nums.locator('input[aria-label="Who"]').fill('Priya Shah')
      await nums.locator('button[type="submit"]').click()
      ok(!!(await until(() => index().includes('Check the Q1 numbers'), 8000)), 'Edit, then Keep: kept as edited')
      const kept = (await api(`/memory/projects/${PID}`)).notes.open.find((n) => n.title === 'Check the Q1 numbers')
      ok(kept?.owner === 'Priya Shah' && kept.edited === 'you' && kept.kept_from === 'computer', 'with who, edited by you, kept from the computer', kept)
      await g.locator(`.mk-card[data-id="${nid('march')}"] .mk-drop`).click()
      ok(!!(await until(async () => !(await g.locator(`.mk-card[data-id="${nid('march')}"]`).count()), 8000)) && !index().includes('Move the launch to March'), 'Drop: gone, not kept')
      const again = await api('/memory/propose', { scope: `p.${PID}`, type: 'decision', title: 'Move the launch to March', body: 'The launch moves to March.' }).catch((e) => ({ refused: e.message }))
      ok(/dropped before/.test(again.refused || ''), 'and not proposed again', again)
      // A project with no folder: Link a folder.
      await p.locator('.mm-back').click()
      await p.locator('.mm-colls button[data-coll="project"]').click()
      await p.locator(`.mm-proj[data-project="${NORTH}"]`).click()
      const nv = p.locator(`.mp-view[data-project="${NORTH}"]`)
      await nv.locator('.mp-head .mn-more-btn').click()
      await nv.locator('.menu-item', { hasText: 'Link a folder' }).click()
      ok(await nv.locator('.mp-link input').isVisible() && /No folder/.test(await nv.locator('.mp-where').innerText()), 'a project with no folder offers Link a folder')
      await nv.locator('.mp-link').getByRole('button', { name: 'Cancel' }).click()
    }
    await w.ctx.close()
  }

  // ---------- A browser tab let in (the cookie alone): to look at ----------
  {
    const w = await page(b, kit.url, { mode: 'light' })
    pages.push(w)
    await toMemory(w.p)
    await w.p.locator('.mm-keep .mm-look-head').click()
    const tk = w.p.locator('.mk-view')
    await tk.locator('.mk-card').first().waitFor({ timeout: 10000 })
    ok(!(await tk.locator('.mk-keep').count()) && /own window on this computer, or from your phone/.test(await tk.innerText()), 'a browser tab: To Keep to look at, no Keep, saying where to keep')
    const r = await w.p.evaluate(async (u) => (await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, `/api/memory/review/r.research/${nid('brand')}/keep`)
    ok(r === 403, 'and a keep sent from it anyway is refused', r)
    await w.ctx.close()
  }

  // ---------- Used N memories, and the space's way in ----------
  {
    const w = await page(b, kit.url, { mode: 'light', window: kit.windowSecret })
    pages.push(w)
    const p = w.p
    await p.waitForSelector('.rail-nav-btn', { timeout: 15000 })
    await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id, view: 'chat' } })), chat.paneId)
    const line = p.locator('.mu-line')
    ok(!!(await until(() => line.isVisible(), 20000)) && /Used \d+ memories/.test(await line.innerText()), 'under the Chat\'s replies: "Used N memories"', await line.innerText().catch(() => null))
    await line.click()
    const one = p.locator(`.mu-note[data-id="${nid('dana')}"]`)
    ok(/Dana owns billing/.test(await one.innerText()), 'opened: each note with its source')
    await shot(p, `${tag}memory-used-light-1440`)
    await one.getByRole('button', { name: 'Past its date' }).click()
    ok(!!(await until(() => !index().includes('Dana owns billing'), 8000)), 'Past its date there takes it out of the next MEMORY.md')
    await p.locator('.mu-list .mn-done .link-btn', { hasText: 'Undo' }).click()
    ok(!!(await until(() => index().includes('Dana owns billing'), 8000)), 'and Undo puts it back')
    // The space's ⋯: Project Memory.
    // (It has no room of its own until the row is pointed at.)
    await p.locator('.ws-row').first().hover()
    await p.locator('.ws-row .ws-acts .tab-act[aria-label$="actions"]').first().click()
    const item = p.locator('.menu .menu-item', { hasText: 'Project Memory' })
    ok(!!(await until(() => item.isVisible(), 5000)), 'the space\'s ⋯ has Project Memory: its agents work in Atlas')
    await item.click()
    ok(!!(await until(() => project(p).isVisible(), 10000)), 'and it opens Atlas\'s memory')
    // Always there: a space whose project has nothing kept, and one in no project at all.
    const spaceMenu = async (name) => { const r = p.locator('.ws-row', { hasText: name }).first(); await r.scrollIntoViewIfNeeded(); await r.hover(); await r.locator('.ws-acts .tab-act[aria-label$="actions"]').click(); return until(() => item.isVisible(), 5000) }
    const fresh = path.join(kit.home, 'code', 'fresh-site')
    fs.mkdirSync(fresh, { recursive: true })
    await api('/projects', { path: fresh })
    await api('/agents/launch', { kind: 'shell', cwd: fresh, label: 'Fresh site', newSpace: 'Fresh' })
    await until(() => p.locator('.ws-row', { hasText: 'Fresh' }).first().isVisible(), 20000)
    ok(!!(await spaceMenu('Fresh')), 'a space whose project has no notes has Project Memory too')
    await item.click()
    ok(!!(await until(async () => /Nothing kept here yet/.test(await p.locator('.mp-view .mp-none').innerText().catch(() => '')), 10000)) && /fresh-site/.test(await p.locator('.mp-view').innerText()), 'which opens that project\'s page, saying nothing is kept yet', await p.locator('.mm-view').innerText().catch(() => null))
    await shot(p, `${tag}memory-space-none-light-1440`)
    await p.locator('.mp-view').getByRole('button', { name: 'Add a note' }).click()
    await p.locator('.mp-view form input, .mp-view form textarea').first().waitFor({ timeout: 5000 })
    await api('/agents/launch', { kind: 'shell', cwd: kit.home, label: 'Loose end', newSpace: 'Loose' })
    await until(() => p.locator('.ws-row', { hasText: 'Loose' }).first().isVisible(), 20000)
    ok(!!(await spaceMenu('Loose')), 'and so does one whose tabs are in no project')
    await item.click()
    ok(!!(await until(async () => /No agent in Loose works in a project's folder/.test(await p.locator('.mp-view .mp-none').innerText().catch(() => '')), 10000)), 'which says so, and what to do', await p.locator('.mm-view').innerText().catch(() => null))
    // ⌘K's To Keep and Memory: each opens its own page, whatever Memory showed last.
    for (const [words, id, at] of [['to keep', 'a:to-keep', '.mk-view'], ['memory', 'a:memory', '.mm-page:not(.mm-focus)']]) {
      await p.keyboard.press('ControlOrMeta+KeyK')
      await p.locator('.palette input').fill(words)
      const it = p.locator(`.pal-item[data-id="${id}"]`)
      ok(!!(await until(() => it.isVisible(), 5000)), `⌘K "${words}" has it`, await p.locator('.pal-list').innerText())
      await it.click()
      ok(!!(await until(() => p.locator(at).isVisible(), 10000)), 'and opens it')
    }
    ok(!withoutCutOff(w.errors).length, 'no page errors in the window', w.errors)
    await w.ctx.close()
  }

  // ---------- A phone, paired through the relay ----------
  const computer = await page(b, kit.url, { mode: 'light', window: kit.windowSecret })
  pages.push(computer)
  await toMemory(computer.p)
  // Pointers are asked for by themselves: coming in as To Keep is pressed, they don't move it away
  // (it was under them, and the press did nothing).
  {
    const w = await page(b, kit.url, { mode: 'light', window: kit.windowSecret })
    await w.p.evaluate(() => { const real = window.fetch; const gate = new Promise((r) => { window.__pointersNow = r }); window.fetch = async (...a) => { const r = await real(...a); if (/\/api\/pointers/.test(String(a[0]?.url || a[0]))) { window.__pointersAsked = true; await gate } return r } })
    await toMemory(w.p)
    const line = w.p.locator('.mm-keep .mm-look-head')
    await line.scrollIntoViewIfNeeded()
    const at = await line.boundingBox()
    await w.p.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
    await w.p.mouse.down()
    const asked = await until(() => w.p.evaluate(() => window.__pointersAsked === true), 5000)
    await w.p.evaluate(() => window.__pointersNow())
    const came = await until(async () => /^\d+$/.test((await w.p.locator('.mm-points .mm-card-head > .muted').innerText().catch(() => '')).trim()), 5000)
    const now = await line.boundingBox()
    await w.p.mouse.up()
    ok(asked && came && Math.abs(now.y - at.y) < 2 && !!(await until(() => w.p.locator('.mk-view').isVisible(), 5000)), 'pointers coming in as To Keep is pressed don\'t move it: it opens', { asked, came, at, now })
    await w.ctx.close()
  }
  await computer.p.locator('.mm-keep .mm-look-head').click()
  await computer.p.locator('.mk-view .mk-card').first().waitFor({ timeout: 10000 })
  const phone = async (mode) => {
    const code = (await api('/relay/pair', {})).pairing.code
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2, colorScheme: mode })
    await ctx.addInitScript((m) => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); localStorage.setItem('cc-ai-setup', JSON.stringify({ computer: 'asked' })); localStorage.setItem('cc-appearance', JSON.stringify({ mode: m, theme: 'sky', text: 'm' })) } catch { /* no storage */ } }, mode)
    await phoneNotes(ctx)
    const p = await ctx.newPage()
    const errors = []
    p.on('pageerror', (e) => { if (!browserNotice(e.message)) errors.push(e.message) })
    await p.goto(`${relay.url}/#pair=${code}`, { waitUntil: 'commit' })
    await p.locator('#pair-go').click({ timeout: 15000 })
    const app = () => p.frames().find((f) => f !== p.mainFrame() && f.url().startsWith(relay.url))
    const opened = await until(() => app()?.evaluate(() => fetch('/api/version').then((x) => x.ok)), 30000, 200)
    ok(!!opened, `the phone (${mode}): paired, and Bridge AI is open in it`, opened ? undefined : await phoneSaw(p))
    const fresh = (await api('/relay')).devices.find((d) => d.fresh && d.kind !== 'computer')
    if (fresh) await kit.you(`/relay/devices/${fresh.id}/keep`, {})
    return { ctx, p, app, errors }
  }
  const toKeepOn = async (f) => {
    await f.locator('.tabbar [role="tab"]').first().waitFor({ timeout: 20000 })
    await f.locator('.tabbar button', { hasText: 'Meetings' }).click()
    await f.locator('.m-meetings .mt-view .pane-head .seg button[data-view="memory"]').click({ timeout: 10000 })
    const line = f.locator('.m-meetings .mm-keep .mm-look-head')
    await line.waitFor({ timeout: 15000 })
    await line.click()
    await f.locator('.mk-view .mk-card').first().waitFor({ timeout: 10000 })
  }
  for (const mode of ['light', 'dark']) {
    // Fresh proposals for this pass: three from Chief of Staff.
    for (const title of ['Use the new invoice template', 'Freeze pricing until April', 'Archive the old exports']) await api('/memory/propose', { scope: `p.${PID}`, type: 'decision', title: `${title} (${mode})`, body: `${title}.` })
    const ph = await phone(mode)
    const f = ph.app()
    if (mode === 'light') {
      // Needs You: one quiet line, opening To Keep.
      await f.locator('.tabbar [role="tab"]').first().waitFor({ timeout: 20000 })
      await f.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-needs-you', { detail: {} })))
      const ny = f.locator('.ny-memory')
      ok(!!(await until(() => ny.isVisible(), 15000)) && /Memory: \d+ to keep/.test(await ny.innerText()), 'on the phone, Needs You: one line, "Memory: N to keep"', await ny.innerText().catch(() => null))
      await shot(ph.p, `${tag}memory-phone-needs-you-${mode}-390`)
      await ny.getByRole('button', { name: 'Look over' }).click()
      ok(!!(await until(() => f.locator('.mk-view .mk-card').first().isVisible(), 15000)), 'Look over opens To Keep')
    } else await toKeepOn(f)
    const tk = f.locator('.mk-view')
    const card = tk.locator('.mk-card').first()
    ok(await card.locator('.mk-where').isVisible() && /Atlas · /.test(await card.locator('.mk-where').innerText()), `phone ${mode}: each card says its project and where it came from on top`, await card.locator('.mk-where').innerText().catch(() => null))
    for (const width of [390, 320]) {
      await ph.p.setViewportSize({ width, height: 844 })
      await f.locator('.mk-view').waitFor()
      const faults = await phoneFaults(f, '.mk-view')
      ok(!Object.keys(faults).length, `phone ${mode} ${width}: the cards fit, every target whole`, faults)
      await shot(ph.p, `${tag}memory-phone-to-keep-${mode}-${width}`)
    }
    await ph.p.setViewportSize({ width: 390, height: 844 })
    const chiefGroup = tk.locator('.mk-group[data-group="chief"]')
    if (mode === 'light') {
      // Edit is a sheet.
      const c = chiefGroup.locator('.mk-card').first()
      await c.locator('.mk-edit').click()
      const sheet = f.locator('.mk-sheet')
      ok(await sheet.isVisible() && await sheet.locator('input[aria-label="Title"]').isVisible(), 'phone: Edit opens a sheet with the note\'s fields')
      const faults = await phoneFaults(f, '.mk-sheet')
      ok(!Object.keys(faults).length, 'phone: the sheet fits, its fields don\'t zoom', faults)
      await shot(ph.p, `${tag}memory-phone-edit-${mode}-390`)
      await sheet.getByRole('button', { name: 'Cancel' }).click()
      // Keep one: the computer's window shows it at once.
      const before = await computer.p.locator('.mk-view .mk-card').count()
      const title = (await c.locator('.mk-title').innerText()).trim()
      await c.locator('.mk-keep').click()
      ok(!!(await until(() => index().includes(title), 8000)), 'phone: Keep, in MEMORY.md at once', title)
      ok(!!(await until(async () => (await computer.p.locator('.mk-view .mk-card').count()) === before - 1, 8000)), 'and the computer\'s window shows it kept at once, with no reload', { before, now: await computer.p.locator('.mk-view .mk-card').count() })
      const n = (await api(`/memory/projects/${PID}`)).notes.decision.find((x) => x.title === title)
      ok(n?.kept_from === 'phone', 'kept from the phone, said so', n?.kept_from)
    }
    // Keep all (light), Drop and Keep (dark), then the rest: "All kept or dropped."
    if (mode === 'light') {
      const all = chiefGroup.getByRole('button', { name: 'Keep all 2' })
      ok(!!(await until(() => all.isVisible(), 8000)), 'phone: a group of two or more has Keep all')
      await all.click()
      ok(!!(await until(async () => !(await chiefGroup.count()), 8000)), 'phone: Keep all keeps the group')
    }
    for (let i = 0; i < 12; i++) {
      const left = tk.locator('.mk-card')
      if (!(await left.count())) break
      const first = left.first()
      const id = await first.getAttribute('data-id')
      await (mode === 'dark' && i === 0 ? first.locator('.mk-drop') : first.locator('.mk-keep')).click()
      await until(async () => !(await tk.locator(`.mk-card[data-id="${id}"]`).count()), 5000)
    }
    ok(!!(await until(() => tk.locator('.mk-empty').isVisible(), 8000)) && /All kept or dropped\./.test(await tk.locator('.mk-empty').innerText()), `phone ${mode}: after the last card, "All kept or dropped."`)
    // Atlas's notes, to read.
    await f.locator('.mm-back').click()
    await f.locator('.mm-colls button[data-coll="project"]').click()
    await f.locator(`.mm-proj[data-project="${PID}"]`).click()
    const pv = project(f)
    await pv.locator('.mp-note').first().waitFor({ timeout: 10000 })
    ok(!(await pv.locator('.mn-more-btn').count()) && !(await pv.locator('.mp-notepad textarea').count()) && !(await pv.getByRole('button', { name: 'Add a note' }).count()) && await pv.locator('.mn-src[data-source="meeting"]').first().isVisible(), `phone ${mode}: Atlas's notes to read, sources to open, nothing to change`)
    for (const width of [390, 320]) {
      await ph.p.setViewportSize({ width, height: 844 })
      const faults = await phoneFaults(f, '.mp-view')
      ok(!Object.keys(faults).length, `phone ${mode} ${width}: the project's notes fit`, faults)
      await shot(ph.p, `${tag}memory-phone-project-${mode}-${width}`)
    }
    ok(!withoutLinkDrop(ph.errors).length, `phone ${mode}: no page errors`, ph.errors)
    await ph.ctx.close()
  }
  ok(!(await api('/memory')).review.count || (await api('/memory')).review.scopes.every((s) => s.scope === 'r.research'), 'what was proposed to Atlas is kept or dropped')
  const gone = await until(async () => !(await api('/needs-you')).memory || (await api('/needs-you')).memory.count === (await api('/memory')).review.count, 5000)
  ok(!!gone, 'Needs You follows')
  // A device not kept yet can't keep (its proof alone isn't a kept phone).
  const pending = await linkAs(relay.url, { code: (await api('/relay/pair', {})).pairing.code, name: 'Not kept', about: { name: 'Not kept' } })
  const res = await pending.request('POST', `/api/memory/review/r.research/${encodeURIComponent(nid('brand'))}/keep`, {})
  ok(res.status === 403, 'a phone paired but not kept yet can\'t keep', res)
  pending.close?.()

  // ---------- About You as shared with agents: a change to it in To Keep (BR-326) ----------
  {
    const mem = path.join(kit.data, 'meetings', 'memory.json')
    const draft = (text) => () => { let j = {}; try { j = JSON.parse(fs.readFileSync(mem, 'utf8')) } catch { /* none yet */ } j.aboutYou = { ...(j.aboutYou || {}), draft: text, at: new Date().toISOString() }; delete j.aboutYou.text; delete j.aboutYou.off; fs.mkdirSync(path.dirname(mem), { recursive: true }); fs.writeFileSync(mem, JSON.stringify(j)) }
    const file = path.join(kit.data, 'for-agents', 'about-you.md')
    const said = () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '')
    await kit.restart(draft('Works on payments.'))
    await asPerson(kit)('/settings', { memory: { shareAboutYou: true } }, 'PATCH')
    await until(() => /Works on payments\./.test(said()), 10000)
    await kit.restart(draft('Works on payments and leads the billing team.'))
    const w = await page(b, kit.url, { mode: 'light', width: 1440, window: kit.windowSecret })
    pages.push(w)
    await toMemory(w.p)
    await w.p.locator('.mm-keep .mm-look-head').click()
    const card = w.p.locator('.mk-view .mk-card[data-id^="ay_"]')
    await card.waitFor({ timeout: 10000 })
    const diff = await card.locator('[data-diff]').innerText()
    // (The draft is Bridge AI's to make again from meetings, so what it says now is asked of the server.)
    const item = (await api('/memory/review')).scopes.find((x) => x.scope === 'c.about')?.groups[0]?.items[0]
    const want = (item?.diff || []).filter((d) => d.op !== ' ').map((d) => `${d.op} ${d.text}`).join('\n')
    ok(!!item && /^- Works on payments\.$/m.test(diff) && diff.trim() === want.trim() && /About You/.test(await card.innerText()) && !(await card.locator('.mk-edit').count()), 'To Keep: About You\'s change since it was shared, as a diff, to keep or drop (no Edit)', { diff, want })
    ok(/Works on payments\./.test(said()), 'agents still get what was approved', said())
    await shot(w.p, `${tag}memory-projects-about-you`)
    await card.locator('.mk-keep').click()
    const now = String(item?.body || '').trim()
    ok(!!(await until(async () => !(await card.count()) && (now ? said().includes(now) : !said()), 10000)), 'Keep: the card goes and agents get what was kept', { said: said(), now })
    await asPerson(kit)('/settings', { memory: { shareAboutYou: false } }, 'PATCH')
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-2000))
  // (What each page showed then, for the log and test/.out/shots.)
  for (const [i, w] of pages.entries()) { await shot(w.p, `${tag}memory-projects-crash-${i}`).catch(() => {}); console.log(`page ${i}: ${await w.p.evaluate(() => document.body.innerText.slice(0, 300)).catch((x) => x.message)}`) }
} finally {
  for (const w of pages) await w.ctx.close().catch(() => {})
  await b.close()
  kit.stop()
  relay.stop()
  model.stop()
}
process.exit(done().fail ? 1 : 0)
