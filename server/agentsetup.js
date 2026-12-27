// One agent from nothing to signed in, behind one Set up button (src/components/AgentSetup.jsx):
// Node.js first when its installer needs it and there's none here (nodejs.js), its own installer in a
// terminal tab (the same as before: shown when you ask for it), then its sign-in, which is yours: it
// waits there until you open the sign-in page (SignInSteps). Kept here rather than in a window, so
// setup's first page, Settings, the model picker and your phone show the same step, and closing one
// stops nothing. Any number at once; those that come through npm install one at a time, as they share
// its folder.
//   step     'node' | 'install' | 'signin' (waiting for you)
//   percent  of Node.js's download
//   queued   waiting for another agent's npm install
//   error    what went wrong and what to do, with its cause; Try again starts it from there
// Gone once it's ready, or cancelled. Kept through a restart (setuptabs.js): an installer still running
// in its tab is followed again from where it is, and one that isn't any more says so, with Try again.
// Nothing is started by itself then.
import { installScreen } from './firstrun.js'
import { rawIn, meaningOf } from '../shared/failures.js'
import * as failures from './failures.js'

const LOOK = 1200
const LONGEST = 20 * 60_000
const pause = (ms) => new Promise((r) => { setTimeout(r, ms).unref?.() })
const NEW = { step: 'install', percent: null, queued: false, error: null, cause: null, paneId: null, openId: null, pid: null, typed: false, npm: false, stopped: false }

