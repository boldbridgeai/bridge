// Computer Use through your own agent (screenpilot.js, a model named "agent:<kind>"): with no model of
// yours that can see pictures set up (an API key), a task runs through an agent you've installed and
// signed in to, in this order: Claude Code, then Gemini CLI. Nothing to set up. (Codex and Antigravity
// CLI have their runs below but aren't offered yet: each can still be handed tools of the person's own
// besides the computer tool, and Antigravity CLI takes its task on its command line. LATER.)
//
// Which: installed (agents.js installed) and not signed out (providers.js subscriptions: the same
// look Settings and the chat's model list take; one it can't tell is tried), not hidden, and able to
// take Bridge AI's screen tool for one run on this computer (Codex not on Windows, whose PowerShell
// drops the quotes of its -c values; Antigravity CLI from AGY_SANDBOX_MIN, with --settings).
//
// How: its own non-interactive mode, once per task, in an empty folder of Bridge AI's own (cwd), on the
// account new agents start on (accounts.js), with Bridge AI's screen server (screenmcp.js, its key in
// the run's own folder, live for this run only: screentools.js pilotRun) as its only tool, the
// computer tool, every call of which goes to Computer Use's own executor for the task (its mode, Safe's
// Approve, App Limits, the countdowns, the pause for someone at the computer), never to the screen.
//   Claude Code  -p, its messages as stream-json both ways (the first with the screenshot), its own
//                tools off (--tools ""), only that server (--mcp-config, --strict-mcp-config), only
//                its computer tool allowed and anything else refused rather than asked (--allowedTools,
//                --permission-mode dontAsk), Computer Use's rules as its system prompt
//                (--system-prompt-file), turns capped (--max-turns), and nothing kept of it on disk
//                (--no-session-persistence: Resume starts a new run told the task and what ran). And
//                none of the person's own on the way: their hooks off (--settings with disableAllHooks,
//                which leaves only managed ones) and their claude.ai connectors not fetched
//                (ENABLE_CLAUDEAI_MCP_SERVERS=false, disableClaudeAiConnectors). code.claude.com/docs/en/
//                cli-reference, settings-reference, env-vars.
//   Codex        exec --json, its shell and web search off and its sandbox read-only, the server for
//                that run only (-c mcp_servers…: its computer tool alone, not asked about, with how
//                long a call may take: an Approve can), the screenshot attached (--image), the rules
//                and task on stdin (-). developers.openai.com/codex/noninteractive, /config-reference.
//   Antigravity  -p --output-format stream-json, the server for that run only (--settings, never
//                saved to its settings.json; antigravity.google/docs/cli), with its computer tool
//                allowed and its commands, files and pages denied, the rules and task as its prompt.
//   Gemini CLI   -p --output-format stream-json in a folder of the run's own, whose .gemini/settings.json
//                names the server (trusted, computer only) with its own tools left out, and no other
//                server (--allowed-mcp-server-names); the rules and task on stdin. geminicli.com/docs/cli.
//                It has no switch for not keeping a session, so what it kept for the run's folder
//                (~/.gemini/tmp/<its id for the folder>, and history) goes once the run's over (forgetGemini).
// Bridge AI's own run folder goes once the run's over, and anything left of one (the server stopped
// as it ran) as the server starts again (sweep).
// Stop (Esc twice, ⌃⌥⌘., the card's Stop, the box's) ends it and what it started (its process group).
// What can't start says why in one line with its fix (not signed in, its usage limit, too old to take
// the tool), and the server's log says so, never the task or the screen.
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { installed, loginPath, adapter, versionOf, AGY_SANDBOX_MIN } from './agents.js'
import { subscriptions, providerEnv } from './providers.js'
import { agentEnv } from './runtime/spawn.js'
import { hiddenAgent } from './labs.js'
import { dataFile, IS_WIN } from './paths.js'
import { isLimit, launchSpec } from './consult.js'
import * as accounts from './accounts.js'
import * as screenTools from './screentools.js'
import { ofAgent } from '../shared/aiproviders.js'
import { PILOT_AGENT_PROMPT } from '../shared/screenpilot.js'
import { rawIn } from '../shared/failures.js'

