// On This Mac, in the app itself (Settings › You › On This Mac; server/index.js /api/mac): the Tools
// key, the Computer Use key and the menu bar only.
//   The Tools key: off unless you pick one, from a few that macOS and its own apps don't use (TOOLS_KEYS,
//   the server's list too). Pressed in any app, Bridge AI comes forward at Tools. A key another app
//   holds isn't Bridge AI's to take: it says so (said), and you pick another.
//   The Computer Use Key: on unless you turn it off, one of PILOT_KEYS (⌥⇧Space first, by dictation's
//   ⌥Space; nothing of macOS's or its own apps' uses any of them: server/index.js). Heard as
//   dictation's key is (o.listen: native/bridgekeys' hotkey, pressed and let go, no permission). It
//   goes down: pilotDown at once (main.js shows the companion's tile by the pointer, Listening…, and
//   the box listens without coming forward), as dictation's pill shows at once. It's let go: pilotUp,
//   with tap when that was sooner than HOLD_MS (the box to type in, the listening dropped), else what
//   was said is the task, which starts. A key macOS or another app won't give it: the next of
//   PILOT_KEYS, unless one was picked in Settings (mac.pilotPicked), which is said there instead; never
//   your dictation key or Ask From Any App's (mac.pilotAvoid), which macOS would let both have, so one
//   press would be both.
//   Where it can't be heard let go (o.listen missing or failing to start), Electron's globalShortcut:
//   a press is a tap. What came of it is written in the app's log (o.log), once each time it changes,
//   never on every look: on, which key, and why not.
//   The Talk key (Talk to Chief of Staff, src/voice/talk.js): ⌃⇧Space unless another of TALK_KEYS
//   is picked, or off (the server leaves it off when it's your dictation or Computer Use key too).
//   Heard as the Computer Use Key is, held and let go from any app (o.listen): talkDown(at) as it goes
//   down, talkUp(at, { tap }) as it's let go, and the main window's page listens and talks to Chief of
//   Staff without coming forward. Where it can't be heard let go, Electron's shortcut, each press a
//   tap (talkPress: it listens until the next). It's never moved to another key: one macOS or another
//   app won't give it is written in the log and told (talkKeyOk false), for Settings to say.
//   The menu bar only: no Dock icon, Bridge AI in the menu bar alone, with its windows as ever (the
//   menu bar's Open Bridge AI, the show-or-hide key, or opening the app bring them forward). Only
//   while the menu bar has Bridge AI: off, the Dock icon is back, so there's always a way in.
// What's asked comes with the card's look at /api/calls (main.js placeFloat: c.mac and c.menuBar),
// once Bridge AI's server says what it wants, and again whenever that changes; what came of it is
// told back to the server (report), for Settings on the computer and the phone.
//
// create({ app, globalShortcut, platform, openTools, openPilot, pilotDown, pilotUp, listen, now,
// report, log, wait, again }): Electron's (a test's stand-ins); openTools(): the main window in front,
// at Tools; openPilot(): in front with the Computer Use box (a press heard only as a press);
// talkDown(at), talkUp(at, { tap, gone }), talkPress(): the Talk key, held or pressed;
// pilotDown(at, info, key), pilotUp(at, { tap, key }): the Computer Use Key gone down (at: when; info:
// the app in front, as bridgekeys says) and let go; listen({ code, mods, onDown, onUp, onState, onExit }):
// a key heard down and up (dictation.js helperSource: { stop() }), or null; report(said): what's on now
// and what couldn't be; log(line): the app's log (main.js desktopLog); wait: how long bridgekeys has to
// say it's set before it's taken as on (dictation's 3 s); again: how long before a listener that stopped
// is started again. Returns { apply(calls), said(), stop() }.
const { mark } = require('./cukey.js')

