// What Chat's readers really look at in a log, against what scripts/chatlogs/known.js says they do
// (for cli-versions). Each line of a sample log is handed to them wrapped, so every field they ask
// for is noted, by the kind of entry it's in: fields asked for that known.js doesn't have, and fields
// it says are read that nobody asks for. The samples have at least one entry of every kind it says
// is read, with every field.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { CliLog, asJson } from './clilogs.mjs'
import { kindOf, specOf } from '../../scripts/chatlogs/compare.mjs'
import { TURNS } from '../../scripts/chatlogs/conversation.js'

// ---------- The samples ----------
const rid = () => crypto.randomUUID()
const PIC = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } }
function talk(log) {
  log.you(TURNS[0].text); log.it(TURNS[0].reply)
  log.you(TURNS[1].text); log.ran(TURNS[1].command); log.it(TURNS[1].reply)
  log.you(TURNS[2].text); log.edited(TURNS[2].file, TURNS[2].from, TURNS[2].to); log.it(TURNS[2].reply)
}
// One home with a log of each sort in it: { claude: [ids], codex: [ids], agy: [ids], grok: [ids], cwd }.
export function samples(home) {
  const cwd = path.join(home, 'work', 'shop')
  fs.mkdirSync(cwd, { recursive: true })
  const out = { cwd, claude: [], codex: [], agy: [], grok: [] }
  const claude = (write) => { const l = new CliLog({ kind: 'claude', home, cwd }); write(l); out.claude.push(l.id); return l }
  const codex = (write) => { const l = new CliLog({ kind: 'codex', home, cwd, at: Date.now() - 200000 }); write(l); out.codex.push(l.id); return l }

  claude((l) => {
    l.put({ type: 'derived-from', v: 1, sessionId: l.id, sessions: [{ type: 'claude_code_session', id: rid(), via: 'fork' }] })
    talk(l)
    l.switched('claude-sonnet-5-6')
    l.c({ type: 'system', subtype: 'local_command', content: '<command-name>/model</command-name>' })
    l.c({ type: 'system', subtype: 'local_command', content: '<local-command-stdout>Set model to claude-opus-5-6</local-command-stdout>' })
    l.c({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: 'What is in this picture?' }, PIC] } })
    l.step('Write', { file_path: path.join(cwd, 'new.txt'), content: 'one\n' }, 'ok', { type: 'create', filePath: path.join(cwd, 'new.txt'), content: 'one\n', structuredPatch: [], originalFile: null })
    l.step('Edit', { old_string: 'a', new_string: 'b' }, 'ok', { filePath: path.join(cwd, 'kettle.txt') })
    l.step('MultiEdit', { file_path: path.join(cwd, 'kettle.txt'), edits: [{ old_string: 'a', new_string: 'b' }] }, 'ok')
    l.step('NotebookEdit', { notebook_path: path.join(cwd, 'n.ipynb'), cell_id: 'c', edit_mode: 'replace', new_source: 'x = 1' }, 'ok')
    for (const [n, i] of [['Grep', { pattern: 'tries', path: cwd }], ['WebFetch', { url: 'http://127.0.0.1/', prompt: 'What is it?' }], ['Agent', { description: 'Look', prompt: 'Look around' }], ['TodoWrite', { todos: [{ content: 'Look', status: 'pending', activeForm: 'Looking' }] }], ['TaskCreate', { subject: 'Look', description: 'Look around' }], ['TaskUpdate', { taskId: '1', status: 'completed' }], ['Other', {}]]) l.step(n, i, n === 'TaskCreate' ? 'Task #1 created successfully: Look' : 'ok')
    l.says([{ type: 'tool_use', id: 'plan1', name: 'ExitPlanMode', input: { plan: '# The plan\n\n1. Look' } }])
    l.c({ type: 'attachment', attachment: { type: 'queued_command', prompt: 'And the walnut job?', commandMode: 'prompt', origin: { kind: 'human' } } })
    l.c({ type: 'attachment', attachment: { type: 'queued_command', prompt: [{ type: 'text', text: 'And the violet list?' }], commandMode: 'prompt' } })
    l.it('Both are done.')
  })
  // Summed up, with the last of it kept: by all its ids, by the first of them, or by neither.
  for (const kept of [(ids) => ({ preservedMessages: { allUuids: ids, uuids: ids } }), (ids) => ({ preservedMessages: { uuids: ids } }), (ids) => ({ preservedSegment: { headUuid: ids[0], anchorUuid: ids[0], tailUuid: ids.at(-1) } }), () => ({})]) {
    claude((l) => {
      talk(l)
      const ids = [l.you('Keep this one.'), l.it('It is kept.')]
      l.c({ type: 'system', subtype: 'compact_boundary', content: 'Conversation compacted', logicalParentUuid: ids[1], compactMetadata: { trigger: 'manual', ...kept(ids) } }, false)
      l.c({ type: 'user', isCompactSummary: true, message: { role: 'user', content: 'Where it stands.' } })
      l.you('Go on.'); l.it('It went on.')
    })
  }
  // At a limit, and signed out.
  for (const [error, text] of [['rate_limit', 'You\'ve hit your session limit · resets 5pm'], ['authentication_failed', 'Please run /login · API Error: 401']]) {
    claude((l) => { l.you(TURNS[0].text); l.c({ type: 'assistant', error, isApiErrorMessage: true, message: { role: 'assistant', model: '<synthetic>', content: [{ type: 'text', text }] } }); l.c({ type: 'system', subtype: 'informational', content: 'It carries on by itself.' }) })
  }

  const agy = (write, change) => { const l = new CliLog({ kind: 'agy', home, cwd, change }); write(l); out.agy.push(l.id); return l }
  agy((l) => {
    talk(l)
    l.step('edit_file', { Path: path.join(cwd, 'kettle.txt'), Edits: [{ Target: 'a', Replacement: 'b' }] }, 'Made 1 replacement')
    l.step('write_file', { Path: path.join(cwd, 'new.txt'), Content: 'one\n', Overwrite: true }, 'ok')
    l.step('edit_file', { Path: path.join(cwd, 'kettle.txt'), Target: 'gone', Replacement: 'b' }, 'no such text', { status: 'ERROR', error: 'no such text' })
    for (const [n, a] of [['update_steps', { steps: [{ title: 'Look', status: 'done' }, { title: 'Say', status: 'in_progress' }] }], ['ask_question', { questions: [{ question: 'Which gate?', options: ['Copper', 'Iron'] }] }], ['invoke_subagent', { Subagents: [{ Role: 'Looker', Prompt: 'Look around' }] }], ['call_mcp_tool', { ServerName: 'maps', ToolName: 'find', Arguments: {} }], ['mcp_maps_find', {}], ['view_file', { AbsolutePath: path.join(cwd, 'kettle.txt') }], ['list_dir', { DirectoryPath: cwd }], ['grep_search', { Query: 'tries', SearchPath: cwd }], ['read_url_content', { Url: 'http://127.0.0.1/' }], ['write_file', { path: path.join(cwd, 'old.txt'), content: 'one\n' }], ['invoke_subagent', { Subagents: [{ TypeName: 'looker' }] }], ['other', {}]]) l.step(n, a, 'ok')
    l.plans({ error: 'The reply ran on to its output limit', content: 'On and on', tool_calls: [{ name: 'run_command', args: { CommandLine: 'ls' } }] })
    l.plans({ content: 'It is done.\nuser\n<USER_REQUEST>\nAnd this?\n</USER_REQUEST>' })
    l.switched('gemini-4-carbon-high'); l.resumed()
    l.you('Go on.'); l.it('It went on.'); l.compacted()
    l.you('And now?'); l.it('It is said.')
  })
  // Only the short one kept: its steps' arguments each as JSON.
  agy(talk, { file: (f) => f.replace('_full', ''), entry: (e) => (e.tool_calls ? { ...e, tool_calls: e.tool_calls.map((c) => ({ ...c, args: asJson(c.args) })) } : e) })

  const g = new CliLog({ kind: 'grok', home, cwd })
  out.grok.push(g.id)
  talk(g)
  g.g({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'A reminder of its own.' }, _meta: { hostTurn: true } })
  g.g({ sessionUpdate: 'plan', entries: [{ content: 'Look', status: 'completed', priority: 'medium' }] })
  // (Done as it's begun, with a new file; one that says only where; and one that didn't work.)
  g.g({ sessionUpdate: 'tool_call', toolCallId: 'call_new', title: 'Write it', kind: 'edit', status: 'completed', rawInput: {}, locations: [{ path: path.join(cwd, 'new.txt') }], content: [{ type: 'diff', path: path.join(cwd, 'new.txt'), oldText: null, newText: 'one\n' }] })
  g.g({ sessionUpdate: 'tool_call', toolCallId: 'call_none', title: 'Think', status: 'completed', rawInput: {} })
  g.step('list_dir', {}, 'kettle.txt', { kind: 'search', path: cwd })
  g.step('search_replace', { file_path: path.join(cwd, 'kettle.txt'), old_string: 'gone', new_string: 'b' }, 'no such text', { kind: 'edit', status: 'failed', path: path.join(cwd, 'kettle.txt') })
  g.step('other', {}, 'ok', { kind: 'other' })
  g.switched('grok-stand-in-two'); g.resumed()
  g.you('One to take back.'); g.it('It is said.')
  g.g({ sessionUpdate: 'rewind_marker', target_prompt_index: 3 }, { own: true })
  g.asked = 3
  g.you('Go on.'); g.it('It went on.')

  const call = (l, type, name, given, output) => { const id = `call_${rid()}`; l.x('response_item', { type, name, call_id: id, ...given }); l.x('response_item', { type: `${type}_output`, call_id: id, output }) }
  codex((l) => {
    talk(l)
    l.x('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'What is in this picture?' }, { type: 'input_image', image_url: 'data:image/png;base64,iVBORw0KGgo=' }] })
    call(l, 'function_call', 'exec_command', { arguments: JSON.stringify({ cmd: 'ls' }) }, 'Exit code: 0')
    call(l, 'function_call', 'shell', { arguments: JSON.stringify({ command: ['bash', '-lc', 'ls'] }) }, { content: 'no', success: false })
    call(l, 'function_call', 'update_plan', { arguments: JSON.stringify({ plan: [{ step: 'Look', status: 'pending' }] }) }, 'ok')
    const patch = '*** Begin Patch\n*** Add File: a.txt\n+one\n*** End Patch'
    for (const came of ['Exit code: 0', { content: 'Exit code: 0', success: true }, [{ type: 'input_text', text: 'Exit code: 0' }]]) {
      call(l, 'custom_tool_call', 'apply_patch', { input: patch }, came)
      call(l, 'function_call', 'apply_patch', { arguments: JSON.stringify({ input: patch }) }, came)
    }
    call(l, 'custom_tool_call', 'exec', { input: 'text(await tools.other({}));' }, [{ type: 'input_text', text: 'Script failed' }])
    l.item({ type: 'FileChange', status: 'completed', changes: { [path.join(cwd, 'c.txt')]: { type: 'add', content: 'one\n' }, [path.join(cwd, 'd.txt')]: { type: 'delete', content: 'one\n' } } })
    l.item({ type: 'CommandExecution', command: ['/bin/bash', '-lc', 'ls'], status: 'completed' })
    l.item({ type: 'McpToolCall', status: 'completed', server: 'maps', tool: 'list', arguments: {} })
    l.item({ type: 'McpToolCall', status: 'completed', server: 'maps', tool: 'find', arguments: { query: 'gate' } })
    l.item({ type: 'DynamicToolCall', status: 'completed', tool: 'look', arguments: { path: 'x' } })
    l.item({ type: 'WebSearch', status: 'completed', query: '', action: { type: 'search', query: 'copper gate', url: null } })
    l.item({ type: 'WebSearch', status: 'completed', query: null, action: { type: 'open_page', url: 'http://127.0.0.1/' } })
    l.item({ type: 'ImageView', status: 'completed', path: path.join(cwd, 'p.png') })
    l.item({ type: 'CollabAgentToolCall', status: 'completed', tool: 'spawn_agent', prompt: 'Look around' })
    l.item({ type: 'AgentMessage', delivery: 'async', content: [{ type: 'Text', text: 'Which gate?' }], questions: [{ title: 'Which gate?', options: ['Copper', 'Iron'] }] })
    l.item({ type: 'AgentMessage', delivery: 'async', content: [{ type: 'Text', text: 'A note.' }] })
    l.switched('gpt-6.3-astra')
    l.x('event_msg', { type: 'agent_message', message: 'A note.' })
    l.x('event_msg', { type: 'user_message', message: 'A note.' })
    l.you('One to take back.'); l.it('It is said.')
    l.x('event_msg', { type: 'thread_rolled_back', num_turns: 1 })
    l.you('Go on.'); l.x('event_msg', { type: 'turn_aborted', reason: 'interrupted' })
  })
  for (const end of [{ type: 'error', message: 'You\'ve hit your usage limit.', codex_error_info: 'usage_limit_exceeded' }, { type: 'task_complete', error: { message: 'You\'ve hit your usage limit.', codex_error_info: 'usage_limit_exceeded' } }, { type: 'turn_complete', error: { message: 'Your access token could not be refreshed.', codex_error_info: 'unauthorized' } }]) codex((l) => { l.you(TURNS[0].text); l.x('event_msg', end) })
  // Not yours: a helper's, and Codex's own.
  codex((l) => { l.meta({ source: { subagent: { thread_spawn: {} } }, thread_source: 'subagent', parent_thread_id: rid() }); l.you('Look.') })
  codex((l) => { l.meta({ source: { internal: 'memory' }, thread_source: null }); l.you('Look.') })
  // Rewound: on in a file of its own, from a point in the one before.
  const was = codex(talk)
  const end = fs.statSync(was.file).size
  const on = new CliLog({ kind: 'codex', home, cwd, id: was.id, at: Date.now() - 50000, change: { file: (f) => f.replace(/\.jsonl$/, `_${rid()}.jsonl`) } })
  on.meta({ history_base: { thread_id: was.id, end_byte_offset: end } }); on.you('Go on.'); on.it('It went on.')
  // Bridge AI's own chat, in the same format.
  codex((l) => {
    l.meta(); l.you(TURNS[0].text)
    const by = (m) => l.x('response_item', { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Hello.' }], ...m })
    by({ model: 'm', by: { name: 'A model', local: true }, auto: true, short: true, tight: { smaller: 'x' } })
    by({ model: 'm', instead: { name: 'A model', kind: 'limit', resets: Date.now() } })
    by({ bridge_error: 'limit' })
  })
  return out
}

// ---------- What's asked for ----------
export async function readsOf({ home, cwd, ...ids }, KNOWN) {
  const kinds = Object.keys(KNOWN)
  const lines = new Map() // a log's line -> its CLI
  for (const kind of kinds) {
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (f.endsWith('.jsonl')) for (const l of fs.readFileSync(f, 'utf8').split('\n')) if (l) lines.set(l, kind) } }
    walk(path.join(home, KNOWN[kind].folder))
  }
  const seen = Object.fromEntries(kinds.map((k) => [k, new Map()])) // kind of entry -> the fields asked for
  const parse = JSON.parse
  // (stars: the groups whose names are somebody's own. _n: otherlogs.js's own, on an entry it's read.
  // A group copied whole, { ...it }, isn't looked at by that: each field is asked about, then taken.)
  const spies = new WeakSet()
  const wrap = (v, note, at, stars) => {
    if (!v || typeof v !== 'object' || spies.has(v)) return v
    const list = Array.isArray(v)
    let copied = null
    return new Proxy(v, {
      getOwnPropertyDescriptor(o, k) { copied = k; return Reflect.getOwnPropertyDescriptor(o, k) },
      get(o, k) {
        const x = Reflect.get(o, k)
        const copy = copied === k
        copied = null
        if (typeof k === 'symbol' || k === '_n' || typeof x === 'function' || (list && !/^\d+$/.test(k)) || k === 'toJSON' || k === 'then') return x
        const to = list ? `${at}[]` : stars.has(at) ? `${at}.*` : at ? `${at}.${k}` : k
        if (!list && !copy) note(to)
        return wrap(x, note, to, stars)
      },
      has(o, k) { if (typeof k === 'string' && !list) note(stars.has(at) ? `${at}.*` : at ? `${at}.${k}` : k); return k in o },
    })
  }
  // A call whose reader copies what the tool was given into a group of its own before it looks at it
  // (otherlogs.js agyArgs): given as the one thing a copy can't leave behind, what it falls back on
  // (its prototype), so what's then asked of the copy is still asked of this, and noted.
  const asked = (call, note) => {
    const args = wrap(call.args, note, '', new Set())
    const given = Object.defineProperty({}, '__proto__', { value: args, enumerable: true, configurable: true })
    const spy = new Proxy(given, { get: (o, k) => (k === '__proto__' ? args : args[k]) })
    spies.add(spy)
    return { ...call, args: spy }
  }
  JSON.parse = (s, ...a) => {
    const v = parse(s, ...a)
    const kind = lines.get(String(s).trim())
    if (!kind) return v
    const k = kindOf(kind, v)
    if (!seen[kind].has(k)) seen[kind].set(k, new Set())
    const all = seen[kind].get(k)
    // A block in a list of them goes by its own type: message.content{tool_use}.input.command.
    const spec = specOf(KNOWN[kind], k)
    const at = spec?.lists?.at
    const stars = new Set(Object.keys({ ...spec?.needs, ...spec?.may }).filter((f) => f.includes('.*')).map((f) => f.slice(0, f.indexOf('.*'))))
    const list = at && at.split('.').reduce((o, p) => o?.[p], v)
    const e = wrap(v, (f) => all.add(f), '', stars)
    if (!Array.isArray(list)) return e
    const blocks = list.map((b) => wrap(spec.lists.as === 'call' ? asked(b, (f) => all.add(`{call}args.${f}`)) : b, (f) => all.add(`{${spec.lists.as || b.type}}${f}`), '', stars))
    const [holder, last] = [at.split('.').slice(0, -1), at.split('.').at(-1)]
    const inner = (o, path, so) => new Proxy(o, { get(t, p) { if (typeof p !== 'string' || p === '_n') return t[p]; const to = so ? `${so}.${p}` : p; if (!path.length && p === last) { all.add(to); return blocks } if (path.length && p === path[0]) { all.add(to); return inner(t[p], path.slice(1), to) } if (typeof t[p] !== 'function') all.add(to); return wrap(t[p], (f) => all.add(f), to, stars) }, has(t, p) { return p in t } })
    return inner(v, holder, '')
  }
  try {
    const T = await import('../../server/transcripts.js')
    const { makeWhoseChat } = await import('../../server/whosechat.js')
    const { makeAgyChat } = await import('../../server/agychat.js')
    for (const kind of kinds) {
      for (const sessionId of ids[kind]) {
        const a = { kind, sessionId, cwd }
        const { messages } = T.transcript(a)
        T.transcript(a, 2000, { tail: 400 })
        T.replyDiffs(a, messages.filter((m) => m.changes?.length).map((m) => m.call))
        T.modelOf(a); T.asksOf(a); T.preview(a); T.opening(a); T.planOf(a)
        for (const p of messages.flatMap((m) => m.images || [])) await T.imageFrom(a, p.uuid, p.i)
        const file = T.locate(kind, sessionId, cwd)
        if (KNOWN[kind].finds !== 'sent') { T.discoverSession(kind, cwd, 0, new Set(), { said: TURNS[0].text }); continue }
        T.startOf(kind, file); T.heardIn(kind, file, 0)
        if (kind === 'codex') T.codexMeta(file)
      }
      if (KNOWN[kind].finds === 'named') continue
      const agent = { paneId: 'p', kind, cwd, status: 'idle', sessionId: ids[kind][0] }
      const rt = { fleet: async () => ({ agents: [{ ...agent }] }), read: async () => '', whence: () => ({ startedAt: Date.now() - 400000, left: null, submittedAt: Date.now(), given: false }), setSession: async () => {} }
      await (KNOWN[kind].finds === 'starts' ? makeAgyChat : makeWhoseChat)({ rt, sentTo: () => [{ text: 'Go on.', in: Date.now() - 60000, mid: false }] }).look({ ...agent }, { now: true })
    }
  } finally { JSON.parse = parse }
  return seen
}

