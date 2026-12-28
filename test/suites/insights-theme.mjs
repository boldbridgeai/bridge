// Insights in the theme you pick (src/components/insights/, UsageStats.jsx), in the browser named by
// BRIDGE_TEST_BROWSER: three themes and an accent of your own, light and dark, changed while the page is
// open and with no reload.
//   Every colour on the three tabs that isn't gray is the accent's: the bars, the year's squares, rows, chips,
//     links and buttons. The app's own warning colours, an agent's logo, and on Usage a model's and an
//     account's own colour are all there is besides.
//   Meetings beside agents, and with you there or not: strengths of one accent, 3:1 on the page or more, in
//     every theme there is; so are the colours a model or an account may have.
//   No colour is written into src/components/insights but in the picture Share Your Week makes, whose bars
//     take the accent, lighter where it wouldn't show on its dark ground.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, browser, page, shot, withoutCutOff, noServiceWorker, testClock, asPerson, IS_WIN, ROOT } from '../lib/harness.mjs'
import * as people from '../lib/histories.mjs'

const { ok, done } = checks('insights-theme')
const clock = testClock(process.env.BRIDGE_TEST_CLOCK || '2026-12-16 15:40')
people.from(+clock.at)

// ---------- What's written in the files ----------
{
  const dir = path.join(ROOT, 'src', 'components', 'insights')
  const found = []
  for (const f of fs.readdirSync(dir)) {
    if (f === 'ShareCard.jsx') continue
    // (Words in a comment aren't a colour.)
    const src = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    // (Nor is black to dim what's behind a dialog, or for its shadow.)
    for (const m of src.replace(/rgb\(0 0 0 \/ \.\d+\)/g, '').matchAll(/#[0-9a-f]{3,8}\b(?![\w-])|\b(?:rgba?|hsla?|oklch|lab|lch)\(|(?:color|background|fill|stroke|border[\w-]*)\s*:\s*['"]?(?:white|black|red|green|blue|teal|orange|purple|yellow|pink|gray|grey)\b/gi)) found.push(`${f}: ${m[0]}`)
  }
  ok(!found.length, 'no colour is written into src/components/insights but in the picture to share', found)
}

const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
let kept
const kit = await startKit('insights-theme', {
  window: true, config: { meetings: { insights: true } },
  env: ({ home, data, bin }) => { kept = { home, data }; people.many(kept); if (IS_WIN) fs.writeFileSync(path.join(bin, 'node.cmd'), `@"${process.execPath}" %*\r\n`); else fs.symlinkSync(process.execPath, path.join(bin, 'node')); return clock.env },
})
const LOOKS = [['forest', null], ['berry', null], ['sand', null], ['ocean', '#7c5fe6']]
const ALL = ['bridge', 'aubergine', 'midnight', 'ocean', 'forest', 'indigo', 'berry', 'ember', 'graphite', 'sand', 'mint', 'sky']
try {
  const me = asPerson(kit, { testHeader: true })
  await kit.api('/setup', { name: 'Tester' })
  people.manyMeetings({ data: kit.data })
  await people.manyRule(me, kept)
  await until(async () => (await me('/insights/you')).updating === false, 90000)
  await until(async () => { const f = await me('/insights/findings'); return f.list && !f.updating }, 90000)
  const { p, ctx, errors } = await page(b, `${kit.url}/?insights=overview`, { window: kit.windowSecret, before: async (c) => { await clock.install(c); await noServiceWorker(c) } })
  await p.locator('.ip .rp').waitFor({ timeout: 60000 })
  await p.evaluate(() => { window.__same = true })
  // As another window of the app changes it: the page takes it at once.
  const look = async (theme, accent, mode) => {
    await p.evaluate((x) => { const was = JSON.parse(localStorage.getItem('cc-appearance') || '{}'); localStorage.setItem('cc-appearance', JSON.stringify({ ...was, ...x })); window.dispatchEvent(new StorageEvent('storage', { key: 'cc-appearance' })) }, { theme, accent, mode })
    await p.waitForTimeout(350) // (past the page's own fades)
  }
  // Colours as they're painted: [r, g, b, alpha] of a CSS colour, hue and how much of one.
  await p.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
    window.__rgb = (css) => { c.clearRect(0, 0, 1, 1); c.fillStyle = '#000'; c.fillStyle = css; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data] }
    window.__hue = ([r, g, bl]) => { const [x, n] = [Math.max(r, g, bl), Math.min(r, g, bl)], d = x - n; if (!d) return [0, 0]; const h = x === r ? ((g - bl) / d) % 6 : x === g ? (bl - r) / d + 2 : (r - g) / d + 4; return [(h * 60 + 360) % 360, d / 255] }
    window.__var = (v) => { const e = document.createElement('i'); e.style.cssText = `position:absolute;background:${v}`; (document.querySelector('.ip') || document.body).append(e); const x = window.__rgb(getComputedStyle(e).backgroundColor); e.remove(); return x }
    const lin = (v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
    const lum = ([r, g, bl]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(bl)
    window.__contrast = (a, z) => { const [x, y] = [lum(a), lum(z)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
  })
  // Everything painted on the tab with a hue: which of it is the accent's, which the app's warnings', and what's neither.
  const painted = (tab) => p.evaluate((tab) => {
    const near = (a, z) => { const d = Math.abs(a - z) % 360; return Math.min(d, 360 - d) }
    const accents = ['var(--accent)', 'var(--accent-fill)'].map((v) => window.__hue(window.__var(v))[0])
    const others = ['var(--warning)', 'var(--critical)', 'var(--good)'].map((v) => window.__hue(window.__var(v))).filter(([, s]) => s > 0.1).map(([h]) => h)
    const own = tab === 'usage' ? new Set([1, 2, 3, 4, 5, 6, 7, 8, 'other'].map((n) => window.__var(`var(--series-${n})`).slice(0, 3).join())) : new Set()
    const out = { accent: 0, warns: [], own: 0, odd: [] }
    const seen = (css, what) => {
      if (!css || css === 'none' || css === 'transparent') return
      const c = window.__rgb(css)
      // (A trace of a hue, as the app's grays have, isn't a colour.)
      if (c[3] < 12) return
      const [h, s] = window.__hue(c)
      if (s < 0.14) return
      if (own.has(c.slice(0, 3).join())) { out.own++; return }
      // (A faint one is mostly the page under it, and the page has a trace of its own.)
      if (accents.some((a) => near(a, h) <= (s < 0.2 ? 24 : 14))) { out.accent++; return }
      if (others.some((a) => near(a, h) <= 10) && /fx-|in-stop|stop|error|danger|warn/.test(what)) { out.warns.push(what); return }
      out.odd.push(`${what} ${css}`)
    }
    for (const e of document.querySelectorAll('.ip-body *')) {
      if (e.closest('.agent-mark, .pv-tile, img')) continue
      const r = e.getBoundingClientRect(); if (!r.width && !r.height) continue
      const cs = getComputedStyle(e), svg = e instanceof SVGElement && !(e instanceof SVGSVGElement)
      const what = `${e.tagName.toLowerCase()}.${typeof e.className === 'string' ? e.className : e.className.baseVal}<${e.parentElement?.className?.baseVal ?? e.parentElement?.className}`
      if (svg) { seen(cs.fill, `${what} fill`); if (cs.stroke !== 'none') seen(cs.stroke, `${what} stroke`) } else {
        seen(cs.backgroundColor, `${what} ground`)
        if ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) seen(cs.color, `${what} text`)
        for (const side of ['Top', 'Left', 'Bottom', 'Right']) if (parseFloat(cs[`border${side}Width`]) > 0) seen(cs[`border${side}Color`], `${what} edge`)
        for (const at of ['::before', '::after']) { const x = getComputedStyle(e, at); if (x.content !== 'none' && x.content !== 'normal') seen(x.backgroundColor, `${what}${at}`) }
      }
    }
    const paint = (sel, k = 'backgroundColor') => { const e = document.querySelector(`.ip-body ${sel}`); return e ? window.__rgb(getComputedStyle(e)[k]).slice(0, 3).join() : null }
    return { ...out, odd: [...new Set(out.odd)].slice(0, 8), square: paint('.us-hm.l4', 'fill'), accents: window.__var('var(--accent)').slice(0, 3).join() }
  }, tab)
  const TABS = ['overview', 'meetings', 'usage']
  const at = {}
  for (const tab of TABS) {
    await p.locator(`.ip [data-view="${tab}"]`).click()
    await p.locator(`.ip-body[data-tab="${tab}"] ${{ overview: '.rp-wrong', meetings: '.in-chart', usage: '.us-tiles' }[tab]}`).first().waitFor({ timeout: 60000 })
    await until(async () => !(await p.locator('.ip :is(.skeleton-rows, [data-looking])').count()), 30000)
    for (const more of await p.locator('.ip .in-more-btn[aria-expanded="false"]').all()) await more.click()
    await p.waitForTimeout(400)
    for (const [theme, accent] of LOOKS) for (const mode of ['light', 'dark']) {
      await look(theme, accent, mode)
      const x = await painted(tab), name = `${tab}, ${accent ? `an accent of your own on ${theme}` : theme}, ${mode}`
      ok(!x.odd.length && x.accent >= (tab === 'meetings' ? 5 : 15), `${name}: every colour on it is the accent's (${x.accent})`, x.odd.length ? x.odd : x.accent)
      if (tab !== 'meetings') ok(x.square === x.accents, `${name}: the year's fullest squares are the accent itself`, [x.square, x.accents])
      if (tab === 'usage') ok(x.own > 3, `${name}: a model and an account keep their own`, x.own)
      at[`${tab} ${theme} ${mode}`] = x.accents
      if (theme === 'berry' || (theme === 'ocean' && mode === 'dark')) await shot(p, `${tag}theme-${tab}-${theme}-${mode}`)
    }
  }
  ok(new Set(LOOKS.map(([x]) => at[`overview ${x} light`])).size === LOOKS.length && await p.evaluate(() => window.__same === true), 'each look has its own accent on it, and the page was never loaded again', at)

  // ---------- Readable in every theme ----------
  const low = [], tones = []
  for (const theme of ALL) for (const mode of ['light', 'dark']) {
    await look(theme, null, mode)
    const x = await p.evaluate(() => {
      const pane = window.__var('var(--pane)'), c = (v) => window.__contrast(window.__var(v), pane)
      return { is: Object.fromEntries(['--in-agents', '--in-other', '--series-1', '--series-2', '--series-3', '--series-4', '--series-5', '--series-6', '--series-7', '--series-8', '--series-other'].map((v) => [v, c(`var(${v})`)])), apart: window.__contrast(window.__var('var(--in-agents)'), window.__var('var(--in-other)')) }
    })
    for (const [k, v] of Object.entries(x.is)) if (v < 3) low.push(`${theme} ${mode} ${k} ${v.toFixed(2)}`)
    if (x.apart < 1.25) tones.push(`${theme} ${mode} ${x.apart.toFixed(2)}`)
  }
  ok(!low.length, 'both parts of a chart, and every colour a model or an account may have, are 3:1 on the page in all twelve themes, light and dark', low)
  ok(!tones.length, 'and a chart\'s two parts are apart by lightness, not by a hue', tones)

  // ---------- The picture to share ----------
  await p.locator('.ip [data-view="overview"]').click()
  const shared = {}
  for (const [theme, accent] of [['forest', null], ['berry', null], ['ocean', '#1b1f6b']]) {
    await look(theme, accent, 'light')
    await p.locator('.ip .in-share-btn').click()
    const img = p.locator('.ip-modal.ip-share .ip-card-pic img')
    await img.waitFor({ timeout: 15000 })
    await p.waitForTimeout(400)
    // The colour there's most of on it that isn't its ground, its track or its words.
    shared[theme] = await img.evaluate(async (e) => {
      await e.decode()
      const c = Object.assign(document.createElement('canvas'), { width: e.naturalWidth, height: e.naturalHeight }), g = c.getContext('2d')
      g.drawImage(e, 0, 0)
      const d = g.getImageData(0, 0, c.width, c.height).data, by = {}
      for (let i = 0; i < d.length; i += 4) { const x = [d[i], d[i + 1], d[i + 2]]; if (window.__hue(x)[1] > 0.13) { const k = x.join(); by[k] = (by[k] || 0) + 1 } }
      const top = Object.entries(by).sort((a, z) => z[1] - a[1])[0]?.[0].split(',').map(Number)
      return top && { top, hue: window.__hue(top)[0], accent: window.__hue(window.__var('var(--accent)'))[0], on: window.__contrast(top, [0x25, 0x2b, 0x36]) }
    })
    if (theme === 'berry') await shot(p, `${tag}theme-share-berry`)
    await p.keyboard.press('Escape')
    await p.locator('.ip-modal.ip-share').waitFor({ state: 'detached', timeout: 5000 })
  }
  ok(Object.values(shared).every((x) => x && Math.min(Math.abs(x.hue - x.accent), 360 - Math.abs(x.hue - x.accent)) < 16 && x.on >= 3), 'the picture\'s bars take the accent, and show on its dark ground, a dark accent too', shared)
  ok(!withoutCutOff(errors).length, 'no page errors', errors)
  await ctx.close()
} catch (e) { ok(false, `crashed: ${String(e.stack).split('\n').slice(0, 6).join(' | ')}`) } finally { await kit.stop?.() }
await b.close()
process.exit(done().fail ? 1 : 0)
