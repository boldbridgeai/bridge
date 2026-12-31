// Every window of the app's whole on a screen (desktop/onscreen.js): inside one screen's work area,
// never bigger than it, as it opens and as the screens change. The main window the first time (no
// window.json), in the middle of the main screen and no bigger than it: on a laptop's 1366×768, and
// at Windows' 125% and 150% (fewer points). Where it was left, from screens that have changed since:
// a monitor to the left (negative x) or above (negative y) unplugged, one still there kept as it is, a
// window across two screens moved onto the one it's mostly on, one bigger than the screen it's on
// now, the taskbar at the top or the left, a portrait screen, a window off every screen, and
// window.json that isn't numbers. A minimum size no bigger than a small screen. The floating card's
// see-through margin past the edge, as it's put there. An open window made whole again (not one
// minimized, maximized or full screen), and every window looked at again when a screen is added,
// taken away or changed. And that the app uses it: the main window, an agent popped out, another
// computer's window, Ask's and dictation's windows, a screen in a window of its own, the screens
// watched, and opening Bridge AI again with its window closed (Windows and Linux keep it running in
// the system tray then) shows its window, which showed nothing; and a slow start says it's starting,
// in a window never left behind. The pages the app shows itself (desktop/splash.js), some before its
// own copy is checked: the logo built in as a picture, and a policy that loads nothing else.
import fs from 'node:fs'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { checks, ROOT } from '../lib/harness.mjs'

const { ok, done } = checks('window-onscreen')
const require = createRequire(import.meta.url)
const { fit, fitOn, minSize, keep, watch } = require(path.join(ROOT, 'desktop', 'onscreen.js'))

// A screen as Electron's screen module says it, in points: its bounds and its work area.
const screenOf = (x, y, width, height, work = {}) => ({ bounds: { x, y, width, height }, workArea: { x, y, width, height, ...work } })
// Whole on a work area a: inside it, no bigger than it.
const whole = (b, a) => b.x >= a.x && b.y >= a.y && b.x + b.width <= a.x + a.width && b.y + b.height <= a.y + a.height
const FIRST = { width: 1500, height: 960 } // the main window the first time (desktop/main.js loadBounds)

// ---------- The first time: in the middle of the main screen, no bigger than it ----------
{
  // A 1366×768 laptop, the taskbar's 40 at the bottom.
  const laptop = screenOf(0, 0, 1366, 768, { height: 728 })
  const a = fit(FIRST, [laptop], { primary: laptop })
  ok(a.x === 0 && a.y === 0 && a.width === 1366 && a.height === 728, 'a 1366×768 laptop: the whole work area, not 1500 by 960 (wider and taller than the screen)', a)
  // 1366×768 at 125%: 1093 by 614 points, the taskbar's 48 pixels 38 points.
  const at125 = screenOf(0, 0, 1093, 614, { height: 576 })
  const b = fit(FIRST, [at125], { primary: at125 })
  ok(whole(b, at125.workArea) && b.width === 1093 && b.height === 576, 'the same at 125%: no bigger than its 1093 by 576 points', b)
  // 1920×1080 at 150%: 1280 by 720 points.
  const at150 = screenOf(0, 0, 1280, 720, { height: 672 })
  const c = fit(FIRST, [at150], { primary: at150 })
  ok(whole(c, at150.workArea) && c.width === 1280 && c.height === 672, '1920×1080 at 150%: no bigger than its 1280 by 672 points', c)
  // A big screen: as it is, in the middle.
  const big = screenOf(0, 0, 2560, 1440, { height: 1400 })
  const d = fit(FIRST, [big], { primary: big })
  ok(d.width === 1500 && d.height === 960 && d.x === 530 && d.y === 220, 'a big screen: 1500 by 960, in the middle of the work area', d)
  // The main screen isn't the first listed, and a second screen to the left: on the main one.
  const left = screenOf(-1920, 0, 1920, 1080, { height: 1040 })
  const e = fit(FIRST, [left, laptop], { primary: laptop })
  ok(whole(e, laptop.workArea), 'with a second screen to the left: on the main screen', e)
  // A Mac: under the menu bar, above the Dock.
  const air = screenOf(0, 0, 1440, 900, { y: 25, height: 800 })
  const f = fit(FIRST, [air], { primary: air })
  ok(whole(f, air.workArea) && f.y === 25, 'a 13-inch Mac: under the menu bar and above the Dock', f)
}

