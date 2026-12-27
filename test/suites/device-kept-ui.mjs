// Keep and Allow where they'd be taken, in the browser named by BRIDGE_TEST_BROWSER, with the app here
// (its own window), a browser tab beside it, a phone this computer keeps, and one it doesn't yet:
// the window and the kept phone offer Keep and Remove for a phone that just paired; the tab says where
// to keep it and offers no button that can't work; the phone that isn't kept isn't asked. One that says
// a name you have already is said to. And the code that pairs a device shows only where it was asked for.
//   Before: the refusal said to keep it on a phone paired with this computer, which had no Keep, and a
//   tab's Keep and Allow were always refused.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startRelay, checks, until, browser, page, shot, asPerson, noServiceWorker } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'

const { ok, done } = checks('device-kept-ui')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const relays = []
const kits = []
const links = []
const kitWith = async (name) => {
  const rel = await startRelay(`kept-ui-${name.toLowerCase()}`)
  relays.push(rel)
  const k = await startKit(`kept-ui-${name.toLowerCase()}`, { window: true, env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(rel.relayFile)); return { BRIDGE_COMPUTER_NAME: name } } })
  kits.push(k)
  k.rel = rel
  await k.api('/setup', { name: 'Tester' })
  return k
}
const settings = async (p, tab) => {
  for (let i = 0; i < 4; i++) {
    await p.evaluate((section) => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section } })), tab)
    if (await until(() => p.locator('.modal.settings').count(), 2500, 100)) return
  }
}
const words = async (l) => (await l.innerText().catch(() => '')).replace(/\s+/g, ' ')
const WHERE = 'Keep it in the Bridge AI app on Studio, or on a phone paired with it.'
const NAMED = 'Another device here is already called Pocket. If you didn\'t just pair this one, remove it.'

