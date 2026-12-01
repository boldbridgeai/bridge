// The phone paired with every linked computer, in the browser named by BRIDGE_TEST_BROWSER: the phone
// page (relay/web) paired once, with Studio, and Desk (linked with Studio) comes to it by itself,
// through Desk's own relay (stand-ins/relay.mjs: each its own). Until the phone is kept on Studio, it
// says why Desk hasn't come (Settings › Devices & Access › Phone, Not on this phone yet). Then:
//   Desk is on the phone, with its own key there, listed as through Studio, and Desk lists the phone;
//   one tap in the devices menu shows Desk, through its own relay, and the page opens on it next time;
//   with Studio off, Desk still opens; with Desk off while it shows, the banner says so, with Open
//   Studio, one tap;
//   a computer linked with Studio later (Laptop) comes to the phone by itself, and unlinked, goes
//   (from Laptop's list of phones too);
//   removed on Desk, Desk goes from the phone, which says why and opens Studio, and isn't handed Desk
//   again (it says so);
// the iPhone app (stood in for: the window.bridgeNative it gives the page) keeps each computer on its
// own list, the computer showing staying the one showing, and says which came through it; and the
// lock screen card covers your other computers' agents too, each named with its computer.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startRelay, checks, until, browser, sleep, shot, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('phone-every-computer')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const relays = []
const kits = []
const kitWith = async (name, rel) => {
  const k = await startKit(`every-${name.toLowerCase()}`, {
    env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(rel.relayFile)); return { BRIDGE_COMPUTER_NAME: name, BRIDGE_LINK_PING_MS: '1500' } },
  })
  kits.push(k)
  await k.api('/setup', { name: 'Tester' })
  return k
}
const other = async (k, name) => (await k.api('/machines')).machines.find((m) => m.name === name) || null
const online = (k, name) => until(async () => (await other(k, name))?.online === true, 40000, 300)
const devices = async (k) => (await k.api('/relay')).devices
const computerOn = async (k, rel) => (await devices(k)).find((d) => d.kind === 'computer' && d.relay === rel.url) || null
// Link `to` from `from` with its code, and keep `from` on `to` (so `to` hands codes for its phones).
const link = async (from, to, rel) => {
  await from.api('/machines', { link: (await to.api('/relay/pair', {})).pairing.link })
  await until(async () => !!(await computerOn(to, rel)), 20000, 300)
  await to.api(`/relay/devices/${(await computerOn(to, rel)).id}/keep`, {})
}

