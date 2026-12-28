// Keep and Allow where they'd be taken, in the browser named by BRIDGE_TEST_BROWSER, with the app here
// (its own window), a browser tab beside it, a phone this computer keeps, and one it doesn't yet:
// the window and the kept phone offer Keep and Remove for a phone that just paired; the tab says where
// to keep it and offers no button that can't work; the phone that isn't kept isn't asked. One that says
// a name you have already is said to. And the code that pairs a device shows only where it was asked for.
//   Before: the refusal said to keep it on a phone paired with this computer, which had no Keep, and a
//   tab's Keep and Allow were always refused.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startRelay, checks, until, browser, page, shot, asPerson, noServiceWorker, withoutCutOff } from '../lib/harness.mjs'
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
  // (by: who asks for the code it pairs with: a program, or the app's window.)
  const pair = async (name, by = studio.api) => {
    const c = await linkAs(studio.rel.url, { code: (await by('/relay/pair', {})).pairing.code, name, about: { name } })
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
  // (With a code a program asked for; and one beside it with a code the window asked for.)
  const other = await pair('Pocket')
  const asked = await pair('Kitchen', studio.you)
  const ODD = 'It paired with a code that wasn\'t asked for here. Keep it only if you did this.'
  const buttons = async (l) => (await l.locator('button').allInnerTexts()).map((x) => x.trim())
  await desk.you('/machines/ask', { relay: studio.rel.url, name: 'Studio' })
  await until(async () => (await studio.api('/machines')).asks.some((a) => a.name === 'Desk'), 20000, 200)

  for (const mode of ['light', 'dark']) {
    const w = await page(b, studio.url, { mode, window: studio.windowSecret, width: 1280 })
    const r = row(w.p, 'Pocket')
    await r.waitFor({ timeout: 15000 })
    const ask = w.p.locator('.ask-row', { hasText: 'Desk asks to link' })
    await ask.waitFor({ timeout: 15000 })
    ok((await words(r)).includes(NAMED) && !(await words(r)).includes(WHERE) && await r.getByRole('button', { name: 'Keep' }).count() === 1 && await ask.getByRole('button', { name: 'Allow' }).count() === 1, `${mode}: the app's window offers Keep and Allow, and says one of yours has that name`, [await words(r), await words(ask)])
    const k = row(w.p, 'Kitchen')
    ok((await words(r)).includes(ODD) && (await buttons(r)).join() === 'Remove,Keep' && await r.locator('.btn.primary').count() === 0 && !(await words(k)).includes(ODD) && (await buttons(k)).join() === 'Keep,Remove' && await k.locator('.btn.primary').count() === 1, `${mode}: the one whose code wasn't asked for in the window says so, and Keep isn't its first button; the other as before`, { odd: await words(r), its: await buttons(r), yours: await words(k), order: await buttons(k) })
    await shot(w.p, `${tag}kept-window-${mode}`)
    await settings(w.p, 'phone')
    const [lo, lk] = ['Pocket', 'Kitchen'].map((n) => w.p.locator('.ph-devices li', { hasText: n }).filter({ hasText: 'New' }))
    await lo.waitFor({ timeout: 10000 })
    ok((await words(lo)).includes(ODD) && (await buttons(lo)).join() === 'Remove,Keep' && !(await words(lk)).includes(ODD) && (await buttons(lk)).join() === 'Keep,Remove', `${mode}: the same in Settings › Devices & Access › Phone, in the window`, { odd: await words(lo), its: await buttons(lo), yours: await words(lk), order: await buttons(lk) })
    await lo.scrollIntoViewIfNeeded()
    await shot(w.p, `${tag}kept-window-settings-${mode}`)
    await w.ctx.close()

    const t = await page(b, studio.url, { mode, width: 1280 })
    const tr = row(t.p, 'Pocket')
    await tr.waitFor({ timeout: 15000 })
    const ta = t.p.locator('.ask-row', { hasText: 'Desk asks to link' })
    ok((await words(tr)).includes(WHERE) && await tr.getByRole('button', { name: 'Keep' }).count() === 0 && await tr.getByRole('button', { name: 'Remove' }).count() === 1, `${mode}: a browser tab beside the app has no Keep: it says where, and Remove works there`, await words(tr))
    ok((await words(ta)).includes('Allow it in the Bridge AI app on Studio, or on a phone paired with it.') && await ta.getByRole('button', { name: 'Allow' }).count() === 0 && await ta.getByRole('button', { name: 'Turn down' }).count() === 1, `${mode}: nor Allow, for a computer that asks to link`, await words(ta))
    await shot(t.p, `${tag}kept-tab-${mode}`)
    await settings(t.p, 'phone')
    const li = t.p.locator('.ph-devices li', { hasText: 'New' }).filter({ hasText: 'Pocket' })
    await li.waitFor({ timeout: 10000 })
    ok((await words(li)).includes(WHERE) && (await words(li)).includes(NAMED) && await li.getByRole('button', { name: 'Keep' }).count() === 0, `${mode}: the same in Settings › Devices & Access › Phone`, await words(li))
    await li.scrollIntoViewIfNeeded()
    await shot(t.p, `${tag}kept-tab-settings-${mode}`)
    await t.ctx.close()
  }

  // ---------- on a phone ----------
  await studio.you(`/relay/devices/${asked.deviceId}`, undefined, 'DELETE')
  for (const [width, mode] of [[390, 'light'], [320, 'dark']]) {
    const x = await onPhone(mine, { width, mode })
    const r = row(x.app, 'Pocket')
    await r.waitFor({ timeout: 20000 })
    ok(await r.getByRole('button', { name: 'Keep' }).count() === 1 && await r.getByRole('button', { name: 'Remove' }).count() === 1 && (await words(r)).includes(NAMED) && (await words(r)).includes(ODD) && !(await words(r)).includes(WHERE) && await fits(x.app.locator('.ask-banner').first()), `a phone this computer keeps, ${width} px: Keep and Remove for the new one`, await words(r))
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

  // ---------- one that pairs as the page is looking ----------
  // (Its look at your devices answered just before, and slow to arrive, as through a relay: with the
  // page told of the change meanwhile, it looks again, not a minute later.)
  let slow = null
  const l = await page(b, studio.url, { width: 1280, before: async (cx) => {
    await noServiceWorker(cx)
    await cx.route('**/api/machines', async (r) => { const s = slow; const a = await r.fetch(); if (s) { s.asked = true; await until(() => s.over, 30000, 50) } await r.fulfill({ response: a }).catch(() => {}) })
  } })
  await l.p.waitForSelector('.rail-nav-btn', { timeout: 15000 })
  await l.p.evaluate(() => window.addEventListener('bridge-changed', (e) => { if (e.detail === 'machines') window.__told = true }))
  slow = {}
  await l.p.evaluate(() => window.dispatchEvent(new Event('bridge-machines')))
  await until(() => slow.asked, 10000, 50)
  const soon = await pair('Late')
  const heard = await until(() => l.p.evaluate(() => !!window.__told), 20000, 100)
  slow.over = true
  ok(!!heard && !!(await until(() => row(l.p, 'Late').count(), 10000, 100)), 'one that pairs while the page\'s look at your devices is on its way shows at once', { heard: !!heard })
  await l.ctx.close()
  await studio.api(`/relay/devices/${soon.deviceId}`, undefined, 'DELETE')
  // (And one that pairs just after the first page since Bridge AI started has looked.)
  const { code: ready } = (await desk.api('/relay/pair', {})).pairing
  let looked = false
  const f = await page(b, desk.url, { width: 1280, before: async (cx) => { await noServiceWorker(cx); cx.on('response', (r) => { if (/\/api\/machines$/.test(r.url())) looked = true }) } })
  await until(() => looked, 10000, 20)
  links.push(await linkAs(desk.rel.url, { code: ready, name: 'Early', about: { name: 'Early' } }))
  ok(looked && !!(await until(() => row(f.p, 'Early').count(), 10000, 100)), 'and so does one that pairs as the first page opens')
  await f.ctx.close()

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
  ok(!!theirs && theirs !== code && await shown(t.p) === theirs && await shown(w.p) === code, 'one asked for in a tab goes on showing there, and the window\'s own in the window: both stand')
  const late = await linkAs(studio.rel.url, { code, name: 'Late', about: { name: 'Late' } })
  links.push(late)
  const lr = row(w.p, 'Late')
  await lr.waitFor({ timeout: 15000 })
  ok(!!late.deviceId && !(await words(lr)).includes(ODD) && (await buttons(lr))[0] === 'Keep', 'and the window\'s pairs yours, with nothing odd said of it', await words(lr))
  const errors = withoutCutOff([...w.errors, ...t.errors])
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
