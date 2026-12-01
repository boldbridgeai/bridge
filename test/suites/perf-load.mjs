// Bridge AI stays light as load comes in: more agents, agents at work, more windows, a phone, Home,
// the Agent Map and a chat open. Twenty agents with long conversations (3.5 MB logs each,
// stand-ins/load.cjs), measured a few seconds at a time from none of them and no window up to all
// twenty at work with three windows on their chats: the server's CPU, its terminal host's, each
// window's main thread (Chromium's own measures) and what it asks for, and how much of the agents'
// logs the server read (/api/perf's tallies). A table of it is printed and kept in
// test/.out/perf-load.json; the budgets are generous, for a slow CI computer, except where what's
// counted is exact. What it keeps from coming back:
// - an agent waiting on you making every window work out its style and draw again sixty times a
//   second (its status dot's pulse a shadow that grew): every animation that runs while something
//   lasts moves or fades only, which the GPU does on its own, and the window stays near idle;
// - the agents' logs read again while they hadn't changed (a chat's stream every 3 s, the board's
//   tiles every 5 s, the agent map every 4 s, in each window) and a working agent's whole 3 MB read
//   again for each line it added while its chat was open: what's read is what was added;
// - reading on from where the last look stopped giving the same chat as reading the log afresh, as it
//   grows past 3 MB, with lines written in two goes, blank lines and lines that aren't JSON, a log
//   written over, and an Undo that moves its end with nothing written.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { startKit, startRelay, checks, until, sleep, browser, page, TEST, ROOT, OUT, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('perf-load')
const say = (s) => console.log(s)
const T = Number(process.env.BRIDGE_LOAD_SECONDS) || 6
const MB = 3.5 // each agent's log: more than the 3 MB a chat reads, so what it reads moves on as it grows

