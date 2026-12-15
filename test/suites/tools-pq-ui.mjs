// Post-Quantum Check's screen (src/components/tools/SecurityCheck.jsx) in the browser named by
// BRIDGE_TEST_BROWSER: in this computer's own app window (light and dark, at 1440 px), a plain
// browser tab, and a phone paired through the relay stand-in (relay/web's own page, 390 px, light and
// dark), never reaching the network: made-up names (BRIDGE_TEST_PQ) leading to stand-in servers on
// this computer (stand-ins/pq-servers.mjs), as tools-pq has them.
//   The Tools page: Post-Quantum Check in Security, beside Password Generator; ⌘K finds it. Before a
//   check: what it does and what to type, the address field focused. Check: how far it's got, then
//   how many addresses take quantum-safe key exchange, a row for each (the site, www, sign-in on a
//   private address not checked, the API, payment, mail with STARTTLS and without, SSH), TLS 1.0 and
//   1.1 in a row of their own, what to ask whoever runs it for, the certificates' kinds; Copy Report
//   as text; checked again, the earlier one a click away; what it's said in words, never codes.
//   In a browser tab: what was found is shown, Check is off, and it says where it works. On the
//   phone: the computer's last check, that it's checked from the computer, a check started there and
//   run on the computer, nothing wider than the screen. Minimized while it checks: in the tray, then
//   said by the window, and Open brings its screen back with what it found.
//   Password Generator beside it, as the design has it: how strong on a bar, Length on a slider; Copy
//   in the window puts it on the computer's clipboard (a stand-in's: BRIDGE_TEST_CLIPBOARD) marked as
//   a password (a Mac's Concealed type; Windows' formats that keep it out of clipboard history and the
//   cloud), so Pass It leaves it alone, and takes it off again after its time unless something else
//   was copied (a copy after it that fails doesn't stop that); only the window may (a program with
//   the key, a browser tab: refused).
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startRelay, checks, until, sleep, browser, page, shot as shotNow, phoneFaults, phoneNotes, phoneSaw, appKeysFor, asWindow, windowFetch, OUT, tapPlace } from '../lib/harness.mjs'
import { startPq } from '../stand-ins/pq-servers.mjs'
import { withheld } from '../../shared/passit.js'

const { ok, done } = checks('tools-pq-ui')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
// (A folder of this run's own: Chromium's and WebKit's may run at once.)
const DIR = path.join(OUT, `tools-pq-ui-${process.env.BRIDGE_TEST_BROWSER || 'chromium'}-${process.pid}`)
fs.rmSync(DIR, { recursive: true, force: true })
const pq = await startPq(DIR)
const P = {
  web: await pq.tls({ hybrid: 'X25519MLKEM768' }),
  www: await pq.tls({ hybrid: 'SecP256r1MLKEM768', cert: 'rsa' }),
  api: await pq.tls({ hybrid: null, max: 'TLSv1.2', old: ['TLS 1.0', 'TLS 1.1'], cert: 'expired' }),
  pay: await pq.tls({ hybrid: 'X25519MLKEM768', cert: 'soon' }),
  mx: await pq.smtp({ hybrid: 'X25519MLKEM768' }),
  mx2: await pq.smtp({ starttls: false }),
  ssh: await pq.ssh({ kex: ['mlkem768x25519-sha256', 'curve25519-sha256'] }),
  // (One that never answers: a check of it takes a while.)
  quiet: await pq.silent(),
}
const A = (n) => `203.0.113.${n}`
const CFG = path.join(DIR, 'pq.json')
fs.writeFileSync(CFG, JSON.stringify({
  dns: {
    'example.test': { a: [A(10)], mx: [{ exchange: 'mx.example.test', priority: 10 }, { exchange: 'mx2.example.test', priority: 20 }] },
    'www.example.test': { a: [A(11)] }, 'api.example.test': { a: [A(12)] }, 'pay.example.test': { a: [A(13)] }, 'login.example.test': { a: ['10.1.2.3'] },
    'mx.example.test': { a: [A(20)] }, 'mx2.example.test': { a: [A(21)] }, 'shop.example.test': { a: [A(14)] },
    'slow.example.test': { a: [A(30)] },
  },
  connect: { [`${A(10)}:443`]: P.web, [`${A(11)}:443`]: P.www, [`${A(12)}:443`]: P.api, [`${A(13)}:443`]: P.pay, [`${A(20)}:25`]: P.mx, [`${A(21)}:25`]: P.mx2, [`${A(10)}:22`]: P.ssh, [`${A(14)}:443`]: P.web, [`${A(10)}:8443`]: P.web, [`${A(30)}:443`]: P.quiet },
  ca: pq.ca, perMinute: 100, ms: { connect: 1500, answer: 3000, mail: 3000 },
}))

