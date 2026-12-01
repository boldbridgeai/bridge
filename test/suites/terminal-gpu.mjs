// An agent's terminal drawn by the GPU (src/termGpu.js), in the browser named by BRIDGE_TEST_BROWSER,
// with a stand-in agent (stand-ins/long-output.cjs) that printed numbered lines and waits. In
// WebKit the screen is a Retina one (device pixel ratio 2); in Chromium it's 1, as Playwright's
// Chromium at 2 sizes a GPU canvas in CSS pixels and so draws every GPU terminal blown up. What's
// drawn is read from a picture of the terminal: the lines of text in it, each line's letters from
// the top of an "l" to the foot of a "g" against the space from one line to the next (about 0.8
// drawn right; under 0.5 with the glyphs half their size in cells sized for twice them, letters
// spread apart and rows far taller than the text; with glyphs twice their size, lines run into
// each other), and each line as wide and as far apart as at first.
// Drawn right at first. Its GPU context lost and given back while the screen's pixel ratio was
// briefly another (1 on a Retina screen, 2 on another), as on waking from sleep or a screen plugged
// in or out (xterm.js redraws its glyphs for the ratio of that moment and doesn't size its cells
// again when the ratio's back): drawn right again, by the GPU, soon after. More GPU contexts than
// the browser allows, so it takes the terminal's: a new one, drawn right. Hidden for a while (its
// agent's Chat in front), it gives its context back, and shown again it's drawn by the GPU, right.
// Its context lost while hidden with no WebGL to come back to: shown, it's drawn as page elements
// measured on screen, the space between letters the font's own, not a whole cell's as measured
// while hidden.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, browser, page, shot, withoutCutOff, TEST } from '../lib/harness.mjs'

const { ok, skip, done } = checks('terminal-gpu')
const kit = await startKit('terminal-gpu')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'long-output.cjs'), 'utf8'))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const enc = encodeURIComponent
const TERM = '.term-wrap:not([hidden])'
const GL = '.xterm-screen > canvas:not(.xterm-link-layer)'
const HIDDEN_MS = 10000 // termGpu.js: hidden this long, a terminal gives its context back
const RIGHT = 0.6 // a line's letters against the space from line to line: about 0.8 drawn right
const SCALE = which === 'webkit' ? 2 : 1
const BLIP = SCALE === 2 ? 1 : 2 // the pixel ratio for a moment

