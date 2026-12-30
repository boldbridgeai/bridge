// Runtime: built in. Bridge AI runs the terminals itself (node-pty, with a headless xterm keeping
// each screen), so nothing else needs installing, on macOS, Linux or Windows. The terminals live
// in a small terminal host process (ptyhost.js), so agents keep running while the server quits,
// restarts or updates, and the next server picks them up as they are (Settings › General › Keep
// agents running; off, they end with the server). Here each one has a copy of its screen, fed
// from the host. Spaces and tabs are saved to the data folder; when the host is gone too (after
// a reboot), agents that can resume a session (Claude Code, Codex) reopen where they were, and
// the rest start fresh in the same folder. If the host can't start, terminals run in this process.
// An agent that was in the middle of something when its terminal ended is told to carry on once
// it's back in its conversation (carryOn, below).
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import pty from 'node-pty'
import headless from '@xterm/headless'
import { adapter, loginPath, newSessionId, installed, kindHere, which, versionOf } from '../agents.js'
import { keptEnv } from '../botenv.js'
import { discoverSession, locate } from '../transcripts.js'
import { dataFile, ensureDir, DATA, DATA_SAID, IS_WIN, ROOT, writeFileAtomic } from '../paths.js'
import { shellCommand, agentEnv, forCommandLine, SETUP_DONE, AGENT_EXIT_OSC, userShell } from './spawn.js'
import { providerEnv } from '../providers.js'
import * as accounts from '../accounts.js'
import * as spaceAccounts from '../spaceaccounts.js'
import { firstRun, knows, worked } from '../firstrun.js'
import { promptUp, idleFoot } from '../../src/components/questionParse.js'
import { lineAnsi, SCROLLBACK, watchModes, wheelBytes } from './screen.js'
import * as host from './hostlink.js'
import * as agentNote from '../agentnote.js'
import * as origin from './origin.js'
import * as screenTools from '../screentools.js'
import * as localAgents from '../localagents.js'
import * as multiSubagent from '../multisubagent.js'
import { noBackupRightsFirst } from '../winpriv.js'
import * as counts from '../counts.js'
import * as failures from '../failures.js'
import { boxUp, readsBox, typeIn, leftText } from '../promptsafe.js'
import { asking, boxFree } from '../asking.js'
import { rawIn } from '../../shared/failures.js'

const { Terminal } = headless

export const name = 'builtin'
export const caps = { liveView: false, reorder: true, splits: false }
export const available = () => true

// node-pty's prebuilt helper sometimes installs without the execute bit (macOS, Linux).
try {
  const prebuilds = path.join(path.dirname(createRequire(import.meta.url).resolve('node-pty/package.json')), 'prebuilds')
  for (const d of fs.readdirSync(prebuilds)) { const h = path.join(prebuilds, d, 'spawn-helper'); if (fs.existsSync(h)) fs.chmodSync(h, 0o755) }
} catch { /* Windows, or a source build */ }

const STATE = dataFile('runtime.json')
const VERSION = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version } catch { return null } })()
const COLS = Number(process.env.BRIDGE_COLS) || 120
const ROWS = Number(process.env.BRIDGE_ROWS) || 40

let spaces = [] // { id, label, fresh } (fresh: made empty from the UI and nothing put in it yet)
let tabs = [] // { tabId, workspaceId, label }
const panes = new Map() // paneId -> live pane
// Saved ones restore hasn't reopened yet (as saved): still saved meanwhile, so a stop before they're
// back (the server answers after 3 s whether or not they are) doesn't forget them.
let reopening = new Map()
// Saved ones that couldn't be reopened (cantReopen: why): still in the fleet, saying so, and still
// saved, so each is tried again when you say so (reopen) or at the next start, until it's closed.
const failed = new Map()
// Either: in the fleet and among the tabs like any agent, with nothing running in its terminal.
const waiting = () => [...reopening.values(), ...failed.values()].filter((p) => !panes.has(p.paneId))
const waitingOf = (paneId) => (panes.has(paneId) ? null : reopening.get(paneId) || failed.get(paneId) || null)
const inUse = (tabId) => [...panes.values(), ...reopening.values(), ...failed.values()].some((p) => p.tabId === tabId)
let nextId = 1
let stopping = false
const id = () => nextId++
// The terminal host, while this server has it. BRIDGE_PTY_HOST=0 runs terminals in this process.
let link = null
let keepOn = true // Settings › Keep agents running
let hostOff = process.env.BRIDGE_PTY_HOST === '0'
let retryAt = 0
const losses = []

// eslint-disable-next-line no-control-regex
const plain = (s) => String(s || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\][^\x07]*(\x07|\x1b\\)/g, '').replace(/\r/g, '')
// A menu, permission prompt or question waiting on the user.
const ASKING = /(enter to (continue|confirm|select|submit)|do you want to|\(y\/n\)|\[y\/n\]|❯\s*\d+\.|allow .* \?|trust (this|the files in this) folder|Review your answers)/i
// An early non-zero CLI exit blaming an unknown/invalid/retired --model: retry once on default.
export const BAD_CLI_MODEL = /(?:unknown|invalid|unsupported|unrecognized|not\s+found|does\s+not\s+exist|unavailable|no\s+such|cannot\s+find|doesn't\s+exist)[^\n]{0,60}\bmodel\b|\bmodel\b[^\n]{0,60}(?:not\s+found|unknown|invalid|unsupported|unrecognized|does\s+not\s+exist|doesn't\s+exist|unavailable|is\s+not\s+supported|not\s+available|deprecated|retired)/i
let modelFallbackFn = null
export const onModelFallback = (fn) => { modelFallbackFn = fn }

// Spaces go away with their last tab, except a new one you made that's still waiting for its first.
const prune = () => { spaces = spaces.filter((w) => w.fresh || tabs.some((t) => t.workspaceId === w.id)) }

// What it was doing, saved with it: finished work you haven't seen yet is still that after Bridge AI
// starts again or updates, and one that finishes meanwhile says so (adopt, bringBack). seq: its state
// counter, so a wait that goes on is still the same wait (needsyou.js).
const stateOf = (p) => (p.kind === 'shell' ? {} : { ...(p.status && p.status !== 'idle' && p.status !== 'unknown' ? { status: p.status } : {}), ...(p.seen === false ? { seen: false } : {}), ...(p.seq ? { seq: p.seq } : {}) })
const unread = (s) => s.status === 'done' && s.seen === false

function save() {
  ensureDir(DATA)
  // version and at: whether what ends up reopening them was an update or the computer restarting.
  const out = {
    nextId, spaces, tabs, version: VERSION, at: Date.now(),
    panes: [...panes.values(), ...waiting()].map((p) => ({ paneId: p.paneId, tabId: p.tabId, workspaceId: p.workspaceId, kind: p.kind, cwd: p.cwd, model: p.model, ...(p.effort ? { effort: p.effort } : {}), ...(p.access === 'read' || p.access === 'change' || p.access === 'owner' ? { access: p.access, ...(p.dirs ? { dirs: p.dirs } : {}) } : {}), sessionId: p.sessionId, account: p.account, ...(p.env ? { env: p.env } : {}), ...(p.midTask ? { midTask: true } : {}), ...(p.continuedAt ? { continuedAt: p.continuedAt } : {}), ...(p.screenTools ? { screenTools: true } : {}), ...(p.subagentTools ? { subagentTools: true } : {}), ...(p.left ? { left: p.left } : {}), ...(p.given ? { given: true } : {}), ...(knows(p.kind) && p.pastSetup !== undefined ? { pastSetup: !!p.pastSetup } : {}), ...stateOf(p) })),
  }
  // Whole or not at all: which agents to reopen, and which were mid-task, survive a crash mid-save.
  try { writeFileAtomic(STATE, JSON.stringify(out, null, 2)) } catch { /* read-only disk: keep going */ }
}

