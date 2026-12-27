// Screenshot Studio in the app, in the browser BRIDGE_TEST_BROWSER names (Chromium and WebKit), with
// the desktop app's part stood in for (window.bridgeApp.shot, as desktop/screenshot.js answers): its
// pictures are drawn in the page, so nothing looks at the screen and macOS is asked nothing.
//   From Tools: what to capture (Part of Screen, Window, Scrolling Page, Whole Screen), the first time macOS
//   will ask said quietly; a capture straight into the editor.
//   Each mark: arrow, callout (with its words), numbered steps (1, 2, 3), highlight, Blur, Redact;
//   picked and taken away, undone and done again.
//   Blur and Redact as an attacker reads the PNG: two pictures that differ only under them come out
//   the same, pixel for pixel; the secret's colours nowhere; only the picture's chunks, nothing after
//   its end; everything else exactly as it was taken.
//   The frame: a backdrop with space, corners and a shadow; the picture's own shape, 16:9 and 4:5,
//   each PNG exactly the size it says.
//   A scrolling page: a window with a header that stays put, scrolled by "Bridge AI" (the stand-in's
//   wheel) to its end, joined into one picture the same as the whole page, pixel for pixel; the bar's
//   words; it stops by itself when the page does.
//   Where it can't: Screen Recording not allowed (said, with Open System Settings), Windows (said,
//   with what to do), a browser that isn't the app (said), a phone (capture on the computer).
//   On a phone, 390 px wide, in WebKit too: a picture from the phone marked up, framed and saved,
//   nothing wider than the screen, each control a target big enough.
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { startKit, checks, browser, page, shot as shotNow, phoneFaults, tapPlace, until } from '../lib/harness.mjs'

const { ok, done } = checks('screenshot-ui')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const kit = await startKit('screenshot-ui')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const shot = async (p, name) => {
  await p.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.effect?.getComputedTiming?.().iterations !== Infinity).map((x) => x.finished.catch(() => {})))).catch(() => {})
  return shotNow(p, name)
}
const { pngChunks, pngSize } = await import('../../src/components/tools/shotkit.js')

// The desktop app's part, stood in for: its pictures drawn here. A "window" with a secret in it
// (window.__secret picks it) for Area and Window; a long page with a header that stays put for
// Scrolling, scrolled by the stand-in's wheel; what's asked of it, in window.__shot.
const STAND_IN = () => {
  const log = []
  window.__shot = log
  const png = (c) => new Promise((ok) => c.toBlob((b) => b.arrayBuffer().then((a) => ok(new Uint8Array(a))), 'image/png'))
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c }
  // A window's picture: a title bar, lines of text, and the secret in its own place.
  const windowPic = (w, h) => {
    const c = canvas(w, h)
    const g = c.getContext('2d')
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h)
    g.fillStyle = '#e8eaee'; g.fillRect(0, 0, w, 40)
    g.fillStyle = '#334'
    for (let i = 0; i < 12; i++) g.fillRect(30, 70 + i * 24, 120 + ((i * 53) % 300), 10)
    // The secret: a token in bright green, a different one each time (__secret).
    const s = window.__secret || 1
    g.fillStyle = '#00ff00'
    for (let i = 0; i < 16; i++) if (((s >> (i % 8)) + i * 7) % 3) g.fillRect(400 + i * 9, 150 + ((s * (i + 3)) % 30), 7, 12)
    g.fillStyle = '#ff00ff'
    g.fillRect(420, 260, 40 + (s % 50), 20)
    return c
  }
  // The long page: a header 60 px tall that stays put, then 1400 px of numbered lines.
  const PW = 600, PH = 400, HEAD = 60, LONG = 1400
  const full = canvas(PW, HEAD + LONG)
  {
    const g = full.getContext('2d')
    g.fillStyle = '#fafbfc'; g.fillRect(0, 0, PW, HEAD + LONG)
    g.fillStyle = '#2a63c7'; g.fillRect(0, 0, PW, HEAD)
    g.fillStyle = '#fff'; g.font = '20px sans-serif'; g.fillText('Release notes', 16, 38)
    for (let y = HEAD + 10, i = 0; y < HEAD + LONG - 20; y += 22, i++) {
      g.fillStyle = `hsl(${(i * 37) % 360} 55% 35%)`
      g.fillRect(24, y, 60 + ((i * 97) % 420), 9)
      g.fillStyle = '#556'
      g.fillRect(24 + 70 + ((i * 97) % 420), y, (i * 13) % 50, 9)
    }
  }
  window.__fullPage = full
  let off = 0
  let stopped = false
  const pageAt = () => {
    const c = canvas(PW, PH)
    const g = c.getContext('2d')
    g.drawImage(full, 0, 0, PW, HEAD, 0, 0, PW, HEAD)
    g.drawImage(full, 0, HEAD + off, PW, PH - HEAD, 0, HEAD, PW, PH - HEAD)
    return c
  }
  window.bridgeApp = {
    platform: 'darwin',
    desktop: true,
    shot: {
      can: async () => { log.push('can'); return window.__shotCan || { can: true, screen: 'ask', control: true } },
      sources: async () => { log.push('sources'); return { screens: [{ id: 'screen:1', name: 'Built-in Retina Display', w: 3024, h: 1964 }], windows: [{ id: 'window:42', name: 'Release notes', app: 'Safari', w: PW, h: PH }, { id: 'window:7', name: 'Inbox', app: 'Mail', w: 640, h: 400 }] } },
      take: async (o) => { log.push(`take ${o.kind} ${o.id || ''}`.trim()); if (window.__takeSays) return window.__takeSays; return { png: await png(windowPic(640, 400)) } },
      scroll: async (o) => {
        log.push(`scroll ${o.op}${o.op === 'move' ? ` ${o.dy}` : ''}`)
        if (o.op === 'begin') { off = 0; stopped = false; return { ok: true, auto: true, name: 'Release notes', app: 'Safari' } }
        if (o.op === 'frame') return stopped ? { stopped: true } : { png: await png(pageAt()) }
        if (o.op === 'move') { off = Math.min(LONG - (PH - HEAD), off + o.dy); return { ok: true } }
        if (o.op === 'progress') { window.__px = o.px; return true }
        if (o.op === 'end') return true
        return null
      },
      allow: async (what) => { log.push(`allow ${what}`); return true },
      stop: async () => { stopped = true; return true },
      bar: async () => ({ on: false }),
    },
  }
}