// Where the two no longer say the same, in words (none: []).
export function driftOf(seen, KNOWN) {
  const out = []
  for (const [kind, K] of Object.entries(KNOWN)) {
    const holds = (list, f) => list.some((x) => x === f || x.startsWith(`${f}.`) || x.startsWith(`${f}[`))
    const asked = new Map()
    for (const [k, all] of seen[kind]) {
      const spec = specOf(K, k)
      const label = K.reads[k] ? k : spec ? 'system' : k
      if (!asked.has(label)) asked.set(label, new Set())
      for (const f of all) {
        asked.get(label).add(f)
        const [, block, inside] = /^\{(\w+)\}(.*)$/.exec(f) || []
        if (block) {
          const b = spec?.lists?.types[block]
          if (inside !== 'type' && (!b || !holds([...Object.keys(b.needs || {}), ...Object.keys(b.may || {})], inside))) out.push(`${K.name}: Chat reads ${inside} of ${block} blocks in "${k}" entries, and known.js doesn't say so.`)
        } else if (!holds([...Object.keys(K.every), ...Object.keys(spec?.needs || {}), ...Object.keys(spec?.may || {}), ...(spec?.own || [])], f)) out.push(`${K.name}: Chat reads ${f} of "${k}" entries, and known.js doesn't say so.`)
      }
    }
    const reads = (k, f) => [...(asked.get(k) || [])].some((x) => x === f || x.startsWith(`${f}.`) || x.startsWith(`${f}[`))
    for (const [k, spec] of Object.entries(K.reads)) {
      if (!asked.has(k)) { out.push(`${K.name}: known.js says Chat reads "${k}" entries, and no sample has one.`); continue }
      for (const f of [...Object.keys(spec.needs || {}), ...Object.keys(spec.may || {}), ...(spec.own || [])]) if (!reads(k, f)) out.push(`${K.name}: known.js says Chat reads ${f} of "${k}" entries, and it doesn't.`)
      for (const [b, s] of Object.entries(spec.lists?.types || {})) if (!b.includes(' ')) for (const f of [...Object.keys(s.needs || {}), ...Object.keys(s.may || {})]) if (!reads(k, `{${b}}${f}`)) out.push(`${K.name}: known.js says Chat reads ${f} of ${b} blocks in "${k}" entries, and it doesn't.`)
    }
    const anywhere = new Set([...asked.values()].flatMap((s) => [...s]))
    for (const f of Object.keys(K.every)) if (![...anywhere].some((x) => x === f || x.startsWith(`${f}.`) || x.startsWith(`${f}[`))) out.push(`${K.name}: known.js says Chat reads ${f} of any entry, and it doesn't.`)
  }
  return [...new Set(out)]
}

// The kinds the readers name in their source (type === '…'), which no sample shows when they're new:
// the ones known.js doesn't have among those Chat reads. (others: what's compared that way and isn't
// a kind of these CLIs' logs.)
export function kindsNamed(files, KNOWN, others = []) {
  const known = new Set([...others, ...Object.values(KNOWN).flatMap((K) => Object.entries(K.reads).flatMap(([k, s]) => [...k.split(' '), ...Object.keys(s.lists?.types || {})]))])
  const named = new Set()
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8')
    for (const m of src.matchAll(/\b(?:type|sessionUpdate)\s*[!=]==?\s*'([\w-]+)'/g)) named.add(m[1])
    for (const m of src.matchAll(/\[((?:\s*'[\w-]+'\s*,?)+)\]\.includes\([\w?.]*\btype\)/g)) for (const n of m[1].matchAll(/'([\w-]+)'/g)) named.add(n[1])
  }
  return [...named].filter((n) => !known.has(n)).sort()
}