// env: extra variables for the agent (a chief of staff thread's id), kept for when it starts again.
// continuedAt: when it was last told to carry on after an interruption (carryOn).
// effort: how hard it thinks (agents.js effort()), kept so it starts again the same.
// access: how much it may do without asking (agents.js access()), with dirs, the other folders a
// read-only one may read. Read-only is kept with them, so a bot's answering agent started again
// after a restart can still only read (an agent you allowed more starts again asking, as before).
async function spawnPane({ paneId, tabId, workspaceId, kind, cwd, sessionId, resume, fork, opening, model, effort, access, dirs, account, setup, env, server, continuedAt, subagentModels = null, modelFallbackTried = false, modelFallbackFrom = null, left = null, unseen = false, seq = 0, pastSetup = false, wanted = null }) {
  const a = adapter(kind)
  const PATH = await loginPath()
  // A terminal gets its space's accounts, as they are now, so an agent typed in it runs on them. An
  // agent started again on an account since removed goes on its space's, or says it can't (never on
  // your usual login by itself) while the space has one of its own.
  const space = { id: workspaceId, label: spaces.find((w) => w.id === workspaceId)?.label || null }
  // (server: a project's own server, which starts whatever its space's account is.)
  const terminal = kind === 'shell' ? spaceAccounts.forTerminal(space, { server: !!server }) : null
  const typed = accounts.envForAll(terminal)
  if (account && accounts.supports(kind) && !accounts.there(kind, account)) account = spaceAccounts.pick(space, kind) || account
  // Checked without blocking: macOS can hold a look into Desktop or Documents until you answer its
  // permission prompt, and the rest of Bridge AI shouldn't wait for that.
  const there = await fs.promises.access(cwd).then(() => true, () => false)
  let bin = null
  let args = []
  let planReviewOff = false
  let reopened = false // its conversation, from its transcript
  let screen = false // started with its screen tools (screentools.js)
  // On a model of this computer's (localagents.js): under no account, with what it needs for that in
  // its own environment.
  const onHere = kind !== 'shell' && localAgents.isLocal(account)
  let own = null
  let subTools = false // started with cross-provider subagent tools (multisubagent.js)
  if (kind !== 'shell') {
    // (One of your own taken out of your settings since: nothing to start.)
    if (a.gone) throw new Error(`${kind} isn't one of your agents any more`)
    const found = (await installed()).find((x) => x.kind === kind)?.path
    // (By its name alone it could be another maker's program: agents.js grok.)
    if (!found && a.grok) throw new Error(`${a.label} isn't installed`)
    bin = found || a.bin[0]
    // Resume only a session that has a transcript (one that never got a message can't be resumed).
    let hasLog = false
    try { hasLog = !!(resume && sessionId && a.resume && locate(kind, sessionId, cwd)) } catch { /* no transcript folder */ }
    if (fork && a.fork) {
      // A copy of session `fork`: Claude takes the new id we give it; Codex names its own.
      sessionId = a.sessionId === 'assign' ? newSessionId() : null
      args = a.fork(fork, sessionId || undefined)
      // With a first message for the copy (the Slack Bot's question to a copy of an agent's
      // conversation), after it on the command line, as a fresh start has its own.
      if (opening && a.promptArg) args = [...args, forCommandLine(opening)]
    } else if (resume && !sessionId && a.continues && !opening) {
      // One that goes on by its own flag, with no id (agents.js continues: Kiro CLI, Kimi Code, Mistral
      // Vibe, one of your own with resume words): its last conversation in its folder.
      args = a.resume(null, { cwd })
      reopened = true
    } else if (hasLog) {
      args = a.resume(sessionId, { cwd: there ? cwd : undefined }) // (in its folder, while it's there)
      reopened = true
      // (Started again in its conversation with something to say: a bot's session's next turn, after
      // its pane was closed for being idle. Its folders and what it may do are as before: access.)
      if (opening && a.promptArg) { args = [...args, forCommandLine(opening)]; reopened = false }
    } else {
      if (resume) sessionId = null
      if (a.sessionId === 'assign' && !sessionId) sessionId = newSessionId()
      args = a.start({ sessionId: a.sessionId === 'assign' ? sessionId : undefined, prompt: a.promptArg ? forCommandLine(opening) : undefined })
    }
    if (onHere) {
      own = await localAgents.prepare({ kind, pane: paneId, model, cwd, access, version: kind === 'opencode' ? await versionOf(kind).catch(() => null) : null })
      args = [...own.args, ...args]
      effort = null
    }
    if (model && a.model && !own) args = [...a.model(model), ...args]
    if (effort && a.effort) args = [...a.effort(effort), ...args]
    if (access && a.access && !own) {
      const flags = a.access(access, { dirs, ...(a.versioned ? { version: await versionOf(kind).catch(() => null) } : {}) })
      args = [...flags, ...args]
      // (Started not to stop for a plan's review: Antigravity CLI's always-proceed, agents.js agyAccess.)
      if (flags.some((f) => /"artifactReviewPolicy":"always-proceed"/.test(f))) planReviewOff = true
    }
    // (Told it runs in Bridge AI, where its manual is and what "that" means: agentnote.js. Not a bot's run.)
    const agyVersion = kind === 'agy' ? await versionOf(kind).catch(() => null) : null
    args = [...agentNote.flags({ kind, access, cwd, env, version: agyVersion, codexHome: accounts.envFor(kind, account)?.CODEX_HOME }), ...args]
    // (Its screen tools, for @screen: screentools.js. Only while Remote Screen and Preview is on here,
    // and never a bot's run. They do nothing until the person gives it the screen: screenuse.js.)
    const tools = own ? [] : screenTools.flags({ kind, access, paneId })
    if (tools.length) { args = [...tools, ...args]; screen = true }
    // Its subagent tools (multisubagent.js), when workers are picked for it: a new key for each start.
    // (Not on a model of this computer's: those agents get none of Bridge AI's tools, localagents.js.)
    const workers = own ? [] : multiSubagent.sanitizeWorkers(subagentModels || multiSubagent.getWorkers(paneId))
    if (workers.length) {
      const sFlags = multiSubagent.flags({ kind, access, paneId, workers, cwd })
      if (sFlags.length) { args = [...sFlags, ...args]; subTools = true }
      multiSubagent.setWorkers(paneId, workers)
    }
  }
  // (Closed while it was held up, or started another time since: never two of it.)
  if (wanted) {
    await hostLink()
    if (!wanted()) throw new Error('not wanted any more')
  }
  // (Chief of Staff's folder: what it reads as it starts is looked at first, agentmemory.js.)
  if (kind !== 'shell') {
    await origin.starting(cwd)
    if (wanted && !wanted()) throw new Error('not wanted any more')
  }
  // (A bot's run that changes files, on Windows: its terminal takes Windows' backup and restore
  // rights out of its own token before it starts the agent, so the agent never has them: winpriv.js.)
  // (A bot's agent, kept to its folders (read or change): started with only what it needs of your
  // environment, botenv.js, and off Windows as it is, not through your login shell, whose profile
  // could set more again. Its pane closes when it does; its session is started again from its
  // conversation, --resume.)
  const kept = (access === 'read' || access === 'change') && kind !== 'shell' && !!bin
  const direct = kept && !IS_WIN && !setup
  // (Through the login shell, the command is in the environment, never on its command line: spawn.js.)
  const [file, argv, runEnv = {}] = direct ? [(await which(bin, PATH)) || bin, args] : shellCommand(bin, args, setup, cwd, { before: IS_WIN && access === 'change' && bin ? noBackupRightsFirst() : null, alone: own && { lines: localAgents.envLines(own.env) } })
  // What a later server needs to show it, should it find the terminal before the saved layout does.
  const meta = { tabId, workspaceId, kind, cwd, model: model || null, effort: effort || null, access: access || null, dirs: dirs?.length ? dirs : null, sessionId: sessionId || null, account: account || null, env: env || null, tab: tabs.find((t) => t.tabId === tabId)?.label, space: spaces.find((w) => w.id === workspaceId)?.label, ...(screen ? { screenTools: true } : {}), ...(subTools ? { subagentTools: true } : {}) }
  const startEnv = kept
    ? { ...keptEnv(kind, { ...process.env, ...providerEnv(), ...a.env, ...accounts.envFor(kind, account) }, env || {}), PATH: PATH || process.env.PATH, TERM: 'xterm-256color', COLORTERM: 'truecolor', LANG: process.env.LANG || 'en_US.UTF-8' }
    : own ? (IS_WIN ? localAgents.cleanEnv(agentEnv(PATH, env || {}), own.env) : agentEnv(PATH, { ...a.env, ...env }))
    : agentEnv(PATH, { ...providerEnv(), ...(kind !== 'shell' ? a.env : null), ...accounts.envFor(kind, account), ...typed, ...env })
  const { proc, remote } = await openTerm(paneId, file, argv, { cols: COLS, rows: ROWS, cwd: there ? cwd : process.env.HOME, env: { ...startEnv, ...(kept ? {} : { BRIDGE_PANE: paneId }), ...runEnv } }, meta, { ends: !!own }) // (BRIDGE_PANE: which it is, for `bridge ask`)
  const p = {
    paneId, tabId, workspaceId, kind, cwd, model: model || null, effort: effort || null, access: access || null, dirs: dirs?.length ? dirs : null, sessionId: sessionId || null, account: account || null, env: env || null, proc, remote, term: null, planReviewOff,
    // (unseen: back in its conversation, with finished work you hadn't seen: still Done.)
    title: '', status: kind === 'shell' ? null : unseen && reopened ? 'done' : 'idle', seq, seen: !(unseen && reopened), setupPending: !!setup && !IS_WIN, pastSetup: pastSetup === true,
    startedAt: Date.now(), lastOutput: 0, lastInput: 0, clients: new Set(), terminal,
    reopened, continuedAt: continuedAt || null, screenTools: screen, subagentTools: subTools, given: !!sessionId, left: left || null,
    bootOut: '', modelFallbackTried: !!modelFallbackTried,
    modelFallback: modelFallbackFrom ? { from: modelFallbackFrom, at: new Date().toISOString() } : null,
    launchOpts: { opening, resume: !!resume, fork },
  }
  await wire(p)

  // An opening prompt the CLI can't take as an argument: type it in once the agent settles.
  if (opening && kind !== 'shell' && !a.promptArg) {
    let begun = Date.now()
    const tick = setInterval(() => {
      if (!panes.has(paneId)) return clearInterval(tick)
      if (p.setupPending && Date.now() - p.startedAt < 15 * 60000) { begun = Date.now(); return }
      const quiet = p.lastOutput && Date.now() - p.lastOutput > 1500 && Date.now() - begun > 2500
      if (!quiet && Date.now() - begun <= 25000) return
      clearInterval(tick)
      typeOpening(p, opening)
    }, 500)
  }
  findSession(p, !!setup)
  save()
  return p
}

// Its opening prompt, typed in: unless it asks something first (its folder's trust, a sign-in), which
// its Enter would answer. Then it waits with the messages held for it (index.js), and goes once
// that's answered.
let hold = null
export const onHeld = (fn) => { hold = fn }
async function typeOpening(p, text) {
  try {
    if (statusOf(p) === 'blocked') throw Object.assign(new Error('asks something first'), { code: 'not_at_prompt' })
    await typeIn({ read, input, prompt, look, press, pastes }, p.paneId, text, { kind: p.kind }, { tell: false })
  } catch (e) {
    if (e.code === 'not_at_prompt' && panes.has(p.paneId)) hold?.(p.paneId, text, e)
    else console.log(`${p.paneId} didn't get its first message: ${e.message}`)
  }
}

