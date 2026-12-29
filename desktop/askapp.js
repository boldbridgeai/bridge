// Ask From Any App (a Beta Feature: Settings › Meetings & Voice › Ask From Any App), from the
// desktop app's side; main.js starts it. ⌘⇧J (Ctrl+Shift+J) in any app: tapped, a box to type in
// over the app; held, Bridge AI listens until you let go. Or a key of its own, held to talk. What's
// open and selected in the app in front comes along (shared/ask/platform.js says what, where), read
// on this computer as the key goes down and shown on one line in the box, where × takes it off. The
// answer comes back in the same small window, over the app, to paste into it or copy. Its page is
// the app's own (?anywhere=1: src/ask/Ask.jsx); the server sends the ask on (server/askapp.js).
//
// What hears the keys is what hears dictation's (dictation.js: native/bridgekeys on a Mac, the
// keyboard hook on Windows and X11, the desktop's portal on Wayland, where a press is all there is,
// so the shortcut there always opens the box). Never a key dictation has, nor the app's own.
//
// What's read, and when (only once a key of this feature is pressed, and kept only in this window
// until you send it):
//   a Mac       bridgekeys context, as the key goes down: the app, its window's title and number,
//               the file it has open, a browser's page and the selected text, through Accessibility
//               (the window's number needs nothing; the rest waits for Accessibility, and the box
//               says why, with Allow). Never ⌘C while the key may be held: an app that can't say
//               what's selected is asked again once it's let go (bridgekeys selection). Finder's
//               selected files, asked of Finder (osascript; macOS asks once to let Bridge AI).
//   Windows     the window in front, its program and title, and File Explorer's selected files,
//               through PowerShell (nothing to allow)
//   X11         the window in front (xprop), and the selected text (X11's own selection, which
//               Electron reads: no key pressed): shown, and sent only when you say so, as it's the
//               whole display's (another app's, or another tab's, as likely as the one in front)
//   Wayland     the selected text, where the desktop shares its selection: the same
// Never anything from Messages or a password manager (shared/ask/apps.js), nor Mail's until you
// turn it on; no text while a password field has the keyboard.
//
// A picture of the window, only when asked for in the box, of the window in front by its number: on a
// Mac taken by Bridge AI Screen (bridgecapture, one picture), which holds Screen Recording, so Bridge
// AI itself never needs it (the agents it starts would have it too); macOS asks about Bridge AI Screen
// the first time, with the tile beside System Settings saying what to do. Elsewhere, Electron's
// desktopCapturer. On a Mac everything here that reads another app or presses keys (bridgekeys
// front, context, selection, paste, and the keys) runs through Bridge AI Screen too (screenhelper.js),
// as dictation's do, never as Bridge AI.
//
// Reminders made from here ("Remind me to…", server/remindme.js) come back in the same window when
// they're due: it asks the server every 20 seconds while the feature is on.
const fs = require('node:fs')
const path = require('node:path')
const { execFile, spawn } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const dict = require('./dictation.js')
const { zoomOf } = require('./floatfit.js')
const onscreen = require('./onscreen.js')
const { PANEL, overApps } = require('./overapps.js')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const run = (cmd, args, o = {}) => new Promise((resolve) => execFile(cmd, args, { timeout: 4000, maxBuffer: 2 * 1024 * 1024, windowsHide: true, ...o }, (err, out) => resolve(err ? null : String(out))))
const lastJson = (out) => { try { return JSON.parse(String(out || '').trim().split('\n').pop()) } catch { return null } }
// Held this long, the shortcut is a hold (talk); let go sooner, a tap (the box to type in).
const HOLD_MS = 280
// A bundle ID as macOS has them (com.apple.Safari).
const BUNDLE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/
const clip = (s, n) => (typeof s === 'string' ? s.slice(0, n) : null)