const studio = (p) => p.locator('.modal.shot')
const state = (p) => studio(p).getAttribute('data-state')
async function openStudio(p) {
  await p.locator('.rail-nav-btn', { hasText: 'Tools' }).first().click()
  await p.locator('.tl-tile[data-tool="screenshot"]').click({ timeout: 15000 })
  await studio(p).waitFor({ timeout: 10000 })
}
// A drag over the picture, in parts of its shown size (0 to 1).
async function drag(p, a, z) {
  // (Once the picture has its place: on a busy machine the tools beside it can still be laying out, and a
  // mark a pixel off is another picture.)
  let box = null
  await until(async () => { const was = box; box = await p.locator('.shot-canvas').boundingBox(); return !!was && !!box && ['x', 'y', 'width', 'height'].every((k) => was[k] === box[k]) }, 5000, 120)
  await p.mouse.move(box.x + box.width * a[0], box.y + box.height * a[1])
  await p.mouse.down()
  await p.mouse.move(box.x + box.width * ((a[0] + z[0]) / 2), box.y + box.height * ((a[1] + z[1]) / 2), { steps: 3 })
  await p.mouse.move(box.x + box.width * z[0], box.y + box.height * z[1], { steps: 3 })
  await p.mouse.up()
}
const mark = (p, id) => p.locator(`.shot-tools [data-mark="${id}"]`).click()
const marks = async (p) => Number(await p.locator('.shot-canvas').getAttribute('data-items'))
// Save PNG's file: its bytes.
async function saved(p) {
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.locator('[data-out="save"]').click()])
  return fs.readFileSync(await dl.path())
}
const rawOf = async (bytes) => sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true })

