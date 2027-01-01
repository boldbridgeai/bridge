// A turn in a conversation with the Chief of Staff (src/voice/converse.js, src/voice/exchange.js), in one
// exchange with the page: what you say comes in pieces as you say it, and at each pause one request brings the
// rest and asks for everything that follows from it, sent back in the same answer as each part is ready: your words
// as text, the quick answer as it's written (talkquick.js), and each of its sentences as sound. From a phone every
// question and answer between the two takes the road there and back, so it's asked once, not four times.
//
// A phone's connection drops. So each piece says where in the turn's sound it goes (sent twice, it's there once),
// and each look at the turn has a number: asked for again with how much of it came (seen), the page gets the rest of
// the same one. Nothing is turned into text, asked or made twice for it. What it no longer has (Bridge AI started
// again meanwhile) it says, and the page sends the sound again: it keeps it until it's answered.
//
// What it hears is what the page would have sent to /api/transcribe, and nothing here sends anything to an agent:
// that's the page's own request (/api/talk), once it's sure you've finished.
//
// A long one is heard in parts as you say it, and one with a long pause in it may be two turns. What goes to the Chief
// of Staff is then heard again as one (all), as a dictation is: speech to text goes by all of a sentence, and a part of
// one, cut where you stopped to think, comes out with other words in it.
//
// Kept in memory only, a few turns for a few minutes, and gone when the conversation ends.
import { spoken, pieces } from '../shared/talk/ear.js'
import { howDone, saysDo, saysReply, saysNod, saysStop, sameWords } from '../shared/talk/words.js'

export const RATE = 16000
const MOST = 90 * RATE // of one turn's sound: the last of it. More than that isn't heard again as one
const TURNS = 12
const KEEP_MS = 3 * 60_000 // after it was last asked about (a drop shorter than that goes on where it was)
const WAIT_MS = 2000
export const BEAT_MS = 1000 // something is sent at least this often, so a silent road is told from a slow answer

// ---------- What goes between the two ----------
// Asked: the length of the JSON, the JSON, then the sound (16 kHz, 16 bits). Answered: one after another, each the
// length of its JSON and of its sound, then the two; both 0 is only a sign of life.
export function readAsk(body) {
  const bad = (m) => Object.assign(new Error(m), { status: 400 })
  if (!Buffer.isBuffer(body) || body.length < 4) throw bad('Nothing came')
  const n = body.readUInt32LE(0)
  if (n > 40_000 || body.length < 4 + n) throw bad('That came broken')
  let head
  try { head = JSON.parse(body.toString('utf8', 4, 4 + n)) } catch { throw bad('That came broken') }
  if (!head || typeof head !== 'object') throw bad('That came broken')
  const rest = body.subarray(4 + n)
  const sound = new Int16Array(rest.length >> 1)
  for (let i = 0; i < sound.length; i++) sound[i] = rest.readInt16LE(i * 2)
  return { head, sound }
}
export function part(json = null, sound = null) {
  const j = json ? Buffer.from(JSON.stringify(json)) : Buffer.alloc(0)
  const s = sound || Buffer.alloc(0)
  const n = Buffer.alloc(8)
  n.writeUInt32LE(j.length, 0)
  n.writeUInt32LE(s.length, 4)
  return Buffer.concat([n, j, s])
}

const num = (v, most = 1e12) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= 0 ? Math.min(n, most) : 0 }
const str = (v, n) => String(v ?? '').slice(0, n)

// Whether the quick answers are asked, by what was said: a question that sounds finished; not something to do, nor
// words that only answer what was just asked (talked), nor what may be a nod (over), anything while something's about
// to be sent or it has asked whether they're there (held: it may be the answer to that), or its own voice (own).
export const forQuick = (words, { talked = false } = {}) => !saysDo(words) && !(talked && saysReply(words))
export const askedNow = (words, { talked = false, over = false, held = false, own = '' } = {}) => !!words && howDone(words) === 'done'
  && !held
  && !(over && saysNod(words)) && forQuick(words, { talked }) && !(own && !saysStop(words) && sameWords(words, own))

