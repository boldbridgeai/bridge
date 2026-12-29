// Bridge AI in the menu bar all day (desktop/menubar.js; the system tray on Windows and Linux). First
// with no app: the menu for each case (the meeting on now and the next with Join and Take notes, no
// meetings, a calendar not connected, none on Windows and Linux, what needs you with the rest
// counted, a meeting recording here or on the card, a call that started, the meeting's time alone
// with the setting off), each meeting's line, what's counted as needing you (as the window's title
// counts it: gone quiet or on a computer that can't hear you, not), where Linux has a tray (a
// StatusNotifierItem host on its bus, an X11 desktop with an older tray, never GNOME's or Wayland's
// without one), its pictures in the built app, and every kind of use on the public list of counts.
// Then in real Electron (test/stand-ins/menubar-app.cjs: made and told as desktop/main.js does, its
// Menu and pictures Electron's own, a stand-in for the Tray so nothing shows in this computer's menu
// bar) beside a kit whose calendar has a meeting on now, the next later, and a declined, an all-day,
// a cancelled and a hidden one: the server's next meetings and how its calendar stands (not read yet,
// read, not allowed); a Mac's template image (black and clear, 18 points and @2x), Windows' and
// Linux's sphere; the menu from /api/calls, made again only when what it shows changes, and nothing
// asked on a timer while idle; what needs you looked at when an agent starts or stops waiting and as
// the menu closes, never while it's open; Join (the link, and the server told), Take notes and Start
// recording in the kit's page (a meeting recorded, from a made-up microphone, then Stop recording;
// Stop recording (or a phone's Stop) while the page's recorder is still starting winning, nothing
// taken up or recorded after it, and Start recording straight after a meeting of its own; then into
// a main window opened again that's still drawing, kept until it listens),
// why it couldn't start said, Ask Chief of Staff, an item of Needs You at it, Bridge AI not ready
// yet said; the meeting's time in the menu bar ticking only while it records there, paused held,
// Show the card, the setting off with only the meeting there, a call started; Windows (a click opens
// the menu, & kept as itself) and Linux (no tray, no item); Hide from the
// menu bar asked first and kept in the settings with the rest of them, and Settings › You › Menu Bar
// bringing it back at once; and each use counted by kind only.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { checks, startKit, electronBin, until, sleep, ROOT, TEST, IS_MAC } from '../lib/harness.mjs'

const { ok, skip, done } = checks('menu-bar')
const require = createRequire(import.meta.url)
const mb = require(path.join(ROOT, 'desktop', 'menubar.js'))
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared', 'telemetry-schema.json'), 'utf8'))
const labels = (items) => (items || []).map((i) => (i.type === 'separator' ? '—' : i.label))
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }

