// Bridge AI stays quick with two windows open and agents busy, on any platform. Six agents with
// long conversations (2 MB session logs each), a terminal printing fast and two windows (one on the
// agents, one on the busy terminal), measured for 15 s:
// - the server's CPU, how long its event loop was ever held up, and its costliest requests;
// - each window's main thread, and its requests per minute.
// The budgets are generous, for a slow CI computer; a change that blows one is a slowdown to look
// at, not a flake to try again. Also: one herdr read shared by everyone who asks at once (a
// stand-in herdr that counts its reads, not on Windows), and a terminal drawn by the GPU where
// there's one, falling back to elements where there isn't.
// Left open all day (measured once, in Chromium's run; not on Windows, which has no SIGUSR2):
// - idle, with no window open and no agent working, and the desktop app's own feed connected as it
//   is all day: the server's timers fire no more than 45 times a minute (it was some 300), it wakes
//   for anything no more than 400 (some 1,200, with the app asking for the calls 30 times a minute,
//   which it now does only when told or every 30 s), and its processor, measured from inside it
//   (stand-ins/wakes.mjs), stays within 10 times that of a process that wakes once a second,
//   measured beside it in the same run (it was 20 to 25 times), once its first minute is over;
// - the models let go of their memory after the idle time (a "minute" is 2 s here): the local model
//   and speech to text, each holding memory as a loaded model does, gone by themselves, and Bridge
//   AI's memory back within 80 MB of what it was before they loaded.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { startKit, startSpeechModels, checks, until, sleep, browser, page, TEST, IS_WIN, OUT } from '../lib/harness.mjs'

