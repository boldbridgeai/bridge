// The model an agent is on, and switching it from the message box.
//
// Agents with their own switch command (Claude Code's /model) switch in place: the command goes
// in like any message, so it waits its turn when the agent is busy, and what the agent says back
// confirms it. Agents without one (Codex: its /model only opens a picker) restart on the new
// model, resuming the same conversation, the way Continue on another account does.
//
// What you pick is kept per conversation in the data folder (models.json), so a restart, a
// resume from Closed agents, or Continue on another account keeps it.
import fs from 'node:fs'
import { adapter, caps, modelsFor } from './agents.js'
import { modelOf } from './transcripts.js'
import { dataFile, ensureDir, DATA, writeFileAtomic } from './paths.js'
import { promptSafe } from './promptsafe.js'
import * as queue from './queue.js'
import * as chatModels from './chatmodels.js'
import { BUILTINS } from './commands.js'

const FILE = dataFile('models.json')
let picked = {} // `${kind}:${sessionId}` or `pane:${paneId}` -> { model, at }
try { picked = JSON.parse(fs.readFileSync(FILE, 'utf8')) || {} } catch { picked = {} }
function save() {
  // The newest few hundred are plenty: older conversations fall back to your default.
  const keys = Object.keys(picked)
  if (keys.length > 400) for (const k of keys.sort((a, b) => (picked[a].at || '').localeCompare(picked[b].at || '')).slice(0, keys.length - 400)) delete picked[k]
  try { ensureDir(DATA); writeFileAtomic(FILE, JSON.stringify(picked, null, 2)) } catch { /* read-only disk: keep going */ }
}
const keysOf = (a) => [a.sessionId && `${a.kind}:${a.sessionId}`, a.paneId && `pane:${a.paneId}`].filter(Boolean)

// What you picked for this agent's conversation: a model name, 'default', or null (nothing yet).
export function chosen(a) {
  for (const k of keysOf(a)) if (picked[k]) return picked[k].model
  return null
}
// For a launch: the model to start with ('default' starts without one), or undefined.
export const forLaunch = (kind, sessionId) => (sessionId && picked[`${kind}:${sessionId}`]?.model) || undefined
export function remember(a, model) {
  const at = new Date().toISOString()
  for (const k of keysOf(a)) picked[k] = { model, at }
  save()
}
// Models picked before for this kind of agent, newest first (the menu offers them again).
const recent = (kind) => [...new Set(Object.entries(picked).filter(([k, v]) => k.startsWith(`${kind}:`) && v.model !== 'default')
  .sort((x, y) => (y[1].at || '').localeCompare(x[1].at || '')).map(([, v]) => v.model))].slice(0, 6)

// What Claude Code's short names stand for ("opus" is claude-opus-5-5 today), learnt from its
// replies to an agent asked for one, so the menu can say "Opus 5.5" and not just "Opus". The newest
// reply wins: a Claude Code update moves "opus" on. Kept in model-names.json.
const NAMES_FILE = dataFile('model-names.json')
const SHORT = new Set(['opus', 'sonnet', 'haiku', 'fable', 'best', 'default'])
let named = {} // short name -> { id, at }
try { named = JSON.parse(fs.readFileSync(NAMES_FILE, 'utf8')) || {} } catch { named = {} }
function learn(asked, reply) {
  const short = String(asked || '').replace(/\[1m\]$/i, '').toLowerCase()
  const id = String(reply?.model || '').replace(/\[1m\]$/i, '')
  if (!SHORT.has(short) || !/^claude-[\w.-]+$/.test(id) || !reply.at) return
  if (named[short] && (named[short].id === id || named[short].at >= reply.at)) return
  named[short] = { id, at: reply.at }
  try { ensureDir(DATA); writeFileAtomic(NAMES_FILE, JSON.stringify(named, null, 2)) } catch { /* read-only disk: keep going */ }
}

