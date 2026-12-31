// What else has a microphone open now, anywhere this computer knows of: a dictation, in any window (the one over
// other apps too) or on a paired phone, whose page says so for as long as it goes; or a meeting being recorded,
// its recording paused (off the record) too.
// Talk to Chief of Staff listens for nobody meanwhile: those words aren't for it (src/voice/talk.js).
const STALE_MS = 10_000 // a page that went away without a word (it says so again every four seconds)

export function makeListening({ meeting = () => null, changed = () => {}, now = Date.now } = {}) {
  const pages = new Map() // id -> { at (when it last said so), since, what }
  const heard = new Map() // id -> how much it has said, by its own count (n)
  let told = ''
  const what = () => {
    for (const [id, p] of pages) if (now() - p.at > STALE_MS) pages.delete(id)
    return meeting() ? 'meeting' : [...pages.values()].at(-1)?.what || null
  }
  const by = () => { const w = what(); return w && w !== 'meeting' ? [...pages.keys()].at(-1) : null }
  const since = () => { const w = what(); return w && w !== 'meeting' ? [...pages.values()].at(-1).since : 0 }
  // (Another page's, or another question, is news too, though it's the same that's listened for.)
  const look = () => { const w = what(); const is = `${w} ${by()} ${since()}`; if (is !== told && (w || told)) { told = w ? is : ''; changed(w) } return w }
  return {
    now: what, by, since,
    look, // (asked every second: a meeting started or stopped, a page gone)
    // n: how many times that page has said something: two sent one after the other may get here the other way round, and
    // the older isn't news then. from: since when, where that's known (a question to Talk: talk.js started).
    dictating(id, on, kind = 'dictation', n = 0, from = 0) {
      if (!/^[\w-]{6,64}$/.test(String(id || ''))) throw Object.assign(new Error('Which page?'), { status: 400 })
      look()
      if (Number.isSafeInteger(n) && n > 0) {
        if (n < (heard.get(id) || 0)) return look()
        heard.delete(id)
        heard.set(id, n)
        if (heard.size > 200) heard.delete(heard.keys().next().value)
      }
      if (!on) pages.delete(id); else if (pages.has(id) || pages.size < 50) pages.set(id, { at: now(), since: from || pages.get(id)?.since || now(), what: kind === 'talk' ? 'talk' : 'dictation' }) // (never one forgotten for another)
      return look()
    },
  }
}
