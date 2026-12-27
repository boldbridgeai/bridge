// Slash commands an agent understands, for the composer's "/" menu: each provider's built-ins,
// plus your skills and custom commands (user, project, plugins), with argument choices where they help.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parse as parseToml } from 'smol-toml'

const home = () => process.env.HOME || os.homedir()
const claudeDir = () => path.join(home(), '.claude')

// mode: 'pick' = choose an argument from `args`; 'terminal' = opens an interactive screen in the
// agent, so the UI switches to the Terminal tab; 'fill' = put it in the box to finish and send.
const CLAUDE_BUILTINS = [
  { name: 'model', description: 'Switch model', mode: 'pick', terminal: true, args: [
    { value: 'claude-opus-5-6', label: 'Opus 5.6', description: 'Complex work and everyday tasks' },
    { value: 'claude-fable-5-2', label: 'Fable 5.2', description: 'Toughest challenges' },
    { value: 'claude-sonnet-5-6', label: 'Sonnet 5.6', description: 'Efficient for simpler tasks' },
    { value: 'claude-haiku-5-5', label: 'Haiku 5.5', description: 'Fastest for quick answers' },
    { value: '', label: 'All models…', description: 'Open the full picker in the terminal' },
  ] },
  { name: 'effort', description: 'Set reasoning effort (picker has "this session only")', mode: 'terminal' },
  { name: 'clear', description: 'Start a fresh conversation (clears context)', mode: 'fill' },
  { name: 'compact', description: 'Summarize the conversation to free context', mode: 'fill', hint: 'optional focus, e.g. keep the API decisions' },
  { name: 'btw', description: 'Ask a quick side question without interrupting the main task', mode: 'fill', hint: 'your side question' },
  { name: 'context', description: 'Show what is using the context window', mode: 'terminal' },
  { name: 'usage', description: 'Plan usage and limits', mode: 'terminal' },
  { name: 'cost', description: 'Token cost of this session', mode: 'terminal' },
  { name: 'resume', description: 'Resume an earlier conversation', mode: 'terminal' },
  { name: 'rewind', description: 'Roll back code and conversation to an earlier point', mode: 'terminal' },
  { name: 'review', description: 'Review a pull request', mode: 'fill', hint: 'PR number or URL' },
  { name: 'init', description: 'Write a CLAUDE.md for this project', mode: 'fill' },
  { name: 'memory', description: 'Edit memory files', mode: 'terminal' },
  { name: 'permissions', description: 'Allow and deny rules', mode: 'terminal' },
  { name: 'mcp', description: 'MCP servers and their status', mode: 'terminal' },
  { name: 'agents', description: 'Manage subagents', mode: 'terminal' },
  { name: 'config', description: 'Settings', mode: 'terminal' },
  { name: 'status', description: 'Version, model, account and connectivity', mode: 'terminal' },
  { name: 'export', description: 'Export the conversation', mode: 'terminal' },
  { name: 'doctor', description: 'Check the installation', mode: 'terminal' },
  { name: 'fast', description: 'Toggle fast mode', mode: 'fill' },
  { name: 'help', description: 'All commands', mode: 'terminal' },
]

// (Each is in Codex 0.174 to 0.180: codex-rs/tui/src/slash_command.rs.)
const CODEX_BUILTINS = [
  { name: 'model', description: 'Choose model and reasoning effort', mode: 'terminal' },
  { name: 'permissions', description: 'What Codex may do without asking', mode: 'terminal' },
  { name: 'plan', description: 'Plan changes before editing files', mode: 'fill', hint: 'what to plan' },
  { name: 'new', description: 'Start a new chat', mode: 'fill' },
  { name: 'compact', description: 'Summarize to free context', mode: 'fill' },
  { name: 'diff', description: 'Show the git diff', mode: 'terminal' },
  { name: 'status', description: 'Session configuration and token usage', mode: 'terminal' },
  { name: 'review', description: 'Review current changes', mode: 'fill' },
  { name: 'init', description: 'Write an AGENTS.md', mode: 'fill' },
  { name: 'mcp', description: 'MCP tools', mode: 'terminal' },
  { name: 'goal', description: 'Set or view the goal for a long-running task', mode: 'fill', hint: 'the goal' },
  { name: 'fork', description: 'Copy this chat into a new one, here', mode: 'terminal' },
  { name: 'usage', description: 'Your account\'s usage', mode: 'terminal' },
]