const TOOLS_KEYS = ['Control+Alt+T', 'Control+Alt+Command+T', 'Shift+Alt+Command+T']
const PILOT_KEYS = ['Alt+Shift+Space', 'Control+Alt+Command+Space', 'Control+Alt+Command+P']
// Each as native/bridgekeys takes it: macOS's key code and Carbon's modifiers (shared/dictation/keys.js
// macKey, which the tests check these against).
const PILOT_CODES = { 'Alt+Shift+Space': { code: 49, mods: 2048 | 512 }, 'Control+Alt+Command+Space': { code: 49, mods: 4096 | 2048 | 256 }, 'Control+Alt+Command+P': { code: 35, mods: 4096 | 2048 | 256 } }
// The Talk key's (the server's TALK_KEYS), each with its code, as PILOT_CODES.
const TALK_KEYS = ['Control+Shift+Space', 'Control+Alt+Shift+Space', 'Control+Alt+Command+K']
const TALK_CODES = { 'Control+Shift+Space': { code: 49, mods: 4096 | 512 }, 'Control+Alt+Shift+Space': { code: 49, mods: 4096 | 2048 | 512 }, 'Control+Alt+Command+K': { code: 40, mods: 4096 | 2048 | 256 } }
// Held this long, it's a hold (the task said); let go sooner, a tap (the box). Dictation's own
// (src/dictation/controller.js HOLD_MS).
const HOLD_MS = 300
// A key as the same keys, whatever their order or case ("Control+Alt+Space" = "alt+control+space").
const sameKey = (k) => String(k || '').split('+').map((x) => x.trim().toLowerCase()).filter(Boolean).sort().join('+')

