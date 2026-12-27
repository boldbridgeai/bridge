// Every built-in agent CLI, and one of your own, held to the same things, with stand-ins that take
// keys and draw their screens as each CLI does where it matters (stand-ins/agent-tui.cjs; Claude
// Code's and Codex's own, claude.cjs and codex.cjs), all at once on one computer:
//   delivery: its first message (on its command line, or typed in once it's up) and a message from
//     the message box each go into its terminal and are sent, once, as written, with the paste and
//     the wait before Enter that CLI needs (one sent too soon after a paste is a new line or lost);
//   Chat: from its own log where Bridge AI reads one (Claude Code, Codex, Gemini CLI, Qwen Code,
//     Copilot CLI, Cursor Agent, Antigravity CLI, which writes its log only once it has a message,
//     Grok Build, in the conversation Bridge AI named as it started it),
//     each as its current version writes it (the stand-ins': Codex 0.174's, made with its first
//     message, Gemini CLI 0.72's, Qwen Code 0.29's, Copilot CLI 1.0.124's, Cursor Agent 2026.12's),
//     its reply whole and what it puts in as your words but you didn't say left out; else made from
//     its terminal: your messages and what it showed after each, said to be so, with the terminal a
//     tap away; never an empty chat with no word of why;
//   Send while it works: held by Bridge AI and sent once its turn is over, nothing typed into it
//     meanwhile, the turn not stopped;
//   Stop while it works: the keys that stop that one (Esc; Esc twice for Copilot CLI, OpenCode, Amp
//     and Crush; Ctrl+C for Cursor Agent, Droid, Aider, Goose and Grok Build, and not once it's idle), and its
//     turn stopped;
//   Send now while it works: never Esc, never the turn stopped; an agent that takes a message while
//     it works (caps.typeAhead, as its docs say) has it typed in then, any other has it first in line
//     the moment it's free;
//   Antigravity CLI's status: working, waiting on you at its permission prompt (which shows "esc to
//     cancel" too) and done, from its own OSC 7501 reports and, without them, from its screen;
//   @screen: typed in the message box, Screen is the menu's first row for every agent: Claude Code's,
//     Codex's and Antigravity CLI's what it needs (started before Computer Use was opened here, so
//     without the screen tools: Start Again), any other's why it can't have it, never only files whose
//     names match "screen";
//   its model, from the message box's menu: switched in place (Claude Code, Aider), by a restart in
//     the same conversation (Codex, Gemini CLI, Antigravity CLI, Cursor Agent, Grok Build), or with its own list
//     in its terminal (/model, OpenCode's /models, Amp's Ctrl+S, Crush's Ctrl+L: the menu sends it
//     and opens the Terminal tab); one with none of those (Goose, Muse Code, your own) has the menu say Bridge AI can't
//     change it; and the effort it starts at, for those that take one (Claude Code, Codex, Antigravity
//     CLI): Codex's as its model_reasoning_effort, for that session;
//   two programs called grok, xAI's (Grok Build) and another maker's, each started as its own: xAI's
//     by its full path, with a conversation of its own and what it may do on its command line, waiting
//     on you at its permission prompt, and its Chat following a /new;
//   termchat.js's reading of a screen: replies between your messages, the box and hints left out.
// In the browser named by BRIDGE_TEST_BROWSER (Chat and @screen); the rest through the API.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, shot, TEST, IS_WIN, listening, showView } from '../lib/harness.mjs'
import { xaiGrok, npmGrok } from '../lib/groks.mjs'
import { repliesFrom } from '../../server/termchat.js'

const { ok, skip, done } = checks('agent-parity')
if (IS_WIN) { skip('agent-parity', 'the stand-ins draw and read as POSIX terminals do'); process.exit(done().fail ? 1 : 0) }

