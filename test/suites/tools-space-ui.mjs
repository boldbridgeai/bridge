// What's Using Space's Recommendations (src/components/tools/SpaceRecs.jsx) in the browser named by
// BRIDGE_TEST_BROWSER, in this computer's own app window (light and dark: appKeysFor, its requests
// carrying the window's proof), a plain browser tab, and a phone paired through the relay stand-in
// (relay/web's own page, 390 px, light and dark), on the kit's own made-up home folder with stand-ins
// for Spotlight, Docker and the Trash (stand-ins/mdls.cjs, mdfind.cjs, docker.cjs, trash.cjs: into a
// folder in the kit's home), and a made-up disk.
//   It opens at Recommendations and looks by itself: what comes back by itself (ticked), what to look
//   at first (Docker's said with its command, not ticked), apps not opened in 6 months with their
//   leftovers; how much can go and how much comes back by itself; each one's paths a click away;
//   Downloads not looked in until Look in Downloads (on a Mac: macOS asks first), then its old disk
//   images and second copies. Move to Trash: nothing moves until its OK, which lists every path of
//   every one ticked and names the computer; Cancel moves nothing; OK moves exactly those, to the
//   Trash (never deleted), says how much and that emptying the Trash gives the room back, and they
//   come off the list. Home's Tools tile then says how much came back.
//   On Linux and Windows (no Xcode, no Applications to look at, and nobody asks about Downloads):
//   what comes back by itself is npm's and Cargo's, Downloads' old disk images and second copies are
//   there from the start, and the move is npm's cache and the old disk image.
//   Who may: in a browser tab, Move to Trash is off, saying where it works, and the computer refuses
//   it (the tab's cookie, a program's key, the key with a relay header made up); Look in Downloads
//   from a program isn't done. On the paired phone: the computer's look, the OK naming the computer
//   and saying it isn't this device, the move done on the computer, and every window there saying
//   which phone did it; nothing wider than the screen.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startRelay, checks, until, sleep, browser, page, shot as shotNow, phoneFaults, phoneNotes, phoneSaw, rawFetch, appKeysFor, asWindow, TEST, tapPlace } from '../lib/harness.mjs'

const { ok, skip, done } = checks('tools-space-ui')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const IS_MAC = process.platform === 'darwin'
const DAY = 864e5
const iso = (d) => new Date(Date.now() - d * DAY).toISOString()
const program = (bin, n, file) => { const js = path.join(bin, `${n}.cjs`); fs.copyFileSync(file, js); return js }
const TB = 1e9
let trashDir = null
// The relay stand-in a phone pairs through, and this computer's app window's keys (WINDOW).
const relay = await startRelay('tools-space-ui')
let WINDOW = null
const kit = await startKit('tools-space-ui', {
  config: { home: { on: true } },
  env: ({ bin, home, data }) => {
    trashDir = path.join(home, '.Trash')
    fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile))
    const keys = appKeysFor(bin)
    WINDOW = keys.window
    fs.writeFileSync(path.join(bin, 'mdls.json'), JSON.stringify({ 'Old Editor.app': { id: 'com.example.oldeditor', added: iso(700), used: iso(365) }, 'Daily.app': { id: 'com.example.daily', added: iso(500), used: iso(6) } }))
    return {
      BRIDGE_SPACE_MIN: '100000', BRIDGE_TOOLS_STATFS: JSON.stringify({ total: 994 * TB, free: 61 * TB }),
      BRIDGE_MDLS: program(bin, 'mdls', path.join(TEST, 'stand-ins', 'mdls.cjs')), BRIDGE_TEST_MDLS: path.join(bin, 'mdls.json'),
      BRIDGE_DOCKER: program(bin, 'docker', path.join(TEST, 'stand-ins', 'docker.cjs')), BRIDGE_TEST_DOCKER: path.join(TEST, 'fixtures', 'machine', 'docker-df.txt'),
      BRIDGE_TRASH: program(bin, 'trash', path.join(TEST, 'stand-ins', 'trash.cjs')), BRIDGE_TEST_TRASH_DIR: trashDir, BRIDGE_TEST_TRASH_LOG: path.join(bin, 'trash.log'),
      BRIDGE_MDFIND: program(bin, 'mdfind', path.join(TEST, 'stand-ins', 'mdfind.cjs')), BRIDGE_TEST_WINDOW_FILE: keys.file, BRIDGE_COMPUTER_NAME: 'Studio Mac',
    }
  },
})
const H = (...p) => path.join(kit.home, ...p)
const W = (rel, bytes, daysAgo = 0) => { const f = H(rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.alloc(bytes, 3)); if (daysAgo) { const t = new Date(Date.now() - daysAgo * DAY); fs.utimesSync(f, t, t) } }
const KB = 1000
W('Library/Developer/Xcode/DerivedData/Shop-abcdef/Build/Products/Shop.app.o', 2400 * KB)
W('Library/Developer/Xcode/DerivedData/Widgets-ghijkl/Index.noindex/store', 900 * KB)
W('.npm/_cacache/content-v2/sha512/aa/blob', 1300 * KB)
W('.cargo/registry/cache/index/serde.crate', 600 * KB)
W('.cargo/bin/cargo', 400 * KB)
W('Downloads/Old Installer.dmg', 1600 * KB, 140)
W('Downloads/Report.pdf', 1100 * KB)
W('Downloads/Report (1).pdf', 1100 * KB)
const APPS = path.join(kit.dir, 'Applications')
for (const [n, b] of [['Old Editor', 1800 * KB], ['Daily', 900 * KB]]) { const f = path.join(APPS, `${n}.app`, 'Contents', 'MacOS', n); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.alloc(b, 1)) }
W('Library/Application Support/com.example.oldeditor/state.db', 500 * KB)
W('Library/Preferences/com.example.oldeditor.plist', 4 * KB)
const trashed = () => { try { return fs.readFileSync(path.join(kit.bin, 'trash.log'), 'utf8').trim().split('\n').filter(Boolean) } catch { return [] } }

