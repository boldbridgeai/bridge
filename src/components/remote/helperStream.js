// A Mac's screen or window as Bridge AI Screen takes it (the helper app that alone holds Screen
// Recording: desktop/remote.js stream, native/bridgecapture.swift), made into a stream this page uses
// like any other: each picture drawn into a canvas, whose own stream it is. Remote Screen's capture
// page takes the screen this way on a Mac (Capture.jsx), and so does Watch a screen on macOS 14
// (meetings/recording.jsx), where macOS has no picker of its own. Bridge AI itself never records the
// screen, so nothing an agent runs as Bridge AI can either.
// The stream ends ('ended' on its track) when the helper's does: the screen locked, the window
// closed, Screen Recording turned off. Stopping its track, or stopDraw(), lets the helper's go.
export const canHelperStream = () => typeof window.bridgeApp?.remote?.stream === 'function'

// Most a picture is, each side, and how many a second: pictures travel as JPEGs, so smaller and
// fewer than a video encoder's own capture would be.
const MOST = { w: 2560, h: 1600 }
const fit = (w, h) => {
  if (!(w > 0) || !(h > 0)) return { ...MOST }
  const k = Math.min(1, MOST.w / Math.max(w, h), MOST.h / Math.min(w, h))
  return { w: Math.round(w * k), h: Math.round(h * k) }
}

// id: the screen's or window's (bridgeApp.remote.sources). w, h: at most this many pixels.
export async function helperStream(id, { w = 0, h = 0, fps = 15, quality = 75 } = {}) {
  const app = window.bridgeApp.remote
  const size = fit(w, h)
  const r = await app.stream({ id, w: size.w, h: size.h, fps: Math.min(fps, 15), quality })
  if (!r || r.error) {
    const off = r?.error === 'not-allowed'
    const e = new DOMException(r?.why || (off ? "macOS hasn't allowed Bridge AI Screen to record the screen" : 'Could not start video source'), off ? 'NotAllowedError' : 'NotReadableError')
    e.helper = r?.error || 'failed'
    throw e
  }
  const c = document.createElement('canvas')
  c.width = r.w || size.w
  c.height = r.h || size.h
  const g = c.getContext('2d')
  const s = c.captureStream(Math.min(fps, 15))
  const v = s.getVideoTracks()[0]
  let done = false
  let off = () => {}
  const letGo = () => {
    if (done) return
    done = true
    off()
    Promise.resolve(app.stopStream(r.sid)).catch(() => {})
  }
  off = app.onFrame(r.sid, (f) => {
    if (done) return
    createImageBitmap(new Blob([f.data], { type: 'image/jpeg' })).then((pic) => {
      if (c.width !== pic.width || c.height !== pic.height) { c.width = pic.width; c.height = pic.height }
      g.drawImage(pic, 0, 0)
      pic.close?.()
    }, () => {}).finally(() => app.frameDone(r.sid))
  }, () => {
    if (done) return
    letGo()
    stopTrack()
    v.dispatchEvent(new Event('ended'))
  })
  // Its track stopped (as a page stops any stream it's done with), or stopDraw: the helper's goes too.
  const stopTrack = v.stop.bind(v)
  v.stop = () => { stopTrack(); letGo() }
  s.stopDraw = letGo
  return s
}
