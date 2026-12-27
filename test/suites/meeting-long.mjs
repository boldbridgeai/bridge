// A long meeting stays light: what Bridge AI does each minute of a recording costs the same at the
// 90th minute as at the first. Alone, as perf, so what it measures is its own.
// - The server, fast-forwarded through a 90-minute call (BRIDGE_LONG_MINUTES): each minute of sound
//   from your mic and the call (a tone where someone talks, about twelve lines a minute) sent as the
//   page sends it, heard by a stand-in speech service (a sentence of twenty-odd words a line), a
//   picture of a watched screen every other minute with its words read (a stand-in for
//   native/bridgeocr; not on Windows), and the requests a real minute brings from the meeting's
//   page, the floating card, the desktop app and the sidebar. Its CPU each minute, early and late,
//   and what it holds in memory; the meeting's page asked for at each checkpoint (how long, how
//   big); and the call's sound in the pieces a Mac's tap gives (a hundred a second), timed at each
//   checkpoint.
//   150 meetings from before are in its folder, as on a computer that has recorded for a while.
// - Who spoke, while it records: grouping 2,000 lines by voice takes about ten times what 200 take,
//   not a hundred (server/voices.js group, as it runs after each line).
// - The page (Chromium's own measures; WebKit checks the same page works): a meeting recording in
//   the window (Chromium's fake mic, WebKit's a tone), its transcript grown to 90 minutes, and the
//   floating card's page beside it; each one's main thread at each checkpoint, while the meter moves
//   and the clock ticks, and what each is sent.
// - A hot computer: the desktop app (desktop/strain.js, Electron's powerMonitor stood in for) tells
//   the server what macOS says, and the recording bar and the floating card say what it changes.
// The budgets are generous, for a slow CI computer; one blown is growth to look at, not a flake.
// The numbers go in test/.out/meeting-long.json and the log. BRIDGE_LONG_PART=page: the page's part
// alone; BRIDGE_LONG_TRACE=1: a Chromium trace of the page at each checkpoint, beside them.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import http from 'node:http'
import { startKit, checks, until, sleep, browser, page, OUT, ROOT, IS_WIN, listening } from '../lib/harness.mjs'

const { ok, skip, done } = checks('meeting-long')
const WEBKIT = process.env.BRIDGE_TEST_BROWSER === 'webkit'
const MINUTES = Math.max(10, Number(process.env.BRIDGE_LONG_MINUTES) || 90)
const MARKS = [...new Set([1, 15, 30, 45, 60, 75, 90].filter((m) => m <= MINUTES).concat(MINUTES))]
const RATE = 16000
const report = { minutes: MINUTES, server: { perMinute: [], marks: {}, held: {} }, page: {} }
const say = (...a) => console.log(...a)

