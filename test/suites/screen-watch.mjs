// Watching a screen in a meeting (src/components/meetings/changes.js): a picture for each new slide
// or page, and none for a call's own view of faces, a cursor, a notification or a slide sliding in.
// The screens are drawn here as the small grey copies the page makes of a shared window, a look
// every two seconds: a Meet gallery like one where 171 pictures were kept in 25 minutes, and a
// presentation with the faces in a strip beside it. And the desktop app's answer when a page asks
// for a screen (desktop/screenpick.js): every no said with null and why kept for the page, which
// says it (meetings-ui); and which answers one: macOS's own picker on macOS 15 and later (Electron 45
// then never asks the app), given up for the run once Remote Screen has taken the screen.
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { judge, W, H } from '../../src/components/meetings/changes.js'
import { checks } from '../lib/harness.mjs'

const { ok, done } = checks('screen-watch')
const LOOK = 2000

let seed = Number(process.env.SCREEN_SEED) || 7 // SCREEN_SEED: other screens, to try it on more
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
const screen = (bg = 32) => new Uint8Array(W * H).fill(bg)
const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)))
const rect = (g, x, y, w, h, v) => { for (let j = Math.max(0, Math.round(y)); j < Math.min(H, Math.round(y + h)); j++) for (let i = Math.max(0, Math.round(x)); i < Math.min(W, Math.round(x + w)); i++) g[j * W + i] = v }
const noise = (g, x, y, w, h, amp) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) g[j * W + i] = clamp(g[j * W + i] + (rnd() - 0.5) * 2 * amp) }
const oval = (g, cx, cy, rx, ry, v) => { for (let j = Math.floor(cy - ry); j <= cy + ry; j++) for (let i = Math.floor(cx - rx); i <= cx + rx; i++) if (i >= 0 && j >= 0 && i < W && j < H && ((i - cx) / rx) ** 2 + ((j - cy) / ry) ** 2 <= 1) g[j * W + i] = v }
// Lines of words, each word a short dark bar: what text looks like this small.
const words = (g, x, y, w, lines, key) => { let s = key; const r = () => (s = (s * 69069 + 1) % 4294967296) / 4294967296; for (let l = 0; l < lines; l++) { let cx = x; while (cx < x + w - 4) { const len = 3 + Math.floor(r() * 7); rect(g, cx, y + l * 5, Math.min(len, x + w - cx), 2, 20); cx += len + 2 } } }
// Someone on camera: a head and shoulders that shift a little each look, over a slightly noisy room.
const face = (g, x, y, w, h, t, phase) => {
  rect(g, x, y, w, h, 120 + Math.round(Math.sin(t / 7 + phase) * 3)); noise(g, x, y, w, h, 3)
  const dx = Math.sin(t * 0.9 + phase) * 2 + (rnd() - 0.5) * 3, dy = (rnd() - 0.5) * 2
  oval(g, x + w / 2 + dx, y + h * 0.42 + dy, w * 0.16, h * 0.26, 185); rect(g, x + w * 0.25 + dx, y + h * 0.72 + dy, w * 0.5, h * 0.28, 60)
}
// A camera that's off: an initial in a circle, and "This video is paused" under it when it's paused.
const off = (g, x, y, w, h, paused) => { rect(g, x, y, w, h, 75); oval(g, x + w / 2, y + h * 0.42, w * 0.11, h * 0.17, 150); if (paused) rect(g, x + w * 0.2, y + h * 0.66, w * 0.6, h * 0.12, 30) }
const chrome = (g) => { rect(g, 0, 0, W, 7, 230); words(g, 4, 2, 120, 1, 3); rect(g, 0, H - 8, W, 8, 40); rect(g, 70, H - 6, 20, 4, 200) }

// A run of looks: how many pictures were kept, and at which looks.
function run(frames) {
  const j = judge()
  const at = []
  frames.forEach((g, i) => { if (j.look(g, i * LOOK)) at.push(i) })
  return at
}

// ---------- A call's own view: Meet's gallery, nobody sharing, for 25 minutes ----------
{
  const tiles = [[18, 9, 58, 34], [80, 9, 58, 34], [4, 46, 49, 34], [56, 46, 49, 34], [108, 46, 49, 34]]
  const live = [true, false, false, false, true]
  let talking = 0
  const frames = []
  for (let t = 0; t < 750; t++) {
    if (t % 37 === 20) { const k = 1 + Math.floor(rnd() * 3); live[k] = !live[k] } // a camera on or off (the network)
    if (t % 9 === 0) talking = Math.floor(rnd() * 5) // whoever's talking gets a border
    const g = screen(); chrome(g)
    tiles.forEach(([x, y, w, h], k) => {
      if (live[k]) face(g, x, y, w, h, t, k); else off(g, x, y, w, h, k !== 3)
      rect(g, x + 2, y + h - 5, 16, 2, 230) // the name under the tile
      if (k === talking) { rect(g, x, y, w, 1, 140); rect(g, x, y + h - 1, w, 1, 140); rect(g, x, y, 1, h, 140); rect(g, x + w - 1, y, 1, h, 140) }
    })
    frames.push(g)
  }
  const at = run(frames)
  ok(at.length <= 1, 'a call with nobody sharing (faces, cameras going on and off, whoever talks lit up): at most one picture in 25 minutes, not one every few seconds', { pictures: at.length, at: at.slice(0, 12) })
}

