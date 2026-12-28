// Made-up logs of Claude Code, Codex, Antigravity CLI and Grok Build, written as each writes its own (for
// cli-versions, and its stand-in CLI, stand-ins/chat-cli.mjs), and the same with one thing changed, as
// a new version might.
//   new CliLog({ kind, home, cwd, change, live })   live: with the time as it is, else a second apart
//   madeUp(folder, { kind, change, turns })         a home with the whole conversation in it
//                                                   (scripts/chatlogs/conversation.js) and its said.json
// change, all optional:
//   entry(e, log)        each entry as it's written: another one, a list of them, or null for none
//   file(name)           a log's file name, or its place under the CLI's folder
//   resume(log), compact(log)   what else happens then (log.moveTo: on in a new file)
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { turnsFor, FILE_BEFORE } from '../../scripts/chatlogs/conversation.js'

// What each is on at first, what it's switched to, and the version these are the logs of.
export const MODELS = { claude: ['claude-opus-5-6', 'claude-sonnet-5-6'], codex: ['gpt-6.2-sol', 'gpt-6.3-astra'], agy: ['gemini-4-neon-high', 'gemini-4-carbon-high'], grok: ['grok-stand-in', 'grok-stand-in-two'] }
const VERSIONS = { claude: '2.1.354', codex: '0.180.0', agy: '1.6.4', grok: '1.0.116' }
const two = (n) => String(n).padStart(2, '0')
const id7 = () => crypto.randomUUID()
export const asJson = (args) => Object.fromEntries(Object.entries(args || {}).map(([k, v]) => [k, JSON.stringify(v)]))
const inShort = ({ response_id: _, ...e }) => (Array.isArray(e.tool_calls) ? { ...e, tool_calls: e.tool_calls.map((c) => ({ ...c, args: asJson(c.args) })) } : e)