// The text on a picture: ocr.txt beside it.
const ocr = (bin) => {
  fs.writeFileSync(path.join(bin, 'ocr.cjs'), `const fs = require('node:fs'), path = require('node:path')
try { process.stdout.write(fs.readFileSync(path.join(__dirname, 'ocr.txt'), 'utf8')) } catch { /* nothing on it */ }`)
  fs.writeFileSync(path.join(bin, 'bridgeocr'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, 'ocr.cjs')}" "$@"\n`, { mode: 0o755 })
  return path.join(bin, 'bridgeocr')
}
// A speech service standing in, as stand-ins/model.mjs does for other tests: each piece of sound a
// sentence of twenty-odd words as people say them (a different one each time, some of them
// questions), in 10 ms, so an hour's call is heard in a moment.
const TALK = {
  open: ['So', 'Okay, so', 'Right,', 'I think', 'Honestly,', 'From our side,', 'Just to check,', 'Yeah, and'],
  who: ['the Northwind team', 'Priya', 'Dan', 'we', 'the vendor', 'finance', 'the pilot customers', 'legal'],
  verb: ['moved', 'still need to sign off on', 'are worried about', 'want to revisit', 'agreed to cut', 'pushed back on', 'can take on', 'already shipped'],
  what: ['the pricing tiers for the enterprise plan', 'the migration of the billing export', 'the onboarding emails', 'the fleet dashboard', 'the security review of the sign-in flow', 'the March launch date', 'the data retention policy', 'the API rate limits'],
  tail: ['before the end of the quarter', 'once the numbers from last week are in', 'if the budget holds', 'so we should plan for that now', 'and nobody owns it yet', 'which is why the timeline slipped a little', 'but only for the pilot', 'by Friday at the latest'],
}
const heardLine = (n) => {
  const at = (k, i) => TALK[k][(n * (i + 3) + Math.floor(n / 7)) % TALK[k].length]
  const said = `${at('who', 1)} ${at('verb', 2)} ${at('what', 3)} ${at('tail', 4)}`
  return n % 5 === 0 ? `Do you know if ${said}?` : `${at('open', 0)} ${said}.`
}
let pieces = 0
const service = http.createServer((req, res) => {
  req.resume()
  req.on('end', () => {
    const j = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) }
    if (req.method === 'GET' && req.url === '/v1/models') return j({ data: [{ id: 'gpt-5', object: 'model' }] })
    if (req.method === 'POST' && req.url === '/v1/audio/transcriptions') return setTimeout(() => j({ text: heardLine(++pieces) }), 10)
    res.writeHead(404); res.end()
  })
})
await new Promise((r) => service.listen(0, '127.0.0.1', r))
const model = { url: `http://127.0.0.1:${service.address().port}`, stop: () => service.close() }
// (BRIDGE_STRAIN_LINGER_MS: how long the computer counts as strained after it eases, a minute in
// the app, a second and a half here. --expose-gc: so /api/perf?gc=1 can say what the server holds.)
const kit = await startKit('meeting-long', { env: ({ bin }) => ({ BRIDGE_STRAIN_LINGER_MS: '1500', NODE_OPTIONS: '--expose-gc', ...(IS_WIN ? {} : { BRIDGE_OCR: ocr(bin) }) }) })
const dirOf = (id) => path.join(kit.data, 'meetings', id)
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(2000, 7)])

// A minute of a call: who talks when (seconds into the minute, and for how long). Twelve stretches,
// each followed by enough quiet to end it; yours near theirs, as on a call with speakers.
const TALKS = { you: [[0.5, 4], [10, 3.5], [20, 5], [31, 4], [41, 3], [50, 5]], them: [[5, 4], [14.5, 5], [26, 4.5], [36, 4.5], [44.5, 5], [55.5, 4]] }
const PER_MINUTE = TALKS.you.length + TALKS.them.length
const minuteOf = (src) => {
  const b = Buffer.alloc(60 * RATE * 2)
  for (const [at, len] of TALKS[src]) for (let i = Math.round(at * RATE); i < Math.round((at + len) * RATE); i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * (src === 'you' ? 220 : 330) * i) / RATE) * 8000), i * 2)
  return b
}
const SOUND = { you: minuteOf('you'), them: minuteOf('them') }
// Words as people say them, for lines put straight in a transcript (the page's part).
const WORDS = 'so we moved the pricing tiers for the enterprise plan before the end of the quarter and finance still need to sign off on the migration of the billing export once the numbers from last week are in which is why the timeline slipped a little but only for the pilot customers'.split(' ')
const sentence = (n) => Array.from({ length: 18 + (n % 9) }, (_, i) => WORDS[(n * 7 + i * 3) % WORDS.length]).join(' ') + (n % 5 ? '.' : '?')
const linesFor = (from, to) => {
  const out = []
  for (let m = from; m < to; m++) for (const src of ['you', 'them']) for (const [at, len] of TALKS[src]) out.push({ src, t0: m * 60 + at, t1: m * 60 + at + len, text: `${sentence(out.length + m * PER_MINUTE)}`, engine: 'test' })
  return out.sort((a, b) => a.t0 - b.t0)
}