// ---------- Someone shares slides; the faces are a strip beside them ----------
{
  const frames = []
  const changes = []
  let slide = 1, next = 0, prevSlide = null
  for (let t = 0; t < 750; t++) {
    if (t === next) { changes.push(t); slide++; next = t + 22 + Math.floor(rnd() * 24) }
    const draw = (n) => { const g = screen(); chrome(g); rect(g, 2, 9, 116, 72, 245); words(g, 8, 13, 70, 1, n * 101); words(g, 8, 24, 100, 6 + (n % 4), n * 977 + 5); if (n % 3 === 0) rect(g, 70, 50, 40, 26, 150 + (n % 5) * 15); return g }
    let g = draw(slide)
    if (changes.at(-1) === t && prevSlide) { const a = prevSlide; for (let i = 0; i < g.length; i++) g[i] = (g[i] + a[i]) >> 1 } // the slide fading in
    for (let k = 0; k < 3; k++) face(g, 122, 9 + k * 24, 36, 22, t, k)
    if (changes.at(-1) !== t) prevSlide = draw(slide)
    frames.push(g)
  }
  const at = run(frames)
  const late = changes.slice(1).filter((c) => !at.some((a) => a >= c && a <= c + 6))
  ok(at.length >= changes.length - 1 && at.length <= changes.length + 1, 'a shared deck: a picture for each slide, the faces beside it left out', { slides: changes.length, pictures: at.length })
  ok(late.length <= 1, 'each one within a few seconds of it showing', { missed: late.slice(0, 5) })
}

// ---------- A cursor, a notification, a slide in the same template, a scroll ----------
{
  const base = (n = 1) => { const g = screen(); chrome(g); rect(g, 2, 9, 156, 72, 245); words(g, 8, 13, 70, 1, n * 101); words(g, 8, 24, 140, 8, n * 977); return g }
  const frames = []
  for (let t = 0; t < 40; t++) frames.push(base()) // the deck's first slide, kept
  for (let t = 0; t < 60; t++) { const g = base(); rect(g, 20 + ((t * 13) % 120), 20 + ((t * 7) % 50), 3, 4, 0); frames.push(g) } // the cursor going round
  const quiet = run(frames).length
  ok(quiet === 1, 'a cursor moving over a slide keeps no more pictures', { pictures: quiet })

  const toast = frames.slice(0, 40)
  for (let t = 0; t < 30; t++) { const g = base(); if (t === 10 || t === 11) { rect(g, 110, 10, 46, 14, 210); words(g, 112, 13, 40, 2, 55) } toast.push(g) }
  ok(run(toast).length === 1, 'nor does a notification there for a few seconds')

  const title = frames.slice(0, 40)
  for (let t = 0; t < 30; t++) { const g = base(); rect(g, 8, 13, 70, 2, 245); words(g, 8, 13, 60, 1, 4242); rect(g, 8, 24, 140, 12, 245); words(g, 8, 24, 140, 3, 777); title.push(g) }
  ok(run(title).length === 2, 'the next slide in the same template (a new title and points) is a picture')

  const scroll = frames.slice(0, 40)
  for (let t = 0; t < 6; t++) scroll.push(base(10 + t)) // scrolling a page: all of it moving
  for (let t = 0; t < 20; t++) scroll.push(base(20))
  for (let t = 0; t < 4; t++) scroll.push(base(30 + t))
  for (let t = 0; t < 20; t++) scroll.push(base(40))
  ok(run(scroll).length === 3, 'a page scrolled and left: a picture each time it settles, and the scrolling never counts as video', { pictures: run(scroll).length })
}

// ---------- Slides flicking past ----------
{
  const frames = []
  for (let t = 0; t < 150; t++) { const g = screen(); chrome(g); rect(g, 2, 9, 156, 72, 245); words(g, 8, 13, 140, 9, Math.floor(t / 6) * 31 + 1); frames.push(g) }
  const at = run(frames)
  const most = Math.max(...at.map((a) => at.filter((b) => b >= a && b < a + 90).length))
  ok(most <= 6 && at.length >= 6, 'slides flicked through every 12 seconds: six pictures at most in any three minutes', { pictures: at.length, mostIn3Min: most })
}

