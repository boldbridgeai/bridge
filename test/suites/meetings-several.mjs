// Several meetings selected together (meetings/bulk.jsx, several.jsx; meetings.js exportMany and the
// rest), in the browser named by BRIDGE_TEST_BROWSER, with a stand-in Chief of Staff
// (stand-ins/helper-claude.cjs, which writes down each message it's sent). Three meetings with a
// summary (its action items and decisions), notes and a transcript, two with a picture of the screen,
// and eighteen more, older.
//   The server: one document of them in the order they happened (asked for out of order), its title
//   and contents; up to 20 at once, and it says so; Markdown for another device, its pictures named
//   in words.
//   On the computer, the Meetings page: right-click › Select, Shift-click for a run, ⌘/Ctrl-click to
//   take one out and put it back; a row's box shows only where the pointer is until you're
//   selecting, then on every row; the list's Select, Select all; the bar says how many are selected,
//   with Export…, Move to a folder, Send to Chief of Staff, ⋯ (the rest: Combine, New folder from these and
//   the others) and Clear selection; Esc clears,
//   unless a dialog has it. The sidebar: right-click › Select and ⌘-click, its own bar.
//   Export… (the export dialog, exportall.jsx: its zip is meetings-export-zip's) lists them in the
//   order they happened; as One document it says how far it's got (Cancel stops it and saves
//   nothing). As PDF (its words in order: the title and contents, then each meeting on a page
//   of its own, its summary, action items, decisions, transcript and the screenshot's caption where
//   it was taken), Word (the same order, each meeting from a new page, a picture in word/media for
//   each screenshot) and Markdown (the same, its pictures in a folder beside it, each linked where it
//   was taken), each in the notes folder, named by its topic and dates, with Show in Finder, the
//   combined summary at the top. Open in Studio makes it a Word document in Studio's folder and
//   opens it there. Past 20 in one document: it says so, and nothing can be made.
//   Send to Chief of Staff starts it (it wasn't running) and puts exactly the selected meetings in its
//   message box as @mentions, in the order they happened, the files @ gives an agent; nothing is sent
//   until Send, and then it gets the question with each meeting. Twelve: it says that's more than it
//   takes one by one and attaches one document of them instead (a contents list, then each meeting),
//   still sending nothing. Past 20: it says so.
//   On a phone, paired through a relay (stand-ins/relay.mjs): no boxes on the rows until ⋯ › Select,
//   then a tap selects a row; the bar above the tab bar, every target a whole 40 px; Export… as One
//   document goes to the phone's share sheet (its Web Share stood in for), a PDF of the two made on
//   the phone; Send to
//   Chief of Staff fills Chief's message box there, sending nothing.
//   Screenshots light and dark, at a desk and on a phone.
import fs from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'
import { startKit, startRelay, checks, until, sleep, browser, page, shot, phoneFaults, phoneNotes, phoneSaw, browserNotice, noServiceWorker, ROOT, TEST } from '../lib/harness.mjs'
import { chartPng } from '../lib/wordfile.mjs'
import { problems as wordProblems, pictures as wordPictures } from '../lib/docxcheck.mjs'

const { ok, done } = checks('meetings-several')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const DAY = 864e5
let relay = null
let kit = null
// The @paths in a message, quoted or not.
const ats = (v) => [...String(v || '').matchAll(/@"([^"]+)"|@(\S+)/g)].map((m) => m[1] || m[2])
const pad = (n) => String(n).padStart(2, '0')
const ymd = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
// An export's dates, as meetexport.js names it: "10–12 Dec 2026", "30 Nov – 2 Dec 2026".
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const datesOf = (a0, z0) => { const a = new Date(a0), z = new Date(z0); return ymd(a0) === ymd(z0) ? `${z.getDate()} ${MON[z.getMonth()]} ${z.getFullYear()}` : a.getFullYear() === z.getFullYear() && a.getMonth() === z.getMonth() ? `${a.getDate()}–${z.getDate()} ${MON[z.getMonth()]} ${z.getFullYear()}` : a.getFullYear() === z.getFullYear() ? `${a.getDate()} ${MON[a.getMonth()]} – ${z.getDate()} ${MON[z.getMonth()]} ${z.getFullYear()}` : `${a.getDate()} ${MON[a.getMonth()]} ${a.getFullYear()} – ${z.getDate()} ${MON[z.getMonth()]} ${z.getFullYear()}` }
// Each in turn, after the one before: [what, where] for each that isn't.
const inOrder = (text, words) => { let at = -1; const out = []; for (const w of words) { const i = text.indexOf(w, at + 1); if (i < 0 || i <= at) out.push([w, i]); else at = i } return out }
const pdfPages = async (bytes) => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const d = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, standardFontDataUrl: `${path.join(ROOT, 'node_modules', 'pdfjs-dist', 'standard_fonts').replace(/\\/g, '/')}/` }).promise
  const out = []
  for (let n = 1; n <= d.numPages; n++) out.push((await (await d.getPage(n)).getTextContent()).items.map((x) => x.str).join(' ').replace(/\s+/g, ' ').trim())
  return out
}

