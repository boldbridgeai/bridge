// A window showing another of your computers, left alone and come back to: live again by itself,
// never stale or hung until it's reloaded or Bridge AI restarted. Two Bridge AIs ("Studio",
// "Laptop"), each on its own relay (stand-ins/relay.mjs), linked; on Studio an agent 300 turns into
// its conversation (the stand-in Claude Code). Laptop's page for Studio (/m/<id>/, at its own port, as
// the desktop app opens it) in the browser named by BRIDGE_TEST_BROWSER, with that agent's chat open.
// After each thing that happens to a window while you're away, it's checked live within a limit: a
// request answered, a change on Studio (a new terminal there) and the agent's next answer shown, its
// chat back on its live stream (it fell back to asking for the whole conversation every 2 s for good,
// which through a relay took every connection the window has to that computer).
//   hidden a while; frozen (as a page in the background can be, Chromium); its link's connection dead
//   without a word (this Mac slept); the link connected again while its relay passed nothing on to it,
//   so the relay's word on Studio never came (it stayed connected to its relay with nothing on it
//   until Bridge AI restarted); Studio's relay out of reach 40 s; every connection dropped; Studio off
//   the network a while (the window says it can't reach Studio, and why, while it tries again);
//   Studio restarted.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startRelay, checks, until, browser, sleep, browserNotice, TEST, shot } from '../lib/harness.mjs'

