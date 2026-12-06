// Home on the phone (the phone's Home tab: NeedsHome.jsx, tiles/), in the browser named by
// BRIDGE_TEST_BROWSER (WebKit is the iPhone app's), at 390 and 320 px.
//   Two across; at the top Add and Edit as round buttons, the date over a large Home that shrinks into
//   the bar as Home scrolls; a press and hold on a tile starts arranging (a tap doesn't, nor a finger
//   that scrolls); a tile dragged with a finger to a new place, and its corner to a new size; the tab
//   bar as 3.24.4 made it, Home's tab first with the count of what needs you and Meetings' red dot
//   while one records; the last tile scrolls clear of the bar; glass tiles solid with Reduce
//   Transparency. And the owner's checks of what the phone shows (5 December): a reply's preview on a
//   tile is plain words, never raw Markdown (a table's |---|); the selects match the text around them
//   and are 16 px, so iOS doesn't zoom; nothing under the tab bar; no pill's round ends on what wraps
//   onto more lines; no title or count cut short by a button beside it.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, shot, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('home-phone')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const kit = await startKit('home-phone', { config: { home: { on: true } } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
// A finger: pointer events as a touch screen sends them.
const finger = (p, sel, steps) => p.evaluate(async ({ sel, steps }) => {
  const el = document.querySelector(sel)
  const r = el.getBoundingClientRect()
  const fire = (type, x, y, target = el) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1 }))
  let x = r.left + r.width / 2
  let y = r.top + r.height / 2
  for (const s of steps) {
    if (s.at) { x = r.left + s.at[0]; y = r.top + s.at[1] }
    if (s.down) fire('pointerdown', x, y)
    if (s.wait) await new Promise((ok) => setTimeout(ok, s.wait))
    if (s.to) { const t = document.querySelector(s.to).getBoundingClientRect(); const tx = t.left + (s.dx ?? t.width / 2); const ty = t.top + (s.dy ?? t.height / 2); for (let i = 1; i <= 10; i++) { fire('pointermove', x + ((tx - x) * i) / 10, y + ((ty - y) * i) / 10); await new Promise((ok) => setTimeout(ok, 30)) } x = tx; y = ty }
    if (s.by) { for (let i = 1; i <= 8; i++) { fire('pointermove', x + (s.by[0] * i) / 8, y + (s.by[1] * i) / 8); await new Promise((ok) => setTimeout(ok, 30)) } x += s.by[0]; y += s.by[1] }
    if (s.up) fire('pointerup', x, y)
  }
}, { sel, steps })
const tilesOf = (p) => p.$$eval('.ht-grid > [data-tile]', (xs) => xs.map((x) => x.dataset.tile))
const layout = async () => (await kit.api('/home')).layouts.phone
// The owner's checks of one page, at its width: plain words, field sizes, nothing under the bar, no
// pill on what wraps, nothing cut short by a button beside it.
const looks = (p) => p.evaluate(() => {
  const out = { markdown: [], fields: [], under: null, pills: [], cut: [] }
  for (const el of document.querySelectorAll('.hm .ht-b, .hm .hm-item-sub, .hm .ny-text')) if (/\|\s*-{3,}|\*\*\S|^#{1,6} /m.test(el.innerText)) out.markdown.push(el.innerText.slice(0, 80))
  // (A menu in the bar shows its words in a face of its own at the bar's size, the select's under it:
  // that face is what's compared with the bar's button.)
  const px = (e) => parseFloat(getComputedStyle(e).fontSize)
  for (const s of document.querySelectorAll('.hm select, .hm input:not([type="checkbox"]):not([type="file"]), .hm textarea')) {
    if (!s.offsetParent) continue
    const face = s.parentElement.querySelector(':scope > .pick-face')
    const shown = face && getComputedStyle(face).display !== 'none' ? px(face) : px(s)
    const bar = s.closest('.hm-bar')
    const around = bar ? px(bar.querySelector('.hm-every') || bar) : px(s.closest('.hm-pick, form, label, .ht-b') || s.parentElement)
    out.fields.push({ cls: s.className, own: px(s), shown, around })
  }
  const bar = document.querySelector('.tabbar')?.getBoundingClientRect()
  const scroller = document.querySelector('.hm')
  scroller.scrollTop = scroller.scrollHeight
  const last = [...document.querySelectorAll('.ht-grid > *')].pop()?.getBoundingClientRect()
  out.under = bar && last ? { last: Math.round(last.bottom), bar: Math.round(bar.top) } : null
  for (const el of document.querySelectorAll('.hm *')) {
    const cs = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    if (!r.height || cs.display === 'none') continue
    const radius = parseFloat(cs.borderTopLeftRadius)
    const line = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3
    if (radius >= r.height / 2 - 1 && r.height > 1.8 * line && el.innerText?.trim() && !/^(BUTTON|INPUT)$/.test(el.tagName)) out.pills.push(`${el.tagName}.${el.className}: ${Math.round(r.height)} px`)
  }
  for (const el of document.querySelectorAll('.hm .ht-n, .hm .ht-count, .hm .gi-b, .hm .hm-count, .hm .hm-big, .hm-acts .btn')) if (el.offsetParent && el.scrollWidth > el.clientWidth + 1) out.cut.push(el.textContent.trim().slice(0, 40))
  scroller.scrollTop = 0
  return out
})
try {
  await kit.api('/setup', { name: 'Tester' })
  kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  await kit.api('/agents/catalog')
  const dir = path.join(kit.home, 'code', 'shop')
  fs.mkdirSync(dir, { recursive: true })
  // An agent asking (it needs you), one that finished with a reply holding a wide Markdown table, and a
  // meeting recording.
  await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Deploy', newSpace: 'shop', prompt: 'ask npm run deploy' })
  await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Roadmap', newSpace: 'shop', prompt: 'table' })
  await until(async () => { const h = await kit.api('/home'); return h.items.some((i) => i.group === 'needs') && h.items.some((i) => i.group === 'ready') }, 40000)
  const rec = path.join(kit.data, 'meetings', 'ph-rec')
  fs.mkdirSync(rec, { recursive: true })
  fs.writeFileSync(path.join(rec, 'meeting.json'), JSON.stringify({ id: 'ph-rec', title: 'Standup', status: 'recording', kind: 'standup', startedAt: new Date(Date.now() - 5 * 6e4).toISOString() }))

  for (const width of [390, 320]) {
    await part(`${width} px`, async () => {
      const { ctx, p, errors } = await page(b, kit.url, { phone: true, before: async (c) => { if (width !== 390) await c.addInitScript(() => {}) } })
      if (width !== 390) await p.setViewportSize({ width, height: 700 })
      await p.waitForSelector('.ht-grid [data-tile]', { timeout: 20000 })
      const cols = await p.$eval('.ht-wrap', (x) => +x.style.getPropertyValue('--cols'))
      ok(cols === 2, `${width}: two across`, cols)
      const top = await p.evaluate(() => { const r = (s) => document.querySelector(s)?.getBoundingClientRect(); return { add: r('.hm-add'), edit: r('.hm-edit-btn'), big: r('.hm-big'), date: r('.hm-date') } })
      ok(top.add.height >= 40 && top.add.width >= 40 && top.edit.height >= 40 && top.date.bottom <= top.big.top + 2 && top.add.bottom <= top.date.top + 2, `${width}: Add and Edit as round buttons at the top, then the date over a large Home`, top)
      // The tab bar as 3.24.4 made it: Home first with the count of what needs you (Meetings' red dot
      // while this window records is phone-meetings' to check).
      const tabs = await p.$$eval('.tabbar [role="tab"]', (xs) => xs.map((x) => ({ name: x.querySelector('.tab-label')?.textContent.trim(), count: x.querySelector('.badge:not(.rec)')?.textContent.trim() || '' })))
      ok(tabs[0]?.name === 'Home' && /^\d+$/.test(tabs[0].count) && tabs.some((x) => x.name === 'Meetings'), `${width}: the tab bar as 3.24.4 made it: Home first with the count of what needs you`, tabs.slice(0, 5))
      // The owner's checks.
      const l = await looks(p)
      ok(!l.markdown.length, `${width}: a reply's preview on a tile is plain words, never raw Markdown`, l.markdown)
      ok(l.fields.length > 0 && l.fields.every((f) => f.own >= 16 && Math.abs(f.shown - f.around) < 0.6), `${width}: every select and field is 16 px (iOS doesn't zoom), its words the size of those around it`, l.fields)
      ok(!!l.under && l.under.last <= l.under.bar, `${width}: scrolled to the end, the last tile is clear of the tab bar`, l.under)
      ok(!l.pills.length, `${width}: no pill's round ends on anything that wraps onto more lines`, l.pills.slice(0, 5))
      ok(!l.cut.length, `${width}: no title or count cut short by a button beside it`, l.cut)
      // Scrolled, the large Home shrinks into the bar.
      await p.evaluate(() => { document.querySelector('.hm').scrollTop = 200 })
      await until(async () => !!(await p.$('.hm-head.scrolled')), 3000)
      ok(!!(await p.$('.hm-head.scrolled')), `${width}: scrolled, the large Home shrinks into the bar`)
      await p.evaluate(() => { document.querySelector('.hm').scrollTop = 0 })
      await shot(p, `${tag}home-phone-${width}`)
      ok(!errors.filter((e) => !/access control checks/.test(e)).length, `${width}: no page errors`, errors)
      await ctx.close()
    })
  }

  await part('press and hold', async () => {
    const { ctx, p } = await page(b, kit.url, { phone: true })
    await p.waitForSelector('.ht-grid [data-tile="tools"]', { timeout: 20000 })
    await finger(p, '[data-tile="tools"]', [{ down: true }, { wait: 120 }, { up: true }])
    await sleep(700)
    ok(!(await p.$('.ht-wrap.editing')), 'a tap doesn\'t start arranging')
    await finger(p, '[data-tile="tools"]', [{ down: true }, { by: [0, -60] }, { wait: 700 }, { up: true }])
    ok(!(await p.$('.ht-wrap.editing')), 'nor does a finger that moves (it scrolls)')
    await finger(p, '[data-tile="tools"]', [{ down: true }, { wait: 700 }, { up: true }])
    await p.waitForSelector('.ht-wrap.editing', { timeout: 3000 })
    ok(true, 'a press and hold on a tile starts arranging')
    // A finger drags Tools before Now.
    const before = await tilesOf(p)
    await finger(p, '[data-tile="tools"]', [{ down: true }, { by: [0, -10] }, { to: '[data-tile="now"]', dx: 10, dy: 20 }, { wait: 250 }, { up: true }])
    await until(async () => (await tilesOf(p))[0] === 'tools', 5000)
    ok((await tilesOf(p))[0] === 'tools' && !!(await until(async () => (await layout()).tiles[0] === 'tools', 8000)), 'a finger drags Tools to the front, kept for this phone', { before, after: await tilesOf(p) })
    // And its corner: Needs You a row taller.
    const was = (await layout()).size.needs || [2, 2]
    const r = await p.$eval('[data-tile="needs"]', (x) => { const b = x.getBoundingClientRect(); return { w: b.width, h: b.height } })
    await finger(p, '[data-tile="needs"] .ht-rz', [{ down: true }, { by: [0, r.h * 0.7] }, { up: true }])
    ok(!!(await until(async () => ((await layout()).size.needs || [])[1] === was[1] + 1, 8000)), 'a finger on its corner makes it a row taller', (await layout()).size)
    await p.click('.hm-done')
    await ctx.close()
  })

  await part('reduce transparency', async () => {
    const { ctx, p } = await page(b, kit.url, { phone: true, store: { 'cc-appearance': { mode: 'light', theme: 'sky', text: 'm', wallpaper: 'lake', homeTiles: 'glass' }, 'cc-wallpaper': { kind: 'lake', url: 'data:image/png;base64,iVBORw0KGgo=', light: '#9fd3f2', dark: '#2e4f6e', avg: '#4c8fc9' } }, before: (c) => c.addInitScript(() => { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => (/reduced-transparency: reduce/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q)) }) })
    await p.waitForSelector('.ht-grid [data-tile]', { timeout: 20000 })
    const bg = await p.$eval('.ht', (x) => getComputedStyle(x).backgroundColor)
    ok(!(await p.evaluate(() => document.documentElement.dataset.homeTiles)) && !/\/ 0\.|, 0\.\d+\)$/.test(bg), 'with Reduce Transparency, the tiles are solid whatever\'s picked', bg)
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