// Agents that name their own session (Codex, Gemini, Antigravity, etc.): find it in their
// transcript folder after launch, after a first message is submitted, and while polling if still
// unset, skipping any session id already claimed by another live pane of the same kind.
const takenIds = (kind, except) => new Set([...panes.values(), ...waiting()].filter((x) => x !== except && x.kind === kind && x.sessionId).map((x) => x.sessionId))
// Claude Code's and Codex's, by what was sent to each (whosechat.js, told by index.js: seek). notIts:
// a log found for another kind that has what was sent to another agent, and nothing sent to this one.
let finder = { seek: null, notIts: () => false, typed: null }
export const useFinder = (f) => { finder = f }
// (Antigravity CLI's too, once it has begun another conversation: agychat.js.)
const sought = (p) => p.kind === 'codex' || ((p.kind === 'claude' || p.kind === 'agy') && !!p.left)
// Grok Build's id is Bridge AI's own as it starts; after its /new, the conversation it names itself.
const renamed = (p) => p.kind === 'grok' && !!p.left
// The first message to one: what it was started with, else the first sent since (Antigravity CLI's is
// what its conversation begins with, so two started together empty are told apart by it).
const firstTo = (p) => p.launchOpts?.opening || p.firstSaid || ''
function tryDiscover(p, force = false) {
  if (p.sessionId || (adapter(p.kind).sessionId !== 'discover' && !sought(p) && !renamed(p)) || panes.get(p.paneId) !== p) return
  const now = Date.now()
  if (!force && now - (p.lastDiscover || 0) < 1500) return
  p.lastDiscover = now
  if (sought(p)) { finder.seek?.(p.paneId); return }
  const unfound = [...panes.values()].filter((x) => x !== p && x.kind === p.kind && !x.sessionId)
  // (Antigravity CLI's log doesn't say its folder. A conversation begins with something typed in, so a
  // new one isn't this one's while its own words aren't known and another was typed in since: that one's
  // may have its log a moment before what was sent to it is noted here.)
  if (p.kind === 'agy' && !firstTo(p) && unfound.some((x) => (x.submittedAt || 0) > (p.submittedAt || 0))) return
  const looking = unfound.filter(firstTo)
  const taken = takenIds(p.kind, p)
  if (p.left?.id) taken.add(p.left.id)
  let sid = null
  for (let i = 0; i < 8; i++) {
    sid = discoverSession(p.kind, p.cwd, renamed(p) ? p.left.at : p.startedAt, taken, { said: firstTo(p), others: looking.map(firstTo) })
    if (!sid || !finder.notIts({ paneId: p.paneId, kind: p.kind, cwd: p.cwd, sessionId: sid }, [...panes.values()].filter((x) => x !== p && x.kind === p.kind).map((x) => x.paneId))) break
    taken.add(sid)
    sid = null
  }
  if (sid) { p.sessionId = sid; p.seq++; save() }
}
function findSession(p, setup, at = [1000, 3000, 8000, 20000, 45000, ...(setup ? [90000, 180000, 300000, 600000] : [])]) {
  if (adapter(p.kind).sessionId !== 'discover' || p.sessionId) return
  for (const ms of at) {
    setTimeout(() => tryDiscover(p, true), ms).unref?.()
  }
}
function findSoon(p) {
  if (p.sessionId || adapter(p.kind).sessionId !== 'discover' || p.discoverSoon) return
  p.discoverSoon = true
  for (const ms of [800, 2500, 6000, 15000]) {
    setTimeout(() => { if (ms === 15000) p.discoverSoon = false; tryDiscover(p, true) }, ms).unref?.()
  }
}
// A message (said) just went in: an agent with no session found yet is looked at again, for one that
// begins with it (not with a command to it, /model say, which begins none).
export function lookForSession(paneId, said = '') {
  const p = panes.get(paneId)
  if (p && !p.sessionId && !/^\s*[/!]/.test(said)) p.firstSaid ||= String(said)
  if (p) findSession(p, false, [1500, 5000, 12000, 30000])
}

// If a CLI started with a pinned --model exits non-zero quickly blaming the model name, retry once
// in place without --model so the user gets a working agent rather than a dead shell pane.
function maybeRecoverBadModel(p, exitCode) {
  if (stopping || !exitCode || exitCode === 0) return false
  if (!p.model || p.modelFallbackTried || p.kind === 'shell' || p.kind === 'chat' || localAgents.isLocal(p.account)) return false
  if (Date.now() - p.startedAt > 15_000) return false
  if (panes.get(p.paneId) !== p) return false
  const text = `${p.bootOut || ''}\n${screenText(p, 30)}`
  if (!BAD_CLI_MODEL.test(text)) return false
  p.modelFallbackTried = true
  p.replacing = true
  const bad = p.model
  console.log(`${p.kind} (${p.paneId}) exited ${exitCode} with unrecognized model "${bad}"; retrying once on default model`)
  const exited = new Promise((r) => {
    const done = () => { clearTimeout(tm); r() }
    const tm = setTimeout(done, 1500)
    tm.unref?.()
    try { p.proc.onExit(done) } catch { done() }
  })
  try { p.proc.kill() } catch { /* already exited */ }
  const opts = p.launchOpts || {}
  exited.then(() => spawnPane({
    paneId: p.paneId, tabId: p.tabId, workspaceId: p.workspaceId, kind: p.kind, cwd: p.cwd,
    sessionId: p.sessionId, resume: opts.resume, fork: opts.fork, opening: opts.opening,
    model: null, effort: p.effort, access: p.access, dirs: p.dirs, account: p.account,
    env: p.env, continuedAt: p.continuedAt,
    modelFallbackTried: true, modelFallbackFrom: bad, left: p.left,
  })).then((back) => {
    save()
    try { modelFallbackFn?.(back, bad) } catch { /* listener error */ }
  }, (e) => {
    console.log(`${p.kind} (${p.paneId}) default-model retry failed: ${e.message}`)
    if (panes.get(p.paneId) === p) {
      panes.delete(p.paneId)
      tabs = tabs.filter((t) => t.tabId !== p.tabId || inUse(p.tabId))
      save()
    }
  })
  return true
}

// The terminal host for this server: the one already running, or a new one. Null means run
// terminals here (it couldn't start, or BRIDGE_PTY_HOST=0).
let opening = null
function hostLink() {
  if (link && !link.closed) return Promise.resolve(link)
  if (hostOff || Date.now() < retryAt) return Promise.resolve(null)
  // One at a time: agents started together share the one host.
  opening ||= (async () => {
    const l = await host.open({ keep: keepOn }).catch((e) => { console.log(`Terminal host: it failed (${failures.codesLine(failures.codes(e)) || 'no code'})`); return null })
    if (!l || l.busy) {
      if (l?.busy) console.log(`Another Bridge AI server is using the agents in ${DATA_SAID}; agents started here end with this server.`)
      retryAt = Date.now() + 60000
      return null
    }
    link = l
    link.onLost = () => { link = null; lost().catch((e) => console.log(`Terminal host: it failed (${failures.codesLine(failures.codes(e)) || 'no code'})`)) }
    link.onEnding = () => systemStopping('host')
    return link
  })().finally(() => { opening = null })
  return opening
}

// A new terminal: in the host when there is one, else in this process. ends: one that must be over when
// this server is, whatever Settings says (an agent on a model of this computer's, localgate.js): the
// host sees to it, or it runs in this process while an older version's host is still the one running.
async function openTerm(paneId, file, argv, opts, meta, { ends = false } = {}) {
  const l = await hostLink()
  if (l && (!ends || l.info.ends)) return { proc: await l.spawn(paneId, { file, args: argv, ...opts, meta, ...(ends ? { ends: true } : {}) }), remote: true }
  return { proc: pty.spawn(file, argv, { name: 'xterm-256color', ...opts }), remote: false }
}

// The pane's own copy of its screen (from the host's, when picking one up), fed by its terminal,
// and what happens when the terminal ends.
async function wire(p, from) {
  p.term = new Terminal({ cols: from?.cols || COLS, rows: from?.rows || ROWS, scrollback: SCROLLBACK, allowProposedApi: true })
  p.term.onTitleChange((t) => { p.title = t })
  // An agent that says its own status (agents.js status 'osc7501': Antigravity CLI): OSC 7501's
  // state=idle|working|done|blocked|error, the fields after it each key=value, split by ':'.
  if (adapter(p.kind).status === 'osc7501') {
    p.term.parser.registerOscHandler(7501, (data) => {
      const f = Object.fromEntries(String(data).split(':').map((x) => { const i = x.indexOf('='); return i < 0 ? [x, ''] : [x.slice(0, i), x.slice(i + 1)] }))
      // (What it's blocked on, when it says: "Approve plan" for a plan's review, its issue 1765.)
      if (f.state === 'error') p.failedAt = Date.now()
      else if (f.state === 'working') p.failedAt = 0
      if (['idle', 'working', 'done', 'blocked', 'error'].includes(f.state)) p.said = { state: f.state, at: Date.now(), plan: f.state === 'blocked' && /approve plan/i.test(String(data)) }
      return true
    })
  }
  if (p.kind !== 'shell' && p.kind !== 'chat') {
    p.term.parser.registerOscHandler(AGENT_EXIT_OSC, (data) => {
      const code = Number(String(data || '').trim())
      if (Number.isFinite(code) && code !== 0 && maybeRecoverBadModel(p, code)) return true
      p.exited = Date.now()
      lookGone(p)
      return true
    })
  }
  watchModes(p.term)
  if (from?.screen) await new Promise((r) => p.term.write(from.screen, r))
  p.got = 0
  p.proc.onData((d) => {
    p.got += d.length
    if (p.setupPending && d.includes(SETUP_DONE)) p.setupPending = false
    if (p.model && !p.modelFallbackTried && (p.bootOut?.length || 0) < 8192 && Date.now() - p.startedAt < 15_000) {
      p.bootOut = `${p.bootOut || ''}${plain(d)}`.slice(0, 8192)
    }
    p.term.write(d)
    p.lastOutput = Date.now()
    for (const c of p.clients) c.onData(d)
    activity?.()
  })
  p.proc.onExit(({ exitCode } = {}) => {
    activity?.()
    if (p.replacing) return
    if (maybeRecoverBadModel(p, exitCode)) return
    for (const c of p.clients) c.onExit?.()
    if (panes.get(p.paneId) !== p) return
    if (stopping) { p.ended = true; return } // the computer is shutting down: kept, to reopen
    panes.delete(p.paneId); tabs = tabs.filter((t) => t.tabId !== p.tabId || inUse(p.tabId)); save()
  })
  panes.set(p.paneId, p)
}

