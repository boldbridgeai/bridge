// A video or a sound keeps its place when you switch away and come back (src/components/mediaplace.js),
// with a small video made for it (test/fixtures/clip-8s.mp4: 8 s, 160 by 120, a tone) and a sound
// made here. No microphone, camera or screen is asked for: the pages are given none.
//   An agent's Files on a computer: a video played to about 3 s, then Chat, then Files again: at
//   about 3 s and playing on. Paused there: paused there. Another file's tab and back: the same. A
//   browser that won't play it again without a tap (play() refused, as an iPhone's does): paused at
//   that time, with its play button, and nothing said as an error. The file changed since (another
//   size): from the start. A sound the same as a video.
//   A phone paired through the relay (stand-ins/relay.mjs): the agent's Files, Chat and back;
//   Studio's Quick Look (a tap on a video, the whole screen) closed and opened again, playing on; and
//   paused, closed, the tab bar to Agents and back to Studio: there again, paused.
//   A meeting's Video view, Summary and back: where it was, playing on. A line's time played from
//   once: back in the Video view later, it's where it was left, not that line's time again.
// A <video> really plays in Chromium, and in WebKit's test build on a Mac; where this browser plays
// no MP4 at all, that's skipped and said.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startRelay, checks, until, sleep, browser, page, shot, tapPlace, phoneSaw, browserNotice, withoutLinkDrop, openView, TEST } from '../lib/harness.mjs'

