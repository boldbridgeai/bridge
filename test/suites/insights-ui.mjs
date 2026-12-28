// Insights, a place of its own (src/components/insights/; server/insights.js recapOf, weekNote), in
// the browser named by BRIDGE_TEST_BROWSER, on a computer (light and dark) and a phone. Claude Code's
// and Codex's logs are made up here: last week, a Claude Code session in acme-billing and a Codex one
// in secret-launch; this week, a Claude Code one in acme-billing. With Meeting Insights on, two
// meetings last week (1 h and 30 min); acme-billing's project memory with a decision and a rule kept
// and an open item closed last week, and what mustn't count (a proposal, a note kept weeks ago, an
// open item edited but still open); and a write-up with two Try next items. The checks:
//   The week: last week whole and this week so far, each with its sessions, hours, projects, each
//     day, the tools by name and the top projects; a session counts in the week it was active in;
//     its meetings (how many and their hours), none with Meeting Insights off; no work week.
//   One click from the sidebar: its row opens Insights; ⌘K's Insights and Monday's notification's
//     link (?insights=week) open it too; Today has no Insights card any more.
//   The page (its Overview in full: insights-you.mjs): with too little to say anything of, a line that
//     says when there will be; the numbers, agents and meetings; Kept in Memory, under More, the week's kept decisions, closed open items and new rules
//     by project (never a proposal), each opening its note in Memory; the write-up, under More too;
//     the Meetings tab, Meeting Insights, opened at by ⌘K's Meeting Insights, Home's Meeting Insights
//     tile and ?insights=meetings, and saying where to turn it on while it's off.
//   The write-up: its digest has the meetings as numbers only (no title or name of anyone), and
//     Propose to memory on a Try next item puts it in To Keep as Insights' (an open item, never a
//     rule), to the project it's about or the one picked, from the page only.
//   Share Your Week: the picture names no project until one is ticked, then that one only, never an
//     account; the hours in meetings only once ticked, never a meeting's name; Save Picture saves a
//     PNG.
//   Home's Insights tile: added, it shows the week's hours and meetings, and a click opens Insights.
//   Monday's note (weekNote, at set times): on Monday from 9 and on Tuesday, once a week, only with a
//     session last week, saying what got finished and no project, with how many meetings while
//     Meeting Insights is on; Settings › Notifications turns it off.
//   The phone: More › Insights with the same sections, nothing too small to tap, cut short or off the
//     screen, and Share….
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { startKit, checks, until, browser, page as openPage, shot, phoneFaults, tapPlace, withoutCutOff, testClock, ROOT } from '../lib/harness.mjs'

const { ok, done } = checks('insights-ui')

