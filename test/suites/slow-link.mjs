// Bridge AI on a phone over a slow link (a mobile network far away, a hotel's): through the relay
// (stand-ins/relay.mjs) with 250 ms each way between the phone and the relay and 25 between the relay
// and the computer (550 ms there and back), 2 Mbit/s, and 1 in 100 of the phone's messages lost and
// sent again. How long each thing you do there takes, from the tap to what you see, each against a
// limit well above what it takes and below what it used to:
//   the first open, once paired, and opened again: Bridge AI's first screen with its answers;
//   opening an agent: its chat; to its Terminal and back to Chat;
//   typing in its terminal: each key back on the screen;
//   a chat message: on the screen at once, then with the agent;
//   Needs You: an answer leaves the list, and the agent has it;
//   during a big download: a request still answered about as quickly.
// And how much goes over the link while you only look (at an agent's chat, at its terminal): the
// requests a minute and the bytes.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startRelay, checks, until, browser, sleep, shot, TEST, browserNotice } from '../lib/harness.mjs'

const { ok, done } = checks('slow-link')
const NET = { ms: 250, host: 25, kbps: 2000, loss: 1 }
const RTT = 2 * (NET.ms + NET.host)
const say = (...a) => console.log(...a)
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
// Each limit, and what it was measured at (said in the log for the table in the pull request).
const took = {}
const timed = (what, ms) => { took[what] = ms; say(`  ${what}: ${ms == null ? 'never' : `${ms} ms`}`); return ms }
const s = (ms) => (ms == null ? 'never' : `${(ms / 1000).toFixed(2)} s`)

