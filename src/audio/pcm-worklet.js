// The audio worklet that makes the mic's sound into 16 kHz mono 16-bit PCM (pcm.js). A file of its own,
// loaded from this server as built (the page runs only its own built scripts: its content security
// policy, server/builtpage.js), never from a blob.
/* global AudioWorkletProcessor, registerProcessor, sampleRate */
class Pcm extends AudioWorkletProcessor {
  constructor() {
    super()
    this.buf = new Int16Array(16000)
    this.n = 0
    this.peak = 0
    this.ticks = 0
    // Brought down to 16 kHz by averaging when the context runs faster.
    this.step = sampleRate / 16000
    this.acc = 0
    this.cnt = 0
    this.pos = 0
    // How many samples go at once: a second's, or fewer for one who listens as it comes ({ every }), sent from
    // here, as a page's own timers slow down once it's behind another window.
    this.every = this.buf.length
    this.port.onmessage = (e) => { if (e.data?.every) { this.every = Math.min(this.buf.length, e.data.every); return } const f = e.data === 'flush' || e.data?.flush; if (f) { this.send(); this.port.postMessage({ flushed: f }) } }
  }
  send() {
    if (!this.n) return
    const out = this.buf.slice(0, this.n)
    this.port.postMessage({ pcm: out.buffer }, [out.buffer])
    this.n = 0
  }
  put(v) {
    this.buf[this.n++] = v < 0 ? v * 0x8000 : v * 0x7fff
    if (this.n >= this.every) this.send()
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    const len = ch ? ch.length : 128
    for (let i = 0; i < len; i++) {
      const v = ch ? Math.max(-1, Math.min(1, ch[i])) : 0
      const a = v < 0 ? -v : v
      if (a > this.peak) this.peak = a
      if (this.step === 1) { this.put(v); continue }
      this.acc += v
      this.cnt++
      if (++this.pos >= this.step) { this.pos -= this.step; this.put(this.acc / this.cnt); this.acc = 0; this.cnt = 0 }
    }
    // The level, at once (the sound has started) and then about ten times a second, for the meter.
    if (this.ticks++ % Math.round(12 * this.step) === 0) { this.port.postMessage({ level: this.peak }); this.peak = 0 }
    return true
  }
}
registerProcessor('bridge-pcm', Pcm)