const relay = await startRelay('tools-pq-ui')
const CLIP = path.join(DIR, 'clipboard.json')
fs.writeFileSync(CLIP, JSON.stringify({ os: 'mac', count: 1, types: ['public.utf8-plain-text'], kind: 'text', text: 'what was there' }))
const clip = () => JSON.parse(fs.readFileSync(CLIP, 'utf8'))
let WINDOW = null
const kit = await startKit('tools-pq-ui', {
  env: ({ bin, data }) => {
    fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile))
    const keys = appKeysFor(bin)
    WINDOW = keys.window
    return { BRIDGE_TEST_PQ: CFG, BRIDGE_TEST_WINDOW_FILE: keys.file, BRIDGE_COMPUTER_NAME: 'Studio Mac', BRIDGE_TEST_CLIPBOARD: CLIP, BRIDGE_TEST_SECRET_MS: '2500' }
  },
})

const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const shot = async (p, name) => {
  await p.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.effect?.getComputedTiming?.().iterations !== Infinity).map((x) => x.finished.catch(() => {})))).catch(() => {})
  return shotNow(p, name)
}
const toTools = async (p) => { await p.locator('.rail-nav-btn', { hasText: 'Tools' }).click(); await p.waitForSelector('.tl-page .tl-tile', { timeout: 15000 }) }
const openPq = async (root) => { await root.locator('.tl-tile[data-tool="pq-check"]').click(); const d = root.locator('.tl-screen[data-tool="pq-check"]'); await d.locator('.pq-in').waitFor({ timeout: 10000 }); return d }
// Typed and checked, and seen through: running, then done.
// (Its new result, by when it was found: the one shown before it is "done" too.)
const keptAt = async () => (await kit.api('/tools/screen/pq-check')).kept?.[0]?.at || null
const checkIt = async (d, host, ms = 30000) => {
  const before = await keptAt()
  await d.locator('.pq-host input').fill(host)
  await d.locator('.pq-in .btn.primary').click()
  const at = await until(async () => { const x = await keptAt(); return x && x !== before ? x : null }, ms, 150)
  return at && until(async () => (await d.getAttribute('data-state')) === 'done' && (await d.getAttribute('data-at')) === at && (await d.locator('.pq-sum').count()) > 0, 10000, 150)
}
const rowsOf = (d) => d.locator('.pq-rows > li').evaluateAll((l) => l.map((e) => ({ role: e.dataset.role, tone: e.dataset.tone, k: e.querySelector('.pq-k')?.textContent, h: e.querySelector('.pq-h')?.textContent, v: e.querySelector('.pq-v')?.textContent, why: e.querySelector('.pq-why')?.textContent || null })))
const words = (s) => !/\b(E(CONN|TIMEDOUT|NOTFOUND|HOSTUNREACH|NETUNREACH|ADDR|AI_|PIPE)[A-Z_]*|ERR_[A-Z_]+|undefined|null|NaN)\b|\{[a-z]+\}/.test(s)

