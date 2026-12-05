// What Bridge AI itself is allowed on a Mac, handed over to Bridge AI Screen (main.js keepOwnGrantsOff).
// Every agent Bridge AI starts runs as Bridge AI's, as far as macOS is concerned (it counts a program
// as the app responsible for it, as one started in Terminal counts as Terminal's), so Screen
// Recording, Accessibility or Input Monitoring left on Bridge AI would be the agent's to use. Bridge
// AI's own features use Bridge AI Screen for them (screenhelper.js).
//
// Handing over, for each of the three (posting keys goes with Accessibility), decided each time from
// what macOS says now and from what the app has kept sealed (appstate.js handed), never from a plain
// file:
//   not handed yet, Bridge AI has it, Bridge AI Screen hasn't      pending: Bridge AI keeps it, so
//            nothing stops working on a Mac nobody is at, and its features run as the app's own
//            meanwhile (screenhelper.js route). A card (Settings › Permissions) and a notification ask
//            for Bridge AI Screen.
//   Bridge AI Screen seen holding it, or you chose Allow on the card     handed, for good (hand):
//            from then on Bridge AI's own is taken off at every look (tccutil reset <service> <its
//            own bundle id>: no password, no other app touched), whether Bridge AI Screen answers or
//            not, and whether or not Bridge AI's own could be read (unknown counts as on). Said:
//            "moved" the first time, "taken off again" after (someone turned it on for Bridge AI).
//            Still on after a reset: a profile on this Mac (MDM) keeps it, and it can't be taken off
//            here: said once (managedSaid, sealed), as that.
//   handed, and Bridge AI Screen no longer has it                   lost: off for both, said once a
//            run, and the card asks for Bridge AI Screen again.
// Nothing is ever turned on here.
// check({ id, own, helper, tccutil, handed, hand, seen }): own() and helper() resolve what macOS lets
// each do now ({ screen, accessibility, post, listen }: true, false, or null when it couldn't be read;
// helper() null when Bridge AI Screen can't be reached); handed() what has been handed for good
// ({ screen, accessibility, listen }, or 'all'); hand(group) records one; seen: what this run has said
// already ({ pending, moved, managed, lost }: sets; managed is the sealed one). Resolves
// { reset, pending, managed, lost, handed, helperDown, said: [{ title, body, log, kind }] }.
const GROUPS = {
  screen: { services: ['ScreenCapture'], name: 'Screen Recording', own: (o) => o.screen, helper: (h) => !!h.screen },
  accessibility: { services: ['Accessibility', 'PostEvent'], name: 'Accessibility', own: (o) => any(o.accessibility, o.post), helper: (h) => !!h.accessibility },
  listen: { services: ['ListenEvent'], name: 'Input Monitoring', own: (o) => o.listen, helper: (h) => !!(h.listen || h.accessibility) },
}
// true if either is, false only if both are known to be off, else null (not known).
function any(...xs) { return xs.some((x) => x === true) ? true : xs.every((x) => x === false) ? false : null }
const known = (x) => (x === true || x === false ? x : null)
const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const newSeen = () => ({ pending: new Set(), moved: new Set(), managed: new Set(), lost: new Set() })

