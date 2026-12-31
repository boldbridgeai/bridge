// What a Claude session has going on beside the conversation, read from Claude's own logs.
// - Subagents (the Agent tool):
//     <project>/<session>/subagents/agent-<id>.jsonl      their full transcript
//     <project>/<session>/subagents/agent-<id>.meta.json  description, type, the tool call that started it
//   A background one ends with a <task-notification> in the main transcript naming its tool call; a
//   foreground one with that call's tool_result.
// - Shells left running (Bash with run_in_background) and monitors (Monitor), the session's own and
//   its subagents' (each in its own transcript): the call, its result (the task id, and the file a
//   shell's output goes to), and a <task-notification> when a shell ends or a monitor has news. A
//   monitor says nothing when it stops, so the terminal's own footer ("4 shells, 2 monitors", its
//   subagents' included), when it's on screen, settles which are still running.
// A transcript can pass 500 MB, so it's read in pieces (logread.js): all of it the first time, then
// only what's been added.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readAdded, readSlice, tailLines } from './logread.js'

const RECENT_MS = 3 * 3600 * 1000 // finished ones stay listed this long
const MAX = 12
const scans = new Map() // transcript -> what's been read of it (see scan)
const counts = new Map() // subagent file -> { offset, carry, n }
const briefs = new Map() // subagent file -> { text, ts }
const recents = new Map() // subagent file -> { size, steps }

const firstLine = (s) => String(s || '').split('\n')[0].slice(0, 160)

// --- Reading a transcript ------------------------------------------------------------------

