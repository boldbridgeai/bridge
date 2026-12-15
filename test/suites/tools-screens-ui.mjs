// This computer's tools with screens of their own (src/components/tools/MachineTool.jsx), in the
// browser named by BRIDGE_TEST_BROWSER, on a computer and on a phone (390 px), light and dark, with
// nothing real measured: networkQuality, the battery's report and Cloudflare's speed test stood in
// for (stand-ins/networkquality.cjs, battery-report.cjs, speedtest.mjs), the disk's size made up
// (BRIDGE_TOOLS_STATFS), Disk Speed's file 4 MB in a folder of the kit's, and what was found before
// kept in the kit's own data folder as the computer keeps it.
//   The Tools page: the four in This Computer as tools, not Chief of Staff's.
//   Network Speed: the last run on a dial, the rest beside it, the earlier ones under it, and where
//   its test goes said before it starts (Apple's servers; Cloudflare's elsewhere); Test Again: how
//   far it's got on the dial, Stop, then its numbers; live speeds on the dial from Cloudflare's test,
//   and Stop said; then whether calls will be smooth, and the jitter. Battery Health: read as it
//   opens, one big number and the rest beside it, the charger's watts, the apps using the most power
//   and the accessories' batteries (one low, said), its temperature, and draining while plugged in
//   said with what to do. Disk Speed: how fast for the computer's own disk; run in the folder
//   picked, its file gone after; on a disk that's nearly full, said, and it won't start, and under 10% free that it
//   slows writing, with Make Room opening Recommendations. What's Using Space (its Overview; its
//   Recommendations are tools-space-ui's): the disk as one bar by kind with its legend, the biggest
//   folders, opened one inside another, Show in Finder; measured again in the folder picked, with
//   what macOS would ask about first named and left alone. Their old names as Chief of Staff's jobs
//   open them; ⌘K finds them; Chief of Staff's `bridge tool run` says what it found. No battery:
//   Battery Health isn't anywhere. Network Speed minimized while it tests: in the tray, then what it
//   found there and said by the window, and Open brings its screen back with it.
//   On a phone, for the computer it shows (the relay's page stood in for): the same screens with the
//   computer's results, started from the phone and run there, nothing wider than the screen, no
//   Show in Finder (read-only), a folder macOS would ask about refused with why.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, shot as shotNow, phoneFaults, noServiceWorker, TEST, tapPlace } from '../lib/harness.mjs'
import { startSpeedtest } from '../stand-ins/speedtest.mjs'

