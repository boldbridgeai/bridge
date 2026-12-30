// What else has a microphone open now, anywhere this computer knows of: a dictation, in any window (the one over
// other apps too) or on a paired phone, whose page says so for as long as it goes; or a meeting being recorded,
// its recording paused (off the record) too.
// Talk to Chief of Staff listens for nobody meanwhile: those words aren't for it (src/voice/talk.js).
const STALE_MS = 10_000 // a page that went away without a word (it says so again every four seconds)

export function makeListening({ meeting = () => null, changed = () => {}, now = Date.now } = {}) {
  const pages = new Map() // id -> { at (when it last said so), since, what }
  const said = new Map() // id -> the number of the last thing it said, the newest page last
  let told = null, toldBy = null
  const what = () => {
    for (const [id, p] of pages) if (now() - p.at > STALE_MS) pages.delete(id)
    return meeting() ? 'meeting' : [...pages.values()].at(-1)?.what || null
  }
  const by = () => { const w = what(); return w && w !== 'meeting' ? [...pages.keys()].at(-1) : null }
  // (Another page listening for the same is news too: the one before it gives way.)
  const look = () => { const w = what(), p = by(); if (w !== told || p !== toldBy) { told = w; toldBy = p; changed(w) } return w }
  return {
    now: what,
    by,
    since: () => { const w = what(); return w && w !== 'meeting' ? [...pages.values()].at(-1).since : 0 },
    look, // (asked every second: a meeting started or stopped, a page gone)
    // n: which of the page's own this is, counting up. One that arrives after a later one says nothing any more.
    dictating(id, on, kind = 'dictation', n = 0) {
      if (!/^[\w-]{6,64}$/.test(String(id || ''))) throw Object.assign(new Error('Which page?'), { status: 400 })
      look()
      if (Number.isSafeInteger(n) && n > 0) {
        if (n < (said.get(id) || 0)) return look()
        said.delete(id); said.set(id, n)
        if (said.size > 200) said.delete(said.keys().next().value)
      }
      if (!on) pages.delete(id); else if (pages.has(id) || pages.size < 50) pages.set(id, { at: now(), since: pages.get(id)?.since || now(), what: kind === 'talk' ? 'talk' : 'dictation' }) // (never one forgotten for another)
      return look()
    },
  }
}