// A terminal still running in the host (Bridge AI quit, restarted or updated meanwhile): picked
// up as it is, the same program with its screen and scrollback. s: what's saved about it.
// Whether its conversation says it has worked (firstrun.js). since: since then.
function logged(kind, sessionId, cwd, since) {
  let f = null
  try { f = sessionId && locate(kind, sessionId, cwd) } catch { /* none */ }
  return worked(f, since)
}
async function adopt(t, s) {
  const { term: proc, screen, cols, rows } = await link.attach(t.id)
  proc.pid = t.pid
  const kind = s.kind || 'shell'
  const p = {
    paneId: t.id, tabId: s.tabId, workspaceId: s.workspaceId, kind, cwd: s.cwd, model: s.model || null, effort: s.effort || null, access: ['read', 'change', 'owner', 'edits'].includes(s.access) ? s.access : null, startedFull: s.access === 'full' || s.startedFull === true, dirs: (s.access === 'read' || s.access === 'change' || s.access === 'owner') && s.dirs?.length ? s.dirs : null, sessionId: s.sessionId || null, account: s.account || null, env: s.env || null, proc, remote: true, term: null, screenTools: s.screenTools === true, subagentTools: s.subagentTools === true, left: s.left || null, given: s.given === true,
    // (Past its first-run screens unless it was saved as still at them: one saved before that was
    // kept, or not in the saved layout, is taken to be past them, and shows its question as it is. So
    // is one whose conversation isn't known yet: Codex can have worked since, with nobody looking.)
    pastSetup: s.pastSetup !== false || !s.sessionId || logged(kind, s.sessionId, s.cwd),
    // (As it was: the next look at its screen says what came of it, so work that ended meanwhile is Done.)
    title: t.title || '', status: kind === 'shell' ? null : ['working', 'blocked', 'done'].includes(s.status) ? s.status : 'idle', seq: s.seq || 0, seen: s.seen !== false, setupPending: false,
    startedAt: t.startedAt || Date.now(), lastOutput: t.lastOutput || 0, lastInput: 0, clients: new Set(),
  }
  await wire(p, { screen, cols, rows })
  // Sized for a terminal app that was attached when the server stopped: back to the usual size.
  if (cols !== COLS || rows !== ROWS) { proc.resize(COLS, ROWS); p.term.resize(COLS, ROWS) }
  findSession(p)
  return p
}

// An agent that was in the middle of something when its terminal ended, now back in its
// conversation: index.js tells it to carry on (unless Settings › General says not to). Not twice in
// ten minutes, so work that keeps taking Bridge AI down isn't sent round in circles. why: update,
// reboot, restart (Bridge AI stopped) or host (its terminals stopped while it ran).
let onInterrupted = null
const interrupted = []
function carryOn(p, why) {
  if (!p?.reopened) return
  if (p.continuedAt && Date.now() - p.continuedAt < 10 * 60000) { console.log(`${p.paneId} was interrupted again within ten minutes; not telling it to carry on this time`); return }
  p.continuedAt = Date.now()
  save()
  if (onInterrupted) onInterrupted(p.paneId, why)
  else interrupted.push([p.paneId, why])
}
// The server asks once it's ready; the ones reopened before then are handed over at once.
export function whenInterrupted(fn) {
  onInterrupted = fn
  for (const [paneId, why] of interrupted.splice(0)) fn(paneId, why)
}

// The computer is shutting down or restarting (the desktop app heard it, or the terminal host was
// stopped from outside): the open agents, and which were mid-task, are saved now and kept as they
// are, so their terminals ending one by one don't take them off the list to reopen. Still here a
// minute later, it didn't shut down after all: what ended meanwhile starts again, as after a crash.
let frozen = null
export function systemStopping(why = 'system') {
  if (stopping) return
  for (const p of panes.values()) { try { statusOf(p) } catch { /* no screen yet */ } }
  stopping = true
  save()
  console.log(`The computer is shutting down (${why}); keeping ${panes.size} terminal(s) to reopen`)
  frozen = setTimeout(thaw, 60000)
  frozen.unref?.()
}
function thaw() {
  frozen = null
  stopping = false
  if (!link || link.closed) return lost().catch((e) => console.log(`Terminal host: it failed (${failures.codesLine(failures.codes(e)) || 'no code'})`))
  for (const p of [...panes.values()].filter((x) => x.ended)) {
    panes.delete(p.paneId)
    bringBack(p, 'host')
  }
  save()
}

// Start one again in its conversation. Closed meanwhile (reopening no longer has it), it isn't kept;
// moved to another space, it's there. One that can't start stays, saying why. So does one still not
// started after SLOW_MS (macOS asking about its folder with nobody there, say): it's back by itself
// if its terminal opens after all, unless Try Again has begun another start since.
const SLOW_MS = Number(process.env.BRIDGE_TEST_REOPEN_SLOW) || 90_000
async function bringBack(p, why, { slow = null } = {}) {
  const { paneId } = p
  failed.delete(paneId)
  reopening.set(paneId, p)
  const turn = p.turn = {}
  const still = () => p.turn === turn && (reopening.get(paneId) === p || failed.get(paneId) === p)
  // (Not a bot's own, which nobody sees in a tab: its next question starts it again.)
  const seen = !['read', 'change', 'owner'].includes(p.access)
  const late = seen && setTimeout(() => {
    if (!still()) return
    reopening.delete(paneId)
    failed.set(paneId, p)
    p.cantReopen = 'It\'s taking too long to open. If your computer is asking whether Bridge AI may use its folder, answer that first.'
    console.log(`${paneId} (${p.kind}) hasn't reopened after ${Math.round(SLOW_MS / 1000)} s`)
    save()
    activity?.()
    slow?.()
  }, SLOW_MS)
  late?.unref?.()
  try {
    const back = await spawnPane({ ...p, resume: true, wanted: still, unseen: unread(p), pastSetup: p.pastSetup !== false || logged(p.kind, p.sessionId, p.cwd) }) // (saved before that was kept: past them, as in adopt)
    if (!still()) { try { back.proc.kill() } catch { /* gone */ } if (panes.get(paneId) === back) panes.delete(paneId) } else {
      failed.delete(paneId)
      back.workspaceId = tabs.find((t) => t.tabId === p.tabId)?.workspaceId || back.workspaceId
      if (p.midTask) carryOn(back, why)
    }
  } catch (e) {
    if (still()) {
      if (panes.get(paneId) === p) panes.delete(paneId)
      if (seen) failed.set(paneId, p)
      // (In words of Bridge AI's own only: a system's are the log's.)
      p.cantReopen = adapter(p.kind).gone ? 'Its agent was taken out of your agents in Settings.' : e.code === 'spaceAccount' ? e.message : 'Its terminal didn\'t start.'
      console.log(`${paneId} (${p.kind}) couldn't be reopened: ${failures.codesLine(failures.codes(e)) || p.cantReopen}`)
    }
  }
  clearTimeout(late)
  if (still()) reopening.delete(paneId)
  if (!inUse(p.tabId)) { tabs = tabs.filter((t) => t.tabId !== p.tabId); prune() } // (it ended as it started)
  save()
  activity?.()
}
// Try Again, on one that couldn't be reopened.
export async function reopen(paneId) {
  const p = !panes.has(paneId) && failed.get(paneId)
  if (!p) throw new Error(reopening.has(paneId) ? 'It\'s being reopened already' : `No pane ${paneId}`)
  // (Said as soon as it's taking too long, though it's still being tried.)
  await new Promise((done, fail) => { bringBack(p, 'restart', { slow: done }).then(done, fail) })
  if (failed.has(paneId)) throw new Error(`It couldn't be reopened. ${p.cantReopen}`)
}
// They start one after another, so as not to have every CLI starting at once, but any held up (macOS
// asking about its folder) hold up the rest for NEXT_MS in all; from then on, each for AFTER_MS.
const NEXT_MS = 15000
const AFTER_MS = 1000
const AWAY_MS = 60 * 60 * 1000
const AHEAD_MS = Number(process.env.BRIDGE_SIGNIN_AHEAD_MS || 4000)
function inTurn() {
  const by = Date.now() + NEXT_MS
  return async (doing) => {
    let tm
    await Promise.race([doing, new Promise((r) => { tm = setTimeout(r, Math.max(AFTER_MS, by - Date.now())) })])
    clearTimeout(tm)
  }
}

// Bring back the last saved layout: terminals still running in the host just as they are, and
// the rest started again (after a reboot, say, or with Keep agents running off).
export async function restore({ keep = true } = {}) {
  keepOn = keep
  let s = {}
  try { s = JSON.parse(fs.readFileSync(STATE, 'utf8')) } catch { /* nothing saved yet */ }
  spaces = s.spaces || []
  tabs = s.tabs || []
  nextId = s.nextId || 1
  const saved = new Map((s.panes || []).map((p) => [p.paneId, p]))
  reopening = saved
  // (One saved before xAI's grok was told from the others: agents.js kindHere.)
  for (const p of saved.values()) if (p.kind === 'grok') p.kind = await kindHere(p.kind)
  const had = new Set(tabs)
  // Why the ones that have to start again ended: an update, the computer restarting, or Bridge AI
  // stopping (a crash, or quitting with Keep agents running off).
  const booted = Date.now() - os.uptime() * 1000
  const why = s.version && VERSION && s.version !== VERSION ? 'update' : s.at && s.at < booted ? 'reboot' : 'restart'
  const l = await hostLink()
  for (const t of l ? await l.list().catch(() => []) : []) {
    // Never hand out an id the host already uses.
    for (const n of String(t.id).match(/\d+/g) || []) nextId = Math.max(nextId, Number(n) + 1)
    const m = { ...(t.meta || {}), ...(saved.get(t.id) || {}) }
    if (t.exited) { saved.delete(t.id); continue } // it ended while Bridge AI was away, like any agent that exits
    const known = saved.has(t.id)
    // Started just before the last server stopped, so not in the saved layout: put its tab back.
    if (!m.workspaceId || !m.tabId) { m.workspaceId ||= `w${id()}`; m.tabId = `${m.workspaceId}:t${id()}` }
    if (!spaces.some((w) => w.id === m.workspaceId)) spaces.push({ id: m.workspaceId, label: String(m.space || 'Space').slice(0, 80) })
    if (!tabs.some((x) => x.tabId === m.tabId)) tabs.push({ tabId: m.tabId, workspaceId: m.workspaceId, label: String(m.tab || m.kind || 'shell').slice(0, 80) })
    try {
      const p = await adopt(t, m)
      if (known && !saved.has(t.id)) { try { p.proc.kill() } catch { /* gone */ } panes.delete(t.id) } // closed meanwhile
    } catch (e) {
      // Never leave one running that nobody can see.
      if (e.code !== 'gone') { console.log(`Couldn't pick up ${t.id} (${e.message}); stopping it`); l.send({ t: 'kill', id: t.id }) }
    }
    saved.delete(t.id)
  }
  // (Only the saved ones: a tab opened meanwhile has its agent on the way.)
  tabs = tabs.filter((t) => !had.has(t) || inUse(t.tabId))
  prune()
  const turn = inTurn()
  // After hours away their saved sign-ins have run out, and every agent on an account would renew the
  // one they share at once as it starts, which can leave some signed out. So the first on each goes
  // ahead alone for a moment, and the rest of them find it renewed.
  const list = [...saved.values()]
  const long = !!s.at && Date.now() - s.at > AWAY_MS
  const first = new Set(), later = []
  for (const p of list) {
    const on = long && accounts.supports(p.kind) ? p.account || `${p.kind}-default` : null
    if (on && first.has(on)) { later.push(p); continue }
    if (on) first.add(on)
    if (saved.get(p.paneId) === p) await turn(bringBack(p, why)) // (else closed meanwhile)
  }
  if (later.length) await new Promise((r) => setTimeout(r, AHEAD_MS))
  for (const p of later) if (saved.get(p.paneId) === p) await turn(bringBack(p, why))
  save()
}