const { ok, skip, done } = checks('tools-screens-ui')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const FX = path.join(TEST, 'fixtures', 'machine')
const IS_MAC = process.platform === 'darwin'
const IS_WIN = process.platform === 'win32'
const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString()
// What the computer found before, kept as it keeps it (tools-kept.json): three network tests, a
// disk test, and its home folder measured (a made-up one, as big as a real one).
const TB = 1e9
const KEPT = {
  'net-speed': [
    { via: 'apple', down: 398.2, up: 36.4, rpm: 1180, latency: 22.1, iface: 'en0', at: ago(2) },
    { via: 'apple', down: 120.5, up: 12.2, rpm: 420, latency: 48.3, iface: 'en0', at: ago(26) },
  ],
  'disk-speed': [{ write: 2810, read: 3270, size: 1024e6, folder: '/tmp', disk: 'Macintosh HD', free: 382e9, total: 994e9, cached: false, drive: 'internal', verdict: 'fast-internal', at: ago(5) }],
  space: [{
    folder: '~', root: 'home', path: '', disk: { total: 994 * TB, free: 382 * TB, used: 612 * TB, name: 'Macintosh HD' }, size: 524 * TB, files: 1_284_311,
    kinds: { developer: 168 * TB, documents: 112 * TB, pictures: 84 * TB, media: 52 * TB, archives: 18 * TB, apps: 64 * TB, other: 26 * TB }, rest: 88 * TB,
    tree: { name: 'home', path: '', size: 524 * TB, files: 1_284_311, own: 0.4 * TB, kids: [
      { name: 'Projects', path: 'Projects', size: 196 * TB, files: 900_000, own: 0, kids: [
        { name: 'site', path: 'Projects/site', size: 120 * TB, files: 600_000, own: 1 * TB, kids: [{ name: 'node_modules', path: 'Projects/site/node_modules', size: 96 * TB, files: 580_000, own: 0 }] },
        { name: 'app', path: 'Projects/app', size: 76 * TB, files: 300_000, own: 2 * TB, kids: [] },
      ] },
      { name: 'Movies', path: 'Movies', size: 141 * TB, files: 210, own: 141 * TB, kids: [] },
      { name: 'Pictures', path: 'Pictures', size: 98 * TB, files: 40_000, own: 2 * TB, kids: [] },
      { name: 'Music', path: 'Music', size: 52 * TB, files: 8_000, own: 0, kids: [] },
      { name: 'Applications', path: 'Applications', size: 36.6 * TB, files: 90_000, own: 0, kids: [] },
    ], rest: { n: 14, size: 0.4 * TB } },
    skipped: [{ path: 'Desktop', reason: 'asks' }, { path: 'Documents', reason: 'asks' }, { path: 'Downloads', reason: 'asks' }, { path: 'Library', reason: 'library' }],
    partial: false, at: ago(1),
  }],
}
const program = (bin, n, file) => { const js = path.join(bin, `${n}.cjs`); fs.copyFileSync(file, js); return js }
const kit = await startKit('tools-screens-ui', {
  env: ({ bin, data }) => {
    fs.writeFileSync(path.join(data, 'tools-kept.json'), JSON.stringify(KEPT))
    return {
      BRIDGE_TOOLS_BATTERY: '1',
      BRIDGE_SYSTEM_PROFILER: program(bin, 'battery-report', path.join(TEST, 'stand-ins', 'battery-report.cjs')), BRIDGE_TEST_SP: path.join(FX, 'sp-apple.json'),
      BRIDGE_NETWORKQUALITY: program(bin, 'networkquality', path.join(TEST, 'stand-ins', 'networkquality.cjs')), BRIDGE_TEST_NQ: path.join(FX, 'nq-parallel.json'), BRIDGE_TEST_NQ_MS: '2500', BRIDGE_TEST_NQ_LOG: path.join(bin, 'networkquality.log'),
      BRIDGE_TOOLS_STATFS: JSON.stringify({ total: 994 * TB, free: 382 * TB }), BRIDGE_TOOLS_DISKSPEED_BYTES: String(4 * 1024 * 1024),
      // The battery's company (a Mac's): Bluetooth's report, the registry, top and ps, stood in for.
      BRIDGE_IOREG: path.join(bin, 'battery-report.cjs'), BRIDGE_TOP: path.join(bin, 'battery-report.cjs'), BRIDGE_PS: path.join(bin, 'battery-report.cjs'),
      // (Its registry: 31.5 °C, and draining while plugged in.)
      BRIDGE_TEST_IOREG: path.join(FX, 'ioreg-draining.txt'),
      BRIDGE_TEST_BT: path.join(FX, 'bt.json'), BRIDGE_TEST_HID: path.join(FX, 'hid.txt'), BRIDGE_TEST_TOP: path.join(FX, 'top.txt'), BRIDGE_TEST_PS: path.join(FX, 'ps.txt'),
      // Recommendations, which look as What's Using Space opens: no Docker, Spotlight stood in for.
      BRIDGE_DOCKER: 'none', BRIDGE_MDLS: program(bin, 'mdls', path.join(TEST, 'stand-ins', 'mdls.cjs')),
    }
  },
})
// Show in Finder, stood in for: what it was asked to show goes in bin/opened.log.
kit.program('open', fs.readFileSync(path.join(TEST, 'stand-ins', 'open.cjs'), 'utf8'))
kit.program('xdg-open', fs.readFileSync(path.join(TEST, 'stand-ins', 'open.cjs'), 'utf8'))
const opened = () => { try { return fs.readFileSync(path.join(kit.bin, 'opened.log'), 'utf8') } catch { return '' } }
const H = (...p) => path.join(kit.home, ...p)
for (const [f, n] of [['Projects/site/node_modules/lib/index.js', 3_000_000], ['Projects/site/index.html', 40_000], ['Projects/app/main.py', 30_000], ['Pictures/beach.jpg', 1_200_000], ['Movies/clip.mov', 2_400_000], ['Documents/Taxes.pdf', 500_000]]) { fs.mkdirSync(path.dirname(H(f)), { recursive: true }); fs.writeFileSync(H(f), Buffer.alloc(n, 1)) }
fs.mkdirSync(H('Scratch'), { recursive: true })

const st = await startSpeedtest({ rate: 3e6 })
const kitB = await startKit('tools-screens-ui-b', { env: ({ bin }) => ({ BRIDGE_TOOLS_BATTERY: '0', BRIDGE_NETWORKQUALITY: 'none', BRIDGE_SPEEDTEST_URL: st.url, BRIDGE_TOOLS_STATFS: JSON.stringify({ total: 100 * TB, free: 1 * TB }), BRIDGE_DOCKER: 'none', BRIDGE_MDLS: program(bin, 'mdls', path.join(TEST, 'stand-ins', 'mdls.cjs')) }) })

