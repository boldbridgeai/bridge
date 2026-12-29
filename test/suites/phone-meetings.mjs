// Meetings on a phone, in the browser named by BRIDGE_TEST_BROWSER: their own tab, recording from
// it (Chromium's fake mic; WebKit has none, so it checks the tab and the list), the screen kept on
// while it records, and the recording carrying on after the phone was locked (the page hidden and its
// sound stopped for a while) and after the mic was let go, saying how long wasn't recorded. Then its
// transcript, from the stand-in speech service.
//
// Then every meeting screen fits a phone, 375 px wide in a light theme and 430 px in a dark one: the
// list; a meeting recording from the phone (the recording bar, My notes, the transcript with a
// section, AI Assist's menu in the header, its Suggest what to ask and the suggestions); a finished one (the summary and its choices, the action
// items with Start an agent open, Written from, the transcript with a line tapped, the ⋯ menu); and a
// room's speakers named from a list. On each: nothing wider than the phone or past its edge, nothing
// scrolling sideways or cut off, every button, link, tick and field a whole 40 px target that
// nothing covers, and fields at 16 px (iOS zooms into a smaller one). The header is the name and the
// views; a finished meeting opens on its summary, when, who, where it's saved and the summary's
// controls under one row over it, a tap away, and is one page
// that scrolls, with Ask under it; a meeting fills the tab. WebKit records too here, from a tone
// standing in for its mic. Then a meeting with a video of the screen (and Suggestions too), at 390
// and 320 px: its header the two rows a meeting without one has, nothing in it overlapping, cut off
// or past the screen's edge, the name on one line cut short with "…", every target 44 px, the views
// by their icons once their names don't fit; and one the computer records with its screen. A
// meeting's tags, at 375, 390, 320 and 430 px: a row of their own under who was there, compact chips
// the same room apart, each × right beside its name and a whole 44 px target; when, who and where
// it's saved wrapping inside the screen, each icon by its first line; the summary's Regenerate,
// language, model and template each a whole row of one box, with History and Copy, named, under it.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startModel, checks, until, sleep, browser, page, shot, phoneFaults, noServiceWorker, changeAnswer, TEST } from '../lib/harness.mjs'

