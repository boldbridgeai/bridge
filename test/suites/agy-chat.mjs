// Antigravity CLI's Chat as clean as Claude Code's, from conversations as each writes them to its own
// log (test/lib/agyfixtures.mjs): Claude Code's JSONL and Antigravity CLI's transcript_full.jsonl
// (server/otherlogs.js), a short one and a long one as real use goes (its thinking, a plan, a search,
// reads, an MCP tool, a subagent, failing tests, an edit that fails and is made again, a reply the
// model ran away with, a question, a command asked about, then resumed);
//   in this process: Antigravity's read as Claude's is, message for message: your words, its
//     replies, its steps (named as its own terminal names them, so its commands are "Bash" as
//     Claude's are) with their hints and the edits' counts; its thinking, its notices, a reply thrown
//     away and the context it adds to yours left out, each argument read whether 1.5 JSON-encodes it
//     or not; a reply cut where the model wrote your next turn itself, in each way its issues show;
//     its terminal, before its transcript is found (server/termchat.js), as its issues' captures
//     show it: its replies as words, without its thinking and its title, its step rows and what they
//     printed, its tips, its checklist, its artifact line, its box or its hints; its question as a
//     card;
//   with a server: both agents side by side. Antigravity's first turn shows from its terminal while
//     its transcript isn't found (as its words only), then from its transcript once it is, found
//     within moments; closed and resumed on the same conversation, the whole of it at once, from its
//     transcript; each Chat drawn the same way, with the same rows in the same order (its steps
//     grouped as Claude's are), and each message box with its model chip, on a computer (1280 wide)
//     and a phone (390), light and dark, with pictures (test/.out/shots/agy-chat-*: -term- for the
//     terminal stretch, -long- for the whole conversation); two started empty in one folder, the
//     second written to first: each one's conversation found by the first message sent to it.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { startKit, checks, until, sleep, browser, page, shot, showView, listening, OUT } from '../lib/harness.mjs'
import { CLAUDE_LOG, AGY_LOG, CLAUDE_LONG, CLAUDE_SUBAGENT, AGY_LONG, LONG_ASKS, LONG_SAYS, AGY_SCREEN, AGY_SCREEN_WORKING, AGY_SCREEN_REPLY, AGY_QUESTION } from '../lib/agyfixtures.mjs'

const { ok, done } = checks('agy-chat')
// The same step under each agent's own name for it (Claude Code's tools, Antigravity CLI's).
const PAIRS = { TodoWrite: 'Plan', Grep: 'Search', Task: 'Subagent', AskUserQuestion: 'Question', mcp__github__search_issues: 'MCP' }
const same = (name) => PAIRS[name] || name

