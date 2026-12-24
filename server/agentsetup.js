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
// Gone once it's ready, or cancelled.
import { installScreen } from './firstrun.js'
import { rawIn, meaningOf } from '../shared/failures.js'
import * as failures from './failures.js'

const LOOK = 1200
const LONGEST = 20 * 60_000
const pause = (ms) => new Promise((r) => { setTimeout(r, ms).unref?.() })

// installed(): the agents here, looked at anew. tools(): what there is to install with (npm, brew).
// needs(kind, tools), command(kind, tools), label(kind), login(kind): its sign-in is one Bridge AI
// can start. node: { have(), start(), cancel(), progress(), canInstall }. open(kind, command): its
// installer in a tab ({ paneId, openId, tabId }). read(paneId), isOpen(paneId), close(paneId).
// signedIn(kind): true, false, or null when it can't be told. changed(kind): it's in, or signed in.
export function make({ installed, tools, needs, command, label, login, node, open, read, isOpen, close, signedIn, changed = () => {} }) {
  const jobs = new Map() // kind -> { kind, step, at, percent, queued, error, cause, paneId, openId, stopped }
  let npm = Promise.resolve() // the npm install going
  const active = (j) => !!j && !j.error && j.step !== 'signin'
  const has = async (kind) => (await installed()).some((a) => a.kind === kind)

  const fail = (j, message, detail = null) => {
    if (j.stopped) return
    const e = failures.fail(new Error(message), j.step === 'node' ? 'fail.agent.node' : 'fail.agent.install', detail || message)
    Object.assign(j, { error: message, cause: e.failure || null, queued: false })
  }

  async function withNode(j) {
    j.step = 'node'
    if (!node.canInstall) return fail(j, `${label(j.kind)} needs Node.js first. Install it from nodejs.org, then try again.`)
    node.start()
    for (;;) {
      if (j.stopped) return
      const p = node.progress()
      if (!p) break
      if (p.error) { Object.assign(j, { error: p.error, cause: p.cause || null }); return }
      j.percent = p.step === 'download' ? p.percent || 0 : null
      await pause(400)
    }
    j.percent = null
    if (!await node.have()) fail(j, 'Node.js is installed, but Bridge AI can\'t find it. Restart Bridge AI and try again.')
  }

  // Its installer in its tab, until it's in, it stopped, or its tab was closed.
  async function run(j, cmd) {
    const shut = `The install of ${label(j.kind)} was closed before it was done.`
    let tab
    // (Closed as it opened: there's no pane to type into any more.)
    try { tab = await open(j.kind, cmd) } catch (e) { if (/^No pane\b/.test(e.message)) return fail(j, shut); throw e }
    Object.assign(j, { paneId: tab.paneId, openId: tab.openId })
    if (j.stopped) { await close(tab.paneId); return }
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
      if (!await isOpen(tab.paneId)) return fail(j, shut)
      if (Date.now() > until) return fail(j, `The install of ${label(j.kind)} is taking too long. See the terminal for where it is, or try again.`)
    }
  }

  async function install(j) {
    const have = await tools()
    if (needs(j.kind, have)) {
      await withNode(j)
      if (j.stopped || j.error) return
    }
    j.step = 'install'
    const cmd = command(j.kind, needs(j.kind, have) ? await tools() : have)
    if (!cmd) return fail(j, `Bridge AI can't install ${label(j.kind)} here. Its own website says how.`)
    if (!/^npm /.test(cmd)) return run(j, cmd)
    const before = npm
    let done
    npm = new Promise((r) => { done = r })
    j.queued = true
    await before
    j.queued = false
    try { if (!j.stopped) await run(j, cmd) } finally { done() }
  }

  async function go(j) {
    try {
      if (!await has(j.kind)) await install(j)
      if (j.stopped || j.error) return
      changed(j.kind)
      // In. Its sign-in next, when it has one to do; otherwise it's ready (or signs in as it opens).
      if (login(j.kind) && await signedIn(j.kind) !== true) j.step = 'signin'
      else jobs.delete(j.kind)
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
        const j = { kind, step: 'install', at: Date.now(), percent: null, queued: false, error: null, cause: null, paneId: null, openId: null, stopped: false }
        jobs.set(kind, j)
        go(j)
      }
    },
    // Cancel: its installer stopped and its tab closed. Node.js's download stops with the last agent
    // that waits for it (keep: something else here does).
    async cancel(kind, { keepNode = false } = {}) {
      const j = jobs.get(kind)
      if (!j) return
      j.stopped = true
      jobs.delete(kind)
      if (j.step === 'node' && !keepNode && ![...jobs.values()].some((x) => x.step === 'node' && !x.error)) node.cancel()
      if (j.paneId) await close(j.paneId).catch(() => {})
    },
    // Signed in (or taken away again): nothing left to say about it.
    done: (kind) => { if (jobs.get(kind)?.step === 'signin') jobs.delete(kind) },
    of: (kind) => {
      const j = jobs.get(kind)
      return j ? { step: j.step, percent: j.percent, queued: j.queued, error: j.error, cause: j.cause, openId: j.openId, paneId: j.paneId } : null
    },
    busy: () => [...jobs.values()].some(active),
  }
}
