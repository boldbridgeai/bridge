// Insights, a place of its own (src/components/insights/; server/insights.js recapOf, weekNote), in
// the browser named by BRIDGE_TEST_BROWSER, on a computer (light and dark) and a phone. Claude Code's
// and Codex's logs are made up here: last week, a Claude Code session in acme-billing and a Codex one
// in secret-launch; this week, a Claude Code one in acme-billing. The checks:
//   The week: last week whole and this week so far, each with its sessions, hours, projects, each
//     day, the tools by name and the top projects; a session counts in the week it was active in.
//   One click from the sidebar: its row opens Insights; ⌘K's Insights and Monday's notification's
//     link (?insights=week) open it too; Today has no Insights card any more.
//   The page: Your Week with Last week and This week, the numbers and By tool and Top projects; the
//     last 30 days and the write-up under it.
//   Share Your Week: the picture names no project until one is ticked, then that one only, never an
//     account; Save Picture saves a PNG.
//   Home's Insights tile: added, it shows the week's hours and a click opens Insights.
//   Monday's note (weekNote, at set times): on Monday from 9 and on Tuesday, once a week, only with a
//     session last week, saying tools and counts and no project; Settings › Notifications turns it off.
//   The phone: More › Insights, nothing too small to tap, cut short or off the screen, and Share….
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { startKit, checks, until, browser, page, shot, phoneFaults, tapPlace, withoutCutOff, ROOT } from '../lib/harness.mjs'

const { ok, done } = checks('insights-ui')

