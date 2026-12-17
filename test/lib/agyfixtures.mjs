// Conversations as Claude Code and Antigravity CLI each write them to their own log, for comparing
// their Chats (agy-chat). work: the folder it works in; at(i): the time of its i-th entry.
//   CLAUDE_LOG / AGY_LOG: a short one. You ask, it thinks, says what it'll do, reads a file, runs
//     the tests, edits, runs them again and replies in Markdown; you ask again, it runs a command.
//   CLAUDE_LONG / AGY_LONG: a long one, as real use goes. Its thinking, a plan whose steps it ticks
//     off, a search, reads, an MCP server's tool, a subagent, the tests failing, an edit that fails
//     and is made again, two more edits, the tests passing and a long Markdown reply (Antigravity's
//     first ran away to its output limit, was thrown away and asked for again); then a question it asks you and
//     a command it asked you before running; then, resumed (Bridge AI started it again on the same
//     conversation), two commands and a reply. Antigravity's is as its 1.5 writes it: each tool's
//     arguments JSON-encoded (its issue 2473), each tool's output a GENERIC step after the step
//     that called it, starting "Created At:" (issue 2615), a failed one with status ERROR, a reply
//     thrown away with its error (issue 2415), its own notices as SYSTEM_MESSAGE steps.
//   AGY_SCREEN: Antigravity CLI's terminal for the long one's first turn, before its transcript is
//     found: drawn as its issues' captures show it (1471, 126, 1257, 1539, 1805, 39, 189): "▸ Thought
//     for 6s, 212 tokens" with its title under it, "○ Thought for 3s (…)", step rows ("● Explored 2
//     files…", "● Bash(…)") with what they printed right under them, "… 3 more actions …", the
//     reply indented with "•" bullets, its checklist, its artifact line, its box and hints.
//   AGY_QUESTION / AGY_FILE_ACCESS: its question and its file access prompt, as issues 1471 and 189 show them.
const REPLY = "Fixed. `formatDate` used the computer's time zone, so the test failed west of UTC.\n\n**What changed**\n\n- `src/date.js` formats the date in UTC\n- The four date tests pass\n\n```js\nreturn d.toISOString().slice(0, 10)\n```"
const THOUGHT = 'The test probably compares a local date with a UTC one.'

// Claude Code's JSONL (its entries linked by uuid and parentUuid).
function claudeWriter(work, at, sessionId) {
  const rows = []
  let prev = null
  const add = (o) => { const e = { uuid: `u-${rows.length + 1}`, parentUuid: prev, sessionId, cwd: work, timestamp: at(rows.length), ...o }; prev = e.uuid; rows.push(e) }
  const user = (text) => add({ type: 'user', message: { role: 'user', content: text } })
  const said = (content) => add({ type: 'assistant', message: { role: 'assistant', content } })
  // (Its ids, toolu_…; a result's fields in the order it writes them.)
  const use = (id, name, input) => said([{ type: 'tool_use', id: `toolu_${id}`, name, input }])
  const result = (id, text, isError = false) => add({ type: 'user', message: { role: 'user', content: [{ tool_use_id: `toolu_${id}`, type: 'tool_result', content: [{ type: 'text', text }], ...(isError && { is_error: true }) }] } })
  return { rows, user, said, use, result }
}
export function CLAUDE_LOG(work, at, sessionId = 'S') {
  const file = `${work}/src/date.js`
  const { rows, user, said, use, result } = claudeWriter(work, at, sessionId)
  user('The date test fails. Can you fix it?')
  said([{ type: 'thinking', thinking: THOUGHT, signature: 'x' }, { type: 'text', text: "I'll look at the test and the code it checks." }])
  use('t1', 'Read', { file_path: file }); result('t1', '1\texport const formatDate = (d) => d.toLocaleDateString()')
  use('t3', 'Bash', { command: 'npm test -- date', description: 'Run the date tests' }); result('t3', '1 failed')
  use('t4', 'Edit', { file_path: file, old_string: 'd.toLocaleDateString()', new_string: 'd.toISOString().slice(0, 10)' }); result('t4', 'The file was updated.')
  use('t5', 'Bash', { command: 'npm test -- date', description: 'Run the date tests again' }); result('t5', '4 passed')
  said([{ type: 'text', text: REPLY }])
  user('Thanks. What does git status say?')
  use('t6', 'Bash', { command: 'git status --short', description: 'Show changed files' }); result('t6', ' M src/date.js')
  said([{ type: 'text', text: 'One file changed: `src/date.js`. Nothing else is staged.' }])
  return rows
}

