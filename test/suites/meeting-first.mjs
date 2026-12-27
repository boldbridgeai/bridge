// What would cut a meeting short asks first: an update, a reload, a quit, a restart, or its window
// closed while it records, in the browser named by BRIDGE_TEST_BROWSER.
//   The server (updates.js, index.js): an update pressed while a meeting records to this computer,
//   from here or a phone, isn't started: it says which meeting. Asked to wait, it goes in once the
//   meeting has ended (the desktop app asks as for one by itself, held back for unsaved work but not
//   for you being there; with no app open, the server on its own), or not at all after Don't update
//   then. Asked for now, the meeting is stopped as Stop does, and only once the update can start.
//   The desktop app (desktop/meethold.js, its dialog stood in for): Reload, Quit, Restart and closing
//   a window ask with keeping it or waiting as what Return does.
//   The page: Update now in the top bar, from the window that records and from another showing the
//   same computer; Reload in the line that says the computer was updated, on a phone; the browser's
//   own reload, where the browser asks. (Chromium's fake mic; in WebKit a tone stands in for one.)
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { createRequire } from 'node:module'
import { startKit, checks, until, sleep, browser, page, shot, freePort, changeAnswer, noServiceWorker, phoneFaults, ROOT } from '../lib/harness.mjs'

const { ok, done } = checks('meeting-first')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const same = (a, x) => JSON.stringify(a) === JSON.stringify(x)
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const kits = []
const rel = { tag_name: 'v99.0.0', html_url: 'https://github.com/boldbridgeai/bridge/releases/tag/v99.0.0', body: '- **Quieter notes**: less to read.\n', published_at: new Date(Date.now() - 30 * 3600e3).toISOString(), prerelease: false }
const gh = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(rel)) })
const port = await freePort()
await new Promise((r) => gh.listen(port, '127.0.0.1', r))
const start = async (name, env = {}) => {
  const k = await startKit(`meeting-first-${name}`, { env: { BRIDGE_RELEASES_API: `http://127.0.0.1:${port}/repos/boldbridgeai/bridge/releases/latest`, BRIDGE_INSTALL_HOW: 'app', BRIDGE_MACHINE: JSON.stringify({ platform: 'darwin', arch: 'arm64', os: '14.6', docker: false }), ...env } })
  kits.push(k)
  await k.api('/setup', { name: 'Tester' })
  await k.api('/settings', { meetings: { autoSummary: false } }, 'PATCH')
  await k.api('/updates?refresh=1')
  k.installs = () => { try { return fs.readFileSync(path.join(k.bin, 'installs.log'), 'utf8').split('\n').filter((l) => /v99\.0\.0\/install\.(sh|ps1)/.test(l)).length } catch { return 0 } }
  k.post = async (body) => { const r = await fetch(`${k.url}/api/updates/install`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) } }
  k.meeting = (id) => k.api(`/meetings/${id}`)
  k.auto = (why) => k.api('/updates/auto', why ? { why } : undefined)
  k.stopped = (id) => until(async () => { const m = await k.meeting(id); return m.status === 'done' && m }, 15000, 200)
  return k
}
// WebKit in the tests has no microphone: a tone stands in for one.
const toneMic = () => {
  if (!window.MediaDevices) return
  MediaDevices.prototype.getUserMedia = async () => { const ac = new AudioContext(); const o = ac.createOscillator(); const d = ac.createMediaStreamDestination(); o.connect(d); o.start(); return d.stream }
}
const mic = (more) => async (c) => { if (which === 'webkit') await c.addInitScript(toneMic); await more?.(c) }

