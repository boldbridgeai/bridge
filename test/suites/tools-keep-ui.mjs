// Tools that keep your work, and long jobs, in the app, in the browser BRIDGE_TEST_BROWSER names
// (Chromium or WebKit), a Mac's Vision stood in for (slow, so a job takes a while):
//   The form as you left it: Format JSON's pasted text and options, kept as you type; opened again
//   from Recent's Resume (kept 7 days on this computer), as it was, with Start Afresh; a PDF tool's
//   file kept by where it is, and its password never; Clear in one click. Kept at once as it
//   closes: its own Close, the window closed straight after a change (with or without
//   beforeunload), the phone's app going to the background; a password typed just before never
//   sent.
//   A long job that keeps going with the window closed: started in a window, seen running on Home's
//   Tools tile and on the Tools page (with Keeps going with the window closed), every window
//   closed, still running on the computer, the computer kept awake, then done, with what it made and
//   a notification; opened again, the Tools page says what it made.
//   The phone, looking at the computer: its Tools tab's Recent is the computer's, Resume opens the
//   form as it was left there.
//   Settings: Keep Your Work off (Recent gone, nothing kept), on again; Bridge AI as an MCP Server's
//   Tools They Can Run (a switch off, kept; Find a tool; All Off and All On) and In Terminal (Add
//   the Command, and the line to add).
//   The form widens on a wide window; Wider (remembered in this browser) puts its options side by side,
//   and isn't there on a window too narrow for it. A tool that only reads its files (Hash a File)
//   resumed with its kept file waits to be run. Light and dark, computer and phone, each screenshot
//   looked at.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, shot, withoutCutOff, TEST, tapPlace } from '../lib/harness.mjs'
import { textPdf, ballPng } from '../lib/toolfiles.mjs'

const { ok, done } = checks('tools-keep-ui')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
let pushed = null
const kit = await startKit('tools-keep-ui', {
  config: { home: { on: true } },
  env: ({ bin }) => {
    const h = path.join(bin, 'bridgetools')
    fs.writeFileSync(h, `#!/bin/sh\nsleep "$(cat "${path.join(bin, 'slow-s')}" 2>/dev/null || echo 0)"\nexec "${process.execPath}" "${path.join(TEST, 'stand-ins', 'bridgetools.cjs')}" "$@"\n`, { mode: 0o755 })
    pushed = path.join(bin, 'pushed.jsonl')
    return { BRIDGE_TOOLS_HELPER: h, BRIDGE_TEST_PUSH: pushed }
  },
})
for (const n of ['caffeinate', 'systemd-inhibit']) kit.program(n, 'setInterval(() => {}, 1000); process.on("SIGTERM", () => process.exit(0))\n')
const bin = path.join(path.dirname(kit.home), 'bin')
const slow = (s) => fs.writeFileSync(path.join(bin, 'slow-s'), String(s))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const docs = path.join(kit.home, 'Documents')
fs.mkdirSync(docs, { recursive: true })
const D = (...p) => path.join(docs, ...p)
const settle = (p) => p.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.effect?.getComputedTiming?.().iterations !== Infinity).map((x) => x.finished.catch(() => {})))).catch(() => {})
const snap = async (p, name) => { await settle(p); return shot(p, `${tag}${name}`) }
const toTools = async (p) => { await p.locator('.rail-nav-btn', { hasText: 'Tools' }).click({ timeout: 20000 }); await p.waitForSelector('.tl-page .tl-tile', { timeout: 15000 }) }
const JSON_TEXT = '{"team": "Bridge",\n"members": ["Ana", "Ben"],\n"size": 2}'

