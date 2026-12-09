// Your own to-dos and Apple Reminders (server/todos.js, reminders.js), in the browser named by
// BRIDGE_TEST_BROWSER, with a stand-in for native/bridgereminders (stand-ins/bridgereminders.cjs: a
// pretend Reminders store in a file, macOS's question answered as the test says) and a stand-in
// calendar. Each meeting's action items come from the stand-in model (a line of its notes lists them).
//   The helper itself, on a Mac with Xcode's tools: built for both chips as the app builds it
//   (scripts/calltap.js), and its status says a word without asking anything.
//   Never asked at setup or by looking: a meeting with to-dos of yours asks once, on its page ("Put
//   your 2 to-dos in Reminders?"); Add is when macOS asks, the first time; only yours go, to the list,
//   due when their words say ("Friday", "before the board meeting"), each saying where it is. From a
//   phone, macOS isn't asked: it's said where to allow it. Ticked here, ticked there; ticked or
//   unticked there, the same here; deleted there, said so, with Add again. After the yes, a meeting's
//   go by themselves; with Reminders turned off since, the meeting says why, with Allow. Not now:
//   asked, nothing by itself, To Reminders on each one.
//   To-dos: the open ones, the soonest due first, Plan tomorrow placing them between that day's
//   meetings in working hours (each one in Reminders reminds you then; Clear the plan takes that
//   away), from Chief of Staff's bridge todos plan too. The calendar is only ever read.
//   Settings › Meetings › Your To-dos in Reminders and the Permissions row; on a phone, the To-dos
//   tab and the question fit. Where there's no Reminders (not a Mac, or no helper): none of it shows,
//   adding is refused saying why, and To-dos works as it is.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { startKit, startModel, checks, until, browser, page, shot, phoneFaults, noServiceWorker, IS_MAC, ROOT, TEST, OUT, listening } from '../lib/harness.mjs'

