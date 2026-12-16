// Computer Use (its ids, routes and files keep the name it had, Screen Pilot): a vision model of yours
// works this computer's screen for a task you give it (the Computer Use box, from the sidebar, ⌘K or
// its key; on your phone, More › Computer Use, beside that computer's screen in Remote Screen). An
// agent gets the same with @screen (screenuse.js). Three modes: Dry-run (the
// first batch planned and pinned on the screen, nothing pressed), Safe (high-risk steps wait for
// Approve or Skip) and Drive (it goes on until done, Stop, Esc twice or someone at the computer).
//
// Each turn: the screenshot, settled where it last acted, with the context header (the time, what's
// held, what ran, the displays) and what the person said meanwhile, goes to the model with one tool,
// computer(commands); its lines run in order through screenexec.js, the first that fails skipping the
// rest, and the result (✓ / ✗ each line) goes back with the next screenshot. A model that can't call
// tools answers with the lines themselves.
//
// Who may: only a person, the app's own window on this computer (windowkey.js) or one of your devices
// past Remote Access's guardrails (remote.js agentReady), starts, steers, approves, resumes or reads a
// session; Stop and Cancel come from anyone (they only narrow). Bots, routines, other apps and agents
// holding Bridge AI's key get a refusal, as with @screen. Its screen session is remote.js's agent
// session, so the card in every window, your phone's notification with Stop, Screen Activity, the
// pause for someone at the computer and the companion over the screen all hold for it.
// Its log lines say timings, verbs and errors only: never what's on the screen, what's typed or the task.
import crypto from 'node:crypto'
import { plainName, SCREEN_USE_MINUTES } from '../shared/remote.js'
import { PILOT_MODES, PILOT_SYSTEM_PROMPT, PILOT_TEXT_ONLY, COMPUTER_TOOL, linesOf, parseLine } from '../shared/screenpilot.js'
import { makeExecutor } from './screenexec.js'

const MAX_SESSIONS = 20
const TURNS = 25
const MAX_TURNS_CAP = 60
const QUIET_WAIT_MS = 60000 // someone at the computer: how long it waits for them before giving it back
// The most one task gets, Resume included, as an agent's @screen; Approve not given in time is Skip.
const CAP_MS = Number(process.env.BRIDGE_PILOT_CAP_MS) || SCREEN_USE_MINUTES * 60000
const APPROVE_MS = Number(process.env.BRIDGE_PILOT_APPROVE_MS) || 120000
// A sign-in's one-shot mode (cli:*): never with its own tools, and its answer taken only when every
// line of it is a command.
const plainOnly = (id) => /^cli:/.test(String(id || ''))
const HISTORY = 6 // the last turns' lines and results the model is reminded of
const ENDED = ['done', 'stopped', 'error']
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms) })
const err = (status, message, code) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) })

// The demo's own lines: nothing is pressed, whatever the mode.
function demoScript(prompt, mode) {
  const goal = plainName(prompt, 48) || 'Preview'
  return [
    'say Looking for the search field',
    'label 260,140 blue : Search',
    'click 260,140 -- Search field',
    `type ${goal}`,
    'click 760,220 -- Primary action button',
    ...(mode === 'safe' ? ['press cmd+w -- Close current tab'] : []),
    `done ${mode === 'dry-run' ? 'Dry-run plan ready: nothing was clicked or typed.' : 'Demo finished: nothing was clicked or typed on this computer.'}`,
  ]
}
// A computer the demo shows: one 1280 x 800 screen, nothing pressed.
const DEMO_REMOTE = {
  agentStill: async () => ({ type: 'image/png', data: '', w: 1280, h: 800, screen: { n: 1, name: 'Demo screen' }, screens: ['Demo screen'] }),
  agentInput: async () => ({ done: 1 }),
  agentState: () => ({ live: true, paused: 0 }),
}

