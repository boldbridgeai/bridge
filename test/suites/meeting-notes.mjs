// Your meeting notes, what Granola does that was left (server/meetnotes.js), in the browser named by
// BRIDGE_TEST_BROWSER, with a stand-in calendar (bridgecal) and a stand-in model (stand-ins/model.mjs,
// which fills in each of your lines with the first line said that shares a word with it).
//   Templates: One-on-one, Standup, Interview and Sales call to start with; yours made, changed and
//   refused without a name; one picked by a calendar title as a meeting starts (its outline your notes),
//   picked for a meeting (its missing headings added), and as the summary's Template (what it looks for).
//   Notes before a meeting, on its calendar entry: kept by the event (a line added elsewhere meanwhile
//   kept too), marked on the calendar, and the notes the meeting opens with as it starts, in their own
//   shape; a template its name picks then only says what to look for.
//   Filled in after: each line kept as typed, with what was said about it under it and when; a line the
//   meeting said nothing about gets nothing; out of date once you change your notes, filled in again on
//   asking; in the saved Markdown, set apart. Refused, saying why, with no notes, while it records.
//   History: your notes before you changed them, the summary before it was written again and the
//   filled-in notes before they were filled in again; one put back, what was there kept first.
//   The follow-up email: in your voice (How You Write), to the others invited (not you), shorter on
//   asking, your edits kept, and only ever a draft: Open in your mail app is a mailto link.
//   The page: My notes filled in (yours and AI Assist's set apart, with times), Edit, History and Put
//   this back, the template picker, Your Templates, the follow-up from AI Assist, the next meeting's
//   Notes on Meetings and an event's Your Notes in Today › Calendar; on a phone (390 px, dark) nothing
//   too small to tap, off the screen or zooming.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startModel, checks, until, browser, page, shot, phoneFaults, noServiceWorker, IS_MAC, listening } from '../lib/harness.mjs'

const { ok, skip, done } = checks('meeting-notes')
const DAY = 864e5
const ymd = (d) => new Date(d).toLocaleDateString('en-CA')
// Today's meetings ahead: a 1:1 in two hours (or just before midnight, the latest it can be), and one later.
const NOW = Date.now()
const at = (mins) => new Date(Math.min(NOW + mins * 60e3, new Date(NOW).setHours(23, 0, 0, 0) + (mins - 120) * 60e3))
const guest = (name, email, you = false) => ({ name, email, status: 'accepted', role: 'required', organizer: false, you })
const ev = (title, start, end, more = {}) => ({ title, calendar: 'Work', start: start.toISOString(), end: end.toISOString(), allDay: false, location: '', canceled: false, color: '#1badf8', uid: `uid-${title.toLowerCase().replace(/\W+/g, '-')}`, local: null, repeats: false, response: 'accepted', url: '', notes: '', ...more })
let ONE = ev('Weekly 1:1 with Dana', at(120), at(150), { attendees: ['Dana Whit'], emails: ['dana.whit@example.org', 'sam@example.com'], guests: [guest('Sam Tester', 'sam@example.com', true), guest('Dana Whit', 'dana.whit@example.org')] })
// (Never within ten minutes of what's recorded here, or the calendar takes that for it: just before midnight
// it's after midnight. meetprep.js recorded().)
const later = (mins) => new Date(Math.max(+at(mins), NOW + (mins - 150) * 60e3))
let REVIEW = ev('Roadmap review', later(180), later(210), { attendees: ['Kim Sato'], emails: ['kim.sato@example.org'], guests: [guest('Kim Sato', 'kim.sato@example.org')] })
const calendar = (bin) => {
  fs.writeFileSync(path.join(bin, 'bridgecal.cjs'), `const fs = require('node:fs'), path = require('node:path')
const c = JSON.parse(fs.readFileSync(path.join(__dirname, 'bridgecal.json'), 'utf8'))
if (process.argv[2] === 'events') {
  const from = new Date(process.argv[3] + 'T00:00:00'), to = new Date(process.argv[4] + 'T00:00:00'); to.setDate(to.getDate() + 1)
  process.stdout.write(JSON.stringify(c.events.filter((e) => new Date(e.start) < to && new Date(e.end) > from))); process.exit(0)
}
process.stdout.write('granted\\n')`)
  fs.writeFileSync(path.join(bin, 'bridgecal'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, 'bridgecal.cjs')}" "$@"\n`, { mode: 0o755 })
  fs.writeFileSync(path.join(bin, 'bridgecal.json'), JSON.stringify({ events: [ONE, REVIEW] }))
  return path.join(bin, 'bridgecal')
}
const kit = await startKit('meeting-notes', { config: { name: 'Sam Tester' }, env: ({ bin }) => ({ BRIDGE_CALASK: calendar(bin), BRIDGE_NOTES_VERSION_MS: '0' }) })
const model = await startModel('meeting-notes')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const api = kit.api
const err = (p, body, method) => api(p, body, method).then(() => null, (e) => e)
const dirOf = (id) => path.join(kit.data, 'meetings', id)
const said = (id, rows) => fs.appendFileSync(path.join(dirOf(id), 'transcript.jsonl'), rows.map(([src, t0, text]) => JSON.stringify({ src, t0, t1: t0 + 3, text, engine: 'test' })).join('\n') + '\n')
const settled = (id, test = (x) => x.summary && !x.summarizing && x.filled?.lines && !x.filled.working) => until(async () => { const x = await api(`/meetings/${id}`); return x.status === 'done' && test(x) ? x : null }, 30000)
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const pages = []
const open = async (look = {}) => { const pg = await page(b, kit.url, { ...look, before: async (c) => { await noServiceWorker(c); await look.before?.(c) } }); pages.push(pg); return pg }
const openMeeting = async (p, id) => { await listening(p, 'bridge-open-meeting'); await p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id: x } })), id); await p.waitForSelector('.mt-view .mt-title', { timeout: 15000 }) }
let ONE_ID = null

