// Antigravity CLI + ModelFlyout UX end-to-end: live `agy models` parsing & caching, model
// selection in New agent and Handoff, launching with --model, CLI invalid-model auto-recovery,
// Chat view (session discovery, transcript_full & compact transcript parsing, live streaming,
// follow-up replies, handover folding, edit diffs, model & plan detection, token accounting),
// Provider -> Hover/Flyout dropdown in ModelChip (Antigravity families + Handoff hover flyout),
// Home (Any model provider -> flyout), mobile drill-in (.app.narrow), automatic appearance of
// Antigravity and its separate Gemini / Claude-GPT quota pools in top bar & Usage, plus Dec 2026
// model catalog checks.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, shot, noServiceWorker, OUT, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('antigravity')

// ---------- In-process rules ----------
{
  process.env.BRIDGE_HOME = path.join(OUT, 'kits', 'antigravity-rules')
  fs.rmSync(process.env.BRIDGE_HOME, { recursive: true, force: true })
  const agents = await import('../../server/agents.js')
  const feeds = await import('../../server/feeds.js')
  const lm = await import('../../server/livemodels.js')
  const cm = await import('../../server/chatmodels.js')
  const prices = await import('../../server/prices.js')
  const speech = await import('../../server/speech.js')
  const consult = await import('../../server/consult.js')
  const transcripts = await import('../../server/transcripts.js')
  const otherlogs = await import('../../server/otherlogs.js')
  const agenttokens = await import('../../server/agenttokens.js')
  const subagents = await import('../../server/subagents.js')
  const notify = await import('../../server/notify.js')
  const needsyou = await import('../../server/needsyou.js')
  const { parseScreen } = await import('../../src/components/questionParse.js')

  const agyAd = agents.adapter('agy')
  const gemAd = agents.adapter('gemini')
  ok(agyAd.caps?.chat === true && agyAd.caps?.subagents === true && agyAd.caps?.commands === true && agyAd.caps?.questions === true && agyAd.caps?.typeAhead === true
    && gemAd.caps?.subagents === true && gemAd.caps?.commands === true && gemAd.caps?.questions === true
    && agyAd.sessionId === 'discover'
    && JSON.stringify(agyAd.resume?.('conv-1234')) === '["--conversation","conv-1234"]'
    && agyAd.status === 'osc7501'
    && agyAd.env?.AGY_CLI_OSC7501 === 'on'
    && agyAd.submit?.enterAfter >= 200,
  'Antigravity CLI & Gemini CLI adapters enable Chat, subagents, slash commands, questions, typeAhead, canonical --conversation, and osc7501', { agyAd, gemAd })

  // Slash commands across every major provider (built-ins + project YAML skills + Gemini TOML commands).
  const slash = await import('../../server/commands.js')
  const majorKinds = ['claude', 'codex', 'agy', 'gemini', 'copilot', 'cursor', 'opencode', 'qwen', 'aider', 'amp', 'kiro', 'kimi', 'auggie', 'crush', 'goose', 'droid', 'vibe', 'grok', 'chat']
  const missingCaps = majorKinds.filter((k) => !agents.adapter(k).caps?.commands)
  ok(missingCaps.length === 0, 'Every major model/agent provider enables caps.commands for the Chat "/" menu', missingCaps)

  const wsDir = path.join(OUT, 'kits', 'antigravity-rules', 'slash-ws')
  fs.rmSync(wsDir, { recursive: true, force: true })
  fs.mkdirSync(path.join(wsDir, '.agents', 'skills', 'release-check'), { recursive: true })
  fs.writeFileSync(path.join(wsDir, '.agents', 'skills', 'release-check', 'SKILL.md'), '---\nname: release-check\ndescription: >-\n  Verify build outputs and\n  release checklists before shipping.\n---\nBody\n')
  fs.mkdirSync(path.join(wsDir, '.gemini', 'commands', 'git'), { recursive: true })
  fs.writeFileSync(path.join(wsDir, '.gemini', 'commands', 'git', 'standup.toml'), 'description = "Summarize recent commits for standup"\nprompt = "List recent commits"\n')
  slash.clearCache()

  const agyCmds = await slash.list('agy', wsDir)
  const gemCmds = await slash.list('gemini', wsDir)
  const copilotCmds = await slash.list('copilot', wsDir)
  const cursorCmds = await slash.list('cursor', wsDir)
  const opencodeCmds = await slash.list('opencode', wsDir)
  const qwenCmds = await slash.list('qwen', wsDir)
  const aiderCmds = await slash.list('aider', wsDir)
  const chatCmds = await slash.list('chat', wsDir)
  // Claude Code's /model picks: Opus 5.6 first, Sonnet 5.6 (21 Dec 2026), with Fable and Haiku.
  const claudeModel = (await slash.list('claude', wsDir)).commands.find((c) => c.name === 'model')
  ok(JSON.stringify(claudeModel?.args?.map((a) => a.value)) === '["claude-opus-5-6","claude-fable-5-2","claude-sonnet-5-6","claude-haiku-5-5",""]' && claudeModel.args[0].label === 'Opus 5.6' && claudeModel.args[2].label === 'Sonnet 5.6', "Claude Code's /model: Opus 5.6 first, then Fable 5.2, Sonnet 5.6 and Haiku 5.5", claudeModel?.args)
  const swarm = agyCmds.commands.find((c) => c.name === 'swarm')
  const relSkill = agyCmds.commands.find((c) => c.name === 'release-check')
  const gemToml = gemCmds.commands.find((c) => c.name === 'git:standup')
  ok(!!swarm && swarm.mode === 'fill' && /parallel/i.test(swarm.description)
    && agyCmds.commands.some((c) => c.name === 'plan') && agyCmds.commands.some((c) => c.name === 'compact') && agyCmds.commands.some((c) => c.name === 'model' && c.mode === 'terminal')
    && relSkill?.source === 'project' && relSkill.description === 'Verify build outputs and release checklists before shipping.'
    && gemCmds.commands.some((c) => c.name === 'compress') && gemToml?.source === 'project' && /standup/i.test(gemToml.description)
    && copilotCmds.commands.some((c) => c.name === 'delegate') && copilotCmds.commands.some((c) => c.name === 'diff')
    && cursorCmds.commands.some((c) => c.name === 'rules')
    && opencodeCmds.commands.some((c) => c.name === 'models')
    && qwenCmds.commands.some((c) => c.name === 'summary')
    && aiderCmds.commands.some((c) => c.name === 'add')
    && chatCmds.commands.some((c) => c.name === 'model') && chatCmds.commands.some((c) => c.name === 'models'),
  'server/commands.js returns accurate built-ins and project skills/TOML commands across agy, gemini, copilot, cursor, opencode, qwen, aider, and chat',
  { swarm, relSkill, gemToml, counts: { agy: agyCmds.commands.length, gemini: gemCmds.commands.length, copilot: copilotCmds.commands.length, cursor: cursorCmds.commands.length, opencode: opencodeCmds.commands.length, qwen: qwenCmds.commands.length, aider: aiderCmds.commands.length, chat: chatCmds.commands.length } })

  // On-disk Antigravity transcript reading: full & compact logs, handover folding, edit diffs,
  // failed-edit filtering, model & plan detection, subagent exclusion, and token accounting.
  const agyHome = path.join(OUT, 'kits', 'antigravity-rules', 'agy-home')
  fs.rmSync(agyHome, { recursive: true, force: true })
  process.env.AGY_HOME = agyHome
  const nowIso = new Date().toISOString()
  const cid1 = '11111111-1111-4111-8111-111111111111'
  const cidSub = '22222222-2222-4222-8222-222222222222'
  const cidCompact = '33333333-3333-4333-8333-333333333333'
  const logDir = (id) => { const d = path.join(agyHome, 'brain', id, '.system_generated', 'logs'); fs.mkdirSync(d, { recursive: true }); return d }
  const fullLines = [
    { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: nowIso, content: '<USER_REQUEST>\n[Bridge AI handover from Claude Code]\nPick up the chat fix.\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: 2026-12-05T20:00:00-08:00.\n</ADDITIONAL_METADATA>\n<USER_SETTINGS_CHANGE>\nModel Selection changed\n</USER_SETTINGS_CHANGE>' },
    { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: nowIso, model: 'gemini-4-neon-xhigh', input_tokens: 1200, cache_read_tokens: 300, output_tokens: 150, tool_calls: [
      { name: 'update_steps', args: { steps: [{ title: 'Inspect logs', status: 'done' }, { title: 'Wire chat', status: 'in_progress' }] } },
      { name: 'edit_file', args: { Path: '/tmp/demo/app.js', Target: 'const a = 1', Replacement: 'const a = 2\nconst b = 3' } },
      { name: 'edit_file', args: { Path: '/tmp/demo/bad.js', Target: 'x', Replacement: 'y' } },
    ] },
    { step_index: 2, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: nowIso, content: 'OK' },
    { step_index: 3, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: nowIso, content: 'Made 1 replacement' },
    { step_index: 4, source: 'MODEL', type: 'GENERIC', status: 'ERROR', created_at: nowIso, content: 'Target not found' },
    { step_index: 5, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: nowIso, model: 'gemini-4-neon-xhigh', input_tokens: 800, cache_read_tokens: 100, output_tokens: 90, content: 'Updated app.js.' },
    { step_index: 6, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: nowIso, content: '<USER_REQUEST>\nNow add a test\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\ntime\n</ADDITIONAL_METADATA>' },
    { step_index: 7, source: 'SYSTEM', type: 'USER_INPUT', status: 'DONE', created_at: nowIso, content: 'Internal notification' },
  ]
  fs.writeFileSync(path.join(logDir(cid1), 'transcript_full.jsonl'), fullLines.map((x) => JSON.stringify(x)).join('\n') + '\n')
  fs.writeFileSync(path.join(logDir(cidSub), 'transcript_full.jsonl'), JSON.stringify({ step_index: 0, source: 'AGENT', type: 'USER_INPUT', status: 'DONE', created_at: nowIso, content: 'Subagent task' }) + '\n')
  const compactLines = [
    { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: nowIso, content: '<USER_REQUEST>\nCheck status\n</USER_REQUEST>' },
    { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: nowIso, model: 'claude-opus-5-5-high', tool_calls: [{ name: 'run_command', args: { CommandLine: '"git status"', toolSummary: '"Git status check"' } }] },
  ]
  fs.writeFileSync(path.join(logDir(cidCompact), 'transcript.jsonl'), compactLines.map((x) => JSON.stringify(x)).join('\n') + '\n')

  const tr = transcripts.transcript({ kind: 'agy', sessionId: cid1, cwd: '/tmp/demo' })
  const editTools = tr.messages.filter((m) => m.role === 'tool' && m.changes?.length)
  ok(tr.supported
    && tr.messages[0]?.role === 'event' && tr.messages[0]?.handover === 'Claude Code' && /Pick up the chat fix/.test(tr.messages[0]?.summary || '')
    && tr.messages.some((m) => m.role === 'assistant' && m.text === 'Updated app.js.')
    && tr.messages.some((m) => m.role === 'user' && m.text === 'Now add a test')
    && !tr.messages.some((m) => /Internal notification|USER_REQUEST|ADDITIONAL_METADATA/.test(m.text || ''))
    && editTools.length === 1 && editTools[0].changes[0].path === '/tmp/demo/app.js' && editTools[0].call === 'agy_1_1',
  'agy transcript_full parses user/assistant/handover/tools cleanly and filters failed edits and internal steps', tr.messages)
  const diffs = transcripts.replyDiffs({ kind: 'agy', sessionId: cid1, cwd: '/tmp/demo' }, [editTools[0].call])
  ok(diffs.files.length === 1 && diffs.files[0].path === '/tmp/demo/app.js' && diffs.files[0].add === 2 && diffs.files[0].del === 1,
    'replyDiffs reconstructs unified diff for Antigravity edit_file calls', diffs)
  const mOf = transcripts.modelOf({ kind: 'agy', sessionId: cid1, cwd: '/tmp/demo' })
  const pOf = transcripts.planOf({ kind: 'agy', sessionId: cid1, cwd: '/tmp/demo' })
  const uOf = transcripts.usedPaths({ kind: 'agy', sessionId: cid1, cwd: '/tmp/demo' })
  ok(mOf?.reply?.model === 'gemini-4-neon-xhigh' && pOf?.length === 2 && pOf[0].status === 'completed' && pOf[1].status === 'in_progress' && uOf.named.includes('/tmp/demo/app.js'),
    'modelOf, planOf (update_steps), and usedPaths read Antigravity transcripts', { mOf, pOf, uOf })
  const compactMsgs = otherlogs.OTHER.agy.read(path.join(logDir(cidCompact), 'transcript.jsonl'))
  ok(compactMsgs.some((m) => m.role === 'tool' && m.hint === 'Git status check'),
    'compact transcript.jsonl unwraps JSON-quoted tool arg values cleanly', compactMsgs)
  const disc1 = transcripts.discoverSession('agy', '/tmp/demo', Date.now() - 1000)
  const disc2 = transcripts.discoverSession('agy', '/tmp/demo', Date.now() - 1000, new Set([disc1]))
  ok(disc1 && disc1 !== cidSub && disc2 && disc2 !== disc1 && disc2 !== cidSub,
    'discoverSession skips non-explicit subagent logs and already-claimed session IDs', { disc1, disc2 })
  const tok = await agenttokens.tokens('agy', new Date(Date.now() - 3600e3))
  ok(tok.logs && tok.counts === 'yes' && tok.rows.some((r) => r[1] === 'gemini-4-neon-xhigh' && r[2] === 2000 && r[3] === 240 && r[4] === 400),
    'agenttokens counts Antigravity PLANNER_RESPONSE input, output, and cached tokens', tok)

  // Antigravity subagents, background tasks, and Ctrl+K / Alt+J shortcut approval parsing.
  const cidParent = '44444444-4444-4444-8444-444444444444'
  const cidChild = '55555555-5555-4555-8555-555555555555'
  const taskLogDir = path.join(agyHome, 'brain', cidParent, '.system_generated', 'tasks')
  fs.mkdirSync(taskLogDir, { recursive: true })
  const taskLog = path.join(taskLogDir, 'task-7.log')
  fs.writeFileSync(taskLog, 'Running tests...\n12 passed, 0 failed\n')
  const parentLines = [
    { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: nowIso, content: '<USER_REQUEST>\nAudit the app\n</USER_REQUEST>' },
    { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: nowIso, model: 'gemini-4-neon-xhigh', tool_calls: [
      { name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Codebase Researcher', Prompt: 'Inspect server routes' } },
      { name: 'run_command', args: { CommandLine: 'npm test', toolSummary: 'Run test suite' } },
    ] },
    { step_index: 2, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: nowIso, content: JSON.stringify({ conversationId: cidChild }) },
    { step_index: 3, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: nowIso, content: `Tool is running as a background task with task id: ${cidParent}/task-7\nTask Description: npm test\nTask logs are available at: file://${taskLog}` },
  ]
  const childLines = [
    { step_index: 0, source: 'AGENT', type: 'USER_INPUT', status: 'DONE', created_at: nowIso, content: 'Inspect server routes' },
    { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: nowIso, model: 'gemini-4-neon-xhigh', tool_calls: [
      { name: 'read_file', args: { Path: '/tmp/demo/server.js' } },
    ] },
  ]
  const parentFile = path.join(logDir(cidParent), 'transcript_full.jsonl')
  fs.writeFileSync(parentFile, parentLines.map((x) => JSON.stringify(x)).join('\n') + '\n')
  fs.writeFileSync(path.join(logDir(cidChild), 'transcript_full.jsonl'), childLines.map((x) => JSON.stringify(x)).join('\n') + '\n')
  const ctrlKScreen = '────────────────────────────────────────\nSubagent Codebase Researcher wants to run npm test\nctrl+k approve · alt+j next approval · esc cancel\n'
  const agyBg = await subagents.listSubagents(parentFile, ctrlKScreen, 'agy')
  ok(agyBg.items.length === 1 && agyBg.items[0].description === 'Codebase Researcher' && agyBg.items[0].tools === 1 && agyBg.items[0].status === 'waiting'
    && agyBg.tasks.length === 1 && agyBg.tasks[0].output?.at(-1) === '12 passed, 0 failed'
    && agyBg.approval?.actions?.some((a) => a.key === 'ctrl+k' && a.label === 'Approve')
    && agyBg.approval?.actions?.some((a) => a.key === 'alt+j'),
  'listSubagents(agy) reads Antigravity subagent transcripts, background task logs, and Ctrl+K / Alt+J approval banners', agyBg)

  const parsedCtrlK = parseScreen(ctrlKScreen)
  const qCtrlK = notify.question(ctrlKScreen)
  const nyItem = needsyou.itemOf({ paneId: 'w1:p9', seq: 1, kind: 'agy', kindLabel: 'Antigravity CLI', title: 'Audit', cwd: '/tmp/demo', status: 'blocked' }, { q: qCtrlK })
  ok(parsedCtrlK?.shortcuts === true && parsedCtrlK.options[0]?.key === 'ctrl+k' && parsedCtrlK.options[0]?.badge === '⌃K'
    && qCtrlK?.simple?.[0]?.steps?.[0]?.keys?.[0] === 'ctrl+k'
    && nyItem?.type === 'permission' && nyItem.answers?.[0]?.n === 'ctrl+k' && nyItem.answers?.[0]?.title === 'Approve',
  'Ctrl+K approval banner parses into tappable Question options, notify action steps, and a Needs You permission item', { parsedCtrlK, qCtrlK, nyItem })

  // Gemini CLI subagent log reading.
  const gemFile = path.join(agyHome, 'gemini-session.jsonl')
  fs.writeFileSync(gemFile, JSON.stringify({
    id: 'm1', type: 'gemini', timestamp: nowIso, content: '',
    toolCalls: [{ id: 'tc1', name: 'delegate_to_agent', status: 'awaiting_approval', args: { description: 'Check API schemas' } }],
  }) + '\n')
  const gemBg = await subagents.listSubagents(gemFile, '', 'gemini')
  ok(gemBg.items.length === 1 && gemBg.items[0].description === 'Check API schemas' && gemBg.items[0].status === 'waiting',
    'listSubagents(gemini) reads Gemini CLI subagent calls and awaiting_approval state', gemBg)

  delete process.env.AGY_HOME

  const parsed = agents.parseAgyModels(
    '\r⠋ Fetching available models...\r\x1b[32mgemini-4-neon-xhigh            Gemini 4 Neon (XHigh)\x1b[0m\r\n' +
    'claude-opus-5-5-high           Claude Opus 5.5 (High)\r\n' +
    'gemini-pro-orchestrator-neon   Orchestrator (Neon)\r\n'
  )
  ok(JSON.stringify(parsed.models) === '["gemini-4-neon-xhigh","claude-opus-5-5-high","gemini-pro-orchestrator-neon"]'
    && parsed.labels['gemini-4-neon-xhigh'] === 'Gemini 4 Neon (XHigh)'
    && parsed.labels['claude-opus-5-5-high'] === 'Claude Opus 5.5 (High)',
  'parseAgyModels strips spinner/ANSI frames and reads model IDs + display labels', parsed)

  const future = new Date(Date.now() + 4 * 3600e3).toISOString()
  const norm = feeds.normalizeProvider({
    provider: 'agy',
    state: { status: 'fresh', refreshedAt: new Date().toISOString() },
    windows: [
      { id: 'gemini_5h', label: 'Gemini 5-hour', kind: 'session', percentRemaining: 94, resetsAt: future },
      { id: 'gemini_weekly', label: 'Gemini weekly', kind: 'weekly', percentRemaining: 99, resetsAt: future },
      { id: 'claude_gpt_5h', label: 'Claude/GPT 5-hour', kind: 'session', percentRemaining: 18, resetsAt: '1970-01-01T00:00:00.000Z' },
      { id: 'claude_gpt_weekly', label: 'Claude/GPT weekly', kind: 'weekly', percentRemaining: 100, resetsAt: '1970-01-01T00:00:00.000Z' },
    ],
    quotaSemantics: {
      effectiveAvailability: [
        { scope: 'gemini', effectivePercentRemaining: 94, selection: { spendPriority: -0.7 } },
        { scope: 'claude_gpt', effectivePercentRemaining: 18, selection: { status: 'unknown' } },
      ],
    },
  })
  ok(norm.percentRemaining === 18 && norm.spendPriority === -0.7
    && norm.windows[0].resetsAt === future && norm.windows[2].resetsAt === null && norm.windows[3].resetsAt === null,
  'normalizeProvider drops epoch-0 sentinel resets and surfaces tightest pool across multi-scope providers', norm)

  const on = (d) => new Date(`${d}T12:00:00`)
  ok(lm.retired('gemini', 'gemini-4-argon', on('2026-12-14')) === null
    && lm.retired('gemini', 'gemini-4-argon', on('2026-12-15'))?.since === '2026-12-15',
  'Gemini 4 Argon is marked retired on 2026-12-15 (not before)')
  ok(lm.NAMES['glm-5.4'] === 'GLM-5.4' && lm.NAMES['deepseek-flash'] === 'DeepSeek Flash' && lm.NAMES['deepseek-v4-pro'] === 'DeepSeek V4 Pro' && lm.NAMES['openai/gpt-oss-120b'] === 'GPT-OSS 120B' && lm.NAMES['openai/gpt-oss-20b'] === 'GPT-OSS 20B',
    'December 2026 display names include GLM-5.4, DeepSeek V4, and OpenAI GPT-OSS models')
  ok(lm.retired('openai', 'gpt-5', on('2026-12-10')) === null && lm.retired('openai', 'gpt-5', on('2026-12-11'))?.since === '2026-12-11',
    'OpenAI GPT-5 retirement is scheduled for 2026-12-11')
  ok(prices.AS_OF === '2026-12'
    && prices.priceOf('gemini', 'gemini-4-carbon')?.in === 4
    && prices.priceOf('openai', 'gpt-6.1-terra')?.in === 1,
  'Pricing table updated to 2026-12 with Gemini 4 Carbon and GPT-6.1 Terra')
  ok(!speech.SERVICES.gemini.models.includes('gemini-2.5-flash') && speech.SERVICES.gemini.models[0] === 'gemini-4-hydrogen',
    'Gemini speech service moved off retired gemini-2.5-flash to Gemini 4', speech.SERVICES.gemini.models)
  ok(await cm.canSee('zai:glm-5.4') === true && await cm.canSee('zai:glm-5.3') === false,
    'GLM-5.4 is marked multimodal (vision) while GLM-5.3 remains text-only')
  ok(!!consult.CLI.agy && consult.CONSULTANTS.some((c) => c.id === 'agy') && !consult.API.gemini.also.includes('gemini-4-argon'),
    'Consult includes Antigravity CLI and omits retiring Gemini 4 Argon from Gemini defaults')
}

// ---------- Server + Browser ----------
const kit = await startKit('antigravity')
let b = null
try {
  await kit.api('/setup', { name: 'Tester' })
  // Stand-in claude (so handoff has a source pane) and stand-in agy (handles `agy models`, logs
  // launches, simulates invalid --model failure for auto-recovery, and writes real Antigravity
  // transcript_full.jsonl files on -i or stdin prompts).
  kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  kit.program('agy', [
    "const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');",
    "const args = process.argv.slice(2);",
    "if (args[0] === 'models') {",
    "  process.stdout.write('\\r⠋ Fetching available models...\\rgemini-4-neon-xhigh            Gemini 4 Neon (XHigh)\\n');",
    "  process.stdout.write('gemini-4-carbon-high           Gemini 4 Carbon (High)\\n');",
    "  process.stdout.write('gemini-pro-orchestrator-neon   Orchestrator (Neon)\\n');",
    "  process.stdout.write('claude-opus-5-5-high           Claude Opus 5.5 (High)\\n');",
    "  process.exit(0);",
    "}",
    "fs.appendFileSync(path.join(os.homedir(), 'agy-launch.log'), JSON.stringify(args) + '\\n');",
    "const modelIdx = args.indexOf('--model');",
    "const model = modelIdx >= 0 ? args[modelIdx + 1] : 'gemini-4-neon-xhigh';",
    "if (model === 'bad-model-xyz') {",
    "  process.stderr.write('Error: unknown model \"bad-model-xyz\"\\n');",
    "  process.exit(1);",
    "}",
    "const convIdx = args.indexOf('--conversation') >= 0 ? args.indexOf('--conversation') : args.indexOf('--resume');",
    "let convId = convIdx >= 0 ? args[convIdx + 1] : null;",
    "let step = 0;",
    "function logFile() {",
    "  if (!convId) convId = crypto.randomUUID();",
    "  const dir = path.join(os.homedir(), '.gemini', 'antigravity-cli', 'brain', convId, '.system_generated', 'logs');",
    "  fs.mkdirSync(dir, { recursive: true });",
    "  return path.join(dir, 'transcript_full.jsonl');",
    "}",
    "function append(obj) { fs.appendFileSync(logFile(), JSON.stringify(obj) + '\\n'); }",
    "let pendingSub = false;",
    "function handleTurn(text) {",
    "  const ts = new Date().toISOString();",
    "  append({ step_index: step++, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: ts, content: '<USER_REQUEST>\\n' + text + '\\n</USER_REQUEST>\\n<ADDITIONAL_METADATA>\\ntime\\n</ADDITIONAL_METADATA>' });",
    "  if (text === 'subagent-approve') {",
    "    const subId = crypto.randomUUID();",
    "    const subDir = path.join(os.homedir(), '.gemini', 'antigravity-cli', 'brain', subId, '.system_generated', 'logs');",
    "    fs.mkdirSync(subDir, { recursive: true });",
    "    fs.writeFileSync(path.join(subDir, 'transcript_full.jsonl'), JSON.stringify({ step_index: 0, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: ts, tool_calls: [{ name: 'run_command', args: { CommandLine: 'npm test', toolSummary: 'Run tests' } }] }) + '\\n');",
    "    append({ step_index: step++, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: ts, model, tool_calls: [{ name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Test Runner', Prompt: 'Run test suite' } }] });",
    "    append({ step_index: step++, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: ts, content: JSON.stringify({ conversationId: subId }) });",
    "    pendingSub = true;",
    "    process.stdout.write('\\x1b]7501;state=working\\x07\\r\\n────────────────────────────────────────\\r\\nSubagent Test Runner wants to run npm test\\r\\nctrl+k approve · alt+j next approval · esc cancel\\r\\n');",
    "    return;",
    "  }",
    "  if (step === 1) {",
    "    const target = path.join(process.cwd(), 'note.txt');",
    "    append({ step_index: step++, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: ts, model, input_tokens: 500, cache_read_tokens: 0, output_tokens: 60, tool_calls: [{ name: 'write_file', args: { Path: target, Content: 'hello from agy\\n' } }] });",
    "    append({ step_index: step++, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: ts, content: 'Wrote note.txt' });",
    "  }",
    "  append({ step_index: step++, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: ts, model, input_tokens: 600, cache_read_tokens: 200, output_tokens: 80, content: 'Agy reply to: ' + text });",
    "}",
    "const iIdx = args.indexOf('-i');",
    "if (iIdx >= 0 && args[iIdx + 1]) setTimeout(() => handleTurn(args[iIdx + 1]), 150);",
    "process.stdout.write('\\x1b[?2004hAntigravity CLI ready\\r\\n> ');",
    "let buf = '';",
    "if (process.stdin.isTTY) process.stdin.setRawMode(true);",
    "process.stdin.setEncoding('utf8');",
    "process.stdin.on('data', (d) => {",
    "  if (pendingSub && d.includes('\\x0b')) {",
    "    pendingSub = false;",
    "    fs.appendFileSync(path.join(os.homedir(), 'agy-keys.log'), 'ctrl+k\\n');",
    "    process.stdout.write('\\x1b[2J\\x1b[H\\x1b]7501;state=done\\x07Subagent approved.\\r\\n> ');",
    "    return;",
    "  }",
    "  buf += d.replace(/\\x1b\\[20[01]~/g, '');",
    "  if (/[\\r\\n]/.test(buf)) {",
    "    const msg = buf.replace(/[\\r\\n]+/g, ' ').trim();",
    "    buf = '';",
    "    if (msg) setTimeout(() => handleTurn(msg), 100);",
    "  }",
    "});",
    "setInterval(() => {}, 1000);",
  ].join('\n'))
  // Mark Antigravity CLI signed in via its presence file.
  const agyDir = path.join(kit.home, '.gemini', 'antigravity-cli')
  fs.mkdirSync(agyDir, { recursive: true })
  fs.writeFileSync(path.join(agyDir, 'jetski_state.pbtxt'), 'signed_in: true\n')
  await kit.api('/agents/catalog') // clear installed() cache now that stand-in binaries exist

  const subs = await kit.api('/subscriptions?refresh=1')
  const agySub = subs.find((s) => s.kind === 'agy')
  ok(agySub?.installed && agySub.signedIn === true && agySub.account === 'Google account', 'Antigravity CLI sign-in is detected from its config folder', agySub)

  const ml = await kit.api('/agent-models/agy')
  ok(ml.modelFlag === true && ml.models.includes('gemini-4-neon-xhigh') && ml.labels['gemini-4-neon-xhigh'] === 'Gemini 4 Neon (XHigh)',
    '/api/agent-models/agy returns live parsed models and labels from agy models', ml)
  const cachePath = path.join(kit.data, 'cache', 'agy-models.json')
  ok(fs.existsSync(cachePath), 'live agy models are cached on disk', cachePath)

  // Launch agy with an explicit model via /api/agents/launch.
  const work = path.join(kit.home, 'code', 'demo')
  fs.mkdirSync(work, { recursive: true })
  const agyLaunched = await kit.api('/agents/launch', { kind: 'agy', cwd: work, label: 'Demo Agy', model: 'gemini-4-neon-xhigh', prompt: 'check tests' })
  const launched = await (async () => {
    for (let i = 0; i < 40; i++) {
      try { const s = fs.readFileSync(path.join(kit.home, 'agy-launch.log'), 'utf8'); if (/"--model"/.test(s)) return s } catch { /* waiting (or its version asked first) */ }
      await sleep(250)
    }
    return ''
  })()
  ok(/"--model","gemini-4-neon-xhigh"/.test(launched) && /"-i","check tests"/.test(launched),
    'launching Antigravity CLI passes the selected --model flag and prompt', launched)

  // Session discovery & Chat transcript API for the launched Antigravity agent.
  const firstTranscript = await until(async () => {
    const tr = await kit.api(`/agents/${encodeURIComponent(agyLaunched.paneId)}/transcript`)
    return tr.supported && tr.messages.some((m) => m.role === 'assistant' && /Agy reply to: check tests/.test(m.text)) ? tr : null
  }, 10000)
  ok(!!firstTranscript && firstTranscript.messages.some((m) => m.role === 'user' && m.text === 'check tests')
    && firstTranscript.messages.some((m) => m.role === 'tool' && m.tool === 'Write' && m.changes?.length === 1),
  'Antigravity CLI session is discovered and its transcript is served for Chat', firstTranscript)
  const agyModelView = await kit.api(`/agents/${encodeURIComponent(agyLaunched.paneId)}/model`)
  ok(agyModelView.mode === 'switch' && agyModelView.current === 'gemini-4-neon' && agyModelView.level?.current === 'xhigh',
    'Antigravity model menu detects current model and level from transcript and switches in place (its /model)', agyModelView)

  // CLI invalid-model auto-recovery: launching with unknown model retries once without --model.
  const agyBad = await kit.api('/agents/launch', { kind: 'agy', cwd: work, label: 'Bad Model Agy', model: 'bad-model-xyz', prompt: 'hello fallback' })
  const recovered = await until(async () => {
    const f = await kit.api('/fleet')
    const a = (f.agents || []).find((x) => x.paneId === agyBad.paneId)
    return a?.modelFallback?.from === 'bad-model-xyz' && a.model === null ? a : null
  }, 12000)
  const badTr = recovered && await until(async () => {
    const tr = await kit.api(`/agents/${encodeURIComponent(agyBad.paneId)}/transcript`)
    return tr.supported && tr.messages.some((m) => m.role === 'assistant' && /Agy reply to: hello fallback/.test(m.text)) ? tr : null
  }, 10000)
  ok(!!recovered && !!badTr,
    'CLI invalid-model auto-recovery retries once on default model and keeps the pane working', { recovered, hasReply: !!badTr })

  // Launch a second Antigravity pane with NO initial prompt, then send its first message via
  // /prompt: verify it does not collide with the first pane and discovers its own session.
  const agyBlank = await kit.api('/agents/launch', { kind: 'agy', cwd: work, label: 'Blank Agy' })
  await sleep(600)
  await kit.api(`/agents/${encodeURIComponent(agyBlank.paneId)}/prompt`, { text: 'late first message' })
  const secondTranscript = await until(async () => {
    const tr = await kit.api(`/agents/${encodeURIComponent(agyBlank.paneId)}/transcript`)
    return tr.supported && tr.messages.some((m) => m.role === 'assistant' && /Agy reply to: late first message/.test(m.text)) ? tr : null
  }, 10000)
  const fleetNow = await kit.api('/fleet')
  const a1 = fleetNow.agents.find((a) => a.paneId === agyLaunched.paneId)
  const a2 = fleetNow.agents.find((a) => a.paneId === agyBlank.paneId)
  ok(!!secondTranscript && a1?.sessionId && a2?.sessionId && a1.sessionId !== a2.sessionId,
    'second Antigravity pane started without a prompt discovers its own distinct session after first message', { s1: a1?.sessionId, s2: a2?.sessionId })

  // Start a Claude pane and verify handoff targets include Antigravity with chat, resume, live models + labels.
  const cl = await kit.api('/agents/launch', { kind: 'claude', cwd: work, label: 'Demo Claude' })
  const ho = await kit.api(`/agents/${encodeURIComponent(cl.paneId)}/handoff`)
  const agyTarget = ho.targets.find((t) => t.kind === 'agy')
  ok(agyTarget?.signedIn === true && agyTarget.chat === true && agyTarget.resumable === true && agyTarget.models.includes('gemini-4-neon-xhigh') && agyTarget.modelLabels?.['gemini-4-neon-xhigh'] === 'Gemini 4 Neon (XHigh)',
    'handoff target for Antigravity CLI reports chat + resume support and live models with readable labels', agyTarget)

  // Browser UI checks: top menu shows Antigravity & separate pools, pinning switches top bar,
  // Usage shows "starts on first use", New agent shows Antigravity's model dropdown, ModelFlyout
  // works in ModelChip (Antigravity families + Handoff hover flyout), Home (Any model providers),
  // and mobile drill-in (.app.narrow).
  ;({ b } = await browser())
  const at = (h) => new Date(Date.now() + h * 3600e3).toISOString()
  const quotaPayload = {
    generatedAt: new Date().toISOString(),
    bestNow: 'agy',
    providers: [
      {
        provider: 'claude', usable: true, status: 'fresh', plan: 'max', percentRemaining: 42,
        windows: [{ id: 'five_hour', kind: 'session', label: 'Session', percentRemaining: 65, resetsAt: at(2) }, { id: 'seven_day', kind: 'weekly', label: 'Weekly', percentRemaining: 42, resetsAt: at(60) }],
      },
      {
        provider: 'agy', usable: true, status: 'fresh', plan: null, percentRemaining: 94,
        windows: [
          { id: 'gemini_5h', kind: 'session', label: 'Gemini 5-hour', percentRemaining: 94, resetsAt: at(4) },
          { id: 'gemini_weekly', kind: 'weekly', label: 'Gemini weekly', percentRemaining: 99, resetsAt: at(150) },
          { id: 'claude_gpt_5h', kind: 'session', label: 'Claude/GPT 5-hour', percentRemaining: 100, resetsAt: null },
          { id: 'claude_gpt_weekly', kind: 'weekly', label: 'Claude/GPT weekly', percentRemaining: 100, resetsAt: null },
        ],
      },
    ],
    accounts: [{
      kind: 'claude', setting: 'claude-default', pick: 'claude-default',
      accounts: [{
        id: 'claude-default', label: 'Personal', isDefault: true, named: true, active: true, usable: true, status: 'fresh', color: 1, plan: 'max', percentRemaining: 42,
        windows: [{ id: 'five_hour', kind: 'session', label: 'Session', percentRemaining: 65, resetsAt: at(2) }, { id: 'seven_day', kind: 'weekly', label: 'Weekly', percentRemaining: 42, resetsAt: at(60) }],
      }],
    }],
  }
  const chatModelsPayload = {
    runtime: 'builtin',
    models: [
      { id: 'anthropic:claude-opus-5-5', label: 'Claude Opus 5.5', provider: 'Anthropic' },
      { id: 'anthropic:claude-sonnet-5-5', label: 'Claude Sonnet 5.5', provider: 'Anthropic' },
      { id: 'openai:gpt-6.2-sol', label: 'GPT-6.2 Sol', provider: 'OpenAI' },
      { id: 'gemini:gemini-4-neon', label: 'Gemini 4 Neon', provider: 'Google' },
    ],
  }

  const { ctx, p, errors } = await page(b, kit.url, {
    width: 1440,
    before: async (c) => {
      await noServiceWorker(c)
      await c.route(/\/api\/quota(\?|$)/, (r) => r.fulfill({ json: quotaPayload }))
      await c.route(/\/api\/chat\/models(\?|$)/, (r) => r.fulfill({ json: chatModelsPayload }))
    },
  })
  const chip = p.locator('.topbar .x-usage .usage-chip')
  await chip.waitFor({ timeout: 20000 })
  await chip.click()
  const menu = p.locator('.acct-pop.top')
  await menu.waitFor({ timeout: 5000 })
  const menuText = await menu.innerText()
  ok(/Other plans/i.test(menuText) && /Antigravity/.test(menuText) && /Gemini/.test(menuText) && /94%\s*5h/.test(menuText) && /99%\s*wk/.test(menuText) && /Claude\/GPT/.test(menuText) && /100%\s*5h/.test(menuText),
    'top usage menu automatically shows Antigravity with clear Gemini and Claude/GPT limits', menuText)

  // Click Antigravity in the top menu -> pins Antigravity to the top bar chip.
  await menu.locator('[data-provider="agy"] button[data-item]').click()
  const agyChipText = await until(async () => {
    const t = (await chip.innerText().catch(() => '')).replace(/\s+/g, ' ').trim()
    return /94%\s*Gemini 5h/.test(t) ? t : null
  }, 5000)
  const agyTitle = await chip.getAttribute('title')
  ok(!!agyChipText && /Antigravity usage/.test(agyTitle || '') && /Gemini 5-hour: 94% left/.test(agyTitle || '') && /Claude\/GPT 5-hour: 100% left, starts on first use/.test(agyTitle || ''),
    'clicking Antigravity pins it to the top bar with clear pool-specific chip and hover limits', { agyChipText, agyTitle })

  // Open Usage details from the menu -> verify separate-pool note & "starts on first use".
  await chip.click()
  await menu.waitFor({ timeout: 5000 })
  await menu.locator('button', { hasText: 'Usage details' }).click()
  const agyProv = p.locator('.usage .prov', { hasText: 'Antigravity' })
  await agyProv.waitFor({ timeout: 10000 })
  if (!(await agyProv.locator('.prov-body').count())) await agyProv.locator('.prov-head').click()
  const provText = await until(async () => {
    const t = await agyProv.innerText().catch(() => '')
    return /starts on first use/.test(t) ? t : null
  }, 8000)
  ok(!!provText && /Each model group has its own 5-hour and weekly limit/.test(provText) && !/resets in now/i.test(provText),
    'Usage details clearly explains Antigravity model groups and labels unused windows "starts on first use"', provText)

  // Open Home ("New") -> verify Provider -> Hover/Flyout for Any model, then open New agent dialog.
  await p.evaluate(() => {
    const btn = document.querySelector('[data-tour="new-agent"]')
    if (btn) btn.click()
  })
  const homeChip = p.locator('.home-chips .home-chip').first()
  if (await homeChip.waitFor({ timeout: 5000 }).then(() => true, () => false)) {
    await homeChip.click()
    const anthropicRow = p.locator('.home-pop [data-mf-group="anthropic"]')
    await anthropicRow.waitFor({ timeout: 5000 })
    await anthropicRow.hover()
    const fly = p.locator('.mf-flyout[data-mf-flyout="anthropic"]')
    await fly.waitFor({ timeout: 5000 })
    const flyText = await fly.innerText()
    ok(/Claude Opus 5\.5/.test(flyText) && /Claude Sonnet 5\.5/.test(flyText),
      'Home Any model picker shows provider rows and opens a hover flyout with that provider\'s models', flyText)
    await fly.locator('[data-mf-model="anthropic:claude-sonnet-5-5"]').click()
    ok(/Claude Sonnet 5\.5/.test(await homeChip.innerText()),
      'clicking a model inside Home\'s provider flyout selects it', await homeChip.innerText())
  }
  const more = p.locator('.home-more')
  if (await more.waitFor({ timeout: 5000 }).then(() => true, () => false)) await more.click()
  const dlg = p.locator('.modal.new-agent')
  await dlg.waitFor({ timeout: 10000 })
  await dlg.locator('.na-kind', { hasText: 'Antigravity CLI' }).click()
  const opts = await until(async () => {
    const sel = dlg.locator('#na-cli-model option')
    const list = await sel.allInnerTexts().catch(() => [])
    return list.some((x) => /Gemini 4 Neon \(XHigh\)/.test(x)) ? list : null
  }, 8000)
  ok(!!opts && opts.includes('Gemini 4 Neon (XHigh)') && opts.includes('Claude Opus 5.5 (High)'),
    'New agent dialog shows Antigravity CLI models with clean readable names', opts)
  await dlg.locator('button[aria-label="Close"]').click().catch(() => p.keyboard.press('Escape'))

  // Open the Demo Agy agent in the UI -> opens in Chat view with live messages, edit diff,
  // ModelFlyout family menu, and composer send.
  await p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), agyLaunched.paneId)
  const chatView = p.locator('.chat')
  await chatView.waitFor({ timeout: 10000 })
  const initialChatText = await until(async () => {
    const t = await chatView.innerText().catch(() => '')
    return /Agy reply to: check tests/.test(t) && /Changed note\.txt/.test(t) ? t : null
  }, 10000)
  ok(!!initialChatText && /check tests/.test(initialChatText) && !/Chat isn't available/.test(initialChatText),
    'Antigravity agent opens in Chat view with messages and Changed file summary', initialChatText)

  // Open ModelChip on Demo Agy -> verify ModelFlyout family grouping, hover flyout, and search bar.
  const agyModelChip = p.locator('.model-chip').first()
  await agyModelChip.waitFor({ timeout: 8000 })
  await agyModelChip.click()
  const agyPop = p.locator('.model-pop')
  await agyPop.waitFor({ timeout: 5000 })
  const claudeFam = agyPop.locator('[data-mf-group="claude"]')
  const gemFam = agyPop.locator('[data-mf-group="gemini4"]')
  const orchFam = agyPop.locator('[data-mf-group="orchestrator"]')
  ok((await gemFam.count()) === 1 && (await claudeFam.count()) === 1 && (await orchFam.count()) === 1,
    'ModelChip groups Antigravity CLI models into Gemini 4, Orchestrator, and Claude families',
    await agyPop.innerText())
  await claudeFam.hover()
  const agyFly = p.locator('.mf-flyout[data-mf-flyout="claude"]')
  await agyFly.waitFor({ timeout: 5000 })
  ok(/Claude Opus 5\.5/.test(await agyFly.innerText()) && !/\((High|Low)\)/.test(await agyFly.innerText()),
    'hovering a family row in Antigravity ModelChip opens its portaled flyout submenu (each model once: its level beside, model-sync)', await agyFly.innerText())
  const mfSearch = agyPop.locator('.mf-search input')
  await mfSearch.fill('orchestrator')
  const searchRes = await agyPop.locator('.mf-results').innerText()
  ok(/Orchestrator \(Neon\)/.test(searchRes) && !/Claude Opus/.test(searchRes),
    'typing in ModelFlyout search filters across all families immediately', searchRes)
  await p.keyboard.press('Escape') // clears search
  await p.keyboard.press('Escape') // closes menu

  // Open Demo Claude -> hover Antigravity CLI in Handoff section -> click model in flyout ->
  // HandoffPanel opens prefilled with that agent AND model!
  await p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), cl.paneId)
  await until(async () => /Claude/i.test(await p.locator('.model-chip').first().getAttribute('aria-label').catch(() => '') || ''), 10000)
  await p.locator('.model-chip').first().click()
  const clPop = p.locator('.model-pop')
  await clPop.waitFor({ timeout: 5000 })
  const hoAgy = clPop.locator('.ho-item[data-ho-kind="agy"]')
  await hoAgy.waitFor({ timeout: 8000 })
  await hoAgy.hover()
  const hoFly = p.locator('.mf-flyout.mf-handoff[data-mf-flyout="ho-agy"]')
  await hoFly.waitFor({ timeout: 5000 })
  await hoFly.locator('[data-mf-ho-model="claude-opus-5-5-high"]').click()
  const hoPanel = p.locator('.ho-pop')
  await hoPanel.waitFor({ timeout: 5000 })
  const prefilled = await hoPanel.locator('#ho-model').inputValue()
  ok(prefilled === 'claude-opus-5-5-high',
    'hovering an agent in Handoff shows its models in a flyout and clicking one prefills HandoffPanel', prefilled)
  await p.keyboard.press('Escape')
  await p.keyboard.press('Escape')

  // Return to Demo Agy -> expand Changed note.txt -> verifies diff loads from /transcript/diffs.
  await p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), agyLaunched.paneId)
  await chatView.waitFor({ timeout: 10000 })
  await chatView.locator('.reply-changes .tool-summary').click()
  const diffShown = await until(async () => {
    const t = await chatView.locator('.rc-diff').innerText().catch(() => '')
    return /hello from agy/.test(t) ? t : null
  }, 8000)
  ok(!!diffShown, 'expanding Changed file under an Antigravity reply shows its diff', diffShown)

  // Send a follow-up message from the Chat composer -> live reply appears in Chat.
  const box = p.locator('.composer textarea')
  await box.waitFor({ timeout: 8000 })
  await box.fill('follow up from chat')
  await box.press('Enter')
  const followUp = await until(async () => {
    const t = await chatView.innerText().catch(() => '')
    return /Agy reply to: follow up from chat/.test(t) ? t : null
  }, 10000)
  ok(!!followUp, 'sending a follow-up message from Bridge AI Chat to Antigravity streams the reply live', followUp)

  // Home's Start an Agent tile: portaled chip menu stays unclipped over the tile and supports
  // both Any-model provider flyouts and Antigravity CLI multi-family model picking.
  await kit.api('/settings', { home: { on: true } }, 'PATCH')
  await kit.api('/home-layout', { for: 'computer', tiles: ['start', 'now'], size: { start: [3, 2] } })
  const homeNav = p.locator('.rail-nav-btn', { hasText: 'Home' }).first()
  await homeNav.waitFor({ timeout: 10000 })
  await homeNav.click()
  const startTile = p.locator('[data-tile="start"]')
  await startTile.waitFor({ timeout: 10000 })
  const tileAgentChip = startTile.locator('.home-chips .home-chip').first()
  await tileAgentChip.click()
  const tilePop = p.locator('.home-pop.home-pop-portal')
  await tilePop.waitFor({ timeout: 5000 })
  const tilePopBox = await tilePop.boundingBox()
  const tileAnthropic = tilePop.locator('[data-mf-group="anthropic"]')
  await tileAnthropic.waitFor({ timeout: 5000 })
  await tileAnthropic.hover()
  const tileFly = p.locator('.mf-flyout[data-mf-flyout="anthropic"]')
  await tileFly.waitFor({ timeout: 5000 })
  ok(!!tilePopBox && tilePopBox.height >= 120 && /Claude Opus 5\.5/.test(await tileFly.innerText()),
    'Home Start an Agent tile portals its agent/model menu unclipped with working provider flyouts', tilePopBox)
  await tilePop.locator('button', { hasText: 'Antigravity CLI' }).click()
  const tileModelChip = startTile.locator('.home-chip-model .home-chip')
  await tileModelChip.waitFor({ timeout: 5000 })
  await tileModelChip.click()
  const tileCliPop = p.locator('.home-pop.home-pop-portal')
  await tileCliPop.waitFor({ timeout: 5000 })
  const tileClaudeFam = tileCliPop.locator('[data-mf-group="claude"]')
  await tileClaudeFam.waitFor({ timeout: 5000 })
  await tileClaudeFam.hover()
  const tileCliFly = p.locator('.mf-flyout[data-mf-flyout="claude"]')
  await tileCliFly.waitFor({ timeout: 5000 })
  await tileCliFly.locator('[data-mf-model="claude-opus-5-5-high"]').click()
  ok(/Claude Opus 5\.5 \(High\)/.test(await tileModelChip.innerText()),
    'Home Start an Agent tile lets you pick an Antigravity CLI model from its portaled flyout', await tileModelChip.innerText())
  await kit.api('/settings', { home: { on: false } }, 'PATCH')

  ok(errors.length === 0, 'desktop: no page errors', errors)
  await ctx.close()

  // Phone (.app.narrow) drill-in check: tapping a family drills in with Back · <Family> and 48px targets.
  const { ctx: pCtx, p: pp, errors: pErrs } = await page(b, kit.url, { phone: true })
  await pp.locator('.tabbar').waitFor({ timeout: 15000 })
  await until(async () => {
    if (await pp.locator('.model-chip').first().isVisible().catch(() => false)) return true
    await pp.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), agyLaunched.paneId)
    return pp.locator('.model-chip').first().waitFor({ timeout: 2500 }).then(() => true, () => false)
  }, 15000, 0)
  await pp.locator('.model-chip').first().waitFor({ timeout: 5000 })
  await pp.locator('.model-chip').first().click()
  const pPop = pp.locator('.model-pop')
  await pPop.waitFor({ timeout: 5000 })
  const pClaude = pPop.locator('[data-mf-group="claude"]')
  await pClaude.waitFor({ timeout: 5000 })
  const rowHeight = await pClaude.evaluate((el) => el.getBoundingClientRect().height)
  await pClaude.click()
  const backBtn = pPop.locator('[data-mf-back]')
  await backBtn.waitFor({ timeout: 5000 })
  const backText = await backBtn.innerText()
  const drillText = await pPop.locator('.mf-drill').innerText()
  ok(rowHeight >= 48 && /Back\s*·\s*Claude/.test(backText) && /Claude Opus 5\.5/.test(drillText) && (await pp.locator('.mf-flyout').count()) === 0,
    'mobile (.app.narrow) uses 48px drill-in with Back · <Provider> header and no hover flyout',
    { rowHeight, backText, drillText })
  // First Escape exits the mobile drill-in; second closes the model popover.
  await pp.keyboard.press('Escape')
  await pClaude.waitFor({ timeout: 5000 })
  await pp.keyboard.press('Escape')
  await pPop.waitFor({ state: 'hidden', timeout: 5000 })

  // Mobile Chat tab: Antigravity running subagent + Ctrl+K approval works end-to-end without a physical keyboard.
  await kit.api(`/agents/${encodeURIComponent(agyLaunched.paneId)}/prompt`, { text: 'subagent-approve' })
  const agyBlocked = await until(async () => (await kit.api('/fleet')).agents.find((a) => a.paneId === agyLaunched.paneId && a.status === 'blocked'), 15000, 250)
  ok(!!agyBlocked, 'Antigravity CLI with a subagent Ctrl+K banner transitions to blocked even while main OSC 7501 is working', agyBlocked)
  const subResp = await until(async () => { const r = await kit.api(`/agents/${encodeURIComponent(agyLaunched.paneId)}/subagents`); return r.items?.length && r.approval ? r : null }, 15000, 300)
  ok(!!subResp && subResp.items.some((i) => i.description === 'Test Runner') && subResp.approval.actions.some((a) => a.key === 'ctrl+k'),
    '/api/agents/:pane/subagents exposes Antigravity subagent and Ctrl+K approval actions', subResp)
  // (On a phone the card asking for it says which subagent it is: no second list of them under it.)
  const mobileTray = pp.locator('.sa-tray, .blocked-card').first()
  await mobileTray.waitFor({ timeout: 15000 })
  const mobileApprove = pp.locator('.blocked-card .q-opt, [data-subagent-approval] button').filter({ hasText: /Approve/ }).first()
  await mobileApprove.waitFor({ timeout: 15000 })
  ok(/Test Runner/.test(await mobileTray.innerText()) && /⌃K/.test(await mobileApprove.innerText()),
    'mobile Chat tab renders Antigravity subagent tray and tappable ⌃K Approve button', { tray: await mobileTray.innerText(), btn: await mobileApprove.innerText() })
  await shot(pp, 'antigravity-mobile-subagent-approval')
  await mobileApprove.click()
  const gotCtrlK = await until(() => { try { return fs.readFileSync(path.join(kit.home, 'agy-keys.log'), 'utf8').includes('ctrl+k') } catch { return false } }, 15000, 200)
  const agyResumed = await until(async () => (await kit.api('/fleet')).agents.find((a) => a.paneId === agyLaunched.paneId && a.status !== 'blocked'), 15000, 250)
  ok(!!gotCtrlK && !!agyResumed, 'tapping ⌃K Approve on mobile delivers Ctrl+K to Antigravity CLI and clears the blocked prompt', { gotCtrlK, status: agyResumed?.status })

  ok(pErrs.length === 0, 'phone: no page errors', pErrs)
  await pCtx.close()
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b?.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
