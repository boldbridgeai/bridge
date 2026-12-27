// Chat for agents beyond Claude Code and Codex, from the conversation logs they write themselves:
// Gemini CLI, Qwen Code, GitHub Copilot CLI, Cursor Agent, Antigravity CLI and Grok Build. For each: where its
// log for a folder is, the session it started after a time (agents.js sessionId 'discover': no new flags, so an
// older version still starts), and its messages in the shape Chat shows (transcripts.js).
// Formats as of Gemini CLI 0.72, Qwen Code 0.29, Copilot CLI 1.0.124 and Cursor Agent 2026.12.04,
// read from their published source; Grok Build's (1.0) as its user guide and its source say; Antigravity
// CLI's (1.5.27) as its docs and others' readers of it
// say. OpenCode, Crush, Goose and Kiro CLI keep theirs in SQLite and Amp on its servers: their
// Chat is made from their terminal (termchat.js), as is any of these whose log isn't found. A log
// that can't be read is said so in Chat, which shows what the terminal showed instead (index.js chatOf).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { claudeEdit, stepPlan } from './edits.js'

const HOME = os.homedir()
const HOME_REAL = (() => { try { return fs.realpathSync(HOME) } catch { return HOME } })()
const shortenHome = (s) => {
  for (const h of HOME_REAL !== HOME ? [HOME, HOME_REAL] : [HOME]) {
    if (s === h || s.startsWith(`${h}/`) || s.startsWith(`${h}\\`)) return `~${s.slice(h.length)}`
  }
  return s
}
const MAX = 8 * 1024 * 1024 // the end of a long log is what Chat shows
const changesOf = (edits) => edits.filter((e) => e.path).map(({ path: p, add, del }) => ({ path: p, add, del }))
const born = (f) => { try { const st = fs.statSync(f); return st.birthtimeMs || st.mtimeMs } catch { return 0 } }
const list = (dir) => { try { return fs.readdirSync(dir) } catch { return [] } }
function readLines(file) {
  const { size } = fs.statSync(file)
  const start = Math.max(0, size - MAX)
  const fd = fs.openSync(file, 'r')
  const buf = Buffer.alloc(size - start)
  fs.readSync(fd, buf, 0, buf.length, start)
  fs.closeSync(fd)
  const lines = buf.toString('utf8').split('\n')
  if (start > 0) lines.shift() // cut mid-line
  const out = []
  for (const l of lines) { if (!l) continue; try { out.push(JSON.parse(l)) } catch { /* partial */ } }
  return out
}
const firstLine = (file) => {
  try {
    const fd = fs.openSync(file, 'r')
    try {
      for (const size of [16384, 262144]) {
        const buf = Buffer.alloc(size)
        const n = fs.readSync(fd, buf, 0, size, 0)
        const nl = buf.indexOf(10, 0)
        if (nl >= 0 && nl < n) return JSON.parse(buf.toString('utf8', 0, nl))
        if (n < size) return JSON.parse(buf.toString('utf8', 0, n))
      }
      return null
    } finally { fs.closeSync(fd) }
  } catch { return null }
}
// (Antigravity CLI's retired tools named theirs AbsolutePath, TargetFile, DirectoryPath and
// SearchPath; its search and fetch, Query and Url.)
const PATH_KEYS = new Set(['Path', 'AbsolutePath', 'TargetFile', 'ScriptPath', 'file_path', 'filePath', 'path', 'dir_path', 'DirectoryPath', 'SearchPath'])
const HINT_KEYS = ['toolSummary', 'CommandLine', 'Description', 'Path', 'AbsolutePath', 'TargetFile', 'ScriptPath', 'Role', 'command', 'description', 'file_path', 'filePath', 'path', 'Query', 'Pattern', 'pattern', 'query', 'Url', 'url', 'dir_path', 'DirectoryPath', 'SearchPath']
const fileOf = (a = {}) => {
  const f = a.Path || a.AbsolutePath || a.TargetFile || a.ScriptPath || a.file_path || a.filePath || a.path || a.dir_path || ''
  return typeof f === 'string' && f ? f.split('\n')[0].slice(0, 2000) : ''
}
const hintOf = (a = {}) => {
  for (const k of HINT_KEYS) {
    if (!a[k]) continue
    const line = String(a[k]).split('\n')[0]
    if (PATH_KEYS.has(k)) {
      const shown = shortenHome(line)
      return shown.length <= 140 ? shown : `…${shown.slice(-139)}`
    }
    return line.slice(0, 140)
  }
  return ''
}
// own: the tool's own name, where name is Bridge AI's for it (Antigravity CLI's update_steps is "Plan").
const tool = (name, args, ts, edits, hint = hintOf(args), own = name) => {
  const file = fileOf(args)
  const plan = stepPlan(own, args)
  return { role: 'tool', tool: name, hint, ...(file && { file }), ...(edits?.length && { changes: changesOf(edits) }), ...(plan && { plan }), ts }
}
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => (typeof p === 'string' ? p : p?.text || '')).join('') : '').trim()