try {
  await kit.api('/setup', { name: 'Tester' })

  // ---------- On the computer, in the app (stood in for) ----------
  const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky', before: (c) => c.addInitScript(STAND_IN) })
  await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })

  await part('what to capture', async () => {
    await openStudio(p)
    await p.locator('.shot-kind').first().waitFor({ timeout: 8000 })
    const kinds = await p.locator('.shot-kind b').allInnerTexts()
    const how = await p.locator('.shot-how').innerText()
    ok(kinds.join() === 'Part of Screen,Window,Scrolling Page,Whole Screen' && /first time, macOS asks/.test(how) && (await p.evaluate(() => window.__shot.every((x) => x === 'can'))), 'Part of Screen, Window, Scrolling Page and Whole Screen; the first time macOS will ask is said, and nothing\'s asked of it yet', { kinds, how, log: await p.evaluate(() => window.__shot) })
    ok(/Drop one here/.test(await p.locator('.shot-open').innerText()), 'or a picture to open, drop or paste')
    await shot(p, `${tag}screenshot-start`)
  })

  await part('an area, into the editor', async () => {
    await p.locator('.shot-kind[data-kind="area"]').click()
    await p.locator('.shot-canvas').waitFor({ timeout: 8000 })
    ok((await state(p)) === 'editing' && (await p.locator('.shot-out').getAttribute('data-w')) === '640' && (await p.locator('.shot-out').getAttribute('data-h')) === '400', 'the picture taken goes straight into the editor, at its own size', await p.locator('.shot-out').innerText())
  })

  await part('each mark', async () => {
    await mark(p, 'arrow'); await drag(p, [0.1, 0.8], [0.3, 0.55])
    await mark(p, 'callout'); await drag(p, [0.15, 0.3], [0.05, 0.12])
    await p.locator('.shot-text').fill('Click Save')
    await p.keyboard.press('Enter')
    await mark(p, 'step')
    for (const at of [[0.08, 0.45], [0.08, 0.6], [0.08, 0.75]]) { const box = await p.locator('.shot-canvas').boundingBox(); await p.mouse.click(box.x + box.width * at[0], box.y + box.height * at[1]) }
    await mark(p, 'highlight'); await drag(p, [0.04, 0.16], [0.3, 0.24])
    ok((await marks(p)) === 6 && !(await p.locator('.shot-text').count()), 'an arrow, a callout with its words, three numbered steps and a highlight, each on the picture', await marks(p))
    await mark(p, 'select')
    const box = await p.locator('.shot-canvas').boundingBox()
    await p.mouse.click(box.x + box.width * 0.08, box.y + box.height * 0.6)
    await p.keyboard.press('Backspace')
    const after = await marks(p)
    await p.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
    const undone = await marks(p)
    await p.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+Shift+z')
    const redone = await marks(p)
    await p.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
    ok(after === 5 && undone === 6 && redone === 5 && (await marks(p)) === 6, 'a mark picked and taken away (Delete), undone and done again', { after, undone, redone })
    await shot(p, `${tag}screenshot-marks`)
  })

  // Blur over the green token and Redact over the magenta bar, the same each time; exported.
  const hideAndSave = async (secret) => {
    await p.evaluate((s) => { window.__secret = s }, secret)
    await p.locator('.shot-again').click()
    await p.locator('.shot-kind[data-kind="area"]').click()
    await p.locator('.shot-canvas').waitFor({ timeout: 8000 })
    await mark(p, 'blur'); await drag(p, [395 / 640, 140 / 400], [560 / 640, 200 / 400])
    await mark(p, 'redact'); await drag(p, [410 / 640, 250 / 400], [520 / 640, 290 / 400])
    await mark(p, 'arrow'); await drag(p, [0.1, 0.9], [0.4, 0.7])
    return saved(p)
  }
  await part('Blur and Redact, drawn and let go in an instant', async () => {
    // The whole drag before the page draws again, as a quick one on a busy computer is: each covers
    // all it was drawn over, to where it was let go.
    await p.evaluate(() => { window.__secret = 181 })
    await p.locator('.shot-again').click()
    await p.locator('.shot-kind[data-kind="area"]').click()
    await p.locator('.shot-canvas').waitFor({ timeout: 8000 })
    for (const [id, from, to] of [['blur', [395 / 640, 140 / 400], [560 / 640, 200 / 400]], ['redact', [410 / 640, 250 / 400], [520 / 640, 290 / 400]]]) {
      await mark(p, id)
      await p.evaluate(([a, z]) => {
        const c = document.querySelector('.shot-canvas')
        const b = c.getBoundingClientRect()
        const send = (type, [x, y], buttons) => c.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons, clientX: b.x + b.width * x, clientY: b.y + b.height * y }))
        c.setPointerCapture = () => {} // (No real pointer is down.)
        send('pointerdown', a, 1)
        send('pointermove', [(a[0] + z[0]) / 2, (a[1] + z[1]) / 2], 1)
        send('pointerup', z, 0)
        delete c.setPointerCapture
      }, [from, to])
    }
    const n = await marks(p)
    const { data } = await rawOf(await saved(p))
    let seen = 0
    for (let i = 0; i < data.length; i += 4) if ((data[i] < 40 && data[i + 1] > 215 && data[i + 2] < 40) || (data[i] > 215 && data[i + 1] < 40 && data[i + 2] > 215)) seen++
    ok(n === 2 && seen === 0, 'both marks are there, and none of the secret is left', { marks: n, seen })
  })
  await part('Blur and Redact, as an attacker reads the PNG', async () => {
    const one = await hideAndSave(3)
    const two = await hideAndSave(181)
    const [a, z] = [await rawOf(one), await rawOf(two)]
    // Where they differ, if they do (the marks a pixel off, or something from under them).
    const off = { n: 0, x: [640, -1], y: [400, -1] }
    for (let i = 0; i < Math.min(a.data.length, z.data.length); i += 4) if ([0, 1, 2, 3].some((k) => a.data[i + k] !== z.data[i + k])) { const x = (i / 4) % a.info.width; const y = Math.floor(i / 4 / a.info.width); off.n++; off.x = [Math.min(off.x[0], x), Math.max(off.x[1], x)]; off.y = [Math.min(off.y[0], y), Math.max(off.y[1], y)] }
    ok(a.info.width === 640 && a.info.height === 400 && a.data.equals(z.data), 'two pictures with different secrets under Blur and Redact come out the same, pixel for pixel: nothing under them is left to read, sharpen or undo', { a: a.info, z: z.info, off })
    const left = (d) => { let green = 0; let magenta = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] < 40 && d[i + 1] > 215 && d[i + 2] < 40) green++; if (d[i] > 215 && d[i + 1] < 40 && d[i + 2] > 215) magenta++ } return { green, magenta } }
    const none = [left(a.data), left(z.data)]
    ok(none.every((x) => x.green === 0 && x.magenta === 0), 'none of the secret\'s colours is anywhere in either', none)
    const c = pngChunks(one)
    ok(c.after === 0 && c.chunks.every((x) => ['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'cHRM'].includes(x.type)), 'only the picture\'s own chunks (no text, time, place or profile), and nothing after its end', c.chunks.map((x) => x.type))
    // Away from every mark, exactly what was taken.
    const src = await rawOf(Buffer.from(await p.evaluate(async () => { const r = await window.bridgeApp.shot.take({ kind: 'area' }); return Array.from(r.png) })))
    let same = true
    for (let y = 60; y < 130 && same; y++) for (let x = 20; x < 300 && same; x++) { const i = (y * 640 + x) * 4; same = a.data[i] === src.data[i] && a.data[i + 1] === src.data[i + 1] && a.data[i + 2] === src.data[i + 2] }
    ok(same, 'the rest of the picture is exactly as taken: a PNG at its own pixels, nothing lost')
  })

  await part('the frame, each size exactly', async () => {
    await p.locator('.shot-bd[data-bd="sky"]').click()
    const size = async () => `${await p.locator('.shot-out').getAttribute('data-w')}x${await p.locator('.shot-out').getAttribute('data-h')}`
    const auto = await size()
    const autoPng = pngSize(await saved(p))
    await p.locator('[data-ratio="16:9"]').click()
    const wide = await size()
    const widePng = pngSize(await saved(p))
    await p.locator('[data-ratio="4:5"]').click()
    const tall = await size()
    const tallPng = pngSize(await saved(p))
    ok(auto === '716x476' && autoPng.w === 716 && autoPng.h === 476, 'a backdrop picked: space around, corners and a shadow, the PNG exactly the size it says', { auto, autoPng })
    ok(wide === '848x477' && widePng.w === 848 && widePng.h === 477, '16:9: exactly 848 × 477 for this picture', { wide, widePng })
    ok(tall === '716x895' && tallPng.w === 716 && tallPng.h === 895, '4:5: exactly 716 × 895', { tall, tallPng })
    await shot(p, `${tag}screenshot-framed`)
    // Dark: the app opened in dark mode, as someone with it on would (the look is picked as it opens).
    const dk = await page(b, kit.url, { mode: 'dark', theme: 'sky', before: (c) => c.addInitScript(STAND_IN) })
    await dk.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await openStudio(dk.p)
    await dk.p.locator('.shot-kind[data-kind="area"]').click()
    await dk.p.locator('.shot-canvas').waitFor({ timeout: 8000 })
    await dk.p.locator('.shot-bd[data-bd="sky"]').click()
    await dk.p.locator('[data-ratio="16:9"]').click()
    const tone = await dk.p.evaluate(() => [document.querySelector('.modal.shot'), document.querySelector('.shot-stage')].map((el) => { const [r, g, bl] = getComputedStyle(el).backgroundColor.match(/\d+/g).map(Number); return Math.round(0.2126 * r + 0.7152 * g + 0.0722 * bl) }))
    ok(tone.every((x) => x < 60), 'in dark mode the studio is dark too: its card and the stage the picture sits on', tone)
    await shot(dk.p, `${tag}screenshot-framed-dark`)
    await dk.ctx.close()
  })

  await part('a scrolling page', async () => {
    await p.locator('.shot-again').click()
    await p.locator('.shot-kind[data-kind="scrolling"]').click()
    await p.locator('.shot-row', { hasText: 'Release notes' }).click()
    await p.locator('.shot-canvas').waitFor({ timeout: 30000 })
    const log = await p.evaluate(() => window.__shot.filter((x) => x.startsWith('scroll')))
    const h = await p.locator('.shot-out').getAttribute('data-h')
    ok(h === String(60 + 1400) && log[0] === 'scroll begin' && log.at(-1) === 'scroll end' && log.filter((x) => x.startsWith('scroll move')).length >= 4, 'scrolled to its end by Bridge AI\'s wheel and joined: the header once, the whole page, and it stopped by itself where the page did', { h, log })
    const got = await rawOf(await saved(p))
    const want = await rawOf(Buffer.from(await p.evaluate(() => new Promise((ok) => window.__fullPage.toBlob((b) => b.arrayBuffer().then((a) => ok(Array.from(new Uint8Array(a)))), 'image/png')))))
    ok(got.info.height === want.info.height && got.data.equals(want.data), 'the joined picture is the page itself, pixel for pixel', { got: got.info, want: want.info })
    ok((await p.evaluate(() => window.__px)) === 1460, 'the bar was told how far it had got', await p.evaluate(() => window.__px))
  })

  await part('Screen Recording not allowed', async () => {
    await p.evaluate(() => { window.__shotCan = { can: true, screen: 'off', control: false }; window.__takeSays = { error: 'screen', why: 'macOS hasn\'t allowed Bridge AI to record the screen.', fix: 'Allow it in System Settings › Privacy & Security › Screen & System Audio Recording, then capture again.' } })
    await p.locator('.shot-again').click()
    await p.locator('.modal.shot .win-btn[aria-label="Close"]').click()
    await openStudio(p)
    const said = studio(p).locator('.tl-error')
    await said.waitFor({ timeout: 8000 })
    ok(/hasn't allowed Bridge AI to record the screen/.test(await said.innerText()) && /as you scroll it/.test(await p.locator('.shot-kind[data-kind="scrolling"]').innerText()), 'said before anything\'s tried, with where to allow it; without Accessibility, a scrolling page is one you scroll', await said.innerText())
    await said.locator('button', { hasText: 'Open System Settings' }).click()
    await p.locator('.shot-kind[data-kind="area"]').click()
    await studio(p).locator('.tl-error', { hasText: 'System Settings' }).waitFor({ timeout: 5000 })
    ok((await p.evaluate(() => window.__shot)).includes('allow screen') && (await state(p)) === 'start', 'Open System Settings goes there; a capture that isn\'t allowed says so, and nothing opens', await p.evaluate(() => window.__shot.slice(-3)))
    await shot(p, `${tag}screenshot-not-allowed`)
  })

  await part('Windows', async () => {
    await p.evaluate(() => { window.__shotCan = { can: false, code: 'platform', why: 'Capturing the screen is on a Mac for now, not Windows.', fix: 'Open a picture to mark it up and frame it, or use the system\'s own screenshot and open that.' } })
    await p.locator('.modal.shot .win-btn[aria-label="Close"]').click()
    await openStudio(p)
    const cant = p.locator('.shot-cant')
    await cant.waitFor({ timeout: 8000 })
    ok(!(await p.locator('.shot-kind').count()) && /Mac for now/.test(await cant.innerText()) && /Open a picture/.test(await cant.innerText()) && (await p.locator('.shot-open button').count()) === 1, 'no capture offered, said why, and what to do instead: open a picture', await cant.innerText())
    await p.locator('.modal.shot .win-btn[aria-label="Close"]').click()
  })
  ok(!errors.length, 'no page errors on the computer', errors)
  await ctx.close()

  await part('a browser that isn\'t the app', async () => {
    const r = await page(b, kit.url, { mode: 'light' })
    await r.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await openStudio(r.p)
    const cant = r.p.locator('.shot-cant[data-why="browser"]')
    await cant.waitFor({ timeout: 8000 })
    ok(/works in the Bridge AI app on this computer/.test(await cant.innerText()) && !(await r.p.locator('.shot-kind').count()), 'capturing is said to be the app\'s, and a picture can still be opened', await cant.innerText())
    await r.ctx.close()
  })

  // ---------- On a phone ----------
  await part('on a phone', async () => {
    for (const mode of ['light', 'dark']) {
      const ph = await page(b, kit.url, { phone: true, mode })
      await tapPlace(ph.p, 'tools', { timeout: 20000 })
      await ph.p.locator('.tl-tile[data-tool="screenshot"]').tap({ timeout: 15000 })
      await studio(ph.p).waitFor({ timeout: 8000 })
      const cant = ph.p.locator('.shot-cant[data-why="phone"]')
      await cant.waitFor({ timeout: 8000 })
      const said = await cant.innerText()
      if (mode === 'light') ok(/use Bridge AI on the computer/.test(said) && !(await ph.p.locator('.shot-kind').count()), 'the phone captures nothing of the computer\'s screen: it says to capture on the computer', said)
      if (mode === 'light') ok(!Object.keys(await phoneFaults(ph.p, '.modal.shot')).length, 'its start: nothing wider than the screen, every control a target big enough', await phoneFaults(ph.p, '.modal.shot'))
      await shot(ph.p, `${tag}screenshot-phone-start-${mode}`)
      const chooser = ph.p.waitForEvent('filechooser', { timeout: 5000 })
      await ph.p.locator('.shot-open button').tap()
      const pic = await sharp({ create: { width: 900, height: 1200, channels: 3, background: '#f4f1ea' } }).composite([{ input: Buffer.from('<svg width="900" height="1200"><rect x="80" y="200" width="740" height="120" fill="#2a63c7"/><rect x="80" y="400" width="500" height="60" fill="#333"/></svg>'), top: 0, left: 0 }]).png().toBuffer()
      await (await chooser).setFiles({ name: 'Receipt.png', mimeType: 'image/png', buffer: pic })
      await ph.p.locator('.shot-canvas').waitFor({ timeout: 8000 })
      await ph.p.locator('.shot-tools [data-mark="redact"]').tap()
      await drag(ph.p, [0.1, 0.33], [0.8, 0.4])
      await ph.p.locator('.shot-tools [data-mark="arrow"]').tap()
      await drag(ph.p, [0.2, 0.8], [0.5, 0.6])
      await ph.p.locator('.shot-bd[data-bd="lake"]').tap()
      await ph.p.locator('[data-ratio="4:5"]').tap()
      if (mode === 'light') {
        const faults = await phoneFaults(ph.p, '.modal.shot')
        ok((await marks(ph.p)) === 2 && !Object.keys(faults).length, 'a picture from the phone, marked up and framed with touch: nothing wider than the screen, every control a target big enough', { n: await marks(ph.p), faults })
        const png = await saved(ph.p)
        const sz = pngSize(png)
        ok(sz.w * 5 === sz.h * 4 && sz.w >= 900, 'saved from the phone as a 4:5 PNG at the picture\'s own pixels', sz)
      }
      await shot(ph.p, `${tag}screenshot-phone-edit-${mode}`)
      ok(!ph.errors.length, `no page errors on the phone (${mode})`, ph.errors)
      await ph.ctx.close()
    }
  })
} catch (e) { ok(false, `crashed: ${e.stack}`) } finally {
  await b.close().catch(() => {})
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
