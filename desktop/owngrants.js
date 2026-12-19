// What Bridge AI itself is allowed on a Mac: Screen Recording, Accessibility (and posting keys with
// it) and Input Monitoring. They're Bridge AI's own, the one entry macOS lists for each, and every
// tool that sees the screen or presses keys runs as Bridge AI's (screenhelper.js, oneApp), so the
// switch you turn on for Bridge AI is the one that counts.
//
// Nothing here ever turns one off, or on. There's no tccutil here, no hand-over and no seal: a look
// reads what macOS says for Bridge AI now and says it (main.js lookAtGrants). Agents you run in
// Bridge AI are Bridge AI's too, as commands in Terminal are Terminal's, so they can use what's on
// (SECURITY.md); that's said where you turn it on (the Permissions panel's rows), never undone here.
//
// Earlier versions handed these to a helper app inside Bridge AI and took Bridge
// AI's own off. A Mac where one was handed then (handed, the app's sealed state) and where it's off
// for Bridge AI now is told once, calmly, to turn it on for Bridge AI: what needs it is off until then.
// Once for good (told, tell: kept in the app's sealed state, as a profile's notice was), never again
// on a later launch, so someone who leaves one off isn't asked at every start.
// The helper's own entry, where System Settings lists it, is left as it is; nothing uses it.
//
// look({ id, own, seen, handed, told, tell }): own({ full }) resolves what macOS lets Bridge AI do now
// ({ screen, accessibility, post, listen }: true, false, or null when it couldn't be read; fresh: a
// new process's reading, own-access, when one was made for this look); handed() what an older version
// handed over ({ screen, accessibility, listen }, or 'all'); seen: what this run has said already
// (newSeen). Resolves { now: { screen, accessibility, listen }, off, unknown, said: [{ kind, log,
// title?, body? }] }: each look that finds something new says one line for the log with what was
// read, and that nothing was changed.
const GROUPS = {
  screen: { name: 'Screen Recording', pane: 'Screen & System Audio Recording', own: (o) => o.screen },
  accessibility: { name: 'Accessibility', pane: 'Accessibility', own: (o) => any(o.accessibility, o.post) },
  listen: { name: 'Input Monitoring', pane: 'Input Monitoring', own: (o) => o.listen },
}
// true if either is, false only if both are known to be off, else null (not known).
function any(...xs) { return xs.some((x) => x === true) ? true : xs.every((x) => x === false) ? false : null }
const known = (x) => (x === true || x === false ? x : null)
const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const fourOf = (o) => (o && typeof o === 'object' && !o.error ? { screen: known(o.screen), accessibility: known(o.accessibility), post: known(o.post), listen: known(o.listen) } : null)
const newSeen = () => ({ last: null, moved: new Set(), fresh: null })
const word = (x) => (x === true ? 'on' : x === false ? 'off' : 'unknown')

async function look({ id, own, seen = newSeen(), handed = () => ({}), told = () => [], tell = () => {}, full = false } = {}) {
  seen.moved ||= new Set()
  const out = { now: {}, off: [], unknown: [], said: [] }
  if (!id || typeof own !== 'function') return out
  const raw = (await Promise.resolve(own({ full })).catch(() => null)) || {}
  // (A new process's reading when there is one, else the last one this run: the app's own view of
  // itself stays as it was when it started until it starts again.)
  if (fourOf(raw.fresh)) seen.fresh = fourOf(raw.fresh)
  const mine = seen.fresh || fourOf(raw) || fourOf({})
  for (const [g, x] of Object.entries(GROUPS)) {
    const v = known(x.own(mine))
    out.now[g] = v
    if (v === false) out.off.push(g)
    if (v === null) out.unknown.push(g)
  }
  const key = JSON.stringify(out.now)
  // One line for the log whenever what's read changes (and at a run's first look): what was read,
  // how, and that nothing was changed.
  if (seen.last !== key) {
    seen.last = key
    const how = seen.fresh ? 'read now by a new process run as Bridge AI' : 'as Bridge AI read it when it started'
    out.said.push({ kind: 'looked', log: `Permissions for Bridge AI itself (${id}), ${how}: ${Object.entries(GROUPS).map(([g, x]) => `${x.name} ${word(out.now[g])}`).join(', ')}. Nothing was turned off or on: Bridge AI never changes these.` })
  }
  // An older version handed one over and took Bridge AI's own off: said once, calmly.
  const was = (() => { try { return handed() || {} } catch { return {} } })()
  const wasHanded = (g) => was === 'all' || !!was[g]
  // (Once for good: told() is what was said on an earlier launch, kept sealed; tell(groups) keeps it.)
  const toldNow = (() => { try { const t = told(); return Array.isArray(t) ? t : [] } catch { return [] } })()
  const moved = out.off.filter((g) => wasHanded(g) && !seen.moved.has(g) && !toldNow.includes(g))
  if (moved.length) {
    for (const g of moved) seen.moved.add(g)
    try { tell(moved) } catch { /* said this run all the same */ }
    const names = list(moved.map((g) => GROUPS[g].name))
    const it = moved.length > 1 ? 'them' : 'it'
    out.said.push({ kind: 'moved', title: `Turn on ${names} for Bridge AI`, body: `Bridge AI now uses its own ${names}. Turn ${it} on for Bridge AI in System Settings › Privacy & Security.`, log: `${names}: off for Bridge AI itself (${id}), which an earlier version took off when it handed ${it} to a helper. Bridge AI uses its own now; asked once to turn ${it} on for Bridge AI. Nothing was turned off or on.` })
  }
  return out
}

// bridgekeys own-access, run as the app's own (so macOS answers for Bridge AI itself): its file checked
// against the app's signature before it's started (check(file): main.js checkTool; one that isn't the
// one built with this app is never run), its running process checked again before it's told to answer
// (verify(pid); it answers only once "go" comes on its stdin): { screen, accessibility, post, listen },
// or null when that can't be said (no file, not as built, killed, no answer in 8 seconds).
function ownAccess({ file, verify = null, check = null, spawn = require('node:child_process').spawn, ms = 8000 }) {
  return new Promise((resolve) => {
    if (typeof check === 'function') {
      Promise.resolve(check(file)).then((ok) => (ok === true ? resolve(ownAccess({ file, verify, spawn, ms })) : resolve(null)), () => resolve(null))
      return
    }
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

// What a capture test as Bridge AI's own says (bridgecapture list's answer, parsed: main.js
// screenUsable): true when it lists a screen; false only for macOS's refusal (not-allowed, or
// ScreenCaptureKit's "the user declined", -3801), which a restart of Bridge AI is what fixes; null for
// anything else (another ScreenCaptureKit failure, no answer), which says nothing and never asks for a
// restart. why: ScreenCaptureKit's own words, for the log (never a window's name).
function captureVerdict(j) {
  const why = j && typeof j.why === 'string' ? j.why.replace(/[\r\n]+/g, ' ').slice(0, 160) : ''
  if (j && Array.isArray(j.screens) && j.screens.length > 0) return { v: true, why: '' }
  const refused = !!j && (j.error === 'not-allowed' || (j.error === 'failed' && /-3801\b|declined|not authori[sz]ed|\bTCC\b/i.test(why)))
  return { v: refused ? false : null, why, error: j && typeof j.error === 'string' ? j.error.slice(0, 40) : null }
}

module.exports = { look, GROUPS, newSeen, ownAccess, captureVerdict }