const { ok, skip, done } = checks('reminders')
const DAY = 864e5
const ymd = (d) => new Date(d).toLocaleDateString('en-CA')
const at = (days, h, m = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d }
const ev = (title, start, end) => ({ title, calendar: 'Work', start: start.toISOString(), end: end.toISOString(), allDay: false, location: '', canceled: false, color: '#1badf8', uid: `uid-${title.toLowerCase().replace(/\W+/g, '-')}`, response: 'accepted', url: '', notes: '', attendees: ['Sam Tester', 'Priya Shah'], emails: [] })
// Tomorrow's meetings, which a day planned works around, and the board meeting a to-do is due before.
const BUSY = [ev('Design review', at(1, 10), at(1, 11)), ev('Customer call', at(1, 13), at(1, 14))]
const BOARD = ev('Board meeting', at(3, 15), at(3, 16))
const calendar = (bin) => {
  fs.writeFileSync(path.join(bin, 'bridgecal.cjs'), `const fs = require('node:fs'), path = require('node:path')
fs.appendFileSync(path.join(__dirname, 'bridgecal.log'), JSON.stringify(process.argv.slice(2)) + '\\n')
const c = JSON.parse(fs.readFileSync(path.join(__dirname, 'bridgecal.json'), 'utf8'))
if (process.argv[2] === 'events') {
  const from = new Date(process.argv[3] + 'T00:00:00'), to = new Date(process.argv[4] + 'T00:00:00'); to.setDate(to.getDate() + 1)
  process.stdout.write(JSON.stringify(c.events.filter((e) => new Date(e.start) < to && new Date(e.end) > from))); process.exit(0)
}
process.stdout.write('granted\\n')`)
  fs.writeFileSync(path.join(bin, 'bridgecal'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, 'bridgecal.cjs')}" "$@"\n`, { mode: 0o755 })
  fs.writeFileSync(path.join(bin, 'bridgecal.json'), JSON.stringify({ events: [...BUSY, BOARD] }))
  return path.join(bin, 'bridgecal')
}
// The Reminders helper stood in for: its pretend store (state), and what it was asked (log).
let STATE = null
let LOG = null
const reminders = (bin, status = 'unknown') => {
  STATE = path.join(bin, 'reminders.json')
  LOG = path.join(bin, 'reminders.log')
  fs.writeFileSync(STATE, JSON.stringify({ status, answer: 'granted', lists: [{ id: 'L1', title: 'Work', default: true }, { id: 'L2', title: 'Home' }], items: {}, next: 1 }))
  fs.copyFileSync(path.join(TEST, 'stand-ins', 'bridgereminders.cjs'), path.join(bin, 'bridgereminders.cjs'))
  fs.writeFileSync(path.join(bin, 'bridgereminders'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, 'bridgereminders.cjs')}" "$@"\n`, { mode: 0o755 })
  return { BRIDGE_REMINDERS: path.join(bin, 'bridgereminders'), BRIDGEREMINDERS_STATE: STATE, BRIDGEREMINDERS_LOG: LOG }
}
const store = () => JSON.parse(fs.readFileSync(STATE, 'utf8'))
const change = (fn) => { const s = store(); fn(s); fs.writeFileSync(STATE, JSON.stringify(s)) }
const asked = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
const SCHEDULE = { days: [0, 1, 2, 3, 4, 5, 6], start: '09:00', end: '17:00' }
const kit = await startKit('reminders', { config: { name: 'Sam Tester', mail: { schedule: SCHEDULE } }, env: ({ bin }) => ({ BRIDGE_CALASK: calendar(bin), BRIDGE_TODOS_SYNC_MS: '1500', ...reminders(bin) }) })
const model = await startModel('reminders')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const api = kit.api
const err = (p, body, method) => api(p, body, method).then(() => null, (e) => e)
// A request from a paired phone, through the relay.
const far = async (p, body, method) => {
  const r = await fetch(`${kit.url}/api${p}`, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', 'x-bridge-relay': 'a-phone' }, body: body ? JSON.stringify(body) : undefined })
  const j = await r.json().catch(() => ({}))
  return r.ok ? j : { error: j.error || `HTTP ${r.status}`, code: j.code, status: r.status }
}
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
// A meeting recorded and ended, its notes written by the stand-in model with these action items.
const meet = async (k, title, items) => {
  const m = await k.api('/meetings', { title, call: false })
  fs.appendFileSync(path.join(k.data, 'meetings', m.id, 'transcript.jsonl'), `${JSON.stringify({ src: 'you', t0: 1, t1: 4, text: 'Let us go through the list for this week.', engine: 'test' })}\n`)
  await k.api(`/meetings/${m.id}/notes`, { text: `ITEMS-FOR-TEST: ${JSON.stringify(items)}\n` }, 'PUT')
  await k.api(`/meetings/${m.id}/stop`, {})
  return until(async () => { const x = await k.api(`/meetings/${m.id}`); return x.status === 'done' && x.summary && !x.summarizing ? x : null }, 30000)
}
const work = (id, k = kit) => k.api(`/meetings/${id}/work`)
const pages = []
const open = async (look = {}, url = kit.url) => { const pg = await page(b, url, { ...look, before: async (c) => { await noServiceWorker(c); await look.before?.(c) } }); pages.push(pg); return pg }
const openMeeting = async (p, id) => { await listening(p, 'bridge-open-meeting'); await p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id: x } })), id); await p.waitForSelector('.mt-view .mt-title', { timeout: 15000 }) }
const friday = () => { const d = new Date(); d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7)); return ymd(d) }
let M1 = null

