// Chat is each agent's own conversation, never another's, and all of it (server/whosechat.js,
// src/components/Console.jsx, src/sendbox.js), with the stand-in Claude Code and Codex:
//   two Codex in one folder, only the second written to (PAIRS of them, at different times): its
//     conversation is its own, never the first's, also when the first is written to after; two sent
//     the same words, one after the other: each its own;
//   two Claude Code in one folder, /clear and the same words to both, one after the other: each its
//     own; at the very same moment, with nothing to tell their logs apart: neither is guessed at, Chat
//     says so, and the next message settles both; with Claude Code's own record of its sessions there:
//     settled at once;
//   an agent holding another's log (as a version from before could leave it): given back;
//   /clear and /new: Chat empty at once and the new conversation shown while its first turn still
//     works, a restart never going back to the one before; a /clear typed in its terminal too, and
//     with a version that doesn't log the command;
//   in the browser named by BRIDGE_TEST_BROWSER: /clear with older pages loaded (none of the old
//     conversation left, nothing sent to it back as Sent); a message sent while it works (Send now)
//     there until its chat has it, and back in the message box when Stop has left it in the agent's;
//     nothing missing from the middle after the connection comes back.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { startKit, checks, until, sleep, browser, page, shot, showView, TEST, OUT, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('chat-right')
if (IS_WIN) { skip('chat-right', 'the stand-in Codex draws and reads as a POSIX terminal does'); process.exit(done().fail ? 1 : 0) }

