// Failures in the field, by cause: what reaches people is words, never raw technical text, each
// failure is counted by a fixed cause from the public list, and Report this sends one with its log.
// - The words (shared/failures.js): every kind of raw text the app has met (an exception's own words,
//   a stack, Node's or Electron's version line, an HTTP status or body, an errno code, a failed fetch
//   in each browser's words, a provider's JSON, what curl or a process wrote) is said as what it means
//   and what to do, and nothing raw is left in what's said; words stay as they are.
// - The causes: every fail.<area>.<reason> the code names is on the public list, with words for the
//   admin view to show; one off the list counts as its area's other; the counters older versions
//   sent (fail.speech, fail.relay, fail.update) are still on it.
// - Every failed answer the server gives (server/failures.js plainAnswers): a raw one said in words,
//   its text in the log once; a 5xx in an area people stay or go by counted as that area's other,
//   with its cause in the answer. And the desktop app's failures before the server was up, counted
//   once as it starts.
// - Report this (server/crashes.js problemReport): exactly the fields the public list names, the
//   cause in words, the version, system and chip, and the log's last lines for it with the home
//   folder as ~ and nothing of the person's (folders, names, emails, keys, anything in quotes, a
//   file's name) left; shown before it goes, sent only on Send, and with usage stats off too.
// - In the app, Chromium and WebKit, a computer's width and a phone's: a failed request (a raw error
//   from an older server or a proxy, a page of HTML, no answer at all) shows words; Report this shows
//   the report, Cancel sends nothing, Send sends it to the crash server (stood in for).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { createRequire } from 'node:module'
import { ROOT, OUT, startKit, checks, until, browser, page, shot, freePort, noServiceWorker } from '../lib/harness.mjs'

const { ok, done } = checks('field-failures')
const LANE = process.env.BRIDGE_TEST_BROWSER || 'chromium'
// The server's modules loaded here keep their data in a folder of this test's own, never the real one
// (set before any of them is loaded: paths.js reads it once).
process.env.BRIDGE_HOME = path.join(OUT, `field-failures-unit-${LANE}`)
fs.rmSync(process.env.BRIDGE_HOME, { recursive: true, force: true })
fs.mkdirSync(path.join(process.env.BRIDGE_HOME, 'cache'), { recursive: true })
const { rawIn, plainError, isCause } = await import('../../shared/failures.js')
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared', 'telemetry-schema.json'), 'utf8'))
// Each part on its own: one that can't run says so, and the rest still do.
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const NAMES = new Set(Object.keys(SCHEMA.counters))
// Made up, and put together here so this file holds no home folder, address or key itself.
const HOME = ['', 'Users', 'priya'].join('/')
const email = ['priya.raman', 'acme-corp.com'].join('@')
const key = ['sk', 'ant', 'api03', 'Q'.repeat(40)].join('-')

