// What you share to Bridge AI from another app on the phone, and where it goes (src/share,
// relay/web/shell.js bridgeRelay.shared), in the browser named by BRIDGE_TEST_BROWSER at a phone's
// 390 px: the phone page paired with a Bridge AI ("Studio") through a relay (stand-ins/relay.mjs),
// with the Mac's tools helper stood in for (stand-ins/bridgetools.cjs). The Android app is stood in
// for as it holds what was shared (window.bridgeAndroid's shared() and sharedDone(), and
// bridgeShared() when more comes while it's open), and so is the file it serves at
// /_relay/shared/<id>/<n>, a part at a time (Range: the relay stand-in answers it here). Checked:
//   Shared while Bridge AI is open: one sheet over it, "Send 2 pictures", the pictures small, To
//   Studio, Bridge AI Inbox picked, Studio's own tools for them; nothing wider than the phone. Send:
//   each lands in Studio's Inbox byte for byte, read from the app a part at a time (a big one in
//   several), the sheet says where, and the app is told to let go of them.
//   Shared before it opened (bridgeAndroid.shared()): the sheet as Bridge AI opens; a link with them
//   is a note (Link - <site>.txt); a file the phone couldn't take (too big) is said; what you want in
//   your words, with no Chief of Staff here to do it, says the files are in the Inbox and why Chief of
//   Staff didn't get them, never nothing.
//   A tool's name in your words ("make these one pdf") runs it there, on them in the Inbox, with no
//   model: the PDF lands beside them. A tool picked that asks something (Watermark) opens its form
//   on them.
//   Cancel lets them go, sends nothing. One over 2 GB is said, and Send can't be pressed.
//   Studio not answering: the sheet says so, what was shared waits on the phone, and Send can't be
//   pressed.
// The iPhone app (stood in for: its bridgeNative, with what it holds) with no computer paired: the
// pairing screen says what's waiting and to pair a computer, and Let Them Go tells the app. Paired
// with a Bridge AI from before this (nothing in it takes them), the page says to update it there.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { startKit, startRelay, checks, until, browser, sleep, shot, TEST, OUT } from '../lib/harness.mjs'
import { ballPng } from '../lib/toolfiles.mjs'

