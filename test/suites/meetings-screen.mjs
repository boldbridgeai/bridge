// Watch a screen while a meeting records, when it can't be watched: why, every way, and what to do
// (meetings-ui had it, and with it came close to the five minutes a test is given). The picker's
// answer stood in for as each browser and Electron give it, the desktop app's reason for its no,
// Picking a screen… and Cancel, the floating card's Watch a screen, and macOS's own picker as
// Electron 45 has it, with each try's line in the server's log. In Chromium and WebKit.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startModel, checks, until, browser, page, shot, withoutCutOff, noServiceWorker } from '../lib/harness.mjs'

const { ok, skip, done } = checks('meetings-screen')
const kit = await startKit('meetings-screen')
const model = await startModel('meetings-screen')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const api = kit.api

// The screen asked for, stood in for in the page (a canvas, or a no as Chromium, WebKit and Electron
// give one). tone: WebKit's mic is a tone.
function screenStandIn(tone) {
  // On the prototype: WebKit doesn't keep one set on navigator.mediaDevices.
  const md = window.MediaDevices?.prototype
  if (!md) return
  if (tone) md.getUserMedia = async () => { const ac = new AudioContext(); const o = ac.createOscillator(); const d = ac.createMediaStreamDestination(); o.connect(d); o.start(); return d.stream }
  // __screenAsks: asks made; __screenStarted: asks that got past the ones before them (below).
  window.__screenAsks = 0
  window.__screenStarted = 0
  window.__screenFail = []
  const canvas = () => {
    const cv = document.createElement('canvas')
    cv.width = 640
    cv.height = 360
    const x = cv.getContext('2d')
    const draw = () => { x.fillStyle = '#fff'; x.fillRect(0, 0, 640, 360); x.fillStyle = '#123'; x.font = '36px sans-serif'; x.fillText('Quarterly numbers', 40, 180) }
    draw()
    setInterval(draw, 500)
    return cv.captureStream(4)
  }
  // A screen that never sends a frame (frames only when asked for, and none is).
  const dead = () => document.createElement('canvas').captureStream(0)
  // macOS's own picker as Electron 45 has it on macOS 15 and later (window.__picker: on): the
  // app's handler isn't asked, so it has no why to give; each ask waits on the picker, a pick
  // (__pickerPick) answers every ask still waiting (Electron's picker devices all hear it), and
  // closing it (__pickerClose) answers none. __pickerDead: the screen picked sends nothing;
  // __pickerDeny: the next ask turned down as nothing picked (NotAllowedError).
  // __pickerTimeout (ms, 0: none): Chromium's 10 seconds for a capture to start
  // (VideoCaptureImpl::kCaptureStartTimeout), which Electron 45's picker spends waiting for the
  // pick: an ask still waiting then is turned down as AbortError "Timeout starting video
  // source" (__pickerTimedOut counts them), and a pick made while no ask waits goes nowhere.
  window.__pickerAsks = []
  window.__pickerGiven = []
  window.__pickerTimeout = 0
  window.__pickerTimedOut = 0
  window.__pickerPick = () => { const asks = window.__pickerAsks.splice(0); for (const x of asks) { const s = window.__pickerDead ? dead() : canvas(); window.__pickerGiven.push(s); x.resolve(s) } return asks.length }
  window.__pickerClose = () => {}
  // A no as the browser gives it ({ name, message }), or { hang }: no answer until __screenGive()
  // (the picker up), or until the desktop app ends it (__screenHung: its no).
  const one = () => {
    window.__screenStarted++
    if (window.__picker) {
      return new Promise((resolve, reject) => {
        if (window.__pickerDeny) { window.__pickerDeny = false; reject(new DOMException('Permission denied', 'NotAllowedError')); return }
        const x = { resolve }
        window.__pickerAsks.push(x)
        if (window.__pickerTimeout) setTimeout(() => { const i = window.__pickerAsks.indexOf(x); if (i < 0) return; window.__pickerAsks.splice(i, 1); window.__pickerTimedOut++; reject(new DOMException('Timeout starting video source', 'AbortError')) }, window.__pickerTimeout)
      })
    }
    const f = window.__screenFail.shift()
    if (f?.hang) return new Promise((resolve, reject) => { window.__screenGive = () => { window.__screenHung = null; window.__given = canvas(); resolve(window.__given) }; window.__screenHung = () => { window.__screenHung = null; reject(new DOMException('Invalid capture constraints', 'AbortError')) } })
    if (f) return Promise.reject(new DOMException(f.message, f.name))
    return Promise.resolve(canvas())
  }
  // Chromium takes a page's asks for a screen one at a time (user_media_client.cc, RequestQueue): an
  // ask made while one is open waits until that one ends, whatever it was for.
  let open = Promise.resolve()
  md.getDisplayMedia = function () {
    window.__screenAsks++
    const mine = open.then(one, one)
    open = mine.then(() => {}, () => {})
    return mine
  }
}