// ---------- The words ----------
// Raw text as it reached people before (from bug reports, logs and the code), each with what it should be said as.
const RAW = [
  ['The speech engine stopped (1): Node.js v24.22.3', /^The speech engine stopped: Bridge AI hit a problem/],
  ['The speech engine couldn\'t start: TypeError: Cannot read properties of undefined (reading \'model\')', /^The speech engine couldn't start: /],
  ['HTTP 500', /had a problem/],
  ['HTTP 401', /sign-in or key/],
  ['HTTP 429', /usage limit/],
  ['Failed to fetch', /couldn't connect|isn't answering/],
  ['Load failed', /couldn't connect|isn't answering/],
  ['NetworkError when attempting to fetch resource.', /couldn't connect|isn't answering/],
  ['TypeError: fetch failed', /couldn't connect/i],
  ['The operation was aborted due to timeout', /took too long/],
  [`ENOENT: no such file or directory, open '${HOME}/Library/Caches/x/app-root.list'`, /isn't there/],
  [`Couldn't save the notes: EACCES: permission denied, open '${HOME}/Notes/plan.md'`, /^Couldn't save the notes: Bridge AI isn't allowed/],
  ['ENOSPC: no space left on device, write', /disk is full/],
  ['spawn claude ENOENT', /^Claude isn't installed here/],
  ['connect ECONNREFUSED 127.0.0.1:7420', /couldn't connect/i],
  ['getaddrinfo ENOTFOUND api.openai.com', /couldn't connect/i],
  ['{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}', /sign-in or key/],
  ['{"error":{"code":"rate_limit_exceeded","message":"Rate limit reached"}}', /usage limit/],
  ['<!DOCTYPE html><html><head><title>502 Bad Gateway</title></head><body>nginx</body></html>', /\w/],
  ['Unexpected token \'<\', "<!DOCTYPE "... is not valid JSON', /problem of its own/],
  [`Error: Cannot find module 'x'\n    at Module._resolveFilename (node:internal/modules/cjs/loader:1145:15)\n    at ${HOME}/app/server/a.js:10:5`, /problem of its own/],
  ['curl: (6) Could not resolve host: github.com', /couldn't connect/i],
  ['The remote server returned an error: (404) Not Found.', /isn't there any more/],
  ['LSOpenURLsWithRole() failed with error -10810', /problem of its own/],
  ['Command failed: /usr/bin/open -a Notes', /stopped unexpectedly/],
  ['whisper-server stopped: exit code 134', /stopped unexpectedly/],
  ['dyld[123]: Library not loaded: @rpath/libonnxruntime.1.17.1.dylib', /couldn't run on this computer/],
  ['Electron v39.2.1 crashed', /problem of its own/],
  ['socket hang up', /couldn't connect/],
  ['undefined', /problem of its own/],
  ['[object Object]', /problem of its own/],
]
for (const [raw, means] of RAW) {
  const said = plainError(raw)
  ok(!!rawIn(raw), `raw text is known as raw: ${raw.slice(0, 60)}`, rawIn(raw))
  ok(!rawIn(said) && said.trim().length > 10 && means.test(said), `said in words, nothing raw left: ${raw.slice(0, 60)}`, said)
}
ok(/^Bridge AI isn't answering on this computer\. /.test(plainError(new TypeError('Failed to fetch'), { where: 'server' })) && /^Your computer isn't answering\. /.test(plainError(new TypeError('Load failed'), { where: 'computer' })), 'a request that got no answer: Bridge AI on this computer isn\'t answering, or the computer a phone shows', [plainError('Failed to fetch', { where: 'server' }), plainError('Load failed', { where: 'computer' })])
ok(/^The microphone or camera isn't allowed\./.test(plainError(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }))) && /^No microphone or camera was found/.test(plainError(Object.assign(new Error('Requested device not found'), { name: 'NotFoundError' }))) && /in use by another app/.test(plainError(Object.assign(new Error('Could not start audio source'), { name: 'NotReadableError' }))), 'the browser\'s own words about the mic, by the error\'s name', plainError(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' })))
ok(/^Bridge AI had a problem doing that/.test(plainError('', { status: 502, where: 'server' })) && /^What it asked for isn't there any more/.test(plainError('', { status: 404, where: 'server' })), 'an answer with no words in it is said by its status, never as it', plainError('', { status: 502, where: 'server' }))
const WORDS = ['No speech detected', 'Recording too short', 'The speech engine took too long, so it was stopped', 'Not found', 'Parakeet\'s files are incomplete, so it can\'t run. Download it again to fix it (640 MB).', 'Can\'t reach nodejs.org. Check your internet connection and try again.', 'There\'s no room left on this computer\'s disk to record: 120 MB free. Make some room, then start again.', 'Returned 200 results', 'Update Bridge AI on Studio to rename it from here.']
ok(WORDS.every((w) => plainError(w) === w && !rawIn(w)), 'words stay as they are', WORDS.filter((w) => plainError(w) !== w))

// ---------- The causes ----------
await part('the causes', async () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : /\.(m?js|cjs|jsx)$/.test(e.name) ? [path.join(d, e.name)] : []))
  const named = new Set()
  for (const f of ['server', 'src', 'shared', 'desktop'].flatMap((d) => walk(path.join(ROOT, d)))) for (const m of fs.readFileSync(f, 'utf8').matchAll(/['`](fail\.[a-z][a-zA-Z]*\.[a-z][a-zA-Z]*)['`]/g)) named.add(m[1])
  const off = [...named].filter((n) => !NAMES.has(n))
  ok(named.size >= 50 && off.length === 0, 'every cause the code names is on the public list (shared/telemetry-schema.json)', { n: named.size, off })
  const causes = [...NAMES].filter((n) => /^fail\.[a-z]+\.[a-z]/i.test(n))
  ok(causes.every(isCause) && causes.every((n) => SCHEMA.counters[n].length > 20) && ['speech', 'meeting', 'agent', 'model', 'update', 'relay', 'computerUse', 'permission', 'start'].every((a) => NAMES.has(`fail.${a}.other`)), 'each cause is fail.<area>.<reason> with words for the admin view, and each area has its other', causes.filter((n) => !isCause(n)))
  ok(['fail.speech', 'fail.relay', 'fail.update', 'fail.tool'].every((n) => NAMES.has(n)) && /versions that didn't say why/.test(SCHEMA.counters['fail.speech']), 'the counters older versions sent are still on the list, said as theirs', SCHEMA.counters['fail.speech'])
  ok(['fail.speech.listGone', 'fail.speech.libMissing', 'fail.speech.modelDamaged', 'fail.speech.memory', 'fail.speech.other'].every((n) => NAMES.has(n)), 'speech to text\'s causes, as the engine tells them apart (server/stderr.js, asr.js)')
  const { stopped, causeOf } = await import('../../server/asr.js')
  const said = {
    'fail.speech.listGone': `node:internal/modules/esm/resolve\nError: ENOENT: no such file or directory, open '${HOME}/T/bridge-root-x/app-root.list'\nNode.js v24.22.3`,
    'fail.speech.libMissing': 'Error: dlopen(/x/sherpa-onnx.node, 1): Library not loaded: @rpath/libonnxruntime.1.17.1.dylib\nNode.js v24.22.3',
    'fail.speech.memory': 'libc++abi: terminating due to uncaught exception of type std::bad_alloc: std::bad_alloc',
    'fail.speech.engine': 'TypeError: Cannot read properties of undefined (reading \'x\')\n    at y (file:///a.js:1:2)\nNode.js v24.22.3',
  }
  for (const [cause, stderr] of Object.entries(said)) {
    const s = stopped(stderr, { code: 1, at: 'start' })
    ok(causeOf(s.kind) === cause && !rawIn(s.message), `the speech engine stopping: ${cause}, said in words`, { kind: s.kind, message: s.message })
  }
})

// ---------- Every failed answer, in words; failures counted and kept ----------
await part('every failed answer', async () => {
  const failures = await import('../../server/failures.js')
  const counts = await import('../../server/counts.js')
  ok(counts.causeOf('fail.speech.listGone') === 'fail.speech.listGone' && counts.causeOf('fail.speech.notAThing') === 'fail.speech.other' && counts.causeOf('fail.nowhere.x') === null && counts.causeOf('crashes.server') === null, 'a cause off the list counts as its area\'s other; anything else, nothing')
  const logged = []
  const log = console.log
  console.log = (...a) => { const l = a.join(' '); if (/^(Failed|Said in plain words) \(/.test(l)) logged.push(l); else log(...a) }
  try {
    const e = failures.fail(Object.assign(new Error('The speech engine couldn\'t start.'), { detail: `ENOENT: open '${os.homedir()}/x/app-root.list'` }), 'fail.speech.listGone')
    failures.fail(e, 'fail.speech.other')
    failures.failed('fail.speech.listGone', [new Error('The speech engine couldn\'t start.'), `ENOENT: open '${os.homedir()}/x/app-root.list'`])
    ok(e.failure === 'fail.speech.listGone' && logged.filter((l) => /^Failed \(fail\.speech\.listGone\)/.test(l)).length === 1, 'a failure is counted by its cause and written to the log once (the same again soon after: not again)', logged)
    ok(logged.some((l) => l.includes("open '~/x/app-root.list'")) && !logged.some((l) => l.includes(os.homedir())), 'with what was behind it, the home folder as ~', logged)
    const r = failures.recent('fail.speech.listGone')
    ok(r.length === 1 && r[0].times === 2 && r[0].lines[0] === 'The speech engine couldn\'t start.', 'kept for Report this, once, with how many times', r)
    ok(failures.tag(new Error('x'), 'fail.model.key').failure === 'fail.model.key' && failures.recent('fail.model.key').length === 0, 'a cause tagged where it\'s known is counted only where it\'s said to people')
    // The desktop app's failures before the server was up (desktop/crashes.js), counted once as it starts.
    const d = createRequire(import.meta.url)(path.join(ROOT, 'desktop', 'crashes.js'))
    ok(d.failed(process.env.BRIDGE_HOME, 'fail.start.port', 'The server didn\'t start on port 7420') && !d.failed(process.env.BRIDGE_HOME, 'fail.start.port', 'again') && !d.failed(process.env.BRIDGE_HOME, 'fail.speech.memory', 'not the app\'s'), 'the desktop app writes down what kept it from starting, once a run for each, and only start-up causes')
    const counted = await failures.fromDesktop()
    ok(counted.join() === 'fail.start.port' && !fs.existsSync(path.join(process.env.BRIDGE_HOME, 'cache', 'failures.json')) && failures.recent('fail.start.port')[0]?.lines[0] === 'The server didn\'t start on port 7420', 'the server counts them as it starts, keeps the line for Report this, and they\'re gone', counted)
  } finally { console.log = log }
  // plainAnswers on an app of its own: what each failed answer becomes.
  const express = (await import('express')).default
  const app = express()
  failures.plainAnswers(app, { areaOf: (p) => (p.startsWith('/api/voice') ? 'speech' : null) })
  app.get('/api/voice/raw', (req, res) => res.status(502).json({ error: 'The speech engine couldn\'t start: TypeError: x is not a function', code: 'engine' }))
  app.get('/api/voice/caused', (req, res) => res.status(502).json({ error: 'Groq turned the key down. Check it in Settings.', cause: 'fail.speech.serviceKey' }))
  app.get('/api/voice/asked', (req, res) => res.status(404).json({ error: 'No such dictation' }))
  app.get('/api/files/raw', (req, res) => res.status(500).json({ error: `EACCES: permission denied, open '${os.homedir()}/a.txt'` }))
  app.get('/api/files/fine', (req, res) => res.json({ ok: true, error: null }))
  const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)) })
  const at = (p) => fetch(`http://127.0.0.1:${srv.address().port}${p}`).then(async (r) => ({ status: r.status, body: await r.json() }))
  logged.length = 0
  console.log = (...a) => { const l = a.join(' '); if (/^(Failed|Said in plain words) \(/.test(l)) logged.push(l); else log(...a) }
  try {
    const a = await at('/api/voice/raw')
    ok(a.status === 502 && !rawIn(a.body.error) && /^The speech engine couldn't start: /.test(a.body.error) && a.body.code === 'engine' && a.body.cause === 'fail.speech.other', 'a raw failed answer: in words, its code kept, and in an area people stay or go by, its area\'s other as its cause', a.body)
    ok(logged.some((l) => /^Failed \(fail\.speech\.other\): GET \/api\/voice\/raw: .*TypeError: x is not a function/.test(l)), 'with what it said in the log', logged)
    const b = await at('/api/voice/caused')
    ok(b.body.cause === 'fail.speech.serviceKey' && b.body.error === 'Groq turned the key down. Check it in Settings.', 'one with a cause keeps it, and its words', b.body)
    const c = await at('/api/voice/asked')
    ok(c.status === 404 && c.body.error === 'No such dictation' && !c.body.cause, 'a request turned down (4xx) isn\'t a failure counted', c.body)
    const d1 = await at('/api/files/raw')
    await at('/api/files/raw')
    ok(!rawIn(d1.body.error) && !d1.body.cause && logged.filter((l) => /^Said in plain words \(GET \/api\/files\/raw\): EACCES: permission denied, open '~\/a\.txt'/.test(l)).length === 1, 'elsewhere: in words, its text in the log once, the home folder as ~', { body: d1.body, logged })
    ok((await at('/api/files/fine')).body.ok === true, 'an answer that worked is as it was')
  } finally { console.log = log; srv.close() }
})

// ---------- Report this: what's sent, built in one place ----------
await part('Report this', async () => {
  const { problemReport, redact } = await import('../../server/crashes.js')
  const app = '/Applications/Bridge AI.app/Contents/Resources/app-root'
  const names = [['Priya Raman', '<name>'], ['acme-billing', '<project>'], ['Priyas-MacBook-Pro', '<computer>']]
  const about = { version: '3.29.0', channel: 'stable', arch: 'arm64', install: 'desktop', system: 'macOS 26.2', chip: 'Apple M3' }
  const entries = [{ lines: [
    `The speech engine couldn't start: ENOENT: no such file or directory, open '${HOME}/Library/Caches/acme-billing/app-root.list'`,
    `  at load (${app}/server/lockdown.js:41:9)`,
    'Library not loaded: @rpath/libonnxruntime.1.17.1.dylib',
    `Priya Raman said "remind me to call the bank" while dictating into ${HOME}/Desktop/Q3 plan.docx (${email}, ${key})`,
    'Couldn\'t open budget-2027.xlsx on Priyas-MacBook-Pro at 10.0.4.12',
  ] }]
  const r = problemReport('fail.speech.listGone', { about, entries, scrubbing: { home: HOME, app, names } })
  ok(Object.keys(r).join() === 'schema,kind,cause,app,channel,tester,os,arch,install,title,details' && Object.keys(r).every((k) => SCHEMA.crashReports.report[k]), 'Report this sends exactly the fields the public list names', Object.keys(r))
  ok(r.kind === 'problem' && r.cause === 'fail.speech.listGone' && r.title === SCHEMA.counters['fail.speech.listGone'] && r.app === '3.29.0' && r.channel === 'stable' && r.tester === null && r.arch === 'arm64', 'the cause, in the list\'s words, the version and channel', r)
  const lines = r.details.split('\n')
  ok(lines[0] === 'Cause: fail.speech.listGone' && lines.includes('Bridge AI: 3.29.0 (desktop, Stable)') && lines.includes('System: macOS 26.2, Apple M3 (arm64)') && lines.includes('Last lines of the log for it:'), 'its details: the cause, the version, the system and chip, the log\'s last lines', lines)
  ok(lines.includes(`    at load (<app>/server/lockdown.js:41:9)`) && lines.includes('  Library not loaded: @rpath/libonnxruntime.1.17.1.dylib'), 'Bridge AI\'s own files stay, to say where it broke', lines)
  ok(![HOME, 'priya', 'Priya', 'acme-billing', 'Desktop/', 'plan.docx', 'budget-2027', 'remind me', 'bank', email, key, '10.0.4.12', 'Priyas-MacBook'].some((x) => r.details.toLowerCase().includes(x.toLowerCase())), 'nothing of the person\'s: no home folder or other folder, name, project, computer, email, key, address, what was said, or a file\'s name', r.details)
  ok(/<name> said "…" while dictating into ~\/<path>/.test(r.details) && /Couldn't open <file> on <computer> at <ip address>/.test(r.details), 'each said as what it was (<name>, "…", ~/<path>, <file>)', r.details)
  ok(redact('open \'<app>/server/x.js\' and "~/.bridge-ai/logs/server.log"') === 'open \'<app>/server/x.js\' and "~/.bridge-ai/logs/server.log"' && redact('it\'s Node.js v24.22.3 on api.anthropic.com') === 'it\'s Node.js v24.22.3 on api.anthropic.com', 'Bridge AI\'s own folders in quotes, its versions and a public service\'s name stay; an apostrophe isn\'t a quote')
  ok(problemReport('fail.speech.notAThing', { about, entries: [] }).cause === 'fail.speech.other' && /^Nothing in the log/m.test(problemReport('fail.meeting.save', { about }).details), 'a cause off the list goes as its area\'s other; with no log lines, it says so')
  let refused = null
  try { problemReport('rm -rf ~', { about }) } catch (e) { refused = e }
  ok(refused?.status === 400, 'anything that isn\'t a cause is refused')
})

// ---------- The server, and the app ----------
// New agent, with all its options (as agents-own-ui opens it).
async function openNew(p, phone) {
  if (phone) {
    await p.keyboard.press('Escape').catch(() => {})
    const agents = p.locator('.tabbar [role="tab"]', { has: p.locator('.tab-label', { hasText: /^Agents$/ }) })
    await agents.click(); await agents.click()
    await p.locator('.m-body button:visible', { hasText: 'New' }).first().click()
    await p.locator('.m-body button:visible, .m-body a:visible', { hasText: 'More options' }).first().click()
  } else {
    await p.keyboard.press('Escape')
    await p.keyboard.press('ControlOrMeta+k')
    await p.locator('.palette input').fill('New agent with all the options')
    await p.locator('.pal-item', { hasText: 'New agent with all the options' }).first().click()
  }
  await p.locator('.modal.new-agent').waitFor({ timeout: 8000 })
}
const got = []
const port = await freePort()
const crashServer = http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => { body += c })
  req.on('end', () => { got.push({ path: req.url, body }); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}') })
}).listen(port, '127.0.0.1')
const kits = []
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
try {
  // Usage stats off, and crash reports not sent by themselves: Report this is the person's click.
  // (With a stand-in Claude Code on its PATH from the start, so New agent can start one.)
  const claude = fs.readFileSync(path.join(ROOT, 'test', 'stand-ins', 'claude.cjs'), 'utf8')
  const kit = await startKit('field-failures', {
    config: { name: 'Priya Raman', counts: { share: false }, crashReports: { send: false } },
    env: ({ bin }) => {
      fs.writeFileSync(path.join(bin, 'claude.cjs'), claude)
      fs.writeFileSync(path.join(bin, 'claude.cmd'), `@"${process.execPath}" "${path.join(bin, 'claude.cjs')}" %*\r\n`)
      fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, 'claude.cjs')}" "$@"\n`, { mode: 0o755 })
      return { BRIDGE_CRASHES_URL: `http://127.0.0.1:${port}/v1/report` }
    },
  })
  kits.push(kit)
  await kit.api('/setup', { name: 'Priya Raman' })
  // A failure in a real route: an agent Bridge AI has no install for.
  const inst = await kit.api('/setup/install/not-an-agent', {}).then(() => null, (e) => e)
  const said = inst?.j || {}
  ok(inst && !rawIn(said.error) && said.cause === 'fail.agent.install', 'a failure in a real route: in words, with its cause', said)
  ok(await until(() => (kit.log().match(/Failed \(fail\.agent\.install\)/g) || []).length === 1, 5000), 'and in the server\'s log once', kit.log().slice(-600))
  const pv = await kit.api('/problems/preview', { cause: 'fail.agent.install' }).catch((e) => ({ error: e.message }))
  ok(pv.available && pv.to === `127.0.0.1:${port}` && pv.report?.kind === 'problem' && pv.report.cause === 'fail.agent.install' && /can't install/.test(pv.report?.details) && !pv.report?.details.includes(kit.home), 'its report, to show first: the cause and its log line, nothing of the home folder', pv)
  ok(got.length === 0, 'nothing has gone yet')
  ok(await kit.api('/problems/send', { id: 'not-one' }).then(() => false, (e) => e.status === 404), 'Send needs the report that was shown')

  // In the app: a failed request said in words, then Report this.
  const RAW_ANSWERS = [
    ['an older server\'s raw error', { status: 502, contentType: 'application/json', body: JSON.stringify({ error: `Couldn't start claude: posix_spawnp failed.\n    at Object.spawn (${HOME}/app/node_modules/node-pty/lib/unixTerminal.js:92:24)`, cause: 'fail.agent.start' }) }],
    ['a proxy\'s page of HTML', { status: 502, contentType: 'text/html', body: '<!DOCTYPE html><html><head><title>502 Bad Gateway</title></head><body><center>nginx</center></body></html>' }],
    ['no answer at all', null],
  ]
  for (const phone of [false, true]) {
    // (The app's service worker kept out: in WebKit, once it has the page, what it fetches isn't routed.)
    const { ctx, p, errors } = await page(b, kit.url, { phone, mode: phone ? 'dark' : 'light', before: noServiceWorker })
    await p.locator(phone ? '.tabbar' : '.topbar .search-btn').first().waitFor({ timeout: 15000 }).catch(() => {})
    for (const [what, answer] of RAW_ANSWERS) {
      // (Starting an agent, or a chat: either way, the answer stood in for.)
      await p.unroute(/\/api\/(agents\/launch|chats)$/).catch(() => {})
      await p.route(/\/api\/(agents\/launch|chats)$/, (r) => (r.request().method() !== 'POST' ? r.fallback() : answer ? r.fulfill(answer) : r.abort('connectionrefused')))
      if (!(await p.locator('.modal.new-agent').count())) await openNew(p, phone)
      const dlg = p.locator('.modal.new-agent')
      const start = dlg.locator('button[type="submit"]')
      // In a project folder, in the kit's home.
      await dlg.locator('.na-mode button', { hasText: 'In a project folder' }).click().catch(() => {})
      if (!(await until(() => start.isEnabled(), 3000))) await dlg.locator('.na-dir input').fill(kit.home).catch(() => {})
      await until(() => start.isEnabled(), 10000)
      await start.click()
      const line = dlg.locator('.error-text').first()
      const text = await until(async () => { const x = await line.innerText().catch(() => ''); return x.trim() && x }, 8000)
      ok(!!text && !rawIn(text) && !text.includes(HOME), `${phone ? 'phone' : 'computer'}: ${what} is said in words`, text)
      if (what === 'an older server\'s raw error') {
        const report = line.locator('.rt-open', { hasText: 'Report this' })
        const offered = await until(() => report.isVisible(), 5000)
        ok(offered, `${phone ? 'phone' : 'computer'}: beside it, Report this`, await line.innerText().catch(() => ''))
        if (offered) {
        await report.click()
        const box = line.locator('.rt')
        const shown = await until(async () => { const x = await box.locator('.rt-text').innerText().catch(() => ''); return /Cause: fail\.agent\.start/.test(x) && x }, 8000)
        const head = await box.locator('.rt-head').innerText().catch(() => '')
        ok(!!shown && /System: .+\(/.test(shown) && /Bridge AI: \S+ \(/.test(shown) && new RegExp(`Bold Bridge \\(127\\.0\\.0\\.1:${port}\\)`).test(head) && /only when you click Send/.test(head) && /everything that goes/.test(head), `${phone ? 'phone' : 'computer'}: it shows the whole report right there, where it goes, and that nothing goes before Send`, { head, shown })
        // (Brought into view as it opens, its Send and Cancel too, in a dialog that scrolls and above
        // its footer.)
        const fits = await until(() => p.evaluate(() => { const r = document.querySelector('.rt')?.getBoundingClientRect(); return !!r && r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight - 40 && document.documentElement.scrollWidth <= innerWidth }), 3000)
        ok(fits, `${phone ? 'phone' : 'computer'}: it fits, and it's in view`, await p.evaluate(() => JSON.stringify(document.querySelector('.rt')?.getBoundingClientRect())))
        await shot(p, `${tag}field-failures-report-${phone ? 'phone' : 'computer'}`)
        if (!phone) {
          await box.locator('button', { hasText: 'Cancel' }).click()
          ok(await until(async () => !(await box.count()) && got.length === 0, 3000), 'Cancel closes it, and nothing is sent')
          await report.click()
          await until(() => box.locator('.rt-send').isVisible(), 8000)
          const before = got.length
          await box.locator('.rt-send').click()
          ok(await until(async () => got.length === before + 1 && /Sent to Bold Bridge/.test(await box.innerText().catch(() => '')), 8000), 'Send sends it, once, and says so', got.length)
          const sent = JSON.parse(got.at(-1)?.body || '{}')
          ok(got.at(-1)?.path === '/v1/report' && sent.kind === 'problem' && sent.cause === 'fail.agent.start' && Object.keys(sent).join() === 'schema,kind,cause,app,channel,tester,os,arch,install,title,details' && sent.details === shown, 'as the report it showed, exactly, with the fields the public list names', sent)
          ok(!/Priya|acme|users\/priya/i.test(got.at(-1).body) && !got.at(-1).body.includes(kit.home), 'with nothing personal in it', got.at(-1).body)
          ok((await kit.api('/counts')).share === false, 'with usage stats off: it\'s the person\'s click')
        }
        }
      }
      await p.locator('.modal.new-agent button', { hasText: 'Cancel' }).first().click().catch(() => {})
    }
    ok(errors.filter((e) => !/due to access control checks|Failed to load resource|Load failed|Failed to fetch|NetworkError/.test(e)).length === 0, `${phone ? 'phone' : 'computer'}: no page errors`, errors)
    await ctx.close()
  }
  // With nowhere to send them (DO_NOT_TRACK), it isn't offered, and can't be sent.
  const dnt = await startKit('field-failures-dnt', { env: { BRIDGE_CRASHES_URL: `http://127.0.0.1:${port}/v1/report`, DO_NOT_TRACK: '1' } })
  kits.push(dnt)
  const d0 = await dnt.api('/problems/preview', { cause: 'fail.agent.start' }).catch((e) => ({ error: e.message }))
  ok(d0.available === false && d0.refused === 'DO_NOT_TRACK' && !d0.report, 'DO_NOT_TRACK: Report this isn\'t offered, and nothing is built to send', d0)
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  for (const k of kits) k.stop()
  crashServer.close()
  await b.close()
}

process.exit(done().fail ? 1 : 0)
