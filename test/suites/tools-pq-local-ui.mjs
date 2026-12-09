// Post-Quantum Check's This Computer (src/components/tools/SecurityLocal.jsx) in the browser named by
// BRIDGE_TEST_BROWSER: in this computer's own app window (light and dark, at 1440 px), a plain
// browser tab, and a phone paired through the relay stand-in (390 px, light and dark), with the
// computer's programs stood in for (stand-ins/pq-local.cjs, as tools-pq-local has them) and its home
// the kit's own: never this computer's settings, never the network.
//   The tabs: A Website first, This Computer beside it. Before a check: what it reads, and Check.
//   Check: how many areas are quantum-secure, the two fixes first, a row for each area with what it
//   found and what that means, steps to copy (Homebrew's curl, Git over SSH), each with Copy.
//   Fix It…: the lines it adds shown whole, and how it's kept safe; Cancel changes nothing; Fix It:
//   said, SSH quantum-secure, Undo beside it; Undo: the file as it was. Apple's the same way.
//   Needs You (after an update): the card, and Open at This Computer. In a browser tab: what was
//   found, Check off, and where it works. On a computer that isn't a Mac: SSH alone, and why. On the phone: the computer's result, each fix shown (never
//   made) and said to be made at the computer, a fix sent from the phone refused; Check Again from
//   the phone, run on the computer; nothing wider than the screen. Words, never codes. Checked by
//   itself after an update with a config that runs commands (Match exec): none run, SSH's row says
//   why and to Check Again, which checks it.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startRelay, checks, until, sleep, browser, page, shot as shotNow, phoneFaults, phoneNotes, phoneSaw, appKeysFor, asWindow, windowFetch, tapPlace, OUT, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('tools-pq-local-ui')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const DIR = path.join(OUT, `tools-pq-local-ui-${process.env.BRIDGE_TEST_BROWSER || 'chromium'}-${process.pid}`)
fs.rmSync(DIR, { recursive: true, force: true })

// ---------- The computer: a Mac as many are ----------
const bin = path.join(DIR, 'bin')
const apps = path.join(DIR, 'Applications')
const git = path.join(DIR, 'CommandLineTools', 'git')
for (const d of [bin, apps, path.dirname(git)]) fs.mkdirSync(d, { recursive: true })
fs.writeFileSync(git, '')
const SRC = fs.readFileSync(path.join(TEST, 'stand-ins', 'pq-local.cjs'))
for (const n of ['ssh', 'curl', 'defaults', 'plutil', 'sw_vers', 'nscurl']) {
  fs.writeFileSync(path.join(bin, `${n}.cjs`), SRC)
  fs.writeFileSync(path.join(bin, n), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, `${n}.cjs`)}" "$@"\n`, { mode: 0o755 })
}
const SYS = path.join(DIR, 'ssh_config')
fs.writeFileSync(SYS, 'Host *\n  SendEnv LANG LC_*\n  KexAlgorithms curve25519-sha256,ecdh-sha2-nistp256,mlkem768x25519-sha256,sntrup761x25519-sha512\n')
const STATE = path.join(bin, 'state.json')
const TLS = 'com.apple.network.tls'
fs.writeFileSync(STATE, JSON.stringify({ ssh: { system: SYS, version: 'OpenSSH_10.2p1' }, github: { reach: true }, apple: { reach: true }, macos: '26.1', defaults: { [TLS]: { AllowPQTLSFallback: { value: '1', type: 'boolean' } } } }))
const state = () => JSON.parse(fs.readFileSync(STATE, 'utf8'))
for (const [name, v] of [['Google Chrome.app', '147.0.7720.12'], ['Firefox.app', '138.0.1']]) {
  fs.mkdirSync(path.join(apps, name, 'Contents'), { recursive: true })
  fs.writeFileSync(path.join(apps, name, 'Contents', 'Info.plist'), `<plist><dict><key>CFBundleShortVersionString</key><string>${v}</string></dict></plist>`)
}
const CFG = path.join(DIR, 'pq-local.json')
fs.writeFileSync(CFG, JSON.stringify({ bin, os: 'darwin', darwin: 25, sshSystem: SYS, path: [bin], brew: [path.join(DIR, 'homebrew')], apps: [apps], managed: path.join(DIR, 'Managed'), library: path.join(DIR, 'Library'), git: [git], sshd: null, shell: '/bin/zsh', ms: { watch: 600000 } }))

