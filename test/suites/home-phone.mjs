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
//   onto more lines; no title or count cut short by a button beside it, nor a tile's name broken inside
//   a word. An empty tile of two rows is one row, its whole size again while arranging.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, shot, phoneFaults, spills, TEST, ROOT } from '../lib/harness.mjs'

const { ok, done } = checks('home-phone')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
// (A computer's name as people give it, long enough not to fit beside a card's kind at 320 px, the
// same on every machine rather than the one the tests run on.)
const NAME = 'Alexandra\'s MacBook Pro'
const kit = await startKit('home-phone', { config: { home: { on: true } }, env: () => ({ BRIDGE_COMPUTER_NAME: NAME }) })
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
    const around = bar ? px(bar.querySelector('.hm-cat') || bar) : px(s.closest('.hm-pick, form, label, .ht-b') || s.parentElement)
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
      const top = await p.evaluate(() => { const r = (s) => document.querySelector(s)?.getBoundingClientRect(); return { add: r('.hm-add'), edit: r('.hm-menu-btn'), big: r('.hm-big'), date: r('.hm-date') } })
      ok(top.add.height >= 40 && top.add.width >= 40 && top.edit.height >= 40 && top.date.bottom <= top.big.top + 2 && top.add.bottom <= top.date.top + 2, `${width}: Add and ⋯ (Edit Home, See Everything) as round buttons at the top, then the date over a large Home`, top)
      // The bar over the tiles (#505's): its six categories in one calm box, two rows of three, and
      // each of them and the bar's button and menu a whole 44 px, none past the screen's edge.
      const hbar = await p.evaluate(() => [...document.querySelectorAll('.hm-bar :is(.hm-cat, .btn, select)')].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return { t: e.innerText.trim().slice(0, 16), h: Math.round(r.height), l: Math.round(r.left), r: Math.round(r.right) } }))
      ok(hbar.filter((x) => x.t && ['All', 'Agents', 'Meetings', 'Studio', 'Tools', 'Devices'].includes(x.t)).length === 6 && hbar.every((x) => x.h >= 44 && x.l >= 0 && x.r <= width), `${width}: the bar's categories and its menu each a whole 44 px, all on the screen`, hbar)
      // The tab bar: Home first with the count of what needs you (Meetings' red dot while this window
      // records is phone-meetings' to check).
      const tabs = await p.$$eval('.tabbar [role="tab"]', (xs) => xs.map((x) => ({ name: x.querySelector('.tab-label')?.textContent.trim(), count: x.querySelector('.badge:not(.rec)')?.textContent.trim() || '' })))
      ok(tabs.map((x) => x.name).join('|') === 'Home|Chief|Agents|Meetings|More' && /^\d+$/.test(tabs[0].count), `${width}: the tab bar: Home first with the count of what needs you, then Chief, Agents, Meetings and More`, tabs)
      // The owner's checks.
      const l = await looks(p)
      ok(!l.markdown.length, `${width}: a reply's preview on a tile is plain words, never raw Markdown`, l.markdown)
      ok(l.fields.length > 0 && l.fields.every((f) => f.own >= 16 && Math.abs(f.shown - f.around) < 0.6), `${width}: every select and field is 16 px (iOS doesn't zoom), its words the size of those around it`, l.fields)
      ok(!!l.under && l.under.last <= l.under.bar, `${width}: scrolled to the end, the last tile is clear of the tab bar`, l.under)
      ok(!l.pills.length, `${width}: no pill's round ends on anything that wraps onto more lines`, l.pills.slice(0, 5))
      ok(!l.cut.length, `${width}: no title or count cut short by a button beside it`, l.cut)
      // A tile's name breaks between its words, never inside one (Agents as "Agen" over "ts").
      const split = await p.evaluate(() => {
        const out = []
        for (const n of document.querySelectorAll('.hm .ht-grid .ht-n')) {
          if (!n.offsetParent) continue
          const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT)
          for (let x = w.nextNode(); x; x = w.nextNode()) {
            for (const m of x.data.matchAll(/\S+/g)) {
              const r = document.createRange()
              r.setStart(x, m.index)
              r.setEnd(x, m.index + m[0].length)
              if (new Set([...r.getClientRects()].map((c) => Math.round(c.top))).size > 1) out.push(m[0])
            }
          }
        }
        return out
      })
      const named = await p.$$eval('.hm .ht-grid .ht-n', (xs) => xs.map((x) => x.textContent.trim()))
      ok(named.includes('Agents') && !split.length, `${width}: a tile's name breaks between its words, never inside one`, { split, named })
      // Scrolled, the large Home shrinks into the bar.
      await p.evaluate(() => { document.querySelector('.hm').scrollTop = 200 })
      await until(async () => !!(await p.$('.hm-head.scrolled')), 3000)
      ok(!!(await p.$('.hm-head.scrolled')), `${width}: scrolled, the large Home shrinks into the bar`)
      await p.evaluate(() => { document.querySelector('.hm').scrollTop = 0 })
      await until(async () => !(await p.$('.hm-head.scrolled')), 3000)
      await sleep(180)
      await shot(p, `${tag}home-phone-${width}`)
      ok(!errors.filter((e) => !/access control checks/.test(e)).length, `${width}: no page errors`, errors)
      await ctx.close()
    })
  }

  // The bar in every language at 320 px (3.28.0's packs): each category's name whole inside its third
  // of the bar, none past it, off the screen or cut short, each a whole 44 px. Where a name doesn't
  // fit beside its icon (Spanish's Herramientas, Japanese's エージェント), the bar goes without its
  // icons; English, which fits, keeps them.
  await part('every language at 320 px', async () => {
    const langs = ['en', ...fs.readdirSync(path.join(ROOT, 'src', 'i18n')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5))]
    const bad = {}
    const icons = {}
    for (const l of langs) {
      const { ctx, p } = await page(b, kit.url, { phone: true, store: { 'cc-lang': l } })
      await p.setViewportSize({ width: 320, height: 700 })
      await p.waitForSelector('.hm-bar .hm-cat', { timeout: 20000 })
      await p.evaluate(() => document.fonts.ready)
      const look = async () => ({ spill: await spills(p, '.hm-cats'), faults: await phoneFaults(p, '.hm-cats'), small: await p.$$eval('.hm-cats .hm-cat', (xs) => xs.map((x) => [x.innerText.trim(), Math.round(x.getBoundingClientRect().height)]).filter(([, h]) => h < 44)) })
      const seen = (await until(async () => { const x = await look(); return !x.spill.length && !Object.keys(x.faults).length && !x.small.length && x }, 3000, 150)) || await look()
      if (seen.spill.length || Object.keys(seen.faults).length || seen.small.length) bad[l] = seen
      icons[l] = await p.$$eval('.hm-cats .hm-cat .icon', (xs) => xs.filter((x) => x.getClientRects().length).length)
      await ctx.close()
    }
    ok(!Object.keys(bad).length, '320 px, in every language: each category\'s name whole in its third of the bar, none past it or cut short, each a whole 44 px', bad)
    ok(icons.en === 6, '320 px in English: the six keep their icons, as they fit beside them', icons)
  })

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

  await part('an empty tile', async () => {
    // A tile of two rows with nothing in it (Your To-dos, with no meeting's to-dos) is one row on a
    // phone, saying so, instead of a tall empty card; arranging Home, it has its whole size again.
    await kit.api('/home-layout', { for: 'phone', tiles: ['now', 'needs', 'todos', 'tools'] })
    const { ctx, p } = await page(b, kit.url, { phone: true })
    await p.waitForSelector('.ht-grid [data-tile="todos"] .ht-none', { timeout: 20000 })
    const size = () => p.$eval('[data-tile="todos"]', (x) => {
      const r = x.getBoundingClientRect()
      const said = x.querySelector('.ht-none')?.getBoundingClientRect()
      const body = x.querySelector('.ht-b')
      return { h: Math.round(r.height), rh: parseFloat(x.closest('.ht-wrap').style.getPropertyValue('--rh')), text: body.innerText.trim(), inside: !!said && said.bottom <= r.bottom, whole: body.scrollHeight <= body.clientHeight + 1 }
    })
    const small = await size()
    ok(small.h <= small.rh + 1 && /Nothing to do/.test(small.text) && small.inside && small.whole, 'an empty two-row tile is one row on a phone, saying what it is, whole', small)
    await p.locator('.hm-menu-btn').tap()
    await p.locator('.hm-acts .menu-item', { hasText: 'Edit Home' }).tap()
    await p.waitForSelector('.ht-wrap.editing', { timeout: 3000 })
    const big = await size()
    ok(big.h >= 2 * big.rh, 'arranging Home, it has its whole size again', big)
    await p.click('.hm-done')
    await ctx.close()
  })

  await part('phone scrolling', async () => {
    // Give the phone a second Needs You item (so Needs You overflows its tile body) and a full
    // multi-screen tile grid so scrolling spans several screens at both 390 and 320 px.
    await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Build', newSpace: 'shop', prompt: 'ask run migrations' })
    await until(async () => (await kit.api('/home')).items.filter((i) => i.group === 'needs').length >= 2, 40000)
    await kit.api('/home-layout', { for: 'phone', tiles: ['now', 'needs', 'ready', 'start', 'chief', 'todos', 'issues', 'usage', 'agents', 'meetings', 'tools', 'studio'] })

    for (const width of [390, 320]) {
      const { ctx, p, errors } = await page(b, kit.url, { phone: true })
      if (width !== 390) await p.setViewportSize({ width, height: 700 })
      await p.waitForSelector('.ht-grid [data-tile="studio"]', { timeout: 20000 })
      await sleep(300)

      const init = await p.evaluate(() => {
        const hm = document.querySelector('.hm')
        const bar = document.querySelector('.hm-bar-top')
        const grid = document.querySelector('.ht-grid')
        const needsB = document.querySelector('[data-tile="needs"] .ht-b')
        const bodies = [...document.querySelectorAll('.hm .ht-b')]
        return {
          clientH: hm.clientHeight,
          scrollH: hm.scrollHeight,
          scrollW: hm.scrollWidth,
          clientW: hm.clientWidth,
          barH: Math.round(bar.getBoundingClientRect().height),
          gridTop: Math.round(grid.getBoundingClientRect().top),
          needsOverflow: needsB ? needsB.scrollHeight - needsB.clientHeight : 0,
          allChain: bodies.length > 0 && bodies.every((x) => getComputedStyle(x).overscrollBehaviorY === 'auto'),
        }
      })
      const maxScroll = init.scrollH - init.clientH
      ok(init.scrollH > init.clientH * 2 && init.scrollW <= init.clientW + 1 && init.needsOverflow > 20 && init.allChain,
        `${width}: Home spans multiple screens, never scrolls sideways, and tile bodies allow scroll chaining`, init)

      // Smooth incremental scroll down across the sticky-header transition and back to top:
      // scrollTop must never snap back, scrollHeight and header height must stay constant, and
      // grid content must not jump.
      const mid = Math.round(maxScroll / 2)
      const targets = [0, 10, 20, 30, 40, 44, 52, 62, 80, 120, 200, mid, maxScroll, 200, 80, 60, 44, 40, 30, 20, 10, 0]
      const badSteps = []
      let sawScrolledOn = false
      let sawScrolledOff = false
      for (let idx = 0; idx < targets.length; idx++) {
        const target = targets[idx]
        await p.evaluate((y) => { document.querySelector('.hm').scrollTop = y }, target)
        await sleep(35)
        const s = await p.evaluate(() => {
          const hm = document.querySelector('.hm')
          const bar = document.querySelector('.hm-bar-top')
          const head = document.querySelector('.hm-head')
          const grid = document.querySelector('.ht-grid')
          const hmR = hm.getBoundingClientRect()
          const barR = bar.getBoundingClientRect()
          const mini = document.querySelector('.hm-mini')
          const big = document.querySelector('.hm-big')
          return {
            actual: Math.round(hm.scrollTop),
            scrollH: hm.scrollHeight,
            barTopRel: Math.round(barR.top - hmR.top),
            barH: Math.round(barR.height),
            gridTop: Math.round(grid.getBoundingClientRect().top),
            scrolled: head.classList.contains('scrolled') && bar.classList.contains('scrolled'),
            bothShown: mini && big && bar.classList.contains('scrolled') && !head.classList.contains('scrolled'),
          }
        })
        if (target >= 62 && s.scrolled) sawScrolledOn = true
        if (idx > 10 && target <= 40 && !s.scrolled) sawScrolledOff = true
        const drift = Math.abs(s.actual - target)
        const jump = Math.abs((s.gridTop + s.actual) - init.gridTop)
        const hShift = Math.abs(s.scrollH - init.scrollH)
        const barBad = Math.abs(s.barTopRel) > 1 || Math.abs(s.barH - init.barH) > 1
        if (drift > 2 || jump > 2 || hShift > 1 || barBad || s.bothShown) badSteps.push({ target, ...s, drift, jump, hShift })
      }
      ok(!badSteps.length && sawScrolledOn && sawScrolledOff,
        `${width}: scrolling across sticky header transition (on and off) never traps, bounces or shifts layout`, { badSteps: badSteps.slice(0, 5), sawScrolledOn, sawScrolledOff })

      // Touch/pointer gestures starting directly ON a tile must cancel long-press and never trip Edit Home:
      // (a) releasing outside .ht-grid (e.g. finger drifting onto the sticky bar), (b) scrolling while finger is down.
      await p.evaluate(() => {
        const tile = document.querySelector('[data-tile="now"]')
        const bar = document.querySelector('.hm-bar-top')
        const tr = tile.getBoundingClientRect()
        const br = bar.getBoundingClientRect()
        tile.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 11, pointerType: 'touch', isPrimary: true, clientX: tr.left + 20, clientY: tr.top + 8, button: 0, buttons: 1 }))
        bar.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerId: 11, pointerType: 'touch', isPrimary: true, clientX: tr.left + 20, clientY: br.bottom - 2, button: 0, buttons: 1 }))
        bar.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 11, pointerType: 'touch', isPrimary: true, clientX: tr.left + 20, clientY: br.bottom - 2, button: 0, buttons: 0 }))
      })
      await sleep(620)
      const editAfterOutsideUp = !!(await p.$('.ht-wrap.editing'))
      await p.evaluate(() => {
        const tile = document.querySelector('[data-tile="now"]')
        const hm = document.querySelector('.hm')
        const tr = tile.getBoundingClientRect()
        tile.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 12, pointerType: 'touch', isPrimary: true, clientX: tr.left + 30, clientY: tr.top + 30, button: 0, buttons: 1 }))
        hm.scrollTop = 80
      })
      await sleep(620)
      const editAfterScroll = !!(await p.$('.ht-wrap.editing'))
      await p.evaluate(() => {
        const tile = document.querySelector('[data-tile="now"]')
        const tr = tile.getBoundingClientRect()
        tile.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 12, pointerType: 'touch', isPrimary: true, clientX: tr.left + 30, clientY: tr.top + 30, button: 0, buttons: 0 }))
        document.querySelector('.hm').scrollTop = 0
      })
      ok(!editAfterOutsideUp && !editAfterScroll, `${width}: finger releasing outside grid or scrolling on a tile cancels hold without entering Edit Home`, { editAfterOutsideUp, editAfterScroll })

      if (which === 'chromium') {
        const cdp = await ctx.newCDPSession(p)
        const touchDrag = async (x1, y1, x2, y2, steps = 12, stepMs = 16) => {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: Math.round(x1), y: Math.round(y1) }] })
          for (let i = 1; i <= steps; i++) {
            const x = Math.round(x1 + ((x2 - x1) * i) / steps)
            const y = Math.round(y1 + ((y2 - y1) * i) / steps)
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] })
            await sleep(stepMs)
          }
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
          await sleep(180)
        }
        // Slow continuous touch drag down from scrollTop=0 starting directly ON the Now tile across header transition.
        await p.evaluate(() => { document.querySelector('.hm').scrollTop = 0 })
        await sleep(100)
        const nowR = await p.$eval('[data-tile="now"]', (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } })
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: nowR.x, y: nowR.y }] })
        const dragTrace = []
        for (let i = 1; i <= 16; i++) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: nowR.x, y: nowR.y - i * 8 }] })
          await sleep(20)
          dragTrace.push(await p.evaluate(() => Math.round(document.querySelector('.hm').scrollTop)))
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await sleep(200)
        const afterSlow = await p.evaluate(() => ({ st: Math.round(document.querySelector('.hm').scrollTop), scrolled: document.querySelector('.hm-head').classList.contains('scrolled'), editing: !!document.querySelector('.ht-wrap.editing') }))
        const monotonic = dragTrace.every((v, i) => i === 0 || v >= dragTrace[i - 1])
        ok(monotonic && afterSlow.st >= 90 && afterSlow.scrolled && !afterSlow.editing,
          `${width}: slow touch drag on a tile scrolls smoothly past sticky header without bouncing or entering Edit Home`, { dragTrace, afterSlow })

        // Real touch swipes directly on the overflowing Needs You tile chain cleanly to Home (both up and down).
        const centerNeeds = () => p.evaluate(() => {
          const hm = document.querySelector('.hm')
          const needs = document.querySelector('[data-tile="needs"]')
          const hr = hm.getBoundingClientRect()
          const nr = needs.getBoundingClientRect()
          hm.scrollTop += Math.round((nr.top - hr.top) - (hm.clientHeight - nr.height) / 2)
          needs.querySelector('.ht-b').scrollTop = 0
        })
        await centerNeeds()
        await sleep(120)
        const hmStart = await p.evaluate(() => Math.round(document.querySelector('.hm').scrollTop))
        for (let k = 0; k < 4; k++) {
          const r = await p.$eval('[data-tile="needs"] .ht-b', (el) => { const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, top: b.top, bottom: b.bottom } })
          const vp = await p.evaluate(() => { const h = document.querySelector('.hm').getBoundingClientRect(); return { top: h.top + 60, bottom: h.bottom - 10 } })
          if (r.top < vp.top || r.bottom > vp.bottom) break
          await touchDrag(r.x, Math.min(r.bottom - 16, r.y + 45), r.x, Math.max(vp.top, r.y - 120))
        }
        const hmAfterUp = await p.evaluate(() => ({ st: Math.round(document.querySelector('.hm').scrollTop), editing: !!document.querySelector('.ht-wrap.editing') }))
        // Now swipe DOWN directly on Needs You while its inner scrollTop is 0: Home must scroll UP immediately.
        await centerNeeds()
        await sleep(120)
        const hmBeforeDown = await p.evaluate(() => Math.round(document.querySelector('.hm').scrollTop))
        const nr2 = await p.$eval('[data-tile="needs"] .ht-b', (el) => { const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })
        await touchDrag(nr2.x, nr2.y - 30, nr2.x, nr2.y + 150)
        const hmAfterDown = await p.evaluate(() => ({ st: Math.round(document.querySelector('.hm').scrollTop), editing: !!document.querySelector('.ht-wrap.editing') }))
        ok(hmAfterUp.st > hmStart + 80 && !hmAfterUp.editing && hmAfterDown.st < hmBeforeDown - 80 && !hmAfterDown.editing,
          `${width}: touch swipes on overflowing Needs You tile chain to Home both down and up without sticking`, { hmStart, hmAfterUp, hmBeforeDown, hmAfterDown })

        // Continuous touch swipes from top all the way to bottom and back to top.
        await p.evaluate(() => { document.querySelector('.hm').scrollTop = 0 })
        await sleep(100)
        const midX = Math.round(width / 2)
        for (let k = 0; k < 12; k++) {
          const atBottom = await p.evaluate(() => { const h = document.querySelector('.hm'); return h.scrollTop >= h.scrollHeight - h.clientHeight - 4 })
          if (atBottom) break
          await touchDrag(midX, 560, midX, 160, 8, 12)
        }
        const reachedBottom = await p.evaluate(() => { const h = document.querySelector('.hm'); return { st: Math.round(h.scrollTop), max: Math.round(h.scrollHeight - h.clientHeight), editing: !!document.querySelector('.ht-wrap.editing') } })
        for (let k = 0; k < 12; k++) {
          const atTop = await p.evaluate(() => document.querySelector('.hm').scrollTop <= 4)
          if (atTop) break
          await touchDrag(midX, 180, midX, 580, 8, 12)
        }
        const backAtTop = await p.evaluate(() => ({ st: Math.round(document.querySelector('.hm').scrollTop), scrolled: document.querySelector('.hm-head').classList.contains('scrolled'), editing: !!document.querySelector('.ht-wrap.editing') }))
        ok(reachedBottom.st >= reachedBottom.max - 20 && !reachedBottom.editing && backAtTop.st <= 4 && !backAtTop.scrolled && !backAtTop.editing,
          `${width}: continuous touch swipes reach the bottom and return cleanly to the top`, { reachedBottom, backAtTop })
      }

      await p.evaluate(() => { document.querySelector('.hm').scrollTop = 300 })
      await sleep(100)
      const f = await phoneFaults(p, '.hm')
      ok(!Object.keys(f).length, `${width}: no phone layout faults while scrolled`, f)
      // A card's computer said whole (a phone has no pointer to show its title): on a line of its own
      // under the card's kind when there's no room beside it, never ending in "…".
      const chips = await p.$$eval('.hm .ny-top > .ny-device', (l) => l.filter((e) => e.offsetParent).map((e) => { const top = e.parentElement.firstElementChild.getBoundingClientRect(); const r = e.getBoundingClientRect(); return { text: e.textContent.trim(), cut: e.scrollWidth > e.clientWidth + 1, under: r.top >= top.bottom - 1 } }))
      ok(chips.length > 0 && chips.every((c) => !c.cut && c.text.includes(NAME)) && (width > 320 || chips.some((c) => c.under)), `${width}: each card's computer is said whole, under its kind where there's no room beside it`, chips)
      await p.locator('.hm .ny-top > .ny-device').first().evaluate((e) => e.closest('.ny-item').scrollIntoView({ block: 'center' })).catch(() => {})
      await shot(p, `${tag}home-phone-${width}-card`)
      ok(!errors.filter((e) => !/access control checks/.test(e)).length, `${width}: no page errors during phone scrolling`, errors)
      await ctx.close()
    }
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