const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const shot = async (p, name) => {
  await p.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.effect?.getComputedTiming?.().iterations !== Infinity).map((x) => x.finished.catch(() => {})))).catch(() => {})
  return shotNow(p, name)
}
const mine = 'THIS COMPUTER'
const tools = async (p) => { await p.locator('.rail-nav-btn', { hasText: 'Tools' }).click(); await p.waitForSelector('.tl-page .tl-tile', { timeout: 15000 }) }
const open = async (p, id) => { await p.locator(`.tl-tile[data-tool="${id}"]`).click(); const d = p.locator(`.tl-screen[data-tool="${id}"]`); await d.waitFor({ timeout: 8000 }); await d.locator('.modal-foot').waitFor({ timeout: 8000 }); return d }
// What's Using Space opens at its Recommendations: its Overview, a click away.
const overview = async (d) => { await d.locator('.tl-tabs [data-tab="overview"]').click(); await d.locator('.tl-space').waitFor({ timeout: 5000 }) }
const close = async (d) => { await d.locator('.modal-head button[aria-label="Close"]').click(); await d.waitFor({ state: 'detached', timeout: 5000 }) }
// The dial: how far its arc is filled (0 to 1), and its number.
const dial = (d) => d.locator('.tl-dial').first().evaluate((e) => {
  const v = e.querySelector('.val')
  const [on] = v ? getComputedStyle(v).strokeDasharray.split(/[ ,]+/).map(parseFloat) : [0]
  return { frac: Math.round((on / (Math.PI * 85)) * 100) / 100, num: e.querySelector('.tl-dial-num b')?.textContent, unit: e.querySelector('.tl-dial-num span')?.textContent, label: e.getAttribute('aria-label'), w: e.getBoundingClientRect().width }
})

// Pressed, and seen through: running, then done.
const runs = async (d, ms = 20000) => {
  await d.locator('.btn.primary').click()
  await until(async () => (await d.getAttribute('data-state')) === 'running', 6000, 80)
  return until(async () => (await d.getAttribute('data-state')) === 'done', ms, 200)
}

