// An agent's Chat from its own log, as the CLI's current version writes it, and never a silent blank
// (server/transcripts.js, otherlogs.js, termchat.js, index.js chatOf), with the stand-in Codex
// (stand-ins/codex.cjs), which writes its log as Codex 0.174 does:
//   Codex: its log made only once its first message goes in, its first line (with its base
//     instructions) over 8 KB; found among others made meanwhile in the same day's folder (another
//     folder's conversation, a subagent's and a one-off run's in the same folder, an older one Codex
//     wrote anew as it moved it to its newer format), its Chat your message and its reply, without
//     the context Codex puts in as your words; a log as 0.160 wrote it (made as it starts, its first
//     line short) still read;
//   a Codex thread rewound (a new log going on from part of the old one), rolled back, or packed away
//     (.jsonl.zst); Gemini CLI's $patch, Qwen Code's entries in parts, Copilot CLI's events kept twice
//     after a rotation: read in this process;
//   no log found BRIDGE_TEST_LOG_LATE (3 s here) after a message went in: Chat says Codex's replies
//     aren't showing here, with Open Terminal, your message and what its terminal showed after it,
//     and server.log says why once, with Codex's version; typed in its terminal instead (nothing sent
//     through Bridge AI): what its terminal shows last; a log there that can't be read: said so too;
//   in the browser named by BRIDGE_TEST_BROWSER: Codex's Chat and the fallback, light and dark, on a
//     computer and a phone.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import { startKit, checks, until, sleep, browser, page, shot, listening, TEST, OUT, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('chat-logs')
if (IS_WIN) { skip('chat-logs', 'the stand-in Codex draws and reads as a POSIX terminal does'); process.exit(done().fail ? 1 : 0) }