// ---------- Gemini CLI ----------
// <home>/.gemini/tmp/<project>/chats/session-<time>-<id first 8>.jsonl (session-<time>-<n>-<id first
// 8> when two start in the same minute): a metadata line, then messages; a message is written again
// as its tools finish (the last one counts, where it first was), $rewindTo drops a message and
// everything after it, and $patch changes or removes some (packages/core/src/services/
// chatRecordingService.ts, 0.72). Run in macOS's sandbox (sandbox-exec), all of it is under
// ~/.cache/.gemini instead (config/storage.ts). Older versions: one JSON file per session.
const geminiRoot = () => path.join(process.env.GEMINI_CLI_HOME || HOME, '.gemini')
const geminiRoots = () => [geminiRoot(), path.join(process.env.GEMINI_CLI_HOME || HOME, '.cache', '.gemini')]
function geminiDirs(cwd) {
  const out = []
  for (const root of geminiRoots()) {
    const tmp = path.join(root, 'tmp')
    if (!fs.existsSync(tmp)) continue
    let mapped = null
    try { mapped = JSON.parse(fs.readFileSync(path.join(root, 'projects.json'), 'utf8')).projects?.[path.resolve(cwd)] } catch { /* none */ }
    const hash = crypto.createHash('sha256').update(path.resolve(cwd)).digest('hex') // older versions
    const named = [mapped, hash].filter(Boolean).map((d) => path.join(tmp, d, 'chats'))
    out.push(...(named.some((d) => fs.existsSync(d)) ? named : list(tmp).map((d) => path.join(tmp, d, 'chats'))))
  }
  return out
}
// What Gemini CLI puts in as yours but you didn't type: the folder's context and a hook's, and a
// / command (it hides them in its own history: packages/core/src/utils/sessionUtils.ts).
const GEMINI_HIDDEN = /^(?:<session_context>|<hook_context>|\/[a-z][\w-]*(?:\s|$))/
const partsText = (c) => (Array.isArray(c) ? c.filter((p) => !p?.thought).map((p) => (typeof p === 'string' ? p : p?.text || '')).join('').trim() : textOf(c))
// (One JSON file is read whole: not one longer than this.)
export const MAX_WHOLE = 32 * 1024 * 1024
const wholeJson = (f) => { if (fs.statSync(f).size > MAX_WHOLE) throw new Error('too long'); return JSON.parse(fs.readFileSync(f, 'utf8')) }
const geminiId = (f) => (f.endsWith('.json') ? (() => { try { return wholeJson(f).sessionId } catch { return null } })() : firstLine(f)?.sessionId)
function geminiRead(file) {
  let records
  if (file.endsWith('.json')) { try { records = wholeJson(file).messages || [] } catch { return [] } } else records = readLines(file)
  const order = []
  const byId = new Map()
  for (const r of records) {
    if (r?.$rewindTo) { const i = order.indexOf(r.$rewindTo); for (const id of order.splice(i >= 0 ? i : 0)) byId.delete(id); continue }
    if (Array.isArray(r?.$set?.messages)) { order.length = 0; byId.clear(); for (const m of r.$set.messages) if (m?.id && m.type) { order.push(m.id); byId.set(m.id, m) } continue }
    const patch = r?.$patch
    if (patch && typeof patch === 'object') {
      for (const id of Array.isArray(patch.removeIds) ? patch.removeIds : []) { byId.delete(id); const i = order.indexOf(id); if (i >= 0) order.splice(i, 1) }
      const m = patch.id && byId.get(patch.id)
      if (m) {
        const next = { ...m, ...(patch.content !== undefined && { content: patch.content }) }
        if (Array.isArray(patch.toolCalls) && Array.isArray(m.toolCalls)) next.toolCalls = m.toolCalls.map((c) => ({ ...c, ...(patch.toolCalls.find((x) => x?.id && x.id === c.id) || {}) }))
        byId.set(patch.id, next)
      }
      continue
    }
    if (!r?.id || !r.type) continue
    if (!byId.has(r.id)) order.push(r.id)
    byId.set(r.id, r)
  }
  const out = []
  for (const id of order) {
    const r = byId.get(id)
    if (r.type === 'user') { const t = partsText(r.displayContent ?? r.content); if (t && !GEMINI_HIDDEN.test(t)) out.push({ role: 'user', text: t, ts: r.timestamp }) }
    else if (r.type === 'gemini') {
      const t = partsText(r.content)
      if (t) out.push({ role: 'assistant', text: t, ts: r.timestamp })
      for (const c of r.toolCalls || []) {
        const a = c.args || {}
        const ok = c.status === 'success'
        const edit = ok && (c.name === 'replace' ? claudeEdit('Edit', a) : c.name === 'write_file' ? claudeEdit('Write', a, typeof c.resultDisplay?.originalContent === 'string' ? { originalFile: c.resultDisplay.originalContent } : null) : null)
        out.push(tool(c.name, a, r.timestamp, edit ? [edit] : null))
      }
    }
  }
  return out
}
const gemini = {
  discover(cwd, since, taken) {
    const files = geminiDirs(cwd).flatMap((d) => list(d).filter((n) => /^session-.*\.jsonl?$/.test(n)).map((n) => path.join(d, n))).filter((f) => born(f) >= since - 5000).sort((a, b) => born(a) - born(b))
    for (const f of files) { const id = geminiId(f); if (id && !taken?.has(id)) return id }
    return null
  },
  locate(id, cwd) {
    for (const d of geminiDirs(cwd)) for (const n of list(d)) if (n.includes(`-${id.slice(0, 8)}.json`) && geminiId(path.join(d, n)) === id) return path.join(d, n)
    return null
  },
  read: geminiRead,
}