try {
  const [studio, desk] = [await kitWith('Studio'), await kitWith('Desk')]
  ok(!!(await until(async () => (await Promise.all(kits.map((k) => k.api('/relay')))).every((x) => x.online), 20000)), 'each is connected to its relay')
  const list = async () => (await studio.api('/relay')).devices
  const pair = async (name) => {
    const c = await linkAs(studio.rel.url, { code: (await studio.api('/relay/pair', {})).pairing.code, name, about: { name } })
    links.push(c)
    await until(async () => (await list()).some((d) => d.id === c.deviceId), 10000, 100)
    return c
  }
  const mine = await pair('Pocket')
  await studio.you(`/relay/devices/${mine.deviceId}/keep`, {})
  // A phone's page, as the relay page shows it: what it asks about your devices goes as that phone.
  const onPhone = async (c, { width = 390, mode = 'light' } = {}) => {
    let turn = Promise.resolve()
    const x = await page(b, `${studio.url}/api/config`, {
      phone: true, mode,
      before: async (cx) => {
        await noServiceWorker(cx)
        await cx.route(/\/api\/(machines|relay)([/?]|$)/, async (r) => {
          const q = r.request()
          const u = new URL(q.url())
          const go = turn.then(() => c.request(q.method(), u.pathname + u.search, q.postDataJSON() || undefined))
          turn = go.catch(() => {})
          const a = await go
          await r.fulfill({ status: a.status || 502, contentType: 'application/json', body: JSON.stringify(a.json ?? {}) }).catch(() => {})
        })
      },
    })
    if (width !== 390) await x.p.setViewportSize({ width, height: 700 })
    // (relay: the address it came in at. Without it, Bridge AI takes this page's own for one the computer
    // moved from, and sends the page to the relay.)
    await x.p.evaluate((relay) => {
      window.bridgeRelay = { relay: () => relay, WebSocket: class extends WebSocket { constructor(u) { super(`ws://${location.host}${u}`) } } }
      document.open()
      document.write('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body,iframe{margin:0;border:0;width:100%;height:100%;display:block}</style><iframe id="app" src="/"></iframe>')
      document.close()
    }, studio.rel.url)
    return { ...x, app: x.p.frameLocator('#app'), inApp: () => x.p.frames().find((f) => f !== x.p.mainFrame()) }
  }
  const row = (p, name) => p.locator('.ask-banner .new-device', { hasText: name })
  const fits = (l) => l.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= innerWidth + 1)

  // ---------- one that just paired, called as one you have ----------
  const other = await pair('Pocket')
  await desk.you('/machines/ask', { relay: studio.rel.url, name: 'Studio' })
  await until(async () => (await studio.api('/machines')).asks.some((a) => a.name === 'Desk'), 20000, 200)

  for (const mode of ['light', 'dark']) {
    const w = await page(b, studio.url, { mode, window: studio.windowSecret, width: 1280 })
    const r = row(w.p, 'Pocket')
    await r.waitFor({ timeout: 15000 })
    const ask = w.p.locator('.ask-row', { hasText: 'Desk asks to link' })
    await ask.waitFor({ timeout: 15000 })
    ok((await words(r)).includes(NAMED) && !(await words(r)).includes(WHERE) && await r.getByRole('button', { name: 'Keep' }).count() === 1 && await ask.getByRole('button', { name: 'Allow' }).count() === 1, `${mode}: the app's window offers Keep and Allow, and says one of yours has that name`, [await words(r), await words(ask)])
    await shot(w.p, `${tag}kept-window-${mode}`)
    await w.ctx.close()

    const t = await page(b, studio.url, { mode, width: 1280 })
    const tr = row(t.p, 'Pocket')
    await tr.waitFor({ timeout: 15000 })
    const ta = t.p.locator('.ask-row', { hasText: 'Desk asks to link' })
    ok((await words(tr)).includes(WHERE) && await tr.getByRole('button', { name: 'Keep' }).count() === 0 && await tr.getByRole('button', { name: 'Remove' }).count() === 1, `${mode}: a browser tab beside the app has no Keep: it says where, and Remove works there`, await words(tr))
    ok((await words(ta)).includes('Allow it in the Bridge AI app on Studio, or on a phone paired with it.') && await ta.getByRole('button', { name: 'Allow' }).count() === 0 && await ta.getByRole('button', { name: 'Turn down' }).count() === 1, `${mode}: nor Allow, for a computer that asks to link`, await words(ta))
    await shot(t.p, `${tag}kept-tab-${mode}`)
    await settings(t.p, 'phone')
    const li = t.p.locator('.ph-devices li', { hasText: 'New' })
    await li.waitFor({ timeout: 10000 })
    ok((await words(li)).includes(WHERE) && (await words(li)).includes(NAMED) && await li.getByRole('button', { name: 'Keep' }).count() === 0, `${mode}: the same in Settings › Devices & Access › Phone`, await words(li))
    await li.scrollIntoViewIfNeeded()
    await shot(t.p, `${tag}kept-tab-settings-${mode}`)
    await t.ctx.close()
  }

  // ---------- on a phone ----------
  for (const [width, mode] of [[390, 'light'], [320, 'dark']]) {
    const x = await onPhone(mine, { width, mode })
    const r = row(x.app, 'Pocket')
    await r.waitFor({ timeout: 20000 })
    ok(await r.getByRole('button', { name: 'Keep' }).count() === 1 && await r.getByRole('button', { name: 'Remove' }).count() === 1 && (await words(r)).includes(NAMED) && !(await words(r)).includes(WHERE) && await fits(x.app.locator('.ask-banner').first()), `a phone this computer keeps, ${width} px: Keep and Remove for the new one`, await words(r))
    await shot(x.p, `${tag}kept-phone-${width}-${mode}`)
    await settings(x.inApp(), 'phone')
    const li = x.app.locator('.modal.settings .ph-devices li', { hasText: 'New' })
    await li.waitFor({ timeout: 10000 })
    ok(await li.getByRole('button', { name: 'Keep' }).count() === 1 && await fits(li), `and in its Settings › Devices & Access › Phone, ${width} px`, await words(li))
    await li.scrollIntoViewIfNeeded()
    await shot(x.p, `${tag}kept-phone-settings-${width}-${mode}`)
    await x.ctx.close()
  }
  const no = await onPhone(other)
  await no.app.locator('.ask-row', { hasText: 'Desk asks to link' }).waitFor({ timeout: 20000 })
  ok(await row(no.app, 'Pocket').count() === 0 && await no.app.getByRole('button', { name: 'Allow' }).count() === 0, 'the phone that isn\'t kept yet isn\'t asked to keep itself, nor to allow a computer')
  await no.ctx.close()
  const x = await onPhone(mine)
  const r = row(x.app, 'Pocket')
  await r.waitFor({ timeout: 20000 })
  await until(async () => !(await x.app.locator('.ask-banner.arriving').count()), 5000, 100)
  await r.getByRole('button', { name: 'Keep' }).tap()
  ok(!!(await until(async () => !(await list()).find((d) => d.id === other.deviceId)?.fresh && !(await r.count()), 10000, 200)), 'Keep, tapped on the phone: it\'s kept, and the notice goes')
  const third = await pair('Visitor')
  const v = row(x.app, 'Visitor')
  await v.waitFor({ timeout: 20000 })
  await until(async () => !(await x.app.locator('.ask-banner.arriving').count()), 5000, 100)
  await v.getByRole('button', { name: 'Remove' }).tap()
  ok(!!(await until(async () => !(await list()).some((d) => d.id === third.deviceId) && !(await v.count()), 10000, 200)), 'Remove, tapped there: it\'s turned away', await words(x.app.locator('.ask-banner').first()))
  await x.ctx.close()

  // ---------- the code, where it was asked for ----------
  const w = await page(b, studio.url, { window: studio.windowSecret })
  const t = await page(b, studio.url, {})
  for (const p of [w.p, t.p]) { await p.waitForSelector('.rail-nav-btn', { timeout: 15000 }); await settings(p, 'phone') }
  const button = (p) => p.locator('[data-setting="relay"] button', { hasText: /Pair a device|Add another device/ })
  const shown = async (p) => (await p.locator('.ph-code .mono').innerText().catch(() => '')).trim()
  await button(w.p).click()
  const code = await until(() => shown(w.p), 10000, 100)
  await t.p.reload()
  await settings(t.p, 'phone')
  await button(t.p).waitFor({ timeout: 10000 })
  ok(!!code && !(await shown(t.p)) && !(await asPerson(studio, { cookieOnly: true })('/relay')).pairing, 'asked for in the window, it isn\'t in a tab')
  await w.p.waitForTimeout(4000)
  ok(await shown(w.p) === code, 'control: the window goes on showing it')
  await button(t.p).click()
  const theirs = await until(() => shown(t.p), 10000, 100)
  await t.p.waitForTimeout(4000)
  ok(!!theirs && theirs !== code && await shown(t.p) === theirs && !(await shown(w.p)), 'one asked for in a tab goes on showing there, and not in the window')
  const errors = [...w.errors, ...t.errors]
  ok(!errors.length, 'no page errors', errors)
  await w.ctx.close()
  await t.ctx.close()
} catch (e) { ok(false, `the suite stopped: ${e.stack}`) } finally {
  await b.close().catch(() => {})
  for (const c of links) try { c.close() } catch { /* closed */ }
  for (const k of kits) k.stop()
  for (const r of relays) r.stop()
}
process.exit(done().fail ? 1 : 0)
