// Every agent CLI Bridge AI knows, in one place (and the ones you add yourself, at the end: own,
// below). To add one, add an entry here: how to start it,
// how to tell from its screen that it's busy, and (optionally) where it keeps transcripts.
// Everything else (chat view, subagents, slash commands, the question card) switches on from
// the capabilities listed, and degrades to the terminal view for agents without them.
//
//   kind        id used in config and the API
//   label       shown in the UI
//   bin         the program to look for on PATH (first match wins)
//   start(o)    arguments for a fresh session; o = { sessionId, prompt }. Set promptArg: true when
//               start() puts the opening prompt on the command line; otherwise Bridge types it in
//               once the agent is up.
//   resume(id, { cwd })  arguments to reopen a session after a restart (built-in runtime), in the
//               folder it's started in (cwd)
//   continues   resume() takes no id: it goes on with the folder's last conversation, by its own
//               flag (--continue), for a CLI whose session ids Bridge AI can't read. Only on a restart.
//   moves       how its conversation goes on in another folder (Move to another folder…, index.js):
//               'copy', it keeps each folder's conversations apart, so its log is copied to the new
//               folder's first (movefolder.js); 'any', it finds them from any folder. Without it, a
//               conversation can't come along: it starts fresh there, if you say so.
//   sessionId   'assign': Bridge picks the id and passes it in start(); 'discover': read it from
//               the newest transcript file after launch (see transcripts.js)
//   busy        screen text that means it's working (checked on the last lines; busyLines: only
//               that many, for one whose working line is right over its box)
//   stop        the keys that stop a turn while it works (Stop in the message box), each sent on its
//               own, where Esc alone doesn't: Esc twice (Copilot CLI, OpenCode, Crush, Amp: one Esc
//               only cancels a step, or clears what's queued), or Ctrl+C (Cursor Agent, Droid, Aider,
//               Goose, which have no Esc for it). Without it, Esc does
//   pickModel   the keys that open its own model list, for one whose list is a key rather than a
//               command (Amp's Ctrl+S, Crush's Ctrl+L): { keys, label }. The model menu offers it, or
//               its /model command (commands.js), where Bridge AI can't switch its model itself
//   asks        screen text that means it waits on you (a permission it asks for), where its own
//               differs from the rest and would otherwise read as working (its busy text on it too);
//               looked for in its last 4 lines, where it asks
//   prompt      'screen': its questions and permission prompts are read as its card reads them
//               (questionParse.js promptUp): a menu at the foot of its screen, with no input box under
//               it, is waiting on you, whatever else it says; and no message's Enter goes while one is
//               up (promptsafe.js)
//   status      'osc7501': it says itself whether it works, waits on you or is done, in OSC 7501
//               (runtime/builtin.js), which then goes before what its screen says
//   env         variables it's started with, besides yours (Antigravity CLI's, to say its status)
//   waits       its own line right over its box that says it waits on you (asking.js)
//   dialog      the keys under a permission of its drawn over its chat, with its box still up under it
//   banner      what a check of its that waits beside its box says: its keys, not words of its reply
//   drawn       text on its screen once its box is up, for one whose box Bridge AI can't read: a message
//               sent before then is held, not typed where nothing takes it (runtime/builtin.js agentUp)
//   busyFromOutput  no such text: treat steady output you didn't type as working (built-in runtime)
//   herdr       herdr's own name for this agent, when herdr can start and track it natively
//   model(m)    arguments that pick a model (from your settings: agents.<kind>.model)
//   models      suggestions shown in Settings and the message box's model menu (any model the CLI
//               accepts can be typed)
//   switchModel switch a running agent's model in place, from the message box: { command(m), the
//               command typed into it; dflt: the name that goes back to its default }. Without it,
//               an agent with model() and resume() restarts on the new model, same conversation.
//   install     how to install it ({ npm } package, or a { unix, win } shell command)
//   madeBy      who makes it, where its name could be someone else's: { name }, said on its Set up
//               row; and for one that isn't made by who you'd think, { name, not } ({ pkg, not }: only
//               its npm package is known; { unknown, not }: not even that), said there however it is
//   grok        which of the programs called grok it is: 'xai' or 'other' (groks.js), told by what it
//               belongs to, never by its name. 'other' is listed only where one is found
//   effort(lvl) arguments that set how hard it thinks, for that session only (low … max, as
//               src/recommended.js lists them); Recommended Settings passes them
//   access(lvl, { dirs })  arguments for how much it may do without asking: 'ask' (its default:
//               before edits and commands), 'edits' (changes files freely, asks before commands),
//               'full' (nothing asked), and 'read' (reads and answers, nothing else: a bot's answers,
//               frontdesk.js), and 'change' (a bot's change: edits only in its own folder, a copy of
//               the repository, nothing else: botchanges.js), with dirs the other folders it may read
//               besides its own. Only flags
//               from each CLI's docs; agents without it always ask, and can't answer read-only.
//   versioned   access() is given its version too ({ version }: versionOf), for a flag only newer
//               ones take
//   confined    'read' keeps it to its own folder too: anything that would ask is refused instead,
//               and reading outside its folder would ask
//   login       arguments that sign it in, in a terminal tab Bridge AI opens (Sign in buttons);
//               [] for Gemini CLI, which signs in when it starts (index.js preselects Google)
//   caps        chat: a transcript Bridge can render; subagents; commands: a "/" menu;
//               questions: Claude-style pickers become clickable cards; inputBox: Bridge can
//               see what's typed in its prompt and avoid merging messages; typeAhead: a message
//               typed in while it works is taken without stopping what it's doing (it queues it,
//               or takes it in at its next step, as its docs or source say), so Send now types it
//               in at once; without it, Send now holds it first in line until the agent is free
//               (never Esc: what it's doing is stopped only by Stop)
//   submit      how a message goes in, where it differs from the rest (pasted, Enter 120 ms later):
//               enterAfter, the wait before Enter, past the time the CLI takes an Enter as part of
//               what was pasted (its source names it below); bracketed: pasted as one bracketed
//               paste even before the terminal has seen the CLI ask for that (the built-in runtime,
//               not on Windows); box: which reader in promptsafe.js tells what's typed in its input
//               box ('draft': a ❯ or › line between two rules; 'codex'), so Bridge sees the message
//               leave the box once Enter is pressed, and says so when it doesn't (without one, it's
//               sent as is); shown: Enter waits until the message shows in that box, and a message
//               that never does is said to have gone nowhere.
import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { IS_WIN, withNodeShim, nodeShimDir, dataFile, cacheFile, ensureDir, brewInstall, writeFileAtomic } from './paths.js'
import { hiddenAgent } from './labs.js'
import * as groks from './groks.js'
import * as netCerts from './netcerts.js'
import { readOwn, partsOf, isOwn } from '../shared/ownagents.js'
import { catalog as modelCatalog } from '../shared/model-catalog.js'

const ESC_INTERRUPT = /esc to (interrupt|cancel|stop)|ctrl\+c to (interrupt|cancel|stop)|press esc to stop/i
// Claude Code's working line: a spinner and a word ending in "…" ("✻ Infusing…", "✶ Pondering… (12s)").
// Newer versions dropped the "esc to interrupt" text; the finished line ("✻ Brewed for 8s") has no "…".
const CLAUDE_BUSY = new RegExp(`${ESC_INTERRUPT.source}|^\\s*[✻✳✶✢✽·*]\\s+[A-Z][\\w'-]*…`, 'im')

