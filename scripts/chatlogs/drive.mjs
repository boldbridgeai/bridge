// Takes one version of a real CLI through the conversation in conversation.js, in its own terminal as
// a person would, so there are logs of its own making to hold Chat against (compare.mjs). It runs
// what it's given in a home made for it, with nothing of this computer's in its environment, against
// the stand-in model on 127.0.0.1 (model.mjs): no real model, no key, no account.
//
// Only on GitHub's Linux machines, with no network but the machine's own to itself (mayRun): a
// version that has only just come out is a program nobody has looked at.
//
// What it leaves in the folder: home/, and said.json (compare.mjs says what's in it). What it says is
// which step it's at. What was on the CLI's screen when a step didn't go through goes to `look`, for
// whoever has to find out why.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { turnsFor, FILE_BEFORE, BEFORE, INSTRUCTIONS } from './conversation.js'
import { startModel } from './model.mjs'
import { adapter } from '../../server/agents.js'
import headless from '@xterm/headless'

const STAND_INS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'test', 'stand-ins')
const real = (p) => { try { return fs.realpathSync(p) } catch { return path.resolve(p) } }
// One of the tests' own stand-in CLIs: a script in this repo, which can be driven anywhere.
export const isStandIn = (program) => real(program).startsWith(real(STAND_INS) + path.sep)

// Why it can't be driven here, or null.
export function mayRun({ program, url, platform = process.platform, env = process.env, net = os.networkInterfaces() }) {
  let u = null
  try { u = new URL(url) } catch { /* no address */ }
  if (u?.protocol !== 'http:' || u.hostname !== '127.0.0.1' || u.username || u.password) return 'The model has to be the stand-in one, on 127.0.0.1.'
  if (isStandIn(program)) return null
  if (platform !== 'linux') return 'A real CLI is only run on GitHub\'s Linux machines, never on somebody\'s computer.'
  if (env.CI !== 'true' || env.GITHUB_ACTIONS !== 'true') return 'A real CLI is only run on GitHub\'s machines (CI and GITHUB_ACTIONS aren\'t set).'
  if (Object.values(net).flat().some((a) => !a.internal)) return 'This machine has a network. A real CLI is only run where it can reach nothing but the machine itself (cli-versions.yml).'
  return null
}

