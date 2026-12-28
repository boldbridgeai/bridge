// A live link gone quiet with neither end told (the computer slept, a phone changed networks): the
// page held it open and waited for good, so Chat, the agents and what's queued stayed as they were
// until a reload. In the browser named by BRIDGE_TEST_BROWSER, through a proxy that stops passing on
// what comes for every connection open at that moment, new ones working as before:
//   what's said meanwhile shows in Chat by itself, on a phone and a desktop, with no reload;
//   the agents' states follow too;
//   a look whose answer never comes is asked again (it was joined by every one after it, for good);
//   and a link that's only idle is left alone.
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import { startKit, checks, until, sleep, browser, page, noServiceWorker, TEST } from '../lib/harness.mjs'

const BEAT = 2000
const { ok, done } = checks('quiet-links')
const kit = await startKit('quiet-links', { env: () => ({ BRIDGE_BEAT_MS: String(BEAT) }) })
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const { b } = await browser()

const to = new URL(kit.url)
const conns = new Set()
const opened = { live: 0, events: 0 }
const proxy = net.createServer((c) => {
  const up = net.connect(Number(to.port), to.hostname)
  const x = { quiet: false, c, up }
  conns.add(x)
  c.on('data', (d) => {
    if (x.quiet) return
    const s = d.toString('latin1')
    if (/^GET [^ ]*\/transcript\/live/m.test(s)) opened.live++
    if (/^GET [^ ]*\/api\/events/m.test(s)) opened.events++
    up.write(d)
  })
  up.on('data', (d) => { if (!x.quiet) c.write(d) })
  const end = () => { conns.delete(x); c.destroy(); up.destroy() }
  for (const s of [c, up]) { s.on('error', end); s.on('close', () => { if (!x.quiet) end() }) }
})
await new Promise((r) => proxy.listen(0, '127.0.0.1', r))
const through = `http://${to.hostname}:${proxy.address().port}/`
const hush = () => { for (const x of conns) x.quiet = true; return conns.size }

const agentOf = async (id) => ((await kit.api('/fleet')).agents || []).find((a) => a.paneId === id)
const free = (id) => until(async () => ['done', 'idle'].includes((await agentOf(id))?.status), 40000, 300)
const says = (p, text) => p.locator('.chat .msg.user .msg-text', { hasText: text }).count()

try {
  await kit.api('/setup', { name: 'Tester' })
  await until(async () => (await kit.api('/agents/catalog')).some((a) => a.kind === 'claude' && a.installed), 20000, 300)
  const dir = path.join(kit.home, 'shop')
  fs.mkdirSync(dir, { recursive: true })
  const ag = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Shop', newSpace: 'Shop', prompt: 'busy 1' })
  ok(!!(await free(ag.paneId)), 'the stand-in agent is ready', await agentOf(ag.paneId))

  for (const phone of [true, false]) {
    const on = phone ? 'phone' : 'desktop'
    const { p, ctx, errors } = await page(b, through, { phone, mode: 'light', before: (c) => noServiceWorker(c) })
    await p.locator(phone ? '.tabbar button' : '.rail-nav-btn').first().waitFor({ timeout: 20000 })
    await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })), ag.paneId)
    await p.locator('.composer textarea').waitFor({ timeout: 20000 })
    await kit.api(`/agents/${encodeURIComponent(ag.paneId)}/prompt`, { text: `Before it went quiet, ${on}` })
    ok(!!(await until(async () => (await says(p, `Before it went quiet, ${on}`)) > 0, 15000, 100)), `${on}: Chat shows what's said while the link works`)
    await free(ag.paneId)

    // Only idle: nothing to say but that it's there, so the streams stay the same ones.
    const was = { ...opened }
    await sleep(BEAT * 3)
    ok(opened.live === was.live && opened.events === was.events, `${on}: a link that's only idle is left as it is`, { was, now: { ...opened } })

    const n = hush()
    const t0 = Date.now()
    await kit.api(`/agents/${encodeURIComponent(ag.paneId)}/prompt`, { text: `Said while it was quiet, ${on}` })
    const back = await until(async () => (await says(p, `Said while it was quiet, ${on}`)) > 0, 15000, 100)
    ok(!!back, `${on}: the link gone quiet, what's said meanwhile shows by itself (${Date.now() - t0} ms)`, { quiet: n, opened })
    ok(!!(await until(() => opened.live > was.live && opened.events > was.events, BEAT * 6, 100)), `${on}: both its streams were opened again`, { was, now: { ...opened } })
    await free(ag.paneId)
    ok(errors.length === 0, `${on}: no page errors`, errors)
    await ctx.close()
  }

  // One look at /previews never answered: asked again without it.
  {
    const seen = []
    const { p, ctx } = await page(b, kit.url, { mode: 'light', before: async (c) => {
      await noServiceWorker(c)
      await c.route(/\/api\/previews(\?|$)/, (r) => { seen.push(Date.now()); return seen.length === 1 ? null : r.continue() })
    } })
    await p.locator('.rail-nav-btn').first().waitFor({ timeout: 20000 })
    // (Asked for by the Agents board, which shows under an agent, one line until it's opened.)
    await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })), ag.paneId)
    await p.locator('.board.is-min button[aria-label="Restore pane"]').click({ timeout: 10000 })
    ok(!!(await until(() => seen.length >= 1, 15000, 100)), 'a look is asked for, its answer never coming')
    ok(!!(await until(() => seen.length >= 2, 40000, 200)), 'and it\'s asked again by itself', seen.map((x) => x - seen[0]))
    await ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  await b.close()
  for (const x of conns) { x.c.destroy(); x.up.destroy() }
  proxy.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