const AGY_BUILTINS = [
  { name: 'swarm', description: '(Preview & Quota Heavy) Run a swarm: several agents working in parallel on one task, each in its own conversation', mode: 'fill', hint: 'describe the task for the swarm' },
  { name: 'plan', description: 'Draft a structured, step-by-step plan before making changes', mode: 'fill', hint: 'what to plan' },
  { name: 'goal', description: 'Run a long-running task thoroughly until the goal is fully achieved', mode: 'fill', hint: 'describe the goal' },
  { name: 'boost', description: 'Deep thinking, strategic planning, multiple perspectives, and rigorous verification', mode: 'fill', hint: 'complex task or problem' },
  { name: 'teamwork', description: 'Coordinate a team of autonomous agents working together on a large project', mode: 'fill', hint: 'project or task' },
  { name: 'grill-me', description: 'Align on a plan through an interactive interview to resolve design decisions', mode: 'fill', hint: 'topic or plan to refine' },
  { name: 'compact', description: 'Summarize the conversation to free up context window space', mode: 'fill', hint: 'optional focus' },
  { name: 'schedule', description: 'Run an instruction on a recurring schedule or set a one-time timer', mode: 'fill', hint: 'schedule and instruction' },
  { name: 'browser', description: 'Browse the web, inspect pages, or interact with web applications', mode: 'fill', hint: 'URL or task' },
  { name: 'learn', description: 'Save a correction or workflow setup as a reusable rule or skill', mode: 'fill', hint: 'what to persist' },
  { name: 'model', description: 'Switch the active model (e.g. Gemini 4 Neon, Carbon, Hydrogen)', mode: 'terminal' },
  { name: 'effort', description: 'Set reasoning effort level (low, medium, high)', mode: 'terminal' },
  { name: 'artifact', description: 'View and review artifacts created in this conversation', mode: 'terminal' },
  { name: 'clear', description: 'Start a fresh conversation (clears context)', mode: 'fill' },
  { name: 'resume', description: 'Resume an earlier conversation', mode: 'terminal' },
  { name: 'mcp', description: 'MCP servers and their status', mode: 'terminal' },
  { name: 'permissions', description: 'Review approval and permission settings', mode: 'terminal' },
  { name: 'status', description: 'Session model, effort, and usage status', mode: 'terminal' },
  { name: 'help', description: 'Show all available commands', mode: 'terminal' },
]

const GEMINI_BUILTINS = [
  { name: 'model', description: 'Switch the active Gemini model', mode: 'terminal' },
  { name: 'clear', description: 'Clear the terminal and start fresh', mode: 'fill' },
  { name: 'compress', description: 'Compress conversation history into a concise summary to save context', mode: 'fill' },
  { name: 'memory', description: 'Show, add to, or reload hierarchical GEMINI.md memory', mode: 'fill', hint: 'show | refresh | add <note>' },
  { name: 'mcp', description: 'Inspect and manage connected MCP servers', mode: 'terminal' },
  { name: 'tools', description: 'List tools currently available to the model', mode: 'terminal' },
  { name: 'stats', description: 'Show session token usage and performance stats', mode: 'terminal' },
  { name: 'restore', description: 'Restore project files to an earlier checkpoint', mode: 'terminal' },
  { name: 'chat', description: 'Save, resume, list, or delete conversation checkpoints', mode: 'fill', hint: 'save | resume | list <tag>' },
  { name: 'init', description: 'Analyze this project and create a GEMINI.md file', mode: 'fill' },
  { name: 'settings', description: 'View and edit Gemini CLI settings', mode: 'terminal' },
  { name: 'about', description: 'Show version and environment details', mode: 'terminal' },
  { name: 'help', description: 'Show all available commands', mode: 'terminal' },
]

