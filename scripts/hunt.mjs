#!/usr/bin/env node
// The new-user hunt's setup (test/new-user-hunt.md): this checkout's Bridge AI, built, its server
// started as a new Mac's first open finds it, with an empty data folder and home, and the tests'
// stand-ins for everything outside it (test/lib/harness.mjs startKit), so nothing real is reached:
//   - Claude Code and Codex: not installed (--agents none, the default); setup's Install puts the
//     stand-ins in (stand-ins/claude.cjs, codex.cjs), signed out, as a new install is. Or there
//     already, signed in (--agents signed-in, Claude Code on Pro or Max) or signed out (signed-out:
//     what Bridge AI shows of it; the stand-in itself acts out a session either way).
//     A sign-in opens no real browser: the stand-in browser (stand-ins/open.cjs's log) comes back
//     to the agent signed in a few seconds later, as a person finishing it on claude.com would.
//   - speech: the stand-in engine (stand-ins/sherpa.cjs) and speech models served from here, so a
//     download takes about 20 seconds (--download-ms between its pieces) and "hears" what --says
//     gives; never the microphone (the page's is Chromium's stand-in or a tone, openAsNewUser);
//   - the calendar: a stand-in for Bridge AI's calendar helper, asking nothing until the app asks,
//     then a meeting 20 minutes from now and one tomorrow; a call's sound: the stand-in calltap;
//   - the screen: Computer Use's is the server's own picture and its keys go to a file; Screen
//     Recording and Accessibility start off (`node scripts/hunt.mjs allow screen|accessibility`
//     turns each on, as a person would in System Settings);
//   - updates: the stand-in feed, with this version the newest; no usage stats, crash reports,
//     relay, accounts, GitHub or model provider; no model on this computer (Ollama, LM Studio).
// It prints the address, a link that lets a browser in, and where the kit's folders are; the kit is
// also written to test/.out/hunt/kit.json, for a hunt's Playwright scripts (openAsNewUser, below).
// Ctrl-C stops it and everything it started.
//
//   node scripts/hunt.mjs [--agents none|signed-in|signed-out] [--says "words"] [--download-ms 1000] [--build]
//   node scripts/hunt.mjs allow screen|accessibility
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// (BRIDGE_HUNT_KIT: another place for it, so two can run at once: the hunt suite in each browser.)
const KIT_FILE = process.env.BRIDGE_HUNT_KIT || path.join(ROOT, 'test', '.out', 'hunt', 'kit.json')
const STAND_INS = path.join(ROOT, 'test', 'stand-ins')

// A program on the kit's PATH: a Node script, with a shell line beside it.
const program = (bin, name, source) => {
  fs.writeFileSync(path.join(bin, `${name}.cjs`), source)
  fs.writeFileSync(path.join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, `${name}.cjs`)}" "$@"\n`, { mode: 0o755 })
}

