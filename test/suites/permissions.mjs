// Permissions, one way everywhere (src/permissions.js, src/components/PermissionFix.jsx,
// desktop/permissions.js, server/fixes.js), with macOS's answers simulated and nothing real asked:
//   The desktop app's side, with a stand-in for Electron's systemPreferences: macOS's own question
//   first (the mic's askForMediaAccess, Accessibility's prompt), System Settings and the tile only
//   once it has said no; Reset and ask again forgets this app's answer (tccutil, its bundle id) and
//   asks again; from source there's nothing of Bridge AI's to reset; Windows opens its own Settings;
//   Linux has nothing to allow.
//   Which permissions each kind of computer lists (macOS, Windows, Linux and Docker).
//   The server: what the desktop app says it's allowed, seen from elsewhere; another device asking
//   this one (the app's own feed hears it); Reset with a stand-in tccutil; Automation asked of
//   Finder first; and the Permissions list answering at once with Desktop, Documents and Downloads
//   acting like macOS's protected folders (scripts/tcc-sim.mjs), so opening it asks nothing.
//   Settings › You › Permissions, with stand-ins for the desktop app (window.bridgeApp) and for
//   the server's answers: macOS's question first, noticed with no click, handing the screen and
//   keyboard over to Bridge AI Screen on a Mac (its card, Allow asking for Bridge AI Screen, one a
//   profile keeps said, gone once done), stuck then Reset and ask again, Restart to apply and back to where you were, Windows, a browser, Linux; another device's
//   page shown in this window (Ask that device, never this window's app); and a desktop app older
//   than the page (Update Bridge AI, one click, and the top bar's Update for the app).
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { startKit, checks, until, sleep, browser, page, shot, noServiceWorker, ROOT, OUT, IS_MAC, IS_WIN, advanced } from '../lib/harness.mjs'

const { ok, skip, done } = checks('permissions')
// A stood-in answer for a request the page made, which may come after the page has closed (a slow
// machine): then there's no one to answer, and that's fine.
const safe = (fn) => async (r) => { try { await fn(r) } catch { /* the page went meanwhile */ } }
const require = createRequire(import.meta.url)

// ---------- The desktop app's side (desktop/permissions.js), macOS simulated ----------
try {
  const { create } = require(path.join(ROOT, 'desktop', 'permissions.js'))
  // macOS's answers: the mic's (granted, denied, not-determined), whether Accessibility is on for
  // Bridge AI Screen (the helper app that holds it on a Mac: desktop/screenhelper.js, stood in for),
  // and what the person says when macOS asks. Everything asked of either is logged; Bridge AI's own
  // Accessibility is never looked at or asked for.
  const mac = ({ mic = 'not-determined', screen = false, ax = false, says = 'granted', screenSays = null, platform = 'darwin', id = 'dev.bridge-ai.app', paste = true } = {}) => {
    const log = []
    const st = { mic, screen, ax }
    const sys = {
      getMediaAccessStatus: () => st.mic,
      askForMediaAccess: async () => { log.push('ask-mic'); if (st.mic === 'not-determined') st.mic = says; return st.mic === 'granted' },
      isTrustedAccessibilityClient: () => { log.push('own-ax'); return true },
    }
    const helper = {
      watch: (ms) => log.push(`watch-${ms}`),
      status: async () => ({ screen: st.screen, accessibility: st.ax, listen: false }),
      ask: async (what) => {
        log.push(`ask-${what === 'accessibility' ? 'ax' : what}`)
        if (what === 'screen') { if (screenSays != null) st.screen = screenSays; return st.screen }
        return what === 'accessibility' ? st.ax : false
      },
    }
    const p = create({
      platform, systemPreferences: sys, bundleId: () => id, helperId: () => (id ? `${id}.screen` : null), helper, paste: () => paste, settleMs: 0,
      openExternal: async (u) => { log.push(`open ${u}`) },
      showTile: async (k) => { log.push(`tile ${k}`); return true },
      tccutil: async (args) => { log.push(`tccutil ${args.join(' ')}`); if (args[1] === 'Microphone') st.mic = 'not-determined'; if (args[1] === 'Accessibility') st.ax = false; if (args[1] === 'ScreenCapture') st.screen = false },
    })
    return { p, log, st }
  }
  {
    const { p, log } = mac()
    const r = await p.ask('microphone')
    ok(r === 'ok' && log.join('|') === 'ask-mic', 'the mic not asked yet: macOS\'s own question, and nothing opened', log)
  }
  {
    const { p, log } = mac({ says: 'denied' })
    const r = await p.ask('microphone')
    ok(r === 'denied' && !log.some((l) => l.startsWith('open')), 'turned down just now: that\'s the answer, System Settings isn\'t pushed at you', log)
    await p.ask('microphone')
    ok(log.filter((l) => l === 'ask-mic').length === 1 && log.includes('open x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone') && log.includes('tile microphone'), 'asked again after a no: macOS has no question left, so its page of System Settings and the tile', log)
  }
  {
    const { p, log, st } = mac({ ax: false })
    ok(await p.status('accessibility') === 'ask', 'Accessibility, never asked: "not asked yet"')
    const first = await p.ask('accessibility')
    const second = await p.ask('accessibility')
    ok(first === 'asked' && log[0] === 'ask-ax' && log[1] === 'tile accessibility' && second === 'opened' && log.includes('open x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'), 'Accessibility: macOS\'s prompt the first time (for Bridge AI Screen, with the tile), its page after', log)
    st.ax = true
    ok(await p.status('accessibility') === 'ok' && await p.ask('accessibility') === 'ok' && !log.includes('own-ax'), 'turned on: noticed without asking, and asking says it\'s on; Bridge AI\'s own Accessibility never looked at', log)
  }
  {
    const { p, log, st } = mac({ screen: false })
    ok(p.kinds().includes('screen') && await p.status('screen') === 'ask', 'Screen Recording listed when Bridge AI Screen is present, starting as "not asked yet"')
    const r = await p.ask('screen')
    ok(r === 'opened' && log.indexOf('ask-screen') >= 0 && log.indexOf('ask-screen') < log.indexOf('open x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture') && log.includes('tile screen'), 'Screen Recording: asks macOS as Bridge AI Screen first so it appears in System Settings, then opens its page and tile', log)
    st.screen = true
    ok(await p.status('screen') === 'ok', 'Screen Recording turned on: noticed without asking')
    log.length = 0
    await p.reset('screen')
    ok(log[0] === 'tccutil reset ScreenCapture dev.bridge-ai.app.screen' && log.includes('ask-screen'), 'Reset (Screen Recording): forgets Bridge AI Screen\'s ScreenCapture entry and asks again', log)
    const granted = mac({ screen: false, screenSays: true })
    ok(await granted.p.ask('screen') === 'ok' && !granted.log.some((l) => l.startsWith('open ')), 'Screen Recording allowed directly in macOS prompt: nothing else opened', granted.log)
  }
  {
    const { p, log } = mac({ mic: 'granted' })
    const r = await p.reset('microphone')
    ok(log[0] === 'tccutil reset Microphone dev.bridge-ai.app' && log[1] === 'ask-mic' && r === 'ok', 'Reset and ask again (the mic): this app\'s answer forgotten by its bundle id, then macOS asks again', log)
    const ax = mac({ ax: true })
    await ax.p.ask('accessibility')
    const r2 = await ax.p.reset('accessibility')
    ok(ax.log.includes('tccutil reset Accessibility dev.bridge-ai.app.screen') && ax.log.includes('tccutil reset PostEvent dev.bridge-ai.app.screen') && !ax.log.includes('tccutil reset Accessibility dev.bridge-ai.app') && ax.log.at(-2) === 'ask-ax' && r2 === 'asked', 'and Accessibility: both of Bridge AI Screen\'s answers forgotten (by its own bundle id), and macOS\'s prompt again', ax.log)
  }
  {
    const { p, log } = mac({ id: null })
    ok(await p.reset('microphone') === null && !p.canReset('microphone') && !log.length, 'from source (Electron\'s own app): nothing of Bridge AI\'s to reset, so no Reset offered', log)
    ok(!mac({ paste: false }).p.kinds().includes('accessibility'), 'Accessibility only where pasting where you\'re typing can work')
    ok(create({ platform: 'darwin', systemPreferences: {}, openExternal: async () => {}, tccutil: async () => {}, anywhere: () => true }).kinds().includes('accessibility'), 'or where Ask From Any App reads what\'s selected in the app you ask from')
  }
  {
    const { p, log } = mac({ platform: 'win32', mic: 'denied' })
    const r = await p.ask('microphone')
    ok(p.kinds().join() === 'microphone,notifications' && r === 'opened' && log.join('|') === 'open ms-settings:privacy-microphone' && await p.reset('microphone') === null, 'Windows: the mic and notifications, its own Settings page, no tile and nothing to reset', log)
    const linux = mac({ platform: 'linux' })
    ok(!linux.p.kinds().length && linux.p.status('microphone') === null && await linux.p.ask('microphone') === null, 'Linux: nothing to allow')
  }
  {
    // Input Monitoring (Fn or the right ⌥ as the dictation key): only once one is picked; looked up
    // through the helper without asking, macOS's own question once, then System Settings; Accessibility
    // covers it too.
    let listening = false
    let trusted = false
    const log = []
    const sys = { getMediaAccessStatus: () => 'granted', isTrustedAccessibilityClient: () => { log.push('own-ax'); return true } }
    const mk = (lone) => create({
      platform: 'darwin', systemPreferences: sys, bundleId: () => 'dev.bridge-ai.app', helperId: () => 'dev.bridge-ai.app.screen', lone: () => lone,
      helper: { status: async () => ({ accessibility: trusted, listen: listening }), ask: async (what) => { log.push(what === 'listen' ? 'listen-ask' : `ask-${what}`); return what === 'listen' ? listening : trusted } },
      openExternal: async (u) => { log.push(`open ${u}`) }, showTile: async (k) => { log.push(`tile ${k}`) }, tccutil: async (args) => { log.push(`tccutil ${args.join(' ')}`) },
    })
    ok(!mk(false).kinds().includes('input-monitoring') && mk(true).kinds().includes('input-monitoring'), 'Input Monitoring only once Fn or the right ⌥ is the key')
    const p = mk(true)
    const before = await p.status('input-monitoring')
    const first = await p.ask('input-monitoring')
    const second = await p.ask('input-monitoring')
    ok(before === 'ask' && first === 'asked' && log[0] === 'listen-ask' && log[1] === 'tile input-monitoring' && second === 'opened' && log.includes('open x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent'), 'Input Monitoring: macOS asked the first time (with the tile), its page after', log)
    listening = true
    ok(await p.status('input-monitoring') === 'ok' && (await p.all())['input-monitoring'] === 'ok', 'allowed: noticed without asking, and told the server')
    listening = false
    log.length = 0
    await p.reset('input-monitoring')
    ok(log[0] === 'tccutil reset ListenEvent dev.bridge-ai.app.screen' && log[1] === 'listen-ask', 'Reset and ask again: Bridge AI Screen\'s answer forgotten, and asked again', log)
    trusted = true
    ok(await mk(true).status('input-monitoring') === 'ok', 'Accessibility on (pasting where you\'re typing): nothing more to allow')
  }
} catch (e) { ok(false, `the desktop app's side: ${e.message}`) }

