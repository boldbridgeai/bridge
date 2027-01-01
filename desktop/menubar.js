// Bridge AI in the menu bar all day (a Mac), or in the system tray (Windows, and Linux where the
// desktop shows one): its glyph, whose click opens the one card (card.js, src/card/): what needs you
// with its answers, the meeting that's on or next, what's at work, a box for the Chief of Staff and
// the quick actions. A right-click opens the menu, and so does a click where there's no card (Linux,
// whose trays often have only a menu) or it can't come. In the menu your next meeting with Join and Take notes, what
// needs you (each opening at it in the app), a tool's long job while it runs (how far it's got, Stop,
// and Tools), Ask Chief of Staff, Start or Stop recording and Open Bridge AI. On unless turned off: Settings › You › Menu Bar (System Tray on Windows and Linux), or
// Hide from the menu bar in its menu.
// It's the same item as the meeting's time in the menu bar (Settings › Meetings & Voice › The
// floating card, In the menu bar instead, or the card moved up there for a share: floatshare.js
// place's bar): while a meeting records there, or a call has started, its time or Take notes? is
// beside the glyph and Pause, Stop and the rest are at the top of the menu, as before.
//
// The glyph: a small dot on it while agents or tools work; beside it on a Mac the meeting's time while
// it records, Take notes? when a call starts, else how many need you, and nothing when none do.
//
// Light: nothing here runs on a timer. What it shows is what the app already has:
//   /api/calls, which main.js asks for the floating card: the meeting recording, a call started, the
//     next meetings from the calendar as last read for the app (server/meetprep.js upcoming), and
//     whether it's turned on;
//   the app's own feed (the fleet), which says when an agent starts or stops waiting on you: then,
//     and as the menu closes (so it's current the next time), /api/needs-you, as the inbox reads it,
//     and /api/passit, for Pass to Your Devices (server/passit.js): Send What I Copied to each of
//     your devices, and the last few passed; and the tools' jobs as they move (event: tools: jobs()).
// The meeting's time ticks once a second only while one records.
//
// Focus (src/focusmode.js; /api/calls focus): a switch in the menu, the same one as the app's and
// your phones'. While it's on, the menu keeps what needs you and a meeting that's on now (or
// recording), and leaves out the meetings after it, Pass to Your Devices and what's to review.
//
// create({ Tray, Menu, nativeImage, platform, api, tellMain, openLink, ask, focus, showCard, showApp,
// quit, settingsAt, trayHost, icons, appName, notify, look }):
//   api(path, { method, body })  the app's own server (main.js: its key), the answer's JSON; throws
//                                with the server's words when it says no
//   tellMain(js, show)           runs js in the main window's page (made if it was closed; shown when
//                                show), its answer; null when Bridge AI's server isn't there yet
//   openLink(url)                a link in its own app (Join)
//   ask(options)                 dialog.showMessageBox, for a question or what went wrong
//   focus()                      shared/focus.js (a promise): what counts as needing you, and as quiet
//   showCard(forShare)           the floating card back, from the menu bar
//   showApp(), quit()            the main window in front; Quit
//   settingsAt()                 "Settings › You" in English (shared/places.js)
//   notify(title, body)          a quiet notification (Pass It: passed, or waiting)
//   trayHost()                   Linux: whether the desktop shows a tray (default: linuxTray)
//   look()                       /api/calls looked at again now (Show in Dock: the Dock icon back)
//   card                         the card's window (card.js): { warm, toggle, close, tidy }; none: the
//                                menu on every click
//   shot, talk                   a picture of the screen, and Talk (main.js); shot none: no Screenshot here
// Returns { calls, unbar, fleet, refresh, jobs, status, live, tray, template, snapshot, do, fail, stop }.
const path = require('node:path')
const fs = require('node:fs')
const { execFile } = require('node:child_process')

const ICONS = path.join(__dirname, 'tray')
// What needs you, by name, at most; the rest are counted.
const SHOWN = 5
// Every kind of use the usage stats count (shared/telemetry-schema.json, menuBar.*).
const COUNTS = {
  opened: 'menuBar.opened', join: 'menuBar.join', takeNotes: 'menuBar.takeNotes', record: 'menuBar.record', stop: 'menuBar.stop',
  meeting: 'menuBar.meeting', needsYou: 'menuBar.needsYou', ask: 'menuBar.ask', openApp: 'menuBar.openApp', calendar: 'menuBar.calendar', hidden: 'menuBar.hidden',
  tools: 'menuBar.tools',
}