// ---------- Qwen Code ----------
// ~/.qwen/projects/<cwd, every non-alphanumeric a "-">/chats/<session id>.jsonl: entries linked by
// uuid and parentUuid, as Claude Code does; the conversation is the chain back from the last one
// that's part of it (not a snapshot it keeps beside: packages/core/src/utils/transcript-records.ts,
// 0.29). Entries with the same uuid are parts of one. system entries (a compression, a rewind, a
// / command) stay in the chain but aren't shown, nor user entries that aren't you (a notification,
// a scheduled run: subtype); what you typed is systemPayload.displayText where it's given.
const qwenRoot = () => path.join(process.env.QWEN_RUNTIME_DIR || process.env.QWEN_HOME || path.join(HOME, '.qwen'), 'projects')
const qwenDir = (cwd) => path.join(qwenRoot(), path.resolve(cwd).replace(/[^a-zA-Z0-9]/g, '-'), 'chats')
const QWEN_ASIDE = /^(?:session_sources_snapshot|generated_ui_state|managed_session_|session_artifact_)/
function qwenRead(file) {
  const all = readLines(file)
  const byUuid = new Map()
  for (const e of all) {
    if (!e?.uuid) continue
    const had = byUuid.get(e.uuid)
    byUuid.set(e.uuid, had && Array.isArray(had.message?.parts) && Array.isArray(e.message?.parts) ? { ...had, message: { ...had.message, parts: [...had.message.parts, ...e.message.parts] } } : had || e)
  }
  const chain = []
  const leaf = [...all].reverse().find((x) => x?.uuid && !QWEN_ASIDE.test(String(x.subtype || '')) && !QWEN_ASIDE.test(String(x.type || '')))
  for (let e = leaf && byUuid.get(leaf.uuid), n = 0; e && n < 100000; e = byUuid.get(e.parentUuid), n++) chain.push(e)
  chain.reverse()
  const failed = new Set(chain.filter((e) => e.type === 'tool_result' && e.toolCallResult && e.toolCallResult.status !== 'success').map((e) => e.toolCallResult.callId))
  const out = []
  for (const e of chain) {
    const parts = e.message?.parts || []
    if (e.type === 'user') { if (e.subtype) continue; const typed = e.systemPayload?.displayText; const t = typeof typed === 'string' && typed.trim() ? typed.trim() : textOf(parts.filter((p) => !/^<qwen:/.test(String(p?.text || '')))); if (t) out.push({ role: 'user', text: t, ts: e.timestamp }) }
    else if (e.type === 'assistant') {
      const t = parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('').trim()
      if (t) out.push({ role: 'assistant', text: t, ts: e.timestamp })
      for (const p of parts) {
        const c = p.functionCall
        if (!c?.name) continue
        const a = c.args || {}
        const edit = !failed.has(c.id) && (c.name === 'edit' ? claudeEdit('Edit', a) : c.name === 'write_file' ? claudeEdit('Write', a) : null)
        out.push(tool(c.name, a, e.timestamp, edit ? [edit] : null))
      }
    }
  }
  return out
}
const qwen = {
  discover(cwd, since, taken) {
    const d = qwenDir(cwd)
    const f = list(d).filter((n) => n.endsWith('.jsonl') && !taken?.has(path.basename(n, '.jsonl'))).map((n) => path.join(d, n)).filter((x) => born(x) >= since - 5000).sort((a, b) => born(a) - born(b))[0]
    return f ? path.basename(f, '.jsonl') : null
  },
  locate(id, cwd) { const f = path.join(qwenDir(cwd), `${id}.jsonl`); return fs.existsSync(f) ? f : null },
  read: qwenRead,
}

// ---------- GitHub Copilot CLI ----------
// ~/.copilot/session-state/<id>/events.jsonl: { id, type, data, timestamp } events; the first says
// where it started (session.start, data.context.cwd). A long one is rotated (1.0.106): the older
// events move to another file, and this one starts again with a link to it (session.journal_link)
// and the earlier events it keeps, again (checkpoint), so each event counts once, by its id. A reply
// can come in parts (chunkIndex); a subagent's events say whose (agentId) and aren't shown.
const copilotDir = () => path.join(process.env.COPILOT_HOME || path.join(HOME, '.copilot'), 'session-state')
function copilotRead(file) {
  const seen = new Set()
  const events = readLines(file).filter((e) => !e?.id || (!seen.has(e.id) && seen.add(e.id)))
  const failed = new Set(events.filter((e) => e.type === 'tool.execution_complete' && e.data?.success === false).map((e) => e.data.toolCallId))
  const out = []
  for (const e of events) {
    const d = e.data || {}
    if (e.agentId || d.agentId) continue
    if (e.type === 'user.message') { const t = String(d.content || '').trim(); if (t) out.push({ role: 'user', text: t, ts: e.timestamp }) }
    else if (e.type === 'assistant.message') {
      const t = String(d.content || '').trim()
      const last = out.at(-1)
      if (t && Number(d.chunkIndex) > 0 && last?.role === 'assistant') last.text += String(d.content || '')
      else if (t) out.push({ role: 'assistant', text: t, ts: e.timestamp })
      for (const c of d.toolRequests || []) {
        const a = c.arguments && typeof c.arguments === 'object' ? c.arguments : {}
        const ok = !failed.has(c.toolCallId)
        const edit = ok && (c.name === 'edit' || (c.name === 'str_replace_editor' && a.command === 'str_replace')
          ? claudeEdit('Edit', { file_path: a.path, old_string: a.old_str, new_string: a.new_str })
          : c.name === 'create' || (c.name === 'str_replace_editor' && a.command === 'create') ? claudeEdit('Write', { file_path: a.path, content: a.file_text }) : null)
        out.push(tool(c.name, a, e.timestamp, edit ? [edit] : null))
      }
    }
  }
  return out
}
const copilot = {
  discover(cwd, since, taken) {
    const root = copilotDir()
    const found = list(root).map((id) => ({ id, f: path.join(root, id, 'events.jsonl') })).filter((x) => born(x.f) >= since - 5000).sort((a, b) => born(a.f) - born(b.f))
    for (const x of found) {
      const first = firstLine(x.f)
      if (first?.type && first.type !== 'session.start') continue // a log it rotated: not a new one
      const where = first?.data?.context?.cwd
      const id = first?.data?.sessionId || x.id
      if ((!where || path.resolve(where) === path.resolve(cwd)) && !taken?.has(id)) return id
    }
    return null
  },
  locate(id) { const f = path.join(copilotDir(), id, 'events.jsonl'); return /^[\w-]{8,64}$/.test(id) && fs.existsSync(f) ? f : null },
  read: copilotRead,
}