// A Wednesday afternoon, for the server and the pages both. (BRIDGE_TEST_CLOCK="YYYY-MM-DD HH:MM": another.)
const clock = testClock(process.env.BRIDGE_TEST_CLOCK || '2026-12-16 15:40')
clock.here()
const page = (b, url, o = {}) => openPage(b, url, { ...o, before: (ctx) => clock.install(ctx) })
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
// secret-launch. This week: 20 minutes of Claude Code in acme-billing, ending now.
const seed = (home) => {
  claudeLog(home, 'acme-billing', at(monday, -6, 10), 30)
  codexLog(home, 'secret-launch', at(monday, -4, 14), 15)
  claudeLog(home, 'acme-billing', new Date(+NOW - 21 * 60000), 5)
}
// Last week's meetings, as Bridge AI keeps them: Tuesday 11:00 for an hour, Wednesday 15:00 for 30
// minutes. Their names and the people in them must never reach a picture, a note or a model.
const MEETING_WORDS = /Pricing review|Weekly sync|Priya|Dan Ruiz/
const meeting = (data, id, title, when, seconds, people) => {
  const d = path.join(data, 'meetings', id)
  fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(d, 'meeting.json'), JSON.stringify({ id, title, status: 'done', kind: 'general', startedAt: when.toISOString(), endedAt: new Date(+when + seconds * 1000).toISOString(), seconds, call: 'on', event: { title, attendees: people } }))
}
const meetings = (data) => {
  meeting(data, 'm1', 'Pricing review', at(monday, -6, 11), 3600, ['Priya Shah', 'Tester'])
  meeting(data, 'm2', 'Weekly sync', at(monday, -5, 15), 1800, ['Dan Ruiz', 'Tester'])
}
// acme-billing's project memory (projmemory.js's files, as it writes them), linked to its folder.
const PID = 'prj_acmeb2ll'
const nid = (s) => `n_${s.padEnd(10, 'a').slice(0, 10)}`
const NOTES = {
  decision: nid('decide'), rule: nid('rule'), closed: nid('closed'), old: nid('old'), open: nid('stillopen'), proposed: nid('proposed'),
}
const noteFile = (data, which, n) => {
  const dir = path.join(data, 'projects', PID, which === 'kept' ? 'memory' : 'proposed')
  fs.mkdirSync(dir, { recursive: true })
  const front = Object.entries(n).filter(([k, v]) => k !== 'body' && v !== undefined).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n')
  fs.writeFileSync(path.join(dir, which === 'kept' ? `${n.type}-note-${n.id.slice(2)}.md` : `${n.id}.md`), `---\n${front}\n---\n${n.body}\n`)
}
const memory = (data) => {
  fs.mkdirSync(path.join(data, 'projects', PID), { recursive: true })
  fs.writeFileSync(path.join(data, 'projects', PID, 'project.json'), JSON.stringify({ id: PID, name: 'acme-billing', also: [], path: '/work/acme-billing', remote: null, term: null, createdAt: at(monday, -30, 9).toISOString(), linkedAt: at(monday, -30, 9).toISOString() }))
  fs.writeFileSync(path.join(data, 'projects.json'), JSON.stringify({ projects: [{ path: '/work/acme-billing', name: 'acme-billing', addedAt: at(monday, -30, 9).toISOString(), id: PID }, { path: '/work/secret-launch', name: 'secret-launch', addedAt: at(monday, -30, 9).toISOString() }] }))
  const iso = (d) => d.toISOString()
  const base = (id, type, title, made) => ({ id, type, title, scope: `p.${PID}`, state: 'kept', by: 'you', source: 'you', created: iso(made), modified: iso(made), kept: iso(made), body: `${title}.` })
  noteFile(data, 'kept', base(NOTES.decision, 'decision', 'Refunds go through the ledger', at(monday, -6, 12)))
  noteFile(data, 'kept', base(NOTES.rule, 'rule', 'Every release has a changelog entry', at(monday, -4, 16)))
  // Closed last week (marked done: its date set to that day as it changed), from three weeks ago.
  const shut = at(monday, -3, 12)
  noteFile(data, 'kept', { ...base(NOTES.closed, 'open', 'Send the pricing sheet', at(monday, -21, 9)), modified: iso(shut), valid_until: iso(shut).slice(0, 10) })
  noteFile(data, 'kept', base(NOTES.old, 'decision', 'An old decision', at(monday, -21, 9)))
  // Edited last week, still open (its date ahead, as a due date gives it).
  noteFile(data, 'kept', { ...base(NOTES.open, 'open', 'Still open item', at(monday, -21, 9)), modified: iso(at(monday, -5, 9)), due: iso(at(monday, 14, 9)).slice(0, 10), valid_until: iso(at(monday, 28, 9)).slice(0, 10) })
  const p = base(NOTES.proposed, 'decision', 'A proposal never kept', at(monday, -5, 10))
  noteFile(data, 'proposed', { ...p, state: 'proposed', by: 'agent', kept: undefined })
}
// The last write-up, as insights.js keeps it: two Try next items, one about acme-billing.
const report = (data) => {
  fs.mkdirSync(path.join(data, 'insights'), { recursive: true })
  fs.writeFileSync(path.join(data, 'insights', 'report.json'), JSON.stringify({
    summary: 'A steady week.', working: [{ title: 'Short sessions', detail: 'Most sessions were under an hour.' }], friction: [],
    tryNext: [{ title: 'Split big billing tasks', detail: 'Give acme-billing\'s agent one part of a task at a time.', project: 'acme-billing' }, { title: 'Keep Thursday afternoons clear', detail: 'Your agents did most on days with fewer meetings.', project: null }],
    agents: [], generatedAt: new Date().toISOString(), by: 'Claude Code', who: 'claude', from: at(monday, -29, 0).toISOString().slice(0, 10), to: NOW.toISOString().slice(0, 10), sessions: 3,
  }))
}

