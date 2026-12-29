// Home's Now tile (shared/now.js; tiles/parts.jsx NowBody), in the browser named by BRIDGE_TEST_BROWSER.
//   Without a server: what it shows is the first that holds of a meeting recording, a meeting within
//   30 minutes (or on now), an agent stopped on you for more than 10 minutes (a question or a
//   permission, not a failed run or one on a computer that's off), and a quiet hour (the next
//   meeting, what's working, what waits); the edges (29 and 31 minutes, 9 and 11), a meeting declined,
//   cancelled or all day left out, and the order between all four.
//   In the app, worked out on the computer (/api/home's now): a quiet hour with, on a new install,
//   Start an Agent and Take Notes, and Plan My Day once there's a to-do open to plan; on a Mac, the
//   calendar still being looked at, not allowed, one that couldn't be read and none connected each
//   said as what it is, with Connect for the last alone (asking nothing); a meeting in 20 minutes from the
//   calendar (a stand-in for Bridge AI's calendar helper, on a Mac), with who's coming, Prep Me,
//   Record and Join; a meeting recording, with its time, the last thing said, Ask About It and Stop;
//   an agent stopped on you, its question answered in the tile. Each changes what Now shows, never
//   the order or size of the other tiles; the phone shows the same.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, press, browser, page, shot, changeAnswer, noServiceWorker, phoneFaults, IS_MAC, TEST } from '../lib/harness.mjs'
import { nowOf, SOON, STUCK } from '../../shared/now.js'

const { ok, done } = checks('home-now')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }

// ---------- what it shows (no server) ----------
const at = Date.parse('2026-12-01T14:00:00')
const iso = (ms) => new Date(at + ms).toISOString()
const ev = (title, from, mins, more = {}) => ({ id: title, title, start: iso(from), end: iso(from + mins * 6e4), attendees: [{ name: 'Priya' }, { name: 'Alex' }], attendeeCount: 3, join: 'https://meet.example.com/x', ...more })
const wait = (id, ms, type = 'question', more = {}) => ({ id, kind: 'agent', type, since: iso(-ms), online: true, ...more })
const rec = { id: 'm1', title: 'Design review', startedAt: iso(-14 * 6e4), status: 'recording', said: { text: 'so tiles ship first', who: 'Priya' } }
const soon = ev('Design review', 20 * 6e4, 30)
ok(nowOf({ at, recording: rec, events: [soon], waits: [wait('a', 20 * 6e4)] }).show === 'recording', 'a meeting recording comes first, before one soon and an agent waiting')
const s = nowOf({ at, events: [soon], waits: [wait('a', 20 * 6e4)] })
ok(s.show === 'soon' && s.event.title === 'Design review' && s.event.people.join() === 'Priya,Alex' && s.event.count === 3 && s.event.join === 'https://meet.example.com/x' && !s.on, 'then a meeting within 30 minutes, with who\'s coming and how to join', s)
ok(nowOf({ at, events: [ev('Standup', -5 * 6e4, 15)] }).on === true, 'one on now, not recording, is the meeting too')
ok(nowOf({ at, events: [ev('Later', 29 * 6e4, 30)] }).show === 'soon' && nowOf({ at, events: [ev('Later', 31 * 6e4, 30)] }).show === 'quiet' && SOON === 30 * 6e4, 'within 30 minutes: 29 is, 31 isn\'t')
ok(['declined', 'canceled', 'allDay'].every((k) => nowOf({ at, events: [ev('X', 10 * 6e4, 30, k === 'declined' ? { response: 'declined' } : { [k]: true })] }).show === 'quiet'), 'a meeting declined, cancelled or all day isn\'t one')
const st = nowOf({ at, waits: [wait('agent:p1@1', 11 * 6e4, 'question', { machine: 'desk' })] })
ok(st.show === 'stuck' && st.id === 'agent:p1@1' && st.machine === 'desk' && STUCK === 10 * 6e4, 'then an agent stopped on you for more than 10 minutes, by its id and computer', st)
ok(nowOf({ at, waits: [wait('a', 9 * 6e4)] }).show === 'quiet' && nowOf({ at, waits: [wait('a', 30 * 6e4, 'failed')] }).show === 'quiet' && nowOf({ at, waits: [wait('a', 30 * 6e4, 'permission', { online: false })] }).show === 'quiet' && nowOf({ at, waits: [wait('a', 30 * 6e4, 'permission')] }).show === 'stuck', 'not for 9 minutes, a failed run or a computer that\'s off; a permission is')
const q = nowOf({ at, events: [ev('1:1 with Alex', 3 * 3600e3, 30), ev('Design sync', 4 * 3600e3, 30), ev('Sprint retro', 5 * 3600e3, 30)], waits: [wait('a', 60e3)], working: [{ title: 'Deploy', project: 'shop' }, { title: 'Tests' }], calendar: 'ok' })
ok(q.show === 'quiet' && q.next.title === '1:1 with Alex' && q.upcoming.length === 3 && q.upcoming[1].title === 'Design sync' && q.upcoming[2].title === 'Sprint retro' && q.workingCount === 2 && q.working[0].title === 'Deploy' && q.waiting === 1, 'otherwise a quiet hour: the next set of meetings, what\'s working and what waits', q)
const six = nowOf({ at, events: ['A', 'B', 'C', 'D', 'E', 'F'].map((x, i) => ev(x, (i + 2) * 3600e3, 30)) })
ok(six.upcoming.length === 4 && six.upcoming.map((e) => e.title).join() === 'A,B,C,D' && six.moreCount === 2, 'the next four meetings, and how many more', six)
const qTab = nowOf({ at, working: [{ tab: 'Add CSV export', workspace: 'acme-shop' }, { tab: '2', workspace: 'acme-shop' }, {}] })
ok(qTab.working[0].title === 'Add CSV export' && qTab.working[1].title === 'acme-shop' && qTab.working[2].title === '', 'an agent at work with no title goes by its tab\'s name (not a tab only numbered), else its space\'s', qTab)
ok(nowOf({ at, calendar: 'access' }).calendar === 'access' && nowOf({ at }).todos === 0 && nowOf({ at, todos: 3 }).todos === 3, 'and whether there\'s a calendar to read, and how many to-dos are open')

