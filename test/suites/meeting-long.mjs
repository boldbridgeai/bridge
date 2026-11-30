// A long meeting stays light: what Bridge AI does each minute of a recording costs the same at the
// 90th minute as at the first. Alone, as perf, so what it measures is its own.
// - The server, fast-forwarded through a 90-minute call (BRIDGE_LONG_MINUTES): each minute of sound
//   from your mic and the call (a tone where someone talks, about twelve lines a minute) sent as the
//   page sends it, heard by the stand-in speech service (a sentence of twenty-odd words a line), a
//   picture of a watched screen every other minute with its words read (a stand-in for
//   native/bridgeocr; not on Windows), and the requests a real minute brings from the meeting's
//   page, the floating card, the desktop app and the sidebar. Its CPU and memory each minute, early
//   and late; the meeting's page asked for at each checkpoint (how long, how big); and the call's
//   sound in the pieces a Mac's tap gives (a hundred a second), timed at each checkpoint.
//   150 meetings from before are in its folder, as on a computer that has recorded for a while.
// - Who spoke, while it records: grouping 2,000 lines by voice takes about ten times what 200 take,
//   not a hundred (server/voices.js group, as it runs after each line).
// - The page (Chromium's own measures; WebKit checks the same page works): a meeting recording in
//   the window (Chromium's fake mic, WebKit's a tone), its transcript grown to 90 minutes, and the
//   floating card's page beside it; each one's main thread at each checkpoint, while the meter moves
//   and the clock ticks.
// The budgets are generous, for a slow CI computer; one blown is growth to look at, not a flake.
// The numbers go in test/.out/meeting-long.json and the log.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startModel, checks, until, sleep, browser, page, OUT, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('meeting-long')
const MINUTES = Math.max(10, Number(process.env.BRIDGE_LONG_MINUTES) || 90)
const MARKS = [...new Set([1, 15, 30, 45, 60, 75, 90].filter((m) => m <= MINUTES).concat(MINUTES))]
const RATE = 16000
const report = { minutes: MINUTES, server: { perMinute: [], marks: {} }, page: {} }
const say = (...a) => console.log(...a)