// Local days and times, as the server counts them.
const NOW = new Date()
const monday = (() => { const d = new Date(NOW); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d })()
const at = (base, days, h, m = 0) => { const d = new Date(base); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d }
// A session: a message from you, then a reply every 4 minutes (all of it active time).
const claudeLog = (home, project, start, replies) => {
  const id = crypto.randomUUID()
  const cwd = `/work/${project}`
  const file = path.join(home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`)
  const lines = [{ type: 'user', sessionId: id, cwd, timestamp: start.toISOString(), message: { role: 'user', content: `Work on ${project}` } }]
  for (let i = 1; i <= replies; i++) lines.push({ type: 'assistant', sessionId: id, cwd, timestamp: new Date(+start + i * 4 * 60000).toISOString(), requestId: `r${id}${i}`, message: { id: `m${id}${i}`, role: 'assistant', model: 'claude-sonnet-4-5', content: [{ type: 'text', text: 'Done.' }], usage: { input_tokens: 10, output_tokens: 10 } } })
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
}
const codexLog = (home, project, start, replies) => {
  const id = crypto.randomUUID()
  const dir = path.join(home, '.codex', 'sessions', String(start.getFullYear()), String(start.getMonth() + 1).padStart(2, '0'), String(start.getDate()).padStart(2, '0'))
  const ts = (i) => new Date(+start + i * 4 * 60000).toISOString()
  const lines = [{ type: 'session_meta', timestamp: ts(0), payload: { id, cwd: `/work/${project}` } }, { type: 'response_item', timestamp: ts(0), payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `Work on ${project}` }] } }]
  for (let i = 1; i <= replies; i++) lines.push({ type: 'response_item', timestamp: ts(i), payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Done.' }] } })
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, `rollout-${start.toISOString().slice(0, 19).replace(/:/g, '-')}-${id}.jsonl`), lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
}
// Last week: Tuesday 10:00, 2 h of Claude Code in acme-billing; Thursday 14:00, 1 h of Codex in
// secret-launch. This week: 20 minutes of Claude Code in acme-billing, ending now (on a Monday
// just after midnight that's partly last week's, so this week's checks wait for 00:30).
const thisWeekToo = +NOW - +monday > 30 * 60000
const seed = (home) => {
  claudeLog(home, 'acme-billing', at(monday, -6, 10), 30)
  codexLog(home, 'secret-launch', at(monday, -4, 14), 15)
  if (thisWeekToo) claudeLog(home, 'acme-billing', new Date(+NOW - 21 * 60000), 5)
}

// ---------- Monday's note, at set times (weekNote in a process of its own) ----------
const noteAt = (home, data, times) => {
  const code = `const m = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'insights.js')).href)}); const out = []; for (const t of ${JSON.stringify(times.map((x) => +x))}) out.push(await m.weekNote(t)); console.log('@@' + JSON.stringify(out)); process.exit(0)`
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { PATH: process.env.PATH, HOME: home, BRIDGE_HOME: data }, encoding: 'utf8', timeout: 60000 })
  try { return JSON.parse(r.stdout.slice(r.stdout.indexOf('@@') + 2)) } catch { return { error: r.stdout + r.stderr } }
}
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'insights-note-'))
  const home = path.join(tmp, 'home')
  fs.mkdirSync(home, { recursive: true })
  seed(home)
  const mon = (h) => at(monday, 0, h)
  const [early, nine, again, tue] = noteAt(home, path.join(tmp, 'data'), [mon(8), mon(10), mon(11), at(monday, 1, 9)])
  ok(early === null, 'Monday\'s note: not before 9 in the morning', early)
  ok(nine && /^Your week: 2 sessions, 3 h$/.test(nine.title) && /Claude Code 2 h, Codex 1 h, across 2 projects/.test(nine.body), 'on Monday from 9: last week in a line, its sessions, hours and tools', nine)
  ok(nine && !/acme-billing|secret-launch/.test(JSON.stringify(nine)), 'and it names no project, as it may show on a lock screen', nine)
  ok(again === null && tue === null, 'said once a week: not again that Monday, nor on Tuesday', { again, tue })
  const [sunday, tuesday] = noteAt(home, path.join(tmp, 'data2'), [at(monday, 6, 12), at(monday, 1, 12)])
  ok(sunday === null && tuesday && /2 sessions/.test(tuesday.title), 'not on other days; on Tuesday when Monday had none (the computer was off)', { sunday, tuesday })
  const empty = path.join(tmp, 'empty')
  fs.mkdirSync(empty, { recursive: true })
  const [none] = noteAt(empty, path.join(tmp, 'data3'), [mon(10)])
  ok(none === null, 'and nothing at all when last week had no session', none)
  fs.rmSync(tmp, { recursive: true, force: true })
}

const kit = await startKit('insights-ui', { env: ({ home }) => { seed(home); return {} } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const SECRET = /acme-billing|secret-launch/
try {
  await kit.api('/setup', { name: 'Tester' })

  // ---------- The week, as the server says it ----------
  const wk = await kit.api('/insights/week')
  const tools = (w) => w.tools.map((x) => `${x.label} ${x.hours}`)
  ok(wk.last.sessions === 2 && wk.last.hours === 3 && wk.last.projects === 2, 'last week: 2 sessions, 3 hours, 2 projects', wk.last)
  ok(JSON.stringify(tools(wk.last)) === JSON.stringify(['Claude Code 2', 'Codex 1']) && wk.last.top.map((p) => p.name).join() === 'acme-billing,secret-launch', 'by tool (Claude Code, then Codex) and the top projects, most time first', { tools: tools(wk.last), top: wk.last.top })
  ok(wk.last.daily.length === 7 && wk.last.daily[1].hours === 2 && wk.last.daily[3].hours === 1 && wk.last.daily.reduce((n, d) => n + d.hours, 0) === 3, 'each day of it, Monday first', wk.last.daily)
  if (thisWeekToo) ok(wk.now.sessions === 1 && wk.now.top[0]?.name === 'acme-billing' && wk.now.before.sessions === 2, 'this week so far: its session, with last week to compare', wk.now)

  // ---------- The computer: one click from the sidebar ----------
  for (const mode of ['light', 'dark']) {
    const { p, ctx, errors } = await page(b, kit.url, { mode })
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    const row = p.locator('.rail-nav .rail-nav-btn[data-place="insights"]')
    ok(await row.count() === 1 && (await row.innerText()).trim() === 'Insights', `${mode}: the sidebar has an Insights row`, await row.count())
    await row.click()
    const ip = p.locator('.ip')
    await ip.locator('.ip-week').waitFor({ timeout: 20000 })
    ok(await row.evaluate((e) => e.classList.contains('on')), `${mode}: one click opens Insights, its row marked`)
    await ip.locator('.ip-week [role="tab"]', { hasText: 'Last week' }).click()
    const week = ip.locator('.ip-week[data-week="last"]')
    await week.waitFor({ timeout: 5000 })
    const said = await week.innerText()
    ok(/2\s*Sessions/i.test(said) && /3\s*Hours working/i.test(said) && /2\s*Projects/i.test(said), `${mode}: Your Week, last week: sessions, hours and projects`, said.slice(0, 300))
    ok(/By tool[\s\S]*Claude Code[\s\S]*Codex/i.test(said) && /Top projects[\s\S]*acme-billing[\s\S]*secret-launch/i.test(said), `${mode}: by tool and the top projects`, said.slice(0, 500))
    ok(await week.locator('.ip-days > span').count() === 7, `${mode}: a bar for each day`)
    ok(/Last 30 days/.test(await ip.locator('.ip-month').innerText()), `${mode}: the last 30 days under it`)
    await shot(p, `${tag}insights-${mode}`)
    // Today has no Insights card of its own now.
    ok(!(await p.locator('#card-sparkle').count()), `${mode}: Today has no Insights card any more`)
    // Share Your Week: no project names until one is ticked.
    await week.locator('.ip-share').click()
    const dlg = p.locator('.ip-modal.ip-share')
    const img = dlg.locator('.ip-card-pic img')
    await img.waitFor({ timeout: 10000 })
    const alt0 = await img.getAttribute('alt')
    ok(/2 sessions/.test(alt0) && /3 h working/.test(alt0) && /2 projects/.test(alt0) && /Claude Code 2 h/.test(alt0) && !SECRET.test(alt0) && !/Main|Not known/.test(alt0), `${mode}: the share card says the week and the tools, and no project names by default`, alt0)
    ok(await dlg.locator('.ip-pick input[type="checkbox"]:checked').count() === 0, `${mode}: no project ticked to start with`)
    await shot(p, `${tag}insights-share-${mode}`)
    if (mode === 'light') {
      await dlg.locator('.ip-pick-row', { hasText: 'acme-billing' }).locator('input').check()
      const alt1 = await until(async () => { const a = await img.getAttribute('alt'); return /acme-billing/.test(a) && a }, 8000)
      ok(alt1 && !/secret-launch/.test(alt1), 'a project ticked: that one is on the picture, and only that one', alt1)
      const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 10000 }), dlg.locator('button', { hasText: 'Save Picture' }).click()])
      const file = await dl.path().catch(() => null)
      const head = file ? fs.readFileSync(file).subarray(0, 8).toString('hex') : ''
      ok(/^my-week-\d{4}-\d\d-\d\d\.png$/.test(dl.suggestedFilename()) && head === '89504e470d0a1a0a', 'Save Picture saves it as a PNG', { name: dl.suggestedFilename(), head })
    }
    // Closed by Esc, or by its ×.
    if (mode === 'dark') await p.keyboard.press('Escape')
    else await dlg.locator('.ip-modal-head button[aria-label="Close"]').click()
    ok(!!(await dlg.waitFor({ state: 'detached', timeout: 3000 }).then(() => true, () => false)), `${mode}: the share card closes (${mode === 'dark' ? 'Esc' : 'its ×'})`)
    ok(!withoutCutOff(errors).length, `${mode}: no page errors`, errors)
    await ctx.close()
  }

  // ⌘K's Insights, and Monday's notification's link.
  {
    const { p, ctx } = await page(b, kit.url)
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await p.keyboard.press('ControlOrMeta+k')
    await p.locator('.palette input').fill('Insights')
    const item = p.locator('.pal-item[data-id="a:coding-insights"]')
    await item.waitFor({ timeout: 5000 })
    await item.click()
    ok(!!(await p.locator('.ip .ip-week').waitFor({ timeout: 15000 }).then(() => true, () => false)), '⌘K\'s Insights opens it')
    await ctx.close()
    const link = await page(b, `${kit.url}/?insights=week`)
    ok(!!(await link.p.locator('.ip .ip-week').waitFor({ timeout: 20000 }).then(() => true, () => false)), 'and Monday\'s notification\'s link (?insights=week) opens it')
    await link.ctx.close()
  }

  // Settings › Notifications: Your week, on Monday, on unless turned off.
  {
    const { p, ctx } = await page(b, kit.url)
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'notifications' } })))
    const box = p.locator('[data-setting="notify-week"] input')
    await box.waitFor({ timeout: 10000 })
    ok(await box.isChecked(), 'Settings › Notifications: Your week, on Monday, on to start with')
    // (The box shows what the server answered, so it's unticked once the page has that answer, which
    // can be a moment after the server has kept it: both are waited for.)
    await box.click()
    const off = await until(async () => (await kit.api('/settings')).effective?.notify?.week === false && !(await box.isChecked()), 15000)
    await ctx.close()
    const again = await page(b, kit.url)
    await again.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await again.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'notifications' } })))
    const box2 = again.p.locator('[data-setting="notify-week"] input')
    await box2.waitFor({ timeout: 10000 })
    ok(!!off && !(await box2.isChecked()), 'and turned off, it\'s kept off (unticked, and still so in Settings opened again)')
    await again.ctx.close()
  }

  // ---------- Home's Insights tile ----------
  {
    await kit.api('/settings', { home: { on: true } }, 'PATCH')
    const lay = await until(async () => kit.api('/home').then((h) => h, () => null), 8000)
    const tiles = lay?.layouts?.computer?.tiles || []
    ok(!tiles.includes('recap'), 'Home: the Insights tile isn\'t there until you add it', tiles)
    await kit.api('/home-layout', { for: 'computer', tiles: [...tiles, 'recap'] })
    const { p, ctx } = await page(b, kit.url)
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await p.locator('.rail-nav-btn', { hasText: 'Home' }).first().click()
    const tile = p.locator('[data-tile="recap"]')
    await tile.locator('.hr-recap').waitFor({ timeout: 20000 })
    const said = await tile.innerText()
    ok(/Insights/.test(said) && /\d+(\.\d)? h/.test(said) && /\d+ sessions?, \d+ projects?/.test(said), 'added, it shows the week: hours, sessions and projects', said)
    await shot(p, `${tag}insights-home-tile`)
    await tile.locator('.ht-b').click()
    ok(!!(await p.locator('.ip .ip-week').waitFor({ timeout: 15000 }).then(() => true, () => false)), 'and a click opens Insights')
    await ctx.close()
    await kit.api('/settings', { home: { on: false } }, 'PATCH')
  }

  // ---------- The phone: More › Insights ----------
  {
    const { p, ctx, errors } = await page(b, kit.url, { phone: true })
    await tapPlace(p, 'insights')
    const ip = p.locator('.ip.phone')
    await ip.locator('.ip-week').waitFor({ timeout: 20000 })
    ok(await p.locator('.tabbar [role="tab"][data-tab="more"]').getAttribute('aria-selected') === 'true', 'phone: Insights is in More, which is lit')
    await ip.locator('.ip-week [role="tab"]', { hasText: 'Last week' }).click()
    await ip.locator('.ip-week[data-week="last"]').waitFor({ timeout: 5000 })
    const faults = await phoneFaults(p, '.ip.phone')
    ok(!Object.keys(faults).length, 'phone: nothing too small to tap, cut short or off the screen', faults)
    await shot(p, `${tag}insights-phone`)
    await ip.locator('.ip-share').click()
    const dlg = p.locator('.ip-modal.ip-share')
    await dlg.locator('.ip-card-pic img').waitFor({ timeout: 10000 })
    ok(await dlg.locator('button', { hasText: 'Share…' }).count() === 1 && !(await dlg.locator('button', { hasText: 'Copy Picture' }).count()), 'phone: the share card has Share…, for the phone\'s share sheet')
    const dFaults = await phoneFaults(p, '.ip-modal')
    ok(!Object.keys(dFaults).length, 'phone: the share card, nothing too small to tap, cut short or off the screen', dFaults)
    await shot(p, `${tag}insights-phone-share`)
    ok(!withoutCutOff(errors).length, 'phone: no page errors', errors)
    await ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