// ---------- The desktop app's answer to a page asking for a screen (desktop/screenpick.js) ----------
// Electron stood in for: getSources as it answers on each system (a Mac without Screen Recording
// rejects with "Failed to get sources."), and its callback as Electron 45's, which throws at an
// answer with no video for a video asked for. Every no is said with null, never thrown, and why is
// kept for the page that asked, once.
{
  const require = createRequire(import.meta.url)
  const { create } = require('../../desktop/screenpick.js')
  const OWN = 'http://127.0.0.1:7420/'
  const permits = (perm, { url }) => perm === 'display-capture' && url === OWN
  const screens = [{ id: 'window:7:0', name: 'Notes' }, { id: 'screen:1:0', name: 'Entire Screen', thumbnail: {} }]
  // platform, access: what macOS says of Screen Recording (now, and when the app started), and
  // sources(): what getSources does.
  const make = ({ platform = 'darwin', access = ['granted'], sources = async () => screens, at = () => 1000 } = {}) => {
    let i = 0
    const asked = []
    const pick = create({ platform, now: at, permits, desktopCapturer: { getSources: async (o) => { asked.push(o); return sources(o) } }, systemPreferences: { getMediaAccessStatus: (k) => (k === 'screen' ? access[Math.min(i++, access.length - 1)] : 'granted') } })
    return { pick, asked }
  }
  // The page asking: its frame (null: gone), with Electron 45's callback.
  const ask = async (pick, { frame = { url: OWN, parent: null }, audio = false, id = 1 } = {}) => {
    let got
    let thrown = null
    const cb = (s) => { if (s && typeof s === 'object' && !s.video) { thrown = 'Video was requested, but no video stream was provided'; throw new TypeError(thrown) } got = s }
    let rejected = null
    try { await pick.handler({ frame, videoRequested: true, audioRequested: audio, userGesture: true }, cb, id) } catch (e) { rejected = e.message }
    return { got, thrown, rejected, why: pick.why(id) }
  }
  let x = make()
  let r = await ask(x.pick)
  ok(r.got?.video?.id === 'screen:1:0' && !r.got.audio && !r.why && x.asked[0]?.types?.join() === 'screen', 'this computer\'s own page: its screen (not a window listed with it), and no why', r)
  r = await ask(make({ platform: 'win32' }).pick, { audio: true })
  ok(r.got?.audio === 'loopback', 'on Windows, with the sound asked for: what the computer plays', r.got)
  r = await ask(make({ platform: 'darwin' }).pick, { audio: true })
  ok(r.got?.video && !r.got.audio, 'on a Mac, no sound with it (Bridge AI records the call\'s itself)', r.got)
  const nos = [
    ['gone', { frame: null }, 'the page went away while it asked'],
    ['frame', { frame: { url: OWN, parent: {} } }, 'a frame in a page (a project\'s app in Preview, an agent in a tab)'],
    ['page', { frame: { url: 'http://127.0.0.1:7600/m/desk1/', parent: null } }, 'a window showing another computer'],
  ]
  for (const [w, o, what] of nos) {
    x = make()
    r = await ask(x.pick, o)
    ok(r.got === null && !r.thrown && !r.rejected && r.why?.why === w && x.asked.length === 0, `${what}: no (null, nothing thrown), and why: ${w}`, r)
  }
  // A Mac before macOS 15, without Screen Recording: getSources fails.
  const failing = async () => { throw new Error('Failed to get sources.') }
  r = await ask(make({ access: ['denied'], sources: failing }).pick)
  ok(r.got === null && !r.thrown && !r.rejected && r.why?.why === 'off', 'a Mac with Screen Recording off (getSources fails): no, and why: off', r)
  r = await ask(make({ access: ['not-determined'], sources: failing }).pick)
  ok(r.why?.why === 'off', 'not asked yet (macOS asks in its own window then): off too', r.why)
  r = await ask(make({ access: ['restricted'], sources: async () => [] }).pick)
  ok(r.why?.why === 'restricted', 'turned off by a profile: restricted', r.why)
  r = await ask(make({ access: ['denied', 'granted'], sources: async () => [] }).pick)
  ok(r.got === null && r.why?.why === 'reopen', 'turned on since the app started, no screens until it restarts: reopen', r)
  r = await ask(make({ access: ['granted'], sources: async () => [] }).pick)
  ok(r.got === null && r.why?.why === 'none', 'on all along and still no screen: none', r)
  r = await ask(make({ platform: 'linux', sources: async () => [] }).pick)
  ok(r.got === null && r.why?.why === 'none', 'Linux with no screen shared (the system\'s dialog closed): none', r)
  r = await ask(make({ platform: 'win32', sources: failing }).pick)
  ok(r.got === null && r.why?.why === 'error' && r.why.problem === 'Failed to get sources.', 'Windows, listing the screens failing: error, with what it said', r)
  // Answered once, for the click it answers: asked again, nothing; a minute later, nothing.
  let clock = 1000
  x = make({ access: ['denied'], sources: failing, at: () => clock })
  await ask(x.pick, { id: 5 })
  ok(x.pick.why(5) === null && x.pick.why(6) === null, 'why is said once, to the page that asked')
  await x.pick.handler({ frame: { url: OWN, parent: null }, videoRequested: true }, () => {}, 5)
  clock += 60_000
  ok(x.pick.why(5) === null, 'and not a minute later')
  // A page gone by the time it's answered (Electron throws then): nothing thrown here.
  x = make()
  let threw = null
  try { await x.pick.handler({ frame: { url: OWN, parent: null }, videoRequested: true }, () => { throw new Error('Object has been destroyed') }, 9) } catch (e) { threw = e.message }
  ok(threw === null, 'answering a page that went away throws nothing', threw)

  // ---------- An ask is always answered, and soon ----------
  // Chromium takes a page's asks for a screen one at a time (user_media_client.cc, RequestQueue): one
  // the app never answers holds every later Watch a screen in that window, and nothing opens. Stood
  // in for: macOS's list of screens that never comes (as remote.js allows for), the screen locking
  // or the computer sleeping while it's listed or before it's asked, and the page letting go.
  const forever = () => new Promise(() => {})
  // An ask whose answer is watched for: answers (each callback), and whether it has one yet.
  const asking = (pick, { id = 1, frame = { url: OWN, parent: null } } = {}) => {
    const answers = []
    const done = pick.handler({ frame, videoRequested: true, audioRequested: false, userGesture: true }, (s) => answers.push(s), id)
    return { answers, done }
  }
  const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
  {
    // macOS's list never comes: answered no once listMs is up (8 s in the app), as slow, with what it
    // says; and the list that comes after all is dropped (Electron's callback is answered once).
    let late = null
    const pick = create({ platform: 'darwin', listMs: 60, permits, systemPreferences: { getMediaAccessStatus: () => 'granted' }, desktopCapturer: { getSources: () => new Promise((r) => { late = r }) } })
    const t0 = Date.now()
    const x = asking(pick, { id: 21 })
    await x.done
    const waited = Date.now() - t0
    const w = pick.why(21)
    late?.(screens)
    await tick(10)
    ok(x.answers.length === 1 && x.answers[0] === null && w?.why === 'slow' && /^macOS didn't list the screens within/.test(w.problem || '') && waited < 1000, "macOS's list of screens never coming: the ask answered no when its time is up (not held for ever), and why: slow", { answers: x.answers, w, waited })
    ok(x.answers.length === 1, 'and the list that comes after is dropped: answered once')
  }
  {
    // Asked while the screen is locked (or the computer asleep): no at once, nothing listed.
    let state = 'locked'
    let listed = 0
    const pick = create({ platform: 'darwin', permits, away: () => state, systemPreferences: { getMediaAccessStatus: () => 'granted' }, desktopCapturer: { getSources: async () => { listed++; return screens } } })
    let r = await ask(pick, { id: 22 })
    ok(r.got === null && r.why?.why === 'locked' && listed === 0, 'asked while the screen is locked: no at once, and why: locked (no app may take it then)', { r, listed })
    state = 'asleep'
    r = await ask(pick, { id: 22 })
    ok(r.got === null && r.why?.why === 'locked' && listed === 0, 'or the computer asleep: the same', r)
    state = null
    r = await ask(pick, { id: 22 })
    ok(r.got?.video?.id === 'screen:1:0' && listed === 1, 'unlocked: the screen, as before', r)
  }
  {
    // The screen locks while the screens are being listed: answered no then, not when (or if) the
    // list comes; another page's ask too.
    let lists = []
    const pick = create({ platform: 'darwin', permits, systemPreferences: { getMediaAccessStatus: () => 'granted' }, desktopCapturer: { getSources: () => new Promise((r) => lists.push(r)) } })
    const x = asking(pick, { id: 23 })
    const y = asking(pick, { id: 24 })
    await tick(5)
    const before = x.answers.length + y.answers.length
    pick.wentAway()
    await tick(5)
    for (const r of lists) r(screens)
    await Promise.all([x.done, y.done])
    ok(before === 0 && x.answers.length === 1 && x.answers[0] === null && y.answers.length === 1 && y.answers[0] === null && pick.why(23)?.why === 'locked' && pick.why(24)?.why === 'locked', 'the screen locking while its screens are listed: every ask still waiting answered no at once, and why: locked; the list that comes after dropped', { x: x.answers, y: y.answers })
    lists = []
  }
  {
    // The page lets its ask go (Cancel: bridgeApp.screenCancel): answered now, so its next ask isn't
    // held behind it, and no why kept for it (nobody waits on it).
    let lists = []
    const pick = create({ platform: 'darwin', permits, systemPreferences: { getMediaAccessStatus: () => 'granted' }, desktopCapturer: { getSources: () => new Promise((r) => lists.push(r)) } })
    const x = asking(pick, { id: 25 })
    await tick(5)
    const ended = pick.cancel(25)
    await x.done
    ok(ended === true && x.answers.length === 1 && x.answers[0] === null && pick.why(25) === null && pick.cancel(25) === false, 'Cancel: the ask the app is still answering ended at once, no why kept, and nothing left to end', { ended, answers: x.answers })
    const y = asking(pick, { id: 25 })
    await tick(5)
    lists.at(-1)(screens)
    await y.done
    ok(y.answers.length === 1 && y.answers[0]?.video?.id === 'screen:1:0', 'and the next ask from that page is answered: the screen', y.answers)
    // The page navigated while one was listed (the window showing another computer, and back: the
    // same window, so the same webContents id): the old one ends with it, saying nothing, and the
    // new page's is answered.
    const old = asking(pick, { id: 26 })
    await tick(5)
    const fresh = asking(pick, { id: 26 })
    await tick(5)
    await old.done
    ok(old.answers.length === 1 && old.answers[0] === null, "a window's page gone while its ask was listed: that ask ended when the next page asks", old.answers)
    lists.at(-1)(screens)
    await fresh.done
    ok(fresh.answers[0]?.video?.id === 'screen:1:0' && pick.why(26) === null, "and the new page's ask answered, with no why left from the old one", fresh.answers)
  }
  {
    // Why is the ask's own: a no kept for an ask the page let go (or for another page the window
    // showed before, the same webContents) isn't given to a later ask, which says when it began.
    let clock = 5000
    const pick = create({ platform: 'darwin', permits, now: () => clock, systemPreferences: { getMediaAccessStatus: () => 'granted' }, desktopCapturer: { getSources: async () => screens } })
    await pick.handler({ frame: { url: 'http://127.0.0.1:7600/m/desk1/', parent: null }, videoRequested: true }, () => {}, 27)
    clock += 2000
    ok(pick.why(27, 6000) === null, "a no from before this ask began (the window showing another computer, then this computer's page again): not this ask's, not said")
    await pick.handler({ frame: { url: 'http://127.0.0.1:7600/m/desk1/', parent: null }, videoRequested: true }, () => {}, 27)
    ok(pick.why(27, 6000)?.why === 'page', "one from this ask: said", pick.why(27))
  }

  // ---------- Which answers a screen asked for: macOS's own picker, or the app's (install) ----------
  // Electron 45.1.0's own setDisplayMediaRequestHandler (lib/browser/api/session.ts), stood in for:
  // with useSystemPicker and macOS's picker there (macOS 15 and later), the handler is never asked:
  // the page is answered with the picker's source (window:-4:-n, Electron's patched ScreenCaptureKit
  // device, which opens macOS's picker as the capture starts), and what's picked comes back only as
  // getDisplayMedia's answer, or as Chromium's 10 s timeout for a capture to start while the picker
  // is still up (recording.jsx asks again: meetings-ui). Without it, the handler is asked.
  const { install } = require('../../desktop/screenpick.js')
  const electron45 = (available) => {
    let set = null
    let fake = -1
    const sets = []
    return {
      sets,
      setDisplayMediaRequestHandler(handler, opts) { sets.push(opts); set = (req, cb) => (opts?.useSystemPicker && available ? cb({ video: { id: `window:-4:${fake--}`, name: '' } }) : handler(req, cb)) },
      ask: (req) => new Promise((resolve) => { set(req, resolve) }),
    }
  }
  const req = { frame: { url: OWN, parent: null }, videoRequested: true, audioRequested: false, userGesture: true }
  {
    const ses = electron45(true)
    const pick = make()
    let asked = 0
    const way = install({ session: ses, picker: true, handler: (q, cb) => { asked++; return pick.pick.handler(q, cb, 1) } })
    const a = await ses.ask(req)
    ok(asked === 0 && /^window:-4:-\d+$/.test(a?.video?.id || '') && way.how().picker === true && way.how().off === null, "macOS 15 and later: macOS's own picker, the app's handler never asked (so it has no why to give)", { asked, a, how: way.how() })
    // Remote Screen took the screen in this run (main.js noPicker): from then on the app's own answer.
    ok(way.off('remote') === true && way.off('remote') === false && ses.sets.length === 2 && ses.sets[1].useSystemPicker === false, 'once Remote Screen has taken the screen: macOS\'s picker given up, once, for the next screen asked for', ses.sets)
    const b = await ses.ask(req)
    ok(asked === 1 && b?.video?.id === 'screen:1:0' && way.how().picker === false && way.how().off === 'remote', 'and the app answers itself: the whole main screen, and it says why macOS\'s picker isn\'t used', { asked, b, how: way.how() })
  }
  {
    // Before macOS 15, Windows and Linux: no picker of macOS's, the handler asked every time.
    const ses = electron45(false)
    let asked = 0
    const way = install({ session: ses, picker: false, handler: (q, cb) => { asked++; return make({ platform: 'win32' }).pick.handler(q, cb, 1) } })
    const a = await ses.ask(req)
    ok(asked === 1 && a?.video?.id === 'screen:1:0' && way.how().picker === false && way.off('remote') === false && ses.sets.length === 1, 'no picker of macOS\'s: the app\'s handler every time, and nothing to give up', { asked, a, sets: ses.sets })
  }

  // The app uses it so, and the page can ask why, and how.
  const desktop = (f) => fs.readFileSync(new URL(`../../desktop/${f}`, import.meta.url), 'utf8')
  const main = desktop('main.js')
  ok(/screenWay = screenpick\.install\(\{ session: session\.defaultSession, handler: \(req, cb\) => screenPick\.handler\(req, cb, askedBy\(req\.frame\)\), picker: MAC_PICKER \}\)/.test(main) && /useSystemPicker: !off/.test(desktop('screenpick.js')) && !/cb\(\{\}\)/.test(main), "the app's handler is screenpick's, macOS's own picker kept where it's there, and no cb({}) left", main.match(/screenpick\.install[^\n]*/)?.[0])
  // (On a Mac, Remote Screen takes the screen through Bridge AI Screen, never Chromium's capture, which
  // is what trips macOS's picker up: there it's never given up.)
  ok(/taken: \(\) => \{ if \(!IS_MAC\) noPicker\('remote'\) \}/.test(main) && /screenWay\?\.off\(why\)/.test(main), "Remote Screen taking the screen gives macOS's picker up for the run where Chromium took it (never on a Mac, where Bridge AI Screen does)", main.match(/taken: [^\n]*/)?.[0])
  ok(/ipc\.handle\('bridge:screen-why', \(e, since\) =>[^\n]*screenPick\.why\(e\.sender\.id, Number\.isFinite\(since\) \? since : 0\)/.test(main) && /ipc\.handle\('bridge:screen-how'/.test(main) && /screenWhy: \(since\) => ipcRenderer\.invoke\('bridge:screen-why', Number\(since\) \|\| 0\)/.test(desktop('preload.js')) && /screenHow: \(\) => ipcRenderer\.invoke\('bridge:screen-how'\)/.test(desktop('preload.js')) && JSON.parse(desktop('package.json')).build.files.includes('screenpick.js'), "the page asks why (bridgeApp.screenWhy, for the ask that began when it says) and how (screenHow), and screenpick.js is in the built app")
  // The screen locking, the computer sleeping, and Cancel, as the app hears and passes them on.
  ok(/ipc\.handle\('bridge:screen-cancel', \(e\) => \(fromApp\(e\) && screenPick \? screenPick\.cancel\(e\.sender\.id\) : false\)\)/.test(main) && /screenCancel: \(\) => ipcRenderer\.invoke\('bridge:screen-cancel'\)/.test(desktop('preload.js')), "Cancel ends an ask the app is still answering (bridgeApp.screenCancel)")
  ok(["'lock-screen', () => screenAwayIs('locked', true)", "'unlock-screen', () => screenAwayIs('locked', false)", "'suspend', () => screenAwayIs('asleep', true)", "'resume', () => screenAwayIs('asleep', false)"].every((s) => main.includes(`powerMonitor.on(${s})`)) && /screenpick\.create\(\{[^\n]*away: \(\) => screenAway\.now(, helper: IS_MAC \? bridgeScreen : null)? \}\)/.test(main) && /if \(now\) screenPick\?\.wentAway\(\)/.test(main) && /w\.webContents\.send\('bridge:screen-away', \{ away: now, n: screenAway\.n \}\)/.test(main) && /ipcRenderer\.on\('bridge:screen-away', heard\)/.test(desktop('preload.js')) && /away: screenAway\.now, n: screenAway\.n/.test(main), 'the screen locking or the computer sleeping (and back): the app answers no while it is, ends what it was answering, tells its own pages (bridgeApp.onScreenAway), and says so when asked how')
  {
    // The app's word on it (main.js screenAway), run as it is with Electron's powerMonitor stood in
    // for: a lock and a sleep each counted once, asleep over locked, back once both are over; a page
    // asking how looks again, as a lock or wake can go unheard.
    const src = main.slice(main.indexOf('const screenAway = '), main.indexOf('// macOS\'s picker given up until Bridge AI restarts'))
    let idle = 'active'
    const sent = []
    const ended = []
    const kit = new Function('BrowserWindow', 'pages', 'screenPick', 'powerMonitor', `${src}; return { screenAway, screenAwayIs, screenAwayLook }`)(
      { getAllWindows: () => [{ isDestroyed: () => false, webContents: { getURL: () => OWN, send: (ch, v) => sent.push([ch, v]) } }, { isDestroyed: () => false, webContents: { getURL: () => 'http://127.0.0.1:7600/m/desk1/', send: () => sent.push(['other']) } }] },
      { of: (u) => (u === OWN ? { kind: 'own' } : { kind: 'machine' }) },
      { wentAway: () => ended.push(1) },
      { getSystemIdleState: () => idle },
    )
    kit.screenAwayIs('locked', true)
    kit.screenAwayIs('asleep', true)
    const asleep = kit.screenAway.now
    kit.screenAwayIs('asleep', false)
    const stillLocked = kit.screenAway.now
    kit.screenAwayIs('locked', false)
    ok(asleep === 'asleep' && stillLocked === 'locked' && kit.screenAway.now === null && kit.screenAway.n === 1 && ended.length > 0 && sent.length === 4 && sent.every(([ch]) => ch === 'bridge:screen-away') && sent[3][1].away === null && sent[3][1].n === 1, "locked, then asleep, then awake and locked, then unlocked: one time away, the app's own pages told each change (not a window showing another computer), and what it was answering ended", { sent, n: kit.screenAway.n, ended })
    kit.screenAway.heard = 0
    idle = 'locked'
    kit.screenAwayLook()
    ok(kit.screenAway.now === 'locked' && kit.screenAway.n === 2, 'a lock not heard of: seen when a page asks how', kit.screenAway)
    idle = 'idle'
    kit.screenAwayLook()
    ok(kit.screenAway.now === null, 'and an unlock not heard of', kit.screenAway)
  }
}

// ---------- Capture on a call: the call's own window, found by the app (desktop/callshot.js) ----------
// The owner's Teams call (19 Dec): Watch a screen's pick in macOS's picker gave Teams' small call
// window (572x358), then nothing for a minute, and Capture kept little or nothing, with no line in
// either log. Capture with no screen watched now takes the call app's own window, found by its bundle
// ID: of its windows on screen, the one in front (bridgecapture's z, front to back) of those at least
// 640 x 400, so Teams' sharing bar and small call window don't win, nor its main window of chats
// behind the meeting, however big (the security review's F2); a browser's only at the window the
// server picked for the call. Each way it can't is said, with what it is. One at a time, and only
// while the app is on a call now (main.js).
{
  const require = createRequire(import.meta.url)
  const { create, pick } = require('../../desktop/callshot.js')
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)])
  const NEW = ['com.microsoft.teams2', 'com.microsoft.teams']
  // Windows as bridgecapture list gives them, front to back (z): Bridge AI's card, new Teams' small
  // call window and sharing bar in front, its meeting window, a big browser window, and Teams' main
  // window of chats behind, bigger than the meeting.
  const teams2 = [
    { id: 'window:20', name: 'Bridge AI', app: 'Bridge AI', bundle: 'dev.bridge-ai.app', w: 1600, h: 1000, z: 0 },
    { id: 'window:12', name: 'Meeting compact view | Microsoft Teams', app: 'Microsoft Teams', bundle: 'com.microsoft.teams2', w: 572, h: 358, z: 1 },
    { id: 'window:11', name: 'Sharing control bar | Microsoft Teams', app: 'Microsoft Teams', bundle: 'com.microsoft.teams2', w: 420, h: 48, z: 2 },
    { id: 'window:13', name: 'Weekly sync | Microsoft Teams', app: 'Microsoft Teams', bundle: 'com.microsoft.teams2', w: 1280, h: 800, z: 3 },
    { id: 'window:30', name: 'Inbox', app: 'Google Chrome', bundle: 'com.google.Chrome', w: 1920, h: 1080, z: 4 },
    { id: 'window:14', name: 'Chat | Microsoft Teams', app: 'Microsoft Teams', bundle: 'com.microsoft.teams2', w: 1728, h: 1080, z: 5 },
  ]
  ok(pick(teams2, NEW)?.id === 'window:13', "new Teams (com.microsoft.teams2): its meeting window (1280x800, in front), not its main window of chats behind it (1728x1080), its sharing bar, its small call window or another app's", pick(teams2, NEW))
  // (Listed in another order, z decides; with no z, as an older bridgecapture lists them, the list's order.)
  ok(pick([...teams2].reverse(), NEW)?.id === 'window:13' && pick([teams2[5], teams2[3]].map(({ z, ...x }) => x), NEW)?.id === 'window:14' && pick([teams2[3], teams2[5]].map(({ z, ...x }) => x), NEW)?.id === 'window:13', "z decides, not the list's order; without z, the first listed (bridgecapture lists them front to back)", null)
  ok(pick([teams2[1], teams2[2]], NEW)?.id === 'window:12', 'only its small call window on screen: that one, the only one there is', pick([teams2[1], teams2[2]], NEW))
  const classic = [{ id: 'window:42', name: 'Microsoft Teams Notification', bundle: 'com.microsoft.teams', w: 360, h: 120, z: 0 }, { id: 'window:41', name: 'Meeting in "General" | Microsoft Teams classic', bundle: 'com.microsoft.teams', w: 1280, h: 800, z: 1 }]
  ok(pick(classic, NEW)?.id === 'window:41', 'classic Teams (com.microsoft.teams): its meeting window, not its notification', pick(classic, NEW))
  const tabs = [{ id: 'window:51', name: 'Inbox - Gmail', bundle: 'com.google.Chrome', w: 1920, h: 1080 }, { id: 'window:52', name: 'Meeting | Microsoft Teams', bundle: 'com.google.Chrome', w: 1280, h: 760 }]
  ok(pick(tabs, ['com.google.Chrome'], 52)?.id === 'window:52' && pick(tabs, ['com.google.Chrome'], 99) === null, "Teams in a browser tab: only the window the server picked for the call, never the browser's biggest", pick(tabs, ['com.google.Chrome'], 52))
  ok(pick([teams2[0]], NEW) === null && pick([], NEW) === null && pick([{ id: 'screen:1', bundle: 'com.microsoft.teams2', w: 2000, h: 1000 }, { id: 'window:9; rm', bundle: 'com.microsoft.teams2', w: 2000, h: 1000 }], NEW) === null, 'only a sharing bar, nothing on screen, or no window id as bridgecapture gives one: none', null)

  // take(): bridgecapture stood in for (list, then shot of the window found).
  const helperOf = ({ list = { windows: teams2 }, shot = { code: 0, stdout: PNG }, listErr = null } = {}) => {
    const ran = []
    return { ran, run: async (tool, args) => { ran.push([tool, ...args]); if (listErr) return listErr; if (args[0] === 'list') return { code: list?.error ? 1 : 0, stdout: JSON.stringify(list), stderr: '' }; return { stderr: '', ...shot } } }
  }
  {
    const h = helperOf()
    const r = await create({ helper: h, platform: 'darwin' }).take({ app: 'Teams', bundles: NEW })
    ok(r.png?.equals(PNG) && r.app === 'Teams' && r.w === 1280 && r.h === 800 && h.ran.length === 2 && h.ran[1].join(' ') === 'bridgecapture shot window:13', "taken: Teams' meeting window, its size said (never its title)", { ran: h.ran, w: r.w, h: r.h, keys: Object.keys(r) })
  }
  const why = async (o, opts = {}) => create({ platform: 'darwin', ...opts, helper: opts.helper === undefined ? helperOf(o) : opts.helper }).take({ app: 'Teams', bundles: NEW })
  const nw = await why({ list: { windows: [teams2[0], teams2[4]] } })
  ok(nw.error === 'no-window' && /^Teams has no window open on the screen\.$/.test(nw.why), "Teams with no window on screen (minimized, or closed): said, nothing taken", nw)
  const na = await why({ list: { error: 'not-allowed' } })
  ok(na.error === 'not-allowed', 'Screen Recording off for Bridge AI: said', na)
  const us = await why({ listErr: { code: null, stdout: '', stderr: '', error: Object.assign(new Error("bridgecapture isn't the one built with this Bridge AI (its signature doesn't match), so it isn't run. Install Bridge AI again."), { code: 'EHELPER', helper: 'unsigned' }) } })
  ok(us.error === 'unsigned' && /Install Bridge AI again/.test(us.why), "bridgecapture refused before it runs (its signature): said, not nothing", us)
  const gone = await why({ shot: { code: 4, stdout: Buffer.alloc(0), stderr: '{"error":"gone"}' } })
  ok(gone.error === 'gone' && gone.w === 1280, 'its window closed or minimized as it was taken: said', gone)
  const failed = await why({ shot: { code: 1, stdout: Buffer.alloc(0), stderr: 'boom' } })
  ok(failed.error === 'failed' && /bridgecapture ended 1/.test(failed.why), 'any other failure: said, with how it ended', failed)
  const off = await create({ helper: helperOf(), platform: 'linux' }).take({ app: 'Teams', bundles: NEW })
  const none = await create({ helper: null, platform: 'darwin' }).take({ app: 'Teams', bundles: NEW })
  ok(off.error === 'mac' && none.error === 'helper', 'off a Mac, or with no screen tools: said', { off, none })

  // main.js lets only the window recording the meeting ask, only while the server says that meeting
  // records with that call app (callLooks.recording), and a browser only with its call's window.
  const main = fs.readFileSync(new URL('../../desktop/main.js', import.meta.url), 'utf8')
  const handler = main.slice(main.indexOf("ipc.handle('bridge:call-shot'"), main.indexOf("ipc.handle('bridge:float-start'"))
  ok(/if \(!fromApp\(e\)\) return null/.test(handler) && /e\.sender !== recorder/.test(handler) && /callLooks\.recording\(bundles, \{ window \}\)/.test(handler) && /browser && Number\.isInteger\(o\?\.window\)/.test(handler), "main.js: the call's window only for the window recording the meeting, while the server says it records with that app; a browser's only at its call's window", handler.slice(0, 200))
  // F1: only while the app is on a call now, as the server hears it (a meeting records on after its
  // call ends); F3: one at a time.
  const gate = handler.indexOf('callLooks.recording(bundles'), onCall = handler.indexOf("if (!browser && !serverSaid.calls.includes(name)) return { error: 'no-call'"), busy = handler.indexOf("if (callShotBusy) return { error: 'busy'"), takes = handler.indexOf('callShot.take(')
  ok(gate > 0 && onCall > gate && busy > onCall && takes > busy && /callShotBusy = true/.test(handler) && /finally \{ callShotBusy = false \}/.test(handler), "main.js: the app on a call now (not just on the meeting), then one picture at a time, before anything is taken", { gate, onCall, busy, takes })
  const swift = fs.readFileSync(new URL('../../native/bridgecapture.swift', import.meta.url), 'utf8')
  ok(/CGWindowListCopyWindowInfo\(\[\.optionOnScreenOnly, \.excludeDesktopElements\]/.test(swift) && /info\["z"\] = z/.test(swift) && /sorted \{ \(z\[\$0\.windowID\] \?\? Int\.max\) < \(z\[\$1\.windowID\] \?\? Int\.max\) \}/.test(swift), "bridgecapture list: each window's place front to back (z), the windows listed in that order", null)
}

process.exit(done().fail ? 1 : 0)
