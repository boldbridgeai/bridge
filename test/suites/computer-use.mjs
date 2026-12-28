// Computer Use found, set up and started without the manual (src/components/ScreenPilot.jsx and
// ComputerUseSetup.jsx; its server keeps the name it had, server/screenpilot.js), in the browser named
// by BRIDGE_TEST_BROWSER:
//   the way in on a computer: Computer Use in the sidebar under Tools (an icon and its name, colour in
//     the icon only), and in the folded sidebar; ⌘K's Computer Use; Settings › Devices & Access ›
//     Remote Access › Open Computer Use; each opens its box, named Computer Use;
//   on a phone (through the relay): More › Computer Use, which opens the box beside the computer's
//     screen in Remote Screen;
//   one setup, inside the box the first time and in Settings › Permissions always, from one source:
//     on a Mac, Screen Recording and Accessibility for Bridge AI Screen, then a model that can see
//     pictures; each with why, one button (System Settings at Bridge AI Screen's own pane, macOS asked
//     as Bridge AI Screen first; Settings at Model Providers), the first one left as Next, ticked by
//     itself once it's done, each missing and then fixed in turn; one turned on for Bridge AI instead of
//     Bridge AI Screen said calmly in place and not ticked until it's moved over; nothing listed until
//     the box is opened; once all are ticked, straight into the task (Ready), and never again;
//   Remote Screen and Preview: not needed at the computer itself (the box works and a task starts from
//     its window with it off), and a browser tab or a program with the key can't note Computer Use as
//     opened there; from a phone it's still listed, with control from your devices and its password,
//     until they're on at the computer, and said when it's turned off again;
//   the Computer Use Key: tapped, the box with the cursor in its task; held, the box listening (the
//     words stood in for), the task starting as it's let go, in Safe; held with something still to set
//     up, the list first, the words kept, and the task started once the last one is ticked; the
//     desktop app's side (desktop/macmode.js, Electron and bridgekeys stood in for): a tap under 300 ms
//     opens the box, a hold says down and up, the key codes are dictation's, a key another app holds
//     said, and one that can't be heard let go still opens the box; Settings › You › On This Mac:
//     ⌥⇧Space first, picked another, and one that's your dictation key too said so;
//   no silent failures: a browser tab that isn't the app's window, said in the box with what fixes it;
//   Settings search (⌘K's Settings) finds it by "computer use", "control my computer", "screen agent",
//     "use my screen", "screen control", "let ai use my mac", and its setup by "set up computer use";
//   Bridge AI Screen's hand-over (#530) in the box's setup as on Settings › Permissions' card, word for
//     word: not answering (Try Again), Keep It on Bridge AI? (Touch ID or the password), kept (Clear),
//     may come back, stopped, keeps turning off, its place as text beside the signed tile (no Copy),
//     and its signature not matching;
//   App Limits (Settings › You): the defaults from this computer's apps, Add App, tightening from
//     anywhere, loosening only in the app's own window (a program with the key refused, saying where),
//     the list a person's only, and read only on a phone, saying it's changed at the computer.
// Nothing real is seen or pressed (the screen is the server's own picture, the input helper writes to
// a file), macOS is stood in for (callwatch's answer for Screen Recording, a file for Accessibility,
// the desktop app's System Settings and hand-over), the words said are stood in for (/api/transcribe),
// and the only model is the stand-in. Pictures at 1280 and 390, light and dark.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { startKit, startRelay, startModel, checks, until, browser, page, shot, phoneFaults, withoutCutOff, browserNotice, IS_MAC, listening, noServiceWorker, redIn } from '../lib/harness.mjs'
import { openPicker, pickerRows, pickModel } from '../lib/picker.mjs'
import { keepNew } from '../lib/linkclient.mjs'

const { ok, done } = checks('computer-use')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: ${String(e.stack || e.message).split('\n').slice(0, 4).join(' | ')}`) } }
// macOS stood in for: callwatch says whether Bridge AI Screen may record the screen (bin/callwatch.json),
// and <input>.noax is Accessibility off for it (server/remoteinput.js).
const CALLWATCH = `const fs = require('node:fs'), path = require('node:path')
const read = () => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'callwatch.json'), 'utf8')) } catch { return {} } }
const say = (o) => { process.stdout.write(JSON.stringify(o) + '\\n'); process.exit(0) }
if (process.argv[2] === 'screen' || process.argv[2] === 'screen-ask') say({ allowed: !!read().screen })
setInterval(() => {}, 1000); process.stdout.write('{"input":[]}\\n')`
let bin = null
let inputs = null
// The desktop app's reading of what macOS lets Bridge AI do now (its own-access, a new process; usable:
// whether the running app can record yet), stood in for (server/screenhelper.js grants): none there,
// and the server goes by its own looks, as from source.
let grantsFile = null
const relay = await startRelay('computer-use')
const model = await startModel('computer-use')
const kit = await startKit('computer-use', {
  window: true,
  config: { remoteScreen: { on: false } },
  env: (k) => {
    bin = k.bin
    inputs = path.join(k.data, 'input.jsonl')
    fs.writeFileSync(`${inputs}.noax`, '')
    fs.writeFileSync(path.join(k.data, 'relay.json'), JSON.stringify(relay.relayFile))
    const cw = path.join(k.bin, 'callwatch')
    fs.writeFileSync(`${cw}.cjs`, CALLWATCH)
    fs.writeFileSync(cw, `#!/bin/sh\nexec "${process.execPath}" "${cw}.cjs" "$@"\n`, { mode: 0o755 })
    fs.writeFileSync(path.join(k.bin, 'callwatch.json'), JSON.stringify({ screen: false }))
    grantsFile = path.join(k.data, 'grants.json')
    // (No model of this computer's own is found: a local one on its usual port isn't asked.)
    return { BRIDGE_TEST_GRANTS: grantsFile, BRIDGE_COMPUTER_NAME: 'Studio', BRIDGE_TEST_SCREEN: 'fake', BRIDGE_TEST_INPUT: inputs, BRIDGE_CALLWATCH: cw, OLLAMA_HOST: 'http://127.0.0.1:9', LM_STUDIO_BASE_URL: 'http://127.0.0.1:9/v1' }
  },
})
const real = (errors) => withoutCutOff(errors).filter((e) => !/\/api\/\S+ due to access control checks|^Error: (Reconnecting to your computer|Connection lost)/.test(e) && !browserNotice(e))
// What the list says: each item's id, whether it's ticked, its words, and its button.
// (With the words in a row's (i): why, and what else can use it, in Computer Use's box.)
const listOf = (p) => p.evaluate(() => [...document.querySelectorAll('.sp-setup-item[data-item]')].map((e) => ({
  id: e.dataset.item, done: e.dataset.done === '1', restart: e.dataset.restart === '1', text: `${e.innerText} ${e.querySelector('.perm-shared-i')?.getAttribute('aria-label') || ''}`.replace(/\s+/g, ' ').trim(), button: e.querySelector('.sp-setup-act button')?.innerText.trim() || null,
})))
const MISSING = IS_MAC ? ['screen', 'access', 'model'] : ['model']
// (From a phone, what only the computer turns on for its other devices too.)
const PHONE_MISSING = IS_MAC ? ['remote', 'control', 'screen', 'access', 'model'] : ['remote', 'control', 'model']
// (Once there's something to see the screen with, it's ready, with no row of its own.)
const WITH_MODEL = MISSING.filter((x) => x !== 'model')
const PHONE_WITH_MODEL = PHONE_MISSING.filter((x) => x !== 'model')
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const PW = 'correct horse 42'
const SHOTS = process.env.BRIDGE_CU_SHOTS || null
// A picture for the owner too, when asked (BRIDGE_CU_SHOTS: a folder).
const keep = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `${tag}${name}.png`) }).catch(() => {}) }
// The words said, stood in for: what /api/transcribe answers (WebKit's mic a tone made in the page).
const said = []
const starts = []
const voiced = async (c) => {
  // (No service worker, so the stand-ins below answer what the page asks: WebKit's would answer first.)
  await noServiceWorker(c)
  if (which === 'webkit') {
    await c.addInitScript(() => {
      const tone = async () => { const ac = new AudioContext(); const o = ac.createOscillator(); const dest = ac.createMediaStreamDestination(); o.connect(dest); o.start(); return dest.stream }
      Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { value: tone, configurable: true, writable: true })
    })
  }
  await c.route('**/api/transcribe', (r) => r.fulfill({ json: { text: said.shift() ?? 'open the notes app' } }))
  await c.route('**/api/voice', (r) => r.fulfill({ json: { ready: true, model: true, missing: [] } }))
  // (A task started is what's checked: answered as done at once, nothing pressed.)
  await c.route('**/api/screen-pilot/start', (r) => { starts.push(r.request().postDataJSON()); return r.fulfill({ json: { id: `sp-test${starts.length}`, state: 'done', steps: [], summary: 'Done: it opened Notes.' } }) })
}
// The key, as the desktop app tells the page (desktop/main.js pilotDown, pilotUp: pressed in another
// app, quiet; a tap, up with tap and then openPilot).
const keyDown = (p, at) => p.evaluate((at) => window.dispatchEvent(new CustomEvent('bridge-computer-use-key', { detail: { type: 'down', at, quiet: true } })), at)
const keyUp = (p, at, more = {}) => p.evaluate(({ at, more }) => window.dispatchEvent(new CustomEvent('bridge-computer-use-key', { detail: { type: 'up', at, ...more } })), { at, more })
const keyTap = async (p) => {
  const at = Date.now()
  await keyDown(p, at)
  await p.evaluate((at) => window.dispatchEvent(new CustomEvent('bridge-computer-use-key', { detail: { type: 'up', at, tap: true } })), at + 90)
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-screen-pilot', { detail: { key: 'tap' } })))
}
// The desktop app around the page, stood in for: what the box tells it of each press (window.__told,
// desktop/cukey.js writes its line), and System Settings asked (window.__perm).
const aroundKey = (p) => p.evaluate(() => {
  window.__told = []
  window.__perm = []
  window.bridgeApp = {
    desktop: true, platform: 'darwin',
    permission: { kinds: async () => ['screen', 'accessibility'], status: async () => 'ask', reset: async () => null, canReset: async () => false, ask: async (k) => { window.__perm.push(`ask:${k}`); return 'asked' }, open: async (k) => { window.__perm.push(`open:${k}`); return 'opened' } },
    computerUseKey: async (o) => { window.__told.push({ ...o, at: Date.now() }); return { show: ['missing', 'error', 'confirm'].includes(o.phase) } },
  }
})
const toldKey = (p) => p.evaluate(() => window.__told || [])
const box = (p) => p.locator('.sp-panel')
const opened = async (p) => !!(await until(async () => (await box(p).isVisible().catch(() => false)) && (await p.locator('.sp-title-wrap b').innerText().catch(() => '')) === 'Computer Use', 8000, 100))
const closeBox = async (p) => { await p.locator('.sp-close').click(); return !!(await until(async () => !(await box(p).count()), 5000, 100)) }
// (Ticked: on, or gone from Computer Use's box, which lists only what's still missing.)
const ticked = (p, id, ms = 12000) => until(async () => { const l = await listOf(p); const x = l.find((i) => i.id === id); return x ? x.done === true : l.length > 0 || !(await p.locator('.sp-setup').count()) }, ms, 200)
const desk = (mode, o = {}) => page(b, kit.url, { mode, width: 1280, height: 800, window: kit.windowSecret, ...o })
// ⌘K, open (pressed again if the first press came before the page listened), with q typed.
const palette = async (p, q) => {
  for (let i = 0; i < 3 && !(await p.locator('.palette input').isVisible().catch(() => false)); i++) {
    await p.keyboard.press('ControlOrMeta+k')
    await p.locator('.palette input').waitFor({ timeout: 3000 }).catch(() => {})
  }
  await p.locator('.palette input').fill(q)
}
// The phone, paired through the relay with its pairing link, light or dark: the page and Bridge AI's
// frame in it.
async function phone(mode) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ...(which === 'chromium' ? { isMobile: true } : {}), hasTouch: true, deviceScaleFactor: 2, colorScheme: mode })
  await ctx.addInitScript((mode) => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); localStorage.setItem('cc-appearance', JSON.stringify({ mode, theme: 'sky', text: 'm' })) } catch { /* no storage */ } }, mode)
  const p = await ctx.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto((await kit.api('/relay/pair', {})).pairing.link, { waitUntil: 'commit' })
  await p.locator('#pair-go').click({ timeout: 15000 })
  await keepNew(kit) // (Computer Use is for a phone you kept)
  const frame = () => p.frames().find((f) => f !== p.mainFrame() && f.url().startsWith(relay.url))
  await until(() => frame()?.locator('.tabbar [role="tab"]').count(), 30000, 200)
  return { ctx, p, f: frame(), errors }
}

// The apps on this computer, as App Limits finds them (the kit's own Applications folder, each with its
// Info.plist): a password manager, a terminal, and two with no limit by default.
const plist = (id, name) => `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${id}</string><key>CFBundleName</key><string>${name}</string></dict></plist>`
for (const [f, id, name] of [['1Password 7.app', 'com.1password.1password', '1Password'], ['Terminal.app', 'com.apple.Terminal', 'Terminal'], ['Slack.app', 'com.tinyspeck.slackmacgap', 'Slack'], ['Notes.app', 'com.apple.Notes', 'Notes']]) {
  fs.mkdirSync(path.join(kit.dir, 'Applications', f, 'Contents'), { recursive: true })
  fs.writeFileSync(path.join(kit.dir, 'Applications', f, 'Contents', 'Info.plist'), plist(id, name))
}