async function check({ id, own, helper, tccutil, handed = () => ({}), hand = () => {}, seen = newSeen() }) {
  const out = { reset: [], pending: [], managed: [], lost: [], handed: [], helperDown: false, said: [] }
  if (!id || typeof tccutil !== 'function') return out
  const raw = (await Promise.resolve(own()).catch(() => null)) || {}
  const mine = { screen: known(raw.screen), accessibility: known(raw.accessibility), post: known(raw.post), listen: known(raw.listen) }
  const h = await Promise.resolve(helper()).catch(() => null)
  out.helperDown = !h
  const was = handed() || {}
  const isHanded = (g) => was === 'all' || !!was[g]
  const took = []
  const firstTime = []
  for (const [g, x] of Object.entries(GROUPS)) {
    const has = x.own(mine)
    // Seen holding it: handed for good.
    if (h && x.helper(h) && !isHanded(g)) { await Promise.resolve(hand(g)).catch(() => {}); firstTime.push(g); if (was !== 'all') was[g] = Date.now() }
    if (isHanded(g)) {
      out.handed.push(g)
      if (has !== false) {
        for (const s of x.services) if (await Promise.resolve(tccutil(['reset', s, id])).catch(() => false)) out.reset.push(s)
        took.push({ g, known: has === true })
      }
      if (h && !x.helper(h)) out.lost.push(g)
    } else if (has === true) out.pending.push(g)
  }
  // Looked at again: one still on is a profile's (or the reset didn't take): said, never retried in a loop.
  const after = took.length ? (await Promise.resolve(own({ full: true })).catch(() => null)) || {} : {}
  const afterMine = { screen: known(after.screen), accessibility: known(after.accessibility), post: known(after.post), listen: known(after.listen) }
  const gone = []
  for (const { g, known: wasOn } of took) {
    if (GROUPS[g].own(afterMine) === true) out.managed.push(g)
    else if (wasOn) gone.push(g)
  }
  const names = (gs) => list(gs.map((g) => GROUPS[g].name))
  const first = gone.filter((g) => firstTime.includes(g))
  const again = gone.filter((g) => !first.includes(g))
  if (first.length) out.said.push({ kind: 'moved', title: `${names(first)} moved to Bridge AI Screen`, body: `Bridge AI took ${first.length > 1 ? 'them' : 'it'} off itself, so agents, which run as Bridge AI, can't use ${first.length > 1 ? 'them' : 'it'}. Its own features use Bridge AI Screen.`, log: `${names(first)} taken off Bridge AI itself (${id}): Bridge AI Screen holds ${first.length > 1 ? 'them' : 'it'} now.` })
  if (again.length) out.said.push({ kind: 'again', title: `Bridge AI took ${names(again)} off itself`, body: `It was turned on for Bridge AI, which agents run as, after something Bridge AI started asked for it. Bridge AI's own features use Bridge AI Screen.`, log: `${names(again)} was on for Bridge AI itself (${id}) again and was taken off: something run under Bridge AI asked macOS for it, and it was turned on in System Settings.` })
  for (const g of gone) seen.moved.add(g)
  const managedNew = out.managed.filter((g) => !seen.managed.has(g))
  if (managedNew.length) out.said.push({ kind: 'managed', title: `${names(managedNew)} for Bridge AI is set by this Mac's profile`, body: `A management profile allows ${managedNew.length > 1 ? 'them' : 'it'} to Bridge AI, so agents can use ${managedNew.length > 1 ? 'them' : 'it'} too. Ask whoever manages this Mac to allow ${managedNew.length > 1 ? 'them' : 'it'} to Bridge AI Screen (${id}.screen) instead.`, log: `${names(managedNew)} stays on for Bridge AI itself (${id}) after a reset: a profile (MDM, PPPC) allows it. Agents can use it until the profile allows it to ${id}.screen instead.` })
  for (const g of managedNew) seen.managed.add(g)
  const lostNew = out.lost.filter((g) => !seen.lost.has(g))
  if (lostNew.length) out.said.push({ kind: 'lost', title: `Bridge AI Screen no longer has ${names(lostNew)}`, body: `It was turned off for Bridge AI Screen, so what needs ${lostNew.length > 1 ? 'them' : 'it'} is off until you allow ${lostNew.length > 1 ? 'them' : 'it'} again in Settings › Permissions. Bridge AI doesn't use its own instead.`, log: `${names(lostNew)} is no longer on for Bridge AI Screen (${id}.screen), and stays off for Bridge AI itself: what needs it is off until it's allowed to Bridge AI Screen again.` })
  for (const g of lostNew) seen.lost.add(g)
  for (const g of Object.keys(GROUPS)) if (!out.lost.includes(g)) seen.lost.delete(g)
  const pendingNew = out.pending.filter((g) => !seen.pending.has(g))
  if (pendingNew.length) out.said.push({ kind: 'pending', title: 'Allow Bridge AI Screen to keep agents off the screen', body: `Bridge AI's screen and keyboard features now run in Bridge AI Screen. Until you allow it ${names(pendingNew)}, they use what you allowed Bridge AI, which agents can use too.`, log: `${names(pendingNew)} still on for Bridge AI itself (${id}), not yet for Bridge AI Screen: kept until Bridge AI Screen has ${pendingNew.length > 1 ? 'them' : 'it'}.` })
  for (const g of pendingNew) seen.pending.add(g)
  return out
}

// bridgekeys own-access, run as the app's own (so macOS answers for Bridge AI itself), checked by its
// running process before it's told to answer (verify(pid): main.js, its signature; it answers only
// once "go" comes on its stdin): { screen, accessibility, post, listen }, or null when that can't be
// said (no file, not as built, killed, no answer in 8 seconds), which check takes as maybe on.
function ownAccess({ file, verify = null, spawn = require('node:child_process').spawn, ms = 8000 }) {
  return new Promise((resolve) => {
    let p
    try { p = spawn(file, ['own-access'], { stdio: ['pipe', 'pipe', 'ignore'] }) } catch { return resolve(null) }
    let out = ''
    let done = false
    const end = (v) => { if (done) return; done = true; clearTimeout(t); try { if (p.exitCode === null && p.signalCode === null) p.kill('SIGKILL') } catch { /* gone */ } resolve(v) }
    const t = setTimeout(() => end(null), ms)
    p.on('error', () => end(null))
    p.stdin.on('error', () => {})
    p.stdout.on('data', (d) => { out += d })
    p.on('close', () => { let j = null; try { j = JSON.parse(out.trim().split('\n').pop()) } catch { /* none */ } end(j && typeof j === 'object' && !Array.isArray(j) ? j : null) })
    p.on('spawn', async () => {
      if (verify && !(await Promise.resolve(verify(p.pid)).catch(() => false))) return end(null)
      try { p.stdin.end('go\n') } catch { end(null) }
    })
  })
}

module.exports = { check, GROUPS, newSeen, ownAccess }