export const ORDER = ['claude', 'gemini']
// Not offered yet (their runs are kept below, never reached): Codex can be handed the person's apps and
// MCP servers besides the screen tool, Antigravity CLI takes its task and the screen's controls on its
// command line and leaves the web to the person's own settings. Security review of #560, MEDIUM-1 to -3.
export const LATER = ['codex', 'agy']
// The folder each runs in (empty: Claude Code keeps a folder's sessions apart, so Resume finds one
// here), and each run's own, for its key and files, gone once it's over.
const WORK = () => dataFile('computer-use', 'agent')
const RUNS = () => dataFile('computer-use', 'runs')
const TOOL = `mcp__${screenTools.SERVER}__computer`
const UPDATE = { claude: 'claude update', codex: 'codex update, or your installer', agy: 'agy update', gemini: 'npm install -g @google/gemini-cli' }
// Gemini CLI's own tools, left out of a run (its settings' tools.exclude): the screen tool is its only one.
const GEMINI_OWN = ['run_shell_command', 'write_file', 'replace', 'read_file', 'read_many_files', 'list_directory', 'glob', 'search_file_content', 'web_fetch', 'google_web_search', 'save_memory', 'write_todos']
const atLeast = (v, min) => { const a = String(v).split('.').map(Number), b = min.split('.').map(Number); for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0); return true }
// Whether this computer can give it the tool for a run at all (version: its own, or null).
const canRun = (kind, version) => (kind === 'codex' ? !IS_WIN : kind === 'agy' ? !IS_WIN && !!version && atLeast(version, AGY_SANDBOX_MIN) : ORDER.includes(kind))

// Your agents in the order Automatic takes them, each: { kind, label, provider, installed, signedIn
// (true, false, or null: can't tell), ready (it may be run), why (when not), image (its first message
// can carry the screenshot) }.
export async function list() {
  const inst = await installed().catch(() => [])
  const subs = await subscriptions().catch(() => [])
  const out = []
  for (const kind of ORDER) {
    if (hiddenAgent(kind)) continue
    const label = adapter(kind).label
    const has = inst.find((a) => a.kind === kind)
    const signedIn = subs.find((s) => s.kind === kind)?.signedIn ?? null
    const version = has && kind === 'agy' ? await versionOf(kind).catch(() => null) : null
    const ok = !!has && canRun(kind, version)
    const why = !has ? `${label} isn't installed.` : !ok ? (kind === 'agy' && !IS_WIN ? `Computer Use needs ${label} ${AGY_SANDBOX_MIN} or later: update it with ${UPDATE.agy}.` : `${label} can't be given Bridge AI's screen tool on this computer.`) : signedIn === false ? `${label} isn't signed in.` : null
    out.push({ kind, label, provider: ofAgent(kind)?.name || label, installed: !!has, signedIn, ready: !why, ...(why ? { why } : {}), image: kind === 'claude' || kind === 'codex' })
  }
  return out
}

// ---------- each one's run ----------
// args: its command line; stdin: what goes in on its input (null: nothing, closed at once); cwd; env.
const SPEC = {
  claude: ({ files, prompt, image, maxTurns }) => ({
    args: ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--no-session-persistence',
      '--mcp-config', files.config, '--strict-mcp-config', '--tools', '', '--allowedTools', TOOL, '--permission-mode', 'dontAsk',
      '--settings', files.claude, '--system-prompt-file', files.rules, '--max-turns', String(maxTurns + 2)],
    stdin: `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: prompt }, ...(image?.data ? [{ type: 'image', source: { type: 'base64', media_type: image.type || 'image/jpeg', data: image.data } }] : [])] } })}\n`,
    env: { MCP_TOOL_TIMEOUT: '600000', MCP_TIMEOUT: '30000', ENABLE_CLAUDEAI_MCP_SERVERS: 'false' },
  }),
  codex: ({ files, prompt, shotFile }) => ({
    // (--image= takes that one file: -i would take the - after it as another.)
    // (Its shell and web search off: the screen tool is its only tool; its sandbox read-only besides.)
    args: ['exec', '--json', '--skip-git-repo-check', '-s', 'read-only', '-c', 'features.shell_tool=false', '-c', 'web_search="disabled"', ...screenTools.codexServer(files.server), ...(shotFile ? [`--image=${shotFile}`] : []), '-'],
    stdin: `${PILOT_AGENT_PROMPT}\n\n${prompt}`,
  }),
  agy: ({ files, prompt }) => ({
    args: ['-p', `${PILOT_AGENT_PROMPT}\n\n${prompt}`, '--output-format', 'stream-json', `--settings=${files.agy}`],
    stdin: null,
    own: true, // (in a folder of the run's own, for its server there)
  }),
  gemini: ({ prompt }) => ({
    args: ['-p', 'Do the task above, as the rules above say.', '--output-format', 'stream-json', '--allowed-mcp-server-names', screenTools.SERVER],
    stdin: `${PILOT_AGENT_PROMPT}\n\n${prompt}`,
    own: true, // (in a folder of the run's own, for its settings there)
  }),
}
// (For the tests: one's command line and input as a run would have them.)
export const specFor = (kind, o) => SPEC[kind](o)

