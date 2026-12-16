// What Bridge AI itself is allowed on a Mac, handed over to Bridge AI Screen (main.js keepOwnGrantsOff).
// Every agent Bridge AI starts runs as Bridge AI's, as far as macOS is concerned (it counts a program
// as the app responsible for it, as one started in Terminal counts as Terminal's), so Screen
// Recording, Accessibility or Input Monitoring left on Bridge AI would be the agent's to use. Bridge
// AI's own features use Bridge AI Screen for them (screenhelper.js).
//
// The rule: Bridge AI's own is taken off only when Bridge AI Screen, in that same look, answered,
// says it holds it, and a new process of it (a probe: what macOS gives it now) says so too. A
// Bridge AI Screen that hasn't answered (starting, stopped, slow, its probe failing), lacks it, or
// holds it only in its running process's first answer never leads to a reset. What you turn on stays
// on until Bridge AI Screen can do it instead.
//
// Handing over, for each of the three (posting keys goes with Accessibility), decided each time from
// what macOS says now and from what the app has kept sealed (appstate.js handed, tied), never from a
// plain file. What Bridge AI Screen holds is what it can use now: the running helper's answer, after
// it's been started again for one macOS gave it since it started (screenhelper.js status: a probe, a
// new process, says what macOS gives it; a running app gets a switch turned on later only once it's
// started again).
//   not handed yet, Bridge AI has it, Bridge AI Screen hasn't      pending: Bridge AI keeps it, so
//            nothing stops working on a Mac nobody is at, and its features run as the app's own
//            meanwhile (screenhelper.js route). A card (Settings › Permissions) and a notification ask
//            for Bridge AI Screen, which is never asked for one it holds already. Allow on the card
//            asks macOS for it as Bridge AI Screen and opens System Settings at it; it's handed only
//            once Bridge AI Screen is seen holding it.
//   Bridge AI Screen seen holding it                               handed, for good (hand). From then
//            on, at each look where Bridge AI Screen answers holding it and a probe of it agrees,
//            Bridge AI's own is taken off (tccutil reset <service> <its own bundle id>: no password),
//            whether or not Bridge AI's own could be read (unknown counts as on). Said: "moved" the
//            first time, "taken off again" after (someone turned it on for Bridge AI). macOS applies a
//            reset to a running app only once it's started again, so Bridge AI's own can read on
//            until then: it's taken off at each such look all the same (a reset of what's off changes
//            nothing), so one turned on for Bridge AI later in the run goes within one look; what's
//            said is decided from own-access's own reading (a new process, own().fresh), never twice
//            for one grant (a reading of it off comes between), and "macOS takes it off once Bridge
//            AI starts again" once a run (later). A profile (MDM) is said only for Accessibility
//            (posting keys), the one a profile can turn on (Screen Recording and Input Monitoring a
//            profile can only deny or leave to the person), and only on a Mac a management service
//            enrolled (managed()), once (managedSaid, sealed).
//            Right after a reset, a probe looks again: Bridge AI Screen no longer having it then means
//            the reset reached it too on this Mac (tied): kept sealed (tie), said plainly once, and
//            Bridge AI's own is never reset for it again here (the card says how to turn Bridge AI's
//            off in System Settings by hand, if you want agents not to have it).
//   handed, Bridge AI Screen answers without it, Bridge AI has it  instead: Bridge AI's is left as it
//            is, its features use it meanwhile (main.js ownUsable), and the card says calmly that
//            agents could use it too, with Allow Bridge AI Screen to move it over; once Bridge AI
//            Screen holds it, Bridge AI's goes as above. Bridge AI Screen losing one it held twice
//            within an hour (taken): said plainly as something on this Mac taking it away, once a run
//            (SECURITY.md: a program resetting it).
//   handed, Bridge AI Screen answers without it, Bridge AI hasn't   lost: said once a run, and the card
//            asks for Bridge AI Screen again.
//   handed, Bridge AI Screen doesn't answer                         nothing taken, nothing said for it
//            (helperDown: the app says what's stopping Bridge AI Screen).
//   macOS gives it to Bridge AI Screen, which still can't use it after starting again   stale: left
//            as it is (Bridge AI's is kept), and said in the log once a run (Diagnose says more).
// Nothing is ever turned on here.
// check({ id, own, helper, probe, tccutil, handed, hand, tied, tie, managed, seen, now }): own() and
// helper() resolve what macOS lets each do now ({ screen, accessibility, post, listen }: true, false,
// or null when it couldn't be read; own()'s fresh: own-access's reading alone, when it was run for
// this look; helper() null when Bridge AI Screen can't be reached, and its stale: what macOS gives it
// that it still can't use); probe({ again }) a new process of Bridge AI Screen's answer, the same
// four (again: not one kept from before the reset), or null; handed() what has been handed for good
// ({ screen, accessibility, listen }, or 'all'); hand(group) records one; tied() the groups whose
// reset reached Bridge AI Screen here ({ group: when }), tie(group) records one; managed() whether a
// management service enrolled this Mac; seen: what this run has said already (newSeen; managed is
// the sealed one). Resolves { reset, pending, managed, lost, instead, taken, stale, later, tied,
// handed, helperDown, said: [{ title, body, log, kind }] }.
const GROUPS = {
  // (profile: whether a management profile can turn it on for an app. Screen Recording and Input
  // Monitoring it can only deny, or leave to the person: PPPC's ScreenCapture and ListenEvent.)
  screen: { services: ['ScreenCapture'], name: 'Screen Recording', own: (o) => o.screen, helper: (h) => !!h.screen, profile: false },
  accessibility: { services: ['Accessibility', 'PostEvent'], name: 'Accessibility', own: (o) => any(o.accessibility, o.post), helper: (h) => !!h.accessibility, profile: true },
  listen: { services: ['ListenEvent'], name: 'Input Monitoring', own: (o) => o.listen, helper: (h) => !!(h.listen || h.accessibility), profile: false },
}
// true if either is, false only if both are known to be off, else null (not known).
function any(...xs) { return xs.some((x) => x === true) ? true : xs.every((x) => x === false) ? false : null }
const known = (x) => (x === true || x === false ? x : null)
const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const newSeen = () => ({ pending: new Set(), moved: new Set(), managed: new Set(), lost: new Set(), instead: new Set(), stale: new Set(), later: new Set(), reset: new Set(), off: new Set(), held: new Set(), losses: new Map(), taken: new Set(), tied: new Set() })
const fourOf = (o) => (o && typeof o === 'object' ? { screen: known(o.screen), accessibility: known(o.accessibility), post: known(o.post), listen: known(o.listen) } : null)
const HOUR = 60 * 60_000
// Whether `profiles status -type enrollment` says a management service enrolled this Mac (main.js
// managedMac): "MDM enrollment: Yes" (or "Yes (User Approved)"); "No", or anything else, isn't.
const enrolled = (text) => /^\s*MDM enrollment:\s*Yes\b/im.test(String(text || ''))