const COPILOT_BUILTINS = [
  { name: 'model', description: 'Choose the active AI model', mode: 'terminal' },
  { name: 'clear', description: 'Clear conversation history and start fresh', mode: 'fill' },
  { name: 'compact', description: 'Summarize the conversation to free context window space', mode: 'fill' },
  { name: 'context', description: 'Show current context window usage and remaining tokens', mode: 'terminal' },
  { name: 'diff', description: 'Show code changes made during this session', mode: 'terminal' },
  { name: 'review', description: 'Review recent changes for bugs, quality, and security', mode: 'fill' },
  { name: 'delegate', description: 'Hand off a task to a remote Copilot coding agent', mode: 'fill', hint: 'task to delegate' },
  { name: 'mcp', description: 'Inspect and manage MCP servers and tools', mode: 'terminal' },
  { name: 'usage', description: 'Show Copilot usage and credit consumption', mode: 'terminal' },
  { name: 'login', description: 'Sign in to GitHub Copilot', mode: 'terminal' },
  { name: 'help', description: 'Show all available commands', mode: 'terminal' },
]

const CURSOR_BUILTINS = [
  { name: 'model', description: 'Switch the active model', mode: 'terminal' },
  { name: 'new', description: 'Start a fresh chat session', mode: 'fill' },
  { name: 'clear', description: 'Clear the current conversation buffer', mode: 'fill' },
  { name: 'compact', description: 'Summarize conversation history to free context', mode: 'fill' },
  { name: 'mcp', description: 'List, enable, or disable MCP servers', mode: 'terminal' },
  { name: 'rules', description: 'Create or edit project rules in .cursor/rules', mode: 'terminal' },
  { name: 'help', description: 'Show all available commands', mode: 'terminal' },
]

const OPENCODE_BUILTINS = [
  { name: 'models', description: 'List and switch available models', mode: 'terminal' },
  { name: 'new', description: 'Start a new session', mode: 'fill' },
  { name: 'clear', description: 'Clear the current session context', mode: 'fill' },
  { name: 'compact', description: 'Compact and summarize session context', mode: 'fill' },
  { name: 'sessions', description: 'List and switch between previous sessions', mode: 'terminal' },
  { name: 'undo', description: 'Undo the last message and its file edits', mode: 'fill' },
  { name: 'redo', description: 'Redo a previously undone change', mode: 'fill' },
  { name: 'init', description: 'Analyze the project and create or update AGENTS.md', mode: 'fill' },
  { name: 'connect', description: 'Configure provider API keys', mode: 'terminal' },
  { name: 'themes', description: 'Change the OpenCode TUI theme', mode: 'terminal' },
  { name: 'share', description: 'Create a shareable link for this session', mode: 'terminal' },
  { name: 'help', description: 'Show all available commands', mode: 'terminal' },
]

const QWEN_BUILTINS = [
  { name: 'model', description: 'Switch the active Qwen model', mode: 'terminal' },
  { name: 'clear', description: 'Clear conversation history and start fresh', mode: 'fill' },
  { name: 'compress', description: 'Compress conversation history to free context', mode: 'fill' },
  { name: 'summary', description: 'Generate a summary of the current conversation', mode: 'fill' },
  { name: 'init', description: 'Analyze this directory and create project context', mode: 'fill' },
  { name: 'chat', description: 'Save, resume, list, or delete chat checkpoints', mode: 'fill', hint: 'save | resume | list <tag>' },
  { name: 'memory', description: 'Manage persistent instructions and memory', mode: 'fill', hint: 'show | refresh' },
  { name: 'mcp', description: 'Inspect connected MCP servers', mode: 'terminal' },
  { name: 'tools', description: 'List available tools', mode: 'terminal' },
  { name: 'stats', description: 'Show session token usage stats', mode: 'terminal' },
  { name: 'help', description: 'Show all available commands', mode: 'terminal' },
]