try {
  await kit.api('/setup', { name: 'Tester' })
  const win = (ctx) => asWindow(ctx, WINDOW)
  const { p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky', before: win })
  await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })

  await part('in Security, beside Password Generator', async () => {
    await toTools(p)
    const group = p.locator('.tl-group', { has: p.locator('.tl-group-name', { hasText: /security/i }) })
    const ids = await group.locator('.tl-tile[data-tool]').evaluateAll((l) => l.map((e) => e.dataset.tool))
    ok(ids.join() === 'pq-check,password', 'Post-Quantum Check and Password Generator in Security', ids)
    await p.locator('.tl-search input').fill('quantum')
    ok(await p.locator('.tl-tile[data-tool="pq-check"]').count() === 1, 'found by "quantum"')
    await p.locator('.tl-search input').fill('')
  })

  await part('before a check', async () => {
    const d = await openPq(p)
    const text = await d.innerText()
    ok(/Is it ready for “harvest now, decrypt later”\?/.test(text) && /Type a website and press Check/.test(text) && /example\.com, mail\.example\.com:587, git\.example\.com:22/.test(text), 'what it does and what to type', text)
    ok(await d.locator('.pq-host input').evaluate((e) => e === document.activeElement) && await d.locator('.pq-in .btn.primary').isDisabled() && /Studio Mac/.test(await d.locator('.modal-head').innerText()), 'the address field ready to type in (Check waits for it), and the computer it runs on named')
    ok(/Only a handshake with each address, as a browser starts one: nothing else is sent/.test(await d.locator('.modal-foot').innerText()) && !pq.checked().length, 'what it sends, said before it starts; nothing reached as it opens')
    await shot(p, `${tag}tools-pq-new`)
  })

  await part('Check: every address, and what to ask for', async () => {
    const d = p.locator('.tl-screen[data-tool="pq-check"]')
    ok(!!(await checkIt(d, 'example.test')), 'checked: its new result shown')
    const sum = await d.locator('.pq-sum').innerText()
    ok(/^5\/7/.test(sum.trim()) && /addresses take quantum-safe key exchange/.test(sum) && /api\.example\.test and mx2\.example\.test don't: what's sent to them could be saved now and read later\./.test(sum), 'how many take quantum-safe key exchange, and which don\'t, in words', sum)
    const rows = await rowsOf(d)
    const want = [
      ['Website', 'example.test', 'X25519MLKEM768 · TLS 1.3', 'good'], ['Website', 'www.example.test', 'SecP256r1MLKEM768 · TLS 1.3', 'good'],
      ['Sign-in', 'login.example.test', 'On your network: not checked', 'na'], ['API', 'api.example.test', 'X25519 only · TLS 1.2', 'bad'],
      ['Payment', 'pay.example.test', 'X25519MLKEM768 · TLS 1.3', 'good'], ['Mail', 'mx.example.test', 'X25519MLKEM768 · TLS 1.3 · STARTTLS', 'good'],
      ['Mail', 'mx2.example.test', 'No STARTTLS', 'bad'], ['SSH', 'example.test', 'mlkem768x25519-sha256', 'good'], ['Old TLS', 'api.example.test', 'TLS 1.0 and 1.1 still taken', 'bad'],
    ]
    const got = rows.map((r) => [r.k, r.h, r.v, r.tone])
    ok(JSON.stringify(got) === JSON.stringify(want), 'a row for each: the site and www, sign-in on a private address (not checked), the API, payment, mail with and without STARTTLS, SSH, and TLS 1.0 and 1.1 still taken', got)
    ok(/leads to this computer or your local network/.test(rows[2].why || ''), 'why the sign-in address isn\'t checked, under it', rows[2].why)
    const asks = await d.locator('.pq-asks .tl-tip').evaluateAll((l) => l.map((e) => [e.dataset.ask, e.querySelector('b').textContent]))
    ok(JSON.stringify(asks) === JSON.stringify([['pq', 'Turn on X25519MLKEM768 for api.example.test'], ['old', 'Turn off TLS 1.0 and 1.1 on api.example.test'], ['cert', 'Fix the certificate for api.example.test'], ['soon', 'Renew the certificate for pay.example.test'], ['starttls', 'Offer STARTTLS on mx2.example.test']]), 'what to ask whoever runs it for, each with why', asks)
    const certs = await d.locator('.pq-certs').innerText()
    ok(/ECDSA P-256 \(example\.test, api\.example\.test, pay\.example\.test, mx\.example\.test\); RSA 2048 \(www\.example\.test\)/.test(certs) && /Reported, not counted: no public quantum-safe certificates are issued yet\./.test(certs), 'the certificates\' kinds, reported, not counted', certs)
    ok(/Checked .* from Studio Mac · \d+ handshakes/.test(await d.locator('.pq-runs').innerText()), 'when, from which computer, and how many handshakes', await d.locator('.pq-runs').innerText())
    ok(words(await d.innerText()), 'nothing internal on it', await d.innerText())
    await shot(p, `${tag}tools-pq-done`)
    // Copy Report: the result as plain text.
    await p.evaluate(() => { window.copied = null; try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s) => { window.copied = s } }, configurable: true }) } catch { /* as it is */ } })
    await d.locator('.modal-foot .btn', { hasText: 'Copy Report' }).click()
    const copied = await until(() => p.evaluate(() => window.copied), 3000, 100)
    ok(/^Post-Quantum Check: example\.test\n/.test(copied || '') && /5 of 7 addresses take quantum-safe key exchange\./.test(copied) && /API: api\.example\.test: X25519 only · TLS 1\.2/.test(copied) && /- Turn on X25519MLKEM768 for api\.example\.test\./.test(copied) && /Certificates: ECDSA P-256/.test(copied), 'Copy Report: the result, as text', copied)
  })

  await part('checked again: the earlier one a click away', async () => {
    const d = p.locator('.tl-screen[data-tool="pq-check"]')
    ok(!!(await checkIt(d, 'shop.example.test:443')), 'one address with its port')
    const rows = await rowsOf(d)
    ok(rows.length === 2 && rows[0].k === 'Website' && rows[0].h === 'shop.example.test' && rows[1].v === 'TLS 1.0 and 1.1 refused' && /^1\/1/.test((await d.locator('.pq-sum').innerText()).trim()) && /It takes quantum-safe key exchange/.test(await d.locator('.pq-sum').innerText()), 'that one only, said for one: it takes quantum-safe key exchange, TLS 1.0 and 1.1 refused', rows)
    const earlier = d.locator('.pq-runs .link-btn')
    ok(/example\.test 5\/7/.test(await earlier.first().innerText()), 'the check before it, under it', await d.locator('.pq-runs').innerText())
    await earlier.first().click()
    ok(/^5\/7/.test((await d.locator('.pq-sum').innerText()).trim()), 'a click shows it again')
    await d.locator('.modal-head button[aria-label="Close"]').click()
    const again = await openPq(p)
    ok(await again.locator('.pq-host input').inputValue() === 'shop.example.test:443', 'opened again: the last address, ready to check again')
    await again.locator('.modal-head button[aria-label="Close"]').click()
  })

  await part('⌘K', async () => {
    await p.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k')
    await p.locator('.pal-input input').fill('post-quantum')
    await sleep(300)
    ok(/^Post-Quantum Check/.test(await p.locator('.pal-item').first().innerText()), 'found in ⌘K', await p.locator('.pal-item').first().innerText())
    await p.keyboard.press('Enter')
    ok(await p.locator('.tl-screen[data-tool="pq-check"]').waitFor({ timeout: 5000 }).then(() => true, () => false), 'and opens its screen')
    await p.keyboard.press('Escape')
  })

  await part('dark', async () => {
    const dk = await page(b, kit.url, { mode: 'dark', theme: 'sky', before: win })
    await dk.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await toTools(dk.p)
    const d = await openPq(dk.p)
    await d.locator('.pq-runs .link-btn').first().click()
    ok(!/255, 255, 255/.test(await d.evaluate((e) => getComputedStyle(e).backgroundColor)) && /^5\/7/.test((await d.locator('.pq-sum').innerText()).trim()), 'dark, with the last checks')
    await shot(dk.p, `${tag}tools-pq-done-dark`)
    ok(!dk.errors.length, 'no page errors in dark', dk.errors)
    await dk.ctx.close()
  })
  await part('Password Generator, as the design has it', async () => {
    await toTools(p)
    await p.locator('.tl-tile[data-tool="password"]').click()
    const d = p.locator('.tl-dialog[data-tool="password"]')
    await d.locator('.tl-pw-text').waitFor({ timeout: 8000 })
    const bar = await d.locator('.tl-pw-bar i').evaluate((e) => e.getBoundingClientRect().width / e.parentElement.getBoundingClientRect().width)
    ok(bar > 0.85 && bar <= 1 && /^Very strong: 18 characters, about 1\d\d bits$/.test(await d.locator('.tl-pw .tl-line').first().innerText()), 'how strong, on a bar and in words', bar)
    const slider = d.locator('.tl-slider input[type="range"]')
    ok(await slider.count() === 1 && /length\s*18/i.test(await d.locator('.tl-slider .na-label').innerText()), 'Length on a slider, its value beside it')
    await slider.fill('24')
    await until(async () => (await d.locator('.tl-pw-text').innerText()).length === 24, 3000, 100)
    ok((await d.locator('.tl-pw-text').innerText()).length === 24 && /length\s*24/i.test(await d.locator('.tl-slider .na-label').innerText()), 'moved: a password that long')
    await slider.fill('8')
    await until(async () => (await d.locator('.tl-pw-text').innerText()).length === 8, 3000, 100)
    ok(await d.locator('.tl-pw-bar.warn').count() === 1 && /^Fair: 8 characters/.test(await d.locator('.tl-pw .tl-line').first().innerText()), 'a short one: the bar says so too', await d.locator('.tl-pw .tl-line').first().innerText())
    await slider.fill('18')
    await shot(p, `${tag}tools-pq-password`)
    const pw = await d.locator('.tl-pw-text').innerText()
    await d.locator('.tl-pw button', { hasText: 'Copy' }).click()
    const said = await until(async () => { const l = await d.locator('.tl-pw .tl-line').allInnerTexts(); return l.length > 1 ? l.at(-1) : null }, 4000, 100)
    const c = clip()
    ok(c.text === pw && c.types.includes('org.nspasteboard.ConcealedType') && c.local === true && /stays out of clipboard history and goes to none of your other devices/.test(said || ''), 'Copy: on the computer\'s clipboard, marked as a password and kept to this computer, and said', { types: c.types, said })
    ok(withheld({ os: 'mac', types: c.types }) === 'concealed', 'Pass It (and clipboard history) leave it alone: it\'s withheld as a password manager\'s is')
    ok(await until(() => clip().kind === 'empty', 6000, 200), 'off the clipboard again after its time')
    // Copied again, then something else copied over it: that's left as it is.
    await d.locator('.tl-pw button', { hasText: 'Copy' }).click()
    await until(() => clip().text, 3000, 100)
    fs.writeFileSync(CLIP, JSON.stringify({ ...clip(), count: clip().count + 1, types: ['public.utf8-plain-text'], text: 'copied since' }))
    await sleep(3500)
    ok(clip().text === 'copied since', 'something copied since is never cleared')
    await d.locator('.modal-foot .btn.primary', { hasText: 'Done' }).click()
    // Only the window: a program with the key, or a browser tab, is refused; Windows' marks.
    const r = await fetch(`${kit.url}/api/tools/password/copy`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'hunter22' }) })
    ok(r.status === 403 && !clip().text?.includes('hunter22'), 'a program with the key can\'t put a password there', r.status)
    fs.writeFileSync(CLIP, JSON.stringify({ os: 'windows', count: 9, types: [], kind: 'empty' }))
    const w = await windowFetch(WINDOW)(`${kit.url}/api/tools/password/copy`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'tq8-Rv2#mKx9' }) }).then((x) => x.json())
    ok(w.clears > 0 && ['ExcludeClipboardContentFromMonitorProcessing', 'CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard'].every((x) => clip().types.includes(x)) && clip().history === 0 && !!withheld({ os: 'windows', types: clip().types, history: 0 }), 'on Windows: kept out of clipboard history and the cloud clipboard', clip())
    // A copy that couldn't be made leaves the password copied before it to come off in its time.
    const copy = (text) => windowFetch(WINDOW)(`${kit.url}/api/tools/password/copy`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })
    fs.writeFileSync(CLIP, JSON.stringify({ os: 'mac', count: 20, types: [], kind: 'empty' }))
    const first = await copy('first-Pw-1').then((x) => x.json())
    const kept = clip()
    fs.rmSync(CLIP)
    fs.mkdirSync(CLIP) // (the clipboard can't be written just now)
    const second = await copy('second-Pw-2').then((x) => x.status)
    fs.rmdirSync(CLIP)
    fs.writeFileSync(CLIP, JSON.stringify(kept))
    ok(first.clears > 0 && kept.text === 'first-Pw-1' && second >= 400 && await until(() => clip().kind === 'empty', 6000, 200), 'a copy that couldn\'t be made: the password copied before it still comes off in its time', { second, clip: clip() })
  })
  ok(!errors.length, 'no page errors', errors)

  await part('in a browser tab: Check is the window\'s and the phone\'s', async () => {
    const tab = await page(b, kit.url, { mode: 'light', theme: 'sky' })
    await tab.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await toTools(tab.p)
    const d = await openPq(tab.p)
    ok(await d.locator('.pq-in .btn.primary').isDisabled() && /Post-Quantum Check runs in this computer's own Bridge AI window, or on your phone\./.test(await d.locator('[data-why="person"]').innerText()) && await d.locator('.pq-sum').count() === 1, 'what was found is shown, Check is off, and it says where it works')
    await shot(tab.p, `${tag}tools-pq-tab`)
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
    const dev = await until(async () => (await kit.api('/relay')).devices.find((x) => !before.has(x.id) && x.kind !== 'computer'), 15000, 200)
    if (dev) await until(() => kit.api(`/relay/devices/${dev.id}/keep`, {}).then(() => true, () => false), 10000, 200)
    const fr = frame()
    const pic = async (name) => { await fr.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.effect?.getComputedTiming?.().iterations !== Infinity).map((x) => x.finished.catch(() => {})))).catch(() => {}); await sleep(200); await shotNow(ph, name) }
    // (When it didn't: how far the phone page got, and what broke if Bridge AI broke in it.)
    const saw = async () => ({ opened: !!opened, paired: !!dev, broke: (await fr?.locator('.crash-screen').count().catch(() => 0)) ? await fr.locator('.crash-msg').innerText().catch(() => '?') : null, ...(await phoneSaw(ph)) })
    return { ctx, ph, fr, errs, ok: !!opened && !!dev, pic, saw: opened && dev ? null : await saw() }
  }
  for (const mode of ['light', 'dark']) {
    await part(`on a phone (${mode})`, async () => {
      const ph = await phonePage(mode)
      ok(ph.ok, `paired through the relay: the phone shows Bridge AI from the computer (${mode})`, ph.saw)
      if (!ph.ok) { await ph.ctx.close(); return }
      await tapPlace(ph.fr, 'tools', { timeout: 25000 })
      await ph.fr.locator('.tl-page .tl-tile').first().waitFor({ timeout: 15000 })
      const d = await openPq(ph.fr)
      ok(/Checked from Studio Mac: the addresses are reached from there, not from this phone\./.test(await d.innerText()) && !(await d.locator('.pq-in .btn.primary').isDisabled()), 'it says it\'s checked from the computer, and Check is on (a phone of yours is you)', await d.locator('.pq-hint').innerText().catch(() => ''))
      if (mode === 'light') {
        const from = pq.hits.length
        ok(!!(await checkIt(d, 'example.test:8443')) && pq.checked(from).length > 0 && /^1\/1/.test((await d.locator('.pq-sum').innerText()).trim()), 'a check started on the phone: run on the computer, its result on the phone')
      } else await d.locator('.pq-runs .link-btn').first().click().catch(() => {})
      const faults = await phoneFaults(ph.fr, '.tl-screen')
      const wide = await ph.fr.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
      ok(!wide && !faults.wider && !faults.past?.length && !faults.sideways?.length, `nothing wider than the screen (${mode})`, faults)
      await ph.pic(`${tag}tools-pq-phone-${mode}`)
      // The whole check's rows, stacked.
      if (mode === 'light') {
        const big = d.locator('.pq-runs .link-btn', { hasText: 'example.test 5/7' }).first()
        if (await big.count()) {
          await big.click()
          const f2 = await phoneFaults(ph.fr, '.tl-screen')
          ok(!f2.wider && !f2.past?.length, 'the whole check fits the phone too', f2)
          await ph.pic(`${tag}tools-pq-phone-whole`)
        }
      }
      ok(!ph.errs.length, `no page errors on the phone (${mode})`, ph.errs)
      await ph.ctx.close()
    })
  }

  // Minimized while it checks (last: it's the latest check after it).
  await part('minimized while it checks', async () => {
    await toTools(p)
    const d = await openPq(p)
    await d.locator('.pq-host input').fill('slow.example.test')
    await d.locator('.pq-in .btn.primary').click()
    await until(async () => (await d.getAttribute('data-state')) === 'running', 5000, 50)
    ok(await d.locator('.modal-head button[aria-label="Minimize"]').isVisible() && await d.locator('.pq-in .btn', { hasText: 'Minimize' }).isVisible(), 'checking: Minimize in its head beside Close, and beside Stop')
    await d.locator('.pq-in .btn', { hasText: 'Minimize' }).click()
    await d.waitFor({ state: 'detached', timeout: 5000 })
    const c = p.locator('.tl-tray .tl-card', { hasText: 'Post-Quantum Check' })
    ok(await c.getAttribute('data-state') === 'running' && !(await p.locator('.modal-backdrop').count()), 'minimized: the screen gone, the check going on in the tray')
    ok(!!(await until(async () => (await c.getAttribute('data-state')) === 'done', 30000, 150)) && /Post-Quantum Check is done\./.test(await p.locator('.tl-toast').innerText().catch(() => '')), 'it finishes, and the window says so', await c.innerText())
    await c.locator('.btn', { hasText: 'Open' }).click()
    const back = p.locator('.tl-screen[data-tool="pq-check"]')
    await back.waitFor({ timeout: 5000 })
    await until(async () => (await back.getAttribute('data-state')) === 'done' && (await back.locator('.pq-rows').count()) > 0, 5000, 100)
    ok(await back.getAttribute('data-state') === 'done' && /slow\.example\.test/.test(await back.locator('.pq-rows').innerText().catch(() => '')), 'Open: its screen again, with what it found', await back.innerText())
    await back.locator('.modal-head button[aria-label="Close"]').click()
    ok(!(await p.locator('.tl-tray .tl-card', { hasText: 'Post-Quantum Check' }).count()), 'closed: seen, out of the tray')
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally {
  await b.close()
  kit.stop()
  relay.stop()
  pq.stop()
  fs.rmSync(DIR, { recursive: true, force: true })
}
process.exit(done().fail ? 1 : 0)
