// The Talk key (Talk to Chief of Staff, src/voice/talk.js) from any app, on each system as dictation's
// key is (keyhear.js): any key picked in Settings › Meetings & Voice › Spoken Answers, one key on its
// own where this computer hears those. Held, you talk; tapped, it listens until it's pressed again; the
// main window's page does the listening without coming forward, so the app you're in stays in front.
//
// Which key, and whether from other apps, comes with the card's look at /api/calls (main.js placeFloat:
// c.talk, { key, background }), so one picked on your phone or in a browser is taken at once too; key
// null: off, or it's another of your keys, which the server says in Settings (server/index.js clashOf).
// It's never moved to another key: one that can't be had says so in Settings, on the Talk button, and
// in the app's log, each once as it changes.
//
// start({ ROOT, importShared, globalShortcut, tool, screen, log, down, up, cancel, onStatus, fnUsage,
// hears, leaving, wait, again }): down(at, key), up(at, { gone }), cancel(): for the page; onStatus(status);
// leaving(): the app is ending (its listener ending then is part of it: keyhear.js);
// hears, sources: dictation.js's (a test's stand-ins). Returns { apply(calls), retry(), rest(on),
// status(), stop() }.
const { spawn } = require('node:child_process')
const path = require('node:path')
const dictation = require('./dictation.js')
const keyhear = require('./keyhear.js')

function start({ ROOT, importShared = null, globalShortcut, tool = null, screen: helper = null, log = null, down, up, cancel, onStatus = null, fnUsage = dictation.readFnUsage, hears = dictation.whatHears, sources = dictation.SOURCES, leaving, wait, again }) {
  const bin = () => process.env.BRIDGE_KEYS || (tool ? tool('bridgekeys') : path.join(ROOT, 'native', 'bin', 'bridgekeys'))
  // (A lone key needs Input Monitoring, which Bridge AI Screen holds: as dictation's, dictation.js.)
  const permitted = (b, args, opts) => (process.platform === 'darwin' && helper ? helper.spawn('bridgekeys', args) : spawn(b, args, opts))
  let hear = null
  let lib = null
  let plat = null
  let want = null // what /api/calls last said
  let asked = null
  let off = true
  let wrote = null
  const note = (line) => { if (line && line !== wrote) { wrote = line; log?.(`Talk key: ${line}`) } }
  const view = () => ({ ...(hear?.status() || { mode: null }), off })
  function changed(s) {
    const name = (k) => lib.keyLabel(k, plat)
    const SET = 'pick another in Settings › Meetings & Voice › Spoken Answers.'
    if (off) note('off, so it works only in Bridge AI\'s window, if at all.')
    else if (!s.background) note(`${name(s.key)}, only in Bridge AI's window.`)
    else if (!s.mode) note(`${name(s.key)} works only in Bridge AI's window: this computer doesn't let an app hear a key from others (${s.why || 'no way to'}).`)
    else if (s.taken) note(`${name(s.key)} couldn't be taken (${s.taken === 'app' ? 'another app has it' : `${s.taken} uses it`}), so it works only in Bridge AI's window: ${SET}`)
    else if (s.error) note(`${name(s.key)} couldn't be set (${s.error}), so it works only in Bridge AI's window: ${SET}`)
    else if (s.active) note(`${name(s.fallback || (s.loneFallback ? hear.using() : s.key))} is on: ${s.mode === 'hold' ? 'held in any app, you talk to your Chief of Staff; tapped, it listens until it\'s pressed again.' : 'heard only as a press, so each press starts or ends the talking.'}${s.needs ? ` (${name(s.key)} waits for Input Monitoring.)` : ''}`)
    if (s.lost) wrote = null // (on again: said again)
    onStatus?.(view())
  }
  async function set() {
    if (!hear || !want) return
    const t = { key: want.key || null, background: want.background === true }
    const s = JSON.stringify(t)
    if (s === asked) return
    asked = s
    off = !t.key
    await hear.set({ key: t.key, on: !off, background: t.background })
  }
  const ready = (async () => {
    let facts, g
    ;({ lib, facts, g } = await hears({ ROOT, importShared, helperBin: bin }))
    plat = facts.platform
    hear = keyhear.create({
      lib, facts, g, sources, bin, permitted, globalShortcut, loadHook: dictation.loadHook, usual: lib.TALK_KEY, pressOnly: true, leaving, wait, again, fnUsage,
      onDown: (at) => down(at, hear.using()), onUp: (at, o) => up(at, o || {}), onCancel: () => cancel(),
      onStatus: changed, log: (line) => { wrote = null; log?.(`Talk key: ${line}`) },
    })
    await set()
  })()
  return {
    ready,
    // What /api/calls says now. (A server from before says nothing: as it is.)
    async apply(c) { if (!c?.talk || typeof c.talk !== 'object') return; want = c.talk; await set() },
    // Try Again in Settings, or Input Monitoring allowed.
    async retry() { await ready; if (!off) await hear.retry(); return view() },
    async rest(on) { await ready; await hear.rest(on) },
    status: view,
    stop() { hear?.stop() },
  }
}

module.exports = { start }