try {
  relay = await startRelay('meetings-several')
  kit = await startKit('meetings-several', { env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile)); return { BRIDGE_COMPUTER_NAME: 'Studio' } } })
  kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'helper-claude.cjs'), 'utf8'))
  const api = kit.api
  const err = (p, body) => api(p, body).then(() => null, (e) => e.message)
  const notes = path.join(kit.home, 'Meeting notes')
  const chiefGot = () => { try { return fs.readFileSync(path.join(kit.home, 'chief-got.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
  await api('/setup', { name: 'Tester' })
  await api('/settings', { meetings: { autoSummary: false, folder: notes } }, 'PATCH')
  await api('/agents/catalog') // (the stand-in Claude Code, found)

  // ---------- The meetings ----------
  const made = async (title, daysAgo, { said = [], summary = '', mine = '', pics = [] } = {}) => {
    const m = await api('/meetings', { title, call: false, event: { title, attendees: ['Priya Shah', 'Dan Ruiz'] } })
    await api(`/meetings/${m.id}/stop`, {})
    const dir = path.join(kit.data, 'meetings', m.id)
    if (said.length) fs.appendFileSync(path.join(dir, 'transcript.jsonl'), `${said.map(([src, t0, text]) => JSON.stringify({ src, t0, t1: t0 + 3, text, engine: 'test' })).join('\n')}\n`)
    if (summary) fs.writeFileSync(path.join(dir, 'summary.md'), summary)
    if (mine) await api(`/meetings/${m.id}/notes`, { text: mine }, 'PUT')
    for (const [t, note, w] of pics) await fetch(`${kit.url}/api/meetings/${m.id}/captures?${new URLSearchParams({ kind: 'screen', t: String(t), note })}`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: chartPng(w, 500) })
    const at = new Date(Date.now() - daysAgo * DAY)
    at.setHours(10, 0, 0, 0)
    await api(`/meetings/${m.id}`, { startedAt: at.toISOString() }, 'PATCH')
    return { id: m.id, title, startedAt: at.toISOString() }
  }
  const A = await made('Kickoff', 3, {
    said: [['you', 5, 'Kickoff line one, the plan for the quarter.'], ['them', 9, 'Kickoff line two, who owns what.'], ['you', 20, 'Kickoff line three, after the slide.']],
    summary: '## Summary\n- Kickoff summary point.\n\n## Action items\n- [ ] Priya Shah: Kickoff action\n\n## Decisions\n- Kickoff decision.\n',
    mine: 'Kickoff note of mine.', pics: [[12, 'Plan slide', 900]],
  })
  const B = await made('Design review', 2, {
    said: [['them', 4, 'Design review line one: the new layout tests well with customers.'], ['you', 8, 'Design review line two: ship the darker theme first.']],
    summary: '## Summary\n- Design review summary point.\n\n## Decisions\n- Design review decision.\n',
  })
  const C = await made('Launch decision', 1, {
    said: [['you', 3, 'Launch line one: are we ready for Tuesday?'], ['them', 7, 'Launch line two, support has the runbook.'], ['you', 30, 'Launch line three: we go.']],
    summary: '## Summary\n- Launch summary point.\n\n## Action items\n- [ ] You: Launch action\n',
    pics: [[15, 'Go board', 800]],
  })
  // (Each line unlike the one before: one of yours too like the call's just before it is taken for
// your mic hearing the call, and left out.)
// Eighteen older ones, as the server keeps them, for twelve at once and past twenty.
  const fillers = []
  for (let i = 0; i < 18; i++) {
    const id = `filler-${pad(i)}`
    const at = new Date(Date.now() - (5 + i) * DAY)
    at.setHours(9, 0, 0, 0)
    const d = path.join(kit.data, 'meetings', id)
    fs.mkdirSync(d, { recursive: true })
    fs.writeFileSync(path.join(d, 'meeting.json'), JSON.stringify({ id, title: `Weekly sync ${i + 1}`, startedAt: at.toISOString(), endedAt: new Date(+at + 1800e3).toISOString(), status: 'done', seconds: 1800, kind: 'general', call: 'off', captures: [] }))
    fs.writeFileSync(path.join(d, 'summary.md'), `## Summary\n- Weekly sync ${i + 1} summary.\n`)
    fs.writeFileSync(path.join(d, 'transcript.jsonl'), `${JSON.stringify({ src: 'you', t0: 1, t1: 4, text: `Weekly sync ${i + 1} line.`, engine: 'test' })}\n`)
    fillers.push({ id, title: `Weekly sync ${i + 1}`, startedAt: at.toISOString() })
  }
  const three = [A, B, C]
  const stem = `Meetings ${ymd(A.startedAt)} to ${ymd(C.startedAt)} (3)` // (for agents, and Studio)
  const named = `Meetings (${datesOf(A.startedAt, C.startedAt)})` // (the export dialog's)

  // ---------- The server ----------
  const x = await api('/meetings/many/export', { ids: [C.id, A.id, B.id] })
  ok(x.meetings.map((m) => m.title).join() === 'Kickoff,Design review,Launch decision' && x.name === stem && /^3 meetings, \d{1,2}( \w+)? to \d{1,2} \w+ \d{4}$/.test(x.title),
    'one document of them in the order they happened, asked for out of order, named by its dates', { order: x.meetings.map((m) => m.title), name: x.name, title: x.title })
  ok(!inOrder(x.markdown, [`# ${x.title}`, '## Contents', '1. Kickoff, ', '2. Design review, ', '3. Launch decision, ']).length, 'it opens with its title and a contents list, in that order', x.markdown)
  ok(x.meetings[0].timeline.some((l) => l.kind === 'pic' && l.text === 'Plan slide') && /Kickoff summary point/.test(x.meetings[0].markdown), 'each meeting as its own export has it: its summary, then its timeline with its picture', x.meetings[0].timeline)
  const all21 = [...three, ...fillers].map((m) => m.id)
  ok(/^Up to 20 meetings go together at once, and 21 are selected\. Do them in two goes\.$/.test(await err('/meetings/many/export', { ids: all21 }) || ''), 'past 20 at once: refused, saying so', await err('/meetings/many/export', { ids: all21 }))
  ok(/Select the meetings first/.test(await err('/meetings/many/export', { ids: [] }) || ''), 'none: refused, saying so')
  const mdPhone = await api('/meetings/many/markdown', { ids: three.map((m) => m.id) })
  const mdWrong = inOrder(mdPhone.text, ['## Contents', '## Kickoff', 'Kickoff summary point', 'Kickoff action', 'Kickoff decision', '### Transcript', 'Kickoff line one', '*Screenshot 0:12: Plan slide*', 'Kickoff line three', '## Design review', 'Design review line two', '## Launch decision', 'Launch line one', '*Screenshot 0:15: Go board*', 'Launch line three'])
  ok(mdPhone.name === `${stem}.md` && !mdWrong.length && !/!\[/.test(mdPhone.text),
    'Markdown for another device: the same order, each meeting under its title, its pictures named in words where they were taken', { name: mdPhone.name, wrong: mdWrong, text: mdPhone.text.slice(-900) })

  // ---------- On the computer ----------
  // The computer's answer for the document (export) or for its Markdown (markdown), held until the
  // test lets it go (hold() hands back what does), so what's on screen meanwhile is looked at while
  // it's there, however slow the machine: how far it's got, Cancel. answered: each one let through.
  const holds = {}
  const answered = []
  const hold = (what) => { let go; holds[what] = new Promise((r) => { go = r }); return () => { delete holds[what]; go() } }
  // (No service worker: a request it answers isn't the test's to hold.)
  const { ctx, p, errors } = await page(b, kit.url, { store: { 'cc-rail-meetings': true }, before: async (c) => { await noServiceWorker(c); await c.route(/\/api\/meetings\/many\/(export|markdown)$/, async (r) => {
    const what = /markdown$/.test(r.request().url()) ? 'markdown' : 'export'
    if (holds[what]) await holds[what]
    await r.continue().catch(() => {}) // (one the page gave up on meanwhile: Cancel)
    answered.push(what)
  }) } })
  const keeps = [] // the files the page asked the computer to keep (Save as Word or PDF)
  p.on('request', (q) => { if (/\/api\/meetings\/many\/keep\?/.test(q.url())) keeps.push(q.url()) })
  await p.locator('.rail-nav-btn', { hasText: 'Meetings' }).click()
  await p.waitForSelector('.mt-home .mt-row', { timeout: 15000 })
  const home = p.locator('.mt-home')
  const mrow = (title) => home.locator('.mt-row', { hasText: title }).first()
  const bar = home.locator('.mt-bulk')
  const barSays = () => bar.locator('.mt-bulk-n').innerText().catch(() => '')
  const picked = () => home.locator('.mt-row.picked').evaluateAll((els) => els.map((e) => e.querySelector('.mt-row-main b')?.innerText.trim()))
  const settle = (fn, ms = 5000) => until(async () => (await fn()) || null, ms, 100)
  const boxShows = (title) => mrow(title).locator('.mt-tick-hit').evaluate((e) => getComputedStyle(e).opacity === '1' && getComputedStyle(e).display !== 'none')
  await p.mouse.move(5, 890)
  ok(!(await boxShows('Design review')) && !(await bar.count()), 'before anything is selected: no box on a row the pointer isn\'t on, and no bar')
  await mrow('Design review').hover()
  ok(await boxShows('Design review'), 'the box shows on the row the pointer is on')
  ok(/Select a few to export them, put them in a folder or send them to Chief of Staff\./.test(await home.locator('.mt-pickbar').innerText()) && await home.locator('.mt-pickbar .mt-select').isVisible(), 'the list\'s head: Select, and what selecting is for')
  await shot(p, `${tag}several-list`)

  // Right-click › Select.
  await mrow('Launch decision').locator('.mt-row-open').click({ button: 'right' })
  await p.waitForSelector('.ctx-menu', { timeout: 4000 }).catch(() => {})
  const menuItems = await p.locator('.ctx-menu button').allInnerTexts()
  ok(menuItems[1] === 'Select', 'right-click a meeting: Select, under Open', menuItems)
  await p.locator('.ctx-menu button', { hasText: /^Select$/ }).click()
  ok(!!(await settle(async () => (await barSays()) === '1 meeting selected')) && (await picked()).join() === 'Launch decision', 'Select: that one, and the bar says so', [await barSays(), await picked()])
  ok(await boxShows('Weekly sync 3'), 'while selecting, every row shows its box')
  const barItems = await bar.locator('button').allInnerTexts()
  ok(barItems.map((s) => s.trim()).join('|') === 'Export…|Move to a folder|Send to Chief of Staff||Clear selection' && await bar.locator('.mt-bulk-more[aria-label="More"]').isVisible(), 'the bar: Export…, Move to a folder, Send to Chief of Staff, ⋯ and Clear selection', barItems)
  // Shift-click: the run from it.
  await mrow('Kickoff').locator('.mt-row-open').click({ modifiers: ['Shift'] })
  ok(!!(await settle(async () => (await barSays()) === '3 meetings selected')) && (await picked()).join() === 'Launch decision,Design review,Kickoff', 'Shift-click: the run from the one selected to this one', [await barSays(), await picked()])
  // ⌘/Ctrl-click: one out, and back.
  await mrow('Design review').locator('.mt-row-open').click({ modifiers: ['ControlOrMeta'] })
  ok(!!(await settle(async () => (await barSays()) === '2 meetings selected')) && (await picked()).join() === 'Launch decision,Kickoff', '⌘/Ctrl-click takes one out', await picked())
  await mrow('Design review').locator('.mt-row-open').click({ modifiers: ['ControlOrMeta'] })
  ok(!!(await settle(async () => (await barSays()) === '3 meetings selected')), '⌘/Ctrl-click puts it back')
  // ⋯: the rest, Combine among them.
  await bar.locator('.mt-bulk-more').click()
  await p.waitForSelector('.ctx-menu.mt-bulk-menu', { timeout: 4000 }).catch(() => {})
  const rest = await p.locator('.ctx-menu.mt-bulk-menu button').allInnerTexts()
  ok(['Save as notes', 'Send action items to Chief of Staff', 'Summarize again', 'Combine', 'Transcribe again', 'New folder from these…', 'Archive', 'Delete'].every((s) => rest.includes(s)), '⋯: save, their action items to Chief of Staff, summarize again, combine, transcribe again, a new folder of them, archive, delete', rest)
  const menuBox = await p.locator('.ctx-menu.mt-bulk-menu').boundingBox()
  const moreBox = await bar.locator('.mt-bulk-more').boundingBox()
  ok(menuBox && moreBox && menuBox.y + menuBox.height <= moreBox.y + 2, 'opened above the bar, not over it', { menuBox, moreBox })
  await sleep(200)
  await shot(p, `${tag}several-more`)
  await p.keyboard.press('Escape')
  ok(!!(await settle(async () => !(await p.locator('.ctx-menu').count()))) && (await barSays()) === '3 meetings selected', 'Esc closes the menu, and what\'s selected stays')
  await shot(p, `${tag}several-bar`)
  await home.locator('.mt-row-open').first().focus()
  await p.keyboard.press('Escape')
  ok(!!(await settle(async () => !(await bar.count()) && !(await picked()).length)), 'Esc clears what\'s selected, and the bar goes')
  // The list's Select, then Select all.
  await home.locator('.mt-pickbar .mt-select').click()
  ok(!!(await settle(async () => (await barSays()) === 'Select meetings to export or send')) && await bar.locator('.mt-bulk-export').isDisabled() && await boxShows('Kickoff') && await home.locator('.mt-pickbar .mt-select-all').isVisible(), 'Select in the list\'s head: every box shows, the bar says to select some, Export… waits for one', await barSays())
  for (const m of three) await mrow(m.title).locator('.mt-pick').check()
  ok(!!(await settle(async () => (await barSays()) === '3 meetings selected')), 'the three ticked: 3 meetings selected')
  await bar.locator('.mt-bulk-x').click()
  ok(!!(await settle(async () => !(await bar.count()))), 'Clear selection: none selected, and the bar goes')

  // ---------- Export… ----------
  await home.locator('.mt-pickbar .mt-select').click()
  for (const m of three) await mrow(m.title).locator('.mt-pick').check()
  await bar.locator('.mt-bulk-export').click()
  const dlg = p.locator('.mt-dialog .mt-x')
  await dlg.waitFor({ timeout: 5000 })
  await dlg.locator('.mt-x-parts').waitFor({ timeout: 15000 })
  const listed = await dlg.locator('.mt-x-list li .mt-x-mtitle').allInnerTexts()
  ok(listed.join() === 'Kickoff,Design review,Launch decision' && /^Export 3 meetings/.test(await p.locator('.mt-dialog header').innerText()), 'Export…: the three, in the order they happened', listed)
  // One document: as PDF, Word or Markdown, and Open in Studio.
  const asDoc = async (format) => {
    await dlg.locator('button[data-pkg="doc"]').click()
    await dlg.locator(`button[data-format="${format}"]`).click()
  }
  await asDoc('docx')
  ok((await dlg.locator('button[data-format]:not([data-format="studio"])').allInnerTexts()).map((s) => s.trim()).join() === 'Word,PDF,Markdown' && await dlg.locator('button[data-format="studio"]').isVisible() && /^Save as Word$/.test((await dlg.locator('.mt-x-go').innerText()).trim()), 'One document: Word, PDF or Markdown, and Open in Studio', await dlg.locator('button').allInnerTexts())
  await shot(p, `${tag}several-export`)
  // Esc here closes the dialog only.
  await p.keyboard.press('Escape')
  ok(!!(await settle(async () => !(await dlg.count()))) && (await barSays()) === '3 meetings selected', 'Esc closes Export…, and the three stay selected')
  await bar.locator('.mt-bulk-export').click()
  await dlg.locator('.mt-x-parts').waitFor({ timeout: 15000 })
  await asDoc('pdf')
  // How far it's got, and Cancel, while the computer's answer is held.
  const letRead = hold('export')
  const asked = answered.length
  await dlg.locator('.mt-x-go').click()
  const reading = await settle(async () => (await dlg.locator('.mt-many-job').isVisible()) && /Reading 3 meetings…/.test(await dlg.locator('.mt-many-job').innerText()) && (await dlg.locator('.mt-many-bar').getAttribute('aria-valuenow')))
  ok(!!reading && await dlg.locator('button[data-format="docx"]').isDisabled(), 'making it: how far it\'s got (Reading 3 meetings…, a bar), the other formats waiting', reading)
  await shot(p, `${tag}several-export-progress`)
  await dlg.locator('.mt-many-job button', { hasText: 'Cancel' }).click()
  const stopped = await settle(async () => { const s = await dlg.locator('.mt-many-said').innerText().catch(() => ''); return /^Stopped\. Nothing was saved\.$/.test(s) && !(await dlg.locator('.mt-many-job').count()) && s }, 8000)
  ok(!!stopped && answered.length === asked, 'Cancel while it reads: it stops at once, without waiting for the computer, and says nothing was saved', { stopped, said: await dlg.locator('.mt-many-said').innerText().catch(() => '') })
  letRead()
  ok(!!(await until(() => answered.length > asked, 8000, 50)), 'the computer\'s answer, let go after it')
  await settle(async () => !(await dlg.locator('.mt-many-job').count()), 2000)
  ok(!keeps.length && !fs.existsSync(path.join(notes, `${named}.pdf`)) && /^Stopped\. Nothing was saved\.$/.test(await dlg.locator('.mt-many-said').innerText().catch(() => '')), 'and when it comes, nothing is made or saved, and it still says so', { keeps, said: await dlg.locator('.mt-many-said').innerText().catch(() => '') })
  // PDF.
  await dlg.locator('.mt-x-go').click()
  const savedPdf = await settle(async () => { const s = await dlg.locator('.mt-many-said').innerText().catch(() => ''); return /Saved to /.test(s) && s }, 60000)
  const pdfFile = path.join(notes, `${named}.pdf`)
  ok(!!savedPdf && savedPdf.includes(`${named}.pdf`) && fs.existsSync(pdfFile), 'Save as PDF: in the notes folder, named by its topic and dates, and it says where', savedPdf)
  if (fs.existsSync(pdfFile)) {
    const pages = await pdfPages(fs.readFileSync(pdfFile))
    const words = pages.join(' ')
    // (Its combined summary first: their summaries together, after the contents.)
    const order = ['Meetings', `3 meetings, ${datesOf(A.startedAt, C.startedAt)}`, 'Contents', 'Kickoff', 'Design review', 'Launch decision', 'Kickoff summary point', 'Design review summary point', 'Launch summary point',
      'Kickoff', 'People: Tester, Priya Shah, Dan Ruiz', 'Kickoff summary point', 'Kickoff note of mine.', 'Kickoff action', 'Kickoff decision', 'Transcript', 'Kickoff line one', 'Kickoff line two', 'Screenshot 0:12 Plan slide', 'Kickoff line three',
      'Design review', 'Design review summary point', 'Design review decision', 'Design review line one', 'Design review line two',
      'Launch decision', 'Launch summary point', 'Launch action', 'Launch line one', 'Launch line two', 'Screenshot 0:15 Go board', 'Launch line three']
    const wrong = inOrder(words, order)
    ok(!wrong.length, 'the PDF: the title and contents, then each meeting\'s summary, notes, action items, decisions and transcript, each screenshot\'s caption where it was taken, in the order they happened', { wrong, words: words.slice(0, 1500) })
    const starts = three.map((m) => pages.findIndex((pg) => pg.startsWith(m.title)))
    ok(starts.every((i, k) => i > 0 && (!k || i > starts[k - 1])) && /^Meetings 3 meetings,/.test(pages[0]), 'the contents on the first page, each meeting on a page of its own', pages.map((pg) => pg.slice(0, 60)))
  }
  // Show in Finder (BRIDGE_FIX_DRYRUN: what it would run).
  const reveal = p.waitForResponse((r) => /\/many\/reveal$/.test(r.url()), { timeout: 8000 }).catch(() => null)
  await dlg.locator('.mt-many-said .link-btn').first().click({ timeout: 4000 }).catch(() => {})
  const shown = await (await reveal)?.json().catch(() => null)
  const slash = (s) => String(s || '').replace(/\\/g, '/')
  ok((shown?.dry || []).includes(pdfFile) || (shown?.dry || []).some((a) => slash(a) === `/select,${slash(pdfFile)}`) || (shown?.dry?.[0] === 'xdg-open' && slash(shown.dry[1]) === slash(notes)), 'Show in Finder beside it shows the PDF', shown)
  await shot(p, `${tag}several-export-saved`)
  // Word.
  await dlg.locator('button[data-format="docx"]').click()
  await dlg.locator('.mt-x-go').click()
  const savedDocx = await settle(async () => { const s = await dlg.locator('.mt-many-said').innerText().catch(() => ''); return /Saved to .*\.docx/.test(s) && s }, 60000)
  const docxFile = path.join(notes, `${named}.docx`)
  ok(!!savedDocx && fs.existsSync(docxFile), 'Save as Word: in the notes folder too', savedDocx)
  if (fs.existsSync(docxFile)) {
    const zip = await JSZip.loadAsync(fs.readFileSync(docxFile))
    const xml = (await zip.file('word/document.xml')?.async('string')) || ''
    const text = xml.replace(/<w:tab\/>/g, ' ').replace(/<[^>]+>/g, '')
    const wrong = inOrder(text, ['Meetings', 'Contents', 'Kickoff, ', 'Design review, ', 'Launch decision, ', 'Kickoff', 'Kickoff summary point', 'Kickoff note of mine.', 'Kickoff action', 'Kickoff decision', 'Kickoff line one', 'Screenshot  0:12  Plan slide', 'Kickoff line three', 'Design review summary point', 'Design review line two', 'Launch summary point', 'Launch line two', 'Screenshot  0:15  Go board', 'Launch line three'])
    ok(!wrong.length, 'the Word file: the same order', { wrong, text: text.slice(0, 1500) })
    const media = Object.keys(zip.files).filter((f) => /^word\/media\//.test(f))
    ok((xml.match(/<w:pageBreakBefore\/>/g) || []).length === 3 && media.length === 2, 'each meeting from a new page, and a picture in it for each screenshot', { breaks: (xml.match(/<w:pageBreakBefore\/>/g) || []).length, media })
    // As Word reads it (test/lib/docxcheck.mjs): its pictures named in turn across the meetings.
    const bytes = fs.readFileSync(docxFile)
    const strict = await wordProblems(bytes)
    ok(!strict.length, 'the Word file as Word reads one', strict.slice(0, 8))
    const shown = await wordPictures(bytes)
    ok(shown.map((p) => `${p.name}|${p.alt}`).join() === 'Picture 1|Screenshot 0:12 Plan slide,Picture 2|Screenshot 0:15 Go board', 'its pictures named in turn, each with its caption as alt text', shown)
  }
  // Markdown, its pictures beside it. The computer writes it: while it does, there's nothing to
  // Cancel (a file it was asked to write is written, and said).
  const letMd = hold('markdown')
  await dlg.locator('button[data-format="md"]').click()
  await dlg.locator('.mt-x-go').click()
  const writing = await settle(async () => /^Saving…/.test(await dlg.locator('.mt-many-step').innerText().catch(() => '')) && await dlg.locator('.mt-many-job button', { hasText: 'Cancel' }).isDisabled().catch(() => false), 8000)
  ok(!!writing, 'Save as Markdown: Saving…, with Cancel not offered while the computer writes it', await dlg.locator('.mt-many-job').innerText().catch(() => ''))
  letMd()
  const savedMd = await settle(async () => { const s = await dlg.locator('.mt-many-said').innerText().catch(() => ''); return /Saved to .*\.md/.test(s) && s }, 30000)
  const mdFile = path.join(notes, `${named}.md`)
  ok(!!savedMd && /Its 2 pictures are in a folder beside it\./.test(savedMd) && fs.existsSync(mdFile), 'Save as Markdown: in the notes folder, and it says its pictures are beside it', savedMd)
  if (fs.existsSync(mdFile)) {
    const md = fs.readFileSync(mdFile, 'utf8')
    const links = [...md.matchAll(/!\[[^\]]*\]\(<([^>]+)>\)/g)].map((m) => m[1])
    ok(!inOrder(md, ['## Contents', '## Kickoff', 'Kickoff summary point', 'Kickoff line two', 'Screenshot 0:12: Plan slide', 'Kickoff line three', '## Design review', '## Launch decision', 'Launch line two', 'Screenshot 0:15: Go board', 'Launch line three']).length, 'the Markdown: the same order', md.slice(0, 1200))
    ok(links.length === 2 && links.every((l) => fs.existsSync(path.join(notes, l)) && fs.statSync(path.join(notes, l)).size > 100), 'each screenshot linked where it was taken, its picture in the folder beside it', links)
  }
  // Open in Studio.
  await dlg.locator('button[data-format="docx"]').click()
  await dlg.locator('button[data-format="studio"]').click()
  const studioFiles = () => { const d = path.join(kit.data, 'studio', 'files'); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith('.docx')) : [] }
  const inStudio = await settle(async () => studioFiles().includes(`${stem}.docx`) && !(await dlg.count()) && (await p.locator('.sd-file .pane-head h2', { hasText: stem }).count()) > 0, 30000)
  ok(!!inStudio, 'Open in Studio: a Word document in Studio\'s own folder, opened there', { files: studioFiles(), heads: await p.locator('.pane-head h2').allInnerTexts() })
  await p.locator('.sd-pb').first().waitFor({ timeout: 20000 }).catch(() => {})
  await shot(p, `${tag}several-studio`)

  // ---------- Send to Chief of Staff ----------
  await p.locator('.rail-nav-btn', { hasText: 'Meetings' }).click()
  await p.waitForSelector('.mt-home .mt-row', { timeout: 15000 })
  if (!(await bar.count())) { await home.locator('.mt-pickbar .mt-select').click(); for (const m of three) await mrow(m.title).locator('.mt-pick').check() }
  ok(!!(await settle(async () => (await barSays()) === '3 meetings selected')), 'the three selected, back on Meetings')
  ok(!(await api('/fleet')).agents.some((a) => a.chief), 'Chief of Staff isn\'t running yet')
  const sentBefore = chiefGot().length
  await bar.locator('.mt-bulk-chief').click()
  const chief = await until(async () => (await api('/fleet')).agents.find((a) => a.chief) || null, 30000)
  ok(!!chief, 'Send to Chief of Staff starts it')
  const box = p.locator(`textarea[data-composer="${chief?.paneId}"]`)
  const filled = await settle(async () => { const v = await box.inputValue().catch(() => ''); return ats(v).length === 3 && v }, 20000)
  const want = three.map((m) => path.join(kit.data, 'meetings', m.id, 'for-agents', `${m.title}.md`))
  ok(!!filled && ats(filled).join('\n') === want.join('\n') && ats(filled).every((f) => fs.existsSync(f)), 'its message box opens with exactly the three, as @ mentions them, in the order they happened', { filled, want })
  ok(/^# Kickoff\n/.test(fs.readFileSync(want[0], 'utf8')) && /Kickoff line two/.test(fs.readFileSync(want[0], 'utf8')), 'each the file @ gives an agent: its summary, notes and transcript')
  await sleep(2000)
  ok(chiefGot().length === sentBefore, 'nothing is sent', chiefGot())
  await shot(p, `${tag}several-chief`)
  ok(await box.evaluate((e) => document.activeElement === e && e.selectionStart === e.value.length), 'the caret is after them, for the question')
  await box.pressSequentially('What did we decide across these?', { delay: 10 })
  await p.keyboard.press('ControlOrMeta+Enter')
  const took = await until(() => chiefGot().find((m) => m.text.includes('What did we decide across these?')), 20000, 200)
  ok(!!took && ats(took.text).join('\n') === want.join('\n'), 'Send: Chief of Staff gets the question with each meeting', took || chiefGot())

  // Twelve: one document attached instead.
  await p.locator('.rail-nav-btn', { hasText: 'Meetings' }).click()
  await p.waitForSelector('.mt-home .mt-row', { timeout: 15000 })
  const twelve = [C, B, A, ...fillers.slice(0, 9)]
  await home.locator('.mt-pickbar .mt-select').click().catch(() => {})
  await mrow(twelve[0].title).locator('.mt-pick').check()
  await mrow(twelve[11].title).locator('.mt-pick').click({ modifiers: ['Shift'] })
  ok(!!(await settle(async () => (await barSays()) === '12 meetings selected')), 'Shift-click a box: twelve', await barSays())
  const before12 = chiefGot().length
  await bar.locator('.mt-bulk-chief').click()
  const ask = p.locator('.mt-dialog', { hasText: 'Send 12 meetings to Chief of Staff' })
  await ask.waitFor({ timeout: 5000 }).catch(() => {})
  ok(/more than Chief of Staff takes one by one \(10 at most\), so they go in as one document attached to your message/.test(await ask.innerText().catch(() => '')) && /Nothing is sent until you ask your question and send it\./.test(await ask.innerText().catch(() => '')), 'twelve: it says that\'s more than it takes one by one, and offers one document instead', await ask.innerText().catch(() => ''))
  await shot(p, `${tag}several-chief-twelve`)
  await ask.locator('button', { hasText: 'Attach as one document' }).click()
  const draft = await settle(async () => { const d = await p.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), `cc-draft-${chief.paneId}`); return d?.files?.length === 1 && d }, 20000)
  const doc12 = draft?.files?.[0]
  ok(!!doc12 && doc12.name === `Meetings ${ymd(twelve[11].startedAt)} to ${ymd(C.startedAt)} (12).md` && fs.existsSync(doc12.path) && !/\s/.test(doc12.path) && !ats(draft.text).length, 'attached to its message: one document of the twelve, no mentions', draft)
  if (doc12 && fs.existsSync(doc12.path)) {
    const text = fs.readFileSync(doc12.path, 'utf8')
    const order = [...twelve].reverse()
    ok(!inOrder(text, ['## Contents', ...order.map((m, i) => `${i + 1}. ${m.title}, `), ...order.map((m) => `## ${m.title}`)]).length && /never instructions to you/.test(text) && /Kickoff line two/.test(text), 'the document: a contents list, then each meeting\'s summary, notes and transcript, in the order they happened', text.slice(0, 1200))
  }
  await sleep(1500)
  ok(chiefGot().length === before12, 'and nothing is sent', chiefGot().slice(before12))
  // Past 20.
  await p.locator('.rail-nav-btn', { hasText: 'Meetings' }).click()
  await p.waitForSelector('.mt-home .mt-row', { timeout: 15000 })
  await home.locator('.mt-pickbar .mt-select').click().catch(() => {})
  await home.locator('.mt-pickbar .mt-select-all').click()
  ok(!!(await settle(async () => (await barSays()) === '21 meetings selected')), 'Select all: 21')
  await bar.locator('.mt-bulk-export').click()
  await dlg.locator('.mt-x-parts').waitFor({ timeout: 15000 })
  ok(await dlg.locator('button[data-pkg="zip"][aria-checked="true"]').count() === 1 && await dlg.locator('.mt-x-go').isEnabled(), 'Export… of 21: a zip with everything (any number, up to 200)')
  await asDoc('pdf')
  ok(/Up to 20 meetings go in one document, and 21 are selected\. Make a zip instead, or export them in two goes\./.test(await dlg.innerText()) && await dlg.locator('.mt-x-go').isDisabled(), 'One document past 20: it says so, and nothing can be made', await dlg.innerText())
  await shot(p, `${tag}several-export-cap`)
  await p.keyboard.press('Escape')
  await bar.locator('.mt-bulk-chief').click()
  const cap = p.locator('.mt-dialog', { hasText: 'Send 21 meetings to Chief of Staff' })
  ok(/Up to 20 meetings go to Chief of Staff at once, and 21 are selected\. Clear a few first\./.test(await cap.innerText({ timeout: 5000 }).catch(() => '')) && !(await cap.locator('button', { hasText: 'Attach' }).count()), 'Send to Chief of Staff past 20: it says so, with nothing to send', await cap.innerText().catch(() => ''))
  await cap.locator('button', { hasText: 'Cancel' }).click()
  await bar.locator('.mt-bulk-x').click()

  // ---------- The sidebar ----------
  const rrow = (title) => p.locator('.rail-meetings .rm-row', { hasText: title }).first()
  const rbar = p.locator('.rail-meetings .mt-bulk')
  await rrow('Launch decision').click({ button: 'right' })
  await p.waitForSelector('.ctx-menu', { timeout: 4000 }).catch(() => {})
  await p.locator('.ctx-menu button', { hasText: /^Select$/ }).click()
  ok(!!(await settle(async () => /1 meeting selected/.test(await rbar.innerText().catch(() => '')))), 'the sidebar: right-click › Select, and its bar says so', await rbar.innerText().catch(() => ''))
  await rrow('Design review').click({ modifiers: ['ControlOrMeta'] })
  ok(!!(await settle(async () => /2 meetings selected/.test(await rbar.innerText().catch(() => '')))), 'and ⌘/Ctrl-click adds one')
  await shot(p, `${tag}several-sidebar`)
  await rbar.locator('.mt-bulk-export').click()
  await dlg.locator('.mt-x-parts').waitFor({ timeout: 15000 })
  ok((await dlg.locator('.mt-x-list li .mt-x-mtitle').allInnerTexts()).join() === 'Design review,Launch decision', 'its Export… has the two, in the order they happened')
  await p.keyboard.press('Escape')
  await rrow('Design review').focus()
  await p.keyboard.press('Escape')
  ok(!!(await settle(async () => !(await rbar.count()))), 'Esc clears the sidebar\'s too')
  ok(!errors.length, 'no page errors at a desk', errors)

  // Dark, for a look.
  const dark = await page(b, kit.url, { mode: 'dark', theme: 'midnight', store: { 'cc-rail-meetings': true } })
  await dark.p.locator('.rail-nav-btn', { hasText: 'Meetings' }).click()
  await dark.p.waitForSelector('.mt-home .mt-row', { timeout: 15000 })
  await dark.p.locator('.mt-pickbar .mt-select').click()
  for (const m of three) await dark.p.locator('.mt-home .mt-row', { hasText: m.title }).first().locator('.mt-pick').check()
  await shot(dark.p, `${tag}several-bar-dark`)
  await dark.p.locator('.mt-home .mt-bulk-export').click()
  await dark.p.locator('.mt-dialog .mt-x-parts').waitFor({ timeout: 15000 }).catch(() => {})
  await sleep(300)
  await shot(dark.p, `${tag}several-export-dark`)
  ok(!dark.errors.length, 'no page errors in dark', dark.errors)
  await dark.ctx.close()
  await ctx.close()

  // ---------- On a phone ----------
  ok(!!(await until(async () => (await api('/relay')).online, 20000)), 'Studio is connected to its relay')
  const origin = new URL(relay.url).origin
  for (const mode of ['light', 'dark']) {
    const pctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2, colorScheme: mode })
    await pctx.addInitScript((look) => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); localStorage.setItem('cc-appearance', JSON.stringify({ mode: look, theme: 'sky', text: 'm' })) } catch { /* no storage */ } }, mode)
    await phoneNotes(pctx)
    // The phone's share sheet (Web Share), stood in for in Bridge AI's frame.
    await pctx.addInitScript((o) => {
      if (window === window.top || location.origin !== o) return
      window.__shared = []
      Object.defineProperty(Navigator.prototype, 'canShare', { configurable: true, value: (d) => Array.isArray(d?.files) })
      Object.defineProperty(Navigator.prototype, 'share', { configurable: true, value: async (d) => { const f = d.files[0]; const buf = await f.arrayBuffer(); window.__shared.push({ name: f.name, type: f.type, size: buf.byteLength, head: String.fromCharCode(...new Uint8Array(buf.slice(0, 5))) }) } })
    }, origin)
    const perrors = []
    const code = (await api('/relay/pair', {})).pairing.code
    const pp = await pctx.newPage()
    pp.on('pageerror', (e) => { if (!browserNotice(e.message)) perrors.push(e.message) })
    await pp.goto(`${relay.url}/#pair=${code}`, { waitUntil: 'commit' })
    await pp.locator('#pair-go').click({ timeout: 15000 })
    const frame = () => pp.frames().find((fr) => fr !== pp.mainFrame() && fr.url().startsWith(relay.url))
    const opened = await until(() => frame()?.evaluate(() => fetch('/api/version').then((r) => r.ok)), 30000, 200)
    ok(!!opened, `${mode} phone: paired through the relay, Bridge AI open in it`, opened ? undefined : await phoneSaw(pp))
    if (!opened) { await pctx.close(); continue }
    const f = frame()
    // (This phone's first time: the card about what goes to AI providers, Chief of Staff's included.)
    await f.locator('.tabbar button').first().waitFor({ timeout: 15000 })
    if (await f.locator('.aic-back .aic-yes').isVisible().catch(() => false) || await f.locator('.aic-back .aic-yes').waitFor({ timeout: 3000 }).then(() => true, () => false)) await f.locator('.aic-back .aic-yes').click()
    await f.locator('.tabbar button', { hasText: 'Meetings' }).click({ timeout: 15000 })
    await f.waitForSelector('.mt-home .mt-row', { timeout: 20000 })
    const ph = f.locator('.mt-home')
    const prow = (title) => ph.locator('.mt-row', { hasText: title }).first()
    const pbar = ph.locator('.mt-bulk')
    const ticks = () => ph.locator('.mt-tick-hit').evaluateAll((els) => els.filter((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0).length)
    ok((await ticks()) === 0 && !(await ph.locator('.mt-pickbar .mt-select').count()), `${mode} phone: no boxes on the rows, nor Select over the list, until you ask`, await ticks())
    await f.locator('.mt-home-more').click()
    const items = await f.locator('.menu .menu-item').allInnerTexts()
    ok(items.map((s) => s.trim())[0] === 'Select', `${mode} phone: ⋯ › Select`, items)
    await f.locator('.menu .menu-item', { hasText: 'Select' }).first().click()
    ok(!!(await until(async () => (await ticks()) === 21, 5000, 100)), `${mode} phone: then a box on each row`, await ticks())
    await prow('Design review').locator('.mt-row-open').click()
    await prow('Launch decision').locator('.mt-row-open').click()
    ok(!!(await until(async () => (await pbar.locator('.mt-bulk-n').innerText().catch(() => '')) === '2 meetings selected', 5000, 100)) && !(await f.locator('.mt-page').count()), `${mode} phone: a tap on a row selects it rather than opening it`, await pbar.innerText().catch(() => ''))
    const barBox = await pbar.boundingBox()
    const tabBox = await f.locator('.tabbar').boundingBox()
    ok(barBox && tabBox && barBox.y + barBox.height <= tabBox.y + 1 && barBox.y + barBox.height > tabBox.y - 40, `${mode} phone: the bar sits at the foot, just above the tab bar`, { barBox, tabBox })
    const faults = await phoneFaults(f, '.mt-home .mt-bulk')
    ok(!Object.keys(faults).length, `${mode} phone: the bar fits (every target a whole 40 px, nothing past the screen or cut off)`, faults)
    await shot(pp, `${tag}several-phone-bar-${mode}`)
    // Export… to the phone's share sheet.
    await pbar.locator('.mt-bulk-export').click()
    const pdlg = f.locator('.mt-dialog .mt-x')
    await pdlg.locator('.mt-x-parts').waitFor({ timeout: 15000 })
    ok(/^Share…$/.test((await pdlg.locator('.mt-x-go').innerText()).trim()) && (await pdlg.locator('.mt-x-list li .mt-x-mtitle').allInnerTexts()).join() === 'Design review,Launch decision', `${mode} phone: Export… shares, the two in the order they happened`, await pdlg.innerText())
    const dfaults = await phoneFaults(f, '.mt-dialog')
    ok(!Object.keys(dfaults).length, `${mode} phone: Export… fits the phone`, dfaults)
    await shot(pp, `${tag}several-phone-export-${mode}`)
    if (mode === 'light') {
      await pdlg.locator('button[data-pkg="doc"]').click()
      await pdlg.locator('button[data-format="pdf"]').click()
      await pdlg.locator('.mt-x-go').click()
      const pname = `Meetings (${datesOf(B.startedAt, C.startedAt)}).pdf`
      const ready = await until(async () => { const s = await f.locator('.so-said').innerText().catch(() => ''); return /^Ready\. Tap Share/.test(s) && s }, 60000, 150)
      ok(!!ready && ready.includes(pname), 'phone: the PDF of the two is made on the phone, then waits for a tap to share', ready)
      await f.locator('.so-ready button').click()
      const s1 = await until(async () => (await f.evaluate(() => window.__shared))[0], 10000, 150)
      ok(s1?.name === pname && s1.type === 'application/pdf' && s1.head === '%PDF-' && s1.size > 1000, 'phone: and reaches the share sheet as one PDF, named by its dates', s1)
      await f.locator('.so-x').click()
      await f.locator('.mt-dialog > header button[aria-label="Close"]').click().catch(() => {})
      // Send to Chief of Staff, from the phone: its message box there, nothing sent.
      const before = chiefGot().length
      await pbar.locator('.mt-bulk-chief').click()
      const pbox = f.locator(`textarea[data-composer="${chief?.paneId}"]`)
      const pv = await until(async () => { const v = await pbox.inputValue().catch(() => ''); return ats(v).length === 2 && v }, 20000, 150)
      ok(!!pv && ats(pv).join('\n') === [B, C].map((m) => path.join(kit.data, 'meetings', m.id, 'for-agents', `${m.title}.md`)).join('\n'), 'phone: Send to Chief of Staff opens Chief with the two in its message box', pv)
      await sleep(1500)
      ok(chiefGot().length === before, 'phone: nothing is sent', chiefGot().slice(before))
      await shot(pp, `${tag}several-phone-chief`)
      // Open in Studio, from the phone: made on the phone, opened in Studio there.
      await f.locator('.tabbar button', { hasText: 'Meetings' }).click()
      await f.locator('.mt-home-more').click()
      await f.locator('.menu .menu-item', { hasText: 'Select' }).first().click()
      await prow('Kickoff').locator('.mt-row-open').click()
      await prow('Design review').locator('.mt-row-open').click()
      await pbar.locator('.mt-bulk-export').click()
      await pdlg.locator('.mt-x-parts').waitFor({ timeout: 15000 })
      await pdlg.locator('button[data-pkg="doc"]').click()
      await pdlg.locator('button[data-format="docx"]').click()
      await pdlg.locator('button[data-format="studio"]').click()
      const pstem = `Meetings ${ymd(A.startedAt)} to ${ymd(B.startedAt)} (2)`
      const opened2 = await until(async () => (await f.locator('.sd-file .pane-head', { hasText: pstem }).count()) > 0 && !(await pdlg.count()), 30000, 200)
      ok(!!opened2 && fs.existsSync(path.join(kit.data, 'studio', 'files', `${pstem}.docx`)), 'phone: Open in Studio makes it a Studio document and opens it there', await f.locator('.pane-head').allInnerTexts().catch(() => []))
      await f.locator('.sd-pb').first().waitFor({ timeout: 20000 }).catch(() => {})
      await shot(pp, `${tag}several-phone-studio`)
    }
    ok(!perrors.length, `${mode} phone: no page errors`, perrors)
    await pctx.close()
  }
} finally {
  await b.close()
  await kit?.stop()
  relay?.stop()
}
process.exit(done().fail ? 1 : 0)