try {
  // ---------- The server ----------
  const k = await start('app')
  await part('an update while a meeting records', async () => {
    const m = await k.api('/meetings', { title: 'Weekly sync', call: false })
    let r = await k.post({})
    ok(r.status === 409 && r.code === 'recording' && same(r.meeting, { id: m.id, title: 'Weekly sync' }) && k.installs() === 0, 'Update now while a meeting records: not started, and says which meeting', r)
    ok((await k.meeting(m.id)).status === 'recording', 'and the meeting records on')
    await k.api(`/meetings/${m.id}/pause`, {})
    r = await k.post({})
    ok(r.code === 'recording', 'paused: asked about too', r)
    await k.api(`/meetings/${m.id}/resume`, {})
    // Until it ends.
    r = await k.post({ meeting: 'wait' })
    let u = await k.api('/updates')
    ok(r.waiting === true && r.started === false && u.after?.title === 'Weekly sync', 'asked to wait: it says it waits, and for which meeting', { r, after: u.after })
    let v = await k.auto(['here', 'battery'])
    ok(v.release === true && same(v.why, ['meeting']) && same(v.desktop.why, []) && v.ready === false, 'the desktop app asks: the meeting is what it waits for, not you being there', v)
    r = await k.post({ auto: true })
    ok(r.started === false && k.installs() === 0, 'and it doesn\'t start while the meeting goes on', r)
    await k.api(`/meetings/${m.id}/stop`, {})
    await k.stopped(m.id)
    await until(async () => same((await k.auto()).why, []), 10000, 200)
    v = await k.auto(['here', 'studio'])
    r = await k.post({ auto: true })
    ok(v.ready === false && same(v.desktop.why, ['studio']) && r.started === false && k.installs() === 0, 'ended, with a document not saved in one of its windows: not yet', { v, r })
    v = await k.auto(['here'])
    r = await k.post({ auto: true })
    ok(v.ready === true && r.started === true && !!(await until(() => k.installs() === 1, 8000)) && (await k.api('/updates')).after === null, 'ended and nothing unsaved: it goes in, with you still there', { v, r, installs: k.installs() })
  })
  await part('now, and not at all', async () => {
    const m = await k.api('/meetings', { title: 'Design review', call: false })
    await k.post({ meeting: 'wait' })
    await k.api('/updates/after-meeting', undefined, 'DELETE')
    ok((await k.api('/updates')).after === null, 'Don\'t update then: it isn\'t waiting any more')
    rel.body += '\n<!-- rollout: 0 -->\n'
    let r = await k.post({ meeting: 'now' })
    ok(r.status >= 400 && !r.started && (await k.meeting(m.id)).status === 'recording', 'now, but the update can\'t start (its release paused meanwhile): the meeting isn\'t stopped for nothing', r)
    rel.body = rel.body.replace(/\n<!-- rollout.*\n/, '')
    const n = k.installs()
    r = await k.post({ meeting: 'now' })
    const x = await k.stopped(m.id)
    ok(r.started === true && !!x && !!x.endedAt && !x.interrupted && !!(await until(() => k.installs() === n + 1, 8000)), 'now: the meeting is stopped as Stop does, not cut short, and the update starts', { r, x: x && { status: x.status, interrupted: x.interrupted } })
    r = await k.post({})
    ok(r.started === true, 'with no meeting recording: Update now starts at once, as before', r)
  })
  await part('with no desktop app open', async () => {
    const own = await start('server', { BRIDGE_AFTER_MEETING_MS: '400' })
    const m = await own.api('/meetings', { title: 'Phone call', call: false })
    await own.post({ meeting: 'wait' })
    await sleep(2000)
    ok(own.installs() === 0, 'waiting with no app open: nothing while the meeting records')
    await own.api(`/meetings/${m.id}/stop`, {})
    ok(!!(await until(() => own.installs() === 1, 15000)), 'ended: the server starts it by itself')
  })

  // ---------- The desktop app's own question ----------
  await part('the desktop app', async () => {
    const hold = createRequire(import.meta.url)(path.join(ROOT, 'desktop', 'meethold.js'))
    let now = null, answer = null
    const asked = [], did = []
    const desk = hold.create({ every: 50, look: async () => now, stop: async (m) => { did.push(`stop ${m.title}`); now = null }, box: async (o) => { asked.push(o); return { response: await answer(o) } } })
    ok(await desk.first('reload', () => did.push('reload')) === true && same(did.splice(0), ['reload']) && !asked.length, 'nothing recording: Reload reloads, nothing asked')
    now = { title: 'Weekly sync' }
    answer = (o) => o.defaultId
    ok(await desk.first('reload', () => did.push('reload')) === false && !did.length && !!now, 'recording, Return on Reload: it records on')
    const o = asked[0]
    ok(o.message === 'A meeting is recording' && /"Weekly sync" is still recording\. Reloading stops the recording\. Everything recorded so far is kept\./.test(o.detail) && same(o.buttons, ['Keep Recording', 'Stop and Reload']) && o.cancelId === 0, 'it says which meeting, what happens, and that it\'s kept', o)
    answer = (x) => x.buttons.indexOf('Stop and Quit')
    ok(await desk.first('quit', () => did.push('quit')) === true && same(did.splice(0), ['stop Weekly sync', 'quit']), 'Stop and Quit: the meeting is stopped first, then it quits')
    now = { title: 'Weekly sync' }
    answer = (x) => x.defaultId
    ok(await desk.first('restart', () => did.push('restart')) === 'later' && asked.at(-1).buttons[0] === 'Restart When It Ends' && desk.waiting() === 'restart', 'Return on Restart: when it ends', asked.at(-1))
    await sleep(200)
    ok(!did.length, 'nothing while it records')
    now = null
    ok(!!(await until(() => did.length, 3000, 30)) && same(did.splice(0), ['restart']) && desk.waiting() === null, 'ended: it restarts, once')
    now = { title: 'Weekly sync' }
    answer = (x) => x.cancelId
    ok(same([await desk.first('quit', () => did.push('quit')), await desk.first('restart', () => did.push('restart')), await desk.ask('update', now)], [false, false, 'keep']) && !did.length, 'Escape: nothing, for each')
    let let_ = null
    answer = () => new Promise((r) => { let_ = r })
    const n = asked.length
    const two = [desk.first('quit', () => did.push('quit')), desk.first('quit', () => did.push('quit'))]
    await until(() => let_, 1000, 10)
    let_(0)
    await Promise.all(two)
    ok(asked.length === n + 1, '⌘Q pressed twice: asked once')
    // Every way out of the app that would cut one short goes through it.
    const main = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
    ok(['reload', 'close', 'quit', 'quit-all', 'restart'].every((w) => main.includes(`meetHold.first('${w}'`)) && main.includes("meetHold.ask('update'"), 'the app\'s Reload, Reset Layout, Quit, Quit and Stop Agents, Restart, Check for Updates and closing a window ask with it')
  })

  // ---------- The page ----------
  const ask = (p) => p.locator('.rec-first')
  const record = async (p, name) => {
    await p.evaluate((title) => window.dispatchEvent(new CustomEvent('bridge-meeting-start', { detail: { title } })), name)
    const m = await until(async () => (await k.api('/meetings')).meetings.find((x) => x.status === 'recording' && x.title === name), 20000)
    await until(() => p.locator('.mt-recbar').first().isVisible(), 15000)
    return m
  }
  const pop = (p) => p.locator('.topbar .x-update .update-pop')
  const openUpdate = async (p) => { if (!(await pop(p).count())) await p.locator('.topbar .x-update .update-chip').click(); await pop(p).waitFor({ timeout: 5000 }) }
  const LONG = 'Weekly sync with the design and platform teams about the new onboarding'
  await part('Update now in the top bar, and another window showing the same computer', async () => {
    const { ctx, p, errors } = await page(b, k.url, { mode: 'light', theme: 'sky', before: mic() })
    await p.locator('.topbar .x-update .update-chip').waitFor({ timeout: 15000 })
    const m = await record(p, LONG)
    const n = k.installs()
    await openUpdate(p)
    await pop(p).locator('button', { hasText: /Update now|Try again/ }).click()
    ok(!!(await until(() => ask(p).isVisible(), 5000)), 'Update now while it records: it asks')
    const says = await ask(p).innerText().catch(() => '')
    ok(/A meeting is recording/.test(says) && says.includes(LONG) && /Updating stops the recording\. Everything recorded so far is kept\./.test(says), 'saying which meeting, and what happens to it', says)
    ok(await p.evaluate(() => document.activeElement?.innerText) === 'Update when it ends', 'Return is Update when it ends')
    await sleep(300)
    await shot(p, `${tag}meeting-first-update`)
    await p.keyboard.press('Escape')
    ok(!!(await until(async () => !(await ask(p).count()), 3000)) && k.installs() === n && (await k.meeting(m.id)).status === 'recording', 'Escape: neither')
    await openUpdate(p)
    await pop(p).locator('button', { hasText: /Update now|Try again/ }).click()
    await ask(p).locator('button', { hasText: 'Update when it ends' }).click()
    ok(!!(await until(async () => (await k.api('/updates')).after?.title === LONG, 5000)), 'Update when it ends: put off')
    await openUpdate(p)
    ok(!!(await until(async () => (await pop(p).innerText()).includes(`Bridge AI updates once "${LONG}" has ended and its notes are written.`), 5000)), 'the update says it waits, and for which meeting', await pop(p).innerText())
    await shot(p, `${tag}meeting-first-waiting`)
    // Another window on the same computer (a phone, a browser tab), where nothing records: it asks too.
    const o = await page(b, k.url, { mode: 'dark', theme: 'midnight', phone: true, before: mic() })
    await o.p.locator('.top-notes .update-note').first().waitFor({ timeout: 15000 })
    await o.p.locator('.top-notes .update-note').first().tap()
    const st = o.p.locator('.st-sec[data-setting="version"]')
    ok(!!(await until(async () => /has ended and its notes are written/.test(await st.innerText().catch(() => '')), 10000)), 'About & Updates on a phone says it waits too', await st.innerText().catch(() => ''))
    await st.locator('.rec-first-after').scrollIntoViewIfNeeded()
    await sleep(300)
    await shot(o.p, `${tag}meeting-first-about-phone`)
    await st.locator('button', { hasText: "Cancel the Update" }).tap()
    const again = st.locator('button', { hasText: 'Update to 99.0.0' })
    ok(!!(await until(() => again.isVisible(), 5000)) && (await k.api('/updates')).after === null, 'Don\'t update then: back to Update')
    await again.tap()
    ok(!!(await until(() => ask(o.p).isVisible(), 5000)), 'pressed on the phone, for a meeting the computer\'s window records: it asks')
    for (const w of [390, 320]) {
      await o.p.setViewportSize({ width: w, height: 844 })
      await sleep(250)
      const bad = await phoneFaults(o.p, '.rec-first')
      const box = await ask(o.p).boundingBox()
      ok(!bad.wider && !bad.past?.length && !bad.small?.length && !bad.cut?.length && !bad.covered?.length && box.x >= 0 && box.x + box.width <= w && box.height < 500, `${w} px: one small box inside the screen, each button a whole target`, { bad, box })
      await shot(o.p, `${tag}meeting-first-phone-${w}`)
    }
    await ask(o.p).locator('button', { hasText: 'Stop it and update now' }).tap()
    const x = await k.stopped(m.id)
    ok(!!x && !x.interrupted && !!(await until(() => k.installs() === n + 1, 8000)), 'Stop it and update now, from the phone: the meeting is stopped and the update starts', { installs: k.installs() - n, x: x?.status })
    ok(!!(await until(async () => !(await p.locator('.topbar .rec-pill').count()) && !(await p.evaluate(() => document.documentElement.dataset.recording)), 10000)), 'and the window that recorded has let its mic go')
    ok(errors.length === 0 && o.errors.length === 0, 'no page errors', [...errors, ...o.errors])
    await o.ctx.close(); await ctx.close()
  })
  await part('Reload in the page, on a phone', async () => {
    let other = false
    const stub = async (c) => { await noServiceWorker(c); await c.addInitScript(() => { window.__loaded = Math.random() }); await changeAnswer(c, /\/api\/version(\?|$)/, (x) => (other ? { ...x, ui: 'index-newer.js', version: '99.0.0', computer: 'Desk' } : x)) }
    const { ctx, p, errors } = await page(b, k.url, { mode: 'dark', theme: 'midnight', phone: true, before: mic(stub) })
    await p.locator('.tabbar').waitFor({ timeout: 15000 })
    const m = await record(p, 'Budget review')
    const first = await p.evaluate(() => window.__loaded)
    other = true
    const note = p.locator('.top-notes .fresh-note')
    ok(!!(await until(async () => { await p.evaluate(() => window.dispatchEvent(new Event('bridge-settings'))); return note.isVisible() }, 20000, 700)), 'the computer updated while it records: the line, with Reload')
    await note.tap()
    ok(!!(await until(() => ask(p).isVisible(), 5000)) && /Reloading stops the recording/.test(await ask(p).innerText()), 'Reload while it records: it asks', await ask(p).innerText().catch(() => ''))
    await ask(p).locator('button', { hasText: 'Reload when it ends' }).tap()
    ok(/After the meeting/.test(await note.innerText()) && await p.evaluate(() => window.__loaded) === first && (await k.meeting(m.id)).status === 'recording', 'Reload when it ends: the line says so, and it records on', await note.innerText())
    await shot(p, `${tag}meeting-first-reload-waits`)
    await k.api(`/meetings/${m.id}/stop`, {})
    ok(!!(await until(async () => (await p.evaluate(() => window.__loaded).catch(() => first)) !== first, 20000)), 'the meeting ended: the page loads again by itself')
    ok(errors.filter((e) => !/access control|Load failed|aborted/i.test(e)).length === 0, 'no page errors', errors)
    await ctx.close()
  })
  await part('the browser\'s own reload', async () => {
    const { ctx, p } = await page(b, k.url, { mode: 'light', theme: 'sky', before: mic((c) => c.addInitScript(() => { window.__loaded = Math.random() })) })
    await p.locator('.topbar .search-btn').waitFor({ timeout: 15000 })
    const m = await record(p, 'Hiring sync')
    const first = await p.evaluate(() => window.__loaded)
    const seen = []
    let go = false
    p.on('dialog', (d) => { seen.push(d.type()); (go ? d.accept() : d.dismiss()).catch(() => {}) })
    await p.locator('.mt-recbar').first().click({ position: { x: 4, y: 4 } }).catch(() => {}) // (a browser asks only for a page that's been used)
    await p.evaluate(() => { setTimeout(() => location.reload(), 0) })
    ok(!!(await until(() => seen.length === 1, 5000)) && seen[0] === 'beforeunload', 'the browser\'s reload while it records: the browser asks', seen)
    await sleep(500)
    ok(await p.evaluate(() => window.__loaded) === first && (await k.meeting(m.id)).status === 'recording', 'staying: it records on')
    go = true
    await p.evaluate(() => { setTimeout(() => location.reload(), 0) })
    ok(!!(await until(async () => (await p.evaluate(() => window.__loaded).catch(() => first)) !== first, 10000)), 'leaving: it reloads')
    const x = await k.stopped(m.id)
    ok(!!x && !x.interrupted, 'and the meeting is stopped there, with what was recorded', x?.status)
    // Nothing recording: no question.
    seen.length = 0
    const next = await p.evaluate(() => window.__loaded)
    await p.locator('body').click({ position: { x: 700, y: 5 } }).catch(() => {})
    await p.evaluate(() => { setTimeout(() => location.reload(), 0) })
    ok(!!(await until(async () => (await p.evaluate(() => window.__loaded).catch(() => next)) !== next, 10000)) && !seen.length, 'nothing recording: it reloads, nothing asked', seen)
    await ctx.close()
  })
} finally {
  await b.close()
  gh.close()
  for (const x of kits) await x.stop()
}
process.exitCode = done().fail ? 1 : 0