// ---------- Cursor Agent ----------
// ~/.cursor/projects/<cwd as a slug>/agent-transcripts/<chat id>/<chat id>.jsonl: { role, message }
// lines, with no times or tool results (so its edits show as calls, without counts).
const cursorRoot = () => path.join(process.env.CURSOR_DATA_DIR || path.join(HOME, '.cursor'), 'projects')
const cursorDir = (cwd) => path.join(cursorRoot(), path.resolve(cwd).replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, ''), 'agent-transcripts')
function cursorRead(file) {
  const out = []
  for (const e of readLines(file)) {
    const content = e.message?.content
    if (e.role === 'user') { const t = textOf(content).replace(/<\/?user_query>/g, '').trim(); if (t) out.push({ role: 'user', text: t }) }
    else if (e.role === 'assistant') {
      const blocks = Array.isArray(content) ? content : [{ type: 'text', text: textOf(content) }]
      const t = blocks.filter((b) => b.type === 'text').map((b) => b.text || '').join('').trim()
      if (t) out.push({ role: 'assistant', text: t })
      for (const b of blocks) if (b.type === 'tool_use' && b.name) out.push(tool(b.name, b.input || {}, undefined, null))
    }
  }
  return out
}
const cursor = {
  discover(cwd, since, taken) {
    const d = cursorDir(cwd)
    const x = list(d).filter((id) => !taken?.has(id)).map((id) => ({ id, f: path.join(d, id, `${id}.jsonl`) })).filter((y) => born(y.f) >= since - 5000).sort((a, b) => born(a.f) - born(b.f))[0]
    return x?.id || null
  },
  locate(id, cwd) { const f = path.join(cursorDir(cwd), id, `${id}.jsonl`); return /^[\w-]{8,64}$/.test(id) && fs.existsSync(f) ? f : null },
  read: cursorRead,
}