// ---------- Where it was left, on screens that changed since ----------
{
  const main = screenOf(0, 0, 1920, 1080, { height: 1040 })
  const laptop = screenOf(0, 0, 1366, 768, { height: 728 })
  const left = screenOf(-1280, -200, 1280, 1024, { height: 984 })
  const above = screenOf(200, -1080, 1920, 1080)

  const onLeft = { x: -1200, y: -150, width: 1000, height: 700 }
  ok(JSON.stringify(fit(onLeft, [main, left], { primary: main })) === JSON.stringify(onLeft), 'on a screen to the left (negative x and y) that\'s still there: as it was', fit(onLeft, [main, left], { primary: main }))
  const gone = fit({ x: -1800, y: 100, width: 1500, height: 900 }, [laptop], { primary: laptop })
  ok(whole(gone, laptop.workArea), 'that screen unplugged: on the laptop\'s, no bigger than it', gone)
  const onAbove = fit({ x: 400, y: -900, width: 1200, height: 800 }, [main, above], { primary: main })
  ok(whole(onAbove, above.workArea) && onAbove.y === -900, 'on a screen above the main one: as it was', onAbove)
  const aboveGone = fit({ x: 400, y: -900, width: 1200, height: 800 }, [main], { primary: main })
  ok(whole(aboveGone, main.workArea), 'that one unplugged: on the main screen', aboveGone)
  const across = fit({ x: -900, y: 100, width: 1200, height: 700 }, [main, left], { primary: main })
  ok(whole(across, left.workArea), 'across two screens, mostly on the left one: moved onto it', across)
  const docked = fit({ x: 200, y: 100, width: 1700, height: 950, maximized: false }, [laptop], { primary: laptop })
  ok(whole(docked, laptop.workArea) && docked.width === 1366 && docked.height === 728, 'left big on a 1920×1080 monitor, opened on the laptop alone: no bigger than its screen', docked)
  const scaled = fit({ x: 300, y: 200, width: 1200, height: 800 }, [screenOf(0, 0, 1280, 720, { height: 672 })], { primary: main })
  ok(whole(scaled, { x: 0, y: 0, width: 1280, height: 672 }), 'the same screen scaled to 150% since: moved and made smaller to stay on it', scaled)
  const bottom = fit({ x: 100, y: 700, width: 800, height: 600 }, [laptop], { primary: laptop })
  ok(whole(bottom, laptop.workArea) && bottom.width === 800 && bottom.height === 600, 'its bottom under the taskbar: moved up, its size kept', bottom)
  const topBar = screenOf(0, 0, 1920, 1080, { y: 40, height: 1040 })
  const t = fit({ x: 100, y: 0, width: 800, height: 600 }, [topBar], { primary: topBar })
  ok(t.y === 40, 'the taskbar at the top: its title bar moved out from under it', t)
  const leftBar = screenOf(0, 0, 1920, 1080, { x: 62, width: 1858 })
  const l = fit({ x: 0, y: 100, width: 800, height: 600 }, [leftBar], { primary: leftBar })
  ok(l.x === 62, 'the taskbar on the left: moved out from under it', l)
  const portrait = screenOf(1920, 0, 1080, 1920, { height: 1880 })
  const p = fit({ x: 1900, y: 300, width: 1500, height: 900 }, [main, portrait], { primary: main })
  ok(whole(p, portrait.workArea), 'a portrait screen narrower than the window: on it, no wider than it', p)
  const far = fit({ x: 9000, y: 4000, width: 800, height: 600 }, [main, left], { primary: main })
  ok(whole(far, main.workArea), 'off every screen: onto the nearest', far)
  const nearLeft = fit({ x: -5000, y: 0, width: 800, height: 600 }, [main, left], { primary: main })
  ok(whole(nearLeft, left.workArea), 'off every screen to the far left: onto the screen on the left, the nearest', nearLeft)
  const junk = [{ x: 'a', y: null, width: 'big', height: -3 }, { x: NaN, y: 10, width: Infinity, height: 600 }, null, {}]
  ok(junk.every((b) => whole(fit(b, [laptop], { primary: laptop }), laptop.workArea)), 'window.json that isn\'t numbers: on the main screen, whole', junk.map((b) => fit(b, [laptop], { primary: laptop })))
  ok(Object.values(fit({ x: 10.6, y: 20.2, width: 800.5, height: 600.4 }, [main], { primary: main })).every(Number.isInteger), 'whole points')
  const none = fit({ x: 50, y: 60, width: 800, height: 600 }, [], {})
  ok(none.x === 50 && none.y === 60 && none.width === 800, 'no screens known: as it was', none)
}