const AIDER_BUILTINS = [
  { name: 'add', description: 'Add files to the chat context so Aider can edit them', mode: 'fill', hint: 'file path(s)' },
  { name: 'drop', description: 'Remove files from the chat context', mode: 'fill', hint: 'file path(s)' },
  { name: 'ls', description: 'List known repo files and which are in the chat', mode: 'fill' },
  { name: 'model', description: 'Switch the main model mid-session', mode: 'fill', hint: 'model name' },
  { name: 'models', description: 'Search available models', mode: 'fill', hint: 'optional filter' },
  { name: 'diff', description: 'Show git diff of changes since the last message', mode: 'fill' },
  { name: 'undo', description: 'Undo the last git commit made by Aider', mode: 'fill' },
  { name: 'commit', description: 'Commit edits made outside the chat to git', mode: 'fill', hint: 'optional message' },
  { name: 'lint', description: 'Lint and fix active files', mode: 'fill' },
  { name: 'test', description: 'Run tests and share failures with the model', mode: 'fill', hint: 'optional test command' },
  { name: 'run', description: 'Run a shell command and optionally add output to chat', mode: 'fill', hint: 'command' },
  { name: 'git', description: 'Run a git command', mode: 'fill', hint: 'e.g. status' },
  { name: 'map', description: 'Print the current repository map', mode: 'fill' },
  { name: 'clear', description: 'Clear chat history', mode: 'fill' },
  { name: 'tokens', description: 'Report token count for the current chat context', mode: 'fill' },
  { name: 'help', description: 'Show help about Aider commands', mode: 'fill', hint: 'optional question' },
]

const AMP_BUILTINS = [
  { name: 'new', description: 'Start a new thread', mode: 'fill' },
  { name: 'clear', description: 'Clear the current thread', mode: 'fill' },
  { name: 'compact', description: 'Summarize the thread to save context', mode: 'fill' },
  // (Its model selector is a key, Ctrl+S, not a command: ampcode.com/docs/model-selector. The model
  // menu presses it: agents.js pickModel.)
  { name: 'mcp', description: 'Inspect MCP servers', mode: 'terminal' },
  { name: 'help', description: 'Show all available commands', mode: 'terminal' },
]

const KIRO_BUILTINS = [
  { name: 'model', description: 'Switch the active model', mode: 'terminal' },
  { name: 'clear', description: 'Clear the current conversation', mode: 'fill' },
  { name: 'compact', description: 'Summarize conversation history to save context', mode: 'fill' },
  { name: 'context', description: 'Show or manage context files and rules', mode: 'terminal' },
  { name: 'tools', description: 'View and configure tool permissions', mode: 'terminal' },
  { name: 'mcp', description: 'Inspect MCP servers', mode: 'terminal' },
  { name: 'usage', description: 'Show token and context usage', mode: 'terminal' },
  { name: 'help', description: 'Show all available commands', mode: 'terminal' },
]

const KIMI_BUILTINS = [
  { name: 'model', description: 'Switch the active Kimi model', mode: 'terminal' },
  { name: 'clear', description: 'Clear conversation history', mode: 'fill' },
  { name: 'compact', description: 'Compress conversation context', mode: 'fill' },
  { name: 'reset', description: 'Reset the current session', mode: 'fill' },
  { name: 'mcp', description: 'Inspect MCP servers', mode: 'terminal' },
  { name: 'setup', description: 'Configure Kimi Code settings', mode: 'terminal' },
  { name: 'help', description: 'Show all available commands', mode: 'terminal' },
]

const AUGGIE_BUILTINS = [
  { name: 'model', description: 'Switch the active model', mode: 'terminal' },
  { name: 'clear', description: 'Start a fresh conversation', mode: 'fill' },
  { name: 'compact', description: 'Summarize conversation context', mode: 'fill' },
  { name: 'mcp', description: 'Inspect MCP servers', mode: 'terminal' },
  { name: 'help', description: 'Show all available commands', mode: 'terminal' },
]

