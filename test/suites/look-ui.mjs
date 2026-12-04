// Look and feel your way, in the app (Settings › You › Appearance), in the browser named by
// BRIDGE_TEST_BROWSER. An accent of any color, light and dark, in three themes: links, a picked tab,
// a primary button, a badge and your message all 4.5:1 or more (a filled one's fill 3:1 on its pane).
// A wallpaper, each of Bridge AI's in light and dark and three themes, and a picture of yours with
// white and black in it: the frame's quiet text and rows 4.5:1 over the frame as it's drawn, at its
// lightest and darkest (a picture of the window with everything on the frame hidden); your picture
// kept only as a small blurred copy; a file that isn't a picture, or one that can't be opened, says
// so and changes nothing. The Mac's desktop picture only where the app offers it, looked at again as
// the window opens and made again only if it changed, and why when it can't be had; None turns the
// wallpaper off. With a wallpaper on and the window idle, nothing animates, nothing is blurred live
// (no backdrop-filter on the frame) and, in Chromium, nothing is painted or styled again. Theme File:
// Export gives the look as a file, Reset and Import bring it back whole, and a file that isn't right
// says each thing wrong and changes nothing. The terminal's font and size reach an agent's Terminal
// tab (never smaller than that size), a terminal of your own, herdr's view (whose − and + change that
// size) and Appearance's own preview, and a change reaches a terminal already open. look-file checks
// the colors and files for every case, without a browser.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, shot, advanced, changeAnswer, withoutCutOff, TEST, OUT } from '../lib/harness.mjs'
import { png, readPng } from '../lib/bgdecks.mjs'

const { ok, done } = checks('look-ui')
const kit = await startKit('look-ui')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'long-output.cjs'), 'utf8'))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const chromium = which === 'chromium'
const enc = encodeURIComponent
const errors = []
const keep = (pg) => errors.push(...withoutCutOff(pg.errors))
await kit.api('/setup', { name: 'Tester' })

// ---------- helpers ----------
const lookOf = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('cc-appearance') || '{}'))
// The look changed as another window of the app would change it: saved, and this one told.
const setLook = (p, patch) => p.evaluate((x) => {
  localStorage.setItem('cc-appearance', JSON.stringify({ ...JSON.parse(localStorage.getItem('cc-appearance') || '{}'), ...x }))
  window.dispatchEvent(new StorageEvent('storage', { key: 'cc-appearance' }))
}, patch)
const openLook = async (p) => {
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'appearance' } })))
  await p.locator('.appearance').waitFor({ timeout: 10000 })
}
const closeSettings = async (p) => {
  await p.keyboard.press('Escape')
  await p.locator('.modal.settings').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
}
const wallTile = (p, name) => p.locator('[data-setting="wallpaper"] .ap-wall', { hasText: name }).first()
const pickWall = async (p, name) => {
  await openLook(p)
  await wallTile(p, name).click()
  await until(() => p.evaluate((k) => document.documentElement.getAttribute('data-wall') === k, name.toLowerCase()), 5000, 100)
  await closeSettings(p)
}
const wallAlert = (p) => p.locator('[data-setting="wallpaper"] [role="alert"]').first().innerText({ timeout: 3000 }).catch(() => '')

// Colors as the page has them, and contrast as WCAG measures it (as app-ui reads them).
const PAGE_COLORS = () => {
  window.__c = {
    parse: (c) => {
      const n = String(c).match(/-?[\d.]+(e-?\d+)?/g)?.map(Number) || []
      if (/^color\(/.test(c)) return [n[0] * 255, n[1] * 255, n[2] * 255, n.length > 3 ? n[3] : 1]
      return [n[0], n[1], n[2], n.length > 3 ? n[3] : 1]
    },
    over: (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1),
    lum: (c) => { const [r, g, bl] = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * bl },
    ratio: (a, c) => { const x = window.__c.lum(a), y = window.__c.lum(c); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) },
  }
}