// ---------- Antigravity CLI ----------
// ~/.gemini/antigravity-cli/brain/<id>/.system_generated/logs/transcript_full.jsonl (or compact
// transcript.jsonl): step-ordered JSONL with USER_INPUT (<USER_REQUEST>...</USER_REQUEST>),
// PLANNER_RESPONSE (content, its thinking beside it, tool_calls, model, input_tokens/output_tokens/
// cache_read_tokens), GENERIC (tool outputs), SYSTEM_MESSAGE and CHECKPOINT (compaction summaries)
// (antigravity.google/docs/hooks; captures in its issues 1796, 2415, 2615). Shown as Claude Code's
// log is: its thinking left out, its steps by plain names (Read, Edit, Command…) rather than its
// tools' own (read_file, edit_file, run_command…), and a reply cut where the model went on to
// write your next message itself, wrappers and all (issue 2406), which isn't yours or its reply.
// Its tools, current and retired (docs/hooks; changelog 1.1.12, 1.2.7, 1.5.16), each as a step's name
// (its commands "Bash", as its own terminal names them: "● Bash(npm test)", issues 1257 and 1492).
const AGY_TOOLS = {
  read_file: 'Read', view_file: 'Read', view_file_outline: 'Read', view_code_item: 'Read', read_resource: 'Read',
  write_file: 'Write', write_to_file: 'Write', edit_file: 'Edit', replace_file_content: 'Edit', multi_replace_file_content: 'Edit',
  run_command: 'Bash', command_status: 'Bash', send_command_input: 'Bash', manage_task: 'Task',
  grep_search: 'Search', codebase_search: 'Search', find_by_name: 'Find', list_dir: 'List', list_resources: 'List',
  search_web: 'Web search', read_url_content: 'Fetch', call_mcp_tool: 'MCP',
  invoke_subagent: 'Subagent', define_subagent: 'Subagent', send_message: 'Subagent', manage_subagents: 'Subagent',
  update_steps: 'Plan', ask_question: 'Question', generate_image: 'Image', schedule: 'Schedule',
}
// One it doesn't name: its own name in words ("browser_click": "Browser click"; an MCP server's
// tool, mcp_<server>_<tool>, under MCP).
const agyToolName = (n) => {
  const s = String(n || '')
  if (AGY_TOOLS[s]) return AGY_TOOLS[s]
  if (/^mcp_/.test(s)) return 'MCP'
  const w = s.replace(/[_-]+/g, ' ').trim()
  return w ? w[0].toUpperCase() + w.slice(1) : 'Step'
}
// What a step was about, where its own words aren't among the usual hints: a question it asked,
// the subagent it started (its role), an MCP tool's server and name.
function agyHint(name, a) {
  if (name === 'ask_question' && Array.isArray(a.questions) && a.questions[0]?.question) return String(a.questions[0].question).split('\n')[0].slice(0, 140)
  if (name === 'invoke_subagent' && Array.isArray(a.Subagents) && a.Subagents.length) return a.Subagents.map((x) => x?.Role || x?.TypeName).filter(Boolean).join(', ').slice(0, 140)
  if (name === 'call_mcp_tool' && a.ServerName) return `${a.ServerName} ${a.ToolName || ''}`.trim().slice(0, 140)
  if (/^mcp_/.test(String(name)) && !hintOf(a)) return String(name).slice(4).replace(/_/g, ' ').slice(0, 140)
  if (name === 'update_steps' && Array.isArray(a.steps)) { const d = a.steps.filter((x) => x?.status === 'done').length; return `${d} of ${a.steps.length} done` }
  return hintOf(a)
}
// Its reply, and where it went on to write a turn of yours itself (issues 1796, 2406): the role's
// line the model wrote ("user", "USER_REQUEST", "ユーザー"), then one of the tags it wraps yours in or
// its own notice's opening ("The following is a <SYSTEM_MESSAGE>"). Only both together: a reply
// that talks about those tags is a reply. { reply, asYou }: what it said, and what it wrote as you.
const AGY_WRAPPER = /(?:^|\n)[ \t]*(?:user|User|USER|USER_REQUEST|model|ユーザー)[ \t]*\n[ \t]*(?:<USER_REQUEST>|<ADDITIONAL_METADATA>|<USER_SETTINGS_CHANGE>|<SYSTEM_MESSAGE>|The following is a <SYSTEM_MESSAGE>)/
function agyReply(c) {
  const t = textOf(c)
  const m = AGY_WRAPPER.exec(t)
  return m ? { reply: t.slice(0, m.index).trim(), asYou: t.slice(m.index).trim() } : { reply: t.trim(), asYou: '' }
}
const agyRoot = () => path.join(process.env.AGY_HOME || path.join(os.homedir(), '.gemini', 'antigravity-cli'), 'brain')
function agyFile(id) {
  if (!/^[\w-]{8,64}$/.test(String(id || ''))) return null
  const dir = path.join(agyRoot(), id, '.system_generated', 'logs')
  for (const n of ['transcript_full.jsonl', 'transcript.jsonl']) {
    const f = path.join(dir, n)
    if (fs.existsSync(f)) return f
  }
  return null
}
// A text without one tag's parts, each from its opening to the next closing. (Looked for, not matched:
// a message of openings with no closing would hold everything up.)
function without(s, tag) {
  const [open, close] = [`<${tag}>`, `</${tag}>`]
  const out = []
  let at = 0
  for (;;) {
    const a = s.indexOf(open, at)
    const b = a < 0 ? -1 : s.indexOf(close, a + open.length)
    if (b < 0) break
    out.push(s.slice(at, a))
    at = b + close.length
  }
  return out.length ? out.join('') + s.slice(at) : s
}
export function agyUserText(raw) {
  const s = String(raw || '')
  const a = s.indexOf('<USER_REQUEST>')
  const b = a >= 0 ? s.lastIndexOf('</USER_REQUEST>') : -1
  if (a >= 0 && b > a) return s.slice(a + 14, b).trim()
  return without(without(s, 'ADDITIONAL_METADATA'), 'USER_SETTINGS_CHANGE').trim()
}
// A tool's arguments, each as itself: 1.5 writes each one JSON-encoded in either file ("Path":
// "\"/a/b.js\"", "Edits": "[…]"; its issue 2473), older ones and 1.6 only in the compact one. A string
// is one when it's quoted, in a call that has none written as it is (a path isn't quoted then): a line
// an edit changes can be in quotes itself, and keeps them. A list or an object is one only for the
// arguments that hold one (a file's Content that is JSON stays the text it is).
const AGY_LISTS = new Set(['Edits', 'Subagents', 'questions', 'steps', 'Arguments', 'ArtifactMetadata', 'options', 'ConversationIds', 'ImagePaths'])
function agyArgs(raw) {
  if (!raw || typeof raw !== 'object') return {}
  const out = {}
  const asIs = Object.values(raw).some((v) => typeof v === 'string' && !/^(?:["[{]|-?\d|(?:true|false|null)$)/.test(v))
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' && ((!asIs && v.length > 1 && v.startsWith('"') && v.endsWith('"')) || (AGY_LISTS.has(k) && /^[[{]/.test(v) && /[\]}]$/.test(v)))) {
      try { out[k] = JSON.parse(v); continue } catch { /* keep string */ }
    }
    out[k] = v
  }
  return out
}
function agyEdit(name, a) {
  const p = a.Path || a.file_path || a.path
  if (!p) return null
  if (name === 'write_file') return claudeEdit('Write', { file_path: p, content: a.Content ?? a.content ?? '' })
  if (name === 'edit_file') {
    if (Array.isArray(a.Edits) && a.Edits.length) {
      return claudeEdit('MultiEdit', { file_path: p, edits: a.Edits.map((x) => ({ old_string: x.Target ?? '', new_string: x.Replacement ?? '' })) })
    }
    return claudeEdit('Edit', { file_path: p, old_string: a.Target ?? '', new_string: a.Replacement ?? '' })
  }
  return null
}
const agyFailed = (r) => r && r.type === 'GENERIC' && (r.status === 'ERROR' || r.status === 'FAILED' || r.status === 'CANCELED')
// Each step once, as it was last written: a step written again (the same step_index, type and time)
// is the same step. Two different ones with the same step_index (its issue 2406: a timer's turn and
// yours running side by side) are both kept, the second as step~1.
function agySteps(file) {
  const all = readLines(file)
  const at = new Map() // step_index -> [{ pos, type, created, n }]
  const out = []
  for (const e of all) {
    const k = e && typeof e === 'object' && Number.isInteger(e.step_index) ? e.step_index : null
    if (k == null) { out.push(e); continue }
    const seen = at.get(k) || []
    const same = seen.find((x) => x.type === e.type && x.created === e.created_at)
    if (same) { out[same.pos] = same.n ? { ...e, _n: same.n } : e; continue }
    const n = seen.length
    seen.push({ pos: out.length, type: e.type, created: e.created_at, n })
    at.set(k, seen)
    out.push(n ? { ...e, _n: n } : e)
  }
  return out
}
const agyStep = (e, i) => `${e.step_index ?? i}${e._n ? `~${e._n}` : ''}`
// Whether a tool call ran: in a reply that was thrown away (with an error), only one with its output
// after it did.
const agyRan = (entries, i, j) => !entries[i].error || entries[i + 1 + j]?.type === 'GENERIC'
function agyRead(file) {
  const entries = agySteps(file)
  const out = []
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]
    if (!e || typeof e !== 'object') continue
    const step = agyStep(e, i)
    const ts = e.created_at
    let k = 0
    const add = (m) => out.push({ ...m, id: `${step}:${k++}` })
    if (e.type === 'USER_INPUT' || (e.source === 'USER_EXPLICIT' && !e.type)) {
      if (e.source && e.source !== 'USER_EXPLICIT') continue
      const t = agyUserText(e.content)
      if (t) add({ role: 'user', text: t, ts })
    } else if (e.type === 'PLANNER_RESPONSE') {
      const { reply, asYou } = agyReply(e.content)
      if (e.error) {
        // A reply it threw away and asked for again (a reply that ran on to its output limit, issue
        // 2415): said so, with its error, and what it wrote folded under it.
        const wrote = textOf(e.content)
        add({ role: 'event', status: 'failed', text: `Antigravity threw a reply away: ${String(e.error).split('\n')[0].slice(0, 200)}`, ...(wrote && { summary: wrote.slice(0, 4000) }), ts })
      } else {
        if (reply) add({ role: 'assistant', text: reply, ts })
        // What it wrote as you: never your message, never hidden, folded.
        if (asYou) add({ role: 'event', status: '', text: 'Antigravity wrote a reply as you here; it was not from you', summary: asYou.slice(0, 40000), ts })
      }
      const calls = Array.isArray(e.tool_calls) ? e.tool_calls : []
      for (let j = 0; j < calls.length; j++) {
        const c = calls[j]
        if (!c?.name || !agyRan(entries, i, j)) continue
        const a = agyArgs(c.args)
        const edit = !agyFailed(entries[i + 1 + j]) ? agyEdit(c.name, a) : null
        const m = tool(agyToolName(c.name), a, ts, edit ? [edit] : null, agyHint(c.name, a), c.name)
        if (edit) m.call = `agy_${step}_${j}`
        add(m)
      }
    } else if (e.type === 'CHECKPOINT' && e.content) {
      const summary = textOf(e.content)
      if (summary) add({ role: 'event', status: 'completed', text: 'Earlier conversation summarized', summary: summary.slice(0, 40000), ts })
    }
  }
  return out
}
function agyDiffs(file, ids) {
  const want = new Set(ids)
  const entries = agySteps(file)
  const byId = new Map()
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]
    if (e?.type !== 'PLANNER_RESPONSE' || !Array.isArray(e.tool_calls)) continue
    const step = agyStep(e, i)
    for (let j = 0; j < e.tool_calls.length; j++) {
      const cid = `agy_${step}_${j}`
      if (!want.has(cid) || !agyRan(entries, i, j)) continue
      const c = e.tool_calls[j]
      if (agyFailed(entries[i + 1 + j])) continue
      const edit = agyEdit(c?.name, agyArgs(c?.args))
      if (edit?.path) byId.set(cid, edit)
    }
  }
  return ids.map((id) => byId.get(id)).filter(Boolean)
}
// A first message as words to compare: its spaces made one.
const sameWords = (s) => String(s || '').replace(/\s+/g, ' ').trim()
const agy = {
  // Its conversations are all in one folder, whatever folder it runs in, and its first message
  // doesn't say which folder that is, so two started moments apart could each be given the
  // other's. said: the first message this one was started with; others: those the others still
  // looking for theirs were started with. One begun with this one's message comes first, and one
  // begun with another's is left for that one.
  discover(cwd, since, taken, { said = '', others = [] } = {}) {
    const root = agyRoot()
    const home = os.homedir()
    const resolved = cwd ? path.resolve(cwd) : ''
    const tilde = resolved && resolved.startsWith(home + path.sep) ? `~${resolved.slice(home.length)}` : ''
    const mine = sameWords(said)
    const theirs = new Set(others.map(sameWords).filter((x) => x && x !== mine))
    const found = []
    for (const id of list(root)) {
      if (!/^[\w-]{8,64}$/.test(id) || taken?.has(id)) continue
      const f = agyFile(id)
      if (!f) continue
      const first = firstLine(f)
      if (first?.type && first.type !== 'USER_INPUT') continue
      if (first?.source && first.source !== 'USER_EXPLICIT') continue
      const at = Date.parse(first?.created_at || '') || born(f)
      if (at < since - 5000) continue
      const txt = String(first?.content || '')
      const words = sameWords(agyUserText(txt))
      if (theirs.has(words)) continue
      const matchCwd = !!(resolved && (txt.includes(resolved) || (tilde && txt.includes(tilde))))
      found.push({ id, at, matchCwd, matchSaid: !!mine && words === mine })
    }
    found.sort((a, b) => (Number(b.matchCwd) - Number(a.matchCwd)) || (Number(b.matchSaid) - Number(a.matchSaid)) || (a.at - b.at))
    return found[0]?.id || null
  },
  locate(id) { return agyFile(id) },
  read: agyRead,
  diffs: agyDiffs,
}