async function check({ id, own, helper, probe = null, tccutil, handed = () => ({}), hand = () => {}, tied = () => ({}), tie = () => {}, managed = () => false, seen = newSeen(), now = Date.now }) {
  for (const k of ['instead', 'stale', 'later', 'reset', 'off', 'held', 'taken', 'tied']) seen[k] ||= new Set()
  seen.losses ||= new Map()
  const out = { reset: [], pending: [], managed: [], lost: [], instead: [], taken: [], stale: [], later: [], tied: [], handed: [], helperDown: false, said: [] }
  if (!id || typeof tccutil !== 'function') return out
  const raw = (await Promise.resolve(own()).catch(() => null)) || {}
  const mine = fourOf(raw)
  // (own-access's own reading, when it ran for this look: what's said is decided from it.)
  const fresh = fourOf(raw.fresh)
  const h = await Promise.resolve(helper()).catch(() => null)
  out.helperDown = !h
  const was = handed() || {}
  const isHanded = (g) => was === 'all' || !!was[g]
  const tiedNow = (() => { try { const t = tied(); return t && typeof t === 'object' ? t : {} } catch { return {} } })()
  // A new process of Bridge AI Screen's, asked once a look and only before a reset: what it can use
  // now, not the running one's first answer. None (no probe, no answer): nothing is taken off.
  let before
  const probeBefore = async () => {
    if (before === undefined) before = typeof probe === 'function' ? fourOf(await Promise.resolve(probe({ again: false })).catch(() => null)) : null
    return before
  }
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
    if (!isHanded(g)) {
      if (has === true && !holds && !staleOf(g)) out.pending.push(g)
      continue
    }
    out.handed.push(g)
    // Bridge AI Screen didn't answer (starting, stopped, slow): nothing is taken off, and nothing is
    // said about it here (the app says what's stopping Bridge AI Screen).
    if (!h) continue
    // macOS gives it to Bridge AI Screen, which can't use it yet: nothing taken from Bridge AI.
    if (!holds && staleOf(g)) { out.stale.push(g); continue }
    // (Bridge AI's own as own-access reads it; once reset this run, its cached reading isn't taken.)
    const hasNow = fresh ? x.own(fresh) : seen.reset.has(g) ? null : has
    // Holding it, and able to use it: a new process of it says so too. Only then is Bridge AI's own
    // taken off, at every such look while anything reads it on (a reset of what's off changes
    // nothing): macOS shows a reset to a running Bridge AI only once it starts again, so it can read
    // on until then, and one turned on for it later in the run must still go. Said as one that was
    // on: the first time in a run; after that, only by own-access's own reading, with one of it off
    // between (a cached reading that stays on never says it twice).
    // (A probe that didn't answer says nothing either way: nothing taken off, nothing said.)
    if (holds && has !== false && !(await probeBefore())) continue
    const usable = holds && has !== false ? x.helper(before) : holds
    if (holds && usable) {
      if (has === false) continue
      // Its reset reached Bridge AI Screen too on this Mac: never again here; on for both, said.
      if (tiedNow[g]) { if (has === true) out.tied.push(g); continue }
      for (const s of x.services) if (await Promise.resolve(tccutil(['reset', s, id])).catch(() => false)) out.reset.push(s)
      const again = seen.reset.has(g)
      took.push({ g, known: fresh ? x.own(fresh) === true && (!again || seen.off.has(g)) : has === true && !again })
      continue
    }
    // Bridge AI Screen lacks it (or has it only in its running process's first answer): Bridge AI's
    // is left as it is. On for Bridge AI: used by its features meanwhile, and said (instead); and when
    // Bridge AI Screen keeps losing it, said as something on this Mac taking it away.
    if (hasNow === true) {
      out.instead.push(g)
      if ((seen.losses.get(g) || []).filter((t) => now() - t < HOUR).length >= 2) out.taken.push(g)
      continue
    }
    out.lost.push(g)
  }
  // Right after a reset, a new process of Bridge AI Screen's again: one it held a moment ago and
  // doesn't now means the reset reached it too (tied).
  const hit = new Set()
  if (took.length && typeof probe === 'function') {
    const after = fourOf(await Promise.resolve(probe({ again: true })).catch(() => null))
    if (after) for (const { g } of took) if (!GROUPS[g].helper(after)) { hit.add(g); out.tied.push(g); await Promise.resolve(tie(g)).catch(() => {}) }
  }
  // Looked at again: one still on is a profile's only for what a profile can turn on, and only where
  // a management service enrolled this Mac; elsewhere macOS takes it off Bridge AI once Bridge AI
  // starts again. Said, never retried in a loop.
  const kept = took.filter(({ g }) => !hit.has(g))
  const afterOwn = kept.length ? (await Promise.resolve(own({ full: true })).catch(() => null)) || {} : {}
  const afterMine = fourOf(afterOwn.fresh) || fourOf(afterOwn)
  const isManaged = kept.some(({ g }) => GROUPS[g].profile && GROUPS[g].own(afterMine) === true) ? await Promise.resolve(managed()).catch(() => false) === true : false
  const gone = []
  for (const { g, known: wasOn } of kept) {
    const stillOn = GROUPS[g].own(afterMine) === true
    if (stillOn && isManaged && GROUPS[g].profile) out.managed.push(g)
    else {
      if (stillOn) out.later.push(g)
      if (wasOn) gone.push(g)
    }
    // (Reset this run; a reading of it off since is what lets the next one on be said.)
    seen.reset.add(g)
    if (GROUPS[g].own(afterMine) === false) seen.off.add(g)
    else seen.off.delete(g)
  }
  for (const g of hit) seen.reset.add(g)
  const names = (gs) => list(gs.map((g) => GROUPS[g].name))
  const forWhat = (gs) => {
    const hasScreen = gs.includes('screen')
    const hasKeys = gs.includes('accessibility') || gs.includes('listen')
    if (hasScreen && hasKeys) return 'capture slides and speaker names in meetings, paste dictations, and show this Mac on your phone'
    if (hasScreen) return 'capture slides and speaker names in meetings and show this Mac on your phone'
    return 'paste what you dictate and listen for your dictation key'
  }
  const it = (gs) => (gs.length > 1 ? 'them' : 'it')
  const first = gone.filter((g) => firstTime.includes(g))
  const again = gone.filter((g) => !first.includes(g))
  if (first.length) out.said.push({ kind: 'moved', title: `Bridge AI Screen is ready for ${names(first)}`, body: `You're all set — Bridge AI's features now use Bridge AI Screen for ${names(first)}, and the old Bridge AI entry has been cleaned up.`, log: `${names(first)} taken off Bridge AI itself (${id}): Bridge AI Screen holds ${it(first)} now, and a new process of it can use ${it(first)}.` })
  if (again.length) out.said.push({ kind: 'again', title: `Bridge AI Screen already handles ${names(again)}`, body: `${names(again)} was turned back on for Bridge AI itself, so Bridge AI cleared it — its features already have what they need through Bridge AI Screen.`, log: `${names(again)} was on for Bridge AI itself (${id}) again and was taken off: Bridge AI Screen (${id}.screen) holds ${it(again)}, and a new process of it can use ${it(again)}.` })
  for (const g of gone) seen.moved.add(g)
  const tiedNew = out.tied.filter((g) => !seen.tied.has(g))
  if (tiedNew.length) {
    const fresh2 = tiedNew.filter((g) => hit.has(g))
    out.said.push({ kind: 'tied', title: fresh2.length ? `Turn ${names(fresh2)} back on for Bridge AI Screen` : `${names(tiedNew)} is on for Bridge AI too`, body: fresh2.length ? `Clearing Bridge AI's own entry turned ${names(fresh2)} off for Bridge AI Screen too on this Mac, so Bridge AI won't clear it again. Turn Bridge AI Screen back on in System Settings.` : `On this Mac, clearing Bridge AI's entry also turns ${names(tiedNew)} off for Bridge AI Screen, so Bridge AI leaves it. Agents you run could use it; turn Bridge AI off under ${names(tiedNew)} in System Settings if you'd rather they couldn't.`, log: fresh2.length ? `${names(fresh2)}: Bridge AI Screen (${id}.screen) held ${it(fresh2)} (its running process and a new one) just before Bridge AI's own (${id}) was reset, and a new process of it no longer has ${it(fresh2)} just after: on this Mac that reset reaches Bridge AI Screen too. Bridge AI's own is never reset for ${it(fresh2)} here again; Bridge AI Screen needs ${it(fresh2)} turned on again.` : `${names(tiedNew)} is on for Bridge AI itself (${id}) and for Bridge AI Screen (${id}.screen), and left so: resetting Bridge AI's reached Bridge AI Screen on this Mac before. Agents can use ${it(tiedNew)} until it's turned off for Bridge AI in System Settings.` })
  }
  for (const g of tiedNew) seen.tied.add(g)
  if (h) for (const g of Object.keys(GROUPS)) if (!out.tied.includes(g)) seen.tied.delete(g)
  const managedNew = out.managed.filter((g) => !seen.managed.has(g))
  if (managedNew.length) out.said.push({ kind: 'managed', title: `${names(managedNew)} is managed by this Mac's profile`, body: `This Mac's management profile allows ${names(managedNew)} for Bridge AI. Ask your administrator to allow Bridge AI Screen (${id}.screen) instead.`, log: `${names(managedNew)} stays on for Bridge AI itself (${id}) after a reset, on a Mac a management service enrolled: a profile (MDM, PPPC) may allow it. Agents can use it until the profile allows it to ${id}.screen instead.` })
  for (const g of managedNew) seen.managed.add(g)
  const lostNew = out.lost.filter((g) => !seen.lost.has(g))
  if (lostNew.length) out.said.push({ kind: 'lost', title: `Turn ${names(lostNew)} back on for Bridge AI Screen`, body: `${names(lostNew)} was turned off for Bridge AI Screen. Click to turn ${it(lostNew)} back on so Bridge AI can ${forWhat(lostNew)}.`, log: `${names(lostNew)} is no longer on for Bridge AI Screen (${id}.screen): what needs ${it(lostNew)} is off until ${lostNew.length > 1 ? 'they are' : 'it\'s'} allowed to Bridge AI Screen again. Nothing was taken off Bridge AI itself for ${it(lostNew)} in this look.` })
  for (const g of lostNew) seen.lost.add(g)
  // (Forgotten only when Bridge AI Screen answered: one that didn't is said again once it does.)
  if (h) for (const g of Object.keys(GROUPS)) if (!out.lost.includes(g)) seen.lost.delete(g)
  const insteadNew = out.instead.filter((g) => !seen.instead.has(g))
  if (insteadNew.length) out.said.push({ kind: 'instead', title: 'Turn on Bridge AI Screen instead', body: `${names(insteadNew)} is on for Bridge AI, so its features use that for now, and agents you run could use it too. Allow Bridge AI Screen to move it over.`, log: `${names(insteadNew)} is on for Bridge AI itself (${id}) and off for Bridge AI Screen (${id}.screen): left on (Bridge AI's features use it meanwhile, and agents could too), and asked to allow Bridge AI Screen instead.` })
  for (const g of insteadNew) seen.instead.add(g)
  if (h) for (const g of Object.keys(GROUPS)) if (!out.instead.includes(g)) seen.instead.delete(g)
  const staleNew = out.stale.filter((g) => !seen.stale.has(g))
  if (staleNew.length) out.said.push({ kind: 'stale', log: `macOS gives ${names(staleNew)} to Bridge AI Screen (${id}.screen), which still can't use ${it(staleNew)} after starting again: Bridge AI's own is left as it is. Settings › Permissions › Show Details › Diagnose Bridge AI Screen says more.` })
  for (const g of staleNew) seen.stale.add(g)
  const takenNew = out.taken.filter((g) => !seen.taken.has(g))
  if (takenNew.length) out.said.push({ kind: 'taken', title: `${names(takenNew)} keeps turning off for Bridge AI Screen`, body: `Bridge AI Screen lost ${names(takenNew)} more than once in the last hour while ${takenNew.length > 1 ? 'they stayed' : 'it stayed'} on for Bridge AI. Check what's resetting permissions on this Mac, then turn Bridge AI Screen back on.`, log: `${names(takenNew)}: Bridge AI Screen (${id}.screen) lost ${it(takenNew)} more than once in the last hour, and ${takenNew.length > 1 ? 'they are' : 'it is'} on for Bridge AI itself (${id}): something on this Mac may be taking ${it(takenNew)} away.` })
  for (const g of takenNew) seen.taken.add(g)
  const laterNew = out.later.filter((g) => !seen.later.has(g))
  for (const g of laterNew) seen.later.add(g)
  if (laterNew.length) out.said.push({ kind: 'later', log: `${names(laterNew)} reset for Bridge AI itself (${id}); macOS takes ${it(laterNew)} off Bridge AI once Bridge AI starts again.` })
  const pendingNew = out.pending.filter((g) => !seen.pending.has(g))
  if (pendingNew.length) out.said.push({ kind: 'pending', title: 'Turn on Bridge AI Screen', body: `Bridge AI uses Bridge AI Screen to ${forWhat(pendingNew)}. Click to turn on ${names(pendingNew)} for it.`, log: `${names(pendingNew)} still on for Bridge AI itself (${id}), not yet for Bridge AI Screen: kept until Bridge AI Screen has ${it(pendingNew)}.` })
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

module.exports = { check, GROUPS, newSeen, ownAccess, enrolled }