// ---------- The menu, with no app ----------
await part('the menu', async () => {
  const did = []
  const act = new Proxy({}, { get: (_t, k) => (...a) => did.push([k, ...a]) })
  const NOW = new Date(2026, 11, 1, 14, 0).getTime()
  const at = (h, m = 0, day = 0) => new Date(2026, 11, 1 + day, h, m).toISOString()
  const ON = { id: 'Weekly sync|1', title: 'Weekly sync', start: at(13, 45), end: at(14, 30), join: 'https://meet.google.com/abc-defg-hij', now: true }
  const NEXT = { id: 'Design review|2', title: 'Design review', start: at(16), end: at(16, 30), join: null, now: false }
  const nobody = { count: 0, asks: [], more: 0, other: 0, review: 0 }
  const base = { allDay: true, bar: false, word: 'menu bar', needs: nobody, calls: { calendar: 'ok', next: [ON, NEXT], recording: null, prompt: null } }
  const t = (time) => new Date(time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  const all = mb.template(base, act, NOW)
  ok(labels(all).join(' | ') === [`Now: Weekly sync, until ${t(ON.end)}`, 'Join', 'Take notes', `Next: Design review at ${t(NEXT.start)}`, 'Take notes', '—', 'Nothing needs you', '—', 'Focus', '—', 'Ask Chief of Staff…', '—', 'Start recording', 'Open Bridge AI', '—', 'Hide from the menu bar…', 'Quit Bridge AI'].join(' | '),
    'all day: the meeting on now with Join and Take notes, the next (no Join without a link), nothing needs you, Focus, Ask Chief of Staff, Start recording, Open Bridge AI, Hide and Quit', labels(all))
  ok(all.filter((i) => i.label?.startsWith('Now:') || i.label?.startsWith('Next:') || i.label === 'Nothing needs you').every((i) => i.enabled === false), 'what it says (a meeting\'s line, what needs you) can\'t be picked; what it does can')
  all.find((i) => i.label === 'Join').click()
  all.filter((i) => i.label === 'Take notes')[1].click()
  ok(did[0][0] === 'join' && did[0][1] === ON && did[1][0] === 'takeNotes' && did[1][1] === NEXT, 'Join is for the meeting on now, the second Take notes for the next', did)
  ok(mb.meetingLine({ title: 'Standup', start: at(9, 0, 1), end: at(9, 15, 1) }, NOW) === `Next: Standup tomorrow at ${t(at(9, 0, 1))}` && mb.meetingLine({ title: 'Offsite', start: at(9, 0, 3), end: at(10, 0, 3) }, NOW) === `Next: Offsite on ${new Date(at(9, 0, 3)).toLocaleDateString(undefined, { weekday: 'long' })} at ${t(at(9, 0, 3))}`,
    'tomorrow\'s says tomorrow, a later one its day', [mb.meetingLine({ title: 'Standup', start: at(9, 0, 1) }, NOW)])
  ok(mb.meetingLine({ title: 'A very long name for a meeting about the quarterly planning of the platform team', start: at(16), end: at(17) }, NOW).length < 80, 'a long name is cut at a word')
  ok(labels(mb.template({ ...base, calls: { ...base.calls, next: [] } }, act, NOW))[0] === 'No meetings coming up', 'nothing more on the calendar today or tomorrow: said')
  const notYet = labels(mb.template({ ...base, calls: { ...base.calls, next: [], calendar: 'access' } }, act, NOW))
  ok(notYet[0] === "Your calendar isn't connected" && notYet[1] === 'Connect your calendar…', 'a Mac whose calendar Bridge AI may not read: said, with the way to connect it', notYet)
  ok(labels(mb.template({ ...base, calls: { ...base.calls, next: [], calendar: 'error' } }, act, NOW)).slice(0, 2).join() === "Couldn't read your calendar,Open the calendar", 'a read that failed: said, with the calendar')
  const pc = labels(mb.template({ ...base, word: 'system tray', calls: { calendar: null, next: [], recording: null, prompt: null } }, act, NOW))
  ok(pc[0] === 'Nothing needs you' && !pc.some((l) => /calendar|meeting|Join|Take notes/i.test(l)) && pc.includes('Hide from the system tray…'), 'Windows and Linux, with no calendar to read: nothing said of one, and it\'s the system tray', pc)
  ok(labels(mb.template({ ...base, calls: { ...base.calls, next: [], calendar: 'unread' } }, act, NOW))[0] === 'Nothing needs you', 'a calendar not read yet since Bridge AI started: nothing said of it (in a moment it is)')

  // What was passed today: the last three, each that hasn't gone saying so.
  const day = 864e5
  const went = (id, state, at) => ({ id, state, at, kind: 'file', name: `${id}.pdf`, fromYou: true, to: { name: 'My phone' } })
  const passed = mb.passOf?.({ targets: [{ id: 'd1', name: 'My phone', kind: 'phone' }], items: [went('a', 'failed', NOW), went('b', 'waiting', NOW), went('c', 'delivered', NOW), went('d', 'delivered', NOW - 2 * day)] }, NOW)?.recent.map((i) => i.label)
  ok(passed?.join('; ') === 'a.pdf  (to My phone)  · Not passed; b.pdf  (to My phone)  · Waiting; c.pdf  (to My phone)', "Passed Today: one that wasn't passed and one that waits say so, and nothing from another day", passed)

  // What needs you, as the window's title counts it.
  const item = (n, o = {}) => ({ id: `p${n}@1`, paneId: `p${n}`, seq: 1, type: 'permission', text: `Run step ${n}?`, agent: { title: `Agent ${n}` }, machine: null, device: 'Studio', online: true, since: new Date().toISOString(), ...o })
  const data = {
    items: [
      item(1, { text: 'Allow npm test?' }), item(2, { type: 'question', text: null, agent: { title: 'R&D notes' } }), item(3, { machine: 'm1', device: 'Laptop', text: 'Push to main?' }),
      item(4), item(5), item(6), item(7),
      item(8, { active: new Date(Date.now() - 4 * day).toISOString(), since: new Date(Date.now() - 4 * day).toISOString() }), // gone quiet
      item(9, { machine: 'm2', device: 'Desk', online: false }), // its computer can't hear you
      item(10, { type: 'review', text: 'Done' }), item(11, { type: 'failed', text: 'Stopped' }),
    ],
    outside: [{ id: 'o1' }], slack: [], letIn: [{ id: 'd1' }], folders: [], onHome: { here: 1 },
  }
  const focus = await import('../../shared/focus.js')
  const n = mb.needsOf(data, focus)
  ok(n.count === 12 && n.count === focus.needsOf(data).total && n.asks.length === 5 && n.more === 4 && n.other === 3 && n.review === 1, 'counted as the title counts: 8 waiting (one on a computer that\'s offline among them, not one gone quiet for days), a failed run, and 3 more (an app\'s ask, a device to let in, a task on Home); 5 by name; 1 to review', n)
  const nl = labels(mb.template({ ...base, calls: { ...base.calls, next: [] }, needs: n }, act, NOW))
  ok(nl.slice(2, 10).join(' | ') === ['12 need you', 'Agent 1: Allow npm test?', 'R&D notes has a question', 'Agent 3 on Laptop: Push to main?', 'Agent 4: Run step 4?', 'Agent 5: Run step 5?', '7 more in Needs You', '1 to review'].join(' | '),
    'each by its agent and what it asks (or that it asks), on another computer by its name; the rest counted, and finished work to review', nl)
  ok(labels(mb.template({ ...base, needs: mb.needsOf({ items: [item(1)] }, focus) }, act, NOW)).includes('1 needs you'), 'one: 1 needs you')
  ok(labels(mb.template({ ...base, needs: null }, act, NOW)).includes('Looking at what needs you…') && labels(mb.template({ ...base, needs: { error: true } }, act, NOW)).join().includes("Couldn't see what needs you,Open Needs You"), 'not looked at yet, or the look failed: said, never an empty menu')

  // A meeting recording: on the card (its Stop here too), or in the menu bar (at the top, as before).
  const rec = { id: 'm-1', title: 'Weekly sync', status: 'recording', seconds: 75, callEnded: null }
  const onCard = labels(mb.template({ ...base, calls: { ...base.calls, recording: rec } }, act, NOW))
  ok(!onCard.includes('Take notes') && !onCard.includes('Start recording') && onCard.join().includes('Recording: Weekly sync,Stop recording,Open the meeting,Open Bridge AI'), 'a meeting recording, its card on the screen: Recording, Stop recording and the meeting; no Take notes or Start recording', onCard)
  const up = labels(mb.template({ ...base, bar: true, instead: false, calls: { ...base.calls, recording: rec } }, act, NOW))
  ok(up.slice(0, 7).join(' | ') === 'Recording: Weekly sync | Pause | Stop | — | Open the meeting | All meetings | —' && up[7] === 'Show the card' && up.filter((l) => /Stop/.test(l)).length === 1 && up.includes('Nothing needs you'), 'in the menu bar: the meeting first (Pause, Stop, the meeting, Show the card), then the rest, with one Stop', up)
  const ended = labels(mb.template({ ...base, bar: true, instead: true, calls: { ...base.calls, recording: { ...rec, status: 'paused', callEnded: 'ended', callEndedApp: 'Zoom' } } }, act, NOW))
  ok(ended.slice(0, 4).join(' | ') === 'Paused: Weekly sync | The Zoom call ended | Keep recording | Resume' && !ended.includes('Show the card'), 'paused, the call over: said, Keep recording and Resume; in the menu bar instead of the card (the setting), no Show the card', ended)
  const shared = labels(mb.template({ ...base, bar: true, forShare: true, calls: { ...base.calls, recording: rec } }, act, NOW))
  ok(shared.includes('Up here while you share your screen') && shared.includes('Show the card'), 'up there for a share: says so, with Show the card')
  const off = labels(mb.template({ ...base, allDay: false, bar: true, calls: { ...base.calls, recording: rec } }, act, NOW))
  ok(off.join(' | ') === 'Recording: Weekly sync | Pause | Stop | — | Open the meeting | All meetings | — | Show the card', 'the setting off: only the meeting\'s menu, as it was before', off)
  const call = labels(mb.template({ ...base, bar: true, calls: { ...base.calls, prompt: { app: 'Zoom', at: 1, browser: false } } }, act, NOW))
  ok(call.slice(0, 4).join(' | ') === 'Zoom call started | Notes and sound | Notes, sound and screen | Not this one' && labels(mb.template({ ...base, bar: true, calls: { ...base.calls, prompt: { app: 'Chrome', browser: true } } }, act, NOW))[0] === 'A call in Chrome started', "a call started: the card's one choice first", call)
  const going = labels(mb.template({ ...base, bar: true, calls: { ...base.calls, prompt: { app: 'Zoom', at: 1, browser: false, go: { n: 1, choice: 'notes', taken: true } } } }, act, NOW))
  ok(going.slice(0, 2).join(' | ') === 'Zoom call started | Starting notes and sound…' && !going.includes('Not this one'), 'a call a kept choice is starting: said, with nothing to pick', going)
})

// ---------- Where Linux has a tray ----------
await part('Linux', async () => {
  // A stand-in for gdbus and dbus-send: what each says, or not there at all.
  const runner = (said) => (cmd, _args, _o, cb) => { const v = said[cmd]; setImmediate(() => (v == null ? cb(Object.assign(new Error('not found'), { code: 'ENOENT' })) : cb(null, v))) }
  const x11 = { DISPLAY: ':0', XDG_CURRENT_DESKTOP: 'XFCE' }
  const cases = [
    ['a StatusNotifierItem host on the bus (gdbus)', { DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0', XDG_CURRENT_DESKTOP: 'KDE' }, { gdbus: '(true,)\n' }, true],
    ['the same through dbus-send, with no gdbus', { WAYLAND_DISPLAY: 'wayland-0', XDG_CURRENT_DESKTOP: 'sway' }, { 'dbus-send': 'method return time=1\n   boolean true\n' }, true],
    ['none on GNOME (no AppIndicator extension), on X11', { DISPLAY: ':0', XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' }, { gdbus: '(false,)\n' }, false],
    ['none on Wayland', { WAYLAND_DISPLAY: 'wayland-0', DISPLAY: ':0', XDG_CURRENT_DESKTOP: 'Hyprland' }, { gdbus: '(false,)\n' }, false],
    ['an X11 desktop with an older tray (XFCE, LXDE, i3) and no host', x11, { gdbus: '(false,)\n' }, true],
    ['neither tool: as if there were no host', x11, {}, true],
    ['no screen at all', {}, { gdbus: '(true,)\n' }, false],
  ]
  for (const [what, env, said, want] of cases) ok(await mb.linuxTray({ env, run: runner(said) }) === want, `Linux: ${what}: ${want ? 'a tray' : 'none'}`)
})

// ---------- In the built app, and counted ----------
await part('the built app', async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'package.json'), 'utf8'))
  const files = pkg.build.files
  const pics = ['menubarTemplate.png', 'menubarTemplate@2x.png', 'orb.png', 'orb@2x.png', 'menubarWorkTemplate.png', 'menubarWorkTemplate@2x.png', 'orb-work.png', 'orb-work@2x.png'] // private-ok: pictures' @2x names, not addresses
  ok(files.includes('menubar.js') && files.includes('card.js') && files.includes('tray/*.png') && pics.every((f) => fs.existsSync(path.join(ROOT, 'desktop', 'tray', f))), 'menubar.js, card.js (the card it opens) and its pictures go into the built app', files)
  const render = fs.readFileSync(path.join(ROOT, 'desktop', 'render-icons.js'), 'utf8')
  ok(pics.every((f) => render.includes(`'${f}'`)) && render.includes("'menubar.svg'"), 'and the pictures are drawn with the app\'s icon, from desktop/tray/menubar.svg and the mark (render-icons.js)')
  const main = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
  ok(/menuBar\?\.calls\(c, \{ bar: p\.bar, instead: p\.instead, forShare: p\.moved \}\)/.test(main) && /menuBar\?\.fleet\(f\)/.test(main) && !/new Tray\(/.test(main), 'main.js tells it what /api/calls says and what the feed says of agents, and makes no tray of its own')
  const names = Object.values(mb.COUNTS)
  const listed = Object.keys(SCHEMA.counters).filter((k) => k.startsWith('menuBar.'))
  ok(names.length === 12 && names.every((x) => SCHEMA.counters[x]) && listed.every((x) => names.includes(x)), 'every kind of use it counts is on the public list (shared/telemetry-schema.json), and nothing else of it', { names, listed })
  const raw = fs.readFileSync(path.join(ROOT, 'shared', 'telemetry-schema.json'), 'utf8')
  ok(raw === `${JSON.stringify(JSON.parse(raw), null, 2)}\n` && /[^\x00-\x7f]/.test(raw), 'the list kept as it\'s written (two spaces, its own characters, a newline at the end)')
})

// ---------- In real Electron ----------
const electron = electronBin()
async function display() {
  if (process.platform !== 'linux' || process.env.DISPLAY) return {}
  const n = 90 + Math.floor(Math.random() * 400)
  const x = spawn('Xvfb', [`:${n}`, '-screen', '0', '1920x1080x24', '-nolisten', 'tcp'], { stdio: 'ignore' })
  const failed = await new Promise((r) => { x.once('error', () => r(true)); setTimeout(() => r(false), 1000) })
  return failed ? null : { DISPLAY: `:${n}`, xvfb: x }
}
const screenOk = electron ? await display() : null
if (!electron || !screenOk) {
  skip('the menu bar in real Electron', !electron ? "Electron isn't installed (npm install in desktop/, or set BRIDGE_TEST_ELECTRON)" : 'no screen, and no Xvfb to make one')
  process.exit(done().fail ? 1 : 0)
}

// The calendar: a meeting on now (with a link to join), the next later on (its own link), and a
// declined one, an all-day one, a cancelled one and one on a hidden calendar before it, none of
// which is next. As bridgecal says them (the calendar suite's stand-in).
const NOW = Date.now()
const mins = (n) => new Date(NOW + n * 60e3).toISOString()
const ev = (title, start, end, more = {}) => ({ title, calendar: 'Work', start, end, allDay: false, location: '', canceled: false, color: '#1badf8', uid: `uid-${title.toLowerCase().replace(/\W+/g, '-')}`, response: 'accepted', attendees: ['Tester', 'Priya Shah', 'Dan Ruiz'], ...more })
const ON = ev('Weekly platform sync', mins(-10), mins(20), { url: 'https://meet.google.com/abc-defg-hij' })
const NEXT = ev('Design review', mins(95), mins(125), { notes: 'Agenda: the onboarding flow.\nJoin: https://zoom.us/j/123456789' })
const EVENTS = [ON, NEXT,
  ev('Vendor pitch', mins(30), mins(60), { response: 'declined' }),
  { ...ev('Offsite', mins(-600), mins(800)), allDay: true },
  ev('Canceled: Budget check-in', mins(40), mins(70), { canceled: true }),
  { ...ev('Dentist', mins(45), mins(75)), calendar: 'Personal' },
]
const helper = (bin, status = 'granted') => {
  fs.writeFileSync(path.join(bin, 'bridgecal.cjs'), `const fs = require('node:fs'), path = require('node:path')
const c = JSON.parse(fs.readFileSync(path.join(__dirname, 'bridgecal.json'), 'utf8'))
if (process.argv[2] === 'events' && c.status === 'granted') { process.stdout.write(JSON.stringify(c.events)); process.exit(0) }
process.stdout.write(c.status + '\\n')
process.exit(process.argv[2] === 'events' ? 3 : 0)`)
  fs.writeFileSync(path.join(bin, 'bridgecal'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, 'bridgecal.cjs')}" "$@"\n`, { mode: 0o755 })
  fs.writeFileSync(path.join(bin, 'bridgecal.json'), JSON.stringify({ status, events: EVENTS }))
  return path.join(bin, 'bridgecal')
}
// Counted (a counts server set, though nothing is sent: none was told it's on).
const kit = await startKit('menu-bar', {
  env: ({ bin }) => ({ BRIDGE_CALASK: helper(bin), BRIDGE_COUNTS_URL: 'http://127.0.0.1:9', BRIDGE_COUNTS_WRITE_MS: '100' }),
  config: { desktop: { shortcut: 'Alt+CommandOrControl+B' }, calendar: { hidden: ['Personal'] } },
})
const { _electron } = await import('playwright-core')
const env = { ...process.env, KIT_URL: kit.url, KIT_DATA: kit.data, ...(screenOk.DISPLAY ? { DISPLAY: screenOk.DISPLAY } : {}) }
delete env.ELECTRON_RUN_AS_NODE
let el = null
try {
  // ---------- What the server says ----------
  if (IS_MAC) {
    const c0 = await kit.api('/calls')
    ok(c0.menuBar === true && c0.calendar === 'unread' && Array.isArray(c0.next) && c0.next.length === 0, 'on unless turned off; the calendar not read yet since the server started, so no meetings yet (the menu bar never reads it itself)', { menuBar: c0.menuBar, calendar: c0.calendar, next: c0.next })
    await kit.api('/calendar')
    const c1 = await kit.api('/calls')
    const [a, b] = c1.next || []
    ok(c1.calendar === 'ok' && c1.next.length === 2 && a.title === ON.title && a.now === true && a.join === 'https://meet.google.com/abc-defg-hij' && b.title === NEXT.title && b.now === false && b.join === 'https://zoom.us/j/123456789', 'read: the meeting on now with its link, then the next with its own; not the declined, all-day, cancelled or hidden ones before it', c1.next)
    ok(Object.keys(a).sort().join() === 'end,id,join,now,start,title', 'only what the menu shows and acts on, for an answer the app asks for every few seconds', Object.keys(a))
    // A Mac where Bridge AI may not read the calendar.
    const no = await startKit('menu-bar-denied', { env: ({ bin }) => ({ BRIDGE_CALASK: helper(bin, 'denied') }) })
    try {
      await no.api('/calendar').catch(() => null)
      const cd = await no.api('/calls')
      ok(cd.calendar === 'access' && cd.next.length === 0, 'a Mac whose calendar Bridge AI isn\'t allowed to see: said as such (the menu says so, with Connect your calendar)', { calendar: cd.calendar })
    } finally { no.stop() }
  } else {
    const c0 = await kit.api('/calls')
    ok(c0.menuBar === true && c0.calendar === null && c0.next.length === 0, 'no calendar to read on this computer: none said', c0)
  }

  el = await _electron.launch({ executablePath: electron, args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []), path.join(TEST, 'stand-ins', 'menubar-app.cjs')], env, timeout: 60000 })
  await until(() => el.evaluate(() => !!globalThis.ready), 30000, 200)
  const main = await el.firstWindow()
  await main.waitForLoadState('domcontentloaded')
  await until(() => main.evaluate(() => !!document.querySelector('.app, #root > *')), 30000, 200)
  const E = (fn, arg) => el.evaluate(fn, arg)
  const items = (id) => E((_e, id) => globalThis.itemsOf(id), id)
  const pick = (id, label) => E((_e, [id, label]) => globalThis.pick(id, label), [id, label])
  const asked = () => E(() => globalThis.asked.map(([m, p, b]) => [m, p, b]))
  const trayIs = (id) => E((_e, id) => { const t = globalThis.trayOf(id); return t ? { title: t.title, titles: t.titles, tip: t.tip, menus: t.menus, popped: t.popped, empty: t.image.isEmpty(), template: t.image.isTemplateImage(), size: t.image.getSize(), scales: t.image.getScaleFactors() } : null }, id)
  // What the page heard (each event, its detail without its done), the ones that would start
  // something heavy (Chief of Staff, a meeting) held there unless let through. Taken as they're
  // sent, before any of the page's listeners: Chromium calls a window's listeners in the order they
  // were added, capturing or not, so one of the test's after the app's couldn't hold anything (a
  // held Take notes went on to ask for the microphone). And no microphone of this computer's, ever:
  // one asked for is refused, until the made-up one below.
  await main.evaluate(() => {
    window.__heard = []
    window.__hold = new Set(['bridge-open-agent', 'bridge-meeting-start'])
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Not in the tests', 'NotAllowedError') }
    const watched = new Set(['bridge-open-agent', 'bridge-meeting-start', 'bridge-meeting-op', 'bridge-needs-you', 'bridge-open-meeting', 'bridge-open-event'])
    const send = window.dispatchEvent
    window.dispatchEvent = function (e) {
      if (!watched.has(e?.type)) return send.call(this, e)
      const { done: d, ...rest } = e.detail || {}
      window.__heard.push({ n: e.type, detail: rest, done: typeof d === 'function' })
      if (!window.__hold.has(e.type)) return send.call(this, e)
      if (typeof d === 'function') (window.__dones ||= []).push(d)
      return true
    }
  })
  const heard = () => main.evaluate(() => window.__heard)

  // ---------- Its pictures ----------
  const pics = await E(({ nativeImage }, f) => {
    const t = nativeImage.createFromPath(f.template)
    const bm = t.toBitmap({ scaleFactor: 2 })
    let ink = 0, colour = 0
    for (let i = 0; i < bm.length; i += 4) { if (bm[i + 3] > 0) ink++; if (bm[i] || bm[i + 1] || bm[i + 2]) colour++ }
    const o = nativeImage.createFromPath(f.orb)
    const ob = o.toBitmap({ scaleFactor: 2 })
    let tint = 0
    for (let i = 0; i < ob.length; i += 4) if (ob[i + 3] > 200 && Math.abs(ob[i] - ob[i + 2]) > 40) tint++
    return { template: t.isTemplateImage(), size: t.getSize(), scales: t.getScaleFactors(), px2: bm.length / 4, ink, colour, orb: o.getSize(), orbScales: o.getScaleFactors(), orbTemplate: o.isTemplateImage(), tint }
  }, { template: path.join(ROOT, 'desktop', 'tray', 'menubarTemplate.png'), orb: path.join(ROOT, 'desktop', 'tray', 'orb.png') })
  // (Template images are macOS's own: Electron elsewhere loads one as a plain image.)
  ok((pics.template || !IS_MAC) && pics.size.width === 18 && pics.size.height === 18 && pics.scales.includes(1) && pics.scales.includes(2) && pics.px2 === 36 * 36 && pics.ink > 200 && pics.colour === 0, "a Mac's: a template image (macOS colours it for a light or dark menu bar), 18 points with its @2x, black and clear only", pics)
  ok(!pics.orbTemplate && pics.orb.width === 16 && pics.orbScales.includes(2) && pics.tint > 20, "Windows' and Linux's: the sphere in its colours, 16 pixels with its @2x", pics)

  // ---------- A Mac, all day ----------
  await E(() => globalThis.make('mac', { platform: 'darwin' }))
  await E(() => globalThis.look('mac'))
  const t0 = await trayIs('mac')
  ok(!!t0 && (t0.template || !IS_MAC) && !t0.empty && t0.title === '' && t0.tip === 'Bridge AI', 'there once /api/calls answers, with its glyph, nothing beside it, and its name as its tooltip', t0)
  const firstNeeds = await until(async () => (await asked()).filter(([, p]) => p === '/needs-you').length === 1 && (await items('mac')).some((i) => i.label === 'Nothing needs you'), 5000, 100)
  const m0 = labels(await items('mac'))
  if (IS_MAC) {
    const t = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    const nextLine = mb.meetingLine({ title: NEXT.title, start: NEXT.start, end: NEXT.end }, Date.now())
    ok(!!firstNeeds && m0.slice(0, 6).join(' | ') === [`Now: ${ON.title}, until ${t(ON.end)}`, 'Join', 'Take notes', nextLine, 'Join', 'Take notes'].join(' | '), 'its menu: the meeting on now and the next from the calendar, each with Join and Take notes; what needs you, looked at once', m0)
  } else ok(!!firstNeeds && m0[0] === 'Nothing needs you', 'its menu: what needs you, looked at once (no calendar here)', m0)

  // Light: the same answer again (main.js asks every few seconds) makes no new menu, and nothing is
  // asked of the server, nor anything left ticking, while nothing happens.
  const before = await trayIs('mac')
  const n0 = (await asked()).length
  for (let i = 0; i < 3; i++) { await E(() => globalThis.look('mac')); await sleep(500) }
  await sleep(1500)
  const after = await trayIs('mac')
  const idle = (await asked()).slice(n0).filter(([, p]) => p !== '/calls')
  ok(after.menus === before.menus && idle.length === 0 && (await E(() => globalThis.repeating.size)) === 0, 'idle: the same answer again makes no new menu, asks the server nothing, and nothing of it runs on a timer', { menus: [before.menus, after.menus], idle, timers: await E(() => globalThis.repeating.size) })

  // ---------- What needs you, when an agent starts or stops waiting ----------
  const day = 864e5
  const item = (n, o = {}) => ({ id: `p${n}@1`, paneId: `p${n}`, seq: 1, type: 'permission', text: `Run step ${n}?`, agent: { title: `Agent ${n}` }, machine: null, device: 'Studio', online: true, since: new Date().toISOString(), ...o })
  const NEEDS = { items: [item(1, { text: 'Allow npm test?' }), item(2, { machine: 'm1', device: 'Laptop', text: 'Push to main?' }), item(3, { type: 'question', text: null, active: new Date(Date.now() - 5 * day).toISOString() }), item(4, { type: 'review', text: 'Done' })], outside: [{ id: 'o1' }] }
  await E((_e, d) => { globalThis.needsFixture = d }, NEEDS)
  const n1 = (await asked()).filter(([, p]) => p === '/needs-you').length
  await E(() => globalThis.bars.mac.b.fleet({ agents: [{ paneId: 'p1', status: 'blocked', seq: 1 }, { paneId: 'p9', status: 'working', seq: 4 }] }))
  const got = await until(async () => (await items('mac')).some((i) => i.label === '3 need you'), 5000, 100)
  const m1 = labels(await items('mac'))
  ok(!!got && m1.includes('Agent 1: Allow npm test?') && m1.includes('Agent 2 on Laptop: Push to main?') && m1.includes('1 more in Needs You') && m1.includes('1 to review') && !m1.some((l) => l.startsWith('Agent 3')), 'an agent starts waiting (the app\'s feed): looked at at once, each by its agent, the rest counted; one gone quiet left out', m1)
  const tn = await trayIs('mac')
  ok(tn.title === '3' && tn.tip === 'Bridge AI · 3 need you', 'how many need you beside it, and in its tooltip', tn)
  await E(() => globalThis.bars.mac.b.fleet({ agents: [{ paneId: 'p1', status: 'blocked', seq: 1 }, { paneId: 'p9', status: 'working', seq: 5 }] }))
  await sleep(800)
  ok((await asked()).filter(([, p]) => p === '/needs-you').length === n1 + 1, 'the feed again with nobody new waiting (an agent at work moved on): not looked at again')

  // Open: not made again while it's open; what needs you looked at as it closes, for next time.
  const open0 = await trayIs('mac')
  await E(() => globalThis.trayOf('mac').menu.emit('menu-will-show'))
  await E((_e, d) => { globalThis.needsFixture = d }, { items: [item(1, { text: 'Allow npm test?' })] })
  await E(() => globalThis.bars.mac.b.refresh())
  await sleep(900)
  const whileOpen = await trayIs('mac')
  await E(() => globalThis.trayOf('mac').menu.emit('menu-will-close'))
  const closed = await until(async () => (await items('mac')).some((i) => i.label === '1 needs you'), 5000, 100)
  ok(whileOpen.menus === open0.menus && !!closed, 'open, it isn\'t made again under you; once it closes it is, with what needs you now', { open: whileOpen.menus, was: open0.menus })

  // ---------- Its items ----------
  // An item of what needs you: Needs You, at it, the window shown.
  await pick('mac', 'Agent 1: Allow npm test?')
  const h1 = await until(async () => (await heard()).find((x) => x.n === 'bridge-needs-you'), 4000, 100)
  ok(h1?.detail?.paneId === 'p1' && h1.detail.machine === null && (await E(() => globalThis.told.at(-1).show)) === true, 'what needs you: Needs You opens at it, in the window shown', h1)
  await pick('mac', 'Ask Chief of Staff…')
  const h2 = await until(async () => (await heard()).find((x) => x.n === 'bridge-open-agent'), 4000, 100)
  ok(h2?.detail?.paneId === 'chief' && h2.detail.view === 'chat' && (await E(() => globalThis.told.at(-1).show)) === true, 'Ask Chief of Staff: its chat, in the window shown', h2)

  if (IS_MAC) {
    // Join: the link in its own app, and the server told (the next call is likely this one).
    await pick('mac', 'Join')
    const joined = await until(async () => (await asked()).find(([m, p]) => m === 'POST' && p === '/calendar/joined'), 4000, 100)
    ok((await E(() => globalThis.links)).includes('https://meet.google.com/abc-defg-hij') && joined?.[2]?.id === `${ON.title}|${new Date(ON.start).toISOString()}`, 'Join: the meeting\'s link in its own app, and the server told which one', { links: await E(() => globalThis.links), joined })
    // Take notes, with the page not starting it: why, said.
    await pick('mac', 'Take notes')
    const h3 = await until(async () => (await heard()).find((x) => x.n === 'bridge-meeting-start'), 6000, 100)
    ok(h3?.detail?.title === ON.title && h3.detail.event?.attendees?.includes('Priya Shah') && h3.done, 'Take notes: the meeting starts for the whole calendar event (its people and invite), and the page says how it went', h3)
    await main.evaluate(() => window.__dones.shift()('The microphone is blocked. Allow it for Bridge AI, then try again.'))
    const why = await until(async () => (await E(() => globalThis.dialogs)).find((d) => d.message === "Couldn't start taking notes"), 4000, 100)
    ok(why?.detail === 'The microphone is blocked. Allow it for Bridge AI, then try again.' && why.type === 'warning', "it couldn't start: said why, not left doing nothing", why)

    // Now for real, in the kit's page, from a made-up microphone (a tone: no device is opened).
    await main.evaluate(() => {
      window.__hold.delete('bridge-meeting-start')
      navigator.mediaDevices.getUserMedia = async () => { const ctx = new AudioContext(); const o = ctx.createOscillator(); const d = ctx.createMediaStreamDestination(); o.connect(d); o.start(); return d.stream }
    })
    const d0 = (await E(() => globalThis.dialogs)).length
    await pick('mac', 'Take notes')
    // (Recording on the server and in the page both: Stop recording while the page's recorder was
    // still starting went to the server alone, and the page took it up after, still recording it
    // when Start recording came, which it then took as that one: PR #488's macOS run.)
    const recording = async () => { const c = await kit.api('/calls'); return c.recording?.status === 'recording' && await E(() => globalThis.pageRecording) ? c : null }
    const recNow = await until(recording, 20000, 300)
    ok(recNow?.recording?.title === ON.title, 'Take notes for real: the meeting records in the page, named after its event', recNow?.recording)
    await E(() => globalThis.look('mac'))
    const mr = labels(await items('mac'))
    ok(mr.includes(`Recording: ${ON.title}`) && mr.includes('Stop recording') && !mr.includes('Take notes') && !mr.includes('Start recording') && (await E(() => globalThis.dialogs.length)) === d0, 'its menu then: Recording, Stop recording and the meeting, no Take notes; nothing said wrong', { mr, said: (await E(() => globalThis.dialogs)).slice(d0) })
    await pick('mac', 'Stop recording')
    const stopped = await until(async () => !(await kit.api('/calls')).recording && !(await E(() => globalThis.pageRecording)), 20000, 300)
    ok(!!stopped, 'Stop recording: it stops, in the page too')
    await E(() => globalThis.look('mac'))
    const d1 = (await E(() => globalThis.dialogs)).length
    ok(await pick('mac', 'Start recording'), 'Start recording is there again')
    const rec2 = await until(recording, 20000, 300)
    ok(!!rec2 && /^Meeting, /.test(rec2.recording.title), 'Start recording: a meeting of its own, named for when', { rec: rec2?.recording, said: (await E(() => globalThis.dialogs)).slice(d1), heard: (await heard()).slice(-3) })
    await E(() => globalThis.look('mac'))
    await pick('mac', 'Stop recording')
    await until(async () => !(await kit.api('/calls')).recording && !(await E(() => globalThis.pageRecording)), 20000, 300)
    await E(() => globalThis.look('mac'))

    // Stop recording while the page's recorder is still starting (its sound's worklet held back, as a
    // slow computer's is): it wins. The meeting stops at once, the page never takes it up and nothing
    // is recorded after; Start recording straight after is a meeting of its own, both while the
    // stopped one is still being let go and once its recorder is up. (It went to the server alone,
    // the page took the meeting up after, and a Start then was taken as that one: BR-139.)
    await main.evaluate(() => {
      const gum = navigator.mediaDevices.getUserMedia // the tone, above
      window.__mics = []
      navigator.mediaDevices.getUserMedia = async (k) => { const s = await gum(k); window.__mics.push(s); return s }
      const add = AudioWorklet.prototype.addModule
      AudioWorklet.prototype.addModule = async function (...a) { if (window.__recHold) { window.__waiting = true; await window.__recHold; window.__waiting = false } return add.apply(this, a) }
    })
    const hold = () => main.evaluate(() => { window.__recHold = new Promise((r) => { window.__recGo = r }) })
    const letGo = () => main.evaluate(() => { window.__recHold = null; window.__recGo?.() })
    // (The page's mic: the call's sound, audio-them, is the server's own, from before Stop.)
    const sound = (id) => fs.readdirSync(path.join(kit.data, 'meetings', id)).filter((f) => /^audio-you/.test(f))
    const micsLive = () => main.evaluate(() => window.__mics.filter((s) => s.getTracks().some((t) => t.readyState === 'live')).length)
    // Start recording, held as it starts: the meeting the server made, once the menu says so.
    const heldStart = async () => {
      await hold()
      await E(() => globalThis.look('mac'))
      ok(await pick('mac', 'Start recording'), 'Start recording is there')
      const c = await until(async () => { const x = await kit.api('/calls'); return x.recording?.status === 'recording' && await main.evaluate(() => !!window.__waiting) ? x.recording : null }, 20000, 200)
      await E(() => globalThis.look('mac'))
      return c
    }
    const d3 = (await E(() => globalThis.dialogs)).length
    const r0 = (await E(() => globalThis.pageRecorded)).length
    const s1 = await heldStart()
    const stopThere = labels(await items('mac')).includes('Stop recording')
    await pick('mac', 'Stop recording')
    const off1 = await until(async () => !(await kit.api('/calls')).recording, 5000, 100)
    await E(() => globalThis.look('mac'))
    ok(!!s1 && stopThere && !!off1, 'Stop recording while the page\'s recorder is still starting: the meeting stops at once', { s1, stopThere })
    ok(await pick('mac', 'Start recording'), 'Start recording is there again at once')
    await sleep(500)
    await letGo()
    const s2 = await until(async () => { const c = await recording(); return c && c.recording.id !== s1?.id ? c.recording : null }, 20000, 300)
    ok(!!s2 && /^Meeting, /.test(s2.title) && (await E(() => globalThis.pageRecorded)).slice(r0).join() === s2.id, 'Start recording straight after, the stopped one still being let go: a meeting of its own records in the page, and the stopped one was never taken up', { s2, recorded: (await E(() => globalThis.pageRecorded)).slice(r0), s1: s1?.id })
    await E(() => globalThis.look('mac'))
    await pick('mac', 'Stop recording')
    await until(async () => !(await kit.api('/calls')).recording && !(await E(() => globalThis.pageRecording)), 20000, 300)
    const s3 = await heldStart()
    await pick('mac', 'Stop recording')
    const off3 = await until(async () => !(await kit.api('/calls')).recording, 5000, 100)
    await letGo()
    await sleep(300)
    await E(() => globalThis.look('mac'))
    ok(await pick('mac', 'Start recording'), 'Start recording is there again, the recorder just up')
    const s4 = await until(async () => { const c = await recording(); return c && c.recording.id !== s3?.id ? c.recording : null }, 20000, 300)
    ok(!!s3 && !!off3 && !!s4 && (await E(() => globalThis.pageRecorded)).slice(r0).join() === [s2?.id, s4.id].join(), 'Start recording within a second of Stop, the recorder just up: a meeting of its own, not the stopped one', { s3: s3?.id, s4, recorded: (await E(() => globalThis.pageRecorded)).slice(r0) })
    await E(() => globalThis.look('mac'))
    await pick('mac', 'Stop recording')
    await until(async () => !(await kit.api('/calls')).recording && !(await E(() => globalThis.pageRecording)), 20000, 300)
    // A phone's Stop meanwhile (the meeting's page there stops it through the server).
    const s5 = await heldStart()
    if (s5) await kit.api(`/meetings/${s5.id}/stop`, {})
    const off5 = await until(async () => !(await kit.api('/calls')).recording, 5000, 100)
    await letGo()
    await sleep(3000)
    ok(!!s5 && !!off5 && !(await E(() => globalThis.pageRecording)) && (await E(() => globalThis.pageRecorded)).slice(r0).join() === [s2?.id, s4?.id].join(), 'a phone\'s Stop while the page\'s recorder is still starting: the page never takes it up', { s5: s5?.id, recorded: (await E(() => globalThis.pageRecorded)).slice(r0) })
    await sleep(1000)
    const left = { s1: s1 && sound(s1.id), s3: s3 && sound(s3.id), s5: s5 && sound(s5.id), live: await micsLive(), said: (await E(() => globalThis.dialogs)).slice(d3) }
    ok(left.s1?.length === 0 && left.s3?.length === 0 && left.s5?.length === 0 && left.live === 0 && left.said.length === 0, 'nothing of the stopped ones was recorded, every mic it opened is let go, and nothing was said wrong', left)
    await E(() => globalThis.look('mac'))

    // The main window closed: Start recording opens it again and tells it once it's loaded (main.js
    // mainReady), while it's still drawing (its words held back 4 s, as a slow computer's are). It
    // was lost there; now the window keeps it until it listens (src/windowEvents.js): the meeting
    // records, the window shows it, and it started once.
    const had = (await kit.api('/meetings')).meetings.length
    const d2 = (await E(() => globalThis.dialogs)).length
    await E(() => { globalThis.closed = { holdMs: 4000 } })
    await pick('mac', 'Start recording')
    const rec3 = await until(recording, 30000, 300)
    const inOpened = (js) => E((_e, js) => globalThis.openedWin?.webContents.executeJavaScript(js), js).catch(() => null)
    const shown = rec3 && await until(() => inOpened(`document.querySelector('.mt-view .mt-title')?.value || ''`), 15000, 300)
    await sleep(1500)
    const made = (await kit.api('/meetings')).meetings.length - had
    ok(!!rec3 && /^Meeting, /.test(rec3.recording.title) && shown === rec3.recording.title && made === 1 && (await E(() => globalThis.dialogs)).length === d2, 'Start recording into a main window just opened, still drawing: kept until it listens, the meeting records and the window shows it, started once and nothing said wrong', { rec: rec3?.recording, shown, made, said: (await E(() => globalThis.dialogs)).slice(d2), drawn: await inOpened('document.getElementById(\'root\').childElementCount') })
    await E(() => globalThis.look('mac'))
    await pick('mac', 'Stop recording')
    await until(async () => !(await kit.api('/calls')).recording && !(await E(() => globalThis.pageRecording)), 20000, 300)
    await E(() => { globalThis.openedWin?.destroy(); globalThis.openedWin = null })
    await E(() => globalThis.look('mac'))
  }

  // Bridge AI's server not there yet: said.
  await E(() => { globalThis.serverGone = true })
  await pick('mac', 'Ask Chief of Staff…')
  const notReady = await until(async () => (await E(() => globalThis.dialogs)).find((d) => d.message === "Bridge AI isn't ready yet"), 4000, 100)
  ok(!!notReady, "Bridge AI's server not there yet: said, rather than nothing happening", notReady)
  await E(() => { globalThis.serverGone = false })

  // ---------- The meeting's time in the menu bar ----------
  const rec = { id: 'm-up', title: 'Quarterly plan', status: 'recording', seconds: 125, callEnded: null }
  const base = await kit.api('/calls')
  await E((_e, c) => globalThis.feed('mac', c, { bar: true }), { ...base, recording: rec, prompt: null })
  await sleep(1200)
  const ticking = await trayIs('mac')
  const top = labels(await items('mac'))
  ok(/^● 2:0[6-9]$/.test(ticking.title) && (await E(() => globalThis.repeating.size)) === 1 && top.slice(0, 3).join() === 'Recording: Quarterly plan,Pause,Stop' && top.includes('Show the card') && !ticking.empty, 'a meeting recording up there: its time beside the glyph, ticking (its one timer), Pause and Stop at the top of the menu', { title: ticking.title, top })
  await E((_e, c) => globalThis.feed('mac', c, { bar: true }), { ...base, recording: { ...rec, status: 'paused', seconds: 130 }, prompt: null })
  const p1 = (await trayIs('mac')).title
  await sleep(1300)
  ok(/^❚❚ 2:/.test(p1) && (await trayIs('mac')).title === p1 && (await E(() => globalThis.repeating.size)) === 0, 'paused: held where it was, and nothing ticking', p1)
  await pick('mac', 'Show the card')
  ok((await E(() => globalThis.did.at(-1)))[0] === 'showCard' && !labels(await items('mac')).includes('Pause') && (await E(() => globalThis.repeating.size)) === 0, 'Show the card: the card back, the meeting off the menu bar, the glyph stays', await items('mac'))
  // A call started, with the card in the menu bar.
  await E((_e, c) => globalThis.feed('mac', c, { bar: true }), { ...base, recording: null, prompt: { app: 'Zoom', at: Date.now(), browser: false } })
  ok((await trayIs('mac')).title === 'Take notes?' && labels(await items('mac')).slice(0, 4).join() === 'Zoom call started,Notes and sound,Notes, sound and screen,Not this one', "a call started: Take notes? beside it, and the card's one choice first")
  await E((_e, c) => globalThis.feed('mac', c, {}), { ...base, recording: null, prompt: null })

  // ---------- Hide from the menu bar ----------
  await E(() => { globalThis.answers.push(1) })
  await pick('mac', 'Hide from the menu bar…')
  const q = await until(async () => (await E(() => globalThis.dialogs)).find((d) => d.type === 'question'), 4000, 100)
  ok(q?.message === 'Hide Bridge AI from the menu bar?' && q.detail === 'You can put it back in Settings › You › Menu Bar.' && !!(await trayIs('mac')), 'Hide from the menu bar asks first, saying where to put it back; Cancel leaves it', q)
  await E(() => { globalThis.answers.push(0) })
  await pick('mac', 'Hide from the menu bar…')
  const gone = await until(async () => !(await trayIs('mac')), 5000, 100)
  const cfg = JSON.parse(fs.readFileSync(path.join(kit.data, 'config.json'), 'utf8'))
  ok(!!gone && cfg.desktop?.menuBar === false && cfg.desktop?.shortcut === 'Alt+CommandOrControl+B' && (await kit.api('/calls')).menuBar === false, 'Hide: gone at once, and off in the settings (the rest of the app\'s own settings kept)', cfg.desktop)
  await E(() => globalThis.look('mac'))
  ok(!(await trayIs('mac')), 'and stays gone')
  // The meeting's time still goes up there with it off (as before), and only its own menu.
  await E((_e, c) => globalThis.feed('mac', c, { bar: true }), { ...base, menuBar: false, recording: rec, prompt: null })
  const only = await trayIs('mac')
  ok(only?.empty && /^● /.test(only.title) && labels(await items('mac')).at(-1) === 'Show the card' && !labels(await items('mac')).includes('Ask Chief of Staff…'), 'off: a meeting recording in the menu bar is still there, its time alone (no glyph), with only its own menu', { only, items: await items('mac') })
  await E((_e, c) => globalThis.feed('mac', c, {}), { ...base, menuBar: false, recording: null, prompt: null })
  ok(!(await trayIs('mac')), 'and gone again when it stops')

  // ---------- Settings › You › Menu Bar ----------
  // (Asked again until Settings is there: the page may still be setting itself up.)
  const sw = await until(() => main.evaluate(() => {
    const s = document.querySelector('.modal.settings [data-setting="menu-bar"]')
    if (!document.querySelector('.modal.settings')) window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'menu-bar' } }))
    return s ? { label: s.querySelector('b')?.textContent, on: s.querySelector('input').checked, hint: s.querySelector('.muted')?.textContent } : null
  }), 20000, 300)
  ok(sw?.label === (IS_MAC ? 'Menu Bar' : 'System Tray') && sw.on === false && /what needs you, and Ask/.test(sw.hint), 'Settings › You: Menu Bar (System Tray on Windows and Linux), off as it was hidden, saying what it has', sw)
  await main.evaluate(() => document.querySelector('.modal.settings [data-setting="menu-bar"] input').click())
  const back = await until(async () => !!(await trayIs('mac')) && (await E(() => globalThis.looks)) >= 1, 8000, 100)
  ok(!!back && JSON.parse(fs.readFileSync(path.join(kit.data, 'config.json'), 'utf8')).desktop?.menuBar === true, 'turned on there: back in the menu bar at once, and on in the settings', await E(() => globalThis.looks))

  // ---------- Windows ----------
  await E(() => globalThis.make('win', { platform: 'win32' }))
  await E((_e, d) => { globalThis.needsFixture = d }, { items: [item(1, { agent: { title: 'R&D notes' }, text: 'Allow it?' })] })
  await E((_e, c) => globalThis.feed('win', c, {}), { ...base, calendar: null, next: [], recording: null, prompt: null })
  await until(async () => (await items('win'))?.some((i) => i.label.startsWith('R&&D')), 5000, 100)
  const w = await trayIs('win')
  const wl = labels(await items('win'))
  ok(!w.template && w.size.width === 16 && w.titles === 0 && w.tip === 'Bridge AI · 1 needs you' && wl.includes('R&&D notes: Allow it?') && wl.includes('Hide from the system tray…') && !wl.some((l) => /meeting|Join/.test(l) && l !== 'Start recording'), "Windows: the sphere, its count in the tooltip (no text beside it there), an & kept as itself, the system tray's words, no calendar", { w, wl })
  await E(() => { globalThis.trayOf('win').emit('click') })
  ok((await trayIs('win')).popped === 1, 'a click opens its menu, as a right-click does')
  await pick('win', 'Open Bridge AI')
  ok((await E(() => globalThis.did.at(-1)))[0] === 'showApp', 'Open Bridge AI: the window')
  ok((await E(() => globalThis.bars.win.b.status())).can === true, 'and Settings offers it there')

  // ---------- Linux ----------
  await E(() => { globalThis.make('linux-none', { platform: 'linux', host: false }); globalThis.make('linux', { platform: 'linux', host: true }) })
  await sleep(200)
  await E((_e, c) => { globalThis.feed('linux-none', c, {}); globalThis.feed('linux', c, {}) }, { ...base, calendar: null, next: [], recording: null, prompt: null })
  const ln = await E(() => globalThis.bars['linux-none'].b.status())
  const ly = await trayIs('linux')
  ok(!(await trayIs('linux-none')) && ln.can === false && ln.word === 'system tray', 'Linux with no tray on the desktop: none, and Settings doesn\'t offer it', ln)
  ok(!!ly && !ly.template && ly.size.width === 32, 'Linux with one: the sphere at 32 pixels, as the desktop sizes it', ly)

  // ---------- Counted by kind ----------
  await kit.api('/counts/add', { name: 'menuBar.notAKind' })
  await sleep(400)
  const counted = (await kit.api('/counts/preview')).report?.counts || {}
  const want = ['menuBar.opened', 'menuBar.needsYou', 'menuBar.ask', 'menuBar.meeting', 'menuBar.hidden', 'menuBar.openApp', ...(IS_MAC ? ['menuBar.join', 'menuBar.takeNotes', 'menuBar.record', 'menuBar.stop'] : [])]
  ok(want.every((k) => SCHEMA.buckets.includes(counted[k])) && !counted['menuBar.notAKind'] && !Object.keys(counted).some((k) => /p1|Agent|Weekly|Laptop/.test(k)), 'each use counted by its kind (opened, Join, Take notes, Ask, Needs You…), never what it was about; a name off the list not at all', counted)
  ok((await asked()).filter(([, p]) => p === '/counts/add').every(([, , b]) => Object.values(mb.COUNTS).includes(b.name)), 'and it sends only names on the list')
} catch (x) {
  ok(false, `crashed: ${x.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await el?.close().catch(() => {})
  kit.stop()
  screenOk?.xvfb?.kill()
}
process.exit(done().fail ? 1 : 0)