// Bridge AI's calendar helper (native/bridgecal.swift), stood in for: "unknown" until the app asks
// (no arguments), then granted, with what bridgecal.json lists; as the real one, events it may not
// read yet give the status word and exit 3.
const CALENDAR = `const fs = require('node:fs'), path = require('node:path')
const f = path.join(__dirname, 'bridgecal.json')
const c = JSON.parse(fs.readFileSync(f, 'utf8'))
const cmd = process.argv[2]
if (!cmd) { c.status = 'granted'; fs.writeFileSync(f, JSON.stringify(c)); process.stdout.write('granted\\n'); process.exit(0) }
if (cmd === 'events' && c.status === 'granted') { process.stdout.write(JSON.stringify(c.events)); process.exit(0) }
process.stdout.write(c.status + '\\n')
process.exit(cmd === 'events' ? 3 : 0)`
const meetings = () => {
  const at = (mins) => new Date(Math.ceil(Date.now() / 300000) * 300000 + mins * 60000).toISOString()
  return [
    { title: 'Design review', calendar: 'Work', start: at(20), end: at(50), allDay: false, canceled: false, uid: 'hunt-design', response: 'accepted', url: 'https://meet.google.com/abc-defg-hij', notes: 'Go through the new onboarding screens.', attendees: ['Priya Shah', 'Alex Kim'], emails: [] },
    { title: 'Weekly planning', calendar: 'Work', start: at(24 * 60), end: at(24 * 60 + 30), allDay: false, canceled: false, uid: 'hunt-weekly', response: 'accepted', url: '', notes: '', attendees: ['Priya Shah'], emails: [] },
  ]
}
// nodejs.org, stood in for: one long-term-support release for this computer, packed as nodejs.org
// packs it, whose node, npm and npx only say their versions (test/suites/new-install.mjs's). Its url.
async function nodeOrg() {
  const { execFileSync } = await import('node:child_process')
  const crypto = await import('node:crypto')
  const http = await import('node:http')
  const os = await import('node:os')
  const V = 'v22.99.0'
  const name = `node-${V}-${process.platform}-${process.arch}`
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-hunt-node-'))
  fs.mkdirSync(path.join(tmp, name, 'bin'), { recursive: true })
  for (const [n, say] of [['node', V], ['npx', '10.0.0']]) fs.writeFileSync(path.join(tmp, name, 'bin', n), `#!/bin/sh\necho ${say}\n`, { mode: 0o755 })
  fs.writeFileSync(path.join(tmp, name, 'bin', 'npm'), '#!/bin/sh\nif [ "$1" = prefix ]; then echo "$HOME/.npm-global"; else echo 10.0.0; fi\n', { mode: 0o755 })
  execFileSync('tar', ['-czf', path.join(tmp, `${name}.tar.gz`), '-C', tmp, name])
  const tarball = fs.readFileSync(path.join(tmp, `${name}.tar.gz`))
  fs.rmSync(tmp, { recursive: true, force: true })
  const server = http.createServer((req, res) => {
    const send = (type, body) => { res.writeHead(200, { 'content-type': type, 'content-length': Buffer.byteLength(body) }); res.end(body) }
    if (req.url === '/index.json') return send('application/json', JSON.stringify([{ version: V, lts: 'Hunt', files: ['osx-arm64-tar', 'osx-x64-tar', 'linux-x64', 'linux-arm64'] }]))
    if (req.url === `/${V}/SHASUMS256.txt`) return send('text/plain', `${crypto.createHash('sha256').update(tarball).digest('hex')}  ${name}.tar.gz\n`)
    if (req.url === `/${V}/${name}.tar.gz`) return send('application/octet-stream', tarball)
    res.writeHead(404).end()
  }).listen(0, '127.0.0.1')
  await new Promise((r) => server.once('listening', r))
  server.unref()
  return `http://127.0.0.1:${server.address().port}`
}
// macOS's answer for Screen Recording, stood in for (server/screenhelper.js asks callwatch).
const CALLWATCH = `const fs = require('node:fs'), path = require('node:path')
const read = () => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'callwatch.json'), 'utf8')) } catch { return {} } }
const say = (o) => { process.stdout.write(JSON.stringify(o) + '\\n'); process.exit(0) }
if (process.argv[2] === 'screen' || process.argv[2] === 'screen-ask') say({ allowed: !!read().screen })
setInterval(() => {}, 1000); process.stdout.write('{"input":[]}\\n')`