// Antigravity CLI's conversations written to since then (ms), for agychat.js.
export function agySince(since) {
  const root = agyRoot()
  return list(root).filter((id) => { if (!/^[\w-]{8,64}$/.test(id)) return false; const f = agyFile(id); try { return !!f && fs.statSync(f).mtimeMs >= since } catch { return false } })
}

// ---------- Grok Build ----------
// ~/.grok/sessions/<folder>/<id>/updates.jsonl (or under GROK_HOME): { timestamp (seconds), method,
// params: { update } } lines, an older version's without the envelope. <folder> is the folder's path,
// URL-encoded, or for a very long one a short name with the path in a .cwd file in it (its user guide,
// 17-sessions; its source, xai-grok-shell/src/session/storage and xai-grok-config/src/paths.rs). What
// you said comes in pieces, those of one message with the same promptIndex; once a log has that, a
// piece without it isn't yours, nor one marked hostTurn. A reply comes in pieces too; a tool's call,
// then its updates; and a rewind (rewind_marker) takes the conversation back to before a message, by its
// number from 0.
const grokRoot = () => path.join(process.env.GROK_HOME || path.join(HOME, '.grok'), 'sessions')
const grokName = (cwd) => encodeURIComponent(cwd).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
// The folder one of its folders of conversations is for, or null.
export function grokFolder(name) {
  try { return fs.readFileSync(path.join(grokRoot(), name, '.cwd'), 'utf8').trim() || null } catch { /* a short one: its name says it */ }
  try { const p = decodeURIComponent(name); return path.isAbsolute(p) ? p : null } catch { return null }
}
function grokDirs(cwd) {
  const at = path.resolve(cwd)
  const all = [...new Set([at, (() => { try { return fs.realpathSync(at) } catch { return at } })()])]
  const named = all.map((p) => path.join(grokRoot(), grokName(p))).filter((d) => fs.existsSync(d))
  return named.length ? named : list(grokRoot()).filter((n) => /-[0-9a-f]{16}$/.test(n) && all.includes(grokFolder(n))).map((n) => path.join(grokRoot(), n))
}
// What began one, as the summary.json beside its log says (session_kind; null: you did): its subagents'
// ('subagent…') are kept beside yours, and so are one-off runs' ('headless', grok -p).
export function grokBegan(file) {
  try { const k = JSON.parse(fs.readFileSync(path.join(path.dirname(file), 'summary.json'), 'utf8')).session_kind; return typeof k === 'string' ? k : null } catch { return null }
}
const theirs = (file) => /^(?:subagent|headless)/.test(grokBegan(file) || '')
const GROK_ID = /^[\w-]{8,64}$/
const GROK_TOOLS = { read: 'Read', edit: 'Edit', delete: 'Delete', move: 'Move', search: 'Search', execute: 'Bash', fetch: 'WebFetch' }
// What a copy of a conversation, or a subagent, is given in your words' place.
const GROK_CONTEXT = /<(fork-context|resume-context)>[\s\S]*?<\/\1>\s*/g
// A tool's call with what its updates have said since (calls: its id -> it). The call, when it's a new one.
function grokCall(calls, u) {
  const was = calls.get(u.toolCallId)
  if (!was && u.sessionUpdate === 'tool_call_update') return null
  const call = was || { id: u.toolCallId }
  for (const k of ['title', 'kind', 'status', 'content', 'rawInput', 'locations']) if (u[k] != null) call[k] = u[k]
  if (!was) calls.set(u.toolCallId, call)
  return was ? null : call
}
function grokRead(file) {
  const out = []
  const begins = new Map() // a message's number -> where it is in out
  const calls = new Map()
  let run = null // what's being said in pieces: { who, n }
  let numbered = false
  for (const e of readLines(file)) {
    const p = e?.params || e
    const u = p?.update
    if (!u) continue
    const ts = Number(e.timestamp) > 0 ? new Date(Number(e.timestamp) * 1000).toISOString() : undefined
    const words = u.content?.type === 'text' ? String(u.content.text || '') : ''
    if (u.sessionUpdate === 'user_message_chunk') {
      const about = (k) => u._meta?.[k] ?? p._meta?.[k]
      const n = Number.isInteger(about('promptIndex')) ? about('promptIndex') : null
      if (n != null) numbered = true
      if (about('hostTurn') || (numbered && n == null)) { run = null; continue }
      if (run?.who === 'user' && run.n === n) { out.at(-1).text += words; continue }
      run = { who: 'user', n }
      begins.set(n ?? begins.size, out.length)
      out.push({ role: 'user', text: words, ts })
    } else if (u.sessionUpdate === 'agent_message_chunk') {
      if (run?.who === 'assistant') { out.at(-1).text += words; continue }
      run = { who: 'assistant' }
      out.push({ role: 'assistant', text: words, ts })
    } else if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') {
      const call = grokCall(calls, u)
      if (!call) continue
      run = null
      out.push({ call, ts })
    } else if (u.sessionUpdate === 'plan' && Array.isArray(u.entries)) {
      run = null
      out.push({ plan: u.entries, ts })
    } else if (u.sessionUpdate === 'rewind_marker' && Number.isInteger(u.target_prompt_index)) {
      run = null
      // (Rewound to one before the part of a long log that's read: nothing of that part is left.)
      out.length = Math.min(out.length, begins.get(u.target_prompt_index) ?? 0)
      for (const [n, i] of begins) if (i >= out.length) begins.delete(n)
    }
  }
  return out.map((m) => {
    if (m.call) return grokTool(m.call, m.ts)
    if (m.plan) return tool('Plan', { todos: m.plan }, m.ts, null, '', 'TodoWrite')
    const text = (m.role === 'user' ? m.text.replace(GROK_CONTEXT, '') : m.text).trim()
    return text ? { ...m, text } : null
  }).filter(Boolean)
}
const grokEdits = (c) => (c.status === 'failed' || !Array.isArray(c.content) ? [] : c.content.filter((x) => x?.type === 'diff' && x.path)
  .map((x) => (x.oldText == null ? claudeEdit('Write', { file_path: x.path, content: String(x.newText ?? '') }) : claudeEdit('Edit', { file_path: x.path, old_string: String(x.oldText), new_string: String(x.newText ?? '') }))))
