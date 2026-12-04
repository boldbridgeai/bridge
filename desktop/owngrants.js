// What Bridge AI itself is allowed on a Mac, handed over to Bridge AI Screen (main.js keepOwnGrantsOff).
// Every agent Bridge AI starts runs as Bridge AI's, as far as macOS is concerned (it counts a program
// as the app responsible for it, as one started in Terminal counts as Terminal's), so Screen
// Recording, Accessibility or Input Monitoring left on Bridge AI would be the agent's to use. Bridge
// AI's own features use Bridge AI Screen for them (screenhelper.js).
//
// Handing over, for each of the three (and posting keys, with Accessibility), decided each time from
// what macOS says now, never from a note kept on disk:
//   Bridge AI Screen doesn't have it yet, Bridge AI does   pending: Bridge AI keeps it, so nothing
//            stops working on a Mac nobody is at, and its features run as the app's own meanwhile
//            (screenhelper.js route). A card (Settings › Permissions) and a notification ask for
//            Bridge AI Screen.
//   Bridge AI Screen has it, and Bridge AI does too        Bridge AI's is taken off (tccutil reset
//            <service> <its own bundle id>: no password, no other app touched), and said: "moved"
//            the first time, "taken off again" after (someone turned it on for Bridge AI, answering
//            macOS's question for a program Bridge AI started). Looked at again after: still on, it's
//            set by a profile on this Mac (MDM) and can't be taken off here: said once, as that.
//   Bridge AI doesn't have it                               nothing to do.
// Nothing is ever turned on here.
// check({ id, own, helper, tccutil, seen }): own() and helper() resolve what macOS lets each do now
// ({ screen, accessibility, post, listen }; helper() null when there's no Bridge AI Screen to hand to);
// seen: what this run has said already (said once a run, or once ever for a profile's). Resolves
// { reset, pending, managed, said: [{ title, body, log, kind }] }.
const GROUPS = {
  screen: { services: ['ScreenCapture'], name: 'Screen Recording', own: (o) => !!o.screen, helper: (h) => !!h.screen },
  accessibility: { services: ['Accessibility', 'PostEvent'], name: 'Accessibility', own: (o) => !!(o.accessibility || o.post), helper: (h) => !!h.accessibility },
  listen: { services: ['ListenEvent'], name: 'Input Monitoring', own: (o) => !!o.listen, helper: (h) => !!(h.listen || h.accessibility) },
}
const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)

async function check({ id, own, helper, tccutil, seen = { pending: new Set(), moved: new Set(), managed: new Set() } }) {
  const out = { reset: [], pending: [], managed: [], said: [] }
  if (!id || typeof tccutil !== 'function') return out
  const mine = (await Promise.resolve(own()).catch(() => null)) || {}
  const h = await Promise.resolve(helper()).catch(() => null)
  if (!h) return out // (no Bridge AI Screen to hand to: nothing is taken off, or the features would stop)
  const took = []
  for (const [g, x] of Object.entries(GROUPS)) {
    if (!x.own(mine)) continue
    if (!x.helper(h)) { out.pending.push(g); continue }
    for (const s of x.services) if (await Promise.resolve(tccutil(['reset', s, id])).catch(() => false)) out.reset.push(s)
    took.push(g)
  }
  // Looked at again: one still on is a profile's (or the reset didn't take): said, never retried in a loop.
  const after = took.length ? (await Promise.resolve(own({ full: true })).catch(() => null)) || {} : {}
  const gone = []
  for (const g of took) (GROUPS[g].own(after) ? out.managed : gone).push(g)
  const names = (gs) => list(gs.map((g) => GROUPS[g].name))
  const first = gone.filter((g) => !seen.moved.has(g))
  const again = gone.filter((g) => seen.moved.has(g))
  if (first.length) out.said.push({ kind: 'moved', title: `${names(first)} moved to Bridge AI Screen`, body: `Bridge AI took ${first.length > 1 ? 'them' : 'it'} off itself, so agents, which run as Bridge AI, can't use ${first.length > 1 ? 'them' : 'it'}. Its own features use Bridge AI Screen.`, log: `${names(first)} taken off Bridge AI itself (${id}): Bridge AI Screen holds ${first.length > 1 ? 'them' : 'it'} now.` })
  if (again.length) out.said.push({ kind: 'again', title: `Bridge AI took ${names(again)} off itself`, body: `It was turned on for Bridge AI, which agents run as, after something Bridge AI started asked for it. Bridge AI's own features use Bridge AI Screen.`, log: `${names(again)} was on for Bridge AI itself (${id}) again and was taken off: something run under Bridge AI asked macOS for it, and it was turned on in System Settings.` })
  for (const g of gone) seen.moved.add(g)
  const managedNew = out.managed.filter((g) => !seen.managed.has(g))
  if (managedNew.length) out.said.push({ kind: 'managed', title: `${names(managedNew)} for Bridge AI is set by this Mac's profile`, body: `A management profile allows ${managedNew.length > 1 ? 'them' : 'it'} to Bridge AI, so agents can use ${managedNew.length > 1 ? 'them' : 'it'} too. Ask whoever manages this Mac to allow ${managedNew.length > 1 ? 'them' : 'it'} to Bridge AI Screen (${id}.screen) instead.`, log: `${names(managedNew)} stays on for Bridge AI itself (${id}) after a reset: a profile (MDM, PPPC) allows it. Agents can use it until the profile allows it to ${id}.screen instead.` })
  for (const g of managedNew) seen.managed.add(g)
  const pendingNew = out.pending.filter((g) => !seen.pending.has(g))
  if (pendingNew.length) out.said.push({ kind: 'pending', title: 'Allow Bridge AI Screen to keep agents off the screen', body: `Bridge AI's screen and keyboard features now run in Bridge AI Screen. Until you allow it ${names(pendingNew)}, they use what you allowed Bridge AI, which agents can use too.`, log: `${names(pendingNew)} still on for Bridge AI itself (${id}), not yet for Bridge AI Screen: kept until Bridge AI Screen has ${pendingNew.length > 1 ? 'them' : 'it'}.` })
  for (const g of pendingNew) seen.pending.add(g)
  return out
}

module.exports = { check, GROUPS }
