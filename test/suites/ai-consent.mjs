// Your OK on a phone before what you send goes on to an AI provider (server/aiconsent.js,
// src/aiconsent.js, components/AiConsent.jsx; App Review Guidelines 5.1.1(i) and 5.1.2(i)), in the
// browser named by BRIDGE_TEST_BROWSER, with a stand-in Claude Code (stand-ins/claude.cjs), a
// stand-in OpenAI (stand-ins/model.mjs) and a stand-in Ollama on this computer.
//   As a phone, through the relay (a Node phone on relay/web/link.js): every route that would send
//   what you give it to an agent, a model or a speech service elsewhere is refused until that
//   provider is allowed (409, code 'consent', naming it and what it's for), with nothing done first:
//   the agent gets nothing, no task, no meeting, no model asked. Typing that isn't sent (no Enter),
//   and a model on this computer, aren't asked about. The providers this computer sends to, for the
//   card at setup: its agent's and its models', not Ollama's. Allowed from the phone (kept with when
//   and the phone's name), it goes; asked once per provider, whichever way it's reached; another
//   provider is still asked; several allowed at once, as the card does; taken back, refused again;
//   settings sent the usual way can't allow one. A Smart Summary (from the security review of #517):
//   the gate holds whatever the route's case or a slash at its end; written by Meeting notes' setting
//   alone, so with it on this computer nothing goes to the model a meeting's notes were once written
//   with; and the providers allowed as the phone asked hold for all of it, a setting changed meanwhile.
//   The routes older than it (a summary, several at once, your notes filled in, the follow-up email,
//   who said what, a meeting recorded from the phone): written by Meeting notes' list, its first
//   model on this computer and failing, the next (OpenAI) isn't asked until it's allowed: the meeting
//   says so and where to allow it, or the phone waiting on it is asked; so does the go it has again
//   by itself; once allowed, or asked for on the computer, OpenAI writes it.
//   The computer's own window: nothing refused, and no card or line; ⌘K finds AI Providers in About &
//   Updates, listing the providers with no Allow there.
//   The phone page in the browser, through the relay: opened the first time, one card lists the
//   providers (Anthropic through Claude Code, OpenAI through its API), what goes, how and their
//   privacy policies; Not Now allows none and says so, and it isn't shown again on that phone. The
//   first message then: a small line by the message box (nothing covered, the box free), Details
//   saying what goes, Not Now sends nothing and says so, the message kept in the box; Allow sends it;
//   the next goes without asking; Settings › About & Updates › AI Providers lists each provider,
//   Take Back takes it out, and the phone asks again, by the line. Another phone's first time: Allow
//   on the card lets both go, and nothing is asked after. On a phone's screen, the card's and the
//   line's buttons and links are whole 40 px targets.
//   The demo (dist-demo, no server): the card at its start, then the line at the first message to a
//   made-up agent and at AI Assist's first question; Allow at the start, nothing asked after. Kept in
//   memory only.
//   Cloud Agents (dist-cloud, with a stand-in for the app and the made-up provider APIs): the card at
//   a provider's setup (its key there, or added), the line at its first task with nothing sent until
//   Allow, the OK kept on the phone, and Settings › Cloud Agents listing them.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { startKit, startRelay, startModel, startLocalModel, checks, until, sleep, browser, page, shot, freePort, phoneNotes, phoneSaw, ROOT, TEST, withoutCutOff, listening } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'
import { pageGate } from '../../src/standalone/consent.js'