// The connection to the host dropped while running: the host crashed or was stopped (its
// terminals with it), or it let go of a server that stopped reading. Pick up what's still
// running, and start the rest again, resuming their sessions.
async function lost() {
  // Nothing runs in these until they're back: shown as reopening, and nothing goes to them.
  if (!stopping) for (const p of panes.values()) if (p.remote) p.ended = true
  // A beat first: when everything is being stopped at once (an update on Windows stops every
  // "Bridge AI" process), this server is next, and mustn't start a new host meanwhile.
  await new Promise((r) => setTimeout(r, 1000))
  if (stopping) return
  const now = Date.now()
  losses.push(now)
  while (now - losses[0] > 120000) losses.shift()
  if (losses.length >= 3) { hostOff = true; console.log('The terminal host keeps stopping; terminals run in the server until it restarts') }
  const mine = [...panes.values()].filter((p) => p.remote)
  console.log(`Lost the terminal host; picking up ${mine.length} terminal(s) again`)
  const l = await hostLink()
  const live = new Map((l ? await l.list().catch(() => []) : []).map((t) => [t.id, t]))
  const had = new Set(tabs)
  for (const p of mine) p.ended = true
  const turn = inTurn()
  for (const p of mine) {
    if (panes.get(p.paneId) !== p) continue
    for (const c of p.clients) c.onExit?.()
    const t = live.get(p.paneId)
    try {
      if (t && !t.exited) await adopt(t, p)
      else {
        panes.delete(p.paneId)
        if (!t) await turn(bringBack(p, 'host'))
      }
    } catch { if (panes.get(p.paneId) === p) panes.delete(p.paneId) }
  }
  tabs = tabs.filter((t) => !had.has(t) || inUse(t.tabId))
  prune()
  save()
}

// The smallest terminal that shows an agent's working line with its box under it (screenText reads 14).
const SHOWS_ROWS = 14
const SHOWS_COLS = 40
// The last `lines` non-blank lines on screen (full-screen apps often leave the bottom empty).
function screenText(p, lines = 14) {
  const buf = p.term.buffer.active
  const out = []
  for (let y = buf.baseY; y < buf.baseY + p.term.rows; y++) out.push(buf.getLine(y)?.translateToString(true) ?? '')
  return out.filter((l) => l.trim()).slice(-lines).join('\n')
}

// The same screen with its colours, as read gives it (its input box is told from your messages by them).
function screenAnsi(p) {
  const buf = p.term.buffer.active
  const cell = buf.getNullCell()
  const out = []
  for (let y = buf.baseY; y < buf.baseY + p.term.rows; y++) out.push(lineAnsi(buf.getLine(y), p.term.cols, cell))
  return out.join('\n')
}

// The whole screen, a string per row.
function screenRows(p) {
  const buf = p.term.buffer.active
  const out = []
  for (let y = buf.baseY; y < buf.baseY + p.term.rows; y++) out.push(buf.getLine(y)?.translateToString(true) ?? '')
  return out
}

// working / blocked / done / idle, from what's on screen and how recently it changed. A new
// agent's first-run screens (its look, sign-in, trusting the folder) count as needing you, and say
// which one it is (p.setup), until it has done some work.
// An agent's program over, its terminal left at a login shell (spawn.js shellCommand): what's typed
// there would run as a command. It's gone when its terminal says so (AGENT_EXIT_OSC) and the shell is
// what's in front since (you can start it again there by hand), or when the shell has nothing running
// in it at all (it ended while this server was away). On Windows, once its terminal has said so.
const ps = (args) => new Promise((resolve) => execFile('/bin/ps', args, { timeout: 3000 }, (err, out) => resolve(err ? null : String(out))))
async function lookGone(p) {
  const pid = p.proc?.pid
  p.goneAt = Date.now()
  if (p.kind === 'shell' || p.kind === 'chat') return false
  let gone = !!p.exited
  if (process.platform !== 'win32' && pid && (p.exited || Date.now() - p.startedAt > 20000)) {
    const out = await ps(['-A', '-o', 'pid=,ppid=,pgid=,tpgid=,comm='])
    const rows = (out || '').split('\n').map((l) => l.trim().split(/\s+/)).map((c) => [...c.slice(0, 4).map(Number), c.slice(4).join(' ')])
    const own = rows.find((r) => r[0] === pid)
    // (A shell with nothing in it: a bot's session runs its agent with no shell around it, so there
    // the terminal's own program is the agent, however few programs it has started.)
    const shell = !!own && ['sh', path.basename(userShell())].includes(path.basename(own[4].replace(/^-/, '')))
    if (own) gone = shell && (!rows.some((r) => r[1] === pid) || (!!p.exited && own[2] === own[3]))
    else if (out) gone = false // (not read: as its terminal said)
  }
  if (gone !== !!p.gone) { p.gone = gone; p.seq++; activity?.() }
  return gone
}
export const agentGone = async (paneId) => { const p = panes.get(paneId); return p ? lookGone(p) : false }

// Whether an agent's own program is up, looked at now, for a message about to be typed where nothing
// shows whether it'd be taken: 'gone', 'starting' (its login shell isn't at it yet, a setup command
// runs first, or it's a moment old and could end as it starts), or 'up'. As the terminal's own
// process says: sh running the agent (spawn.js LAUNCH), with the agent under it.
export async function agentUp(paneId) {
  const p = need(paneId)
  if (p.kind === 'shell' || p.kind === 'chat') return 'up'
  if (await lookGone(p)) return 'gone'
  const age = Date.now() - p.startedAt
  if (age < 3000 || (p.setupPending && age < 15 * 60000)) return 'starting'
  // (Its box not drawn yet, where its screen says so: agents.js drawn. For half a minute at most.)
  const { drawn } = adapter(p.kind)
  if (drawn && !p.drawn && age < 30_000 && !(p.drawn = drawn.test(screenText(p)))) return 'starting'
  const pid = p.proc?.pid
  if (process.platform === 'win32' || !pid) return 'up'
  const [own, all] = await Promise.all([ps(['-ww', '-o', 'args=', '-p', String(pid)]), ps(['-A', '-o', 'ppid='])])
  if (p.exited) return (await lookGone(p)) ? 'gone' : 'up'
  if (own == null || all == null || !own.includes('BRIDGE_RUN')) return 'up' // (not read, or no shell around it)
  return /^\S*sh -c eval /.test(own.trim()) && all.split('\n').some((l) => Number(l) === pid) ? 'up' : 'starting'
}

function statusOf(p) {
  if (p.kind === 'shell') return null
  if (p.ended && !stopping) return 'unknown'
  if ((p.exited || p.gone) && Date.now() - (p.goneAt || 0) > 3000) lookGone(p)
  if (p.gone) {
    const was = p.midTask || p.status !== 'idle'
    if (!stopping) p.midTask = false
    p.setup = null
    if (p.status !== 'idle') { p.status = 'idle'; p.seq++ }
    if (was && !stopping) save()
    return 'idle'
  }
  const a = adapter(p.kind)
  const tail = screenText(p)
  // (One whose working line is right over its box reads only its last lines for it, so what it
  // printed above, a permission prompt answered, doesn't keep it "working": agents.js busyLines.)
  const busy = !!a.busy?.test(a.busyLines ? tail.split('\n').slice(-a.busyLines).join('\n') : tail)
  // (What it asks you is the last thing on its screen while it asks, including subagent approval
  // banners like Antigravity's ctrl+k even when the main turn's OSC 7501 state is still working.)
  // (Antigravity CLI's questions and prompts, read as its card reads them, at the foot of its
  // screen: agents.js prompt. Its other words saying "approve" don't count once it says it's done.)
  const prompt = a.prompt === 'screen' && !!p.term && promptUp(screenRows(p).join('\n'))
  // (One whose box Bridge AI reads, or that's read as its card is, as before; any other as asking.js
  // reads it, which is also what a message about to be typed in goes by: promptsafe.js.)
  const read = readsBox(p.kind) || a.prompt === 'screen'
  // (Antigravity CLI's box up with nothing asked: words over it are its reply's, but for a banner's keys.)
  const free = a.prompt === 'screen' && !!p.term && !prompt && boxFree(p.kind, screenRows(p).join('\n'))
  const waits = !read && !!p.term && asking(p.kind, a.dialog ? screenRows(p).join('\n') : tail, leftText(p.paneId))
  const asks = prompt || (!read ? waits && !!a.asks : !!(free ? a.banner : a.asks)?.test(tail.split('\n').slice(-6).join('\n')) && !(a.prompt === 'screen' && (p.said?.state === 'done' || p.said?.state === 'idle')))
  // Not gated on busy: the trust screen itself says "Esc to cancel".
  let setup = knows(p.kind) ? firstRun(p.kind, screenRows(p)) : null
  // (With a message in its conversation already: it has worked, though nobody looked while it did. In
  // an earlier conversation, or a copy of one: a message since it started.)
  if (setup && !p.pastSetup && logged(p.kind, p.sessionId, p.cwd, p.reopened || p.launchOpts?.resume || p.launchOpts?.fork ? p.startedAt : 0)) p.pastSetup = true
  // (Signing in can come up again later, and is never answered by itself. The others can't.)
  if (setup && p.pastSetup && setup.step !== 'login' && setup.step !== 'browser') setup = null
  const key = setup ? `${setup.step} ${setup.url || ''} ${setup.code || ''}` : null
  if (key !== (p.setupKey ?? null)) { p.setupKey = key; p.seq++ }
  // Usage stats: an agent that started at its sign-in screen, once.
  if (setup?.step === 'login' && !p.pastSetup && !p.signInCounted) { p.signInCounted = true; failures.failed('fail.agent.signIn', `${adapter(p.kind).label} started at its sign-in screen`) }
  p.setup = setup // its keys follow the pointer, if you move it in the terminal
  let s = 'idle'
  let past = false // its first work: past its first-run screens for good, kept over a restart
  // What it says itself (OSC 7501), past its first-run screens: working, waiting on you, or done.
  let said = !setup && p.said?.state
  // (Antigravity CLI says it's blocked on "Approve plan" after a turn that wrote a plan or a task
  // list, with nothing to approve, and again each time it's resumed: its issue 1765. Started not to
  // stop for a plan's review, it never is: done, unless its screen asks something.)
  // Only that exact shape: its idle box at the foot of its screen, and no question or prompt on it.
  if (said === 'blocked' && p.said.plan && p.planReviewOff && !asks && !ASKING.test(tail) && idleFoot(screenRows(p).join('\n'))) said = 'done'
  // (Otherwise it's shown as it says, and takes a message meanwhile: promptsafe.js atQuestion.)
  p.takes = said === 'blocked' && !!p.said.plan && !asks && free
  if (setup || asks || (said ? said === 'blocked' : read ? ASKING.test(tail) && !free && !boxUp(p.kind, screenAnsi(p)) : waits)) s = 'blocked'
  else if (said ? said === 'working' : busy) { s = 'working'; if (!p.pastSetup) { p.pastSetup = true; past = true } }
  // No busy indicator to read: fall back to "output is streaming that you didn't type".
  else if (a.busyFromOutput && Date.now() - p.lastOutput < 1200 && Date.now() - p.lastInput > 1500 && Date.now() - p.startedAt > 4000) s = 'working'
  // In the middle of something (working, or waiting on you mid-turn): kept, for carryOn after a crash.
  const mid = s === 'working' || (s === 'blocked' && !setup)
  let moved = past
  if (mid !== !!p.midTask && !stopping) { p.midTask = mid; moved = true } // stopping: as it was, not as it ends
  if (s === 'working' && p.status !== 'working') p.seen = false
  if (s === 'idle' && !p.seen && (p.status === 'working' || p.status === 'done')) s = 'done'
  // (Its finished work seen isn't news of it: the same wait, over. So its counter stays: seq.)
  if (s !== p.status) { if (!(p.status === 'done' && s === 'idle')) p.seq++; p.status = s; moved = true }
  if (moved && !stopping) save()
  return s
}

