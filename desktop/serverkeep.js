// The app's server, kept: one at a time, started again when it goes, and the main window's page back
// once it's there. Everything that finds the server gone (the window opening, a reload that failed,
// its process ending, the computer waking, Restart) asks this one place, and is given the one attempt
// already going: two at once each started a server, the second one's secret then the only one the app
// knew, so the first (which had the port) was taken for another program's, never stopped, and the
// window never came back. No Electron here (main.js gives it what it needs), so the tests can run it.
//
//   ready()       whether it may start one or open its keys at all: false while its own files aren't as
//                 built, which the window says already
//   spawn(ok)     starts one and gives its child process, or null when it wasn't started (its own
//                 files not as built: the window says so already). ok(): asked last thing before the
//                 process is made, false when the app is on its way out by then.
//   leftover(sure) the app's own server from an earlier run of it, still running ({ pid, alive(),
//                 kill(signal) }), or null: none, or it can't be told (sure: it's known one answers).
//   up()          whether something answers at the app's address
//   taken()       whether something holds the app's port, answering or not
//   prove()       whether it's the one the app started: 'ok' | 'wrong' (another program's answer) |
//                 'slow' (no answer in time) | 'down'
//   stale(asked)  whether what answers is a server of the app's own that should be stopped and started
//                 again (an older build's, one without this app's secret or its pipe); 'left' when it
//                 should but it may be recording or have agents at work, so it's said and left until
//                 it doesn't, or until you ask with Restart (asked)
//   show(what)    the main window's page: 'app', or the app's own words: 'starting', 'stopped',
//                 'unanswering', 'never', 'left', 'notOurs', 'port' (each but the first with a
//                 button to try again), 'changed' (its own files aren't as built)
//   page()        what that window has now: 'app' (its page loaded, which reconnects by itself),
//                 'loading' (asked for, not there yet), one of the words, or null (nothing, or it failed)
//   leaving()     the app is quitting, restarting or stopping its server, or the computer is shutting
//                 down: nothing is started
//   off()         whether the one an earlier run of the app started was stopped on purpose
//   mayStart()    false from source once it has started one (npm keeps it from there)
//   again         whether one that ended by itself is started again (the built app's)
//   log, failed   a line for logs/desktop.log, and what kept it from starting (crashes.js failed)
//
// What a person sees while it's down is always words, with a button once waiting won't do by itself:
//   starting      up to a minute
//   unanswering   one that runs and doesn't answer: its page once it does; Restart ends it and starts
//                 another. By itself only one that never answered since it was started is ended, after
//                 five more minutes of nothing (a computer you reach from your phone often has no one at
//                 it to click): one that did may have a meeting recording or agents at work.
//   never         three of those in a row: ended, and none started until you ask (Try Again)
//   left          stale's, above: looked at again every ten seconds
//   stopped       it ended by itself more than three times in five minutes: tried again in 5, 15, 30,
//                 then every 60 minutes, or at once with Restart
//   notOurs, port another program has the port: looked at again every few seconds, so it opens once
//                 that program is gone
// One is only ended outright (SIGKILL) when you asked for it to end, or when it never answered; else
// it's asked to (SIGTERM) and waited for, however long that takes. One that ended because it was asked
// to, by whatever program, isn't started again by itself, only as its page is asked for.
// A page that's up stays as it is meanwhile (what you were typing with it) and reconnects by itself.
const STOPS = ['SIGTERM', 'SIGINT', 'SIGHUP']
const LIMITS = {
  tick: 100, // between two looks while it starts
  slow: 2000, // ...and once that's been said
  patience: 60_000, // how long it may take to answer before that's said
  hung: 5 * 60_000, // how much longer, never answering, before it's ended and another started
  step: 20_000, // the most one look counts for (a computer asleep meanwhile isn't a server not answering)
  term: 15_000, // how long it has to end when asked (it saves your agents), before it's ended outright
  kill: 5000,
  port: 10_000, // how long the port may stay taken by what's on its way out before it's said
  never: 3, // ended this many times in a row without one answer, before it's left at that
  left: 10_000, // between two looks at one that's left running for now
  crashes: 3, // started again this many times...
  within: 5 * 60_000, // ...in this long
  pause: 500, // before one that ended by itself is started again
  later: [5, 15, 30, 60].map((m) => m * 60_000),
  load: 20_000, // how long its page may take to come before it's looked at again
}

