
// An agent's steps in Chat, in plain words: what kind each is (a command it ran, a file it read, a
// search, an edit, a look on the web, a helper it asked, its plan), from the tool's own name in
// each agent's log (Claude Code, Codex, Gemini CLI, Antigravity CLI's as server/otherlogs.js names
// them, and the rest), so Chat says
// "Ran 2 commands · Read a file" rather than the tools' names. Each function that says something
// takes t (src/i18n): the app passes its own; with none, the English (for the tests, in Node).
const tx = (s) => s
const english = (s, vars = {}) => s.replace(/\{(\w+)\}/g, (all, k) => (vars[k] != null ? String(vars[k]) : all))
const KINDS = {
  run: /^(bash|bashoutput|powershell|shell|local_shell|exec_command|run_shell_command|runcommand|run_command|monitor|killshell|write_stdin|command_status|send_command_input)$/i,
  edit: /^(edit|multiedit|write|notebookedit|apply_patch|write_file|replace|edit_file|create|str_replace_editor|str_replace_based_edit_tool)$/i,
  read: /^(read|notebookread|read_file|read_many_files|view_file|viewfile|view_file_outline|list_directory|list_dir|ls|list)$/i,
  search: /^(grep|glob|search_file_content|grep_search|find_by_name|codebase_search|file_search|glob_search|search|find)$/i,
  web: /^(webfetch|websearch|web_fetch|web_search|google_web_search|read_url_content|search_web|web search|fetch)$/i,
  helper: /^(task|agent|spawn_agent|send_input|invoke_subagent|subagent)$/i,
  plan: /^(todowrite|update_plan|write_todos|update_steps|taskcreate|taskupdate|plan)$/i,
}
export function stepKind(m) {
  if (m.plan || m.task) return 'plan'
  if (m.changes?.length) return 'edit'
  const name = String(m.tool || '')
  for (const [k, re] of Object.entries(KINDS)) if (re.test(name)) return k
  return 'other'
}
export const STEP_ICON = { run: 'terminal', edit: 'edit', read: 'file', search: 'search', web: 'globe', helper: 'users', plan: 'list', other: 'tool' }

// One kind's words, for one step or several: { one, many } ({n} in many).
const WORDS = {
  run: [tx('Ran a command'), tx('Ran {n} commands')],
  edit: [tx('Edited a file'), tx('Edited {n} files')],
  read: [tx('Read a file'), tx('Read {n} files')],
  search: [tx('Searched'), tx('Searched {n} times')],
  web: [tx('Looked on the web'), tx('Looked on the web {n} times')],
  helper: [tx('Asked a helper'), tx('Asked {n} helpers')],
  plan: [tx('Updated its plan'), tx('Updated its plan')],
  other: [tx('Used a tool'), tx('Used {n} tools')],
}
const ORDER = ['search', 'read', 'run', 'edit', 'web', 'helper', 'other', 'plan']

// A group of steps, said in a line: "Searched · Read a file · Ran 2 commands". Edits count the files.
export function stepsLine(items, t = english) {
  const n = {}
  const files = new Set()
  for (const m of items) {
    const k = stepKind(m)
    n[k] = (n[k] || 0) + 1
    if (k === 'edit') for (const c of m.changes || []) files.add(c.path)
  }
  if (files.size) n.edit = files.size
  return ORDER.filter((k) => n[k]).map((k) => (n[k] === 1 ? t(WORDS[k][0]) : t(WORDS[k][1], { n: n[k] }))).join(' · ')
}

// One step, said on its own line: what it said it was doing (a command's description, the file,
// the search), else its kind's words.
export const stepText = (m, t = english) => m.hint || t(WORDS[stepKind(m)][0])

// The plan as each step left it, by the step (a Map): one written whole (TodoWrite, update_plan…)
// is the plan from there; Claude Code's tasks are added up, TaskCreate numbering them from 1.
export function plansIn(messages) {
  const at = new Map()
  const tasks = new Map()
  let n = 0
  for (const m of messages) {
    if (m.role !== 'tool') continue
    if (m.plan) { tasks.clear(); n = 0; at.set(m, m.plan); continue }
    if (!m.task) continue
    if (m.task.add) tasks.set(String(++n), { text: m.task.add, status: 'pending' })
    else if (tasks.has(m.task.id)) {
      if (m.task.status === 'deleted') tasks.delete(m.task.id)
      else if (m.task.status) tasks.set(m.task.id, { ...tasks.get(m.task.id), status: m.task.status })
    }
    if (tasks.size) at.set(m, [...tasks.values()])
  }
  return at
}

// A plan's count: "1 of 3 done".
export const planCount = (plan, t = english) => t('{done} of {n} done', { done: plan.filter((p) => p.status === 'done').length, n: plan.length })

// How long a reply took, from your message to its last part: "2m 10s", "45s", "1h 5m".
export function took(from, to, t = english) {
  const s = Math.round((Date.parse(to) - Date.parse(from)) / 1000)
  if (!Number.isFinite(s) || s < 1) return null
  if (s < 60) return t('{s}s', { s })
  if (s < 3600) return t('{m}m {s}s', { m: Math.floor(s / 60), s: s % 60 })
  return t('{h}h {m}m', { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60) })
}