// ---------- The floating card's see-through margin ----------
{
  const laptop = screenOf(0, 0, 1366, 768, { height: 728 })
  const card = { x: -4, y: 0, width: 348, height: 174 } // against the left edge: 12 see-through, 8 in
  ok(fit(card, [laptop], { primary: laptop, slack: 12 }).x === -4, 'the card put against the edge: kept there (its margin may go past it)', fit(card, [laptop], { primary: laptop, slack: 12 }))
  ok(fit({ ...card, x: -200 }, [laptop], { primary: laptop, slack: 12 }).x === -12, 'but no further than its margin', fit({ ...card, x: -200 }, [laptop], { primary: laptop, slack: 12 }))
  ok(fit({ ...card, y: -30 }, [laptop], { primary: laptop, slack: 12 }).y === 0, 'and never above the top of the screen', fit({ ...card, y: -30 }, [laptop], { primary: laptop, slack: 12 }))
}

// ---------- A minimum size no bigger than the screen ----------
{
  const small = screenOf(0, 0, 533, 400, { height: 352 }) // 800×600 at 150%
  const m = minSize({ width: 420, height: 500 }, [small], small)
  ok(m.width === 420 && m.height === 352, 'the main window\'s 420 by 500 on 800×600 at 150%: no taller than its 352 points (its bottom went past the screen)', m)
  const big = screenOf(0, 0, 1920, 1080, { height: 1040 })
  ok(JSON.stringify(minSize({ width: 420, height: 500 }, [big], big)) === '{"width":420,"height":500}', 'on a big screen, as it is')
}

// ---------- Open windows, and the screens changing ----------
{
  const laptop = screenOf(0, 0, 1366, 768, { height: 728 })
  const big = screenOf(1366, 0, 1920, 1080, { height: 1040 })
  const screen = Object.assign(new EventEmitter(), { list: [laptop, big], getAllDisplays() { return this.list }, getPrimaryDisplay() { return laptop } })
  const win = (b, state = {}) => ({ b: { ...b }, set: 0, isDestroyed: () => false, isMinimized: () => !!state.min, isMaximized: () => !!state.max, isFullScreen: () => !!state.full, getBounds() { return { ...this.b } }, setBounds(n) { this.b = { ...n }; this.set++ } })
  const onBig = win({ x: 1500, y: 100, width: 1700, height: 900 })
  const maxed = win({ x: 1366, y: 0, width: 1920, height: 1040 }, { max: true })
  const fine = win({ x: 100, y: 100, width: 800, height: 600 })
  ok(!keep(fine, screen) && fine.set === 0, 'a window whole on its screen: left as it is')
  screen.list = [laptop] // the big monitor unplugged
  ok(keep(onBig, screen) && whole(onBig.b, laptop.workArea), 'its screen gone: onto the laptop\'s, no bigger than it', onBig.b)
  ok(!keep(maxed, screen) && maxed.set === 0, 'maximized (or minimized, or full screen): left to the system')
  ok(!keep({ isDestroyed: () => true }, screen) && !keep(null, screen), 'a closed window: nothing')
  ok(JSON.stringify(fitOn({}, { x: 5, y: 6, width: 7, height: 8 })) === '{"x":5,"y":6,"width":7,"height":8}', 'a screen module that can\'t say: as given')

  screen.list = [laptop, big]
  const a = win({ x: 1500, y: 100, width: 1700, height: 900 })
  const card = win({ x: -4, y: 0, width: 348, height: 174 })
  const moved = []
  const w = watch(screen, () => [a, { win: card, slack: 12 }], { wait: 10, moved: (x) => moved.push(x) })
  screen.list = [laptop]
  screen.emit('display-removed')
  screen.emit('display-metrics-changed') // (several at once: looked at once)
  await new Promise((r) => setTimeout(r, 60))
  ok(whole(a.b, laptop.workArea) && a.set === 1 && card.set === 0 && moved.length === 1, 'a screen taken away: each window looked at once, a moment after, and moved onto a screen that\'s there (the card in its margin left)', { a: a.b, card: card.b, moved: moved.length })
  w.stop()
  screen.list = [screenOf(0, 0, 1024, 768, { height: 728 })]
  screen.emit('display-metrics-changed')
  await new Promise((r) => setTimeout(r, 40))
  ok(a.set === 1, 'stopped: not looked at again')
}