try {
  await kit.api('/setup', { name: 'Tester' })
  await textPdf(D('Contract.pdf'), [['Contract page one'], ['Contract page two']])
  for (const n of ['A', 'B', 'C']) await ballPng(D(`Team ${n}.png`))

  await part('the form as you left it', async () => {
    const { ctx, p, errors } = await page(b, kit.url)
    await toTools(p)
    ok(!(await p.locator('.tl-recent').count()), 'nothing kept yet: no Running or Recent, nothing in the way')
    await p.locator('.tl-tile[data-tool="json"]').click()
    const d = p.locator('.tl-dialog[data-tool="json"]')
    await d.locator('textarea').first().fill(JSON_TEXT)
    await d.getByRole('radio', { name: '4 spaces' }).click().catch(() => d.locator('button', { hasText: '4 spaces' }).click())
    const kept = await until(async () => (await kit.api('/tools/work')).items.find((w) => w.tool === 'json' && w.opts.indent === '4' && w.typed.text === JSON_TEXT), 8000)
    ok(!!kept, 'what you type and pick is kept on the computer as you go (not the browser\'s)', (await kit.api('/tools/work')).items)
    await d.locator('.win-btn[aria-label="Close"]').click()
    await p.locator('.tl-recent .tl-rr-row[data-kept="json"]').waitFor({ timeout: 8000 })
    const row = await p.locator('.tl-rr-row[data-kept="json"]').innerText()
    ok(/Format JSON/.test(row) && /3 lines kept/.test(row) && /kept 7 days on this computer/.test(await p.locator('.tl-recent').innerText()), 'Recent: the tool, what was kept, for how long and where', row)
    await snap(p, 'tools-keep-recent-light')
    await p.locator('.tl-rr-row[data-kept="json"]').getByRole('button', { name: 'Resume' }).click()
    await d.waitFor({ timeout: 5000 })
    const back = await until(async () => (await d.locator('textarea').first().inputValue()) === JSON_TEXT && /As you left it/.test(await d.innerText()) && /"members": \[\n {8}"Ana"/.test(await d.locator('.tl-out-pre').innerText().catch(() => '')), 5000)
    ok(!!back, 'Resume: as you left it, its options too (laid out with 4 spaces), and it says so', await d.innerText())
    await snap(p, 'tools-keep-resumed-light')
    await d.locator('button', { hasText: 'Start Afresh' }).click()
    ok((await d.locator('textarea').first().inputValue()) === '' && !!(await until(async () => !(await kit.api('/tools/work')).items.some((w) => w.tool === 'json'), 5000)), 'Start Afresh: an empty form, and nothing kept')
    await d.locator('.win-btn[aria-label="Close"]').click()
    // A PDF tool: its file kept by where it is; its password never.
    await kit.api('/tools/work/pdf-protect', { files: [{ root: 'home', path: 'Documents/Contract.pdf', name: 'Contract.pdf', size: 900 }] }, 'PUT')
    await p.reload()
    await toTools(p)
    await p.locator('.tl-rr-row[data-kept="pdf-protect"]').getByRole('button', { name: 'Resume' }).click()
    const pd = p.locator('.tl-dialog[data-tool="pdf-protect"]')
    await pd.waitFor({ timeout: 5000 })
    ok(!!(await until(async () => /Contract\.pdf/.test(await pd.locator('.tl-file-list').innerText().catch(() => '')), 5000)), 'a tool with a file: the file is there again', await pd.innerText())
    await pd.locator('input[type="password"]').first().fill('hunter22')
    await pd.locator('input[type="password"]').nth(1).fill('hunter22')
    await sleep(1500)
    ok(!fs.readFileSync(path.join(kit.data, 'tools-work.json'), 'utf8').includes('hunter22'), 'a password typed in it is never kept')
    await pd.locator('.win-btn[aria-label="Close"]').click()
    ok(!withoutCutOff(errors).length, 'no page errors', errors)
    await ctx.close()
  })

  // Kept at once as it closes, not a moment after the last change: the form's own Close, a window
  // closed straight after a change (a browser tab, the desktop app's window), the phone's app going
  // to the background. (Each PUT of a form's work as the page sends it: when, what, and whether it
  // outlives the page; and each look at what was kept, whether it has come back, slow: answered that
  // many ms late, as on a slow link.)
  await part('kept at once as it closes', async () => {
    const watch = (c, slow = 0) => c.addInitScript((slow) => {
      window.__kept = []
      window.__looks = []
      const f = window.fetch
      window.fetch = function (url, o) {
        if (o?.method === 'PUT' && /\/api\/tools\/work\//.test(String(url))) window.__kept.push({ at: performance.now(), body: String(o.body || ''), keepalive: !!o.keepalive })
        const r = f.apply(this, arguments)
        if (!/\/api\/tools\/work$/.test(String(url)) || o?.method) return r
        const look = { done: false }
        window.__looks.push(look)
        return r.then((x) => new Promise((ok) => setTimeout(() => { look.done = true; ok(x) }, slow)))
      }
      document.addEventListener('click', (e) => { if (e.target.closest?.('.tl-dialog .win-btn[aria-label="Close"]')) window.__closed = performance.now() }, true)
    }, slow)
    const forget = async (id) => { await kit.api(`/tools/work/${id}`, null, 'DELETE'); await until(async () => !(await kit.api('/tools/work')).items.some((w) => w.tool === id), 5000, 100) }
    const keptNow = async (id) => (await kit.api('/tools/work')).items.find((w) => w.tool === id) || null
    const openJson = async (p) => {
      await p.locator('.tl-tile[data-tool="json"]').click()
      const d = p.locator('.tl-dialog[data-tool="json"]')
      await d.waitFor({ timeout: 5000 })
      return d
    }
    // The form's own Close, straight after a choice: it goes as the form closes.
    await forget('json')
    const w = await page(b, kit.url, { before: watch })
    await toTools(w.p)
    let d = await openJson(w.p)
    await d.locator('textarea').first().fill('{"closed": "at once"}')
    await d.getByRole('radio', { name: 'Tabs' }).click().catch(() => d.locator('button', { hasText: 'Tabs' }).click())
    await d.locator('.win-btn[aria-label="Close"]').click()
    const sent = await w.p.evaluate(() => ({ closed: window.__closed, kept: window.__kept.map((k) => ({ at: k.at, tabs: /"indent":"tab"/.test(k.body) && /at once/.test(k.body) })) }))
    const asClosed = sent.kept.find((k) => k.tabs && k.at - sent.closed < 300)
    ok(!!asClosed && !!(await until(async () => (await keptNow('json'))?.opts.indent === 'tab', 5000)), 'the form\'s own Close: what was picked just before goes as it closes, not a moment later', sent)
    // A password typed just before Close never leaves the page (nor is it kept).
    await kit.api('/tools/work/pdf-protect', { files: [{ root: 'home', path: 'Documents/Contract.pdf', name: 'Contract.pdf', size: 900 }] }, 'PUT')
    await w.p.reload()
    await toTools(w.p)
    await w.p.locator('.tl-rr-row[data-kept="pdf-protect"]').getByRole('button', { name: 'Resume' }).click()
    d = w.p.locator('.tl-dialog[data-tool="pdf-protect"]')
    await until(async () => /Contract\.pdf/.test(await d.locator('.tl-file-list').innerText().catch(() => '')), 5000)
    await d.locator('input[type="password"]').first().fill('hunter22')
    await d.locator('input[type="password"]').nth(1).fill('hunter22')
    await d.locator('.win-btn[aria-label="Close"]').click()
    await sleep(1200)
    const bodies = await w.p.evaluate(() => window.__kept.map((k) => k.body))
    ok(bodies.some((x) => /Contract\.pdf/.test(x)) && !bodies.some((x) => x.includes('hunter22')) && !fs.readFileSync(path.join(kit.data, 'tools-work.json'), 'utf8').includes('hunter22'), 'a password typed just before Close: never sent to be kept, never kept', bodies)
    ok(!withoutCutOff(w.errors).length, 'no page errors', w.errors)
    await w.ctx.close()
    // The window closed straight after a change (as a browser tab or the desktop app's window closes:
    // beforeunload, then pagehide): kept all the same. Also with the change made while what was kept
    // is still being looked for (a slow link, a busy computer: its first look answered 3 s late).
    for (const how of ['with beforeunload', 'without beforeunload', 'on a slow link, without beforeunload']) {
      await forget('json')
      const x = await page(b, kit.url, { before: (c) => watch(c, /slow/.test(how) ? 3000 : 0) })
      await toTools(x.p)
      d = await openJson(x.p)
      const text = `{"window": "${how}"}`
      await d.locator('textarea').first().fill(text)
      await d.getByRole('radio', { name: '4 spaces' }).click().catch(() => d.locator('button', { hasText: '4 spaces' }).click())
      // (Whether the form's own look, the latest, had come back as it closed: said, and on the slow
      // link, not yet.)
      const looked = await x.p.evaluate(() => window.__looks.length > 0 && window.__looks.at(-1).done)
      await x.p.close({ runBeforeUnload: how === 'with beforeunload' })
      const got = await until(async () => { const k = await keptNow('json'); return k?.typed.text === text && k.opts.indent === '4' && k }, 5000)
      ok((!/slow/.test(how) || !looked) && !!got, `the window closed at once after a change (${how}): what was typed and picked is kept`, { looked, kept: await keptNow('json') })
      await x.ctx.close()
    }
    // The phone's app going to the background straight after a change: it goes then, as a request
    // that outlives the page.
    await forget('json')
    const ph = await page(b, kit.url, { phone: true, before: watch })
    await tapPlace(ph.p, 'tools', { timeout: 20000 })
    await ph.p.waitForSelector('.tl-page .tl-tile', { timeout: 15000 })
    d = await openJson(ph.p)
    await d.locator('textarea').first().fill('{"phone": "away"}')
    const away = await ph.p.evaluate(() => {
      const before = window.__kept.length
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
      return window.__kept.slice(before).map((k) => ({ phone: JSON.parse(k.body).typed?.text === '{"phone": "away"}', keepalive: k.keepalive }))
    })
    ok(away.some((k) => k.phone && k.keepalive) && !!(await until(async () => (await keptNow('json'))?.typed.text === '{"phone": "away"}', 5000)), 'the phone\'s app gone to the background: what was typed goes at once, as a request that outlives the page', away)
    await ph.ctx.close()
    await forget('json')
  })

  await part('the form widens on a wide window', async () => {
    const width = async (w) => {
      const { ctx, p } = await page(b, kit.url, { width: w, height: 900 })
      await toTools(p)
      await p.locator('.tl-tile[data-tool="regex"]').click()
      const dd = p.locator('.tl-dialog[data-tool="regex"]')
      await dd.waitFor({ timeout: 5000 })
      const px = (await dd.boundingBox()).width
      if (w >= 1680) await snap(p, 'tools-keep-wide-form')
      await ctx.close()
      return px
    }
    const [narrow, wide, widest] = [await width(1100), await width(1440), await width(1760)]
    ok(narrow <= 562 && wide >= 670 && widest > wide, 'the options form: as it was on a smaller window, wider at 1280 px and up, wider still at 1680', { narrow, wide, widest })
  })

  await part('Wider, remembered; options side by side', async () => {
    const { ctx, p, errors } = await page(b, kit.url, { width: 1440, height: 900 })
    await toTools(p)
    const open = async () => {
      await p.locator('.tl-tile[data-tool="img-resize"]').click()
      const dd = p.locator('.tl-dialog[data-tool="img-resize"]')
      await dd.waitFor({ timeout: 5000 })
      return dd
    }
    let dd = await open()
    const before = (await dd.boundingBox()).width
    const btn = dd.locator('.tl-wide-btn')
    ok(await btn.isVisible() && (await btn.getAttribute('aria-label')) === 'Wider' && (await btn.getAttribute('aria-pressed')) === 'false', 'the form\'s Wider button, in its header')
    await btn.click()
    const after = (await dd.boundingBox()).width
    const [by, side] = [await dd.locator('.tl-opt').nth(0).boundingBox(), await dd.locator('.tl-opt').nth(1).boundingBox()]
    ok(await dd.evaluate((e) => e.classList.contains('tl-wide')) && after >= 900 && after > before && Math.abs(by.y - side.y) < 2 && side.x > by.x, 'Wider: the form at its widest, its options side by side', { before, after, by, side })
    await snap(p, 'tools-keep-wider-form')
    await dd.locator('.win-btn[aria-label="Close"]').click()
    await p.reload()
    await toTools(p)
    dd = await open()
    ok(await dd.evaluate((e) => e.classList.contains('tl-wide')) && (await dd.locator('.tl-wide-btn').getAttribute('aria-label')) === 'Narrower', 'opened again (the page reloaded): still wider, with Narrower')
    await dd.locator('.tl-wide-btn').click()
    ok(Math.round((await dd.boundingBox()).width) === Math.round(before) && !(await dd.evaluate((e) => e.classList.contains('tl-wide'))), 'Narrower: as it was', (await dd.boundingBox()).width)
    await dd.locator('.win-btn[aria-label="Close"]').click()
    await p.setViewportSize({ width: 900, height: 900 })
    dd = await open()
    ok(!(await dd.locator('.tl-wide-btn').isVisible()), 'a window too narrow for it to be any wider: no Wider')
    await dd.locator('.win-btn[aria-label="Close"]').click()
    ok(!withoutCutOff(errors).length, 'no page errors', errors)
    await ctx.close()
  })

  await part('files that came back don\'t start a tool that only reads them', async () => {
    await kit.api('/tools/work/hash', { files: [{ root: 'home', path: 'Documents/Contract.pdf', name: 'Contract.pdf' }] }, 'PUT')
    const { ctx, p, errors } = await page(b, kit.url)
    await toTools(p)
    await p.locator('.tl-rr-row[data-kept="hash"]').getByRole('button', { name: 'Resume' }).click()
    const d = p.locator('.tl-dialog[data-tool="hash"]')
    await d.waitFor({ timeout: 5000 })
    await until(async () => /Contract\.pdf/.test(await d.locator('.tl-file-list').innerText().catch(() => '')), 5000)
    await sleep(1500)
    ok(/Contract\.pdf/.test(await d.innerText()) && !(await d.locator('.tl-job').count()) && await d.locator('.modal-foot .btn.primary').isVisible(), 'Resume Hash a File: its file is back, and it waits for you to run it', await d.innerText())
    await d.locator('.modal-foot .btn.primary').click()
    ok(!!(await until(async () => /SHA-256/.test(await d.innerText()), 10000)), 'its button runs it')
    await d.locator('.win-btn[aria-label="Close"]').click()
    ok(!withoutCutOff(errors).length, 'no page errors', errors)
    await ctx.close()
  })

  await part('a long job keeps going with the window closed', async () => {
    slow(8)
    await kit.api('/push/subscribe', { subscription: { endpoint: 'https://push.example/phone', keys: { p256dh: 'p', auth: 'a' } }, label: 'Phone' })
    await kit.api('/tools/work/img-faces', { files: ['A', 'B', 'C'].map((n) => ({ root: 'home', path: `Documents/Team ${n}.png`, name: `Team ${n}.png` })) }, 'PUT')
    const w1 = await page(b, kit.url)
    const home = await page(b, kit.url)
    await toTools(w1.p)
    await w1.p.locator('.tl-rr-row[data-kept="img-faces"]').getByRole('button', { name: 'Resume' }).click()
    const d = w1.p.locator('.tl-dialog[data-tool="img-faces"]')
    await d.waitFor({ timeout: 5000 })
    ok(!!(await until(async () => (await d.locator('.tl-file').count()) === 3, 5000)), 'its three pictures, as they were left')
    await d.locator('.btn.primary').click()
    await d.locator('.tl-job.running').waitFor({ timeout: 8000 })
    await d.locator('.win-btn[aria-label="Close"]').click()
    const job = (await kit.api('/tools/jobs')).running[0]
    // Home, in another window: the Tools tile says how far it's got.
    await home.p.waitForSelector('.ht-grid [data-tile="tools"]', { timeout: 20000 })
    const homeRun = await until(async () => { const tx = await home.p.locator('[data-tile="tools"]').innerText(); return /Blur Faces/.test(tx) && tx }, 10000)
    ok(!!homeRun, 'Home\'s Tools tile: the job, and how far it\'s got', homeRun)
    await snap(home.p, 'tools-keep-home-running')
    // The window it was started in shows it in its corner; any other, on its Tools page.
    ok(await w1.p.locator(`.tl-tray .tl-card[data-job="${job.id}"]`).isVisible(), 'the window it was started in: in its corner, as it goes')
    await toTools(home.p)
    const running = await until(async () => { const tx = await home.p.locator('.tl-recent').innerText().catch(() => ''); return /running/i.test(tx) && /Blur Faces/.test(tx) && /Keeps going with the window closed/.test(tx) && tx }, 10000)
    ok(!!running, 'another window\'s Tools page: Running, with how far it\'s got and that it keeps going with the window closed', running)
    await snap(home.p, 'tools-keep-running-light')
    // Every window closed.
    await w1.ctx.close()
    await home.ctx.close()
    await sleep(2500)
    const after = await kit.api('/tools/jobs')
    ok(after.running.some((x) => x.id === job.id) && after.awake === true, 'with every window closed it keeps going on the computer, kept awake', after)
    const end = await until(async () => { const x = await kit.api(`/tools/jobs/${job.id}`); return x.state !== 'running' && x }, 40000)
    ok(end?.state === 'done' && end.outputs.length === 3 && fs.existsSync(D('Team C (faces blurred).png')), 'and finishes, with what it made', end?.state)
    const note = await until(() => { try { return fs.readFileSync(pushed, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((x) => x.note.tag === `tool-${job.id}`) } catch { return null } }, 5000)
    ok(note?.note.title === 'Blur Faces finished', 'a notification as it ends, with what it made', note?.note)
    ok(!!(await until(async () => !(await kit.api('/tools/jobs')).awake, 8000)), 'and the computer is let sleep again')
    // Opened again: what it made, on the Tools page.
    for (const mode of ['light', 'dark']) {
      const w2 = await page(b, kit.url, { mode })
      await toTools(w2.p)
      const fin = w2.p.locator(`.tl-rr-row[data-job="${job.id}"]`)
      await fin.waitFor({ timeout: 10000 })
      const words = await fin.innerText()
      ok(/Blur Faces/.test(words) && /Done/.test(words) && /Team A \(faces blurred\)\.png/.test(words), `(${mode}) opened again, the Tools page says what it made`, words)
      await snap(w2.p, `tools-keep-finished-${mode}`)
      ok(!withoutCutOff(w2.errors).length, `(${mode}) no page errors`, w2.errors)
      await w2.ctx.close()
    }
    slow(0)
  })

  await part('the phone sees the computer\'s', async () => {
    await kit.api('/tools/work/json', { typed: { text: JSON_TEXT }, opts: { indent: 'tab' } }, 'PUT')
    for (const mode of ['light', 'dark']) {
      const ph = await page(b, kit.url, { phone: true, mode })
      await tapPlace(ph.p, 'tools', { timeout: 20000 })
      await ph.p.waitForSelector('.tl-page .tl-tile', { timeout: 15000 })
      const row = ph.p.locator('.tl-rr-row[data-kept="json"]')
      await row.waitFor({ timeout: 10000 })
      const wide = await ph.p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
      const small = await ph.p.locator('.tl-recent button').evaluateAll((l) => l.filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 40) }).length)
      ok(!wide && small === 0, `(${mode}) the phone's Tools tab: Recent from the computer, nothing wider than the screen, each button big enough`, { wide, small })
      await snap(ph.p, `tools-keep-phone-${mode}`)
      await row.getByRole('button', { name: 'Resume' }).tap()
      const d = ph.p.locator('.tl-dialog[data-tool="json"]')
      await d.waitFor({ timeout: 5000 })
      ok(!!(await until(async () => (await d.locator('textarea').first().inputValue()) === JSON_TEXT && /As you left it/.test(await d.innerText()), 8000)), `(${mode}) Resume on the phone: the form as it was left on the computer`, await d.innerText())
      if (mode === 'light') await snap(ph.p, 'tools-keep-phone-resumed')
      ok(!withoutCutOff(ph.errors).length, `(${mode}) no page errors on the phone`, ph.errors)
      await ph.ctx.close()
    }
  })

  await part('Settings', async () => {
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'dark' })
    await p.locator('button[aria-label="Settings"]').first().click({ timeout: 20000 })
    await p.waitForSelector('.st-nav-item', { timeout: 8000 })
    const keep = p.locator('[data-setting="tools-keep"]')
    await keep.waitFor({ timeout: 8000 })
    ok(/Keep Your Work/.test(await keep.innerText()) && /7 days, on this computer only/.test(await keep.innerText()) && await keep.locator('input[type="checkbox"]').isChecked() && /tools? ha(s|ve) work kept/.test(await keep.innerText()), 'Settings › You › Tools: Keep Your Work, on, saying what and for how long, and what\'s kept', await keep.innerText())
    await keep.scrollIntoViewIfNeeded()
    await snap(p, 'tools-keep-settings-dark')
    await keep.locator('input[type="checkbox"]').uncheck()
    ok(!!(await until(async () => { const w = await kit.api('/tools/work'); return w.on === false && !w.items.length && !fs.existsSync(path.join(kit.data, 'tools-work.json')) }, 8000)), 'turned off: nothing kept, and what was is let go')
    await keep.locator('input[type="checkbox"]').check()
    ok(!!(await until(async () => (await kit.api('/tools/work')).on === true, 8000)), 'on again')
    // Bridge AI as an MCP Server: Tools They Can Run, In Terminal.
    await kit.api('/settings', { mcpServer: { on: true } }, 'PATCH')
    await p.locator('.st-nav-item', { hasText: 'Agents & Models' }).first().click()
    await p.locator('.st-tabs [role="tab"]', { hasText: 'MCP Servers' }).click()
    const tools = p.locator('[data-setting="mcp-tools"]')
    await tools.waitFor({ timeout: 15000 })
    await tools.locator('summary').click()
    const sum = await tools.locator('summary').innerText()
    ok(/^(\d+) of \1 tools, for AI apps and in Terminal$/.test(sum), 'Tools They Can Run: every tool on as it starts (none here touches files besides making new ones)', sum)
    await tools.locator('li[data-tool="pdf-rotate"] input').uncheck()
    ok(!!(await until(async () => (await kit.api('/tools/apps')).tools.find((x) => x.id === 'pdf-rotate')?.on === false, 8000)) && /^(\d+) of (?!\1)\d+ tools/.test(await tools.locator('summary').innerText()), 'a switch turned off: kept, and counted', await tools.locator('summary').innerText())
    // Find a tool by name; All Off, All On.
    await tools.getByRole('searchbox', { name: 'Find a tool' }).fill('rotate')
    const found = await tools.locator('li[data-tool]').evaluateAll((l) => l.map((e) => e.dataset.tool))
    ok(found.includes('pdf-rotate') && !found.includes('pdf-merge'), 'Find a tool: only the ones by that name', found)
    await tools.getByRole('searchbox', { name: 'Find a tool' }).fill('zzz')
    ok(/No tool called that/.test(await tools.innerText()), 'none by that name: said')
    await tools.getByRole('searchbox', { name: 'Find a tool' }).fill('')
    await tools.getByRole('button', { name: 'All Off' }).click()
    ok(!!(await until(async () => (await kit.api('/tools/apps')).tools.every((x) => !x.on), 8000)) && /^0 of \d+ tools/.test(await tools.locator('summary').innerText()), 'All Off: every tool off for AI apps and Terminal', await tools.locator('summary').innerText())
    await tools.getByRole('button', { name: 'All On' }).click()
    ok(!!(await until(async () => (await kit.api('/tools/apps')).tools.every((x) => x.on === !x.touches), 8000)) && await tools.getByRole('button', { name: 'All On' }).isDisabled(), 'All On: every one on (one that touches files would stay as it is), and nothing more to turn on', (await kit.api('/tools/apps')).tools.filter((x) => !x.on).map((x) => x.id))
    const term = p.locator('[data-setting="mcp-terminal"]')
    ok(/bridge-ai tool list/.test(await term.innerText()) && /Puts bridge-ai on your Terminal's PATH, at ~\/\.local\/bin\/bridge-ai/.test(await term.innerText()), 'In Terminal: the command, and Add the Command with where it would go', await term.innerText())
    await term.getByRole('button', { name: 'Add the Command' }).click()
    await term.locator('.mcp-app-said.ok').waitFor({ timeout: 10000 })
    ok(/Added: ~\/\.local\/bin\/bridge-ai/.test(await term.innerText()) && /export PATH="\$HOME\/\.local\/bin:\$PATH"/.test(await term.innerText()) && fs.lstatSync(path.join(kit.home, '.local', 'bin', 'bridge-ai')).isSymbolicLink(), 'Add the Command: added, and the line to put its folder on PATH', await term.innerText())
    await tools.scrollIntoViewIfNeeded()
    await snap(p, 'tools-keep-mcp-dark')
    ok(!withoutCutOff(errors).length, 'no page errors', errors)
    await ctx.close()
    const lt = await page(b, kit.url, { mode: 'light' })
    await lt.p.locator('button[aria-label="Settings"]').first().click({ timeout: 20000 })
    await lt.p.locator('.st-nav-item', { hasText: 'Agents & Models' }).first().click()
    await lt.p.locator('.st-tabs [role="tab"]', { hasText: 'MCP Servers' }).click()
    const t2 = lt.p.locator('[data-setting="mcp-tools"]')
    await t2.waitFor({ timeout: 15000 })
    await t2.locator('summary').click()
    await t2.scrollIntoViewIfNeeded()
    await snap(lt.p, 'tools-keep-mcp-light')
    await lt.ctx.close()
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
