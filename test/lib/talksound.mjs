// Someone talking with Bridge AI, in a page, with no microphone, speaker, model or sound file: for a conversation
// with the Chief of Staff (talk-converse.mjs). Everything is made in code.
//
//   talkSound(ctx, { voice, sttMs, liveMs }): before the page opens. In the page, window.__talk is
//     say(text)           says it: a voice's sound (a pitch with higher tones, a word at a time) into the stand-in
//                         microphone. "tell the [900] billing agent" leaves 900 ms of quiet there. → { from, to },
//                         when its first word starts and its last one ends (performance.now()), at once.
//     sound(pcm, words, loud)   a recording instead (16 kHz, base64 of 16-bit samples): words [{ w, from, to }] are its
//                         own, in seconds from its start
//     parts               { billing: 'building', 'on staging': 'Yeah.' }: words, or all that's said between two
//                         pauses, heard as others by themselves; heard right where all of it is heard at once
//     noise(kind)         'cough' | 'click' | 'mhm' (heard as "Mhm.") | 'fan' (goes on; fan(false) ends it)
//     leak                how much of what the page plays gets back into the microphone (0 to 1), as with a speaker
//                         and no headset: over 0.1, speech to text hears its words too
//     aec                 what the microphone says of its echo cancelling (true)
//     sttMs, liveMs, stt  how long speech to text takes; stt: 'fail' and it can't
//     out                 [{ at, on }]: the page's sound starting and stopping (performance.now(), within 10 ms)
//     end(), mute(on)     the microphone unplugged; taken by another program
//     times               what the page said of each answer's time
//     sent                [{ at, text, joins }]: what the page sent to the Chief of Staff
//   Speech to text (/api/transcribe, /api/dictation/live) answers the words said within the sound it was given.
//   In a conversation the computer asks for both itself (server/talkturn.js): talkStandIn() is what it asks, started
//   before it, its url given as BRIDGE_TALK_STAND_IN and itself to talkSound. The page tells it the words within
//   each stretch of sound it sends; standIn.heard has every one asked for. talkStandIn({ ears(pcm) }): what does turn
//   it into text, given the sound itself (test/bench/talk-hears.mjs).
//   The natural voice (/api/voice/speak): ten characters a second and a bit, made in voice.ms (say), or
//   voice.fail; voice.none: not downloaded. The device's own voices (speechSynthesis): system, by name, none unless
//   said; what they're asked to say is kept in window.__talk.device, and no sound is made.
import http from 'node:http'

