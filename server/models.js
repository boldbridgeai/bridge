// The model an agent is on, and switching it from the message box.
//
// Agents with their own switch command switch in place: the command goes in like any message, so
// it waits its turn when the agent is busy, and what the agent says back confirms it. Claude Code,
// Codex and Antigravity CLI change their reasoning level (effort) and, for Codex, its speed, the
// same way, as their own /model offers them (LIVE below). Agents without one restart on the new
// model, resuming the same conversation, the way Continue on another account does.
//
// What each is on is read from its own log as it goes (transcripts.js modelOf: Claude Code's
// /model and /effort, Codex's turn context and settings changes, Antigravity CLI's replies) and,
// for Codex, from its footer, which shows its model and level ("gpt-6.3-astra high fast"), so a
// change made in its terminal shows here within seconds. One whose change can't be read is said so.
//
// What you pick is kept per conversation in the data folder (models.json), so a restart, a
// resume from Closed agents, or Continue on another account keeps it.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { adapter, modelsFor } from './agents.js'
import { modelOf, locate } from './transcripts.js'
import { dataFile, ensureDir, DATA, writeFileAtomic } from './paths.js'
import { promptSafe, readsBox, atQuestion } from './promptsafe.js'
import * as queue from './queue.js'
import * as chatModels from './chatmodels.js'
import * as llm from './llm.js'
import * as localAgents from './localagents.js'
import * as gate from './localgate.js'
import { isLocal } from './localhome.js'
import { BUILTINS } from './commands.js'
import { NAMES as KNOWN } from './livemodels.js'
import { effortsFor, defaultEffort, agyParts, CODEX_MODELS, EFFORTS } from '../src/recommended.js'

// How a running agent's model, reasoning level and speed change in place: its own /model, as its
// docs and source give it. Each command goes in as a message does, once the agent is free and at
// its box (switchInPlace).
//   claude  /model <name> and /effort <level> (code.claude.com/docs/en/commands): each also kept as
//           your default for new sessions, as typed in its terminal (max for this session only).
//   codex   /model <model> --reasoning=<level> --speed=<standard|fast>: for this session only; with
//           no model, the one it's on (codex-rs/tui/src/slash_command_settings.rs,
//           chatwidget/model_command.rs, 0.178).
//   agy     /model <id>, its ids carrying the level (gemini-4-neon-high), and /effort <level>: each
//           kept as your default too (antigravity.google/docs/cli/reference, cli/commands/effort;
//           its changelog, 1.1.22).
const LIVE = {
  claude: { model: (m) => `/model ${m}`, effort: (l) => `/effort ${l}` },
  codex: { all: ({ model, effort, speed }) => ['/model', model, effort && `--reasoning=${effort}`, speed && `--speed=${speed}`].filter(Boolean).join(' ') },
  agy: { model: (m) => `/model ${m}`, effort: (l) => `/effort ${l}` },
}
export const LEVELS = [...EFFORTS, 'ultra', 'persistent']
// Why a pick waits for what you've typed (said on its chip).
const DRAFTING = 'there\'s something typed in its box'
const SPEEDS = ['standard', 'fast']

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
// The level (and Codex's speed) switched to from here for this conversation: { effort, speed, at },
// so a restart (another account, say) starts on it again.
const levelKeys = (a) => keysOf(a).map((k) => `level:${k}`)
export function chosenLevel(a) {
  for (const k of levelKeys(a)) if (picked[k]) return picked[k]
  return null
}
function rememberLevel(a, o) {
  const at = new Date().toISOString()
  for (const k of levelKeys(a)) picked[k] = { ...(picked[k] || {}), ...o, at }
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

// What an agent's short names, and starting it with no model at all ('default'), stand for, as far
// as can be told, so a picker names the model and never says just "Opus" or "Default"
// (src/models.js): what a reply has shown (learn, above; learnDefault, for any agent), else for
// Claude Code the newest model of each kind the catalog knows, and Opus, its own default; for Codex
// its catalog's first. The model saved in the agent's own settings comes before those: Claude
// Code's settings.json ("model"), Codex's config.toml (model = "…"). Only that field is read, again
// only when the file changed. cloud: Claude Code through a cloud (Bedrock, Vertex AI, Foundry), whose
// short names are other models, so only what's been seen is said.
const FAMILY = /^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d{1,2}))?$/
const newest = () => {
  const out = {}
  for (const id of Object.keys(KNOWN)) {
    const m = FAMILY.exec(id)
    if (!m) continue
    const v = Number(m[2]) * 100 + Number(m[3] || 0)
    if (!out[m[1]] || v > out[m[1]].v) out[m[1]] = { id, v }
  }
  return Object.fromEntries(Object.entries(out).map(([k, x]) => [k, x.id]))
}
const read = new Map() // settings file -> { at, model }
export function savedModel(kind) {
  const file = kind === 'claude' ? path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json')
    : kind === 'codex' ? path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'config.toml') : null
  if (!file) return null
  try {
    const at = fs.statSync(file).mtimeMs
    if (read.get(file)?.at !== at) {
      const text = fs.readFileSync(file, 'utf8')
      // (Codex's: a key at the top of the file, before its first [section].)
      const model = kind === 'claude' ? JSON.parse(text)?.model : /^\s*model\s*=\s*["']([^"'\n]+)["']/m.exec(text.split(/^\s*\[/m)[0])?.[1]
      read.set(file, { at, model: validModel(model) && model !== 'default' ? model : null })
    }
    return read.get(file).model
  } catch { return null } // none, or not one that can be read
}
export function standsFor(kind, { cloud = false } = {}) {
  const seen = named[`${kind}:default`]?.id || null
  const saved = savedModel(kind)
  if (kind !== 'claude') {
    const dflt = saved || seen || (kind === 'codex' ? Object.keys(CODEX_MODELS)[0] : null)
    return dflt ? { default: dflt } : {}
  }
  const learnt = Object.fromEntries(Object.entries(named).filter(([k]) => SHORT.has(k)).map(([k, v]) => [k, v.id]))
  const out = { ...(cloud ? {} : newest()), ...learnt }
  const short = String(saved || '').replace(/\[1m\]$/i, '').toLowerCase()
  const wide = /\[1m\]$/i.test(saved || '') ? '[1m]' : ''
  const dflt = saved ? (out[short] ? `${out[short]}${wide}` : saved) : learnt.default || out.opus
  if (dflt) out.default = dflt
  return out
}
// An agent started on its own default (no model asked for) that says which it's on: what that is.
function learnDefault(kind, id) {
  const key = `${kind}:default`
  if (!validModel(id) || named[key]?.id === id) return
  named[key] = { id, at: new Date().toISOString() }
  try { ensureDir(DATA); writeFileAtomic(NAMES_FILE, JSON.stringify(named, null, 2)) } catch { /* read-only disk: keep going */ }
}