// ---------- in this process: logs as each writes them ----------
{
  const base = path.join(OUT, 'kits', 'chat-logs-own')
  fs.rmSync(base, { recursive: true, force: true })
  process.env.BRIDGE_HOME = path.join(base, 'data')
  process.env.CODEX_HOME = path.join(base, 'codex')
  const { transcript, preview, opening } = await import('../../server/transcripts.js')
  const { OTHER } = await import('../../server/otherlogs.js')
  const day = path.join(process.env.CODEX_HOME, 'sessions', '2026', '12', '01')
  fs.mkdirSync(day, { recursive: true })
  const cwd = path.join(base, 'work')
  let n = 0
  const ln = (type, payload) => `${JSON.stringify({ timestamp: new Date().toISOString(), ordinal: n++, type, payload })}\n`
  const meta = (id, more = {}) => ln('session_meta', { session_id: id, id, timestamp: '2026-12-01T09:00:00.000Z', cwd, cli_version: '0.174.0', source: 'cli', thread_source: 'user', base_instructions: { text: 'x'.repeat(12000) }, history_mode: 'paginated', ...more })
  const say = (role, text) => ln('response_item', { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] })
  const texts = (t) => (t.messages || []).map((m) => `${m.role}: ${m.text}`)

  // Rewound to its second message (thread/revert): a new log goes on from the first part of the old.
  const T = crypto.randomUUID()
  const R = crypto.randomUUID()
  const first = path.join(day, `rollout-2026-12-01T09-00-00-${T}.jsonl`)
  fs.writeFileSync(first, meta(T) + say('user', 'first') + say('assistant', 'first reply'))
  const kept = fs.statSync(first).size
  fs.appendFileSync(first, say('user', 'second, rewound away') + say('assistant', 'gone'))
  fs.writeFileSync(path.join(day, `rollout-2026-12-01T09-05-00-${T}_${R}.jsonl`), meta(T, { history_base: { thread_id: R === T ? T : T, end_ordinal_exclusive: 3, end_byte_offset: kept } }) + say('user', 'second, edited') + say('assistant', 'edited reply'))
  const rw = transcript({ kind: 'codex', sessionId: T, cwd })
  ok(JSON.stringify(texts(rw)) === JSON.stringify(['user: first', 'assistant: first reply', 'user: second, edited', 'assistant: edited reply']), 'Codex rewound: the log it goes on in, with what it keeps of the one before first, and not what was rewound away', texts(rw))
  ok(JSON.stringify(opening({ kind: 'codex', sessionId: T, cwd }).map((m) => m.text)) === JSON.stringify(['first', 'first reply', 'second, edited', 'edited reply']), 'and its start, for a handover, the same way')

  // Rolled back (thread/rollback): its last turn taken off.
  const B = crypto.randomUUID()
  fs.writeFileSync(path.join(day, `rollout-2026-12-01T10-00-00-${B}.jsonl`), meta(B) + say('user', 'one') + say('assistant', 'one done') + say('user', 'two') + say('assistant', 'two done') + ln('event_msg', { type: 'thread_rolled_back', num_turns: 1 }) + say('user', 'three'))
  ok(JSON.stringify(texts(transcript({ kind: 'codex', sessionId: B, cwd }))) === JSON.stringify(['user: one', 'assistant: one done', 'user: three']), 'Codex rolled back a turn: that turn gone from its Chat', texts(transcript({ kind: 'codex', sessionId: B, cwd })))

  // Packed away, a week on (rollout/src/compression.rs): read unpacked.
  const P = crypto.randomUUID()
  const packed = path.join(day, `rollout-2026-12-01T11-00-00-${P}.jsonl.zst`)
  fs.writeFileSync(packed, zlib.zstdCompressSync(Buffer.from(meta(P) + say('user', 'an old question') + say('assistant', 'an old answer'))))
  const pk = transcript({ kind: 'codex', sessionId: P, cwd })
  ok(pk.supported && JSON.stringify(texts(pk)) === JSON.stringify(['user: an old question', 'assistant: an old answer']) && preview({ kind: 'codex', sessionId: P, cwd })?.text === 'an old answer', 'Codex packed a conversation away (.jsonl.zst): its Chat and its tile read it unpacked', { pk: texts(pk), preview: preview({ kind: 'codex', sessionId: P, cwd }) })

  // Its turns written some way this version doesn't know: said, not an empty chat.
  const O = crypto.randomUUID()
  fs.writeFileSync(path.join(day, `rollout-2026-12-01T12-00-00-${O}.jsonl`), meta(O) + Array.from({ length: 12 }, (_, i) => ln('turn_record', { part: i })).join(''))
  const odd = transcript({ kind: 'codex', sessionId: O, cwd })
  ok(odd.why === 'unreadable' && !odd.messages.length, 'Codex log of entries it doesn\'t know: why is "unreadable"', odd)
  ok(transcript({ kind: 'codex', sessionId: crypto.randomUUID(), cwd }).why === 'not-found' && transcript({ kind: 'codex', sessionId: null, cwd }).why === 'no-session', 'none found: why says which (not found, no session yet)')

  // Gemini CLI 0.72: its folder's context as your words (not shown), what you typed beside what it
  // sent, a message changed and one removed ($patch), a reply's thoughts left out.
  const g = path.join(base, 'gemini.jsonl')
  fs.writeFileSync(g, [{ sessionId: 's1', startTime: 'x' }, { id: 'c', type: 'user', content: [{ text: '<session_context>\nfolder\n</session_context>' }] }, { id: 'u1', type: 'user', content: [{ text: 'fix @a.ts expanded' }], displayContent: [{ text: 'fix @a.ts' }] },
    { id: 'g1', type: 'gemini', content: [{ text: 'thinking', thought: true }, { text: 'Fixed.' }] }, { $set: { lastUpdated: 'x' } }, { id: 'u2', type: 'user', content: [{ text: 'oops' }] }, { id: 'g2', type: 'gemini', content: 'draft' },
    { $patch: { id: 'g2', content: 'Final words.' } }, { $patch: { removeIds: ['u2'] } }].map((x) => JSON.stringify(x)).join('\n') + '\n')
  ok(JSON.stringify(texts({ messages: OTHER.gemini.read(g) })) === JSON.stringify(['user: fix @a.ts', 'assistant: Fixed.', 'assistant: Final words.']), 'Gemini CLI 0.72: what you typed, its replies as patched, its context and thoughts left out', texts({ messages: OTHER.gemini.read(g) }))
  // Qwen Code 0.29: an entry in two parts, a snapshot last in the file but not in the conversation,
  // a notification that isn't you.
  const q = path.join(base, 'qwen.jsonl')
  fs.writeFileSync(q, [{ uuid: 'a', parentUuid: null, type: 'user', message: { parts: [{ text: 'expanded' }] }, systemPayload: { displayText: 'hi qwen' } }, { uuid: 'b', parentUuid: 'a', type: 'assistant', message: { parts: [{ text: 'Hello ' }] } },
    { uuid: 'b', parentUuid: 'a', type: 'assistant', message: { parts: [{ text: 'there.' }] } }, { uuid: 'c', parentUuid: 'b', type: 'user', subtype: 'notification', message: { parts: [{ text: 'a task ended' }] } },
    { uuid: 'd', parentUuid: null, type: 'system', subtype: 'session_sources_snapshot' }].map((x) => JSON.stringify(x)).join('\n') + '\n')
  ok(JSON.stringify(texts({ messages: OTHER.qwen.read(q) })) === JSON.stringify(['user: hi qwen', 'assistant: Hello there.']), 'Qwen Code 0.29: an entry in parts whole, its snapshot and notifications left out', texts({ messages: OTHER.qwen.read(q) }))
  // Copilot CLI 1.0.124: a reply in two parts, and an event kept again after its log rotated.
  const c = path.join(base, 'events.jsonl')
  const ev = (id, type, data) => JSON.stringify({ id, type, data, timestamp: 'x' })
  fs.writeFileSync(c, [JSON.stringify({ type: 'session.journal_link', data: { previousFile: 'events.1.jsonl', sessionId: 's' } }), ev('1', 'user.message', { content: 'hi copilot' }), ev('1', 'user.message', { content: 'hi copilot' }),
    ev('2', 'assistant.message', { content: 'Hel', chunkIndex: 0, chunkCount: 2 }), ev('3', 'assistant.message', { content: 'lo.', chunkIndex: 1, chunkCount: 2 }), ev('4', 'assistant.message', { content: 'a subagent', agentId: 'sub' })].join('\n') + '\n')
  ok(JSON.stringify(texts({ messages: OTHER.copilot.read(c) })) === JSON.stringify(['user: hi copilot', 'assistant: Hello.']), 'Copilot CLI 1.0.124: each event once, a reply in parts whole, a subagent\'s left out', texts({ messages: OTHER.copilot.read(c) }))
}