// ---------- An accent of any color, light and dark ----------
{
  const PROBES = [
    ...['--pane', '--pane-2', '--pane-3'].map((v) => [`a link on ${v.slice(2)}`, `<div style="background:var(${v})"><span style="color:var(--accent)">Open</span></div>`, 'span']),
    ['a picked tab (a link on its soft fill)', '<div style="background:var(--pane-2)"><div class="st-nav-item on">General</div></div>', '.st-nav-item'],
    ['a primary button', '<div style="background:var(--pane)"><button class="btn primary">Save</button></div>', 'button', 3],
    ['a badge', '<div style="background:var(--pane)"><span class="mc-needs">4</span></div>', 'span', 3],
    ['your message', '<div style="background:var(--pane)"><div class="msg user"><div class="msg-text">Ship it</div></div></div>', '.msg-text'],
  ]
  let seed = 11
  const rand = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 2 ** 32 }
  const accents = ['#ffffff', '#000000', '#ffff00', '#00ffff', '#ff00ff', '#808080', '#f0f0f0', '#1a1a1a', '#2f6fe0', '#c2410c', '#1f9d55', '#7c5fe6', '#d64550', '#0e7490', ...Array.from({ length: 6 }, () => `#${Array.from({ length: 3 }, () => Math.floor(rand() * 256).toString(16).padStart(2, '0')).join('')}`)]
  const failed = []
  let seen = 0
  for (const mode of ['light', 'dark']) {
    const pg = await page(b, kit.url, { mode })
    const { p } = pg
    await p.waitForSelector('.work', { timeout: 15000 })
    await p.evaluate(PAGE_COLORS)
    for (const theme of ['bridge', 'sand', 'midnight']) {
      for (const accent of accents) {
        await setLook(p, { mode, theme, accent })
        const got = await p.evaluate((probes) => {
          const { parse, over, ratio } = window.__c
          const behind = (e, self = true) => {
            const layers = []
            for (let x = self ? e : e.parentElement; x; x = x.parentElement) { const c = parse(getComputedStyle(x).backgroundColor); if (c[3] > 0) { layers.push(c); if (c[3] >= 1) break } }
            let col = [255, 255, 255, 1]
            for (const l of layers.reverse()) col = over(l, col)
            return col
          }
          const host = document.querySelector('.work')
          return probes.map(([what, html, sel, ui]) => {
            const box = document.createElement('div')
            box.innerHTML = html
            host.append(box)
            const e = box.querySelector(sel)
            const bg = behind(e)
            const text = ratio(over(parse(getComputedStyle(e).color), bg), bg)
            const fill = ui ? ratio(bg, behind(e, false)) : null
            box.remove()
            return { what, text: Math.round(text * 100) / 100, fill: fill && Math.round(fill * 100) / 100, ui }
          })
        }, PROBES)
        seen++
        for (const x of got) if (x.text < 4.5 || (x.ui && x.fill < x.ui)) failed.push(`${accent} ${theme} ${mode}: ${x.what} ${x.text}:1${x.ui ? `, its fill ${x.fill}:1` : ''}`)
      }
    }
    // As it shows in Settings: your accent picked there, any color.
    await setLook(p, { theme: 'bridge', accent: null })
    await openLook(p)
    await p.locator('[data-setting="accent"] button.ap-acc').nth(2).click()
    const picked = (await lookOf(p)).accent
    await p.locator('[data-setting="accent"] input[type="color"]').fill('#ffee00')
    await sleep(200)
    const any = (await lookOf(p)).accent
    const field = await p.locator('[data-setting="accent"] .ap-color-text input').inputValue().catch(() => null)
    await p.locator('[data-setting="accent"] .ap-acc-theme').click()
    const back = (await lookOf(p)).accent
    ok(picked === '#1f9d55' && any === '#ffee00' && field === '#ffee00' && back === null, `${mode}: in Settings, an accent picked from the few, any color from the color picker (its hex shown to type), and the theme's own again`, { picked, any, field, back })
    if (mode === 'light') await shot(p, `${tag}look-accent-settings`)
    await closeSettings(p)
    keep(pg)
    await pg.ctx.close()
  }
  ok(seen >= 100 && !failed.length, `an accent of any color (${accents.length}: white, black, yellow, grey, the few and random ones) in three themes, light and dark: links, a picked tab, a primary button, a badge and your message 4.5:1 or more, and a filled one's fill 3:1 on its pane`, failed.slice(0, 8))
}

