// One conversation as Claude Code and Antigravity CLI each write it to their own log, for comparing
// their Chats (agy-chat): you ask, it thinks, says what it'll do, reads a file, searches, runs the
// tests, edits, runs them again and replies in Markdown; you ask again, it runs a command and says.
// work: the folder it works in; at(i): the time of its i-th entry.
const REPLY = "Fixed. `formatDate` used the computer's time zone, so the test failed west of UTC.\n\n**What changed**\n\n- `src/date.js` formats the date in UTC\n- The four date tests pass\n\n```js\nreturn d.toISOString().slice(0, 10)\n```"
const THOUGHT = 'The test probably compares a local date with a UTC one.'

// Claude Code's JSONL (its entries linked by uuid and parentUuid).
export function CLAUDE_LOG(work, at, sessionId = 'S') {
  const file = `${work}/src/date.js`
  const rows = []
  let prev = null
  const add = (o) => { const e = { uuid: `u-${rows.length + 1}`, parentUuid: prev, sessionId, cwd: work, timestamp: at(rows.length), ...o }; prev = e.uuid; rows.push(e) }
  const user = (text) => add({ type: 'user', message: { role: 'user', content: text } })
  const said = (content) => add({ type: 'assistant', message: { role: 'assistant', content } })
  const use = (id, name, input) => said([{ type: 'tool_use', id, name, input }])
  const result = (id, content) => add({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] } })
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
export function AGY_LOG(work, at) {
  const file = `${work}/src/date.js`
  const rows = []
  const add = (o) => rows.push({ step_index: rows.length, status: 'DONE', created_at: at(rows.length), ...o })
  const user = (text) => add({ source: 'USER_EXPLICIT', type: 'USER_INPUT', content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: ${at(rows.length)}.\nThe user's workspace is ${work}.\n</ADDITIONAL_METADATA>` })
  const plan = (o) => add({ source: 'MODEL', type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-xhigh', input_tokens: 900, output_tokens: 80, cache_read_tokens: 0, ...o })
  const out = (content) => add({ source: 'MODEL', type: 'GENERIC', content })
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
