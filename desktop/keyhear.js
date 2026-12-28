// One of Bridge AI's keys heard from any app: pressed and let go where this computer can hear both,
// else pressed only. Dictation's key (dictation.js) and the Talk key (talkkey.js) are both heard here,
// so any key one takes the other does, on each system the same way (dictation.js says how: bridgekeys
// on a Mac, the keyboard hook on Windows and X11, the desktop's portal on Wayland). What came of it is
// its status, which Settings shows (src/components/settings/KeyPicker.jsx).
//
// A listener that ends by itself (bridgekeys gone) is started again a moment later, up to three times
// in ten minutes, as the Computer Use Key's is (macmode.js), whichever key it is; after that it waits
// until the key is picked again, Try Again, or Bridge AI opens. Either way status.lost says so ('again',
// 'stopped'), and the log: a key that has gone dead is never only quiet. One that ended because the app
// is ending is neither: an update's installer stops all the app's programs at once, and bridgekeys goes
// a moment before the app hears of it, so an end is weighed a second later (settle), if the app lives.
//
// create({ lib, facts, g, sources, bin, permitted, globalShortcut, loadHook, usual, other, pressOnly,
// onDown, onUp, onCancel, onStatus, log, fnUsage, leaving, wait, again, settle, now }):
//   lib, facts, g   shared/dictation's keys.js and platform.js, what this computer has, and how a key is
//                   heard here (globalKey)
//   sources         dictation.js's { helperSource, hookSource, loneHookSource, shortcutSource }
//   bin()           bridgekeys; permitted: runs it as what holds Input Monitoring (a lone key)
//   usual           the key it is unless another is picked; other: a second to try when macOS turns the
//                   usual one down; pressOnly: with no listener to be had, Electron's shortcut instead
//   onDown(at, info), onUp(at, { gone }), onCancel()   gone: it stopped being heard while it was held
//   onStatus(status)   each time it changes; log(line): the app's log
//   leaving(): the app is quitting, restarting or being shut down
//   wait: how long bridgekeys has to say it's set before it's taken as on; again: how long before one
//   that ended is started again; settle: how long before its end is taken as one
// Returns { set({ key, on, background }), retry(), rest(on), status(), using(), source(), stop() }.
// set: key null for the usual one; background: heard from other apps. rest(true): nothing heard, while
// a new key is being recorded in Settings (the keys pressed reach the page then), until rest(false).
const TRIES = 3
const TRIES_MS = 10 * 60_000

