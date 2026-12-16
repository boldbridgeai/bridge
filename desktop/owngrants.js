// What Bridge AI itself is allowed on a Mac, handed over to Bridge AI Screen (main.js keepOwnGrantsOff).
// Every agent Bridge AI starts runs as Bridge AI's, as far as macOS is concerned (it counts a program
// as the app responsible for it, as one started in Terminal counts as Terminal's), so Screen
// Recording, Accessibility or Input Monitoring left on Bridge AI would be the agent's to use. Bridge
// AI's own features use Bridge AI Screen for them (screenhelper.js).
//
// The rule, once one is handed over: Bridge AI's own is taken off unless Bridge AI Screen answered,
// in that same look, without it while Bridge AI's own is known to be on (instead: left on, and said),
// or the person chose at the computer to keep it on Bridge AI (tied). Everything else fails closed:
// a Bridge AI Screen that doesn't answer (stopped, hung, failing to start) after the first moments of
// a run, a probe of it that doesn't answer or isn't its own program, a reading of Bridge AI's own that
// can't be made: Bridge AI's own is taken off, and a Bridge AI Screen that isn't answering is said
// plainly. Only as the app starts (GRACE, main.js) is a Bridge AI Screen that hasn't answered yet
// waited for, looked at again every two seconds: that's when Quit & Reopen brings Bridge AI back.
//
// Handing over, for each of the three (posting keys goes with Accessibility), decided each time from
// what macOS says now and from what the app has kept sealed (appstate.js handed, tied, suspects),
// never from a plain file. What Bridge AI Screen holds is what it can use now: the running helper's
// answer, checked by a probe (a new process of it, checked to be its own program before it runs:
// native/bridgescreen.swift probeNow) whenever Bridge AI's own might be taken off; a running app keeps
// its first answer, so a probe saying no where the running one says yes means it was taken away since
// (less: the app starts Bridge AI Screen again).
//   not handed yet, Bridge AI has it, Bridge AI Screen hasn't      pending: Bridge AI keeps it, so
//            nothing stops working on a Mac nobody is at, and its features run as the app's own
//            meanwhile (screenhelper.js route). A card (Settings › Permissions) and a notification ask
//            for Bridge AI Screen. Allow on the card asks macOS for it as Bridge AI Screen and opens
//            System Settings at it; it's handed only once Bridge AI Screen is seen holding it.
//   Bridge AI Screen seen holding it                               handed, for good (hand). From then
//            on Bridge AI's own is taken off (tccutil reset <service> <its own bundle id>: no
//            password) at every look while anything reads it on or can't read it (a reset of what's
//            off changes nothing). Said: "moved" the first time, "taken off again" after (someone
//            turned it on for Bridge AI), decided from own-access's own reading (a new process,
//            own().fresh), never twice for one grant; "macOS takes it off once Bridge AI starts again"
//            once a run (later). A profile (MDM) is said only for Accessibility (posting keys), the one
//            a profile can turn on (Screen Recording and Input Monitoring a profile can only deny or
//            leave to the person), and only on a Mac a management service enrolled (managed()), once.
//            Right after a reset made while Bridge AI's own was known on, a checked probe looks again:
//            Bridge AI Screen no longer having it then is a suspect (kept sealed, said in the log): on
//            some Macs turning it off for Bridge AI turns it off for Bridge AI Screen too, and a
//            program resetting Bridge AI Screen's at that moment looks the same. Seen twice (a minute
//            apart at least), the card asks the person, at the computer (never while an agent has the
//            screen: main.js), whether to keep it on Bridge AI (agents could use it) or try again;
//            only that choice, sealed, stops the resets for it (tied), and Settings undoes it.
//   handed, Bridge AI Screen answers without it, Bridge AI has it  instead: Bridge AI's is left as it
//            is, its features use it meanwhile (main.js ownUsable), and the card says calmly that
//            agents could use it too, with Allow Bridge AI Screen to move it over. Bridge AI Screen
//            losing one twice within an hour (taken: held then not, or its running answer yes and a
//            probe's no, five minutes apart at least): said plainly as something on this Mac taking it
//            away (SECURITY.md: a program resetting it).
//   handed, Bridge AI Screen answers without it, Bridge AI's not known to have it   lost: said once a
//            run, and the card asks for Bridge AI Screen again; Bridge AI's own is taken off unless
//            it's known off (a reading that can't be made counts as on).
//   handed, Bridge AI Screen doesn't answer                         waiting as the app starts (nothing
//            taken, looked at again); after that, down: Bridge AI's own taken off, and said plainly
//            (a notification once a run, and the card: Bridge AI Screen isn't answering).
//   macOS gives it to Bridge AI Screen, which still can't use it after starting again   stale: left
//            as it is (Bridge AI's is kept), and said in the log once a run (Diagnose says more).
// Nothing is ever turned on here.
// check({ id, own, helper, probe, tccutil, handed, hand, tied, suspects, suspect, managed, grace,
// seen, now }): own() and helper() resolve what macOS lets each do now ({ screen, accessibility,
// post, listen }: true, false, or null when it couldn't be read; own()'s fresh: own-access's reading
// alone, when it was run for this look; helper() null when Bridge AI Screen can't be reached, and its
// stale: what macOS gives it that it still can't use); probe({ again }) a checked new process of
// Bridge AI Screen's answer, the same four (again: a new one, right after a reset), or null;
// handed() what has been handed for good ({ screen, accessibility, listen }, or 'all'); hand(group)
// records one; tied() the groups the person chose to keep on Bridge AI ({ group: when }); suspects()
// each group's suspects ({ group: [when, ...] }), suspect(group, when) records one; managed() whether
// a management service enrolled this Mac; grace: the app is just starting (a Bridge AI Screen that
// hasn't answered is waited for); seen: what this run has said already (newSeen). Resolves { reset,
// pending, managed, lost, instead, taken, stale, later, tied, ask, suspected, less, waiting, down,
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
const newSeen = () => ({ pending: new Set(), moved: new Set(), managed: new Set(), lost: new Set(), instead: new Set(), stale: new Set(), later: new Set(), reset: new Set(), off: new Set(), held: new Set(), losses: new Map(), taken: new Set(), tied: new Set(), ask: new Set(), down: new Set() })
const fourOf = (o) => (o && typeof o === 'object' && !o.error ? { screen: known(o.screen), accessibility: known(o.accessibility), post: known(o.post), listen: known(o.listen) } : null)
const HOUR = 60 * 60_000
// Losses counted from a running answer yes and a probe's no: five minutes apart at least (one taking
// away, before Bridge AI Screen is started again, is one loss). One gone right after a reset of the
// app's own counts too (a program resetting Bridge AI Screen's then looks just like it).
const LOSS_GAP = 5 * 60_000
// A suspect counts for 30 days; two, a minute apart at least, ask the person.
const SUSPECT_FOR = 30 * 24 * HOUR
const SUSPECT_GAP = 60_000
// Whether `profiles status -type enrollment` says a management service enrolled this Mac (main.js
// managedMac): "MDM enrollment: Yes" (or "Yes (User Approved)"); "No", or anything else, isn't.
const enrolled = (text) => /^\s*MDM enrollment:\s*Yes\b/im.test(String(text || ''))
const suspectsOf = (all, g, t) => (Array.isArray(all?.[g]) ? all[g].filter((x) => Number.isFinite(x) && t - x < SUSPECT_FOR) : [])