// Antigravity CLI's transcript_full.jsonl: steps in order, your message wrapped with the context it
// adds, its replies and tool calls in PLANNER_RESPONSE steps (its thinking beside them), each tool's
// output a GENERIC step after it (as its issues' captures show: 1796, 2415, 2615).
function agyWriter(work, at, { encoded = false } = {}) {
  const rows = []
  const add = (o) => rows.push({ step_index: rows.length, status: 'DONE', created_at: at(rows.length), ...o })
  const user = (text) => add({ source: 'USER_EXPLICIT', type: 'USER_INPUT', content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: ${at(rows.length)}.\nThe user's workspace is ${work}.\n</ADDITIONAL_METADATA>` })
  // (1.5 writes each argument JSON-encoded: "Path": "\"/a/b.js\"".)
  const enc = (calls) => calls.map((c) => (encoded ? { ...c, args: Object.fromEntries(Object.entries(c.args).map(([k, v]) => [k, JSON.stringify(v)])) } : c))
  const plan = (o) => add({ source: 'MODEL', type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-high', input_tokens: 900, output_tokens: 80, cache_read_tokens: 0, ...o, ...(o.tool_calls && { tool_calls: enc(o.tool_calls) }) })
  const stamp = (i) => `Created At: ${at(i)}\nCompleted At: ${at(i)}\n`
  const out = (content, more = {}) => add({ source: 'MODEL', type: 'GENERIC', content: `${encoded ? stamp(rows.length) : ''}${content}`, ...more })
  return { rows, add, user, plan, out }
}
export function AGY_LOG(work, at) {
  const file = `${work}/src/date.js`
  const { rows, add, user, plan, out } = agyWriter(work, at)
  user('The date test fails. Can you fix it?')
  plan({ thinking: THOUGHT, content: "I'll look at the test and the code it checks.", tool_calls: [{ name: 'read_file', args: { Path: file } }] })
  out('1: export const formatDate = (d) => d.toLocaleDateString()')
  plan({ thinking: '', tool_calls: [{ name: 'run_command', args: { CommandLine: 'npm test -- date', toolSummary: 'Run the date tests' } }] })
  out('1 failed')
  plan({ tool_calls: [{ name: 'edit_file', args: { Path: file, Target: 'd.toLocaleDateString()', Replacement: 'd.toISOString().slice(0, 10)' } }] })
  out('Made 1 replacement')
  plan({ tool_calls: [{ name: 'run_command', args: { CommandLine: 'npm test -- date', toolSummary: 'Run the date tests again' } }] })
  out('4 passed')
  // (Its reply with the trailing newlines it adds; a notice of its own between turns.)
  plan({ thinking: 'All four pass now.', content: `${REPLY}\n\n` })
  add({ source: 'SYSTEM', type: 'SYSTEM_MESSAGE', content: 'The following is a <SYSTEM_MESSAGE> not actually sent by the user.' })
  user('Thanks. What does git status say?')
  plan({ tool_calls: [{ name: 'run_command', args: { CommandLine: 'git status --short', toolSummary: 'Show changed files' } }] })
  out(' M src/date.js')
  plan({ content: 'One file changed: `src/date.js`. Nothing else is staged.' })
  return rows
}

// ---------- the long one ----------
const ASK1 = 'Invoices dated before 1970 export a day early. Find out why and fix it.'
const SAY1 = "I'll find where the export formats dates, then reproduce it with a test."
const SAY2 = "The export formats dates with `toLocaleDateString`, which uses the computer's time zone. I'll reproduce it first."
const LONG_REPLY = [
  "Fixed. `formatDate` used the computer's time zone, so a date before 1970 moved back a day anywhere west of UTC.",
  '',
  '## What changed',
  '',
  '- `src/date.js` formats the date in UTC',
  '- `test/export.test.js` has a case for 31 December 1969',
  '- The other two callers the subagent found (`src/pdf.js` and `src/csv.js`) go through `formatDate`, so they are fixed too',
  '',
  '```js',
  "export const formatDate = (d) => d.toISOString().slice(0, 10)",
  '```',
  '',
  '| Run | Passed | Failed |',
  '| --- | --- | --- |',
  '| Before | 23 | 1 |',
  '| After | 25 | 0 |',
  '',
  'Issue #212 on GitHub reports the same thing; this closes it.',
].join('\n')
const ASK2 = 'Do the exports we already sent need regenerating?'
const Q2 = 'Which exports should I regenerate?'
const A2 = ['Only those dated before 1970', 'All of them']
const SAY3 = 'Regenerated **12** exports dated before 1970. Each is in `exports/` with its old name, and the old ones are in `exports/replaced/`.'
const ASK3 = 'Is everything committed?'
const SAY4 = 'Not yet. Three files changed:\n\n- `src/date.js`\n- `test/export.test.js`\n- `exports/` (12 regenerated files)\n\nSay if you want me to commit them.'
const THINK_LONG = 'The export goes through formatDate. A Date made from a negative timestamp, read in local time west of UTC, falls on the day before. toLocaleDateString uses local time, toISOString uses UTC. The test should pin a date right before the epoch and run in a zone west of UTC to show it.'
const OLD_LINE = 'export const formatDate = (d) => d.toLocaleDateString()'
const NEW_LINE = 'export const formatDate = (d) => d.toISOString().slice(0, 10)'
const TEST_OLD = "test('exports 2024-01-31', () => expect(row(jan31)).toContain('2024-01-31'))"
const TEST_NEW = `${TEST_OLD}\ntest('exports 1969-12-31', () => expect(row(dec31)).toContain('1969-12-31'))`
const TESTS_FAIL = '> invoices@1.0.0 test\n> jest export\n\n FAIL  test/export.test.js\n  ✕ exports 1969-12-31 as 1969-12-31 (4 ms)\n\nTests:       1 failed, 23 passed, 24 total'
const TESTS_PASS = '> invoices@1.0.0 test\n> jest export\n\n PASS  test/export.test.js\n\nTests:       25 passed, 25 total'
const SUB_ID = '5f0c2a9e-7d41-4b6a-9c3e-2e8d1f6a4b70'
const STEPS = (s) => ['Find where export dates are formatted', 'Reproduce it with a test', 'Fix it and run the tests'].map((title, i) => ({ title, status: s[i] }))

export function CLAUDE_LONG(work, at, sessionId = 'S') {
  const date = `${work}/src/date.js`
  const test = `${work}/test/export.test.js`
  const { rows, user, said, use, result } = claudeWriter(work, at, sessionId)
  const todos = (s) => ({ todos: STEPS(s).map((x) => ({ content: x.title, activeForm: x.title, status: x.status === 'done' ? 'completed' : x.status })) })
  user(ASK1)
  said([{ type: 'thinking', thinking: THINK_LONG, signature: 'x' }, { type: 'text', text: SAY1 }])
  use('l1', 'TodoWrite', todos(['in_progress', 'pending', 'pending'])); result('l1', 'Todos have been modified successfully.')
  use('l2', 'Grep', { pattern: 'formatDate', path: work }); result('l2', 'src/export.js\nsrc/date.js\nsrc/pdf.js\nsrc/csv.js')
  use('l3', 'Read', { file_path: `${work}/src/export.js` }); result('l3', "1\timport { formatDate } from './date.js'")
  use('l4', 'Read', { file_path: date }); result('l4', `1\t${OLD_LINE}`)
  use('l5', 'mcp__github__search_issues', { query: 'export 1970' }); result('l5', '#212 Exports before 1970 are off by a day')
  use('l6', 'Task', { description: 'Find other callers of formatDate', prompt: 'List every caller of formatDate and how it uses the result.', subagent_type: 'Explore' }); result('l6', 'src/pdf.js and src/csv.js call it.')
  said([{ type: 'text', text: SAY2 }])
  use('l7', 'Bash', { command: 'npm test -- export', description: 'Run the export tests' }); result('l7', TESTS_FAIL, true)
  use('l8', 'Edit', { file_path: date, old_string: 'd.toLocalDateString()', new_string: 'd.toISOString().slice(0, 10)' }); result('l8', '<tool_use_error>String to replace not found in file.</tool_use_error>', true)
  use('l9', 'Edit', { file_path: date, old_string: OLD_LINE, new_string: NEW_LINE }); result('l9', 'The file was updated.')
  use('l10', 'Edit', { file_path: test, old_string: TEST_OLD, new_string: TEST_NEW }); result('l10', 'The file was updated.')
  use('l11', 'Bash', { command: 'npm test -- export', description: 'Run the export tests again' }); result('l11', TESTS_PASS)
  use('l12', 'TodoWrite', todos(['done', 'done', 'done'])); result('l12', 'Todos have been modified successfully.')
  said([{ type: 'thinking', thinking: 'All 25 pass.', signature: 'x' }, { type: 'text', text: LONG_REPLY }])
  user(ASK2)
  use('l13', 'AskUserQuestion', { questions: [{ question: Q2, header: 'Exports', multiSelect: false, options: A2.map((label) => ({ label, description: label })) }] }); result('l13', `User has answered your questions: "${Q2}"="${A2[0]}".`)
  use('l14', 'Bash', { command: 'npm run regenerate -- --before 1970', description: 'Regenerate the exports dated before 1970' }); result('l14', 'Regenerated 12 exports.')
  said([{ type: 'text', text: SAY3 }])
  // (Resumed: Claude Code goes on in the same log.)
  user(ASK3)
  use('l15', 'Bash', { command: 'git status --short', description: 'Show changed files' }); result('l15', ' M src/date.js\n M test/export.test.js\n?? exports/')
  use('l16', 'Bash', { command: 'git diff --stat', description: 'Show what changed' }); result('l16', ' 2 files changed, 2 insertions(+), 1 deletion(-)')
  said([{ type: 'text', text: SAY4 }])
  return rows
}

// Claude Code's subagent for it (Task l6): its files beside its log, <session>/subagents/.
export function CLAUDE_SUBAGENT(work, at, sessionId = 'S') {
  return {
    meta: { description: 'Find other callers of formatDate', agentType: 'Explore', toolUseId: 'toolu_l6' },
    rows: [
      { type: 'user', isSidechain: true, sessionId, cwd: work, timestamp: at(0), message: { role: 'user', content: 'List every caller of formatDate and how it uses the result.' } },
      { type: 'assistant', isSidechain: true, sessionId, cwd: work, timestamp: at(1), message: { role: 'assistant', content: [{ type: 'text', text: 'src/pdf.js and src/csv.js call it.' }] } },
    ],
  }
}

// Antigravity CLI's, as 1.5 writes it. upTo: where to stop (the first turns only, for the
// conversation before it was resumed).
export function AGY_LONG(work, at, { upTo = Infinity } = {}) {
  const date = `${work}/src/date.js`
  const test = `${work}/test/export.test.js`
  const { rows, add, user, plan, out } = agyWriter(work, at, { encoded: true })
  const turn = (n) => n <= upTo
  user(ASK1)
  plan({ thinking: THINK_LONG, content: SAY1, tool_calls: [{ name: 'update_steps', args: { steps: STEPS(['in_progress', 'pending', 'pending']) } }] })
  out('Steps updated.')
  plan({ thinking: '', tool_calls: [{ name: 'grep_search', args: { Query: 'formatDate', SearchPath: work } }, { name: 'read_file', args: { Path: `${work}/src/export.js` } }] })
  out('src/export.js\nsrc/date.js\nsrc/pdf.js\nsrc/csv.js')
  out("1: import { formatDate } from './date.js'")
  plan({ tool_calls: [{ name: 'read_file', args: { Path: date } }] })
  out(`1: ${OLD_LINE}`)
  plan({ tool_calls: [{ name: 'call_mcp_tool', args: { ServerName: 'github', ToolName: 'search_issues', Arguments: { query: 'export 1970' } } }] })
  out('#212 Exports before 1970 are off by a day')
  plan({ tool_calls: [{ name: 'invoke_subagent', args: { Subagents: [{ Role: 'Find other callers of formatDate', Prompt: 'List every caller of formatDate and how it uses the result.', TypeName: 'explorer' }] } }] })
  // (It runs beside it: its conversation named in the output, its answer a message from it later.)
  out(`Started 1 subagent: Find other callers of formatDate (${SUB_ID})`)
  add({ source: 'SYSTEM', type: 'SYSTEM_MESSAGE', content: `The following is a <SYSTEM_MESSAGE> not actually sent by the user. It is provided by the system as important information to pay attention to.\n\n<SYSTEM_MESSAGE>\n[Message] timestamp=${at(rows.length)} sender=${SUB_ID} priority=MESSAGE_PRIORITY_HIGH content=src/pdf.js and src/csv.js call it.\n</SYSTEM_MESSAGE>` })
  plan({ content: SAY2, tool_calls: [{ name: 'run_command', args: { CommandLine: 'npm test -- export', toolSummary: 'Run the export tests', WaitMsBeforeAsync: 10000 } }] })
  out(`${TESTS_FAIL}\nExit code: 1`)
  plan({ tool_calls: [{ name: 'edit_file', args: { Path: date, Target: 'd.toLocalDateString()', Replacement: 'd.toISOString().slice(0, 10)' } }] })
  out('', { status: 'ERROR', error: 'target content not found in file' })
  plan({ tool_calls: [{ name: 'edit_file', args: { Path: date, Target: OLD_LINE, Replacement: NEW_LINE } }] })
  out('Made 1 replacement')
  plan({ tool_calls: [{ name: 'edit_file', args: { Path: test, Target: TEST_OLD, Replacement: TEST_NEW } }] })
  out('Made 1 replacement')
  plan({ tool_calls: [{ name: 'run_command', args: { CommandLine: 'npm test -- export', toolSummary: 'Run the export tests again' } }] })
  out(`${TESTS_PASS}\nExit code: 0`)
  plan({ tool_calls: [{ name: 'update_steps', args: { steps: STEPS(['done', 'done', 'done']) } }] })
  out('Steps updated.')
  // Its reply ran away to its output limit at the end of the turn: thrown away, and the model asked
  // again (issue 2415).
  plan({ thinking: '', content: `${LONG_REPLY}${'\n\ngroups'.repeat(400)}`, output_tokens: 262144, error: 'response exceeded the output token limit' })
  plan({ thinking: 'All 25 pass.', content: `${LONG_REPLY}\n\n` })
  add({ source: 'SYSTEM', type: 'SYSTEM_MESSAGE', content: 'The following is a <SYSTEM_MESSAGE> not actually sent by the user. It is provided by the system as important information to pay attention to.\n\n<SYSTEM_MESSAGE>\nThe user changed the mode to auto.\n</SYSTEM_MESSAGE>' })
  if (turn(2)) {
    user(ASK2)
    plan({ tool_calls: [{ name: 'ask_question', args: { questions: [{ question: Q2, options: A2, is_multi_select: false }] } }] })
    out(`User answered: ${A2[0]}`)
    plan({ tool_calls: [{ name: 'run_command', args: { CommandLine: 'npm run regenerate -- --before 1970', toolSummary: 'Regenerate the exports dated before 1970' } }] })
    out('Regenerated 12 exports.\nExit code: 0')
    plan({ content: SAY3 })
  }
  if (turn(3)) {
    user(ASK3)
    plan({ tool_calls: [{ name: 'run_command', args: { CommandLine: 'git status --short', toolSummary: 'Show changed files' } }, { name: 'run_command', args: { CommandLine: 'git diff --stat', toolSummary: 'Show what changed' } }] })
    out(' M src/date.js\n M test/export.test.js\n?? exports/\nExit code: 0')
    out(' 2 files changed, 2 insertions(+), 1 deletion(-)\nExit code: 0')
    plan({ content: `${SAY4}\n\n` })
  }
  return rows
}
// What Chat shows of the long one, either agent: your words, its replies (their first lines) and
// each group of steps by how many there are.
export const LONG_ASKS = [ASK1, ASK2, ASK3]
export const LONG_SAYS = [SAY1, SAY2, LONG_REPLY, SAY3, SAY4]

// Its terminal, the long one's first turn, as it shows it while its transcript isn't found yet.
export const AGY_SCREEN = [
  `> ${ASK1}`,
  '',
  '▸ Thought for 6s, 212 tokens',
  '  Tracing the Date Formatting',
  '',
  `  ${SAY1}`,
  '',
  '○ Thought for 3s (The export calls formatDate from src/date.js; checking whether it reads the date in local ti...)',
  '● Explored 2 files, 1 search (formatDate · src/export.js · src/date.js) (ctrl+o to expand)',
  '● Called 1 MCP tool (github/search_issues)',
  '● Spawned 1 subagent (ctrl+o to',
  'expand)',
  '',
  "  The export formats dates with toLocaleDateString, which uses the computer's time zone. I'll",
  '  reproduce it first.',
  '',
  '● Bash(npm test -- export) (ctrl+o to expand)',
  '  <output +31 lines>',
  '    ✕ exports 1969-12-31 as 1969-12-31 (4 ms)',
  '  Tests:       1 failed, 23 passed, 24 total',
  '… 3 more actions (3 edits: 1 failed) …',
  '● Bash(npm test -- export)',
  '  ⎿  Tests:       25 passed, 25 total',
  '',
  '▸ Thought for 2s, 96 tokens',
  '  Summarizing the Fix',
  '',
  "  Fixed. formatDate used the computer's time zone, so a date before 1970 moved back a day anywhere",
  '  west of UTC.',
  '',
  '  What changed',
  '',
  '  • src/date.js formats the date in UTC',
  '  • test/export.test.js has a case for 31 December 1969',
  '',
  '3/3 steps',
  '1 artifact · /artifact to review',
  '─'.repeat(72),
  '> Auto mode: edits & safe commands auto-approved (shift+tab to cycle)',
  '─'.repeat(72),
  '? for shortcuts                                                     auto',
].join('\n')
// The same terminal while it still works: its spinner, its tip, its working line.
export const AGY_SCREEN_WORKING = [
  `> ${ASK1}`,
  '',
  '▸ Thought for 6s, 212 tokens',
  '  Tracing the Date Formatting',
  '',
  `  ${SAY1}`,
  '',
  '● Explored 2 files, 1 search (formatDate · src/export.js · src/date.js) (ctrl+o to expand)',
  '○ Running (npm test -- export) (ctrl+o to expand)',
  '⢿  Running command...',
  '└ Tip: Use @ to mention files and give the model more context.',
  '─'.repeat(72),
  '>',
  '─'.repeat(72),
  'esc to cancel                                                       auto',
].join('\n')
// What Chat makes of AGY_SCREEN: its two replies, nothing of its thinking, steps or chrome.
export const AGY_SCREEN_REPLY = [
  SAY1,
  '',
  "The export formats dates with toLocaleDateString, which uses the computer's time zone. I'll",
  'reproduce it first.',
  '',
  "Fixed. formatDate used the computer's time zone, so a date before 1970 moved back a day anywhere",
  'west of UTC.',
  '',
  'What changed',
  '',
  '• src/date.js formats the date in UTC',
  '• test/export.test.js has a case for 31 December 1969',
].join('\n')

// Its question (ask_question), as issue 1471 shows it, and its file access prompt, as issue 189 does
// (each as far as the issue shows it: the hints under them aren't).
export const AGY_QUESTION = [
  '● Edited 1 file (export.test.js) (ctrl+o to expand)',
  '',
  `? ${Q2}`,
  '',
  'Question',
  '─'.repeat(72),
  '',
  `Question 1/1: ${Q2}`,
  '',
  `> 1. ${A2[0]}`,
  `  2. ${A2[1]}`,
].join('\n')
export const AGY_FILE_ACCESS = [
  '● Create(/tmp/agy/test.txt) (ctrl+o to expand)',
  '',
  'File access',
  '─'.repeat(72),
  '',
  '  Write: /tmp/agy/test.txt',
  '  Reason: outside workspace',
  '',
  'Allow access to this file?',
  '> 1. Yes, allow access',
  '  2. Yes, and always allow non-workspace access',
  '  3. No, deny access',
].join('\n')
