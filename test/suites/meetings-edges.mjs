// Meetings at their edges, in Chromium and WebKit: Start recording pressed twice before the first
// has started (a double click, or the floating card and the window at once) is one recording, which
// Stop stops; Stop while the window's recorder is still starting (from the menu bar, a phone and the
// floating card) winning, nothing taken up or recorded after it, and Start straight after Stop a
// meeting of its own, on a phone too; Bridge AI closing while a meeting's notes or its transcript's
// cleanup are being written (the notes written again once it's back, the cleanup saying it was cut
// off, neither left "being written" for ever with Summarize greyed out), and a meeting stopped just
// before it closed getting its notes; a meeting's page whose meeting isn't there any more (merged
// into another, or deleted, on another device or in another tab), saying so with the way on, open
// or opened afresh, on a computer and a phone; what a merge says on the merged meeting, on a phone's
// width, its icon beside its words; a meeting the computer records, paused and stopped from a
// phone; and the summary's Template in German.
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { startKit, startModel, checks, until, sleep, browser, page, reload, shot, withoutCutOff, freePort } from '../lib/harness.mjs'

const { ok, done } = checks('meetings-edges')
const model = await startModel('meetings-edges')
// The model, held back while hold.on (its answer never comes, as one that's slow when Bridge AI
// closes), else the stand-in's.
const hold = { on: false }
const held = []
const proxy = http.createServer((req, res) => {
  const body = []
  req.on('data', (c) => body.push(c))
  req.on('end', async () => {
    if (hold.on && /chat\/completions/.test(req.url)) { held.push(res); return }
    try {
      const r = await fetch(`${model.url}${req.url}`, { method: req.method, headers: { 'content-type': 'application/json' }, body: req.method === 'POST' ? Buffer.concat(body) : undefined })
      res.writeHead(r.status, { 'content-type': 'application/json' })
      res.end(Buffer.from(await r.arrayBuffer()))
    } catch { res.destroy() }
  })
})
const proxyPort = await freePort()
await new Promise((r) => proxy.listen(proxyPort, '127.0.0.1', r))
// (A meeting deleted elsewhere is deleted from the app's own window: server/index.js deletePerson.)
const kit = await startKit('meetings-edges', { window: true })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const api = kit.api
const dirOf = (id) => path.join(kit.data, 'meetings', id)
const said = (id, text) => fs.appendFileSync(path.join(dirOf(id), 'transcript.jsonl'), `${JSON.stringify({ src: 'you', t0: 1, t1: 4, text, engine: 'test' })}\n`)
const meta = (id) => JSON.parse(fs.readFileSync(path.join(dirOf(id), 'meeting.json'), 'utf8'))
// A meeting recorded and stopped, with a line said in it.
const recorded = async (title, text) => {
  const x = await api('/meetings', { title, call: false })
  await api(`/meetings/${x.id}/stop`, {})
  await until(async () => (await api(`/meetings/${x.id}`)).status === 'done', 10000)
  if (text) said(x.id, text)
  return x.id
}
const open = (p, id) => p.evaluate((mid) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id: mid } })), id)
// WebKit's mic is a tone (it has no fake one): Start recording records it.
const tone = (c) => c.addInitScript(() => {
  const md = window.MediaDevices?.prototype
  if (md && !navigator.userAgent.includes('Chrome')) md.getUserMedia = async () => { const ac = new AudioContext(); const o = ac.createOscillator(); const d = ac.createMediaStreamDestination(); o.connect(d); o.start(); return d.stream }
})

