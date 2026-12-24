// A brand-new computer, in the browser named by BRIDGE_TEST_BROWSER, on a desktop and a phone:
// setup's first step (how much to set up: Just what agents need, picked, as it asks for no password
// and nothing to allow, Everything, or Later; Later here, setup-all tries Everything; and keeping the
// computer awake for your phone, ticked), then setup with nothing installed (each agent can be installed from there, or an API key used), an
// agent's install (the kit's stand-in installer runs, never the real one) moving its card on to
// signing in, Node.js installed with one click from a stand-in nodejs.org, on Windows too (and a
// download that doesn't match its checksum turned away), the recommended Just what agents need
// itself (on a Mac without Apple's developer tools, simulated: still no password, no terminal,
// nothing to allow, never the developer tools; Node.js's progress on the Install of an agent that
// waits for it, and in the top bar once setup is closed, until it's in), closing setup, Home with
// nothing to talk to, New agent, a chat with any model once a key is in, and a key the provider
// turns down. Home as Bridge AI starts (on): a new install's first window, setup done, opens at Home
// on a desktop and a phone, as there's nowhere to go back to. Where setup ends: Home, or New when an
// agent was set up in it (Today's brief not counting the Chief of Staff it started as one of yours);
// and New (and Home's tile) with an agent signed out: sign in first, with Sign in. Setup's strip once
// what it set up is ready, and what Enter said with nothing to talk to going once the words change.
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { startKit, startModel, checks, until, browser, page, shot, noServiceWorker, IS_WIN, IS_MAC, TEST, devToolsStandIn, listening, pastUse } from '../lib/harness.mjs'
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
// Setup's first steps: what it's for (Agents and meetings, as picked, unless use says), then how
// much to set up: Later (setup-all tries the others).
const later = async (p, use = null) => { await pastUse(p, use); await p.waitForSelector('.wiz-levels', { timeout: 15000 }); await p.check('input[name="wiz-level"][value="later"]'); await p.click('.wiz-foot button:has-text("Continue")') }
const rowsOf = (p) => p.$$eval('.wiz-agents li', (l) => l.map((li) => ({ name: li.querySelector('b')?.innerText, note: li.querySelector('small')?.innerText, btn: li.querySelector('.signin')?.innerText.replace(/\s+/g, ' ').trim() })))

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

  // ---------- First run, nothing installed ----------
  for (const phone of [false, true]) for (const [name, look] of LOOKS) {
    const t = `${phone ? 'phone' : 'desktop'} ${name}`
    const { ctx, p, errors } = await open(look, { phone })
    // What it's for, first: four, Agents and meetings picked; My notes are in Obsidian alongside.
    await p.waitForSelector('.wiz-uses', { timeout: 15000 })
    const uses = await p.$$eval('.wiz-uses li', (l) => l.map((li) => `${li.querySelector('input').checked ? '*' : ''}${li.querySelector('b').innerText}`))
    ok(uses.join('|') === 'Agents|Meetings|*Agents and meetings|Everything' && /What will you use Bridge AI for\?/.test(await p.innerText('.wiz-body h2')), `${t}: setup first asks what Bridge AI is for, Agents and meetings picked`, uses)
    ok(/Tools, Bots and Scheduled Routines turned on too/.test(await p.innerText('.wiz-uses li:last-child')) && (await p.$$('.wiz-steps li')).length >= 4 && /What for/.test(await p.innerText('.wiz-steps li.now')), `${t}: each says what it turns on, and it's a step of its own`)
    ok(!!(await p.$('.wiz-notes input[type="checkbox"]')) && !(await p.isChecked('.wiz-notes input[type="checkbox"]')) && /My notes are in Obsidian/.test(await p.innerText('.wiz-notes')), `${t}: My notes are in Obsidian is offered alongside, not ticked`)
    ok(!(await sideways(p)), `${t}: what it's for: nothing wider than the screen`)
    await shot(p, `${tag}new-${phone ? 'phone' : 'desktop'}-${name}-0-what-for`)
    await pastUse(p)
    await p.waitForSelector('.wiz-levels', { timeout: 15000 })
    const levels = await p.$$eval('.wiz-levels li', (l) => l.map((li) => `${li.querySelector('input').checked ? '*' : ''}${li.querySelector('b').innerText}`))
    ok(levels.join('|') === '*Just what agents need (recommended)|Everything|Later', `${t}: setup starts with how much to set up, the one with no password or permissions picked`, levels)
    ok(/^Set up Node\.js$/.test((await p.innerText('.wiz-foot .btn.primary')).trim()), `${t}: and says what Continue does`)
    // Off a Mac, Everything installs nothing that asks (no Homebrew), so it doesn't say it will.
    ok(/No password, nothing to allow/.test(await p.innerText('.wiz-levels li.on')) && (!IS_MAC || /Asks for your password once/.test(await p.innerText('.wiz-levels li:not(.on)'))), `${t}: each says whether it asks for anything`)
    ok(await p.isChecked('.wiz-awake input'), `${t}: keeping this computer awake for your phone is offered, ticked`)
    ok(!(await sideways(p)), `${t}: the first step: nothing wider than the screen`)
    await shot(p, `${tag}new-${phone ? 'phone' : 'desktop'}-${name}-0-how-much`)
    await later(p)
    await p.waitForSelector('.wiz-agents li', { timeout: 15000 })
    ok(!(await p.$('.wiz-strip')), `${t}: Later sets nothing going`)
    const rows = await rowsOf(p)
    ok(rows.map((r) => r.name).join('|') === 'Claude Code|Codex|Gemini CLI|GitHub Copilot CLI|Cursor Agent' && /Pro, Max or Team/.test(rows[0].note) && /ChatGPT Plus/.test(rows[1].note), `${t}: setup offers the plans you might pay for, Claude Code and Codex first`, rows)
    ok(rows.every((r) => /^(Install|Get Node\.js)/.test(r.btn || '')), `${t}: each can be installed from here (Node.js first where it's needed)`, rows.map((r) => r.btn))
    ok(/An API key works too/.test(await p.innerText('.wiz-body')) && !!(await p.$('.wiz-key input[aria-label="API key"]')) && !(await p.$('select[aria-label="Chief of Staff"]')), `${t}: or an API key, and no chief to pick yet`)
    ok(/Neither yet\? Continue: dictation and meeting transcripts work on this computer without one\./.test(await p.innerText('.wiz-without').catch(() => '')), `${t}: and that, with neither, dictation and meeting transcripts work all the same`)
    ok(!(await sideways(p)), `${t}: nothing wider than the screen`)
    await shot(p, `${tag}new-${phone ? 'phone' : 'desktop'}-${name}-1-setup`)
    await p.click('.wiz-foot button:has-text("Continue")')
    await p.waitForSelector('.wiz-scan:not(:has(.aa-spin))', { timeout: 15000 })
    ok(/No projects yet/.test(await p.innerText('.wiz-body')) && /^Start$/.test((await p.innerText('.wiz-foot .btn.primary')).trim()), `${t}: no projects yet says so, and Start`)
    ok(errors.length === 0, `${t}: no page errors`, errors)
    await ctx.close()
  }

  // ---------- Installing an agent: the server runs its installer in a tab (the kit's stand-in
  // installer, never the real one), the card shows how it's going, then signs in by itself. The
  // Claude Code it leaves signs in as Claude Code 2.1.311 does (stand-ins/claude.cjs): it opens the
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
    await later(p)
    await p.waitForSelector('.wiz-agents li')
    const card = p.locator('.wiz-agents li').first()
    const was = openedBy(kit).length
    await card.locator('button', { hasText: 'Install' }).click()
    const li = await until(async () => { const x = await card.innerText(); return /Downloading 64%/.test(x) && x }, 30000)
    ok(!!li && /Installing…/.test(li) && /Then the sign-in starts by itself/.test(li), `${t}: Install shows it's going, with the installer's last lines, and that signing in comes next by itself`, li || (await card.innerText()))
    const ran = fs.readFileSync(path.join(kit.bin, 'installs.log'), 'utf8').trim().split('\n').pop()
    ok(IS_WIN ? /install\.ps1/.test(ran) : /curl -fsSL https:\/\/claude\.ai\/install\.sh \| bash/.test(ran), `${t}: it's Claude Code's own installer for this computer (stood in for)`, ran)
    const waiting = await until(async () => { const x = await card.innerText(); return /Installed\. Now sign in once/.test(x) && /Your browser opened to sign in with your Claude account/.test(x) && x }, 40000)
    ok(!!waiting, `${t}: once installed, its sign-in starts by itself, and the card says the browser opened for it`, waiting || (await card.innerText()))
    ok(!!(await until(async () => (await signInTabs(kit)).length === 1 && openedBy(kit).slice(was).some((u) => /redirect_uri=http%3A%2F%2Flocalhost%3A\d+%2Fcallback/.test(u)), 10000)), `${t}: it's Claude Code's own sign-in, which opened the browser to come back to it on localhost`, openedBy(kit))
    await shot(p, `${tag}new-${t}-2-signing-in`)
    if (!phone) {
      // The browser can't get back to it: the page that shows a code, and the code pasted here.
      const link = card.locator('a', { hasText: 'Sign in with a code' })
      const href = (await link.getAttribute('href').catch(() => null)) || ''
      ok(/^https:\/\/claude\.com\/cai\/oauth\/authorize\?/.test(href) && href.includes(encodeURIComponent('https://platform.claude.com/oauth/code/callback')), 'desktop: "Browser says it can\'t connect to localhost" offers the link Claude Code printed, to the page that shows a code', href)
      await link.click()
      await card.locator('input[aria-label="Sign-in code"]').fill('good-code#stand-in-state')
      await shot(p, `${tag}new-desktop-2b-code`)
      await card.locator('button', { hasText: /^Sign in$/ }).click()
      ok(!!(await until(() => logOf(kit.home, 'claude-codes.log').includes('good-code#stand-in-state'), 10000)), 'desktop: the code is typed at Claude Code\'s "Paste code here" prompt', logOf(kit.home, 'claude-codes.log'))
    } else {
      // The browser comes back to it on localhost: signed in, nothing to paste.
      const port = fs.readFileSync(path.join(kit.home, 'claude-login-port.txt'), 'utf8').trim()
      await fetch(`http://127.0.0.1:${port}/callback?code=stand-in&state=stand-in-state`).catch(() => {})
    }
    ok(!!(await until(async () => /Ready to work/.test(await card.innerText()), 30000)), `${t}: signed in, the card says it's ready`, await card.innerText())
    ok(!!(await until(async () => !(await signInTabs(kit)).length, 30000)), `${t}: and the sign-in's tab closes by itself`, await tabsSay(kit))
    ok(!!(await p.$('select[aria-label="Chief of Staff"]')), `${t}: and the chief can be picked`)
    await shot(p, `${tag}new-${t}-2-installed`)
    ok(errors.length === 0, `${t}: install: no page errors`, errors)
    await ctx.close()
    await uninstall('claude')
    signedOut(kit)
    await kit.api('/subscriptions?refresh=1')
  }
  fs.rmSync(path.join(kit.bin, 'claude.standin.cjs'), { force: true })
  const codexLine = (await kit.api('/agents/catalog')).find((a) => a.kind === 'codex')?.install || ''
  ok(IS_WIN ? codexLine.startsWith("$env:CODEX_NON_INTERACTIVE='1'; ") : /\| CODEX_NON_INTERACTIVE=1 sh$/.test(codexLine), 'Codex installs without its installer stopping to ask whether to start it, in a tab nobody watches', codexLine)

  // ---------- Node.js, for agents that only come through npm, installed with one click ----------
  {
    // A download that doesn't match the checksum nodejs.org publishes is turned away.
    dist.bad = true
    await kit.api('/tools/node', {})
    const bad = await until(async () => (await kit.api('/tools/node')).job?.error, 30000)
    ok(/doesn't match the checksum/.test(bad || ''), 'a Node.js download that doesn\'t match its checksum is turned away', bad)
    ok(!(await kit.api('/tools/node')).ours, 'and nothing is kept')
    dist.bad = false
    const { ctx, p, errors } = await open(LOOKS[1][1])
    await later(p)
    await p.waitForSelector('.wiz-agents li')
    const gem = p.locator('.wiz-agents li', { hasText: 'Gemini CLI' })
    // The card asks how it's going every second, and an answer with nothing going and no Node.js
    // says "Node.js is installed, but Bridge AI can't find it". Asked here many times at once, from
    // once the install is under way: none may say so.
    const asked = { going: 0, lost: [], on: true }
    const watch = (async () => {
      while (asked.on) {
        await Promise.all(Array.from({ length: 4 }, async () => {
          const at = Date.now()
          const s = await kit.api('/tools/node').catch(() => null)
          if (s?.job) asked.going ||= Date.now()
          else if (s && asked.going && at > asked.going && !s.have) asked.lost.push(s)
        }))
      }
    })()
    await gem.locator('button', { hasText: 'Install Node.js' }).click({ timeout: 8000 })
    const node = await until(async () => { const s = await kit.api('/tools/node'); return s.have && !s.job && s }, 90000)
    asked.on = false
    await watch
    ok(node?.ours === NODE_V, 'Install Node.js: it\'s installed in Bridge AI\'s own folder, and found', node || (await kit.api('/tools/node')))
    ok(!!asked.going && !asked.lost.length, 'and while it installs, it never says it\'s done and can\'t find it', { going: !!asked.going, lost: asked.lost.slice(0, 2) })
    ok(!!(await until(async () => /^Install\b(?! Node)(?! ·)/.test((await gem.locator('.signin').innerText().catch(() => '')).trim()), 12000)), 'and the agent\'s card moves on to installing it', await gem.innerText())
    await shot(p, `${tag}new-desktop-2b-node`)
    // Then the agent, through npm: with Bridge AI's own download cache (npm's shared one can hold
    // files you can't change), and, where npm's global folder needs an administrator, into ~/.local.
    if (!IS_WIN) { const g = path.join(kit.home, 'npm-global', 'lib', 'node_modules'); fs.mkdirSync(g, { recursive: true }); fs.chmodSync(g, 0o555) }
    await gem.locator('button', { hasText: /^\s*Install\s*$/ }).click({ timeout: 8000 })
    const ran = await until(() => (fs.existsSync(path.join(kit.bin, 'installs.log')) ? fs.readFileSync(path.join(kit.bin, 'installs.log'), 'utf8') : '').split('\n').find((l) => /gemini-cli/.test(l)), 30000)
    const cache = /--cache '?([^' ]+)'?/.exec(ran || '')?.[1] || ''
    ok(/^npm install -g /.test(ran || '') && path.resolve(cache).startsWith(path.resolve(kit.data) + path.sep), "Gemini CLI installs through npm with Bridge AI's own cache", ran)
    ok(IS_WIN ? !/--prefix/.test(ran) : (ran || '').includes(`--prefix ${path.join(kit.home, '.local')}`), IS_WIN ? 'in npm\'s own folder (yours on Windows)' : 'into ~/.local, since npm\'s global folder needs an administrator', ran)
    ok(!!(await until(async () => /Now sign in once/.test(await gem.innerText()) && !!(await gem.locator('.signin-wait').count()), 30000)), 'and its card moves on to signing in, which starts by itself', await gem.innerText())
    ok(errors.length === 0, 'Node.js: no page errors', errors)
    await ctx.close()
    await uninstall('gemini')
  }

  // ---------- The recommended path, Just what agents need: Node.js, and nothing that asks ----------
  // On a Mac without Apple's developer tools too: they're for Everything, never this. Node.js's
  // download (slow here) shows where it's needed: the Install of an agent that waits for it, and,
  // once setup is closed, the top bar, until it's in.
  {
    dist.slow = true
    const k = await startKit('new-install-basic', { env: ({ bin }) => { if (IS_MAC) devToolsStandIn(bin); return { BRIDGE_NODE_DIST: `http://127.0.0.1:${nodeOrg.address().port}`, ...(IS_WIN ? { BRIDGE_PATH: '' } : {}) } } })
    const { ctx, p, errors } = await page(b, k.url, LOOKS[1][1])
    try {
      await pastUse(p)
      await p.waitForSelector('.wiz-levels', { timeout: 15000 })
      ok(await p.isChecked('input[name="wiz-level"][value="basic"]'), 'recommended: Just what agents need is picked')
      await p.click('.wiz-foot button:has-text("Set up Node.js")')
      await p.waitForSelector('.sa-list', { timeout: 10000 })
      const listed = await p.$$eval('.sa-item b', (l) => l.map((x) => x.innerText))
      ok(listed.join('|') === 'Node.js', 'it sets up Node.js alone (never the developer tools, even on a Mac without them)', listed)
      const plan = await k.api('/setup/plan')
      ok(plan.run?.ids.join('|') === 'node' && !plan.needsYou && !plan.openId, 'nothing waiting for you, no terminal', plan.run)
      if (IS_MAC) ok(plan.items.some((i) => i.id === 'devtools' && i.state === 'todo'), 'though Everything would offer the developer tools here', plan.items.map((i) => i.id))
      const row = await until(async () => { const x = await p.locator('.sa-item', { hasText: 'Node.js' }).innerText(); return /Downloading \d+%/.test(x) && x }, 15000)
      ok(!!row, 'Node.js says how far its download is', row || (await p.locator('.sa-item', { hasText: 'Node.js' }).innerText()))
      await p.click('.wiz-foot button:has-text("Continue")')
      await p.waitForSelector('.wiz-agents li', { timeout: 15000 })
      const gem = p.locator('.wiz-agents li', { hasText: 'Gemini CLI' })
      const waits = await until(async () => { const x = (await gem.locator('.signin').innerText().catch(() => '')).replace(/\s+/g, ' '); return /Install · waiting for Node\.js( \d+%)?/.test(x) && x }, 15000)
      ok(!!waits, 'an agent that needs Node.js: its Install says it\'s waiting for Node.js, with how far it is', waits || (await gem.innerText()))
      ok(await gem.locator('button[disabled]', { hasText: 'waiting for Node.js' }).count() === 1, 'and can\'t be pressed until then')
      ok(/^Install$/.test((await p.locator('.wiz-agents li', { hasText: 'Claude Code' }).locator('button').first().innerText()).trim()), 'one that doesn\'t need it can be installed straight away')
      await shot(p, `${tag}new-basic-waiting-for-node`)
      await p.click('.wiz-foot button:has-text("Continue")')
      await p.waitForSelector('.wiz-foot .btn.primary:not([disabled])', { timeout: 15000 })
      await p.click('.wiz-foot .btn.primary')
      ok(!!(await until(async () => !(await p.$('.wiz')), 10000)), 'setup closed while Node.js still downloads')
      const chip = await until(async () => { const x = await p.innerText('.setup-chip', { timeout: 1000 }).catch(() => ''); return /^Setting up · 0 of 1$/.test(x) && x }, 10000)
      ok(!!chip, 'the top bar says it\'s still setting up: 0 of 1', await p.innerText('.setup-chip', { timeout: 1000 }).catch(() => ''))
      await shot(p, `${tag}new-basic-top-bar`)
      ok(!!(await until(async () => { const s = await k.api('/tools/node'); return s.have && !s.job }, 60000)), 'Node.js arrives')
      ok(!!chip && !!(await until(async () => !(await p.$('.setup-chip')), 15000)), 'and the top bar\'s Setting up goes by itself')
      // Nothing that asks: no terminal, no password, no installer, nothing of macOS's opened.
      ok(!((await k.api('/fleet')).tabs || []).some((x) => x.label === 'Set up Bridge AI') && !fs.existsSync(path.join(k.bin, 'installs.log')) && !fs.existsSync(path.join(k.bin, 'passwords.log')), 'it never opened a terminal, ran an installer or asked for a password')
      ok(!/\[fix dry-run\]/.test(k.log()) && !fs.existsSync(path.join(k.bin, 'xcode-select.log')), 'nor opened System Settings, or macOS\'s window for the developer tools', k.log().split('\n').filter((l) => /dry-run|xcode/.test(l)))
      ok(errors.length === 0, 'Just what agents need: no page errors', errors)
    } finally { await ctx.close(); k.stop(); dist.slow = false }
  }

  // ---------- Node.js in on the first step: Your AI doesn't ask for it again ----------
  // (3.28.1's Your AI kept its look from before Node.js was in: Gemini CLI said Install Node.js, It
  // needs Node.js first, just after the first step said Node.js was ready.)
  {
    const k = await startKit('new-install-node-first', { env: { BRIDGE_NODE_DIST: `http://127.0.0.1:${nodeOrg.address().port}`, ...(IS_WIN ? { BRIDGE_PATH: '' } : {}) } })
    const { ctx, p, errors } = await page(b, k.url, LOOKS[1][1])
    try {
      await pastUse(p)
      await p.waitForSelector('.wiz-levels', { timeout: 15000 })
      await p.click('.wiz-foot button:has-text("Set up Node.js")')
      ok(!!(await until(async () => { const s = await k.api('/tools/node'); return s.have && !s.job }, 60000)) && !!(await until(async () => /Ready/.test(await p.locator('.sa-item', { hasText: 'Node.js' }).innerText().catch(() => '')), 10000)), 'Node.js set up on the first step, and said to be ready')
      await p.click('.wiz-foot button:has-text("Continue")')
      await p.waitForSelector('.wiz-agents li', { timeout: 15000 })
      const gem = p.locator('.wiz-agents li', { hasText: 'Gemini CLI' })
      const btn = await until(async () => { const x = (await gem.locator('.signin').innerText().catch(() => '')).replace(/\s+/g, ' ').trim(); return /^Install$/.test(x) && x }, 8000)
      ok(!!btn, 'then Your AI offers Gemini CLI\'s Install, not Install Node.js again', await gem.innerText().catch(() => ''))
      // The strip under it says what was set up is ready, and where more is (3.28.1: "Set up: 1 of 1
      // ready. The rest is in …", as though something were left).
      const strip = await until(async () => { const x = (await p.innerText('.wiz-strip').catch(() => '')).replace(/\s+/g, ' ').trim(); return /^Set up and ready: Node\.js\.( More to set up is in Settings › .+\.)?$/.test(x) && x }, 8000)
      ok(!!strip, 'and the strip under it: Node.js set up and ready, in words that read as such', strip || await p.innerText('.wiz-strip').catch(() => ''))
      ok(errors.length === 0, 'Node.js in on the first step: no page errors', errors)
    } finally { await ctx.close(); k.stop() }
  }

  // ---------- Where setup ends: Home, whatever you came for; New only when you set up an agent in it ----------
  // (3.28.1 opened New, "What should we work on?", for everyone: someone who came for meeting notes or
  // dictation was put in front of a coding prompt.) With Home on, as Bridge AI starts. And New with an
  // agent that isn't signed in: it says to sign in first, with the sign-in right there, as setup's card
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
    const toTheEnd = async (p) => {
      await p.click('.wiz-foot button:has-text("Continue")')
      await p.waitForSelector('.wiz-foot .btn.primary:not([disabled])', { timeout: 15000 })
      await p.click('.wiz-foot .btn.primary')
    }
    // Nothing set up (Later, no agent, no key): Start ends on Home.
    {
      const k = await startKit('new-install-lands-home', { config: { home: undefined } })
      const { ctx, p, errors } = await page(b, k.url, LOOKS[1][1])
      try {
        await later(p)
        await p.waitForSelector('.wiz-agents li', { timeout: 15000 })
        await toTheEnd(p)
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
    {
      const k = await startKit('new-install-lands-new', { config: { home: undefined } })
      fs.writeFileSync(path.join(k.bin, 'claude.standin.cjs'), claudeStandIn)
      standInSignIns(k)
      const { ctx, p, errors } = await page(b, k.url, { ...LOOKS[1][1], before: noSignInPages })
      try {
        await later(p)
        await p.waitForSelector('.wiz-agents li', { timeout: 15000 })
        const card = p.locator('.wiz-agents li').first()
        await card.locator('button', { hasText: 'Install' }).click()
        await finishSignIn(k)
        ok(!!(await until(async () => /Ready to work/.test(await card.innerText()), 30000)), 'an agent set up in setup: Claude Code installed and signed in there', await card.innerText())
        await toTheEnd(p)
        const at = await until(async () => { const f = await front(p); return !(await p.$('.wiz')) && f.new && !f.home && f }, 10000)
        ok(!!at && /What should we work on\?/.test(await p.innerText('section.pane.home .home-title').catch(() => '')), 'and setup ends on New, ready for its first message', await front(p))
        await shot(p, `${tag}new-lands-new`)
        // Chief of Staff, which setup started, isn't one of your agents in Today's brief (3.28.1 said
        // "1 working" before anything was started).
        const chief = await until(async () => (await k.api('/fleet')).agents.find((a) => a.chief && a.status === 'working'), 20000)
        const brief = (await k.api('/brief?unit=f&primary=claude')).lines.find((l) => l.key === 'agents')?.text || ''
        ok(!!chief && /^0 working, 0 waiting on you, 0 finished and unread\.$/.test(brief), 'Today\'s brief: Chief of Staff, started by setup and at work, isn\'t counted among your agents', { chief: chief?.status || null, brief })
        ok(errors.length === 0, 'setup ending on New: no page errors', errors)
      } finally { await ctx.close(); k.stop() }
    }
    // My notes are in Obsidian, alongside Meetings: the vaults Obsidian knows here offered (from its
    // own list: nothing in a vault is looked at), the open one first; the one picked kept, and Bridge
    // AI Sync on, with where to turn on the plugin said. Home for meetings alone.
    {
      const k = await startKit('new-install-obsidian', { config: { home: undefined } })
      const conf = IS_MAC ? path.join(k.home, 'Library', 'Application Support', 'obsidian') : IS_WIN ? path.join(k.home, 'AppData', 'Roaming', 'obsidian') : path.join(k.home, '.config', 'obsidian')
      const notes = path.join(k.home, 'Notes')
      const work = path.join(k.home, 'Work vault')
      fs.mkdirSync(conf, { recursive: true })
      fs.writeFileSync(path.join(conf, 'obsidian.json'), JSON.stringify({ vaults: { a1: { path: work, ts: 1, open: false }, b2: { path: notes, ts: 2, open: true }, c3: { path: 'not/absolute', ts: 3 } }, frame: 'hidden' }))
      const { ctx, p, errors } = await page(b, k.url, LOOKS[1][1])
      try {
        await p.waitForSelector('.wiz-uses', { timeout: 15000 })
        ok(!(await p.$('.wiz-vault')), 'My notes are in Obsidian, not ticked: nothing more asked')
        await p.click('.wiz-notes label.wiz-awake')
        const sel = p.locator('.wiz-vault select')
        await sel.waitFor({ timeout: 10000 })
        const opts = await sel.locator('option').allInnerTexts()
        ok(opts.join('|') === 'Notes|Work vault' && await sel.inputValue() === notes, 'ticked: the vaults Obsidian knows here, the open one first and picked (one that isn\'t a folder left out)', opts)
        await sel.selectOption(work)
        ok(/Settings › Community plugins, find Bridge AI Sync and turn it on/.test(await p.innerText('.wiz-vault')), 'and where to turn on Bridge AI Sync in Obsidian, said there')
        ok(!(await sideways(p)), 'nothing wider than the screen')
        await shot(p, `${tag}new-obsidian`)
        await pastUse(p, 'meetings')
        await later(p)
        await p.waitForSelector('.wiz-agents li', { timeout: 15000 })
        await toTheEnd(p)
        ok(!!(await until(async () => (await k.api('/config')).setupDone, 15000)), 'setup done')
        const sync = (await k.api('/settings')).effective?.obsidianSync || {}
        const view = await k.api('/sync')
        ok(sync.on === true && sync.vault === work && view.on && view.vault === work && view.ready, 'Bridge AI Sync on, with the vault picked, and its key ready for the plugin', { sync, view: { on: view.on, vault: view.vault, ready: view.ready } })
        ok((await k.api('/config')).use === 'meetings' && (await k.api('/home')).layouts.computer.tiles.join() === 'needs,now,meetings', 'Meetings alone: Home is Needs You, Now and Meetings', (await k.api('/home')).layouts.computer)
        ok(errors.length === 0, 'Obsidian in setup: no page errors', errors)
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
        // (For agents alone: its Home has Start an Agent.)
        await later(p, 'agents')
        const card = p.locator('.wiz-agents li', { hasText: 'Claude Code' })
        ok(!!(await until(async () => /Installed\. Sign in once/.test(await card.innerText().catch(() => '')), 15000)), 'Claude Code here, signed out: setup says to sign in once', await card.innerText().catch(() => ''))
        await toTheEnd(p)
        const at = await until(async () => { const f = await front(p); return !(await p.$('.wiz')) && f.home && !f.new && f }, 10000)
        ok(!!at, 'an agent that was here already, and not signed in during setup: setup ends on Home', await front(p))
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
      await later(p)
      await p.waitForSelector('.wiz-agents li', { timeout: 15000 })
      const claude = p.locator('.wiz-agents li', { hasText: 'Claude Code' })
      const codex = p.locator('.wiz-agents li', { hasText: 'Codex' })
      const says = (card, re) => until(async () => { const x = await card.innerText(); return re.test(x) && x }, 20000)
      // Claude Code gives up waiting for the browser.
      // (Windows CI: a stand-in Claude Code that's Node, run by a .cmd, prints its last line but
      // PowerShell never runs the line after it, so a sign-in's end isn't seen there; the real one is
      // a program of its own. To check on a Windows computer by hand.)
      const WIN_END = 'on Windows CI, the stand-in (Node run by a .cmd) never hands PowerShell back, so its end is not seen; to check on a real Windows computer'
      let x
      if (IS_WIN) {
        fs.writeFileSync(path.join(k.home, 'claude-login.json'), '{}')
        await claude.locator('button', { hasText: 'Sign in' }).click()
        await says(claude, /Your browser opened to sign in/)
        for (const what of ['the sign-in ending without signing in says so, and why, with Try again', 'Try again starts it again, in place of the one that ended', 'a code that doesn\'t work: Claude Code\'s words for it, and Try again']) skip(what, WIN_END)
      } else {
        await claude.locator('button', { hasText: 'Sign in' }).click()
        x = await says(claude, /The sign-in ended before you signed in/)
        // (Not said: what the sign-in's terminal showed, and how the server read it.)
        const seen = async () => { const out = []; for (const t of await signInTabs(k)) { const pane = t.panes?.[0]?.paneId; if (!pane) continue; out.push({ read: await k.api(`/signins/${encodeURIComponent(pane)}`).catch((e) => e.message), screen: String((await k.api(`/agents/${encodeURIComponent(pane)}/screen?lines=200`).catch(() => ({})))?.ansi || '').replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '').split('\n').map((l) => l.replace(/\r/g, '').trimEnd()).filter(Boolean).slice(-30) }) } return out }
        if (!ok(/timed out waiting for the browser/.test(x || '') && await claude.locator('button', { hasText: 'Try again' }).count() === 1, 'the sign-in ending without signing in says so, and why, with Try again', x || (await claude.innerText()))) console.log('the sign-in tabs then:', JSON.stringify(await seen(), null, 1))
        await shot(p, `${tag}new-signin-ended`)
        fs.writeFileSync(path.join(k.home, 'claude-login.json'), '{}')
        await claude.locator('button', { hasText: 'Try again' }).click()
        ok(!!(await says(claude, /Your browser opened to sign in/)) && (await signInTabs(k)).length === 1, 'Try again starts it again, in place of the one that ended', (await signInTabs(k)).map((t) => t.label))
        // A code that doesn't work.
        await claude.locator('a', { hasText: 'Sign in with a code' }).click()
        await claude.locator('input[aria-label="Sign-in code"]').fill('not-a-code')
        await claude.locator('button', { hasText: /^Sign in$/ }).click()
        x = await says(claude, /The sign-in ended before you signed in/)
        if (!ok(/that code isn't valid/.test(x || '') && await claude.locator('button', { hasText: 'Try again' }).count() === 1, 'a code that doesn\'t work: Claude Code\'s words for it, and Try again', x || (await claude.innerText()))) console.log('the sign-in tabs then:', JSON.stringify(await seen(), null, 1))
      }
      // Its tab closed while it waits.
      if (!IS_WIN) {
        await claude.locator('button', { hasText: 'Try again' }).click()
        await says(claude, /Your browser opened to sign in/)
      }
      for (const t of await signInTabs(k)) await k.api(`/tabs/${t.tabId}/close`, {})
      x = await says(claude, /The sign-in was closed before you signed in/)
      ok(!!x && await claude.locator('button', { hasText: 'Try again' }).count() === 1, 'its tab closed before signing in: said so, with Try again', x || (await claude.innerText()))
      // Codex: the browser's way, or a one-time code instead. A computer with no screen (Linux with no
      // display, as on CI) has no browser to open: there it's the one-time code from the start
      // (server/accounts.js NO_BROWSER).
      await codex.locator('button', { hasText: 'Sign in' }).click()
      if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
        skip('Codex: its browser sign-in, and a way out when the browser can\'t come back to it', 'no screen here: Codex signs in with a one-time code from the start')
      } else {
        x = await says(codex, /Your browser opened to sign in with your ChatGPT account/)
        // (The stand-in opens the browser from a process of its own, which writes it down a moment later.)
        const toCodex = (u) => /auth\.openai\.com\/oauth\/authorize\?.*redirect_uri=http%3A%2F%2Flocalhost/.test(u)
        const opened = await until(() => openedBy(k).some(toCodex), 5000, 100)
        ok(!!x && /can't connect to localhost/.test(x) && !!opened, 'Codex: its browser sign-in, and a way out when the browser can\'t come back to it', { card: x || (await codex.innerText()), opened: openedBy(k) })
        await codex.locator('button', { hasText: 'Sign in with a code instead' }).click()
      }
      x = await says(codex, /ABCD-12345/)
      const where = await codex.locator('a', { hasText: 'Open the sign-in page' }).getAttribute('href').catch(() => null)
      const tabs = (await signInTabs(k)).filter((t) => /Codex/.test(t.label))
      ok(!!x && /enter this code there/.test(x) && where === 'https://auth.openai.com/codex/device' && tabs.length === 1, 'Sign in with a code instead: Codex\'s page and its one-time code, in place of the browser\'s sign-in', { x, where, tabs: tabs.map((t) => t.label) })
      await shot(p, `${tag}new-signin-codex-code`)
      fs.writeFileSync(path.join(k.home, 'codex-device-ok'), '')
      ok(!!(await says(codex, /Ready to work/)), 'signed in on that page: Codex is ready', await codex.innerText())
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

  // ---------- Onboarding's Permissions step, on a Mac's desktop app (stood in for) ----------
  // Optional, before the projects: the one Permissions panel, nothing asked by showing it, Skip as
  // good as Continue; a row's Allow asks (macOS's own question, stood in for) and it ticks by itself.
  // Without the desktop app (every run above) there's no such step.
  {
    const k = await startKit('new-install-perms', { config: { home: undefined }, env: { BRIDGE_NODE_DIST: `http://127.0.0.1:${nodeOrg.address().port}`, ...(IS_WIN ? { BRIDGE_PATH: '' } : {}) } })
    const LIST = { items: [{ pane: 'microphone', state: 'ask' }, { pane: 'screen', state: 'ask' }, { pane: 'calendars', state: 'ask' }] }
    const mac = async (c) => {
      await noServiceWorker(c)
      await c.route(/\/api\/fix(\/[\w-]+)?(\?.*)?$/, async (r) => {
        const sub = new URL(r.request().url()).pathname.replace(/^.*\/api\/fix/, '')
        const json = sub === '' ? { mac: true, win: false, app: { name: 'Bridge AI', bundle: '/Applications/Bridge AI.app', desktop: true }, canReset: false, restart: [], panes: {}, desktop: { version: '3.28.0', listening: true }, device: 'Studio' }
          : sub === '/list' ? LIST : sub === '/check' ? { state: 'ask' } : { ok: true }
        await r.fulfill({ json }).catch(() => {})
      })
      await c.addInitScript(() => {
        const st = { microphone: 'ask', screen: 'ask' }
        const P = window.__perm = { calls: [], st }
        window.bridgeApp = {
          platform: 'darwin', desktop: true, fixTile: async () => true, closeFixTile: async () => true,
          permission: { kinds: async () => ['microphone', 'screen'], status: async (x) => st[x], ask: async (x) => { P.calls.push(`ask:${x}`); if (x === 'microphone') st.microphone = 'ok'; return st[x] === 'ok' ? 'ok' : 'opened' }, open: async () => 'opened', reset: async () => null, canReset: async () => false },
        }
      })
    }
    const toPerms = async (p) => {
      await later(p)
      await p.waitForSelector('.wiz-agents li', { timeout: 15000 })
      await p.click('.wiz-foot button:has-text("Continue")')
      return p.locator('.wiz-perms').waitFor({ timeout: 10000 }).then(() => true, () => false)
    }
    const calls = (p) => p.evaluate(() => window.__perm.calls)
    const stepNames = (p) => p.$$eval('.wiz-steps li', (l) => l.map((x) => x.innerText.replace(/^\s*\d+\s*/, '').trim()))
    try {
      for (const mode of ['light', 'dark']) {
        const x = await page(b, k.url, { mode, before: mac })
        x.p.on('dialog', (d) => d.accept())
        const there = await toPerms(x.p)
        // (Its rows once the list and the app have both said what applies here.)
        const panes = await until(async () => { const l = await x.p.locator('.wiz-perms .perm-row').evaluateAll((r) => r.map((e) => e.dataset.pane)); return l.length === 3 && l }, 15000, 150) || []
        ok(there && (await stepNames(x.p)).join() === 'What for,Set up,Your AI,Permissions,Your projects', `${mode}: a Mac's desktop app: Permissions is a step of its own, before the projects`, await stepNames(x.p))
        ok(panes.join() === 'microphone,screen,calendars' && /Optional/.test(await x.p.innerText('.wiz-perms')) && !!(await until(() => x.p.evaluate(() => { const row = document.querySelector('.wiz-perms .perm-row[data-pane="screen"]'); return !document.querySelector('.wiz-perms .perm-screen-note') && !/Bridge AI Screen/.test(document.querySelector('.wiz-perms').innerText) && /^Other programs you run, including agents in Bridge AI, can use this too, as with Terminal\.$/.test(row?.querySelector('.perm-shared')?.innerText.trim() || '') && !document.querySelector('.wiz-perms .perm-row[data-pane="microphone"] .perm-shared') && !document.querySelector('.wiz-perms .perm-shared-i') }), 5000, 100)), `${mode}: every one Bridge AI can use here, said to be optional; Screen Recording is Bridge AI's, its row saying in one calm line that agents can use it too (never the mic's), and no helper named`, panes)
        ok((await calls(x.p)).length === 0, `${mode}: nothing asked by showing it`, await calls(x.p))
        await shot(x.p, `${tag}new-onboarding-permissions-${mode}`)
        if (mode === 'light') {
          // Skipped: on to the projects, nothing asked.
          await x.p.click('.wiz-foot button:has-text("Skip")')
          ok(!!(await until(async () => /Import your projects/.test(await x.p.innerText('.wiz-body').catch(() => '')), 8000, 100)) && (await calls(x.p)).length === 0, 'Skip: on to the projects, and nothing was asked', await calls(x.p))
        } else {
          // Used: the mic's Allow asks macOS (stood in for), and the row ticks by itself.
          await x.p.locator('.wiz-perms .perm-row[data-pane="microphone"] button', { hasText: 'Allow' }).click()
          ok(!!(await until(async () => (await x.p.locator('.wiz-perms .perm-row[data-pane="microphone"]').getAttribute('data-state')) === 'ok', 6000, 100)) && (await calls(x.p)).join() === 'ask:microphone', 'Allow on a row: macOS asked for that one only, and it ticks', await calls(x.p))
          ok(/1 of 3 on/.test(await x.p.innerText('.wiz-perms .sp-setup-count')), 'the count goes up', await x.p.innerText('.wiz-perms .sp-setup-count').catch(() => ''))
          await x.p.click('.wiz-foot button:has-text("Continue")')
          ok(!!(await until(async () => /Import your projects/.test(await x.p.innerText('.wiz-body').catch(() => '')), 8000, 100)), 'Continue: on to the projects')
        }
        ok(x.errors.length === 0, `${mode}: no page errors`, x.errors)
        await x.ctx.close()
      }
      // Without the desktop app: three steps, no Permissions.
      const y = await page(b, k.url, {})
      await y.p.waitForSelector('.wiz-steps li', { timeout: 15000 })
      ok((await stepNames(y.p)).join() === 'What for,Set up,Your AI,Your projects', 'in a browser: no Permissions step (nothing of macOS\'s to allow from there)', await stepNames(y.p))
      await y.ctx.close()
    } finally { k.stop() }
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