// Each agent: its kind, the program it's found as, whether Bridge AI reads its own log, and whether
// it takes a message while it works (server/agents.js caps.typeAhead).
const OWN = { kind: 'custom-helper-cli', name: 'Helper CLI', command: 'helper-cli --tui', firstMessage: 'type' }
const ALL = [
  { kind: 'claude', bin: 'claude', log: true, ahead: true },
  { kind: 'codex', bin: 'codex', log: true, ahead: true },
  { kind: 'gemini', bin: 'gemini', log: true, ahead: true },
  { kind: 'agy', bin: 'agy', log: true, ahead: true },
  { kind: 'qwen', bin: 'qwen', log: true, ahead: true },
  { kind: 'copilot', bin: 'copilot', log: true, ahead: true },
  { kind: 'cursor', bin: 'cursor-agent', log: true, ahead: false },
  { kind: 'opencode', bin: 'opencode', log: false, ahead: true },
  { kind: 'amp', bin: 'amp', log: false, ahead: true },
  { kind: 'goose', bin: 'goose', log: false, ahead: false },
  { kind: 'crush', bin: 'crush', log: false, ahead: true },
  { kind: 'grok', bin: 'grok', log: true, ahead: true },
  { kind: 'grok-cli', bin: 'grok', log: false, ahead: false },
  { kind: 'aider', bin: 'aider', log: false, ahead: false },
  { kind: 'muse', bin: 'muse', log: false, ahead: false },
  { kind: 'kiro', bin: 'kiro-cli', log: false, ahead: true },
  { kind: 'kimi', bin: 'kimi', log: false, ahead: true },
  { kind: 'auggie', bin: 'auggie', log: false, ahead: true },
  { kind: 'droid', bin: 'droid', log: false, ahead: false },
  { kind: 'vibe', bin: 'vibe', log: false, ahead: false },
  { kind: OWN.kind, bin: 'helper-cli', log: false, ahead: false, own: true },
]
const enc = encodeURIComponent
const short = (k) => k.replace(/^custom-/, '')
// How each one's model changes from the message box's menu (server/models.js modeOf, pickerOf): in
// place, by a restart in the same conversation, or with its own list in its terminal (its command,
// or the key that opens it: Amp's Ctrl+S, Crush's Ctrl+L); the rest
// (Goose, Muse Code, your own) can't, which the menu says.
// What Stop sends each while it works (agents.js stop): Esc, unless its docs say otherwise.
const STOP = { copilot: 'esc esc', opencode: 'esc esc', amp: 'esc esc', crush: 'esc esc', cursor: 'ctrl+c', droid: 'ctrl+c', aider: 'ctrl+c', goose: 'ctrl+c', grok: 'ctrl+c' }
const MODEL = { claude: 'switch', aider: 'switch', codex: 'switch', gemini: 'restart', agy: 'switch', cursor: 'restart',
  copilot: 'its /model', qwen: 'its /model', amp: 'its Ctrl+S', kiro: 'its /model', crush: 'its Ctrl+L', droid: 'its /model',
  kimi: 'its /model', auggie: 'its /model', vibe: 'its /model', grok: 'restart', 'grok-cli': 'its /model', opencode: 'its /models' }

const kit = await startKit('agent-parity', {
  config: { moreModels: true, customAgents: [{ kind: OWN.kind, name: OWN.name, command: OWN.command, firstMessage: OWN.firstMessage }] },
  // (@screen's row as on a computer whose screen can be used: no real one looked at or pressed.)
  env: ({ home }) => ({ BRIDGE_COMPUTER_NAME: 'Studio', BRIDGE_TEST_INPUT: path.join(home, 'screen-input.log'), BRIDGE_TEST_SCREEN: 'fake' }),
})
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const tui = fs.readFileSync(path.join(TEST, 'stand-ins', 'agent-tui.cjs'), 'utf8')
for (const a of ALL) if (a.kind !== 'claude' && a.kind !== 'codex' && a.bin !== 'grok') kit.program(a.bin, tui)
xaiGrok(kit.home, tui)
npmGrok(kit.home, kit.bin, tui)
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
kit.program('codex', fs.readFileSync(path.join(TEST, 'stand-ins', 'codex.cjs'), 'utf8'))
fs.mkdirSync(path.join(kit.home, '.codex'), { recursive: true })
fs.writeFileSync(path.join(kit.home, '.codex', 'auth.json'), JSON.stringify({ tokens: { id_token: 'stand-in' } }))