const MODELS = { claude: ['claude-opus-5-6', 'claude-sonnet-5-6'], codex: ['gpt-6.2-sol'], agy: ['gemini-4-neon-high', 'gemini-4-carbon-high'], grok: ['grok-stand-in', 'grok-stand-in-two'] }
const NEW = { claude: '/clear', codex: '/new', agy: '/clear', grok: '/new' }
const LOGS = { claude: ['.claude', 'projects'], codex: ['.codex', 'sessions'], agy: ['.gemini', 'antigravity-cli', 'brain'], grok: ['.grok', 'sessions'] }
const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Its settings, as they'd be after somebody's first start: set up, and the folder trusted.
function setUp(kind, home, cwd, url) {
  if (kind === 'claude') {
    fs.mkdirSync(path.join(home, '.claude'), { recursive: true })
    fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, theme: 'dark', projects: { [cwd]: { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true } } }))
    fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({ permissions: { allow: ['Bash', 'Read', 'Edit', 'Write'] } }))
    return { ANTHROPIC_BASE_URL: url, ANTHROPIC_AUTH_TOKEN: 'stand-in', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL: '1' }
  }
  // (On a Gemini API key, with no Google account: antigravity.google/docs/install, Use a Gemini API key.
  // onboarding.json: that its first start's pages, colours and terms, have been gone through.)
  if (kind === 'agy') {
    fs.mkdirSync(path.join(home, '.gemini', 'antigravity-cli', 'cache'), { recursive: true })
    fs.writeFileSync(path.join(home, '.gemini', 'antigravity-cli', 'settings.json'), JSON.stringify({ modelProvider: 'gemini', trustedWorkspaces: [cwd], showTips: false, showFeedbackSurvey: false }))
    fs.writeFileSync(path.join(home, '.gemini', 'antigravity-cli', 'cache', 'onboarding.json'), JSON.stringify({ consumerOnboardingComplete: true, enterpriseOnboardingComplete: false, onboardingComplete: true }))
    return { GEMINI_API_KEY: 'stand-in', GOOGLE_GEMINI_BASE_URL: url, AGY_CLI_DISABLE_AUTO_UPDATE: 'true', ...adapter(kind).env }
  }
  // (On models of one's own: its user guide, 11-custom-models. All it asks of xAI by itself is at that
  // address too, as in xAI's own tests of it.)
  if (kind === 'grok') {
    fs.mkdirSync(path.join(home, '.grok'), { recursive: true })
    fs.writeFileSync(path.join(home, '.grok', 'config.toml'), ['[cli]', 'auto_update = false', 'show_tips = false', '', '[features]', 'telemetry = false', '', '[models]', `default = "${MODELS.grok[0]}"`, '',
      ...MODELS.grok.flatMap((m) => [`[model.${m}]`, `model = "${m}"`, `base_url = ${JSON.stringify(`${url}/v1`)}`, 'api_key = "stand-in"', 'api_backend = "chat_completions"', 'context_window = 128000', ''])].join('\n'))
    const its = ['CLI_CHAT_PROXY_BASE_URL', 'XAI_API_BASE_URL', 'MODELS_BASE_URL', 'FEEDBACK_BASE_URL', 'TRACE_UPLOAD_URL', 'MANAGED_CONFIG_URL', 'CODE_WEB_URL', 'CONVERSATIONS_BASE_URL']
    return { XAI_API_KEY: 'stand-in', ...Object.fromEntries(its.map((x) => [`GROK_${x}`, `${url}/v1`])), GROK_DISABLE_AUTOUPDATER: '1', GROK_TELEMETRY_ENABLED: 'false', GROK_TELEMETRY_TRACE_UPLOAD: 'false', GROK_FEEDBACK_ENABLED: 'false', GROK_PROMPT_SUGGESTIONS: 'false', GROK_TURN_SUMMARY: '0', NO_PROXY: '127.0.0.1' }
  }
  fs.mkdirSync(path.join(home, '.codex'), { recursive: true })
  fs.writeFileSync(path.join(home, '.codex', 'config.toml'), [
    'model_provider = "stand_in"', 'check_for_update_on_startup = false', 'web_search = "disabled"', '',
    '[analytics]', 'enabled = false', '', '[feedback]', 'enabled = false', '',
    '[model_providers.stand_in]', 'name = "Stand-in"', `base_url = ${JSON.stringify(`${url}/v1`)}`, 'wire_api = "responses"', 'env_key = "STAND_IN_KEY"', '',
    `[projects.${JSON.stringify(cwd)}]`, 'trust_level = "trusted"', ''].join('\n'))
  return { STAND_IN_KEY: 'stand-in' }
}

// What it's started with: a conversation begun with its first message, or one gone on with (resume),
// allowed to do as it likes, on `model` (null: whichever it was on). Antigravity CLI's and Grok
// Build's as Bridge AI gives them (server/agents.js, and runtime/builtin.js for their order).
export function startsWith(kind, { model, id = null, prompt = null, resume = null, cwd, version = null }) {
  if (kind === 'claude') return ['--model', model, ...(resume ? ['--resume', resume] : ['--session-id', id, prompt])]
  if (kind === 'codex') return [...(resume ? ['resume', resume, '-C', cwd] : []), '--dangerously-bypass-approvals-and-sandbox', ...(model ? ['--model', model] : []), ...(prompt ? [prompt] : [])]
  const a = adapter(kind)
  return [...a.access('full', { version }), ...(model ? a.model(model) : []), ...(resume ? a.resume(resume) : a.start({ sessionId: id, prompt }))]
}

