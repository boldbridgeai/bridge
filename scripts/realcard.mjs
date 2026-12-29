#!/usr/bin/env node
// The menu bar's one card on a real Mac (desktop/card.js, menubar.js, main.js; src/card/): the app itself
// from this checkout, with its real icon and windows, clicked with the mouse. For Fresh install's "Menu
// bar card" job (.github/workflows/fresh-install.yml), weekly and by hand. It takes the pointer, the
// keyboard and the front of the screen, and takes pictures of it, so it runs only on GitHub's own Macs,
// which are thrown away after: never on a computer someone uses, the owner's own runners among them.
//   MACDESK=<macdesk, built from scripts/macdesk.swift> OUT=<folder> node scripts/realcard.mjs
// Checked, with another app in front and Bridge AI's main window behind it:
//   - the card's window is ready by itself once the app has settled, and what that costs in memory;
//   - making it leaves Bridge AI its Dock icon and its menus;
//   - a click opens the card under the icon, with the keyboard, the other app still in front and the main
//     window where it was; Esc, a click elsewhere and another click on the icon close it;
//   - how long that takes from the mouse button to the card painted: made ready; with nothing ready and a
//     hand's 250 ms over the icon first; and with nothing ready and none;
//   - a right-click opens the plain menu;
//   - Screenshot: what's in the way said in the card; then a picture with no card in it.
// What's stood in for: test/stand-ins/realcard-app.cjs. Numbers go in OUT/numbers.json and the run's
// summary; pictures of the screen in OUT.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

if (process.platform !== 'darwin' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') {
  console.error("This takes over the Mac's pointer, keyboard and screen: it runs only on GitHub's own Macs (Actions › Fresh install › Only these machines: Menu bar card).")
  process.exit(2)
}
const { checks, startKit, electronBin, until, sleep, TEST } = await import('../test/lib/harness.mjs')
const { STATES } = await import('../test/lib/smartcard.mjs')
const { _electron } = await import('playwright-core')

const OUT = path.resolve(process.env.OUT || 'out')
const MACDESK = process.env.MACDESK
fs.mkdirSync(OUT, { recursive: true })
const { ok, skip, done } = checks('realcard')
const check = (c, what, got) => { if (c) console.log(`ok   ${what}`); else console.log(`::error::${what}`); return ok(c, what, got) }
const numbers = {}
const mac = (...a) => execFileSync(MACDESK, a.map(String), { encoding: 'utf8', timeout: 20_000 })
const desk = () => JSON.parse(mac('desk'))
const picture = (name) => { const f = path.join(OUT, `${name}.png`); try { execFileSync('screencapture', ['-x', f], { timeout: 20_000 }) } catch (e) { console.log(`No picture ${name}: ${e.message}`) } return f }
const part = async (name, fn) => {
  console.log(`\n${name}`)
  let t
  const long = new Promise((_, no) => { t = setTimeout(() => no(new Error('no end to it in 3 minutes')), 180_000) })
  try { return await Promise.race([fn(), long]) } catch (e) { check(false, `${name}: ${e.message.split('\n')[0]}`, e.stack); return null } finally { clearTimeout(t) }
}
// (Whatever hangs, the job says so and ends.)
setTimeout(() => { console.log('::error::The card in a real window: not done in 12 minutes'); save(); process.exit(1) }, 12 * 60_000).unref()

let el = null, kit = null, other = null
const E = (fn, arg) => Promise.race([el.evaluate(fn, arg), sleep(15_000).then(() => { throw new Error('the app gave no answer in 15 s') })])
const mid = (l) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)]
const said = (l) => (l.length ? `${mid(l)} ms (${Math.min(...l)} to ${Math.max(...l)}, ${l.length} times)` : 'none')
function save() {
  fs.writeFileSync(path.join(OUT, 'numbers.json'), JSON.stringify(numbers, null, 2))
  const rows = Object.entries(numbers).map(([k, v]) => `| ${k} | ${typeof v === 'string' ? v : JSON.stringify(v)} |`)
  if (process.env.GITHUB_STEP_SUMMARY && rows.length) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## The menu bar's card in a real window\n\n| | |\n| --- | --- |\n${rows.join('\n')}\n`)
}