const NOTE = /<task-notification>([\s\S]*?)<\/task-notification>/g
const RESULT = /"tool_use_id":"(toolu_\w+)","type":"tool_result","content":\[\{"type":"text","text":"(.{0,40})/g
const CALLS = /"name":"(?:Bash|Monitor|TaskStop)"|"backgroundTaskId"|"timeoutMs"/

// A notice the session was sent: as its own message, or queued while it was busy. (The same text
// also turns up inside the requests it logs, and in tool output that quotes it; those are skipped.)
function noticeText(e) {
  if (e.type === 'attachment') return typeof e.attachment?.prompt === 'string' ? e.attachment.prompt : ''
  if (e.type !== 'user') return ''
  const c = e.message?.content
  return typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b.type === 'text').map((b) => b.text).join('\n') : ''
}

// A subagent whose own turn is over while work it started still runs (Claude Code 2.1.311 and
// later) is said as "completed" too, and goes on once that work reports: still at work, not done.
const WAITING = /is waiting on its own background work|stopped with background work of its own still running/

function notices(c, text, ts) {
  for (let m; (m = NOTE.exec(text));) {
    const b = m[1]
    const id = /<task-id>(\w+)<\/task-id>/.exec(b)?.[1]
    if (!id) continue
    const use = /<tool-use-id>(\w+)<\/tool-use-id>/.exec(b)?.[1]
    const status = /<status>(\w+)<\/status>/.exec(b)?.[1]
    const keys = [id, use || c.uses.get(id)].filter(Boolean)
    if (use) c.uses.set(id, use)
    if (status && WAITING.test(b)) for (const k of keys) { c.ends.delete(k); c.waiting.add(k) }
    else if (status) for (const k of keys) { c.ends.set(k, status); c.endAt.set(k, Date.parse(ts) || 0); c.waiting.delete(k) }
    const summary = /<summary>([\s\S]*?)<\/summary>/.exec(b)?.[1]
    if (summary && status) c.notes.set(id, summary.trim().slice(0, 600))
    const event = /<event>([\s\S]*?)<\/event>/.exec(b)?.[1]
    if (event) c.events.set(id, event.trim().slice(-3000))
  }
}

function take(c, text) {
  // Foreground agents end with their tool call's result (background ones get an "Async agent launched" result first).
  for (let m; (m = RESULT.exec(text));) { if (/^Async agent launched/.test(m[2])) c.away.add(m[1]); else if (!c.ends.has(m[1])) c.ends.set(m[1], 'completed') }
  const anyNote = text.includes('<task-notification>')
  if (!anyNote && !CALLS.test(text)) return
  for (const line of text.split('\n')) {
    const note = anyNote && line.includes('<task-notification>')
    if (!note && !CALLS.test(line)) continue
    let e
    try { e = JSON.parse(line) } catch { continue }
    if (note) notices(c, noticeText(e), e.timestamp)
    if ((e.type !== 'assistant' && e.type !== 'user') || !Array.isArray(e.message?.content)) continue
    for (const b of e.message.content) {
      if (e.type === 'assistant' && b.type === 'tool_use') {
        const i = b.input || {}
        const call = { title: i.description || firstLine(i.command), command: String(i.command || '').slice(0, 2000), ts: e.timestamp }
        if (b.name === 'Monitor') c.calls.set(b.id, { ...call, kind: 'monitor', timeoutMs: i.timeout_ms, persistent: !!i.persistent })
        else if (b.name === 'Bash') {
          // A command you background yourself (Ctrl+B) wasn't started in the background, so keep the last few.
          c.calls.set(b.id, { ...call, kind: 'shell', bg: !!i.run_in_background })
          if (!i.run_in_background) { c.plain.push(b.id); if (c.plain.length > 200) c.calls.delete(c.plain.shift()) }
        } else if (b.name === 'TaskStop' && (i.task_id || i.shell_id)) c.stops.add(i.task_id || i.shell_id)
      } else if (e.type === 'user' && b.type === 'tool_result' && c.calls.has(b.tool_use_id)) {
        const call = c.calls.get(b.tool_use_id)
        const r = e.toolUseResult || {}
        const said = typeof b.content === 'string' ? b.content : (b.content || []).map((x) => x.text || '').join('')
        const id = r.backgroundTaskId || r.taskId || /with ID: (\w+)/.exec(said)?.[1] || /Monitor started \(task (\w+)/.exec(said)?.[1]
        if (!id || (call.kind === 'shell' && !call.bg && !r.backgroundTaskId)) continue
        const out = /Output is being written to: (\S+?\.output)\b/.exec(said)?.[1] || null
        c.tasks.set(id, { ...call, id, use: b.tool_use_id, out, timeoutMs: r.timeoutMs ?? call.timeoutMs, persistent: r.persistent ?? call.persistent })
      }
    }
  }
}

const fresh = () => ({ offset: 0, carry: Buffer.alloc(0), ends: new Map(), endAt: new Map(), uses: new Map(), waiting: new Set(), notes: new Map(), events: new Map(), calls: new Map(), plain: [], tasks: new Map(), stops: new Set(), away: new Set(), busy: null })

// Brings what's known of a transcript (the session's, or a subagent's) up to date. One read at a
// time per file.
async function scan(file) {
  for (let b; (b = scans.get(file)?.busy);) await b.catch(() => {})
  const { size } = await fs.promises.stat(file)
  let c = scans.get(file)
  if (c?.busy) return scan(file)
  if (!c || size < c.offset) { c = fresh(); scans.set(file, c) }
  if (size > c.offset) {
    c.busy = readAdded(c, file, size, (text) => take(c, text)).finally(() => { c.busy = null })
    await c.busy
  }
  return c
}

// --- Subagents -------------------------------------------------------------------------------

function hintOf(b) {
  const i = b.input || {}
  const h = i.description || i.command || i.file_path || i.pattern || i.url || i.prompt || i.query || ''
  return String(h).split('\n')[0].slice(0, 160)
}

// Recent steps: tool calls and what it said, newest last.
function steps(lines) {
  const out = []
  for (const line of lines) {
    let e
    try { e = JSON.parse(line) } catch { continue }
    if (e.type !== 'assistant') continue
    for (const b of e.message?.content || []) {
      if (b.type === 'tool_use') out.push({ kind: 'tool', tool: b.name, hint: hintOf(b), ts: e.timestamp })
      else if (b.type === 'text' && b.text?.trim()) out.push({ kind: 'text', text: b.text.trim(), ts: e.timestamp })
    }
  }
  return out
}

async function brief(file) {
  if (briefs.has(file)) return briefs.get(file)
  let b = { text: '', ts: null }
  try {
    const first = (await readSlice(file, 0, 256 * 1024)).split('\n')[0]
    const e = JSON.parse(first)
    const c = e.message?.content
    const t = typeof c === 'string' ? c : (c || []).find((x) => x.type === 'text')?.text
    b = { text: String(t || '').slice(0, 1200), ts: e.timestamp }
    briefs.set(file, b)
  } catch { /* still being written */ }
  return b
}

// Its steps so far, counted as its log grows. One read at a time per file, as in scan: the fleet's
// look and the tray's can ask together, and two reads from the same place counted each step twice.
async function toolCount(file) {
  for (let b; (b = counts.get(file)?.busy);) await b.catch(() => {})
  const { size } = await fs.promises.stat(file)
  let st = counts.get(file)
  if (st?.busy) return toolCount(file)
  if (!st || size < st.offset) { st = { offset: 0, carry: Buffer.alloc(0), n: 0, busy: null }; counts.set(file, st) }
  if (size > st.offset) {
    st.busy = readAdded(st, file, size, (text) => { st.n += (text.match(/"type":"tool_use"/g) || []).length }).finally(() => { st.busy = null })
    await st.busy
  }
  return st.n
}

async function recentSteps(file, size) {
  const hit = recents.get(file)
  if (hit?.size === size) return hit.steps
  const s = steps(await tailLines(file, size, 400 * 1024))
  recents.set(file, { size, steps: s })
  return s
}

async function subagents(mainFile, { ends, endAt, waiting }, now) {
  const dir = path.join(mainFile.replace(/\.jsonl$/, ''), 'subagents')
  let names
  try { names = await fs.promises.readdir(dir) } catch { return [] }
  const all = (await Promise.all(names.filter((n) => n.endsWith('.meta.json')).map(async (n) => {
    const id = n.replace(/\.meta\.json$/, '')
    const file = path.join(dir, `${id}.jsonl`)
    try { return { id, file, meta: path.join(dir, n), st: await fs.promises.stat(file) } } catch { return null }
  }))).filter(Boolean)

  const items = []
  for (const { id, file, meta: metaFile, st } of all.sort((a, b) => b.st.mtimeMs - a.st.mtimeMs)) {
    if (now - st.mtimeMs > RECENT_MS) break // sorted newest first: the rest are older still
    let meta = {}
    try { meta = JSON.parse(await fs.promises.readFile(metaFile, 'utf8')) } catch { /* partial write */ }
    const key = [id.replace(/^agent-/, ''), meta.toolUseId].find((k) => k && (ends.has(k) || waiting.has(k)))
    // Said done, then written to since: sent a message and at work again.
    const at = endAt.get(key)
    const end = key && ends.has(key) && !(at && st.mtimeMs > at + 5000) ? ends.get(key) : null
    let status = end ? (end === 'completed' ? 'done' : end) : 'running'
    // No word from the session but nothing written for a while: it isn't running any more. (One
    // waiting on work of its own writes nothing till that work reports, which can be an hour.)
    if (status === 'running' && !waiting.has(key) && now - st.mtimeMs > 20 * 60 * 1000) status = 'stopped'
    const recent = await recentSteps(file, st.size)
    const result = status !== 'running' ? [...recent].reverse().find((s) => s.kind === 'text')?.text || null : null
    const b = await brief(file)
    items.push({ file, use: meta.toolUseId || null, waits: status === 'running' && waiting.has(key), item: {
      id,
      description: meta.description || 'Subagent',
      type: meta.agentType || 'agent',
      background: meta.requestShape === 'background',
      status,
      startedAt: b.ts,
      updatedAt: new Date(st.mtimeMs).toISOString(),
      tools: await toolCount(file),
      brief: b.text,
      steps: recent.slice(-12).map((s) => (s.kind === 'text' ? { ...s, text: s.text.slice(0, 600) } : s)),
      result: result && result.slice(0, 4000),
    } })
    if (items.length >= MAX) break
  }
  return items // [{ file, use (the call that started it), waits (on work of its own), item }]
}

// --- Shells and monitors ---------------------------------------------------------------------

const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Za-z0-9]/g
// The end of a shell's output file, as the lines a terminal would show (a progress bar's \r rewrites its line).
async function outputOf(file) {
  // Only Claude's own output files: <somewhere>/tasks/<id>.output
  if (!file || !path.isAbsolute(file) || path.basename(path.dirname(file)) !== 'tasks' || !/^\w+\.output$/.test(path.basename(file))) return null
  try {
    const st = await fs.promises.stat(file)
    const text = (await tailLines(file, st.size, 16 * 1024)).join('\n').replace(ANSI, '')
    const lines = text.split('\n').map((l) => l.split('\r').filter(Boolean).pop() || '').map((l) => l.trimEnd())
    while (lines.length && !lines.at(-1)) lines.pop()
    return { mtimeMs: st.mtimeMs, lines: lines.slice(-40).map((l) => l.slice(0, 400)) }
  } catch { return null }
}

// Claude Code's footer, when it's on screen: "⏵⏵ auto mode on · 1 shell, 2 monitors", then a row
// per subagent under "⏺ main" ("◯ Explore  Count meeting test checks   13s · ↓ 28.0k tokens").
export function footerOf(screen) {
  const lines = String(screen || '').replace(ANSI, '').split('\n').map((l) => l.replace(/\r$/, ''))
  while (lines.length && !lines.at(-1).trim()) lines.pop() // the terminal's empty rows below it
  lines.splice(0, lines.length - 30)
  const mode = lines.findLast((l) => /⏵⏵|\b\d+ (?:shells?|monitors?)\b|\? for shortcuts/.test(l))
  const n = (re) => (mode ? Number(re.exec(mode)?.[1] || 0) : null)
  const rows = []
  const main = lines.findIndex((l) => /^\s*⏺ main\s*$/.test(l))
  if (main >= 0) {
    for (const l of lines.slice(main + 1)) {
      const m = /^\s*[◯●◉○]\s+(\S+(?: \S+)?)\s{2,}(.+?)(?:\s{2,}(\d[\dhms ]*?)\s*·\s*[↓↑]\s*(\S+) tokens)?\s*$/.exec(l)
      if (!m) break
      rows.push({ type: m[1], doing: m[2], elapsed: m[3] || null, tokens: m[4] || null })
    }
  }
  // (bare: all of it there, with no rows, and no word of any in another way: a count, or a list put away)
  const bare = !!mode && mode === lines.at(-1) && !/\b\d+ (?:[\w-]+ ){0,2}(?:agents?|tasks?|team(?:mate)?s?|workflows?)\b|\b(?:show|view|manage) (?:tasks|agents)\b/i.test(mode)
  return { shells: n(/(\d+) shells?\b/), monitors: n(/(\d+) monitors?\b/), rows, bare }
}

// Shells and monitors from one transcript (c, from scan), with what's known of each. open: only those
// that nothing says have ended.
async function tasksOf(c, now, by, open = false) {
  const out = []
  for (const t of c.tasks.values()) {
    const end = c.ends.get(t.id) || c.ends.get(t.use)
    if (open && (end || c.stops.has(t.id))) continue
    const started = Date.parse(t.ts) || now
    const o = t.kind === 'shell' ? await outputOf(t.out) : null
    const last = Math.max(started, o?.mtimeMs || 0)
    let status = end ? (end === 'completed' ? 'done' : end) : c.stops.has(t.id) ? 'stopped' : 'running'
    if (status === 'running' && t.kind === 'monitor' && t.timeoutMs && !t.persistent && now > started + t.timeoutMs) status = 'ended'
    out.push({ t, o, c, by, started, status, last, open: !end && !c.stops.has(t.id) })
  }
  return out
}

// All of them: the footer counts what's running now, so the newest that many are, and older ones
// nothing was heard from have stopped. Without a footer, ones quiet for hours have.
function counted(all, foot, now) {
  all.sort((a, b) => b.started - a.started)
  for (const kind of ['shell', 'monitor']) {
    const count = kind === 'shell' ? foot.shells : foot.monitors
    const open = all.filter((x) => x.t.kind === kind && x.open)
    if (count != null) open.forEach((x, i) => { x.status = i < count ? 'running' : 'ended' })
    else open.forEach((x) => { if (x.status === 'running' && now - x.last > RECENT_MS) x.status = 'ended' })
  }
  return all
}
function settle(all, foot, now) {
  return counted(all, foot, now)
    .filter((x) => x.status === 'running' || now - x.last < RECENT_MS)
    .slice(0, MAX)
    .map(({ t, o, c, by, status, last }) => ({
      id: t.id,
      kind: t.kind,
      description: t.title || (t.kind === 'shell' ? 'Shell' : 'Monitor'),
      command: t.command,
      by, // the subagent that started it, if one did
      status,
      startedAt: t.ts,
      updatedAt: new Date(last).toISOString(),
      summary: c.notes.get(t.id) || null,
      output: o?.lines || null,
      event: t.kind === 'monitor' ? c.events.get(t.id)?.slice(-1500) || null : null,
    }))
}

const ORDER = { waiting: 0, running: 1, failed: 2, killed: 2, stopped: 3, ended: 3, done: 4 }
const byState = (a, b) => (ORDER[a.status] ?? 2) - (ORDER[b.status] ?? 2) || (b.startedAt || '').localeCompare(a.startedAt || '')

// --- Antigravity CLI (agy) and Gemini CLI subagents, background tasks & shortcut banners -----

const agyBrainRoot = () => path.join(process.env.AGY_HOME || path.join(os.homedir(), '.gemini', 'antigravity-cli'), 'brain')

function agyTranscriptOf(brainDir, id) {
  if (!/^[\w-]{8,64}$/.test(String(id || ''))) return null
  const dir = path.join(brainDir, id, '.system_generated', 'logs')
  for (const n of ['transcript_full.jsonl', 'transcript.jsonl']) {
    const f = path.join(dir, n)
    if (fs.existsSync(f)) return f
  }
  return null
}

// Its tools' arguments, each as itself: 1.5 writes each JSON-encoded in either file (its issue
// 2473), older ones only in the compact one (otherlogs.js agyArgs).
const AGY_LISTS = new Set(['Edits', 'Subagents', 'questions', 'steps', 'Arguments', 'ArtifactMetadata', 'options', 'ConversationIds', 'ImagePaths', 'tasks'])
function agyUnwrapArgs(raw) {
  if (!raw || typeof raw !== 'object') return {}
  const out = {}
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' && ((v.length > 1 && v.startsWith('"') && v.endsWith('"')) || (AGY_LISTS.has(k) && /^[[{]/.test(v) && /[\]}]$/.test(v)))) {
      try { out[k] = JSON.parse(v); continue } catch { /* keep string */ }
    }
    out[k] = v
  }
  return out
}

