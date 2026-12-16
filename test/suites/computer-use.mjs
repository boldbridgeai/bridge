// Computer Use found and started without the manual (src/components/ScreenPilot.jsx; its server
// keeps the name it had, server/screenpilot.js), in the browser named by BRIDGE_TEST_BROWSER:
//   the way in on a computer: Computer Use in the sidebar under Tools (an icon and its name, colour in
//     the icon only), and in the folded sidebar; ⌘K's Computer Use; Settings › Devices & Access ›
//     Remote Access › Open Computer Use; each opens its box, named Computer Use;
//   on a phone (through the relay): More › Computer Use, which opens the box beside the computer's
//     screen in Remote Screen;
//   the first run, inside the box: before the task, what's missing (Remote Screen and Preview; on a
//     Mac, Screen Recording and Accessibility for Bridge AI Screen; a model that can see pictures),
//     each with why and one click (Turn On; System Settings at Bridge AI Screen's own pane, macOS
//     asked first; Settings at Model Providers), ticked by itself once it's done, from the computer
//     and on the phone alike (there, said as done at the computer). Nothing listed until the box is
//     opened; once all are ticked, Ready, and the list never comes back;
//   no silent failures: a browser tab that isn't the app's window, and Remote Screen and Preview
//     turned off after the list went, each said in the box with what fixes it;
//   Settings search (⌘K's Settings) finds it by "computer use", "control my computer", "screen agent"
//     and "use my screen".
// Nothing real is seen or pressed (the screen is the server's own picture, the input helper writes to
// a file), macOS is stood in for (callwatch's answer for Screen Recording, a file for Accessibility,
// the desktop app's System Settings), and the only model is the stand-in. Pictures at 1280 (light and
// dark), and of the phone at 390 (light and dark).
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startRelay, startModel, checks, until, browser, page, shot, phoneFaults, withoutCutOff, browserNotice, IS_MAC, listening } from '../lib/harness.mjs'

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
    // (No model of this computer's own is found: a local one on its usual port isn't asked.)
    return { BRIDGE_COMPUTER_NAME: 'Studio', BRIDGE_TEST_SCREEN: 'fake', BRIDGE_TEST_INPUT: inputs, BRIDGE_CALLWATCH: cw, OLLAMA_HOST: 'http://127.0.0.1:9', LM_STUDIO_BASE_URL: 'http://127.0.0.1:9/v1' }
  },
})
const real = (errors) => withoutCutOff(errors).filter((e) => !/\/api\/\S+ due to access control checks|^Error: (Reconnecting to your computer|Connection lost)/.test(e) && !browserNotice(e))
// What the list says: each item's id, whether it's ticked, its words, and its button.
const listOf = (p) => p.evaluate(() => [...document.querySelectorAll('.sp-setup-item')].map((e) => ({
  id: e.dataset.item, done: e.dataset.done === '1', text: e.innerText.replace(/\s+/g, ' ').trim(), button: e.querySelector('.sp-setup-act button')?.innerText.trim() || null,
})))
const MISSING = IS_MAC ? ['remote', 'screen', 'access', 'model'] : ['remote', 'model']
const box = (p) => p.locator('.sp-panel')
const opened = async (p) => !!(await until(async () => (await box(p).isVisible().catch(() => false)) && (await p.locator('.sp-title-wrap b').innerText().catch(() => '')) === 'Computer Use', 8000, 100))
const closeBox = async (p) => { await p.locator('.sp-close').click(); return !!(await until(async () => !(await box(p).count()), 5000, 100)) }
const ticked = (p, id, ms = 12000) => until(async () => (await listOf(p)).find((x) => x.id === id)?.done === true, ms, 200)
const desk = (mode) => page(b, kit.url, { mode, width: 1280, height: 800, window: kit.windowSecret })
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
  const frame = () => p.frames().find((f) => f !== p.mainFrame() && f.url().startsWith(relay.url))
  await until(() => frame()?.locator('.tabbar [role="tab"]').count(), 30000, 200)
  return { ctx, p, f: frame(), errors }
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
      ok(/^Before the first task$/.test(await p.locator('.sp-setup-head').innerText().catch(() => '')) && await p.locator('.sp-input').isVisible(), `${mode}: headed, over the task box`)
      if (mode === 'light') {
        const by = Object.fromEntries(list.map((x) => [x.id, x]))
        ok(/Remote Screen and Preview/.test(by.remote?.text) && /only for a task you give it/.test(by.remote?.text) && by.remote?.button === 'Turn On', 'Remote Screen and Preview: why, and Turn On', by.remote)
        if (IS_MAC) {
          ok(/Screen Recording for Bridge AI Screen/.test(by.screen?.text) && /So it can see the screen/.test(by.screen?.text) && /Turn on Bridge AI Screen in System Settings › Privacy & Security › Screen & System Audio Recording\./.test(by.screen?.text), 'Screen Recording: why, and where (no desktop app here to open it)', by.screen)
          ok(/Accessibility for Bridge AI Screen/.test(by.access?.text) && /So it can click and type/.test(by.access?.text) && /System Settings › Privacy & Security › Accessibility/.test(by.access?.text), 'Accessibility: why, and where', by.access)
        }
        ok(/A model that can see pictures/.test(by.model?.text) && /none of your models can see them yet/.test(by.model?.text) && /Settings › Agents & Models › Model Providers/.test(by.model?.text) && by.model?.button === 'Add One', 'a model that can see pictures: why, where, and Add One', by.model)
        ok(!(await p.locator('.sp-need').count()), 'what the list says isn\'t said again under it')
        ok(/An agent gets Computer Use too: @screen in its message\./.test(await p.locator('.sp-empty').innerText()), 'and how an agent gets it: @screen')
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
      const list = await until(async () => { const l = await listOf(f); return l.length === MISSING.length && l }, 10000, 150) || await listOf(f)
      ok(list.map((x) => x.id).join() === MISSING.join() && list.every((x) => !x.done), `${mode}: the same list, none of it ticked`, list)
      const remote = list.find((x) => x.id === 'remote')
      ok(/Turned on at Studio itself, in Settings › Devices & Access › Remote Access › Remote Screen and Preview\./.test(remote?.text) && !remote?.button, `${mode}: what's done at the computer is said so, with no button that can't work here`, remote)
      if (IS_MAC) ok(list.filter((x) => x.id === 'screen' || x.id === 'access').every((x) => /Turned on at Studio itself: Bridge AI Screen, in System Settings › Privacy & Security › /.test(x.text) && !x.button), `${mode}: Bridge AI Screen's permissions too, at Studio`, list)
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
    // Remote Screen and Preview: Turn On, here.
    await p.locator('.sp-setup-item[data-item="remote"] button', { hasText: 'Turn On' }).click()
    ok(!!(await ticked(p, 'remote')) && (await kit.api('/config')).features?.['remote-screen'] === true, 'Turn On: Remote Screen and Preview is on, and ticked by itself')
    if (ph) ok(!!(await ticked(ph.f, 'remote', 15000)), 'and on the phone, ticked by itself too')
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
      ok(!!(await until(async () => (await p.evaluate(() => window.__perm.join())) === 'ask:screen,open:screen', 5000, 100)), 'macOS asked for Bridge AI Screen, then System Settings at Screen & System Audio Recording', await p.evaluate(() => window.__perm))
      ok(!(await listOf(p)).find((x) => x.id === 'screen')?.done, 'not ticked while it\'s still off')
      fs.writeFileSync(path.join(bin, 'callwatch.json'), JSON.stringify({ screen: true }))
      ok(!!(await ticked(p, 'screen')), 'turned on in System Settings: ticked by itself')
      await p.locator('.sp-setup-item[data-item="access"] button', { hasText: 'Open System Settings' }).click()
      ok(!!(await until(async () => (await p.evaluate(() => window.__perm.join())) === 'ask:screen,open:screen,ask:accessibility,open:accessibility', 5000, 100)), 'Accessibility: asked, then System Settings at Accessibility', await p.evaluate(() => window.__perm))
      fs.rmSync(`${inputs}.noax`, { force: true })
      ok(!!(await ticked(p, 'access')), 'turned on there: ticked by itself')
      if (ph) ok(!!(await until(async () => (await listOf(ph.f)).filter((x) => x.done).map((x) => x.id).join() === 'remote,screen,access', 15000, 200)), 'the phone\'s list ticks them too', await listOf(ph.f))
    }
    // A model that can see pictures: Add One goes to Settings at Model Providers.
    await p.locator('.sp-setup-item[data-item="model"] button', { hasText: 'Add One' }).click()
    ok(!!(await until(async () => !(await box(p).count()) && await p.locator('.modal.settings .st-tabs [role="tab"][aria-selected="true"]', { hasText: 'Model Providers' }).isVisible().catch(() => false), 8000, 150)), 'Add One: Settings at Model Providers (the box steps aside)')
    await p.keyboard.press('Escape')
    await until(async () => !(await p.locator('.modal.settings').count()), 5000, 100)
    // Back by ⌘K: the list as it was, the rest ticked.
    await palette(p, 'Computer Use')
    const act = p.locator('.pal-item[data-id="a:screen-pilot"]')
    ok(!!(await until(async () => /Computer Use/.test(await act.innerText().catch(() => '')), 5000, 100)), '⌘K: Computer Use')
    await act.click()
    ok(await opened(p), 'it opens the box')
    const before = await until(async () => { const l = await listOf(p); return l.length === MISSING.length && l }, 10000, 150) || []
    ok(before.filter((x) => !x.done).map((x) => x.id).join() === 'model', 'the list again, only the model left', before)
    await shot(p, `${tag}computer-use-setup-model-left`)
    // One of yours that can see, added (elsewhere: the stand-in's GPT-5): ticked, then Ready.
    await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
    const readyNow = await until(async () => !(await p.locator('.sp-setup').count()) && /Ready\. Say what you want done\./.test(await p.locator('.sp-ready').innerText().catch(() => '')), 15000, 200)
    ok(!!readyNow, 'a model of yours that can see: the last ticked by itself, the list gone, and Ready')
    ok(/gpt-5 · OpenAI/i.test(await p.locator('.sp-select').evaluate((e) => e.selectedOptions[0]?.textContent || '')), 'with that model picked for it', await p.locator('.sp-select').evaluate((e) => [...e.options].map((o) => o.textContent)))
    ok(!(await p.locator('.sp-need').count()), 'and nothing left to say under it')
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
    if (ph) {
      ok(!!(await until(async () => !(await ph.f.locator('.sp-setup').count()) && await ph.f.locator('.sp-ready').isVisible().catch(() => false), 15000, 200)), 'the phone: all of it done, its list gone too, Ready')
      await shot(ph.p, `${tag}computer-use-phone-ready-dark`)
      ok(!real(ph.errors).length, 'no page errors on the phone', ph.errors)
      await ph.ctx.close()
    }
  })

  // ---------- the ready box, dark; the folded sidebar; Settings › Remote Access ----------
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
    for (const q of ['computer use', 'control my computer', 'screen agent', 'use my screen']) {
      await palette(p, q)
      found[q] = !!(await until(() => p.locator('.pal-item[data-id="s:computer-use"]').count(), 6000, 100))
      if (q === 'control my computer') await shot(p, `${tag}computer-use-search`)
      await p.keyboard.press('Escape')
      await until(async () => !(await p.locator('.palette').count()), 3000, 50)
    }
    ok(Object.values(found).every(Boolean), 'Settings search finds it by computer use, control my computer, screen agent and use my screen', found)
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
    // Remote Screen and Preview turned off after the list went: the line says so, with Turn On.
    await kit.app('/settings', { remoteScreen: { on: false } }, 'PATCH')
    const { ctx, p, errors } = await desk('light')
    await p.evaluate(() => localStorage.setItem('cc-computer-use-ready', '1'))
    await p.locator('.rail-nav-btn[data-place="computer-use"]').click({ timeout: 20000 })
    await opened(p)
    const need = p.locator('.sp-need')
    ok(!!(await until(async () => /Remote Screen and Preview is off here\./.test(await need.innerText().catch(() => '')), 8000, 150)) && !(await p.locator('.sp-setup').count()), 'turned off later: no list again, the line says it\'s off', await need.innerText().catch(() => ''))
    await need.locator('button', { hasText: 'Turn On' }).click()
    ok(!!(await until(async () => !(await need.count()) && (await kit.api('/config')).features?.['remote-screen'] === true, 8000, 150)), 'and its Turn On turns it on, the line gone')
    ok(!real(errors).length, 'no page errors', errors)
    await ctx.close()
  })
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
