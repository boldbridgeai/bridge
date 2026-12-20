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
//   its codes in the log once; a 409 (not now) not a failure; a 5xx in an area people stay or go by counted as that area's other,
//   with its cause in the answer. And the desktop app's failures before the server was up, counted
//   once as it starts.
// - Report this (server/crashes.js problemReport): exactly the fields the public list names, the
//   cause in words, the version, system and chip, and for each time in the last ten minutes only its
//   codes (route, status, errno, exit code, the kind of failure in Bridge AI's own words, places in
//   Bridge AI's own code), none of its words; shown before it goes, sent only on Send, and with usage
//   stats off too. The server's log has those codes, never the words (a crash report sends its end).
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
  const LOGGED = /^(?:Failed \(|Said in plain words:)/
  console.log = (...a) => { const l = a.join(' '); if (LOGGED.test(l)) logged.push(l); else log(...a) }
  try {
    const e = failures.fail(Object.assign(new Error('The speech engine couldn\'t start.'), { detail: `ENOENT: open '${os.homedir()}/x/app-root.list'` }), 'fail.speech.listGone')
    failures.fail(e, 'fail.speech.other')
    failures.failed('fail.speech.listGone', [new Error('The speech engine couldn\'t start.'), `ENOENT: open '${os.homedir()}/x/app-root.list'`])
    ok(e.failure === 'fail.speech.listGone' && logged.filter((l) => /^Failed \(fail\.speech\.listGone\)/.test(l)).length === 1, 'a failure is counted by its cause and written to the log once (the same again soon after: not again)', logged)
    ok(logged.some((l) => /^Failed \(fail\.speech\.listGone\): ENOENT, errno: a file or folder it needs isn't there$/.test(l)) && !logged.some((l) => /app-root|couldn't start|~|open '/.test(l) || l.includes(os.homedir())), 'as its codes (ENOENT) and what kind of failure it was, in Bridge AI\'s own words: never what it said, or a path', logged)
    const r = failures.recent('fail.speech.listGone')
    ok(r.length === 1 && r[0].times === 2 && r[0].codes.codes.join() === 'ENOENT' && !('lines' in r[0]) && !JSON.stringify(r).includes('app-root'), 'kept for Report this, once, with how many times: its codes only', r)
    ok(failures.tag(new Error('x'), 'fail.model.key').failure === 'fail.model.key' && failures.recent('fail.model.key').length === 0, 'a cause tagged where it\'s known is counted only where it\'s said to people')
    ok(!failures.fail(Object.assign(new Error('"Weekly sync" is still recording. Stop it first.'), { status: 409 }), 'fail.meeting.other').failure && failures.recent('fail.meeting.other').length === 0, 'not now (409: a meeting still recording) is the person\'s own timing: not counted or kept')
    // The desktop app's failures before the server was up (desktop/crashes.js), counted once as it starts.
    const d = createRequire(import.meta.url)(path.join(ROOT, 'desktop', 'crashes.js'))
    ok(d.failed(process.env.BRIDGE_HOME, 'fail.start.port', 'The server didn\'t start on port 7420') && !d.failed(process.env.BRIDGE_HOME, 'fail.start.port', 'again') && !d.failed(process.env.BRIDGE_HOME, 'fail.speech.memory', 'not the app\'s'), 'the desktop app writes down what kept it from starting, once a run for each, and only start-up causes')
    const counted = await failures.fromDesktop()
    ok(counted.join() === 'fail.start.port' && !fs.existsSync(path.join(process.env.BRIDGE_HOME, 'cache', 'failures.json')) && failures.recent('fail.start.port').length === 1, 'the server counts them as it starts, keeps them for Report this, and they\'re gone', counted)
  } finally { console.log = log }
  // What a raw failure means, in Bridge AI's own fixed words: each one shared/failures.js can say is
  // one a report may carry (MEANINGS; the crash server keeps no other).
  const { MEANINGS } = await import('../../shared/failures.js')
  const fixed = [...fs.readFileSync(path.join(ROOT, 'shared', 'failures.js'), 'utf8').matchAll(/(?:return|\?|:) \['((?:[^'\\]|\\.)*)'/g)].map((m) => m[1].replace(/\\'/g, "'"))
  ok(fixed.length >= 25 && fixed.every((x) => MEANINGS.has(x)) && MEANINGS.size === new Set(fixed).size, 'every fixed meaning it says is on the list a report may carry, and nothing else is', fixed.filter((x) => !MEANINGS.has(x)))
  // What's a code: only what's known to say nothing of anyone.
  const x = failures.codes([Object.assign(new Error(`Couldn't open "Priya's notes": EPERM`), { status: 403, code: 'EPERM', signal: 'SIGKILL', name: 'Priya Error' }), 'exited with code 134; Node.js v24.22.3; OSStatus -10851; HTTP 502; EMILY ERR_FAMILY_LAWYER [ERR_PRIYA_RAMAN] TypeError [ERR_INVALID_ARG_TYPE]: x'])
  ok(x.status === 403 && x.codes.join() === 'EPERM,SIGKILL,ERR_INVALID_ARG_TYPE,OSStatus -10851' && x.exit === 134 && x.runtime === 'Node.js v24.22.3' && !!x.kind && !JSON.stringify(x).includes('Priya'), 'codes: its own status, errno and ERR_ codes (only those Node defines), a signal, OSStatus, an exit code, Node\'s version; no word that only looks like one', x)
  // plainAnswers on an app of its own: what each failed answer becomes.
  const express = (await import('express')).default
  const app = express()
  failures.plainAnswers(app, { areaOf: (p) => (p.startsWith('/api/voice') ? 'speech' : null) })
  app.get('/api/voice/raw', (req, res) => res.status(502).json({ error: 'The speech engine couldn\'t start: TypeError: x is not a function', code: 'engine' }))
  app.get('/api/voice/caused', (req, res) => res.status(502).json({ error: 'Groq turned the key down. Check it in Settings.', cause: 'fail.speech.serviceKey' }))
  app.get('/api/voice/asked', (req, res) => res.status(404).json({ error: 'No such dictation' }))
  app.get('/api/voice/:id/busy', (req, res) => res.status(409).json({ error: '"Priya\'s 1:1" is still recording. Stop it first.' }))
  app.get('/api/files/raw', (req, res) => res.status(500).json({ error: `EACCES: permission denied, open '${os.homedir()}/a.txt'` }))
  app.get('/api/files/fine', (req, res) => res.json({ ok: true, error: null }))
  const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)) })
  const at = (p) => fetch(`http://127.0.0.1:${srv.address().port}${p}`).then(async (r) => ({ status: r.status, body: await r.json() }))
  logged.length = 0
  console.log = (...a) => { const l = a.join(' '); if (LOGGED.test(l)) logged.push(l); else log(...a) }
  try {
    const a = await at('/api/voice/raw')
    ok(a.status === 502 && !rawIn(a.body.error) && /^The speech engine couldn't start: /.test(a.body.error) && a.body.code === 'engine' && a.body.cause === 'fail.speech.other', 'a raw failed answer: in words, its code kept, and in an area people stay or go by, its area\'s other as its cause', a.body)
    ok(logged.some((l) => /^Failed \(fail\.speech\.other\): GET \/api\/voice\/raw, status 502, TypeError, code: /.test(l)) && !logged.some((l) => /is not a function|couldn't start/.test(l)), 'with its codes in the log: where (the route), the status, the error\'s kind; not what it said', logged)
    const b = await at('/api/voice/caused')
    ok(b.body.cause === 'fail.speech.serviceKey' && b.body.error === 'Groq turned the key down. Check it in Settings.', 'one with a cause keeps it, and its words', b.body)
    const c = await at('/api/voice/asked')
    ok(c.status === 404 && c.body.error === 'No such dictation' && !c.body.cause, 'a request turned down (4xx) isn\'t a failure counted', c.body)
    const busy = await at('/api/voice/m-1/busy')
    ok(busy.status === 409 && !busy.body.cause && /is still recording/.test(busy.body.error) && !logged.some((l) => /busy|Priya/.test(l)), 'not now (409) isn\'t a failure: not counted, nothing in the log', { busy: busy.body, logged })
    const d1 = await at('/api/files/raw')
    await at('/api/files/raw')
    ok(!rawIn(d1.body.error) && !d1.body.cause && logged.filter((l) => /^Said in plain words: GET \/api\/files\/raw, status 500, EACCES, errno: /.test(l)).length === 1 && !logged.some((l) => /a\.txt|~/.test(l)), 'elsewhere: in words, its codes in the log once, never the file', { body: d1.body, logged })
    ok((await at('/api/files/fine')).body.ok === true, 'an answer that worked is as it was')
  } finally { console.log = log; srv.close() }
})

