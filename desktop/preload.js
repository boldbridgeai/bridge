// Lets the page know it's inside the desktop app (for the title bar layout), and lets it take a
// picture of part of its own window (the Preview tab's app), lets an agent open in a window of its
// own, says how long since you last used the computer, restarts the app, picks a folder or files in
// Finder, says where a dropped file is, helps you allow what macOS asks about (asking it, seeing
// it, and forgetting an answer that doesn't take), sets up the dictation key and its window, and
// Ask From Any App's keys and window, makes its own window full screen for Studio's Focus, hands
// Appearance the Mac's desktop picture and the monospace fonts installed, says whether Bridge AI can
// be in the menu bar, says what an update would lose in the window, and takes Screenshot Studio's
// pictures of the screen through Bridge AI's own tools. Nothing else is exposed.
const { contextBridge, ipcRenderer, webUtils, webFrame } = require('electron')
// Another of your devices, shown through this one (/m/<id>/, at an address of its own: senders.js):
// its pages get windows and nothing of this computer's (no Finder, files, mic, screen or floating
// card), as on a phone. So does any page that isn't this computer's own at its own address (a page an
// agent made, at /api/...), and the app checks each message too (senders.js guard).
const machine = /^\/m\/([A-Za-z0-9_-]{1,20})\//.exec(location.pathname)?.[1] || null
const own = !machine && location.protocol === 'http:' && location.hostname === '127.0.0.1' && !location.pathname.startsWith('/api/')
// A Mac's screen is taken by Bridge AI's own tool (desktop/remote.js stream), never Chromium's in this app:
// its pictures come here, for the page to draw into a stream of its own (src/components/remote/
// helperStream.js). Before macOS 15 there's no picker of macOS's own for Watch a screen either, so
// that takes the main screen this way too (screenByHelper).
const MAC = process.platform === 'darwin'
const MAC14 = MAC && Number(String(process.getSystemVersion?.() || '0').split('.')[0]) < 15
const screenStream = MAC ? {
  stream: (o) => ipcRenderer.invoke('bridge:remote-stream', { id: String(o?.id || ''), w: Number(o?.w) || 0, h: Number(o?.h) || 0, fps: Number(o?.fps) || 0, quality: Number(o?.quality) || 0, codec: o?.codec === 'jpeg' ? 'jpeg' : 'h264' }),
  stopStream: (sid) => ipcRenderer.invoke('bridge:remote-stream-stop', String(sid)),
  frameDone: (sid) => ipcRenderer.send('bridge:remote-frame-done', String(sid)),
  // Each message of that stream (fn({ kind: 'jpeg', w, h, data } | { kind: 'config', w, h, codec,
  // description } | { kind: 'chunk', key, ts, data })), and its end (onEnd(why)). Returns the way to
  // stop hearing them.
  onFrame: (sid, fn, onEnd) => {
    const frame = (_e, m) => { if (m?.sid === sid) { try { fn({ kind: m.kind, w: m.w, h: m.h, data: m.data, codec: m.codec, description: m.description, key: m.key, ts: m.ts }) } catch { /* the page's */ } } }
    const end = (_e, m) => { if (m?.sid === sid) { try { onEnd?.(m.why ?? null) } catch { /* the page's */ } } }
    ipcRenderer.on('bridge:remote-frame', frame)
    ipcRenderer.on('bridge:remote-frame-end', end)
    return () => { ipcRenderer.removeListener('bridge:remote-frame', frame); ipcRenderer.removeListener('bridge:remote-frame-end', end) }
  },
} : {}
// What an update would lose in this window, asked by the app before it updates by itself while
// you're away (main.js): the page answers (src/busy.js). No answer: null, which counts as busy.
let busyAnswer = null
ipcRenderer.on('bridge:busy-ask', (_e, id) => {
  let a = null
  try { a = busyAnswer ? busyAnswer() : null } catch { /* no answer */ }
  ipcRenderer.send('bridge:busy-said', id, Array.isArray(a) ? a.filter((x) => typeof x === 'string') : null)
})
const windows = {
  // An agent in a window of its own (on this device or the one shown), and back.
  popOut: (paneId, title) => ipcRenderer.invoke('bridge:popout', { paneId, title, machine }),
  focusMain: () => ipcRenderer.invoke('bridge:focus-main'),
  focusPopout: (paneId) => ipcRenderer.invoke('bridge:focus-popout', paneId),
  // One of your devices (or this one, id null) in a window of its own. pass: what this page passes
  // to that one, for after the # of its address (src/passed.js).
  openMachine: (id, agent, pass, more) => ipcRenderer.invoke('bridge:open-machine', { id: id || null, agent: agent || null, pass: typeof pass === 'string' ? pass : '', screen: more?.screen === true, nonce: typeof more?.nonce === 'string' ? more.nonce : null }),
  // How the page says what an update would lose in it (above).
  answerBusy: (fn) => { busyAnswer = typeof fn === 'function' ? fn : null },
}
// dictates: the app listens for the dictation key in its window (desktop/dictation.js), as its page
// can't use this computer's microphone, so the page leaves the key to it. looking: the agent it has
// on screen, for the dictation window's "the agent I looked at last" (src/dictation/controller.js).
if (!own) {
  contextBridge.exposeInMainWorld('bridgeApp', {
    platform: process.platform, desktop: false, machine, dictates: true, ...windows,
    looking: (l) => ipcRenderer.send('bridge:looking', { pane: String(l?.pane || '').slice(0, 200), name: String(l?.name || '').slice(0, 120) }),
  })
} else contextBridge.exposeInMainWorld('bridgeApp', {
  platform: process.platform,
  desktop: true,
  capture: (rect) => ipcRenderer.invoke('bridge:capture', rect),
  ...windows,
  // A folder picked in Finder (or the system's own dialog), for a new agent, or as a place in Files
  // ({ place: true }).
  pickFolder: (start, o) => ipcRenderer.invoke('bridge:pick-folder', start, { place: !!o?.place }),
  // Seconds since you last used the computer, so your phone isn't kept quiet while you're away.
  idle: () => ipcRenderer.invoke('bridge:idle'),
  // After you allow something in System Settings: restart so it takes effect.
  // (With a meeting recording, the app asks first; sure: the page has already. True once it restarts,
  // 'later' when it will as the meeting ends, false when it doesn't.)
  restart: (o) => ipcRenderer.invoke('bridge:restart', { sure: o?.sure === true }),
  // Remote Screen and Preview (desktop/remote.js): the screens and windows this computer can show
  // (the capture page), and Accessibility asked for when control is turned on here; another
  // computer's screen in a window of its own, and that window fitted to its shape.
  remote: {
    // The companion over the screen (?remote=companion): what an agent at it shows, each time it
    // changes ({ list, display }). Returns the way to stop hearing it.
    onCompanion: (fn) => {
      const heard = (_e, m) => fn(m && typeof m === 'object' ? m : { list: [], display: null })
      ipcRenderer.on('bridge:companion', heard)
      return () => ipcRenderer.removeListener('bridge:companion', heard)
    },
    sources: () => ipcRenderer.invoke('bridge:remote-sources'),
    thumbs: () => ipcRenderer.invoke('bridge:remote-thumbs'),
    controlAsk: () => ipcRenderer.invoke('bridge:remote-control-ask'),
    controlAccess: () => ipcRenderer.invoke('bridge:remote-control-access'),
    // Control from your devices, when the app asks once whether to allow it (main.js askControl):
    // whether it's waiting for an answer, the answer from this window, and told when it's answered.
    controlAsked: () => ipcRenderer.invoke('bridge:control-asked'),
    controlAnswer: (on) => ipcRenderer.invoke('bridge:control-answer', on === true),
    onControlQuestion: (fn) => {
      const heard = (_e, open) => fn(!!open)
      ipcRenderer.on('bridge:control-question', heard)
      return () => ipcRenderer.removeListener('bridge:control-question', heard)
    },
    view: (o) => ipcRenderer.invoke('bridge:remote-view', o),
    fit: (o) => ipcRenderer.invoke('bridge:remote-fit', o),
    ...screenStream,
  },
  // Watch a screen takes the main screen from Bridge AI's own tool (macOS 14: no picker of macOS's own).
  screenByHelper: MAC14,
  // Capture on a call with no screen watched: one picture of the call's own window (desktop/callshot.js),
  // for the window recording the meeting. A Mac only.
  ...(MAC ? { callShot: (o) => ipcRenderer.invoke('bridge:call-shot', { app: typeof o?.app === 'string' ? o.app : null, window: Number.isInteger(o?.window) ? o.window : null }) } : {}),
  // Screenshot Studio (desktop/screenshot.js): whether this computer can capture (asking nothing), its
  // screens and windows, a picture (an area dragged out, a screen, a window), a scrolling page taken a
  // picture at a time ({ op: begin | frame | move | progress | end }), System Settings for what macOS
  // hasn't allowed, and the scrolling bar's words and Stop.
  shot: {
    can: () => ipcRenderer.invoke('bridge:shot-can'),
    sources: () => ipcRenderer.invoke('bridge:shot-sources'),
    take: (o) => ipcRenderer.invoke('bridge:shot-take', { kind: String(o?.kind || ''), id: String(o?.id || '') }),
    scroll: (o) => ipcRenderer.invoke('bridge:shot-scroll', { op: String(o?.op || ''), id: String(o?.id || ''), after: Number(o?.after) || 0, dy: Number(o?.dy) || 0, px: Number(o?.px) || 0, ...(typeof o?.note === 'string' ? { note: o.note } : {}) }),
    allow: (what) => ipcRenderer.invoke('bridge:shot-allow', what === 'accessibility' ? 'accessibility' : 'screen'),
    bar: () => ipcRenderer.invoke('bridge:shot-bar', { op: 'state' }),
    stop: () => ipcRenderer.invoke('bridge:shot-bar', { op: 'stop' }),
  },
  // What Bridge AI itself may do now (a Mac: desktop/owngrants.js, read only: nothing is ever turned
  // off), and each change as it comes (fn(state)), with the way to stop hearing it; and macOS's own
  // question as Bridge AI with System Settings at the pane, for one ('screen', 'accessibility',
  // 'listen').
  ...(MAC ? {
    screenHandover: () => ipcRenderer.invoke('bridge:screen-handover'),
    screenHandoverAsk: (kind) => ipcRenderer.invoke('bridge:screen-handover-ask', String(kind)),
    onScreenHandover: (fn) => {
      if (typeof fn !== 'function') return () => {}
      const heard = (_e, v) => { try { fn(v) } catch { /* the page's */ } }
      ipcRenderer.on('bridge:screen-handover', heard)
      return () => ipcRenderer.removeListener('bridge:screen-handover', heard)
    },
  } : {}),
  // What the app itself asks the system for (desktop/permissions.js): the microphone, Accessibility,
  // notifications. Its question first, else System Settings and the tile; whether it's on, without
  // asking; and an answer that doesn't take, forgotten and asked again.
  permission: {
    kinds: () => ipcRenderer.invoke('bridge:perm', { op: 'kinds' }),
    status: (kind) => ipcRenderer.invoke('bridge:perm', { op: 'status', kind }),
    ask: (kind) => ipcRenderer.invoke('bridge:perm', { op: 'ask', kind }),
    open: (kind) => ipcRenderer.invoke('bridge:perm', { op: 'open', kind }),
    reset: (kind) => ipcRenderer.invoke('bridge:perm', { op: 'reset', kind }),
    canReset: (kind) => ipcRenderer.invoke('bridge:perm', { op: 'can-reset', kind }),
  },
  // Allow access: the tile with the app's icon to drag into System Settings' list, and closing it.
  fixTile: (pane) => ipcRenderer.invoke('bridge:fix-tile', pane),
  closeFixTile: () => ipcRenderer.invoke('bridge:fix-tile-close'),
  // Whether macOS lets the app use the mic, and a test notification.
  mediaAccess: (kind) => ipcRenderer.invoke('bridge:media-access', kind),
  askMedia: (kind) => ipcRenderer.invoke('bridge:media-ask', kind),
  resetMedia: (kind) => ipcRenderer.invoke('bridge:media-reset', kind),
  testNotification: () => ipcRenderer.invoke('bridge:notify-test'),
  // Meetings: the main window says when it's recording (so closing it hides it instead), and the
  // floating card fits its size, hides, takes notes for a call and opens things in the main window.
  // (With the meeting it records: the app asks the server whether it is, before it lets anything
  // look at the screen or a call's window for it.)
  recording: (on, o) => ipcRenderer.invoke('bridge:recording', !!on, o && typeof o.id === 'string' ? { id: o.id, title: typeof o.title === 'string' ? o.title.slice(0, 300) : '' } : null),
  // About to ask the server which meeting a call is (its window's title): let it read the titles.
  callLook: (app) => ipcRenderer.invoke('bridge:call-look', typeof app === 'string' ? app : null),
  floatSize: (w, h, low) => ipcRenderer.send('bridge:float-size', w, h, low),
  floatResize: (edge) => ipcRenderer.send('bridge:float-resize', typeof edge === 'string' ? edge : null),
  // The page's zoom (⌘+ and ⌘− in the main window zoom the card too): what's left of the screen,
  // in its own pixels.
  zoom: () => { try { return webFrame.getZoomFactor() } catch { return 1 } },
  floatHide: () => ipcRenderer.invoke('bridge:float-hide'),
  // What it shows changed on the server (a reminder put off or turned off): the app looks again now.
  floatLook: () => ipcRenderer.invoke('bridge:float-look'),
  floatStart: (o) => ipcRenderer.invoke('bridge:float-start', o),
  floatOpen: (o) => ipcRenderer.invoke('bridge:float-open', o),
  // The card is dragged from anywhere on it, and asks the main window to watch a screen.
  floatMove: (x, y) => ipcRenderer.send('bridge:float-move', x, y),
  floatWatch: (o) => ipcRenderer.invoke('bridge:float-watch', { video: o?.video === true }),
  // The one card under Bridge AI's icon in the menu bar (desktop/card.js, ?card=1): its page says when
  // it's there, hears when it opens ({ open, data, room }, 0: closed), shows ({ shown }) and closes,
  // says how big the card is and when it's painted, closes it, and asks for what it does by name
  // (menubar.js). Anywhere but that window, each is answered with nothing.
  card: {
    on: (fn) => {
      if (typeof fn !== 'function') return () => {}
      const heard = (_e, m) => { try { fn(m && typeof m === 'object' ? m : { open: 0 }) } catch { /* the page's */ } }
      ipcRenderer.on('bridge:card', heard)
      ipcRenderer.send('bridge:card-loaded')
      return () => ipcRenderer.removeListener('bridge:card', heard)
    },
    size: (n, w, h) => ipcRenderer.send('bridge:card-size', Number(n), Number(w), Number(h)),
    drawn: (n) => ipcRenderer.send('bridge:card-drawn', Number(n)),
    close: () => ipcRenderer.send('bridge:card-close'),
    do: (what, arg) => ipcRenderer.invoke('bridge:card-do', String(what), arg && typeof arg === 'object' ? { ...arg } : null),
  },
  // Bridge AI in the menu bar all day (Settings › You): whether it can show on this computer, with
  // what it's called here (the system tray on Windows and Linux); look: it was turned on or off just
  // now, so the app goes by that at once.
  menuBar: (o) => ipcRenderer.invoke('bridge:menubar', { look: o?.look === true }),
  // A meeting's files: picked in Finder, or dropped (where each one is), and watching a screen.
  pickFiles: () => ipcRenderer.invoke('bridge:pick-files'),
  pathOf: (file) => { try { return webUtils.getPathForFile(file) || null } catch { return null } },
  watching: (on) => ipcRenderer.invoke('bridge:watching', !!on),
  // Why the app just said no to a screen asked for here ({ why, problem } or null: desktop/screenpick.js),
  // for the ask that began at since; and an ask let go here (Cancel), answered now if the app still is.
  screenWhy: (since) => ipcRenderer.invoke('bridge:screen-why', Number(since) || 0),
  screenCancel: () => ipcRenderer.invoke('bridge:screen-cancel'),
  // How a screen asked for here is answered: { picker } (macOS's own picker, or the app's own
  // answer), off: why macOS's isn't used for the rest of this run, and away: the screen locked or the
  // computer asleep, when no screen can be taken (n: how many times so far) (desktop/main.js).
  screenHow: () => ipcRenderer.invoke('bridge:screen-how'),
  // Each time the screen locks or unlocks, or the computer sleeps or wakes: fn({ away, n }). Returns
  // the way to stop hearing it.
  onScreenAway: (fn) => {
    if (typeof fn !== 'function') return () => {}
    const heard = (_e, v) => { try { fn({ away: typeof v?.away === 'string' ? v.away : null, n: Number(v?.n) || 0 }) } catch { /* the page's */ } }
    ipcRenderer.on('bridge:screen-away', heard)
    return () => ipcRenderer.removeListener('bridge:screen-away', heard)
  },
  // Settings › You › Appearance: the Mac's desktop picture for the wallpaper (only on a Mac), and the
  // monospace fonts installed, for the terminal's font (desktop/look.js).
  ...(process.platform === 'darwin' ? { desktopPicture: (o) => ipcRenderer.invoke('bridge:desktop-picture', { known: typeof o?.known === 'string' ? o.known : null }) } : {}),
  monoFonts: () => ipcRenderer.invoke('bridge:mono-fonts'),
  // Studio's Focus: this window full screen (true) or back (false), or whether it is (nothing).
  fullScreen: (on) => ipcRenderer.invoke('bridge:full-screen', typeof on === 'boolean' ? on : null),
  // The Computer Use Key (desktop/cukey.js): what the box made of a press, for the app's log and for
  // the box to come forward when it needs you. Answers { show }.
  computerUseKey: (o) => ipcRenderer.invoke('bridge:cu-key', o && typeof o === 'object' ? { ...o } : {}),
  // Dictation's key from other apps (Settings › Voice & Meetings), and its window (?dictate=1): what was
  // pressed before it was ready, its size, whether it's listening (Esc is held for it then), hiding,
  // copying, and the keyboard while its words are edited there (taken, then given back). Pasting
  // where you're typing in another app: the text pasted there (back: from the card, with that app
  // brought to the front first), whether it's allowed (a Mac's Accessibility), and asking for it.
  dictateStatus: () => ipcRenderer.invoke('bridge:dictate-status'),
  hudPaste: (text, o) => ipcRenderer.invoke('bridge:hud-paste', String(text), { back: o?.back === true }),
  // ...or, for a window of Bridge AI's showing another of your devices, into that window's page; and
  // the agent such a window had on screen, when it was the one looked at last.
  hudInto: (text) => ipcRenderer.invoke('bridge:hud-into', String(text)),
  hudLooked: () => ipcRenderer.invoke('bridge:hud-looked'),
  // Edit by voice: what was selected where you were typing, read as the key was let go.
  hudSelection: () => ipcRenderer.invoke('bridge:hud-selection'),
  pasteAccess: () => ipcRenderer.invoke('bridge:paste-access'),
  pasteAsk: () => ipcRenderer.invoke('bridge:paste-ask'),
  dictateConfigure: (s) => ipcRenderer.invoke('bridge:dictate-configure', s),
  // The Talk key from other apps (desktop/talkkey.js): how it stands; look: just changed in Settings;
  // retry: Try Again. restKeys: a new key is being recorded in Settings, so none of the app's own keys
  // is heard till it's done.
  talkKey: (op) => ipcRenderer.invoke('bridge:talk-key', { op: op === 'look' || op === 'retry' ? op : 'status' }),
  restKeys: (on) => ipcRenderer.invoke('bridge:keys-rest', on === true),
  // Talk over other apps (desktop/talkcard.js): what its small card shows, from the main window (null: nothing any
  // more), answered with { seen }; from the card, what was pressed ({ do: 'end' | 'stop' | 'stay', id }), or its height.
  talkCard: (o) => ipcRenderer.invoke('bridge:talk-card', o && typeof o === 'object' ? o : null),
  hudReady: () => ipcRenderer.invoke('bridge:hud-ready'),
  hudSize: (w, h) => ipcRenderer.send('bridge:hud-size', w, h),
  hudPhase: (phase) => ipcRenderer.send('bridge:hud-phase', String(phase)),
  hudHide: () => ipcRenderer.invoke('bridge:hud-hide'),
  hudCopy: (text) => ipcRenderer.invoke('bridge:hud-copy', String(text)),
  hudKeyboard: (on) => ipcRenderer.invoke('bridge:hud-keys', on === true),
  // The pointer on its pill (clicks go through the rest of its window), and Paste again from the
  // list of your dictations.
  hudPointer: (on) => ipcRenderer.send('bridge:hud-pointer', !!on),
  dictateRepaste: (o) => ipcRenderer.invoke('bridge:dictate-repaste', o),
  // Ask From Any App (desktop/askapp.js): its window (?anywhere=1) says when it's ready (what came before
  // that), its size, where the pointer is, how it's going (Esc is held while it listens or waits),
  // hides, takes and gives back the keyboard (the box to type in), copies or pastes the answer into
  // the app it was asked from (and shows again with an answer that came once it was closed), takes a
  // picture of that app's window when you ask, asks macOS for
  // what it needs, and opens an agent in the main window. Settings asks how the keys are, and has
  // them set again once it has saved a change.
  ask: {
    ready: () => ipcRenderer.invoke('bridge:ask-ready'),
    size: (w, h) => ipcRenderer.send('bridge:ask-size', w, h),
    pointer: (on) => ipcRenderer.send('bridge:ask-pointer', !!on),
    phase: (p) => ipcRenderer.send('bridge:ask-phase', String(p)),
    hide: () => ipcRenderer.invoke('bridge:ask-hide'),
    show: () => ipcRenderer.invoke('bridge:ask-show'),
    keys: (on) => ipcRenderer.invoke('bridge:ask-keys', on === true),
    copy: (text) => ipcRenderer.invoke('bridge:ask-copy', String(text)),
    paste: (text, o) => ipcRenderer.invoke('bridge:ask-paste', String(text), { lines: o?.lines === true }),
    picture: () => ipcRenderer.invoke('bridge:ask-picture'),
    allow: (what) => ipcRenderer.invoke('bridge:ask-allow', String(what)),
    open: (paneId) => ipcRenderer.invoke('bridge:ask-open', { paneId: typeof paneId === 'string' ? paneId : null }),
    status: () => ipcRenderer.invoke('bridge:ask-status'),
    configure: () => ipcRenderer.invoke('bridge:ask-configure'),
  },
})
window.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add('in-bridge-app', `platform-${process.platform}`))
