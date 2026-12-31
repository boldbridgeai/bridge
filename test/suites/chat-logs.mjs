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
//   Grok Build's (1.0): found by its folder's name, as it's written or, for a very long one, by the
//     .cwd in it, and by its id; what's said in pieces whole, what isn't yours left out, what it did
//     and changed (with its diff), its plan, the model it's on, a rewind taking the conversation back; an older line without its envelope;
//   a new conversation begun in the same terminal (Codex's /new, Claude Code's /clear, each a new log
//     of its own; Claude Code moved to the background, followed while it works): Chat follows it
//     there, and server.log says so; a log found that stops having what's
//     sent (Codex writing it somewhere Bridge AI doesn't read), 3 s on: said, as below, never a chat
//     that stops with nothing said;
//   Chat behind its terminal (server/chatlag.js): its answer or its steps on its screen and not in its
//     log, or what was sent not in it while it works on it: one line saying so, with Open Terminal,
//     gone once its log has it; never for a long command, a long think, a reply being written, a
//     question, a queue, one just started, a turn that's over or what its terminal says itself;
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
import { startKit, checks, until, sleep, browser, page, shot, listening, showView, TEST, OUT, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('chat-logs')
if (IS_WIN) { skip('chat-logs', 'the stand-in Codex draws and reads as a POSIX terminal does'); process.exit(done().fail ? 1 : 0) }

// ---------- in this process: logs as each writes them ----------
{
  const base = path.join(OUT, 'kits', 'chat-logs-own')
  fs.rmSync(base, { recursive: true, force: true })
  process.env.BRIDGE_HOME = path.join(base, 'data')
  process.env.CODEX_HOME = path.join(base, 'codex')
  const { transcript, preview, opening, logsNear, heardIn, words, replyDiffs, modelOf, codexThreads } = await import('../../server/transcripts.js')
  const { OTHER } = await import('../../server/otherlogs.js')
  const day = path.join(process.env.CODEX_HOME, 'sessions', '2026', '12', '01')
  fs.mkdirSync(day, { recursive: true })
  const cwd = path.join(base, 'work')
  let n = 0
  const ln = (type, payload) => `${JSON.stringify({ timestamp: new Date().toISOString(), ordinal: n++, type, payload })}\n`
  const meta = (id, more = {}) => ln('session_meta', { session_id: id, id, timestamp: '2026-12-01T09:00:00.000Z', cwd, cli_version: '0.174.0', source: 'cli', thread_source: 'user', base_instructions: { text: 'x'.repeat(12000) }, history_mode: 'paginated', ...more })
  const say = (role, text) => ln('response_item', { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] })
  const texts = (t) => (t.messages || []).map((m) => `${m.role}: ${m.text}`)

  // A message sent before a turn that wrote more than 1 MB after it: still found in the log it went on in.
  {
    const [was, now] = [crypto.randomUUID(), crypto.randomUUID()]
    const at = Date.now() - 600e3
    const d = new Date()
    const today = path.join(process.env.CODEX_HOME, 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'))
    fs.mkdirSync(today, { recursive: true })
    fs.writeFileSync(path.join(today, `rollout-2026-12-01T08-00-00-${was}.jsonl`), meta(was) + say('user', 'old'))
    const lines = [ln('session_meta', { id: now, cwd, source: 'cli', thread_source: 'user' }), `${JSON.stringify({ timestamp: new Date(at).toISOString(), type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'a long job' }] } })}\n`]
    for (let i = 0; i < 30; i++) lines.push(`${JSON.stringify({ timestamp: new Date(at + 1000 + i).toISOString(), type: 'response_item', payload: { type: 'function_call_output', call_id: `c${i}`, output: 'x'.repeat(100000) } })}\n`)
    const f = path.join(today, `rollout-2026-12-01T08-05-00-${now}.jsonl`)
    fs.writeFileSync(f, lines.join(''))
    const near = logsNear('codex', cwd, at - 50).find((l) => l.id === now)
    ok(near && heardIn('codex', near.file, at - 50).said.some((m) => m.t === at && m.w === words('a long job')), 'a message is found in a log that has 3 MB after it')
    fs.rmSync(f)
    fs.rmSync(path.join(today, `rollout-2026-12-01T08-00-00-${was}.jsonl`))
  }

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

  // Written by Codex's shared background server on its own date, a day on from this computer's (one
  // started by another program in another time zone): found there too.
  {
    const ahead = new Date(Date.now() + 864e5)
    const two = (x) => String(x).padStart(2, '0')
    const dir = path.join(process.env.CODEX_HOME, 'sessions', String(ahead.getFullYear()), two(ahead.getMonth() + 1), two(ahead.getDate()))
    fs.mkdirSync(dir, { recursive: true })
    const A = crypto.randomUUID()
    const since = Date.now() - 2000
    fs.writeFileSync(path.join(dir, `rollout-${ahead.getFullYear()}-${two(ahead.getMonth() + 1)}-${two(ahead.getDate())}T01-00-00-${A}.jsonl`), ln('session_meta', { session_id: A, id: A, timestamp: new Date().toISOString(), cwd, cli_version: '0.174.0', source: 'vscode', thread_source: 'user', originator: 'codex-tui', base_instructions: { text: 'x'.repeat(12000) }, history_mode: 'paginated' }) + say('user', 'filed under tomorrow') + say('assistant', 'found anyway'))
    const got = logsNear('codex', cwd, since).find((l) => l.id === A)?.id
    ok(got === A && JSON.stringify(texts(transcript({ kind: 'codex', sessionId: A, cwd }))) === JSON.stringify(['user: filed under tomorrow', 'assistant: found anyway']), 'Codex\'s background server filed today\'s log under tomorrow\'s date (its own time zone): found, and read', { got, A })
  }

  // Its own subagents, each a thread with a log of its own that names the one that started it: at work
  // until that log says its turn is over, or has been quiet for 20 minutes.
  {
    const d = new Date()
    const today = path.join(process.env.CODEX_HOME, 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'))
    fs.mkdirSync(today, { recursive: true })
    const thread = (id, parent, marks, { more = null, quiet = 0 } = {}) => {
      const f = path.join(today, `rollout-2026-12-01T13-00-00-${id}.jsonl`)
      fs.writeFileSync(f, meta(id, parent ? { parent_thread_id: parent, thread_source: 'subagent', source: { subagent: { thread_spawn: { parent_thread_id: parent, depth: 1 } } }, ...more } : {}) + marks.map((m) => ln('event_msg', { type: m })).join(''))
      if (quiet) fs.utimesSync(f, new Date(Date.now() - quiet), new Date(Date.now() - quiet))
      return f
    }
    const [me, one, two, under, over, crashed, other, theirs] = Array.from({ length: 8 }, () => crypto.randomUUID())
    thread(me, null, ['task_started', 'task_complete'])
    const f1 = thread(one, me, ['task_started'])
    const f2 = thread(two, me, ['task_started', 'task_complete', 'task_started'])
    const f3 = thread(under, two, ['task_started'])
    thread(over, me, ['task_started', 'task_complete'])
    thread(crashed, me, ['task_started'], { quiet: 25 * 60_000 })
    thread(other, null, ['task_started'])
    thread(theirs, other, ['task_started'])
    const ids = (since) => codexThreads({ sessionId: me, cwd }, since).agents.map((x) => x.id).sort()
    const all = ids(), before = ids(Date.now() + 1000)
    for (const f of [f1, f2, f3]) fs.appendFileSync(f, ln('event_msg', { type: 'task_complete' }))
    ok(JSON.stringify(all) === JSON.stringify([one, two, under].sort()) && !before.length && !ids().length, 'Codex\'s own subagents at work, and theirs: not one that\'s over, crashed, another conversation\'s or from before it was started again; none once each has said it\'s done', { all, before, after: ids() })
  }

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

  // Grok Build 1.0, as its user guide and its source have it.
  {
    process.env.GROK_HOME = path.join(base, 'grok')
    const at = path.join(base, 'a shop (new)')
    fs.mkdirSync(at, { recursive: true })
    const enc = encodeURIComponent(at).replace(/[()]/g, (x) => (x === '(' ? '%28' : '%29'))
    const [G, L] = [crypto.randomUUID(), crypto.randomUUID()]
    const up = (update, more = {}) => ({ timestamp: 1798300000, method: 'session/update', params: { sessionId: G, update, ...more } })
    const you = (text, n) => up({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text }, ...(n == null ? {} : { _meta: { modelId: 'grok-code-1', promptIndex: n } }) })
    const it = (text) => up({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } })
    const put = (dir, id, rows) => { const d = path.join(process.env.GROK_HOME, 'sessions', dir, id); fs.mkdirSync(d, { recursive: true }); const f = path.join(d, 'updates.jsonl'); fs.writeFileSync(f, rows.map((r) => `${JSON.stringify(r)}\n`).join('')); return f }
    const rows = [
      up({ sessionUpdate: 'available_commands_update', availableCommands: [] }),
      you('<fork-context>\nwhat was said before\n</fork-context>\nFix the ', 0), you('totals', 0),
      up({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Hm.' } }), it('Looking '), it('now.'),
      up({ sessionUpdate: 'plan', entries: [{ content: 'Read it', status: 'completed', priority: 'medium' }, { content: 'Fix it', status: 'in_progress', priority: 'medium' }] }),
      up({ sessionUpdate: 'tool_call', toolCallId: 'call_1', title: 'Edit `totals.js`', kind: 'edit', status: 'pending', locations: [{ path: path.join(at, 'totals.js') }] }),
      up({ sessionUpdate: 'tool_call_update', toolCallId: 'call_1', status: 'completed', content: [{ type: 'diff', path: path.join(at, 'totals.js'), oldText: 'a\nb', newText: 'a\nc\nd' }] }),
      up({ sessionUpdate: 'tool_call', toolCallId: 'call_2', title: 'npm test', kind: 'execute', status: 'completed', rawInput: { command: 'npm test' } }),
      it('Fixed.'), you('a reminder of its own'),
      you('and the footer', 1), it('Done, wrongly.'),
      { timestamp: 1798300100, method: '_x.ai/session/update', params: { sessionId: G, update: { sessionUpdate: 'rewind_marker', target_prompt_index: 1 } } },
      { sessionId: G, update: { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'and the header' }, _meta: { modelId: 'grok-code-2', promptIndex: 1 } } }, it('The header is done.'),
    ]
    const f = put(enc, G, rows)
    const g = transcript({ kind: 'grok', sessionId: G, cwd: at })
    ok(OTHER.grok.locate(G, at) === f && OTHER.grok.locate(G, '') === f && OTHER.grok.locate('../../x', at) === null, 'Grok Build: a conversation found by its folder and its id, or its id alone', OTHER.grok.locate(G, at))
    const said = (g.messages || []).filter((m) => m.role !== 'tool').map((m) => `${m.role}: ${m.text}`)
    ok(JSON.stringify(said) === JSON.stringify(['user: Fix the totals', 'assistant: Looking now.', 'assistant: Fixed.', 'user: and the header', 'assistant: The header is done.']), 'what\'s said in pieces is whole, its own reminders and a fork\'s context left out, and a rewind takes back what it did', said)
    const did = OTHER.grok.read(f).filter((m) => m.role === 'tool')
    ok(did.length === 3 && did[0].plan?.map((x) => x.status).join() === 'done,active' && did[1].tool === 'Edit' && did[1].file.endsWith('totals.js') && did[1].changes?.[0]?.add === 2 && did[1].changes[0].del === 1 && did[2].tool === 'Bash' && did[2].hint === 'npm test', 'its plan, the file it changed and by how much, and the command it ran', did)
    const [d] = replyDiffs({ kind: 'grok', sessionId: G, cwd: at }, [did[1].call || '']).files
    ok(d?.path === path.join(at, 'totals.js') && d.lines.join('|') === '@@| a|-b|+c|+d', 'what it changed opens as a diff', d)
    ok(modelOf({ kind: 'grok', sessionId: G, cwd: at })?.reply?.model === 'grok-code-2', 'and the model it\'s on is the one its latest message went to', modelOf({ kind: 'grok', sessionId: G, cwd: at }))
    const long = path.join(base, 'x'.repeat(120), 'y'.repeat(120))
    fs.mkdirSync(long, { recursive: true })
    const lf = put(`${'y'.repeat(30)}-0123456789abcdef`, L, [you('hi', 0), it('Hello.')])
    fs.writeFileSync(path.join(path.dirname(path.dirname(lf)), '.cwd'), long)
    ok(OTHER.grok.locate(L, long) === lf && OTHER.grok.discover(long, Date.now() - 60e3) === L && !OTHER.grok.discover(long, Date.now() - 60e3, new Set([L])), 'one in a folder with a very long name: by the .cwd kept with it', OTHER.grok.locate(L, long))
    fs.writeFileSync(path.join(path.dirname(lf), 'summary.json'), JSON.stringify({ session_kind: 'subagent' }))
    ok(!OTHER.grok.discover(long, Date.now() - 60e3), 'a subagent\'s conversation is never taken for the agent\'s')
    delete process.env.GROK_HOME
  }

  // When Chat may be behind (server/chatlag.js), from what a terminal shows, what Chat and the log
  // have and what was sent: said when the agent's words or steps, or what you sent, aren't there;
  // never for what only takes long, waits, or is the terminal's own.
  {
    const { makeChatLag } = await import('../../server/chatlag.js')
    const rule = '─'.repeat(60)
    const claude = (rows, { spin = '✻ Cooked for 6s', box = '', foot = ['  ⏵⏵ auto mode on (shift+tab to cycle)'] } = {}) => ['✻ Welcome to Claude Code!', '', ...rows, '', spin, '', rule, `❯ ${box}`, rule, ...foot, '', ''].join('\r\n')
    const codex = (rows, { spin = '' } = {}) => ['>_ OpenAI Codex (v0.174.0)', '', ...rows, '', spin, '', '› Ask Codex to do anything', '', '  ? for shortcuts', '  GPT-6.3-Astra low · Context 4% used · ~/shop'].join('\r\n')
    const SPIN = '✻ Pondering… (2m 14s · ↓ 3.1k tokens · esc to interrupt)'
    const you = (text) => ({ role: 'user', text })
    const it = (text) => ({ role: 'assistant', text })
    const step = (tool, hint) => ({ role: 'tool', tool, hint })
    let runs = 0
    // Looked at ten times over two seconds, a message late after 400 ms: what was said, in order.
    const run = async ({ kind = 'claude', status = 'idle', screens, messages, log = '', missing = null, chat = {}, ...more }) => {
      const logFile = path.join(base, `lag-${++runs}.jsonl`)
      fs.writeFileSync(logFile, log || messages.map((m) => JSON.stringify(m)).join('\n'))
      let i = 0
      const at = (x) => (typeof x === 'function' ? x(i) : x)
      const lag = makeChatLag({ read: async () => at(screens), missing: () => missing, late: 400, every: 0 })
      const said = []
      for (; i < 10; i++) { said.push(await lag.look({ paneId: 'p', kind, sessionId: 's', status: at(status), ...more }, { messages: at(messages), limit: null, ...chat }, logFile)); await sleep(200) }
      return said
    }
    const REPLY = 'The totals drift because every line is rounded before they are added up.'
    const asked = [you('Why do the totals drift?')]
    const cases = {
      behind: {
        'its answer is in its terminal and not in Chat, its turn over': { screens: claude(['❯ Why do the totals drift?', '', `⏺ ${REPLY}`]), messages: asked, log: 'x' },
        'an answer that only says your words again': { kind: 'codex', screens: codex(['› Why do the totals drift?', '', '• Done: why do the totals drift?']), messages: asked },
        'the same after an earlier answer Chat has': { screens: claude(['⏺ All the billing tests pass now.', '', '❯ Why do the totals drift?', '', `⏺ ${REPLY}`]), messages: [you('Run them'), it('All the billing tests pass now.'), ...asked], log: 'x' },
        'its steps go on in its terminal while its log stands still': { status: 'working', screens: claude(['⏺ Bash(pytest billing/ledger)', '  ⎿  12 passed', '', '⏺ Update(billing/ledger.py)', '  ⎿  Added 1 line'], { spin: SPIN }), messages: [...asked, step('Read', 'billing/totals.py')] },
        'what was sent isn\'t in its log while it works': { status: 'working', screens: claude([], { spin: SPIN }), messages: asked, missing: { first: Date.now() - 60e3, last: Date.now() - 60e3, written: Date.now() - 65e3 } },
        'Codex\'s answer is in its log in a way Chat can\'t read': { kind: 'codex', screens: codex(['› Why do the totals drift?', '', `• ${REPLY}`]), messages: asked, log: JSON.stringify({ type: 'turn_record', words: REPLY }) },
      },
      not: {
        'a long command': { status: 'working', screens: (i) => claude([`${i % 2 ? '⏺' : ' '} Bash(npm run test:everything --workspace billing)`, '  ⎿  Running… (4m 2s)'], { spin: SPIN }), messages: [...asked, step('Bash', 'Run every test')], log: '{"name":"Bash","input":{"command":"npm run test:everything --workspace billing"}}' },
        'a long think': { status: 'working', screens: (i) => claude([`⏺ ${REPLY}`], { spin: `✻ Pondering… (${i + 90}s · thinking)` }), messages: [...asked, it(REPLY), you('Fix it')] },
        'a message its log has in other words, and goes on after': { status: 'working', screens: claude([], { spin: SPIN }), messages: asked, missing: { first: Date.now() - 60e3, last: Date.now() - 60e3, written: Date.now() } },
        'a reply being written': { status: 'working', screens: (i) => claude([`⏺ ${REPLY} ${'Then I looked at how each invoice adds its tax. '.repeat(i + 12)}`], { spin: SPIN }), messages: asked },
        'one waiting on your answer': { status: 'blocked', screens: claude([`⏺ ${REPLY}`, '', '⏺ Bash(npm run deploy:production)']), messages: asked },
        'one asking while it works': { status: 'working', asking: { title: 'Which one?' }, screens: claude([`⏺ ${REPLY}`, '', '⏺ Bash(npm run deploy:production)']), messages: asked },
        'messages queued in its terminal': { kind: 'codex', status: 'working', screens: codex(['• Ran npm run build --workspace billing', '  └ built in 4.1s', '', '• Working (72s • esc to interrupt)', '', '• Queued follow-up inputs', '  ↳ Then check every invoice from the last quarter and tell me which ones are off']), messages: [...asked, step('exec', 'npm run build --workspace billing')] },
        'one that has just started': { screens: claude([]), messages: [] },
        'a turn that is over': { screens: claude(['⏺ Fixed, see the pull request (https://example.com/pull/4). What changed:', '', '  ┌──────────┬─────────┐', '  │ File     │ Lines   │', '  └──────────┴─────────┘', '', '  - billing/ledger.py rounds once']), messages: [...asked, it('**Fixed**, see [the pull request](https://example.com/pull/4). What changed:\n\n| File | Lines |\n|---|---|\n\n- `billing/ledger.py` rounds once')] },
        'what its terminal says itself': { screens: claude([`⏺ ${REPLY}`, '', '⏺ Background command "Build the app" completed (exit code 0)', '', '⏺ Searched for 2 patterns, read 14 files (ctrl+o to expand)', '', '● How is Claude doing this session? (optional)', '  1: Bad    2: Fine   3: Good   0: Dismiss']), messages: [...asked, it(REPLY)] },
        'a list open over its box': { screens: ['⏺ Something else said here at some length, not in Chat.', '', '  Select model', '  ❯ 1. Opus', '    2. Sonnet'].join('\r\n'), messages: asked },
        'one of its helpers\' conversations in its terminal': { status: 'working', screens: claude(['⏺ Grep(quantize in billing)', '', '⏺ Read(billing/invoices.py)'], { spin: SPIN, foot: ['  ⏵⏵ auto mode on', '  ◯ main', '  ⏺ Explore  Look for rounding   11m 2s'] }), messages: asked },
        'a limit it says it hit': { screens: claude(['⏺ You\'ve hit your weekly limit, and it comes back on Monday morning at five']), messages: asked, chat: { limit: { window: 'weekly' } } },
        'Codex stopped while it was thinking': { kind: 'codex', screens: codex(['› Why do the totals drift?', '', '• Looking at how the ledger rounds each line first', '', '■ Conversation interrupted - tell the model what to do differently.']), messages: asked, log: '{"summary":"Looking at how the ledger rounds each line first"}' },
      },
    }
    const all = async (list) => Object.fromEntries(await Promise.all(Object.entries(list).map(async ([name, c]) => [name, await run(c)])))
    const got = { behind: await all(cases.behind), not: await all(cases.not) }
    ok(Object.values(got.behind).every((x) => x.at(-1) === true), 'Chat may be behind: said when its answer, its steps or what you sent aren\'t in it', got.behind)
    ok(Object.values(got.not).every((x) => !x.includes(true)), 'and not for a long command, a long think, a reply being written, a question, a queue, one just started, a turn that\'s over, a limit, or what its terminal says itself', Object.fromEntries(Object.entries(got.not).filter(([, x]) => x.includes(true))))
    // Not before it has stayed so a while, and over by itself once Chat has it.
    const back = await run({ screens: claude(['❯ Why do the totals drift?', '', `⏺ ${REPLY}`]), messages: (i) => (i < 6 ? asked : [...asked, it(REPLY)]), log: 'x' })
    ok(back[0] === false && back[5] === true && back.slice(6).every((x) => x === false), 'it takes a moment to be said, and goes once Chat has the answer', back)
  }

  // Antigravity CLI: its conversations are all in one folder and its first message doesn't say which
  // folder it's from, so two started moments apart each find their own by the message they were
  // started with, and one begun with the other's is left for that one, even when it's the older.
  {
    process.env.AGY_HOME = path.join(base, 'agy')
    const since = Date.now() - 1000
    const conv = (id, text, at) => {
      const d = path.join(process.env.AGY_HOME, 'brain', id, '.system_generated', 'logs')
      fs.mkdirSync(d, { recursive: true })
      fs.writeFileSync(path.join(d, 'transcript.jsonl'), `${JSON.stringify({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: new Date(at).toISOString(), content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is now.\n</ADDITIONAL_METADATA>` })}\n`)
    }
    const one = crypto.randomUUID()
    const two = crypto.randomUUID()
    conv(one, 'Start one', Date.now() - 500)
    const onlyOne = OTHER.agy.discover(path.join(base, 'two'), since, new Set(), { said: 'Start two', others: ['Start one'] })
    conv(two, 'Start   two', Date.now())
    const got = { two: OTHER.agy.discover(path.join(base, 'two'), since, new Set(), { said: 'Start two', others: ['Start one'] }), one: OTHER.agy.discover(path.join(base, 'one'), since, new Set([two]), { said: 'Start one', others: [] }) }
    const plain = OTHER.agy.discover(path.join(base, 'x'), since, new Set())
    ok(onlyOne === null && got.two === two && got.one === one && plain === one, 'Antigravity CLI: two started together each find the conversation begun with their own first message, never the other\'s (and without one, the oldest, as before)', { onlyOne, got, plain, one, two })
    delete process.env.AGY_HOME
  }
}

// ---------- a server, and the stand-in Codex ----------
const kit = await startKit('chat-logs', { env: { BRIDGE_TEST_LOG_LATE: '3000' } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
kit.program('codex', fs.readFileSync(path.join(TEST, 'stand-ins', 'codex.cjs'), 'utf8'))
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const codexHome = path.join(kit.home, '.codex')
fs.mkdirSync(codexHome, { recursive: true })
fs.writeFileSync(path.join(codexHome, 'auth.json'), JSON.stringify({ tokens: { id_token: 'stand-in' } }))
const enc = encodeURIComponent
const flag = (n, on) => { const f = path.join(kit.home, n); if (on) fs.writeFileSync(f, ''); else fs.rmSync(f, { force: true }) }
const gotLog = () => { try { return fs.readFileSync(path.join(kit.home, 'codex-got.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const agentOf = async (paneId) => ((await kit.api('/fleet?all=1')).agents || []).find((x) => x.paneId === paneId)
const lagged = new Set() // each agent whose Chat ever said it may be behind
const chat = (paneId) => kit.api(`/agents/${enc(paneId)}/transcript`).then((t) => { if (t.behind) lagged.add(paneId); return t }, (e) => ({ error: e.message, messages: [] }))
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

  // ---------- a new conversation in the same terminal: followed there ----------
  // (Codex's /new, or a thread picked in its /resume: a new thread, a new log, the old one as it was.
  // Its Chat stopped at the old one's last message, with nothing said, and so did its tile.)
  const fresh = await launch('fresh-chat')
  await send(fresh.paneId, 'first in the old chat')
  const was = await until(async () => { const y = await agentOf(fresh.paneId); return texts(await chat(fresh.paneId)).includes('assistant: Done: first in the old chat') && y?.sessionId }, 20000, 300)
  await send(fresh.paneId, '/new')
  await sleep(600)
  await send(fresh.paneId, 'after the new chat')
  const newer = await until(() => gotLog().filter((x) => x.text === 'after the new chat').at(-1)?.session, 15000, 200)
  const followed = await until(async () => { const t = await chat(fresh.paneId); return texts(t).includes('assistant: Done: after the new chat') && t }, 20000, 300) || await chat(fresh.paneId)
  const nowOn = (await agentOf(fresh.paneId))?.sessionId
  ok(!!was && !!newer && newer !== was && nowOn === newer && JSON.stringify(texts(followed)) === JSON.stringify(['user: after the new chat', 'assistant: Done: after the new chat']) && !followed.problem && !followed.terminal,
    'Codex began a new conversation in its terminal (/new): Chat follows it there, with what was sent after, and the agent goes on with it', { was, newer, nowOn, chat: texts(followed), problem: followed.problem })
  ok(kit.log().split('\n').some((l) => l.startsWith('chat: Codex 0.174.0') && l.includes(fresh.paneId) && l.includes('goes on in another conversation\'s log now')), 'and server.log says so, with Codex\'s version', kit.log().split('\n').filter((l) => l.startsWith('chat:')))

  // ---------- its log stops having what's sent: said, never a chat that stops ----------
  const stops = await launch('log-stops')
  await send(stops.paneId, 'still in its log')
  await until(async () => texts(await chat(stops.paneId)).includes('assistant: Done: still in its log'), 20000, 300)
  flag('codex-log-stops', true)
  await send(stops.paneId, 'not in its log')
  const behind = await until(async () => { const t = await chat(stops.paneId); return t.problem && t }, 20000, 300) || await chat(stops.paneId)
  ok(behind.problem?.reason === 'stale' && behind.problem.version === '0.174.0' && behind.terminal && texts(behind).includes('user: not in its log') && texts(behind).includes('assistant: Done: not in its log'),
    'its log found, but without what was sent 3 s on: Chat says so (with Codex\'s version), your messages and what its terminal showed', { problem: behind.problem, chat: texts(behind) })
  for (let i = 0; i < 3; i++) await chat(stops.paneId)
  const staleLines = kit.log().split('\n').filter((l) => l.startsWith('chat: Codex') && l.includes(stops.paneId))
  ok(staleLines.length === 1 && /^chat: Codex 0\.174\.0 \(.+\) shows replies from its terminal: the message that went in \d+ s ago isn't in the log found for it \(.+rollout-.+\.jsonl\), nor in another log of its folder$/.test(staleLines[0]), 'server.log says why once, with Codex\'s version and the log it has', staleLines)
  flag('codex-log-stops', false)

  // ---------- Chat behind its terminal: said while it is, and only then ----------
  // (server/chatlag.js. Its log stops partway through a turn: your message in it, its answer not.)
  const lag = await launch('chat-behind')
  await send(lag.paneId, 'the first one')
  await until(async () => texts(await chat(lag.paneId)).includes('assistant: Done: the first one'), 20000, 300)
  await send(lag.paneId, 'busy 8 add up the ledger')
  await until(async () => texts(await chat(lag.paneId)).includes('user: busy 8 add up the ledger'), 10000, 200)
  // (At work for longer than a message may take, with nothing new in its log: not behind.)
  let early8 = false
  for (const end = Date.now() + 6300; Date.now() < end; await sleep(250)) early8 ||= !!(await chat(lag.paneId)).behind
  flag('codex-log-stops', true)
  const lagSaid = await until(async () => { const t = await chat(lag.paneId); return t.behind && t }, 25000, 250) || await chat(lag.paneId)
  ok(!early8 && lagSaid.behind === true && !lagSaid.problem && texts(lagSaid).at(-1) === 'user: busy 8 add up the ledger' && ['idle', 'done'].includes((await agentOf(lag.paneId))?.status),
    'its answer in its terminal and not in its log: Chat says it may be behind; not while it only worked long', { early8, behind: lagSaid.behind, problem: lagSaid.problem, chat: texts(lagSaid) })
  const lagLines = kit.log().split('\n').filter((l) => l.includes(lag.paneId) && l.includes('may be behind'))
  ok(lagLines.length === 1 && lagLines[0].startsWith('chat: Codex 0.174.0') && !/ledger/.test(lagLines[0]), 'server.log says so once, with Codex\'s version and none of its words', lagLines)
  // What was sent isn't in its log, while it works on it.
  const unsent = await launch('sent-missing')
  flag('codex-log-stops', false)
  await send(unsent.paneId, 'the first one here')
  await until(async () => texts(await chat(unsent.paneId)).includes('assistant: Done: the first one here'), 20000, 300)
  flag('codex-log-stops', true)
  await send(unsent.paneId, 'busy 14 write the export')
  const unsentSaid = await until(async () => { const t = await chat(unsent.paneId); return t.behind && t }, 13000, 250)
  ok(!!unsentSaid && (await agentOf(unsent.paneId))?.status === 'working' && !texts(unsentSaid).includes('user: busy 14 write the export'), 'what was sent isn\'t in its log while it works on it: said then too, not only once it\'s done', { behind: unsentSaid?.behind, status: (await agentOf(unsent.paneId))?.status })
  flag('codex-log-stops', false)

  // Claude Code's /clear, a new session with a new id: followed the same way.
  const cdir = path.join(kit.home, 'work', 'claude-clear')
  fs.mkdirSync(cdir, { recursive: true })
  const cl = await kit.api('/agents/launch', { kind: 'claude', cwd: cdir, label: 'claude-clear', newSpace: 'claude-clear', prompt: 'busy 1' })
  const first = await until(async () => { const y = await agentOf(cl.paneId); return ['idle', 'done'].includes(y?.status) && texts(await chat(cl.paneId)).includes('assistant: Done with turn 1.') && y.sessionId }, 20000, 300)
  await sleep(3300)
  await send(cl.paneId, '/clear')
  await sleep(800)
  await send(cl.paneId, 'after the clear')
  const clChat = await until(async () => { const t = await chat(cl.paneId); return texts(t).includes('user: after the clear') && texts(t).some((x) => /^assistant: Done with turn/.test(x)) && t }, 20000, 300) || await chat(cl.paneId)
  const clNow = (await agentOf(cl.paneId))?.sessionId
  ok(!!first && !!clNow && clNow !== first && !texts(clChat).includes('user: busy 1') && !clChat.problem, 'Claude Code began a new session (/clear): Chat follows it there, and the agent goes on with it', { first, clNow, chat: texts(clChat), problem: clChat.problem })

  // Moved to the background, it goes on in a log that says it's forked from the one Chat has. Followed
  // while it works: the message, and what it says, were hidden until the turn was over.
  const bdir = path.join(kit.home, 'work', 'claude-bg')
  fs.mkdirSync(bdir, { recursive: true })
  const bg = await kit.api('/agents/launch', { kind: 'claude', cwd: bdir, label: 'claude-bg', newSpace: 'claude-bg', prompt: 'busy 1 hold' })
  const bgWas = await until(async () => { const y = await agentOf(bg.paneId); return ['idle', 'done'].includes(y?.status) && texts(await chat(bg.paneId)).includes('assistant: Done with turn 1.') && y.sessionId }, 20000, 300)
  // (Another fork of it, made elsewhere, which doesn't have what's sent here: never taken for it.)
  const logs = path.join(kit.home, '.claude', 'projects', fs.realpathSync(bdir).replace(/[^a-zA-Z0-9]/g, '-'))
  const other = crypto.randomUUID()
  await send(bg.paneId, '/bg')
  await sleep(800)
  const sentAt = Date.now()
  await send(bg.paneId, 'after the move')
  fs.writeFileSync(path.join(logs, `${other}.jsonl`), [{ type: 'derived-from', v: 1, sessionId: other, sessions: [{ type: 'claude_code_session', id: bgWas, via: 'fork' }] },
    { type: 'user', sessionId: other, uuid: 'o1', parentUuid: null, timestamp: new Date().toISOString(), message: { role: 'user', content: 'something else' } }].map((x) => JSON.stringify(x)).join('\n') + '\n')
  const unopened = await until(async () => { const y = await agentOf(bg.paneId); return y?.sessionId !== bgWas && y }, 12000, 200)
  ok(!!unopened && unopened.sessionId !== other && unopened.status === 'working', 'Claude Code moved to the background: the agent goes on with its new session with Chat closed', { was: bgWas, now: unopened?.sessionId, other, status: unopened?.status })
  const bgChat = await until(async () => { const t = await chat(bg.paneId); return texts(t).includes('user: after the move') && t }, 12000, 200) || await chat(bg.paneId)
  const bgNow = await agentOf(bg.paneId)
  ok(!!bgWas && bgNow?.sessionId !== bgWas && bgNow?.sessionId !== other && bgNow?.status === 'working' && texts(bgChat).includes('assistant: Done with turn 1.') && texts(bgChat).includes('user: after the move') && !bgChat.problem && !bgChat.terminal,
    'and Chat shows it while it works, with what came before', { after: Date.now() - sentAt, status: bgNow?.status, was: bgWas, now: bgNow?.sessionId, other, chat: texts(bgChat), problem: bgChat.problem })
  fs.writeFileSync(path.join(kit.home, `claude-go-${bgNow?.sessionId}`), '')
  const bgDone = await until(async () => { const t = await chat(bg.paneId); return texts(t).at(-1) === 'assistant: Done with turn 2.' && t }, 15000, 200) || await chat(bg.paneId)
  ok(texts(bgDone).at(-1) === 'assistant: Done with turn 2.', 'and its reply is the last message', texts(bgDone))

  // ---------- a reply's own words aren't a question, nor a limit ----------
  const wdir = path.join(kit.home, 'work', 'claude-words')
  fs.mkdirSync(wdir, { recursive: true })
  const wa = await kit.api('/agents/launch', { kind: 'claude', cwd: wdir, label: 'claude-words', newSpace: 'claude-words', prompt: 'busy 5 1' })
  await until(async () => (await agentOf(wa.paneId))?.status === 'working', 15000, 200)
  fs.writeFileSync(path.join(kit.home, 'claude-says'), 'Do you want to keep the old endpoint as well?')
  await send(wa.paneId, 'and then the tests')
  const statuses = new Set()
  const went = await until(async () => { statuses.add((await agentOf(wa.paneId))?.status); return texts(await chat(wa.paneId)).includes('user: and then the tests') }, 25000, 150)
  ok(!!went && !statuses.has('blocked'), 'a reply that asks "Do you want to…" over its input box: not shown as needing you, and what was queued goes', { went, statuses: [...statuses], chat: texts(await chat(wa.paneId)) })
  await until(async () => ['idle', 'done'].includes((await agentOf(wa.paneId))?.status), 15000, 200)
  fs.writeFileSync(path.join(kit.home, 'claude-says'), 'Two tests failed: connect ECONNREFUSED 127.0.0.1:5432. Start Postgres first. Users who hit the usage limit now see a banner.')
  await send(wa.paneId, 'run the tests')
  const lim = await until(async () => { const t = await chat(wa.paneId); return /ECONNREFUSED/.test(texts(t).at(-1) || '') && t }, 15000, 200)
  ok(!!lim && !lim.limit, 'a reply that mentions a refused connection and a usage limit isn\'t one', { limit: lim?.limit, chat: texts(lim || {}) })

  // ---------- its program gone: nothing is typed into the shell it leaves ----------
  await until(async () => ['idle', 'done'].includes((await agentOf(wa.paneId))?.status), 15000, 200)
  const wid = (await agentOf(wa.paneId))?.sessionId
  await kit.api(`/panes/${enc(wa.paneId)}/input`, { steps: [{ text: '/crash' }, { keys: ['enter'] }] }).catch(() => {})
  const goneNow = await until(async () => (await agentOf(wa.paneId))?.gone, 10000, 200)
  const refused = await kit.api(`/agents/${enc(wa.paneId)}/prompt`, { text: 'touch made-by-message', cid: `c-${++cids}` }).then((r) => ({ r }), (e) => ({ e: e.message }))
  await sleep(1500)
  ok(!!goneNow && /has stopped/.test(refused.e || refused.r?.error || '') && !fs.existsSync(path.join(wdir, 'made-by-message')), 'its program killed: a message isn\'t run by the shell left there, and it says it has stopped', { goneNow, refused })
  if (b) {
    const { ctx: gctx, p } = await page(b, kit.url)
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })), wa.paneId)
    await p.locator(`textarea[data-composer="${wa.paneId}"]`).waitFor({ timeout: 20000 })
    await showView(p, wa.paneId, 'chat')
    const note = await p.waitForSelector('.chat-gone', { timeout: 15000 }).catch(() => null)
    ok(!!note && /has stopped/.test(await note.innerText()), 'Chat says it has stopped, with Restart')
    await shot(p, `${tag}chat-gone`)
    await p.click('.chat-gone .btn').catch(() => {})
    await sleep(1500)
    await gctx.close()
  } else await kit.api(`/agents/${enc(wa.paneId)}/restart`, {})
  const backUp = await until(async () => ((await kit.api('/fleet?all=1')).agents || []).find((x) => x.sessionId === wid && !x.gone && x.paneId !== wa.paneId), 20000, 300)
  ok(!!backUp, 'Restart starts it again in its conversation', { backUp: backUp?.paneId, was: wa.paneId, wid })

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
  ok(lines().length === 1 && /^chat: Codex 0\.174\.0 \(.+\) shows replies from its terminal: no conversation found \d+ s after a message went in \((no log written in ~?\S*sessions since it started|\d+ logs? written in ~?\S*sessions since it started: [^)]+)\)$/.test(lines()[0]), 'server.log says why once, with Codex\'s version and where it looked', lines())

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
  // Behind its terminal: one line, on a computer and phones, with its terminal a tap away; gone by
  // itself once its log has the answer.
  let lagPhone = null
  const lagLog = path.join(dayDir(new Date()), fs.readdirSync(dayDir(new Date())).find((f) => f.includes((lagSaid.conv || 'none'))) || 'none')
  for (const [name, o] of [['light', { mode: 'light' }], ['dark', { mode: 'dark', theme: 'midnight' }], ['phone', { phone: true }], ['phone-dark-320', { phone: true, mode: 'dark', theme: 'midnight', small: true }]]) {
    const { small, ...look } = o
    const { ctx, p, errors } = await page(b, kit.url, look)
    if (small) await p.setViewportSize({ width: 320, height: 640 })
    await p.waitForSelector(look.phone ? '.tabbar button' : '.rail-nav-btn', { timeout: 20000 })
    await listening(p, 'bridge-open-agent')
    await p.evaluate((paneId) => { localStorage.setItem('cc-agent-views', JSON.stringify({ [paneId]: 'chat' })); window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })) }, lag.paneId)
    const line = p.locator('.chat-behind')
    const seen = await until(async () => /This chat may be behind\. Codex's terminal has the latest\./.test(await line.innerText().catch(() => '')), 20000, 200)
    const box = await line.boundingBox().catch(() => null)
    const wide = p.viewportSize().width
    ok(!!seen && await line.count() === 1 && !(await p.locator('.chat-term-note').count()) && !!box && box.x >= 0 && box.x + box.width <= wide + 1, `${name}: Chat says it may be behind, in one line that fits`, { box, chat: await p.locator('.chat').innerText().catch(() => '') })
    await shot(p, `${tag}chat-behind-${name}`)
    if (name === 'dark' || name === 'phone-dark-320') { ok(!errors.length, `${name}: no page errors`, errors); await ctx.close(); continue }
    await line.locator('button', { hasText: 'Open Terminal' }).click()
    ok(!!(await until(async () => (await p.evaluate(() => { const x = document.querySelector('.console [role="tab"][aria-selected="true"]'); return x?.innerText.trim() || x?.getAttribute('title') || '' })) === 'Terminal', 5000, 100)), `${name}: Open Terminal there switches to its terminal`)
    if (name === 'phone') {
      await p.evaluate((paneId) => { localStorage.setItem('cc-agent-views', JSON.stringify({ [paneId]: 'chat' })) }, lag.paneId)
      await showView(p, lag.paneId, 'chat')
      await until(async () => (await line.count()) === 1, 10000, 200)
    }
    if (name === 'phone') lagPhone = { ctx, p, line, errors }
    else await ctx.close()
  }
  {
    const { ctx, p, line, errors } = lagPhone
    const had = await line.count()
    const at = new Date().toISOString()
    fs.appendFileSync(lagLog, `${JSON.stringify({ timestamp: at, ordinal: 900, type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Done: busy 8 add up the ledger' }], phase: 'final_answer' } })}\n${JSON.stringify({ timestamp: at, ordinal: 901, type: 'event_msg', payload: { type: 'item_completed', thread_id: lagSaid.conv, turn_id: 'late', item: { type: 'AgentMessage', id: 'late', content: [{ type: 'Text', text: 'Done: busy 8 add up the ledger' }], phase: 'final_answer' } } })}\n`)
    const gone = await until(async () => !(await line.count()) && /Done: busy 8 add up the ledger/.test(await p.locator('.chat').innerText()), 15000, 200)
    ok(had === 1 && !!gone, 'and it goes by itself once its log has the answer, on the phone it was open on', { had, chat: await p.locator('.chat').innerText().catch(() => '') })
    ok(!errors.length, 'no page errors with it on the phone', errors)
    await ctx.close()
  }
  for (const mode of ['light', 'dark']) {
    const { ctx, p, errors } = await page(b, kit.url, { mode, theme: mode === 'dark' ? 'midnight' : 'sky' })
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    const open = async (paneId) => {
      await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })), paneId)
      await p.locator(`textarea[data-composer="${paneId}"]`).waitFor({ timeout: 20000 })
      await showView(p, paneId, 'chat')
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
    await showView(p, lost.paneId, 'chat')
    await open(typed.paneId)
    const screenShown = await until(async () => /Below is what its terminal shows last\./.test(await p.locator('.chat-term-note.problem').innerText().catch(() => '')) && /Done: from the terminal/.test((await p.locator('.chat .term-reply').allInnerTexts()).join('\n')), 15000, 200)
    ok(!!screenShown, `${mode}: typed in its terminal, the fallback shows what its terminal shows last`, await p.locator('.chat').innerText().catch(() => ''))
    if (mode === 'light') await shot(p, `${tag}chat-logs-fallback-screen`)
    await open(odd.paneId)
    const unread = await until(async () => /Bridge AI can't read the log this version of Codex writes \(0\.174\.0\)\./.test(await p.locator('.chat-term-note.problem').innerText().catch(() => '')), 15000, 200)
    ok(!!unread, `${mode}: a log it can't read: said so, with its version`, { chat: await p.locator('.chat').innerText().catch((e) => e.message), api: await chat(odd.paneId) })
    if (mode === 'dark') await shot(p, `${tag}chat-logs-unreadable-dark`)
    // Its log found, without what was sent: said, with the messages and what its terminal showed.
    await open(stops.paneId)
    const staleSaid = await until(async () => /What you sent lately isn't in the log Bridge AI found for Codex, so it may be writing this conversation somewhere else\./.test(await p.locator('.chat-term-note.problem').innerText().catch(() => '')) && (await p.locator('.chat .msg.assistant .term-reply').allInnerTexts()).some((x) => x.trim() === 'Done: not in its log'), 15000, 200)
    ok(!!staleSaid, `${mode}: a log found without what was sent: said so, over your messages and what its terminal showed`, await p.locator('.chat').innerText().catch(() => ''))
    await shot(p, `${tag}chat-logs-stale-${mode}`)
    // Followed to its new conversation: that one, no note.
    await open(fresh.paneId)
    const newShown = await until(async () => (await p.locator('.chat .msg.user .msg-text').allInnerTexts()).some((x) => x.trim() === 'after the new chat') && !(await p.locator('.chat-term-note').count()), 15000, 200)
    ok(!!newShown, `${mode}: one followed to its new conversation shows that one, with no note`, await p.locator('.chat').innerText().catch(() => ''))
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
    // And one whose log stopped having what's sent.
    await v.p.evaluate((paneId) => { localStorage.setItem('cc-agent-views', JSON.stringify({ [paneId]: 'chat' })); window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })) }, stops.paneId)
    const staleNote = v.p.locator('.chat-term-note.problem')
    // (A phone shows the note's first words, as it does the others'.)
    const staleSeen = await until(async () => /Codex's replies aren't showing here/.test(await staleNote.innerText().catch(() => '')) && (await v.p.locator('.chat .msg.assistant .term-reply').allInnerTexts()).some((x) => x.trim() === 'Done: not in its log'), 15000, 200)
    const sb = await staleNote.boundingBox()
    ok(!!staleSeen && (await chat(stops.paneId)).problem?.reason === 'stale' && !!sb && sb.x >= 0 && sb.x + sb.width <= 390 + 1, 'on a phone: a log found without what was sent is said too, over what its terminal showed, and the note fits', { box: sb, chat: await v.p.locator('.chat').innerText().catch(() => '') })
    await shot(v.p, `${tag}chat-logs-stale-phone`)
    ok(!v.errors.length, 'no page errors on the phone', v.errors)
    await v.ctx.close()
  }
  ok([...lagged].every((x) => [lag.paneId, unsent.paneId, stops.paneId].includes(x)), 'none of the other agents\' Chats ever said it may be behind', [...lagged])
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-2500))
} finally {
  kit.stop()
  await b.close().catch(() => {})
}
process.exit(done().fail ? 1 : 0)
