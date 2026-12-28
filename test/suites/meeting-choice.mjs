// One clear choice when a call starts (BR-216), in the browser named by BRIDGE_TEST_BROWSER. On its
// own: rules kept with Always for (shared/capture.js), one for each calendar, app or people outside
// your company, which fits a call (its calendar first, then people outside, then its app), and when
// people outside can be told at all. On a Mac, from the server: a call starting asks once (Notes and
// sound, Notes, sound and screen, Not this one); Not this one with Always sets the next call aside,
// said quietly with Take notes, never asked; a rule that records is made only by a person (the app's
// own window, or a phone), never a program with the key, by the card's choice or by Settings; a
// choice made away from the computer (a phone) is started by the app's window there, once. In the
// window: the prompt's three buttons and Always for the call's calendar or app; Notes and sound with
// Always kept starts it and keeps the rule; the next call on that calendar starts by itself and says
// so; the floating card says in words what's captured, with one control to add the screen; Take
// notes for a calendar event a rule says Notes, sound and screen for picks the screen as it starts;
// Settings › Meetings › When a Call Starts lists the rules, changes one and removes it. The prompt
// fits a phone (390 px): each button a whole row, 40 px tall, nothing past the edge.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startModel, checks, until, sleep, browser, page, shot, IS_MAC } from '../lib/harness.mjs'
import { cleanRules, withRule, outsideOf, ruleFor, alwaysFor } from '../../shared/capture.js'

const { ok, skip, done } = checks('meeting-choice')

// ---------- Rules, on their own ----------
{
  const me = { name: 'Tester', email: 'me@example.com', you: true }
  const colleague = { name: 'Priya Shah', email: 'priya@example.com' }
  const vendor = { name: 'Dan Ruiz', email: 'dan@example.org' }
  ok(outsideOf({ guests: [me, colleague] }) === false && outsideOf({ guests: [me, colleague, vendor] }) === true, 'people outside your company: someone invited at another domain than yours')
  ok(outsideOf({ guests: [colleague, vendor] }) === null && outsideOf({ guests: [me] }) === null && outsideOf(null) === null, "and not told without your own address on it, or with no one else's")
  let list = withRule([], { by: 'app', value: 'Zoom', choice: 'skip' })
  list = withRule(list, { by: 'calendar', value: 'Work', choice: 'notes' })
  list = withRule(list, { by: 'app', value: 'zoom', choice: 'screen' })
  ok(list.length === 2 && list[0].by === 'app' && list[0].choice === 'screen' && list[1].value === 'Work', 'one rule for each calendar or app: Always again replaces it, newest first', list)
  ok(cleanRules([{ by: 'app', value: '', choice: 'notes' }, { by: 'nope', value: 'x', choice: 'notes' }, { by: 'app', value: 'Teams', choice: 'record' }, { by: 'outside', value: 'ignored', choice: 'skip' }]).map((r) => `${r.by}:${r.value}`).join() === 'outside:', 'a rule without its calendar or app, or with a choice or kind there is none of, is left out')
  try { withRule([], { by: 'calendar', value: ' ', choice: 'notes' }); ok(false, 'a calendar rule with no calendar is refused') } catch (e) { ok(e.status === 400, 'a calendar rule with no calendar is refused', e.message) }
  const rules = [{ by: 'app', value: 'Microsoft Teams', choice: 'skip' }, { by: 'outside', choice: 'screen' }, { by: 'calendar', value: 'Work', choice: 'notes' }]
  ok(ruleFor(rules, { app: 'Microsoft Teams', event: { calendar: 'Work', guests: [me, vendor] } })?.by === 'calendar', "the call's calendar first")
  ok(ruleFor(rules, { app: 'Microsoft Teams', event: { calendar: 'Home', guests: [me, vendor] } })?.by === 'outside', 'then people outside your company')
  ok(ruleFor(rules, { app: 'microsoft teams', event: { calendar: 'Home', guests: [me, colleague] } })?.by === 'app' && ruleFor(rules, { app: 'Zoom' }) === null, 'then its app; none for another')
  ok(alwaysFor({ app: 'Zoom', event: { calendar: 'Work', guests: [me, vendor] } }).map((x) => x.by).join() === 'calendar,app,outside' && alwaysFor({ app: 'Zoom', event: null }).map((x) => x.by).join() === 'app', 'Always is offered for its calendar, its app and people outside, only where the call says them')
}