export class CliLog {
  constructor({ kind, home, cwd, change = {}, live = false, version = VERSIONS[kind], id = null, at = Date.now() - 300000 }) {
    Object.assign(this, { kind, home, cwd, change, live, version, id: id || id7(), t: at, prev: null, n: 0, model: MODELS[kind][0], told: null, notice: false, asked: 0 })
    this.file = null
  }
  now() { return this.live ? Date.now() : (this.t += 1000) }
  // Its file: made with the first entry.
  place(id = this.id) {
    const f = this.kind === 'grok' ? path.join('.grok', 'sessions', encodeURIComponent(this.cwd), id, 'updates.jsonl') : this.kind === 'agy' ? path.join('.gemini', 'antigravity-cli', 'brain', id, '.system_generated', 'logs', 'transcript_full.jsonl') : this.kind === 'claude' ? path.join('.claude', 'projects', this.cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`) : (() => {
      const d = new Date(this.live ? Date.now() : this.t)
      const day = [String(d.getFullYear()), two(d.getMonth() + 1), two(d.getDate())]
      return path.join('.codex', 'sessions', ...day, `rollout-${day.join('-')}T${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}-${id}.jsonl`)
    })()
    return path.join(this.home, this.change.file ? this.change.file(f, this) : f)
  }
  put(e) {
    if (!this.file) { this.file = this.place(); fs.mkdirSync(path.dirname(this.file), { recursive: true }) }
    const made = this.change.entry ? this.change.entry(e, this) : e
    for (const x of [made].flat().filter(Boolean)) {
      fs.appendFileSync(this.file, typeof x === 'string' ? x : `${JSON.stringify(x)}\n`)
      // (Antigravity CLI's short one beside it: each argument as JSON.)
      const short = this.kind === 'agy' && path.join(path.dirname(this.file), 'transcript.jsonl')
      if (short && short !== this.file) fs.appendFileSync(short, typeof x === 'string' ? x : `${JSON.stringify(inShort(x))}\n`)
    }
  }
  // On in a file of its own, with another id. first: its first entry; all: what came before too.
  moveTo({ first = null, all = false, id = id7() } = {}) {
    const [was, before] = [this.id, this.file ? fs.readFileSync(this.file, 'utf8') : '']
    this.id = id
    this.file = this.place()
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    if (!all) this.prev = null
    fs.writeFileSync(this.file, (first ? `${JSON.stringify(first(was, id))}\n` : '') + (all ? before.replaceAll(was, id) : ''))
  }

  // ---------- Claude Code ----------
  c(e, chained = true) {
    const uuid = id7()
    const at = new Date(this.now()).toISOString()
    this.put({ parentUuid: chained ? this.prev : null, isSidechain: false, ...e, uuid, timestamp: at, entrypoint: 'cli', cwd: this.cwd, sessionId: this.id, version: this.version, gitBranch: 'main' })
    this.prev = uuid
    return uuid
  }
  says(content) { return this.c({ type: 'assistant', requestId: 'req_x', message: { id: 'msg_x', type: 'message', role: 'assistant', model: this.model, content, stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }) }
  command(name, args = '') { this.c({ type: 'user', message: { role: 'user', content: `<command-name>/${name}</command-name>\n<command-message>${name}</command-message>\n<command-args>${args}</command-args>` } }) }

  // ---------- Codex ----------
  x(type, payload) { this.put({ timestamp: new Date(this.now()).toISOString(), ordinal: this.n++, type, payload }) }
  item(item) { this.x('event_msg', { type: 'item_completed', thread_id: this.id, turn_id: 't', item: { id: id7(), ...item } }) }
  meta(more = {}) {
    const at = new Date(this.now()).toISOString()
    this.x('session_meta', { session_id: this.id, id: this.id, timestamp: at, cwd: this.cwd, originator: 'codex-tui', cli_version: this.version, source: 'cli', thread_source: 'user', model_provider: 'stand-in', base_instructions: { text: `You are a coding agent. ${'Keep to the task. '.repeat(700)}` }, history_mode: 'paginated', ...more })
    this.x('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: `<environment_context>\n  <cwd>${this.cwd}</cwd>\n</environment_context>` }] })
  }

  // ---------- Antigravity CLI ----------
  a(source, type, more) { this.put({ step_index: this.n++, source, type, status: 'DONE', created_at: `${new Date(this.now()).toISOString().slice(0, 19)}Z`, ...more }) }
  plans(more) { this.a('MODEL', 'PLANNER_RESPONSE', { model: this.model, input_tokens: 1000, cache_read_tokens: 0, output_tokens: 20, response_id: 'resp_x', ...more }) }

  // ---------- Grok Build ----------
  g(update, { own = false, ...meta } = {}) {
    const at = this.now()
    this.put({ timestamp: Math.floor(at / 1000), timestamp_us: at * 1000, method: own ? '_x.ai/session/update' : 'session/update', params: { sessionId: this.id, update, _meta: { eventId: `${this.id}-${this.n++}`, agentTimestampMs: at, ...meta } } })
  }

  // ---------- Each ----------
  you(text) {
    if (this.kind === 'agy') {
      const set = this.told !== this.model ? `\n<USER_SETTINGS_CHANGE>\nThe user changed setting \`Model Selection\` from ${this.told || 'None'} to ${this.model}. No need to comment on this change if the user doesn't ask about it.\n</USER_SETTINGS_CHANGE>` : ''
      this.a('USER_EXPLICIT', 'USER_INPUT', { content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: ${new Date(this.live ? Date.now() : this.t).toISOString()}.\n</ADDITIONAL_METADATA>${set}` })
      this.told = this.model
      if (this.notice) this.a('SYSTEM', 'SYSTEM_MESSAGE', { content: 'The following is a <SYSTEM_MESSAGE> not actually sent by the user.\n\n<SYSTEM_MESSAGE>\n[Notice] All your background tasks have been stopped due to server restart.\n</SYSTEM_MESSAGE>' })
      this.notice = false
      return
    }
    // (A long one between tags of its own, as Claude Code writes it.)
    if (this.kind === 'claude') return this.c({ type: 'user', message: { role: 'user', content: text.length > 800 ? `<pasted_content id="43ee">\n${text}\n</pasted_content id="43ee">` : text } })
    if (this.kind === 'grok') return this.g({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text }, _meta: { modelId: this.model, promptIndex: this.asked++ } })
    if (!this.file) this.meta()
    this.x('turn_context', { cwd: this.cwd, model: this.model, effort: 'low', summary: 'none', approval_policy: 'never' })
    this.x('event_msg', { type: 'task_started', turn_id: 't' })
    this.x('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text }] })
    this.item({ type: 'UserMessage', content: [{ type: 'text', text, text_elements: [] }] })
  }
  it(text) {
    if (this.kind === 'agy') return this.plans({ content: text })
    if (this.kind === 'claude') return this.says([{ type: 'text', text }])
    if (this.kind === 'grok') { this.g({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } }, { totalTokens: 1000 }); this.g({ sessionUpdate: 'turn_completed', prompt_id: 'p', stop_reason: 'end_turn', usage: { totalTokens: 1020 }, elapsed_ms: 20 }, { own: true }); return }
    this.x('response_item', { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }], phase: 'final_answer' })
    this.item({ type: 'AgentMessage', content: [{ type: 'Text', text }], phase: 'final_answer' })
    this.x('event_msg', { type: 'token_count', info: {} })
    this.x('event_msg', { type: 'task_complete', turn_id: 't', last_agent_message: text })
  }
  // A step and what came back, by the tool's name and what it was given.
  step(name, input, output, result) {
    if (this.kind === 'grok') { // result: { kind, path, content, status }
      const [call, _meta] = [`call_${id7().replace(/-/g, '')}`, { 'x.ai/tool': { version: 1, name, namespace: 'grok_build' } }]
      const { kind, path: file, content = [{ type: 'content', content: { type: 'text', text: output } }], status = 'completed' } = result
      this.g({ sessionUpdate: 'tool_call', toolCallId: call, title: name, rawInput: input, _meta })
      this.g({ sessionUpdate: 'tool_call_update', toolCallId: call, kind, title: `${name} it`, content, locations: file ? [{ path: file }] : [], rawInput: { variant: name, ...input }, _meta })
      this.g({ sessionUpdate: 'tool_call_update', toolCallId: call, status, content, rawOutput: { type: name, output } })
      return
    }
    if (this.kind === 'agy') {
      this.plans({ tool_calls: [{ name, args: input }] })
      this.a('MODEL', 'GENERIC', { content: `Created At: ${new Date(this.t).toISOString()}\nCompleted At: ${new Date(this.t).toISOString()}\n${output}`, ...result })
      return
    }
    const call = `call_${id7().replace(/-/g, '')}`
    if (this.kind === 'claude') {
      this.says([{ type: 'tool_use', id: call, name, input }])
      this.c({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: call, content: output, is_error: false }] }, toolUseResult: result || output })
      return
    }
    // (As its current models work: a call of code, and the step it took beside it.)
    this.x('response_item', { type: 'custom_tool_call', status: 'completed', call_id: call, name: 'exec', input: name === 'apply_patch' ? `text(await tools.apply_patch(${JSON.stringify(input)}));` : `text((await tools.exec_command({cmd: ${JSON.stringify(input)}})).output);` })
    this.item(result)
    this.x('response_item', { type: 'custom_tool_call_output', call_id: call, output: [{ type: 'input_text', text: `Script completed\nWall time 0.1 seconds\nOutput:\n${output}` }] })
  }
  ran(command, output = 'lantern-ok') {
    if (this.kind === 'grok') this.step('run_terminal_command', { command, description: 'Run the check' }, output, { kind: 'execute' })
    else if (this.kind === 'agy') this.step('run_command', { CommandLine: command, WaitMsBeforeAsync: 10000, toolSummary: 'Run the check' }, `Command exited with code 0.\n\nCommand output:\n${output}\r\n`, { exit_code: 0 })
    else if (this.kind === 'claude') this.step('Bash', { command, description: 'Run it' }, output, { stdout: output, stderr: '', interrupted: false })
    else this.step('exec_command', command, output, { type: 'CommandExecution', command: ['/bin/bash', '-lc', command], cwd: this.cwd, status: 'completed', exit_code: 0 })
  }
  edited(file, from, to) {
    const full = path.join(this.cwd, file)
    if (this.kind === 'grok') {
      this.step('read_file', { target_file: full }, FILE_BEFORE, { kind: 'read', path: full })
      this.step('search_replace', { file_path: full, old_string: from, new_string: to }, 'The file has been updated.', { kind: 'edit', path: full, content: [{ type: 'diff', path: full, oldText: from, newText: to, _meta: { old_line: 2, new_line: 2 } }] })
    } else if (this.kind === 'agy') {
      this.step('read_file', { Path: full }, `Showing lines 1-3 of 3\n${FILE_BEFORE.trim()}`)
      this.step('edit_file', { Path: full, Replacement: to, Target: from }, `Made 1 replacement in ${full} starting at line 2 (+1/-1 lines).`)
    } else if (this.kind === 'claude') {
      this.step('Read', { file_path: full }, from, { type: 'text', file: { filePath: full, content: from } })
      this.step('Edit', { file_path: full, old_string: from, new_string: to }, 'The file has been updated.', { filePath: full, oldString: from, newString: to, originalFile: FILE_BEFORE, structuredPatch: [{ oldStart: 1, oldLines: 3, newStart: 1, newLines: 3, lines: [' name = kettle', `-${from}`, `+${to}`, ' wait = 20'] }] })
    } else this.step('apply_patch', `*** Begin Patch\n*** Update File: ${file}\n@@\n-${from}\n+${to}\n*** End Patch`, '', { type: 'FileChange', status: 'completed', stdout: '', stderr: '', changes: { [full]: { type: 'update', unified_diff: `@@ -2 +2 @@\n-${from}\n+${to}\n`, move_path: null } } })
  }
  switched(model) {
    this.model = model
    if (this.kind === 'agy' || this.kind === 'grok') return // (said with your next message)
    if (this.kind === 'claude') { this.command('model', model); this.c({ type: 'user', message: { role: 'user', content: `<local-command-stdout>Set model to ${model} and saved as your default for new sessions</local-command-stdout>` } }) } else this.x('event_msg', { type: 'thread_settings_applied', thread_settings: { model, reasoning_effort: 'low', service_tier: null } })
  }
  resumed() { this.notice = true; if (this.kind === 'grok') this.g({ sessionUpdate: 'background_tasks', tasks: [] }, { own: true }); this.change.resume?.(this) }
  compacted() {
    if (this.change.compact) return this.change.compact(this)
    if (this.kind === 'grok') return // (nothing of it in its log)
    if (this.kind === 'agy') { this.you('/compact'); this.a('SYSTEM', 'CHECKPOINT', { input_tokens: 1000, cache_read_tokens: 0, output_tokens: 20, response_id: 'resp_x', content: '# Resuming from a compaction\n\nWhere it stands.' }); return }
    if (this.kind === 'codex') { this.x('compacted', { message: 'Where it stands.', replacement_history: [] }); this.x('event_msg', { type: 'item_completed', thread_id: this.id, turn_id: 't', item: { type: 'ContextCompaction', id: id7() } }); return }
    const kept = this.prev
    this.c({ type: 'system', subtype: 'compact_boundary', content: 'Conversation compacted', level: 'info', logicalParentUuid: kept, compactMetadata: { trigger: 'manual', preTokens: 100 } }, false)
    this.c({ type: 'user', isCompactSummary: true, message: { role: 'user', content: 'This session is being continued from a previous conversation. Where it stands.' } })
    this.command('compact')
    this.c({ type: 'user', message: { role: 'user', content: '<local-command-stdout>Compacted</local-command-stdout>' } })
  }
  // A new conversation: Claude Code's log begins with the command; the others' with its first message.
  cleared() {
    Object.assign(this, { id: id7(), file: null, prev: null, n: 0, told: null, asked: 0 })
    if (this.kind === 'claude') this.command('clear')
  }
}

// The whole conversation, as if it had just been had: { folder, said, log }.
export function madeUp(folder, { kind, change = {}, turns = turnsFor(kind) }) {
  const home = path.join(folder, 'home')
  const cwd = path.join(home, 'work', 'shop')
  fs.mkdirSync(cwd, { recursive: true })
  const log = new CliLog({ kind, home: fs.realpathSync(home), cwd: fs.realpathSync(cwd), change })
  const assigned = kind === 'claude' || kind === 'grok' ? log.id : null
  const said = { kind, version: log.version, cwd: log.cwd, runs: [{ startedAt: log.t - 500, sessionId: assigned, sent: [] }], untried: [] }
  for (const [i, t] of turns.entries()) {
    const run = () => said.runs.at(-1).sent
    if (t.before === 'resume') { said.runs.push({ startedAt: log.t + 200, sessionId: log.id, sent: [] }); log.resumed() }
    if (t.before === 'model') { run().push({ command: true, step: t.step, text: '/model other', in: log.t + 100 }); log.switched(MODELS[kind][1]) }
    if (t.before === 'compact') { run().push({ command: true, step: t.step, text: '/compact', in: log.t + 100 }); log.compacted() }
    if (t.before === 'folder') {
      log.cleared()
      log.cwd = path.join(log.home, 'work', 'gate')
      fs.mkdirSync(log.cwd, { recursive: true })
      said.runs.push({ startedAt: log.t + 200, sessionId: log.id, cwd: log.cwd, sent: [] })
    }
    if (t.before === 'clear') { run().push({ command: true, clear: true, step: t.step, text: kind === 'codex' || kind === 'grok' ? '/new' : '/clear', in: log.t + 100 }); log.cleared() }
    run().push({ step: t.step, text: t.text, reply: t.reply, in: log.t + 200, model: log.model, ...(t.before && { before: t.before }), ...(t.does && { does: t.does }), ...(t.from && { from: t.from, to: t.to }), ...((i === 0 || t.before === 'folder') && { opening: true }), ...(t.before === 'folder' && { saw: { asked: true, asking: true, rests: true } }) })
    log.you(t.text)
    if (t.does === 'command') log.ran(t.command)
    if (t.does === 'edit') log.edited(t.file, t.from, t.to)
    log.it(t.reply)
  }
  fs.writeFileSync(path.join(folder, 'said.json'), JSON.stringify(said))
  return { folder, said, log }
}