const { ok, skip, done } = checks('files-video')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${String(e.stack || e.message).split('\n').slice(0, 4).join(' | ')}`) } }
const CLIP = fs.readFileSync(path.join(TEST, 'fixtures', 'clip-8s.mp4'))

// Ten seconds of a tone, as a WAV.
function wav(seconds = 10, rate = 8000) {
  const n = Math.round(seconds * rate)
  const w = Buffer.alloc(44 + n * 2)
  w.write('RIFF', 0); w.writeUInt32LE(36 + n * 2, 4); w.write('WAVEfmt ', 8); w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22)
  w.writeUInt32LE(rate, 24); w.writeUInt32LE(rate * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34); w.write('data', 36); w.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 440) * 6000), 44 + i * 2)
  return w
}
// The clip with room at its end (an MP4 'free' box): the same video, another size.
const grown = (extra) => { const f = Buffer.alloc(extra); f.writeUInt32BE(extra, 0); f.write('free', 4, 'latin1'); return Buffer.concat([CLIP, f]) }

// A page that asks for no microphone, where a play() can be refused as a browser that wants a tap
// first refuses it (window.__refusePlay): a NotAllowedError, and the player stays paused.
const open = (o = {}) => page(b, kit.url, { mic: false, ...o, before: async (c) => {
  await c.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () { return window.__refusePlay ? Promise.reject(new DOMException('The request is not allowed by the user agent or the platform in the current context.', 'NotAllowedError')) : play.call(this) }
  })
  if (o.before) await o.before(c)
} })
// Where a player is: its time, playing or not, and what it can do.
const stateOf = (v) => v.evaluate((el) => ({ t: Math.round(el.currentTime * 100) / 100, playing: !el.paused, ready: el.readyState, controls: el.controls, error: el.error?.code || null })).catch((e) => ({ error: e.message }))
// Played (as with its play button) to at least s seconds; its time then.
const playTo = (v, s) => v.evaluate(async (el, s) => {
  await el.play().catch(() => {})
  const t0 = Date.now()
  while (el.currentTime < s && !el.error && Date.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 50))
  return { t: el.currentTime, playing: !el.paused, error: el.error?.code || null }
}, s)
// Paused, where it is; its time then.
const pauseNow = (v) => v.evaluate((el) => { el.pause(); return el.currentTime })
// Once it's loaded again: where it is, given a moment to get back where it was (t past from).
const shownAgain = async (v, from = 0.5) => {
  await v.waitFor({ timeout: 15000 }).catch(() => {})
  await until(() => v.evaluate((el, from) => el.readyState >= 1 && el.currentTime >= from, from).catch(() => false), 6000, 100)
  return stateOf(v)
}
const playsMp4 = (p) => p.evaluate(() => !!document.createElement('video').canPlayType('video/mp4'))

const relay = await startRelay('files-video')
const kit = await startKit('files-video', { env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile)); return {} } })
try {
  await kit.api('/setup', { name: 'Tester' })
  ok(!!(await until(async () => (await kit.api('/relay')).online, 20000)), 'connected to its relay, for a phone')
  // An agent at work in a folder of clips.
  const work = path.join(kit.home, 'clips')
  fs.mkdirSync(work, { recursive: true })
  fs.writeFileSync(path.join(work, 'clip.mp4'), CLIP)
  fs.writeFileSync(path.join(work, 'phone.mp4'), CLIP)
  fs.writeFileSync(path.join(work, 'tone.wav'), wav())
  fs.writeFileSync(path.join(work, 'notes.md'), '# Clips\n\nThe second cut is better.\n')
  kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  await kit.api('/agents/catalog')
  const pane = (await kit.api('/agents/launch', { kind: 'claude', cwd: work, label: 'Clips', newSpace: 'Clips' })).paneId

  // The agent's Files at a file, asked again until it shows (an ask sent before the page listens is lost).
  const filesAt = async (p, name) => {
    await p.waitForFunction(() => !!document.querySelector('.app'), null, { timeout: 30000 }).catch(() => {})
    const shown = p.locator('.viewer .crumbs b', { hasText: name }).first()
    for (let i = 0; i < 20; i++) {
      await p.evaluate(({ pane, name }) => {
        window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: pane } }))
        window.dispatchEvent(new CustomEvent('cc-set-view', { detail: { paneId: pane, view: 'files', path: name } }))
      }, { pane, name })
      if (await shown.waitFor({ timeout: 1000 }).then(() => true, () => false)) return true
    }
    return false
  }
  // The agent's view tabs, as a person taps them.
  const viewTab = (p, label) => p.locator('section.console .seg [role="tab"]', { hasText: label }).first()
  // Files put away: closed beside the chat, or on a phone the chat in its place.
  const toChat = async (p) => {
    const beside = p.locator('section.console [data-beside="files"][aria-expanded="true"]').first()
    await (await beside.count() ? beside : viewTab(p, 'Chat')).click()
  }
  const away = async (p, v) => {
    await toChat(p)
    const gone = await until(async () => (await v.count()) === 0, 5000, 100)
    await sleep(1000) // a second away, as a person would be
    await openView(p, 'Files')
    return !!gone
  }

  // ---------- An agent's Files, on a computer ----------
  await part('a computer', async () => {
    const { ctx, p, errors } = await open()
    try {
      ok(await filesAt(p, 'clip.mp4'), 'the agent\'s Files opens the video')
      const v = p.locator('.media-view video')
      await v.waitFor({ timeout: 15000 })
      if (!(await playsMp4(p))) { skip('a video keeps its place in Files', `this ${which} build plays no MP4`); return }
      let was = await playTo(v, 3)
      ok(was.t >= 3 && was.playing, 'played to about 3 s', was)
      ok(await away(p, v), 'Chat, then Files again: the player is gone while Chat shows')
      let now = await shownAgain(v, 2)
      ok(now.t >= was.t - 0.3 && now.t < was.t + 3 && now.playing, `back in Files: at about ${was.t.toFixed(1)} s, and playing on`, { was, now })
      await shot(p, `${tag}files-video-back`)

      // Paused there: paused there.
      await until(() => v.evaluate((el) => el.currentTime >= 3.5), 6000, 100)
      const left = await pauseNow(v)
      ok(await away(p, v), 'paused at about 3.5 s, then Chat')
      now = await shownAgain(v, 1)
      ok(Math.abs(now.t - left) < 0.15 && !now.playing, `back: paused at ${left.toFixed(2)} s, as it was left`, { left, now })

      // Another file's tab, and back.
      ok(await filesAt(p, 'notes.md'), 'another file opens in a tab of its own')
      await p.locator('.file-tab-name', { hasText: 'clip.mp4' }).click()
      now = await shownAgain(v, 1)
      ok(Math.abs(now.t - left) < 0.15 && !now.playing, 'its tab again: still where it was left, paused', { left, now })

      // A browser that wants a tap before it plays again: paused at that time, with its play button.
      was = await playTo(v, left + 1)
      await p.evaluate(() => { window.__refusePlay = true })
      await away(p, v)
      now = await shownAgain(v, 1)
      const said = await p.locator('.media-view [role="alert"], .media-view .media-lost, .media-cant').count()
      ok(now.t >= was.t - 0.3 && now.t < was.t + 1.5 && !now.playing && now.controls && !said, `played again where play() is refused: paused at about ${was.t.toFixed(1)} s, with the player's own play button, and no error`, { was, now, said })
      await p.evaluate(() => { window.__refusePlay = false })

      // The file changed since (another size): from the start.
      await toChat(p)
      await until(async () => (await v.count()) === 0, 5000, 100)
      fs.writeFileSync(path.join(work, 'clip.mp4'), grown(4096))
      await openView(p, 'Files')
      await v.waitFor({ timeout: 15000 }).catch(() => {})
      await until(() => v.evaluate((el) => el.readyState >= 1).catch(() => false), 8000, 100)
      await sleep(500)
      now = await stateOf(v)
      ok(now.t < 0.3 && !now.playing, 'the file changed since it was played: it starts from the beginning', now)

      // A sound, the same.
      ok(await filesAt(p, 'tone.wav'), 'a sound opens in the player')
      const a = p.locator('.media-view audio')
      await a.waitFor({ timeout: 15000 })
      was = await playTo(a, 3)
      await away(p, a)
      now = await shownAgain(a, 2)
      ok(now.t >= was.t - 0.3 && now.t < was.t + 3 && now.playing, `a sound too: back at about ${was.t.toFixed(1)} s, playing on`, { was, now })
      ok(!errors.length, 'no page errors', errors.slice(0, 3))
    } finally { await ctx.close() }
  })

  // ---------- A phone, paired through the relay ----------
  await part('a phone', async () => {
    const code = (await kit.api('/relay/pair', {})).pairing.code
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2 })
    await ctx.addInitScript(() => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); localStorage.setItem('cc-ai-setup', JSON.stringify({ computer: 'asked' })); localStorage.setItem('cc-appearance', JSON.stringify({ mode: 'light', theme: 'sky', text: 'm' })); localStorage.setItem('cc-fx-where:here', JSON.stringify({ root: 'home', path: 'clips' })); localStorage.setItem('cc-fx-view', JSON.stringify('list')) } catch { /* no storage */ } })
    const phone = await ctx.newPage()
    const errors = []
    phone.on('pageerror', (e) => { if (!browserNotice(e.message)) errors.push(e.message) })
    try {
      await phone.goto(`${relay.url}/#pair=${code}`, { waitUntil: 'commit' })
      await phone.locator('#pair-go').click({ timeout: 15000 }) // a pairing link asks first: one tap
      const app = () => phone.frames().find((f) => f !== phone.mainFrame() && f.url().startsWith(relay.url))
      const opened = await until(() => app()?.evaluate(() => fetch('/api/version').then((r) => r.ok)), 30000, 200)
      ok(!!opened, 'the phone is paired and Bridge AI is open in it', opened ? undefined : await phoneSaw(phone))
      if (!opened) return
      const p = app()
      ok(await filesAt(p, 'phone.mp4'), 'a phone: the agent\'s Files opens the video')
      const v = p.locator('.media-view video')
      await v.waitFor({ timeout: 15000 })
      if (!(await playsMp4(p))) { skip('a video keeps its place on a phone', `this ${which} build plays no MP4`); return }
      let was = await playTo(v, 3)
      ok(await away(p, v), 'a phone: Chat, then Files again')
      let now = await shownAgain(v, 2)
      ok(now.t >= was.t - 0.3 && now.t < was.t + 3 && now.playing, `a phone, back in Files: at about ${was.t.toFixed(1)} s, playing on`, { was, now })
      await shot(phone, `${tag}files-video-phone-back`)
      await pauseNow(v)

      // Studio's Quick Look: closed and opened again.
      await tapPlace(p, 'studio')
      const row = p.locator('.fx-row[data-name="clip.mp4"]')
      await row.waitFor({ timeout: 15000 })
      await row.click()
      const q = p.locator('.fx-ql .media-view video')
      await q.waitFor({ timeout: 15000 })
      was = await playTo(q, 3)
      await p.locator('.fx-ql button[aria-label="Close"]').click()
      await until(async () => (await q.count()) === 0, 5000, 100)
      await sleep(1000)
      await row.click()
      now = await shownAgain(q, 2)
      ok(now.t >= was.t - 0.3 && now.t < was.t + 3 && now.playing, `Studio on a phone: Quick Look closed and opened again, at about ${was.t.toFixed(1)} s, playing on`, { was, now })
      await shot(phone, `${tag}files-video-phone-quicklook`)

      // Paused, closed, the tab bar to Agents and back to Studio, then the video again.
      await until(() => q.evaluate((el) => el.currentTime >= 4.5), 6000, 100)
      const left = await pauseNow(q)
      await p.locator('.fx-ql button[aria-label="Close"]').click()
      await tapPlace(p, 'agents')
      await sleep(1000)
      await tapPlace(p, 'studio')
      await row.waitFor({ timeout: 15000 })
      await row.click()
      now = await shownAgain(q, 2)
      ok(Math.abs(now.t - left) < 0.15 && !now.playing, `paused at ${left.toFixed(2)} s, closed, the tab bar's Agents and back to Studio: there again, paused`, { left, now })
      ok(!withoutLinkDrop(errors).length, 'no page errors on the phone', withoutLinkDrop(errors).slice(0, 3))
    } finally { await ctx.close() }
  })

  // ---------- A meeting's Video view ----------
  await part('a meeting\'s video', async () => {
    const m = await kit.api('/meetings', { title: 'Design review', call: false })
    await kit.api(`/meetings/${m.id}/stop`, {})
    const dir = path.join(kit.data, 'meetings', m.id)
    fs.writeFileSync(path.join(dir, 'video-1.mp4'), CLIP)
    fs.appendFileSync(path.join(dir, 'transcript.jsonl'), `${JSON.stringify({ src: 'you', t0: 1, t1: 3, text: 'Here is the first slide.', engine: 'test' })}\n`)
    const at = new Date(Date.now() - 3600e3).toISOString()
    fs.writeFileSync(path.join(dir, 'videos.json'), JSON.stringify([{ id: '1', file: 'video-1.mp4', type: 'video/mp4', t: 0, at, lastAt: at, endedAt: at, bytes: CLIP.length, seconds: 8, seq: 1, state: 'done', why: null, label: 'Slides', sound: 'mic', size: 'small' }]))
    const { ctx, p, errors } = await open({ store: { 'cc-rail-meetings': true } })
    try {
      const tab = (v) => p.locator(`.seg button[data-view="${v}"]`)
      await until(async () => { await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id } })), m.id); return (await tab('video').count()) > 0 }, 20000, 1000)
      await tab('video').click()
      const v = p.locator('.mt-video-view video.mt-video')
      await v.waitFor({ timeout: 15000 })
      if (!(await playsMp4(p))) { skip('a meeting\'s video keeps its place', `this ${which} build plays no MP4`); return }
      let was = await playTo(v, 3)
      const switched = async () => {
        await tab('summary').click()
        await until(async () => (await v.count()) === 0, 5000, 100)
        await sleep(1000)
        await tab('video').click()
      }
      await switched()
      let now = await shownAgain(v, 2)
      ok(now.t >= was.t - 0.3 && now.t < was.t + 3 && now.playing, `a meeting: Video, Summary and Video again, at about ${was.t.toFixed(1)} s, playing on`, { was, now })
      await shot(p, `${tag}files-video-meeting-back`)

      // A line's time plays from there once; back in the Video view later, it's where it was left.
      await p.locator('.mt-transcript .mt-line', { hasText: 'Here is the first slide' }).locator('.mt-t-play').click()
      const jumped = await until(async () => { const s = await stateOf(v); return s.t < 2.2 && s }, 6000, 100)
      ok(!!jumped, 'a line\'s time plays the video from when it was said', jumped || await stateOf(v))
      await until(() => v.evaluate((el) => el.currentTime >= 2.8), 6000, 100)
      const left = await pauseNow(v)
      await switched()
      now = await shownAgain(v, 2)
      ok(Math.abs(now.t - left) < 0.15 && !now.playing, `then Summary and Video again: paused at ${left.toFixed(2)} s where it was left, not at the line's time again`, { left, now })
      ok(!errors.length, 'no page errors in the meeting', errors.slice(0, 3))
    } finally { await ctx.close() }
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
  relay.stop()
}
process.exit(done().fail ? 1 : 0)