let kit = null
let relay = null
try {
  relay = await startRelay('slow-link')
  // The phone has said yes to what's typed going on to Anthropic (Claude Code) already (ai-consent tests the asking).
  kit = await startKit('slow-link', { config: { aiConsent: { anthropic: { name: 'Anthropic', at: new Date().toISOString(), device: 'Phone', via: 'Claude Code' } } }, env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile)); return {} } })
  kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  ok(!!(await until(async () => (await kit.api('/relay')).online, 20000)), 'Bridge AI connects to its relay')
  const test = (what, q = '') => fetch(`${relay.url}/_test/${what}${q}`, { method: what === 'state' ? 'GET' : 'POST' }).then((r) => r.json())
  // An agent that takes messages (each a turn of a second), its first turn done.
  const dir = path.join(kit.home, 'code', 'billing')
  fs.mkdirSync(dir, { recursive: true })
  // A conversation that has gone on a while (300 turns), as an agent's does.
  const agent = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Billing', newSpace: 'Billing', prompt: 'busy 1 history 300' })
  const pane = agent.paneId
  const got = () => { try { return fs.readFileSync(path.join(kit.home, 'claude-got.log'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
  const turn = (n) => until(async () => new RegExp(`Done with turn ${n}\\.`).test((await kit.api(`/agents/${encodeURIComponent(pane)}/screen?lines=30`)).ansi || ''), 20000, 200)
  await turn(1)
  const chatKB = Math.round(JSON.stringify(await kit.api(`/agents/${encodeURIComponent(pane)}/transcript`)).length / 1024)
  say(`  its chat: ${chatKB} KB`)

  const pairing = (await kit.api('/relay/pair', {})).pairing
  await test('net', `?ms=${NET.ms}&host=${NET.host}&kbps=${NET.kbps}&loss=${NET.loss}`)

  // A phone. Each request the app makes is noted in its frame (what it asked, when), and each stream
  // it opens, for how chatty it is while you only look.
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2 })
  await ctx.addInitScript(() => {
    try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); localStorage.setItem('cc-appearance', JSON.stringify({ mode: 'light', theme: 'sky', text: 'm' })); localStorage.setItem('cc-term-dom', 'true') } catch { /* no storage */ }
    if (window === window.top) return
    const asks = window.__asks = []
    const f = window.fetch.bind(window)
    window.fetch = (input, init) => { asks.push({ t: performance.now(), u: String(typeof input === 'string' ? input : input?.url || input), m: init?.method || 'GET' }); return f(input, init) }
    const ES = window.EventSource
    if (ES) window.EventSource = class extends ES { constructor(u, o) { super(u, o); asks.push({ t: performance.now(), u: String(u), m: 'stream' }) } }
  })
  const errors = []
  let p = null
  const open = async (url) => {
    p = await ctx.newPage()
    p.on('pageerror', (e) => { if (!browserNotice(e.message)) errors.push(e.message) })
    await p.goto(url, { waitUntil: 'commit' })
  }
  const app = () => p.frames().find((f) => f !== p.mainFrame() && f.url().startsWith(relay.url))
  // Bridge AI's first screen, with its answers (the settings and your agents), in ms from `from` (the
  // page's own clock), measured in the browser.
  const firstScreen = async (from) => {
    const at = await until(() => app()?.evaluate(() => {
      const r = performance.getEntriesByType('resource')
      const e = (u) => r.find((x) => x.name === location.origin + u)
      const t = Math.max(e('/api/config')?.responseEnd, e('/api/fleet')?.responseEnd)
      return Number.isFinite(t) && document.querySelector('.tabbar button') ? performance.timeOrigin + t : null
    }).catch(() => null), 60000, 50)
    return at ? Math.round(at - from) : null
  }

  // ---------- the first open, and opened again ----------
  await open(pairing.link)
  await p.locator('#pair-go').waitFor({ timeout: 20000 })
  await p.evaluate(() => document.getElementById('pair-go').addEventListener('click', () => { window.__tapped = performance.timeOrigin + performance.now() }, { capture: true, once: true }))
  await test('count')
  await p.locator('#pair-go').click()
  const first = timed('first open, from the tap', await firstScreen(await p.evaluate(() => window.__tapped)))
  const firstBytes = (await test('state')).sent.downBytes
  say(`  first open: ${Math.round(firstBytes / 1024)} KB over the link`)
  if (process.env.SLOW_LINK_DEBUG) say(JSON.stringify(await app().evaluate(() => performance.getEntriesByType('resource').map((x) => [x.name.replace(location.origin, '').slice(0, 60), Math.round(x.startTime), Math.round(x.responseEnd), x.decodedBodySize]))))
  ok(first != null && first < 16000, `paired and opened: Bridge AI's first screen with its answers ${s(first)} after the tap (limit 16 s)`, first)
  await sleep(4000) // what it reads in once it's open
  await p.close()
  await open(`${relay.url}/`)
  const again = timed('opened again', await firstScreen(await p.evaluate(() => performance.timeOrigin)))
  ok(again != null && again < 12000, `opened again: its first screen in ${s(again)} (limit 12 s)`, again)
  await app().locator('.tabbar button').first().waitFor({ timeout: 20000 })
  await sleep(3000)

  // ---------- opening an agent, its tabs ----------
  const view = () => app()
  const chatShows = (text) => view().locator('.msg', { hasText: text }).first()
  let t0 = Date.now()
  await view().evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), pane)
  const opened = timed('open an agent: its chat', await chatShows('Done with turn').waitFor({ timeout: 30000 }).then(() => Date.now() - t0, () => null))
  ok(opened != null && opened < 6000, `opening an agent: its chat in ${s(opened)} (limit 6 s)`, opened)
  await sleep(1500)
  const tab = (name) => view().locator('[role="tab"]', { hasText: name }).first()
  const rows = () => view().locator('.term-wrap:not([hidden]) .xterm-rows').first()
  t0 = Date.now()
  await tab('Terminal').click()
  const toTerm = timed('to its Terminal', await until(async () => /auto mode on/.test(await rows().innerText().catch(() => '')), 30000, 20) ? Date.now() - t0 : null)
  ok(toTerm != null && toTerm < 5000, `to its Terminal: the agent's screen in ${s(toTerm)} (limit 5 s)`, toTerm)
  await sleep(1500)
  t0 = Date.now()
  await tab('Chat').click()
  const toChat = timed('back to Chat', await chatShows('Done with turn').waitFor({ timeout: 30000 }).then(() => Date.now() - t0, () => null))
  ok(toChat != null && toChat < 3000, `back to Chat: its messages in ${s(toChat)} (limit 3 s)`, toChat)

  // ---------- how much goes over the link while you only look ----------
  const quietly = async (where, ms = 30000) => {
    await sleep(3000)
    const from = await view().evaluate(() => window.__asks.length)
    await test('count')
    await sleep(ms)
    const st = (await test('state')).sent
    const asks = await view().evaluate((n) => window.__asks.slice(n).map((a) => `${a.m} ${a.u.replace(location.origin, '').split('?')[0]}`), from)
    const per = 60000 / ms
    const by = {}
    for (const a of asks) by[a] = (by[a] || 0) + 1
    const out = { asks: Math.round(asks.length * per), down: Math.round((st.downBytes * per) / 1024), up: Math.round((st.upBytes * per) / 1024), messages: Math.round((st.up + st.down) * per) }
    say(`  looking at ${where}: ${out.asks} requests a minute, ${out.down} KB down and ${out.up} KB up a minute, ${out.messages} messages`, JSON.stringify(by))
    took[`looking at ${where}`] = out
    return out
  }
  const atChat = await quietly('its chat')
  ok(atChat.down < 200, `looking at an agent's chat: ${atChat.down} KB a minute comes over the link (limit 200), ${atChat.asks} requests`, atChat)

  // ---------- a chat message ----------
  const box = view().locator('.composer textarea').first()
  await box.fill('Check the retry on the webhook')
  t0 = Date.now()
  await box.press('Enter')
  const shown = await chatShows('Check the retry on the webhook').waitFor({ timeout: 10000 }).then(() => Date.now() - t0, () => null)
  const [withIt, sent] = await Promise.all([
    until(() => got().some((g) => g.text === 'Check the retry on the webhook'), 20000, 10).then((y) => (y ? Date.now() - t0 : null)),
    until(async () => !(await view().locator('.msg.user.pending', { hasText: 'Check the retry on the webhook' }).count()), 20000, 20).then((y) => (y ? Date.now() - t0 : null)),
  ])
  timed('a chat message: on the screen', shown)
  timed('a chat message: with the agent', withIt)
  timed('a chat message: in the chat as sent', sent)
  ok(shown != null && shown < 300, `a chat message is on the screen ${shown} ms after Enter (limit 300 ms)`, shown)
  ok(withIt != null && withIt < 3000, `and with the agent in ${s(withIt)} (limit 3 s)`, withIt)
  ok(sent != null && sent < 5000, `and in its chat as sent in ${s(sent)} (limit 5 s)`, sent)
  await chatShows('Done with turn 2').waitFor({ timeout: 20000 }).catch(() => {})

  // ---------- the agent at work, its chat open ----------
  // Three turns, each a few writes to its conversation: what comes over the link for them.
  await sleep(2000)
  await test('count')
  for (let n = 3; n <= 5; n++) {
    await kit.api(`/agents/${encodeURIComponent(pane)}/prompt`, { text: `Round ${n}: check the refunds too` })
    await turn(n)
  }
  const shownAll = await chatShows('Done with turn 5').waitFor({ timeout: 20000 }).then(() => true, () => false)
  const working = (await test('state')).sent
  const workKB = Math.round(working.downBytes / 1024)
  took['the agent at work, its chat open: KB for three turns'] = workKB
  say(`  the agent at work (three turns), its chat open: ${workKB} KB down, ${working.down} messages`)
  ok(shownAll && workKB < 150, `an agent at work with its chat open (${chatKB} KB of it): three turns bring ${workKB} KB over the link (limit 150), each on the phone`, { workKB, shownAll })

  // ---------- typing in its terminal ----------
  await tab('Terminal').click()
  await until(async () => /auto mode on/.test(await rows().innerText().catch(() => '')), 20000, 50)
  await sleep(1500)
  await view().locator('.term-wrap:not([hidden]) .xterm-screen').first().click()
  const screenKB = Math.round(((await kit.api(`/agents/${encodeURIComponent(pane)}/screen?lines=1500`)).ansi || '').length / 1024)
  const keys = []
  let typed = ''
  await test('count')
  for (const ch of 'bridge') {
    typed += ch
    const t = Date.now()
    await p.keyboard.press(ch)
    keys.push(await until(async () => (await rows().innerText().catch(() => '')).includes(`❯ ${typed}`), 8000, 10) ? Date.now() - t : null)
    await sleep(150)
  }
  await sleep(2500) // its quick reads after the last key
  const perKey = Math.round((await test('state')).sent.downBytes / 1024 / keys.length)
  const slowest = keys.every((x) => x != null) ? Math.max(...keys) : null
  took['typing in its terminal (each key)'] = keys
  took['typing in its terminal: KB a key'] = perKey
  say('  typing in its terminal, each key back on the screen (ms):', keys, `${perKey} KB a key over the link, its screen ${screenKB} KB`)
  ok(slowest != null && slowest < 2500, `typing in an agent's terminal: each key back on the screen in ${s(slowest)} at most (limit 2.5 s)`, keys)
  ok(perKey < 12, `and each key brings ${perKey} KB over the link, of a screen of ${screenKB} KB (limit 12 KB)`, { perKey, screenKB })
  const atTerm = await quietly('its terminal')
  ok(atTerm.down < 400, `looking at an agent's terminal: ${atTerm.down} KB a minute comes over the link (limit 400), ${atTerm.asks} requests`, atTerm)
  for (let i = 0; i < 6; i++) await p.keyboard.press('Backspace')
  await tab('Chat').click()

  // ---------- Needs You ----------
  const asker = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Deploy', newSpace: 'Billing', prompt: 'ask npm run deploy' })
  const answers = () => { try { return fs.readFileSync(path.join(kit.home, 'claude-answers.log'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
  await until(async () => (await kit.api('/needs-you')).items.some((i) => i.paneId === asker.paneId && i.type === 'permission'), 30000, 300)
  await view().evaluate(() => window.dispatchEvent(new CustomEvent('bridge-needs-you', { detail: {} })))
  const item = view().locator('.ny-panel .ny-item', { hasText: 'npm run deploy' }).first()
  await item.waitFor({ timeout: 30000 })
  t0 = Date.now()
  await item.locator('.ny-acts button', { hasText: /^Yes$/ }).click()
  // The question off the screen (its answer said to be on its way, or it's gone), then the agent has
  // it, then it's off the list.
  const asked = () => view().locator('.ny-panel .ny-item.t-permission .ny-about', { hasText: 'npm run deploy' }).count()
  const when = async (fn, step) => ((await until(fn, 20000, step)) ? Date.now() - t0 : null)
  const [shownAnswered, answered, left] = await Promise.all([
    when(async () => !(await asked()), 10),
    when(() => answers().some((x) => x.key === '1'), 10),
    when(async () => !(await view().locator('.ny-panel .ny-item.t-permission', { hasText: 'Deploy' }).count()), 20),
  ])
  timed('Needs You: the answer on the screen', shownAnswered)
  timed('Needs You: the agent has it', answered)
  timed('Needs You: off the list', left)
  ok(shownAnswered != null && shownAnswered < 300, `Needs You: Yes, and the question gives way to its answer on its way ${shownAnswered} ms after the tap (limit 300 ms)`, shownAnswered)
  ok(answered != null && answered < 3000, `the agent has it in ${s(answered)} (limit 3 s)`, answered)
  ok(left != null && left < 4000, `and it's off the list in ${s(left)} (limit 4 s)`, left)
  await shot(p, `${tag}slow-link`)

  // ---------- during a big download ----------
  const big = path.join(dir, 'big.bin')
  fs.closeSync(fs.openSync(big, 'w'))
  fs.truncateSync(big, 200 * 1024 * 1024)
  const asksNow = () => view().evaluate(async () => { const t = []; for (let i = 0; i < 4; i++) { const c = new AbortController(); const tm = setTimeout(() => c.abort(), 15000); const t0 = performance.now(); try { await (await fetch(`/api/version?n=${Math.random()}`, { signal: c.signal })).arrayBuffer(); t.push(performance.now() - t0) } catch { t.push(15000) } clearTimeout(tm) } return t.map(Math.round) })
  const avg = (l) => Math.round(l.reduce((a, x) => a + x, 0) / l.length)
  const quiet = avg(await asksNow())
  await view().evaluate((u) => { window.__got = 0; window.__dl = new AbortController(); window.__t0 = performance.now(); fetch(u, { signal: window.__dl.signal }).then(async (r) => { const rd = r.body.getReader(); for (;;) { const y = await rd.read(); if (y.done) break; window.__got += y.value.byteLength } }).catch(() => {}) }, `/api/agents/${encodeURIComponent(pane)}/raw?path=big.bin`)
  await sleep(6000)
  const busy = avg(await asksNow())
  const rate = await view().evaluate(() => { const r = (window.__got * 8) / (performance.now() - window.__t0) / 1000; window.__dl.abort(); return Math.round(r * 100) / 100 })
  timed('a request, during a big download', busy)
  say(`  a request: ${quiet} ms; during a download (${rate} Mbit/s): ${busy} ms`)
  ok(busy < quiet + 2000, `during a big download, a request is answered in ${s(busy)} (${s(quiet)} without it; limit 2 s more)`, { quiet, busy })
  ok(rate > 1.2, `and the download goes at ${rate} Mbit/s of the 2 there are (limit 1.2)`, rate)

  ok(!errors.length, 'no page errors', errors.slice(0, 3))
  say('slow-link measured:', JSON.stringify(took))
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  if (kit) console.log(kit.log().slice(-2000))
} finally {
  kit?.stop()
  relay?.stop()
  await b.close().catch(() => {})
}
process.exit(done().fail ? 1 : 0)