// ---------- Report this: what's sent, built in one place ----------
await part('Report this', async () => {
  const { problemReport } = await import('../../server/crashes.js')
  const failures = await import('../../server/failures.js')
  const about = { version: '3.29.0', channel: 'stable', arch: 'arm64', install: 'desktop', system: 'macOS 26.2', chip: 'Apple M3' }
  // A failure with everything an error can carry: its words (a name, what was said, a file, an email,
  // a key, an address), a code, a status, a stack in Bridge AI's code and in someone else's.
  const e = Object.assign(new Error(`The speech engine couldn't start: ENOENT: no such file or directory, open '${HOME}/Library/Caches/acme-billing/app-root.list'`), {
    code: 'ENOENT',
    detail: `Library not loaded: @rpath/libonnxruntime.1.17.1.dylib\nPriya Raman said "remind me to call the bank" while dictating into ${HOME}/Desktop/Q3 plan.docx (${email}, ${key})\nCouldn't open budget-2027.xlsx on Priyas-MacBook-Pro at 10.0.4.12`,
    stack: `Error: x\n    at load (${path.join(ROOT, 'server', 'lockdown.js')}:41:9)\n    at async start (file://${path.join(ROOT, 'server', 'asr.js').split(path.sep).map(encodeURIComponent).join('/')}:220:3)\n    at ${HOME}/code/acme-billing/index.js:3:1`,
  })
  const entries = [{ at: new Date().toISOString(), times: 2, codes: failures.codes(e, { where: 'POST /api/transcribe', status: 502 }) }]
  const r = problemReport('fail.speech.listGone', { about, entries })
  ok(Object.keys(r).join() === 'schema,kind,cause,app,channel,tester,os,arch,install,title,details' && Object.keys(r).every((k) => SCHEMA.crashReports.report[k]), 'Report this sends exactly the fields the public list names', Object.keys(r))
  ok(r.kind === 'problem' && r.cause === 'fail.speech.listGone' && r.title === SCHEMA.counters['fail.speech.listGone'] && r.app === '3.29.0' && r.channel === 'stable' && r.tester === null && r.arch === 'arm64', 'the cause, in the list\'s words, the version and channel', r)
  const lines = r.details.split('\n')
  ok(lines[0] === 'Cause: fail.speech.listGone' && lines.includes('Bridge AI: 3.29.0 (desktop, Stable)') && lines.includes('System: macOS 26.2, Apple M3 (arm64)') && lines.includes('Each time in the last ten minutes, as codes:'), 'its details: the cause, the version, the system and chip, and each time it happened', lines)
  ok(lines.includes('  POST /api/transcribe, status 502, ENOENT, errno: a file or folder it needs isn\'t there (2 times)') && lines.includes('    at <app>/server/lockdown.js:41:9') && lines.includes('    at <app>/server/asr.js:220:3'), 'its codes: where, the status, errno, the kind in Bridge AI\'s own words, how many times, and where in Bridge AI\'s own code (no function\'s name)', lines)
  ok(lines.length === 9 && ![HOME, 'priya', 'acme-billing', 'Desktop/', 'plan.docx', 'budget-2027', 'remind me', 'bank', email, key, '10.0.4.12', 'MacBook', 'libonnxruntime', 'Library not loaded', 'app-root.list', 'index.js'].some((x) => r.details.toLowerCase().includes(x.toLowerCase())), 'and nothing else: none of its words (no folder, name, project, computer, email, key, address, what was said, a file\'s name), no one else\'s code', r.details)
  // What a caller hands it is kept only as what it's known to be.
  const forged = problemReport('fail.speech.listGone', { about, entries: [
    { times: 1, codes: { where: 'GET /api/x "Priya"', status: 'Priya', codes: ['Priya Raman', 'ENOENT', 'EMILY'], exit: 'Priya', runtime: 'Priya v1', frames: [`${HOME}/x.js:1:1`, '<app>/server/x.js:1:2 (f)', '<app>/server/x.js:1:2', '<app>/../Priya.js:1:1'], kind: 'errno', said: 'Priya said "hi"' } },
    { lines: ['Priya Raman said hi'] },
  ] })
  ok(!/priya|EMILY/i.test(forged.details) && forged.details.includes('  ENOENT, errno') && forged.details.includes('    at <app>/server/x.js:1:2\n') && !forged.details.includes('(f)') && forged.details.includes('  no codes'), 'anything else handed to it is left out, whatever it is', forged.details)
  ok(problemReport('fail.speech.notAThing', { about, entries: [] }).cause === 'fail.speech.other' && /^Nothing else was kept for it/m.test(problemReport('fail.meeting.save', { about }).details), 'a cause off the list goes as its area\'s other; with nothing kept, it says so')
  let refused = null
  try { problemReport('rm -rf ~', { about }) } catch (err) { refused = err }
  ok(refused?.status === 400, 'anything that isn\'t a cause is refused')
})

