// Appearance's part in Home (Settings › You: src/components/Appearance.jsx, src/appearance.js,
// src/colors.js homeGlass), and Settings › Your Features gone, in the browser named by
// BRIDGE_TEST_BROWSER.
//   Without a browser: Home's tiles as glass over each of Bridge AI's wallpapers, a white and a black
//   picture, in light and dark: every kind of text (the quietest too) 4.5:1 or more on a tile and on
//   Home's pane over the picture's lightest and darkest parts.
//   In the app: Home's Tiles, Solid or Glass; Glass with no wallpaper picks the first of Bridge AI's
//   own; over each wallpaper, light and dark, the veil and the tiles as drawn hold their words at
//   4.5:1, with no backdrop-filter; with Reduce Transparency, solid whatever's picked. Density beside
//   it (not under Advanced), Compact fitting more columns of tiles on Home, Comfortable roomy, the
//   rows within their bounds. Your Features is no section of Settings: a link to it opens Settings at
//   its first; Tools' switch in Settings › You (and in its tile's menu, the same setting), Set up in
//   Agents & Models › Agents, Widgets You Make a Beta Feature beside Home; a feature's switch in its
//   tile's menu (Share Links), its tile saying Off and offering Turn On.
import { startKit, checks, until, sleep, browser, page, shot } from '../lib/harness.mjs'
import { homeGlass, INKS, PANES, contrast, mixed } from '../../src/colors.js'
// Bridge AI's own wallpapers' colours, as src/wallpaper.js PRESETS has them (the page's own is
// measured below, from the copy it keeps).
const PRESETS = [{ id: 'sunset', stops: [['#ffe3a3'], ['#f2a65a'], ['#b5533c']] }, { id: 'lake', stops: [['#9fd3f2'], ['#4c8fc9'], ['#2e4f6e']] }, { id: 'meadow', stops: [['#cfe3b6'], ['#6fa35a'], ['#2f5d3a']] }]

const { ok, done } = checks('appearance-home')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }

// ---------- the veil, worked out (no browser) ----------
const walls = [...PRESETS.map((p) => ({ name: p.id, light: p.stops.map((x) => x[0]).sort((a, b) => contrast(b, '#000000') - contrast(a, '#000000'))[0], dark: p.stops.map((x) => x[0]).sort((a, b) => contrast(a, '#000000') - contrast(b, '#000000'))[0] })), { name: 'white', light: '#ffffff', dark: '#f4f4f4' }, { name: 'black', light: '#0a0a0a', dark: '#000000' }, { name: 'both', light: '#ffffff', dark: '#000000' }]
const worst = []
for (const dark of [false, true]) {
  const [pane, , , bg] = PANES[dark ? 'dark' : 'light']
  for (const w of walls) {
    const g = homeGlass(w, dark)
    for (const p of [w.light, w.dark]) {
      const under = mixed(p, bg, g.veil)
      const tile = mixed(under, pane, g.glass)
      for (const ink of INKS[dark ? 'dark' : 'light']) worst.push({ wall: w.name, dark, on: 'tile', ratio: contrast(ink, tile) }, { wall: w.name, dark, on: 'pane', ratio: contrast(ink, under) })
    }
  }
}
const low = worst.filter((x) => x.ratio < 4.5)
ok(!low.length, 'glass tiles over each wallpaper (and a white, a black and a black-and-white picture), light and dark: every kind of text 4.5:1 or more on a tile and on Home\'s pane', low.slice(0, 4))
ok(homeGlass(walls[0], false).glass < 1, 'and the tiles do let the picture through (not solid in disguise)', homeGlass(walls[0], false))