// ---------- a server, and the stand-in Codex ----------
const kit = await startKit('chat-logs', { env: { BRIDGE_TEST_LOG_LATE: '3000' } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
kit.program('codex', fs.readFileSync(path.join(TEST, 'stand-ins', 'codex.cjs'), 'utf8'))
const codexHome = path.join(kit.home, '.codex')
fs.mkdirSync(codexHome, { recursive: true })
fs.writeFileSync(path.join(codexHome, 'auth.json'), JSON.stringify({ tokens: { id_token: 'stand-in' } }))
const enc = encodeURIComponent
const flag = (n, on) => { const f = path.join(kit.home, n); if (on) fs.writeFileSync(f, ''); else fs.rmSync(f, { force: true }) }
const gotLog = () => { try { return fs.readFileSync(path.join(kit.home, 'codex-got.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const agentOf = async (paneId) => ((await kit.api('/fleet?all=1')).agents || []).find((x) => x.paneId === paneId)
const chat = (paneId) => kit.api(`/agents/${enc(paneId)}/transcript`).catch((e) => ({ error: e.message, messages: [] }))
const texts = (t) => (t.messages || []).map((m) => `${m.role}: ${m.text}`)
let cids = 0
const send = (paneId, text) => kit.api(`/agents/${enc(paneId)}/prompt`, { text, cid: `c-${++cids}` })
async function launch(name, prompt) {
  const dir = path.join(kit.home, 'work', name)
  fs.mkdirSync(dir, { recursive: true })
  const out = await kit.api('/agents/launch', { kind: 'codex', cwd: dir, label: name, newSpace: name, ...(prompt ? { prompt } : {}) })
  await until(async () => /Ask Codex to do anything/.test((await kit.api(`/agents/${enc(out.paneId)}/screen?lines=30`)).ansi || ''), 20000, 200)
  return { paneId: out.paneId, dir }
}
const two = (x) => String(x).padStart(2, '0')
const dayDir = (d) => path.join(codexHome, 'sessions', String(d.getFullYear()), two(d.getMonth() + 1), two(d.getDate()))
// A log another Codex wrote meanwhile: its first line as 0.174's, over 8 KB.
function otherLog(when, d, meta, words) {
  const id = crypto.randomUUID()
  const dir = dayDir(d)
  fs.mkdirSync(dir, { recursive: true })
  const f = path.join(dir, `rollout-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}-${id}.jsonl`)
  const at = new Date().toISOString()
  fs.writeFileSync(f, [
    { timestamp: at, ordinal: 0, type: 'session_meta', payload: { session_id: id, id, timestamp: when.toISOString(), cli_version: '0.174.0', source: 'cli', thread_source: 'user', base_instructions: { text: 'y'.repeat(12000) }, history_mode: 'paginated', ...meta } },
    { timestamp: at, ordinal: 1, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: words }] } },
    { timestamp: at, ordinal: 2, type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: `${words}: answered` }] } },
  ].map((x) => JSON.stringify(x)).join('\n') + '\n')
  return id
}