// Each terminal's own process and the folder it started in: what a dev server must have been
// started by to be shown on your other devices (servers.js ownedBy).
// Heard as any terminal prints or ends (index.js: the agents are looked at soon, when nobody's
// watching and they're looked at seldom). Called for each piece of output: it must cost nothing.
let activity = null
export const onActivity = (fn) => { activity = fn }
export const processes = () => [...panes.values()].filter((p) => p.proc?.pid).map((p) => ({ pid: p.proc.pid, cwd: p.cwd }))
// A pane's process (a bot's session's agent, started as it is: its commands are below it).
export const pidOf = (paneId) => panes.get(paneId)?.proc?.pid || null
// What a pane was started with besides (a chief of staff thread's id), and how much it may do
// without asking (edits, full), for starting it again so.
export const envOf = (paneId) => (panes.get(paneId) || waitingOf(paneId))?.env || null
export const accessOf = (paneId) => { const p = panes.get(paneId) || waitingOf(paneId); return p?.access || (p?.startedFull ? 'full' : null) }

export async function fleet() {
  const order = (wsId) => spaces.findIndex((w) => w.id === wsId)
  const live = [...panes.values()]
  const wsLabel = (wsId) => spaces.find((w) => w.id === wsId)?.label || wsId
  const tabOf = (tabId) => tabs.find((t) => t.tabId === tabId)
  const agents = live.filter((p) => p.kind !== 'shell').map((p) => {
    if (!p.sessionId) tryDiscover(p)
    return {
      paneId: p.paneId, tabId: p.tabId, workspaceId: p.workspaceId,
      workspace: wsLabel(p.workspaceId), tab: tabOf(p.tabId)?.label || '',
      kind: p.kind, status: statusOf(p), title: p.title, cwd: p.cwd, account: accounts.labelOf(p.account), accountId: p.account, accountSure: !!p.account,
      sessionId: p.sessionId, model: p.model, effort: p.effort || null, focused: false, seq: p.seq, ...(p.modelSeen ? { modelSeen: p.modelSeen } : {}),
      // (How much it may do, as it was started: a bot's session is looked at before a turn is typed in.)
      access: p.access === 'read' || p.access === 'change' || p.access === 'owner' ? p.access : null,
      // (Started with Full Access, so it asks before nothing: a meeting's action item waits for your OK
      // before it goes to it, meetitems.js. Picked up from the host still running so, it still is.)
      free: p.access === 'full' || p.startedFull === true,
      // (Started with its screen tools, for @screen: screentools.js.)
      ...(p.screenTools ? { screenTools: true } : {}),
      ...(p.subagentTools ? { subagentTools: true } : {}),
      ...(p.modelFallback ? { modelFallback: p.modelFallback } : {}),
      ...(p.ended && !stopping ? { reopening: true } : {}),
      ...(p.gone ? { gone: true } : {}), // its program ended: Chat says so, with Restart
      // (Its terminal too small to show whether it's at work, and nothing but its screen says: a phone's
      // with its keyboard up, say. Not over by that, agentmemory.js.)
      ...((p.term.rows < SHOWS_ROWS || p.term.cols < SHOWS_COLS) && !p.said ? { short: true } : {}),
      ...(p.takes ? { takes: true } : {}),
      setup: p.setup?.step || null, setupUrl: p.setup?.url || null, setupKeys: p.setup?.keys || null, setupCode: p.setup?.code || null,
    }
  })
  // Not back yet, or not able to be (above): nobody's agent has gone while they are, so each is here
  // as it was, neither idle nor at work, and nothing is sent to it till it's back.
  const away = waiting()
  const how = (p) => (failed.has(p.paneId) ? { cantReopen: p.cantReopen } : { reopening: true })
  for (const p of away) {
    if (p.kind === 'shell') continue
    agents.push({
      paneId: p.paneId, tabId: p.tabId, workspaceId: p.workspaceId, workspace: wsLabel(p.workspaceId), tab: tabOf(p.tabId)?.label || '',
      kind: p.kind, status: 'unknown', title: p.title || '', cwd: p.cwd, account: accounts.labelOf(p.account), accountId: p.account || null, accountSure: false,
      sessionId: p.sessionId || null, model: p.model || null, effort: p.effort || null, focused: false, seq: 0,
      access: p.access === 'read' || p.access === 'change' || p.access === 'owner' ? p.access : null, free: p.access === 'full',
      ...how(p), setup: null, setupUrl: null, setupKeys: null, setupCode: null,
    })
  }
  const box = { x: 0, y: 0, width: COLS, height: ROWS }
  const tabList = tabs.map((t) => ({
    tabId: t.tabId, workspaceId: t.workspaceId, workspace: wsLabel(t.workspaceId), label: t.label,
    number: tabs.filter((x) => x.workspaceId === t.workspaceId).indexOf(t) + 1,
    area: { x: 0, y: 0, width: live.find((p) => p.tabId === t.tabId)?.term.cols || COLS, height: live.find((p) => p.tabId === t.tabId)?.term.rows || ROWS }, zoomed: false,
    panes: live.filter((p) => p.tabId === t.tabId).map((p) => ({ paneId: p.paneId, agent: p.kind !== 'shell', cwd: p.cwd, title: p.title, rect: { x: 0, y: 0, width: p.term.cols, height: p.term.rows }, ...(p.ended && !stopping ? { reopening: true } : {}) }))
      .concat(away.filter((p) => p.tabId === t.tabId).map((p) => ({ paneId: p.paneId, agent: p.kind !== 'shell', cwd: p.cwd, title: '', rect: box, ...how(p) }))),
  })).sort((a, b) => order(a.workspaceId) - order(b.workspaceId))
  const workspaces = spaces.map((w) => {
    const st = agents.filter((a) => a.workspaceId === w.id).map((a) => a.status)
    return { id: w.id, label: w.label, status: ['blocked', 'working', 'done', 'idle'].find((s) => st.includes(s)) || 'idle' }
  })
  const paneList = live.map((p) => ({
    paneId: p.paneId, workspaceId: p.workspaceId, tabId: p.tabId, workspace: wsLabel(p.workspaceId), number: order(p.workspaceId) + 1,
    tab: tabOf(p.tabId)?.label || '', agent: p.kind === 'shell' ? null : p.kind, status: p.kind === 'shell' ? null : p.status,
    title: p.title, cwd: p.cwd, cols: p.term.cols, rows: p.term.rows,
  })).concat(away.map((p) => ({
    paneId: p.paneId, workspaceId: p.workspaceId, tabId: p.tabId, workspace: wsLabel(p.workspaceId), number: order(p.workspaceId) + 1,
    tab: tabOf(p.tabId)?.label || '', agent: p.kind === 'shell' ? null : p.kind, status: p.kind === 'shell' ? null : 'unknown', title: '', cwd: p.cwd, cols: COLS, rows: ROWS, ...how(p),
  })))
  return { agents, tabs: tabList, workspaces, panes: paneList }
}

export const NOT_BACK = 'It couldn\'t be reopened after Bridge AI restarted. Choose Try Again in its chat first.'
const need = (paneId) => {
  const p = panes.get(paneId)
  const w = p ? p.ended && !stopping : waitingOf(paneId)
  if (w) throw Object.assign(new Error(failed.has(paneId) ? NOT_BACK : 'Bridge AI is still reopening it. Try again in a moment.'), { code: 'reopening' })
  if (!p) throw new Error(`No pane ${paneId}`)
  return p
}