const { ok, skip, done } = checks('phone-meetings')
// (A meeting is deleted from the app's own window: server/index.js deletePerson.)
const kit = await startKit('phone-meetings', { window: true })
const model = await startModel('phone-meetings')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
// What a phone does to a page, made to happen on cue: hidden (locked, or another app in front), and
// its sound stopped meanwhile. Also counts the screen being kept on and the mic being asked for.
const phoneHooks = () => {
  window.__hidden = false
  Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => window.__hidden })
  Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => (window.__hidden ? 'hidden' : 'visible') })
  window.__acs = []
  const A = window.AudioContext
  if (A) window.AudioContext = class extends A { constructor(...a) { super(...a); window.__acs.push(this) } }
  window.__streams = []
  const md = navigator.mediaDevices
  if (md?.getUserMedia) { const gum = md.getUserMedia.bind(md); md.getUserMedia = async (c) => { const s = await gum(c); window.__streams.push(s); return s } }
  window.__locks = 0
  if (navigator.wakeLock) navigator.wakeLock.request = async () => { window.__locks++; const l = new EventTarget(); l.release = async () => {}; return l }
}
try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await kit.api('/settings', { meetings: { engine: 'openai', model: 'openai:gpt-5', autoSummary: false } }, 'PATCH')

  for (const look of [{ mode: 'light', theme: 'sky' }, { mode: 'dark', theme: 'midnight' }]) {
    const t = look.theme
    const { ctx, p, errors } = await page(b, kit.url, { ...look, phone: true, before: (c) => c.addInitScript(phoneHooks) })
    await p.waitForSelector('.tabbar button', { timeout: 15000 })
    const tabs = (await p.locator('.tabbar [role="tab"] .tab-label').allInnerTexts()).map((x) => x.trim())
    ok(tabs.join('|') === 'Today|Chief|Agents|Meetings|More', `${t}: Meetings is a tab of its own (Today first, with Home turned off)`, tabs)
    await p.locator('.tabbar button', { hasText: 'Agents' }).click()
    ok((await p.locator('.m-acts button', { hasText: 'Meetings' }).count()) === 0, `${t}: and no longer a button inside Agents`)
    await p.locator('.tabbar button', { hasText: 'Meetings' }).click()
    const startBtn = p.locator('.m-meetings button', { hasText: 'Start recording' })
    ok(!!(await until(() => startBtn.isVisible(), 10000)), `${t}: the Meetings tab opens on the meetings, with Start recording`)
    ok((await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, `${t}: nothing wider than the phone`)
    await shot(p, `${tag}phone-meetings-${t}`)
    if (which === 'webkit' || look.mode === 'dark') {
      if (which === 'webkit') skip(`${t}: recording on the phone`, "WebKit in the tests has no fake microphone")
      ok(errors.length === 0, `${t}: no page errors`, errors)
      await ctx.close()
      continue
    }

    // Recording, from the tab.
    await startBtn.click()
    ok(!!(await until(() => p.locator('.m-meetings .mt-recbar').isVisible(), 15000)), 'Start recording: the meeting opens in the same tab, recording')
    const id = (await kit.api('/meetings')).meetings.find((x) => x.status === 'recording')?.id
    ok(!!id, 'the server has it recording')
    ok(await p.evaluate(() => window.__locks) >= 1, 'the screen is kept on while it records')
    ok(await p.locator('.tabbar .badge.rec').isVisible(), 'the Meetings tab shows a recording dot')
    ok(/Keep Bridge AI in front while it records/.test(await p.locator('.mt-recbar').innerText()), 'and it says to keep the app in front')
    const seconds = async () => (await kit.api(`/meetings/${id}`)).seconds || 0
    ok(!!(await until(async () => (await seconds()) >= 5, 15000)), 'its sound reaches the computer', await seconds())

    // Locked for a while: hidden, the sound stopped. Then back.
    await p.evaluate(async () => { window.__hidden = true; document.dispatchEvent(new Event('visibilitychange')); await Promise.all(window.__acs.map((c) => c.suspend())) })
    await sleep(6000)
    await p.evaluate(() => { window.__hidden = false; document.dispatchEvent(new Event('visibilitychange')) })
    const missed = await until(async () => { const x = await p.locator('.mt-missed').innerText().catch(() => ''); return x || null }, 10000)
    ok(/^Not recorded: \d+ seconds, while the phone was locked or another app was in front/.test(missed || ''), 'back from the lock: it carries on, and says what wasn\'t recorded', missed)
    ok(await p.evaluate(() => window.__acs.every((c) => c.state === 'running' || c.state === 'closed')), 'its sound runs again')
    ok(await p.evaluate(() => window.__locks) >= 2, 'and the screen is kept on again')
    const before = await seconds()
    ok(!!(await until(async () => (await seconds()) >= before + 5, 15000)), 'and its sound reaches the computer again', { before, now: await seconds() })

    // The mic let go (another app took it): asked for again, and the recording goes on.
    await p.evaluate(() => { const t = window.__streams.at(-1).getAudioTracks()[0]; t.stop(); t.dispatchEvent(new Event('ended')) })
    ok(!!(await until(() => p.evaluate(() => window.__streams.length >= 2), 10000)), 'a mic that was let go is asked for again')
    const before2 = await seconds()
    ok(!!(await until(async () => (await seconds()) >= before2 + 5, 15000)), 'and the recording goes on with it', { before2, now: await seconds() })

    // Stop: the transcript, from the stand-in speech service.
    await p.locator('.mt-recbar button', { hasText: 'Stop' }).click()
    const m = await until(async () => { const x = await kit.api(`/meetings/${id}`); return x.status === 'done' && x }, 60000, 1000)
    ok(!!m, 'stopped, it\'s transcribed', (await kit.api(`/meetings/${id}`)).status)
    await p.locator('.m-meetings [role="tab"][data-view="transcript"]').click()
    ok(!!(await until(async () => /Service transcript/.test(await p.locator('.m-meetings .mt-transcript').innerText()), 15000)), 'and its transcript shows in the tab')
    ok(!(await p.locator('.tabbar .badge.rec').count()), 'the recording dot goes')
    await shot(p, `${tag}phone-meeting-done`)
    // Back: the meetings, still in the Meetings tab.
    await p.locator('.m-meetings .mt-back, .m-meetings button[aria-label="Back"], .m-meetings button:has-text("Meetings")').first().click().catch(() => {})
    await p.locator('.tabbar button', { hasText: 'Meetings' }).click()
    ok(!!(await until(() => p.locator('.m-meetings button', { hasText: 'Start recording' }).isVisible(), 8000)), 'the tab goes back to the meetings')
    ok(errors.length === 0, `${t}: no page errors`, errors)
    await ctx.close()
  }

  // ---------- every meeting screen fits a phone ----------
  const RATE = 16000
  let seq = 0
  const said = (id, rows) => fs.appendFileSync(path.join(kit.data, 'meetings', id, 'transcript.jsonl'), rows.map(([src, t0, text]) => JSON.stringify({ src, t0, t1: t0 + 3, text, engine: 'test' })).join('\n') + '\n')
  const ended = async (id) => until(async () => (await kit.api(`/meetings/${id}`)).status === 'done', 20000)
  for (const [title, folder] of [['Quarterly planning with the platform and design teams', 'Planning'], ['Vendor call', 'Vendors and partners'], ['Old retro', null]]) {
    const m = await kit.api('/meetings', { title, call: false, event: { title, attendees: ['Priya Shah', 'Dan Ruiz', 'Tester', 'Mia Chen'] } })
    await kit.api(`/meetings/${m.id}/stop`, {})
    await kit.api(`/meetings/${m.id}`, folder ? { folder } : { archived: true }, 'PATCH')
  }
  // A finished call (its summary as the notes model writes one, with three action items) and a room
  // whose two voices were told apart, for each look, so naming a voice in one leaves the next as it was.
  const finished = async (n) => {
    const m = await kit.api('/meetings', { title: `Weekly payments sync ${n}`, call: false, event: { title: 'Weekly payments sync', attendees: ['Priya Shah', 'Dan Ruiz', 'Tester'] } })
    await fetch(`${kit.url}/api/meetings/${m.id}/audio?src=you&seq=${seq++}`, { method: 'POST', body: Buffer.alloc(RATE * 2 * 3) })
    await kit.api(`/meetings/${m.id}/stop`, {})
    said(m.id, [['you', 1, 'Let us start with the webhook retries.'], ['them', 4, 'The Stripe webhook drops about one in a hundred events when the queue is busy, and nobody gets told.'], ['you', 8, 'Then retry with a backoff, and page us after three tries.'], ['them', 12, 'Priya can take the discount check before Friday.']])
    await ended(m.id)
    await kit.api(`/meetings/${m.id}/notes`, { text: 'retries: backoff\ntiers to Acme', base: '' }, 'PUT')
    await kit.api(`/meetings/${m.id}/summary`, {})
    await until(async () => (await kit.api(`/meetings/${m.id}`)).summaryFrom, 20000)
    fs.writeFileSync(path.join(kit.data, 'meetings', m.id, 'summary.md'), '## Summary\n- Webhook retries drop about one event in a hundred under load; the fix is a retry with a backoff.\n- Acme gets the new pricing tiers this week.\n\n## Decisions\n- Retry with a backoff and page after three tries.\n\n## Action items\n- [ ] You: fix the retry on the Stripe webhook in payments-api (by Friday)\n- [ ] You: send Acme the new tiers\n- [ ] Priya: check the discount for the annual plan\n\n## Notes\n- Design review done.\n')
    // Its tags, and a summary from before kept (History).
    await kit.api(`/meetings/${m.id}`, { tags: { add: ['Acme', 'Payments', 'Stripe'] } }, 'PATCH')
    fs.mkdirSync(path.join(kit.data, 'meetings', m.id, 'versions'), { recursive: true })
    fs.writeFileSync(path.join(kit.data, 'meetings', m.id, 'versions', 'v1.json'), JSON.stringify({ id: 'v1', at: new Date().toISOString(), what: 'summary', text: '## Summary\n- An earlier summary.\n' }))
    const r = await kit.api('/meetings', { title: `Design review ${n}`, call: false, event: { title: 'Design review', attendees: ['Priya Shah', 'Dan Ruiz', 'Tester'] } })
    await kit.api(`/meetings/${r.id}/stop`, {})
    said(r.id, [['you', 1, 'Let us look at the new onboarding.'], ['you', 5, 'The first screen asks too much.'], ['you', 9, 'Agreed, we can cut two fields.'], ['you', 13, 'I will mock it up by Friday.']])
    await ended(r.id)
    fs.writeFileSync(path.join(kit.data, 'meetings', r.id, 'voices.json'), JSON.stringify({ speakers: 2, line: { 'you:1': 1, 'you:5': 2, 'you:9': 1, 'you:13': 2 }, names: {}, at: new Date().toISOString(), model: 'voices' }))
    return { done: m.title, room: r.title }
  }
  // WebKit in the tests has no microphone: a tone stands in for one.
  const toneMic = () => {
    if (!window.MediaDevices) return
    MediaDevices.prototype.getUserMedia = async () => { const ac = new AudioContext(); const o = ac.createOscillator(); const d = ac.createMediaStreamDestination(); o.connect(d); o.start(); return d.stream }
  }
  // A meeting's tags and its summary's tools on a phone, where each is: the tags a row of their own
  // under who was there, each chip drawn inside its tag (::before), so the × can be a whole target
  // reaching past it; the summary's tools, their box and each part of it, and the buttons after it.
  const tidy = (p) => p.evaluate(() => {
    const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height } }
    const meta = document.querySelector('.m-meetings .mt-page > .mt-meta')
    const row = meta?.querySelector(':scope > .mt-tagrow'), people = meta?.querySelector(':scope > .mt-people')
    const chips = [...(row?.querySelectorAll('.mt-tag') || [])].map((t) => {
      const c = box(t), d = getComputedStyle(t, '::before'), x = t.querySelector('.mt-tag-x')
      return { n: t.innerText.trim(), label: box(t.querySelector('.mt-tag-name > span')), name: box(t.querySelector('.mt-tag-name')), x: box(x), glyph: box(x.querySelector('svg')), chip: { l: c.l + parseFloat(d.left), r: c.r - parseFloat(d.right), t: c.t + parseFloat(d.top), b: c.b - parseFloat(d.bottom) } }
    })
    // When, who, where it's saved: each icon beside the first line of its words, however many lines.
    const lines = meta ? [...meta.querySelectorAll(':scope > button, :scope > .path-chip')].filter((e) => e.querySelector(':scope > svg') && e.querySelector(':scope > span')).map((e) => { const i = box(e.querySelector(':scope > svg')), w = box(e.querySelector(':scope > span')); return { n: e.innerText.trim().slice(0, 30), lines: Math.round(w.h / parseFloat(getComputedStyle(e).lineHeight)), icon: Math.round(i.t - w.t), r: Math.round(box(e).r) } }) : []
    const tools = document.querySelector('.m-meetings .mt-notes .mt-tools')
    const parts = tools ? [...tools.children].map((e) => ({ n: e.innerText.trim().split('\n')[0], ...box(e) })) : []
    const acts = [...document.querySelectorAll('.m-meetings .mt-notes .mt-toolbar > .ghost-btn')].map((e) => ({ n: e.innerText.trim(), ...box(e) }))
    const page = document.querySelector('.m-meetings .mt-page'), pad = parseFloat(getComputedStyle(page).paddingRight)
    return { W: innerWidth, wider: document.documentElement.scrollWidth - innerWidth, edge: box(page).r - pad, row: row && box(row), people: people && box(people), chips, lines, tools: tools && box(tools), parts, acts }
  })
  // Compact chips the same room apart, each × right beside its name and a whole 44 px target, inside
  // the screen; the summary's tools one box as wide as the page, each part a whole row of it, 44 px
  // or more, with History and Copy (where there are) named, on a row of their own under it.
  const tidyOk = (at, x, { tags, acts = null }) => {
    const c = x.chips
    const gaps = c.slice(1).map((e, i) => (Math.abs(e.chip.t - c[i].chip.t) < 2 ? Math.round(e.chip.l - c[i].chip.r) : null)).filter((g) => g != null)
    ok(c.length === tags && !!x.row && x.row.t >= x.people.b - 1 && c.every((e) => e.x.r <= x.edge + 0.5) && x.wider <= 1, `${at}: its ${tags} tags a row of their own under who was there, nothing past the screen's edge`, { row: x.row, people: x.people, chips: c, wider: x.wider })
    ok(gaps.length > 0 && gaps.every((g) => g >= 6 && g <= 16 && Math.abs(g - gaps[0]) <= 1), `${at}: the tags compact chips, the same room apart`, gaps)
    const far = c.filter((e) => e.glyph.l - e.label.r > 12 || e.glyph.r > e.chip.r - 4).map((e) => `${e.n}: ${Math.round(e.glyph.l - e.label.r)} px from its name`)
    ok(!far.length, `${at}: each tag's × right beside its name, inside its chip`, far)
    const small = c.filter((e) => e.x.w < 44 || e.x.h < 44 || e.name.h < 44).map((e) => `${e.n}: × ${Math.round(e.x.w)}x${Math.round(e.x.h)}, name ${Math.round(e.name.h)} high`)
    ok(!small.length, `${at}: each tag and its × a whole 44 px target`, small)
    const wrapped = x.lines.filter((e) => e.icon < 0 || e.icon > 6 || e.r > x.edge + 0.5)
    ok(x.lines.length >= 2 && !wrapped.length, `${at}: when, who and where it's saved wrap inside the screen, each icon by its first line`, x.lines)
    const p = x.parts
    ok(!!x.tools && x.tools.w >= x.edge - x.tools.l - 1 && p.length === 4 && p.every((e, i) => e.w >= x.tools.w - 10 && e.h >= 44 && (!i || e.t >= p[i - 1].b - 1)), `${at}: the summary's Regenerate, language, model and template each a whole row of one box, 44 px or more`, { tools: x.tools, parts: p })
    if (acts) ok(JSON.stringify(x.acts.map((e) => e.n)) === JSON.stringify(acts) && x.acts.every((e) => e.t >= x.tools.b - 1 && e.h >= 44 && Math.abs(e.t - x.acts[0].t) < 1 && e.l >= x.tools.l - 1), `${at}: ${acts.join(' and ')}, named, on a row of their own under it, 44 px each`, { acts: x.acts, tools: x.tools })
  }
  // What's wrong on the phone's screen, within its tab (or the dialog or menu over it).
  const faults = (p) => phoneFaults(p, '.mt-dialog-back, .modal-back, .ctx-menu, .menu', '.m-body')
  const box = (p, sel) => p.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: r.height, w: r.width } }).catch(() => null)
  // The phone's top bar while it records: the computer's name (a long one) keeps its room at 390 and
  // 320 px, with an agent waiting on you too; Focus and Sounds are in More's sheet, a tap away.
  const LONG = 'Priya Venkataraman-Oyelaran\'s Studio Display Workstation'
  let waits = false // an agent waiting on you here, and one on another computer
  const topBar = async (p, at, w) => {
    const h = p.viewportSize().height
    for (const width of [390, 320]) {
      await p.setViewportSize({ width, height: 844 })
      await sleep(300)
      const g = await p.evaluate(() => {
        const r = (s) => { const e = document.querySelector(`.topbar ${s}`); const b = e?.getBoundingClientRect(); return b?.width ? { l: b.left, r: b.right, w: Math.round(b.width) } : null }
        return { name: r('.mc-name'), text: document.querySelector('.topbar .mc-name')?.textContent, pill: r('.card-btn-time'), focus: r('.focus-btn'), sound: r('.sound-btn'), search: r('.search-btn'), settings: r('.settings-btn'), wide: document.documentElement.scrollWidth - window.innerWidth }
      })
      const f = await phoneFaults(p, '.topbar')
      ok(g.text === LONG && g.name?.w >= (width === 390 ? 110 : 60) && g.pill && !g.focus && !g.sound && g.search && g.settings?.r <= width && g.wide <= 0 && !Object.keys(f).filter((k) => k !== 'cut').length, `${at}: recording, at ${width} px: the computer's name keeps its room in the top bar, by the recording, search and Settings`, { g, f })
      await shot(p, `${tag}phone-topbar-recording-${width}-${at.split(' ')[1]}`)
      // With one waiting on you too, here and on another computer: the number on Bridge AI's icon (one, for both) and a dot beside the name.
      waits = true
      await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await until(() => p.locator('.topbar .card-btn-n').count(), 8000)
      const n = await p.evaluate(() => { const r = (s) => { const b = document.querySelector(`.topbar ${s}`)?.getBoundingClientRect(); return b ? { l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width) } : null }; return { chip: r('.mc-chip'), name: r('.mc-name'), dot: r('.mc-chip .needs-dot'), card: r('.card-btn'), pill: r('.card-btn-time'), needs: r('.card-btn-n'), settings: r('.settings-btn') } })
      ok(n.needs && n.dot && n.name?.w >= (width === 390 ? 60 : 30) && n.name.r <= n.dot.l && n.dot.r <= n.chip.r && n.pill.r <= n.needs.l && n.needs.r <= n.card.r && n.card.r <= n.chip.l && n.settings.r <= width, `${at}: and with an agent waiting on you here and on another computer: the name still there, nothing over anything`, n)
      await shot(p, `${tag}phone-topbar-recording-waits-${width}-${at.split(' ')[1]}`)
      waits = false
      await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await until(async () => !(await p.locator('.topbar .card-btn-n').count()), 8000)
      await p.locator('.tabbar [data-tab="more"]').click()
      const rows = p.locator('.more-sheet .more-switches [role="switch"]')
      ok(!!(await until(async () => (await rows.allInnerTexts()).map((x) => x.trim()).join('|') === 'Focus|Notification sounds', 5000)), `${at}: Focus and Notification sounds are in More's sheet`, await rows.allInnerTexts())
      await sleep(300)
      const sf = await phoneFaults(p, '.more-sheet')
      ok(!Object.keys(sf).length, `${at}: and the sheet fits at ${width} px`, sf)
      await shot(p, `${tag}phone-more-recording-${width}-${at.split(' ')[1]}`)
      if (width === 320) {
        const was = await rows.nth(1).getAttribute('aria-checked')
        await rows.nth(1).click()
        ok(!!(await until(async () => (await kit.api('/config')).alertSounds === (was !== 'true'), 5000)), `${at}: Notification sounds switches there`)
        await rows.nth(1).click()
        await until(async () => (await kit.api('/config')).alertSounds === (was === 'true'), 5000)
      }
      await p.keyboard.press('Escape')
      await until(async () => !(await p.locator('.more-sheet').count()), 4000)
    }
    await p.setViewportSize({ width: w, height: h })
    await sleep(200)
  }
  for (const [w, look] of [[375, { mode: 'light', theme: 'sky' }], [430, { mode: 'dark', theme: 'midnight' }]]) {
    const at = `${w}px ${look.mode}`
    const these = await finished(w)
    const { ctx, p, errors } = await page(b, kit.url, { ...look, phone: true, before: async (c) => { await noServiceWorker(c); await changeAnswer(c, /\/api\/machines(\?|$)/, (real) => ({ ...real, here: { ...real.here, name: LONG } })); await changeAnswer(c, /\/api\/needs-you(\?|$)/, (real) => (waits ? { ...real, outside: [{ id: 'o1', app: 'Editor', text: 'Read a file', at: new Date().toISOString() }], items: [{ id: 'q1', type: 'question', online: true, machine: 'm-other', paneId: 'x1', agent: 'claude', title: 'Deploy', question: 'Which one?', at: new Date().toISOString() }] } : real)); if (which === 'webkit') await c.addInitScript(toneMic) } })
    await p.setViewportSize({ width: w, height: w === 375 ? 812 : 932 })
    const fits = async (what, file) => {
      await sleep(350)
      const f = await faults(p)
      ok(!Object.keys(f).length, `${at}, ${what}: fits the phone (nothing wider, past its edge, sideways or cut off; each target 40 px and uncovered; fields 16 px)`, f)
      if (file) await shot(p, `${tag}phone-${file}-${w}-${look.mode}`)
    }
    const tab = p.locator('.m-meetings')
    await p.waitForSelector('.tabbar button', { timeout: 15000 })
    await p.locator('.tabbar button', { hasText: 'Meetings' }).click()
    await tab.locator('.mt-row-open').first().waitFor({ timeout: 10000 })
    await fits('the meetings', 'meetings-list')

    // Recording, from the phone: the bar, My notes, the transcript (a section in it), AI Assist's suggestions.
    await tab.locator('button', { hasText: 'Start recording' }).first().click()
    ok(!!(await until(() => tab.locator('.mt-recbar').isVisible(), 15000)), `${at}: recording from the phone`)
    const rid = (await kit.api('/meetings')).meetings.find((x) => x.status === 'recording')?.id
    if (rid) {
      said(rid, [['you', 1, 'Okay, let us go through the launch checklist.'], ['you', 4, 'The landing page copy still needs a pass from legal before we ship.']])
      await until(async () => (await tab.locator('.mt-transcript .mt-line').count()) >= 2, 8000)
      await fits('recording: the bar, My notes and the transcript', 'meeting-recording')
      await topBar(p, at, w)
      const bar = await box(p, '.m-meetings .mt-recbar')
      const btns = await tab.locator('.mt-recbar .btn').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { t: e.innerText.trim(), h: Math.round(r.height), l: r.left, r: r.right } }))
      ok(btns.length >= 3 && btns.every((x) => x.h >= 40 && x.l >= bar.left && x.r <= bar.right), `${at}: the recording bar's buttons each a whole 40 px, inside it`, btns)
      const notes = await box(p, '.m-meetings .mt-mynotes.pinned .mt-mine')
      ok(notes && notes.h >= 120 && notes.w >= w - 60, `${at}: a big My notes box while it records`, notes)
      await tab.locator('.mt-recbar button', { hasText: 'New section' }).click()
      await tab.locator('.seg button[data-view="transcript"]').click()
      await until(async () => (await tab.locator('.mt-transcript .mt-sec').count()) >= 1, 8000)
      await tab.locator('.mt-transcript .mt-sec').first().scrollIntoViewIfNeeded()
      await fits('recording, with a section')
      fs.writeFileSync(path.join(kit.data, 'meetings', rid, 'assist.json'), JSON.stringify({ items: [{ id: 'a1', t: 30, kind: 'question', text: 'Who signs off on the landing page copy, and by when?', why: 'Legal was mentioned without an owner', state: 'new' }, { id: 'a2', t: 42, kind: 'check', text: 'Is the pricing page in the checklist too?', why: 'From the deck', state: 'new' }], at: new Date().toISOString(), upTo: 0, error: null }))
      await tab.locator('.pane-head button[aria-label="AI Assist"]').click()
      const menuFaults = await phoneFaults(p, '.ai-menu')
      ok(!Object.keys(menuFaults).length, `${at}: AI Assist's menu in the header fits, every choice a whole target`, menuFaults)
      await shot(p, `${tag}phone-meeting-ai-menu-${w}-${look.mode}`)
      const pick = p.locator('.ai-menu button', { hasText: 'Suggest what to ask' })
      if ((await pick.getAttribute('aria-checked')) !== 'true') await pick.click()
      else await p.keyboard.press('Escape')
      await tab.locator('.seg button[data-view="assist"]').click()
      ok(!!(await until(() => tab.locator('.mt-tip').first().isVisible(), 8000)), `${at}: AI Assist's suggestions while it records`)
      await tab.locator('.mt-assist').scrollIntoViewIfNeeded()
      await fits('Suggestions')
      await tab.locator('.mt-tip').last().scrollIntoViewIfNeeded()
      const tip = await tab.locator('.mt-tip').first().evaluate((e) => ({ text: e.querySelector('.mt-tip-text').getBoundingClientRect().width, all: e.getBoundingClientRect().width }))
      ok(tip.text >= tip.all * 0.8, `${at}: a suggestion's words get the width, its buttons over them`, tip)
      await fits('the suggestions', 'meeting-assist')
      await tab.locator('.mt-recbar button', { hasText: 'Stop' }).click()
      await ended(rid)
      await kit.app(`/meetings/${rid}`, null, 'DELETE')
    }

    // A finished meeting: one page, its header the name and the views, when and who at the top of it.
    await p.locator('.tabbar button', { hasText: 'Meetings' }).click()
    await p.locator('.tabbar button', { hasText: 'Meetings' }).click()
    await tab.locator('.mt-row-open', { hasText: these.done }).click()
    await tab.locator('.mt-items .mt-item').first().waitFor({ timeout: 10000 })
    // It opens on its summary: the first screen is the summary, its details and controls one row over
    // it, and everything under that row a tap away. (asks: Merge into one meeting?, which one of the
    // two has over its summary until it's answered.)
    const opened = await tab.evaluate((el) => { const r = (s) => el.querySelector(s)?.getBoundingClientRect(); const bar = document.querySelector('.tabbar').getBoundingClientRect().top, sum = r('.mt-summary'); const asks = (r('.mt-merge-hint')?.height || 0); return { row: r('.mt-top')?.height, asks, summary: Math.round(sum?.top - asks), room: Math.round(bar - sum?.top + asks), screen: Math.round(bar), folded: !el.querySelector('.mt-meta, .mt-tools, .sm-halves, .mt-resume') } })
    ok(opened.folded && opened.row >= 44 && opened.summary <= 240 && opened.room >= opened.screen * 0.65, `${at}: a finished meeting opens on its summary, its details and controls in one row over it`, opened)
    ok(/\d:\d\d.* · .*Details/s.test(await tab.locator('.mt-top').innerText()), `${at}: the row says when it was and how long`, await tab.locator('.mt-top').innerText())
    await fits('a finished meeting\'s summary', 'meeting-summary')
    await tab.locator('.mt-top').tap()
    ok(await tab.locator('.mt-meta').isVisible() && await tab.locator('.sm-halves').isVisible() && await tab.locator('.mt-tools').isVisible(), `${at}: one tap shows its details, Smart Summary and the summary's controls`)
    await fits('its details and the summary\'s controls', 'meeting-details')
    tidyOk(at, await tidy(p), { tags: 3, acts: ['History', 'Copy'] })
    const head = await tab.locator('.pane-head').evaluate((e) => ({ h: Math.round(e.getBoundingClientRect().height), sub: !!e.querySelector('.pane-sub'), title: e.querySelector('.mt-title').getBoundingClientRect().bottom, views: e.querySelector('.seg').getBoundingClientRect().top }))
    ok(!head.sub && head.views >= head.title && head.h <= 120, `${at}: the header is the name (with Back, its state and ⋯) and the views under it`, head)
    // Saved by itself as it ended (on unless turned off), so where it's saved is there too.
    const metaText = () => tab.locator('.mt-page > .mt-meta').innerText().catch(() => '')
    const metaOk = (x) => /Priya Shah, Dan Ruiz, Tester/.test(x) && /Meeting notes/.test(x) && /\d:\d\d/.test(x)
    const meta = (await until(async () => { const x = await metaText(); return metaOk(x) && x }, 8000)) || await metaText()
    ok(metaOk(meta), `${at}: when, who and where it's saved at the top of the page, whole`, meta)
    const flow = await tab.locator('.mt-page').evaluate((pg) => { const n = pg.querySelector('.mt-cols > .mt-notes'); const a = pg.querySelector('.mt-ask'); return { page: pg.scrollHeight > pg.clientHeight, box: n.scrollHeight > n.clientHeight + 1, ask: a.getBoundingClientRect().top >= n.getBoundingClientRect().bottom - 1 } })
    ok(flow.page && !flow.box && flow.ask, `${at}: the summary is one page that scrolls, with Ask under it (not a box scrolling over an Ask that stays)`, flow)
    const fill = await p.evaluate(() => { const pane = document.querySelector('.m-meetings > .pane').getBoundingClientRect(); const body = document.querySelector('.m-body').getBoundingClientRect(); return { pane: Math.round(pane.bottom), body: Math.round(body.bottom) } })
    ok(Math.abs(fill.pane - fill.body) <= 2, `${at}: the meeting fills the tab`, fill)
    await tab.locator('.mt-items').scrollIntoViewIfNeeded()
    await fits('its action items, each with Start an agent and To Chief of Staff', 'meeting-items')
    await tab.locator('.mt-from').scrollIntoViewIfNeeded()
    ok(/Written from/.test(await tab.locator('.mt-from').innerText()), `${at}: Written from`)
    await fits('Written from')
    // What to do with one: under the one you tap, named, two or more open if you like.
    ok(!(await tab.locator('.mt-item-acts').count()), `${at}: action items without buttons until you tap one`)
    await tab.locator('.mt-item').first().locator('.mt-item-text').tap()
    ok((await tab.locator('.mt-item').first().locator('.mt-item-acts .btn').allInnerTexts()).map((x) => x.trim()).join('|').startsWith('Start an agent|To Chief of Staff'), `${at}: a tap on one: Start an agent and To Chief of Staff under it, in words`, await tab.locator('.mt-item').first().innerText())
    await fits('an action item tapped', 'meeting-item-open')
    await tab.locator('.mt-item').first().locator('button', { hasText: 'Start an agent' }).click()
    await tab.locator('.mt-start select, .mt-start-dir').first().waitFor({ timeout: 8000 })
    await tab.locator('.mt-start').scrollIntoViewIfNeeded()
    await fits('Start an agent', 'meeting-start-agent')
    await tab.locator('.mt-start button', { hasText: 'Cancel' }).click()
    // The transcript: a line's Add a note and Edit show once it's tapped.
    await tab.locator('.seg button[data-view="transcript"]').click()
    await tab.locator('.mt-transcript .mt-line').first().waitFor({ timeout: 8000 })
    await tab.locator('.mt-page').evaluate((e) => { e.scrollTop = 0 })
    await fits('the transcript')
    const line = tab.locator('.mt-transcript .mt-line').nth(1)
    const hidden = await line.locator('.mt-line-acts').evaluate((e) => getComputedStyle(e).visibility)
    await line.locator('.mt-text').click()
    const acts = await line.locator('.mt-line-acts .ghost-btn').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { v: getComputedStyle(e).visibility, w: Math.round(r.width), h: Math.round(r.height) } }))
    ok(hidden === 'hidden' && acts.length === 2 && acts.every((x) => x.v === 'visible' && x.w >= 40 && x.h >= 40), `${at}: a line's Add a note and Edit hidden until it's tapped, then 40 px each`, { hidden, acts })
    await fits('a line tapped', 'meeting-transcript')
    await tab.locator('.pane-head button[aria-label="More actions"]').click()
    await p.locator('.menu').first().waitFor({ timeout: 4000 })
    await fits('the ⋯ menu')
    await tab.locator('.pane-head button[aria-label="More actions"]').click()

    // A room: Speaker 1 and 2, named from a list of whole rows rather than a small menu.
    await tab.locator('.win-btn.back').click()
    await tab.locator('.mt-row-open', { hasText: these.room }).click()
    await tab.locator('.seg button[data-view="transcript"]').click()
    const whos = () => tab.locator('.mt-transcript .mt-line .mt-who').allInnerTexts()
    ok(!!(await until(async () => (await whos()).join('|') === 'Speaker 1|Speaker 2|Speaker 1|Speaker 2', 8000)), `${at}: a room's lines say which voice`, await whos())
    await fits('a room\'s transcript')
    await tab.locator('.mt-transcript .mt-who', { hasText: 'Speaker 2' }).first().click()
    const sheet = p.locator('.mt-dialog .mt-pick-list')
    ok(!!(await until(() => sheet.isVisible(), 4000)) && !(await p.locator('.ctx-menu').count()), `${at}: tapping Speaker 2 lists who it could be`)
    const rows = await sheet.locator('.mt-pick-opt').evaluateAll((els) => els.map((e) => ({ t: e.innerText.trim(), h: Math.round(e.getBoundingClientRect().height) })))
    ok(['Priya Shah', 'Dan Ruiz', "That's me", 'Someone else…'].every((x) => rows.some((r) => r.t === x)) && rows.every((r) => r.h >= 44), `${at}: who was invited, you and someone else, a whole row each`, rows)
    await fits('who said it', 'meeting-room-sheet')
    await sheet.locator('.mt-pick-opt', { hasText: 'Priya Shah' }).click()
    ok(!!(await until(async () => (await whos()).join('|') === 'Speaker 1|Priya Shah|Speaker 1|Priya Shah', 8000)), `${at}: picked, every line of that voice is named`, await whos())
    await tab.locator('.mt-transcript .mt-who', { hasText: 'Speaker 1' }).first().click()
    await sheet.locator('.mt-pick-opt', { hasText: 'Someone else' }).click()
    await p.locator('.mt-dialog input').waitFor({ timeout: 4000 })
    await fits('naming someone else')
    await p.keyboard.press('Escape')

    // One meeting recorded as two, on the phone: the list says which is the rest of another, its page
    // suggests merging, ⋯ has Merge with…, and the merged one has Separate. A recording that stopped
    // when Bridge AI closed is said at the top, with Resume recording. Each fits the phone.
    const ev = { title: `Roadmap check ${w}`, start: new Date(Date.now() - 20 * 60e3).toISOString(), end: new Date(Date.now() + 40 * 60e3).toISOString(), attendees: ['Priya Shah', 'Tester'] }
    const halves = []
    for (const text of ['First half of the roadmap.', 'Second half of the roadmap.']) {
      const m = await kit.api('/meetings', { title: ev.title, call: false, event: ev })
      await kit.api(`/meetings/${m.id}/stop`, {})
      said(m.id, [['you', 1, text]])
      await ended(m.id)
      halves.push(m.id)
    }
    await tab.locator('.win-btn.back').click()
    const rest = tab.locator('.mt-row-open', { hasText: `The rest of Roadmap check ${w}` })
    ok(!!(await until(() => rest.isVisible().catch(() => false), 12000)), `${at}: the list says which recording is the rest of another`, await tab.locator('.mt-home').innerText().catch(() => ''))
    await rest.click()
    const hint = tab.locator('.mt-merge-hint')
    ok(!!(await until(() => hint.isVisible().catch(() => false), 8000)), `${at}: its page suggests merging them into one meeting`)
    await fits('merging two recordings of one meeting', 'meeting-merge-hint')
    await tab.locator('.pane-head button[aria-label="More actions"]').click()
    await p.locator('.menu button', { hasText: 'Merge with…' }).click()
    await p.locator('.mt-dialog .mt-merge-pick').waitFor({ timeout: 4000 })
    await fits('Merge with…', 'meeting-merge-with')
    await p.locator('.mt-dialog .mt-pick-opt').first().click()
    ok(!!(await until(async () => !(await kit.api('/meetings')).meetings.some((x) => x.id === halves[1]) && (await kit.api(`/meetings/${halves[0]}`)).transcript.length === 2, 10000)), `${at}: merged from the phone`)
    ok(!!(await until(() => tab.locator('.mt-merged button', { hasText: 'Separate' }).isVisible().catch(() => false), 10000)), `${at}: the merged meeting opens, with Separate`)
    // The note that says so, with Undo, is over the page for ten seconds: a tap on its words puts it away.
    await p.locator('.undo-note > span').tap()
    ok(await p.locator('.undo-note').waitFor({ state: 'detached', timeout: 3000 }).then(() => true, () => false), `${at}: the note goes when it's tapped`)
    await fits('a merged meeting', 'meeting-merged')
    // As Bridge AI starting again marks a recording it closed in the middle of (server meetings.js recover).
    const file = path.join(kit.data, 'meetings', halves[0], 'meeting.json')
    await until(async () => { fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), interrupted: { at: new Date().toISOString() } })); await sleep(300); return !!JSON.parse(fs.readFileSync(file, 'utf8')).interrupted }, 8000)
    await p.reload()
    const stopped = p.locator('.call-prompt.mt-stopped')
    ok(!!(await until(() => stopped.isVisible().catch(() => false), 12000)) && (await stopped.locator('button', { hasText: 'Resume recording' }).count()) === 1, `${at}: a recording that stopped when Bridge AI closed is said at the top, with Resume recording`, await stopped.innerText().catch(() => ''))
    // (Over the top of the tab, as a call's Take notes is: what's in it fits, until it's put away.)
    await sleep(350)
    const nf = await phoneFaults(p, '.call-prompt.mt-stopped')
    ok(!Object.keys(nf).length, `${at}, a recording that stopped when Bridge AI closed: the notice fits the phone, each of its buttons 40 px and uncovered`, nf)
    await shot(p, `${tag}phone-meeting-stopped-${w}-${look.mode}`)
    await stopped.locator('button[aria-label="Got it"]').click()
    ok(!!(await until(async () => (await stopped.count()) === 0, 5000)), `${at}: put away, it's out of the way`)
    await fits('the meetings, the notice put away')
    ok(errors.length === 0, `${at}: no page errors`, errors)
    await ctx.close()
  }

  // ---------- a meeting with a video of the screen: its header ----------
  // A video is a view more (Video), and Suggestions one more again. At 390 and 320 px: the header
  // has the two rows a meeting without one has (Back, the name and ⋯; the views and AI Assist),
  // nothing in it overlapping, cut off or past the screen's edge, the name on one line cut short with
  // "…", every target a whole 44 px; the views by their icons once their names don't all fit, each
  // still opening its view. And a meeting the computer records with its screen, seen from the phone:
  // the recording's bar with Screen · 12 MB fits too.
  const clip = fs.readFileSync(path.join(TEST, 'fixtures', 'clip.mp4'))
  const tip = { items: [{ id: 'a1', t: 1, kind: 'question', text: 'Who signs off on the slides, and by when?', why: 'Asked on the call', state: 'new' }], at: new Date().toISOString(), upTo: 0, error: null }
  const filmed = async (title, { video = true, tips = false, live = false, attendees = ['Priya Shah', 'Tester'], tags = null } = {}) => {
    const m = await kit.api('/meetings', { title, call: false, event: { title, attendees } })
    if (video) {
      const v = await kit.api(`/meetings/${m.id}/videos`, { type: 'video/mp4', sound: 'mic', size: 'small' })
      await fetch(`${kit.url}/api/meetings/${m.id}/videos/${v.id}?seq=0&s=2`, { method: 'POST', headers: { 'content-type': 'video/mp4' }, body: live ? Buffer.alloc(12_300_000, 1) : clip })
      if (live) return m.id
      await kit.api(`/meetings/${m.id}/videos/${v.id}/end`, { seconds: 2 })
    }
    await kit.api(`/meetings/${m.id}/stop`, {})
    said(m.id, [['you', 1, 'Here is the first slide.'], ['them', 4, 'Then the second one.']])
    await ended(m.id)
    if (tips) fs.writeFileSync(path.join(kit.data, 'meetings', m.id, 'assist.json'), JSON.stringify(tip))
    if (tags) {
      await kit.api(`/meetings/${m.id}`, { tags: { add: tags } }, 'PATCH')
      fs.writeFileSync(path.join(kit.data, 'meetings', m.id, 'summary.md'), '## Summary\n- Day 1 of the workshop: the cost and sourcing workflows as they are.\n')
    }
    return m.id
  }
  await kit.api('/settings', { meetings: { assist: false } }, 'PATCH') // (Suggest what to ask, left on above)
  const film = {
    none: await filmed('Vendor call about the renewal', { video: false }),
    video: await filmed('Quarterly planning with the platform and design teams'),
    tips: await filmed('Customer call with Acme about the renewal terms', { tips: true }),
    // As the owner's of 8 Dec: many people, four tags, a video (its size) and a summary.
    tagged: await filmed('SCRIBE Workshop - Day 1 Session', { attendees: ['Puneet.Ghai', 'Varadharajan.Srinivasan', 'MohanRao.Rayapati', ...Array.from({ length: 45 }, (_, i) => `Guest ${i + 1}`), 'Tester'], tags: ['LAM Research', 'Scribe', 'SILK', 'Clock'] }),
    live: await filmed('Design review with the platform team', { live: true }),
  }
  // The header's parts, where each is.
  const header = (p) => p.evaluate(() => {
    const h = document.querySelector('.m-meetings .mt-view > .pane-head')
    if (!h) return null
    const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom } }
    const named = (e) => (e.getAttribute('aria-label') || e.innerText || String(e.className)).trim()
    const seg = h.querySelector('.seg'), title = h.querySelector('.mt-title')
    const parts = ['.win-btn.back', '.mt-title', '.mt-state', 'button[aria-label="More actions"]', '.seg', '.mt-ai-btn'].map((s) => h.querySelector(s)).filter(Boolean).map((e) => ({ n: named(e), ...box(e) }))
    const views = [...seg.children].map((e) => { const s = e.querySelector('span'); const shown = !!s && s.offsetWidth > 0; return { n: e.getAttribute('aria-label'), v: e.dataset.view, on: e.getAttribute('aria-selected') === 'true', ...box(e), shown, cut: shown && s.scrollWidth > s.clientWidth + 1 } })
    const taps = [...h.querySelectorAll('button, input, [role=tab]')].filter((e) => e.offsetWidth > 0).map((e) => ({ n: named(e), w: Math.round(e.getBoundingClientRect().width), h: Math.round(e.getBoundingClientRect().height) }))
    return { W: innerWidth, wider: document.documentElement.scrollWidth - innerWidth, head: box(h), parts, views, seg: box(seg), taps, title: { value: title.value, ellipsis: getComputedStyle(title).textOverflow === 'ellipsis', longer: title.scrollWidth > title.clientWidth + 1, ...box(title) } }
  })
  const mid = (x) => (x.t + x.b) / 2
  const headOk = (at, x, rows, up = false) => {
    const by = Object.fromEntries(x.parts.map((e) => [e.n, e]))
    const overlap = []
    for (const [i, a] of x.parts.entries()) for (const c of x.parts.slice(i + 1)) if (a.l < c.r - 0.5 && c.l < a.r - 0.5 && a.t < c.b - 0.5 && c.t < a.b - 0.5) overlap.push(`${a.n} over ${c.n}`)
    ok(!overlap.length, `${at}: nothing in the header over anything else`, { overlap, parts: x.parts })
    const out = [...x.parts, ...x.views].filter((e) => e.l < Math.max(0, x.head.l) - 0.5 || e.r > Math.min(x.W, x.head.r) + 0.5).map((e) => e.n)
    const outSeg = x.views.filter((e) => e.l < x.seg.l - 0.5 || e.r > x.seg.r + 0.5).map((e) => e.n)
    ok(!out.length && !outSeg.length && x.wider <= 1, `${at}: nothing in it cut off or past the screen's edge, and nothing wider than the screen`, { out, outSeg, wider: x.wider })
    ok(x.views.every((e) => e.n && !e.cut) && (x.views.every((e) => e.shown) || x.views.every((e) => e.shown === e.on)), `${at}: the views each named, their names whole, or the one you're on with its name and the rest by their icons`, x.views)
    const back = by['All meetings'], more = by['More actions'], wand = by['AI Assist'], seg = x.parts.find((e) => e.n === 'Show')
    // (AI Assist goes up beside ⋯ where the views' names take its room.)
    ok(Math.abs(mid(back) - mid(more)) < 3 && Math.abs(mid(x.title) - mid(back)) < 3 && seg.t >= more.b - 1 && !!wand && Math.abs(mid(wand) - mid(up ? more : seg)) < 3 && (rows == null || Math.abs(x.head.b - x.head.t - rows) <= 1), `${at}: two rows, as a meeting without a video has: Back, the name and ⋯, then the views and ${up ? '(no room beside them) AI Assist up beside ⋯' : 'AI Assist'}`, { head: x.head.b - x.head.t, rows, back, more, wand, seg })
    const long = /design teams$/.test(x.title.value) // (longer than any phone's header has room for)
    ok(x.title.ellipsis && x.title.b - x.title.t <= 44 && (!long || x.title.longer), `${at}: the name on one line${long ? ', cut short with "…"' : ''}`, x.title)
    const small = x.taps.filter((e) => e.w < 44 || e.h < 44)
    ok(!small.length, `${at}: every target in the header a whole 44 px`, { small, taps: x.taps })
  }
  const openMeeting = (p, id) => until(async () => { await p.evaluate((m) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id: m } })), id); return (await header(p))?.title.value === (await kit.api(`/meetings/${id}`)).title }, 15000, 1000)
  for (const [w, look] of [[390, { mode: 'light', theme: 'sky' }], [320, { mode: 'dark', theme: 'midnight' }]]) {
    const at = `${w}px ${look.mode}`
    const { ctx, p, errors } = await page(b, kit.url, { ...look, phone: true })
    await p.setViewportSize({ width: w, height: 760 })
    await p.waitForSelector('.tabbar button', { timeout: 15000 })
    await p.locator('.tabbar button', { hasText: 'Meetings' }).click()
    await openMeeting(p, film.none)
    await sleep(400)
    const plain = await header(p)
    headOk(`${at}, a meeting without a video`, plain)
    await shot(p, `${tag}phone-meeting-novideo-${w}-${look.mode}`)
    const rows = plain.head.b - plain.head.t
    for (const [what, id, n] of [['a meeting with a video', film.video, 5], ['with a video and Suggestions', film.tips, 6]]) {
      ok(!!(await openMeeting(p, id)), `${at}, ${what}: opens`)
      await sleep(400)
      const x = await header(p)
      ok(x.views.length === n && x.views.some((e) => e.v === 'video'), `${at}, ${what}: its views, Video among them`, x.views)
      headOk(`${at}, ${what}`, x, rows, n === 6 || w === 320)
      const f = await phoneFaults(p, '.m-meetings .mt-view > .pane-head')
      if (f.cut) { f.cut = f.cut.filter((e) => !/<input\.mt-title>/.test(e)); if (!f.cut.length) delete f.cut }
      ok(!Object.keys(f).length, `${at}, ${what}: the header fits the phone, each target uncovered`, f)
      await shot(p, `${tag}phone-meeting-video-${n}-${w}-${look.mode}`)
    }
    // Each view still opens, whatever its look: the Video view.
    await p.locator('.m-meetings .pane-head .seg [data-view="video"]').click()
    ok(!!(await until(() => p.locator('.m-meetings .mt-video-view').isVisible(), 8000)), `${at}: the Video view opens from the header`)
    await shot(p, `${tag}phone-meeting-video-view-${w}-${look.mode}`)
    await p.locator('.m-meetings .pane-head .seg [data-view="summary"]').click()
    // Many people, four tags, a video and a summary: when, who, its tags, its size and where it's
    // saved wrap inside the screen, and the summary's tools are whole rows.
    ok(!!(await openMeeting(p, film.tagged)), `${at}, a meeting with four tags: opens`)
    await p.locator('.m-meetings .mt-top').tap()
    await p.locator('.m-meetings .mt-meta .mt-tag').first().waitFor({ timeout: 8000 })
    await sleep(400)
    tidyOk(`${at}, a meeting with four tags`, await tidy(p), { tags: 4, acts: ['Copy'] })
    const tf = await phoneFaults(p, '.m-meetings .mt-page')
    ok(!Object.keys(tf).length, `${at}, a meeting with four tags: its page fits the phone, each target whole and uncovered`, tf)
    await shot(p, `${tag}phone-meeting-tags-${w}-${look.mode}`)
    await p.locator('.m-meetings .mt-toolbar').evaluate((e) => e.scrollIntoView({ block: 'center' }))
    await shot(p, `${tag}phone-meeting-tools-${w}-${look.mode}`)
    // Recorded on the computer with its screen, seen here.
    await openMeeting(p, film.live)
    const bar = p.locator('.m-meetings .mt-elsewhere')
    ok(!!(await until(async () => /^Screen · [\d.,]+ (KB|MB)$/.test((await bar.locator('.mt-elsewhere-video').innerText().catch(() => '')).trim()), 10000)), `${at}: a meeting the computer records with its screen: Screen and its size on the recording's bar`, await bar.innerText().catch(() => ''))
    headOk(`${at}, recording on the computer`, await header(p), rows)
    await bar.scrollIntoViewIfNeeded()
    await sleep(300)
    const bf = await phoneFaults(p, '.m-meetings .mt-elsewhere')
    ok(!Object.keys(bf).length, `${at}: and its bar fits the phone, each of its buttons uncovered`, bf)
    await shot(p, `${tag}phone-meeting-video-live-${w}-${look.mode}`)
    ok(errors.length === 0, `${at}, meetings with a video: no page errors`, errors)
    await ctx.close()
  }
  await kit.api(`/meetings/${film.live}/stop`, {}).catch(() => {})
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
  model.stop()
}
process.exit(done().fail ? 1 : 0)
