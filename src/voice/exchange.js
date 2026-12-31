// What's said in a conversation (converse.js), to the computer and answered, in one exchange a turn (the computer's
// side: server/talkturn.js, which has how it's put together). The sound goes as it's said, a piece at a time; at
// each pause, a look: the rest of the sound, answered with the words as text, the quick answer to them as it's
// written, and each of its sentences as sound, ready to play.
//
// Nothing's lost with the connection: the sound is kept here until it's over with, a piece says where it goes, and
// a look dropped halfway is asked for again from the part it had got to.
import { apiUrl, viaRelay } from '../api.js'
import { plainError } from '../../shared/failures.js'
import { soundOf, growing } from './player.js'
import { linkUp, linkDown, notThere, untilThere } from './link.js'
import { RATE } from './hearing.js'

const PIECE_MS = viaRelay ? 1000 : 500 // (through the relay, half as many messages against its allowance)
const MOST = 90 * RATE // kept here, as there
const SILENT_MS = 2500 // nothing at all for this long (there's a sign of life every second): the road is down...
const DEAD_MS = 8000 // ...and that one is given up, and asked for again

const utf8 = new TextEncoder()
const text8 = new TextDecoder()
function ask(head, sound) {
  const j = utf8.encode(JSON.stringify(head))
  const out = new Uint8Array(4 + j.length + sound.length * 2)
  new DataView(out.buffer).setUint32(0, j.length, true)
  out.set(j, 4)
  out.set(new Uint8Array(sound.buffer, sound.byteOffset, sound.length * 2), 4 + j.length)
  return out.buffer
}
// The parts of an answer as they come: [json, sound], or null for a sign of life. (speak.js has its sentences so too.)
export async function* parts(body) {
  const r = body.getReader()
  let buf = new Uint8Array(0)
  try {
    for (;;) {
      if (buf.length >= 8) {
        const v = new DataView(buf.buffer, buf.byteOffset)
        const a = v.getUint32(0, true)
        const b = v.getUint32(4, true)
        if (buf.length >= 8 + a + b) {
          yield a ? [JSON.parse(text8.decode(buf.subarray(8, 8 + a))), b ? buf.slice(8 + a, 8 + a + b).buffer : null] : null
          buf = buf.subarray(8 + a + b)
          continue
        }
      }
      const { value, done } = await r.read()
      if (done) return
      const all = new Uint8Array(buf.length + value.length)
      all.set(buf)
      all.set(value, buf.length)
      buf = all
    }
  } finally { r.cancel().catch(() => {}) }
}
// About how long a sentence takes to say, seconds, till its sound is all there.
export const readsIn = (text, rate = 1) => Math.max(0.5, String(text).length / 18 / rate)
const away = (m = 'gone') => Object.assign(new Error(m), { away: true })