// installed(): the agents here, looked at anew. tools(): what there is to install with (npm, brew).
// needs(kind, tools), command(kind, tools), label(kind), login(kind): its sign-in is one Bridge AI
// can start. node: { have(), start(), cancel(), progress(), canInstall }. open(kind, command): its
// installer in a tab ({ paneId, openId, tabId }), opened(paneId) called once the tab is there, before
// anything is typed in it. read(paneId), isOpen(paneId), close(paneId). pidOf(paneId): its shell's
// process, or null when it can't be told. follow(kind, paneId): the tab closes itself once it's in.
// signedIn(kind): true, false, or null when it can't be told. changed(kind): it's in, or signed in.
// save(list): what to keep through a restart, which pickUp(list) takes.
export function make({ installed, tools, needs, command, label, login, node, open, read, isOpen, close, pidOf = () => null, follow = () => {}, signedIn, changed = () => {}, save = () => {} }) {
  // kind -> { kind, step, at, percent, queued, error, cause, paneId, openId, pid (its shell), typed (its
  // installer was started there), npm (through npm), stopped }
  const jobs = new Map()
  let npm = Promise.resolve() // the npm install going
  const active = (j) => !!j && !j.error && j.step !== 'signin'
  const has = async (kind) => (await installed()).some((a) => a.kind === kind)
  const keep = () => save([...jobs.values()].map(({ kind, step, at, error, cause, paneId, openId, pid, typed, npm: n }) => ({ kind, step, at, error, cause, paneId, openId, pid, typed, npm: n })))
  const set = (j, more) => { Object.assign(j, more); if (jobs.get(j.kind) === j) keep() }
  const gone = (kind) => { jobs.delete(kind); keep() }

  const fail = (j, message, detail = null) => {
    if (j.stopped) return
    const e = failures.fail(new Error(message), j.step === 'node' ? 'fail.agent.node' : 'fail.agent.install', detail || message)
    set(j, { error: message, cause: e.failure || null, queued: false })
  }

  async function withNode(j) {
    set(j, { step: 'node' })
    if (!node.canInstall) return fail(j, `${label(j.kind)} needs Node.js first. Install it from nodejs.org, then try again.`)
    node.start()
    for (;;) {
      if (j.stopped) return
      const p = node.progress()
      if (!p) break
      if (p.error) return set(j, { error: p.error, cause: p.cause || null })
      j.percent = p.step === 'download' ? p.percent || 0 : null
      await pause(400)
    }
    j.percent = null
    if (!await node.have()) fail(j, 'Node.js is installed, but Bridge AI can\'t find it. Restart Bridge AI and try again.')
  }

  // Its installer in its tab, until it's in, it stopped, or its tab was closed.
  const shut = (j) => `The install of ${label(j.kind)} was closed before it was done.`
  async function run(j, cmd) {
    let tab
    // (Closed as it opened: there's no pane to type into any more.)
    try { tab = await open(j.kind, cmd, (paneId) => set(j, { paneId, pid: pidOf(paneId), typed: false })) } catch (e) { if (/^No pane\b/.test(e.message)) return fail(j, shut(j)); throw e }
    set(j, { paneId: tab.paneId, openId: tab.openId, typed: true })
    if (j.stopped) { await close(tab.paneId); return }
    return watch(j)
  }
  async function watch(j) {
    const tab = { paneId: j.paneId }
    const until = Date.now() + LONGEST
    for (;;) {
      await pause(LOOK)
      if (j.stopped) return
      const said = installScreen(await read(tab.paneId).catch(() => ''))
      if (await has(j.kind)) return
      if (said.ended) {
        // (Just in: the look above can have been a moment before it finished.)
        await pause(600)
        if (await has(j.kind)) return
        const [what, todo] = rawIn(said.tail) ? meaningOf(said.tail) : ['its installer stopped before it was done', 'Try again, or see the terminal for what it said.']
        return fail(j, `Couldn't install ${label(j.kind)}: ${what}. ${todo}`, said.tail)
      }
      if (!await isOpen(tab.paneId)) return fail(j, shut(j))
      if (Date.now() > until) return fail(j, `The install of ${label(j.kind)} is taking too long. See the terminal for where it is, or try again.`)
    }
  }

  // Its turn among those that come through npm: done() once it's over.
  function npmTurn() {
    const before = npm
    let done
    npm = new Promise((r) => { done = r })
    return { before, done }
  }
  // One from before a restart: its installer still running in the tab it was started in (the same
  // shell: a tab brought back after the computer restarted has a new one, with nothing running in it).
  async function carryOn(j) {
    const there = j.paneId && await isOpen(j.paneId)
    if (there && j.typed && (j.pid == null || pidOf(j.paneId) === j.pid)) return watch(j)
    if (there) await close(j.paneId).catch(() => {})
    set(j, { paneId: null, openId: null, typed: false })
    fail(j, `Bridge AI was closed before ${label(j.kind)} was installed. Try again.`)
  }

  async function install(j) {
    const have = await tools()
    if (needs(j.kind, have)) {
      await withNode(j)
      if (j.stopped || j.error) return
    }
    set(j, { step: 'install' })
    const cmd = command(j.kind, needs(j.kind, have) ? await tools() : have)
    if (!cmd) return fail(j, `Bridge AI can't install ${label(j.kind)} here. Its own website says how.`)
    if (!/^npm /.test(cmd)) return run(j, cmd)
    const { before, done } = npmTurn()
    set(j, { queued: true, npm: true })
    await before
    j.queued = false
    try { if (!j.stopped) await run(j, cmd) } finally { done() }
  }

  async function go(j, how = install) {
    try {
      if (!await has(j.kind)) await how(j)
      if (j.stopped || j.error) return
      changed(j.kind)
      // In. Its sign-in next, when it has one to do; otherwise it's ready (or signs in as it opens).
      if (login(j.kind) && await signedIn(j.kind) !== true) set(j, { step: 'signin' })
      else gone(j.kind)
    } catch (e) {
      fail(j, e.message, e)
    }
  }

  return {
    // Each of these from where it is: one going, or already waiting for its sign-in, is left alone.
    start(kinds) {
      for (const kind of kinds) {
        const was = jobs.get(kind)
        if (was && !was.error) continue
        if (was?.paneId) close(was.paneId).catch(() => {})
        const j = { ...NEW, kind, at: Date.now() }
        jobs.set(kind, j)
        keep()
        go(j)
      }
    },
    // Those from before a restart (list: what save was given), once ready (the terminals are back).
    pickUp(list, ready = Promise.resolve()) {
      for (const was of list) {
        if (jobs.has(was.kind)) continue
        const j = { ...NEW, ...was }
        jobs.set(j.kind, j)
        if (!j.error && j.typed && j.paneId) ready.then(() => follow(j.kind, j.paneId))
        // (Waiting for its sign-in, or stopped by a problem: as it was.)
        if (!active(j)) continue
        const turn = j.npm && j.typed ? npmTurn() : null
        ready.then(() => go(j, carryOn)).finally(() => turn?.done())
      }
    },
    // Cancel: its installer stopped and its tab closed. Node.js's download stops with the last agent
    // that waits for it (keep: something else here does).
    async cancel(kind, { keepNode = false } = {}) {
      const j = jobs.get(kind)
      if (!j) return
      j.stopped = true
      gone(kind)
      if (j.step === 'node' && !keepNode && ![...jobs.values()].some((x) => x.step === 'node' && !x.error)) node.cancel()
      if (j.paneId) await close(j.paneId).catch(() => {})
    },
    // Signed in (or taken away again): nothing left to say about it.
    done: (kind) => { if (jobs.get(kind)?.step === 'signin') gone(kind) },
    of: (kind) => {
      const j = jobs.get(kind)
      return j ? { step: j.step, percent: j.percent, queued: j.queued, error: j.error, cause: j.cause, openId: j.openId, paneId: j.typed ? j.paneId : null } : null
    },
    busy: () => [...jobs.values()].some(active),
  }
}
