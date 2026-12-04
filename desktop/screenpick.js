// Watch a screen, in a meeting (src/components/meetings/recording.jsx): the app's answer when a page
// asks for a screen (getDisplayMedia), and why it said no, for the page to say (bridgeApp.screenWhy).
// macOS 15 and later get here only once Remote Screen has taken the screen in this run (main.js
// noPicker): until then Electron shows macOS's own picker instead (useSystemPicker), which needs no
// Screen Recording, and doesn't ask this. Before macOS 15, on Windows and on Linux, it's the whole
// main screen (on Linux, the screen picked in the system's own dialog), which on a Mac needs Screen
// Recording: without it, getSources fails (the first time, macOS asks in a window of its own).
//
// No is said with null: Electron 45 throws at {} for a video that was asked for (and the page hears
// only "Invalid capture constraints" either way), so why is kept here, for the page that asked.
// Everything it uses comes in (create's options), so the tests stand in for Electron.
// On a Mac with Bridge AI Screen (helper: screenhelper.js), Bridge AI itself never takes the screen:
// macOS's own picker on macOS 15 and later (Electron answers that, and needs no Screen Recording), and
// before it the page takes the main screen from Bridge AI Screen (src/components/remote/helperStream.js,
// bridgeApp.screenByHelper), never through here. Anything that still asks here is answered no
// ('helper'), with no list of screens asked of macOS as Bridge AI (which would ask about Screen
// Recording for Bridge AI itself, which agents run as).
//
// Every ask is answered, and soon. Chromium takes a page's asks for a screen one at a time (one queue
// for each page: third_party/blink/renderer/modules/mediastream/user_media_client.cc, RequestQueue),
// so an ask left unanswered holds every later Watch a screen in that window, and none of them opens
// anything. macOS's list of screens can fail to come at all (remote.js gives it LIST_MS too): an ask
// waits for it listMs at most. One still waiting as the screen locks or the computer sleeps is
// answered no then, and so is one the page let go (Cancel, bridgeApp.screenCancel).
//
// The reasons (why):
//   gone    the page navigated or closed while it asked
//   frame   a frame in a page (a project's app in Preview, another computer's agent in a tab)
//   page    not this computer's own page (a window showing another computer)
//   locked  the screen is locked or the computer asleep (no app may take the screen then), when it
//           asked or while the screens were being listed
//   slow    the system didn't list the screens within listMs (problem: what it said)
//   off     a Mac's Screen Recording is off for Bridge AI (or macOS has just asked)
//   reopen  Screen Recording turned on since Bridge AI started: macOS applies it once it restarts
//   none    no screen listed, with Screen Recording on (a Mac) or nothing to allow (Windows, Linux)
//   error   listing the screens failed (problem: what it said)
const LIST_MS = 8000