const agyToolHint = (a = {}) => {
  for (const k of ['toolSummary', 'CommandLine', 'Description', 'Role', 'Path', 'ScriptPath', 'query', 'pattern', 'url', 'Prompt']) {
    if (a[k]) return String(a[k]).split('\n')[0].slice(0, 160)
  }
  return ''
}

async function agyReadTailJsonl(file, maxBytes = 4 * 1024 * 1024) {
  const st = await fs.promises.stat(file)
  const lines = await tailLines(file, st.size, maxBytes)
  const out = []
  for (const l of lines) { try { out.push(JSON.parse(l)) } catch { /* partial */ } }
  return { entries: out, st }
}

async function agyTaskOutput(logPath, brainDir) {
  if (!logPath) return null
  const clean = String(logPath).replace(/^file:\/\//i, '')
  const resolved = path.resolve(clean)
  const root = path.resolve(brainDir)
  // Only read task logs inside Antigravity's own brain/<id>/.system_generated/tasks/ folder.
  if (!resolved.startsWith(root + path.sep) || !/\.system_generated[/\\]tasks[/\\]task-\d+\.log$/.test(resolved)) return null
  try {
    const st = await fs.promises.stat(resolved)
    const text = (await tailLines(resolved, st.size, 16 * 1024)).join('\n').replace(ANSI, '')
    const lines = text.split('\n').map((l) => l.split('\r').filter(Boolean).pop() || '').map((l) => l.trimEnd())
    while (lines.length && !lines.at(-1)) lines.pop()
    return { mtimeMs: st.mtimeMs, lines: lines.slice(-40).map((l) => l.slice(0, 400)) }
  } catch { return null }
}

// Parse Antigravity / Gemini terminal bottom lines for live subagent activity and pending
// keyboard-shortcut approval banners (e.g. "ctrl+k approve", "alt+j jump to approval").
export function agyFooterOf(screen) {
  const lines = String(screen || '').replace(ANSI, '').split('\n').map((l) => l.replace(/\r$/, '').trimEnd())
  const nonEmpty = lines.filter((l) => l.trim()).slice(-24)
  const rows = []
  const actions = []
  const seenKey = new Set()
  const addAct = (key, badge, label, primary = false) => {
    if (seenKey.has(key)) return
    seenKey.add(key)
    actions.push({ key, badge, label, ...(primary ? { primary: true } : {}) })
  }
  let approvalLine = null
  for (let i = nonEmpty.length - 1; i >= Math.max(0, nonEmpty.length - 10); i--) {
    const l = nonEmpty[i]
    const hasCtrlK = /\b(?:ctrl\+k|\^k|⌃k)\b/i.test(l) && /\b(?:approve|allow|confirm|accept)\b/i.test(l)
    const hasAltJ = /\b(?:alt\+j|⌥j)\b/i.test(l) && /\b(?:jump|approve|review|next|subagent|pending)\b/i.test(l)
    if (hasCtrlK || hasAltJ) {
      if (hasCtrlK) addAct('ctrl+k', '⌃K', 'Approve', true)
      if (hasAltJ) addAct('alt+j', '⌥J', 'Next approval')
      if (/\btab\b[^\n]{0,20}\bamend\b/i.test(l)) addAct('tab', 'Tab', 'Amend')
      if (/\besc\b[^\n]{0,20}\b(?:cancel|deny|reject|dismiss)\b/i.test(l)) addAct('esc', 'Esc', 'Cancel')
      // Use the banner line (or the descriptive line just above it) as the approval summary.
      const prev = nonEmpty[i - 1]
      const cleanCur = l.replace(/[│┃╭╰╮╯─━]/g, '').trim()
      const cleanPrev = prev && !/^[─━╭╰]+$/.test(prev.trim()) && /subagent|approval|waiting|command|permission|agent|worker/i.test(prev)
        ? prev.replace(/[│┃╭╰╮╯─━]/g, '').trim() : ''
      approvalLine = cleanPrev || cleanCur
      break
    }
  }
  // Subagent / background worker rows drawn in the terminal status strip or panel.
  for (const l of nonEmpty.slice(-14)) {
    const clean = l.replace(/[│┃]/g, '').trim()
    // Explicit row: "● Researcher  Scanning files  12s" or "⠋ Subagent: Codebase Researcher · waiting for approval"
    const row = /^[◯●◉○⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏▸◆]\s+(?:(?:subagent|agent|worker)\s*[:·-]\s*)?([A-Za-z][\w .-]{1,40}?)(?:\s{2,}|\s*[·—-]\s+)(.+?)(?:\s{2,}(\d[\dhms ]*))?$/.exec(clean)
    if (row && /subagent|worker|researcher|swarm|waiting|approval|running|working|task/i.test(clean) && !/esc to cancel|for shortcuts|shift\+tab/i.test(clean)) {
      const waiting = /approval|waiting|ctrl\+k|permission/i.test(clean)
      rows.push({ type: row[1].trim(), doing: row[2].trim().slice(0, 140), elapsed: row[3]?.trim() || null, status: waiting ? 'waiting' : 'running' })
      continue
    }
    // Count badge in footer: "2 subagents running" / "1 subagent waiting for approval" / "2 background tasks"
    const badge = /\b(\d+)\s+(subagents?|workers?|background tasks?)\b([^\n·|]*)/i.exec(clean)
    if (badge && Number(badge[1]) > 0 && !rows.length) {
      const n = Number(badge[1])
      const what = /task/i.test(badge[2]) ? (n === 1 ? 'Background task' : `${n} background tasks`) : (n === 1 ? 'Subagent' : `${n} subagents`)
      const detail = `${badge[0]}${badge[3] || ''}`.trim().slice(0, 140)
      const waiting = /approval|waiting|ctrl\+k/i.test(clean)
      rows.push({ type: what, doing: detail, elapsed: null, status: waiting ? 'waiting' : 'running' })
    }
  }
  const approval = actions.length ? { text: (approvalLine || 'Pending subagent approval').slice(0, 200), actions } : null
  return { rows, approval }
}

async function agySubagentDetails(brainDir, convId, fallbackStatus, fallbackStarted, now) {
  const f = agyTranscriptOf(brainDir, convId)
  if (!f) return { status: fallbackStatus, updatedAt: fallbackStarted || new Date(now).toISOString(), tools: 0, steps: [], result: null }
  try {
    const { entries, st } = await agyReadTailJsonl(f, 512 * 1024)
    const stepsList = []
    let tools = 0
    for (const e of entries) {
      if (e?.type !== 'PLANNER_RESPONSE') continue
      const ts = e.created_at
      const text = typeof e.content === 'string' ? e.content.trim() : ''
      if (text) stepsList.push({ kind: 'text', text: text.slice(0, 600), ts })
      for (const c of Array.isArray(e.tool_calls) ? e.tool_calls : []) {
        if (!c?.name) continue
        tools++
        stepsList.push({ kind: 'tool', tool: c.name, hint: agyToolHint(agyUnwrapArgs(c.args)), ts })
      }
    }
    let status = fallbackStatus
    if (status === 'running' && now - st.mtimeMs > 20 * 60 * 1000) status = 'stopped'
    const result = status !== 'running' ? [...stepsList].reverse().find((s) => s.kind === 'text')?.text || null : null
    return { status, updatedAt: new Date(st.mtimeMs).toISOString(), tools, steps: stepsList.slice(-12), result: result && result.slice(0, 4000) }
  } catch {
    return { status: fallbackStatus, updatedAt: fallbackStarted || new Date(now).toISOString(), tools: 0, steps: [], result: null }
  }
}

async function agyListSubagents(mainFile, screen, now) {
  const brainDir = mainFile ? path.resolve(path.dirname(mainFile), '..', '..', '..') : agyBrainRoot()
  const items = []
  const tasks = []
  if (mainFile) {
    try {
      const { entries } = await agyReadTailJsonl(mainFile)
      const subMap = new Map() // id -> { id, convId, description, type, brief, startedAt, status, endAt }
      const taskMap = new Map() // taskId -> { id, description, command, logPath, startedAt, status, summary }
      const lastCmd = { summary: '', cmd: '' }

      for (let i = 0; i < entries.length; i++) {
        const e = entries[i]
        if (!e || typeof e !== 'object') continue
        const ts = e.created_at || new Date(now).toISOString()

        if (e.type === 'PLANNER_RESPONSE' && Array.isArray(e.tool_calls)) {
          for (let j = 0; j < e.tool_calls.length; j++) {
            const c = e.tool_calls[j]
            // (In a reply it threw away, only a call with its output after it ran.)
            if (!c?.name || (e.error && entries[i + 1 + j]?.type !== 'GENERIC')) continue
            const a = agyUnwrapArgs(c.args)
            if (c.name === 'run_command') {
              lastCmd.summary = String(a.toolSummary || '').slice(0, 140)
              lastCmd.cmd = String(a.CommandLine || '').slice(0, 2000)
            } else if (c.name === 'invoke_subagent') {
              // Each one it starts (its docs/hooks: Subagents, each with its Prompt, Role and
              // TypeName), by the conversation its output names for it, in order.
              const res = entries[i + 1 + j]?.type === 'GENERIC' ? String(entries[i + 1 + j].content || '') : ''
              const ids = [...res.matchAll(/\b([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/gi)].map((m) => m[1])
              const named = /conversationId["']?\s*[:=]\s*["']?([\w-]{8,64})/i.exec(res)?.[1]
              const subs = Array.isArray(a.Subagents) && a.Subagents.length ? a.Subagents : [a]
              subs.forEach((x, k) => {
                const cid = ids[k] || (k === 0 ? named : null) || `sub-${e.step_index ?? i}-${j}-${k}`
                subMap.set(cid, {
                  id: cid,
                  convId: /^[\w-]{8,64}$/.test(cid) && !cid.startsWith('sub-') ? cid : null,
                  description: String(x?.Role || x?.TypeName || 'Subagent').slice(0, 120),
                  type: String(x?.TypeName || 'subagent').slice(0, 48),
                  brief: String(x?.Prompt || '').slice(0, 1200),
                  startedAt: ts,
                  status: 'running',
                  endAt: 0,
                })
              })
            } else if (c.name === 'send_message' && a.Recipient && subMap.has(a.Recipient)) {
              const s = subMap.get(a.Recipient)
              s.status = 'running'
              s.endAt = 0
            } else if (c.name === 'manage_subagents') {
              if (a.Action === 'kill_all') for (const s of subMap.values()) { if (s.status === 'running') { s.status = 'stopped'; s.endAt = Date.parse(ts) || now } }
              else if (a.Action === 'kill' && Array.isArray(a.ConversationIds)) {
                for (const cid of a.ConversationIds) {
                  const s = subMap.get(cid)
                  if (s) { s.status = 'stopped'; s.endAt = Date.parse(ts) || now }
                }
              }
            } else if (c.name === 'swarm') {
              const act = String(a.action || '')
              const baseName = String(a.name || 'worker').slice(0, 48)
              if (act === 'add') {
                const count = Array.isArray(a.tasks) && a.tasks.length ? a.tasks.length : Number(a.n) > 1 ? Number(a.n) : 1
                const names = count > 1 ? Array.from({ length: count }, (_, idx) => `${baseName}-${idx + 1}`) : [baseName]
                for (const wn of names) {
                  subMap.set(`swarm:${wn}`, {
                    id: `swarm:${wn}`,
                    convId: null,
                    description: wn,
                    type: 'swarm',
                    brief: String(a.brief || '').slice(0, 1200),
                    startedAt: ts,
                    status: 'running',
                    endAt: 0,
                  })
                }
              } else if (act === 'kill') {
                const s = subMap.get(`swarm:${baseName}`)
                if (s) { s.status = 'stopped'; s.endAt = Date.parse(ts) || now }
              }
            }
          }
        } else if (e.type === 'GENERIC' && typeof e.content === 'string') {
          const text = e.content
          const bg = /Tool is running as a background task with task id:\s*(\S+)/i.exec(text)
          if (bg) {
            const tid = bg[1].replace(/["',.]+$/, '')
            const desc = /Task Description:\s*(.+)/i.exec(text)?.[1]?.trim() || lastCmd.summary || lastCmd.cmd || 'Background command'
            const logUrl = /Task logs are available at:\s*(\S+)/i.exec(text)?.[1] || null
            taskMap.set(tid, {
              id: tid,
              kind: 'shell',
              description: (lastCmd.summary || desc).slice(0, 140),
              command: (lastCmd.cmd || desc).slice(0, 2000),
              logPath: logUrl,
              startedAt: ts,
              status: 'running',
              summary: null,
            })
          }
          const cancelled = /Task "([^"]+)" cancelled\./i.exec(text)
          if (cancelled && taskMap.has(cancelled[1])) {
            const t = taskMap.get(cancelled[1])
            t.status = 'stopped'
            t.summary = 'Cancelled'
          }
        } else if (e.type === 'SYSTEM_MESSAGE' && typeof e.content === 'string') {
          const text = e.content
          const sender = /sender=([^\s\]]+)/.exec(text)?.[1]
          if (sender && subMap.has(sender)) {
            const s = subMap.get(sender)
            s.status = 'done'
            s.endAt = Date.parse(ts) || now
          }
          const fin = /Task id "([^"]+)" (finished with result|was canceled)/i.exec(text)
          const tid = fin?.[1] || (sender && taskMap.has(sender) ? sender : null)
          if (tid && taskMap.has(tid)) {
            const t = taskMap.get(tid)
            if (/was canceled/i.test(text)) {
              t.status = 'stopped'
              t.summary = 'Cancelled'
            } else {
              const code = /Command exited with code (\d+)/i.exec(text)?.[1]
              t.status = code && code !== '0' ? 'failed' : 'done'
              t.summary = code != null ? `Command exited with code ${code}` : 'Finished'
            }
          }
        }
      }

      for (const s of [...subMap.values()].reverse()) {
        const startedMs = Date.parse(s.startedAt) || now
        if (s.status !== 'running' && now - (s.endAt || startedMs) > RECENT_MS) continue
        const det = s.convId
          ? await agySubagentDetails(brainDir, s.convId, s.status, s.startedAt, now)
          : { status: s.status === 'running' && now - startedMs > 20 * 60 * 1000 ? 'stopped' : s.status, updatedAt: s.startedAt, tools: 0, steps: [], result: null }
        // Subagent transcript written after its last parent message: active again.
        let status = det.status
        if (s.convId && status === 'done' && s.endAt && Date.parse(det.updatedAt) > s.endAt + 5000) status = 'running'
        items.push({
          id: s.id,
          description: s.description,
          type: s.type,
          background: true,
          status,
          startedAt: s.startedAt,
          updatedAt: det.updatedAt,
          tools: det.tools,
          brief: s.brief,
          steps: det.steps,
          result: det.result,
        })
        if (items.length >= MAX) break
      }

      for (const t of [...taskMap.values()].reverse()) {
        const startedMs = Date.parse(t.startedAt) || now
        const out = await agyTaskOutput(t.logPath, brainDir)
        const lastMs = Math.max(startedMs, out?.mtimeMs || 0)
        if (t.status !== 'running' && now - lastMs > RECENT_MS) continue
        let status = t.status
        if (status === 'running' && now - lastMs > RECENT_MS) status = 'ended'
        tasks.push({
          id: t.id,
          kind: 'shell',
          description: t.description,
          command: t.command,
          by: null,
          status,
          startedAt: t.startedAt,
          updatedAt: new Date(lastMs).toISOString(),
          summary: t.summary,
          output: out?.lines || null,
          event: null,
        })
        if (tasks.length >= MAX) break
      }
    } catch { /* log unreadable or being rotated */ }
  }

  const foot = agyFooterOf(await screenOf(screen))
  if (!items.some((i) => i.status === 'running' || i.status === 'waiting') && foot.rows.length) {
    for (let i = 0; i < foot.rows.length; i++) {
      const r = foot.rows[i]
      items.unshift({ id: `screen-${i}`, description: r.doing, type: r.type, status: r.status, fromScreen: true, elapsed: r.elapsed, steps: [], tools: 0 })
    }
  } else if (foot.approval && items.some((i) => i.status === 'running')) {
    const first = items.find((i) => i.status === 'running')
    if (first) first.status = 'waiting'
  }
  items.sort(byState)
  tasks.sort(byState)
  const running = items.filter((i) => i.status === 'running' || i.status === 'waiting').length + tasks.filter((t) => t.status === 'running').length
  return { items, tasks, running, ...(foot.approval ? { approval: foot.approval } : {}) }
}

async function geminiListSubagents(mainFile, screen, now) {
  const items = []
  const tasks = []
  if (mainFile) {
    try {
      let records = []
      if (mainFile.endsWith('.json')) {
        records = JSON.parse(await fs.promises.readFile(mainFile, 'utf8')).messages || []
      } else {
        records = (await agyReadTailJsonl(mainFile)).entries
      }
      const byId = new Map()
      const order = []
      for (const r of records) {
        if (!r?.id || !r.type) continue
        if (!byId.has(r.id)) order.push(r.id)
        byId.set(r.id, r)
      }
      const seen = new Set()
      for (const id of [...order].reverse()) {
        const r = byId.get(id)
        if (r.type !== 'gemini') continue
        const ts = r.timestamp || new Date(now).toISOString()
        for (const c of [...(r.toolCalls || [])].reverse()) {
          if (!c?.name) continue
          const cid = c.id || `${id}:${c.name}`
          if (seen.has(cid)) continue
          seen.add(cid)
          const st = String(c.status || '').toLowerCase()
          const mapped = st === 'awaiting_approval' || st === 'confirming' ? 'waiting'
            : st === 'executing' || st === 'scheduled' || st === 'validating' ? 'running'
            : st === 'success' ? 'done'
            : st === 'cancelled' || st === 'canceled' ? 'stopped'
            : st === 'error' ? 'failed' : 'done'
          const a = c.args || {}
          const isSub = /agent|subagent|investigator|generalist|delegate/i.test(c.name)
          const isShell = /shell|bash|command/i.test(c.name)
          if (isSub && items.length < MAX) {
            const startedMs = Date.parse(ts) || now
            if (mapped !== 'running' && mapped !== 'waiting' && now - startedMs > RECENT_MS) continue
            items.push({
              id: cid,
              description: String(a.description || a.objective || a.prompt || c.name).split('\n')[0].slice(0, 120),
              type: c.name,
              background: true,
              status: mapped,
              startedAt: ts,
              updatedAt: ts,
              tools: 1,
              brief: String(a.prompt || a.objective || '').slice(0, 1200),
              steps: [],
              result: typeof c.resultDisplay === 'string' ? c.resultDisplay.slice(0, 4000) : null,
            })
          } else if (isShell && (mapped === 'running' || mapped === 'waiting') && tasks.length < MAX) {
            tasks.push({
              id: cid,
              kind: 'shell',
              description: String(a.description || a.command || 'Shell command').split('\n')[0].slice(0, 140),
              command: String(a.command || '').slice(0, 2000),
              by: null,
              status: mapped === 'waiting' ? 'running' : mapped,
              startedAt: ts,
              updatedAt: ts,
              summary: null,
              output: null,
              event: null,
            })
          }
        }
      }
    } catch { /* unreadable */ }
  }
  const foot = agyFooterOf(await screenOf(screen))
  if (!items.some((i) => i.status === 'running' || i.status === 'waiting') && foot.rows.length) {
    for (let i = 0; i < foot.rows.length; i++) {
      const r = foot.rows[i]
      items.unshift({ id: `screen-${i}`, description: r.doing, type: r.type, status: r.status, fromScreen: true, elapsed: r.elapsed, steps: [], tools: 0 })
    }
  }
  items.sort(byState)
  tasks.sort(byState)
  const running = items.filter((i) => i.status === 'running' || i.status === 'waiting').length + tasks.filter((t) => t.status === 'running').length
  return { items, tasks, running, ...(foot.approval ? { approval: foot.approval } : {}) }
}

// Running in the terminal but not in its logs (a Claude Code that keeps them somewhere new): the
// footer's rows, so you still see what each one is doing.
function withFooter(items, foot) {
  if (items.some((i) => i.status === 'running') || !foot.rows.length) return items
  return [...foot.rows.map((r, i) => ({ id: `screen-${i}`, description: r.doing, type: r.type, status: 'running', fromScreen: true, elapsed: r.elapsed, tokens: r.tokens, steps: [], tools: 0 })), ...items]
}

// The terminal's last lines, read once its logs have been: a footer at least as new as what they
// say. Read before them, it could be from before the newest shell started, and leave an old one
// it no longer counts running.
const screenOf = async (screen) => (typeof screen === 'function' ? screen() : screen)

// mainFile: the session's own transcript (or null); screen: its terminal's last lines, or how to
// read them; kind: 'claude' (default), 'agy', or 'gemini'.
export async function listSubagents(mainFile, screen = '', kind = 'claude') {
  const now = Date.now()
  if (kind === 'agy') return agyListSubagents(mainFile, screen, now)
  if (kind === 'gemini') return geminiListSubagents(mainFile, screen, now)
  let items = []
  let tasks = []
  let found = []
  if (mainFile) {
    const c = await scan(mainFile)
    const subs = await subagents(mainFile, c, now)
    items = subs.map((s) => s.item)
    const theirs = await Promise.all(subs.map(async ({ file, item }) => tasksOf(await scan(file), now, item.description).catch(() => [])))
    found = [...(await tasksOf(c, now, null)), ...theirs.flat()]
  }
  const foot = footerOf(await screenOf(screen))
  if (mainFile) tasks = settle(found, foot, now)
  items = withFooter(items, foot).sort(byState)
  tasks.sort(byState)
  return { items, tasks, running: items.filter((i) => i.status === 'running').length + tasks.filter((t) => t.status === 'running').length }
}

// --- What each agent has running, for the fleet ----------------------------------------------
// Its subagents at work, and the ones that finished in the last few minutes, for its row wherever
// agents are listed (the phone's Agents tab, the sidebar, the agent map). The main conversation can
// be done while they still work (a background subagent), so this is looked at whatever its state.
// Kept beside the fleet and brought up to date in the background, so the fleet never waits on the
// logs: every few seconds while it works or has any running, on a change of state, else now and then.
const JUST_MS = 3 * 60 * 1000
const looks = new Map() // paneId -> { key, when, busy, v, on (onNow's), saw (the state it was last looked at in), drew (its subagents have had rows in its footer) }

// A command that goes on until it's stopped (a server, a watcher, a log being followed), told by the
// command or by what it has printed, where it's being served. Not one that waits for something: a
// GitHub run being watched, a log followed up to a line.
const LASTS = [
  /\b(?:npm|pnpm|yarn|bun|deno|npx|bunx|make|just|task)\s+(?:(?:run|task|exec|dlx|(?:--filter|--prefix|--cwd|-F|-C)\s+\S+|-\S+)\s+)*(?:(?:[\w-]+:)*(?:dev|develop|start|serve|watch|preview|storybook)|server)(?=$|[\s;&|):])/,
  /\b(?:vite|next|nuxt|nuxi|astro|remix|expo|wrangler|ng|gatsby|webpack|parcel|rails|hugo|jekyll|mkdocs|ollama|netlify|vercel|cargo)\s+(?:dev|develop|start|serve|server|s|watch|preview)(?=$|[\s;&|)])/,
  /(?:^|[\s/;&|(])(?:vite(?=\s*(?:$|[;&|)]|-))|(?:nodemon|live-server|http-server|webpack-dev-server|uvicorn|gunicorn|hypercorn|redis-server|mongod|mysqld|ngrok|fswatch|watchexec)(?=$|[\s;&|)]))/,
  /\bflask\s+(?:\S+\s+)*run\b|\bstreamlit\s+run\b|\bartisan\s+serve\b|\bmanage\.py\s+runserver\b|\bhttp\.server\b|\bphp\s+-S\b|\bjupyter[\s-](?:lab|notebook)\b/,
  /\s--(?:watch|watchAll|serve|continuous)(?=$|[\s;&|)])|\btsc\b[^;&|]*\s-w\b|(?:^|[;&|(]\s*)watch\s/,
  /\b(?:tail|journalctl|logs)\b[^;&|]*\s(?:-\w*[fF]|--follow)(?=$|[\s;&|)])|\badb\s+logcat\b|\blog\s+stream\b/,
  /\bdocker(?:-|\s+)compose\b[^;&|]*\sup\b(?![^;&|]*\s(?:-d|--detach|--abort-on-container-exit)\b)|\bport-forward\b|\bcloudflared\s+tunnel\b|\bssh\b[^;&|]*\s-\w*N\b/,
]
const WAITS = /\bgh\s+(?:pr|run)\b|\bgrep\b[^;&|]*\s-\w*(?:q|m\s?\d)|\btimeout\s+(?:-\S+\s+)*\d/
const SERVED = /\b(?:listening|serving|ready|available|running|started)\s+(?:\w+\s+){0,3}(?:on|at):?\s+(?:port\s+|(?:https?:\/\/)?(?:localhost|(?:\d{1,3}\.){3}\d{1,3}|\[[\da-f:]*\]|\*|::)?(?::|\s+port\s+))\d{2,5}\b|\b(?:local|network)\s*:\s+https?:\/\/\S+:\d{2,5}\b/i
// (A monitor lasts when it's said to: one with a time limit is something being waited for.)
export function lasts({ kind = 'shell', command = '', persistent = false }, output = []) {
  if (kind === 'monitor') return !!persistent
  return (!WAITS.test(command) && LASTS.some((re) => re.test(command))) || (output || []).some((l) => SERVED.test(l))
}