// ---------- The app uses it ----------
{
  const read = (f) => fs.readFileSync(path.join(ROOT, 'desktop', f), 'utf8')
  const main = read('main.js')
  const pkg = JSON.parse(read('package.json'))
  const wired = {
    packed: pkg.build.files.includes('onscreen.js') && pkg.build.files.includes('splash.js'),
    mainWindow: /const saved = loadBounds\(\)\n\s+const b = onScreen\(saved, \{ width: 420, height: 500 \}\)\n\s+win = new BrowserWindow\(\{\n\s+width: b\.width, height: b\.height, x: b\.x, y: b\.y, minWidth: b\.minWidth, minHeight: b\.minHeight,/.test(main),
    popOut: /\.\.\.onScreen\(\{ \.\.\.\(file \? \{ width: 1180, height: 880 \} : \{ width: 980, height: 840 \}\),/.test(main),
    machine: /\.\.\.onScreen\(\{ width: was\?\.width/.test(main),
    // (Remote Screen's own windows left where it put them, but a screen in a window of its own: the
    // badge's place is what the server refuses an agent's click at.)
    watched: /onscreen\.watch\(screen, \(\) => BrowserWindow\.getAllWindows\(\)/.test(main) && /remote\?\.companions\?\.\(\)\.includes\(w\) && !\(remote\?\.windows\?\.\(\)\.includes\(w\) && !remote\?\.isView\?\.\(w\)\)/.test(main),
    // (Not while it quits: Quit and Stop Agents would start the server again.)
    reopened: /app\.on\('second-instance', \(\) => \{ if \(quitting\) return; if \(mainMade\) showMain\(\); else if \(app\.isReady\(\)\) showOpening\(\) \}\)/.test(main) && /createWindow\(\)\.catch\(openFailed\)\n\s+mainMade = true\n(\s*\/\/[^\n]*\n)+\s+clearTimeout\(openingTimer\)\n\s+if \(opening\) openingEnd = setTimeout\(closeOpening, 30_000\)/.test(main),
    // The shortcut and the Dock while it starts: the window saying so, never the main one before its check.
    guarded: /function toggleWindow\(\) \{\n[^\n]*\n\s+if \(!mainMade\) return showOpening\(\)/.test(main) && /app\.on\('activate', \(\) => \{ forward\(\); if \(!mainMade\) showOpening\(\);/.test(main),
    // A slow start (the check of its own copy, before any window of its own): a window saying it's
    // starting, after a moment, with nothing but those words, gone as the main window shows.
    starting: /globalShortcut\.register\(SHORTCUT, toggleWindow\)\n\s+openingTimer = setTimeout\(showOpening, 1500\)/.test(main) && /webPreferences: \{ partition: 'bridge-opening', sandbox: true, contextIsolation: true, javascript: false, spellcheck: false, v8CacheOptions: 'none' \}/.test(main) && /opening\.webContents\.on\('will-navigate', \(e\) => e\.preventDefault\(\)\)\n\s+opening\.webContents\.on\('will-frame-navigate', \(e\) => e\.preventDefault\(\)\)/.test(main) && /opening\.loadURL\(splash\(STARTING\)\)/.test(main) && /win\.once\('ready-to-show', \(\) => \{ if \(!quiet\) win\.show\(\); closeOpening\(\) \}\)/.test(main)
      // (Made and not shown: for Talk from the menu bar only, whose card is over the app you're in.)
      && /async function createWindow\(\{ quiet = false \} = \{\}\)/.test(main) && main.match(/(createWindow|mainReady)\(\{ quiet: true/g)?.length === 1 && /talk: \(\) => cardOver\(\)\.start\(\{ page: \(\) => mainReady\(\{ quiet: true \}\) \}\),/.test(main),
    // ...and never left behind: gone as the main window closes, if it couldn't be made (which is said,
    // in a box and the log), or half a minute after it was; where to put a window not worked out, in
    // the middle of the main screen.
    ends: /win\.on\('closed', \(\) => \{ if \(win === self\) \{ win = null; mainPage = null \} closeOpening\(\) \}\)/.test(main) && /function openFailed\(e\) \{\n\s+if \(win && !win\.isDestroyed\(\)\) \{[^\n]*return \}\n\s+closeOpening\(\)\n\s+desktopLog\([^\n]*\n\s+dialog\.showErrorBox\(/.test(main) && /function closeOpening\(\) \{\n\s+clearTimeout\(openingTimer\)\n\s+clearTimeout\(openingEnd\)/.test(main) && /function onScreen\(bounds, min = null\) \{\n\s+try \{[^]*?\} catch \(e\) \{/.test(main),
    shown: /const showMain = \(\) => \{[^\n]*onscreen\.keep\(win, screen\); win\.show\(\)/.test(main),
    ask: /onscreen\.fitOn\(screen, \{ x: Math\.round\(b\.x \+ \(b\.width - nw\) \/ 2\), y: b\.y, width: nw, height: nh \}\)/.test(read('askapp.js')),
    dictation: /onscreen\.fitOn\(screen, \{ x: Math\.round\(b\.x \+ \(b\.width - nw\) \/ 2\), y: b\.y, width: nw, height: nh \}\)/.test(read('dictation.js')),
    remoteView: /const at = onscreen\.fitOn\(screen, kept \|\| fitWindow\(/.test(read('remote.js')),
  }
  ok(Object.values(wired).every(Boolean), 'the main window, an agent popped out, another computer\'s window, Ask\'s and dictation\'s windows and a screen in a window of its own each open whole on a screen; every window is looked at again as the screens change (but Remote Screen\'s own); opening Bridge AI again with its window closed shows it (not while it quits); and a slow start shows a window saying it\'s starting, never left behind', wired)
}

// ---------- The pages the app shows itself (desktop/splash.js) ----------
// Starting, a server that stopped, another program on its port, its own copy changed: some before its
// own copy is checked, or after the check failed. Nothing on them comes from that copy: the logo is
// built into the app as a picture (an SVG as an <img> runs no script and loads nothing), and their
// policy lets them load nothing else and run only Restart's one line.
{
  const splash = require(path.join(ROOT, 'desktop', 'splash.js'))
  const html = (u) => decodeURIComponent(u.slice(u.indexOf(',') + 1))
  const page = html(splash.page(`Bridge AI's server stopped and didn't come back.<br>${splash.restartButton()}`, { dark: true }))
  const mark = fs.readFileSync(path.join(ROOT, 'public', 'mark.svg')).toString('base64')
  ok(splash.LOGO === mark, 'the logo built into the app is public/mark.svg (made again with the line in desktop/splash.js when it changes)')
  ok(!/<svg|<script|<iframe|<object|<embed|<link|@import/i.test(page) && page.includes(`<img src="data:image/svg+xml;base64,${mark}" width="64" height="64"`), 'the logo is a picture, a data: URL, never the SVG\'s own markup', page.slice(0, 300))
  const csp = /^<html><head><meta http-equiv="Content-Security-Policy" content="([^"]+)"><\/head><body/.exec(page)?.[1]
  ok(csp === splash.CSP && /(^|; )default-src 'none'(;|$)/.test(csp) && /(^|; )img-src data:(;|$)/.test(csp) && /form-action 'none'/.test(csp) && /base-uri 'none'/.test(csp) && !/'unsafe-inline'[^;]*;?\s*$/.test(csp.split('; ').find((d) => d.startsWith('script-src')) || ''), 'its policy is the first thing on the page: nothing loaded but data: pictures, no form sent, no <base>, no inline script', csp)
  const handler = /<button onclick="([^"]+)"/.exec(page)?.[1]
  const hash = (await import('node:crypto')).createHash('sha256').update(handler || '', 'utf8').digest('base64')
  ok(handler === splash.RESTART_JS && handler === `document.title='${splash.RESTART}'` && csp.includes(`script-src 'unsafe-hashes' 'sha256-${hash}'`), 'Restart\'s one line, by its hash, the only script the page may run', { handler, csp })
  const main = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
  ok(!/mark\.svg/.test(main) && /function splash\(text\) \{ return splashPages\.page\(text, \{ dark: nativeTheme\.shouldUseDarkColors \}\) \}/.test(main) && /const RESTART_BUTTON = \(\) => splashPages\.restartButton\(\)/.test(main) && /const RESTART = splashPages\.RESTART/.test(main), 'the app\'s pages come from splash.js alone: main.js reads no logo from its copy')
}

process.exit(done().fail ? 1 : 0)
