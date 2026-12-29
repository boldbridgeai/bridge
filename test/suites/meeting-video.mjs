// Record the screen too: a meeting's screen kept as a video with its sound (server/meetvideo.js,
// src/components/meetings/videorec.js, video.jsx and player.jsx). The server: a video's pieces put
// on the end of its file once each, in order, served in parts as a player seeks; stopped with the
// disk nearly full and when its file can't be written, each saying why; cut off when Bridge AI
// closed; one with nothing in it let go; deleted; on a Mac, the call's sound as it comes. In the
// app (the browser's own stand-in screen: Chromium's fake one, WebKit's mock; WebKit's mic a tone):
// the choice beside Start recording, off, then on and kept; the recording saving a video in pieces
// as it goes, its size on the recording bar; once it ends, the Video view beside the transcript
// playing it, a line's time and a click on the line moving the video there; the disk nearly full
// mid-recording said on the bar and on the meeting after; on a hot computer (the desktop app says so:
// server/strain.js) the screen's video made lighter (5 frames a second, at most 1280 wide), said on
// the bar, and as it was once it cools. Where the screen can't be recorded (a
// phone, a browser without getDisplayMedia or MediaRecorder), no choice; in the desktop app on a Mac
// that needs Screen Recording for it, what to turn on, and nothing to turn on with macOS's picker.
// Its size (Settings › Meetings & Voice › Screen recording): Off for a fresh install and for one
// that never picked (since 3.27.0), saying pictures are still kept; a size picked kept; each size's
// bits and picture reaching the encoder. Off: no Record the screen too (a tick kept from before
// 3.27.0 not read, at Off or with a size), no screen picked as a recording starts, a screen watched
// keeping its pictures and no video, and Record the screen (the recording bar's, the card's) making
// that meeting's video at Small. On the floating card: Record screen (picked, watched and recorded),
// the screen's size so far, a click stopping it (what was recorded kept, the meeting's sound
// recording on), and Record screen again; a phone seeing it and stopping it; the disk nearly full
// said on the card once, with the sound going on. Delete video takes the video alone: the sound,
// transcript and pictures stay. Only you delete one: from the app's own window on "Studio" or a
// phone paired with it and kept (through a relay stand-in); everyone else is refused and the video
// stays (askers.mjs); in a browser tab the Video view says where it's done instead. (Reduce Size:
// meeting-video-reduce.)
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startRelay, checks, until, sleep, browser, page, shot, withoutCutOff, asWindow, IS_MAC } from '../lib/harness.mjs'
import { askers } from '../lib/askers.mjs'

const { ok, skip, done } = checks('meeting-video')
// A disk with room enough whatever this computer has free; the tests set less room themselves.
// (BRIDGE_STRAIN_LINGER_MS: how long the computer counts as strained after it eases; a minute in the app.)
// (With the app's window keys: the screen is turned on, and a video deleted, by a person, this
// computer's own window. "Studio", on a relay stand-in for its phones.)
const relay = await startRelay('meeting-video')
const kit = await startKit('meeting-video', { window: true, config: { meetings: { videoKeepFreeGB: 0 } }, env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile)); return { BRIDGE_COMPUTER_NAME: 'Studio', BRIDGE_STRAIN_LINGER_MS: '500' } } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const api = kit.api
const dirOf = (id) => path.join(kit.data, 'meetings', id)
const said = (id, rows) => fs.appendFileSync(path.join(dirOf(id), 'transcript.jsonl'), rows.map(([src, t0, text]) => JSON.stringify({ src, t0, t1: t0 + 2, text, engine: 'test' })).join('\n') + '\n')
const keepFree = (gb) => api('/settings', { meetings: { videoKeepFreeGB: gb } }, 'PATCH')
const refused = (p) => p.then(() => null, (e) => e)
// WebKit in the tests has no microphone: a tone stands in for one.
const toneMic = () => {
  if (!navigator.mediaDevices) return
  MediaDevices.prototype.getUserMedia = async () => { const ac = new AudioContext(); const o = ac.createOscillator(); const d = ac.createMediaStreamDestination(); o.connect(d); o.start(); return d.stream }
}