// A model name as a CLI takes it: "opus", "sonnet[1m]", "claude-opus-5-5", "gpt-5-codex",
// "openrouter/x/y". Nothing that a shell or the agent's input could read as more than a name.
export const validModel = (m) => typeof m === 'string' && /^[A-Za-z0-9][\w.:/@[\]-]{0,99}$/.test(m)

// switch: in place; restart: restarts on it (needs a conversation to resume); fixed: set when it
// starts, shown but not changed here; null: the agent has no model setting at all.
export function modeOf(kind) {
  const a = adapter(kind)
  if (a.switchModel) return 'switch'
  // (One that only goes on with its folder's last conversation, with no id, starts on its model.)
  if (a.model && a.resume && !a.continues) return 'restart'
  if (a.model) return 'fixed'
  return null
}

// For one Bridge AI can't switch from here (fixed, or no model setting): what opens its own model
// list in its terminal, for the menu to offer instead: its keys (Amp's Ctrl+S: agents.js pickModel,
// { keys, label }), or its command (Copilot CLI's /model, OpenCode's /models, as commands.js lists
// each one's: { command }); null for one with neither, which the menu says can't change.
export function pickerOf(kind) {
  const k = adapter(kind).pickModel
  if (k?.keys?.length) return { keys: k.keys, label: k.label || k.keys.join(' ') }
  const c = (BUILTINS[kind] || []).find((x) => (x.name === 'model' || x.name === 'models') && x.mode === 'terminal')
  return c ? { command: `/${c.name}` } : null
}

// eslint-disable-next-line no-control-regex
const plain = (s) => String(s || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\r/g, '')
const screenLines = (ansi) => plain(ansi).split('\n').map((l) => l.trim()).filter(Boolean)
// What an agent prints when its model changes: Claude Code "Set model to …", Aider "Main model: …".
const SAID = /(set model to\b.*|kept model as\b.*|main model:\s*\S+.*)$/i

