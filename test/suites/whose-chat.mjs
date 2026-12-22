// The rules a log is told to be an agent's by (server/whosechat.js), case by case: Claude Code's and
// Codex's logs written here, in a home of this suite's own, with no server and no agent.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { checks, OUT } from '../lib/harness.mjs'

const { ok, done } = checks('whose-chat')
const base = path.join(OUT, 'kits', `whose-chat-${process.pid}`)
for (const d of ['home', 'data', 'work']) fs.mkdirSync(path.join(base, d), { recursive: true })
// (Before anything that reads them is loaded: never this computer's own.)
Object.assign(process.env, { HOME: path.join(base, 'home'), USERPROFILE: path.join(base, 'home'), BRIDGE_HOME: path.join(base, 'data'), CODEX_HOME: path.join(base, 'codex') })
if (os.homedir() !== process.env.HOME) throw new Error('the home isn\'t this suite\'s')
const { makeWhoseChat } = await import('../../server/whosechat.js')
const { forCommandLine } = await import('../../server/runtime/spawn.js')
const { makeSeen } = await import('../../server/runtime/herdr-seen.js').catch(() => ({}))
const cwd = path.join(base, 'work')
const T = Date.now()
const sec = 1000
const min = 60 * sec
const d = new Date()
const day = path.join(base, 'codex', 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'))
const proj = path.join(base, 'home', '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
for (const x of [day, proj]) fs.mkdirSync(x, { recursive: true })
const wipe = () => { for (const x of [day, proj]) for (const f of fs.readdirSync(x)) fs.rmSync(path.join(x, f)) }
const put = (file, rows, last) => { fs.writeFileSync(file, `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`); fs.utimesSync(file, last / 1000, last / 1000) }
// says: [when, words (or content blocks), role]
const codex = (began, says = []) => {
  const id = crypto.randomUUID()
  const row = (t, type, payload) => ({ timestamp: new Date(t).toISOString(), type, payload })
  put(path.join(day, `rollout-x-${id}.jsonl`), [row(began, 'session_meta', { id, cwd, timestamp: new Date(began).toISOString(), source: 'cli', thread_source: 'user' }), ...says.map(([t, c, role = 'user']) => row(t, 'response_item', { type: 'message', role, content: typeof c === 'string' ? [{ type: 'input_text', text: c }] : c }))], Math.max(began, ...says.map((s) => s[0])))
  return id
}
const claude = (says, from = null) => {
  const id = crypto.randomUUID()
  const rows = says.map(([t, content, role = 'user']) => ({ type: role, uuid: crypto.randomUUID(), timestamp: new Date(t).toISOString(), message: { role, content } }))
  if (from) rows.unshift({ type: 'derived-from', v: 1, sessionId: id, sessions: [{ type: 'claude_code_session', id: from, via: 'fork' }] })
  put(path.join(proj, `${id}.jsonl`), rows, Math.max(...says.map((s) => s[0])))
  return id
}
const CLEAR = '<command-name>/clear</command-name>\n<command-message>clear</command-message>\n<command-args></command-args>'
const world = (kind, panes, { unknown = false, pid = null } = {}) => {
  const at = Object.fromEntries(panes.map((p) => [p.paneId, { ...p }]))
  const rt = {
    fleet: async () => ({ agents: Object.values(at).map((p) => ({ paneId: p.paneId, kind, cwd, status: p.status || 'idle', sessionId: p.id })) }),
    read: async (id) => at[id].screen || '', setSession: async (id, s) => { at[id].id = s },
  }
  if (pid) rt.pidOf = () => pid
  if (!unknown) rt.whence = (id) => ({ startedAt: at[id].started || T - 60 * min, left: at[id].left || null, submittedAt: at[id].entered || 0, given: !!at[id].given })
  const whose = makeWhoseChat({ rt, sentTo: (id) => at[id].sent || [] })
  return { at, whose, look: async (...ids) => { for (const id of ids) await whose.look((await rt.fleet()).agents.find((a) => a.paneId === id), { now: true }) } }
}
const said = (text, t, o = {}) => ({ text, in: t, mid: false, opening: false, ...o })
const which = (id, names) => Object.entries(names).find(([, v]) => v === id)?.[0] || String(id)

try {
  // ---------- each its own ----------
  {
    wipe()
    const [one, two] = [codex(T - min, [[T - min + 100, 'yours, first']]), codex(T - min + sec, [[T - min + 1100, 'yours, second']])]
    const swapped = world('codex', [{ paneId: 'a', id: two, sent: [said('yours, first', T - min)] }, { paneId: 'b', id: one, sent: [said('yours, second', T - min + sec)] }])
    await swapped.look('a', 'b')
    ok(swapped.at.a.id === one && swapped.at.b.id === two, 'two agents each holding the other\'s log: each given its own back', swapped.at)
    const took = world('codex', [{ paneId: 'a', id: two }, { paneId: 'b', id: null, sent: [said('yours, second', T - min + sec)] }])
    await took.look('b')
    ok(took.at.b.id === two && took.at.a.id === null, 'one that took another\'s log before its first message lets it go', took.at)
    const typed = world('codex', [{ paneId: 'a', id: null, screen: '› something else' }, { paneId: 'b', id: null, entered: T - min + 1050, screen: '\x1b[1;2m›\x1b[0m yours, second\n\n• Done' }])
    await typed.look('a', 'b')
    ok(typed.at.a.id === null && typed.at.b.id === two, 'typed in its terminal: told by the words it shows there', typed.at)
    const idle = world('codex', [{ paneId: 'a', id: null, screen: '› yours, second' }])
    await idle.look('a')
    ok(idle.at.a.id === null, 'one with nothing entered in it, whose suggested words another conversation has: not its', idle.at)
    const nobody = world('codex', [{ paneId: 'a', id: null, sent: [said('not logged anywhere', T - min)] }])
    await nobody.look('a')
    ok(nobody.at.a.id === null, 'a log with nothing it was sent is never taken for its', nobody.at)
  }
  {
    wipe()
    const same = [codex(T - 58 * sec, [[T - 57800, 'carry on']]), codex(T - 58 * sec, [[T - 57790, 'carry on'], [T - 51 * sec, 'only b was told']])]
    const twins = world('codex', [{ paneId: 'a', id: null, sent: [said('carry on', T - 57900)] }, { paneId: 'b', id: null, sent: [said('carry on', T - 57899)] }])
    await twins.look('a', 'b')
    ok(!twins.at.a.id && !twins.at.b.id && twins.whose.unsure('a') && twins.whose.unsure('b'), 'the same words in two before either was logged: neither is guessed at, and both are known to be unsure', twins.at)
    twins.at.b.sent.push(said('only b was told', T - 51100))
    await twins.look('b', 'a')
    ok(twins.at.b.id === same[1] && twins.at.a.id === same[0] && !twins.whose.unsure('a') && !twins.whose.unsure('b'), 'the next message to one of them settles both', { at: twins.at, same })
  }

  // ---------- sent while it worked ----------
  for (const kind of ['codex', 'claude']) {
    wipe()
    const own = [[T - 30 * min, 'big job'], [T - 10 * min, 'running tests', 'assistant']]
    const la = kind === 'codex' ? codex(T - 30 * min, own) : claude(own)
    const lb = kind === 'codex' ? codex(T - 5 * min, [[T - 5 * min + 50, 'continue']]) : claude([[T - 5 * min + 50, 'continue']])
    const a = { paneId: 'a', id: la, status: 'working', sent: [said('big job', T - 30 * min - 50), said('continue', T - 9 * min, { mid: true })] }
    const b = { paneId: 'b', id: lb, entered: T - 5 * min, screen: `${kind === 'codex' ? '›' : '❯'} continue\n\n• ok` }
    const names = { own: la, 'the other\'s': lb }
    for (const status of ['working', 'idle']) {
      const w = world(kind, [{ ...a, status }])
      await w.look('a')
      ok(w.at.a.id === la, `${kind}, "continue" sent while it worked (${status} now), another conversation outside Bridge AI told the same: it keeps its own`, which(w.at.a.id, names))
    }
    for (const id of [lb, null]) {
      const w = world(kind, [a, { ...b, id }])
      await w.look('a', 'b')
      ok(w.at.a.id === la && w.at.b.id === lb, `${kind}, the other an agent here, typed to by hand, its log ${id ? 'found' : 'not found yet'}: each its own`, { a: which(w.at.a.id, names), b: which(w.at.b.id, names) })
    }
  }
  {
    wipe()
    const la = claude([[T - 30 * min, 'big job'], [T - 10 * min, 'on it', 'assistant']])
    const on = claude([[T - 5 * min, 'continue']], la)
    const w = world('claude', [{ paneId: 'a', id: la, status: 'working', sent: [said('continue', T - 9 * min, { mid: true })] }])
    await w.look('a')
    ok(w.at.a.id === on, 'but a log that says it carries its own on is followed, while it works', w.at)
  }
  {
    // /clear sent as it worked, taken as its turn ended; and another's /clear, long after its last line.
    wipe()
    const la = claude([[T - 30 * min, 'big job'], [T - 5 * min, 'done', 'assistant']])
    const next = claude([[T - 5 * min + 300, CLEAR], [T - 5 * min + 600, 'the next thing']])
    const sent = [said('/clear', T - 6 * min, { mid: true }), said('the next thing', T - 6 * min + sec, { mid: true })]
    const w = world('claude', [{ paneId: 'a', id: la, status: 'working', sent }])
    await w.look('a')
    ok(w.at.a.id === next, '/clear and a message sent as it worked: the new conversation, once its turn ended', w.at)
    fs.rmSync(path.join(proj, `${next}.jsonl`))
    claude([[T - 2 * min, CLEAR]])
    const v = world('claude', [{ paneId: 'a', id: la, status: 'working', sent: sent.slice(0, 1) }])
    await v.look('a')
    ok(v.at.a.id === la, 'and another conversation\'s /clear isn\'t taken for its own', v.at)
  }

  for (const status of ['working', 'idle']) {
    // Sent with Send now while it was starting: a Codex with no log yet.
    wipe()
    const l = codex(T - 3 * min, [[T - 3 * min + 200, 'first of all, look around']])
    const a = { paneId: 'a', id: null, started: T - 3 * min - 5 * sec, status, sent: [said('first of all, look around', T - 3 * min - sec, { mid: true })] }
    const w = world('codex', [a])
    await w.look('a')
    ok(w.at.a.id === (status === 'idle' ? l : null), `codex, its first message sent as it started, ${status} now: ${status === 'idle' ? 'its log found' : 'not told by that alone yet'}`, which(w.at.a.id, { l }))
    if (status === 'working') continue
    const soon = world('codex', [{ ...a, sent: [said('first of all, look around', Date.now() - 2 * sec, { mid: true })] }])
    codex(Date.now() - sec, [[Date.now() - sec, 'first of all, look around']])
    await soon.look('a')
    ok(soon.at.a.id === null, 'not in the first seconds, before its own log may be there', soon.at)
    const v = world('codex', [a])
    await v.look('a')
    ok(v.at.a.id === null, 'nor when another log has the same: it\'s left open', which(v.at.a.id, { l }))
    wipe()
    codex(T - 3 * min, [[T - 3 * min + 200, 'first of all, look around']])
    const two = world('codex', [a, { ...a, paneId: 'b' }])
    await two.look('a', 'b')
    ok(two.at.a.id === null && two.at.b.id === null, 'nor when another agent here was sent the same: neither is guessed at', two.at)
  }
  {
    // /clear with Send now, run long after its last line (its own hooks at the end of a turn, say).
    wipe()
    const la = claude([[T - 30 * min, 'big job'], [T - 5 * min, 'done', 'assistant']])
    const next = claude([[T - 5 * min + 25 * sec, CLEAR]])
    const names = { la, next }
    const a = { paneId: 'a', id: la, status: 'idle', sent: [said('/clear', T - 6 * min, { mid: true })] }
    const w = world('claude', [a])
    await w.look('a')
    ok(w.at.a.id === next, '/clear sent as it worked, run 25 s after its last line: followed once it has stopped', which(w.at.a.id, names))
    const v = world('claude', [{ ...a, status: 'working' }])
    await v.look('a')
    ok(v.at.a.id === la, 'not while it works', which(v.at.a.id, names))
    const two = world('claude', [a, { ...a, paneId: 'b', id: claude([[T - 30 * min, 'another job'], [T - 5 * min, 'done', 'assistant']]) }])
    const was = two.at.b.id
    await two.look('a', 'b')
    ok(two.at.a.id === la && two.at.b.id === was, 'nor when it could be another agent\'s here, sent /clear too', which(two.at.a.id, names))
    const records = path.join(base, 'home', '.claude', 'sessions')
    fs.mkdirSync(records, { recursive: true })
    fs.writeFileSync(path.join(records, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: next }))
    const o = world('claude', [a], { pid: 999999 })
    await o.look('a')
    fs.rmSync(records, { recursive: true })
    ok(o.at.a.id === la, 'nor when Claude Code\'s own record says it\'s a program\'s outside Bridge AI', which(o.at.a.id, names))
    put(path.join(proj, `${la}.jsonl`), [{ type: 'user', timestamp: new Date(T - 30 * min).toISOString(), message: { role: 'user', content: 'big job' } }, { type: 'assistant', timestamp: new Date(T - min).toISOString(), message: { role: 'assistant', content: 'still on it' } }], T - min)
    const on = world('claude', [a])
    await on.look('a')
    ok(on.at.a.id === la, 'nor when its own log has gone on since', which(on.at.a.id, names))
  }

  // ---------- a log another has already ----------
  for (const kind of ['codex', 'claude']) {
    wipe()
    const start = T - 2 * min
    const make = (t) => (kind === 'codex' ? codex(t, [[t + 300, 'run the tests']]) : claude([[t + 300, 'run the tests']]))
    const lb = make(start + 20 * sec)
    const mark = kind === 'codex' ? '›' : '❯'
    const a = { paneId: 'a', id: null, left: kind === 'claude' ? { id: null, at: start - sec } : null, entered: start, sent: [said('run the tests', start)] }
    const b = { paneId: 'b', id: lb, entered: start + 20 * sec, screen: `${mark} run the tests\n\n• ok` }
    const w = world(kind, [a, b])
    await w.look('a')
    ok(w.at.b.id === lb && w.at.a.id === null, `${kind}: one holding its log, typed to by hand, keeps it when another was sent the same words`, { a: which(w.at.a.id, { lb }), b: which(w.at.b.id, { lb }) })
    const la = make(start)
    const v = world(kind, [a, b])
    await v.look('a')
    ok(v.at.a.id === la && v.at.b.id === lb && !v.whose.unsure('a'), `${kind}: and with its own there, that's its own, with nothing said to be unsure`, { a: which(v.at.a.id, { la, lb }), b: which(v.at.b.id, { la, lb }), unsure: v.whose.unsure('a') })
  }

  // ---------- a first message as its log has it ----------
  for (const win of [true, false]) {
    for (const [what, text] of [['two lines', 'Fix the cart.\n\nThen run the tests.'], ['quotes', 'rename "Total" to "Sum"'], ['a percentage', 'cut it by 20%'], ['a joined emoji', 'ship it 👩‍💻'], ['a character not seen', 'a​b pasted']]) {
      wipe()
      const l = codex(T - min, [[T - min + 500, forCommandLine(text, win).trim()]])
      const w = world('codex', [{ paneId: 'a', id: null, started: T - min - 500, sent: [said(text, T - min - 600, { opening: true })] }])
      await w.look('a')
      ok(w.at.a.id === l, `a first message with ${what}, on its command line ${win ? 'on Windows' : 'elsewhere'}: its log found`, w.at)
    }
  }
  {
    wipe()
    const l = codex(T - min, [[T - min + 500, 'ship it 👩💻']])
    const w = world('codex', [{ paneId: 'a', id: null, sent: [said('ship it 👩‍💻', T - min)] }])
    await w.look('a')
    ok(w.at.a.id === l, 'one typed in, logged without what can\'t be seen: found', w.at)
  }

  // ---------- no words of its own ----------
  const png = { type: 'input_image', image_url: 'data:image/png;base64,x' }
  for (const [what, text, content] of [
    ['only a file', 'Attached: /x/a.pdf', 'Attached: /x/a.pdf'],
    ['only a picture, by its path', 'Attached: /x/a.png', 'Attached: /x/a.png'],
    ['only a picture, taken in as one', 'Attached: /x/a.png', [{ type: 'input_text', text: '<image name=[Image #1]>' }, png, { type: 'input_text', text: '</image>' }]],
    ['a picture and words', 'what is this\n\nAttached: /x/a.png', [{ type: 'input_text', text: '<image name=[Image #1]>' }, png, { type: 'input_text', text: '</image>\nwhat is this' }]],
    ['/init', '/init', 'Generate a file named AGENTS.md that serves as a contributor guide for this repository.'],
  ]) {
    wipe()
    const l = codex(T - min, [[T - min + 500, content]])
    const w = world('codex', [{ paneId: 'a', id: null, entered: T - min, sent: [said(text, T - min)] }])
    await w.look('a')
    ok(w.at.a.id === l, `a first message that's ${what}: its log found`, w.at)
  }
  {
    wipe()
    codex(T - min, [[T - min + 500, 'Attached: /x/other.png']])
    const w = world('codex', [{ paneId: 'a', id: null, entered: T - min, sent: [said('Attached: /x/a.pdf', T - min)] }])
    await w.look('a')
    ok(w.at.a.id === null, 'but not one with something else attached', w.at)
    wipe()
    const init = claude([[T - min, '<command-name>/init</command-name>\n<command-message>init</command-message>']])
    const c = world('claude', [{ paneId: 'a', id: null, left: { id: null, at: T - min - 5 * sec }, entered: T - min - 100, sent: [said('/init', T - min - 100)] }])
    await c.look('a')
    ok(c.at.a.id === init, 'Claude Code\'s /init, first after a /clear: found', c.at)
  }

  // ---------- typed in its terminal, looked at late ----------
  for (const ago of [10, 60, 600]) {
    wipe()
    const old = claude([[T - 60 * min, 'old']])
    const now = claude([[T - ago * sec, 'by hand']])
    const w = world('claude', [{ paneId: 'a', id: old, given: true, entered: T - ago * sec, screen: '❯ by hand' }])
    await w.look('a')
    ok(w.at.a.id === now, `/clear and a message by hand, first looked at ${ago} s later: followed`, which(w.at.a.id, { old, now }))
  }

  // ---------- a pane with a new agent in it (herdr) ----------
  {
    wipe()
    const old = claude([[T - 60 * min, 'first thing'], [T - 59 * min, 'done', 'assistant']])
    const id = crypto.randomUUID()
    const sent = [said('first thing', T - 60 * min - 100)]
    const w = world('claude', [{ paneId: 'a', id, sent }], { unknown: true })
    await w.look('a')
    ok(w.at.a.id === id, 'with nothing to say when its conversation began, what was sent to that pane before finds no log', which(w.at.a.id, { old }))
    let now = T - 61 * min
    const seen = makeSeen?.(() => now)
    if (ok(!!seen, 'herdr\'s panes are kept by what it reports')) {
      seen.now('a', 'one')
      const first = seen.whence('a').startedAt
      seen.set('a', 'two')
      ok(seen.now('a', 'one') === 'two' && seen.whence('a').startedAt === first, 'one followed elsewhere stays followed while herdr reports the same')
      now = T - min
      ok(seen.now('a', 'three') === 'three' && seen.now('a', 'three') === 'three' && seen.whence('a').startedAt === now, 'and not once herdr reports a new one there')
      ok(seen.now('b', null) == null && seen.whence('b') === null, 'with none reported, nothing is said of it')
    }
  }

  // ---------- a folder with many logs ----------
  {
    wipe()
    const was = claude([[T - 50 * min, 'old']])
    const pad = [{ type: 'text', text: 'x'.repeat(4000) }]
    for (let i = 0; i < 130; i++) claude([[T - 20 * min + i, `task ${i}`], ...Array.from({ length: 200 }, (_, k) => [T - 19 * min + k, pad, 'assistant'])])
    const reads = async (panes, n = 3) => {
      const w = world('claude', panes)
      const real = fs.readSync
      const out = []
      for (let i = 0; i < n; i++) {
        let bytes = 0
        fs.readSync = (...a) => { const r = real(...a); bytes += r; return r }
        try { await w.look('a') } finally { fs.readSync = real }
        out.push(Math.round(bytes / 1024))
      }
      return out
    }
    const quiet = await reads([{ paneId: 'a', id: null, left: { id: was, at: T - 49 * min } }])
    ok(quiet.every((k) => k === 0), 'after a /clear with nothing said since, 130 logs in its folder: none is read', { KB: quiet })
    const spoken = await reads([{ paneId: 'a', id: null, left: { id: was, at: T - 49 * min }, sent: [said('not there yet', T - 48 * min)] }])
    ok(spoken[1] < 100 && spoken[2] < 100, 'with something said, each is read once, not at every look', { KB: spoken })
    console.log(`  130 logs of 0.8 MB, KB read by each look: nothing said ${quiet.join(', ')}; something said ${spoken.join(', ')}`)
  }
} catch (e) { ok(false, 'the suite ran to its end', e.stack) }
fs.rmSync(base, { recursive: true, force: true })
process.exit(done().fail ? 1 : 0)