// ---------- The frame over a wallpaper, as it's drawn ----------
// A picture of the window with everything on the frame hidden: the frame as drawn, its lightest and
// darkest per channel (so no part of it is lighter or darker). The frame's quiet text and its rows,
// each as the page colors it, on those and on the selected row's fill over them: 4.5:1 or more.
const frameReads = async (p) => {
  await p.addStyleTag({ content: '.app > * { visibility: hidden !important; }' }).then((h) => h.evaluate((e) => e.setAttribute('data-look-test', '')))
  await sleep(150)
  const pic = readPng(await p.screenshot())
  await p.evaluate(() => document.querySelector('style[data-look-test]')?.remove())
  const lo = [255, 255, 255], hi = [0, 0, 0]
  for (let y = 0; y < pic.h; y += 3) for (let x = 0; x < pic.w; x += 3) { const c = pic.at(x, y); for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], c[i]); hi[i] = Math.max(hi[i], c[i]) } }
  const r = await p.evaluate(({ lo, hi }) => {
    const { parse, over, ratio } = window.__c
    const rail = document.querySelector('.rail')
    const probe = (html, sel) => { const box = document.createElement('div'); box.innerHTML = html; rail.append(box); const c = parse(getComputedStyle(box.querySelector(sel)).color); box.remove(); return c }
    const quiet = probe('<span class="rail-label">Spaces</span>', 'span')
    const row = probe('<button class="rail-nav-btn">Studio</button>', 'button')
    const fill = parse(getComputedStyle(document.documentElement).getPropertyValue('--chrome-fill-3').trim() || 'rgb(0 0 0 / 0)')
    const out = []
    for (const bg of [[...lo, 1], [...hi, 1]]) {
      for (const under of [bg, over(fill, bg)]) {
        out.push(ratio(over(quiet, under), under), ratio(over(row, under), under))
      }
    }
    const image = getComputedStyle(document.querySelector('.app')).backgroundImage
    return { least: Math.round(Math.min(...out) * 100) / 100, wall: document.documentElement.getAttribute('data-wall'), picture: /url\("?(blob|data):/.test(image) }
  }, { lo, hi })
  return { ...r, lo, hi }
}
{
  const failed = []
  const names = ['Sunset', 'Lake', 'Meadow']
  let n = 0
  for (const mode of ['light', 'dark']) {
    const pg = await page(b, kit.url, { mode, theme: 'bridge' })
    const { p } = pg
    await p.waitForSelector('.rail-nav-btn', { timeout: 15000 })
    await p.evaluate(PAGE_COLORS)
    const tiles = await (async () => { await openLook(p); const t = await p.locator('[data-setting="wallpaper"] .ap-wall-name').allInnerTexts(); await closeSettings(p); return t })()
    ok(!tiles.includes('Desktop'), `${mode}: in a browser, there's no Mac desktop picture to pick`, tiles)
    for (const name of names) {
      await setLook(p, { theme: 'bridge' })
      await pickWall(p, name)
      for (const theme of ['bridge', mode === 'light' ? 'sky' : 'midnight', 'ember']) {
        await setLook(p, { theme })
        await sleep(250)
        const r = await frameReads(p)
        n++
        if (!(r.least >= 4.5) || r.wall !== name.toLowerCase() || !r.picture) failed.push(`${name} ${theme} ${mode}: ${JSON.stringify(r)}`)
        if (theme === 'bridge') await shot(p, `${tag}look-${mode}-${name.toLowerCase()}`)
      }
    }
    keep(pg)
    await pg.ctx.close()
  }
  ok(n === 18 && !failed.length, 'each of Bridge AI\'s wallpapers, light and dark, under three themes: the frame\'s quiet text and rows 4.5:1 or more over the frame as it\'s drawn, at its lightest and darkest, and on its selected row', failed)
}

// ---------- A picture of yours ----------
const pictureFile = path.join(OUT, 'look-picture.png')
fs.mkdirSync(OUT, { recursive: true })
// White on the left, black on the right, a band of strong colors across: as hard as a picture gets.
fs.writeFileSync(pictureFile, png(1600, 1000, (x, y) => (y > 450 && y < 550 ? ['ff0000', '00ff00', '0000ff', 'ffff00'][Math.floor(x / 400)] : x < 800 ? 'ffffff' : '000000')))
{
  for (const mode of ['light', 'dark']) {
    const pg = await page(b, kit.url, { mode, theme: 'bridge' })
    const { p } = pg
    await p.waitForSelector('.rail-nav-btn', { timeout: 15000 })
    await p.evaluate(PAGE_COLORS)
    await openLook(p)
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), wallTile(p, 'Picture').click()])
    await fc.setFiles(pictureFile)
    const on = await until(() => p.evaluate(() => document.documentElement.getAttribute('data-wall') === 'picture'), 10000, 200)
    const kept = await p.evaluate(() => { const r = JSON.parse(localStorage.getItem('cc-wallpaper-picture') || 'null'); return r && { jpeg: r.url.startsWith('data:image/jpeg'), w: r.w, h: r.h, bytes: localStorage.getItem('cc-wallpaper-picture').length, light: r.light, dark: r.dark } })
    const count = await p.locator('[data-setting="wallpaper"] .ap-wall', { hasText: 'Your picture' }).count()
    await closeSettings(p)
    const r = await frameReads(p)
    ok(!!on && kept?.jpeg && kept.w <= 480 && kept.h <= 480 && kept.bytes < 150000 && count === 1, `${mode}: a picture of yours, picked from the computer: the wallpaper, kept as a small blurred copy only (${kept?.w}×${kept?.h}, ${Math.round((kept?.bytes || 0) / 1024)} KB) and offered again as Your picture`, { on, kept, count })
    ok(r.least >= 4.5, `${mode}: with white and black and strong colors in it, the frame's quiet text and rows 4.5:1 or more over the frame as it's drawn, at its lightest and darkest`, r)
    await shot(p, `${tag}look-${mode}-picture`)
    // Not a picture, and a picture that can't be opened: each says so, and the wallpaper stays.
    await openLook(p)
    for (const [file, want] of [[{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') }, /isn't a picture/], [{ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not a picture at all') }, /can't be opened here/]]) {
      const [c] = await Promise.all([p.waitForEvent('filechooser'), wallTile(p, 'Another').click()])
      await c.setFiles(file)
      const said = await until(async () => { const t = await wallAlert(p); return want.test(t) && t }, 8000, 200)
      ok(!!said && (await p.evaluate(() => document.documentElement.getAttribute('data-wall'))) === 'picture', `${mode}: ${file.name}: says ${want.source.replace(/\\/g, '')}, and the wallpaper stays as it was`, said || await wallAlert(p))
    }
    // None turns it off.
    await wallTile(p, 'None').click()
    await closeSettings(p)
    const off = await p.evaluate(() => ({ wall: document.documentElement.hasAttribute('data-wall'), image: getComputedStyle(document.querySelector('.app')).backgroundImage }))
    ok(!off.wall && off.image === 'none' && (await lookOf(p)).wallpaper === 'none', `${mode}: None turns the wallpaper off`, off)
    keep(pg)
    await pg.ctx.close()
  }
}

