// Pass It's screens (src/components/settings/PassIt.jsx): Settings › Devices & Access › Pass It on
// the computer, light and dark, wide and at a phone's width; and on a phone paired through the relay
// (stand-ins/relay.mjs), in the browser that runs this (WebKit and Chromium): where things can go,
// what was passed today, Paste From the computer, the box, and what's for the phone, to copy. Its
// settings: in a browser tab on the computer, as they are and not to be ticked, saying where they
// change; in the computer's own app window and on the phone, to change (phones taking what's copied
// there is off until it's ticked, and Paste From the computer shows only then). Then
// the phone apps' own clipboard, stood in for: what Android marks sensitive and what the iPhone's
// pasteboard marks Concealed never leave the phone, even when the app hands it over; plain words do.
// Nothing wider than the screen, no page errors; pictures of each in test/.out/shots.
import fs from 'node:fs'
import path from 'node:path'
import { OUT, startKit, startRelay, checks, until, browser, page, shot, asWindow, browserNotice, phoneSaw, phoneNotes, withoutLinkDrop } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'

const { ok, done } = checks('pass-it-ui')
const clip = path.join(OUT, 'kits', `pass-it-ui-clipboard-${process.pid}.json`)
const setClip = (o) => { let n = 0; try { n = JSON.parse(fs.readFileSync(clip, 'utf8')).count || 0 } catch { /* first */ } fs.writeFileSync(clip, JSON.stringify({ os: 'mac', types: ['public.utf8-plain-text'], ...o, count: n + 1 })) }
let a = null
let ra = null
let bw = null
try {
  fs.mkdirSync(path.dirname(clip), { recursive: true })
  setClip({ text: '' })
  ra = await startRelay('pass-it-ui')
  a = await startKit('pass-it-ui', { window: true, config: { setupDone: true }, env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(ra.relayFile)); return { BRIDGE_COMPUTER_NAME: 'Studio', BRIDGE_TEST_CLIPBOARD: clip, BRIDGE_PASSIT_RETRY_MS: '1000' } } })
  ok(!!(await until(async () => (await a.api('/relay')).online, 20000)), 'Studio is connected to its relay')
  // A phone of Studio's to pass to (paired in Node, kept).
  const pocket = await linkAs(ra.url, { code: (await a.api('/relay/pair', {})).pairing.code, name: 'Pocket', about: { name: 'Pocket' } })
  await pocket.request('GET', '/api/version')
  await a.api(`/relay/devices/${pocket.deviceId}/keep`, {})
  const { b, which } = await browser()
  bw = b
  const items = async () => (await a.api('/passit')).items
  const wide = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

  // ---------- the computer ----------
  for (const mode of ['light', 'dark']) {
    const { ctx, p, errors } = await page(b, `${a.url}/?settings=passit`, { mode })
    const sec = p.locator('[data-setting="passit-send"]')
    await sec.waitFor({ timeout: 20000 })
    if (mode === 'light') {
      ok(await p.getByRole('tab', { name: 'Pass It' }).count() > 0 || await p.getByText('Pass It', { exact: true }).count() > 0, 'Settings › Devices & Access has Pass It, in Title Case')
      ok(await sec.getByRole('radio', { name: /Pocket/ }).count() === 1 && await sec.getByRole('button', { name: 'Pass What I Copied' }).isVisible() && await sec.getByRole('button', { name: 'Choose a File' }).isVisible(), 'where things can go (Pocket), Pass What I Copied and Choose a File')
      ok(await p.getByText('Nothing passed yet.', { exact: false }).isVisible(), 'an empty list says what to do')
      ok(await p.locator('[data-setting="passit-auto"]').isVisible() && await p.getByText('Link another computer in Computers', { exact: false }).isVisible(), 'Copy Here, Paste There is here, and with no other computer it says how to get one')
      // A browser tab here isn't the app's window: the settings as they are, none to tick, and where
      // they change.
      const phones = p.locator('[data-setting="passit-phones"] input')
      const why = p.locator('[data-setting="passit-auto"] [data-why="person"]')
      ok(await why.isVisible() && /changed in the Bridge AI app on Studio, or on a phone paired with it/.test(await why.innerText()) && await phones.isDisabled() && !(await phones.isChecked()) && await p.getByText('Your phones can take what\'s copied on Studio', { exact: false }).isVisible(), 'in a browser tab: the settings as they are (phones taking what\'s copied on Studio: off, as a fresh install has it), saying where they change', await why.innerText().catch(() => null))
      ok(await p.locator('.pi input[type="checkbox"]:not([disabled])').count() === 0, 'and nothing there to tick that would do nothing')
      setClip({ text: 'https://example.com/boarding-pass' })
      await sec.getByRole('button', { name: 'Pass What I Copied' }).click()
      await p.getByText('Waiting for Pocket', { exact: false }).first().waitFor({ timeout: 10000 })
      ok((await items()).some((i) => i.kind === 'link' && i.to.name === 'Pocket' && i.state === 'waiting'), 'Pass What I Copied: the link waits for Pocket, and says so')
      await sec.getByRole('textbox').fill('Gate 32, boarding 10:05')
      await sec.getByRole('button', { name: 'Pass It' }).click()
      await until(async () => (await items()).length === 2, 8000)
      setClip({ types: ['public.utf8-plain-text', 'org.nspasteboard.ConcealedType'], text: 'hunter2' })
      await sec.getByRole('button', { name: 'Pass What I Copied' }).click()
      await p.getByText('marked as a password', { exact: false }).waitFor({ timeout: 8000 })
      ok((await items()).length === 2, 'a password manager\'s copy: said, and not passed')
      await p.getByText('Gate 32, boarding 10:05').waitFor({ timeout: 8000 })
      ok(await p.locator('.pi-item').count() === 2, 'Passed Today lists both, newest first, each with where it went and how it\'s doing')
    }
    ok(await wide(p) <= 0, `nothing wider than the window (${mode})`)
    await shot(p, `pass-it-computer-${mode}-${which}`)
    ok(!errors.length, `no page errors (${mode})`, errors)
    await ctx.close()
  }
  // The computer's own app window: the settings to change, and nothing said about where.
  for (const mode of ['light', 'dark']) {
    const { ctx, p, errors } = await page(b, `${a.url}/?settings=passit`, { mode, before: (c) => asWindow(c, a.windowSecret) })
    const phones = p.locator('[data-setting="passit-phones"] input')
    await phones.waitFor({ timeout: 20000 })
    if (mode === 'light') {
      ok(!(await p.locator('[data-why="person"]').count()) && await phones.isEnabled() && !(await phones.isChecked()), 'in Studio\'s own app window: the settings to change')
      await phones.click()
      ok(!!(await until(async () => (await a.api('/passit')).settings.phonesTake === true, 8000)) && !!(await until(() => phones.isChecked(), 5000, 100)), 'Your phones can take what\'s copied on Studio: ticked in the window, it\'s on')
    }
    await shot(p, `pass-it-window-${mode}-${which}`)
    ok(!errors.length, `no page errors in the window (${mode})`, errors)
    await ctx.close()
  }
  // The computer's page at a phone's width (a browser on a phone through Tailscale, a narrow window).
  {
    const { ctx, p, errors } = await page(b, `${a.url}/?settings=passit`, { phone: true })
    await p.locator('[data-setting="passit-send"]').waitFor({ timeout: 20000 })
    ok(await wide(p) <= 0, 'at a phone\'s width: nothing wider than the screen')
    await shot(p, `pass-it-computer-narrow-${which}`)
    ok(!errors.length, 'no page errors at a phone\'s width', errors)
    await ctx.close()
  }

  // ---------- a phone, paired through the relay ----------
  // native: the phone apps' own clipboard, stood in for in Bridge AI's frame (what each app answers).
  const phone = async (label, { mode = 'light', native = null } = {}) => {
    const code = (await a.api('/relay/pair', {})).pairing.code
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2, colorScheme: mode })
    await ctx.addInitScript((m) => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); localStorage.setItem('cc-ai-setup', JSON.stringify({ computer: 'asked' })); localStorage.setItem('cc-appearance', JSON.stringify({ mode: m, theme: 'sky', text: 'm' })) } catch { /* no storage */ } }, mode)
    if (native) await ctx.addInitScript(native)
    await phoneNotes(ctx)
    const p = await ctx.newPage()
    const errors = []
    p.on('pageerror', (e) => { if (!browserNotice(e.message)) errors.push(e.message) })
    await p.goto(`${ra.url}/#pair=${code}`, { waitUntil: 'commit' })
    await p.locator('#pair-go').click({ timeout: 15000 })
    const app = () => p.frames().find((f) => f !== p.mainFrame() && f.url().startsWith(ra.url))
    const opened = await until(() => app()?.evaluate(() => fetch('/api/version').then((x) => x.ok)), 30000, 200)
    ok(!!opened, `${label}: paired, and Bridge AI is open in it`, opened ? undefined : await phoneSaw(p))
    const fresh = (await a.api('/relay')).devices.find((d) => d.fresh && d.kind !== 'computer')
    if (fresh) await a.api(`/relay/devices/${fresh.id}/keep`, {})
    // (Asked again until Bridge AI in the frame is listening: it may still be starting.)
    const shown = await until(async () => {
      await app().evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'passit' } })))
      return app().locator('[data-setting="passit-send"]').isVisible()
    }, 30000, 1000)
    if (!shown) throw new Error(`Pass It didn't open on the phone: ${await app().evaluate(() => document.body.innerText.slice(0, 400)).catch((e) => e.message)}`)
    return { ctx, p, app, errors, id: fresh?.id }
  }
  for (const mode of ['light', 'dark']) {
    const ph = await phone(`the phone (${mode})`, { mode })
    const f = ph.app()
    const sec = f.locator('[data-setting="passit-send"]')
    if (mode === 'light') {
      await sec.getByRole('radio').first().waitFor({ timeout: 10000 }).catch(() => {})
      const radios = await sec.getByRole('radio').allInnerTexts()
      ok(/Studio/.test(radios[0] || '') && radios.some((r) => /Pocket/.test(r)), 'on the phone: Studio first, then Studio\'s other devices', radios)
      ok(!(await sec.getByRole('button', { name: 'Pass What I Copied' }).count()) && await sec.getByRole('textbox').isVisible(), 'in a phone\'s browser, no clipboard read: the box to paste into instead')
      const phones = f.locator('[data-setting="passit-phones"] input')
      ok(await f.getByRole('button', { name: 'Paste From Studio' }).isVisible() && await phones.isEnabled() && await phones.isChecked() && !(await f.locator('[data-why="person"]').count()), 'Paste From Studio is there, and Pass It\'s settings, to change from this phone (paired with Studio)')
      await phones.click()
      await f.getByRole('button', { name: 'Paste From Studio' }).waitFor({ state: 'detached', timeout: 10000 }).catch(() => {})
      ok((await a.api('/passit')).settings.phonesTake === false && !(await f.getByRole('button', { name: 'Paste From Studio' }).count()), 'unticked on the phone: off on Studio, and Paste From Studio goes')
      await phones.click()
      await f.getByRole('button', { name: 'Paste From Studio' }).waitFor({ timeout: 10000 }).catch(() => {})
      ok((await a.api('/passit')).settings.phonesTake === true && await f.getByRole('button', { name: 'Paste From Studio' }).isVisible(), 'ticked again on the phone: on, and Paste From Studio is back')
      // What Studio passes to this phone: there to copy.
      await a.api('/passit/send', { to: ph.id, kind: 'text', text: 'Copied on Studio for this phone' })
      await f.getByText('Copied on Studio for this phone').waitFor({ timeout: 15000 })
      const row = f.locator('.pi-item', { hasText: 'Copied on Studio for this phone' })
      await row.getByRole('button', { name: 'Copy' }).click()
      ok(!!(await until(async () => (await items()).find((i) => i.text === undefined ? i.preview === 'Copied on Studio for this phone' && i.state === 'delivered' : i.preview === 'Copied on Studio for this phone' && i.state === 'delivered'), 10000)), 'what Studio passed to the phone: copied on the phone, and delivered on Studio')
      // Paste From Studio: what's copied there now.
      setClip({ text: 'Copied on Studio a moment ago' })
      await f.getByRole('button', { name: 'Paste From Studio' }).click()
      await f.locator('[data-setting="passit-from"] .st-note').waitFor({ timeout: 10000 })
      ok((await items()).some((i) => i.pulled && i.preview === 'Copied on Studio a moment ago'), 'Paste From Studio: taken, and Studio lists it', await f.locator('[data-setting="passit-from"] .st-note').innerText())
      // The box: to Studio.
      await sec.getByRole('textbox').fill('Typed on the phone')
      await sec.getByRole('button', { name: 'Pass It' }).click()
      ok(!!(await until(async () => (await items()).some((i) => i.way === 'in' && i.preview === 'Typed on the phone'), 10000)), 'typed on the phone, passed to Studio')
      ok(await f.locator('.pi-item').count() >= 2, 'the phone lists what it passed and what was passed to it')
    }
    ok(await f.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 0, `on the phone, nothing wider than the screen (${mode})`)
    const small = await f.evaluate(() => [...document.querySelectorAll('.pi button, .pi a.ghost-btn')].filter((x) => x.offsetParent && x.getBoundingClientRect().height < 40).map((x) => x.textContent.trim() || x.getAttribute('aria-label')))
    ok(!small.length || which !== 'chromium', `every button a thumb can hit (40 px) (${mode})`, small)
    await shot(ph.p, `pass-it-phone-${mode}-${which}`)
    ok(!withoutLinkDrop(ph.errors).length, `no page errors on the phone (${mode})`, ph.errors)
    await ph.ctx.close()
  }

  // ---------- the apps' own clipboard, on a tap ----------
  // (In Bridge AI's frame only, as the apps give it there.)
  const android = () => {
    if (window === window.top) return
    window.__clip = []
    window.bridgeAndroid = { recording: () => {}, clip: (id) => setTimeout(() => window.dispatchEvent(new CustomEvent('bridge-clipboard', { detail: { id, ...(window.__clip.shift() || {}) } })), 50) }
  }
  {
    const ph = await phone('the Android app', { native: android })
    const f = ph.app()
    const sec = f.locator('[data-setting="passit-send"]')
    const before = (await items()).length
    await f.evaluate(() => { window.__clip.push({ os: 'android', sensitive: true, kind: 'text', text: 'hunter2-android' }) })
    await sec.getByRole('button', { name: 'Pass What I Copied' }).click()
    await f.getByText('marked as sensitive', { exact: false }).waitFor({ timeout: 8000 })
    ok((await items()).length === before, 'Android: a clip marked EXTRA_IS_SENSITIVE is said, and nothing leaves the phone (even handed over by the app)')
    await f.evaluate(() => { window.__clip.push({ os: 'android', sensitive: false, kind: 'text', text: 'Copied on Android' }) })
    await sec.getByRole('button', { name: 'Pass What I Copied' }).click()
    ok(!!(await until(async () => (await items()).some((i) => i.way === 'in' && i.preview === 'Copied on Android'), 10000)), 'Android: plain words, read on the tap, passed to Studio')
    await shot(ph.p, `pass-it-android-${which}`)
    await ph.ctx.close()
  }
  const ios = () => {
    if (window === window.top) return
    window.__clip = []
    window.bridgeNative = { platform: 'ios', post: (m) => { if (m.type === 'clipboard') setTimeout(() => window.dispatchEvent(new CustomEvent('bridge-clipboard', { detail: { id: m.id, ...(window.__clip.shift() || {}) } })), 50) } }
  }
  {
    const ph = await phone('the iPhone app', { native: ios })
    const f = ph.app()
    const sec = f.locator('[data-setting="passit-send"]')
    const before = (await items()).length
    await f.evaluate(() => { window.__clip.push({ os: 'ios', types: ['public.utf8-plain-text', 'org.nspasteboard.ConcealedType'], kind: 'text', text: 'hunter2-ios' }) })
    await sec.getByRole('button', { name: 'Pass What I Copied' }).click()
    await f.getByText('marked as a password', { exact: false }).waitFor({ timeout: 8000 })
    ok((await items()).length === before, 'iPhone: a Concealed pasteboard item is said, and nothing leaves the phone')
    await f.evaluate(() => { window.__clip.push({ os: 'ios', types: ['public.utf8-plain-text'], kind: 'text', text: 'Copied on the iPhone' }) })
    await sec.getByRole('button', { name: 'Pass What I Copied' }).click()
    ok(!!(await until(async () => (await items()).some((i) => i.way === 'in' && i.preview === 'Copied on the iPhone'), 10000)), 'iPhone: plain words, read on the tap, passed to Studio')
    await ph.ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  if (a) console.log(a.log().slice(-2000))
} finally {
  await bw?.close().catch(() => {})
  a?.stop()
  ra?.stop()
  fs.rmSync(clip, { force: true })
}
process.exit(done().fail ? 1 : 0)
