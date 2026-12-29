// The road to the computer, for a conversation (converse.js) and what it reads aloud (speak.js): whether it's there
// now, and something asked again until it gets there. A phone's connection drops, for a second or for minutes; what
// was said isn't lost for that, nor is it said that something failed when it's only late.
//
// Through the relay, its page knows at once (bridgeRelay.link; a relay page from before doesn't have it); anywhere,
// so does a request that didn't get there, or has gone silent.
const relay = (() => { try { return window.parent !== window ? window.parent.bridgeRelay?.link || null : null } catch { return null } })()

let since = null // when it was first known to be down
const subs = new Set()
const tell = () => { for (const f of subs) f() }
export function linkDown() { if (since != null) return; since = Date.now(); relay?.ask?.(); tell() }
export function linkUp() { if (since != null) { since = null; tell() } }
// For how long it's been down, in ms; 0: it's there.
export const linkGone = () => (since == null ? 0 : Math.max(1, Date.now() - since))
export function onLink(fn) { subs.add(fn); return () => subs.delete(fn) }
relay?.subscribe?.(() => { if (relay.up()) linkUp(); else linkDown() })

// It didn't get there, or its answer didn't get back: not an answer that says no.
export const notThere = (e) => !!e && e.name !== 'AbortError' && (e.away === true || e.noAnswer === true || e instanceof TypeError || e.status === 503 || e.status === 504)
const pause = (ms) => new Promise((r) => { let off = () => {}; const go = () => { clearTimeout(k); off(); r() }; const k = setTimeout(go, ms); off = onLink(() => { if (since == null) go() }) })
// fn asked again until there's an answer, whatever it is, or it's not wanted any more (then null). It has to be safe
// to ask twice: the computer tells the second from a new one.
export async function untilThere(fn, wanted = () => true) {
  for (let n = 0; wanted(); n++) {
    try {
      const r = await fn()
      linkUp()
      return r
    } catch (e) {
      if (!notThere(e)) { linkUp(); throw e }
      linkDown()
      await pause(Math.min(2000, 250 * 2 ** n))
    }
  }
  return null
}
