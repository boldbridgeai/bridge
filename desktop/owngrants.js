// What Bridge AI itself is allowed on a Mac, handed over to Bridge AI Screen (main.js keepOwnGrantsOff).
// Every agent Bridge AI starts runs as Bridge AI's, as far as macOS is concerned (it counts a program
// as the app responsible for it, as one started in Terminal counts as Terminal's), so Screen
// Recording, Accessibility or Input Monitoring left on Bridge AI would be the agent's to use. Bridge
// AI's own features use Bridge AI Screen for them (screenhelper.js).
//
// Handing over, for each of the three (posting keys goes with Accessibility), decided each time from
// what macOS says now and from what the app has kept sealed (appstate.js handed), never from a plain
// file. What Bridge AI Screen holds is what it can use now: the running helper's answer, after it's
// been started again for one macOS gave it since it started (screenhelper.js status: a probe, a new
// process, says what macOS gives it; a running app gets a switch turned on later only once it's
// started again).
//   not handed yet, Bridge AI has it, Bridge AI Screen hasn't      pending: Bridge AI keeps it, so
//            nothing stops working on a Mac nobody is at, and its features run as the app's own
//            meanwhile (screenhelper.js route). A card (Settings › Permissions) and a notification ask
//            for Bridge AI Screen, which is never asked for one it holds already. Allow on the card
//            asks macOS for it as Bridge AI Screen and opens System Settings at it; it's handed only
//            once Bridge AI Screen is seen holding it.
//   Bridge AI Screen seen holding it (and able to use it)         handed, for good (hand): from then
//            on Bridge AI's own is taken off (tccutil reset <service> <its own bundle id>: no password,
//            no other app touched), whether Bridge AI Screen answers or not, and whether or not
//            Bridge AI's own could be read (unknown counts as on). Said: "moved" the first time,
//            "taken off again" after (someone turned it on for Bridge AI). macOS applies a reset to a
//            running app only once it's started again, so Bridge AI's own can read on until then: it's
//            taken off at every look all the same (a reset of what's off changes nothing), so one
//            turned on for Bridge AI later in the run goes within one look; what's said is decided
//            from own-access's own reading (a new process, own().fresh), never twice for one grant
//            (a reading of it off comes between), and "macOS takes it off once Bridge AI starts
//            again" once a run (later). A profile (MDM) is said only on a Mac a management service
//            enrolled (managed(): it alone can keep it on), once (managedSaid, sealed).
//   handed, Bridge AI Screen no longer has it, and Bridge AI has   instead: Bridge AI's is left as it
//            is (never taken away while Bridge AI Screen lacks it), and the card says plainly to turn
//            on Bridge AI Screen instead, with Allow; once it's on, Bridge AI's goes as above.
//            Bridge AI Screen losing one it held twice within an hour (taken): said plainly as
//            something on this Mac taking it away, once a run (SECURITY.md: a program resetting it).
//   handed, and neither has it                                      lost: off for both, said once a
//            run, and the card asks for Bridge AI Screen again.
//   macOS gives it to Bridge AI Screen, which still can't use it after starting again   stale: left
//            as it is (Bridge AI's is kept), and said in the log once a run (Diagnose says more).
// Nothing is ever turned on here.
// check({ id, own, helper, tccutil, handed, hand, managed, seen, now }): own() and helper() resolve
// what macOS lets each do now ({ screen, accessibility, post, listen }: true, false, or null when it
// couldn't be read; own()'s fresh: own-access's reading alone, when it was run for this look;
// helper() null when Bridge AI Screen can't be reached, and its stale: what macOS gives it that it
// still can't use); handed() what has been handed for good ({ screen, accessibility, listen }, or
// 'all'); hand(group) records one; managed() whether a management service enrolled this Mac; seen:
// what this run has said already (newSeen; managed is the sealed one). Resolves { reset, pending,
// managed, lost, instead, taken, stale, later, handed, helperDown, said: [{ title, body, log, kind }] }.
const GROUPS = {
  screen: { services: ['ScreenCapture'], name: 'Screen Recording', own: (o) => o.screen, helper: (h) => !!h.screen },
  accessibility: { services: ['Accessibility', 'PostEvent'], name: 'Accessibility', own: (o) => any(o.accessibility, o.post), helper: (h) => !!h.accessibility },
  listen: { services: ['ListenEvent'], name: 'Input Monitoring', own: (o) => o.listen, helper: (h) => !!(h.listen || h.accessibility) },
}
// true if either is, false only if both are known to be off, else null (not known).
function any(...xs) { return xs.some((x) => x === true) ? true : xs.every((x) => x === false) ? false : null }
const known = (x) => (x === true || x === false ? x : null)
const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const newSeen = () => ({ pending: new Set(), moved: new Set(), managed: new Set(), lost: new Set(), instead: new Set(), stale: new Set(), later: new Set(), reset: new Set(), off: new Set(), held: new Set(), losses: new Map(), taken: new Set() })
const fourOf = (o) => (o && typeof o === 'object' ? { screen: known(o.screen), accessibility: known(o.accessibility), post: known(o.post), listen: known(o.listen) } : null)
const HOUR = 60 * 60_000