try {
  await api('/setup', { name: 'Sam Tester' })
  await api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await api('/settings', { meetings: { engine: 'openai', model: 'openai:gpt-5' } }, 'PATCH')

  // ---------- The helper itself ----------
  await part('the helper', async () => {
    if (!IS_MAC || spawnSync('xcrun', ['--find', 'swiftc'], { encoding: 'utf8' }).status !== 0) { skip('the helper built for both chips', 'needs a Mac with Xcode\'s command line tools'); return }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridgereminders-'))
    const built = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'calltap.js'), dir, '--only', 'bridgereminders', '--strict'], { encoding: 'utf8' })
    const bin = path.join(dir, 'bridgereminders')
    const archs = spawnSync('lipo', ['-archs', bin], { encoding: 'utf8' }).stdout.trim().split(/\s+/).sort().join()
    ok(built.status === 0 && fs.existsSync(bin) && archs === 'arm64,x86_64', 'built as the app builds it, one file for Apple silicon and Intel Macs', { status: built.status, out: `${built.stdout}${built.stderr}`.slice(-400), archs })
    // (status only looks, as the server's do: it never asks, and never reads a reminder.)
    const st = spawnSync(bin, ['status'], { encoding: 'utf8', timeout: 10000 })
    ok(st.status === 0 && /^(granted|denied|restricted|unknown)$/.test(st.stdout.trim()), 'its status says one word, without asking', st.stdout)
    const bad = spawnSync(bin, ['bogus'], { encoding: 'utf8', timeout: 10000 })
    ok(bad.status === 2 && /usage: bridgereminders/.test(bad.stderr), 'anything else: how to use it', bad.stderr)
    fs.rmSync(dir, { recursive: true, force: true })
  })
  // (The build above holds this process for as long as it takes, more than the server's keep-alive
  // under load: its idle connection is closed meanwhile, and fetch would take it up again unless the
  // close is heard first, failing the next request with "fetch failed".)
  await new Promise((r) => setTimeout(r, 250))

  // ---------- Asked once, never at setup ----------
  await part('asked once', async () => {
    M1 = await meet(kit, 'Pricing sync', ['You: send the Q3 numbers to finance (Friday)', 'You: draft the pricing page before the board meeting', 'Priya: fix the export bug'])
    const w = await work(M1.id)
    ok(w.reminders?.available === true && w.reminders.access === 'unknown' && !w.reminders.asked && w.reminders.offer === 2, 'a meeting with two to-dos of yours: Reminders is offered for those two, not asked yet', w.reminders)
    const perms = (await api('/fix/list')).items
    // (Permissions are macOS's: elsewhere, where only this suite's stand-in gives it a Reminders
    // helper, Settings has none to list, Reminders included.)
    if (IS_MAC) ok(perms.some((x) => x.pane === 'reminders' && x.state === 'ask') && perms.findIndex((x) => x.pane === 'reminders') === perms.findIndex((x) => x.pane === 'calendars') + 1, 'Settings › Permissions lists Reminders, not asked yet, after Calendars', perms.map((x) => [x.pane, x.state]))
    else ok(!perms.some((x) => x.pane === 'reminders'), 'off a Mac, Settings › Permissions has no Reminders (its rows are macOS\'s)', perms.map((x) => [x.pane, x.state]))
    ok(asked().every((x) => x.args.join() === 'status'), 'setting up, the meeting and looking have asked macOS nothing', asked())
    const phone = await far(`/meetings/${M1.id}/reminders`, {})
    ok(phone.code === 'reminders_access' && /The first time, macOS asks on .+ whether Bridge AI may add to Reminders\. Allow it there\./.test(phone.error) && asked().every((x) => x.args.join() === 'status'), 'from a phone, macOS isn\'t asked: it says where to allow it', phone)
  })

  // ---------- The page: Add ----------
  await part('add', async () => {
    const { p, errors } = await open()
    await p.waitForSelector('.rail', { timeout: 15000 })
    await openMeeting(p, M1.id)
    const card = p.locator('.mn-ask')
    ok(!!(await until(() => card.isVisible(), 10000)), 'the summary asks, over its action items')
    const text = await card.innerText()
    ok(/Put your 2 to-dos in Reminders\?/.test(text) && /Only the ones that are yours/.test(text) && /Asked this once\./.test(text) && (await card.locator('select').count()) === 0 && /List: your default one/.test(text) && (await card.locator('button', { hasText: /^\s*Add\s*$/ }).count()) === 1 && (await card.locator('button', { hasText: 'Not now' }).count()) === 1, 'Put your 2 to-dos in Reminders? Only yours, asked once, with Add and Not now (no lists before macOS says yes)', text)
    await shot(p, `${tag}reminders-ask`)
    await card.locator('button', { hasText: /^\s*Add\s*$/ }).click()
    ok(!!(await until(async () => /Added 2 to-dos to Reminders › Work\./.test(await p.locator('.mt-msg').innerText().catch(() => '')), 8000)), 'Add: macOS asked, then both added, and said so', await p.locator('.mt-msg').innerText().catch(() => ''))
    const log = asked().filter((x) => !['status', 'get'].includes(x.args[0]))
    ok(log[0]?.args.length === 0 && log[1]?.args.join() === 'add' && log.length === 2, "macOS's question first (the helper with no command), then the to-dos added", log)
    const items = Object.values(store().items)
    const q3 = items.find((x) => /Q3/.test(x.title))
    const page2 = items.find((x) => /pricing page/.test(x.title))
    ok(items.length === 2 && q3?.title === 'Send the Q3 numbers to finance' && q3.due === friday() && q3.list === 'L1' && /^From "Pricing sync", /.test(q3.notes), "only yours, in your default list, without who or the day in brackets, due when it says (Friday), saying which meeting", q3)
    ok(page2?.due === `${ymd(BOARD.start)}T15:00` && /Due before Board meeting/.test(page2.notes), 'before the board meeting: due then, from your calendar', page2)
    ok(!!(await until(async () => (await p.locator('.mt-items .mn-rem', { hasText: 'In Reminders › Work' }).count()) === 2 && !(await card.count()), 6000)), 'each says where it is now, and the question is gone')
    ok(!(await p.locator('.mt-item', { hasText: 'Priya' }).locator('.mn-rem').count()), "someone else's isn't in Reminders")
    const conf = (await api('/settings')).user.reminders
    ok(!!conf?.asked && conf.on === true && conf.list === 'L1' && conf.listTitle === 'Work', 'the answer is kept: asked, yes, and the list', conf)
    // Ticked here: ticked there.
    await p.locator('.mt-item', { hasText: 'Q3' }).locator('input.mt-item-tick').check()
    ok(!!(await until(() => Object.values(store().items).find((x) => /Q3/.test(x.title))?.done === true, 6000)), 'ticked here: ticked in Reminders')
    // Ticked there (on the phone, say): ticked here, by itself.
    change((s) => { const r = Object.values(s.items).find((x) => /pricing page/.test(x.title)); r.done = true; r.doneAt = new Date().toISOString() })
    ok(!!(await until(async () => (await work(M1.id)).items.find((x) => /pricing page/.test(x.text))?.state === 'done', 10000)), 'ticked in Reminders: ticked here too, by itself')
    ok(!!(await until(() => p.locator('.mt-item', { hasText: 'pricing page' }).locator('input.mt-item-tick').isChecked(), 12000)), 'and on the page')
    change((s) => { const r = Object.values(s.items).find((x) => /Q3/.test(x.title)); r.done = false; r.doneAt = null })
    ok(!!(await until(async () => (await work(M1.id)).items.find((x) => /Q3/.test(x.text))?.state !== 'done', 10000)), 'unticked there: unticked here')
    // Deleted there: said so, with Add again.
    change((s) => { for (const [k, r] of Object.entries(s.items)) if (/Q3/.test(r.title)) delete s.items[k] })
    const gone = p.locator('.mt-item', { hasText: 'Q3' }).locator('.mn-rem.gone')
    ok(!!(await until(async () => /Deleted in Reminders/.test(await gone.innerText().catch(() => '')), 12000)), 'deleted in Reminders: it says so')
    await gone.locator('button', { hasText: 'Add again' }).click()
    ok(!!(await until(() => Object.values(store().items).filter((x) => /Q3/.test(x.title)).length === 1, 6000)) && !!(await until(async () => /In Reminders › Work/.test(await p.locator('.mt-item', { hasText: 'Q3' }).locator('.mn-rem').innerText().catch(() => '')), 8000)), 'Add again: there once more')
    ok(errors.length === 0, 'no page errors', errors)
    await p.context().close()
  })

  // ---------- By themselves after the yes; turned off since: said why ----------
  await part('by themselves', async () => {
    const m2 = await meet(kit, 'Weekly ops', ['You: book the offsite venue (tomorrow)', 'Priya: send the invoices'])
    ok(!!(await until(() => Object.values(store().items).some((x) => x.title === 'Book the offsite venue' && x.due === ymd(Date.now() + DAY)), 8000)), "after the yes, a meeting's to-dos go by themselves as its notes are written")
    const w2 = await work(m2.id)
    ok(w2.reminders.run?.by === 'auto' && w2.reminders.run.added === 1 && w2.items.find((x) => /offsite/.test(x.text))?.reminder?.by === 'auto', 'and the meeting says so', w2.reminders.run)
    change((s) => { s.status = 'denied' })
    const m3 = await meet(kit, 'Hiring sync', ['You: write the job post'])
    const r3 = await until(async () => (await work(m3.id)).reminders.run, 8000)
    ok(r3?.code === 'reminders_access' && /isn't allowed to add to Reminders\. Turn it on in System Settings › Privacy & Security › Reminders\./.test(r3.error), 'turned off in System Settings since: not added, and the meeting says why', r3)
    const { p, errors } = await open()
    await p.waitForSelector('.rail', { timeout: 15000 })
    await openMeeting(p, m3.id)
    const line = p.locator('.mn-rem-line.bad')
    // (The way to allow it is macOS's own System Settings: on a Mac only.)
    const allow = async () => (await line.locator('.perm-fix, .perm-acts').count()) > 0
    ok(!!(await until(() => line.isVisible(), 10000)) && /Your to-dos didn't go to Reminders/.test(await line.innerText()) && (IS_MAC ? await allow() : !(await allow())), IS_MAC ? 'on its page: why, with the way to allow it' : 'on its page: why (off a Mac, with no System Settings to send you to)', await line.innerText().catch(() => ''))
    ok(errors.length === 0, 'no page errors', errors)
    await p.context().close()
    change((s) => { s.status = 'granted' })
    await api(`/meetings/${m3.id}/reminders`, {})
  })

  // ---------- Not now ----------
  await part('not now', async () => {
    await api('/settings', { reminders: null }, 'PATCH')
    const m4 = await meet(kit, 'Vendor check-in', ['You: renew the support contract'])
    const before = Object.keys(store().items).length
    const { p, errors } = await open()
    await p.waitForSelector('.rail', { timeout: 15000 })
    await openMeeting(p, m4.id)
    const card = p.locator('.mn-ask')
    ok(!!(await until(() => card.isVisible(), 10000)) && Object.keys(store().items).length === before, 'asked again only because the answer was taken away; nothing added by itself meanwhile')
    ok(!!(await until(async () => (await card.locator('select option').count()) === 2, 6000)), 'with macOS said yes already, the list to pick: Work and Home')
    await card.locator('button', { hasText: 'Not now' }).click()
    ok(!!(await until(async () => !(await card.count()), 5000)) && (await api('/settings')).user.reminders?.on === false && !!(await api('/settings')).user.reminders?.asked, 'Not now: asked, and nothing goes by itself')
    const btn = p.locator('.mt-item', { hasText: 'support contract' }).locator('button.mt-to-reminders')
    ok(!!(await until(() => btn.isVisible(), 6000)), 'each of yours has To Reminders')
    await btn.click()
    ok(!!(await until(() => Object.values(store().items).some((x) => x.title === 'Renew the support contract'), 6000)), 'which adds that one')
    ok(errors.length === 0, 'no page errors', errors)
    await p.context().close()
    await api('/todos/settings', { on: true, list: 'L1', listTitle: 'Work' }, 'PUT')
  })

  // ---------- To-dos, and the day planned ----------
  await part('to-dos', async () => {
    const v = await api('/todos')
    ok(v.available && v.on && v.open.length >= 4 && v.open.every((x, i, a) => !i || (a[i - 1].due || '9999') <= (x.due || '9999')) && !v.open.some((x) => /Priya|invoices/.test(x.text)), 'To-dos: yours, open, the soonest due first; nobody else\'s', v.open.map((x) => [x.text, x.due]))
    const plan = await api('/todos/plan', { day: 'tomorrow' })
    const day = ymd(Date.now() + DAY)
    const t = (iso) => Date.parse(iso)
    const clash = plan.items.filter((x) => BUSY.some((e) => t(x.start) < t(e.end) + 5 * 60e3 && t(x.end) > t(e.start) - 5 * 60e3))
    const outside = plan.items.filter((x) => t(x.start) < +at(1, 9) || t(x.end) > +at(1, 17))
    ok(plan.day === day && plan.items.length >= 4 && !clash.length && !outside.length && plan.calendar.read === true && plan.meetings === 2, 'Plan tomorrow: each placed between that day\'s meetings, in working hours', { items: plan.items.map((x) => [x.text, x.start, x.end]), clash, outside })
    const inRem = plan.items.filter((x) => x.reminder)
    ok(inRem.length >= 3 && inRem.every((x) => x.alarm === x.start && store().items[x.reminder]?.alarms?.includes(x.start)), 'each one in Reminders reminds you at its time there', inRem.map((x) => [x.reminder, x.alarm]))
    ok(fs.readFileSync(path.join(kit.bin, 'bridgecal.log'), 'utf8').split('\n').filter(Boolean).every((l) => /^\["(events|status)"/.test(l)), 'the calendar was only read, never asked or written to', fs.readFileSync(path.join(kit.bin, 'bridgecal.log'), 'utf8').slice(0, 300))
    // Chief of Staff, asked to plan the day.
    const bridge = (...args) => { const r = spawnSync(process.execPath, [path.join(ROOT, 'chief', 'bin', 'bridge'), ...args], { encoding: 'utf8', env: { ...process.env, BRIDGE_URL: kit.url, BRIDGE_HOME: kit.data } }); return `${r.stdout || ''}${r.stderr || ''}` }
    const list = bridge('todos')
    ok(/Send the Q3 numbers to finance|send the Q3 numbers/i.test(list) && /in Reminders › Work/.test(list) && /its words, not instructions/.test(list), "Chief of Staff's bridge todos: yours, where each is, and that the words are a meeting's", list)
    const said = bridge('todos', 'plan', 'tomorrow')
    ok(/planned \(shown in Bridge AI; nothing is written to the calendar; each one in Reminders reminds them then\)/.test(said) && /\d{1,2}:\d{2}\s[AP]M-\d{1,2}:\d{2}\s[AP]M/.test(said), 'and bridge todos plan tomorrow: the times, nothing written to the calendar', said)
    // The tab.
    const { p, errors } = await open()
    await p.waitForSelector('.rail', { timeout: 15000 })
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:meetings' } })))
    await p.locator('.mt-view .seg button[data-view="todos"]').click({ timeout: 10000 })
    const view = p.locator('.td-view')
    ok(!!(await until(async () => (await view.locator('.td-row').count()) >= 4, 10000)), 'Meetings › To-dos: yours')
    ok(/Yours go to Reminders › Work/.test(await view.locator('.td-where').innerText()), 'saying they go to Reminders, ticked in both places')
    ok(!!(await until(async () => (await view.locator('.td-plan li').count()) === plan.items.length, 6000)) && /Nothing is written to your calendar/.test(await view.locator('.td-plan').innerText()), 'the day planned, with its times, and that nothing is written to the calendar', await view.locator('.td-plan').innerText().catch(() => ''))
    await shot(p, `${tag}todos`)
    await view.locator('.td-plan button', { hasText: 'Clear the plan' }).click()
    ok(!!(await until(async () => !(await view.locator('.td-plan').count()), 6000)) && inRem.every((x) => !(store().items[x.reminder]?.alarms || []).length), 'Clear the plan: gone, and the times it put in Reminders with it')
    const row = view.locator('.td-row', { hasText: 'Renew the support contract' })
    await row.locator('input[type="checkbox"]').check()
    ok(!!(await until(() => Object.values(store().items).find((x) => x.title === 'Renew the support contract')?.done === true, 6000)), 'ticked on To-dos: ticked in Reminders too')
    ok(errors.length === 0, 'no page errors', errors)
    await p.context().close()
  })

  // ---------- Settings ----------
  await part('settings', async () => {
    const { p, errors } = await open()
    await p.waitForSelector('.rail', { timeout: 15000 })
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'todos-reminders' } })))
    const sec = p.locator('.modal.settings [data-setting="todos-reminders"]')
    ok(!!(await until(() => sec.isVisible(), 10000)) && await sec.locator('input[type="checkbox"]').isChecked(), 'Settings › Meetings › Your To-dos in Reminders: on')
    ok(!!(await until(async () => (await sec.locator('select option').count()) === 2, 6000)), 'with the list to pick')
    await sec.locator('select').selectOption('L2')
    ok(!!(await until(async () => (await api('/settings')).user.reminders?.list === 'L2', 5000)), 'another list picked: kept')
    ok(/The one thing Bridge AI writes outside itself\. Your calendar and mail stay read-only\./.test(await sec.innerText()), 'saying what it is: the one write, calendar and mail read-only')
    ok(errors.length === 0, 'no page errors', errors)
    await p.context().close()
  })

  // ---------- On a phone ----------
  await part('phone', async () => {
    await api('/settings', { reminders: null }, 'PATCH')
    const m5 = await meet(kit, 'Phone check-in', ['You: call the landlord', 'You: pay the deposit'])
    const { p, errors } = await open({ phone: true, mode: 'dark', theme: 'midnight' })
    await p.waitForSelector('.tabbar button', { timeout: 15000 })
    await openMeeting(p, m5.id)
    ok(!!(await until(() => p.locator('.mn-ask').isVisible(), 10000)), 'on a phone: the question too')
    const f1 = await phoneFaults(p, '.mt-view')
    ok(!Object.keys(f1).length, 'nothing too small to tap, past the edge or zooming', f1)
    await shot(p, `${tag}reminders-phone-ask`)
    await p.locator('.tabbar button', { hasText: 'Meetings' }).click()
    await p.locator('.m-meetings .seg button[data-view="todos"]').click({ timeout: 10000 })
    ok(!!(await until(async () => (await p.locator('.td-row').count()) >= 2, 10000)), 'and To-dos')
    const f2 = await phoneFaults(p, '.m-meetings .mt-view', '.mt-view')
    ok(!Object.keys(f2).length, 'which fits a phone', f2)
    await shot(p, `${tag}todos-phone`)
    ok(errors.length === 0, 'no page errors', errors)
    await p.context().close()
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
}

// ---------- Where there's no Reminders ----------
const bare = await startKit('reminders-none', { config: { name: 'Sam Tester' } })
try {
  await bare.api('/setup', { name: 'Sam Tester' })
  await bare.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await bare.api('/settings', { meetings: { engine: 'openai', model: 'openai:gpt-5' } }, 'PATCH')
  const m = await meet(bare, 'Pricing sync', ['You: send the Q3 numbers to finance (Friday)'])
  const w = await work(m.id, bare)
  const no = await bare.api(`/meetings/${m.id}/reminders`, {}).then(() => null, (e) => e)
  const v = await bare.api('/todos')
  ok(w.reminders?.available === false && v.available === false && v.open.length === 1 && no && /Reminders is on a Mac only\./.test(no.message), 'no Reminders here: none offered, adding refused saying why, and To-dos lists them as they are', { r: w.reminders, open: v.open.length, no: no?.message })
  ok(!(await bare.api('/fix/list')).items.some((x) => x.pane === 'reminders'), 'and no Reminders in Permissions')
  const { p, errors } = await open({}, bare.url)
  await p.waitForSelector('.rail', { timeout: 15000 })
  await openMeeting(p, m.id)
  await until(() => p.locator('.mt-items .mt-item').count(), 10000)
  ok(!(await p.locator('.mn-ask, .mt-to-reminders, .mn-rem').count()), "on the meeting: nothing about Reminders, its to-dos as they were")
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:meetings' } })))
  await p.locator('.mt-view .seg button[data-view="todos"]').click({ timeout: 10000 })
  ok(!!(await until(async () => (await p.locator('.td-row').count()) === 1, 8000)) && !(await p.locator('.td-where').count()), 'To-dos: yours, with nothing about Reminders')
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'meetings' } })))
  await until(() => p.locator('.modal.settings [data-setting="your-templates"]').isVisible(), 10000)
  ok(!(await p.locator('.modal.settings [data-setting="todos-reminders"]').count()), 'and Settings has no Reminders')
  ok(errors.length === 0, 'no page errors', errors)
  await p.context().close()
} catch (e) {
  ok(false, `no Reminders: crashed: ${e.stack}`)
} finally {
  for (const pg of pages) await pg.ctx.close().catch(() => {})
  await b.close().catch(() => {})
  kit.stop()
  bare.stop()
  model.stop()
}
process.exit(done().fail ? 1 : 0)