const { ok, skip, done } = checks('perf')
const T = 15
const kit = await startKit('perf')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
kit.program('busy', "let i = 0; setInterval(() => { process.stdout.write('\\x1b[2K\\r\\x1b[36m* working\\x1b[0m ' + (i++) + ' ' + 'x'.repeat(60) + '\\n') }, 15)")
const { b, which } = await browser()
const pages = []
try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  for (let n = 0; n < 6; n++) {
    const d = path.join(kit.home, 'code', `p${n}`)
    fs.mkdirSync(d, { recursive: true })
    await kit.api('/agents/launch', { kind: 'claude', cwd: d, label: `Project ${n}`, newSpace: n < 3 ? 'Work' : 'Side', prompt: 'idle' })
  }
  const logs = () => { try { return fs.readdirSync(path.join(kit.home, '.claude', 'projects'), { recursive: true }).map(String).filter((x) => /[0-9a-f-]{36}\.jsonl$/.test(x) && !/subagents/.test(x)) } catch { return [] } }
  await until(async () => logs().length >= 6, 30000)
  const line = JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Here is what I changed in the billing export and why. '.repeat(40) }] }, timestamp: new Date().toISOString() })
  for (const f of logs()) fs.appendFileSync(path.join(kit.home, '.claude', 'projects', f), `${Array.from({ length: Math.ceil(2e6 / line.length) }, () => line).join('\n')}\n`)
  const sh = await kit.api('/agents/launch', { kind: 'shell', cwd: kit.home, label: 'Build', newSpace: 'Work' })
  await sleep(1500)
  await kit.api(`/panes/${encodeURIComponent(sh.paneId)}/text`, { text: 'busy', enter: true })

  const wins = []
  for (let i = 0; i < 2; i++) {
    const w = await page(b, kit.url, { width: 1440, height: 900 })
    pages.push(w)
    const reqs = []
    w.p.on('request', (r) => { if (new URL(r.url()).pathname.startsWith('/api/')) reqs.push(r.url()) })
    const cdp = which === 'chromium' ? await w.ctx.newCDPSession(w.p) : null
    if (cdp) await cdp.send('Performance.enable')
    wins.push({ ...w, reqs, cdp })
  }
  await wins[1].p.locator('.tab-main', { hasText: 'Build' }).first().click({ timeout: 20000 })
  await sleep(5000)
  const metric = async (w) => (w.cdp ? Object.fromEntries((await w.cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value])) : null)
  const before = await Promise.all(wins.map(metric))
  for (const w of wins) w.reqs.length = 0
  await kit.api('/perf?reset=1')
  await sleep(T * 1000)
  const srv = await kit.api('/perf')
  const after = await Promise.all(wins.map(metric))
  const top = srv.requests.slice(0, 5).map((r) => `${r.route} ${r.n}× ${r.avg} ms`)
  ok(srv.cpu < 30, `the server, two windows on busy agents: under 30% of a core (${srv.cpu}%)`, { cpu: srv.cpu, top })
  ok(srv.loop.max < 300, `its event loop never held up for long (longest ${srv.loop.max} ms)`, srv.loop)
  ok(srv.requests.every((r) => r.avg < 150), 'no request it answers takes long on average', top)
  if (which === 'chromium') {
    const share = (i) => Math.round(((after[i].TaskDuration - before[i].TaskDuration) / T) * 1000) / 10
    ok(share(0) < 5, `a window on the agents, idle, keeps its main thread free (${share(0)}% busy)`, share(0))
    ok(share(1) < 45, `a window on a terminal printing fast stays responsive (${share(1)}% busy, drawn as elements; less on a GPU)`, share(1))
  } else skip("each window's main thread", "Chromium's own measures")
  const perMin = wins.map((w) => Math.round((w.reqs.length / T) * 60))
  ok(perMin.every((n) => n <= 90), `each window asks the server at most 90 times a minute (${perMin.join(' and ')})`, wins.map((w) => [...new Set(w.reqs.map((u) => new URL(u).pathname))]))

  // A terminal drawn by the GPU where there is one, else as before; either way, it shows.
  const g = await page(b, kit.url, { width: 1200, height: 800, store: { 'cc-term-dom': false } })
  pages.push(g)
  await g.p.locator('.tab-main', { hasText: 'Build' }).first().click({ timeout: 20000 })
  const drawn = await until(() => g.p.evaluate(() => { const x = document.querySelector('.xterm'); return x && (x.querySelector('canvas') ? 'gpu' : x.querySelector('.xterm-rows')?.textContent.includes('working') ? 'elements' : null) }), 10000)
  ok(!!drawn, `the busy terminal shows, drawn by the GPU or, without one, as elements (${drawn})`, drawn)
  ok(g.errors.length === 0, 'and no page errors', g.errors)

  // herdr: one read, however many ask at once.
  if (IS_WIN) skip('one herdr read for everyone who asks at once', 'Bridge AI drives herdr over a Unix socket')
  else {
    const h = await startKit('perf-herdr', {
      config: { runtime: 'herdr' },
      env: ({ bin }) => {
        fs.writeFileSync(path.join(bin, 'herdr.cjs'), `const fs = require('node:fs'), path = require('node:path'), a = process.argv.slice(2)
if (a[0] === '--version') { console.log('herdr 0.9.4'); process.exit(0) }
if (a[0] === 'api' && a[1] === 'snapshot') { fs.appendFileSync(path.join(__dirname, 'snapshots.log'), Date.now() + '\\n'); setTimeout(() => { console.log(JSON.stringify({ snapshot: { workspaces: [{ workspace_id: 'w1', label: 'Work' }], tabs: [{ tab_id: 't1', workspace_id: 'w1', label: 'api' }], agents: [{ pane_id: 'p1', tab_id: 't1', workspace_id: 'w1', agent: 'claude', agent_status: 'idle' }], panes: [{ pane_id: 'p1', tab_id: 't1', workspace_id: 'w1', agent: 'claude', agent_status: 'idle', cwd: '/tmp' }], layouts: [] } })) }, 80); return }
console.log('{}')`)
        fs.writeFileSync(path.join(bin, 'herdr'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, 'herdr.cjs')}" "$@"\n`, { mode: 0o755 })
        return { HERDR_BIN: path.join(bin, 'herdr'), HERDR_SOCKET_PATH: path.join(bin, 'herdr.sock') }
      },
    })
    try {
      const snaps = () => { try { return fs.readFileSync(path.join(h.bin, 'snapshots.log'), 'utf8').split('\n').filter(Boolean).length } catch { return 0 } }
      await sleep(2500) // the server's own first looks
      const was = snaps()
      const all = await Promise.all(Array.from({ length: 12 }, () => h.api('/fleet').catch((e) => ({ error: e.message }))))
      const n = snaps() - was
      ok(all.every((f) => Array.isArray(f.agents)) && n <= 2, `twelve windows asking for the agents at once: herdr read ${n} time${n === 1 ? '' : 's'}, not 24`, { n, sample: all[0] })
    } finally { h.stop() }
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  for (const w of pages) await w.ctx.close().catch(() => {})
  await b.close()
  kit.stop()
}