const relay = await startRelay('tools-pq-local-ui')
let WINDOW = null
const kit = await startKit('tools-pq-local-ui', {
  env: ({ bin: kitBin, data }) => {
    fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile))
    // What the last start found after macOS's update: SSH classical first again (Needs You's card).
    fs.writeFileSync(path.join(data, 'pq-local.json'), JSON.stringify({ fixes: {}, notice: { at: new Date().toISOString(), after: 'macos', was: '26.0', now: '26.1', areas: ['ssh'] } }))
    const keys = appKeysFor(kitBin)
    WINDOW = keys.window
    return { BRIDGE_TEST_PQ_LOCAL: CFG, BRIDGE_TEST_WINDOW_FILE: keys.file, BRIDGE_COMPUTER_NAME: 'Studio Mac' }
  },
})
const CONFIG = path.join(kit.home, '.ssh', 'config')
const ORIGINAL = 'Host box\n  HostName 10.0.0.2\n  User me\n'
fs.mkdirSync(path.dirname(CONFIG), { recursive: true })
fs.writeFileSync(CONFIG, ORIGINAL, { mode: 0o600 })
const conf = () => fs.readFileSync(CONFIG, 'utf8')

const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const shot = async (p, name) => {
  await p.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.effect?.getComputedTiming?.().iterations !== Infinity).map((x) => x.finished.catch(() => {})))).catch(() => {})
  return shotNow(p, name)
}
const toTools = async (p) => { await p.locator('.rail-nav-btn', { hasText: 'Tools' }).click(); await p.waitForSelector('.tl-page .tl-tile', { timeout: 15000 }) }
const openHere = async (root) => {
  await root.locator('.tl-tile[data-tool="pq-check"]').click()
  const d = root.locator('.tl-screen[data-tool="pq-check"]')
  await d.locator('.tl-tabs [data-tab="here"]').click({ timeout: 10000 })
  await d.locator('.pq-local').waitFor({ timeout: 10000 })
  return d
}
const rowsOf = (d) => d.locator('.pq-local .pq-rows > li').evaluateAll((l) => l.map((e) => ({ area: e.dataset.area, tone: e.dataset.tone, k: e.querySelector('.pq-k')?.textContent, v: e.querySelector('.pq-v')?.textContent, why: e.querySelector('.pq-why')?.textContent || '' })))
const checked = async (d) => { const before = await d.locator('.pq-local').getAttribute('data-at'); await d.locator('.modal-foot .btn', { hasText: /^Check( Again)?$/ }).click(); return until(async () => { const at = await d.locator('.pq-local').getAttribute('data-at'); return at && at !== before && (await d.locator('.pq-local').getAttribute('data-state')) === 'done' }, 20000, 150) }
const words = (s) => !/\b(E[A-Z]{4,}|ERR_[A-Z_]+|undefined|null|NaN|pq-tmp|BRIDGE_)\b|\{[a-z]+\}/.test(s)