function create(o = {}) {
  const MAC = (o.platform || process.platform) === 'darwin'
  // A key of the app's, from any app: registered now (key), wanted, and false when another app holds it.
  const keyed = (run) => {
    const k = { key: null, wanted: null, ok: null }
    k.set = (want) => {
      if (want === k.wanted) return
      if (k.key) { try { o.globalShortcut.unregister(k.key) } catch { /* gone */ } }
      k.key = null
      k.wanted = want
      k.ok = null
      if (!want) return
      try { k.ok = !!o.globalShortcut.register(want, () => run()) } catch { k.ok = false }
      if (k.ok) k.key = want
    }
    k.stop = () => { if (k.key) { try { o.globalShortcut.unregister(k.key) } catch { /* gone */ } } k.key = null }
    return k
  }
  const tools = keyed(() => o.openTools?.())
  // The Computer Use Key, heard down and up where it can be (held), else as a press (keyed).
  const now = o.now || Date.now
  const log = (line) => { try { o.log?.(`Computer Use Key: ${line}`) } catch { /* not this time */ } }
  const said1 = new Map() // what was last written of each key, so a line is written once per change
  const note = (key, line) => { if (said1.get(key) === line) return; said1.set(key, line); log(line) }
  const held = () => {
    const k = { wanted: null, picked: false, avoid: '', used: null, ok: null, src: null, fallback: null, downAt: null, waitT: null, againT: null, restarts: [] }
    const down = (key) => (at, info) => {
      if (k.downAt != null) return // (held down, it repeats)
      k.downAt = typeof at === 'number' ? at : now()
      o.pilotDown?.(k.downAt, info || null, key)
    }
    const up = (key) => (at) => {
      if (k.downAt == null) return
      const t = typeof at === 'number' ? at : now()
      const tap = t - k.downAt < HOLD_MS
      k.downAt = null
      o.pilotUp?.(t, { tap, key })
    }
    const drop = () => {
      clearTimeout(k.waitT)
      k.waitT = null
      if (k.src) { try { k.src.stop() } catch { /* gone */ } }
      k.src = null
      k.fallback?.stop()
      k.fallback = null
    }
    const halt = () => {
      clearTimeout(k.againT)
      k.againT = null
      if (k.downAt != null) { k.downAt = null; o.pilotUp?.(now(), { tap: false, key: k.used, gone: true }) }
      drop()
    }
    // (Pressed only, by Electron's shortcut: a tap.)
    const pressOnly = (key, why) => {
      k.fallback = keyed(() => { log(`${mark(key)} pressed (heard only as a press: ${why}): the box to type in.`); o.openPilot?.() })
      k.fallback.set(key)
      k.ok = k.fallback.ok
      k.used = k.ok ? key : null
      note('pilot', k.ok ? `${mark(key)} is on, heard only as a press (${why}): tapped or held, it opens the box to type in.` : `${mark(key)} couldn't be taken at all (${why}, and Electron's shortcut was refused too): pick another in Settings › You › On This Mac.`)
    }
    // One of PILOT_KEYS, heard held and let go; rest: the ones to try after it, if it can't be had.
    const tryKey = (want, key, rest) => {
      drop()
      const c = PILOT_CODES[key]
      if (!c || typeof o.listen !== 'function') { pressOnly(key, typeof o.listen !== 'function' ? 'nothing here hears it let go' : 'no key code for it'); tell(); return }
      let settled = false
      let me = null // (this listener, not one started after it)
      const next = (why) => {
        if (rest.length) { note('pilot', `${mark(key)} couldn't be taken (${why}), so it's ${mark(rest[0])} on this Mac.`); tryKey(want, rest[0], rest.slice(1)); return }
        // (The others skipped as your dictation or Ask key: said so, to pick another, rather than one press being both.)
        if (k.skipped?.length) { k.ok = false; k.used = null; note('pilot', `${mark(key)} couldn't be taken (${why}), and ${k.skipped.map(mark).join(' and ')} ${k.skipped.length > 1 ? 'are' : 'is'} your dictation or Ask key: pick another in Settings › You › On This Mac.`); tell(); return }
        pressOnly(key, why)
        tell()
      }
      const onState = (st) => {
        if (k.wanted !== want || settled || (me && k.src !== me)) return
        settled = true
        clearTimeout(k.waitT)
        k.waitT = null
        if (st?.ready) { k.ok = true; k.used = key; note('pilot', `${mark(key)} is on: held in any app, it listens for the task; tapped, the box to type in.${key !== want ? ` (${mark(want)} couldn't be taken here.)` : ''}`); tell(); return }
        const why = st?.error === 'taken' ? (st.by ? `${st.by} uses it` : 'another app has it') : `macOS said ${st?.error || 'no'}${st?.status != null ? ` (${st.status})` : ''}`
        if (k.src) { try { k.src.stop() } catch { /* gone */ } }
        k.src = null
        // Picked in Settings: that one, as a press, or said there; else the next one that works.
        if (!k.picked) { next(why); return }
        k.ok = false
        k.used = null
        if (st?.error === 'taken') { note('pilot', `${mark(key)} couldn't be taken (${why}): pick another in Settings › You › On This Mac.`); tell(); return }
        pressOnly(key, why)
        tell()
      }
      try {
        const got = o.listen({ code: c.code, mods: c.mods, onDown: down(key), onUp: up(key), onState,
          // (Its listener gone after it was set: said, and started again in a moment, a few times at most.)
          onExit: (code) => {
            if (!me || k.src !== me || !settled) return
            k.src = null
            k.ok = false
            k.used = null
            if (k.downAt != null) { k.downAt = null; o.pilotUp?.(now(), { tap: false, key, gone: true }) }
            const t = now()
            k.restarts = k.restarts.filter((x) => t - x < 10 * 60_000)
            const more = k.restarts.length < 3
            note('pilot', `${mark(key)} stopped being heard (its listener ended${code != null ? `, ${code}` : ''})${more ? ': heard again in a moment.' : ': it stopped three times in ten minutes, so it waits until Bridge AI is opened again or the key is picked again.'}`)
            tell()
            if (!more) return
            k.restarts.push(t)
            clearTimeout(k.againT)
            k.againT = setTimeout(() => { if (k.wanted === want) { said1.delete('pilot'); tryKey(want, key, []) } }, o.again ?? 2000)
            k.againT.unref?.()
          } })
        // (Said no before it was even back: moved on already.)
        if (settled && k.used !== key) { try { got?.stop() } catch { /* gone */ } return }
        k.src = me = got
        if (!me) { pressOnly(key, 'nothing here hears it let go'); tell(); return }
        if (settled) return
        // (Nothing said by then: taken as on, as dictation's key is.)
        k.waitT = setTimeout(() => onState({ ready: true }), o.wait ?? 3000)
        k.waitT.unref?.()
      } catch (e) { k.src = null; next(e?.message || 'its listener didn\'t start') }
    }
    // avoid: your dictation and Ask keys, never moved to.
    k.set = (want, picked = false, avoid = []) => {
      const away = (Array.isArray(avoid) ? avoid : []).map(sameKey).filter(Boolean)
      if (want === k.wanted && picked === k.picked && away.join() === k.avoid) return
      halt()
      k.wanted = want
      k.picked = picked
      k.avoid = away.join()
      k.ok = null
      k.used = null
      k.restarts = []
      if (!want) { note('pilot', 'off (turned off in Settings › You › On This Mac, or it\'s your dictation key too), so nothing is heard.'); return }
      const others = picked ? [] : PILOT_KEYS.filter((x) => x !== want)
      k.skipped = others.filter((x) => away.includes(sameKey(x)))
      if (k.skipped.length) log(`${k.skipped.map(mark).join(' and ')} ${k.skipped.length > 1 ? 'are' : 'is'} your dictation or Ask key, so it's never moved to if ${mark(want)} can't be had.`)
      tryKey(want, want, others.filter((x) => !away.includes(sameKey(x))))
    }
    k.stop = () => { halt(); k.wanted = null }
    return k
  }
  const pilot = held()
  // The Talk key: heard held and let go where it can be, else as a press (keyed).
  const talkLog = (line) => { try { o.log?.(`Talk key: ${line}`) } catch { /* not this time */ } }
  const talker = () => {
    const k = { wanted: null, ok: null, src: null, fallback: null, downAt: null, waitT: null }
    const drop = () => {
      clearTimeout(k.waitT)
      k.waitT = null
      if (k.downAt != null) { k.downAt = null; o.talkUp?.(now(), { tap: false, gone: true }) }
      if (k.src) { try { k.src.stop() } catch { /* gone */ } }
      k.src = null
      k.fallback?.stop()
      k.fallback = null
    }
    const pressOnly = (key, why) => {
      k.fallback = keyed(() => o.talkPress?.())
      k.fallback.set(key)
      k.ok = k.fallback.ok
      talkLog(k.ok ? `${mark(key)} is on, heard only as a press (${why}): each press starts or ends the talking.` : `${mark(key)} couldn't be taken (${why}), so it works only in Bridge AI's window: pick another in Settings › Meetings & Voice › Spoken Answers.`)
      tell()
    }
    k.set = (want) => {
      if (want === k.wanted) return
      drop()
      k.wanted = want
      k.ok = null
      if (!want) { talkLog('off, so it works only in Bridge AI\'s window, if at all.'); tell(); return }
      const c = TALK_CODES[want]
      if (!c || typeof o.listen !== 'function') { pressOnly(want, typeof o.listen !== 'function' ? 'nothing here hears it let go' : 'no key code for it'); return }
      let settled = false
      let me = null
      const onState = (st) => {
        if (k.wanted !== want || settled || (me && k.src !== me)) return
        settled = true
        clearTimeout(k.waitT)
        k.waitT = null
        if (st?.ready) { k.ok = true; talkLog(`${mark(want)} is on: held in any app, you talk to your Chief of Staff; tapped, it listens until it's pressed again.`); tell(); return }
        const why = st?.error === 'taken' ? (st.by ? `${st.by} uses it` : 'another app has it') : `macOS said ${st?.error || 'no'}${st?.status != null ? ` (${st.status})` : ''}`
        if (k.src) { try { k.src.stop() } catch { /* gone */ } }
        k.src = null
        if (st?.error === 'taken') { k.ok = false; talkLog(`${mark(want)} couldn't be taken (${why}), so it works only in Bridge AI's window: pick another in Settings › Meetings & Voice › Spoken Answers.`); tell(); return }
        pressOnly(want, why)
      }
      try {
        const got = o.listen({
          code: c.code, mods: c.mods, onState,
          onDown: (at) => { if (k.downAt != null) return; k.downAt = typeof at === 'number' ? at : now(); o.talkDown?.(k.downAt) },
          onUp: (at) => { if (k.downAt == null) return; const t = typeof at === 'number' ? at : now(); const tap = t - k.downAt < HOLD_MS; k.downAt = null; o.talkUp?.(t, { tap }) },
          onExit: (code) => {
            if (!me || k.src !== me || !settled) return
            k.src = null
            k.ok = false
            if (k.downAt != null) { k.downAt = null; o.talkUp?.(now(), { tap: false, gone: true }) }
            talkLog(`${mark(want)} stopped being heard (its listener ended${code != null ? `, ${code}` : ''}): it's heard again when Bridge AI opens or the key is picked again.`)
            tell()
          },
        })
        if (settled && !k.ok) { try { got?.stop() } catch { /* gone */ } return }
        k.src = me = got
        if (!me) { pressOnly(want, 'nothing here hears it let go'); return }
        if (settled) return
        k.waitT = setTimeout(() => onState({ ready: true }), o.wait ?? 3000)
        k.waitT.unref?.()
      } catch (e) { k.src = null; pressOnly(want, e?.message || 'its listener didn\'t start') }
    }
    k.stop = () => { drop(); k.wanted = null }
    return k
  }
  const talk = talker()
  let hidden = false
  let told = null
  const said = () => ({ toolsKey: tools.wanted, toolsKeyOk: tools.ok, pilotKey: pilot.wanted, pilotKeyOk: pilot.ok, pilotKeyUsed: pilot.used, talkKey: talk.wanted, talkKeyOk: talk.ok, dockHidden: hidden })
  const tell = () => { const s = JSON.stringify(said()); if (s !== told) { told = s; o.report?.(said()) } }
  function setDock(hide) {
    if (hide === hidden || !o.app?.dock) return
    hidden = hide
    try { if (hide) o.app.dock.hide(); else o.app.dock.show() } catch { /* as it was */ }
  }
  return {
    // What /api/calls says now: { menuBar, mac: { toolsKey, pilotKey, pilotPicked, dockHidden } }.
    apply(c) {
      if (!MAC || !c || typeof c !== 'object') return
      tools.set(TOOLS_KEYS.includes(c.mac?.toolsKey) ? c.mac.toolsKey : null)
      pilot.set(PILOT_KEYS.includes(c.mac?.pilotKey) ? c.mac.pilotKey : null, c.mac?.pilotPicked === true, c.mac?.pilotAvoid)
      talk.set(TALK_KEYS.includes(c.mac?.talkKey) ? c.mac.talkKey : null)
      setDock(c.mac?.dockHidden === true && c.menuBar !== false)
      // (A server that hasn't heard since it started is told again.)
      if (c.mac?.heard === false) told = null
      tell()
    },
    said,
    // Whether the Dock icon is hidden now: a window brought forward has the app come forward with it.
    hidden: () => hidden,
    stop() { tools.stop(); pilot.stop(); talk.stop() },
  }
}

module.exports = { create, TOOLS_KEYS, PILOT_KEYS, PILOT_CODES, TALK_KEYS, TALK_CODES, HOLD_MS }