// (Its model list is a key, Ctrl+L, not a command: internal/ui/model/keys.go. The model menu presses
// it: agents.js pickModel.)
const CRUSH_BUILTINS = [
  { name: 'new', description: 'Start a new session', mode: 'fill' },
  { name: 'clear', description: 'Clear the current session', mode: 'fill' },
  { name: 'compact', description: 'Summarize session context', mode: 'fill' },
  { name: 'init', description: 'Initialize project instructions', mode: 'fill' },
  { name: 'sessions', description: 'Switch between sessions', mode: 'terminal' },
  { name: 'help', description: 'Show all available commands', mode: 'terminal' },
]

const GOOSE_BUILTINS = [
  { name: 'clear', description: 'Clear conversation history', mode: 'fill' },
  { name: 'compact', description: 'Summarize the conversation to free context', mode: 'fill' },
  { name: 'mode', description: 'Change Goose approval mode', mode: 'fill', hint: 'auto | approve | smart_approve | chat' },
  { name: 'plan', description: 'Create an execution plan before running tools', mode: 'fill', hint: 'task to plan' },
  { name: 'help', description: 'Show all available commands', mode: 'terminal' },
]

const DROID_BUILTINS = [
  { name: 'model', description: 'Switch the active model', mode: 'terminal' },
  { name: 'clear', description: 'Clear conversation history', mode: 'fill' },
  { name: 'compact', description: 'Summarize conversation context', mode: 'fill' },
  { name: 'cost', description: 'Show session token usage and cost', mode: 'terminal' },
  { name: 'mcp', description: 'Inspect MCP servers', mode: 'terminal' },
  { name: 'login', description: 'Sign in to Factory', mode: 'terminal' },
  { name: 'help', description: 'Show all available commands', mode: 'terminal' },
]

const VIBE_BUILTINS = [
  { name: 'model', description: 'Switch the active Mistral model', mode: 'terminal' },
  { name: 'clear', description: 'Clear conversation history', mode: 'fill' },
  { name: 'compact', description: 'Summarize conversation context', mode: 'fill' },
  { name: 'config', description: 'View or edit Mistral Vibe settings', mode: 'terminal' },
  { name: 'help', description: 'Show all available commands', mode: 'terminal' },
]

// Grok Build's (its user guide, 04-slash-commands). Not /resume or /fork: Chat stays on the
// conversation it was started in.
const GROK_BUILTINS = [
  { name: 'model', description: 'Switch the active Grok model', mode: 'terminal' },
  { name: 'effort', description: 'Set how hard it thinks', mode: 'terminal' },
  { name: 'new', description: 'Start a fresh conversation (clears context)', mode: 'fill' },
  { name: 'compact', description: 'Summarize the conversation to free context', mode: 'fill' },
  { name: 'context', description: 'Show what is using the context window', mode: 'terminal' },
  { name: 'rewind', description: 'Roll the conversation back to an earlier turn', mode: 'terminal' },
  { name: 'btw', description: 'Ask a quick side question without interrupting the main task', mode: 'fill', hint: 'your side question' },
  { name: 'usage', description: 'Credit usage and billing', mode: 'terminal' },
  { name: 'mcps', description: 'MCP servers and their status', mode: 'terminal' },
  { name: 'skills', description: 'Skills it can use', mode: 'terminal' },
  { name: 'memory', description: 'Browse and manage saved memories', mode: 'terminal' },
  { name: 'settings', description: 'Settings', mode: 'terminal' },
  { name: 'session-info', description: 'Sign-in, model and turn count of this conversation', mode: 'terminal' },
  { name: 'doctor', description: 'Check the terminal and the installation', mode: 'terminal' },
]

const GROK_CLI_BUILTINS = [
  { name: 'model', description: 'Switch the active Grok model', mode: 'terminal' },
  { name: 'clear', description: 'Clear conversation history', mode: 'fill' },
  { name: 'help', description: 'Show all available commands', mode: 'terminal' },
]

const CHAT_BUILTINS = [
  { name: 'model', description: 'Switch to another model (or /model auto)', mode: 'fill', hint: 'model name, number, or auto' },
  { name: 'models', description: 'List available models you can talk to', mode: 'fill' },
  { name: 'help', description: 'Show available chat commands', mode: 'fill' },
]