// A turn of the conversation `conv`. live(): whether the words are wanted as they're said, onLive(text) with them.
export function makeTurn(conv, { live = () => false, onLive = () => {} } = {}) {
  const id = `t-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
  const url = apiUrl(`/talk/turn/${conv}/${id}`)
  let kept = [] // Int16Arrays, from `base` on
  let base = 0
  let total = 0
  let have = 0 // as far as the computer has it
  let sending = false
  let over = false // no more of it is said
  let looks = 0
  const slice = (from, to) => {
    const out = new Int16Array(Math.max(0, to - from))
    let at = base
    for (const c of kept) { const a = Math.max(from, at); const b = Math.min(to, at + c.length); if (b > a) out.set(c.subarray(a - at, b - at), a - from); at += c.length }
    return out
  }
  const post = (head, sound, signal) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: ask(head, sound), signal })
  // A piece, whenever there's a good deal of it not there yet. (It failing loses nothing: the next one, or the look,
  // has it too. It's the first to know that the road is down.)
  async function send() {
    if (sending || over || total - have < PIECE_MS / 1000 * RATE) return
    sending = true
    const from = Math.max(have, base)
    const stop = new AbortController()
    const k = setTimeout(() => stop.abort(), DEAD_MS)
    try {
      const r = await post({ at: from, base, live: live() }, slice(from, total), stop.signal)
      const j = await r.json()
      if (r.ok) { have = Math.max(have, j.have); linkUp(); if (j.live && !over) onLive(j.live) } else if (r.status === 409) have = j.have ?? base; else await new Promise((f) => { setTimeout(f, 500) })
    } catch (e) { if (notThere(e)) linkDown(); await new Promise((f) => { setTimeout(f, 500) }) } finally { clearTimeout(k); sending = false }
    send()
  }

  // head: { from, prefix, ask, ... } (talkturn.js run), or { words } when they're text already.
  function look(head) {
    const n = ++looks
    const to = total
    const l = { n, heard: null, it: '', done: false, pass: false, says: [], error: null, over: false, dropped: false, stop: null }
    let wake = null
    let gotText
    let noText
    l.heard = new Promise((a, b) => { gotText = a; noText = b })
    l.heard.catch(() => {})
    // The next thing that changes: { it, done, pass, says } are looked at again. ms: at most.
    l.more = (ms) => new Promise((r) => { const k = setTimeout(() => { wake = null; r(false) }, ms); wake = () => { clearTimeout(k); wake = null; r(true) } })
    let seen = 0
    const coming = new Map() // a sentence's number -> its sound, as it's made
    const take = ([j, sound]) => {
      if ('text' in j) gotText({ text: j.text, raw: j.raw, ms: j.ms, asking: j.asking })
      if ('it' in j) { l.it = j.it; l.done = j.done; l.pass = j.pass }
      // (k: its sound comes as it's made, this the first of it; then the rest, under the same number.)
      if (j.k != null && !('say' in j)) { const s = coming.get(j.k); if (sound) s?.push(sound); if (j.over) { coming.delete(j.k); if (j.failed) s?.fail(new Error(j.failed)); else s?.end() } }
      if ('say' in j) { let s = null; try { s = sound && (j.k == null ? soundOf(sound) : growing(j.rate, { expect: readsIn(j.say) })); if (s && j.k != null) { s.push(sound); coming.set(j.k, s) } } catch { s = null } l.says.push({ piece: true, text: j.say, para: j.para, ...(s ? { sound: Promise.resolve(s) } : {}) }) }
      if (j.error) fail(Object.assign(new Error(plainError(j.error, { status: j.status })), { status: j.status, setup: j.status === 409 && /^needs-/.test(j.code || '') ? j.error || true : null }))
      if (j.end) l.over = true
    }
    const cut = (e) => { for (const s of coming.values()) s.fail(e); coming.clear() }
    const fail = (e) => { l.error = e; l.over = true; cut(e); noText(e) }
    const once = async () => {
      const from = head.words != null ? to : Math.max(base, Math.min(have, to))
      const stop = l.stop = new AbortController()
      let at = Date.now()
      const look1 = setInterval(() => { const q = Date.now() - at; if (q > DEAD_MS) stop.abort(); else if (q > SILENT_MS) linkDown() }, 250)
      try {
        const r = await post({ ...head, look: n, seen, at: from, base, to }, slice(from, to), stop.signal)
        if (r.status === 409) {
          const j = await r.json().catch(() => ({}))
          if (j.code === 'missing') { have = j.have ?? base; return false }
          throw Object.assign(new Error(plainError(j.error || '', { status: 409 })), { status: 409, setup: /^needs-/.test(j.code || '') ? j.error || true : null })
        }
        if (!r.ok) { const j = await r.json().catch(() => ({})); throw Object.assign(new Error(plainError(j.error || '', { status: r.status })), { status: r.status, data: j }) }
        have = Math.max(have, to)
        for await (const x of parts(r.body)) {
          at = Date.now()
          linkUp()
          if (!x) continue
          seen++
          take(x)
          wake?.()
          if (l.over) return true
        }
        throw away()
      } catch (e) {
        if (l.dropped) return true
        // (Given up as silent, or cut off halfway: asked for again.)
        throw e.status == null && !e.setup ? away(e.message) : e
      } finally { clearInterval(look1) }
    }
    ;(async () => {
      for (let gaps = 0; !l.over && !l.dropped;) {
        const done = await untilThere(once, () => !l.dropped)
        if (done === false && ++gaps > 4) throw new Error('its sound didn\'t get there')
      }
    })().catch(fail).finally(() => wake?.())
    // Not wanted any more: the computer stops making it.
    // (next: another look at the same turn takes its place, which tells it too.)
    l.drop = ({ next = false } = {}) => {
      if (l.dropped) return
      l.dropped = true
      cut(away())
      wake?.()
      if (l.over) return
      l.stop?.abort()
      if (!next) fetch(`${url}/${n}`, { method: 'DELETE' }).catch(() => {})
    }
    return l
  }
  return {
    id, look,
    push(x) {
      if (over || !x.length) return
      kept.push(x)
      total += x.length
      while (total - base > MOST && kept.length > 1) base += kept.shift().length
      send()
    },
    total: () => total,
    // Its sound from there on, for Dictations.
    sound: (from) => slice(Math.max(from, base), total),
    // The words before it are text: that sound isn't needed any more.
    cut(from) { while (kept.length > 1 && base + kept[0].length <= from) base += kept.shift().length },
    end() { over = true },
  }
}