// What each stand-in took in, oldest first: { text, how }.
const lines = (f) => { try { return fs.readFileSync(path.join(kit.home, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const gotBy = (a) => {
  if (a.kind === 'claude') return lines('claude-got.log').filter((x) => x.session === a.sessionId).map(({ text, how }) => ({ text, how }))
  if (a.kind === 'codex') return lines('codex-got.log').filter((x) => x.session === a.sessionId).map(({ text }) => ({ text, how: 'turn' }))
  return lines('tui-got.log').filter((x) => x.kind === short(a.kind) && x.cwd === a.dir).map(({ text, how }) => ({ text, how }))
}
const eventsOf = (a) => lines('tui-events.log').filter((x) => x.kind === short(a.kind))
// Esc pressed in it: a key on its own, as Bridge AI's Esc is sent.
const escs = (a) => (a.kind === 'codex' ? lines('codex-typed.log').map((c) => ({ chunk: c })) : lines('tui-typed.log').filter((x) => x.kind === short(a.kind))).filter((x) => x.chunk === '\x1b').length
// Typed into it while it was working (its stand-in says which), or at all.
const typedWorking = (a, text) => lines('tui-typed.log').some((x) => x.kind === short(a.kind) && x.working && String(x.chunk).includes(text))
const agentOf = async (paneId) => ((await kit.api('/fleet?all=1')).agents || []).find((x) => x.paneId === paneId)
const queueOf = async (paneId) => (((await kit.api('/fleet?all=1')).queue || {})[paneId] || []).map((x) => x.text)
const free = async (a) => {
  const x = await until(async () => ['idle', 'done'].includes((await agentOf(a.paneId))?.status), 30000, 250)
  await sleep(3300) // (past the 3 s after a message went in, when the server holds the next: index.js holdFor)
  return x
}
const working = (a) => until(async () => (await agentOf(a.paneId))?.status === 'working', 15000, 150)
// (Each with an id of its own, as the app gives each message: the same id is the same message.)
let cids = 0
const send = (a, text) => kit.api(`/agents/${enc(a.paneId)}/prompt`, { text, cid: `${a.kind}-${++cids}` }).catch((e) => ({ error: e.message }))
const sendNow = (a, text) => kit.api(`/agents/${enc(a.paneId)}/steer`, { text, cid: `${a.kind}-${++cids}` }).catch((e) => ({ error: e.message }))
const chat = (a) => kit.api(`/agents/${enc(a.paneId)}/transcript`).catch(() => ({ messages: [] }))
const has = (msgs, role, re) => (msgs || []).some((m) => m.role === role && re.test(m.text || ''))

// One agent, start to Send now. Its words: "Start <name>", "hello <name>", "busy 6", "second
// <name>", "busy 6", "now <name>" (Claude Code's stand-in works on each for the next of its seconds).
async function through(a) {
  const n = short(a.kind)
  const r = {}
  a.dir = path.join(kit.home, 'work', n)
  fs.mkdirSync(a.dir, { recursive: true })
  const opening = a.kind === 'claude' ? 'busy 1 1 6 1 6 8 8 8' : `Start ${n}`
  const out = await kit.api('/agents/launch', { kind: a.kind, cwd: a.dir, label: n, newSpace: n, prompt: opening }).catch((e) => ({ error: e.message }))
  if (!out.paneId) { ok(false, `${n}: starts`, out); return r }
  a.paneId = out.paneId
  const first = await until(async () => { const y = await agentOf(a.paneId); a.sessionId = y?.sessionId || a.sessionId; return gotBy(a).find((x) => x.text === opening) }, 40000, 300)
  r.first = !!first && gotBy(a).filter((x) => x.text === opening).length === 1
  await free(a)
  // A message from the message box.
  const hello = `hello ${n}`
  const s1 = await send(a, hello)
  const h = await until(() => gotBy(a).find((x) => x.text === hello), 20000, 200)
  r.delivered = !s1.error && !s1.queued && !!h && h.how === 'turn' && gotBy(a).filter((x) => x.text === hello).length === 1
  r.deliveredWhy = { s1, got: gotBy(a) }
  await free(a)
  // Chat: from its own log, or from its terminal (looked at after the reply, while it's on screen).
  const c = await until(async () => { const t = await chat(a); return has(t.messages, 'user', new RegExp(`^${hello}$`)) && t.messages.some((m) => m.role === 'assistant') && t }, 20000, 500) || await chat(a)
  // Its model: switched from the message box (in place, or restarted on it), else its own list in its
  // terminal, else said it can't be (models.js).
  const mv = await kit.api(`/agents/${enc(a.paneId)}/model`).catch((e) => ({ error: e.message }))
  r.model = { mode: mv.mode || null, picker: mv.picker || null }
  r.chat = { terminal: !!c.terminal, user: has(c.messages, 'user', new RegExp(`^${hello}$`)), reply: (c.messages || []).filter((m) => m.role === 'assistant').map((m) => m.text).slice(-2), opening: has(c.messages, 'user', new RegExp(`^${opening}$`)),
    context: (c.messages || []).filter((m) => m.role === 'user' && /^(<|# AGENTS\.md)/.test(m.text || '')).map((m) => m.text.slice(0, 60)), problem: c.problem || null }
  // Send while it works: held, then sent once its turn is over.
  await send(a, 'busy 6')
  r.worked = !!(await working(a))
  const second = `second ${n}`
  const s2 = await send(a, second)
  await sleep(1500)
  const early = gotBy(a).some((x) => x.text === second)
  const q2 = await until(() => gotBy(a).find((x) => x.text === second), 30000, 200)
  r.queued = !!s2.queued && !early && !!q2 && q2.how === 'turn' && !eventsOf(a).length
  r.queuedWhy = { s2, early, got: gotBy(a), events: eventsOf(a) }
  await free(a)
  // Send now while it works.
  const escBefore = escs(a)
  await send(a, 'busy 6')
  r.workedAgain = !!(await working(a))
  const now = `now ${n}`
  const s3 = await sendNow(a, now)
  // (Claude Code's and Codex's: taken while it works, as their stand-ins log it.)
  const inNow = a.kind === 'claude' || a.kind === 'codex' ? await until(() => gotBy(a).some((x) => x.text.includes(now)), 8000, 150) : await until(() => typedWorking(a, now), 3000, 150)
  const got3 = await until(() => gotBy(a).find((x) => x.text.includes(now)), 30000, 200)
  await until(async () => ['idle', 'done'].includes((await agentOf(a.paneId))?.status), 30000, 250)
  r.sendNow = {
    answer: s3, typedWhileWorking: !!inNow || typedWorking(a, now), got: got3, escs: escs(a) - escBefore, events: eventsOf(a),
    ok: r.workedAgain && !s3.error && escs(a) === escBefore && !eventsOf(a).some((e) => e.ev === 'cancelled' || e.ev === 'interrupted') && !!got3
      && (a.ahead ? !s3.queued && !!inNow : !!s3.queued && s3.position === 1 && !typedWorking(a, now)),
  }
  await free(a)
  // Stop while it works: its own keys (Esc; Esc twice for some, Ctrl+C for others), and the turn
  // stopped well before it would have ended; and a Ctrl+C one isn't sent it once it's idle (Goose's
  // ends its session at an empty prompt).
  const evBefore = eventsOf(a).length
  await send(a, 'busy 6')
  const workedStop = !!(await working(a))
  const st = await kit.api(`/agents/${enc(a.paneId)}/stop`, {}).catch((e) => ({ error: e.message }))
  const at = Date.now()
  const stopped = await until(async () => ['idle', 'done'].includes((await agentOf(a.paneId))?.status), 4500, 150)
  const took = Date.now() - at
  await free(a)
  const idle = STOP[a.kind] === 'ctrl+c' ? await kit.api(`/agents/${enc(a.paneId)}/stop`, {}).catch((e) => ({ error: e.message })) : null
  await sleep(400)
  r.stop = {
    answer: st, took, idle, events: eventsOf(a).slice(evBefore),
    ok: workedStop && st.ok === true && JSON.stringify(st.keys) === JSON.stringify(STOP[a.kind] === 'esc esc' ? ['esc', 'esc'] : STOP[a.kind] === 'ctrl+c' ? ['ctrl+c'] : ['esc']) && !!stopped && took < 4500
      && (a.kind === 'claude' || a.kind === 'codex' || eventsOf(a).slice(evBefore).some((e) => e.ev === 'cancelled'))
      && (!idle || (idle.idle === true && !eventsOf(a).some((e) => e.ev === 'quit') && !!(await agentOf(a.paneId)))),
  }
  return r
}

const kits = []
try {
  await kit.api('/setup', { name: 'Tester' })
  const cat = await kit.api('/agents/catalog')
  for (const a of ALL) ok(cat.some((x) => x.kind === a.kind && x.installed), `${a.kind}: found as ${a.bin}`, cat.find((x) => x.kind === a.kind))
  ok(cat.every((x) => !!x.caps?.typeAhead === !!ALL.find((a) => a.kind === x.kind)?.ahead || !ALL.some((a) => a.kind === x.kind)), 'which take a message while they work (typeAhead) is as each one\'s docs say', cat.map((x) => [x.kind, !!x.caps?.typeAhead]))
  // How hard it thinks, for that session: Claude Code's --effort, Antigravity CLI's, and Codex's own
  // (its model_reasoning_effort, on its command line), the effort chip there for each of them.
  ok(JSON.stringify(cat.filter((x) => x.effort).map((x) => x.kind).sort()) === JSON.stringify(['agy', 'claude', 'codex', 'grok']), 'the agents that take an effort: Claude Code, Codex, Antigravity CLI and Grok Build', cat.filter((x) => x.effort).map((x) => x.kind))
  {
    const dir = path.join(kit.home, 'work', 'codex-effort')
    fs.mkdirSync(dir, { recursive: true })
    const e = await kit.api('/agents/launch', { kind: 'codex', cwd: dir, label: 'codex-effort', newSpace: 'codex-effort', prompt: 'Start codex-effort', effort: 'xhigh' }).catch((x) => ({ error: x.message }))
    const args = await until(() => lines('codex-started.log').find((x) => x.includes('Start codex-effort')), 15000, 200)
    ok(!!e.paneId && !!args && args[args.indexOf('model_reasoning_effort="xhigh"') - 1] === '-c' && (await agentOf(e.paneId))?.effort === 'xhigh', 'Codex started at an effort: given as its model_reasoning_effort for that session, and the agent says which', { args, effort: (await agentOf(e.paneId))?.effort })
  }

  // ---------- each one, all at once ----------
  const results = await Promise.all(ALL.map((a) => through(a).catch((e) => ({ crashed: e.stack }))))
  const matrix = []
  ALL.forEach((a, i) => {
    const r = results[i]
    const n = a.own ? 'your own agent' : a.kind
    if (r.crashed) { ok(false, `${n}: crashed`, r.crashed); return }
    ok(r.first, `${n}: its first message goes in once (${['claude', 'codex', 'gemini', 'agy', 'qwen', 'kiro', 'auggie', 'droid', 'vibe', 'grok'].includes(a.kind) ? 'on its command line' : 'typed in once it\'s up'})`, r)
    ok(r.delivered, `${n}: a message from the message box goes into its terminal and is sent, once, as written`, r.deliveredWhy)
    if (a.log) ok(!r.chat.terminal && r.chat.user && (a.kind === 'claude' ? r.chat.reply.length > 0 : r.chat.reply.includes(`Done: hello ${n}`)) && !r.chat.context.length && !r.chat.problem, `${n}: Chat from its own log as its current version writes it, your message and its reply (whole), nothing it put in as your words`, r.chat)
    else ok(r.chat.terminal && r.chat.user && r.chat.reply.some((x) => x === `Done: hello ${short(a.kind)}`), `${n}: Chat made from its terminal, your message and its reply as the terminal showed it (no box, hints or marks)`, r.chat)
    if (!a.log) ok(r.chat.opening, `${n}: and its first message`, r.chat)
    ok(r.worked && r.queued, `${n}: Send while it works is held and sent once its turn is over, the turn not stopped`, r.queuedWhy)
    ok(r.stop?.ok, `${n}: Stop sends ${STOP[a.kind] === 'esc esc' ? 'Esc twice (one only cancels a step)' : STOP[a.kind] === 'ctrl+c' ? 'Ctrl+C (Esc doesn\'t stop it), and nothing once it\'s idle' : 'Esc'}, and the turn stops`, r.stop)
    ok(r.sendNow.ok, a.ahead ? `${n}: Send now types it in at once, as it takes messages while it works, with no Esc and nothing stopped` : `${n}: Send now holds it first in line and sends it once it's free, with no Esc and nothing stopped`, r.sendNow)
    const model = r.model.mode === 'switch' || r.model.mode === 'restart' ? r.model.mode : r.model.picker ? `its ${r.model.picker.command || r.model.picker.label}` : 'said it can\'t'
    const want = MODEL[a.kind] || 'said it can\'t'
    ok(model === want, `${n}: its model ${want === 'switch' ? 'switched in place' : want === 'restart' ? 'switched by restarting it in the same conversation' : want === 'said it can\'t' ? 'can\'t be changed from Bridge AI, and the menu says so' : `chosen in its own ${want.slice(4)}, which the menu sends it and opens its terminal for`}`, r.model)
    matrix.push(`${n.padEnd(15)} delivery ${r.delivered ? 'ok' : 'NO'} · chat ${a.log ? 'own log' : 'terminal'} ${(a.log ? !r.chat.terminal && r.chat.reply.length : r.chat.reply.length) ? 'ok' : 'NO'} · queue ${r.queued ? 'ok' : 'NO'} · send now ${a.ahead ? 'typed in' : 'first in line'} ${r.sendNow.ok ? 'ok' : 'NO'} · stop ${STOP[a.kind] || 'esc'} ${r.stop?.ok ? 'ok' : 'NO'} · model ${model}`)
  })
  console.log(`\n${matrix.join('\n')}\n`)

  // ---------- Antigravity CLI: its log, found once it has a message, and its status ----------
  const agy = ALL.find((a) => a.kind === 'agy')
  if (agy.paneId) {
    const x = await agentOf(agy.paneId)
    ok(!!x?.sessionId && fs.existsSync(path.join(kit.home, '.gemini', 'antigravity-cli', 'brain', x.sessionId, '.system_generated', 'logs', 'transcript.jsonl')), 'Antigravity CLI: its conversation found from the transcript it wrote with its first message', x?.sessionId)
    await kit.api(`/agents/${enc(agy.paneId)}/prompt`, { text: 'ask npm run deploy' })
    const asked = await until(async () => (await agentOf(agy.paneId))?.status === 'blocked', 10000, 200)
    ok(!!asked, 'Antigravity CLI: at its permission prompt (which shows "esc to cancel" too) it waits on you, as it says itself', (await agentOf(agy.paneId))?.status)
    await kit.api(`/agents/${enc(agy.paneId)}/keys`, { keys: ['1'] })
    ok(!!(await until(async () => ['idle', 'done'].includes((await agentOf(agy.paneId))?.status), 15000, 200)), 'answered, it works and is done')
    // Without its reports (started without them, as an older one), from its screen.
    fs.writeFileSync(path.join(kit.home, 'agy-no-osc'), '')
    const quiet = { kind: 'agy', bin: 'agy', dir: path.join(kit.home, 'work', 'agy-quiet') }
    fs.mkdirSync(quiet.dir, { recursive: true })
    quiet.paneId = (await kit.api('/agents/launch', { kind: 'agy', cwd: quiet.dir, label: 'agy quiet', newSpace: 'agy quiet' })).paneId
    await until(async () => /for shortcuts/.test((await kit.api(`/agents/${enc(quiet.paneId)}/screen?lines=10`)).ansi || ''), 20000, 200)
    await free(quiet)
    await send(quiet, 'busy 3')
    ok(!!(await working(quiet)), 'Antigravity CLI without its reports: working while "esc to cancel" is over its box')
    ok(!!(await until(async () => ['idle', 'done'].includes((await agentOf(quiet.paneId))?.status), 15000, 200)), 'and done once it goes')
    await free(quiet)
    await send(quiet, 'ask rm -rf build')
    ok(!!(await until(async () => (await agentOf(quiet.paneId))?.status === 'blocked', 10000, 200)), 'and at its permission prompt, waiting on you rather than working', (await agentOf(quiet.paneId))?.status)
    await kit.api(`/agents/${enc(quiet.paneId)}/keys`, { keys: ['esc'] })
    fs.rmSync(path.join(kit.home, 'agy-no-osc'), { force: true })
  }

  // ---------- Chat and @screen, in the app ----------
  const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
  await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
  const rows = () => p.evaluate(() => [...document.querySelectorAll('.mention-menu .slash-item')].map((e) => ({ screen: e.classList.contains('k-screen'), label: e.querySelector('b').innerText.trim(), desc: e.querySelector('.slash-desc').innerText.trim(), badge: e.querySelector('.slash-badge')?.textContent.trim() || null })))
  const viewNow = () => p.evaluate(() => document.querySelector('.console [role="tab"][aria-selected="true"]')?.innerText.trim() || '')
  let shotTaken = false
  for (const a of ALL) {
    if (!a.paneId) continue
    const n = a.own ? 'your own agent' : a.kind
    // (Its views as they're drawn, from the first: one that keeps no log Bridge AI reads opens on Terminal.)
    await p.evaluate((paneId) => {
      window.__views = []
      const seen = () => {
        const v = document.querySelector(`textarea[data-composer="${CSS.escape(paneId)}"]`)?.closest('section.console')?.querySelector('[role="tab"][aria-selected="true"]')?.textContent.trim()
        if (v && window.__views.at(-1) !== v) window.__views.push(v)
      }
      window.__watching?.disconnect()
      window.__watching = new MutationObserver(seen)
      window.__watching.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-selected'] })
      window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } }))
    }, a.paneId)
    const box = p.locator(`textarea[data-composer="${a.paneId}"]`)
    await box.waitFor({ timeout: 20000 })
    if (!a.log) {
      const drawn = await p.evaluate(() => new Promise((r) => setTimeout(() => { window.__watching.disconnect(); r(window.__views) }, 300)))
      ok(drawn.join() === 'Terminal', `${n}: opens on its Terminal, with no other view drawn first`, drawn)
    }
    await showView(p, a.paneId, 'chat')
    if (a.log) {
      const seen = await until(async () => { const t = await p.locator('.chat .msg.user .msg-text').allInnerTexts(); return t.some((x) => x.trim() === `hello ${short(a.kind)}`) && (await p.locator('.chat .msg.assistant').count()) > 0 }, 15000, 200)
      ok(!!seen, `${n}: its Chat shows your message and its reply`, await p.locator('.chat').innerText().catch(() => ''))
      // Claude Code logs a stopped turn as "[Request interrupted by user]", as if you'd said it: Chat
      // shows it as a quiet line saying it stopped, and its tile the message before it.
      if (a.kind === 'claude') {
        const marks = await p.locator('.chat .msg.user .msg-text').allInnerTexts()
        const stopped = await until(async () => (await p.locator('.chat .chat-event.ev-stopped').count()) > 0, 5000, 200)
        const tile = (await kit.api('/previews'))[a.paneId]?.text || ''
        ok(!!stopped && !marks.some((x) => /Request interrupted/.test(x)) && !/Request interrupted/.test(tile), `${n}: a turn it stopped shows in Chat as a line saying so, not as your message; nor on its tile`, { marks, tile })
      }
    } else {
      const note = p.locator('.chat-term-note')
      const seen = await until(async () => /Replies show in the terminal/.test(await note.innerText().catch(() => '')) && (await p.locator('.chat .msg.assistant .term-reply').allInnerTexts()).some((x) => x.trim() === `Done: hello ${short(a.kind)}`), 15000, 200)
      ok(!!seen, `${n}: its Chat says replies show in the terminal, with your messages and what its terminal showed`, await p.locator('.chat').innerText().catch(() => ''))
      if (!shotTaken) { await shot(p, `${tag}agent-parity-terminal-chat`); shotTaken = true }
      await note.locator('button', { hasText: 'Open Terminal' }).click()
      ok(!!(await until(async () => (await viewNow()) === 'Terminal', 5000, 100)), `${n}: Open Terminal there switches to its terminal`, await viewNow())
    }
    // @screen typed: Computer Use first.
    await box.focus()
    await box.fill('')
    await box.pressSequentially('@screen', { delay: 25 })
    const r = await until(async () => { const x = await rows(); return x[0]?.screen && x[0].badge && x }, 10000, 100) || await rows()
    const can = ['claude', 'codex'].includes(a.kind)
    const only = IS_WIN ? /only Claude Code agents can/ : /only Claude Code and Codex agents can/
    const want = can ? r[0]?.badge === 'Start Again' && /started before it could have the screen tools/.test(r[0].desc) : r[0]?.badge === 'Not available' && (a.kind === 'agy' ? /no way to add a tool for one session/ : only).test(r[0].desc)
    ok(!!r[0]?.screen && r[0].label === 'Computer Use' && want, `${n}: "@screen" typed, Computer Use is the first row, saying ${can ? 'what it needs' : 'why it can\'t have it'}`, r.slice(0, 3))
    if (a.kind === 'gemini') {
      await shot(p, `${tag}agent-parity-screen-row`)
      await box.press('Enter')
      const said = await until(async () => { const t = await p.locator('.composer-stack .comp-note').innerText().catch(() => ''); return only.test(t) && t }, 5000, 100)
      ok(!!said && (await box.inputValue()) === '@screen', 'picked where it can\'t be had: why is said under the box, and nothing goes in', { said, box: await box.inputValue() })
    }
    await box.fill('')
    await p.keyboard.press('Escape')
    // The model menu: its models, its own list a click away, or why it can't be changed here.
    const chip = p.locator('.model-chip').first()
    await chip.click()
    const pop = p.locator('.mpk')
    const menu = await until(async () => { const tx = await pop.locator('.mpk-main').innerText().catch(() => ''); return tx && tx }, 5000, 100) || ''
    const wantModel = MODEL[a.kind] || 'said it can\'t'
    const shows = wantModel === 'switch' || wantModel === 'restart' ? (await pop.locator('.mpk-search input').getAttribute('placeholder')) === 'Search, or type a model name'
      : wantModel === 'said it can\'t' ? /picks its own model\. Bridge AI can't change it from here\./.test(menu) && !(await pop.locator('.mc-picker').count())
      : (await pop.locator('.mc-picker').innerText().catch(() => '')).includes(wantModel.startsWith('its /') ? `Choose in its ${wantModel.slice(4)}` : `Choose in its model list (${wantModel.slice(4)})`) && /switches its model with its own list, in its Terminal tab/.test(menu)
    ok(shows, `${n}: its model menu ${wantModel === 'switch' || wantModel === 'restart' ? 'lists its models' : wantModel === 'said it can\'t' ? 'says Bridge AI can\'t change its model' : 'offers its own model list, in its terminal'}`, menu)
    if (a.kind === 'copilot') {
      await shot(p, `${tag}agent-parity-model-picker`)
      await pop.locator('.mc-picker').click()
      const typed = await until(() => gotBy(a).some((x) => x.text === '/model'), 10000, 150)
      ok(!!typed && !!(await until(async () => (await viewNow()) === 'Terminal', 5000, 100)), 'Copilot CLI: Choose in its /model sends it /model, once, and opens its Terminal tab', { got: gotBy(a).slice(-2), view: await viewNow() })
      await showView(p, a.paneId, 'chat')
    } else if (a.kind === 'amp') {
      await pop.locator('.mc-picker').click()
      const opened = await until(() => eventsOf(a).some((e) => e.ev === 'models'), 10000, 150)
      ok(!!opened && !gotBy(a).some((x) => /^\/model/.test(x.text)) && !!(await until(async () => (await viewNow()) === 'Terminal', 5000, 100)), 'Amp: Choose in its model list presses Ctrl+S, its model selector (no /model sent as a message), and opens its Terminal tab', { events: eventsOf(a), view: await viewNow() })
      await showView(p, a.paneId, 'chat')
    } else if (a.kind === 'goose') {
      await shot(p, `${tag}agent-parity-model-cant`)
      await p.keyboard.press('Escape')
    } else await p.keyboard.press('Escape')
  }
  ok(!errors.length, 'no page errors', errors)
  await ctx.close()

  // ---------- on a phone: Chat made from its terminal, and the terminal a tap away ----------
  {
    const a = ALL.find((x) => x.kind === 'opencode')
    const v = await page(b, kit.url, { mode: 'dark', theme: 'midnight', phone: true })
    await v.p.waitForSelector('.tabbar button', { timeout: 20000 })
    await listening(v.p, 'bridge-open-agent')
    await v.p.evaluate((paneId) => { localStorage.setItem('cc-agent-views', JSON.stringify({ [paneId]: 'chat' })); window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })) }, a.paneId)
    const note = v.p.locator('.chat-term-note')
    const seen = await until(async () => /Replies show in the terminal/.test(await note.innerText().catch(() => '')) && (await v.p.locator('.chat .msg.assistant .term-reply').count()) > 0, 15000, 200)
    ok(!!seen, 'on a phone: its Chat says replies show in the terminal, with what its terminal showed', await v.p.locator('.chat').innerText().catch(() => ''))
    const box = await note.boundingBox()
    ok(!!box && box.x >= 0 && box.x + box.width <= 390 + 1, 'and the note fits the phone', box)
    await shot(v.p, `${tag}agent-parity-terminal-chat-phone`)
    await note.locator('button', { hasText: 'Open Terminal' }).tap()
    ok(!!(await until(async () => (await v.p.evaluate(() => document.querySelector('.console [role="tab"][aria-selected="true"]')?.getAttribute('title') || '')) === 'Terminal', 5000, 100)), 'and Open Terminal there switches to its terminal')
    ok(!v.errors.length, 'no page errors on the phone', v.errors)
    await v.ctx.close()
  }

  // ---------- Two programs called grok ----------
  const grok = ALL.find((a) => a.kind === 'grok')
  if (grok.paneId) {
    const started = (kind, dir) => lines('tui-started.log').filter((x) => x.kind === kind && x.cwd === dir).map((x) => x.args)
    const other = ALL.find((a) => a.kind === 'grok-cli')
    const first = started('grok', grok.dir)[0] || []
    const id = first[first.indexOf('--session-id') + 1]
    ok(first[0] === '--session-id' && first.at(-1) === 'Start grok' && (await agentOf(grok.paneId))?.sessionId === id, 'Grok Build: started in a conversation Bridge AI names, its first message last', first)
    ok(started('grok-cli', other.dir).length === 1 && !started('grok-cli', grok.dir).length && !started('grok', other.dir).length, 'another maker\'s grok, first on your PATH: started as itself, and xAI\'s never in its place, nor it in xAI\'s', lines('tui-started.log').filter((x) => /grok/.test(x.kind)).map((x) => [x.kind, x.cwd]))
    // Waiting on you at its permission prompt; answered, it goes on.
    await send(grok, 'ask npm run deploy')
    ok(!!(await until(async () => (await agentOf(grok.paneId))?.status === 'blocked', 10000, 200)), 'Grok Build: at its permission prompt it waits on you, not working', (await agentOf(grok.paneId))?.status)
    await kit.api(`/agents/${enc(grok.paneId)}/keys`, { keys: ['1'] })
    ok(!!(await until(async () => ['idle', 'done'].includes((await agentOf(grok.paneId))?.status), 15000, 200)), 'answered, it works and is done', (await agentOf(grok.paneId))?.status)
    // A new conversation begun in its terminal: Chat goes on in that one.
    await free(grok)
    await send(grok, '/new')
    await sleep(1000)
    await send(grok, 'hello again')
    const again = await until(async () => { const c = await chat(grok); return has(c.messages, 'user', /^hello again$/) && has(c.messages, 'assistant', /^Done: hello again$/) && c }, 20000, 400) || await chat(grok)
    const now = (await agentOf(grok.paneId))?.sessionId
    ok(!again.terminal && again.messages?.length === 2 && now && now !== id, 'Grok Build: /new, and its Chat goes on in the new conversation, without the one before it', { id, now, terminal: again.terminal, messages: (again.messages || []).map((m) => m.text) })
    // Its model: started again on it, in the same conversation.
    await free(grok)
    const mv = await kit.api(`/agents/${enc(grok.paneId)}/model`, { model: 'grok-4.7' }).catch((e) => ({ error: e.message }))
    const on = await until(() => started('grok', grok.dir).find((x) => x.includes('--resume')), 15000, 200) || []
    ok(on[on.indexOf('--model') + 1] === 'grok-4.7' && on[on.indexOf('--resume') + 1] === now, 'Grok Build: a model picked: started again on it, in the same conversation', { mv, on })
    // A folder with instructions for agents in it: it asks whether you trust it, before anything.
    {
      const dir = path.join(kit.home, 'work', 'grok-asks')
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, 'AGENTS.md'), 'Be brief.\n')
      const out = await kit.api('/agents/launch', { kind: 'grok', cwd: dir, label: 'grok-asks', newSpace: 'grok-asks', prompt: 'Start here' })
      ok(!!(await until(async () => (await agentOf(out.paneId))?.status === 'blocked', 15000, 200)), 'Grok Build asking whether to trust a folder: it waits on you, not idle', (await agentOf(out.paneId))?.status)
      for (const phone of [false, true]) {
        const v = await page(b, kit.url, phone ? { mode: 'dark', theme: 'midnight', phone: true } : { mode: 'light', theme: 'sky' })
        await listening(v.p, 'bridge-open-agent')
        await v.p.evaluate((paneId) => { localStorage.setItem('cc-agent-views', JSON.stringify({ [paneId]: 'chat' })); window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })) }, out.paneId)
        const card = v.p.locator('.blocked-card')
        const has2 = await until(async () => { const x = await card.locator('.blocked-actions .btn').allInnerTexts(); return JSON.stringify(x) === '["Yes, proceed","No, quit"]' }, 15000, 200)
        ok(!!has2, `${phone ? 'on a phone' : 'in Chat'}: what it asks, and its own two answers`, await card.innerText().catch(() => ''))
        await shot(v.p, `${tag}agent-parity-grok-trust${phone ? '-phone' : ''}`)
        if (phone) await card.locator('.btn', { hasText: 'Yes, proceed' }).tap()
        await v.ctx.close()
      }
      const said = await until(async () => { const c = await chat({ ...grok, paneId: out.paneId }); return has(c.messages, 'assistant', /^Done: Start here$/) && c }, 20000, 400)
      ok(!!said && ['idle', 'done'].includes((await agentOf(out.paneId))?.status), 'trusted: it goes on with the message it was started with', (await agentOf(out.paneId))?.status)
    }
    // What it may do without asking.
    for (const [access, flags] of [['edits', '--permission-mode acceptEdits'], ['full', '--always-approve']]) {
      const dir = path.join(kit.home, 'work', `grok-${access}`)
      fs.mkdirSync(dir, { recursive: true })
      const out = await kit.api('/agents/launch', { kind: 'grok', cwd: dir, label: `grok-${access}`, newSpace: `grok-${access}`, access, effort: 'high' }).catch((e) => ({ error: e.message }))
      const args = (await until(() => started('grok', dir)[0], 15000, 200)) || []
      ok(!!out.paneId && args.join(' ').includes(flags) && args[args.indexOf('--effort') + 1] === 'high', `Grok Build with ${access === 'edits' ? 'file edits' : 'everything'} allowed, at an effort: ${flags}`, { out, args })
    }
  }

  // ---------- termchat.js on screens as agents draw them ----------
  const gem = ['', '> fix the header', '', '✦ I changed header.css:', '  • padding 12px', '', '> and the footer', '', '⠋ Thinking… (esc to cancel, 3s)',
    '╭────────────────────╮', '│ >   Type your message or @path/to/file │', '╰────────────────────╯', 'site   no sandbox   gemini (99% context left)'].join('\n')
  const g = repliesFrom(gem, [{ id: 'a', text: 'fix the header' }, { id: 'b', text: 'and the footer' }])
  ok(g.a === 'I changed header.css:\n• padding 12px' && !g.b, 'termchat: a reply between your messages, its mark off and its list kept; one still being worked on has none yet (its working line left out)', g)
  const plainScreen = ['> yes', '● Done: yes', '', '> yes', '● Done again', '─────', '> ', '─────', '  ? for shortcuts'].join('\n')
  const y = repliesFrom(plainScreen, [{ id: 'a', text: 'yes' }, { id: 'b', text: 'yes' }])
  ok(y.a === 'Done: yes' && y.b === 'Done again', 'termchat: the same message twice, each with its own reply, the box and hints left out', y)
  const gone = repliesFrom(['● something else', '> ', '  ? for shortcuts'].join('\n'), [{ id: 'a', text: 'scrolled away' }])
  ok(!Object.keys(gone).length, 'termchat: a message no longer on screen gets no reply made up', gone)
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-2500))
} finally {
  for (const k of kits) k.stop()
  kit.stop()
  await b.close().catch(() => {})
}
process.exit(done().fail ? 1 : 0)