// ---------- Which permissions each kind of computer lists (server/fixes.js) ----------
try {
  process.env.BRIDGE_HOME = path.join(OUT, 'kits', 'permissions-rows')
  const { rowsFor } = await import(pathToFileURL(path.join(ROOT, 'server', 'fixes.js')).href)
  const mac = rowsFor({ os: 'mac', desktop: true, paste: true, callSound: true, trash: false })
  ok(mac.join() === 'microphone,accessibility,calendars,full-disk,files,audio,automation,notifications', 'a Mac with the desktop app: everything it may ask for', mac)
  ok(rowsFor({ os: 'mac', desktop: true, screen: true, paste: true }).join().startsWith('microphone,screen,accessibility'), 'Screen Recording listed after Microphone when the desktop app reports it')
  ok(rowsFor({ os: 'mac', desktop: true, listen: true }).includes('input-monitoring') && !rowsFor({ os: 'mac', desktop: true }).includes('input-monitoring') && !rowsFor({ os: 'win', desktop: true, listen: true }).includes('input-monitoring'), 'Input Monitoring listed only on a Mac with Fn or the right ⌥ as the key')
  ok(!rowsFor({ os: 'mac', desktop: true, trash: true }).includes('automation') && !rowsFor({ os: 'mac', desktop: true }).includes('audio') && !rowsFor({ os: 'mac', desktop: true }).includes('accessibility'), 'macOS 15 (its own trash): no Automation; no call\'s sound recorder: no Screen & System Audio; no pasting: no Accessibility')
  const term = rowsFor({ os: 'mac', desktop: false, trash: true })
  ok(term.join() === 'calendars,full-disk,files', 'a Mac running Bridge AI from a terminal: only what the server reads (the app\'s own aren\'t there)', term)
  ok(rowsFor({ os: 'win', desktop: true }).join() === 'microphone,notifications' && !rowsFor({ os: 'win' }).length, 'Windows: the mic and notifications, with the desktop app')
  ok(!rowsFor({ os: 'linux', desktop: true }).length && !rowsFor({ os: 'linux' }).length, 'Linux and Docker: nothing (nothing asks there)')
  ok(rowsFor({ os: 'mac', desktop: true, reminders: true }).join().includes('calendars,reminders,full-disk') && !rowsFor({ os: 'mac', desktop: true }).includes('reminders') && !rowsFor({ os: 'win', desktop: true, reminders: true }).includes('reminders') && !rowsFor({ os: 'linux', reminders: true }).length, 'Reminders listed only on a Mac with its helper (your to-dos there), after Calendars')
} catch (e) { ok(false, `which permissions each computer lists: ${e.message}`) }