const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const shot = async (p, name) => {
  await p.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.effect?.getComputedTiming?.().iterations !== Infinity).map((x) => x.finished.catch(() => {})))).catch(() => {})
  return shotNow(p, name)
}
const toTools = async (p) => { await p.locator('.rail-nav-btn', { hasText: 'Tools' }).click(); await p.waitForSelector('.tl-page .tl-tile', { timeout: 15000 }) }
const openSpace = async (root) => { await root.locator('.tl-tile[data-tool="space"]').click(); const d = root.locator('.tl-screen[data-tool="space"]'); await d.locator('.tl-recs[data-state="done"]').waitFor({ timeout: 20000 }); return d }
const ids = (d, sel = '.tl-recs-list > li') => d.locator(sel).evaluateAll((l) => l.map((e) => e.dataset.rec))
const group = (d, label) => d.locator(`.tl-recs-group[aria-label="${label}"]`)

try {
  await kit.api('/setup', { name: 'Tester' })
  const computer = (await kit.api('/tools/screen/space-recs')).computer || 'this computer'

  // This computer's own app window.
  const win = (ctx) => asWindow(ctx, WINDOW)
  const { p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky', before: win })
  await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })

  await part('it opens at Recommendations, and looks', async () => {
    await toTools(p)
    const d = await openSpace(p)
    ok(await d.getAttribute('data-tab') === 'recs', 'What\'s Using Space opens at its Recommendations')
    const back = await ids(group(d, 'Comes back by itself'), 'li[data-rec]')
    const first = await ids(group(d, 'Look first'), 'li[data-rec]')
    const apps = await ids(group(d, 'Apps not opened in 6 months'), 'li[data-rec]')
    // (Xcode's build files and apps are a Mac's; elsewhere Downloads is looked in from the start.)
    const regrow = IS_MAC ? 'xcode,npm,cargo' : 'npm,cargo'
    ok(back.join() === regrow && first.includes('docker') && (IS_MAC ? apps.length === 1 && apps[0].endsWith('/Old Editor.app') : !apps.length && first.includes('disk-images') && first.includes('duplicates')), 'what comes back by itself (biggest first), what to look at first, and (on a Mac) the app not opened in 6 months, not the one used last week', { back, first, apps })
    const ticked = await d.locator('.tl-recs-list input[type="checkbox"]:checked').evaluateAll((l) => l.map((e) => e.closest('li').dataset.rec))
    ok(ticked.join() === regrow, 'what comes back by itself is ticked to start with; nothing to look at first is', ticked)
    const docker = d.locator('li[data-rec="docker"]')
    ok(!(await docker.locator('input').count()) && /docker system prune/.test(await docker.innerText()) && await docker.locator('button', { hasText: 'Copy' }).count() === 1, 'Docker\'s: said with its command to copy, nothing to tick (Docker frees its own)', await docker.innerText())
    const tip = await d.locator('.tl-tip').innerText()
    ok(/[\d.]+ MB can go/.test(tip) && /[\d.]+ MB of it comes back by itself/.test(tip), 'how much can go, and how much of it comes back by itself', tip)
    const one = IS_MAC ? 'xcode' : 'npm'
    const said = await d.locator(`li[data-rec="${one}"]`).innerText()
    ok((IS_MAC ? /Xcode's build files\s*Made again on the next build · 2 projects/ : /npm's cache\s*Downloaded again when a project needs it/).test(said), 'each says what it is and whether it comes back', said)
    if (IS_MAC) {
      ok(/Last opened .* · with 2 files it left in Library/.test(await d.locator('li[data-rec$="/Old Editor.app"]').innerText()), 'an app: when it was last opened, and the files it left', await d.locator('li[data-rec$="/Old Editor.app"]').innerText())
      ok(/macOS asks before Bridge AI looks there/.test(await d.locator('[data-skip="downloads"]').innerText()), 'Downloads: not looked in, and said why, with Look in Downloads')
    } else skip('Downloads left alone until asked', 'only a Mac asks')
    await d.locator(`li[data-rec="${one}"] .tl-rec-more`).click()
    const shown = await d.locator(`li[data-rec="${one}"] .tl-paths code`).allInnerTexts()
    ok(shown.join() === (IS_MAC ? '~/Library/Developer/Xcode/DerivedData/Shop-abcdef,~/Library/Developer/Xcode/DerivedData/Widgets-ghijkl' : '~/.npm/_cacache'), 'what goes, a click away: each path', shown)
    ok(/To the Trash after your OK, never deleted outright/.test(await d.locator('.modal-foot').innerText()), 'the footer says how things go')
    await shot(p, `${tag}tools-space-recs`)
    if (IS_MAC) {
      await d.locator('[data-skip="downloads"] .link-btn', { hasText: 'Look in Downloads' }).click()
      await until(async () => (await d.locator('li[data-rec="disk-images"]').count()) > 0, 15000, 200)
      ok(await d.locator('li[data-rec="disk-images"]').count() === 1 && await d.locator('li[data-rec="duplicates"]').count() === 1 && !(await d.locator('[data-skip="downloads"]').count()), 'Look in Downloads: macOS asks (on the computer), then its old disk images and second copies, not ticked')
    }
    ok(!errors.length, 'no page errors', errors)
  })

  await part('Move to Trash: every path shown, then moved', async () => {
    const d = p.locator('.tl-screen[data-tool="space"]')
    await d.locator('li[data-rec="cargo"] input').uncheck()
    if (IS_MAC) await d.locator('li[data-rec$="/Old Editor.app"] input').check()
    else await d.locator('li[data-rec="disk-images"] input').check()
    const btn = d.locator('.modal-foot .btn.primary')
    ok(/^Move to Trash \([\d.]+ MB\)$/.test(await btn.innerText()), 'Move to Trash says how much', await btn.innerText())
    await btn.click()
    const c = d.locator('.tl-confirm')
    await c.waitFor({ timeout: 3000 })
    const want = IS_MAC ? ['xcode', 'npm', 'apps'] : ['npm', 'disk-images']
    const listed = await c.locator('.tl-confirm-list code').allInnerTexts()
    const expect = (await kit.api('/tools/screen/space-recs')).kept[0].items.filter((x) => want.includes(x.id) || want.includes(x.kind)).flatMap((x) => x.paths.map((q) => q.p))
    ok(listed.length === expect.length && expect.every((x) => listed.includes(x)) && !listed.some((x) => /cargo/.test(x)), 'the OK lists every path of every one ticked, and nothing else', { listed, expect })
    ok(new RegExp(`Move these ${want.length} to the Trash on ${computer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\?`).test(await c.locator('h4').innerText()) && new RegExp(`, ${expect.length} paths, each listed below\\. Nothing is deleted`).test(await c.innerText()), 'it names the computer, how many paths, and says nothing is deleted', await c.locator('h4').innerText())
    await shot(p, `${tag}tools-space-confirm`)
    await c.locator('.ghost-btn', { hasText: 'Cancel' }).click()
    ok(!trashed().length && fs.existsSync(H('.npm/_cacache')), 'Cancel: nothing moved')
    await btn.click()
    await d.locator('.tl-confirm .btn.danger').click()
    await d.locator('.tl-done').waitFor({ timeout: 10000 })
    const said = await d.locator('.tl-done').innerText()
    ok(new RegExp('[\\d.]+ MB moved to the Trash on ').test(said) && /Empty the Trash to get the room back/.test(said), 'it says how much went, and that emptying the Trash gives the room back', said)
    const moved = trashed()
    ok(moved.length === expect.length && !fs.existsSync(H('.npm/_cacache')) && (IS_MAC ? !fs.existsSync(H('Library/Developer/Xcode/DerivedData/Shop-abcdef')) : !fs.existsSync(H('Downloads/Old Installer.dmg')) && fs.existsSync(H('Library/Developer/Xcode/DerivedData/Shop-abcdef'))) && fs.existsSync(H('.cargo/registry/cache')) && fs.existsSync(H('.cargo/bin/cargo')) && fs.readdirSync(trashDir).includes('_cacache'), 'exactly those moved, to the Trash (the kit\'s own); what wasn\'t ticked stays', moved)
    const left = await ids(d)
    ok(!left.includes('xcode') && !left.includes('npm') && (IS_MAC || !left.includes('disk-images')) && left.includes('cargo'), 'and they come off the list', left)
    await shot(p, `${tag}tools-space-moved`)
    await d.locator('.modal-head button[aria-label="Close"]').click()
  })

  await part('Home says how much came back', async () => {
    const cat = await kit.api('/tools')
    ok(cat.freed?.bytes > 0 && cat.freed.n >= (IS_MAC ? 3 : 2), 'the tools say what came back this month', cat.freed)
    await p.locator('.rail-nav-btn', { hasText: 'Home' }).click()
    const line = p.locator('[data-tile="tools"]')
    ok(await until(async () => /MB back this month with What's Using Space/.test(await line.innerText().catch(() => '')), 10000, 250), 'Home\'s Tools tile: how much came back this month', await line.innerText().catch(() => ''))
    await shot(p, `${tag}tools-space-home`)
  })

  await part('dark', async () => {
    const dk = await page(b, kit.url, { mode: 'dark', theme: 'sky', before: win })
    await dk.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await toTools(dk.p)
    const d = await openSpace(dk.p)
    await d.locator('li[data-rec="cargo"] .tl-rec-more').click()
    ok(!/255, 255, 255/.test(await d.evaluate((e) => getComputedStyle(e).backgroundColor)), 'dark')
    await shot(dk.p, `${tag}tools-space-recs-dark`)
    await d.locator('.modal-foot .btn.primary').click()
    await d.locator('.tl-confirm').waitFor({ timeout: 3000 })
    await shot(dk.p, `${tag}tools-space-confirm-dark`)
    await d.locator('.tl-confirm .ghost-btn').click()
    ok(!dk.errors.length, 'no page errors in dark', dk.errors)
    await dk.ctx.close()
  })

  // ---------- A browser tab here: it sees, and is told where to move them from ----------
  await part('in a browser tab: Move to Trash is the window\'s and the phone\'s', async () => {
    const tab = await page(b, kit.url, { mode: 'light', theme: 'sky' })
    await tab.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await toTools(tab.p)
    const d = await openSpace(tab.p)
    ok(await d.locator('.modal-foot .btn.primary').isDisabled() && /Move to Trash works in this computer's own Bridge AI window, or on your phone/.test(await d.locator('[data-why="person"]').innerText()), 'in a browser tab: what\'s there is shown, Move to Trash is off, and it says where it works')
    await shot(tab.p, `${tag}tools-space-tab`)
    await tab.ctx.close()
  })

  // ---------- On a phone paired through the relay, for the computer it shows ----------
  await until(async () => (await kit.api('/relay')).online, 20000)
  const phonePage = async (mode) => {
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
    // (Kept once paired, as a phone you keep: what a phone may do waits for that.)
    const dev = await until(async () => (await kit.api('/relay')).devices.find((x) => !before.has(x.id) && x.kind !== 'computer'), 15000, 200)
    if (dev) await until(() => kit.api(`/relay/devices/${dev.id}/keep`, {}).then(() => true, () => false), 10000, 200)
    const fr = frame()
    const pic = async (name) => { await fr.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.effect?.getComputedTiming?.().iterations !== Infinity).map((x) => x.finished.catch(() => {})))).catch(() => {}); await sleep(200); await shotNow(ph, name) }
    // (When it didn't: how far the phone page got, and what broke if Bridge AI broke in it.)
    const saw = async () => ({ opened: !!opened, paired: !!dev, broke: (await fr?.locator('.crash-screen').count().catch(() => 0)) ? await fr.locator('.crash-msg').innerText().catch(() => '?') : null, ...(await phoneSaw(ph)) })
    return { ctx, ph, fr, errs, dev, ok: !!opened && !!dev, pic, saw: opened && dev ? null : await saw() }
  }
  for (const mode of ['light', 'dark']) {
    await part(`on a phone (${mode})`, async () => {
      const ph = await phonePage(mode)
      ok(ph.ok, `paired through the relay: the phone shows Bridge AI from the computer (${mode})`, ph.saw)
      if (!ph.ok) { await ph.ctx.close(); return }
      await tapPlace(ph.fr, 'tools', { timeout: 25000 })
      await ph.fr.locator('.tl-page .tl-tile').first().waitFor({ timeout: 15000 })
      const d = await openSpace(ph.fr)
      ok(mode === 'light' ? (await ids(d)).includes('cargo') : (await ids(d)).length > 0 && !(await ids(d)).includes('cargo'), 'the computer\'s look, on the phone (what went from it gone)', await ids(d))
      const faults = await phoneFaults(ph.fr, '.tl-screen')
      const wide = await ph.fr.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
      ok(!wide && !faults.wider && !faults.past?.length && !faults.sideways?.length, `nothing wider than the screen (${mode})`, faults)
      await ph.pic(`${tag}tools-space-phone-${mode}`)
      if (mode === 'light') {
        if (IS_MAC) ok(!(await d.locator('[data-skip="downloads"]').count()) || /own window on the computer/.test(await d.locator('[data-skip="downloads"]').innerText()), 'Look in Downloads: the computer\'s own (macOS asks there)')
        await d.locator('.tl-recs-list input[type="checkbox"]:checked').evaluateAll((l) => l.forEach((e) => e.click()))
        await d.locator('li[data-rec="cargo"] input').check()
        await d.locator('.modal-foot .btn.primary').click()
        const c = d.locator('.tl-confirm')
        await c.waitFor({ timeout: 3000 })
        const text = await c.innerText()
        ok(text.includes(`to the Trash on ${computer}?`) && /They go to the Trash on .*, not on this device\./.test(text) && (await c.locator('code').allInnerTexts()).join() === '~/.cargo/registry/cache', 'the OK on the phone: names the computer, says it isn\'t this device, and lists every path', text)
        const faultsC = await phoneFaults(ph.fr, '.tl-screen')
        ok(!faultsC.wider && !faultsC.past?.length, 'the OK fits the phone', faultsC)
        await ph.pic(`${tag}tools-space-phone-confirm`)
        const before = trashed().length
        await c.locator('.btn.danger').click()
        await d.locator('.tl-done').waitFor({ timeout: 10000 })
        ok(trashed().length === before + 1 && !fs.existsSync(H('.cargo/registry/cache')) && fs.existsSync(H('.cargo/bin/cargo')), 'moved on the computer, from the phone, after its OK')
        await ph.pic(`${tag}tools-space-phone-moved`)
        // Every window on the computer says which phone did it.
        const said = p.locator('.tl-toast', { hasText: 'moved to the Trash on this computer from' })
        ok(await said.waitFor({ timeout: 8000 }).then(() => true, () => false) && (await said.innerText()).includes(ph.dev.name), 'the computer\'s window says so, naming the phone', await said.innerText().catch(() => ''))
        await shot(p, `${tag}tools-space-told`)
      }
      ok(!ph.errs.length, `no page errors on the phone (${mode})`, ph.errs)
      await ph.ctx.close()
    })
  }

  await part('asked for anyway: only a person, only what the look found', async () => {
    const look = (await kit.api('/tools/screen/space-recs')).kept[0]
    const one = look.items.find((x) => !x.advice)
    const before = trashed().length
    const body = JSON.stringify({ at: look.at, items: [{ id: one.id, paths: one.paths.map((x) => x.p) }] })
    const c = kit.cookie
    const tries = {
      // A program with the key (Chief of Staff's `bridge`, a routine).
      key: await fetch(`${kit.url}/api/tools/space/trash`, { method: 'POST', headers: { 'content-type': 'application/json' }, body }),
      // The key, saying it's a phone (no relay's proof), or Tailscale's.
      relayHeader: await fetch(`${kit.url}/api/tools/space/trash`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-bridge-relay': 'not-a-device' }, body }),
      tailscale: await fetch(`${kit.url}/api/tools/space/trash`, { method: 'POST', headers: { 'content-type': 'application/json', 'tailscale-user-login': 'x@y' }, body }),
      // The cookie a browser tab has (made from the key).
      cookie: await rawFetch(`${kit.url}/api/tools/space/trash`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: `${c.name}=${c.value}` }, body }),
    }
    const codes = Object.fromEntries(await Promise.all(Object.entries(tries).map(async ([k, r]) => [k, [r.status, (await r.json().catch(() => ({}))).code]])))
    ok(Object.values(codes).every(([st, code]) => st === 403 && code === 'person') && trashed().length === before && one.paths.every((x) => fs.existsSync(x.p.replace(/^~/, kit.home))), 'a program with the key, the key with a made-up relay header or Tailscale\'s, a browser tab\'s cookie: each refused, nothing moved', codes)
    // Look in Downloads from a program with the key, or a browser tab's cookie: not looked in.
    if (IS_MAC) {
      const fresh = await startKit('tools-space-ui-b', { env: ({ bin }) => ({ BRIDGE_DOCKER: 'none', BRIDGE_MDLS: program(bin, 'mdls', path.join(TEST, 'stand-ins', 'mdls.cjs')), BRIDGE_MDFIND: 'none', BRIDGE_SPACE_MIN: '1000' }) })
      try {
        await fresh.api('/setup', { name: 'Tester' })
        fs.mkdirSync(path.join(fresh.home, 'Downloads'), { recursive: true })
        fs.writeFileSync(path.join(fresh.home, 'Downloads', 'Old.dmg'), Buffer.alloc(5000, 1))
        // (Recommendations is off for AI apps, and anyone but a person is held to that: refused outright.)
        const j = await fresh.api('/tools/run', { tool: 'space-recs', opts: { downloads: true }, wait: 20000 }).then((x) => x, (e) => ({ refused: e.message }))
        const fc = fresh.cookie
        const k = await rawFetch(`${fresh.url}/api/tools/run`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: `${fc.name}=${fc.value}` }, body: JSON.stringify({ tool: 'space-recs', opts: { downloads: true }, wait: 20000 }) }).then(async (r) => ({ status: r.status, ...(await r.json()) }))
        const looked = (x) => x?.data?.items?.some((i) => i.kind === 'disk-images')
        ok(/Recommendations is turned off for AI apps and Terminal/.test(j.refused || '') && k.status === 403 && k.code === 'toolOff' && !looked(j) && !looked(k), 'Look in Downloads asked by a program (Chief of Staff) or a browser tab: refused (Recommendations is off for them), not looked in, macOS not asked', [j, k])
      } finally { fresh.stop() }
    }
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally {
  await b.close()
  kit.stop()
  relay.stop()
}
process.exit(done().fail ? 1 : 0)
