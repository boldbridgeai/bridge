// Cross-provider multi-model subagents (server/multisubagent.js, server/subagentmcp.js):
//   - Worker lineup sanitization, orchestrator prompt quality guardrails, per-pane HMAC auth.
//   - Session-scoped MCP flags for agy (--settings), claude (--mcp-config), and codex (-c).
//   - Isolated git worktree execution using a stand-in CLI, built-in quality verification gate
//     (diff capture + verifyCommand pass/fail), clean patch apply to parent checkout, and discard.
//   - Stdio MCP server JSON-RPC handshake (initialize + tools/list).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
import { checks, OUT } from '../lib/harness.mjs'

const { ok, done } = checks('multi-subagents')
const scratch = path.join(OUT, 'kits', `multi-subagents-${process.pid}`)
fs.rmSync(scratch, { recursive: true, force: true })
fs.mkdirSync(path.join(scratch, 'data'), { recursive: true })
fs.mkdirSync(path.join(scratch, 'bin'), { recursive: true })
fs.mkdirSync(path.join(scratch, 'repo'), { recursive: true })

// Point Bridge data & PATH at our isolated scratch dir BEFORE importing server modules.
const origEnv = { BRIDGE_HOME: process.env.BRIDGE_HOME, BRIDGE_PATH: process.env.BRIDGE_PATH, PATH: process.env.PATH }
process.env.BRIDGE_HOME = path.join(scratch, 'data')
process.env.BRIDGE_PATH = `${path.join(scratch, 'bin')}${path.delimiter}${process.env.PATH || ''}`
process.env.PATH = process.env.BRIDGE_PATH

// Create a mock `claude` CLI in scratch/bin that edits hello.txt in its cwd and prints Claude JSON.
const mockClaude = path.join(scratch, 'bin', 'claude')
fs.writeFileSync(mockClaude, `#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
const args = process.argv.slice(2);
const promptIdx = args.indexOf('-p');
const prompt = promptIdx >= 0 ? args[promptIdx + 1] : '';
if (prompt.includes('WRITE_GOOD')) {
  fs.writeFileSync(path.join(process.cwd(), 'hello.txt'), 'hello verified world\\n');
} else if (prompt.includes('WRITE_BAD')) {
  fs.writeFileSync(path.join(process.cwd(), 'hello.txt'), 'broken output\\n');
}
console.log(JSON.stringify({
  type: 'result',
  result: prompt.includes('WRITE_BAD') ? 'Wrote broken output.' : 'Updated hello.txt with verified content.',
  usage: { input_tokens: 120, output_tokens: 45, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  modelUsage: { 'claude-sonnet-4-6': { inputTokens: 120, outputTokens: 45 } },
}));
`, { mode: 0o755 })

// Create a real local git repository in scratch/repo.
const repoDir = path.join(scratch, 'repo')
execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir, stdio: 'ignore' })
execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir, stdio: 'ignore' })
execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repoDir, stdio: 'ignore' })
fs.writeFileSync(path.join(repoDir, 'hello.txt'), 'initial\n')
execFileSync('git', ['add', '.'], { cwd: repoDir, stdio: 'ignore' })
execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir, stdio: 'ignore' })

