// A brand-new computer, in the browser named by BRIDGE_TEST_BROWSER, on a desktop and a phone: the
// first run, one page with one button (Onboarding.jsx), with nothing installed (its title, the agents
// to set up, the rest folded away, nothing asked, and someone part-way through the steps it was until
// 3.31 on it too), with Claude Code ready and projects found (Review, and Import and start); one
// agent's Set up from nothing to Ready (the kit's stand-in installer runs, never the real one), its
// sign-in's steps with no terminal on screen, Cancel, Set up all, and Node.js first where it's needed,
// from a stand-in nodejs.org, on Windows too (and a download that doesn't match its checksum said on
// the row, with Try again); closing setup, Home with nothing to talk to, New agent, a chat with any
// model once a key is in, and a key the provider turns down. Home as Bridge AI starts (on): a new
// install's first window, setup done, opens at Home on a desktop and a phone, as there's nowhere to go
// back to. Where setup ends: New, when there's something to talk to, else Home (Today's brief not
// counting the Chief of Staff it started as one of yours); and New (and Home's tile) with an agent
// signed out: sign in first, with Sign in. What Enter said with nothing to talk to going once the
// words change. How many clicks it takes from a fresh install to a first message, three ways.
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { startKit, startModel, checks, until, browser, page, shot, noServiceWorker, IS_WIN, IS_MAC, TEST, devToolsStandIn, listening } from '../lib/harness.mjs'
import { openPicker, pickerRows, pickerSide, pickerSides } from '../lib/picker.mjs'
import { signInScreen, firstRun, SIGN_IN_ENDED } from '../../server/firstrun.js'

const { ok, skip, done } = checks('new-install')