// ---------- The server ----------
const kit = await startKit('permissions', {
  env: ({ home, bin }) => ({
    NODE_OPTIONS: `--import ${pathToFileURL(path.join(ROOT, 'scripts', 'tcc-sim.mjs')).href}`,
    SIM_PROTECTED: ['Documents', 'Downloads', 'Desktop'].map((d) => path.join(home, d)).join(':'),
    SIM_MS: '8000',
    BRIDGE_FIX_BUNDLE_ID: 'dev.bridge-ai.test',
    BRIDGE_TCCUTIL: path.join(bin, IS_WIN ? 'tccutil.cmd' : 'tccutil'),
    BRIDGE_OSASCRIPT: path.join(bin, IS_WIN ? 'osascript.cmd' : 'osascript'),
    BRIDGE_CALLTAP: path.join(bin, IS_WIN ? 'calltap.cmd' : 'calltap'),
  }),
})
// tccutil, osascript and calltap stand-ins: each says what it was asked (tcc.log / calltap.log).
kit.program('calltap', fs.readFileSync(path.join(ROOT, 'test', 'stand-ins', 'calltap.cjs'), 'utf8'))
// osascript.json says (Finder allowed, or -1743).
kit.program('tccutil', `require('node:fs').appendFileSync(require('node:path').join(__dirname, 'tcc.log'), process.argv.slice(2).join(' ') + '\\n')\n`)
kit.program('osascript', `const fs = require('node:fs'), p = require('node:path')
fs.appendFileSync(p.join(__dirname, 'tcc.log'), 'osascript ' + process.argv.slice(2).join(' ') + '\\n')
let a = 'ok'; try { a = JSON.parse(fs.readFileSync(p.join(__dirname, 'osascript.json'), 'utf8')).answer } catch {}
if (a === 'ok') { console.log('Finder'); process.exit(0) }
console.error('execution error: Not authorized to send Apple events to Finder. (-1743)'); process.exit(1)
`)
const tcc = () => { try { return fs.readFileSync(path.join(kit.bin, 'tcc.log'), 'utf8') } catch { return '' } }
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
try {
  try {
    for (const d of ['Desktop', 'Documents', 'Downloads']) fs.mkdirSync(path.join(kit.home, d), { recursive: true })
    const t0 = Date.now()
    const l = await kit.api('/fix/list')
    const ms = Date.now() - t0
    ok(ms < 4000 && !/\[tcc-sim\] FROZE/.test(kit.log()), `the Permissions list answers at once, without a look into Desktop, Documents or Downloads (${ms} ms)`, kit.log().match(/\[tcc-sim\].*/g))
    if (IS_MAC) ok(l.items.map((i) => i.pane).join().startsWith('calendars,full-disk,files') && l.items.find((i) => i.pane === 'files').state === 'unknown', 'here (a Mac, from a terminal): what the server reads, the folders not looked at', l.items)
    else ok(!l.items.length || IS_WIN, 'here (not a Mac): nothing to list', l.items)
    await kit.api('/fix/desktop', { version: '3.8.0', states: { microphone: 'denied', accessibility: 'ask', notifications: 'unknown', bogus: 'ok' } })
    const after = await kit.api('/fix/list')
    const fix = await kit.api('/fix')
    const mic = (await kit.api('/fix/check?pane=microphone')).state
    if (IS_MAC || IS_WIN) ok(after.items.some((i) => i.pane === 'microphone' && i.state === 'denied') && mic === 'denied', 'what the desktop app says it\'s allowed is seen here too (from a phone or another device)', [after.items, mic])
    else ok(!after.items.length, 'Linux: still nothing, whatever an app says', after.items)
    ok(fix.desktop?.version === '3.8.0' && fix.desktop.listening === false && typeof fix.device === 'string', 'the desktop app\'s version, not listening yet, and this computer\'s name', fix)
  } catch (e) { ok(false, `crashed: ${String(e.message).split('\n')[0]}`) }
  try {
    // Another device asks this computer: the desktop app's own feed hears it.
    const ac = new AbortController()
    const heard = []
    const feed = fetch(`${kit.url}/api/events`, { headers: { Accept: 'text/event-stream', 'x-bridge-desktop': '3.8.0' }, signal: ac.signal }).then(async (r) => {
      const dec = new TextDecoder()
      for await (const c of r.body) heard.push(dec.decode(c))
    }).catch(() => {})
    await until(async () => (await kit.api('/fix')).desktop?.listening, 5000, 100)
    if (IS_MAC || IS_WIN) {
      const r = await kit.api('/fix/ask-here', { pane: 'microphone' })
      ok(r.told && !!(await until(() => /event: fix-ask\ndata: \{"pane":"microphone"/.test(heard.join('')), 4000, 100)), 'another device asks for the mic here: the desktop app\'s feed hears it, to show macOS\'s question', heard.join('').slice(-300))
      ok((await kit.api('/fix')).asked?.pane === 'microphone', 'and this computer\'s Settings can say it was asked')
      // L1: not asked over and over (each ask can bring up macOS's question): four a minute at most.
      const more = []
      for (const pane of ['calendars', 'full-disk', 'automation', 'notifications']) more.push(await kit.api('/fix/ask-here', { pane }))
      ok(more.slice(0, 3).every((x) => x.told) && more[3].told === false && more[3].wait === true, 'asked from elsewhere again and again: four asks a minute at most, then it waits', more)
      // L8: each asker its own budget: this computer's spent doesn't keep a paired phone waiting.
      // (In a program of its own, its home and data folder the kit's, never yours.)
      const budget = spawnSync(process.execPath, ['--input-type=module', '-e', `const fx = await import(${JSON.stringify(require('node:url').pathToFileURL(path.join(ROOT, 'server', 'fixes.js')).href)}); const mine = []; for (const pane of ['calendars', 'full-disk', 'automation', 'notifications', 'files']) mine.push(fx.askHere(pane, { by: 'here' })); console.log(JSON.stringify({ mine, phone: fx.askHere('calendars', { by: 'device:phone1' }) }))`], { encoding: 'utf8', env: { ...process.env, HOME: kit.home, BRIDGE_HOME: kit.data }, timeout: 30000 })
      let bj = null
      try { bj = JSON.parse(budget.stdout.trim().split('\n').pop()) } catch { /* below */ }
      const mine = bj?.mine || []
      const phone = bj?.phone || { wait: true }
      ok(mine[4]?.wait === true && !phone.wait, 'a phone\'s ask has a budget of its own, apart from this computer\'s (a program spending this computer\'s can\'t keep it waiting)', { mine, phone })
    } else ok(await kit.api('/fix/ask-here', { pane: 'microphone' }).then(() => false, (e) => /Nothing to allow/.test(e.message)), 'Linux: there\'s nothing to ask for')
    ac.abort()
    await feed
  } catch (e) { ok(false, `crashed: ${String(e.message).split('\n')[0]}`) }
  if (!IS_MAC) skip('Reset and Automation on the server', 'they\'re macOS\'s')
  else try {
    const r = await kit.api('/fix/reset', { pane: 'microphone' })
    await kit.api('/fix/reset', { pane: 'files', folder: 'Desktop' })
    ok(/^reset Microphone dev\.bridge-ai\.test$/m.test(tcc()) && /^reset SystemPolicyDesktopFolder dev\.bridge-ai\.test$/m.test(tcc()) && !/SystemPolicyDocumentsFolder/.test(tcc()) && r.reset?.[0] === 'Microphone', 'Reset: tccutil forgets this app\'s answer only (its bundle id), and for the folder asked about only', tcc())
    const relay = await fetch(`${kit.url}/api/fix/reset`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-bridge-relay': 'phone' }, body: JSON.stringify({ pane: 'microphone' }) })
    ok(!relay.ok && /on your computer/.test((await relay.json()).error), 'never from a phone or another device: only on the computer itself', relay.status)
    ok((await kit.api('/fix')).canReset === true, 'Reset is offered (the app\'s own answers to forget)')
    const before = kit.log().length
    const a = await kit.api('/fix/settings', { pane: 'automation' })
    ok(a.state === 'ok' && /osascript -e tell application "Finder" to get name/.test(tcc()) && !/Privacy_Automation/.test(kit.log().slice(before)), 'Automation: Finder asked first (macOS\'s own question), and said yes: nothing opened', [a, kit.log().slice(before)])
    fs.writeFileSync(path.join(kit.bin, 'osascript.json'), JSON.stringify({ answer: 'no' }))
    await kit.api('/fix/settings', { pane: 'automation' })
    ok(/open x-apple\.systempreferences:com\.apple\.preference\.security\?Privacy_Automation/.test(kit.log().slice(before)) && (await kit.api('/fix/check?pane=automation')).state === 'denied', 'said no: its page of System Settings, and it\'s known to be off', kit.log().slice(before))
    fs.writeFileSync(path.join(kit.bin, 'osascript.json'), JSON.stringify({ answer: 'ok' }))
    ok((await kit.api('/fix/check?pane=automation')).state === 'ok', 'turned on: noticed (asking again asks nothing once it\'s answered)')
    // System Audio Recording: checked via calltap --check and asked directly via calltap --ask before opening System Settings.
    const tapLog = () => { try { return fs.readFileSync(path.join(kit.bin, 'calltap.log'), 'utf8') } catch { return '' } }
    fs.writeFileSync(path.join(kit.bin, 'calltap.json'), JSON.stringify({ access: 'unknown', ask: 'allowed' }))
    ok((await kit.api('/fix/check?pane=audio')).state === 'ask', 'System Audio Recording not asked yet: reported as ask without prompting')
    const audioBefore = kit.log().length
    const a1 = await kit.api('/fix/settings', { pane: 'audio' })
    ok(a1.state === 'ok' && /ask allowed/.test(tapLog()) && !/Privacy_ScreenCapture/.test(kit.log().slice(audioBefore)), 'System Audio Recording: asks macOS directly via calltap --ask; when allowed, System Settings is not opened', { a1, tap: tapLog() })
    fs.writeFileSync(path.join(kit.bin, 'calltap.json'), JSON.stringify({ access: 'denied', ask: 'denied' }))
    const a2 = await kit.api('/fix/settings', { pane: 'audio' })
    ok(a2.ok && /open x-apple\.systempreferences:com\.apple\.preference\.security\?Privacy_ScreenCapture/.test(kit.log().slice(audioBefore)) && (await kit.api('/fix/check?pane=audio')).state === 'denied', 'System Audio Recording denied: opens Screen & System Audio Recording pane after registering via calltap --ask', kit.log().slice(audioBefore))
  } catch (e) { ok(false, `crashed: ${String(e.message).split('\n')[0]}`) }

  // ---------- Settings › You › Permissions ----------
  await kit.api('/setup', { name: 'Tester' })
  // The server's answers stood in (a Mac's, whatever these tests run on), and the desktop app too:
  // macOS simulated in the page (window.__perm), every ask, open, reset and tile logged.
  const MAC_FIX = { mac: true, win: false, app: { name: 'Bridge AI', bundle: '/Applications/Bridge AI.app', desktop: true }, panes: {}, restart: [], tools: { brew: false }, canReset: true, desktop: { version: '3.8.0', listening: true }, asked: null, device: 'Studio Mac' }
  const rows = (panes, states = {}) => ({ items: panes.map((p) => ({ pane: p, state: states[p] || 'unknown' })) })
  const ALL = ['microphone', 'accessibility', 'calendars', 'full-disk', 'files', 'automation', 'notifications']
  const settings = async (p) => {
    await p.locator('button[aria-label="Settings"]').first().click()
    // Under You's Advanced (Settings opens on You).
    await p.locator('.st-nav-item', { has: p.locator('span', { hasText: /^You$/ }) }).click()
    await advanced(p).catch(() => {})
    const s = p.locator('.st-perms')
    await s.waitFor({ timeout: 10000 }).catch(() => {})
    return s
  }
  const row = (s, pane) => s.locator(`.perm-row[data-pane="${pane}"]`)
  // fixState: what /api/fix says; server: the panes the server answers for ({ check, settings,
  // claim }), with every request kept; app: the desktop app's stand-in, or null; ua: its user agent.
  const open = (o) => page(b, kit.url, {
    before: async (c) => {
      await noServiceWorker(c)
      const srv = o.server || {}
      const seen = []
      c.__seen = seen
      await c.route(/\/api\/fix(\/[\w-]+)?(\?.*)?$/, safe(async (r) => {
        const u = new URL(r.request().url())
        const sub = u.pathname.replace(/^.*\/api\/fix/, '')
        seen.push(`${r.request().method()} ${sub || '/'}${u.search} ${r.request().postData() || ''}`)
        if (sub === '') return r.fulfill({ json: { ...MAC_FIX, ...(typeof o.fix === 'function' ? o.fix() : o.fix || {}) } })
        if (sub === '/list') return r.fulfill({ json: o.list })
        if (sub === '/check') { const pn = u.searchParams.get('pane'); return r.fulfill({ json: { pane: pn, state: srv.check?.(pn) || o.list.items.find((i) => i.pane === pn)?.state || 'denied' } }) }
        if (sub === '/settings') return r.fulfill({ json: srv.settings?.(JSON.parse(r.request().postData() || '{}')) || { ok: true } })
        if (sub === '/claim') { srv.claim?.(); return r.fulfill({ json: { state: 'restart' } }) }
        return r.fulfill({ json: { ok: true } })
      }))
      // The desktop app's version, as Electron puts it in its user agent.
      if (o.ua) await c.addInitScript((v) => { const ua = `${navigator.userAgent} BridgeAI/${v}`; Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => ua, configurable: true }) }, o.ua)
      if (o.updates) await c.route(/\/api\/updates(\/install)?(\?.*)?$/, safe((r) => { seen.push(`${r.request().method()} updates ${r.request().postData() || ''}`); return r.fulfill({ json: r.request().method() === 'POST' ? { started: true } : o.updates }) }))
      if (o.app !== null) {
        await c.addInitScript((a) => {
          const st = { microphone: 'ask', accessibility: 'ask', notifications: 'unknown', ...(a.st || {}) }
          const P = window.__perm = { calls: [], st, stuck: !!a.stuck }
          const ask = async (k) => {
            P.calls.push(`ask:${k}`)
            if (st[k] === 'ok') return 'ok'
            if (k === 'microphone' && st[k] === 'ask') { st[k] = a.says || 'ok'; return st[k] }
            if (k === 'accessibility' && st[k] === 'ask') { st[k] = 'denied'; return 'asked' }
            P.calls.push(`open:${k}`)
            return 'opened'
          }
          window.bridgeApp = {
            platform: a.platform || 'darwin', desktop: true,
            restart: async () => { P.calls.push('restart'); return true },
            fixTile: async (p) => { P.calls.push(`tile:${p}`); return true },
            closeFixTile: async () => true,
            testNotification: async () => { P.calls.push('test-notification'); return true },
            mediaAccess: async () => ({ ok: 'granted', ask: 'not-determined', denied: 'denied' })[st.microphone] || 'denied',
            ...(a.old ? {} : {
              dictateStatus: async () => ({ mode: 'hold', key: 'Alt+Space', active: true, paste: { can: true, via: 'bridgekeys', asks: 'accessibility', allowed: st.accessibility === 'ok' } }),
              permission: {
                kinds: async () => a.kinds || ['microphone', 'accessibility', 'notifications'],
                status: async (k) => st[k],
                ask,
                open: async (k) => { P.calls.push(`open:${k}`); return 'opened' },
                // A switch that's on and doesn't take comes right once its answer is forgotten.
                reset: async (k) => { P.calls.push(`reset:${k}`); P.stuck = false; st[k] = 'ask'; return ask(k) },
                canReset: async (k) => k !== 'notifications',
              },
            }),
            // Handing the screen and keyboard over to Bridge AI Screen (main.js keepOwnGrantsOff).
            ...(a.handover ? {
              screenHandover: async () => P.handover,
              screenHandoverAsk: async (k) => { P.calls.push(`handover:${k}`); return 'asked' },
              screenRestart: async () => { P.calls.push('restart-screen'); return true },
              screenTied: async (k, c) => { P.calls.push(`tied:${k}:${c}`); return P.tiedRefuse ? { ok: false, why: P.tiedRefuse } : { ok: true } },
              screenDiagnose: async () => { P.calls.push('diagnose'); return { at: Date.now(), lines: ['Bridge AI Screen: pid 41, responsible pid 41 (its own, exec), dev.bridge-ai.app.screen, team ABCDE12345.', 'What a new process of it may do now: Screen Recording on, Accessibility on, Input Monitoring off, posting keys on (pid 52, responsible pid 52).'] } },
              onScreenHandover: (fn) => { P.tell = fn; return () => { P.tell = null } },
            } : {}),
          }
          if (a.handover) P.handover = a.handover
        }, o.app || {})
      }
    },
  })
  const calls = (p) => p.evaluate(() => window.__perm?.calls || [])

  try {
    // macOS's own question first, and noticed with no click.
    const d = await open({ list: rows(ALL, { calendars: 'ok', 'full-disk': 'denied' }), app: {} })
    const s = await settings(d.p)
    const shown = await s.locator('.perm-row').evaluateAll((els) => els.map((e) => e.dataset.pane))
    ok(shown.join() === ALL.join(), 'Settings › You › Permissions: each one Bridge AI may use on this Mac', shown)
    ok(/Hears you when you dictate/.test(await row(s, 'microphone').innerText()) && /On/.test(await row(s, 'calendars').innerText()) && /Next|Not yet/.test(await row(s, 'microphone').innerText()), 'what each is for, and whether it\'s on', await s.innerText())
    await s.scrollIntoViewIfNeeded().catch(() => {}); await shot(d.p, `${tag}permissions-list`)
    await row(s, 'microphone').locator('button', { hasText: 'Allow' }).click()
    ok(!!(await until(async () => (await row(s, 'microphone').getAttribute('data-state')) === 'ok', 4000, 100)) && (await calls(d.p)).join() === 'ask:microphone' && !d.ctx.__seen.some((x) => /POST \/settings/.test(x)), 'Allow (the mic): macOS\'s own question, nothing opened, and it\'s on', [await calls(d.p), d.ctx.__seen])
    await row(s, 'accessibility').locator('button', { hasText: 'Open System Settings' }).click()
    ok(!!(await until(async () => /macOS is asking: choose Open System Settings, then turn on Bridge AI/.test(await row(s, 'accessibility').innerText()), 4000, 100)), 'Allow (Accessibility): macOS\'s prompt, and what to do there', await row(s, 'accessibility').innerText())
    // The person turns it on in System Settings; nobody clicks anything here.
    await d.p.evaluate(() => { window.__perm.st.accessibility = 'ok' })
    ok(!!(await until(async () => (await row(s, 'accessibility').getAttribute('data-state')) === 'ok', 6000, 200)), 'turned on in System Settings: noticed by itself, without Check again')
    // Notifications: the first one is how macOS asks.
    await row(s, 'notifications').locator('button', { hasText: 'Allow' }).click()
    ok(!!(await until(async () => (await calls(d.p)).includes('test-notification') && /Didn't see it\?/.test(await row(s, 'notifications').innerText()), 4000, 100)), 'notifications: a test one (the first is what macOS asks about), and the way to its page if it didn\'t show')
    ok(d.errors.length === 0, 'no page errors', d.errors)
    await d.ctx.close()
  } catch (e) { ok(false, `crashed: ${String(e.message).split('\n')[0]}`) }
  try {
    // Handing over on a Mac: while Bridge AI itself still has what Bridge AI Screen hasn't, a card with
    // one Allow for all of them (each in turn); one turned on for Bridge AI instead, said plainly; one a
    // profile keeps on Bridge AI, said; Show Details and Diagnose always there.
    const place = '/Applications/Bridge AI.app/Contents/Helpers/Bridge AI Screen.app'
    const d = await open({ list: rows(ALL), app: { handover: { pending: ['screen', 'accessibility'], managed: [], helperPath: place } } })
    const s = await settings(d.p)
    const card = s.locator('.perm-handover')
    const allowBtn = () => card.locator('button', { hasText: 'Allow Bridge AI Screen' })
    ok(!!(await until(() => card.isVisible(), 6000, 100)) && /Turn on Bridge AI Screen/.test(await card.innerText()) && /capture slides and see who's speaking in meetings/.test(await card.innerText()) && !/which agents run as/.test(await card.innerText()) && /Quick setup for Screen Recording, Accessibility/.test(await card.innerText()) && await allowBtn().count() === 1, 'Bridge AI Screen not allowed yet: warm, benefit-focused card above the list with security details tucked under Show Details and one Allow for all of them', await card.innerText().catch(() => ''))
    ok(/Until then Bridge AI keeps using its own permission, which agents you run could use too\./.test(await card.innerText()) && (await s.locator('.perm-panel .perm-handover-add').innerText()).includes(`Bridge AI Screen not in the list? Drag it from the small window beside System Settings into the list. Or click + under the list, press ⌘⇧G and go to ${place}.`) && await s.locator('.perm-handover-add button').count() === 0 && /On for Bridge AI for now, which your agents could use too/.test(await row(s, 'accessibility').innerText()), 'waiting for Bridge AI Screen: says calmly that agents could use Bridge AI\'s own meanwhile (on the card and its row); if System Settings doesn\'t list it, the tile to drag it from, or + and ⌘⇧G to its place as plain text (nothing copied), once, in the panel', await card.innerText().catch(() => ''))
    await s.scrollIntoViewIfNeeded().catch(() => {}); await shot(d.p, `${tag}permissions-handover`)
    await allowBtn().click()
    ok(!!(await until(async () => (await calls(d.p)).includes('handover:all'), 4000, 100)), 'Allow: one step, asked for Bridge AI Screen (never Bridge AI)', await calls(d.p))
    // The app goes through each in turn (main.js guide), and the card says which one is up now.
    await d.p.evaluate(() => window.__perm.tell({ guide: { at: 'screen', left: ['screen', 'accessibility'] } }))
    ok(!!(await until(async () => /Now: Screen Recording\. Turn on the Bridge AI Screen switch in System Settings — this continues automatically once it's on\./.test(await card.innerText()) && await card.locator('button', { hasText: 'Open System Settings Again' }).isVisible(), 4000, 100)) && (await card.getAttribute('data-guide')) === 'screen', 'going through them: which one now, what to do in System Settings, and that it moves on by itself', await card.innerText().catch(() => ''))
    await d.p.evaluate(() => window.__perm.tell({ pending: ['accessibility'], guide: { at: 'accessibility', left: ['accessibility'] } }))
    ok(!!(await until(async () => /Now: Accessibility\./.test(await card.innerText()), 4000, 100)), 'one turned on: on to the next by itself', await card.innerText().catch(() => ''))
    // Turned on for Bridge AI instead of Bridge AI Screen: left on, and said warmly, with the button.
    await d.p.evaluate(() => window.__perm.tell({ pending: [], guide: null, instead: ['screen'] }))
    ok(!!(await until(async () => /Turn on Bridge AI Screen instead/.test(await card.innerText()) && /Screen Recording is on for Bridge AI, so meeting capture, dictation and Remote Screen keep working with it for now, and agents you run could use it too\. Allow Bridge AI Screen to move it over/.test(await card.innerText()) && await allowBtn().isVisible(), 4000, 100)) && (await card.getAttribute('data-instead')) === 'screen', 'turned on for Bridge AI instead (after Quit & Reopen): it keeps working, said calmly that agents could use it too, with Allow Bridge AI Screen to move it over and the way to add it with +', await card.innerText().catch(() => ''))
    // H2: a reset that seemed twice to take it off Bridge AI Screen too: the person is asked (Keep It
    // on Bridge AI, where agents could use it, or Try Again); a refusal (an agent has the screen) says why.
    await d.p.evaluate(() => { window.__perm.tiedRefuse = 'An agent is using this computer\'s screen, so this is done only by someone at it.'; window.__perm.tell({ instead: [], ask: ['screen'] }) })
    const keepBtn = () => card.locator('button', { hasText: 'Keep It on Bridge AI (agents could use it)' })
    ok(!!(await until(async () => /Keep Screen Recording on Bridge AI\?/.test(await card.innerText()) && /Twice, as Bridge AI turned Screen Recording off for itself, Bridge AI Screen lost it too/.test(await card.innerText()) && /another program on this Mac reset Bridge AI Screen's at that same moment/.test(await card.innerText()) && /you confirm with Touch ID or your password/.test(await card.innerText()) && await keepBtn().isVisible(), 4000, 100)) && (await card.getAttribute('data-ask')) === 'screen', 'seen twice: the card asks plainly, Keep It on Bridge AI (agents could use it) or Try Again', await card.innerText().catch(() => ''))
    await keepBtn().click()
    ok(!!(await until(async () => (await calls(d.p)).includes('tied:screen:keep') && /An agent is using this computer's screen/.test(await card.innerText()), 4000, 100)), 'Keep: asked of the app, which only someone at the computer gets; a refusal says why', await card.innerText().catch(() => ''))
    await card.locator('.perm-handover-ask button', { hasText: 'Try Again' }).click()
    ok(!!(await until(async () => (await calls(d.p)).includes('tied:screen:again'), 4000, 100)), 'Try Again: asked of the app')
    // Kept on Bridge AI, as chosen: said, with Clear Bridge AI's Entry Again.
    await d.p.evaluate(() => window.__perm.tell({ ask: [], tied: ['screen'] }))
    ok(!!(await until(async () => /Screen Recording stays on for Bridge AI, as you chose/.test(await card.innerText()) && /Agents you run could use it too/.test(await card.innerText()), 4000, 100)) && (await card.getAttribute('data-tied')) === 'screen', 'kept on Bridge AI as chosen: said, with agents could use it', await card.innerText().catch(() => ''))
    await card.locator('button', { hasText: 'Clear Bridge AI\'s Entry Again' }).click()
    ok(!!(await until(async () => (await calls(d.p)).includes('tied:screen:clear'), 4000, 100)), 'Clear Bridge AI\'s Entry Again undoes it')
    // A Clear not saved with Bridge AI Screen yet: said until it is (it may come back).
    await d.p.evaluate(() => window.__perm.tell({ behind: true }))
    ok(!!(await until(async () => /What you cleared isn't saved with Bridge AI Screen yet, so it may come back\. Bridge AI keeps trying\./.test(await card.innerText()), 4000, 100)), 'a Clear not yet saved with Bridge AI Screen: said on the card until it is', await card.innerText().catch(() => ''))
    await d.p.evaluate(() => window.__perm.tell({ behind: false }))
    // H1: Bridge AI Screen not answering (after the app's first moments): said plainly, with what's
    // taken off meanwhile and Try Again; never the quiet line.
    await d.p.evaluate(() => window.__perm.tell({ tied: [], instead: [], down: true }))
    ok(!!(await until(async () => /Bridge AI Screen isn't answering/.test(await card.innerText()) && /takes Screen Recording, Accessibility and Input Monitoring off itself too, so agents can't use them/.test(await card.innerText()) && await card.locator('button', { hasText: 'Try Again' }).first().isVisible(), 4000, 100)) && (await card.getAttribute('data-down')) === '1', 'Bridge AI Screen not answering: said plainly on the card, with Try Again', await card.innerText().catch(() => ''))
    await d.p.evaluate(() => window.__perm.tell({ down: false, instead: ['screen'] }))
    // Bridge AI Screen keeps losing it (more than once in an hour), with it on for Bridge AI: said plainly.
    await d.p.evaluate(() => window.__perm.tell({ instead: ['screen'], taken: ['screen'] }))
    ok(!!(await until(async () => /Screen Recording keeps turning off for Bridge AI Screen/.test(await card.innerText()) && /Check what's resetting permissions on this Mac/.test(await card.innerText()) && await allowBtn().isVisible(), 4000, 100)) && (await card.getAttribute('data-taken')) === 'screen', 'Bridge AI Screen keeps losing it while it\'s on for Bridge AI: said calmly, with Allow Bridge AI Screen', await card.innerText().catch(() => ''))
    await d.p.evaluate(() => window.__perm.tell({ instead: [], taken: [], managed: ['screen'] }))
    ok(!!(await until(async () => /This Mac's management profile allows Screen Recording for Bridge AI/.test(await card.innerText()) && await allowBtn().count() === 0, 4000, 100)), 'one a profile keeps on Bridge AI: said, with who to ask (nothing to allow here)', await card.innerText().catch(() => ''))
    // Something keeps stopping Bridge AI Screen: said plainly, with Try Again; Show Details, with Why a separate helper and Diagnose.
    await d.p.evaluate(() => window.__perm.tell({ pending: [], managed: [], trouble: { why: 'stopped', n: 3, said: 'Something other than Bridge AI stopped Bridge AI Screen.', history: [{ at: Date.now(), why: 'stopped', said: 'Something other than Bridge AI stopped Bridge AI Screen.' }, { at: Date.now() - 60e3, why: 'unsigned', said: 'The Bridge AI Screen here isn\'t the one built with this Bridge AI.' }] } }))
    ok(!!(await until(async () => /Bridge AI Screen keeps stopping/.test(await card.innerText()) && /Something other than Bridge AI stopped/.test(await card.innerText()), 4000, 100)), 'something keeps stopping Bridge AI Screen: said on the card', await card.innerText().catch(() => ''))
    await card.locator('button', { hasText: 'Show Details' }).click()
    ok(!!(await until(async () => /Why a separate helper: macOS shares Bridge AI's own permissions with the coding agents you run/.test(await card.innerText()) && (await card.locator('.perm-handover-log li').count()) === 2 && /isn't the one built with this Bridge AI/.test(await card.innerText()), 4000, 100)), 'Show Details: explains why Bridge AI uses a separate helper, plus what stopped it lately, newest first', await card.innerText().catch(() => ''))
    await card.locator('button', { hasText: 'Diagnose Bridge AI Screen' }).click()
    ok(!!(await until(async () => (await calls(d.p)).includes('diagnose') && /responsible pid 41 \(its own, exec\)/.test(await card.innerText()) && /What a new process of it may do now/.test(await card.innerText()), 4000, 100)), 'Diagnose Bridge AI Screen: what the app found, line by line (also in its log)', await card.innerText().catch(() => ''))
    await card.locator('button', { hasText: 'Try Again' }).click()
    ok(!!(await until(async () => (await calls(d.p)).includes('restart-screen'), 3000, 100)), 'Try Again starts it again')
    // Handed over, and Bridge AI Screen no longer has it: Allow again, warmly.
    await d.p.evaluate(() => window.__perm.tell({ pending: [], managed: [], trouble: null, lost: ['accessibility'] }))
    ok(!!(await until(async () => /Turn Accessibility back on for Bridge AI Screen/.test(await card.innerText()) && /Allow Bridge AI Screen again/.test(await card.innerText()) && await allowBtn().isVisible(), 4000, 100)), 'one handed over that Bridge AI Screen no longer has: said warmly, with Allow Bridge AI Screen', await card.innerText().catch(() => ''))
    // Waiting a day on: said, with since when.
    await d.p.evaluate(() => window.__perm.tell({ pending: ['screen'], lost: [], stuck: true, since: Date.now() - 2 * 86400e3 }))
    ok(!!(await until(async () => /Waiting since/.test(await card.innerText()), 4000, 100)), 'still waiting a day on: said, with since when', await card.innerText().catch(() => ''))
    await d.p.evaluate(() => window.__perm.tell({ pending: [], managed: [], lost: [], trouble: null, stuck: false }))
    const quietLine = s.locator('.perm-helper')
    ok(!!(await until(async () => await card.count() === 0 && await quietLine.isVisible(), 4000, 100)) && /Turn on Bridge AI Screen, not Bridge AI: the helper that sees and clicks\./.test(await s.locator('.perm-panel .perm-screen-note').innerText()), 'nothing left to hand over or say: no card; what Bridge AI Screen is, one line in the panel', await s.innerText().catch(() => ''))
    // (Details stay open as they were: opened above while something stopped it.)
    if (await quietLine.locator('button', { hasText: 'Show Details' }).count()) await quietLine.locator('button', { hasText: 'Show Details' }).click()
    ok(/Why a separate helper:/.test(await quietLine.innerText()), '...with the security explanation inside Show Details')
    await quietLine.locator('button', { hasText: 'Diagnose Bridge AI Screen' }).click()
    ok(!!(await until(async () => (await quietLine.locator('.perm-diag li').count()) === 2, 4000, 100)), '...and Diagnose still there', await quietLine.innerText().catch(() => ''))
    ok(d.errors.length === 0, 'no page errors', d.errors)
    await d.ctx.close()
    const none = await open({ list: rows(ALL), app: {} })
    const s2 = await settings(none.p)
    await s2.locator('.perm-row').first().waitFor({ timeout: 6000 }).catch(() => {})
    ok(await s2.locator('.perm-handover').count() === 0 && await s2.locator('.perm-helper').count() === 0, 'a desktop app before this version (no Bridge AI Screen to say anything about): no card, no line')
    await none.ctx.close()
  } catch (e) { ok(false, `crashed: ${String(e.message).split('\n')[0]}`) }
  try {
    // Stuck: turned on in System Settings, and macOS still says no. Then Reset and ask again.
    const d = await open({ list: rows(ALL), app: { st: { accessibility: 'denied' }, stuck: true } })
    const s = await settings(d.p)
    const ax = row(s, 'accessibility')
    await ax.locator('button', { hasText: 'Open System Settings' }).click()
    ok(!!(await until(async () => /Turn on Bridge AI Screen in the list/.test(await ax.innerText()), 4000, 100)) && (await calls(d.p)).includes('open:accessibility'), 'asked before: its page of System Settings, with the tile', [await calls(d.p), await ax.innerText()])
    await ax.locator('button', { hasText: 'I\'ve turned it on' }).click()
    ok(!!(await until(async () => /still off for Bridge AI/.test(await ax.innerText()) && await ax.locator('button', { hasText: 'Reset and ask again' }).isVisible(), 8000, 200)), 'said it\'s on, and a moment later it still isn\'t: Reset and ask again, with why', await ax.innerText())
    await s.scrollIntoViewIfNeeded().catch(() => {}); await shot(d.p, `${tag}permissions-stuck`)
    await ax.locator('button', { hasText: 'Reset and ask again' }).click()
    ok(!!(await until(async () => (await calls(d.p)).includes('reset:accessibility') && /macOS is asking/.test(await ax.innerText()), 4000, 100)), 'Reset: this app\'s answer forgotten, and macOS asks again', [await calls(d.p), await ax.innerText()])
    await d.p.evaluate(() => { window.__perm.st.accessibility = 'ok' })
    ok(!!(await until(async () => (await ax.getAttribute('data-state')) === 'ok', 6000, 200)), 'allowed this time: on, noticed by itself')
    await d.ctx.close()
  } catch (e) { ok(false, `crashed: ${String(e.message).split('\n')[0]}`) }
  try {
    // Full Disk Access: applies only after a restart, and comes back to where you were.
    let claimed = false
    const d = await open({
      list: rows(ALL, { 'full-disk': 'denied' }), app: {},
      fix: () => ({ restart: claimed ? [{ pane: 'full-disk', label: 'Full Disk Access' }] : [] }),
      server: { check: (p) => (p === 'full-disk' && claimed ? 'restart' : 'denied'), claim: () => { claimed = true } },
    })
    const s = await settings(d.p)
    const fd = row(s, 'full-disk')
    await fd.locator('button', { hasText: 'Open System Settings' }).click()
    ok(!!(await until(async () => /Drag Bridge AI from the tile/.test(await fd.innerText()), 4000, 100)) && d.ctx.__seen.some((x) => /POST \/settings .*full-disk/.test(x)) && (await calls(d.p)).includes('tile:full-disk'), 'Full Disk Access (macOS has no question for it): its page of System Settings and the tile to drag in', [d.ctx.__seen, await calls(d.p)])
    await fd.locator('button', { hasText: 'I\'ve turned it on' }).click()
    const again = s.locator('.perm-restart button', { hasText: 'Restart Bridge AI' })
    ok(!!(await until(async () => /On after a restart/.test(await fd.innerText()) && await again.isVisible(), 4000, 100)) && /Full Disk Access is on\. Bridge AI starts using it after a restart/.test(await s.locator('.perm-restart').innerText()), 'on, but only after a restart: the panel says so once, with one Restart Bridge AI', await fd.innerText())
    await again.click()
    ok(!!(await until(async () => (await calls(d.p)).includes('restart'), 3000, 100)) && (await d.p.evaluate(() => JSON.parse(localStorage.getItem('cc-perm-return') || 'null')?.section)) === 'permissions', 'restarted, remembering where it was asked from', await d.p.evaluate(() => localStorage.getItem('cc-perm-return')))
    // The app comes back (a reload stands in for the restart): Settings, at Permissions.
    await d.p.reload()
    ok(!!(await until(() => d.p.locator('.st-perms').isVisible(), 8000, 200)) && await d.p.evaluate(() => localStorage.getItem('cc-perm-return')) === null, 'back after the restart: Settings opens where it was, at Permissions')
    await d.ctx.close()
  } catch (e) { ok(false, `crashed: ${String(e.message).split('\n')[0]}`) }
  try {
    // The desktop app on a Mac showing a page from a server elsewhere (Linux here): what the app asks
    // for itself is still the Mac's to ask, so its card shows, and asks macOS.
    const d = await open({ list: rows(['microphone']), fix: { mac: false, win: false, canReset: false }, app: { st: { microphone: 'denied' } } })
    const s = await settings(d.p)
    const mic = row(s, 'microphone')
    await mic.locator('button', { hasText: 'Open System Settings' }).click({ timeout: 8000 })
    ok(!!(await until(async () => (await calls(d.p)).includes('ask:microphone'), 4000, 100)), 'a Mac\'s desktop app with its server elsewhere: the mic is still the Mac\'s to allow, asked of macOS', await calls(d.p))
    await d.ctx.close()
  } catch (e) { ok(false, `crashed: ${String(e.message).split('\n')[0]}`) }
  try {
    // Windows, a browser on a Mac, and Linux: only what applies.
    const w = await open({ list: rows(['microphone', 'notifications'], { microphone: 'denied' }), fix: { mac: false, win: true, canReset: false }, app: { platform: 'win32', st: { microphone: 'denied' }, kinds: ['microphone', 'notifications'] } })
    let s = await settings(w.p)
    const panes = await s.locator('.perm-row').evaluateAll((els) => els.map((e) => e.dataset.pane))
    await row(s, 'microphone').locator('button', { hasText: 'Open Windows Settings' }).click()
    ok(panes.join() === 'microphone,notifications' && !!(await until(async () => /Windows Settings › Privacy & security › Microphone, turn it on for desktop apps/.test(await row(s, 'microphone').innerText()), 4000, 100)), 'Windows: the mic and notifications, and its own Settings to turn the mic on', [panes, await row(s, 'microphone').innerText()])
    await w.ctx.close()
    const br = await open({ list: rows(ALL), app: null, fix: { app: { name: 'Terminal', bundle: null, desktop: false }, canReset: false } })
    s = await settings(br.p)
    const bp = await s.locator('.perm-row').evaluateAll((els) => els.map((e) => e.dataset.pane))
    ok(bp.join() === 'calendars,full-disk,files,automation' && /runs from Terminal here, so macOS asks about Terminal/.test(await s.innerText()), 'a browser on a Mac (Bridge AI from a terminal): the app\'s own aren\'t there (the browser asks for its own), and it says macOS asks about Terminal', [bp, await s.innerText()])
    await br.ctx.close()
    const lx = await open({ list: { items: [] }, fix: { mac: false, win: false }, app: null })
    await lx.p.locator('button[aria-label="Settings"]').first().click()
    await lx.p.locator('.st-nav-item', { has: lx.p.locator('span', { hasText: /^You$/ }) }).click()
    await lx.p.locator('.st-sections.st-you').first().waitFor({ timeout: 8000 })
    await advanced(lx.p).catch(() => {})
    await sleep(800)
    ok(await lx.p.locator('.st-perms').count() === 0, 'Linux (and Docker): no Permissions at all, nothing asks there')
    await lx.ctx.close()
  } catch (e) { ok(false, `crashed: ${String(e.message).split('\n')[0]}`) }
  try {
    // A desktop app older than the page (3.5.0): it can't ask for Accessibility, so it says to update.
    const d = await open({
      list: rows(ALL, { accessibility: 'unknown' }), app: { old: true }, ua: '3.5.0',
      updates: { current: '3.8.0', latest: '3.8.0', available: false, how: 'source', command: 'git pull && npm start', appUpdate: true, url: 'https://example.invalid', notes: '' },
    })
    const s = await settings(d.p)
    const ax = row(s, 'accessibility')
    ok(!!(await until(async () => /Needs an update/.test(await ax.innerText()), 4000, 100)) && await ax.locator('button', { hasText: /^\s*Allow/ }).count() === 0, 'an older desktop app: Accessibility says it needs an update, no Allow that can\'t work', await ax.innerText().catch(() => ''))
    await ax.locator('button', { hasText: 'Update Bridge AI' }).click()
    ok(!!(await until(() => d.ctx.__seen.some((x) => /POST updates \{"app":true\}/.test(x)), 4000, 100)), 'Update Bridge AI: one click, the desktop app\'s update', d.ctx.__seen.filter((x) => /updates/.test(x)))
    await d.p.keyboard.press('Escape')
    const chip = d.p.locator('.topbar .update-chip')
    ok(!!(await until(() => chip.isVisible(), 4000, 100)), 'the top bar says there\'s an update, though the server (your clone) is up to date: the app around it is behind')
    await chip.click()
    ok(/desktop app's update/.test(await d.p.locator('.update-pop').innerText()) && /you have 3\.5\.0/.test(await d.p.locator('.update-pop').innerText()), 'its pop-up says it\'s the desktop app\'s, and which version you have', await d.p.locator('.update-pop').innerText())
    const n = d.ctx.__seen.length
    await d.p.locator('.update-pop button', { hasText: 'Update now' }).click()
    ok(!!(await until(() => d.ctx.__seen.slice(n).some((x) => /POST updates \{"app":true\}/.test(x)), 4000, 100)), 'Update now: the desktop app, from the server run from your clone', d.ctx.__seen.slice(n))
    await shot(d.p, `${tag}permissions-update-app`)
    await d.ctx.close()
    // The same, with the app as new as the server: nothing to update.
    const cur = await open({ list: rows(ALL), app: {}, ua: '3.8.0', updates: { current: '3.8.0', latest: '3.8.0', available: false, how: 'source', appUpdate: true } })
    await cur.p.locator('.topbar').waitFor({ timeout: 8000 })
    await sleep(1200)
    ok(await cur.p.locator('.topbar .update-chip').count() === 0, 'a desktop app as new as the server: no update offered')
    await cur.ctx.close()
  } catch (e) { ok(false, `crashed: ${String(e.message).split('\n')[0]}`) }
  try {
    // Another device's page shown in this window (/m/<id>/): its permissions are that computer's.
    // It stands in for the other device: its answers here, and the page and the rest from this one.
    const asks = []
    let micOn = false
    const device = (listening) => page(b, `${kit.url}/m/dev2/`, {
      before: async (c) => {
        await noServiceWorker(c)
        await c.route(/\/m\/dev2\//, safe(async (r) => {
          const u = new URL(r.request().url())
          const sub = u.pathname.replace(/^\/m\/dev2/, '')
          if (sub === '/api/fix') return r.fulfill({ json: { ...MAC_FIX, device: 'Studio Mac', desktop: { version: '3.8.0', listening } } })
          if (sub === '/api/fix/list') return r.fulfill({ json: rows(['microphone', 'calendars', 'full-disk'], { microphone: micOn ? 'ok' : 'denied', calendars: 'ok' }) })
          if (sub === '/api/fix/check') return r.fulfill({ json: { state: u.searchParams.get('pane') === 'microphone' && !micOn ? 'denied' : 'ok' } })
          if (sub === '/api/fix/ask-here') { asks.push(JSON.parse(r.request().postData() || '{}')); return r.fulfill({ json: { told: true } }) }
          if (sub === '/api/events') return r.abort()
          // (As another computer is asked through /m/: x-bridge-machine, which its page's policy goes by.)
          return r.fulfill({ response: await r.fetch({ url: `${kit.url}${sub}${u.search}`, headers: { ...r.request().headers(), 'x-bridge-machine': 'This Mac' } }) })
        }))
        // What preload.js gives another device's page: windows only. This computer's permission
        // calls are put there anyway, to show the page never reaches for them.
        await c.addInitScript(() => {
          const P = window.__perm = { calls: [] }
          window.bridgeApp = { platform: 'darwin', desktop: false, machine: 'dev2', permission: { ask: async (k) => { P.calls.push(`ask:${k}`); return 'ok' }, status: async () => 'ok', kinds: async () => ['microphone'] }, fixTile: async (k) => { P.calls.push(`tile:${k}`) }, mediaAccess: async () => 'granted' }
        })
      },
    })
    const d = await device(true)
    const s = await settings(d.p)
    const mic = row(s, 'microphone')
    const there = s.locator('.perm-there')
    ok(!!(await until(async () => /on Studio Mac/.test(await s.innerText()) && await there.isVisible(), 8000, 200)) && await s.locator('.perm-row button').count() === 0 && /Finish on Studio Mac: in Bridge AI there, Settings › You › Permissions/.test(await there.innerText()) && /Off/.test(await mic.innerText()), 'another device\'s page: the same rows, read-only (no button on any), what\'s missing, and to finish on Studio Mac', await s.innerText().catch(() => ''))
    await s.scrollIntoViewIfNeeded().catch(() => {}); await shot(d.p, `${tag}permissions-other-device`)
    await there.locator('button', { hasText: 'Open It on Studio Mac' }).click()
    ok(!!(await until(() => asks.length === 1 && asks[0].pane === 'microphone', 4000, 100)) && !!(await until(async () => /Asked\. Answer on Studio Mac/.test(await there.innerText()), 3000, 100)), 'Open It on Studio Mac: that computer shows its Permissions, asking for the first one missing there', [asks, await there.innerText().catch(() => '')])
    micOn = true
    ok(!!(await until(async () => (await mic.getAttribute('data-state')) === 'ok', 8000, 200)), 'allowed there: noticed here')
    ok((await calls(d.p)).length === 0, 'and this window\'s own app was never asked anything', await calls(d.p))
    await d.ctx.close()
    micOn = false
    const q = await device(false)
    const s2 = await settings(q.p)
    ok(!!(await until(async () => /Finish on Studio Mac/.test(await s2.locator('.perm-there').innerText().catch(() => '')), 8000, 200)) && await s2.locator('.perm-there button').count() === 0 && await s2.locator('.perm-row button').count() === 0, 'a device whose app can\'t be asked: where to finish, and no button', await s2.innerText().catch(() => ''))
    await q.ctx.close()
  } catch (e) { ok(false, `crashed: ${String(e.message).split('\n')[0]}`) }
  try {
    // The one Permissions panel (PermissionsPanel.jsx): every row missing, then on by itself, with the
    // count; Bridge AI Screen said once at the top; Quit & Reopen said plainly while Screen Recording
    // is off; a feature's lens opens it at that feature's rows; Bridge AI Screen's buttons go through
    // the desktop app's hand-over and on to the next one by themselves; one Restart button, only for
    // what Bridge AI itself must restart for.
    const place = '/Applications/Bridge AI.app/Contents/Helpers/Bridge AI Screen.app'
    const server = { calendars: 'ask', 'full-disk': 'ask' }
    const PANES = ['microphone', 'screen', 'accessibility', 'calendars', 'full-disk', 'notifications']
    const d = await open({
      list: rows(PANES, { calendars: 'ask', 'full-disk': 'ask' }),
      app: { kinds: ['microphone', 'screen', 'accessibility', 'notifications'], st: { screen: 'ask' }, handover: { pending: [], instead: [], lost: [], helperPath: place } },
      server: { check: (pn) => server[pn] || null },
    })
    const s = await settings(d.p)
    const panel = s.locator('.perm-panel')
    await panel.waitFor({ timeout: 8000 })
    const shown = await panel.locator('.perm-row').evaluateAll((l) => l.map((e) => e.dataset.pane))
    ok(shown.join() === PANES.join(), 'the panel: one row for each permission that applies here', shown)
    const WHY = { microphone: /Hears you when you dictate/, screen: /Lets Bridge AI Screen see your screen/, accessibility: /Lets Bridge AI Screen click, type and paste/, calendars: /Shows your day/, 'full-disk': /Reads Mail/, notifications: /Tells you when an agent needs you/ }
    const USES = { microphone: /Dictation · Meetings · Voice notes/, screen: /Computer Use · Meeting slides · Remote Screen/, accessibility: /Computer Use · Dictation · Remote Screen/ }
    for (const pn of PANES) {
      const r = row(s, pn)
      const txt = await r.innerText()
      ok(WHY[pn].test(txt) && (!USES[pn] || USES[pn].test(txt)) && /Not yet|Next/.test(txt) && await r.locator('.sp-setup-act button').count() === 1 && await r.locator('.perm-gi').count() === 1, `${pn}: its icon, name, what it's for, which features use it, not on yet, and one button`, txt)
    }
    const text = await panel.innerText()
    const note = await panel.evaluate((e) => { const n = e.querySelectorAll('.perm-screen-note'); return { n: n.length, text: n[0]?.innerText.trim() || '', next: n[0]?.nextElementSibling?.dataset.pane || null, before: n[0]?.previousElementSibling?.dataset.pane || null } })
    ok(note.n === 1 && note.text === 'Turn on Bridge AI Screen, not Bridge AI: the helper that sees and clicks.' && note.next === 'screen' && note.before === 'microphone' && !/Input Monitoring/.test(note.text), 'Bridge AI Screen said once, in one line right above its first row (not above the count or the mic), naming no permission', note)
    ok(/If macOS offers Quit & Reopen, either button is fine: only Bridge AI Screen restarts, Bridge AI starts it again by itself/.test(text), 'Quit & Reopen said plainly while Screen Recording is off')
    ok((await row(s, 'microphone').getAttribute('class')).includes('s-next') && /^Allow$/.test((await row(s, 'microphone').locator('button').innerText()).trim()) && /^Open System Settings$/.test((await row(s, 'screen').locator('button').innerText()).trim()), 'the first one left is Next; the mic says Allow (macOS asks in place), Screen Recording says where it goes')
    ok(/0 of 6 on/.test(await panel.locator('.sp-setup-count').innerText()), 'how many are on', await panel.locator('.sp-setup-count').innerText())
    await s.scrollIntoViewIfNeeded().catch(() => {}); await shot(d.p, `${tag}permissions-panel`)
    // Each turned on elsewhere (System Settings, stood in for): ticked by itself, no click here.
    await d.p.evaluate(() => { window.__perm.st.microphone = 'ok' })
    server.calendars = 'ok'
    ok(!!(await until(async () => (await row(s, 'microphone').getAttribute('data-state')) === 'ok' && (await row(s, 'calendars').getAttribute('data-state')) === 'ok', 8000, 150)), 'turned on: each row ticks by itself, the app\'s and the server\'s')
    ok(!!(await until(async () => /2 of 6 on/.test(await panel.locator('.sp-setup-count').innerText()), 4000, 100)) && /On/.test(await row(s, 'microphone').locator('.perm-tag').innerText()) && await row(s, 'microphone').locator('.sp-setup-act').count() === 0 && (await row(s, 'screen').getAttribute('class')).includes('s-next'), 'the count goes up, a ticked row says On with no button, and Next moves on', await panel.innerText())
    // Computer Use's lens: its rows first, the rest calmly below; Bridge AI Screen's button is the
    // hand-over, and the next one is asked by itself once the first is on.
    await s.locator('.perm-lens', { hasText: 'Computer Use' }).click()
    const cu = s.locator('.perm-panel[data-focus="computer-use"]')
    ok(!!(await until(() => cu.isVisible(), 6000, 100)) && /0 of 2 ready for Computer Use/.test(await cu.locator('.sp-setup-count').innerText()) && (await cu.locator(':scope > .perm-list .perm-row').evaluateAll((l) => l.map((e) => e.dataset.pane))).join() === 'screen,accessibility' && await cu.locator('details.perm-rest').count() === 1, 'a feature\'s lens: its rows first, "0 of 2 ready for Computer Use", the rest below', await cu.innerText().catch(() => ''))
    await shot(d.p, `${tag}permissions-panel-computer-use`)
    await row(cu, 'screen').locator('button', { hasText: 'Open System Settings' }).click()
    ok(!!(await until(async () => (await calls(d.p)).includes('handover:screen'), 4000, 100)) && !(await calls(d.p)).some((c) => /^ask:screen/.test(c)), 'Screen Recording\'s button: the desktop app\'s hand-over for Bridge AI Screen (never Bridge AI)', await calls(d.p))
    await d.p.evaluate(() => { window.__perm.st.screen = 'ok' })
    ok(!!(await until(async () => (await calls(d.p)).includes('handover:accessibility'), 8000, 150)), 'Screen Recording on: Accessibility asked by itself, as the hand-over goes on to the next', await calls(d.p))
    ok(!(await cu.innerText()).includes('Quit & Reopen'), 'Screen Recording on: nothing more said about Quit & Reopen')
    await d.p.evaluate(() => { window.__perm.st.accessibility = 'ok' })
    ok(!!(await until(async () => /Ready for Computer Use/.test(await cu.locator('.sp-setup-count').innerText().catch(() => '')), 8000, 150)) && await cu.locator('.perm-screen-note').count() === 0, 'both on: Ready for Computer Use, and nothing more said about Bridge AI Screen')
    await s.locator('.perm-lens', { hasText: 'All' }).click()
    // One Restart, only for what reaches Bridge AI itself after a restart (Full Disk Access).
    ok(await s.locator('.perm-restart').count() === 0, 'nothing to restart for yet: no Restart')
    server['full-disk'] = 'restart'
    ok(!!(await until(async () => await s.locator('.perm-restart').isVisible().catch(() => false), 40000, 300)), 'Full Disk Access on, which Bridge AI uses after a restart: one Restart for it')
    ok(/Full Disk Access is on\. Bridge AI starts using it after a restart/.test(await s.locator('.perm-restart').innerText()) && await s.locator('.perm-restart button').count() === 1 && await row(s, 'full-disk').locator('button', { hasText: /Restart/ }).count() === 0, 'said once, with one Restart Bridge AI button (none on the row)', await s.locator('.perm-restart').innerText())
    await s.locator('.perm-restart button', { hasText: 'Restart Bridge AI' }).click()
    ok(!!(await until(async () => (await calls(d.p)).includes('restart'), 3000, 100)) && (await d.p.evaluate(() => JSON.parse(localStorage.getItem('cc-perm-return') || 'null')?.section)) === 'permissions', 'Restart Bridge AI: the app restarts, coming back to Permissions', await calls(d.p))
    ok(d.errors.length === 0, 'no page errors', d.errors)
    await d.ctx.close()
  } catch (e) { ok(false, `panel crashed: ${String(e.message).split('\n')[0]}`) }
  try {
    // A feature's first use (askPermissions, src/permissions.js): the panel in a sheet at that
    // feature's rows, the one just picked asked at once, the rest calmly below; gone by itself once
    // all of it is on, carrying on what waited. Not Now closes it. Never in a browser tab.
    const d = await open({ list: rows(['microphone', 'accessibility', 'calendars', 'notifications']), app: { kinds: ['microphone', 'accessibility', 'notifications'] } })
    await d.p.locator('.topbar').waitFor({ timeout: 10000 })
    const firstUse = (o) => d.p.evaluate((o) => window.dispatchEvent(new CustomEvent('bridge-permissions', { detail: { feature: 'dictation', needs: ['microphone', 'accessibility'], ask: o.ask || null, then: () => { window.__then = (window.__then || 0) + 1 } } })), o)
    await firstUse({})
    const sheet = d.p.locator('.perm-sheet')
    ok(!!(await until(async () => await sheet.isVisible() && /Set Up Dictation/.test(await sheet.innerText()) && /0 of 2 ready for Dictation/.test(await sheet.innerText()), 8000, 100)), 'a feature\'s first use: the panel, opened at what it needs, with how many are ready', await sheet.innerText().catch(() => ''))
    const top = await until(async () => { const l = await sheet.locator('.perm-panel > .perm-list .perm-row').evaluateAll((r) => r.map((e) => e.dataset.pane)); return l.length === 2 && l }, 6000, 100) || []
    ok(top.join() === 'microphone,accessibility' && await sheet.locator('details.perm-rest').count() === 1 && !(await sheet.locator('details.perm-rest').evaluate((e) => e.open)), 'its rows first; the rest listed calmly below, folded', top)
    ok((await calls(d.p)).length === 0, 'opened without a pick that asks: nothing asked yet', await calls(d.p))
    await shot(d.p, `${tag}permissions-first-use`)
    await sheet.locator('button', { hasText: 'Not Now' }).click()
    ok(!!(await until(async () => !(await sheet.count()), 4000, 100)) && !(await d.p.evaluate(() => window.__then)), 'Not Now: gone, and nothing carried on')
    // Picked a setting that needs it: that one asked at once (macOS's own question).
    await firstUse({ ask: 'accessibility' })
    ok(!!(await until(async () => (await calls(d.p)).includes('ask:accessibility'), 6000, 100)), 'with the pick that needs it: that one asked at once', await calls(d.p))
    await d.p.evaluate(() => { window.__perm.st.microphone = 'ok'; window.__perm.st.accessibility = 'ok' })
    ok(!!(await until(async () => !(await sheet.count()) && (await d.p.evaluate(() => window.__then)) === 1, 10000, 150)), 'all on: it says so, goes by itself, and what waited carries on', await d.p.evaluate(() => window.__then))
    ok(d.errors.length === 0, 'no page errors', d.errors)
    await d.ctx.close()
    const tab = await open({ list: rows(['calendars']), app: null })
    await tab.p.locator('.topbar').waitFor({ timeout: 10000 })
    await tab.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-permissions', { detail: { feature: 'meetings' } })))
    await sleep(1200)
    ok(await tab.p.locator('.perm-sheet').count() === 0, 'a browser tab: no sheet (nothing of the app\'s to allow from there)')
    await tab.ctx.close()
  } catch (e) { ok(false, `first use crashed: ${String(e.message).split('\n')[0]}`) }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close().catch(() => {})
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
