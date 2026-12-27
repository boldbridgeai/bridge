// What Claude Code's short names stand for, in the model picker (server/models.js,
// src/models.js), from made-up agents and transcripts (no server): an agent asked
// for "opus" that replies as claude-opus-5-5 teaches the menu that Opus is Opus 5.5; one started on
// your default teaches what that is; a reply from before a /model since doesn't count; a newer
// reply moves the name on (a Claude Code update); and it's still known after a restart
// (model-names.json).
import fs from 'node:fs'
import path from 'node:path'
import { checks, OUT } from '../lib/harness.mjs'
import { agentRows, rowOf } from '../../src/models.js'

const { ok, done } = checks('model-names')

const scratch = path.join(OUT, 'kits', `model-names-${process.pid}`)
fs.rmSync(scratch, { recursive: true, force: true })
const home = path.join(scratch, 'home')
const data = path.join(scratch, 'data')
fs.mkdirSync(home, { recursive: true })
process.env.BRIDGE_HOME = data
process.env.HOME = home
process.env.USERPROFILE = home // Windows' home, for os.homedir() there
const cwd = path.join(home, 'code', 'shop')
const projects = path.join(home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
fs.mkdirSync(projects, { recursive: true })

const at = (min) => new Date(Date.now() - min * 60000).toISOString()
const reply = (model, min) => ({ type: 'assistant', timestamp: at(min), message: { role: 'assistant', model, content: [{ type: 'text', text: 'Done.' }] } })
const transcript = (sid, lines) => fs.writeFileSync(path.join(projects, `${sid}.jsonl`), lines.map((l) => JSON.stringify(l)).join('\n') + '\n')

const load = async (tag) => {
  const m = await import(`../../server/models.js?${tag}`)
  const agents = new Map()
  const models = m.makeModels({ rt: {}, cfg: { agents: {} }, findAgent: async (id) => agents.get(id) })
  return { agents, view: models.view }
}

{
  const { agents, view } = await load('first')
  transcript('s-opus', [reply('claude-opus-5-5', 5)])
  agents.set('p1', { paneId: 'p1', kind: 'claude', sessionId: 's-opus', cwd, model: 'opus' })
  const v1 = await view('p1')
  ok(v1.named?.opus === 'claude-opus-5-5', 'an agent started on "opus" that replies as claude-opus-5-5: Opus is Opus 5.5', v1.named)
  ok(v1.models.includes('claude-opus-5-6') && v1.models.includes('claude-sonnet-5-6'), 'while Opus is Opus 5.5, the menu lists Opus 5.6 and Sonnet 5.6 by name', v1.models)

  transcript('s-plain', [reply('claude-sonnet-5-5', 4)])
  agents.set('p2', { paneId: 'p2', kind: 'claude', sessionId: 's-plain', cwd })
  const v2 = await view('p2')
  ok(v2.named?.default === 'claude-sonnet-5-5' && v2.named?.opus === 'claude-opus-5-5', 'one started on your default teaches what the default is, and Opus stays known', v2.named)

  // Asked for "haiku", then /model sonnet typed in it, and its last reply is from before that.
  transcript('s-moved', [
    reply('claude-haiku-5-0', 9),
    { type: 'user', timestamp: at(8), message: { role: 'user', content: '<command-name>/model</command-name>\n<command-args>sonnet</command-args>' } },
    { type: 'user', timestamp: at(8), message: { role: 'user', content: '<local-command-stdout>Set model to Sonnet 5.5 (claude-sonnet-5-5)</local-command-stdout>' } },
  ])
  agents.set('p3', { paneId: 'p3', kind: 'claude', sessionId: 's-moved', cwd, model: 'haiku' })
  const v3 = await view('p3')
  ok(!v3.named?.haiku, 'a reply from before a /model since says nothing about the name it was asked for', v3.named)

  transcript('s-opus', [reply('claude-opus-5-5', 5), reply('claude-opus-5-6', 1)])
  const v4 = await view('p1')
  ok(v4.named?.opus === 'claude-opus-5-6', 'a newer reply moves the name on (a Claude Code update)', v4.named)
  ok(v4.models.includes('opus') && !v4.models.includes('claude-opus-5-6') && v4.models.includes('claude-sonnet-5-6'), 'once Opus is Opus 5.6, the menu lists it once', v4.models)
  agents.set('p5', { paneId: 'p5', kind: 'claude', sessionId: null, cwd, model: 'claude-opus-5-6' })
  const own = await view('p5')
  ok(own.checked === 'claude-opus-5-6' && own.models.includes('claude-opus-5-6'), 'an agent started on it by its full name keeps its ticked line', own.models)

  transcript('s-old', [reply('claude-opus-5-1', 30)])
  agents.set('p4', { paneId: 'p4', kind: 'claude', sessionId: 's-old', cwd, model: 'opus' })
  const v5 = await view('p4')
  ok(v5.named?.opus === 'claude-opus-5-6', 'an older conversation\'s reply doesn\'t move it back', v5.named)

  agents.set('c1', { paneId: 'c1', kind: 'codex', sessionId: null, cwd })
  const v6 = await view('c1').catch((e) => ({ error: e.message }))
  ok(v6 && !v6.error && v6.named === undefined, 'other agents\' menus carry no Claude names', v6)
}

{
  const saved = JSON.parse(fs.readFileSync(path.join(data, 'model-names.json'), 'utf8'))
  ok(saved.opus?.id === 'claude-opus-5-6' && saved.default?.id === 'claude-sonnet-5-5', 'kept in model-names.json', saved)
  const { agents, view } = await load('again')
  agents.set('p9', { paneId: 'p9', kind: 'claude', sessionId: null, cwd })
  const v = await view('p9')
  ok(v.named?.opus === 'claude-opus-5-6', 'and known again after a restart, before any reply', v.named)
}

// The picker's rows (src/models.js agentRows), from what the server says each short name stands for.
{
  const listed = ['opus', 'sonnet', 'claude-opus-5-6', 'claude-sonnet-5-6']
  const old = agentRows('claude', { models: listed, stands: { opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-6' } })
  ok(rowOf(old, 'opus')?.name === 'Opus 5.5' && old.some((r) => r.name === 'Opus 5.6' && !r.ids.includes('opus')), 'a short name on an older model than one listed is a row of its own, by that model\'s name', old)
  const now = agentRows('claude', { models: listed, stands: { opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6' } })
  ok(now.map((r) => r.name).join('|') === 'Opus 5.6|Sonnet 5.6' && rowOf(now, 'opus') === rowOf(now, 'claude-opus-5-6'), 'once it stands for the one listed, they are one row', now)
}

fs.rmSync(scratch, { recursive: true, force: true })
process.exit(done().fail ? 1 : 0)