// ---------- The Mac's desktop picture, where the app offers it ----------
{
  const DESK = () => {
    window.__desk = { calls: [], error: null }
    const draw = () => {
      const c = document.createElement('canvas')
      c.width = 320
      c.height = 200
      const x = c.getContext('2d')
      const g = x.createLinearGradient(0, 0, 320, 200)
      g.addColorStop(0, '#1d2d6b')
      g.addColorStop(1, '#f2b38c')
      x.fillStyle = g
      x.fillRect(0, 0, 320, 200)
      return c.toDataURL('image/jpeg', 0.9).split(',')[1]
    }
    const own = {
      platform: 'darwin', desktop: true,
      desktopPicture: async (o) => {
        window.__desk.calls.push(o?.known ?? null)
        if (window.__desk.error) return { error: window.__desk.error }
        return o?.known === 'k1' ? { same: true, key: 'k1' } : { key: 'k1', data: draw() }
      },
      monoFonts: async () => ['Menlo', 'Nope Mono Nowhere'],
      answerBusy: () => {},
    }
    // Anything else the desktop app gives the page answers, with nothing.
    const none = new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : none), apply: () => Promise.resolve(null) })
    window.bridgeApp = new Proxy(own, { get: (t, k) => (k in t ? t[k] : none) })
  }
  const pg = await page(b, kit.url, { mode: 'light', theme: 'bridge', before: (ctx) => ctx.addInitScript(DESK) })
  const { p } = pg
  await p.waitForSelector('.rail-nav-btn', { timeout: 15000 })
  await p.evaluate(PAGE_COLORS)
  await openLook(p)
  const offered = await wallTile(p, 'Desktop').count()
  await wallTile(p, 'Desktop').click()
  const on = await until(() => p.evaluate(() => document.documentElement.getAttribute('data-wall') === 'desktop'), 8000, 200)
  const rec = await p.evaluate(() => JSON.parse(localStorage.getItem('cc-wallpaper') || 'null'))
  await closeSettings(p)
  const r = await frameReads(p)
  ok(offered === 1 && !!on && rec?.kind === 'desktop' && rec.src === 'k1', 'in the app on a Mac, Desktop: the Mac\'s desktop picture, as the wallpaper', { offered, on, rec: rec && { kind: rec.kind, src: rec.src } })
  ok(r.least >= 4.5, 'and the frame\'s text reads over it', r)
  await shot(p, `${tag}look-light-desktop`)
  // Opened again (another window, with what this one kept): looked at once more, and not made again
  // when it's the same.
  const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('cc-wallpaper')))
  const two = await page(b, kit.url, { mode: 'light', theme: 'bridge', store: { 'cc-appearance': { mode: 'light', theme: 'bridge', text: 'm', wallpaper: 'desktop' }, 'cc-wallpaper': kept }, before: (ctx) => ctx.addInitScript(DESK) })
  await two.p.waitForSelector('.rail-nav-btn', { timeout: 15000 })
  const again = await until(() => two.p.evaluate(() => window.__desk.calls.length >= 1 && window.__desk.calls), 9000, 300)
  await sleep(500)
  ok(JSON.stringify(again) === '["k1"]' && (await two.p.evaluate(() => JSON.parse(localStorage.getItem('cc-wallpaper'))?.url)) === kept.url && (await two.p.evaluate(() => document.documentElement.getAttribute('data-wall'))) === 'desktop', 'opened again, the window looks at the desktop picture once, saying the one it has (k1), and keeps it as it\'s the same', again)
  keep(two)
  await two.ctx.close()
  // Can't be had: it says why.
  await p.evaluate(() => { window.__desk.error = "This Mac's desktop picture can't be read." })
  await setLook(p, { wallpaper: 'none' })
  await openLook(p)
  await wallTile(p, 'Desktop').click()
  const why = await until(async () => { const t = await wallAlert(p); return /can't be read/.test(t) && t }, 6000, 200)
  ok(!!why && (await lookOf(p)).wallpaper === 'none', 'the desktop picture can\'t be had: it says why, and the wallpaper stays as it was', why || await wallAlert(p))
  // Its copy gone (this browser's storage cleared): it says so, rather than showing nothing.
  await p.evaluate(() => localStorage.removeItem('cc-wallpaper'))
  await setLook(p, { wallpaper: 'desktop' })
  await closeSettings(p)
  await openLook(p)
  const gone = await until(async () => { const t = await wallAlert(p); return /isn't kept in this browser any more/.test(t) && t }, 4000, 200)
  ok(!!gone, 'a wallpaper whose picture isn\'t kept any more says so, rather than showing nothing', gone || await wallAlert(p))
  // The fonts the app lists, each checked here: one this device doesn't have isn't offered.
  await advanced(p)
  const fonts = await p.locator('select[aria-label="Terminal font"] option').allInnerTexts()
  ok(fonts[0] === 'JetBrains Mono (built in)' && fonts.at(-1) === 'Another font…' && !fonts.includes('Nope Mono Nowhere'), 'the terminal fonts the app lists are offered only if this device has them, with Bridge AI\'s own first and Another font… last', fonts)
  keep(pg)
  await pg.ctx.close()
}

// ---------- Idle with a wallpaper ----------
{
  for (const wall of ['Sunset', 'Picture']) {
    const pg = await page(b, kit.url, { mode: 'light', theme: 'bridge' })
    const { p } = pg
    await p.waitForSelector('.rail-nav-btn', { timeout: 15000 })
    if (wall === 'Sunset') await pickWall(p, 'Sunset')
    else {
      await openLook(p)
      const [fc] = await Promise.all([p.waitForEvent('filechooser'), wallTile(p, 'Picture').click()])
      await fc.setFiles(pictureFile)
      await until(() => p.evaluate(() => document.documentElement.getAttribute('data-wall') === 'picture'), 10000, 200)
      await closeSettings(p)
    }
    await sleep(4000)
    const still = await p.evaluate(() => ({
      anims: document.getAnimations().filter((a) => a.playState === 'running').map((a) => `${a.animationName || ''} ${a.effect?.target?.className || ''}`.slice(0, 60)),
      blurred: [...document.querySelectorAll('.app, .app .topbar, .app .rail, .app .rail-head, .app .ws-tabs, .app .work')].filter((e) => { const s = getComputedStyle(e); return (s.backdropFilter && s.backdropFilter !== 'none') || (s.webkitBackdropFilter && s.webkitBackdropFilter !== 'none') }).map((e) => e.className.slice(0, 40)),
    }))
    ok(!still.anims.length && !still.blurred.length, `${wall}: idle, nothing animates and nothing on the frame is blurred live (no backdrop-filter)`, still)
    if (chromium) {
      await b.startTracing(p, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] })
      await sleep(5000)
      const ev = JSON.parse((await b.stopTracing()).toString()).traceEvents
      const count = (n) => ev.filter((e) => e.name === n).length
      const tally = { paints: count('Paint'), styles: count('UpdateLayoutTree'), layouts: count('Layout'), rasters: count('RasterTask') }
      // (A clock in the top bar turning to the next minute is a paint or two.)
      ok(tally.paints <= 4 && tally.styles <= 4 && tally.layouts <= 2, `${wall}: idle for 5 s, nothing is painted or styled again (${tally.paints} paints, ${tally.styles} styles worked out, ${tally.layouts} layouts)`, tally)
    }
    keep(pg)
    await pg.ctx.close()
  }
}

// ---------- Theme File ----------
{
  const start = { mode: 'dark', theme: 'ember', accent: '#7c5fe6', text: 'l', density: 'compact', font: 'rounded', termFont: 'Menlo', termSize: 15 }
  const pg = await page(b, kit.url, { mode: 'dark', store: { 'cc-appearance': start } })
  const { p } = pg
  await p.waitForSelector('.rail-nav-btn', { timeout: 15000 })
  await pickWall(p, 'Sunset')
  await openLook(p)
  await advanced(p)
  const file = p.locator('[data-setting="theme-file"]')
  const [dl] = await Promise.all([p.waitForEvent('download'), file.locator('button', { hasText: 'Export' }).click()])
  const saved = path.join(OUT, `look-${which}-${dl.suggestedFilename()}`)
  await dl.saveAs(saved)
  let out = null
  try { out = JSON.parse(fs.readFileSync(saved, 'utf8')) } catch { /* below */ }
  ok(dl.suggestedFilename() === 'bridge-theme-my-theme.json' && out?.bridgeTheme === 1 && JSON.stringify(out.frame) === JSON.stringify({ light: '#b4441b', dark: '#6e2a11' }) && out.accent === '#7c5fe6' && out.wallpaper === 'sunset' && out.mode === 'dark' && out.textSize === 'l' && out.density === 'compact' && out.font === 'rounded' && JSON.stringify(out.terminal) === JSON.stringify({ font: 'Menlo', size: 15 }) && fs.statSync(saved).size < 1024, 'Export: the look as a small JSON file (format 1): its frame light and dark, your accent, the wallpaper, mode, text, font, density and the terminal\'s font and size', { name: dl.suggestedFilename(), out })
  ok(/Exported bridge-theme-my-theme\.json/.test(await file.locator('[role="status"]').innerText().catch(() => '')), 'and says it did')
  await p.locator('button', { hasText: 'Reset appearance' }).click()
  const reset = await lookOf(p)
  ok(reset.theme === 'bridge' && reset.accent === null && reset.wallpaper === 'none' && reset.termFont === '' && reset.termSize === 0, 'Reset appearance: Bridge AI\'s own look again, wallpaper and terminal font too', reset)
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), file.locator('button', { hasText: 'Import' }).click()])
  await fc.setFiles(saved)
  const back = await until(async () => { const a = await lookOf(p); return a.theme === 'ember' && a.wallpaper === 'sunset' && a }, 6000, 200)
  const wall = await p.evaluate(() => document.documentElement.getAttribute('data-wall'))
  ok(!!back && back.accent === '#7c5fe6' && back.mode === 'dark' && back.text === 'l' && back.density === 'compact' && back.font === 'rounded' && back.termFont === 'Menlo' && back.termSize === 15 && wall === 'sunset', 'Import of that file: the same look back, wallpaper and terminal font included', { back, wall })
  ok(/Imported “My Theme”/.test(await file.locator('[role="status"]').first().innerText().catch(() => '')), 'and says what it imported')
  // A file that isn't right: each thing wrong is said, and nothing changes.
  const before = await lookOf(p)
  for (const [name, text, want] of [
    ['not-json.json', 'make it orange', [/isn't JSON/]],
    ['wrong.json', '{ "bridgeTheme": 1, "accent": "orange", "acent": "#fff", "terminal": { "size": 99 } }', [/"accent" is "orange"/, /"acent" isn't a field/, /"size" is 99/]],
    ['newer.json', '{ "bridgeTheme": 3 }', [/newer Bridge AI \(format 3\)/]],
  ]) {
    const [c] = await Promise.all([p.waitForEvent('filechooser'), file.locator('button', { hasText: 'Import' }).click()])
    await c.setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) })
    const said = await until(async () => { const t = await file.locator('[role="alert"]').innerText().catch(() => ''); return want.every((w) => w.test(t)) && t.startsWith(`${name} wasn't imported`) && t }, 5000, 200)
    ok(!!said && JSON.stringify(await lookOf(p)) === JSON.stringify(before), `${name}: says ${want.length > 1 ? 'each thing' : 'what\'s'} wrong (${want.map((w) => w.source.replace(/\\/g, '')).join('; ')}), and nothing changes`, said || await file.locator('[role="alert"]').innerText().catch(() => ''))
  }
  await shot(p, `${tag}look-theme-file`)
  keep(pg)
  await pg.ctx.close()
}