export async function read(paneId, lines = 300) {
  const p = need(paneId)
  await new Promise((r) => p.term.write('', r)) // let pending output land first
  return shown(p, lines)
}
// The same, and how much its program had printed by then (got): what an Enter pressed on it goes by (press).
export async function look(paneId, lines = 60) {
  const p = need(paneId)
  const got = p.got
  await new Promise((r) => p.term.write('', r))
  return { screen: shown(p, lines), got }
}
// Enter on what was just looked at: only while that's still all its program has printed, as the terminal
// host sees it, so a question drawn since isn't answered by it. False: something came, look again. (A host
// from an older version can't tell, nor a terminal this server runs itself: as far as has come here.)
export async function press(paneId, got) {
  const p = need(paneId), at = Date.now()
  let went = await p.proc.press?.('\r', got).catch((e) => { if (e.code === 'gone') return false; throw e }) // (over: said as it's looked at again)
  if (went == null) {
    for (let i = 0; i < 2; i++) await new Promise((r) => setImmediate(r))
    went = p.got === got
    if (went) p.proc.write('\r')
  }
  if (went) wrote(p, '\r', at)
  return went
}
function shown(p, lines) {
  // The active screen: the alternate one for full-screen apps (their history lives in the app).
  const buf = p.term.buffer.active
  const end = buf.baseY + p.term.rows
  const cell = buf.getNullCell()
  // (Counted from the last row with something on it, no further than the screen's top: a program that has
  // just started draws at the top of its terminal, where its box, or a question, was above the last rows.)
  let from = end - lines
  if (from > buf.baseY) {
    let last = end - 1
    while (last > buf.baseY && !buf.getLine(last)?.translateToString(true).trim()) last--
    from = Math.max(buf.baseY, Math.min(from, last + 1 - lines))
  }
  const out = []
  for (let y = Math.max(0, from); y < end; y++) out.push(lineAnsi(buf.getLine(y), p.term.cols, cell))
  return out.join('\r\n') // CRLF, like herdr: the browser's mirror writes it straight into a terminal
}
// Whether it shows a full-screen app (the alternate screen), and whether that takes the mouse: then
// its history is inside it (Claude Code's fullscreen view), and the mirror's wheel goes to it.
export function modes(paneId) {
  const p = need(paneId)
  return { alt: p.term.buffer.active.type === 'alternate', mouse: p.term.modes.mouseTrackingMode !== 'none' }
}

