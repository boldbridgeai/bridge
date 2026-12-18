// The Computer Use Key, press by press (main.js; the key itself: macmode.js): one line in the app's
// log for each (desktop.log), from when it went down to what came of it, so a press that did nothing
// is never silent. What the box made of the words comes back from the main window's page
// (src/components/ScreenPilot.jsx, bridge:cu-key): how long they were (never the words themselves),
// what was missing, what started, or why nothing did. A press the page never answers for is written
// as such after `wait`.
//   And what the companion's tile by the pointer says meanwhile (remote.js keyTile): Listening… as it
// goes down, Getting your words… once it's let go, in Drive the words themselves for a moment before
// they start (a tap of the key cancels them: never written in the log), gone once a task has the
// screen or the box comes up, and a moment of Bridge AI's own note when nothing was heard or the key
// stopped listening while it was held.
//
// create({ log, now, wait, tile, show }): log(line): the app's log; tile(o | null): the companion's
// tile ({ state, note }); show(): the main window in front, with the box (what's missing, an error,
// an Approve). Returns { down(at, info, key, { tile }), up(at, { tap, gone }), unheard(why), said(r),
// open() }.
const KEYS = { Control: '⌃', Alt: '⌥', Shift: '⇧', Command: '⌘' }
const ORDER = ['Control', 'Alt', 'Shift', 'Command']
// A key as macOS writes it: ⌥⇧Space.
const mark = (k) => { const p = String(k || '').split('+'); const mods = p.slice(0, -1).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)); return `${mods.map((x) => KEYS[x] || x).join('')}${p[p.length - 1] || ''}` }
const secs = (ms) => `${(Math.max(0, ms) / 1000).toFixed(1)} s`
// What the page says it was waiting on, in the log's words ("for Bridge AI": the one entry macOS lists).
const WAITS = {
  screen: 'Screen Recording for Bridge AI',
  access: 'Accessibility for Bridge AI',
  model: 'a model that can see pictures',
  remote: 'Remote Screen and Preview',
  control: 'control from your devices',
}
const clip = (s, n = 200) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
// (Words shown, cut: with … where they were, never as if whole.)
const cut = (s, n) => { const x = String(s ?? '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x }
const word = (s) => (typeof s === 'string' && /^[\w.:/-]{1,80}$/.test(s) ? s : null)

function create({ log = () => {}, now = Date.now, wait = 45_000, tile = () => {}, show = () => {} } = {}) {
  let n = 0
  let cur = null // the press going now: { n, key, down, up, tap, app, parts, timer }
  let noteT = null
  const setTile = (o) => { clearTimeout(noteT); noteT = null; try { tile(o) } catch { /* no companion here */ } }
  const write = (p, end) => {
    clearTimeout(p.timer)
    if (cur === p) cur = null
    const held = p.up != null ? `${p.tap ? 'tapped' : 'held'} ${secs(p.up - p.down)}` : 'not let go yet'
    try { log(`Computer Use Key ${mark(p.key)} #${p.n}: ${held}${p.app ? `, in ${p.app}` : ''}; ${[...p.parts, end].filter(Boolean).join('; ')}.`) } catch { /* not this time */ }
  }
  // A moment of Bridge AI's own note on the tile, then gone.
  const stopped = (why) => { setTile({ state: 'stopped', note: why }); noteT = setTimeout(() => setTile(null), 3500); noteT.unref?.() }
  const later = (p) => { clearTimeout(p.timer); p.timer = setTimeout(() => { if (cur === p) { setTile(null); write(p, `nothing came back from the box in ${Math.round(wait / 1000)} s`) } }, wait); p.timer.unref?.() }
  return {
    // Down: the tile at once, listening (none with one of Bridge AI's windows in front: the box there
    // says it).
    down(at, info, key, { tile: drawn = true } = {}) {
      if (cur) write(cur, cur.preview ? 'cancelled before it started: the key was pressed again' : 'another press came before this one was done')
      cur = { n: ++n, key, down: typeof at === 'number' ? at : now(), up: null, tap: false, app: info && typeof info.app === 'string' ? clip(info.app, 60) : null, parts: [], timer: null, drawn }
      setTile(drawn ? { state: 'listening' } : null)
      later(cur)
    },
    // Let go: a tap is the box to type in (done with it); held, the words go to the box.
    up(at, { tap = false, gone = false } = {}) {
      const p = cur
      if (!p) return
      p.up = typeof at === 'number' ? at : now()
      p.tap = !!tap
      if (gone) { stopped('gone'); write(p, 'the key stopped being heard while it was held, so nothing was started'); return }
      if (tap) { setTile(null); write(p, 'the box opened to type in'); return }
      if (p.drawn) setTile({ state: 'connecting' })
      later(p)
    },
    // The window wasn't there to hear it (its page not up yet): said, never nothing.
    unheard(why) {
      const p = cur
      if (!p) return
      stopped('window')
      write(p, `Bridge AI's window didn't hear it (${clip(why, 120)})`)
    },
    // What the box made of it: { phase, n, what, id, mode, model, code, error, kept }.
    //   heard: the words are in (n: how many characters), and it's deciding
    //   missing: what it waits on first (what), the task kept, the box shown with its one line
    //   started: a task has the screen (id, mode, model); kept: one said earlier, started now
    //   steered: the words went to the task already working
    //   nothing: no words (code: too-short, no-speech, mic, voice, …; error: what dictation said)
    //   error: the task didn't start (code, error), the box shown with why
    //   confirm: it waits for your Approve, the box shown
    // Returns what main.js does now: { show }.
    said(r = {}) {
      const p = cur
      const phase = String(r.phase || '')
      const count = Number.isFinite(r.n) ? `heard ${Math.max(0, Math.round(r.n))} characters` : null
      if (phase === 'confirm') { show(); return { show: true } }
      // (A task kept earlier dropped: changed in the box, or waited too long. Its own line.)
      if (phase === 'dropped') {
        const why = r.code === 'edited' ? 'changed in the box, so it waits for Start' : r.code === 'expired' ? 'it waited ten minutes' : r.code === 'cancelled' ? 'the key was pressed again' : r.code === 'long' ? 'in Drive, a task this long waits for Start in the box, all of it shown' : word(r.code) || 'dropped'
        // (Too long to show whole on the tile first: the box, with all of it.)
        if (r.code === 'long') show()
        // (This press's own, changed in the box before it started: its line says so. Else its own line.)
        if (p && r.code !== 'cancelled') { setTile(null); write(p, `not started: ${why}`); return { show: r.code === 'long' } }
        try { log(`Computer Use Key: the task kept earlier wasn't started (${why}).`) } catch { /* not this time */ }
        return { show: false }
      }
      // Drive: the words on the tile a moment before they start (never in the log).
      if (phase === 'preview') {
        if (p) { p.preview = true; if (p.drawn) setTile({ state: 'starting', words: cut(r.words, 160), key: mark(p.key) }); later(p) }
        return { show: false }
      }
      if (phase === 'started' && r.kept && !p) {
        try { log(`Computer Use Key: the task kept earlier started (${word(r.id) || 'a task'}, ${word(r.mode) || 'safe'}${word(r.model) ? `, ${word(r.model)}` : ''}) once ${WAITS[r.what] || 'what it waited on'} was there.`) } catch { /* not this time */ }
        return { show: false }
      }
      if (!p) return { show: false }
      if (phase === 'heard') { if (count) p.parts = [count]; later(p); return { show: false } }
      if (count && !p.parts.length) p.parts.push(count)
      if (phase === 'started') { setTile(null); write(p, `started ${word(r.id) || 'a task'} (${word(r.mode) || 'safe'}${word(r.model) ? `, ${word(r.model)}` : ''})`); return { show: false } }
      if (phase === 'steered') { setTile(null); write(p, 'the words went to the task already working'); return { show: false } }
      if (phase === 'missing') {
        setTile(null)
        const what = WAITS[r.what] || clip(r.what, 60) || 'something'
        write(p, `waiting on ${what}${r.error ? ` (${clip(r.error)})` : ''}: the task is kept, and the box says it with its fix`)
        show()
        return { show: true }
      }
      if (phase === 'nothing') {
        // (Nothing heard: a moment of the tile saying so, then gone. The mic or voice to set up: the box, with dictation's own fix.)
        const box = r.code === 'mic' || r.code === 'voice'
        if (box) { setTile(null); show() } else stopped('nothing')
        write(p, `nothing heard (${word(r.code) || 'no words'}${r.error ? `: ${clip(r.error)}` : ''})`)
        return { show: box }
      }
      if (phase === 'error') {
        setTile(null)
        write(p, `didn't start: ${word(r.code) || 'failed'}${r.error ? `, ${clip(r.error)}` : ''}`)
        show()
        return { show: true }
      }
      return { show: false }
    },
    // A press going now (the tests' look in).
    open: () => (cur ? { n: cur.n, key: cur.key, up: cur.up, parts: [...cur.parts] } : null),
  }
}

module.exports = { create, mark }