let seq = { you: 0, them: 0 }
const post = (id, src, body) => fetch(`${kit.url}/api/meetings/${id}/audio?src=${src}&seq=${seq[src]++}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body })
const perf = (reset) => kit.api(`/perf${reset ? '?reset=1' : ''}`)
const fileLines = (id) => { try { return fs.readFileSync(path.join(dirOf(id), 'transcript.jsonl'), 'utf8').split('\n').filter(Boolean).length } catch { return 0 } }
const avg = (xs) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null)
const round = (x, k = 10) => Math.round(x * k) / k

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await kit.api('/settings', { meetings: { engine: 'openai', model: 'openai:gpt-5', autoSummary: false, cleanup: false, folder: path.join(kit.home, 'Meeting notes') } }, 'PATCH')

  // 150 meetings from before: a third of them with a watched screen's pictures and their words.
  for (let i = 0; i < 150; i++) {
    const id = `2026-0${1 + (i % 9)}-${String(10 + (i % 18)).padStart(2, '0')}-old${String(i).padStart(3, '0')}`
    const at = new Date(Date.UTC(2026, i % 9, 10 + (i % 18), 9 + (i % 8))).toISOString()
    const captures = i % 3 ? [] : Array.from({ length: 15 }, (_, k) => ({ id: `c${i}x${k}`, file: `captures/c${i}x${k}.png`, t: k * 120, at, kind: 'auto', note: '', source: 'Zoom', text: sentence(i * 31 + k).repeat(12).slice(0, 1500), read: 'done' }))
    fs.mkdirSync(dirOf(id), { recursive: true })
    fs.writeFileSync(path.join(dirOf(id), 'meeting.json'), JSON.stringify({ id, title: `Weekly sync ${i}`, event: null, links: [], startedAt: at, endedAt: at, status: 'done', language: null, kind: 'general', seconds: 1800, call: 'on', callApps: ['zoom.us'], assist: false, board: false, captures }, null, 2))
  }

  // ---------- The server, through a long call ----------
  // (Once, in Chromium's run: the server is the same whichever browser looks at it.)
  if (WEBKIT) skip("the server's part and Who spoke's", "once, in Chromium's run")
  else if (process.env.BRIDGE_LONG_PART !== 'page') {
  const A = await kit.api('/meetings', { title: 'Long meeting with Northwind', call: false })
  ok(A.status === 'recording', 'a meeting records', A)
  const id = A.id
  // A minute as the server has it: the sound, its lines heard, and a real minute's requests.
  const polls = [[`/meetings/${id}`, 40 + 15], ['/calls', 24 + 30 + 30], ['/meetings', 8]]
  const tap = async () => { const t0 = performance.now(); for (let i = 0; i < 100; i++) await post(id, 'them', Buffer.alloc(320)); return (performance.now() - t0) / 100 }
  // What the server holds, after a full collection: as the meeting starts and as it ends. (Only
  // then: one forced while it records leaves V8's heap smaller for the rest of it, so V8 collects
  // more often and the CPU measured each minute goes up by a third or more. The one at the start
  // sizes V8's heap as it settles anyway: the first minutes cost what later ones do, about 190 ms
  // each on a Mac, rather than the 100 or so of a heap fresh from the server's start.)
  const holds = async (m) => { const h = await kit.api('/perf?gc=1'); report.server.held[m] = { heapMB: h.heapMB, externalMB: h.externalMB, MB: round(h.heapMB + h.externalMB), memMB: h.memMB, collected: h.collected } }
  await holds(0)
  const t00 = Date.now()
  for (let m = 1; m <= MINUTES; m++) {
    const mark = MARKS.includes(m)
    await perf(true)
    // At a checkpoint, the call's first second (quiet) comes as a Mac's tap gives it, timed.
    let tapMs = null
    for (let s = 0; s < 60; s++) {
      await post(id, 'you', SOUND.you.subarray(s * RATE * 2, (s + 1) * RATE * 2))
      if (s === 0 && mark) tapMs = await tap()
      else await post(id, 'them', SOUND.them.subarray(s * RATE * 2, (s + 1) * RATE * 2))
    }
    // (The minute's last stretch ends in the next one's first second.)
    const want = m * PER_MINUTE - 1
    const heard = await until(() => fileLines(id) >= want, 30000, 50)
    if (!heard && m === 1) ok(false, 'each stretch said is a line of the transcript', { lines: fileLines(id), want })
    if (m % 2 === 0 && !IS_WIN) {
      fs.writeFileSync(path.join(kit.bin, 'ocr.txt'), `Slide ${m}: ${sentence(m * 13)} ${sentence(m * 17)} `.repeat(6).slice(0, 1500))
      await fetch(`${kit.url}/api/meetings/${id}/captures?kind=auto`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: PNG })
    }
    for (const [p, n] of polls) for (let i = 0; i < n; i++) await kit.api(p)
    const pf = await perf(false)
    const cpuMs = Math.round(pf.cpu * pf.seconds * 10)
    report.server.perMinute.push({ m, cpuMs, memMB: pf.memMB, heapMB: pf.heapMB, externalMB: pf.externalMB, lines: fileLines(id) })
    if (mark) {
      const t0 = performance.now()
      const r = await fetch(`${kit.url}/api/meetings/${id}`)
      const body = await r.text()
      const getMs = performance.now() - t0
      const meetingRoute = pf.requests.find((x) => x.route === 'GET /api/meetings/:id')
      report.server.marks[m] = { cpuMs, memMB: pf.memMB, tapMs: round(tapMs, 100), getMs: round(getMs), getAvgMs: meetingRoute?.avg ?? null, getKB: Math.round(body.length / 1024), lines: JSON.parse(body).transcript.length, top: pf.requests.slice(0, 4).map((x) => `${x.route} ${x.n}× ${x.avg} ms`) }
      say(`minute ${m}: server ${cpuMs} ms of CPU for the minute, ${pf.memMB} MB; the meeting's page ${report.server.marks[m].getAvgMs} ms and ${report.server.marks[m].getKB} KB (${report.server.marks[m].lines} lines); the call's sound ${report.server.marks[m].tapMs} ms a piece; ${Math.round((Date.now() - t00) / 1000)} s in`)
    }
  }
  await holds(MINUTES)
  await kit.api(`/meetings/${id}/stop`, {})
  const per = report.server.perMinute
  const early = avg(per.slice(0, 5).map((x) => x.cpuMs))
  const at60 = avg(per.filter((x) => x.m > Math.min(60, MINUTES) - 5 && x.m <= Math.min(60, MINUTES)).map((x) => x.cpuMs))
  const late = avg(per.slice(-5).map((x) => x.cpuMs))
  report.server.early = early; report.server.at60 = at60; report.server.late = late
  say(`server CPU a minute: minutes 1-5 ${early} ms, 56-60 ${at60} ms, last five ${late} ms`)
  // (Generous: a computer busy with something else makes some minutes cost more. What grew before
  // is checked by itself below, against its own first minutes.)
  ok(late <= early * 2.5 + 200, `the server's work a minute stays about the same: ${early} ms of CPU in the first five minutes, ${late} ms in the last five of ${MINUTES}`, per.map((x) => x.cpuMs))
  const mk = report.server.marks
  const first = mk[MARKS[0]], last = mk[MARKS.at(-1)]
  // (The better of the last two checkpoints: a moment the computer was busy elsewhere isn't growth.)
  const ends = (k) => ({ early: mk[MARKS[0]][k], late: Math.min(...MARKS.slice(-2).map((x) => mk[x][k])) })
  const asked = ends('getAvgMs')
  ok(asked.late <= asked.early * 3 + 3, `the meeting's page, asked about 55 times a minute: ${first.getAvgMs} ms at minute 1, ${last.getAvgMs} ms at minute ${MINUTES} with ${last.lines} lines`, mk)
  const tapped = ends('tapMs')
  ok(tapped.late <= tapped.early * 3 + 1, `the call's sound, a hundred pieces a second as a Mac's tap gives it: ${first.tapMs} ms a piece at minute 1, ${last.tapMs} ms at minute ${MINUTES}`, Object.fromEntries(Object.entries(mk).map(([k, v]) => [k, v.tapMs])))
  // The server's memory: what it holds, after a full collection (its heap, and what's outside it:
  // Buffers, the sound). That grows only by the meeting's own lines and pictures and the code V8
  // optimizes as it warms up: about 3 MB from its start to minute 90, on a Mac and on Linux, and 1
  // more by minute 180. Kept, each minute's sound (3.8 MB, mic and call) would be 330 MB more by
  // minute 90, and 4 KB for each look at the meeting 20 MB.
  // Not what the system gives it (memMB, each minute in the JSON), which this once checked: fast-
  // forwarded, a minute of sound in a third of a second, garbage comes far faster than in a real
  // meeting, and V8's heap and the system's allocator keep the room they grew to for it. That's
  // more or less from one run to the next with the same code (with no collection forced, 230 to
  // 360 MB at minute 90 on one Mac, 380 to 395 on Linux), and flat once grown: the same at 180.
  const held = report.server.held
  const h0 = held[0], h1 = held[MINUTES]
  ok(Object.values(held).every((x) => x.collected), 'the server collects its garbage when asked, so what it holds is what it keeps', held)
  say(`the server holds ${h0.MB} MB as the meeting starts, ${h1.MB} MB at minute ${MINUTES} (${h1.heapMB} MB its heap, ${h1.externalMB} MB outside it)`)
  ok(h1.MB <= h0.MB + 10, `what the server holds: ${h0.MB} MB as the meeting starts, ${h1.MB} MB at minute ${MINUTES} (${h1.heapMB} MB its heap, ${h1.externalMB} MB outside it)`, held)

  // ---------- Who spoke, as it records ----------
  // Grouped again after each line: the cost of one look with 200 lines and with 2,000.
  // (Its data folder, were it to want one, is this test's own.)
  process.env.BRIDGE_HOME ||= path.join(kit.dir, 'voices-home')
  const voices = await import('../../server/voices.js')
  const vec = (k, n) => { const v = new Float32Array(192); for (let i = 0; i < v.length; i++) v[i] = Math.sin((k + 1) * (i + 1) * 0.37) + (Math.sin(n * 13.1 + i) * 0.15) ; let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s); return v.map((x) => x / s) }
  const items = (n) => Array.from({ length: n }, (_, i) => ({ key: `them:${i}`, v: vec(i % 3, i), s: 2 + (i % 5), t0: i * 4 }))
  const timeOf = (n) => { const xs = items(n); voices.group(xs); const t0 = performance.now(); let g; for (let k = 0; k < 3; k++) g = voices.group(xs); return { ms: (performance.now() - t0) / 3, speakers: g.speakers } }
  const g200 = timeOf(200), g2000 = timeOf(2000)
  report.voices = { 200: round(g200.ms, 100), 2000: round(g2000.ms, 100) }
  say(`who spoke: grouping 200 lines ${report.voices[200]} ms, 2,000 lines ${report.voices[2000]} ms`)
  ok(g200.speakers === 3 && g2000.speakers === 3, 'three voices told apart either way', { g200, g2000 })
  ok(g2000.ms <= g200.ms * 25 + 5, `grouping 2,000 lines by voice takes about ten times what 200 take, not a hundred (${report.voices[200]} ms and ${report.voices[2000]} ms)`, report.voices)
  }

  // ---------- The page, with a long transcript ----------
  const { b, which } = await browser()
  // WebKit's mic is a tone (it has no fake one): a faint one, coming and going, that moves the meter
  // without being heard as speech, so the lines are the ones put in the transcript here, in order.
  // (Heard, its lines would land a few minutes in, among an hour's put there, each a change before
  // nearly all of them.)
  const tone = (c) => c.addInitScript(() => {
    const md = window.MediaDevices?.prototype
    if (md && !navigator.userAgent.includes('Chrome')) md.getUserMedia = async () => { const ac = new AudioContext(); const o = ac.createOscillator(); const g = ac.createGain(); const d = ac.createMediaStreamDestination(); o.connect(g); g.connect(d); o.start(); g.gain.value = 0; setInterval(() => { g.gain.value = g.gain.value ? 0 : 0.006 }, 250); return d.stream }
  })
  const { ctx, p, errors } = await page(b, kit.url, { store: { 'cc-rail-meetings': true }, before: tone })
  try {
    await p.waitForSelector('.rail-nav-row', { timeout: 15000 })
    await p.locator('.rail-nav-row .rail-rec').click()
    await p.waitForSelector('.mt-recbar', { timeout: 15000 }).catch(() => {})
    const B = await until(async () => (await kit.api('/meetings')).meetings.find((x) => x.status === 'recording'), 10000)
    ok(!!B, 'Record now records a meeting in the page')
    const card = await ctx.newPage()
    const cardErrors = []
    card.on('pageerror', (e) => cardErrors.push(e.message))
    await card.goto(`${kit.url}/?float=1`)
    ok(!!(await until(() => card.locator('.fc-time').isVisible().catch(() => false), 10000)), 'the floating card shows the meeting recording')
    const cdp = which === 'chromium' ? await Promise.all([p, card].map(async (x) => { const s = await ctx.newCDPSession(x); await s.send('Performance.enable'); return s })) : null
    const metric = async (s) => Object.fromEntries((await s.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]))
    const got = { main: [], card: [] }
    p.on('response', (r) => { if (/\/api\//.test(r.url())) got.main.push(Number(r.headers()['content-length'] || 0)) })
    let cardSaw = 0 // when the card last had the meeting
    card.on('response', (r) => { if (/\/api\//.test(r.url())) got.card.push(Number(r.headers()['content-length'] || 0)); if (/\/api\/meetings\/[\w-]+\?/.test(r.url())) cardSaw = Date.now() })
    const W = 8
    let had = 0
    for (const m of [1, 30, 60, 90].filter((x) => x <= MINUTES)) {
      const add = linesFor(had, m)
      fs.appendFileSync(path.join(dirOf(B.id), 'transcript.jsonl'), add.map((l) => JSON.stringify(l)).join('\n') + '\n')
      had = m
      const shown = (await kit.api(`/meetings/${B.id}`)).transcript.filter((l) => !l.dropped && l.text).length
      const added = Date.now()
      const all = await until(async () => (await p.locator('.mt-transcript .mt-line').count()) >= shown && shown, 20000)
      // (The card has had the new lines too: it looks every four seconds.)
      await until(() => cardSaw > added, 10000, 100)
      if (!all) ok(false, `the page shows the transcript's ${shown} lines at minute ${m}`, await p.locator('.mt-transcript .mt-line').count())
      await sleep(2000)
      // The meter's bars as they change, noted in the page itself: asking from here each time (as
      // Playwright does, looking through the whole page) would be most of what's measured.
      const clock0 = await p.locator('.mt-recbar .mt-rectime').innerText()
      await p.evaluate(() => {
        const meter = document.querySelector('.mt-recbar .mt-meter')
        window.__bars = new Set()
        window.__barsWatch?.disconnect()
        window.__barsWatch = new MutationObserver(() => window.__bars.add(meter.querySelectorAll('i.on').length))
        window.__barsWatch.observe(meter, { subtree: true, attributes: true })
      })
      const before = cdp ? await Promise.all(cdp.map(metric)) : null
      got.main.length = 0; got.card.length = 0
      await perf(true)
      if (process.env.BRIDGE_LONG_TRACE && which === 'chromium') await b.startTracing(p, { path: path.join(OUT, `meeting-long-trace-${m}.json`), categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8.execute'] })
      await sleep(W * 1000)
      if (process.env.BRIDGE_LONG_TRACE && which === 'chromium') await b.stopTracing()
      const pf = await perf(false)
      const after = cdp ? await Promise.all(cdp.map(metric)) : null
      const clock1 = await p.locator('.mt-recbar .mt-rectime').innerText()
      const seen = new Set(await p.evaluate(() => [...window.__bars]))
      const busy = (i, k = 'TaskDuration') => (before ? round(((after[i][k] - before[i][k]) / W) * 100) : null)
      const parts = (i) => (before ? { script: busy(i, 'ScriptDuration'), layout: busy(i, 'LayoutDuration'), style: busy(i, 'RecalcStyleDuration'), layouts: after[i].LayoutCount - before[i].LayoutCount, styles: after[i].RecalcStyleCount - before[i].RecalcStyleCount } : null)
      const heap = (i) => (after ? Math.round(after[i].JSHeapUsedSize / 1e6) : null)
      const r = { lines: shown, main: busy(0), card: busy(1), mainParts: parts(0), cardParts: parts(1), mainHeapMB: heap(0), cardHeapMB: heap(1), server: pf.cpu, mainAsks: got.main.length, mainKB: Math.round(got.main.reduce((a, x) => a + x, 0) / 1024), mainMostKB: Math.round(Math.max(0, ...got.main) / 1024), cardAsks: got.card.length, cardKB: Math.round(got.card.reduce((a, x) => a + x, 0) / 1024), meter: [...seen].sort(), clock: [clock0, clock1] }
      report.page[`${which}-${m}`] = r
      say(`${which}, ${m} minutes of transcript (${shown} lines): the meeting's window ${r.main ?? '-'}% busy ${JSON.stringify(r.mainParts)}, the card ${r.card ?? '-'}% ${JSON.stringify(r.cardParts)}, heaps ${r.mainHeapMB ?? '-'} and ${r.cardHeapMB ?? '-'} MB; the server ${r.server}%; asked ${r.mainAsks} and ${r.cardAsks} times in ${W} s (${r.mainKB} and ${r.cardKB} KB)`)
      ok(seen.size >= 2, `at ${m} minutes the meter still moves as you talk`, r.meter)
      ok(clock1 !== clock0, `and the time ticks (${clock0}, then ${clock1})`)
    }
    const pg = (m) => report.page[`${which}-${m}`]
    const top = [1, 30, 60, 90].filter((x) => x <= MINUTES).at(-1)
    if (which === 'chromium') {
      ok(pg(top).main <= pg(1).main * 1.6 + 4 && pg(top).main <= 12, `the meeting's window with ${top} minutes of transcript: ${pg(top).main}% busy, ${pg(1).main}% at the first minute`, report.page)
      ok(pg(top).mainParts.script <= pg(1).mainParts.script * 1.6 + 1.5, `its scripts: ${pg(top).mainParts.script}% of the time at ${top} minutes, ${pg(1).mainParts.script}% at the first`, report.page)
      // (Its recording dot pulsing by itself, not with the page's style worked out sixty times a second.)
      const restyled = Math.max(pg(1).cardParts.styles, pg(top).cardParts.styles) / W
      ok(restyled <= 20 && Math.max(pg(1).card, pg(top).card) <= 3, `the floating card beside it, which shows the last lines and the meters: ${pg(1).card}% busy at the first minute, ${pg(top).card}% at ${top}, its style worked out ${Math.round(restyled)} times a second`, report.page)
    } else skip("each window's main thread", "Chromium's own measures")
    // (Once, all of it can come again in those seconds: a line the microphone heard lands among the ones
    // put here. What it mustn't do is come with every look, twice a second.)
    ok(pg(top).mainKB - pg(top).mainMostKB <= pg(1).mainKB * 3 + 100 && pg(top).cardKB <= pg(1).cardKB * 3 + 50, `what the meeting's window and the card are sent in ${W} s at ${top} minutes: ${pg(top).mainKB} (${pg(top).mainMostKB} of it at once) and ${pg(top).cardKB} KB (${pg(1).mainKB} and ${pg(1).cardKB} KB at the first)`, report.page)

    // ---------- A computer under strain ----------
    // The desktop app (desktop/strain.js, Electron's powerMonitor and its own processes stood in for)
    // tells the server what macOS says as it starts and as it changes; the recording bar and the
    // floating card say what that changes, in words. Here the meeting is heard by a speech service
    // and has no AI Assist, so there's nothing of Bridge AI's to turn down, and that's said too.
    const pm = Object.assign(new EventEmitter(), { getCurrentThermalState: () => 'nominal' })
    const posts = []
    const desk = createRequire(import.meta.url)(path.join(ROOT, 'desktop', 'strain.js')).create({
      powerMonitor: pm, platform: 'darwin', URL_BASE: kit.url,
      app: { getAppMetrics: () => [{ cpu: { percentCPUUsage: 3 } }, { cpu: { percentCPUUsage: 2 } }] },
      fetch: (u, o) => { posts.push({ u, ...JSON.parse(o.body) }); return fetch(u, o) },
    })
    try {
      ok(!!(await until(() => posts.length >= 1, 5000, 100)) && /\/api\/system\/strain$/.test(posts[0].u) && posts[0].thermal === 'nominal' && posts[0].appCpu === 5, "the desktop app tells the server as it starts: macOS's thermal state and the CPU its own windows use", posts)
      const note = p.locator('.mt-recbar .mt-strain')
      await sleep(2000)
      ok((await note.count()) === 0 && !(await kit.api(`/meetings/${B.id}`)).strain, 'nothing said while the computer is fine')
      pm.emit('thermal-state-change', { state: 'serious' })
      const text = async (x) => (await x.innerText().catch(() => '')).trim() || null
      const hot = await until(() => text(note), 8000, 200)
      const g = await kit.api(`/meetings/${B.id}`)
      // (Bridge AI's share is the stood-in windows' and this test server's own, which a busy machine
      // can take past 30%, where the line leaves it out: said only under 30, and said when it's low.)
      const cpu = /^This computer is running hot\. Bridge AI's recording is already light, so there's nothing to turn down\. Your sound is recorded as usual\.(?: Bridge AI is using (\d+)% of one core, so most of the heat is from other apps\.)?$/.exec(hot || '')
      ok(!!cpu && (cpu[1] != null ? Number(cpu[1]) < 30 : !(g.strain?.ours < 20)), "macOS says it's hot: the recording bar says so, what Bridge AI is doing about it, and (using little of the computer itself) that the heat is from other apps", { hot, ours: g.strain?.ours })
      ok(g.strain?.hot && g.strain.why === 'hot' && g.strain.thermal === 'serious' && Array.isArray(g.strain.lowered) && !g.strain.lowered.length, 'the meeting says so too, with what was lowered for it (nothing, here)', g.strain)
      const cardSaid = await until(async () => (await card.locator('.fc-strain-x').getAttribute('title').catch(() => null))?.trim(), 8000, 200)
      ok(cardSaid === hot, 'the floating card says so on its bar', cardSaid)
      await card.locator('.fc-head').hover()
      const opened = await until(() => text(card.locator('.fc-strain')), 5000, 200)
      ok(opened === hot, 'and in full once it opens', opened)
      // Another window on the meeting (a phone, say), which doesn't record it: said there too.
      const other = await ctx.newPage()
      await other.goto(kit.url)
      await other.waitForSelector('.rail-nav-row', { timeout: 15000 }).catch(() => {})
      await listening(other, 'bridge-open-meeting')
      await other.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id } })), B.id)
      const there = await until(() => text(other.locator('.mt-elsewhere .mt-strain')), 10000, 200)
      ok(there === hot, 'and on the meeting in another window, which has its Pause and Stop', there)
      await other.close()
      const n = posts.length
      pm.emit('thermal-state-change', 'nominal') // (as an older Electron says it)
      ok(!!(await until(async () => posts.length > n && posts.at(-1).thermal === 'nominal' && (await note.count()) === 0, 10000, 200)), 'cooled down (and a moment after): nothing said again')
      pm.emit('speed-limit-change', { limit: 60 })
      const slow = await until(() => text(note), 8000, 200)
      ok(/^This computer is slowing itself down to stay cool\. /.test(slow || ''), 'the system slowing the CPU down to cool it: said as that', slow)
      pm.emit('speed-limit-change', { limit: 100 })
      ok(!!(await until(async () => (await note.count()) === 0, 10000, 200)), 'and back to full speed: nothing said')
    } finally { desk.stop() }
    // Linux says neither: nothing is told, and nothing listened for.
    let told = 0
    const pmLinux = Object.assign(new EventEmitter(), { getCurrentThermalState: () => 'serious' })
    const none = createRequire(import.meta.url)(path.join(ROOT, 'desktop', 'strain.js')).create({ powerMonitor: pmLinux, platform: 'linux', URL_BASE: kit.url, app: null, fetch: async () => { told++ } })
    await sleep(300)
    ok(told === 0 && none.state() === null && pmLinux.listenerCount('speed-limit-change') === 0, 'on Linux, which says neither, the app tells the server nothing', { told })

    await p.locator('.mt-recbar button', { hasText: 'Stop' }).click().catch(() => {})
    await until(async () => (await kit.api(`/meetings/${B.id}`)).status !== 'recording', 10000)
    ok(errors.length === 0 && cardErrors.length === 0, 'no page errors', [...errors, ...cardErrors])
  } finally {
    await ctx.close().catch(() => {})
    await b.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-2000))
} finally {
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, `meeting-long${process.env.BRIDGE_TEST_BROWSER === 'webkit' ? '-webkit' : ''}.json`), JSON.stringify(report, null, 2))
  kit.stop()
  model.stop()
}
process.exit(done().fail ? 1 : 0)