// A page of the app as a new person sees it: the tour not done, no look picked, a laptop's screen
// (1440×900) or a phone's (390×844), the microphone a stand-in (Chromium's own, or a tone in WebKit).
// desktop: the page is the desktop app's window, as far as Computer Use's setup asks of it (System
// Settings opened is noted in window.__asked). b: a Playwright browser. Its { ctx, p, errors }.
export async function openAsNewUser(b, kit = JSON.parse(fs.readFileSync(KIT_FILE, 'utf8')), { phone = false, dark = false, desktop = false } = {}) {
  const ctx = await b.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}), colorScheme: dark ? 'dark' : 'light', ...(b.browserType().name() === 'chromium' ? { permissions: ['microphone'] } : {}) })
  await ctx.addCookies(['127.0.0.1', 'localhost'].map((domain) => ({ ...kit.cookie, domain, path: '/', httpOnly: true, sameSite: 'Strict' })))
  if (desktop) await ctx.setExtraHTTPHeaders({ 'x-bridge-window': `test.${kit.windowSecret}` })
  if (b.browserType().name() === 'webkit') {
    await ctx.addInitScript(() => {
      if (window.PushManager) PushManager.prototype.getSubscription = async () => null
      const tone = async () => { const ac = new AudioContext(); const o = ac.createOscillator(); const dest = ac.createMediaStreamDestination(); o.connect(dest); o.start(); return dest.stream }
      if (window.MediaDevices) Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { value: tone, configurable: true, writable: true })
    })
  }
  if (desktop) {
    await ctx.addInitScript(() => {
      window.__asked = []
      window.bridgeApp = { desktop: true, platform: 'darwin', permission: { kinds: async () => ['screen', 'accessibility'], status: async () => 'ask', reset: async () => null, canReset: async () => false, ask: async (k) => { window.__asked.push(`ask:${k}`); return 'asked' }, open: async (k) => { window.__asked.push(`open:${k}`); return 'opened' } } }
    })
  }
  const p = await ctx.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(kit.url)
  return { ctx, p, errors }
}