function create(o) {
  const { lib, facts, g, sources, globalShortcut } = o
  const now = o.now || Date.now
  const wait = o.wait ?? 3000
  const again = o.again ?? 2000
  const settle = o.settle ?? Math.min(1000, again / 2)
  let want = { key: null, on: false, background: false }
  let status = { mode: null }
  let source = null
  let using = null // the key heard now (the usual one while a lone key can't be)
  let gen = 0
  let held = false
  let resting = false
  let restarts = [] // when it was started again, lately
  let againT = null

  const tell = () => o.onStatus?.(status)
  const down = (at, info) => { held = true; o.onDown(at, info) }
  const up = (at) => { held = false; o.onUp(at) }
  const cancel = () => { held = false; o.onCancel?.() }
  const handlers = { onDown: down, onUp: up, onCancel: cancel }
  function drop() {
    clearTimeout(againT)
    againT = null
    const s = source
    source = null
    using = null
    s?.stop()
    // (Held as it's changed or put away: as if it was let go, so nothing goes on listening.)
    if (held) { held = false; o.onUp(now(), { gone: true }) }
  }

  // bridgekeys, for a key or a lone one: { ready } or { error, by }.
  const listen = (args, spawnFn) => new Promise((resolve) => {
    let said = null
    let s = null
    const say = (r) => { if (said) return; said = r; clearTimeout(timer); resolve(r) }
    // (Nothing said by then: taken as on.)
    const timer = setTimeout(() => say({ ready: true }), wait)
    s = sources.helperSource({ bin: o.bin(), ...args, ...(spawnFn ? { spawnFn } : {}), ...handlers, onState: say, onExit: (code) => {
      if (source !== s) return
      source = null
      if (said?.ready) ended(code)
    } })
    source = s
  })
  // Its listener ended after it was set: nothing held any more, and, unless the app is ending too, heard
  // again in a moment, a few times at most.
  const later = (fn, ms) => { const me = gen; clearTimeout(againT); againT = setTimeout(() => { if (me === gen) fn() }, ms); againT.unref?.() }
  function ended(code) {
    if (held) { held = false; o.onUp(now(), { gone: true }) }
    status.active = false
    later(() => over(code), settle)
  }
  function over(code) {
    // (A quit that's called off leaves the app running: looked at again.)
    if (o.leaving?.()) { later(() => over(code), 1000); return }
    const key = using
    const t = now()
    restarts = restarts.filter((x) => t - x < TRIES_MS)
    const more = restarts.length < TRIES
    status.lost = more ? 'again' : 'stopped'
    o.log?.(`${lib.keyLabel(key, facts.platform)} stopped being heard (its listener ended${code != null ? `, ${code}` : ''})${more ? ': heard again in a moment.' : ': it stopped three times in ten minutes, so it waits until Bridge AI is opened again, the key is picked again, or Try Again in Settings.'}`)
    tell()
    if (!more) return
    restarts.push(t)
    later(() => { if (!resting) apply(true) }, again - settle)
  }

  // back: started again after its listener ended (one that won't start then counts as ending again).
  async function apply(back = false) {
    const me = ++gen
    drop()
    let key = want.key || o.usual
    // One key on its own (Fn, the right ⌥): what can be heard here, and whether it needs a permission
    // first (needs: 'input-monitoring', until a Mac lets Bridge AI listen; the usual key works meanwhile).
    const lone = lib.loneKeys(facts)
    status = { mode: g.mode, via: g.via || null, asks: !!g.asks, why: g.why || null, key, background: want.background === true, active: false, taken: null, fallback: null, error: null, lost: null, lone: lone.keys.length ? lone : null, needs: null, fnUsage: null }
    const mine = status
    const done = () => { if (me === gen) tell(); return mine }
    const start = async (k, args, spawnFn) => { using = k; const r = await listen(args, spawnFn); return me === gen ? r : null }
    const on = () => { status.active = true; return done() }
    // A lone key picked on another computer, which this one can't hear from other apps: the usual one, said once.
    if (lib.isLone(key) && !lone.keys.includes(key)) { status.loneFallback = key; key = o.usual }
    if (key === 'Fn') status.fnUsage = await Promise.resolve(o.fnUsage?.()).catch(() => null)
    if (me !== gen) return mine
    if (want.on === false || !status.background || !g.mode || resting) return done()
    if (g.via === 'bridgekeys' && lib.isLone(key)) {
      const r = await start(key, { lone: lib.macLone(key) }, o.permitted)
      if (!r) return mine
      if (r.ready) return on()
      drop()
      if (r.error === 'input-monitoring') status.needs = 'input-monitoring'
      else if (back) { using = key; ended(null); return mine } else status.error = r.error || 'failed'
      key = o.usual
      status.fallback = key
    }
    if (g.via === 'uiohook' && lib.isLone(key)) {
      using = key
      source = sources.loneHookSource({ code: lib.hookKey(key, process.platform).key, hook: o.loadHook(), ...handlers })
      if (source.ok) return on()
      source = null
      status.error = 'failed'
      return done()
    }
    if (g.via === 'bridgekeys') {
      const tryKey = (k) => { const mk = lib.macKey(k); return mk ? start(k, mk) : { error: 'key' } }
      let r = await tryKey(key)
      // macOS 15 for a while turned down hotkeys with only ⌥ (it says "failed"): the other one then.
      if (r?.error === 'failed' && o.other && (!want.key || status.fallback) && !back) { r = await tryKey(o.other); if (r?.ready) status.fallback = o.other }
      if (!r) return mine // settings changed meanwhile: that one's in charge
      if (r.ready) return on()
      drop()
      if (r.error === 'taken') { status.taken = r.by || 'app'; return done() }
      if (back) { using = key; ended(null); return mine }
      if (o.pressOnly) {
        using = key
        source = sources.shortcutSource({ accel: key, globalShortcut, ...handlers })
        if (source.ok) { status.mode = 'toggle'; return on() }
        source = null
      }
      status.error = r.error || 'failed'
      return done()
    }
    using = key
    if (g.via === 'uiohook') source = sources.hookSource({ accel: key, codes: lib.hookKey(key, process.platform), globalShortcut, hook: o.loadHook(), settle: process.platform === 'linux' ? 40 : 0, modOf: lib.hookMod, ...handlers })
    else source = sources.shortcutSource({ accel: key, globalShortcut, ...handlers })
    if (source.ok) return on()
    source = null
    status.taken = 'app'
    return done()
  }

  return {
    set(w) { want = { key: w.key || null, on: w.on !== false, background: w.background === true }; restarts = []; return apply() },
    retry() { restarts = []; return apply() },
    rest(on) { if (!!on === resting) return Promise.resolve(status); resting = !!on; return apply() },
    status: () => status,
    using: () => using,
    source: () => source,
    stop() { gen++; drop() },
  }
}

module.exports = { create, TRIES, TRIES_MS }