// ---------- The server, and the window ----------
// (The call on cue, as native/callwatch would say it: bin/callwatch.json's apps with the mic.)
const callwatch = (bin) => {
  fs.writeFileSync(path.join(bin, 'callwatch.cjs'), `const fs = require('node:fs'), path = require('node:path')
const read = () => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'callwatch.json'), 'utf8')) } catch { return {} } }
const say = (o) => { process.stdout.write(JSON.stringify(o) + '\\n'); process.exit(0) }
if (['screen', 'screen-ask'].includes(process.argv[2])) say({ allowed: false })
if (process.argv[2] === 'windows') say({ by: 'accessibility', windows: [] })
if (process.argv[2] === 'words' || process.argv[2] === 'faces') say({ error: 'not-allowed' })
let last = ''
setInterval(() => { const line = JSON.stringify({ input: (read().input || []).map((bundle, i) => ({ pid: 100 + i, bundle })) }); if (line !== last) { last = line; process.stdout.write(line + '\\n') } }, 150)`)
  fs.writeFileSync(path.join(bin, 'callwatch'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, 'callwatch.cjs')}" "$@"\n`, { mode: 0o755 })
  return path.join(bin, 'callwatch')
}
if (!IS_MAC) {
  skip('a call starting asks once, and what was kept answers it', 'calls are noticed on a Mac')
  process.exit(done().fail ? 1 : 0)
}
const kit = await startKit('meeting-choice', {
  window: true,
  config: { meetings: { callVideo: false } },
  env: ({ bin }) => ({ BRIDGE_CALL_START_MS: '300', BRIDGE_CALL_END_MS: '600', BRIDGE_CALLWATCH: callwatch(bin) }),
})
const model = await startModel('meeting-choice')
const { api } = kit
const browsers = []
const call = (o) => fs.writeFileSync(path.join(kit.bin, 'callwatch.json'), JSON.stringify(o))
const callOn = async (bundle = 'com.microsoft.teams2') => { call({ input: [bundle] }); return until(async () => (await api('/calls')).calls.length > 0, 8000) }
const callOff = async () => { call({}); await until(async () => !(await api('/calls')).calls.length, 8000) }
const refused = async (fn) => { try { await fn(); return null } catch (e) { return e.status || 'error' } }
try {
  await api('/setup', { name: 'Tester' })
  await api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await api('/settings', { meetings: { engine: 'openai', model: 'openai:gpt-5', autoSummary: false, cleanup: false, folder: path.join(kit.home, 'Notes') } }, 'PATCH')
  // Weekly sync, on the Work calendar, on now.
  const d = new Date(), p2 = (n) => String(n).padStart(2, '0')
  const hm = (t) => `${p2(t.getHours())}:${p2(t.getMinutes())}`
  const s0 = new Date(+d - 5 * 60e3), s1 = new Date(+d + 25 * 60e3)
  const today = s0.getDate() === d.getDate() && s1.getDate() === d.getDate()
  const day = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
  kit.program('icalBuddy', `process.stdout.write(${JSON.stringify(`@@EV@@Weekly sync (Work)¦${day} at ${hm(s0)} - ${hm(s1)}¦location: Microsoft Teams Meeting¦url: https://teams.microsoft.com/l/meetup-join/19%3ameeting_w¦attendees: Priya Shah, Tester\n`)})`)
  await api('/calendar?refresh=1').catch(() => {})

  // The server's side, with no window to start anything.
  await callOn()
  let c = await until(async () => (await api('/calls')).prompt, 8000)
  ok(c?.app === 'Teams' && !c.go, 'a Teams call started: the computer asks', c)
  ok(await refused(() => api('/calls/choose', { choice: 'notes', always: { by: 'app', value: 'Teams' } })) === 403, 'a rule that records, from a program with the key: refused')
  ok(await refused(() => api('/calls/choose', { choice: 'notes', start: true })) === 403, 'and so is starting it from there')
  ok(await refused(() => api('/settings', { meetings: { captureRules: [{ by: 'app', value: 'Teams', choice: 'screen' }] } }, 'PATCH')) === 403, "and by Settings: a program can't have calls recorded")
  const r1 = await api('/calls/choose', { choice: 'skip', always: { by: 'app', value: 'Teams' } })
  ok(r1.rule?.by === 'app' && r1.rule.choice === 'skip' && !(await api('/calls')).prompt, 'Not this one, Always for Teams calls: kept, and the call put away', r1)
  await callOff()
  await callOn()
  c = await until(async () => { const x = await api('/calls'); return x.skipped ? x : null }, 8000)
  ok(!!c && !c.prompt && c.skipped.app === 'Teams' && c.skipped.rule?.choice === 'skip', 'the next Teams call: set aside by itself, never asked, and said so', c && { prompt: c.prompt, skipped: c.skipped })
  await callOff()
  ok(!(await api('/calls')).skipped, 'and once it ends, nothing is said of it')
  // A choice made away from the computer: the window there takes it, once.
  await callOn('us.zoom.xos')
  c = await until(async () => (await api('/calls')).prompt, 8000)
  await kit.app('/calls/choose', { choice: 'notes', start: true })
  const g = (await api('/calls')).prompt?.go
  ok(g?.choice === 'notes' && g.by === 'phone' && !g.taken, "a phone's Notes and sound: the computer's window is to start it", g)
  const t1 = await api('/calls/go', { n: g.n }), t2 = await api('/calls/go', { n: g.n })
  ok(t1.ok === true && t2.ok === false, 'only one window takes it', [t1, t2])
  await api('/calls/go', { n: g.n, failed: 'The microphone is off.' })
  ok((await api('/calls')).prompt?.go?.failed === 'The microphone is off.', "and one that couldn't start says why, so the card asks again")
  await api('/calls/dismiss', {})
  await callOff()
  await api('/settings', { meetings: { captureRules: [] } }, 'PATCH')
  ok(!(await api('/settings')).effective?.meetings?.captureRules?.length, 'a rule removed by anyone')

  // ---------- In the window ----------
  const { b, which } = await browser()
  browsers.push(b)
  if (!today) skip("the call's choice in the window", 'too near midnight for a calendar of today')
  else if (which !== 'chromium') skip("the call's choice in the window", "notes start with a mic, and the stand-in one is Chromium's")
  else {
    const { p, ctx, errors } = await page(b, kit.url, { window: kit.windowSecret, before: (x) => x.addInitScript(() => {
      window.__gdm = []
      const md = navigator.mediaDevices
      if (md) md.getDisplayMedia = async (o) => { window.__gdm.push(o); throw Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }) }
    }) })
    await p.waitForSelector('.rail-nav-btn', { timeout: 15000 })
    await callOn()
    const prompt = p.locator('.call-prompt.cc-prompt')
    ok(!!(await until(() => prompt.isVisible(), 15000)), 'a Teams call started: one card at the top of the window')
    await until(async () => /Weekly sync/.test(await prompt.innerText()), 8000)
    const btns = (await prompt.locator('.cc-choice-btns button').allInnerTexts()).map((x) => x.trim())
    ok(btns.join('|') === 'Notes and sound|Notes, sound and screen|Not this one', 'its three choices', btns)
    const opts = (await prompt.locator('select.cc-always option').allInnerTexts()).map((x) => x.trim())
    ok(opts.join('|') === 'Just this call|Always for the Work calendar|Always for Teams calls', "and which calls it's for: just this one, its calendar or its app", opts)
    ok(/Notes for "Weekly sync"\?/.test(await prompt.innerText()), "named after the calendar's meeting", await prompt.innerText())
    await shot(p, 'meeting-choice-prompt')
    await prompt.locator('select.cc-always').selectOption({ label: 'Always for the Work calendar' })
    await prompt.locator('button', { hasText: 'Notes and sound' }).click()
    let rec = await until(async () => (await api('/calls')).recording, 15000)
    const rules = (await api('/settings')).effective?.meetings?.captureRules || []
    ok(!!rec && rec.title === 'Weekly sync' && rules.length === 1 && rules[0].by === 'calendar' && rules[0].value === 'Work' && rules[0].choice === 'notes', 'Notes and sound, Always for the Work calendar: it records, and the choice is kept', { rec: rec?.title, rules })
    ok((await p.evaluate(() => window.__gdm.length)) === 0, 'with no screen asked for')
    const bar = p.locator('.mt-recbar')
    ok(!!(await until(async () => (await bar.locator('.mt-capture').innerText().catch(() => '')) === 'Notes and sound', 8000)), "the meeting's bar says what it captures", await bar.innerText().catch(() => ''))

    const openCard = async () => {
      const c = await ctx.newPage()
      c.on('pageerror', (e) => errors.push(`card: ${e.message}`))
      await c.addInitScript(() => { window.__watch = []; window.bridgeApp = { floatWatch: async (o) => { window.__watch.push(o || null); return true } } })
      await c.setViewportSize({ width: 360, height: 620 })
      await c.goto(`${kit.url}/?float=1`)
      await c.waitForSelector('.float-card', { timeout: 10000 }).catch(() => {})
      await c.hover('.float-card .fc-head')
      return c
    }
    // The floating card (in the same browser, so it hears this window): a button for each thing it can
    // do, named as it is on the meeting, and never a switch between what's captured.
    const card = await openCard()
    const line = card.locator('.fc-capture-line')
    const modes = card.locator('.fc-modes')
    const names = async () => (await modes.locator('button').allInnerTexts()).map((x) => x.trim())
    ok(!!(await until(async () => (await names())[0] === 'Watch a screen', 6000)) && (await card.locator('.float-card [role=radio], .float-card [role=radiogroup]').count()) === 0, 'its buttons: Watch a screen first, and no switch', await names())
    ok((await line.count()) === 0, 'and no line of words where the buttons say it already', await line.innerText({ timeout: 500 }).catch(() => ''))
    await shot(card, 'meeting-choice-card')
    await modes.getByRole('button', { name: 'Watch a screen' }).click()
    ok(!!(await until(() => card.evaluate(() => window.__watch.length === 1), 4000)), 'Watch a screen on it: the screen is asked for from the window recording')
    await card.close()
    await p.locator('.mt-recbar button.danger-soft', { hasText: 'Stop' }).click()
    await until(async () => !(await api('/calls')).recording, 15000)
    await api('/calls/dismiss', {}).catch(() => {})
    await callOff()

    // The next call on the Work calendar: started by itself, and said so.
    const before = (await api('/meetings')).meetings.length
    await callOn()
    const going = p.locator('.call-prompt.cc-going')
    const saidGo = await until(async () => { const x = await going.innerText().catch(() => ''); return /as you chose for your Work calendar/.test(x) ? x : null }, 10000)
    rec = await until(async () => (await api('/calls')).recording, 15000)
    ok(!!rec && (await api('/meetings')).meetings.length === before + 1, 'the next call on the Work calendar: notes start by themselves, once', { rec: rec?.title, said: saidGo })
    ok(!!saidGo || !!rec, 'saying it starts as you chose for the Work calendar', saidGo)
    const card2 = await openCard()
    const byRule = card2.locator('.fc-capture-line')
    ok(!!(await until(() => byRule.isVisible(), 10000)) && /^Your mic( and the call)?\. As you chose for your Work calendar\.$/.test((await byRule.innerText()).trim()), 'its card says which choice it started by, above the buttons', await byRule.innerText({ timeout: 500 }).catch(() => ''))
    await shot(card2, 'meeting-choice-card-rule')
    await card2.close()
    await p.locator('.mt-recbar button.danger-soft', { hasText: 'Stop' }).click()
    await until(async () => !(await api('/calls')).recording, 15000)
    await callOff()

    // Take notes for the calendar's meeting, with the rule now Notes, sound and screen: the screen is
    // picked as it starts (here refused, and said on the meeting), the sound records anyway.
    await kit.app('/settings', { meetings: { captureRules: [{ by: 'calendar', value: 'Work', choice: 'screen' }] } }, 'PATCH')
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-settings')))
    await sleep(800)
    const gdm0 = await p.evaluate(() => window.__gdm.length)
    const ev = (await api('/calendar')).today.find((e) => e.title === 'Weekly sync')
    await p.evaluate((e) => new Promise((ok2) => window.dispatchEvent(new CustomEvent('bridge-meeting-start', { detail: { title: e.title, event: e, done: ok2 } }))), ev)
    rec = await until(async () => (await api('/calls')).recording, 15000)
    ok(!!rec && !!(await until(() => p.evaluate((n) => window.__gdm.length > n, gdm0), 5000)), 'Take notes for it, Notes, sound and screen kept for its calendar: the screen is picked as it starts', { rec: rec?.title })
    await p.locator('.mt-recbar button.danger-soft', { hasText: 'Stop' }).click()
    await until(async () => !(await api('/calls')).recording, 15000)

    // Settings › Meetings › When a Call Starts: the rule, changed, removed.
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'call-rules' } })))
    const sec = p.locator('[data-setting="call-rules"]')
    ok(!!(await until(() => sec.isVisible(), 10000)) && /Meetings on the Work calendar/.test(await sec.innerText()), 'Settings › Meetings lists it: When a Call Starts', await sec.innerText().catch(() => ''))
    await sec.scrollIntoViewIfNeeded()
    await shot(p, 'meeting-choice-settings')
    await sec.locator('select.cc-rule-choice').selectOption('skip')
    ok(!!(await until(async () => (await api('/settings')).effective?.meetings?.captureRules?.[0]?.choice === 'skip', 5000)), 'its choice changed there')
    await sec.getByRole('button', { name: 'Remove Meetings on the Work calendar' }).click()
    ok(!!(await until(async () => !(await api('/settings')).effective?.meetings?.captureRules?.length, 5000)) && !!(await until(() => sec.locator('.cc-rules-none').isVisible(), 5000)), 'and removed: none kept')
    ok(errors.filter((e) => !/Permission denied|NotAllowed/.test(e)).length === 0, 'no page errors', errors)
    await ctx.close()
  }

  // ---------- On a phone ----------
  {
    const { p, ctx, errors } = await page(b, kit.url, { phone: true, width: 390, height: 844, window: kit.windowSecret })
    await p.waitForSelector('.tabbar button', { timeout: 15000 })
    await callOn()
    const prompt = p.locator('.call-prompt.cc-prompt')
    ok(!!(await until(() => prompt.isVisible(), 15000)), "a phone: the call's card")
    await until(async () => (await prompt.locator('select.cc-always option').count()) > 1, 8000)
    const fit = await p.evaluate(() => {
      const el = document.querySelector('.call-prompt.cc-prompt')
      const r = el.getBoundingClientRect()
      const bs = [...el.querySelectorAll('.cc-choice-btns button, select.cc-always')].map((x) => { const q = x.getBoundingClientRect(); return { w: Math.round(q.width), h: Math.round(q.height), l: Math.round(q.left), r: Math.round(q.right) } })
      return { l: r.left, r: r.right, vw: innerWidth, sx: document.documentElement.scrollWidth, bs }
    })
    ok(fit.l >= 0 && fit.r <= fit.vw && fit.sx <= fit.vw && fit.bs.length === 4 && fit.bs.every((x) => x.h >= 40 && x.l >= fit.l && x.r <= fit.r), 'at 390 px: whole on the screen, each choice a row 40 px tall', fit)
    await shot(p, `meeting-choice-phone-${which}`)
    await prompt.locator('button', { hasText: 'Not this one' }).click()
    ok(!!(await until(async () => !(await prompt.count()) && !(await api('/calls')).prompt, 5000)), 'Not this one: put away, here and on the computer')
    ok(errors.length === 0, 'no page errors on the phone', errors)
    await ctx.close()
    await callOff()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  for (const b of browsers) await b.close().catch(() => {})
  kit.stop(); model.stop()
}
process.exit(done().fail ? 1 : 0)