function create({ ready = async () => true, spawn, leftover = () => null, off = () => false, up, taken = async () => false, prove, stale = async () => false, show, page, leaving = () => false, mayStart = () => true, again = true, log = () => {}, failed = () => {}, limits = {}, wait = (ms) => new Promise((r) => { setTimeout(r, ms) }), now = Date.now }) {
  const L = { ...LIMITS, ...limits }
  let child = null // the server this run started, until it has ended
  let ended = null // how the last one ended: { asked }
  const ending = new WeakSet() // those ended here, which isn't one ending by itself
  let crashed = [] // when each ended by itself
  let laterN = 0
  let spoke = false // whether the one this run started has answered since
  let never = 0 // how many in a row were ended without one answer
  let run = null // the one attempt going
  let told = null // resolved as that attempt first has something to show
  let wants = {} // asked of it meanwhile: restart, end, reload (nothing outlasts it: done)
  let poke = () => {}
  let loadingAt = 0

  const gone = (c, code, signal) => {
    if (child !== c) return
    child = null
    const byItself = !ending.has(c) && (signal ? !STOPS.includes(signal) : code !== 0)
    ended = { asked: !byItself }
    if (!byItself || !again) return
    crashed.push(now())
    if (!leaving()) bringUp()
  }
  // The one place a server starts from (the attempt going, which is one at a time).
  async function start() {
    ended = null
    spoke = false
    let c = null
    try { c = await spawn(() => !leaving() && !child) } catch (e) { log(`Bridge AI's server couldn't be started: ${e.message}`); crashed.push(now()); return true }
    if (!c) return false
    child = c
    // (No program there to start, or none allowed: 'error', and no 'exit' ever.)
    c.once('error', (e) => { if (c.pid == null) { log(`Bridge AI's server couldn't be started: ${e.message}`); gone(c, 1, null) } })
    c.once('exit', (code, signal) => gone(c, code, signal))
    return true
  }
  const running = (sure = false) => {
    const c = child
    return c ? { child: c, pid: c.pid, alive: () => child === c && c.exitCode == null && c.signalCode == null, kill: (s) => c.kill(s) } : leftover(sure)
  }
  // Asked to end and waited for: never another beside it. outright: ended for good when it hasn't after
  // a while (you asked for it, or it never answered). Any other is waited for as long as it runs, as it
  // may only be slow, with a meeting or agents to save, until you ask (Restart).
  async function end(s, outright = false) {
    if (!s) return
    if (s.child) ending.add(s.child)
    const kill = (signal) => { try { s.kill(signal) } catch { /* it went meanwhile */ } }
    if (s.alive()) kill('SIGTERM')
    let t = 0
    for (let at = now(); s.alive() && !leaving(); at = now()) {
      if (t >= L.term && (outright || asked())) {
        kill('SIGKILL')
        for (let k = 0; k < L.kill && s.alive(); k += L.tick) await wait(L.tick)
        break
      }
      if (t >= L.patience) { failed('unanswering'); say('unanswering') }
      await (asked() || t < L.patience ? wait(L.tick) : rest(L.slow))
      t += Math.min(Math.max(now() - at, 0), L.step)
    }
    ended = null
  }

  let words = 'starting' // what this attempt last said
  const say = (what) => {
    words = what
    const has = page()
    if (has !== what && !(what === 'starting' && has === 'app')) show(what)
    if (what !== 'starting') told?.()
  }
  // (Restart, or Start Over, asked meanwhile ends the wait.)
  const asked = () => !!(wants.restart || wants.end)
  const rest = (ms) => (asked() ? Promise.resolve() : Promise.race([wait(ms), new Promise((r) => { poke = r })]))
  const recent = () => { const t = now(); crashed = crashed.filter((at) => t - at <= L.within); return crashed.length }
  // Given up for now: tried again later by itself, or as Restart is clicked.
  const NOT_AS_BUILT = 'wasn\'t started: its own files didn\'t check out'
  async function later(why) {
    const ms = L.later[Math.min(laterN++, L.later.length - 1)]
    log(`Bridge AI's server ${why}; trying again in ${Math.round(ms / 60_000)} minutes.`)
    for (const until = now() + ms; now() < until && !leaving() && !asked();) await rest(Math.min(L.slow, until - now()))
    crashed = []
  }

  // Over, in one go with its last look at what was asked: what's asked from here on is a new
  // attempt's, never this one's left for a later one to act on.
  const done = (r) => { run = null; told = null; wants = {}; return r }
  async function attempt() {
    await null // (bringUp has it as the one going, before anything is done)
    ended = null
    let looked = false // whether what answers was looked at (stale) since the last start
    let quiet = 0 // how long what runs hasn't answered
    let held = 0 // how long another program has had the port
    let at = now()
    const spent = () => { const t = now(); const ms = Math.min(Math.max(t - at, 0), L.step); at = t; return ms }
    for (;;) {
      if (leaving()) return done()
      const { restart = false, end: over = false } = wants
      delete wants.restart
      delete wants.end
      if (restart || over) never = 0
      if (restart) { crashed = []; looked = false; laterN = 0 }
      if (!(await ready())) { words = 'changed'; told?.(); await later(NOT_AS_BUILT); continue }
      if (over) { await end(running(true), true); looked = false; quiet = 0; continue }
      const is = await up()
      if (is && child) spoke = true
      if (is && !looked) {
        const old = await stale(restart).catch(() => false)
        looked = old !== 'left'
        if (old === 'left') { say('left'); quiet = 0; await rest(L.left); spent(); continue }
        if (old) { say('starting'); await end(running(true), restart); quiet = 0; continue }
      }
      const how = is ? await prove() : 'down'
      if (leaving()) return done()
      // (Start Over, asked as it proved itself, still ends it. Restart doesn't: it answers.)
      if (how === 'ok' && wants.end) continue
      if (how === 'ok') { never = 0; return done(open()) }
      if (how === 'wrong') { failed('notOurs'); say('notOurs'); quiet = 0; await rest(L.slow); spent(); continue }

      const s = running()
      if (s || how === 'slow') {
        quiet += spent()
        const silent = !!s?.child && !spoke && quiet >= L.patience + L.hung
        if (s && (restart || silent)) {
          if (silent) never++
          log(`Bridge AI's server (pid ${s.pid}) runs but doesn't answer${restart ? '' : `, for ${Math.round(quiet / 60_000)} minutes now`}: ended${silent && never >= L.never ? `. ${never} in a row never answered, so none is started again until you ask` : ', and started again'}.`)
          await end(s, true)
          quiet = 0
          continue
        }
        if (quiet < L.patience) say('starting')
        else { failed('unanswering'); say('unanswering') }
        await rest(quiet < L.patience ? L.tick : L.slow)
        continue
      }
      // (Stopped on purpose as this waited for it, with npm run stop, say: left so, until you ask.)
      if (ended?.asked && !restart) return done(say('stopped'))
      if (never >= L.never) { failed('unanswering'); return done(say('never')) }
      // From source it's started once: what npm does with it from there is waited for.
      if (!mayStart()) {
        quiet += spent()
        if (quiet < L.patience) say('starting')
        else { failed('port'); say('port') }
        await rest(quiet < L.patience ? L.tick : L.slow)
        continue
      }
      // One that just ended by itself, and something on the port: another program's, which it can't
      // have (or one still on its way out, for a moment).
      const n = recent()
      if (n && await taken()) {
        held += spent()
        if (held < L.port) say('starting')
        else { failed('port'); say('port') }
        await rest(held < L.port ? L.tick : L.slow)
        if (held >= L.port) crashed = [now()]
        continue
      }
      held = 0
      if (n > L.crashes) { failed('stopped'); say('stopped'); await later(`stopped ${n} times in 5 minutes`); continue }
      say('starting')
      if (n) await wait(L.pause)
      if (leaving() || child) continue
      if (!(await start())) { if (!leaving()) { words = 'changed'; told?.(); await later(NOT_AS_BUILT) } continue }
      looked = false
      quiet = 0
      spent()
    }
  }
  // It's there, and it's the app's own: its page, unless that's up already.
  function open() {
    laterN = 0
    const has = page()
    const reload = !!wants.reload
    delete wants.reload
    if (!reload && (has === 'app' || (has === 'loading' && now() - loadingAt < L.load))) return undefined
    loadingAt = now()
    const loaded = show('app')
    // (Held up as its page was on its way: looked at again, so it never waits without a word.)
    const t = setTimeout(() => { if (page() === 'loading' && !leaving()) bringUp() }, L.load)
    t.unref?.()
    return { loaded }
  }

  // The server there and its page in the window: starts that, or joins the attempt going. Resolves
  // once the page has loaded, or once the window says why it can't be.
  //   restart  you asked (Restart): one that doesn't answer is ended, and what was given up is tried
  //   end      the one that runs is ended first, whatever it answers (new keys: Start Over)
  //   reload   its page is shown anew even if one is up
  function bringUp(how = {}) {
    for (const k of ['restart', 'end', 'reload']) if (how[k]) wants[k] = true
    if (run) {
      if (asked()) poke()
      if (!['app', 'loading', words].includes(page())) show(words) // a window made meanwhile
      return run
    }
    let first
    const said = new Promise((r) => { first = r })
    told = first
    words = 'starting'
    const mine = Promise.race([attempt().then((r) => r?.loaded, (e) => { done(); throw e }), said])
    run = mine
    mine.catch(() => {})
    return mine
  }
  // A server an earlier run of the app started isn't this run's to hear end: looked at as the app's
  // feed from it goes, and now and then (main.js). True when it was gone, and is being started; never
  // one that was stopped on purpose, whichever run started it, nor one given up on (never).
  async function look() {
    if ((ended ? ended.asked : off()) || never >= L.never) return false
    if (run || child || leaving() || running() || await up() || run || child || leaving()) return false
    bringUp().catch(() => {})
    return true
  }

  return {
    bringUp,
    look,
    running,
    get child() { return child },
    // An attempt is going (starting it, or given up for now).
    get going() { return !!run },
    // Whether that server is being ended here (it isn't a crash).
    ending: (c) => ending.has(c),
  }
}

module.exports = { create, STOPS, LIMITS }
