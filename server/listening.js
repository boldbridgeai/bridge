// What else has a microphone open now, anywhere this computer knows of: a dictation, in any window (the one over
// other apps too) or on a paired phone, whose page says so for as long as it goes; or a meeting being recorded.
// Talk to Chief of Staff listens for nobody meanwhile: those words aren't for it (src/voice/talk.js).
const STALE_MS = 10_000 // a page that went away without a word (it says so again every four seconds)

export function makeListening({ meeting = () => null, changed = () => {}, now = Date.now } = {}) {
  const pages = new Map() // id -> when it last said so
  let told = null
  const what = () => {
    for (const [id, at] of pages) if (now() - at > STALE_MS) pages.delete(id)
    return meeting()?.status === 'recording' ? 'meeting' : pages.size ? 'dictation' : null
  }
  const look = () => { const w = what(); if (w !== told) { told = w; changed(w) } return w }
  return {
    now: what,
    look, // (asked every second: a meeting started or stopped, a page gone)
    dictating(id, on) {
      if (!/^[\w-]{6,64}$/.test(String(id || ''))) throw Object.assign(new Error('Which page?'), { status: 400 })
      look()
      if (!on) pages.delete(id); else if (pages.has(id) || pages.size < 50) pages.set(id, now()) // (never one forgotten for another)
      return look()
    },
  }
}
