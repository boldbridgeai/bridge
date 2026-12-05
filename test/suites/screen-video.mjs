// The screen's video between Bridge AI Screen and the page that sends it on (Remote Screen's capture
// page on a Mac; Watch a screen on macOS 14): native/bridgecapture.swift's H.264 from the Mac's own
// encoder (VideoToolbox), decoded in the page by src/components/remote/helperStream.js (WebCodecs), in
// Chromium (what Electron is) and WebKit. Made-up frames only (bridgecapture --test: it never looks
// at the screen, and nothing asks macOS anything).
//   - bridgecapture at 4K (3840 x 2400) and 30 a second: its settings (avcC) first, a key frame first,
//     the frames in time, about 30 a second (Chromium's run), and "key" on its stdin bringing a key
//     frame next.
//   - In the page, with the app's side stood in for (bridgeApp.remote: the same messages main.js
//     hands it): those frames decoded, at 4K, into the stream's track, about 30 a second in Chromium,
//     and each one taken (frameDone); a page whose browser can't decode it asks for JPEG pictures
//     instead, which it draws; a decoder that refuses the stream after all brings JPEG pictures on the
//     same track; stopping the track lets the stream go.
// How fast is Chromium's run to check; WebKit's checks it all works, at 4K, and prints how fast. Only
// the app's own Chromium decodes this stream (Remote Screen's capture page and Watch a screen, in
// Electron): the phone's app never does (it sees a screen by WebRTC, or the relay's pictures), so
// WebKit's speed here says nothing about the app. And WebKit's run on CI is on GitHub's macOS
// runners, virtual Macs whose encoder runs in software, about 11 a second at 4K.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { ROOT, OUT, IS_MAC, checks, until, sleep, browser } from '../lib/harness.mjs'

const { ok, skip, done } = checks('screen-video')
// (A folder for each browser: Chromium's and WebKit's runs go at once.)
const WEBKIT = process.env.BRIDGE_TEST_BROWSER === 'webkit'
const DIR = path.join(OUT, `screen-video-${WEBKIT ? 'webkit' : 'chromium'}`)
fs.rmSync(DIR, { recursive: true, force: true })
fs.mkdirSync(DIR, { recursive: true })

// bridgecapture's messages ([len][kind][body]), as main.js reads them: config, chunk, jpeg.
function reader(onMessage) {
  let buf = Buffer.alloc(0)
  return (d) => {
    buf = Buffer.concat([buf, d])
    while (buf.length >= 5) {
      const len = buf.readUInt32BE(0)
      if (buf.length < 4 + len) break
      const kind = buf[4]
      const b = buf.subarray(5, 4 + len)
      if (kind === 2) { const n = b[8]; onMessage({ kind: 'config', w: b.readUInt32BE(0), h: b.readUInt32BE(4), codec: b.subarray(9, 9 + n).toString('latin1'), description: Buffer.from(b.subarray(9 + n)) }) } else if (kind === 3) onMessage({ kind: 'chunk', key: b[0] === 1, ts: Number(b.readBigUInt64BE(1)), data: Buffer.from(b.subarray(9)) })
      else if (kind === 1) onMessage({ kind: 'jpeg', w: b.readUInt32BE(0), h: b.readUInt32BE(4), data: Buffer.from(b.subarray(8)) })
      buf = buf.subarray(4 + len)
    }
  }
}