try {
  await kit.api('/setup', { name: 'Tester' })
  const win = (ctx) => asWindow(ctx, WINDOW)
  const { p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky', before: win })
  await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })

  await part('the tabs, and before a check', async () => {
    await toTools(p)
    await p.locator('.tl-tile[data-tool="pq-check"]').click()
    const d = p.locator('.tl-screen[data-tool="pq-check"]')
    await d.locator('.pq-in').waitFor({ timeout: 10000 })
    const tabs = await d.locator('.tl-tabs [role="tab"]').evaluateAll((l) => l.map((e) => [e.textContent, e.getAttribute('aria-selected')]))
    ok(JSON.stringify(tabs) === JSON.stringify([['A Website', 'true'], ['This Computer', 'false']]), 'A Website first, This Computer beside it', tabs)
    await d.locator('.tl-tabs [data-tab="here"]').click()
    await d.locator('.pq-local').waitFor({ timeout: 10000 })
    const text = await d.innerText()
    ok(/Where does Studio Mac still start with classical key exchange\?/.test(text) && /reads SSH's settings, Terminal's curl, Git, Remote Login, Apple's fallback switch and the browsers, and changes nothing/.test(text) && await d.locator('.modal-foot .btn.primary', { hasText: 'Check' }).isEnabled(), 'before a check: what it reads, that it changes nothing, and Check', text)
    ok(!fs.existsSync(path.join(bin, 'calls.log')), 'nothing run as it opens')
    await shot(p, `${tag}tools-pq-local-new`)
  })

  await part('Check: the fixes first, a row for each area, steps to copy', async () => {
    const d = p.locator('.tl-screen[data-tool="pq-check"]')
    ok(!!(await checked(d)), 'checked: its result shown')
    const sum = await d.locator('.pq-local .pq-sum').innerText()
    ok(/^2\/6/.test(sum.trim()) && /areas quantum-secure/.test(sum) && /2 fixes ready · Terminal's curl and Git over HTTPS have steps to copy/.test(sum), 'how many areas are quantum-secure, the fixes ready and the steps to copy', sum)
    const fixes = await d.locator('.pq-fixes .tl-tip').evaluateAll((l) => l.map((e) => [e.dataset.fix, e.querySelector('b').textContent, e.querySelector('.btn').textContent]))
    ok(JSON.stringify(fixes) === JSON.stringify([['ssh', 'SSH offers post-quantum key exchange first', 'Fix It…'], ['apple', 'Apple\'s apps stop falling back to classical', 'Fix It…']]) && await d.locator('.pq-local > *').evaluateAll((l) => l.findIndex((e) => e.classList.contains('pq-fixes')) < l.findIndex((e) => e.classList.contains('pq-rows'))), 'the two fixes first, above the areas', fixes)
    const rows = await rowsOf(d)
    const want = [['ssh', 'SSH', 'Classical first · curve25519-sha256', 'bad'], ['curl', 'Terminal\'s curl', 'Classical · LibreSSL 3.3.6', 'bad'], ['git', 'Git over HTTPS', 'Classical · steps to copy', 'warn'], ['sshd', 'SSH server', 'Off', 'good'], ['apple', 'Apple & Safari', 'Fallback on · set by you', 'bad'], ['browsers', 'Browsers', 'Report only · OK', 'good']]
    ok(JSON.stringify(rows.map((r) => [r.area, r.k, r.v, r.tone])) === JSON.stringify(want), 'a row for each area: what it found', rows.map((r) => [r.area, r.k, r.v, r.tone]))
    ok(/SSH offers curve25519-sha256 first, so a server that takes both uses it/.test(rows[0].why) && /macOS's own curl \(LibreSSL 3\.3\.6\)/.test(rows[1].why) && /Remote Login is off/.test(rows[3].why) && /AllowPQTLSFallback lets Safari and Apple's apps fall back/.test(rows[4].why) && /Chrome 147 and Firefox 138 offer X25519MLKEM768/.test(rows[5].why), 'and what each means, in plain words', rows.map((r) => r.why))
    const steps = await d.locator('.pq-step').evaluateAll((l) => l.map((e) => [e.dataset.steps, e.querySelector('b').textContent, [...e.querySelectorAll('code')].map((c) => c.textContent)]))
    ok(steps.length === 2 && steps[0][0] === 'curl' && steps[0][2].join('\n') === 'brew install curl\necho \'export PATH="' + path.join(DIR, 'homebrew') + '/opt/curl/bin:$PATH"\' >> ~/.zshrc' && steps[1][0] === 'git' && steps[1][2].includes('git config --global url."git@github.com:".insteadOf "https://github.com/"'), 'steps to copy, not changes made: Homebrew\'s curl and Git over SSH', steps) // private-ok: Git's SSH form of GitHub's address, not a person's
    ok(await d.locator('.pq-step .pq-cmd button').count() === steps.reduce((n, x) => n + x[2].length, 0), 'each step with Copy')
    ok(/Checked .* on Studio Mac · macOS 26\.1/.test(await d.locator('.pq-local .pq-runs').innerText()) && words(await d.innerText()), 'when, on which computer and macOS; nothing internal on it', await d.locator('.pq-local .pq-runs').innerText())
    ok(conf() === ORIGINAL, 'a check changes nothing')
    await shot(p, `${tag}tools-pq-local-done`)
  })

  await part('Needs You after an update, and Open', async () => {
    await p.locator('.tl-screen[data-tool="pq-check"] .modal-head button[aria-label="Close"]').click()
    await p.locator('.top-right .needs-chip').click({ timeout: 20000 })
    const card = p.locator('.ny-panel .ny-item.t-security')
    ok(!!(await until(() => card.isVisible(), 15000)) && /SSH starts with classical key exchange again, after the macOS update \(26\.0 to 26\.1\)\./.test(await card.innerText()), 'Needs You: what starts classical again, after which update', await card.innerText().catch(() => ''))
    await shot(p, `${tag}tools-pq-local-needs-you`)
    await card.locator('button', { hasText: 'Open Post-Quantum Check' }).click()
    const d = p.locator('.tl-screen[data-tool="pq-check"][data-tab="here"]')
    ok(await d.waitFor({ timeout: 8000 }).then(() => true, () => false), 'Open: Post-Quantum Check at This Computer')
  })

  await part('Fix It: shown whole first, then made; Undo', async () => {
    const d = p.locator('.tl-screen[data-tool="pq-check"]')
    await d.locator('.pq-local').waitFor({ timeout: 8000 })
    await d.locator('.pq-fixes [data-fix="ssh"] .btn').click()
    const c = d.locator('.pq-confirm[data-fix="ssh"]')
    await c.waitFor({ timeout: 5000 })
    const lines = await c.locator('.pq-diff .add').allInnerTexts()
    ok(lines.length === 4 && lines[0].startsWith('+ # Added by Bridge AI') && lines[1].trim() === '+ Match all' && lines[2].trim() === '+   KexAlgorithms ^mlkem768x25519-sha256,sntrup761x25519-sha512,sntrup761x25519-sha512@openssh.com' && /Added at the end of ~\/\.ssh\/config/.test(await c.textContent()), 'Fix It…: the lines it adds, shown whole, and where', lines) // private-ok: SSH key exchanges' names (OpenSSH's own), not an address
    ok(/Checked with ssh -G before it's saved, with a backup only you can read first\. Tested against GitHub with no keys sent, and put back by itself if GitHub stops connecting/.test(await c.innerText()) && /never your keys or known_hosts/.test(await d.locator('.modal-foot').innerText()), 'and how it\'s kept safe')
    await shot(p, `${tag}tools-pq-local-fix`)
    await d.locator('.modal-foot .btn', { hasText: 'Cancel' }).click()
    ok(conf() === ORIGINAL && await d.locator('.pq-fixes').count() === 1, 'Cancel: nothing changed')
    await d.locator('.pq-fixes [data-fix="ssh"] .btn').click()
    await d.locator('.modal-foot .btn.primary', { hasText: 'Fix It' }).click()
    const said = d.locator('.pq-local [data-said="fixed"]')
    ok(!!(await until(() => said.isVisible(), 20000)) && /SSH offers post-quantum key exchange first now\. GitHub took mlkem768x25519-sha256, with no keys sent\./.test(await said.innerText()), 'made: said, and how GitHub answered', await said.innerText().catch(() => ''))
    const rows = await rowsOf(d)
    ok(rows[0].v === 'mlkem768x25519-sha256' && rows[0].tone === 'good' && conf().startsWith(ORIGINAL) && /Match all\n {2}KexAlgorithms \^mlkem768x25519-sha256/.test(conf()) && /SSH: fixed .*, with a backup only you can read\.\s*Undo/.test(await d.locator('.pq-fixed').innerText()), 'SSH quantum-secure now, the block at the end of the file, and Undo beside it', await d.locator('.pq-fixed').innerText().catch(() => ''))
    await d.locator('.pq-fixes [data-fix="apple"] .btn').click()
    ok(/- AllowPQTLSFallback = 1/.test(await d.locator('.pq-confirm[data-fix="apple"] .pq-diff').innerText()), 'Apple\'s: the setting it clears, shown first')
    await d.locator('.modal-foot .btn.primary', { hasText: 'Fix It' }).click()
    await until(() => d.locator('[data-said="fixed"]').isVisible(), 20000)
    ok(!state().defaults[TLS].AllowPQTLSFallback && (await rowsOf(d))[4].tone === 'good' && /^4\/6/.test((await d.locator('.pq-local .pq-sum').innerText()).trim()), 'Apple\'s fallback cleared: 4 of 6 now')
    await shot(p, `${tag}tools-pq-local-fixed`)
    await d.locator('.pq-fixed [data-fixed="ssh"] .link-btn', { hasText: 'Undo' }).click()
    ok(!!(await until(() => d.locator('[data-said="undone"]').isVisible(), 20000)) && conf() === ORIGINAL && /Undone: ~\/\.ssh\/config is as it was before\./.test(await d.locator('[data-said="undone"]').innerText()), 'Undo: the file as it was, said')
    await d.locator('.pq-fixed [data-fixed="apple"] .link-btn', { hasText: 'Undo' }).click()
    ok(!!(await until(() => state().defaults[TLS].AllowPQTLSFallback?.value === '1', 20000)), 'and Apple\'s set again as it was')
    ok(!errors.length, 'no page errors', errors)
  })

  await part('dark', async () => {
    const dk = await page(b, kit.url, { mode: 'dark', theme: 'sky', before: win })
    await dk.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await toTools(dk.p)
    const d = await openHere(dk.p)
    await until(async () => (await d.locator('.pq-local').getAttribute('data-state')) === 'done', 8000)
    ok(!/255, 255, 255/.test(await d.evaluate((e) => getComputedStyle(e).backgroundColor)) && await d.locator('.pq-local .pq-rows > li').count() === 6, 'dark, with the last check')
    await shot(dk.p, `${tag}tools-pq-local-done-dark`)
    await d.locator('.pq-fixes [data-fix="ssh"] .btn').click()
    await shot(dk.p, `${tag}tools-pq-local-fix-dark`)
    ok(!dk.errors.length, 'no page errors in dark', dk.errors)
    await dk.ctx.close()
  })

  await part('in a browser tab: what was found, Check off', async () => {
    const tab = await page(b, kit.url, { mode: 'light', theme: 'sky' })
    await tab.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await toTools(tab.p)
    const d = await openHere(tab.p)
    await until(async () => (await d.locator('.pq-local').getAttribute('data-state')) === 'done', 8000)
    ok(await d.locator('.modal-foot .btn', { hasText: 'Check Again' }).isDisabled() && /Post-Quantum Check runs in this computer's own Bridge AI window, or on your phone\./.test(await d.locator('[data-why="person"]').innerText()) && await d.locator('.pq-fixes .btn', { hasText: 'Show' }).count() === 2, 'what was found, Check off, the fixes only shown, and where it works')
    await tab.ctx.close()
  })

  await part('on a computer that isn\'t a Mac: SSH alone, and why', async () => {
    const cfg = JSON.parse(fs.readFileSync(CFG, 'utf8'))
    fs.writeFileSync(CFG, JSON.stringify({ ...cfg, os: 'linux' }))
    try {
      await p.locator('.tl-screen .modal-head button[aria-label="Close"]').click({ timeout: 2000 }).catch(() => {})
      await toTools(p)
      const d = await openHere(p)
      ok(!!(await checked(d)), 'checked')
      const rows = await rowsOf(d)
      ok(rows.length === 1 && rows[0].area === 'ssh' && /Terminal's curl, Git, Remote Login, Apple's apps and the browsers are checked on a Mac: on this computer, SSH is what there is to check\./.test(await d.locator('[data-why="mac"]').innerText()) && /^0\/1/.test((await d.locator('.pq-local .pq-sum').innerText()).trim()), 'SSH alone, the rest hidden, and why', rows.map((r) => r.area))
      await shot(p, `${tag}tools-pq-local-linux`)
      await d.locator('.modal-head button[aria-label="Close"]').click()
    } finally {
      // (A Mac again, checked as one, for the phone.)
      fs.writeFileSync(CFG, JSON.stringify(cfg))
      await windowFetch(WINDOW)(`${kit.url}/api/tools/pq-local/check`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    }
  })

  // ---------- On a phone paired through the relay ----------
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
      const d = await openHere(ph.fr)
      await until(async () => (await d.locator('.pq-local').getAttribute('data-state')) === 'done', 8000)
      ok(await d.locator('.pq-local .pq-rows > li').count() === 6 && await d.locator('.pq-fixes .btn', { hasText: 'Fix It' }).count() === 0 && /Fixes are made in Bridge AI's own window on Studio Mac\./.test(await d.locator('.pq-fixes').innerText()), 'the computer\'s result; each fix said to be made at the computer, never Fix It here', await d.locator('.pq-fixes').innerText().catch(() => ''))
      if (mode === 'light') {
        const was = await d.locator('.pq-local').getAttribute('data-at')
        await d.locator('.modal-foot .btn', { hasText: 'Check Again' }).click()
        ok(!!(await until(async () => { const at = await d.locator('.pq-local').getAttribute('data-at'); return at && at !== was }, 20000, 200)), 'Check Again from the phone: run on the computer, its result here')
        const sent = await ph.fr.evaluate(async () => { const r = await fetch('/api/tools/pq-local/fix', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fix: 'apple' }) }); return [r.status, (await r.json().catch(() => ({}))).code] })
        ok(sent[0] === 403 && sent[1] === 'person' && state().defaults[TLS].AllowPQTLSFallback?.value === '1' && conf() === ORIGINAL, 'a fix sent from the phone anyway: refused, nothing changed', sent)
      }
      const faults = await phoneFaults(ph.fr, '.tl-screen')
      const wide = await ph.fr.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
      ok(!wide && !faults.wider && !faults.past?.length && !faults.sideways?.length, `nothing wider than the screen (${mode})`, faults)
      await ph.pic(`${tag}tools-pq-local-phone-${mode}`)
      await d.locator('.pq-fixes [data-fix="ssh"] .btn', { hasText: 'Show' }).click()
      const c = d.locator('.pq-confirm[data-fix="ssh"]')
      ok(await c.waitFor({ timeout: 5000 }).then(() => true, () => false) && await d.locator('.modal-foot .btn', { hasText: 'Fix It' }).count() === 0 && /Fixes are made in Bridge AI's own window on Studio Mac\./.test(await c.innerText()), 'Show: the lines it would add, and Back, never Fix It', await c.innerText().catch(() => ''))
      const f2 = await phoneFaults(ph.fr, '.tl-screen')
      ok(!f2.wider && !f2.past?.length, `the fix shown fits the phone (${mode})`, f2)
      await ph.pic(`${tag}tools-pq-local-phone-fix-${mode}`)
      ok(!ph.errs.length, `no page errors on the phone (${mode})`, ph.errs)
      await ph.ctx.close()
    })
  }

  // ---------- Checked by itself after an update, with a config that runs commands ----------
  await part('checked by itself after an update: SSH waits for you when your config runs commands', async () => {
    const ran = path.join(DIR, 'ran.log')
    fs.writeFileSync(CONFIG, `Match exec "echo x >> '${ran}'"\n  User me\n${ORIGINAL}`, { mode: 0o600 })
    const cfg = JSON.parse(fs.readFileSync(CFG, 'utf8'))
    await kit.restart(() => {
      fs.writeFileSync(CFG, JSON.stringify({ ...cfg, ms: { ...cfg.ms, watch: 300 } }))
      fs.writeFileSync(STATE, JSON.stringify({ ...state(), macos: '26.2' }))
    })
    const looked = await until(async () => (await kit.api('/tools/pq-local')).last?.macos === '26.2', 15000, 200)
    ok(!!looked && !fs.existsSync(ran), 'checked by itself after macOS\'s update, and not one command of yours run')
    const w = await page(b, kit.url, { mode: 'light', theme: 'sky', before: win })
    await w.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await toTools(w.p)
    const d = await openHere(w.p)
    await until(async () => (await d.locator('.pq-local').getAttribute('data-state')) === 'done', 8000)
    const ssh = (await rowsOf(d)).find((r) => r.area === 'ssh')
    ok(ssh?.v === 'Check to see' && ssh.tone === 'na' && /your SSH config runs commands \(Match exec\), which Bridge AI runs only in a check you start\. Check Again to see it\./.test(ssh.why) && words(ssh.why), 'its SSH row: not checked by itself, why, and what to do', ssh)
    await shot(w.p, `${tag}tools-pq-local-exec`)
    ok(!!(await checked(d)) && (await rowsOf(d)).find((r) => r.area === 'ssh')?.v === 'Classical first · curve25519-sha256' && fs.existsSync(ran), 'Check Again: a check you start, SSH checked (its Match exec run, as ssh runs it)')
    ok(!w.errors.length, 'no page errors', w.errors)
    await w.ctx.close()
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally {
  await b.close()
  kit.stop()
  relay.stop()
  fs.rmSync(DIR, { recursive: true, force: true })
}
process.exit(done().fail ? 1 : 0)