// ---------- What's in front ----------
// Finder's selected files, asked of Finder (Automation: macOS asks the first time). { files } or
// { error: 'automation' | 'failed' }.
const FINDER = 'tell application "Finder"\nset out to ""\nrepeat with f in (get selection as alias list)\nset out to out & POSIX path of f & linefeed\nend repeat\nreturn out\nend tell'
function finderFiles(runFn = execFile) {
  return new Promise((resolve) => runFn('/usr/bin/osascript', ['-e', FINDER], { timeout: 30000 }, (err, out, errOut) => {
    if (err) return resolve({ error: /-1743|not authori[sz]ed|not allowed/i.test(`${err.message}\n${errOut || ''}`) ? 'automation' : 'failed' })
    resolve({ files: String(out || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 50) })
  }))
}
// Windows: the window in front (its handle, program, the program's description and the window's
// title), and File Explorer's selected files when it's that.
const WIN_FRONT = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  "Add-Type -Namespace BridgeAsk -Name W -MemberDefinition '[DllImport(\"user32.dll\")] public static extern System.IntPtr GetForegroundWindow(); [DllImport(\"user32.dll\")] public static extern int GetWindowThreadProcessId(System.IntPtr h, out int p); [DllImport(\"user32.dll\", CharSet = CharSet.Unicode)] public static extern int GetWindowText(System.IntPtr h, System.Text.StringBuilder s, int n);'",
  '$h = [BridgeAsk.W]::GetForegroundWindow()',
  '$p = 0; [void][BridgeAsk.W]::GetWindowThreadProcessId($h, [ref]$p)',
  '$sb = New-Object System.Text.StringBuilder 512; [void][BridgeAsk.W]::GetWindowText($h, $sb, 512)',
  '$proc = Get-Process -Id $p',
  '$files = @()',
  "if ($proc.ProcessName -eq 'explorer') { foreach ($w in (New-Object -ComObject Shell.Application).Windows()) { if ($w.HWND -eq $h.ToInt64()) { foreach ($i in $w.Document.SelectedItems()) { $files += $i.Path } } } }",
  '@{ window = $h.ToInt64(); pid = $p; app = $proc.ProcessName; name = $proc.MainModule.FileVersionInfo.FileDescription; title = $sb.ToString(); files = @($files) } | ConvertTo-Json -Compress',
].join('\n')
async function windowsFront(runFn = run) {
  const j = lastJson(await runFn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WIN_FRONT], { timeout: 6000 }))
  if (!j || !Number.isFinite(Number(j.window))) return null
  const files = (Array.isArray(j.files) ? j.files : j.files ? [j.files] : []).filter((f) => typeof f === 'string').slice(0, 50)
  return { window: Number(j.window), pid: Number(j.pid) || null, app: clip(j.name, 80) || clip(j.app, 80) || '', name: clip(j.app, 80) || '', title: clip(j.title, 300) || '', files }
}
// X11: the window in front, its class (the program) and title.
async function x11Front(runFn = run) {
  const root = await runFn('xprop', ['-root', '_NET_ACTIVE_WINDOW'])
  const id = /0x[0-9a-f]+/i.exec(root || '')?.[0]
  if (!id || /^0x0+$/i.test(id)) return null
  const out = await runFn('xprop', ['-id', id, 'WM_CLASS', '_NET_WM_NAME']) || ''
  const cls = /WM_CLASS\(STRING\) = "([^"]*)"(?:, "([^"]*)")?/.exec(out)
  const title = /_NET_WM_NAME\(UTF8_STRING\) = "((?:[^"\\]|\\.)*)"/.exec(out)?.[1]?.replace(/\\(.)/g, '$1') || ''
  // (Its program by WM_CLASS's class, "firefox", rather than its instance, "Navigator"; both are
  // looked at for what's never read.)
  return { window: parseInt(id, 16), app: clip(cls?.[2] || cls?.[1] || '', 80), name: clip(cls?.[2] || cls?.[1] || '', 80), instance: clip(cls?.[1] || '', 80), title: clip(title, 300) }
}

// An answer as it's pasted: line breaks of every kind (CR, vertical tab, form feed, NEL, the line and
// paragraph separators) one line feed, then no C0 or C1 control but tab and line feed, no bidi
// embedding, override or isolate, no zero-width character, and none at its ends.
const answerText = (t) => String(t ?? '').replace(/\r\n?|[\u000B\u000C\u0085\u2028\u2029]/g, '\n').replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069\u200B-\u200D\u2060\uFEFF]/g, '').trim()