// What Bridge AI makes of a screen (lines), as runtime/builtin.js statusOf reads it: Grok Build's status
// is told by nothing else.
const seesIt = { grok: (lines) => { const a = adapter('grok'); return { working: a.busy.test(lines.slice(-14).join('\n')), asking: a.asks.test(lines.slice(-6).join('\n')) } } }

// pace: how long it's left alone once its screen is still, how long it has for an answer, and how
// long for one its question about a folder is in the way of.
export async function drive({ kind, program, folder, version = null, turns = turnsFor(kind), pace = {}, say = console.log, look = () => {} }) {
  if (!LOGS[kind]) throw new Error(`Say which CLI: ${Object.keys(LOGS).join(', ')}.`)
  if (version != null && !/^\d+(\.\d+){1,3}$/.test(version)) throw new Error('Not a version number.')
  const { quiet = 1500, answer = 120000, again = 15000, asking = 30000 } = pace
  const model = await startModel(kind, MODELS[kind])
  let pty = null
  try {
    const no = mayRun({ program, url: model.url })
    if (no) throw new Error(no)
    if (!fs.existsSync(program)) throw new Error('There\'s no such program.')
    if (fs.existsSync(folder) && fs.readdirSync(folder).length) throw new Error('The folder has something in it already: give a new one.')
    pty = (await import('node-pty')).default
    // (Its helper on a Mac comes from npm without leave to run: server/runtime/builtin.js gives it too.
    // Only there: the container a real CLI is in has the same files, and none can be changed.)
    const built = path.join(path.dirname(fileURLToPath(import.meta.resolve('node-pty'))), '..', 'prebuilds')
    for (const d of process.platform === 'darwin' && fs.existsSync(built) ? fs.readdirSync(built) : []) { const h = path.join(built, d, 'spawn-helper'); if (fs.existsSync(h) && !(fs.statSync(h).mode & 0o100)) fs.chmodSync(h, 0o755) }
    fs.mkdirSync(path.join(folder, 'home', 'work', 'shop'), { recursive: true })
    fs.mkdirSync(path.join(folder, 'tmp'), { recursive: true })
    const home = real(path.join(folder, 'home'))
    const cwd = path.join(home, 'work', 'shop')
    fs.writeFileSync(path.join(cwd, 'kettle.txt'), FILE_BEFORE)
    // (From nothing: what this process was given stays with it.)
    const env = { PATH: `${path.dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin`, HOME: home, TMPDIR: real(path.join(folder, 'tmp')), SHELL: '/bin/bash', TERM: 'xterm-256color', COLORTERM: 'truecolor', LANG: 'C.UTF-8', ...setUp(kind, home, cwd, model.url) }
    const said = { kind, version, cwd, runs: [], records: null, untried: [] }
    const untried = (step, why) => { said.untried.push({ step, why }); say(`not tried: ${step}`) }
    const onScreen = () => { const b = term.screen.buffer.active; return Array.from({ length: term.screen.rows }, (_, y) => b.getLine(b.viewportY + y)?.translateToString(true) || '').filter((l) => l.trim()) }

    const skip = (i) => { for (const u of turns.slice(i + 1)) untried(u.step, 'the one before it didn\'t go through') }

    let term = null
    const start = async (args, sessionId, where = cwd) => {
      const js = /\.[cm]?js$/.test(program)
      const p = pty.spawn(js ? process.execPath : program, [...(js ? [program] : []), ...args], { name: 'xterm-256color', cols: 120, rows: 40, cwd: where, env })
      const mine = { p, last: Date.now(), ended: null, screen: new headless.Terminal({ cols: 120, rows: 40, allowProposedApi: true }) }
      p.onData((d) => { mine.last = Date.now(); mine.screen.write(d) })
      p.onExit(({ exitCode }) => { mine.ended = exitCode ?? -1 })
      term = mine
      said.runs.push({ startedAt: Date.now(), sessionId, ...(where !== cwd && { cwd: where }), sent: [] })
    }
    const still = async (most = 20000) => { const till = Date.now() + most; await sleep(quiet); while (term.ended == null && Date.now() - term.last < quiet && Date.now() < till) await sleep(50) }
    const keys = async (k) => { if (term.ended == null) term.p.write(k) }
    // As Bridge AI sends one: pasted whole, and Enter a moment later.
    const send = async (text) => { await keys(`\x1b[200~${text}\x1b[201~`); await sleep(400); const at = Date.now(); await keys('\r'); return at }
    const command = async (text) => { await keys(text); await sleep(600); const at = Date.now(); await keys('\r'); return at }
    const close = async () => {
      if (!term || term.ended != null) return
      await command('/exit')
      for (let i = 0; i < 100 && term.ended == null; i++) await sleep(100)
      if (term.ended == null) { try { term.p.kill() } catch { /* gone */ } for (let i = 0; i < 30 && term.ended == null; i++) await sleep(100) }
    }
    // The conversation it's in now, by the log that has what was said last; else the id it was given.
    const idNow = (text) => {
      const found = []
      const logs = path.join(home, ...LOGS[kind])
      const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (e.name.endsWith('.jsonl') && ID.test(path.relative(logs, f)) && fs.readFileSync(f, 'utf8').includes(JSON.stringify(text).slice(1, -1))) found.push(f) } }
      try { walk(logs) } catch { /* none yet */ }
      const last = found.map((f) => ({ f, at: fs.statSync(f).mtimeMs })).sort((a, b) => b.at - a.at)[0]
      return last ? ID.exec(path.relative(logs, last.f))[0] : said.runs.at(-1).sessionId
    }
    // Which session its process says it's in: the shape of what it keeps (Claude Code).
    const record = () => {
      if (kind !== 'claude' || term.ended != null) return
      said.records ||= []
      try { for (const n of fs.readdirSync(path.join(home, '.claude', 'sessions'))) if (/^\d+\.json$/.test(n)) { const r = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'sessions', n), 'utf8')); said.records.push({ pid: typeof r.pid, sessionId: typeof r.sessionId }) } } catch { /* none kept */ }
    }

    let on = null // the model the last answer came from
    let set = MODELS[kind][0] // the one it was put on
    let words = null // the last thing said to it
    try {
      for (const [i, t] of turns.entries()) {
        const turn = { ...t, ...(t.file && { path: path.join(cwd, t.file), after: FILE_BEFORE.replace(t.from, t.to) }) }
        const note = (at, text, more = {}) => said.runs.at(-1).sent.push({ command: true, step: t.step, text, in: at, ...more })
        let at = null
        const see = seesIt[kind]
        const saw = {} // what Bridge AI made of its screen
        if (see && i && !t.does && !t.before) turn.hold = 3 * quiet
        if (i === 0) {
          model.expect(turn)
          const id = kind === 'claude' || kind === 'grok' ? crypto.randomUUID() : null
          at = Date.now()
          await start(startsWith(kind, { model: set, id, prompt: t.text, cwd, version }), id)
        } else if (t.before === 'resume') {
          const id = idNow(words)
          await close()
          if (!id) { untried(t.step, 'there was no log to tell which conversation to go on with'); skip(i); break }
          await start(startsWith(kind, { model: kind === 'codex' ? null : set, resume: id, cwd, version }), id)
          await still()
        } else if (t.before === 'model') {
          if (MODELS[kind][1]) { set = MODELS[kind][1]; note(await command(`/model ${set}`), '/model') } else { note(await command('/model'), '/model'); await still(); await keys('\x1b[B'); await sleep(300); await keys('\r'); await still(); await keys('\r') } // (its picker: the next one, then how hard it thinks)
          await still()
          // (Claude Code asks whether it's meant, with Yes chosen: the conversation is read anew by the
          // other model. Where it doesn't ask, an Enter with nothing written does nothing.)
          if (kind === 'claude') { await keys('\r'); await still() }
        } else if (t.before === 'compact') {
          const asked = model.sides()
          note(await command('/compact'), '/compact')
          for (const till = Date.now() + 30000; model.sides() === asked && Date.now() < till && term.ended == null;) await sleep(100)
          await still()
        } else if (t.before === 'folder') {
          await close()
          const other = path.join(home, 'work', 'gate')
          fs.mkdirSync(other, { recursive: true })
          fs.writeFileSync(path.join(other, 'AGENTS.md'), INSTRUCTIONS)
          model.expect(turn)
          const id = crypto.randomUUID()
          at = Date.now()
          await start(startsWith(kind, { model: set, id, prompt: t.text, cwd: other, version }), id, other)
          await still()
          for (const till = Date.now() + 8 * quiet; !turn.model && !see(onScreen()).asking && Date.now() < till && term.ended == null;) await sleep(50)
          saw.asked = !turn.model
          if (saw.asked) { saw.asking = see(onScreen()).asking; if (!saw.asking) look(BEFORE.folder, onScreen()); await keys('y') } // (Yes, proceed)
        } else if (t.before === 'clear') { note(await command(NEW[kind]), NEW[kind], { clear: true }); await still() }
        if (at == null) { model.expect(turn); at = await send(t.text) }
        // Its answer. (An Enter can be taken for part of the paste, or a question be in the way: once
        // more, twice at most. None where it's to go in by itself, which is what's looked at.)
        let pressed = saw.asked ? 2 : 0
        for (const from = Date.now(); !turn.answered && term.ended == null && Date.now() - from < (saw.asked ? asking : answer);) {
          if (turn.hold && turn.model) saw.working ||= see(onScreen()).working
          if (!turn.model && pressed < 2 && Date.now() - from > again * (pressed + 1)) { pressed++; await keys('\r') }
          await sleep(50)
        }
        await still()
        if (see && turn.answered) { const now = see(onScreen()); saw.rests = !now.working && !now.asking; if (turn.hold) saw.working ||= false }
        const did = !turn.answered ? null : !t.does || (t.does === 'command' ? /lantern-ok/.test(turn.came) : fs.readFileSync(turn.path, 'utf8') === turn.after)
        said.runs.at(-1).sent.push({ step: t.step, text: t.text, in: at, ...((i === 0 || t.before === 'folder') && { opening: true }), ...(see && { saw }), ...(t.before && { before: t.before }), ...(turn.answered && { reply: t.reply, model: turn.model, ...(t.does && did && { does: t.does, ...(t.from && { from: t.from, to: t.to }) }) }) })
        if (!did) look(t.step, onScreen())
        // (Its question answered, and what it was started with never said: that's for the report.)
        if (!turn.answered && saw.asked && !turn.model && term.ended == null) { said.runs.at(-1).sent.at(-1).lost = true; say(`done: ${t.step}`); continue }
        if (!turn.answered) {
          untried(t.step, term.ended != null ? `it closed by itself (code ${Number(term.ended)})` : turn.model ? 'it never came back for the answer' : 'the model was never asked')
          skip(i)
          break
        }
        say(`done: ${t.step}`)
        if (!did) untried(t.step, turn.why || 'the step didn\'t work in its terminal, so there\'s nothing to look for')
        if (t.before === 'model' && turn.model === on) untried(BEFORE.model, 'the same model answered after it')
        on = turn.model
        words = t.text
        record()
      }
    } finally {
      await close()
      if (model.other().length) say(`it asked the model for these too, which aren't there: ${model.other().slice(0, 20).join(', ')}`)
      fs.writeFileSync(path.join(folder, 'said.json'), JSON.stringify(said, null, 1))
    }
    return said
  } finally { model.close() }
}