// Whether the terminal on screen is drawn by the GPU now.
const onGpu = (p) => p.evaluate(({ sel, gl }) => !!document.querySelector(`${sel} ${gl}`), { sel: TERM, gl: GL })
// The lines of text in a picture of the terminal on screen (its left half and top three quarters,
// clear of the scroll bar and anything along its foot): how many, each one's height and width
// (median), the space from one to the next (median), and the height against that space. Its width
// tells a terminal drawn for this screen's pixel ratio from one drawn for 1 and blown up (each
// cell a whole number of the pixels it's drawn in).
const look = async (p) => {
  const box = await p.evaluate((sel) => {
    const r = document.querySelector(`${sel} .xterm-screen`)?.getBoundingClientRect()
    return r && r.width > 100 && r.height > 100 ? { x: r.x, y: r.y, width: Math.min(r.width / 2, 420), height: r.height * 0.75 } : null
  }, TERM)
  if (!box) return null
  const png = await p.screenshot({ clip: box })
  return p.evaluate(async (b64) => {
    const img = new Image()
    img.src = `data:image/png;base64,${b64}`
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const x = c.getContext('2d')
    x.drawImage(img, 0, 0)
    const d = x.getImageData(0, 0, c.width, c.height).data
    const lum = (i) => Math.round(0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2])
    const hist = new Array(256).fill(0)
    for (let i = 0; i < d.length; i += 4) hist[lum(i)]++
    const bg = hist.indexOf(Math.max(...hist)) // the terminal's own colour, what most of it is
    const runs = [] // [top, bottom, left, right]
    let run = null
    for (let y = 0; y <= c.height; y++) {
      let n = 0
      let l = -1
      let r = -1
      if (y < c.height) {
        for (let xx = 0; xx < c.width; xx++) {
          if (Math.abs(lum((y * c.width + xx) * 4) - bg) <= 60) continue
          n++
          if (l < 0) l = xx
          r = xx
        }
      }
      if (n > 1 && !run) run = [y, y, l, r]
      else if (n > 1) { run[2] = Math.min(run[2], l); run[3] = Math.max(run[3], r) }
      else if (run) { run[1] = y; runs.push(run); run = null }
    }
    if (runs.length < 4) return { lines: runs.length }
    const med = (a) => [...a].sort((m, n) => m - n)[Math.floor(a.length / 2)]
    const height = med(runs.map(([a, z]) => z - a))
    const width = med(runs.map(([, , l, r]) => r - l))
    const pitch = med(runs.slice(1).map(([a], i) => a - runs[i][0]))
    return { lines: runs.length, height, width, pitch, ratio: Math.round((height / pitch) * 100) / 100, scale: devicePixelRatio }
  }, png.toString('base64'))
}
const right = (l, base) => !!l && l.lines >= 5 && l.ratio >= RIGHT && l.ratio <= 1.05 && (!base || (Math.abs(l.pitch - base.pitch) <= 2 && Math.abs(l.width - base.width) <= 4))
const tab = (p, name) => p.locator('.console [role="tab"]', { hasText: name }).first().click()

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const dir = path.join(kit.home, 'code', 'app')
  fs.mkdirSync(dir, { recursive: true })
  const run = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'GPU run', newSpace: 'Work', prompt: 'plain 80' })
  ok(!!(await until(async () => /line 80 of/.test((await kit.api(`/agents/${enc(run.paneId)}/screen?lines=200`)).ansi), 30000, 500)), 'the stand-in agent printed its lines')

  // Each case on a page of its own, its terminal fresh on the GPU (none starts where another left it).
  const errors = []
  const fresh = async () => {
    const pg = await page(b, kit.url, { width: 1280, height: 1100, scale: SCALE, store: { 'cc-term-dom': false } })
    await pg.p.evaluate(() => { window.__lost = 0; document.addEventListener('webglcontextlost', () => { window.__lost++ }, true) })
    await pg.p.locator('.tab-main', { hasText: 'GPU run' }).first().click({ timeout: 20000 })
    await tab(pg.p, 'Terminal')
    pg.base = await until(async () => { const l = await look(pg.p); return right(l) && l }, 20000, 400)
    pg.gpu = await onGpu(pg.p)
    return pg
  }
  const close = async (pg) => { errors.push(...withoutCutOff(pg.errors)); await pg.ctx.close() }

  let pg = await fresh()
  let { p, base } = pg
  if (!pg.gpu) skip('the terminal drawn by the GPU', `this ${which} has no WebGL`)
  else {
    ok(!!base, `drawn by the GPU at a pixel ratio of ${SCALE}: each line's letters fill their row`, base || await look(p))
    await shot(p, `${tag}terminal-gpu`)

    // ---------- A context given back while the pixel ratio was briefly another ----------
    await p.evaluate(({ sel, gl }) => {
      window.__ctx = document.querySelector(`${sel} ${gl}`).getContext('webgl2').getExtension('WEBGL_lose_context')
      window.__ctx.loseContext()
    }, { sel: TERM, gl: GL })
    await p.waitForTimeout(300)
    await p.evaluate((ratio) => {
      window.__ratio = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio') || Object.getOwnPropertyDescriptor(Window.prototype, 'devicePixelRatio')
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => ratio })
      window.__ctx.restoreContext()
    }, BLIP)
    await p.waitForTimeout(600)
    await p.evaluate(() => Object.defineProperty(window, 'devicePixelRatio', window.__ratio))
    const again = await until(async () => { const l = await look(p); return right(l, base) && (await onGpu(p)) && l }, 10000, 400)
    ok(!!again, `its GPU context lost and given back while the screen's pixel ratio was briefly ${BLIP} (waking from sleep, a screen plugged in or out): drawn right again by the GPU, lines as tall, wide and far apart as before`, { base, now: await look(p), gpu: await onGpu(p) })
    await shot(p, `${tag}terminal-gpu-ratio`)
    await close(pg)

    // ---------- More GPU contexts than the browser allows ----------
    pg = await fresh();
    ({ p, base } = pg)
    const lostBefore = await p.evaluate(() => window.__lost)
    await p.evaluate(() => { window.__spare = Array.from({ length: 20 }, () => document.createElement('canvas').getContext('webgl2')) })
    const regained = await until(async () => {
      if ((await p.evaluate(() => window.__lost)) <= lostBefore || !(await onGpu(p))) return null
      const l = await look(p)
      return right(l, base) && l
    }, 15000, 300)
    ok(!!regained, 'more GPU contexts than the browser allows, so it takes the terminal\'s: the terminal gets a new one, drawn right', { lost: await p.evaluate(() => window.__lost) - lostBefore, gpu: await onGpu(p), look: regained || await look(p) })
    await close(pg)

    // ---------- Hidden, it gives its context back ----------
    pg = await fresh();
    ({ p, base } = pg)
    await tab(p, 'Chat')
    await p.waitForTimeout(HIDDEN_MS + 1500)
    const kept = await p.evaluate((gl) => !!document.querySelector(`.term-wrap[hidden] ${gl}`), GL)
    ok(!kept, 'hidden for a while (its agent\'s Chat in front), the terminal gives its GPU context back')
    await tab(p, 'Terminal')
    const shown = await until(async () => { const l = await look(p); return right(l, base) && (await onGpu(p)) && l }, 6000, 300)
    ok(!!shown, 'shown again, it\'s drawn by the GPU again, right', { gpu: await onGpu(p), look: await look(p) })
    await close(pg)

    // ---------- Lost while hidden, with no WebGL to come back to ----------
    pg = await fresh();
    ({ p, base } = pg)
    await tab(p, 'Chat')
    await p.waitForTimeout(300)
    await p.evaluate((gl) => {
      document.querySelector(`.term-wrap[hidden] ${gl}`)?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
      const get = HTMLCanvasElement.prototype.getContext
      window.__getContext = get
      HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : get.call(this, kind, ...rest) }
    }, GL)
    await p.waitForTimeout(4500) // xterm.js waits 3 s for a context to come back
    await tab(p, 'Terminal')
    await p.waitForTimeout(800)
    const spacing = await p.evaluate((sel) => {
      const rows = document.querySelector(`${sel} .xterm-rows`)
      return rows ? parseFloat(getComputedStyle(rows).letterSpacing) || 0 : null
    }, TERM)
    const dom = await look(p)
    ok(spacing != null && Math.abs(spacing) < 1 && !(await onGpu(p)), 'its context lost while hidden, with no WebGL to come back to: shown, it\'s drawn as page elements measured on screen, the space between letters the font\'s own, not a whole cell', { spacing, gpu: await onGpu(p) })
    ok(right(dom), 'and its lines fill their rows', dom)
    await shot(p, `${tag}terminal-gpu-elements`)
  }
  await close(pg)

  // ---------- Its text size: never smaller than Appearance's ----------
  // Fitted to the pane's columns, a narrow panel's text went down to 10 px whatever Appearance (or
  // ⌘+) said. In a narrow window it stays at Appearance's size and the pane scrolls sideways.
  for (const [text, name, least] of [['m', 'Default', 13], ['xl', 'Larger', 15]]) {
    const n = await page(b, kit.url, { width: 1000, height: 900, scale: SCALE, store: { 'cc-term-dom': false, 'cc-appearance': { mode: 'light', theme: 'sky', text } } })
    await n.p.locator('.tab-main', { hasText: 'GPU run' }).first().click({ timeout: 20000 })
    await tab(n.p, 'Terminal')
    const read = () => n.p.evaluate((sel) => {
      const host = document.querySelector(`${sel} .terminal-host`)
      return host?.clientWidth ? { size: Number(host.dataset.fontSize), wide: host.classList.contains('wide'), scrolls: host.scrollWidth > host.clientWidth + 1 } : null
    }, TERM)
    const s = await until(async () => { const r = await read(); return r?.wide ? r : null }, 15000, 300) || await read()
    ok(!!s && s.size >= least && s.wide && s.scrolls, `a narrow window at Appearance's ${name} text: the terminal's text stays ${least} px or more, and the pane scrolls sideways`, s)
    await close(n)
  }
  ok(errors.length === 0, 'no page errors', errors)
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