export async function talkStandIn({ say, ears } = {}) {
  const words = new Map() // `${turn} ${from} ${to}` -> { text, ms, fail }
  const it = { voice: { ms: 120 }, heard: [], ears: !!ears, tell: (k, x) => { words.set(k, x) } }
  const server = http.createServer(async (req, res) => {
    let body = ''
    for await (const c of req) body += c
    const b = JSON.parse(body)
    const out = (x, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)) }
    if (req.url === '/say') {
      const { voice } = it
      if (voice.fail) return out({ error: 'the voice stopped' }, 500)
      voice.asked = [...(voice.asked || []), b.text]
      if (say) return res.end(await say(b.text))
      await new Promise((r) => { setTimeout(r, voice.ms) })
      return res.end(wav(b.text))
    }
    const x = words.get(`${b.turn} ${b.from} ${b.to}${b.all ? ' all' : ''}`)
    const h = { ...b, text: x?.text, ...(x?.secs ? { secs: x.secs } : {}) }
    if (req.url === '/hear') it.heard.push(h)
    if (!x) return out({ error: `no words for ${body}` }, 500)
    if (ears && req.url === '/hear') return out({ text: await ears(Buffer.from(x.pcm, 'base64'), h) })
    await new Promise((r) => { setTimeout(r, req.url === '/hear' ? x.ms : x.liveMs || 0) })
    if (req.url === '/hear' && x.fail) return out({ error: 'the speech model stopped' }, 500)
    return out(x.liveMs == null && req.url === '/live' ? { live: false } : { live: true, text: x.text })
  })
  await new Promise((r) => { server.listen(0, '127.0.0.1', r) })
  return Object.assign(it, { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })
}
export async function talkSound(ctx, { standIn = null, voice = { ms: 120 }, sttMs = 150, liveMs = 120, aec = true, leak = 0, system = [] } = {}) {
  await ctx.addInitScript(inPage, { sttMs, liveMs, aec, leak, system, ears: !!standIn?.ears })
  if (standIn) { standIn.voice = voice; await ctx.exposeFunction('__heard', standIn.tell) }
  await ctx.route('**/api/voice', (r) => r.fulfill({ json: { ready: true, model: true, missing: [] } }))
  await ctx.route('**/api/voice/speak', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { espeak: false, naturals: voice.none ? [] : [{ id: 'supertonic-3', label: 'Supertonic 3', by: 'Supertone', license: 'OpenRAIL-M', mb: 145, have: true, languages: ['en'], voices: [{ key: 6, name: 'Clara', about: 'calm' }] }] } })
    const b = route.request().postDataJSON() || {}
    if (b.warm) return route.fulfill({ json: { ok: true } })
    if (voice.fail) return route.fulfill({ status: 500, json: { error: 'the voice stopped' } })
    voice.asked = [...(voice.asked || []), b.text]
    await new Promise((r) => { setTimeout(r, voice.ms) })
    await route.fulfill({ contentType: 'audio/wav', body: wav(b.text) }).catch(() => {})
  })
  return voice
}
// A voice's sound, as long as reading it takes (about 15 characters a second).
function wav(text) {
  const rate = 22050
  const n = Math.round(rate * Math.max(0.35, String(text).length / 15))
  const out = Buffer.alloc(44 + n * 2)
  out.write('RIFF', 0); out.writeUInt32LE(36 + n * 2, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22)
  out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(n * 2, 40)
  let ph = 0
  for (let i = 0; i < n; i++) {
    const s = i / rate
    ph += (190 + 20 * Math.sin(s * 3)) / rate
    let v = 0
    for (let k = 1; k <= 14; k++) v += Math.sin(2 * Math.PI * k * ph) / k
    out.writeInt16LE(Math.round(6000 * v * (0.65 + 0.35 * Math.sin(2 * Math.PI * 4 * s))), 44 + i * 2)
  }
  return out
}

