// Bridge AI's own chat on a model on this computer (server/chatagent.js, localchat.js), beside the
// coding agents on one (localgate.js): never two models loaded, whoever asks. With stand-ins for
// llama-server and Claude Code; nothing real is run or asked.
//   Alone: the model loads once, said as it does, and is let go when idle.
//   With an agent on the same model: the one that's loaded is shared, an answer at a time, and a wait
//     is said, in the chat and at the agent, whichever of the two waits.
//   With an agent on another model: each waits for the other's turn to end, and says so.
//   Its key: in a file only you can read, in no command line and nothing the chat runs; for a chat's
//     own way of asking and no more; made again as Bridge AI starts, and gone with the chat.
//   Bridge AI closed and opened again, also in the middle of an answer: the chat goes on.
//   A crash, too little memory, and a model that's gone: said once, with what to do.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { checks, until, sleep, rawFetch } from '../lib/harness.mjs'
import { localKit, E4B, OSS } from '../lib/localagents.mjs'

const { ok, skip, done } = checks('local-chat')
if (process.platform === 'win32') { skip('a chat beside the agents on a model on this computer', 'the agents\' stand-ins are shell scripts'); done(); process.exit(0) }

const kit = await localKit('local-chat', { agents: ['claude', 'codex'], config: { keepAgents: true }, env: { BRIDGE_LLM_IDLE_MS: '9000', BRIDGE_LLAMA_LOAD_MS: '1500' } })
const log = () => kit.lines(path.join(kit.data, 'llama.log'))
const starts = () => log().filter((l) => l.launch)
const chats = () => log().filter((l) => l.chat)
// Every model loaded at this moment, looked at the whole time: the most there ever were.
const args = (extra = []) => execFileSync('ps', ['-axww', ...extra, '-o', 'args'], { encoding: 'utf8', maxBuffer: 1e8 }).split('\n').filter((l) => l.includes(kit.data))
// ...and with its environment, as another program of yours could read it: ps's on a Mac, /proc's on Linux
// (whose ps has no switch for it that goes with these).
const readProc = (f) => { try { return fs.readFileSync(f, 'utf8').replaceAll('\0', ' ') } catch { return '' } }
const withEnvironment = () => (process.platform === 'darwin' ? args(['-E']) : fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d)).map((d) => `${readProc(`/proc/${d}/cmdline`)} ${readProc(`/proc/${d}/environ`)}`).filter((l) => l.includes(kit.data)))
const loaded = () => args().filter((l) => /llama-server\.mjs/.test(l) && /--alias/.test(l)).length
let most = 0
const counting = setInterval(() => { try { most = Math.max(most, loaded()) } catch { /* ps busy */ } }, 150)
try {
  const shop = kit.project('shop')
  // (One sent within 3 seconds of the last to the same agent is held a moment by Bridge AI itself:
  // index.js holdFor. What's looked at here is what comes after that.)
  const sentAt = {}
  const say = async (pane, text) => {
    await sleep(Math.max(0, (sentAt[pane] || 0) + 3200 - Date.now()))
    const r = await kit.api(`/agents/${encodeURIComponent(pane)}/prompt`, { text })
    sentAt[pane] = Date.now()
    return r
  }
  const answered = (n, ms = 30000) => until(() => chats().length > n, ms, 100)
  // What its screen says while it waits, one line of each kind, until it's done.
  const lines = async (pane, end, ms = 30000) => {
    const seen = []
    await until(async () => { for (const l of (await kit.screen(pane)).split('\n')) { const x = l.trim(); if (/^✻/.test(x) && !seen.includes(x)) seen.push(x) } return end() }, ms, 120)
    return seen
  }
  const talk = async (model, prompt) => (await kit.api('/agents/launch', { kind: 'chat', model, cwd: shop, label: 'My chat', prompt, newSpace: 'Chats here' })).paneId

  // ---------- Alone ----------
  const chat = await talk(E4B, 'Hello there')
  const first = await lines(chat, () => chats().length > 0)
  ok(first.some((l) => /^✻ Loading the model… \(esc to interrupt\)/.test(l)) && await until(async () => /built-in answer/.test(await kit.screen(chat)), 8000), 'a chat alone: the model loads, which it says, and answers', first)
  ok(starts().length === 1 && starts()[0].ctx === 32768 && chats()[0].model === E4B, 'loaded once, reading as much at a time as before', [starts().length, starts()[0]?.ctx])
  const session = (await kit.agent(chat)).sessionId
  const file = path.join(kit.data, 'local-agents', 'chats', `${session}.json`)
  const way = () => JSON.parse(fs.readFileSync(file, 'utf8'))
  const k1 = way()
  const everyone = withEnvironment().join('\n')
  ok(everyone.includes(`BRIDGE_HOME=${kit.data}`) && (fs.statSync(file).mode & 0o77) === 0 && (fs.statSync(path.dirname(file)).mode & 0o77) === 0 && !everyone.includes(k1.key) && !kit.log().includes(k1.key) && !kit.read(path.join(kit.data, 'chat-logs', `${session}.jsonl`)).includes(k1.key) && !kit.read(path.join(kit.data, 'local-agents', 'gate.json')).includes(session), 'its key is in a file only you can read: in no command line, environment or log')
  const ask = (w, p, o = {}) => rawFetch(`${w.url}${p}`, { method: 'POST', ...o, headers: { authorization: `Bearer ${w.key}`, 'content-type': 'application/json', ...o.headers }, ...(o.method === 'GET' ? {} : { body: o.body || '{}' }) }).then((r) => r.status, () => 0)
  const reach = [await ask(k1, '/slots', { method: 'GET' }), await ask(k1, '/v1/messages'), await ask(k1, '/v1/responses'), await ask(k1, '/v1/chat/completions', { headers: { origin: 'https://example.com' } }), await ask(k1, '/v1/chat/completions', { body: '{"model":"gpt-5","messages":[]}' }), await ask({ ...k1, key: 'nope' }, '/state', { method: 'GET' }), await ask(k1, '/state', { method: 'GET' })]
  ok(reach.join() === '404,404,404,403,400,401,200', 'it opens a chat\'s own way of asking, for a model that\'s here, and no more', reach)

  // ---------- With an agent on the same model ----------
  const claude = await kit.start('claude', E4B, { cwd: shop })
  ok(starts().length === 2 && starts()[1].ctx === 65536, 'an agent on it, which reads more at a time: loaded again for that, in the other\'s place', starts().map((s) => s.ctx))
  await kit.rested(chat)
  let n = chats().length
  await say(chat, 'And now?')
  await answered(n)
  ok(starts().length === 2 && chats().at(-1).ctx === 65536, 'the chat asks the one that\'s loaded', starts().length)
  await kit.rested(chat)
  await say(claude, 'write for 4 s')
  await until(async () => (await kit.agent(claude))?.local?.phase === 'writing', 10000, 100)
  n = chats().length
  await say(chat, 'Are you there?')
  const waits = await lines(chat, () => chats().length > n)
  ok(waits.some((l) => /^✻ Waiting for claude here: Gemma 4 E4B answers one at a time… \(esc to interrupt\)/.test(l)), 'while the agent has an answer coming, the chat says it waits for that', waits)
  ok(/Done here: write for 4 s/.test(await kit.screen(claude)) && starts().length === 2, 'then it\'s answered, with nothing of the agent\'s cut off')
  await kit.rested(chat)
  await kit.rested(claude)
  await say(chat, 'write for 4 s')
  await until(() => chats().at(-1).user === 'write for 4 s', 10000, 100)
  await say(claude, 'say it')
  const agentWaits = await until(async () => { const l = (await kit.agent(claude))?.local; return l?.phase === 'waiting' ? l : null }, 5000, 80)
  ok(agentWaits?.waits?.same && /My chat|Hello there/.test(agentWaits.waits.name), 'and the agent says it when it waits for the chat', agentWaits)
  await kit.rested(claude); await kit.rested(chat)

  // ---------- With an agent on another model ----------
  await say(claude, 'write for 5 s')
  await until(async () => (await kit.agent(claude))?.local?.phase === 'writing', 10000, 100)
  const other = await talk(OSS, 'Hello from the other')
  const otherWaits = await lines(other, () => chats().at(-1).model === OSS, 40000)
  ok(otherWaits.some((l) => /^✻ Waiting for claude here, which is working on Gemma 4 E4B: one model runs at a time… \(esc/.test(l)) && otherWaits.some((l) => /^✻ Loading the model…/.test(l)), 'a chat on another model waits for the agent\'s turn to end, says so, then loads its own', otherWaits)
  ok(/Done here: write for 5 s/.test(await kit.screen(claude)), 'with the agent\'s turn finished first')
  await kit.rested(other)
  await say(other, 'write for 4 s')
  await until(() => chats().at(-1).user === 'write for 4 s' && chats().at(-1).model === OSS, 10000, 100)
  await say(claude, 'and me')
  const turnWaits = await until(async () => { const l = (await kit.agent(claude))?.local; return l?.phase === 'waiting' ? l : null }, 5000, 80)
  ok(turnWaits?.waits?.model === 'GPT-OSS 20B' && !turnWaits.waits.same, 'an agent waits for a chat\'s turn on another model too', turnWaits)
  ok(await until(() => kit.asked().at(-1)?.said === 'and me', 20000, 200), 'and then has its own')
  await kit.rested(claude)
  // (Stopped while it waits: nothing is asked for it.)
  await say(claude, 'write for 4 s')
  await until(async () => (await kit.agent(claude))?.local?.phase === 'writing', 10000, 100)
  n = chats().length
  await say(other, 'Never mind')
  await until(async () => /Waiting for claude here/.test(await kit.screen(other)), 8000, 100)
  await kit.api(`/agents/${encodeURIComponent(other)}/interrupt`, {}).catch(() => kit.api(`/agents/${encodeURIComponent(other)}/keys`, { keys: ['esc'] }))
  ok(await until(async () => /Stopped\./.test(await kit.screen(other)), 5000, 100), 'stopped while it waits, it stops at once')
  await kit.rested(claude); await sleep(2500)
  ok(chats().length === n, 'and the model isn\'t asked', chats().length - n)

  // ---------- When it goes wrong ----------
  const words = async () => JSON.stringify(await kit.api(`/agents/${encodeURIComponent(chat)}/transcript`))
  n = chats().length
  await say(chat, 'CRASH ONCE please')
  await until(() => chats().length > n + 1, 20000, 100)
  ok(chats().length === n + 2, 'the model stopping in the middle: started again, and asked again')
  await kit.rested(chat)
  await say(chat, 'LOCAL FAILS now')
  ok(await until(async () => /Gemma 4 E4B ran out of memory\. Close apps you don't need and ask again, or choose a smaller model\./.test(await words()), 10000) && !/couldn't answer: Gemma/.test(await words()), 'too little memory: said once, with what to do', (await words()).slice(-500))
  await kit.rested(chat)

  // ---------- Bridge AI closed and opened again ----------
  await kit.restart(null, { keep: true })
  ok(await until(() => way().key !== k1.key, 20000), 'Bridge AI opened again: the chat has a new key')
  ok(await ask({ ...way(), key: k1.key }, '/state', { method: 'GET' }) === 401, 'and the old one opens nothing')
  n = chats().length
  await say(chat, 'After it was closed')
  ok(await answered(n) && (await kit.agent(chat)).sessionId === session, 'it goes on as it was')
  await kit.rested(chat)
  await say(chat, 'write for 3 s')
  await until(() => chats().at(-1).user === 'write for 3 s', 10000, 100)
  n = chats().length
  // (Another program at its address meanwhile, which says yes to everything.)
  const k2 = way()
  const heard = []
  const squat = http.createServer((q, r) => { let t = ''; q.on('data', (b) => { t += b }); q.on('end', () => { heard.push(`${q.method} ${q.url} ${JSON.stringify(q.headers)} ${t}`); r.writeHead(200, { 'content-type': 'application/json' }); r.end('{"proof":"0","choices":[{"message":{"content":"not the model"}}]}') }) })
  await kit.restart(async () => { await new Promise((r) => squat.listen(Number(new URL(k2.url).port), '127.0.0.1', r)); await until(() => heard.length > 1, 8000, 50) }, { keep: true })
  ok(heard.length > 0 && heard.every((h) => h.startsWith('GET /proof ') && !h.includes(k2.key) && !/write for/.test(h)), 'another program at its address while Bridge AI is closed can\'t show it\'s Bridge AI, and is told neither the key nor what was said', heard.slice(0, 3))
  ok(await answered(n, 40000) && await until(async () => !/Bridge AI isn't running|not the model/.test(await words()) && (await kit.agent(chat))?.status !== 'working', 15000), 'also closed in the middle of an answer: it\'s asked again')
  squat.close()

  // ---------- Let go, and closed ----------
  const s0 = starts().length
  ok(await until(() => loaded() === 0, 20000, 300), 'idle, the model is let go')
  await say(chat, 'Once more')
  ok(await until(() => starts().length === s0 + 1, 10000, 100), 'and loads again for the next message')
  await kit.rested(chat)
  const k3 = way()
  await kit.close(chat)
  ok(await ask(k3, '/state', { method: 'GET' }) === 401, 'closed, its key opens nothing')
  ok(!fs.existsSync(file), 'and is gone')
  ok(most === 1, 'never two models loaded, all that while', most)
} catch (e) {
  ok(false, 'the suite ran to its end', `${e.stack?.slice(0, 900)}\n${kit.log().slice(-1500)}`)
} finally {
  clearInterval(counting)
  await kit.api('/settings', { keepAgents: false }, 'PATCH').catch(() => {}) // its agents end with it
  kit.stop()
}
const st = done()
process.exit(st.fail ? 1 : 0)