export function makeScreenPilot({ remote, chatModels, thisName = () => 'This computer', fromWindow = () => false, asker = () => null, os = 'mac', stepDelayMs = 0, log = console.log }) {
  const sessions = new Map()
  const OS = os === 'mac' ? 'macOS' : os === 'windows' ? 'Windows' : 'Linux'

  const usedFrom = () => `Computer Use is used from the Bridge AI app on ${thisName()}, or from a phone or computer paired with it.`
  // A person's: the app's own window here, or one of your devices marked as a person's. Else 403.
  function person(req) {
    const who = req ? asker(req) : null
    if (who) { if (!who.person) throw err(403, 'Only a person at a paired Bridge AI app may use Computer Use.', 'person'); return { who, here: false } }
    if (req && fromWindow(req)) return { who: null, here: true }
    throw err(403, usedFrom(), 'window')
  }
  // A session's, for this request: the app's window here (and, for what changes anything while an agent
  // has the screen, someone at the computer: remote.js widen), the device that started it (still let
  // in as it was then), or another device with a session of its own that controls this screen now
  // (hand). Past the guardrails each time: the password changed, Ask Here First turned on, the device
  // unticked or locked out, and it's refused.
  const handOf = (req) => { const h = req?.headers?.['x-bridge-hand'] ?? req?.body?.hand; return typeof h === 'string' ? h.slice(0, 100) : null }
  function mayUse(s, req, { change = false } = {}) {
    const { who, here } = person(req)
    if (here) { if (change) remote.widen?.(); return }
    const still = s.from ? remote.agentStillMay?.(s.from) : null
    const mine = !!s.ownerKey && remote.deviceKey?.(who) === s.ownerKey
    if (mine && !still) return
    if (remote.agentMay?.(who, { hand: handOf(req) })) return
    throw err(403, still || `This session was started from ${s.startedBy}. From another device, open ${thisName()}'s screen in Remote Screen first.`, still ? 'changed' : 'password')
  }
  const find = (id) => { const s = sessions.get(String(id || '')); if (!s) throw err(404, 'That Computer Use task has ended.'); return s }

  function prune() {
    if (sessions.size <= MAX_SESSIONS) return
    for (const s of [...sessions.values()].sort((a, b) => a.createdAt - b.createdAt)) { if (sessions.size <= MAX_SESSIONS) break; if (ENDED.includes(s.state)) sessions.delete(s.id) }
  }
  function snapshot(s) {
    return {
      id: s.id, prompt: s.prompt, mode: s.mode, model: s.model, computer: thisName(), state: s.state, turn: s.turn, maxTurns: s.maxTurns,
      screenSize: s.screenSize, steps: s.steps.map(({ cmd, ...st }) => ({ ...st, gx: cmd?.gx ?? cmd?.from?.gx ?? null, gy: cmd?.gy ?? cmd?.from?.gy ?? null, kind: cmd?.do || null })), overlays: s.overlays, drawings: s.drawings,
      steers: s.steers, said: s.said.slice(-6), listening: s.listening, pendingConfirm: s.pendingConfirm, countdown: s.countdown ? { text: s.countdown.text, ...(s.countdown.words ? { words: s.countdown.words } : {}), until: new Date(s.countdown.until).toISOString(), ...(s.countdown.needs ? { needs: s.countdown.needs } : {}) } : null,
      stopKey: remote.stopKey ? remote.stopKey() : null, until: new Date(s.deadline).toISOString(),
      summary: s.summary, stopReason: s.stopReason, error: s.error, canResume: ENDED.includes(s.state) && s.mode !== 'dry-run' && s.model !== 'demo',
      createdAt: new Date(s.createdAt).toISOString(), updatedAt: new Date(s.updatedAt).toISOString(), endedAt: s.endedAt ? new Date(s.endedAt).toISOString() : null,
    }
  }
  const touch = (s) => { s.updatedAt = Date.now() }
  const face = (s, patch) => { if (s.sid) remote.agentCompanion?.(s.sid, patch) }
  function setState(s, state) {
    s.state = state
    touch(s)
    face(s, { state: state === 'thinking' || state === 'acting' ? 'working' : state === 'confirm' ? 'confirm' : state === 'paused' ? 'paused' : state === 'starting' ? 'connecting' : state })
  }

  async function models() {
    const list = [{ id: 'demo', label: 'Demo (dry-run, no key)', provider: 'Bridge AI', via: 'demo', sees: true }]
    if (!chatModels?.models) return list
    const all = await chatModels.models().catch(() => [])
    const seen = await Promise.all(all.map(async (m) => ({ m, sees: chatModels.canSee ? await chatModels.canSee(m.id).catch(() => false) : false })))
    for (const { m, sees } of seen) if (sees) list.push({ id: m.id, label: m.label, provider: m.provider, via: m.via, sees: true, ...(plainOnly(m.id) ? { plain: true } : {}) })
    return list
  }

  function finish(s, state, { summary = null, stopReason = null, error = null } = {}) {
    if (ENDED.includes(s.state)) return
    s.state = state
    if (summary != null) s.summary = summary
    if (stopReason != null) s.stopReason = stopReason
    if (error != null) s.error = error
    s.pendingConfirm = null
    s.countdown = null
    s.endedAt = Date.now()
    touch(s)
    if (s.resolveConfirm) { const fn = s.resolveConfirm; s.resolveConfirm = null; fn(false) }
    if (s.sid) {
      const sid = s.sid
      s.sid = null
      if (state === 'done') { try { remote.agentCompanion?.(sid, { state: 'done', caption: s.summary }) } catch { /* gone */ } }
      try { remote.agentEnd(sid, stopReason || (state === 'done' ? 'turn' : 'stopped')) } catch { /* already ended */ }
    }
    log(`Screen Pilot ${s.id}: ${state}${stopReason ? ` (${stopReason})` : ''} after ${s.turn} turn${s.turn === 1 ? '' : 's'}, ${s.steps.filter((x) => x.status === 'executed').length} line(s) ran, ${s.steps.filter((x) => ['failed', 'blocked'].includes(x.status)).length} failed, ${Math.round((Date.now() - s.createdAt) / 1000)} s`)
  }

  // One line as it goes, for the plan and the pins.
  function onLine(s, step) {
    if (!step.id) { step.id = `st-${++s.seq}`; step.turn = s.turn; step.at = new Date().toISOString(); s.steps.push(step); if (s.steps.length > 200) s.steps.splice(0, s.steps.length - 200) }
    const c = step.cmd
    const gx = c?.gx ?? c?.from?.gx
    const gy = c?.gy ?? c?.from?.gy
    if (gx != null && c.do !== 'draw') {
      const o = s.overlays.find((x) => x.id === step.id)
      const pin = { id: step.id, norm: { x: gx, y: gy }, label: c.label || step.description, kind: c.do, risk: step.risk, status: step.status }
      if (o) Object.assign(o, pin); else { s.overlays.push(pin); if (s.overlays.length > 24) s.overlays.shift() }
    }
    if (c?.do === 'draw' && step.status !== 'acting') { if (!s.drawings.some((d) => d.id === step.id)) s.drawings.push({ id: step.id, shape: c.shape, pts: c.pts, r: c.r || null, color: c.color, text: c.text || null, name: c.id || null }) }
    if (c?.do === 'clear' && step.status === 'executed') s.drawings = c.id ? s.drawings.filter((d) => d.name !== c.id) : []
    if (c?.do === 'say' && step.status === 'executed') { s.said.push(c.text); s.caption = c.text }
    if (step.status === 'confirm') { setState(s, 'confirm') } else if (s.state === 'confirm') setState(s, 'acting')
    touch(s)
  }

  // The model's next lines: a tool call's, or its words.
  async function ask(s, shot, lastReport) {
    const steer = s.pendingSteers.splice(0).map((x) => `The person says: ${x.text} — follow this from now on.`)
    const history = s.history.slice(-HISTORY).map((h, i) => `Turn ${s.turn - s.history.slice(-HISTORY).length + i}:\n${h}`)
    const text = [
      `The person's task: ${s.prompt}`,
      `Mode: ${s.mode === 'dry-run' ? 'Dry-run (plan only: nothing will be pressed)' : s.mode === 'safe' ? 'Safe (high-risk steps wait for the person)' : 'Drive'}. Turn ${s.turn} of at most ${s.maxTurns}.`,
      ...(history.length ? [`Earlier turns:\n${history.join('\n')}`] : []),
      ...(lastReport ? [`Result of your last batch:\n${lastReport}`] : []),
      ...steer,
      shot.header,
      `The screenshot is ${shot.w} x ${shot.h} pixels; X,Y are on the 0-1000 grid over it. Call computer with your next lines.`,
    ].join('\n\n')
    const messages = [{ role: 'user', text, ...(shot.image?.data ? { images: [`data:${shot.image.type || 'image/jpeg'};base64,${shot.image.data}`] } : {}) }]
    const t0 = Date.now()
    // (A sign-in's one-shot mode, cli:*: its own tools off on every call, the first too; it answers in
    // lines. Every other model calls the computer tool.)
    const plain = plainOnly(s.model)
    const res = plain
      ? await chatModels.reply(s.model, messages, { system: `${PILOT_SYSTEM_PROMPT}\n${PILOT_TEXT_ONLY}`, signal: s.abort.signal, noTools: true, feature: 'screen-pilot' })
      : await chatModels.reply(s.model, messages, { system: PILOT_SYSTEM_PROMPT, tools: [COMPUTER_TOOL], signal: s.abort.signal, feature: 'screen-pilot' })
    s.modelMs = Date.now() - t0
    const words = String(res?.text || '').trim()
    const call = (res?.calls || []).find((c) => c?.name === 'computer')
    if (call) return { lines: linesOf(call.args?.commands), words }
    // Never words run as commands: a model in lines' answer only when every line of it is one.
    if (plain) {
      const ls = linesOf(words.replace(/^```\w*\n?|```\s*$/g, '')).filter((l) => l.trim())
      if (ls.length && ls.every((l) => parseLine(l)?.cmd)) return { lines: ls, words: '' }
    }
    return { lines: [], words, prose: true }
  }

  async function run(s) {
    const ex = s.ex
    try {
      setState(s, 'starting')
      let shot = await ex.look({ touched: false })
      s.screenSize = { w: shot.w, h: shot.h }
      let report = null
      const late = () => Date.now() > s.deadline
      const capped = () => finish(s, 'stopped', { stopReason: 'cap', summary: `Stopped after ${Math.round(CAP_MS / 60000)} minutes, the most one task gets (Resume included).` })
      while (s.turn < s.maxTurns) {
        if (s.abort.signal.aborted) return finish(s, 'stopped', { stopReason: s.stopReason || 'stopped' })
        if (late()) return capped()
        // (The person dictating to it: it waits for what they say before its next step.)
        for (const until = performance.now() + APPROVE_MS; s.listening && performance.now() < until && !s.abort.signal.aborted;) await sleep(150)
        s.turn += 1
        setState(s, 'thinking')
        let lines
        let words = ''
        let prose = false
        if (s.model === 'demo') {
          if (stepDelayMs > 0) await sleep(stepDelayMs)
          lines = demoScript(s.prompt, s.mode)
        } else {
          const a = await ask(s, shot, report)
          lines = a.lines
          words = a.words
          prose = !!a.prose
        }
        if (s.abort.signal.aborted) return finish(s, 'stopped', { stopReason: s.stopReason || 'stopped' })
        if (late()) return capped()
        const real = lines.filter((l) => String(l).trim() && !/^\s*(#|```|\/\/)/.test(l))
        // (No steps: never its words run as commands. What it said shows, and it stops, saying why.)
        if (!real.length) {
          if (words) { s.said.push(plainName(words, 300)); face(s, { caption: plainName(words, 300) }) }
          return finish(s, prose ? 'stopped' : 'done', prose ? { stopReason: 'words', summary: 'It answered in words, not steps, so nothing more was done. What it said is above.' } : { summary: 'Nothing more to do.' })
        }
        setState(s, 'acting')
        const t0 = Date.now()
        const batch = await ex.runLines(real)
        const ranMs = Date.now() - t0
        s.history.push(batch.report)
        if (s.history.length > 20) s.history.shift()
        if (s.abort.signal.aborted) return finish(s, 'stopped', { stopReason: s.stopReason || 'stopped' })
        if (batch.ended) return finish(s, 'stopped', { stopReason: 'ended', summary: 'The screen was taken back.' })
        log(`Screen Pilot ${s.id}: turn ${s.turn}, ${batch.results.length} line(s) (${batch.results.map((r) => r.cmd?.do || '?').join(', ')}), ${batch.results.filter((r) => r.ok).length} ran, ${batch.results.filter((r) => !r.ok).length} not, model ${s.modelMs ?? 0} ms, ran ${ranMs} ms${ex.state.settledMs != null ? `, settled ${ex.state.settledMs} ms` : ''}`)
        if (batch.finished != null) return finish(s, 'done', { summary: batch.finished || 'Done.' })
        if (late()) return capped()
        if (s.mode === 'dry-run') return finish(s, 'done', { summary: 'Dry-run: here is the first batch it would run, pinned on the screen. Nothing was pressed.' })
        if (s.model === 'demo') return finish(s, 'done', { summary: 'Demo finished: nothing was clicked or typed on this computer.' })
        // Someone at the computer: it waits until they've stopped, then looks again.
        if (batch.paused != null) {
          setState(s, 'paused')
          const until = performance.now() + QUIET_WAIT_MS
          while (performance.now() < until && !s.abort.signal.aborted) {
            const st = remote.agentState?.(s.sid) || { live: true, paused: 0 }
            if (!st.live) return finish(s, 'stopped', { stopReason: 'ended' })
            if (!st.paused) break
            await sleep(250)
          }
          if (s.abort.signal.aborted) return finish(s, 'stopped', { stopReason: s.stopReason || 'stopped' })
          const st = remote.agentState?.(s.sid)
          if (st?.paused) return finish(s, 'stopped', { stopReason: st.secure ? 'secure' : 'user-input', summary: st.secure ? `Secure typing stayed on at ${thisName()} (a password field), so it stopped. Resume once that's done.` : `You took over at ${thisName()}. Resume to carry on from here.` })
          ex.state.stale = true
        }
        setState(s, 'thinking')
        shot = await ex.look({ touched: batch.touched })
        report = batch.report
      }
      finish(s, 'done', { summary: `Stopped after ${s.maxTurns} turns, the most one task gets. Resume to carry on.` })
    } catch (e) {
      if (s.abort.signal.aborted) return finish(s, 'stopped', { stopReason: s.stopReason || 'stopped' })
      log(`Screen Pilot ${s.id}: error (${e.code || 'failed'})`)
      finish(s, 'error', { error: plainName(e?.message || 'Computer Use failed.', 300) })
    }
  }

  async function start(body = {}, req = null, { resumeOf = null } = {}) {
    const prompt = String(body.prompt || '').trim().slice(0, 1200)
    if (!prompt) throw err(400, 'Tell Computer Use what to do.')
    const { who, here } = person(req)
    const mode = PILOT_MODES.includes(body.mode) ? body.mode : 'dry-run'
    const model = String(body.model || 'demo').trim().slice(0, 120) || 'demo'
    // (Only a model that can see pictures, from the list the box shows.)
    if (model !== 'demo' && !(await models()).some((m) => m.id === model)) throw err(400, 'Pick a model that can see pictures: the box lists them.', 'model')
    if (here && resumeOf) remote.widen?.()
    if (resumeOf && Date.now() > resumeOf.startedAt + CAP_MS) throw err(409, `It's had ${Math.round(CAP_MS / 60000)} minutes, the most one task gets. Start it again as a new task.`, 'cap')
    const maxTurns = Math.min(MAX_TURNS_CAP, Math.max(1, Math.round(Number(body.maxTurns) || TURNS)))
    const screen = typeof body.screen === 'string' && body.screen ? body.screen.slice(0, 80) : null
    const demo = model === 'demo'
    let sid = null
    let lastFrom = null
    if (!demo) {
      let from
      if (here) {
        const need = await remote.agentNeeds?.(null)
        if (need) throw err(403, need.why || 'Screen control is not ready here.', need.code)
        from = { here: true }
      } else {
        const nonce = typeof body.screenNonce === 'string' ? body.screenNonce.slice(0, 100) : null
        const hand = typeof body.hand === 'string' ? body.hand.slice(0, 100) : null
        if (nonce && remote.agentTicket) {
          const t = remote.agentTicket(who, 'screen-pilot', nonce)
          if (!t) throw err(403, `${thisName()} checks again before Computer Use may use its screen.`, 'ready')
          from = { who, pw: t.pw, ask: t.ask }
        } else if (hand && remote.agentReady) {
          const r = await remote.agentReady(who, { pane: 'screen-pilot', agent: 'Computer Use', hand })
          if (!r?.ok) throw err(403, r?.why || 'Screen control is not allowed.', r?.code || 'denied')
          const t = remote.agentTicket?.(who, 'screen-pilot', r.nonce)
          from = { who, pw: t?.pw || null, ask: !!t?.ask }
        } else {
          const need = await remote.agentNeeds?.(who)
          if (need) throw err(403, need.why || 'Screen control is not allowed.', need.code)
          throw err(403, `${thisName()} asks for its Remote Access Password first: open its screen in Remote Screen, then Computer Use.`, 'password')
        }
      }
      sid = remote.agentBegin({ pane: `pilot:${crypto.randomBytes(6).toString('hex')}`, name: 'Computer Use', task: plainName(resumeOf ? resumeOf.prompt : prompt, 160), from })
      lastFrom = from
    }
    const id = `sp-${crypto.randomBytes(6).toString('hex')}`
    const now = Date.now()
    const s = {
      id, prompt: resumeOf ? resumeOf.prompt : prompt, mode, model, screen, sid, maxTurns, turn: 0, seq: 0, state: 'starting', screenSize: { w: 1280, h: 800 },
      steps: [], overlays: [], drawings: [], steers: [], pendingSteers: [], said: [], caption: null, listening: false, history: resumeOf ? [`(Before Resume) ${resumeOf.note}`] : [],
      pendingConfirm: null, resolveConfirm: null, countdown: null, summary: null, stopReason: null, error: null,
      // Whose it is: here, or the device that started it (and what it got past then).
      from: sid ? lastFrom : null, ownerKey: who ? remote.deviceKey?.(who) || null : null, startedBy: here ? thisName() : plainName(who?.dev?.name, 60) || 'another device',
      startedAt: resumeOf?.startedAt || now, deadline: (resumeOf?.startedAt || now) + CAP_MS,
      abort: new AbortController(), createdAt: now, updatedAt: now, endedAt: null, done: null, ex: null,
    }
    // (Its countdowns, said in the session too, for Cancel in the box and on the phone.)
    const rem = demo ? DEMO_REMOTE : {
      ...remote,
      agentStill: (...a) => remote.agentStill(...a),
      agentLook: remote.agentLook ? (...a) => remote.agentLook(...a) : undefined,
      agentInput: (...a) => remote.agentInput(...a),
      agentCountdown: remote.agentCountdown ? async (x, o) => { s.countdown = { text: o.text, until: Date.now() + o.ms }; touch(s); try { return await remote.agentCountdown(x, o) } finally { s.countdown = null; touch(s) } } : undefined,
    }
    s.ex = makeExecutor({
      remote: rem, sid: sid || 'demo', thisName, os, mode, screen,
      // (A whole batch, or one step; no answer in two minutes is Skip.)
      approve: (what) => new Promise((resolve) => {
        const tm = setTimeout(() => { if (s.resolveConfirm) { const fn = s.resolveConfirm; s.resolveConfirm = null; fn(false) } }, APPROVE_MS)
        s.pendingConfirm = what.batch ? { batch: what.batch.map((x) => ({ description: x.description, line: x.line, ...(x.full != null ? { full: String(x.full).slice(0, 2000) } : {}), ...(x.holding ? { holding: true } : {}), risk: x.risk })), description: what.description, risk: what.risk, reason: what.risk === 'high' ? 'It includes a step that can send, delete, buy or close something.' : 'It clicks or types on the screen.', until: new Date(Date.now() + APPROVE_MS).toISOString() } : { stepId: what.id, description: what.description, risk: what.risk, reason: what.riskReason, until: new Date(Date.now() + APPROVE_MS).toISOString() }
        s.resolveConfirm = (v) => { clearTimeout(tm); s.pendingConfirm = null; resolve(v) }
        touch(s)
      }),
      onLine: (step) => onLine(s, step),
    })
    if (resumeOf) s.ex.state.ran.push(...resumeOf.ran)
    void lastFrom
    sessions.set(id, s)
    prune()
    log(`Screen Pilot ${id}: started (${mode}, ${demo ? 'demo' : 'a model of yours'}${resumeOf ? ', resumed' : ''}) from ${here ? 'this computer' : 'a device'}`)
    s.done = run(s)
    return snapshot(s)
  }

  // What this computer needs before it may be used (for the box): for the person asking. Neither the
  // app's window nor a person's device (a browser tab here, a bot's device), said, never nothing.
  async function needs(req) {
    const who = req ? asker(req) : null
    if (who) return who.person ? (await remote.agentNeeds?.(who)) || null : { code: 'person', why: 'Only a person at a paired Bridge AI app may use Computer Use.', never: true }
    return req && fromWindow(req) ? (await remote.agentNeeds?.(null)) || null : { code: 'window', why: usedFrom(), never: true }
  }
  // Its first-run list (remote.js agentSetup), for a person only: where: 'here' (this computer's own
  // window, where each is one click) or 'device' (turned on at the computer itself).
  async function setup(req, { fresh = false } = {}) {
    const who = req ? asker(req) : null
    const here = !who && !!req && fromWindow(req)
    if (!here && !who?.person) return null
    const s = await remote.agentSetup?.({ fresh }).catch(() => null)
    return s ? { ...s, where: here ? 'here' : 'device' } : null
  }
  function get(id, req) { const s = find(id); mayUse(s, req); return snapshot(s) }
  // (Only the sessions this asker may see.)
  function list(req) {
    person(req)
    return [...sessions.values()].sort((a, b) => b.createdAt - a.createdAt).filter((s) => { try { mayUse(s, req); return true } catch { return false } }).map(snapshot)
  }
  function steer(id, { text } = {}, req = null) {
    const s = find(id)
    mayUse(s, req, { change: true })
    const clean = String(text || '').trim().slice(0, 600)
    if (!clean) throw err(400, 'Say what to change.')
    if (ENDED.includes(s.state)) throw err(409, 'This Computer Use task has ended: Resume it, or start another.')
    const entry = { text: clean, at: new Date().toISOString() }
    s.steers.push(entry)
    s.pendingSteers.push(entry)
    touch(s)
    return snapshot(s)
  }
  // The person dictating to it (the box's mic): the companion says Listening meanwhile.
  function listening(id, { on } = {}, req = null) {
    const s = find(id)
    mayUse(s, req, { change: true })
    if (ENDED.includes(s.state)) return snapshot(s)
    s.listening = on === true
    face(s, { state: s.listening ? 'listening' : s.state === 'confirm' ? 'confirm' : 'working' })
    touch(s)
    return snapshot(s)
  }
  function confirm(id, { approve } = {}, req = null) {
    const s = find(id)
    mayUse(s, req, { change: approve === true })
    if (s.state !== 'confirm' || !s.resolveConfirm) throw err(409, 'No step is waiting for you.')
    const fn = s.resolveConfirm
    s.resolveConfirm = null
    fn(approve === true)
    return snapshot(s)
  }
  // Approve a step that waits for one (nobody at the computer lately): a person who may use this
  // session, and from the window here, someone at the computer.
  function approveStep(id, req) {
    const s = find(id)
    mayUse(s, req, { change: true })
    return { ...snapshot(s), approved: s.sid ? !!remote.approveAgentCountdown?.(s.sid, 'Computer Use') : false }
  }
  // Cancel a countdown (anyone: it only narrows).
  function cancel(id) {
    const s = find(id)
    if (s.sid) remote.cancelAgentCountdown?.(s.sid, 'Computer Use')
    return snapshot(s)
  }
  function stop(id, { reason = 'stopped' } = {}) {
    const s = find(id)
    s.stopReason = String(reason || 'stopped').slice(0, 40)
    s.abort.abort()
    finish(s, 'stopped', { stopReason: s.stopReason })
    return snapshot(s)
  }
  // Carry on after Stop, someone taking over, or the turns running out: a new session on the same
  // task, from the screen as it is now, told what already ran so it isn't done twice.
  async function resume(id, body = {}, req = null) {
    const old = find(id)
    mayUse(old, req, { change: true })
    if (!ENDED.includes(old.state)) throw err(409, 'It\'s still going.')
    if (old.model === 'demo' || old.mode === 'dry-run') throw err(409, 'Start it again in Safe or Drive instead.')
    const ran = old.ex?.state.ran || []
    const note = `The person stopped you partway through this task and now wants you to carry on. Look at the screen as it is, skip what is already done, and go on from there.${ran.length ? ` Commands that already ran:\n${ran.join('\n')}` : ''}`
    return start({ ...body, hand: handOf(req) || body.hand, prompt: old.prompt, mode: PILOT_MODES.includes(body.mode) ? body.mode : old.mode, model: body.model || old.model, screen: old.screen }, req, { resumeOf: { prompt: old.prompt, ran, note, startedAt: old.startedAt } })
  }
  // Its screen session ended at remote.js's end (Stop on a card, Esc twice, a guardrail).
  function onRemoteEnd({ id, why, by } = {}) {
    for (const s of sessions.values()) {
      if (s.sid && s.sid === id) {
        s.sid = null
        s.stopReason = why || 'ended'
        s.abort.abort()
        finish(s, 'stopped', { stopReason: s.stopReason, summary: by ? `Stopped from ${plainName(by, 60)}.` : null })
      }
    }
  }
  const waitFor = (id) => sessions.get(String(id || ''))?.done || Promise.resolve()

  return { models, needs, setup, start, get, list, steer, listening, confirm, approveStep, cancel, stop, resume, onRemoteEnd, waitFor, OS }
}