// What goes on now that its turn is over, for whether its work is finished (still.js): { at (ms, when
// its own log was last written), agents: [{ id, at, waits, seen (only on its screen), off }], tasks: [{ id,
// by (the subagent whose it is), lasts }] }. Not what's from before its program was started (since, ms):
// that ended with the one before it, and nothing says so in its log. Nor a subagent it waited for
// itself, which can't go on once the turn is over (stopped by you, its log can stay open) unless it's
// said to be in the background. One started by a subagent has its end in that one's log.
// One that ended with nothing to say so in any log (it crashed, or was stopped where Claude Code doesn't
// note it) is off: its footer has no row for it, where it had rows before (drew), or for BARE_MS with
// nothing written either.
const NOTHING = { at: 0, agents: [], tasks: [] }
const BARE_MS = 2 * 60 * 1000
async function onNow({ c, subs, foot, at, since, now, drew }) {
  const theirs = await Promise.all(subs.map(async (s) => ({ ...s, name: s.item.id.replace(/^agent-/, ''), c: await scan(s.file).catch(() => null) })))
  const logs = [c, ...theirs.map((s) => s.c)].filter(Boolean)
  const over = (s, wrote) => theirs.some(({ c: x }) => [s.name, s.use].some((k) => k && x?.ends.has(k) && !(x.endAt.get(k) && wrote > x.endAt.get(k) + 5000)))
  const agents = theirs.filter((s) => {
    const wrote = Date.parse(s.item.updatedAt)
    return s.item.status === 'running' && wrote >= since && (s.item.background || logs.some((x) => x.away.has(s.use))) && !over(s, wrote)
  }).map((s) => {
    const wrote = Date.parse(s.item.updatedAt)
    const off = foot.bare && !s.waits && (drew || now - wrote > BARE_MS)
    if (off) s.item.status = 'stopped'
    return { id: s.name, at: wrote, waits: s.waits, ...(off ? { off: true } : {}) }
  })
  // (And none that can't go on, or is off, is shown as at work.)
  for (const s of theirs) if (s.item.status === 'running' && !agents.some((x) => x.id === s.name)) s.item.status = 'stopped'
  if (!subs.length) for (const [i] of foot.rows.entries()) agents.push({ id: `screen-${i}`, at: now, seen: true })
  const open = [...(c ? await tasksOf(c, now, null, true) : []), ...(await Promise.all(theirs.map((s) => (s.c ? tasksOf(s.c, now, s.name, true) : [])))).flat()]
  const tasks = counted(open, foot, now).filter((x) => x.status === 'running' && x.started >= since)
    .map((x) => ({ id: x.t.id, by: x.by, lasts: lasts(x.t, x.o?.lines) }))
  return { at, agents, tasks }
}
// Antigravity's: the ones with a log of their own (or drawn on its screen), not those that wait for your
// OK, which need you. Gemini CLI's work is all in its turn.
function agyOnNow({ items, tasks }, at, since) {
  const late = (x) => !since || !(Date.parse(x.updatedAt) < since)
  return {
    at,
    agents: items.filter((i) => i.status === 'running' && !/^(?:swarm:|sub-)/.test(i.id) && !(i.fromScreen && /background task/i.test(i.type)) && late(i)).map((i) => ({ id: i.id, at: Date.parse(i.updatedAt) || 0, ...(i.fromScreen ? { seen: true } : {}) })),
    tasks: tasks.filter((t) => t.status === 'running' && late(t)).map((t) => ({ id: t.id, by: null, lasts: lasts(t, t.output) })),
  }
}

