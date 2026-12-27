// Several meetings and files mentioned at once in an agent's message box (Composer.jsx), in the
// browser named by BRIDGE_TEST_BROWSER, with a stand-in Claude Code (stand-ins/claude.cjs) and eleven
// meetings recorded on this computer. Checked, at a desk: a single pick (Enter, a click) is as it
// was; Space while you type is a space, as ever; once you're choosing in the list (↑/↓, or Meetings
// picked from the top), Space ticks a row and the list stays open, the foot saying so and an Add
// button counting what's ticked; ⌘/Ctrl-click and a row's box tick too, and once one is ticked a
// plain click does; Enter or Add puts each in as its own @path in the order ticked, the same text as
// picking them one by one, which the agent gets as it was sent; ticking one again unticks it; one
// already in the message isn't put in twice; Esc drops the ticks; at most 10 meetings and 20 files,
// the list saying so when that's reached; folders, Meetings and the way up can't be ticked. On a
// phone: each meeting and file has a box to tap, a whole 44 px, and an Add button, with nothing
// past the screen's edge. A word four meetings share (one the newest of all): @ and the word lists
// every one, the first one held too, to tick and add together, at a desk and on a phone; with
// seven, the latest four and a row for the 3 more, which opens Meetings with the word kept and
// what's ticked still ticked; with more than Meetings lists (20), its end says how to find an
// older one. Screenshots light and dark, at a desk and on a phone.
// Also, at a desk: the box cleared straight after a pick, before the page's next frame, stays
// empty, and letters typed then go where they're typed.
// The rows stay still, at a desk and on a phone: with the files', the meetings' or the mail's answer
// held back in turn, the others are shown without it, and as it comes no row on the screen moves, it's
// under them, and the row chosen with the keyboard is still the one; ticking and unticking move
// nothing; four boxes pressed where they were seen, with an answer coming halfway, are the four
// ticked. With @ alone and the files late, the list looks for them and the tabs are there. Just after
// a new word's rows take the last one's place, a press where another row was picks nothing. Keys
// pressed before a word's rows are there are for those rows: Enter picks the first, ↓ ↓ and Enter the
// third, and with none to pick Enter sends.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { startKit, checks, until, browser, page, shot, phoneFaults, noServiceWorker, TEST, listening } from '../lib/harness.mjs'