try {
  await api('/setup', { name: 'Tester' })
  await api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await api('/settings', { meetings: { engine: 'openai', model: 'openai:gpt-5', autoSummary: false } }, 'PATCH')

  // ---------- Watch a screen that can't be watched: why, every way, and what to do ----------
  // The picker's answer stood in for (a canvas, or a no as Chromium, WebKit and Electron give one),
  // and the desktop app's own reason for its no (bridgeApp.screenWhy: desktop/screenpick.js, which
  // screen-watch checks) with it. A click on Watch a screen always ends in a screen watched, the
  // picker up (saying where), or why not with what to do: on the button's line, on the meeting for a
  // click on the floating card, and on the card. WebKit's mic is a tone.
  {
    const sw = await page(b, kit.url, { store: { 'cc-rail-meetings': true }, before: async (c) => {
      // (No service worker, as in the desktop app: WebKit's test build doesn't route what one fetches.)
      await noServiceWorker(c)
      await c.route('**/api/calls/screen*', (r) => r.fulfill({ json: { allowed: false, started: new Date().toISOString(), picker: false } }))
      await c.addInitScript(screenStandIn, which === 'webkit')
    } })
    const q = sw.p
    const bar = q.locator('.mt-recbar')
    const why = bar.locator('.mt-screen-why')
    const shows = async (re, where = why) => !!(await until(async () => re.test((await where.innerText().catch(() => '')).trim()), 6000))
    const text = (where = why) => where.innerText().catch(() => '')
    // app: the desktop app stood in for ({ platform, why, picker }: its reason for the no, and whether
    // macOS's own picker answers: screenHow), or none (a browser).
    const setUp = (fail, app) => q.evaluate(({ fail, app }) => {
      window.__screenFail = fail ? [].concat(fail) : []
      if (app) window.bridgeApp = { desktop: true, platform: app.platform, screenWhy: async () => (app.why ? { why: app.why, ...(app.problem ? { problem: app.problem } : {}) } : null), screenHow: async () => ({ picker: !!app.picker, off: null, away: null, n: 0 }), restart: async () => true }
      else delete window.bridgeApp
    }, { fail, app })
    const click = async (fail, app = null) => { await setUp(fail, app); await bar.locator('button', { hasText: 'Watch a screen' }).click() }
    await q.waitForSelector('.rail-nav-row', { timeout: 15000 }).catch(() => {})
    await until(async () => { await q.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } }))); return q.locator('.mt-home').isVisible() }, 10000, 1000)
    await q.locator('.pane-head button', { hasText: 'Start recording' }).click()
    const R = await until(async () => (await api('/meetings')).meetings.find((x) => x.status === 'recording'), 15000)
    ok(!!R && !!(await until(() => bar.locator('button', { hasText: 'Watch a screen' }).isVisible(), 10000)), 'a meeting records, with Watch a screen', await text(bar))
    const ABORT = { name: 'AbortError', message: 'Invalid capture constraints' } // Electron's, whatever the app's no was for
    const DENIED = { name: 'NotAllowedError', message: 'Permission denied' }
    // (A Mac with a reason for its no is the app's own answer; with none, macOS 15's own picker.)
    const mac = (w, problem) => ({ platform: 'darwin', why: w, problem, picker: w == null })

    // A browser: the picker closed with nothing picked, and macOS not letting the browser see the screen.
    await click(DENIED)
    ok(await shows(/^Nothing was picked in the browser's picker\. Click Watch a screen to pick the window or tab being shared\.$/), "a browser's picker closed with nothing picked: said, not nothing", await text())
    await click({ name: 'NotAllowedError', message: 'Permission denied by system' })
    ok(await shows(/^macOS isn't letting this browser see the screen\. Turn on your browser under System Settings/), 'macOS not letting the browser see the screen: what to turn on', await text())

    // The desktop app on a Mac before macOS 15 (no picker of its own: the whole screen, which needs
    // Screen Recording): off, turned on since Bridge AI started, on and still no screen, a profile.
    await click(ABORT, mac('off'))
    ok(await shows(/^Screen Recording is off for Bridge AI\. Turn it on under System Settings › Privacy & Security › Screen & System Audio Recording, then watch a screen again\./) && await why.locator('button', { hasText: 'Open it' }).isVisible(), 'the desktop app on a Mac with Screen Recording off: says so, where to turn it on, and Open it', await text())
    await shot(q, `${tag}watch-screen-off`)
    await click(ABORT, mac('reopen'))
    ok(await shows(/^Screen Recording is on for Bridge AI, and macOS applies it once Bridge AI restarts\./) && await why.locator('button', { hasText: 'Restart Bridge AI' }).isVisible(), 'turned on since Bridge AI started: macOS applies it once it restarts, with Restart Bridge AI', await text())
    await why.locator('button', { hasText: 'Restart Bridge AI' }).click()
    ok(await shows(/Restarting stops this recording\./) && await why.locator('button', { hasText: 'Restart now' }).isVisible(), 'which says first that restarting stops the recording', await text())
    await why.locator('button', { hasText: 'Not now' }).click()
    await click(ABORT, mac('none'))
    ok(await shows(/^macOS lists no screen for Bridge AI to watch, though Screen Recording is on for it\. macOS can keep an answer that shows as on and doesn't take\./) && await why.locator('button', { hasText: 'Reset and ask again' }).count() === 0 && /remove Bridge AI from Screen Recording with −/.test(await text()), "on, and still no screen: an answer that doesn't take, with how to fix it in System Settings (Bridge AI never resets Screen Recording)", await text())
    await click(ABORT, mac('restricted'))
    ok(await shows(/^A profile on this Mac turns off Screen Recording for Bridge AI, so it can't watch a screen here\.$/), 'Screen Recording turned off by a profile: said', await text())
    await click(ABORT, mac('page'))
    ok(await shows(/^This window shows another of your computers\. Watch a screen from a Bridge AI window on this computer\.$/), "a window showing another computer: watch from one on this computer", await text())
    await click(ABORT, mac('frame'))
    ok(await shows(/^Watch a screen from Bridge AI's own window: this page is inside another one\.$/), 'a page inside another one: watch from its own window', await text())
    // macOS 15 and later: macOS's own picker, closed with nothing picked, or the screen not starting.
    await click(DENIED, mac(null))
    ok(await shows(/^Nothing was picked in macOS's picker\. Click Watch a screen to pick the window being shared\.$/), "macOS's picker closed with nothing picked: said", await text())
    // macOS's picker failing to open ("Could not start video source", the owner's card, 28 Dec): once
    // more by itself, then said in words with what to do, never the browser's own; Capture too on a call.
    const UNSTARTED = { name: 'NotReadableError', message: 'Could not start video source' }
    const asks0 = await q.evaluate(() => window.__screenAsks)
    await click([UNSTARTED, UNSTARTED], mac(null))
    ok(await shows(/^No screen came from macOS's picker: it was closed, or macOS couldn't open it\. Click Watch a screen to pick one\.$/) && (await q.evaluate(() => window.__screenAsks)) === asks0 + 2, "macOS's picker not opening, twice: said in plain words, and what to click", await text())
    ok(!!(await until(() => kit.log().split('\n').find((l) => /^Watch a screen #\d+ .*refused after [\d.]+ s, opened a second time as the first failed at once: NotReadableError: Could not start video source; said "No screen came/.test(l)), 6000)), "the browser's own words are in the log", kit.log().split('\n').filter((l) => /^Watch a screen #/.test(l)).slice(-2))
    await click(UNSTARTED, { platform: 'win32', why: null })
    ok(await shows(/^That screen or window couldn't be started\. Click Watch a screen to pick it again, or another one\.$/), "elsewhere, a screen that doesn't start: said, and what to click", await text())
    await click(UNSTARTED, mac(null))
    ok(!!(await until(() => bar.locator('button', { hasText: 'Stop watching the screen' }).isVisible(), 6000)) && (await why.count()) === 0, "macOS's picker not opening once: opened again by itself, and the screen picked is watched", await text(bar))
    await bar.locator('button', { hasText: 'Stop watching the screen' }).click()
    await until(() => bar.locator('button', { hasText: 'Watch a screen' }).isVisible(), 6000)
    await click({ name: 'InvalidStateError', message: 'getDisplayMedia() requires transient activation (user gesture).' }, mac(null))
    ok(await shows(/^Click Watch a screen here: the picker opens only from a click in this window\.$/), 'asked without a click: click it here', await text())
    // The desktop app's own answer (a Mac before macOS 15, or once Remote Screen has taken the
    // screen in this run; Windows) has no picker: a no without its reason is never said as nothing
    // picked, nor a capture that didn't start in time as macOS's picker not giving one. Its own
    // reasons: the screens not listed in time, and the screen locked.
    await click(DENIED, { platform: 'darwin', why: null, picker: false })
    ok(await shows(/^Bridge AI couldn't take the screen\. Click Watch a screen to try again\.$/), "the app's own answer turned down without its reason: not \"nothing was picked\" (no picker opened)", await text())
    await click({ name: 'AbortError', message: 'Timeout starting video source' }, { platform: 'darwin', why: null, picker: false })
    ok(await shows(/^The screen didn't start in time\. Click Watch a screen to try again\.$/), "and a screen that didn't start in time: not said as macOS's picker", await text())
    await click(ABORT, mac('slow', "macOS didn't list the screens within 8 seconds"))
    ok(await shows(/^macOS didn't list this computer's screens in time, so there was none to watch\. Click Watch a screen to try again\.$/), "macOS's list of screens not coming in time: said, with what to do", await text())
    await click(ABORT, mac('locked'))
    ok(await shows(/^The screen is locked, and no app can take it until it's unlocked\. Unlock it, then click Watch a screen\.$/), 'the screen locked when asked: said, with what to do', await text())
    // Windows and Linux: the whole screen, none listed, or listing them failing.
    await click(ABORT, { platform: 'win32', why: 'none' })
    ok(await shows(/^Bridge AI found no screen to watch on this computer\.$/), 'Windows with no screen listed: said', await text())
    await click(ABORT, { platform: 'linux', why: 'none' })
    ok(await shows(/^No screen to watch: none was picked in the system's dialog, or none was found\. Click Watch a screen to try again\.$/), "Linux with none (the system's dialog closed): said", await text())
    await click(ABORT, { platform: 'linux', why: 'error', problem: 'Failed to get sources.' })
    ok(await shows(/^Couldn't list this computer's screens: Failed to get sources\.$/), "listing the screens failed: said, with what it said", await text())

    // The picker up: Picking a screen…, where to pick, and Cancel; a screen picked after Cancel isn't kept.
    await click({ hang: true }, mac(null))
    const busy = bar.locator('button', { hasText: 'Picking a screen…' })
    ok(!!(await until(() => busy.isVisible(), 5000)) && (await busy.getAttribute('aria-disabled')) === 'true' && await shows(/^Pick the window or screen to watch in macOS's picker\. Cancel$/, bar.locator('.mt-picking')), "while macOS's picker is up: Picking a screen…, where to pick, and Cancel", await text(bar))
    await shot(q, `${tag}watch-screen-picking`)
    await bar.locator('.mt-picking button', { hasText: 'Cancel' }).click()
    ok(!!(await until(() => bar.locator('button', { hasText: 'Watch a screen' }).isVisible(), 4000)), 'Cancel: Watch a screen again')
    await q.evaluate(() => window.__screenGive())
    ok(!!(await until(() => q.evaluate(() => window.__given?.getVideoTracks()[0]?.readyState === 'ended'), 4000)) && (await bar.locator('button', { hasText: 'Capture' }).count()) === 0, 'a screen picked after Cancel is let go, not watched')

    // From the floating card (the desktop app sends the click to the window recording): why, on the
    // meeting with what to do, and to the card; the picker wanting a click in this window: it's
    // brought to the front (done says so to the app) and says to click there.
    await q.evaluate(() => { window.__card = []; const ch = new BroadcastChannel('bridge-meetings'); ch.onmessage = (e) => { if (e.data?.type === 'error') window.__card.push(e.data.text) } })
    const fromCard = () => q.evaluate(() => new Promise((done) => window.dispatchEvent(new CustomEvent('bridge-watch-screen', { detail: { done } }))))
    const note = bar.locator('.mt-screen-note')
    await setUp(ABORT, mac('off'))
    const d1 = await fromCard()
    ok(d1 === null && await shows(/^Screen Recording is off for Bridge AI\./, note) && await note.locator('button', { hasText: 'Open it' }).isVisible() && !!(await until(() => q.evaluate(() => window.__card.some((x) => /^Screen Recording is off for Bridge AI\./.test(x))), 3000)), "Watch screen on the floating card: why on the meeting, with Open it, and on the card", { note: await text(note), card: await q.evaluate(() => window.__card) })
    await setUp({ name: 'InvalidStateError', message: 'getDisplayMedia() requires transient activation (user gesture).' }, mac(null))
    const d2 = await fromCard()
    ok(d2?.focus === true && await shows(/^Click Watch a screen here: the picker opens only from a click in this window\./, note) && !!(await until(() => q.evaluate(() => window.__card.includes('Click Watch a screen in the Bridge AI window: the picker opens only from a click there.')), 3000)), "the picker wanting a click here: this window to the front, Click Watch a screen here, and the card says so", { d2, note: await text(note), card: await q.evaluate(() => window.__card) })
    await note.locator('button', { hasText: 'OK' }).click()

    // The card itself: what the window says, Picking… while the picker is up, and a click no window
    // answers said too.
    const card = await sw.ctx.newPage()
    card.on('pageerror', (e) => sw.errors.push(`card: ${e.message}`))
    await card.addInitScript(() => { window.bridgeApp = { floatWatch: async () => { window.__asked = (window.__asked || 0) + 1; return true } } })
    await card.setViewportSize({ width: 360, height: 520 })
    await card.goto(`${kit.url}/?float=1`)
    await card.waitForSelector('.float-card', { timeout: 10000 }).catch(() => {})
    await card.hover('.float-card .fc-head')
    const chip = card.locator('.fc-modes button.fc-watch', { hasText: 'Watch a screen' })
    ok(!!(await until(() => chip.isVisible(), 10000)), "the card's Watch a screen, by the name the messages use")
    // Closed under the pointer (its window hidden for a moment, or its meeting heard of only now): no
    // enter comes for a pointer already on it, so its next move opens it.
    await card.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; document.dispatchEvent(new Event('visibilitychange')) })
    ok(!!(await until(async () => await card.locator('.float-card.slim').count() === 1, 3000, 50)), 'hidden for a moment: the card is its slim bar')
    await card.hover('.float-card .fc-head', { position: { x: 12, y: 8 } })
    ok(!!(await until(() => chip.isVisible(), 5000)), 'the pointer still on it moves: it opens again, without leaving it first')
    const cardErr = card.locator('.float-card > .error-text')
    await chip.click()
    ok(!!(await until(async () => /^The window recording this meeting didn't answer\. Open the meeting and click Watch a screen there\.$/.test(await cardErr.innerText().catch(() => '')), 9000)), "a click on the card that no window answers: said on the card, not nothing", await cardErr.innerText().catch(() => ''))
    await setUp(ABORT, mac('off'))
    await chip.click()
    await fromCard()
    ok(!!(await until(async () => /^Screen Recording is off for Bridge AI\./.test(await cardErr.innerText().catch(() => '')), 5000)), "the window's why, on the card", await cardErr.innerText().catch(() => ''))
    await setUp({ hang: true }, mac(null))
    await chip.click()
    const card3 = fromCard()
    ok(!!(await until(() => card.locator('.fc-modes .fc-chip', { hasText: 'Picking…' }).isVisible(), 5000)), "the card while macOS's picker is up: Picking…")
    await q.evaluate(() => window.__screenGive())
    await card3
    ok(!!(await until(() => card.locator('.fc-modes[data-state="screen"] button.fc-watch.on', { hasText: 'Watching' }).isVisible(), 6000)) && (await cardErr.count()) === 0, 'and once a screen is picked, Watching', await card.locator('.float-card').innerText({ timeout: 1000 }).catch(() => ''))

    // ---------- macOS's own picker, as Electron 45 has it on macOS 15 and later ----------
    // The app's handler isn't asked there (desktop/screenpick.js install: screen-watch), so it has
    // no why to give: the screen comes back only as getDisplayMedia's answer, a picker closed with
    // nothing picked says nothing, and Chromium times the capture out while the picker is up (the
    // owner's case, below). From the card: Picking…, with Cancel there too, not Picking
    // for ever (the card had no way out). Asked again while the first ask is still open: Chromium
    // takes a page's asks one at a time, so a second would wait behind it and open nothing; the
    // first is taken over instead, and what's picked in it is watched, with its pictures. A picker
    // that never answers is
    // said on the meeting and the card after a while, with Watch a screen there again, and a pick
    // that comes after is still watched; a screen picked that sends nothing is said. Each try is a
    // line in the server's log: from where, how, and how it went.
    const lines = () => kit.log().split('\n').filter((l) => /^Watch a screen #/.test(l))
    const logged = (re, ms = 8000) => until(() => lines().find((l) => re.test(l)), ms)
    // Pictures sent to the meeting (kept or not: the server keeps one only when its words are new).
    let sent = 0
    q.on('request', (r) => { if (r.method() === 'POST' && /\/api\/meetings\/[^/]+\/captures/.test(r.url())) sent++ })
    await bar.locator('button', { hasText: 'Stop watching the screen' }).click()
    await q.evaluate(() => {
      window.__picker = true
      window.__pickerDead = false
      window.__bridgePickWait = 3000
      window.__bridgeLookWait = 20000
      window.bridgeApp = { desktop: true, platform: 'darwin', screenWhy: async () => null, screenHow: async () => ({ picker: true, off: null }), restart: async () => true }
    })
    const picking = card.locator('.fc-modes .fc-chip', { hasText: 'Picking…' })
    const cardCancel = card.locator('.fc-modes .fc-chip', { hasText: 'Cancel' })
    await until(() => chip.isVisible(), 5000)
    await chip.click()
    const p1 = fromCard()
    ok(!!(await until(() => picking.isVisible(), 5000)) && await cardCancel.isVisible().catch(() => false), "macOS's picker up, from the card: Picking…, and Cancel beside it", await card.locator('.fc-modes').innerText().catch(() => ''))
    await shot(card, `${tag}watch-screen-card-picking`)
    await q.evaluate(() => window.__pickerClose())
    await cardCancel.click()
    ok(!!(await until(() => chip.isVisible(), 5000)) && !!(await until(() => bar.locator('button', { hasText: 'Watch a screen' }).isVisible(), 5000)), 'the picker closed with nothing picked (it never answers): Cancel on the card, and Watch screen there and on the meeting again', await card.locator('.fc-modes').innerText().catch(() => ''))
    ok(!!(await logged(/from the floating card via macOS's picker: cancelled after [\d.]+ s, nothing picked$/)), "the try's line in the server's log: cancelled", lines().slice(-3))
    const asksBefore = await q.evaluate(() => window.__screenAsks)
    await chip.click()
    const p2 = fromCard()
    ok(!!(await until(() => picking.isVisible(), 5000)) && (await q.evaluate(() => window.__screenAsks)) === asksBefore, "asked again from the card: Picking…, taking over the ask still open (none queued behind it)", await q.evaluate(() => window.__screenAsks))
    const sentBefore = sent
    const answered = await q.evaluate(() => window.__pickerPick())
    await Promise.all([p1, p2])
    ok(answered === 1 && !!(await until(() => card.locator('.fc-modes[data-state="screen"] button.fc-watch.on', { hasText: 'Watching' }).isVisible(), 6000)) && (await q.evaluate(() => window.__pickerGiven[0].getVideoTracks()[0].readyState)) === 'live', 'picked: watched', await q.evaluate(() => window.__pickerGiven.map((s) => s.getVideoTracks()[0].readyState)))
    // (The first picture waits for a few looks, two seconds apart: changes.js WARM.)
    const first = await logged(/from the floating card via macOS's picker \(taking over the ask still open from #\d+\): picked a [^;]* after [\d.]+ s; first look [\d.]+ s later, first picture [\d.]+ s later$/, 25000)
    ok(!!first && !!(await until(() => sent > sentBefore, 5000)), "its pictures come, sent to the meeting, and its line says it took over the ask still open, and when its first look and first picture came", { line: first, sent, lines: lines().slice(-3) })
    // The owner's case (20 Nov, a Teams call): a screen picked after Chromium's 10 seconds for a
    // capture to start (1.5 s here). Electron 45's picker is up while the capture starts, so the ask
    // is turned down as AbortError "Timeout starting video source" before the pick: it was said as
    // "Nothing was picked in macOS's picker", and the pick went nowhere. Now it's asked again, and
    // the pick is watched.
    await bar.locator('button', { hasText: 'Stop watching the screen' }).click()
    await q.evaluate(() => { window.__pickerTimeout = 1500; window.__pickerTimedOut = 0; window.__bridgeReaskMs = 300; window.__bridgePickWait = 8000 })
    await bar.locator('button', { hasText: 'Watch a screen' }).click()
    ok(!!(await until(() => q.evaluate(() => window.__pickerTimedOut >= 1 && window.__pickerAsks.length === 1), 6000)) && !/Nothing was picked/.test(await bar.innerText().catch(() => '')) && await bar.locator('button', { hasText: 'Picking a screen…' }).isVisible(), "the pick slower than a capture's time to start: the ask that timed out isn't said as nothing picked, and the screen is asked for again, the picker up", { bar: await text(bar), timedOut: await q.evaluate(() => window.__pickerTimedOut) })
    await q.evaluate(() => window.__pickerPick())
    ok(!!(await until(() => bar.locator('button', { hasText: 'Capture' }).isVisible(), 6000)) && !/Nothing was picked/.test(await bar.innerText().catch(() => '')), 'picked after it: watched, not "Nothing was picked in macOS\'s picker"', await text(bar))
    await bar.locator('button', { hasText: 'Stop watching the screen' }).click()
    ok(!!(await logged(/from the recording bar via macOS's picker: picked a [^;]* after [\d.]+ s, asked again [1-9]\d* times? as Chromium's 10 s to start ran out; stopped/)), 'and in the log: picked, asked again as the time to start ran out', lines().slice(-2))
    await q.evaluate(() => { window.__pickerTimeout = 0; window.__bridgePickWait = 3000 })
    // Nothing from the picker for a while (closed, or out of sight): said, Watch a screen again.
    await bar.locator('button', { hasText: 'Watch a screen' }).click()
    ok(!!(await until(() => bar.locator('button', { hasText: 'Picking a screen…' }).isVisible(), 2500)), 'Watch a screen on the meeting: Picking a screen…')
    ok(await shows(/^macOS's picker hasn't given a screen\. If it closed or you can't see it, click Watch a screen to open it again\./, note) && await bar.locator('button', { hasText: 'Watch a screen' }).isVisible() && !!(await until(async () => /^macOS's picker hasn't given a screen\./.test(await cardErr.innerText().catch(() => '')), 5000)), "a picker that doesn't answer: said on the meeting and the card, with Watch a screen there again, not Picking for ever", await text(bar))
    ok(!!(await logged(/from the recording bar via macOS's picker: no answer from the picker after [\d.]+ s/)), 'and in the log: no answer', lines().slice(-2))
    // A pick that comes after: still watched, and what was said goes.
    await q.evaluate(() => window.__pickerPick())
    ok(!!(await until(() => bar.locator('button', { hasText: 'Capture' }).isVisible(), 6000)) && !!(await until(async () => (await note.count()) === 0 && (await cardErr.count()) === 0, 4000)), 'picked after all: watched, and what the meeting and the card said gone', await text(bar))
    // A screen picked that sends nothing at all: said, with what to do.
    await bar.locator('button', { hasText: 'Stop watching the screen' }).click()
    ok(!!(await logged(/from the recording bar via macOS's picker \(a later line\): picked a [^;]* after [\d.]+ s; stopped/)), 'and in the log: picked, after its no-answer line (stopped before its first picture)', lines().slice(-2))
    // (WebKit's canvas stream sends a first frame even when asked for none: Chromium's stands in.)
    if (which === 'webkit') skip('a screen picked that sends nothing: said on the meeting, with what to do, and in the log', "WebKit's canvas stream always sends a first frame")
    else {
      await q.evaluate(() => { window.__pickerDead = true; window.__bridgeLookWait = 3000 })
      await bar.locator('button', { hasText: 'Watch a screen' }).click()
      await until(() => q.evaluate(() => window.__pickerAsks.length === 1), 4000)
      await q.evaluate(() => window.__pickerPick())
      ok(await shows(/^Nothing has come from .+ since it was picked\. Click Stop watching the screen, then Watch a screen to pick it again\./, note) && !!(await logged(/via macOS's picker: picked a [^;]* after [\d.]+ s; no look at it in [\d.]+ s: nothing came from it$/)), 'a screen picked that sends nothing: said on the meeting, with what to do, and in the log', { note: await text(note), lines: lines().slice(-2) })
      await bar.locator('button', { hasText: 'Stop watching the screen' }).click()
    }
    await q.evaluate(() => { window.__picker = false; window.__pickerDead = false })
    await click(null, mac(null))
    await until(() => bar.locator('button', { hasText: 'Stop watching the screen' }).isVisible(), 6000)
    await card.close()

    // Picked: watched, and nothing left saying why not.
    await bar.locator('button', { hasText: 'Stop watching the screen' }).click()
    const asks = await q.evaluate(() => window.__screenAsks)
    await click(null, null)
    ok(!!(await until(() => bar.locator('button', { hasText: 'Capture' }).isVisible(), 6000)) && (await why.count()) === 0 && (await note.count()) === 0 && (await q.evaluate(() => window.__screenAsks)) === asks + 1, 'a screen picked: watched, with Capture, and no why left', await text(bar))
    await bar.locator('button.danger-soft', { hasText: 'Stop' }).click()
    await until(async () => (await api(`/meetings/${R.id}`)).status !== 'recording', 10000)
    ok(withoutCutOff(sw.errors).length === 0, 'Watch a screen refused: no page errors', sw.errors)
    await sw.ctx.close()
  }

  // ---------- The screen locking, an ask never answered, another computer's window ----------
  // The owner's case (2 Dec): after the screen locked (a hot corner), and after switching to another
  // computer and back, Watch a screen did nothing and the meeting said macOS's picker hadn't given a
  // screen. Chromium takes a page's asks for a screen one at a time (the stand-in does too), so an
  // ask left open holds every later one; and macOS lets no app take a locked screen. The desktop app
  // on a Mac as it is from the start (its bridgeApp there before the page, as the preload puts it):
  // how a screen is asked for (__how: macOS's own picker, or the app's own answer, as once Remote
  // Screen has taken the screen), the screen locking or the computer sleeping (__goAway, as
  // desktop/main.js tells its pages), the app's reason for a no, for the ask that began when the page
  // says (since), and Cancel ending an ask the app is still answering (screenCancel). Every press of
  // Watch a screen opens the picker, or says why it can't; nothing picked is said only where a
  // picker opened.
  {
    const lk = await page(b, kit.url, { store: { 'cc-rail-meetings': true }, before: async (c) => {
      await noServiceWorker(c)
      await c.route('**/api/calls/screen*', (r) => r.fulfill({ json: { allowed: false, started: new Date().toISOString(), picker: false } }))
      await c.addInitScript(screenStandIn, which === 'webkit')
      await c.addInitScript(() => {
        window.__how = { picker: true, away: null, n: 0 }
        window.__awayFns = []
        window.__cancels = 0
        window.__why = null // the app's last no: { why, at }
        window.__goAway = (away) => { if (away && !window.__how.away) window.__how.n++; window.__how.away = away; for (const f of window.__awayFns) f({ away, n: window.__how.n }) }
        window.bridgeApp = {
          desktop: true,
          platform: 'darwin',
          screenHow: async () => ({ picker: window.__how.picker, off: window.__how.picker ? null : 'remote', away: window.__how.away, n: window.__how.n }),
          screenWhy: async (since) => { const w = window.__why; window.__why = null; return w && w.at >= since ? { why: w.why } : null },
          screenCancel: async () => { window.__cancels++; if (!window.__screenHung) return false; window.__screenHung(); return true },
          onScreenAway: (fn) => { window.__awayFns.push(fn); return () => { window.__awayFns = window.__awayFns.filter((f) => f !== fn) } },
          restart: async () => true,
        }
      })
    } })
    const q = lk.p
    const bar = q.locator('.mt-recbar')
    const why = bar.locator('.mt-screen-why')
    const note = bar.locator('.mt-screen-note')
    const text = (where = why) => where.innerText().catch(() => '')
    const shows = async (re, where = why) => !!(await until(async () => re.test((await where.innerText().catch(() => '')).trim()), 8000))
    const watchBtn = bar.locator('button', { hasText: 'Watch a screen' })
    const busy = (label = 'Picking a screen…') => bar.locator('button', { hasText: label })
    const stopWatching = () => bar.locator('button', { hasText: 'Stop watching the screen' }).click()
    const lines = () => kit.log().split('\n').filter((l) => /^Watch a screen #/.test(l))
    const logged = (re, ms = 8000) => until(() => lines().find((l) => re.test(l)), ms)
    const ev = (f) => q.evaluate(f)
    await q.waitForSelector('.rail-nav-row', { timeout: 15000 }).catch(() => {})
    await until(async () => { await q.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } }))); return q.locator('.mt-home').isVisible() }, 10000, 1000)
    await q.locator('.pane-head button', { hasText: 'Start recording' }).click()
    const R = await until(async () => (await api('/meetings')).meetings.find((x) => x.status === 'recording'), 15000)
    ok(!!R && !!(await until(() => watchBtn.isVisible(), 10000)), 'the desktop app on a Mac: a meeting records, with Watch a screen', await text(bar))
    await ev(() => { window.__picker = true; window.__pickerTimeout = 2500; window.__pickerTimedOut = 0; window.__bridgeReaskMs = 200; window.__bridgePickWait = 10000 })

    // Pressed while the screen is locked: said, and no picker opened into it.
    await ev(() => window.__goAway('locked'))
    let asks = await ev(() => window.__screenAsks)
    await watchBtn.click()
    ok(await shows(/^The screen is locked, and no app can take it until it's unlocked\. Unlock it, then click Watch a screen\.$/) && (await ev(() => window.__screenAsks)) === asks, "Watch a screen while the screen is locked: the picker can't open, said so, with what to do, and nothing asked", { text: await text(), asks: await ev(() => window.__screenAsks) })
    await ev(() => window.__goAway(null))

    // The screen locks while macOS's picker is open, and nothing is picked before Chromium's time for
    // the capture to start runs out: not asked again into the locked screen, and said as that.
    let started = await ev(() => window.__screenStarted)
    await watchBtn.click()
    ok(!!(await until(() => busy().isVisible(), 5000)) && !!(await until(() => ev(() => window.__pickerAsks.length === 1), 3000)), "macOS's picker open: Picking a screen…")
    await ev(() => window.__goAway('locked'))
    ok(await shows(/^The screen locked while macOS's picker was open, so nothing was picked\. Click Watch a screen to open it again\.$/) && (await ev(() => window.__screenStarted)) === started + 1 && await watchBtn.isVisible(), "the screen locking while macOS's picker is open: not asked again into it, said as that (not as the picker not giving a screen), with Watch a screen again", { text: await text(), started: await ev(() => window.__screenStarted) - started })
    ok(!!(await logged(/via macOS's picker: refused after [\d.]+ s: AbortError: Timeout starting video source; said "The screen locked while macOS's picker was open[^"]*"; the screen locked while it waited$/)), 'its line in the log: the screen locked while it waited', lines().slice(-2))
    // Unlocked: the next press opens the picker again, and what's picked is watched.
    await ev(() => window.__goAway(null))
    await watchBtn.click()
    ok(!!(await until(() => ev(() => window.__pickerAsks.length === 1), 4000)) && (await ev(() => window.__screenStarted)) === started + 2, "unlocked: Watch a screen opens macOS's picker again")
    await ev(() => window.__pickerPick())
    ok(!!(await until(() => bar.locator('button', { hasText: 'Capture' }).isVisible(), 6000)), "and what's picked in it is watched", await text(bar))
    await stopWatching()

    // An ask that never gets an answer: the desktop app's own answer (__how.picker off, as once
    // Remote Screen has taken the screen), its list of screens not coming. Nothing is said about a
    // picker, as none opens.
    await ev(() => { window.__picker = false; window.__how.picker = false; window.__screenFail = [{ hang: true }]; window.__bridgePickWait = 2000 })
    await watchBtn.click()
    ok(!!(await until(() => busy('Taking the screen…').isVisible(), 5000)) && await shows(/^Bridge AI is taking the main screen\. Cancel$/, bar.locator('.mt-picking')), "the app's own answer: Taking the screen…, Bridge AI is taking the main screen, and Cancel (no picker to pick in)", await text(bar))
    ok(await shows(/^The screen hasn't come yet\. Click Watch a screen to try again\./, note) && await watchBtn.isVisible() && !/picker/.test(await text(note)), "no answer for a while: said, not as a picker's, with Watch a screen again", await text(note))
    // Pressed again: the ask still open is taken over (one asked now would wait behind it, opening
    // nothing), and Cancel ends it in the app, so the press after that is answered.
    asks = await ev(() => window.__screenAsks)
    await watchBtn.click()
    ok(!!(await until(() => busy('Taking the screen…').isVisible(), 5000)) && (await ev(() => window.__screenAsks)) === asks, 'pressed again: the ask still open taken over, none queued behind it', await ev(() => window.__screenAsks) - asks)
    await bar.locator('.mt-picking button', { hasText: 'Cancel' }).click()
    ok(!!(await until(() => ev(() => window.__cancels === 1 && !window.__screenHung), 4000)) && await watchBtn.isVisible(), 'Cancel: the app told, and the ask it was still answering ended', await ev(() => window.__cancels))
    started = await ev(() => window.__screenStarted)
    await watchBtn.click()
    ok(!!(await until(() => bar.locator('button', { hasText: 'Capture' }).isVisible(), 6000)) && (await ev(() => window.__screenStarted)) === started + 1, 'and the next press is answered: the screen watched', await text(bar))
    ok(!!(await logged(/via the app's own answer \(macOS's picker off for this run: remote\) \(taking over the ask still open from #\d+\): cancelled after/)), "the log: the try that took over the open ask, then cancelled", lines().slice(-3))
    await stopWatching()
    // The computer sleeping while the app takes the screen: the app ends that ask (desktop/main.js),
    // and it's said as that.
    await ev(() => { window.__screenFail = [{ hang: true }] })
    await watchBtn.click()
    await until(() => ev(() => !!window.__screenHung), 4000)
    await ev(() => { window.__goAway('asleep'); window.__why = { why: 'locked', at: Date.now() }; window.__screenHung() })
    ok(await shows(/^The computer went to sleep before Bridge AI could take the screen\. Click Watch a screen to try again\.$/), 'the computer going to sleep while the screen was being taken: said as that', await text())
    await ev(() => window.__goAway(null))

    // The window showing another of your computers (while recording, a window of its own) and back,
    // with macOS's picker still open: Cancel, then Watch a screen takes over that ask, and what's
    // picked is watched. The app's reason for a no from before this ask (from that other page, in
    // the same window) isn't given for it: nothing picked is said as that.
    await ev(() => { window.__picker = true; window.__how.picker = true; window.__pickerTimeout = 0; window.__bridgePickWait = 60000 })
    await watchBtn.click()
    ok(!!(await until(() => ev(() => window.__pickerAsks.length === 1), 4000)) && !!(await until(() => busy().isVisible(), 3000)), "macOS's picker open")
    const other = await lk.ctx.newPage()
    await other.goto('about:blank')
    await other.bringToFront()
    await q.bringToFront()
    await other.close()
    ok(await busy().isVisible() && await bar.locator('.mt-picking button', { hasText: 'Cancel' }).isVisible(), 'back from the other window: still Picking a screen…, with Cancel')
    await bar.locator('.mt-picking button', { hasText: 'Cancel' }).click()
    await until(() => watchBtn.isVisible(), 4000)
    asks = await ev(() => window.__screenAsks)
    await watchBtn.click()
    ok(!!(await until(() => busy().isVisible(), 5000)) && (await ev(() => window.__screenAsks)) === asks && (await ev(() => window.__pickerAsks.length)) === 1, "Watch a screen again: the picker's ask still open taken over (one asked now would open nothing until it ends)")
    await ev(() => window.__pickerPick())
    ok(!!(await until(() => bar.locator('button', { hasText: 'Capture' }).isVisible(), 6000)), 'picked: watched', await text(bar))
    await stopWatching()
    await ev(() => { window.__why = { why: 'page', at: Date.now() - 60_000 }; window.__pickerDeny = true })
    await watchBtn.click()
    ok(await shows(/^Nothing was picked in macOS's picker\. Click Watch a screen to pick the window being shared\.$/), "nothing picked in macOS's picker: said as that, not the reason left from another page", await text())

    await bar.locator('button.danger-soft', { hasText: 'Stop' }).click()
    await until(async () => (await api(`/meetings/${R.id}`)).status !== 'recording', 10000)
    ok(withoutCutOff(lk.errors).length === 0, 'the screen locking, an ask never answered, another window: no page errors', lk.errors)
    await lk.ctx.close()
  }

  // ---------- Capture on a Teams call: never nothing, and each click a line in the log ----------
  // The owner's Teams call (19 Dec): macOS's picker gave Teams' small call window, then nothing for a
  // minute, and Capture kept little or nothing, with no line in either log. Now, with no screen
  // watched, Capture on a call on a Mac takes the call app's own window, which the desktop app finds
  // (bridgeApp.callShot stood in for: desktop/callshot.js, which screen-watch checks), on the
  // recording bar and the floating card; why it can't is said in one line with what to do; the card
  // shows each picture kept for a few seconds with Undo; it's offered only while the app is on a call
  // now; a card click that no window answers is said there; and every click, kept or not, writes one
  // line in the server's log: where, what it took (never a window's title) and how it went.
  {
    // What the server says of the call (calls.js, as callwatch hears an app take the mic): the app on
    // the meeting, and whether it's on a call now.
    const call = { app: 'Teams', on: true, browser: false }
    const cs = await page(b, kit.url, { store: { 'cc-rail-meetings': true }, before: async (c) => {
      await noServiceWorker(c)
      await c.route('**/api/calls/screen*', (r) => r.fulfill({ json: { allowed: false, started: new Date().toISOString(), picker: false } }))
      // (A poll still under way as the page closes ends with it: nothing to answer then.)
      await c.route(/\/api\/calls(\?|$)/, async (r) => {
        try {
          const res = await r.fetch()
          const j = await res.json().catch(() => ({}))
          if (j?.recording) j.recording.callApps = [call.app]
          j.calls = call.on ? [{ app: call.app, since: new Date().toISOString(), browser: call.browser }] : []
          await r.fulfill({ response: res, json: j })
        } catch { await r.abort().catch(() => {}) }
      })
      await c.addInitScript(screenStandIn, which === 'webkit')
      await c.addInitScript(() => {
        // Teams' meeting window as bridgecapture takes it (a PNG): a dark stage with a slide on it.
        const teams = async () => {
          const cv = document.createElement('canvas')
          cv.width = 1280
          cv.height = 800
          const x = cv.getContext('2d')
          x.fillStyle = '#1f1f1f'; x.fillRect(0, 0, 1280, 800)
          x.fillStyle = '#fff'; x.fillRect(110, 100, 880, 540)
          x.fillStyle = '#123'; x.font = '44px sans-serif'; x.fillText('Quarterly numbers', 180, 280)
          const blob = await new Promise((r) => cv.toBlob(r, 'image/png'))
          return { png: new Uint8Array(await blob.arrayBuffer()), app: 'Teams', w: 1280, h: 800 }
        }
        window.__shotAsked = []
        window.__shotAnswer = 'png'
        window.bridgeApp = {
          desktop: true,
          platform: 'darwin',
          screenHow: async () => ({ picker: false, off: null, away: null, n: 0 }),
          screenWhy: async () => null,
          restart: async () => true,
          callShot: async (o) => {
            window.__shotAsked.push(o)
            const a = window.__shotAnswer
            if (a === 'hang') return new Promise(() => {})
            return a === 'png' ? teams() : a
          },
        }
      })
    } })
    const q = cs.p
    const bar = q.locator('.mt-recbar')
    const why = bar.locator('.mt-screen-why')
    const text = (where = why) => where.innerText().catch(() => '')
    const shows = async (re, where = why) => !!(await until(async () => re.test((await where.innerText().catch(() => '')).trim()), 8000))
    const lines = () => kit.log().split('\n').filter((l) => /^Capture /.test(l))
    const logged = (re, ms = 8000) => until(() => lines().find((l) => re.test(l)), ms)
    const caps = async () => (await api(`/meetings/${R.id}`)).captures || []
    await q.waitForSelector('.rail-nav-row', { timeout: 15000 }).catch(() => {})
    await until(async () => { await q.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } }))); return q.locator('.mt-home').isVisible() }, 10000, 1000)
    await q.locator('.pane-head button', { hasText: 'Start recording' }).click()
    const R = await until(async () => (await api('/meetings')).meetings.find((x) => x.status === 'recording'), 15000)
    const shotBtn = bar.locator('button.mt-call-shot')
    ok(!!R && !!(await until(() => shotBtn.isVisible(), 10000)) && await bar.locator('button', { hasText: 'Watch a screen' }).isVisible(), 'on a Teams call on a Mac, with no screen watched: Capture beside Watch a screen', await text(bar))
    await shotBtn.click()
    const kept = await until(async () => { const c = await caps(); return c.length === 1 && c[0] }, 10000)
    const asked = await q.evaluate(() => window.__shotAsked)
    ok(!!kept && kept.kind === 'screen' && kept.source === 'Teams' && asked.length === 1 && asked[0].app === 'Teams' && asked[0].window == null && !!(await until(async () => /Capture · 1/.test(await shotBtn.innerText().catch(() => '')), 5000)), "Capture: Teams' window taken by the app (no picker), kept as a picture of the screen, and counted", { kept, asked, btn: await shotBtn.innerText().catch(() => '') })
    ok(!!(await logged(new RegExp(`^Capture #1 for meeting ${R.id} from the recording bar: Teams's own window, found by the app \\(1280x800\\): kept a picture after [\\d.]+ s$`))), "its line in the server's log: where, what was found and its size, kept", lines().slice(-3))
    await q.evaluate(() => { window.__shotAnswer = { error: 'no-window', why: 'Teams has no window open on the screen.' } })
    await shotBtn.click()
    ok(await shows(/^Teams has no window open on the screen to take\. Open its meeting window \(not minimized\), then click Capture again, or Watch a screen and pick it\.$/), 'Teams with no window on screen: said in one line, with what to do, not nothing', await text())
    ok(!!(await logged(/^Capture #2 for meeting [\w-]+ from the recording bar: Teams's own window, found by the app: not taken after [\d.]+ s \(no-window\): Teams has no window open on the screen\.; said "Teams has no window open on the screen to take\./)), 'and its line in the log: not taken, why, and what was said', lines().slice(-3))
    await q.evaluate(() => { window.__shotAnswer = { error: 'not-allowed', why: 'Screen Recording is off for Bridge AI.' } })
    await shotBtn.click()
    ok(await shows(/^Screen Recording is off for Bridge AI, so it can't take Teams's window\./) && await why.locator('button', { hasText: 'Open it' }).isVisible(), 'Screen Recording off: said, with Open it', await text())
    // One at a time (main.js: a click while one is being taken).
    await q.evaluate(() => { window.__shotAnswer = { error: 'busy', why: 'Capture is already taking a picture.' } })
    await shotBtn.click()
    ok(await shows(/^Already taking a picture\.$/), 'a click while a picture is being taken: Already taking a picture', await text())

    // The call over (the meeting records on; Teams' windows left are its chats): no Capture of them.
    call.on = false
    ok(!!(await until(async () => !(await shotBtn.isVisible()), 10000)) && await bar.locator('button', { hasText: 'Watch a screen' }).isVisible(), "Teams' call over, the meeting still recording: no Capture of Teams' windows, Watch a screen still there", await text(bar))
    // A call in a browser, with the call's window not watched by itself (Settings › Meetings & Voice ›
    // Screen, off as it comes): the server hasn't picked its window, so Capture says what's needed.
    await api('/settings', { meetings: { screenWatch: false } }, 'PATCH')
    Object.assign(call, { app: 'Chrome', on: true, browser: true })
    const askedBefore = (await q.evaluate(() => window.__shotAsked)).length
    ok(!!(await until(() => shotBtn.isVisible(), 10000)), 'a call in a browser: Capture', await text(bar))
    await shotBtn.click()
    ok(await shows(/^Capture for a call in a browser needs Settings › Meetings & Voice › Screen › Watch the call's window by itself on, so Bridge AI knows which window has the call\. Open$/) && await why.locator('button', { hasText: 'Open' }).isVisible() && (await q.evaluate(() => window.__shotAsked)).length === askedBefore, "a browser call with the call's window not watched: what to turn on, with Open, and nothing asked of the app", await text())
    ok(!!(await logged(/^Capture #\d+ for meeting [\w-]+ from the recording bar: Chrome's own window, found by the app: not taken after [\d.]+ s \(no-call-window\): Watch the call's window by itself is off; said "Capture for a call in a browser needs/)), 'and its line in the log', lines().slice(-3))
    Object.assign(call, { app: 'Teams', on: true, browser: false })
    await until(async () => /Capture/.test(await shotBtn.innerText().catch(() => '')) && (await shotBtn.getAttribute('title').catch(() => '') || '').includes('Teams'), 10000)

    // The floating card: Capture there too; the picture kept shown for a few seconds with Undo, which
    // takes it back out of the meeting (a wrong window is one click to undo).
    await q.evaluate(() => { window.__shotAnswer = 'png' })
    const card = await cs.ctx.newPage()
    card.on('pageerror', (e) => cs.errors.push(`card: ${e.message}`))
    await card.addInitScript(() => { window.bridgeApp = { platform: 'darwin', floatWatch: async () => true }; window.__bridgeCaptureWait = 4000 })
    await card.setViewportSize({ width: 360, height: 560 })
    await card.goto(`${kit.url}/?float=1`)
    await card.waitForSelector('.float-card', { timeout: 10000 }).catch(() => {})
    await card.hover('.float-card .fc-head')
    const chip = card.locator('.fc-modes .fc-capture')
    const cardErr = card.locator('.float-card > .error-text')
    const thumb = card.locator('.fc-shot')
    // (Hovered again while it waits: the card closes as the recording it shows first comes in, so a
    // hover before the card's first look at the calls is undone.)
    ok(!!(await until(async () => { if (!(await chip.isVisible())) await card.hover('.float-card .fc-head').catch(() => {}); return chip.isVisible() }, 10000)), 'the card on a Teams call: Capture beside Notes, sound and screen', await card.locator('.fc-modes').innerText().catch(() => ''))
    await chip.click()
    const two = await until(async () => { const c = await caps(); return c.length === 2 && c }, 10000)
    ok(!!two && !!(await until(() => thumb.isVisible(), 5000)) && await thumb.locator('img').isVisible() && await thumb.locator('button', { hasText: 'Undo' }).isVisible() && !!(await until(async () => /Capture · 2/.test(await chip.innerText().catch(() => '')), 6000)), "Capture on the card: Teams' window kept and counted, the picture shown with Undo", await card.locator('.fc-more').innerText().catch(() => ''))
    ok(!!(await logged(/^Capture #\d+ for meeting [\w-]+ from the floating card: Teams's own window, found by the app \(1280x800\): kept a picture after [\d.]+ s$/)), 'its line in the log: from the floating card', lines().slice(-3))
    const last = two && two[1]
    const fileOf = (c) => path.join(kit.data, 'meetings', R.id, c.file)
    const wasThere = !!last && fs.existsSync(fileOf(last))
    await chip.click() // (a second one, kept too, then the Undo is for it)
    const three = await until(async () => { const c = await caps(); return c.length === 3 && c }, 10000)
    const undone = three && three[2]
    // (Its own picture on the card, not the one before's, then Undo.)
    await until(async () => (await thumb.locator('img').getAttribute('src').catch(() => '') || '').includes(undone?.id || '-'), 6000)
    await thumb.locator('button', { hasText: 'Undo' }).click()
    const out = !!undone && !!(await until(async () => { const c = await caps(); return c.length === 2 && !c.some((x) => x.id === undone.id) }, 6000))
    const gone = !!undone && !!(await until(() => !fs.existsSync(fileOf(undone)), 4000))
    const hidden = !!(await until(async () => !(await thumb.isVisible().catch(() => false)), 4000))
    const counted = !!(await until(async () => /Capture · 2/.test(await chip.innerText().catch(() => '')), 6000))
    ok(wasThere && out && gone && hidden && counted, "Undo: the picture taken back out of the meeting (its file gone from captures/) and counted one less", { wasThere, out, gone, hidden, counted, chip: await chip.innerText().catch(() => ''), left: (await caps()).map((x) => x.id) })
    // Taking longer than it may (the app's own limits): said on the card, not "didn't answer" for a
    // window that did (the window recording says it's taking it at once).
    await q.evaluate(() => { window.__shotAnswer = 'hang' })
    await chip.click()
    ok(!!(await until(async () => /Taking…/.test(await chip.innerText().catch(() => '')), 4000)) && !!(await until(async () => /^Capture hasn't finished after 4 seconds\. Open the meeting to see whether the picture was kept\.$/.test(await cardErr.innerText().catch(() => '')), 9000)) && !/didn't answer/.test(await cardErr.innerText().catch(() => '')), "a Capture the window is still taking: Taking… on the card, then said once it takes too long, not that the window didn't answer", await cardErr.innerText().catch(() => ''))
    ok(!!(await logged(/^Capture for meeting [\w-]+ from the floating card: no result from the window recording the meeting in time after [\d.]+ s; said "Capture hasn't finished/)), 'and in the log', lines().slice(-3))

    // A screen watched: Capture keeps what's on it, as before, and says so in the log (its kind and
    // size; never its title).
    await q.evaluate(() => { window.__shotAnswer = 'png' })
    await bar.locator('button', { hasText: 'Watch a screen' }).click()
    const capBtn = bar.locator('button:not(.mt-call-shot)', { hasText: 'Capture' })
    ok(!!(await until(() => capBtn.isVisible(), 8000)), 'a screen watched: Capture keeps what is on it', await text(bar))
    await new Promise((r) => setTimeout(r, 1200))
    const before = (await caps()).length
    await capBtn.click()
    ok(!!(await logged(/^Capture #\d+ for meeting [\w-]+ from the recording bar: the screen being watched, a screen or window \(640x360\)(, its last frame \(none new came\))?: kept a picture after [\d.]+ s$/)) && !!(await until(async () => (await caps()).length > before, 8000)), "Capture of the screen watched: kept, with its line in the log (its size, not its title)", lines().slice(-3))
    ok(!lines().some((l) => /Quarterly|Microsoft Teams \|/.test(l)), "no window's title in any Capture line", lines())

    // The log's line takes only its own words: what a body sends that isn't one of them is left out,
    // and nothing in it breaks the line or turns it round.
    await api('/meetings/capture-log', { n: 900, from: '__proto__', end: 'constructor', surface: 'toString', via: 'watched', why: 'a b c\u0085d‮e⁦f', said: 'x y' })
    await api('/meetings/capture-log', { n: 901, from: 'card', via: 'call-window', app: 'Weekly sync | Microsoft Teams', end: 'refused', error: 'no-call' })
    const odd = await logged(/^Capture #900 /), title = await logged(/^Capture #901 /)
    ok(odd === 'Capture #900 from elsewhere: the screen being watched, a screen or window: ended another way: a b c d e f; said "x y"' && title === "Capture #901 from the floating card: the call app's own window, found by the app: not taken (no-call)", "the log's line: only its own words for where and how it ended, no line or paragraph break or bidi mark, and no window's title as the app", { odd, title })

    // The card's click that no window answers (the window recording gone): said there and logged.
    // (Gone as one that crashed or hangs is: a window closed says so as it goes, the recording stops with it, and the
    // card has nothing to press once it has looked again, two seconds later at most.)
    await q.evaluate(() => { navigator.sendBeacon = () => true })
    await q.close()
    // (What the page saw of the press, for when it's missed: twice on GitHub's Linux it did nothing.)
    await card.evaluate(() => { window.__pressed = []; document.addEventListener('click', (e) => window.__pressed.push([Math.round(performance.now()), e.target.closest?.('button')?.className || e.target.nodeName, e.target.isConnected]), true) })
    await card.hover('.float-card .fc-head')
    // (WebKit: the card moves a little as it settles with the window gone; the click is what's tested.)
    // (Moved out from under the pointer, it closes to its bar: pointed at again, as above.)
    // (Looked for and clicked in one go, in the page: it can close again between the two, and evaluateAll
    // is two.)
    await until(async () => { if (!(await chip.isVisible())) await card.hover('.float-card .fc-head').catch(() => {}); return card.evaluate(() => { const el = document.querySelector('.fc-modes .fc-capture'); el?.click(); return !!el }) }, 20000)
    ok(!!(await until(async () => /^The window recording this meeting didn't answer\. Open the meeting and click Capture there\.$/.test(await cardErr.innerText().catch(() => '')), 12000)), 'a Capture on the card that no window answers: said on the card, not nothing', await card.evaluate(() => ({ said: document.querySelector('.float-card > .error-text')?.innerText || '', pressed: window.__pressed, now: Math.round(performance.now()), page: document.visibilityState, card: document.querySelector('.float-card')?.className, modes: document.querySelector('.fc-modes')?.outerHTML.replace(/<svg[^]*?<\/svg>/g, '').slice(0, 500) })).catch((e) => e.message))
    ok(!!(await logged(/^Capture for meeting [\w-]+ from the floating card: no answer from the window recording the meeting after [\d.]+ s; said "The window recording this meeting didn't answer\./)), 'and in the log', lines().slice(-3))
    await api(`/meetings/${R.id}/stop`, {})
    await until(async () => (await api(`/meetings/${R.id}`)).status !== 'recording', 10000)
    ok(withoutCutOff(cs.errors).length === 0, 'Capture on a Teams call: no page errors', cs.errors)
    await cs.ctx.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {})
    await cs.ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop(); model.stop()
}
process.exit(done().fail ? 1 : 0)