const doingOf = (it) => {
  if (it.fromScreen) return null
  const last = it.steps?.at(-1)
  if (!last) return null
  return (last.kind === 'tool' ? `${last.tool} ${last.hint || ''}` : last.text.split('\n')[0]).trim().slice(0, 140) || null
}

// stopped: its turn is over, so what goes on is looked at too (since, drew: onNow's). { v, on, rows }
async function summaryOf(file, screen, kind = 'claude', { stopped = false, since = 0, drew = false } = {}) {
  const now = Date.now()
  const at = stopped && file ? (await fs.promises.stat(file).catch(() => null))?.mtimeMs || 0 : 0
  let items = []
  let on = NOTHING, rows = false
  if (kind === 'agy' || kind === 'gemini') {
    const r = await listSubagents(file, screen, kind)
    items = r.items || []
    if (stopped && kind === 'agy') on = agyOnNow(r, at, since)
  } else {
    const c = file ? await scan(file) : null
    const subs = c ? await subagents(file, c, now) : []
    const foot = footerOf(await screenOf(screen))
    rows = foot.rows.length > 0
    if (stopped) on = await onNow({ c, subs, foot, at, since, now, drew })
    items = withFooter(subs.map((s) => s.item), foot).sort(byState)
  }
  return { v: shownOf(items, now), on, rows }
}
function shownOf(items, now) {
  const on = items.filter((i) => i.status === 'running' || i.status === 'waiting')
  const just = items.filter((i) => i.status !== 'running' && i.status !== 'waiting' && !i.fromScreen && now - Date.parse(i.updatedAt) < JUST_MS)
  if (!on.length && !just.length) return null
  return {
    running: on.length,
    items: on.slice(0, 4).map((i) => ({ id: i.id, title: i.description, type: i.type || null, doing: doingOf(i), since: i.startedAt || null })),
    done: just.slice(0, 3).map((i) => ({ id: i.id, title: i.description, type: i.type || null, status: i.status, at: i.updatedAt })),
  }
}

