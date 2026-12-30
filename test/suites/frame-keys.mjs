// Who has the keyboard when a page Bridge AI didn't write is shown in it (src/frameKeys.js), in the
// browser named by BRIDGE_TEST_BROWSER, with a stand-in Claude Code in two folders. Each folder has an
// app of its own running, and HTML files:
//   Preview has the chat's place, never beside it; back in the chat, all you type is in the chat.
//   An HTML file beside the chat that puts the keyboard in a field of its own each time it redraws,
//   once clicked in: what you type in the chat stays there, with the caret and what's selected as they
//   were, and a word being composed isn't broken off; so too with one that tries every 5 ms, and the page
//   isn't kept busy with it. (WebKit can't refuse a page the keyboard: there it goes straight back, and
//   a letter pressed in that moment is lost, so a stray one or two is let pass there. One that keeps at
//   it is closed there, and all you type from then on is in the chat; its button opens it again.)
//   An ordinary form, in Preview and in a file: clicked into, or reached with Tab, it's typed in for as
//   long as you like, also when the page moves from field to field itself.
//   Preview's address, with the app taking the keyboard under it.
//   A picture for the agent, with another agent on screen by the time it's ready: in the box of the one
//   it was taken for, and not the other's.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, freePort, shot, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('frame-keys')
const enc = encodeURIComponent
const kit = await startKit('frame-keys', { config: { home: { on: true } } })
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
// Each site in a process of its own, as in the desktop app and Chrome (Playwright's Chromium doesn't by
// itself): there a press in a page isn't seen on its frame.
const { b, which } = await browser({ args: ['--site-per-process'] })
const chromium = which !== 'webkit'