if (!IS_MAC) skip('the screen\'s video from Bridge AI Screen', 'macOS only (its encoder is the Mac\'s)')
else if (spawnSync('swiftc', ['--version']).status !== 0 && !process.env.CI) skip('the screen\'s video from Bridge AI Screen', 'no swiftc here (Xcode\'s command line tools)')
else {
  let b = null
  let server = null
  try {
    const built = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'calltap.js'), DIR, '--only', 'bridgecapture', '--strict'], { encoding: 'utf8' })
    const bin = path.join(DIR, 'bridgecapture')
    ok(built.status === 0 && fs.existsSync(bin), 'bridgecapture builds', built.stderr)
    // Three seconds of made-up 4K, as Bridge AI Screen would hand it on.
    const take = (args, ms, after = null) => new Promise((resolve) => {
      const p = spawn(bin, [...args, '--test'], { stdio: ['pipe', 'pipe', 'pipe'] })
      const msgs = []
      let said = ''
      p.stderr.on('data', (d) => { said += d })
      p.stdout.on('data', reader((m) => msgs.push({ ...m, at: Date.now() })))
      if (after) setTimeout(() => after(p), after.at)
      setTimeout(() => { p.stdin.end(); setTimeout(() => { try { p.kill() } catch { /* gone */ } resolve({ msgs, said }) }, 200) }, ms)
    })
    const t0 = Date.now()
    const keyAt = { at: 1500 }
    let asked = 0
    const run = await take(['stream', 'screen:1', '3840', '2400', '30', '75', 'h264'], 3000, Object.assign((p) => { asked = Date.now(); p.stdin.write('key\n') }, keyAt))
    const cfg = run.msgs.find((m) => m.kind === 'config')
    const chunks = run.msgs.filter((m) => m.kind === 'chunk')
    const ready = (() => { try { return JSON.parse(run.said.split('\n')[0]) } catch { return null } })()
    const fps = chunks.length / ((chunks.at(-1)?.at - chunks[0]?.at) / 1000 || 1)
    const bytes = chunks.reduce((n, c) => n + c.data.length, 0)
    ok(ready?.codec === 'h264' && ready.w === 3840 && ready.h === 2400 && /^avc1\.64/.test(cfg?.codec || '') && cfg.w === 3840 && run.msgs[0].kind === 'config' && chunks[0]?.key && chunks.every((c, i) => !i || c.ts > chunks[i - 1].ts), 'bridgecapture: H.264 from the Mac\'s own encoder at 4K, its settings first, a key frame first, the frames in time', { ready, codec: cfg?.codec, n: chunks.length })
    if (!WEBKIT) ok(fps > 20, `about 30 a second at 4K (${fps.toFixed(1)})`, fps)
    ok(chunks.some((c) => c.key && c.at >= asked && c.at - asked < 500) && asked > t0, '"key" on its stdin: a key frame next', chunks.filter((c) => c.key).map((c) => c.at - asked))
    console.log(`bridgecapture --test 4K: ${fps.toFixed(1)} fps, ${((bytes * 8) / 3 / 1e6).toFixed(2)} Mbps (made-up frames, which compress far better than a real screen)`)
    const jpg = await take(['stream', 'screen:1', '640', '400', '10', '75', 'jpeg'], 1200)
    ok(jpg.msgs.length >= 5 && jpg.msgs.every((m) => m.kind === 'jpeg' && m.data[0] === 0xff), 'asked for JPEG: pictures, as before', jpg.msgs.length)

    // The page, at 127.0.0.1 (a secure context, as the app's pages are): helperStream.js, with the
    // app's side stood in for. The test hands it the messages above at their own pace.
    const mod = fs.readFileSync(path.join(ROOT, 'src', 'components', 'remote', 'helperStream.js'), 'utf8')
    const html = `<!doctype html><meta charset="utf-8"><video id="v" muted playsinline autoplay></video><script type="module">
// (A decoder's errors kept, to say what went wrong; __breakDecoder makes one refuse, as a computer
// whose decoder can't take the stream would.)
const VD = window.VideoDecoder
if (VD) {
  window.VideoDecoder = class extends VD {
    constructor(init) { const err = (e) => { (window.__decErr ||= []).push(String(e)); init.error(e) }; super({ output: init.output, error: err }); this.__err = err }
    configure(c) { if (window.__breakDecoder) { setTimeout(() => this.__err(new DOMException('made up', 'OperationError'))); return } return super.configure(c) }
  }
}
${mod.replace(/^export /gm, '')}
const handlers = {}
window.__done = 0
window.__asked = null
window.__asks = []
window.__stops = []
let n = 0
window.bridgeApp = { remote: {
  stream: async (o) => { window.__asked = o; window.__asks.push(o.codec); return { sid: 's' + (++n), w: o.codec === 'jpeg' ? 640 : 3840, h: o.codec === 'jpeg' ? 400 : 2400, codec: o.codec } },
  stopStream: async (sid) => { window.__stopped = true; window.__stops.push(sid); return true },
  frameDone: () => { window.__done++ },
  onFrame: (sid, fn, onEnd) => { handlers.fn = fn; handlers.end = onEnd; return () => { handlers.fn = null } },
} }
window.__feed = (list) => { for (const m of list) handlers.fn?.({ ...m, data: m.data && Uint8Array.from(atob(m.data), (c) => c.charCodeAt(0)), description: m.description && Uint8Array.from(atob(m.description), (c) => c.charCodeAt(0)) }) }
// What the stream carries, counted as a page using it would see it: read off its track where the
// browser can (Chromium's MediaStreamTrackProcessor), else played in a <video>. (Chromium's headless
// shell, which these tests use, can't play a generator's track in a <video>; Electron can.)
window.__start = async () => {
  const s = await helperStream('screen:1', { w: 3840, h: 2400, fps: 30 })
  window.__stream = s
  window.__shown = 0
  window.__size = [0, 0]
  const t = s.getVideoTracks()[0]
  if (typeof MediaStreamTrackProcessor === 'function') {
    const r = new MediaStreamTrackProcessor({ track: t }).readable.getReader()
    ;(async () => { for (;;) { const { value, done } = await r.read().catch(() => ({ done: true })); if (done) break; window.__shown++; window.__size = [value.displayWidth, value.displayHeight]; value.close() } })()
  } else {
    const v = document.getElementById('v')
    v.srcObject = s
    const each = () => { window.__shown++; window.__size = [v.videoWidth, v.videoHeight]; v.requestVideoFrameCallback(each) }
    v.requestVideoFrameCallback(each)
    v.play().catch(() => {})
  }
  return { codec: s.codec, generator: typeof MediaStreamTrackGenerator === 'function', decoder: typeof VideoDecoder === 'function' }
}
window.__ready = true
</script>`
    server = http.createServer((q, s) => { s.writeHead(200, { 'content-type': 'text/html' }); s.end(html) })
    await new Promise((r) => server.listen(0, '127.0.0.1', r))
    const url = `http://127.0.0.1:${server.address().port}/`
    let which
    ;({ b, which } = await browser())
    const ctx = await b.newContext()
    const p = await ctx.newPage()
    const errs = []
    p.on('pageerror', (e) => errs.push(String(e)))
    await p.goto(url)
    await p.waitForFunction(() => window.__ready === true)
    const info = await p.evaluate(() => window.__start())
    const enc = (m) => ({ ...m, data: m.data ? m.data.toString('base64') : undefined, description: m.description ? m.description.toString('base64') : undefined })
    if (info.codec === 'h264') {
      // Fed at its own pace (30 a second), in the order it came.
      const start = Date.now()
      const all = run.msgs.filter((m) => m.kind !== 'jpeg')
      for (let i = 0; i < all.length; i += 3) {
        await p.evaluate((list) => window.__feed(list), all.slice(i, i + 3).map(enc))
        const due = start + ((all[Math.min(i + 3, all.length - 1)].at - all[0].at))
        if (due > Date.now()) await sleep(due - Date.now())
      }
      // (WebKit: frames on the track, at 4K, rather than how many: see the top.)
      const enough = WEBKIT ? 1 : 20
      await until(() => p.evaluate((n) => window.__shown >= n, enough), 8000, 100)
      await until(() => p.evaluate((n) => window.__done >= n, all.length), 5000, 100)
      const got = await p.evaluate(() => ({ shown: window.__shown, done: window.__done, w: window.__size[0], h: window.__size[1], asked: window.__asked, decErr: window.__decErr || null }))
      const secs = (Date.now() - start) / 1000
      ok(got.w === 3840 && got.h === 2400 && got.shown >= enough && got.done === all.length && got.asked.codec === 'h264' && !got.decErr && !errs.length, `${which}: the Mac's H.264 decoded in the page (WebCodecs), at 4K, into the stream's track${info.generator ? ' (frames straight into a track of its own)' : ' (drawn into a canvas)'}${WEBKIT ? '' : ', about 30 a second'}; each message taken`, { got, info, errs })
      console.log(`${which}: ${got.shown} of ${chunks.length} frames shown in ${secs.toFixed(1)} s (${(got.shown / secs).toFixed(1)} a second) at 4K, ${info.generator ? 'MediaStreamTrackGenerator' : 'canvas'}`)
    } else {
      const pics = jpg.msgs.slice(0, 5)
      await p.evaluate((list) => window.__feed(list), pics.map(enc))
      await until(() => p.evaluate(() => window.__done >= 5 && window.__shown >= 1), 5000, 100)
      const got = await p.evaluate(() => ({ done: window.__done, asked: window.__asked, shown: window.__shown, size: window.__size }))
      ok(got.asked.codec === 'jpeg' && got.done === 5 && got.shown >= 1 && got.size[0] === 640 && !errs.length, `${which}: this browser can't decode the Mac's H.264 here, so it asks for JPEG pictures and draws them`, { got, info, errs })
    }
    await p.evaluate(() => window.__stream.getVideoTracks()[0].stop())
    ok(await p.evaluate(() => window.__stops.join() === 's1'), `${which}: stopping its track lets the stream go`)
    if (info.codec === 'h264') {
      // A decoder that refuses the stream after all: JPEG pictures on the same track instead.
      await p.evaluate(() => { window.__breakDecoder = true; window.__asks = []; window.__stops = []; window.__done = 0 })
      const info2 = await p.evaluate(() => window.__start())
      await p.evaluate((list) => window.__feed(list), run.msgs.filter((m) => m.kind === 'config').slice(0, 1).map(enc))
      await until(() => p.evaluate(() => window.__asks.length >= 2), 3000, 50)
      for (const m of jpg.msgs.slice(0, 8)) { await p.evaluate((list) => window.__feed(list), [enc(m)]); await sleep(100) } // (as they come, ten a second)
      await until(() => p.evaluate(() => window.__shown >= 1 && window.__done >= 9), 5000, 100)
      const fb = await p.evaluate(() => ({ asks: window.__asks, stops: window.__stops, shown: window.__shown, size: window.__size, codec: window.__stream.codec, live: window.__stream.getVideoTracks()[0].readyState }))
      ok(info2.codec === 'h264' && fb.asks.join() === 'h264,jpeg' && fb.stops.join() === 's2' && fb.codec === 'jpeg' && fb.shown >= 1 && fb.size[0] === 640 && fb.live === 'live', `${which}: a decoder that refuses the stream: the H.264 one let go, JPEG pictures asked for, and shown on the same track`, fb)
      await p.evaluate(() => window.__stream.getVideoTracks()[0].stop())
    }
    await ctx.close()
  } catch (e) { ok(false, `crashed: ${e.stack}`) } finally {
    await b?.close().catch(() => {})
    server?.close()
  }
}
process.exit(done().fail ? 1 : 0)
