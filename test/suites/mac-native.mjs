// Bridge AI on a Mac beyond its own windows (server/macapp.js; Settings › You › On This Mac), with
// stand-ins for macOS: the tools' helper (stand-ins/bridgetools.cjs), whose "app that opens PDFs"
// is a file of the test's own (BRIDGE_TEST_VIEWER), never this computer's, and a made-up Bridge AI
// app (BRIDGE_TEST_APP). Run in the browser BRIDGE_TEST_BROWSER names.
//   Which app opens PDFs: asked of macOS each time (Preview to start); turned on only by a person
//   (the app's own window, a paired phone), never a program with the key or a browser tab; the app
//   before it kept and put back as it's turned off; another picked in Finder meanwhile, shown, and
//   nothing put back over it; macOS refusing, said; run from Bridge AI's code (no app), why not.
//   A PDF opened from Finder or dropped on the Dock (the desktop app's opened): where it is for
//   Studio, at the computer only; not a PDF, gone, or in a folder Bridge AI keeps out of, said.
//   PDF to Pictures and Crop PDF on a Mac go to the helper (pages, trim), and to pdf.js when it can't
//   draw them, with each page made once.
//   In the window (light and dark): On This Mac's switch, what opens your PDFs now, turned on and
//   off; in a browser tab, why not; the desktop app's PDF from Finder opening in Studio, several
//   files getting the tools; a phone through the relay: the same switch, as this computer's,
//   nothing wider than the screen. Not a Mac: one line saying it's a Mac's, no switch.
import fs from 'node:fs'
import path from 'node:path'
import { PDFDocument, rgb } from 'pdf-lib'
import sharp from 'sharp'
import { startKit, startRelay, checks, until, sleep, browser, page, shot as shotNow, phoneFaults, phoneNotes, phoneSaw, asWindow, listening, OUT, ROOT, TEST, IS_MAC } from '../lib/harness.mjs'
import { textPdf } from '../lib/toolfiles.mjs'
import { appOf } from '../../server/macapp.js'

const { ok, skip, done } = checks('mac-native')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const DIR = path.join(OUT, `mac-native-${process.env.BRIDGE_TEST_BROWSER || 'chromium'}-${process.pid}`)
fs.rmSync(DIR, { recursive: true, force: true })
fs.mkdirSync(DIR, { recursive: true })

// A made-up app: its Info.plist with its id, as macOS reads one.
// pdf: it opens PDFs (its document types take com.adobe.pdf).
const fakeApp = (name, id, { pdf = true } = {}) => {
  const app = path.join(DIR, 'Applications', `${name}.app`)
  fs.mkdirSync(path.join(app, 'Contents'), { recursive: true })
  const types = pdf ? '<key>CFBundleDocumentTypes</key><array><dict><key>LSItemContentTypes</key><array><string>com.adobe.pdf</string></array></dict></array>' : ''
  fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${id}</string><key>CFBundleName</key><string>${name}</string>${types}</dict></plist>\n`)
  return app
}
const BRIDGE = fakeApp('Bridge AI', 'dev.bridge-ai.app')
const SKIM = fakeApp('Skim', 'net.sourceforge.skim-app.skim')
const NOTES = fakeApp('Notes', 'com.example.notes', { pdf: false })
const SLOW = path.join(DIR, 'viewer-slow')
const IGNORE = path.join(DIR, 'viewer-ignore')
const VIEWER = path.join(DIR, 'viewer.json')
const REFUSE = path.join(DIR, 'refuse')
const viewerNow = () => { try { return JSON.parse(fs.readFileSync(VIEWER, 'utf8')) } catch { return { app: '/System/Applications/Preview.app', name: 'Preview' } } }
// The helper: the stand-in, or (with a mark file) one that can't draw pages, as a damaged one couldn't,
// or one that names a file outside its folder as a page it drew (EVIL: what it names).
const NOPAGES = path.join(DIR, 'no-pages')
const EVIL = path.join(DIR, 'evil-pages')
const helperFor = (bin) => {
  const h = path.join(bin, 'bridgetools')
  fs.writeFileSync(h, `#!/bin/sh\nif [ "$1" = pages ] && [ -e "${NOPAGES}" ]; then echo "Page 1 couldn't be drawn." >&2; exit 1; fi\nif [ "$1" = pages ] && [ -e "${EVIL}" ]; then cat > /dev/null; f=$(cat "${EVIL}"); printf '{"pages":[{"page":1,"file":"%s","width":10,"height":10},{"page":2,"file":"%s","width":10,"height":10}]}' "$f" "$f"; exit 0; fi\nexec "${process.execPath}" "${path.join(TEST, 'stand-ins', 'bridgetools.cjs')}" "$@"\n`, { mode: 0o755 })
  return h
}