// Cut at a word, with "…", past n characters.
const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= n) return t
  const c = t.slice(0, n - 1)
  return `${(c.slice(0, c.lastIndexOf(' ')) || c).replace(/[\s,;:.-]+$/, '')}…`
}
const clock = (s) => { const t = Math.max(0, Math.floor(s)); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), ss = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}` }
const timeOf = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// A meeting's line: "Now: Weekly sync, until 3:30 PM", "Next: Design review at 4:00 PM", "Next:
// Standup tomorrow at 9:00 AM".
function meetingLine(m, now = Date.now()) {
  const title = clip(m.title || 'A meeting', 48)
  if (m.now) return `Now: ${title}, until ${timeOf(m.end)}`
  const s = new Date(m.start)
  const d = new Date(now)
  const tomorrow = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)
  const day = sameDay(s, d) ? '' : sameDay(s, tomorrow) ? ' tomorrow' : ` on ${s.toLocaleDateString(undefined, { weekday: 'long' })}`
  return `Next: ${title}${day} at ${timeOf(m.start)}`
}

// What needs you, from /api/needs-you (server/needsyou.js, as the inbox reads it): the number the
// window's title says, counted by the same rule (focus: shared/focus.js, needsOf and isQuiet), with the
// first few agents by name and the rest said to be in Needs You. Finished work to look over is said
// apart. null: nothing to go by.
function needsOf(d, focus) {
  if (!d || typeof d !== 'object' || !focus) return null
  const c = focus.needsOf(d)
  return {
    count: c.total,
    asks: c.items.slice(0, SHOWN).map((i) => ({ paneId: String(i.paneId || ''), machine: i.machine || null, device: i.machine ? i.device || null : null, ...(i.online === false ? { off: true } : {}), type: i.type, agent: i.agent?.title || null, text: i.text || null })),
    more: Math.max(0, c.items.length - SHOWN),
    other: c.total - c.items.length,
    review: (Array.isArray(d.items) ? d.items : []).filter((i) => i?.type === 'review' && i.online !== false && !focus.isQuiet(i)).length,
  }
}
// A job's line: "Compress PDF · Contract.pdf: 64%".
function jobLine(j) {
  const f = j.fraction != null ? j.fraction : j.total > 1 ? j.done / j.total : null
  const what = j.files?.length ? `${j.name} · ${j.files.length > 1 ? `${j.files.length} files` : j.files[0]}` : j.name
  return `${clip(what, 56)}: ${f == null ? 'working…' : `${Math.round(f * 100)}%`}`
}
const askLine = (a) => {
  const who = `${a.agent || 'An agent'}${a.device ? ` on ${a.device}${a.off ? ' (offline)' : ''}` : ''}`
  return clip(a.text ? `${who}: ${a.text}` : `${who} ${a.type === 'permission' ? 'asks for your OK' : a.type === 'failed' ? 'stopped with an error' : a.type === 'signin' ? 'needs you to sign in' : 'has a question'}`, 72)
}

// Pass to Your Devices, from /api/passit: where things can go (four at most) and the last three
// passed today, each saying when it hasn't gone (as the card has it: src/card/window.jsx passedOf). can:
// this computer's clipboard can be read (else each opens Pass It, with its box).
const NOT_GONE = { waiting: 'Waiting', sending: 'Sending', failed: 'Not passed', expired: 'Not passed' }
function passOf(d, now = Date.now()) {
  if (!d || !Array.isArray(d.targets) || !d.targets.length) return null
  const today = (i) => i.at == null || new Date(i.at).toDateString() === new Date(now).toDateString()
  const recent = (Array.isArray(d.items) ? d.items : []).filter(today).slice(0, 3).map((i) => {
    const what = i.kind === 'file' || i.kind === 'image' ? i.name : i.preview
    const where = i.fromYou ? `to ${i.to?.name}` : i.from?.name
    return { id: i.id, state: i.state || null, label: `${clip(what || 'Something', 40)}  (${where || ''})${NOT_GONE[i.state] ? `  · ${NOT_GONE[i.state]}` : ''}` }
  })
  return { can: !!d.clipboard?.read, targets: d.targets.slice(0, 4).map((t) => ({ id: t.id, name: String(t.name || 'Device'), kind: t.kind })), recent }
}

// The menu, as Electron's template (each item's ref: what it acts on, so a menu is made again only
// when what it shows or does changes). s: { calls, bar, instead, forShare, allDay, needs, word };
// act: what each item does, by kind.
function template(s, act, now = Date.now()) {
  const items = []
  const sep = () => { if (items.length && items[items.length - 1].type !== 'separator') items.push({ type: 'separator' }) }
  const c = s.calls || {}
  const focus = c.focus === true
  const r = c.recording || null
  const paused = r?.status === 'paused'
  const title = (t) => clip(t || 'Meeting', 48)
  // The meeting in the menu bar, at the top (as it was before Bridge AI was up here all day).
  if (s.bar && r) {
    items.push({ label: `${paused ? 'Paused' : 'Recording'}: ${title(r.title)}`, enabled: false })
    if (r.callEnded) {
      items.push({ label: r.endWhy === 'over' ? "Its time is up, and it's gone quiet" : r.endWhy === 'quiet' ? 'Nobody has said anything for a while' : r.callEndedApp ? `The ${r.callEndedApp} call ended` : 'The call ended', enabled: false })
      items.push({ label: 'Keep recording', click: () => act.meeting('keep', r.id), ref: r.id })
    }
    items.push(paused ? { label: 'Resume', click: () => act.meeting('resume', r.id), ref: r.id } : { label: 'Pause', click: () => act.meeting('pause', r.id), ref: r.id })
    items.push({ label: 'Stop', click: () => act.stop(r.id), ref: r.id })
    sep()
    items.push({ label: 'Open the meeting', click: () => act.openMeeting({ id: r.id }), ref: r.id })
    items.push({ label: 'All meetings', click: () => act.openMeeting({ list: true }) })
    if (!s.instead) {
      sep()
      if (s.forShare) items.push({ label: 'Up here while you share your screen', enabled: false })
      items.push({ label: 'Show the card', click: () => act.showCard(s.forShare), ref: s.forShare })
    }
  } else if (s.bar && c.prompt) {
    items.push({ label: `${c.prompt.browser ? `A call in ${c.prompt.app}` : `${c.prompt.app} call`} started`, enabled: false })
    // The call card's one choice (src/components/meetings/choice.jsx), its Always kept to the card.
    // A rule's choice starting: said instead.
    if (c.prompt.go && !c.prompt.go.failed && !c.prompt.go.late) items.push({ label: c.prompt.go.choice === 'screen' ? 'Starting notes, sound and screen…' : 'Starting notes and sound…', enabled: false })
    else {
      items.push({ label: 'Notes and sound', click: () => act.takeNotesForCall(c.prompt.app, 'notes'), ref: c.prompt.app })
      items.push({ label: 'Notes, sound and screen', click: () => act.takeNotesForCall(c.prompt.app, 'screen'), ref: c.prompt.app })
      items.push({ label: 'Not this one', click: () => act.meeting('dismiss', null) })
    }
  }
  if (!s.allDay) return items

  // A tool's job running (or more), wherever it was started: how far it's got, Stop, and Tools.
  const jobs = Array.isArray(s.jobs) ? s.jobs : []
  if (jobs.length) {
    sep()
    for (const j of jobs.slice(0, 3)) {
      items.push({ label: jobLine(j), enabled: false })
      items.push({ label: 'Stop', click: () => act.stopJob(j), ref: j.id })
    }
    if (jobs.length > 3) items.push({ label: `${jobs.length - 3} more running`, enabled: false })
    items.push({ label: s.awake ? 'Keeping this computer awake until it\'s done' : 'Keeps going with the window closed', enabled: false })
    items.push({ label: 'Open Tools', click: () => act.tools() })
  }

  // Your next meetings (on a Mac, from its calendar as Bridge AI last read it). calendar: null where
  // there's no calendar to read (Windows, Linux), and nothing's said of one.
  sep()
  const next = (Array.isArray(c.next) ? c.next : []).filter((m) => !focus || m.now)
  const cal = c.calendar || null
  // (Focus: only a meeting on now; nothing said of the rest, or of the calendar.)
  if (next.length || (cal === 'ok' && !focus)) {
    if (!next.length) items.push({ label: 'No meetings coming up', enabled: false })
    for (const m of next) {
      items.push({ label: meetingLine(m, now), enabled: false })
      if (m.join) items.push({ label: 'Join', click: () => act.join(m), ref: [m.id, m.join] })
      // (While one records, Stop and the meeting are in this menu or on the card.)
      if (!r) items.push({ label: 'Take notes', click: () => act.takeNotes(m), ref: [m.id, m.title, m.start] })
    }
  } else if (!focus && ['access', 'setup', 'error'].includes(cal)) {
    items.push({ label: cal === 'error' ? "Couldn't read your calendar" : "Your calendar isn't connected", enabled: false })
    items.push({ label: cal === 'error' ? 'Open the calendar' : 'Connect your calendar…', click: () => act.calendar() })
  }

  // What needs you.
  sep()
  const n = s.needs
  if (!n) items.push({ label: 'Looking at what needs you…', enabled: false })
  else if (n.error) {
    items.push({ label: "Couldn't see what needs you", enabled: false })
    items.push({ label: 'Open Needs You', click: () => act.needs(null) })
  } else {
    items.push({ label: n.count ? `${n.count} ${n.count === 1 ? 'needs' : 'need'} you` : 'Nothing needs you', enabled: false })
    for (const a of n.asks) items.push({ label: askLine(a), click: () => act.needs(a), ref: [a.paneId, a.machine] })
    if (n.more + n.other) items.push({ label: `${n.more + n.other} more in Needs You`, click: () => act.needs(null) })
    if (n.review && !focus) items.push({ label: `${n.review} to review`, click: () => act.needs(null) })
  }
  // Focus: one switch, the app's and your phones' too.
  sep()
  items.push({ label: 'Focus', type: 'checkbox', checked: focus, click: () => act.focus(!focus), ref: ['focus', focus] })

  // Pass to Your Devices (server/passit.js): what you copied, to one of them, on a click.
  if (s.pass && !focus) {
    sep()
    items.push({ label: 'Pass to Your Devices', enabled: false })
    for (const d of s.pass.targets) items.push({ label: s.pass.can ? `Send What I Copied to ${clip(d.name, 32)}` : `Pass to ${clip(d.name, 32)}…`, click: () => act.pass(d, s.pass.can), ref: ['pass', d.id, s.pass.can] })
    if (s.pass.recent.length) {
      items.push({ label: 'Passed Today', enabled: false })
      for (const i of s.pass.recent) items.push({ label: i.label, click: () => act.passed(), ref: ['passed', i.id] })
    }
  }

  sep()
  items.push({ label: 'Ask Chief of Staff…', click: () => act.ask() })

  // Quick actions: the meeting recording (when it isn't up here already), or start one; the app.
  sep()
  if (r && !s.bar) {
    items.push({ label: `${paused ? 'Paused' : 'Recording'}: ${title(r.title)}`, enabled: false })
    items.push({ label: 'Stop recording', click: () => act.stop(r.id), ref: r.id })
    items.push({ label: 'Open the meeting', click: () => act.openMeeting({ id: r.id }), ref: r.id })
  } else if (!r) items.push({ label: 'Start recording', click: () => act.record() })
  items.push({ label: 'Open Bridge AI', click: () => act.showApp() })
  sep()
  // (With no Dock icon, Settings › You › On This Mac › Menu Bar Only: the way to bring it back.)
  if (s.calls?.mac?.dockHidden && s.calls?.menuBar !== false) items.push({ label: 'Show in Dock', click: () => act.showDock() })
  items.push({ label: `Hide from the ${s.word}…`, click: () => act.hide() })
  items.push({ label: 'Quit Bridge AI', click: () => act.quit() })
  return items
}

// Linux: a tray only where the desktop shows one. A StatusNotifierItem host (KDE, Cinnamon, XFCE,
// MATE, Budgie, sway's bar, GNOME with the AppIndicator extension) answers on the session bus as
// org.kde.StatusNotifierWatcher; without one, an X11 desktop other than GNOME may still have an older
// tray (XEmbed: LXDE, i3), which GNOME and Wayland don't show. Asked of gdbus or dbus-send, whichever
// is there; neither, as if there were no host. No screen at all: none.
function linuxTray({ env = process.env, run = execFile } = {}) {
  if (!env.DISPLAY && !env.WAYLAND_DISPLAY) return Promise.resolve(false)
  const said = (cmd, args, yes) => new Promise((resolve) => {
    try { run(cmd, args, { timeout: 3000 }, (err, out) => resolve(err ? null : yes.test(String(out)))) } catch { resolve(null) }
  })
  return said('gdbus', ['call', '--session', '--dest', 'org.freedesktop.DBus', '--object-path', '/org/freedesktop/DBus', '--method', 'org.freedesktop.DBus.NameHasOwner', 'org.kde.StatusNotifierWatcher'], /\(true,?\)/)
    .then((v) => (v === null ? said('dbus-send', ['--session', '--print-reply', '--dest=org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus.NameHasOwner', 'string:org.kde.StatusNotifierWatcher'], /boolean true/) : v))
    .then((host) => host === true || (!env.WAYLAND_DISPLAY && !!env.DISPLAY && !/gnome/i.test(`${env.XDG_CURRENT_DESKTOP || ''} ${env.DESKTOP_SESSION || ''}`)))
}

function create(o = {}) {
  const { Tray, Menu, nativeImage } = o
  const platform = o.platform || process.platform
  const MAC = platform === 'darwin'
  const word = MAC ? 'menu bar' : 'system tray'
  const label = MAC ? 'Menu Bar' : 'System Tray'
  const icons = o.icons || ICONS
  const name = o.appName || 'Bridge AI'
  const api = o.api || (async () => null)
  const say = (opts) => Promise.resolve(o.ask ? o.ask(opts) : { response: 1 }).catch(() => ({ response: 1 }))
  // Where a tray can show: a Mac's menu bar and Windows' notification area always; Linux once asked.
  let can = MAC || platform === 'win32' ? true : null
  let asked = 0
  const host = () => {
    if (MAC || platform === 'win32') return Promise.resolve(true)
    asked = Date.now()
    return Promise.resolve((o.trayHost || linuxTray)()).then((v) => !!v, () => false).then((v) => { const was = can; can = v; if (v !== was) ensure(); return v })
  }
  if (can === null) host()

  const hasCard = !!o.card && (MAC || platform === 'win32')
  // raw: /api/needs-you as it answered; map, kinds: the agents and what can be started, for the card.
  const st = { calls: null, bar: false, instead: false, forShare: false, allDay: false, needs: null, raw: null, map: null, kinds: null, working: false, jobs: [], awake: false, pass: null }
  let tray = null
  let imaged = null // the picture it has: 'plain', 'work' (its dot), or 'none', only the meeting's time (the bar alone)
  const glyphs = {}
  let menu = null
  let kept = [] // the menus before, kept a moment so a click on one still reaches it
  let key = ''
  let open = false
  let again = false // made again once it closes
  let tick = null
  let at = null // { id, at, base }: the recording's time as last said, and when
  let gone = false
  let tip = null // the tooltip as last set

  // work: with its small dot, while an agent or a tool is at work.
  const image = (kind) => {
    if (kind === 'none') return nativeImage.createEmpty()
    let glyph = glyphs[kind]
    if (glyph) return glyph
    const work = kind === 'work'
    try {
      // A Mac's: a template image (black and clear, @2x beside it), which macOS colours for the menu
      // bar, light or dark. Windows': the orb, 16 and 32 pixels. Linux's: the orb at 32, as the
      // desktop sizes it itself.
      glyph = MAC ? nativeImage.createFromPath(path.join(icons, work ? 'menubarWorkTemplate.png' : 'menubarTemplate.png'))
        : platform === 'win32' ? nativeImage.createFromPath(path.join(icons, work ? 'orb-work.png' : 'orb.png'))
          : nativeImage.createFromBuffer(fs.readFileSync(path.join(icons, work ? 'orb-work@2x.png' : 'orb@2x.png'))) // private-ok: a picture's @2x name, not an address
      if (MAC) glyph.setTemplateImage(true)
    } catch { glyph = nativeImage.createEmpty() }
    glyphs[kind] = glyph
    return glyph
  }
  const pictureNow = () => (!(st.allDay && can === true) ? 'none' : st.working || st.jobs.length ? 'work' : 'plain')
  // The dot on it as work starts and ends.
  function paint() {
    const want = pictureNow()
    if (!tray || imaged === want) return
    try { tray.setImage(image(want)) } catch { /* gone */ }
    imaged = want
  }

  // The recording's time, as the server said it last, moved on since (paused: held where it was).
  const shown = () => {
    const r = st.calls?.recording
    return r && at?.id === r.id ? at.base + (r.status === 'paused' ? 0 : (Date.now() - at.at) / 1000) : 0
  }
  const count = (kind) => { if (COUNTS[kind]) Promise.resolve(api('/counts/add', { method: 'POST', body: { name: COUNTS[kind] } })).catch(() => {}) }
  const live = () => !!tray && st.bar && !!(st.calls?.recording || st.calls?.prompt)

  // Beside the glyph on a Mac: the meeting's time while it records up here, Take notes? when a call
  // starts, else how many need you (nothing when none do). Its tooltip says the same everywhere.
  function title() {
    if (!tray) return
    const c = st.calls || {}
    // (All day: the meeting's time while one records, whichever shows its card.)
    const r = st.bar || st.allDay ? c.recording : null
    const n = st.allDay ? st.needs?.count || 0 : 0
    // (A tool's job: how far it's got, in the tooltip; the dot says something's at work.)
    const f = st.allDay && st.jobs.length ? (() => { const x = st.jobs[0]; return x.fraction != null ? x.fraction : x.total > 1 ? x.done / x.total : null })() : undefined
    const job = f === undefined ? '' : f == null ? '…' : `${Math.round(f * 100)}%`
    const t = r ? `${r.status === 'paused' ? '❚❚' : '●'} ${clock(shown())}` : st.bar && c.prompt ? 'Take notes?' : n ? String(n) : ''
    if (MAC) { try { tray.setTitle(t, { fontType: 'monospacedDigit' }) } catch { /* gone */ } }
    const said = [name, r ? `${r.status === 'paused' ? 'Paused' : 'Recording'} ${clock(shown())}` : null, n ? `${n} ${n === 1 ? 'needs' : 'need'} you` : null, job ? `${st.jobs[0].name} ${job}` : null].filter(Boolean).join(' · ')
    if (said !== tip) { tip = said; try { tray.setToolTip(said) } catch { /* gone */ } }
  }
  // Once a second only while a meeting records.
  function ticking() {
    const on = !!tray && (st.bar || st.allDay) && !!st.calls?.recording && st.calls.recording.status !== 'paused'
    if (on && !tick) tick = setInterval(title, 1000)
    else if (!on && tick) { clearInterval(tick); tick = null }
  }

  // Each item does what it says, and is counted as a kind (never what it was about).
  const tell = (js, show) => Promise.resolve(o.tellMain ? o.tellMain(js, show) : null)
  const event = (name, detail) => `window.dispatchEvent(new CustomEvent(${JSON.stringify(name)}, { detail: ${JSON.stringify(detail)} }))`
  // In the main window, shown (show) or not (as the floating card's are): when Bridge AI's server
  // isn't there yet (tellMain's null), said, not left doing nothing.
  const notReady = (message = `${name} isn't ready yet`) => say({ type: 'warning', message, detail: `${name}'s server is starting or isn't answering. Try again in a moment.`, buttons: ['OK'] })
  const show = async (js) => { if ((await tell(js, true).catch(() => null)) === null) notReady() }
  const quietly = async (js) => { if ((await tell(js, false).catch(() => null)) === null) notReady() }
  // Taking notes in the main window (it has the mic), shown or not, as the floating card does: why it
  // couldn't, said (the page says once it's tried: src/components/meetings/recording.jsx), or that the
  // window didn't answer. One that waits on you there (a meeting to carry on) brings it forward itself.
  const start = async (detail) => {
    const js = `new Promise((done) => window.dispatchEvent(new CustomEvent('bridge-meeting-start', { detail: { ...${JSON.stringify(detail)}, done } }))).then((why) => ({ why }))`
    const r = await Promise.race([tell(js, false).catch(() => undefined), new Promise((ok) => { const t = setTimeout(() => ok({ waiting: true }), 120_000); t.unref?.() })])
    if (r === null) return notReady("Couldn't start taking notes")
    const why = !r ? `${name}'s window didn't answer. Open ${name} and try again from Meetings.` : typeof r.why === 'string' && r.why ? r.why : null
    if (!why) return
    const { response } = await say({ type: 'warning', message: "Couldn't start taking notes", detail: why, buttons: ['Open Meetings', 'OK'], defaultId: 1, cancelId: 1 })
    if (response === 0) show(event('bridge-open-meeting', { list: true }))
  }
  const act = {
    meeting: (op, id) => { count('meeting'); quietly(event('bridge-meeting-op', { op, id })) },
    stop: (id) => { count('stop'); quietly(event('bridge-meeting-op', { op: 'stop', id })) },
    openMeeting: (detail) => { count('meeting'); show(event('bridge-open-meeting', detail)) },
    showCard: (forShare) => { count('meeting'); st.bar = false; o.showCard?.(forShare); ensure() },
    takeNotesForCall: (app, capture = 'notes') => { count('takeNotes'); start({ app, capture }) },
    // The meeting's whole calendar event, for its name, people and invite (the menu has only its
    // name and times), as Bridge AI has it now.
    takeNotes: async (m) => {
      count('takeNotes')
      let ev = { id: m.id, title: m.title, start: m.start, end: m.end }
      try { const d = await api('/calendar'); ev = [...(d?.today || []), ...(d?.tomorrow || [])].find((e) => e.id === m.id) || ev } catch { /* its name and times */ }
      start({ title: ev.title, event: ev })
    },
    record: () => { count('record'); start({}) },
    // Join: the link in its own app, and the server told (the call that starts next is likely this
    // one's: server/callevent.js).
    join: (m) => {
      count('join')
      o.openLink?.(m.join)
      Promise.resolve(api('/calendar/joined', { method: 'POST', body: { id: m.id } })).catch(() => {})
    },
    calendar: () => { count('calendar'); show(event('bridge-open-event', { date: ymd(new Date()) })) },
    // Needs You, at that one (on whichever computer it waits).
    needs: (a) => { count('needsYou'); show(event('bridge-needs-you', a ? { paneId: a.paneId, machine: a.machine } : {})) },
    ask: () => { count('ask'); show(event('bridge-open-agent', { paneId: 'chief', view: 'chat' })) },
    // A tool's job: stopped (nothing it made is left), or Tools opened, where it shows.
    stopJob: (j) => { count('tools'); Promise.resolve(api(`/tools/jobs/${encodeURIComponent(j.id)}/stop`, { method: 'POST' })).catch(() => {}) },
    tools: () => { count('tools'); show(event('bridge-open-agent', { paneId: 'view:tools' })) },
    // What's copied here, to one of your devices; what went wrong said, never dropped. Where this
    // computer's clipboard can't be read, Pass It opens instead (its box takes what you paste).
    pass: async (d, can) => {
      if (!can) return show(event('bridge-open-settings', { section: 'passit' }))
      try {
        const r = await api('/passit/copied', { method: 'POST', body: { to: d.id } })
        const it = r?.item
        o.notify?.(it?.state === 'delivered' ? `Passed to ${d.name}` : `Waiting for ${d.name}`, it?.state === 'delivered' ? (it.onClipboard ? 'On its clipboard: paste it there.' : clip(it.preview || '', 80)) : (it?.why || `It's there when you open Pass It on ${d.name}.`))
      } catch (e) {
        await say({ type: 'warning', message: `Couldn't pass it to ${d.name}`, detail: e?.message || `${name} isn't answering`, buttons: ['OK'] })
      }
      refresh()
    },
    passed: () => show(event('bridge-open-settings', { section: 'passit' })),
    // Focus on or off, here and everywhere (server/index.js /api/focus); the menu as it says next.
    focus: async (on) => {
      try { await api('/focus', { method: 'POST', body: { on, via: 'menu' } }) } catch (e) {
        return say({ type: 'warning', message: `Couldn't turn ${on ? 'on' : 'off'} Focus`, detail: e?.message || `${name} isn't answering`, buttons: ['OK'] })
      }
      if (st.calls) st.calls = { ...st.calls, focus: on }
      build()
      o.look?.()
    },
    showApp: () => { count('openApp'); o.showApp?.() },
    settings: (section = 'all') => show(event('bridge-open-settings', { section })),
    // The Dock icon back (Menu Bar Only off: anyone may turn it off), looked at again at once.
    showDock: async () => {
      try { await api('/mac/dock', { method: 'POST', body: { hidden: false } }) } catch (e) { return say({ type: 'warning', message: "Couldn't put it back in the Dock", detail: `${e?.message || `${name} isn't answering`}. You can turn off Menu Bar Only in ${o.settingsAt?.() || 'Settings › You'}.`, buttons: ['OK'] }) }
      o.look?.()
    },
    hide: async () => {
      const where = `${o.settingsAt?.() || 'Settings › You'} › ${label}`
      const { response } = await say({ type: 'question', message: `Hide ${name} from the ${word}?`, detail: `You can put it back in ${where}.`, buttons: ['Hide', 'Cancel'], defaultId: 0, cancelId: 1 })
      if (response !== 0) return
      try {
        await api('/settings', { method: 'PATCH', body: { desktop: { menuBar: false } } })
      } catch (e) {
        return say({ type: 'warning', message: "Couldn't hide it", detail: `${e?.message || `${name} isn't answering`}. You can turn it off in ${where}.`, buttons: ['OK'] })
      }
      count('hidden')
      st.allDay = false
      ensure()
    },
    quit: () => o.quit?.(),
  }

  // ---------- what the card asks ----------
  // Each thing the card may do, by name, with what it's about checked here: the card's page says which,
  // never how. What needs you is answered by the page itself, over the inbox's own routes
  // (src/components/NeedsYou.jsx). quietly: the card stays (its state comes back as it changes).
  const ID = /^[\w:.@-]{1,200}$/
  const idOf = (v) => (typeof v === 'string' && ID.test(v) ? v : null)
  const agentAt = (a) => { const paneId = idOf(a?.paneId); return paneId ? { paneId, machine: idOf(a.machine), name: String(a?.name || '').slice(0, 200), device: String(a?.device || '').slice(0, 100), kind: idOf(a?.kind) } : null }
  const CARD = {
    meeting: (a) => { const id = idOf(a?.id); if (['pause', 'resume', 'keep'].includes(a?.op) && id) act.meeting(a.op, id) },
    stop: (a) => { const id = idOf(a?.id); if (id) act.stop(id) },
    dismiss: () => act.meeting('dismiss', null),
    openMeeting: (a) => { const id = idOf(a?.id); if (id) act.openMeeting({ id }) },
    meetings: () => act.openMeeting({ list: true }),
    // (Only where the menu has it: the meeting up here in the floating card's place.)
    showCard: () => { if (st.bar && !st.instead) act.showCard(st.forShare) },
    takeNotesForCall: (a) => { const p = st.calls?.prompt; if (p) act.takeNotesForCall(p.app, a?.screen === true ? 'screen' : 'notes') },
    // (A meeting as the calendar has it here, by its id: never a link the page gives.)
    join: (a) => { const m = (st.calls?.next || []).find((x) => x.id === a?.id); if (m?.join) act.join(m) },
    takeNotes: (a) => { const m = (st.calls?.next || []).find((x) => x.id === a?.id); if (m) act.takeNotes(m) },
    event: (a) => { const m = (st.calls?.next || []).find((x) => x.id === a?.id); count('calendar'); show(event('bridge-open-event', { date: ymd(m ? new Date(m.start) : new Date()), id: m?.id || null })) },
    calendar: () => act.calendar(),
    needs: (a) => act.needs(agentAt(a)),
    // An answer given in the card that wasn't taken, once the card has closed: said, and a click opens Needs
    // You at it (window.jsx). moved: it wasn't asked any more, so nothing went wrong.
    lost: (a) => { const x = agentAt(a); if (x && a.moved) o.notify?.(x.name || 'Needs You', `${clip(String(a.why || 'Already answered'), 80)}. Your answer wasn't sent.`, () => act.needs(x)); else if (x) o.notify?.(x.name ? `${x.name}: your answer wasn't taken` : "Your answer wasn't taken", clip(String(a.why || 'Open it to answer.'), 200), () => act.needs(x)) },
    // One at work: its chat, here or on the computer it's on. view: its terminal, to read all it asks.
    agent: (a) => {
      const x = agentAt(a)
      if (!x) return
      count('openApp')
      const view = a?.view === 'terminal' ? 'terminal' : 'chat'
      show(event('bridge-open-agent', x.machine ? { paneId: `remote:${x.machine}:${x.paneId}`, view, remote: { title: x.name, device: x.device, kind: x.kind } } : { paneId: x.paneId, view }))
    },
    agents: () => { count('openApp'); show(event('bridge-open-agent', { paneId: 'view:map' })) },
    tools: () => act.tools(),
    stopJob: (a) => { const j = st.jobs.find((x) => x.id === a?.id); if (j) act.stopJob(j) },
    chief: () => act.ask(),
    // (Sent by the main window, at the Chief of Staff's chat: src/App.jsx.)
    ask: (a) => { const text = String(a?.text || '').trim().slice(0, 20_000); if (text) { count('ask'); show(event('bridge-ask-chief', { text })) } },
    talk: () => { count('ask'); o.talk?.() },
    newAgent: () => { count('openApp'); show(event('bridge-new-agent', {})) },
    record: () => act.record(),
    pass: (a) => { const d = (st.pass?.targets || []).find((x) => x.id === a?.id); if (d) act.pass(d, st.pass.can); else act.passed() },
    usage: () => { count('openApp'); show(event('bridge-open-card', { id: 'gauge' })) },
    focus: (a) => act.focus(a?.on === true),
    settings: () => act.settings('menubar'),
    showApp: () => act.showApp(),
    showDock: () => act.showDock(),
    hide: () => act.hide(),
    quit: () => act.quit(),
  }
  const STAYS = new Set(['focus', 'dismiss', 'lost', 'stopJob']) // and a recording's Pause, Resume and Keep recording
  // Screenshot: what's in the way said back to the card ({ why, fix, allow }), else the card gone and
  // the picture taken. Asked only as it's pressed.
  async function shoot(allow) {
    if (!o.shot) return null
    if (allow) { o.card?.close(); o.shot.allow(); return null }
    const no = await o.shot.check().catch((e) => ({ why: e?.message || `${name} couldn't look at the screen.` }))
    if (no) return no
    await o.card?.aside()
    o.shot.take()
    return null
  }
  async function doIt(what, arg) {
    if (gone) return null
    if (what === 'shot' || what === 'allowShot') return shoot(what === 'allowShot')
    if (!Object.hasOwn(CARD, what)) return null
    if (!STAYS.has(what) && !(what === 'meeting')) o.card?.close()
    await CARD[what](arg && typeof arg === 'object' ? arg : {})
    return null
  }
  // What the card shows first, before its page has asked for anything itself.
  const snapshot = () => ({
    calls: st.calls, needs: st.raw, map: st.map, kinds: st.kinds, jobs: { running: st.jobs, awake: st.awake },
    pass: st.pass && { can: st.pass.can, targets: st.pass.targets, recent: st.pass.recent },
    can: { shot: !!o.shot, card: !!(st.bar && !st.instead && st.calls?.recording), dock: !!(st.calls?.mac?.dockHidden && st.calls?.menuBar !== false), hide: st.allDay },
    word: label, platform,
  })
  // The pointer over the icon: the card's window made ready, and the agents looked at (what each is
  // doing isn't in what the app hears), at most every few seconds.
  let looked = 0
  function hover() {
    if (gone || !o.card?.warm() || Date.now() - looked < 5000) return
    looked = Date.now()
    look()
  }
  async function look() {
    try { st.map = await api('/agent-map') } catch { /* the card asks itself */ }
    // (None anywhere: whether there's one to start.)
    if (st.map && !st.map.devices?.some((d) => d.agents?.length)) { try { st.kinds = await api('/agent-kinds') } catch { st.kinds = null } }
  }
  const popMenu = () => { try { if (menu) tray?.popUpContextMenu(menu) } catch { /* gone */ } }
  function clicked(bounds) {
    const at = bounds?.width > 0 ? bounds : (() => { try { return tray.getBounds() } catch { return null } })()
    if (o.card.toggle(at)) count('opened')
  }

  // The menu, made again only when what it shows changes; while it's open, once it closes.
  function build() {
    if (!tray) return
    const items = template({ ...st, word }, act)
    const k = JSON.stringify(items.map((i) => [i.type || '', i.label || '', i.enabled !== false, i.ref ?? null]))
    if (k === key) return
    if (open) { again = true; return }
    key = k
    const m = Menu.buildFromTemplate(items.map(({ ref, ...i }) => (!MAC && i.label ? { ...i, label: i.label.replace(/&/g, '&&') } : i)))
    m.on('menu-will-show', () => { open = true; count('opened') })
    m.on('menu-will-close', () => {
      open = false
      // What needs you, looked at again for the next time it opens (never while it's closed and
      // nothing has changed).
      refresh()
      if (again) { again = false; setTimeout(build, 0) }
    })
    kept = [menu, ...kept].filter(Boolean).slice(0, 2)
    menu = m
    // (With the card, the menu comes on a right-click: set on the icon, macOS would open it on every one.)
    if (!hasCard) { try { tray.setContextMenu(m) } catch { /* gone */ } }
  }

  // There or not: all day where a tray can show, or while the meeting is up here.
  function ensure() {
    if (gone) return
    const want = st.bar || (st.allDay && can === true)
    if (!want) {
      if (tray) { try { tray.destroy() } catch { /* gone */ } }
      tray = null; menu = null; kept = []; key = ''; imaged = null; open = false; tip = null
      ticking()
      return
    }
    if (!tray) {
      imaged = pictureNow()
      tray = new Tray(image(imaged))
      if (hasCard) {
        // (Each click counts, a quick second one too, which closes it: macOS would make it a double click.)
        if (MAC) { try { tray.setIgnoreDoubleClickEvents(true) } catch { /* not here */ } }
        tray.on('mouse-enter', hover)
        tray.on('mouse-move', hover)
        tray.on('click', (e, bounds) => (MAC && e?.ctrlKey ? popMenu() : clicked(bounds)))
        tray.on('right-click', popMenu)
      // Windows: a click opens the menu too, as a right-click does (Open Bridge AI is in it).
      } else if (platform === 'win32') tray.on('click', () => { try { tray?.popUpContextMenu() } catch { /* gone */ } })
    } else paint()
    title()
    ticking()
    build()
  }

  // What needs you, looked at now (a moment after the last word, so a burst is one look).
  let soon = null
  let loading = null
  let more = false
  function refresh() {
    if (!st.allDay || gone) return
    clearTimeout(soon)
    soon = setTimeout(load, 300)
    soon.unref?.()
  }
  async function load() {
    if (loading) { more = true; return loading }
    loading = (async () => {
      try { st.raw = await api('/needs-you'); st.needs = needsOf(st.raw, await o.focus()) || { error: true } } catch { st.raw = null; st.needs = { error: true } }
      try { st.pass = passOf(await api('/passit')) } catch { st.pass = null }
    })()
    await loading
    loading = null
    title()
    build()
    if (more) { more = false; return load() }
  }

  let prompted = null // the call last asked about
  let waits = null // the fleet's agents waiting on you, as last told
  return {
    // What /api/calls says (main.js, each time it asks), and where the meeting goes (floatshare.js
    // place): bar, it's up here; instead, that's the setting (no Show the card); forShare, for a share.
    calls(c, { bar = false, instead = false, forShare = false } = {}) {
      if (!c || gone) return
      const r = c.recording
      // The server's time trails the mic by a moment: it doesn't go back a few seconds when it comes.
      if (r) {
        const was = at?.id === r.id ? shown() : 0
        const s = Number(r.seconds) || 0
        at = { id: r.id, at: Date.now(), base: was && (r.status === 'paused' || (s < was && was - s < 8)) ? was : s }
      } else at = null
      st.calls = c
      st.bar = !!bar
      st.instead = !!instead
      st.forShare = !!forShare
      const on = c.menuBar !== false
      if (on !== st.allDay) { st.allDay = on; if (on) refresh() }
      // A call started: Take notes? is clicked soon after, so the card is made ready for it.
      if (hasCard && st.bar && c.prompt && prompted !== c.prompt.at) o.card.warm()
      prompted = c.prompt?.at || null
      ensure()
      o.card?.tidy(hasCard && !!tray)
    },
    // Show the card: the meeting leaves the menu bar until /api/calls is asked again.
    unbar() { st.bar = false; ensure() },
    // The app's feed: an agent starting or stopping waiting on you, or finishing, looked at now.
    fleet(f) {
      const working = !f?.down && (f?.agents || []).some((a) => a.kind !== 'shell' && (a.status === 'working' || a.subagents?.running || a.still))
      if (working !== st.working) { st.working = working; paint() }
      const k = f?.down ? 'down' : (f?.agents || []).filter((a) => a.status === 'blocked' || (a.status === 'done' && !a.still)).map((a) => `${a.paneId}@${a.seq}:${a.status}`).join(',')
      if (k === waits) return
      waits = k
      refresh()
    },
    refresh,
    // The tools' jobs as they move (main.js, from the app's feed: server/tools/index.js active()).
    jobs(state) {
      if (gone || !state) return
      st.jobs = Array.isArray(state.running) ? state.running : []
      st.awake = !!state.awake
      paint()
      title()
      build()
    },
    // For Settings (preload.js menuBar): whether it can show here, and what it's called. Linux asks
    // again, a minute apart at most, while it couldn't (a panel that started after Bridge AI).
    async status() {
      if (can !== true && !MAC && platform !== 'win32' && Date.now() - asked > 60_000) await host()
      return { can: can === true, on: st.allDay, word, label }
    },
    // The meeting's time or Take notes? up here now (main.js's looks at /api/calls go on every two
    // seconds while it is).
    live,
    tray: () => tray,
    template: () => template({ ...st, word }, act),
    // For the card (main.js): what it shows first, what it asks, and the menu when it can't come.
    snapshot, do: doIt, fail: popMenu,
    stop() { gone = true; clearTimeout(soon); clearInterval(tick); tick = null; if (tray) { try { tray.destroy() } catch { /* gone */ } } tray = null },
  }
}

module.exports = { create, template, needsOf, passOf, meetingLine, jobLine, linuxTray, COUNTS, ICONS }