const stoppedNow = (a) => a.status === 'done' || a.status === 'idle'
const stateKey = (a) => `${a.kind}|${a.sessionId || ''}|${stoppedNow(a) ? 'stopped' : a.status}|${a.seq ?? ''}`

// a: an agent from the fleet. locate(a): its transcript; read(paneId): its screen; since(a): when its
// program was started (ms); keen(a): its finish waits for what goes on, so it's looked at as often as one
// at work; threads(a, since): Codex's own subagents, once it has stopped (onNow's; none are listed for it).
// What's known now (null for none), with a fresh look started when it's due.
export function runningFor(a, { locate, read, threads = null, since = () => 0, keen = () => false }) {
  const codex = a.kind === 'codex'
  const known = codex ? threads && a.sessionId && stoppedNow(a) : a.caps?.subagents && (a.sessionId || (a.kind !== 'claude' && (a.status === 'working' || a.status === 'blocked')))
  if (!known) { looks.delete(a.paneId); return null }
  const key = stateKey(a)
  let s = looks.get(a.paneId)
  if (!s) looks.set(a.paneId, (s = { key: null, when: 0, busy: null, v: null, on: null, saw: null, drew: false }))
  const due = s.key !== key || Date.now() - s.when > (a.status === 'working' || a.status === 'blocked' || s.v || keen(a) ? 3000 : 30000)
  if (due && !s.busy) {
    s.key = key
    s.busy = (async () => {
      if (codex) { s.on = threads(a, since(a)); return }
      const r = await summaryOf(a.sessionId ? locate(a) : null, () => read(a.paneId).catch(() => ''), a.kind, { stopped: stoppedNow(a), since: since(a), drew: s.drew })
      s.v = r.v
      s.drew ||= r.rows
      s.on = r.on
    })()
      .catch(() => { s.on = null /* its logs aren't readable now: shown as it was */ })
      .finally(() => { s.busy = null; s.when = Date.now(); s.saw = key })
  }
  return s.v
}
// What goes on now that its turn is over (onNow), or null for an agent that can't say. looked: false until
// it has been looked at since it stopped (it can have started something as its turn ended).
export function onFor(a) {
  const s = looks.get(a.paneId)
  const looked = s?.saw === stateKey(a)
  return s ? { ...((looked && s.on) || NOTHING), looked } : null
}
// Those that have just stopped, looked at before anything is said of them: a few milliseconds, and never
// more than `ms` (a very long log being read for the first time goes on meanwhile). opts: runningFor's.
export async function lookedAt(agents, opts, ms = 300) {
  const until = Date.now() + ms
  const left = () => agents.filter((a) => { const s = stoppedNow(a) && looks.get(a.paneId); return s && s.busy && s.saw !== stateKey(a) && s.slow !== stateKey(a) })
  for (let list; (list = left()).length;) {
    const wait = until - Date.now()
    if (wait <= 0) { for (const a of list) looks.get(a.paneId).slow = stateKey(a); return }
    let tm
    await Promise.race([Promise.all(list.map((a) => looks.get(a.paneId).busy)), new Promise((r) => { tm = setTimeout(r, wait) })])
    clearTimeout(tm)
    for (const a of list) runningFor(a, opts) // (the one just over can have been from before it stopped)
  }
}
// Agents that are gone: forget them.
export function forgetExcept(paneIds) { for (const k of looks.keys()) if (!paneIds.has(k)) looks.delete(k) }