async function check({ id, own, helper, tccutil, handed = () => ({}), hand = () => {}, managed = () => false, seen = newSeen(), now = Date.now }) {
  for (const k of ['instead', 'stale', 'later', 'reset', 'off', 'held', 'taken']) seen[k] ||= new Set()
  seen.losses ||= new Map()
  const out = { reset: [], pending: [], managed: [], lost: [], instead: [], taken: [], stale: [], later: [], handed: [], helperDown: false, said: [] }
  if (!id || typeof tccutil !== 'function') return out
  const raw = (await Promise.resolve(own()).catch(() => null)) || {}
  const mine = fourOf(raw)
  // (own-access's own reading, when it ran for this look: what's said is decided from it.)
  const fresh = fourOf(raw.fresh)
  const h = await Promise.resolve(helper()).catch(() => null)
  out.helperDown = !h
  const was = handed() || {}
  const isHanded = (g) => was === 'all' || !!was[g]
  const took = []
  const firstTime = []
  const staleOf = (g) => !!h && Array.isArray(h.stale) && GROUPS[g].helper(Object.fromEntries(h.stale.map((k) => [k, true])))
  for (const [g, x] of Object.entries(GROUPS)) {
    const has = x.own(mine)
    const holds = !!h && x.helper(h)
    // Bridge AI Screen held it and doesn't now: each time, kept for an hour (taken, below).
    if (holds) seen.held.add(g)
    else if (h && seen.held.has(g)) { seen.held.delete(g); seen.losses.set(g, [...(seen.losses.get(g) || []).filter((t) => now() - t < HOUR), now()]) }
    if (fresh && x.own(fresh) === false) seen.off.add(g)
    // Seen holding it: handed for good.
    if (holds && !isHanded(g)) { await Promise.resolve(hand(g)).catch(() => {}); firstTime.push(g); if (was !== 'all') was[g] = Date.now() }
    if (isHanded(g)) {
      out.handed.push(g)
      // macOS gives it to Bridge AI Screen, which can't use it yet: nothing taken from Bridge AI.
      if (!holds && staleOf(g)) { out.stale.push(g); continue }
      // Bridge AI Screen lacks it and Bridge AI has it (turned on for it instead): left on, and said;
      // and when Bridge AI Screen keeps losing it, said as something on this Mac taking it away.
      // (Bridge AI's own as own-access reads it; once reset this run, its cached reading isn't taken.)
      const hasNow = fresh ? x.own(fresh) : seen.reset.has(g) ? null : has
      if (h && !holds && hasNow === true) {
        out.instead.push(g)
        if ((seen.losses.get(g) || []).filter((t) => now() - t < HOUR).length >= 2) out.taken.push(g)
        continue
      }
      // Taken off at every look while anything reads it on (a reset of what's off changes nothing):
      // macOS shows a reset to a running Bridge AI only once it starts again, so it can read on
      // until then, and one turned on for it later in the run must still go. Said as one that was on:
      // the first time in a run; after that, only by own-access's own reading, with one of it off
      // between (a cached reading that stays on never says it twice).
      if (has !== false) {
        for (const s of x.services) if (await Promise.resolve(tccutil(['reset', s, id])).catch(() => false)) out.reset.push(s)
        const again = seen.reset.has(g)
        took.push({ g, known: fresh ? x.own(fresh) === true && (!again || seen.off.has(g)) : has === true && !again })
      }
      if (h && !holds) out.lost.push(g)
    } else if (has === true && !holds && !staleOf(g)) out.pending.push(g)
  }
  // Looked at again: one still on is a profile's only where a management service enrolled this Mac;
  // elsewhere macOS takes it off Bridge AI once Bridge AI starts again. Said, never retried in a loop.
  const after = took.length ? (await Promise.resolve(own({ full: true })).catch(() => null)) || {} : {}
  const afterMine = fourOf(after.fresh) || fourOf(after)
  const isManaged = took.some(({ g }) => GROUPS[g].own(afterMine) === true) ? await Promise.resolve(managed()).catch(() => false) === true : false
  const gone = []
  for (const { g, known: wasOn } of took) {
    const stillOn = GROUPS[g].own(afterMine) === true
    if (stillOn && isManaged) out.managed.push(g)
    else {
      if (stillOn) out.later.push(g)
      if (wasOn) gone.push(g)
    }
    // (Reset this run; a reading of it off since is what lets the next one on be said.)
    seen.reset.add(g)
    if (GROUPS[g].own(afterMine) === false) seen.off.add(g)
    else seen.off.delete(g)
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
  const insteadNew = out.instead.filter((g) => !seen.instead.has(g))
  if (insteadNew.length) out.said.push({ kind: 'instead', title: `Turn on Bridge AI Screen instead`, body: `${names(insteadNew)} is on for Bridge AI, which agents run as, and off for Bridge AI Screen. Turn on Bridge AI Screen instead in System Settings; Bridge AI then takes its own off.`, log: `${names(insteadNew)} is on for Bridge AI itself (${id}) and off for Bridge AI Screen (${id}.screen): left on, and asked to turn on Bridge AI Screen instead.` })
  for (const g of insteadNew) seen.instead.add(g)
  for (const g of Object.keys(GROUPS)) if (!out.instead.includes(g)) seen.instead.delete(g)
  const staleNew = out.stale.filter((g) => !seen.stale.has(g))
  if (staleNew.length) out.said.push({ kind: 'stale', log: `macOS gives ${names(staleNew)} to Bridge AI Screen (${id}.screen), which still can't use ${staleNew.length > 1 ? 'them' : 'it'} after starting again: Bridge AI's own is left as it is. Settings › Permissions › Show Details › Diagnose Bridge AI Screen says more.` })
  for (const g of staleNew) seen.stale.add(g)
  const takenNew = out.taken.filter((g) => !seen.taken.has(g))
  if (takenNew.length) out.said.push({ kind: 'taken', title: `Something on this Mac keeps taking ${names(takenNew)} from Bridge AI Screen`, body: `Bridge AI Screen had ${takenNew.length > 1 ? 'them' : 'it'} and lost ${takenNew.length > 1 ? 'them' : 'it'} more than once in the last hour, and ${takenNew.length > 1 ? 'they are' : 'it is'} on for Bridge AI, which agents run as. Check what's running on this Mac, then turn on Bridge AI Screen again.`, log: `${names(takenNew)}: Bridge AI Screen (${id}.screen) lost ${takenNew.length > 1 ? 'them' : 'it'} more than once in the last hour, and ${takenNew.length > 1 ? 'they are' : 'it is'} on for Bridge AI itself (${id}): something on this Mac may be taking ${takenNew.length > 1 ? 'them' : 'it'} away.` })
  for (const g of takenNew) seen.taken.add(g)
  const laterNew = out.later.filter((g) => !seen.later.has(g))
  for (const g of laterNew) seen.later.add(g)
  if (laterNew.length) out.said.push({ kind: 'later', log: `${names(laterNew)} reset for Bridge AI itself (${id}); macOS takes ${laterNew.length > 1 ? 'them' : 'it'} off Bridge AI once Bridge AI starts again.` })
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