// ---------- reading on gives what reading afresh gives ----------
// In a process of its own, with a home of its own: transcripts.js reads ~/.claude as it loads.
{
  const home = path.join(OUT, 'perf-load-logs')
  fs.rmSync(home, { recursive: true, force: true })
  fs.mkdirSync(home, { recursive: true })
  const code = `
import fs from 'node:fs'
import path from 'node:path'
const { transcript, preview, markUndone } = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'transcripts.js')).href)})
const cwd = '/work/billing'
const dir = path.join(process.env.HOME, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
fs.mkdirSync(dir, { recursive: true })
const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const fileA = path.join(dir, A + '.jsonl')
fs.writeFileSync(fileA, '')
let seed = 7
const rnd = (k) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % k }
let prev = null, n = 0
const entry = () => {
  n++
  const k = rnd(6)
  const e = k === 0 ? { type: 'user', message: { role: 'user', content: 'Question ' + n + ': ünïcödé ✻ ' + 'x'.repeat(rnd(400)) } }
    : k === 1 ? { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't' + n, name: 'Edit', input: { file_path: 'f' + n + '.py', old_string: 'a', new_string: 'b' } }] } }
    : k === 2 ? { type: 'user', message: { role: 'user', content: [{ tool_use_id: 't' + (n - 1), type: 'tool_result', content: 'out\\n'.repeat(rnd(3000)) }] } }
    : { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Step ' + n + ' ' + 'é'.repeat(rnd(200)) }] } }
  const uuid = 'entry-' + String(n).padStart(6, '0')
  const s = JSON.stringify({ uuid, parentUuid: prev, sessionId: A, timestamp: new Date(1e12 + n).toISOString(), ...e })
  prev = uuid
  return s
}
let looks = 0, differ = []
const fresh = (k) => { const B = 'bbbbbbbb-0000-4000-8000-' + String(k).padStart(12, '0'); fs.copyFileSync(fileA, path.join(dir, B + '.jsonl')); return B }
const same = (label, undo) => {
  const B = fresh(looks)
  if (undo) markUndone({ kind: 'claude', sessionId: B, cwd }, undo)
  for (const [limit, o] of [[2000, {}], [2000, { tail: 60 }], [1, {}]]) {
    looks++
    const a = JSON.stringify(transcript({ kind: 'claude', sessionId: A, cwd }, limit, o))
    const b = JSON.stringify(transcript({ kind: 'claude', sessionId: B, cwd }, limit, o))
    if (a !== b && differ.length < 3) differ.push(label + ' ' + limit + ' ' + JSON.stringify(o) + ': ' + a.length + ' and ' + b.length + ' long')
  }
  looks++
  if (JSON.stringify(preview({ kind: 'claude', sessionId: A, cwd })) !== JSON.stringify(preview({ kind: 'claude', sessionId: B, cwd })) && differ.length < 3) differ.push(label + ': the preview')
  fs.rmSync(path.join(dir, B + '.jsonl'))
}
let pending = ''
for (let i = 0; i < 500; i++) {
  let add = pending
  pending = ''
  for (let m = 1 + rnd(30); m > 0; m--) {
    const r = rnd(40)
    add += r === 0 ? '\\n' : r === 1 ? 'not json\\n' : r === 2 ? '{"type":"user","message":{"role":"user","content":"crlf"}}\\r\\n' : entry() + '\\n'
  }
  // Now and then a line written in two goes, the rest of it in the next write.
  if (rnd(5) === 0) { const s = entry(); const k = 1 + rnd(s.length - 2); add += s.slice(0, k); pending = s.slice(k) + '\\n' }
  fs.appendFileSync(fileA, add)
  if (i % 9 === 0) same('after ' + fs.statSync(fileA).size + ' bytes')
}
const grown = fs.statSync(fileA).size
// An Undo: the conversation ends further back with nothing written; then written on again.
const back = 'entry-' + String(n - 4).padStart(6, '0')
markUndone({ kind: 'claude', sessionId: A, cwd }, back)
same('an Undo', back)
fs.appendFileSync(fileA, entry() + '\\n')
same('written on after an Undo')
// Written over: shorter, then longer than it was, then the same size with other words.
const text = fs.readFileSync(fileA, 'utf8')
fs.writeFileSync(fileA, text.slice(0, text.length >> 1).replace(/\\n[^\\n]*$/, '\\n'))
same('written over, shorter')
fs.writeFileSync(fileA, text + text.slice(0, 5000).replace(/\\n[^\\n]*$/, '\\n').replaceAll('Step', 'Pass'))
same('written over, longer')
const now = fs.readFileSync(fileA, 'utf8')
fs.writeFileSync(fileA, now.replaceAll('Step', 'Sept'))
same('written over at the same size')
console.log(JSON.stringify({ looks, differ, grown }))
`
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8', timeout: 120000 })
  let got = null
  try { got = JSON.parse((r.stdout || '').trim().split('\n').at(-1)) } catch { /* said below */ }
  ok(!!got && got.looks > 200 && !got.differ.length && got.grown > 3.5e6, `a chat read on from where it stopped is the chat read afresh: ${got?.looks} looks at a log growing to ${Math.round((got?.grown || 0) / 1e5) / 10} MB in pieces, an Undo and the log written over`, got?.differ?.length ? got.differ : (r.stderr || r.stdout || '').slice(-800))
  fs.rmSync(home, { recursive: true, force: true })
}