const { ok, done } = checks('machine-window')
const { b, which } = await browser()
const say = (...a) => console.log(...a)
const relays = []
const kits = []
try {
  const ra = await startRelay('machine-window-studio')
  const rb = await startRelay('machine-window-laptop')
  relays.push(ra, rb)
  const kitWith = async (name, rel) => {
    const k = await startKit(`machine-window-${name.toLowerCase()}`, { env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(rel.relayFile)); return { BRIDGE_COMPUTER_NAME: name } } })
    kits.push(k)
    await k.api('/setup', { name: 'Tester' })
    return k
  }
  const studio = await kitWith('Studio', ra)
  const lap = await kitWith('Laptop', rb)
  ok(!!(await until(async () => (await studio.api('/relay')).online && (await lap.api('/relay')).online, 20000)), 'each is connected to its own relay')
  const ctl = (rel, what) => fetch(`${rel.url}/_test/${what}`, { method: what === 'state' ? 'GET' : 'POST' }).then((r) => r.json())
  // An agent on Studio, a long conversation in.
  studio.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  await studio.api('/agents/catalog')
  const dir = path.join(studio.home, 'code', 'billing')
  fs.mkdirSync(dir, { recursive: true })
  const agent = (await studio.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Billing', newSpace: 'Billing', prompt: 'busy 1 history 300' })).paneId
  let turn = 1
  const code = (await studio.api('/relay/pair', {})).pairing.code
  await lap.api('/machines', { link: `${ra.url} ${code}` })
  const st = await until(async () => (await lap.api('/machines')).machines.find((m) => m.name === 'Studio' && m.online), 30000, 300)
  ok(!!st, 'Laptop is linked to Studio')

  // Laptop's window for Studio. Each stream its page opens (EventSource) is noted, with the fleets that
  // came on them, and each request it makes.
  const ctx = await b.newContext({ viewport: { width: 1280, height: 820 } })
  await ctx.addInitScript(() => {
    try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })) } catch { /* no storage */ }
    window.__es = []
    window.__fleets = 0
    window.__asks = []
    const f = window.fetch.bind(window)
    window.fetch = (input, init) => { window.__asks.push({ t: performance.now(), u: String(typeof input === 'string' ? input : input?.url || input) }); return f(input, init) }
    const ES = window.EventSource
    if (ES) window.EventSource = class extends ES {
      constructor(u, o) { super(u, o); window.__es.push(this); this.addEventListener('fleet', () => { window.__fleets++ }); this.addEventListener('fd', () => { window.__fleets++ }) }
    }
  })
  const p = await ctx.newPage()
  const errors = []
  p.on('pageerror', (e) => { if (!browserNotice(e.message)) errors.push(e.message) })
  await p.goto(`${lap.url}/m/${st.id}/`)
  await p.waitForFunction(() => !!document.querySelector('.app'), null, { timeout: 30000 })
  ok(new URL(p.url()).port !== String(new URL(lap.url).port), 'Studio\'s window is at a port of its own on Laptop', p.url())
  const shownTurn = (n) => p.locator('.msg', { hasText: `Done with turn ${n}.` }).first().isVisible().catch(() => false)
  ok(!!(await until(async () => { await p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), agent); return shownTurn(1) }, 30000, 1000)), 'the agent\'s chat is open in it')

  const streams = () => p.evaluate(() => window.__es.filter((e) => e.readyState !== 2).map((e) => `${e.readyState} ${e.url.replace(location.origin, '').replace(/^\/m\/[^/]+/, '').split('?')[0]}`))
  // Live, each within ms of now: a request answered; a new terminal on Studio arriving in its fleet;
  // the agent's next answer in its chat; its chat on its live stream, not asked for whole and again.
  // answer: the agent answers in its chat (not after Studio restarts: a test's agents stop with it).
  const live = async (what, ms, { answer = true } = {}) => {
    const t0 = Date.now()
    const asked = await until(() => p.evaluate(async () => { const c = new AbortController(); const t = setTimeout(() => c.abort(), 4000); try { return (await fetch(`${location.pathname.match(/^\/m\/[^/]+/)[0]}/api/version?probe=${Math.random()}`, { signal: c.signal })).ok } catch { return false } finally { clearTimeout(t) } }).catch(() => false), ms, 500) ? Date.now() - t0 : null
    const before = await p.evaluate(() => window.__fleets).catch(() => -1)
    await studio.api('/agents/launch', { kind: 'shell', cwd: studio.home, label: `After: ${what.slice(0, 20)}`, newSpace: 'Shells' }).catch(() => {})
    const fleet = await until(() => p.evaluate((n) => window.__fleets > n, before).catch(() => false), Math.max(5000, ms - (Date.now() - t0)), 100) ? Date.now() - t0 : null
    let chat = 0
    if (answer) {
      turn++
      await studio.api(`/agents/${encodeURIComponent(agent)}/prompt`, { text: `Round ${turn}` }).catch(() => {})
      chat = await until(() => shownTurn(turn), Math.max(5000, ms - (Date.now() - t0)), 200) ? Date.now() - t0 : null
    } else await until(async () => (await streams().catch(() => [])).some((x) => /^1 .*\/transcript\/live$/.test(x)), Math.max(5000, ms - (Date.now() - t0)), 300)
    const s = await streams().catch(() => [])
    await sleep(6000)
    const whole = await p.evaluate(() => window.__asks.filter((a) => a.t > performance.now() - 6000 && /\/transcript(\?|$)/.test(a.u)).length).catch(() => -1)
    say(`  ${what}: a request answered after ${asked} ms, Studio's change in ${fleet} ms, the agent's answer in ${chat} ms; its whole chat asked ${whole} times in 6 s; streams open: ${JSON.stringify(s)}`)
    ok(asked != null && fleet != null && chat != null, `${what}: live again within ${ms / 1000} s (a request answered, Studio's change shown, the agent's answer in its chat)`, { asked, fleet, chat })
    ok(whole === 0 && s.some((x) => x === '1 /api/agents/' + encodeURIComponent(agent) + '/transcript/live'), `${what}: its chat on its live stream again, not asked for whole again and again`, { whole, streams: s })
  }
  await live('opened', 15000)

  // ---------- what happens to a window while you're away ----------
  const setHidden = (on) => p.evaluate((on) => { Object.defineProperty(document, 'visibilityState', { value: on ? 'hidden' : 'visible', configurable: true }); Object.defineProperty(document, 'hidden', { value: on, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) }, on)
  await setHidden(true); await sleep(20000); await setHidden(false)
  await live('hidden 20 s, then shown', 15000)
  if (which === 'chromium') {
    const cdp = await ctx.newCDPSession(p)
    await cdp.send('Page.setWebLifecycleState', { state: 'frozen' })
    for (let i = 0; i < 3; i++) { await studio.api('/agents/launch', { kind: 'shell', cwd: studio.home, label: `While frozen ${i}`, newSpace: 'Shells' }).catch(() => {}); await sleep(5000) }
    await sleep(15000)
    await cdp.send('Page.setWebLifecycleState', { state: 'active' })
    await live('frozen 30 s (as a page in the background can be), then back', 15000)
  }
  await ctl(ra, 'silence'); await sleep(5000)
  await live('its link\'s connection dead without a word (this Mac slept)', 30000)
  // The link connects again while its relay passes nothing on to it (Studio's own connection as it
  // was), so the relay's first word, whether Studio is connected, never comes: it stayed connected
  // to its relay with nothing on it, until Bridge AI restarted.
  await ctl(ra, 'freeze?who=phones'); await ctl(ra, 'drop?who=phones'); await sleep(6000); await ctl(ra, 'thaw')
  await live('its link connected again while its relay passed nothing on (its first word lost)', 30000)
  // Studio's relay out of reach: connections stay open, nothing gets through. A request made then
  // (the window's own) has the link start over meanwhile, and connect again while nothing gets through.
  await ctl(ra, 'freeze')
  await p.evaluate(() => fetch(`${location.pathname.match(/^\/m\/[^/]+/)[0]}/api/version`).catch(() => {})).catch(() => {})
  await sleep(40000)
  await ctl(ra, 'thaw')
  await live('Studio\'s relay out of reach 40 s, then back', 45000)
  await ctl(ra, 'drop'); await sleep(3000)
  await live('every connection to the relay dropped (a network that changed)', 30000)
  // Studio off the network: the window says it can't reach Studio, and why, while it tries again.
  await ctl(ra, 'away')
  const note = p.locator('.away-note')
  const first = await note.waitFor({ timeout: 40000 }).then(() => note.innerText(), () => '')
  // At first it's being asked whether it's still there; then why, as this computer has it.
  const said = await until(async () => { const x = await note.innerText().catch(() => ''); return /Checking the connection/.test(x) ? null : x }, 40000, 500) || await note.innerText().catch(() => '')
  say(`  Studio away: "${first}", then "${said}"`)
  ok(/^Can't reach Studio just now\. Trying again…/.test(first), 'Studio off the network: the window says it can\'t reach Studio just now, while it tries again', first)
  ok(/^Can't reach Studio just now\. Trying again… \S/.test(said) && !/Checking the connection/.test(said), 'and why, as this computer has it', said)
  await shot(p, `${which === 'webkit' ? 'webkit-' : ''}machine-window-away`)
  await sleep(10000)
  await ctl(ra, 'back')
  await live('Studio off the network a while, then back', 45000)
  ok(!!(await until(async () => !(await note.count()), 15000, 200)), 'and once it\'s back, the window says nothing more about it')
  await studio.restart()
  await live('Studio restarted', 45000, { answer: false })
  ok(!errors.length, 'no page errors', errors.slice(0, 3))
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  for (const k of kits) console.log(k.log().slice(-2500))
} finally {
  for (const k of kits) k.stop()
  for (const r of relays) r.stop()
  await b.close().catch(() => {})
}
process.exit(done().fail ? 1 : 0)