async function start() {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback }
  const agents = arg('agents', 'none')
  if (!['none', 'signed-in', 'signed-out'].includes(agents)) { console.error('--agents is none, signed-in or signed-out'); process.exit(2) }
  const says = arg('says', 'Remind me to send Priya the onboarding notes on Friday.')
  // Built first when its source is newer than the build, as test/run.mjs does (or when asked: --build).
  const newest = (p) => { let t = 0; try { const st = fs.statSync(p); if (!st.isDirectory()) return st.mtimeMs; for (const f of fs.readdirSync(p)) t = Math.max(t, newest(path.join(p, f))) } catch { /* not there */ } return t }
  const built = newest(path.join(ROOT, 'dist', 'index.html'))
  if (process.argv.includes('--build') || ['src', 'public', 'shared', 'index.html', 'vite.config.js', 'package-lock.json'].some((d) => newest(path.join(ROOT, d)) > built)) {
    console.log('Building the app…')
    const r = spawnSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit' })
    if (r.status !== 0) process.exit(r.status || 1)
  }
  const { startKit, startSpeechModels } = await import(pathToFileURL(path.join(ROOT, 'test', 'lib', 'harness.mjs')).href)
  const served = await startSpeechModels('hunt')
  // A speech model's download takes about 20 seconds, so what shows while one comes is seen.
  served.slow = Number(arg('download-ms', 1000))
  const nodeDist = await nodeOrg()
  const kit = await startKit('hunt', {
    window: true,
    // As Bridge AI starts for everyone: Home on (a kit's tests start with it off).
    config: { home: undefined },
    env: (k) => {
      const { bin, data, home } = k
      program(bin, 'open', fs.readFileSync(path.join(STAND_INS, 'open.cjs'), 'utf8'))
      // What an agent's install puts in: the whole stand-in, not one that only says its version.
      for (const a of ['claude', 'codex']) fs.copyFileSync(path.join(STAND_INS, `${a}.cjs`), path.join(bin, `${a}.standin.cjs`))
      if (agents !== 'none') for (const a of ['claude', 'codex']) program(bin, a, fs.readFileSync(path.join(STAND_INS, `${a}.cjs`), 'utf8'))
      // Signed out until a sign-in (or --agents signed-in); a sign-in waits for its browser.
      fs.mkdirSync(path.join(home, '.claude'), { recursive: true })
      fs.mkdirSync(path.join(home, '.codex'), { recursive: true })
      if (agents === 'signed-in') {
        fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{"stand-in":true}')
        fs.writeFileSync(path.join(home, '.codex', 'auth.json'), JSON.stringify({ tokens: { id_token: 'stand-in' } }))
      } else fs.writeFileSync(path.join(home, '.claude', 'stand-in-signed-out'), '')
      fs.writeFileSync(path.join(home, 'claude-login.json'), '{}')
      program(bin, 'bridgecal', CALENDAR)
      fs.writeFileSync(path.join(bin, 'bridgecal.json'), JSON.stringify({ status: 'unknown', events: meetings() }))
      program(bin, 'callwatch', CALLWATCH)
      fs.writeFileSync(path.join(bin, 'callwatch.json'), JSON.stringify({ screen: false }))
      fs.writeFileSync(path.join(data, 'input.jsonl.noax'), '')
      return {
        ...served.env({ BRIDGE_SHERPA_SAYS: says })(k),
        BRIDGE_NODE_DIST: nodeDist,
        BRIDGE_CALASK: path.join(bin, 'bridgecal'),
        BRIDGE_TEST_SCREEN: 'fake', BRIDGE_TEST_INPUT: path.join(data, 'input.jsonl'), BRIDGE_CALLWATCH: path.join(bin, 'callwatch'),
        BRIDGE_COMPUTER_NAME: 'MacBook Air',
        OLLAMA_HOST: 'http://127.0.0.1:9', LM_STUDIO_BASE_URL: 'http://127.0.0.1:9/v1',
      }
    },
  })
  // The stand-in browser: an agent's sign-in it's asked to open comes back to that agent, signed in,
  // a few seconds later (Claude Code's and Codex's go back to localhost; Codex's one-time code is
  // taken as entered).
  const opened = path.join(kit.bin, 'opened.log')
  let seen = 0
  const browserTick = setInterval(() => {
    let lines = []
    try { lines = fs.readFileSync(opened, 'utf8').split('\n').filter(Boolean) } catch { return }
    for (const line of lines.slice(seen)) {
      try {
        const u = new URL(line.trim())
        const back = u.searchParams.get('redirect_uri')
        if (back && /^http:\/\/localhost:\d+\//.test(back)) setTimeout(() => fetch(`${back.replace('localhost', '127.0.0.1')}?code=stand-in&state=${u.searchParams.get('state') || ''}`).catch(() => {}), 4000)
        if (/auth\.openai\.com\/codex\/device/.test(line)) setTimeout(() => fs.writeFileSync(path.join(kit.home, 'codex-device-ok'), ''), 4000)
      } catch { /* not a link */ }
    }
    seen = lines.length
  }, 500)
  const link = await kit.api('/browser-link', {}).catch(() => null)
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version
  fs.mkdirSync(path.dirname(KIT_FILE), { recursive: true })
  fs.writeFileSync(KIT_FILE, JSON.stringify({ version, url: kit.url, port: kit.port, dir: kit.dir, data: kit.data, home: kit.home, bin: kit.bin, cookie: kit.cookie, windowSecret: kit.windowSecret, agents, says }, null, 2))
  console.log(`
Bridge AI ${version}, as a new Mac's first open (agents: ${agents})
  Address:           ${kit.url}
  Let a browser in:  ${link?.url ? (link.url.startsWith('http') ? link.url : `${kit.url}${link.url}`) : `(no link: ${link === null ? 'the server refused' : 'none'})`}  (once, within two minutes)
  Its folders:       ${kit.dir}  (data .bridge-ai, home, bin; server.log)
  For Playwright:    ${path.relative(ROOT, KIT_FILE)}, with openAsNewUser() from scripts/hunt.mjs
  Speech "hears":    ${says}
Ctrl-C stops it.`)
  const stop = () => { clearInterval(browserTick); kit.stop(); served.stop(); fs.rmSync(KIT_FILE, { force: true }); process.exit(0) }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}

// What a person turns on in System Settings, for the running hunt's server.
function allow(what) {
  const kit = JSON.parse(fs.readFileSync(KIT_FILE, 'utf8'))
  if (what === 'screen') fs.writeFileSync(path.join(kit.bin, 'callwatch.json'), JSON.stringify({ screen: true }))
  else if (what === 'accessibility') fs.rmSync(path.join(kit.data, 'input.jsonl.noax'), { force: true })
  else { console.error('allow screen or allow accessibility'); process.exit(2) }
  console.log(`${what === 'screen' ? 'Screen Recording' : 'Accessibility'} is on for the hunt's Bridge AI.`)
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv[2] === 'allow') allow(process.argv[3])
  else await start()
}