// ---------- Monday's note, at set times (weekNote in a process of its own) ----------
// spans: the meetings as meetinsights.js gives them (Meeting Insights on), or none.
const noteAt = (home, data, times, spans = null) => {
  const code = `const m = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'insights.js')).href)}); ${spans ? `m.setup({ meetings: async () => ${JSON.stringify(spans)} });` : ''} const out = []; for (const t of ${JSON.stringify(times.map((x) => +x))}) out.push(await m.weekNote(t)); console.log('@@' + JSON.stringify(out)); process.exit(0)`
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
  ok(nine && nine.title === 'Last week with your agents' && /^Claude Code and Codex worked in 2 sessions, across 2 projects\. Open Insights to see the rest\.$/.test(nine.body), 'on Monday from 9: last week in a line; nothing finished that the logs show, so who worked and where', nine)
  ok(nine && !/acme-billing|secret-launch/.test(JSON.stringify(nine)) && !/meeting/.test(nine.body), 'and it names no project, as it may show on a lock screen; nothing of meetings with Meeting Insights off', nine)
  ok(again === null && tue === null, 'said once a week: not again that Monday, nor on Tuesday', { again, tue })
  const [sunday, tuesday] = noteAt(home, path.join(tmp, 'data2'), [at(monday, 6, 12), at(monday, 1, 12)])
  ok(sunday === null && tuesday && /2 sessions/.test(tuesday.body), 'not on other days; on Tuesday when Monday had none (the computer was off)', { sunday, tuesday })
  const [met] = noteAt(home, path.join(tmp, 'data4'), [mon(10)], [{ start: +at(monday, -6, 11), seconds: 3600, series: false }, { start: +at(monday, -5, 15), seconds: 1800, series: true }, { start: +at(monday, -13, 9), seconds: 3600, series: false }])
  ok(met && /across 2 projects\. 2 meetings\. Open Insights/.test(met.body), 'with Meeting Insights on, last week\'s meetings too (not the week before\'s)', met)
  const empty = path.join(tmp, 'empty')
  fs.mkdirSync(empty, { recursive: true })
  const [none] = noteAt(empty, path.join(tmp, 'data3'), [mon(10)])
  ok(none === null, 'and nothing at all when last week had no session', none)
  fs.rmSync(tmp, { recursive: true, force: true })
}

