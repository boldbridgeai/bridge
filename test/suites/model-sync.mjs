// The running agent's model menu offers what each agent's own /model does, and follows a change made
// in its terminal (server/models.js view, set; transcripts.js modelOf; src/recommended.js effortsFor),
// from fixture logs and screens, with no server and no agent:
//   levels   Claude Code: low to max (its /effort), none on a model without effort, Opus 4.6 without
//            xhigh; Codex: each model's own (gpt-6.3-astra up to Ultra and Persistent, gpt-5.5 up to
//            xhigh), and its speed; Antigravity CLI: the levels its model has variants for, its models
//            listed once each by their base. The task's effort chip (Recommended.jsx) takes the same list.
//   reading  Claude Code: an /effort typed in its terminal, its own /model list (which doesn't say the
//            level: said so, not ticked), /effort status; Codex: its turn context, a /model applied
//            in its log (thread_settings_applied, with its speed), and its footer ("GPT-6.1 Terra max
//            fast · …"), which wins; Antigravity CLI: the model and level of its latest reply.
//   asking   a level that isn't one, a speed for an agent without one, a level for one that takes it
//            only at the start: each refused with why.
import fs from 'node:fs'
import path from 'node:path'
import { checks, OUT, ROOT } from '../lib/harness.mjs'

const { ok, done } = checks('model-sync')

const scratch = path.join(OUT, 'kits', `model-sync-${process.pid}`)
fs.rmSync(scratch, { recursive: true, force: true })
const home = path.join(scratch, 'home')
const data = path.join(scratch, 'data')
const nobin = path.join(scratch, 'bin') // nothing on PATH: no agent is ever run
for (const d of [home, data, nobin]) fs.mkdirSync(d, { recursive: true })
Object.assign(process.env, { BRIDGE_HOME: data, HOME: home, USERPROFILE: home, PATH: nobin, CODEX_HOME: path.join(home, '.codex'), AGY_HOME: path.join(home, '.gemini', 'antigravity-cli') })
const cwd = path.join(home, 'code', 'shop')
fs.mkdirSync(cwd, { recursive: true })
const at = (min) => new Date(Date.now() - min * 60000).toISOString()
const jsonl = (file, rows) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n') }

const rec = await import('../../src/recommended.js')
const { makeModels, LEVELS } = await import('../../server/models.js')
const agents = new Map()
const screens = new Map()
const models = makeModels({ rt: { read: async (id) => screens.get(id) || '' }, cfg: { agents: {} }, findAgent: async (id) => agents.get(id), restart: async () => ({}), pushFleet: () => {} })

// ---------- 1 and 5: the levels each one's /model offers, one list for the chip and the menu ----------
{
  ok(JSON.stringify(rec.effortsFor('claude', 'claude-opus-5-5')) === '["low","medium","high","xhigh","max"]', 'Claude Code: low, medium, high, xhigh and max, as its /effort takes them', rec.effortsFor('claude', 'claude-opus-5-5'))
  ok(!rec.effortsFor('claude', 'claude-opus-4-6').includes('xhigh') && rec.effortsFor('claude', 'claude-haiku-4-5').length === 0, 'Claude Code: Opus 4.6 has no xhigh, and a model its docs give no effort has none')
  ok(rec.defaultEffort('claude', 'claude-opus-5-5') === 'medium' && rec.defaultEffort('claude', 'claude-opus-4-7') === 'xhigh', 'Claude Code: its own default for each model, as its docs say')
  ok(['claude-opus-5-6', 'claude-sonnet-5-6'].every((m) => JSON.stringify(rec.effortsFor('claude', m)) === '["low","medium","high","xhigh","max"]' && rec.defaultEffort('claude', m) === 'medium'), 'Claude Code: Opus 5.6 and Sonnet 5.6 take the same levels, medium by default', ['claude-opus-5-6', 'claude-sonnet-5-6'].map((m) => [rec.effortsFor('claude', m), rec.defaultEffort('claude', m)]))
  ok(JSON.stringify(rec.effortsFor('codex', 'gpt-6.3-astra')) === '["low","medium","high","xhigh","max","ultra","persistent"]' && JSON.stringify(rec.effortsFor('codex', 'gpt-5.5')) === '["low","medium","high","xhigh"]', 'Codex: each model\'s own levels, Ultra and Persistent where its catalog has them')
  ok(JSON.stringify(rec.effortsFor('agy', 'gemini-4-carbon-high', ['gemini-4-carbon-high', 'gemini-4-carbon-low', 'gemini-4-neon-xhigh'])) === '["low","high"]', 'Antigravity CLI: the levels its model has variants for')
  ok(rec.fitEffort('agy', 'xhigh', 'gemini-4-carbon', ['gemini-4-carbon-high', 'gemini-4-carbon-low']) === 'high' && rec.fitEffort('claude', 'xhigh', 'claude-opus-4-6') === 'high', 'a level a model hasn\'t: the highest it has below it, as Claude Code does itself')
  ok(LEVELS.every((l) => rec.isEffort(l)), 'every level the menu sends is one the server takes')
  const chip = fs.readFileSync(path.join(ROOT, 'src', 'components', 'picker', 'LaunchPicker.jsx'), 'utf8')
  const server = fs.readFileSync(path.join(ROOT, 'server', 'models.js'), 'utf8')
  ok(/effortsFor\(kind, full \|\| null, list\)/.test(chip) && /effortsFor\(a\.kind, model, list\)/.test(server) && !/EFFORTS\.map/.test(chip), 'the picker\'s effort for a new agent and the running menu take their levels from the same list (effortsFor)')
}