function grokTool(c, ts) {
  const input = c.rawInput && typeof c.rawInput === 'object' && !Array.isArray(c.rawInput) ? c.rawInput : {}
  const file = !fileOf(input) && c.locations?.[0]?.path
  const args = file ? { ...input, path: String(file) } : input
  const title = String(c.title || '').split('\n')[0].slice(0, 140)
  const edits = grokEdits(c)
  const m = tool(GROK_TOOLS[c.kind] || title || 'Tool', args, ts, edits, hintOf(args) || (GROK_TOOLS[c.kind] ? title : ''))
  return edits.length ? { ...m, call: String(c.id) } : m
}
// The diffs of its edit calls, by their ids.
function grokDiffs(file, ids) {
  const calls = new Map()
  for (const e of readLines(file)) {
    const u = (e?.params || e)?.update
    if (u?.sessionUpdate === 'tool_call' || u?.sessionUpdate === 'tool_call_update') grokCall(calls, u)
  }
  return ids.flatMap((id) => (calls.has(id) ? grokEdits(calls.get(id)) : []))
}
const grok = {
  discover(cwd, since, taken) {
    const found = grokDirs(cwd).flatMap((d) => list(d).filter((id) => GROK_ID.test(id) && !taken?.has(id)).map((id) => ({ id, file: path.join(d, id, 'updates.jsonl') })).map((x) => ({ ...x, at: born(x.file) })))
    return found.filter((x) => x.at >= since - 5000 && !theirs(x.file)).sort((a, b) => a.at - b.at)[0]?.id || null
  },
  // (By its id wherever it is when it isn't in its folder's: a conversation's id is its own.)
  locate(id, cwd) {
    if (!GROK_ID.test(id)) return null
    for (const d of cwd ? grokDirs(cwd) : []) { const f = path.join(d, id, 'updates.jsonl'); if (fs.existsSync(f)) return f }
    for (const n of list(grokRoot())) { const f = path.join(grokRoot(), n, id, 'updates.jsonl'); if (fs.existsSync(f)) return f }
    return null
  },
  read: grokRead,
  diffs: grokDiffs,
}

export const OTHER = { gemini, agy, qwen, copilot, cursor, grok }
// Where each keeps its logs, every folder's together (agenttokens.js reads the tokens in them):
// Gemini CLI's tmp/<project>/chats, Antigravity CLI's brain/<id>/.system_generated/logs, Qwen
// Code's projects/<folder>/chats, Copilot CLI's session-state/<id>, Cursor Agent's
// projects/<folder>/agent-transcripts/<id>, Grok Build's sessions/<folder>/<id>.
export const ROOTS = { gemini: () => path.join(geminiRoot(), 'tmp'), agy: agyRoot, qwen: qwenRoot, copilot: copilotDir, cursor: cursorRoot, grok: grokRoot }
// Gemini CLI's, wherever it kept them (in macOS's sandbox, under ~/.cache), and the folder each of its
// projects is, as its own list says: [{ tmp, folders: { name: folder } }].
export const geminiPlaces = () => geminiRoots().map((root) => {
  const folders = {}
  try { for (const [dir, name] of Object.entries(JSON.parse(fs.readFileSync(path.join(root, 'projects.json'), 'utf8')).projects || {})) folders[String(name)] = dir } catch { /* none */ }
  return { tmp: path.join(root, 'tmp'), folders }
})