const kit = await startKit('insights-ui', { config: { meetings: { insights: true } }, env: ({ home }) => { seed(home); return clock.env } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const SECRET = /acme-billing|secret-launch/
// The page once its numbers are in, and what's worth knowing has been looked for.
const ready = async (ip) => { await ip.locator('.nm').waitFor({ timeout: 20000 }); await until(async () => !(await ip.locator('[data-looking]').count()) && (await ip.locator('.fd, .fd-none').count()) > 0, 30000) }
const FIRST = /^Your first findings come after a week or two of work with agents: /
const err = (p, body, method) => kit.api(p, body, method).then(() => null, (e) => e)
try {
  await kit.api('/setup', { name: 'Tester' })
  // (After setup, which writes its list of projects: the made-up ones, the memory, the write-up.)
  meetings(kit.data)
  memory(kit.data)
  report(kit.data)

  // ---------- The week, as the server says it ----------
  const wk = await kit.api('/insights/week')
  const tools = (w) => w.tools.map((x) => `${x.label} ${x.hours}`)
  ok(wk.last.sessions === 2 && wk.last.hours === 3 && wk.last.projects === 2, 'last week: 2 sessions, 3 hours, 2 projects', wk.last)
  ok(JSON.stringify(tools(wk.last)) === JSON.stringify(['Claude Code 2', 'Codex 1']) && wk.last.top.map((p) => p.name).join() === 'acme-billing,secret-launch', 'by tool (Claude Code, then Codex) and the top projects, most time first', { tools: tools(wk.last), top: wk.last.top })
  ok(wk.last.daily.length === 7 && wk.last.daily[1].hours === 2 && wk.last.daily[3].hours === 1 && wk.last.daily.reduce((n, d) => n + d.hours, 0) === 3, 'each day of it, Monday first', wk.last.daily)
  ok(wk.now.sessions === 1 && wk.now.top[0]?.name === 'acme-billing' && wk.now.before.sessions === 2, 'this week so far: its session, with last week to compare', wk.now)
  const lm = wk.last.meetings
  ok(lm && lm.n === 2 && lm.hours === 1.5 && !('workWeek' in lm) && !('left' in lm) && lm.daily[1].hours === 1 && lm.daily[2].hours === 0.5 && wk.now.meetings?.n === 0,
    'its meetings: 2 last week, 1.5 h (Tuesday 1 h, Wednesday 30 min), and no work week to take them from; none this week', { last: lm, now: wk.now.meetings })
  ok(!MEETING_WORDS.test(JSON.stringify(wk)), 'and nothing of a meeting but its numbers: no title, nobody in it', JSON.stringify(wk).match(MEETING_WORDS))

  // ---------- What You Learned, as the server says it ----------
  const ins = await kit.api('/insights')
  const ln = ins.learned?.last
  const titles = (l, k) => (l?.[0]?.[k] || []).map((x) => x.title)
  ok(Array.isArray(ln) && ln.length === 1 && ln[0].id === PID && ln[0].name === 'acme-billing' && JSON.stringify(titles(ln, 'decisions')) === '["Refunds go through the ledger"]'
    && JSON.stringify(titles(ln, 'closed')) === '["Send the pricing sheet"]' && JSON.stringify(titles(ln, 'rules')) === '["Every release has a changelog entry"]',
  'What You Learned, last week: acme-billing\'s decision kept, open item closed and rule added; not a proposal, a note kept weeks ago or an open item that was only edited', ln)
  ok(Array.isArray(ins.learned?.now) && !ins.learned.now.length, 'and nothing this week yet', ins.learned?.now)
  ok(ins.meetingsOn === true && JSON.stringify(ins.targets) === JSON.stringify([{ name: 'acme-billing' }, { name: 'secret-launch' }]), 'Try next items can go to your projects among the last 30 days\', most time first', ins.targets)

  // ---------- The write-up's digest: the meetings as numbers only ----------
  {
    const code = `const ins = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'insights.js')).href)}); const mi = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'meetinsights.js')).href)}); const sp = await mi.spans(); const s = await ins.scan(); console.log('@@' + JSON.stringify({ keys: [...new Set(sp.flatMap((x) => Object.keys(x)))], digest: ins.digest(s, sp), without: ins.digest(s) })); process.exit(0)`
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { PATH: process.env.PATH, HOME: kit.home, BRIDGE_HOME: kit.data }, encoding: 'utf8', timeout: 60000 })
    let got = null
    try { got = JSON.parse(r.stdout.slice(r.stdout.indexOf('@@') + 2)) } catch { got = { error: (r.stdout + r.stderr).slice(-800) } }
    ok(JSON.stringify(got.keys) === '["start","seconds","series"]', 'the meetings reach Insights as a start, a length and whether in a series, nothing else', got.keys || got)
    ok(/Meetings recorded on this computer in the same days \(numbers only, no titles, names or transcripts\): 2 meetings, 1\.5 hours/.test(got.digest || '') && /Meeting hours by week/.test(got.digest || '') && !MEETING_WORDS.test(got.digest || ''),
      'the write-up\'s digest has the meetings beside the sessions, as numbers, with no meeting\'s title or anyone\'s name', (got.digest || JSON.stringify(got)).slice(0, 1200))
    ok(got.without && !/Meetings recorded/.test(got.without), 'and none of it with Meeting Insights off')
  }
  ok((await err('/insights/propose', { item: 0, to: 'acme-billing' }))?.status === 403, 'Propose to memory: refused to a program with the key, from Bridge AI\'s page only')

  // ---------- The computer: one click from the sidebar ----------
  for (const mode of ['light', 'dark']) {
    const { p, ctx, errors } = await page(b, kit.url, { mode })
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    const row = p.locator('.rail-nav .rail-nav-btn[data-place="insights"]')
    ok(await row.count() === 1 && (await row.innerText()).trim() === 'Insights', `${mode}: the sidebar has an Insights row`, await row.count())
    await row.click()
    const ip = p.locator('.ip')
    await ready(ip)
    ok(await row.evaluate((e) => e.classList.contains('on')), `${mode}: one click opens Insights, its row marked`)
    const over = ip.locator('.ip-body')
    const said = await over.innerText()
    ok(FIRST.test(await ip.locator('.fd-none').innerText()) && !(await ip.locator('.fd').count()), `${mode}: three conversations are too few to say anything of: it says so, and when there will be`, await ip.locator('.fds').innerText())
    ok(/Agents worked\s*3\.3 h\s*3 sessions/.test(await ip.locator('[data-stat="worked"]').innerText()) && /While you were away/.test(said) && /Meetings\s*2\s*1\.5 h/.test(await ip.locator('[data-stat="met"]').innerText()) && !MEETING_WORDS.test(said), `${mode}: and its numbers, the last 30 days', the meetings among them; no meeting named`, said.slice(0, 400))
    ok(!/hour week|work week|working week|\bleft\b|leaves/i.test(said), `${mode}: and no word of a work week, or what's left of one`, said.slice(0, 400))
    ok(/acme-billing\s+2\.3 h\s+secret-launch\s+1 h/.test(await ip.locator('[data-section="projects"]').innerText()), `${mode}: the projects, most time first`, await ip.locator('[data-section="projects"]').innerText())
    ok(await ip.locator('[data-section="days"] .in-col').count() === 30, `${mode}: a bar for each day`)
    await ip.locator('[data-period="7"]').click()
    ok(!!(await until(async () => (await ip.locator('[data-section="days"] .in-col').count()) === 7 && /1\.3 h\s*2 sessions/.test(await ip.locator('[data-stat="worked"]').innerText()), 8000)) && !(await ip.locator('[data-stat="met"]').count()), `${mode}: 7 days: theirs alone`, await ip.locator('.nm-figs').innerText())
    await ip.locator('[data-period="30"]').click()
    await ip.locator('.in-more-btn').click()
    ok(/Claude Code\s+2\.3 h\s+Codex\s+1 h/.test(await ip.locator('[data-section="agents"]').innerText()), `${mode}: More: by agent`, await ip.locator('[data-section="agents"]').innerText())
    // Kept in Memory: last week's, with nothing kept yet this week.
    const learned = ip.locator('[data-section="learned"]')
    const lt = await learned.innerText()
    ok(/Kept in Memory\s*last week/.test(lt) && /acme-billing/.test(lt) && /Refunds go through the ledger\s*Decision kept/.test(lt) && /Send the pricing sheet\s*Open item closed/.test(lt) && /Every release has a changelog entry\s*Rule added/.test(lt) && !/A proposal never kept|An old decision|Still open item/.test(lt),
      `${mode}: Kept in Memory: last week's decision kept, open item closed and rule added, by project, and nothing else`, lt)
    await shot(p, `${tag}insights-${mode}`)
    // Today has no Insights card of its own now.
    ok(!(await p.locator('#card-sparkle').count()), `${mode}: Today has no Insights card any more`)
    // Share Your Week: no project names until one is ticked; the meetings' hours once ticked.
    // (On a Wednesday it's the week so far; on a Monday, the one before, with everything in it.)
    await ip.locator('.in-share-btn').click()
    const soFar = await p.locator('.ip-modal.ip-share .ip-card-pic img').getAttribute('alt', { timeout: 10000 })
    ok(/My week so far with AI coding agents\. Dec 14 – 20\. 1 session\. 0\.3 h working\. 1 project\. Claude Code 0\.3 h\./.test(soFar.replace(/\s/g, ' ')) && !SECRET.test(soFar), `${mode}: on a Wednesday, the share card says the week so far`, soFar)
    await p.keyboard.press('Escape')
    await p.locator('.ip-modal.ip-share').waitFor({ state: 'detached', timeout: 3000 })
    const mon = await openPage(b, kit.url, { mode, before: (c) => testClock('2026-12-14 09:30').install(c) })
    await mon.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await mon.p.locator('.rail-nav .rail-nav-btn[data-place="insights"]').click()
    await mon.p.locator('.ip .in-share-btn').click()
    const dlg = mon.p.locator('.ip-modal.ip-share')
    const img = dlg.locator('.ip-card-pic img')
    await img.waitFor({ timeout: 10000 })
    const alt0 = await img.getAttribute('alt')
    ok(/2 sessions/.test(alt0) && /3 h working/.test(alt0) && /2 projects/.test(alt0) && /Claude Code 2 h/.test(alt0) && !SECRET.test(alt0) && !/Main|Not known/.test(alt0) && !/meetings/.test(alt0), `${mode}: the share card says the week and the tools, and no project names or meetings by default`, alt0)
    ok(await dlg.locator('.ip-pick input[type="checkbox"]:checked').count() === 0, `${mode}: nothing ticked to start with`)
    await shot(mon.p, `${tag}insights-share-${mode}`)
    if (mode === 'light') {
      await dlg.locator('.ip-pick-meet input').check()
      const altM = await until(async () => { const a = await img.getAttribute('alt'); return /1\.5 h in meetings/.test(a) && a }, 8000)
      ok(altM && !MEETING_WORDS.test(altM) && !SECRET.test(altM), 'the hours in meetings ticked: on the picture as a number, never a meeting\'s name or anyone in it', altM)
      await dlg.locator('.ip-pick-meet input').uncheck()
      await dlg.locator('.ip-pick-row', { hasText: 'acme-billing' }).locator('input').check()
      const alt1 = await until(async () => { const a = await img.getAttribute('alt'); return /acme-billing/.test(a) && a }, 8000)
      ok(alt1 && !/secret-launch/.test(alt1) && !/meetings/.test(alt1), 'a project ticked: that one is on the picture, and only that one', alt1)
      const [dl] = await Promise.all([mon.p.waitForEvent('download', { timeout: 10000 }), dlg.locator('button', { hasText: 'Save Picture' }).click()])
      const file = await dl.path().catch(() => null)
      const head = file ? fs.readFileSync(file).subarray(0, 8).toString('hex') : ''
      ok(/^my-week-\d{4}-\d\d-\d\d\.png$/.test(dl.suggestedFilename()) && head === '89504e470d0a1a0a', 'Save Picture saves it as a PNG', { name: dl.suggestedFilename(), head })
    }
    // Closed by Esc, or by its ×.
    if (mode === 'dark') await mon.p.keyboard.press('Escape')
    else await dlg.locator('.ip-modal-head button[aria-label="Close"]').click()
    ok(!!(await dlg.waitFor({ state: 'detached', timeout: 3000 }).then(() => true, () => false)), `${mode}: the share card closes (${mode === 'dark' ? 'Esc' : 'its ×'})`)
    ok(!withoutCutOff(mon.errors).length, `${mode}: no page errors on the Monday`, mon.errors)
    await mon.ctx.close()
    // Meetings: Meeting Insights.
    await ip.locator('[data-view="meetings"]').click()
    const meet = ip.locator('[data-section="meetings"]')
    ok(!!(await until(() => meet.locator('.mi .nm-figs').isVisible(), 15000)) && /Meetings\s*2/.test(await meet.locator('.nm-figs').innerText()) && /Time in meetings\s*1\.5 h/.test(await meet.locator('.nm-figs').innerText()) && !(await meet.locator('[data-section="people"], [data-section="weeks"]').count()) && /^After about 5 meetings with notes/.test(await meet.locator('.fd-none').innerText()), `${mode}: Meetings: with two, how many and how long, and when it can say more`, (await meet.innerText().catch(() => '')).slice(0, 300))
    // The whole page, for a look at it all.
    const tall = await ip.locator('.ip-body').evaluate((e) => e.scrollHeight)
    await p.setViewportSize({ width: 1440, height: Math.min(6000, tall + 120) })
    await p.waitForTimeout(300)
    await shot(p, `${tag}insights-page-${mode}`)
    await p.setViewportSize({ width: 1440, height: 900 })
    ok(!withoutCutOff(errors).length, `${mode}: no page errors`, errors)
    await ctx.close()
  }

  // ---------- Propose to memory, and Kept in Memory's notes in Memory ----------
  {
    const { p, ctx, errors } = await page(b, kit.url)
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await p.locator('.rail-nav .rail-nav-btn[data-place="insights"]').click()
    const ip = p.locator('.ip')
    await ip.locator('.in-more-btn').click()
    await ip.locator('[data-section="writeup"] .ins-report').waitFor({ timeout: 20000 })
    const first = ip.locator('[data-section="writeup"] li[data-item="tryNext0"]')
    const second = ip.locator('[data-section="writeup"] li[data-item="tryNext1"]')
    ok(await first.locator('select.ip-propose-to').inputValue() === 'acme-billing' && await second.locator('select.ip-propose-to').inputValue() === 'acme-billing' && !(await ip.locator('li[data-item^="working"] .ip-propose').count()),
      'Try next items each have Propose to memory, to the project the item is about (else the most worked on); nothing else in the write-up does')
    await first.locator('.ip-propose button', { hasText: 'Propose to memory' }).click()
    ok(!!(await until(async () => /Proposed to acme-billing\. It waits in To Keep\./.test(await first.locator('.ip-propose.done').innerText().catch(() => '')), 8000)), 'one click: proposed, and it says where it waits')
    await second.locator('select.ip-propose-to').selectOption('secret-launch')
    await second.locator('.ip-propose button', { hasText: 'Propose to memory' }).click()
    ok(!!(await until(async () => /Proposed to secret-launch/.test(await second.locator('.ip-propose.done').innerText().catch(() => '')), 8000)), 'another project picked for the next: proposed there')
    const review = await kit.api('/memory/review')
    const scopeOf = (name) => review.scopes.find((s) => s.name === name)
    const a = scopeOf('acme-billing'), s = scopeOf('secret-launch')
    const item = a?.groups.flatMap((g) => g.items).find((x) => x.title === 'Split big billing tasks')
    ok(a?.scope === `p.${PID}` && item && item.type === 'open' && item.by === 'insights' && /^insights:\d{4}-\d\d-\d\d$/.test(item.source) && item.state === 'proposed' && a.groups.some((g) => /^Insights, /.test(g.label)),
      'in To Keep: acme-billing\'s, an open item from Insights\' write-up, waiting (never kept, never a rule)', a)
    const pid2 = JSON.parse(fs.readFileSync(path.join(kit.data, 'projects.json'), 'utf8')).projects.find((x) => x.path === '/work/secret-launch')?.id
    ok(/^prj_/.test(pid2 || '') && s?.scope === `p.${pid2}` && s.groups[0].items[0].title === 'Keep Thursday afternoons clear', 'and secret-launch\'s, its project given an id for it', { pid2, s })
    ok(!(await kit.api(`/memory/projects/${PID}`)).notes.open.some((n) => n.title === 'Split big billing tasks'), 'nothing kept by itself: acme-billing\'s notes are as they were')
    // Proposed again after a reload: said as proposed, not offered again.
    await p.reload()
    if (await p.locator('.ip .in-more-btn').getAttribute('aria-expanded', { timeout: 20000 }) === 'false') await p.locator('.ip .in-more-btn').click()
    await p.locator('.ip [data-section="writeup"] li[data-item="tryNext0"] .ip-propose.done').waitFor({ timeout: 20000 })
    ok(!(await p.locator('.ip [data-section="writeup"] li[data-item^="tryNext"] .ip-propose button', { hasText: 'Propose to memory' }).count()), 'after a reload: each said as proposed, not offered again')
    // A note in Kept in Memory opens in Memory, at that note.
    await p.locator('[data-section="learned"] .ip-learn-row', { hasText: 'Every release has a changelog entry' }).click()
    const note = p.locator(`.mp-view[data-project="${PID}"] .mp-note[data-id="${NOTES.rule}"]`)
    ok(!!(await until(() => note.isVisible(), 15000)), 'Kept in Memory: a note opens in Memory, at its project and that note')
    await shot(p, `${tag}insights-learned-memory`)
    ok(!withoutCutOff(errors).length, 'no page errors', errors)
    await ctx.close()
  }

  // ⌘K's Insights and Meeting Insights, and Monday's notification's link.
  {
    const { p, ctx } = await page(b, kit.url)
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await p.keyboard.press('ControlOrMeta+k')
    await p.locator('.palette input').fill('Insights')
    const item = p.locator('.pal-item[data-id="a:coding-insights"]')
    await item.waitFor({ timeout: 5000 })
    await item.click()
    ok(!!(await p.locator('.ip .nm').waitFor({ timeout: 15000 }).then(() => true, () => false)), '⌘K\'s Insights opens it')
    // At the Meetings tab, from its top.
    const atMeetings = async (pg) => until(async () => {
      const [sec, body] = await Promise.all([pg.locator('.ip [data-section="meetings"]').boundingBox(), pg.locator('.ip .ip-body').boundingBox()])
      return sec && body && (await pg.locator('.ip [data-section="meetings"] .nm-figs').isVisible()) && Math.abs(sec.y - body.y) < 40
    }, 15000)
    await p.keyboard.press('ControlOrMeta+k')
    await p.locator('.palette input').fill('Meeting Insights')
    await p.locator('.pal-item[data-id="a:insights"]').click()
    ok(!!(await atMeetings(p)), '⌘K\'s Meeting Insights opens Insights at its Meetings tab')
    await ctx.close()
    const link = await page(b, `${kit.url}/?insights=week`)
    ok(!!(await link.p.locator('.ip .nm').waitFor({ timeout: 20000 }).then(() => true, () => false)) && await link.p.locator('[data-period="7"]').getAttribute('aria-selected') === 'true', 'and Monday\'s notification\'s link (?insights=week) opens it, at 7 days')
    await link.ctx.close()
    const ml = await page(b, `${kit.url}/?insights=meetings`)
    ok(!!(await atMeetings(ml.p)), 'and ?insights=meetings, at Meetings', await ml.p.evaluate(() => ({ section: document.querySelector('.ip [data-section="meetings"]')?.getBoundingClientRect().y, body: document.querySelector('.ip .ip-body')?.getBoundingClientRect().y })).catch((e) => e.message))
    await ml.ctx.close()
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

  // ---------- Home's Insights and Meeting Insights tiles ----------
  {
    await kit.api('/settings', { home: { on: true } }, 'PATCH')
    const lay = await until(async () => kit.api('/home').then((h) => h, () => null), 8000)
    const tiles = lay?.layouts?.computer?.tiles || []
    ok(!tiles.includes('recap'), 'Home: the Insights tile isn\'t there until you add it', tiles)
    await kit.api('/home-layout', { for: 'computer', tiles: [...tiles.filter((x) => x !== 'insights'), 'recap', 'insights'] })
    const { p, ctx } = await page(b, kit.url)
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await p.locator('.rail-nav-btn', { hasText: 'Home' }).first().click()
    const tile = p.locator('[data-tile="recap"]')
    await tile.locator('.hr-recap, .ht-none').first().waitFor({ timeout: 20000 })
    const said = await tile.innerText()
    ok(/Insights/.test(said) && /\d+(\.\d)? h/.test(said) && /\d+ sessions?, \d+ projects?/.test(said) && /\d+(\.\d)? h in meetings/.test(said) && !MEETING_WORDS.test(said), 'added, it shows the week: hours, sessions and projects, and the hours in meetings', said)
    await shot(p, `${tag}insights-home-tile`)
    await tile.locator('.ht-b').click()
    ok(!!(await p.locator('.ip .nm').waitFor({ timeout: 15000 }).then(() => true, () => false)), 'and a click opens Insights')
    await p.locator('.rail-nav-btn', { hasText: 'Home' }).first().click()
    await p.locator('[data-tile="insights"] .ht-b').click({ timeout: 15000 })
    ok(!!(await until(async () => {
      const [sec, body] = await Promise.all([p.locator('.ip [data-section="meetings"]').boundingBox(), p.locator('.ip .ip-body').boundingBox()])
      return sec && body && Math.abs(sec.y - body.y) < 40
    }, 15000)), 'Home\'s Meeting Insights tile opens Insights at its Meetings tab')
    await ctx.close()
    await kit.api('/settings', { home: { on: false } }, 'PATCH')
  }

  // ---------- The phone: More › Insights ----------
  {
    const { p, ctx, errors } = await page(b, kit.url, { phone: true })
    await tapPlace(p, 'insights')
    const ip = p.locator('.ip.phone')
    await ready(ip)
    ok(await p.locator('.tabbar [role="tab"][data-tab="more"]').getAttribute('aria-selected') === 'true', 'phone: Insights is in More, which is lit')
    await ip.locator('.in-more-btn').tap()
    await ip.locator('.ip-learn-row').first().waitFor({ timeout: 15000 })
    ok(FIRST.test(await ip.locator('.fd-none').innerText()) && /3\.3 h/.test(await ip.locator('[data-stat="worked"]').innerText()) && /1\.5 h/.test(await ip.locator('[data-stat="met"]').innerText()) && (await ip.locator('.ip-learn-row').count()) === 3,
      'phone: the same, with its meetings and Kept in Memory', await ip.locator('.ip-body').innerText())
    const faults = await phoneFaults(p, '.ip.phone')
    ok(!Object.keys(faults).length, 'phone: nothing too small to tap, cut short or off the screen', faults)
    await shot(p, `${tag}insights-phone`)
    const tall = await ip.locator('.ip-body').evaluate((e) => e.scrollHeight)
    await p.setViewportSize({ width: 390, height: Math.min(9000, tall + 200) })
    await p.waitForTimeout(300)
    await shot(p, `${tag}insights-phone-page`)
    await p.setViewportSize({ width: 390, height: 844 })
    await ip.locator('.in-share-btn').click()
    const dlg = p.locator('.ip-modal.ip-share')
    await dlg.locator('.ip-card-pic img').waitFor({ timeout: 10000 })
    ok(await dlg.locator('button', { hasText: 'Share…' }).count() === 1 && !(await dlg.locator('button', { hasText: 'Copy Picture' }).count()), 'phone: the share card has Share…, for the phone\'s share sheet')
    const dFaults = await phoneFaults(p, '.ip-modal')
    ok(!Object.keys(dFaults).length, 'phone: the share card, nothing too small to tap, cut short or off the screen', dFaults)
    await shot(p, `${tag}insights-phone-share`)
    ok(!withoutCutOff(errors).length, 'phone: no page errors', errors)
    await ctx.close()
  }

  // ---------- Meeting Insights off ----------
  {
    await kit.api('/settings', { meetings: { insights: false } }, 'PATCH')
    const off = await kit.api('/insights/week')
    ok(off.last.meetings === null && off.now.meetings === null && (await kit.api('/insights')).meetingsOn === false, 'Meeting Insights off: the week has no meetings in it')
    const { p, ctx, errors } = await page(b, `${kit.url}/?insights=meetings`)
    const meet = p.locator('.ip [data-section="meetings"]')
    ok(!!(await until(async () => /Your recorded meetings added up.*turns on by itself after 5 meetings, or in Settings › Meetings & Voice › Meetings › Meeting Insights\./s.test(await meet.locator('[data-off]').innerText().catch(() => '')), 15000))
      && !(await meet.locator('.mi').count()), 'and Insights\' Meetings says what it is and where to turn it on', await meet.innerText().catch(() => ''))
    await p.locator('.ip [data-view="overview"]').click()
    await p.locator('.ip .nm').waitFor({ timeout: 15000 })
    ok(!(await p.locator('.ip [data-stat="met"]').count()) && !/meeting/i.test(await p.locator('.ip .ip-body').innerText()), 'and Overview is without meetings')
    await p.locator('.ip [data-view="meetings"]').click()
    await meet.locator('[data-empty] button', { hasText: 'Turn On' }).click()
    ok(!!(await until(() => p.locator('[data-setting="meeting-insights"]').isVisible(), 10000)), 'Turn On opens its switch in Settings')
    await shot(p, `${tag}insights-meetings-off`)
    ok(!withoutCutOff(errors).length, 'no page errors', errors)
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