// ---------- Left open all day ----------
if (which !== 'chromium' || IS_WIN) skip('left open all day: wakes, processor, memory let go after idle', IS_WIN ? 'it reads the server\'s counts with SIGUSR2' : 'measured once, in Chromium\'s run')
else {
  // (A minute, so each timer that fires once a minute is counted once.)
  const W = Number(process.env.BRIDGE_IDLE_SECONDS) || 60
  const wakes = pathToFileURL(path.join(TEST, 'stand-ins', 'wakes.mjs')).href
  const counted = (name) => path.join(OUT, `perf-${name}-${process.pid}.json`)
  const read = async (pid, file) => { try { fs.rmSync(file, { force: true }); process.kill(pid, 'SIGUSR2') } catch { return null } return until(() => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }, 3000, 50) }
  const idle = await startKit('perf-idle', { env: { NODE_OPTIONS: `--import=${wakes}`, BRIDGE_WAKES_FILE: counted('idle'), BRIDGE_FLEET_SETTLE_MS: '3000' } })
  // The process it's measured against: Node, the same counting loaded, waking once a second.
  const ref = spawn(process.execPath, [`--import=${wakes}`, '-e', 'setInterval(() => {}, 1000)'], { env: { ...process.env, BRIDGE_WAKES_FILE: counted('ref') }, stdio: 'ignore' })
  const feed = new AbortController()
  let looking = true
  try {
    await idle.api('/setup', { name: 'Tester' })
    const pid = (await idle.api('/version')).pid
    // The desktop app's own feed, as all day with its windows closed, and its card's look at the
    // calls: when the server says they changed, and every 30 s besides (desktop/main.js watchCalls).
    let told = false
    fetch(`${idle.url}/api/events`, { headers: { Accept: 'text/event-stream', 'x-bridge-desktop': '9.9.9' }, signal: feed.signal }).then(async (r) => { const dec = new TextDecoder(); for await (const c of r.body) if (/event: calls/.test(dec.decode(c))) told = true }).catch(() => {})
    ;(async () => { while (looking) { await fetch(`${idle.url}/api/calls`).catch(() => {}); for (let i = 0; i < (told ? 300 : 20) && looking; i++) await sleep(100) } })()
    // (Once what a server does as it starts is done: its first minute is busier, all day isn't.)
    await sleep(Number(process.env.BRIDGE_IDLE_SETTLE_MS) || 45_000)
    const [s0, r0] = await Promise.all([read(pid, counted('idle')), read(ref.pid, counted('ref'))])
    const t0 = Date.now()
    await sleep(W * 1000)
    const [s1, r1] = await Promise.all([read(pid, counted('idle')), read(ref.pid, counted('ref'))])
    const secs = (Date.now() - t0) / 1000
    const cpu = (a, z) => ((z.cpu.user + z.cpu.system - a.cpu.user - a.cpu.system) / 1e3 / secs) / 10 // % of one core
    const perMin = (k) => Math.round(((s1[k] - s0[k]) / secs) * 60)
    const server = cpu(s0, s1)
    const base = cpu(r0, r1)
    const ratio = Math.round((server / Math.max(base, 0.002)) * 10) / 10
    const said = { timersPerMin: perMin('timers'), wakesPerMin: perMin('all'), serverCpu: Math.round(server * 1000) / 1000, referenceCpu: Math.round(base * 1000) / 1000, ratio, told }
    console.log(`  idle, no window, the app's feed connected: ${said.timersPerMin} timers and ${said.wakesPerMin} wakes a minute; ${said.serverCpu}% of a core, ${ratio}× a process waking once a second (${said.referenceCpu}%)`)
    ok(told && said.timersPerMin <= 45, `idle, with no window open and no agent working, the server's timers fire ${said.timersPerMin} times a minute (limit 45; it was some 300)`, said)
    ok(said.wakesPerMin <= 400, `and it wakes for anything ${said.wakesPerMin} times a minute (limit 400; it was some 1,200 with the app asking for the calls every 2 s)`, said)
    ok(ratio <= 10, `and its processor stays near nothing: ${said.serverCpu}% of a core, ${ratio} times a process that wakes once a second, measured beside it (limit 10; it was 20 to 25)`, said)
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'perf-idle.json'), JSON.stringify({ seconds: Math.round(secs), ...said }, null, 2))
  } catch (e) {
    ok(false, `idle: crashed: ${e.stack}`)
    console.log(idle.log().slice(-1500))
  } finally { looking = false; feed.abort(); ref.kill(); idle.stop() }

  // Memory let go after idle: the local model (llama.cpp's stand-in) and speech to text (sherpa-onnx's),
  // each holding memory as a loaded model does.
  const speech = await startSpeechModels('perf-letgo')
  const MODEL = 'gemma-4-E2B-it-Q4_0.gguf'
  const lg = await startKit('perf-letgo', {
    config: { llmModel: 'gemma-4-e2b', letGo: { on: true, minutes: 1 } },
    env: ({ bin, data }) => {
      fs.mkdirSync(path.join(data, 'models', 'llm', 'gemma-4-e2b'), { recursive: true })
      fs.writeFileSync(path.join(data, 'models', 'llm', 'gemma-4-e2b', MODEL), Buffer.alloc(4096, 1))
      const list = path.join(path.dirname(bin), 'llm-models.json')
      fs.writeFileSync(list, JSON.stringify({ 'gemma-4-e2b': { files: [{ name: MODEL, bytes: 4096, sha256: '0'.repeat(64) }] } }))
      return { ...speech.env()({ bin }), BRIDGE_MACHINE: JSON.stringify({ memGB: 16 }), BRIDGE_LLM_MODELS: list, BRIDGE_LLAMA_SERVER: path.join(TEST, 'stand-ins', 'llama-server.mjs'), BRIDGE_LLAMA_HOLD_MB: '300', BRIDGE_SHERPA_HOLD_MB: '200', BRIDGE_LETGO_MINUTE_MS: '2000' }
    },
  })
  try {
    await lg.api('/setup', { name: 'Tester' })
    await lg.api('/voice/setup', {})
    await until(async () => (await lg.api('/voice')).ready, 20000)
    await sleep(1500)
    const before = (await lg.api('/footprint')).total
    const part = (x, k) => x.parts.find((p) => p.kind === k)
    await lg.api('/consult', { who: 'local', prompt: 'What is two and two?' })
    const n = Math.round(16000)
    const wav = Buffer.alloc(44 + n * 2)
    wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVE', 8); wav.write('fmt ', 12); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40)
    for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / 16000) * 8000), 44 + i * 2)
    await fetch(`${lg.url}/api/transcribe`, { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: wav })
    const loaded = await until(async () => { const x = await lg.api('/footprint'); return part(x, 'llm')?.mb >= 250 && part(x, 'speech')?.mb >= 160 && x }, 8000, 200)
    const after = await until(async () => { const x = await lg.api('/footprint'); return !part(x, 'llm') && !part(x, 'speech') && x }, 12000, 300)
    const said = { before, loaded: loaded?.total ?? null, llm: loaded ? part(loaded, 'llm').mb : null, speech: loaded ? part(loaded, 'speech').mb : null, after: after?.total ?? null, gone: after?.gone?.map((g) => `${g.kind} ${g.mb} MB`) }
    console.log(`  memory let go after idle: ${said.before} MB before, ${said.loaded} MB with the models loaded (the local model ${said.llm}, speech ${said.speech}), ${said.after} MB after`)
    ok(!!loaded, 'loaded, the local model and speech to text are measured with what they hold', said)
    ok(!!after && after.total - before <= 80, `let alone for the idle time, both let go of their memory by themselves: Bridge AI holds ${said.after} MB again, ${said.before} before they loaded (limit 80 MB over)`, said)
    ok(!!after && after.gone.some((g) => g.kind === 'llm') && after.gone.some((g) => g.kind === 'speech'), 'and What Bridge AI Uses says what each held', said.gone)
  } catch (e) {
    ok(false, `memory let go: crashed: ${e.stack}`)
    console.log(lg.log().slice(-1500))
  } finally { lg.stop(); speech.stop() }
}
process.exit(done().fail ? 1 : 0)