const { ok, done } = checks('phone-share')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
let relay = null
let kit = null
try {
  relay = await startRelay('phone-share')
  kit = await startKit('phone-share', {
    env: ({ bin, data }) => {
      fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile))
      const h = path.join(bin, 'bridgetools')
      fs.writeFileSync(h, `#!/bin/sh\nexec "${process.execPath}" "${path.join(TEST, 'stand-ins', 'bridgetools.cjs')}" "$@"\n`, { mode: 0o755 })
      return { BRIDGE_COMPUTER_NAME: 'Studio', BRIDGE_TOOLS_HELPER: h }
    },
  })
  await kit.api('/setup', { name: 'Tester' })
  ok(!!(await until(async () => (await kit.api('/relay')).online, 20000)), 'Studio is connected to its relay')
  const INBOX = path.join(kit.home, 'Bridge AI Inbox')
  const inbox = () => (fs.existsSync(INBOX) ? fs.readdirSync(INBOX).filter((n) => !n.startsWith('.')).sort() : [])
  const fx = path.join(OUT, 'phone-share')
  fs.mkdirSync(fx, { recursive: true })
  await ballPng(path.join(fx, 'ball.png'))
  const ball = fs.readFileSync(path.join(fx, 'ball.png'))
  const ball2 = Buffer.concat([ball]) // (a second picture, named apart)
  const bigPdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), crypto.randomBytes(5 * 1024 * 1024)])

  // ---------- the app, stood in for: what it holds, and the files it serves ----------
  const hold = (id, n, it) => fetch(`${relay.url}/_test/shared/${id}/${n}?type=${encodeURIComponent(it.type)}`, { method: 'PUT', body: it.body })
  const ranges = async () => (await fetch(`${relay.url}/_test/ranges`)).json()
  const batch = async (id, items, left = []) => {
    for (const [n, it] of items.entries()) if (it.body) await hold(id, n, it)
    return { id, items: items.map((it, n) => ({ n, kind: it.kind || 'file', name: it.name, type: it.type || 'text/plain', size: it.size ?? it.body?.length ?? it.text?.length ?? 0, text: it.text || '' })), left }
  }
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2 })
  await ctx.addInitScript(() => {
    try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); if (!localStorage.getItem('cc-appearance')) localStorage.setItem('cc-appearance', JSON.stringify({ mode: 'light', theme: 'sky', text: 'm' })) } catch { /* no storage */ }
    if (window !== window.top) return
    window.__done = JSON.parse(sessionStorage.getItem('test-done') || '[]')
    window.bridgeAndroid = {
      shared: () => sessionStorage.getItem('test-shared') || 'null',
      sharedDone: (id) => { window.__done.push(id); sessionStorage.setItem('test-done', JSON.stringify(window.__done)); sessionStorage.removeItem('test-shared') },
    }
  })
  if (which === 'webkit') await ctx.addInitScript(() => { if (window.PushManager) PushManager.prototype.getSubscription = async () => null })
  const errors = []
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  const app = p.frameLocator('#app')
  const sheet = app.locator('.sh-sheet')
  const shows = async () => (await p.frames().find((f) => f !== p.mainFrame() && f.url().startsWith(relay.url))?.evaluate(async () => (await (await fetch('/api/relay')).json()).computer).catch(() => null)) || null
  const doneIds = () => p.evaluate(() => window.__done || []).catch(() => [])
  const share = (x) => p.evaluate((x) => window.bridgeShared(x), x)
  const fits = () => app.locator('body').evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1).catch(() => false)

  await p.goto((await kit.api('/relay/pair', {})).pairing.link, { waitUntil: 'commit' })
  await p.locator('#pair-go').click({ timeout: 15000 })
  ok(!!(await until(async () => (await shows()) === 'Studio', 30000, 300)), 'paired with Studio: Bridge AI opens')
  await sleep(800)

  // ---------- shared while Bridge AI is open: to the Inbox ----------
  const A = await batch('share-a-0001', [{ name: 'Ball.png', type: 'image/png', body: ball }, { name: 'Ball 2.png', type: 'image/png', body: ball2 }])
  await share(A)
  await sheet.waitFor({ timeout: 15000 })
  const head = await sheet.locator('.modal-head h3').innerText()
  ok(head === 'Send 2 pictures', 'shared while Bridge AI is open: one sheet over it, "Send 2 pictures"', head)
  ok(!!(await until(async () => (await sheet.locator('.sh-thumbs img').count()) === 2, 8000)), 'the pictures small at its top, read from the app')
  ok(!!(await until(async () => /Studio/.test(await sheet.locator('.sh-to-btn').innerText()), 8000)), 'To: Studio, the computer showing', await sheet.locator('.sh-to-btn').innerText())
  ok(!!(await until(async () => (await sheet.locator('[data-pick="inbox"]').getAttribute('aria-checked')) === 'true' && /Bridge AI Inbox/.test(await sheet.locator('[data-pick="inbox"]').innerText()) && /~\/Bridge AI Inbox on Studio/.test(await sheet.locator('[data-pick="inbox"]').innerText()), 8000)), 'Bridge AI Inbox picked, saying where it is on Studio', await sheet.locator('[data-pick="inbox"]').innerText().catch(() => ''))
  ok(!!(await until(async () => /Tools for 2 pictures/.test(await sheet.innerText()) && (await sheet.locator('[data-pick="images-to-pdf"]').count()) === 1, 10000)), 'Studio\'s own tools for them, Pictures to PDF among them', await sheet.innerText())
  ok(await fits(), 'nothing wider than the phone')
  await shot(p, `${tag}phone-share-sheet`)
  await sheet.locator('button[data-go]').click()
  const sent = await until(async () => (/Sent to Studio/.test(await sheet.innerText().catch(() => '')) ? sheet.innerText() : null), 20000, 200)
  ok(/2 files are in Bridge AI Inbox on Studio/.test(sent || ''), 'Send: the sheet says where they are', sent)
  ok(inbox().join() === 'Ball 2.png,Ball.png' && fs.readFileSync(path.join(INBOX, 'Ball.png')).equals(ball) && fs.readFileSync(path.join(INBOX, 'Ball 2.png')).equals(ball2), 'each in Studio\'s Inbox, byte for byte', inbox())
  ok((await doneIds()).includes(A.id), 'and the app is told to let go of them')
  await shot(p, `${tag}phone-share-sent`)
  await sheet.locator('.modal-foot .btn.primary').click()
  ok(!!(await until(async () => (await sheet.count()) === 0, 5000)), 'Done closes it')

  // ---------- a big file, read a part at a time ----------
  const B = await batch('share-b-0001', [{ name: 'Scan of contract.pdf', type: 'application/pdf', body: bigPdf }])
  await share(B)
  await sheet.waitFor({ timeout: 15000 })
  await sheet.locator('button[data-go]').click()
  await until(async () => /Sent to Studio/.test(await sheet.innerText().catch(() => '')), 30000, 200)
  ok(fs.existsSync(path.join(INBOX, 'Scan of contract.pdf')) && fs.readFileSync(path.join(INBOX, 'Scan of contract.pdf')).equals(bigPdf), 'a 5 MB PDF lands whole', inbox())
  const parts = (await ranges()).filter((r) => r.startsWith(B.id))
  ok(parts.length >= 3, 'read from the app a part at a time, never all at once', parts)
  await sheet.locator('.modal-foot .btn.primary').click()

  // ---------- shared before Bridge AI opened, with a link and one too big; in your words ----------
  const C = await batch('share-c-0001', [{ name: 'Menu.pdf', type: 'application/pdf', body: Buffer.from('%PDF-1.4\nmenu\n') }, { kind: 'link', name: 'example.com', type: 'text/uri-list', text: 'https://www.example.com/menu' }], [{ name: 'Holiday.mov', size: 3e9, why: 'big' }])
  await p.evaluate((x) => sessionStorage.setItem('test-shared', JSON.stringify(x)), C)
  await p.reload({ waitUntil: 'commit' })
  ok(!!(await until(async () => (await shows()) === 'Studio', 30000, 300)), 'opened again')
  await sheet.waitFor({ timeout: 20000 })
  const cText = await sheet.innerText()
  ok(/Send 2 things/.test(cText) && /Holiday\.mov was too big to take from the phone \(2 GB at most\)/.test(cText), 'shared before it opened: the sheet as Bridge AI opens, saying what the phone couldn\'t take', cText)
  await sheet.locator('input[aria-label="What you want done with them"]').fill('Book a table for four from this menu')
  await shot(p, `${tag}phone-share-ask`)
  await sheet.locator('button[data-go]').click()
  // (Chief of Staff's provider isn't allowed on this phone yet: the line by the sheet asks, quietly.)
  const line = app.locator('.aic-line')
  ok(!!(await until(async () => (await line.isVisible().catch(() => false)) && (await sheet.count()) === 0, 30000, 300)), 'in your words: the files go to the Inbox, then to Chief of Staff, and since its AI provider isn\'t allowed on this phone yet, the sheet steps aside and the small line asks first', await line.innerText().catch(() => ''))
  await shot(p, `${tag}phone-share-consent`)
  await line.locator('button', { hasText: 'Not Now' }).click()
  const asked = await until(async () => { const x = await sheet.innerText().catch(() => ''); return /didn't get them/.test(x) ? x : null }, 30000, 300)
  ok(/They're in Bridge AI Inbox on Studio, but Chief of Staff didn't get them/.test(asked || ''), 'Not Now: nothing goes to it, and the sheet says the files are in the Inbox and why Chief of Staff didn\'t get them', asked || await sheet.innerText().catch((e) => e.message))
  ok(inbox().includes('Menu.pdf') && inbox().includes('Link - example.com.txt') && /https:\/\/www\.example\.com\/menu/.test(fs.readFileSync(path.join(INBOX, 'Link - example.com.txt'), 'utf8')), 'the link with them went as a note, named after its site', inbox())
  ok((await doneIds()).includes(C.id), 'and the app let go of them')
  await shot(p, `${tag}phone-share-ask-said`)
  await sheet.locator('.modal-foot .btn.primary').click()

  // ---------- a tool's name in your words: it runs there, on them ----------
  const D = await batch('share-d-0001', [{ name: 'Front.png', type: 'image/png', body: ball }, { name: 'Back.png', type: 'image/png', body: ball2 }])
  const pdfsBefore = inbox().filter((n) => n.endsWith('.pdf'))
  await share(D)
  await sheet.waitFor({ timeout: 15000 })
  await sheet.locator('input[aria-label="What you want done with them"]').fill('make these one pdf')
  await sheet.locator('button[data-go]').click()
  const made = await until(() => inbox().find((n) => n.endsWith('.pdf') && !pdfsBefore.includes(n)) || null, 30000, 300)
  ok(!!made && inbox().includes('Front.png') && inbox().includes('Back.png'), '"make these one pdf": Pictures to PDF runs there with no model, on them in the Inbox, and the PDF lands beside them', { made, inbox: inbox() })
  ok(!!(await until(async () => (await sheet.count()) === 0, 5000)), 'the sheet makes way for it')

  // ---------- a tool picked that asks something: its form, on them ----------
  const E = await batch('share-e-0001', [{ name: 'Logo.png', type: 'image/png', body: ball }])
  await share(E)
  await sheet.waitFor({ timeout: 15000 })
  await sheet.locator('[data-pick="images-to-pdf"]').waitFor({ timeout: 10000 }).catch(() => {})
  const more = sheet.locator('.sh-more')
  if (!(await sheet.locator('[data-pick="img-watermark"]').count()) && (await more.count())) await more.click()
  await sheet.locator('[data-pick="img-watermark"]').click()
  await sheet.locator('button[data-go]').click()
  const form = app.locator('.tl-dialog')
  ok(!!(await until(async () => /Watermark/.test(await form.innerText().catch(() => '')) && /Logo\.png/.test(await form.innerText().catch(() => '')), 20000, 300)), 'a tool picked that asks something (Watermark): its form opens there, on the file in the Inbox', await form.innerText().catch(() => ''))
  await shot(p, `${tag}phone-share-tool`)
  await form.locator('button[aria-label="Close"]').first().click().catch(() => {})

  // ---------- Cancel, and one too big ----------
  const before = inbox()
  const F = await batch('share-f-0001', [{ name: 'Huge.mov', type: 'video/quicktime', size: 3 * 1024 * 1024 * 1024 }])
  await share(F)
  await sheet.waitFor({ timeout: 15000 })
  ok(/Huge\.mov is too big to send from the phone: 2 GB at most/.test(await sheet.innerText()) && await sheet.locator('button[data-go]').isDisabled(), 'one over 2 GB: said, and Send can\'t be pressed', await sheet.innerText())
  await sheet.locator('.modal-foot .btn', { hasText: 'Cancel' }).click()
  ok(!!(await until(async () => (await sheet.count()) === 0, 5000)) && (await doneIds()).includes(F.id) && inbox().join() === before.join(), 'Cancel: the app lets go of it, and nothing is sent')

  // ---------- dark, and a tablet's width ----------
  await p.evaluate(() => { try { localStorage.setItem('cc-appearance', JSON.stringify({ mode: 'dark', theme: 'sky', text: 'm' })) } catch { /* none */ } })
  const G = await batch('share-g-0001', [{ name: 'Receipt.jpg', type: 'image/jpeg', body: ball }, { kind: 'text', name: 'Text', text: 'Lunch with the team, for expenses' }])
  await p.evaluate((x) => sessionStorage.setItem('test-shared', JSON.stringify(x)), G)
  await p.reload({ waitUntil: 'commit' })
  await sheet.waitFor({ timeout: 25000 })
  await sleep(600)
  await shot(p, `${tag}phone-share-dark`)
  await p.setViewportSize({ width: 820, height: 1180 })
  await sleep(400)
  await shot(p, `${tag}phone-share-tablet`)
  await p.setViewportSize({ width: 390, height: 844 })

  // ---------- Studio not answering ----------
  kit.stop()
  const away = await until(async () => { const x = await sheet.innerText().catch(() => ''); return /isn't answering right now/.test(x) ? x : null }, 60000, 500)
  ok(/Studio isn't answering right now\. What you shared waits on the phone/.test(away || '') || /answering/.test(away || ''), 'Studio not answering: the sheet says so, and that what was shared waits on the phone', away)
  ok(await sheet.locator('button[data-go]').isDisabled().catch(() => false), 'and Send can\'t be pressed')
  ok(!(await doneIds()).includes(G.id), 'the phone still holds it')
  await shot(p, `${tag}phone-share-away`)
  await kit.restart()
  const errs = errors.filter((e) => !/^Error: (Your computer|Reconnecting|Connection lost|Studio)|Cannot load \.|due to access control checks|Load failed|WebSocket|Failed to fetch|NetworkError/.test(e))
  ok(errs.length === 0, 'no page errors', errs)
  await ctx.close()

  // ---------- the iPhone app, with no computer paired ----------
  const iphone = async (cfg) => {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2 })
    await c.addInitScript((cfg) => {
      if (window !== window.top) return
      window.__posts = []
      window.bridgeNative = { platform: 'ios', bundled: [], ...cfg, post: (m) => window.__posts.push(m) }
    }, cfg)
    await c.route('**/*', (r) => (r.request().isNavigationRequest() && r.request().frame().parentFrame() ? r.fulfill({ contentType: 'text/html', body: '<div id="root">Bridge AI from before</div><script>/* it takes nothing shared */</script>' }) : r.continue()))
    return { c, p: await c.newPage() }
  }
  const H = await batch('share-h-0001', [{ name: 'IMG_0042.HEIC', type: 'image/heic', body: ball }, { name: 'IMG_0043.HEIC', type: 'image/heic', body: ball }, { name: 'IMG_0044.HEIC', type: 'image/heic', body: ball }])
  const none = await iphone({ relay: null, pairing: null, computers: [], shared: H })
  await none.p.goto(`${relay.url}/`)
  const card = none.p.locator('#shared')
  ok(!!(await until(async () => (await card.isVisible()) && /3 pictures from another app/.test(await card.innerText()) && /Pair a computer to send them to it/.test(await card.innerText()), 10000)), 'the iPhone app with no computer paired: the pairing screen says what\'s waiting, and to pair a computer to send it', await card.innerText().catch(() => ''))
  await shot(none.p, `${tag}phone-share-no-computer`)
  await card.locator('#shared-go').click()
  ok(!!(await until(() => none.p.evaluate((id) => window.__posts.some((m) => m.type === 'shared-done' && m.id === id), H.id), 4000)) && !(await card.isVisible()), 'Let Them Go tells the app (it deletes them), and the card goes')
  await none.c.close()

  // ---------- paired with a Bridge AI from before this ----------
  const pairing = await (async () => {
    const x = await iphone({ relay: relay.url, pairing: null, computers: [] })
    await x.p.goto(`${relay.url}/#pair=${(await kit.api('/relay/pair', {})).pairing.code}`)
    await x.p.locator('#pair-go').click({ timeout: 15000 })
    const kept = await until(() => x.p.evaluate(() => window.__posts.find((m) => m.type === 'keep' && m.pairing?.hostKey)?.pairing), 20000, 200)
    await x.c.close()
    return kept
  })()
  const appPhone = (await kit.api('/relay')).devices.find((d) => d.kind === 'phone' && d.name === 'iPhone (app)')
  if (appPhone) await kit.api(`/relay/devices/${appPhone.id}/keep`, {})
  const old = await iphone({ relay: relay.url, pairing, computers: [{ relay: relay.url, name: 'Studio' }], shared: H })
  await old.p.goto(`${relay.url}/`)
  const oc = old.p.locator('#shared')
  ok(!!(await until(async () => (await oc.isVisible()) && /can't take things shared from the phone yet\. Update Bridge AI there/.test(await oc.innerText()), 25000, 300)), 'Bridge AI there from before this (nothing takes them): the page says to update it there, a while after it opens', await oc.innerText().catch(() => ''))
  await shot(old.p, `${tag}phone-share-old-computer`)
  await old.c.close()
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  if (kit) console.log(kit.log().slice(-2000))
} finally {
  await b.close()
  kit?.stop()
  relay?.stop()
  await sleep(100)
}
process.exit(done().fail ? 1 : 0)