// ---------- the load ----------
const relay = IS_WIN ? null : await startRelay('perf-load')
const kit = await startKit('perf-load', {
  // Home on, as everyone has it; your OK for Claude Code from a phone already given (ai-consent tests the asking).
  config: { home: undefined, aiConsent: { anthropic: { name: 'Anthropic', at: new Date().toISOString(), device: 'Phone', via: 'Claude Code' } } },
  env: ({ data }) => { if (relay) fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile)); return {} },
})
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'load.cjs'), 'utf8'))
fs.copyFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), path.join(kit.bin, 'claude-stand-in.cjs'))
const loadIs = (o) => fs.writeFileSync(path.join(kit.home, 'load.json'), JSON.stringify({ mb: MB, ...o }))
loadIs({ stream: 0 })
const { b, which } = await browser()
const chromium = which === 'chromium'
const pages = []
const rows = []
// The CPU time a process has had, in ms (ps; not on Windows), and the server's and terminal host's.
const cpuOf = (pid) => {
  if (!pid || IS_WIN) return null
  const s = (spawnSync('ps', ['-o', 'time=', '-p', String(pid)], { encoding: 'utf8' }).stdout || '').trim()
  return s ? s.split(':').map(Number).reduce((a, x) => a * 60 + x, 0) * 1000 : null
}
const hostPid = () => { try { return JSON.parse(fs.readFileSync(path.join(kit.data, 'host', 'host.json'), 'utf8')).pid || null } catch { return null } }
try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const agents = []
  const launch = async (n) => {
    while (agents.length < n) {
      const d = path.join(kit.home, 'code', `p${agents.length}`)
      fs.mkdirSync(d, { recursive: true })
      agents.push((await kit.api('/agents/launch', { kind: 'claude', cwd: d, label: `Project ${agents.length}`, newSpace: agents.length % 2 ? 'Side' : 'Work', prompt: 'load' })).paneId)
    }
    await until(async () => (await kit.api('/fleet')).agents.filter((a) => a.sessionId).length >= n, 60000)
  }
  const open = async (o = {}) => {
    const w = await page(b, kit.url, { width: 1440, height: 900, ...o })
    const asked = []
    w.p.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.includes('/api/')) asked.push(u.pathname) })
    const cdp = chromium ? await w.ctx.newCDPSession(w.p) : null
    if (cdp) await cdp.send('Performance.enable')
    const x = { ...w, asked, cdp }
    pages.push(x)
    return x
  }
  const closeAll = async () => { for (const w of pages.splice(0)) await w.ctx.close().catch(() => {}) }
  // A view, or an agent's chat once it shows (asked again each second: one asked for before the
  // page has its agents isn't kept).
  const show = (w, id) => {
    const go = () => w.p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: x } })), id)
    if (id.startsWith('view:')) return go()
    return until(async () => { await go(); return (await w.p.locator('.composer textarea').count()) > 0 }, 30000, 1000)
  }
  const metrics = (w) => (w.cdp ? w.cdp.send('Performance.getMetrics').then((m) => Object.fromEntries(m.metrics.map((x) => [x.name, x.value])), () => null) : null)
  // A few seconds of it: the server's CPU and its event loop, the terminal host's CPU, the bytes of
  // logs read, and each window's main thread, styles worked out and requests (summed).
  const measure = async (name, { settle = 2500 } = {}) => {
    await sleep(settle)
    const m0 = await Promise.all(pages.map(metrics))
    for (const w of pages) w.asked.length = 0
    const hp = hostPid()
    const h0 = cpuOf(hp)
    await kit.api('/perf?reset=1')
    const t0 = Date.now()
    await sleep(T * 1000)
    const srv = await kit.api('/perf')
    const secs = (Date.now() - t0) / 1000
    const h1 = cpuOf(hp)
    const m1 = await Promise.all(pages.map(metrics))
    const sum = (k) => pages.reduce((s, _, i) => s + ((m1[i]?.[k] || 0) - (m0[i]?.[k] || 0)), 0)
    const pct = (k) => Math.round((sum(k) / secs) * 1000) / 10
    const row = {
      name, agents: (await kit.api('/fleet')).agents.length, windows: pages.length,
      server: srv.cpu, loopMax: srv.loop.max, memMB: srv.memMB, host: h0 != null && h1 != null ? Math.round(((h1 - h0) / secs) / 10 * 10) / 10 : null,
      logKBs: srv.tallies ? Math.round((srv.tallies.logBytes || 0) / 1024 / secs) : null,
      page: chromium && pages.length ? pct('TaskDuration') : null, script: chromium && pages.length ? pct('ScriptDuration') : null,
      styles: chromium && pages.length ? Math.round(sum('RecalcStyleCount') / secs) : null,
      perMin: Math.round((pages.reduce((s, w) => s + w.asked.length, 0) / secs) * 60),
      top: srv.requests.slice(0, 4).map((r) => `${r.route} ${r.n}× ${r.avg} ms`),
    }
    rows.push(row)
    say(`  ${name.padEnd(40)} server ${String(row.server).padStart(4)}%  host ${String(row.host ?? '-').padStart(4)}%  logs ${String(row.logKBs ?? '-').padStart(6)} KB/s  page ${String(row.page ?? '-').padStart(5)}% (scripts ${row.script ?? '-'}%, ${row.styles ?? '-'} styles/s)  ${row.perMin} asks/min`)
    return row
  }

  say(`What each costs (${T} s each, ${which}):`)
  await measure('no agents, no window')
  let w = await open()
  await measure('no agents, a window on Home')
  await launch(5)
  await measure('5 idle, a window on Home', { settle: 4000 })
  await launch(20)
  // (Once the server has had its first look at the new agents' logs.)
  await measure('20 idle, a window on Home', { settle: 10000 })
  await closeAll()
  await measure('20 idle, no window')
  const ws = []
  for (let i = 0; i < 3; i++) { const x = await open(); await show(x, agents[i]); ws.push(x) }
  const idleChats = await measure('20 idle, 3 windows on their chats', { settle: 6000 })
  ok(idleChats.logKBs != null && idleChats.logKBs < 64, `with nothing changing, the logs aren't read again: ${idleChats.logKBs} KB a second with 20 idle agents and 3 windows on their chats and tiles (limit 64)`, idleChats.top)
  ok(idleChats.server < 12, `and the server stays light (${idleChats.server}% of a core; limit 12)`, idleChats.top)
  for (let i = 0; i < 7; i++) await open()
  await measure('20 idle, 10 windows', { settle: 6000 })
  await closeAll()
  if (relay && chromium) {
    // A phone, paired through the relay stand-in, on Home and then on a chat.
    const pairing = (await kit.api('/relay/pair', {})).pairing
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
    await ctx.addInitScript(() => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); localStorage.setItem('cc-ai-setup', JSON.stringify({ computer: 'asked' })); localStorage.setItem('cc-appearance', JSON.stringify({ mode: 'light', theme: 'sky', text: 'm' })) } catch { /* no storage */ } })
    const p = await ctx.newPage()
    await p.goto(pairing.link, { waitUntil: 'commit' })
    await p.locator('#pair-go').click({ timeout: 20000 })
    const app = () => p.frames().find((f) => f !== p.mainFrame() && f.url().startsWith(relay.url))
    const there = await until(() => app()?.locator('.tabbar button').count(), 60000)
    if (there) {
      await measure('20 idle, a phone on Home (relay)', { settle: 4000 })
      await until(async () => { await app().evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })), agents[0]); return (await app().locator('.composer textarea').count()) > 0 }, 30000, 1000)
      await measure('20 idle, a phone on a chat (relay)', { settle: 4000 })
    } else ok(false, 'a phone pairs through the relay stand-in', p.url())
    await ctx.close().catch(() => {})
  } else skip('a phone through the relay', IS_WIN ? 'the relay stand-in on Windows' : "only Chromium's run measures it")

  // Two agents waiting on you beside twenty at work: their dots' pulse, in every window.
  const asking = []
  for (let i = 0; i < 2; i++) {
    const d = path.join(kit.home, 'code', `ask${i}`)
    fs.mkdirSync(d, { recursive: true })
    asking.push((await kit.api('/agents/launch', { kind: 'claude', cwd: d, label: `Asks ${i}`, newSpace: 'Work', prompt: 'ask npm run deploy' })).paneId)
  }
  loadIs({ stream: 20 })
  await until(async () => { const f = await kit.api('/fleet'); return f.counts?.blocked >= 2 && f.counts?.working >= 20 }, 30000)
  w = await open()
  const waiting = await measure('2 waiting on you, 20 at work: Home', { settle: 4000 })
  // Every animation that runs while something lasts (an agent waiting on you, one at work): only
  // moving and fading, which the GPU does on its own; and the dot of one waiting still breathes.
  const anims = await w.p.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').map((a) => ({ name: a.animationName || a.id || '', of: `${a.effect?.target?.className || ''}${a.effect?.pseudoElement || ''}`.slice(0, 60), props: [...new Set((a.effect?.getKeyframes?.() || []).flatMap((k) => Object.keys(k)).filter((p) => !['offset', 'computedOffset', 'easing', 'composite'].includes(p)))] })))
  const heavy = anims.filter((a) => a.props.some((p) => p !== 'opacity' && p !== 'transform'))
  ok(anims.length > 0 && !heavy.length, `every animation running moves or fades only (${anims.length} running)`, heavy.slice(0, 4))
  ok(anims.some((a) => /sdot-blocked/.test(a.of)), 'and the dot of an agent waiting on you still pulses', [...new Set(anims.map((a) => a.of))].slice(0, 6))
  if (chromium) ok(waiting.page < 6, `a window on Home with two agents waiting on you and twenty at work stays near idle (main thread ${waiting.page}% busy, ${waiting.styles} styles worked out a second; limit 6%)`, waiting)
  await closeAll()
  const tabOf = async (id) => (await kit.api('/fleet')).agents.find((a) => a.paneId === id)?.tabId
  for (const id of asking) { const t = await tabOf(id); if (t) await kit.api(`/tabs/${encodeURIComponent(t)}/close`, {}).catch(() => {}) }
  await until(async () => !(await kit.api('/fleet')).counts?.blocked, 15000)

  // One agent at work, its chat open: kept up to date, reading only what it adds to its log.
  loadIs({ stream: 1 })
  w = await open()
  await show(w, agents[0])
  const live = await w.p.locator('.chat .msg.assistant').last().innerText({ timeout: 15000 }).catch(() => '')
  const chat = await measure('1 at work, its chat open', { settle: 4000 })
  const later = await until(async () => { const t = await w.p.locator('.chat .msg.assistant').last().innerText().catch(() => ''); return t !== live && /^Step \d+/.test(t) && t }, 8000, 200)
  ok(!!later, 'the chat of an agent at work shows what it says as it says it', { before: live.slice(0, 60), after: later })
  // (What's read besides: its tile's last words, and its model for the chip, every 1.6 s while it
  // works: up to some 400 KB a second between them.)
  ok(chat.logKBs != null && chat.logKBs < 1000, `its log (${MB} MB, a page added each 0.7 s) is read on from where it stopped, not again whole: ${chat.logKBs} KB of logs read a second (limit 1,000; again whole for each addition was some 6,000)`, chat.top)

  await show(w, 'view:home')
  loadIs({ stream: 5 })
  await measure('5 at work, a window on Home', { settle: 4000 })
  loadIs({ stream: 20 })
  await measure('20 at work, a window on Home', { settle: 4000 })
  await show(w, 'view:map')
  await measure('20 at work, the Agent Map')
  await show(w, agents[0])
  await measure('20 at work, a chat')
  for (let i = 1; i < 3; i++) { const x = await open(); await show(x, agents[i]) }
  const chats = await measure('20 at work, 3 windows on their chats', { settle: 6000 })
  ok(chats.server < 30, `the server, twenty agents at work and three chats open: under 30% of a core (${chats.server}%)`, chats.top)
  await closeAll()
  await measure('20 at work, no window')
  loadIs({ stream: 0 })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, `perf-load${which === 'webkit' ? '-webkit' : ''}.json`), JSON.stringify({ seconds: T, browser: which, os: `${os.platform()} ${os.release()}`, cpus: os.cpus().length, rows }, null, 2))
  for (const w of pages) await w.ctx.close().catch(() => {})
  await b.close()
  kit.stop()
  relay?.stop()
}
process.exit(done().fail ? 1 : 0)