try {
  await api('/setup', { name: 'Tester' })
  await api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `http://127.0.0.1:${proxyPort}/v1` } }, 'PUT')
  await api('/settings', { meetings: { engine: 'openai', model: 'openai:gpt-5', autoSummary: false, cleanup: false, nameSpeakers: false } }, 'PATCH')

  // ---------- Start recording, twice at once ----------
  // A double click on Start recording, and the floating card's Take notes with the window's at the
  // same moment: one meeting records, not two (the second's mic nothing could stop), and Stop stops it.
  {
    const { ctx, p, errors } = await page(b, kit.url, { store: { 'cc-rail-meetings': true }, before: tone })
    await p.waitForSelector('.rail-nav-row', { timeout: 15000 })
    await p.locator('.rail-nav-btn', { hasText: 'Meetings' }).click()
    const start = p.locator('.mt-view .pane-head button', { hasText: 'Start recording' })
    await start.waitFor({ timeout: 10000 })
    const recordingNow = async () => (await api('/meetings')).meetings.filter((x) => x.status === 'recording')
    await start.dblclick()
    await p.waitForSelector('.mt-recbar', { timeout: 15000 }).catch(() => {})
    await sleep(2500)
    let now = await recordingNow()
    ok(now.length === 1, 'Start recording double-clicked: one meeting records, not two', now.map((x) => x.id))
    await p.locator('.mt-recbar button', { hasText: 'Stop' }).click()
    ok(!!(await until(async () => (await recordingNow()).length === 0, 10000)), 'and Stop stops it: nothing is left recording', (await recordingNow()).map((x) => x.id))
    const n0 = (await api('/meetings')).meetings.length
    await p.evaluate(() => { for (let i = 0; i < 2; i++) window.dispatchEvent(new CustomEvent('bridge-meeting-start', { detail: { title: 'Card and window' } })) })
    await p.waitForSelector('.mt-recbar', { timeout: 15000 }).catch(() => {})
    await sleep(2500)
    now = await recordingNow()
    ok(now.length === 1 && (await api('/meetings')).meetings.length === n0 + 1, 'the card\'s Take notes and the window\'s at once: one meeting', now.map((x) => x.title))
    await p.locator('.mt-recbar button', { hasText: 'Stop' }).click()
    ok(!!(await until(async () => (await recordingNow()).length === 0, 10000)), 'which Stop stops')
    ok(withoutCutOff(errors).length === 0, 'twice at once: no page errors', errors)
    await ctx.close()
  }

  // ---------- Stop while the recorder is still starting ----------
  // Stop arriving while the window's recorder is still starting (its sound's worklet held back, as a
  // slow computer's is): from the menu bar (bridge-meeting-op, as the desktop app sends it), a phone
  // (the meeting's page there, through the server) and the floating card. It wins: the meeting stops
  // at once, the window never takes it up, its mic is let go and nothing is recorded after. Start
  // straight after Stop, while the stopped one is still being let go and just after it: a meeting of
  // its own each time, never the stopped one again. The same with the phone recording. The mic is a
  // tone in both browsers, and a real one is never asked for.
  {
    const holdable = (c) => c.addInitScript(() => {
      window.__mics = []
      window.MediaDevices.prototype.getUserMedia = async (k) => {
        if (!k?.audio || k.video) throw new DOMException('Not in the tests', 'NotAllowedError')
        const ac = new AudioContext(); const o = ac.createOscillator(); const d = ac.createMediaStreamDestination(); o.connect(d); o.start()
        window.__mics.push(d.stream)
        return d.stream
      }
      // The recorder's start held while __hold is (__go lets it go); __waiting: held now.
      const add = AudioWorklet.prototype.addModule
      AudioWorklet.prototype.addModule = async function (...a) { if (window.__hold) { window.__waiting = true; await window.__hold; window.__waiting = false } return add.apply(this, a) }
      // Each time the window shows a recording (the desktop app is told the same: bridgeApp.recording).
      window.__shown = 0
      const watch = () => new MutationObserver(() => { if (document.documentElement.dataset.recording === '1') window.__shown++ }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-recording'] })
      if (document.documentElement) watch(); else document.addEventListener('DOMContentLoaded', watch)
    })
    const { ctx, p, errors } = await page(b, kit.url, { mic: false, store: { 'cc-rail-meetings': true }, before: holdable })
    await p.waitForSelector('.rail-nav-row', { timeout: 15000 })
    const hold = (q = p) => q.evaluate(() => { window.__hold = new Promise((r) => { window.__go = r }) })
    const letGo = (q = p) => q.evaluate(() => { window.__hold = null; window.__go?.() })
    // As the menu bar's Start recording (and its Take notes) sends it, done saying how it went.
    const startFrom = (title) => p.evaluate((x) => { window.__said ||= []; window.dispatchEvent(new CustomEvent('bridge-meeting-start', { detail: { title: x, done: (why) => window.__said.push([x, why]) } })) }, title)
    const stopFromBar = (id) => p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-meeting-op', { detail: { op: 'stop', id: x } })), id)
    const byTitle = async (title) => (await api('/meetings')).meetings.find((x) => x.title === title)
    const heldWith = (title, q = p) => until(async () => { const m = await byTitle(title); return m?.status === 'recording' && await q.evaluate(() => !!window.__waiting) && m }, 15000, 100)
    const stopped = (title) => until(async () => { const m = await byTitle(title); return m && m.status !== 'recording' && m.status !== 'paused' && m }, 5000, 100)
    const recordingHere = (title, q = p) => until(async () => { const m = await byTitle(title); return m?.status === 'recording' && (await q.locator('.mt-recbar').count()) === 1 && await q.evaluate(() => document.documentElement.dataset.recording === '1') && m }, 15000, 200)
    // (The window's mic: on a Mac the server records the call's sound itself, audio-them.)
    const sound = (id) => (id ? fs.readdirSync(dirOf(id)).filter((f) => /^audio-you/.test(f)) : null)
    const here = (q = p) => q.evaluate(() => ({ shown: window.__shown, live: window.__mics.filter((s) => s.getTracks().some((t) => t.readyState === 'live')).length, bar: !!document.querySelector('.mt-recbar'), title: document.querySelector('.mt-view .mt-title')?.value || null }))
    // (Nothing recording, here or on the server, before each: one case's leftovers aren't the next's.)
    const settled = (q = p) => until(async () => !(await q.locator('.mt-recbar').count()) && !(await api('/meetings')).meetings.some((x) => x.status === 'recording' || x.status === 'paused'), 10000, 200)
    const stopHere = async (title, q = p) => { await q.locator('.mt-recbar button', { hasText: 'Stop' }).click({ timeout: 5000 }).catch(() => {}); await until(async () => !['recording', 'paused'].includes((await byTitle(title))?.status) && (await q.locator('.mt-recbar').count()) === 0, 10000) }

    // From the menu bar.
    await settled()
    await hold()
    await startFrom('Stopped as it started')
    const A = await heldWith('Stopped as it started')
    ok(!!A, 'Start recording: the meeting is made, and the window\'s recorder is still starting')
    await stopFromBar(A?.id)
    ok(!!(await stopped('Stopped as it started')), 'Stop from the menu bar meanwhile: the meeting stops at once, before the recorder is up')
    await letGo()
    await sleep(3000)
    let h = await here()
    const a = await byTitle('Stopped as it started')
    ok(h.shown === 0 && !h.bar && h.live === 0 && a?.status !== 'recording' && !(a?.seconds > 0) && sound(A?.id)?.length === 0, 'once the recorder is up, it isn\'t taken up: nothing shows recording, the mic is let go, and nothing is recorded after Stop', { h, status: a?.status, seconds: a?.seconds, sound: sound(A?.id) })
    ok(h.title === 'Stopped as it started', 'the meeting opens, stopped', h)
    await shot(p, `${tag}edges-stopped-as-it-started`)

    // Stop, then Start while the stopped one is still being let go: it waits for that, then records
    // a meeting of its own.
    await settled()
    await hold()
    await startFrom('Stopped, then Start')
    const B = await heldWith('Stopped, then Start')
    await stopFromBar(B?.id)
    await stopped('Stopped, then Start')
    await startFrom('Started right after')
    await sleep(500)
    await letGo()
    const C = await recordingHere('Started right after')
    h = await here()
    ok(!!B && !!C && C.id !== B.id && h.title === 'Started right after' && (await byTitle('Stopped, then Start'))?.status !== 'recording' && sound(B?.id)?.length === 0, 'Start a moment after Stop, the stopped one still starting: a new meeting records once that one is let go, and the stopped one stays stopped, nothing recorded', { B: B?.id, C: C?.id, h })
    await stopHere('Started right after')

    // Stop, the recorder up, then Start within a second: not taken as the one still recording.
    await settled()
    await hold()
    await startFrom('Stopped, up, then Start')
    const D = await heldWith('Stopped, up, then Start')
    await stopFromBar(D?.id)
    await stopped('Stopped, up, then Start')
    await letGo()
    await sleep(300)
    await startFrom('Started a moment later')
    const E = await recordingHere('Started a moment later')
    ok(!!D && !!E && E.id !== D.id && (await byTitle('Stopped, up, then Start'))?.status !== 'recording' && sound(D?.id)?.length === 0, 'Start within a second of Stop, the recorder just up: a new meeting, not the stopped one opened again', { D: D?.id, E: E?.id, h: await here() })
    await stopHere('Started a moment later')
    const said = await p.evaluate(() => window.__said)
    ok(said.length === 5 && said.every(([, why]) => why === null), 'each start said how it went, and none said anything went wrong', said)

    // Pause from the menu bar while it starts (through the server): taken up paused, as it is there.
    await settled()
    await hold()
    await startFrom('Paused as it started')
    const H = await heldWith('Paused as it started')
    await p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-meeting-op', { detail: { op: 'pause', id: x } })), H?.id)
    await until(async () => (await byTitle('Paused as it started'))?.status === 'paused', 5000, 100)
    await letGo()
    const ps = await until(async () => (await p.locator('.mt-recbar').count()) === 1 && /^Paused$/.test((await p.locator('.mt-recstate').innerText().catch(() => '')).trim()) && (await byTitle('Paused as it started'))?.status === 'paused', 3000, 100)
    ok(!!H && !!ps, 'Pause from the menu bar meanwhile: it\'s taken up paused, as the server has it', { H: H?.id, state: await p.locator('.mt-recstate').innerText().catch(() => null), status: (await byTitle('Paused as it started'))?.status })
    await stopHere('Paused as it started')

    // From a phone: the meeting's page there, Stop.
    let shown0 = (await here()).shown
    await settled()
    await hold()
    await startFrom('Stopped from the phone')
    const F = await heldWith('Stopped from the phone')
    const ph = await page(b, kit.url, { phone: true, mode: 'dark', mic: false, before: holdable })
    await ph.p.waitForSelector('.tabbar button', { timeout: 15000 }).catch(() => {})
    await open(ph.p, F?.id)
    const there = ph.p.locator('.mt-elsewhere button', { hasText: 'Stop' })
    ok(!!(await until(async () => (await there.count()) === 1, 10000)), 'the phone: the meeting being started on the computer, with Stop')
    await there.click()
    ok(!!(await stopped('Stopped from the phone')), 'Stop on the phone: it stops at once')
    await letGo()
    await sleep(3000)
    h = await here()
    ok(h.shown === shown0 && !h.bar && h.live === 0 && sound(F?.id)?.length === 0, 'and the computer never takes it up: nothing shows recording, the mic is let go, nothing recorded', h)
    ok(!!(await until(async () => (await ph.p.locator('.mt-elsewhere').count()) === 0, 10000)), 'the phone shows it stopped')
    await shot(ph.p, `${tag}edges-stopped-from-the-phone`)
    ok(withoutCutOff(ph.errors).length === 0, 'the phone: no page errors', ph.errors)
    await ph.ctx.close()

    // From the floating card.
    shown0 = (await here()).shown
    await settled()
    await hold()
    await startFrom('Stopped from the card')
    const G = await heldWith('Stopped from the card')
    const f = await ctx.newPage()
    f.on('pageerror', (e) => errors.push(`card: ${e.message}`))
    await f.setViewportSize({ width: 360, height: 520 })
    await f.goto(`${kit.url}/?float=1`)
    await f.waitForSelector('.float-card', { timeout: 10000 }).catch(() => {})
    await f.hover('.float-card .fc-head')
    const cardStop = f.locator('.fc-acts button', { hasText: 'Stop' })
    ok(!!(await until(async () => (await cardStop.count()) === 1, 10000, 200)), 'the card: the meeting being started, with Stop')
    await cardStop.click()
    ok(!!(await stopped('Stopped from the card')), 'Stop on the card: it stops at once')
    await letGo()
    await sleep(3000)
    h = await here()
    ok(h.shown === shown0 && !h.bar && h.live === 0 && sound(G?.id)?.length === 0, 'and the window never takes it up', h)
    await f.close()
    ok(withoutCutOff(errors).length === 0, 'stopped while starting: no page errors', errors)
    await ctx.close()

    // The phone recording, stopped from the computer's menu bar while its recorder is still starting
    // (the window there isn't recording it, so the Stop goes to the server), then Start on the phone
    // straight after.
    const pp = await page(b, kit.url, { phone: true, mic: false, before: holdable })
    await pp.p.waitForSelector('.tabbar button', { timeout: 15000 })
    await pp.p.locator('.tabbar button', { hasText: 'Meetings' }).click()
    const phoneStart = pp.p.locator('.m-meetings button', { hasText: 'Start recording' })
    await phoneStart.waitFor({ timeout: 10000 })
    const n0 = (await api('/meetings')).meetings.length
    await hold(pp.p)
    await phoneStart.click()
    const P = await until(async () => { const m = (await api('/meetings')).meetings.find((x) => x.status === 'recording'); return m && await pp.p.evaluate(() => !!window.__waiting) && m }, 15000, 100)
    const desk = await page(b, kit.url, { mic: false, store: { 'cc-rail-meetings': true }, before: holdable })
    await desk.p.waitForSelector('.rail-nav-row', { timeout: 15000 })
    await desk.p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-meeting-op', { detail: { op: 'stop', id: x } })), P?.id)
    ok(!!P && !!(await until(async () => (await api(`/meetings/${P.id}`)).status !== 'recording', 5000, 100)), 'the phone recording, its recorder still starting: Stop from the computer\'s menu bar stops it at once')
    await letGo(pp.p)
    await sleep(3000)
    h = await here(pp.p)
    ok(h.shown === 0 && !h.bar && h.live === 0 && sound(P?.id)?.length === 0, 'and the phone never takes it up: nothing shows recording there, its mic is let go, nothing recorded', h)
    await pp.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } })))
    await phoneStart.click({ timeout: 10000 })
    const Q = await until(async () => { const m = (await api('/meetings')).meetings.find((x) => x.status === 'recording'); return m && (await pp.p.locator('.m-meetings .mt-recbar').count()) === 1 && m }, 15000, 200)
    ok(!!Q && Q.id !== P.id && (await api('/meetings')).meetings.length === n0 + 2, 'Start on the phone straight after: a meeting of its own records', { P: P?.id, Q: Q?.id })
    await pp.p.locator('.m-meetings .mt-recbar button', { hasText: 'Stop' }).click()
    await until(async () => !(await api('/meetings')).meetings.some((x) => x.status === 'recording'), 10000)
    ok(withoutCutOff([...pp.errors, ...desk.errors]).length === 0, 'the phone recording: no page errors', [...pp.errors, ...desk.errors])
    await pp.ctx.close(); await desk.ctx.close()
  }

  // ---------- Stop while a screen is being picked ----------
  // Watch a screen, its picker never answering (macOS's, closed without a word), then Stop: the
  // pick is let go, and the next recording doesn't say that no screen has been picked yet.
  {
    const { ctx, p, errors } = await page(b, kit.url, { store: { 'cc-rail-meetings': true }, before: async (c) => {
      await tone(c)
      await c.addInitScript(() => {
        window.__bridgePickWait = 2500
        const md = window.MediaDevices?.prototype
        if (md) md.getDisplayMedia = () => new Promise(() => {})
      })
    } })
    await p.waitForSelector('.rail-nav-row', { timeout: 15000 })
    const startHere = async () => {
      await p.locator('.rail-nav-btn', { hasText: 'Meetings' }).click()
      await p.locator('.mt-view .pane-head button', { hasText: 'Start recording' }).click({ timeout: 10000 })
      await p.waitForSelector('.mt-recbar', { timeout: 15000 }).catch(() => {})
    }
    await startHere()
    await p.locator('.mt-recbar button', { hasText: 'Watch a screen' }).click()
    ok(!!(await until(async () => (await p.locator('.mt-recbar .mt-picking-btn').count()) === 1, 5000)), 'Watch a screen: Picking a screen…')
    await p.locator('.mt-recbar button', { hasText: 'Stop' }).click()
    await sleep(3500) // (past the picker's wait)
    await startHere()
    await sleep(1500)
    const bar = await p.locator('.mt-recbar').innerText().catch(() => '')
    ok(/Recording/.test(bar) && !/picked|picker/i.test(bar) && (await p.locator('.mt-recbar .mt-picking-btn').count()) === 0, 'stopped while it was picked: the next recording says nothing about that screen', bar)
    await p.locator('.mt-recbar button', { hasText: 'Stop' }).click()
    await until(async () => !(await api('/meetings')).meetings.some((x) => x.status === 'recording'), 10000)
    ok(withoutCutOff(errors).length === 0, 'stopped while picking: no page errors', errors)
    await ctx.close()
  }

  // ---------- Bridge AI closing while notes are being written ----------
  // Its summary was being written (the model slow to answer) when Bridge AI closed: opened again,
  // the meeting doesn't say it's being written for ever with Summarize greyed out; the notes are
  // written again, by themselves, in a moment. A cleanup cut off the same way says so, with Try
  // again. A meeting stopped just before Bridge AI closed (its last words still being transcribed),
  // with summaries written by themselves, has its notes written once it's back.
  {
    const S = await recorded('Summary cut off', 'We agreed to ship on Friday.')
    const C = await recorded('Cleanup cut off', 'bridge ay eye ships on Friday.')
    said(C, 'Second line about pricing.')
    said(C, 'Third line about the launch.')
    hold.on = true
    api(`/meetings/${S}/summary`, {}).catch(() => {})
    api(`/meetings/${C}/cleanup`, {}).catch(() => {})
    ok(!!(await until(() => meta(S).summarizing === true && meta(C).cleaning === true, 10000)), 'the summary and a cleanup are being written', { s: meta(S).summarizing, c: meta(C).cleaning })
    // One whose last words were being transcribed as it closed.
    const T = await recorded('Stopped as it closed', 'Rollout starts Monday.')
    await kit.restart(() => {
      fs.writeFileSync(path.join(dirOf(T), 'meeting.json'), JSON.stringify({ ...meta(T), status: 'transcribing' }, null, 2))
      fs.writeFileSync(path.join(kit.data, 'config.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(kit.data, 'config.json'), 'utf8')), meetings: { ...JSON.parse(fs.readFileSync(path.join(kit.data, 'config.json'), 'utf8')).meetings, autoSummary: true } }))
    })
    for (const r of held.splice(0)) r.destroy()
    hold.on = false
    let s = await api(`/meetings/${S}`)
    const c = await api(`/meetings/${C}`)
    ok(!s.summarizing || !!s.summaryRetryAt, 'opened again: the summary isn\'t said to be being written by nothing', { summarizing: s.summarizing, retry: s.summaryRetryAt })
    ok(!c.cleaning && /Bridge AI closed before it was done/.test(c.cleanError || ''), 'the cleanup cut off says so (with Try again on the page), not Cleaning up for ever', { cleaning: c.cleaning, error: c.cleanError })
    s = await until(async () => { const x = await api(`/meetings/${S}`); return x.summary && !x.summarizing && x }, 20000)
    ok(!!s && /## Summary/.test(s.summary), 'and the notes are written again by themselves', s && { summary: s.summary?.slice(0, 80) })
    const t = await until(async () => { const x = await api(`/meetings/${T}`); return x.summary && !x.summarizing && x }, 20000)
    ok(!!t && t.status === 'done', 'a meeting stopped just before it closed has its notes written once it\'s back', t && { status: t.status, summary: !!t.summary })
    // On its page: not Writing the summary…, and Summarize can be pressed.
    hold.on = true
    const W = await recorded('Still cut off', 'Pricing goes up in March.')
    api(`/meetings/${W}/summary`, {}).catch(() => {})
    await until(() => meta(W).summarizing === true, 10000)
    await kit.restart(() => {
      const conf = JSON.parse(fs.readFileSync(path.join(kit.data, 'config.json'), 'utf8'))
      fs.writeFileSync(path.join(kit.data, 'config.json'), JSON.stringify({ ...conf, meetings: { ...conf.meetings, autoSummary: false } }))
    })
    for (const r of held.splice(0)) r.destroy()
    // (The model stays slow: what the page says while it's written again, and once that's done.)
    const { ctx, p, errors } = await page(b, kit.url)
    await p.waitForSelector('.rail-nav-row', { timeout: 15000 })
    await open(p, W)
    await p.waitForSelector('.mt-view .mt-title', { timeout: 10000 }).catch(() => {})
    await sleep(1500)
    hold.on = false
    for (const r of held.splice(0)) r.destroy()
    ok(!!(await until(async () => { const x = await api(`/meetings/${W}`); return !x.summarizing && (x.summary || x.summaryError) }, 20000)), 'written again once it\'s back, or said why not')
    ok(!!(await until(async () => !(await p.locator('.mt-working', { hasText: 'Writing the summary' }).count()) && !(await p.locator('.mt-tool.lead').isDisabled().catch(() => true)), 10000)), 'its page: not Writing the summary… for ever, and Summarize can be pressed', await p.locator('.mt-notes').first().innerText().catch(() => ''))
    await shot(p, `${tag}edges-summary-after-close`)
    ok(withoutCutOff(errors).length === 0, 'notes cut off: no page errors', errors)
    await ctx.close()
  }

  // ---------- A meeting that isn't there any more ----------
  // Its page open while it's merged into another (on another device), and opened afresh after:
  // it says it was merged, into which, with Open it; one deleted says so, with All meetings. Not
  // the meeting as it was, nor Loading… for ever.
  {
    const A = await recorded('Pricing call', 'We start with the price list.')
    const B = await recorded('Pricing call', 'Then the discounts for schools.')
    const D = await recorded('Deleted elsewhere', 'Something said.')
    for (const look of [{}, { phone: true, mode: 'dark' }]) {
      const { ctx, p, errors } = await page(b, kit.url, { store: { 'cc-rail-meetings': true }, ...look })
      await p.waitForSelector(look.phone ? '.tabbar button' : '.rail-nav-row', { timeout: 15000 }).catch(() => {})
      const size = look.phone ? 'phone' : 'computer'
      if (!look.phone) {
        await open(p, B)
        await p.waitForSelector('.mt-merge-hint', { timeout: 10000 }).catch(() => {})
        await api(`/meetings/${B}/merge`, { id: A })
        const gone = p.locator('.mt-gone')
        ok(!!(await until(async () => /This meeting isn't here any more\. It was merged into Pricing call\./.test(await gone.innerText().catch(() => '')), 10000)), `${size}: its page open as it's merged into another: it says so, and into which`, await p.locator('.mt-view').first().innerText().catch(() => ''))
        await shot(p, `${tag}edges-merged-away`)
        await reload(p, errors)
        await p.waitForSelector('.rail-nav-row', { timeout: 15000 }).catch(() => {})
        ok(!!(await until(async () => /merged into Pricing call/.test(await gone.innerText().catch(() => '')), 10000)), `${size}: opened afresh, the same (not Loading… for ever)`, await p.locator('.mt-view').first().innerText().catch(() => ''))
        await gone.locator('button', { hasText: 'Open it' }).click()
        ok(!!(await until(async () => (await p.locator('.mt-title').inputValue().catch(() => '')) === 'Pricing call' && /We start with the price list[\s\S]*discounts for schools/.test(await p.locator('.mt-view').first().innerText().catch(() => '')), 10000)), `${size}: Open it opens the meeting it's part of now`, await p.locator('.mt-view').first().innerText().catch(() => ''))
        await api(`/meetings/${A}/separate`, { id: B })
      }
      await open(p, D)
      await p.waitForSelector('.mt-view .mt-title', { timeout: 10000 }).catch(() => {})
      if (!look.phone) await kit.app(`/meetings/${D}`, null, 'DELETE')
      const gone = p.locator('.mt-gone')
      ok(!!(await until(async () => /This meeting isn't here any more\. It was deleted, here or on another of your devices\./.test(await gone.innerText().catch(() => '')), 10000)), `${size}: one deleted elsewhere says so`, await p.locator('.mt-view').first().innerText().catch(() => ''))
      const box = await gone.boundingBox().catch(() => null)
      const vw = await p.evaluate(() => innerWidth)
      ok(!!box && box.x >= 0 && box.x + box.width <= vw + 1, `${size}: within the screen`, { box, vw })
      await shot(p, `${tag}edges-deleted-${size}`)
      await gone.locator('button', { hasText: 'All meetings' }).click()
      ok(!!(await until(async () => (await p.locator('.mt-gone').count()) === 0, 8000)), `${size}: All meetings goes to the list`)
      ok(withoutCutOff(errors).length === 0, `${size}: gone meetings, no page errors`, errors)
      await ctx.close()
    }
  }

  // ---------- What a merge says, on a phone ----------
  // On the merged meeting, at a phone's width: the icon beside the start of its words, and Separate
  // after them, not each on a line of its own.
  {
    const A = await recorded('Roadmap check with the whole design team', 'First half.')
    const B = await recorded('Roadmap check with the whole design team', 'Second half.')
    await api(`/meetings/${B}/merge`, { id: A })
    await api(`/meetings/${A}/assist`, { on: true })
    const { ctx, p, errors } = await page(b, kit.url, { phone: true })
    await sleep(1500)
    await open(p, A)
    const line = p.locator('.mt-merged')
    await line.waitFor({ timeout: 10000 }).catch(() => {})
    const at = await line.evaluate((el) => {
      const icon = el.querySelector('svg').getBoundingClientRect()
      const words = el.querySelector('span').getClientRects()[0]
      const button = el.querySelector('button')
      const link = button.getBoundingClientRect()
      // The last letter of the words before Separate, wherever the line broke: in their own span, or
      // with Separate in one that keeps the words' last one beside it (merge.jsx, as Linux's wider
      // fonts break the line sooner).
      let end = null
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (button.contains(n) || !(n.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING)) continue
        const i = n.data.trimEnd().length - 1
        if (i < 0) continue
        const r = document.createRange()
        r.setStart(n, i)
        r.setEnd(n, i + 1)
        const b = r.getBoundingClientRect()
        end = { right: b.right, mid: (b.top + b.bottom) / 2 }
      }
      return { icon: { top: icon.top, bottom: icon.bottom, right: icon.right }, words: { top: words.top, bottom: words.bottom, left: words.left }, end, link: { left: link.left, mid: (link.top + link.bottom) / 2 }, left: el.getBoundingClientRect().left }
    }).catch((e) => ({ error: e.message }))
    ok(!at.error && at.icon.top < at.words.bottom && at.icon.bottom > at.words.top && at.words.left >= at.icon.right, 'a phone: the merge\'s icon is beside the start of its words', at)
    // On the line the words end on, a space after them: not on a line of its own.
    ok(!at.error && !!at.end && Math.abs(at.link.mid - at.end.mid) <= 8 && at.link.left >= at.end.right + 2, 'and Separate follows the words, with a space, not on a line of its own', at)
    // Its header with six views (Suggestions and Smart Summary among them): AI Assist at the end of the views' row,
    // not on a row of its own under them, the views by their icons beside it.
    const hd = await p.evaluate(() => {
      const h = document.querySelector('.mt-view > .pane-head')
      const r = (e) => e?.getBoundingClientRect()
      const seg = r(h.querySelector('.seg')), wand = r(h.querySelector('.mt-ai-btn')), more = r(h.querySelector('.win-btn[aria-label="More actions"]'))
      return { views: h.querySelectorAll('.seg > button').length, icons: h.parentElement.classList.contains('tight'), seg: seg && { top: seg.top, bottom: seg.bottom, right: seg.right }, wand: wand && { top: wand.top, bottom: wand.bottom, left: wand.left, right: wand.right }, more: more && { bottom: more.bottom }, width: innerWidth }
    })
    ok(hd.views === 6 && hd.icons && !!hd.wand && hd.wand.top >= hd.seg.top - 1 && hd.wand.bottom <= hd.seg.bottom + 1 && hd.wand.left >= hd.seg.right && hd.seg.top >= hd.more.bottom - 1 && hd.wand.right <= hd.width, 'a phone, six views: AI Assist at the end of the views\' row, beside their icons, not on a row of its own', hd)
    await shot(p, `${tag}edges-merged-phone`)
    ok(withoutCutOff(errors).length === 0, 'merged on a phone: no page errors', errors)
    await ctx.close()
  }

  // ---------- Recording on the computer, seen from a phone ----------
  // The phone's page of a meeting the computer records: Pause and Stop there too, and the
  // computer's recording follows (paused, then stopped, its mic let go).
  {
    const pc = await page(b, kit.url, { store: { 'cc-rail-meetings': true }, before: tone })
    await pc.p.waitForSelector('.rail-nav-row', { timeout: 15000 })
    await pc.p.locator('.rail-nav-btn', { hasText: 'Meetings' }).click()
    await pc.p.locator('.mt-view .pane-head button', { hasText: 'Start recording' }).click({ timeout: 10000 })
    await pc.p.waitForSelector('.mt-recbar', { timeout: 15000 }).catch(() => {})
    const R = (await until(async () => (await api('/meetings')).meetings.find((x) => x.status === 'recording'), 10000))?.id
    const ph = await page(b, kit.url, { phone: true })
    await ph.p.waitForSelector('.tabbar button', { timeout: 15000 }).catch(() => {})
    await sleep(5000) // (the computer's page follows the server once its recording has been going a few seconds)
    await open(ph.p, R)
    const there = ph.p.locator('.mt-elsewhere')
    ok(!!(await until(async () => (await there.locator('button', { hasText: 'Stop' }).count()) === 1 && (await there.locator('button', { hasText: 'Pause' }).count()) === 1, 10000)), 'the phone: a meeting the computer records has Pause and Stop', await ph.p.locator('.mt-view').first().innerText().catch(() => ''))
    const tops = await there.locator('button').evaluateAll((bs) => bs.map((x) => Math.round(x.getBoundingClientRect().top)))
    ok(tops.length === 2 && tops[0] === tops[1], 'side by side', tops)
    await shot(ph.p, `${tag}edges-elsewhere-phone`)
    await there.locator('button', { hasText: 'Pause' }).click()
    ok(!!(await until(async () => /Paused/.test(await pc.p.locator('.mt-recbar').innerText().catch(() => '')), 10000)), 'Pause on the phone: the computer\'s recording pauses', await pc.p.locator('.mt-recbar').innerText().catch(() => ''))
    await there.locator('button', { hasText: 'Stop' }).click()
    ok(!!(await until(async () => (await pc.p.locator('.mt-recbar').count()) === 0 && !(await api('/meetings')).meetings.some((x) => x.status === 'recording' || x.status === 'paused'), 12000)), 'Stop on the phone: the computer stops recording', await pc.p.locator('.mt-view').first().innerText().catch(() => ''))
    ok(withoutCutOff([...pc.errors, ...ph.errors]).length === 0, 'from the phone: no page errors', [...pc.errors, ...ph.errors])
    await pc.ctx.close(); await ph.ctx.close()
  }

  // ---------- In another language ----------
  // The summary's Template, in German: the kinds of meeting by their German names, none in English.
  {
    const K = await recorded('Kundengespräch mit Northwind', 'Wir beginnen mit der Preisliste.')
    const { ctx, p, errors } = await page(b, kit.url, { store: { 'cc-lang': 'de' } })
    await p.waitForSelector('.rail-nav-row', { timeout: 15000 })
    await open(p, K)
    await p.locator('.seg button[data-view="summary"]').click({ timeout: 8000 }).catch(() => {})
    const names = await until(async () => { const o = await p.locator('.mt-tools select option[value="customer"]').count() ? await p.locator('.mt-tools select:has(option[value="customer"]) option').allInnerTexts() : null; return o?.length ? o : null }, 8000)
    const en = ['Any meeting', 'Standup', 'Customer call', 'Interview', 'Brainstorm']
    ok(!!names && names.length === 6 && names.includes('Allgemein') && names.includes('Kundengespräch') && !names.some((x) => en.includes(x)), 'German: the Template\'s kinds of meeting in German, none in English', names)
    // The header in German, in a 1280 px window: the views' longer names would squeeze the meeting's
    // name out of it, so they go to icons; wider, they come back, with room for the name too.
    const head = async () => p.evaluate(() => {
      const h = document.querySelector('.mt-view > .pane-head')
      return { title: Math.round(h.querySelector('.pane-title').getBoundingClientRect().width), name: h.querySelector('.mt-title')?.value || '', names: [...h.querySelectorAll('.seg button span')].filter((s) => s.offsetWidth > 0).length, over: h.scrollWidth > h.clientWidth + 1 }
    })
    await p.setViewportSize({ width: 1280, height: 900 })
    let h = await until(async () => { const x = await head(); return x.title >= 140 && x }, 5000)
    ok(!!h && /Kundengespräch/.test(h.name) && h.names === 0 && !h.over, 'German at 1280 px: the views as icons, the meeting\'s name kept in the header', h || await head())
    await shot(p, `${tag}edges-header-de-1280`)
    await p.setViewportSize({ width: 1700, height: 900 })
    h = await until(async () => { const x = await head(); return x.names > 0 && x }, 5000)
    ok(!!h && h.title >= 140 && !h.over, 'and at 1700 px, the views\' names again, with the name', h || await head())
    ok(withoutCutOff(errors).length === 0, 'German: no page errors', errors)
    await ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  for (const r of held.splice(0)) r.destroy()
  proxy.close()
  kit.stop(); model.stop()
}
process.exit(done().fail ? 1 : 0)