// What one line it printed says: its session, its words, what it took, and whether the screen tool
// came up. (Claude Code's stream-json, Codex's events, Antigravity CLI's and Gemini CLI's stream-json.)
function read(kind, line, r) {
  let j
  try { j = JSON.parse(line) } catch { return }
  if (!j || typeof j !== 'object') return
  if (kind === 'claude') {
    if (j.type === 'system' && j.subtype === 'init') {
      if (typeof j.session_id === 'string') r.session = j.session_id
      const s = (j.mcp_servers || []).find((x) => x?.name === screenTools.SERVER)
      if (s) r.mcp = s.status === 'connected' ? 'up' : 'down'
    }
    if (j.type === 'assistant') for (const c of j.message?.content || []) { if (c?.type === 'tool_use' && c.name === TOOL) r.calls++ }
    if (j.type === 'result') {
      r.text = String(j.result ?? '')
      if (typeof j.session_id === 'string') r.session = j.session_id
      if (j.is_error || /^error/.test(String(j.subtype || ''))) r.failed = String(j.result || j.subtype || 'error')
      const u = j.usage || {}
      r.usage = { in: (Number(u.input_tokens) || 0) + (Number(u.cache_read_input_tokens) || 0) + (Number(u.cache_creation_input_tokens) || 0), out: Number(u.output_tokens) || 0, cached: Number(u.cache_read_input_tokens) || 0 }
    }
    return
  }
  if (kind === 'codex') {
    if (j.type === 'thread.started' && typeof j.thread_id === 'string') r.session = j.thread_id
    if (j.type === 'item.completed' && j.item?.type === 'agent_message') r.text = String(j.item.text || '')
    if ((j.type === 'item.started' || j.type === 'item.completed') && j.item?.type === 'mcp_tool_call' && j.item.server === screenTools.SERVER && j.type === 'item.started') r.calls++
    if (j.type === 'turn.completed' && j.usage) r.usage = { in: Number(j.usage.input_tokens) || 0, out: Number(j.usage.output_tokens) || 0, cached: Number(j.usage.cached_input_tokens) || 0 }
    if (j.type === 'turn.failed') r.failed = String(j.error?.message || 'error')
    // (An error event may be one it gets past, a retry: said only if it ends badly.)
    if (j.type === 'error') r.said = String(j.message || 'error')
    return
  }
  // Antigravity CLI and Gemini CLI: an init with its session, its words, tool calls, then a result.
  const sid = j.session_id || j.conversation_id || j.sessionId
  if (typeof sid === 'string' && sid) r.session = sid
  if (j.type === 'tool_use' || j.type === 'tool_call') r.calls++
  if (j.type === 'message' && j.role === 'assistant' && typeof j.content === 'string') r.text = j.delta ? r.text + j.content : j.content
  if (j.type === 'result') {
    if (typeof j.response === 'string') r.text = j.response
    if (j.status && String(j.status).toLowerCase() !== 'success') r.failed = String(j.error?.message || j.error || j.status)
    if (j.finished_reason === 'error') r.failed = String(j.error?.message || j.error || 'error')
  }
  if (j.type === 'error') r.said = String(j.message || j.error?.message || j.error || 'error')
}