// The card's window as the app has it, and the app's main one.
const cardNow = () => E(({ BrowserWindow }) => {
  const w = BrowserWindow.getAllWindows().find((x) => /[?&]card=1/.test(x.webContents.getURL()))
  return w ? { up: w.isVisible() && w.getOpacity() === 1, focused: w.isFocused(), bounds: w.getBounds(), pid: w.webContents.getOSProcessId(), createdAt: w.createdAt } : null
})
const mainNow = () => E(({ BrowserWindow }) => {
  const w = BrowserWindow.getAllWindows().find((x) => /^http:\/\/127\.0\.0\.1:\d+\//.test(x.webContents.getURL()) && !/[?&](card|float|dictate|anywhere|shot|remote|window)=/.test(x.webContents.getURL()))
  return w ? { up: w.isVisible(), focused: w.isFocused(), bounds: w.getBounds() } : null
})
const inCard = (js) => E(({ BrowserWindow }, js) => BrowserWindow.getAllWindows().find((x) => /[?&]card=1/.test(x.webContents.getURL())).webContents.executeJavaScript(js), js)
const seen = () => E(() => { const { tray, ...s } = globalThis.seen; return { ...s, icon: tray && !tray.isDestroyed() ? tray.getBounds() : null, title: tray && !tray.isDestroyed() ? tray.getTitle() : null } })
const letGo = () => E(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) if (/[?&]card=1/.test(w.webContents.getURL())) w.destroy() })
const same = (a, b, by = 1) => !!a && !!b && ['x', 'y', 'width', 'height'].every((k) => Math.abs(a[k] - b[k]) <= by)

let icon = null // the icon's middle
let away = null // somewhere in the other app's window, clear of the card
const park = async () => { mac('move', away.x, away.y); await sleep(350) }
let mouse = true // the Mac's own clicks reach the icon; else the app is told of one, as its icon would (said once)
// A click on the icon (after: ms over it first), and when the card was painted, from the button going down
// and from the app hearing of it.
async function click(after = 0) {
  const before = (await seen()).painted
  let down, up
  if (mouse) {
    const t = JSON.parse(mac('click', icon.x, icon.y, '--after', after))
    down = t.down; up = t.up
    if (!(await until(async () => (await seen()).clicked >= t.down - 2, 2500, 50))) {
      mouse = false
      check(false, "a click with the mouse reaches Bridge AI's icon", { icon, t, seen: await seen(), front: desk().front })
    }
  }
  if (!mouse) { down = up = await E(() => { const { tray } = globalThis.seen; const at = Date.now(); tray.emit('click', {}, tray.getBounds()); return at }) }
  const painted = await until(async () => { const s = await seen(); return s.painted > before && s.painted >= down - 2 && s.painted }, 6000, 25)
  const s = await seen()
  return painted ? { down: Math.round(painted - down), up: Math.round(painted - up), heard: Math.round(painted - s.clicked), over: s.entered ? Math.round(down - s.entered) : null } : null
}
// Which is in front of which: the other app's window and Bridge AI's main one (0 is the front).
let where = null
const order = (d) => ({ other: d.windows.findIndex((w) => w.pid === other.pid && w.layer === 0), main: d.windows.findIndex((w) => w.layer === 0 && same(w.frame, where, 2)) })
const isShut = () => until(async () => { const c = await cardNow(); return !c || !c.up || null }, 3000, 40)
const shut = async () => { if ((await cardNow())?.up) { mac('key', 'esc'); if (!(await isShut())) { mac('click', away.x, away.y); await isShut() } } await park() }

// What each of the app's processes holds, as Activity Monitor counts it (top's MEM).
async function memory() {
  const procs = await E(({ app }) => app.getAppMetrics().map((p) => ({ pid: p.pid, type: p.type })))
  const size = (s) => { const m = /^([\d.]+)([BKMG])/.exec(s || ''); return m ? Number(m[1]) * { B: 1 / 1048576, K: 1 / 1024, M: 1, G: 1024 }[m[2]] : null }
  const all = procs.map((p) => {
    let mb = null
    try { mb = size(execFileSync('top', ['-l', '1', '-pid', String(p.pid), '-stats', 'mem'], { encoding: 'utf8', timeout: 15_000 }).trim().split('\n').pop().trim()) } catch { /* gone */ }
    return { ...p, mb }
  })
  return { all, total: Math.round(all.reduce((n, p) => n + (p.mb || 0), 0)) }
}