// ---------- 3: Claude Code, from its log ----------
{
  const projects = path.join(home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
  const file = path.join(projects, 'c-1.jsonl')
  const reply = (model, min) => ({ type: 'assistant', timestamp: at(min), message: { role: 'assistant', model, content: [{ type: 'text', text: 'Done.' }] } })
  const cmd = (name, arg, said, min) => [
    { type: 'user', timestamp: at(min), message: { role: 'user', content: `<command-name>/${name}</command-name>\n<command-message>${name}</command-message>\n<command-args>${arg}</command-args>` } },
    { type: 'user', timestamp: at(min), message: { role: 'user', content: `<local-command-stdout>${said}</local-command-stdout>` } },
  ]
  agents.set('c', { paneId: 'c', kind: 'claude', sessionId: 'c-1', cwd, model: 'opus', effort: 'high', status: 'idle' })
  jsonl(file, [reply('claude-opus-5-5', 10)])
  let v = await models.view('c')
  ok(v.mode === 'switch' && v.level?.current === 'high' && v.level.source === 'started' && v.level.levels.length === 5, 'Claude Code: the level it started with, its five levels offered', v.level)
  jsonl(file, [reply('claude-opus-5-5', 10), ...cmd('effort', 'max', 'Set effort level to max (this session only): Maximum capability with deepest reasoning.', 8)])
  v = await models.view('c')
  ok(v.level?.current === 'max' && v.level.source === 'agent', 'Claude Code: /effort max typed in its terminal shows as Max', v.level)
  jsonl(file, [reply('claude-opus-5-5', 10), ...cmd('effort', 'max', 'Set effort level to max (this session only)', 8), ...cmd('model', '', 'Set model to Sonnet 5.5 and saved as your default for new sessions', 6)])
  v = await models.view('c')
  ok(v.current === 'claude-sonnet-5-5' && v.level?.current === null && v.level.unsure === true, 'Claude Code: a pick in its own /model list shows the model, and says it can\'t tell the level rather than show Max', { current: v.current, level: v.level })
  jsonl(file, [reply('claude-opus-5-5', 10), ...cmd('model', '', 'Set model to Sonnet 5.5 and saved as your default for new sessions', 6), ...cmd('effort', 'status', 'Effort level: auto (currently high)', 4)])
  v = await models.view('c')
  ok(v.level?.current === 'high' && !v.level.unsure, 'Claude Code: /effort status says the level again', v.level)
  jsonl(file, [reply('claude-opus-5-5', 10), ...cmd('model', 'opus', 'Set model to Opus 5.5 with low effort', 3)])
  v = await models.view('c')
  ok(v.level?.current === 'low', 'Claude Code: a /model that names its level ("with low effort")', v.level)
}

// ---------- 3: Codex, from its log and its footer ----------
{
  const day = path.join(home, '.codex', 'sessions', '2026', '12', '16')
  const id = '0193e0c2-1111-7000-8000-000000000001'
  const file = path.join(day, `rollout-2026-12-16T09-00-00-${id}.jsonl`)
  const meta = { timestamp: at(20), type: 'session_meta', payload: { id, cwd, originator: 'codex-tui', cli_version: '0.178.0' } }
  const ctx = (model, effort, min) => ({ timestamp: at(min), type: 'turn_context', payload: { cwd, model, effort, summary: 'none', collaboration_mode: { mode: 'default', settings: { model, reasoning_effort: effort } } } })
  agents.set('x', { paneId: 'x', kind: 'codex', sessionId: id, cwd, status: 'idle' })
  jsonl(file, [meta, ctx('gpt-6.3-astra', 'high', 15)])
  let v = await models.view('x')
  ok(v.mode === 'switch' && v.current === 'gpt-6.3-astra' && v.level?.current === 'high' && v.level.levels.includes('persistent') && v.level.speeds?.length === 2, 'Codex: switched in place; its model and level from its turn context, its levels and speeds offered', { mode: v.mode, current: v.current, level: v.level })
  ok(v.labels?.['gpt-6.3-astra'] === 'GPT-6.3-Astra', 'Codex: its models by the names its /model gives them', v.labels)
  jsonl(file, [meta, ctx('gpt-6.3-astra', 'high', 15), { timestamp: at(5), type: 'event_msg', payload: { type: 'thread_settings_applied', thread_settings: { model: 'gpt-6.2-sol', service_tier: 'priority', reasoning_effort: 'xhigh' } } }])
  v = await models.view('x')
  ok(v.current === 'gpt-6.2-sol' && v.checked === 'gpt-6.2-sol' && v.level?.current === 'xhigh' && v.level.speed === 'fast' && !v.level.levels.includes('persistent'), 'Codex: a /model typed in its terminal (its log\'s settings change): model, level and Fast', { current: v.current, level: v.level })
  screens.set('x', ['• Done.', '', '\x1b[1m›\x1b[0m \x1b[2mAsk Codex to do anything\x1b[0m', '', '\x1b[2m  GPT-6.1 Terra max fast · Context 3% used · ~/code/shop\x1b[0m'].join('\r\n'))
  v = await models.view('x')
  ok(v.current === 'gpt-6.1-terra' && v.level?.current === 'max' && v.level.speed === 'fast', 'Codex: its footer says what it\'s on now, before its log does', { current: v.current, level: v.level })
  screens.set('x', ['\x1b[1m›\x1b[0m \x1b[2mAsk Codex to do anything\x1b[0m', '', '\x1b[2m  GPT-5.5 default · ~/code/shop\x1b[0m'].join('\r\n'))
  v = await models.view('x')
  ok(v.current === 'gpt-5.5' && v.level?.current === null && v.level.speed === 'standard' && v.level.levels.length === 4, 'Codex: on its default level, nothing ticked, and only the levels that model has', v.level)
}

// ---------- 3: Antigravity CLI, from its replies ----------
{
  const id = 'agy-conv-0001'
  const file = path.join(home, '.gemini', 'antigravity-cli', 'brain', id, '.system_generated', 'logs', 'transcript_full.jsonl')
  jsonl(file, [
    { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: at(9), content: '<USER_REQUEST>\nHi\n</USER_REQUEST>' },
    { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: at(8), model: 'gemini-4-carbon-low', content: 'Hello.' },
  ])
  agents.set('g', { paneId: 'g', kind: 'agy', sessionId: id, cwd, model: 'gemini-4-neon-high', status: 'idle' })
  const v = await models.view('g')
  ok(v.mode === 'switch' && v.current === 'gemini-4-carbon' && v.level?.current === 'low' && v.level.reads === 'reply', 'Antigravity CLI: its latest reply\'s model and level, and that a change in its terminal shows with its next reply', { current: v.current, level: v.level })
  ok(v.models.includes('gemini-4-carbon') && !v.models.some((m) => /-(low|medium|high|xhigh)$/.test(m)) && v.labels?.['gemini-4-carbon'] === 'Gemini 4 Carbon', 'Antigravity CLI: each model once, by its base, as its /model groups them', v.models)
  ok(JSON.stringify(v.level.levels) === '["low","medium","high"]', 'Antigravity CLI: the levels Gemini 4 Carbon has', v.level.levels)
}

// ---------- 2: what's refused, and why ----------
{
  const no = async (pane, body) => models.set(pane, body).then(() => null, (e) => e.message)
  ok(/reasoning level/.test(await no('c', { effort: 'turbo' }) || ''), 'a level that isn\'t one is refused')
  ok(/speed/.test(await no('c', { speed: 'fast' }) || ''), 'a speed for an agent without one is refused')
  agents.set('q', { paneId: 'q', kind: 'gemini', sessionId: 's', cwd, status: 'idle' })
  ok(/takes its reasoning level when it starts/.test(await no('q', { effort: 'high' }) || ''), 'a level for an agent that takes one only when it starts says so')
}

fs.rmSync(scratch, { recursive: true, force: true })
process.exit(done().fail ? 1 : 0)