// ms: how often it takes the keyboard. draw: it draws its fields again each time, as some apps do. It
// says itself which keys it gets: asked by Playwright, a browser takes that for a click in it.
const PAGE = (ms, draw) => `<!doctype html><title>Orders</title><body style="margin:0;height:100vh"><h1>Orders</h1><div id="d"></div><script>
let keys = ''; const say = () => parent.postMessage({ testKeys: keys }, '*'); say(); addEventListener('keydown', (e) => { if (e.key.length === 1) { keys += e.key; say() } })
const ms = ${ms}
const show = () => { document.getElementById('d').innerHTML = '<input id="i" aria-label="Name"><input id="j" aria-label="Town">' }
show()
document.getElementById('i').addEventListener('input', (e) => { if (!ms && e.target.value.length === 4) document.getElementById('j').focus() })
if (ms) setInterval(() => { ${draw ? 'show();' : ''} window.focus(); document.getElementById('i').focus() }, ms)
</script>`
const APP = `import http from 'node:http'
const PAGE = ${PAGE.toString()}
http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(PAGE(Number(new URL(q.url, 'http://x').searchParams.get('ms')) || 0, false)) }).listen(Number(process.argv[2]), '127.0.0.1')
`
const hear = () => { window.testKeys = ''; addEventListener('message', (e) => { if (typeof e.data?.testKeys === 'string') window.testKeys = e.data.testKeys }) }
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${String(e.stack).slice(0, 700)}`) } }
const SAY = 'my secret for the chat'
const held = (got, want, page) => (chromium ? got === want && page === 'zz' : got.length >= want.length - 2 && page.startsWith('zz') && page.length <= 4)

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const made = []
  for (const name of ['shop', 'billing']) {
    const dir = path.join(kit.home, name); fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'app.mjs'), APP)
    for (const [file, ms, draw] of [['redraw.html', 250, true], ['again.html', 5, false], ['form.html', 0, false]]) fs.writeFileSync(path.join(dir, file), PAGE(ms, draw))
    const pane = (await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: name, newSpace: name, prompt: 'idle' })).paneId
    const term = (await kit.api('/agents/launch', { kind: 'shell', cwd: dir, label: `${name} server` })).paneId
    const port = await freePort()
    await sleep(800)
    await kit.api(`/panes/${enc(term)}/text`, { text: `"${process.execPath}" "${path.join(dir, 'app.mjs')}" ${port}`, enter: true })
    ok(!!(await until(async () => (await kit.api(`/agents/${enc(pane)}/servers`)).servers.find((x) => x.port === port), 30000, 500)), `${name}'s app runs`)
    made.push({ name, pane, port })
  }
  const [shop, billing] = made
  const boxOf = (p, a) => p.locator(`textarea[data-composer="${a.pane}"]`)
  const open = async (p, a) => { await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })), a.pane); await boxOf(p, a).waitFor({ state: 'attached', timeout: 20000 }) }
  const inFrame = (p, sel) => ({ at: p.locator(sel), in: p.frameLocator(sel), keys: () => p.evaluate(() => window.testKeys), value: (id) => p.frameLocator(sel).locator(id).inputValue() })
  const tabInto = async (p, sel) => { for (let i = 0; i < 12; i++) { await p.keyboard.press('Tab'); await sleep(60); if (await p.evaluate((s) => document.activeElement === document.querySelector(s), sel)) return true } return false }
  const fileBeside = async (file, opts = {}) => {
    const x = await page(b, `${kit.url}/?agent=${enc(shop.pane)}&file=${file}`, { width: 1500, before: (c) => c.addInitScript(hear), store: { 'cc-beside': { [shop.pane]: { at: null, over: null, side: ['files'], w: null, t: 0 } } }, ...opts }) // (its Files put beside the chat)
    const f = inFrame(x.p, '.beside iframe.html-view')
    await f.at.waitFor({ timeout: 25000 }); await f.in.locator('#i').waitFor({ timeout: 10000 }); await sleep(400)
    await x.p.evaluate(() => { window.gone = 0; addEventListener('blur', (e) => { if (e.target === window) window.gone++ }, true) })
    return { ...x, f, box: boxOf(x.p, shop) }
  }

  await part('Preview', async () => {
    const { ctx, p, errors } = await page(b, kit.url, { width: 1500, before: (c) => c.addInitScript(hear) })
    await p.waitForSelector('.rail-nav-btn', { timeout: 30000 }); await open(p, shop)
    const f = inFrame(p, 'aside.beside iframe.preview-frame'), box = boxOf(p, shop)
    // (On a slow computer the page has taken the keyboard often enough to be closed by now, or is as it's clicked: opened again, as you would.)
    const into = async () => {
      for (let i = 0; ; i++) {
        const again = p.locator('.page-stopped button')
        if (await again.isVisible()) await again.click()
        try { return await f.in.locator('#i').click({ timeout: 4000 }) } catch (e) { if (i > 3 || !(await again.isVisible())) throw e }
      }
    }
    const preview = p.locator('.console .seg [data-tab="preview"]:visible')
    await preview.click(); await f.in.locator('#i').waitFor({ timeout: 20000 })
    ok(!(await box.isVisible()) && await p.locator('aside.beside.over').isVisible(), 'the agent\'s app has the chat\'s place, not beside it')
    ok(await preview.getAttribute('aria-selected') === 'true' && !(await p.locator('.beside-head, [data-put]').count()), 'as its tab, with no button to put it beside')
    // An ordinary form, clicked into.
    const line = 'Orders for the whole of next week, typed at an easy pace so that it takes well over six seconds'
    await f.in.locator('#i').click(); await p.keyboard.type(`Anna${line}`, { delay: 70 }); await sleep(200)
    ok(await f.value('#i') === 'Anna' && await f.value('#j') === line, 'a form in it is typed in for as long as you like, also as it moves to its next field itself', [await f.value('#i'), await f.value('#j')])
    // Its address, and Tab from there.
    const address = p.locator('.preview-address input')
    await address.click(); ok(await tabInto(p, 'aside.beside iframe.preview-frame'), 'Tab goes from its address into it')
    const n = (await f.keys()).length; await p.keyboard.type('q'); await sleep(150); ok((await f.keys()).length === n + 1, 'and typing is the page\'s from there')
    await address.fill('/?ms=250'); await address.press('Enter'); await sleep(800); await into(); await p.keyboard.type('zz'); await sleep(200)
    await address.click(); await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type('/orders/new?town=oslo', { delay: 60 }); await sleep(300)
    ok(held(await address.inputValue(), '/orders/new?town=oslo', await f.keys()), 'an app that takes the keyboard doesn\'t get what\'s typed in the address', [await address.inputValue(), await f.keys()])
    // Back in the chat, with an app that never stops trying.
    await address.fill('/?ms=5'); await address.press('Enter'); await sleep(800); await into(); await p.keyboard.type('zz')
    await p.locator('.console .seg [data-tab="chat"]:visible').click(); await box.click(); await p.keyboard.type(SAY, { delay: 60 }); await sleep(300)
    ok(await box.inputValue() === SAY && !(await f.at.count()), 'back in the chat, all you type is in the chat', await box.inputValue())
    ok(!errors.length, 'no page errors', errors.slice(0, 3)); await ctx.close()
  })

  await part('a file that redraws', async () => {
    const { ctx, p, f, box, errors } = await fileBeside('redraw.html')
    ok(await box.isVisible(), 'an HTML file is beside the chat')
    await f.in.locator('#i').click(); await p.keyboard.type('zz'); await sleep(100)
    await box.click(); await p.keyboard.type(SAY, { delay: 60 }); await sleep(600)
    ok(held(await box.inputValue(), SAY, await f.keys()), 'one that takes the keyboard as it redraws doesn\'t get what you type in the chat', { chat: await box.inputValue(), page: await f.keys() })
    await box.fill(SAY); await box.evaluate((el) => el.setSelectionRange(3, 9, 'backward')); await sleep(1200)
    const at = await box.evaluate((el) => [document.activeElement === el, el.selectionStart, el.selectionEnd, el.selectionDirection])
    ok(at[0] && at[1] === 3 && at[2] === 9 && at[3] === 'backward', 'the caret and what\'s selected stay as they were', at)
    await p.keyboard.type('plan'); await sleep(300); const over = await box.inputValue(); ok(chromium ? over === 'my plan for the chat' : /^my p?l?a?n? for the chat$/.test(over), 'so what you type goes over it', over)
    if (!chromium) { const again = p.locator('.page-stopped button'); await again.click(); await f.in.locator('h1').waitFor(); await sleep(300) }
    await f.in.locator('h1').click(); await sleep(700); await p.keyboard.type('y'); await sleep(150)
    ok((await f.keys()).endsWith('y') && await box.inputValue() === over, 'clicked in again, the keyboard is the page\'s, and stays', await f.keys())
    if (chromium) {
      await box.click(); await box.fill('')
      const cdp = await ctx.newCDPSession(p)
      for (const w of ['に', 'にほ', 'にほん']) { await cdp.send('Input.imeSetComposition', { text: w, selectionStart: w.length, selectionEnd: w.length }); await sleep(400) }
      await cdp.send('Input.insertText', { text: '日本' }); await sleep(200)
      ok(await box.inputValue() === '日本', 'a word being composed isn\'t broken off', await box.inputValue())
    }
    ok(!errors.length, 'no page errors', errors.slice(0, 3)); await ctx.close()
  })

  await part('a file that never stops trying', async () => {
    const { ctx, p, f, box } = await fileBeside('again.html')
    const press = async () => { await f.in.locator('#i').hover(); await p.mouse.down(); await sleep(80); await p.mouse.up() }
    await press(); await p.keyboard.type('zz'); await sleep(100)
    await box.click(); await sleep(chromium ? 150 : 400) // (a hand's way from the mouse to the keys)
    await p.keyboard.type(SAY, { delay: 60 }); await sleep(300)
    const got = await box.inputValue(), page = await f.keys(); await p.evaluate(() => { window.gone = 0 }); await sleep(1000); const gone = await p.evaluate(() => window.gone)
    ok(got === SAY && page === 'zz', 'one that tries every 5 ms doesn\'t get it either', { got, page })
    ok(gone <= 2, 'and the page isn\'t kept busy with it', gone)
    if (chromium) ok(await f.at.isVisible(), 'it\'s still there beside the chat')
    else {
      ok(await p.locator('.page-stopped').isVisible(), 'in WebKit it was closed, and says why')
      await shot(p, 'webkit-frame-keys-closed')
      await p.locator('.page-stopped button').click(); await f.in.locator('#i').waitFor({ timeout: 10000 }); await sleep(500); await p.keyboard.type('back'); await sleep(200)
      ok((await f.keys()) === 'back' && await box.inputValue() === SAY, 'opened again with its button, the keyboard is its', [await f.keys(), await box.inputValue()])
    }
    await ctx.close()
  })

  await part('a form in a file', async () => {
    const { ctx, p, f, box } = await fileBeside('form.html')
    await f.in.locator('#i').click(); await p.keyboard.type('AnnaOslo and then some', { delay: 40 }); await sleep(150)
    ok(await f.value('#i') === 'Anna' && await f.value('#j') === 'Oslo and then some' && !(await box.inputValue()), 'an ordinary form beside the chat is clicked into and filled in', [await f.value('#i'), await f.value('#j')])
    await box.click(); await p.keyboard.type('half a message'); ok(await box.inputValue() === 'half a message', 'and the chat after it')
    await f.in.locator('#j').click(); await p.keyboard.type('!'); await sleep(150); ok((await f.value('#j')).includes('!'), 'and the form again')
    await ctx.close()
  })

  await part('a picture for the agent', async () => {
    // (A stand-in for the browser's own picture of the tab: nothing of the screen is taken.)
    const fake = () => { navigator.mediaDevices.getDisplayMedia = async () => { const c = document.createElement('canvas'); c.width = 1500; c.height = 900; const x = c.getContext('2d'); setInterval(() => { x.fillStyle = `rgb(${Date.now() % 255},90,90)`; x.fillRect(0, 0, 1500, 900) }, 40); return c.captureStream(25) } }
    const { ctx, p } = await page(b, kit.url, { width: 1500, before: (c) => c.addInitScript(fake) })
    let slow = 0
    await p.route(/\/api\/upload\?/, async (r) => { await sleep(slow); await r.continue() })
    await p.waitForSelector('.rail-nav-btn', { timeout: 30000 }); await open(p, shop)
    const files = (a) => p.evaluate((id) => { try { return (JSON.parse(localStorage.getItem(`cc-draft-${id}`)) || {}).files?.map((f) => f.name) || [] } catch { return [] } }, a.pane)
    const take = async () => { await p.locator('.console .seg [data-tab="preview"]:visible').click(); const send = p.getByRole('button', { name: 'Send to agent' }); await send.waitFor({ timeout: 20000 }); await send.click() }
    await take(); await until(() => boxOf(p, shop).isVisible(), 10000)
    ok(await until(async () => (await files(shop)).length === 1, 8000), 'a picture goes in its agent\'s message box, and the chat is back', await files(shop))
    slow = 2500
    const up = p.waitForRequest(/\/api\/upload\?/); await take(); await up; await open(p, billing); await sleep(4000)
    ok((await files(shop)).length === 2 && !(await files(billing)).length, 'with another agent on screen by the time it\'s ready, it\'s still with the one it was taken for', { shop: await files(shop), billing: await files(billing) })
    ok(await boxOf(p, billing).isVisible() && !(await boxOf(p, billing).inputValue()), 'and the other\'s chat and message are as they were')
    await ctx.close()
  })
} catch (e) { ok(false, 'ran to its end', String(e.stack).slice(0, 900)) } finally { await b.close().catch(() => {}); await kit.stop?.() }
done()