// Key names as the UI sends them, to the bytes a terminal expects.
const CSI = '\x1b['
const NAMED = {
  enter: '\r', esc: '\x1b', tab: '\t', 'shift+tab': `${CSI}Z`, backspace: '\x7f', space: ' ',
  up: `${CSI}A`, down: `${CSI}B`, right: `${CSI}C`, left: `${CSI}D`, home: `${CSI}H`, end: `${CSI}F`,
  pageup: `${CSI}5~`, pagedown: `${CSI}6~`, delete: `${CSI}3~`, 'shift+enter': '\x1b\r', 'alt+enter': '\x1b\r',
  'ctrl+left': `${CSI}1;5D`, 'ctrl+right': `${CSI}1;5C`, 'shift+up': `${CSI}1;2A`, 'shift+down': `${CSI}1;2B`, 'shift+left': `${CSI}1;2D`, 'shift+right': `${CSI}1;2C`,
}
function keyBytes(k) {
  if (NAMED[k]) return NAMED[k]
  let m = k.match(/^ctrl\+([a-z])$/)
  if (m) return String.fromCharCode(m[1].charCodeAt(0) - 96)
  if (k === 'ctrl+[') return '\x1b'
  if (k === 'ctrl+]') return '\x1d'
  m = k.match(/^alt\+(.)$/)
  if (m) return `\x1b${m[1]}`
  m = k.match(/^f(\d{1,2})$/)
  if (m) return ['', '\x1bOP', '\x1bOQ', '\x1bOR', '\x1bOS', `${CSI}15~`, `${CSI}17~`, `${CSI}18~`, `${CSI}19~`, `${CSI}20~`, `${CSI}21~`, `${CSI}23~`, `${CSI}24~`][Number(m[1])] || ''
  return k.length === 1 ? k : ''
}
// Something typed in with Enter (a message, an answer, a key in its terminal; not a paste, nor a new
// line in the box): told to onSubmit's listener (a grant of the screen ends with it: screenuse.js).
let submitted = () => {}
export const onSubmit = (fn) => { submitted = fn }
// (Enter is a \r outside a bracketed paste, and not Alt+Enter, a new line in the box. A paste left
// open goes on to the next write, so a \r in what's pasted counts too: more often a submit than not.)
const PASTED = /\x1b\[200~[\s\S]*?\x1b\[201~/g
export const submits = (data) => String(data).replace(PASTED, '').replace(/\x1b\r/g, '').includes('\r')
const write = (p, data) => { p.proc.write(data); wrote(p, data) }
const wrote = (p, data, at = Date.now()) => {
  p.lastInput = at
  p.seen = true
  if (submits(data)) {
    p.submittedAt = at
    if (['claude', 'codex', 'agy'].includes(p.kind)) finder.typed?.(p.paneId)
    if (!p.sessionId) findSoon(p)
    try { submitted(p.paneId) } catch { /* only told */ }
  }
}
// When something was last typed in with Enter, from Bridge AI or in its terminal (ms; 0 for never):
// for saying when an agent's log should be there by (index.js chatOf).
export const submittedAt = (paneId) => panes.get(paneId)?.submittedAt || 0
// bracketed: as one bracketed paste even when the app hasn't asked for that (yet); not on Windows,
// where the console turns what's typed into key presses before the app reads it.
// (The paste's own start and end taken out of what's pasted, so it can't end the paste early and
// type the rest as keys: Enter, say.)
export const pasteBytes = (t, bracketed) => { const s = String(t).replace(/\x1b\[20[01]~/g, ''); return bracketed ? `\x1b[200~${s}\x1b[201~` : s }
const paste = (p, t, bracketed = false) => write(p, pasteBytes(t, (bracketed && !IS_WIN) || p.term.modes.bracketedPasteMode))

// In order per pane, so fast typing never arrives shuffled.
export async function input(paneId, steps) {
  const p = need(paneId)
  for (const st of steps || []) {
    if (typeof st?.text === 'string' && st.text) (st.text.length > 1 || st.paste === true ? paste(p, st.text.slice(0, 20000)) : write(p, st.text))
    else if (Array.isArray(st?.keys)) {
      for (const k of st.keys) {
        // The wheel, from the mirror of an app that takes the mouse (modes): its own history scrolls.
        if (k === 'wheelup' || k === 'wheeldown') { const b = wheelBytes(p.term, k === 'wheelup'); if (b) write(p, b) } else write(p, keyBytes(String(k)))
      }
    }
  }
}
export const keys = (paneId, k) => input(paneId, [{ keys: k }])
export const paneKeys = keys
export const text = (paneId, t) => input(paneId, [{ text: t }])
// Whether what's typed there goes in as one paste, by the modes its program has on.
export const pastes = (paneId) => !!panes.get(paneId)?.term?.modes.bracketedPasteMode
// A message: pasted, then Enter. how: its agent's submit (agents.js), the wait before Enter and
// whether it's always bracketed; enter: false types it only (promptsafe.js presses Enter once it
// sees it in the box).
export async function prompt(paneId, t, { enterAfter = 120, bracketed = false, enter = true } = {}) {
  const p = need(paneId)
  paste(p, t, bracketed)
  if (!enter) return { ok: true, entered: false }
  await new Promise((r) => setTimeout(r, enterAfter))
  write(p, '\r')
  return { ok: true, entered: true }
}
export async function focusAgent(paneId) { need(paneId).seen = true }
// Its finished work read, in Bridge AI: no longer Done, now and after a restart.
export async function sawAgent(paneId) {
  const p = need(paneId)
  if (p.seen) return
  p.seen = true
  statusOf(p)
  save()
}
// And not read after all (Undo): Done again, if it's done nothing since (seq: that finish).
export async function unsawAgent(paneId, seq) {
  const p = need(paneId)
  if (!p.seen || p.status !== 'idle' || p.seq !== seq) return
  Object.assign(p, { seen: false, status: 'done' })
  save()
}
// The agent now continues in another session (Codex after an edit): resume that one from here on. null:
// the one it had isn't its. since: when that conversation began, if it isn't the one before going on (ms).
export async function setSession(paneId, sessionId, { since = null } = {}) {
  const p = need(paneId)
  if (since && p.sessionId !== sessionId) p.left = { id: p.sessionId || p.left?.id || null, at: since }
  Object.assign(p, { sessionId, given: false })
  p.seq++
  save()
}
// It began a new conversation in its terminal at `at` (/clear, /new), whose log isn't known yet: the
// one before isn't its any more, for Chat or for a restart to resume.
export async function leave(paneId, at) {
  const p = need(paneId)
  p.left = { id: p.sessionId || p.left?.id || null, at }
  Object.assign(p, { sessionId: null, given: false })
  p.seq++
  save()
}
// What tells its conversation from another's: when it started, the one it left and when, when Enter
// was last pressed in it, and whether its session is one Bridge AI gave it as it started.
export const whence = (paneId) => { const p = panes.get(paneId); return p ? { startedAt: p.startedAt, left: p.left || null, submittedAt: p.submittedAt || 0, given: !!p.given } : waitingOf(paneId) ? { unknown: true, left: waitingOf(paneId).left || null, given: true } : null }
// When its last turn ended in an error, by its own word (OSC 7501), and nothing since: ms, or 0.
export const failedAt = (paneId) => panes.get(paneId)?.failedAt || 0
// It switched model (from the message box): reopen it on that one after a restart (null: its default).
export async function setModel(paneId, model) { need(paneId).model = model || null; save() }
// How hard it thinks now (changed while it runs: models.js), so a restart starts it the same.
export async function setEffort(paneId, effort) { need(paneId).effort = effort || null; save() }
// What it's on as last read from it (its model and level: models.js follow), in the fleet, so a page
// shows a change made in its terminal as it comes, without asking every few seconds. Not kept.
export async function setModelSeen(paneId, seen) { const p = panes.get(paneId); if (p) p.modelSeen = seen || null }
export async function focusTab() {}

function renameIn(list, key, idv, label) {
  if (!label) throw new Error('Name can\'t be empty')
  const it = list.find((x) => x[key] === idv)
  if (!it) throw new Error('Not found')
  it.label = label.slice(0, 80)
  save()
}
// The accounts a terminal was opened with, by agent (its space's then), or null.
export const terminalOn = (paneId) => panes.get(paneId)?.terminal || null
export const renameTab = (tabId, label) => renameIn(tabs, 'tabId', tabId, label)
export const renameWorkspace = (wsId, label) => renameIn(spaces, 'id', wsId, label)
export async function closeTab(tabId) {
  for (const p of [...panes.values()]) if (p.tabId === tabId) { try { p.proc.kill() } catch { /* gone */ } panes.delete(p.paneId) }
  for (const m of [reopening, failed]) for (const p of [...m.values()]) if (p.tabId === tabId) m.delete(p.paneId)
  tabs = tabs.filter((t) => t.tabId !== tabId)
  prune()
  save()
}
export async function closeWorkspace(wsId) {
  for (const t of tabs.filter((x) => x.workspaceId === wsId)) await closeTab(t.tabId)
  spaces = spaces.filter((w) => w.id !== wsId)
  save()
}
const moveIn = (list, pred, index) => {
  const from = list.findIndex(pred)
  if (from < 0) throw new Error('Not found')
  const [it] = list.splice(from, 1)
  list.splice(Math.min(from < index ? index - 1 : index, list.length), 0, it)
  save()
}
export async function moveWorkspace(wsId, index) { moveIn(spaces, (w) => w.id === wsId, index) }
// A new, empty space; agents are started in it or dragged into it.
export async function createSpace({ label }) {
  const ws = { id: `w${id()}`, label: String(label || 'Space').slice(0, 80), fresh: true }
  spaces.push(ws)
  save()
  return { workspaceId: ws.id }
}

// Move a tab (and everything in it) to another space, or to a new one (newSpace: its name), at
// `index` among that space's tabs (default: last). The terminals keep running. Returns the moved
// panes' ids, old -> new (unchanged here; herdr gives them new ones).
export async function moveTabToSpace(tabId, { workspaceId, newSpace, index } = {}) {
  const t = tabs.find((x) => x.tabId === tabId)
  if (!t) throw new Error('Not found')
  let ws = newSpace ? null : spaces.find((w) => w.id === workspaceId)
  if (!ws && !newSpace) throw new Error('No such space')
  if (!ws) { ws = { id: `w${id()}`, label: String(newSpace).slice(0, 80) }; spaces.push(ws) }
  delete ws.fresh
  const moved = {}
  for (const p of waiting()) if (p.tabId === tabId) { p.workspaceId = ws.id; moved[p.paneId] = p.paneId }
  for (const p of panes.values()) if (p.tabId === tabId) { p.workspaceId = ws.id; moved[p.paneId] = p.paneId }
  tabs = tabs.filter((x) => x !== t)
  t.workspaceId = ws.id
  const peers = tabs.filter((x) => x.workspaceId === ws.id)
  peers.splice(Number.isInteger(index) ? Math.min(Math.max(index, 0), peers.length) : peers.length, 0, t)
  tabs = [...tabs.filter((x) => x.workspaceId !== ws.id), ...peers]
  prune()
  save()
  return { workspaceId: ws.id, tabId, moved }
}

export async function moveTab(tabId, index) {
  const t = tabs.find((x) => x.tabId === tabId)
  if (!t) throw new Error('Not found')
  const peers = tabs.filter((x) => x.workspaceId === t.workspaceId)
  moveIn(peers, (x) => x.tabId === tabId, index)
  tabs = [...tabs.filter((x) => x.workspaceId !== t.workspaceId), ...peers]
  save()
}

// resume: a session id to open again; fork: a session id to copy into a new conversation.
// setup: { command, cwd } run in the terminal before the agent starts (a new worktree's `npm install`).
export async function launch({ kind = 'claude', cwd, label, workspaceId, newSpace, prompt: opening, model, effort, access, dirs, account, resume, fork, setup, env, server, subagentModels }) {
  const space = String(newSpace || '').trim()
  let ws = !space && workspaceId ? spaces.find((w) => w.id === workspaceId) : null
  if (!ws) { ws = { id: `w${id()}`, label: (space || label || 'Space').slice(0, 80) }; spaces.push(ws) }
  delete ws.fresh
  const tab = { tabId: `${ws.id}:t${id()}`, workspaceId: ws.id, label: (label || kind).slice(0, 80) }
  tabs.push(tab)
  const paneId = `${ws.id}:p${id()}`
  try {
    const p = await spawnPane({ paneId, tabId: tab.tabId, workspaceId: ws.id, kind, cwd, opening, model, effort, access, dirs, account, sessionId: resume || undefined, resume: !!resume, fork, setup, env, server, subagentModels })
    // (Its first message: a person's when a person's request started it, else Bridge AI's: origin.js.)
    if (opening) origin.submitted(paneId, origin.current(), { paneId, kind, cwd })
    // Its conversation's id, where Bridge AI gives it one (a bot's answer traces it, frontdesk.js).
    return { paneId, ...(p?.sessionId ? { sessionId: p.sessionId } : {}) }
  } catch (e) {
    // Don't leave an empty tab (or space) behind.
    tabs = tabs.filter((t) => t !== tab)
    prune()
    save()
    // (Why, in the terminal's own words, is the log's: failures.js.)
    throw failures.tag(Object.assign(new Error(`Couldn't start ${adapter(kind).label || kind}${e?.message && !rawIn(e.message) ? `: ${e.message}` : '. Try again; if it keeps happening, quit Bridge AI and open it again.'}`), { detail: e?.message }), 'fail.agent.start')
  }
  return { paneId }
}

export const theme = () => ({})

// ---------- Terminal clients (`bridge-ai attach`) ----------
function sizeTo(p, cols, rows) {
  if (p.term.cols === cols && p.term.rows === rows) {
    // Same size: nudge it so full-screen apps repaint for the new client.
    try { p.proc.resize(cols, rows - 1) } catch { /* exited */ }
    setTimeout(() => { try { p.proc.resize(cols, rows) } catch { /* exited */ } }, 60)
    return
  }
  try { p.proc.resize(cols, rows) } catch { /* exited */ }
  p.term.resize(cols, rows)
}
export function attach(paneId, { cols, rows, history = false }, onData, onExit) {
  const p = need(paneId)
  const c = { onData, onExit, cols, rows }
  p.clients.add(c)
  // Paint what's there now (a shell won't redraw by itself), then let the app redraw at the new size.
  // With history, from the top of the scrollback: it scrolls up into the client's own scrollback.
  // (A full-screen app's screen has none.) Blank rows under the cursor aren't painted, so a short
  // client doesn't push a new shell's prompt out of view.
  const buf = p.term.buffer.active
  const cell = buf.getNullCell()
  const cursorAt = buf.baseY + buf.cursorY
  let end = buf.baseY + p.term.rows - 1
  if (buf.type === 'normal') while (end > cursorAt && !buf.getLine(end)?.translateToString(true).trim()) end--
  const lines = []
  for (let y = history && buf.type === 'normal' ? 0 : buf.baseY; y <= end; y++) lines.push(lineAnsi(buf.getLine(y), p.term.cols, cell))
  // Put the client's terminal in the modes the app turned on (full-screen, bracketed paste, cursor keys).
  const m = p.term.modes
  const modes = `${buf.type === 'alternate' ? '\x1b[?1049h' : ''}${m.bracketedPasteMode ? '\x1b[?2004h' : ''}${m.applicationCursorKeysMode ? '\x1b[?1h' : ''}`
  // The cursor counted up from the last row written (the client's bottom row once the lines fill
  // it): right even while the client is a different height from the pane.
  const row = Math.max(1, Math.min(lines.length, rows) - (end - cursorAt))
  onData(`${modes}\x1b[0m\x1b[2J\x1b[H${lines.join('\r\n')}\x1b[${row};${buf.cursorX + 1}H`)
  sizeTo(p, cols, rows)
  return {
    write: (d) => write(p, d),
    resize: (w, h) => { c.cols = Math.max(20, w); c.rows = Math.max(5, h); sizeTo(p, c.cols, c.rows) },
    detach: () => {
      p.clients.delete(c)
      const last = [...p.clients].at(-1)
      if (last) sizeTo(p, last.cols, last.rows)
      else if (panes.has(paneId)) { try { p.proc.resize(COLS, ROWS) } catch { /* exited */ } p.term.resize(COLS, ROWS) }
    },
  }
}

// Settings › General › Keep agents running: whether the terminals outlive this server.
export function setKeep(on) {
  keepOn = !!on
  if (link && !link.closed) link.setKeep(keepOn)
}

// The server is stopping. With Keep agents running on, the terminals carry on in the host for the
// next server to pick up. Off (or without a host), they end now; the layout is saved, and they
// come back next time, resuming their sessions. Resolves, when it has to be waited for, once it's safe
// to be gone; null when there's nothing to wait for.
export function shutdown({ keep = keepOn } = {}) {
  // What each is doing right now, not at the last look, so one quit mid-task carries on next time
  // (already kept, if the computer is shutting down).
  if (!stopping) for (const p of panes.values()) { try { statusOf(p) } catch { /* no screen yet */ } }
  clearTimeout(frozen)
  save()
  stopping = true
  const here = [...panes.values()].filter((p) => p.kind !== 'shell' && localAgents.isLocal(p.account) && p.proc?.pid > 1)
  const go = () => {
    if (link && !link.closed) { if (keep) link.detach(true); else link.quit() }
    for (const p of panes.values()) if (!p.remote) { try { p.proc.kill() } catch { /* gone */ } }
  }
  if (!here.length) { go(); return null }
  // Agents on a model of this computer's go first, while the address they ask it at is still held
  // (localgate.js): asked to end, so each leaves its conversation whole, and after a moment made to.
  // They start again in it next time. The promise: when they're over.
  const up = (p) => { try { process.kill(IS_WIN ? p.proc.pid : -p.proc.pid, 0); return true } catch { return false } }
  const over = async (ms) => { for (const end = Date.now() + ms; Date.now() < end && here.some(up);) await new Promise((r) => setTimeout(r, 20)) }
  return (async () => {
    for (const p of here) try { p.proc.kill() } catch { /* gone */ }
    await over(500)
    go()
    if (!IS_WIN) for (const p of here) if (!p.remote && up(p)) try { process.kill(-p.proc.pid, 'SIGKILL') } catch { /* gone */ }
    await over(1000)
  })()
}
