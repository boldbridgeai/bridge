// Told apart and easy to tap on a phone, in the browser named by BRIDGE_TEST_BROWSER: Meetings and
// talking have icons of their own (they shared the microphone, a thumb apart, and people hit the
// other one); an agent's header has buttons a thumb's width, with Files, Changes and Preview under ⋯
// by name; a permission shows every answer, "No" too, without scrolling; and dictation's card is
// over the tab bar, not on it.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, browser, page, TEST, tapPlace } from '../lib/harness.mjs'

const { ok, done } = checks('phone-clear')
const kit = await startKit('phone-clear')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const { b } = await browser()
const drawn = (l) => l.first().evaluate((e) => (e.matches('svg') ? e : e.querySelector('svg')).innerHTML)
try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const dir = path.join(kit.home, 'code', 'billing')
  fs.mkdirSync(dir, { recursive: true })
  await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Deploy the billing service', newSpace: 'Office', prompt: 'ask npm run deploy' })
  await until(async () => (await kit.api('/fleet')).agents.some((a) => a.status === 'blocked'), 30000)
  const { p, errors } = await page(b, kit.url, { phone: true, mode: 'light', theme: 'sky' })
  await p.setViewportSize({ width: 390, height: 844 })
  await tapPlace(p, 'agents')
  const con = p.locator('.m-body .console')
  if (!(await con.waitFor({ timeout: 3000 }).then(() => true, () => false))) await p.getByText('Deploy the billing service').first().click()
  await con.locator('.blocked-card').getByText(/^No, and tell Claude/).waitFor({ timeout: 20000 })

  const mic = await drawn(con.locator('.composer .mic-btn'))
  const meetings = await drawn(p.locator('.tabbar [role="tab"][data-tab="meetings"]'))
  ok(mic && meetings && mic !== meetings, 'Meetings and the message box\'s microphone don\'t look the same')

  // Every answer is where it can be read and tapped as the card comes: nothing over it, nothing cut.
  const reach = () => con.locator('.blocked-card button').evaluateAll((l) => l.filter((e) => /Yes|No,/.test(e.innerText)).map((e) => {
    const r = e.getBoundingClientRect()
    return { text: e.innerText.replace(/\s+/g, ' ').trim().slice(0, 30), seen: [r.top + 3, r.bottom - 3].every((y) => e.contains(document.elementFromPoint(r.left + r.width / 2, y))) }
  }))
  const answers = await until(async () => { const l = await reach(); return l.length === 3 && l.every((x) => x.seen) && l }, 5000) || await reach()
  ok(answers.length === 3 && answers.every((x) => x.seen), 'a permission: all its answers show, "No" too', answers)
  ok(await con.locator('.keybar').count() === 0, 'with no second row of keys for the same answers')

  const small = await con.locator('.pane-head button:not(.path-chip):visible').evaluateAll((l) => l.map((e) => { const r = e.getBoundingClientRect(); return { name: e.getAttribute('aria-label') || e.title || e.innerText, w: Math.round(r.width), h: Math.round(r.height) } }).filter((x) => x.w < 40 || x.h < 36))
  ok(!small.length, 'an agent\'s header: each button is a thumb\'s width', small)
  const off = await con.locator('.pane-head').evaluate((e) => e.scrollWidth - e.clientWidth)
  ok(off <= 1, 'and they all fit', off)
  await con.locator('[aria-label="More actions"]').click()
  const names = await p.locator('[role="menuitem"]').allInnerTexts()
  ok(['Files', 'Changes', 'Preview'].every((x) => names.some((n) => n.trim() === x)), 'Files, Changes and Preview are under ⋯, by name', names)
  await p.locator('[role="menuitem"]', { hasText: /^\s*Files\s*$/ }).click()
  ok(!!(await until(() => con.locator('.seg [role="tab"][aria-selected="true"][title="Files"]').isVisible(), 8000)), 'Files opens, and shows in the header while you\'re in it')
  await con.locator('.seg [role="tab"][title^="Chat"]').click()
  await con.locator('.blocked-card').waitFor({ timeout: 8000 })

  // Where dictation's card goes, tested on its own dock: the real one needs a microphone.
  const over = await p.evaluate(() => {
    const d = document.createElement('div'); d.className = 'dict-dock'; d.innerHTML = '<div class="dp" style="height:60px;width:300px">x</div>'
    document.body.append(d)
    const card = d.firstChild.getBoundingClientRect(), bar = document.querySelector('.tabbar').getBoundingClientRect()
    d.remove()
    return { card: Math.round(card.bottom), bar: Math.round(bar.top) }
  })
  ok(over.card <= over.bar, 'dictation\'s card is over the tab bar, not on it', over)
  ok(errors.length === 0, 'no page errors', errors)
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