// Claude Code's permission rule for edits in its own folder and all below it: Edit(./ then two
// stars). (Written in two, so nothing reading this file takes it for a comment.)
const EDIT_HERE = 'Edit(./' + '**)'
// A bot's MCP servers for one run (botmcp.js runFolder): a folder of the desk's among the folders it's
// given (front-desk/mcp/<run>/), with the servers' config (config.json) and which of their tools it
// may use (rules.json: { allow, deny }), and Claude Code's own settings for the run (rules.json
// settings: its settings.json, KEPT_SETTINGS below with the rest of the run's: its Read rules, kept
// from what's hidden or named as keys in its folders, and a change's hook that checks each path it
// writes, given with --settings: keptFlags). Never a folder it may read: it comes out of dirs, and the
// rest stay as they were. Its files gone (Bridge AI started again since), it gives none.
const MCP_RUNS = dataFile('front-desk', 'mcp')
// A bot's session that may run commands (bash in rules.json, botmcp.js runFolder) has Bash among its
// tools only while its settings file holds it in Claude Code's sandbox, closed (sandboxClosed): read
// here, from the file it starts with, so a session started again (after an idle close, or Bridge AI
// started again: runtime/builtin.js keeps its folders) has exactly what it had, and one whose file
// is gone or says otherwise has no Bash at all.
// (Its file also keeps from its commands every variable that holds a key (credentials.envVars, deny),
// GitHub out of the network whatever is allowed (deniedDomains), Apple Events off, your home folder
// and the computer's other people's and drives unreadable (permissions.blockReadsOutsideWorkingDirectories):
// botmcp.js sandboxOf, runFolder. No allow rule of Bridge AI's lets a command run: the sandbox's own
// auto-allow does, for a command in it (autoAllowBashIfSandboxed, which holds in dontAsk too:
// code.claude.com/docs/en/sandboxing, Auto-allow mode), so a command the sandbox doesn't hold,
// because of a policy of your organization's Bridge AI can't read, is refused by dontAsk.)
// Commands (Bash) in bot sessions: off in this version, for every bot, whatever its settings say, so
// no session's agent ever has Bash among its tools. A security review found that a session's commands
// could still reach outside its copy (its top made a link, a command left running racing Bridge AI's
// own work in it, git in a repository's copy) and, on Linux, read other processes' environments; a
// later version brings commands back whole. What they'd run in stays, behind this one switch: the
// sandbox (botmcp.js sandboxOf, sandboxClosed and bashProblem here), botguard.mjs's command checks,
// botsessions.js stopShells. BRIDGE_TEST_BOT_COMMANDS=1 turns them on for the tests of that code only
// (test/suites), and only in a test's kit (BRIDGE_FIX_DRYRUN, as BRIDGE_HOOK_EXEC and
// BRIDGE_TEST_CAPTURE_TOKEN are), so a variable exported in a shell or set with launchctl setenv can't
// turn them on in a real install; Bridge AI never sets either.
export const COMMANDS = process.env.BRIDGE_TEST_BOT_COMMANDS === '1' && process.env.BRIDGE_FIX_DRYRUN === '1'
export const COMMANDS_OFF = 'Commands in bot sessions come in a later version'
// The tools a session with Full Access may use without asking: all of Claude Code's own (an unknown
// name here is one this version hasn't got).
export const FULL_TOOLS = ['Bash', 'BashOutput', 'KillShell', 'PowerShell', 'Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep', 'WebFetch', 'WebSearch', 'TodoWrite', 'Task', 'Agent']
export const sandboxClosed = (s) => {
  if (!COMMANDS) return false
  const x = s?.sandbox
  return !!x && x.enabled === true && x.failIfUnavailable === true && x.allowUnsandboxedCommands === false && x.autoAllowBashIfSandboxed === true
    && x.network?.strictAllowlist === true && Array.isArray(x.network?.allowedDomains) && x.filesystem?.disabled === false && !x.excludedCommands?.length
    && Array.isArray(x.filesystem?.denyRead) && x.filesystem.denyRead.length > 0
    && x.allowAppleEvents === false && (x.network?.deniedDomains || []).includes('github.com')
    && (x.credentials?.envVars || []).some((e) => e?.name === 'GITHUB_TOKEN' && e.mode === 'deny')
    && s.permissions?.blockReadsOutsideWorkingDirectories === true && !(s.permissions?.allow || []).some((r) => /^Bash(\(|$)/.test(String(r)))
    && (s.hooks?.PreToolUse || []).some((m) => /(^|\|)Bash(\||$)/.test(String(m.matcher || '')))
}
export function mcpOf(dirs = []) {
  const runs = (dirs || []).filter((d) => path.resolve(String(d)).startsWith(MCP_RUNS + path.sep))
  let mcp = null
  for (const d of runs) {
    try {
      const r = JSON.parse(fs.readFileSync(path.join(d, 'rules.json'), 'utf8'))
      const settings = r.settings && path.resolve(String(r.settings)) === path.join(d, 'settings.json') && fs.existsSync(path.join(d, 'settings.json')) ? path.join(d, 'settings.json') : null
      let bash = false
      if (r.bash === true && settings) { try { bash = sandboxClosed(JSON.parse(fs.readFileSync(settings, 'utf8'))) } catch { bash = false } }
      if (fs.existsSync(path.join(d, 'config.json'))) mcp = { config: path.join(d, 'config.json'), allow: (r.allow || []).map(String), deny: (r.deny || []).map(String), settings, bash, full: r.full === true && !!settings }
    } catch { /* gone: none */ }
  }
  return { dirs: (dirs || []).filter((d) => !runs.includes(d)), mcp }
}
// Its flags (allowed: with its own --allowedTools; a bot's change has put its tools in its own).
// Each takes a list, so another flag follows.
const mcpFlags = (m, { allowed = true } = {}) => (m
  ? ['--mcp-config', m.config, ...(allowed && m.allow.length ? ['--allowedTools', ...m.allow] : []), ...(m.deny.length ? ['--disallowedTools', ...m.deny] : [])]
  : [])
// A run kept to its folders (a bot's answer or change) works for someone other than you, in folders
// someone else may have written (a shared repository, a synced folder), and Bridge AI trusts them for
// it (delegate.js). So Claude Code loads only your own settings for it (--setting-sources user): none
// of a folder's own (.claude/settings.json, .claude/settings.local.json, .mcp.json, CLAUDE.md and its
// rules), whose allow rules, other folders, hooks or env would let it read more or run something here
// (code.claude.com/docs/en/permissions, What runs before you trust a folder). And Bridge AI's own
// settings for it in one file (--settings, a source of its own that --setting-sources doesn't leave
// out; Claude Code takes one, so it's given once): KEPT_SETTINGS, its file tools refusing a read
// outside its folders in any mode, whatever an allow rule says, yours too
// (permissions.blockReadsOutsideWorkingDirectories). A run with a folder of the desk's (botmcp.js
// runFolder) has its own file there, KEPT_SETTINGS with the rest of its settings (a change's hook);
// any other, KEPT_FILE, KEPT_SETTINGS alone. Your own hooks still run (herdr's, that say how it's
// doing, are among them).
export const KEPT_SETTINGS = { permissions: { blockReadsOutsideWorkingDirectories: true } }
export const KEPT_FILE = dataFile('front-desk', 'claude-settings.json')
const keptFlags = (m) => ['--setting-sources', 'user', '--settings', m?.settings || KEPT_FILE]
// The file, written as KEPT_SETTINGS has it (before a kept run starts, and as Bridge AI starts, for
// one started again then). Throws when it can't be.
export function writeKeptSettings() {
  const text = `${JSON.stringify(KEPT_SETTINGS, null, 2)}\n`
  try { if (fs.readFileSync(KEPT_FILE, 'utf8') === text) return KEPT_FILE } catch { /* not there yet */ }
  fs.mkdirSync(path.dirname(KEPT_FILE), { recursive: true })
  writeFileAtomic(KEPT_FILE, text)
  return KEPT_FILE
}

// An agent's fallback models from shared/model-catalog.json (live CLIs like agy, gemini and
// opencode also report their current list through modelsFor).
const cliCat = modelCatalog().cliFallbacks || {}
const CLAUDE_MODELS = [...(cliCat.claude || ['opus', 'sonnet', 'haiku', 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-fable-5-2'])]
const CODEX_MODELS = [...(cliCat.codex || ['gpt-6.2-sol', 'gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6-luna'])]
const GEMINI_MODELS = [...(cliCat.gemini || ['gemini-4-neon', 'gemini-4-carbon', 'gemini-4-hydrogen'])]
const AGY_MODEL_LIST = (cliCat.agy || []).map((x) => (Array.isArray(x) ? x : [x, x]))
export const AGY_MODELS = AGY_MODEL_LIST.map(([id]) => id)
export const AGY_MODEL_LABELS = Object.fromEntries(AGY_MODEL_LIST)
const GROK_MODELS = [...(cliCat.grok || ['grok-4.7', 'grok-4.6', 'grok-4.5'])]
const KIMI_MODELS = [...(cliCat.kimi || ['kimi-k3.1-pro', 'kimi-k3'])]
const VIBE_MODELS = [...(cliCat.vibe || ['mistral-large-latest', 'mistral-small-latest'])]

// Strip ANSI/OSC escape sequences before parsing CLI model list output.
// eslint-disable-next-line no-control-regex
const stripAnsi = (s) => String(s || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\][^\x07]*(\x07|\x1b\\)/g, '')

// Parse `agy models` output ("id   Display Name" lines, after any carriage-return spinner frames).
export function parseAgyModels(stdout) {
  const models = []
  const labels = {}
  const seen = new Set()
  for (const raw of stripAnsi(stdout).split('\n')) {
    const line = raw.replace(/\r+$/, '').split('\r').pop().trim()
    const m = /^([A-Za-z0-9][A-Za-z0-9._:/[\]-]{1,99})\s{2,}(.+)$/.exec(line)
    if (!m) continue
    const id = m[1].trim()
    const label = m[2].trim()
    if (!id || !label || seen.has(id)) continue
    seen.add(id)
    models.push(id)
    labels[id] = label
  }
  return { models, labels }
}

// Parse `gemini --list-models` output ("model-id (Display Name)" header lines; skips "auto").
export function parseGeminiModels(stdout) {
  const models = []
  const labels = {}
  const seen = new Set()
  for (const raw of stripAnsi(stdout).split('\n')) {
    const line = raw.replace(/\r+$/, '').split('\r').pop().trim()
    const m = /^([a-z0-9][a-z0-9._-]{1,99})\s+\(([^)]+)\)$/.exec(line)
    if (!m) continue
    const id = m[1].trim()
    const label = m[2].trim()
    if (!id || id === 'auto' || seen.has(id)) continue
    seen.add(id)
    models.push(id)
    if (label && label !== id) labels[id] = label
  }
  return { models, labels }
}

// Parse `grok models` output (Grok Build): a list under "Available models:", one a line after a bullet,
// the default marked ("* grok-4.7 (default)"); what's before it says how you're signed in.
export function parseGrokModels(stdout) {
  const lines = stripAnsi(stdout).split(/\r?\n/)
  const from = lines.findIndex((l) => /^\s*Available models:/i.test(l))
  const models = []
  if (from >= 0) {
    for (const l of lines.slice(from + 1)) {
      const m = /^\s*[*•-]\s+([A-Za-z0-9][A-Za-z0-9._:/[\]-]{1,99})(?:\s+\(.*\))?\s*$/.exec(l)
      if (m && !models.includes(m[1])) models.push(m[1])
    }
  }
  return { models, labels: {} }
}

// Parse generic line-based CLI model lists (e.g. `opencode models`: "provider/model" or "id   Name").
export function parseCliModels(stdout) {
  const paired = parseAgyModels(stdout)
  if (paired.models.length) return paired
  const models = []
  const labels = {}
  const seen = new Set()
  for (const raw of stripAnsi(stdout).split('\n')) {
    const line = raw.replace(/\r+$/, '').split('\r').pop().trim()
    if (!line || /\s/.test(line) || !/^[A-Za-z0-9][A-Za-z0-9._:/@-]{1,99}$/.test(line)) continue
    if (!/[/.:-]/.test(line) || seen.has(line)) continue
    seen.add(line)
    models.push(line)
  }
  return { models, labels }
}

// Antigravity CLI's flags for how much it may do (its entry in AGENTS says what each allows).
// version: its own (versionOf). Its sandbox and --settings only from 1.5.29: its changelog has its
// sandbox reading ~/.config and ~/.git-credentials before 1.5.10, accept-edits reaching .git, .env and
// ~/.gemini before 1.5.24, and deny and ask rules got round through symlinks before 1.5.29. Not on
// Windows, where it's started through PowerShell 5.1, which drops the quotes in --settings' JSON
// (runtime/spawn.js): there, and before 1.5.29, as before (accept-edits alone, every command asked).
export const AGY_SANDBOX_MIN = '1.5.29'
export function agyAccess(lvl, { version = null } = {}) {
  const settings = !IS_WIN && !!version && atLeast(version, AGY_SANDBOX_MIN)
  if (lvl === 'edits') return ['--mode', 'accept-edits', ...(settings ? ['--sandbox', '--settings', JSON.stringify({ toolPermission: 'proceed-in-sandbox', artifactReviewPolicy: 'always-proceed' })] : [])]
  if (lvl === 'full') return ['--dangerously-skip-permissions', ...(settings ? ['--settings', JSON.stringify({ artifactReviewPolicy: 'always-proceed' })] : [])]
  return []
}

export const AGENTS = [
  {
    kind: 'claude', label: 'Claude Code', model: (m) => ['--model', m], models: CLAUDE_MODELS,
    // --effort is for that session only: unlike /effort typed in it, it's never kept in Claude Code's settings.
    effort: (lvl) => ['--effort', lvl],
    // Its own /model (code.claude.com/docs/en/model-config): "default" clears the override.
    switchModel: { command: (m) => `/model ${m}`, dflt: 'default' }, install: { unix: 'curl -fsSL https://claude.ai/install.sh | bash', win: 'powershell -ExecutionPolicy ByPass -c "irm https://claude.ai/install.ps1 | iex"', npm: '@anthropic-ai/claude-code', brew: '--cask claude-code' }, bin: ['claude'], herdr: 'claude', usage: 'claude',
    sessionId: 'assign',
    start: ({ sessionId, prompt }) => [...(sessionId ? ['--session-id', sessionId] : []), ...(prompt ? [prompt] : [])], promptArg: true,
    // (--resume looks only in the folder it's started in: one moved there has its log copied first.)
    resume: (id) => ['--resume', id], moves: 'copy',
    // read: its tools cut to Read, Grep and Glob (nothing that edits, runs a command, fetches a page
    // or starts a subagent), no MCP servers, and anything that would ask refused rather than asked
    // (dontAsk), which is what reading outside its folder would do. The other folders it may read
    // are working directories too (--add-dir), read without asking as its own is, and nothing
    // beyond them. --tools and --add-dir each take a list, so a flag follows each before anything
    // else can (the opening message would be read as a folder).
    // change: a bot's change (botchanges.js), in its own copy of a repository: Read, Grep and Glob,
    // and Edit and Write allowed without asking only inside its folder (an Edit rule for its folder
    // and all in it, which covers every tool that edits), anything else refused (dontAsk), so it
    // can't run a command, fetch a page or edit outside it; the other folders it may read added as
    // for read. A bot's change to files in its write folders (botwrite.js) is the same in a staging
    // copy of them, with the PreToolUse hook in its settings besides: it checks every path it writes,
    // and refuses one outside its copy, whatever your own settings allow.
    // Either way a bot's MCP servers, when it has some (mcpOf below): only those, --mcp-config with
    // --strict-mcp-config, and of their tools only the ones allowed for whoever asked (--allowedTools);
    // the rest refused by dontAsk, and named in --disallowedTools too where they're known. And only
    // your own settings and Bridge AI's for it, never its folders' own, Bridge AI's in one file given
    // once (keptFlags above: its run's own, else KEPT_FILE).
    access: (lvl, o = {}) => {
      if (lvl !== 'read' && lvl !== 'change' && lvl !== 'owner') return lvl === 'edits' ? ['--permission-mode', 'acceptEdits'] : lvl === 'full' ? ['--permission-mode', 'bypassPermissions'] : []
      const { dirs, mcp } = mcpOf(o.dirs)
      const add = dirs.length ? ['--add-dir', ...dirs] : []
      // A bot's session for you alone, its When You Ask: Full Access on (frontdesk.js): as your own
      // Claude Code in its folders, every tool of its own allowed (FULL_TOOLS, Bash among them, no
      // sandbox) and nothing asked (dontAsk: what isn't allowed, an ask rule of yours, a protected path,
      // a removal of a critical path, a question for you, is refused rather than waiting on a prompt
      // nobody sees), with its MCP servers and Bridge AI's tools for it, your own settings and its run's
      // file (its hooks: a push held for you, a copy of each file before an edit for Undo). Only for a
      // run whose file Bridge AI wrote for it so (rules.json full); else it only reads.
      if (lvl === 'owner') {
        if (!mcp?.full) return ['--tools', 'Read,Grep,Glob', ...add, ...mcpFlags(mcp), '--permission-mode', 'dontAsk', '--strict-mcp-config', ...keptFlags(mcp)]
        return ['--allowedTools', ...FULL_TOOLS, ...mcp.allow, ...add, ...mcpFlags(mcp, { allowed: false }), '--permission-mode', 'dontAsk', '--strict-mcp-config', ...keptFlags(mcp)]
      }
      // (A session's commands: Bash, only while its settings file keeps it in Claude Code's sandbox,
      // closed, sandboxClosed. Never allowed by a rule of ours: run by the sandbox's auto-allow, so
      // one it doesn't hold is refused (dontAsk).)
      const bash = mcp?.bash ? ',Bash' : ''
      return lvl === 'read' ? ['--tools', `Read,Grep,Glob${bash}`, ...add, ...mcpFlags(mcp), '--permission-mode', 'dontAsk', '--strict-mcp-config', ...keptFlags(mcp)]
        : ['--tools', `Read,Grep,Glob,Edit,Write${bash}`, '--allowedTools', EDIT_HERE, ...(mcp ? mcp.allow : []), ...add, ...mcpFlags(mcp, { allowed: false }), '--permission-mode', 'dontAsk', '--strict-mcp-config', ...keptFlags(mcp)]
    },
    confined: true,
    // A copy of a conversation under a new id (the original stays as it is).
    fork: (id, newId) => ['--resume', id, '--fork-session', ...(newId ? ['--session-id', newId] : [])],
    busy: CLAUDE_BUSY,
    // typeAhead: takes messages while it works (queues or folds them in itself), like typing in its
    // terminal. rewind: Bridge AI can edit a sent message through its Rewind list. btw: /btw side questions.
    // undo: that rewind can restore files too, so Chat offers "Undo this reply".
    caps: { chat: true, subagents: true, commands: true, questions: true, inputBox: true, typeAhead: true, rewind: true, undo: true, btw: true, fork: true },
    submit: { box: 'draft' },
  },
  {
    // Its installer ends by asking "Start Codex now? [y/N]", which waits forever in an install tab
    // nobody is looking at: CODEX_NON_INTERACTIVE says no.
    kind: 'codex', label: 'Codex', model: (m) => ['--model', m], models: CODEX_MODELS, install: { unix: 'curl -fsSL https://chatgpt.com/codex/install.sh | CODEX_NON_INTERACTIVE=1 sh', win: '$env:CODEX_NON_INTERACTIVE=\'1\'; powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"', npm: '@openai/codex', brew: '--cask codex' }, bin: ['codex'], herdr: 'codex', usage: 'codex',
    sessionId: 'discover',
    start: ({ prompt }) => (prompt ? [prompt] : []), promptArg: true,
    // Its sessions are kept for every folder together, and each remembers the last folder it worked
    // in: resumed in another without -C, Codex asks which of the two to work in, or takes the old one
    // when its settings say so (tui.resume_cwd; codex-rs/tui/src/session_resume.rs). -C is the folder
    // Bridge AI starts it in, as it shows it, so it never asks (and one moved goes on there).
    resume: (id, { cwd } = {}) => ['resume', id, ...(cwd ? ['-C', cwd] : [])], moves: 'any',
    // read: its read-only sandbox, never asking (what it runs can read anywhere, but write nothing
    // and reach no network), so it isn't confined to its folder, and needs no other folders named.
    access: (lvl) => (lvl === 'edits' ? ['--sandbox', 'workspace-write', '--ask-for-approval', 'on-request'] : lvl === 'full' ? ['--dangerously-bypass-approvals-and-sandbox'] : lvl === 'read' ? ['--sandbox', 'read-only', '--ask-for-approval', 'never'] : []),
    // How hard it thinks, for that session only: its model_reasoning_effort, set on its command line
    // (-c), never in its config.toml. Its levels have the same names as Bridge AI's, low to max
    // (codex-rs/protocol/src/openai_models.rs ReasoningEffort, 0.174); /model changes it as it runs.
    // (A -c setting has it run in its own process rather than through its shared background server,
    // as --no-daemon does: codex-rs/tui/src/daemon_startup.rs. Its log is written the same way.)
    effort: (lvl) => ['-c', `model_reasoning_effort="${lvl}"`],
    fork: (id) => ['fork', id],
    busy: ESC_INTERRUPT,
    caps: { chat: true, commands: true, typeAhead: true, fork: true, rewind: true },
    // Codex takes an Enter it reads among a paste's keys (8 ms apart; 120 ms on from the last, the
    // wait Bridge AI had) as a newline, so a message could stay in its box unsent
    // (codex-rs/tui/src/bottom_pane/paste_burst.rs). A bracketed paste is one event to it whatever
    // its mode (its terminal library reads one either way), and Enter goes once the message shows.
    submit: { box: 'codex', shown: true, bracketed: true, enterAfter: 300 },
  },
  // Chat from their own logs (otherlogs.js): the session they start is found after launch.
  // Gemini CLI takes an Enter within 40 ms of a paste as a newline, and one within 30 ms of a key
  // (packages/cli/src/ui/components/InputPrompt.tsx, contexts/KeypressContext.tsx); the 40 ms end on
  // a timer, which runs late while it draws a long paste, so Enter waits longer.
  // A message typed while it works waits in its own queue and goes when it's free (packages/cli/src/ui/
  // hooks/useMessageQueue.ts): typeAhead.
  { kind: 'gemini', label: 'Gemini CLI', dialog: /^[\s│]*(?:●\s*)?\d\.\s+No, suggest changes \(esc\)/m, model: (m) => ['-m', m], models: GEMINI_MODELS, modelList: { args: ['--list-models'], parse: parseGeminiModels, cache: 'gemini-models.json' }, install: { npm: '@google/gemini-cli', brew: 'gemini-cli' }, bin: ['gemini'], herdr: 'gemini', start: ({ prompt }) => (prompt ? ['-i', prompt] : []), promptArg: true, busy: ESC_INTERRUPT, asks: /Allow execution|Do you want to|waiting for (?:your )?approval|Enter to confirm/i, sessionId: 'discover', resume: (id) => ['--resume', id], access: (lvl) => (lvl === 'edits' ? ['--approval-mode', 'auto_edit'] : lvl === 'full' ? ['--approval-mode', 'yolo'] : []), login: [], caps: { chat: true, subagents: true, commands: true, questions: true, typeAhead: true }, submit: { enterAfter: 250 } },
  // Google's Antigravity CLI: what Google AI plans moved to when Gemini CLI stopped serving them (18
  // June 2026; Gemini CLI goes on for API keys and Code Assist licences). It signs in in the browser
  // the first time it starts. Chat from the transcript it writes for each conversation (otherlogs.js;
  // antigravity.google/docs/hooks), found once it has one, and from its terminal until then
  // (termchat.js); --conversation <id> opens one again (antigravity.google/docs/cli/conversations).
  // Its status: "esc to cancel" right over its box while a turn runs (its last lines: busyLines),
  // which its permission prompt shows too, at its foot (asks: "Run this command?", "↑/↓ Navigate ·
  // tab Amend"; github.com/google-antigravity/antigravity-cli, issues 1492 and 1560), and its own
  // OSC 7501 reports (working, blocked, done), which it sends with AGY_CLI_OSC7501=on (its
  // changelog, 1.4.0). A message typed while it works waits in its queue ("▸ … (alt+m to send
  // immediately)", issue 1804) until the turn ends, never stopping it: typeAhead. It takes a
  // bracketed paste as one (Bubble Tea); how long it counts keys after a paste as part of it isn't
  // said (changelog 1.1.14), so Enter waits 300 ms.
  // How much it may do without asking (antigravity.google/docs/cli/modes, /permissions, /sandbox,
  // /settings, /reference), by its documented flags and settings only:
  //   Edit freely: --mode accept-edits (files made or changed in its workspace without asking),
  //     --sandbox (its commands in its terminal sandbox: writes only to the workspace, temporary
  //     folders and build caches, no network, ~/.ssh, .env and the like out of reach) and, for that
  //     session only (--settings, never written to its settings.json), toolPermission
  //     proceed-in-sandbox (a command that runs inside the sandbox runs without asking; one that has
  //     to leave it asks) and artifactReviewPolicy always-proceed (it doesn't stop for you to review
  //     a plan it writes). So reads, edits, tests, builds and git status or diff in the project go on
  //     by themselves, and a push, an install from the network, a change or delete outside the
  //     project, or anything touching secrets asks. Not its Auto mode: Auto's own reviewer lets
  //     package installs from a registry and edits in other repositories outside the project through
  //     without asking (its changelog, 1.5.x). Your own allow, ask and deny rules still hold. Where
  //     its sandbox isn't there (Linux without unprivileged user namespaces), proceed-in-sandbox asks
  //     before every command, as accept-edits alone does. Only from 1.5.29, and not on Windows
  //     (agyAccess): before that, with its version unknown, or on Windows, accept-edits alone.
  //     What its sandbox lets a command do, as its docs say (docs/cli/sandbox): write in the
  //     workspace, temporary folders, common build caches and the paths in your write_file allow
  //     rules; reach the network only at the domains in your read_url allow rules. And for that
  //     session, toolPermission is Bridge AI's, over your own (strict too).
  //   Full access: --dangerously-skip-permissions (its denylist and your deny rules still hold), and
  //     from 1.5.29 plans not stopped for review (that flag no longer covers them: changelog 1.3.2).
  //   Ask first: nothing, so its own default mode, as each agent's Ask first is (Auto since 1.5.7,
  //     where it's offered; Default elsewhere, or as your /config says).
  { kind: 'agy', label: 'Antigravity CLI', model: (m) => ['--model', m], models: AGY_MODELS, modelLabels: AGY_MODEL_LABELS, modelList: { args: ['models'], parse: parseAgyModels, cache: 'agy-models.json' }, effort: (lvl) => ['--effort', lvl], install: { unix: 'curl -fsSL https://antigravity.google/cli/install.sh | bash', win: 'powershell -ExecutionPolicy ByPass -c "irm https://antigravity.google/cli/install.ps1 | iex"' }, bin: ['agy'], start: ({ prompt }) => (prompt ? ['-i', prompt] : []), promptArg: true, sessionId: 'discover', resume: (id) => ['--conversation', id], busy: ESC_INTERRUPT, busyLines: 8, asks: /(?:ctrl\+k|\^k|⌃k)\b[^\n]{0,30}\b(?:approve|allow|confirm|accept)|(?:alt\+j|⌥j)\b[^\n]{0,30}\b(?:jump|approve|review|next)|waiting for (?:your )?approval|pending approval/i, banner: /(?:ctrl\+k|\^k|⌃k)\b[^\n]{0,30}\b(?:approve|allow|confirm|accept)|(?:alt\+j|⌥j)\b[^\n]{0,30}\b(?:jump|approve|review|next)/i, prompt: 'screen', status: 'osc7501', env: { AGY_CLI_OSC7501: 'on' }, access: agyAccess, versioned: true, login: [], caps: { chat: true, subagents: true, commands: true, questions: true, typeAhead: true, carryOn: true }, submit: { bracketed: true, enterAfter: 300 } },
  // Grok Build, xAI's own (docs.x.ai/build; its source, github.com/xai-org/grok-build). Its installer
  // needs nothing else here. It links grok and agent into ~/.local/bin or /usr/local/bin over whatever
  // has those names, and puts its folder first in your shell's PATH: so where something of yours
  // answers to either, beside runs it without your shell's name and with only the system's folders on
  // its PATH, and it stays in ~/.grok/bin, which is where Bridge AI starts it from (groks.js).
  // Its flags (docs.x.ai/build/cli/reference): --session-id names a new conversation, a first message
  // goes last, --resume opens one again, with --fork-session a copy; --model; --effort (a model that
  // takes none ignores it); --permission-mode acceptEdits, file edits without asking and commands
  // asked (docs.x.ai/build/enterprise), and --always-approve. No 'read': what limits its tools works
  // only without its screen (user guide, 14-headless-mode), so it can't answer for a bot.
  // Ctrl+C stops a turn, never Esc, and Enter while it works queues the message (user guide,
  // 03-keyboard-shortcuts): stop, typeAhead. Its status is its line over its box: a spinner while it
  // works, a filled diamond while it waits on you, [stop] at the end of either (views/turn_status.rs);
  // a permission or a question takes its box's place, with its last answer and its keys at the foot
  // (views/permission_view.rs; app/agent_view/render.rs, the hints).
  // Before its box is up it can ask you to sign in, to accept a notice, or whether you trust a folder
  // with instructions or settings for agents in it (views/welcome/mod.rs, consent.rs): a menu ending in
  // No, quit (n) or Quit (q). All of those are yours to answer, in its terminal.
  // Chat from the log it writes for each conversation (otherlogs.js; user guide, 17-sessions).
  {
    kind: 'grok', label: 'Grok Build', grok: 'xai', madeBy: { name: 'xAI' }, model: (m) => ['--model', m], models: GROK_MODELS, modelList: { args: ['models'], parse: parseGrokModels, cache: 'grok-models.json' }, effort: (lvl) => ['--effort', lvl],
    install: { unix: 'curl -fsSL https://x.ai/cli/install.sh | bash', beside: 'curl -fsSL https://x.ai/cli/install.sh | env SHELL= PATH=/usr/bin:/bin:/usr/sbin:/sbin bash', win: 'powershell -ExecutionPolicy ByPass -c "irm https://x.ai/cli/install.ps1 | iex"' },
    bin: ['grok'], herdr: 'grok', sessionId: 'assign',
    start: ({ sessionId, prompt }) => [...(sessionId ? ['--session-id', sessionId] : []), ...(prompt ? [prompt] : [])], promptArg: true,
    resume: (id) => ['--resume', id],
    fork: (id, newId) => ['--resume', id, '--fork-session', ...(newId ? ['--session-id', newId] : [])],
    access: (lvl) => (lvl === 'edits' ? ['--permission-mode', 'acceptEdits'] : lvl === 'full' ? ['--always-approve'] : []),
    busy: /^\s*[⠋⠙⠹⠸⠼⠴⠦⠧]\s+\S.*…|^\s*[^\s◆♦]\s+\S.*\[stop\]\s*$/m,
    asks: /^\s*[◆♦]\s.*\[stop\]\s*$|No, reject \(type to add feedback\)|\bnext (?:answer|option)\b|\bNo, quit\s+n\s*$|\bQuit\s+q\s*$|^\s*Waiting for (?:login to complete|approval)\.\.\.\s*$/m,
    waits: /^\s*[◆♦]\s.*\[stop\]\s*$/,
    stop: ['ctrl+c'], login: ['login'],
    caps: { chat: true, commands: true, typeAhead: true, fork: true },
  },
  // A grok that isn't xAI's, from before Bridge AI set up xAI's or installed by hand: found and started
  // as it always was, never installed or removed by Bridge AI, and said not to be xAI's.
  { kind: 'grok-cli', label: 'Grok CLI', grok: 'other', model: (m) => ['--model', m], models: GROK_MODELS, bin: ['grok'], start: () => [], busy: ESC_INTERRUPT, caps: { commands: true } },
  // Cursor Agent: Ctrl+C stops a turn (its prompt's "ctrl+c to stop"); Esc never does: stop.
  { kind: 'cursor', label: 'Cursor Agent', model: (m) => ['--model', m], models: [], install: { unix: 'curl https://cursor.com/install -fsS | bash' }, bin: ['cursor-agent'], herdr: 'cursor', start: () => [], busy: ESC_INTERRUPT, stop: ['ctrl+c'], sessionId: 'discover', resume: (id) => ['--resume', id], login: ['login'], caps: { chat: true, commands: true } },
  // Copilot CLI takes a message sent while it works as steering, at its next step, without stopping
  // (docs.github.com/en/copilot/how-tos/copilot-cli/use-copilot-cli/steer-agents): typeAhead.
  // One Esc cancels its current step, two stop the turn (docs.github.com/en/copilot/reference/copilot-cli-
  // reference/cli-command-reference): stop.
  { kind: 'copilot', label: 'GitHub Copilot CLI', install: { unix: 'curl -fsSL https://gh.io/copilot-install | bash', win: 'winget install GitHub.Copilot', npm: '@github/copilot', brew: 'copilot-cli' }, bin: ['copilot'], start: () => [], busy: ESC_INTERRUPT, stop: ['esc', 'esc'], sessionId: 'discover', resume: (id) => ['--resume', id], login: ['login'], caps: { chat: true, commands: true, typeAhead: true } },
  // OpenCode puts a paste in its box only after looking whether it's a file's path, and an Enter
  // before then sends nothing (packages/tui/src/component/prompt/index.tsx, pasteInputText). A
  // message sent while it works goes in before its next call to the model (its session inbox,
  // packages/schema/src/session-inbox.ts): typeAhead.
  // Esc twice within 5 s stops a turn (its docs, cli/keybinds): stop.
  // While it works its last line has "esc interrupt"; a permission it asks for (Allow once, Allow
  // always, Reject) and a question have their keys there instead (1.19.6): busy, asks. Its first
  // message goes on its command line (--prompt, sent once it's ready); what's typed before its box is
  // drawn, seconds on a busy computer, is lost without a word: drawn ("ctrl+p commands", at its foot).
  { kind: 'opencode', label: 'OpenCode', model: (m) => ['--model', m], models: [], modelList: { args: ['models'], parse: parseCliModels, cache: 'opencode-models.json' }, install: { npm: 'opencode-ai' }, bin: ['opencode'], start: ({ prompt }) => (prompt ? ['--prompt', prompt] : []), promptArg: true, drawn: /\bctrl\+p\b/, busy: /\besc (?:again )?(?:to )?interrupt/i, asks: /⇆ select\s+enter confirm|enter (?:confirm|submit|toggle)\s+esc dismiss/, stop: ['esc', 'esc'], login: ['auth', 'login'], caps: { commands: true, typeAhead: true }, submit: { enterAfter: 300 } },
  // Amp: Enter while it works steers it after its current step; Esc twice stops it
  // (ampcode.com/docs/cli/keybindings): typeAhead, stop. Its model selector is Ctrl+S, not a command
  // (ampcode.com/docs/model-selector): pickModel.
  { kind: 'amp', label: 'Amp', install: { npm: '@sourcegraph/amp' }, bin: ['amp'], start: () => [], busy: ESC_INTERRUPT, stop: ['esc', 'esc'], pickModel: { keys: ['ctrl+s'], label: 'Ctrl+S' }, login: ['login'], caps: { commands: true, typeAhead: true } },
  // Qwen Code drops an Enter within 500 ms of a paste on Windows and on Node.js before 20
  // (packages/cli/src/ui/components/InputPrompt.tsx, its paste workaround). Enter while it works
  // takes the message in at its next tool's end (docs/users/reference/keyboard-shortcuts.md): typeAhead.
  { kind: 'qwen', label: 'Qwen Code', install: { npm: '@qwen-code/qwen-code' }, bin: ['qwen'], start: ({ prompt }) => (prompt ? ['-i', prompt] : []), promptArg: true, busy: ESC_INTERRUPT, sessionId: 'discover', resume: (id) => ['--resume', id], caps: { chat: true, commands: true, typeAhead: true }, submit: { enterAfter: 650 } },
  // Aider's /model switches its main model in place (aider.chat/docs/usage/commands.html). It asks
  // for bracketed paste only while its prompt waits, and a line break typed bare sends what's before
  // it (prompt_toolkit reads LF as Enter): so always bracketed, which prompt_toolkit reads either way.
  // Ctrl+C stops its reply (aider/coders/base_coder.py); Esc isn't bound: stop.
  { kind: 'aider', label: 'Aider', model: (m) => ['--model', m], models: [], switchModel: { command: (m) => `/model ${m}` }, install: { unix: 'python3 -m pip install aider-install && aider-install', win: 'py -m pip install aider-install; aider-install' }, bin: ['aider'], start: () => [], busyFromOutput: true, stop: ['ctrl+c'], caps: { commands: true }, submit: { bracketed: true } },
  // Ctrl+C stops a reply (goose-cli session/mod.rs), and on an empty line ends the session, so it's
  // sent only while it works (index.js, Stop).
  { kind: 'goose', label: 'Goose', install: { unix: 'curl -fsSL https://github.com/block/goose/releases/download/stable/download_cli.sh | bash' }, bin: ['goose'], start: () => ['session'], busy: ESC_INTERRUPT, stop: ['ctrl+c'], login: ['configure'], caps: { commands: true } },
  { kind: 'muse', label: 'Muse Code (Meta)', install: { unix: 'curl -fsSL https://dev.meta.ai/install.sh | bash' }, bin: ['muse'], start: () => [], busy: ESC_INTERRUPT, caps: {} },
  // Crush makes a long paste (over 10 lines) an attachment in the background, and an Enter before
  // it's there sends nothing (internal/ui/model/ui.go, handlePasteMsg). What's sent while it works is
  // queued and taken in at its next step (internal/agent/agent.go): typeAhead.
  // Esc twice within 2 s stops a turn; one clears what's queued (internal/ui/model/ui.go): stop. Its
  // model list is Ctrl+L (internal/ui/model/keys.go): pickModel.
  { kind: 'crush', label: 'Crush', dialog: /\bPermission Required\b|←\/→\s+choose\b/, install: { npm: '@charmland/crush' }, bin: ['crush'], start: () => [], busy: ESC_INTERRUPT, stop: ['esc', 'esc'], pickModel: { keys: ['ctrl+l'], label: 'Ctrl+L' }, login: ['login'], caps: { commands: true, typeAhead: true }, submit: { enterAfter: 300 } },
  // The ones below say how to go on with a folder's last conversation, but not by an id Bridge AI can
  // read: continues, so resume() takes no id, and a restart (built-in runtime) starts each again in
  // its folder's last conversation. No chat view yet: where they keep conversations isn't documented.
  // Kiro CLI (AWS, after Amazon Q Developer CLI): its chat, with the first question as its last
  // argument and still on its screen; --resume, the previous conversation from this folder
  // (kiro.dev/docs/reference/cli-commands: kiro-cli chat [OPTIONS] [INPUT], --resume, kiro-cli login;
  // macOS, Linux and Windows 11: kiro.dev/docs/getting-started/installation). Its options are
  // chat's, after it, so no model or access flags here.
  // A message sent while it works steers it at its next safe point (kiro.dev/docs/cli/chat/queue-steering): typeAhead.
  { kind: 'kiro', label: 'Kiro CLI', install: { unix: 'curl -fsSL https://cli.kiro.dev/install | bash' }, bin: ['kiro-cli'], start: ({ prompt }) => ['chat', ...(prompt ? [prompt] : [])], promptArg: true, resume: () => ['chat', '--resume'], continues: true, busy: ESC_INTERRUPT, login: ['login'], caps: { commands: true, typeAhead: true } },
  // Kimi Code (Moonshot AI; More Models, as Moonshot's models are: labs.js). Nothing on its command
  // line opens its screen with a first message (-p runs one and exits), so it's typed in; --continue,
  // the newest session in this folder; --model; kimi login, a device code
  // (moonshotai.github.io/kimi-code/en/reference/kimi-command; installers: its README).
  // Enter while it works queues the message (docs/en/reference/keyboard.md): typeAhead.
  { kind: 'kimi', label: 'Kimi Code', model: (m) => ['--model', m], models: KIMI_MODELS, install: { unix: 'curl -fsSL https://code.kimi.com/kimi-code/install.sh | bash', win: 'powershell -ExecutionPolicy ByPass -c "irm https://code.kimi.com/kimi-code/install.ps1 | iex"' }, bin: ['kimi'], start: () => [], resume: () => ['--continue'], continues: true, busy: ESC_INTERRUPT, login: ['login'], caps: { commands: true, typeAhead: true } },
  // Auggie (Augment Code): its first instruction as its argument, still on its screen; --model;
  // auggie auth login (docs.augmentcode.com/cli/reference). Its --continue doesn't say it keeps to
  // the folder, so a restart starts it fresh. Enter while it works steers it, Esc stops it
  // (docs.augmentcode.com/cli/interactive): typeAhead.
  { kind: 'auggie', label: 'Auggie', model: (m) => ['--model', m], models: [], install: { npm: '@augmentcode/auggie' }, bin: ['auggie'], start: ({ prompt }) => (prompt ? [prompt] : []), promptArg: true, busy: ESC_INTERRUPT, login: ['auth', 'login'], caps: { commands: true, typeAhead: true } },
  // Factory's Droid: droid "…" starts its screen with that first (docs.factory.com/droid-cli/cli-reference).
  // It signs in inside its screen (/login). Its --resume takes the last session anywhere, so a restart
  // starts it fresh.
  // Droid: Ctrl+C stops it; Esc closes panes and, pressed again, rewinds (docs.factory.com/droid-cli/
  // cli-reference): stop.
  { kind: 'droid', label: 'Droid', install: { unix: 'curl -fsSL https://app.factory.ai/cli | sh', win: 'powershell -ExecutionPolicy ByPass -c "irm https://app.factory.ai/cli/windows | iex"', npm: 'droid', brew: '--cask droid' }, bin: ['droid'], start: ({ prompt }) => (prompt ? [prompt] : []), promptArg: true, busy: ESC_INTERRUPT, stop: ['ctrl+c'], caps: { commands: true } },
  // Mistral Vibe: vibe "…" opens its chat with that first; --continue, the last session in this
  // folder; --model (docs.mistral.ai/vibe/code/cli/work-with-cli; installers: github.com/mistralai/mistral-vibe).
  // On Windows it's installed with uv, which has to be there first.
  { kind: 'vibe', label: 'Mistral Vibe', model: (m) => ['--model', m], models: VIBE_MODELS, install: { unix: 'curl -LsSf https://mistral.ai/vibe/install.sh | bash', win: 'uv tool install --python 3.14 mistral-vibe' }, bin: ['vibe'], start: ({ prompt }) => (prompt ? [prompt] : []), promptArg: true, resume: () => ['--continue'], continues: true, busy: ESC_INTERRUPT, caps: { commands: true } },
]

// Plain shells (dev servers, editors) use the same machinery with no agent features.
export const SHELL = { kind: 'shell', label: 'Shell', bin: [], start: () => [], caps: {} }

// Bridge AI's own chat (chatagent.js): any model you can reach, through a sign-in, an API key or a
// model server on this computer. Nothing to install, so it isn't in AGENTS (or in the lists of
// agents that are installed); it runs on the same Node as the server. Plain chats only: it has no
// tools. The model comes in BRIDGE_CHAT_MODEL (launch env), since it's chosen in the chat.
const CHAT_JS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'chatagent.js')
const chatNode = () => (nodeShimDir() ? path.join(nodeShimDir(), IS_WIN ? 'node.cmd' : 'node') : process.execPath)
export const CHAT = {
  kind: 'chat', label: 'Any model', builtin: true, get bin() { return [chatNode()] },
  sessionId: 'assign', promptArg: true,
  start: ({ sessionId, prompt }) => [CHAT_JS, '--session-id', sessionId, ...(prompt ? [prompt] : [])],
  resume: (id) => [CHAT_JS, '--resume', id], moves: 'any', // (its logs are Bridge AI's own, for every folder)
  switchModel: { command: (m) => `/model ${m}` }, // models from chatmodels.js; it says "Set model to …"
  busy: ESC_INTERRUPT,
  caps: { chat: true, commands: true, inputBox: true, typeAhead: true },
  submit: { box: 'draft' },
}

// The built-in ones come first in AGENTS, then the ones you added yourself (own, below), so
// everything that lists or looks up agents has yours too.
const BUILT_IN = AGENTS.length
let byKind = new Map(AGENTS.map((a) => [a.kind, a]))
// (One of your own that isn't in your settings any more, still open from before: it has nothing to
// start, and says so.)
export const adapter = (kind) => { syncOwn(); return byKind.get(kind) || (kind === 'shell' ? SHELL : kind === 'chat' ? CHAT : isOwn(kind) ? { kind, label: String(kind).slice(7), bin: [], gone: true, start: () => [], busy: ESC_INTERRUPT, caps: {} } : { kind, label: kind, bin: [kind], start: () => [], busy: ESC_INTERRUPT, caps: {} }) }
export const caps = (kind) => adapter(kind).caps || {}
// Whether an agent can be started read-only (access 'read'), and whether that keeps it to its folder.
export const readOnly = (kind) => (adapter(kind).access?.('read')?.length ? { confined: !!adapter(kind).confined } : null)
// Whether a bot's change can be made by it: edits held to its own folder, nothing run.
export const canChange = (kind) => !!(adapter(kind).confined && adapter(kind).access?.('change')?.length)
export const newSessionId = () => crypto.randomUUID()

// Your login shell's PATH: apps opened from the Dock or a launcher get a bare one, and agent
// CLIs usually live in ~/.local/bin, Homebrew or npm's global folder.
const USUAL_DIRS = [path.join(os.homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin']
let loginPathCache = null
// BRIDGE_PATH, when set, is used instead: only those folders, no login shell (tests use it so
// agents installed on the computer running them are never found).
export function loginPath() {
  if (process.env.BRIDGE_PATH) return Promise.resolve(withNodeShim(process.env.BRIDGE_PATH))
  // Windows: its PATH as it is, and Node.js once Bridge AI has installed it (paths.js), even since it started.
  if (IS_WIN) return Promise.resolve(withNodeShim(process.env.PATH || ''))
  if (loginPathCache) return loginPathCache
  loginPathCache = new Promise((resolve) => {
    // Interactive login shell, like a terminal window, so PATH set in .zshrc/.bashrc (nvm, say) counts.
    // (And your network's certificates, when it sets them: netcerts.js. printenv, as asking for one that
    // isn't set by its name is an error in some shells.)
    execFile(process.env.SHELL || '/bin/sh', ['-lic', 'printf "\\n%s=" NODE_EXTRA_CA_CERTS; printenv NODE_EXTRA_CA_CERTS; printf "\\n%s" "$PATH"'], { timeout: 8000 }, (err, out) => {
      if (!err) netCerts.fromShell(/\nNODE_EXTRA_CA_CERTS=([^\n]+)\n\n[^\n]*$/.exec(out)?.[1])
      // Plus the usual folders: agents' own installers put them in ~/.local/bin, which a new Mac's
      // shell doesn't list until you add it.
      if (!err && out) return resolve(withNodeShim([...new Set([...out.trim().split('\n').pop().split(path.delimiter), ...USUAL_DIRS])].join(path.delimiter)))
      // Started at login, the shell can be too slow to answer while the Mac is still busy (after an
      // update, say). Use the usual folders for now and ask again in a minute, rather than miss
      // herdr and your agents until Bridge AI restarts.
      setTimeout(() => { loginPathCache = null }, 60_000).unref()
      const bare = String(process.env.PATH || '').split(path.delimiter).filter((d) => d && d !== nodeShimDir())
      resolve(withNodeShim([...bare, ...USUAL_DIRS].join(path.delimiter)))
    })
  })
  return loginPathCache
}

// Ask the login shell again (Node.js was just installed, say).
export const forgetLoginPath = () => { loginPathCache = null }

// Find a program on PATH the way a shell would, by looking in each folder: no process to start,
// which matters on Windows where starting `where` 13 times took seconds. On Windows only real
// program types count (PATHEXT: .exe, .cmd, ...), so npm's extension-less shell shims are skipped.
// Never blocking: a PATH folder can be in Desktop or Documents, which macOS can hold a look into
// until you answer its permission prompt.
const EXTS = IS_WIN ? (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean) : ['']
export async function which(bin, PATH) {
  for (const dir of String(PATH || '').split(path.delimiter)) {
    if (!dir) continue
    for (const ext of EXTS) {
      const p = path.join(dir, bin + ext)
      try {
        if (!(await fs.promises.stat(p)).isFile()) continue
        if (!IS_WIN) await fs.promises.access(p, fs.constants.X_OK)
        return p
      } catch { /* not here */ }
    }
  }
  return null
}

// Which agents are installed, with the program each one runs. Cached for a minute; callers that
// arrive while a check is running share it. Qwen Code only when Show more models is on.
let installedCache = { at: 0, list: null }
let installedInflight = null
let installedRound = 0 // a look started before clearInstalledCache() neither answers later callers nor is kept
const shown = (list) => list.filter((a) => !hiddenAgent(a.kind))
export function installed() {
  syncOwn()
  if (installedCache.list && Date.now() - installedCache.at < 60_000) return Promise.resolve(shown(installedCache.list))
  if (!installedInflight) {
    const round = installedRound
    const look = findInstalled(round).finally(() => { if (installedInflight === look) installedInflight = null })
    installedInflight = look
  }
  return installedInflight.then(shown)
}
async function findInstalled(round) {
  const PATH = await loginPath()
  const why = new Map()
  const grok = await groks.find(PATH)
  const found = await Promise.all(AGENTS.map(async (a) => {
    // (More than one program is called grok: each kind is the one that's its maker's.)
    if (a.grok) { const g = grok[a.grok]; return g ? { kind: a.kind, label: a.label, path: g.path, caps: a.caps, access: !!a.access, effort: !!a.effort, modelFlag: !!a.model, models: a.models || [], ...(a.grok === 'other' ? { madeBy: groks.madeBy(g) } : {}) } : null }
    // (One of your own can be named by its full path.)
    for (const b of a.bin) { const p = path.isAbsolute(b) ? await program(b) : await which(b, PATH); if (p) return { kind: a.kind, label: a.label, path: p, caps: a.caps, access: !!a.access, effort: !!a.effort, modelFlag: !!a.model, models: a.models || [], ...(a.own ? { own: true } : {}) } }
    if (a.own) why.set(a.kind, await lookedFor(a.bin[0], PATH))
    return null
  }))
  const list = found.filter(Boolean)
  if (round === installedRound) { installedCache = { at: Date.now(), list }; missing = why }
  return list
}
// An agent as it was saved before Bridge AI told xAI's grok from the others: 'grok' then was any of
// them, so where only another's is here, it's that one.
export async function kindHere(kind) {
  if (kind !== 'grok') return kind
  const here = await installed().catch(() => [])
  return !here.some((a) => a.kind === 'grok') && here.some((a) => a.kind === 'grok-cli') ? 'grok-cli' : kind
}
// A program at a full path: it, when it's a file this computer can run, else null.
async function program(p) {
  for (const ext of IS_WIN && !path.extname(p) ? EXTS : ['']) {
    try {
      if (!(await fs.promises.stat(p + ext)).isFile()) continue
      if (!IS_WIN) await fs.promises.access(p + ext, fs.constants.X_OK)
      return p + ext
    } catch { /* not here */ }
  }
  return null
}

// The install command for this platform, as you'd type it in a terminal. The agent's own installer
// when it has one (it needs nothing else, which matters on a new Mac with no Node), else npm when
// you have it, else Homebrew when you have it, else npm (which then says what's missing).
// have: { npm, brew, npmPrefix, grok } from installTools(); brew is its path. Null where installing it
// would replace a program of yours: xAI's grok, with another where its installer puts its own.
export function installCommand(kind, have = { npm: true }) {
  const i = adapter(kind).install
  if (!i || (adapter(kind).grok && have.grok?.inTheWay)) return null
  const own = IS_WIN ? i.win : (have.grok?.beside && i.beside) || i.unix
  if (own) return own
  if (i.npm && have.npm) return npmInstall(i.npm, have)
  if (i.brew && have.brew) return brewInstall(have.brew, i.brew)
  return i.npm ? npmInstall(i.npm, have) : null
}
// npm the way that works on this computer: with Bridge AI's own download cache (npm's shared one,
// ~/.npm, can hold files you can't change, left by an earlier `sudo npm`), and, when npm's global
// folder needs an administrator (Node.js from nodejs.org's Mac installer, or a Linux package),
// into your own ~/.local instead, whose bin folder Bridge AI looks in.
export const NPM_CACHE = dataFile('npm-cache')
const shellQuote = (s) => (IS_WIN ? `'${String(s).replace(/'/g, "''")}'` : /^[\w@%+=:,./-]+$/.test(s) ? s : `'${String(s).replace(/'/g, `'\\''`)}'`)
const npmInstall = (pkg, have) => `npm install -g --cache ${shellQuote(NPM_CACHE)}${have.npmPrefix ? ` --prefix ${shellQuote(have.npmPrefix)}` : ''} ${pkg}`

// What an install needs that isn't here: an agent's own installer needs nothing; one that only
// comes through npm needs Node.js (or Homebrew, when it has a formula and you have Homebrew).
export function installNeeds(kind, have = { npm: true }) {
  const i = adapter(kind).install
  if (!i || (IS_WIN ? i.win : i.unix)) return null
  if ((i.npm && have.npm) || (i.brew && have.brew)) return null
  return i.npm ? 'Node.js' : null
}

// What there is to install with here. Homebrew is looked for where it puts itself too, since a new
// install isn't on the PATH until your shell profile says so. npmPrefix: where npm installs go when
// its own global folder needs an administrator (macOS and Linux; on Windows it's yours already).
export async function installTools() {
  const PATH = await loginPath()
  const [grok, npm, brew] = await Promise.all([groks.find(PATH), which('npm', PATH), IS_WIN ? null : which('brew', process.env.BRIDGE_PATH ? PATH : [PATH, '/opt/homebrew/bin', '/usr/local/bin'].join(path.delimiter))])
  return { grok, npm: !!npm, brew, npmPrefix: npm && !IS_WIN && !(await npmGlobalWritable(npm, PATH)) ? path.join(os.homedir(), '.local') : null }
}
let prefixCache = { at: 0, key: '', ok: true }
async function npmGlobalWritable(npm, PATH) {
  if (prefixCache.key === npm && Date.now() - prefixCache.at < 5 * 60_000) return prefixCache.ok
  const prefix = await new Promise((resolve) => execFile(npm, ['prefix', '-g'], { timeout: 15000, env: { ...process.env, PATH }, windowsHide: true }, (err, out) => resolve(err ? '' : String(out).trim().split('\n').pop())))
  // Where it would write: lib/node_modules and bin under the prefix (or the prefix, before they exist).
  const can = async (d) => fs.promises.access(d, fs.constants.W_OK).then(() => true, (e) => (e.code === 'ENOENT' ? null : false))
  let ok = true
  if (prefix && path.isAbsolute(prefix)) {
    const lib = await can(path.join(prefix, 'lib', 'node_modules'))
    ok = lib ?? (await can(prefix)) ?? false
  }
  prefixCache = { at: Date.now(), key: npm, ok }
  return ok
}

// Every known agent with what the UI needs to show it (installed or not). One of your own says
// how it's started, and when it isn't found, where Bridge AI looked (why).
export async function catalog() {
  const [list, tools] = await Promise.all([installed(), installTools()])
  const have = new Map(list.map((x) => [x.kind, x]))
  return AGENTS.filter((a) => !hiddenAgent(a.kind) && (a.grok !== 'other' || have.has(a.kind))).map((a) => ({
    kind: a.kind, label: a.label, installed: have.has(a.kind), path: have.get(a.kind)?.path || null,
    caps: a.caps || {}, install: installCommand(a.kind, tools), needs: installNeeds(a.kind, tools), ...(have.get(a.kind)?.madeBy || a.madeBy ? { madeBy: have.get(a.kind)?.madeBy || a.madeBy } : {}), ...(a.grok === 'xai' && tools.grok.other ? { besides: besideGrok(tools.grok) } : {}), modelFlag: !!a.model, models: a.models || [], access: !!a.access, effort: !!a.effort,
    ...(a.own ? { own: { ...a.own }, why: have.has(a.kind) ? null : whyMissing(a.kind) } : {}),
  }))
}
// What setting up xAI's grok does to the one you have, for its row to say first: 'kept', nothing;
// 'after', it stays, but xAI's comes first in a terminal (Windows: its installer puts its folder first
// on your PATH); { path }, it would be replaced, so Bridge AI doesn't.
const besideGrok = (g) => (g.inTheWay ? { path: tilde(g.inTheWay) } : IS_WIN ? 'after' : 'kept')
// Look again (an agent was just installed): a look already under way may have missed it.
export const clearInstalledCache = () => { installedCache = { at: 0, list: null }; installedInflight = null; installedRound++; versions.clear(); cliModelsCache.clear(); cliModelsInflight.clear() }

// ---------- Live CLI model discovery (agy, gemini, opencode, etc.) ----------
const CLI_MODELS_TTL = 6 * 60 * 60 * 1000
const CLI_MODELS_RETRY = 15 * 60 * 1000
const cliModelsCache = new Map() // kind -> { at, tried, models, labels }
const cliModelsInflight = new Map() // kind -> Promise

function loadCliModelsCache(kind, file) {
  if (cliModelsCache.has(kind)) return cliModelsCache.get(kind)
  try {
    const j = JSON.parse(fs.readFileSync(cacheFile(file), 'utf8'))
    if (Array.isArray(j?.models) && j.models.length) { cliModelsCache.set(kind, j); return j }
  } catch { /* no cache yet */ }
  return null
}

async function fetchCliModels(kind, bin, spec) {
  const PATH = await loginPath()
  // Block browser openers so an unsigned-in CLI never pops a login window in the background.
  const guardDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), `bridge-${kind}-models-`))
  try {
    if (IS_WIN) {
      await Promise.all(['open.cmd', 'xdg-open.cmd'].map((n) => fs.promises.writeFile(path.join(guardDir, n), '@exit /b 1\r\n')))
    } else {
      await Promise.all(['open', 'xdg-open'].map((n) => fs.promises.writeFile(path.join(guardDir, n), '#!/bin/sh\nexit 1\n', { mode: 0o700 })))
    }
    const env = { ...process.env, PATH: `${guardDir}${path.delimiter}${PATH}` }
    const out = await new Promise((resolve, reject) => {
      // Antigravity CLI starts a local language server on cold `agy models` calls (~11-15 s), so
      // give background model discovery enough headroom while modelsFor() still returns fast.
      execFile(IS_WIN ? `"${bin}"` : bin, spec.args, { timeout: 30_000, maxBuffer: 1024 * 1024, env, windowsHide: true, shell: IS_WIN }, (err, stdout) => (err && !stdout ? reject(err) : resolve(String(stdout || ''))))
    })
    const parsed = spec.parse(out)
    if (!parsed.models.length) throw new Error('empty model list')
    const entry = { at: Date.now(), tried: Date.now(), models: parsed.models, labels: parsed.labels || {} }
    cliModelsCache.set(kind, entry)
    try { const f = cacheFile(spec.cache); ensureDir(path.dirname(f)); writeFileAtomic(f, JSON.stringify(entry)) } catch { /* in-memory only */ }
    return entry
  } catch {
    const prev = loadCliModelsCache(kind, spec.cache)
    const entry = prev ? { ...prev, tried: Date.now() } : { at: 0, tried: Date.now(), models: [], labels: {} }
    cliModelsCache.set(kind, entry)
    return entry
  } finally {
    await fs.promises.rm(guardDir, { recursive: true, force: true }).catch(() => {})
  }
}

// Models and display labels for an agent kind, queried live from any CLI with a modelList
// descriptor (agy, gemini, opencode, etc.) and cached on disk; falls back immediately to the
// built-in list when slow or unavailable. Never called by installed()/catalog() so agent discovery
// stays side-effect free.
export async function modelsFor(kind, { wait = 2500, refresh = false } = {}) {
  const ad = adapter(kind)
  const spec = ad.modelList
  const fallback = () => ({ models: [...(ad.models || [])], labels: { ...(ad.modelLabels || {}) } })
  if (!spec) return fallback()
  const cached = loadCliModelsCache(kind, spec.cache)
  const fresh = !refresh && cached?.models?.length && Date.now() - (cached.at || 0) < CLI_MODELS_TTL
  if (fresh) return { models: cached.models, labels: cached.labels || {} }
  const bin = (await installed().catch(() => [])).find((x) => x.kind === kind)?.path
  const due = refresh || !cached?.tried || Date.now() - cached.tried > CLI_MODELS_RETRY
  if (bin && due && !cliModelsInflight.has(kind)) {
    const p = fetchCliModels(kind, bin, spec).finally(() => { if (cliModelsInflight.get(kind) === p) cliModelsInflight.delete(kind) })
    cliModelsInflight.set(kind, p)
  }
  if (!refresh && cached?.models?.length) return { models: cached.models, labels: cached.labels || {} }
  const inflight = cliModelsInflight.get(kind)
  if (inflight && wait > 0) {
    await Promise.race([inflight, new Promise((r) => setTimeout(r, wait).unref?.())])
  }
  const now = loadCliModelsCache(kind, spec.cache)
  if (now?.models?.length) return { models: now.models, labels: now.labels || {} }
  return fallback()
}

// ---------- Agents you add yourself ----------
// Settings › Agents & Models › Agents › Your Own Agents: any agent CLI, by its name, the command that
// starts it, how its first message goes in and how it picks up its last conversation, kept in your
// settings (customAgents) and checked by shared/ownagents.js, as it's saved and as it's read back.
// Each is an agent like the built-in ones from then on (New Agent, ⌘K, your phone, the Chief of
// Staff's helpers, found or not), in the terminal: Bridge AI can't read its conversations, so no
// chat view, and its status is read from its screen. It starts as the others do: the program with
// its arguments as a list, through /bin/sh with each one quoted (runtime/spawn.js), its first
// message made plain and never an option (forCommandLine). Started again after a restart or an
// update (the built-in runtime), it goes on with its last conversation in that folder when it says
// how (resume); else it starts fresh there.
let conf = null
let ownRaw // the list in your settings as it was last read
let ownProblems = []
let missing = new Map() // kind -> where Bridge AI looked, for one of your own it didn't find
export function configure(c) { conf = c; syncOwn() }
const home = (p) => (p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p)
// The built-in ones' names, but those hidden here (Show more models off), which yours can't have.
export const builtInNames = () => [...AGENTS.slice(0, BUILT_IN).filter((a) => !hiddenAgent(a.kind)).map((a) => a.label), SHELL.label, CHAT.label]
function ownAdapter(d) {
  const p = partsOf(d)
  return {
    kind: d.kind, label: d.name, own: d, bin: [home(p.program)],
    start: ({ prompt }) => p.start(prompt), promptArg: p.promptArg,
    // (No session of its own Bridge AI knows: its last conversation in its folder, by its own flag.)
    ...(p.again ? { resume: () => p.again, continues: true } : {}),
    busy: ESC_INTERRUPT, caps: {},
  }
}
function syncOwn() {
  const raw = conf?.customAgents
  if (raw === ownRaw) return
  ownRaw = raw
  const { agents, problems } = readOwn(raw, { builtIn: builtInNames(), win: IS_WIN })
  ownProblems = problems
  AGENTS.splice(BUILT_IN, AGENTS.length - BUILT_IN, ...agents.map(ownAdapter))
  byKind = new Map(AGENTS.map((a) => [a.kind, a]))
  clearInstalledCache()
}
// Yours as your settings have them, and why any couldn't be read.
export function own() {
  syncOwn()
  return { agents: AGENTS.slice(BUILT_IN).map((a) => ({ ...a.own })), problems: [...ownProblems] }
}
const tilde = (p) => { const h = os.homedir(); return p === h || p.startsWith(h + path.sep) ? `~${p.slice(h.length)}` : p }
// Where Bridge AI looked for a program and didn't find one it can run, said as a sentence.
async function lookedFor(bin, PATH) {
  if (!bin) return 'it has no program to start'
  if (path.isAbsolute(bin)) {
    const st = await fs.promises.stat(bin).catch(() => null)
    if (!st) return `Bridge AI looked for ${tilde(bin)}, and there's nothing there`
    if (!st.isFile()) return `${tilde(bin)} is a folder, not a program`
    return `${tilde(bin)} is there, but this computer can't run it as a program${IS_WIN ? '' : ` (chmod +x ${tilde(bin)} makes it one)`}`
  }
  const dirs = String(PATH || '').split(path.delimiter).filter(Boolean).map(tilde)
  const some = dirs.length > 8 ? `${dirs.slice(0, 8).join(', ')} and ${dirs.length - 8} more` : dirs.join(', ')
  return `Bridge AI looked for ${bin} in each folder on your PATH (${some || 'none'}), and it isn't in any of them: install it, or give its full path`
}
// Why one of your own can't start here, as the last look found it (null: it can, or it isn't yours).
export const whyMissing = (kind) => (adapter(kind).own ? missing.get(kind) || `Bridge AI couldn't find ${adapter(kind).bin[0] || 'its program'}` : null)

// What version an agent's CLI says it is (`<program> --version`): '2.1.257', or null (not installed,
// or it didn't say). Kept until its program changes (an update replaces it), ten minutes pass or
// clearInstalledCache(); callers meanwhile share one look.
const versions = new Map() // kind -> { key, at, look }
export async function versionOf(kind) {
  const bin = (await installed()).find((x) => x.kind === kind)?.path
  if (!bin) return null
  const st = await fs.promises.stat(bin).catch(() => null)
  const key = [bin, await fs.promises.realpath(bin).catch(() => bin), st?.size, st?.mtimeMs].join('\n')
  const hit = versions.get(kind)
  if (hit && hit.key === key && Date.now() - hit.at < 10 * 60_000) return hit.look
  const PATH = await loginPath()
  // (Through cmd on Windows, for an npm install's claude.cmd.)
  const look = new Promise((resolve) => execFile(IS_WIN ? `"${bin}"` : bin, ['--version'], { timeout: 15_000, env: { ...process.env, PATH }, windowsHide: true, shell: IS_WIN }, (err, out) => resolve(err ? null : (/\b\d+\.\d+\.\d+\b/.exec(String(out)) || [])[0] || null)))
  versions.set(kind, { key, at: Date.now(), look })
  return look
}
export const atLeast = (v, min) => { const a = v.split('.').map(Number), b = min.split('.').map(Number); for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0); return true }

// The oldest CLI a run kept to its folders starts on, and how it's updated. Claude Code 2.1.257: the
// first whose file tools take blockReadsOutsideWorkingDirectories (KEPT_SETTINGS), and past the
// fixes to --setting-sources that matter here (2.1.69, a folder's skills found as it reads; 2.1.211,
// rules in its nested folders). Code.claude.com's changelog and settings reference say when each came.
export const KEPT_MIN = { claude: { version: '2.1.257', update: 'claude update' } }
// Why an agent can't be started kept to its folders here, or null: its CLI is older than that. (One
// whose version isn't known starts: a CLI too old for --setting-sources refuses it and ends at once,
// so it never runs without it.)
export async function keptProblem(kind) {
  const min = KEPT_MIN[kind]
  if (!min) return null
  const v = await versionOf(kind).catch(() => null)
  return v && !atLeast(v, min.version) ? `Bots need ${adapter(kind).label} ${min.version} or later: update it with ${min.update}` : null
}

// ---------- A bot's commands, in Claude Code's sandbox ----------
// A session may run commands (Bash) only in Claude Code's own sandbox (code.claude.com/docs/en/
// sandboxing: macOS Seatbelt, Linux and WSL2 bubblewrap; none on native Windows), closed: it refuses
// to start where the sandbox can't (sandbox.failIfUnavailable, 2.1.83), a command can't be retried
// outside it (allowUnsandboxedCommands false), no network but the domains you list
// (network.strictAllowlist, 2.1.219), sandboxed commands run without asking (autoAllowBashIfSandboxed,
// asked for since 2.1.325 made them ask), and a deny entry ending in / holds (2.1.224). The oldest
// Claude Code that has all of that is older than the one any bot's run needs (KEPT_MIN), so that's
// the one: BASH_MIN. Lists in settings merge across files (code.claude.com/docs/en/settings, Lists
// merge instead of overriding), so your own settings, or your organization's, that widen the sandbox
// for every session (commands run outside it, more domains, more folders to write or read, more
// working directories, its file isolation off) would widen a bot's too: then a bot has no commands,
// and says why. MANAGED is read as frontdesk.js reads it (a file; settings pushed some other way
// aren't seen here). BRIDGE_CLAUDE_MANAGED: another file to read as them (tests).
export const BASH_MIN = KEPT_MIN.claude.version
const MANAGED_SETTINGS = () => (process.env.BRIDGE_CLAUDE_MANAGED ? [process.env.BRIDGE_CLAUDE_MANAGED]
  : process.platform === 'darwin' ? ['/Library/Application Support/ClaudeCode/managed-settings.json']
    : IS_WIN ? ['C:\\ProgramData\\ClaudeCode\\managed-settings.json'] : ['/etc/claude-code/managed-settings.json'])
export const widens = (j, managed) => {
  const s = j?.sandbox || {}
  const n = s.network || {}
  const f = s.filesystem || {}
  if (s.excludedCommands?.length) return 'run some commands outside the sandbox (sandbox.excludedCommands)'
  if (n.allowedDomains?.length) return 'let every session reach more domains (sandbox.network.allowedDomains)'
  if (f.allowWrite?.length) return 'let every session write in more folders (sandbox.filesystem.allowWrite)'
  if (f.allowRead?.length) return 'let every session read more folders (sandbox.filesystem.allowRead)'
  if (n.allowUnixSockets?.length) return 'let every session reach more sockets (sandbox.network.allowUnixSockets)'
  if (j?.permissions?.additionalDirectories?.length) return 'give every session more working directories (permissions.additionalDirectories)'
  // (Allow rules a sandbox takes in: WebFetch(domain:…) ones into its domains, a bare * all of them;
  // Edit ones into the folders it may write: settings-reference, sandbox.filesystem.)
  const rules = (j?.permissions?.allow || []).map(String).filter((r) => /^(WebFetch|Edit|Write|MultiEdit|NotebookEdit)(\(|$)/.test(r.trim()))
  if (rules.length) return `allow ${rules.slice(0, 3).join(', ')} (permissions.allow), which a sandbox takes in as more domains or folders to write`
  // (Commands allowed by a rule of yours: they'd run even where a policy of your organization's that
  // Bridge AI can't read turns the sandbox off, where the sandbox's own auto-allow wouldn't.)
  const runs = (j?.permissions?.allow || []).map(String).filter((r) => /^Bash(\(|$)/.test(r.trim()))
  if (runs.length) return `allow ${runs.slice(0, 3).join(', ')} (permissions.allow), commands that would run even outside the sandbox`
  if (n.allowMachLookup?.length) return 'let every session reach more macOS services (sandbox.network.allowMachLookup)'
  if (n.httpProxyPort != null || n.socksProxyPort != null) return 'send every session\'s traffic through a proxy of your own, past the sandbox\'s domain lists (sandbox.network.httpProxyPort, socksProxyPort)'
  if (s.allowNestedUserNamespaces === true) return 'let every session make user namespaces, which leads out of the sandbox (sandbox.allowNestedUserNamespaces)'
  // (Variables for every session: any but a few that only turn something off or set a limit could
  // give its commands more, a key, a proxy, a shell prefix.)
  const vars = Object.keys(j?.env || {}).filter((k) => !/^(DISABLE_\w+|DO_NOT_TRACK|CLAUDE_CODE_DISABLE_\w+|CLAUDE_CODE_MAX_OUTPUT_TOKENS|MAX_THINKING_TOKENS|BASH_(DEFAULT|MAX)_TIMEOUT_MS|ANTHROPIC_(MODEL|SMALL_FAST_MODEL|DEFAULT_\w+_MODEL)|CLAUDE_CODE_EFFORT_LEVEL)$/.test(k))
  if (vars.length) return `set environment variables for every session (env: ${vars.slice(0, 4).join(', ')})`
  // (A switch your own settings set is overruled by a bot's own file; your organization's isn't.)
  if (managed && (s.enabled === false || s.allowUnsandboxedCommands === true || s.failIfUnavailable === false || f.disabled === true || n.allowAllUnixSockets === true || n.allowLocalBinding === true
    || s.allowAppleEvents === true || s.enableWeakerNestedSandbox === true || s.enableWeakerNetworkIsolation === true)) return 'change how the sandbox holds'
  return null
}
// Why a bot can't run commands here, or null: this system, its Claude Code, or settings of yours or
// your organization's. home: whose ~/.claude/settings.json (tests).
export async function bashProblem(kind = 'claude', { home = os.homedir() } = {}) {
  if (!COMMANDS) return COMMANDS_OFF
  if (kind !== 'claude') return 'Commands need Claude Code, which runs them in its sandbox'
  if (IS_WIN) return 'Claude Code has no sandbox on Windows, so a bot runs no commands here'
  const PATH = await loginPath()
  if (process.platform === 'darwin' && !fs.existsSync('/usr/bin/sandbox-exec')) return 'This Mac has no sandbox-exec, which Claude Code\'s sandbox runs commands in'
  if (process.platform === 'linux') {
    for (const b of ['bwrap', 'socat']) if (!(await which(b, PATH))) return `Claude Code's sandbox needs ${b === 'bwrap' ? 'bubblewrap (bwrap)' : 'socat'} on Linux, and it isn't installed`
  }
  const v = await versionOf(kind).catch(() => null)
  if (!v) return 'Claude Code\'s version couldn\'t be read, so its sandbox can\'t be relied on'
  if (!atLeast(v, BASH_MIN)) return `Commands need Claude Code ${BASH_MIN} or later, for its sandbox: update it with ${KEPT_MIN.claude.update}`
  const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } }
  // (Yours: in ~/.claude, or the folder CLAUDE_CONFIG_DIR names, which a bot's agent starts with too.)
  for (const f of [...new Set([path.join(home, '.claude', 'settings.json'), ...(process.env.CLAUDE_CONFIG_DIR ? [path.join(process.env.CLAUDE_CONFIG_DIR, 'settings.json')] : [])])]) {
    const mine = widens(read(f), false)
    if (mine) return `Your Claude Code settings ${mine}, which a bot's commands would get too`
  }
  for (const f of MANAGED_SETTINGS()) {
    const why = widens(read(f), true)
    if (why) return `Your organization's Claude Code settings ${why}, which a bot's commands would get too`
  }
  return null
}