try {
  await api('/setup', { name: 'Tester' })
  // ---------- The server ----------
  {
    const A = await api('/meetings', { title: 'Video by hand', call: false })
    const put = (vid, seq, buf, s) => fetch(`${kit.url}/api/meetings/${A.id}/videos/${vid}?seq=${seq}&s=${s}`, { method: 'POST', headers: { 'content-type': 'video/webm' }, body: buf }).then(async (r) => ({ status: r.status, ...(await r.json()) }))
    const v = await api(`/meetings/${A.id}/videos`, { type: 'video/webm;codecs=vp9,opus', label: 'Slides', sound: 'mic' })
    const file = path.join(dirOf(A.id), 'video-1.webm')
    ok(v.id === '1' && v.state === 'recording' && v.ext === 'webm' && fs.existsSync(file), "a video starts in the meeting's own folder", v)
    const r1 = await put(v.id, 0, Buffer.alloc(1000, 1), 2)
    const twice = await put(v.id, 0, Buffer.alloc(1000, 1), 2)
    const r2 = await put(v.id, 1, Buffer.alloc(2000, 2), 4)
    const bytes = fs.readFileSync(file)
    ok(r1.bytes === 1000 && twice.dup && r2.bytes === 3000 && bytes.length === 3000 && bytes[999] === 1 && bytes[1000] === 2, "each piece goes on the end of the file as it comes, once: one sent again (a dropped connection) isn't written twice", { r1, twice, r2, size: bytes.length })
    ok(typeof r2.free === 'number' && r2.free > 0, 'each piece says what the disk has free', r2)
    const part = await fetch(`${kit.url}/api/meetings/${A.id}/videos/${v.id}`, { headers: { range: 'bytes=1000-1999' } })
    ok(part.status === 206 && (await part.arrayBuffer()).byteLength === 1000 && /^video\/webm/.test(part.headers.get('content-type') || ''), 'served in parts, as a player asks for them when it seeks', { status: part.status, type: part.headers.get('content-type') })
    const playing = (await api(`/meetings/${A.id}`)).videos
    ok(playing?.length === 1 && playing[0].state === 'recording' && playing[0].t >= 0 && playing[0].bytes === 3000, "the meeting lists it as it records, with where it starts in the meeting", playing)
    await api(`/meetings/${A.id}/videos/${v.id}/end`, { seconds: 4 })
    const ended = (await api(`/meetings/${A.id}`)).videos[0]
    ok(ended.state === 'done' && ended.seconds === 4 && ended.bytes === 3000 && !ended.why, 'ended: how long and how big', ended)
    const after = await put(v.id, 2, Buffer.alloc(10), 5)
    ok(after.code === 'ended' && fs.statSync(file).size === 3000, 'nothing more goes on the end of one that ended', after)

    // The disk nearly full: not started, and one recording stops there, saying why.
    await keepFree(1e9)
    const low = await refused(api(`/meetings/${A.id}/videos`, { type: 'video/mp4', sound: 'mic' }))
    ok(low?.j?.code === 'disk' && /free on this computer's disk, and recording the screen keeps .* free/.test(low.message), "the disk nearly full: it doesn't start, and says why", low?.message)
    await keepFree(0)
    const w = await api(`/meetings/${A.id}/videos`, { type: 'video/mp4', sound: 'mic' })
    await put(w.id, 0, Buffer.alloc(500, 3), 2)
    await keepFree(1e9)
    const full = await put(w.id, 1, Buffer.alloc(500, 4), 4)
    const wl = (await api(`/meetings/${A.id}`)).videos.find((x) => x.id === w.id)
    ok(full.code === 'disk' && wl.state === 'stopped' && /^Stopped with .* free on this computer's disk.*What was recorded until then is kept\.$/.test(wl.why) && wl.bytes === 500 && fs.statSync(path.join(dirOf(A.id), `video-${w.id}.mp4`)).size === 500, 'the disk nearly full while it records: it stops there, keeps what it had and says why', { full, wl })
    await keepFree(0)

    // Its file can't be written (a folder where it was): stops, saying so.
    const x = await api(`/meetings/${A.id}/videos`, { type: 'video/mp4', sound: 'mic' })
    const xf = path.join(dirOf(A.id), `video-${x.id}.mp4`)
    fs.rmSync(xf); fs.mkdirSync(xf)
    const bad = await put(x.id, 0, Buffer.alloc(100, 5), 2)
    const xl = (await api(`/meetings/${A.id}`)).videos.find((y) => y.id === x.id)
    ok(bad.code === 'failed' && xl.state === 'failed' && /couldn't be written to this computer's disk/.test(xl.why), "its file can't be written: it stops, and says so", { bad, xl })
    fs.rmSync(xf, { recursive: true, force: true })

    // Started with nothing sent: let go when it ends.
    const e = await api(`/meetings/${A.id}/videos`, { type: 'video/mp4', sound: 'mic' })
    const gone = await api(`/meetings/${A.id}/videos/${e.id}/end`, { seconds: 0 })
    ok(gone.gone && !(await api(`/meetings/${A.id}`)).videos.some((y) => y.id === e.id) && !fs.existsSync(path.join(dirOf(A.id), `video-${e.id}.mp4`)), 'one with nothing in it is let go')

    // Bridge AI closed while it recorded: what was sent is kept, and the meeting says it was cut off.
    const c = await api(`/meetings/${A.id}/videos`, { type: 'video/mp4', sound: 'call' })
    await put(c.id, 0, Buffer.alloc(700, 6), 2)
    await api(`/meetings/${A.id}/stop`, {})
    const vj = path.join(dirOf(A.id), 'videos.json')
    fs.writeFileSync(vj, JSON.stringify(JSON.parse(fs.readFileSync(vj, 'utf8')).map((y) => (y.id === c.id ? { ...y, lastAt: new Date(Date.now() - 60_000).toISOString() } : y))))
    const cl = (await api(`/meetings/${A.id}`)).videos.find((y) => y.id === c.id)
    ok(cl.state === 'cut' && /closed while the screen was recorded/.test(cl.why) && cl.bytes === 700, 'Bridge AI closed while it recorded: what was sent is kept, and it says so', cl)
    ok(!!(await refused(api(`/meetings/${A.id}/videos`, { type: 'video/mp4' }))), "no new one once the meeting isn't recording")

    // Deleted to make room: the video alone, the meeting's sound, transcript and pictures kept.
    for (const f of ['audio-you.wav', 'audio-them.wav', 'shot-1.png']) fs.writeFileSync(path.join(dirOf(A.id), f), Buffer.alloc(64, 7))
    said(A.id, [['you', 1, 'Kept with the meeting.']])
    // The meeting's files once no save is under way: the server saves a file whole (paths.js
    // writeFileAtomic: written beside it as <name>.<pid>-<n>.tmp, then renamed over it), and the
    // meeting, stopped a moment ago, can still be saving meeting.json as the folder is read.
    const files = async () => (await until(() => { const l = fs.readdirSync(dirOf(A.id)).filter((f) => f !== 'videos.json').sort(); return l.some((f) => f.endsWith('.tmp')) ? null : l }, 5000, 50)) || fs.readdirSync(dirOf(A.id)).filter((f) => f !== 'videos.json').sort()
    const rest = (await files()).filter((f) => f !== 'video-1.webm')
    // Only you delete one (askers.mjs), as a meeting (meetings-api): everyone else is refused, saying
    // where it's done, and the video stays.
    const who = await askers(kit, relay)
    try {
      const kept = async (id) => fs.existsSync(path.join(dirOf(A.id), `video-${id}.${id === v.id ? 'webm' : 'mp4'}`)) && (await api(`/meetings/${A.id}`)).videos.some((y) => y.id === id)
      for (const [name, ask] of Object.entries(who.refused)) {
        const r = await ask('DELETE', `/api/meetings/${A.id}/videos/${v.id}`)
        const said = name === 'a phone not kept yet' ? /^Keep this phone in Bridge AI on Studio first: only you can delete a meeting's video, there or on a phone it keeps\.$/ : /^Only you can delete a meeting's video: do it in the Bridge AI app on Studio, or on a phone paired with it\. Not from a browser tab, a program or an agent\.$/
        // (The agents' key opens three routes of its own, not this one: turned away before it.)
        const no = name === "an agent with the agents' key" ? r.status === 401 : r.status === 403 && r.json?.code === 'person' && said.test(r.json.error || '')
        ok(no && await kept(v.id), `${name}: Delete video is refused, saying where it's done, and the video stays`, r)
      }
      const byWindow = await who.people["the computer's own window"]('DELETE', `/api/meetings/${A.id}/videos/${v.id}`)
      const left = await files()
      ok(byWindow.status === 200 && !fs.existsSync(file) && !(await api(`/meetings/${A.id}`)).videos.some((y) => y.id === v.id), "Delete video, from the computer's own app window: takes its file and its entry", byWindow)
      ok(JSON.stringify(left) === JSON.stringify(rest) && rest.includes('audio-you.wav') && rest.includes('transcript.jsonl'), "and nothing else: the meeting's sound, transcript and pictures stay", { rest, left })
      const byPhone = await who.people['a phone paired and kept']('DELETE', `/api/meetings/${A.id}/videos/${c.id}`)
      ok(byPhone.status === 200 && !(await kept(c.id)), 'and from a phone paired with it and kept', byPhone)
    } finally { who.close() }
  }

  // Its size, and stopped from somewhere other than the page making it (a phone): the page hears it
  // with its next piece, which is still kept, then ends it.
  {
    const B = await api('/meetings', { title: 'Sizes', call: false })
    const put = (vid, seq, n) => fetch(`${kit.url}/api/meetings/${B.id}/videos/${vid}?seq=${seq}&s=${seq * 2 + 2}`, { method: 'POST', headers: { 'content-type': 'video/mp4' }, body: Buffer.alloc(n, 1) }).then((r) => r.json())
    const m = await api(`/meetings/${B.id}/videos`, { type: 'video/mp4', sound: 'mic', size: 'medium' })
    const odd = await api(`/meetings/${B.id}/videos`, { type: 'video/mp4', sound: 'mic', size: 'huge' })
    ok(m.size === 'medium' && odd.size === null, 'a video says the size it was made at (one it doesn\'t know: none)', { m: m.size, odd: odd.size })
    await put(m.id, 0, 400)
    const asked = await api(`/meetings/${B.id}/videos/${m.id}/stop`, {})
    const next = await put(m.id, 1, 300)
    ok(asked.stopping === true && asked.state === 'recording' && next.stop === true && next.bytes === 700, 'Stop asked from a phone: the page is told with its next piece, which is kept', { asked, next })
    await api(`/meetings/${B.id}/videos/${m.id}/end`, { seconds: 4 })
    const done1 = (await api(`/meetings/${B.id}`)).videos.find((x) => x.id === m.id)
    const again = await api(`/meetings/${B.id}/videos/${m.id}/stop`, {})
    ok(done1.state === 'done' && done1.bytes === 700 && !done1.why && !done1.stopping && again.state === 'done', 'then ended as asked, all of it kept (asked again: nothing to stop)', { done1, again })
    await api(`/meetings/${B.id}/videos/${odd.id}/end`, { seconds: 0 })
    await api(`/meetings/${B.id}/stop`, {})
  }

  // A fresh install, and one that never picked a size (this kit's settings have meetings in them,
  // not this): Off, in Settings › Meetings & Voice (Small before 3.27.0).
  const sizePicked = async (u, win = null) => {
    const x = await page(b, u, { before: (c) => (win ? asWindow(c, win) : null) })
    await x.p.waitForSelector('.rail-nav-row', { timeout: 15000 }).catch(() => {})
    await until(async () => { if (!(await x.p.locator('.modal.settings').count())) await x.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'screen-video' } }))); return (await x.p.locator('[data-setting="screen-video"] input:checked').count()) > 0 }, 20000, 1000)
    const picked = await x.p.locator('[data-setting="screen-video"] label:has(input:checked)').getAttribute('data-size').catch(() => null)
    const words = await x.p.locator('[data-setting="screen-video"]').innerText().catch(() => '')
    return { ...x, picked, words }
  }
  {
    const fresh = await startKit('meeting-video-fresh')
    try {
      await fresh.api('/setup', { name: 'Tester' })
      const x = await sizePicked(fresh.url)
      ok(x.picked === 'off', 'a fresh install makes no video of the screen: Off', x.picked)
      ok((await fresh.api('/calls/screen')).watch === false, "and doesn't watch the call's window by itself")
      // Speakers From the Call's Video turned on (its tile on Home) doesn't turn watching on with it.
      await fresh.api('/settings', { meetings: { callVideo: true } }, 'PATCH')
      ok((await fresh.api('/calls/screen')).watch === false, "and Speakers From the Call's Video turned on doesn't turn it on")
      await x.ctx.close()
    } finally { fresh.stop() }
    const y = await sizePicked(kit.url, kit.windowSecret)
    ok(y.picked === 'off' && !('screenVideo' in ((await api('/settings')).user.meetings || {})), 'and so does one that never picked a size (Small before 3.27.0)', y.picked)
    // The screen, said to be off unless turned on, with its two choices: the call's window watched by
    // itself (off: nothing on the screen looked at), and a video at a size.
    const watchBox = y.p.locator('[data-setting="screen-watch"] input[type=checkbox]')
    ok(/The screen is off unless you turn it on: a meeting records its sound and your notes\. Notes, sound and screen, on a call's card or a meeting's floating card, watches it for that meeting\./.test(y.words) && /Watch the call's window by itself/.test(y.words) && await watchBox.count() === 1 && !(await watchBox.isChecked()), "Settings says the screen is off unless you turn it on, with its two choices, the call's window not watched", y.words)
    ok(/^Off\nPictures of the screen are still kept as it changes; no video is made\./m.test(y.words) && /To record one meeting's screen anyway, press Record screen on its floating card or recording bar\. It's made at Small\./.test(y.words), 'Off says what it means: pictures still kept, no video, and Record screen for one meeting', y.words)
    ok(/Small[\s\S]*Up to 1280 pixels wide, 5 frames a second: at most about 160 MB an hour\.[\s\S]*Medium[\s\S]*Up to 1920 pixels wide, 10 frames a second: at most about 360 MB an hour\.[\s\S]*Full quality[\s\S]*Up to 3840 pixels wide, 15 frames a second: at most about 1\.2 GB an hour\./.test(y.words) && /^Off/m.test(y.words), 'each size says how wide, how many frames a second and at most how much an hour takes', y.words)
    await y.p.locator('[data-setting="screen-video"]').scrollIntoViewIfNeeded().catch(() => {})
    await shot(y.p, `${tag}video-settings`)
    await watchBox.click()
    ok(!!(await until(async () => (await api('/settings')).user.meetings?.screenWatch === true, 5000, 200)) && (await api('/calls/screen')).watch === true && !!(await until(() => watchBox.isChecked(), 5000, 200)), "watching the call's window turned on: kept, and the server watches it", (await api('/settings')).user.meetings)
    await watchBox.click()
    await until(async () => (await api('/settings')).user.meetings?.screenWatch === false, 5000, 200)
    await y.p.locator('[data-setting="screen-video"] label[data-size="medium"] input').click()
    ok(!!(await until(async () => (await api('/settings')).user.meetings?.screenVideo === 'medium', 5000, 200)), 'a size picked is kept, for every computer')
    await y.ctx.close()
    const z = await sizePicked(kit.url, kit.windowSecret)
    ok(z.picked === 'medium' && /A meeting's screen is recorded when you tick Record the screen too by Start recording, or press Record screen on its floating card\./.test(z.words), 'and shown again as picked, saying when a meeting\'s screen is recorded', z.picked)
    y.p = z.p
    y.ctx = z.ctx
    await y.p.locator('[data-setting="screen-video"] label[data-size="small"] input').click()
    await until(async () => (await api('/settings')).user.meetings?.screenVideo === 'small', 5000, 200)
    await y.ctx.close()
    if (which === 'chromium') {
      const d = await page(b, kit.url, { mode: 'dark' })
      await d.p.waitForSelector('.rail-nav-row', { timeout: 15000 }).catch(() => {})
      await until(async () => { if (!(await d.p.locator('.modal.settings').count())) await d.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'screen-video' } }))); return (await d.p.locator('[data-setting="screen-video"] input:checked').count()) > 0 }, 20000, 1000)
      await d.p.locator('[data-setting="screen-video"]').scrollIntoViewIfNeeded().catch(() => {})
      await shot(d.p, 'video-settings-dark')
      await d.ctx.close()
      const ph = await page(b, kit.url, { phone: true })
      await ph.p.waitForSelector('.phone-tabs, .app', { timeout: 15000 }).catch(() => {})
      await until(async () => { await ph.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'screen-video' } }))); return (await ph.p.locator('[data-setting="screen-video"] input:checked').count()) > 0 }, 20000, 1000)
      await ph.p.locator('[data-setting="screen-video"]').scrollIntoViewIfNeeded().catch(() => {})
      await shot(ph.p, 'video-settings-phone')
      await ph.ctx.close()
    }
  }

  // The call's sound as Bridge AI records it, for the video's sound (a Mac, with a stand-in for it).
  if (IS_MAC) {
    fs.writeFileSync(path.join(kit.bin, 'calltap.json'), JSON.stringify({ level: 3000 }))
    const C = await api('/meetings', { title: 'Call sound' })
    const ac = new AbortController()
    const r = await fetch(`${kit.url}/api/meetings/${C.id}/sound`, { signal: ac.signal })
    const reader = r.body.getReader()
    let got = 0
    const end = Date.now() + 2500
    while (Date.now() < end && got < 16000) { const { value, done: over } = await Promise.race([reader.read(), sleep(3000).then(() => ({ done: true }))]); if (over) break; got += value.length }
    ac.abort()
    await api(`/meetings/${C.id}/stop`, {})
    ok(r.ok && got >= 16000, "the call's sound comes as it's recorded (16 kHz, 16-bit), for the video's sound", { status: r.status, got })
  } else skip("the call's sound for the video", "Bridge AI records a call's sound on a Mac")

  // ---------- In the app ----------
  // (What the screen's picture is asked for as it records, noted: window.__asked.)
  // (And what the encoder is given, window.__recs, and what the screen is asked for, window.__gdm.)
  const noteAsked = () => {
    const was = MediaStreamTrack.prototype.applyConstraints; window.__asked = []; MediaStreamTrack.prototype.applyConstraints = function (c) { const r = was.call(this, c); r.then(() => window.__asked.push({ c, ok: true }), (e) => window.__asked.push({ c, ok: false, e: e?.name })); return r }
    const R = window.MediaRecorder
    window.__recs = []
    if (R) window.MediaRecorder = class extends R { constructor(st, o) { super(st, o); window.__recs.push(o || null) } }
    const gdm = window.MediaDevices?.prototype.getDisplayMedia
    window.__gdm = []
    if (gdm) MediaDevices.prototype.getDisplayMedia = function (c) { window.__gdm.push(c); return gdm.call(this, c) }
  }
  // (cc-record-screen: Record the screen too as it was kept before 3.27.0, ticked.)
  const { ctx, p, errors } = await page(b, kit.url, { store: { 'cc-rail-meetings': true, 'cc-record-screen': true }, before: async (c) => { await c.addInitScript(noteAsked); if (which === 'webkit') await c.addInitScript(toneMic) } })
  await p.waitForSelector('.rail-nav-row', { timeout: 15000 }).catch(() => {})
  const toList = () => until(async () => { await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } }))); return p.locator('.mt-home').isVisible() }, 10000, 1000)
  // (Settings changed on another device: this window looks again when they change here, and goes
  // on once it has the new size, which it tells the card as it changes: the next video is made at
  // the size it has then.)
  const sizeTo = async (k) => {
    await kit.app('/settings', { meetings: { screenVideo: k } }, 'PATCH')
    return p.evaluate((want) => new Promise((done) => {
      const ch = new BroadcastChannel('bridge-meetings')
      const end = (v) => { clearTimeout(tm); ch.close(); done(v) }
      const tm = setTimeout(() => end(false), 8000)
      ch.onmessage = (e) => { if (e.data?.type === 'state' && e.data.size === want) end(true) }
      window.dispatchEvent(new Event('bridge-settings'))
    }), k)
  }
  await toList()
  const choice = p.locator('.pane-head .mt-video-choice input[type=checkbox]')
  await sizeTo('off')
  ok(!!(await until(async () => (await p.locator('.pane-head .mt-video-choice').count()) === 0, 5000, 200)), 'Off: no Record the screen too, though it was ticked before 3.27.0')
  // However a meeting starts (Take notes for a call, Take notes for a calendar event, the menu bar's
  // Start recording, carrying on one that stopped), it records its sound and notes only: no picker,
  // no screen asked for, nothing watched or recorded. With Off (never picked), and with a size picked
  // but Record the screen too not ticked.
  const startsBare = async (how) => {
    const STARTS = [['Take notes for a call', { app: 'Zoom' }], ['Take notes for a calendar event', { title: 'Design review', event: { id: 'ev-1', title: 'Design review', start: new Date().toISOString() } }], ["the menu bar's Start recording", {}]]
    let last = null
    for (const [what, detail] of [...STARTS, ['carrying on the last one', null]]) {
      const gdm0 = await p.evaluate(() => window.__gdm.length)
      await p.evaluate((d) => new Promise((done) => window.dispatchEvent(new CustomEvent('bridge-meeting-start', { detail: { ...d, done } }))), detail || { resume: last })
      const M = await until(async () => (await api('/meetings')).meetings.find((x) => x.status === 'recording'), 15000)
      await sleep(2000)
      const m = M && await api(`/meetings/${M.id}`)
      ok(!!M && (await p.evaluate(() => window.__gdm.length)) === gdm0 && !m.videos?.length && !(await p.locator('.mt-recbar button', { hasText: 'Stop watching the screen' }).count()) && !(await p.locator('.mt-picking-btn').count()), `${how}, ${what}: it records sound and notes only, with no screen asked for`, { M: M?.title, gdm: (await p.evaluate(() => window.__gdm.length)) - gdm0, videos: m?.videos })
      last = M?.id
      await p.locator('.mt-recbar button.danger-soft', { hasText: 'Stop' }).click()
      await until(async () => !(await api('/meetings')).meetings.some((x) => x.status === 'recording'), 15000)
    }
    await toList()
  }
  await startsBare('Off')
  await sizeTo('small')
  ok(!!(await until(() => choice.isVisible(), 5000, 200)) && !(await choice.isChecked()), 'a size picked: Record the screen too beside Start recording, off to begin with (the tick kept before 3.27.0 not read)')
  await startsBare('a size picked, Record the screen too not ticked')
  ok(!!(await until(() => choice.isVisible(), 5000, 200)) && !(await choice.isChecked()), 'and still not ticked')
  await choice.check()
  await shot(p, `${tag}video-choice`)
  const pieces = []
  p.on('request', (r) => { if (r.method() === 'POST' && /\/api\/meetings\/[^/]+\/videos\/[^/]+\?seq=/.test(r.url())) pieces.push(Date.now()) })
  await p.locator('.pane-head button', { hasText: 'Start recording' }).click()
  const R = await until(async () => (await api('/meetings')).meetings.find((x) => x.status === 'recording'), 15000)
  ok(!!R, 'Start recording records')
  const chip = p.locator('.mt-recbar .mt-video-chip')
  ok(!!(await until(() => chip.isVisible(), 15000)), 'the screen picked as it starts, and recorded: the recording bar says so', await p.locator('.mt-recbar').innerText().catch(() => ''))
  // Small (picked): what the encoder is given, and what the screen and the video's own copy of it
  // are asked for.
  const enc = await p.evaluate(() => ({ rec: window.__recs.at(-1), gdm: window.__gdm.at(-1)?.video, asked: window.__asked.find((x) => x.c?.width?.max === 1280 && x.c?.frameRate?.max === 5) || null }))
  ok(enc.rec?.videoBitsPerSecond === 300_000 && enc.rec?.audioBitsPerSecond === 64_000 && enc.gdm?.frameRate?.max === 5 && enc.gdm?.width?.max === 1920 && !!enc.asked, 'Small reaches the encoder: 300 kbit/s for the picture and 64 for the sound, 5 frames a second, at most 1280 wide', enc)
  const vOf = async () => (await api(`/meetings/${R.id}`)).videos?.[0]
  // A piece each time the browser hands one over: here every 2 s; WebKit's MP4 at its encoder's
  // keyframes, which on a busy CI machine came 7 to 8 s apart, its first one only once the screen's
  // first picture had come (14 s after the pick, screen.js's line in the log said). So each piece is
  // waited for as the one before it was, not three in a set time: a piece every few seconds, each
  // saved as it comes (the file as big as the meeting says, the two read together: a piece written
  // between the two reads made them differ).
  const GAP = 12000
  const first = await until(async () => { const v = await vOf(); return v?.bytes > 0 && v }, 2 * GAP)
  const file = first && path.join(dirOf(R.id), `video-${first.id}.${first.ext}`)
  let later = null
  for (let n = 2; first && n <= 3; n++) {
    const was = pieces[n - 2] ?? Date.now()
    if (pieces.length < n && !(await until(() => pieces.length >= n, Math.max(100, was + GAP - Date.now()), 100))) break
    later = await until(async () => { const v = await vOf(); return v?.state === 'recording' && v.bytes > first.bytes && fs.statSync(file).size === v.bytes && v }, 5000, 200)
    if (!later) break
  }
  const gaps = pieces.map((x, i) => (i ? x - pieces[i - 1] : 0)).slice(1)
  ok(!!first && !!later && pieces.length >= 3, `saved as it goes, a piece every few seconds (these ${gaps.map((x) => (x / 1000).toFixed(1)).join(', ')} s apart, at most ${GAP / 1000}), while it records`, { first, now: await vOf(), file: file && fs.statSync(file).size, pieces: pieces.map((x) => x - pieces[0]) })
  ok(/\d+ (KB|MB)/.test(await chip.innerText()) && /as a video on this computer/.test(await chip.getAttribute('title')), 'its size on the recording bar, and that it stays on this computer', { text: await chip.innerText(), title: await chip.getAttribute('title') })
  await shot(p, `${tag}video-recording`)
  // A hot computer: the screen's video lighter, said on the recording bar (with the meeting still
  // recording, and the video too); cooled down, as it was asked for again. (A browser whose screen
  // won't take it isn't said to have it.)
  const askedBefore = await p.evaluate(() => window.__asked.length)
  await api('/system/strain', { thermal: 'serious' })
  const strainNote = p.locator('.mt-recbar .mt-strain')
  const lighter = () => p.evaluate((n) => window.__asked.slice(n).find((x) => x.c?.frameRate?.max === 5 && x.c?.width?.max === 1280) || null, askedBefore)
  await until(async () => (await strainNote.count()) > 0 && (await lighter()), 12000, 200)
  await sleep(500)
  const light = await lighter()
  const hotSaid = (await strainNote.innerText().catch(() => '')).trim()
  if (light?.ok) ok(/^This computer is running hot\. To ease it, Bridge AI is doing less while it records: the screen video is 5 frames a second\. Your sound is recorded as usual\./.test(hotSaid), "a hot computer: the screen's video at 5 frames a second and at most 1280 wide, and the recording bar says so", { hotSaid, asked: await p.evaluate(() => window.__asked) })
  else if (which === 'webkit' && light) ok(/^This computer is running hot\. Bridge AI's recording is already light/.test(hotSaid), "a hot computer, and WebKit's stand-in screen won't take lighter settings: the recording bar says it's hot, not that the video is lighter", { hotSaid, light })
  else ok(false, "a hot computer: the screen's video at 5 frames a second and at most 1280 wide", { hotSaid, asked: await p.evaluate(() => window.__asked) })
  ok((await api(`/meetings/${R.id}`)).status === 'recording' && (await vOf())?.state === 'recording', 'the meeting and its video record on')
  await api('/system/strain', { thermal: 'nominal' })
  ok(!!(await until(async () => (await strainNote.count()) === 0, 12000, 200)), 'cooled down: nothing said')
  if (light?.ok) {
    const lightAt = await p.evaluate((n) => n + window.__asked.slice(n).findIndex((x) => x.c?.frameRate?.max === 5 && x.c?.width?.max === 1280 && !('ideal' in x.c.frameRate)), askedBefore)
    const asWas = await until(async () => (await p.evaluate(() => window.__asked)).slice(lightAt + 1).find((x) => x.ok && x.c?.frameRate?.ideal === 5 && x.c?.width?.max === 1280), 5000, 200)
    ok(!!asWas, 'and the video asked for at its size again (Small: 5 frames a second, 1280 wide)', await p.evaluate(() => window.__asked))
  }
  // (Where it starts in the meeting, for the lines said: from the first piece if no later one came.)
  const v0 = later || first || { t: 0 }
  said(R.id, [['you', v0.t + 1.5, 'Here is the first slide.'], ['them', v0.t + 4.5, 'And the second line, later on.']])
  await sleep(2500)
  await p.locator('.mt-recbar button.danger-soft', { hasText: 'Stop' }).click()
  const V = await until(async () => { const v = await vOf(); return v?.state === 'done' && v }, 20000)
  ok(!!V && V.seconds >= 6 && fs.statSync(file).size === V.bytes, 'stopped with the meeting: done, how long and how big', V)
  ok(!!V && V.ext === 'mp4' && /^video\/mp4/.test(V.type), 'MP4, which this browser makes (as the desktop app, Chrome, Edge and Safari do)', V?.type)

  // Played beside the transcript.
  await until(async () => (await p.locator('.seg button[data-view="video"]').count()) > 0, 15000)
  await p.locator('.seg button[data-view="video"]').click()
  const vid = p.locator('.mt-video-view video.mt-video')
  const loaded = await until(() => vid.evaluate((el) => (el.readyState >= 1 && el.duration > 0 ? { d: el.duration, w: el.videoWidth } : null)).catch(() => null), 15000)
  ok(!!loaded && loaded.d >= 5 && loaded.w > 0 && await p.locator('.mt-transcript:not(.off)').isVisible(), 'the Video view plays it, with the transcript beside it', loaded)
  await shot(p, `${tag}video-playing`)
  const at = () => vid.evaluate((el) => el.currentTime)
  const line = p.locator('.mt-transcript .mt-line', { hasText: 'And the second line' })
  await line.locator('.mt-text').click()
  const jumped = await until(async () => { const s = await at(); return Math.abs(s - 4.5) < 0.8 && s }, 6000, 200)
  ok(jumped !== null, "a click on a line moves the video to when it was said", { at: await at() })
  await p.locator('.mt-transcript .mt-line', { hasText: 'Here is the first slide' }).locator('.mt-t-play').click()
  const back = await until(async () => { const s = await at(); return Math.abs(s - 1.5) < 0.8 && s }, 6000, 200)
  ok(back !== null, "and its time plays it from there", { at: await at() })
  ok(!!(await until(() => p.locator('.mt-transcript .mt-line.now', { hasText: 'Here is the first slide' }).count(), 5000)), 'the line being said as it plays is marked')
  ok(/MP4|WEBM/.test(await p.locator('.mt-video-meta').innerText()) && /Kept on this computer\./.test(await p.locator('.mt-video-meta').innerText()), 'what it is, how big and that it stays on this computer, under it', await p.locator('.mt-video-meta').innerText())
  // In a browser tab (this page, not the app's own window), no Delete video: where that's done.
  const whereSaid = () => p.locator('.mt-video-pane .mt-delete-where').innerText().then((x) => x.trim()).catch(() => '')
  ok(!!(await until(async () => (await whereSaid()) === "Only you can delete a meeting's video: do it in the Bridge AI app on Studio, or on a phone paired with it.", 8000)) && !(await p.locator('.mt-video-pane button', { hasText: 'Delete video' }).count()), "in a browser tab: no Delete video, and it says where that's done", await whereSaid())
  await shot(p, `${tag}video-delete-where`)

  // Remembered on this device.
  await p.reload()
  await p.waitForSelector('.rail-nav-row', { timeout: 15000 }).catch(() => {})
  await toList()
  ok(await choice.isChecked().catch(() => false), 'the choice is kept')

  // The disk nearly full while it records: said on the recording bar, then on the meeting.
  await p.locator('.pane-head button', { hasText: 'Start recording' }).click()
  const R2 = await until(async () => (await api('/meetings')).meetings.find((x) => x.status === 'recording'), 15000)
  await until(() => chip.isVisible(), 15000)
  await until(async () => (await api(`/meetings/${R2.id}`)).videos?.[0]?.bytes > 0, 12000)
  await keepFree(1e9)
  const note = p.locator('.mt-recbar .mt-screen-note')
  ok(!!(await until(async () => /The screen stopped being recorded: Stopped with .* free on this computer's disk/.test(await note.innerText().catch(() => '')), 12000)) && !(await chip.isVisible()), 'the disk nearly full: it stops recording the screen, and the recording bar says why', await p.locator('.mt-recbar').innerText().catch(() => ''))
  await shot(p, `${tag}video-disk-full`)
  ok((await api(`/meetings/${R2.id}`)).status === 'recording', 'and the meeting records on')
  await p.locator('.mt-recbar button.danger-soft', { hasText: 'Stop' }).click()
  await keepFree(0)
  ok(!!(await until(async () => /The video of the screen ends at .*Stopped with .* free/.test(await p.locator('.mt-video-why').first().innerText().catch(() => '')), 15000)), 'the meeting says why its video ends early', await p.locator('.mt-page').innerText().catch(() => ''))
  // Its details say how much room the video takes, a click from the Video view (Delete video there).
  // (In the header's line under its name, which a narrow window cuts short: there by its words.)
  const room = p.locator('.mt-video-room')
  ok(!!(await until(async () => /^[\d.,]+ (KB|MB)$/.test(((await room.count()) ? await room.first().textContent({ timeout: 1000 }).catch(() => '') : '').trim()), 10000, 200)), "the meeting's details say how big its video of the screen is", { chip: await room.first().textContent({ timeout: 1000 }).catch(() => ''), head: await p.locator('.mt-view').first().innerText().then((x) => x.slice(0, 400)).catch(() => ''), videos: (await api(`/meetings/${R2.id}`)).videos })
  // In the app's own window: Delete video, asked first, takes it.
  {
    const w = await page(b, kit.url, { store: { 'cc-rail-meetings': true }, before: (c) => asWindow(c, kit.windowSecret) })
    await w.p.waitForSelector('.rail-nav-row', { timeout: 15000 }).catch(() => {})
    await until(async () => { await w.p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id } })), R2.id); return (await w.p.locator('.seg button[data-view="video"]').count()) > 0 }, 15000, 1000)
    await w.p.locator('.seg button[data-view="video"]').click()
    const del = w.p.locator('.mt-video-pane button', { hasText: 'Delete video' })
    ok(!!(await until(() => del.isVisible(), 8000)) && !(await w.p.locator('.mt-video-pane .mt-delete-where').count()), "in the app's own window: Delete video, and nothing said about where", await w.p.locator('.mt-video-pane').innerText().catch(() => ''))
    let asked = null
    w.p.on('dialog', (d) => { asked = d.message(); d.dismiss().catch(() => {}) })
    await del.click()
    ok(!!(await until(async () => !(await api(`/meetings/${R2.id}`)).videos?.some((x) => x.bytes > 0), 8000)) && asked === null && /Deleted the video\./.test(await w.p.locator('.undo-note').innerText({ timeout: 4000 }).catch(() => '')), 'Delete video takes it, with no question: the note has Undo, and Recently Deleted keeps it', { asked, videos: (await api(`/meetings/${R2.id}`)).videos })
    ok(!w.errors.length, 'no page errors in the window', w.errors)
    await w.ctx.close()
  }

  // ---------- Off ----------
  await toList()
  await sizeTo('off')
  ok(!!(await until(async () => (await p.locator('.pane-head .mt-video-choice').count()) === 0, 5000, 200)), 'Off: no Record the screen too')
  const gdmBefore = await p.evaluate(() => window.__gdm.length)
  await p.locator('.pane-head button', { hasText: 'Start recording' }).click()
  const R00 = await until(async () => (await api('/meetings')).meetings.find((x) => x.status === 'recording'), 15000)
  await sleep(2500)
  ok(!!R00 && !(await api(`/meetings/${R00.id}`)).videos?.length && (await p.evaluate(() => window.__gdm.length)) === gdmBefore && (await chip.count()) === 0, 'and a recording starts without picking a screen to record, though it was ticked')
  // Watching a screen is apart from its video: with Off, its pictures are kept, and no video is made.
  const bar = p.locator('.mt-recbar')
  await bar.locator('button', { hasText: 'Watch a screen' }).click()
  ok(!!(await until(() => bar.locator('button', { hasText: 'Capture' }).isVisible(), 15000)), 'Off: Watch a screen watches it', await bar.innerText().catch(() => ''))
  await bar.locator('button', { hasText: 'Capture' }).click()
  const kept = await until(async () => { const m = await api(`/meetings/${R00.id}`); return m.captures?.length > 0 && m }, 10000, 300)
  await sleep(2500)
  ok(!!kept && !(await api(`/meetings/${R00.id}`)).videos?.length && (await chip.count()) === 0 && !fs.readdirSync(dirOf(R00.id)).some((f) => /^video-/.test(f)), 'and its pictures are kept, with no video of it', { captures: kept?.captures?.length, videos: (await api(`/meetings/${R00.id}`)).videos })
  await shot(p, `${tag}video-off-watching`)
  // Record the screen on the recording bar, with Off: this meeting's screen, at Small.
  const recordBar = bar.locator('button', { hasText: 'Record the screen' })
  ok(await recordBar.isVisible().catch(() => false), 'Off: the recording bar still has Record the screen, for this meeting')
  const recsBefore = await p.evaluate(() => window.__recs.length)
  await recordBar.click()
  const vOff = await until(async () => { const v = (await api(`/meetings/${R00.id}`)).videos?.[0]; return v?.bytes > 0 && v }, 2 * GAP)
  const offRec = await p.evaluate((n) => window.__recs.slice(n).at(-1), recsBefore)
  ok(!!vOff && vOff.size === 'small' && offRec?.videoBitsPerSecond === 300_000 && !!(await until(() => chip.isVisible(), 5000)), 'pressed, it records this meeting\'s screen at Small', { vOff, offRec })
  await bar.locator('button.danger-soft', { hasText: 'Stop' }).click()
  await until(async () => (await api(`/meetings/${R00.id}`)).status !== 'recording', 15000)
  await toList()
  await p.locator('.pane-head button', { hasText: 'Start recording' }).click()
  const R0 = await until(async () => (await api('/meetings')).meetings.find((x) => x.status === 'recording'), 15000)
  await sleep(1500)
  ok(!!R0 && !(await api(`/meetings/${R0.id}`)).videos?.length, 'another recording starts with Off: no screen picked')

  // ---------- The floating card: Record screen, its size, and stopped ----------
  // The card (in the same browser, so it hears this window). Watch screen and Record screen there
  // send the click to the window recording (the desktop app: main.js bridge:float-watch), told here
  // as the app tells it: bridge-watch-screen, with video for Record screen.
  const card = await ctx.newPage()
  card.on('pageerror', (e) => errors.push(`card: ${e.message}`))
  await card.addInitScript(() => { window.__watch = []; window.bridgeApp = { floatWatch: async (o) => { window.__watch.push(o || null); return true } } })
  await card.setViewportSize({ width: 360, height: 560 })
  await card.goto(`${kit.url}/?float=1`)
  await card.waitForSelector('.float-card', { timeout: 10000 }).catch(() => {})
  await card.hover('.float-card .fc-head')
  const recChip = card.locator('.fc-modes .fc-film')
  const watchChip = card.locator('.fc-modes button.fc-watch', { hasText: 'Watch a screen' })
  ok(!!(await until(() => watchChip.isVisible(), 10000)) && /Record screen/.test(await recChip.innerText().catch(() => '')), 'Off: the card has Watch screen, and Record screen for this meeting')
  // (A click the card sends to the window recording, as the app sends it: the picker needs one.)
  const asApp = (video) => p.evaluate((v) => { const x = document.createElement('button'); x.id = 'as-app'; x.style.cssText = 'position:fixed;left:0;top:0;width:6px;height:6px;opacity:.01;z-index:99999'; x.onclick = () => { x.remove(); window.dispatchEvent(new CustomEvent('bridge-watch-screen', { detail: { done: () => {}, ...(v ? { video: true } : {}) } })) }; document.body.append(x) }, video).then(() => p.click('#as-app'))
  // Watch screen on the card, with Off: one tap, and the screen is watched for its pictures, with no video.
  const watchedBefore = await p.evaluate(() => window.__gdm.length)
  await watchChip.click()
  const toldWatch = await until(() => card.evaluate(() => window.__watch.length && window.__watch.at(-1) === null && 'watch'), 5000, 100)
  await asApp(false)
  const watching = card.locator('.fc-modes button.fc-watch.on', { hasText: 'Watching' })
  const notesOnly = card.locator('.fc-modes button.fc-watch.on')
  ok(!!toldWatch && !!(await until(() => watching.isVisible(), 15000)) && (await p.evaluate(() => window.__gdm.length)) === watchedBefore + 1 && (await p.evaluate(() => window.__gdm.at(-1)?.video?.frameRate?.max)) === 5 && !(await api(`/meetings/${R0.id}`)).videos?.length, 'Watch screen on the card: one tap watches the screen for its pictures, with no video', await card.locator('.fc-modes').innerText().catch(() => ''))
  await card.hover('.float-card .fc-head')
  await notesOnly.click()
  ok(!!(await until(() => card.locator('.fc-modes[data-state="notes"] button.fc-watch', { hasText: 'Watch a screen' }).isVisible(), 8000)), 'and a tap on Watching stops it')
  await sizeTo('medium')
  ok(!!(await until(async () => /Record screen/.test(await recChip.innerText().catch(() => '')), 6000, 200)), 'a size picked: Record screen beside Watch screen, while the meeting records without its screen')
  await card.hover('.float-card .fc-head')
  await shot(card, `${tag}video-card`)
  await recChip.click()
  const told = await until(() => card.evaluate(() => window.__watch.at(-1)), 5000, 100)
  // (As a click in that window, as the app sends it: the picker needs one.)
  await p.evaluate((video) => { const x = document.createElement('button'); x.id = 'as-app'; x.style.cssText = 'position:fixed;left:0;top:0;width:6px;height:6px;opacity:.01;z-index:99999'; x.onclick = () => { x.remove(); window.dispatchEvent(new CustomEvent('bridge-watch-screen', { detail: { done: () => {}, video } })) }; document.body.append(x) }, told?.video === true)
  await p.click('#as-app')
  const v3 = await until(async () => { const v = (await api(`/meetings/${R0.id}`)).videos?.[0]; return v?.bytes > 0 && v }, 2 * GAP)
  ok(told?.video === true && !!v3 && v3.size === 'medium', "Record screen on the card: a screen picked, watched and recorded, at the size Settings has", { told, v3 })
  const med = await p.evaluate(() => ({ rec: window.__recs.at(-1), asked: window.__asked.filter((x) => x.c?.width?.max === 1920 && x.c?.frameRate?.max === 10).length }))
  ok(med.rec?.videoBitsPerSecond === 700_000 && med.rec?.audioBitsPerSecond === 96_000 && med.asked > 0, 'Medium reaches the encoder: 700 kbit/s for the picture and 96 for the sound, 10 frames a second, at most 1920 wide', med)
  const filming = card.locator('.fc-modes .fc-film.on')
  ok(!!(await until(async () => /^Screen · [\d.,]+ (KB|MB)$/.test((await filming.innerText().catch(() => '')).trim()), 10000, 200)), 'the card says the screen is being recorded, and how big it is so far', await filming.innerText().catch(() => ''))
  await card.hover('.float-card .fc-head')
  await shot(card, `${tag}video-card-recording`)
  if (which === 'chromium') {
    // (Dark, as the card follows the main window's Appearance.)
    const look = (mode) => p.evaluate((m) => { const v = JSON.parse(localStorage.getItem('cc-appearance') || '{}'); localStorage.setItem('cc-appearance', JSON.stringify({ ...v, mode: m })) }, mode)
    await look('dark')
    await sleep(500)
    await card.hover('.float-card .fc-head')
    await shot(card, 'video-card-recording-dark')
    await look('light')
    await sleep(300)
  }
  // Stopped from the card: what was recorded is kept, the screen is still watched, and the meeting's
  // sound records on.
  const heard = () => fs.readdirSync(dirOf(R0.id)).filter((f) => /^audio-you.*\.wav$/.test(f)).reduce((n, f) => n + fs.statSync(path.join(dirOf(R0.id), f)).size, 0)
  const heard0 = heard()
  await card.hover('.float-card .fc-head')
  await filming.click()
  const ended3 = await until(async () => { const v = (await api(`/meetings/${R0.id}`)).videos?.find((x) => x.id === v3.id); return v?.state === 'done' && v }, 20000)
  ok(!!ended3 && ended3.bytes > 0 && fs.statSync(path.join(dirOf(R0.id), `video-${ended3.id}.${ended3.ext}`)).size === ended3.bytes && !ended3.why, 'stopped on the card: the video ends, and what was recorded is kept', ended3)
  ok(!!(await until(async () => /Record screen/.test(await recChip.innerText().catch(() => '')), 6000, 200)) && await watching.isVisible(), 'and the card has Record screen again, the screen still watched')
  await sleep(1500)
  ok((await api(`/meetings/${R0.id}`)).status === 'recording' && heard() > heard0, "the meeting's sound records on, apart from the screen's video", { before: heard0, now: heard() })
  // Again, while it watches: a new video from now, here Full quality.
  await sizeTo('full')
  await card.hover('.float-card .fc-head')
  await recChip.click()
  const v4 = await until(async () => (await api(`/meetings/${R0.id}`)).videos?.find((x) => x.id !== v3.id && x.state === 'recording' && x.bytes > 0), 2 * GAP)
  const full = await p.evaluate(() => window.__recs.at(-1))
  ok(!!v4 && v4.size === 'full' && full?.videoBitsPerSecond === 2_500_000 && full?.audioBitsPerSecond === 96_000, 'Record screen again, while it watches: a new video from now, Full quality reaching the encoder (2.5 Mbit/s)', { v4, full })

  // ---------- A phone: the screen being recorded, and stopped from there ----------
  const ph = await page(b, kit.url, { phone: true, store: { 'cc-rail-meetings': true }, before: (c) => (which === 'webkit' ? c.addInitScript(toneMic) : null) })
  await ph.p.waitForSelector('.phone-tabs, .app', { timeout: 15000 }).catch(() => {})
  const there = ph.p.locator('.mt-elsewhere .mt-elsewhere-video')
  await until(async () => { await ph.p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id } })), R0.id); return there.isVisible() }, 15000, 1000)
  ok(/^Screen · [\d.,]+ (KB|MB)$/.test((await there.innerText().catch(() => '')).trim()), 'a phone sees the screen being recorded on the computer, and how big it is so far', await ph.p.locator('.mt-elsewhere').innerText().catch(() => ''))
  await shot(ph.p, `${tag}video-phone`)
  await there.locator('button').click()
  const ended4 = await until(async () => { const v = (await api(`/meetings/${R0.id}`)).videos?.find((x) => x.id === v4.id); return v?.state === 'done' && v }, 20000)
  ok(!!ended4 && ended4.bytes > 0 && !ended4.why && (await api(`/meetings/${R0.id}`)).status === 'recording', 'stopped from the phone: the computer ends the video, keeping it, and the meeting records on', ended4)
  ok(!!(await until(async () => (await there.count()) === 0, 10000, 300)) && !!(await until(async () => /Record screen/.test(await recChip.innerText().catch(() => '')), 6000, 200)), 'and the phone and the card say so')
  ok(withoutCutOff(ph.errors).length === 0, 'no page errors on the phone', ph.errors)
  await ph.ctx.close()

  // ---------- Not possible: said on the card once, and the sound goes on ----------
  await keepFree(1e9)
  await card.hover('.float-card .fc-head')
  await recChip.click()
  const cardErr = card.locator('.float-card > .error-text')
  ok(!!(await until(async () => /^The screen isn't being recorded: Only .* is free on this computer's disk.* Your sound is recorded as usual\.$/.test(await cardErr.innerText().catch(() => '')), 10000, 200)), "the disk nearly full: the card says why the screen isn't recorded, and that the sound is", await cardErr.innerText().catch(() => ''))
  await card.hover('.float-card .fc-head')
  await shot(card, `${tag}video-card-not-possible`)
  await keepFree(0)
  const heard1 = heard()
  await sleep(1500)
  ok((await api(`/meetings/${R0.id}`)).status === 'recording' && heard() > heard1 && (await api(`/meetings/${R0.id}`)).videos.every((x) => x.state !== 'recording'), 'and the meeting records on, its sound too')
  // Off while it records: Record screen stays on the card and the recording bar, for this meeting.
  await sizeTo('off')
  await sleep(800)
  ok(/Record screen/.test(await recChip.innerText().catch(() => '')) && await p.locator('.mt-recbar button', { hasText: 'Record the screen' }).isVisible().catch(() => false), 'Off while it records: Record screen still on the card and the recording bar, for this meeting')
  await card.close()
  await p.locator('.mt-recbar button.danger-soft', { hasText: 'Stop' }).click()
  await until(async () => (await api(`/meetings/${R0.id}`)).status !== 'recording', 15000)
  await sizeTo('small')
  ok(withoutCutOff(errors).length === 0, 'no page errors', errors)
  await ctx.close()

  // ---------- Where the screen can't be recorded ----------
  const without = async (what, init, o = {}) => {
    const x = await page(b, kit.url, { store: { 'cc-rail-meetings': true, 'cc-record-screen-on': true }, ...o, before: (c) => c.addInitScript(init) })
    await x.p.waitForSelector('.rail-nav-row, .phone-tabs, .app', { timeout: 15000 }).catch(() => {})
    await until(async () => { await x.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } }))); return x.p.locator('.mt-home').isVisible() }, 10000, 1000)
    ok(await x.p.locator('.mt-home').isVisible() && (await x.p.locator('.mt-video-choice').count()) === 0, `${what}: no Record the screen too`)
    await x.ctx.close()
  }
  await without('a browser that can\'t share a screen', () => { try { delete MediaDevices.prototype.getDisplayMedia } catch { /* none */ } })
  await without('a phone (its browser shares no screen)', () => {}, { phone: true })
  await without('a browser that can\'t make a video', () => { try { delete window.MediaRecorder } catch { /* none */ } })

  // The desktop app on a Mac (stood in for) that needs Screen Recording to record the screen, and
  // doesn't have it: what to turn on. With macOS's own picker (15 and later), nothing.
  for (const picker of [false, true]) {
    const x = await page(b, kit.url, { store: { 'cc-rail-meetings': true, 'cc-record-screen-on': true }, before: async (c) => {
      await c.addInitScript(() => { window.bridgeApp = { desktop: true, platform: 'darwin' } })
      await c.route('**/api/calls/screen*', (r) => r.fulfill({ json: { allowed: false, started: new Date().toISOString(), picker } }))
    } })
    await x.p.waitForSelector('.rail-nav-row', { timeout: 15000 }).catch(() => {})
    await until(async () => { await x.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } }))); return x.p.locator('.mt-home').isVisible() }, 10000, 1000)
    const allow = x.p.locator('.mt-home .mt-video-allow')
    if (!picker) {
      ok(!!(await until(async () => /Screen Recording/.test(await allow.innerText().catch(() => '')), 8000)) && await allow.locator('button', { hasText: 'Open it' }).isVisible(), "the desktop app on a Mac without Screen Recording: Record the screen too says what to turn on, with Open it", await x.p.locator('.mt-home').innerText().catch(() => ''))
      // The header keeps its name, its tabs and Start recording beside the choice.
      const head = await x.p.evaluate(() => { const h = document.querySelector('.pane-head').getBoundingClientRect(); return [...document.querySelectorAll('.pane-head h2, .pane-head .mt-video-choice, .pane-head .btn.primary')].map((e) => { const r = e.getBoundingClientRect(); return { t: e.innerText.trim(), w: Math.round(r.width), in: r.right <= h.right + 1 && r.width > 0 } }) })
      ok(head.length === 3 && head.every((e) => e.in && e.w > 20), 'and the header keeps its name, the choice and Start recording, whole', head)
      await shot(x.p, `${tag}video-screen-recording`)
    } else {
      await sleep(1500)
      ok(await x.p.locator('.mt-video-choice').isVisible() && (await allow.count()) === 0, "with macOS's own picker, which needs no Screen Recording: nothing to turn on")
    }
    await x.ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
  relay.stop()
}
process.exit(done().fail ? 1 : 0)