const { ok, done } = checks('mention-multi')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const kit = await startKit('mention-multi')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
// A meeting that's done, as the server keeps it, with a summary.
const meeting = (id, title, at) => {
  const d = path.join(kit.data, 'meetings', id)
  fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(d, 'meeting.json'), JSON.stringify({ id, title, startedAt: new Date(at).toISOString(), endedAt: new Date(+new Date(at) + 1800e3).toISOString(), status: 'done', seconds: 1800, kind: 'general', call: 'off', captures: [] }))
  fs.writeFileSync(path.join(d, 'summary.md'), `# ${title}\n\n- Notes from ${title.toLowerCase()}.\n`)
  fs.writeFileSync(path.join(d, 'transcript.jsonl'), `${JSON.stringify({ src: 'you', t0: 1, t1: 4, text: `Let's start the ${title.toLowerCase()}.`, engine: 'test' })}\n`)
}
const TITLES = ['Design review', 'Quarterly plan', 'Hiring sync', 'Launch checklist', 'Pricing call', 'Weekly standup', 'Customer interview', 'Board prep', 'Retro', 'Budget review', 'Roadmap walk-through']
// The @paths in a message, quoted or not.
const ats = (v) => [...String(v || '').matchAll(/@"([^"]+)"|@(\S+)/g)].map((m) => m[1] || m[2])
const got = () => { try { return fs.readFileSync(path.join(kit.home, 'claude-got.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }

try {
  await kit.api('/setup', { name: 'Tester' })
  // Newest first in the list: Roadmap walk-through (11 Nov) down to Design review (1 Nov).
  TITLES.forEach((title, i) => meeting(`2026-11-${String(i + 1).padStart(2, '0')}-m${i}`, title, `2026-11-${String(i + 1).padStart(2, '0')}T10:00:00Z`))
  const work = path.join(kit.home, 'launch')
  fs.mkdirSync(path.join(work, 'src'), { recursive: true })
  fs.mkdirSync(path.join(work, 'docs'), { recursive: true })
  for (const f of ['api.js', 'app.js', 'util.js']) fs.writeFileSync(path.join(work, 'src', f), 'export {}\n')
  for (let i = 1; i <= 21; i++) fs.writeFileSync(path.join(work, 'docs', `d${String(i).padStart(2, '0')}.md`), `# ${i}\n`)
  fs.writeFileSync(path.join(work, 'notes.md'), 'notes\n')
  fs.writeFileSync(path.join(work, 'plan.md'), 'plan\n')
  fs.writeFileSync(path.join(work, 'acme-brief.md'), 'brief\n')
  fs.writeFileSync(path.join(work, 'juniper.md'), 'juniper\n')
  spawnSync('git', ['init', '-q', work])
  await kit.api('/agents/catalog')
  const agent = await kit.api('/agents/launch', { kind: 'claude', cwd: work, label: 'Launch', newSpace: 'Launch', prompt: 'busy 1' })
  const pane = agent.paneId
  // ("busy 1": the stand-in takes messages, a second's work each, and logs each as it got it.)
  ok(!!(await until(async () => ((await kit.api('/fleet')).agents || []).some((a) => a.paneId === pane && a.sessionId), 30000, 300)), 'the agent is up')
  const mentions = await kit.api('/meetings/mentions?n=20')
  ok(mentions.meetings.length === 11, 'eleven meetings to mention', mentions.meetings.map((m) => m.title))

  // ---------- at a desk ----------
  const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
  await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
  await listening(p, 'bridge-open-agent')
  await p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), pane)
  const box = p.locator(`textarea[data-composer="${pane}"]`)
  await box.waitFor({ timeout: 20000 })
  const menu = p.locator('.mention-menu')
  const rowsOf = (pg) => pg.evaluate(() => [...document.querySelectorAll('.mention-menu .slash-item:not(.k-screen)')].map((e) => ({ kind: e.classList.contains('k-meeting') ? 'meeting' : e.classList.contains('k-jump') ? 'jump' : 'file', label: e.querySelector('b').innerText.trim(), on: e.classList.contains('on'), box: !!e.querySelector('.slash-tick'), ticked: e.getAttribute('aria-checked') === 'true' })))
  const rows = () => rowsOf(p)
  const foot = () => menu.locator('.slash-foot').innerText().then((s) => s.replace(/\s+/g, ' ').trim(), () => '')
  const add = menu.locator('.slash-add')
  const settle = async (fn, ms = 8000) => (await until(async () => { const r = await rows(); return fn(r) ? r : null }, ms, 100)) || rows()
  const type = async (s) => { await box.focus(); await box.pressSequentially(s, { delay: 30 }) }
  const clear = async () => { await box.fill(''); await p.keyboard.press('Escape'); await p.waitForTimeout(400) }
  // ↑/↓ until the row with this label is the chosen one.
  const moveTo = async (label) => {
    for (let i = 0; i < 40; i++) {
      const r = await rows()
      const at = r.findIndex((x) => x.on)
      const want = r.findIndex((x) => x.label === label)
      if (want < 0) return false
      if (at === want) return true
      await p.keyboard.press(want > at ? 'ArrowDown' : 'ArrowUp')
    }
    return false
  }
  const row = (label) => menu.locator('.slash-item', { has: p.locator('b', { hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) })

  // A single pick, as it was: Enter puts in the one and closes the list.
  await type('@')
  let r = await settle((x) => x.some((y) => y.label === 'Meetings') && x.some((y) => y.label === 'notes.md'))
  const meetRow = r.find((x) => x.label === 'Meetings')
  ok(r[0]?.kind === 'file' && meetRow?.kind === 'jump' && !meetRow.box && r.find((x) => x.label === 'src/')?.box === false && r.find((x) => x.label === 'notes.md')?.box === true, 'Files first; Meetings and folders have no box to tick; files do', r.map((x) => `${x.label}:${x.box}`))
  ok(/(⌘|Ctrl)-click tick several/.test(await foot()) && !await add.count(), 'the foot says ⌘/Ctrl-click ticks several; nothing ticked, no Add', await foot())
  await box.fill('')
  await type('@notes')
  await settle((x) => x[0]?.label === 'notes.md')
  await p.keyboard.press('Enter')
  ok(!!(await until(async () => (await box.inputValue()) === '@notes.md ', 5000, 100)) && !(await menu.count()), 'a single pick with Enter: that file, and the list closes', await box.inputValue())
  await clear()
  // Space while typing is a space: the word ends and the list goes, as ever.
  await type('@plan')
  await settle((x) => x.some((y) => y.label === 'plan.md'))
  await p.keyboard.press('Space')
  ok(!!(await until(async () => (await box.inputValue()) === '@plan ' && !(await menu.count()), 3000, 100)), 'Space while typing: a space, the list closes, nothing ticked', await box.inputValue())
  await clear()

  // ---------- files by keyboard ----------
  await type('@src/')
  r = await settle((x) => x.some((y) => y.label === 'app.js') && x.some((y) => y.label === 'util.js'))
  ok(await moveTo('app.js'), 'moved to app.js with ↓')
  await p.keyboard.press('Space')
  r = await settle((x) => x.find((y) => y.label === 'app.js')?.ticked)
  ok(r.find((x) => x.label === 'app.js')?.ticked && (await box.inputValue()) === '@src/' && await menu.count() === 1, 'Space after ↓: app.js ticked, nothing typed, the list stays open', [r.map((x) => `${x.label}:${x.ticked}`), await box.inputValue()])
  ok(/Space tick several/.test(await foot()) && await add.innerText() === 'Add 1 file', 'the foot says Space ticks, and Add counts one file', [await foot(), await add.innerText().catch(() => '')])
  await moveTo('api.js')
  await p.keyboard.press('Space')
  await moveTo('util.js')
  await p.keyboard.press('Space')
  await settle((x) => x.filter((y) => y.ticked).length === 3)
  ok(await add.innerText() === 'Add 3 files', 'three ticked: Add 3 files', await add.innerText().catch(() => ''))
  await p.keyboard.press('Space')
  r = await settle((x) => x.filter((y) => y.ticked).length === 2)
  ok(!r.find((x) => x.label === 'util.js')?.ticked && await add.innerText() === 'Add 2 files', 'Space again unticks it', r.map((x) => `${x.label}:${x.ticked}`))
  await shot(p, `${tag}mention-multi-files`)
  await p.keyboard.press('Enter')
  ok(!!(await until(async () => (await box.inputValue()) === '@src/app.js @src/api.js ', 5000, 100)) && !(await menu.count()), 'Enter: each as its own @path, in the order ticked, and the list closes', await box.inputValue())
  const multiFiles = await box.inputValue()
  await clear()
  // The same two picked one at a time: the same text.
  await type('@src/app')
  await settle((x) => x[0]?.label === 'app.js')
  await p.keyboard.press('Enter')
  await until(async () => (await box.inputValue()) === '@src/app.js ', 5000, 100)
  await type('@src/api')
  await settle((x) => x[0]?.label === 'api.js')
  await p.keyboard.press('Enter')
  ok(!!(await until(async () => (await box.inputValue()) === multiFiles, 5000, 100)), 'picked one by one, the message is the same', [await box.inputValue(), multiFiles])
  await clear()
  // Cleared straight after a pick, before the page's next frame (a quick hand, a busy computer, a
  // test's fill): it stays cleared; and what's typed straight after a pick goes where it's typed. The
  // page's frames are held from the pick until the select-all (or the first letter), then let go.
  // (The caret used to be put after a pick a frame later, undoing a select-all made in between, so
  // the Delete took nothing and the text came back with the next pick: mention-multi on Linux CI.)
  const holdFrames = () => p.evaluate(() => {
    const run = window.requestAnimationFrame
    const held = []
    window.requestAnimationFrame = (cb) => held.push(cb)
    window.__letFramesGo = () => { window.requestAnimationFrame = run; for (const cb of held.splice(0)) cb(performance.now()) }
  })
  const letFramesGo = () => p.evaluate(() => window.__letFramesGo())
  await type('@src/')
  await settle((x) => x.some((y) => y.label === 'app.js') && x.some((y) => y.label === 'api.js'))
  await moveTo('app.js')
  await p.keyboard.press('Space')
  await moveTo('api.js')
  await p.keyboard.press('Space')
  await settle((x) => x.filter((y) => y.ticked).length === 2)
  await holdFrames()
  await p.keyboard.press('Enter')
  await until(async () => (await box.inputValue()) === multiFiles, 5000, 100)
  await p.keyboard.press('ControlOrMeta+a')
  await letFramesGo()
  await p.keyboard.press('Delete')
  ok(!!(await until(async () => (await box.inputValue()) === '', 3000, 100)), 'several added, then all of it selected and deleted before the next frame: the box stays empty', await box.inputValue())
  await clear()
  await type('@notes')
  await settle((x) => x[0]?.label === 'notes.md')
  await holdFrames()
  await p.keyboard.press('Enter')
  await until(async () => (await box.inputValue()) === '@notes.md ', 5000, 100)
  await p.keyboard.type('h')
  await letFramesGo()
  await p.keyboard.type('i')
  ok(!!(await until(async () => (await box.inputValue()) === '@notes.md hi', 3000, 100)), 'typed straight after a pick, before the next frame: each letter goes where it\'s typed', await box.inputValue())
  await clear()

  // ---------- files by mouse ----------
  await type('@')
  await settle((x) => x.some((y) => y.label === 'plan.md'))
  await row('notes.md').click({ modifiers: ['ControlOrMeta'] })
  r = await settle((x) => x.find((y) => y.label === 'notes.md')?.ticked)
  ok(r.find((x) => x.label === 'notes.md')?.ticked && (await box.inputValue()) === '@' && await menu.count() === 1, '⌘/Ctrl-click ticks it, the list stays open', r.map((x) => `${x.label}:${x.ticked}`))
  await row('plan.md').locator('.slash-tick').click()
  r = await settle((x) => x.find((y) => y.label === 'plan.md')?.ticked)
  ok(r.find((x) => x.label === 'plan.md')?.ticked, 'a click on a row\'s box ticks it', r.map((x) => `${x.label}:${x.ticked}`))
  await row('src/').click()
  r = await settle((x) => x.some((y) => y.label === 'util.js'))
  ok((await box.inputValue()) === '@src/' && await add.innerText() === 'Add 2 files', 'a folder still opens with a click, and the ticks stay', [await box.inputValue(), await add.innerText().catch(() => '')])
  await row('util.js').click()
  r = await settle((x) => x.find((y) => y.label === 'util.js')?.ticked)
  ok(r.find((x) => x.label === 'util.js')?.ticked && await menu.count() === 1, 'with some ticked, a plain click ticks too', r.map((x) => `${x.label}:${x.ticked}`))
  await add.click()
  ok(!!(await until(async () => (await box.inputValue()) === '@notes.md @plan.md @src/util.js ', 5000, 100)) && !(await menu.count()), 'Add: all three, as their own @paths', await box.inputValue())
  // Esc drops the ticks.
  await type('@')
  await settle((x) => x.some((y) => y.label === 'notes.md'))
  await row('plan.md').click({ modifiers: ['ControlOrMeta'] })
  await settle((x) => x.find((y) => y.label === 'plan.md')?.ticked)
  await p.keyboard.press('Escape')
  ok(!!(await until(async () => !(await menu.count()), 3000, 100)) && (await box.inputValue()) === '@notes.md @plan.md @src/util.js @', 'Esc: the list closes and nothing ticked goes in', await box.inputValue())
  await clear()

  // ---------- meetings by keyboard ----------
  await type('@')
  await settle((x) => x.some((y) => y.label === 'Meetings'))
  await menu.locator('.mention-scope', { hasText: 'Meetings' }).click()
  r = await settle((x) => x.length === 11 && x.every((y) => y.kind === 'meeting'))
  ok(r.every((x) => x.box) && r[0].label === 'Roadmap walk-through', 'Meetings: each with a box to tick', r.map((x) => x.label))
  ok(/Space tick several/.test(await foot()), 'Meetings picked: Space ticks straight away', await foot())
  await p.keyboard.press('Space')
  await p.keyboard.press('ArrowDown')
  await p.keyboard.press('ArrowDown')
  await p.keyboard.press('Space')
  r = await settle((x) => x.filter((y) => y.ticked).length === 2)
  ok(r.filter((x) => x.ticked).map((x) => x.label).join() === 'Roadmap walk-through,Retro' && await add.innerText() === 'Add 2 meetings', 'two meetings ticked: Add 2 meetings', [r.filter((x) => x.ticked).map((x) => x.label), await add.innerText().catch(() => '')])
  await shot(p, `${tag}mention-multi-meetings`)
  await p.keyboard.press('Enter')
  const two = await until(async () => { const v = await box.inputValue(); return ats(v).length === 2 && v }, 15000, 200)
  const paths = ats(two)
  ok(!!two && two.endsWith(' ') && !(await menu.count()), 'Enter: each meeting as its own @path, and the list closes', two)
  ok(paths.length === 2 && /^# Roadmap walk-through\n/.test(fs.readFileSync(paths[0], 'utf8')) && /^# Retro\n/.test(fs.readFileSync(paths[1], 'utf8')), 'each the file the agent reads, with that meeting\'s summary, in the order ticked', paths)
  // Picked one at a time: the same @paths.
  await clear()
  for (const t of ['Roadmap', 'Retro']) {
    await type('@')
    await settle((x) => x.some((y) => y.label === 'Meetings'))
    await menu.locator('.mention-scope', { hasText: 'Meetings' }).click()
    await settle((x) => x.length === 11)
    await type(t)
    await settle((x) => x[0]?.label.startsWith(t))
    await p.keyboard.press('Enter')
    await until(async () => / $/.test(await box.inputValue()) && !(await menu.count()), 15000, 200)
    await p.waitForTimeout(200)
  }
  ok((await box.inputValue()) === two, 'picked one by one, the message is the same', [await box.inputValue(), two])

  // Not twice: ticking one the message has already, and another, puts in only the other.
  await type('@')
  await settle((x) => x.some((y) => y.label === 'Meetings'))
  await menu.locator('.mention-scope', { hasText: 'Meetings' }).click()
  await settle((x) => x.length === 11)
  await p.keyboard.press('Space')
  await moveTo('Board prep')
  await p.keyboard.press('Space')
  await settle((x) => x.filter((y) => y.ticked).length === 2)
  await p.keyboard.press('Enter')
  const three = await until(async () => { const v = await box.inputValue(); return ats(v).length === 3 && v }, 15000, 200)
  ok(!!three && three.startsWith(two) && ats(three).filter((x) => x === paths[0]).length === 1 && /^# Board prep\n/.test(fs.readFileSync(ats(three)[2], 'utf8')), 'one already in the message isn\'t put in again; the other is', three)

  // The agent gets each mention, as sent.
  await p.waitForTimeout(200)
  await type('compare these')
  const sent = await box.inputValue()
  await p.keyboard.press('Enter')
  const took = await until(() => got().find((x) => x.text.includes('compare these')), 20000, 200)
  ok(!!took && took.text === sent.trim() && ats(took.text).join('\n') === ats(three).join('\n') && new Set(ats(took.text)).size === 3, 'the agent gets the message with each meeting\'s @path, once', took?.text || got())
  await until(async () => (await box.inputValue()) === '', 5000, 100)

  // ---------- at most 10 meetings, 20 files ----------
  await type('@')
  await settle((x) => x.some((y) => y.label === 'Meetings'))
  await menu.locator('.mention-scope', { hasText: 'Meetings' }).click()
  await settle((x) => x.length === 11)
  for (let i = 0; i < 11; i++) { await p.keyboard.press('Space'); await p.keyboard.press('ArrowDown') }
  r = await settle((x) => x.filter((y) => y.ticked).length === 10)
  ok(r.filter((x) => x.ticked).length === 10 && !r[10].ticked, 'the eleventh meeting isn\'t ticked', r.map((x) => `${x.label}:${x.ticked}`))
  ok(/Up to 10 meetings at once/.test(await foot()) && await add.innerText() === 'Add 10 meetings', 'the list says it: up to 10 meetings at once', [await foot(), await add.innerText().catch(() => '')])
  await shot(p, `${tag}mention-multi-cap`)
  await p.keyboard.press('Escape')
  await clear()
  await type('@docs/')
  await settle((x) => x.filter((y) => y.kind === 'file' && /^d\d+\.md$/.test(y.label)).length === 21)
  await moveTo('d01.md')
  for (let i = 0; i < 21; i++) { await p.keyboard.press('Space'); await p.keyboard.press('ArrowDown') }
  r = await settle((x) => x.filter((y) => y.ticked).length === 20)
  ok(r.filter((x) => x.ticked).length === 20 && !r.find((x) => x.label === 'd21.md')?.ticked && /Up to 20 files at once/.test(await foot()), 'files: 20 ticked at most, and the list says so', [r.filter((x) => x.ticked).length, await foot()])
  await p.keyboard.press('Enter')
  const docs = await until(async () => { const v = await box.inputValue(); return (v.match(/@docs\/d\d+\.md/g) || []).length === 20 && v }, 5000, 100)
  ok(!!docs && !docs.includes('d21.md'), 'Enter: the 20, each its own @path', docs)
  await clear()
  ok(!errors.length, 'no page errors', errors)
  await ctx.close()

  // ---------- dark, at a desk (screenshot) ----------
  {
    const dk = await page(b, kit.url, { mode: 'dark', theme: 'midnight' })
    await dk.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await listening(dk.p, 'bridge-open-agent')
    await dk.p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), pane)
    const dbox = dk.p.locator(`textarea[data-composer="${pane}"]`)
    await dbox.waitFor({ timeout: 20000 })
    await dbox.focus()
    await dbox.pressSequentially('@', { delay: 30 })
    await until(async () => (await rowsOf(dk.p)).some((y) => y.label === 'Meetings'), 8000, 100)
    await dk.p.locator('.mention-menu .mention-scope', { hasText: 'Meetings' }).click()
    await until(async () => (await rowsOf(dk.p)).length === 11, 8000, 100)
    await dk.p.keyboard.press('Space')
    await dk.p.keyboard.press('ArrowDown')
    await dk.p.keyboard.press('ArrowDown')
    await dk.p.keyboard.press('Space')
    await dk.p.keyboard.press('ArrowDown')
    const dr = await until(async () => { const x = await rowsOf(dk.p); return x.filter((y) => y.ticked).length === 2 && x }, 5000, 100)
    ok(!!dr, 'dark: two ticked', await rowsOf(dk.p))
    await shot(dk.p, `${tag}mention-multi-dark`)
    await dk.p.keyboard.press('Escape')
    await dbox.fill('')
    await dk.p.waitForTimeout(400)
    ok(!dk.errors.length, 'no page errors in dark', dk.errors)
    await dk.ctx.close()
  }

  // ---------- on a phone ----------
  for (const look of [{ mode: 'dark', theme: 'midnight' }, { mode: 'light', theme: 'sky' }]) {
    const ph = await page(b, kit.url, { ...look, phone: true })
    await ph.p.waitForSelector('.tabbar button', { timeout: 20000 })
    await listening(ph.p, 'bridge-open-agent')
    await ph.p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), pane)
    const pbox = ph.p.locator(`textarea[data-composer="${pane}"]`)
    await pbox.waitFor({ timeout: 20000 })
    await pbox.focus()
    await pbox.pressSequentially('@', { delay: 30 })
    const pmenu = ph.p.locator('.mention-menu')
    const prow = (label) => pmenu.locator('.slash-item', { has: ph.p.locator('b', { hasText: new RegExp(`^${label}$`) }) })
    let pr = await until(async () => { const x = await rowsOf(ph.p); return x.some((y) => y.label === 'notes.md') && x }, 10000, 100) || await rowsOf(ph.p)
    const tickBox = await prow('notes.md').locator('.slash-tick').boundingBox()
    ok(pr.find((x) => x.label === 'notes.md')?.box && tickBox && tickBox.width >= 44 && tickBox.height >= 44 && await prow('notes.md').locator('.slash-tick').isVisible(), `${look.mode} phone: each file has a box, shown, a whole 44 px to tap`, tickBox)
    await pmenu.locator('.mention-scope', { hasText: 'Meetings' }).tap()
    pr = await until(async () => { const x = await rowsOf(ph.p); return x.length === 11 && x }, 10000, 100) || await rowsOf(ph.p)
    await prow('Roadmap walk-through').locator('.slash-tick').tap()
    await prow('Pricing call').locator('.slash-tick').tap()
    pr = await until(async () => { const x = await rowsOf(ph.p); return x.filter((y) => y.ticked).length === 2 && x }, 5000, 100) || await rowsOf(ph.p)
    const padd = pmenu.locator('.slash-add')
    const addBox = await padd.boundingBox().catch(() => null)
    ok(pr.filter((x) => x.ticked).map((x) => x.label).join() === 'Roadmap walk-through,Pricing call' && await padd.innerText() === 'Add 2 meetings' && addBox?.height >= 44 && (await pbox.inputValue()) === '@', `${look.mode} phone: two boxes tapped, ticked, with Add 2 meetings a whole 44 px`, [pr.map((x) => `${x.label}:${x.ticked}`), addBox])
    const pf = await phoneFaults(ph.p, '.mention-menu')
    ok(!Object.keys(pf).length, `${look.mode} phone: the list fits (nothing past its edge, sideways or cut off; each target 40 px and uncovered)`, pf)
    await shot(ph.p, `${tag}mention-multi-phone-${look.mode}`)
    await padd.tap()
    const pv = await until(async () => { const v = await pbox.inputValue(); return ats(v).length === 2 && v }, 15000, 200)
    await ph.p.waitForTimeout(200)
    ok(!!pv && /^# Roadmap walk-through\n/.test(fs.readFileSync(ats(pv)[0], 'utf8')) && /^# Pricing call\n/.test(fs.readFileSync(ats(pv)[1], 'utf8')), `${look.mode} phone: Add puts in both`, pv)
    if (look.mode === 'dark') {
      // Files on a phone, and a single tap as it was.
      await pbox.pressSequentially('@src/', { delay: 30 })
      await until(async () => (await rowsOf(ph.p)).some((y) => y.label === 'util.js'), 8000, 100)
      await prow('app.js').locator('.slash-tick').tap()
      await prow('util.js').locator('.slash-tick').tap()
      await until(async () => (await rowsOf(ph.p)).filter((y) => y.ticked).length === 2, 5000, 100)
      ok(await padd.innerText() === 'Add 2 files', 'phone: two files tapped, Add 2 files', await padd.innerText().catch(() => ''))
      await padd.tap()
      ok(!!(await until(async () => (await pbox.inputValue()).endsWith(' @src/app.js @src/util.js '), 5000, 100)), 'phone: Add puts in both files', await pbox.inputValue())
      await ph.p.waitForTimeout(200)
      await pbox.pressSequentially('@plan', { delay: 30 })
      await until(async () => (await rowsOf(ph.p)).some((y) => y.label === 'plan.md'), 8000, 100)
      await prow('plan.md').tap()
      ok(!!(await until(async () => (await pbox.inputValue()).endsWith(' @plan.md ') && !(await pmenu.count()), 5000, 100)), 'phone: a tap on the row itself picks that one, as it did', await pbox.inputValue())
    }
    await pbox.fill('')
    await ph.p.waitForTimeout(400)
    ok(!ph.errors.length, `no page errors on the ${look.mode} phone`, ph.errors)
    await ph.ctx.close()
  }

  // ---------- a word several meetings share ----------
  // Four called Acme, one the newest of all: a word after @ lists every one of them, the oldest (the
  // first one held) too, to tick together, at a desk and on a phone.
  meeting('2026-12-01-acme1', 'Acme kickoff', '2026-12-01T10:00:00Z')
  meeting('2026-12-03-acme2', 'Acme pricing', '2026-12-03T10:00:00Z')
  meeting('2026-12-05-acme3', 'Acme launch plan', '2026-12-05T10:00:00Z')
  meeting('2026-12-08-acme4', 'Acme weekly', '2026-12-08T10:00:00Z')
  const ACME = ['Acme weekly', 'Acme launch plan', 'Acme pricing', 'Acme kickoff']
  const firstLine = (f) => fs.readFileSync(f, 'utf8').split('\n')[0]
  // @ and a word, the word once @'s own list is there: the files with it are known then, so on a slow
  // computer too they're in time, and first.
  const typeAt = async (pg, bx, word, file) => {
    await bx.focus()
    await bx.pressSequentially('@', { delay: 30 })
    await until(async () => (await rowsOf(pg)).some((y) => y.label === file), 10000, 50)
    await bx.pressSequentially(word, { delay: 30 })
  }
  {
    const { ctx: actx, p: ap, errors: aerrors } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
    await ap.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await listening(ap, 'bridge-open-agent')
    await ap.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), pane)
    const abox = ap.locator(`textarea[data-composer="${pane}"]`)
    await abox.waitFor({ timeout: 20000 })
    const amenu = ap.locator('.mention-menu')
    const arows = () => rowsOf(ap)
    const asettle = async (fn, ms = 8000) => (await until(async () => { const x = await arows(); return fn(x) ? x : null }, ms, 100)) || arows()
    const meetingsIn = (x) => x.filter((y) => y.kind === 'meeting').map((y) => y.label)
    const arow = (label) => amenu.locator('.slash-item', { has: ap.locator('b', { hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) })
    await typeAt(ap, abox, 'acme', 'acme-brief.md')
    // (Settled once the files are the ones with the word: until their answer comes, the folder's show.)
    r = await asettle((x) => meetingsIn(x).join() === ACME.join() && x.filter((y) => y.kind === 'file').map((y) => y.label).join() === 'acme-brief.md')
    const firstMeeting = r.findIndex((x) => x.kind === 'meeting')
    ok(meetingsIn(r).join() === ACME.join() && !r.some((x) => x.kind === 'jump') && r[0]?.label === 'acme-brief.md' && r.slice(0, firstMeeting).every((x) => x.kind === 'file'), '@acme: the file with it first, then all four meetings with it, the newest first and the first one held too', r.map((x) => `${x.kind}:${x.label}`))
    await ap.keyboard.press('ArrowDown')
    await ap.keyboard.press('ArrowUp')
    for (let i = 0; i < firstMeeting; i++) await ap.keyboard.press('ArrowDown')
    for (let i = 0; i < 4; i++) { await ap.keyboard.press('Space'); await ap.keyboard.press('ArrowDown') }
    r = await asettle((x) => x.filter((y) => y.ticked).length === 4)
    ok(r.filter((x) => x.ticked).map((x) => x.label).join() === ACME.join() && await amenu.locator('.slash-add').innerText() === 'Add 4 meetings', 'each ticked, Add 4 meetings', [r.map((x) => `${x.label}:${x.ticked}`), await amenu.locator('.slash-add').innerText().catch(() => '')])
    await shot(ap, `${tag}mention-multi-word`)
    await ap.keyboard.press('Enter')
    const four = await until(async () => { const v = await abox.inputValue(); return ats(v).length === 4 && v }, 15000, 200)
    ok(!!four && ats(four).map(firstLine).join() === ACME.map((x) => `# ${x}`).join(), 'Enter: all four go in, Acme kickoff too', four)
    await abox.fill('')
    await ap.keyboard.press('Escape')
    await ap.waitForTimeout(400)

    // On a phone: the same four, each with its box to tap.
    {
      const ph = await page(b, kit.url, { mode: 'dark', theme: 'midnight', phone: true })
      await ph.p.waitForSelector('.tabbar button', { timeout: 20000 })
      await listening(ph.p, 'bridge-open-agent')
      await ph.p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), pane)
      const pbox = ph.p.locator(`textarea[data-composer="${pane}"]`)
      await pbox.waitFor({ timeout: 20000 })
      await typeAt(ph.p, pbox, 'acme', 'acme-brief.md')
      const pmenu = ph.p.locator('.mention-menu')
      let pr = await until(async () => { const x = await rowsOf(ph.p); return meetingsIn(x).join() === ACME.join() && x }, 10000, 100) || await rowsOf(ph.p)
      ok(meetingsIn(pr).join() === ACME.join() && pr.filter((x) => x.kind === 'meeting').every((x) => x.box), 'phone, @acme: all four, each with a box', pr.map((x) => `${x.kind}:${x.label}`))
      for (const label of ACME) await pmenu.locator('.slash-item', { has: ph.p.locator('b', { hasText: new RegExp(`^${label}$`) }) }).locator('.slash-tick').tap()
      pr = await until(async () => { const x = await rowsOf(ph.p); return x.filter((y) => y.ticked).length === 4 && x }, 5000, 100) || await rowsOf(ph.p)
      ok(pr.filter((x) => x.ticked).length === 4 && await pmenu.locator('.slash-add').innerText() === 'Add 4 meetings', 'phone: all four tapped, Add 4 meetings', pr.map((x) => `${x.label}:${x.ticked}`))
      const pf = await phoneFaults(ph.p, '.mention-menu')
      ok(!Object.keys(pf).length, 'phone: the list fits', pf)
      await shot(ph.p, `${tag}mention-multi-word-phone`)
      await pmenu.locator('.slash-add').tap()
      const pv = await until(async () => { const v = await pbox.inputValue(); return ats(v).length === 4 && v }, 15000, 200)
      ok(!!pv && ats(pv).map(firstLine).join() === ACME.map((x) => `# ${x}`).join(), 'phone: Add puts in all four, Acme kickoff too', pv)
      await pbox.fill('')
      await ph.p.waitForTimeout(400)
      ok(!ph.errors.length, 'no page errors on the phone', ph.errors)
      await ph.ctx.close()
    }

    // More than five: the latest four, then a row for them all, which is Meetings with the word kept
    // (what's ticked stays ticked there).
    meeting('2026-11-20-acme5', 'Acme hiring', '2026-11-20T10:00:00Z')
    meeting('2026-11-24-acme6', 'Acme retro', '2026-11-24T10:00:00Z')
    meeting('2026-11-28-acme7', 'Acme board prep', '2026-11-28T10:00:00Z')
    await typeAt(ap, abox, 'acme', 'acme-brief.md')
    // (Until the word's own rows are there, the list is still @'s, with its Meetings row.)
    r = await asettle((x) => x.some((y) => y.label === '3 more meetings') && x.some((y) => y.label === 'acme-brief.md'))
    const more = r.find((x) => x.kind === 'jump')
    ok(r[0]?.kind === 'file' && meetingsIn(r).join() === ACME.join() && more?.label === '3 more meetings' && r.indexOf(more) > r.findIndex((x) => x.label === 'acme-brief.md'), 'seven with it: matching files first, then the latest four meetings and a row for the 3 more', r.map((x) => `${x.kind}:${x.label}`))
    const moreDesc = await amenu.locator('.slash-item.k-jump .slash-desc').innerText().catch(() => '')
    ok(moreDesc === 'Every meeting matching "acme"', 'the row says what it opens', moreDesc)
    await shot(ap, `${tag}mention-multi-word-more`)
    await arow('Acme weekly').click({ modifiers: ['ControlOrMeta'] })
    await asettle((x) => x.find((y) => y.label === 'Acme weekly')?.ticked)
    await amenu.locator('.slash-item.k-jump').click()
    r = await asettle((x) => x.length === 7 && x.every((y) => y.kind === 'meeting'))
    ok(meetingsIn(r).join() === [...ACME, 'Acme board prep', 'Acme retro', 'Acme hiring'].join() && await amenu.locator('.slash-title').innerText() === 'Meetings matching "acme"' && await abox.inputValue() === '@acme', 'picked: Meetings matching "acme", all seven, the word kept', [r.map((x) => x.label), await abox.inputValue()])
    ok(r.find((x) => x.label === 'Acme weekly')?.ticked, 'Acme weekly, ticked before, still ticked', r.map((x) => `${x.label}:${x.ticked}`))
    await arow('Acme hiring').click()
    r = await asettle((x) => x.filter((y) => y.ticked).length === 2)
    ok(r.filter((x) => x.ticked).map((x) => x.label).join() === 'Acme weekly,Acme hiring' && await amenu.locator('.slash-add').innerText() === 'Add 2 meetings', 'the oldest ticked there too: Add 2 meetings', r.map((x) => `${x.label}:${x.ticked}`))
    await ap.keyboard.press('Enter')
    const both = await until(async () => { const v = await abox.inputValue(); return ats(v).length === 2 && v }, 15000, 200)
    ok(!!both && ats(both).map(firstLine).join() === '# Acme weekly,# Acme hiring', 'Enter: both go in', both)
    await abox.fill('')
    await ap.keyboard.press('Escape')
    await ap.waitForTimeout(400)

    // More meetings than Meetings lists (20, the latest first): its end says older ones are found by
    // their name.
    for (let i = 1; i <= 3; i++) meeting(`2026-10-0${i}-old${i}`, `Sprint ${i}`, `2026-10-0${i}T10:00:00Z`)
    ok((await kit.api('/meetings/mentions?n=30')).meetings.length === 21, 'twenty-one meetings now')
    await abox.focus()
    await abox.pressSequentially('@', { delay: 30 })
    await asettle((x) => x.some((y) => y.label === 'Meetings'))
    await amenu.locator('.mention-scope', { hasText: 'Meetings' }).click()
    r = await asettle((x) => x.length === 20 && x.every((y) => y.kind === 'meeting'))
    const end = () => amenu.locator('.slash-more').innerText().catch(() => '')
    ok(r.length === 20 && r[0].label === 'Acme weekly' && !r.some((x) => x.label === 'Sprint 1') && await end() === 'These are the latest 20. Type more of a name to find an older one.', 'Meetings: the latest 20, and at its end how to find an older one', [r.length, r.at(-1)?.label, await end()])
    await amenu.locator('.slash-more').scrollIntoViewIfNeeded().catch(() => {})
    await shot(ap, `${tag}mention-multi-older`)
    await abox.pressSequentially('sprint', { delay: 30 })
    r = await asettle((x) => x.length === 3)
    ok(r.map((x) => x.label).join() === 'Sprint 3,Sprint 2,Sprint 1' && !(await amenu.locator('.slash-more').count()), 'typed: the older ones, and nothing more to say', r.map((x) => x.label))
    await abox.fill('')
    await ap.keyboard.press('Escape')
    await ap.waitForTimeout(400)
    ok(!aerrors.length, 'no page errors', aerrors)
    await actx.close()

    // The row for them all, and the end of Meetings, on a phone.
    const ph = await page(b, kit.url, { mode: 'light', theme: 'sky', phone: true })
    await ph.p.waitForSelector('.tabbar button', { timeout: 20000 })
    await listening(ph.p, 'bridge-open-agent')
    await ph.p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), pane)
    const pbox = ph.p.locator(`textarea[data-composer="${pane}"]`)
    await pbox.waitFor({ timeout: 20000 })
    await typeAt(ph.p, pbox, 'acme', 'acme-brief.md')
    const pmenu = ph.p.locator('.mention-menu')
    let pr = await until(async () => { const x = await rowsOf(ph.p); return x.some((y) => y.label === '3 more meetings') && x.some((y) => y.label === 'acme-brief.md') && x }, 15000, 100) || await rowsOf(ph.p)
    const moreH = await pmenu.locator('.slash-item.k-jump').boundingBox().then((x) => x?.height || 0, () => 0)
    ok(pr[0]?.kind === 'file' && meetingsIn(pr).join() === ACME.join() && pr.some((x) => x.kind === 'jump' && x.label === '3 more meetings') && moreH >= 44, 'phone, seven with it: matching files first, then the latest four meetings and the row for the 3 more, a whole 44 px', [pr.map((x) => `${x.kind}:${x.label}`), moreH])
    let pf = await phoneFaults(ph.p, '.mention-menu')
    ok(!Object.keys(pf).length, 'phone: the list fits, the row too', pf)
    await shot(ph.p, `${tag}mention-multi-word-more-phone`)
    await pmenu.locator('.slash-item.k-jump').tap()
    pr = await until(async () => { const x = await rowsOf(ph.p); return x.length === 7 && x.every((y) => y.kind === 'meeting') && x }, 10000, 100) || await rowsOf(ph.p)
    ok(pr.length === 7, 'phone: tapped, all seven', pr.map((x) => x.label))
    await pmenu.locator('.mention-jump', { hasText: 'Files and meetings' }).tap()
    await pbox.fill('')
    await pbox.pressSequentially('@', { delay: 30 })
    await until(async () => (await rowsOf(ph.p)).some((y) => y.label === 'Meetings'), 10000, 100)
    await pmenu.locator('.mention-scope', { hasText: 'Meetings' }).tap()
    pr = await until(async () => { const x = await rowsOf(ph.p); return x.length === 20 && x }, 10000, 100) || await rowsOf(ph.p)
    const pend = pmenu.locator('.slash-more')
    await pend.scrollIntoViewIfNeeded().catch(() => {})
    ok(pr.length === 20 && await pend.isVisible() && await pend.innerText() === 'These are the latest 20. Type more of a name to find an older one.', 'phone, Meetings: the latest 20, and at its end how to find an older one', [pr.length, await pend.innerText().catch(() => '')])
    pf = await phoneFaults(ph.p, '.mention-menu')
    ok(!Object.keys(pf).length, 'phone: the list fits, its end too', pf)
    await shot(ph.p, `${tag}mention-multi-older-phone`)
    await pbox.fill('')
    await ph.p.waitForTimeout(400)
    ok(!ph.errors.length, 'no page errors on the phone', ph.errors)
    await ph.ctx.close()
  }

  // ---------- the rows stay still ----------
  // A word a file, three meetings and an email share, each source answering when it's let.
  meeting('2026-12-10-jun1', 'Juniper kickoff', '2026-12-10T10:00:00Z')
  meeting('2026-12-11-jun2', 'Juniper pricing', '2026-12-11T10:00:00Z')
  meeting('2026-12-12-jun3', 'Juniper weekly', '2026-12-12T10:00:00Z')
  const JUNIPER = { files: ['juniper.md'], meetings: ['Juniper weekly', 'Juniper pricing', 'Juniper kickoff'], mail: ['Juniper invoice'] }
  for (const [name, look] of [['desk', { mode: 'light', theme: 'sky' }], ['phone', { mode: 'dark', theme: 'midnight', phone: true }]]) {
    // Held: a source's answers wait here until they're let go. Its mail is made up (the harness turns
    // away the real one). (Through the page's service worker, WebKit's requests would pass them by.)
    const held = new Map()
    const hold = (what) => { let go; const until = new Promise((res) => { go = res }); held.set(what, { until, go }) }
    const letGo = (what) => { held.get(what)?.go(); held.delete(what) }
    const before = async (c) => {
      await noServiceWorker(c)
      await c.route(/\/api\/agents\/[^/]+\/mentions\?/, async (route) => { await held.get('files')?.until; await route.continue().catch(() => {}) })
      await c.route(/\/api\/meetings\/mentions\?/, async (route) => { await held.get('meetings')?.until; await route.continue().catch(() => {}) })
      await c.route(/\/api\/mail\/mentions\?/, async (route) => {
        const u = new URL(route.request().url())
        if (!u.searchParams.get('here')) await held.get('mail')?.until
        const q = (u.searchParams.get('q') || '').toLowerCase()
        await route.fulfill({ json: { available: true, reason: null, setup: null, here: 'Studio', from: [], unreachable: [], messages: [{ id: '91', subject: 'Juniper invoice', from: 'Kim Ito', mine: false, received: '2026-12-09T10:00:00Z' }].filter((m) => m.subject.toLowerCase().includes(q)) } }).catch(() => {})
      })
    }
    const s = await page(b, kit.url, { ...look, before })
    await s.p.waitForSelector(look.phone ? '.tabbar button' : '.rail-nav-btn', { timeout: 20000 })
    await listening(s.p, 'bridge-open-agent')
    await s.p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), pane)
    const sbox = s.p.locator(`textarea[data-composer="${pane}"]`)
    await sbox.waitFor({ timeout: 20000 })
    // Each row where it is on the screen, and where its box to tick is.
    const places = () => s.p.evaluate(() => {
      const list = document.querySelector('.mention-menu .slash-list')?.getBoundingClientRect()
      const at = (e) => { const r = e.getBoundingClientRect(); return { top: Math.round(r.top), x: r.left + r.width / 2, y: r.top + r.height / 2 } }
      return [...document.querySelectorAll('.mention-menu .slash-item')].map((e) => {
        const p = at(e)
        const tick = e.querySelector('.slash-tick')
        return { label: e.querySelector('b').innerText.trim(), ...p, on: e.classList.contains('on'), ticked: e.getAttribute('aria-checked') === 'true', shown: p.y > list.top && p.y < list.bottom, starts: p.top >= list.top && p.top < list.bottom - 8, tick: tick && at(tick) }
      })
    })
    const labels = (x) => x.map((r) => r.label)
    // There, and the same for a while: laid out.
    const still = async (fn, ms = 10000) => {
      let last = ''
      let since = 0
      return (await until(async () => {
        const x = await places()
        const now = JSON.stringify(x.map((r) => [r.label, r.top]))
        if (now !== last) { last = now; since = Date.now() }
        return fn(x) && Date.now() - since > 600 ? x : null
      }, ms, 60)) || places()
    }
    const movedFrom = (was, now) => was.filter((r) => r.shown).map((r) => [r.label, r.top, now.find((n) => n.label === r.label)?.top]).filter(([, a, z]) => z === undefined || Math.abs(a - z) > 1)
    const empty = async () => { await sbox.fill(''); await s.p.keyboard.press('Escape'); await s.p.waitForTimeout(400) }
    const all = [...JUNIPER.files, ...JUNIPER.meetings, ...JUNIPER.mail]

    for (const what of ['files', 'meetings', 'mail']) {
      // (A word nothing has first, so there's no last answer whose rows would do meanwhile.)
      await sbox.focus()
      await sbox.pressSequentially('@zzyx', { delay: 30 })
      await still((x) => !x.length)
      await empty()
      hold(what)
      if (what === 'files') {
        await sbox.focus()
        await sbox.pressSequentially('@juniper', { delay: 30 })
      } else await typeAt(s.p, sbox, 'juniper', 'juniper.md')
      const rest = all.filter((l) => !JUNIPER[what].includes(l))
      const was = await still((x) => labels(x).join() === rest.join())
      ok(labels(was).join() === rest.join(), `${name}, the ${what} late: the others are shown without waiting for it`, labels(was))
      await s.p.keyboard.press('ArrowDown')
      await s.p.keyboard.press('ArrowDown')
      const chosen = rest[Math.min(2, rest.length - 1)]
      await until(async () => (await places()).find((x) => x.on)?.label === chosen, 3000, 50)
      if (what === 'mail') await shot(s.p, `${tag}mention-multi-late-${name}`)
      letGo(what)
      const now = await still((x) => JUNIPER[what].every((l) => labels(x).includes(l)))
      ok(labels(now).join() === [...rest, ...JUNIPER[what]].join() && !movedFrom(was, now).length, `${name}: as the ${what} come, no row moves, and they're under the others`, [labels(now), movedFrom(was, now)])
      ok(now.find((x) => x.label === JUNIPER[what][0])?.starts, `${name}: the first of the ${what} is in sight, with no scrolling`, now)
      ok(now.find((x) => x.on)?.label === chosen, `${name}: the row chosen with ↓ is still the one`, now.map((x) => `${x.label}:${x.on}`))
      if (what === 'files') await shot(s.p, `${tag}mention-multi-late-files-${name}`)
      await empty()
    }

    // @ alone, the files late: the tabs meanwhile, no row that would be in another place once they come.
    hold('files')
    await sbox.focus()
    await sbox.pressSequentially('@', { delay: 30 })
    await until(async () => /Looking…/.test(await s.p.locator('.mention-menu .slash-empty').innerText({ timeout: 500 }).catch(() => '')), 5000, 50)
    const alone = labels(await places())
    const tabs = await s.p.locator('.mention-menu .mention-scope').allInnerTexts()
    ok(!alone.length && tabs.length === 3, `${name}, @ alone and the files late: Files, Meetings and Mail over the list, which is looking`, [alone, tabs])
    letGo('files')
    const listed = labels(await still((x) => labels(x).includes('juniper.md') && labels(x).includes('Meetings')))
    ok(listed[0] === 'docs/' && listed.indexOf('Meetings') > listed.indexOf('plan.md'), `${name}: then the files, and Meetings under them`, listed)
    await empty()

    // All in time: the files first. Ticking the first and unticking it again move nothing.
    await typeAt(s.p, sbox, 'juniper', 'juniper.md')
    let was = await still((x) => labels(x).join() === all.join())
    ok(labels(was).join() === all.join(), `${name}, all in time: the file first, then the meetings, then the mail`, labels(was))
    await shot(s.p, `${tag}mention-multi-still-${name}`)
    const press = async (at) => { if (at) await (look.phone ? s.p.touchscreen.tap(at.x, at.y) : s.p.mouse.click(at.x, at.y)) }
    if (!look.phone) await s.p.keyboard.press('ArrowDown')
    const tickAt = (l) => was.find((x) => x.label === l)?.tick
    await press(tickAt('Juniper weekly'))
    let now = await still((x) => x.find((r) => r.label === 'Juniper weekly')?.ticked)
    const foot = () => s.p.locator('.mention-menu .slash-add').boundingBox({ timeout: 2000 }).then((x) => x?.y || 0, () => 0)
    const footAt = await foot()
    ok(now.find((x) => x.label === 'Juniper weekly')?.ticked && !movedFrom(was, now).length, `${name}: the first one ticked, no row moves`, movedFrom(was, now))
    ok(footAt > Math.max(...now.filter((x) => x.shown).map((x) => x.y)), `${name}: and Add is under them`, [footAt, now])
    await press(tickAt('Juniper weekly'))
    now = await still((x) => !x.some((r) => r.ticked))
    ok(!now.some((x) => x.ticked) && !movedFrom(was, now).length, `${name}: unticked, no row moves`, movedFrom(was, now))
    await empty()

    // Four boxes pressed where they were seen, one straight after the other, the file's answer coming
    // halfway: the four ticked. (Its answer is held for the whole word, so three meetings show first;
    // the fourth is the file, where it then is.)
    hold('files')
    await sbox.focus()
    await sbox.pressSequentially('@juniper', { delay: 30 })
    was = await still((x) => JUNIPER.meetings.every((l) => labels(x).includes(l)))
    await press(tickAt('Juniper weekly'))
    letGo('files')
    await until(async () => labels(await places()).includes('juniper.md'), 8000, 20)
    await press(tickAt('Juniper pricing'))
    await press(tickAt('Juniper kickoff'))
    const file = (await places()).find((x) => x.label === 'juniper.md')
    await press(file?.tick)
    now = await still((x) => x.filter((r) => r.ticked).length === 4)
    ok(now.filter((x) => x.ticked).map((x) => x.label).sort().join() === [...JUNIPER.meetings, 'juniper.md'].sort().join() && await sbox.inputValue() === '@juniper', `${name}: four boxes pressed in a row with an answer coming between: those four ticked, the list still open`, [now.map((x) => `${x.label}:${x.ticked}`), await sbox.inputValue()])
    await empty()

    // A new word's rows take the place of the last one's: in the first frame they're there, and just
    // after, a press where another row was is nobody's; a moment later it's the row's that's there.
    await sbox.focus()
    await sbox.pressSequentially('@', { delay: 30 })
    await still((x) => labels(x).includes('juniper.md') && labels(x).includes('Meetings'))
    const watched = s.p.evaluate(() => new Promise((res) => {
      const list = () => document.querySelector('.mention-menu .slash-list')?.getBoundingClientRect()
      const seen = () => { const l = list(); return [...document.querySelectorAll('.mention-menu .slash-item')].map((e) => { const r = e.getBoundingClientRect(); return { label: e.querySelector('b').innerText.trim(), x: r.left + r.width / 2, y: r.top + r.height / 2 } }).filter((x) => x.y > l.top && x.y < l.bottom) }
      // The rows a press would pick now where another one was.
      const others = (was) => was.map((w) => { const e = document.elementFromPoint(w.x, w.y)?.closest('.slash-item'); return e ? [w.label, e.querySelector('b').innerText.trim()] : null }).filter((x) => x && x[0] !== x[1])
      const at = []
      const changes = []
      let was = seen()
      let end = performance.now() + 8000
      const look = () => {
        const now = seen()
        if (now.map((x) => x.label).join() !== was.map((x) => x.label).join()) {
          changes.push(was)
          at.push(...others(was))
          end = performance.now() + 1500
        }
        was = now
        if (performance.now() < end) requestAnimationFrame(look)
        else res({ at, after: changes.flatMap(others) })
      }
      look()
    }))
    await s.p.waitForTimeout(100)
    await sbox.pressSequentially('juniper', { delay: 0 })
    const seen = await watched
    ok(!seen.at.length && seen.after.length > 0, `${name}: as a new word's rows come, a press where another row was picks nothing, until a moment later`, seen)
    await empty()

    if (!look.phone) {
      // Keys before the rows are there.
      const early = async (word, keys, want) => {
        await sbox.focus()
        await sbox.pressSequentially('@', { delay: 30 })
        await still((x) => labels(x).includes('juniper.md'))
        await sbox.pressSequentially(word, { delay: 0 })
        for (const k of keys) await s.p.keyboard.press(k)
        await until(async () => (await sbox.inputValue()) === want, 5000, 50)
        const v = await sbox.inputValue()
        await empty()
        return v
      }
      let v = await early('notes', ['Enter'], '@notes.md ')
      ok(v === '@notes.md ', 'Enter straight after a word: its first row, not the last list\'s', v)
      v = await early('src/', ['ArrowDown', 'ArrowDown', 'Enter'], '@src/app.js ')
      ok(v === '@src/app.js ', '↓ ↓ Enter straight after: its third', v)
      await sbox.focus()
      await sbox.pressSequentially('thanks @zzyx', { delay: 0 })
      await s.p.keyboard.press('Enter')
      const sentIt = await until(() => got().find((x) => x.text === 'thanks @zzyx'), 15000, 200)
      ok(!!sentIt && await sbox.inputValue() === '', 'a word nothing has, then Enter: sent as it is', [got().slice(-1), await sbox.inputValue()])
    }
    ok(!s.errors.length, `no page errors (${name}, rows still)`, s.errors)
    await s.ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  kit.stop()
  await b.close().catch(() => {})
}
process.exit(done().fail ? 1 : 0)