// ---------- in this process: an agent holding another's log ----------
{
  const base = path.join(OUT, 'kits', `chat-right-own-${process.pid}`)
  Object.assign(process.env, { BRIDGE_HOME: path.join(base, 'data'), CODEX_HOME: path.join(base, 'codex') })
  const { makeWhoseChat } = await import('../../server/whosechat.js')
  const cwd = path.join(base, 'work')
  const d = new Date()
  const day = path.join(base, 'codex', 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'))
  fs.mkdirSync(day, { recursive: true })
  fs.mkdirSync(cwd, { recursive: true })
  const t0 = Date.now() - 60000
  const log = (began, says) => {
    const id = crypto.randomUUID()
    const row = (t, type, payload) => JSON.stringify({ timestamp: new Date(t).toISOString(), type, payload })
    fs.writeFileSync(path.join(day, `rollout-x-${id}.jsonl`), `${[row(began, 'session_meta', { id, cwd, timestamp: new Date(began).toISOString(), source: 'cli', thread_source: 'user' }), ...says.map(([t, text]) => row(t, 'response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text }] }))].join('\n')}\n`)
    return id
  }
  const world = (panes) => {
    const at = Object.fromEntries(panes.map((p) => [p.paneId, { ...p }]))
    const rt = {
      fleet: async () => ({ agents: Object.values(at).map((p) => ({ paneId: p.paneId, kind: 'codex', cwd, status: 'idle', sessionId: p.id })) }),
      whence: (id) => ({ startedAt: t0 - 5000, left: null, submittedAt: at[id].entered || 0, given: false }), read: async (id) => at[id].screen || '',
      setSession: async (id, s) => { at[id].id = s },
    }
    const whose = makeWhoseChat({ rt, sentTo: (id) => at[id].sent || [] })
    return { at, look: async (id) => whose.look((await rt.fleet()).agents.find((a) => a.paneId === id), { now: true }), unsure: whose.unsure }
  }
  const [one, two] = [log(t0, [[t0 + 100, 'yours, first']]), log(t0 + 1000, [[t0 + 1100, 'yours, second']])]
  const swapped = world([{ paneId: 'a', id: two, sent: [{ text: 'yours, first', in: t0 }] }, { paneId: 'b', id: one, sent: [{ text: 'yours, second', in: t0 + 1000 }] }])
  await swapped.look('a'); await swapped.look('b')
  ok(swapped.at.a.id === one && swapped.at.b.id === two, 'two agents each holding the other\'s log: each given its own back', swapped.at)
  const took = world([{ paneId: 'a', id: two }, { paneId: 'b', id: null, sent: [{ text: 'yours, second', in: t0 + 1000 }] }])
  await took.look('b')
  ok(took.at.b.id === two && took.at.a.id === null, 'one that took another\'s log before its first message lets it go', took.at)
  const typed = world([{ paneId: 'a', id: null, screen: '› something else' }, { paneId: 'b', id: null, entered: t0 + 1050, screen: '\x1b[1;2m›\x1b[0m yours, second\n\n• Done' }])
  await typed.look('a'); await typed.look('b')
  ok(typed.at.a.id === null && typed.at.b.id === two, 'typed in its terminal: told by the words it shows there', typed.at)
  const idle = world([{ paneId: 'a', id: null, screen: '› yours, second' }])
  await idle.look('a')
  ok(idle.at.a.id === null, 'one with nothing entered in it, whose suggested words another conversation has: not its', idle.at)
  const nobody = world([{ paneId: 'a', id: null, sent: [{ text: 'not logged anywhere', in: t0 }] }])
  await nobody.look('a')
  ok(nobody.at.a.id === null, 'a log with nothing it was sent (a Codex outside Bridge AI, in the same folder) is never taken for its', nobody.at)
  // The same words to two, both in before either was logged: neither guessed at; the next message to
  // one settles both.
  const same = [log(t0 + 2000, [[t0 + 2200, 'carry on']]), log(t0 + 2000, [[t0 + 2210, 'carry on'], [t0 + 9000, 'only b was told']])]
  const twins = world([{ paneId: 'a', id: null, sent: [{ text: 'carry on', in: t0 + 2100 }] }, { paneId: 'b', id: null, sent: [{ text: 'carry on', in: t0 + 2101 }] }])
  await twins.look('a'); await twins.look('b')
  ok(!twins.at.a.id && !twins.at.b.id && twins.unsure('a') && twins.unsure('b'), 'the same words in two before either was logged: neither is guessed at, and both are known to be unsure', twins.at)
  twins.at.b.sent.push({ text: 'only b was told', in: t0 + 8900 })
  await twins.look('b'); await twins.look('a')
  ok(twins.at.b.id === same[1] && twins.at.a.id === same[0] && !twins.unsure('a') && !twins.unsure('b'), 'the next message to one of them settles both', { at: twins.at, same })
  delete process.env.CODEX_HOME
}

const PAIRS = Number(process.env.CHAT_PAIRS) || 4
const kit = await startKit('chat-right')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
for (const n of ['codex', 'claude']) kit.program(n, fs.readFileSync(path.join(TEST, 'stand-ins', `${n}.cjs`), 'utf8'))
fs.mkdirSync(path.join(kit.home, '.codex'), { recursive: true })
fs.writeFileSync(path.join(kit.home, '.codex', 'auth.json'), JSON.stringify({ tokens: { id_token: 'stand-in' } }))
const enc = encodeURIComponent
const flag = (n, on) => { const f = path.join(kit.home, n); if (on) fs.writeFileSync(f, ''); else fs.rmSync(f, { force: true }) }
const agentOf = async (id) => ((await kit.api('/fleet?all=1')).agents || []).find((x) => x.paneId === id)
const chat = (id) => kit.api(`/agents/${enc(id)}/transcript`).catch((e) => ({ error: e.message, messages: [] }))
const mine = (t) => (t.messages || []).filter((m) => m.role === 'user').map((m) => m.text)
const send = (id, text, way = 'prompt') => kit.api(`/agents/${enc(id)}/${way}`, { text, cid: crypto.randomUUID() })
const work = (n) => { const d = path.join(kit.home, 'work', n); fs.mkdirSync(d, { recursive: true }); return d }
const launch = async (kind, folder, label, prompt) => (await kit.api('/agents/launch', { kind, cwd: work(folder), label, newSpace: label, ...(prompt ? { prompt } : {}) })).paneId
const free = (id, ms = 30000) => until(async () => ['idle', 'done'].includes((await agentOf(id))?.status), ms, 150)
const got = (f) => { try { return fs.readFileSync(path.join(kit.home, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
// Which conversation the agent itself put these words in.
const wentTo = (f, text) => until(() => got(f).findLast((x) => x.text === text)?.session, 15000, 100)
// (Each look while something settles: a chat that's another's for a moment is wrong too.)
const never = async (ms, bad) => { const until = Date.now() + ms; while (Date.now() < until) { if (await bad()) return false; await sleep(250) } return true }

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')

  // ---------- two Codex in one folder ----------
  const pairs = await Promise.all(Array.from({ length: PAIRS }, async (_, i) => {
    const one = await launch('codex', `shop${i}`, `One${i}`)
    const two = await launch('codex', `shop${i}`, `Two${i}`)
    await sleep(2000 + i * 1300)
    const w = `second ${i}: fix the cart`
    await send(two, w)
    const clean = await never(5000, async () => mine(await chat(one)).length > 0)
    const right = mine(await chat(two)).includes(w) && (await agentOf(two)).sessionId === await wentTo('codex-got.log', w)
    await send(one, `first ${i}: the readme`)
    await until(async () => mine(await chat(one)).length, 12000, 250)
    const both = JSON.stringify([mine(await chat(one)), mine(await chat(two))]) === JSON.stringify([[`first ${i}: the readme`], [w]])
    return { i, one, two, clean, right, both }
  }))
  const wrong = pairs.filter((p) => !p.clean || !p.right || !p.both)
  ok(!wrong.length, `two Codex in one folder, only the second written to: its conversation is its own, and the first's its own after (${PAIRS - wrong.length} of ${PAIRS} pairs)`, wrong)

  // The same words to both.
  {
    const { one, two } = pairs[0]
    await free(one); await free(two)
    for (const p of [one, two]) { await send(p, '/new') }
    await Promise.all([one, two].map((p) => send(p, 'continue')))
    await until(async () => (await agentOf(one)).sessionId && (await agentOf(two)).sessionId, 6000, 250)
    await free(one); await free(two)
    await sleep(3300)
    await send(one, 'only for the first')
    await send(two, 'only for the second')
    const truth = [await wentTo('codex-got.log', 'only for the first'), await wentTo('codex-got.log', 'only for the second')]
    const at = async () => [(await agentOf(one)).sessionId, (await agentOf(two)).sessionId]
    await until(async () => JSON.stringify(await at()) === JSON.stringify(truth), 8000, 250)
    ok(truth[0] !== truth[1] && JSON.stringify(await at()) === JSON.stringify(truth), 'both told /new and the same words at once, then something each: each has its own', { truth, at: await at() })
  }

  // ---------- two Claude Code in one folder, /clear and the same words ----------
  // together: both messages in before either is logged, as near as can be.
  async function clearedPair(n, { together, settle }) {
    const dir = `same${n}`
    const [m, k] = await Promise.all(['M', 'N'].map((x) => launch('claude', dir, `${x}${n}`, 'busy 1 1')))
    await free(m); await free(k)
    await sleep(3300)
    await send(m, '/clear'); await send(k, '/clear')
    const empty = !mine(await chat(m)).length && !mine(await chat(k)).length
    await sleep(3300)
    if (together) await Promise.all([m, k].map((p) => send(p, 'continue')))
    else { await send(m, 'continue'); await sleep(300); await send(k, 'continue') }
    await sleep(2500)
    const early = [await chat(m), await chat(k)]
    const held = [(await agentOf(m)).sessionId, (await agentOf(k)).sessionId]
    await free(m); await free(k)
    await sleep(3300)
    if (settle) { await send(m, `only for M${n}`); await send(k, `only for N${n}`) } else { await send(m, `check M${n}`); await send(k, `check N${n}`) }
    const words = settle ? [`only for M${n}`, `only for N${n}`] : [`check M${n}`, `check N${n}`]
    const truth = [await wentTo('claude-got.log', words[0]), await wentTo('claude-got.log', words[1])]
    await until(async () => (await agentOf(m)).sessionId === truth[0] && (await agentOf(k)).sessionId === truth[1], 8000, 200)
    const last = [(await agentOf(m)).sessionId, (await agentOf(k)).sessionId]
    return { m, k, empty, early, held, truth, last, right: last[0] === truth[0] && last[1] === truth[1], wrongEarly: held.some((h, i) => h && h !== truth[i]) }
  }
  const apart = await Promise.all(Array.from({ length: PAIRS }, (_, i) => clearedPair(`a${i}`, {})))
  ok(apart.every((x) => x.right && !x.wrongEarly && x.held.every(Boolean) && x.empty), `two Claude Code in one folder, /clear and the same words to one and then the other: each its own, at once (${apart.filter((x) => x.right && !x.wrongEarly).length} of ${PAIRS} pairs)`, apart.filter((x) => !(x.right && !x.wrongEarly && x.held.every(Boolean) && x.empty)))
  const once = await Promise.all(Array.from({ length: PAIRS }, (_, i) => clearedPair(`b${i}`, { together: true, settle: true })))
  ok(once.every((x) => x.right && !x.wrongEarly), `and at the very same moment: never the other's, and right from the next message on (${once.filter((x) => x.right && !x.wrongEarly).length} of ${PAIRS} pairs)`, once.filter((x) => !x.right || x.wrongEarly))
  const open = once.flatMap((x) => x.early.filter((_, i) => !x.held[i]))
  console.log(`  not told apart at once, and said so: ${open.length} of ${PAIRS * 2} agents`)
  ok(open.every((t) => t.problem?.reason === 'unsure'), `one it can't tell yet says so (${open.length} of ${PAIRS * 2})`, open.map((t) => t.problem))

  // ---------- /clear, /new: the new conversation, while its first turn works ----------
  for (const kind of ['claude', 'codex']) {
    const fresh = kind === 'claude' ? '/clear' : '/new'
    const a = await launch(kind, `clear-${kind}`, `Clear ${kind}`, kind === 'claude' ? 'busy 1 12' : undefined)
    if (kind === 'codex') { await sleep(1500); await send(a, 'busy 1 12') }
    await until(async () => mine(await chat(a)).includes('busy 1 12'), 15000, 200)
    await sleep(500)
    await free(a)
    await sleep(3300)
    const old = (await agentOf(a)).sessionId
    await send(a, fresh)
    const blank = await until(async () => { const t = await chat(a); return !t.messages.length && !t.problem && t }, 2500, 100)
    const none = (await agentOf(a)).sessionId
    ok(!!blank && none !== old && !JSON.stringify(blank).includes('busy 1 12'), `${kind} ${fresh}: Chat is empty at once, and a restart wouldn't go back to the one before`, { old, none, chat: mine(await chat(a)) })
    await sleep(3300)
    const at = Date.now()
    await send(a, 'write the export')
    const seen = await until(async () => { const t = await chat(a); return mine(t).includes('write the export') && !t.terminal && t }, 6000, 100)
    ok(!!seen && mine(seen).length === 1 && (kind === 'codex' || (await agentOf(a)).status === 'working') && (await agentOf(a)).sessionId === await wentTo(`${kind}-got.log`, 'write the export'), `and its first message shows while it works on it`, { ms: Date.now() - at, chat: mine(await chat(a)), status: (await agentOf(a)).status })
  }

  // Typed in its terminal instead; and by a version that doesn't log the command.
  for (const unsaid of [false, true]) {
    flag('claude-clear-unsaid', unsaid)
    const a = await launch('claude', `typed-${unsaid}`, `Typed ${unsaid}`, 'busy 1 8')
    await until(async () => mine(await chat(a)).length, 15000, 200)
    await free(a)
    await sleep(3300)
    await kit.api(`/panes/${enc(a)}/input`, { steps: [{ text: '/clear' }, { keys: ['enter'] }] })
    await sleep(700)
    await send(a, 'after a typed clear')
    const t = await until(async () => { const x = await chat(a); return mine(x).includes('after a typed clear') && x }, 6000, 100) || await chat(a)
    ok(JSON.stringify(mine(t)) === JSON.stringify(['after a typed clear']) && (await agentOf(a)).status === 'working', `/clear typed in its terminal${unsaid ? ', by a version that doesn\'t log it' : ''}: the new conversation, while it works`, mine(t))
  }
  flag('claude-clear-unsaid', false)

  // Both in before either is logged, by a version that doesn't log /clear: nothing tells them apart.
  {
    flag('claude-clear-unsaid', true); flag('claude-late', true)
    const x = await clearedPair('late', { together: true, settle: true })
    ok(x.held.every((h) => !h) && x.early.every((t) => t.problem?.reason === 'unsure'), 'the same words in both before either is logged: neither is guessed at, and both Chats say so', { held: x.held, truth: x.truth, problem: x.early.map((t) => t.problem) })
    ok(x.right, 'and the next message to each settles it', { last: x.last, truth: x.truth })
    ok(/sent the same words at the same moment|another agent in its folder was sent the same words/.test(kit.log()), 'server.log says why')
    flag('claude-late', false); flag('claude-clear-unsaid', false)
  }

  // Claude Code's own record of which session each process is in, when nothing else tells.
  {
    flag('claude-records', true)
    const x = await clearedPair('rec', { together: true, settle: false })
    ok(x.right && x.held.every(Boolean) && !x.wrongEarly, 'the same words at the same moment, with Claude Code\'s own record of its sessions: each its own at once', { held: x.held, truth: x.truth })
    flag('claude-records', false)
  }

  // Bridge AI started again straight after a /clear, its agents with it.
  {
    const a = await launch('claude', 'again', 'Again', 'busy 1 1')
    await until(async () => mine(await chat(a)).length, 15000, 200)
    await free(a)
    await sleep(3300)
    const old = (await agentOf(a)).sessionId
    await send(a, '/clear')
    await sleep(1000)
    await kit.restart()
    const back = await until(() => agentOf(a), 20000, 300)
    await sleep(2000)
    ok(!!back && (await agentOf(a)).sessionId !== old && !mine(await chat(a)).length, 'started again after a /clear: the cleared conversation isn\'t resumed or shown', { old, now: (await agentOf(a))?.sessionId, chat: mine(await chat(a)) })
  }

  // ---------- on screen ----------
  if (b) {
    const { ctx, p } = await page(b, kit.url)
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    const show = async (id) => {
      // (Again until it's there: the page hears of a new agent a moment after it's started.)
      await until(async () => {
        await p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: x } })), id)
        return p.locator(`textarea[data-composer="${id}"]`).waitFor({ timeout: 2000 }).then(() => true, () => false)
      }, 30000, 200)
      await showView(p, id, 'chat')
      await p.waitForSelector('.chat-col .msg', { timeout: 20000 })
    }
    const say = async (id, text, now = false) => { const box = p.locator(`textarea[data-composer="${id}"]`); await box.fill(text); if (now) await p.locator('.now-btn').click(); else await box.press('Enter'); if (text.startsWith('/')) { await sleep(200); if (await box.inputValue()) await box.press('Enter') } } // (its menu's pick first)
    const words = () => p.locator('.chat-col').last().innerText()
    const asked = () => p.evaluate(() => [...document.querySelectorAll('.chat-col .msg.user .msg-text')].map((e) => /Earlier question (\d+)/.exec(e.textContent)?.[1] || e.textContent.trim()))
    const up = async (stop) => { await until(async () => { await p.evaluate(() => { const e = document.querySelector('.chat'); e.scrollTop = 0; e.dispatchEvent(new Event('scroll')) }); return stop(await asked()) }, 20000, 300) }

    // One it can't tell yet, as it's said there.
    flag('claude-clear-unsaid', true); flag('claude-late', true)
    const [u, v] = [await launch('claude', 'said', 'Said1', 'busy 1 1'), await launch('claude', 'said', 'Said2', 'busy 1 1')]
    await free(u); await free(v)
    await sleep(3300)
    await send(u, '/clear'); await send(v, '/clear')
    await sleep(3300)
    await Promise.all([u, v].map((x) => send(x, 'continue')))
    await sleep(500)
    flag('claude-late', false); flag('claude-clear-unsaid', false)
    await sleep(2500)
    await show(u)
    const told = await until(async () => { const w = await p.locator('.console-body').last().innerText(); return w.includes("can't tell yet which conversation is this one's") && w }, 8000, 200)
    ok(!!told && told.includes('continue') && !told.includes('Check the invoices 1'), 'one it can\'t tell yet: Chat says so, with your message', told || await p.locator('.console-body').last().innerText())
    await shot(p, `${tag}chat-unsure`)

    // Everything there after the connection came back.
    const g = await launch('claude', 'gap', 'Gap', 'busy 1 1 history 200')
    await until(async () => mine(await chat(g)).length > 100, 20000, 300)
    await free(g)
    await show(g)
    await up((l) => l.includes('1'))
    const whole = Array.from({ length: 200 }, (_, i) => String(i + 1))
    ok(JSON.stringify((await asked()).slice(0, 200)) === JSON.stringify(whole), 'a long conversation scrolled to its start', (await asked()).length)
    // (Its messages while the page is away: more than the live end starts again with.)
    const file = path.join(kit.home, '.claude', 'projects', fs.realpathSync(work('gap')).replace(/[^a-zA-Z0-9]/g, '-'), `${(await agentOf(g)).sessionId}.jsonl`)
    const more = (from, to) => {
      let prev = JSON.parse(fs.readFileSync(file, 'utf8').trim().split('\n').at(-1)).uuid
      let out = ''
      for (let i = from; i <= to; i++) for (const role of ['user', 'assistant']) { const uuid = crypto.randomUUID(); out += `${JSON.stringify({ type: role, uuid, parentUuid: prev, timestamp: new Date().toISOString(), message: { role, content: role === 'user' ? `Earlier question ${i}: more` : [{ type: 'text', text: `Batch ${i}` }] } })}\n`; prev = uuid }
      fs.appendFileSync(file, out)
    }
    await p.evaluate(() => { const e = document.querySelector('.chat'); e.scrollTop = e.scrollHeight })
    more(201, 212)
    await until(async () => (await asked()).includes('212'), 8000, 200)
    const all = (n) => Array.from({ length: n }, (_, i) => String(i + 1))
    const nums = async () => (await asked()).filter((x) => /^\d+$/.test(x))
    await kit.restart()
    more(213, 330)
    await until(async () => { const n = await nums(); return n.includes('330') && n.length >= 330 }, 30000, 300)
    const after = await nums()
    ok(JSON.stringify(after) === JSON.stringify(all(330)), 'the connection dropped and came back with 118 more since: every message there, in order, once', { length: after.length, missing: all(330).filter((n) => !after.includes(n)) })
    // (A little missed: the live end starts again further on than the page's did.)
    await kit.restart()
    more(331, 340)
    await until(async () => (await nums()).includes('340'), 30000, 300)
    await sleep(1500)
    const again = await nums()
    ok(JSON.stringify(again) === JSON.stringify(all(340)), 'and again, with a few', { length: again.length, missing: all(340).filter((n) => !again.includes(n)) })

    // /clear with older pages loaded.
    await until(() => agentOf(g), 20000, 300)
    const c = await launch('claude', 'cleared', 'Cleared', 'busy 2 1 1 40 history 120')
    await free(c)
    await show(c)
    await up((l) => l.includes('1'))
    await p.evaluate(() => { const e = document.querySelector('.chat'); e.scrollTop = e.scrollHeight })
    await say(c, 'one before'); await sleep(300); await send(c, 'two before', 'queue')
    await until(async () => (await words()).includes('Done with turn 3.'), 30000, 200)
    await sleep(3300)
    await say(c, '/clear')
    const gone = await until(async () => { const w = await p.locator('.console-body').last().innerText(); return !/Earlier question|one before|two before|Batch/.test(w) && w }, 6000, 100)
    ok(!!gone && !/sending|\bSent\b/.test(gone), '/clear: nothing of the old conversation left, and nothing on its way', { left: (await p.locator('.console-body').last().innerText()).slice(0, 300) })
    await shot(p, `${tag}chat-cleared`)
    await sleep(3300)
    await say(c, 'a fresh start')
    const first = await until(async () => { const w = await words(); return /a fresh start/.test(w) && !/sending…/.test(w) && w }, 8000, 100)
    ok(!!first && !/Earlier question|before|\bSent\b/.test(first) && (await agentOf(c)).status === 'working', 'and the next message is the first in it, while the agent works on it', first || await words())

    // Send now, for as long as the agent takes to take it in; then Stop.
    await say(c, 'skip the audit table', true)
    await until(async () => (await words()).includes('skip the audit table'), 5000, 100)
    await sleep(16000)
    const sent = await words()
    ok(sent.includes('skip the audit table') && !/Queued/.test(sent.slice(sent.indexOf('skip the audit table'))), 'a message sent while it works stays in Chat until it\'s taken in, not called queued', sent.slice(-200))
    // (Past 20 s, and past the 40 s turn's middle, where it's taken in: once, from the log.)
    const taken = await until(async () => { const w = await words(); return !w.includes('It shows here once') && w.split('skip the audit table').length === 2 && w }, 25000, 200)
    ok(!!taken, 'and shows once when it has been', (await words()).slice(-300))
    await free(c, 30000)
    await sleep(3300)
    await say(c, 'another long one')
    await until(async () => (await agentOf(c)).status === 'working', 8000, 150)
    await say(c, 'and use euros', true)
    await sleep(2500)
    await kit.api(`/agents/${enc(c)}/stop`, {})
    await free(c)
    await sleep(23000)
    ok((await words()).includes('and use euros'), 'stopped before it took that in: still there 20 s on', (await words()).slice(-300))
    await say(c, 'carry on then')
    const back = await until(async () => { const v = await p.locator(`textarea[data-composer="${c}"]`).inputValue(); return v.includes('and use euros') && v }, 10000, 100)
    ok(!!back, 'and back in the message box when the agent\'s own is cleared for the next message', { box: await p.locator(`textarea[data-composer="${c}"]`).inputValue(), chat: (await words()).slice(-200) })
    await shot(p, `${tag}chat-given-back`)
    await ctx.close()
  }
} catch (e) { ok(false, 'the suite ran to its end', e.stack) } finally { await b?.close(); kit.stop() }
process.exit(done().fail ? 1 : 0)