// away(): 'locked' or 'asleep' while no screen can be taken (main.js, from Electron's powerMonitor),
// else null. listMs: how long the screens' list is waited for.
function create({ desktopCapturer, systemPreferences, permits, platform = process.platform, now = Date.now, away = () => null, listMs = LIST_MS, helper = null }) {
  const MAC = platform === 'darwin'
  const HELPER = MAC && !!helper
  // macOS's word on Screen Recording, without asking: 'ok', 'restricted' or 'off' (macOS says denied
  // until it has asked, so not asked yet is off too).
  const access = () => {
    if (!MAC) return 'ok'
    let s = null
    try { s = systemPreferences.getMediaAccessStatus('screen') } catch { return 'ok' }
    return s === 'granted' ? 'ok' : s === 'restricted' ? 'restricted' : 'off'
  }
  // As it was when the app started: one turned on since takes effect once the app restarts.
  const startedWith = access()
  const said = new Map() // webContents id -> { why, problem, at }
  const note = (id, why, problem) => { if (id != null) said.set(id, { why, ...(problem ? { problem: String(problem).slice(0, 200) } : {}), at: now() }) }
  // The ask each page has waiting on the list of screens: webContents id -> end(why, say).
  const open = new Map()
  // Why there's no screen to give, on this computer as it is now.
  const noScreen = () => {
    const a = access()
    if (a !== 'ok') return a === 'restricted' ? 'restricted' : 'off'
    return MAC && startedWith !== 'ok' ? 'reopen' : 'none'
  }
  // req, cb: Electron's. id: the asking page's webContents id (null when it can't be told). Resolves
  // once it's answered.
  function handler(req, cb, id = null) {
    // Answered once: whatever comes after (the list, late) is dropped.
    let done = false
    let timer = null
    let answered
    const finished = new Promise((r) => { answered = r })
    const answer = (streams) => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (open.get(id) === end) open.delete(id)
      try { cb(streams) } catch { /* the page went away meanwhile */ }
      answered()
    }
    // say: kept for the page to say (not for an ask nobody waits on any more).
    const no = (why, problem, say = true) => { if (done) return; if (say) note(id, why, problem); answer(null) }
    const end = (why, say = true) => no(why, null, say)
    if (!req?.frame) no('gone')
    else if (req.frame.parent) no('frame')
    else if (!permits('display-capture', { url: req.frame.url })) no('page')
    else if (away()) no('locked')
    else if (HELPER) no('helper')
    if (done) return finished
    // (One left from this window's page before it navigated went with that page.)
    if (id != null) { open.get(id)?.('gone', false); open.set(id, end) }
    // Recording the screen too, on Windows: with what the computer plays (the call's sound), which
    // the page asks for there.
    const sound = req.audioRequested && platform === 'win32' ? { audio: 'loopback' } : {}
    const late = new Promise((_, fail) => { timer = setTimeout(() => fail(Object.assign(new Error(`${MAC ? 'macOS' : 'The system'} didn't list the screens within ${Math.round(listMs / 1000)} seconds`), { slow: true })), listMs) })
    Promise.race([Promise.resolve().then(() => desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false })), late])
      .then((list) => {
        if (done) return
        const all = (list || []).filter((x) => x && typeof x.id === 'string')
        const s = all.find((x) => x.id.startsWith('screen:')) || all[0] || null
        if (!s) return no(noScreen())
        said.delete(id)
        answer({ video: { id: s.id, name: String(s.name || 'Screen') }, ...sound })
      }, (e) => {
        if (e?.slow) return no('slow', e.message)
        const w = noScreen()
        no(w === 'none' ? 'error' : w, e?.message || e)
      })
    return finished
  }
  // The last no for the page in webContents id, once, if it was a moment ago (the click it answers)
  // and not before since (when the page's ask began: a no for an ask it had let go isn't this one's).
  const why = (id, since = 0) => {
    const x = said.get(id)
    said.delete(id)
    return x && now() - x.at < 30_000 && x.at >= since ? { why: x.why, ...(x.problem ? { problem: x.problem } : {}) } : null
  }
  // The screen locked or the computer went to sleep (main.js): every ask still waiting on the list
  // is answered no now, rather than when (or if) the list comes.
  const wentAway = () => { for (const end of [...open.values()]) end('locked') }
  // The page in webContents id let its ask go (Cancel): answered no now, so its next one isn't held
  // behind it. Whether there was one waiting.
  const cancel = (id) => { const end = open.get(id); if (!end) return false; end('cancelled', false); return true }
  return { handler, why, access, wentAway, cancel }
}

// The handler set on a session (main.js): with macOS's own picker where it's there (picker: macOS 15
// and later), until off(why) gives it up for the rest of this run, from the next screen asked for.
// With the picker, Electron 45 never asks the handler (lib/browser/api/session.ts answers with the
// picker's own source), so a no from the picker has no why here; where there's none,
// useSystemPicker changes nothing. how(): which answers a
// screen asked for now, for the page (bridgeApp.screenHow) and its line in the log.
function install({ session, handler, picker = false }) {
  let off = null
  const set = () => session.setDisplayMediaRequestHandler(handler, { useSystemPicker: !off })
  set()
  return {
    how: () => ({ picker: !!picker && !off, off }),
    off: (why) => { if (!picker || off) return false; off = String(why || 'off').slice(0, 40); set(); return true },
  }
}

module.exports = { create, install, LIST_MS }