// Why it didn't run, in one line with its fix, from what it said: { code, message, fix, cause }. fix:
// 'signin' (Sign in to it), 'update', 'model' (another model: Settings), or null. cause: what failed
// (failures.js). What it said itself is quoted only when it's words (a stack or JSON isn't said), and
// only here, on this computer: a failure's log line and Report this carry its codes, never these words.
export function whyNot(kind, said, { mcp = null } = {}) {
  const label = adapter(kind).label
  const t = String(said || '').trim()
  const line = t.split('\n').find((l) => l.trim())?.trim().slice(0, 200) || ''
  const first = rawIn(line) ? '' : line
  if (isLimit(t) || isLimit(line)) return { code: 'limit', message: `${label} is at its usage limit${first ? ` (${first})` : ''}. Try again once it resets, or pick another model for Computer Use in Settings.`, fix: 'model', cause: 'fail.computerUse.limit' }
  if (/not (?:logged|signed) in|please run \/login|run .{0,20}login|invalid api key|authentication|unauthori[sz]ed|\b401\b|oauth token has expired|credentials? (?:have )?expired|login required|sign in again/i.test(t)) return { code: 'signin', message: `${label} isn't signed in on this computer: sign in to it, then try again.`, fix: 'signin', cause: 'fail.computerUse.agent' }
  if (/unknown option|unrecognized|unexpected argument|invalid (?:choice|value)|error: option|unknown flag|no such option/i.test(t)) return { code: 'old', message: `${label} is too old for Computer Use: update it (${UPDATE[kind] || 'its own update'}), then try again.`, fix: 'update', cause: 'fail.computerUse.agent' }
  if (mcp === 'down' || /mcp|bridge_screen/i.test(first)) return { code: 'mcp', message: `${label} couldn't start Bridge AI's screen tool, so nothing was done. Update ${label}, then try again.`, fix: 'update', cause: 'fail.computerUse.helper' }
  return { code: 'failed', message: `${label} stopped before it was done${first ? `: ${first}` : '. Try again; if it keeps happening, report it.'}`, fix: null, cause: 'fail.computerUse.agent' }
}

// The runs going now: each ended with the server (its own process group, which outlives it otherwise).
const running = new Set()
process.once('exit', () => { for (const k of running) k() })
// As the server starts: what's left of a run from before (the server stopped while it ran) goes. Its
// key was in that server's memory only, so it was no use already.
export function sweep() { try { fs.rmSync(RUNS(), { recursive: true, force: true }) } catch { /* nothing there */ } }
// A process group, and every process in it, ended at once: nothing of a run outlives its end. ESRCH
// once it's empty. (Only the group of a run started here.)
const killGroup = (child, sig = 'SIGKILL') => { try { if (!IS_WIN) process.kill(-child.pid, sig); else child.kill(sig) } catch { /* gone */ } }

// What Gemini CLI kept for a run's folder, gone once the run's over (it has no switch for not keeping
// it): its folder under its runtime folder (~/.gemini, or ~/.cache/.gemini where it's sandboxed), named
// as its projects.json says for that folder (each such folder says whose it is in .project_root), and
// the older name, the folder's path's SHA-256, in tmp and history. Only a folder of that run's: its
// path is the run's own. (google-gemini/gemini-cli packages/core/src/config/storage.ts, projectRegistry.ts.)
export function forgetGemini(work, { home = process.env.GEMINI_CLI_HOME || os.homedir() } = {}) {
  const at = path.resolve(work)
  const hash = crypto.createHash('sha256').update(at).digest('hex')
  for (const base of [path.join(home, '.gemini'), path.join(home, '.cache', '.gemini')]) {
    let slug = null
    try { slug = JSON.parse(fs.readFileSync(path.join(base, 'projects.json'), 'utf8'))?.projects?.[IS_WIN ? at.toLowerCase() : at] || null } catch { /* none */ }
    for (const dir of ['tmp', 'history']) {
      if (typeof slug === 'string' && /^[a-z0-9-]+$/.test(slug)) {
        const d = path.join(base, dir, slug)
        let owner = null
        try { owner = fs.readFileSync(path.join(d, '.project_root'), 'utf8').trim() } catch { /* none */ }
        if (owner && path.resolve(owner) === at) fs.rmSync(d, { recursive: true, force: true })
      }
      fs.rmSync(path.join(base, dir, hash), { recursive: true, force: true })
    }
  }
}