// ---------- The security review's proofs (sec581), each a check ----------
// H1: what failures write to the server's log, and so what a crash report sent by itself carries.
// M1: what Report this sends, kept to an allow-list (codes, and frames in Bridge AI's own files).
// L3, L4: only this failure's lines, and a limit on reports waiting to be sent.
await part('the security review', async () => {
  const failures = await import('../../server/failures.js')
  const crashes = await import('../../server/crashes.js')
  const express = (await import('express')).default
  const HOME_ = os.homedir()
  const APP = ROOT
  const got = []
  const intake = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c }); req.on('end', () => { got.push(b); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}') }) })
  await new Promise((r) => intake.listen(0, '127.0.0.1', r))
  process.env.BRIDGE_CRASHES_URL = `http://127.0.0.1:${intake.address().port}/v1/report`
  crashes.configure({ crashReports: { send: true } }, { about: async () => ({ version: '3.29.0', channel: 'stable', settings: {}, names: [['Priya Raman', '<name>'], ['praman', '<user>']] }) })
  const DATA = process.env.BRIDGE_HOME
  fs.mkdirSync(path.join(DATA, 'logs'), { recursive: true })
  const LOG = path.join(DATA, 'logs', 'server.log')
  fs.writeFileSync(LOG, '')
  // Personal words that must never leave: names, a meeting's title, a file's name, what an agent said.
  const PERSONAL = /\b(?:Priya|praman|Dana|Marcus|Chen|Divorce|settlement|custody|Lisbon|layoffs?|Termination|Webb|AirPods|Raman|Whitfield|Chase|wire|spreadsheet|Acme|Q3|still recording)\b|hf_|0123456789abcdef|MTk4N|AAHdq|0f1e2d3c|raman-family|priya-mbp|anthropic\.com|2a02:8070|fe80::|hooks\.acme/i
  // (Keys, tokens and addresses put together here, so this file holds none itself.)
  const j = (...a) => a.join('')
  const log = console.log
  try {
    // H1 (autocrash-poc): two ordinary failures, the server's log as the desktop app keeps it.
    console.log = (...a) => fs.appendFileSync(LOG, `${a.join(' ')}\n`)
    const app = express()
    failures.plainAnswers(app, { areaOf: (p) => (/^\/api\/meetings\b/.test(p) ? 'meeting' : null) })
    app.get('/api/agents/p1/file', (req, res) => res.status(403).json({ error: `EACCES: permission denied, open '${HOME_}/Documents/Legal/Divorce - settlement offer v3.docx'` }))
    app.post('/api/meetings/:id/merge', (req, res) => res.status(502).json({ error: '"Priya\'s 1:1 with Dana about Marcus\'s exit package" is still recording. Stop it first.' }))
    const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)) })
    const base = `http://127.0.0.1:${srv.address().port}`
    await fetch(`${base}/api/agents/p1/file`).then((r) => r.json())
    const merged = await fetch(`${base}/api/meetings/m1/merge`, { method: 'POST' }).then((r) => r.json())
    srv.close()
    console.log = log
    const written = fs.readFileSync(LOG, 'utf8')
    ok(!PERSONAL.test(written) && /Failed \(fail\.meeting\.other\): POST \/api\/meetings\/:id\/merge, status 502/.test(written) && /Said in plain words: GET \/api\/agents\/p1\/file, status 403, EACCES/.test(written), 'sec581 H1: what a failure writes to the server\'s log is its codes and where (cause, route, status, errno), never its words: no title, name or file', written)
    fs.mkdirSync(path.join(DATA, 'cache'), { recursive: true })
    fs.writeFileSync(path.join(DATA, 'cache', 'crash.json'), JSON.stringify({ kind: 'server', at: new Date().toISOString(), version: '3.29.0', message: 'boom', stack: 'Error: boom\n    at x (file:///app/server/index.js:1:1)' }))
    await crashes.auto({ kind: 'last' })
    const auto = JSON.parse(got.at(-1) || '{}')
    ok(!!auto.details && !PERSONAL.test(auto.details), 'sec581 H1: and a crash report sent by itself, with the log\'s last lines, carries none of it', auto.details)
    fs.rmSync(path.join(DATA, 'cache', 'crash.json'), { force: true })

    // M1 (e2e-poc): Report this on that meeting's failure sends nothing of its words.
    console.log = () => {}
    const p = await crashes.previewProblem(merged.cause || 'fail.meeting.other')
    const before = got.length
    await crashes.sendProblem(p.id)
    console.log = log
    const sent = got[before] || ''
    ok(!!sent && !PERSONAL.test(sent) && /POST \/api\/meetings\/:id\/merge, status 502/.test(JSON.parse(sent).details), 'sec581 M1: Report this on a meeting\'s failure sends its codes, never the meeting\'s title', sent)

    // M1 (redact-poc): 26 lines that held something someone said, typed, opened or is called.
    const longQuote = 'Dana said we will cut forty people from the Lisbon office before the board call and nobody outside the leadership group can know until the twelfth of January when HR sends the letters, so keep it out of the shared notes and the Slack channel'
    const hostile = [
      `Couldn't summarise "Priya's call with Dr Chen about the divorce settlement": HTTP 500`,
      `The model's answer wasn't JSON: "I don't think we should tell Dana about the Lisbon layoffs yet"`,
      `Couldn't parse the model's answer: "${longQuote} and the rest of it"`,
      'Transcript part failed near "we agreed to fire\nMarcus on Friday before the audit"',
      'Couldn\'t write the notes for Q3 layoffs planning with Dana Whitfield: the service it asked had a problem',
      `${HOME_}/Desktop/Interview with Dr Chen about custody.m4a: Invalid data found when processing input`,
      'Couldn\'t read Termination letter Marcus Webb.markdown',
      'connect EHOSTUNREACH 2a02:8070:a1b2:c3d4:1c2b:3a4d:5e6f:7a8b port 11434',
      'listen EADDRNOTAVAIL fe80::1c2b:3a4d:5e6f:7a8b%en0',
      'Couldn\'t open the input device Priya’s AirPods Pro (OSStatus -10851)',
      j('Claude Code signed in as priya.raman', '@', 'anthropic.com, but its plan has run out'),
      j('Hugging Face turned the key down: hf', '_aBcDeFgHiJkLmNoPqRsTuVwXyZ01234567'),
      j('AssemblyAI (401): authorization ', '0123456789abcdef'.repeat(2), ' was not accepted'),
      j('Discord said 401 for MTk4NjIyNDgzNDcxOTI1MjQ4', '.Cl2FMQ.', 'ZnCjm1XVW7vRze4b7Cq4se7kKWs'),
      j('Telegram: 401 Unauthorized for 123456789:', 'AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw'),
      'Could not resolve host: nas.raman-family.home',
      'ssh: connect to host priya-mbp port 22: Connection refused',
      'The relay dropped on Wi-Fi Raman Family 5G; trying again',
      'GET https://hooks.acme-corp.com/notify?meeting=Q3%20layoffs&user=dana 502',
      j('EPERM: operation not permitted, open C:', '\\Users\\Priya Raman\\OneDrive - Acme Corp\\Board\\Layoffs plan final.docx'),
      'Couldn\'t transcribe “Dana’s 1:1 with Marcus about his performance plan”',
      `Couldn't parse the model's answer: "${longQuote}, and Marcus Webb is the first name on the list for the twelfth"`,
      j('Claude Code signed in as priya', '@', 'anthropic.com; its plan has run out'),
      j('POST /api/relay/deploy: A request to the Cloudflare API (/accounts/', '0f1e2d3c4b5a6978', '8796a5b4c3d2e1f0', '/workers/scripts/bridge-relay) failed. Authentication error [code: 10000]'),
      (() => { try { JSON.parse("I don't have enough of Dana's transcript to write notes") } catch (e) { return `The model's answer wasn't JSON: ${e.message}` } })(),
      'claude-sonnet-4-5 is at its usage limit: Usage limit for the Lisbon restructuring summary hit, retry after 5pm',
    ]
    const about = { version: '3.29.0', channel: 'stable', arch: 'arm64', install: 'desktop', system: 'macOS 26.2', chip: 'Apple M3' }
    console.log = () => {}
    const leaked = []
    const all = []
    for (const line of hostile) {
      const cause = 'fail.meeting.summary'
      const e = Object.assign(new Error(line), { stack: `Error: ${line}\n    at summarize (${path.join(APP, 'server', 'meetings.js')}:3547:12)\n    at ${HOME_}/code/acme-billing/x.js:1:1` })
      failures.failed(cause, e)
      const r = crashes.problemReport(cause, { about, entries: failures.recent(cause) })
      all.push(r.details)
      if (PERSONAL.test(r.details) || PERSONAL.test(r.title)) leaked.push(r.details.split('\n').slice(6).join(' | '))
    }
    console.log = log
    ok(hostile.length === 26 && !leaked.length, 'sec581 M1: none of 26 lines holding what someone said, typed, opened or is called goes in Report this (an allow-list: codes and Bridge AI\'s own frames only)', leaked)
    const sent26 = all.join('\n')
    ok(/at <app>\/server\/meetings\.js:3547:12$/m.test(sent26) && !/summarize/.test(sent26) && /\bEPERM\b/.test(sent26) && /\bEHOSTUNREACH\b/.test(sent26) && /status 401\b/.test(sent26) && !/acme-billing/.test(sent26), 'and what it keeps is what fixing it needs: errno codes, statuses, and where in Bridge AI\'s own code (no other code\'s place)', all.at(-1))

    // M1 (cu-poc): Computer Use's agent's last words never go.
    const { whyNot } = await import('../../server/cuagent.js')
    const words = 'I opened your Chase statement for November in Preview but could not find a wire to Dana Whitfield for the divorce settlement, so I stopped before editing the spreadsheet.'
    const w = whyNot('claude', words)
    console.log = () => {}
    const c = failures.failed(w.cause, String(w.message))
    console.log = log
    const cu = crashes.problemReport(c, { about, entries: failures.recent(c) })
    ok(c === 'fail.computerUse.agent' && !PERSONAL.test(cu.details), 'sec581 M1: an agent\'s last words in Computer Use (shown on this computer, as its reason) are never sent', cu.details)

    // L3: only lines from the last few minutes.
    const old = failures.recent('fail.meeting.summary', 3, Date.now() + 11 * 60e3)
    ok(old.length === 0 && failures.recent('fail.meeting.summary').length > 0, 'sec581 L3: Report this sends only lines from the last ten minutes, not an earlier failure\'s', old)

    // L4: reports waiting to be sent are kept to 20, the oldest let go.
    console.log = () => {}
    const ids = []
    for (let i = 0; i < 25; i++) ids.push((await crashes.previewProblem('fail.meeting.summary')).id)
    const oldest = await crashes.sendProblem(ids[0]).then(() => 'sent', (e) => e.status)
    const newest = await crashes.sendProblem(ids[24]).then(() => 'sent', (e) => e.status)
    console.log = log
    ok(oldest === 404 && newest === 'sent', 'sec581 L4: at most 20 reports wait to be sent; the oldest goes first', { oldest, newest })
  } finally { console.log = log; intake.close(); delete process.env.BRIDGE_CRASHES_URL }
})