// Signing in as Claude Code and Codex do (stand-ins/claude.cjs, stand-ins/codex.cjs), signed out,
// with the stand-in open first on the PATH (bin/opened.log): no real browser opens. Their sign-in
// pages are never reached from the test's browser either (noSignInPages).
const logOf = (dir, f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8').trim().split('\n').filter(Boolean) } catch { return [] } }
const openedBy = (k) => logOf(k.bin, 'opened.log')
const signedOut = (k) => {
  fs.mkdirSync(path.join(k.home, '.claude'), { recursive: true })
  fs.writeFileSync(path.join(k.home, '.claude', 'stand-in-signed-out'), '')
  fs.rmSync(path.join(k.home, '.claude', '.credentials.json'), { force: true })
}
const standInSignIns = (k) => { k.program('open', fs.readFileSync(path.join(TEST, 'stand-ins', 'open.cjs'), 'utf8')); fs.writeFileSync(path.join(k.home, 'claude-login.json'), '{}'); signedOut(k) }
const noSignInPages = (c) => c.route(/^https:\/\/(claude\.com|claude\.ai|platform\.claude\.com|auth\.openai\.com)\//, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>A sign-in page (a test)</title>' }))
const signInTabs = async (k) => ((await k.api('/fleet')).tabs || []).filter((x) => /^Sign in: /.test(x.label))
// What a sign-in's tab shows last (when it didn't close as it should have): the last lines of its
// screen that say anything (a screen's bottom rows are empty while what ran is near its top; read as
// 12 rows, Windows' failures said only [[]]), and whether Bridge AI has it signed in and done, the
// two things its tab closes on (the shell's prompt back, and signed in).
const tabsSay = async (k) => Promise.all((await signInTabs(k)).map(async (x) => {
  const pane = x.panes?.[0]?.paneId
  // eslint-disable-next-line no-control-regex
  const screen = (await k.api(`/agents/${encodeURIComponent(pane)}/screen?lines=200`).catch(() => ({}))).ansi?.replace(/\x1b\][^\x07]*\x07|\x1b\[[0-9;?]*[A-Za-z]/g, '').split(/\r?\n/).filter((l) => l.trim()).slice(-6)
  const said = await k.api(`/signins/${encodeURIComponent(pane)}`).catch((e) => ({ error: e.message }))
  return { screen, signedIn: said.signedIn ?? null, done: said.done ?? null, ...(said.error ? { error: said.error } : {}) }
}))
// And an agent's terminal (when its first run in Chat didn't move on).
// eslint-disable-next-line no-control-regex
const screenOf = (k, pane) => k.api(`/agents/${encodeURIComponent(pane)}/screen?lines=12`).then((s) => s.ansi?.replace(/\x1b\][^\x07]*\x07|\x1b\[[0-9;?]*[A-Za-z]/g, '').split(/\r?\n/).filter((l) => l.trim()).slice(-8), (e) => e.message)

// A stand-in nodejs.org: one long-term-support release, built for this computer, as nodejs.org
// packs it: a .tar.gz with bin/node on macOS and Linux, whose "node" only says its version; a .zip
// with node.exe at its top on Windows, a copy of the Node.js running this test (so that's the
// version). bad: the checksum it publishes is wrong. slow: the download takes about sixteen seconds.
const NODE_V = IS_WIN ? process.version : 'v22.99.0'
const dist = { bad: false, slow: false }
const OSN = { darwin: 'darwin', linux: 'linux', win32: 'win' }[process.platform]
const tarName = `node-${NODE_V}-${OSN}-${process.arch}.${IS_WIN ? 'zip' : 'tar.gz'}`
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-node-'))
const top = path.join(tmp, `node-${NODE_V}-${OSN}-${process.arch}`)
if (IS_WIN) {
  fs.mkdirSync(top, { recursive: true })
  fs.copyFileSync(process.execPath, path.join(top, 'node.exe'))
  for (const n of ['npm', 'npx']) fs.writeFileSync(path.join(top, `${n}.cmd`), '@echo 10.0.0\r\n')
  // Windows' own tar, which makes a .zip (-a): in bash, Git's comes first, and takes C: for a host.
  execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-cf', path.join(tmp, tarName), '-C', tmp, path.basename(top)])
} else {
  fs.mkdirSync(path.join(top, 'bin'), { recursive: true })
  for (const [n, say] of [['node', NODE_V], ['npm', '10.0.0'], ['npx', '10.0.0']]) fs.writeFileSync(path.join(top, 'bin', n), `#!/bin/sh\necho ${say}\n`, { mode: 0o755 })
  // Its npm's global folder is ~/npm-global, which (below) only an administrator could write to, as
  // with Node.js from nodejs.org's Mac installer.
  fs.writeFileSync(path.join(top, 'bin', 'npm'), '#!/bin/sh\nif [ "$1" = prefix ]; then echo "$HOME/npm-global"; else echo 10.0.0; fi\n', { mode: 0o755 })
  execFileSync('tar', ['-czf', path.join(tmp, tarName), '-C', tmp, path.basename(top)])
}
const tarball = fs.readFileSync(path.join(tmp, tarName))
fs.rmSync(tmp, { recursive: true, force: true })
const nodeOrg = http.createServer((req, res) => {
  const send = (type, body) => { res.writeHead(200, { 'content-type': type, 'content-length': Buffer.byteLength(body) }); res.end(body) }
  if (req.url === '/index.json') return send('application/json', JSON.stringify([{ version: NODE_V, lts: 'Test', files: ['osx-arm64-tar', 'osx-x64-tar', 'linux-x64', 'linux-arm64', 'win-x64-zip', 'win-arm64-zip'] }]))
  if (req.url === `/${NODE_V}/SHASUMS256.txt`) return send('text/plain', `${dist.bad ? '0'.repeat(64) : crypto.createHash('sha256').update(tarball).digest('hex')}  ${tarName}\n`)
  if (req.url === `/${NODE_V}/${tarName}` && dist.slow) {
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': tarball.length })
    const step = Math.ceil(tarball.length / 40)
    let at = 0
    const more = () => { res.write(tarball.subarray(at, at + step)); at += step; if (at < tarball.length) setTimeout(more, 400); else res.end() }
    return more()
  }
  if (req.url === `/${NODE_V}/${tarName}`) return send('application/octet-stream', tarball)
  res.writeHead(404).end()
}).listen(0, '127.0.0.1')
await new Promise((r) => nodeOrg.once('listening', r))

// On Windows, without BRIDGE_PATH, so where it looks for programs is the app's own way there: the
// kit's PATH (its stand-ins and Windows' own folders), plus Node.js once it's installed.
const kit = await startKit('new-install', { config: { home: undefined }, env: { BRIDGE_NODE_DIST: `http://127.0.0.1:${nodeOrg.address().port}`, ...(IS_WIN ? { BRIDGE_PATH: '' } : {}) } })
const model = await startModel('new-install')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const LOOKS = [['bridge', { mode: 'light', theme: 'bridge' }], ['sky', { mode: 'light', theme: 'sky' }], ['midnight', { mode: 'dark', theme: 'midnight' }]]
const sideways = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
const open = async (look, o = {}) => { const x = await page(b, kit.url, { ...look, ...o }); x.p.on('dialog', (d) => d.accept()); return x }
// The first page, once it knows what's here; one agent's row on it, and its one button.
const settled = (p) => p.waitForFunction(() => document.querySelector('.wiz .as-row') && !document.querySelector('.wiz .as-row[data-state="looking"]') && !document.querySelector('.wiz-foot .btn.primary')?.disabled, null, { timeout: 20000 })
const rowOf = (p, kind) => p.locator(`.wiz .as-row[data-agent="${kind}"]`)
const press = (row, words) => row.locator('button', { hasText: words }).first().click({ timeout: 10000 })
const stateIs = (row, state, ms = 40000) => until(async () => (await row.getAttribute('data-state').catch(() => null)) === state, ms, 150)
const rowsOf = (p) => p.$$eval('.wiz .as-row', (l) => l.filter((r) => r.getClientRects().length && !r.closest('details:not([open])')).map((r) => ({ name: r.querySelector('b')?.innerText, note: r.querySelector('.as-name small')?.innerText, btn: r.querySelector('.as-acts .btn')?.innerText.trim() })))
const foot = async (p) => (await p.innerText('.wiz-foot .btn.primary')).trim()

try {
  // ---------- Claude Code 2.1.311's and Codex's own sign-in screens, as the app reads them ----------
  {
    // claude auth login, in a terminal 60 columns wide: the link it prints wraps, inside a link of the terminal's own.
    const link = 'https://claude.com/cai/oauth/authorize?code=true&client_id=9d1c250a-e61b-44d9-88ed-5944d1962f5e&response_type=code&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback&state=s'
    const rows = (s) => s.match(/.{1,60}/g).join('\r\n')
    const login = `Last login: Mon Nov 10 on ttys001\r\n$ claude auth login; echo '${SIGN_IN_ENDED}'\r\nOpening browser to sign in…\r\n${rows(`If the browser didn't open, visit: \x1b]8;;${link}\x07\x1b[94m${link}\x1b[39m\x1b]8;;\x07`.replace(/\x1b\][^\x07]*\x07|\x1b\[\d+m/g, ''))}\r\nPaste code here if prompted > \r\n\r\n`
    const waits = signInScreen('claude', login)
    ok(waits.codeUrl === link && waits.asksCode && !waits.ended, 'Claude Code\'s sign-in: the link it prints (to the page that shows a code) is read whole, and that it waits for a code', waits)
    const failed = signInScreen('claude', `${login}abc\r\nLogin failed: that code isn't valid.\r\n${SIGN_IN_ENDED}\r\n$ `)
    ok(failed.ended && !failed.success && failed.problem === 'Login failed: that code isn\'t valid.', 'and that it ended without signing in, in its own words', failed)
    ok(signInScreen('claude', `${login}\r\nLogin successful.\r\n${SIGN_IN_ENDED}\r\n$ `).success, 'or that it signed in')
    const device = signInScreen('codex', `$ codex login --device-auth; echo '${SIGN_IN_ENDED}'\r\n\r\n1. Open this link in your browser and sign in to your account\r\n   https://auth.openai.com/codex/device\r\n\r\n2. Enter this one-time code (expires in 15 minutes)\r\n   ABCD-12345\r\n`)
    ok(device.device?.url === 'https://auth.openai.com/codex/device' && device.device.code === 'ABCD-12345', 'Codex with a one-time code: its page and the code', device)
    const tui = firstRun('claude', ['', " Browser didn't open? Use the url below to sign in (c to copy)", '', link.slice(0, 120), link.slice(120), '', ' Paste code here if prompted > '])
    ok(tui?.step === 'browser' && tui.url === link, 'a new Claude Code\'s sign-in screen: its link at claude.com, where 2.1.311 signs in, is offered', tui)
  }

  // ---------- First run, nothing installed: one page, one button, nothing asked ----------
  for (const phone of [false, true]) for (const [name, look] of LOOKS) {
    const t = `${phone ? 'phone' : 'desktop'} ${name}`
    const { ctx, p, errors } = await open(look, { phone, before: (c) => c.addInitScript(() => { try { localStorage.setItem('cc-onb-step', JSON.stringify({ step: 2, at: Date.now() })) } catch { /* no storage yet */ } }) })
    await settled(p)
    ok(/^Set up your first agent$/.test((await p.innerText('.wiz-body h2')).trim()) && !(await p.$('.wiz-steps, .wiz-uses, .wiz-levels, .wiz-perms')), `${t}: one page, someone part-way through the old steps too, and its title says how things stand`, await p.innerText('.wiz-body h2'))
    const rows = await rowsOf(p)
    ok(rows.map((r) => r.name).join('|') === 'Claude Code|Codex|Gemini CLI' && rows.every((r) => r.btn === 'Set up') && /Claude plan/.test(rows[0].note) && /ChatGPT plan/.test(rows[1].note), `${t}: the most used agents, each with what it signs in with and one Set up`, rows)
    ok(await p.locator('.wiz .as-all .btn', { hasText: 'Set up all' }).count() === 1, `${t}: and Set up all`)
    ok(/None yet\. You'll pick a folder/.test(await p.innerText('.wiz-sec')) && (await foot(p)) === 'Start' && await p.locator('.wiz-foot .btn.primary').isEnabled(), `${t}: no projects yet says so, and Start, with nothing to do first`)
    ok(!(await p.locator('.wiz-key').isVisible()), `${t}: an API key and the rest are folded away`)
    ok(!(await sideways(p)), `${t}: nothing wider than the screen`)
    await shot(p, `${tag}new-${phone ? 'phone' : 'desktop'}-${name}-1-setup`)
    await p.click('.wiz .as-fold > summary')
    const more = await p.innerText('.wiz .as-fold')
    ok(/An API key/.test(more) && /A model on this computer/.test(more) && /GitHub Copilot CLI/.test(more) && /OpenCode/.test(more) && await p.locator('.wiz-key input[aria-label="API key"]').isVisible(), `${t}: opened: an API key, a model on this computer, and the other agents`, more.slice(0, 400))
    ok(!(await sideways(p)), `${t}: opened, nothing wider than the screen`)
    if (phone) ok((await p.$$eval('.wiz button, .wiz select, .wiz summary, .wiz input', (l) => l.filter((x) => x.getClientRects().length && x.getBoundingClientRect().height < 39).map((x) => x.innerText || x.getAttribute('aria-label')))).length === 0, `${t}: everything to tap is a whole 40 px target`, await p.$$eval('.wiz button, .wiz select, .wiz summary, .wiz input', (l) => l.filter((x) => x.getClientRects().length && x.getBoundingClientRect().height < 39).map((x) => [x.innerText || x.getAttribute('aria-label'), x.getBoundingClientRect().height])))
    await shot(p, `${tag}new-${phone ? 'phone' : 'desktop'}-${name}-1b-more`)
    ok(!fs.existsSync(path.join(kit.bin, 'installs.log')) && !((await kit.api('/fleet')).tabs || []).length && !/\[fix dry-run\]/.test(kit.log()), `${t}: showing it installs nothing, opens no terminal and asks for nothing`)
    ok(errors.length === 0, `${t}: no page errors`, errors)
    await ctx.close()
  }

  // ---------- One agent, from nothing to Ready: the server runs its installer in a tab (the kit's
  // stand-in installer, never the real one), the row says which step it's on, then its sign-in's steps.
  // The Claude Code it leaves signs in as Claude Code 2.1.311 does (stand-ins/claude.cjs): it opens the
  // browser (the stand-in open, into bin/opened.log) to come back to it on localhost, and prints a
  // link to a page that shows a code to paste instead. On the desktop the browser can't come back
  // (a code it is); on the phone it does ----------
  // Its sign-in's tab closed first, so nothing is running it, and tried again a moment later while
  // Windows still holds it (it can't delete a .cmd file cmd.exe has open).
  const uninstall = async (n) => {
    for (const x of await signInTabs(kit)) await kit.api(`/tabs/${x.tabId}/close`, {}).catch(() => {})
    for (const f of [n, `${n}.cjs`, `${n}.cmd`]) fs.rmSync(path.join(kit.bin, f), { force: true, maxRetries: 10, retryDelay: 200 })
    await kit.api('/agents/catalog')
  }
  standInSignIns(kit)
  fs.writeFileSync(path.join(kit.bin, 'claude.standin.cjs'), fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  for (const phone of [false, true]) {
    const t = phone ? 'phone' : 'desktop'
    const { ctx, p, errors } = await open(LOOKS[1][1], { phone, before: noSignInPages })
    await settled(p)
    const card = rowOf(p, 'claude')
    const was = openedBy(kit).length
    await press(card, 'Set up')
    ok(await stateIs(card, 'install', 15000) && /Installing · usually a minute or two/.test(await card.innerText()) && !(await card.locator('.as-term').count()), `${t}: Set up installs it, and the row says so, with no terminal on screen`, await card.innerText())
    // Its terminal, when asked for.
    await press(card, 'Show the terminal')
    ok(!!(await until(async () => /Downloading 64%/.test(await card.locator('.as-term').innerText().catch(() => '')), 15000, 100)) || !!(await card.locator('.as-term canvas, .as-term .xterm').count()), `${t}: Show the terminal shows the installer's own`)
    const ran = fs.readFileSync(path.join(kit.bin, 'installs.log'), 'utf8').trim().split('\n').pop()
    ok(IS_WIN ? /install\.ps1/.test(ran) : /curl -fsSL https:\/\/claude\.ai\/install\.sh \| bash/.test(ran), `${t}: it's Claude Code's own installer for this computer (stood in for)`, ran)
    ok(await stateIs(card, 'signin') && /Installed/.test(await card.innerText()) && /Sign in at claude\.ai/.test(await card.innerText()) && /Paste the code, if the page shows one/.test(await card.innerText()), `${t}: once installed, the row moves on to signing in, as steps`, await card.innerText())
    await p.waitForTimeout(1200)
    ok(openedBy(kit).length === was && !(await signInTabs(kit)).length, `${t}: and no browser opens until you press Open sign-in page`, openedBy(kit).slice(was))
    await press(card, 'Open sign-in page')
    ok(!!(await until(async () => (await signInTabs(kit)).length === 1 && openedBy(kit).slice(was).some((u) => /redirect_uri=http%3A%2F%2Flocalhost%3A\d+%2Fcallback/.test(u)), 15000)), `${t}: it's Claude Code's own sign-in, which opened the browser to come back to it on localhost`, openedBy(kit))
    ok(!!(await until(async () => /Your browser opened\. Sign in there/.test(await card.innerText()) && (await card.locator('input[aria-label="Sign-in code"]').count()) === 1, 15000)) && !(await card.locator('.as-term').count()), `${t}: the row says the browser opened, still with no terminal`, await card.innerText())
    await shot(p, `${tag}new-${t}-2-signing-in`)
    if (!phone) {
      // The browser can't get back to it: the page that shows a code, and the code pasted here.
      const href = (await card.locator('a', { hasText: 'Open it again' }).getAttribute('href').catch(() => null)) || ''
      ok(/^https:\/\/claude\.com\/cai\/oauth\/authorize\?/.test(href) && href.includes(encodeURIComponent('https://platform.claude.com/oauth/code/callback')), 'desktop: Open it again is the link Claude Code printed, to the page that shows a code', href)
      // The page reloaded half way: the same sign-in, carried on.
      await p.reload()
      await settled(p)
      ok(!!(await until(async () => (await card.locator('input[aria-label="Sign-in code"]').count()) === 1, 15000)) && (await signInTabs(kit)).length === 1, 'desktop: reloaded half way, the sign-in under way is still there', await card.innerText())
      await card.locator('input[aria-label="Sign-in code"]').fill('good-code#stand-in-state')
      await shot(p, `${tag}new-desktop-2b-code`)
      await press(card, /^Sign in$/)
      ok(!!(await until(() => logOf(kit.home, 'claude-codes.log').includes('good-code#stand-in-state'), 10000)), 'desktop: the code is typed at Claude Code\'s "Paste code here" prompt', logOf(kit.home, 'claude-codes.log'))
    } else {
      // The browser comes back to it on localhost: signed in, nothing to paste.
      const port = fs.readFileSync(path.join(kit.home, 'claude-login-port.txt'), 'utf8').trim()
      await fetch(`http://127.0.0.1:${port}/callback?code=stand-in&state=stand-in-state`).catch(() => {})
    }
    ok(await stateIs(card, 'ready', 30000) && /Signed in · Max plan/.test(await card.innerText()) && /Ready/.test(await card.innerText()), `${t}: signed in, the row says it's ready, and on what plan`, await card.innerText())
    ok(!!(await until(async () => /^Claude Code is ready$/.test((await p.innerText('.wiz-body h2')).trim()), 5000)), `${t}: and the title says so`, await p.innerText('.wiz-body h2'))
    ok(!!(await until(async () => !(await signInTabs(kit)).length, 30000)), `${t}: and the sign-in's tab closes by itself`, await tabsSay(kit))
    await shot(p, `${tag}new-${t}-2-installed`)
    ok(errors.length === 0, `${t}: install: no page errors`, errors)
    await ctx.close()
    await uninstall('claude')
    signedOut(kit)
    await kit.api('/setup/agents?fresh=1')
  }
  fs.rmSync(path.join(kit.bin, 'claude.standin.cjs'), { force: true })
  const codexLine = (await kit.api('/agents/catalog')).find((a) => a.kind === 'codex')?.install || ''
  ok(IS_WIN ? codexLine.startsWith("$env:CODEX_NON_INTERACTIVE='1'; ") : /\| CODEX_NON_INTERACTIVE=1 sh$/.test(codexLine), 'Codex installs without its installer stopping to ask whether to start it, in a tab nobody watches', codexLine)

  // ---------- An agent that only comes through npm: Node.js first, by the same Set up ----------
  {
    // A download that doesn't match the checksum nodejs.org publishes is turned away, and the row says
    // so, with Try again.
    dist.bad = true
    const { ctx, p, errors } = await open(LOOKS[1][1])
    await settled(p)
    const gem = rowOf(p, 'gemini')
    await press(gem, 'Set up')
    ok(await stateIs(gem, 'failed') && /doesn't match the checksum/.test(await gem.innerText()) && await gem.locator('button', { hasText: 'Try again' }).count() === 1, 'a Node.js download that doesn\'t match its checksum is turned away: the row says so, with Try again', await gem.innerText())
    ok(!(await kit.api('/tools/node')).ours, 'and nothing is kept')
    await shot(p, `${tag}new-desktop-2c-node-failed`)
    dist.bad = false
    // Asked many times at once, from once the install is under way: none may say it's done and Bridge
    // AI can't find it.
    const asked = { going: 0, lost: [], on: true }
    const watch = (async () => {
      while (asked.on) {
        await Promise.all(Array.from({ length: 4 }, async () => {
          const at = Date.now()
          const s = await kit.api('/tools/node').catch(() => null)
          if (s?.job && !s.job.error) asked.going ||= Date.now()
          else if (s && asked.going && at > asked.going && !s.have) asked.lost.push(s)
        }))
      }
    })()
    // Where npm's global folder needs an administrator, the agent goes into ~/.local.
    if (!IS_WIN) { const g = path.join(kit.home, 'npm-global', 'lib', 'node_modules'); fs.mkdirSync(g, { recursive: true }); fs.chmodSync(g, 0o555) }
    await press(gem, 'Try again')
    const node = await until(async () => { const s = await kit.api('/tools/node'); return s.have && !s.job && s }, 90000)
    asked.on = false
    await watch
    ok(node?.ours === NODE_V, 'Try again: Node.js is installed in Bridge AI\'s own folder, and found', node || (await kit.api('/tools/node')))
    ok(!!asked.going && !asked.lost.length, 'and while it installs, it never says it\'s done and can\'t find it', { going: !!asked.going, lost: asked.lost.slice(0, 2) })
    // Then the agent, through npm: with Bridge AI's own download cache (npm's shared one can hold
    // files you can't change).
    const ran = await until(() => logOf(kit.bin, 'installs.log').find((l) => /gemini-cli/.test(l)), 30000)
    const cache = /--cache '?([^' ]+)'?/.exec(ran || '')?.[1] || ''
    ok(/^npm install -g /.test(ran || '') && path.resolve(cache).startsWith(path.resolve(kit.data) + path.sep), "then, with nothing more to press, Gemini CLI installs through npm with Bridge AI's own cache", ran)
    ok(IS_WIN ? !/--prefix/.test(ran) : (ran || '').includes(`--prefix ${path.join(kit.home, '.local')}`), IS_WIN ? 'in npm\'s own folder (yours on Windows)' : 'into ~/.local, since npm\'s global folder needs an administrator', ran)
    ok(await stateIs(gem, 'signin') && /Sign in with Google/.test(await gem.innerText()), 'and its row moves on to signing in', await gem.innerText())
    // Cancel there: it's installed, and waits as a Sign in.
    await press(gem, 'Cancel')
    ok(await stateIs(gem, 'signedout', 10000) && await gem.locator('button', { hasText: 'Sign in' }).count() === 1 && !(await signInTabs(kit)).length, 'Cancel: it stays installed, not signed in, with Sign in for later', await gem.innerText())
    ok(errors.length === 0, 'Node.js: no page errors', errors)
    await ctx.close()
    await uninstall('gemini')
  }

  // ---------- Set up all, with Node.js still downloading, and Start before it's done ----------
  // On a Mac without Apple's developer tools too: an agent's setup never asks for them.
  {
    dist.slow = true
    const k = await startKit('new-install-all', { env: ({ bin }) => { if (IS_MAC) devToolsStandIn(bin); return { BRIDGE_NODE_DIST: `http://127.0.0.1:${nodeOrg.address().port}`, ...(IS_WIN ? { BRIDGE_PATH: '' } : {}) } } })
    for (const n of ['claude', 'codex']) fs.writeFileSync(path.join(k.bin, `${n}.standin.cjs`), fs.readFileSync(path.join(TEST, 'stand-ins', `${n}.cjs`), 'utf8'))
    standInSignIns(k)
    const { ctx, p, errors } = await page(b, k.url, LOOKS[1][1])
    try {
      await settled(p)
      const [claude, codex, gem] = ['claude', 'codex', 'gemini'].map((x) => rowOf(p, x))
      // One that needs Node.js alone, cancelled half way: nothing of it stays.
      await press(gem, 'Set up')
      const row = await until(async () => { const x = await gem.innerText(); return /Installing Node\.js, which it needs · \d+%/.test(x) && x }, 15000)
      ok(!!row, 'an agent that needs Node.js: its row says that comes first, and how far it is', row || await gem.innerText())
      await press(gem, 'Cancel')
      ok(await stateIs(gem, 'none', 10000) && !(await k.api('/tools/node')).job && !(await k.api('/tools/node')).ours, 'Cancel stops the download too, and leaves nothing', await k.api('/tools/node'))
      await p.click('.wiz .as-all .btn')
      ok(!!(await until(async () => (await gem.getAttribute('data-state')) === 'node' && ['install', 'signin'].includes(await claude.getAttribute('data-state')) && ['install', 'signin'].includes(await codex.getAttribute('data-state')), 15000)), 'Set up all: the ones that don\'t need Node.js install straight away, the other gets it first', await Promise.all([claude, codex, gem].map((x) => x.getAttribute('data-state'))))
      ok(!(await p.locator('.wiz .as-all').count()), 'and Set up all goes, as there\'s nothing left to set up')
      await shot(p, `${tag}new-all-going`)
      ok(await stateIs(claude, 'signin') && await stateIs(codex, 'signin') && await p.locator('.wiz .as-signin').count() === 1, 'both wait to be signed in, one sign-in\'s steps open at a time', await p.locator('.wiz .as-signin').count())
      await press(codex, 'Sign in')
      ok(!!(await until(async () => (await codex.locator('.as-signin').count()) === 1 && (await claude.locator('.as-signin').count()) === 0, 5000)), 'the other opened: its steps instead')
      // Start needn't wait for any of it.
      await p.click('.wiz-foot .btn.primary')
      ok(!!(await until(async () => !(await p.$('.wiz')), 10000)), 'Start while Node.js still downloads: setup closes')
      ok(!!(await until(() => logOf(k.bin, 'installs.log').find((l) => /gemini-cli/.test(l)), 60000)), 'and the rest carries on: Node.js in, then Gemini CLI installed')
      const st = await until(async () => { const r = (await k.api('/setup/agents')).agents.find((a) => a.kind === 'gemini'); return r.installed && r.job?.step === 'signin' && r }, 30000)
      ok(!!st, 'waiting for its sign-in', st || (await k.api('/setup/agents')).agents.find((a) => a.kind === 'gemini'))
      // Nothing that asks: no password, nothing of macOS's opened.
      ok(!((await k.api('/fleet')).tabs || []).some((x) => x.label === 'Set up Bridge AI') && !fs.existsSync(path.join(k.bin, 'passwords.log')), 'it never asked for a password')
      ok(!/\[fix dry-run\]/.test(k.log()) && !fs.existsSync(path.join(k.bin, 'xcode-select.log')), 'nor opened System Settings, or macOS\'s window for the developer tools', k.log().split('\n').filter((l) => /dry-run|xcode/.test(l)))
      ok(errors.length === 0, 'Set up all: no page errors', errors)
    } finally { await ctx.close(); k.stop(); dist.slow = false }
  }

  // ---------- Where setup ends: New, when there's something to talk to; else Home ----------
  // (3.28.1 opened New, "What should we work on?", for everyone: someone who came for meeting notes or
  // dictation was put in front of a coding prompt.) With Home on, as Bridge AI starts. And New with an
  // agent that isn't signed in: it says to sign in first, with the sign-in right there, as setup's row
  // does, rather than a chat that starts at the agent's own sign-in (3.28.1 offered it like any other).
  {
    const claudeStandIn = fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8')
    // What's in front of the window: Home, or New.
    const front = (p) => p.evaluate(() => {
      const seen = (sel) => [...document.querySelectorAll(sel)].some((el) => el.getClientRects().length > 0)
      return { home: seen('.hm'), new: seen('section.pane.home[data-area="home"]') }
    })
    // Claude Code's sign-in, as a person finishing it in the browser: the stand-in browser comes back
    // to it on localhost (stand-ins/claude.cjs), signed in.
    const finishSignIn = async (k) => {
      const port = await until(() => { try { return fs.readFileSync(path.join(k.home, 'claude-login-port.txt'), 'utf8').trim() || null } catch { return null } }, 20000)
      if (port) await fetch(`http://127.0.0.1:${port}/callback?code=stand-in&state=stand-in-state`).catch(() => {})
    }
    const start = async (p) => { await settled(p); await p.click('.wiz-foot .btn.primary') }
    // Nothing set up (no agent, no key): Start ends on Home.
    {
      const k = await startKit('new-install-lands-home', { config: { home: undefined } })
      const { ctx, p, errors } = await page(b, k.url, LOOKS[1][1])
      try {
        await start(p)
        const at = await until(async () => { const f = await front(p); return !(await p.$('.wiz')) && f.home && !f.new && f }, 10000)
        await p.waitForTimeout(1500)
        const still = await front(p)
        ok(!!at && still.home && !still.new, 'nothing set up: setup ends on Home, not on New\'s coding prompt', still)
        // Simple by default: three tiles for Agents and meetings, and no top-bar extras.
        const tilesNow = () => p.$$eval('.ht-grid > [data-tile]', (xs) => xs.map((x) => x.dataset.tile))
        // (Home reloads as setup saves; the page may have looked once before that.)
        const ids = await until(async () => { const l = await tilesNow(); return l.join() === 'needs,agents,now' && l }, 6000) || await tilesNow()
        ok((ids || []).join() === 'needs,agents,now' && (await k.api('/config')).use === 'both', 'a new install\'s Home: three tiles, Needs You, Agents and Now', ids)
        ok(!(await p.$('.top-x.x-weather, .top-x.x-clock, .top-x.x-usage')), 'and no weather, clock or usage in the top bar')
        await shot(p, `${tag}new-lands-home`)
        // And on a phone.
        const ph = await page(b, k.url, { ...LOOKS[1][1], phone: true })
        const pids = await until(async () => { const l = await ph.p.$$eval('.ht-grid > [data-tile]', (xs) => xs.map((x) => x.dataset.tile)); return l.length && l }, 15000)
        ok((pids || []).join() === 'needs,agents,now' && !(await sideways(ph.p)), 'a new install\'s Home on a phone: the same three', pids)
        await shot(ph.p, `${tag}new-lands-home-phone`)
        await ph.ctx.close()
        ok(errors.length === 0, 'setup ending on Home: no page errors', errors)
      } finally { await ctx.close(); k.stop() }
    }
    // Claude Code installed from setup, and signed in there: Start ends on New, to start work with it.
    // Counted: every click from a fresh install to a first message on its way.
    {
      const k = await startKit('new-install-lands-new', { config: { home: undefined } })
      fs.writeFileSync(path.join(k.bin, 'claude.standin.cjs'), claudeStandIn)
      standInSignIns(k)
      const { ctx, p, errors } = await page(b, k.url, { ...LOOKS[1][1], before: noSignInPages })
      let clicks = 0
      const click = async (l) => { await l.click({ timeout: 10000 }); clicks++ }
      try {
        await settled(p)
        const card = rowOf(p, 'claude')
        await click(card.locator('button', { hasText: 'Set up' }))
        await stateIs(card, 'signin')
        await click(card.locator('button', { hasText: 'Open sign-in page' }))
        await finishSignIn(k)
        ok(await stateIs(card, 'ready', 30000), 'an agent set up in setup: Claude Code installed and signed in there', await card.innerText())
        await settled(p)
        await click(p.locator('.wiz-foot .btn.primary'))
        const at = await until(async () => { const f = await front(p); return !(await p.$('.wiz')) && f.new && !f.home && f }, 10000)
        ok(!!at && /What should we work on\?/.test(await p.innerText('section.pane.home .home-title').catch(() => '')), 'and setup ends on New, ready for its first message', await front(p))
        await shot(p, `${tag}new-lands-new`)
        ok(clicks === 3, 'nothing installed: three clicks in Bridge AI to there (Set up, Open sign-in page, Start), then type and press Enter', clicks)
        // Chief of Staff, which setup started, isn't one of your agents in Today's brief (3.28.1 said
        // "1 working" before anything was started).
        const chief = await until(async () => (await k.api('/fleet')).agents.find((a) => a.chief && a.status === 'working'), 20000)
        const brief = (await k.api('/brief?unit=f&primary=claude')).lines.find((l) => l.key === 'agents')?.text || ''
        ok(!!chief && /^0 working, 0 waiting on you, 0 finished and unread\.$/.test(brief), 'Today\'s brief: Chief of Staff, started by setup and at work, isn\'t counted among your agents', { chief: chief?.status || null, brief })
        ok(errors.length === 0, 'setup ending on New: no page errors', errors)
      } finally { await ctx.close(); k.stop() }
    }
    // Claude Code here and signed in, with projects it worked in: one click. Its projects as one line,
    // the list behind Review, and the ones left out there not kept.
    {
      const k = await startKit('new-install-ready', { config: { home: undefined } })
      k.program('claude', claudeStandIn)
      fs.mkdirSync(path.join(k.home, '.claude'), { recursive: true })
      const names = ['harbor-api', 'field-notes', 'a-project-with-a-name-that-goes-on-for-far-longer-than-anyone-would-want-it-to-really']
      for (const [i, n] of names.entries()) {
        const at = path.join(k.home, 'code', n)
        fs.mkdirSync(path.join(at, '.git'), { recursive: true })
        const log = path.join(k.home, '.claude', 'projects', at.replace(/[^a-zA-Z0-9]/g, '-'))
        fs.mkdirSync(log, { recursive: true })
        // (Three conversations each: one worked in once or twice is listed, not ticked.)
        for (const c of [1, 2, 3]) fs.writeFileSync(path.join(log, `0000000${i}-0000-4000-800${c}-000000000000.jsonl`), [{ type: 'user', cwd: at, timestamp: new Date().toISOString(), message: { role: 'user', content: 'hello' } }, { type: 'assistant', cwd: at, timestamp: new Date().toISOString(), message: { role: 'assistant', content: [{ type: 'text', text: 'hi' }] } }].map((x) => JSON.stringify(x)).join('\n') + '\n')
      }
      await k.api('/setup/agents?fresh=1')
      for (const phone of [true, false]) {
        const t = phone ? 'phone' : 'desktop'
        const { ctx, p, errors } = await page(b, k.url, { ...LOOKS[1][1], phone })
        try {
          await settled(p)
          await until(async () => /Import 3 projects/.test(await foot(p)), 10000)
          ok(/^Claude Code is ready$/.test((await p.innerText('.wiz-body h2')).trim()) && (await rowOf(p, 'claude').getAttribute('data-state')) === 'ready', `${t}: Claude Code here and signed in: the title says it's ready`, await p.innerText('.wiz-body h2'))
          ok((await foot(p)) === 'Import 3 projects and start' && /3 projects from Claude Code/.test(await p.innerText('.wiz-line')) && !(await p.locator('.wiz-projects').count()), `${t}: its projects are one line, and the button says what it does`, await p.innerText('.wiz-foot'))
          ok(await p.locator('.wiz .btn.primary').count() === 1, `${t}: one main button on the page`)
          ok(!(await sideways(p)), `${t}: a long project name stays in the screen`)
          await shot(p, `${tag}new-ready-${t}`)
          await p.click('.wiz-line button:has-text("Review")')
          ok(await p.locator('.wiz-projects li').count() === 3 && !(await sideways(p)), `${t}: Review lists them`)
          await p.locator('.wiz-projects li', { hasText: 'field-notes' }).locator('input').click()
          ok((await foot(p)) === 'Import 2 projects and start', `${t}: one left out: the button follows`, await foot(p))
          await shot(p, `${tag}new-ready-${t}-review`)
          if (!phone) {
            await p.click('.wiz-foot .btn.primary')
            const at = await until(async () => { const f = await front(p); return !(await p.$('.wiz')) && f.new && !f.home && f }, 10000)
            ok(!!at, 'Claude Code already signed in: one click, and New is ready for the first message', await front(p))
            const kept = (await k.api('/projects')).projects.map((x) => path.basename(x.path)).sort()
            ok(kept.includes('harbor-api') && !kept.includes('field-notes'), 'the ones picked are projects now, the one left out isn\'t', kept)
            const box = p.locator('section.pane.home textarea').first()
            await box.fill('hello there')
            await box.press('Enter')
            ok(!!(await until(async () => (await k.api('/fleet')).agents.some((a) => a.kind === 'claude' && !a.chief), 20000)), 'and the first message starts it')
          }
          ok(errors.length === 0, `${t}: Claude Code ready: no page errors`, errors)
        } finally { await ctx.close() }
      }
      k.stop()
    }
    // Only an API key: opened, pasted, added; the title says it's connected, and it ends on New. (The
    // stand-in provider, by its address in the environment: no real key or provider.)
    {
      const k = await startKit('new-install-key', { config: { home: undefined }, env: { OPENAI_BASE_URL: `${model.url}/v1` } })
      const { ctx, p, errors } = await page(b, k.url, LOOKS[1][1])
      let clicks = 0
      const click = async (sel) => { await p.click(sel, { timeout: 10000 }); clicks++ }
      try {
        await settled(p)
        await click('.wiz .as-fold > summary')
        await p.selectOption('.wiz-key select', 'openai'); clicks++
        await p.fill('.wiz-key input', 'sk-test')
        await click('.wiz-key button[type=submit]')
        ok(!!(await until(async () => /^OpenAI is connected$/.test((await p.innerText('.wiz-body h2')).trim()), 15000)) && /OpenAI is connected\. Its models are in New/.test(await p.innerText('.wiz-key')), 'only an API key: it\'s checked, and the title says it\'s connected', await p.innerText('.wiz-key'))
        await shot(p, `${tag}new-key`)
        await click('.wiz-foot .btn.primary')
        const at = await until(async () => { const f = await front(p); return !(await p.$('.wiz')) && f.new && !f.home && f }, 10000)
        ok(!!at && clicks === 4, 'and setup ends on New: four clicks (open it, the provider, Add, Start)', { at: await front(p), clicks })
        ok(errors.length === 0, 'only an API key: no page errors', errors)
      } finally { await ctx.close(); k.stop() }
    }
    // Claude Code already here, signed out, and not signed in during setup: Home, as nothing was set
    // up there. Then New, picking it: sign in first, with Sign in, and once signed in that goes.
    {
      const k = await startKit('new-install-signed-out', { config: { home: undefined } })
      k.program('claude', claudeStandIn)
      standInSignIns(k)
      await k.api('/agents/catalog')
      const { ctx, p, errors } = await page(b, k.url, { ...LOOKS[1][1], before: noSignInPages })
      try {
        await settled(p)
        const card = rowOf(p, 'claude')
        ok(await stateIs(card, 'signedout', 15000) && /Not signed in/.test(await card.innerText()) && await card.locator('button', { hasText: 'Sign in' }).count() === 1, 'Claude Code here, signed out: its row says so, with Sign in', await card.innerText().catch(() => ''))
        await start(p)
        const at = await until(async () => { const f = await front(p); return !(await p.$('.wiz')) && f.home && !f.new && f }, 10000)
        ok(!!at, 'an agent that was here already, and not signed in during setup: setup ends on Home', await front(p))
        // (For agents alone: its Home has Start an Agent.)
        await k.api('/setup/use', { use: 'agents' })
        await p.reload()
        // Home's Start an Agent tile: the same, in one line that fits it.
        const tileBtn = p.locator('.home.in-tile .home-signin button')
        const fits = await until(async () => {
          const bb = await tileBtn.boundingBox().catch(() => null)
          const box = await p.locator('[data-tile]', { has: p.locator('.home.in-tile') }).boundingBox().catch(() => null)
          return bb && box && /Sign in to Claude Code first/.test(await tileBtn.innerText()) && bb.y + bb.height <= box.y + box.height && bb
        }, 10000)
        ok(!!fits, 'Home\'s Start an Agent tile says to sign in first too, in one line that fits it', await p.locator('.home.in-tile').innerText().catch(() => ''))
        await shot(p, `${tag}new-lands-home-signed-out`)
        await p.locator('[data-tour="new-agent"]:visible').first().click()
        const line = p.locator('section.pane.home .home-signin')
        const said = await until(async () => { const x = await line.innerText().catch(() => ''); return /Sign in first: Claude Code isn't signed in on this computer yet\./.test(x) && x }, 10000)
        ok(!!said && await line.locator('button', { hasText: /^\s*Sign in\s*$/ }).count() === 1, 'New with Claude Code signed out: sign in first, with Sign in, before a chat starts', said || (await p.innerText('section.pane.home').catch(() => '')))
        await openPicker(p, p.locator('section.pane.home .home-chip-model'))
        const at0 = (await pickerSides(p)).find((x) => /^Claude Code/.test(x.name))
        ok(at0?.dim && /signed out/.test(at0.name) && await until(async () => await p.locator('.mpk .as-row[data-agent="claude"]').getByRole('button', { name: 'Sign in' }).count() === 1, 8000), 'its picker says so too, dimmed, with Sign in right there', [at0, await p.locator('.mpk').innerText().catch(() => '')])
        await p.keyboard.press('Escape')
        await shot(p, `${tag}new-signed-out`)
        await line.locator('button', { hasText: 'Sign in' }).click({ timeout: 5000 }).catch(() => {})
        await finishSignIn(k)
        ok(!!(await until(async () => (await line.count()) === 0 && !/Sign in first/.test(await p.innerText('section.pane.home')), 30000)), 'signed in from there: the line goes by itself', await line.innerText().catch(() => ''))
        ok(errors.length === 0, 'New with an agent signed out: no page errors', errors)
      } finally { await ctx.close(); k.stop() }
    }
  }

  // ---------- Setup closed with its X: the guesses are kept, Home, nothing in the way ----------
  {
    let saved = null
    // A slow first start: its first look at this computer takes a while, and you close it before then.
    // (No service worker, as in the desktop app: once one takes the page over, WebKit's test build
    // doesn't route what the page fetches, so the first look wouldn't be held, or seen.)
    let held = false
    const { ctx, p } = await open(LOOKS[0][1], { phone: true, before: async (c) => {
      await noServiceWorker(c)
      await c.route(/\/api\/setup$/, async (r) => {
        if (r.request().method() === 'GET' && !held) { held = true; await new Promise((ok) => setTimeout(ok, 2500)) }
        r.continue()
      })
    } })
    p.on('request', (r) => { if (/\/api\/setup$/.test(r.url()) && r.method() === 'POST') saved = r.postDataJSON() })
    await p.waitForSelector('.wiz-x')
    await p.click('.wiz-x')
    ok(!!(await until(() => saved, 8000)) && 'name' in saved && 'location' in saved, 'closing setup, even before its first look is back, saves the guessed defaults', saved)
    ok(!!(await until(async () => !(await p.$('.wiz')) && /Home/.test(await p.locator('.tabbar [role="tab"][aria-selected="true"]').innerText().catch(() => '')) && await p.locator('.hm').first().isVisible().catch(() => false), 8000)), 'the setup goes, and Home is there')
    ok(!(await p.$('.tour-card')) && !(await kit.api('/fleet')).agents.some((a) => a.chief), 'no tour, no chief started')
    await shot(p, `${tag}new-phone-3-closed`)
    await ctx.close()
  }

  // ---------- After setup, nothing to talk to yet; then a key ----------
  for (const phone of [false, true]) {
    const t = phone ? 'phone' : 'desktop'
    const { ctx, p, errors } = await open(LOOKS[1][1], { phone })
    // The first window, with nowhere to go back to: Home.
    ok(!!(await until(async () => (phone ? /Home/.test(await p.locator('.tabbar [role="tab"][aria-selected="true"]').innerText().catch(() => '')) : true) && await p.locator('.hm').first().isVisible().catch(() => false), 15000)), `${t}: a new install opens at Home, as there's nowhere to go back to`)
    await p.waitForTimeout(1500)
    if (phone) { await p.click('.tabbar button:has-text("Agents")'); await p.waitForTimeout(400); if (await p.$('.m-view-back')) { await p.click('.tabbar button:has-text("Agents")'); await p.waitForTimeout(400) } }
    await p.locator('[data-tour="new-agent"]:visible, .m-acts button:has-text("New Agent"):visible').first().click()
    await p.waitForSelector('.home-title', { timeout: 8000 })
    ok(!!(await until(async () => /What should we work on\?/.test(await p.innerText('.home-title')), 8000)) && /More options/.test(await p.innerText('.home-sub')), `${t}: Home with no projects: What should we work on?`)
    // Nothing here yet: Claude Code and Codex at its side, dimmed, each set up right there; no model yet.
    await openPicker(p, p.locator('.home-chip-model'))
    const sides = await until(async () => { const x = await pickerSides(p); return x.some((y) => /^Claude Code/.test(y.name)) && x }, 8000) || await pickerSides(p)
    await pickerSide(p, /^Claude Code/)
    const setUp = await until(async () => await p.locator('.mpk .as-row[data-agent="claude"]').getByRole('button', { name: 'Set up' }).count() === 1, 8000)
    ok(['Claude Code', 'Codex'].every((n) => sides.some((x) => x.name.startsWith(n) && x.dim && /not installed/.test(x.name))) && setUp, `${t}: Home's picker: Claude Code and Codex, not installed yet, each set up right there`, [sides, await p.locator('.mpk').innerText()])
    await shot(p, `${tag}new-${t}-3a-picker`)
    await pickerSide(p, 'chat')
    const menu = await until(async () => { const x = await p.locator('.mpk-main').innerText(); return /Add an API Key/.test(x) && x }, 8000) || await p.locator('.mpk-main').innerText()
    ok(/Add an API Key/.test(menu), `${t}: and Any model says how to add one`, menu)
    await p.keyboard.press('Escape')
    await p.fill('.home-box textarea', 'hello')
    await p.keyboard.press('Enter')
    // The plan you already pay for first, as Home's chip has it (3.28.1 said only an API key or a
    // local model).
    const nothing = await p.innerText('.home-err').catch(() => '')
    ok(/^Nothing to talk to yet\. Install an agent to use the plan you already pay for \(Claude Code with Claude, Codex with ChatGPT\), or add an API key\.$/.test(nothing.trim()), `${t}: Enter with nothing to talk to says what to add: an agent, for the plan you pay for, or a key`, nothing)
    if (!phone) {
      await p.click('.home-err button:has-text("Install an agent")')
      ok(!!(await p.waitForSelector('.modal.settings', { timeout: 5000 }).catch(() => null)), `${t}: and Install an agent opens Settings`)
      await p.keyboard.press('Escape')
      await p.waitForSelector('.modal.settings', { state: 'detached', timeout: 5000 }).catch(() => {})
    }
    ok(!(await sideways(p)), `${t}: Home: nothing wider than the screen`)
    await shot(p, `${tag}new-${t}-3b-home`)
    // Then more words in the box, as dictation puts them there: what Enter said of the words sent
    // goes (3.28.1 kept it under the new ones).
    await p.locator('.home-box textarea').evaluate((el) => { el.focus(); el.setSelectionRange(el.value.length, el.value.length); document.execCommand('insertText', false, ' there') })
    ok(!!(await until(async () => (await p.locator('.home-box textarea').inputValue()) === 'hello there' && !(await p.locator('.home-err').count()), 4000)), `${t}: then the words change (dictated): the red line goes`, { box: await p.locator('.home-box textarea').inputValue(), err: await p.innerText('.home-err').catch(() => null) })
    await p.click('.home-more')
    ok(!!(await p.waitForSelector('.new-agent', { timeout: 5000 }).catch(() => null)), `${t}: More options opens New agent`)
    await p.click('.na-mode button:has-text("In a project folder")')
    await p.waitForTimeout(300)
    let text = await p.innerText('.new-agent')
    ok(/No AI agents on this computer yet/.test(text) && /Install Claude Code/.test(text) && /Install Codex/.test(text) && !/your usual login/.test(text) && await p.$eval('.new-agent button[type=submit]', (x) => x.disabled), `${t}: in a project, nothing installed: install choices, no account, Start off`, text.slice(0, 500))
    ok(/In the sidebar/i.test(text) && /A new space called/.test(text) && !(await p.$('.new-agent select:not([aria-label="Model"])')), `${t}: where it goes is one line`)
    await p.click('.na-where .link-btn')
    ok(!!(await p.$('.new-agent .na-row select')), `${t}: Change shows the space and tab`)
    ok(await p.$eval('.new-agent .modal-foot', (el) => { const r = el.getBoundingClientRect(); return r.bottom <= window.innerHeight + 1 && r.top >= 0 }), `${t}: Start stays in view`)
    // A chat, with nothing to talk to yet.
    await p.click('.na-mode button:has-text("Plain chat")')
    await p.waitForTimeout(1200)
    text = await p.innerText('.new-agent')
    ok(/No model to talk to yet/.test(text) && await p.$eval('.new-agent button[type=submit]', (x) => x.disabled), `${t}: a chat: it says there's nothing to talk to yet`, text.slice(0, 300))
    await shot(p, `${tag}new-${t}-4-newchat-empty`)
    // A key (to the stand-in provider), then Check again: its models to pick from.
    await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
    await p.click('.new-agent button:has-text("Check again")')
    await until(async () => /GPT-5/.test(await p.innerText('.new-agent .na-pick-btn').catch(() => '')), 8000)
    await openPicker(p, p.locator('.new-agent .na-pick-btn'))
    await pickerSide(p, 'chat')
    const opts = await pickerRows(p)
    ok(opts.some((x) => x.id === 'openai:gpt-5' && x.name === 'GPT-5'), `${t}: the key's model is offered`, opts)
    await p.keyboard.press('Escape')
    await p.fill('.new-agent textarea', `Hi from ${t}`)
    await p.click('.new-agent button[type=submit]')
    ok(!!(await until(async () => (await p.innerText('body')).includes(`echo: Hi from ${t}`), 20000)), `${t}: the chat starts and the answer shows in Chat`)
    const tabs = await p.$$eval('[role=tablist][data-tour="views"] [role=tab]', (l) => l.map((x) => x.title || x.innerText.trim()))
    ok(!tabs.some((x) => /Files|Changes|Preview/.test(x)) && tabs.some((x) => /Chat/.test(x)), `${t}: a chat has no Files, Changes or Preview`, tabs)
    const sub = await p.$eval('.sub-where', (x) => x.innerText).catch(() => '')
    ok(/Any model/.test(sub) && !(await p.$('.path-chip')), `${t}: its header says Any model, no folder`, sub)
    const chip = await until(async () => { const c = await p.$eval('.model-chip .mc-name', (x) => x.innerText).catch(() => ''); return c === 'GPT-5' && c }, 6000)
    ok(!!chip, `${t}: the model button names the model in use`, await p.$eval('.model-chip .mc-name', (x) => x.innerText).catch(() => ''))
    ok(!!(await until(async () => !(await p.$('.state-tag.st-working')), 6000)), `${t}: done answering, not shown as working`)
    await shot(p, `${tag}new-${t}-5-chat`)
    await kit.api('/providers/openai', {}, 'DELETE')
    ok(errors.length === 0, `${t}: no page errors`, errors)
    await ctx.close()
  }

  // ---------- Model providers: a key the provider turns down, then a good one ----------
  {
    const { ctx, p, errors } = await open(LOOKS[1][1])
    // Settings › Agents & Models › Model Providers, asked for again until it's open: on a slow machine the app may not
    // be listening yet the first time.
    await p.waitForSelector('.rail-nav-btn', { timeout: 30000 }).catch(() => {})
    await until(async () => {
      if (!(await p.locator('.modal.settings').count())) await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'providers' } })))
      return (await p.locator('.pv-card').count()) > 0
    }, 45000, 1500)
    await p.waitForSelector('.pv-card')
    const card = p.locator('.pv-card', { hasText: 'OpenAI' }).first()
    await card.locator('.pv-card-main').click()
    await card.locator('input').nth(0).fill('sk-bad')
    await card.locator('input').nth(1).fill(`${model.url}/v1`)
    await card.locator('button[type=submit]').click()
    let text = await until(async () => { const x = await card.innerText(); return /turned it down/.test(x) && x }, 8000)
    ok(/Saved, but OpenAI turned it down: the key wasn't accepted/.test(text || '') && !/HTTP 401/.test(text || '') && /Key turned down/.test(text || ''), 'a key turned down: it says so on Save, in words, and its chip says so', text || (await card.innerText()))
    ok(/Chat with it now/.test(text || ''), 'and chat is still offered for it')
    await shot(p, `${tag}new-desktop-6-key-turned-down`)
    await card.locator('input').nth(0).fill('sk-test')
    await card.locator('button[type=submit]').click()
    text = await until(async () => { const x = await card.innerText(); return /The key works/.test(x) && x }, 8000)
    ok(/Saved\. The key works\./.test(text || '') && /Connected/.test(text || ''), 'a good key: "The key works", Connected', text || (await card.innerText()))
    ok(errors.length === 0, 'providers: no page errors', errors)
    await kit.api('/providers/openai', {}, 'DELETE')
    await ctx.close()
  }
  // ---------- Signing in always has a way through: Claude Code and Codex here, signed out ----------
  // In setup: Claude Code giving up on the browser, a code that doesn't work, its tab closed, each
  // said with Try again; Codex's one-time code instead of the browser. Then each one's own first
  // run in Chat, where the same ways through are on its card.
  {
    const k = await startKit('new-install-signin')
    for (const n of ['claude', 'codex']) k.program(n, fs.readFileSync(path.join(TEST, 'stand-ins', `${n}.cjs`), 'utf8'))
    standInSignIns(k)
    fs.writeFileSync(path.join(k.home, 'claude-login.json'), JSON.stringify({ endAfter: 2500 }))
    await k.api('/agents/catalog')
    const { ctx, p, errors } = await page(b, k.url, { ...LOOKS[1][1], before: noSignInPages })
    try {
      await settled(p)
      const claude = rowOf(p, 'claude')
      const codex = rowOf(p, 'codex')
      const says = (card, re) => until(async () => { const x = await card.innerText(); return re.test(x) && x }, 20000)
      // Claude Code gives up waiting for the browser.
      // (Windows CI: a stand-in Claude Code that's Node, run by a .cmd, prints its last line but
      // PowerShell never runs the line after it, so a sign-in's end isn't seen there; the real one is
      // a program of its own. To check on a Windows computer by hand.)
      const WIN_END = 'on Windows CI, the stand-in (Node run by a .cmd) never hands PowerShell back, so its end is not seen; to check on a real Windows computer'
      let x
      if (IS_WIN) {
        fs.writeFileSync(path.join(k.home, 'claude-login.json'), '{}')
        await press(claude, 'Sign in')
        await says(claude, /Your browser opened/)
        for (const what of ['the sign-in ending without signing in says so, and why, with Try again', 'Try again starts it again, in place of the one that ended', 'a code that doesn\'t work: Claude Code\'s words for it, and Try again']) skip(what, WIN_END)
      } else {
        await press(claude, 'Sign in')
        x = await says(claude, /The sign-in ended before you signed in/)
        // (Not said: what the sign-in's terminal showed, and how the server read it.)
        const seen = async () => { const out = []; for (const t of await signInTabs(k)) { const pane = t.panes?.[0]?.paneId; if (!pane) continue; out.push({ read: await k.api(`/signins/${encodeURIComponent(pane)}`).catch((e) => e.message), screen: String((await k.api(`/agents/${encodeURIComponent(pane)}/screen?lines=200`).catch(() => ({})))?.ansi || '').replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '').split('\n').map((l) => l.replace(/\r/g, '').trimEnd()).filter(Boolean).slice(-30) }) } return out }
        if (!ok(/timed out waiting for the browser/.test(x || '') && await claude.locator('button', { hasText: 'Try again' }).count() === 1, 'the sign-in ending without signing in says so, and why, with Try again', x || (await claude.innerText()))) console.log('the sign-in tabs then:', JSON.stringify(await seen(), null, 1))
        await shot(p, `${tag}new-signin-ended`)
        fs.writeFileSync(path.join(k.home, 'claude-login.json'), '{}')
        await claude.locator('button', { hasText: 'Try again' }).click()
        ok(!!(await says(claude, /Your browser opened/)) && (await signInTabs(k)).length === 1, 'Try again starts it again, in place of the one that ended', (await signInTabs(k)).map((t) => t.label))
        // A code that doesn't work.
        await claude.locator('input[aria-label="Sign-in code"]').waitFor({ timeout: 15000 })
        await claude.locator('input[aria-label="Sign-in code"]').fill('not-a-code')
        await claude.locator('button', { hasText: /^Sign in$/ }).click()
        x = await says(claude, /The sign-in ended before you signed in/)
        if (!ok(/that code isn't valid/.test(x || '') && await claude.locator('button', { hasText: 'Try again' }).count() === 1, 'a code that doesn\'t work: Claude Code\'s words for it, and Try again', x || (await claude.innerText()))) console.log('the sign-in tabs then:', JSON.stringify(await seen(), null, 1))
      }
      // Its tab closed while it waits.
      if (!IS_WIN) {
        await claude.locator('button', { hasText: 'Try again' }).click()
        await says(claude, /Your browser opened/)
      }
      for (const t of await signInTabs(k)) await k.api(`/tabs/${t.tabId}/close`, {})
      x = await says(claude, /The sign-in was closed before you signed in/)
      ok(!!x && await claude.locator('button', { hasText: 'Try again' }).count() === 1, 'its tab closed before signing in: said so, with Try again', x || (await claude.innerText()))
      // Codex: the browser's way, or a one-time code instead. A computer with no screen (Linux with no
      // display, as on CI) has no browser to open: there it's the one-time code from the start
      // (server/accounts.js NO_BROWSER).
      await press(codex, 'Sign in')
      if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
        skip('Codex: its browser sign-in, and Other ways to sign in', 'no screen here: Codex signs in with a one-time code from the start')
      } else {
        x = await says(codex, /Your browser opened/)
        // (The stand-in opens the browser from a process of its own, which writes it down a moment later.)
        const toCodex = (u) => /auth\.openai\.com\/oauth\/authorize\?.*redirect_uri=http%3A%2F%2Flocalhost/.test(u)
        const opened = await until(() => openedBy(k).some(toCodex), 5000, 100)
        ok(!!x && /Sign in with ChatGPT/.test(x) && !!opened, 'Codex: its browser sign-in', { card: x || (await codex.innerText()), opened: openedBy(k) })
        await press(codex, 'Other ways to sign in')
        ok(/With a one-time code/.test(await codex.innerText()) && /For when the browser can't come back to this computer/.test(await codex.innerText()) && /With an API key/.test(await codex.innerText()), 'and a way out when the browser can\'t come back to it, under Other ways to sign in', await codex.innerText())
        await press(codex, 'With a one-time code')
      }
      x = await says(codex, /ABCD-12345/)
      const where = await codex.locator('a', { hasText: 'Open the sign-in page' }).getAttribute('href').catch(() => null)
      const tabs = (await signInTabs(k)).filter((t) => /Codex/.test(t.label))
      ok(!!x && /enter this code there/.test(x) && where === 'https://auth.openai.com/codex/device' && tabs.length === 1, 'With a one-time code: Codex\'s page and its one-time code, in place of the browser\'s sign-in', { x, where, tabs: tabs.map((t) => t.label) })
      await shot(p, `${tag}new-signin-codex-code`)
      fs.writeFileSync(path.join(k.home, 'codex-device-ok'), '')
      ok(await stateIs(codex, 'ready', 20000), 'signed in on that page: Codex is ready', await codex.innerText())
      ok(errors.length === 0, 'signing in: no page errors', errors)
    } finally { await ctx.close() }

    // Each one's own first run in Chat (Claude Code 2.1.311's and Codex's sign-in screens).
    await k.api('/setup', {})
    signedOut(k)
    fs.rmSync(path.join(k.home, '.codex'), { recursive: true, force: true })
    fs.rmSync(path.join(k.home, 'codex-device-ok'), { force: true })
    for (const n of ['claude', 'codex']) fs.writeFileSync(path.join(k.home, `${n}-first-run.json`), '{}')
    const work = path.join(k.home, 'work')
    fs.mkdirSync(work, { recursive: true })
    const agent = async (kind) => {
      const a = await k.api('/agents/launch', { kind, cwd: work, label: `First ${kind}`, newSpace: 'Work' })
      await until(async () => (await k.api('/fleet')).agents.find((x) => x.paneId === a.paneId)?.setup, 15000)
      return a
    }
    const step = async (a) => (await k.api('/fleet')).agents.find((x) => x.paneId === a.paneId)?.setup || null
    for (const phone of [false, true]) {
      const t = phone ? 'phone' : 'desktop'
      const { ctx: c2, p: q, errors: errs } = await page(b, k.url, { ...LOOKS[1][1], phone, before: noSignInPages })
      try {
        await q.waitForSelector('.rail-nav-btn, .tabbar', { timeout: 30000 }).catch(() => {})
        const show = async (a) => { await listening(q, 'bridge-open-agent'); return q.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), a.paneId) }
        const card = q.locator('.firstrun')
        // Claude Code: Sign in, the browser opens; the page that shows a code, and the code here.
        const c = await agent('claude')
        await show(c)
        await card.locator('button', { hasText: 'Sign in with Claude account' }).click({ timeout: 15000 })
        const x = await until(async () => { const s = await card.innerText().catch(() => ''); return /can't connect to localhost/.test(s) && s }, 15000)
        const href = await card.locator('a', { hasText: 'Sign in with a code' }).getAttribute('href').catch(() => null)
        ok(!!x && /Your browser opened to sign in/.test(x) && /^https:\/\/claude\.com\/cai\/oauth\/authorize\?/.test(href || ''), `${t}: a new Claude Code's sign-in in Chat: the browser opened, and a code instead when it can't come back`, x ? { x, href } : { href, card: await card.innerText().catch(() => ''), step: await step(c), screen: await screenOf(k, c.paneId) })
        await shot(q, `${tag}new-${t}-firstrun-claude`)
        await card.locator('a', { hasText: 'Sign in with a code' }).click()
        await card.locator('input[aria-label="Sign-in code"]').fill(`good-${t}`)
        await card.locator('button', { hasText: /^Sign in$/ }).click()
        ok(!!(await until(async () => logOf(k.home, 'claude-codes.log').includes(`good-${t}`) && !(await step(c)) && !(await q.$('.firstrun')), 20000)), `${t}: the code goes in at its prompt, it's signed in, and the card is gone`, { codes: logOf(k.home, 'claude-codes.log'), step: await step(c) })
        // Codex: waiting for the browser; a one-time code instead.
        const o = await agent('codex')
        await show(o)
        const y = await until(async () => { const s = await card.innerText().catch(() => ''); return /Sign in with a code instead/.test(s) && s }, 15000)
        ok(!!y, `${t}: a new Codex waiting for the browser offers a one-time code instead`, y)
        await card.locator('button', { hasText: 'Sign in with a code instead' }).click()
        const z = await until(async () => { const s = await card.innerText().catch(() => ''); return /ABCD-12345/.test(s) && s }, 15000)
        const devicePage = await card.locator('a', { hasText: 'Open the sign-in page' }).getAttribute('href').catch(() => null)
        ok(!!z && devicePage === 'https://auth.openai.com/codex/device', `${t}: which goes to its own Sign in with Device Code, and shows the page and the code`, { z, devicePage, typed: logOf(k.home, 'codex-typed.log') })
        await shot(q, `${tag}new-${t}-firstrun-codex-code`)
        fs.writeFileSync(path.join(k.home, 'codex-device-ok'), '')
        ok(!!(await until(async () => !(await step(o)) && !(await q.$('.firstrun')), 20000)), `${t}: signed in on that page, Codex carries on and the card is gone`, await step(o))
        ok(errs.length === 0, `${t}: first runs: no page errors`, errs)
        for (const a of [c, o]) { const tab = (await k.api('/fleet')).agents.find((x) => x.paneId === a.paneId)?.tabId; if (tab) await k.api(`/tabs/${tab}/close`, {}).catch(() => {}) }
        fs.rmSync(path.join(k.home, 'codex-device-ok'), { force: true })
        fs.rmSync(path.join(k.home, '.codex'), { recursive: true, force: true })
        signedOut(k)
      } finally { await c2.close() }
    }
    k.stop()
  }

  // ---------- On a Mac's desktop app (stood in for): the first run asks macOS for nothing ----------
  // (Until 3.31 it had a Permissions step.) Each is asked by the feature that needs it, the first time.
  {
    const k = await startKit('new-install-perms', { config: { home: undefined }, env: { BRIDGE_NODE_DIST: `http://127.0.0.1:${nodeOrg.address().port}`, ...(IS_WIN ? { BRIDGE_PATH: '' } : {}) } })
    const mac = async (c) => {
      await noServiceWorker(c)
      await c.addInitScript(() => {
        window.__perm = []
        const note = (x, back) => async (y) => { window.__perm.push(`${x}:${y}`); return back }
        window.bridgeApp = { platform: 'darwin', desktop: true, fixTile: note('tile', true), closeFixTile: async () => true, permission: { kinds: async () => ['microphone', 'screen'], status: async () => 'ask', ask: note('ask', 'opened'), open: note('open', 'opened'), reset: async () => null, canReset: async () => false } }
        if (window.Notification) window.Notification.requestPermission = note('ask', 'denied')
      })
    }
    const { ctx, p, errors } = await page(b, k.url, { before: mac })
    try {
      await settled(p)
      ok(!(await p.locator('.wiz .perm-row, .wiz-perms').count()), 'a Mac\'s desktop app: the same one page, with no Permissions to go through')
      await p.click('.wiz-foot .btn.primary')
      await until(async () => !(await p.$('.wiz')), 10000)
      await p.waitForTimeout(1500)
      ok((await p.evaluate(() => window.__perm)).length === 0, 'from opening it to Home: macOS asked for nothing', await p.evaluate(() => window.__perm))
      ok(errors.length === 0, 'a Mac\'s desktop app: no page errors', errors)
    } finally { await ctx.close(); k.stop() }
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
  model.stop()
  nodeOrg.close()
}
process.exit(done().fail ? 1 : 0)
