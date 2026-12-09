// A stand-in for the programs Reduce Size makes a meeting's video smaller with (server/meetshrink.js):
// ffmpeg (… -i <in> … -progress pipe:1 … <out>, and its checks: -f null -) and macOS's avconvert
// (--source <in> --output <out> --preset …, and its check: --duration 1), named by BRIDGE_FFMPEG or
// BRIDGE_AVCONVERT in the tests, so no test needs either or makes a real video. What it makes is
// test/fixtures/clip.mp4 (a real MP4 that plays) with its header saying the length asked for, and
// room added at its end to the size asked for.
// What it's told, in the JSON file BRIDGE_TEST_ENCODER (read at each run): { mode, seconds, bytes,
// steps, stepMs }:
//   ok      progress in steps (stepMs apart), then the video: seconds long, bytes big
//   hang    some progress, then nothing, until it's stopped (the time limit, or Cancel)
//   fail    says why it can't, and ends with an error
//   broken  a video cut off in the middle (its header says more than is there)
//   short   a video a third as long as asked
//   noplay  the video made, then its check (ffmpeg's -f null, avconvert's --duration) fails
//   nosound a video with no sound track in it (the clip's marked as something else)
//   grow    its file growing a step at a time to bytes, then nothing, until it's stopped
// saysPath: what it says when it fails names the file it was given, folders and all.
// Each run is a line of JSON in BRIDGE_TEST_ENCODER_LOG as it starts ({ pid, args, at, check, mode })
// and another as it ends ({ pid, end }), when it ends by itself (not killed).
const fs = require('node:fs')
const path = require('node:path')

const args = process.argv.slice(2)
const av = args.includes('--source')
const check = av ? args.includes('--duration') : args.includes('null')
let o = {}
try { o = JSON.parse(fs.readFileSync(process.env.BRIDGE_TEST_ENCODER, 'utf8')) } catch { /* as it comes */ }
const mode = o.mode || 'ok'
const log = (x) => { if (process.env.BRIDGE_TEST_ENCODER_LOG) fs.appendFileSync(process.env.BRIDGE_TEST_ENCODER_LOG, `${JSON.stringify({ pid: process.pid, ...x })}\n`) }
log({ args, at: Date.now(), check, mode })
process.on('exit', () => log({ end: Date.now() }))
const arg = (k) => args[args.indexOf(k) + 1]
const src = av ? arg('--source') : arg('-i')
const out = av ? arg('--output') : args[args.length - 1]
const fail = (msg, code = 1) => { process.stderr.write(`${msg}\n`); process.exit(code) }
if (!src || !fs.existsSync(src)) fail(av ? `avconvert:  unable to read ${src}` : `${src}: No such file or directory`, av ? 205 : 1)

if (check) {
  if (mode === 'noplay') {
    if (av) fail('avconvert:  failed with error:Invalid sample cursor.  (null)', 205)
    process.stderr.write('[h264 @ 0x1] Invalid NAL unit size (7392 > 5315).\n')
    process.exit(0)
  }
  if (av) fs.writeFileSync(out, fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'clip.mp4')))
  process.exit(0)
}

// The video it makes: the clip, its length in its header as asked (mvhd), room at its end to bytes.
function video(seconds, bytes) {
  const clip = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'clip.mp4'))
  const i = clip.indexOf('mvhd')
  const s = i + 4 // its version, then (version 0) two times, the timescale and the length
  clip.writeUInt32BE(Math.round(seconds * clip.readUInt32BE(s + 12)), s + 16)
  const pad = Math.max(0, Math.round(bytes) - clip.length)
  if (pad < 8) return clip
  const free = Buffer.alloc(pad)
  free.writeUInt32BE(pad, 0)
  free.write('free', 4, 'latin1')
  return Buffer.concat([clip, free])
}
const seconds = Number(o.seconds) || 60
const steps = Number(o.steps) || 4
const stepMs = Number(o.stepMs) || 100
const tell = (n) => process.stdout.write(av ? `\ravconvert progress:  ${(n * 100).toFixed(2)}% complete` : `frame=${Math.round(n * 300)}\nout_time_us=${Math.round(n * seconds * 1e6)}\nprogress=continue\n`)
let n = 0
const tick = setInterval(() => {
  n++
  if (mode === 'hang') { if (n <= 2) tell(n / 10); return }
  // (Growing: written a step at a time, as an encoder writes as it goes, and never finished.)
  if (mode === 'grow') { if (n <= steps) { fs.writeFileSync(out, Buffer.alloc(Math.round(((Number(o.bytes) || 3e6) * n) / steps))); tell(n / (steps * 2)) } return }
  if (n < steps) { tell(n / steps); return }
  clearInterval(tick)
  if (mode === 'fail') fail(o.saysPath ? `${src}: Invalid data found when processing input` : av ? 'avconvert:  failed with error:Cannot Decode.  (null)' : 'Conversion failed: Invalid data found when processing input', av ? 205 : 1)
  let v = video(mode === 'short' ? seconds / 3 : seconds, Number(o.bytes) || 3e6)
  if (mode === 'broken') v = v.subarray(0, Math.min(v.length - 10, 2700 + 5000))
  if (mode === 'nosound') { const at = v.indexOf('soun'); if (at > 0) v.write('xxxx', at, 'latin1') }
  fs.writeFileSync(out, v)
  if (!av) process.stdout.write(`out_time_us=${Math.round(seconds * 1e6)}\nprogress=end\n`)
  else process.stdout.write('\ravconvert progress:  100.00% complete\navconvert completed with error:0.\n')
  process.exit(0)
}, stepMs)