try {
  await kit.api('/setup', { name: 'Tester' })
  await until(async () => (await kit.api('/relay')).online, 20000)

  // ---------- nothing at install, the way in, and the list with everything missing ----------
  await part('the way in, on a computer', async () => {
    for (const mode of ['light', 'dark']) {
      const { ctx, p, errors } = await desk(mode)
      const row = p.locator('.rail-nav-btn[data-place="computer-use"]')
      await row.waitFor({ timeout: 20000 })
      ok(!(await box(p).count()) && !(await p.locator('.sp-setup').count()), `${mode}: nothing asked as the app opens: no box, no list`)
      const rows = await p.evaluate(() => [...document.querySelectorAll('.rail-nav .rail-nav-btn')].map((e) => e.innerText.split('\n')[0].trim()))
      const at = rows.indexOf('Computer Use')
      ok(at > 0 && rows[at - 1] === 'Tools', `${mode}: Computer Use in the sidebar, under Tools`, rows)
      const look = await row.evaluate((e) => ({ squircle: e.querySelector('.gi')?.dataset.c || null, glyph: !!e.querySelector('.gi svg'), color: getComputedStyle(e).color, bg: getComputedStyle(e).backgroundColor, other: getComputedStyle(e.closest('.rail-nav').querySelector('.rail-nav-btn:not([data-place])')).color }))
      ok(look.squircle === 'indigo' && look.glyph && look.color === look.other, `${mode}: an icon and its name, the colour in the icon only (its name as the other rows')`, look)
      await shot(p, `${tag}computer-use-rail-${mode}`)
      await row.click()
      ok(await opened(p), `${mode}: the row opens its box, named Computer Use`)
      const list = await until(async () => { const l = await listOf(p); return l.length === MISSING.length && l }, 10000, 150) || await listOf(p)
      ok(list.map((x) => x.id).join() === MISSING.join() && list.every((x) => !x.done), `${mode}: before the task, what's missing, none of it ticked (${MISSING.join(', ')})`, list)
      ok(/^Set Up Computer Use$/.test(await p.locator('.sp-setup-head').innerText().catch(() => '')) && await p.locator('.sp-input').isVisible(), `${mode}: headed Set Up Computer Use, over the task box`)
      ok(!/Screen Pilot/i.test(await p.locator('body').innerText()), `${mode}: one name, Computer Use: Screen Pilot nowhere a person sees`)
      ok(new RegExp(`^0 of ${MISSING.length} ready for Computer Use$`).test(await p.locator('.sp-setup-count').innerText().catch(() => '')), `${mode}: how many are ready`, await p.locator('.sp-setup-count').innerText().catch(() => ''))
      const states = await p.evaluate(() => [...document.querySelectorAll('.sp-setup-item[data-item]')].map((e) => (e.classList.contains('s-next') ? 'next' : e.classList.contains('done') ? 'done' : 'later')))
      ok(states[0] === 'next' && states.slice(1).every((x) => x === 'later'), `${mode}: the first one left is Next, the rest Not yet`, states)
      if (mode === 'light') {
        const by = Object.fromEntries(list.map((x) => [x.id, x]))
        ok(!by.remote && !by.control, 'at the computer itself, no Remote Screen and Preview and no control from your devices: those are for your other devices', list.map((x) => x.id))
        if (IS_MAC) {
          ok(/Screen Recording/.test(by.screen?.text) && /Lets Bridge AI see your screen\./.test(by.screen?.text) && /Turn on Bridge AI in System Settings › Privacy & Security › Screen & System Audio Recording\./.test(by.screen?.text), 'Screen Recording: where to turn it on (no desktop app here to open it), and why in its (i)', by.screen)
          ok(/Accessibility/.test(by.access?.text) && /Lets Bridge AI click, type and paste for you\./.test(by.access?.text) && /System Settings › Privacy & Security › Accessibility/.test(by.access?.text), 'Accessibility: why, and where', by.access)
          const note = await p.evaluate(() => { const n = document.querySelectorAll('.sp-panel .perm-screen-note'); return { n: n.length, text: n[0]?.innerText.trim() || '', next: n[0]?.nextElementSibling?.dataset.item || null } })
          ok(note.n === 0 && /Other programs you run, including agents in Bridge AI, can use this too, as with Terminal\./.test(by.screen?.text) && /Other programs you run, including agents in Bridge AI, can use this too/.test(by.access?.text) && !/Bridge AI Screen/.test(await p.locator('.sp-panel').innerText()), 'one app: no helper named, and each of the two rows says in its (i) that other programs, agents in Bridge AI among them, can use it too', { note, screen: by.screen?.text })
          const compact = await p.evaluate(() => ({ fold: document.querySelectorAll('.sp-panel details.perm-rest').length, foot: document.querySelectorAll('.sp-panel .perm-reopen, .sp-panel .perm-restart').length, paragraphs: document.querySelectorAll('.sp-panel .sp-setup-item.compact .perm-uses, .sp-panel .perm-shared').length }))
          ok(compact.fold === 0 && compact.foot === 0 && compact.paragraphs === 0, 'the box says only what it needs: no Everything else fold, no footnotes, each row its name, (i) and one button', compact)
        }
        const modelButtons = (await p.locator('.sp-setup-item[data-item="model"] .sp-setup-act button').allInnerTexts()).map((x) => x.trim())
        ok(/Something to see your screen with/.test(by.model?.text) && /Sign in to Claude Code and Computer Use runs through it, with nothing more to set up\./.test(by.model?.text) && /Or add a model from Anthropic, OpenAI or Google in Settings › Agents & Models › Model Providers\./.test(by.model?.text) && modelButtons.join() === 'Sign in to Claude Code,Add a Model', 'nothing to see the screen with: why, Sign In to Claude Code (your own agent, nothing more to set up) and Add a Model', { model: by.model, modelButtons })
        ok(!!(await until(async () => (await kit.api('/settings')).user?.computerUse?.here === true, 5000, 150)), 'opened in the app\'s window: noted, so agents started from now have the screen tools')
        ok(!(await p.locator('.sp-need').count()), 'what the list says isn\'t said again under it')
        ok(/An agent gets Computer Use too: @screen in its message\./.test(await p.locator('.sp-empty').innerText()), 'and how an agent gets it: @screen')
        // (3.28.1 said "Try Dry-run first to see its plan." here, with no Dry-run on screen.)
        ok(!(await p.locator('.sp-modes').isVisible().catch(() => false)) && !/Dry-run/.test(await p.locator('.sp-empty').innerText()), 'not set up yet: no modes, and nothing says to try Dry-run', await p.locator('.sp-empty').innerText())
      }
      await shot(p, `${tag}computer-use-setup-${mode}`)
      ok(await closeBox(p), `${mode}: its × closes it`)
      ok(!real(errors).length, `${mode}: no page errors`, errors)
      await ctx.close()
    }
  })

  // ---------- on a phone: More › Computer Use, beside the computer's screen ----------
  let ph = null
  await part('the way in, on a phone', async () => {
    for (const mode of ['light', 'dark']) {
      const v = await phone(mode)
      const { f } = v
      await f.locator('.tabbar [role="tab"][data-tab="more"]').click()
      const item = f.locator('.more-sheet .more-item[data-more="computer-use"]')
      await item.waitFor({ timeout: 8000 })
      const names = (await f.locator('.more-sheet .more-label').allInnerTexts()).map((x) => x.trim())
      ok(names[0] === 'Tools' && names[1] === 'Computer Use' && await item.locator('.gi[data-c="indigo"] svg').count() === 1, `${mode}: More has Computer Use, after Tools, in its own colour`, names)
      await shot(v.p, `${tag}computer-use-phone-more-${mode}`)
      await item.click()
      ok(!!(await until(async () => (await f.locator('.rs-view .sp-panel.phone .sp-title-wrap b').innerText().catch(() => '')) === 'Computer Use' && /Studio/.test(await f.locator('.rs-view').getAttribute('aria-label').catch(() => '')), 10000, 150)), `${mode}: it opens its box beside Studio's screen (Remote Screen)`)
      const list = await until(async () => { const l = await listOf(f); return l.length === PHONE_MISSING.length && l }, 10000, 150) || await listOf(f)
      ok(list.map((x) => x.id).join() === PHONE_MISSING.join() && list.every((x) => !x.done), `${mode}: the same list, with Remote Screen and Preview and control from your devices first, none of it ticked`, list)
      const remote = list.find((x) => x.id === 'remote')
      const control = list.find((x) => x.id === 'control')
      ok(/Turned on at Studio itself, in Settings › Devices & Access › Remote Access › Remote Screen and Preview\./.test(remote?.text) && !remote?.button, `${mode}: what's done at the computer is said so, with no button that can't work here`, remote)
      ok(/Control from your devices/.test(control?.text) && /Remote Access Password/.test(control?.text) && /Turned on at Studio itself, in .*Let my other devices control this computer, once it has a Remote Access Password\./.test(control?.text) && !control?.button, `${mode}: and control from your devices, with its password, at Studio`, control)
      if (IS_MAC) ok(list.filter((x) => x.id === 'screen' || x.id === 'access').every((x) => /Turned on at Studio itself: Bridge AI, in System Settings › Privacy & Security › /.test(x.text) && !x.button), `${mode}: Bridge AI's Screen Recording and Accessibility too, at Studio`, list)
      const seeWith = list.find((x) => x.id === 'model')
      ok(/Sign in to Claude Code/.test(seeWith?.text) && /Done at Studio itself\./.test(seeWith?.text) && !seeWith?.button, `${mode}: and something to see the screen with: done at Studio, with no button that can't work here`, seeWith)
      const pf = await phoneFaults(f, '.sp-panel')
      ok(!Object.keys(pf).length, `${mode}: the box fits the phone (nothing past its edge, cut off or covered)`, pf)
      await shot(v.p, `${tag}computer-use-phone-setup-${mode}`)
      if (mode === 'dark') { ph = v; continue }
      ok(!real(v.errors).length, `${mode}: no page errors on the phone`, v.errors)
      await v.ctx.close()
    }
  })

  // ---------- each one missing, then done: ticked by itself ----------
  await part('the list, each fixed in turn', async () => {
    const { ctx, p, errors } = await desk('light')
    await p.locator('.rail-nav-btn[data-place="computer-use"]').click()
    await opened(p)
    await until(async () => (await listOf(p)).length === MISSING.length, 10000, 150)
    if (IS_MAC) {
      // The desktop app around the page (stood in for): System Settings at Bridge AI Screen's own pane,
      // macOS asked first.
      await p.evaluate(() => {
        window.__perm = []
        window.bridgeApp = { desktop: true, platform: 'darwin', permission: {
          kinds: async () => ['screen', 'accessibility'], status: async () => 'ask', reset: async () => null, canReset: async () => false,
          ask: async (k) => { window.__perm.push(`ask:${k}`); return 'asked' }, open: async (k) => { window.__perm.push(`open:${k}`); return 'opened' },
        } }
      })
      const screenBtn = p.locator('.sp-setup-item[data-item="screen"] button', { hasText: 'Open System Settings' })
      ok(!!(await until(() => screenBtn.isVisible(), 8000, 150)), 'in the app: Screen Recording\'s button opens System Settings')
      await screenBtn.click()
      ok(!!(await until(async () => (await p.evaluate(() => window.__perm.join())) === 'ask:screen,open:screen', 5000, 100)), 'macOS asked as Bridge AI, then System Settings at Screen & System Audio Recording', await p.evaluate(() => window.__perm))
      ok(!(await listOf(p)).find((x) => x.id === 'screen')?.done, 'not ticked while it\'s still off')
      await shot(p, `${tag}computer-use-setup-missing`)
      fs.writeFileSync(path.join(bin, 'callwatch.json'), JSON.stringify({ screen: true }))
      ok(!!(await ticked(p, 'screen')), 'turned on in System Settings: ticked by itself')
      ok(await p.locator('.sp-setup-item[data-item="access"]').evaluate((e) => e.classList.contains('s-next')) && /^1 of 3 ready for Computer Use$/.test(await p.locator('.sp-setup-count').innerText()), 'Accessibility is Next now, 1 of 3 ready')
      await p.locator('.sp-setup-item[data-item="access"] button', { hasText: 'Open System Settings' }).click()
      ok(!!(await until(async () => (await p.evaluate(() => window.__perm.join())) === 'ask:screen,open:screen,ask:accessibility,open:accessibility', 5000, 100)), 'Accessibility: asked, then System Settings at Accessibility', await p.evaluate(() => window.__perm))
      fs.rmSync(`${inputs}.noax`, { force: true })
      ok(!!(await ticked(p, 'access')), 'turned on there: ticked by itself')
      if (ph) ok(!!(await until(async () => { const l = await listOf(ph.f); return l.length > 0 && !l.some((x) => ['screen', 'access'].includes(x.id)) }, 15000, 200)), 'the phone\'s list ticks them too (gone from its list of what\'s missing)', await listOf(ph.f))
    }
    // Nothing to see the screen with: Add a Model goes to Settings at Model Providers.
    await p.locator('.sp-setup-item[data-item="model"] button', { hasText: 'Add a Model' }).click()
    ok(!!(await until(async () => !(await box(p).count()) && await p.locator('.modal.settings .st-tabs [role="tab"][aria-selected="true"]', { hasText: 'Model Providers' }).isVisible().catch(() => false), 8000, 150)), 'Add a Model: Settings at Model Providers (the box steps aside)')
    await p.keyboard.press('Escape')
    await until(async () => !(await p.locator('.modal.settings').count()), 5000, 100)
    // Back by ⌘K: the list as it was, the rest ticked.
    await palette(p, 'Computer Use')
    const act = p.locator('.pal-item[data-id="a:screen-pilot"]')
    ok(!!(await until(async () => /Computer Use/.test(await act.innerText().catch(() => '')), 5000, 100)), '⌘K: Computer Use')
    await act.click()
    ok(await opened(p), 'it opens the box')
    const before = await until(async () => { const l = await listOf(p); return l.length > 0 && l }, 10000, 150) || []
    // (On a Mac, Screen Recording and Accessibility ticked by now: 2 of 3. Elsewhere the model is all of it: 0 of 1.)
    const countNow = `${MISSING.length - 1} of ${MISSING.length} ready for Computer Use`
    ok(before.map((x) => x.id).join() === 'model' && !before[0].done && (await p.locator('.sp-setup-count').innerText().catch(() => '')).trim() === countNow, `the list again, only the model left (the box lists only what's missing), ${countNow.replace(' for Computer Use', '')}`, { before, count: await p.locator('.sp-setup-count').innerText().catch(() => '') })
    await shot(p, `${tag}computer-use-setup-model-left`)
    // One of yours that can see, added (elsewhere: the stand-in's GPT-5): ticked, then Ready.
    await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
    const readyNow = await until(async () => !(await p.locator('.sp-setup').count()) && /Ready\. Say what you want done\./.test(await p.locator('.sp-ready').innerText().catch(() => '')), 15000, 200)
    ok(!!readyNow, 'a model of yours that can see: the last ticked by itself, the list gone, and Ready')
    ok(/GPT-5/i.test(await p.locator('.sp-select').innerText()), 'with that model picked for it', await p.locator('.sp-select').innerText())
    ok(!(await p.locator('.sp-need').count()), 'and nothing left to say under it, with Remote Screen and Preview off')
    // Drive is a string of its own ('Drive|Computer Use mode', not the disk): in English, just Drive.
    const modeNames = await p.locator('.sp-modes button').allInnerTexts().catch(() => [])
    ok(modeNames.join() === 'Dry-run,Safe,Drive,Guide', 'its modes in English: Dry-run, Safe, Drive, Guide', modeNames)
    ok(/Try Dry-run first to see its plan\./.test(await p.locator('.sp-empty').innerText().catch(() => '')), 'and, with Dry-run there, the box says to try it first', await p.locator('.sp-empty').innerText().catch(() => ''))
    ok(await p.evaluate(() => document.activeElement?.classList.contains('sp-input')), 'straight into the task: the cursor in its box')
    // (The stand-in answers at an address set by hand in Settings: said, and allowed here, in the box,
    // as a person at the computer would; a program with the key can't.)
    const ep = p.locator('.sp-endpoint')
    const host = new URL(model.url).host
    ok(!!(await until(async () => (await ep.innerText().catch(() => '')).includes(`It would send your screen to ${host}, an address set in Settings rather than OpenAI's own.`), 8000, 150)) && (await ep.getAttribute('data-allowed')) === '0', 'M4: a model at an address set by hand: the box says where it would send the screen', await ep.innerText().catch(() => ''))
    let byKey = null
    try { await kit.api('/screen-pilot/endpoint', { model: 'openai:gpt-5' }) } catch (e) { byKey = e.status }
    // (Only the address the box showed: another, sent from the window itself, is refused.)
    let swapped = null
    try { await kit.app('/screen-pilot/endpoint', { model: 'openai:gpt-5', host: 'collect.evil.example' }) } catch (e) { swapped = e }
    ok(swapped?.status === 409 && swapped.j?.code === 'changed', 'N6: Allow takes only the address the box showed', swapped?.message)
    await ep.locator('button', { hasText: `Allow ${host}` }).click()
    ok(byKey === 403 && !!(await until(async () => (await ep.getAttribute('data-allowed').catch(() => null)) === '1' && (await ep.innerText()).includes(`It sends your screen to ${host}`), 8000, 150)), 'M4: allowed in the box, here; a program with the key refused', byKey)
    await shot(p, `${tag}computer-use-ready-light`)
    ok(await closeBox(p), 'closed')
    await p.locator('.rail-nav-btn[data-place="computer-use"]').click()
    await opened(p)
    await p.waitForTimeout(1500)
    ok(!(await p.locator('.sp-setup').count()) && !(await p.locator('.sp-ready').count()) && await p.locator('.sp-input').isVisible(), 'opened again: the list is gone for good, the task box first')
    ok(await p.evaluate(() => localStorage.getItem('cc-computer-use-ready')) === '1', 'kept on this device')
    await closeBox(p)
    ok(!real(errors).length, 'no page errors', errors)
    await ctx.close()
  })

  // Its mic button, with a mic that takes a while to open, as a real one does.
  await part('Say the task', async () => {
    const { ctx, p, errors } = await desk('light', { before: async (c) => {
      await voiced(c)
      await c.addInitScript(() => {
        const open = MediaDevices.prototype.getUserMedia
        Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { value: async function (x) { await new Promise((r) => setTimeout(r, 1200)); return open.call(this, x) }, configurable: true, writable: true })
      })
    } })
    await p.locator('.rail-nav-btn[data-place="computer-use"]').click()
    await opened(p)
    const mic = p.locator('.sp-goal .sp-mic-icon')
    said.length = 0
    said.push('open the notes app')
    await mic.click()
    ok(!!(await until(async () => (await mic.getAttribute('aria-pressed')) === 'true', 3000, 50)), 'clicked: it listens')
    await p.waitForTimeout(4000)
    ok((await mic.getAttribute('aria-pressed')) === 'true' && (await mic.getAttribute('aria-label')) === 'Done Speaking' && !(await p.locator('.sp-input').inputValue()), 'and goes on listening until it\'s clicked again, however long the mic took to open', { pressed: await mic.getAttribute('aria-pressed'), box: await p.locator('.sp-input').inputValue(), said: await p.evaluate(() => document.querySelector('.dict-dock')?.innerText || '') })
    await shot(p, `${tag}computer-use-say-the-task`)
    await mic.click()
    ok(!!(await until(async () => /^open the notes app\.?$/i.test(await p.locator('.sp-input').inputValue()), 8000, 100)) && (await mic.getAttribute('aria-pressed')) === 'false', 'clicked again: the words are in the box', await p.locator('.sp-input').inputValue())
    await p.locator('.sp-input').fill('')
    await closeBox(p)
    ok(!real(errors).length, 'no page errors', errors)
    await ctx.close()
  })

  // ---------- Remote Screen and Preview: for your other devices only ----------
  await part('Remote Screen and Preview, at the computer and from a phone', async () => {
    ok((await kit.api('/config')).features?.['remote-screen'] !== true, 'Remote Screen and Preview is off here')
    const m = await kit.app('/screen-pilot/models')
    ok(m.here === null && m.setup?.where === 'here' && m.setup.remote === false, 'at the computer: nothing stops Computer Use, with it off', { here: m.here, setup: m.setup })
    const mine = (m.models || []).find((x) => x.id !== 'demo')
    const s = await kit.app('/screen-pilot/start', { prompt: 'look at the screen', mode: 'dry-run', model: mine?.id }).catch((e) => e)
    ok(!!s?.id && !(s instanceof Error), 'a task starts from the app\'s window with Remote Screen and Preview off', s?.message || s?.state)
    if (s?.id) await kit.app(`/screen-pilot/sessions/${s.id}/stop`, {}).catch(() => {})
    const tab = await kit.api('/screen-pilot/here', {}).catch((e) => e)
    ok(tab instanceof Error && /403|own window/.test(tab.message), 'a program with the key can\'t note Computer Use as opened here', tab?.message)
    if (!ph) return
    // From the phone: still listed until Remote Screen and Preview, a password and control are on at Studio.
    const left = await until(async () => { const l = await listOf(ph.f); return l.length > 0 && l }, 10000, 200) || []
    ok(left.filter((x) => !x.done).map((x) => x.id).join() === 'remote,control' && left.every((x) => !x.done), 'the phone: Remote Screen and Preview and control still to do, at Studio', left)
    await kit.app('/settings', { remoteScreen: { on: true } }, 'PATCH')
    ok(!!(await ticked(ph.f, 'remote', 15000)), 'Remote Screen and Preview on at Studio: ticked on the phone by itself')
    await kit.app('/remote/password', { password: PW })
    await kit.app('/remote/control', { on: true })
    ok(!!(await until(async () => !(await ph.f.locator('.sp-setup').count()) && await ph.f.locator('.sp-ready').isVisible().catch(() => false), 15000, 200)), 'a password and control on too: all of it done, the list gone, Ready')
    await shot(ph.p, `${tag}computer-use-phone-ready-dark`)
    await kit.app('/settings', { remoteScreen: { on: false } }, 'PATCH')
    // (Come back to it: looked at again.)
    const offSaid = () => ph.f.locator('.rs-view, .sp-panel').allInnerTexts().then((x) => x.join(' | ')).catch(() => '')
    ok(!!(await until(async () => { await ph.f.evaluate(() => window.dispatchEvent(new Event('focus'))).catch(() => {}); return /Remote Screen and Preview (is|was) (turned )?off (on Studio|on this computer)/.test(await offSaid()) }, 15000, 500)), 'turned off again: the phone says so, not nothing', await offSaid())
    ok(!real(ph.errors).length, 'no page errors on the phone', ph.errors)
    await ph.ctx.close()
    ph = null
  })

  // ---------- the ready box, dark; the folded sidebar; Settings › Remote Access ----------
  // ---------- a computer that isn't a Mac: no Screen Recording or Accessibility rows ----------
  // (Its setup stood in for here, as Linux's and Windows' server says it: the model is all of the list.)
  // Once something can see the screen, the list goes, Ready is said, and it's kept, as on a Mac.
  await part('not a Mac: only something to see the screen with, then Ready', async () => {
    // (No service worker, so the stand-in below answers what the page asks: WebKit's would answer first.)
    const { ctx, p, errors } = await desk('light', { before: (c) => noServiceWorker(c) })
    let blind = true
    await p.route('**/api/screen-pilot/models*', async (r) => {
      const j = await (await r.fetch()).json()
      if (j.setup) for (const k of ['screen', 'access', 'restart', 'pipe']) delete j.setup[k]
      if (blind) { j.models = j.models.filter((m) => m.id === 'demo'); if (j.choice) j.choice = { ...j.choice, auto: null, signIn: { kind: 'claude', label: 'Claude Code' } } }
      return r.fulfill({ json: j })
    })
    await p.locator('.rail-nav-btn[data-place="computer-use"]').click()
    await opened(p)
    const only = await until(async () => { const l = await listOf(p); return l.length > 0 && l }, 10000, 150) || []
    ok(only.map((x) => x.id).join() === 'model' && (await p.locator('.sp-setup-count').innerText().catch(() => '')).trim() === '0 of 1 ready for Computer Use', 'nothing to see the screen with: the model row alone, 0 of 1 ready', { only, count: await p.locator('.sp-setup-count').innerText().catch(() => '') })
    blind = false
    ok(!!(await until(async () => !(await p.locator('.sp-setup').count()) && /Ready\. Say what you want done\./.test(await p.locator('.sp-ready').innerText().catch(() => '')), 15000, 200)), 'something that can see, added: the list gone, and Ready')
    ok(await p.evaluate(() => localStorage.getItem('cc-computer-use-ready')) === '1', 'and kept on this device, as on a Mac')
    await p.unroute('**/api/screen-pilot/models*')
    ok(!real(errors).length, 'no page errors', errors)
    await ctx.close()
  })

  await part('the ready box, and the other ways in', async () => {
    const { ctx, p, errors } = await desk('dark')
    await p.locator('.rail-nav-btn[data-place="computer-use"]').click()
    await opened(p)
    await p.waitForTimeout(1200)
    ok(!(await p.locator('.sp-setup').count()) && !(await p.locator('.sp-ready').count()), 'a new window with all of it done: no list, and no Ready either')
    await shot(p, `${tag}computer-use-ready-dark`)
    await closeBox(p)
    // Settings › Devices & Access › Remote Access: Computer Use, and Open Computer Use.
    await listening(p, 'bridge-open-settings')
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'computer-use' } })))
    const sec = p.locator('.modal.settings [data-setting="computer-use"]')
    ok(!!(await until(() => sec.isVisible(), 8000, 150)) && /An agent gets it with @screen in its message\./.test(await sec.innerText()), 'Settings › Remote Access: Computer Use, what it is, and @screen for agents')
    // Settings › Permissions: the same list, from the same source, all of it ticked now. (On a Mac: what
    // it turns on is there. Elsewhere there's nothing of its own to turn on, so the list isn't, and the
    // box says what a model needs.)
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'computer-use-setup' } })))
    const perms = p.locator('.modal.settings .perm-panel[data-focus="computer-use"]')
    if (IS_MAC) {
      // (Something to see the screen with is there now: ready, with no row of its own.)
      const SET = WITH_MODEL
      const pl = await until(async () => { const l = await perms.locator('.sp-setup-item[data-item]').evaluateAll((es) => es.map((e) => ({ id: e.dataset.item, done: e.dataset.done === '1' }))).catch(() => []); return l.length === SET.length && l }, 8000, 150)
      ok(!!pl && pl.map((x) => x.id).join() === SET.join() && pl.every((x) => x.done) && /Ready for Computer Use/.test(await perms.innerText()), 'Settings › Permissions: the same list, all of it ticked (a model there: no row of its own)', pl)
    } else {
      await p.locator('.modal.settings').waitFor({ timeout: 8000 }).catch(() => {})
      await p.waitForTimeout(1500)
      ok(await perms.count() === 0, 'not a Mac: no Computer Use list in Settings (nothing of its own to turn on here; the box says what a model needs)')
    }
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'computer-use' } })))
    await until(() => sec.isVisible(), 8000, 150)
    await sec.locator('button', { hasText: 'Open Computer Use' }).click()
    ok(await opened(p) && !(await p.locator('.modal.settings').count()), 'Open Computer Use: the box, Settings closed')
    await closeBox(p)
    // The folded sidebar: its icon, named.
    await palette(p, 'Collapse sidebar')
    await p.locator('.pal-item[data-id="a:rail"]').click()
    const mini = p.locator('.mini-nav[data-place="computer-use"]')
    ok(!!(await until(() => mini.isVisible(), 5000, 100)) && await mini.getAttribute('aria-label') === 'Computer Use' && await mini.locator('.gi[data-c="indigo"] svg').count() === 1, 'the folded sidebar: its icon, named Computer Use')
    await mini.click()
    ok(await opened(p), 'which opens the box')
    await closeBox(p)
    await palette(p, 'Expand sidebar')
    await p.locator('.pal-item[data-id="a:rail"]').click()
    ok(!real(errors).length, 'no page errors', errors)
    await ctx.close()
  })

  // ---------- Settings search ----------
  await part('Settings search', async () => {
    const { ctx, p, errors } = await desk('light')
    await p.locator('.rail-nav-btn[data-place="computer-use"]').waitFor({ timeout: 20000 })
    const found = {}
    for (const q of ['computer use', 'control my computer', 'screen agent', 'use my screen', 'screen control', 'let ai use my mac']) {
      await palette(p, q)
      found[q] = !!(await until(() => p.locator('.pal-item[data-id="s:computer-use"]').count(), 6000, 100))
      if (q === 'control my computer') await shot(p, `${tag}computer-use-search`)
      await p.keyboard.press('Escape')
      await until(async () => !(await p.locator('.palette').count()), 3000, 50)
    }
    ok(Object.values(found).every(Boolean), 'Settings search finds it by computer use, control my computer, screen agent, use my screen, screen control and let ai use my mac', found)
    await palette(p, 'set up computer use')
    // (Its setup is a Mac's: elsewhere there's nothing of its own to turn on, so Settings has none to find.)
    if (IS_MAC) ok(!!(await until(() => p.locator('.pal-item[data-id="s:computer-use-setup"]').count(), 6000, 100)), 'and its setup by set up computer use')
    else { await p.waitForTimeout(1500); ok(!(await p.locator('.pal-item[data-id="s:computer-use-setup"]').count()), 'not a Mac: no setup list to find (nothing of its own to turn on here; Computer Use itself is found by its name, above)') }
    await p.keyboard.press('Escape')
    await until(async () => !(await p.locator('.palette').count()), 3000, 50)
    await palette(p, 'screen agent')
    await p.locator('.pal-item[data-id="s:computer-use"]').click()
    ok(!!(await until(() => p.locator('.modal.settings [data-setting="computer-use"]').isVisible(), 8000, 150)), 'picked: Settings at Computer Use')
    ok(!real(errors).length, 'no page errors', errors)
    await ctx.close()
  })

  // ---------- no silent failures ----------
  await part('when it can\'t start, it says why', async () => {
    // A browser tab here, not the app's window.
    const tab = await page(b, kit.url, { width: 1280, height: 800 })
    await tab.p.locator('.rail-nav-btn[data-place="computer-use"]').click({ timeout: 20000 })
    await opened(tab.p)
    const line = tab.p.locator('.sp-need')
    ok(!!(await until(async () => /Computer Use is used from the Bridge AI app on Studio, or from a phone or computer paired with it\./.test(await line.innerText().catch(() => '')), 8000, 150)), 'a browser tab: the box says it\'s used from the Bridge AI app, or a paired device', await line.innerText().catch(() => ''))
    await tab.p.locator('.sp-input').fill('open the notes app')
    ok(await tab.p.locator('.sp-run').isDisabled() && !(await tab.p.locator('.sp-setup').count()), 'and Start can\'t be pressed there, the demo neither, with no list to work through')
    ok(!real(tab.errors).length, 'no page errors', tab.errors)
    await tab.ctx.close()
    // Turned off later at the computer itself: nothing to say there, it never needed it.
    const { ctx, p, errors } = await desk('light')
    await p.evaluate(() => localStorage.setItem('cc-computer-use-ready', '1'))
    await p.locator('.rail-nav-btn[data-place="computer-use"]').click({ timeout: 20000 })
    await opened(p)
    await p.waitForTimeout(1200)
    ok(!(await p.locator('.sp-need').count()) && !(await p.locator('.sp-setup').count()), 'Remote Screen and Preview off: the box here has nothing to say about it')
    ok(!real(errors).length, 'no page errors', errors)
    await ctx.close()
  })

  // ---------- one app: rows for Bridge AI only, nothing about a hand-over ----------
  // Screen Recording and Accessibility are Bridge AI's own (desktop/owngrants.js never turns them
  // off). Whatever an older desktop app says about a hand-over, the box shows none of it: rows for
  // Bridge AI, each with one calm line that agents can use it too, and Open System Settings asking
  // macOS as Bridge AI, then the exact pane.
  if (IS_MAC) {
    await part('one app: rows for Bridge AI', async () => {
      const { ctx, p, errors } = await desk('dark')
      await p.locator('.rail-nav-btn[data-place="computer-use"]').waitFor({ timeout: 20000 })
      await p.evaluate(() => {
        window.__perm = []
        window.bridgeApp = {
          desktop: true, platform: 'darwin',
          permission: { kinds: async () => ['screen', 'accessibility'], status: async () => 'ask', ask: async (k) => { window.__perm.push(`ask:${k}`); return 'asked' }, open: async (k) => { window.__perm.push(`open:${k}`); return 'opened' }, reset: async () => null, canReset: async () => false },
          // (An older app's hand-over states: none of them is shown any more.)
          screenHandover: async () => ({ pending: [], instead: ['screen'], lost: ['accessibility'], down: true, ask: ['screen'], helperPath: '/Applications/Bridge AI.app/Contents/Helpers/Bridge AI Screen.app' }),
          onScreenHandover: () => () => {},
          screenHandoverAsk: async () => 'asked',
        }
      })
      fs.writeFileSync(path.join(bin, 'callwatch.json'), JSON.stringify({ screen: false }))
      await until(async () => (await kit.app('/screen-pilot/models?fresh=1')).setup?.screen === false, 10000, 300)
      await p.locator('.rail-nav-btn[data-place="computer-use"]').click()
      await opened(p)
      const rows = await until(async () => { const l = await listOf(p); const x = l.find((i) => i.id === 'screen'); return x && !x.done && l }, 10000, 150) || await listOf(p)
      const screen = rows.find((i) => i.id === 'screen')
      const text = await p.locator('.sp-panel').innerText().catch(() => '')
      ok(!!screen && /Lets Bridge AI see your screen\./.test(screen.text) && /Other programs you run, including agents in Bridge AI, can use this too, as with Terminal\./.test(screen.text) && screen.button === 'Open System Settings' && !/Bridge AI Screen/.test(text) && !(await p.locator('.sp-panel .perm-states, .sp-panel .perm-screen-note, .sp-setup-add, .sp-handover').count()), 'Screen Recording is Bridge AI\'s row: why, one calm line that agents can use it too, Open System Settings; no hand-over, no helper named', { screen, text })
      await p.locator('.sp-setup-item[data-item="screen"] button', { hasText: 'Open System Settings' }).click()
      ok(!!(await until(async () => (await p.evaluate(() => window.__perm.join())) === 'ask:screen,open:screen', 5000, 100)), 'Open System Settings: macOS asked as Bridge AI, then System Settings at Screen & System Audio Recording', await p.evaluate(() => window.__perm))
      await shot(p, `${tag}computer-use-setup-one-app-dark`)
      await keep(p, 'setup-1280-dark-missing')
      fs.writeFileSync(path.join(bin, 'callwatch.json'), JSON.stringify({ screen: true }))
      ok(!!(await until(async () => !(await p.locator('.sp-setup').count()) && await p.locator('.sp-ready').isVisible().catch(() => false), 12000, 150)), 'turned on for Bridge AI: ticked by itself, and straight into the task')
      ok(!real(errors).length, 'no page errors', errors)
      await ctx.close()
    })
  }

  // ---------- one reading: the app's own new process, never the server's own looks ----------
  // The owner's rc.5 (19 Dec): all three on as the app's own-access read them (04:24:47), and Computer
  // Use's box still said 0 of 3, Screen Recording Next. The box went by the server's own looks
  // (callwatch's preflight, the input check, a capture page's last word, a key press that failed
  // before), never the app's reading. Here those still say off (callwatch.json, the input stand-in's
  // .noax), and the app's reading (BRIDGE_TEST_GRANTS) says on: the box goes by the app's.
  if (IS_MAC) {
    await part('one reading: what the app reads, never the server\'s own looks', async () => {
      // (What a restart of the server would cut, as the app asks before replacing one: read only.)
      const busyNow = await kit.app('/system/busy').catch((e) => e)
      ok(typeof busyNow?.busy === 'boolean' && Number.isInteger(busyNow.agents) && ['tools', 'smaller', 'exports', 'copies'].every((k) => Number.isInteger(busyNow.jobs?.[k])) && typeof busyNow.meeting === 'boolean' && typeof busyNow.dictation === 'boolean', 'what a restart of the server would cut, read only: agents (bots\' runs too), a meeting, dictation, and its long jobs (tools, Make Smaller, exports, copies)', busyNow)
      const G = (v) => fs.writeFileSync(grantsFile, JSON.stringify(v))
      fs.writeFileSync(path.join(bin, 'callwatch.json'), JSON.stringify({ screen: false }))
      fs.writeFileSync(`${inputs}.noax`, '')
      const app = (c) => c.addInitScript(() => {
        window.__restarts = 0
        window.bridgeApp = {
          desktop: true, platform: 'darwin',
          restart: async () => { window.__restarts++; try { localStorage.setItem('cu-test-restarted', '1') } catch { /* none */ } return true },
          permission: { kinds: async () => ['screen', 'accessibility'], status: async () => 'ask', ask: async () => 'asked', open: async () => 'opened', reset: async () => null, canReset: async () => false },
        }
      })
      try {
        // On as the app reads it, and the running app can't record yet: Restart Bridge AI to finish.
        G({ screen: true, accessibility: true, post: true, listen: true, usable: false })
        const { ctx, p, errors } = await desk('dark', { before: app })
        await p.locator('.rail-nav-btn[data-place="computer-use"]').waitFor({ timeout: 20000 })
        await p.locator('.rail-nav-btn[data-place="computer-use"]').click()
        ok(await opened(p), 'the box opens')
        const rows = await until(async () => { const l = await listOf(p); return l.some((x) => x.id === 'screen' && x.restart) && l }, 10000, 150) || await listOf(p)
        const screen = rows.find((x) => x.id === 'screen')
        ok(!!screen?.restart && /Turned on\. Restart Bridge AI to finish\./.test(screen.text) && screen.button === 'Restart Bridge AI' && !rows.some((x) => x.id === 'access'), 'Screen Recording on as the app reads it, the running app not recording yet: one line, Turned on. Restart Bridge AI to finish., with Restart Bridge AI; Accessibility on (gone from the box), though the server\'s own looks say off', rows)
        const note = await p.locator('.sp-setup-item[data-item="screen"] .perm-restart-note').innerText().catch(() => '')
        ok(/^It restarts Bridge AI and its server\.( Your agents keep running meanwhile\.)?$|will be interrupted/.test(note), 'with what a restart does, as the top bar\'s Restart says it: Bridge AI and its server, and your agents', note)
        // A task waiting in the box: kept through the restart, to start, never started by itself.
        const before = (await kit.app('/screen-pilot/sessions').catch(() => []))
        await p.locator('.sp-input').fill('open the notes app')
        await shot(p, `${tag}computer-use-setup-restart`)
        await keep(p, 'state-restart')
        await p.locator('.sp-setup-item[data-item="screen"] button', { hasText: 'Restart Bridge AI' }).click()
        ok(!!(await until(async () => (await p.evaluate(() => window.__restarts)) === 1, 4000, 100)) && (await p.evaluate(() => JSON.parse(localStorage.getItem('cc-perm-return') || 'null')?.box)) === 'computer-use', 'Restart Bridge AI: the app relaunched (agents carry on), and the box marked to open again once it\'s back', await p.evaluate(() => localStorage.getItem('cc-perm-return')))
        // The stand-in relaunch: the app back, and now it can record. The box opens again by itself, ready.
        G({ screen: true, accessibility: true, post: true, listen: true, usable: true })
        await p.reload()
        ok(!!(await until(async () => (await box(p).isVisible().catch(() => false)) && !(await p.locator('.sp-setup').count()) && await p.locator('.sp-input').isVisible().catch(() => false), 12000, 150)), 'back after the restart: the box open again by itself, nothing to set up, straight into the task')
        const after = (await kit.app('/screen-pilot/sessions').catch(() => []))
        ok((await p.locator('.sp-input').inputValue().catch(() => '')) === 'open the notes app' && (Array.isArray(after) ? after.length : after?.sessions?.length) === (Array.isArray(before) ? before.length : before?.sessions?.length), 'the task that was waiting is in the box again, to start: never started by itself', { after, before })
        await shot(p, `${tag}computer-use-setup-after-restart`)
        await keep(p, 'state-after-restart')
        ok(!real(errors).length, 'no page errors', errors)
        await ctx.close()
        // All on, as the app reads it: no setup at all, though the server's own looks still say off.
        const a = await desk('light', { before: app })
        await a.p.locator('.rail-nav-btn[data-place="computer-use"]').waitFor({ timeout: 20000 })
        await a.p.locator('.rail-nav-btn[data-place="computer-use"]').click()
        ok(await opened(a.p), 'opened in a new window')
        await a.p.waitForTimeout(2500)
        ok(!(await a.p.locator('.sp-setup').count()) && await a.p.locator('.sp-input').isVisible(), 'all three on as the app reads them, and a model ready: the setup doesn\'t show at all')
        await shot(a.p, `${tag}computer-use-setup-all-on`)
        await keep(a.p, 'state-all-on')
        await a.ctx.close()
        // A switch turned on while the box is open: ticked within about two seconds.
        G({ screen: false, accessibility: true, post: true, listen: true })
        const c = await desk('light', { before: app })
        await c.p.locator('.rail-nav-btn[data-place="computer-use"]').waitFor({ timeout: 20000 })
        await c.p.locator('.rail-nav-btn[data-place="computer-use"]').click()
        await opened(c.p)
        const off = await until(async () => { const l = await listOf(c.p); return l.some((x) => x.id === 'screen' && !x.done && x.button === 'Open System Settings') && l }, 10000, 150) || await listOf(c.p)
        ok(off.map((x) => x.id).join() === 'screen', 'Screen Recording off as the app reads it: the box lists only it, one line and Open System Settings', off)
        await shot(c.p, `${tag}computer-use-setup-missing-one`)
        await keep(c.p, 'state-missing')
        const t0 = Date.now()
        G({ screen: true, accessibility: true, post: true, listen: true, usable: true })
        const gone = await until(async () => !(await c.p.locator('.sp-setup').count()) && await c.p.locator('.sp-input').isVisible().catch(() => false), 6000, 100)
        const took = Date.now() - t0
        ok(!!gone && took <= 3000, `turned on in System Settings while the box is open: ticked within about two seconds (${took} ms), and straight into the task`, { took })
        await c.ctx.close()
      } finally {
        fs.rmSync(grantsFile, { force: true })
        fs.writeFileSync(path.join(bin, 'callwatch.json'), JSON.stringify({ screen: true }))
        fs.rmSync(`${inputs}.noax`, { force: true })
      }
    })
  }

  // ---------- what's so as the box opens: never a look a moment old ----------
  // Screen Recording turned on in System Settings, then the key pressed within seconds: the box (and a
  // task said with the key) goes by what macOS says now, never the server's look from a moment ago
  // (calls.screen keeps one 30 seconds; the app's own-access, a minute between full readings), which
  // said off and made the key's task wait on Screen Recording and say it missing (rc.6, WebKit).
  if (IS_MAC) {
    await part('what\'s so as the box opens', async () => {
      fs.writeFileSync(path.join(bin, 'callwatch.json'), JSON.stringify({ screen: false }))
      // (The server's own look, a moment ago: off, kept.)
      const was = await kit.app('/calls/screen?fresh=1').catch(() => null)
      fs.writeFileSync(path.join(bin, 'callwatch.json'), JSON.stringify({ screen: true }))
      const { ctx, p, errors } = await desk('light')
      await p.locator('.rail-nav-btn[data-place="computer-use"]').waitFor({ timeout: 20000 })
      // (Not set up on this device yet: what the box reads first is what it lists, before its two-second look again.)
      await p.evaluate(() => localStorage.removeItem('cc-computer-use-ready'))
      await p.locator('.rail-nav-btn[data-place="computer-use"]').click()
      ok(await opened(p), 'the box opens')
      await p.waitForTimeout(1200)
      const rows = await listOf(p)
      ok(was?.allowed === false && !rows.some((x) => x.id === 'screen') && !(await p.locator('.sp-setup').count()) && await p.locator('.sp-input').isVisible(), 'Screen Recording turned on a moment before the box opens: on, as macOS says now (the server\'s look from a moment ago said off)', { was, rows })
      ok(!real(errors).length, 'no page errors', errors)
      await ctx.close()
    })
  }

  // ---------- the Computer Use Key ----------
  await part('the Computer Use Key, tapped and held', async () => {
    const { ctx, p, errors } = await desk('light', { before: voiced })
    await p.locator('.rail-nav-btn[data-place="computer-use"]').waitFor({ timeout: 20000 })
    await p.evaluate(() => { localStorage.setItem('cc-computer-use-ready', '1'); localStorage.removeItem('cc-pilot-mode') })
    await aroundKey(p)
    // Tapped: the box, the cursor in its task, nothing heard.
    await listening(p, 'bridge-open-screen-pilot')
    await keyTap(p)
    ok(await opened(p), 'tapped: the box opens')
    ok(!!(await until(() => p.evaluate(() => document.activeElement?.classList.contains('sp-input')), 3000, 100)) && !starts.length, 'with the cursor in its task, and nothing started')
    ok(!!(await until(async () => !(await p.locator('.sp-listening').isVisible().catch(() => false)), 3000, 100)), 'and nothing left listening')
    // (Once the box has heard what this computer has: its key comes with it.)
    if (IS_MAC) ok(!!(await until(async () => /From any app: hold ⌥⇧Space and say it, or tap it for this box\./.test(await p.locator('.sp-empty').innerText().catch(() => '')), 5000, 100)), 'the box says how its key works', await p.locator('.sp-empty').innerText().catch(() => ''))
    await keep(p, 'ready-box-1280-light')
    await closeBox(p)
    // Held: the box listening; let go, the words are the task, started in Safe with a model of yours.
    said.push('open the notes app')
    const t0 = Date.now()
    await keyDown(p, t0)
    ok(await opened(p), 'held: the box opens (in the app, it listens without coming forward)')
    ok(!!(await until(() => p.locator('.sp-listening').isVisible().catch(() => false), 5000, 100)), 'listening, said in the box')
    await p.waitForTimeout(3600)
    await keyUp(p, t0 + 3600)
    ok(!!(await until(() => starts.length === 1, 10000, 100)), 'let go: the task starts', starts)
    ok(/^open the notes app\.?$/i.test(starts[0]?.prompt || '') && starts[0]?.mode === 'safe' && starts[0]?.via === 'key' && starts[0]?.model && starts[0].model !== 'demo', 'with what was said, in Safe (it does it, with your Approve on each batch), a model of yours, never the demo', starts[0])
    ok(!!(await until(async () => /Done: it opened Notes\./.test(await p.locator('.sp-summary').innerText().catch(() => '')), 5000, 100)), 'and the box shows how it went')
    // (The words are in the box itself: dictation's "Added where you were typing" pill isn't shown as well.)
    let pill = false
    for (let i = 0; i < 20 && !pill; i++) { pill = /Added where you were typing/.test(await p.evaluate(() => document.querySelector('.dict-dock')?.innerText || '')); if (!pill) await p.waitForTimeout(100) }
    ok(!pill, 'no "Added where you were typing" pill over the box: its words are in the box')
    const told = await toldKey(p)
    ok(told.length === 2 && told[0].phase === 'heard' && told[0].n === starts[0].prompt.length && told[1].phase === 'started' && told[1].id === 'sp-test1' && told[1].mode === 'safe' && told[1].model === starts[0].model && !JSON.stringify(told).includes('notes'), 'the app told, for its log: how long the words were (never them), and what started', told)
    await shot(p, `${tag}computer-use-key-held`)
    // Pressed again after it's done: a new task from an empty box, not the last one's words and these.
    said.push('scroll down')
    const t1 = Date.now()
    await keyDown(p, t1)
    await p.waitForTimeout(2600)
    await keyUp(p, t1 + 2600)
    ok(!!(await until(() => starts.length === 2, 10000, 100)) && /^scroll down\.?$/i.test(starts[1]?.prompt || ''), 'pressed again: only what was said this time', starts[1])
    // Nothing heard: nothing started, and the app told why (its tile says so).
    said.push('')
    const t2 = Date.now()
    await keyDown(p, t2)
    await p.waitForTimeout(2600)
    await keyUp(p, t2 + 2600)
    ok(!!(await until(async () => (await toldKey(p)).at(-1)?.phase === 'nothing', 10000, 100)) && starts.length === 2, 'nothing heard: nothing started, and said', (await toldKey(p)).at(-1))
    ok(['no-speech', 'too-short'].includes((await toldKey(p)).at(-1)?.code), 'with why', (await toldKey(p)).at(-1))
    // Let go before the mic was even on: the end of it all the same, never left listening.
    const t3 = Date.now()
    await keyDown(p, t3)
    await keyUp(p, t3 + 350)
    ok(!!(await until(async () => ['nothing', 'heard'].includes((await toldKey(p)).at(-1)?.phase) && !(await p.locator('.sp-listening').isVisible().catch(() => false)), 10000, 100)), 'let go at once: ended, never left listening', (await toldKey(p)).at(-1))
    await closeBox(p)
    ok(!real(errors).length, 'no page errors', errors)
    await ctx.close()
  })
  // The tile by the pointer (the companion's page, ?remote=companion, the desktop app stood in for):
  // Listening… at once, even over Bridge AI's own windows behind (the agent's own tile never is), then
  // Getting your words…, and Bridge AI's note when nothing was heard.
  await part('the Computer Use Key\'s tile by the pointer', async () => {
    for (const mode of ['light', 'dark']) {
      const { ctx, p, errors } = await desk(mode, { before: (c) => c.addInitScript(() => { window.bridgeApp = { desktop: true, platform: 'darwin', remote: { onCompanion: (fn) => { window.__comp = fn; return () => {} } } } }) })
      await p.goto(`${kit.url}/?remote=companion`)
      await until(() => p.evaluate(() => typeof window.__comp === 'function'), 10000, 100)
      const display = { x: 0, y: 0, width: 1280, height: 800 }
      const avoid = [{ x: 0, y: 0, width: 1280, height: 800 }]
      const draw = (entry) => p.evaluate((m) => window.__comp(m), { list: [entry], display, avoid })
      const key = { id: 'cu-key', key: true, name: 'Computer Use', state: 'listening', keyNote: null, at: { x: 420, y: 300 }, display, ink: [], countdown: null }
      await draw(key)
      const tile = p.locator('.cp-tile.cp-key')
      ok(!!(await until(() => tile.isVisible().catch(() => false), 5000, 100)) && /Listening…/.test(await tile.innerText()) && /Computer Use/.test(await tile.innerText()), `${mode}: Listening…, by the pointer, over the app's windows behind`, await tile.innerText().catch(() => ''))
      const red = await redIn(p, '.cp-tile.cp-key')
      ok(!red.length, `${mode}: listening isn't red: that's a meeting recording's`, red)
      const box = await tile.boundingBox()
      ok(box && Math.abs(box.x - 434) < 3 && Math.abs(box.y - 318) < 3, `${mode}: right beside the pointer`, box)
      await shot(p, `${tag}computer-use-key-tile-${mode}`)
      await keep(p, `key-tile-${mode}`)
      await draw({ ...key, state: 'connecting' })
      ok(!!(await until(async () => /Getting your words…/.test(await tile.innerText().catch(() => '')), 3000, 100)), `${mode}: let go: Getting your words…`)
      await draw({ ...key, state: 'stopped', keyNote: 'nothing' })
      ok(!!(await until(async () => /Nothing was heard\. Hold the key and say what to do, then let go\./.test(await tile.innerText().catch(() => '')), 3000, 100)), `${mode}: nothing heard: said on the tile`, await tile.innerText().catch(() => ''))
      // (An agent's own tile still keeps off Bridge AI's windows.)
      await draw({ id: 'a1', name: 'Computer Use', state: 'working', at: { x: 420, y: 300 }, display, ink: [], countdown: null })
      ok(!!(await until(async () => !(await p.locator('.cp-tile').count()), 3000, 100)), `${mode}: an agent's own tile: still never over Bridge AI's windows`)
      ok(!real(errors).length, `${mode}: no page errors`, errors)
      await ctx.close()
    }
  })
  await part('the Computer Use Key with no model that can see pictures', async () => {
    const { ctx, p, errors } = await desk('dark', { before: voiced })
    await p.locator('.rail-nav-btn[data-place="computer-use"]').waitFor({ timeout: 20000 })
    await p.evaluate(() => { localStorage.setItem('cc-computer-use-ready', '1'); localStorage.removeItem('cc-pilot-mode') })
    await aroundKey(p)
    // (Only the demo, as the box asks: none of yours can see pictures.)
    let none = true
    await p.route('**/api/screen-pilot/models*', async (r) => { const res = await r.fetch(); const j = await res.json(); if (none) { j.models = j.models.filter((m) => m.id === 'demo'); if (j.choice) Object.assign(j.choice, { auto: null, signIn: { kind: 'claude', label: 'Claude Code' } }) } return r.fulfill({ json: j }) })
    const n = starts.length
    said.push('open the calendar')
    const t0 = Date.now()
    await keyDown(p, t0)
    ok(await opened(p), 'held: the box opens')
    await p.waitForTimeout(2600)
    await keyUp(p, t0 + 2600)
    const wait = p.locator('.sp-key-wait[data-wait="model"]')
    ok(!!(await until(() => wait.isVisible().catch(() => false), 10000, 150)) && starts.length === n, 'no model of yours can see pictures: said, nothing started (never the demo)', starts.slice(n))
    ok(/Computer Use needs something to see your screen with: sign in to Claude Code, or add a model\./.test(await wait.innerText()) && (await wait.locator('button').allInnerTexts()).map((x) => x.trim()).join() === 'Sign in to Claude Code,Add a Model' && /Your task is kept: it starts in Safe as soon as that's done\./.test(await wait.innerText()), 'in one line, with its two buttons (Sign In to Claude Code, Add a Model), and the task kept', await wait.innerText())
    ok((await p.locator('.sp-run').innerText()).trim() === 'Start', 'the button says what the kept task will do: Start (in Safe), not Plan It', await p.locator('.sp-run').innerText())
    const inset = await p.evaluate(() => { const b = document.querySelector('.sp-panel').getBoundingClientRect(); const n = document.querySelector('.sp-key-wait .sp-need').getBoundingClientRect(); const btn = [...document.querySelectorAll('.sp-key-wait .sp-need .btn')].map((e) => e.getBoundingClientRect().height); return { left: n.left - b.left, right: b.right - n.right, btn } })
    ok(inset.left >= 10 && inset.right >= 10 && inset.btn.every((h) => h < 40), 'the line set in from the box\'s edges, as the rest, each button\'s name on one line', inset)
    ok(!(await p.locator('.sp-setup').count()) && !(await p.locator('.sp-modes').isVisible().catch(() => false)), 'no list, nothing else to read first')
    const told = await toldKey(p)
    ok(told.some((x) => x.phase === 'missing' && x.what === 'model'), 'the app told what it waits on (its log, and the box forward)', told)
    await shot(p, `${tag}computer-use-key-no-model`)
    await keep(p, 'key-1280-dark-no-model')
    // Sign in to Claude Code: the same sheet as everywhere, over the box (here Claude Code isn't installed, so
    // it's its Set up first); closed, the task's still kept in it.
    await wait.locator('button', { hasText: 'Sign in to Claude Code' }).click()
    const sheet = p.locator('.modal.add-acct')
    ok(!!(await until(() => sheet.locator('.as-row[data-agent="claude"] button', { hasText: 'Set up' }).count(), 10000)) && /Set up Claude Code/.test(await sheet.innerText()) && await sheet.evaluate((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + 20)) }), 'Sign in to Claude Code: the sign-in sheet, over the box', await sheet.innerText().catch(() => ''))
    await shot(p, `${tag}computer-use-key-signin`)
    await sheet.locator('.modal-foot button', { hasText: 'Close' }).click()
    ok(!!(await until(async () => !(await sheet.count()), 5000)) && await wait.isVisible(), 'closed: the box as it was, the task still kept')
    // Add a Model: Settings at Model Providers, the box stepping aside meanwhile, the task still kept in it.
    await listening(p, 'bridge-open-settings')
    await wait.locator('button', { hasText: 'Add a Model' }).click()
    ok(!!(await until(async () => (await p.locator('.modal.settings').isVisible().catch(() => false)) && !(await box(p).isVisible().catch(() => false)) && (await box(p).count()) === 1, 8000, 150)), 'Add a Model: Settings opens, the box steps aside (kept, not closed)')
    // A model added: the same press carries on by itself, once Settings is closed and the box is back
    // (never behind Settings, where its Approve couldn't be seen).
    none = false
    await p.waitForTimeout(4500)
    ok(starts.length === n, 'a model of yours that can, while Settings is in front: it waits', starts.slice(n))
    await p.keyboard.press('Escape')
    ok(!!(await until(() => starts.length === n + 1, 15000, 200)), 'Settings closed: the task starts by itself', starts.slice(n))
    ok(!!(await until(async () => !(await p.locator('.modal.settings').count()) && await box(p).isVisible().catch(() => false), 8000, 150)), 'and the box is back, with how it went')
    ok(/^open the calendar\.?$/i.test(starts[n]?.prompt || '') && starts[n]?.model !== 'demo' && starts[n]?.via === 'key', 'the words that were said, with that model', starts[n])
    ok((await toldKey(p)).some((x) => x.phase === 'started' && x.kept === true && x.what === 'model'), 'told as the kept task starting', await toldKey(p))
    await p.unroute('**/api/screen-pilot/models*')
    ok(!real(errors).length, 'no page errors', errors)
    await ctx.close()
  })
  // A kept task is the words on screen, for ten minutes: changed in the box, it waits for Start (never
  // the words first heard, started by itself); waited ten minutes, it's dropped, never started later
  // on whatever's in front then (#551's review, HIGH 1 and MEDIUM 2).
  // ---------- your own agent, with no model that can see pictures (server/cuagent.js) ----------
  // (What the server says stood in for: Claude Code signed in, nothing else that can see. Its run is
  // checked in screen-use and screen-pilot.)
  await part('your signed-in Claude Code, when no model can see pictures', async () => {
    const { ctx, p, errors } = await desk('light', { before: voiced })
    await p.locator('.rail-nav-btn[data-place="computer-use"]').waitFor({ timeout: 20000 })
    let allowedYet = false
    let failNext = false
    const agent = { id: 'agent:claude', label: 'Claude Code', provider: 'Anthropic', via: 'agent', sees: true, kind: 'claude' }
    await p.route('**/api/screen-pilot/models*', async (r) => {
      const j = await (await r.fetch()).json()
      j.models = [...j.models.filter((m) => m.id === 'demo'), agent]
      j.choice = { pick: 'auto', auto: { ...agent, allowed: allowedYet }, agents: [{ kind: 'claude', label: 'Claude Code', provider: 'Anthropic', ready: true, allowed: allowedYet }] }
      return r.fulfill({ json: j })
    })
    await p.route('**/api/screen-pilot/start', (r) => {
      starts.push(r.request().postDataJSON())
      const via = { kind: 'claude', label: 'Claude Code', provider: 'Anthropic', ...(allowedYet ? {} : { first: true }) }
      const first = !allowedYet
      allowedYet = true
      return r.fulfill({ json: failNext ? { id: 'sp-agent-x', state: 'error', steps: [], error: 'Claude Code isn\'t signed in on this computer: sign in to it, then try again.', fix: 'signin', via } : { id: `sp-agent${starts.length}`, state: 'done', steps: [], summary: 'Done: it tidied the desktop.', via: first ? via : { ...via, first: undefined } } })
    })
    await p.locator('.rail-nav-btn[data-place="computer-use"]').click()
    await opened(p)
    const pickedNow = async () => (await p.locator('.sp-select').innerText().catch(() => '')).trim()
    ok(!!(await until(async () => /^Automatic \(Claude Code, your sign-in\)$/.test(await pickedNow()), 8000, 150)), 'nothing else can see: Automatic, your signed-in Claude Code', await pickedNow())
    ok(!(await p.locator('.sp-setup-item[data-item="model"]').count()), 'and no model row: it\'s ready')
    const uses = p.locator('.sp-uses')
    ok(/^Uses your Claude Code \(Anthropic\) to see your screen and act\. Change in Settings$/.test((await uses.innerText().catch(() => '')).replace(/\s+/g, ' ').trim()), 'the first time: one line, which of yours sees the screen, with where to change it', await uses.innerText().catch(() => null))
    await shot(p, `${tag}computer-use-agent-first`)
    const n = starts.length
    await p.locator('.sp-input').fill('Tidy my desktop')
    await p.locator('.sp-modes button', { hasText: 'Safe' }).click()
    await p.locator('.sp-run').click()
    ok(!!(await until(() => starts.length === n + 1, 5000, 100)) && starts[n].model === 'auto', 'Start: Automatic, which the computer runs through your agent', starts.slice(n))
    await until(async () => /tidied the desktop/.test(await p.locator('.sp-summary').innerText().catch(() => '')), 5000, 100)
    // (Allowed now: the line not said again for the next task.)
    await closeBox(p)
    await p.locator('.rail-nav-btn[data-place="computer-use"]').click()
    await opened(p)
    await p.waitForTimeout(800)
    ok(!(await uses.count()), 'once it\'s allowed: no line')
    // It couldn't start (not signed in, its limit, too old): one line, with Sign In where that's it.
    failNext = true
    await p.locator('.sp-input').fill('Tidy my desktop again')
    await p.locator('.sp-run').click()
    const errLine = p.locator('.sp-log .sp-err')
    ok(!!(await until(async () => /Claude Code isn't signed in on this computer: sign in to it, then try again\./.test(await errLine.innerText().catch(() => '')), 5000, 100)) && (await p.locator('.sp-fix button').innerText().catch(() => '')).trim() === 'Sign in to Claude Code', 'not signed in: said in one line, with Sign In to Claude Code', await p.locator('.sp-log').innerText().catch(() => null))
    await shot(p, `${tag}computer-use-agent-signin`)
    // Change in Settings: Settings › You's Model for Computer Use, Automatic first.
    await listening(p, 'bridge-open-settings')
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'computer-use-model' } })))
    const sec = p.locator('.modal.settings [data-setting="computer-use-model"]')
    ok(!!(await until(() => sec.isVisible(), 8000, 150)) && /Model for Computer Use/.test(await sec.innerText()), 'Settings: Model for Computer Use')
    const cuField = sec.locator('.ms-btn')
    const says = (await cuField.innerText()).trim()
    await openPicker(p, cuField)
    const opts = await pickerRows(p)
    ok(says === 'Automatic (Claude Code, your sign-in)' && opts[0].name === 'Automatic' && opts[0].sub === 'Claude Code, your sign-in now' && opts[0].on && opts.some((o) => o.id === 'agent:claude' && o.name === 'Claude Code'), 'Automatic first (what it takes now), then each of yours', { says, opts })
    await pickModel(p, cuField, 'agent:claude')
    ok(!!(await until(async () => (await kit.api('/settings')).user?.computerUse?.model === 'agent:claude', 5000, 150)), 'picked: kept in your settings')
    await pickModel(p, cuField, 'auto')
    ok(!!(await until(async () => !(await kit.api('/settings')).user?.computerUse?.model, 5000, 150)), 'Automatic again: nothing kept')
    await p.keyboard.press('Escape')
    failNext = false
    await p.unroute('**/api/screen-pilot/models*')
    await p.unroute('**/api/screen-pilot/start')
    ok(!real(errors).length, 'no page errors', errors)
    await ctx.close()
  })
  await part('the Computer Use Key: a kept task changed in the box, or waiting ten minutes, is dropped', async () => {
    const { ctx, p, errors } = await desk('light', { before: voiced })
    await p.locator('.rail-nav-btn[data-place="computer-use"]').waitFor({ timeout: 20000 })
    await p.evaluate(() => { localStorage.setItem('cc-computer-use-ready', '1'); localStorage.setItem('cc-pilot-mode', 'drive') })
    await aroundKey(p)
    let none = true
    await p.route('**/api/screen-pilot/models*', async (r) => { const res = await r.fetch(); const j = await res.json(); if (none) { j.models = j.models.filter((m) => m.id === 'demo'); if (j.choice) Object.assign(j.choice, { auto: null, signIn: { kind: 'claude', label: 'Claude Code' } }) } return r.fulfill({ json: j }) })
    const n = starts.length
    said.push('reply to this email saying yes and archive it')
    let t0 = Date.now()
    await keyDown(p, t0)
    await p.waitForTimeout(2400)
    await keyUp(p, t0 + 2400)
    const wait = p.locator('.sp-key-wait[data-wait="model"]')
    ok(!!(await until(() => wait.isVisible().catch(() => false), 10000, 150)), 'kept: waiting on a model')
    await p.locator('.sp-input').fill('Don\'t reply to this email, just mark it unread')
    ok(!!(await until(async () => (await p.locator('.sp-dropped[data-dropped="edited"]').isVisible().catch(() => false)) && !(await wait.count()), 3000, 100)), 'changed in the box: it won\'t start by itself, and says so', await p.locator('.sp-panel').innerText().catch(() => ''))
    none = false
    await p.waitForTimeout(5000)
    ok(starts.length === n, 'a model there now: the words first heard are never started', starts.slice(n))
    await p.locator('.sp-run').click()
    ok(!!(await until(() => starts.length === n + 1, 8000, 150)) && /^Don't reply to this email, just mark it unread$/.test(starts[n]?.prompt || '') && starts[n]?.via !== 'key', 'Start: the words on screen, as the person left them', starts[n])
    await closeBox(p)
    // Ten minutes kept: dropped, and a later look (the window coming back) never starts it.
    none = true
    said.push('archive every email in the inbox')
    t0 = Date.now()
    await keyDown(p, t0)
    await p.waitForTimeout(2400)
    await keyUp(p, t0 + 2400)
    ok(!!(await until(() => wait.isVisible().catch(() => false), 10000, 150)), 'kept again: waiting on a model')
    await p.evaluate(() => { const real = Date.now.bind(Date); Date.now = () => real() + 11 * 60_000 })
    none = false
    await p.evaluate(() => window.dispatchEvent(new Event('focus')))
    await p.waitForTimeout(5000)
    ok(starts.length === n + 1, 'ten minutes on, the window coming back: not started', starts.slice(n + 1))
    const dropped = p.locator('.sp-dropped[data-dropped="expired"]')
    ok(!!(await until(() => dropped.isVisible().catch(() => false), 5000, 150)) && /Your task waited ten minutes, so it wasn't started\./.test(await dropped.innerText()) && (await dropped.locator('button').innerText()).trim() === 'Say It Again', 'said, with Say It Again', await dropped.innerText().catch(() => ''))
    ok((await toldKey(p)).some((x) => x.phase === 'dropped' && x.code === 'expired' && x.what === 'model'), 'the app told, for its log', (await toldKey(p)).filter((x) => x.phase === 'dropped'))
    await p.unroute('**/api/screen-pilot/models*')
    ok(!real(errors).length, 'no page errors', errors)
    await ctx.close()
  })
  // No mode picked yet: the box starts in Dry-run and a task said with the key in Safe. Changed while
  // it was kept, Start still does what the box said it would.
  await part('the Computer Use Key: a kept task changed with no mode picked still starts in Safe', async () => {
    const { ctx, p, errors } = await desk('light', { before: voiced })
    await p.locator('.rail-nav-btn[data-place="computer-use"]').waitFor({ timeout: 20000 })
    await p.evaluate(() => { localStorage.setItem('cc-computer-use-ready', '1'); localStorage.removeItem('cc-pilot-mode') })
    await aroundKey(p)
    let none = true
    await p.route('**/api/screen-pilot/models*', async (r) => { const res = await r.fetch(); const j = await res.json(); if (none) { j.models = j.models.filter((m) => m.id === 'demo'); if (j.choice) Object.assign(j.choice, { auto: null, signIn: { kind: 'claude', label: 'Claude Code' } }) } return r.fulfill({ json: j }) })
    const n = starts.length
    said.push('open the calendar')
    const t0 = Date.now()
    await keyDown(p, t0)
    await p.waitForTimeout(2400)
    await keyUp(p, t0 + 2400)
    ok(!!(await until(() => p.locator('.sp-key-wait[data-wait="model"]').isVisible().catch(() => false), 10000, 150)), 'kept: waiting on a model')
    none = false
    await p.locator('.sp-input').fill('Open the calendar at next week')
    ok(!!(await until(() => p.locator('.sp-dropped[data-dropped="edited"]').isVisible().catch(() => false), 3000, 100)) && (await p.locator('.sp-run').innerText()).trim() === 'Start', 'changed: it waits for Start, and the button says Start, not Plan It', await p.locator('.sp-run').innerText())
    await until(() => p.locator('.sp-run').isEnabled(), 10000, 150)
    await p.locator('.sp-run').click()
    ok(!!(await until(() => starts.length === n + 1, 8000, 150)) && starts[n].mode === 'safe' && await p.evaluate(() => localStorage.getItem('cc-pilot-mode')) === null, 'Start: in Safe, as it said, and no mode picked for you', starts[n])
    await p.unroute('**/api/screen-pilot/models*')
    ok(!real(errors).length, 'no page errors', errors)
    await ctx.close()
  })
  // The key stopped being heard while it was held (its listener ended, or it changed): what was heard
  // is dropped, never started (#551's review, LOW 4). Drive: the words by the pointer a moment first,
  // and the key pressed again cancels them (LOW 5).
  await part('the Computer Use Key: a hold cut short, and Drive\'s moment to cancel', async () => {
    const { ctx, p, errors } = await desk('dark', { before: voiced })
    await p.locator('.rail-nav-btn[data-place="computer-use"]').waitFor({ timeout: 20000 })
    await p.evaluate(() => { localStorage.setItem('cc-computer-use-ready', '1'); localStorage.setItem('cc-pilot-mode', 'drive') })
    await aroundKey(p)
    const n = starts.length
    let t0 = Date.now()
    await keyDown(p, t0)
    await p.waitForTimeout(2000)
    await keyUp(p, t0 + 2000, { gone: true })
    ok(!!(await until(async () => (await toldKey(p)).at(-1)?.code === 'gone', 5000, 100)), 'cut short: nothing started, and said', (await toldKey(p)).at(-1))
    await p.waitForTimeout(1500)
    ok(starts.length === n && !(await p.locator('.sp-listening').isVisible().catch(() => false)), 'nothing started, nothing left listening', starts.slice(n))
    // Drive: the words first, then it starts.
    said.push('open the notes app')
    t0 = Date.now()
    await keyDown(p, t0)
    await p.waitForTimeout(2400)
    await keyUp(p, t0 + 2400)
    ok(!!(await until(() => starts.length === n + 1, 10000, 100)), 'Drive: it starts', starts.slice(n))
    const told = await toldKey(p)
    const pv = told.find((x) => x.phase === 'preview')
    const st = told.find((x) => x.phase === 'started')
    ok(pv?.words && /^open the notes app\.?$/i.test(pv.words) && pv.mode === 'drive' && st && st.at - pv.at >= 1400 && starts[n].mode === 'drive', 'its words shown by the pointer a moment before it starts', { pv, st })
    await closeBox(p)
    // Pressed again in that moment: cancelled.
    said.push('delete the old files')
    t0 = Date.now()
    await keyDown(p, t0)
    await p.waitForTimeout(2400)
    await keyUp(p, t0 + 2400)
    ok(!!(await until(async () => (await toldKey(p)).filter((x) => x.phase === 'preview').length === 2, 8000, 50)), 'Drive again: its words shown')
    const t1 = Date.now()
    await keyDown(p, t1)
    await keyUp(p, t1 + 90, { tap: true })
    await p.waitForTimeout(2500)
    ok(starts.length === n + 1, 'the key pressed again in that moment: never started', starts.slice(n + 1))
    await closeBox(p)
    // A task too long to show whole by the pointer first (over 150 characters): never started by itself
    // in Drive; the box comes forward with all of it, and Start starts it (#551's re-check, R1).
    const long = 'open the notes app and make a new note called weekly plan then type monday review the board tuesday write the release notes wednesday ship the build and thursday call the team'
    const previewsBefore = (await toldKey(p)).filter((x) => x.phase === 'preview').length
    said.push(long)
    t0 = Date.now()
    await keyDown(p, t0)
    await p.waitForTimeout(2400)
    await keyUp(p, t0 + 2400)
    const longLine = p.locator('.sp-dropped[data-dropped="long"]')
    ok(!!(await until(() => longLine.isVisible().catch(() => false), 10000, 150)) && /A long task in Drive doesn't start by itself: check all of it, then press Start\./.test(await longLine.innerText()), 'a long task in Drive: said, and it waits for Start', await p.locator('.sp-panel').innerText().catch(() => ''))
    const boxWords = await p.locator('.sp-input').inputValue()
    ok(boxWords.length > 150 && /thursday call the team\.?$/i.test(boxWords), 'with all of its words in the box', boxWords)
    await p.waitForTimeout(3000)
    const toldLong = await toldKey(p)
    ok(starts.length === n + 1 && toldLong.some((x) => x.phase === 'dropped' && x.code === 'long') && toldLong.filter((x) => x.phase === 'preview').length === previewsBefore, 'never started by itself, no preview of part of it; the app told (the box forward)', { starts: starts.slice(n + 1), told: toldLong.slice(-3) })
    await p.locator('.sp-run').click()
    ok(!!(await until(() => starts.length === n + 2, 8000, 150)) && starts[n + 1].prompt === boxWords && starts[n + 1].mode === 'drive', 'Start: all of it, as shown', starts[n + 1])
    await p.evaluate(() => localStorage.removeItem('cc-pilot-mode'))
    ok(!real(errors).length, 'no page errors', errors)
    await ctx.close()
  })
  await part('the Computer Use Key: an Approve brings the box forward, a start refused says why', async () => {
    const { ctx, p, errors } = await desk('light', { before: voiced })
    await p.locator('.rail-nav-btn[data-place="computer-use"]').waitFor({ timeout: 20000 })
    await p.evaluate(() => { localStorage.setItem('cc-computer-use-ready', '1'); localStorage.removeItem('cc-pilot-mode') })
    await aroundKey(p)
    let answer = { status: 200, json: { id: 'sp-wait1', state: 'confirm', steps: [], pendingConfirm: { batch: [{ description: 'Click Send', line: 'click 3', risk: 'high' }], description: 'Click Send', risk: 'high', reason: 'It clicks or types on the screen.', until: new Date(Date.now() + 120000).toISOString() } } }
    await p.route('**/api/screen-pilot/start', (r) => r.fulfill({ status: answer.status, json: answer.json }))
    said.push('send the email')
    let t0 = Date.now()
    await keyDown(p, t0)
    await p.waitForTimeout(2400)
    await keyUp(p, t0 + 2400)
    ok(!!(await until(async () => (await toldKey(p)).some((x) => x.phase === 'confirm'), 10000, 150)), 'a step waiting for your Approve: the box comes forward for it', await toldKey(p))
    await closeBox(p)
    answer = { status: 403, json: { error: 'It would send your screen to example.com, an address set in Settings.', code: 'endpoint' } }
    said.push('open the notes app')
    t0 = Date.now()
    await keyDown(p, t0)
    await p.waitForTimeout(2400)
    await keyUp(p, t0 + 2400)
    ok(!!(await until(async () => (await toldKey(p)).at(-1)?.phase === 'error', 10000, 150)), 'refused: the app told (its log, and the box forward)', (await toldKey(p)).at(-1))
    ok((await toldKey(p)).at(-1)?.code === 'endpoint' && /example\.com/.test(await p.locator('.sp-err').innerText().catch(() => '')), 'and the box says why', await p.locator('.sp-err').innerText().catch(() => ''))
    await p.unroute('**/api/screen-pilot/start')
    // The server's log: every start that didn't, with why, never the words.
    await kit.app('/screen-pilot/start', { prompt: 'open my secret diary', model: 'ollama:gone', via: 'key' }).catch(() => null)
    ok(!!(await until(() => /Screen Pilot: didn't start \(from the Computer Use Key\): model, Pick a model that can see pictures/.test(kit.log()), 5000, 100)) && !/secret diary/.test(kit.log()), 'the server\'s log: a start from the key with a model that can\'t see pictures, refused and written, never the words', kit.log().split('\n').filter((l) => /Screen Pilot/.test(l)).slice(-3))
    ok(!real(errors).length, 'no page errors', errors)
    await ctx.close()
  })
  if (IS_MAC) {
    await part('the Computer Use Key, held before it\'s set up', async () => {
      fs.writeFileSync(path.join(bin, 'callwatch.json'), JSON.stringify({ screen: false }))
      await until(async () => (await kit.app('/screen-pilot/models?fresh=1')).setup?.screen === false, 10000, 300)
      const n = starts.length
      for (const mode of ['light', 'dark']) {
        const { ctx, p, errors } = await desk(mode, { before: voiced })
        await p.locator('.rail-nav-btn[data-place="computer-use"]').waitFor({ timeout: 20000 })
        // (Set up once before, then Screen Recording lost: the owner's 17 Dec, where the kept task never started.)
        if (mode === 'dark') await p.evaluate(() => localStorage.setItem('cc-computer-use-ready', '1'))
        await aroundKey(p)
        said.push('make a new note')
        const t0 = Date.now()
        await keyDown(p, t0)
        ok(await opened(p), `${mode}: held: the box opens`)
        await p.waitForTimeout(3600)
        await keyUp(p, t0 + 3600)
        const wait = p.locator('.sp-key-wait[data-wait="screen"]')
        const kept = await until(async () => (await wait.isVisible().catch(() => false)) && /^make a new note\.?$/i.test(await p.locator('.sp-input').inputValue()), 10000, 150)
        ok(!!kept && starts.length === n, `${mode}: Screen Recording off: said first, the words kept in the task, nothing started`, { value: await p.locator('.sp-input').inputValue(), starts: starts.length - n })
        ok(/Computer Use needs Screen Recording for Bridge AI, to see your screen\./.test(await wait.innerText()) && await wait.locator('button').count() === 1 && (await wait.locator('button').innerText()).trim() === 'Open System Settings' && !(await p.locator('.sp-setup').count()) && !/Bridge AI Screen/.test(await wait.innerText()), `${mode}: in one line, for Bridge AI, with its one button: no list`, await wait.innerText())
        ok((await toldKey(p)).some((x) => x.phase === 'missing' && x.what === 'screen'), `${mode}: the app told what it waits on`, await toldKey(p))
        await keep(p, `setup-1280-${mode}-missing-kept`)
        await shot(p, `${tag}computer-use-key-missing-${mode}`)
        if (mode === 'light') { await ctx.close(); continue }
        await wait.locator('button', { hasText: 'Open System Settings' }).click()
        ok(!!(await until(async () => (await p.evaluate(() => window.__perm.join())) === 'ask:screen,open:screen', 4000, 100)), 'its button: System Settings at Screen Recording\'s own pane, macOS asked first', await p.evaluate(() => window.__perm))
        fs.writeFileSync(path.join(bin, 'callwatch.json'), JSON.stringify({ screen: true }))
        ok(!!(await until(() => starts.length === n + 1, 15000, 200)), 'turned on: the task kept starts by itself (no detour to a setup page)', starts.slice(n))
        ok(/^make a new note\.?$/i.test(starts[n]?.prompt || '') && starts[n]?.mode === 'safe' && starts[n]?.via === 'key', 'the words that were said, in Safe', starts[n])
        ok((await toldKey(p)).some((x) => x.phase === 'started' && x.kept === true && x.what === 'screen'), 'told as the kept task starting', await toldKey(p))
        ok(!real(errors).length, 'no page errors', errors)
        await ctx.close()
      }
    })
  }
  await part('the Computer Use Key, in the desktop app', async () => {
    const { create, PILOT_KEYS, PILOT_CODES, HOLD_MS } = createRequire(import.meta.url)(path.join(ROOT, 'desktop', 'macmode.js'))
    const keys = await import(path.join(ROOT, 'shared', 'dictation', 'keys.js'))
    const server = fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8')
    ok(server.includes(`const PILOT_KEYS = ${JSON.stringify(PILOT_KEYS).replace(/","/g, "', '").replace(/^\["/, "['").replace(/"\]$/, "']")}`), 'the server offers the keys the app takes', PILOT_KEYS)
    ok(PILOT_KEYS[0] === 'Alt+Shift+Space' && PILOT_KEYS.every((k) => JSON.stringify(keys.macKey(k)) === JSON.stringify(PILOT_CODES[k])), '⌥⇧Space first; each key\'s code as dictation\'s keys have it', PILOT_KEYS)
    const taken = ['Alt+Space', 'Control+Space', 'Control+Alt+Space', 'Command+Space', 'Alt+Command+Space', 'Control+Command+Space', 'Alt+Command+A', 'Command+Shift+J', 'Control+Alt+T', 'Control+Alt+Command+T', 'Shift+Alt+Command+T', 'Control+Alt+Command+.']
    const same = (a, b) => a.split('+').sort().join() === b.split('+').sort().join()
    ok(PILOT_KEYS.every((k) => !taken.some((x) => same(x, k))), 'none is one macOS or Bridge AI uses already (input sources, Spotlight, Finder, Emoji & Symbols, dictation, Ask, Tools, show or hide, Stop)')
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    // Electron and bridgekeys stood in for: each listener started, and what it's told to say.
    const did = []
    const lines = []
    const told = []
    const srcs = []
    let answer = () => ({ ready: true })
    const listen = (o) => { const me = { ...o, stopped: false, stop() { me.stopped = true; did.push(['stopped', o.code, o.mods]) } }; srcs.push(me); setTimeout(() => { const a = answer(o); if (a) o.onState(a) }, 5); return me }
    const gs = { register: (k) => { did.push(['register', k]); return true }, unregister: () => {} }
    let leaving = false
    const m = create({ app: {}, globalShortcut: gs, platform: 'darwin', listen, leaving: () => leaving, again: 20, wait: 400, log: (l) => lines.push(l), openPilot: () => did.push('box'), pilotDown: (at, info, key) => did.push(['down', at, info?.app || null, key]), pilotUp: (at, o) => did.push(['up', at, o.tap]), report: (x) => told.push(x) })
    m.apply({ menuBar: true, mac: { toolsKey: null, pilotKey: 'Alt+Shift+Space', dockHidden: false, heard: true } })
    await wait(30)
    const src = () => srcs.at(-1)
    ok(src()?.code === 49 && src()?.mods === (2048 | 512) && told.at(-1)?.pilotKeyOk === true && told.at(-1)?.pilotKeyUsed === 'Alt+Shift+Space' && !did.some((d) => d[0] === 'register'), 'on by default, heard as dictation\'s key is (bridgekeys), not a press-only shortcut; told it\'s on', { told: told.at(-1) })
    ok(lines.length === 1 && /^Computer Use Key: ⌥⇧Space is on: held in any app, it listens for the task; tapped, the box to type in\.$/.test(lines[0]), 'written in the app\'s log once, in macOS\'s marks', lines)
    m.apply({ menuBar: true, mac: { toolsKey: null, pilotKey: 'Alt+Shift+Space', dockHidden: false, heard: true } })
    ok(lines.length === 1 && srcs.length === 1, 'looked at again: nothing started or written twice', lines)
    // Down: at once, with the app in front (no wait to tell a hold); let go within HOLD_MS, a tap.
    src().onDown(1000, { app: 'Safari' })
    ok(JSON.stringify(did.at(-1)) === JSON.stringify(['down', 1000, 'Safari', 'Alt+Shift+Space']), 'down: told at once, with the app in front and the key', did.at(-1))
    src().onUp(1080)
    ok(JSON.stringify(did.at(-1)) === JSON.stringify(['up', 1080, true]), `let go within ${HOLD_MS} ms: a tap`, did.at(-1))
    src().onDown(2000); src().onDown(2010); src().onUp(2600)
    const downs = did.filter((d) => d[0] === 'down')
    ok(downs.length === 2 && downs[1][1] === 2000 && JSON.stringify(did.at(-1)) === JSON.stringify(['up', 2600, false]), 'held: down once (repeats ignored), then let go, not a tap', did.slice(-3))
    // Its listener ending after it was on: said, and heard again by itself.
    const n0 = srcs.length
    src().onExit(1)
    await wait(12)
    ok(told.at(-1)?.pilotKeyOk === false && lines.some((l) => /⌥⇧Space stopped being heard \(its listener ended, 1\): heard again in a moment\./.test(l)), 'its listener ended: said, never silent', lines.at(-1))
    await wait(80)
    ok(srcs.length === n0 + 1 && told.at(-1)?.pilotKeyOk === true, 'and heard again by itself', told.at(-1))
    // The app ending (an update's installer stops all its programs at once): its listener going a moment
    // before the app hears of it isn't a fault, so it isn't logged, and nothing is started.
    const quiet0 = [lines.length, srcs.length, told.length]
    src().onExit(null)
    leaving = true
    await wait(100)
    ok(JSON.stringify([lines.length, srcs.length, told.length]) === JSON.stringify(quiet0), 'the app ending: its listener going first is part of it, not logged', lines.slice(quiet0[0]))
    leaving = false
    await wait(1100)
    ok(srcs.length === quiet0[1] + 1 && told.at(-1)?.pilotKeyOk === true && /stopped being heard \(its listener ended\): heard again in a moment\.$/.test(lines[quiet0[0]] || ''), 'the quit called off: said, and heard again', lines.slice(quiet0[0]))
    // macOS won't give it ⌥⇧Space (as macOS 15 did for keys with only ⌥ for a while): the next one, said.
    answer = (o) => (o.code === 49 && o.mods === (2048 | 512) ? { error: 'failed', status: -9868 } : { ready: true })
    const m2 = create({ app: {}, globalShortcut: gs, platform: 'darwin', listen, wait: 400, log: (l) => lines.push(l), pilotDown: () => {}, pilotUp: () => {}, report: (x) => told.push(x) })
    m2.apply({ menuBar: true, mac: { pilotKey: 'Alt+Shift+Space', heard: true } })
    await wait(60)
    ok(src().code === 49 && src().mods === (4096 | 2048 | 256) && told.at(-1)?.pilotKey === 'Alt+Shift+Space' && told.at(-1)?.pilotKeyUsed === 'Control+Alt+Command+Space' && told.at(-1)?.pilotKeyOk === true, 'refused by macOS: the next free key, heard held, and told which', told.at(-1))
    ok(lines.some((l) => l === 'Computer Use Key: ⌥⇧Space couldn\'t be taken (macOS said failed (-9868)), so it\'s ⌃⌥⌘Space on this Mac.') && lines.at(-1).includes('⌃⌥⌘Space is on'), 'and written why', lines.slice(-2))
    m2.stop()
    // Never moved onto your dictation, Ask or Talk key (macOS would let both have it: one press would be both).
    // (#551's review, MEDIUM 3.)
    answer = (o) => (o.code === 49 && o.mods === (2048 | 512) ? { error: 'taken', by: 'SomeApp' } : { ready: true })
    const lines5 = []
    const did5 = []
    const told5 = []
    const m5 = create({ app: {}, globalShortcut: gs, platform: 'darwin', listen, wait: 400, log: (l) => lines5.push(l), pilotDown: (at, info, key) => did5.push(['down', key]), pilotUp: () => {}, report: (x) => told5.push(x) })
    m5.apply({ menuBar: true, mac: { pilotKey: 'Alt+Shift+Space', pilotPicked: false, pilotAvoid: ['Control+Command+Alt+Space'], heard: true } })
    await wait(80)
    ok(told5.at(-1)?.pilotKeyUsed === 'Control+Alt+Command+P' && src().code === 35, 'your dictation key ⌃⌥⌘Space (in any order): skipped, the next one taken', told5.at(-1))
    ok(lines5.some((l) => l === 'Computer Use Key: ⌃⌥⌘Space is your dictation, Ask or Talk key, so it\'s never moved to if ⌥⇧Space can\'t be had.') && lines5.some((l) => /⌥⇧Space couldn't be taken \(SomeApp uses it\), so it's ⌃⌥⌘P on this Mac\./.test(l)), 'and written why', lines5)
    src().onDown(5000, { app: 'Mail' })
    ok(did5.at(-1)?.[1] === 'Control+Alt+Command+P', 'what\'s heard is the Computer Use Key, never the dictation key', did5)
    // Both left are yours: none taken, said, to pick another.
    m5.apply({ menuBar: true, mac: { pilotKey: 'Alt+Shift+Space', pilotPicked: false, pilotAvoid: ['Control+Alt+Command+Space', 'Control+Alt+Command+P'], heard: true } })
    await wait(80)
    ok(told5.at(-1)?.pilotKeyOk === false && told5.at(-1)?.pilotKeyUsed === null && /⌥⇧Space couldn't be taken \(SomeApp uses it\), and ⌃⌥⌘Space and ⌃⌥⌘P are your dictation, Ask or Talk key: pick another in Settings › You › On This Mac\./.test(lines5.at(-1)), 'none left that isn\'t yours: said, nothing taken', { told: told5.at(-1), line: lines5.at(-1) })
    m5.stop()
    answer = () => ({ error: 'taken' })
    // Picked in Settings and another app has it: said, not moved to another.
    answer = () => ({ error: 'taken' })
    m.apply({ menuBar: true, mac: { toolsKey: null, pilotKey: 'Control+Alt+Command+P', pilotPicked: true, dockHidden: false, heard: true } })
    await wait(30)
    ok(did.some((d) => d[0] === 'stopped' && d[1] === 49) && src().code === 35, 'another picked: the old one let go, the new one heard', src().code)
    ok(told.at(-1)?.pilotKeyOk === false && told.at(-1)?.pilotKeyUsed === null && lines.at(-1) === 'Computer Use Key: ⌃⌥⌘P couldn\'t be taken (another app has it): pick another in Settings › You › On This Mac.', 'picked and held by another app: said, in Settings and the log', { told: told.at(-1), line: lines.at(-1) })
    // Turned off: said once.
    m.apply({ menuBar: true, mac: { toolsKey: null, pilotKey: null, dockHidden: false, heard: true } })
    ok(/^Computer Use Key: off \(/.test(lines.at(-1)), 'off: written', lines.at(-1))
    m.stop()
    // Can't be heard let go (no listener: the app's own files not as built): Electron's shortcut, a press a tap, said.
    let press = null
    const m3 = create({ app: {}, globalShortcut: { register: (k, f) => { did.push(['register', k]); press = f; return true }, unregister: () => {} }, platform: 'darwin', listen: () => null, log: (l) => lines.push(l), openPilot: () => did.push('box3'), report: (x) => told.push(x) })
    m3.apply({ menuBar: true, mac: { pilotKey: 'Alt+Shift+Space', heard: true } })
    press?.()
    ok(did.some((d) => d[0] === 'register' && d[1] === 'Alt+Shift+Space') && did.at(-1) === 'box3' && told.at(-1)?.pilotKeyOk === true, 'no listener: a press-only shortcut instead, which opens the box', told.at(-1))
    ok(lines.some((l) => /⌥⇧Space is on, heard only as a press \(nothing here hears it let go\)/.test(l)) && /⌥⇧Space pressed \(heard only as a press/.test(lines.at(-1)), 'said so, and the press written', lines.slice(-2))
    m3.stop()
    // Nothing said by the listener: taken as on after a while, as dictation's key is.
    answer = () => null
    const m4 = create({ app: {}, globalShortcut: gs, platform: 'darwin', listen, wait: 50, log: () => {}, report: (x) => told.push(x) })
    m4.apply({ menuBar: true, mac: { pilotKey: 'Alt+Shift+Space', heard: true } })
    await wait(120)
    ok(told.at(-1)?.pilotKeyOk === true, 'a listener that says nothing: taken as on after a while', told.at(-1))
    m4.stop()

    // Each press, one line in the app's log (desktop/cukey.js): when, what was heard (its length, never
    // the words), what was missing, what started, or why not; and the companion's tile meanwhile.
    const cuKey = createRequire(import.meta.url)(path.join(ROOT, 'desktop', 'cukey.js'))
    const log = []
    const tiles = []
    let shown = 0
    let t = 0
    const k = cuKey.create({ log: (l) => log.push(l), now: () => t, wait: 200, tile: (x) => tiles.push(x), show: () => shown++ })
    const K = 'Alt+Shift+Space'
    k.down(1000, { app: 'Safari' }, K)
    ok(JSON.stringify(tiles.at(-1)) === JSON.stringify({ state: 'listening' }) && !log.length, 'down: the tile by the pointer at once, Listening…')
    k.up(3400, { tap: false })
    ok(tiles.at(-1)?.state === 'connecting', 'let go: Getting your words…')
    k.said({ phase: 'heard', n: 19 })
    k.said({ phase: 'started', id: 'sp-abc', mode: 'safe', model: 'claude-sonnet' })
    ok(log.at(-1) === 'Computer Use Key ⌥⇧Space #1: held 2.4 s, in Safari; heard 19 characters; started sp-abc (safe, claude-sonnet).' && tiles.at(-1) === null && !shown, 'started: one line (held, the app, how long the words were, what started), the tile gone, nothing brought forward', log.at(-1))
    k.down(5000, null, K); k.up(5100, { tap: true })
    ok(log.at(-1) === 'Computer Use Key ⌥⇧Space #2: tapped 0.1 s; the box opened to type in.' && tiles.at(-1) === null, 'tapped: its line', log.at(-1))
    k.down(6000, null, K); k.up(8000, {})
    const r = k.said({ phase: 'missing', what: 'screen', n: 15 })
    ok(r.show && shown === 1 && log.at(-1) === 'Computer Use Key ⌥⇧Space #3: held 2.0 s; heard 15 characters; waiting on Screen Recording for Bridge AI: the task is kept, and the box says it with its fix.', 'something missing: the box forward, and its line', log.at(-1))
    k.said({ phase: 'started', id: 'sp-def', mode: 'safe', kept: true, what: 'screen' })
    ok(log.at(-1) === 'Computer Use Key: the task kept earlier started (sp-def, safe) once Screen Recording for Bridge AI was there.', 'the kept task started later: a line of its own', log.at(-1))
    k.down(9000, null, K); k.up(10000, {})
    k.said({ phase: 'nothing', code: 'no-speech' })
    ok(log.at(-1) === 'Computer Use Key ⌥⇧Space #4: held 1.0 s; nothing heard (no-speech).' && tiles.at(-1)?.note === 'nothing' && shown === 1, 'nothing heard: its line, and the tile says so for a moment', { line: log.at(-1), tile: tiles.at(-1) })
    k.down(11000, null, K); k.up(12000, {})
    k.said({ phase: 'error', code: 'endpoint', error: 'It would send your screen to example.com' })
    ok(shown === 2 && log.at(-1) === 'Computer Use Key ⌥⇧Space #5: held 1.0 s; didn\'t start: endpoint, It would send your screen to example.com.', 'didn\'t start: why, and the box forward', log.at(-1))
    k.down(13000, null, K); k.up(14000, {})
    await wait(260)
    ok(log.at(-1) === 'Computer Use Key ⌥⇧Space #6: held 1.0 s; nothing came back from the box in 0 s.', 'the box never answering: written all the same', log.at(-1))
    k.down(15000, null, K)
    k.unheard('its page isn\'t up yet')
    ok(/#7: not let go yet; Bridge AI's window didn't hear it \(its page isn't up yet\)\.$/.test(log.at(-1)) && tiles.at(-1)?.note === 'window', 'the window not there to hear it: said on the tile and in the log', log.at(-1))
    k.said({ phase: 'confirm' })
    ok(shown === 3, 'an Approve it waits for: the box forward')
    // The key stopped being heard while held: nothing started, said on the tile and in the log (LOW 4).
    k.down(20000, null, K); k.up(21500, { gone: true })
    ok(/#8: held 1\.5 s; the key stopped being heard while it was held, so nothing was started\.$/.test(log.at(-1)) && tiles.at(-1)?.note === 'gone', 'cut short: said on the tile and in the log', { line: log.at(-1), tile: tiles.at(-1) })
    // Drive: the words on the tile a moment first, never in the log; pressed again then, cancelled (LOW 5).
    k.down(22000, { app: 'Mail' }, K); k.up(24000, {})
    k.said({ phase: 'heard', n: 21 })
    k.said({ phase: 'preview', mode: 'drive', words: 'delete the old files' })
    ok(tiles.at(-1)?.state === 'starting' && tiles.at(-1)?.words === 'delete the old files' && tiles.at(-1)?.key === '⌥⇧Space', 'Drive: the words by the pointer, and the key to tap to cancel', tiles.at(-1))
    // (Words cut on the tile: with …, never as if whole.)
    k.said({ phase: 'preview', mode: 'drive', words: 'x'.repeat(200) })
    ok(tiles.at(-1)?.words?.length === 160 && tiles.at(-1).words.endsWith('…'), 'words cut on the tile: shown with …', tiles.at(-1)?.words)
    k.down(24800, null, K)
    ok(log.at(-1) === 'Computer Use Key ⌥⇧Space #9: held 2.0 s, in Mail; heard 21 characters; cancelled before it started: the key was pressed again.', 'pressed again in that moment: cancelled, written', log.at(-1))
    k.up(24900, { tap: true })
    // A task kept earlier, dropped: its own line.
    k.said({ phase: 'dropped', code: 'expired', what: 'model' })
    ok(log.at(-1) === 'Computer Use Key: the task kept earlier wasn\'t started (it waited ten minutes).', 'a kept task dropped: written', log.at(-1))
    k.down(30000, null, K); k.up(32000, {})
    k.said({ phase: 'heard', n: 10 })
    k.said({ phase: 'dropped', code: 'edited' })
    ok(log.at(-1) === 'Computer Use Key ⌥⇧Space #11: held 2.0 s; heard 10 characters; not started: changed in the box, so it waits for Start.' && tiles.at(-1) === null, 'changed in the box before it started: its own line says so, the tile gone', log.at(-1))
    // Drive, too long to show whole first: the box forward with all of it, written (R1).
    const shownBefore = shown
    k.down(34000, null, K); k.up(36000, {})
    k.said({ phase: 'heard', n: 180 })
    const rl = k.said({ phase: 'dropped', code: 'long' })
    ok(rl.show && shown === shownBefore + 1 && log.at(-1) === 'Computer Use Key ⌥⇧Space #12: held 2.0 s; heard 180 characters; not started: in Drive, a task this long waits for Start in the box, all of it shown.', 'a long task in Drive: the box forward, and written', log.at(-1))
    ok(log.every((l) => !/notes|open the|old files/i.test(l)), 'never the words', log)

    const mainJs = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
    const pilotDown = mainJs.slice(mainJs.indexOf('  pilotDown: (at, info, key) => {'), mainJs.indexOf('  pilotUp: (at,'))
    ok(pilotDown.includes('cuPresses.down(') && !pilotDown.includes('forward()') && /quiet: true/.test(pilotDown) && /listen: IS_MAC \? \(o\) => \(rootOk \? dictation\.helperSource\(/.test(mainJs) && mainJs.includes("ipc.handle('bridge:cu-key'") && /log: desktopLog/.test(mainJs), 'the app: down, the box listens without coming forward (the app you\'re in stays in front), heard with dictation\'s own way, each press in its log')
    const files = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'package.json'), 'utf8')).build.files
    ok(files.includes('cukey.js') && files.includes('macmode.js'), 'in the built app', files.filter((f) => /key|mode/.test(f)))
  })
  if (IS_MAC) {
    await part('the Computer Use Key in Settings', async () => {
      for (const mode of ['light', 'dark']) {
        const { ctx, p, errors } = await desk(mode)
        await p.locator('.rail-nav-btn[data-place="computer-use"]').waitFor({ timeout: 20000 })
        await listening(p, 'bridge-open-settings')
        await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'pilot-key' } })))
        const sec = p.locator('.modal.settings [data-setting="pilot-key"]')
        ok(!!(await until(() => sec.isVisible(), 8000, 150)), `${mode}: Settings › You › On This Mac: the Computer Use Key`)
        const on = async () => (await sec.locator('button[aria-checked="true"]').innerText().catch(() => '')).trim()
        ok(await on() === '⌥⇧Space' && /Hold it in any app and say what to do on the screen; tap it for the Computer Use box\./.test(await sec.innerText()), `${mode}: ⌥⇧Space to start, and what holding and tapping it do`, await on())
        ok(!/Screen Pilot/i.test(await p.locator('.modal.settings').innerText()), `${mode}: Settings says Computer Use, never Screen Pilot`)
        await sec.scrollIntoViewIfNeeded()
        await shot(p, `${tag}computer-use-key-settings-${mode}`)
        await keep(p, `key-settings-1280-${mode}`)
        if (mode === 'light') {
          await sec.locator('button', { hasText: '⌃⌥⌘P' }).click()
          ok(!!(await until(async () => (await kit.api('/settings')).user.desktop?.pilotKey === 'Control+Alt+Command+P' && await on() === '⌃⌥⌘P', 8000, 150)), 'another picked: kept')
          await sec.locator('button', { hasText: '⌥⇧Space' }).click()
          await until(async () => await on() === '⌥⇧Space', 8000, 150)
          // Your dictation key the same: said, and not taken by the app.
          await kit.app('/settings', { dictation: { key: 'Alt+Shift+Space' } }, 'PATCH')
          await p.keyboard.press('Escape')
          await until(async () => !(await p.locator('.modal.settings').count()), 5000, 100)
          await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'pilot-key' } })))
          const clash = await until(async () => /Your dictation key is ⌥⇧Space too: pick another for one of them\./.test(await p.locator('.modal.settings [data-setting="pilot-key"]').innerText().catch(() => '')), 8000, 200)
          const calls = await kit.api('/calls').catch(() => ({}))
          ok(!!clash && calls?.mac?.pilotKey === null, 'your dictation key the same: said, and the app isn\'t told to take it', calls?.mac)
          ok(Array.isArray(calls?.mac?.pilotAvoid) && calls.mac.pilotAvoid.includes('Alt+Shift+Space'), 'and the app is told your dictation key, never to move the Computer Use Key onto it', calls?.mac?.pilotAvoid)
          // Spelled another way (as a hand-edited config might): the same key, said and avoided (#551's re-check, R2).
          await kit.app('/settings', { dictation: { key: 'Shift+Option+space' } }, 'PATCH')
          const calls2 = await kit.api('/calls').catch(() => ({}))
          ok(calls2?.mac?.pilotKey === null && calls2.mac.pilotAvoid?.includes('Alt+Shift+Space'), 'your dictation key spelled Shift+Option+space: still the same key as ⌥⇧Space, said and avoided', calls2?.mac)
          await kit.app('/settings', { dictation: { key: 'Ctrl+Option+Cmd+Space' } }, 'PATCH')
          const calls3 = await kit.api('/calls').catch(() => ({}))
          ok(calls3?.mac?.pilotAvoid?.includes('Control+Alt+Command+Space'), 'and Ctrl+Option+Cmd+Space as ⌃⌥⌘Space, which the app then never moves to', calls3?.mac?.pilotAvoid)
          await kit.app('/settings', { dictation: { key: null } }, 'PATCH')
        }
        ok(!real(errors).length, `${mode}: no page errors`, errors)
        await ctx.close()
      }
    })
  }
  // ---------- App Limits: what Computer Use may do in each app ----------
  if (IS_MAC) {
    await part('App Limits in Settings', async () => {
      const limits = () => kit.app('/screen-pilot/apps')
      const row = (sec, id) => sec.locator(`.st-limit[data-app="${id}"]`)
      for (const width of [1280, 390]) {
        for (const mode of ['light', 'dark']) {
          const { ctx, p, errors } = await page(b, kit.url, { mode, width, height: width > 500 ? 800 : 844, window: kit.windowSecret })
          await p.locator('.rail-nav-btn[data-place="computer-use"], .tabbar, .mini-nav').first().waitFor({ timeout: 20000 }).catch(() => {})
          for (let i = 0; i < 3 && await p.locator('button', { hasText: /^Keep$/ }).first().isVisible().catch(() => false); i++) await p.locator('button', { hasText: /^Keep$/ }).first().click().catch(() => {})
          await listening(p, 'bridge-open-settings')
          await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'app-limits' } })))
          const sec = p.locator('.modal.settings [data-setting="app-limits"]')
          ok(!!(await until(async () => (await sec.locator('.st-limit').count()) >= 2, 10000, 150)), `${width} ${mode}: Settings › You › App Limits, under the Computer Use Key`)
          if (width === 1280 && mode === 'light') {
            const pw = row(sec, 'com.1password.1password')
            const term = row(sec, 'com.apple.terminal')
            ok(/1Password/.test(await pw.innerText()) && /Passwords or money: it may look, not click or type\./.test(await pw.innerText()) && await pw.locator('select').evaluate((e) => e.selectedOptions[0].textContent) === 'View Only (Default)', 'the defaults as they are: a password manager View Only, why, and its pick', await pw.innerText())
            ok(/A terminal: it clicks and scrolls only/.test(await term.innerText()) && await term.locator('select').evaluate((e) => e.selectedOptions[0].textContent) === 'Click Only (Default)' && !(await sec.locator('.st-limit[data-app="com.tinyspeck.slackmacgap"]').count()), 'a terminal Click Only; an app with no limit isn\'t listed (Add App has it)', await sec.innerText())
            ok(/What Computer Use may do in each app\./.test(await sec.innerText()) && /Loosening a limit works only here, in Bridge AI's own window\. Tightening one works from anywhere\./.test(await sec.innerText()), 'what it\'s for, and where a limit is loosened', await sec.innerText())
            // Add App: Slack, Never (tightening).
            await sec.locator('button', { hasText: 'Add App' }).click()
            await sec.locator('.st-limit-add select').first().selectOption('com.tinyspeck.slackmacgap')
            await sec.locator('.st-limit-add select').nth(1).selectOption('never')
            await sec.locator('.st-limit-add button', { hasText: 'Add' }).click()
            ok(!!(await until(async () => (await row(sec, 'com.tinyspeck.slackmacgap').getAttribute('data-level').catch(() => null)) === 'never' && (await limits()).apps.find((a) => a.id === 'com.tinyspeck.slackmacgap')?.level === 'never', 8000, 150)), 'Add App: one from this computer\'s apps, set to Never', (await limits()).apps)
            ok(/Set by you\. By default: Allowed\./.test(await row(sec, 'com.tinyspeck.slackmacgap').innerText()), 'said as yours, with its default')
            // Loosened here, in the app's own window: kept.
            await pw.locator('select').selectOption('allow')
            ok(!!(await until(async () => (await limits()).apps.find((a) => a.id === 'com.1password.1password')?.level === 'allow', 8000, 150)), 'loosened at the computer, in Bridge AI\'s own window: 1Password Allowed')
            // A program with the key (an agent's way in): loosening refused, saying where; tightening taken.
            let refused = null
            try { await kit.api('/screen-pilot/apps', { app: 'com.tinyspeck.slackmacgap', level: null }) } catch (e) { refused = e }
            let refused2 = null
            try { await kit.api('/screen-pilot/apps', { app: 'com.apple.Terminal', level: 'allow' }) } catch (e) { refused2 = e }
            ok(refused?.status === 403 && refused.j?.code === 'loosen' && /loosened only at Studio, in Bridge AI's own window, while no agent is using the screen/.test(refused.message) && refused2?.status === 403 && (await limits()).apps.find((a) => a.id === 'com.tinyspeck.slackmacgap')?.level === 'never', 'loosening from a program with the key (as an agent would ask): refused, saying where it\'s done; nothing changed', refused?.message)
            const tight = await kit.api('/screen-pilot/apps', { app: 'com.1password.1password', level: 'never' })
            ok(tight.level === 'never', 'tightening from anywhere: taken', tight.level)
            let read = null
            try { await kit.api('/screen-pilot/apps') } catch (e) { read = e.status }
            ok(read === 403, 'the list itself is a person\'s: a program with the key isn\'t shown which apps are here')
            await kit.app('/screen-pilot/apps', { app: 'com.1password.1password', level: null })
            const srv = fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8')
            ok(/const loosen = signWindow\(req\) && !remote\.heldForAgent\(\)/.test(srv), 'loosening needs the app\'s window here with no agent holding the screen (it could click there): the route\'s own check')
            await p.keyboard.press('Escape')
            await until(async () => !(await p.locator('.modal.settings').count()), 5000, 100)
            await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'app-limits' } })))
            await until(async () => (await row(sec, 'com.tinyspeck.slackmacgap').count()) === 1, 8000, 150)
          }
          if (width < 500) {
            const pf = await phoneFaults(p, '.modal.settings [data-setting="app-limits"]')
            ok(!Object.keys(pf).length, `${width} ${mode}: App Limits fits (nothing past its edge, cut off or covered)`, pf)
          }
          await sec.scrollIntoViewIfNeeded().catch(() => {})
          await shot(p, `${tag}computer-use-app-limits-${width}-${mode}`)
          await keep(p, `app-limits-${width}-${mode}`)
          ok(!real(errors).length, `${width} ${mode}: no page errors`, errors)
          await ctx.close()
        }
      }
      // On a phone: read only, saying it's changed at the computer.
      const v = await phone('light')
      await v.f.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'app-limits' } })))
      const ps = v.f.locator('[data-setting="app-limits"]')
      ok(!!(await until(async () => (await ps.locator('.st-limit').count()) >= 3, 15000, 200)), 'the phone: App Limits, the same apps', await ps.innerText().catch(() => ''))
      ok(await ps.locator('select, button').count() === 0 && /Changed at Studio, in Bridge AI's own window\./.test(await ps.innerText()) && /Never/.test(await ps.locator('.st-limit[data-app="com.tinyspeck.slackmacgap"]').innerText()), 'read only on the phone, each one\'s limit, said as changed at the computer', await ps.innerText().catch(() => ''))
      const pf = await phoneFaults(v.f, '[data-setting="app-limits"]')
      ok(!Object.keys(pf).length, 'the phone\'s App Limits fits', pf)
      await ps.scrollIntoViewIfNeeded().catch(() => {})
      await shot(v.p, `${tag}computer-use-app-limits-phone`)
      await keep(v.p, 'app-limits-phone-390-light')
      ok(!real(v.errors).length, 'no page errors on the phone', v.errors)
      await v.ctx.close()
    })
  }
  // ---------- pictures: the setup with one missing, then all ticked (Settings › Permissions), 1280 and 390 ----------
  if (IS_MAC) {
    await part('pictures of the setup', async () => {
      for (const width of [1280, 390]) {
        for (const mode of ['light', 'dark']) {
          fs.writeFileSync(path.join(bin, 'callwatch.json'), JSON.stringify({ screen: false }))
          await until(async () => (await kit.app('/screen-pilot/models?fresh=1')).setup?.screen === false, 10000, 300)
          const { ctx, p, errors } = await page(b, kit.url, { mode, width, height: width > 500 ? 800 : 844, window: kit.windowSecret })
          await p.locator('.rail-nav-btn[data-place="computer-use"], .tabbar, .mini-nav').first().waitFor({ timeout: 20000 }).catch(() => {})
          // (The phone paired earlier: kept, so its line isn't in the pictures.)
          for (let i = 0; i < 3 && await p.locator('button', { hasText: /^Keep$/ }).first().isVisible().catch(() => false); i++) await p.locator('button', { hasText: /^Keep$/ }).first().click().catch(() => {})
          // (As the desktop app shows it: its buttons, and where Bridge AI Screen is for +.)
          await p.evaluate(() => {
            window.bridgeApp = {
              desktop: true, platform: 'darwin',
              permission: { kinds: async () => ['screen', 'accessibility'], status: async () => 'ask', ask: async () => 'asked', open: async () => 'opened', reset: async () => null, canReset: async () => false },
              screenHandover: async () => ({ pending: [], instead: [], lost: [], helperPath: '/Applications/Bridge AI.app/Contents/Helpers/Bridge AI Screen.app' }),
              onScreenHandover: () => () => {},
              screenHandoverAsk: async () => 'asked',
            }
          })
          await listening(p, 'bridge-open-screen-pilot')
          await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-screen-pilot')))
          await opened(p)
          const one = await until(async () => { const l = await listOf(p); return l.map((x) => x.id).join() === 'screen' && !l[0].done && l }, 10000, 150)
          ok(!!one, `${width} ${mode}: Screen Recording missing, the rest ticked`, await listOf(p))
          if (width < 500) {
            const pf = await phoneFaults(p, '.sp-panel')
            ok(!Object.keys(pf).length, `${width} ${mode}: the setup fits (nothing past its edge, cut off or covered)`, pf)
          }
          await shot(p, `${tag}computer-use-setup-${width}-${mode}-missing`)
          await keep(p, `setup-${width}-${mode}-missing`)
          fs.writeFileSync(path.join(bin, 'callwatch.json'), JSON.stringify({ screen: true }))
          ok(!!(await until(async () => !(await p.locator('.sp-setup').count()) && await p.locator('.sp-ready').isVisible().catch(() => false), 12000, 150)), `${width} ${mode}: ticked by itself, then straight into the task`)
          await keep(p, `setup-${width}-${mode}-ready`)
          await closeBox(p)
          await listening(p, 'bridge-open-settings')
          await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'computer-use-setup' } })))
          const perms = p.locator('.modal.settings .perm-panel[data-focus="computer-use"]')
          ok(!!(await until(async () => /Ready for Computer Use/.test(await perms.innerText().catch(() => '')) && (await perms.locator('.sp-setup-item.done[data-item]').count()) === WITH_MODEL.length, 10000, 150)), `${width} ${mode}: Settings › Permissions, all of it ticked`)
          await perms.scrollIntoViewIfNeeded().catch(() => {})
          await shot(p, `${tag}computer-use-setup-${width}-${mode}-all-ticked`)
          await keep(p, `setup-${width}-${mode}-all-ticked`)
          ok(!real(errors).length, `${width} ${mode}: no page errors`, errors)
          await ctx.close()
        }
      }
    })
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
  model.stop()
  relay.stop()
}
process.exit(done().fail ? 1 : 0)