// restart(a, { model }): the agent started again on that model, in its conversation and its tab's
// place (index.js restartAgent). autoOf(a): what a chat's Auto starts with and falls back on
// (index.js chatAuto), for its menu to say.
export function makeModels({ rt, cfg, findAgent, restart, pushFleet, autoOf = null }) {
  // A switch in progress or just finished, per pane: { model, at, state, said, queueId }.
  // state: queued (waiting for the agent to be free), sent, confirm (the agent asks you to
  // confirm), done, failed, unconfirmed (no word back).
  const switching = new Map()

  // Claude Code says how the switch went in its transcript; the screen is the fallback (a
  // conversation with no messages yet has no transcript, and other agents only print it).
  async function watch(paneId, s, before) {
    const t0 = Date.now()
    let idleSince = null
    const tick = async () => {
      if (switching.get(paneId) !== s || ['done', 'failed', 'unconfirmed'].includes(s.state)) return
      const a = await findAgent(paneId).catch(() => null)
      if (!a) { switching.delete(paneId); return }
      const waiting = s.queueId && (queue.all()[paneId] || []).some((x) => x.id === s.queueId)
      if (s.state === 'queued' && !waiting) { s.state = 'sent'; s.sentAt = Date.now() }
      let said = null
      let ok = true
      try {
        const m = modelOf(a)
        if (m?.set && m.set.at && new Date(m.set.at).getTime() >= s.at - 2000) { said = m.set.said; ok = m.set.ok }
      } catch { /* no transcript yet */ }
      if (!said && s.state !== 'queued') {
        try {
          const fresh = screenLines(await rt.read(paneId, 40)).filter((l) => !before.has(l))
          const hit = fresh.reverse().map((l) => SAID.exec(l)).find(Boolean)
          if (hit) said = hit[1].trim()
        } catch { /* screen unreadable for now */ }
      }
      if (said) {
        s.said = said
        s.state = ok && /^(set model to|main model:)/i.test(said) ? 'done' : 'failed'
        if (s.state === 'done') { remember(a, s.model); await rt.setModel?.(paneId, s.model === 'default' ? null : s.model) }
        pushFleet()
        return
      }
      if (a.status === 'blocked' && s.state !== 'queued') s.state = 'confirm'
      else if (s.state === 'confirm') s.state = 'sent'
      // Sent, the agent is free again, and still no word: say so rather than wait forever.
      idleSince = s.state === 'sent' && a.status !== 'working' ? idleSince || Date.now() : null
      if ((idleSince && Date.now() - idleSince > 20000) || Date.now() - t0 > 45 * 60000) { s.state = 'unconfirmed'; return }
      setTimeout(tick, 1000)
    }
    setTimeout(tick, 600)
  }

  // Everything the message box's model menu needs for one agent.
  async function view(paneId) {
    const a = await findAgent(paneId)
    const ad = adapter(a.kind)
    const mode = modeOf(a.kind)
    let m = null
    try { m = modelOf(a) } catch { /* no transcript */ }
    const pick = chosen(a)
    const s = switching.get(paneId) || null
    // What it's on: the newest of its latest reply's model, a /model since, and a switch or restart
    // from here since (a restarted Codex logs its model with its next turn); else what it started on.
    const replyAt = m?.reply?.at ? new Date(m.reply.at).getTime() : 0
    const setAt = m?.switched?.at ? new Date(m.switched.at).getTime() : 0
    let current = setAt > replyAt ? m.switched.model : m?.reply?.model || null
    let source = current ? 'agent' : null
    if (s?.state === 'done' && (!current || s.at > Math.max(replyAt, setAt))) { current = s.model; source = 'switch' }
    // A restart on a model always starts on it, so a pick newer than its last turn is what it's on
    // (also after Bridge AI restarts, when the switch above is forgotten).
    const pickAt = Math.max(0, ...keysOf(a).map((k) => (picked[k]?.at ? new Date(picked[k].at).getTime() : 0)))
    if (mode === 'restart' && pick && pickAt > Math.max(replyAt, setAt)) { current = pick; source = 'picked' }
    if (!current && pick) { current = pick; source = 'picked' }
    if (!current && a.model) { current = a.model; source = 'started' }
    if (!current && cfg.agents?.[a.kind]?.model) { current = cfg.agents[a.kind].model; source = 'settings' }
    // The menu's tick: what you picked here, or a /model typed in the agent itself since, or what it started on.
    let checked = pick || a.model || cfg.agents?.[a.kind]?.model || 'default'
    if (m?.switched?.arg && setAt > pickAt) checked = m.switched.arg
    // A reply since it was last asked for a short name says what that name stands for now.
    if (a.kind === 'claude' && replyAt > Math.max(setAt, pickAt)) learn(checked, m.reply)
    // A chat with any model: every model you can reach now, by name ("gpt-5 (OpenAI)"), and Auto
    // (chatagent.js: your smartest model first, the next at a limit or with no connection).
    const reach = a.kind === 'chat' ? await chatModels.models().catch(() => []) : null
    const live = !reach ? await modelsFor(a.kind).catch(() => ({ models: ad.models || [], labels: {} })) : null
    if (reach && current) checked = current
    const auto = reach && autoOf ? await autoOf(a).catch(() => null) : null
    const labels = reach
      ? { ...Object.fromEntries(reach.map((x) => [x.id, x.via === 'sign-in' ? `${x.label} (your sign-in)` : `${x.label} (${x.provider.replace(/, on this computer$/, '')})`])), auto: 'Auto' }
      : (live?.labels && Object.keys(live.labels).length ? live.labels : null)
    return {
      kind: a.kind, label: ad.label, mode, current: current === 'default' ? null : current, source, checked: checked || 'default',
      models: reach ? reach.map((x) => x.id) : [...new Set([...(live?.models || ad.models || []), ...recent(a.kind)])],
      ...(labels && { labels }),
      ...(reach && { chatItems: reach.map((x) => ({ id: x.id, label: x.label, provider: x.provider, route: x.id.split(':')[0], via: x.via || null, builtin: !!x.builtin })) }),
      ...(auto?.first && { auto: { first: auto.first, local: auto.local } }),
      ...(a.kind === 'claude' && { named: Object.fromEntries(Object.entries(named).map(([k, v]) => [k, v.id])) }),
      ...(a.modelFallback && { modelFallback: a.modelFallback }),
      ...(mode !== 'switch' && mode !== 'restart' && { picker: pickerOf(a.kind) }),
      canDefault: mode === 'restart' || (mode === 'switch' && !!ad.switchModel.dflt),
      canResume: !!a.sessionId,
      switching: s && { model: s.model, state: s.state, said: s.said || null, at: new Date(s.at).toISOString() },
    }
  }

  // Switch in place: the agent's own command, sent the way a message is (queued while it's busy
  // and can't take it, or while something covers its input box).
  async function switchInPlace(a, model) {
    const ad = adapter(a.kind)
    if (model === 'default' && !ad.switchModel.dflt) throw new Error(`${ad.label} has no default to switch back to in place. Pick a model.`)
    const text = ad.switchModel.command(model)
    let before = new Set()
    try { before = new Set(screenLines(await rt.read(a.paneId, 40))) } catch { /* unreadable */ }
    const s = { model, at: Date.now(), state: 'sent' }
    let out
    if (a.status === 'working' && !caps(a.kind).typeAhead) {
      const item = queue.add(a.paneId, text)
      Object.assign(s, { state: 'queued', queueId: item.id })
      out = { ok: true, queued: true, reason: 'working' }
    } else {
      try {
        out = await promptSafe(rt, a.paneId, text, a)
        for (const ms of [150, 700, 1600]) setTimeout(pushFleet, ms)
      } catch (e) {
        if (e.code !== 'not_at_prompt') throw e
        const item = queue.add(a.paneId, text)
        Object.assign(s, { state: 'queued', queueId: item.id })
        out = { ok: true, queued: true, reason: e.reason }
      }
    }
    // Claude Code takes it while it works and switches once the turn is done (or asks first).
    if (a.status === 'working' && s.state === 'sent') s.working = true
    switching.set(a.paneId, s)
    pushFleet()
    watch(a.paneId, s, before)
    return { ...out, mode: 'switch', command: text }
  }

  // Restart on the model: the agent stops and starts again with it, resuming the same conversation.
  async function restartOn(a, model) {
    const ad = adapter(a.kind)
    if (!ad.resume || !a.sessionId) throw new Error(`${ad.label} can only restart on another model once it has a conversation to resume`)
    if (a.status === 'working') throw new Error('The agent is working. Wait for it to finish, or press Esc, then try again.')
    if (a.status === 'blocked') throw new Error('The agent is waiting on you. Answer it first, then try again.')
    remember(a, model)
    const out = await restart(a, { model })
    remember({ kind: a.kind, sessionId: a.sessionId, paneId: out.paneId }, model)
    switching.set(out.paneId, { model, at: Date.now(), state: 'done', said: null })
    pushFleet()
    return { ...out, mode: 'restart', restarted: true }
  }

  async function set(paneId, body = {}) {
    const a = await findAgent(paneId)
    const model = String(body.model || '').trim()
    if (!validModel(model)) throw new Error('That isn\'t a model name')
    const mode = modeOf(a.kind)
    if (mode === 'switch' && !body.restart) return switchInPlace(a, model)
    if (mode === 'restart' || (mode === 'switch' && body.restart)) return restartOn(a, model)
    throw new Error(mode === 'fixed' ? `${adapter(a.kind).label} picks its model when it starts. Start a new agent to use another one.` : `${adapter(a.kind).label} has no model setting`)
  }

  function routes(app, wrap) {
    app.get('/api/agents/:pane/model', wrap((req) => view(req.params.pane)))
    app.post('/api/agents/:pane/model', wrap((req) => set(req.params.pane, req.body || {})))
  }
  return { routes, view, set }
}