async function check({ id, own, helper, probe = null, tccutil, handed = () => ({}), hand = () => {}, tied = () => ({}), suspects = () => ({}), suspect = () => {}, managed = () => false, grace = false, seen = newSeen(), now = Date.now }) {
  for (const k of ['instead', 'stale', 'later', 'reset', 'off', 'held', 'taken', 'tied', 'ask', 'down']) seen[k] ||= new Set()
  seen.losses ||= new Map()
  const out = { reset: [], pending: [], managed: [], lost: [], instead: [], taken: [], stale: [], later: [], tied: [], ask: [], suspected: [], less: [], waiting: [], down: [], handed: [], helperDown: false, said: [] }
  if (!id || typeof tccutil !== 'function') return out
  const raw = (await Promise.resolve(own()).catch(() => null)) || {}
  const mine = fourOf(raw) || fourOf({})
  // (own-access's own reading, when it ran for this look: what's said is decided from it.)
  const fresh = fourOf(raw.fresh)
  const h = await Promise.resolve(helper()).catch(() => null)
  out.helperDown = !h
  const was = handed() || {}
  const isHanded = (g) => was === 'all' || !!was[g]
  const objOf = (fn) => { try { const t = fn(); return t && typeof t === 'object' ? t : {} } catch { return {} } }
  const tiedNow = objOf(tied)
  const suspectsNow = objOf(suspects)
  // A checked new process of Bridge AI Screen's, asked once a look, only when Bridge AI's own may be
  // taken off: what it can use now, not the running one's first answer. null: no answer, or not its
  // own program (nothing is decided from it: the running answer stands).
  let before
  const probeBefore = async () => {
    if (before === undefined) before = typeof probe === 'function' ? fourOf(await Promise.resolve(probe({ again: false })).catch(() => null)) : null
    return before
  }
  // (gap: one counted from a running answer yes and a probe's no, which stays so until Bridge AI
  // Screen is started again: five minutes apart at least. Held, then not: each time.)
  const addLoss = (g, gap) => {
    const ls = (seen.losses.get(g) || []).filter((t) => now() - t < HOUR)
    if (gap && ls.length && now() - ls.at(-1) < LOSS_GAP) return
    seen.losses.set(g, [...ls, now()])
  }
  const took = [] // { g, known, via: 'holds' | 'lacks' | 'down', check, suspect }
  const lossesNow = (g) => (seen.losses.get(g) || []).filter((t) => now() - t < HOUR).length
  const firstTime = []
  const resetGroup = async (g) => { for (const s of GROUPS[g].services) if (await Promise.resolve(tccutil(['reset', s, id])).catch(() => false)) out.reset.push(s) }
  const staleOf = (g) => !!h && Array.isArray(h.stale) && GROUPS[g].helper(Object.fromEntries(h.stale.map((k) => [k, true])))
  for (const [g, x] of Object.entries(GROUPS)) {
    const has = x.own(mine)
    const holds = !!h && x.helper(h)
    if (fresh && x.own(fresh) === false) seen.off.add(g)
    // Seen holding it: handed for good.
    if (holds && !isHanded(g)) { await Promise.resolve(hand(g)).catch(() => {}); firstTime.push(g); if (was !== 'all') was[g] = Date.now() }
    if (!isHanded(g)) {
      if (has === true && !holds && !staleOf(g)) out.pending.push(g)
      if (holds) seen.held.add(g)
      continue
    }
    out.handed.push(g)
    if (!h) {
      // As the app starts, Bridge AI Screen may not have answered yet: waited for (looked at again).
      if (grace) { out.waiting.push(g); continue }
      // Not answering after that (stopped, hung, failing to start): fail closed, and said.
      out.down.push(g)
      if (has !== false) { await resetGroup(g); took.push({ g, known: false, via: 'down' }) }
      continue
    }
    // (Bridge AI's own as own-access reads it; once reset this run, its cached reading isn't taken.)
    const hasNow = fresh ? x.own(fresh) : seen.reset.has(g) ? null : has
    // macOS gives it to Bridge AI Screen, which can't use it yet: Bridge AI's own left on only while
    // it's known on (as instead); one not known on is taken off (fail closed).
    if (!holds && staleOf(g)) {
      out.stale.push(g)
      if (hasNow !== true && has !== false) { await resetGroup(g); took.push({ g, known: false, via: 'lacks' }) }
      continue
    }
    // Holding it in its running answer: checked by a probe when Bridge AI's own may be taken off. A
    // probe saying no: taken away since it started (less). No answer from the probe: the running
    // answer stands (fail closed).
    let confirmed = holds
    if (holds && has !== false) { const p = await probeBefore(); if (p && !x.helper(p)) confirmed = false }
    if (confirmed) {
      seen.held.add(g)
      if (has === false) continue
      // The person chose, at the computer, to keep it on Bridge AI (main.js, sealed): left on.
      if (tiedNow[g]) { if (has === true) out.tied.push(g); continue }
      await resetGroup(g)
      const again = seen.reset.has(g)
      // (check: a probe had Bridge AI Screen holding it, so one right after is asked. suspect: and
      // own-access, a new process, read Bridge AI's own on in this very look, the first since a
      // reading of it off: only then could this reset have taken anything. The app's own cached
      // reading never counts.)
      const ownOn = !!fresh && x.own(fresh) === true && (!again || seen.off.has(g))
      took.push({ g, via: 'holds', check: !!before && x.helper(before), suspect: ownOn && !!before && x.helper(before), known: fresh ? ownOn : has === true && !again })
      continue
    }
    // Bridge AI Screen lacks it (its running answer, or a probe's). Losing it is counted (taken).
    if (holds) out.less.push(g)
    if (seen.held.has(g)) { seen.held.delete(g); addLoss(g, false) } else if (holds) addLoss(g, true)
    // On for Bridge AI: left on, used by its features meanwhile, and said (instead).
    if (hasNow === true) {
      out.instead.push(g)
      if (lossesNow(g) >= 2) out.taken.push(g)
      continue
    }
    // Not known to be on for Bridge AI: taken off unless it's known off (a reading that can't be
    // made counts as on), and said as lost.
    if (has !== false) { await resetGroup(g); took.push({ g, known: false, via: 'lacks' }) }
    out.lost.push(g)
    if (lossesNow(g) >= 2) out.taken.push(g)
  }
  // Right after a reset made while a probe had Bridge AI Screen holding it, a new checked probe:
  // Bridge AI Screen no longer having it is a loss (taken, as any: a program resetting Bridge AI
  // Screen's at that moment looks the same), and, when own-access read Bridge AI's own on in this
  // very look, a suspect (sealed, a minute apart at least). Never decided here: seen twice, the
  // person is asked (ask, below).
  const hit = new Set()
  const checks = took.filter((t) => t.check)
  if (checks.length && typeof probe === 'function') {
    const after = fourOf(await Promise.resolve(probe({ again: true })).catch(() => null))
    if (after) {
      for (const { g, suspect: maySuspect } of checks) {
        if (GROUPS[g].helper(after)) continue
        hit.add(g)
        seen.held.delete(g)
        addLoss(g, false)
        if (lossesNow(g) >= 2 && !out.taken.includes(g)) out.taken.push(g)
        if (!maySuspect) continue
        const had = suspectsOf(suspectsNow, g, now())
        if (!had.length || now() - had.at(-1) >= SUSPECT_GAP) { await Promise.resolve(suspect(g, now())).catch(() => {}); suspectsNow[g] = [...had, now()] }
        out.suspected.push(g)
      }
    }
  }
  for (const g of out.handed) if (!tiedNow[g] && suspectsOf(suspectsNow, g, now()).length >= 2) out.ask.push(g)
  // Looked at again: one still on is a profile's only for what a profile can turn on, and only where
  // a management service enrolled this Mac; elsewhere macOS takes it off Bridge AI once Bridge AI
  // starts again. Said, never retried in a loop.
  const kept = took.filter(({ g }) => !hit.has(g))
  const afterOwn = kept.length ? (await Promise.resolve(own({ full: true })).catch(() => null)) || {} : {}
  const afterMine = fourOf(afterOwn.fresh) || fourOf(afterOwn) || fourOf({})
  const isManaged = kept.some(({ g }) => GROUPS[g].profile && GROUPS[g].own(afterMine) === true) ? await Promise.resolve(managed()).catch(() => false) === true : false
  const gone = []
  for (const { g, known: wasOn, via } of kept) {
    const stillOn = GROUPS[g].own(afterMine) === true
    if (stillOn && isManaged && GROUPS[g].profile) out.managed.push(g)
    else {
      if (stillOn) out.later.push(g)
      if (wasOn && via === 'holds') gone.push(g)
    }
    // (Reset this run; a reading of it off since is what lets the next one on be said.)
    seen.reset.add(g)
    if (GROUPS[g].own(afterMine) === false) seen.off.add(g)
    else seen.off.delete(g)
  }
  for (const g of hit) seen.reset.add(g)
  const resetHere = new Set(took.map((t) => t.g))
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
  // Bridge AI Screen not answering after the start: said plainly, once a run, with what's taken off.
  const downNew = out.down.filter((g) => !seen.down.has(g))
  if (downNew.length) out.said.push({ kind: 'down', title: 'Bridge AI Screen isn\'t answering', body: `Meeting capture, dictation paste and Remote Screen need it. Until it answers, Bridge AI takes ${names(downNew)} off itself too, so agents can't use ${it(downNew)}. Open Settings › Permissions to try again.`, log: `Bridge AI Screen (${id}.screen) isn't answering (stopped, not answering or not starting): ${names(downNew)} ${out.down.some((g) => resetHere.has(g)) ? 'taken off Bridge AI itself' : 'already off for Bridge AI itself'} (${id}) meanwhile, so agents can't use ${it(downNew)}.` })
  for (const g of downNew) seen.down.add(g)
  if (h) seen.down.clear()
  // A suspect: said in the log each time; seen twice, the person is asked, once a run.
  if (out.suspected.length) {
    const n = Math.max(...out.suspected.map((g) => suspectsOf(suspectsNow, g, now()).length))
    out.said.push({ kind: 'suspect', log: `${names(out.suspected)}: Bridge AI Screen (${id}.screen) held ${it(out.suspected)} (its running process and a checked new one) just before Bridge AI's own (${id}) was reset, and a checked new one doesn't just after. On some Macs turning it off for Bridge AI turns it off for Bridge AI Screen too; a program resetting Bridge AI Screen's at that moment looks the same. Seen ${n} time${n === 1 ? '' : 's'} in 30 days; ${n >= 2 ? 'Settings › Permissions asks whether to keep it on Bridge AI.' : 'seen again, you\'ll be asked whether to keep it on Bridge AI.'}` })
  }
  const askNew = out.ask.filter((g) => !seen.ask.has(g))
  if (askNew.length) out.said.push({ kind: 'ask', title: `Keep ${names(askNew)} on Bridge AI?`, body: `Twice, as Bridge AI turned ${names(askNew)} off for itself, Bridge AI Screen lost ${it(askNew)} too: either this Mac ties the two, or another program on this Mac reset Bridge AI Screen's at that moment. Choose in Settings › Permissions.`, log: `${names(askNew)}: asked in Settings › Permissions whether to keep ${it(askNew)} on Bridge AI itself (${id}), where agents could use ${it(askNew)}, or try again. Until you choose, Bridge AI's own is taken off as before.` })
  for (const g of askNew) seen.ask.add(g)
  for (const g of Object.keys(GROUPS)) if (!out.ask.includes(g)) seen.ask.delete(g)
  const tiedNew = out.tied.filter((g) => !seen.tied.has(g))
  if (tiedNew.length) out.said.push({ kind: 'tied', log: `${names(tiedNew)} left on for Bridge AI itself (${id}), as you chose in Settings › Permissions: agents can use ${it(tiedNew)}. Clear Bridge AI's Entry Again there takes ${it(tiedNew)} off it again.` })
  for (const g of tiedNew) seen.tied.add(g)
  if (h) for (const g of Object.keys(GROUPS)) if (!out.tied.includes(g)) seen.tied.delete(g)
  const managedNew = out.managed.filter((g) => !seen.managed.has(g))
  if (managedNew.length) out.said.push({ kind: 'managed', title: `${names(managedNew)} is managed by this Mac's profile`, body: `This Mac's management profile allows ${names(managedNew)} for Bridge AI. Ask your administrator to allow Bridge AI Screen (${id}.screen) instead.`, log: `${names(managedNew)} stays on for Bridge AI itself (${id}) after a reset, on a Mac a management service enrolled: a profile (MDM, PPPC) may allow it. Agents can use it until the profile allows it to ${id}.screen instead.` })
  for (const g of managedNew) seen.managed.add(g)
  const lostNew = out.lost.filter((g) => !seen.lost.has(g))
  if (lostNew.length) {
    const offOwn = lostNew.filter((g) => !resetHere.has(g))
    const tookOwn = lostNew.filter((g) => resetHere.has(g))
    out.said.push({ kind: 'lost', title: `Turn ${names(lostNew)} back on for Bridge AI Screen`, body: `${names(lostNew)} was turned off for Bridge AI Screen. Click to turn ${it(lostNew)} back on so Bridge AI can ${forWhat(lostNew)}.`, log: `${names(lostNew)} is no longer on for Bridge AI Screen (${id}.screen): what needs ${it(lostNew)} is off until ${lostNew.length > 1 ? 'they are' : 'it\'s'} allowed to Bridge AI Screen again.${offOwn.length ? ` ${names(offOwn)}: off for Bridge AI itself (${id}) too.` : ''}${tookOwn.length ? ` ${names(tookOwn)}: Bridge AI's own couldn't be read as off, so ${tookOwn.length > 1 ? 'they were' : 'it was'} taken off Bridge AI itself (${id}) too.` : ''}` })
  }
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
  if (takenNew.length) out.said.push({ kind: 'taken', title: `${names(takenNew)} keeps turning off for Bridge AI Screen`, body: `Bridge AI Screen lost ${names(takenNew)} more than once in the last hour. Check what's resetting permissions on this Mac, then turn Bridge AI Screen back on.`, log: `${names(takenNew)}: Bridge AI Screen (${id}.screen) lost ${it(takenNew)} more than once in the last hour (some of it, maybe, right as Bridge AI reset its own): something on this Mac may be taking ${it(takenNew)} away.` })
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

// The person's answer to "Keep it on Bridge AI?" (main.js bridge:screen-tied), and its undoing, for
// one or several groups at once (kind: a group, or a list: one Touch ID for the whole choice). keep:
// Bridge AI leaves them on for itself, where agents could use them, so it's taken only from someone
// at this computer: never before the server is proven (proven), never while Bridge AI's own
// Accessibility or posting keys reads on or can't be read (accessibility(): true, false or null; with
// it, a program an agent runs could press Keep), only when the server says no agent holds the screen
// with nobody at it (someoneHere()), and only with Touch ID or the login password, asked by Bridge AI
// Screen (authenticate(reason): LocalAuthentication; none to ask with, refused). One not given puts
// Keep off for a while (cooldown: { until }, kept by the caller; 30 seconds, said). again: the
// suspects forgotten, resets go on. clear: keep undone. Each is saved in both of the app's copies of
// its state (state.saveBoth) and said done only then; a Keep that isn't saved in both is taken back
// (undo), a Clear stays and is tried again (state.behind). { ok } or { ok: false, why }.
const COOLDOWN = 30_000
async function choose({ kind, choice, state, ask = [], proven = () => false, accessibility = async () => null, someoneHere = async () => ({ ok: false }), authenticate = async () => ({ ok: false }), cooldown = { until: 0 }, now = Date.now }) {
  const kinds = [...new Set((Array.isArray(kind) ? kind : [kind]).map(String))]
  if (!kinds.length || kinds.length > 3 || !kinds.every((k) => GROUPS[k]) || !['keep', 'again', 'clear'].includes(choice)) return { ok: false, why: 'That isn\'t a choice here.' }
  if (!state || state.damaged || !state.trusted || typeof state.saveBoth !== 'function') return { ok: false, why: 'Bridge AI\'s own state can\'t be checked with Bridge AI Screen now, so this can\'t be saved. Try again in a moment.' }
  const objOf = (k) => { const v = state.get(k); return v && typeof v === 'object' && !Array.isArray(v) ? { ...v } : {} }
  const tied = objOf('tied')
  const sus = objOf('suspects')
  const names = list(kinds.map((k) => GROUPS[k].name))
  if (choice === 'keep') {
    if (!kinds.every((k) => ask.includes(k))) return { ok: false, why: 'There\'s nothing to keep now.' }
    const wait = Math.ceil(((Number(cooldown?.until) || 0) - now()) / 1000)
    if (wait > 0) return { ok: false, why: `Touch ID or your password wasn't given just now, so Keep waits a moment: try again in ${wait} second${wait === 1 ? '' : 's'}.` }
    if (!proven()) return { ok: false, why: 'Bridge AI hasn\'t checked its own server yet, so this can\'t be kept now. Try again in a moment.' }
    const acc = await Promise.resolve(accessibility()).catch(() => null)
    if (acc !== false) return { ok: false, why: acc === true ? 'Accessibility is on for Bridge AI itself, so a program an agent runs could press this for you. Turn Accessibility off for Bridge AI in System Settings first (Bridge AI Screen keeps its own), then choose again.' : 'Bridge AI couldn\'t read whether Accessibility is on for itself, so this can\'t be kept now. Try again in a moment.' }
    const here = await Promise.resolve(someoneHere()).catch(() => null)
    if (!here?.ok) return { ok: false, why: here?.why || 'Bridge AI couldn\'t check that someone is at this computer. Try again in a moment.' }
    const a = await Promise.resolve(authenticate(`keep ${names} on for Bridge AI itself, where agents you run could use ${kinds.length > 1 ? 'them' : 'it'}`)).catch(() => null)
    if (!a?.ok) {
      if (cooldown && typeof cooldown === 'object') cooldown.until = now() + COOLDOWN
      return { ok: false, why: `${a?.why || `Touch ID or your password is needed to keep ${names} on Bridge AI.`} Keep can be tried again in 30 seconds.` }
    }
    for (const k of kinds) tied[k] = now()
  } else if (choice === 'clear') for (const k of kinds) delete tied[k]
  for (const k of kinds) delete sus[k]
  const saved = await Promise.resolve(state.saveBoth({ tied, suspects: sus }, { undo: choice === 'keep' })).catch(() => false)
  if (!saved) return { ok: false, why: choice === 'keep' ? 'It couldn\'t be saved with Bridge AI Screen too, so it isn\'t kept. Try again in a moment.' : 'It couldn\'t be saved with Bridge AI Screen too yet, so it may come back. Bridge AI keeps trying, and says so here until it\'s saved.' }
  return { ok: true }
}

module.exports = { check, choose, GROUPS, newSeen, ownAccess, enrolled }