function inPage(o) {
  if (!window.MediaDevices) return // (the blank page a tab starts on)
  const T = window.__talk = { ...o, stt: 'ok', out: [], times: [], sent: [], asked: [], words: [] }
  const now = () => performance.now()
  const list = o.system.map((name) => ({ name, voiceURI: `com.apple.voice.compact.en-US.${name}`, lang: 'en-US', localService: true, default: true }))
  T.device = []
  let speaking = null
  const synth = {
    getVoices: () => list, addEventListener() {}, removeEventListener() {}, pause() { clearTimeout(speaking?.__t) }, resume() { if (speaking) synth.speak(speaking) },
    speak: (u) => { speaking = u; if (u.text.trim()) T.device.push({ at: now(), text: u.text }); u.__t = setTimeout(() => { speaking = null; u.onend?.() }, u.text.trim() ? u.text.length * 55 : 0) },
    cancel: () => { const u = speaking; speaking = null; if (u) { clearTimeout(u.__t); u.onend?.() } },
  }
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true })
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; this.voice = null; this.rate = 1 } }
  const connect = AudioNode.prototype.connect
  let ac = null
  let bus = null
  const dests = []
  const tracks = []
  const start = async () => {
    if (!ac) { ac = new AudioContext(); bus = ac.createGain() }
    if (ac.state !== 'running') await ac.resume().catch(() => {})
    return ac
  }
  Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { configurable: true, writable: true, value: async () => {
    if (T.refuse) throw new DOMException('Permission denied', 'NotAllowedError')
    await start()
    const d = ac.createMediaStreamDestination()
    connect.call(bus, d)
    dests.push(d)
    const track = d.stream.getAudioTracks()[0]
    tracks.push(track)
    track.getSettings = () => ({ echoCancellation: T.aec })
    return d.stream
  } })
  T.micsOn = () => tracks.filter((t) => t.readyState === 'live').length
  T.end = () => { const t = tracks.at(-1); t.stop(); t.onended?.() }
  T.mute = (on) => { const t = tracks.at(-1); Object.defineProperty(t, 'muted', { value: on, configurable: true }); if (on) t.onmute?.() }

  // What the page plays: when, and some of it back into the microphone.
  AudioNode.prototype.connect = function (to, ...rest) {
    const r = connect.call(this, to, ...rest)
    if (to === this.context.destination && this.context !== ac && !this.context.__heard) {
      this.context.__heard = true
      const an = this.context.createAnalyser()
      an.fftSize = 256
      connect.call(this, an)
      const x = new Float32Array(256)
      let on = false
      let since = 0
      setInterval(() => {
        an.getFloatTimeDomainData(x)
        const loud = x.some((v) => Math.abs(v) > 0.004)
        if (loud) since = now()
        if (loud !== on && (loud || now() - since > 30)) { on = loud; T.out.push({ at: loud ? now() : since, on }) }
      }, 10)
      try {
        const d = this.context.createMediaStreamDestination()
        connect.call(this, d)
        start().then(() => { const s = ac.createMediaStreamSource(d.stream); T.back = ac.createGain(); T.back.gain.value = T.leak; connect.call(s, T.back); connect.call(T.back, bus) })
      } catch { /* no echo here */ }
    }
    return r
  }
  T.setLeak = (x) => { T.leak = x; if (T.back) T.back.gain.value = x }
  T.sounding = () => !!T.out.at(-1)?.on

  const play = (samples, at, loud = 1) => {
    const b = ac.createBuffer(1, samples.length, ac.sampleRate)
    b.getChannelData(0).set(samples)
    const s = ac.createBufferSource()
    s.buffer = b
    const g = ac.createGain()
    g.gain.value = loud
    connect.call(s, g)
    connect.call(g, bus)
    s.start(at)
    return s
  }
  // One word: a soft start (breath), then a voice.
  const word = (secs, f0, open = 1) => {
    const R = ac.sampleRate
    const x = new Float32Array(Math.round(secs * R))
    let ph = 0
    for (let i = 0; i < x.length; i++) {
      const s = i / R
      ph += (f0 + 12 * Math.sin(s * 9)) / R
      let v = 0
      for (let k = 1; k <= 20; k++) v += Math.sin(2 * Math.PI * k * ph) * (k < 6 ? 1 / k : open * 0.9 / k)
      x[i] = 0.16 * v * Math.min(1, s / 0.03) * Math.min(1, (secs - s) / 0.04)
    }
    return x
  }
  T.say = (text, { loud = 1 } = {}) => {
    const lag = 0.05
    let at = ac.currentTime + lag
    const zero = now() - ac.currentTime * 1000
    let from = 0
    let to = 0
    let gap = 0
    for (const w of String(text).match(/\[\d+\]|\S+/g)) {
      const p = /^\[(\d+)\]$/.exec(w)
      if (p) { at += Number(p[1]) / 1000 - gap; continue }
      const secs = Math.min(0.5, 0.13 + 0.035 * w.replace(/\W/g, '').length)
      play(word(secs, 125 + (w.length % 4) * 12), at, loud)
      const a = zero + at * 1000
      from ||= a
      to = a + secs * 1000
      T.words.push({ w, from: a, to })
      gap = 0.05
      at += secs + gap
    }
    return { from, to }
  }
  T.sound = (pcm, words, loud = 1) => {
    const x = new Int16Array(Uint8Array.from(atob(pcm), (c) => c.charCodeAt(0)).buffer)
    const b = ac.createBuffer(1, x.length, 16000)
    const to = b.getChannelData(0)
    for (let i = 0; i < x.length; i++) to[i] = x[i] / 32768
    const s = ac.createBufferSource()
    s.buffer = b
    const g = ac.createGain()
    g.gain.value = loud
    connect.call(s, g)
    connect.call(g, bus)
    const at = now() + 50
    s.start(ac.currentTime + 0.05)
    for (const w of words) T.words.push({ w: w.w, from: at + w.from * 1000, to: at + w.to * 1000 })
    return { at, from: at + words[0].from * 1000, to: at + words.at(-1).to * 1000 }
  }
  let fan = null
  T.noise = (kind) => {
    const R = ac.sampleRate
    const at = ac.currentTime + 0.02
    const from = now() + 20
    if (kind === 'mhm') {
      for (const [a, s] of [[0, 0.2], [0.26, 0.26]]) play(word(s, 130, 0.5), at + a)
      T.words.push({ w: 'Mhm.', from, to: from + 520 })
      return { from, to: from + 520 }
    }
    const secs = kind === 'click' ? 0.02 : kind === 'cough' ? 0.3 : 2
    const x = new Float32Array(Math.round(secs * R))
    for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * (kind === 'fan' ? 0.012 : 0.5 * Math.exp(-i / R / (secs / 3)))
    const s = play(x, at)
    if (kind === 'fan') { s.loop = true; fan = s }
    return { from, to: from + secs * 1000 }
  }
  T.fan = (on) => { if (on) T.noise('fan'); else { fan?.stop(); fan = null } }

  // The words said within a stretch of sound, as speech to text writes them.
  // (The page's own, by how far into each piece it was; yours are the louder.)
  const texts = []
  const played = []
  const begin = AudioBufferSourceNode.prototype.start
  const finish = AudioBufferSourceNode.prototype.stop
  AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0, ...rest) {
    const x = this.context !== ac && texts.find((y) => Math.abs(y.secs - this.buffer?.duration) < 0.0005)
    if (x) { this.__p = { ...x, zero: now() + (Math.max(0, when - this.context.currentTime) - offset) * 1000, from: now() + Math.max(0, when - this.context.currentTime) * 1000, to: Infinity }; played.push(this.__p) }
    return begin.call(this, when, offset, ...rest)
  }
  AudioBufferSourceNode.prototype.stop = function (when = 0) { if (this.__p) this.__p.to = now() + Math.max(0, when - this.context.currentTime) * 1000; return finish.call(this, when) }
  const its = (from, to) => played.flatMap((p) => {
    let at = 0
    return p.text.split(' ').flatMap((w) => { const m = p.zero + (at + w.length / 2) / p.text.length * p.secs * 1000; at += w.length + 1; return m > Math.max(from, p.from) && m < Math.min(to, p.to) ? [w] : [] })
  }).join(' ')
  T.reading = () => played.find((p) => now() >= p.from && now() < Math.min(p.to, p.zero + p.secs * 1000))?.text || ''
  // (all: stretches heard as one.)
  const within = (from, to, all = null) => {
    const heard = (all || [[from, to]]).flatMap(([a, b]) => T.words.filter((x) => { const m = (x.from + x.to) / 2; return m > a && m < b })).map((x) => x.w)
    if (!all && T.parts && heard.join(' ') in T.parts) return T.parts[heard.join(' ')]
    const said = heard.map((w) => (!all && T.parts?.[w]) || w).join(' ') || (!all && T.leak > 0.1 ? its(from, to) : '')
    if (!said) return ''
    return said[0].toUpperCase() + said.slice(1) + (/[.!?]$/.test(said) ? '' : '.')
  }
  const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json' } })
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms) })
  const live = {}
  // A turn's sound, to the computer: when each part of it was said, by how much of it there was by then.
  const turns = {}
  const sounds = {}
  const when = (t, at) => { const x = t.find((y) => y.to >= at) || t.at(-1); return x.at - (x.to - at) / 16 }
  async function turnOf(id, body) {
    const v = new DataView(body)
    const n = v.getUint32(0, true)
    const h = JSON.parse(new TextDecoder().decode(new Uint8Array(body, 4, n)))
    if (h.words != null) return
    const t = turns[id] ??= []
    const to = h.look != null ? h.to : h.at + (body.byteLength - 4 - n) / 2
    if (to > (t.at(-1)?.to ?? -1)) t.push({ to, at: now() })
    const from = Math.floor(h.look != null && !h.all ? h.from : 0)
    const all = h.all && [...h.all.map((x) => turns[x]), t].map((x) => [when(x, 0), when(x, x === t ? to : x.at(-1).to)])
    const text = within(when(t, from), when(t, to), all)
    if (h.look != null && !h.seen) T.asked.push({ at: now(), text, ...(all ? { all: all.length } : {}) })
    let more = null
    if (T.ears) {
      const s = sounds[id] ??= new Int16Array(100 * 16000)
      s.set(new Int16Array(body.slice(4 + n)), h.at)
      const list = [...(h.all || []).map((x) => sounds[x].subarray(0, turns[x].at(-1).to)), s.subarray(from, to)]
      const secs = list.reduce((a, x) => a + x.length, 0) / 16000
      if (h.look != null) more = { secs, pcm: await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(new Blob(list)) }) }
    }
    await window.__heard(`${id} ${from} ${to}${h.all ? ' all' : ''}`, { text, ms: T.sttMs, liveMs: T.liveMs, fail: T.stt === 'fail', ...more })
  }
  // (Which sound is which sentence, for what the page plays.)
  const reads = (r) => {
    if (!r.body) return r
    const from = r.body.getReader()
    let buf = new Uint8Array(0)
    return new Response(new ReadableStream({
      async pull(c) {
        const { value, done } = await from.read().catch((e) => { c.error(e); return {} })
        if (done) { c.close(); return }
        if (!value) return
        const all = new Uint8Array(buf.length + value.length)
        all.set(buf); all.set(value, buf.length); buf = all
        for (;;) {
          if (buf.length < 8) break
          const v = new DataView(buf.buffer, buf.byteOffset)
          const a = v.getUint32(0, true)
          const b = v.getUint32(4, true)
          if (buf.length < 8 + a + b) break
          if (b) texts.push({ text: JSON.parse(new TextDecoder().decode(buf.subarray(8, 8 + a))).say, secs: (b - 44) / 2 / 22050 })
          buf = buf.subarray(8 + a + b)
        }
        c.enqueue(value)
      },
      cancel: (e) => from.cancel(e),
    }), { status: r.status, headers: r.headers })
  }
  const real = window.fetch
  window.fetch = async function (url, init = {}) {
    const u = String(url?.url || url)
    if (/\/api\/transcribe(\?|$)/.test(u)) {
      const at = now()
      const text = within(at - (init.body.size - 44) / 32, at)
      T.asked.push({ at, text })
      await wait(T.sttMs)
      return T.stt === 'fail' ? json({ error: 'the speech model stopped' }, 500) : json({ text })
    }
    const l = /\/api\/dictation\/live(?:\/([^/?]+))?/.exec(u)
    if (l) {
      if (!l[1]) return json({ can: T.liveMs != null })
      if (init.method === 'DELETE') return json({ ok: true })
      const at = now()
      live[l[1]] ??= at - init.body.byteLength / 32
      await wait(T.liveMs)
      return json({ live: true, text: within(live[l[1]], at) })
    }
    const turn = /\/api\/talk\/turn\/[^/]+\/([^/?]+)$/.exec(u)
    if (turn && init.method === 'POST') {
      await turnOf(turn[1], init.body)
      const r = await real.apply(this, arguments)
      return /octet-stream/.test(r.headers.get('content-type') || '') ? reads(r) : r
    }
    if (/\/api\/talk\/times/.test(u)) T.times.push(JSON.parse(init.body))
    if (/\/api\/talk(\?|$)/.test(u) && init.method === 'POST') { const b = JSON.parse(init.body); if (!T.sent.some((x) => x.cid === b.cid)) T.sent.push({ at: now(), text: b.text, joins: b.joins || null, cid: b.cid }) }
    if (/\/api\/voice\/speak/.test(u) && init.method === 'POST' && !/"warm"/.test(init.body)) {
      const r = await real.apply(this, arguments)
      if (r.ok) texts.push({ text: JSON.parse(init.body).text, secs: ((await r.clone().arrayBuffer()).byteLength - 44) / 2 / 22050 })
      return r
    }
    return real.apply(this, arguments)
  }
}