// ---------- The app's side ----------
// electron: its modules; ROOT: Bridge AI's code (shared/, native/bin); DATA: the data folder;
// URL_BASE: the server; preload: the windows' preload; trusted(e): an IPC call from the app's own
// page; perms: the app's permissions (permissions.js), for Accessibility; askAccess(pane): the tile
// beside System Settings (main.js showTile); openAgent(paneId): the main window, at that agent (or
// Chief of Staff's, when none is named); api(path, init): a request to the server, as the app makes
// them (its key); openApp(bundle): brings an app to the front again (the tests stand in for it);
// onStatus(view): told each time the keys are set (main.js, for what Accessibility is for). helper:
// Bridge AI Screen on a Mac (screenhelper.js: run, spawn, allowed, ask), tool(name): one of its tools'
// files (bridgekeys). The tests stand in for the rest: frontWin, frontX11, finder.
const openBundle = (bundle) => new Promise((resolve) => execFile('/usr/bin/open', ['-b', bundle], { timeout: 5000 }, () => resolve()))
function start({ electron, ROOT, DATA, URL_BASE, preload, helper = null, tool = null, trusted = () => true, perms = null, askAccess = null, openAgent = null, api = null, openApp = openBundle, onStatus = null, frontWin = windowsFront, frontX11 = x11Front, finder = finderFiles, poll = 20000 }) {
  const { BrowserWindow, globalShortcut, screen, ipcMain, clipboard, systemPreferences, shell, desktopCapturer } = electron
  const IS_MAC = process.platform === 'darwin'
  const helperBin = () => process.env.BRIDGE_KEYS || (tool ? tool('bridgekeys') : path.join(ROOT, 'native', 'bin', 'bridgekeys'))
  // bridgekeys, on a Mac through Bridge AI Screen (its route: Bridge AI's own only while that
  // permission is still being handed over), never as Bridge AI: what it printed, or null.
  const keys = (args, o = {}) => (IS_MAC && helper ? helper.run('bridgekeys', args, { timeout: o.timeout || 4000, input: '' }).then((r) => (r.error ? null : String(r.stdout || '')), () => null) : run(helperBin(), args, o))
  const permitted = (bin, args, opts) => (IS_MAC && helper ? helper.spawn('bridgekeys', args) : spawn(bin, args, opts))
  const readConfig = () => { try { return JSON.parse(fs.readFileSync(path.join(DATA, 'config.json'), 'utf8')) } catch { return {} } }
  let lib = null
  let facts = null
  let cap = { can: false }
  let settings = {} // config.json's ask, with on: the Beta Feature's switch, and the dictation key
  let status = { on: false }
  let sources = []
  let win = null
  let ready = false
  let pending = [] // what the page is told once it's ready
  let keyboard = false // the window has the keyboard (the box to type in)
  let front = null // the app the key was pressed in: { app, bundle, pid } (a Mac), { window, pid } (Windows)
  let ctx = null // what was read of it: a promise of the context, for this press
  let press = 0 // each press: what an earlier one was still reading doesn't land on this one
  let downAt = 0
  let holdTimer = null
  let held = false
  let esc = false

  // ---------- The window ----------
  // In the middle at the top of the screen you're on, as dictation's pill is: it keeps its width and
  // top and grows down to fit (the page says how tall). Clicks go through it but for the box (a Mac
  // and Windows). On a Mac it never takes the keyboard but while you type in it (takeKeys).
  const SIZE = { w: 480, h: 64 }
  let tall = SIZE.h
  const CLICK_THROUGH = IS_MAC || process.platform === 'win32'
  const place = (w = SIZE.w, h = SIZE.h) => {
    const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    // (Never taller than the screen: onscreen.js.)
    return onscreen.fitOn(screen, { x: Math.round(a.x + (a.width - w) / 2), y: Math.round(a.y + 2), width: w, height: h })
  }
  function show() {
    if (!win || win.isDestroyed()) {
      ready = false
      win = new BrowserWindow({
        ...place(), frame: false, transparent: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
        skipTaskbar: true, hasShadow: false, alwaysOnTop: true, acceptFirstMouse: true, show: false, title: 'Bridge AI ask',
        ...(IS_MAC ? { focusable: false } : {}), ...PANEL,
        webPreferences: { preload, contextIsolation: true, sandbox: true, v8CacheOptions: 'none' },
      })
      win.setAlwaysOnTop(true, 'floating')
      overApps(win)
      if (CLICK_THROUGH) win.setIgnoreMouseEvents?.(true, { forward: true })
      // Not in pictures of the screen (a screen you share on a call), nor in its own of the window.
      win.setContentProtection(true)
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      win.webContents.on('will-navigate', (e) => e.preventDefault())
      win.webContents.on('did-start-loading', () => { ready = false })
      win.on('closed', () => { win = null; ready = false; keyboard = false; holdEsc(false) })
      // You clicked into another app while typing: it has the keyboard again.
      win.on('blur', () => { if (!keyboard) return; keyboard = false; if (IS_MAC) win?.setFocusable?.(false) })
      win.once('ready-to-show', () => win?.showInactive())
      win.loadURL(`${URL_BASE}/?anywhere=1`)
      return
    }
    const z = zoomOf(win)
    win.setBounds(place(2 * Math.ceil((SIZE.w * z) / 2), Math.ceil(tall * z)))
    if (CLICK_THROUGH) win.setIgnoreMouseEvents?.(true, { forward: true })
    if (!win.isVisible()) win.showInactive()
  }
  const hide = () => { holdEsc(false); if (win && !win.isDestroyed() && win.isVisible()) win.hide() }
  const tell = (detail) => {
    if (!ready || !win || win.isDestroyed()) { pending.push(detail); if (pending.length > 20) pending.shift(); return }
    win.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent('bridge-ask', { detail: ${JSON.stringify(detail)} }))`).catch(() => {})
  }
  // Esc stops it while it listens (held only then: it's every app's Esc meanwhile).
  function holdEsc(on) {
    if (on === esc) return
    esc = on
    if (on) { if (!globalShortcut.register('Escape', () => tell({ type: 'cancel' }))) esc = false } else globalShortcut.unregister('Escape')
  }
  // The keyboard, for the box: on a Mac the window is let take it, and given back to the app you
  // were in (brought to the front again) once you're done.
  function takeKeys() {
    if (!win || win.isDestroyed()) return false
    keyboard = true
    if (IS_MAC) { win.setFocusable(true); electron.app?.focus?.({ steal: true }) }
    win.focus()
    return true
  }
  async function giveKeys() {
    if (!keyboard) return false
    keyboard = false
    if (!win || win.isDestroyed()) return true
    if (IS_MAC) {
      win.setFocusable(false)
      if (front?.bundle) { await openApp(front.bundle); await frontNow(front.bundle, 1000) }
    } else win.blur?.()
    return true
  }
  const isPanel = (w) => !!w && w === win

  // ---------- What's in front ----------
  async function frontNow(bundle, ms = 1500) {
    const end = Date.now() + ms
    while (Date.now() < end) {
      const j = lastJson(await keys(['front']))
      if (j && Number.isInteger(j.pid) && j.pid !== process.pid && (!bundle || j.bundle === bundle)) return j
      await sleep(100)
    }
    return null
  }
  // What's open and selected in the app in front, as the page shows it and the server sends it on:
  // { app, bundle, kind, title, document, url, text, files, window, never, mail, needs, secure, more }.
  // window stays here (the picture's); more: what's still to come (Finder's files, a second look at
  // the selection once the key is let go).
  const appsLib = () => lib.apps
  // Never read, or Mail, by any of the names a window has (X11: its instance and its class).
  const readableAny = (a, mail) => {
    for (const name of [a.name, a.app].filter(Boolean)) { const r = appsLib().readable({ ...a, name, app: name }, { mail }); if (!r.ok) return r }
    return appsLib().readable(a, { mail })
  }
  const kindOfAny = (f) => { const k = appsLib().kindOf({ name: f.name }); return k === 'other' || k === 'none' ? appsLib().kindOf({ name: f.instance || f.app }) : k }
  async function readFront(info) {
    const out = { app: '', bundle: '', kind: 'none', title: '', document: null, url: null, text: null, files: [], needs: null }
    const mail = settings.mail === true
    if (IS_MAC && cap.app) {
      const who = info?.pid > 0 ? info : lastJson(await keys(['front']))
      if (!who) return out
      Object.assign(out, { app: clip(who.app, 80) || '', bundle: BUNDLE.test(who.bundle || '') ? who.bundle : '', pid: who.pid })
      const can = appsLib().readable({ bundle: out.bundle, name: out.app }, { mail })
      out.kind = appsLib().kindOf({ bundle: out.bundle, name: out.app })
      if (!can.ok) return { ...out, [can.why === 'never' ? 'never' : 'mail']: true }
      const j = lastJson(await keys(['context', '--no-copy', ...(who.pid > 0 ? ['--pid', String(who.pid)] : [])], { timeout: 3000 }))
      if (!j) return out
      if (j.never) return { ...out, never: true }
      out.window = Number.isInteger(j.window) ? j.window : null
      if (j.error === 'accessibility') return { ...out, needs: 'accessibility' }
      if (j.error) return out
      // A page or window that's never read (a browser's passwords, a password manager's web vault), or
      // mail in a browser with Mail's switch off: nothing of it, now that its page and title are known.
      const seen = appsLib().readable({ bundle: out.bundle, name: out.app, url: j.url || '', title: j.title || '' }, { mail })
      if (!seen.ok) return { ...out, window: seen.why === 'never' ? null : out.window, [seen.why === 'never' ? 'never' : 'mail']: true }
      Object.assign(out, { title: clip(j.title, 300) || '', document: clip(j.document, 2000), url: /^https?:\/\//i.test(j.url || '') ? clip(j.url, 2000) : null, text: j.secure ? null : clip(j.text, 20000), secure: !!j.secure, via: j.via || null })
      if (out.bundle === 'com.apple.finder' && cap.files === 'finder') out.more = 'files'
      else if (j.via === 'none' && !j.secure) out.more = 'text'
      return out
    }
    if (process.platform === 'win32') {
      const f = await frontWin().catch(() => null)
      if (!f) return out
      Object.assign(out, { app: f.app, name: f.name, kind: appsLib().kindOf({ name: f.name }), window: f.window })
      const can = appsLib().readable({ name: f.name, title: f.title }, { mail })
      // (Mail's window kept, its answer to paste there: only what's in it doesn't go.)
      if (!can.ok) return { ...out, window: can.why === 'never' ? null : out.window, [can.why === 'never' ? 'never' : 'mail']: true }
      return { ...out, title: f.title, files: f.files }
    }
    if (process.platform === 'linux') {
      const f = facts.wayland ? null : await frontX11().catch(() => null)
      if (f) Object.assign(out, { app: f.app, name: f.name, kind: kindOfAny(f), window: f.window, title: f.title })
      // (X11 names a window twice, its class and its instance: Firefox's are "firefox", "Navigator".)
      const can = readableAny({ name: out.name || '', app: f?.instance || '', title: out.title }, mail)
      if (!can.ok) return { ...out, window: can.why === 'never' ? null : out.window, title: '', [can.why === 'never' ? 'never' : 'mail']: true }
      // The desktop's own selection (PRIMARY) is the whole display's: made in another app, or another
      // tab of this one (a vault, a mail), as likely as in what's in front. So it's only shown, and
      // goes when you say so in the box (unsure).
      if (cap.text === 'primary') {
        let t = ''
        try { t = clipboard.readText('selection') } catch { /* none */ }
        t = clip(t, 20000) || null
        if (t) out.unsure = t
      }
      return out
    }
    return out
  }
  // The rest of it, once the key is let go: Finder's files, or the selection an app couldn't say
  // (⌘C, now that no key is held).
  async function readMore(c) {
    if (!c?.more) return c
    if (c.more === 'files') {
      const r = await finder()
      if (r.error === 'automation') return { ...c, more: null, needs: 'automation' }
      return { ...c, more: null, files: r.files || [] }
    }
    if (c.more === 'text' && IS_MAC) {
      const j = lastJson(await keys(['selection', ...(c.pid > 0 ? ['--pid', String(c.pid)] : [])], { timeout: 5000 }))
      return { ...c, more: null, text: typeof j?.text === 'string' ? clip(j.text, 20000) : null }
    }
    return { ...c, more: null }
  }
  // As the page has it: without the window's number (the picture's, which stays here).
  const forPage = (c) => { if (!c) return null; const { window: _w, pid: _p, name: _n, ...rest } = c; return rest }

  // ---------- The keys ----------
  // via: 'shortcut' (tapped for the box, held to talk) or 'key' (held to talk; tapped, it listens
  // until it's pressed again, as dictation's key does).
  function onDown(via, at, info) {
    const n = ++press
    downAt = at
    held = false
    clearTimeout(holdTimer)
    // The shortcut again while the box is up: it closes.
    if (via === 'shortcut' && keyboard && win?.isVisible()) { holdTimer = null; tell({ type: 'close' }); return }
    // Pressed while the box has the keyboard (Bridge AI is in front only for that): about the same
    // app as the box, which is what's read already.
    const ours = keyboard || (IS_MAC && info?.pid === process.pid)
    if (!ours) {
      front = IS_MAC && Number.isInteger(info?.pid) ? { app: clip(info.app, 80) || '', bundle: BUNDLE.test(info.bundle || '') ? info.bundle : '', pid: info.pid } : null
      ctx = readFront(front).catch(() => null)
      ctx.then((c) => { if (n === press && c) { if (!IS_MAC && c.pid) front = { pid: c.pid, window: c.window }; tell({ type: 'context', n, context: forPage(c) }) } })
    } else ctx?.then((c) => { if (n === press && c) tell({ type: 'context', n, context: forPage(c) }) })
    show()
    // A key that can't be heard let go (Wayland, or no hook): the shortcut opens the box at once.
    const tapOnly = status.via === 'shortcut'
    if (via === 'shortcut' && tapOnly) { typeBox(n, at); return }
    if (via === 'shortcut') {
      tell({ type: 'press', n, at })
      holdTimer = setTimeout(() => { holdTimer = null; held = true; holdEsc(true); tell({ type: 'down', n, at }) }, HOLD_MS)
      return
    }
    held = true
    holdEsc(true)
    tell({ type: 'down', n, at })
  }
  function onUp(via, at) {
    const n = press
    if (via === 'shortcut' && holdTimer) { clearTimeout(holdTimer); holdTimer = null; typeBox(n, at); return }
    if (!held) return
    held = false
    tell({ type: 'up', n, at })
    // Once it's let go: the rest of what's in front (Finder's files, or a selection read with ⌘C).
    ctx?.then((c) => (c?.more ? readMore(c) : null)).then((c) => { if (c && n === press) { ctx = Promise.resolve(c); tell({ type: 'context', n, context: forPage(c) }) } })
  }
  // The box to type in: shown with what was read, then the keyboard (only once what's selected has
  // been read: ⌘C into this window would copy nothing).
  async function typeBox(n, at) {
    tell({ type: 'type', n, at })
    const c = await Promise.race([ctx, sleep(1500)]).catch(() => null)
    const more = c?.more ? await Promise.race([readMore(c), sleep(2500).then(() => null)]) : null
    if (n !== press) return
    if (more) { ctx = Promise.resolve(more); tell({ type: 'context', n, context: forPage(more) }) }
    takeKeys()
  }
  function onCancel() { tell({ type: 'cancel', n: press }) }

  // ---------- Setting the keys ----------
  const canon = (a) => { const k = a && lib.parseKey(a, process.platform); return k ? lib.keyString(k, process.platform) : null }
  async function register(accel, via) {
    const handlers = { onDown: (at, info) => onDown(via, at, info), onUp: (at) => onUp(via, at), onCancel }
    if (status.via === 'bridgekeys') {
      const mk = lib.isLone(accel) ? null : lib.macKey(accel)
      if (!lib.isLone(accel) && !mk) return { error: 'key' }
      return new Promise((resolve) => {
        let s = null
        const timer = setTimeout(() => resolve({ ok: true, s }), 3000)
        s = dict.helperSource({ bin: helperBin(), ...(lib.isLone(accel) ? { lone: lib.macLone(accel) } : mk), spawnFn: permitted, ...handlers, onState: (j) => { clearTimeout(timer); resolve(j.ready ? { ok: true, s } : { error: j.error === 'taken' ? 'taken' : j.error || 'failed', by: j.by, s }) } })
      })
    }
    if (status.via === 'uiohook') {
      const s = dict.hookSource({ accel, codes: lib.hookKey(accel, process.platform), globalShortcut, hook: dict.loadHook(), settle: process.platform === 'linux' ? 40 : 0, modOf: lib.hookMod, ...handlers })
      return s.ok ? { ok: true, s } : { error: 'taken', s }
    }
    const s = dict.shortcutSource({ accel, globalShortcut, ...handlers })
    return s.ok ? { ok: true, s } : { error: 'taken', s }
  }
  let applying = 0
  let resting = false // while a new key is being recorded in Settings (main.js restKeys): none is heard
  async function apply() {
    const gen = ++applying
    for (const s of sources) s.stop()
    sources = []
    if (resting) return status
    const plat = process.platform
    const shortcut = canon(settings.shortcut) || canon(lib.defaultShortcut(plat))
    const key = settings.key ? (lib.isLone(settings.key) ? settings.key : canon(settings.key)) : null
    const dictKey = settings.dictationKey ? (lib.isLone(settings.dictationKey) ? settings.dictationKey : canon(settings.dictationKey)) : canon(lib.defaultKey(plat))
    const lone = lib.loneKeys(facts)
    status = { on: settings.on === true, can: !!cap.can, mode: cap.mode || null, via: cap.via || null, why: cap.why || null, keyAsks: !!cap.keyAsks, shortcut, key, dictationKey: dictKey, active: {}, taken: {}, clash: {}, needs: {}, lone: IS_MAC && lone.keys.length ? lone : null, cap }
    if (!status.on || !cap.can) { stopPolling(); return status }
    const clash = (k) => (k === dictKey ? 'dictation' : k === canon(lib.appShortcut(plat)) ? 'app' : null)
    const set = async (name, accel) => {
      const c = clash(accel)
      if (c) { status.clash[name] = c; return }
      // A lone key (Fn, the right ⌥) only where the Mac's helper hears it, and with Input Monitoring.
      if (lib.isLone(accel) && !(IS_MAC && lone.keys.includes(accel))) { status.clash[name] = 'lone'; return }
      const r = await register(accel, name)
      if (gen !== applying) { r.s?.stop(); return }
      if (r.ok) { sources.push(r.s); status.active[name] = true; return }
      r.s?.stop()
      if (r.error === 'input-monitoring') status.needs[name] = 'input-monitoring'
      else if (r.error === 'taken') status.taken[name] = r.by || 'app'
      else status.taken[name] = 'failed'
    }
    await set('shortcut', shortcut)
    if (key && key !== shortcut && gen === applying) await set('key', key)
    if (gen === applying) startPolling()
    return status
  }

  // ---------- Reminders due ----------
  let pollTimer = null
  function startPolling() {
    if (pollTimer || !api) return
    const look = async () => {
      const r = await api('/reminders/due', { method: 'POST' }).then((x) => (x.ok ? x.json() : null), () => null)
      for (const x of r?.due || []) { show(); tell({ type: 'reminder', reminder: x }) }
    }
    pollTimer = setInterval(look, poll)
    setTimeout(look, Math.min(poll, 3000))
  }
  function stopPolling() { clearInterval(pollTimer); pollTimer = null }

  // ---------- Pasting the answer, and a picture of the window ----------
  // (Bridge AI Screen's Accessibility, or, while it's being handed over, Bridge AI's own: screenhelper.js.)
  const axAllowed = async () => !IS_MAC || (helper ? !!(await helper.allowed(['accessibility', 'post']).catch(() => null))?.any : !!systemPreferences?.isTrustedAccessibilityClient?.(false))
  // Into the app it was asked from, and only that: on a Mac by its bundle ID (an app with none can't
  // be told from another, so nothing's pasted), its pid checked again by the helper just before it
  // presses ⌘V; on Windows and X11 by its window, looked at again just before Ctrl+V; on Wayland,
  // where nothing says which window has the keyboard, one line at most (wtype types a line break as
  // Return). More than one line into a terminal, where each runs as a command, waits for you to say
  // so (lines: how many it has). What goes in is the answer as text: line breaks of every kind as
  // one, none at its ends (one at the end would run it), no control or bidi characters (ESC [201~
  // would end a terminal's paste, ^O run the line). Refused once the box stepped aside (Windows,
  // Linux), it comes back to say why.
  const lineCount = (t) => t.split('\n').length
  async function paste(said, { lines = false } = {}) {
    if (!cap.paste) return { error: 'off' }
    const text = answerText(said)
    if (!text) return { error: 'failed' }
    const multi = text.includes('\n')
    if (cap.paste === 'bridgekeys') {
      if (!(await axAllowed())) return { error: 'accessibility' }
      if (!front?.bundle) return { error: 'unknown' }
      if (multi && !lines && lib.apps.isTerminal({ bundle: front.bundle, name: front.app })) return { error: 'terminal', app: front.app, lines: lineCount(text) }
      if (keyboard) await giveKeys()
      else await openApp(front.bundle)
      const now = await frontNow(front.bundle)
      if (!now) return { error: 'moved' }
      return dict.helperPaste({ bin: helperBin(), text, pid: now.pid, spawnFn: permitted })
    }
    if (cap.paste === 'wtype' && multi) return { error: 'lines', lines: lineCount(text) }
    const was = await Promise.resolve(ctx).catch(() => null)
    if (cap.paste !== 'wtype' && !Number.isFinite(was?.window)) return { error: 'unknown' }
    // Windows and Linux: the window steps aside, and the app beneath it has the keys.
    keyboard = false
    hide()
    const refused = (r) => { show(); return r }
    await sleep(200)
    if (BrowserWindow.getFocusedWindow()) return refused({ error: 'focus' })
    if (cap.paste === 'wtype') return dict.typeIn({ text })
    const look = () => (process.platform === 'win32' ? frontWin() : frontX11()).catch(() => null)
    const now = await look()
    if (!now || now.window !== was.window) return refused({ error: 'moved' })
    const terminal = [now.name, now.instance, now.app].some((n) => n && lib.apps.isTerminal({ name: n })) || (process.platform === 'linux' && lib.isTerminal(await dict.activeClass()))
    if (terminal && multi && !lines) return refused({ error: 'terminal', app: was.app || now.app, lines: lineCount(text) })
    // (Looked at once more as the key is about to go: still that window.)
    const r = await dict.keyPaste({ text, clipboard, hook: dict.loadHook(), terminal: terminal && process.platform === 'linux', check: async () => (await look())?.window === was.window })
    return r?.error ? refused(r) : r
  }
  let askedScreen = false
  const screenOk = async () => !IS_MAC || (helper ? !!(await helper.allowed(['screen']).catch(() => null))?.any : systemPreferences.getMediaAccessStatus('screen') === 'granted')
  async function picture() {
    if (!cap.picture) return { error: 'off' }
    const c = await Promise.resolve(ctx).catch(() => null)
    if (!c || c.never || c.mail) return { error: 'window' }
    if (!(await screenOk())) {
      // The first time, macOS's own question (Bridge AI Screen's, on a Mac); after that, System
      // Settings and the tile.
      if (!askedScreen) { askedScreen = true; if (IS_MAC && helper) await helper.ask('screen').catch(() => null); else await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 1, height: 1 } }).catch(() => []) } else await allow('screen')
      return { error: 'screen' }
    }
    if (!Number.isFinite(c.window)) return { error: 'window' }
    if (IS_MAC && helper) return windowPicture(c.window)
    const list = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 1600, height: 1600 }, fetchWindowIcons: false }).catch(() => [])
    const s = list.find((x) => String(x.id).startsWith(`window:${c.window}:`))
    if (!s || s.thumbnail.isEmpty()) return { error: 'window' }
    const { width, height } = s.thumbnail.getSize()
    return { image: s.thumbnail.toDataURL(), width, height }
  }
  // One picture of that window, from Bridge AI Screen (bridgecapture stream, JPEG: its first
  // picture, and it's let go), no bigger than 1600 a side.
  function windowPicture(id) {
    return new Promise((resolve) => {
      const c = helper.spawn('bridgecapture', ['stream', `window:${Math.trunc(id)}`, '1600', '1600', '2', '85', 'jpeg'])
      let buf = Buffer.alloc(0)
      let done = false
      const end = (v) => { if (done) return; done = true; clearTimeout(t); try { c.stdin.end() } catch { /* gone */ } try { c.kill('SIGTERM') } catch { /* gone */ } resolve(v) }
      const t = setTimeout(() => end({ error: 'window' }), 8000)
      c.on('error', () => end({ error: 'window' }))
      c.on('close', () => end({ error: 'window' }))
      c.stdout.on('data', (d) => {
        buf = Buffer.concat([buf, d])
        while (buf.length >= 5) {
          const len = buf.readUInt32BE(0)
          if (len < 1 || len > 64 * 1024 * 1024) return end({ error: 'window' })
          if (buf.length < 4 + len) return
          const kind = buf[4]
          const body = buf.subarray(5, 4 + len)
          buf = buf.subarray(4 + len)
          if (kind === 1 && body.length > 8) return end({ image: `data:image/jpeg;base64,${body.subarray(8).toString('base64')}`, width: body.readUInt32BE(0), height: body.readUInt32BE(4) })
        }
      })
    })
  }
  // What macOS asks about, when the box says what it's for: Accessibility (what's selected, and
  // pasting), Screen Recording (a picture), Automation (Finder's files).
  async function allow(what) {
    if (!IS_MAC) return null
    if (what === 'accessibility') {
      if (await axAllowed()) return 'ok'
      // (Asked for Bridge AI Screen, never Bridge AI: permissions.js.)
      const r = perms ? await perms.ask('accessibility') : null
      if (r) return r
      askAccess?.('accessibility')
      return 'asked'
    }
    if (what === 'screen') {
      if (await screenOk()) return 'ok'
      if (helper) {
        helper.watch?.(5 * 60_000)
        if (await helper.ask('screen').catch(() => null)) return 'ok'
        await new Promise((r) => setTimeout(r, 350))
        if (await screenOk()) return 'ok'
      }
      await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture').catch(() => {})
      askAccess?.('screen')
      return 'opened'
    }
    if (what === 'automation') {
      await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Automation').catch(() => {})
      askAccess?.('automation')
      return 'opened'
    }
    return null
  }

  // ---------- From the page ----------
  const fromPanel = (e) => !!win && !win.isDestroyed() && e.sender === win.webContents
  ipcMain.handle('bridge:ask-ready', (e) => { if (!fromPanel(e)) return null; ready = true; const p = pending; pending = []; return p })
  ipcMain.on('bridge:ask-size', (e, w, h) => {
    if (!fromPanel(e) || !Number.isFinite(h)) return
    tall = Math.max(48, Math.min(640, h))
    const z = zoomOf(win)
    const nw = 2 * Math.ceil((SIZE.w * z) / 2), nh = Math.ceil(tall * z)
    const b = win.getBounds()
    if (b.height === nh && b.width === nw) return
    win.setBounds(onscreen.fitOn(screen, { x: Math.round(b.x + (b.width - nw) / 2), y: b.y, width: nw, height: nh }))
  })
  ipcMain.on('bridge:ask-pointer', (e, on) => { if (fromPanel(e) && CLICK_THROUGH) win.setIgnoreMouseEvents?.(!on, { forward: true }) })
  // (Not while it waits for an answer, which can be minutes: Esc is the other apps' again by then.)
  ipcMain.on('bridge:ask-phase', (e, phase) => { if (fromPanel(e)) holdEsc(['listening', 'opening', 'working'].includes(phase) && !keyboard) })
  ipcMain.handle('bridge:ask-hide', async (e) => { if (fromPanel(e)) { await giveKeys(); hide() } return true })
  // An answer that came once the window was closed while it waited: shown again, over the app.
  ipcMain.handle('bridge:ask-show', (e) => { if (fromPanel(e)) show(); return true })
  ipcMain.handle('bridge:ask-keys', (e, on) => (fromPanel(e) ? (on === true ? takeKeys() : giveKeys()) : false))
  ipcMain.handle('bridge:ask-copy', (e, text) => { if (!fromPanel(e) || typeof text !== 'string') return false; clipboard.writeText(text.slice(0, 200_000)); return true })
  ipcMain.handle('bridge:ask-paste', (e, text, o) => (fromPanel(e) && typeof text === 'string' && text ? paste(text.slice(0, 100_000), { lines: o?.lines === true }) : { error: 'off' }))
  ipcMain.handle('bridge:ask-picture', (e) => (fromPanel(e) ? picture() : { error: 'off' }))
  ipcMain.handle('bridge:ask-allow', (e, what) => (fromPanel(e) || trusted(e) ? allow(String(what)) : null))
  ipcMain.handle('bridge:ask-open', async (e, o) => {
    if (!fromPanel(e)) return false
    await giveKeys()
    hide()
    openAgent?.(typeof o?.paneId === 'string' ? o.paneId.slice(0, 200) : null)
    return true
  })
  // (What's allowed, as last looked at: Bridge AI Screen's, asked each time the box or the app asks.)
  let allowedNow = { accessibility: false, screen: false }
  const lookAllowed = async () => { allowedNow = { accessibility: await axAllowed(), screen: await screenOk() }; return allowedNow }
  const view = () => ({ ...status, allowed: { ...allowedNow } })
  ipcMain.handle('bridge:ask-status', async (e) => (fromPanel(e) || trusted(e) ? (await lookAllowed(), view()) : null))
  // Settings saved a change (to config.json, by the server): looked at now, rather than when the
  // folder's watch says so; the keys as they are then.
  ipcMain.handle('bridge:ask-configure', async (e) => {
    if (!trusted(e)) return null
    clearTimeout(again)
    settings = fromConfig()
    if (lib) { await apply(); await lookAllowed(); onStatus?.(view()) }
    await lookAllowed()
    return view()
  })
  // Settings changed anywhere (this window's Settings, another device's, a phone): looked at again.
  const fromConfig = () => { const c = readConfig(); return { on: c.trials?.['ask-anywhere'] === true, shortcut: c.ask?.shortcut || null, key: c.ask?.key || null, mail: c.ask?.mail === true, dictationKey: c.dictation?.key || null } }
  let watching = null
  let again = null
  const reread = () => { clearTimeout(again); again = setTimeout(async () => { const next = fromConfig(); if (JSON.stringify(next) === JSON.stringify(settings)) return; settings = next; await apply(); onStatus?.(view()) }, 400) }

  // What this computer has, then the keys as Settings has them.
  return (async () => {
    const imp = (f) => import(pathToFileURL(path.join(ROOT, 'shared', f)).href)
    const [keys, platform, apps, askPlat] = await Promise.all([imp('dictation/keys.js'), imp('dictation/platform.js'), imp('ask/apps.js'), imp('ask/platform.js')])
    lib = { ...keys, ...platform, ...askPlat, apps }
    facts = { platform: process.platform, arch: process.arch, desktop: true, electron: Number(String(process.versions.electron).split('.')[0]) }
    if (IS_MAC) facts.helper = fs.existsSync(helperBin())
    if (process.platform === 'linux') {
      facts.wayland = String(process.env.XDG_SESSION_TYPE || '').toLowerCase() === 'wayland'
      facts.session = process.env.XDG_CURRENT_DESKTOP || ''
      if (facts.wayland) { [facts.portal, facts.wtype] = await Promise.all([dict.hasPortal(), dict.onPath('wtype')]); facts.entry = dict.hasEntry() }
    }
    if (process.platform === 'win32' || (process.platform === 'linux' && !facts.wayland)) facts.hook = !!dict.loadHook()
    cap = lib.askAnywhere(facts)
    settings = fromConfig()
    await apply()
    await lookAllowed()
    onStatus?.(view())
    try { watching = fs.watch(DATA, (_ev, name) => { if (name === 'config.json') reread() }) } catch { /* looked at when Settings says */ }
    return { view, isPanel, rest: (on) => { if (!!on === resting) return null; resting = !!on; return apply() }, stop: () => { for (const s of sources) s.stop(); stopPolling(); watching?.close() } }
  })()
}

module.exports = { start, finderFiles, windowsFront, x11Front, answerText, WIN_FRONT, HOLD_MS }