// A model name as a CLI takes it: "opus", "sonnet[1m]", "claude-opus-5-5", "gpt-5-codex",
// "openrouter/x/y". Nothing that a shell or the agent's input could read as more than a name.
export const validModel = (m) => typeof m === 'string' && /^[A-Za-z0-9][\w.:/@[\]-]{0,99}$/.test(m)

// switch: in place; restart: restarts on it (needs a conversation to resume); fixed: set when it
// starts, shown but not changed here; null: the agent has no model setting at all.
export function modeOf(kind) {
  const a = adapter(kind)
  if (a.switchModel || LIVE[kind]) return 'switch'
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
// What an agent prints when its model changes: Claude Code "Set model to …" and "Set effort level
// to …", Aider "Main model: …", Codex "Model changed to gpt-6.3-astra high for this session only"
// (codex-rs/tui/src/app/model_defaults.rs), Antigravity CLI "Model already set to …"; and what each
// prints when it can't (Codex's errors: chatwidget/model_command.rs; Antigravity CLI's "Invalid
// effort", or the valid names after one it doesn't know).
const SAID = /(set model to\b.*|kept model as\b.*|set effort level to\b.*|main model:\s*\S+.*|model changed to\b.*|model already set to\b.*)$/i
const REFUSED = /((?:reasoning level|speed|model) '[^']*' is unavailable\b.*|unexpected argument\b.*|session is still starting\b.*|model arguments are unavailable\b.*|invalid effort\b.*|effort isn't adjustable\b.*|unknown model\b.*|not a valid model\b.*)$/i
const DONE = /^(set model to|main model:|set effort level to|model changed to|model already set to)/i
// Codex's own list, opened instead (a version whose /model takes no name): its title on a line of
// its own, numbered rows under it, and its hint ("esc …") the last line of the screen, as its
// selection views draw them (bottom_pane/list_selection_view.rs). Never a line of a reply.
const CODEX_PICKER = /^\s*Select (Model and Effort|Model|Reasoning Level for .+)\s*$/
const codexPicker = (all) => {
  const tail = all.slice(-14)
  const at = tail.findIndex((l) => CODEX_PICKER.test(l))
  return at >= 0 && tail.slice(at + 1).some((l) => /^\s*(?:›\s*)?\d+\.\s+\S/.test(l)) && /\besc\b/i.test(tail[tail.length - 1] || '')
}
// Codex's footer: its model and level, and fast when it's on ("GPT-6.3-Astra high fast · Context 0%
// used · ~/shop": chatwidget/status_surfaces.rs; model-with-reasoning, shown unless you changed it).
// Only ever the screen's last line, under its box: nothing the agent says is drawn there.
const CODEX_FOOT = /^(.+?) (none|minimal|low|medium|high|xhigh|max|ultra|persistent|default)(?: (fast|priority|flex))?(?: · .*)?$/
// What an agent prints about a switch from here, looked for only in the first seconds after it went
// in and only in the lines it prints itself about it, never in a reply: Codex's error cells ("■
// Reasoning level 'ultra' is unavailable for gpt-6-luna…", chatwidget/model_command.rs), naming what
// was asked (its success is read from its log and footer); Claude Code's command output ("⎿  Set
// effort level to high …"); Antigravity CLI's "Model already set to <id>" and "Invalid effort
// "<level>" …" (its changelog 1.1.26; docs/cli/commands/effort). { said, ok } or null.
const SCREEN_MS = 10000
const q = (x) => String(x || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
function screenSays(kind, s, fresh, { busy = false } = {}) {
  for (const [i, raw] of [...fresh].reverse().entries()) {
    const l = raw.trim()
    if (kind === 'codex') {
      // (Its error cell is the newest line over its box, drawn at once while it's idle; a line of a
      // reply shaped like one comes only while it works.)
      if (busy || i > 4) return null
      const m = /^■\s+(.+)$/.exec(l)
      if (!m) continue
      const named = (s.effort && new RegExp(`^Reasoning level '${q(s.effort)}' is unavailable\\b`).test(m[1])) || (s.speed && new RegExp(`^Speed '${q(s.speed)}' is unavailable\\b`).test(m[1]))
        || (s.model && new RegExp(`^Model '${q(s.model)}' is unavailable\\b`).test(m[1])) || /^(Unexpected argument '|Session is still starting|Model arguments are unavailable)/.test(m[1])
      if (named) return { said: m[1].slice(0, 200), ok: false }
    } else if (kind === 'claude') {
      const m = /^⎿\s+(Set (?:model|effort level) to .+)$/.exec(l)
      if (m && (s.what === 'effort' ? new RegExp(`^Set effort level to ${q(s.effort)}\\b`, 'i').test(m[1]) : /^Set model to/i.test(m[1]))) return { said: m[1].slice(0, 200), ok: true }
    } else if (kind === 'agy') {
      if (s.model && l === `Model already set to ${s.model}`) return { said: l, ok: true }
      if (s.effort && l.startsWith(`Invalid effort "${s.effort}"`)) return { said: l.slice(0, 200), ok: false }
    } else {
      const m = SAID.exec(l) || REFUSED.exec(l)
      if (m && /^(main model:|set model to|kept model as)/i.test(l)) return { said: m[1].trim(), ok: /^(main model:|set model to)/i.test(l) }
    }
  }
  return null
}
const codexSlug = (name) => {
  const n = String(name || '').trim()
  const hit = Object.entries(CODEX_MODELS).find(([id, [label]]) => id === n.toLowerCase() || label.toLowerCase() === n.toLowerCase())
  return hit ? hit[0] : n.toLowerCase().replace(/\s+/g, '-')
}
const speedOf = (tier) => (tier == null ? null : /^(priority|fast)$/i.test(tier) ? 'fast' : 'standard')

// restart(a, { model }): the agent started again on that model, in its conversation and its tab's
// place (index.js restartAgent: the effort it starts with is a.effort). autoOf(a): what a chat's
// Auto starts with and falls back on (index.js chatAuto), for its menu to say.
// How a pick goes in, as a message does (index.js): onPane(pane, fn), the one lock each agent's
// typing goes through; holdFor(pane, agent, text), why it waits ('behind' messages still waiting for
// it, 'working', or the moment after one went in), or null; drafting(pane), whether you've typed
// in its terminal and not sent it (drafts.js; null: Bridge AI can't tell, as with herdr); noteSent(pane),
// one went in now; hold(req, pane), the check typing that answers something gets (inputHold: with
// someone at this computer while an agent has its screen).
export function makeModels({ rt, cfg, findAgent, restart, pushFleet, autoOf = null, onPane = (id, fn) => fn(), holdFor = () => null, drafting = () => false, noteSent = () => {}, hold = async () => {}, claudeCloud = null }) {
  // A switch in progress or just finished, per pane: { model, effort, speed, at, state, said, queueId }.
  // state: queued (waiting for the agent to be free), sent, confirm (the agent asks you to
  // confirm), done, failed, unconfirmed (no word back), replaced (another set in its terminal since),
  // removed (taken back while it was held).
  const switching = new Map()
  const ms = (iso) => (iso ? new Date(iso).getTime() || 0 : 0)
  const lines = async (paneId, n = 40) => { try { return screenLines(await rt.read(paneId, n)) } catch { return null } }

  // What Codex's footer says it's on now: { model, effort, speed }, or null (not shown: a footer
  // of your own, or its screen covered).
  async function codexFoot(paneId) {
    const all = await lines(paneId, 30)
    const l = all?.[all.length - 1] || ''
    const m = CODEX_FOOT.exec(l)
    return m && /\d/.test(m[1]) && m[1].split(' ').length <= 3 && !/^[›>❯/•■]/.test(m[1]) ? { model: codexSlug(m[1]), effort: m[2] === 'default' ? null : m[2], speed: speedOf(m[3] || 'standard') } : null
  }

  // How the switch went: Claude Code says it in its transcript, Codex in its log and on its screen,
  // Antigravity CLI on its screen only when it can't (else it says so with its next reply).
  async function watch(paneId, s, before) {
    const t0 = Date.now()
    let idleSince = null
    const tick = async () => {
      if (switching.get(paneId) !== s || ['done', 'failed', 'unconfirmed', 'replaced', 'removed'].includes(s.state)) return
      const a = await findAgent(paneId).catch(() => null)
      if (!a) { switching.delete(paneId); return }
      const waiting = s.queueId && (queue.all()[paneId] || []).some((x) => x.id === s.queueId)
      // Gone from the queue: typed in (it's among what went in lately), or taken back (Remove).
      if (s.state === 'queued' && !waiting) {
        if (!(queue.delivered()[paneId] || []).some((x) => x.id === s.queueId)) { s.state = 'removed'; pushFleet(); return }
        s.state = 'sent'; s.sentAt = Date.now()
      }
      let said = null
      let ok = true
      try {
        const m = modelOf(a)
        if (a.kind === 'claude' && s.what === 'effort') {
          if (m?.effort?.said && ms(m.effort.at) >= s.at && (m.effort.ok === false || m.effort.level === s.effort)) { said = m.effort.said; ok = m.effort.ok !== false }
          // Another level set since in its terminal, after this one went in: what it's on is that
          // one now (view), and this switch is over without a word of its own.
          else if (m?.effort?.ok && ms(m.effort.at) >= s.at && s.state === 'sent') { s.state = 'replaced'; pushFleet(); return }
        } else if (a.kind === 'codex') {
          // Its log: the change it applied (written once its log is there).
          // (Only one written since it was sent, for what was asked: a change typed in its terminal
          // just before isn't taken for it.)
          if (m?.switched?.at && ms(m.switched.at) >= s.at && (!s.model || m.switched.model === s.model) && (!s.effort || (m.effort?.level === s.effort && ms(m.effort.at) >= s.at))) said = `Model changed to ${m.switched.model}${s.effort ? ` ${s.effort}` : ''}`
          // Changed again since, to something else (in its terminal): this switch is over.
          else if (m?.switched?.at && ms(m.switched.at) >= s.at + 1500 && s.state === 'sent') { s.state = 'replaced'; pushFleet(); return }
        } else if (a.kind === 'chat') {
          // Bridge AI's own chat writes the model down as it takes it. (Its words alone aren't enough:
          // back on one it was on before, they're on its screen already.)
          if (s.state === 'sent' && m?.reply?.model === s.model && ms(m.reply.at) >= s.at) said = `Set model to ${s.model}`
        } else if (m?.set?.at && ms(m.set.at) >= s.at && (!s.model || !m.set.arg || m.set.arg === s.model)) { said = m.set.said; ok = m.set.ok }
      } catch { /* no transcript yet */ }
      // Codex's footer, its last line, showing what was asked.
      if (!said && a.kind === 'codex' && s.state !== 'queued') {
        const foot = await codexFoot(paneId)
        if (foot && (!s.model || foot.model === s.model) && (!s.effort || foot.effort === s.effort) && (!s.speed || foot.speed === s.speed) && (s.model || s.effort || s.speed)) said = `Model changed to ${foot.model}${foot.effort ? ` ${foot.effort}` : ''}${s.speed ? ` ${foot.speed}` : ''}`
      }
      if (!said && s.state !== 'queued' && Date.now() - (s.sentAt || s.at) < SCREEN_MS) {
        const all = await lines(paneId, 40) || []
        const hit = screenSays(a.kind, s, all.filter((l) => !before.has(l)), { busy: a.status === 'working' })
        if (hit) ({ said, ok } = hit)
        // A Codex whose /model takes no name opens its own list instead: closed (only while it isn't
        // working, so the Esc can't stop a turn), and said so.
        else if (a.kind === 'codex' && a.status !== 'working' && a.status !== 'blocked' && codexPicker(all)) {
          await rt.input?.(paneId, [{ keys: ['esc'] }])?.catch?.(() => {})
          said = 'This Codex opens its own list for /model and takes no name after it. Update Codex, or pick in its Terminal tab.'
          ok = false
        }
      }
      if (said) {
        s.said = said
        s.state = ok ? 'done' : 'failed'
        if (s.state === 'done') await settle(a, s)
        pushFleet()
        return
      }
      // Antigravity CLI says nothing Bridge AI can read when it switches: no refusal on its screen
      // once it's taken it is a switch, which its next reply confirms (its log: view below).
      if (a.kind === 'agy' && s.state === 'sent' && a.status !== 'working' && Date.now() - (s.sentAt || s.at) > 4000) {
        s.state = 'done'
        s.quiet = true
        await settle(a, s)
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
  // Kept for its conversation, and with its pane, so a restart starts on it again.
  async function settle(a, s) {
    if (s.model) { remember(a, s.model); await rt.setModel?.(a.paneId, s.model === 'default' ? null : s.model) }
    if (s.effort || s.speed) {
      rememberLevel(a, { ...(s.effort ? { effort: s.effort } : {}), ...(s.speed ? { speed: s.speed } : {}) })
      if (s.effort) await rt.setEffort?.(a.paneId, s.effort)
    }
  }

  // Its reasoning level (and Codex's speed) for the menu: the levels its /model offers for the
  // model it's on, the one it's on and where that's from, and whether a change in its terminal can
  // be read. m: modelOf(a); s: a switch from here; model: what it's on; list: its models.
  async function levelOf(a, m, s, model, list) {
    if (!LIVE[a.kind]) return null
    const sAt = s?.state === 'done' ? s.at : 0
    const pick = chosenLevel(a)
    let current = null
    let source = null
    let unsure = false
    let speed
    if (a.kind === 'codex') {
      const foot = await codexFoot(a.paneId)
      if (foot) { current = foot.effort; source = 'agent'; speed = foot.speed }
      else {
        const logAt = ms(m?.effort?.at)
        if (m?.effort?.level && logAt >= sAt) { current = m.effort.level; source = 'agent' }
        if (m?.switched && 'speed' in m.switched && ms(m.switched.at) >= sAt) speed = speedOf(m.switched.speed)
      }
    } else if (a.kind === 'claude') {
      const logAt = ms(m?.effort?.at)
      const unsureAt = ms(m?.effortUnsure?.at)
      if (m?.effort && m.effort.ok !== false && logAt >= sAt) { current = m.effort.level; source = current ? 'agent' : 'default' }
      if (unsureAt && unsureAt > Math.max(logAt, sAt)) { current = null; source = null; unsure = true }
    } else if (a.kind === 'agy') {
      const lvl = agyParts(m?.reply?.model).level
      if (lvl && ms(m.reply.at) >= sAt) { current = lvl; source = 'agent' }
    }
    if (!current && !unsure && source !== 'default' && sAt && s.effort) { current = s.effort; source = 'switch' }
    if (speed === undefined && s?.state === 'done' && s.speed) speed = s.speed
    if (speed === undefined && pick?.speed) speed = pick.speed
    if (!current && !unsure && !source) {
      const started = a.effort || (a.kind === 'agy' ? agyParts(a.model).level : null)
      if (pick?.effort && ms(pick.at) > 0) { current = pick.effort; source = 'switch' } else if (started) { current = started; source = 'started' } else if (cfg.agents?.[a.kind]?.effort) { current = cfg.agents[a.kind].effort; source = 'settings' }
    }
    const levels = effortsFor(a.kind, model, list)
    return {
      levels, current: current || null, source, unsure, dflt: defaultEffort(a.kind, model),
      // How a change made in its own terminal shows here: from its log as it's made (Claude Code),
      // from its footer (Codex), or only with its next reply (Antigravity CLI records nothing sooner).
      reads: a.kind === 'agy' ? 'reply' : 'now',
      ...(a.kind === 'codex' && { speed: speed ?? null, speeds: SPEEDS }),
    }
  }

  // What each running agent is on, followed as it goes: its log (Claude Code's, Antigravity CLI's,
  // Codex's) and Codex's footer looked at every few seconds, and when they've changed, what it's on
  // now put in the fleet (rt.setModelSeen: its model, level and speed), so a page showing it asks for
  // its menu again then, and a change typed in its terminal shows within seconds without each page
  // asking that often (a phone over a slow link). A runtime without it (herdr): the page asks.
  // Only while a page has a menu to show (it asked for one in the last minute): with no window
  // open, nothing here wakes the computer.
  const follows = new Map() // paneId -> what was last looked at: its log's size, Codex's footer
  let following = false
  async function follow() {
    if (following) return
    following = true
    try {
      const f = await rt.fleet().catch(() => null)
      const live = new Set()
      for (const p of f?.agents || []) {
        if (!LIVE[p.kind] || !p.paneId) continue
        live.add(p.paneId)
        let size = 0
        try { const file = p.sessionId && locate(p.kind, p.sessionId, p.cwd); size = file ? fs.statSync(file).size : 0 } catch { /* none yet */ }
        const foot = p.kind === 'codex' ? JSON.stringify(await codexFoot(p.paneId)) : ''
        const look = `${size}|${foot}`
        if (follows.get(p.paneId) === look) continue
        follows.set(p.paneId, look)
        const v = await view(p.paneId).catch(() => null)
        if (!v) continue
        const seen = [v.current || '', v.level?.current || '', v.level?.unsure ? '?' : '', v.level?.speed || ''].join('|')
        if (seen === (p.modelSeen || '|||')) continue
        await rt.setModelSeen(p.paneId, seen)
        pushFleet()
      }
      for (const id of follows.keys()) if (!live.has(id)) follows.delete(id)
    } finally { following = false }
  }
  let asked = 0
  let timer = null
  const tick = async () => {
    timer = null
    if (Date.now() - asked > 60000) return
    await follow().catch(() => {})
    timer = setTimeout(tick, 2500)
    timer.unref?.()
  }
  const looked = () => {
    asked = Date.now()
    if (timer || !rt.setModelSeen || !rt.fleet) return
    timer = setTimeout(tick, 2500)
    timer.unref?.()
  }

  // Everything the message box's model menu needs for one agent.
  // One on a model of this computer's (localagents.js): the models here that are good enough for it,
  // each a restart in the same conversation. Its own list (accounts' models) isn't offered: Hand Off
  // takes the work to one of those.
  async function viewHere(a) {
    const s = switching.get(a.paneId) || null
    const here = (await llm.usable().catch(() => [])).filter((m) => m.agents?.includes(a.kind) || llm.idOf(m.id) === a.model)
    return {
      kind: a.kind, label: adapter(a.kind).label, mode: adapter(a.kind).resume ? 'restart' : 'fixed', local: true, current: a.model, source: 'started', checked: a.model || 'default',
      models: here.map((m) => llm.idOf(m.id)), labels: Object.fromEntries(here.map((m) => [llm.idOf(m.id), m.label])), canDefault: false, canResume: !!a.sessionId,
      switching: s && { model: s.model || null, effort: null, speed: null, asked: null, state: s.state, said: s.said || null, quiet: false, at: new Date(s.at).toISOString() },
    }
  }

  async function view(paneId) {
    const a = await findAgent(paneId)
    if (isLocal(a.accountId)) return viewHere(a)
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
    if (s?.state === 'done' && s.model && (!current || s.at > Math.max(replyAt, setAt))) { current = s.model; source = 'switch' }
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
    // Codex's footer says what it's on now, a /model typed in its terminal included.
    const foot = a.kind === 'codex' ? await codexFoot(paneId) : null
    if (foot?.model) { current = foot.model; source = 'agent'; checked = foot.model }
    else if (a.kind === 'codex' && setAt > pickAt && m?.switched?.model) checked = m.switched.model
    // A reply since it was last asked for a short name says what that name stands for now.
    if (a.kind === 'claude' && replyAt > Math.max(setAt, pickAt)) learn(checked, m.reply)
    // (Any other agent on its own default that says which it's on. Codex's footer says it at once.)
    if (a.kind !== 'claude' && a.kind !== 'chat' && !pick && !a.model && !cfg.agents?.[a.kind]?.model && !setAt && !s && source === 'agent') learnDefault(a.kind, current)
    // A chat with any model: every model you can reach now, by name ("gpt-5 (OpenAI)"), and Auto
    // (chatagent.js: your smartest model first, the next at a limit or with no connection).
    const reach = a.kind === 'chat' ? await chatModels.models().catch(() => []) : null
    const live = !reach ? await modelsFor(a.kind).catch(() => ({ models: ad.models || [], labels: {} })) : null
    if (reach && current) checked = current
    const auto = reach && autoOf ? await autoOf(a).catch(() => null) : null
    let labels = reach
      ? { ...Object.fromEntries(reach.map((x) => [x.id, x.via === 'sign-in' ? `${x.label} (your sign-in)` : `${x.label} (${x.provider.replace(/, on this computer$/, '')})`])), auto: 'Auto' }
      : (live?.labels && Object.keys(live.labels).length ? live.labels : null)
    let models = reach ? reach.map((x) => x.id) : [...new Set([...(live?.models || ad.models || []), ...recent(a.kind)])]
    // Claude Code's: a model by its full name only while no short name in the list stands for it.
    if (a.kind === 'claude') models = models.filter((id) => id === checked || !models.some((s) => SHORT.has(s) && named[s]?.id === id))
    // Antigravity CLI's /model lists each model once, its level picked beside it ("gemini-4-neon-high"
    // is Gemini 4 Neon at High): its models by their base, the level in the level row.
    const list = models
    if (a.kind === 'agy') {
      const base = (id) => agyParts(id).base
      const named = {}
      for (const id of list) if (labels?.[id]) named[base(id)] ||= agyParts(id).level ? labels[id].replace(/\s*\((?:Low|Medium|High|XHigh|Max)\)$/i, '') : labels[id]
      models = [...new Set(list.map(base))]
      labels = { ...(labels || {}), ...named }
      if (current) current = base(current)
      checked = base(checked)
    }
    if (a.kind === 'codex') labels = { ...Object.fromEntries(Object.entries(CODEX_MODELS).map(([id, [name]]) => [id, name])), ...(labels || {}) }
    const level = await levelOf(a, m, s, a.kind === 'claude' ? (named[String(current || checked).toLowerCase()]?.id || current || checked) : current || checked, list)
    return {
      kind: a.kind, label: ad.label, mode, current: current === 'default' ? null : current, source, checked: checked || 'default',
      models,
      ...(labels && { labels }),
      ...(level && { level }),
      ...(reach && { chatItems: reach.map((x) => ({ id: x.id, label: x.label, provider: x.provider, route: x.id.split(':')[0], via: x.via || null, builtin: !!x.builtin })) }),
      ...(auto?.first && { auto: { first: auto.first, local: auto.local } }),
      ...(a.kind === 'claude' && { named: Object.fromEntries(Object.entries(named).filter(([k]) => SHORT.has(k)).map(([k, v]) => [k, v.id])) }),
      ...(a.kind !== 'chat' && { stands: standsFor(a.kind, { cloud: a.kind === 'claude' && !!claudeCloud?.() }) }),
      ...(a.kind === 'claude' && claudeCloud?.() && { cloud: true }),
      ...(a.modelFallback && { modelFallback: a.modelFallback }),
      ...(mode !== 'switch' && mode !== 'restart' && { picker: pickerOf(a.kind) }),
      canDefault: mode === 'restart' || (mode === 'switch' && !!ad.switchModel?.dflt),
      canResume: !!a.sessionId,
      switching: s && { model: s.model || null, effort: s.effort || null, speed: s.speed || null, asked: s.asked || null, state: s.state, said: s.said || null, quiet: !!s.quiet, at: new Date(s.at).toISOString() },
    }
  }

  // Switch in place: the agent's own command, sent the way a message is (queued while it's busy
  // and can't take it, or while something covers its input box). o: { model, effort, speed }.
  async function switchInPlace(a, { model = null, effort = null, speed = null }) {
    const ad = adapter(a.kind)
    const live = LIVE[a.kind]
    const asked = { ...(model ? { model } : {}), ...(effort ? { effort } : {}), ...(speed ? { speed } : {}) }
    let text
    const what = model ? 'model' : effort ? 'effort' : 'speed'
    if (live?.all) {
      // Codex: a model picked keeps the level it's on where the new one has it (else its default),
      // as its own log last said it (never as read from its screen, which its output can stand in for).
      if (model && !effort) {
        let now = null
        try { now = modelOf(a)?.effort?.level || null } catch { /* no log yet */ }
        if (now && effortsFor(a.kind, model).includes(now)) effort = now
      }
      text = live.all({ model, effort, speed })
    } else if (model) {
      if (model === 'default' && !ad.switchModel?.dflt) throw new Error(`${ad.label} has no default to switch back to in place. Pick a model.`)
      // Antigravity CLI: the model at the level it's on, where it has one (else its own default).
      if (a.kind === 'agy' && !agyParts(model).level) {
        const v = await view(a.paneId).catch(() => null)
        const lvl = v?.level?.current
        const all = (await modelsFor(a.kind).catch(() => null))?.models || []
        if (lvl && all.includes(`${model}-${lvl}`)) model = `${model}-${lvl}`
      }
      text = (live?.model || ad.switchModel.command)(model)
    } else if (effort && live?.effort) text = live.effort(effort)
    else throw new Error(`${ad.label} has no ${speed ? 'speed' : 'reasoning level'} to change from here`)
    if (a.kind === 'agy' && model) { const p = agyParts(model); if (p.level) effort = p.level }
    // Typed in as a message is, in the same lock (never into one going in at that moment), and only
    // to an agent at its box: held while it waits on you (a permission, a question: Enter would
    // answer it), while it works or messages wait for it (holdFor), and while something you typed is
    // in its box and not sent: never cleared or added to for a pick (promptSafe keep; for one whose
    // box Bridge AI can't read, Antigravity CLI, as far as it saw you type: drafts.js). Where it
    // can't know that at all, it's not typed in: said so. The queue sends a held one once it's free
    // (queue.js deliver), and lists it with your messages, to take back.
    if (!readsBox(a.kind) && drafting(a.paneId) === null) throw new Error(`Bridge AI can't see what's typed in ${ad.label}'s box here (herdr), so it doesn't type a change into it. Use ${what === 'model' ? '/model' : '/effort'} in its terminal.`)
    return onPane(a.paneId, async () => {
      const now = (await findAgent(a.paneId).catch(() => null)) || a
      let before = new Set()
      try { before = new Set(screenLines(await rt.read(a.paneId, 40))) } catch { /* unreadable */ }
      const s = { model, effort, speed, what, asked, at: Date.now(), state: 'sent' }
      const why = atQuestion(now) ? 'it waits on your answer'
        : holdFor(a.paneId, now, text) || (!readsBox(now.kind) && drafting(a.paneId) !== false ? DRAFTING : null)
      let out
      const held = (reason, typed = null) => {
        const item = queue.add(a.paneId, text, { pick: true, typed }) // (not sent while you type in its terminal, nor shown as a message: index.js)
        Object.assign(s, { state: 'queued', queueId: item.id })
        return { ok: true, queued: true, reason }
      }
      if (why) out = held(why)
      else {
        try {
          out = await promptSafe(rt, a.paneId, text, now, { keep: true })
          noteSent(a.paneId)
          for (const t of [150, 700, 1600]) setTimeout(pushFleet, t)
        } catch (e) {
          if (e.code !== 'not_at_prompt') throw e
          out = held(e.reason, e.typed)
        }
      }
      switching.set(a.paneId, s)
      pushFleet()
      watch(a.paneId, s, before)
      return { ...out, mode: 'switch', command: text }
    })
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

  // body: { model } and, for one that changes them in place (LIVE), { effort } (its reasoning level)
  // and Codex's { speed } ('standard' or 'fast'); restart: restart on the model instead.
  async function set(paneId, body = {}) {
    const a = await findAgent(paneId)
    const ad = adapter(a.kind)
    const has = (k) => body[k] != null && String(body[k]).trim() !== ''
    const model = has('model') ? String(body.model).trim() : null
    const effort = has('effort') ? String(body.effort).trim().toLowerCase() : null
    const speed = has('speed') ? String(body.speed).trim().toLowerCase() : null
    if (model != null && !validModel(model)) throw new Error('That isn\'t a model name')
    if (effort != null && !LEVELS.includes(effort)) throw new Error('That isn\'t a reasoning level')
    if (effort != null && LIVE[a.kind] && ![...effortsFor(a.kind), ...(a.kind === 'codex' ? ['ultra', 'persistent'] : [])].includes(effort)) throw new Error(`${ad.label} has no ${effort} level`)
    if (speed != null && (!SPEEDS.includes(speed) || a.kind !== 'codex')) throw new Error('That isn\'t a speed')
    if (!model && !effort && !speed) throw new Error('That isn\'t a model name')
    // An agent goes between here and an account only by Hand Off, which starts from a summary: what's
    // been said on one never goes to the other by itself. (Bridge AI's own chat has no account and
    // reaches every model itself, so it takes any of them in place, as its /model does.)
    const here = isLocal(a.accountId)
    if (a.kind !== 'chat' && here !== llm.isOurs(model || (here ? a.model : null))) throw Object.assign(new Error(here ? `This agent is on a model on this computer. To go on with ${ad.label} on an account, hand it off.` : 'To go on with a model on this computer, hand it off: it starts there from a summary.'), { code: 'handOff', status: 409 })
    if (here) {
      if (effort || speed) throw new Error('A model on this computer has no reasoning level to change')
      const size = await localAgents.sizeFor(model)
      if (size.no) throw new Error(size.no)
      if (localAgents.view(a).size > size.ctx * 0.8) throw new Error(`This conversation is longer than ${llm.labelOf(model)} reads at a time here (about ${llm.pagesFor(size.ctx)} pages). Send /compact first, which sums it up, or hand it off.`)
      return restartOn(a, model)
    }
    if (a.kind === 'chat' && llm.isOurs(model)) {
      if (!llm.have(model)) throw Object.assign(new Error(`${llm.labelOf(model) || 'That model'} isn't downloaded on this computer. Download it in Open Models, or pick another one.`), { code: 'not_downloaded', status: 409 })
      // Loaded as it's picked, so the next answer doesn't wait for that too: never in the place of one
      // somebody's working with, nor while this chat still answers on another.
      if (a.status !== 'working' && !gate.inWayOf(model)) llm.warm(model).catch(() => {})
    }
    const mode = modeOf(a.kind)
    if ((effort || speed) && !LIVE[a.kind]) throw new Error(`${ad.label} takes its reasoning level when it starts. Start a new agent to use another one.`)
    // (Codex takes them in one command; the others one at a time.)
    if (model && (effort || speed) && !LIVE[a.kind]?.all) throw new Error(`${ad.label} changes its model and its level one at a time. Pick one, then the other.`)
    if (mode === 'switch' && !body.restart) return switchInPlace(a, { model, effort, speed })
    if (!model) throw new Error('That isn\'t a model name')
    if (mode === 'restart' || (mode === 'switch' && body.restart)) return restartOn(a, model)
    throw new Error(mode === 'fixed' ? `${ad.label} picks its model when it starts. Start a new agent to use another one.` : `${ad.label} has no model setting`)
  }

  function routes(app, wrap) {
    app.get('/api/agents/:pane/model', wrap((req) => { looked(); return view(req.params.pane) }))
    // (Typing that can answer what an agent waits on: checked as /keys is.)
    app.post('/api/agents/:pane/model', wrap(async (req) => { await hold(req, req.params.pane); return set(req.params.pane, req.body || {}) }))
  }
  return { routes, view, set }
}