// ---------- The second review's proofs (sec581b), each a check ----------
// LOW-1: text built to be slow costs nothing much. LOW-2: what a request starts keeps only its method
// and route, never the request (its headers and body). INFO-1: codes only from an error's own fields
// and the shapes Node and services write them in, places only from its own stack, no function's
// name. INFO-2: no route, no where (never the address asked). INFO-4: a raw part in quotes said whole.
await part('the second review', async () => {
  const failures = await import('../../server/failures.js')
  const { RAW, rawIn, plainError } = await import('../../shared/failures.js')
  const express = (await import('express')).default
  const log = console.log
  const logged = []
  const big = `${'a.'.repeat(80000)}!`
  const t0 = performance.now()
  rawIn(big); plainError(big); plainError(`Cloudflare said no: ${big}`); failures.codes(big); failures.codes(Object.assign(new Error(big), { stderr: big, detail: big }))
  const took = performance.now() - t0
  const slowest = RAW.map(([k, re]) => { const t = performance.now(); for (const x of ['a.', 'a_', '.so', 'at ', 'a_b ', 'x() ', ' ']) re.test(x.repeat(40000)); return [k, Math.round(performance.now() - t)] }).sort((a, b) => b[1] - a[1])[0]
  ok(took < 500 && slowest[1] < 300, 'sec581b LOW-1: 156 KB built to be slow (a.a.a…) is read in a moment, by the words and the codes alike, and by each pattern', { took: Math.round(took), slowest })
  ok(plainError('Unknown consultant "undefined". Try: claude, gpt') === 'Unknown consultant: Bridge AI hit a problem of its own. Try again. If it keeps happening, report it. Try: claude, gpt', 'sec581b INFO-4: a raw part in quotes is said whole, not spliced into the words around it', plainError('Unknown consultant "undefined". Try: claude, gpt'))
  // INFO-1: a calendar named like codes, in a helper's command line (an execFile error), is no code.
  const cal = failures.codes(Object.assign(new Error('Command failed: bridgecal events 2026-12-19 2026-12-20 full ERR_FAMILY_LAWYER SIGHUP Band (415) Room\n'), { code: 3, killed: false, signal: null }))
  ok(cal.exit === 3 && cal.status === null && !cal.codes.length && !JSON.stringify(cal).includes('LAWYER'), 'sec581b INFO-1: words shaped like codes (a calendar called ERR_FAMILY_LAWYER, SIGHUP Band, (415) Room) are no code; the exit code is', cal)
  const APP = ROOT
  const inMessage = failures.codes(Object.assign(new Error(`x\n    at Priya_Raman_divorce (${path.join(APP, 'server', 'meetings.js')}:10:5)`), { stack: `Error: x\n    at Priya_Raman_divorce (${path.join(APP, 'server', 'meetings.js')}:10:5)\n    at summarize (${path.join(APP, 'server', 'meetings.js')}:3547:12)` }))
  const inStderr = failures.codes(Object.assign(new Error('x'), { stack: 'Error: x', stderr: `    at y (${path.join(APP, 'server', 'meetings.js')}:20:1)` }))
  const named = failures.codes(Object.assign(new Error('x'), { stack: `Error: x\n    at y (${path.join(APP, 'server', 'Priya-Raman-divorce.js')}:1:1)` }))
  ok(inMessage.frames.join() === '<app>/server/meetings.js:3547:12' && !inStderr.frames.length && !named.frames.length, 'sec581b INFO-1: places only from an error\'s own stack after its message, of files Bridge AI has, with no function\'s name', { inMessage: inMessage.frames, inStderr: inStderr.frames, named: named.frames })
  console.log = (...a) => { const l = a.join(' '); if (/^(?:Failed \(|Said in plain words)/.test(l)) logged.push(l); else log(...a) }
  const app = express()
  failures.plainAnswers(app, { areaOf: () => null })
  // (A middleware that answers before any route, as some do: no route took it.)
  app.use((req, res, next) => (req.path.startsWith('/api/meetings-') ? res.status(500).json({ error: `EACCES: permission denied, open '${HOME}/x'` }) : next()))
  const refs = []
  const timers = []
  app.post('/api/meetings/:id/start', (req, res) => {
    refs.push(new WeakRef(req))
    timers.push(setInterval(() => {}, 1e6))
    setTimeout(() => failures.failed('fail.meeting.callAudio', new Error('later')), 20)
    res.json({ ok: true })
  })
  const srv = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)) })
  const base = `http://127.0.0.1:${srv.address().port}`
  try {
    await fetch(`${base}/api/meetings/m-priya-raman-divorce/start`, { method: 'POST', headers: { connection: 'close' } })
    await fetch(`${base}/api/meetings-Priya-Raman-divorce/x`, { headers: { connection: 'close' } })
    await new Promise((r) => setTimeout(r, 100))
    ok(logged.some((l) => l === 'Failed (fail.meeting.callAudio): POST /api/meetings/:id/start') && logged.some((l) => /^Said in plain words: status 500, EACCES/.test(l)) && !logged.some((l) => /priya/i.test(l)), 'sec581b INFO-2: where is the template of the route that took it (for what it started too); with none, none, never the address', logged)
    // (Collected twice over, as the second review did.)
    const v8 = await import('node:v8')
    const vm = await import('node:vm')
    v8.setFlagsFromString('--expose_gc')
    const gc = vm.runInNewContext('gc')
    for (let i = 0; i < 5; i++) { gc(); await new Promise((r) => setTimeout(r, 50)) }
    ok(refs.length === 1 && !refs[0].deref(), 'sec581b LOW-2: a timer a request started doesn\'t keep the request (its headers and body)', { kept: !!refs[0]?.deref() })
  } finally { console.log = log; timers.forEach(clearInterval); srv.close() }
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
  ok(pv.available && pv.to === `127.0.0.1:${port}` && pv.report?.kind === 'problem' && pv.report.cause === 'fail.agent.install' && /^  POST \/api\/setup\/install\/:kind\b/m.test(pv.report?.details) && !/can't install|not-an-agent/.test(pv.report?.details) && !pv.report?.details.includes(kit.home), 'its report, to show first: the cause and its codes (where it was asked: the route, not the address), none of its words', pv)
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
  // (sec581b LOW-1, on the real server) Cloudflare answering a relay deploy with 156 KB of text built
  // to be slow: the answer comes in a moment, and the server answers everything else meanwhile.
  {
    const cf = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ success: false, errors: [{ code: 9109, message: 'a.'.repeat(80000) }] })) }) })
    await new Promise((r) => cf.listen(0, '127.0.0.1', r))
    const slow = await startKit('field-failures-slow', { env: { BRIDGE_CLOUDFLARE_URL: `http://127.0.0.1:${cf.address().port}` } })
    kits.push(slow)
    try {
      let worst = 0
      let pinging = true
      const ping = (async () => { while (pinging) { const t = Date.now(); await fetch(`${slow.url}/api/config`, { headers: { authorization: `Bearer ${slow.key}` } }).catch(() => {}); worst = Math.max(worst, Date.now() - t); await new Promise((r) => setTimeout(r, 50)) } })()
      const t = Date.now()
      const r = await slow.api('/relay/deploy', { method: 'token', token: 'cf-test-token-0000000000000000' }).then(() => 'ok', (e) => e.status)
      const took = Date.now() - t
      await new Promise((r2) => setTimeout(r2, 200))
      pinging = false
      await ping
      ok(took < 2000 && worst < 1000, 'sec581b LOW-1, the real server: a 156 KB answer from Cloudflare built to be slow is said in a moment, and nothing else waits on it', { answered: r, took, worst })
    } finally { cf.close() }
  }

  // With nowhere to send them (DO_NOT_TRACK), it isn't offered, and can't be sent.
  const dnt = await startKit('field-failures-dnt', { env: { BRIDGE_CRASHES_URL: `http://127.0.0.1:${port}/v1/report`, DO_NOT_TRACK: '1' } })
  kits.push(dnt)
  const d0 = await dnt.api('/problems/preview', { cause: 'fail.agent.start' }).catch((e) => ({ error: e.message }))
  ok(d0.available === false && d0.refused === 'DO_NOT_TRACK' && !d0.report, 'DO_NOT_TRACK: Report this isn\'t offered, and nothing is built to send', d0)

  // A meeting's summary with no model on this computer at all (3.28.1: "Try again, or pick another
  // model above", with nothing to pick and nothing to try it with): what to set up, an agent first
  // for the plan you may already pay for, as New says, then write it from here. Counted as no model.
  await dnt.api('/setup', { name: 'Tester' })
  const M = await dnt.api('/meetings', { title: 'Quarterly plan', call: false })
  fs.appendFileSync(path.join(dnt.data, 'meetings', M.id, 'transcript.jsonl'), `${JSON.stringify({ src: 'you', t0: 1, t1: 4, text: 'Let us settle the launch date.', engine: 'test' })}\n`)
  await dnt.api(`/meetings/${M.id}/stop`, {})
  await until(async () => !(await dnt.api(`/meetings/${M.id}`)).summarizing, 15000)
  await dnt.api(`/meetings/${M.id}/summary`, {})
  const nm = await until(async () => { const x = await dnt.api(`/meetings/${M.id}`); return !x.summarizing && x.summaryError && x }, 15000)
  ok(nm?.summaryCode === 'no_model' && nm.summaryCause === 'fail.model.noModel', 'a summary with no model: kept as that, its cause no model (not the summary failing)', { code: nm?.summaryCode, cause: nm?.summaryCause, error: nm?.summaryError })
  {
    const { ctx, p, errors } = await page(b, dnt.url, { before: noServiceWorker })
    await p.locator('.topbar .search-btn').first().waitFor({ timeout: 15000 }).catch(() => {})
    await p.evaluate(() => { window.__opened = []; window.addEventListener('bridge-open-settings', (e) => window.__opened.push(e.detail?.section)) })
    const box = p.locator('.mt-nomodel')
    await until(async () => { if (!(await box.count())) await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id } })), M.id); return box.isVisible() }, 15000)
    const words = await box.innerText().catch(() => '')
    await shot(p, `${tag}field-failures-no-model`)
    ok(/^The summary wasn't written: there's no model on this computer to write it with yet\./.test(words) && /Install an agent to use the plan you already pay for \(Claude Code with Claude, Codex with ChatGPT\), or add an API key, then write it\./.test(words) && !/pick another model|Try again/.test(words) && !(await box.locator('.rt-open').count()), 'the page says there\'s no model here and what to set up (an agent first), not Try again or another model', words)
    // (Each clicked where it is: the first opens Settings over the page.)
    await box.locator('button', { hasText: 'Install an agent' }).click()
    await box.locator('button', { hasText: 'add an API key' }).evaluate((el) => el.click())
    ok((await p.evaluate(() => window.__opened)).join() === 'agents,providers', 'Install an agent opens Settings › Agents; add an API key, Model Providers', await p.evaluate(() => window.__opened))
    ok(errors.filter((e) => !/due to access control checks|Failed to load resource/.test(e)).length === 0, 'no model: no page errors', errors)
    await ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  for (const k of kits) k.stop()
  crashServer.close()
  await b.close()
}

process.exit(done().fail ? 1 : 0)