export const BUILTINS = {
  claude: CLAUDE_BUILTINS,
  codex: CODEX_BUILTINS,
  agy: AGY_BUILTINS,
  gemini: GEMINI_BUILTINS,
  copilot: COPILOT_BUILTINS,
  cursor: CURSOR_BUILTINS,
  opencode: OPENCODE_BUILTINS,
  qwen: QWEN_BUILTINS,
  aider: AIDER_BUILTINS,
  amp: AMP_BUILTINS,
  kiro: KIRO_BUILTINS,
  kimi: KIMI_BUILTINS,
  auggie: AUGGIE_BUILTINS,
  crush: CRUSH_BUILTINS,
  goose: GOOSE_BUILTINS,
  droid: DROID_BUILTINS,
  vibe: VIBE_BUILTINS,
  grok: GROK_BUILTINS,
  'grok-cli': GROK_CLI_BUILTINS,
  chat: CHAT_BUILTINS,
}

// A project's own commands are in its folder, often in Desktop or Documents, which macOS can hold
// a look into until you answer its permission prompt: read without blocking, so only this waits.
const exists = (p) => fs.promises.access(p).then(() => true, () => false)
const names = (dir) => fs.promises.readdir(dir).catch(() => []) // none when there's no such folder

// Parse YAML frontmatter including folded/literal multiline values (e.g. `description: >-`).
async function frontmatter(file) {
  try {
    const head = (await fs.promises.readFile(file, 'utf8')).slice(0, 4000)
    const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(head)
    if (!m) return {}
    const out = {}
    const lines = m[1].split(/\r?\n/)
    let multi = null
    for (const line of lines) {
      if (multi) {
        if (/^[ \t]+/.test(line)) {
          const piece = line.trim()
          if (piece) out[multi] = out[multi] ? `${out[multi]} ${piece}` : piece
          continue
        }
        if (line.trim() === '') continue
        multi = null
      }
      const kv = /^([\w-]+):\s*(.*)$/.exec(line)
      if (!kv) continue
      const val = kv[2].trim()
      if (/^[>|][+-]?$/.test(val)) {
        out[kv[1]] = ''
        multi = kv[1]
      } else {
        out[kv[1]] = val.replace(/^["']|["']$/g, '').trim()
      }
    }
    return out
  } catch { return {} }
}

async function scan(dir, source, prefix = '', { toml = false } = {}) {
  const skills = path.join(dir, 'skills')
  const commands = path.join(dir, 'commands')
  const prompts = path.join(dir, 'prompts')
  const [sk, cm, pr] = await Promise.all([names(skills), names(commands), names(prompts)])
  const fromSkills = await Promise.all(sk.map(async (d) => {
    const f = path.join(skills, d, 'SKILL.md')
    if (!(await exists(f))) return null
    const fm = await frontmatter(f)
    if (fm['user-invocable'] === 'false') return null
    return { name: prefix + (fm.name || d), description: (fm.description || '').slice(0, 220), source, mode: 'fill' }
  }))
  const mdFrom = async (base, list) => Promise.all(list.filter((f) => f.endsWith('.md')).map(async (f) => {
    const fm = await frontmatter(path.join(base, f))
    return { name: prefix + f.slice(0, -3), description: (fm.description || '').slice(0, 220), source, mode: 'fill', hint: fm['argument-hint'] || null }
  }))
  const fromCommands = await mdFrom(commands, cm)
  const fromPrompts = await mdFrom(prompts, pr)
  // Gemini CLI & Qwen Code custom commands live in commands/*.toml (and nested folders as group:name).
  let fromToml = []
  if (toml && cm.length) {
    const walkToml = async (cur, pre = '') => {
      const entries = await fs.promises.readdir(cur, { withFileTypes: true }).catch(() => [])
      const found = await Promise.all(entries.map(async (e) => {
        const full = path.join(cur, e.name)
        if (e.isDirectory()) return walkToml(full, `${pre}${e.name}:`)
        if (!e.name.endsWith('.toml')) return []
        try {
          const parsed = parseToml(await fs.promises.readFile(full, 'utf8'))
          return [{ name: prefix + pre + e.name.slice(0, -5), description: String(parsed.description || '').slice(0, 220), source, mode: 'fill' }]
        } catch { return [] }
      }))
      return found.flat()
    }
    fromToml = await walkToml(commands)
  }
  return [...fromSkills.filter(Boolean), ...fromCommands, ...fromPrompts, ...fromToml]
}

async function plugins() {
  const dir = claudeDir()
  let installed = {}
  let enabled = null
  try { installed = JSON.parse(fs.readFileSync(path.join(dir, 'plugins', 'installed_plugins.json'), 'utf8')).plugins || {} } catch { /* none */ }
  try { enabled = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')).enabledPlugins || null } catch { /* unknown */ }
  const out = []
  for (const [id, v] of Object.entries(installed)) {
    if (enabled && enabled[id] === false) continue
    const entry = Array.isArray(v) ? v[0] : v
    if (!entry?.installPath) continue
    out.push(scan(entry.installPath, 'plugin', `${id.split('@')[0]}:`))
  }
  return (await Promise.all(out)).flat()
}

// Per-provider custom skill/command folders (workspace project + machine-local global).
async function extrasFor(kind, cwd) {
  const h = home()
  const jobs = []
  const add = (dir, source, opts) => jobs.push(scan(dir, source, '', opts))
  if (kind === 'claude') {
    if (cwd) add(path.join(cwd, '.claude'), 'project')
    add(claudeDir(), 'skill')
    jobs.push(plugins())
  } else if (kind === 'agy') {
    if (cwd) {
      add(path.join(cwd, '.agents'), 'project')
      add(path.join(cwd, '.agent'), 'project')
    }
    add(path.join(h, '.gemini', 'config'), 'skill')
    add(path.join(h, '.gemini', 'antigravity-cli'), 'skill')
  } else if (kind === 'gemini') {
    if (cwd) {
      add(path.join(cwd, '.gemini'), 'project', { toml: true })
      add(path.join(cwd, '.agents'), 'project')
    }
    add(path.join(h, '.gemini'), 'skill', { toml: true })
  } else if (kind === 'codex') {
    if (cwd) {
      add(path.join(cwd, '.codex'), 'project')
      add(path.join(cwd, '.agents'), 'project')
    }
    add(path.join(h, '.codex'), 'skill')
    add(path.join(h, '.agents'), 'skill')
  } else if (kind === 'copilot') {
    if (cwd) {
      add(path.join(cwd, '.github'), 'project')
      add(path.join(cwd, '.agents'), 'project')
    }
  } else if (kind === 'cursor') {
    if (cwd) {
      add(path.join(cwd, '.cursor'), 'project')
      add(path.join(cwd, '.agents'), 'project')
    }
    add(path.join(h, '.cursor'), 'skill')
  } else if (kind === 'opencode') {
    if (cwd) {
      add(path.join(cwd, '.opencode'), 'project')
      add(path.join(cwd, '.agents'), 'project')
    }
    add(path.join(h, '.config', 'opencode'), 'skill')
  } else if (kind === 'qwen') {
    if (cwd) {
      add(path.join(cwd, '.qwen'), 'project', { toml: true })
      add(path.join(cwd, '.agents'), 'project')
    }
    add(path.join(h, '.qwen'), 'skill', { toml: true })
  }
  return (await Promise.all(jobs)).flat()
}

const cache = new Map() // key -> { at, value }
export function clearCache() { cache.clear() }

export async function list(kind = 'claude', cwd = '') {
  const key = `${kind}|${cwd}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < 30000) return hit.value
  const builtins = BUILTINS[kind] || []
  const extras = await extrasFor(kind, cwd)
  const seen = new Set()
  const commands = [
    ...builtins.map((c) => ({ ...c, source: 'built-in' })),
    ...extras,
  ].filter((c) => {
    if (!c?.name || seen.has(c.name)) return false
    seen.add(c.name)
    return true
  })
  const value = { kind, commands }
  cache.delete(key)
  cache.set(key, { at: Date.now(), value })
  while (cache.size > 32) cache.delete(cache.keys().next().value)
  return value
}
