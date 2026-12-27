// Conversations written as each CLI writes them, for the tests that find threads (find.mjs,
// find-devices.mjs, find-ui.mjs). Everything goes in the kit's own home and data folder.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export const uuid = () => crypto.randomUUID()
const put = (file, body, at) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, body)
  if (at) fs.utimesSync(file, new Date(at), new Date(at))
  return file
}
const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n'
const slug = (p) => p.replace(/[^a-zA-Z0-9]/g, '-')
const DAY = 86400000
export const daysAgo = (n) => Date.now() - n * DAY

// say: [['user' | 'assistant', text], …], each a second after the last, ending at `at`.
export function writeLog(kit, kind, { id = uuid(), cwd, say, at = Date.now(), branch, more = {} }) {
  const ts = (i) => new Date(at - (say.length - i) * 1000).toISOString()
  const h = kit.home
  const codex = (meta) => [{ timestamp: ts(0), type: 'session_meta', payload: { id, cwd, ...meta } }, ...say.map(([role, text], i) => ({ timestamp: ts(i + 1), type: 'response_item', payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] } }))]
  let file
  if (kind === 'claude') file = put(path.join(h, '.claude', 'projects', slug(cwd), `${id}.jsonl`), jsonl(say.map(([role, text], i) => ({ type: role, message: { role, content: role === 'user' ? text : [{ type: 'text', text }] }, uuid: `${id}-${i}`, timestamp: ts(i + 1), cwd, sessionId: id, ...(branch ? { gitBranch: branch } : {}), ...more }))), at)
  if (kind === 'codex') { const d = new Date(at).toISOString(); file = put(path.join(h, '.codex', 'sessions', d.slice(0, 4), d.slice(5, 7), d.slice(8, 10), `rollout-${d.slice(0, 19).replace(/:/g, '-')}-${id}.jsonl`), jsonl(codex({ ...(branch ? { git: { branch } } : {}), ...more })), at) }
  if (kind === 'chat') file = put(path.join(kit.data, 'chat-logs', `${id}.jsonl`), jsonl(codex(more)), at)
  if (kind === 'gemini') {
    const name = path.basename(cwd)
    const list = path.join(h, '.gemini', 'projects.json')
    let had = {}
    try { had = JSON.parse(fs.readFileSync(list, 'utf8')).projects } catch { /* the first */ }
    put(list, JSON.stringify({ projects: { ...had, [cwd]: name } }))
    file = put(path.join(h, '.gemini', 'tmp', name, 'chats', `session-2026-01-02T03-04-${id.slice(0, 8)}.jsonl`), jsonl([{ sessionId: id, projectHash: 'x', startTime: ts(0) }, ...say.map(([role, text], i) => ({ id: `m${i}`, timestamp: ts(i + 1), type: role === 'user' ? 'user' : 'gemini', content: text }))]), at)
  }
  if (kind === 'agy') file = put(path.join(h, '.gemini', 'antigravity-cli', 'brain', id, '.system_generated', 'logs', 'transcript.jsonl'), jsonl(say.map(([role, text], i) => ({ step_index: i, source: role === 'user' ? 'USER_EXPLICIT' : 'MODEL', type: role === 'user' ? 'USER_INPUT' : 'PLANNER_RESPONSE', status: 'DONE', created_at: ts(i + 1), content: role === 'user' ? `<USER_REQUEST>\n${text}\n</USER_REQUEST>` : text }))), at)
  if (kind === 'qwen') file = put(path.join(h, '.qwen', 'projects', slug(cwd), 'chats', `${id}.jsonl`), jsonl(say.map(([role, text], i) => ({ uuid: `u${i}`, parentUuid: i ? `u${i - 1}` : null, sessionId: id, timestamp: ts(i + 1), type: role, cwd, message: { role: role === 'user' ? 'user' : 'model', parts: [{ text }] } }))), at)
  if (kind === 'copilot') file = put(path.join(h, '.copilot', 'session-state', id, 'events.jsonl'), jsonl([{ type: 'session.start', timestamp: ts(0), data: { sessionId: id, context: { cwd, branch } } }, ...say.map(([role, text], i) => ({ type: `${role}.message`, timestamp: ts(i + 1), data: { content: text } }))]), at)
  if (kind === 'cursor') file = put(path.join(h, '.cursor', 'projects', cwd.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, ''), 'agent-transcripts', id, `${id}.jsonl`), jsonl(say.map(([role, text]) => ({ role, message: { content: [{ type: 'text', text: role === 'user' ? `<user_query>\n${text}\n</user_query>` : text }] } }))), at)
  if (kind === 'grok') {
    file = path.join(h, '.grok', 'sessions', encodeURIComponent(cwd), id, 'updates.jsonl')
    put(path.join(path.dirname(file), 'summary.json'), JSON.stringify({ info: { id, cwd }, session_summary: '', ...more }))
    put(file, jsonl(say.map(([role, text], i) => ({ timestamp: Math.floor((at - (say.length - i - 1) * 1000) / 1000), method: 'session/update', params: { sessionId: id, update: { sessionUpdate: `${role === 'user' ? 'user' : 'agent'}_message_chunk`, content: { type: 'text', text }, ...(role === 'user' ? { _meta: { promptIndex: i } } : {}) } } }))), at)
  }
  return { id, file, cwd, kind }
}
// The agents you closed, as archive.js keeps them, the latest first.
export function writeArchive(kit, list) {
  put(path.join(kit.data, 'archive.json'), JSON.stringify(list.map((x) => ({ id: crypto.randomBytes(5).toString('hex'), preview: '', oldPaneId: null, closedAt: new Date(x.at || Date.now()).toISOString(), ...x })), null, 2))
}