// ---------- The app it belongs to ----------
await part('the Bridge AI app around the server', async () => {
  const was = process.env.BRIDGE_TEST_APP
  delete process.env.BRIDGE_TEST_APP
  try {
    const helper = '/Applications/Bridge AI.app/Contents/Frameworks/Bridge AI Helper.app/Contents/MacOS/Bridge AI Helper'
    const want = IS_MAC ? '/Applications/Bridge AI.app' : null
    ok(appOf(helper, true) === want && appOf('/usr/local/bin/node', false) === null && appOf('/Volumes/Work/Apps/Bridge AI.app/Contents/MacOS/Bridge AI', true) === (IS_MAC ? '/Volumes/Work/Apps/Bridge AI.app' : null),
      'the outermost .app around the app\'s own Helper (a Mac\'s app only; none when it runs from Bridge AI\'s code)', [appOf(helper, true)])
  } finally { if (was) process.env.BRIDGE_TEST_APP = was }
})

const relay = await startRelay('mac-native')
const kit = await startKit('mac-native', {
  window: true,
  env: ({ bin, data }) => {
    fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile))
    return { BRIDGE_TOOLS_HELPER: helperFor(bin), BRIDGE_TEST_VIEWER: VIEWER, BRIDGE_TEST_APP: BRIDGE, BRIDGE_COMPUTER_NAME: 'Studio Mac', BRIDGE_TEST_VIEWER_REFUSE: REFUSE, BRIDGE_TEST_VIEWER_SLOW: SLOW, BRIDGE_TEST_VIEWER_IGNORE: IGNORE }
  },
})
const raw = async (p, body, headers = {}) => {
  const r = await fetch(`${kit.url}/api${p}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined })
  return { status: r.status, ...(await r.json().catch(() => ({}))) }
}
const docs = path.join(kit.home, 'Documents')
fs.mkdirSync(docs, { recursive: true })
const D = (...p) => path.join(docs, ...p)

try {
  await kit.api('/setup', { name: 'Tester' })

  if (!IS_MAC) {
    await part('not a Mac', async () => {
      const st = await kit.api('/mac')
      ok(st.mac === false && st.pdf === null, 'this computer isn\'t a Mac: nothing to turn on', st)
      const r = await kit.app('/mac/pdf', { on: true }).then((x) => x, (e) => ({ refused: e.message }))
      ok(!!r.refused, 'turning it on is refused', r)
    })
  } else {
    // ---------- Which app opens PDFs ----------
    await part('which app opens PDFs', async () => {
      const st = await kit.api('/mac')
      ok(st.mac && st.pdf.can && !st.pdf.on && st.pdf.now?.name === 'Preview' && !st.pdf.error, 'macOS asked: Preview opens PDFs, Bridge AI can be made the one', st)
      const key = await raw('/mac/pdf', { on: true })
      ok(key.status === 403 && key.code === 'person' && /Bridge AI's own window on Studio Mac, or on a phone paired with it/.test(key.error) && viewerNow().name === 'Preview', 'a program with the key can\'t change it (nor a browser tab, nor an agent): said where it\'s done, nothing changed', key)
      const on = await kit.app('/mac/pdf', { on: true })
      ok(on.pdf.on && on.pdf.was?.name === 'Preview' && viewerNow().app === BRIDGE, 'turned on in the app\'s window: Bridge AI is the one, Preview kept to put back', { on, now: viewerNow() })
      const off = await kit.app('/mac/pdf', { on: false })
      ok(!off.pdf.on && off.pdf.now?.name === 'Preview' && viewerNow().name === 'Preview' && !fs.existsSync(path.join(kit.data, 'pdf-app.json')), 'turned off: Preview put back, nothing kept', { off, now: viewerNow() })
      // Another app before it: that one put back.
      fs.writeFileSync(VIEWER, JSON.stringify({ app: SKIM, id: 'net.sourceforge.skim-app.skim', name: 'Skim' }))
      const on2 = await kit.app('/mac/pdf', { on: true })
      const off2 = await kit.app('/mac/pdf', { on: false })
      ok(on2.pdf.was?.name === 'Skim' && off2.pdf.now?.name === 'Skim' && viewerNow().app === SKIM, 'the app before it, whichever it was, is the one put back', { on2, off2 })
      // Another picked in Finder while it was on: shown as it is, and nothing put back over it.
      await kit.app('/mac/pdf', { on: true })
      fs.writeFileSync(VIEWER, JSON.stringify({ app: '/System/Applications/Preview.app', id: 'com.apple.Preview', name: 'Preview' }))
      const st2 = await kit.api('/mac')
      const off3 = await kit.app('/mac/pdf', { on: false })
      ok(!st2.pdf.on && st2.pdf.now?.name === 'Preview' && !off3.pdf.on && viewerNow().name === 'Preview' && !fs.existsSync(path.join(kit.data, 'pdf-app.json')), 'another picked in Finder meanwhile: shown, and turning it off leaves that one', { st2, off3 })
      // macOS saying no: said, and nothing changed.
      fs.writeFileSync(REFUSE, '')
      const no = await kit.app('/mac/pdf', { on: true })
      fs.rmSync(REFUSE)
      ok(!no.pdf.on && /macOS didn't change the app that opens PDFs/.test(no.pdf.error || '') && viewerNow().name === 'Preview', 'macOS refusing: said, and the app before it still opens them', no)
      const still = await kit.api('/mac')
      await kit.app('/mac/pdf', { on: true })
      const fine = await kit.app('/mac/pdf', { on: false })
      ok(/macOS didn't change/.test(still.pdf.error || '') && !fine.pdf.error && viewerNow().name === 'Preview', 'what went wrong stays said until the next change goes through', { still: still.pdf, fine: fine.pdf })
    })

    // ---------- One change at a time, macOS's own word, nothing changed by a look ----------
    await part('which app opens PDFs: one change at a time, as macOS says, a look changes nothing', async () => {
      const kept = path.join(kit.data, 'pdf-app.json')
      fs.writeFileSync(VIEWER, JSON.stringify({ app: SKIM, id: 'net.sourceforge.skim-app.skim', name: 'Skim' }))
      await kit.app('/mac/pdf', { on: true })
      // Another app picked in Finder meanwhile: a look at Settings changes nothing.
      fs.writeFileSync(VIEWER, JSON.stringify({ app: '/System/Applications/Preview.app', id: 'com.apple.Preview', name: 'Preview' }))
      await kit.api('/mac')
      await kit.api('/mac')
      ok(fs.existsSync(kept), 'a look at what opens PDFs changes nothing (what was kept to put back stays)')
      // Turned off with a third app the one: that app left, and what was kept let go then.
      const off = await kit.app('/mac/pdf', { on: false })
      ok(viewerNow().name === 'Preview' && !fs.existsSync(kept) && !off.pdf.on, 'turned off while a third app opens them: that app left as it is, and only now what was kept let go', off.pdf)
      // On then off, the second asked while macOS is still making the first: they go in turn.
      fs.writeFileSync(VIEWER, JSON.stringify({ app: SKIM, id: 'net.sourceforge.skim-app.skim', name: 'Skim' }))
      fs.writeFileSync(SLOW, '700')
      const both = Promise.all([kit.app('/mac/pdf', { on: true }), sleep(150).then(() => kit.app('/mac/pdf', { on: false }))])
      await both
      fs.rmSync(SLOW)
      ok(viewerNow().app === SKIM && !fs.existsSync(kept), 'on, then off while the first is still being made: one at a time, so off wins and Skim is back', viewerNow())
      // macOS saying yes and changing nothing: its own word goes.
      fs.writeFileSync(IGNORE, '')
      const said = await kit.app('/mac/pdf', { on: true })
      fs.rmSync(IGNORE)
      ok(!said.pdf.on && /macOS kept Skim as the app that opens PDFs/.test(said.pdf.error || '') && !fs.existsSync(kept), 'macOS saying yes but keeping another: what it kept is said, nothing to put back', said.pdf)
      // An app that doesn't open PDFs, kept: never made the one again; Preview instead.
      fs.writeFileSync(VIEWER, JSON.stringify({ app: NOTES, id: 'com.example.notes', name: 'Notes' }))
      await kit.app('/mac/pdf', { on: true })
      const back = await kit.app('/mac/pdf', { on: false })
      ok(viewerNow().name === 'Preview' && !back.pdf.error, 'the app kept doesn\'t open PDFs: Preview put back instead', { now: viewerNow(), back: back.pdf })
      const studio = fs.readFileSync(path.join(ROOT, 'src', 'components', 'studio', 'pdf', 'pdfjs.js'), 'utf8')
      ok((studio.match(/isEvalSupported: false/g) || []).length >= 2, 'Studio\'s pdf.js (a PDF opened from Finder opens there) never runs code a PDF carries: isEvalSupported off where it opens one')
    })

    // ---------- A PDF opened from Finder or the Dock ----------
    await part('a PDF opened from Finder or the Dock', async () => {
      await textPdf(D('Contract.pdf'), [['A contract to read']])
      const at = await kit.api('/mac/opened', { file: D('Contract.pdf') })
      ok(at.at?.root === 'home' && at.at.path === 'Documents/Contract.pdf' && at.at.name === 'Contract.pdf', 'where it is, for Studio to open it', at)
      fs.writeFileSync(D('Notes.txt'), 'notes')
      const txt = await raw('/mac/opened', { file: D('Notes.txt') })
      const gone = await raw('/mac/opened', { file: D('Gone.pdf') })
      fs.writeFileSync(path.join(kit.data, 'Secret.pdf'), '%PDF-1.4')
      const inside = await raw('/mac/opened', { file: path.join(kit.data, 'Secret.pdf') })
      const far = await raw('/mac/opened', { file: D('Contract.pdf') }, { 'x-bridge-relay': '1' })
      ok(txt.status === 400 && gone.status === 404 && /Gone\.pdf isn't there any more/.test(gone.error) && inside.at === null && far.status === 403, 'not a PDF, gone, in Bridge AI\'s own folder (kept out of), or asked from afar: said, nothing opened', { txt, gone, inside, far })
      const main = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
      ok(/CustomEvent\('bridge-tool', \{ detail: \{ files: \$\{JSON\.stringify\(files\)\}, door: 'drop', opened: true \} \}\)/.test(main), 'the desktop app says a file it was opened with (Finder, the Dock) is one it was opened with')
    })

    // ---------- PDF to Pictures and Crop PDF: the helper, then pdf.js ----------
    await part('PDF to Pictures and Crop PDF on a Mac', async () => {
      await textPdf(D('Deck.pdf'), [['Slide one'], ['Slide two']])
      const run = async (tool, opts) => { let j = await kit.api('/tools/run', { tool, inputs: [{ root: 'home', path: 'Documents/Deck.pdf' }], opts, wait: 30000 }); for (let i = 0; j.state === 'running' && i < 10; i++) j = await kit.api(`/tools/jobs/${j.id}?wait=1`); return j }
      const white = async (f) => (await sharp(f).stats()).channels.every((c) => c.min === 255)
      const j = await run('pdf-to-images', { format: 'png', dpi: '72' })
      const dir = D('Deck (pictures)')
      const files = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []
      ok(j.state === 'done' && files.join() === 'Deck p1.png,Deck p2.png' && await white(path.join(dir, files[0])), 'drawn by the Mac\'s helper (the stand-in\'s pages are white)', { files, j })
      fs.writeFileSync(NOPAGES, '')
      const k = await run('pdf-to-images', { format: 'png', dpi: '72' })
      fs.rmSync(NOPAGES)
      const dir2 = D('Deck (pictures) 2')
      const files2 = fs.existsSync(dir2) ? fs.readdirSync(dir2).sort() : []
      ok(k.state === 'done' && files2.join() === 'Deck p1.png,Deck p2.png' && !(await white(path.join(dir2, files2[0]))), 'the helper can\'t draw them: pdf.js does, each page made once', { files2, k })
      // A helper naming a file outside its own folder as a page: never copied out; pdf.js draws them.
      const secret = path.join(kit.home, 'Private', 'secret.png')
      fs.mkdirSync(path.dirname(secret), { recursive: true })
      fs.writeFileSync(secret, 'not for the pictures folder')
      fs.writeFileSync(EVIL, secret)
      const e = await run('pdf-to-images', { format: 'png', dpi: '72' })
      fs.rmSync(EVIL)
      const dir3 = D('Deck (pictures) 3')
      const files3 = fs.existsSync(dir3) ? fs.readdirSync(dir3).sort() : []
      ok(e.state === 'done' && files3.length === 2 && files3.every((f) => !fs.readFileSync(path.join(dir3, f)).equals(fs.readFileSync(secret))), 'a page the helper says is outside its own folder: never copied out (pdf.js draws them instead)', { files3, e })
      fs.writeFileSync(D('Deck.pdf.trim'), JSON.stringify({ left: 50, top: 60, right: 70, bottom: 80, blank: [2] }))
      const c = await run('pdf-crop', { mode: 'auto', padding: 10 })
      const box = fs.existsSync(D('Deck (cropped).pdf')) ? (await PDFDocument.load(fs.readFileSync(D('Deck (cropped).pdf')))).getPage(0).getCropBox() : null
      ok(c.state === 'done' && box && box.x === 40 && box.y === 70 && box.width === 612 - 40 - 60 && box.height === 792 - 70 - 50 && /cropped 1 page/.test(c.notes.join()), 'Auto-trim by the helper: the white it found, less the padding; a blank page left', { box, notes: c.notes })
    })
  }

  // ---------- In the window, a browser tab and a phone ----------
  const { b, which } = await browser()
  const tag = which === 'webkit' ? 'webkit-' : ''
  const shot = async (p, name) => { await p.evaluate(() => Promise.all(document.getAnimations().map((x) => x.finished.catch(() => {})))).catch(() => {}); return shotNow(p, name) }
  const openYou = async (p) => {
    await listening(p, 'bridge-open-settings')
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'you' } })))
    await p.locator('.modal.settings .st-you').waitFor({ timeout: 15000 })
  }
  const mac = (root) => root.locator('.st-mac')
  try {
    for (const mode of ['light', 'dark']) {
      await part(`On This Mac in the window (${mode})`, async () => {
        fs.rmSync(VIEWER, { force: true })
        const { p, errors } = await page(b, kit.url, { mode, before: (ctx) => asWindow(ctx, kit.windowSecret) })
        await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
        await openYou(p)
        if (!IS_MAC) {
          const text = await mac(p).innerText()
          ok(/Opening your PDFs in Bridge AI is for a Mac, with Finder\. Not on Windows or Linux yet\./.test(text) && !(await mac(p).locator('input').count()), 'not a Mac: one line saying so, nothing to turn on', text)
          await mac(p).scrollIntoViewIfNeeded()
          await shot(p, `${tag}mac-native-not-mac-${mode}`)
          await p.context().close()
          return
        }
        const sw = mac(p).locator('input[type="checkbox"]')
        await sw.waitFor({ timeout: 10000 })
        ok(/On This Mac/.test(await mac(p).innerText()) && /Open PDFs in Bridge AI/.test(await mac(p).innerText()) && !(await sw.isChecked()) && /Preview opens your PDFs now\./.test(await mac(p).innerText()), 'On This Mac: Open PDFs in Bridge AI, off, and what opens them now', await mac(p).innerText())
        await mac(p).scrollIntoViewIfNeeded()
        await shot(p, `${tag}mac-native-off-${mode}`)
        await sw.click()
        ok(await until(async () => /Bridge AI opens your PDFs\. Turned off, Preview opens them again\./.test(await mac(p).innerText()) && viewerNow().app === BRIDGE && await sw.isChecked(), 8000), 'turned on: Bridge AI opens them, and which comes back', await mac(p).innerText())
        await shot(p, `${tag}mac-native-on-${mode}`)
        await sw.click()
        ok(await until(async () => /Preview opens your PDFs now\./.test(await mac(p).innerText()) && viewerNow().name === 'Preview' && !(await sw.isChecked()), 8000), 'turned off: Preview again')
        if (mode === 'light') {
          // The desktop app's PDF from Finder or the Dock: in Studio.
          await textPdf(D('Opened.pdf'), [['Opened from Finder']])
          await p.keyboard.press('Escape')
          await listening(p, 'bridge-tool')
          await p.evaluate((f) => window.dispatchEvent(new CustomEvent('bridge-tool', { detail: { files: [{ file: f, name: 'Opened.pdf' }], door: 'drop', opened: true } })), D('Opened.pdf'))
          ok(!!(await until(async () => (await p.locator('.sd-pdf').count()) > 0 && /Opened\.pdf/.test(await p.locator('body').innerText()), 15000)), 'a PDF opened from Finder or the Dock opens in Studio, its pages to read')
          await shot(p, `${tag}mac-native-opened`)
          await p.evaluate((fs2) => window.dispatchEvent(new CustomEvent('bridge-tool', { detail: { files: fs2, door: 'drop', opened: true } })), [{ file: D('Opened.pdf'), name: 'Opened.pdf' }, { file: D('Contract.pdf'), name: 'Contract.pdf' }])
          ok(!!(await until(async () => /Tools for 2 PDFs/i.test(await p.locator('.tl-picker').getAttribute('aria-label').catch(() => '')), 8000)), 'two at once: the tools for them, as before')
        }
        ok(!errors.length, `no page errors (${mode})`, errors)
        await p.context().close()
      })
    }

    if (IS_MAC) {
      await part('in a browser tab', async () => {
        const { p } = await page(b, kit.url, { mode: 'light' })
        await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
        await openYou(p)
        const sw = mac(p).locator('input[type="checkbox"]')
        await sw.waitFor({ timeout: 10000 })
        await sw.click()
        ok(await until(async () => /changed in Bridge AI's own window on Studio Mac, or on a phone paired with it/.test(await mac(p).innerText()), 8000) && !(await sw.isChecked()) && viewerNow().name === 'Preview', 'a browser tab can\'t: it says where, and the switch stays off', await mac(p).innerText())
        await p.context().close()
      })
    }

    // ---------- A phone, for this computer ----------
    await until(async () => (await kit.api('/relay')).online, 20000)
    for (const mode of ['light', 'dark']) {
      await part(`on a phone (${mode})`, async () => {
        const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ...(which === 'chromium' ? { isMobile: true } : {}), hasTouch: true, deviceScaleFactor: 2, colorScheme: mode })
        await ctx.addInitScript(() => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })) } catch { /* no storage */ } })
        await phoneNotes(ctx)
        const ph = await ctx.newPage()
        const errs = []
        ph.on('pageerror', (e) => errs.push(e.message))
        const before = new Set((await kit.api('/relay')).devices.map((x) => x.id))
        await ph.goto(`${relay.url}/#pair=${(await kit.api('/relay/pair', {})).pairing.code}`)
        await ph.locator('#pair-go').click({ timeout: 15000 })
        const frame = () => ph.frames().find((f) => f !== ph.mainFrame() && f.url().startsWith(relay.url))
        const opened = await until(() => frame()?.locator('.tabbar button').count(), 40000)
        const dev = await until(async () => (await kit.api('/relay')).devices.find((x) => !before.has(x.id) && x.kind !== 'computer'), 15000, 200)
        if (dev) await until(() => kit.api(`/relay/devices/${dev.id}/keep`, {}).then(() => true, () => false), 10000, 200)
        ok(!!opened && !!dev, `paired through the relay (${mode})`, opened && dev ? null : await phoneSaw(ph))
        if (!opened || !dev) { await ctx.close(); return }
        const fr = frame()
        await openYou(fr)
        if (!IS_MAC) { ok(/is for a Mac/.test(await mac(fr).innerText()), 'not a Mac: the line, on the phone too'); await ctx.close(); return }
        const sw = mac(fr).locator('input[type="checkbox"]')
        await sw.waitFor({ timeout: 10000 })
        await mac(fr).scrollIntoViewIfNeeded()
        ok(/On This Mac/.test(await mac(fr).innerText()) && /opens your PDFs/.test(await mac(fr).innerText()), 'the phone shows this computer\'s switch, and what opens its PDFs', await mac(fr).innerText())
        if (mode === 'light') {
          await sw.click()
          ok(await until(() => viewerNow().app === BRIDGE, 8000), 'turned on from the phone (a phone of yours is you): Bridge AI opens the computer\'s PDFs')
          await until(() => sw.isChecked(), 5000)
          await sw.click()
          await until(() => viewerNow().name === 'Preview', 8000)
        }
        const faults = await phoneFaults(fr, '.modal.settings')
        ok(!faults.wider && !faults.past?.length && !(await fr.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), `nothing wider than the screen (${mode})`, faults)
        await fr.evaluate(() => Promise.all(document.getAnimations().map((x) => x.finished.catch(() => {})))).catch(() => {})
        await sleep(200)
        await shotNow(ph, `${tag}mac-native-phone-${mode}`)
        ok(!errs.length, `no page errors on the phone (${mode})`, errs)
        await ctx.close()
      })
    }
  } finally { await b.close() }

  // ---------- Run from Bridge AI's code: no app to open PDFs with ----------
  if (IS_MAC) {
    await part('run from Bridge AI\'s code', async () => {
      const k2 = await startKit('mac-native-code', { env: ({ bin }) => ({ BRIDGE_TOOLS_HELPER: helperFor(bin), BRIDGE_TEST_VIEWER: VIEWER }) })
      try {
        const st = await k2.api('/mac')
        ok(st.mac && !st.pdf.can && /for the Bridge AI app/.test(st.pdf.why), 'no app around the server: why it can\'t be turned on here', st)
      } finally { k2.stop() }
    })
  } else skip('run from Bridge AI\'s code', 'a Mac\'s')
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally {
  kit.stop()
  relay.stop()
}
process.exit(done().fail ? 1 : 0)
