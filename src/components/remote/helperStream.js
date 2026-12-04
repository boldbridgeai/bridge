// A Mac's screen or window as Bridge AI Screen takes it (the helper app that holds Screen Recording:
// desktop/remote.js stream, native/bridgecapture.swift), made into a stream this page uses like any
// other. Remote Screen's capture page takes the screen this way on a Mac (Capture.jsx), and so does
// Watch a screen on macOS 14 (meetings/recording.jsx), where macOS has no picker of its own. Bridge AI
// itself never records the screen, so nothing an agent runs as Bridge AI can either.
// What comes: H.264 from the Mac's own encoder, decoded here with WebCodecs (the Mac's hardware
// decoder), each frame put straight into a track of its own (MediaStreamTrackGenerator) or, where
// there's none, drawn into a canvas whose own stream it is; or, where this page can't decode it (or
// the Mac can't encode it), JPEG pictures, drawn into a canvas. A decoder that refuses after all (this
// computer's can't take that stream) turns it into JPEG pictures on the same track, once. The stream
// ends ('ended' on its track)
// when the helper's does: the screen locked, the window closed, Screen Recording turned off. Stopping
// its track, or stopDraw(), lets the helper's go.
export const canHelperStream = () => typeof window.bridgeApp?.remote?.stream === 'function'

// Most a picture is, each side: a 4K screen's, as Chromium's own capture was.
const MOST = { w: 3840, h: 2400 }
const fit = (w, h) => {
  if (!(w > 0) || !(h > 0)) return { ...MOST }
  const k = Math.min(1, MOST.w / Math.max(w, h), MOST.h / Math.min(w, h))
  return { w: Math.round(w * k), h: Math.round(h * k) }
}
// Whether this page can decode the Mac's H.264 at that size (WebCodecs, as Chromium has it).
async function canDecode(w, h) {
  if (typeof VideoDecoder !== 'function' || typeof EncodedVideoChunk !== 'function') return false
  try { return !!(await VideoDecoder.isConfigSupported({ codec: 'avc1.640034', codedWidth: w, codedHeight: h, optimizeForLatency: true })).supported } catch { return false }
}

// id: the screen's or window's (bridgeApp.remote.sources). w, h: at most this many pixels. codec:
// 'h264' (unless this page can't decode it) or 'jpeg'.
export async function helperStream(id, { w = 0, h = 0, fps = 30, quality = 75, codec = 'h264' } = {}) {
  const app = window.bridgeApp.remote
  const size = fit(w, h)
  const rate = Math.min(fps, 60)
  const want = codec === 'h264' && await canDecode(size.w, size.h) ? 'h264' : 'jpeg'
  const r = await app.stream({ id, w: size.w, h: size.h, fps: rate, quality, codec: want })
  if (!r || r.error) {
    const off = r?.error === 'not-allowed'
    const e = new DOMException(r?.why || (off ? "macOS hasn't allowed Bridge AI Screen to record the screen" : 'Could not start video source'), off ? 'NotAllowedError' : 'NotReadableError')
    e.helper = r?.error || 'failed'
    throw e
  }
  let sid = r.sid
  const canvas = document.createElement('canvas')
  canvas.width = r.w || size.w
  canvas.height = r.h || size.h
  let g = null
  const draw = (pic) => {
    if (canvas.width !== (pic.displayWidth || pic.width) || canvas.height !== (pic.displayHeight || pic.height)) { canvas.width = pic.displayWidth || pic.width; canvas.height = pic.displayHeight || pic.height }
    g ||= canvas.getContext('2d')
    g.drawImage(pic, 0, 0)
  }
  // Decoded frames straight into a track where Chromium has one for that; else the canvas's stream.
  const Generator = r.codec === 'h264' && typeof window.MediaStreamTrackGenerator === 'function' ? window.MediaStreamTrackGenerator : null
  const gen = Generator ? new Generator({ kind: 'video' }) : null
  const writer = gen ? gen.writable.getWriter() : null
  const s = gen ? new MediaStream([gen]) : canvas.captureStream(rate)
  const v = s.getVideoTracks()[0]
  let done = false
  let off = () => {}
  let decoder = null
  let fellBack = false
  const close = () => { try { if (decoder && decoder.state !== 'closed') decoder.close() } catch { /* closed */ } decoder = null }
  const letGo = () => {
    if (done) return
    done = true
    off()
    close()
    try { writer?.close() } catch { /* closed */ }
    Promise.resolve(app.stopStream(sid)).catch(() => {})
  }
  const stopTrack = v.stop.bind(v)
  const ended = () => { if (done) return; letGo(); stopTrack(); v.dispatchEvent(new Event('ended')) }
  const shown = (frame) => {
    if (done) { frame.close(); return }
    if (writer) { writer.write(frame).catch(() => {}); return } // (the track takes the frame, and closes it)
    try { draw(frame) } finally { frame.close() }
  }
  // A JPEG picture: into the track as a frame of its own, or drawn.
  const picture = (pic) => {
    if (done) return
    if (writer && typeof VideoFrame === 'function') writer.write(new VideoFrame(pic, { timestamp: Math.round(performance.now() * 1000) })).catch(() => {})
    else draw(pic)
  }
  const onMessage = (m) => {
    if (done) return
    if (m.kind === 'jpeg') {
      const at = sid
      createImageBitmap(new Blob([m.data], { type: 'image/jpeg' })).then((pic) => { picture(pic); pic.close?.() }, () => {}).finally(() => app.frameDone(at))
      return
    }
    try {
      if (m.kind === 'config') {
        close()
        decoder = new VideoDecoder({ output: shown, error: () => refused() })
        decoder.configure({ codec: m.codec, description: m.description, codedWidth: m.w, codedHeight: m.h, optimizeForLatency: true })
      } else if (m.kind === 'chunk' && decoder?.state === 'configured') {
        decoder.decode(new EncodedVideoChunk({ type: m.key ? 'key' : 'delta', timestamp: m.ts, data: m.data }))
      }
    } catch { refused() } finally { app.frameDone(sid) }
  }
  // The decoder refused the stream (this computer's can't take it after all): JPEG pictures instead,
  // on the same track, once; refused again, the stream ends.
  const refused = async () => {
    if (done) return
    if (fellBack) { ended(); return }
    fellBack = true
    off()
    off = () => {}
    close()
    Promise.resolve(app.stopStream(sid)).catch(() => {})
    const j = await Promise.resolve(app.stream({ id, w: size.w, h: size.h, fps: Math.min(rate, 15), quality, codec: 'jpeg' })).catch(() => null)
    if (done) { if (j?.sid) Promise.resolve(app.stopStream(j.sid)).catch(() => {}); return }
    if (!j || j.error) { ended(); return }
    sid = j.sid
    s.codec = 'jpeg'
    off = app.onFrame(sid, onMessage, () => ended())
  }
  off = app.onFrame(sid, onMessage, () => ended())
  // Its track stopped (as a page stops any stream it's done with), or stopDraw: the helper's goes too.
  v.stop = () => { stopTrack(); letGo() }
  s.stopDraw = letGo
  s.codec = r.codec
  return s
}