try {
  const [ra, rb, rc] = [await startRelay('every-studio'), await startRelay('every-desk'), await startRelay('every-laptop')]
  relays.push(ra, rb, rc)
  const a = await kitWith('Studio', ra)
  const d = await kitWith('Desk', rb)
  const l = await kitWith('Laptop', rc)
  ok(!!(await until(async () => (await a.api('/relay')).online && (await d.api('/relay')).online && (await l.api('/relay')).online, 20000)), 'each is connected to its own relay')
  await link(a, d, ra)
  ok(!!(await online(a, 'Desk')) && !!(await online(d, 'Studio')), 'Studio and Desk are linked')

  // ---------- the phone's browser, paired with Studio ----------
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2 })
  await ctx.addInitScript(() => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); localStorage.setItem('cc-appearance', JSON.stringify({ mode: 'light', theme: 'sky', text: 'm' })) } catch { /* no storage */ } })
  if (which === 'webkit') await ctx.addInitScript(() => { if (window.PushManager) PushManager.prototype.getSubscription = async () => null })
  const errors = []
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  const app = () => p.frames().find((f) => f !== p.mainFrame() && f.url().startsWith(ra.url))
  const relayNow = () => p.evaluate(() => window.bridgeRelay?.relay?.() || null).catch(() => null)
  const shows = async () => (await app()?.evaluate(async () => (await (await fetch('/api/relay')).json()).computer).catch(() => null)) || null
  const kv = (key) => p.evaluate((key) => new Promise((done) => {
    const r = indexedDB.open('bridge-relay', 1)
    r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').get(key); g.onsuccess = () => done(g.result ?? null); g.onerror = () => done(null) }
    r.onerror = () => done(null)
  }), key).catch(() => null)
  const computers = () => p.evaluate(() => window.bridgeRelay?.computers?.list() || null).catch(() => null)
  const waiting = () => p.evaluate(() => window.bridgeRelay?.computers?.waiting() || null).catch(() => null)
  await p.goto((await a.api('/relay/pair', {})).pairing.link, { waitUntil: 'commit' })
  await p.locator('#pair-go').click({ timeout: 15000 })
  ok(!!(await until(async () => (await shows()) === 'Studio', 30000, 300)), 'paired with Studio: Bridge AI from Studio opens')

  // Not kept on Studio yet: Desk waits, and the phone says why, and where.
  const keepFirst = await until(async () => (await waiting())?.find((w) => w.name === 'Desk' && w.why === 'keep') || null, 20000, 300)
  ok(!!keepFirst && /Keep this phone in Bridge AI on Studio/.test(keepFirst.text) && /reaches Desk through Studio/.test(keepFirst.text), 'not kept on Studio yet: Desk hasn\'t come to the phone, and it says why (keep it on Studio) and how it reaches Desk meanwhile', keepFirst)
  await app().evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'phone' } })))
  const sec = p.frameLocator('#app').locator('[data-setting="relay"]')
  ok(!!(await until(async () => /Not on this phone yet/.test(await sec.innerText().catch(() => '')) && /Keep this phone in Bridge AI on Studio/.test(await sec.innerText().catch(() => '')), 15000, 300)), 'Settings › Devices & Access › Phone says so: Not on this phone yet, Desk, and why', await sec.innerText().catch(() => ''))
  await shot(p, `${tag}every-keep-first`)
  const phoneOnStudio = (await devices(a)).find((x) => x.kind === 'phone')
  await a.api(`/relay/devices/${phoneOnStudio.id}/keep`, {})

  // ---------- kept: Desk comes, through its own relay ----------
  const came = await until(async () => { const h = await kv('handed'); return h?.find((x) => x.relay === rb.url) ? h : null }, 40000, 500)
  ok(!!came && came.find((x) => x.relay === rb.url).name === 'Desk' && came.find((x) => x.relay === rb.url).viaName === 'Studio', 'kept on Studio: Desk comes to the phone by itself, through Studio', came)
  // (Its key looked at in the page: a key can't come out of it to here.)
  const keys = await p.evaluate((desk) => new Promise((done) => {
    const r = indexedDB.open('bridge-relay', 1)
    r.onsuccess = () => {
      const s = r.result.transaction('kv').objectStore('kv')
      const one = s.get('pairing')
      const two = s.get(`pairing@${desk}`)
      two.onsuccess = async () => {
        const [x, y] = [one.result, two.result]
        const raw = async (k) => [...new Uint8Array(await crypto.subtle.exportKey('raw', k))].join()
        done({ desk: !!y?.hostKey, differ: !!x && !!y && x.hostKey !== y.hostKey, ownKey: !!x && !!y && (await raw(x.device.publicKey)) !== (await raw(y.device.publicKey)), sealed: y?.device?.privateKey?.extractable === false })
      }
    }
    r.onerror = () => done(null)
  }), rb.url).catch((e) => ({ error: e.message }))
  ok(keys?.desk && keys.differ && keys.ownKey && keys.sealed, 'with a pairing of its own: Desk\'s key, and a key this phone made for Desk alone (not Studio\'s), kept where no script can read it out', keys)
  const phoneOnDesk = (await devices(d)).find((x) => x.kind === 'phone')
  ok(phoneOnDesk?.through?.name === 'Studio' && phoneOnDesk.fresh, 'Desk lists the phone, paired through Studio, new until you keep it there', phoneOnDesk)
  const listed = await computers()
  ok(listed?.find((c) => c.relay === ra.url)?.current && listed.find((c) => c.relay === rb.url)?.via === 'Studio', 'the phone lists Studio (showing) and Desk, through Studio', listed)
  ok(!!(await until(async () => !/Not on this phone yet/.test(await sec.innerText().catch(() => '')) && /Desk/.test(await sec.innerText().catch(() => '')), 15000, 300)), 'and Settings lists Desk under Your Computers', await sec.innerText().catch(() => ''))
  await shot(p, `${tag}every-computers`)
  await p.frameLocator('#app').locator('button[aria-label="Close settings"]').first().click().catch(() => {})

  // ---------- one tap: Desk, through its own relay ----------
  const menu = p.frameLocator('#app')
  await menu.locator('.mc-chip').click()
  const deskRow = menu.locator('.mc-menu .mc-row', { hasText: 'Desk' })
  await deskRow.waitFor({ timeout: 10000 })
  await shot(p, `${tag}every-menu`)
  await deskRow.locator('.mc-item').click()
  ok(!!(await until(async () => (await relayNow()) === rb.url && (await shows()) === 'Desk', 30000, 300)), 'Desk in the devices menu, one tap: the phone shows Desk, through Desk\'s own relay', { relay: await relayNow(), shows: await shows() })
  const here = await app()?.evaluate(async () => (await (await fetch('/api/relay')).json()).here).catch(() => null)
  ok(here === phoneOnDesk.id, 'as the phone Desk paired, over its own link (not Studio\'s phone coming through Studio)', { here, phoneOnDesk: phoneOnDesk.id })

  // ---------- Studio off: Desk still opens ----------
  a.stop()
  await until(async () => (await ra.state()).computers === 0, 15000, 200)
  await p.reload({ waitUntil: 'commit' })
  ok(!!(await until(async () => (await relayNow()) === rb.url && (await shows()) === 'Desk', 30000, 300)), 'Studio off: the phone opens on Desk, the computer it showed last, through Desk\'s relay')
  const off = await until(async () => { const s = (await computers())?.find((c) => c.relay === ra.url); return s && s.online === false ? s : null }, 20000, 500)
  ok(!!off, 'and says Studio is offline', await computers())
  await a.restart()
  await online(a, 'Desk')

  // ---------- Desk off while it shows: the banner, with Open Studio ----------
  d.stop()
  const awayOpen = () => p.evaluate(() => { const x = document.getElementById('away-open'); return x && !x.hidden && !document.getElementById('away').hidden ? x.textContent : null })
  const offered = await until(awayOpen, 40000, 300)
  ok(offered === 'Open Studio', 'Desk off while the phone shows it: the banner says so, with Open Studio', { offered, title: await p.locator('#away-title').innerText().catch(() => ''), seen: await p.evaluate(() => ({ list: window.bridgeRelay.computers?.list(), more: document.getElementById('away-more').hidden, away: document.getElementById('away').hidden, open: document.getElementById('away-open').hidden })).catch((e) => e.message), studioRelay: (await ra.state()).computers, studio: (await a.api('/relay')).online })
  await shot(p, `${tag}every-desk-away`)
  await p.locator('#away-open').click()
  ok(!!(await until(async () => (await relayNow()) === ra.url && (await shows()) === 'Studio', 30000, 300)), 'Open Studio, one tap: Studio')
  await d.restart()
  await online(a, 'Desk')

  // ---------- a computer linked later comes by itself; unlinked, it goes ----------
  await link(a, l, ra)
  await online(a, 'Laptop')
  const laptop = await until(async () => (await kv('handed'))?.find((x) => x.relay === rc.url) || null, 60000, 500)
  ok(!!laptop && laptop.viaName === 'Studio', 'Laptop linked with Studio later: it comes to the phone by itself', { handed: await kv('handed'), waiting: await waiting(), laptopSays: (await l.api('/machines')).machines.map((m) => ({ name: m.name, state: m.state, online: m.online })) })
  ok((await devices(l)).some((x) => x.kind === 'phone' && x.through?.name === 'Studio'), 'and Laptop lists the phone')
  await a.api(`/machines/${(await other(a, 'Laptop')).id}`, null, 'DELETE')
  ok(!!(await until(async () => !(await kv('handed'))?.some((x) => x.relay === rc.url) && !(await kv(`pairing@${rc.url}`)), 60000, 500)), 'Laptop unlinked from Studio: it goes from the phone', await kv('handed'))
  ok(!!(await until(async () => !(await devices(l)).some((x) => x.kind === 'phone'), 20000, 300)), 'and from Laptop\'s phones too')

  // ---------- removed on Desk ----------
  await d.api(`/relay/devices/${phoneOnDesk.id}`, null, 'DELETE')
  await p.evaluate((r) => window.bridgeRelay.computers.open(r), rb.url)
  const told = await until(async () => ((await relayNow()) === ra.url && (await shows()) === 'Studio' ? p.evaluate(() => (document.getElementById('bar').hidden ? null : document.getElementById('bar-text').textContent)) : null), 40000, 300)
  ok(/This phone was removed on Desk/.test(told || ''), 'removed on Desk: opening Desk, the phone hears so, forgets Desk, and opens Studio saying why', { told, handed: await kv('handed') })
  ok(!(await kv('handed'))?.some((x) => x.relay === rb.url) && !(await kv(`pairing@${rb.url}`)), 'Desk\'s pairing is gone from the phone')
  const refusedNow = await until(async () => (await waiting())?.find((w) => w.relay === rb.url) || null, 20000, 500)
  ok(refusedNow?.why === 'removedHere' && /Desk removed this phone/.test(refusedNow.text), 'and isn\'t handed Desk again: it says Desk removed it, and how to pair it there yourself', refusedNow)
  const errs = errors.filter((e) => !/^Error: (Your computer|Reconnecting|Connection lost|Desk|Studio)|Cannot load \.|due to access control checks|Load failed|WebSocket/.test(e))
  ok(errs.length === 0, 'no page errors', errs)
  await ctx.close()

  // ---------- the iPhone app: each on its own list ----------
  const iphone = async (cfg) => {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2 })
    await c.addInitScript((cfg) => {
      if (window !== window.top) return
      window.__posts = []
      window.bridgeNative = { platform: 'ios', bundled: [], ...cfg, post: (m) => window.__posts.push(m) }
    }, cfg)
    await c.route('**/*', (r) => (r.request().isNavigationRequest() && r.request().frame().parentFrame() ? r.fulfill({ contentType: 'text/html', body: '<p>Bridge AI</p>' }) : r.continue()))
    return { c, p: await c.newPage() }
  }
  const pairing1 = await (async () => {
    const x = await iphone({ relay: ra.url, pairing: null, computers: [] })
    await x.p.goto(`${ra.url}/#pair=${(await a.api('/relay/pair', {})).pairing.code}`)
    await x.p.locator('#pair-go').click({ timeout: 15000 })
    const kept = await until(() => x.p.evaluate(() => window.__posts.find((m) => m.type === 'keep' && m.pairing?.hostKey)?.pairing), 20000, 200)
    await x.c.close()
    return kept
  })()
  const appOnStudio = (await devices(a)).filter((x) => x.kind === 'phone').find((x) => x.name === 'iPhone (app)' || x.id !== phoneOnStudio.id)
  await a.api(`/relay/devices/${appOnStudio.id}/keep`, {})
  const ip = await iphone({ relay: ra.url, pairing: pairing1, computers: [{ relay: ra.url, name: 'Studio' }] })
  await ip.p.goto(`${ra.url}/`)
  const posts = () => ip.p.evaluate(() => window.__posts)
  const seq = await until(async () => { const all = await posts(); const i = all.findIndex((m) => m.type === 'relay' && m.url === rb.url); return i >= 0 && all.slice(i).some((m) => m.type === 'keep' && m.pairing?.handed) ? all.slice(i) : null }, 40000, 300)
  const kinds = (seq || []).map((m) => `${m.type}${m.url ? ` ${m.url === rb.url ? 'Desk' : m.url === ra.url ? 'Studio' : m.url}` : ''}${m.name ? ` ${m.name}` : ''}`)
  ok(!!seq && kinds.slice(0, 4).join(', ') === 'relay Desk, keep, name Desk, relay Studio', 'the iPhone app: Desk goes on its own list, with its own pairing and name, and Studio stays the one showing', kinds)
  const deskKept = seq?.[1]?.pairing
  ok(!!deskKept?.hostKey && !!deskKept.device?.priv && deskKept.via?.name === 'Studio' && deskKept.hostKey !== pairing1.hostKey, 'Desk\'s pairing for the Keychain: Desk\'s key, the phone\'s own key for Desk, and that it came through Studio', { via: deskKept?.via, host: !!deskKept?.hostKey })
  const studioKept = seq?.find((m) => m.type === 'keep' && m.pairing?.handed)?.pairing
  ok(studioKept?.handed?.some((h) => h.relay === rb.url && h.name === 'Desk') && studioKept.hostKey === pairing1.hostKey, 'and Studio\'s pairing says Desk came through it (so it goes with Studio, or once unlinked)', studioKept?.handed)
  await ip.c.close()

  // ---------- the lock screen card: every computer's agents, each named ----------
  d.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  await d.api('/agents/catalog')
  const work = path.join(d.home, 'code', 'site')
  fs.mkdirSync(work, { recursive: true })
  await d.api('/agents/launch', { kind: 'claude', cwd: work, label: 'Site', newSpace: 'site', prompt: 'busy 120' })
  await until(async () => ((await other(a, 'Desk'))?.agents || []).some((x) => x.status === 'working'), 40000, 500)
  const card = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: which === 'chromium', hasTouch: true })
  await card.addInitScript(() => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })) } catch { /* no storage */ } })
  const cp = await card.newPage()
  await cp.goto(`${a.url}/api/config`)
  await cp.evaluate(() => {
    window.acts = []
    window.bridgeRelay = {
      WebSocket: class extends WebSocket { constructor(u) { super(`ws://${location.host}${u}`) } },
      activity: (list) => window.acts.push(list),
      computers: { list: () => [{ relay: 'x', name: 'Studio', current: true }], open: () => {}, add: () => {}, forget: async () => {} },
    }
    document.open()
    document.write('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body,iframe{margin:0;border:0;width:100%;height:100%;display:block}</style><iframe id="app" src="/"></iframe>')
    document.close()
  })
  const named = await until(() => cp.evaluate(() => window.acts.flat().find((x) => / · Desk$/.test(x.name) && x.computer === 'Desk') || null), 60000, 500)
  ok(!!named && named.status === 'working' && named.id.includes(':'), 'the lock screen card: Desk\'s agent at work too, named with its computer', named)
  await card.close()
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  for (const k of kits) console.log(k.log().slice(-1500))
} finally {
  await b.close()
  for (const k of kits) k.stop()
  for (const r of relays) r.stop()
  await sleep(100)
}
process.exit(done().fail ? 1 : 0)