// hear(sound, where) → { text, raw } (where.all: it's all of a turn, after those); say(text, voice, signal) → a WAV, or its sound as it's
// made: { pcm (Int16Array), rate } at a time (an async iterator); live(id, sound, where) → the words so far, or null
// (where: { turn, from, to }, in samples, which tests answer by); quick: the quick answers (makeQuick).
export function makeTurns({ hear, say, live = async () => null, quick, now = Date.now }) {
  const turns = new Map() // `${conv}/${id}` -> { conv, base, have, sound, looks, at }
  function tidy() {
    for (const [k, t] of turns) if (now() - t.at > KEEP_MS || turns.size > TURNS) { stale(t, Infinity); turns.delete(k) }
  }
  const leave = (l) => { if (l.stale) return; l.stale = true; l.stop.abort(); if (l.asked) quick.drop(l.asked) }
  const stale = (t, n) => { for (const l of t.looks.values()) if (l.n < n) leave(l) }

  // A piece of its sound, put where it goes. False: there's a gap before it, or none of the turn is here.
  function add(t, at, sound) {
    if (at > t.have) return false
    let fresh = sound.subarray(Math.min(sound.length, t.have - at))
    if (!fresh.length) return true
    if (fresh.length > MOST) { t.base = t.have = t.have + fresh.length - MOST; fresh = fresh.subarray(fresh.length - MOST) }
    if (t.have + fresh.length - t.base > MOST) {
      const base = t.have + fresh.length - MOST
      t.sound.copyWithin(0, base - t.base, t.have - t.base)
      t.base = base
    }
    const need = t.have - t.base + fresh.length
    if (need > t.sound.length) { const more = new Int16Array(Math.min(MOST, Math.max(need, t.sound.length * 2))); more.set(t.sound.subarray(0, t.have - t.base)); t.sound = more }
    t.sound.set(fresh, t.have - t.base)
    t.have += fresh.length
    return true
  }

  // All of a turn's sound up to `to`, after that of the turns before it which it goes on from; null where some of it
  // isn't here any more, or it's too long: the page has its parts' words.
  function whole(t, before, to) {
    const list = [...before.map((x) => x && [x, x.have]), [t, Math.min(t.have, to)]]
    if (list.some((x) => !x || x[0].base > 0)) return null
    const out = new Int16Array(list.reduce((n, [, end]) => n + end, 0))
    if (out.length > MOST) return null
    let at = 0
    for (const [x, end] of list) { out.set(x.sound.subarray(0, end), at); at += end }
    return out
  }

  function look(t, head, ask, id) {
    const l = { n: num(head.look), events: [], done: false, stale: false, asked: null, waiting: new Set(), stop: new AbortController(), sounds: 0 }
    t.looks.set(l.n, l)
    const all = Array.isArray(head.all) ? head.all.slice(0, TURNS).map((x) => str(x, 64)) : null
    // (All of it again: beside the look that has the answer to it, which goes on.)
    if (!all) stale(t, l.n)
    const put = (json, sound) => { l.events.push(part(json, sound)); for (const f of l.waiting) f(); l.waiting.clear() }
    const from = Math.max(t.base, num(head.from))
    const sound = all ? whole(t, all.map((x) => turns.get(`${t.conv}/${x}`)), num(head.to)) : head.words == null ? t.sound.slice(from - t.base, Math.max(from, Math.min(t.have, num(head.to))) - t.base) : null
    ;(all ? again(sound, { turn: id, from: 0, to: num(head.to), all }, put) : run(l, head, sound, put, ask, id)).catch((e) => put({ error: e.message, code: typeof e.code === 'string' ? e.code : null, status: e.status || 502 }))
      .finally(() => { put({ end: true }); l.done = true; for (const f of l.waiting) f(); l.waiting.clear() })
    return l
  }
  async function again(sound, where, put) {
    const t0 = now()
    const h = sound?.length ? await hear(sound, where) : null
    put({ text: h?.text || '', raw: h?.raw || '', ms: now() - t0, asking: null })
  }
  async function run(l, head, sound, put, ask, id) {
    let words = str(head.words, 4000).trim()
    if (sound) {
      const t0 = now()
      const h = sound.length ? await hear(sound, { turn: id, from: num(head.from), to: num(head.to) }) : { text: '', raw: '' }
      const whole = [str(head.prefix, 4000), h.text].filter(Boolean).join(' ')
      // (with: what they said just before, which this goes on from.)
      if (head.ask && askedNow(whole, { talked: !!head.talked, over: !!head.over, held: !!head.held, own: str(head.own, 2000) })) words = [str(head.with, 4000), whole].filter(Boolean).join(' ')
      put({ text: h.text, raw: h.raw, ms: now() - t0, asking: words || null })
    }
    if (!words || l.stale) return
    l.asked = await ask(words)
    if (l.stale) { if (l.asked) quick.drop(l.asked); return }
    if (!l.asked) { put({ it: '', done: true, pass: true }); return }
    const lang = str(head.voice?.lang, 12) || 'en'
    let seen = 0
    let said = 0
    let making = Promise.resolve()
    for (;;) {
      const r = await quick.answer(l.asked, { seen, waitMs: WAIT_MS })
      if (l.stale) break
      if (r.text.length > seen || r.done) {
        seen = r.text.length
        put({ it: r.text, done: r.done, pass: r.pass })
        // (Whole sentences as they come here: the space says this one is over.)
        const { say: list } = spoken(r.done ? r.text : `${r.text} `, { done: r.done, lang })
        const next = pieces(list.slice(said), lang).filter((x) => x.text)
        said = Math.max(said, list.length)
        for (const x of next) {
          making = making.then(async () => {
            if (l.stale) return
            await saying(l, x, head.voice, put)
          })
        }
      }
      if (r.done) break
    }
    await making
  }

  // A sentence's sound to the page as it's made: the sentence with the first of it and a number (k), then the rest
  // under that number. As a WAV, with none; without any sound, it's only the words.
  async function saying(l, x, voice, put) {
    const its = { say: x.text, para: !!x.para }
    const k = ++l.sounds
    let begun = false
    try {
      const sound = voice?.engine ? say(x.text, voice, l.stop.signal) : null
      if (!sound?.[Symbol.asyncIterator]) { const wav = await sound; if (!l.stale) put(its, wav); return }
      for await (const p of sound) {
        if (l.stale) return
        put(begun ? { k } : { ...its, k, rate: p.rate }, Buffer.from(p.pcm.buffer, p.pcm.byteOffset, p.pcm.byteLength))
        begun = true
      }
      if (!l.stale) put(begun ? { k, over: true } : its)
    } catch (e) { if (!l.stale) put(begun ? { k, over: true, failed: e.message } : { ...its, failed: e.message }) }
  }

  return {
    // What the page sent: { have, live } for a piece; { look } where it asks for one; { missing, have } when sound
    // before it isn't here (have: from where it's needed, null: all of it).
    async take(conv, id, head, sound, { ask }) {
      if (!/^[\w-]{4,64}$/.test(String(id || ''))) throw Object.assign(new Error('Which turn?'), { status: 400 })
      const key = `${conv}/${id}`
      const at = num(head.at)
      let t = turns.get(key)
      // (Its sound from the first of it the page still has: base.)
      const first = at === num(head.base)
      if (!t || (first && at > t.have)) {
        if (head.words == null && !first) return { missing: true, have: null }
        if (t) stale(t, Infinity)
        t = { conv, base: at, have: at, sound: new Int16Array(RATE * 8), looks: new Map(), at: now() }
        turns.set(key, t)
        tidy()
      }
      t.at = now()
      const had = t.have
      if (!add(t, at, sound)) return { missing: true, have: t.have }
      if (head.look == null) {
        const words = head.live && t.have > had ? await live(id, t.sound.slice(Math.max(had, t.base) - t.base, t.have - t.base), { turn: id, from: 0, to: t.have }).catch(() => null) : null
        return { have: t.have, live: words }
      }
      const old = t.looks.get(num(head.look))
      if (old) return { look: old, have: t.have }
      if (head.words == null && t.have < num(head.to)) return { missing: true, have: t.have }
      return { look: look(t, head, ask, id), have: t.have }
    },
    // The rest of a look, from its `seen`th part on, each as it's ready; null when there's been nothing for a moment.
    async *rest(l, seen = 0) {
      for (let i = num(seen); ;) {
        if (i < l.events.length) { yield l.events[i++]; continue }
        if (l.done) return
        const got = await new Promise((r) => { const k = setTimeout(() => { l.waiting.delete(f); r(false) }, BEAT_MS); const f = () => { clearTimeout(k); r(true) }; l.waiting.add(f) })
        if (!got) yield null
      }
    },
    // Not wanted (they went on talking, or it was said another way): no more is made of it.
    drop(conv, id, n) {
      const t = turns.get(`${conv}/${id}`)
      const l = t?.looks.get(num(n))
      if (l) leave(l)
    },
    close(conv) { for (const [k, t] of turns) if (t.conv === conv) { stale(t, Infinity); turns.delete(k) } },
    size: () => turns.size,
  }
}