// ---------- The terminal's font and size, in every terminal ----------
{
  const dir = path.join(kit.home, 'code', 'app')
  fs.mkdirSync(dir, { recursive: true })
  await kit.api('/agents/catalog')
  const run = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Font run', newSpace: 'Work', prompt: 'plain 40' })
  ok(!!(await until(async () => /line 40 of/.test((await kit.api(`/agents/${enc(run.paneId)}/screen?lines=100`)).ansi), 30000, 500)), 'the stand-in agent printed its lines')
  const fontOf = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const c = getComputedStyle(e); return { family: c.fontFamily, size: parseFloat(c.fontSize) } }, sel)
  const has = (f, name) => !!f && f.family.replace(/["']/g, '').toLowerCase().startsWith(name.toLowerCase())
  const pg = await page(b, kit.url, { width: 1280, height: 900 })
  const { p } = pg
  await p.waitForSelector('.rail-nav-btn', { timeout: 15000 })
  // Picked in Settings: a monospace font this device has (or one typed, when it lists none), and 17.
  await openLook(p)
  await advanced(p)
  const pick = p.locator('select[aria-label="Terminal font"]')
  await until(async () => (await pick.locator('option').count()) > 2, 4000, 200)
  const listed = (await pick.locator('option').allInnerTexts()).slice(1, -1)
  let name = listed[0]
  if (name) await pick.selectOption(name)
  else {
    name = 'Courier New'
    await pick.selectOption('other')
    await p.locator('input[aria-label="Terminal font\'s name"]').fill(name)
    await p.keyboard.press('Enter')
  }
  await p.locator('select[aria-label="Terminal text size"]').selectOption('17')
  const preview = await fontOf(p, '.ap-term-preview')
  ok(has(preview, name) && preview.size === 17, `Appearance's preview shows the terminal in ${name} at 17`, preview)
  await shot(p, `${tag}look-terminal-font-settings`)
  await closeSettings(p)
  // An agent's Terminal tab.
  await p.locator('.tab-main', { hasText: 'Font run' }).first().click({ timeout: 20000 })
  await p.locator('.console [role="tab"]', { hasText: 'Terminal' }).first().click()
  const agentRows = '.term-wrap:not([hidden]) .xterm-rows'
  const agent = await until(async () => { const f = await fontOf(p, agentRows); return has(f, name) && f }, 10000, 300)
  // (Fitted to a pane's columns, its size is on its host; otherwise it's the rows' own.)
  const least = await p.evaluate(() => Number(document.querySelector('.term-wrap:not([hidden]) .terminal-host')?.dataset.fontSize) || parseFloat(getComputedStyle(document.querySelector('.term-wrap:not([hidden]) .xterm-rows')).fontSize))
  ok(!!agent && least >= 17, `an agent's Terminal tab: in ${name}, never smaller than 17 (${least})`, { agent: agent || await fontOf(p, agentRows), least })
  await shot(p, `${tag}look-terminal-font`)
  // Changed while it's open: there at once.
  await setLook(p, { termFont: '', termSize: 0, text: 'xl' })
  const now = await until(async () => { const f = await fontOf(p, agentRows); const s = await p.evaluate(() => Number(document.querySelector('.term-wrap:not([hidden]) .terminal-host')?.dataset.fontSize)) || f?.size; return has(f, 'JetBrains Mono') && s >= 15 && { ...f, least: s } }, 8000, 300)
  ok(!!now, 'changed while it\'s open (Bridge AI\'s own font, and Larger text): the open terminal follows at once', now || await fontOf(p, agentRows))
  await setLook(p, { termFont: name, termSize: 17, text: 'm' })
  // A terminal of your own.
  await p.locator('.rail-tool[aria-label="New terminal"]').click()
  const shellRows = '.live-shell .xterm-rows'
  const shell = await until(async () => { const f = await fontOf(p, shellRows); return has(f, name) && f.size >= 17 && f }, 15000, 300)
  ok(!!shell, `a terminal of your own: in ${name} at 17`, shell || await fontOf(p, shellRows))
  keep(pg)
  await pg.ctx.close()
  // herdr's view (the herdr runtime's, stood in for: its own connection isn't there to make).
  const hv = await page(b, kit.url, { width: 1280, height: 900, store: { 'cc-view': 'herdr', 'cc-appearance': { mode: 'light', theme: 'sky', text: 'm', termFont: name, termSize: 17 } }, before: (ctx) => changeAnswer(ctx, /\/api\/config(\?|$)/, (real) => ({ ...real, runtime: { ...real.runtime, liveView: true } })) })
  const herdrRows = '.herdr-term .xterm-rows'
  const herdr = await until(async () => { const f = await fontOf(hv.p, herdrRows); return has(f, name) && f }, 15000, 300)
  await hv.p.locator('.herdr-bar button[aria-label="Larger text"]').click()
  const larger = await until(async () => { const f = await fontOf(hv.p, herdrRows); return f?.size === 18 && (await lookOf(hv.p)).termSize === 18 && f }, 5000, 200)
  ok(!!herdr && herdr.size === 17 && !!larger, `herdr's view: in ${name} at 17, and its + makes the terminal's size 18 everywhere`, { herdr: herdr || await fontOf(hv.p, herdrRows), larger, look: await lookOf(hv.p) })
  await hv.ctx.close()
}

ok(errors.length === 0, 'no page errors', errors.slice(0, 6))
await b.close()
process.exit(done().fail ? 1 : 0)