try {
  await part('Bridge AI opens, with its icon in the menu bar', async () => {
    const S = STATES.needs
    const answers = { '/calls': { ...S.calls, float: 'off' }, '/needs-you': S.needs, '/agent-map': S.map, '/tools/jobs': S.jobs, '/quota': S.quota, '/passit': S.passit }
    fs.writeFileSync(path.join(OUT, 'answers.json'), JSON.stringify(answers))
    kit = await startKit('realcard', { env: { BRIDGE_WINDOW_TOFU: '1' } })
    await kit.api('/setup', { name: 'Tester' })
    const env = { ...process.env, BRIDGE_HOME: kit.data, BRIDGE_PORT: new URL(kit.url).port, REALCARD_ANSWERS: path.join(OUT, 'answers.json') }
    delete env.ELECTRON_RUN_AS_NODE
    el = await _electron.launch({ executablePath: electronBin(), args: ['--use-mock-keychain', path.join(TEST, 'stand-ins', 'realcard-app.cjs')], env, timeout: 90_000 })
    el.process().stderr?.on('data', (d) => fs.appendFileSync(path.join(OUT, 'app.log'), d))
    el.process().stdout?.on('data', (d) => fs.appendFileSync(path.join(OUT, 'app.log'), d))
    const s = await until(async () => { const s = await seen(); return s.icon?.width > 0 && s }, 60_000, 300)
    const m = await until(async () => { const m = await mainNow(); return m?.up && m }, 30_000, 300)
    const d = desk()
    console.log(JSON.stringify({ trusted: d.trusted, screens: d.screens, front: d.front, icon: s?.icon, title: s?.title, main: m }))
    check(!!s && !!m, 'its icon is up there and its main window is open', { s, m })
    const title = await until(async () => { const x = (await seen()).title?.trim(); return x === '3' && x }, 20_000, 200)
    check(!!title, 'the icon says how many need you', (await seen()).title)
    const work = d.screens[0].work
    away = { x: work.x + 60, y: work.y + work.height - 90 }
    // The icon as the window server has it, which is what a click goes by.
    const pid = await E(() => process.pid)
    const real = d.windows.find((w) => w.layer === 25 && same(w.frame, s.icon, 4)) || d.windows.find((w) => w.layer === 25 && w.pid === pid)
    const at = real?.frame || s.icon
    console.log(`Icon: the app says ${JSON.stringify(s.icon)}, the window server ${JSON.stringify(real?.frame || null)}`)
    icon = { x: Math.round(at.x + at.width / 2), y: Math.round(at.y + at.height / 2) }
    other = spawn(MACDESK, ['window', work.x, work.y + 34, work.width, work.height - 60].map(String), { stdio: 'ignore' })
    await sleep(1500)
    mac('click', away.x, away.y)
    const front = await until(() => desk().front.pid === other.pid, 8000, 300)
    check(front, 'another app is in front, over the main window', desk().front)
    picture('1-before')
  })
  if (!icon) throw new Error('no icon, so nothing more to look at')

  await part('Ready by itself, once the app has settled', async () => {
    const c = await until(cardNow, 75_000, 500)
    const s = await seen()
    check(!!c && !c.up && !s.entered, "the card's window is made with no pointer near the icon, and stays hidden", { c, entered: s.entered })
    const dock = await E(({ app }) => app.dock.isVisible())
    check(dock, 'Bridge AI is still an app with a Dock icon and its menus once that window is made', { dock })
    if (c) numbers['Ready after the app starts'] = `${((c.createdAt - s.startedAt) / 1000).toFixed(1)} s`
    if (!c) return
    await sleep(6000)
    const withIt = await memory(), its = withIt.all.find((p) => p.pid === c.pid)
    await letGo()
    await sleep(4000)
    const without = await memory()
    console.log(JSON.stringify({ withIt, without }))
    numbers['Memory: the window kept ready'] = `${Math.round(its?.mb || 0)} MB (its process); the app ${withIt.total} MB with it, ${without.total} MB without`
  })

  await part('How long a click takes', async () => {
    const run = async (n, after, first) => { const l = []; for (let i = 0; i < n; i++) { await park(); await first?.(); await sleep(250); const t = await click(after); if (t) l.push(t); await shut() } return l }
    await click(); await shut()
    const ready = await run(12, 0)
    const hand = await run(6, 250, letGo)
    const cold = await run(6, 0, letGo)
    console.log(JSON.stringify({ ready, hand, cold }))
    const how = (l) => `${said(l.map((t) => t.down))}; from the button let go ${said(l.map((t) => t.up))}`
    numbers['Click to painted, made ready'] = how(ready)
    numbers['Nothing ready, 250 ms over the icon first'] = how(hand)
    numbers['Nothing ready, clicked at once'] = how(cold)
    check(ready.length === 12 && hand.length === 6 && cold.length === 6, 'every click opened it', { ready: ready.length, hand: hand.length, cold: cold.length })
    check(ready.length && mid(ready.map((t) => t.heard)) < 150, 'made ready, painted in under 150 ms of the app hearing the click', ready.map((t) => t.heard))
  })

  await part('Open: where it is, and what stays put', async () => {
    await park()
    const was = await mainNow()
    where = was?.bounds
    const o0 = order(desk())
    await click()
    await sleep(400)
    picture('2-open')
    const d = desk(), c = await cardNow(), s = await seen(), work = d.screens[0].work
    const on = d.windows.find((w) => same(w.frame, c?.bounds, 2) && w.layer > 0)
    const mustX = Math.round(Math.max(work.x + 8 - 18, Math.min(icon.x - (on?.frame.width || 0) / 2, work.x + work.width - 8 + 18 - (on?.frame.width || 0))))
    check(!!on && Math.abs(on.frame.x - mustX) <= 2 && Math.abs(on.frame.y - work.y) <= 2 && icon.x > on.frame.x + 18 && icon.x < on.frame.x + on.frame.width - 18, 'it opens under the icon', { icon, frame: on?.frame, mustX, work, bounds: c?.bounds, said: s.icon })
    check(!!on && on.frame.y + on.frame.height <= work.y + work.height + 28, 'and is whole on the screen', { frame: on?.frame, work })
    check(d.front.pid === other.pid, 'the other app is still the one in front', d.front)
    const now = await mainNow(), o1 = order(d)
    check(same(was?.bounds, now?.bounds, 0) && now.up === was.up && !now.focused && o1.other >= 0 && o1.other < o1.main && o0.other < o0.main, 'the main window is where it was, still behind', { was, now, before: o0, after: o1 })
    check(c?.focused === true, 'the card has the keyboard', c)
    mac('key', 'down')
    check(await until(() => inCard("document.activeElement?.tagName === 'BUTTON'"), 3000, 100), 'an arrow key goes to it', await inCard('document.activeElement?.outerHTML.slice(0, 200)').catch(() => null))
    mac('key', 'esc')
    check(await isShut(), 'Esc closes it', await cardNow())
    check(desk().front.pid === other.pid, 'and the other app is in front as before', desk().front)
    await sleep(400)
    const o2 = order(desk()), after = await mainNow()
    check(o2.other >= 0 && o2.other < o2.main && !after?.focused, "with Bridge AI's main window still behind it", { order: o2, main: after })
    picture('3-closed-with-esc')
    await park()
    await click()
    mac('click', away.x, away.y)
    check(await isShut(), 'a click in the other app closes it', await cardNow())
    await park()
    await click()
    await sleep(300)
    mac('click', icon.x, icon.y)
    await sleep(700)
    check(!(await cardNow())?.up, 'a second click on the icon closes it, and it stays closed', await cardNow())
    await park()
  })

  await part('A right-click', async () => {
    const pid = await E(() => process.pid), n = (await seen()).menus.length
    const menus = () => desk().windows.filter((w) => w.pid === pid && w.layer === 101)
    const none = menus().length
    // (While a menu is open the app may answer nothing else: looked at from outside.)
    mac('click', icon.x, icon.y, '--right')
    const open = await until(() => menus().length > none && menus(), 4000, 200)
    picture('4-menu')
    mac('key', 'esc')
    const gone = await until(() => menus().length === none, 4000, 200)
    const s = await seen(), labels = s.menus.at(-1)?.labels || []
    check(!!open && s.menus.length === n + 1 && ['Ask Chief of Staff…', 'Start recording', 'Open Bridge AI', 'Quit Bridge AI'].every((l) => labels.includes(l)), 'it opens the plain menu', { open, labels })
    check(!!gone && !(await cardNow())?.up, 'which Esc closes, with no card behind it', { gone, card: await cardNow() })
    await park()
  })

  await part('Screenshot leaves the card out', async () => {
    await click()
    await sleep(300)
    const at = (await cardNow()).bounds
    const press = async () => {
      const r = await inCard("(() => { const b = [...document.querySelectorAll('.gcard button')].find((x) => x.textContent.trim() === 'Screenshot'); const r = b?.getBoundingClientRect(); return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()")
      if (!r) throw new Error('no Screenshot in the card')
      const c = (await cardNow()).bounds
      mac('click', Math.round(c.x + r.x), Math.round(c.y + r.y))
    }
    // This copy has no screen tools, which is said in the card.
    await press()
    const words = await until(() => inCard("/screen tools|Screen Recording/.test(document.querySelector('.gcard')?.innerText || '') && document.querySelector('.gcard').innerText"), 5000, 100)
    check(!!words && (await cardNow())?.up, "what's in the way is said in the card, which stays", (words || await inCard("document.querySelector('.gcard')?.innerText").catch(() => '')).slice(-300))
    picture('5-screenshot-in-the-way')
    const area = ['-x', '-R', [at.x, at.y, at.width, at.height].join(',')]
    const f = (n) => path.join(OUT, n)
    execFileSync('screencapture', [...area, f('area-with-the-card.png')], { timeout: 20_000 })
    await shut()
    await sleep(500)
    execFileSync('screencapture', [...area, f('area-without.png')], { timeout: 20_000 })
    const o3 = order(desk())
    check(o3.other >= 0 && o3.other < o3.main, 'closed, what was in front still is', o3)
    await E((_e, s) => { globalThis.shooting = s }, { ...at, to: f('area-screenshot.png') })
    await click()
    await sleep(300)
    await press()
    const shot = await until(async () => (await seen()).shots.at(-1), 10_000, 100)
    // How much of each differs from the same place with no card.
    const unlike = (a) => E(({ nativeImage }, [a, b]) => {
      const x = nativeImage.createFromPath(a), y = nativeImage.createFromPath(b), p = x.toBitmap(), q = y.toBitmap()
      if (!p.length || p.length !== q.length) return { error: 'not the same size', a: x.getSize(), b: y.getSize() }
      let n = 0
      for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) > 12 || Math.abs(p[i + 1] - q[i + 1]) > 12 || Math.abs(p[i + 2] - q[i + 2]) > 12) n++
      return Math.round((n / (p.length / 4)) * 10000) / 100
    }, [a, f('area-without.png')])
    const withCard = await unlike(f('area-with-the-card.png')), taken = shot ? await unlike(f('area-screenshot.png')) : null
    numbers['Screenshot, against the same place with no card'] = `${JSON.stringify(taken)}% of it differs (${JSON.stringify(withCard)}% with the card up)`
    check(withCard > 20 && taken !== null && taken < 0.5, 'the picture has no card in it', { withCard, taken, shot })
    check(shot && shot.args.includes('-i'), "taken with macOS's own picker, as the app asks for it", shot)
    const opened = await until(async () => { const m = await mainNow(); return m?.focused && m }, 8000, 200)
    await sleep(1500)
    picture('6-after-the-screenshot')
    check(!!opened, "then Bridge AI's window comes forward, with the picture in Screenshot Studio", await mainNow())
  })

  await part('After all that', async () => {
    const c = await cardNow()
    if (!c) return skip('its memory after use', 'its window has gone')
    await sleep(3000)
    const m = await memory()
    numbers['Memory: its window, used and closed'] = `${Math.round(m.all.find((p) => p.pid === c.pid)?.mb || 0)} MB (its process); the app ${m.total} MB`
  })
  // Dictation's window and Ask From Any App's (no keyboard but while you type in them) and the meeting card, made as
  // the app makes them (desktop/overapps.js, floatfit.js), over another app in full screen.
  await part('Over an app in full screen', async () => {
    const screen0 = desk().screens[0].frame
    const full = spawn(MACDESK, ['window', 80, 80, 600, 400, '--full'].map(String), { stdio: 'ignore' })
    try {
      const whole = (d) => d.windows.find((w) => w.pid === full.pid && w.layer === 0 && w.frame.width >= screen0.width && w.frame.height >= screen0.height - 60)
      const there = await until(() => { const d = desk(); return d.front.pid === full.pid && whole(d) }, 15_000, 400)
      if (!there) return check(false, 'another app goes full screen', { desk: desk(), screen0 })
      await sleep(1500)
      const AT = { plain: 120, dictation: 260, card: 400 }
      const made = await E(async ({ app, BrowserWindow }, AT) => {
        const { PANEL, overApps, floatWindow } = globalThis.own
        const o = { frame: false, show: false, width: 260, height: 90, x: 40, alwaysOnTop: true, skipTaskbar: true }
        const w = (globalThis.over = {
          plain: new BrowserWindow({ ...o, y: AT.plain, focusable: false, backgroundColor: '#888888' }),
          dictation: new BrowserWindow({ ...o, y: AT.dictation, focusable: false, backgroundColor: '#2266dd', ...PANEL }),
          card: new BrowserWindow({ ...floatWindow({ x: 40, y: AT.card, width: 260, height: 90, title: 'card' }), transparent: false, backgroundColor: '#22aa55', webPreferences: {} }),
        })
        for (const k of ['dictation', 'card']) { w[k].setAlwaysOnTop(true, 'floating'); overApps(w[k]) }
        for (const x of Object.values(w)) x.showInactive()
        await new Promise((r) => setTimeout(r, 1500))
        return { dock: app.dock.isVisible() }
      }, AT)
      const look = () => { const d = desk(); const on = (y) => d.windows.some((w) => w.pid !== full.pid && same(w.frame, { x: 40, y, width: 260, height: 90 }, 2)); return { front: d.front.pid === full.pid ? 'the other app' : d.front, whole: !!whole(d), plain: on(AT.plain), dictation: on(AT.dictation), card: on(AT.card) } }
      const over = { ...look(), ...made }
      picture('8-over-full-screen')
      console.log(JSON.stringify(over))
      check(over.dictation && over.card && over.whole && over.front === 'the other app', "dictation's window and the meeting card are over an app in full screen, which stays in front", over)
      check(over.dock, 'and Bridge AI keeps its Dock icon and its menus', over)
      // The keyboard for the words in dictation's window: as a panel takes it, then as the app asks for it.
      const keys = async (steal) => {
        const got = await E(async ({ app }, steal) => {
          const w = globalThis.over.dictation
          w.setFocusable(true)
          if (steal) app.focus({ steal: true })
          w.focus()
          await new Promise((r) => setTimeout(r, 1500))
          return { focused: w.isFocused(), dock: app.dock.isVisible() }
        }, steal)
        const now = { ...got, ...look() }
        picture(`9-keys-${steal ? 'asked' : 'panel'}`)
        await E(() => { globalThis.over.dictation.setFocusable(false) })
        mac('click', Math.round(screen0.width / 2), Math.round(screen0.height / 2))
        await sleep(1500)
        return { ...now, after: look() }
      }
      const panel = await keys(false)
      console.log(JSON.stringify({ panel }))
      const asked = await keys(true)
      console.log(JSON.stringify({ asked }))
      numbers['The keyboard over an app in full screen, as a panel'] = panel
      numbers['and asking for the front'] = asked
      check(panel.focused && panel.whole && panel.dictation && panel.dock, "dictation's window has the keyboard there, with the app in full screen still behind it", panel)
    } finally {
      await E(() => { for (const w of Object.values(globalThis.over || {})) if (!w.isDestroyed()) w.destroy() }).catch(() => {})
      full.kill()
    }
  })
} catch (e) { check(false, e.message, e.stack) }

console.log('\nNumbers')
for (const [k, v] of Object.entries(numbers)) console.log(`${k}: ${v}`)
save()
if (el) { const p = el.process(); await Promise.race([el.close().catch(() => {}), sleep(10_000)]); if (p.exitCode == null) p.kill('SIGKILL') }
other?.kill()
if (kit) await kit.stop()
process.exit(done().fail ? 1 : 0)