try {
  await kit.api('/setup', { name: 'Tester' })
  await kitB.api('/setup', { name: 'Tester' })

  const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
  await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })

  await part('the Tools page', async () => {
    await tools(p)
    const group = p.locator('.tl-group', { has: p.locator('.tl-group-name', { hasText: new RegExp(mine, 'i') }) })
    const ids = await group.locator('.tl-tile[data-tool]').evaluateAll((l) => l.map((e) => e.dataset.tool))
    ok(ids.join() === 'net-speed,space,battery,disk-speed' && !(await group.locator('.tl-tile[data-tool] .tl-helm').count()) && !(await p.locator('.tl-tile[data-ask="space"], .tl-tile[data-ask="battery"], .tl-tile[data-ask="net-speed"], .tl-tile[data-ask="disk-speed"]').count()), `the four as tools in ${mine}, before Chief of Staff's jobs there, none of them with its helm`, ids)
    ok(!/Chief of Staff does these/.test(await group.locator('.tl-group-name').innerText()), 'the group isn\'t Chief of Staff\'s alone any more')
  })

  await part('Network Speed', async () => {
    const d = await open(p, 'net-speed')
    let g = await dial(d)
    ok(g.num === '398' && g.unit === 'Mbps down' && g.frac > 0.8 && g.frac < 0.9, 'the last run on its dial (a log scale to 1 Gbps), as it opens', g)
    const text = await d.innerText()
    ok(/Upload\s*36 Mbps/.test(text) && /Responsiveness\s*Good\s*1,180 RPM/.test(text) && /Idle latency\s*22\.1 ms/.test(text) && /with the Mac's own speed test$/m.test(text) && /Earlier: 121 Mbps/.test(text), 'the rest beside it: upload, responsiveness in words and RPM, idle latency; how it was tested; the earlier run under it', text)
    ok(/The test sends data to Apple's servers \(the Mac's own speed test\) to measure the connection\. Nothing else is sent\./.test(await d.locator('.modal-foot').innerText()) && (await d.locator('.btn.primary').innerText()) === 'Test Again', 'where its test goes, said before it starts; Test Again', await d.locator('.modal-foot').innerText())
    ok(!fs.existsSync(path.join(kit.bin, 'networkquality.log')), 'nothing tested as it opens')
    await shot(p, `${tag}tools-screens-net`)
    await d.locator('.btn.primary').click()
    await until(async () => (await d.getAttribute('data-state')) === 'running', 5000, 100)
    await sleep(900)
    g = await dial(d)
    ok((await d.getAttribute('data-state')) === 'running' && /\d+ s/.test(g.num) && g.unit === 'Testing…' && (await d.locator('.modal-foot .btn', { hasText: 'Stop' }).count()) === 1 && (await d.locator('.tl-bar').count()) === 1, 'running: how far it\'s got on the dial and the bar, with Stop', g)
    await shot(p, `${tag}tools-screens-net-running`)
    await until(async () => (await d.getAttribute('data-state')) === 'done', 15000, 200)
    g = await dial(d)
    ok(g.num === '412' && /Responsiveness\s*Good\s*1,240 RPM/.test(await d.innerText()) && /Earlier: 398 Mbps .* · 121 Mbps/.test(await d.innerText()), 'then its numbers, the run before among the earlier ones', await d.locator('.tl-runs').innerText())
    ok(fs.readFileSync(path.join(kit.bin, 'networkquality.log'), 'utf8').trim() === '-c', 'run once, as networkQuality -c')
    const calls = d.locator('.tl-tip[data-calls]')
    ok(await calls.getAttribute('data-calls') === 'smooth' && /Calls will be smooth/.test(await calls.innerText()) && /Jitter\s*1\.5 ms/.test(await d.innerText()) && !/relay answers/.test(await d.innerText()), 'what it means: calls will be smooth, and the jitter (no relay set up here: nothing said of one)', await d.locator('.tl-reading').innerText())
    await shot(p, `${tag}tools-screens-net-calls`)
    await close(d)
  })

  await part('Network Speed, minimized', async () => {
    const d = await open(p, 'net-speed')
    await d.locator('.btn.primary').click()
    await until(async () => (await d.getAttribute('data-state')) === 'running', 5000, 80)
    const head = d.locator('.modal-head button[aria-label="Minimize"]')
    ok(await head.isVisible() && await d.locator('.modal-foot .btn', { hasText: 'Minimize' }).isVisible(), 'running: Minimize in its head beside Close, and beside Stop')
    await head.click()
    await d.waitFor({ state: 'detached', timeout: 5000 })
    const c = p.locator('.tl-tray .tl-card', { hasText: 'Network Speed' })
    ok(await c.isVisible() && await c.getAttribute('data-state') === 'running' && !(await p.locator('.modal-backdrop').count()), 'minimized: the screen gone, nothing over the window, the test going on in the tray')
    ok(!!(await until(async () => (await c.getAttribute('data-state')) === 'done', 15000, 150)), 'it finishes, minimized')
    ok(/412 Mbps down/.test(await c.innerText()) && /Network Speed is done\./.test(await p.locator('.tl-toast').innerText().catch(() => '')), 'its card says what it found, and the window says so', await c.innerText())
    await shot(p, `${tag}tools-screens-net-minimized`)
    await c.locator('.btn', { hasText: 'Open' }).click()
    const back = p.locator('.tl-screen[data-tool="net-speed"]')
    await back.waitFor({ timeout: 5000 })
    await until(async () => (await back.getAttribute('data-state')) === 'done', 5000, 100)
    ok(await back.getAttribute('data-state') === 'done' && (await dial(back)).num === '412' && !(await c.count()), 'Open: its screen again, with what it found (not in the tray while it\'s open)')
    await close(back)
    ok(!(await p.locator('.tl-tray .tl-card', { hasText: 'Network Speed' }).count()), 'closed: seen, out of the tray')
  })

  await part('Battery Health', async () => {
    const d = await open(p, 'battery')
    await until(async () => (await dial(d)).num === '89%', 8000, 200)
    const g = await dial(d)
    const text = await d.innerText()
    ok(g.num === '89%' && g.frac === 0.89 && /Condition\s*Good/.test(text) && /Charge cycles\s*312/.test(text) && /Charge now\s*78% · charging/.test(text) && /From this Mac's own battery report/.test(text), 'read as it opens: how much it holds compared with new, its condition, cycles and charge', text)
    if (IS_MAC) {
      await d.locator('.tl-acc').waitFor({ timeout: 8000 })
      const t2 = await d.innerText()
      ok(/Charger\s*60 W USB-C Power Adapter/.test(t2) && (await d.locator('.tl-power:not(.tl-acc) li').allInnerTexts()).map((x) => x.split('\n')[0]).join() === 'Google Chrome,Slack,zoom.us', 'the charger\'s watts, and the apps using the most power now (by app)', t2)
      ok((await d.locator('.tl-acc li').count()) === 3 && /L 85% · R 80% · Case 62%/.test(t2) && /Magic Trackpad needs charging soon/.test(t2), 'the accessories\' batteries, each earbud and the case; one under 20% said', t2)
      ok(/Temperature\s*31\.5 °C/.test(t2) && /Draining while plugged in/.test(await d.locator('.tl-tip[data-tip="draining"]').innerText()) && /Its 60 W charger gives less than this computer is using now\. A charger with more watts keeps up\./.test(t2), 'the battery\'s temperature, and draining while plugged in said with what to do', t2)
    } else skip('the charger, power and accessories on the screen', 'a Mac\'s')
    await shot(p, `${tag}tools-screens-battery`)
    await close(d)
  })

  await part('Disk Speed', async () => {
    const d = await open(p, 'disk-speed')
    ok((await dial(d)).num === '3,270' && /Write speed\s*2,810 MB\/s/.test(await d.innerText()), 'the last run: read on the dial, write beside it')
    ok(/Fast for the computer's own disk/.test(await d.locator('.tl-tip[data-tip="fast-internal"]').innerText()) && !(await d.locator('.tl-tip[data-tip="full"]').count()), 'how fast that is for the computer\'s own disk, said (room enough: nothing said of that)')
    await d.locator('#tl-folder').fill('Scratch')
    await d.locator('.tl-seg button', { hasText: '512 MB' }).click()
    await until(async () => /: [\d.,]+ \w+ free of 994 GB/.test(await d.innerText()), 5000, 150)
    ok(/free of 994 GB/.test(await d.innerText()), 'the folder\'s disk and its room, before it starts', await d.locator('.tl-screen-form').innerText())
    await d.locator('h3').click()
    await runs(d)
    await until(async () => !/2,810/.test(await d.innerText()), 5000, 200)
    const text = await d.innerText()
    ok(/Write speed\s*[\d,]+ MB\/s/.test(text) && /Test file\s*4\.2 MB in ~\/Scratch/.test(text) && !fs.readdirSync(H('Scratch')).length, 'run in the folder picked: its write and read, its file\'s size, and the file gone after', text)
    ok(await d.locator('.tl-tip[data-tip$="-internal"]').count() === 1, 'and how fast that is for the computer\'s own disk', await d.locator('.tl-tip').allInnerTexts())
    await shot(p, `${tag}tools-screens-disk`)
    await close(d)
  })

  await part('What\'s Using Space', async () => {
    const d = await open(p, 'space')
    ok(await d.getAttribute('data-tab') === 'recs' && await d.locator('.tl-tabs [role="tab"][aria-selected="true"]').innerText() === 'Recommendations', 'it opens at its Recommendations (what to do), the Overview beside it')
    await overview(d)
    const segs = await d.locator('.tl-space-bar i').evaluateAll((l) => l.map((e) => ({ k: e.className, w: parseFloat(e.style.width) })))
    const total = segs.reduce((a, x) => a + x.w, 0)
    ok(segs.map((x) => x.k).join() === 'k-developer,k-documents,k-pictures,k-media,k-archives,k-apps,k-other,k-rest' && Math.abs(total - (612 / 994) * 100) < 0.5, 'one bar of the disk: what it holds by kind, the rest of what\'s used, and free as what\'s left', segs)
    const legend = await d.locator('.tl-legend li').allInnerTexts()
    ok(legend.length === 9 && /Developer\s*168 GB/.test(legend[0]) && /Free\s*382 GB/.test(legend.at(-1)) && /612 GB\s*of 994 GB used/.test(await d.locator('.tl-disk-sum').innerText()), 'its legend, each kind named with its size; how much is used of the disk', legend)
    const rows = await d.locator('.tl-folders > li[data-folder]').evaluateAll((l) => l.map((e) => e.dataset.folder))
    ok(rows.join() === 'Projects,Movies,Pictures,Music,Applications' && /14 smaller folders/.test(await d.locator('.tl-folders').innerText()) && /Not measured: Desktop, Documents and Downloads \(macOS asks first\), and Library \(apps' own files\)\. Pick one on the computer to measure it\./.test(await d.innerText()), 'the biggest folders, and what wasn\'t measured, said', rows)
    ok(await d.locator('.tl-folders > li[data-folder] .win-btn').count() === 5, 'each with Show in Finder, on the computer')
    await shot(p, `${tag}tools-screens-space`)
    await d.locator('.tl-folders > li[data-folder="Projects"] .tl-folder').click()
    await d.locator('.tl-folders > li[data-folder="Projects/site"]').waitFor({ timeout: 3000 })
    ok((await d.locator('.tl-crumbs').innerText()).replace(/\s+/g, ' ').trim() === '~ Projects', 'a folder opened inside it: its own biggest folders, and the way back', await d.locator('.tl-crumbs').innerText())
    if (IS_WIN) skip('Show in Finder', 'Windows\' File Explorer isn\'t stood in for here')
    else {
      await d.locator('.tl-folders > li[data-folder="Projects/site"] .win-btn').click()
      ok(!!(await until(() => opened().includes(path.join('Projects', 'site')), 4000, 150)), 'Show in Finder: the folder shown, on this computer', opened())
    }
    await d.locator('.tl-crumbs button').first().click()
    await close(d)
  })

  await part('the old ways in, ⌘K and Chief of Staff', async () => {
    for (const id of ['space', 'battery', 'net-speed', 'disk-speed']) {
      await p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-tool', { detail: { ask: x, files: [], door: 'page' } })), id)
      const d = p.locator(`.tl-screen[data-tool="${id}"]`)
      ok(await d.waitFor({ timeout: 5000 }).then(() => true, () => false), `asked for as Chief of Staff's job (${id}): its screen opens`)
      await close(d)
    }
    await p.keyboard.press(IS_MAC ? 'Meta+k' : 'Control+k')
    await p.locator('.pal-input input').fill('disk speed')
    await sleep(300)
    ok(/^Disk Speed/.test(await p.locator('.pal-item').first().innerText()), '⌘K: found by its name')
    await p.keyboard.press('Enter')
    const d = p.locator('.tl-screen[data-tool="disk-speed"]')
    ok(await d.waitFor({ timeout: 5000 }).then(() => true, () => false) && !(await d.getAttribute('data-state') === 'running'), '⌘K: its screen opens, nothing started')
    await close(d)
    const j = await kit.api('/tools/run', { tool: 'battery', door: 'chief', wait: 60000 })
    ok(j.state === 'done' && /^Maximum capacity 89% of new, condition Good, 312 charge cycles/.test(j.text), 'Chief of Staff (`bridge tool run battery`): what it found, in a line', j.text)
    ok(!errors.length, 'no page errors', errors)
  })

  await part('dark', async () => {
    const dk = await page(b, kit.url, { mode: 'dark', theme: 'sky' })
    await dk.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await tools(dk.p)
    for (const id of ['net-speed', 'space', 'battery', 'disk-speed']) {
      const d = await open(dk.p, id)
      if (id === 'battery') await until(async () => (await dial(d)).num === '89%', 8000, 200)
      const bg = await d.evaluate((e) => getComputedStyle(e).backgroundColor)
      ok(!/255, 255, 255/.test(bg), `${id} in dark: dark`, bg)
      await shot(dk.p, `${tag}tools-screens-${id}-dark`)
      await close(d)
    }
    ok(!dk.errors.length, 'no page errors in dark', dk.errors)
    await dk.ctx.close()
  })
  await ctx.close()

  // ---------- On a phone, for the computer it shows ----------
  // Through the relay as the phone app opens it (its page stood in for, as app-ui does): the
  // computer hears the tools' requests as a phone's.
  const phone = async (mode) => {
    // (No service worker: what it fetched would pass by the header below.)
    const ph = await page(b, kit.url, { phone: true, mode, before: noServiceWorker })
    await ph.ctx.route('**/api/tools/**', (r) => r.continue({ headers: { ...r.request().headers(), 'x-bridge-relay': 'phone-test' } }))
    await ph.p.evaluate(() => {
      window.bridgeRelay = {
        WebSocket: class extends WebSocket { constructor(u) { super(`ws://${location.host}${u}`) } },
        computers: { list: () => [{ relay: location.origin, name: 'Desk', current: true }], open: () => {}, add: () => {}, forget: async () => {} },
      }
      document.open()
      document.write('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body,iframe{margin:0;border:0;width:100%;height:100%;display:block}</style><iframe id="app" src="/"></iframe>')
      document.close()
    })
    const fr = ph.p.frameLocator('#app')
    const frame = () => ph.p.frames().find((f) => f !== ph.p.mainFrame() && f.url().startsWith(kit.url))
    await tapPlace(fr, 'tools', { timeout: 25000 })
    await fr.locator('.tl-page .tl-tile').first().waitFor({ timeout: 15000 })
    const openOn = async (id) => { await fr.locator(`.tl-tile[data-tool="${id}"]`).click(); const d = fr.locator(`.tl-screen[data-tool="${id}"]`); await d.locator('.modal-foot').waitFor({ timeout: 8000 }); return d }
    // (A picture once the frame's own fading in is done.)
    const pic = async (name) => { await frame().evaluate(() => Promise.all(document.getAnimations().filter((x) => x.effect?.getComputedTiming?.().iterations !== Infinity).map((x) => x.finished.catch(() => {})))).catch(() => {}); await sleep(150); await shotNow(ph.p, name) }
    return { ...ph, fr, frame, openOn, pic }
  }
  for (const mode of ['light', 'dark']) {
    await part(`on a phone (${mode})`, async () => {
      const ph = await phone(mode)
      const { fr, frame } = ph
      for (const id of ['space', 'net-speed', 'battery', 'disk-speed']) {
        const d = await ph.openOn(id)
        if (id === 'space') await d.locator('.tl-tabs [data-tab="overview"]').click()
        if (id === 'space') {
          ok(await d.locator('.tl-folders > li[data-folder]').count() === 5 && /612 GB\s*of 994 GB used/.test(await d.innerText()) && !(await d.locator('.tl-folders .win-btn').count()) && /Show in Finder works on the computer itself|Show in Files works|Show in File Explorer works/.test(await d.innerText()), 'the computer\'s last result, read-only: no Show in Finder on the phone, and said where it works', await d.locator('.tl-folders').innerText())
        } else if (id === 'net-speed' && mode === 'light') {
          ok(!!(await runs(d)) && (await dial(d)).num === '412' && /Tested .* with the Mac's own speed test/.test(await d.innerText()), 'Network Speed started from the phone: tested on the computer, its numbers on the phone')
        } else if (id === 'battery') await until(async () => (await dial(d)).num === '89%', 8000, 200)
        const f = await frame().evaluate(() => ({ wide: document.documentElement.scrollWidth > innerWidth + 1, dial: document.querySelector('.tl-dial')?.getBoundingClientRect().width || null }))
        const faults = await phoneFaults(frame(), '.tl-screen')
        ok(!f.wide && !faults.wider && !faults.past?.length && !faults.sideways?.length, `${id} on a phone (${mode}): nothing wider than the screen`, { f, faults })
        if (id === 'net-speed') ok(f.dial > 200, 'its dial big on the phone', f)
        await ph.pic(`${tag}tools-screens-phone-${id}-${mode}`)
        await d.locator('.modal-head button[aria-label="Close"]').click()
      }
      ok(!ph.errors.length, `no page errors on the phone (${mode})`, ph.errors)
      await ph.ctx.close()
    })
  }

  // ---------- A small phone: the sheet's last line ----------
  await part('on a 375 px phone: the sheet scrolls to its last line', async () => {
    const ph = await phone('light')
    await ph.p.setViewportSize({ width: 375, height: 667 })
    const d = await ph.openOn('space')
    await d.locator('.tl-tabs [data-tab="overview"]').click()
    await d.locator('.tl-skipped').waitFor({ timeout: 5000 })
    const f = ph.frame()
    const at = await f.evaluate(() => {
      const sheet = document.querySelector('.tl-screen')
      sheet.scrollTop = sheet.scrollHeight
      const box = sheet.getBoundingClientRect()
      const bottom = Math.min(box.bottom, innerHeight)
      const note = document.querySelector('.tl-skipped').getBoundingClientRect()
      const foot = document.querySelector('.tl-screen .modal-foot').getBoundingClientRect()
      return { scrolled: sheet.scrollHeight > sheet.clientHeight, note: Math.round(note.bottom), foot: Math.round(foot.bottom), bottom: Math.round(bottom), pad: parseFloat(getComputedStyle(sheet).paddingBottom), wide: document.documentElement.scrollWidth > innerWidth + 1 }
    })
    ok(at.scrolled && at.note <= at.bottom && at.foot <= at.bottom - 20 && at.pad >= 28 && !at.wide, 'scrolled to its end, the note\'s last line and the buttons under it are whole, with room below them (and the home indicator\'s, where there is one)', at)
    const note = (await d.locator('.tl-skipped').innerText()).trim()
    ok(note === 'Not measured: Desktop, Documents and Downloads (macOS asks first), and Library (apps\' own files). Pick one on the computer to measure it.', 'the note, in words, the same on the phone', note)
    await ph.pic(`${tag}tools-screens-phone-375-bottom`)
    ok(!ph.errors.length, 'no page errors', ph.errors)
    await ph.ctx.close()
  })

  // ---------- Measured again, in the folder picked ----------
  await part('measured again, on the computer and from the phone', async () => {
    const q = await page(b, kit.url, { mode: 'light', theme: 'sky' })
    await q.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await tools(q.p)
    const d = await open(q.p, 'space')
    await overview(d)
    await d.locator('#tl-folder').fill('~/')
    await d.locator('h3').click()
    ok(!!(await runs(d)) && !/Applications/.test(await d.locator('.tl-folders').innerText()), 'Measure Again, on the computer: measured, how far it got shown as it went')
    const now = await d.locator('.tl-folders > li[data-folder]').evaluateAll((l) => l.map((e) => e.dataset.folder))
    ok(now[0] === 'Projects' && now.includes('Movies') && now.includes('Pictures'), 'this computer\'s own folders, biggest first', now)
    const said = await d.innerText()
    ok(IS_MAC ? /Not measured: .*Documents.*\(macOS asks first\)/.test(said) && !now.includes('Documents') : now.includes('Documents'), IS_MAC ? 'a folder macOS asks about first, not asked about yet: left alone, and said' : 'Documents measured (nothing asks first here)', said.slice(-400))
    await shot(q.p, `${tag}tools-screens-space-measured`)
    await close(d)
    await q.ctx.close()

    const ph = await phone('light')
    const s = await ph.openOn('space')
    await s.locator('.tl-tabs [data-tab="overview"]').click()
    await s.locator('#tl-folder').fill('~/Projects')
    await s.locator('h3').click()
    ok(!!(await runs(s)) && /~\/Projects/.test(await s.locator('.tl-crumbs').innerText()) && /site/.test(await s.locator('.tl-folders').innerText()), 'started from the phone: measured on the computer, its result on the phone', await s.locator('.tl-crumbs').innerText())
    if (IS_MAC) {
      await s.locator('#tl-folder').fill('~/Documents')
      await s.locator('h3').click()
      const said = s.locator('.tl-screen-form .tl-line.warn')
      ok(await said.waitFor({ timeout: 6000 }).then(() => true, () => false) && /macOS hasn't let Bridge AI into Documents/.test(await said.innerText()) && await s.locator('.btn.primary').isDisabled(), 'a folder macOS would ask about first, from the phone: said why beside it (nobody at the computer to answer), and Measure can\'t be pressed', await said.innerText().catch(() => ''))
      await ph.pic(`${tag}tools-screens-phone-space-refused`)
      const r = await fetch(`${kit.url}/api/tools/run`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-bridge-relay': 'phone-test' }, body: JSON.stringify({ tool: 'space', opts: { folder: '~/Documents' }, wait: 5000 }) }).then((x) => x.json())
      ok(r.state === 'failed' && /macOS hasn't let Bridge AI into Documents/.test(r.error?.why) && !(await kit.api('/tools/screen/space')).kept.some((k) => k.folder === '~/Documents'), 'and asked for anyway from a phone: refused by the computer, nothing in it read', r.error)
    } else skip('a folder macOS asks about, from the phone', 'only a Mac asks')
    ok(!ph.errors.length, 'no page errors on the phone', ph.errors)
    await ph.ctx.close()
  })

  // ---------- No battery, and Cloudflare's test ----------
  await part('a computer with no battery', async () => {
    const c = await kitB.api('/tools')
    ok(!c.tools.some((x) => x.id === 'battery') && c.tools.some((x) => x.id === 'space'), 'Battery Health isn\'t offered (not shown broken)', c.tools.filter((x) => x.group === 'computer').map((x) => x.id))
    const q = await page(b, kitB.url, { mode: 'light' })
    await q.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await tools(q.p)
    ok(!(await q.p.locator('.tl-tile[data-tool="battery"]').count()) && await q.p.locator('.tl-tile[data-tool="net-speed"]').count() === 1, 'no Battery Health on the Tools page')
    await q.p.keyboard.press(IS_MAC ? 'Meta+k' : 'Control+k')
    await q.p.locator('.pal-input input').fill('battery health')
    await sleep(300)
    ok(!(await q.p.locator('.pal-item[data-id="t:battery"]').count()), 'nor in ⌘K')
    await q.p.keyboard.press('Escape')
    await q.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-tool', { detail: { ask: 'battery', files: [] } })))
    ok(await q.p.locator('.tl-toast', { hasText: 'That tool can\'t run on this computer.' }).waitFor({ timeout: 4000 }).then(() => true, () => false), 'asked for by its old name: said it can\'t run here')

    // Cloudflare's test, live on the dial, and stopped.
    const d = await open(q.p, 'net-speed')
    ok(/The test sends data to Cloudflare's speed test \(speed\.cloudflare\.com\) to measure the connection\. Nothing else is sent\./.test(await d.locator('.modal-foot').innerText()) && (await d.locator('.btn.primary').innerText()) === 'Start Test' && /Not tested yet/.test(await d.innerText()), 'never tested: Start Test, and where its test goes said before it starts')
    await d.locator('.btn.primary').click()
    const live = await until(async () => { const g = await dial(d); return /Mbps (down|up)/.test(g.unit) && parseFloat(g.num) > 0 ? g : null }, 12000, 150)
    ok(!!live && live.frac > 0, 'live: the speed now on the dial as it measures', live)
    await shot(q.p, `${tag}tools-screens-net-live`)
    await d.locator('.modal-foot .btn', { hasText: 'Stop' }).click()
    ok(await d.locator('.tl-done-note', { hasText: 'Stopped before it finished.' }).waitFor({ timeout: 6000 }).then(() => true, () => false) && (await d.locator('.btn.primary').innerText()) === 'Start Test', 'Stop: said, and nothing kept')
    await close(d)

    // Nearly full: said, and it won't start.
    const k = await open(q.p, 'disk-speed')
    await until(async () => /nearly full/.test(await k.innerText()), 5000, 150)
    ok(/is nearly full \(1 GB free of 100 GB\), so Disk Speed won't write its test file on it\./.test(await k.innerText()) && await k.locator('.btn.primary').isDisabled(), 'a disk that\'s nearly full: said, and Start Test can\'t be pressed', await k.locator('.tl-screen-form').innerText())
    ok(/Under 10% free slows writing/.test(await k.locator('.tl-tip[data-tip="full"]').innerText()) && await k.locator('.tl-tip').count() === 1, 'under 10% free: said that it slows writing, with Make Room (and nothing else)')
    const r = await kitB.api('/tools/run', { tool: 'disk-speed', opts: {}, wait: 5000 })
    ok(r.state === 'failed' && /nearly full/.test(r.error?.why), 'and asked for anyway (Chief of Staff, a phone): refused by the computer, nothing written', r.error)
    await shot(q.p, `${tag}tools-screens-disk-full`)
    await k.locator('.tl-tip[data-tip="full"] .btn', { hasText: 'Make Room' }).click()
    const made = q.p.locator('.tl-screen[data-tool="space"][data-tab="recs"]')
    ok(await made.waitFor({ timeout: 5000 }).then(() => true, () => false), 'Make Room: What\'s Using Space opens at its Recommendations')
    await close(made)
    ok(!q.errors.length, 'no page errors', q.errors)
    await q.ctx.close()
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally {
  await b.close()
  kit.stop()
  kitB.stop()
  await st.stop()
}
process.exit(done().fail ? 1 : 0)