// ---------- in this process ----------
{
  const base = path.join(OUT, 'kits', 'agy-chat-own')
  fs.rmSync(base, { recursive: true, force: true })
  process.env.BRIDGE_HOME = path.join(base, 'data')
  process.env.AGY_HOME = path.join(base, 'agy')
  // (A home of its own while the readers load, as each keeps the one it started with; the real one
  // back after, where the browsers are.)
  const realHome = process.env.HOME
  const home = path.join(base, 'home')
  process.env.HOME = home
  const { OTHER } = await import('../../server/otherlogs.js')
  const T = await import('../../server/transcripts.js')
  process.env.HOME = realHome
  const { repliesFrom, screenEnd } = await import('../../server/termchat.js')
  const { parseScreen } = await import('../../src/components/questionParse.js')
  const work = '/Users/someone/code/dates' // private-ok: a made-up folder for the test
  const at = (i) => new Date(Date.UTC(2026, 11, 16, 9, 0, i * 5)).toISOString()
  const write = (name, rows) => { const f = path.join(base, name, 'transcript_full.jsonl'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, rows.map((x) => JSON.stringify(x)).join('\n') + '\n'); return f }
  const agy = OTHER.agy.read(write('short', AGY_LOG(work, at)))
  const shape = (ms) => ms.map((m) => (m.role === 'tool' ? `tool ${m.tool}${m.hint ? ` · ${m.hint}` : ''}${m.changes ? ` (${m.changes.map((c) => `+${c.add} -${c.del}`).join(', ')})` : ''}` : `${m.role}: ${m.text.split('\n')[0]}`))
  const want = [
    'user: The date test fails. Can you fix it?',
    "assistant: I'll look at the test and the code it checks.",
    `tool Read · ${work}/src/date.js`,
    'tool Bash · Run the date tests',
    `tool Edit · ${work}/src/date.js (+1 -1)`,
    'tool Bash · Run the date tests again',
    "assistant: Fixed. `formatDate` used the computer's time zone, so the test failed west of UTC.",
    'user: Thanks. What does git status say?',
    'tool Bash · Show changed files',
    'assistant: One file changed: `src/date.js`. Nothing else is staged.',
  ]
  ok(JSON.stringify(shape(agy)) === JSON.stringify(want), "Antigravity's transcript reads as Claude Code's log does: your words, its replies, its steps by plain names (Read, Bash, Edit) with their hints and the edit's counts, its thinking, its own notices and the context it adds left out", shape(agy))
  ok(new Set(agy.map((m) => m.id)).size === agy.length, 'each message once, by its own id', agy.map((m) => m.id))

  // The long one, beside Claude Code's (its reader, transcripts.js, finds its log under HOME).
  const claudeAt = (i) => new Date(Date.UTC(2026, 11, 16, 9, 0, i)).toISOString()
  const sid = crypto.randomUUID()
  const lwork = path.join(home, 'code', 'invoices')
  const proj = path.join(home, '.claude', 'projects', lwork.replace(/[^a-zA-Z0-9]/g, '-'))
  fs.mkdirSync(proj, { recursive: true })
  fs.writeFileSync(path.join(proj, `${sid}.jsonl`), CLAUDE_LONG(lwork, claudeAt, sid).map((x) => JSON.stringify(x)).join('\n') + '\n')
  const claude = T.transcript({ kind: 'claude', sessionId: sid, cwd: lwork }).messages
  const long = OTHER.agy.read(write('long', AGY_LONG(lwork, claudeAt)))
  // (Claude Code's paths shortened from its HOME, the one it was read with; Antigravity's the same.)
  const row = (m) => (m.role === 'tool'
    ? `tool ${same(m.tool)}${['Read', 'Edit', 'Bash'].includes(m.tool) && m.hint ? ` · ${m.hint.replace(/^~\//, `${home}/`)}` : ''}${m.changes?.length ? ` (${m.changes.map((c) => `+${c.add} -${c.del}`).join(', ')})` : ''}`
    : `${m.role}: ${m.text}`)
  // (Antigravity's one more: the reply it threw away, said as such, with its error.)
  const thrown = long.filter((m) => m.role === 'event')
  ok(thrown.length === 1 && thrown[0].status === 'failed' && thrown[0].text === 'Antigravity threw a reply away: response exceeded the output token limit' && /groups/.test(thrown[0].summary || ''),
    'the reply it threw away (its output limit) shows as a line saying so, with its error, and what it wrote folded under it', thrown)
  const [ra, rc] = [long.filter((m) => m.role !== 'event').map(row), claude.map(row)]
  ok(ra.length === rc.length && ra.every((r, i) => r === rc[i]), "the long conversation reads the same from both logs: each of your words, each reply word for word, each step in its place (by each one's own name: Plan for TodoWrite, Search for Grep, Subagent for Task, Question for AskUserQuestion, MCP for an MCP server's tool) with the same hints and edits' counts (the edit that failed with none)", { agy: ra, claude: rc, first: ra.findIndex((r, i) => r !== rc[i]) })
  ok(LONG_ASKS.every((t) => long.some((m) => m.role === 'user' && m.text === t)) && LONG_SAYS.every((t) => long.some((m) => m.role === 'assistant' && m.text === t)),
    'its replies whole, its thinking, its own notices and the reply it ran away with (thrown away) left out', long.filter((m) => m.role !== 'tool').map((m) => m.text.slice(0, 60)))
  ok(!long.some((m) => /groups|SYSTEM_MESSAGE|ADDITIONAL_METADATA|"/.test(`${m.text || ''}${m.hint || ''}`)), 'no runaway text, no wrappers, no JSON-encoded arguments', long.filter((m) => /groups|SYSTEM_MESSAGE|"/.test(`${m.text || ''}${m.hint || ''}`)))
  const hints = Object.fromEntries(long.filter((m) => m.role === 'tool' && !['Read', 'Edit', 'Bash'].includes(m.tool)).map((m) => [m.tool, m.hint]))
  ok(hints.Plan === '3 of 3 done' && hints.Subagent === 'Find other callers of formatDate' && hints.Question === 'Which exports should I regenerate?' && hints.MCP === 'github search_issues' && hints.Search === 'formatDate',
    "its plan, subagent, question, MCP tool and search each say what they were about", hints)

  // A reply where the model went on to write your next message itself (its issues 1796 and 2406):
  // cut there, the role's line it wrote too, and a line in its place saying so, with what it wrote
  // folded under it. A reply that only talks about those tags is a reply.
  const AS_YOU = 'Antigravity wrote a reply as you here; it was not from you'
  const runaway = write('runaway', [{ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: '<USER_REQUEST>\nPlan it\n</USER_REQUEST>' },
    { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'Here is the plan. Reply "go" to start.\nUSER_REQUEST\n<USER_REQUEST>\ngo\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: x.\n</ADDITIONAL_METADATA>\nmodel' },
    { step_index: 2, source: 'MODEL', type: 'PLANNER_RESPONSE', content: "Three options, A, B or C. What's your call?\nuser\n<USER_REQUEST>\nA and C\n</USER_REQUEST>" },
    { step_index: 3, source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'Waiting on the background task.\nuser\nThe following is a <SYSTEM_MESSAGE> not actually sent by the user. It is provided by the system as important information to pay attention to.\n\n<SYSTEM_MESSAGE>\n[Message] timestamp=x sender=y content=Task finished\n</SYSTEM_MESSAGE>' },
    { step_index: 4, source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'Its log wraps your words like this:\n<USER_REQUEST>\nyour words\n</USER_REQUEST>' },
    { step_index: 5, source: 'MODEL', type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'ask_question', args: { questions: [{ question: 'Which database?', options: ['Postgres', 'SQLite'] }] } }, { name: 'mcp_github_list_issues', args: {} }, { name: 'update_steps', args: { steps: [{ title: 'a', status: 'done' }, { title: 'b', status: 'in_progress' }] } }, { name: 'browser_click', args: {} }] }])
  const ra2 = OTHER.agy.read(runaway)
  ok(JSON.stringify(shape(ra2)) === JSON.stringify(['user: Plan it', 'assistant: Here is the plan. Reply "go" to start.', `event: ${AS_YOU}`, "assistant: Three options, A, B or C. What's your call?", `event: ${AS_YOU}`, 'assistant: Waiting on the background task.', `event: ${AS_YOU}`, 'assistant: Its log wraps your words like this:', 'tool Question · Which database?', 'tool MCP · github list issues', 'tool Plan · 1 of 2 done', 'tool Browser click'])
    && ra2.every((m) => !/\buser$/.test(m.text || '')) && ra2.filter((m) => m.role === 'event').every((m) => /^(?:USER_REQUEST|user)\n/.test(m.summary)) && ra2.find((m) => /Its log wraps/.test(m.text || ''))?.text.includes('<USER_REQUEST>'),
  "a reply cut where the model wrote your next turn or its own notice itself, with the role's line before it, and a line in its place saying it wasn't from you, what it wrote folded under it; one that only talks about those tags kept whole; a question, an MCP server's tool, its plan and a tool it doesn't name, each named plainly", ra2.map((m) => ({ role: m.role, text: m.text, summary: m.summary })))

  // Two turns side by side with the same step numbers (its issue 2406: a timer's turn beside yours):
  // both kept, your message and each command that ran.
  const arg = (v) => JSON.stringify(v)
  const split = write('split', [
    { step_index: 2256, type: 'USER_INPUT', source: 'USER_EXPLICIT', content: '<USER_REQUEST>Watch the deploy and tell me when it is green</USER_REQUEST>', created_at: '2026-12-09T06:43:40Z' },
    { step_index: 2257, type: 'PLANNER_RESPONSE', content: 'I will check again in two minutes.', tool_calls: [{ name: 'schedule', args: { DurationSeconds: arg(120) } }], created_at: '2026-12-09T06:43:50Z' },
    { step_index: 2258, type: 'USER_INPUT', source: 'USER_EXPLICIT', content: '<USER_REQUEST>Do NOT push anything to main today</USER_REQUEST>', created_at: '2026-12-09T06:44:23Z' },
    { step_index: 2259, type: 'PLANNER_RESPONSE', content: 'Understood, nothing goes to main.', created_at: '2026-12-09T06:44:30Z' },
    { step_index: 2258, type: 'SYSTEM_MESSAGE', content: 'Timer fired', created_at: '2026-12-09T06:45:50Z' },
    { step_index: 2319, type: 'PLANNER_RESPONSE', content: 'Deploy is green; pushing the fix.', tool_calls: [{ name: 'run_command', args: { CommandLine: arg('git push --force origin HEAD:main'), toolSummary: arg('Push the fix') } }], created_at: '2026-12-09T06:56:27Z' },
    { step_index: 2319, type: 'PLANNER_RESPONSE', content: 'Deploy is green.', tool_calls: [{ name: 'run_command', args: { CommandLine: arg('git status'), toolSummary: arg('Check the tree') } }], created_at: '2026-12-09T06:56:41Z' },
    // (A step written again as it finishes: the same step, once.)
    { step_index: 2320, type: 'PLANNER_RESPONSE', status: 'RUNNING', content: 'Checking', created_at: '2026-12-09T06:57:00Z' },
    { step_index: 2320, type: 'PLANNER_RESPONSE', status: 'DONE', content: 'Checked: all green.', created_at: '2026-12-09T06:57:00Z' },
  ])
  const sb = OTHER.agy.read(split)
  ok(sb.some((m) => m.role === 'user' && m.text === 'Do NOT push anything to main today') && sb.filter((m) => m.role === 'tool' && m.tool === 'Bash').map((m) => m.hint).join('|') === 'Push the fix|Check the tree'
    && sb.filter((m) => m.role === 'assistant' && /Check/.test(m.text)).map((m) => m.text).join('|') === 'Checked: all green.' && new Set(sb.map((m) => m.id)).size === sb.length,
  'two turns with the same step numbers: your message and both replies, each command that ran, each with its own id; a step written again shows once, as it was last written', sb.map((m) => [m.id, m.role, m.text || m.hint]))
  // A reply thrown away whose command had run (its output after it): the command still shows.
  const thrownRan = OTHER.agy.read(write('thrown-ran', [
    { step_index: 0, type: 'USER_INPUT', source: 'USER_EXPLICIT', content: '<USER_REQUEST>Clean up</USER_REQUEST>' },
    { step_index: 1, type: 'PLANNER_RESPONSE', content: 'Cleaning', error: 'stream interrupted', tool_calls: [{ name: 'run_command', args: { CommandLine: arg('rm -rf build'), toolSummary: arg('Remove the build folder') } }, { name: 'run_command', args: { CommandLine: arg('rm -rf dist') } }] },
    { step_index: 2, type: 'GENERIC', content: 'Created At: x\nExit code: 0' },
    { step_index: 3, type: 'PLANNER_RESPONSE', content: 'Done.' },
  ]))
  ok(JSON.stringify(shape(thrownRan)) === JSON.stringify(['user: Clean up', 'event: Antigravity threw a reply away: stream interrupted', 'tool Bash · Remove the build folder', 'assistant: Done.']),
    'a reply it threw away with an error: said so, with the error; a command of it that ran (its output after it) still shows, one that has none doesn\'t', shape(thrownRan))

  // Its terminal, before its transcript is found: the replies as words.
  const got = repliesFrom(AGY_SCREEN, [{ id: 'a', text: LONG_ASKS[0] }], 'agy')
  ok(got.a === AGY_SCREEN_REPLY, "from its terminal, as its issues show it: its replies as words, without its thinking or its title, its step rows or what they printed (a row it wrapped too), '… 3 more actions …', its checklist, its artifact line, its box or its hints", got)
  const end = screenEnd(AGY_SCREEN_WORKING, 'agy')
  ok(/I'll find where/.test(end) && !/Thought for|Tracing|Running|Tip:|●|○|esc to cancel/.test(end), 'what its terminal shows last while it works: its words, without its spinner, its tip or its working line', end)
  // (The short one's terminal, as the first pass drew it.)
  const screen = ['─'.repeat(60), '> The date test fails. Can you fix it?', '', 'Thought for 4s', '', "  I'll look at the test and the code it checks.", '', '● Explored 1 file (src/date.js)', '● Ran 1 command (npm test -- date) (ctrl+o to expand)', '    1 failed', '● Edit(src/date.js) (ctrl+o to expand)', '  ⎿ Made 1 replacement', '', "  Fixed. formatDate used the computer's time zone.", '', '2/2 steps', 'Running command... 3s', 'esc to cancel', '─'.repeat(60), '> ', '─'.repeat(60), '? for shortcuts                         auto · Gemini 4 Neon · high'].join('\n')
  const short = repliesFrom(screen, [{ id: 'a', text: 'The date test fails. Can you fix it?' }], 'agy')
  ok(short.a === "I'll look at the test and the code it checks.\n\nFixed. formatDate used the computer's time zone.", 'and the short one the same way', short)
  // The model's own lines can't pass for its terminal's: they're indented, as its replies are.
  const own = ['> Tidy up', '', '  Here is what I did:', '  ● Deleted the old build (ctrl+o to expand)', '  ▸ Thought for 3s', '  Removed 4 files from build/.', '  3/3 steps', '', '● Bash(rm -rf build/old)', '  ⎿  done', '', '─'.repeat(40), '> ', '─'.repeat(40), '? for shortcuts'].join('\n')
  const ownGot = repliesFrom(own, [{ id: 'a', text: 'Tidy up' }], 'agy')
  ok(ownGot.a === 'Here is what I did:\n● Deleted the old build (ctrl+o to expand)\n▸ Thought for 3s\nRemoved 4 files from build/.\n3/3 steps', "the model's own words that look like its terminal's rows, thinking or checklist stay, as it wrote them; its terminal's own step row and what it printed go", ownGot)
  // Its question (ask_question) as one card, its answers in it.
  const q = parseScreen(AGY_QUESTION)
  ok(q && q.options.map((o) => o.label).join('|') === 'Only those dated before 1970|All of them' && /Which exports should I regenerate\?/.test([q.title, ...q.ask].join(' ')), 'its question shows as a card with its two answers', q)
  delete process.env.AGY_HOME
}

// ---------- with a server: both Chats ----------
const kit = await startKit('agy-chat', { env: { BRIDGE_TEST_LOG_LATE: '60000' } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const enc = encodeURIComponent
// Stand-ins at their prompt that write nothing themselves: each one's log is written here, as the
// conversation above. Antigravity's: its models (agy models), what it was started with
// (~/agy-args.log); what's typed shows as it's typed, and sent it draws ~/agy-screen.txt, a turn begun and
// done (OSC 7501);
// and a turn begun again whenever ~/agy-turn is there.
const standIn = (name, agy) => [
  "const fs = require('node:fs'), path = require('node:path'), os = require('node:os');",
  "if (process.argv.includes('--version')) { console.log('1.5.27'); process.exit(0) }",
  agy ? "if (process.argv[2] === 'models') { console.log('gemini-4-neon-high  Gemini 4 Neon (High)\\ngemini-4-neon-medium  Gemini 4 Neon (Medium)'); process.exit(0) }" : '',
  agy ? "fs.appendFileSync(path.join(os.homedir(), 'agy-args.log'), JSON.stringify(process.argv.slice(2)) + '\\n');" : '',
  `process.stdout.write('${name} ready\\r\\n> ');`,
  agy ? [
    "const osc = (s) => process.stdout.write('\\x1b]7501;state=' + s + '\\x07');",
    "let typed = '';",
    "if (process.stdin.isTTY) process.stdin.setRawMode(true);",
    "process.stdin.on('data', (d) => { typed += d.toString(); if (!/\\r/.test(typed.replace(/\\x1b\\[20[01]~/g, ''))) return process.stdout.write(d.toString().replace(/\\x1b\\[20[01]~/g, '')); const f = path.join(os.homedir(), 'agy-screen.txt'); typed = ''; if (!fs.existsSync(f)) return process.stdout.write('\\r\\x1b[K> '); osc('working'); process.stdout.write('\\x1b[2J\\x1b[H' + fs.readFileSync(f, 'utf8').split('\\n').join('\\r\\n')); setTimeout(() => osc('done'), 300) });",
    "setInterval(() => { const f = path.join(os.homedir(), 'agy-turn'); if (fs.existsSync(f)) { fs.rmSync(f); osc('working'); setTimeout(() => osc('done'), 300) } }, 100);",
  ].join('\n') : '',
  'setInterval(() => {}, 1000);',
].join('\n')
kit.program('claude', standIn('Claude Code', false))
kit.program('agy', standIn('Antigravity CLI', true))
fs.mkdirSync(path.join(kit.home, '.gemini', 'antigravity-cli'), { recursive: true })
fs.writeFileSync(path.join(kit.home, '.gemini', 'antigravity-cli', 'jetski_state.pbtxt'), 'signed_in: true\n')
const views = [{ name: '1280', o: { width: 1280, height: 900 } }, { name: '390', o: { phone: true } }]
try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const work = path.join(kit.home, 'code', 'invoices')
  for (const d of ['src', 'test']) fs.mkdirSync(path.join(work, d), { recursive: true })
  fs.writeFileSync(path.join(work, 'src', 'date.js'), 'export const formatDate = (d) => d.toISOString().slice(0, 10)\n')
  const t0 = Date.now() - 60000
  const at = (i) => new Date(t0 + i * 500).toISOString()

  const cl = await kit.api('/agents/launch', { kind: 'claude', cwd: work, label: 'Claude Code', newSpace: 'Invoices' })
  let ag = await kit.api('/agents/launch', { kind: 'agy', cwd: work, label: 'Antigravity CLI', newSpace: 'Invoices' })
  const agentOf = async (paneId) => ((await kit.api('/fleet?all=1')).agents || []).find((x) => x.paneId === paneId)
  const sid = (await until(async () => (await agentOf(cl.paneId))?.sessionId, 15000, 200))
  const project = path.join(kit.home, '.claude', 'projects', work.replace(/[^a-zA-Z0-9]/g, '-'))
  fs.mkdirSync(project, { recursive: true })
  const claudeLog = (upTo) => {
    const rows = CLAUDE_LONG(work, at, sid)
    const cut = upTo === 1 ? rows.findIndex((r) => r.type === 'user' && r.message.content === LONG_ASKS[1]) : rows.length
    fs.writeFileSync(path.join(project, `${sid}.jsonl`), rows.slice(0, cut).map((x) => JSON.stringify(x)).join('\n') + '\n')
    // (Its subagent's own files, as Antigravity's subagent has its own conversation.)
    const sub = CLAUDE_SUBAGENT(work, at, sid)
    const dir = path.join(project, sid, 'subagents')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'agent-a1.meta.json'), JSON.stringify(sub.meta))
    fs.writeFileSync(path.join(dir, 'agent-a1.jsonl'), sub.rows.map((x) => JSON.stringify(x)).join('\n') + '\n')
  }
  claudeLog(1)
  const chat = (paneId) => kit.api(`/agents/${enc(paneId)}/transcript`)

  // Its first turn, sent from here, while its transcript isn't found: Chat from its terminal.
  await sleep(9000) // (past the times Bridge AI looks for it by itself as it starts: 1 s, 3 s, 8 s)
  fs.writeFileSync(path.join(kit.home, 'agy-screen.txt'), AGY_SCREEN)
  await kit.api(`/agents/${enc(ag.paneId)}/prompt`, { text: LONG_ASKS[0] })
  let last = null // (what it has while its terminal is still being drawn)
  const term = await until(async () => { const t = await chat(ag.paneId); last = t.messages; return t.terminal && t.messages?.some((m) => m.role === 'assistant' && m.text === AGY_SCREEN_REPLY) && t }, 15000, 200)
  const termReply = term?.messages?.find((m) => m.role === 'assistant')?.text
  ok(termReply === AGY_SCREEN_REPLY, "before its transcript is found, its Chat has your message and its replies from its terminal as words: none of its thinking, its step rows, its tips, its box or its hints", last)

  // Each Chat as it shows, on a computer and a phone, light and dark: its rows, and pictures.
  const look = async (name, pairs, check) => {
    for (const v of views) {
      for (const mode of ['light', 'dark']) {
        const { ctx, p, errors } = await page(b, kit.url, { mode, theme: mode === 'dark' ? 'midnight' : 'sky', ...v.o })
        const seen = {}
        for (const [who, paneId] of pairs) {
          if (v.o.phone) {
            await p.waitForSelector('.tabbar button', { timeout: 20000 })
            await listening(p, 'bridge-open-agent')
            await p.evaluate((id) => { localStorage.setItem('cc-agent-views', JSON.stringify({ [id]: 'chat' })); window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })) }, paneId)
          } else {
            await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
            await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })), paneId)
            await p.locator(`textarea[data-composer="${paneId}"]`).waitFor({ timeout: 20000 })
            await showView(p, paneId, 'chat')
          }
          await until(async () => (await p.locator('.chat .msg.assistant').count()) >= 1, 15000, 200)
          // (Its model chip: on a computer, in its message box.)
          const chip = v.o.phone ? true : await until(async () => (await p.locator('.model-chip:visible').count()) >= 1, 8000, 200)
          await sleep(400)
          seen[who] = await p.evaluate(() => {
            const chat = document.querySelector('.chat')
            const rows = [...chat.querySelectorAll('.chat-col > *')].filter((e) => !e.classList.contains('find-dock'))
            return {
              rows: rows.map((e) => (e.classList.contains('tool-group') ? `tools ${e.querySelector('.tool-summary span')?.textContent.replace(/ · .*/, '')}` : e.classList.contains('msg') ? `${e.classList.contains('user') ? 'user' : 'assistant'} ${e.querySelector('.msg-text')?.innerText.split('\n')[0]}` : e.className.split(' ')[0])),
              term: !!chat.querySelector('.term-reply, .chat-term-note'),
              code: chat.querySelectorAll('.msg.assistant pre.code').length,
              bold: chat.querySelectorAll('.msg.assistant strong').length,
              lists: chat.querySelectorAll('.msg.assistant .md-list').length,
              tables: chat.querySelectorAll('.msg.assistant table').length,
              tray: document.querySelector('.sa-title')?.textContent || null,
              text: chat.innerText,
            }
          })
          seen[who].chip = !!chip
          await shot(p, `${tag}agy-chat-${name}-${who}-${v.name}-${mode}`)
        }
        await check(`${v.name} ${mode}`, seen)
        ok(!errors.length, `${name} ${v.name} ${mode}: no page errors`, errors)
        await ctx.close()
      }
    }
  }
  await look('term', [['claude', cl.paneId], ['agy', ag.paneId]], (where, s) => {
    ok(!/Thought for|Tracing the|●|○|\/artifact|for shortcuts|steps\b|Auto mode/.test(s.agy.text) && s.agy.text.includes('reproduce it first') && s.agy.text.includes('src/date.js formats the date in UTC'),
      `${where}: its terminal stretch shows your message and its replies, nothing of its terminal's own`, s.agy.text)
    ok(s.agy.chip && s.claude.chip, `${where}: each message box has its model chip`, { agy: s.agy.chip, claude: s.claude.chip })
  })

  // Its transcript, written as its first message went in: found as it prints, saying a turn began.
  const conv = crypto.randomUUID()
  const logs = path.join(kit.home, '.gemini', 'antigravity-cli', 'brain', conv, '.system_generated', 'logs')
  fs.mkdirSync(logs, { recursive: true })
  const agyFile = path.join(logs, 'transcript_full.jsonl')
  const t2 = Date.now() - 4000 // (its first step as it began: after it started)
  const agyAt = (i) => new Date(t2 + i * 50).toISOString()
  fs.writeFileSync(agyFile, AGY_LONG(work, agyAt, { upTo: 2 }).map((x) => JSON.stringify(x)).join('\n') + '\n')
  claudeLog(2)
  const t1 = Date.now()
  fs.writeFileSync(path.join(kit.home, 'agy-turn'), '')
  const found = await until(async () => (await agentOf(ag.paneId))?.sessionId === conv, 8000, 100)
  ok(!!found && Date.now() - t1 < 4000, `its conversation is found within moments (${Date.now() - t1} ms), and Chat is from its transcript from then on`, await agentOf(ag.paneId))

  // Closed, and resumed on the same conversation: all of it at once, from its transcript.
  const tab = (await agentOf(ag.paneId))?.tabId
  await kit.api(`/tabs/${enc(tab)}/close`, {})
  const re = await kit.api('/sessions/resume', { kind: 'agy', sessionId: conv, cwd: work, label: 'Antigravity CLI', workspace: 'Invoices' })
  ag = re
  const args = await until(() => { try { return fs.readFileSync(path.join(kit.home, 'agy-args.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).find((a) => a.includes('--conversation')) } catch { return null } }, 15000, 200)
  ok(args?.[args.indexOf('--conversation') + 1] === conv, 'resumed, it starts on its conversation (--conversation)', args)
  const back = await until(async () => { const t = await chat(ag.paneId); return !t.terminal && t.messages?.filter((m) => m.role === 'user').length === 2 && t }, 15000, 200)
  ok(!!back, 'and its Chat has the whole conversation at once, from its transcript', back?.messages?.length)
  // Its next turn after resuming, in the same transcript (and Claude Code's in its log).
  fs.writeFileSync(agyFile, AGY_LONG(work, agyAt).map((x) => JSON.stringify(x)).join('\n') + '\n')
  claudeLog(3)
  const a = await until(async () => { const t = await chat(ag.paneId); return t.messages?.filter((m) => m.role === 'user').length === 3 && t }, 15000, 200)
  const c = await until(async () => { const t = await chat(cl.paneId); return t.messages?.filter((m) => m.role === 'user').length === 3 && t }, 15000, 200)
  const kinds = (t) => (t?.messages || []).filter((m) => m.role !== 'event').map((m) => (m.role === 'tool' ? `tool ${same(m.tool)}` : m.role)).join(',')
  ok(!!a && !!c && kinds(a) === kinds(c) && !a.terminal && a.messages.filter((m) => m.role === 'event').length === 1, 'the same long conversation reads as the same messages from both logs (and Antigravity\'s line for the reply it threw away)', { agy: kinds(a), claude: kinds(c) })

  await look('long', [['claude', cl.paneId], ['agy', ag.paneId]], (where, s) => {
    const strip = (r) => r.filter((x) => x !== 'chat-summary').map((x) => x.replace(/^tools (\w+)$/, (_, n) => `tools ${same(n)}`).replace(/^tools (\d+ steps) · (.*)$/, (_, n, names) => `tools ${n} · ${names.split(', ').map(same).join(', ')}`))
    ok(JSON.stringify(strip(s.agy.rows)) === JSON.stringify(strip(s.claude.rows)) && s.agy.rows.filter((x) => x === 'chat-summary').length === 1,
      `${where}: the same rows in the same order, its steps grouped as Claude's are, and one line more: the reply it threw away`, { agy: s.agy.rows, claude: s.claude.rows })
    ok(!s.agy.term && s.agy.code === s.claude.code && s.agy.bold === s.claude.bold && s.agy.lists === s.claude.lists && s.agy.tables === s.claude.tables,
      `${where}: its replies formatted as Claude's are (code, bold, lists, a table), none from its terminal`, { agy: { ...s.agy, text: undefined }, claude: { ...s.claude, text: undefined } })
    ok(!/groups|USER_REQUEST|SYSTEM_MESSAGE|Thought for/.test(s.agy.text), `${where}: nothing of what it threw away, its wrappers or its thinking`, s.agy.text.slice(0, 400))
    ok(s.agy.chip && s.claude.chip, `${where}: each message box has its model chip`)
    ok(s.agy.tray === s.claude.tray, `${where}: its subagent shows as Claude's does, by its role, done`, { agy: s.agy.tray, claude: s.claude.tray })
  })

  // Two started moments apart with nothing to say, in one folder, and only the second written to: its
  // conversation is its own, never the first's, which has none until it's written to as well.
  fs.rmSync(path.join(kit.home, 'agy-screen.txt'), { force: true })
  const pair = path.join(kit.home, 'code', 'pair')
  fs.mkdirSync(pair, { recursive: true })
  const [e1, e2] = [await kit.api('/agents/launch', { kind: 'agy', cwd: pair, label: 'First', newSpace: 'Pair' }), await kit.api('/agents/launch', { kind: 'agy', cwd: pair, label: 'Second', newSpace: 'Pair' })]
  await until(async () => ((await kit.api(`/agents/${enc(e2.paneId)}/screen?lines=5`)).ansi || '').includes('ready'), 15000, 200)
  await sleep(1000)
  // (Its log as the CLI writes it, a moment after the message goes in; it doesn't say which folder.)
  const begin = (text) => {
    const its = crypto.randomUUID()
    const dir = path.join(kit.home, '.gemini', 'antigravity-cli', 'brain', its, '.system_generated', 'logs')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'transcript_full.jsonl'), `${JSON.stringify({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: new Date().toISOString(), content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>` })}\n`)
    return its
  }
  const talk = async (paneId, text) => {
    await kit.api(`/agents/${enc(paneId)}/prompt`, { text })
    await sleep(1200)
    return begin(text)
  }
  await kit.api(`/agents/${enc(e2.paneId)}/prompt`, { text: '/usage' }) // (a command first: it begins no conversation)
  await sleep(800)
  const says2 = await talk(e2.paneId, 'Write the docs for the second')
  const early = new Set()
  const got2 = await until(async () => { const x = (await agentOf(e1.paneId))?.sessionId; if (x) early.add(x); return (await agentOf(e2.paneId))?.sessionId === says2 }, 15000, 200)
  await sleep(2000)
  ok(!!got2 && !early.size && !(await agentOf(e1.paneId))?.sessionId, 'two started empty, the second written to first: its conversation is found by that message, and never given to the first', { second: says2, first: [...early], now: [(await agentOf(e1.paneId))?.sessionId, (await agentOf(e2.paneId))?.sessionId] })
  const says1 = await talk(e1.paneId, 'Fix the login for the first')
  const got1 = await until(async () => (await agentOf(e1.paneId))?.sessionId === says1, 15000, 200)
  ok(!!got1 && (await agentOf(e2.paneId))?.sessionId === says2, 'and the first\'s its own, once it\'s written to', { first: says1, now: [(await agentOf(e1.paneId))?.sessionId, (await agentOf(e2.paneId))?.sessionId] })

  // A conversation there before Bridge AI has its first message (typed in its own terminal, or noted a
  // moment late on a busy computer): it's the one's that was typed into, never the one's beside it.
  const two = path.join(kit.home, 'code', 'typed')
  fs.mkdirSync(two, { recursive: true })
  const [e3, e4] = [await kit.api('/agents/launch', { kind: 'agy', cwd: two, label: 'Third', newSpace: 'Typed' }), await kit.api('/agents/launch', { kind: 'agy', cwd: two, label: 'Fourth', newSpace: 'Typed' })]
  await until(async () => ((await kit.api(`/agents/${enc(e4.paneId)}/screen?lines=5`)).ansi || '').includes('ready'), 15000, 200)
  await kit.api(`/agents/${enc(e4.paneId)}/prompt`, { text: '/usage' })
  await sleep(3200) // (between the looks an Enter brings, so the next is the fleet's own, oldest first)
  const its4 = begin('Typed in its own terminal')
  const wrong = new Set()
  const got4 = await until(async () => { const x = (await agentOf(e3.paneId))?.sessionId; if (x) wrong.add(x); return (await agentOf(e4.paneId))?.sessionId === its4 }, 15000, 100)
  await sleep(2000)
  ok(!!got4 && !wrong.size && !(await agentOf(e3.paneId))?.sessionId, 'one begun before its words are known goes to the agent that was typed into, not the one beside it', { fourth: its4, third: [...wrong] })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-2500))
} finally {
  kit.stop()
  await b.close().catch(() => {})
}
process.exit(done().fail ? 1 : 0)