// The text on a picture: ocr.txt beside it.
const ocr = (bin) => {
  fs.writeFileSync(path.join(bin, 'ocr.cjs'), `const fs = require('node:fs'), path = require('node:path')
try { process.stdout.write(fs.readFileSync(path.join(__dirname, 'ocr.txt'), 'utf8')) } catch { /* nothing on it */ }`)
  fs.writeFileSync(path.join(bin, 'bridgeocr'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, 'ocr.cjs')}" "$@"\n`, { mode: 0o755 })
  return path.join(bin, 'bridgeocr')
}
const model = await startModel('meeting-long')
const kit = await startKit('meeting-long', { env: ({ bin }) => (IS_WIN ? {} : { BRIDGE_OCR: ocr(bin) }) })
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
  if (process.env.BRIDGE_LONG_PART !== 'page') {
  const A = await kit.api('/meetings', { title: 'Long meeting with Northwind', call: false })
  ok(A.status === 'recording', 'a meeting records', A)
  const id = A.id
  // A minute as the server has it: the sound, its lines heard, and a real minute's requests.
  const polls = [[`/meetings/${id}`, 40 + 15], ['/calls', 24 + 30 + 30], ['/meetings', 8]]
  const tap = async () => { const t0 = performance.now(); for (let i = 0; i < 100; i++) await post(id, 'them', Buffer.alloc(320)); return (performance.now() - t0) / 100 }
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
    report.server.perMinute.push({ m, cpuMs, memMB: pf.memMB, lines: fileLines(id) })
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
  await kit.api(`/meetings/${id}/stop`, {})
  const per = report.server.perMinute
  const early = avg(per.slice(0, 5).map((x) => x.cpuMs))
  const at60 = avg(per.filter((x) => x.m > Math.min(60, MINUTES) - 5 && x.m <= Math.min(60, MINUTES)).map((x) => x.cpuMs))
  const late = avg(per.slice(-5).map((x) => x.cpuMs))
  report.server.early = early; report.server.at60 = at60; report.server.late = late
  say(`server CPU a minute: minutes 1-5 ${early} ms, 56-60 ${at60} ms, last five ${late} ms`)
  ok(late <= early * 1.6 + 150, `the server's work a minute stays flat: ${early} ms of CPU in the first five minutes, ${late} ms in the last five of ${MINUTES}`, per.map((x) => x.cpuMs))
  const mk = report.server.marks
  const first = mk[MARKS[0]], last = mk[MARKS.at(-1)]
  ok(last.getAvgMs <= first.getAvgMs * 3 + 8, `the meeting's page, asked about 55 times a minute: ${first.getAvgMs} ms at minute 1, ${last.getAvgMs} ms at minute ${MINUTES} with ${last.lines} lines`, mk)
  ok(last.tapMs <= first.tapMs * 1.6 + 0.4, `the call's sound, a hundred pieces a second as a Mac's tap gives it: ${first.tapMs} ms a piece at minute 1, ${last.tapMs} ms at minute ${MINUTES}`, Object.fromEntries(Object.entries(mk).map(([k, v]) => [k, v.tapMs])))
  const mem = per.map((x) => x.memMB)
  ok(mem.at(-1) <= mem[4] + 120, `the server's memory: ${mem[4]} MB at minute 5, ${mem.at(-1)} MB at minute ${MINUTES}`, mem)

  // ---------- Who spoke, as it records ----------
  // Grouped again after each line: the cost of one look with 200 lines and with 2,000.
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
  // WebKit's mic is a tone (it has no fake one).
  const tone = (c) => c.addInitScript(() => {
    const md = navigator.mediaDevices
    if (md && !navigator.userAgent.includes('Chrome')) md.getUserMedia = async () => { const ac = new AudioContext(); const o = ac.createOscillator(); const g = ac.createGain(); const d = ac.createMediaStreamDestination(); o.connect(g); g.connect(d); o.start(); setInterval(() => { g.gain.value = g.gain.value > 0.5 ? 0.1 : 1 }, 250); return d.stream }
  })
  const { ctx, p, errors } = await page(b, kit.url, { store: { 'cc-rail-meetings': true }, before: tone })
  try {
    if (process.env.BRIDGE_LONG_CSS) await p.addStyleTag({ content: process.env.BRIDGE_LONG_CSS })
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
    card.on('response', (r) => { if (/\/api\//.test(r.url())) got.card.push(Number(r.headers()['content-length'] || 0)) })
    const W = 8
    let had = 0
    for (const m of [1, 30, 60, 90].filter((x) => x <= MINUTES)) {
      const add = linesFor(had, m)
      fs.appendFileSync(path.join(dirOf(B.id), 'transcript.jsonl'), add.map((l) => JSON.stringify(l)).join('\n') + '\n')
      had = m
      const shown = (await kit.api(`/meetings/${B.id}`)).transcript.filter((l) => !l.dropped && l.text).length
      const all = await until(async () => (await p.locator('.mt-transcript .mt-line').count()) >= shown && shown, 20000)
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
      if (process.env.BRIDGE_LONG_TRACE && which === 'chromium') await b.startTracing(p, { path: path.join(OUT, `meeting-long-trace-${m}.json`), categories: process.env.BRIDGE_LONG_TRACE === 'all' ? ['*', 'disabled-by-default-devtools.timeline'] : process.env.BRIDGE_LONG_TRACE === 'why' ? ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.invalidationTracking'] : ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8.execute'] })
      await sleep(W * 1000)
      if (process.env.BRIDGE_LONG_TRACE && which === 'chromium') await b.stopTracing()
      const pf = await perf(false)
      const after = cdp ? await Promise.all(cdp.map(metric)) : null
      const clock1 = await p.locator('.mt-recbar .mt-rectime').innerText()
      const seen = new Set(await p.evaluate(() => [...window.__bars]))
      const busy = (i, k = 'TaskDuration') => (before ? round(((after[i][k] - before[i][k]) / W) * 100) : null)
      const parts = (i) => (before ? { script: busy(i, 'ScriptDuration'), layout: busy(i, 'LayoutDuration'), style: busy(i, 'RecalcStyleDuration'), layouts: after[i].LayoutCount - before[i].LayoutCount, styles: after[i].RecalcStyleCount - before[i].RecalcStyleCount } : null)
      const heap = (i) => (after ? Math.round(after[i].JSHeapUsedSize / 1e6) : null)
      const r = { lines: shown, main: busy(0), card: busy(1), mainParts: parts(0), cardParts: parts(1), mainHeapMB: heap(0), cardHeapMB: heap(1), server: pf.cpu, mainAsks: got.main.length, mainKB: Math.round(got.main.reduce((a, x) => a + x, 0) / 1024), cardAsks: got.card.length, cardKB: Math.round(got.card.reduce((a, x) => a + x, 0) / 1024), meter: [...seen].sort(), clock: [clock0, clock1] }
      report.page[`${which}-${m}`] = r
      say(`${which}, ${m} minutes of transcript (${shown} lines): the meeting's window ${r.main ?? '-'}% busy ${JSON.stringify(r.mainParts)}, the card ${r.card ?? '-'}% ${JSON.stringify(r.cardParts)}, heaps ${r.mainHeapMB ?? '-'} and ${r.cardHeapMB ?? '-'} MB; the server ${r.server}%; asked ${r.mainAsks} and ${r.cardAsks} times in ${W} s (${r.mainKB} and ${r.cardKB} KB)`)
      ok(seen.size >= 2, `at ${m} minutes the meter still moves as you talk`, r.meter)
      ok(clock1 !== clock0, `and the time ticks (${clock0}, then ${clock1})`)
    }
    const pg = (m) => report.page[`${which}-${m}`]
    const top = [1, 30, 60, 90].filter((x) => x <= MINUTES).at(-1)
    if (which === 'chromium') {
      ok(pg(top).main <= pg(1).main * 1.6 + 4 && pg(top).main <= 20, `the meeting's window with ${top} minutes of transcript: ${pg(top).main}% busy, ${pg(1).main}% at the first minute`, report.page)
      ok(pg(top).card <= pg(1).card * 1.6 + 3 && pg(top).card <= 12, `the floating card beside it: ${pg(top).card}% busy at ${top} minutes, ${pg(1).card}% at the first`, report.page)
    } else skip("each window's main thread", "Chromium's own measures")
    ok(pg(top).mainKB <= pg(1).mainKB * 4 + 300, `what the meeting's window is sent in ${W} s at ${top} minutes: ${pg(top).mainKB} KB (${pg(1).mainKB} KB at the first)`, report.page)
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