// ---------- in the app ----------
const EVENTS = []
const helper = (bin) => {
  fs.writeFileSync(path.join(bin, 'bridgecal.cjs'), `const fs = require('node:fs'), path = require('node:path')
const c = JSON.parse(fs.readFileSync(path.join(__dirname, 'bridgecal.json'), 'utf8'))
const cmd = process.argv[2]
if (cmd === 'events' && c.status === 'granted') { process.stdout.write(JSON.stringify(c.events)); process.exit(0) }
process.stdout.write(c.status + '\\n')
process.exit(cmd === 'events' ? 3 : 0)`)
  fs.writeFileSync(path.join(bin, 'bridgecal'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, 'bridgecal.cjs')}" "$@"\n`, { mode: 0o755 })
  fs.writeFileSync(path.join(bin, 'bridgecal.json'), JSON.stringify({ status: 'unknown', events: EVENTS }))
  return path.join(bin, 'bridgecal')
}
const kit = await startKit('home-now', { config: { home: { on: true } }, env: ({ bin }) => ({ BRIDGE_CALASK: helper(bin) }) })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const nowText = (p) => p.locator('[data-tile="now"] .ht-b').innerText()
// The other tiles there from the start, in order with their sizes (one that adds itself as it first has
// something, Coming Up with a meeting on the calendar or Meetings with the first one, isn't the Now
// tile moving anything).
const FIRST = ['needs', 'start', 'tools', 'studio', 'meetings']
const others = (p) => p.$$eval('.ht-grid > [data-tile]', (xs, keep) => xs.filter((x) => keep.includes(x.dataset.tile)).map((x) => `${x.dataset.tile}:${x.style.gridColumn}/${x.style.gridRow}`).join(), FIRST)
const calSays = (status) => fs.writeFileSync(path.join(kit.bin, 'bridgecal.json'), JSON.stringify({ status, events: [] }))
const setEvents = (list) => fs.writeFileSync(path.join(kit.bin, 'bridgecal.json'), JSON.stringify({ status: 'granted', events: list }))
try {
  await kit.api('/setup', { name: 'Tester' })
  kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  await kit.api('/agents/catalog')
  const { ctx, p, errors } = await page(b, kit.url, { width: 1440, height: 1000 })
  await p.waitForSelector('[data-tile="now"] [data-now]', { timeout: 20000 })
  const before = await others(p)

  await part('a quiet hour', async () => {
    await until(async () => /A quiet hour/.test(await nowText(p)), 10000)
    const text = await nowText(p)
    const btns = () => p.locator('[data-tile="now"] .hn-btns button').allInnerTexts().then((x) => x.map((y) => y.trim()).join('|'))
    ok(/A quiet hour/.test(text) && await btns() === 'Start an Agent|Take Notes', 'a quiet hour with nothing to plan: Start an Agent and Take Notes, not Plan My Day', { text, btns: await btns() })
    await shot(p, `${tag}home-now-new`)
    await p.click('[data-tile="now"] button:has-text("Start an Agent")')
    ok(!!(await until(() => p.locator('.na-field').first().isVisible(), 8000)), 'Start an Agent opens where one is started')
    await p.keyboard.press('Escape')
  })
  await part('with a to-do open', async () => {
    const c = await b.newContext({ viewport: { width: 1440, height: 1000 } })
    await noServiceWorker(c)
    await changeAnswer(c, /\/api\/home(\?|$)/, (real) => ({ ...real, now: { ...real.now, todos: 2 } }))
    await c.addInitScript(() => { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })) })
    const q = await c.newPage()
    await q.goto(kit.url, { waitUntil: 'domcontentloaded' })
    const plan = q.locator('[data-tile="now"] button', { hasText: 'Plan My Day' })
    await plan.waitFor({ timeout: 30000 })
    ok(!(await q.locator('[data-tile="now"] button', { hasText: 'Take Notes' }).count()), 'with to-dos open: Plan My Day')
    await plan.click()
    await q.waitForSelector('.hm-toast', { timeout: 10000 })
    ok(/No open to-dos to plan|to-dos? placed/.test(await q.textContent('.hm-toast')), 'Plan My Day plans the day, and says what came of it', await q.textContent('.hm-toast'))
    await c.close()
  })
  // The calendar, on a Mac: what Now says of it, as the computer's own reads go.
  await part('the calendar', async () => {
    if (!IS_MAC) { ok(!/calendar/i.test(await nowText(p)), 'no calendar off a Mac: nothing said of one'); return }
    const line = () => p.locator('[data-tile="now"] [data-cal]').innerText({ timeout: 2000 }).catch(() => '')
    const says = (re) => until(async () => re.test(await line()), 15000)
    ok(!!(await says(/^Connect a calendar to see your next meeting here\. Connect$/)), 'none connected (never asked): Connect, asking nothing', await line())
    calSays('denied')
    await kit.api('/calendar?refresh=1').catch(() => {})
    ok(!!(await says(/^Bridge AI isn't allowed to see your calendar\. Allow It$/)), 'not allowed: said so, with the way to allow it, not Connect', await line())
    calSays('broken')
    await kit.api('/calendar?refresh=1').catch(() => {})
    ok(!!(await says(/^Your calendar couldn't be read just now\. Try Again$/)), 'a read that failed: said so, with Try Again, not Connect', await line())
    await shot(p, `${tag}home-now-calendar-failed`)
    setEvents([])
    await p.locator('[data-tile="now"] [data-cal] button').click()
    ok(!!(await until(async () => !(await line()), 10000)), 'Try Again reads it, and the line goes', await line())
    // A page opened just after Bridge AI starts: the computer hasn't read the calendar yet, and it's connected.
    const c = await b.newContext({ viewport: { width: 1440, height: 1000 } })
    await noServiceWorker(c)
    let hold = true
    await changeAnswer(c, /\/api\/home(\?|$)/, (real) => ({ ...real, now: { show: 'quiet', next: null, working: [], workingCount: 0, waiting: 0, todos: 0, calendar: 'unread' } }))
    await changeAnswer(c, /\/api\/calendar(\?|$)/, async (real) => { await until(() => !hold, 30000, 50); return real })
    await c.addInitScript(() => { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })) })
    const q = await c.newPage()
    await q.goto(kit.url, { waitUntil: 'domcontentloaded' })
    const at2 = q.locator('[data-tile="now"] .ht-b')
    await q.waitForSelector('[data-tile="now"] [data-now="quiet"]', { timeout: 30000 })
    ok(!!(await until(async () => /Looking at your calendar…/.test(await at2.innerText()), 5000)) && !/Connect/.test(await at2.innerText()), 'not read yet: it\'s being looked at, not Connect', await at2.innerText())
    hold = false
    ok(!!(await until(async () => !/calendar/i.test(await at2.innerText()), 15000)), 'read: nothing more said of it, with the computer\'s last word on it from before', await at2.innerText())
    await c.close()
  })

  await part('one agent working', async () => {
    // With no name to give, one agent at work is said whole: never "1 agent working:" and nothing after.
    for (const title of ['', 'Deploy']) {
      const c = await b.newContext({ viewport: { width: 1440, height: 1000 } })
      // (No service worker: in WebKit, what a page asks once one has it never reaches the test's
      // answer, as below.)
      await noServiceWorker(c)
      await changeAnswer(c, /\/api\/home(\?|$)/, (real) => ({ ...real, now: { show: 'quiet', next: null, working: [{ title, project: null }], workingCount: 1, waiting: 0, calendar: 'ok' } }))
      await c.addInitScript(() => { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })) })
      const q = await c.newPage()
      await q.goto(kit.url, { waitUntil: 'domcontentloaded' })
      await q.waitForSelector('[data-tile="now"] [data-now="quiet"]', { timeout: 30000 })
      // (It can say All quiet a moment before what's at work comes: read once it says.)
      const text = (await until(async () => { const x = await nowText(q); return /agent working/.test(x) ? x : null }, 10000, 200)) || await nowText(q)
      ok(title ? /1 agent working: Deploy/.test(text) : /1 agent working/.test(text) && !/1 agent working:/.test(text), title ? 'one agent working, by its name' : 'one agent working with no name: no colon left hanging', text)
      await c.close()
    }
  })

  await part('a meeting soon', async () => {
    if (!IS_MAC) { ok(true, 'the calendar is a Mac\'s: a meeting soon is checked without a server off one'); return }
    const t0 = Date.now()
    setEvents([{ title: 'Design review', calendar: 'Work', start: new Date(t0 + 20 * 6e4).toISOString(), end: new Date(t0 + 50 * 6e4).toISOString(), allDay: false, canceled: false, uid: 'dr', response: 'accepted', url: 'https://meet.google.com/abc-defg-hij', notes: '', attendees: ['Priya Shah', 'Alex Kim'], emails: [] }])
    await kit.api('/calendar?refresh=1')
    await until(async () => /Design review/.test(await nowText(p)), 15000)
    const text = await nowText(p)
    ok(/In (19|20) min/.test(text) && /Design review/.test(text) && /With Priya Shah, Alex Kim/.test(text) && /Prep Me/.test(text) && /Record/.test(text) && /Join/.test(text), 'a meeting in 20 minutes: when, its title, who\'s coming, Prep Me, Record and Join', text)
    ok(await p.$eval('[data-tile="now"] a.btn', (a) => a.href) === 'https://meet.google.com/abc-defg-hij', 'Join is the meeting\'s own link')
    ok(await others(p) === before, 'Now changes what it shows, never the order or size of the other tiles')
    await shot(p, `${tag}home-now-soon`)
    setEvents([])
    await kit.api('/calendar?refresh=1')
  })

  await part('a meeting recording', async () => {
    const id = 'now-rec'
    const d = path.join(kit.data, 'meetings', id)
    fs.mkdirSync(d, { recursive: true })
    fs.writeFileSync(path.join(d, 'meeting.json'), JSON.stringify({ id, title: 'Pricing call', status: 'recording', kind: 'general', startedAt: new Date(Date.now() - 14 * 6e4).toISOString() }))
    fs.writeFileSync(path.join(d, 'transcript.jsonl'), `${JSON.stringify({ t0: 1, t1: 3, text: 'Hello all', speaker: 'You' })}\n${JSON.stringify({ t0: 4, t1: 9, text: 'So **tiles** ship first, then widgets.', speaker: 'Priya' })}\n`)
    await until(async () => /Pricing call/.test(await nowText(p)), 15000)
    const text = await nowText(p)
    ok(/Recording · 1[45] min/.test(text) && /So tiles ship first, then widgets\./.test(text) && !/\*\*/.test(text) && /Priya/.test(text) && /Ask About It/.test(text) && /Stop/.test(text), 'a meeting recording: its time, the last thing said (as plain words) and who said it, Ask About It and Stop', text)
    ok(await others(p) === before, 'still the same tiles, in the same places')
    await shot(p, `${tag}home-now-recording`)
    await p.click('[data-tile="now"] button:has-text("Stop")')
    ok(!!(await until(async () => !/Recording/.test(await nowText(p)), 20000)), 'Stop stops it, and Now moves on', await nowText(p))
  })

  await part('an agent stopped on you', async () => {
    const dir = path.join(kit.home, 'code', 'shop')
    fs.mkdirSync(dir, { recursive: true })
    const a = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Deploy', newSpace: 'shop', prompt: 'ask npm run deploy' })
    const item = await until(async () => (await kit.api('/home')).items.find((i) => i.kind === 'agent' && i.group === 'needs' && i.paneId === a.paneId), 30000)
    ok(!!item, 'an agent asks for permission', item)
    // Ten minutes is a long time to wait in a test: the computer's answer says it's been that long.
    // (Of the item as that answer has it: its id is the agent's pane and turn, which can move on
    // after it was first seen above, and Now with the old one has nothing to show.)
    const ctx2 = await b.newContext({ viewport: { width: 1440, height: 1000 } })
    // No service worker, as in the desktop app: in WebKit, once the app's own has the page (a moment
    // after it opens, sooner than Home on a busy computer), what it asks never reaches the test's
    // answer, so Now had only the computer's (an agent that asked a moment ago isn't stuck).
    await noServiceWorker(ctx2)
    const stuckOf = (items) => items.find((i) => i.kind === 'agent' && i.group === 'needs' && i.paneId === a.paneId)
    await changeAnswer(ctx2, /\/api\/home(\?|$)/, (real) => { const it = stuckOf(real.items || []); return it ? { ...real, now: { show: 'stuck', id: it.id, machine: null }, items: real.items.map((i) => (i === it ? { ...i, since: new Date(Date.now() - 12 * 6e4).toISOString() } : i)) } : real })
    await ctx2.addInitScript(() => { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })) })
    const p2 = await ctx2.newPage()
    await p2.goto(kit.url, { waitUntil: 'domcontentloaded' })
    await p2.waitForSelector('[data-tile="now"] [data-now="stuck"]', { timeout: 30000 })
    const text = await p2.locator('[data-tile="now"] .ht-b').innerText()
    ok(/Waiting on you for 1[12] min/.test(text) && /Yes/.test(text), 'an agent stopped on you: its question, answered right in Now', text)
    await press(p2.locator('[data-tile="now"] button', { hasText: /^Yes/ }).first())
    ok(!!(await until(async () => !stuckOf((await kit.api('/home')).items), 20000)), 'Yes answers it, there')
    await ctx2.close()
  })

  await part('the phone', async () => {
    // (With a calendar it isn't allowed to see: the most Now has to say in a quiet hour.)
    const v = await page(b, kit.url, { phone: true, before: async (c) => {
      await noServiceWorker(c)
      await changeAnswer(c, /\/api\/home(\?|$)/, (real) => (real.now?.show === 'quiet' ? { ...real, now: { ...real.now, next: null, calendar: IS_MAC ? 'access' : 'none' } } : real))
      await c.route(/\/api\/calendar(\?|$)/, (x) => x.fulfill({ status: 403, json: { error: "Bridge AI isn't allowed to see your calendars yet.", code: 'calendarAccess' } }))
    } })
    await v.p.waitForSelector('[data-tile="now"] [data-now]', { timeout: 20000 })
    const a = await kit.api('/home')
    const shown = await v.p.$eval('[data-tile="now"] [data-now]', (x) => x.dataset.now)
    ok(shown === a.now.show, 'the phone\'s Now shows what the computer says, as the computer\'s window does', [shown, a.now.show])
    await until(async () => (await v.p.locator('[data-tile="now"] .hn-btns button').count()) === 2 && (!IS_MAC || /Allow It/.test(await v.p.locator('[data-tile="now"]').innerText())), 15000)
    for (const width of [390, 320]) {
      await v.p.setViewportSize({ width, height: 844 })
      await sleep(400)
      const f = await phoneFaults(v.p, '[data-tile="now"]')
      ok(!Object.keys(f).length && (await v.p.locator('[data-tile="now"] .hn-btns button').allInnerTexts()).map((x) => x.trim()).join('|') === 'Start an Agent|Take Notes', `on a phone, ${width} px: a quiet hour's words and buttons fit, each a whole target`, f)
      await shot(v.p, `${tag}home-now-phone-${width}`)
    }
    await v.ctx.close()
  })
  ok(!errors.filter((e) => !/access control checks/.test(e)).length, 'no page errors', errors)
  await ctx.close()
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