try {
  await api('/setup', { name: 'Sam Tester' })
  await api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await api('/settings', { meetings: { engine: 'openai', model: 'openai:gpt-5' } }, 'PATCH')

  // ---------- Templates ----------
  await part('templates', async () => {
    const t0 = await api('/meetings/templates')
    ok(t0.templates.map((x) => x.name).join() === 'One-on-one,Standup,Interview,Sales call' && t0.templates.every((x) => x.outline.startsWith('## ') && x.ask && x.match), 'four templates to start with, each an outline, what the summary looks for and the words that pick it', t0.templates.map((x) => x.name))
    const bad = await err('/meetings/templates', { templates: [...t0.templates, { name: '  ', outline: '## A' }] }, 'PUT')
    ok(!!bad && /Template 5 needs a name/.test(bad.message) && (await api('/meetings/templates')).templates.length === 4, 'a template with no name is refused, saying which, and nothing is saved', bad?.message)
    const mine = { name: 'Design review', match: 'design review, crit', outline: '## Decisions\n\n## Open questions\n', ask: 'This is a design review. Pull out what was decided about the design and what is still open.' }
    const t1 = await api('/meetings/templates', { templates: [...t0.templates, mine] }, 'PUT')
    ok(t1.templates.at(-1).id === 'design-review' && t1.templates.at(-1).name === 'Design review' && t1.templates.length === 5, 'one of your own made, with an id from its name', t1.templates.at(-1))
  })

  // The events as the app has them (calendar.js: each one's lasting id with its start).
  const R0 = await api(`/calendar/range?from=${ymd(NOW)}&to=${ymd(NOW + DAY)}`)
  ONE = R0.events.find((e) => e.title === ONE.title) || ONE
  REVIEW = R0.events.find((e) => e.title === REVIEW.title) || REVIEW

  // ---------- Notes before a meeting, on its calendar entry ----------
  await part('notes before', async () => {
    const e0 = await api('/meetings/early', { event: ONE })
    ok(e0.notes === '' && !e0.template && e0.suggested?.id === 'one-on-one' && !e0.meeting, 'an event with no notes yet: the template its name fits is suggested, nothing picked', e0)
    await api('/meetings/early', { event: ONE, text: 'pricing - 2 yr?', base: '' }, 'PUT')
    // Another device added a line meanwhile: what this page sends goes first, that line kept after it.
    const e1 = await api('/meetings/early', { event: ONE, text: 'pricing - 2 yr?\nsecurity review', base: 'pricing - 2 yr?' }, 'PUT')
    const e2 = await api('/meetings/early', { event: { ...ONE, attendees: [] }, text: 'pricing - 2 yr?\nlunch plans', base: 'pricing - 2 yr?' }, 'PUT')
    ok(e1.notes === 'pricing - 2 yr?\nsecurity review' && e2.notes === 'pricing - 2 yr?\nlunch plans\nsecurity review', 'kept by the event as you write, a line added elsewhere meanwhile kept too', [e1.notes, e2.notes])
    const r = await api(`/calendar/range?from=${ymd(NOW)}&to=${ymd(NOW + DAY)}`)
    const mark = (t) => r.events.find((e) => e.title === t)
    ok(mark(ONE.title)?.notes === true && !mark(REVIEW.title)?.notes, 'the calendar marks the event with notes written before it', r.events.map((e) => [e.title, e.notes || false]))
  })

  // ---------- The meeting starts: its notes are the ones written before it ----------
  await part('carried and filled in', async () => {
    const m = await api('/meetings', { title: ONE.title, event: ONE, call: false })
    ONE_ID = m.id
    ok(m.notes === 'pricing - 2 yr?\nlunch plans\nsecurity review' && m.template?.id === 'one-on-one', 'it opens with the notes written before it, in their own shape, and the template its name picks', { notes: m.notes, template: m.template })
    ok((await api('/meetings/early', { event: ONE })).meeting === m.id, 'and the event says which meeting they went into')
    ok(JSON.stringify(m.event.emails) === '["dana.whit@example.org"]', "the invite's addresses are kept for the follow-up, without yours", m.event.emails)
    said(m.id, [['them', 2, 'Dana wants a two year term on pricing at this rate.'], ['you', 20, 'The security review needs the SOC 2 report by the 15th.'], ['them', 40, 'I will send the revised quote by Friday.']])
    const rec = await err(`/meetings/${m.id}/fill`, {})
    ok(rec && /once the meeting ends/.test(rec.message), 'while it records, filling them in is refused, saying when', rec?.message)
    await api(`/meetings/${m.id}/stop`, {})
    const x = await settled(m.id)
    const l = x?.filled?.lines || []
    const line = (s) => l.find((y) => y.text === s)
    ok(l.filter((y) => !y.blank).map((y) => y.text).join('|') === 'pricing - 2 yr?|lunch plans|security review', 'once its notes are written, yours are filled in, each line as you typed it', l.map((y) => y.text))
    ok(line('pricing - 2 yr?')?.add?.[0]?.text === 'From the meeting: Dana wants a two year term on pricing at this rate.' && line('pricing - 2 yr?').add[0].t === 2 && line('security review')?.add?.[0]?.t === 20, 'with what the meeting said about each under it, and when it was said', l)
    ok(line('lunch plans')?.add?.length === 0, 'a line the meeting said nothing about gets nothing added', line('lunch plans'))
    ok(model.asked(/own notes from the meeting "Weekly 1:1 with Dana"/).some((q) => /^1\. pricing - 2 yr\?$/m.test(q) && /^3\. security review$/m.test(q) && /\[0:02\] [^:\n]+: Dana wants/.test(q) && /This is a 1:1/.test(model.asked(/Write meeting notes/).at(-1) || '')), 'the model was given your lines, numbered, and the transcript; the summary looked for what the 1:1 template says')
    const saved = await until(async () => { const s = (await api(`/meetings/${m.id}`)).saved; const text = s && fs.existsSync(s) ? fs.readFileSync(s, 'utf8') : ''; return /filled in by AI Assist/.test(text) ? text : null }, 15000)
    ok(!!saved && /pricing - 2 yr\?\n {2}- From the meeting: Dana wants a two year term on pricing at this rate\. \(0:02\)/.test(saved), 'the saved Markdown has them too: your line, and what was filled in under it, set apart, with its time', saved?.slice(0, 600))
  })

  // ---------- Changed, filled in again, History ----------
  await part('history', async () => {
    const id = ONE_ID
    const before = (await api(`/meetings/${id}`)).notes
    await api(`/meetings/${id}/notes`, { text: `${before}\nfollow up on pricing`, base: before }, 'PUT')
    const x1 = await api(`/meetings/${id}`)
    ok(x1.filled.stale === true, 'your notes changed since they were filled in: it says so', x1.filled)
    await api(`/meetings/${id}/fill`, {})
    const x2 = await api(`/meetings/${id}`)
    ok(!x2.filled.stale && x2.filled.lines.some((y) => y.text === 'follow up on pricing' && y.add.length === 1), 'filled in again: the new line too', x2.filled.lines.map((y) => [y.text, y.add.length]))
    await api(`/meetings/${id}/summary`, {})
    await settled(id, (x) => x.summary && !x.summarizing)
    const vs = (await api(`/meetings/${id}/versions`)).versions
    const of = (w) => vs.filter((v) => v.what === w)
    ok(of('notes').length >= 1 && of('filled').length === 1 && of('summary').length === 1, 'History has your notes before you changed them, the filled-in notes before they were filled in again, and the summary before it was written again', vs.map((v) => [v.what, v.why]))
    const old = of('notes').find((v) => v.why === 'changed')
    const whole = await api(`/meetings/${id}/versions/${old.id}`)
    ok(whole.text === before, 'one opened says what it said', whole.text)
    await api(`/meetings/${id}/versions/${old.id}/restore`, {})
    const x3 = await api(`/meetings/${id}`)
    ok(x3.notes === before && (await api(`/meetings/${id}/versions`)).versions.some((v) => v.what === 'notes' && v.why === 'before putting back an older one'), 'put back: your notes as they were, and what was there kept first', x3.notes)
    const f = (await api(`/meetings/${id}/versions`)).versions.find((v) => v.what === 'filled')
    ok(/pricing - 2 yr\?\n {2}- From the meeting/.test((await api(`/meetings/${id}/versions/${f.id}`)).text), 'filled-in notes kept in History read as they did')
  })

  // ---------- Templates on meetings ----------
  await part('templates on meetings', async () => {
    const s = await api('/meetings', { title: 'Daily standup', call: false })
    ok(s.template?.id === 'standup' && s.notes === '## Done\n\n## Next\n\n## Blocked\n', 'a meeting called "Daily standup": its template picked by itself, its outline your notes', { t: s.template, notes: s.notes })
    await api(`/meetings/${s.id}/notes`, { text: 'shipped the importer\n', base: s.notes }, 'PUT')
    const r = await api(`/meetings/${s.id}/template`, { id: 'interview' })
    const n = (await api(`/meetings/${s.id}`)).notes
    ok(r.template?.name === 'Interview' && n.startsWith('shipped the importer') && /## About them/.test(n) && /## Follow up/.test(n), 'picked for a meeting with notes: its headings added after them', n)
    await api(`/meetings/${s.id}/stop`, {})
    await settled(s.id, (x) => x.summary && !x.summarizing)
    const none = await api('/meetings', { title: 'Quick sync', call: false })
    ok(!none.template && none.notes === '', 'a meeting whose name no template has: no template, no notes')
    said(none.id, [['you', 1, 'Nothing much to say today.']])
    await api(`/meetings/${none.id}/stop`, {})
    await settled(none.id, (x) => x.summary && !x.summarizing)
    const nothing = await err(`/meetings/${none.id}/fill`, {})
    ok(nothing && /nothing in your notes to fill in/.test(nothing.message), 'with no notes, filling them in is refused, saying how to start', nothing?.message)
    // As the summary's Template: yours, for what the summary looks for.
    await api(`/meetings/${none.id}/summary`, { kind: 't:design-review' })
    await settled(none.id, (x) => x.summary && !x.summarizing && x.template?.id === 'design-review')
    ok(/This is a design review/.test(model.asked(/Write meeting notes/).at(-1) || '') && (await api(`/meetings/${none.id}`)).template?.name === 'Design review', "your template as the summary's Template: the meeting's, and what the summary looks for")
  })

  // ---------- The follow-up email ----------
  await part('follow-up', async () => {
    fs.mkdirSync(path.join(kit.data, 'mail'), { recursive: true })
    fs.writeFileSync(path.join(kit.data, 'mail', 'voice.json'), JSON.stringify({ profile: '- Greets with "Hey" and the first name\n- Short and direct', examples: [{ text: 'Hey Dana, sounds good. Cheers' }], learntAt: new Date().toISOString() }))
    const f = await api(`/meetings/${ONE_ID}/followup`, {})
    ok(/^Hey all,/.test(f.draft) && f.subject === 'Follow-up: Weekly 1:1 with Dana' && /You: send the updated budget to finance/.test(f.draft), 'drafted in your voice (How You Write), with what was agreed', f.draft)
    ok(f.to.map((x) => x.address).join() === 'dana.whit@example.org' && f.sent.profile === true && f.sent.notes === true && f.sent.examples === 1, 'to the others invited, not you; saying what went to the model', { to: f.to, sent: f.sent })
    const asked = model.asked(/follow-up email to the others/).at(-1) || ''
    ok(/How Sam Tester writes/.test(asked) && /Hey Dana, sounds good/.test(asked) && /"Weekly 1:1 with Dana"/.test(asked), 'the model was given your profile, an email of yours and the meeting', asked.slice(0, 300))
    const s = await api(`/meetings/${ONE_ID}/followup`, { tweak: 'shorter', text: f.draft })
    ok(s.draft === 'Hey all,\n\nThanks for today. Next steps as agreed.\n\nCheers', 'Shorter: the draft so far, shorter', s.draft)
    await api(`/meetings/${ONE_ID}/followup`, { text: 'Hey Dana, thanks for today.' }, 'PUT')
    const kept = await api(`/meetings/${ONE_ID}/followup`)
    ok(kept.draft === 'Hey Dana, thanks for today.' && !!kept.editedAt && (await api(`/meetings/${ONE_ID}`)).followUp?.draft === 'Hey Dana, thanks for today.', 'your changes are kept with the meeting, for your other devices too')
  })

  // ---------- The page ----------
  await part('the page', async () => {
    await api(`/meetings/${ONE_ID}/fill`, {})
    const { p, errors } = await open({ before: (c) => c.route('**/api/calls/event', (r) => r.fulfill({ json: { event: REVIEW } })) })
    await p.waitForSelector('.rail', { timeout: 15000 })
    await openMeeting(p, ONE_ID)
    await p.locator('.mt-view .seg button[data-view="mine"]').click()
    const fl = p.locator('.mn-filled')
    ok(!!(await until(() => fl.isVisible(), 10000)), 'My notes, once filled in, shows them filled in')
    const mineTexts = (await fl.locator('.mn-mine').allInnerTexts()).map((x) => x.trim())
    ok(mineTexts.join('|') === 'pricing - 2 yr?|lunch plans|security review', 'each of your lines, as you typed it', mineTexts)
    const first = fl.locator('.mn-line').first()
    ok(/Dana wants a two year term/.test(await first.locator('.mn-fill').innerText()) && (await first.locator('.mn-t').innerText()) === '0:02', 'with what the meeting said under it, and when', await first.innerText())
    const styles = await p.evaluate(() => { const a = getComputedStyle(document.querySelector('.mn-mine')), f = document.querySelector('.mn-fill'); const c = f ? getComputedStyle(f) : null; return { mine: a.fontWeight, fill: c?.borderLeftStyle, fillColor: c?.color, mineColor: a.color } })
    ok(Number(styles.mine) >= 600 && styles.fill === 'solid' && styles.fillColor !== styles.mineColor, "yours and AI Assist's set apart: yours bold, AI Assist's beside a line, in another colour", styles)
    ok(/What you typed/.test(await p.locator('.mn-legend').innerText()) && /Filled in from the transcript by AI Assist/.test(await p.locator('.mn-legend').innerText()) && (await p.locator('.mn-legend .mn-wand').count()) === 1, "the key says which is which, AI Assist's with its wand")
    await shot(p, `${tag}notes-filled`)
    await p.locator('.mt-mynotes button.mn-edit').click()
    ok(!!(await until(async () => (await p.locator('.mt-mynotes .mt-mine').inputValue().catch(() => '')) === 'pricing - 2 yr?\nlunch plans\nsecurity review', 4000)), 'Edit: your notes as you typed them')
    await p.locator('.mt-mynotes button.mn-edit').click()
    ok(await fl.isVisible(), 'and back to them filled in')
    // History, and one put back.
    await p.locator('.mt-mynotes .mn-history-btn').click()
    const dlg = p.locator('.mt-dialog', { hasText: 'History' })
    ok(!!(await until(async () => (await dlg.locator('.mn-history-row').count()) >= 3, 6000)) && /Your notes/.test(await dlg.innerText()) && /Summary/.test(await dlg.innerText()) && /Your notes, filled in/.test(await dlg.innerText()), 'History: your notes, the summary and the filled-in notes as they were', await dlg.innerText().catch(() => ''))
    await dlg.locator('.mn-history-group', { hasText: 'Summary' }).locator('.mn-history-row').first().click()
    ok(!!(await until(() => dlg.locator('.mn-version-text').isVisible(), 4000)) && /## Summary/.test(await dlg.locator('.mn-version-text').innerText()), 'one opened: what it said, with Put this back')
    await dlg.locator('button', { hasText: 'Put this back' }).click()
    ok(!!(await until(async () => /The summary is back as it was/.test(await p.locator('.mt-msg').innerText().catch(() => '')), 6000)), 'put back, and said so')
    // The template picker on the meeting, and your templates.
    await p.locator('.mt-view .seg button[data-view="mine"]').click()
    await p.locator('.mt-mynotes .mn-tpl select').selectOption(':edit')
    const tdlg = p.locator('.mt-dialog', { hasText: 'Your Templates' })
    ok(!!(await until(async () => (await tdlg.locator('.mn-tpl-list [role="tab"]').allInnerTexts()).join() === 'One-on-one,Standup,Interview,Sales call,Design review', 6000)), 'Edit templates…: yours, each to change', await tdlg.innerText().catch(() => 'no dialog'))
    await tdlg.locator('button', { hasText: 'New template' }).click()
    await tdlg.locator('input[aria-label="Name"]').fill('Customer call')
    await tdlg.locator('input[aria-label="Picked by itself for meetings called"]').fill('acme, renewal')
    await tdlg.locator('button', { hasText: /^Save$/ }).click()
    ok(!!(await until(async () => (await api('/meetings/templates')).templates.some((x) => x.name === 'Customer call' && x.match === 'acme, renewal'), 5000)), 'a new one saved')
    await tdlg.locator('button', { hasText: 'Close' }).last().click()
    // The follow-up, from AI Assist.
    await p.locator('.mt-view .pane-head button[aria-label="AI Assist"]').click()
    const items = await p.locator('.ai-menu .ai-item-label').allInnerTexts()
    ok(items.includes('Fill in my notes again') && items.includes('Draft the follow-up email'), "a finished meeting's AI Assist: fill in my notes again, and draft the follow-up", items)
    await p.locator('.ai-menu button', { hasText: 'Draft the follow-up email' }).click()
    const fu = p.locator('.mn-follow')
    ok(!!(await until(() => fu.isVisible(), 6000)) && (await fu.locator('textarea').inputValue()) === 'Hey Dana, thanks for today.', 'the follow-up opens as it was kept, with your changes')
    const href = await fu.locator('a', { hasText: 'Open in your mail app' }).getAttribute('href')
    ok(/^mailto:dana\.whit@example\.org\?subject=Follow-up%3A%20Weekly%201%3A1%20with%20Dana&body=Hey%20Dana/.test(href || ''), 'Open in your mail app: a new message there, to send yourself', href)
    ok(/Nothing is sent from Bridge AI/.test(await fu.innerText()) && /Written in your voice, from How You Write/.test(await fu.innerText()), 'it says nothing is sent, and that it is in your voice')
    await fu.locator('button', { hasText: 'Draft again' }).click()
    ok(!!(await until(async () => /^Hey all,/.test(await fu.locator('textarea').inputValue().catch(() => '')), 8000)), 'Draft again: a new draft')
    await shot(p, `${tag}notes-followup`)
    // The next meeting on Meetings: its notes before it starts.
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:meetings' } })))
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-meetings-tab', { detail: { tab: 'list' } })))
    const next = p.locator('.mt-next')
    ok(!!(await until(() => next.isVisible(), 10000)), 'Meetings: the next meeting, with Notes')
    await next.locator('button', { hasText: /^\s*Notes\s*$/ }).click()
    const box = p.locator('.mt-next-notes textarea')
    await box.fill('roadmap: Q1 scope')
    ok(!!(await until(async () => (await api('/meetings/early', { event: REVIEW })).notes === 'roadmap: Q1 scope', 6000)), 'written there before it starts, and kept by the event')
    ok(errors.length === 0, 'no page errors', errors)
    await p.context().close()
  })

  // ---------- Today › Calendar: an event's Your Notes ----------
  await part('calendar', async () => {
    const { p, errors } = await open({ store: { 'cc-today-tab': 'calendar', 'cc-cal-mode': 'day', 'cc-layout': { railW: 232, railOpen: true, dockW: 380, dockMin: false, boardH: 280, boardMin: false, sideW: 560, max: 'dock', todayOpen: true } } })
    // The calendar is a Mac's (macOS Calendar): elsewhere the app leaves it out, so Today has no
    // Calendar, and there's no event to write notes before (Meetings' next one has them on a Mac).
    if (!IS_MAC) {
      await p.waitForSelector('.today-tabs [role="tab"]', { timeout: 20000 }).catch(() => {})
      const conf = await api('/config')
      const tabs = await p.locator('.today-tabs [role="tab"]').allInnerTexts()
      ok(conf.calendar === false && tabs.length > 0 && !tabs.some((x) => /Calendar/.test(x)) && !(await p.locator('.calv').count()), 'off a Mac: no calendar, so Today has no Calendar and no event to open', { calendar: conf.calendar, tabs })
      skip("Today › Calendar: an event's Your Notes", "the calendar is a Mac's (macOS Calendar); elsewhere the app leaves it out")
      ok(errors.length === 0, 'no page errors', errors)
      await p.context().close()
      return
    }
    await p.waitForSelector('.calv', { timeout: 20000 }).catch(() => {})
    await p.evaluate((d) => window.dispatchEvent(new CustomEvent('bridge-open-event', { detail: d })), { date: ymd(REVIEW.start), id: `${REVIEW.title}|${REVIEW.start}` })
    const panel = p.locator('.cal-detail')
    ok(!!(await until(async () => (await panel.locator('h4').innerText().catch(() => '')) === REVIEW.title, 10000)), "an event's panel opens")
    const notes = panel.locator('.mn-early textarea')
    ok(!!(await until(async () => (await notes.inputValue().catch(() => null)) === 'roadmap: Q1 scope', 8000)) && /Kept with this event/.test(await panel.locator('.mn-early').innerText()), 'with Your Notes: the same notes, kept until it records', await panel.innerText().catch(() => ''))
    await notes.fill('roadmap: Q1 scope\nwho owns billing?')
    ok(!!(await until(async () => (await api('/meetings/early', { event: REVIEW })).notes === 'roadmap: Q1 scope\nwho owns billing?', 6000)), 'changed there, kept')
    await panel.locator('.mn-tpl select').selectOption('sales-call')
    ok(!!(await until(async () => { const e = await api('/meetings/early', { event: REVIEW }); return e.template?.id === 'sales-call' && /## Their goals/.test(e.notes) && e.notes.startsWith('roadmap: Q1 scope') }, 6000)), "a template picked for it: its headings after what's written")
    await p.evaluate((d) => window.dispatchEvent(new CustomEvent('bridge-open-event', { detail: d })), { date: ymd(ONE.start), id: `${ONE.title}|${ONE.start}` })
    ok(!!(await until(async () => (await panel.locator('h4').innerText().catch(() => '')) === ONE.title, 10000)) && !!(await until(async () => (await panel.locator('.cal-sec h5', { hasText: 'Your Notes' }).count()) === 1 && !(await panel.locator('.mn-early').count()), 8000)), 'the recorded one shows its notes, not a box to write in', await panel.innerText().catch(() => ''))
    ok(errors.length === 0, 'no page errors', errors)
    await p.context().close()
  })

  // ---------- On a phone ----------
  await part('phone', async () => {
    const { p, errors } = await open({ phone: true, mode: 'dark', theme: 'midnight' })
    await p.waitForSelector('.tabbar button', { timeout: 15000 })
    await openMeeting(p, ONE_ID)
    await p.locator('.mt-view .seg button[data-view="mine"]').click()
    ok(!!(await until(() => p.locator('.mn-filled').isVisible(), 10000)), 'on a phone: your notes filled in')
    const f1 = await phoneFaults(p, '.mt-view')
    ok(!Object.keys(f1).length, 'nothing too small to tap, past the edge or zooming', f1)
    await shot(p, `${tag}notes-phone`)
    await p.locator('.mt-view .seg button[data-view="summary"]').click()
    await p.locator('.mt-view .pane-head button[aria-label="AI Assist"]').click()
    await p.locator('.ai-menu button', { hasText: 'Draft the follow-up email' }).click()
    ok(!!(await until(() => p.locator('.mn-follow textarea').isVisible(), 8000)), 'the follow-up there too')
    const f2 = await phoneFaults(p, '.mn-follow')
    ok(!Object.keys(f2).length, 'and it fits a phone', f2)
    await shot(p, `${tag}notes-phone-followup`)
    ok(errors.length === 0, 'no page errors', errors)
    await p.context().close()
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  for (const pg of pages) await pg.ctx.close().catch(() => {})
  await b.close().catch(() => {})
  kit.stop()
  model.stop()
}
process.exit(done().fail ? 1 : 0)
