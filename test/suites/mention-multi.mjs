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
// phone: each meeting and file has a box to tap, a whole 40 px, and an Add button, with nothing
// past the screen's edge. Screenshots light and dark, at a desk and on a phone.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { startKit, checks, until, browser, page, shot, phoneFaults, TEST } from '../lib/harness.mjs'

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
  let r = await settle((x) => x[0]?.label === 'Meetings' && x.some((y) => y.label === 'notes.md'))
  ok(r[0]?.kind === 'jump' && !r[0].box && r.find((x) => x.label === 'src/')?.box === false && r.find((x) => x.label === 'notes.md')?.box === true, 'Meetings and folders have no box to tick; files do', r.map((x) => `${x.label}:${x.box}`))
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
  await p.waitForTimeout(200) // (the caret is put after it a frame later)
  await type('@src/api')
  await settle((x) => x[0]?.label === 'api.js')
  await p.keyboard.press('Enter')
  ok(!!(await until(async () => (await box.inputValue()) === multiFiles, 5000, 100)), 'picked one by one, the message is the same', [await box.inputValue(), multiFiles])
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
  await settle((x) => x[0]?.label === 'Meetings')
  await p.keyboard.press('Enter')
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
    await settle((x) => x[0]?.label === 'Meetings')
    await p.keyboard.press('Enter')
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
  await settle((x) => x[0]?.label === 'Meetings')
  await p.keyboard.press('Enter')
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
  await settle((x) => x[0]?.label === 'Meetings')
  await p.keyboard.press('Enter')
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
    await dk.p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), pane)
    const dbox = dk.p.locator(`textarea[data-composer="${pane}"]`)
    await dbox.waitFor({ timeout: 20000 })
    await dbox.focus()
    await dbox.pressSequentially('@', { delay: 30 })
    await until(async () => (await rowsOf(dk.p))[0]?.label === 'Meetings', 8000, 100)
    await dk.p.keyboard.press('Enter')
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
    await ph.p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), pane)
    const pbox = ph.p.locator(`textarea[data-composer="${pane}"]`)
    await pbox.waitFor({ timeout: 20000 })
    await pbox.focus()
    await pbox.pressSequentially('@', { delay: 30 })
    const pmenu = ph.p.locator('.mention-menu')
    const prow = (label) => pmenu.locator('.slash-item', { has: ph.p.locator('b', { hasText: new RegExp(`^${label}$`) }) })
    let pr = await until(async () => { const x = await rowsOf(ph.p); return x.some((y) => y.label === 'notes.md') && x }, 10000, 100) || await rowsOf(ph.p)
    const tickBox = await prow('notes.md').locator('.slash-tick').boundingBox()
    ok(pr.find((x) => x.label === 'notes.md')?.box && tickBox && tickBox.width >= 40 && tickBox.height >= 40 && await prow('notes.md').locator('.slash-tick').isVisible(), `${look.mode} phone: each file has a box, shown, a whole 40 px to tap`, tickBox)
    await pmenu.locator('.slash-item.k-jump').first().tap()
    pr = await until(async () => { const x = await rowsOf(ph.p); return x.length === 11 && x }, 10000, 100) || await rowsOf(ph.p)
    await prow('Roadmap walk-through').locator('.slash-tick').tap()
    await prow('Pricing call').locator('.slash-tick').tap()
    pr = await until(async () => { const x = await rowsOf(ph.p); return x.filter((y) => y.ticked).length === 2 && x }, 5000, 100) || await rowsOf(ph.p)
    const padd = pmenu.locator('.slash-add')
    const addBox = await padd.boundingBox().catch(() => null)
    ok(pr.filter((x) => x.ticked).map((x) => x.label).join() === 'Roadmap walk-through,Pricing call' && await padd.innerText() === 'Add 2 meetings' && addBox?.height >= 40 && (await pbox.inputValue()) === '@', `${look.mode} phone: two boxes tapped, ticked, with Add 2 meetings a whole 40 px`, [pr.map((x) => `${x.label}:${x.ticked}`), addBox])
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
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  kit.stop()
  await b.close().catch(() => {})
}
process.exit(done().fail ? 1 : 0)