try {
  await kit.api('/setup', { name: 'Tester' })
  ok((await kit.api('/agents/catalog')).some((x) => x.kind === 'codex' && x.installed), 'the stand-in Codex is found')

  // ---------- Codex 0.174: found among the logs made meanwhile ----------
  const a = await launch('ledger')
  await sleep(1200)
  const now = new Date()
  const yesterday = new Date(Date.now() - 864e5)
  const decoys = [
    otherLog(now, now, { cwd: path.join(kit.home, 'work', 'elsewhere') }, 'not yours: another folder'),
    otherLog(now, now, { cwd: a.dir, thread_source: 'subagent', parent_thread_id: crypto.randomUUID(), source: { subagent: { thread_spawn: {} } } }, 'not yours: a subagent'),
    otherLog(now, now, { cwd: a.dir, source: 'exec' }, 'not yours: a one-off run'),
    otherLog(yesterday, yesterday, { cwd: a.dir }, 'not yours: an older conversation, written anew'),
  ]
  await sleep(3500) // (the fleet looks for its session meanwhile, as it does every few seconds)
  const early = (await agentOf(a.paneId))?.sessionId || null
  ok(!early, 'Codex before its first message: no log of its own yet, and none of the others taken for it', { early, decoys })
  await send(a.paneId, 'hello codex')
  const own = await until(() => gotLog().find((x) => x.text === 'hello codex')?.session, 15000, 200)
  const found = await until(async () => (await agentOf(a.paneId))?.sessionId, 15000, 300)
  ok(!!own && found === own, 'its conversation found once the message made its log: its own, not another made meanwhile', { own, found, decoys })
  const c1 = await until(async () => { const t = await chat(a.paneId); return texts(t).includes('assistant: Done: hello codex') && t }, 15000, 300) || await chat(a.paneId)
  ok(JSON.stringify(texts(c1)) === JSON.stringify(['user: hello codex', 'assistant: Done: hello codex']) && !c1.terminal && !c1.problem, 'its Chat from its log: your message and its reply, without the context Codex puts in as your words', texts(c1))

  // ---------- 0.160's log still read ----------
  flag('codex-old-format', true)
  const old = await launch('old-codex', 'Start the old one')
  await send(old.paneId, 'hello old codex')
  const c2 = await until(async () => { const t = await chat(old.paneId); return texts(t).includes('assistant: Done: hello old codex') && t }, 20000, 300) || await chat(old.paneId)
  ok(texts(c2).includes('user: Start the old one') && texts(c2).includes('user: hello old codex') && !c2.terminal, 'a log as Codex 0.160 wrote it (made as it starts, its first line short): its Chat as before', texts(c2))
  flag('codex-old-format', false)

  // ---------- no log found: said, with what its terminal showed ----------
  flag('codex-no-log', true)
  const lost = await launch('no-log')
  const before = await chat(lost.paneId)
  ok(!before.problem && !before.supported, 'before anything is sent, a new Codex has nothing to say yet (no problem)', before)
  await send(lost.paneId, 'hello there')
  const said = await until(async () => { const t = await chat(lost.paneId); return t.problem && texts(t).includes('assistant: Done: hello there') && t }, 20000, 300) || await chat(lost.paneId)
  ok(said.problem?.reason === 'no-log' && said.problem.version === '0.174.0' && said.terminal && texts(said).includes('user: hello there') && texts(said).includes('assistant: Done: hello there'),
    'no log found 3 s after a message: Chat says so (with Codex\'s version), your message and what its terminal showed after it', said)
  for (let i = 0; i < 3; i++) await chat(lost.paneId)
  const lines = () => kit.log().split('\n').filter((l) => l.startsWith('chat: Codex') && l.includes(lost.paneId))
  ok(lines().length === 1 && /^chat: Codex 0\.174\.0 \(.+\) shows replies from its terminal: no conversation found \d+ s after a message went in \((no log written in ~?\S*sessions since it started|\d+ logs? written in ~?\S*sessions since it started: [^)]*begun before it started[^)]*)\)$/.test(lines()[0]), 'server.log says why once, with Codex\'s version and where it looked', lines())

  // Typed in its terminal (nothing through Bridge AI): what its terminal shows last.
  const typed = await launch('typed')
  await kit.api(`/panes/${enc(typed.paneId)}/input`, { steps: [{ text: 'from the terminal' }, { keys: ['enter'] }] })
  const shown = await until(async () => { const t = await chat(typed.paneId); return t.problem && t.messages?.[0]?.screen && /Done: from the terminal/.test(t.messages[0].text) && t }, 20000, 300) || await chat(typed.paneId)
  ok(shown.problem?.reason === 'no-log' && shown.messages.length === 1 && shown.messages[0].role === 'assistant' && !/Ask Codex to do anything|for shortcuts/.test(shown.messages[0].text), 'typed in its terminal instead: Chat says so, with what its terminal shows last (its box and hints left out)', shown)
  flag('codex-no-log', false)

  // A log it can't read.
  flag('codex-odd-log', true)
  const odd = await launch('odd-log')
  await send(odd.paneId, 'hello odd')
  const oddSaid = await until(async () => { const t = await chat(odd.paneId); return t.problem && texts(t).includes('assistant: Done: hello odd') && t }, 20000, 300) || await chat(odd.paneId)
  ok(oddSaid.problem?.reason === 'unreadable' && texts(oddSaid).includes('user: hello odd'), 'its log there but nothing in it readable: said so, with your message and what its terminal showed', oddSaid)
  ok(kit.log().split('\n').some((l) => l.startsWith('chat: Codex 0.174.0') && l.includes(odd.paneId) && l.includes('has no message Bridge AI can read')), 'and server.log says that one too', kit.log().split('\n').filter((l) => l.startsWith('chat:')))
  flag('codex-odd-log', false)

  // ---------- in the app ----------
  for (const mode of ['light', 'dark']) {
    const { ctx, p, errors } = await page(b, kit.url, { mode, theme: mode === 'dark' ? 'midnight' : 'sky' })
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    const open = async (paneId) => {
      await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })), paneId)
      await p.locator(`textarea[data-composer="${paneId}"]`).waitFor({ timeout: 20000 })
      await p.evaluate((id) => window.dispatchEvent(new CustomEvent('cc-set-view', { detail: { paneId: id, view: 'chat' } })), paneId)
    }
    await open(a.paneId)
    const mine = await until(async () => (await p.locator('.chat .msg.user .msg-text').allInnerTexts()).some((x) => x.trim() === 'hello codex') && (await p.locator('.chat .msg.assistant .msg-text').allInnerTexts()).some((x) => x.trim() === 'Done: hello codex'), 15000, 200)
    ok(!!mine && !(await p.locator('.chat-term-note').count()), `${mode}: Codex's Chat shows your message and its reply, no note`, await p.locator('.chat').innerText().catch(() => ''))
    await shot(p, `${tag}chat-logs-codex-${mode}`)
    await open(lost.paneId)
    const note = p.locator('.chat-term-note.problem')
    const plain = await until(async () => /Codex's replies aren't showing here: open Terminal to see them\./.test(await note.innerText().catch(() => '')) && (await p.locator('.chat .msg.assistant .term-reply').allInnerTexts()).some((x) => x.trim() === 'Done: hello there'), 15000, 200)
    ok(!!plain && /Bridge AI hasn't found Codex's log of this conversation\./.test(await note.innerText()), `${mode}: the fallback says Codex's replies aren't showing here and why, over what its terminal showed`, await note.innerText().catch(() => ''))
    await shot(p, `${tag}chat-logs-fallback-${mode}`)
    await note.locator('button', { hasText: 'Open Terminal' }).click()
    ok(!!(await until(async () => (await p.evaluate(() => document.querySelector('.console [role="tab"][aria-selected="true"]')?.innerText.trim() || '')) === 'Terminal', 5000, 100)), `${mode}: Open Terminal there switches to its terminal`)
    await p.evaluate((id) => window.dispatchEvent(new CustomEvent('cc-set-view', { detail: { paneId: id, view: 'chat' } })), lost.paneId)
    await open(typed.paneId)
    const screenShown = await until(async () => /Below is what its terminal shows last\./.test(await p.locator('.chat-term-note.problem').innerText().catch(() => '')) && /Done: from the terminal/.test((await p.locator('.chat .term-reply').allInnerTexts()).join('\n')), 15000, 200)
    ok(!!screenShown, `${mode}: typed in its terminal, the fallback shows what its terminal shows last`, await p.locator('.chat').innerText().catch(() => ''))
    if (mode === 'light') await shot(p, `${tag}chat-logs-fallback-screen`)
    await open(odd.paneId)
    const unread = await until(async () => /Bridge AI can't read the log this version of Codex writes \(0\.174\.0\)\./.test(await p.locator('.chat-term-note.problem').innerText().catch(() => '')), 15000, 200)
    ok(!!unread, `${mode}: a log it can't read: said so, with its version`, { chat: await p.locator('.chat').innerText().catch((e) => e.message), api: await chat(odd.paneId) })
    if (mode === 'dark') await shot(p, `${tag}chat-logs-unreadable-dark`)
    ok(!errors.length, `${mode}: no page errors`, errors)
    await ctx.close()
  }
  // On a phone: the note's first words, the terminal a tap away, and it fits.
  {
    const v = await page(b, kit.url, { mode: 'dark', theme: 'midnight', phone: true })
    await v.p.waitForSelector('.tabbar button', { timeout: 20000 })
    await listening(v.p, 'bridge-open-agent')
    await v.p.evaluate((paneId) => { localStorage.setItem('cc-agent-views', JSON.stringify({ [paneId]: 'chat' })); window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })) }, lost.paneId)
    const note = v.p.locator('.chat-term-note.problem')
    const seen = await until(async () => /Codex's replies aren't showing here/.test(await note.innerText().catch(() => '')) && (await v.p.locator('.chat .msg.assistant .term-reply').count()) > 0, 15000, 200)
    ok(!!seen, 'on a phone: the fallback says Codex\'s replies aren\'t showing here, over what its terminal showed', await v.p.locator('.chat').innerText().catch(() => ''))
    const box = await note.boundingBox()
    ok(!!box && box.x >= 0 && box.x + box.width <= 390 + 1, 'and the note fits the phone', box)
    await shot(v.p, `${tag}chat-logs-fallback-phone`)
    await note.locator('button', { hasText: 'Open Terminal' }).tap()
    ok(!!(await until(async () => (await v.p.evaluate(() => document.querySelector('.console [role="tab"][aria-selected="true"]')?.getAttribute('title') || '')) === 'Terminal', 5000, 100)), 'and Open Terminal there switches to its terminal')
    ok(!v.errors.length, 'no page errors on the phone', v.errors)
    await v.ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-2500))
} finally {
  kit.stop()
  await b.close().catch(() => {})
}
process.exit(done().fail ? 1 : 0)