const { ok, done } = checks('ai-consent')
// The demo's build, made again when its source is newer (run.mjs builds the app's, dist).
const newest = (d) => { let t = 0; const walk = (x) => { const st = fs.statSync(x); if (st.isDirectory()) { for (const e of fs.readdirSync(x)) walk(path.join(x, e)) } else t = Math.max(t, st.mtimeMs) }; walk(path.join(ROOT, d)); return t }
const demoBuilt = (() => { try { return fs.statSync(path.join(ROOT, 'dist-demo', 'index.html')).mtimeMs } catch { return 0 } })()
if (Math.max(newest('src'), newest('shared')) > demoBuilt) spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'demo:build'], { cwd: ROOT, stdio: 'ignore', shell: process.platform === 'win32' })
// ...and Cloud Agents' (dist-cloud), the same way.
const cloudBuilt = (() => { try { return fs.statSync(path.join(ROOT, 'dist-cloud', 'index.html')).mtimeMs } catch { return 0 } })()
if (Math.max(newest('src'), newest('shared')) > cloudBuilt) spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'cloud:build'], { cwd: ROOT, stdio: 'ignore', shell: process.platform === 'win32' })
const relay = await startRelay('ai-consent')
const model = await startModel('ai-consent')
const ollama = await startLocalModel('ai-consent', 'ollama', [{ name: 'llama3.2:3b', context: 131072, loaded: 8192, params: '3.2B' }])
const kit = await startKit('ai-consent', {
  window: true,
  env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile)); return { BRIDGE_COMPUTER_NAME: 'Studio Mac' } },
  config: { home: { on: true }, trials: { 'home-widgets': true }, meetings: { autoSummary: true, nameSpeakers: false }, jobModels: { notes: ['openai:gpt-5'], live: ['openai:gpt-5'], diagrams: ['openai:gpt-5'], tidy: ['openai:gpt-5'], assist: ['openai:gpt-5'] } },
})
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
// What the stand-in Claude Code took in: { session, text, how }, oldest first.
const got = () => { try { return fs.readFileSync(path.join(kit.home, 'claude-got.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const agentOf = async (paneId) => ((await kit.api('/fleet')).agents || []).find((a) => a.paneId === paneId)
const dir = path.join(kit.home, 'billing')
fs.mkdirSync(dir, { recursive: true })
let demo = null
let cloudSite = null
try {
  await kit.api('/setup', { name: 'Tester' })
  ok((await kit.api('/agents/catalog')).some((a) => a.kind === 'claude' && a.installed), 'the stand-in Claude Code is found')
  await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await kit.api('/providers/ollama', { values: { OLLAMA_HOST: ollama.url } }, 'PUT')
  // Tidy what I say, on a model elsewhere (the stand-in OpenAI).
  await kit.api('/settings', { dictation: { tidy: true, tidyModel: 'openai:gpt-5' } }, 'PATCH')
  // An agent that takes messages, started on the computer.
  const ag = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Billing', newSpace: 'Billing', prompt: 'busy 1' })
  const ready = await until(async () => { const a = await agentOf(ag.paneId); return a?.sessionId && ['done', 'idle'].includes(a.status) && a }, 60000, 500)
  ok(!!ready, 'an agent on the stand-in Claude Code, done with its first message', await agentOf(ag.paneId))
  const routine = await kit.api('/routines', { name: 'Morning check', command: 'Check the overnight builds', cwd: dir, kind: 'claude' })
  // An Agent widget on Home (its runs a Scheduled Routine underneath) and a Button, kept on the computer.
  const brief = (await kit.api('/home-widgets', { widget: { title: 'Morning brief', kind: 'agent', view: 'text', prompt: 'A short brief of my day', refresh: { schedule: 'weekdays at 8:00' } } })).widget
  const prep = (await kit.api('/home-widgets', { widget: { title: 'Prep me', kind: 'button', prompt: 'Prep me for my next meeting' } })).widget
  ok(!!(await until(async () => (await kit.api('/relay')).online, 20000)), 'Bridge AI connects to its relay')

  // ---------- as a phone, through the relay ----------
  const phone = await linkAs(relay.url, { code: (await kit.api('/relay/pair', {})).pairing.code, name: 'Pocket', about: { name: 'Pocket' } })
  ok(!phone.refused && typeof phone.request === 'function', 'a phone pairs (a Node phone, through the relay)', phone.refused)
  const ask = (m, u, body) => phone.request(m, u, body)
  const first = await ask('GET', '/api/ai-consent')
  ok(first.status === 200 && first.json?.phone === true && first.json.allowed.length === 0, 'the computer knows the phone is one, and nothing is allowed yet', first)

  const tasks0 = (await kit.api('/chief/tasks')).items?.length ?? 0
  const meetings0 = (await kit.api('/meetings')).meetings?.length ?? 0
  const asked0 = model.asked().length
  // Every route a phone sends through: [method, path, body, provider, feature, what].
  const pane = encodeURIComponent(ag.paneId)
  const GATED = [
    ['POST', `/api/agents/${pane}/prompt`, { text: 'Phone message one' }, 'anthropic', 'agent', "a message to an agent (Claude Code: Anthropic)"],
    ['POST', `/api/agents/${pane}/queue`, { text: 'Phone message held' }, 'anthropic', 'agent', 'a message held for an agent'],
    ['POST', `/api/agents/${pane}/steer`, { text: 'Phone message steered' }, 'anthropic', 'agent', 'a message steered into a working agent (before it\'s interrupted)'],
    ['POST', `/api/agents/${pane}/rewind`, { text: 'Phone message again', back: 1 }, 'anthropic', 'agent', 'a message sent again from an earlier point (before it rewinds)'],
    ['POST', `/api/panes/${pane}/input`, { steps: [{ text: 'Phone typed\r' }] }, 'anthropic', 'agent', 'typing sent in the agent\'s terminal (Enter)'],
    ['POST', `/api/panes/${pane}/text`, { text: 'Phone typed line', enter: true }, 'anthropic', 'agent', 'a line typed in the terminal view'],
    ['POST', `/api/agents/${pane}/keys`, { keys: ['enter'] }, 'anthropic', 'agent', 'Enter, sending what\'s in the agent\'s box'],
    ['POST', '/api/agents/launch', { kind: 'claude', cwd: dir, label: 'Phone agent', prompt: 'Start on the refunds' }, 'anthropic', 'agent', 'a new agent started with something to do'],
    ['POST', '/api/agents/launch', { kind: 'chat', model: 'openai:gpt-5', cwd: dir, prompt: 'Hello there' }, 'openai', 'chat', 'a chat with a model (its own provider)'],
    // Subagents (multisubagent.js): each worker's provider, picked as an agent starts or added after.
    ['POST', '/api/agents/launch', { kind: 'claude', cwd: dir, label: 'Phone agent', subagentModels: [{ kind: 'codex' }] }, 'openai', 'subagent', 'a new agent with a subagent picked (Codex: OpenAI)'],
    ['PUT', `/api/agents/${pane}/subagent-models`, { workers: [{ kind: 'codex' }] }, 'openai', 'subagent', 'a subagent picked for an agent (Codex: OpenAI)'],
    ['POST', '/api/agents/launch', { kind: 'chat', model: 'auto', cwd: dir, prompt: 'Hello Auto' }, 'openai', 'chat', 'a chat on Auto (each provider it may go to, the first in its order first)'],
    ['POST', '/api/chats', { kind: 'claude', prompt: 'A chat from the phone' }, 'anthropic', 'agent', 'a new chat'],
    ['POST', '/api/studio/ask', { agent: 'claude', text: 'Tidy this document' }, 'anthropic', 'studio', 'Ask an agent in Studio'],
    ['POST', `/api/agents/${pane}/handoff`, { to: 'codex' }, 'openai', 'agent', 'a handoff to another kind of agent (Codex: OpenAI)'],
    ['POST', `/api/agents/${pane}/handoff/ask`, { to: 'codex' }, 'anthropic', 'agent', 'the agent asked to write its own handover (its provider reads the conversation)'],
    ['POST', `/api/agents/${pane}/continue`, { account: 'other', nudge: true }, 'anthropic', 'agent', 'an agent nudged to carry on, with a message of Bridge AI\'s'],
    ['POST', '/api/chief/launch', {}, 'anthropic', 'chief', 'the Chief of Staff started'],
    ['POST', '/api/chief/threads', { prompt: 'A new thread' }, 'anthropic', 'chief', 'a new thread with the Chief of Staff'],
    ['POST', '/api/chief/tasks', { title: 'Phone task', send: true }, 'anthropic', 'chief', 'a task sent to the Chief of Staff (none added first)'],
    ['POST', '/api/ideas/i1/send', {}, 'anthropic', 'chief', 'an idea sent to the Chief of Staff'],
    ['POST', '/api/chief/delegate', { kind: 'codex', task: 'Write the tests' }, 'openai', 'chief', 'a helper started'],
    ['POST', `/api/routines/${routine.id || routine.routine?.id}/run`, {}, 'anthropic', 'agent', 'a routine run now'],
    ['POST', '/api/routines', { name: 'Phone routine', command: 'Summarise the day', cwd: dir, kind: 'claude' }, 'anthropic', 'agent', 'a routine made to run later'],
    ['POST', '/api/meetings', { title: 'Phone meeting' }, 'openai', 'meetings', 'a meeting recorded (its notes, written by itself once it ends, go to OpenAI)'],
    ['POST', '/api/meetings/m1/summary', {}, 'openai', 'meetings', 'a meeting\'s notes'],
    ['POST', '/api/meetings/m1/voices', {}, 'openai', 'meetings', 'who said what'],
    ['POST', '/api/meetings/m1/smart', {}, 'openai', 'meetings', 'a meeting\'s Smart Summary'],
    ['POST', '/api/meetings/many/smart', { ids: ['m1'] }, 'openai', 'meetings', 'a Smart Summary across meetings'],
    ['POST', '/api/meetings/m1/transcribe', { engine: 'deepgram' }, 'deepgram', 'speech', 'a meeting transcribed again with a speech service'],
    ['POST', '/api/meetings/bulk', { action: 'summarize', ids: ['m1'] }, 'openai', 'meetings', 'notes for several meetings'],
    ['POST', '/api/meetings/m1/recover', {}, 'openai', 'meetings', 'a meeting cut short recovered (its notes, written by itself after)'],
    ['POST', '/api/meetings/m1/assist', { on: true }, 'openai', 'live', 'live suggestions turned on'],
    ['POST', '/api/meetings/m1/board', { on: true }, 'openai', 'board', 'the live board turned on'],
    ['POST', '/api/meetings/m1/work/k1/agent', { kind: 'claude' }, 'anthropic', 'meetings', 'an action item to an agent'],
    ['POST', '/api/meetings/m1/chief', {}, 'anthropic', 'chief', 'a meeting\'s action items to the Chief of Staff'],
    ['POST', '/api/meetings/m1/handoff', {}, 'openai', 'meetings', 'action items placed by a model'],
    ['POST', '/api/files/insights/x1/ask', { model: 'openai:gpt-5' }, 'openai', 'files', 'AI Assist in a folder'],
    ['POST', '/api/insights/story', { who: 'openai:gpt-5' }, 'openai', 'insights', 'Insights\' report written'],
    ['POST', '/api/consult', { who: 'gpt', via: 'api', prompt: 'What changed?' }, 'openai', null, 'a question put to a model'],
    ['POST', '/api/dictation/tidy', { text: 'so um what I said on the phone' }, 'openai', 'dictation', 'what you dictated, tidied by a model elsewhere'],
    ['POST', '/api/bots/assist', { text: 'A bot for hiring' }, 'openai', 'bot', 'AI Assist setting up a bot'],
    ['POST', '/api/cloud/launch', { provider: 'claude', repo: 'a/b', prompt: 'Fix it' }, 'anthropic', 'cloud', 'a cloud agent started'],
    // Widgets on Home: made from a sentence, and an Agent widget's run, go to the model for quick jobs;
    // a Button's words to Chief of Staff.
    ['POST', '/api/home-widgets/make', { words: 'Pull requests waiting on my review' }, 'openai', 'widgets', 'a widget made from a sentence (the model for quick jobs)'],
    ['POST', `/api/home-widgets/${brief.id}/refresh`, {}, 'openai', 'widgets', 'an Agent widget run now'],
    ['POST', `/api/routines/${brief.routine}/run`, {}, 'openai', 'widgets', 'an Agent widget\'s routine run now (its model, not an agent)'],
    ['POST', `/api/home-widgets/${prep.id}/press`, { button: 0 }, 'anthropic', 'chief', 'a Button\'s words to Chief of Staff'],
  ]
  for (const [m, u, body, want, feature, what] of GATED) {
    const r = await ask(m, u, body)
    ok(r.status === 409 && r.json?.code === 'consent' && r.json.consent?.provider?.id === want && (feature == null || r.json.consent.feature === feature) && /needs your OK/.test(r.json.error || ''),
      `from a phone: ${what}: refused until ${want} is allowed (409, consent)`, { u, status: r.status, json: r.json })
  }
  await sleep(1500)
  ok(!got().some((x) => /Phone (message|typed)/.test(x.text)), 'the agent got none of it', got())
  ok(((await kit.api('/chief/tasks')).items?.length ?? 0) === tasks0, 'no task was added for the Chief of Staff')
  ok(((await kit.api('/meetings')).meetings?.length ?? 0) === meetings0, 'no meeting was started')
  ok(model.asked().length === asked0, 'the stand-in OpenAI was asked nothing', model.asked().slice(asked0))
  ok(!((await kit.api('/fleet')).agents || []).some((a) => /Phone agent/.test(a.title || '')), 'no agent was started')
  {
    // A widget's model is asked about as the one it runs on: with Codex first for quick jobs, which
    // can't answer with its tools off, widgets go to the next that can (Claude Code), so it's
    // Anthropic the phone is asked about, not OpenAI, for one kept to run later too.
    const jobs = (tidy) => kit.api('/settings', { jobModels: { notes: ['openai:gpt-5'], live: ['openai:gpt-5'], diagrams: ['openai:gpt-5'], tidy, assist: ['openai:gpt-5'] } }, 'PATCH')
    const codex = kit.program('codex', fs.readFileSync(path.join(TEST, 'stand-ins', 'codex.cjs'), 'utf8'))
    fs.mkdirSync(path.join(kit.home, '.codex'), { recursive: true })
    fs.writeFileSync(path.join(kit.home, '.codex', 'auth.json'), JSON.stringify({ tokens: { id_token: 'stand-in' } }))
    const creds = path.join(kit.home, '.claude', '.credentials.json')
    fs.mkdirSync(path.dirname(creds), { recursive: true })
    fs.writeFileSync(creds, '{}')
    await kit.api('/agents/catalog')
    await kit.api('/subscriptions?refresh=1')
    await jobs(['cli:codex', 'cli:claude'])
    const listed = (await kit.api('/chat/models?refresh=1')).models.map((m) => m.id)
    const named = []
    for (const [u, body] of [
      ['/api/home-widgets', { widget: { title: 'Evening brief', kind: 'agent', view: 'text', prompt: 'A short brief of my evening', refresh: { schedule: 'weekdays at 18:00' } } }],
      ['/api/home-widgets/make', { words: 'My agents that wait on me' }],
      [`/api/home-widgets/${brief.id}/refresh`, {}],
      [`/api/routines/${brief.routine}/run`, {}],
    ]) { const r = await ask('POST', u, body); named.push({ u, status: r.status, provider: r.json?.consent?.provider?.id, feature: r.json?.consent?.feature }) }
    ok(listed.includes('cli:codex') && listed.includes('cli:claude') && named.every((x) => x.status === 409 && x.provider === 'anthropic' && x.feature === 'widgets'),
      'from a phone, a widget is asked about for the model it runs on: quick jobs on Codex, which can\'t answer with its tools off, so Claude Code (Anthropic), not OpenAI', { listed, named })
    ok(!(await kit.api('/home-widgets')).widgets.some((w) => w.title === 'Evening brief'), 'and the widget isn\'t kept')
    for (const f of [codex, path.join(path.dirname(codex), 'codex.cjs'), path.join(kit.home, '.codex', 'auth.json'), creds]) fs.rmSync(f, { force: true })
    await jobs(['openai:gpt-5'])
    await kit.api('/agents/catalog')
    await kit.api('/subscriptions?refresh=1')
    await kit.api('/chat/models?refresh=1')
  }


  {
    // A Smart Summary from a phone (meetsmart.js; from the security review of #517). The gate holds
    // however the route is written (Express routes "/api/Meetings/x/smart/" there too). Each is
    // written by Meeting notes' setting alone: set to this computer (Ollama), one of a folder's
    // meetings whose notes were once written by OpenAI isn't sent there. And the providers allowed as
    // the phone asked hold for all of it: Meeting notes moved to OpenAI meanwhile, the rest isn't sent.
    const dirOf = (id) => path.join(kit.data, 'meetings', id)
    const mk = async (title, line, folder) => {
      const M = await kit.api('/meetings', { title, call: false })
      await kit.api(`/meetings/${M.id}/stop`, {})
      fs.appendFileSync(path.join(dirOf(M.id), 'transcript.jsonl'), `${JSON.stringify({ src: 'you', t0: 1, t1: 4, text: `${line} Write meeting notes in Markdown.`, engine: 'test' })}\n`)
      await kit.api(`/meetings/${M.id}`, { folder }, 'PATCH')
      return M.id
    }
    const seen = []
    for (const u of ['/api/meetings/m1/Smart', '/api/meetings/m1/smart/', '/api/Meetings/m1/summary', '/api/meetings/many/smart/', '/api/MEETINGS/many/Smart']) {
      const r = await ask('POST', u, { ids: ['m1'] })
      seen.push({ u, status: r.status, provider: r.json?.consent?.provider?.id })
    }
    ok(seen.every((x) => x.status === 409 && x.provider === 'openai'), 'from a phone, a route written with capitals or a slash at the end is held as it is (409, OpenAI)', seen)
    const jobs = (notes) => kit.api('/settings', { jobModels: { notes, live: ['openai:gpt-5'], diagrams: ['openai:gpt-5'], tidy: ['openai:gpt-5'], assist: ['openai:gpt-5'] } }, 'PATCH')
    await kit.api('/settings', { meetings: { autoSummary: false } }, 'PATCH')
    await jobs(['ollama:llama3.2:3b'])
    const A = await mk('Phone standup', 'Standup line.', 'Phone team')
    const B = await mk('Phone board prep', 'PHONE-SMART-SECRET numbers.', 'Phone team')
    const mf = path.join(dirOf(B), 'meeting.json')
    fs.writeFileSync(mf, JSON.stringify({ ...JSON.parse(fs.readFileSync(mf, 'utf8')), summaryModelPick: 'openai:gpt-5' }))
    const secret = () => model.asked(/PHONE-SMART-SECRET/).length
    const before = secret()
    const one = await ask('POST', `/api/meetings/${B}/smart`, {})
    await until(async () => { const m = await kit.api(`/meetings/${B}`); return m.smart && !m.smart.working }, 30000, 300)
    const mm = await ask('POST', '/api/meetings/many/smart', { folder: 'Phone team' })
    await until(async () => !(await kit.api('/meetings/many/smart?folder=Phone%20team').catch((e) => e.j || {})).working, 60000, 300)
    await sleep(500)
    const bModel = JSON.parse(fs.readFileSync(path.join(dirOf(B), 'smart.json'), 'utf8')).model
    ok(one.status === 200 && mm.status === 200 && secret() === before && /^ollama:/.test(bModel || ''), "Meeting notes on this computer: from a phone, a meeting's Smart Summary and its folder's are written here, not by the model its notes were once written with (OpenAI), and nothing is asked", { one: one.status, many: mm.status, sentToOpenAI: secret() - before, bModel })
    void A
    // The providers allowed as the phone asked, for all of it.
    ollama.set([{ name: 'llama3.2:3b', context: 131072, loaded: 8192, params: '3.2B', thinks: true }])
    const C = await mk('Race one', 'Race line.', 'Phone race')
    const D = await mk('Race two', 'RACE-SMART-SECRET numbers.', 'Phone race')
    const race = await ask('POST', '/api/meetings/many/smart', { folder: 'Phone race' })
    await jobs(['openai:gpt-5'])
    await until(async () => !(await kit.api('/meetings/many/smart?folder=Phone%20race').catch((e) => e.j || {})).working, 60000, 300)
    await sleep(500)
    const failed = (await kit.api('/meetings/many/smart?folder=Phone%20race').catch((e) => e.j || {})).error
    ok(race.status === 200 && model.asked(/RACE-SMART-SECRET/).length === 0, "a folder's Smart Summary started from a phone while Meeting notes was on this computer: moved to OpenAI meanwhile, the rest of it isn't sent there", { status: race.status, sentToOpenAI: model.asked(/RACE-SMART-SECRET/).length, failed })
    void C; void D
    // The older routes: the first model of Meeting notes' list is on this computer, so nothing is
    // asked up front, and it fails; the next is OpenAI, which the phone hasn't allowed.
    ollama.set([{ name: 'llama3.2:3b', context: 131072, loaded: 8192, params: '3.2B', fails: true }])
    await jobs(['ollama:llama3.2:3b', 'openai:gpt-5'])
    const got5 = () => model.asked(/FALLBACK-SECRET/).length
    const wrote = (id, want = (m) => m.summaryError || m.summary) => until(async () => { const m = await kit.api(`/meetings/${id}`); return !m.summarizing && want(m) && m }, 30000, 200)
    const heldSaid = /OpenAI wasn't asked instead: not allowed from your phone yet\. Allow it on your phone in Settings › About & Updates › AI Providers, or do this on your computer\./
    const E = await mk('Fallback one', 'FALLBACK-SECRET one.', 'Phone fallback')
    const F = await mk('Fallback two', 'FALLBACK-SECRET two.', 'Phone fallback')
    const sum = await ask('POST', `/api/meetings/${E}/summary`, {})
    const e1 = await wrote(E)
    ok(sum.status === 200 && got5() === 0 && heldSaid.test(e1?.summaryError || ''), "a summary asked for from a phone: its model here fails, and the next in the list (OpenAI, not allowed) isn't asked; the meeting says so, and where to allow it", { status: sum.status, sentToOpenAI: got5(), said: e1?.summaryError })
    const bulk = await ask('POST', '/api/meetings/bulk', { action: 'summarize', ids: [E, F] })
    const f1 = await wrote(F)
    ok(bulk.status === 200 && got5() === 0 && heldSaid.test(f1?.summaryError || ''), 'several summarized at once from a phone: the same', { status: bulk.status, sentToOpenAI: got5(), said: f1?.summaryError })
    const again2 = await until(async () => { const m = await kit.api(`/meetings/${F}`); return m.summaryTries >= 2 && !m.summarizing && m }, 30000, 300)
    ok(!!again2 && got5() === 0 && heldSaid.test(again2.summaryError || ''), "and tried again by itself later, OpenAI still isn't asked", { tries: again2?.summaryTries, sentToOpenAI: got5(), said: again2?.summaryError })
    // One whose notes were once written by OpenAI, among several: asked about, though the first isn't.
    const pf = path.join(dirOf(F), 'meeting.json')
    fs.writeFileSync(pf, JSON.stringify({ ...JSON.parse(fs.readFileSync(pf, 'utf8')), summaryModelPick: 'openai:gpt-5', summaryRetryAt: null }))
    const bulk2 = await ask('POST', '/api/meetings/bulk', { action: 'summarize', ids: [E, F] })
    ok(bulk2.status === 409 && bulk2.json?.consent?.provider?.id === 'openai' && got5() === 0, "several at once, the second with a model of its own that isn't allowed: the phone is asked", bulk2)
    // Ones the phone waits for: it's asked for OpenAI, with nothing sent there.
    await kit.api(`/meetings/${E}/notes`, { text: 'FALLBACK-SECRET budget' }, 'PUT')
    fs.appendFileSync(path.join(dirOf(E), 'transcript.jsonl'), `${JSON.stringify({ src: 'them', t0: 5, t1: 9, text: 'The FALLBACK-SECRET budget is fine.', engine: 'test' })}\n`)
    for (const [u, body, what] of [['fill', {}, 'your notes filled in'], ['followup', {}, 'the follow-up email'], ['speakers', {}, 'who said what on a call'], ['cleanup', {}, 'the transcript cleaned up'], ['ask', { question: 'What about the budget?' }, 'a question about it']]) {
      const r = await ask('POST', `/api/meetings/${E}/${u}`, body)
      ok(r.status === 409 && r.json?.consent?.provider?.id === 'openai' && got5() === 0, `${what}, from a phone: when the model here fails, the phone is asked for OpenAI first (409)`, { status: r.status, json: r.json, sentToOpenAI: got5() })
    }
    // Recorded from the phone: what's written by itself once it ends.
    await kit.api('/settings', { meetings: { autoSummary: true, cleanup: true }, jobModels: { tidy: ['ollama:llama3.2:3b', 'openai:gpt-5'] } }, 'PATCH')
    const began = await ask('POST', '/api/meetings', { title: 'Recorded from the phone', call: false })
    const G = began.json?.id
    if (G) {
      for (const n of [1, 2, 3]) fs.appendFileSync(path.join(dirOf(G), 'transcript.jsonl'), `${JSON.stringify({ src: 'you', t0: n * 5, t1: n * 5 + 3, text: `FALLBACK-SECRET line ${n}. Write meeting notes in Markdown.`, engine: 'test' })}\n`)
      await kit.api(`/meetings/${G}/stop`, {})
    }
    const g1 = G && await wrote(G, (m) => m.summaryError || m.summary)
    ok(!!g1 && got5() === 0 && heldSaid.test(g1.summaryError || '') && heldSaid.test(g1.cleanError || ''), "a meeting recorded from the phone: its cleanup and its notes, by themselves once it ends, aren't sent to OpenAI either", { sentToOpenAI: got5(), said: g1 && [g1.summaryError, g1.cleanError], began: G ? null : began })
    // The same on the computer: OpenAI writes it, as it always did.
    await kit.api(`/meetings/${E}/summary`, {})
    const e2 = await wrote(E, (m) => m.summary && !m.summaryError)
    ok(!!e2 && e2.summaryModel === 'openai:gpt-5' && got5() > 0, 'asked for on the computer: OpenAI writes it, as before', { model: e2?.summaryModel, error: e2?.summaryError })
    // And once allowed on the phone.
    await ask('POST', '/api/ai-consent', { provider: { id: 'openai', name: 'OpenAI', via: 'the OpenAI API' }, feature: 'meetings' })
    if (G) await ask('POST', `/api/meetings/${G}/summary`, {})
    const g2 = G && await wrote(G, (m) => m.summary && !m.summaryError)
    ok(!!g2 && g2.summaryModel === 'openai:gpt-5', 'allowed on the phone, and asked again there: OpenAI writes it', { model: g2?.summaryModel, error: g2?.summaryError })
    await kit.api('/ai-consent/openai', null, 'DELETE')
    await kit.api('/settings', { meetings: { cleanup: null } }, 'PATCH').catch(() => {})
    await jobs(['openai:gpt-5'])
    ollama.set([{ name: 'llama3.2:3b', context: 131072, loaded: 8192, params: '3.2B' }])
    await kit.api('/settings', { meetings: { autoSummary: true } }, 'PATCH')
  }

  // Not sent, so not asked: typing with no Enter (the live mirror of what you write), a first-run
  // screen's answer; and a model on this computer.
  const typing = await ask('POST', `/api/panes/${pane}/input`, { steps: [{ text: 'draft' }] })
  ok(typing.status === 200, 'typing that isn\'t sent (no Enter) isn\'t refused', typing)
  const local = await ask('POST', '/api/consult', { who: 'local', prompt: 'Is this kept here?' })
  ok(local.status === 200 && !local.json?.code, 'a model on this computer (Ollama) is never asked about', local)
  // The providers this computer sends to, for the card a phone shows once at setup: its agent's
  // (Anthropic, through Claude Code) and its models' (OpenAI, through its API), each once; not
  // Ollama, on this computer.
  const uses = await ask('GET', '/api/ai-consent?uses=1')
  const usesIds = (uses.json?.uses || []).map((x) => x.id)
  ok(uses.status === 200 && uses.json.uses.some((x) => x.id === 'anthropic' && x.via.includes('Claude Code')) && uses.json.uses.some((x) => x.id === 'openai' && x.via.includes('the OpenAI API'))
    && !usesIds.some((id) => /ollama/.test(id)) && new Set(usesIds).size === usesIds.length, 'the providers this computer sends to, for the card at setup: Anthropic through Claude Code, OpenAI through its API, each once, and not Ollama', uses.json)

  // Allowed from the phone: kept with when, from which device, through what.
  const allow = await ask('POST', '/api/ai-consent', { provider: { id: 'anthropic', name: 'Anthropic', via: 'Claude Code' }, feature: 'agent' })
  const kept = allow.json?.allowed?.find((x) => x.id === 'anthropic')
  ok(allow.status === 200 && kept && kept.device === 'Pocket' && kept.via === 'Claude Code' && Date.now() - Date.parse(kept.at) < 60000, 'allowed from the phone: kept on the computer with when, the phone\'s name and through what', allow.json)
  ok(!!JSON.parse(fs.readFileSync(path.join(kit.data, 'config.json'), 'utf8')).aiConsent?.anthropic?.at, 'in the computer\'s settings (config.json aiConsent)')
  const sent = await ask('POST', `/api/agents/${pane}/prompt`, { text: 'Phone message two' })
  ok(sent.status === 200, 'then the message goes', sent)
  ok(!!(await until(() => got().some((x) => x.text === 'Phone message two'), 30000, 300)), 'and the agent gets it')
  // An agent with a subagent picked (from the computer's window): a message from the phone is asked
  // about for the worker's provider too, as what's sent may go on to it.
  await kit.app(`/agents/${pane}/subagent-models`, { workers: [{ kind: 'codex' }] }, 'PUT')
  const toWorker = await ask('POST', `/api/agents/${pane}/prompt`, { text: 'Phone message for its subagent' })
  ok(toWorker.status === 409 && toWorker.json?.consent?.provider?.id === 'openai' && toWorker.json.consent.feature === 'subagent', 'a message to an agent with a subagent picked: its worker\'s provider asked about too (Codex: OpenAI)', toWorker.json)
  await kit.app(`/agents/${pane}/subagent-models`, { workers: [] }, 'PUT')
  // Once per provider, however it's reached.
  const chat = await ask('POST', '/api/chats', { kind: 'claude', prompt: 'busy 1' })
  ok(chat.status === 200, 'Anthropic again, through a new chat: not asked again', chat)
  const other = await ask('POST', '/api/consult', { who: 'gpt', via: 'api', prompt: 'And now?' })
  ok(other.status === 409 && other.json?.consent?.provider?.id === 'openai', 'another provider (OpenAI) is still asked about', other.json)
  // Settings sent the usual way can't allow one.
  await kit.api('/settings', { aiConsent: { openai: { name: 'OpenAI', at: new Date().toISOString() } } }, 'PATCH')
  const still = await ask('POST', '/api/consult', { who: 'gpt', via: 'api', prompt: 'And now?' })
  ok(still.status === 409, 'a settings change can\'t allow a provider: only the phone\'s OK does', still.json)
  // Taken back (here, on the computer): the phone is asked again.
  const back = await kit.api('/ai-consent/anthropic', null, 'DELETE')
  ok(!back.allowed.some((x) => x.id === 'anthropic'), 'taken back on the computer')
  const again = await ask('POST', `/api/agents/${pane}/prompt`, { text: 'Phone message three' })
  ok(again.status === 409 && again.json?.consent?.provider?.id === 'anthropic', 'and the phone is asked again', again.json)
  // Several at once, as the card at setup allows every one it lists.
  const many = await ask('POST', '/api/ai-consent', { providers: [{ id: 'anthropic', name: 'Anthropic', via: ['Claude Code'] }, { id: 'openai', name: 'OpenAI', via: ['the OpenAI API'] }] })
  ok(many.status === 200 && many.json.allowed.length === 2 && many.json.allowed.every((x) => x.device === 'Pocket' && x.via), 'several allowed at once, as the card at setup does: each kept, with the phone\'s name and through what', many.json)
  for (const id of ['anthropic', 'openai']) await kit.api(`/ai-consent/${id}`, null, 'DELETE')
  const bad = await ask('POST', '/api/ai-consent', { providers: [{ id: 'anthropic', name: 'Anthropic' }, { id: 'Not a provider!', name: 'x' }] })
  ok(bad.status >= 400 && !(await kit.api('/ai-consent')).allowed.length, 'one among them that isn\'t a provider: none is allowed', bad)
  phone.close()

  // ---------- the computer's own window ----------
  const here = await kit.api(`/agents/${pane}/prompt`, { text: 'From the computer' })
  ok(!!here.ok || !!here.queued, 'on the computer itself, a message goes with nothing asked', here)
  ok(!!(await until(() => got().some((x) => x.text === 'From the computer'), 30000, 300)), 'and the agent gets it')
  const hereModel = await kit.api('/dictation/tidy', { text: 'so um the computer tidies this' }).catch((e) => ({ error: e.message, j: e.j }))
  ok(!hereModel.error && model.asked().length > asked0, 'and a model elsewhere (OpenAI, tidying what you said) is asked with nothing asked of you', hereModel)
  {
    const { ctx, p, errors } = await page(b, kit.url)
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await listening(p, 'bridge-open-agent')
    await p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), ag.paneId)
    await p.locator('.composer textarea').waitFor({ timeout: 20000 })
    await p.locator('.composer textarea').fill('Desktop message')
    await p.locator('.composer-stack .send').click()
    ok(!!(await until(() => got().some((x) => x.text === 'Desktop message'), 30000, 300)), 'in the computer\'s window: the message goes')
    ok(!(await p.locator('.aic-card, .aic-line').count()), 'with no card or line asking, then or at the start')
    // Its Settings: About & Updates › AI Providers, found with ⌘K, lists the providers this
    // computer sends to, none allowed now, and no Allow here: the OK is the phone's to give.
    await p.keyboard.press('ControlOrMeta+K')
    await p.locator('.pal-input input').fill('AI Providers')
    await p.waitForTimeout(400)
    await p.keyboard.press('Enter')
    const sec = p.locator('[data-setting="ai-providers"]')
    await sec.waitFor({ timeout: 10000 }).catch(() => {})
    const tab = await p.locator('.modal.settings .st-head h3').innerText().catch(() => '')
    const text = async () => (await sec.innerText().catch(() => '')).replace(/\s+/g, ' ')
    const listed = await until(async () => { const r = await text(); return /Anthropic/.test(r) && /OpenAI/.test(r) && r }, 10000) || await text()
    ok(tab === 'About & Updates' && /AI Providers/.test(listed) && /Anthropic through Claude Code · not allowed: your phone asks/.test(listed) && /OpenAI through the OpenAI API · not allowed: your phone asks/.test(listed) && !(await sec.locator('button', { hasText: /^Allow$/ }).count()),
      '⌘K finds AI Providers, in About & Updates: the providers this computer sends to, none allowed, with no Allow on the computer', listed)
    ok(errors.length === 0, 'no page errors on the computer', errors)
    await ctx.close()
  }

  // ---------- the phone page, through the relay ----------
  // A phone opening Bridge AI here for the first time is asked once, up front, on one card that
  // lists the providers this computer sends to. One not allowed then is asked about at its first
  // use by a small line by the message box: nothing covered, nothing sent before Allow.
  const norm = (x) => String(x || '').replace(/\s+/g, ' ')
  const phonePage = async () => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ...(which === 'chromium' ? { isMobile: true } : {}), hasTouch: true, deviceScaleFactor: 2 })
    await ctx.addInitScript(() => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })) } catch { /* no storage */ } })
    await phoneNotes(ctx)
    const p = await ctx.newPage()
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.goto(`${relay.url}/#pair=${(await kit.api('/relay/pair', {})).pairing.code}`)
    await p.locator('#pair-go').click({ timeout: 15000 })
    const frame = () => p.frames().find((f) => f !== p.mainFrame() && f.url().startsWith(relay.url))
    const opened = await until(() => frame()?.locator('.tabbar button').count(), 40000)
    if (!opened) console.log('the phone page, as far as it got:', JSON.stringify({ frames: p.frames().map((f) => f.url()), page: await phoneSaw(p) }))
    return { ctx, p, errors, f: opened ? frame() : null }
  }
  // Each button and link a whole 40 px target, on the screen.
  const targets = (loc) => loc.locator('button, a').evaluateAll((l) => l.map((e) => { const r = e.getBoundingClientRect(); return { t: e.innerText.trim(), h: Math.round(r.height), inside: r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 } }))
  {
    const { ctx, p, errors, f } = await phonePage()
    ok(!!f, 'paired in the browser: the phone page shows Bridge AI from the computer')
    if (!f) throw new Error('the phone page didn\'t open Bridge AI')

    // ---- At setup: one card ----
    const card = f.locator('.aic-card')
    await card.waitFor({ timeout: 15000 }).catch(() => {})
    const says = norm(await card.innerText().catch(() => ''))
    ok(/Allow these AI providers\?/.test(says) && /Anthropic Claude Code/.test(says) && /OpenAI the OpenAI API/.test(says) && !/Ollama/.test(says) && /What goes: the messages you write and the files and photos you attach/.test(says)
      && /from this phone to your computer, end-to-end encrypted/.test(says) && /Nothing goes to them until you allow it/.test(says) && /Settings › About & Updates › AI Providers/.test(says),
    'opened here for the first time: one card, up front, listing the providers this computer sends to (Anthropic through Claude Code, OpenAI through its API; not Ollama, on this computer), what goes, how, and where it\'s changed', says)
    const links = await card.locator('a').evaluateAll((l) => l.map((a) => ({ text: a.innerText.trim(), label: a.getAttribute('aria-label') || '', href: a.href })))
    ok(links.some((l) => /Anthropic's privacy policy/.test(l.label) && /anthropic\.com\/legal\/privacy/.test(l.href)) && links.some((l) => /OpenAI's privacy policy/.test(l.label) && /openai\.com\/policies\/privacy-policy/.test(l.href)) && links.some((l) => l.text === "Bridge AI's privacy policy" && /PRIVACY\.md#ai-providers-and-your-phone$/.test(l.href)),
      'it links each one\'s privacy policy, and Bridge AI\'s', links)
    const sizes = await targets(card)
    ok(sizes.length >= 5 && sizes.every((x) => x.h >= 40 && x.inside), 'on a phone, each button and link on it is a whole 40 px target on the screen', sizes)
    ok((await f.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 1, 'nothing wider than the phone')
    await sleep(500) // (once it has faded in)
    await shot(p, `${tag}ai-consent-setup-card`)
    ok(!(await kit.api('/ai-consent')).allowed.length, 'nothing is allowed while it asks')
    // Not Now: none allowed, and said so.
    await card.locator('button', { hasText: 'Not Now' }).click()
    const said = f.locator('.aic-said')
    await said.waitFor({ timeout: 5000 }).catch(() => {})
    ok(/Nothing goes to them until you allow it\. You're asked again the first time something would go to one/.test(await said.innerText().catch(() => '')) && !(await card.count()) && !(await kit.api('/ai-consent')).allowed.length,
      'Not Now: nothing allowed, and it says when it asks again', await said.innerText().catch(() => ''))
    await said.locator('button').click().catch(() => {})
    // Asked once on this device: opened again, no card.
    const frameNow = () => p.frames().find((x) => x !== p.mainFrame() && x.url().startsWith(relay.url))
    await f.evaluate(() => location.reload())
    const back = await until(() => frameNow()?.locator('.tabbar button').count(), 40000)
    const g = frameNow() || f
    await sleep(4000)
    ok(!!back && !(await g.locator('.aic-card').count()), 'opened again on this phone: no card, it was asked once', !!back)

    // ---- At first use: the line ----
    await g.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), ag.paneId)
    const box = g.locator('.composer textarea')
    await box.waitFor({ timeout: 20000 })
    const line = g.locator('.aic-line')
    const send = async (text) => { await box.fill(text); await g.locator('.composer-stack .send').click() }
    await send('Browser message one')
    await line.waitFor({ timeout: 15000 }).catch(() => {})
    const lsays = norm(await line.innerText().catch(() => ''))
    ok(/Claude Code sends this message to Anthropic\./.test(lsays) && /Not Now/.test(lsays) && /Allow/.test(lsays), 'the first message: a small line says Claude Code sends it to Anthropic, with Allow and Not Now', lsays)
    ok(!(await g.locator('.aic-back, .aic-card, .aic-sheet').count()), 'not a sheet or a card: nothing is covered')
    const by = await g.evaluate(() => {
      const l = document.querySelector('.aic-line')?.getBoundingClientRect()
      const c = document.querySelector('.composer-stack')?.getBoundingClientRect()
      const t = document.querySelector('.composer textarea')?.getBoundingClientRect()
      const at = t && document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2)
      return l && c && { gap: Math.round(c.top - l.bottom), inside: l.left >= 0 && l.right <= innerWidth + 1 && l.top >= 0, box: at?.tagName || null }
    })
    ok(!!by && by.gap >= 0 && by.gap <= 16 && by.inside && by.box === 'TEXTAREA', 'it\'s by the message box, just above it, and the box is free to use', by)
    const lsizes = await targets(line)
    ok(lsizes.length >= 3 && lsizes.every((x) => x.h >= 40 && x.inside), 'on a phone, its buttons are whole 40 px targets', lsizes)
    await sleep(500)
    await shot(p, `${tag}ai-consent-line`)
    await sleep(800)
    ok(!got().some((x) => x.text === 'Browser message one'), 'nothing has gone while it asks')
    // Details: what's sent, to whom, how, and the privacy policies.
    await line.locator('button', { hasText: 'Details' }).click()
    const more = norm(await line.innerText().catch(() => ''))
    const llinks = await line.locator('a').evaluateAll((l) => l.map((a) => ({ text: a.innerText.trim(), href: a.href })))
    ok(/The message you write, and the files and photos you attach to it/.test(more) && /Anthropic, through Claude Code, a third-party AI service outside Bridge AI/.test(more) && /end-to-end encrypted/.test(more)
      && llinks.some((l) => /Anthropic's privacy policy/.test(l.text) && /anthropic\.com/.test(l.href)) && llinks.some((l) => l.text === 'Privacy policy'), 'Details: what\'s sent, who gets it and how, with the privacy policies', { more, llinks })
    await shot(p, `${tag}ai-consent-line-details`)
    // Not Now: nothing sent, said so where the line was, the message kept.
    await line.locator('button', { hasText: 'Not Now' }).click()
    const not = g.locator('.aic-said')
    await not.waitFor({ timeout: 5000 }).catch(() => {})
    ok(/Not sent\. You chose Not Now, so nothing went to Anthropic/.test(await not.innerText().catch(() => '')), 'Not Now: it says nothing was sent', await not.innerText().catch(() => ''))
    ok((await box.inputValue()) === 'Browser message one', 'and the message is still in the box', await box.inputValue())
    await sleep(1500)
    ok(!got().some((x) => x.text === 'Browser message one') && !(await kit.api('/ai-consent')).allowed.length, 'the agent got nothing, and nothing is allowed')
    await shot(p, `${tag}ai-consent-not-now`)
    // Again, and Allow: it goes, once.
    await g.locator('.composer-stack .send').click()
    await line.waitFor({ timeout: 15000 }).catch(() => {})
    ok(await line.count() === 1, 'sent again, it asks again')
    await line.locator('button', { hasText: /^Allow$/ }).click()
    ok(!!(await until(() => got().filter((x) => x.text === 'Browser message one').length === 1, 30000, 300)), 'Allow: what was waiting goes, once')
    const list = (await kit.api('/ai-consent')).allowed
    ok(list.length === 1 && list[0].id === 'anthropic' && typeof list[0].device === 'string' && list[0].device.length > 0, 'the computer keeps the OK, with the device it came from', list)
    await until(async () => !(await line.count()), 5000)
    await sleep(2500)
    await send('Browser message two')
    ok(!!(await until(() => got().some((x) => x.text === 'Browser message two'), 30000, 300)), 'the next message goes')
    ok(!(await line.count()), 'with nothing asked: once per provider')

    // Settings › About & Updates › AI Providers, on the phone: listed, and taken back.
    await g.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'ai-providers' } })))
    const sec = g.locator('[data-setting="ai-providers"]')
    await sec.waitFor({ timeout: 15000 }).catch(() => {})
    await sec.scrollIntoViewIfNeeded().catch(() => {})
    // (The providers come a moment after the section: its heading and words first.)
    const listed = (r) => /Anthropic through Claude Code · allowed on .* · from /.test(r) && /OpenAI through the OpenAI API · not allowed: asked before anything goes to it/.test(r)
    const rowNow = async () => norm(await sec.innerText().catch(() => ''))
    const row = (await until(async () => { const r = await rowNow(); return listed(r) && r }, 10000)) || await rowNow()
    ok(listed(row) && await sec.locator('.aip-allow').count() === 1, 'Settings lists each provider: Anthropic, through Claude Code, the day it was allowed and from where; OpenAI not allowed, with Allow on the phone', row)
    await shot(p, `${tag}ai-consent-settings`)
    await sec.locator('button', { hasText: 'Take Back' }).click()
    ok(!!(await until(async () => !(await kit.api('/ai-consent')).allowed.length, 10000)), 'Take Back: it\'s gone from the computer')
    await p.keyboard.press('Escape')
    await g.evaluate(() => document.querySelector('.modal.settings .win-btn[aria-label="Close"], .settings .st-close')?.click())
    await g.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), ag.paneId)
    await box.waitFor({ timeout: 20000 })
    await send('Browser message three')
    await line.waitFor({ timeout: 15000 }).catch(() => {})
    ok(await line.count() === 1 && !(await g.locator('.aic-card').count()), 'taken back, the phone asks again, by the line')
    await line.locator('button', { hasText: 'Not Now' }).click()
    // WebKit reports a request to the API cut off as the page moves on ("… due to access control checks"): not the page's error.
    ok(withoutCutOff(errors).length === 0, 'no page errors on the phone', errors)
    await ctx.close()
  }
  {
    // Another phone, the first time: Allow on the card lets both go, and nothing is asked after.
    const { ctx, p, errors, f } = await phonePage()
    const card = f?.locator('.aic-card')
    await card?.waitFor({ timeout: 15000 }).catch(() => {})
    const says = norm(await card?.innerText().catch(() => ''))
    ok(/Anthropic/.test(says) && /OpenAI/.test(says), 'another phone, opened here for the first time: the card, listing both', says)
    await card.locator('button', { hasText: /^Allow$/ }).click()
    const both = await until(async () => { const l = (await kit.api('/ai-consent')).allowed; return l.length === 2 && l }, 10000)
    ok(!!both && both.some((x) => x.id === 'anthropic' && x.via === 'Claude Code') && both.some((x) => x.id === 'openai') && both.every((x) => x.device && Date.now() - Date.parse(x.at) < 60000), 'Allow: both kept on the computer, with when and the phone it came from', both || (await kit.api('/ai-consent')).allowed)
    ok(!!(await until(async () => !(await f.locator('.aic-card, .aic-said').count()), 5000)), 'and the card goes, with nothing more to say')
    await f.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), ag.paneId)
    const box = f.locator('.composer textarea')
    await box.waitFor({ timeout: 20000 })
    await box.fill('Browser message four')
    await f.locator('.composer-stack .send').click()
    ok(!!(await until(() => got().some((x) => x.text === 'Browser message four'), 30000, 300)), 'a message then goes')
    ok(!(await f.locator('.aic-line').count()), 'with nothing asked')
    ok(errors.length === 0, 'no page errors on the other phone', errors)
    await ctx.close()
  }

  // ---------- the demo ----------
  const DIR = path.join(ROOT, 'dist-demo')
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' }
  const port = await freePort()
  demo = http.createServer((req, res) => {
    let file = path.join(DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname))
    if (!file.startsWith(DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIR, 'index.html')
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' })
    fs.createReadStream(file).pipe(res)
  }).listen(port, '127.0.0.1')
  ok(fs.existsSync(path.join(DIR, 'index.html')), 'dist-demo is built (npm run demo:build)')
  const demoCard = async (p) => {
    const card = p.locator('.aic-card')
    await card.waitFor({ timeout: 10000 }).catch(() => {})
    return { card, says: norm(await card.innerText().catch(() => '')) }
  }
  {
    // As App Review's notes say: Try the demo. At its start, the card; then Chief, a message (the
    // Chief of Staff, on Claude Code), asked about by the line after Not Now.
    const { ctx, p, errors } = await page(b, `http://127.0.0.1:${port}/?clean=1`, { phone: true, mic: false })
    await p.waitForSelector('.tabbar button', { timeout: 20000 })
    const { card, says } = await demoCard(p)
    ok(/Allow these AI providers\?/.test(says) && /Anthropic Claude Code/.test(says) && /OpenAI Codex, the OpenAI API/.test(says) && /This is the demo: nothing is actually sent/.test(says),
      'the demo: at its start, the card, listing the providers of its agents (Claude Code, Codex) and of AI Assist, and that nothing is actually sent', says)
    await sleep(500) // (once it has faded in)
    await shot(p, `${tag}ai-consent-demo-card`)
    await card.locator('button', { hasText: 'Not Now' }).click()
    await p.locator('.aic-said button').click().catch(() => {})
    await p.locator('.tabbar button', { hasText: 'Chief' }).click()
    const box = p.locator('.composer textarea')
    await box.waitFor({ timeout: 20000 })
    await box.fill('What needs me today?')
    await p.locator('.composer-stack .send').click()
    const line = p.locator('.aic-line')
    await line.waitFor({ timeout: 10000 }).catch(() => {})
    ok(/Claude Code sends this message to Anthropic\./.test(norm(await line.innerText().catch(() => ''))) && !(await p.locator('.aic-back').count()), 'then the first message to the made-up Chief of Staff: the line, naming its provider, nothing covered', await line.innerText().catch(() => ''))
    await sleep(500)
    await shot(p, `${tag}ai-consent-demo-agent`)
    await line.locator('button', { hasText: 'Not Now' }).click()
    ok(/Not sent\. You chose Not Now, so nothing went to Anthropic/.test(await p.locator('.aic-said').innerText().catch(() => '')) && (await box.inputValue()) === 'What needs me today?', 'Not Now in the demo: nothing sent, said so, the message kept')
    await p.locator('.composer-stack .send').click()
    await line.waitFor({ timeout: 10000 }).catch(() => {})
    await line.locator('button', { hasText: /^Allow$/ }).click()
    ok(!!(await until(async () => /What needs me today\?/.test(await p.locator('.console').innerText().catch(() => '')), 10000)), 'Allow: the message goes to the made-up Chief of Staff')
    await box.fill('And tomorrow?')
    await p.locator('.composer-stack .send').click()
    await sleep(800)
    ok(!(await line.count()), 'the next message, nothing asked')
    // Settings lists it, as the demo keeps it.
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'ai-providers' } })))
    const sec = p.locator('[data-setting="ai-providers"]')
    await sec.waitFor({ timeout: 10000 }).catch(() => {})
    ok(!!(await until(async () => /Anthropic through Claude Code · allowed on/.test(norm(await sec.innerText().catch(() => ''))), 8000)), 'the demo\'s Settings lists it', await sec.innerText().catch(() => ''))
    ok(errors.length === 0, 'no page errors in the demo', errors)
    await ctx.close()
  }
  {
    // AI Assist's first question about a meeting, in a fresh demo (Not Now at its start): the line
    // names OpenAI, the model AI Assist answers with, and what goes.
    const { ctx, p, errors } = await page(b, `http://127.0.0.1:${port}/?clean=1&m=studio`, { phone: true, mic: false })
    await p.waitForSelector('.tabbar button', { timeout: 20000 })
    const { card } = await demoCard(p)
    await card.locator('button', { hasText: 'Not Now' }).click().catch(() => {})
    await p.locator('.aic-said button').click().catch(() => {})
    await p.locator('.tabbar button', { hasText: 'Meetings' }).click()
    await p.locator('.mt-row-open', { hasText: 'Checkout launch sync' }).first().click({ timeout: 10000 })
    const input = p.locator('.mt-askbox input')
    await input.waitFor({ timeout: 10000 })
    await input.fill('What did we decide?')
    await input.press('Enter')
    const line = p.locator('.aic-line')
    await line.waitFor({ timeout: 10000 }).catch(() => {})
    await line.locator('button', { hasText: 'Details' }).click().catch(() => {})
    const says = norm(await line.innerText().catch(() => ''))
    ok(/This goes to OpenAI, through the OpenAI API\./.test(says) && /The meeting's transcript and your notes/.test(says), 'the demo: AI Assist\'s first question, by the line, naming its model\'s provider and what goes (the meeting\'s transcript and your notes)', says)
    await sleep(500)
    await shot(p, `${tag}ai-consent-demo-assist`)
    await line.locator('button', { hasText: /^Allow$/ }).click()
    ok(!!(await until(async () => /this answer is made up/.test(await p.locator('.mt-ask').innerText().catch(() => '')), 10000)), 'Allow: AI Assist answers (made up, and saying so)')
    ok(errors.length === 0, 'no page errors in the demo', errors)
    await ctx.close()
  }
  {
    // Allow at the demo's start: nothing asked after.
    const { ctx, p, errors } = await page(b, `http://127.0.0.1:${port}/?clean=1`, { phone: true, mic: false })
    await p.waitForSelector('.tabbar button', { timeout: 20000 })
    const { card } = await demoCard(p)
    await card.locator('button', { hasText: /^Allow$/ }).click()
    await p.locator('.tabbar button', { hasText: 'Chief' }).click()
    const box = p.locator('.composer textarea')
    await box.waitFor({ timeout: 20000 })
    await box.fill('Anything urgent?')
    await p.locator('.composer-stack .send').click()
    ok(!!(await until(async () => /Anything urgent\?/.test(await p.locator('.console').innerText().catch(() => '')), 10000)) && !(await p.locator('.aic-line').count()), 'Allow at the demo\'s start: a message to the Chief of Staff goes with nothing asked')
    ok(errors.length === 0, 'no page errors in the demo', errors)
    await ctx.close()
  }

  // ---------- Cloud Agents on the phone (dist-cloud, with a stand-in for the app) ----------
  // The app's side (src/cloud/native.js): keys, storage, and each request to a provider, which the
  // stand-in hands to the made-up provider APIs the demo uses (src/demo/clouds.js).
  const CDIR = path.join(ROOT, 'dist-cloud')
  const cport = await freePort()
  cloudSite = http.createServer((req, res) => {
    const at = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    let file = at === '/__clouds.js' ? path.join(ROOT, 'src', 'demo', 'clouds.js') : path.join(CDIR, at)
    if (at !== '/__clouds.js' && (!file.startsWith(CDIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory())) file = path.join(CDIR, 'index.html')
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' })
    fs.createReadStream(file).pipe(res)
  }).listen(cport, '127.0.0.1')
  ok(fs.existsSync(path.join(CDIR, 'index.html')), 'dist-cloud is built (npm run cloud:build)')
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ...(which === 'chromium' ? { isMobile: true } : {}), hasTouch: true, deviceScaleFactor: 2 })
    await ctx.addInitScript(() => {
      try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })) } catch { /* no storage */ }
      const s = { keys: { cursor: { set: true, last4: 'test' } }, state: {}, rev: 0, sent: [] }
      window.__app = s
      const AUTH = { cursor: 'authorization', copilot: 'authorization', jules: 'x-goog-api-key', claude: 'x-api-key' }
      let clouds = null
      window.bridgeCloudStub = async (op, a = {}) => {
        if (op === 'config') return { keys: s.keys, state: s.state, rev: s.rev, background: false }
        if (op === 'setKey') { s.keys[a.slot] = { set: true, last4: String(a.key).slice(-4) }; return { keys: s.keys } }
        if (op === 'removeKey') { delete s.keys[a.slot]; delete s.state[a.slot]; return { keys: s.keys } }
        if (op === 'save') { s.state[a.provider] = a.state; s.rev++; return { rev: s.rev } }
        if (op === 'load') return { state: s.state, rev: s.rev }
        if (op === 'fetch') {
          if ((a.method || 'GET') !== 'GET') s.sent.push({ provider: a.provider, method: a.method, url: a.url })
          try {
            clouds ||= (await import('/__clouds.js')).createClouds({ pace: 20 })
            const key = AUTH[a.provider] || 'authorization'
            const r = await clouds.fetch(a.url, { method: a.method, headers: { ...(a.headers || {}), [key]: key === 'authorization' ? 'Bearer test-key' : 'test-key' }, body: a.body })
            return { status: r.status, headers: { 'content-type': 'application/json' }, body: await r.text() }
          } catch (e) { s.errors = [...(s.errors || []), String(e?.message || e)]; return { status: 0, error: String(e?.message || e) } }
        }
        return {}
      }
    })
    const p = await ctx.newPage()
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.goto(`http://127.0.0.1:${cport}/`)
    const card = p.locator('.aic-card')
    await card.waitFor({ timeout: 15000 }).catch(() => {})
    const says = norm(await card.innerText().catch(() => ''))
    ok(/Allow Cursor\?/.test(says) && /Cursor cloud agents/.test(says) && /Tasks you give cloud agents go from this phone to Cursor, outside Bridge AI/.test(says) && /Nothing goes to Cursor until you allow it/.test(says) && /straight from this phone/.test(says) && /Settings › Cloud Agents/.test(says),
      'Cloud Agents with a key for Cursor: the card, at its setup, naming Cursor and what goes, straight from this phone', says)
    await sleep(500)
    await shot(p, `${tag}ai-consent-cloud-card`)
    await card.locator('button', { hasText: 'Not Now' }).click()
    await p.locator('.aic-said button').click().catch(() => {})
    // A task to Cursor: the line, and nothing goes until Allow.
    await p.locator('.cl-new').click({ timeout: 15000 })
    await p.locator('.na-pick input[aria-label="Repository"]').fill('acme/shop')
    await p.locator('.na-field textarea').fill('Add a dark mode toggle')
    await p.locator('.modal-foot .btn.primary').click()
    const line = p.locator('.aic-line')
    await line.waitFor({ timeout: 10000 }).catch(() => {})
    ok(/This task goes to Cursor, through Cursor cloud agents\./.test(norm(await line.innerText().catch(() => ''))) && !(await p.evaluate(() => window.__app.sent.length)), 'then its first task: the line names Cursor, and nothing has gone', { line: await line.innerText().catch(() => ''), sent: await p.evaluate(() => window.__app.sent) })
    await shot(p, `${tag}ai-consent-cloud-line`)
    await line.locator('button', { hasText: /^Allow$/ }).click()
    ok(!!(await until(() => p.evaluate(() => window.__app.sent.some((x) => x.provider === 'cursor')), 15000)), 'Allow: the task goes to Cursor', await p.evaluate(() => ({ sent: window.__app.sent, errors: window.__app.errors || [], said: document.querySelector('.modal .error-text')?.innerText || null })))
    ok(!!(await until(() => p.evaluate(() => /consent/.test(window.__app.state.cursor || '')), 5000)), 'its OK kept with what\'s kept for Cursor on the phone')
    // A key for Jules added: its setup, so the card asks about Google.
    await p.evaluate(() => fetch('/api/cloud/keys/jules', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'jules-key' }) }))
    await card.waitFor({ timeout: 10000 }).catch(() => {})
    ok(/Allow Google\?/.test(norm(await card.innerText().catch(() => ''))) && /Jules/.test(await card.innerText().catch(() => '')), 'a key for Jules added: the card asks about Google, at its setup', await card.innerText().catch(() => ''))
    await card.locator('button', { hasText: /^Allow$/ }).click()
    const kept = await until(async () => { const r = await p.evaluate(() => fetch('/api/ai-consent').then((x) => x.json())); return r.allowed?.length === 2 && r.allowed }, 8000)
    ok(!!kept && kept.some((x) => x.id === 'cursor') && kept.some((x) => x.id === 'google' && x.device === 'this phone'), 'Allow: kept on this phone', kept)
    // Settings › Cloud Agents lists them, with Take Back.
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'cloud' } })))
    const sec = p.locator('[data-setting="ai-providers"]')
    await sec.waitFor({ timeout: 10000 }).catch(() => {})
    const r = (await until(async () => { const x = norm(await sec.innerText().catch(() => '')); return /Google through/.test(x) && x }, 8000)) || norm(await sec.innerText().catch(() => ''))
    ok(/Cursor through Cursor cloud agents · allowed on/.test(r) && /Google through Jules · allowed on/.test(r) && await sec.locator('button', { hasText: 'Take Back' }).count() === 2, 'Settings › Cloud Agents lists both, with Take Back', r)
    ok(errors.length === 0, 'no page errors in Cloud Agents', errors)
    await ctx.close()
  }

  // ---------- The demo's own gate: every way of sending to an agent asks first ----------
  {
    const { ofAgent, ofModel, ofCloud } = await import('../../shared/aiproviders.js')
    const gate = pageGate({ agentOf: (p) => (p === 'w1:p1' ? { kind: 'claude' } : p === 'w1:q' ? { kind: 'claude', question: true } : null), assist: 'openai:gpt-5', ofAgent, ofModel, ofCloud })
    const asks = (m, p, b) => gate(m, p, b)?.provider?.id || null
    const cases = {
      typedEnter: asks('POST', '/panes/w1%3Ap1/text', { text: 'hi', enter: true }),
      typedNoEnter: asks('POST', '/panes/w1%3Ap1/text', { text: 'hi' }),
      keysEnter: asks('POST', '/agents/w1%3Ap1/keys', { keys: ['Enter'] }),
      keysOnQuestion: asks('POST', '/agents/w1%3Aq/keys', { keys: ['Enter'] }),
      asks: asks('POST', '/agents/w1%3Ap1/asks', { text: 'yes' }),
      handoverAsk: asks('POST', '/agents/w1%3Ap1/handoff/ask', { to: 'codex' }),
      nudge: asks('POST', '/agents/w1%3Ap1/continue', { nudge: true }),
      noNudge: asks('POST', '/agents/w1%3Ap1/continue', {}),
      routine: asks('POST', '/routines/r1/run', {}),
    }
    ok(cases.typedEnter === 'anthropic' && !cases.typedNoEnter && cases.keysEnter === 'anthropic' && !cases.keysOnQuestion && cases.asks === 'anthropic' && cases.handoverAsk === 'anthropic' && cases.nudge === 'anthropic' && !cases.noNudge && cases.routine === 'anthropic', 'the demo asks before a line typed into a terminal and sent, an answer, an agent\'s own handover, a nudge and a routine run now; not for typing that isn\'t sent or a choice on a question\'s card', cases)
  }
} catch (e) {
  ok(false, `the test ran to the end: ${e.message}`, e.stack)
} finally {
  demo?.close()
  cloudSite?.close()
  await b.close()
  kit.stop()
  relay.stop()
  model.stop()
  ollama.stop()
}
process.exit(done().fail ? 1 : 0)