try {
  const ms = await import('../../server/multisubagent.js')
  const agents = await import('../../server/agents.js')

  // Refresh installed agents cache so our mock claude in scratch/bin is discovered.
  await agents.installed(true)

  ms.configure({
    key: () => 'test-secret-token-for-subagents',
    url: () => 'http://127.0.0.1:7420',
    findAgent: async (id) => (id === 'w1:p1' ? { paneId: id, cwd: repoDir, kind: 'agy' } : null),
  })

  // 1. Sanitization & orchestrator prompt quality mandate
  const clean = ms.sanitizeWorkers([
    { kind: 'claude', model: 'sonnet' },
    { kind: 'claude', model: 'sonnet' }, // duplicate
    { kind: 'codex', model: 'bad model; rm -rf' }, // invalid model dropped, kind kept
    { kind: 'unknown_cli', model: 'x' }, // invalid kind dropped
  ])
  ok(clean.length === 2 && clean[0].kind === 'claude' && clean[0].model === 'sonnet' && clean[1].kind === 'codex' && !clean[1].model,
    'sanitizeWorkers deduplicates, strips invalid model names, and filters unknown providers', clean)

  const guided = ms.orchestratorPrompt('Build feature X', clean)
  ok(guided.includes('Multi-model subagents enabled') && guided.includes('Quality standard:') && guided.includes('Build feature X'),
    'orchestratorPrompt injects enabled workers and quality verification guidance', guided.slice(0, 220))

  // 2. Per-pane HMAC auth
  const k1 = ms.paneKey('w1:p1')
  ok(ms.keyOk('w1:p1', k1) && !ms.keyOk('w1:p2', k1) && !ms.keyOk('w1:p1', 'wrong-key'),
    'per-pane HMAC key authenticates only its own pane')

  // 3. MCP flags for agy, claude, codex
  const agyFlags = ms.flags({ kind: 'agy', paneId: 'w1:p1', workers: [{ kind: 'claude', model: 'sonnet' }] })
  const agySettingsJson = agyFlags[0] === '--settings' && fs.existsSync(agyFlags[1]) ? JSON.parse(fs.readFileSync(agyFlags[1], 'utf8')) : null
  ok(agyFlags[0] === '--settings' && !!agySettingsJson?.mcpServers?.bridge_subagents?.command,
    'agy receives session-scoped --settings JSON with bridge_subagents MCP server', agyFlags)

  const claudeFlags = ms.flags({ kind: 'claude', paneId: 'w1:p1', workers: [{ kind: 'codex' }] })
  ok(claudeFlags.some((f) => f.startsWith('--mcp-config=')) && claudeFlags.includes('--allowedTools=mcp__bridge_subagents'),
    'claude receives session-scoped --mcp-config and --allowedTools for bridge_subagents', claudeFlags)

  const codexFlags = ms.flags({ kind: 'codex', paneId: 'w1:p1', workers: [{ kind: 'claude' }] })
  ok(process.platform === 'win32' || (codexFlags.includes('-c') && codexFlags.some((f) => f.includes('mcp_servers.bridge_subagents.command='))),
    'codex receives session-scoped -c mcp_servers.bridge_subagents flags', codexFlags)

  // 4. Isolated git worktree execution + quality verification gate + clean apply
  ms.setWorkers('w1:p1', [{ kind: 'claude', model: 'sonnet' }])
  const packet = await ms.runSubagent('w1:p1', {
    kind: 'claude',
    model: 'sonnet',
    role: 'Write verified greeting',
    prompt: 'WRITE_GOOD update hello.txt',
    mode: 'worktree',
    verifyCommand: 'node -e "const fs=require(\'fs\'); if(!fs.readFileSync(\'hello.txt\',\'utf8\').includes(\'verified\')) process.exit(1)"',
  })
  ok(packet.status === 'done' && packet.quality?.status === 'verified' && packet.quality?.verifyOk === true && packet.quality?.filesChanged?.includes('hello.txt'),
    'worktree subagent passes verification gate and reports changed files + diff', { status: packet.status, quality: packet.quality })
  ok(fs.readFileSync(path.join(repoDir, 'hello.txt'), 'utf8') === 'initial\n',
    'parent checkout stays untouched until orchestrator reviews and applies patch')
  ok(packet.usage?.in === 120 && packet.usage?.out === 45 && packet.model === 'claude-sonnet-4-6',
    'parses worker CLI token usage and resolved model', { usage: packet.usage, model: packet.model })

  const uiList = ms.listForPane('w1:p1')
  ok(uiList.length === 1 && uiList[0].crossProvider === true && uiList[0].canApply === true,
    'listForPane exposes cross-provider subagent card with canApply=true', uiList[0])

  const applied = await ms.applySubagent('w1:p1', packet.id)
  ok(applied.applied === 'applied' && fs.readFileSync(path.join(repoDir, 'hello.txt'), 'utf8') === 'hello verified world\n',
    'applySubagent applies verified patch cleanly into parent checkout', applied)

  // 5. Failing verification gate + discard leaves parent checkout intact
  const badPacket = await ms.runSubagent('w1:p1', {
    kind: 'claude',
    role: 'Broken edit check',
    prompt: 'WRITE_BAD break hello.txt',
    mode: 'worktree',
    verifyCommand: 'node -e "const fs=require(\'fs\'); if(!fs.readFileSync(\'hello.txt\',\'utf8\').includes(\'verified\')) process.exit(1)"',
  })
  ok(badPacket.status === 'failed' && badPacket.quality?.status === 'failed' && badPacket.quality?.verifyOk === false,
    'failing verifyCommand marks quality gate as failed', { status: badPacket.status, quality: badPacket.quality })
  const discarded = await ms.applySubagent('w1:p1', badPacket.id, { discard: true })
  ok(discarded.applied === 'discarded' && fs.readFileSync(path.join(repoDir, 'hello.txt'), 'utf8') === 'hello verified world\n',
    'discard cleans up failed worktree without touching parent checkout', discarded)

  // 6. Stdio MCP server handshake (initialize + tools/list)
  const keyFile = path.join(ms.DIR, 'w1-p1.json')
  const mcpResp = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [ms.SCRIPT, keyFile], { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (d) => { out += d.toString('utf8') })
    child.on('error', reject)
    child.on('close', () => resolve(out))
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })}\n`)
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })}\n`)
    child.stdin.end()
  })
  const lines = mcpResp.trim().split('\n').map((l) => JSON.parse(l))
  const toolNames = (lines.find((x) => x.id === 2)?.result?.tools || []).map((t) => t.name)
  ok(lines.find((x) => x.id === 1)?.result?.serverInfo?.name === 'bridge-ai-subagents'
    && ['list_worker_models', 'run_subagent', 'get_subagent', 'apply_subagent', 'cancel_subagent'].every((n) => toolNames.includes(n)),
    'subagentmcp.js advertises all 5 MCP tools over stdio JSON-RPC', toolNames)
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  for (const [k, v] of Object.entries(origEnv)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
  fs.rmSync(scratch, { recursive: true, force: true })
}
process.exit(done().fail ? 1 : 0)