// One run, for one task (screenpilot.js): { done (a promise of { session, text, usage, calls, error }),
// kill(), account() }. pane: its screen session's; prompt: the task message; image: the screenshot,
// for an agent whose first message takes one; account: which of yours (accounts.js), else the one new
// agents start on. (Nothing of a run is kept to take up again: Resume is a new run, told what ran.)
export function start({ kind, pane, id, prompt, image = null, account = null, maxTurns = 25, log = console.log }) {
  const r = { session: null, text: '', usage: null, calls: 0, failed: null, said: '', mcp: null, err: '', account: null }
  const dir = path.join(RUNS(), String(id).replace(/[^\w.-]+/g, '-'))
  let child = null
  let killed = false
  let closed = false
  let over = () => {} // (its account counted as in use: accounts.using)
  // Stop, its end, the server going: its process group asked to stop, then ended whatever it did
  // meanwhile (its leader gone, one of what it started may still be running). Once it has closed,
  // its end below has done that already.
  const kill = () => {
    killed = true
    screenTools.pilotDrop(pane, dir)
    if (!child || closed) return
    killGroup(child, 'SIGTERM')
    setTimeout(() => { if (!closed) killGroup(child) }, 3000).unref?.()
  }
  const done = (async () => {
    // (Not offered yet: never run, whatever asked.)
    if (!ORDER.includes(kind)) return { ...r, error: { code: 'later', message: `${adapter(kind).label} isn't used for Computer Use yet: pick another model in Settings.`, fix: 'model', cause: 'fail.computerUse.model' } }
    const bin = (await installed().catch(() => [])).find((a) => a.kind === kind)?.path
    if (!bin) return { ...r, error: { code: 'missing', message: `${adapter(kind).label} isn't installed here any more.`, fix: 'signin', cause: 'fail.computerUse.agent' } }
    fs.mkdirSync(WORK(), { recursive: true })
    const files = screenTools.pilotRun(pane, dir)
    try {
      files.rules = path.join(dir, 'rules.md')
      fs.writeFileSync(files.rules, PILOT_AGENT_PROMPT, { mode: 0o600 })
      // (Claude Code's for this run, over the person's own: their hooks off, their claude.ai connectors
      // not fetched. code.claude.com/docs/en/settings-reference: disableAllHooks, disableClaudeAiConnectors.)
      if (kind === 'claude') { files.claude = path.join(dir, 'claude-settings.json'); fs.writeFileSync(files.claude, JSON.stringify({ disableAllHooks: true, disableClaudeAiConnectors: true }), { mode: 0o600 }) }
      // (Antigravity CLI's for this run: the server, its computer tool allowed, and its own commands,
      // files and pages refused, as a -p run refuses what would ask: antigravity.google/docs/cli/permissions.)
      // (The server in the run's own folder, as it takes one for a project: .agents/mcp_config.json.)
      if (kind === 'agy') { const at = path.join(dir, 'work', '.agents'); fs.mkdirSync(at, { recursive: true }); fs.writeFileSync(path.join(at, 'mcp_config.json'), JSON.stringify({ mcpServers: { [screenTools.SERVER]: { command: files.server.command, args: files.server.args, env: files.server.env } } }), { mode: 0o600 }) }
      if (kind === 'agy') { files.agy = path.join(dir, 'agy-settings.json'); fs.writeFileSync(files.agy, JSON.stringify({ permissions: { allow: [`mcp(${screenTools.SERVER}/computer)`], deny: ['command(*)', 'write_file(*)', 'read_file(*)', 'read_url(*)'] } }), { mode: 0o600 }) }
      // (Gemini CLI's folder: its settings there, the key a folder above, outside what it may read.)
      if (kind === 'gemini') { fs.mkdirSync(path.join(dir, 'work', '.gemini'), { recursive: true }); fs.writeFileSync(path.join(dir, 'work', '.gemini', 'settings.json'), JSON.stringify({ mcpServers: { [screenTools.SERVER]: { command: files.server.command, args: files.server.args, env: files.server.env, trust: true, timeout: 600000, includeTools: ['computer'] } }, tools: { exclude: GEMINI_OWN } }), { mode: 0o600 }) }
      let shotFile = null
      if (kind === 'codex' && image?.data) { shotFile = path.join(dir, `screen.${/png/.test(image.type || '') ? 'png' : 'jpg'}`); fs.writeFileSync(shotFile, Buffer.from(image.data, 'base64'), { mode: 0o600 }) }
      const spec = SPEC[kind]({ files, prompt, image, shotFile, maxTurns })
      // (The account it runs on: yours given, else the one new agents start on.)
      const ids = accounts.supports(kind) ? accounts.forRun(kind) : [null]
      const acct = account && ids.includes(account) ? account : ids[0] || null
      r.account = acct
      const env = agentEnv(await loginPath(), { ...providerEnv(), ...(acct ? accounts.envFor(kind, acct) : {}), ...(spec.env || {}) })
      if (killed) return { ...r, error: null }
      const how = launchSpec(bin, spec.args)
      const t0 = Date.now()
      over = await accounts.starting([acct]) // (not in the middle of a renewal of its sign-in, nor one during it)
      if (killed) return { ...r, error: null }
      child = spawn(how.file, how.args, { ...how.opts, cwd: spec.own ? path.join(dir, 'work') : WORK(), env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: !IS_WIN })
      // (The server going: ended at once, as there's no later for it.)
      const hard = Object.assign(() => { killed = true; screenTools.pilotDrop(pane, dir); if (!closed) killGroup(child) }, { run: dir })
      running.add(hard)
      let buf = ''
      child.stdout.on('data', (d) => { buf += d; let at; while ((at = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, at).trim(); buf = buf.slice(at + 1); if (line) read(kind, line, r) } })
      child.stderr.on('data', (d) => { if (r.err.length < 4000) r.err += d })
      child.stdin.on('error', () => {})
      if (spec.stdin) child.stdin.end(spec.stdin); else child.stdin.end()
      const code = await new Promise((resolve) => { child.on('error', (e) => { r.err += String(e.message); resolve(-1) }); child.on('close', (c) => resolve(c)) })
      // (However it ended: anything it started that's still going ends with it.)
      closed = true
      killGroup(child)
      if (buf.trim()) read(kind, buf.trim(), r)
      log(`Computer Use: ${adapter(kind).label} ran ${Math.round((Date.now() - t0) / 1000)} s, ${r.calls} call(s) of the screen tool${r.usage ? `, ${r.usage.in} tokens in (${r.usage.cached} cached), ${r.usage.out} out` : ''}${killed ? ', stopped' : code ? `, exit ${code}` : ''}`)
      if (killed) return { ...r, error: null }
      // (It ended by itself: well, or saying why not. A limit said as its answer is why it didn't do the
      // task, not the answer; one that ended badly partway says so too, never Done.)
      const said = [r.failed, code ? r.said : '', r.err, code ? r.text : ''].filter(Boolean).join('\n')
      const limited = !r.calls && isLimit(r.text)
      const error = limited || code !== 0 || r.failed || (r.mcp === 'down' && !r.calls) ? whyNot(kind, limited ? r.text : said, { mcp: r.mcp }) : null
      if (error) log(`Computer Use: ${adapter(kind).label} couldn't do it (${error.code})`)
      return { ...r, error }
    } finally {
      over()
      for (const k of running) if (k.run === dir) running.delete(k)
      if (child && !closed) { closed = true; killGroup(child) }
      screenTools.pilotDrop(pane, dir)
      if (kind === 'gemini') { try { forgetGemini(path.join(dir, 'work')) } catch (e) { log(`Computer Use: what Gemini CLI kept of a run couldn't all be removed (${e.code || 'failed'})`) } }
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })()
  return { done, kill, account: () => r.account }
}