// ---------- in the app ----------
const kit = await startKit('appearance-home', { config: { home: { on: true } } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const openSettings = (p, section) => p.evaluate((s) => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: s } })), section)
// What the page draws: Home's veil and a tile's colour over the wallpaper's lightest and darkest
// parts, and the words' colours, as the browser has them.
const measured = (p) => p.evaluate(() => {
  const root = getComputedStyle(document.documentElement)
  const rec = JSON.parse(localStorage.getItem('cc-wallpaper') || 'null')
  // A colour as the browser says it (rgb(), color(srgb …) for a color-mix, or a token's #hex): [r, g, b, a] in 0-255.
  const rgb = (s) => {
    const v = String(s).trim()
    if (v.startsWith('#')) return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16)).concat(1)
    const m = (v.match(/[\d.]+/g) || []).map(Number)
    return v.startsWith('color(srgb') ? [m[0] * 255, m[1] * 255, m[2] * 255, m[3] ?? 1] : [m[0], m[1], m[2], m[3] ?? 1]
  }
  const hex = (c) => `#${c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
  const over = (top, under) => { const a = top[3] ?? 1; return top.slice(0, 3).map((v, i) => v * a + under[i] * (1 - a)) }
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
  const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const tile = document.querySelector('.ht')
  const veil = rgb(root.getPropertyValue('--home-veil'))
  const t = getComputedStyle(tile)
  const glass = rgb(t.backgroundColor)
  const inks = ['--ink', '--ink-2', '--ink-3'].map((v) => rgb(getComputedStyle(tile).getPropertyValue(v) || root.getPropertyValue(v))).filter((c) => c.length >= 3)
  const out = []
  for (const p of [rec.light, rec.dark].map(hexRgb)) {
    const pane = over(veil, p)
    const onTile = over(glass, pane)
    for (const ink of inks) out.push(Math.min(ratio(ink.slice(0, 3), onTile), ratio(ink.slice(0, 3), pane)))
  }
  return { tiles: document.documentElement.dataset.homeTiles || null, glassy: (glass[3] ?? 1) < 1, min: Math.min(...out), filter: [t.backdropFilter, t.webkitBackdropFilter, getComputedStyle(document.querySelector('.hm')).backdropFilter].filter((x) => x && x !== 'none'), hex: hex(glass) }
})
try {
  await kit.api('/setup', { name: 'Tester' })
  await part('Home\'s tiles', async () => {
    for (const mode of ['light', 'dark']) {
      const { ctx, p, errors } = await page(b, kit.url, { mode, theme: 'bridge', width: 1440, height: 900 })
      await p.waitForSelector('.ht-grid [data-tile]', { timeout: 20000 })
      await openSettings(p, 'home-tiles')
      await p.waitForSelector('[data-setting="home-tiles"]')
      ok(!(await p.$('.st-advanced [data-setting="density"], [data-advanced] [data-setting="density"]')) && !!(await p.$('[data-setting="density"]')), `${mode}: Density sits beside Home's Tiles, not under Advanced`)
      await p.click('[data-setting="home-tiles"] [role="radio"]:has-text("Glass")')
      await until(async () => (await p.evaluate(() => JSON.parse(localStorage.getItem('cc-appearance') || '{}'))).wallpaper === 'sunset', 5000)
      ok((await p.evaluate(() => JSON.parse(localStorage.getItem('cc-appearance') || '{}'))).wallpaper === 'sunset', `${mode}: Glass with no wallpaper picks the first of Bridge AI's own (Sunset)`)
      for (const w of ['sunset', 'lake', 'meadow']) {
        await p.click(`[data-setting="wallpaper"] [role="radio"]:has-text("${w[0].toUpperCase()}${w.slice(1)}")`)
        await sleep(400)
        await p.keyboard.press('Escape')
        await sleep(300)
        const m = await measured(p)
        ok(m.tiles === 'glass' && m.glassy && m.min >= 4.5 && !m.filter.length, `${mode}, ${w}: the tiles are glass, its words ${m.min.toFixed(2)}:1 or more over the picture's lightest and darkest parts, with no backdrop-filter`, m)
        if (w === 'lake') await shot(p, `${tag}appearance-home-glass-${mode}`)
        await openSettings(p, 'home-tiles')
        await p.waitForSelector('[data-setting="wallpaper"]')
      }
      await p.click('[data-setting="home-tiles"] [role="radio"]:has-text("Solid")')
      await sleep(200)
      ok(!(await p.evaluate(() => document.documentElement.dataset.homeTiles)), `${mode}: Solid, on Home's own colour`)
      ok(!errors.length, 'no page errors', errors)
      await ctx.close()
    }
    // Reduce Transparency: solid, whatever's picked.
    const { ctx, p } = await page(b, kit.url, { width: 1440, height: 900, store: { 'cc-appearance': { mode: 'light', theme: 'bridge', text: 'm', wallpaper: 'lake', homeTiles: 'glass' } }, before: (c) => c.addInitScript(() => { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => (/reduced-transparency: reduce/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q)) }) })
    await p.waitForSelector('.ht-grid [data-tile]', { timeout: 20000 })
    ok(!(await p.evaluate(() => document.documentElement.dataset.homeTiles)), 'with Reduce Transparency, Home\'s tiles are solid whatever\'s picked')
    await ctx.close()
  })

  await part('density', async () => {
    const cols = {}
    for (const density of ['comfortable', 'compact']) {
      const { ctx, p } = await page(b, kit.url, { width: 1100, height: 900, store: { 'cc-appearance': { mode: 'light', theme: 'sky', text: 'm', density } } })
      await p.waitForSelector('.ht-wrap', { timeout: 20000 })
      cols[density] = await p.$eval('.ht-wrap', (x) => ({ cols: +x.style.getPropertyValue('--cols'), rh: parseFloat(x.style.getPropertyValue('--rh')), w: x.clientWidth, compact: !!x.closest('.hm.compact') }))
      await ctx.close()
    }
    ok(cols.compact.cols > cols.comfortable.cols && cols.compact.compact && cols.comfortable.rh >= 116 && cols.comfortable.rh <= 150 && cols.compact.rh >= 92 && cols.compact.rh <= 116, 'Density sets Home too: Compact fits more columns, each row within its bounds', cols)
  })

  await part('Your Features goes', async () => {
    const { ctx, p } = await page(b, kit.url, { width: 1440, height: 900 })
    await p.waitForSelector('.ht-grid [data-tile]', { timeout: 20000 })
    await openSettings(p, 'features')
    await p.waitForSelector('.st-nav')
    const nav = await p.$$eval('.st-nav-item', (xs) => xs.map((x) => x.textContent.trim()))
    const at = await p.$eval('.st-nav-item.on', (x) => x.textContent.trim())
    ok(!nav.some((x) => /Your Features/.test(x)) && at === nav[0] && /^You/.test(at), 'Your Features is no section of Settings: a link to it opens Settings at its first, You', { nav, at })
    ok(!!(await p.$('[data-setting="tools"] input')) && !!(await p.$('[data-beta="home-widgets"]')), 'Tools\' switch is in Settings › You, with Widgets You Make, a Beta Feature, beside Home')
    await openSettings(p, 'setup')
    await p.waitForSelector('[data-setting="setup"]', { timeout: 10000 })
    ok(/Agents/.test(await p.$eval('.st-nav-item.on', (x) => x.textContent)), 'Set up is in Agents & Models › Agents')
    await p.keyboard.press('Escape')
    // A feature's switch in its tile's menu: Share Links.
    await kit.api('/home-layout', { for: 'computer', tiles: ['now', 'needs', 'start', 'tools', 'links'] })
    await p.reload()
    await p.waitForSelector('[data-tile="links"]', { timeout: 20000 })
    await p.click('[data-tile="links"] .ht-more')
    await p.click('[data-tile="links"] [role="menuitemcheckbox"]:has-text("Turn Off Share Links")')
    ok(!!(await until(async () => (await kit.api('/config')).features['share-links'] === false, 8000)), 'Share Links\' tile menu turns it off, as its switch in Settings does (the same setting)')
    await until(async () => /Off/.test(await p.textContent('[data-tile="links"] .ht-line')), 8000)
    ok(/^Off$/.test((await p.textContent('[data-tile="links"] .ht-line')).trim()), 'and its tile says Off', await p.textContent('[data-tile="links"] .ht-line'))
    await p.click('[data-tile="links"] .ht-more')
    await p.click('[data-tile="links"] [role="menuitemcheckbox"]:has-text("Turn On Share Links")')
    ok(!!(await until(async () => (await kit.api('/config')).features['share-links'] === true, 8000)), 'Turn On from the same menu')
    await ctx.close()
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
